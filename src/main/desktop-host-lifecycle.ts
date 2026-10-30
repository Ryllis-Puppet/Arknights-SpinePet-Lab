import type {
  DesktopSessionReplacementHost,
  DesktopSessionReplacementLease,
} from "./desktop-switch.js";

export type DesktopHostOwner = "EXPLICIT" | "WINDOW" | "TRAY";

export interface DesktopHostLifecycleOptions {
  owner: DesktopHostOwner;
  hasOpenWindows(): boolean;
  quit(): void;
}

export class DesktopHostLifecycle implements DesktopSessionReplacementHost {
  readonly #replacementTokens = new Set<symbol>();
  #owner: DesktopHostOwner;
  #exiting = false;

  constructor(private readonly options: DesktopHostLifecycleOptions) {
    this.#owner = options.owner;
  }

  setOwner(owner: DesktopHostOwner): void {
    if (this.#exiting) return;
    this.#owner = owner;
  }

  beginSessionReplacement(): DesktopSessionReplacementLease {
    if (this.#exiting) return { release: () => undefined };
    const token = Symbol("desktop-session-replacement");
    this.#replacementTokens.add(token);
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        this.#replacementTokens.delete(token);
      },
    };
  }

  beginExit(): void {
    this.#exiting = true;
    this.#replacementTokens.clear();
  }

  onWindowAllClosed(): void {
    if (this.#exiting
      || this.#owner !== "WINDOW"
      || this.#replacementTokens.size > 0
      || this.options.hasOpenWindows()) return;
    this.options.quit();
  }
}
