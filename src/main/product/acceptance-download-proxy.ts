import { assertPrtsUrl } from "../prts.js";
import type { DownloadOptions } from "../fetcher.js";

type FetchImplementation = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export function createAcceptanceDownloadFetch(
  baseUrlValue: string | undefined,
  fetchImpl: FetchImplementation = fetch,
): DownloadOptions["fetchResponse"] | undefined {
  if (!baseUrlValue) return undefined;
  const baseUrl = new URL(baseUrlValue);
  if (baseUrl.protocol !== "http:"
    || (baseUrl.hostname !== "127.0.0.1" && baseUrl.hostname !== "[::1]")) {
    throw new Error("受控下载验收源必须是明确的 loopback HTTP 地址（127.0.0.1 或 ::1）");
  }
  if (baseUrl.username || baseUrl.password || baseUrl.pathname !== "/"
    || baseUrl.search || baseUrl.hash) {
    throw new Error("受控下载验收源不得包含凭据、额外 path、query 或 fragment");
  }
  return async (sourceUrl, signal) => {
    assertPrtsUrl(sourceUrl);
    const target = new URL("asset", baseUrl);
    target.searchParams.set("source", sourceUrl);
    return fetchImpl(target, { redirect: "error", signal });
  };
}
