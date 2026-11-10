import { expect, it, vi } from "vitest";
import { SleepAwareVoiceHost } from "../src/main/voice/voice-sleep-host.js";
import { VoiceService } from "../src/main/voice/voice-service.js";
import { VoiceSettingsStore } from "../src/main/voice/voice-settings.js";
import { parseVoicePage } from "../src/main/voice/voice-source.js";

const catalog = parseVoicePage('<div id="voice-data-root" data-voice-key="char_test" data-voice-base="日语:voice/char_test"><div class="voice-data-item" data-voice-index="2" data-place-type="HOME_SHOW" data-voice-filename="cn_002.wav"></div></div>', "char_test");

it("requires acknowledged sleep protection and never plays a request cancelled during acknowledgement", async () => {
  let blocked = false, release: (() => void) | undefined;
  const played: string[] = [];
  let service: VoiceService;
  const host = new SleepAwareVoiceHost({ play: async request => { expect(blocked).toBe(true); played.push(request.clipId); }, stop: async () => {} },
    async active => { blocked = active; if(active)await new Promise<void>(resolve => { release = resolve; }); }, () => service.playing);
  service = new VoiceService({ settings: new VoiceSettingsStore("unused", async () => {}), host, catalog: async () => catalog,
    assets: { load: async () => ({ characterId: "char_test", locale: "日语", variant: null, status: "READY", total: 1,
      clips: [{ id: "2", resourceId: "verified", bytes: 1, duration: 1, mediaUrl: "https://torappu.prts.wiki/test" }] }), install: async () => { throw Error("unused"); } } });
  const unsubscribe = service.subscribe(() => { void host.synchronize(); });
  try {
    await service.setActive({ identity: { characterId: "char_test", skinId: "默认", modelId: "默认/基建" }, characterName: "测试" });
    const starting = service.preview("2");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    expect(played).toEqual([]);
    // A stop while the renderer is acknowledging must invalidate the prepared voice.
    service.stop(); release!(); await starting;
    expect(played).toEqual([]);
    await vi.waitFor(() => expect(blocked).toBe(false));
  } finally { unsubscribe(); await service.dispose(); }
});

it.each(["finish", "stop", "failure"])("releases sleep protection after %s", async outcome => {
  let blocked = false;
  let service: VoiceService;
  const host = new SleepAwareVoiceHost({ play: async () => { if(outcome === "failure")throw Error("device unavailable"); }, stop: async () => {} },
    async active => { blocked = active; }, () => service.playing);
  service = new VoiceService({ settings: new VoiceSettingsStore("unused", async () => {}), host, catalog: async () => catalog,
    assets: { load: async () => ({ characterId: "char_test", locale: "日语", variant: null, status: "READY", total: 1,
      clips: [{ id: "2", resourceId: "verified", bytes: 1, duration: 1, mediaUrl: "https://torappu.prts.wiki/test" }] }), install: async () => { throw Error("unused"); } } });
  const unsubscribe = service.subscribe(() => { void host.synchronize(); });
  try {
    await service.setActive({ identity: { characterId: "char_test", skinId: "默认", modelId: "默认/基建" }, characterName: "测试" });
    await service.preview("2");
    if(outcome !== "failure") {
      expect(blocked).toBe(true);
      if(outcome === "finish")service.finished(service.playing!);else service.stop();
    }
    await vi.waitFor(() => expect(blocked).toBe(false));
    expect(service.playing).toBeNull();
  } finally { unsubscribe(); await service.dispose(); }
});
