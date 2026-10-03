import { describe, expect, it } from "vitest";
import { animationForState, mapAnimations } from "../src/main/fsm.js";

describe("animation mapping", () => {
  it("maps desktop-pet behavior names without requiring every optional animation", () => {
    const catalog = mapAnimations(["Relax", "Move", "Interact", "Sleep"]);
    expect(animationForState("MOVE", catalog)).toBe("Move");
    expect(animationForState("SIT", catalog)).toBe("Relax");
  });
});

