import { PNG } from "pngjs";
import { expect, it } from "vitest";
import { validatePng } from "../src/main/png-validation.js";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ts from "typescript";

it("decodes when the parent process was launched with an ESM input flag", async () => {
  const root = await mkdtemp(join(process.cwd(), ".cache", "png-esm-"));
  try {
    const module = join(root, "png-validation.mjs");
    const source = await readFile("src/main/png-validation.ts", "utf8");
    await writeFile(module, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
    const png = PNG.sync.write({ width: 1, height: 1, data: Buffer.from([1, 2, 3, 255]) });
    const code = `import { validatePng } from ${JSON.stringify(pathToFileURL(module).href)}; await validatePng(Buffer.from(${JSON.stringify(png.toString("base64"))}, "base64"));`;
    await expect(promisify(execFile)(process.execPath, ["--input-type=module", "-e", code], { timeout: 10_000, windowsHide: true })).resolves.toMatchObject({ stderr: "" });
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("rejects compressed images with excessive dimensions before decoding", async () => {
  const bytes = PNG.sync.write({ width: 8193, height: 1, data: Buffer.alloc(8193 * 4) });
  await expect(validatePng(bytes)).rejects.toThrow(/尺寸|像素/);
});

it("can cancel an outstanding decode without blocking the main event loop", async () => {
  const bytes = PNG.sync.write({ width: 2048, height: 2048, data: Buffer.alloc(2048 * 2048 * 4) });
  const controller = new AbortController();
  const decoding = validatePng(bytes, controller.signal);
  controller.abort(new DOMException("cancel decode", "AbortError"));
  await expect(decoding).rejects.toMatchObject({ name: "AbortError" });
});

it("decodes valid interlaced PNG data", async () => {
  const bytes = PNG.sync.write({ width: 1, height: 1, data: Buffer.from([1, 2, 3, 255]) });
  bytes[28] = 1;
  let crc = 0xffffffff;
  for (const byte of bytes.subarray(12, 29)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  bytes.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 29);
  await expect(validatePng(bytes)).resolves.toBeUndefined();
});
