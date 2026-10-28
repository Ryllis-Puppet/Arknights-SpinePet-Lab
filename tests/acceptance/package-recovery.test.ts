import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localManifestPath } from "../../src/main/local-package.js";
import { modelIdentityFromManifest } from "../../src/main/model-descriptor.js";
import { downloadCharacter, downloadResolvedModel } from "../../src/main/package-manager.js";
import type {
  CharacterManifest,
  ModelDescriptor,
  ResolvedCharacter,
} from "../../src/main/types.js";

const sourceManifestPath = localManifestPath(
  join(process.cwd(), "assets", "characters"),
  "阿米娅(医疗)",
);
const created: string[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(created.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe.skipIf(!existsSync(sourceManifestPath))("character package recovery", () => {
  it("writes an exact trusted identity into a caller-owned staging directory with progress", async () => {
    await mkdir(join(process.cwd(), ".cache"), { recursive: true });
    const staging = await mkdtemp(join(process.cwd(), ".cache", "package-staging-"));
    created.push(staging);
    const sourceManifest = JSON.parse(
      await readFile(sourceManifestPath, "utf8"),
    ) as CharacterManifest;
    const sourceDir = dirname(sourceManifestPath);
    const model = descriptorFromManifest(sourceManifest, "ignored-legacy-location");
    const resolved = resolvedFromModel(sourceManifest, model);
    const sourceByUrl = new Map(sourceManifest.files.map((file) => [
      file.sourceUrl,
      join(sourceDir, file.file),
    ]));
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const source = sourceByUrl.get(String(input));
      if (!source) return new Response("not found", { status: 404 });
      return new Response(new Uint8Array(await readFile(source)));
    }));
    const progress: Array<{ filesCompleted: number; filesTotal: number }> = [];

    const downloaded = await downloadResolvedModel(
      resolved,
      modelIdentityFromManifest(sourceManifest),
      staging,
      { onProgress: (value) => progress.push(value) },
    );

    expect(downloaded.manifestPath).toBe(join(staging, "manifest.json"));
    expect(downloaded.manifest.localPackagePath).toBe("ignored-legacy-location");
    expect(progress.at(-1)).toEqual({
      filesCompleted: sourceManifest.files.length,
      filesTotal: sourceManifest.files.length,
      bytesReceived: expect.any(Number),
      bytesTotal: expect.any(Number),
    });
  });

  it("rebuilds a corrupt manifest through the verified download pipeline, then cache-hits", async () => {
    await mkdir(join(process.cwd(), ".cache"), { recursive: true });
    const assetsRoot = await mkdtemp(join(process.cwd(), ".cache", "package-recovery-"));
    created.push(assetsRoot);
    const modelDir = join(assetsRoot, "model");
    await mkdir(modelDir, { recursive: true });

    const sourceManifest = JSON.parse(
      await readFile(sourceManifestPath, "utf8"),
    ) as CharacterManifest;
    const sourceDir = dirname(sourceManifestPath);
    for (const file of sourceManifest.files) {
      const destination = join(modelDir, file.file);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(sourceDir, file.file), destination);
    }
    await writeFile(join(modelDir, "manifest.json"), '{"files":[', "utf8");

    const model = descriptorFromManifest(sourceManifest, modelDir);
    const resolved = resolvedFromModel(sourceManifest, model);
    const sourceByUrl = new Map(sourceManifest.files.map((file) => [
      file.sourceUrl,
      join(sourceDir, file.file),
    ]));
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const source = sourceByUrl.get(String(input));
      if (!source) return new Response("not found", { status: 404 });
      return new Response(new Uint8Array(await readFile(source)));
    });
    vi.stubGlobal("fetch", fetch);

    const rebuilt = await downloadCharacter(
      resolved,
      assetsRoot,
      model.skinId,
      model.modelType,
    );

    expect(rebuilt.cacheHits).toBe(0);
    expect(rebuilt.manifest.validation).toMatchObject({ status: "valid", errors: [] });
    expect(JSON.parse(await readFile(rebuilt.manifestPath, "utf8"))).toMatchObject({
      schemaVersion: 2,
      validation: { status: "valid", errors: [] },
    });
    expect(fetch).toHaveBeenCalledTimes(sourceManifest.files.length);

    fetch.mockClear();
    const retried = await downloadCharacter(
      resolved,
      assetsRoot,
      model.skinId,
      model.modelType,
    );
    expect(retried.cacheHits).toBe(sourceManifest.files.length);
    expect(fetch).not.toHaveBeenCalled();
  });
});

function descriptorFromManifest(
  sourceManifest: CharacterManifest,
  localPackagePath: string,
): ModelDescriptor {
  return {
    id: sourceManifest.modelId!,
    characterId: sourceManifest.internalId,
    characterName: sourceManifest.characterName,
    skinId: sourceManifest.skinId!,
    skinName: sourceManifest.skin,
    modelType: sourceManifest.modelType,
    assetPath: sourceManifest.assetPath!,
    localPackagePath,
    spineVersion: null,
    animations: [],
    capabilities: sourceManifest.capabilities!,
  };
}

function resolvedFromModel(
  sourceManifest: CharacterManifest,
  model: ModelDescriptor,
): ResolvedCharacter {
  return {
    id: sourceManifest.internalId,
    name: sourceManifest.characterName,
    source: "PRTS Wiki",
    sourcePage: sourceManifest.sourcePage,
    spineMetaUrl: sourceManifest.spineMetaUrl,
    resourcePrefix: sourceManifest.resourcePrefix,
    skins: [{ id: model.skinId, name: model.skinName, models: [model] }],
  };
}
