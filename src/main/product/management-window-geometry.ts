import type { ProductWindowBounds } from "./product-settings.js";

export const MANAGEMENT_ASPECT_RATIO = 16 / 9;
type Size = { width: number; height: number };

function validBounds(value: unknown): value is ProductWindowBounds {
  if (!value || typeof value !== "object") return false;
  const bounds = value as ProductWindowBounds;
  return [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
    && bounds.width > 0 && bounds.height > 0;
}

/** All inputs/outputs are logical DIP. Saved bounds describe the outer native window. */
export function resolveManagementGeometry(
  saved: unknown,
  workAreas: readonly ProductWindowBounds[],
  frame: Size,
): { bounds: ProductWindowBounds; content: Size; minimum: Size; workArea: ProductWindowBounds } {
  const areas = workAreas.filter(validBounds);
  if (!areas.length) throw new Error("No usable display work area");
  const restored = validBounds(saved) ? saved : undefined;
  const workArea = restored ? [...areas].sort((a, b) => (
    intersection(restored, b) - intersection(restored, a)
    || distance(restored, a) - distance(restored, b)
  ))[0]! : areas[0]!;
  const frameWidth = Math.max(0, Math.round(frame.width));
  const frameHeight = Math.max(0, Math.round(frame.height));
  // Integer multiples avoid independent width/height rounding and ratio drift.
  const maximumUnit = Math.max(1, Math.floor(Math.min(
    (workArea.width - frameWidth) / 16,
    (workArea.height - frameHeight) / 9,
  )));
  const minimumUnit = Math.min(60, maximumUnit);
  const requestedUnit = restored ? Math.round((restored.width - frameWidth) / 16) : 72;
  const unit = Math.min(maximumUnit, Math.max(minimumUnit, requestedUnit));
  const content = { width: unit * 16, height: unit * 9 };
  const width = content.width + frameWidth;
  const height = content.height + frameHeight;
  const x = restored?.x ?? workArea.x + (workArea.width - width) / 2;
  const y = restored?.y ?? workArea.y + (workArea.height - height) / 2;
  return {
    bounds: {
      x: Math.round(Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width))),
      y: Math.round(Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height))),
      width,
      height,
    },
    content,
    minimum: { width: minimumUnit * 16 + frameWidth, height: minimumUnit * 9 + frameHeight },
    workArea,
  };
}

function intersection(a: ProductWindowBounds, b: ProductWindowBounds): number {
  return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

function distance(a: ProductWindowBounds, b: ProductWindowBounds): number {
  const x = a.x + a.width / 2;
  const y = a.y + a.height / 2;
  return Math.max(b.x - x, 0, x - b.x - b.width) ** 2
    + Math.max(b.y - y, 0, y - b.y - b.height) ** 2;
}
