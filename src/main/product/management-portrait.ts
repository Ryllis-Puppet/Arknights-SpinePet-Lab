import { createHash } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fetchPrts, downloadCached } from "../fetcher.js";
import { assertPrtsUrl, characterPageUrl, parseCharacterPage } from "../prts.js";
import { commitJsonAtomically } from "../manifest-store.js";
import type { PrtsCharacterPageLoader } from "../prts-character-resolver.js";

export function portraitFileTitle(html: string, name: string, skin: string): string {
  if (skin === "默认") return `文件:立绘_${name}_1.png`;
  const start = /\bvar\s+charskin_params\s*=\s*/.exec(html);
  if (start) {
    const offset = start.index + start[0].length;
    let depth = 0, quoted = false, escaped = false;
    for (let i = offset; i < html.length; i++) {
      const c = html[i];
      if (quoted) { if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === '"') quoted = false; }
      else if (c === '"') quoted = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        // PRTS embeds a JS object with trailing commas. Preserve strings and never evaluate page scripts.
        const json = html.slice(offset, i + 1).replace(/"(?:\\.|[^"\\])*"|,\s*(?=[}\]])/g, token => token.startsWith('"') ? token : "");
        const values = JSON.parse(json) as Record<string, {name?: string}>;
        const key = Object.keys(values).find(key => /^skin\d+$/.test(key) && values[key]?.name === skin);
        if (key) return `文件:立绘_${name}_${key}.png`;
        break;
      }
    }
  }
  throw new Error("PRTS 未提供该时装的立绘映射");
}

/** Sidecar cache shared by installed generations; portrait failures never substitute another identity. */
export class ManagementPortraitStore {
  private readonly pending = new Map<string, Promise<string>>();
  async operatorName(name:string, characterId:string):Promise<string> {
    const key=createHash('sha256').update(JSON.stringify([name,characterId])).digest('hex');
    const path=join(this.root,`operator-${key}.json`);
    try {
      const value=JSON.parse(await readFile(path,'utf8'));
      if(value.characterId===characterId&&value.name===name&&typeof value.english==='string'&&value.english.trim()&&value.english.length<=160)return value.english;
    }catch{/* Existing installations receive metadata on first use. */}
    const page=await this.loadPage(characterPageUrl(name));assertPrtsUrl(page.finalUrl);
    const parsed=parseCharacterPage(page.html,name);
    if(parsed.internalId!==characterId||parsed.title!==name)throw new Error('Operator identity mismatch');
    const english=parseOperatorEnglishName(page.html);
    await mkdir(this.root,{recursive:true});
    await commitJsonAtomically(path,{name,characterId,english});
    return english;
  }
  constructor(private readonly root: string, private readonly loadPage: PrtsCharacterPageLoader = async (url, signal) => ({html: await (await fetchPrts(url, signal)).text(), finalUrl:url})) {}
  ensure(name: string, skin: string, signal?: AbortSignal): Promise<string> {
    const key = createHash("sha256").update(JSON.stringify([name, skin])).digest("hex");
    const existing = this.pending.get(key);
    if (existing && !signal) return existing;
    const work = this.load(key, name, skin, signal);
    if (!signal) { this.pending.set(key, work); void work.finally(() => this.pending.delete(key)).catch(() => {}); }
    return work;
  }
  private async load(key: string, name: string, skin: string, signal?: AbortSignal): Promise<string> {
    const path = join(this.root, `${key}.png`), metadataPath = join(this.root, `${key}.json`);
    const dataUrl = (bytes: Buffer) => {
      if (bytes.length > 20 * 1024 * 1024 || bytes.subarray(0,8).toString("hex") !== "89504e470d0a1a0a") throw new Error("立绘图片格式无效");
      return `data:image/png;base64,${bytes.toString("base64")}`;
    };
    try {
      const meta = JSON.parse(await readFile(metadataPath, "utf8"));
      const bytes = await readFile(path);
      if (meta.sha256 === createHash("sha256").update(bytes).digest("hex")) return dataUrl(bytes);
    } catch { /* Missing or damaged sidecars are fetched again. */ }
    signal?.throwIfAborted();
    const page = await this.loadPage(characterPageUrl(name), signal);
    assertPrtsUrl(page.finalUrl);
    if (parseCharacterPage(page.html, name).title !== name) throw new Error("立绘角色身份不匹配");
    const title = portraitFileTitle(page.html, name, skin);
    const api = `https://prts.wiki/api.php?action=query&format=json&prop=imageinfo&iiprop=url&titles=${encodeURIComponent(title)}`;
    const result = await (await fetchPrts(api, signal)).json() as {query?: {pages?: Record<string, {imageinfo?: Array<{url:string}>}>}};
    const url = Object.values(result.query?.pages ?? {})[0]?.imageinfo?.[0]?.url;
    if (!url) throw new Error("PRTS 没有对应立绘");
    assertPrtsUrl(url);
    await mkdir(this.root, {recursive:true});
    const info = await downloadCached(url, path, undefined, { ...(signal ? {signal} : {}), onProgress: p => { if (p.receivedBytes > 20 * 1024 * 1024) throw new Error("立绘过大"); } });
    const image = dataUrl(await readFile(path));
    await commitJsonAtomically(metadataPath, {name,skin,sourceUrl:url,sha256:info.sha256,bytes:info.bytes});
    return image;
  }
}
export function parseOperatorEnglishName(html:string):string {
  const start=/\bvar\s+char_info\s*=\s*\{/.exec(html);
  if(!start)throw new Error('Operator name unavailable');
  const value=/"nameEn"\s*:\s*("(?:\\.|[^"\\])*")/.exec(html.slice(start.index,start.index+4000))?.[1];
  // PRTS emits JavaScript string escapes (Kal\'tsit / Wiš\'adel) inside double quotes.
  const name=value?JSON.parse(value.replace(/\\'/g,"'")):null;
  if(typeof name!=='string'||!name.trim()||name.length>160||/[<>\u0000-\u001f]/.test(name))throw new Error('Invalid operator name');
  return name.trim();
}
