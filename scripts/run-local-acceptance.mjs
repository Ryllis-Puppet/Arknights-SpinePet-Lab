#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [command, characterName, ...options] = process.argv.slice(2);

if (!command || !characterName) {
  console.error("usage: run-local-acceptance <command> <character> [--skin <skin>] [--model <model>]");
  process.exit(2);
}

function optionValue(name, fallback) {
  const index = options.indexOf(name);
  return index >= 0 && options[index + 1] ? options[index + 1] : fallback;
}

const skin = optionValue("--skin", "默认");
const model = optionValue("--model", optionValue("--model-type", "基建"));
const main = resolve(root, "dist", "main", "main.js");
if (!existsSync(main)) {
  console.error(`[acceptance] missing build output: ${main}`);
  process.exit(2);
}

const { localManifestPath } = await import("../dist/main/local-package.js");
const manifest = localManifestPath(
  join(root, "assets", "characters"),
  characterName,
  skin,
  model,
);

if (!existsSync(manifest)) {
  console.log(`[acceptance:skip] missing local asset: ${manifest}`);
  console.log(`[acceptance:skip] fetch with: npm run spinepet -- fetch "${characterName}" --skin "${skin}" --model "${model}"`);
  process.exit(0);
}

const require = createRequire(import.meta.url);
const electron = require("electron");
const child = spawnSync(electron, [main, command, characterName, ...options], {
  cwd: root,
  stdio: "inherit",
});
process.exit(child.status ?? 1);
