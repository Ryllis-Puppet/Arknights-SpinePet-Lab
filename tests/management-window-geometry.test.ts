import { describe, expect, it } from "vitest";
import { resolveManagementGeometry } from "../src/main/product/management-window-geometry.js";

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const frame = { width: 16, height: 39 };
describe("management window DIP geometry", () => {
  it("uses 1152x648 content and 960x540 minimum with measured native frame", () => {
    const result = resolveManagementGeometry(undefined, [primary], frame);
    expect(result.content).toEqual({ width: 1152, height: 648 });
    expect(result.minimum).toEqual({ width: 976, height: 579 });
    expect(result.bounds).toEqual({ x: 376, y: 177, width: 1168, height: 687 });
  });
  it.each([null, {}, { x: NaN, y: 0, width: 500, height: 400 }, { x: 1, y: 2, width: -10, height: 0 }])("recovers malformed bounds %j", (saved) => {
    expect(resolveManagementGeometry(saved, [primary], frame).content).toEqual({ width: 1152, height: 648 });
  });
  it("restores to the most intersected display including negative coordinates", () => {
    const left = { x: -1600, y: -200, width: 1600, height: 900 };
    const result = resolveManagementGeometry({ x: -1500, y: -100, width: 1200, height: 700 }, [primary, left], frame);
    expect(result.workArea).toEqual(left);
    expect(result.bounds.x).toBe(-1500);
    expect(result.content.width * 9).toBe(result.content.height * 16);
  });
  it("clamps a removed monitor restore fully onto the nearest remaining display", () => {
    const result = resolveManagementGeometry({ x: 6000, y: 3000, width: 2200, height: 1400 }, [primary], frame);
    expect(result.bounds.x + result.bounds.width).toBeLessThanOrEqual(1920);
    expect(result.bounds.y + result.bounds.height).toBeLessThanOrEqual(1040);
    expect(result.bounds.x).toBeGreaterThanOrEqual(0);
  });
  it("fits the largest integer 16:9 pair on a high DPI small workArea without scaling twice", () => {
    const small = { x: 0, y: 0, width: 800, height: 450 };
    const result = resolveManagementGeometry(undefined, [small], frame);
    expect(result.content).toEqual({ width: 720, height: 405 });
    expect(result.minimum).toEqual({ width: 736, height: 444 });
    expect(result.bounds.height).toBeLessThanOrEqual(small.height);
  });
  it("normalizes old non-wide settings and raises undersized content to the paired minimum", () => {
    const result = resolveManagementGeometry({ x: 0, y: 0, width: 900, height: 640 }, [primary], frame);
    expect(result.content).toEqual({ width: 960, height: 540 });
  });
});
