import { build } from "vite";
import { mkdtemp, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import electron from "electron";

await mkdir(resolve(".cache"), { recursive: true });
const evidence = await mkdtemp(resolve(".cache/texture-alpha-"));
await build({
  configFile: false,
  root: resolve("tests/fixtures/texture-alpha"), base: "./", logLevel: "error",
  build: { outDir: join(evidence, "web"), emptyOutDir: true },
});
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const result = spawnSync(electron, [resolve("tests/fixtures/texture-alpha/main.cjs"), evidence], {
  env, encoding: "utf8", timeout: 45_000, windowsHide: true,
});
process.stdout.write(result.stdout ?? "");
process.stderr.write(result.stderr ?? "");
if (result.error) console.error(result.error);
console.log(`Texture alpha evidence: ${evidence}`);
process.exit(result.status ?? 1);
