import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("finds name fragments in the real management UI and resolves only the selected candidate", async () => {
  const result = await promisify(execFile)(process.execPath, ["scripts/verify-keyword-search.mjs"], {
    cwd: process.cwd(), timeout: 35_000, windowsHide: true,
  });
  expect(result.stdout).toContain("fragment candidates, trusted selection, install view and unchanged residence passed");
}, 40_000);
