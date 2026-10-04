export const PRODUCTION_SCALE = 0.5;
export const DEFAULT_USER_SCALE = 1.0;

export interface PoseBounds {
  y: number;
  height: number;
}

export interface SitGroundCorrection {
  relaxBottom: number;
  sitBottom: number;
  groundDelta: number;
  effectiveScale: number;
  poseOffsetY: number;
}

function requireFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }

  return value;
}

function requirePositive(value: number, label: string): number {
  requireFinite(value, label);
  if (value <= 0) {
    throw new Error(`${label} must be greater than zero`);
  }

  return value;
}

export function boundsBottom(bounds: PoseBounds): number {
  return requireFinite(bounds.y, "bounds.y") + requireFinite(bounds.height, "bounds.height");
}

export function calculateSitGroundCorrection(
  relaxBounds: PoseBounds,
  sitBounds: PoseBounds,
  productionScale = PRODUCTION_SCALE,
  userScale = DEFAULT_USER_SCALE,
): SitGroundCorrection {
  const relaxBottom = boundsBottom(relaxBounds);
  const sitBottom = boundsBottom(sitBounds);
  const groundDelta = sitBottom - relaxBottom;
  const effectiveScale =
    requirePositive(productionScale, "productionScale") * requirePositive(userScale, "userScale");

  return {
    relaxBottom,
    sitBottom,
    groundDelta,
    effectiveScale,
    poseOffsetY: -groundDelta * effectiveScale,
  };
}
