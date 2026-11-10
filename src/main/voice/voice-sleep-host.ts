import type { VoicePlaybackHost, VoicePlaybackRequest } from "./voice-coordinator.js";

/** Acknowledged renderer sleep protection precedes actual audio, including decoding. */
export class SleepAwareVoiceHost implements VoicePlaybackHost {
  constructor(private readonly host: VoicePlaybackHost, private readonly setBlocked: (active: boolean) => Promise<void>,
    private readonly current: () => VoicePlaybackRequest | null) {}

  async play(request: VoicePlaybackRequest): Promise<void> {
    await this.#set(true);
    const active = this.current();
    if (!active || active.epoch !== request.epoch || active.requestId !== request.requestId || active.voiceSetKey !== request.voiceSetKey) {
      throw new Error("Voice invalidated while protecting sleep");
    }
    await this.host.play(request);
  }

  async stop(): Promise<void> { await this.host.stop(); await this.synchronize(); }
  synchronize(): Promise<void> { return this.#set(this.current() !== null); }
  setVolume(volume: number): Promise<void> { return this.host.setVolume?.(volume) ?? Promise.resolve(); }
  warm(resourceId: string): Promise<void> { return this.host.warm?.(resourceId) ?? Promise.resolve(); }

  async #set(active: boolean): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([this.setBlocked(active), new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Desktop sleep protection unavailable")), 3000);
      })]);
    } finally { clearTimeout(timer); }
  }
}
