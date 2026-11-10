import { randomUUID } from "node:crypto";
import { PrtsCharacterNotFoundError } from "../prts-character-resolver.js";
import type { ResolvedCharacter } from "../types.js";
import type { ModelIdentity } from "../types.js";
import type { TrustedDownloadSelection } from "./download-job-coordinator.js";
import {
  isProductModel,
  modelIdentityKey,
  stableModelIdentity,
} from "./product-model-policy.js";
import type {
  ProductSearchInstallation,
  ProductSearchResult,
  ProductSearchState,
  ProductState,
  ProductStateStore,
} from "./product-state.js";

export interface ProductCharacterResolver {
  resolve(name: string, signal?: AbortSignal): Promise<ResolvedCharacter>;
}

export interface TrustedCharacterSelection {
  resolved: ResolvedCharacter;
  characterId: string;
  characterName: string;
  models: TrustedDownloadSelection[];
}

export interface ProductSearchControllerOptions {
  state: ProductStateStore;
  resolver: ProductCharacterResolver;
  findCandidates?(query: string, signal: AbortSignal): Promise<string[]>;
  createSearchId?(): string;
  reportError?(error: unknown): void;
}

export type ProductSearchCommandResult =
  | { accepted: true }
  | { accepted: false; reason: "duplicate-request" | "not-searching" | "exiting" | "invalid-candidate" };

interface ActiveSearch {
  requestId: string;
  revision: number;
  controller: AbortController;
}

export class ProductSearchController {
  readonly #trustedResults = new Map<string, ResolvedCharacter>();
  readonly #requestIds = new Set<string>();
  readonly #candidateResults = new Map<string, string[]>();
  #active: ActiveSearch | undefined;
  #revision = 0;
  #disposed = false;

  constructor(private readonly options: ProductSearchControllerOptions) {}

  search(requestId: string, name: string): ProductSearchCommandResult {
    return this.#start(requestId, name, true);
  }

  choose(requestId: string, searchId: string, name: string): ProductSearchCommandResult {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    const current = this.options.state.snapshot().search;
    if (current.phase !== "MATCHES" || current.searchId !== searchId || !this.#candidateResults.get(searchId)?.includes(name)) {
      return { accepted: false, reason: "invalid-candidate" };
    }
    return this.#start(requestId, name, false);
  }

  #start(requestId: string, name: string, discover: boolean): ProductSearchCommandResult {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    if (this.#requestIds.has(requestId)) return { accepted: false, reason: "duplicate-request" };
    this.#requestIds.add(requestId);
    this.#candidateResults.clear();
    this.#active?.controller.abort(new DOMException("Superseded by a newer search", "AbortError"));
    const active: ActiveSearch = {
      requestId,
      revision: ++this.#revision,
      controller: new AbortController(),
    };
    this.#active = active;
    this.#publish({
      phase: "SEARCHING",
      requestId,
      query: name,
      searchId: null,
      result: null,
      error: null,
    });
    void this.#run(active, name, discover);
    return { accepted: true };
  }

  cancel(requestId: string): ProductSearchCommandResult {
    const active = this.#active;
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    if (!active || active.requestId !== requestId) {
      return { accepted: false, reason: "not-searching" };
    }
    active.controller.abort(new DOMException("Search cancelled", "AbortError"));
    this.#active = undefined;
    this.#publish({
      phase: "CANCELLED",
      requestId,
      query: this.options.state.snapshot().search.query,
      searchId: null,
      result: null,
      error: null,
    });
    return { accepted: true };
  }

  trustedResult(searchId: string): ResolvedCharacter | undefined {
    return this.#trustedResults.get(searchId);
  }

  trustedSelection(
    searchId: string,
    identity: ModelIdentity,
  ): TrustedDownloadSelection | undefined {
    return this.trustedCharacterSelection(searchId)?.models.find((selection) => (
      sameIdentity(selection.modelIdentity, identity)
    ));
  }

  trustedCharacterSelection(searchId: string): TrustedCharacterSelection | undefined {
    const resolved = this.#trustedResults.get(searchId);
    if (!resolved) return undefined;
    return {
      resolved,
      characterId: resolved.id,
      characterName: resolved.name,
      models: trustedProductModels(resolved),
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#revision += 1;
    this.#active?.controller.abort(new DOMException("Application exiting", "AbortError"));
    this.#active = undefined;
    this.#trustedResults.clear();
    this.#candidateResults.clear();
  }

  async #run(active: ActiveSearch, name: string, discover: boolean): Promise<void> {
    try {
      if (discover && this.options.findCandidates) {
        const candidates = await this.options.findCandidates(name, active.controller.signal);
        if (this.#stale(active)) return;
        if (!candidates.length) throw new PrtsCharacterNotFoundError(name);
        const searchId = (this.options.createSearchId ?? randomUUID)();
        this.#candidateResults.set(searchId, [...candidates]);
        this.#active = undefined;
        this.#publish({ phase: "MATCHES", requestId: active.requestId, query: name, searchId, result: null,
          candidates: [...candidates], error: null });
        return;
      }
      const resolved = await this.options.resolver.resolve(name, active.controller.signal);
      if (this.#stale(active)) return;
      const searchId = (this.options.createSearchId ?? randomUUID)();
      this.#trustedResults.set(searchId, resolved);
      this.#active = undefined;
      this.#publish({
        phase: "SUCCEEDED",
        requestId: active.requestId,
        query: name,
        searchId,
        result: toPublicResult(resolved, this.options.state.snapshot().catalog.entries),
        error: null,
      });
    } catch (error) {
      if (this.#stale(active) || active.controller.signal.aborted) return;
      this.#active = undefined;
      if (error instanceof PrtsCharacterNotFoundError) {
        this.#publish({
          phase: "NOT_FOUND",
          requestId: active.requestId,
          query: name,
          searchId: null,
          result: null,
          error: { code: "NOT_FOUND", message: discover && this.options.findCandidates
            ? `未找到名称包含“${name}”的干员，请换个片段重试。` : error.message },
        });
        return;
      }
      this.options.reportError?.(error);
      this.#publish({
        phase: "FAILED",
        requestId: active.requestId,
        query: name,
        searchId: null,
        result: null,
        error: { code: "FAILED", message: publicErrorMessage(error) },
      });
    }
  }

  #stale(active: ActiveSearch): boolean {
    return this.#disposed
      || active.revision !== this.#revision
      || this.#active !== active;
  }

  #publish(search: ProductSearchState): void {
    this.options.state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
      search,
    }));
  }
}

function toPublicResult(
  resolved: ResolvedCharacter,
  installed: ProductState["catalog"]["entries"],
): ProductSearchResult {
  const trustedModels = trustedProductModels(resolved);
  return {
    characterId: resolved.id,
    characterName: resolved.name,
    skins: resolved.skins.map((skin) => {
      const models = trustedModels
        .filter((selection) => selection.model.skinId === skin.id)
        .map((selection) => selection.model);
      return {
        skinId: skin.id,
        skinName: skin.name,
        availability: models.length ? "AVAILABLE" as const : "UNAVAILABLE" as const,
        models: models.map((model) => {
          const identity = stableModelIdentity(model);
          const matches = installed.filter((entry) => entry.identity
            && sameIdentity(entry.identity, identity));
          const installation: ProductSearchInstallation = matches.some((entry) => (
            entry.validity === "VALID" && entry.launchable
          ))
            ? "VALID"
            : matches.length ? "INVALID" : "NOT_INSTALLED";
          return {
            identity,
            modelType: model.modelType,
            installation,
            capabilitySummary: Object.entries(model.capabilities)
              .filter(([, capability]) => capability.status === "available")
              .map(([capability]) => capability),
          };
        }),
      };
    }),
  };
}

function trustedProductModels(resolved: ResolvedCharacter): TrustedDownloadSelection[] {
  const seen = new Set<string>();
  const selections: TrustedDownloadSelection[] = [];
  for (const model of resolved.skins.flatMap((skin) => skin.models)) {
    if (!isProductModel(model)) continue;
    const modelIdentity = stableModelIdentity(model);
    const key = modelIdentityKey(modelIdentity);
    if (seen.has(key)) continue;
    seen.add(key);
    selections.push({ resolved, model, modelIdentity });
  }
  return selections;
}

function sameIdentity(
  left: { characterId: string; skinId: string; modelId: string },
  right: { characterId: string; skinId: string; modelId: string },
): boolean {
  return left.characterId === right.characterId
    && left.skinId === right.skinId
    && left.modelId === right.modelId;
}

function publicErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/拒绝非 PRTS 资源 URL|redirect/i.test(message)) {
    return "PRTS 返回了不可信的重定向，已安全拒绝。";
  }
  if (/spine-root|data-id|角色内部 ID/i.test(message)) {
    return "PRTS 页面结构不符合预期，无法解析角色目录。";
  }
  if (/PRTS meta|模型表|的 file 非法/i.test(message)) {
    return "PRTS 模型目录数据损坏或不完整。";
  }
  if (/\bHTTP\b|\bGET\b|unreachable|network|fetch failed|ENOTFOUND|ECONN/i.test(message)) {
    return "PRTS 页面或模型目录暂时不可达。";
  }
  return "PRTS 查询失败。";
}
