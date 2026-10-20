import { describe, expect, it } from "vitest";
import {
  FullscreenDndDebouncer,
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
