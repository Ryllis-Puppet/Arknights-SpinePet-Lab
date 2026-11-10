import { describe, expect, it, vi } from "vitest";
import { PrtsCharacterNotFoundError } from "../src/main/prts-character-resolver.js";
import { ProductSearchController } from "../src/main/product/product-search-controller.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { ResolvedCharacter } from "../src/main/types.js";

describe("ProductSearchController", () => {
  it("lists name fragments without resolving until a trusted candidate is chosen", async () => {
    const state = new ProductStateStore("legacy");
    const resolve = vi.fn(async (name: string) => ({ ...characterFixture(), name }));
    let serial = 0;
    const controller = new ProductSearchController({ state, resolver: { resolve },
      findCandidates: async () => ["阿米娅", "阿米娅(医疗)", "阿米娅(近卫)"],
      createSearchId: () => `keyword-${++serial}` });
    controller.search("query-fragment", "阿米");
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe("MATCHES"));
    expect(resolve).not.toHaveBeenCalled();
    expect(controller.trustedCharacterSelection("keyword-1")).toBeUndefined();
    const snapshot = state.snapshot(); snapshot.search.candidates![0] = "伪造";
    expect(controller.choose("bad-choice", "keyword-1", "伪造")).toEqual({ accepted: false, reason: "invalid-candidate" });
    expect(controller.choose("good-choice", "keyword-1", "阿米娅(医疗)")).toEqual({ accepted: true });
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe("SUCCEEDED"));
    expect(resolve).toHaveBeenCalledWith("阿米娅(医疗)", expect.any(AbortSignal));
    expect(state.snapshot().search.result?.characterName).toBe("阿米娅(医疗)");
  });

  it("rejects a previous keyword's candidates after a new search starts", async () => {
    const state = new ProductStateStore("legacy");
    const resolve = vi.fn(async () => characterFixture());
    let serial = 0;
    const controller = new ProductSearchController({ state, resolver: { resolve },
      findCandidates: async query => query === "阿米" ? ["阿米娅"] : ["银灰"],
      createSearchId: () => `keyword-${++serial}` });
    controller.search("old-query", "阿米");
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe("MATCHES"));
    controller.search("new-query", "银");
    expect(controller.choose("stale-choice", "keyword-1", "阿米娅")).toEqual({ accepted: false, reason: "invalid-candidate" });
    await vi.waitFor(() => expect(state.snapshot().search.candidates).toEqual(["银灰"]));
    expect(resolve).not.toHaveBeenCalled();
  });

  it("cancels keyword discovery and ignores its late names", async () => {
    const state = new ProductStateStore("legacy");
    let finish!: (names: string[]) => void;
    let signal!: AbortSignal;
    const controller = new ProductSearchController({ state, resolver: { resolve: async () => characterFixture() },
      findCandidates: async (_query, parent) => { signal = parent; return new Promise(resolve => { finish = resolve; }); } });
    controller.search("cancel-fragment", "阿米");
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    controller.cancel("cancel-fragment"); finish(["阿米娅"]);
    await Promise.resolve();
    expect(signal.aborted).toBe(true);
    expect(state.snapshot().search.phase).toBe("CANCELLED");
  });
  it("publishes only trusted base models and never selects front or back resources", async () => {
    const state = new ProductStateStore("legacy");
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
      catalog: {
        status: "READY",
        scanErrors: [],
        entries: [
          installedEntry("默认/基建", "VALID", true),
          installedEntry("默认/正面", "INVALID", false),
        ],
      },
    }));
    const resolved = characterFixture();
    const controller = new ProductSearchController({
      state,
      resolver: { resolve: vi.fn(async () => resolved) },
      createSearchId: () => "search-trusted-1",
    });

    expect(controller.search("request-1", "测试角色")).toEqual({ accepted: true });
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe("SUCCEEDED"));

    expect(state.snapshot().search).toEqual({
      phase: "SUCCEEDED",
      requestId: "request-1",
      query: "测试角色",
      searchId: "search-trusted-1",
      error: null,
      result: {
        characterId: "char_test",
        characterName: "测试角色",
        skins: [{
          skinId: "默认",
          skinName: "默认",
          availability: "AVAILABLE",
          models: [
            {
              identity: { characterId: "char_test", skinId: "默认", modelId: "默认/基建" },
              modelType: "基建",
              installation: "VALID",
              capabilitySummary: [],
            },
          ],
        }],
      },
    });
    expect(JSON.stringify(state.snapshot().search)).not.toContain("https://");
    expect(JSON.stringify(state.snapshot().search)).not.toContain("C:/controlled");
    expect(controller.trustedResult("search-trusted-1")).toBe(resolved);
    expect(controller.trustedSelection("search-trusted-1", {
      characterId: "char_test",
      skinId: "默认",
      modelId: "默认/基建",
    })).toMatchObject({
      resolved,
      model: { id: "默认/基建", modelType: "基建" },
      modelIdentity: { characterId: "char_test", skinId: "默认", modelId: "默认/基建" },
    });
    expect(controller.trustedSelection("expired", {
      characterId: "char_test",
      skinId: "默认",
      modelId: "默认/基建",
    })).toBeUndefined();
    expect(controller.trustedSelection("search-trusted-1", {
      characterId: "char_test",
      skinId: "默认",
      modelId: "默认/正面",
    })).toBeUndefined();
  });

  it("collects every unique base model across skins and marks skins without one unavailable", async () => {
    const state = new ProductStateStore("legacy");
    const resolved = characterFixture();
    const defaultBase = resolved.skins[0]!.models[0]!;
    resolved.skins = [
      {
        ...resolved.skins[0]!,
        models: [...resolved.skins[0]!.models, { ...defaultBase }],
      },
      {
        id: "主题",
        name: "主题时装",
        models: [
          modelFixture("主题", "主题/基建-a", "基建"),
          modelFixture("主题", "主题/基建-b", "基建"),
        ],
      },
      {
        id: "无基建",
        name: "无基建时装",
        models: [modelFixture("无基建", "无基建/正面", "正面")],
      },
    ];
    const controller = new ProductSearchController({
      state,
      resolver: { resolve: async () => resolved },
      createSearchId: () => "search-batch",
    });

    controller.search("request-batch", "测试角色");
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe("SUCCEEDED"));

    expect(state.snapshot().search.result?.skins).toMatchObject([
      { skinId: "默认", availability: "AVAILABLE", models: [{ identity: { modelId: "默认/基建" } }] },
      {
        skinId: "主题",
        availability: "AVAILABLE",
        models: [
          { identity: { modelId: "主题/基建-a" } },
          { identity: { modelId: "主题/基建-b" } },
        ],
      },
      { skinId: "无基建", availability: "UNAVAILABLE", models: [] },
    ]);
    expect(controller.trustedCharacterSelection("search-batch")?.models.map((entry) => (
      entry.modelIdentity.modelId
    ))).toEqual(["默认/基建", "主题/基建-a", "主题/基建-b"]);
  });

  it("cancels the active search through its AbortSignal", async () => {
    const state = new ProductStateStore("legacy");
    let observedSignal: AbortSignal | undefined;
    const resolver = {
      resolve: vi.fn(async (_name: string, signal?: AbortSignal) => {
        observedSignal = signal;
        return new Promise<ResolvedCharacter>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      }),
    };
    const controller = new ProductSearchController({ state, resolver });
    controller.search("request-cancel", "测试角色");
    await vi.waitFor(() => expect(resolver.resolve).toHaveBeenCalledOnce());

    expect(controller.cancel("request-cancel")).toEqual({ accepted: true });

    expect(observedSignal?.aborted).toBe(true);
    expect(state.snapshot().search).toMatchObject({
      phase: "CANCELLED",
      requestId: "request-cancel",
      query: "测试角色",
      result: null,
    });
  });

  it("prevents a late older result from overwriting a newer search", async () => {
    const state = new ProductStateStore("legacy");
    let resolveFirst!: (value: ResolvedCharacter) => void;
    const first = new Promise<ResolvedCharacter>((resolve) => { resolveFirst = resolve; });
    const newer = { ...characterFixture(), id: "char_new", name: "新角色" };
    const resolver = {
      resolve: vi.fn((name: string) => name === "旧角色" ? first : Promise.resolve(newer)),
    };
    let sequence = 0;
    const controller = new ProductSearchController({
      state,
      resolver,
      createSearchId: () => `search-${++sequence}`,
    });

    controller.search("request-old", "旧角色");
    controller.search("request-new", "新角色");
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe("SUCCEEDED"));
    resolveFirst(characterFixture());
    await Promise.resolve();

    expect(state.snapshot().search).toMatchObject({
      phase: "SUCCEEDED",
      requestId: "request-new",
      query: "新角色",
      searchId: "search-1",
      result: { characterId: "char_new", characterName: "新角色" },
    });
  });

  it.each([
    [new PrtsCharacterNotFoundError("不存在"), "NOT_FOUND", "NOT_FOUND", "PRTS 没有角色“不存在”"],
    [new Error("GET https://torappu.prts.wiki/private/meta.json: HTTP 503"), "FAILED", "FAILED", "PRTS 页面或模型目录暂时不可达。"],
  ] as const)("publishes controlled failure %s", async (failure, phase, code, message) => {
    const state = new ProductStateStore("legacy");
    const controller = new ProductSearchController({
      state,
      resolver: { resolve: async () => { throw failure; } },
    });

    controller.search("request-failure", "不存在");
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe(phase));

    expect(state.snapshot().search).toMatchObject({
      phase,
      requestId: "request-failure",
      searchId: null,
      result: null,
      error: { code, message },
    });
    expect(JSON.stringify(state.snapshot().search)).not.toContain("https://torappu.prts.wiki");
  });

  it("rejects duplicate requestIds and ignores completion after application exit", async () => {
    const state = new ProductStateStore("legacy");
    let resolve!: (value: ResolvedCharacter) => void;
    let observedSignal: AbortSignal | undefined;
    const pending = new Promise<ResolvedCharacter>((done) => { resolve = done; });
    const controller = new ProductSearchController({
      state,
      resolver: { resolve: (_name, signal) => {
        observedSignal = signal;
        return pending;
      } },
    });

    expect(controller.search("request-once", "测试角色")).toEqual({ accepted: true });
    expect(controller.search("request-once", "测试角色")).toEqual({
      accepted: false,
      reason: "duplicate-request",
    });
    const revisionBeforeExit = state.snapshot().revision;
    controller.dispose();
    expect(observedSignal?.aborted).toBe(true);
    resolve(characterFixture());
    await Promise.resolve();

    expect(state.snapshot().revision).toBe(revisionBeforeExit);
    expect(controller.trustedResult("anything")).toBeUndefined();
    expect(controller.search("request-after-exit", "测试角色")).toEqual({
      accepted: false,
      reason: "exiting",
    });
  });

  it("does not modify the running DesktopSession while searching", async () => {
    const state = new ProductStateStore("legacy");
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: {
        phase: "ACTIVE",
        active: {
          identity: { characterId: "char_running", skinId: "默认", modelId: "默认/基建" },
          characterName: "运行中的角色",
          skinName: "默认",
          modelType: "基建",
        },
        target: null,
        error: null,
      },
    }));
    const before = state.snapshot().session;
    const controller = new ProductSearchController({
      state,
      resolver: { resolve: async () => characterFixture() },
      createSearchId: () => "search-no-side-effect",
    });

    controller.search("request-with-running-pet", "测试角色");
    await vi.waitFor(() => expect(state.snapshot().search.phase).toBe("SUCCEEDED"));

    expect(state.snapshot().session).toEqual(before);
  });
});

function installedEntry(
  modelId: string,
  validity: "VALID" | "INVALID",
  launchable: boolean,
) {
  return {
    id: `model:${modelId}`,
    identity: { characterId: "char_test", skinId: "默认", modelId },
    characterName: "测试角色",
    skinName: "默认",
    modelType: modelId.split("/")[1]!,
    validity,
    launchable,
    errors: validity === "VALID" ? [] : ["SHA-256 不符"],
  };
}

function characterFixture(): ResolvedCharacter {
  return {
    id: "char_test",
    name: "测试角色",
    source: "PRTS Wiki",
    sourcePage: "https://prts.wiki/w/test",
    spineMetaUrl: "https://torappu.prts.wiki/assets/char_spine/char_test/meta.json",
    resourcePrefix: "https://torappu.prts.wiki/assets/char_spine/char_test/",
    skins: [{
      id: "默认",
      name: "默认",
      models: ["基建", "正面", "背面"].map((modelType) => ({
        id: `默认/${modelType}`,
        characterId: "char_test",
        characterName: "测试角色",
        skinId: "默认",
        skinName: "默认",
        modelType,
        assetPath: `default/${modelType}`,
        localPackagePath: `C:/controlled/${modelType}`,
        spineVersion: null,
        animations: [],
        capabilities: {
          relax: { status: "unknown", animation: null },
          move: { status: "unknown", animation: null },
          interact: { status: "unknown", animation: null },
          sit: { status: "unknown", animation: null },
          sleep: { status: "unknown", animation: null },
          special: { status: "unknown", animation: null },
        },
      })),
    }],
  };
}

function modelFixture(skinId: string, id: string, modelType: string) {
  const template = characterFixture().skins[0]!.models[0]!;
  return {
    ...template,
    id,
    skinId,
    skinName: skinId,
    modelType,
    assetPath: `${skinId}/${modelType}`,
    localPackagePath: `C:/controlled/${skinId}/${modelType}`,
  };
}
