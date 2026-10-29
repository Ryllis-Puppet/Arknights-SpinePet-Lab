import { afterEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { assetFileResponse } from "../src/main/asset-protocol.js";

const created: string[] = [];

afterEach(async () => {
  await Promise.all(created.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("asset protocol file responses", () => {
  it("serves a valid resource whose absolute Windows path exceeds MAX_PATH", async () => {
    const root = await mkdtemp(join(process.cwd(), ".cache", "asset-protocol-"));
    created.push(root);
    const modelDir = join(root, "g", "x".repeat(150));
    const target = join(modelDir, "build_char_fixture_ambienceSynesthesia_4.skel");
    await mkdir(modelDir, { recursive: true });
    await writeFile(target, new Uint8Array([0x53, 0x50, 0x49, 0x4e, 0x45]));

    expect(resolve(target).length).toBeGreaterThan(260);
    const response = await assetFileResponse(target);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([
      0x53, 0x50, 0x49, 0x4e, 0x45,
    ]);
  });

  it("sets deterministic content types used by the renderer loaders", async () => {
    const root = await mkdtemp(join(process.cwd(), ".cache", "asset-protocol-mime-"));
    created.push(root);
    const cases = [
      ["model.png", "image/png"],
      ["model.atlas", "text/plain; charset=utf-8"],
      ["manifest.json", "application/json; charset=utf-8"],
    ] as const;

    for (const [name, contentType] of cases) {
      const target = join(root, name);
      await writeFile(target, name);
      const response = await assetFileResponse(target);
      expect(response.headers.get("content-type")).toBe(contentType);
    }
  });
});
