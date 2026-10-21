import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export interface AtomicCommitFileHandle {
  writeFile(data: string, encoding: BufferEncoding): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

export interface AtomicCommitFileSystem {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  open(path: string, flags: "wx"): Promise<AtomicCommitFileHandle>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
}

export interface AtomicCommitOptions {
  signal?: AbortSignal;
  fileSystem?: AtomicCommitFileSystem;
}

const nodeFileSystem: AtomicCommitFileSystem = { mkdir, open, rename, unlink };

export type JsonFileReadResult =
  | { status: "missing" }
  | { status: "valid"; value: unknown }
  | { status: "corrupt"; error: SyntaxError };

export async function readJsonFile(
  path: string,
  signal?: AbortSignal,
): Promise<JsonFileReadResult> {
  let source: string;
  try {
    source = await readFile(path, { encoding: "utf8", signal });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "missing" };
    throw error;
  }
  signal?.throwIfAborted();
  try {
    return { status: "valid", value: JSON.parse(source) as unknown };
  } catch (error) {
    return {
      status: "corrupt",
      error: error instanceof SyntaxError ? error : new SyntaxError(String(error)),
    };
  }
}

export async function commitJsonAtomically(
  targetPath: string,
  value: unknown,
  options: AtomicCommitOptions = {},
): Promise<void> {
  const { signal, fileSystem = nodeFileSystem } = options;
  const directory = dirname(targetPath);
  const temporaryPath = join(
    directory,
    `.${basename(targetPath)}.${process.pid}.${randomUUID()}.tmp`,
  );
  let committed = false;
  let handle: AtomicCommitFileHandle | undefined;
  await fileSystem.mkdir(directory, { recursive: true });
  try {
    signal?.throwIfAborted();
    handle = await fileSystem.open(temporaryPath, "wx");
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, "utf8");
    signal?.throwIfAborted();
    await handle.sync();
    await handle.close();
    handle = undefined;
    signal?.throwIfAborted();
    // Do not delete the destination as a Windows replacement fallback. A failed
    // rename must leave the previously committed manifest intact; only this
    // transaction's unique temporary file is eligible for cleanup.
    await fileSystem.rename(temporaryPath, targetPath);
    committed = true;
  } finally {
    await handle?.close().catch(() => undefined);
    if (!committed) {
      await fileSystem.unlink(temporaryPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  }
}
