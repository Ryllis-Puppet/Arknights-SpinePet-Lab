import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { assertPrtsUrl } from "./prts.js";

const USER_AGENT =
  "Arknights-SpinePet-Lab/0.1 (+local cache; low-rate PRTS Wiki client)";
let lastRequestAt = 0;

async function rateLimit(): Promise<void> {
  const wait = Math.max(0, 350 - (Date.now() - lastRequestAt));
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

export async function fetchPrts(urlValue: string): Promise<Response> {
  assertPrtsUrl(urlValue);
  await rateLimit();
  const response = await fetch(urlValue, {
    redirect: "manual",
    headers: { "user-agent": USER_AGENT, accept: "*/*" },
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (!location) throw new Error(`PRTS redirect ${response.status} without Location`);
    const redirected = new URL(location, urlValue).href;
    assertPrtsUrl(redirected);
    return fetchPrts(redirected);
  }
  if (!response.ok) throw new Error(`GET ${urlValue}: HTTP ${response.status}`);
  return response;
}

export async function fetchJson(url: string): Promise<unknown> {
  return (await fetchPrts(url)).json();
}

export async function downloadCached(
  url: string,
  destination: string,
  expected?: { bytes: number; sha256: string },
): Promise<{
  bytes: number;
  sha256: string;
  cacheHit: boolean;
}> {
  try {
    const existing = await readFile(destination);
    const info = digest(existing);
    if (!expected || (info.bytes === expected.bytes && info.sha256 === expected.sha256)) {
      return { ...info, cacheHit: true };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const data = new Uint8Array(await (await fetchPrts(url)).arrayBuffer());
  await mkdir(dirname(destination), { recursive: true });
  const temporary = `${destination}.tmp`;
  await writeFile(temporary, data);
  await rename(temporary, destination);
  return { ...digest(data), cacheHit: false };
}

export async function digestFile(path: string): Promise<{ bytes: number; sha256: string }> {
  const info = await stat(path);
  const data = await readFile(path);
  return { bytes: info.size, sha256: createHash("sha256").update(data).digest("hex") };
}

function digest(data: Uint8Array): { bytes: number; sha256: string } {
  return {
    bytes: data.byteLength,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}

