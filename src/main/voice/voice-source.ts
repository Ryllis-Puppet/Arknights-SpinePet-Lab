import { assertPrtsUrl, PRTS_ASSET_ORIGIN } from "../prts.js";

export interface VoiceClip {
  id: string;
  title: string;
  category: string;
  categorySource: "source" | "title-fallback" | "missing";
  condition: string;
  fileName: string;
  texts: Record<string, string>;
  directLinks: Record<string, string>;
}

export interface VoiceCatalog {
  characterId: string;
  locales: VoiceLocalePath[];
  /** Source labels become skin bindings only after checking the same character's model table. */
  variants: Array<{ label: string; locales: VoiceLocalePath[] }>;
  skinBindings: Array<{ skinId: string; variant: string }>;
  overrides: Array<{ name: string; mode: number; path: string }>;
  clips: VoiceClip[];
}

interface VoiceLocalePath { name: string; sourceName: string; path: string }

// PRTS VoiceTable excludes these categories from its ILLUST-only path override.
const SHARED_CATEGORIES = new Set([
  "HOME_SHOW", "HOME_PLACE", "HOME_WAIT", "GACHA", "EVOLVE_ONE", "EVOLVE_TWO",
  "FOUR_STAR", "THREE_STAR", "TWO_STAR", "LOSE", "LEVEL_UP", "SQUAD", "SQUAD_FIRST",
  "BATTLE_START", "BUILDING_PLACE", "LOADING_PANEL", "BIRTHDAY", "NEW_YEAR", "GREETING", "ANNIVERSARY",
]);

// User-approved fallback for pages such as medical Amiya whose category fields
// are empty. Complete titles AND original conditions were cross-checked against
// PRTS's categorized pages. Never infer a category from a file/index or substring.
const TITLE_FALLBACK = new Map([
  ["任命助理\n", "HOME_PLACE"], ["交谈1\n", "HOME_SHOW"], ["交谈2\n", "HOME_SHOW"], ["交谈3\n", "HOME_SHOW"],
  ["晋升后交谈1\n提升至精英阶段1以查看", "HOME_SHOW"], ["晋升后交谈2\n提升至精英阶段2以查看", "HOME_SHOW"],
  ["信赖提升后交谈1\n提升信赖至40%以查看", "HOME_SHOW"], ["信赖提升后交谈2\n提升信赖至100%以查看", "HOME_SHOW"],
  ["信赖提升后交谈3\n提升信赖至200%以查看", "HOME_SHOW"], ["闲置\n", "HOME_WAIT"], ["干员报到\n", "GACHA"],
  ["进驻设施\n", "BUILDING_PLACE"], ["戳一下\n", "BUILDING_TOUCHING"], ["信赖触摸\n", "BUILDING_FAVOR_BUBBLE"], ["问候\n", "GREETING"],
]);

/** Parse observed data attributes without evaluating any source scripts. */
export function parseVoicePage(html: string, characterId: string): VoiceCatalog {
  if (html.length > 4 * 1024 * 1024 || !/^char_[a-z0-9_]+$/.test(characterId)) throw unsupported();
  const elements = divElements(html);
  const roots = elements.filter(element => element.attributes.get("id") === "voice-data-root");
  const root = roots[0];
  if (roots.length !== 1 || !root || root.attributes.get("data-voice-key") !== characterId) throw unsupported();
  const paths = (root.attributes.get("data-voice-base") ?? "").split(",").map(value => {
    const separator = value.indexOf(":");
    const name = value.slice(0, separator).trim();
    const path = value.slice(separator + 1).trim();
    if (separator < 1 || !name || !validPath(path)) throw unsupported();
    return { name, path };
  });
  if (new Set(paths.map(locale => locale.name)).size !== paths.length) throw unsupported();
  const locales: VoiceLocalePath[] = [];
  const variants: VoiceCatalog["variants"] = [];
  for (const entry of paths) {
    const variant = /^(.*?)\s*[（(]([^()（）]+)[)）]\s*$/.exec(entry.name);
    if (!variant) locales.push({ ...entry, sourceName: entry.name });
    else {
      const label = variant[2]!.trim();
      let set = variants.find(set => set.label === label);
      if (!set) { set = { label, locales: [] }; variants.push(set); }
      set.locales.push({ name: variant[1]!.trim(), sourceName: entry.name, path: entry.path });
    }
  }
  const rawOverrides = root.attributes.get("data-override-voice-base") ?? "";
  const overrides = !rawOverrides || rawOverrides === "{{{覆盖路径}}}" ? [] : rawOverrides.split(",").map(value => {
    const [name, rawMode, path, extra] = value.split(":");
    const mode = Number(rawMode);
    if (!name || !path || extra !== undefined || ![0, 1, 2].includes(mode) || !validPath(path)) throw unsupported();
    return { name, mode, path };
  });
  const clips = elements.filter(element => element.start > root.start && element.end < root.end
    && element.attributes.get("class")?.split(/\s+/).includes("voice-data-item")).map(element => {
    const attr = element.attributes;
    const id = attr.get("data-voice-index") ?? "";
    const sourceCategory = attr.get("data-place-type")?.trim() ?? "";
    const title = attr.get("data-title") ?? "", condition = attr.get("data-cond") ?? "";
    const fallback = !sourceCategory ? TITLE_FALLBACK.get(`${title.trim()}\n${condition.trim()}`) : undefined;
    const category = sourceCategory || fallback || "UNSUPPORTED";
    const categorySource: VoiceClip["categorySource"] = sourceCategory ? "source" : fallback ? "title-fallback" : "missing";
    const fileName = (attr.get("data-voice-filename") ?? "").toLowerCase();
    if (!/^\d+$/.test(id) || !/^[A-Z][A-Z0-9_]*$/.test(category)
      || (fileName && !/^[a-z0-9_ .-]+\.wav$/.test(fileName))) throw unsupported();
    const directLinks: Record<string, string> = Object.create(null);
    const rawLinks = attr.get("data-direct-links");
    if (rawLinks) for (const value of rawLinks.split(",")) {
      const separator = value.indexOf(":");
      if (separator < 1) throw unsupported();
      const name = value.slice(0, separator);
      const url = value.slice(separator + 1);
      const parsed = assertPrtsUrl(url);
      if (parsed.username || parsed.password || parsed.port) throw unsupported();
      directLinks[name] = url;
    }
    if (!fileName && !Object.keys(directLinks).length) throw unsupported();
    const texts: Record<string, string> = Object.create(null);
    for (const detail of elements.filter(child => child.start > element.start && child.end < element.end)) {
      const kind = detail.attributes.get("data-kind-name");
      if (kind) texts[kind] = decodeHtml(detail.body.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "")).trim();
    }
    return { id, category, categorySource, fileName, texts, directLinks, title, condition };
  });
  if (!clips.length || new Set(clips.map(clip => clip.id)).size !== clips.length) throw unsupported();
  return { characterId, locales, variants, skinBindings: [], overrides, clips };
}

export function voiceClipUrl(catalog: VoiceCatalog, clipId: string, localeName: string, sourceVariant?: string): string | null {
  const clip = catalog.clips.find(clip => clip.id === clipId);
  const locales = sourceVariant === undefined ? catalog.locales : catalog.variants.find(set => set.label === sourceVariant)?.locales;
  const locale = locales?.find(locale => locale.name === localeName);
  if (!clip || !locale) return null;
  const direct = clip.directLinks[locale.sourceName];
  if (direct) { assertPrtsUrl(direct); return direct; }
  if (!clip.fileName) return null;
  const override = catalog.overrides.find(override => override.name === locale.sourceName);
  const path = override?.mode === 1 && !SHARED_CATEGORIES.has(clip.category) ? override.path : locale.path;
  return `${PRTS_ASSET_ORIGIN}/assets/audio/${path}/${clip.fileName.replace(/\s/g, "_").replace(/\.wav$/i, ".mp3")}`;
}

function validPath(path: string): boolean {
  return /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(path);
}

interface DivElement { start: number; end: number; attributes: Map<string, string>; body: string }

function divElements(html: string): DivElement[] {
  const stack: Array<{ start: number; bodyStart: number; attributes: Map<string, string> }> = [];
  const elements: DivElement[] = [];
  for (const match of html.matchAll(/<div\b[^>]*>|<\/div\s*>/gi)) {
    const tag = match[0];
    if (/^<\/div/i.test(tag)) {
      const opening = stack.pop();
      if (opening) elements.push({ ...opening, end: match.index + tag.length, body: html.slice(opening.bodyStart, match.index) });
    } else {
      const attributes = new Map<string, string>();
      for (const attr of tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attributes.set(attr[1]!.toLowerCase(), decodeHtml(attr[2] ?? attr[3] ?? ""));
      }
      stack.push({ start: match.index, bodyStart: match.index + tag.length, attributes });
    }
  }
  return elements.sort((a, b) => a.start - b.start);
}

function decodeHtml(value: string): string {
  const named = new Map([["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"], ["nbsp", " "]]);
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity: string, key: string) => {
    if (!key.startsWith("#")) return named.get(key.toLowerCase()) ?? entity;
    const code = key[1]?.toLowerCase() === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
    if (code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) throw unsupported();
    return String.fromCodePoint(code);
  });
}

function unsupported(): Error { return new Error("该角色语音来源结构暂不支持"); }
