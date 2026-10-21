export interface RendererScaleTransactionSnapshot {
  pending: boolean;
  transitionActive: boolean;
  blocksSpecial: boolean;
}

export interface RendererScaleTransactionLease {
  readonly revision: number;
  isCurrent(): boolean;
  activateTransition(): boolean;
  finish(): void;
}

type ScaleTransactionPhase = "pending" | "transition";

export class RendererScaleTransactionGuard {
  #revision = 0;
  #disposed = false;
  #transactions = new Map<number, ScaleTransactionPhase>();

  begin(): RendererScaleTransactionLease {
    if (this.#disposed) throw new Error("Renderer scale transaction guard is disposed");
    const revision = ++this.#revision;
    this.#transactions.set(revision, "pending");
    let finished = false;
    return {
      revision,
      isCurrent: () => !this.#disposed && revision === this.#revision,
      activateTransition: () => {
        if (finished || this.#disposed || revision !== this.#revision) return false;
        if (!this.#transactions.has(revision)) return false;
        this.#transactions.set(revision, "transition");
        return true;
      },
      finish: () => {
        if (finished) return;
        finished = true;
        this.#transactions.delete(revision);
      },
    };
  }

  snapshot(): RendererScaleTransactionSnapshot {
    let pending = false;
    let transitionActive = false;
    for (const phase of this.#transactions.values()) {
      if (phase === "pending") pending = true;
      if (phase === "transition") transitionActive = true;
    }
    return {
      pending,
      transitionActive,
      blocksSpecial: pending || transitionActive,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#revision++;
    this.#transactions.clear();
  }
}

export type RendererSpecialTransactionState =
  | "idle"
  | "expanding"
  | "expanded"
  | "restoring"
  | "recovery-required"
  | "disposed";

export interface RendererSpecialWindowPort<TSnapshot, TOverflow> {
  expand(transactionId: number, overflow: TOverflow): Promise<TSnapshot>;
  restore(transactionId: number): Promise<TSnapshot>;
  recover?(transactionId: number): Promise<TSnapshot>;
}

export type RendererSpecialBeginOutcome<TSnapshot> = {
  status: "expanded";
  snapshot: TSnapshot;
  errors: unknown[];
} | {
  status: "rolled-back" | "stale";
  snapshot: TSnapshot;
  errors: unknown[];
} | {
  status: "recovery-required";
  errors: unknown[];
} | {
  status: "disposed" | "blocked";
  errors: unknown[];
};

export type RendererSpecialRestoreOutcome<TSnapshot> = {
  status: "restored";
  snapshot: TSnapshot;
  errors: unknown[];
} | {
  status: "recovery-required";
  errors: unknown[];
} | {
  status: "disposed";
  errors: unknown[];
} | {
  status: "stale";
  errors: unknown[];
};

type RendererSpecialRecoveryOutcome<TSnapshot> =
  Exclude<RendererSpecialRestoreOutcome<TSnapshot>, { status: "stale" }>;

export class RendererSpecialWindowTransaction<TSnapshot, TOverflow> {
  #state: RendererSpecialTransactionState = "idle";
  #transactionId: number | undefined;

  constructor(
    private readonly port: RendererSpecialWindowPort<TSnapshot, TOverflow>,
    private readonly restoreAttempts = 2,
  ) {
    if (!Number.isSafeInteger(restoreAttempts) || restoreAttempts < 1) {
      throw new Error("Special window restore attempts must be a positive integer");
    }
  }

  get state(): RendererSpecialTransactionState {
    return this.#state;
  }

  async begin(
    transactionId: number,
    overflow: TOverflow,
    isCurrent: () => boolean,
  ): Promise<RendererSpecialBeginOutcome<TSnapshot>> {
    if (this.#state === "disposed") return { status: "disposed", errors: [] };
    if (this.#state !== "idle") return { status: "blocked", errors: [] };
    this.#transactionId = transactionId;
    this.#state = "expanding";
    let snapshot: TSnapshot;
    try {
      snapshot = await this.port.expand(transactionId, overflow);
    } catch (error) {
      if (this.isDisposed()) return { status: "disposed", errors: [error] };
      const recovery = await this.restoreWithRetries(transactionId);
      if (recovery.status === "restored") {
        return {
          status: "rolled-back",
          snapshot: recovery.snapshot,
          errors: [error, ...recovery.errors],
        };
      }
      return { ...recovery, errors: [error, ...recovery.errors] };
    }

    if (this.isDisposed()) return { status: "disposed", errors: [] };
    if (!isCurrent()) {
      const recovery = await this.restoreWithRetries(transactionId);
      if (recovery.status === "restored") {
        return { status: "stale", snapshot: recovery.snapshot, errors: recovery.errors };
      }
      return recovery;
    }
    this.#state = "expanded";
    return { status: "expanded", snapshot, errors: [] };
  }

  finish(
    transactionId: number,
    beforeAttempt: () => Promise<unknown> = async () => undefined,
    isAttemptCurrent: (marker: unknown) => boolean = () => true,
  ): Promise<RendererSpecialRestoreOutcome<TSnapshot>> {
    if (this.#state === "disposed") return Promise.resolve({ status: "disposed", errors: [] });
    if (this.#transactionId !== transactionId) {
      return Promise.resolve({ status: "stale", errors: [] });
    }
    return this.restoreWithRetries(transactionId, beforeAttempt, isAttemptCurrent);
  }

  dispose(): void {
    this.#state = "disposed";
    this.#transactionId = undefined;
  }

  private async restoreWithRetries(
    transactionId: number,
    beforeAttempt: () => Promise<unknown> = async () => undefined,
    isAttemptCurrent: (marker: unknown) => boolean = () => true,
  ): Promise<RendererSpecialRecoveryOutcome<TSnapshot>> {
    this.#state = "restoring";
    const errors: unknown[] = [];
    for (let attempt = 0; attempt < this.restoreAttempts; attempt++) {
      const marker = await beforeAttempt();
      if (this.isDisposed()) return { status: "disposed", errors };
      try {
        const snapshot = await this.port.restore(transactionId);
        if (this.isDisposed()) return { status: "disposed", errors };
        if (!isAttemptCurrent(marker)) {
          errors.push(new Error("Special window restore overlapped a placement change"));
          continue;
        }
        this.#state = "idle";
        this.#transactionId = undefined;
        return { status: "restored", snapshot, errors };
      } catch (error) {
        errors.push(error);
      }
    }
    if (this.port.recover) {
      try {
        const snapshot = await this.port.recover(transactionId);
        if (this.isDisposed()) return { status: "disposed", errors };
        this.#state = "idle";
        this.#transactionId = undefined;
        return { status: "restored", snapshot, errors };
      } catch (error) {
        errors.push(error);
      }
    }
    this.#state = "recovery-required";
    return { status: "recovery-required", errors };
  }

  private isDisposed(): boolean {
    return this.#state === "disposed";
  }
}
