#!/usr/bin/env node
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const main = resolve(root, "dist/main/main.js");
if (!existsSync(main)) {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const built = spawnSync(npm, ["run", "build", "--silent"], {
    cwd: root,
    stdio: "inherit",
  });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

const require = createRequire(import.meta.url);
const electron = require("electron");
const child = spawnSync(electron, [main, ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
});
process.exit(child.status ?? 1);

