export const PRODUCTION_SCALE = 0.5;
export const DEFAULT_USER_SCALE = 1.0;
export const SUPPORTED_USER_SCALES = [0.75, 1, 1.25] as const;

export type UserScale = (typeof SUPPORTED_USER_SCALES)[number];

export const BASE_NORMAL_WINDOW_GEOMETRY = {
  width: 480,
  height: 520,
  groundInset: 24,
} as const;

export const DESKTOP_CONTAINER_GEOMETRY = {
  width: Math.round(BASE_NORMAL_WINDOW_GEOMETRY.width * 1.25),
  height: Math.round(BASE_NORMAL_WINDOW_GEOMETRY.height * 1.25),
  groundInset: BASE_NORMAL_WINDOW_GEOMETRY.groundInset,
} as const;

function requireFinitePositive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a finite number greater than zero`);
  }
  return value;
}

export function isSupportedUserScale(value: unknown): value is UserScale {
  return typeof value === "number"
    && SUPPORTED_USER_SCALES.some((candidate) => candidate === value);
}

export function requireUserScale(value: unknown): UserScale {
  if (!isSupportedUserScale(value)) {
    throw new Error(
      `Unsupported userScale ${String(value)}; expected ${SUPPORTED_USER_SCALES.join(", ")}`,
    );
  }
  return value;
}

export function calculateEffectiveScale(userScale: number): number {
  return PRODUCTION_SCALE * requireFinitePositive(userScale, "userScale");
}

export function normalWindowGeometry(_userScale = DEFAULT_USER_SCALE): {
  width: number;
  height: number;
} {
  return {
    width: DESKTOP_CONTAINER_GEOMETRY.width,
    height: DESKTOP_CONTAINER_GEOMETRY.height,
  };
}

export function groundInset(_userScale = DEFAULT_USER_SCALE): number {
  return DESKTOP_CONTAINER_GEOMETRY.groundInset;
}

export function effectiveMoveSpeed(baseMoveSpeed: number, userScale: number): number {
  return requireFinitePositive(baseMoveSpeed, "baseMoveSpeed")
    * requireFinitePositive(userScale, "userScale");
}
