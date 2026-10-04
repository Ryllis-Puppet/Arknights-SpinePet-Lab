export interface DesktopSessionLease {
  release(): void;
}

export class SingleDesktopSessionGuard {
  #activeToken: symbol | undefined;

  get active(): boolean {
    return this.#activeToken !== undefined;
  }

  acquire(): DesktopSessionLease {
    if (this.#activeToken) {
      throw new Error("A desktop pet session is already active in this Electron process");
    }
    const token = Symbol("desktop-session");
    this.#activeToken = token;
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        if (this.#activeToken === token) this.#activeToken = undefined;
      },
    };
  }
}
