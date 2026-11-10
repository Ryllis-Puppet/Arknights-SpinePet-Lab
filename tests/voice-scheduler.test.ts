import { describe, expect, it } from "vitest";
import { VoiceChatScheduler, VoiceShuffleBag } from "../src/main/voice/voice-scheduler.js";

describe("operation-first voice chat scheduling", () => {
  it("keeps the countdown across autonomous actions and waits for a safe state after it becomes due", () => {
    const scheduler = new VoiceChatScheduler(() => 0);
    scheduler.update(0, true, true);
    for (let now = 4000; now < 180000; now += 4000) expect(scheduler.update(now, true, false)).toBe(false);
    expect(scheduler.update(180000, true, false)).toBe(false);
    expect(scheduler.update(184000, true, true)).toBe(true);
    expect(scheduler.update(184001, true, true)).toBe(false);
  });

  it("discards a due opportunity on real suppression instead of playing it on resume", () => {
    const scheduler = new VoiceChatScheduler(() => 0);
    scheduler.update(0, true, true);
    expect(scheduler.update(180000, true, false)).toBe(false);
    expect(scheduler.update(181000, false, false)).toBe(false);
    expect(scheduler.update(190000, true, true)).toBe(false);
    expect(scheduler.update(369999, true, true)).toBe(false);
    expect(scheduler.update(370000, true, true)).toBe(true);
  });

  it("waits 3 minutes at the lower random boundary and consumes an opportunity only once", () => {
    const scheduler = new VoiceChatScheduler(() => 0);
    scheduler.update(0, true);
    expect(scheduler.update(179_999, true)).toBe(false);
    expect(scheduler.update(180_000, true)).toBe(true);
    expect(scheduler.update(180_001, true)).toBe(false);
  });

  it("waits up to 5 minutes from the last sentence ending", () => {
    const scheduler = new VoiceChatScheduler(() => 1);
    scheduler.playbackEnded(10_000);
    expect(scheduler.update(309_999, true)).toBe(false);
    expect(scheduler.update(310_000, true)).toBe(true);
  });

  it("restarts after any voice ends and does not retain a three-per-hour limit", () => {
    const scheduler = new VoiceChatScheduler(() => 0);
    scheduler.update(0, true);
    scheduler.playbackEnded(179_000);
    expect(scheduler.update(180_000, true)).toBe(false);
    expect(scheduler.update(359_000, true)).toBe(true);
    for (let count = 0; count < 5; count++) {
      const ended = 360_000 + count * 181_000;
      scheduler.playbackEnded(ended);
      expect(scheduler.update(ended + 180_000, true)).toBe(true);
    }
  });

  it("drops blocked opportunities and waits a fresh interval after eligibility returns", () => {
    const scheduler = new VoiceChatScheduler(() => 0);
    scheduler.update(0, true);
    scheduler.update(170_000, false);
    expect(scheduler.update(900_000, false)).toBe(false);
    expect(scheduler.update(901_000, true)).toBe(false);
    expect(scheduler.update(1_081_000, true)).toBe(true);
  });

  it("resets after suspend or session changes without catch-up playback", () => {
    const scheduler = new VoiceChatScheduler(() => 0);
    scheduler.update(0, true);
    scheduler.reset();
    expect(scheduler.update(3_600_000, true)).toBe(false);
    expect(scheduler.update(3_780_000, true)).toBe(true);
  });

  it("re-arms when a supplied clock moves backwards", () => {
    const scheduler = new VoiceChatScheduler(() => 0);
    scheduler.update(50_000, true);
    expect(scheduler.update(0, true)).toBe(false);
    expect(scheduler.update(180_000, true)).toBe(true);
  });
});

describe("voice variety", () => {
  it("handles no candidates and one candidate without retry loops", () => {
    const bag = new VoiceShuffleBag(() => 0);
    expect(bag.next([])).toBeNull();
    expect(bag.next(["one"])).toBe("one");
    expect(bag.next(["one"])).toBe("one");
  });

  it("does not repeat consecutively with two candidates", () => {
    const bag = new VoiceShuffleBag(() => 0);
    const selected = Array.from({ length: 20 }, () => bag.next(["a", "b"]));
    expect(new Set(selected).size).toBe(2);
    for (let i = 1; i < selected.length; i++) expect(selected[i]).not.toBe(selected[i - 1]);
  });

  it("avoids the last three when more than three candidates exist", () => {
    const bag = new VoiceShuffleBag(() => 0.7);
    const selected = Array.from({ length: 40 }, () => bag.next(["a", "b", "c", "d", "e"]));
    for (let i = 1; i < selected.length; i++) expect(selected.slice(Math.max(0, i - 3), i)).not.toContain(selected[i]);
    expect(new Set(selected).size).toBe(5);
  });

  it("deduplicates candidates and never returns removed or previous-character clips", () => {
    const bag = new VoiceShuffleBag(() => 0);
    bag.next(["a", "b", "c", "d"]);
    for (let i = 0; i < 8; i++) expect(["x", "y"]).toContain(bag.next(["x", "x", "y"]));
  });
});
