import { createHash } from "node:crypto";
import { cp, lstat, mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GenerationStore,
  generationStoreRoot,
  type GenerationPointerCommit,
} from "../src/main/product/generation-store.js";
import { modelIdentityFromManifest } from "../src/main/model-descriptor.js";
import type { CharacterManifest, ModelIdentity } from "../src/main/types.js";

const temporaryRoots: string[] = [];
const sourcePackage = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, {
    recursive: true,
    force: true,
  })));
});

describe("GenerationStore", () => {
  it("commits the first validated generation and resolves only its pointer", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();

    const committed = await store.install(identity, copySourcePackage);
    const snapshot = await store.scan();

    expect(snapshot.issues).toEqual([]);
    expect(snapshot.committed).toEqual([committed]);
    expect(committed.identity).toEqual(identity);
    expect(await lstat(committed.manifestPath)).toMatchObject({});
    expect(relative(root, committed.manifestPath).length).toBeLessThanOrEqual(100);
  });

  it("atomically advances one identity while retaining its last-known-good generation", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();
    const first = await store.install(identity, copySourcePackage);

    const second = await store.install(identity, copySourcePackage);
    const snapshot = await store.scan();

    expect(second.generationId).not.toBe(first.generationId);
    expect(snapshot.committed).toEqual([second]);
    await expect(readFile(first.manifestPath, "utf8")).resolves.toContain('"schemaVersion"');
    await expect(readFile(second.manifestPath, "utf8")).resolves.toContain('"schemaVersion"');
  });

  it("publishes validation and non-cancellable commit boundaries", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();
    const controller = new AbortController();
    const phases: string[] = [];

    const committed = await store.install(identity, copySourcePackage, controller.signal, {
      onVerifying: () => phases.push("VERIFYING"),
      onCommitting: () => {
        phases.push("COMMITTING");
        controller.abort(new DOMException("too late", "AbortError"));
      },
    });

    expect(phases).toEqual(["VERIFYING", "COMMITTING"]);
    expect((await store.scan()).committed).toEqual([committed]);
  });

  it.each([
    ["download interruption", new DOMException("network interrupted", "AbortError")],
    ["file write failure", Object.assign(new Error("disk write failed"), { code: "EIO" })],
  ])("does not disturb the committed generation after %s", async (_label, failure) => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();
    const first = await store.install(identity, copySourcePackage);

    await expect(store.install(identity, async (stagingDirectory) => {
      await writeFile(join(stagingDirectory, "partial.skel"), "partial", "utf8");
      throw failure;
    })).rejects.toBe(failure);

    expect((await store.scan()).committed).toEqual([first]);
  });

  it("cancels before commit without advancing or removing the old generation", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();
    const first = await store.install(identity, copySourcePackage);
    const controller = new AbortController();

    await expect(store.install(identity, async (stagingDirectory) => {
      await copySourcePackage(stagingDirectory);
      controller.abort(new DOMException("application exiting", "AbortError"));
    }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });

    expect((await store.scan()).committed).toEqual([first]);
    await expect(readFile(first.manifestPath, "utf8")).resolves.toContain('"schemaVersion"');
  });

  it("rejects manifest validation failure before publishing a generation", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();

    await expect(store.install(identity, async (stagingDirectory) => {
      await copySourcePackage(stagingDirectory);
      await writeFile(join(stagingDirectory, "manifest.json"), "{broken", "utf8");
    })).rejects.toThrow(/manifest|JSON|校验/i);

    expect((await store.scan()).committed).toEqual([]);
  });

  it("rejects runtime validation failure before publishing a generation", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();

    await expect(store.install(identity, async (stagingDirectory) => {
      await copySourcePackage(stagingDirectory);
      const manifest = await sourceManifest();
      const invalidAtlas = Buffer.from(`${manifest.textures[0]}\n`, "utf8");
      await writeFile(join(stagingDirectory, manifest.atlas), invalidAtlas);
      const atlasEntry = manifest.files.find((entry) => entry.file === manifest.atlas)!;
      atlasEntry.bytes = invalidAtlas.byteLength;
      atlasEntry.sha256 = createHash("sha256").update(invalidAtlas).digest("hex");
      await writeFile(join(stagingDirectory, "manifest.json"), JSON.stringify(manifest), "utf8");
    })).rejects.toThrow(/runtime.*失败/i);

    expect((await store.scan()).committed).toEqual([]);
  });

  it("keeps the old pointer when committing the replacement pointer fails", async () => {
    const root = await temporaryRoot();
    const identity = await sourceIdentity();
    const first = await new GenerationStore({ characterPackagesRoot: root })
      .install(identity, copySourcePackage);
    const commitPointer: GenerationPointerCommit = vi.fn(async () => {
      throw new Error("pointer rename unavailable");
    });
    const failingStore = new GenerationStore({ characterPackagesRoot: root, commitPointer });

    await expect(failingStore.install(identity, copySourcePackage))
      .rejects.toThrow("pointer rename unavailable");

    expect((await new GenerationStore({ characterPackagesRoot: root }).scan()).committed)
      .toEqual([first]);
  });

  it("ignores staging and a finalized generation left before pointer commit after restart", async () => {
    const root = await temporaryRoot();
    const storeRoot = generationStoreRoot(root);
    await mkdir(join(storeRoot, "untrusted-identity", "s", "leftover"), { recursive: true });
    await writeFile(
      join(storeRoot, "untrusted-identity", "s", "leftover", "manifest.json"),
      JSON.stringify(await sourceManifest()),
      "utf8",
    );
    await mkdir(join(storeRoot, "untrusted-identity", "g", "orphan"), { recursive: true });
    await writeFile(
      join(storeRoot, "untrusted-identity", "g", "orphan", "manifest.json"),
      JSON.stringify(await sourceManifest()),
      "utf8",
    );

    const snapshot = await new GenerationStore({ characterPackagesRoot: root }).scan();

    expect(snapshot.committed).toEqual([]);
    expect(snapshot.issues.join("\n")).toMatch(/未提交|committed pointer/i);
  });

  it("reports a corrupt pointer instead of selecting a generation by directory order", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();
    const committed = await store.install(identity, copySourcePackage);
    await writeFile(
      join(dirname(dirname(dirname(committed.manifestPath))), "committed.json"),
      "{broken",
      "utf8",
    );

    const snapshot = await new GenerationStore({ characterPackagesRoot: root }).scan();

    expect(snapshot.committed).toEqual([]);
    expect(snapshot.issues.join("\n")).toMatch(/pointer.*损坏|committed.*JSON/i);
  });

  it("rejects symlinks in a staged package", async () => {
    const root = await temporaryRoot();
    const external = join(await temporaryRoot(), "outside");
    await mkdir(external);
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();

    await expect(store.install(identity, async (stagingDirectory) => {
      await copySourcePackage(stagingDirectory);
      await symlink(external, join(stagingDirectory, "escaped-directory"), "junction");
    })).rejects.toThrow(/symbolic link|符号链接/i);

    expect((await store.scan()).committed).toEqual([]);
  });

  it("rejects manifest resource paths that escape the staged package", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();

    await expect(store.install(identity, async (stagingDirectory) => {
      await copySourcePackage(stagingDirectory);
      const manifest = await sourceManifest();
      manifest.files[0]!.file = "../../outside.skel";
      await writeFile(join(stagingDirectory, "manifest.json"), JSON.stringify(manifest), "utf8");
    })).rejects.toThrow(/逃逸|untrusted|不可信/i);

    expect((await store.scan()).committed).toEqual([]);
  });

  it("rejects concurrent commits for the same identity", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const secondStore = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const first = store.install(identity, async (stagingDirectory) => {
      await copySourcePackage(stagingDirectory);
      await barrier;
    });

    await expect(secondStore.install(identity, copySourcePackage))
      .rejects.toThrow(/进行中|in progress/i);
    release();
    await first;
    expect((await store.scan()).committed).toHaveLength(1);
  });

  it("does not delete the previous generation while callers still hold its path", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const identity = await sourceIdentity();
    const first = await store.install(identity, copySourcePackage);
    const heldManifestPath = first.manifestPath;

    await store.install(identity, copySourcePackage);

    await expect(readFile(heldManifestPath, "utf8")).resolves.toContain('"schemaVersion"');
  });
});

async function temporaryRoot(): Promise<string> {
  await mkdir(join(process.cwd(), ".cache"), { recursive: true });
  const root = await mkdtemp(join(process.cwd(), ".cache", "generation-store-"));
  temporaryRoots.push(root);
  return root;
}

async function sourceManifest(): Promise<CharacterManifest> {
  return JSON.parse(await readFile(join(sourcePackage, "manifest.json"), "utf8")) as CharacterManifest;
}

async function sourceIdentity(): Promise<ModelIdentity> {
  return modelIdentityFromManifest(await sourceManifest());
}

async function copySourcePackage(stagingDirectory: string): Promise<void> {
  await cp(sourcePackage, stagingDirectory, { recursive: true });
}
