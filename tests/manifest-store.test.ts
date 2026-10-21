import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  commitJsonAtomically,
  readJsonFile,
  type AtomicCommitFileSystem,
} from "../src/main/manifest-store.js";

const created: string[] = [];

afterEach(async () => {
  await Promise.all(created.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function temporaryDirectory(): Promise<string> {
  await mkdir(join(process.cwd(), ".cache"), { recursive: true });
  const directory = await mkdtemp(join(process.cwd(), ".cache", "manifest-store-"));
  created.push(directory);
  return directory;
}

const realFileSystem = (): AtomicCommitFileSystem => ({ mkdir, open, rename, unlink });

describe("atomic manifest persistence", () => {
  it("commits a complete JSON document and removes its transaction temporary file", async () => {
    const directory = await temporaryDirectory();
    const manifestPath = join(directory, "manifest.json");

    await commitJsonAtomically(manifestPath, { schemaVersion: 2, validation: "valid" });

    expect(JSON.parse(await readFile(manifestPath, "utf8"))).toEqual({
      schemaVersion: 2,
      validation: "valid",
    });
    expect(await readdir(directory)).toEqual(["manifest.json"]);
  });

  it("atomically replaces an existing manifest on the real Windows file system", async () => {
    const directory = await temporaryDirectory();
    const manifestPath = join(directory, "manifest.json");
    await writeFile(manifestPath, '{"version":"old"}\n', "utf8");

    await commitJsonAtomically(manifestPath, { version: "new" });

    expect(JSON.parse(await readFile(manifestPath, "utf8"))).toEqual({ version: "new" });
    expect(await readdir(directory)).toEqual(["manifest.json"]);
  });

  it("reports malformed JSON as corrupt without returning cache metadata", async () => {
    const directory = await temporaryDirectory();
    const manifestPath = join(directory, "manifest.json");
    await writeFile(manifestPath, '{"files":[', "utf8");

    const result = await readJsonFile(manifestPath);

    expect(result.status).toBe("corrupt");
    if (result.status !== "corrupt") throw new Error("expected corrupt manifest result");
    expect(result.error).toBeInstanceOf(SyntaxError);
    expect("value" in result).toBe(false);
  });

  it("keeps the old manifest and removes the temporary file when aborted during its write", async () => {
    const directory = await temporaryDirectory();
    const manifestPath = join(directory, "manifest.json");
    const oldManifest = '{"version":"old"}\n';
    await writeFile(manifestPath, oldManifest, "utf8");
    const controller = new AbortController();
    const fileSystem = realFileSystem();
    const realOpen = fileSystem.open;
    fileSystem.open = async (...args) => {
      const handle = await realOpen(...args);
      const realWrite = handle.writeFile.bind(handle);
      handle.writeFile = async (...writeArgs) => {
        await realWrite(...writeArgs);
        controller.abort(new DOMException("exit", "AbortError"));
      };
      return handle;
    };

    await expect(commitJsonAtomically(
      manifestPath,
      { version: "new" },
      { signal: controller.signal, fileSystem },
    )).rejects.toMatchObject({ name: "AbortError" });

    expect(await readFile(manifestPath, "utf8")).toBe(oldManifest);
    expect(await readdir(directory)).toEqual(["manifest.json"]);
  });

  it("keeps the old manifest when aborted immediately before rename", async () => {
    const directory = await temporaryDirectory();
    const manifestPath = join(directory, "manifest.json");
    const oldManifest = '{"version":"old"}\n';
    await writeFile(manifestPath, oldManifest, "utf8");
    const controller = new AbortController();
    const fileSystem = realFileSystem();
    const realOpen = fileSystem.open;
    fileSystem.open = async (...args) => {
      const handle = await realOpen(...args);
      const realSync = handle.sync.bind(handle);
      handle.sync = async () => {
        await realSync();
        controller.abort(new DOMException("exit", "AbortError"));
      };
      return handle;
    };

    await expect(commitJsonAtomically(
      manifestPath,
      { version: "new" },
      { signal: controller.signal, fileSystem },
    )).rejects.toMatchObject({ name: "AbortError" });

    expect(await readFile(manifestPath, "utf8")).toBe(oldManifest);
    expect(await readdir(directory)).toEqual(["manifest.json"]);
  });

  it.each(["write", "rename"] as const)(
    "preserves an existing valid manifest when %s fails",
    async (failure) => {
      const directory = await temporaryDirectory();
      const manifestPath = join(directory, "manifest.json");
      const oldManifest = '{"version":"old"}\n';
      await writeFile(manifestPath, oldManifest, "utf8");
      const injected = Object.assign(new Error(`${failure} unavailable`), { code: "EIO" });
      const fileSystem = realFileSystem();
      if (failure === "write") {
        const realOpen = fileSystem.open;
        fileSystem.open = async (...args) => {
          const handle = await realOpen(...args);
          handle.writeFile = async () => { throw injected; };
          return handle;
        };
      } else {
        fileSystem.rename = async () => { throw injected; };
      }

      await expect(commitJsonAtomically(
        manifestPath,
        { version: "new" },
        { fileSystem },
      )).rejects.toBe(injected);

      expect(await readFile(manifestPath, "utf8")).toBe(oldManifest);
      expect(await readdir(directory)).toEqual(["manifest.json"]);
    },
  );

  it("leaves no partial manifest when the first commit fails", async () => {
    const directory = await temporaryDirectory();
    const manifestPath = join(directory, "manifest.json");
    const fileSystem = realFileSystem();
    fileSystem.rename = async () => { throw new Error("rename unavailable"); };

    await expect(commitJsonAtomically(
      manifestPath,
      { version: "new" },
      { fileSystem },
    )).rejects.toThrow("rename unavailable");

    expect(await readdir(directory)).toEqual([]);
  });
});
