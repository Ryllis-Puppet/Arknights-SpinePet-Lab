import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { afterEach, expect, it, vi } from "vitest";
import { AudioHost } from "../src/main/voice/audio-host.js";

const bridge = vi.hoisted(() => ({ command: undefined as ((command: any) => void) | undefined, reply: undefined as any, win: undefined as any, commands: [] as string[] }));
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  const ipcMain = new EventEmitter();
  bridge.reply = (value: unknown) => ipcMain.emit("voice-audio:reply", { sender: bridge.win.webContents }, value);
  class BrowserWindow extends EventEmitter {
    destroyed = false;
    webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, send(_channel: string, command: any) { bridge.commands.push(command.type); bridge.command!(command); } });
    constructor() { super(); bridge.win = this; }
    isDestroyed() { return this.destroyed; }
    async loadFile() {}
    destroy() { this.destroyed = true; this.emit("closed"); }
  }
  return { BrowserWindow, ipcMain };
});
afterEach(() => { vi.useRealTimers(); bridge.commands.length = 0; });

it("cancels a timed-out play so delayed renderer decoding cannot start it", async () => {
  vi.useFakeTimers();
  let finishDecode!: () => void, starts = 0;
  const gain = { gain: { value: 0.3, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} };
  class Context {
    currentTime = 0; destination = {};
    createGain() { return gain; }
    async resume() {}
    decodeAudioData() { return new Promise(resolve => { finishDecode = () => resolve({ duration: 1, length: 100, numberOfChannels: 1 }); }); }
    createBufferSource() { return { connect() {}, disconnect() {}, stop() {}, start() { starts++; } }; }
  }
  const code = ts.transpileModule(readFileSync("src/renderer/audio-renderer.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports: {}, AudioContext: Context, Uint8Array, navigator: {}, setTimeout, clearTimeout,
    window: { addEventListener() {}, spinePetAudio: { onCommand(listener: any) { bridge.command = listener; }, reply: bridge.reply } } });
  const host = new AudioHost({ projectRoot: ".", readResource: async () => new Uint8Array([1]), onFinished() {} });
  try {
    const playing = host.play({ epoch: 1, requestId: 1, voiceSetKey: "x", clipId: "a", resourceId: "r", kind: "preview", volume: 0.3 }).catch(error => error.message);
    await vi.waitFor(() => expect(finishDecode).toBeTypeOf("function"));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await playing).toBe("Audio host timeout");
    finishDecode();
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(starts).toBe(0);
  } finally { await host.dispose(); }
});
