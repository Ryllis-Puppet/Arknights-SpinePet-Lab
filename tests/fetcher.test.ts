import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { digestFile, downloadCached } from "../src/main/fetcher.js";

const created: string[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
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
});
