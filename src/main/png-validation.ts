import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";

export const MAX_PNG_BYTES = 32 * 1024 * 1024;
const decoder = createRequire(import.meta.url).resolve("pngjs");
// This worker owns its decoder and zlib instance; no main-process monkey patching.
const decodeWorker = `
  const { parentPort, workerData } = require('node:worker_threads');
  const zlib = require('node:zlib');
  const inflateSync = zlib.inflateSync;
  // pngjs' interlaced path otherwise inflates without an output bound.
  zlib.inflateSync = (input, options) => inflateSync(input, { ...options, maxOutputLength: 144 * 1024 * 1024 });
  try {
    require(workerData.decoder).PNG.sync.read(Buffer.from(workerData.bytes));
    parentPort.postMessage(null);
  } catch (error) { parentPort.postMessage(String(error.message ?? error)); }
`;

export async function validatePng(bytes: Buffer, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (bytes.length > MAX_PNG_BYTES) throw new Error("PNG 文件过大");
  if (bytes.length < 33 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
    || bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") throw new Error("PNG 文件头无效");
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16 * 1024 * 1024) {
    throw new Error("PNG 尺寸或像素数过大");
  }
  await new Promise<void>((resolve, reject) => {
    const worker = new Worker(decodeWorker, { eval: true, execArgv: [], workerData: { decoder, bytes },
      resourceLimits: { maxOldGenerationSizeMb: 64 } });
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener("abort", abort);
      void worker.terminate().then(() => error ? reject(error) : resolve(), reject);
    };
    const abort = () => finish(signal!.reason);
    const timer = setTimeout(() => finish(new Error("PNG 解码超时")), 10_000);
    signal?.addEventListener("abort", abort, { once: true });
    worker.once("message", error => finish(error ? new Error(String(error)) : undefined));
    worker.once("error", finish);
    worker.once("exit", code => { if (!settled) finish(new Error(`PNG decoder exited (${code})`)); });
  });
}
