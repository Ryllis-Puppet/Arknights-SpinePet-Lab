import { commitJsonAtomically, readJsonFile } from "../manifest-store.js";
import type { ProductPaths } from "./product-paths.js";

export interface ProductWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProductSettingsV1 {
  version: 1;
  managementWindowBounds?: ProductWindowBounds;
}

export type ProductSettingsLoadResult =
  | { status: "missing"; settings: ProductSettingsV1 }
  | { status: "valid"; settings: ProductSettingsV1 }
  | { status: "corrupt"; settings: ProductSettingsV1; error: Error };

export class ProductSettingsStore {
  constructor(private readonly paths: ProductPaths) {}

  async load(signal?: AbortSignal): Promise<ProductSettingsLoadResult> {
    const result = await readJsonFile(this.paths.settingsFile, signal);
    if (result.status === "missing") return { status: "missing", settings: defaultSettings() };
    if (result.status === "corrupt") {
      return { status: "corrupt", settings: defaultSettings(), error: result.error };
    }
    try {
      return { status: "valid", settings: parseSettings(result.value) };
    } catch (error) {
      return {
        status: "corrupt",
        settings: defaultSettings(),
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }
  }

  async save(settings: ProductSettingsV1, signal?: AbortSignal): Promise<void> {
    const validated = parseSettings(settings);
    await commitJsonAtomically(
      this.paths.settingsFile,
      validated,
      signal ? { signal } : {},
    );
  }
}

export function defaultSettings(): ProductSettingsV1 {
  return { version: 1 };
}

function parseSettings(value: unknown): ProductSettingsV1 {
  if (!value || typeof value !== "object") throw new Error("Product settings must be an object");
  const candidate = value as Partial<ProductSettingsV1>;
  if (candidate.version !== 1) throw new Error("Unsupported product settings version");
  if (candidate.managementWindowBounds === undefined) return defaultSettings();
  if (!isWindowBounds(candidate.managementWindowBounds)) {
    throw new Error("Invalid management window bounds");
  }
  return { version: 1, managementWindowBounds: { ...candidate.managementWindowBounds } };
}

function isWindowBounds(value: unknown): value is ProductWindowBounds {
  if (!value || typeof value !== "object") return false;
  const bounds = value as Partial<ProductWindowBounds>;
  return Number.isFinite(bounds.x)
    && Number.isFinite(bounds.y)
    && Number.isFinite(bounds.width)
    && Number.isFinite(bounds.height)
    && (bounds.width ?? 0) > 0
    && (bounds.height ?? 0) > 0;
}
