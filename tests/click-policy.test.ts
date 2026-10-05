import { describe, expect, it } from "vitest";
import { resolveClickPolicy } from "../src/main/click-policy.js";

describe("state-aware click policy", () => {
  const interactAvailable = { interact: true };

  it.each([
    ["IDLE", "STATIONARY", "INTERACT"],
    ["MOVE", "AUTO_MOVING", "CANCEL_AUTO_MOVE_AND_INTERACT"],
    ["INTERACT", "STATIONARY", "IGNORE"],
    ["SIT", "STATIONARY", "WAKE_TO_RELAX"],
    ["SLEEP", "STATIONARY", "WAKE_TO_RELAX"],
    ["SPECIAL", "STATIONARY", "IGNORE"],
  ] as const)(
    "resolves %s + %s to %s and records the valid body click",
    (behavior, placement, action) => {
      expect(resolveClickPolicy({
        behavior,
        placement,
        capabilities: interactAvailable,
      })).toEqual({ action, recordActivity: true });
    },
  );

  it("stops Auto Move at Relax when Interact is unavailable", () => {
    expect(resolveClickPolicy({
      behavior: "MOVE",
      placement: "AUTO_MOVING",
      capabilities: { interact: false },
    })).toEqual({
      action: "CANCEL_AUTO_MOVE_TO_RELAX",
      recordActivity: true,
    });
  });

  it("keeps Relax and records activity when Interact is unavailable", () => {
    expect(resolveClickPolicy({
      behavior: "IDLE",
      placement: "STATIONARY",
      capabilities: { interact: false },
    })).toEqual({ action: "IGNORE", recordActivity: true });
  });

  it("does not reinterpret an active drag as a click", () => {
    expect(resolveClickPolicy({
      behavior: "SLEEP",
      placement: "DRAGGING",
      capabilities: interactAvailable,
    })).toEqual({ action: "IGNORE", recordActivity: false });
  });
});
