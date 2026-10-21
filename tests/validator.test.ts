import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validateManifest } from "../src/main/validator.js";
import { inspectAndExerciseRuntime } from "../src/main/runtime-validator.js";
import type { CharacterManifest } from "../src/main/types.js";

const created: string[] = [];
afterEach(async () => {
  await Promise.all(created.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("validateManifest", () => {
  it("does not begin resource validation after preparation is cancelled", async () => {
    const controller = new AbortController();
    controller.abort(new DOMException("exit", "AbortError"));
    const manifest = {
      schemaVersion: 1,
      characterName: "cancelled",
      internalId: "char_cancelled",
      source: "PRTS Wiki",
      sourcePage: "https://prts.wiki/w/cancelled",
      spineMetaUrl: "https://torappu.prts.wiki/assets/char_spine/cancelled/meta.json",
      skin: "默认",
      modelType: "基建",
      resourcePrefix: "https://torappu.prts.wiki/assets/char_spine/cancelled/",
      skeleton: "missing.skel",
      atlas: "missing.atlas",
      textures: [],
      files: [],
      spineVersion: null,
      animations: [],
      validation: { status: "invalid", checkedAt: new Date(0).toISOString(), errors: [] },
    } satisfies CharacterManifest;

    await expect(validateManifest(manifest, process.cwd(), controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  it("does not begin runtime validation after preparation is cancelled", async () => {
    const controller = new AbortController();
    controller.abort(new DOMException("exit", "AbortError"));
    const manifest = {
      schemaVersion: 1,
      characterName: "cancelled",
      internalId: "char_cancelled",
      source: "PRTS Wiki",
      sourcePage: "https://prts.wiki/w/cancelled",
      spineMetaUrl: "https://torappu.prts.wiki/assets/char_spine/cancelled/meta.json",
      skin: "默认",
      modelType: "基建",
      resourcePrefix: "https://torappu.prts.wiki/assets/char_spine/cancelled/",
      skeleton: "missing.skel",
      atlas: "missing.atlas",
      textures: [],
      files: [],
      spineVersion: null,
      animations: [],
      validation: { status: "invalid", checkedAt: new Date(0).toISOString(), errors: [] },
    } satisfies CharacterManifest;

    await expect(inspectAndExerciseRuntime(manifest, process.cwd(), controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  it("detects a corrupted cached file by its recorded SHA-256", async () => {
    await mkdir(join(process.cwd(), ".cache"), { recursive: true });
    const root = await mkdtemp(join(process.cwd(), ".cache", "validator-"));
    created.push(root);
    const data = Buffer.from("not a real spine binary");
    const atlas = Buffer.from("page.png\nsize: 1,1\n");
    await writeFile(join(root, "model.skel"), data);
    await writeFile(join(root, "model.atlas"), atlas);
    await writeFile(join(root, "page.png"), Buffer.from([1]));
    const digest = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
    const manifest = {
      schemaVersion: 1,
      characterName: "fixture",
      internalId: "char_fixture",
      source: "PRTS Wiki",
      sourcePage: "https://prts.wiki/w/fixture",
      spineMetaUrl: "https://torappu.prts.wiki/assets/char_spine/char_fixture/meta.json",
      skin: "默认",
      modelType: "基建",
      resourcePrefix: "https://torappu.prts.wiki/assets/char_spine/char_fixture/",
      skeleton: "model.skel",
      atlas: "model.atlas",
      textures: ["page.png"],
      files: [
        { file: "model.skel", sourceUrl: "https://torappu.prts.wiki/model.skel", bytes: data.length, sha256: "0".repeat(64) },
        { file: "model.atlas", sourceUrl: "https://torappu.prts.wiki/model.atlas", bytes: atlas.length, sha256: digest(atlas) },
        { file: "page.png", sourceUrl: "https://torappu.prts.wiki/page.png", bytes: 1, sha256: digest(Buffer.from([1])) },
      ],
      spineVersion: null,
      animations: [],
      validation: { status: "invalid", checkedAt: new Date(0).toISOString(), errors: [] },
    } satisfies CharacterManifest;
    const errors = await validateManifest(manifest, root);
    expect(errors).toContain("model.skel SHA-256 不符");
  });
});
