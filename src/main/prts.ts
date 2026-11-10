import type { PrtsSpineMeta } from "./types.js";

export const PRTS_ORIGIN = "https://prts.wiki";
export const PRTS_ASSET_ORIGIN = "https://torappu.prts.wiki";

export function characterPageUrl(name: string): string {
  return `${PRTS_ORIGIN}/w/${encodeURIComponent(name)}`;
}

export function parseCharacterPage(html: string, requestedName: string): {
  title: string;
  internalId: string;
} {
  const root = html.match(
    /<div\b[^>]*\bid=["']spine-root["'][^>]*>/i,
  )?.[0];
  if (!root) {
    throw new Error(`PRTS 页面“${requestedName}”没有 #spine-root 模型元数据`);
  }
  const internalId = root.match(/\bdata-id=["']([^"']+)["']/i)?.[1];
  if (!internalId) {
    throw new Error(`PRTS 页面“${requestedName}”未提供 data-id，不能猜测资源名`);
  }
  if (!/^char_[a-z0-9_]+$/i.test(internalId)) {
    throw new Error(`PRTS 返回了异常的角色内部 ID: ${internalId}`);
  }
  const title =
    canonicalPageTitle(html) ?? html
      .match(/<h1\b[^>]*\bid=["']firstHeading["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1]
      ?.replace(/<[^>]+>/g, "")
      .trim() ?? requestedName;
  return { title, internalId };
}

function canonicalPageTitle(html: string): string | undefined {
  // MediaWiki's display heading can be overridden independently of file titles.
  // Read only its JSON page configuration; never execute downloaded scripts.
  const start = /\bRLCONF\s*=\s*/.exec(html);
  if (!start) return undefined;
  const offset = start.index + start[0].length;
  if (html[offset] !== "{") throw new Error("PRTS 页面规范名称元数据不是对象");
  let depth = 0, quoted = false, escaped = false;
  for (let i = offset; i < html.length; i++) {
    const character = html[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === "{") depth++;
    else if (character === "}" && --depth === 0) {
      let title: unknown;
      try { title = (JSON.parse(html.slice(offset, i + 1)) as Record<string, unknown>).wgTitle; }
      catch { throw new Error("PRTS 页面规范名称元数据无法解析"); }
      if (typeof title !== "string" || !title.trim() || title.length > 160 || /[<>\u0000-\u001f]/.test(title)) {
        throw new Error("PRTS 页面规范名称无效");
      }
      return title.trim();
    }
  }
  throw new Error("PRTS 页面规范名称元数据不完整");
}

export function spineMetaUrl(internalId: string): string {
  if (!/^char_[a-z0-9_]+$/i.test(internalId)) {
    throw new Error(`Invalid PRTS character id: ${internalId}`);
  }
  return `${PRTS_ASSET_ORIGIN}/assets/char_spine/${internalId}/meta.json`;
}

export function validateMeta(value: unknown): PrtsSpineMeta {
  if (!value || typeof value !== "object") throw new Error("PRTS meta 不是对象");
  const meta = value as Partial<PrtsSpineMeta>;
  if (typeof meta.prefix !== "string" || typeof meta.name !== "string") {
    throw new Error("PRTS meta 缺少 prefix/name");
  }
  assertPrtsUrl(meta.prefix);
  if (!meta.skin || typeof meta.skin !== "object") {
    throw new Error("PRTS meta 缺少 skin 模型表");
  }
  for (const [skinName, models] of Object.entries(meta.skin)) {
    if (!models || typeof models !== "object") throw new Error(`皮肤 ${skinName} 无模型表`);
    for (const [kind, entry] of Object.entries(models)) {
      if (!entry || typeof entry.file !== "string" || !entry.file || entry.file.includes("..")
        || entry.file.startsWith("/") || entry.file.startsWith("\\")) {
        throw new Error(`皮肤 ${skinName}/${kind} 的 file 非法`);
      }
    }
  }
  return meta as PrtsSpineMeta;
}

export function assertPrtsUrl(value: string): URL {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !(host === "prts.wiki" || host.endsWith(".prts.wiki"))) {
    throw new Error(`拒绝非 PRTS 资源 URL: ${value}`);
  }
  return url;
}

