import { expect, it } from "vitest";
import {
  calculateSitGroundCorrection,
  DEFAULT_USER_SCALE,
  PRODUCTION_SCALE,
} from "../src/main/pose-ground.js";

it("derives Sit correction from Relax and Sit bounds at production scale", () => {
  const correction = calculateSitGroundCorrection(
    { y: -460.751, height: 462.832 },
    { y: -350.637, height: 461.118 },
  );

  expect(correction.effectiveScale).toBe(PRODUCTION_SCALE * DEFAULT_USER_SCALE);
  expect(correction.relaxBottom).toBeCloseTo(2.081, 9);
  expect(correction.sitBottom).toBeCloseTo(110.481, 9);
  expect(correction.groundDelta).toBeCloseTo(108.4, 9);
  expect(correction.poseOffsetY).toBeCloseTo(-54.2, 9);
});

it("keeps the rendered Sit pose on the Relax ground line", () => {
  const relaxBounds = { y: -426.186, height: 427.745 };
  const sitBounds = { y: -288.05, height: 407.83 };
  const correction = calculateSitGroundCorrection(relaxBounds, sitBounds);
  const groundY = 496;
  const modelY = groundY - correction.relaxBottom * correction.effectiveScale;
  const correctedSitBottom =
    modelY + correction.poseOffsetY + correction.sitBottom * correction.effectiveScale;

  expect(correctedSitBottom).toBeCloseTo(groundY, 9);
});

it("scales Sit correction linearly with userScale", () => {
  const normal = calculateSitGroundCorrection(
    { y: -403.926, height: 405.633 },
    { y: -266.042, height: 380.54 },
    PRODUCTION_SCALE,
    1,
  );
  const enlarged = calculateSitGroundCorrection(
    { y: -403.926, height: 405.633 },
    { y: -266.042, height: 380.54 },
    PRODUCTION_SCALE,
    1.5,
  );

  expect(enlarged.effectiveScale).toBe(normal.effectiveScale * 1.5);
  expect(enlarged.poseOffsetY).toBe(normal.poseOffsetY * 1.5);
});

it("rejects invalid scale inputs", () => {
  expect(
    () => calculateSitGroundCorrection({ y: 0, height: 1 }, { y: 0, height: 1 }, 0, 1),
  ).toThrow(/productionScale must be greater than zero/);
  expect(
    () => calculateSitGroundCorrection({ y: 0, height: 1 }, { y: 0, height: 1 }, 0.5, -1),
  ).toThrow(/userScale must be greater than zero/);
});
