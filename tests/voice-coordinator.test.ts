import { describe, expect, it } from "vitest";
import { VoiceCoordinator, type VoicePlaybackRequest } from "../src/main/voice/voice-coordinator.js";

function setup() {
  const played: VoicePlaybackRequest[] = [];
  let stopped = 0;
  const coordinator = new VoiceCoordinator({
    play: async request => { played.push(request); },
    stop: async () => { stopped++; },
  });
  coordinator.setContext("session-a", "voice-a", [
    { id: "touch", category: "BUILDING_TOUCHING", condition: "", resourceId: "local-touch" },
    { id: "chat", category: "HOME_SHOW", condition: "提升信赖至40%以查看", resourceId: "local-chat" },
    { id: "battle", category: "BATTLE_SKILL_1", condition: "", resourceId: "local-battle" },
  ]);
  return { coordinator, played, stopped: () => stopped };
}

describe("single-channel voice arbitration", () => {
  it("applies changed volume to the existing host without restarting the current sentence", async () => {
    const volumes: number[] = [];
    const c = new VoiceCoordinator({ play: async () => {}, stop: async () => {}, setVolume: async volume => { volumes.push(volume); } });
    c.setContext("model", "set", [{ id: "a", category: "HOME_SHOW", condition: "", resourceId: "resource" }]);
    await c.request("chat", "a"); const current = c.playing;
    c.setEnvironment({ volume: 0.15 }); await Promise.resolve();
    expect(volumes).toEqual([0.15]); expect(c.playing?.requestId).toBe(current?.requestId);
    await c.dispose();
  });

  it("invalidates an in-flight lower-priority preparation as soon as preview replaces it", async () => {
    let release!: () => void, began!: () => void, stops = 0;
    const entered = new Promise<void>(resolve => { began = resolve; });
    let calls = 0;
    const c = new VoiceCoordinator({ play: async () => { if (++calls === 1) { began(); await new Promise<void>(resolve => { release = resolve; }); } }, stop: async () => { stops++; } });
    c.setContext("model", "set", [{ id: "a", category: "HOME_SHOW", condition: "", resourceId: "resource" }]);
    const first = c.request("chat", "a"); await entered;
    const before = stops, second = c.request("preview", "a"); await Promise.resolve();
    expect(stops).toBeGreaterThan(before);
    release(); expect(await first).toBe(false); expect(await second).toBe(true);
    await c.dispose();
  });

  it("preempts host preparation immediately when stopped, without waiting for play to finish", async () => {
    let release!: () => void, began!: () => void, stops = 0;
    const entered = new Promise<void>(resolve => { began = resolve; });
    const c = new VoiceCoordinator({ play: async () => { began(); await new Promise<void>(resolve => { release = resolve; }); }, stop: async () => { stops++; } });
    c.setContext("model", "set", [{ id: "a", category: "HOME_SHOW", condition: "", resourceId: "resource" }]);
    const pending = c.request("chat", "a"); await entered;
    const before = stops; c.stop(); await Promise.resolve();
    expect(stops).toBeGreaterThan(before);
    release(); expect(await pending).toBe(false);
    await c.dispose();
  });

  it("pauses automatic requests after a post-start host failure until explicit preview succeeds", async () => {
    const { coordinator: c } = setup();
    await c.request("chat", "chat"); c.failed(c.playing!);
    expect(await c.request("chat", "chat")).toBe(false);
    expect(await c.request("preview", "chat")).toBe(true);
    c.finished(c.playing!);
    expect(await c.request("chat", "chat")).toBe(true);
    await c.dispose();
  });

  it("lets interaction interrupt chat, rejects repeated interaction, and lets preview replace either", async () => {
    const { coordinator: c, played } = setup();
    expect(await c.request("chat", "chat")).toBe(true);
    expect(await c.request("interaction", "touch")).toBe(true);
    expect(await c.request("interaction", "touch")).toBe(false);
    expect(await c.request("preview", "chat")).toBe(true);
    expect(await c.request("interaction", "touch")).toBe(false);
    expect(played.map(p => p.kind)).toEqual(["chat", "interaction", "preview"]);
  });

  it("never authorizes excluded, missing or wrong-trigger clips, including explicit preview", async () => {
    const { coordinator: c, played } = setup();
    expect(await c.request("preview", "battle")).toBe(false);
    expect(await c.request("preview", "missing")).toBe(false);
    expect(await c.request("chat", "touch")).toBe(false);
    expect(played).toHaveLength(0);
  });

  it("allows a new explicit preview in DND but stops an existing one upon entering DND", async () => {
    const { coordinator: c } = setup();
    await c.request("preview", "chat");
    c.setEnvironment({ dnd: true });
    await c.flush();
    expect(c.playing).toBeNull();
    expect(await c.request("interaction", "touch")).toBe(false);
    expect(await c.request("preview", "chat")).toBe(true);
  });

  it("blocks every source at zero volume, while locked, and after disposal", async () => {
    const { coordinator: c } = setup();
    c.setEnvironment({ volume: 0 });
    expect(await c.request("preview", "chat")).toBe(false);
    c.setEnvironment({ volume: 0.35, locked: true });
    expect(await c.request("preview", "chat")).toBe(false);
    c.setEnvironment({ locked: false });
    await c.dispose();
    expect(await c.request("preview", "chat")).toBe(false);
  });

  it("keeps manual preview available when hidden or sleeping and suppresses pet sources on the preview page", async () => {
    const { coordinator: c } = setup();
    c.setEnvironment({ visible: false, sleeping: true, previewPage: true });
    expect(await c.request("interaction", "touch")).toBe(false);
    expect(await c.request("preview", "chat")).toBe(true);
  });

  it("invalidates old playback receipts and queued requests on a context change", async () => {
    const { coordinator: c, played } = setup();
    const pending = c.request("chat", "chat");
    c.setContext("session-b", "voice-b", [{ id: "new", category: "HOME_SHOW", condition: "", resourceId: "new-local" }]);
    expect(await pending).toBe(false);
    await c.request("chat", "new");
    const current = c.playing!;
    c.finished({ ...current, epoch: current.epoch - 1 });
    expect(c.playing).toEqual(current);
    c.finished(current);
    expect(c.playing).toBeNull();
    expect(played.map(p => p.voiceSetKey)).toEqual(["voice-b"]);
  });

  it("releases the channel after a host failure without changing the model context", async () => {
    let calls = 0;
    const c = new VoiceCoordinator({ play: async () => { if (++calls === 1) throw new Error("device lost"); }, stop: async () => {} });
    c.setContext("active-model", "voice", [{ id: "a", category: "HOME_SHOW", condition: "", resourceId: "file" }]);
    expect(await c.request("chat", "a")).toBe(false);
    expect(c.playing).toBeNull();
    expect(await c.request("preview", "a")).toBe(true);
  });
});
