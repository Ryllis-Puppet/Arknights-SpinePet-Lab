import { describe, expect, it } from "vitest";
import {
  animationForState,
  animationLoopsForState,
  BEHAVIOR_CONFIG,
  DEBUG_BEHAVIOR_CONFIG,
  TransitionRevision,
  mapAnimations,
  selectAutomaticEvent,
  transitionPetState,
  type PetState,
} from "../src/main/fsm.js";

describe("desktop-pet state machine", () => {
  it.each<PetState>(["IDLE", "SIT"])("defers overdue sleep in %s during speech without resetting inactivity", state => {
    const decide = (speaking: boolean) => selectAutomaticEvent(state, BEHAVIOR_CONFIG.sleepAfterMs + 1000, 0, false, () => 1,
      BEHAVIOR_CONFIG, BEHAVIOR_CONFIG.sitMinimumDurationMs, true, speaking);
    expect(decide(true)).not.toBe("SLEEP_TIMEOUT");
    expect(decide(false)).toBe("SLEEP_TIMEOUT");
  });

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

  it("loops the authored Sit animation instead of waiting on a completion callback", () => {
    expect(animationLoopsForState("SIT")).toBe(true);
    expect(animationLoopsForState("INTERACT")).toBe(false);
    expect(animationLoopsForState("SPECIAL")).toBe(false);
  });

  it("exposes SPECIAL only when the selected model actually contains it", () => {
    const specialCatalog = mapAnimations(["Relax", "Move", "Interact", "Sit", "Sleep", "Special"]);
    expect(specialCatalog.special).toBe("Special");
    expect(animationForState("SPECIAL", specialCatalog)).toBe("Special");
  });

  it("keeps the safe base behaviors available when Interact is absent", () => {
    const catalogWithoutInteract = mapAnimations(["Relax", "Move", "Sit", "Sleep"]);

    expect(catalogWithoutInteract.interact).toBeUndefined();
    expect(animationForState("IDLE", catalogWithoutInteract)).toBe("Relax");
    expect(() => animationForState("INTERACT", catalogWithoutInteract)).toThrow(/unavailable/);
  });

  it("uses the same behavior core when switching skin/model animation inventories", () => {
    const defaultSkin = mapAnimations(["Default", "Relax", "Move", "Interact", "Sit", "Sleep"]);
    const specialSkin = mapAnimations(["Default", "Relax", "Move", "Interact", "Sit", "Sleep", "Special"]);
    for (const selected of [defaultSkin, specialSkin]) {
      expect(animationForState("IDLE", selected)).toBe("Relax");
      expect(transitionPetState("IDLE", "INTERACT_REQUESTED")).toBe("INTERACT");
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

  it("wakes SIT or SLEEP directly to IDLE while preserving interaction priority", () => {
    expect(transitionPetState("SIT", "RELAX_REQUESTED")).toBe("IDLE");
    expect(transitionPetState("SLEEP", "RELAX_REQUESTED")).toBe("IDLE");
    expect(transitionPetState("INTERACT", "IDLE_TIMEOUT")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "SIT_TIMEOUT")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "SLEEP_TIMEOUT")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "INTERACT_REQUESTED")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "INTERACT_COMPLETE")).toBe("IDLE");
  });

  it("keeps interaction requests from interrupting SPECIAL so its model track completes cleanly", () => {
    expect(transitionPetState("SPECIAL", "INTERACT_REQUESTED")).toBe("SPECIAL");
    expect(transitionPetState("SPECIAL", "RELAX_REQUESTED")).toBe("SPECIAL");
  });

  it("preserves the original IDLE, MOVE and INTERACT loop", () => {
    expect(transitionPetState("IDLE", "IDLE_TIMEOUT")).toBe("MOVE");
    expect(transitionPetState("MOVE", "MOVE_FINISHED")).toBe("IDLE");
    expect(transitionPetState("IDLE", "INTERACT_REQUESTED")).toBe("INTERACT");
    expect(transitionPetState("MOVE", "INTERACT_REQUESTED")).toBe("INTERACT");
    expect(transitionPetState("MOVE", "RELAX_REQUESTED")).toBe("IDLE");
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

  it("keeps production Sit for at least 10s and never selects Sleep before 30 minutes inactivity", () => {
    expect(BEHAVIOR_CONFIG.sitMinimumDurationMs).toBe(10_000);
    expect(BEHAVIOR_CONFIG.sleepAfterMs).toBe(1_800_000);
    expect(selectAutomaticEvent(
      "SIT",
      300_000,
      Infinity,
      false,
      () => 1,
      { ...BEHAVIOR_CONFIG, sleepAfterMs: 0 },
      9_999,
    )).toBeNull();
    expect(selectAutomaticEvent(
      "SIT",
      1_799_999,
      Infinity,
      false,
      () => 1,
      BEHAVIOR_CONFIG,
      1_800_000,
    )).toBe("SIT_DWELL_TIMEOUT");
    expect(selectAutomaticEvent(
      "SIT",
      1_800_000,
      Infinity,
      false,
      () => 1,
      BEHAVIOR_CONFIG,
      300_000,
    )).toBe("SLEEP_TIMEOUT");
  });

  it("leaves longer production pauses between walks without slowing the walking animation", () => {
    expect(BEHAVIOR_CONFIG.idleMinMs).toBe(20_000);
    expect(BEHAVIOR_CONFIG.idleMaxMs).toBe(30_000);
    expect(BEHAVIOR_CONFIG.moveMinMs).toBe(2_200);
    expect(BEHAVIOR_CONFIG.moveMaxMs).toBe(4_000);
    expect(BEHAVIOR_CONFIG.moveSpeedPixelsPerSecond).toBe(90);
    for (const state of ["IDLE", "SIT"] as const) {
      expect(selectAutomaticEvent(state, 300_000, 0, false, () => 1)).not.toBe("SLEEP_TIMEOUT");
    }
  });

  it("lets legacy leave Sit after its minimum instead of holding until Sleep", () => {
    const event = selectAutomaticEvent(
      "SIT",
      BEHAVIOR_CONFIG.sitAfterMs + BEHAVIOR_CONFIG.sitMinimumDurationMs,
      Infinity,
      false,
      () => 1,
      BEHAVIOR_CONFIG,
      BEHAVIOR_CONFIG.sitMinimumDurationMs,
    );
    expect(event).toBe("SIT_DWELL_TIMEOUT");
    expect(transitionPetState("SIT", event!)).toBe("IDLE");
  });

  it("does not immediately recreate Sit during the same inactivity period", () => {
    expect(selectAutomaticEvent(
      "IDLE",
      BEHAVIOR_CONFIG.sitAfterMs + BEHAVIOR_CONFIG.sitMinimumDurationMs,
      Infinity,
      false,
      () => 1,
      BEHAVIOR_CONFIG,
      Infinity,
      true,
    )).toBe("IDLE_TIMEOUT");
    expect(selectAutomaticEvent(
      "IDLE",
      BEHAVIOR_CONFIG.sleepAfterMs,
      Infinity,
      false,
      () => 1,
      BEHAVIOR_CONFIG,
      Infinity,
      true,
    )).toBe("SLEEP_TIMEOUT");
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

