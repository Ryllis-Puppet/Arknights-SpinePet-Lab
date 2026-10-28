import { describe, expect, it, vi } from "vitest";
import { createAcceptanceDownloadFetch } from "../src/main/product/acceptance-download-proxy.js";

describe("controlled product download acceptance source", () => {
  it("is disabled unless an explicit loopback base URL is configured", () => {
    expect(createAcceptanceDownloadFetch(undefined)).toBeUndefined();
    expect(() => createAcceptanceDownloadFetch("https://example.com/"))
      .toThrow(/loopback|127\.0\.0\.1/i);
    expect(() => createAcceptanceDownloadFetch("http://127.0.0.1:8080/path?token=secret"))
      .toThrow(/query|path|验收/i);
  });

  it("rechecks the trusted PRTS source and proxies only to the configured loopback server", async () => {
    const fetchImpl = vi.fn(async () => new Response("fixture", { status: 200 }));
    const controlled = createAcceptanceDownloadFetch(
      "http://127.0.0.1:38191/",
      fetchImpl,
    );
    if (!controlled) throw new Error("expected controlled fetch");

    await expect(controlled(
      "https://torappu.prts.wiki/assets/char_spine/char_172_svrash/build_char_172_svrash.skel",
      new AbortController().signal,
    )).resolves.toBeInstanceOf(Response);

    const [target, init] = fetchImpl.mock.calls[0]!;
    const url = new URL(String(target));
    expect(`${url.protocol}//${url.host}${url.pathname}`).toBe("http://127.0.0.1:38191/asset");
    expect(url.searchParams.get("source")).toMatch(/^https:\/\/torappu\.prts\.wiki\//);
    expect(init).toMatchObject({ redirect: "error" });
    await expect(controlled("http://127.0.0.1/forged.skel", new AbortController().signal))
      .rejects.toThrow(/PRTS.*URL|非 PRTS/i);
  });
});
