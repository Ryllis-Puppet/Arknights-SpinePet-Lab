import { voicePolicy, type VoiceTrigger } from "./voice-policy.js";

export interface PlayableVoiceClip {
  id: string;
  category: string;
  condition: string;
  resourceId: string;
}

export interface VoicePlaybackRequest {
  epoch: number;
  requestId: number;
  voiceSetKey: string;
  clipId: string;
  resourceId: string;
  kind: VoiceTrigger | "preview";
  volume: number;
}

export interface VoicePlaybackHost {
  /** Resolves once playback actually starts, rejects if it cannot start. */
  play(request: VoicePlaybackRequest): Promise<void>;
  stop(): Promise<void>;
  setVolume?(volume: number): Promise<void>;
  warm?(resourceId: string): Promise<void>;
}

export interface VoiceEnvironment {
  enabled: boolean;
  volume: number;
  autoChatEnabled: boolean;
  visible: boolean;
  sleeping: boolean;
  locked: boolean;
  dnd: boolean;
  previewPage: boolean;
  dragging: boolean;
  menuOpen: boolean;
}

const PRIORITY = { preview: 3, interaction: 2, greeting: 1, chat: 1 } as const;

/** App-scoped arbiter; it never changes a model, animation, window or download. */
export class VoiceCoordinator {
  #epoch = 0;
  #requestId = 0;
  #voiceSetKey = "";
  #sessionKey = "";
  #clips: PlayableVoiceClip[] = [];
  #active: VoicePlaybackRequest | null = null;
  #tail: Promise<unknown> = Promise.resolve();
  #disposed = false;
  #automaticFailed = false;
  #environment: VoiceEnvironment = {
    enabled: true, volume: 0.35, autoChatEnabled: true, visible: true, sleeping: false,
    locked: false, dnd: false, previewPage: false, dragging: false, menuOpen: false,
  };

  constructor(private readonly host: VoicePlaybackHost) {}

  get playing(): VoicePlaybackRequest | null { return this.#active ? { ...this.#active } : null; }

  setContext(sessionKey: string, voiceSetKey: string, clips: readonly PlayableVoiceClip[]): void {
    if (this.#disposed) return;
    if (sessionKey !== this.#sessionKey || voiceSetKey !== this.#voiceSetKey) {
      this.stop();
      this.#epoch++;
      this.#automaticFailed = false;
    }
    this.#sessionKey = sessionKey;
    this.#voiceSetKey = voiceSetKey;
    this.#clips = clips.map(clip => ({ ...clip }));
  }

  setEnvironment(patch: Partial<VoiceEnvironment>): void {
    if (patch.volume !== undefined && (!Number.isFinite(patch.volume) || patch.volume < 0 || patch.volume > 1)) throw new Error("Invalid voice volume");
    const old = this.#environment;
    const next = { ...old, ...patch };
    this.#environment = next;
    if (old.volume !== next.volume && this.host.setVolume) {
      const active = this.#active;
      void this.host.setVolume(next.volume).catch(() => { if (active && this.#current(active)) { this.failed(active); void this.host.stop(); } });
    }
    if (this.#active && ((!old.dnd && next.dnd) || !this.#allowed(this.#active.kind)
      || (old.previewPage && !next.previewPage && this.#active.kind === "preview"))) this.stop();
  }

  async request(kind: VoicePlaybackRequest["kind"], clipId: string): Promise<boolean> {
    const clip = this.#clips.find(clip => clip.id === clipId);
    if (!clip || !clip.resourceId || !this.#allowed(kind)) return false;
    const policy = voicePolicy(clip.category, clip.condition);
    if (!policy.retain || (kind !== "preview" && policy.trigger !== kind)) return false;
    if (this.#active && kind !== "preview" && PRIORITY[kind] <= PRIORITY[this.#active.kind]) return false;
    const interrupted = this.#active ? this.host.stop().catch(() => undefined) : Promise.resolve();
    const request: VoicePlaybackRequest = {
      epoch: this.#epoch, requestId: ++this.#requestId, voiceSetKey: this.#voiceSetKey,
      clipId, resourceId: clip.resourceId, kind, volume: this.#environment.volume,
    };
    this.#active = request;
    const operation = this.#tail.then(async () => {
      await interrupted;
      if (!this.#current(request)) return false;
      try {
        await this.host.stop();
        if (!this.#current(request) || !this.#allowed(kind)) return false;
        await this.host.play(request);
        if (!this.#current(request)) return false;
        if (kind === "preview") this.#automaticFailed = false;
        return true;
      } catch {
        if (this.#current(request)) {
          this.#active = null;
          this.#automaticFailed = true;
        }
        return false;
      }
    });
    this.#tail = operation;
    return operation;
  }

  finished(receipt: Pick<VoicePlaybackRequest, "epoch" | "requestId" | "voiceSetKey">): boolean {
    if (!this.#current(receipt)) return false;
    this.#active = null;
    return true;
  }

  stop(): void {
    this.#active = null;
    this.#requestId++;
    // Stop must reach the host even while a previous play is still reading or decoding.
    const stopped = this.host.stop().catch(() => undefined);
    this.#tail = Promise.all([this.#tail, stopped]).then(() => undefined, () => undefined);
  }

  failed(receipt: Pick<VoicePlaybackRequest, "epoch" | "requestId" | "voiceSetKey">): boolean {
    if (!this.#current(receipt)) return false;
    this.#active = null; this.#automaticFailed = true; return true;
  }

  async flush(): Promise<void> { await this.#tail; }
  async dispose(): Promise<void> { this.#disposed = true; this.stop(); await this.flush(); }

  #current(receipt: Pick<VoicePlaybackRequest, "epoch" | "requestId" | "voiceSetKey">): boolean {
    return this.#active?.epoch === receipt.epoch && this.#active.requestId === receipt.requestId && this.#active.voiceSetKey === receipt.voiceSetKey;
  }

  #allowed(kind: VoicePlaybackRequest["kind"]): boolean {
    const e = this.#environment;
    if (this.#disposed || !this.#sessionKey || !e.enabled || e.volume <= 0 || e.locked) return false;
    if (kind === "preview") return true;
    if (e.dnd || !e.visible || e.sleeping || e.previewPage) return false;
    if (kind === "interaction") return true;
    return !e.dragging && !e.menuOpen && !this.#automaticFailed && (kind !== "chat" || e.autoChatEnabled);
  }
}
