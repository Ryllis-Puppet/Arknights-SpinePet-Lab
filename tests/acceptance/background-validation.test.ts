import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("validates actual models outside Main, rejects corruption and cleans up cancelled children", async () => {
  const result = await promisify(execFile)(process.execPath, ["scripts/verify-background-validation.mjs"], {
    cwd: process.cwd(), timeout: 35_000, windowsHide: true,
  });
  expect(result.stdout).toContain("runtime equivalence, hash rejection, cancellation and teardown passed");
}, 40_000);
