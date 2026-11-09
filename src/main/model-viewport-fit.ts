import { PRODUCTION_SCALE, SUPPORTED_USER_SCALES } from "./scale-model.js";

export interface ModelBounds { x: number; y: number; width: number; height: number }
export interface ViewportSize { width: number; height: number }
export const RENDER_SAFE_PADDING = 1;

/** Reserved ground space may contain motion; actual pixels must remain inside the window. */
export function renderedModelInsideViewport(bounds: ModelBounds, viewport: ViewportSize): boolean {
  return [bounds.x,bounds.y,bounds.width,bounds.height,viewport.width,viewport.height].every(Number.isFinite)
    && bounds.width > 0 && bounds.height > 0
    && bounds.x >= RENDER_SAFE_PADDING && bounds.y >= RENDER_SAFE_PADDING
    && bounds.x + bounds.width <= viewport.width - RENDER_SAFE_PADDING
    && bounds.y + bounds.height <= viewport.height - RENDER_SAFE_PADDING;
}

/** A stable per-asset normalization, reserving room for every supported menu size. */
export function modelViewportFit(
  relax: ModelBounds,
  poses: readonly ModelBounds[],
  viewport: ViewportSize,
  padding: number,
): number {
  if (![relax.x, relax.y, relax.width, relax.height, viewport.width, viewport.height, padding].every(Number.isFinite)
    || relax.width <= 0 || relax.height <= 0 || padding < 0 || !poses.length
    || viewport.width <= 2 * padding + 2 || viewport.height <= 2 * padding + 2) {
    throw new Error("Invalid model viewport");
  }
  const center = relax.x + relax.width / 2;
  let radius = 0;
  let height = 0;
  for (const bounds of poses) {
    if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
      || bounds.width <= 0 || bounds.height <= 0) throw new Error("Invalid model bounds");
    // Both facing directions share the Relax center, including asymmetric weapons.
    radius = Math.max(radius, Math.abs(bounds.x - center), Math.abs(bounds.x + bounds.width - center));
    height = Math.max(height, bounds.height, relax.y + relax.height - bounds.y);
  }
  const maximumScale = PRODUCTION_SCALE * Math.max(...SUPPORTED_USER_SCALES);
  // Two extra pixels absorb floating point bounds changes without edge clipping.
  return Math.min(
    1,
    (viewport.width - 2 * padding - 2) / (2 * radius * maximumScale),
    (viewport.height - 2 * padding - 2) / (height * maximumScale),
  );
}

/** Keep a fitting pose inside the transparent safe area; oversized poses must be scaled first. */
export function containRenderedPose(
  bounds: ModelBounds,
  viewport: ViewportSize,
  padding: number,
): { x: number; y: number } {
  if (![bounds.x, bounds.y, bounds.width, bounds.height, viewport.width, viewport.height, padding].every(Number.isFinite)
    || padding < 0 || bounds.width < 0 || bounds.height < 0
    || bounds.width > viewport.width - 2 * padding + 1
    || bounds.height > viewport.height - 2 * padding + 1) throw new Error("Pose requires model fit");
  return {
    x: Math.max(padding, Math.min(bounds.x, viewport.width - padding - bounds.width)) - bounds.x,
    y: Math.max(padding, Math.min(bounds.y, viewport.height - padding - bounds.height)) - bounds.y,
  };
}
