import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopFullscreenOwner } from "../src/main/desktop-fullscreen-owner.js";
import {
  DesktopPresenceController,
  DesktopVisibilityState,
} from "../src/main/desktop-presence.js";
import { DisturbanceState } from "../src/main/disturbance-policy.js";
import type { ForegroundWindowSample } from "../src/main/fullscreen-detector.js";

const monitorBounds = { x: 0, y: 0, width: 1920, height: 1080 };
const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

function sample(fullscreen: boolean): ForegroundWindowSample {
  return {
    windowBounds: fullscreen ? monitorBounds : workArea,
    monitorBounds,
    workArea,
    isPrimaryMonitor: true,
    isOwnWindow: false,
    visible: true,
    minimized: false,
    maximized: !fullscreen,
  };
}

class FakeFullscreenHelper extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid: number;
  killed = false;

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  kill(): boolean {
    this.killed = true;
    return true;
  }

  writeSample(fullscreen: boolean): void {
    this.stdout.write(`${JSON.stringify(sample(fullscreen))}\n`);
  }
}

function asChild(helper: FakeFullscreenHelper): ChildProcessWithoutNullStreams {
  return helper as unknown as ChildProcessWithoutNullStreams;
}

class FakePresenceWindow {
  readonly events: string[] = [];

  isDestroyed(): boolean {
    return false;
  }

  hide(): void {
    this.events.push("hide");
  }

  show(): void {
    this.events.push("show");
  }

  showInactive(): void {
    this.events.push("show-inactive");
  }

  setAlwaysOnTop(enabled: boolean): void {
    this.events.push(`always-on-top:${enabled}`);
  }

  setBackgroundThrottling(allowed: boolean): void {
    this.events.push(`background-throttling:${allowed}`);
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("desktop fullscreen detector ownership", () => {
  it("keeps the last trusted automatic state during recovery, then degrades without changing manual state", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const replacement = new FakeFullscreenHelper(202);
    const helpers = [first, replacement];
    const disturbance = new DisturbanceState();
    disturbance.setManualDnd(true);
    const visibility = new DesktopVisibilityState();
    visibility.setManualHidden(true);
    const owner = new DesktopFullscreenOwner(
      disturbance,
      visibility,
      {
        platform: "win32",
        spawnHelper: () => asChild(helpers.shift()!),
      },
    );
    owner.start();
    first.writeSample(true);
    first.writeSample(true);
    await Promise.resolve();
    expect(disturbance.snapshot()).toEqual({
      manualDnd: true,
      autoFullscreenDnd: true,
      effectiveMode: "DND",
    });
    expect(visibility.snapshot()).toEqual({
      manualHidden: true,
      fullscreenHidden: true,
      effectiveHidden: true,
    });

    first.emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(disturbance.snapshot().autoFullscreenDnd).toBe(true);
    expect(visibility.snapshot().fullscreenHidden).toBe(true);
    await vi.advanceTimersByTimeAsync(1);

    expect(owner.state).toBe("DEGRADED");
    expect(disturbance.snapshot()).toEqual({
      manualDnd: true,
      autoFullscreenDnd: false,
      effectiveMode: "DND",
    });
    expect(visibility.snapshot()).toEqual({
      manualHidden: true,
      fullscreenHidden: false,
      effectiveHidden: true,
    });
  });

  it("requires fresh stable samples before restoring automatic fullscreen control", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const replacement = new FakeFullscreenHelper(202);
    const helpers = [first, replacement];
    const disturbance = new DisturbanceState();
    const visibility = new DesktopVisibilityState();
    const owner = new DesktopFullscreenOwner(disturbance, visibility, {
      platform: "win32",
      spawnHelper: () => asChild(helpers.shift()!),
    });
    owner.start();
    first.writeSample(true);
    first.writeSample(true);
    first.emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(disturbance.snapshot().autoFullscreenDnd).toBe(false);
    expect(visibility.snapshot().fullscreenHidden).toBe(false);

    replacement.writeSample(true);
    await Promise.resolve();
    expect(owner.state).toBe("HEALTHY");
    expect(disturbance.snapshot().autoFullscreenDnd).toBe(false);
    expect(visibility.snapshot().fullscreenHidden).toBe(false);

    replacement.writeSample(true);
    await Promise.resolve();
    expect(disturbance.snapshot().autoFullscreenDnd).toBe(true);
    expect(visibility.snapshot().fullscreenHidden).toBe(true);
    replacement.writeSample(false);
    replacement.writeSample(false);
    await Promise.resolve();
    expect(disturbance.snapshot().autoFullscreenDnd).toBe(false);
    expect(visibility.snapshot().fullscreenHidden).toBe(false);
  });

  it("shows after degradation, hides again after recovery, and still honors manual hide", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const replacement = new FakeFullscreenHelper(202);
    const helpers = [first, replacement];
    const disturbance = new DisturbanceState();
    const visibility = new DesktopVisibilityState();
    const win = new FakePresenceWindow();
    const presence = new DesktopPresenceController(win, visibility);
    const owner = new DesktopFullscreenOwner(disturbance, visibility, {
      platform: "win32",
      spawnHelper: () => asChild(helpers.shift()!),
    });
    presence.present();
    owner.start();
    first.writeSample(true);
    first.writeSample(true);
    await Promise.resolve();
    expect(win.events.at(-1)).toBe("hide");

    first.emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(win.events.filter((event) => event === "show-inactive")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(win.events.filter((event) => event === "show-inactive")).toHaveLength(1);

    replacement.writeSample(true);
    replacement.writeSample(true);
    await Promise.resolve();
    expect(win.events.at(-1)).toBe("hide");
    visibility.setManualHidden(true);
    replacement.writeSample(false);
    replacement.writeSample(false);
    await Promise.resolve();

    expect(visibility.snapshot()).toEqual({
      manualHidden: true,
      fullscreenHidden: false,
      effectiveHidden: true,
    });
    expect(win.events.filter((event) => event === "show-inactive")).toHaveLength(1);
  });

  it("keeps one helper while desktop-session subscribers are replaced", async () => {
    vi.useFakeTimers();
    const helper = new FakeFullscreenHelper(101);
    const spawnHelper = vi.fn(() => asChild(helper));
    const owner = new DesktopFullscreenOwner(
      new DisturbanceState(),
      new DesktopVisibilityState(),
      { platform: "win32", spawnHelper },
    );
    const firstSessionEvents: string[] = [];
    const secondSessionEvents: string[] = [];
    owner.start();
    const detachFirst = owner.subscribe((snapshot) => {
      firstSessionEvents.push(snapshot.effectiveMode);
    });
    detachFirst();
    owner.subscribe((snapshot) => {
      secondSessionEvents.push(snapshot.effectiveMode);
    });
    helper.writeSample(true);
    helper.writeSample(true);
    await Promise.resolve();

    expect(spawnHelper).toHaveBeenCalledTimes(1);
    expect(firstSessionEvents).toEqual([]);
    expect(secondSessionEvents).toEqual(["DND"]);
  });

  it("kills the owned helper and prevents pending retries after app stop", async () => {
    vi.useFakeTimers();
    const helper = new FakeFullscreenHelper(101);
    const spawnHelper = vi.fn(() => asChild(helper));
    const owner = new DesktopFullscreenOwner(
      new DisturbanceState(),
      new DesktopVisibilityState(),
      { platform: "win32", spawnHelper },
    );
    owner.start();

    owner.stop();
    helper.emit("exit", 0, null);
    await vi.runAllTimersAsync();

    expect(helper.killed).toBe(true);
    expect(spawnHelper).toHaveBeenCalledTimes(1);
    expect(owner.state).toBe("STOPPED");
    expect(owner.helperProcessId).toBeUndefined();
  });
});
