import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FullscreenDndDebouncer,
  WindowsFullscreenDetector,
  classifyForegroundWindow,
  type ForegroundWindowSample,
} from "../src/main/fullscreen-detector.js";

const monitorBounds = { x: 0, y: 0, width: 1920, height: 1080 };
const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

function sample(overrides: Partial<ForegroundWindowSample> = {}): ForegroundWindowSample {
  return {
    windowBounds: monitorBounds,
    monitorBounds,
    workArea,
    isPrimaryMonitor: true,
    isOwnWindow: false,
    visible: true,
    minimized: false,
    ...overrides,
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

  writeSample(value: ForegroundWindowSample): void {
    this.stdout.write(`${JSON.stringify(value)}\n`);
  }
}

function asChild(helper: FakeFullscreenHelper): ChildProcessWithoutNullStreams {
  return helper as unknown as ChildProcessWithoutNullStreams;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("foreground fullscreen geometry", () => {
  it("recognizes a window equal to monitor bounds", () => {
    expect(classifyForegroundWindow(sample())).toBe("FULLSCREEN");
  });

  it("accepts small invisible border differences within tolerance", () => {
    expect(classifyForegroundWindow(sample({
      windowBounds: { x: -2, y: -1, width: 1924, height: 1083 },
    }), 2)).toBe("FULLSCREEN");
  });

  it("distinguishes a maximized workArea window from fullscreen", () => {
    expect(classifyForegroundWindow(sample({ windowBounds: workArea }))).toBe("MAXIMIZED");
  });

  it("rejects an ordinary foreground window", () => {
    expect(classifyForegroundWindow(sample({
      windowBounds: { x: 100, y: 100, width: 1200, height: 800 },
    }))).toBe("WINDOWED");
  });

  it("ignores SpinePet itself and non-primary-monitor windows", () => {
    expect(classifyForegroundWindow(sample({ isOwnWindow: true }))).toBe("IGNORED");
    expect(classifyForegroundWindow(sample({ isPrimaryMonitor: false }))).toBe("IGNORED");
  });
});

describe("fullscreen DND debounce", () => {
  it("reports the first stable non-fullscreen state so startup can present without flashing", () => {
    const debounce = new FullscreenDndDebouncer(2);

    expect(debounce.update(false)).toBeNull();
    expect(debounce.update(false)).toBe(false);
    expect(debounce.update(false)).toBeNull();
  });

  it("requires two agreeing samples to enter and leave fullscreen", () => {
    const debounce = new FullscreenDndDebouncer(2);

    expect(debounce.update(true)).toBeNull();
    expect(debounce.update(false)).toBeNull();
    expect(debounce.update(true)).toBeNull();
    expect(debounce.update(true)).toBe(true);
    expect(debounce.update(false)).toBeNull();
    expect(debounce.update(true)).toBeNull();
    expect(debounce.update(false)).toBeNull();
    expect(debounce.update(false)).toBe(false);
  });
});

describe("Windows fullscreen helper recovery", () => {
  it("restarts after an unexpected runtime exit and becomes healthy only after a valid sample", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const second = new FakeFullscreenHelper(202);
    const helpers = [first, second];
    const changes: boolean[] = [];
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper: () => asChild(helpers.shift()!),
      onChange: (fullscreen) => changes.push(fullscreen),
    });

    detector.start();
    first.writeSample(sample());
    first.writeSample(sample());
    await Promise.resolve();
    expect(detector.state).toBe("HEALTHY");
    expect(changes).toEqual([true]);

    first.emit("exit", 1, null);
    expect(detector.state).toBe("RECOVERING");
    expect(detector.helperProcessId).toBeUndefined();
    await vi.advanceTimersByTimeAsync(999);
    expect(detector.helperProcessId).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(detector.helperProcessId).toBe(202);
    expect(detector.state).toBe("RECOVERING");

    second.writeSample(sample({ windowBounds: workArea, maximized: true }));
    await Promise.resolve();
    expect(detector.state).toBe("HEALTHY");
  });

  it("does not restart after a normal stop or a late exit from the stopped helper", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const spawnHelper = vi.fn(() => asChild(first));
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper,
      onChange: () => undefined,
    });
    detector.start();

    detector.stop();
    first.emit("exit", 0, null);
    await vi.runAllTimersAsync();

    expect(first.killed).toBe(true);
    expect(spawnHelper).toHaveBeenCalledTimes(1);
    expect(detector.state).toBe("STOPPED");
  });

  it("coalesces child error and exit into one recovery attempt", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const second = new FakeFullscreenHelper(202);
    const helpers = [first, second];
    const errors: string[] = [];
    const spawnHelper = vi.fn(() => asChild(helpers.shift()!));
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper,
      onChange: () => undefined,
      onError: (error) => errors.push(error.message),
    });
    detector.start();

    first.emit("error", new Error("helper failed"));
    first.emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(first.killed).toBe(true);
    expect(errors).toEqual(["helper failed"]);
    expect(spawnHelper).toHaveBeenCalledTimes(2);
    expect(detector.helperProcessId).toBe(202);
  });

  it("recovers from a synchronous spawn failure after the first backoff", async () => {
    vi.useFakeTimers();
    const helper = new FakeFullscreenHelper(202);
    const spawnHelper = vi.fn()
      .mockImplementationOnce(() => { throw new Error("spawn denied"); })
      .mockImplementationOnce(() => asChild(helper));
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper,
      onChange: () => undefined,
    });

    detector.start();
    expect(detector.state).toBe("RECOVERING");
    expect(detector.helperProcessId).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(spawnHelper).toHaveBeenCalledTimes(2);
    expect(detector.helperProcessId).toBe(202);
    expect(detector.state).toBe("RECOVERING");
  });

  it("does not become healthy from malformed helper output", async () => {
    vi.useFakeTimers();
    const helper = new FakeFullscreenHelper(101);
    const errors: Error[] = [];
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper: () => asChild(helper),
      onChange: () => undefined,
      onError: (error) => errors.push(error),
    });
    detector.start();

    helper.stdout.write("{}\n");
    await Promise.resolve();

    expect(detector.state).toBe("RECOVERING");
    expect(errors).toHaveLength(1);
    expect(helper.killed).toBe(true);
  });

  it("uses capped exponential backoff instead of a rapid failure loop", async () => {
    vi.useFakeTimers();
    const spawnHelper = vi.fn(() => { throw new Error("spawn denied"); });
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper,
      onChange: () => undefined,
    });
    detector.start();

    for (const delay of [1_000, 2_000, 4_000, 8_000, 15_000, 30_000]) {
      const attempts = spawnHelper.mock.calls.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(spawnHelper).toHaveBeenCalledTimes(attempts);
      await vi.advanceTimersByTimeAsync(1);
      expect(spawnHelper).toHaveBeenCalledTimes(attempts + 1);
    }
    const cappedAttempts = spawnHelper.mock.calls.length;
    await vi.advanceTimersByTimeAsync(29_999);
    expect(spawnHelper).toHaveBeenCalledTimes(cappedAttempts);
    await vi.advanceTimersByTimeAsync(1);
    expect(spawnHelper).toHaveBeenCalledTimes(cappedAttempts + 1);
  });

  it("resets the failure backoff only after a replacement emits a valid sample", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const silentReplacement = new FakeFullscreenHelper(202);
    const sampledReplacement = new FakeFullscreenHelper(303);
    const finalReplacement = new FakeFullscreenHelper(404);
    const helpers = [first, silentReplacement, sampledReplacement, finalReplacement];
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper: () => asChild(helpers.shift()!),
      onChange: () => undefined,
    });
    detector.start();
    first.writeSample(sample());
    first.emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(1_000);

    silentReplacement.emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(detector.helperProcessId).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(detector.helperProcessId).toBe(303);

    sampledReplacement.writeSample(sample());
    sampledReplacement.emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(999);
    expect(detector.helperProcessId).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(detector.helperProcessId).toBe(404);
  });

  it("ignores late stdout from an old child and cancels recovery timers on stop", async () => {
    vi.useFakeTimers();
    const first = new FakeFullscreenHelper(101);
    const second = new FakeFullscreenHelper(202);
    const helpers = [first, second];
    const changes: boolean[] = [];
    const spawnHelper = vi.fn(() => asChild(helpers.shift()!));
    const detector = new WindowsFullscreenDetector({
      platform: "win32",
      spawnHelper,
      onChange: (fullscreen) => changes.push(fullscreen),
    });
    detector.start();
    first.emit("exit", 1, null);
    first.writeSample(sample());
    first.writeSample(sample());

    detector.stop();
    await vi.runAllTimersAsync();

    expect(changes).toEqual([]);
    expect(spawnHelper).toHaveBeenCalledTimes(1);
    expect(detector.state).toBe("STOPPED");
  });
});
