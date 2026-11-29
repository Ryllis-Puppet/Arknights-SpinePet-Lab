import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("reopens the management window from the tray and preserves home placement on exit", async () => {
  const result = await promisify(execFile)(process.execPath, ["scripts/verify-product-lifecycle.mjs"], {
    cwd: process.cwd(), timeout: 65_000, windowsHide: true,
  });
  expect(result.stdout).toContain("closing the management window keeps the tray open and allows reopening");
  expect(result.stdout).toContain("expanded-window exit preserves home placement and anchor");
}, 70_000);
