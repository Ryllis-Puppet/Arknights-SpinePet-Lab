import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fetchPrts, downloadCached } from "../fetcher.js";
import { commitJsonAtomically } from "../manifest-store.js";
import { assertPrtsUrl, characterPageUrl, parseCharacterPage } from "../prts.js";
import type { PrtsCharacterPageLoader } from "../prts-character-resolver.js";
import { parseOperatorEnglishName } from "./management-portrait.js";
import { portraitRequest } from "./portrait-request.js";
import { waitForShared } from "../abortable.js";

export interface PortraitChoice { key: string; label: string; skinName: string }
export interface OperatorAppearance { english: string; code: string; portraits: PortraitChoice[]; selected: string }
interface PortraitAsset extends PortraitChoice { title: string; url: string }
interface Profile { name: string; characterId: string; english: string; code: string; portraits: PortraitAsset[] }
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const validCode = (value: unknown): value is string => typeof value === "string" && /^[A-Z0-9-]{2,12}$/.test(value);
function portraitDataUrl(bytes: Buffer): string {
  if(bytes.length>20*1024*1024||bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")throw new Error("立绘图片格式无效");
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

export function parseArchiveCodes(html: string): Record<string, string> {
  const codes: Record<string, string> = {};
  for (const match of html.matchAll(/<td\b[^>]*>\s*([A-Z0-9-]{2,12})\s*<\/td>\s*<td\b[^>]*>([\s\S]*?)<\/td>/g)) {
    const name = /<a\b[^>]*\btitle="([^"]+)"/.exec(match[2]!)?.[1];
    if (name) codes[name.replace(/&amp;/g, "&").replace(/&#39;/g, "'")] = match[1]!;
  }
  return codes;
}

export function portraitCandidates(html: string, name: string): Array<PortraitChoice & { title: string }> {
  const choices = [
    { key: "base", label: "基础", skinName: "默认", title: `文件:立绘_${name}_1.png` },
    { key: "elite2", label: "精英二", skinName: "默认", title: `文件:立绘_${name}_2.png` },
  ];
  // Only read the known data assignment; never evaluate downloaded JavaScript.
  const start = /\bvar\s+charskin_params\s*=\s*/.exec(html);
  if (!start) return choices;
  let depth = 0, quoted = false, escaped = false;
  const offset = start.index + start[0].length;
  for (let i = offset; i < html.length; i++) {
    const c = html[i];
    if (quoted) { if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      const json = html.slice(offset, i + 1).replace(/"(?:\\.|[^"\\])*"|,\s*(?=[}\]])/g, token => token.startsWith('"') ? token : "").replace(/\\'/g, "'");
      const skins = JSON.parse(json) as Record<string, { name?: string }>;
      for (const [key, skin] of Object.entries(skins)) if (/^skin\d+$/.test(key) && skin.name?.trim()) {
        choices.push({ key, label: skin.name, skinName: skin.name, title: `文件:立绘_${name}_${key}.png` });
      }
      break;
    }
  }
  return choices;
}

/** Role metadata and portrait assets share a durable cache; selections are per role/outfit. */
export class OperatorAppearanceStore {
  private pending = new Map<string, Promise<Profile>>();
  private codes: Promise<Record<string, string>> | undefined;
  private writeTail = Promise.resolve();
  private assets = new Map<string, Promise<string>>();
  constructor(private root: string, private loadPage: PrtsCharacterPageLoader = async (url, signal) => ({ html: await (await fetchPrts(url, signal)).text(), finalUrl: url }), private legacyRoot?: string) {}
  private async cachedProfile(name:string,characterId:string):Promise<Profile|undefined> {
    try {
      const value:Profile=JSON.parse(await readFile(join(this.root,`profile-${hash([name,characterId])}.json`),"utf8"));
      if(value.name===name&&value.characterId===characterId&&typeof value.english==="string"
        &&(validCode(value.code)||value.code==="—")&&value.portraits?.length
        &&value.portraits.every(p=>/^(base|elite2|skin\d+)$/.test(p.key)&&typeof p.url==="string"&&typeof p.skinName==="string"&&typeof p.label==="string"))return value;
    }catch{}
    return undefined;
  }
  private async legacyImage(name:string,skin:string):Promise<Buffer|undefined> {
    if(!this.legacyRoot)return undefined;
    try {
      const path=join(this.legacyRoot,hash([name,skin]));
      const meta=JSON.parse(await readFile(`${path}.json`,"utf8")),bytes=await readFile(`${path}.png`);
      if(meta.name===name&&meta.skin===skin&&meta.sha256===createHash("sha256").update(bytes).digest("hex")) {
        portraitDataUrl(bytes);return bytes;
      }
    }catch{}
    return undefined;
  }

  private async archiveCodes(refresh = false): Promise<Record<string, string>> {
    if (refresh) this.codes = undefined;
    if (!this.codes) this.codes = (async () => {
      const file = join(this.root, "archive-codes.json");
      if (!refresh) try { const value = JSON.parse(await readFile(file, "utf8")); if (Object.values(value).length && Object.values(value).every(validCode)) return value; } catch {}
      const page = await portraitRequest(signal => this.loadPage(characterPageUrl("干员编号一览"), signal)); assertPrtsUrl(page.finalUrl);
      const codes = parseArchiveCodes(page.html);
      if (!Object.keys(codes).length) throw new Error("干员编号数据不可用");
      await mkdir(this.root, { recursive: true }); await commitJsonAtomically(file, codes); return codes;
    })().catch(error => { this.codes = undefined; throw error; });
    return this.codes;
  }
  private profile(name: string, characterId: string, signal?: AbortSignal, refresh = false): Promise<Profile> {
    const key = hash([name, characterId]);
    const existing = this.pending.get(key); if (existing && !signal && !refresh) return existing;
    const work = (async () => {
      const file = join(this.root, `profile-${key}.json`);
      const cached=!refresh?await this.cachedProfile(name,characterId):undefined;if(cached)return cached;
      const page = await portraitRequest(signal => this.loadPage(characterPageUrl(name), signal), signal); assertPrtsUrl(page.finalUrl);
      const parsed = parseCharacterPage(page.html, name);
      if (parsed.title !== name || parsed.internalId !== characterId) throw new Error("Operator identity mismatch");
      const candidates = portraitCandidates(page.html, name);
      const api = `https://prts.wiki/api.php?action=query&format=json&prop=imageinfo&iiprop=url&titles=${encodeURIComponent(candidates.map(p => p.title).join("|"))}`;
      const result = await portraitRequest(async signal => (await fetchPrts(api, signal)).json(), signal) as { query?: { pages?: Record<string, { title: string; imageinfo?: Array<{ url: string }> }> } };
      const pages = Object.values(result.query?.pages ?? {});
      const normalizedTitle = (title: string) => title.replace(/^File:/i, "文件:").replace(/_/g, " ");
      const portraits = candidates.flatMap(p => {
        const url = pages.find(page => normalizedTitle(page.title) === normalizedTitle(p.title))?.imageinfo?.[0]?.url;
        if (!url) return []; assertPrtsUrl(url); return [{ ...p, url }];
      });
      if (!portraits.length) throw new Error("没有可用立绘");
      let codes:Record<string,string>={};
      try {
        codes = await waitForShared(this.archiveCodes(), signal);
        if (!codes[name]) codes = await waitForShared(this.archiveCodes(true), signal);
      } catch { /* Optional display metadata must not block verified images. */ }
      // A newly released role may not exist in an older local number index.
      signal?.throwIfAborted();
      let english="";try{english=parseOperatorEnglishName(page.html);}catch{}
      const profile: Profile = { name, characterId, english, code: codes[name] ?? "—", portraits };
      await mkdir(this.root, { recursive: true }); await commitJsonAtomically(file, profile); return profile;
    })();
    if (!signal) { this.pending.set(key, work); void work.finally(() => this.pending.delete(key)).catch(() => {}); }
    return work;
  }
  private async selection(profile: Profile, skin: string): Promise<string> {
    await this.writeTail;
    let selections: Record<string, string> = {};
    try { selections = JSON.parse(await readFile(join(this.root, `choices-${hash(profile.characterId)}.json`), "utf8")); } catch {}
    return profile.portraits.find(p => p.skinName === skin && p.key === selections[skin])?.key
      ?? profile.portraits.find(p => p.skinName === skin)?.key ?? "";
  }
  async info(name: string, id: string, skin: string): Promise<OperatorAppearance> {
    let p = await this.profile(name, id);
    if (!p.portraits.some(p => p.skinName === skin)) p = await this.profile(name, id, undefined, true);
    return { english: p.english, code: p.code, portraits: p.portraits.map(({ key, label, skinName }) => ({ key, label, skinName })), selected: await this.selection(p, skin) };
  }
  async image(name: string, id: string, skin: string, key?: string): Promise<string> {
    // First offline launch after upgrading must not need new profile metadata
    // just to show a previously verified base/outfit image.
    if((key===undefined||(key==="base"&&skin==="默认"))&&!await this.cachedProfile(name,id)) {
      const legacy=await this.legacyImage(name,skin);if(legacy)return portraitDataUrl(legacy);
    }
    const profile = await this.profile(name, id);
    const selected = key ?? await this.selection(profile, skin);
    const asset = profile.portraits.find(p => p.key === selected && p.skinName === skin);
    if (!asset) throw new Error("立绘与当前时装不匹配");
    const image = await this.asset(profile, asset);
    return image;
  }
  async select(name:string,id:string,skin:string,key:string):Promise<void>{
    const profile=await this.profile(name,id);
    if(!profile.portraits.some(p=>p.key===key&&p.skinName===skin))throw new Error("立绘与当前时装不匹配");
      const work = this.writeTail.then(async () => {
        const file = join(this.root, `choices-${hash(id)}.json`); let values: Record<string, string> = {};
        try { values = JSON.parse(await readFile(file, "utf8")); } catch {}
        await commitJsonAtomically(file, { ...values, [skin]: key });
      });
      this.writeTail = work.catch(() => {}); await work;
  }
  async prepare(name: string, id: string, signal: AbortSignal, requiredSkin?: string): Promise<void> {
    let profile = await this.profile(name, id, signal);
    if (requiredSkin && !profile.portraits.some(p => p.skinName === requiredSkin)) profile = await this.profile(name, id, signal, true);
    for (const asset of profile.portraits) {
      if (requiredSkin && asset.skinName !== requiredSkin) continue;
      signal.throwIfAborted(); await this.asset(profile, asset, signal);
    }
  }
  private async asset(profile: Profile, asset: PortraitAsset, signal?: AbortSignal): Promise<string> {
    if (signal) return this.loadAsset(profile, asset, signal);
    const key = hash([profile.characterId, asset.key]);
    const pending = this.assets.get(key); if (pending) return pending;
    const work = this.loadAsset(profile, asset);
    this.assets.set(key, work);
    void work.finally(() => this.assets.delete(key)).catch(() => {});
    return work;
  }
  private async loadAsset(profile: Profile, asset: PortraitAsset, signal?: AbortSignal): Promise<string> {
    const file = join(this.root, `asset-${hash([profile.characterId, asset.key])}.png`);
    const validate = portraitDataUrl;
    try { const meta = JSON.parse(await readFile(`${file}.json`, "utf8")); const bytes = await readFile(file);
      if (meta.sha256 === createHash("sha256").update(bytes).digest("hex")) return validate(bytes);
    } catch {}
    assertPrtsUrl(asset.url); signal?.throwIfAborted(); await mkdir(this.root, { recursive: true });
    // Older installations already have exact base/outfit PNGs in the portrait sidecar.
    // Migrate only identity- and hash-verified files; elite two is a different asset.
    if (this.legacyRoot && asset.key !== "elite2") {
      const bytes=await this.legacyImage(profile.name,asset.skinName);
      if (bytes) {
        signal?.throwIfAborted();
        const info = await downloadCached(asset.url, file, undefined, { ...(signal ? { signal } : {}), fetchResponse: async () => new Response(Uint8Array.from(bytes!)) });
        await commitJsonAtomically(`${file}.json`, { sha256: info.sha256 }); return validate(bytes);
      }
    }
    const info = await portraitRequest(signal => downloadCached(asset.url, file, undefined, { signal, onProgress: p => { if (p.receivedBytes > 20 * 1024 * 1024) throw new Error("立绘过大"); } }), signal);
    const image = validate(await readFile(file));
    await commitJsonAtomically(`${file}.json`, { sha256: info.sha256 }); return image;
  }
}
