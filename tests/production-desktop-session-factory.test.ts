import { describe, expect, it } from "vitest";
import { SingleDesktopSessionGuard } from "../src/main/desktop-session.js";
import {
  ProductionDesktopSessionFactory,
  type ProductionDesktopSessionPlan,
} from "../src/main/production-desktop-session-factory.js";

interface PreparedModel {
  id: string;
}

class FakeWindow {
  destroyed = false;
  #closed: (() => void) | undefined;

  once(event: "closed", listener: () => void): void {
    if (event === "closed") this.#closed = listener;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.#closed?.();
  }
}

describe("ProductionDesktopSessionFactory", () => {
  it("installs required handlers before renderer boot and returns the production adapter", async () => {
    const events: string[] = [];
    const guard = new SingleDesktopSessionGuard();
    const factory = new ProductionDesktopSessionFactory<PreparedModel, FakeWindow>({
      guard,
      buildPlan: ({ prepared, session }) => {
        const window = session.start(() => new FakeWindow());
        const plan: ProductionDesktopSessionPlan<FakeWindow> = {
          window,
          installRequiredHandlers: () => events.push("handlers"),
          bootRenderer: async () => {
            events.push("renderer");
          },
          complete: async () => ({
            beginSwitch: async () => ({ allowed: true }),
            cancelSwitch: async () => events.push("cancel"),
            savePosition: async () => events.push("save"),
          }),
        };
        expect(prepared.id).toBe("model-a");
        return plan;
      },
    });

    const runtime = await factory.create({ id: "model-a" });

    expect(events).toEqual(["handlers", "renderer"]);
    expect(runtime.prepared).toEqual({ id: "model-a" });
    expect(runtime.window.destroyed).toBe(false);
    expect(guard.active).toBe(true);
    runtime.dispose();
    expect(runtime.window.destroyed).toBe(true);
    expect(guard.active).toBe(false);
  });

  it("aborts the pending session and releases its lease when activation fails", async () => {
    const guard = new SingleDesktopSessionGuard();
    let window: FakeWindow | undefined;
    const factory = new ProductionDesktopSessionFactory<PreparedModel, FakeWindow>({
      guard,
      buildPlan: ({ session }) => {
        window = session.start(() => new FakeWindow());
        return {
          window,
          installRequiredHandlers: () => undefined,
          bootRenderer: async () => {
            throw new Error("renderer failed");
          },
          complete: async () => {
            throw new Error("unreachable");
          },
        };
      },
    });

    await expect(factory.create({ id: "broken" })).rejects.toThrow("renderer failed");

    expect(window?.destroyed).toBe(true);
    expect(guard.active).toBe(false);
  });

  it("rejects a second create while the first production session owns the app guard", async () => {
    const guard = new SingleDesktopSessionGuard();
    const factory = new ProductionDesktopSessionFactory<PreparedModel, FakeWindow>({
      guard,
      buildPlan: ({ session }) => ({
        window: session.start(() => new FakeWindow()),
        installRequiredHandlers: () => undefined,
        bootRenderer: async () => undefined,
        complete: async () => ({
          beginSwitch: async () => ({ allowed: true }),
          cancelSwitch: async () => undefined,
          savePosition: async () => undefined,
        }),
      }),
    });
    const first = await factory.create({ id: "first" });

    await expect(factory.create({ id: "second" })).rejects.toThrow(/already active/);

    expect(first.window.destroyed).toBe(false);
    first.dispose();
  });
});
