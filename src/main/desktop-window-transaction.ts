export type DesktopWindowTransactionKind = "scale" | "special";

export type DesktopWindowTransactionDecision = {
  accepted: true;
  transactionId: number;
} | {
  accepted: false;
  reason: "scale-active" | "special-active";
};

interface ActiveTransaction {
  kind: DesktopWindowTransactionKind;
  transactionId: number;
}

export class DesktopWindowTransactionGuard {
  #active: ActiveTransaction | undefined;

  beginScale(transactionId: number): DesktopWindowTransactionDecision {
    return this.begin("scale", transactionId);
  }

  beginSpecial(transactionId: number): DesktopWindowTransactionDecision {
    return this.begin("special", transactionId);
  }

  completeScale(transactionId: number): boolean {
    return this.complete("scale", transactionId);
  }

  completeSpecial(transactionId: number): boolean {
    return this.complete("special", transactionId);
  }

  dispose(): void {
    this.#active = undefined;
  }

  private begin(
    kind: DesktopWindowTransactionKind,
    transactionId: number,
  ): DesktopWindowTransactionDecision {
    if (!Number.isSafeInteger(transactionId) || transactionId < 1) {
      throw new Error(`Invalid desktop window transaction id ${String(transactionId)}`);
    }
    if (!this.#active) {
      this.#active = { kind, transactionId };
      return { accepted: true, transactionId };
    }
    if (this.#active.kind === kind && this.#active.transactionId === transactionId) {
      return { accepted: true, transactionId };
    }
    return {
      accepted: false,
      reason: this.#active.kind === "scale" ? "scale-active" : "special-active",
    };
  }

  private complete(kind: DesktopWindowTransactionKind, transactionId: number): boolean {
    if (this.#active?.kind !== kind || this.#active.transactionId !== transactionId) {
      return false;
    }
    this.#active = undefined;
    return true;
  }
}
