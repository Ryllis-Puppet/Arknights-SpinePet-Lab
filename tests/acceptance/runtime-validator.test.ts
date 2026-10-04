import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadLocalCharacterPackage,
  localManifestPath,
} from "../../src/main/local-package.js";
import { inspectAndExerciseRuntime } from "../../src/main/runtime-validator.js";

const assetsRoot = join(process.cwd(), "assets", "characters");
const defaultManifestPath = localManifestPath(assetsRoot, "阿米娅(医疗)");
const specialManifestPath = localManifestPath(
  assetsRoot,
  "阿米娅(医疗)",
  "寰宇独奏",
  "基建",
);

describe.skipIf(!existsSync(defaultManifestPath))("validated local default Spine package", () => {
  it("resolves and executes every Amiya animation with the 3.8 runtime", async () => {
    const localPackage = await loadLocalCharacterPackage(defaultManifestPath);
    const diagnostics = await inspectAndExerciseRuntime(
      localPackage.manifest,
      localPackage.modelDir,
    );

    expect(diagnostics.spineVersion).toBe("3.8.99");
    expect(diagnostics.texturePages).toEqual(localPackage.manifest.textures);
    expect(diagnostics.skins).toContain("default");
    expect(diagnostics.animations.map((animation) => animation.name)).toEqual([
      "Default",
      "Interact",
      "Move",
      "Relax",
      "Sit",
      "Sleep",
    ]);
    expect(diagnostics.animations.every((animation) => animation.duration >= 0)).toBe(true);
    expect(diagnostics.attachments.MeshAttachment).toBeGreaterThan(0);
    expect(diagnostics.attachments.ClippingAttachment).toBeGreaterThan(0);
    expect(diagnostics.weightedMeshes).toBeGreaterThan(0);
    expect(diagnostics.timelines.DeformTimeline).toBeGreaterThan(0);
    expect(diagnostics.timelines.DrawOrderTimeline).toBeGreaterThan(0);
    expect(diagnostics.ikConstraints).toBeGreaterThan(0);
    expect(diagnostics.transformConstraints).toBeGreaterThan(0);
    expect(diagnostics.warnings).toEqual([]);
  });
});

describe.skipIf(!existsSync(specialManifestPath))("validated local Special Spine package", () => {
  it("loads the Special-capable skin discovered from PRTS metadata", async () => {
    const localPackage = await loadLocalCharacterPackage(specialManifestPath);
    const diagnostics = await inspectAndExerciseRuntime(
      localPackage.manifest,
      localPackage.modelDir,
    );
    expect(localPackage.manifest.schemaVersion).toBe(2);
    expect(localPackage.manifest.capabilities?.special).toEqual({
      status: "available",
      animation: "Special",
    });
    expect(diagnostics.animations.map((animation) => animation.name)).toEqual([
      "Default",
      "Interact",
      "Move",
      "Relax",
      "Sit",
      "Sleep",
      "Special",
    ]);
    expect(diagnostics.animations.find((animation) => animation.name === "Special")?.duration)
      .toBeCloseTo(21.5667, 3);
  });
});
