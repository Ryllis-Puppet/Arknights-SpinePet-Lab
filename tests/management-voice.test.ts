import { expect, it } from "vitest";
import { renderVoicePage, renderVoiceSettings } from "../src/renderer/management-voice.js";
import type { VoiceSnapshot } from "../src/main/voice/voice-service.js";

const snapshot: VoiceSnapshot = { settings: { schemaVersion: 1, enabled: true, volume: 0.35, autoChatEnabled: true, defaultLocale: "中文-普通话", characterOverrides: {} },
  characterId: "char_test", actualLocale: "日语", pendingLocale: null, voiceVariant: null, interruptedLocales: [], status: "PARTIAL", playingClipId: null, error: "", reason: "", dnd: false, clips: [
    { id: "2", title: '<img src=x onerror="attack()">', condition: "提升信赖至40%以查看", texts: { 日文: "<test>", 中文: "测试" }, ready: true },
    { id: "3", title: "缺少片段", condition: "", texts: {}, ready: false },
  ], locales: ["日语", "中文-普通话"] };

it("escapes source content and presents playable and unavailable rows with accessible controls", () => {
  const html = renderVoicePage(snapshot, "一个很长的角色名称");
  expect(html).not.toContain('<img src=x');
  expect(html).toContain("&lt;img");
  expect(html).toContain('data-voice-play="2"');
  expect(html).toContain("部分语音未下载");
  expect(html).toContain("未提供翻译");
  expect(html).toMatch(/<summary\b/);
});

it("keeps global volume and mute controls visible without silently enabling voice", () => {
  const html = renderVoiceSettings({ ...snapshot, settings: { ...snapshot.settings, enabled: false, volume: 0 } });
  expect(html).toContain('type="range"');
  expect(html).toContain('aria-label="语音音量"');
  expect(html).toContain("0%");
  expect(html).toContain("语音总开关");
});

it("offers the exact interrupted locale for explicit continuation", () => {
  const html = renderVoicePage({ ...snapshot, interruptedLocales: ["日语"] }, "夕");
  expect(html).toContain("已中断");
  expect(html).toContain('data-voice-resume="日语"');
  expect(html).toContain("继续下载");
});
