import { describe, expect, it } from "vitest";
import {
  animationForState,
  BEHAVIOR_CONFIG,
  DEBUG_BEHAVIOR_CONFIG,
  TransitionRevision,
  mapAnimations,
  selectAutomaticEvent,
  transitionPetState,
  type PetState,
} from "../src/main/fsm.js";

describe("desktop-pet state machine", () => {
  const catalog = mapAnimations(["Default", "Interact", "Move", "Relax", "Sit", "Sleep"]);

  it("maps the five required behavior states without treating Default as SPECIAL", () => {
    expect(animationForState("IDLE", catalog)).toBe("Relax");
    expect(animationForState("MOVE", catalog)).toBe("Move");
    expect(animationForState("INTERACT", catalog)).toBe("Interact");
    expect(animationForState("SIT", catalog)).toBe("Sit");
    expect(animationForState("SLEEP", catalog)).toBe("Sleep");
    expect(catalog.special).toBeUndefined();
    expect(() => animationForState("SPECIAL", catalog)).toThrow(/unavailable/);
  });

  it("exposes SPECIAL only when the selected model actually contains it", () => {
    const specialCatalog = mapAnimations(["Relax", "Move", "Interact", "Sit", "Sleep", "Special"]);
    expect(specialCatalog.special).toBe("Special");
    expect(animationForState("SPECIAL", specialCatalog)).toBe("Special");
  });

  it("uses the same behavior core when switching skin/model animation inventories", () => {
    const defaultSkin = mapAnimations(["Default", "Relax", "Move", "Interact", "Sit", "Sleep"]);
    const specialSkin = mapAnimations(["Default", "Relax", "Move", "Interact", "Sit", "Sleep", "Special"]);
    for (const selected of [defaultSkin, specialSkin]) {
      expect(animationForState("IDLE", selected)).toBe("Relax");
      expect(transitionPetState("IDLE", "CLICK")).toBe("INTERACT");
      expect(transitionPetState("INTERACT", "INTERACT_COMPLETE")).toBe("IDLE");
    }
    expect(defaultSkin.special).toBeUndefined();
    expect(specialSkin.special).toBe("Special");
  });

  it("never uses a zero-duration Default entry as an idle behavior fallback", () => {
    expect(() => mapAnimations(["Default", "Move", "Interact", "Sit", "Sleep"]))
      .toThrow(/requires idle/);
  });

  it("moves from IDLE to SIT and from SIT or IDLE to SLEEP as inactivity grows", () => {
    expect(transitionPetState("IDLE", "SIT_TIMEOUT")).toBe("SIT");
    expect(transitionPetState("SIT", "SLEEP_TIMEOUT")).toBe("SLEEP");
    expect(transitionPetState("IDLE", "SLEEP_TIMEOUT")).toBe("SLEEP");
  });

  it("runs SPECIAL only from IDLE and returns only on animation completion", () => {
    expect(transitionPetState("IDLE", "SPECIAL_TRIGGER")).toBe("SPECIAL");
    expect(transitionPetState("SPECIAL", "IDLE_TIMEOUT")).toBe("SPECIAL");
    expect(transitionPetState("SPECIAL", "SIT_TIMEOUT")).toBe("SPECIAL");
    expect(transitionPetState("SPECIAL", "SLEEP_TIMEOUT")).toBe("SPECIAL");
    expect(transitionPetState("SPECIAL", "MOVE_FINISHED")).toBe("SPECIAL");
    expect(transitionPetState("SPECIAL", "SPECIAL_COMPLETE")).toBe("IDLE");
  });

  it("lets clicks wake SIT or SLEEP through INTERACT while preserving interaction priority", () => {
    expect(transitionPetState("SIT", "CLICK")).toBe("INTERACT");
    expect(transitionPetState("SLEEP", "CLICK")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "IDLE_TIMEOUT")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "SIT_TIMEOUT")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "SLEEP_TIMEOUT")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "CLICK")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "INTERACT_COMPLETE")).toBe("IDLE");
  });

  it("keeps clicks from interrupting SPECIAL so its model track completes cleanly", () => {
    expect(transitionPetState("SPECIAL", "CLICK")).toBe("SPECIAL");
  });

  it("preserves the original IDLE, MOVE and INTERACT loop", () => {
    expect(transitionPetState("IDLE", "IDLE_TIMEOUT")).toBe("MOVE");
    expect(transitionPetState("MOVE", "MOVE_FINISHED")).toBe("IDLE");
    expect(transitionPetState("IDLE", "CLICK")).toBe("INTERACT");
    expect(transitionPetState("MOVE", "CLICK")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "INTERACT_COMPLETE")).toBe("IDLE");
  });

  it("selects inactivity states before random movement or SPECIAL", () => {
    expect(selectAutomaticEvent("IDLE", BEHAVIOR_CONFIG.sleepAfterMs, Infinity, false, () => 0)).toBe("SLEEP_TIMEOUT");
    expect(selectAutomaticEvent("IDLE", BEHAVIOR_CONFIG.sitAfterMs, Infinity, false, () => 0)).toBe("SIT_TIMEOUT");
    expect(selectAutomaticEvent("SIT", BEHAVIOR_CONFIG.sleepAfterMs, Infinity, false, () => 0)).toBe("SLEEP_TIMEOUT");
  });

  it("disables SPECIAL scheduling when the selected model lacks that capability", () => {
    const shortIdle = BEHAVIOR_CONFIG.sitAfterMs - 1;
    expect(selectAutomaticEvent("IDLE", shortIdle, Infinity, false, () => 0)).toBe("IDLE_TIMEOUT");
  });

  it("uses a cooldown and low probability when SPECIAL is available", () => {
    const shortIdle = BEHAVIOR_CONFIG.sitAfterMs - 1;
    expect(selectAutomaticEvent("IDLE", shortIdle, BEHAVIOR_CONFIG.specialCooldownMs - 1, true, () => 0)).toBe("IDLE_TIMEOUT");
    expect(selectAutomaticEvent("IDLE", shortIdle, BEHAVIOR_CONFIG.specialCooldownMs, true, () => 0)).toBe("SPECIAL_TRIGGER");
    expect(selectAutomaticEvent("IDLE", shortIdle, BEHAVIOR_CONFIG.specialCooldownMs, true, () => 1)).toBe("IDLE_TIMEOUT");
    expect(BEHAVIOR_CONFIG.specialChance).toBeGreaterThan(0);
    expect(BEHAVIOR_CONFIG.specialChance).toBeLessThan(0.15);
  });

  it("resets inactivity decisions after accepted user interaction", () => {
    expect(selectAutomaticEvent("IDLE", BEHAVIOR_CONFIG.sleepAfterMs, Infinity, false, () => 1)).toBe("SLEEP_TIMEOUT");
    expect(selectAutomaticEvent("IDLE", 0, Infinity, false, () => 1)).toBe("IDLE_TIMEOUT");
  });

  it("keeps natural and shortened acceptance timings centralized and ordered", () => {
    for (const config of [BEHAVIOR_CONFIG, DEBUG_BEHAVIOR_CONFIG]) {
      expect(config.idleMinMs).toBeLessThanOrEqual(config.idleMaxMs);
      expect(config.moveMinMs).toBeLessThanOrEqual(config.moveMaxMs);
      expect(config.idleMaxMs).toBeLessThan(config.sitAfterMs);
      expect(config.sitAfterMs).toBeLessThan(config.sleepAfterMs);
      expect(config.specialCooldownMs).toBeLessThan(config.sitAfterMs);
    }
    expect(DEBUG_BEHAVIOR_CONFIG.sitAfterMs).toBeLessThan(BEHAVIOR_CONFIG.sitAfterMs);
    expect(DEBUG_BEHAVIOR_CONFIG.sleepAfterMs).toBeLessThan(BEHAVIOR_CONFIG.sleepAfterMs);
    expect(DEBUG_BEHAVIOR_CONFIG.specialCooldownMs).toBeLessThan(BEHAVIOR_CONFIG.specialCooldownMs);
  });
});

describe("behavior transition revision", () => {
  it("ignores an old Interact completion after a newer state starts", () => {
    const revisions = new TransitionRevision();
    let state: PetState = "INTERACT";
    const interactRevision = revisions.advance();
    state = "MOVE";
    revisions.advance();

    revisions.runIfCurrent(interactRevision, () => {
      state = transitionPetState(state, "INTERACT_COMPLETE");
    });

    expect(state).toBe("MOVE");
  });

  it("ignores a delayed Special completion promise after a newer transition", async () => {
    const revisions = new TransitionRevision();
    let state: PetState = "SPECIAL";
    const specialRevision = revisions.advance();
    let resolveSpecial!: () => void;
    const delayed = new Promise<void>((resolve) => {
      resolveSpecial = resolve;
    }).then(() => {
      revisions.runIfCurrent(specialRevision, () => {
        state = transitionPetState(state, "SPECIAL_COMPLETE");
      });
    });

    state = "MOVE";
    revisions.advance();
    resolveSpecial();
    await delayed;

    expect(state).toBe("MOVE");
  });

  it("invalidates an old animation callback when drag recovery transitions state", () => {
    const revisions = new TransitionRevision();
    let state: PetState = "INTERACT";
    const animationRevision = revisions.advance();
    state = "IDLE";
    revisions.advance();

    const applied = revisions.runIfCurrent(animationRevision, () => {
      state = transitionPetState(state, "INTERACT_COMPLETE");
    });

    expect(applied).toBe(false);
    expect(state).toBe("IDLE");
  });

  it("allows the current completion to preserve normal behavior", () => {
    const revisions = new TransitionRevision();
    let state: PetState = "INTERACT";
    const animationRevision = revisions.advance();

    const applied = revisions.runIfCurrent(animationRevision, () => {
      state = transitionPetState(state, "INTERACT_COMPLETE");
    });

    expect(applied).toBe(true);
    expect(state).toBe("IDLE");
  });
});

