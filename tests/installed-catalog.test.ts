import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InstalledCatalog,
  type InstalledPackageInspection,
} from "../src/main/product/installed-catalog.js";
import {
  GenerationStore,
  generationStoreRoot,
} from "../src/main/product/generation-store.js";
import { modelIdentityFromManifest } from "../src/main/model-descriptor.js";
import type { CharacterManifest } from "../src/main/types.js";
import * as runtimeValidator from "../src/main/runtime-validator.js";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, {
    recursive: true,
    force: true,
  })));
});

describe("InstalledCatalog", () => {
  it("refreshes only the new committed identity while retaining unrelated and legacy entries", async () => {
    const root = await temporaryRoot();
    const a = manifest("char_a", "A", "默认", "默认", "基建");
    const b = manifest("char_b", "B", "默认", "默认", "基建");
    await writeManifest(root, a); await writeManifest(root, b);
    const inspect = vi.fn(fakeInspector());
    const store = new GenerationStore({ characterPackagesRoot: root, inspectPackage: fakeInspector() });
    const catalog = new InstalledCatalog({ characterPackagesRoot: root, generationStore: store, inspectPackage: inspect });
    await catalog.scan(); inspect.mockClear();
    const identity = modelIdentityFromManifest(a);
    const populate = async (staging: string) => { await writeFile(join(staging, "manifest.json"), JSON.stringify(a)); };
    const first = await store.install(identity, populate);
    const snapshot = await catalog.refreshCommitted(first);
    expect(inspect.mock.calls.map(call => call[0])).toEqual([first.manifestPath]);
    expect(snapshot.entries).toHaveLength(2);
    expect(snapshot.entries.every(entry => entry.launchable)).toBe(true);
    inspect.mockClear();
    const second = await store.install(identity, populate);
    const replaced = await catalog.refreshCommitted(second);
    expect(inspect.mock.calls.map(call => call[0])).toEqual([second.manifestPath]);
    expect(replaced.entries).toHaveLength(2);
    expect(replaced.entries.find(entry => entry.identity?.characterId === "char_a")?.id)
      .not.toBe(snapshot.entries.find(entry => entry.identity?.characterId === "char_a")?.id);
    // A new invalid committed generation must not fall back to a stale valid one.
    inspect.mockImplementation(async path => ({ ...(await fakeInspector()(path)), errors: ["damaged"] }));
    const invalid = await catalog.refreshCommitted(second);
    expect(invalid.entries.find(entry => entry.identity?.characterId === "char_a")).toMatchObject({ launchable: false });
    expect(invalid.entries.find(entry => entry.identity?.characterId === "char_b")).toMatchObject({ launchable: true });
  });
  it("reuses diagnostics only for unchanged hash-verified packages and isolates returned data",async()=>{
    const root=await temporaryRoot();
    await cp(join(process.cwd(),"assets/characters/银灰/默认/基建"),root,{recursive:true});
    const catalog=new InstalledCatalog({characterPackagesRoot:root});
    const snapshot=await catalog.scan(),identity=snapshot.entries[0]!.identity!;
    const inspect=vi.spyOn(runtimeValidator,"inspectAndExerciseRuntime");
    try {
      const [first]=await Promise.all([catalog.prepareInstalled(identity),catalog.prepareInstalled(identity)]);first!.diagnostics.warnings.push("caller-owned mutation");
      const second=await catalog.prepareInstalled(identity);
      expect(inspect).toHaveBeenCalledTimes(1);
      expect(second.diagnostics.warnings).not.toContain("caller-owned mutation");
      const file=join(root,"manifest.json");
      const manifest=JSON.parse(await readFile(file,"utf8"));manifest.validation.checkedAt="2026-11-08T00:00:00.000Z";
      await writeFile(file,JSON.stringify(manifest));
      await catalog.prepareInstalled(identity);expect(inspect).toHaveBeenCalledTimes(2);
      await writeFile(join(root,manifest.skeleton),"damaged after cache warmup");
      await expect(catalog.prepareInstalled(identity)).rejects.toThrow("校验失败");
      expect(inspect).toHaveBeenCalledTimes(2);
    }finally{inspect.mockRestore();}
  });
  it("returns an empty serializable catalog for a missing controlled root", async () => {
    const parent = await temporaryRoot();
    const root = join(parent, "not-created");

    const snapshot = await new InstalledCatalog({ characterPackagesRoot: root }).scan();

    expect(snapshot).toEqual({ entries: [], scanErrors: [] });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  it("recognizes one valid model through the production validators", async () => {
    const root = await temporaryRoot();
    const target = join(root, "银灰", "默认", "基建");
    await cp(
      join(process.cwd(), "assets", "characters", "银灰", "默认", "基建"),
      target,
      { recursive: true },
    );

    const snapshot = await new InstalledCatalog({ characterPackagesRoot: root }).scan();

    expect(snapshot.scanErrors).toEqual([]);
    expect(snapshot.entries).toEqual([
      expect.objectContaining({
        identity: {
          characterId: expect.any(String),
          skinId: "默认",
          modelId: "默认/基建",
        },
        characterName: "银灰",
        skinName: "默认",
        modelType: "基建",
        validity: "VALID",
        launchable: true,
        errors: [],
      }),
    ]);
    expect(JSON.stringify(snapshot)).not.toContain(root);
  });

  it("launches only the committed generation and ignores staging leftovers", async () => {
    const root = await temporaryRoot();
    const source = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");
    const sourceManifest = JSON.parse(
      await readFile(join(source, "manifest.json"), "utf8"),
    ) as CharacterManifest;
    const identity = modelIdentityFromManifest(sourceManifest);
    const store = new GenerationStore({ characterPackagesRoot: root });
    const first = await store.install(identity, (staging) => cp(source, staging, { recursive: true }));
    const firstCatalog=await new InstalledCatalog({characterPackagesRoot:root}).scan();
    const second = await store.install(identity, (staging) => cp(source, staging, { recursive: true }));
    const storeRoot = generationStoreRoot(root);
    await mkdir(join(storeRoot, "leftover", "s", "partial"), { recursive: true });
    await writeFile(
      join(storeRoot, "leftover", "s", "partial", "manifest.json"),
      JSON.stringify(sourceManifest),
      "utf8",
    );

    const catalog = new InstalledCatalog({ characterPackagesRoot: root });
    const snapshot = await catalog.scan();
    const prepared = await catalog.prepareInstalled(identity);

    expect(snapshot.entries).toEqual([
      expect.objectContaining({ identity, validity: "VALID", launchable: true }),
    ]);
    expect(prepared.localPackage.modelDir).toBe(dirname(second.manifestPath));
    expect(prepared.localPackage.modelDir).not.toBe(dirname(first.manifestPath));
    expect(snapshot.entries[0]!.id).not.toBe(firstCatalog.entries[0]!.id);
  });

  it("prefers an explicit committed generation over a legacy package with the same identity", async () => {
    const root = await temporaryRoot();
    const source = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");
    const legacy = join(root, "银灰", "默认", "基建");
    await cp(source, legacy, { recursive: true });
    const manifest = JSON.parse(await readFile(join(source, "manifest.json"), "utf8")) as CharacterManifest;
    const identity = modelIdentityFromManifest(manifest);
    const committed = await new GenerationStore({ characterPackagesRoot: root })
      .install(identity, (staging) => cp(source, staging, { recursive: true }));
    const catalog = new InstalledCatalog({ characterPackagesRoot: root });

    const snapshot = await catalog.scan();
    const prepared = await catalog.prepareInstalled(identity);

    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]).toMatchObject({ identity, validity: "VALID", launchable: true });
    expect(prepared.localPackage.modelDir).toBe(dirname(committed.manifestPath));
  });

  it("surfaces a corrupt committed pointer without selecting an arbitrary generation", async () => {
    const root = await temporaryRoot();
    const source = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");
    const manifest = JSON.parse(await readFile(join(source, "manifest.json"), "utf8")) as CharacterManifest;
    const identity = modelIdentityFromManifest(manifest);
    const committed = await new GenerationStore({ characterPackagesRoot: root })
      .install(identity, (staging) => cp(source, staging, { recursive: true }));
    await writeFile(
      join(dirname(dirname(dirname(committed.manifestPath))), "committed.json"),
      "{broken",
      "utf8",
    );

    const catalog = new InstalledCatalog({ characterPackagesRoot: root });
    const snapshot = await catalog.scan();

    expect(snapshot.entries).toEqual([]);
    expect(snapshot.scanErrors.join("\n")).toMatch(/committed pointer.*损坏/i);
    await expect(catalog.prepareInstalled(identity)).rejects.toThrow(/不可启动/);
  });

  it("keeps the old committed model launchable after a replacement install fails", async () => {
    const root = await temporaryRoot();
    const source = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");
    const manifest = JSON.parse(await readFile(join(source, "manifest.json"), "utf8")) as CharacterManifest;
    const identity = modelIdentityFromManifest(manifest);
    const store = new GenerationStore({ characterPackagesRoot: root });
    const first = await store.install(identity, (staging) => cp(source, staging, { recursive: true }));
    await expect(store.install(identity, async (staging) => {
      await cp(source, staging, { recursive: true });
      await writeFile(join(staging, "manifest.json"), "{broken", "utf8");
    })).rejects.toThrow();
    const restartedCatalog = new InstalledCatalog({ characterPackagesRoot: root });

    await restartedCatalog.scan();
    const prepared = await restartedCatalog.prepareInstalled(identity);

    expect(prepared.localPackage.modelDir).toBe(dirname(first.manifestPath));
  });

  it("revalidates the committed files immediately before preparing a launch", async () => {
    const root = await temporaryRoot();
    const target = join(root, "银灰", "默认", "基建");
    await cp(
      join(process.cwd(), "assets", "characters", "银灰", "默认", "基建"),
      target,
      { recursive: true },
    );
    const catalog = new InstalledCatalog({ characterPackagesRoot: root });
    const snapshot = await catalog.scan();
    const identity = snapshot.entries[0]?.identity;
    expect(identity).toBeTruthy();
    await expect(catalog.prepareInstalled(identity!)).resolves.toMatchObject({
      request: { ...identity, characterName: "银灰", skinName: "默认", modelType: "基建" },
      localPackage: { modelDir: target },
    });

    const manifest = JSON.parse(await readFile(join(target, "manifest.json"), "utf8")) as CharacterManifest;
    await writeFile(join(target, manifest.skeleton), "tampered after scan", "utf8");

    await expect(catalog.prepareInstalled(identity!)).rejects.toThrow(/SHA-256|校验失败/);
  });

  it("never prepares an identity that is absent or conflicted in the current scan", async () => {
    const root = await temporaryRoot();
    const duplicate = manifest("char_dup", "重复角色", "skin", "皮肤", "基建");
    await writeManifest(root, duplicate, "copy-a");
    await writeManifest(root, duplicate, "copy-b");
    const catalog = new InstalledCatalog({
      characterPackagesRoot: root,
      inspectPackage: fakeInspector(),
    });
    await catalog.scan();

    await expect(catalog.prepareInstalled({
      characterId: "char_dup",
      skinId: "skin",
      modelId: "skin/基建",
    })).rejects.toThrow(/不可启动|冲突|不存在/);
  });

  it("sorts multiple characters, skins, and models by stable identity", async () => {
    const root = await temporaryRoot();
    const manifests = [
      manifest("char_b", "B", "skin_2", "二号皮肤", "背面"),
      manifest("char_a", "A", "skin_1", "一号皮肤", "正面"),
      manifest("char_a", "A", "skin_1", "一号皮肤", "基建"),
    ];
    for (const value of manifests) await writeManifest(root, value);
    const inspectPackage = fakeInspector();

    const snapshot = await new InstalledCatalog({
      characterPackagesRoot: root,
      inspectPackage,
    }).scan();

    expect(snapshot.entries.map((entry) => entry.identity?.modelId)).toEqual([
      "skin_1/基建",
      "skin_1/正面",
      "skin_2/背面",
    ]);
    expect(snapshot.entries.every((entry) => entry.launchable)).toBe(true);
  });

  it("keeps corrupt manifests visible with path-derived labels", async () => {
    const root = await temporaryRoot();
    const manifestPath = join(root, "损坏角色", "损坏皮肤", "基建", "manifest.json");
    await mkdir(dirname(manifestPath), { recursive: true });
    await writeFile(manifestPath, "{ broken", "utf8");

    const snapshot = await new InstalledCatalog({ characterPackagesRoot: root }).scan();

    expect(snapshot.entries).toEqual([
      expect.objectContaining({
        identity: null,
        characterName: "损坏角色",
        skinName: "损坏皮肤",
        modelType: "基建",
        validity: "INVALID",
        launchable: false,
        errors: [expect.stringMatching(/manifest.*JSON|JSON.*manifest/i)],
      }),
    ]);
    expect(JSON.stringify(snapshot)).not.toContain(root);
  });

  it("reports missing resources and SHA-256 mismatches without making them launchable", async () => {
    const root = await temporaryRoot();
    const missing = manifest("char_missing", "缺文件", "默认", "默认", "基建");
    const mismatch = manifest("char_hash", "哈希错误", "默认", "默认", "基建");
    const missingPath = await writeManifest(root, missing);
    const mismatchPath = await writeManifest(root, mismatch);
    await writeFile(join(dirname(mismatchPath), mismatch.skeleton), "wrong", "utf8");
    await writeFile(join(dirname(mismatchPath), mismatch.atlas), `${mismatch.textures[0]}\n`, "utf8");
    await writeFile(join(dirname(mismatchPath), mismatch.textures[0]!), "wrong", "utf8");

    const snapshot = await new InstalledCatalog({ characterPackagesRoot: root }).scan();
    const byCharacter = new Map(snapshot.entries.map((entry) => [entry.characterName, entry]));

    expect(byCharacter.get("缺文件")).toMatchObject({ validity: "INVALID", launchable: false });
    expect(byCharacter.get("缺文件")?.errors.join("\n")).toMatch(/无法读取/);
    expect(byCharacter.get("哈希错误")).toMatchObject({ validity: "INVALID", launchable: false });
    expect(byCharacter.get("哈希错误")?.errors.join("\n")).toMatch(/SHA-256 不符/);
    expect(JSON.stringify(snapshot)).not.toContain(root);
  });

  it("deduplicates the same identity into one safe conflict entry", async () => {
    const root = await temporaryRoot();
    const duplicate = manifest("char_dup", "重复角色", "skin", "皮肤", "基建");
    await writeManifest(root, duplicate, "copy-a");
    await writeManifest(root, duplicate, "copy-b");

    const snapshot = await new InstalledCatalog({
      characterPackagesRoot: root,
      inspectPackage: fakeInspector(),
    }).scan();

    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]).toMatchObject({
      identity: { characterId: "char_dup", skinId: "skin", modelId: "skin/基建" },
      validity: "INVALID",
      launchable: false,
    });
    expect(snapshot.entries[0]?.errors.join("\n")).toMatch(/重复|identity/i);
  });

  it("isolates one package inspection failure from other installed models", async () => {
    const root = await temporaryRoot();
    const good = manifest("char_good", "正常角色", "默认", "默认", "基建");
    const bad = manifest("char_bad", "异常角色", "默认", "默认", "基建");
    await writeManifest(root, good);
    await writeManifest(root, bad);
    const inspectPackage = vi.fn(async (manifestPath: string): Promise<InstalledPackageInspection> => {
      const value = JSON.parse(await readFile(manifestPath, "utf8")) as CharacterManifest;
      if (value.internalId === "char_bad") throw new Error(`boom at ${manifestPath}`);
      return { manifest: value, errors: [] };
    });

    const snapshot = await new InstalledCatalog({
      characterPackagesRoot: root,
      inspectPackage,
    }).scan();

    expect(snapshot.entries).toHaveLength(2);
    expect(snapshot.entries.find((entry) => entry.characterName === "正常角色"))
      .toMatchObject({ validity: "VALID", launchable: true });
    expect(snapshot.entries.find((entry) => entry.characterName === "异常角色"))
      .toMatchObject({ validity: "INVALID", launchable: false });
    expect(snapshot.entries.find((entry) => entry.characterName === "异常角色")?.errors.join("\n"))
      .toContain("boom");
    expect(JSON.stringify(snapshot)).not.toContain(root);
  });
});

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "spinepet-catalog-"));
  temporaryRoots.push(root);
  return root;
}

function manifest(
  characterId: string,
  characterName: string,
  skinId: string,
  skinName: string,
  modelType: string,
): CharacterManifest {
  const skeleton = `${characterId}.skel`;
  const atlas = `${characterId}.atlas`;
  const texture = `${characterId}.png`;
  return {
    schemaVersion: 2,
    characterName,
    internalId: characterId,
    source: "PRTS Wiki",
    sourcePage: "https://prts.wiki/w/test",
    spineMetaUrl: "https://example.invalid/meta.json",
    skin: skinName,
    skinId,
    modelId: `${skinId}/${modelType}`,
    modelType,
    assetPath: "fixture/model",
    localPackagePath: "fixture/model",
    resourcePrefix: "https://example.invalid/",
    skeleton,
    atlas,
    textures: [texture],
    files: [skeleton, atlas, texture].map((file) => ({
      file,
      sourceUrl: `https://example.invalid/${file}`,
      bytes: 1,
      sha256: "0".repeat(64),
    })),
    spineVersion: "3.8.99",
    animations: [{ name: "Relax", duration: 1 }],
    capabilities: {
      relax: { status: "available", animation: "Relax" },
      move: { status: "unavailable", animation: null },
      interact: { status: "unavailable", animation: null },
      sit: { status: "unavailable", animation: null },
      sleep: { status: "unavailable", animation: null },
      special: { status: "unavailable", animation: null },
    },
    validation: { status: "valid", checkedAt: "2026-10-26T00:00:00.000Z", errors: [] },
  };
}

async function writeManifest(
  root: string,
  value: CharacterManifest,
  copyName?: string,
): Promise<string> {
  const manifestPath = join(
    root,
    copyName ?? value.characterName,
    value.skin,
    value.modelType,
    "manifest.json",
  );
  await mkdir(dirname(manifestPath), { recursive: true });
  await writeFile(manifestPath, JSON.stringify(value), "utf8");
  return manifestPath;
}

function fakeInspector(): (manifestPath: string) => Promise<InstalledPackageInspection> {
  return async (manifestPath) => ({
    manifest: JSON.parse(await readFile(manifestPath, "utf8")) as CharacterManifest,
    errors: [],
  });
}
