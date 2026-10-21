import type { InteractionBounds, Point } from "./desktop-interaction.js";
import {
  expandedContentBounds,
  translateBoundsWithContentMove,
  type ViewportOverflow,
} from "./desktop-window.js";
import { DesktopWindowTransactionGuard } from "./desktop-window-transaction.js";

export interface DesktopSpecialWindowPort {
  isDestroyed(): boolean;
  getContentBounds(): InteractionBounds;
  getBounds(): InteractionBounds;
  setContentBounds(bounds: InteractionBounds, animate?: boolean): void;
}

export interface SpecialWindowTransactionSnapshot {
  transactionId: number;
  expanded: boolean;
  normalContentBounds: InteractionBounds;
  contentBounds: InteractionBounds;
  normalWindowBounds: InteractionBounds;
  windowBounds: InteractionBounds;
  offset: Point;
}

export class SpecialWindowMutationError extends Error {
  constructor(
    readonly stage: "expand" | "restore",
    readonly transactionId: number,
    readonly recovered: boolean,
    readonly originalError: unknown,
    readonly recoveryError?: unknown,
  ) {
    const originalMessage = originalError instanceof Error
      ? originalError.message
      : String(originalError);
    const recoveryMessage = recoveryError === undefined
      ? ""
      : `; rollback failed: ${recoveryError instanceof Error ? recoveryError.message : String(recoveryError)}`;
    super(`Special window ${stage} failed; rollback ${recovered ? "succeeded" : "failed"}: ${originalMessage}${recoveryMessage}`);
    this.name = "SpecialWindowMutationError";
  }
}

export class DesktopSpecialWindowTransaction {
  #normalContentBounds: InteractionBounds | undefined;
  #normalWindowBounds: InteractionBounds | undefined;
  #transactionId: number | undefined;
  #disposed = false;

  constructor(
    private readonly win: DesktopSpecialWindowPort,
    private readonly transactions: DesktopWindowTransactionGuard,
    private readonly onWindowChanged: () => void = () => undefined,
  ) {}

  get expanded(): boolean {
    return this.#normalContentBounds !== undefined;
  }

  get normalPosition(): Point {
    const bounds = this.#normalContentBounds ?? this.currentContentBounds();
    return { x: bounds.x, y: bounds.y };
  }

  owns(transactionId: number): boolean {
    return !this.#disposed
      && this.#transactionId === transactionId
      && this.#normalContentBounds !== undefined;
  }

  expand(
    transactionId: number,
    overflow: ViewportOverflow,
  ): SpecialWindowTransactionSnapshot {
    this.assertUsable();
    const decision = this.transactions.beginSpecial(transactionId);
    if (!decision.accepted) {
      throw new Error(`Special window transaction blocked: ${decision.reason}`);
    }
    if (this.#transactionId === transactionId && this.#normalContentBounds) {
      return this.snapshot(transactionId, true);
    }
    this.#transactionId = transactionId;
    this.#normalContentBounds = this.currentContentBounds();
    this.#normalWindowBounds = this.currentWindowBounds();
    const target = expandedContentBounds(this.#normalContentBounds, overflow);
    const expanded = target.x !== this.#normalContentBounds.x
      || target.y !== this.#normalContentBounds.y
      || target.width !== this.#normalContentBounds.width
      || target.height !== this.#normalContentBounds.height;
    if (expanded) {
      try {
        this.win.setContentBounds(target, false);
        this.onWindowChanged();
      } catch (error) {
        const recoveryError = this.tryRestoreNormalBounds();
        const recovered = recoveryError === undefined;
        if (recovered) this.clear(transactionId);
        throw new SpecialWindowMutationError(
          "expand",
          transactionId,
          recovered,
          error,
          recoveryError,
        );
      }
    }
    return this.snapshot(transactionId, expanded);
  }

  restore(transactionId: number): SpecialWindowTransactionSnapshot {
    this.assertUsable();
    if (this.#transactionId !== undefined && this.#transactionId !== transactionId) {
      throw new Error(
        `Stale Special window transaction ${transactionId}; active transaction is ${this.#transactionId}`,
      );
    }
    if (!this.#normalContentBounds) {
      return this.snapshot(transactionId, false);
    }
    const restoreBounds = { ...this.#normalContentBounds };
    try {
      this.win.setContentBounds(restoreBounds, false);
      this.onWindowChanged();
    } catch (error) {
      throw new SpecialWindowMutationError("restore", transactionId, false, error);
    }
    this.clear(transactionId);
    return this.snapshot(transactionId, false, restoreBounds);
  }

  recover(transactionId: number): SpecialWindowTransactionSnapshot {
    this.assertUsable();
    if (this.#transactionId !== transactionId || !this.#normalContentBounds) {
      throw new Error(
        `Special window terminal recovery rejected for stale transaction ${transactionId}`,
      );
    }
    const restoreBounds = { ...this.#normalContentBounds };
    try {
      this.win.setContentBounds(restoreBounds, false);
      this.onWindowChanged();
    } catch (error) {
      throw new Error(
        `Special window terminal recovery failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    this.clear(transactionId);
    return this.snapshot(transactionId, false, restoreBounds);
  }

  trackContentMove(previous: InteractionBounds, current: InteractionBounds): void {
    if (!this.#normalContentBounds) return;
    this.#normalContentBounds = translateBoundsWithContentMove(
      this.#normalContentBounds,
      previous,
      current,
    );
    if (this.#normalWindowBounds) {
      this.#normalWindowBounds = translateBoundsWithContentMove(
        this.#normalWindowBounds,
        previous,
        current,
      );
    }
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#transactionId !== undefined) {
      this.transactions.completeSpecial(this.#transactionId);
    }
    this.#normalContentBounds = undefined;
    this.#normalWindowBounds = undefined;
    this.#transactionId = undefined;
  }

  private tryRestoreNormalBounds(): unknown | undefined {
    if (!this.#normalContentBounds || this.win.isDestroyed()) {
      return new Error("Special window is unavailable for rollback");
    }
    try {
      this.win.setContentBounds({ ...this.#normalContentBounds }, false);
      this.onWindowChanged();
      return undefined;
    } catch (error) {
      return error;
    }
  }

  private clear(transactionId: number): void {
    this.#normalContentBounds = undefined;
    this.#normalWindowBounds = undefined;
    this.#transactionId = undefined;
    this.transactions.completeSpecial(transactionId);
  }

  private snapshot(
    transactionId: number,
    expanded: boolean,
    normalContentOverride?: InteractionBounds,
  ): SpecialWindowTransactionSnapshot {
    const contentBounds = this.currentContentBounds();
    const windowBounds = this.currentWindowBounds();
    const normalContentBounds = normalContentOverride
      ?? this.#normalContentBounds
      ?? contentBounds;
    return {
      transactionId,
      expanded,
      normalContentBounds: { ...normalContentBounds },
      contentBounds: { ...contentBounds },
      normalWindowBounds: { ...(this.#normalWindowBounds ?? windowBounds) },
      windowBounds: { ...windowBounds },
      offset: {
        x: normalContentBounds.x - contentBounds.x,
        y: normalContentBounds.y - contentBounds.y,
      },
    };
  }

  private assertUsable(): void {
    if (this.#disposed || this.win.isDestroyed()) {
      throw new Error("Special window transaction is disposed");
    }
  }

  private currentContentBounds(): InteractionBounds {
    return { ...this.win.getContentBounds() };
  }

  private currentWindowBounds(): InteractionBounds {
    return { ...this.win.getBounds() };
  }
}
