import { describe, expect, it } from "vitest";
import {
  calculateEffectiveScale,
  DEFAULT_USER_SCALE,
  effectiveMoveSpeed,
  groundInset,
  isSupportedUserScale,
  normalWindowGeometry,
  PRODUCTION_SCALE,
  SUPPORTED_USER_SCALES,
} from "../src/main/scale-model.js";

describe("desktop scale model", () => {
  it("keeps the frozen production baseline and defaults user scale to 100%", () => {
    expect(PRODUCTION_SCALE).toBe(0.5);
    expect(DEFAULT_USER_SCALE).toBe(1);
    expect(calculateEffectiveScale(DEFAULT_USER_SCALE)).toBe(0.5);
    expect(normalWindowGeometry(DEFAULT_USER_SCALE)).toEqual({ width: 600, height: 650 });
    expect(groundInset(DEFAULT_USER_SCALE)).toBe(24);
  });

  it("maps all supported product percentages to one effective scale model", () => {
    expect(SUPPORTED_USER_SCALES).toEqual([0.75, 1, 1.25]);
    expect(SUPPORTED_USER_SCALES.map((userScale) => ({
      userScale,
      effectiveScale: calculateEffectiveScale(userScale),
      window: normalWindowGeometry(userScale),
    }))).toEqual([
      { userScale: 0.75, effectiveScale: 0.375, window: { width: 600, height: 650 } },
      { userScale: 1, effectiveScale: 0.5, window: { width: 600, height: 650 } },
      { userScale: 1.25, effectiveScale: 0.625, window: { width: 600, height: 650 } },
    ]);
  });

  it("rejects unsupported size values", () => {
    expect(isSupportedUserScale(1)).toBe(true);
    expect(isSupportedUserScale(1.1)).toBe(false);
    expect(isSupportedUserScale(1.5)).toBe(false);
    expect(isSupportedUserScale("1.1")).toBe(false);
  });

  it("keeps the maximum transparent container and screen ground fixed across sizes", () => {
    expect(normalWindowGeometry(0.75)).toEqual(normalWindowGeometry(1.25));
    expect(groundInset(0.75)).toBe(24);
    expect(groundInset(1)).toBe(24);
    expect(groundInset(1.25)).toBe(24);
  });

  it("scales desktop movement speed without changing animation timing", () => {
    expect(effectiveMoveSpeed(90, 0.75)).toBe(67.5);
    expect(effectiveMoveSpeed(90, 1)).toBe(90);
    expect(effectiveMoveSpeed(90, 1.25)).toBe(112.5);
  });
});
