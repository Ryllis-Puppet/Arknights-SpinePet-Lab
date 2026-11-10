import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { ProductStateStore } from "../src/main/product/product-state.js";
import { startProductVoice } from "../src/main/voice/product-voice.js";

const { powerMonitor, played } = vi.hoisted(() => ({ powerMonitor: new Map<string, Set<() => void>>(), played: [] as unknown[] }));
vi.mock("electron", () => ({ ipcMain: { handle() {}, removeHandler() {} }, powerMonitor: {
  on(event: string, listener: () => void) { if (!powerMonitor.has(event)) powerMonitor.set(event, new Set()); powerMonitor.get(event)!.add(listener); },
  removeListener(event: string, listener: () => void) { powerMonitor.get(event)?.delete(listener); },
} }));
vi.mock("../src/main/voice/audio-host.js", () => ({ AudioHost: class {
  async play(request: unknown) { played.push(request); } async stop() {} async dispose() {} async warm() {}
} }));
vi.mock("../src/main/voice/voice-assets.js", () => ({ VoiceAssetStore: class {
  async initialize() {} async interruptedLocales() { return []; }
  async load() { return { characterId: "char_test", locale: "日语", variant: null, status: "READY", total: 1,
    clips: [{ id: "2", resourceId: "r", bytes: 1, duration: 1, mediaUrl: "x" }] }; }
} }));

it.each([
  ["lock-screen", "suspend", "resume", "unlock-screen"],
  ["suspend", "lock-screen", "unlock-screen", "resume"],
])("keeps voice blocked until both lock and suspend end: %j", async (...events) => {
  const root = await mkdtemp(join(tmpdir(), "voice-power-"));
  await mkdir(join(root, "voice/sources"), { recursive: true });
  const html = '<div id="voice-data-root" data-voice-key="char_test" data-voice-base="日语:voice/char_test"><div class="voice-data-item" data-voice-index="2" data-place-type="HOME_SHOW" data-voice-filename="cn_002.wav"></div></div>';
  await writeFile(join(root, "voice/sources/char_test.json"), JSON.stringify(html));
  await writeFile(join(root, "voice-settings.json"), JSON.stringify({ schemaVersion: 1, enabled: true, volume: 0.35, autoChatEnabled: true, defaultLocale: "日语", characterOverrides: {} }));
  played.length = 0;
  const voice = await startProductVoice({ projectRoot: root, userData: root, state: new ProductStateStore("legacy"), managementSender: () => undefined });
  const emit = (event: string) => { for (const listener of powerMonitor.get(event) ?? []) listener(); };
  try {
    await voice.service.setActive({ identity: { characterId: "char_test", skinId: "默认", modelId: "默认/基建" }, characterName: "测试" }, false);
    for (const event of events.slice(0, 3)) emit(event);
    await voice.service.preview("2");
    expect(played).toHaveLength(0);
    emit(events[3]!);
    await voice.service.preview("2");
    expect(played).toHaveLength(1);
  } finally { await voice.dispose(); await rm(root, { recursive: true, force: true }); }
  expect([...powerMonitor.values()].every(listeners => listeners.size === 0)).toBe(true);
});
