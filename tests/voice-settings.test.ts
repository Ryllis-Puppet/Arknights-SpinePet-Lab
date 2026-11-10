import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { VoiceSettingsStore } from "../src/main/voice/voice-settings.js";
import { commitJsonAtomically } from "../src/main/manifest-store.js";

describe("independent voice preferences", () => {
  it("restores the previous preference if cancellation arrives during atomic rename", async () => {
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const disk = new Map<string, string>();
    let renames = 0;
    const store = new VoiceSettingsStore("settings.json", (path, value, options) => commitJsonAtomically(path, value, { ...options, fileSystem: {
      mkdir: async () => {},
      open: async name => ({ writeFile: async text => { disk.set(name, text); }, sync: async () => {}, close: async () => {} }),
      rename: async (from, to) => { if (++renames === 1) { entered(); await gate; } disk.set(to, disk.get(from)!); disk.delete(from); },
      unlink: async name => { disk.delete(name); },
    } }));
    const controller = new AbortController();
    const pending = store.setCharacterLocale("char_2015_dusk", "日语", controller.signal);
    await started; controller.abort(); release();
    await expect(pending).rejects.toThrow();
    expect(JSON.parse(disk.get("settings.json")!).characterOverrides).toEqual({});
    expect(store.snapshot().characterOverrides).toEqual({});
  });

  it("defaults to Mandarin, 35 percent and inherited per-character preferences", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-settings-"));
    try {
      const store = new VoiceSettingsStore(join(root, "voice-settings.json"));
      const result = await store.load();
      expect(result).toMatchObject({ enabled: true, volume: 0.35, autoChatEnabled: true, defaultLocale: "中文-普通话", characterOverrides: {} });
      result.characterOverrides.x = "日语";
      expect(store.snapshot().characterOverrides).toEqual({});
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("serializes updates without losing unrelated fields and survives restart", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-settings-"));
    try {
      const path = join(root, "voice-settings.json"), store = new VoiceSettingsStore(path);
      await store.load();
      await Promise.all([store.update({ volume: 0.7 }), store.update({ enabled: false })]);
      await store.setCharacterLocale("char_2015_dusk", "日语");
      await store.flush();
      expect(await new VoiceSettingsStore(path).load()).toMatchObject({ volume: 0.7, enabled: false, characterOverrides: { char_2015_dusk: "日语" } });
      await store.setCharacterLocale("char_2015_dusk", null);
      expect(store.snapshot().characterOverrides).toEqual({});
      expect(JSON.parse(await readFile(path, "utf8")).schemaVersion).toBe(1);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("rejects invalid updates and preserves committed preferences after a write failure", async () => {
    const store = new VoiceSettingsStore("unused", async () => { throw new Error("disk full"); });
    await expect(store.update({ volume: 2 })).rejects.toThrow();
    await expect(store.update({ volume: 0.8 })).rejects.toThrow("disk full");
    expect(store.snapshot().volume).toBe(0.35);
    await expect(store.update({ volume: NaN })).rejects.toThrow();
    await expect(store.update({ defaultLocale: "" })).rejects.toThrow();
    await expect(store.setCharacterLocale("__proto__", "日语")).rejects.toThrow();
  });

  it("does not overwrite corrupt settings on read", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-settings-"));
    try {
      const path = join(root, "voice-settings.json");
      await writeFile(path, "{broken");
      await expect(new VoiceSettingsStore(path).load()).rejects.toThrow();
      expect(await readFile(path, "utf8")).toBe("{broken");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
