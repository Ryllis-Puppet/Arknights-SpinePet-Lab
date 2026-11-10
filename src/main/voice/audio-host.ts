import { BrowserWindow, ipcMain, type IpcMainEvent } from "electron";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { VoicePlaybackHost, VoicePlaybackRequest } from "./voice-coordinator.js";

export interface AudioVerification { duration: number; pcmBytes: number }
export interface AudioHostOptions {
  projectRoot: string;
  readResource(id: string): Promise<Uint8Array>;
  onFinished(request: VoicePlaybackRequest): void;
  onFailed?(request: VoicePlaybackRequest): void;
}

/** Only Main passes bytes from a trusted resource lookup; the renderer has no filesystem API. */
export class AudioHost implements VoicePlaybackHost {
  #window: BrowserWindow | undefined;
  #ready: Promise<void> | undefined;
  #disposed = false;
  #active: VoicePlaybackRequest | undefined;
  #playRevision = 0;
  #crashes = 0;
  #volume: number | undefined;
  #pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();

  constructor(private readonly options: AudioHostOptions) { ipcMain.on("voice-audio:reply", this.#reply); }

  get windowCount(): number { return this.#window && !this.#window.isDestroyed() ? 1 : 0; }
  recover(): void { this.#crashes = 0; }

  async verify(bytes: Uint8Array): Promise<AudioVerification> {
    checkBytes(bytes);
    const result = await this.#command({ type: "verify", bytes });
    const info = result as Partial<AudioVerification> | null;
    if (!info || typeof info.duration !== "number" || !Number.isFinite(info.duration) || info.duration <= 0 || info.duration > 180
      || typeof info.pcmBytes !== "number" || !Number.isSafeInteger(info.pcmBytes) || info.pcmBytes <= 0) throw new Error("Unsupported audio resource");
    return { duration: info.duration, pcmBytes: info.pcmBytes };
  }

  async play(request: VoicePlaybackRequest): Promise<void> {
    if (request.kind === "preview") this.#crashes = 0;
    const revision = ++this.#playRevision;
    const bytes = await this.options.readResource(request.resourceId);
    if (revision !== this.#playRevision || this.#disposed) throw new Error("Audio request invalidated");
    checkBytes(bytes);
    this.#active = { ...request };
    try { await this.#command({ type: "play", request: { ...request, volume: this.#volume ?? request.volume }, bytes }); }
    catch (error) {
      if (revision === this.#playRevision) {
        this.#playRevision++;
        this.#active = undefined;
        // Invalidate pending decode immediately; do not wait for another acknowledged command.
        const win = this.#window;
        if (!this.#disposed && win && !win.isDestroyed()) {
          win.webContents.send("voice-audio:command", { type: "stop", id: randomUUID() });
        }
      }
      throw error;
    }
  }

  async stop(): Promise<void> {
    this.#playRevision++;
    this.#active = undefined;
    if (!this.windowCount || this.#disposed) return;
    await this.#command({ type: "stop" });
  }

  async setVolume(volume: number): Promise<void> {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error("Invalid voice volume");
    this.#volume = volume;
    if (this.windowCount && !this.#disposed) await this.#command({ type: "volume", volume });
  }

  async warm(resourceId: string): Promise<void> {
    const bytes = await this.options.readResource(resourceId);
    checkBytes(bytes);
    await this.#command({ type: "warm", resourceId, bytes });
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#active = undefined;
    ipcMain.removeListener("voice-audio:reply", this.#reply);
    this.#rejectPending(new Error("Audio host disposed"));
    if (this.#window && !this.#window.isDestroyed()) this.#window.destroy();
    this.#window = undefined;
  }

  async #ensureWindow(): Promise<void> {
    if (this.#disposed) throw new Error("Audio host disposed");
    if (this.#crashes >= 2) throw new Error("Audio host paused after repeated failures");
    if (this.#ready) return this.#ready;
    const win = new BrowserWindow({ show: false, width: 1, height: 1, skipTaskbar: true,
      webPreferences: { preload: join(this.options.projectRoot, "dist/renderer/audio-preload.cjs"),
        sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false,
        autoplayPolicy: "no-user-gesture-required" } });
    this.#window = win;
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", event => event.preventDefault());
    let lostOnce = false;
    const lost = () => {
      if (lostOnce) return;
      lostOnce = true;
      if (!this.#disposed) this.#crashes++;
      const active = this.#active;
      this.#active = undefined;
      this.#rejectPending(new Error("Audio host unavailable"));
      if (this.#window === win) { this.#window = undefined; this.#ready = undefined; }
      if (!win.isDestroyed()) win.destroy();
      if (active) this.options.onFailed?.(active);
    };
    win.webContents.once("render-process-gone", lost);
    win.once("closed", lost);
    this.#ready = win.loadFile(join(this.options.projectRoot, "dist/renderer/audio.html"));
    try { await this.#ready; } catch (error) { lost(); throw error; }
  }

  async #command(command: Record<string, unknown>): Promise<unknown> {
    await this.#ensureWindow();
    const win = this.#window;
    if (this.#disposed || !win || win.isDestroyed()) throw new Error("Audio host unavailable");
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.#pending.delete(id); reject(new Error("Audio host timeout")); }, 15_000);
      this.#pending.set(id, { resolve, reject, timer });
      win.webContents.send("voice-audio:command", { ...command, id });
    });
  }

  #reply = (event: IpcMainEvent, value: unknown): void => {
    if (!this.#window || this.#window.isDestroyed() || event.sender !== this.#window.webContents || !value || typeof value !== "object") return;
    const message = value as { id?: string; error?: string; result?: unknown; ended?: VoicePlaybackRequest; failed?: VoicePlaybackRequest };
    if (message.ended || message.failed) {
      const receipt = (message.ended ?? message.failed)!, active = this.#active;
      if (active && active.requestId === receipt.requestId && active.epoch === receipt.epoch && active.voiceSetKey === receipt.voiceSetKey) {
        this.#active = undefined;
        if (message.failed) this.options.onFailed?.(active);
        else this.options.onFinished(active);
      }
      return;
    }
    const pending = message.id ? this.#pending.get(message.id) : undefined;
    if (!pending) return;
    this.#pending.delete(message.id!);
    clearTimeout(pending.timer);
    if (message.error) pending.reject(new Error("Audio decode or playback failed"));
    else pending.resolve(message.result);
  };

  #rejectPending(error: Error): void {
    for (const pending of this.#pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.#pending.clear();
  }
}

function checkBytes(bytes: Uint8Array): void {
  if (!bytes.byteLength || bytes.byteLength > 20 * 1024 * 1024) throw new Error("Unsupported audio size");
}
