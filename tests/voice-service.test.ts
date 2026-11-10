import { describe, expect, it, vi } from "vitest";
import { VoiceService } from "../src/main/voice/voice-service.js";
import { VoiceSettingsStore } from "../src/main/voice/voice-settings.js";
import { parseVoicePage } from "../src/main/voice/voice-source.js";
import type { VoicePackage } from "../src/main/voice/voice-assets.js";
import { BEHAVIOR_CONFIG, selectAutomaticEvent, transitionPetState, type PetState } from "../src/main/fsm.js";

const catalog = parseVoicePage(`<div id="voice-data-root" data-voice-key="char_2015_dusk" data-voice-base="日语:voice/char_2015_dusk,中文-普通话:voice_cn/char_2015_dusk"><div class="voice-data-item" data-voice-index="2" data-place-type="HOME_SHOW" data-voice-filename="cn_002.wav"></div><div class="voice-data-item" data-voice-index="34" data-place-type="BUILDING_TOUCHING" data-voice-filename="cn_034.wav"></div></div>`, "char_2015_dusk");
const empty = (locale: string): VoicePackage => ({ characterId: "char_2015_dusk", locale, variant: null, status: "FAILED", total: 2, clips: [] });
const ready = (locale: string): VoicePackage => ({ ...empty(locale), status: "PARTIAL", clips: [{ id: "34", resourceId: "verified", bytes: 100, duration: 1, mediaUrl: "https://torappu.prts.wiki/test" }] });
const selection = { identity: { characterId: "char_2015_dusk", skinId: "默认", modelId: "默认/基建" }, characterName: "夕" };

function setup(installer?: (locale: string, report: (pack: VoicePackage) => void) => Promise<VoicePackage>) {
  const settings = new VoiceSettingsStore("unused", async () => {});
  const played: string[] = [];
  const service = new VoiceService({ settings, host: { play: async request => { played.push(request.clipId); }, stop: async () => {} },
    catalog: async () => catalog, assets: {
      load: async (_catalog, locale) => ready(locale),
      install: async (_catalog, locale, _signal, report) => installer ? installer(locale, report) : ready(locale),
    } });
  return { service, settings, played };
}

describe("product voice service", () => {
  it("ignores background commits while a foreground language change is pending", async () => {
    let release!: () => void;
    const { service: s } = setup(async locale => {
      await new Promise<void>(resolve => { release = resolve; }); return ready(locale);
    });
    try {
      await s.setActive(selection, false);
      const change = s.requestLocale("日语");
      await vi.waitFor(() => expect(release).toBeTypeOf("function"));
      const before = s.snapshot();
      await s.refreshAssets({ ...ready("中文-普通话"), clips: [] });
      expect(s.snapshot()).toEqual(before);
      release(); await change;
      await s.refreshAssets(ready("中文-普通话"));
      expect(s.snapshot()).toMatchObject({ actualLocale: "日语", pendingLocale: null });
      s.freeze();
      await s.refreshAssets(ready("日语"));
      expect(s.playing).toBeNull();
    } finally { release?.(); await s.dispose(); }
  });
  it("uses matching committed background packs without re-reading files and ignores other contexts", async () => {
    const load = vi.fn(async (_catalog, locale: string) => empty(locale));
    const s = new VoiceService({ settings: new VoiceSettingsStore("unused", async () => {}),
      host: { play: async () => {}, stop: async () => {} }, catalog: async () => catalog,
      assets: { load, install: async (_catalog, locale) => ready(locale) } });
    try {
      await s.setActive(selection, false); load.mockClear();
      const pack = ready("中文-普通话");
      await s.refreshAssets(pack);
      expect(load).not.toHaveBeenCalled();
      expect(s.snapshot().clips.find(clip => clip.id === "34")?.ready).toBe(true);
      for (const other of [{ ...pack, characterId: "char_other" }, { ...pack, locale: "日语" }, { ...pack, variant: "其他时装" }]) {
        await s.refreshAssets(other);
        expect(s.snapshot()).toMatchObject({ actualLocale: "中文-普通话", voiceVariant: null });
      }
      expect(load).not.toHaveBeenCalled();
      await s.refreshAssets(); expect(load).toHaveBeenCalledTimes(1);
    } finally { await s.dispose(); }
  });
  it("retries missing outfit model evidence without losing the user's newly requested language", async () => {
    const c = structuredClone(catalog);
    c.variants = [{ label: "新枝", locales: c.locales.map(locale => ({ ...locale, sourceName: `${locale.name}(新枝)`, path: `${locale.path}_skin` })) }];
    const linked = { ...c, skinBindings: [{ skinId: "新枝", variant: "新枝" }] };
    let attempts = 0;
    const settings = new VoiceSettingsStore("unused", async () => {});
    const installed: Array<{ locale: string; variant?: string }> = [];
    const s = new VoiceService({ settings, host: { play: async () => {}, stop: async () => {} },
      catalog: async () => ++attempts === 1 ? c : linked,
      assets: { load: async (_catalog, locale, variant) => ({ ...ready(locale), variant: variant ?? null }),
        install: async (_catalog, locale, _signal, _report, variant) => { installed.push({ locale, variant }); return { ...ready(locale), variant: variant ?? null }; } } });
    try {
      await s.setActive({ ...selection, identity: { ...selection.identity, skinId: "新枝", modelId: "新枝/基建" } });
      expect(s.snapshot().voiceVariant).toBeNull();
      await s.requestLocale("日语");
      expect(attempts).toBe(2);
      expect(installed).toEqual([{ locale: "日语", variant: "新枝" }]);
      expect(s.snapshot().voiceVariant).toBe("新枝");
      expect(settings.snapshot().characterOverrides.char_2015_dusk).toBe("日语");
    } finally { await s.dispose(); }
  });

  it("uses the active outfit for loading, download, preview and text, then isolates the default outfit", async () => {
    const c = structuredClone(catalog);
    c.variants = [{ label: "新枝", locales: c.locales.map(locale => ({ ...locale, sourceName: `${locale.name}(新枝)`, path: `${locale.path}_skin` })) }];
    c.skinBindings = [{ skinId: "新枝", variant: "新枝" }];
    c.clips[1]!.texts = { 中文: "默认文本", "中文(新枝)": "配套文本" };
    const calls: Array<{ action: string; variant?: string }> = [];
    const played: string[] = [];
    const assets = {
      load: async (_catalog: typeof catalog, locale: string, variant?: string) => { calls.push({ action: "load", variant }); return { ...ready(locale), variant: variant ?? null, clips: [{ ...ready(locale).clips[0]!, resourceId: variant ?? "default" }] }; },
      install: async (_catalog: typeof catalog, locale: string, _signal: AbortSignal, report: (pack: VoicePackage) => void, variant?: string) => {
        calls.push({ action: "install", variant }); const pack = { ...ready(locale), variant: variant ?? null, clips: [{ ...ready(locale).clips[0]!, resourceId: variant ?? "default" }] }; report(pack); return pack;
      },
    };
    const s = new VoiceService({ settings: new VoiceSettingsStore("unused", async () => {}), catalog: async () => c, assets,
      host: { play: async request => { played.push(request.resourceId); }, stop: async () => {} } });
    try {
      await s.setActive({ ...selection, identity: { ...selection.identity, skinId: "新枝", modelId: "新枝/基建" } });
      expect(calls[0]).toEqual({ action: "load", variant: "新枝" });
      expect(s.snapshot().clips.find(clip => clip.id === "34")?.texts.中文).toBe("配套文本");
      await s.preview("34"); expect(played).toEqual(["新枝"]);
      await s.requestLocale("日语");
      expect(calls).toContainEqual({ action: "install", variant: "新枝" });
      await s.setActive(selection);
      expect(calls.at(-1)).toEqual({ action: "load", variant: undefined });
      expect(s.snapshot().clips.find(clip => clip.id === "34")?.texts.中文).toBe("默认文本");
    } finally { await s.dispose(); }
  });

  it("actually starts daily chat under the default walking and sitting behavior before sleep", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    let state: PetState = "IDLE", entered = 0, sitTaken = false, now = 0;
    const played: Array<{ kind: string; at: number; state: PetState }> = [];
    const s = new VoiceService({ settings: new VoiceSettingsStore("unused", async () => {}),
      host: { play: async request => { played.push({ kind: request.kind, at: now, state }); }, stop: async () => {} },
      catalog: async () => catalog, assets: { load: async (_catalog, locale) => ({ ...ready(locale), clips: [{ ...ready(locale).clips[0]!, id: "2" }] }), install: async (_catalog, locale) => ready(locale) } });
    try {
      await s.setActive(selection);
      for (now = 0; now < BEHAVIOR_CONFIG.sleepAfterMs; now += 500) {
        if (state === "MOVE" && now - entered >= BEHAVIOR_CONFIG.moveMinMs) { state = transitionPetState(state, "MOVE_FINISHED"); entered = now; }
        const delay = state === "IDLE" ? BEHAVIOR_CONFIG.idleMinMs : state === "SIT" ? BEHAVIOR_CONFIG.sitMinimumDurationMs : Infinity;
        if (now - entered >= delay) {
          const event = selectAutomaticEvent(state, now, now, false, () => 1, BEHAVIOR_CONFIG, now - entered, sitTaken);
          if (event) {
            const next = transitionPetState(state, event);
            if (next !== state) { state = next; entered = now; if (state === "SIT") sitTaken = true; }
          }
        }
        s.setEnvironment({ sleeping: state === "SLEEP" });
        s.tick(now, state === "IDLE" || state === "SIT");
        await new Promise<void>(resolve => setImmediate(resolve));
        if (played.length) break;
      }
      expect(played).toHaveLength(1);
      expect(played[0]!.kind).toBe("chat");
      expect(played[0]!.at).toBeGreaterThanOrEqual(180000);
      expect(played[0]!.at).toBeLessThan(190000);
      expect(["IDLE", "SIT"]).toContain(played[0]!.state);
    } finally { await s.dispose(); random.mockRestore(); }
  });

  it("exposes interrupted locales for the active character without changing its committed locale", async () => {
    const s = new VoiceService({ settings: new VoiceSettingsStore("unused", async () => {}), host: { play: async () => {}, stop: async () => {} },
      catalog: async () => catalog, assets: { load: async (_catalog, locale) => ready(locale), install: async (_catalog, locale) => ready(locale),
        interruptedLocales: async () => ["日语"] } });
    await s.setActive(selection);
    expect(s.snapshot().interruptedLocales).toEqual(["日语"]);
    expect(s.snapshot().actualLocale).toBe("中文-普通话");
    await s.requestLocale("日语");
    expect(s.snapshot().interruptedLocales).toEqual([]);
    expect(s.snapshot().actualLocale).toBe("日语");
    await s.dispose();
  });

  it("does not let an older metadata retry supersede a newer same-character locale request", async () => {
    let attempts = 0, release!: (pack: VoicePackage) => void;
    const settings = new VoiceSettingsStore("unused", async () => {});
    const s = new VoiceService({ settings, host: { play: async () => {}, stop: async () => {} },
      catalog: async () => { if (++attempts === 1) throw Error("offline"); return catalog; },
      assets: { load: async () => new Promise<VoicePackage>(resolve => { release = resolve; }), install: async (_catalog, locale) => ready(locale) } });
    await s.setActive(selection);
    const older = s.requestLocale("日语");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await s.requestLocale("中文-普通话");
    release(ready("中文-普通话")); await older;
    expect(s.snapshot().actualLocale).toBe("中文-普通话");
    expect(settings.snapshot().characterOverrides.char_2015_dusk).toBe("中文-普通话");
    await s.dispose();
  });

  it("retries unavailable source metadata when the user requests download again", async () => {
    let attempts = 0;
    const s = new VoiceService({ settings: new VoiceSettingsStore("unused", async () => {}), host: { play: async () => {}, stop: async () => {} },
      catalog: async () => { if (++attempts === 1) throw Error("offline"); return catalog; },
      assets: { load: async (_catalog, locale) => ready(locale), install: async (_catalog, locale) => ready(locale) } });
    await s.setActive(selection);
    expect(s.snapshot().clips).toHaveLength(0);
    await s.requestLocale("中文-普通话", false);
    expect(attempts).toBe(2); expect(s.snapshot().actualLocale).toBe("中文-普通话");
    await s.dispose();
  });

  it("aborts a stale preference commit when the active context is cleared", async () => {
    let release!: () => void, saved = false;
    const settings = new VoiceSettingsStore("unused", async (_path, _value, options) => {
      await new Promise<void>(resolve => { release = resolve; });
      options?.signal?.throwIfAborted(); saved = true;
    });
    const s = new VoiceService({ settings, host: { play: async () => {}, stop: async () => {} }, catalog: async () => catalog,
      assets: { load: async (_catalog, locale) => ready(locale), install: async (_catalog, locale, _signal, report) => { report(ready(locale)); return ready(locale); } } });
    await s.setActive(selection);
    const pending = s.requestLocale("日语");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await s.setActive(null); release(); await pending;
    expect(saved).toBe(false);
    expect(settings.snapshot().characterOverrides).toEqual({});
    await s.dispose();
  });

  it("reports a failed preference write without committing media or rejecting the caller", async () => {
    const settings = new VoiceSettingsStore("unused", async () => { throw Error("disk full"); });
    const s = new VoiceService({ settings, host: { play: async () => {}, stop: async () => {} }, catalog: async () => catalog,
      assets: { load: async (_catalog, locale) => ready(locale), install: async (_catalog, locale, _signal, report) => { report(ready(locale)); await new Promise(resolve => setTimeout(resolve, 40)); return ready(locale); } } });
    await s.setActive(selection);
    await s.requestLocale("日语");
    expect(s.snapshot().actualLocale).toBe("中文-普通话");
    expect(s.snapshot().error).toContain("设置未保存");
    await s.dispose();
  });

  it("remembers an explicit choice even if it matches the currently inherited locale", async () => {
    const { service: s, settings } = setup();
    await s.setActive(selection);
    await s.requestLocale("中文-普通话");
    expect(settings.snapshot().characterOverrides.char_2015_dusk).toBe("中文-普通话");
    await s.dispose();
  });

  it("responds again immediately after completion without an eight-second cooldown", async () => {
    const { service: s, played } = setup();
    await s.setActive(selection);
    await s.interact();
    s.finished(s.playing!);
    await s.interact();
    expect(played).toEqual(["34", "34"]);
    await s.dispose();
  });

  it("does not stop playback for a repeated identical active selection", async () => {
    const { service: s } = setup();
    await s.setActive(selection);
    await s.interact();
    const current = s.playing;
    await s.setActive(selection);
    expect(s.playing).toEqual(current);
    await s.dispose();
  });

  it("commits a locale on its first verified clip and retains it when remaining clips fail", async () => {
    const { service: s, settings } = setup(async (locale, report) => { report(ready(locale)); return ready(locale); });
    await s.setActive(selection);
    await s.requestLocale("日语");
    expect(s.snapshot().actualLocale).toBe("日语");
    expect(settings.snapshot().characterOverrides.char_2015_dusk).toBe("日语");
    expect(s.snapshot().status).toBe("PARTIAL");
    await s.dispose();
  });

  it("keeps the old locale and preference when the new language has no playable clip", async () => {
    const { service: s, settings } = setup(async locale => empty(locale));
    await s.setActive(selection);
    await s.requestLocale("日语");
    expect(s.snapshot().actualLocale).toBe("中文-普通话");
    expect(settings.snapshot().characterOverrides).toEqual({});
    await s.dispose();
  });

  it("does not let a stale language download commit after the active model is cleared", async () => {
    let complete!: (pack: VoicePackage) => void;
    const { service: s } = setup(locale => new Promise(resolve => { complete = resolve; }));
    await s.setActive(selection);
    const pending = s.requestLocale("日语");
    await Promise.resolve();
    await s.setActive(null);
    complete(ready("日语")); await pending;
    expect(s.snapshot().actualLocale).toBeNull();
    expect(s.playing).toBeNull();
    await s.dispose();
  });
});
