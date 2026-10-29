import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".atlas": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".skel": "application/octet-stream",
};

/**
 * Build a protocol response without Chromium's file:// loader. On Windows the
 * latter rejects otherwise valid generation resources beyond MAX_PATH even
 * though Node and the Generation Store can safely read them.
 */
export async function assetFileResponse(target: string): Promise<Response> {
  const bytes = await readFile(target);
  const contentType = CONTENT_TYPES[extname(target).toLowerCase()] ?? "application/octet-stream";
  return new Response(Uint8Array.from(bytes), {
    status: 200,
    headers: { "content-type": contentType },
  });
}
