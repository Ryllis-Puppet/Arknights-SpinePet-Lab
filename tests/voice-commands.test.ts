import { expect, it } from "vitest";
import { parseVoiceCommand } from "../src/main/voice/voice-commands.js";

it("accepts narrow voice intents and rejects paths, URLs, extra fields and invalid values", () => {
  expect(parseVoiceCommand({ command: "preview", clipId: "34" })).toEqual({ command: "preview", clipId: "34" });
  expect(parseVoiceCommand({ command: "preferences", patch: { enabled: false, volume: 0.5 } })).toBeTruthy();
  expect(parseVoiceCommand({ command: "locale", locale: "中文-普通话" })).toBeTruthy();
  for (const payload of [null, [], { command: "preview", clipId: "../../secret" }, { command: "preview", clipId: "34", url: "https://evil.test" },
    { command: "preferences", patch: { volume: NaN } }, { command: "preferences", patch: { volume: 2 } }, { command: "preferences", patch: { enabled: 1 } },
    { command: "preferences", patch: { arbitrary: true } }, { command: "locale", locale: "" }, { command: "preview-page", active: "yes" }]) {
    expect(() => parseVoiceCommand(payload)).toThrow();
  }
});
