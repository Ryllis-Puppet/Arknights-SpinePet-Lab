import type { PrtsCharacterPageLoader } from "./prts-character-resolver.js";
import { commitJsonAtomically, readJsonFile } from "./manifest-store.js";

const SOURCE = "https://prts.wiki/w/分类:干员";
const MAX_NAMES = 5000;
const MAX_BYTES = 2_000_000;
const DAY = 86_400_000;

interface NameCache {
  schemaVersion: 1;
  source: typeof SOURCE;
  fetchedAt: number;
  names: string[];
}

function categoryUrl(value: string, base = SOURCE): string {
  const url = new URL(value, base);
  const keys = [...url.searchParams.keys()];
  const path = decodeURIComponent(url.pathname);
  const pretty = path === "/w/分类:干员" && keys.every(key => key === "pagefrom");
  const indexed = path === "/index.php" && url.searchParams.get("title") === "分类:干员"
    && keys.every(key => key === "title" || key === "pagefrom");
  const validPath = (pretty || indexed) && keys.length === new Set(keys).size
    && (!url.searchParams.has("pagefrom") || validName(url.searchParams.get("pagefrom")));
  if (url.origin !== "https://prts.wiki" || url.username || url.password || !validPath
    || url.hash && url.hash !== "#mw-pages") throw new Error("拒绝非干员分类分页 URL");
  // PRTS currently serves some /index.php category links unreliably. The
  // equivalent pretty route preserves the cursor and works in the page loader.
  const canonical = new URL("https://prts.wiki/w/" + encodeURIComponent("分类:干员"));
  const cursor = url.searchParams.get("pagefrom");
  if (cursor !== null) canonical.searchParams.set("pagefrom", cursor);
  return canonical.href;
}

function pageIdentity(value: string): string {
  // The category has only one forward cursor. Query order, percent-encoding,
  // fragments and MediaWiki's two equivalent category routes cannot hide loops.
  return new URL(categoryUrl(value)).searchParams.get("pagefrom") ?? "";
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (whole, entity: string) => {
    const named: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
    if (!entity.startsWith("#")) return named[entity.toLowerCase()] ?? whole;
    const code = entity[1]?.toLowerCase() === "x" ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff) {
      throw new Error("分类页面含无效字符实体");
    }
    return String.fromCodePoint(code);
  });
}

function attribute(tag: string, name: string): string | undefined {
  for (const match of tag.matchAll(/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    if (match[1]?.toLowerCase() === name) return decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return undefined;
}

function validName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80
    && value === value.trim() && !/[<>\u0000-\u001f\u007f\\/:]/u.test(value) && !value.includes("..");
}

/** Parse only MediaWiki category groups; prose and navigation links are never names. */
export function parseOperatorCategoryPage(html: string, pageUrl: string): { names: string[]; next?: string } {
  categoryUrl(pageUrl);
  if (Buffer.byteLength(html, "utf8") > MAX_BYTES) throw new Error("干员分类页面过大");
  const clean = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
  const stack: { start: number; group: boolean; pages: boolean }[] = [];
  const groups: string[] = [];
  let pages: string | undefined;
  for (const match of clean.matchAll(/<\/?div\b[^>]*>/gi)) {
    const tag = match[0];
    if (/^<\//.test(tag)) {
      const open = stack.pop();
      if (!open) throw new Error("干员分类 HTML 层级畸形");
      if (open.group) groups.push(clean.slice(open.start, match.index));
      if (open.pages) {
        if (pages !== undefined) throw new Error("干员分类 HTML 存在重复列表");
        pages = clean.slice(open.start, match.index);
      }
    } else {
      const classes = attribute(tag, "class")?.split(/\s+/) ?? [];
      const group = classes.includes("mw-category-group");
      if (group && !stack.some(item => item.pages)) throw new Error("干员分类分组不在列表内");
      stack.push({ start: match.index + tag.length, group, pages: attribute(tag, "id") === "mw-pages" });
    }
  }
  if (stack.length || pages === undefined || !groups.length) throw new Error("干员分类 HTML 缺少完整列表");
  const names = new Set<string>();
  for (const group of groups) {
    const anchors = [...group.matchAll(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi)];
    if (anchors.length !== [...group.matchAll(/<a\b/gi)].length) throw new Error("干员分类链接不完整");
    for (const anchor of anchors) {
      const title = attribute(anchor[0].slice(0, anchor[0].indexOf(">") + 1), "title");
      if (!validName(title)) throw new Error("干员分类名称无效");
      names.add(title.trim());
      if (names.size > MAX_NAMES) throw new Error("干员分类名称数量过大");
    }
  }
  if (!names.size) throw new Error("干员分类名称列表为空");
  const nextUrls = new Set<string>();
  const pageAnchors = [...pages.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi)];
  if (pageAnchors.length !== [...pages.matchAll(/<a\b/gi)].length) throw new Error("干员分类分页链接不完整");
  for (const anchor of pageAnchors) {
    if (decodeEntities(anchor[1]!.replace(/<[^>]*>/g, "")).trim() !== "下一页") continue;
    const href = attribute(anchor[0].slice(0, anchor[0].indexOf(">") + 1), "href");
    if (!href) throw new Error("干员分类下一页链接无效");
    nextUrls.add(categoryUrl(href, pageUrl));
  }
  if (nextUrls.size > 1) throw new Error("干员分类分页链接冲突");
  const next = [...nextUrls][0];
  return { names: [...names], ...(next ? { next } : {}) };
}

function validCache(value: unknown, now: number): value is NameCache {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<NameCache>;
  return candidate.schemaVersion === 1 && candidate.source === SOURCE
    && typeof candidate.fetchedAt === "number" && Number.isFinite(candidate.fetchedAt)
    && candidate.fetchedAt >= 0 && candidate.fetchedAt <= now
    && Array.isArray(candidate.names) && candidate.names.length > 0 && candidate.names.length <= MAX_NAMES
    && candidate.names.every(validName);
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase().trim();
}

async function loadWithDeadline(loadPage: PrtsCharacterPageLoader, url: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const onCancel = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onCancel, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException("PRTS 分类加载超时", "TimeoutError")), 12_000);
  let onAbort: () => void = () => undefined;
  const cancelled = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([loadPage(url, controller.signal), cancelled]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCancel);
    controller.signal.removeEventListener("abort", onAbort);
  }
}

export class PrtsOperatorSearch {
  constructor(private readonly options: { cacheFile: string; loadPage: PrtsCharacterPageLoader; now?(): number }) {}

  async find(query: string, signal?: AbortSignal): Promise<string[]> {
    signal?.throwIfAborted();
    const fragments = normalize(query).split(/\s+/).filter(Boolean);
    if (!fragments.length) return [];
    const names = await this.names(signal);
    signal?.throwIfAborted();
    const queryName = fragments.join(" ");
    const rank = (name: string) => normalize(name) === queryName ? 0 : normalize(name).startsWith(fragments[0]!) ? 1 : 2;
    return [...new Set(names)].filter(name => fragments.every(part => normalize(name).includes(part)))
      .sort((a, b) => rank(a) - rank(b) || normalize(a).localeCompare(normalize(b), "zh-CN") || a.localeCompare(b, "zh-CN"));
  }

  private async names(signal?: AbortSignal): Promise<string[]> {
    const now = this.options.now?.() ?? Date.now();
    let cached: NameCache | undefined;
    try {
      const result = await readJsonFile(this.options.cacheFile, signal);
      if (result.status === "valid" && validCache(result.value, now)) cached = result.value;
    } catch { signal?.throwIfAborted(); }
    if (cached && now - cached.fetchedAt < DAY) return cached.names;
    try {
      const names = new Set<string>();
      const visited = new Set<string>();
      let url: string | undefined = SOURCE;
      for (let index = 0; url; index++) {
        signal?.throwIfAborted();
        if (index >= 10) throw new Error("干员分类分页超过上限");
        const identity = pageIdentity(url);
        if (visited.has(identity)) throw new Error("干员分类分页循环");
        visited.add(identity);
        const page = await loadWithDeadline(this.options.loadPage, url, signal);
        signal?.throwIfAborted();
        const finalUrl = categoryUrl(page.finalUrl);
        const finalIdentity = pageIdentity(finalUrl);
        if (finalIdentity !== identity && visited.has(finalIdentity)) throw new Error("干员分类分页重定向循环");
        visited.add(finalIdentity);
        const parsed = parseOperatorCategoryPage(page.html, finalUrl);
        for (const name of parsed.names) names.add(name);
        if (names.size > MAX_NAMES) throw new Error("干员分类名称数量过大");
        url = parsed.next;
      }
      const value: NameCache = { schemaVersion: 1, source: SOURCE, fetchedAt: now, names: [...names] };
      try { await commitJsonAtomically(this.options.cacheFile, value, signal ? { signal } : {}); }
      catch { signal?.throwIfAborted(); }
      signal?.throwIfAborted();
      return value.names;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof Error && error.name === "AbortError") throw error;
      if (cached) return cached.names;
      throw error;
    }
  }
}
