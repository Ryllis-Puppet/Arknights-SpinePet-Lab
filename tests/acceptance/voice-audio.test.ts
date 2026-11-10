import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("decodes and plays synthetic audio in a single hidden Electron host", async () => {
  const result = await promisify(execFile)(process.execPath, ["scripts/verify-voice-audio.mjs"], {
    cwd: process.cwd(), timeout: 35_000, windowsHide: true,
  });
  expect(result.stdout).toContain("native decode, playback completion, stop and teardown passed");
}, 40_000);
