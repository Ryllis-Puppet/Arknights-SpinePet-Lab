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

it.each([0.75, 1, 1.25] as const)(
  "keeps the rendered Sit pose on the Relax ground line at %s userScale",
  (userScale) => {
    const relaxBounds = { y: -426.186, height: 427.745 };
    const sitBounds = { y: -288.05, height: 407.83 };
    const correction = calculateSitGroundCorrection(relaxBounds, sitBounds, userScale);
    const groundY = 496;
    const modelY = groundY - correction.relaxBottom * correction.effectiveScale;
    const correctedSitBottom =
      modelY + correction.poseOffsetY + correction.sitBottom * correction.effectiveScale;

    expect(correctedSitBottom).toBeCloseTo(groundY, 9);
  },
);

it("scales Sit correction linearly with userScale", () => {
  const normal = calculateSitGroundCorrection(
    { y: -403.926, height: 405.633 },
    { y: -266.042, height: 380.54 },
    1,
  );
  const enlarged = calculateSitGroundCorrection(
    { y: -403.926, height: 405.633 },
    { y: -266.042, height: 380.54 },
    1.25,
  );

  expect(enlarged.effectiveScale).toBe(normal.effectiveScale * 1.25);
  expect(enlarged.poseOffsetY).toBe(normal.poseOffsetY * 1.25);
});

it("rejects invalid user scale inputs", () => {
  expect(
    () => calculateSitGroundCorrection({ y: 0, height: 1 }, { y: 0, height: 1 }, -1),
  ).toThrow(/userScale must be greater than zero/);
});
