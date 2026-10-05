import { describe, expect, it } from "vitest";
import {
  calculateViewportOverflow,
  contentAnchorAfterExpansion,
  expandedContentBounds,
  logicalRectangleToPhysical,
  translateBoundsWithContentMove,
} from "../src/main/desktop-window.js";

describe("Special window expansion geometry", () => {
  const normalContent = { x: 600, y: 300, width: 480, height: 520 };
  const normalAnchor = { x: 240, y: 496 };

  it("expands only the sides exceeded by the sampled Special render bounds", () => {
    const overflow = calculateViewportOverflow(
      { x: -125.2, y: -40.1, width: 790.7, height: 610.4 },
      { width: 480, height: 520 },
    );

    expect(overflow).toEqual({ left: 126, right: 186, top: 41, bottom: 51 });
    expect(expandedContentBounds(normalContent, overflow)).toEqual({
      x: 474,
      y: 259,
      width: 792,
      height: 612,
    });
  });

  it("does not expand when Special stays inside the normal viewport", () => {
    const overflow = calculateViewportOverflow(
      { x: 24, y: 12, width: 420, height: 480 },
      { width: 480, height: 520 },
    );

    expect(overflow).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    expect(expandedContentBounds(normalContent, overflow)).toEqual(normalContent);
  });

  it("keeps the character desktop anchor fixed while content grows around it", () => {
    const overflow = { left: 126, right: 186, top: 41, bottom: 51 };
    const expanded = expandedContentBounds(normalContent, overflow);
    const expandedAnchor = contentAnchorAfterExpansion(normalAnchor, overflow);

    expect({
      x: expanded.x + expandedAnchor.x,
      y: expanded.y + expandedAnchor.y,
    }).toEqual({
      x: normalContent.x + normalAnchor.x,
      y: normalContent.y + normalAnchor.y,
    });
  });

  it("moves the recorded normal bounds with a dragged Special window", () => {
    const expandedBefore = { x: 474, y: 259, width: 792, height: 612 };
    const expandedAfter = { ...expandedBefore, x: 514, y: 244 };

    expect(translateBoundsWithContentMove(
      normalContent,
      expandedBefore,
      expandedAfter,
    )).toEqual({ x: 640, y: 285, width: 480, height: 520 });
  });

  it("returns exactly to 480x520 through ten 150% DPI expansion cycles", () => {
    const overflow = { left: 126, right: 186, top: 41, bottom: 51 };
    let restored = { ...normalContent };

    for (let cycle = 0; cycle < 10; cycle++) {
      const expanded = expandedContentBounds(restored, overflow);
      expect(logicalRectangleToPhysical(expanded, 1.5)).toEqual({
        x: 711,
        y: 389,
        width: 1_188,
        height: 918,
      });
      restored = { ...normalContent };
      expect(logicalRectangleToPhysical(restored, 1.5)).toEqual({
        x: 900,
        y: 450,
        width: 720,
        height: 780,
      });
    }

    expect(restored).toEqual(normalContent);
  });
});
