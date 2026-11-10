import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("keeps real movement boundaries identical across sizes and spawns each session at bottom-right", async () => {
  const result = await promisify(execFile)(process.execPath, ["scripts/verify-activity-area.mjs"], {
    cwd: process.cwd(), timeout: 65_000, windowsHide: true,
  });
  expect(result.stdout).toContain("fixed boundaries at all sizes and bottom-right spawn across switches passed");
}, 70_000);
