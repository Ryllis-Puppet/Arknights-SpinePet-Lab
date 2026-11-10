import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { assertPrtsUrl } from "./prts.js";
import { waitForShared } from "./abortable.js";

const USER_AGENT =
  "Rhodes-Island-Operator-Residence-Terminal/0.1 (+local cache; low-rate PRTS Wiki client)";
let lastRequestAt = 0;
let requestQueue = Promise.resolve();

async function rateLimit(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const turn = requestQueue.then(async () => {
    signal?.throwIfAborted();
    const wait = Math.max(0, 350 - (Date.now() - lastRequestAt));
    if (wait) await delay(wait, undefined, { signal });
    signal?.throwIfAborted();
    lastRequestAt = Date.now();
  });
  requestQueue = turn.catch(() => {});
  return waitForShared(turn, signal);
}

export async function fetchPrts(urlValue: string, signal?: AbortSignal): Promise<Response> {
  assertPrtsUrl(urlValue);
  await rateLimit(signal);
  const response = await fetch(urlValue, {
    redirect: "manual",
    headers: { "user-agent": USER_AGENT, accept: "*/*" },
    signal: signal ?? null,
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (!location) throw new Error(`PRTS redirect ${response.status} without Location`);
    const redirected = new URL(location, urlValue).href;
    assertPrtsUrl(redirected);
    return fetchPrts(redirected, signal);
  }
  if (!response.ok) throw new Error(`GET ${urlValue}: HTTP ${response.status}`);
  return response;
}

export async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  return (await fetchPrts(url, signal)).json();
}

export interface DownloadOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?(progress: { receivedBytes: number; totalBytes: number | null }): void;
  fetchResponse?(url: string, signal: AbortSignal): Promise<Response>;
}

export async function downloadCached(
  url: string,
  destination: string,
  expected?: { bytes: number; sha256: string },
  options: DownloadOptions = {},
): Promise<{
  bytes: number;
  sha256: string;
  cacheHit: boolean;
}> {
  const signal = downloadSignal(options.signal, options.timeoutMs ?? 30_000);
  signal?.throwIfAborted();
  try {
    const existing = await readFile(destination);
    signal?.throwIfAborted();
    const info = digest(existing);
    if (expected && info.bytes === expected.bytes && info.sha256 === expected.sha256) {
      return { ...info, cacheHit: true };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const response = await (options.fetchResponse
    ? options.fetchResponse(url, signal)
    : fetchPrts(url, signal));
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  const data = await readDownloadBody(response, signal, options.onProgress);
  signal?.throwIfAborted();
  await mkdir(dirname(destination), { recursive: true });
  const temporary = join(
    dirname(destination),
    `.${basename(destination)}.${process.pid}.${randomUUID()}.tmp`,
  );
  let committed = false;
  try {
    await writeFile(temporary, data, { signal });
    signal?.throwIfAborted();
    await rename(temporary, destination);
    committed = true;
    return { ...digest(data), cacheHit: false };
  } finally {
    if (!committed) {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  }
}

async function readDownloadBody(
  response: Response,
  signal: AbortSignal,
  onProgress?: DownloadOptions["onProgress"],
): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  const parsedTotal = declared === null ? null : Number(declared);
  const totalBytes = parsedTotal !== null && Number.isSafeInteger(parsedTotal) && parsedTotal >= 0
    ? parsedTotal
    : null;
  if (!response.body) {
    const data = new Uint8Array(await response.arrayBuffer());
    signal.throwIfAborted();
    onProgress?.({ receivedBytes: data.byteLength, totalBytes });
    return data;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      chunks.push(chunk.value);
      receivedBytes += chunk.value.byteLength;
      onProgress?.({ receivedBytes, totalBytes });
      signal.throwIfAborted();
    }
  } finally {
    if (signal.aborted) await reader.cancel(signal.reason).catch(() => undefined);
    reader.releaseLock();
  }
  const data = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

function downloadSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("Invalid download timeout");
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function digestFile(
  path: string,
  signal?: AbortSignal,
): Promise<{ bytes: number; sha256: string }> {
  signal?.throwIfAborted();
  const info = await stat(path);
  signal?.throwIfAborted();
  const data = await readFile(path, signal ? { signal } : undefined);
  signal?.throwIfAborted();
  return { bytes: info.size, sha256: createHash("sha256").update(data).digest("hex") };
}

function digest(data: Uint8Array): { bytes: number; sha256: string } {
  return {
    bytes: data.byteLength,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}

