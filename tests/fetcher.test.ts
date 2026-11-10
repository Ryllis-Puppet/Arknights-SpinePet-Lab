import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { digestFile, downloadCached, fetchPrts } from "../src/main/fetcher.js";

const created: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
  await Promise.all(created.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function temporaryDirectory(): Promise<string> {
  await mkdir(join(process.cwd(), ".cache"), { recursive: true });
  const directory = await mkdtemp(join(process.cwd(), ".cache", "fetcher-"));
  created.push(directory);
  return directory;
}

const assetUrl = "https://torappu.prts.wiki/assets/char_spine/test.bin";

describe("verified asset download cache", () => {
  it("spaces concurrent PRTS requests and cancels a queued caller without sending it", async () => {
    const starts: Array<{ url: string; time: number }> = [];
    vi.stubGlobal("fetch", async (url: string) => { starts.push({ url, time: performance.now() }); return new Response("ok"); });
    await fetchPrts("https://prts.wiki/seed");
    starts.length = 0;
    const controller = new AbortController();
    const first = fetchPrts("https://prts.wiki/first");
    const cancelled = fetchPrts("https://prts.wiki/cancelled", controller.signal).catch(error => error.name);
    const rest = [fetchPrts("https://prts.wiki/second"), fetchPrts("https://prts.wiki/third")];
    controller.abort();
    await first; await Promise.all(rest);
    expect(await cancelled).toBe("AbortError");
    expect(starts.map(start => start.url)).toEqual(["https://prts.wiki/first", "https://prts.wiki/second", "https://prts.wiki/third"]);
    expect(starts[1]!.time - starts[0]!.time).toBeGreaterThanOrEqual(325);
    expect(starts[2]!.time - starts[1]!.time).toBeGreaterThanOrEqual(325);
  });
  it("redownloads an existing asset when no valid manifest digest is available", async () => {
    const directory = await temporaryDirectory();
    const destination = join(directory, "test.bin");
    await writeFile(destination, "unverified-old-data");
    const fetch = vi.fn(async () => new Response("verified-new-data"));
    vi.stubGlobal("fetch", fetch);

    const result = await downloadCached(assetUrl, destination);

    expect(result.cacheHit).toBe(false);
    expect(await readFile(destination, "utf8")).toBe("verified-new-data");
    expect(fetch).toHaveBeenCalledOnce();
    expect(await readdir(directory)).toEqual(["test.bin"]);

    fetch.mockClear();
    await expect(downloadCached(assetUrl, destination, {
      bytes: result.bytes,
      sha256: result.sha256,
    })).resolves.toEqual({ ...result, cacheHit: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reuses a file only when a manifest digest verifies it", async () => {
    const directory = await temporaryDirectory();
    const destination = join(directory, "test.bin");
    await writeFile(destination, "verified-data");
    const expected = await digestFile(destination);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await expect(downloadCached(assetUrl, destination, expected)).resolves.toEqual({
      ...expected,
      cacheHit: true,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("aborts an in-flight network download without replacing the existing cache", async () => {
    const directory = await temporaryDirectory();
    const destination = join(directory, "test.bin");
    await writeFile(destination, "verified-old-data");
    const controller = new AbortController();
    let requestStarted!: () => void;
    const started = new Promise<void>((resolve) => { requestStarted = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: RequestInit) => {
      requestStarted();
      const signal = options?.signal;
      if (!signal) throw new Error("download did not forward an AbortSignal");
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }));

    const downloading = downloadCached(
      assetUrl,
      destination,
      { bytes: 1, sha256: "0".repeat(64) },
      { signal: controller.signal },
    );
    await started;
    controller.abort(new DOMException("exit", "AbortError"));

    await expect(downloading).rejects.toMatchObject({ name: "AbortError" });
    expect(await readFile(destination, "utf8")).toBe("verified-old-data");
    expect(await readdir(directory)).toEqual(["test.bin"]);
  });

  it("cancels a real throttled HTTP stream and removes partial output", async () => {
    const directory = await temporaryDirectory();
    const destination = join(directory, "stream.bin");
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-length": "12" });
      response.write("first-");
      setTimeout(() => response.end("second"), 500);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("HTTP fixture did not expose a port");
    const controller = new AbortController();
    const progress: number[] = [];

    const downloading = downloadCached(
      `http://127.0.0.1:${address.port}/slow.bin`,
      destination,
      undefined,
      {
        signal: controller.signal,
        fetchResponse: (url, signal) => fetch(url, { signal }),
        onProgress: ({ receivedBytes }) => {
          progress.push(receivedBytes);
          controller.abort(new DOMException("cancelled by user", "AbortError"));
        },
      },
    );

    await expect(downloading).rejects.toMatchObject({ name: "AbortError" });
    expect(progress[0]).toBeGreaterThan(0);
    await expect(readFile(destination)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readdir(directory)).toEqual([]);
  });

  it("times out a stalled real HTTP request", async () => {
    const directory = await temporaryDirectory();
    const destination = join(directory, "timeout.bin");
    const server = createServer(() => undefined);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("HTTP fixture did not expose a port");

    await expect(downloadCached(
      `http://127.0.0.1:${address.port}/never.bin`,
      destination,
      undefined,
      {
        timeoutMs: 30,
        fetchResponse: (url, signal) => fetch(url, { signal }),
      },
    )).rejects.toMatchObject({ name: "TimeoutError" });
    expect(await readdir(directory)).toEqual([]);
  });
});
