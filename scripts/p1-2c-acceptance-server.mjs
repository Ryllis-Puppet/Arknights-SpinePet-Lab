import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const port = Number(process.argv[2] ?? 38191);
const intervalMs = Number(process.argv[3] ?? 100);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) {
  throw new Error("usage: node scripts/p1-2c-acceptance-server.mjs <port> [interval-ms]");
}
if (!Number.isSafeInteger(intervalMs) || intervalMs < 10 || intervalMs > 5_000) {
  throw new Error("interval-ms must be an integer from 10 to 5000");
}

const fixtureRoot = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");
const fixtureFiles = await readdir(fixtureRoot);
const byExtension = new Map();
for (const extension of [".skel", ".atlas", ".png"]) {
  const name = fixtureFiles.find((candidate) => candidate.endsWith(extension));
  if (!name) throw new Error(`acceptance fixture missing ${extension}`);
  byExtension.set(extension, await readFile(join(fixtureRoot, name)));
}

const server = createServer((request, response) => {
  const requestUrl = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  if (requestUrl.pathname !== "/asset" || !requestUrl.searchParams.has("source")) {
    response.writeHead(404).end("not found");
    return;
  }
  const source = requestUrl.searchParams.get("source");
  const extension = [...byExtension.keys()].find((candidate) => source?.endsWith(candidate));
  const data = extension ? byExtension.get(extension) : undefined;
  if (!data) {
    response.writeHead(404).end("unsupported fixture asset");
    return;
  }
  response.writeHead(200, {
    "content-type": "application/octet-stream",
    "content-length": String(data.byteLength),
    "cache-control": "no-store",
  });
  let offset = 0;
  const timer = setInterval(() => {
    if (offset >= data.byteLength) {
      clearInterval(timer);
      response.end();
      process.stdout.write(`[fixture] completed ${extension} ${data.byteLength} bytes\n`);
      return;
    }
    const next = Math.min(offset + 1024, data.byteLength);
    response.write(data.subarray(offset, next));
    offset = next;
  }, intervalMs);
  request.once("close", () => {
    if (offset < data.byteLength) {
      clearInterval(timer);
      process.stdout.write(`[fixture] client-aborted ${extension} ${offset}/${data.byteLength} bytes\n`);
    }
  });
});

server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`[fixture] ready http://127.0.0.1:${port}/\n`);
});

setTimeout(() => server.close(), 600_000).unref();
