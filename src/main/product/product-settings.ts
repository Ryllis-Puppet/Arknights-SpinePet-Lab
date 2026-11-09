import { commitJsonAtomically, readJsonFile } from "../manifest-store.js";
import type { AtomicCommitOptions } from "../manifest-store.js";
import type { ModelIdentity } from "../types.js";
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
  lastActiveModel?: ModelIdentity;
}

export type ProductSettingsLoadResult =
  | { status: "missing"; settings: ProductSettingsV1 }
  | { status: "valid"; settings: ProductSettingsV1 }
  | { status: "corrupt"; settings: ProductSettingsV1; error: Error };

export interface ProductSettingsStoreOptions {
  commit?(path: string, value: unknown, options?: AtomicCommitOptions): Promise<void>;
}

export class ProductSettingsStore {
  #writeTail = Promise.resolve();
  #cached: ProductSettingsV1 | undefined;

  constructor(
    private readonly paths: ProductPaths,
    private readonly options: ProductSettingsStoreOptions = {},
  ) {}

  load(signal?: AbortSignal): Promise<ProductSettingsLoadResult> {
    // Reads share the queue: a slow reload must not replace the cache after a newer write.
    return this.#enqueue(() => this.#read(signal));
  }

  async #read(signal?: AbortSignal): Promise<ProductSettingsLoadResult> {
    const result = await readJsonFile(this.paths.settingsFile, signal);
    if (result.status === "missing") {
      const settings = defaultSettings();
      this.#cached = settings;
      return { status: "missing", settings };
    }
    if (result.status === "corrupt") {
      return { status: "corrupt", settings: defaultSettings(), error: result.error };
    }
    try {
      const settings = parseSettings(result.value);
      this.#cached = settings;
      return { status: "valid", settings };
    } catch (error) {
      return {
        status: "corrupt",
        settings: defaultSettings(),
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }
  }

  save(settings: ProductSettingsV1, signal?: AbortSignal): Promise<void> {
    const validated = parseSettings(settings);
    return this.#enqueue(async () => {
      await this.#commit(validated, signal);
      this.#cached = validated;
    });
  }

  saveLastActiveModel(identity: ModelIdentity, signal?: AbortSignal): Promise<void> {
    const stableIdentity = parseModelIdentity(identity);
    return this.#enqueue(async () => {
      const current = this.#cached ?? (await this.#read(signal)).settings;
      const settings = parseSettings({
        ...current,
        lastActiveModel: stableIdentity,
      });
      await this.#commit(settings, signal);
      this.#cached = settings;
    });
  }

  saveManagementWindowBounds(bounds: ProductWindowBounds): Promise<void> {
    if (!isWindowBounds(bounds)) return Promise.reject(new Error("Invalid management window bounds"));
    const stableBounds = { ...bounds };
    return this.#enqueue(async () => {
      const current = this.#cached ?? (await this.#read()).settings;
      const settings = parseSettings({ ...current, managementWindowBounds: stableBounds });
      await this.#commit(settings);
      this.#cached = settings;
    });
  }

  /** Drain queued atomic writes before the desktop exit path terminates the process. */
  async flush(): Promise<void> {
    await this.#writeTail;
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const queued = this.#writeTail.then(operation);
    this.#writeTail = queued.then(() => undefined, () => undefined);
    return queued;
  }

  #commit(settings: ProductSettingsV1, signal?: AbortSignal): Promise<void> {
    return (this.options.commit ?? commitJsonAtomically)(
      this.paths.settingsFile,
      settings,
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
  if (candidate.managementWindowBounds !== undefined
    && !isWindowBounds(candidate.managementWindowBounds)) {
    throw new Error("Invalid management window bounds");
  }
  const lastActiveModel = candidate.lastActiveModel === undefined
    ? undefined
    : parseModelIdentity(candidate.lastActiveModel);
  return {
    version: 1,
    ...(candidate.managementWindowBounds
      ? { managementWindowBounds: { ...candidate.managementWindowBounds } }
      : {}),
    ...(lastActiveModel ? { lastActiveModel } : {}),
  };
}

function parseModelIdentity(value: unknown): ModelIdentity {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid last active model identity");
  }
  const identity = value as Partial<ModelIdentity>;
  if (!nonEmptyString(identity.characterId)
    || !nonEmptyString(identity.skinId)
    || !nonEmptyString(identity.modelId)) {
    throw new Error("Invalid last active model identity");
  }
  return {
    characterId: identity.characterId,
    skinId: identity.skinId,
    modelId: identity.modelId,
  };
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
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
