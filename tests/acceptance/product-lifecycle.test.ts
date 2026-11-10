import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("preserves the product home placement when exiting during Special expansion", async () => {
  const result = await promisify(execFile)(process.execPath, ["scripts/verify-product-lifecycle.mjs"], {
    cwd: process.cwd(), timeout: 65_000, windowsHide: true,
  });
  expect(result.stdout).toContain("expanded-window exit preserves home placement and anchor");
}, 70_000);
