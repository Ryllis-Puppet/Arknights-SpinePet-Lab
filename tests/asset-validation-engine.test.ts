import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { AssetValidationEngine } from "../src/main/asset-validation/validation-engine.js";
import { inspectAndExerciseRuntime } from "../src/main/runtime-validator.js";
import type { CharacterManifest } from "../src/main/types.js";

it("reuses only actual matching content while validating hashes on every package inspection", async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-validation-"));
  try {
    await cp(join(process.cwd(), "assets/characters/银灰/默认/基建"), root, { recursive: true });
    const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8")) as CharacterManifest;
    const exercise = vi.fn(inspectAndExerciseRuntime), engine = new AssetValidationEngine(exercise);
    const first = await engine.inspectRuntime(manifest, root);
    first.warnings.push("caller mutation");
    expect((await engine.inspectPackage(join(root, "manifest.json"))).errors).toEqual([]);
    const second = await engine.inspectRuntime(manifest, root);
    expect(second.warnings).not.toContain("caller mutation"); expect(exercise).toHaveBeenCalledTimes(1);
    await writeFile(join(root, manifest.skeleton), "corrupt after cache warmup");
    expect((await engine.inspectPackage(join(root, "manifest.json"))).errors.length).toBeGreaterThan(0);
    await expect(engine.inspectRuntime(manifest, root)).rejects.toThrow();
    expect(exercise).toHaveBeenCalledTimes(2);
  } finally { await rm(root, { recursive: true, force: true }); }
});
