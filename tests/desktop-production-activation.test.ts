import { describe, expect, it } from "vitest";
import { activateProductionDesktopSession } from "../src/main/desktop-production-activation.js";

describe("production desktop session activation", () => {
  it("installs required Main handlers before Renderer boot can issue its first auto Move", async () => {
    const events: string[] = [];
    let autoMoveHandlerReady = false;

    const diagnostics = await activateProductionDesktopSession({
      installRequiredHandlers: () => {
        autoMoveHandlerReady = true;
        events.push("handler:ready");
      },
      bootRenderer: async () => {
        events.push("renderer:boot");
        if (!autoMoveHandlerReady) {
          throw new Error("No handler registered for 'desktop:request-auto-move'");
        }
        events.push("renderer:first-auto-move");
        return { interactionBounds: { x: 10, y: 20, width: 30, height: 40 } };
      },
    });

    expect(diagnostics.interactionBounds.width).toBe(30);
    expect(events).toEqual([
      "handler:ready",
      "renderer:boot",
      "renderer:first-auto-move",
    ]);
  });
});
