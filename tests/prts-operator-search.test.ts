import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrtsOperatorSearch, parseOperatorCategoryPage } from "../src/main/prts-operator-search.js";

const SOURCE = "https://prts.wiki/w/分类:干员";
const NEXT = "/index.php?title=%E5%88%86%E7%B1%BB:%E5%B9%B2%E5%91%98&pagefrom=烈夏#mw-pages";
const NOW = 1_800_000_000_000;
let directory: string;
let cacheFile: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "prts-name-search-"));
  cacheFile = join(directory, "names.json");
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(directory, { recursive: true, force: true });
});
function page(names: string[], next?: string) {
  return `<html><body><a title="正文链接">其他</a><div id="mw-pages">${next ? `<a href="${next.replaceAll("&", "&amp;")}">下一页</a>` : ""}<div class="mw-category-group"><h3>A</h3><ul>${names.map(name => `<li><a href="/w/example" title="${name}">${name}</a></li>`).join("")}</ul></div></div></body></html>`;
}
async function staleCache(source = SOURCE) {
  await writeFile(cacheFile, JSON.stringify({ schemaVersion: 1, source, fetchedAt: NOW - 86_400_001, names: ["阿米娅"] }));
}

describe("PRTS operator category names", () => {
  it("reads only category group titles, decodes entities, and follows every page", async () => {
    const visited: string[] = [];
    const search = new PrtsOperatorSearch({ cacheFile, now: () => NOW, loadPage: async url => {
      visited.push(url);
      return { finalUrl: url, html: visited.length === 1
        ? page(["阿米娅", "阿米娅(近卫)"], NEXT)
        : page(["阿米娅", "阿米娅(医疗)", "A&amp;B"]) };
    } });
    expect(await search.find("阿米娅")).toEqual(["阿米娅", "阿米娅(近卫)", "阿米娅(医疗)"]);
    const next = new URL("https://prts.wiki/w/" + encodeURIComponent("分类:干员"));
    next.searchParams.set("pagefrom", "烈夏");
    expect(visited).toEqual([SOURCE, next.href]);
    expect(await search.find("a&b")).toEqual(["A&B"]);
    expect(await search.find("正文")).toEqual([]);
    expect(JSON.parse(await readFile(cacheFile, "utf8"))).toMatchObject({ schemaVersion: 1, source: SOURCE, fetchedAt: NOW });
  });

  it("normalizes width/case and requires every whitespace-separated fragment", async () => {
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async url => ({ finalUrl: url,
      html: page(["12F", "a12F", "12F Beta", "12F Alpha", "阿米娅(医疗)", "医疗阿米娅"]) }) });
    expect(await search.find("１２ｆ")).toEqual(["12F", "12F Alpha", "12F Beta", "a12F"]);
    expect(await search.find(" １２Ｆ\tＢＥ ")).toEqual(["12F Beta"]);
    expect(await search.find("阿米娅 （医疗）")).toEqual(["阿米娅(医疗)"]);
    expect(await search.find("重装 罗德岛")).toEqual([]);
  });

  it("does not load for an empty query", async () => {
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async () => { throw new Error("must not load"); } });
    expect(await search.find(" \t ")).toEqual([]);
  });

  it("reuses fresh disk cache across instances and falls back to stale valid cache offline", async () => {
    await staleCache();
    const offline = new PrtsOperatorSearch({ cacheFile, now: () => NOW, loadPage: async () => { throw new Error("offline"); } });
    expect(await offline.find("米")).toEqual(["阿米娅"]);
    const online = new PrtsOperatorSearch({ cacheFile, now: () => NOW, loadPage: async url => ({ finalUrl: url, html: page(["阿米娅(医疗)"]) }) });
    expect(await online.find("米")).toEqual(["阿米娅(医疗)"]);
    expect(await new PrtsOperatorSearch({ cacheFile, now: () => NOW + 1000,
      loadPage: async url => ({ finalUrl: url, html: page(["银灰"]) }) }).find("米")).toEqual(["阿米娅(医疗)"]);
  });

  it("does not block results when cache writing fails", async () => {
    const search = new PrtsOperatorSearch({ cacheFile: directory, loadPage: async url => ({ finalUrl: url, html: page(["阿米娅"]) }) });
    expect(await search.find("米")).toEqual(["阿米娅"]);
  });

  it.each(["https://evil.example/w/分类:干员", "https://prts.wiki/w/其他分类"])("rejects untrusted cache source %s", async source => {
    await staleCache(source);
    const search = new PrtsOperatorSearch({ cacheFile, now: () => NOW, loadPage: async () => { throw new Error("offline"); } });
    await expect(search.find("米")).rejects.toThrow("offline");
  });

  it.each(["https://evil.example/index.php?title=分类:干员&pagefrom=A", "/index.php?title=分类:敌人&pagefrom=A", "/w/银灰", "/index.php?title=分类:干员&pagefrom=A&action=edit", "/w/分类:干员?action=edit", "/w/分类:干员?pagefrom=A&pagefrom=B"])("rejects invalid next URL %s", async next => {
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async url => ({ finalUrl: url, html: page(["阿米娅"], next) }) });
    await expect(search.find("米")).rejects.toThrow();
  });

  it("accepts equivalent pretty category pagination and removes browser-only fragments", () => {
    const next = new URL("https://prts.wiki/w/" + encodeURIComponent("分类:干员"));
    next.searchParams.set("pagefrom", "烈夏");
    expect(parseOperatorCategoryPage(page(["阿米娅"], "/w/分类:干员?pagefrom=烈夏#mw-pages"), SOURCE).next).toBe(next.href);
  });

  it("rejects an off-category final URL", async () => {
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async () => ({ finalUrl: "https://prts.wiki/w/银灰", html: page(["阿米娅"]) }) });
    await expect(search.find("米")).rejects.toThrow();
  });

  it("rejects pagination loops and never caches an incomplete index", async () => {
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async url => ({ finalUrl: url, html: page(["阿米娅"], NEXT) }) });
    await expect(search.find("米")).rejects.toThrow(/循环/);
    await expect(readFile(cacheFile)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects more than ten category pages", async () => {
    let count = 0;
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async url => ({ finalUrl: url, html: page([`干员${count}`], `/index.php?title=分类:干员&pagefrom=${++count}`) }) });
    await expect(search.find("干员")).rejects.toThrow(/分页/);
    expect(count).toBe(10);
  });

  it("detects the same pagination cursor despite reordered and recoded query parameters", async () => {
    let count = 0;
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async url => ({ finalUrl: url,
      html: page(["阿米娅"], ++count % 2 === 1 ? NEXT : "/index.php?pagefrom=烈夏&title=分类%3A干员#mw-pages") }) });
    await expect(search.find("米")).rejects.toThrow(/循环/);
    expect(count).toBe(2);
  });

  it("rejects more than 5000 distinct names across otherwise valid pages", async () => {
    let count = 0;
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async url => ({ finalUrl: url,
      html: page(Array.from({ length: 2501 }, (_, i) => `干员${count * 2501 + i}`), count++ === 0 ? NEXT : undefined) }) });
    await expect(search.find("干员")).rejects.toThrow(/数量/);
  });

  it("rejects an unclosed pagination anchor instead of caching a partial category", () => {
    const html = page(["阿米娅"], NEXT).replace("下一页</a>", "下一页");
    expect(() => parseOperatorCategoryPage(html, SOURCE)).toThrow();
  });

  it.each(["名".repeat(81), "../阿米娅", "阿米娅/医疗", "角色:阿米娅", " 阿米娅 "])("rejects names incompatible with character IPC: %s", name => {
    expect(() => parseOperatorCategoryPage(page([name]), SOURCE)).toThrow();
  });

  it("propagates cancellation without stale-cache fallback even if loader ignores it", async () => {
    await staleCache();
    const controller = new AbortController();
    let start!: () => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    const search = new PrtsOperatorSearch({ cacheFile, now: () => NOW, loadPage: async (_url, signal) => {
      expect(signal).toBeDefined();
      start();
      return new Promise(() => undefined);
    } });
    const pending = search.find("米", controller.signal);
    await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("enforces a 12-second per-page deadline and aborts the loader signal", async () => {
    vi.useFakeTimers();
    let observed: AbortSignal | undefined;
    let start!: () => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async (_url, signal) => {
      observed = signal;
      start();
      return new Promise(() => undefined);
    } });
    const pending = search.find("米");
    const assertion = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
    await started;
    await vi.advanceTimersByTimeAsync(12_000);
    await assertion;
    expect(observed?.aborted).toBe(true);
  });

  it("rejects an already cancelled search before reading cache", async () => {
    await staleCache();
    const controller = new AbortController();
    controller.abort();
    const search = new PrtsOperatorSearch({ cacheFile, loadPage: async () => { throw new Error("must not load"); } });
    await expect(search.find("米", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects malformed, oversized, or name-overflow pages", () => {
    expect(() => parseOperatorCategoryPage("<div>broken", SOURCE)).toThrow();
    expect(() => parseOperatorCategoryPage(page(["阿米娅"]).replace("</ul></div>", "</ul>"), SOURCE)).toThrow();
    expect(() => parseOperatorCategoryPage(page(["阿米娅"]) + " ".repeat(4_000_000), SOURCE)).toThrow();
    expect(() => parseOperatorCategoryPage(page(Array.from({ length: 5001 }, (_, i) => `干员${i}`)), SOURCE)).toThrow();
  });
});
