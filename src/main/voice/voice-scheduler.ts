export const VOICE_CHAT_DELAY = { min: 180_000, max: 300_000 } as const;

/** Main-process caller supplies monotonic time and combined environment eligibility. */
export class VoiceChatScheduler {
  #due: number | null = null;
  #lastTime: number | null = null;
  #eligible: boolean | undefined;

  constructor(private readonly random: () => number = Math.random) {}

  reset(): void {
    this.#due = null;
    this.#lastTime = null;
    this.#eligible = undefined;
  }

  playbackEnded(now: number): void {
    this.#lastTime = now;
    this.#due = now + this.#delay();
  }

  /** eligible controls the countdown; canStart gates only the start of a due sentence. */
  update(now: number, eligible: boolean, canStart = true): boolean {
    if (this.#lastTime !== null && now < this.#lastTime) this.#due = null;
    this.#lastTime = now;
    if (!eligible) {
      this.#eligible = false;
      this.#due = null;
      return false;
    }
    if (this.#eligible === false || this.#due === null) this.#due = now + this.#delay();
    this.#eligible = true;
    if (now < this.#due || !canStart) return false;
    // Consume even when no clip can be started. There is no backlog or tight retry loop.
    this.#due = now + this.#delay();
    return true;
  }

  #delay(): number {
    return VOICE_CHAT_DELAY.min + boundedRandom(this.random) * (VOICE_CHAT_DELAY.max - VOICE_CHAT_DELAY.min);
  }
}

/** A finite shuffle bag; candidate changes cannot leave stale-character IDs behind. */
export class VoiceShuffleBag {
  #remaining: string[] = [];
  #recent: string[] = [];
  #candidates: string[] = [];

  constructor(private readonly random: () => number = Math.random) {}

  next(candidates: readonly string[]): string | null {
    const unique = [...new Set(candidates)];
    if (!unique.length) return null;
    if (unique.length !== this.#candidates.length || unique.some(id => !this.#candidates.includes(id))) {
      this.#candidates = unique;
      this.#remaining = [];
      this.#recent = this.#recent.filter(id => unique.includes(id));
    }
    const avoid = this.#recent.slice(-(unique.length > 3 ? 3 : unique.length > 1 ? 1 : 0));
    const eligible = (id: string) => unique.length === 1 || !avoid.includes(id);
    if (!this.#remaining.some(eligible)) {
      this.#remaining = [...unique];
      for (let i = this.#remaining.length - 1; i > 0; i--) {
        const j = Math.min(i, Math.floor(boundedRandom(this.random) * (i + 1)));
        [this.#remaining[i], this.#remaining[j]] = [this.#remaining[j]!, this.#remaining[i]!];
      }
    }
    const index = this.#remaining.findIndex(eligible);
    const selected = this.#remaining.splice(index, 1)[0]!;
    this.#recent = [...this.#recent.slice(-2), selected];
    return selected;
  }
}

function boundedRandom(random: () => number): number {
  const value = random();
  if (!Number.isFinite(value)) throw new Error("Invalid voice random value");
  return Math.max(0, Math.min(1, value));
}
