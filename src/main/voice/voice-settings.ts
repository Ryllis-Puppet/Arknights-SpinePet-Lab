import { commitJsonAtomically, readJsonFile } from "../manifest-store.js";

export interface VoiceSettings {
  schemaVersion: 1;
  enabled: boolean;
  volume: number;
  autoChatEnabled: boolean;
  defaultLocale: string;
  characterOverrides: Record<string, string>;
}

export type VoicePreferencesPatch = Partial<Pick<VoiceSettings, "enabled" | "volume" | "autoChatEnabled" | "defaultLocale">>;

export class VoiceSettingsStore {
  #settings: VoiceSettings = defaults();
  #tail = Promise.resolve();

  constructor(private readonly path: string, private readonly commit = commitJsonAtomically) {}

  snapshot(): VoiceSettings { return structuredClone(this.#settings); }

  load(): Promise<VoiceSettings> {
    return this.#enqueue(async () => {
      const read = await readJsonFile(this.path);
      if (read.status === "corrupt") throw read.error;
      const settings = read.status === "missing" ? defaults() : parseSettings(read.value);
      this.#settings = settings;
      return this.snapshot();
    });
  }

  update(patch: VoicePreferencesPatch): Promise<void> {
    const stable = { ...patch };
    return this.#enqueue(() => this.#save(parseSettings({ ...this.#settings, ...stable })));
  }

  setCharacterLocale(characterId: string, locale: string | null, signal?: AbortSignal): Promise<void> {
    return this.#enqueue(async () => {
      signal?.throwIfAborted();
      if (!/^char_[a-z0-9_]+$/.test(characterId) || (locale !== null && !validLocale(locale))) throw new Error("Invalid voice locale preference");
      const settings = this.snapshot();
      if (locale === null) delete settings.characterOverrides[characterId];
      else settings.characterOverrides[characterId] = locale;
      await this.#save(settings, signal);
    });
  }

  async flush(): Promise<void> { await this.#tail; }

  async #save(settings: VoiceSettings, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    await this.commit(this.path, settings, signal ? { signal } : {});
    if (signal?.aborted) {
      // Rename itself is not cancellable. Restore under the same write queue before
      // allowing a newer preference transaction to run.
      await this.commit(this.path, this.#settings);
      signal.throwIfAborted();
    }
    this.#settings = settings;
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const queued = this.#tail.then(operation);
    this.#tail = queued.then(() => undefined, () => undefined);
    return queued;
  }
}

function defaults(): VoiceSettings {
  return { schemaVersion: 1, enabled: true, volume: 0.35, autoChatEnabled: true, defaultLocale: "中文-普通话", characterOverrides: {} };
}

function validLocale(locale: unknown): locale is string {
  return typeof locale === "string" && locale.trim().length > 0 && locale.length <= 80 && !/[\x00-\x1f]/.test(locale);
}

function parseSettings(value: unknown): VoiceSettings {
  if (!value || typeof value !== "object") throw new Error("Invalid voice preferences");
  const settings = value as Partial<VoiceSettings>;
  if (settings.schemaVersion !== 1 || typeof settings.enabled !== "boolean" || typeof settings.autoChatEnabled !== "boolean"
    || typeof settings.volume !== "number" || !Number.isFinite(settings.volume) || settings.volume < 0 || settings.volume > 1
    || !validLocale(settings.defaultLocale) || !settings.characterOverrides || typeof settings.characterOverrides !== "object"
    || Array.isArray(settings.characterOverrides)) throw new Error("Invalid voice preferences");
  for (const [id, locale] of Object.entries(settings.characterOverrides)) {
    if (!/^char_[a-z0-9_]+$/.test(id) || !validLocale(locale)) throw new Error("Invalid character voice preference");
  }
  return { schemaVersion: 1, enabled: settings.enabled, volume: settings.volume, autoChatEnabled: settings.autoChatEnabled,
    defaultLocale: settings.defaultLocale, characterOverrides: { ...settings.characterOverrides } };
}
