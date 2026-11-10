import { readFile, readdir, mkdir, writeFile, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = join(root, "licenses");
await mkdir(output, { recursive: true });
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const visited = new Set();
const notices = [];
async function collect(name, parent = root) {
  let directory;
  for (let current = parent; ; current = resolve(current, "..")) {
    const candidate = join(current, "node_modules", name);
    try { await readFile(join(candidate, "package.json")); directory = candidate; break; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (current === resolve(current, "..")) throw new Error(`Missing dependency: ${name}`);
  }
  if (visited.has(directory)) return;
  visited.add(directory);
  const pkg = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
  const files = (await readdir(directory)).filter(file => /^(licen[sc]e|copying|notice|spine-license)(\.|$|-)/i.test(file)).sort();
  notices.push(`\n===== ${pkg.name}@${pkg.version} (${pkg.license ?? "see bundled license"}) =====\n`);
  for (const file of files) notices.push(`\n--- ${file} ---\n${await readFile(join(directory, file), "utf8")}\n`);
  for (const child of Object.keys(pkg.dependencies ?? {}).sort()) await collect(child, directory);
}
// Electron is a build-time downloader; its actual runtime licenses ship beside the EXE.
for (const name of Object.keys(manifest.dependencies).filter(name => name !== "electron").sort()) await collect(name);
await writeFile(join(output, "DEPENDENCY-LICENSES.txt"), notices.join(""));
await copyFile(join(root, "node_modules/@pixi-spine/all-3.8/SPINE-LICENSE"), join(output, "SPINE-LICENSE"));
console.log(`Collected notices for ${visited.size} runtime dependencies`);
