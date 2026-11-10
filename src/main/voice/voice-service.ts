import type { ModelIdentity } from "../types.js";
import { VoiceCoordinator, type VoiceEnvironment, type VoicePlaybackHost, type VoicePlaybackRequest } from "./voice-coordinator.js";
import { VoiceChatScheduler, VoiceShuffleBag } from "./voice-scheduler.js";
import { voicePolicy, type VoiceTrigger } from "./voice-policy.js";
import type { VoiceCatalog } from "./voice-source.js";
import type { VoiceAssetStore, VoicePackage } from "./voice-assets.js";
import type { VoicePreferencesPatch, VoiceSettingsStore } from "./voice-settings.js";
import { availableVoiceLocales, resolveVoiceSelection, voiceClipTexts } from "./voice-selection.js";

export interface VoiceSelection { identity: ModelIdentity; characterName: string }
export interface VoiceServiceOptions {
  settings: VoiceSettingsStore;
  host: VoicePlaybackHost;
  assets: Pick<VoiceAssetStore, "load" | "install"> & Partial<Pick<VoiceAssetStore, "interruptedLocales">>;
  catalog(selection: VoiceSelection, signal: AbortSignal): Promise<VoiceCatalog>;
}

export class VoiceService {
  readonly #coordinator: VoiceCoordinator;
  readonly #scheduler = new VoiceChatScheduler();
  readonly #bags = new Map<VoiceTrigger, VoiceShuffleBag>();
  #selection: VoiceSelection | null = null;
  #key = "";
  #revision = 0;
  #controller: AbortController | null = null;
  #catalog: VoiceCatalog | null = null;
  #pack: VoicePackage | null = null;
  #actualLocale: string | null = null;
  #variant: string | undefined;
  #pendingLocale: string | null = null;
  #interruptedLocales: string[] = [];
  #error = "";
  #reason = "";
  #listeners = new Set<() => void>();
  #environment: Partial<VoiceEnvironment> = {};
  #disposed = false;
  #warmScope = "";

  constructor(private readonly options: VoiceServiceOptions) { this.#coordinator = new VoiceCoordinator(options.host); this.#syncSettings(); }

  get playing(): VoicePlaybackRequest | null { return this.#coordinator.playing; }
  subscribe(listener: () => void): () => void { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  snapshot() {
    const ready = new Set(this.#pack?.clips.map(clip => clip.id) ?? []);
    return {
      settings: this.options.settings.snapshot(), characterId: this.#selection?.identity.characterId ?? null,
      actualLocale: this.#actualLocale, pendingLocale: this.#pendingLocale, voiceVariant: this.#variant ?? null,
      interruptedLocales: [...this.#interruptedLocales],
      locales: this.#catalog && this.#selection ? availableVoiceLocales(this.#catalog, this.#selection.identity.skinId) : [],
      status: this.#pendingLocale ? "DOWNLOADING" : this.#pack?.status ?? "NOT_INSTALLED",
      playingClipId: this.playing?.clipId ?? null, error: this.#error, reason: this.#reason, dnd: this.#environment.dnd ?? false,
      clips: this.#catalog?.clips.filter(clip => voicePolicy(clip.category, clip.condition).retain).map(clip => ({
        id: clip.id, title: clip.title, condition: clip.condition, texts: voiceClipTexts(this.#catalog!, clip.id, this.#actualLocale ?? "", this.#variant), ready: ready.has(clip.id),
      })) ?? [],
    };
  }

  async setActive(selection: VoiceSelection | null, autoDownload = true): Promise<void> {
    if (this.#disposed) return;
    const key = selection ? JSON.stringify(selection.identity) : "";
    if (key === this.#key) return;
    const previousCharacter = this.#selection?.identity.characterId;
    this.#key = key;
    const revision = ++this.#revision;
    this.#controller?.abort();
    const controller = new AbortController(); this.#controller = controller;
    this.#selection = selection ? structuredClone(selection) : null;
    this.#catalog = null; this.#pack = null; this.#actualLocale = null; this.#variant = undefined; this.#pendingLocale = null; this.#interruptedLocales = []; this.#error = ""; this.#reason = "";
    this.#coordinator.setContext("", "", []); this.#scheduler.reset(); this.#bags.clear(); this.#publish();
    if (!selection) return;
    try {
      const catalog = await this.options.catalog(selection, controller.signal);
      if (revision !== this.#revision) return;
      this.#catalog = catalog;
      const preferences = this.options.settings.snapshot();
      const preferred = preferences.characterOverrides[selection.identity.characterId] ?? preferences.defaultLocale;
      const resolved = this.#resolve(preferred), { locale, variant } = resolved;
      if (!locale) { this.#error = "该角色语音暂不支持，角色仍可正常使用"; return; }
      const [pack, interrupted] = await Promise.all([this.options.assets.load(catalog, locale, variant), this.options.assets.interruptedLocales?.(catalog.characterId, variant) ?? []]);
      if (revision !== this.#revision) return;
      this.#variant = variant; this.#reason = resolved.reason;
      this.#interruptedLocales = interrupted.filter(name => availableVoiceLocales(catalog, selection.identity.skinId).includes(name));
      this.#pack = pack;
      if (pack.clips.length) { this.#actualLocale = locale; this.#applyPack(); }
      if (previousCharacter !== selection.identity.characterId) await this.#trigger("greeting");
      if (autoDownload && revision === this.#revision && variant && pack.status !== "READY") void this.requestLocale(preferred, false);
    } catch { if (revision === this.#revision) this.#error = "该角色语音暂不可用，角色仍可正常使用"; }
    finally { if (revision === this.#revision) this.#publish(); }
  }

  async requestLocale(preferred: string, explicit = true): Promise<void> {
    if (!this.#selection || this.#disposed) return;
    const needsBinding = this.#catalog?.variants.some(set => set.label === this.#selection!.identity.skinId)
      && !this.#catalog.skinBindings.some(binding => binding.skinId === this.#selection!.identity.skinId);
    if (!this.#catalog || needsBinding) {
      const selection = this.#selection, key = JSON.stringify(selection.identity);
      this.#key = "";
      const reloading = this.setActive(selection, false);
      const retryRevision = this.#revision;
      await reloading;
      if (retryRevision !== this.#revision || !this.#catalog || this.#key !== key) return;
    }
    const resolved = this.#resolve(preferred), { locale, variant } = resolved;
    if (!locale) return;
    const selection = this.#selection, catalog = this.#catalog;
    this.#controller?.abort();
    const controller = new AbortController(); this.#controller = controller;
    const revision = ++this.#revision;
    this.#pendingLocale = locale; this.#interruptedLocales = this.#interruptedLocales.filter(name => name !== locale); this.#error = ""; this.#publish();
    let commits = Promise.resolve();
    let preferenceSaved = false;
    let commitError: unknown;
    const submit = (pack: VoicePackage) => {
      commits = commits.then(async () => {
        if (revision !== this.#revision || !pack.clips.length) return;
        if (!preferenceSaved && explicit) { await this.options.settings.setCharacterLocale(selection.identity.characterId, locale, controller.signal); preferenceSaved = true; }
        if (revision !== this.#revision) return;
        this.#pack = pack; this.#actualLocale = locale; this.#variant = variant; this.#reason = resolved.reason; this.#applyPack(); this.#publish();
      }).catch(error => { commitError = error; controller.abort(error); });
    };
    try {
      const pack = await this.options.assets.install(catalog, locale, controller.signal, submit, variant);
      submit(pack); await commits;
      if (commitError) throw commitError;
      if (revision === this.#revision && !pack.clips.length) this.#error = "语音下载未完成，原语种保持不变，请重试";
    } catch { if (revision === this.#revision) this.#error = commitError ? "设置未保存，原语种保持不变，请重试" : controller.signal.aborted ? "" : "语音下载未完成，请重试"; }
    finally { if (revision === this.#revision) { this.#pendingLocale = null; this.#publish(); } }
  }

  cancelDownload(): void { this.#revision++; this.#controller?.abort(); this.#pendingLocale = null; this.#publish(); }

  async refreshAssets(committedPack?: VoicePackage): Promise<void> {
    if (!this.#catalog || !this.#selection || this.#disposed || !this.#key || this.#pendingLocale) return;
    const revision = this.#revision;
    const preferences = this.options.settings.snapshot();
    const resolved = this.#resolve(this.#actualLocale ?? preferences.characterOverrides[this.#selection.identity.characterId] ?? preferences.defaultLocale);
    const { locale, variant } = resolved;
    if (!locale) return;
    // Only Main's verified, atomically committed reports may bypass a disk reload.
    if (committedPack && (committedPack.characterId !== this.#catalog.characterId
      || committedPack.locale !== locale || committedPack.variant !== (variant ?? null))) return;
    const pack = committedPack ? structuredClone(committedPack) : await this.options.assets.load(this.#catalog, locale, variant);
    if (revision !== this.#revision || !pack.clips.length) return;
    this.#pack = pack; this.#actualLocale = locale; this.#variant = variant; this.#reason = resolved.reason; this.#applyPack(); this.#publish();
  }

  freeze(): void {
    this.#revision++; this.#controller?.abort(); this.#key = "";
    this.#coordinator.setContext("", "", []); this.#scheduler.reset(); this.#publish();
  }

  async updatePreferences(patch: VoicePreferencesPatch): Promise<void> {
    await this.options.settings.update(patch);
    this.#syncSettings(); this.#publish();
    if (patch.defaultLocale && this.#selection && !this.options.settings.snapshot().characterOverrides[this.#selection.identity.characterId]) {
      void this.requestLocale(patch.defaultLocale, false);
    }
  }

  setEnvironment(patch: Partial<VoiceEnvironment>): void {
    if (Object.entries(patch).every(([key, value]) => this.#environment[key as keyof VoiceEnvironment] === value)) return;
    this.#environment = { ...this.#environment, ...patch };
    this.#coordinator.setEnvironment(patch); this.#publish();
  }

  async preview(clipId: string): Promise<void> {
    if (this.playing?.kind === "preview" && this.playing.clipId === clipId) this.stop();
    else { await this.#coordinator.request("preview", clipId); this.#publish(); }
  }
  async interact(): Promise<void> { await this.#trigger("interaction"); }
  stop(): void { this.#coordinator.stop(); this.#scheduler.playbackEnded(performance.now()); this.#publish(); }
  finished(receipt: VoicePlaybackRequest): void {
    if (this.#coordinator.finished(receipt)) { this.#scheduler.playbackEnded(performance.now()); this.#publish(); }
  }
  failed(receipt: VoicePlaybackRequest): void {
    if (this.#coordinator.failed(receipt)) { this.#error = "播放暂不可用，可点击试听重新启用"; this.#scheduler.reset(); this.#publish(); }
  }

  tick(now: number, idle: boolean): void {
    const e = this.#environment, settings = this.options.settings.snapshot();
    const eligible = !!this.#actualLocale && !this.playing && settings.enabled && settings.volume > 0 && settings.autoChatEnabled
      && e.visible !== false && !e.sleeping && !e.dnd && !e.locked && !e.previewPage && !e.dragging && !e.menuOpen;
    if (this.#scheduler.update(now, eligible, idle)) void this.#trigger("chat");
  }

  resetSchedule(): void { this.#scheduler.reset(); }
  async dispose(): Promise<void> { this.#disposed = true; this.#revision++; this.#controller?.abort(); await this.#coordinator.dispose(); this.#listeners.clear(); }

  async #trigger(trigger: VoiceTrigger): Promise<void> {
    const ready = new Set(this.#pack?.clips.map(clip => clip.id) ?? []);
    const clips = this.#catalog?.clips.filter(clip => ready.has(clip.id) && voicePolicy(clip.category, clip.condition).trigger === trigger) ?? [];
    let bag = this.#bags.get(trigger);
    if (!bag) { bag = new VoiceShuffleBag(); this.#bags.set(trigger, bag); }
    const clipId = bag.next(clips.map(clip => clip.id));
    if (clipId) { await this.#coordinator.request(trigger, clipId); this.#publish(); }
  }

  #resolve(preferred: string) {
    return resolveVoiceSelection(this.#catalog!, this.#selection!.identity, preferred);
  }

  #applyPack(): void {
    const references = new Map(this.#pack?.clips.map(clip => [clip.id, clip.resourceId]));
    this.#coordinator.setContext(this.#key, `${this.#selection?.identity.characterId}:${this.#actualLocale}:${this.#variant ?? "default"}`, this.#catalog?.clips
      .filter(clip => references.has(clip.id)).map(clip => ({ ...clip, resourceId: references.get(clip.id)! })) ?? []);
    this.#scheduler.reset();
    this.#warmCurrent();
  }
  #syncSettings(): void { const { enabled, volume, autoChatEnabled } = this.options.settings.snapshot(); this.#coordinator.setEnvironment({ enabled, volume, autoChatEnabled }); this.#warmCurrent(); }
  #warmCurrent(): void {
    const settings = this.options.settings.snapshot();
    if (!settings.enabled || settings.volume === 0 || !this.options.host.warm) return;
    const ready = new Map(this.#pack?.clips.map(clip => [clip.id, clip.resourceId]));
    const ids = this.#catalog?.clips.filter(clip => voicePolicy(clip.category, clip.condition).trigger === "interaction" && ready.has(clip.id)).map(clip => ready.get(clip.id)!) ?? [];
    const scope = `${this.#key}:${ids.join(",")}`;
    if (scope === this.#warmScope) return;
    this.#warmScope = scope;
    for (const id of ids) void this.options.host.warm(id).catch(() => {});
  }
  #publish(): void { for (const listener of this.#listeners) listener(); }
}

export type VoiceSnapshot = ReturnType<VoiceService["snapshot"]>;
