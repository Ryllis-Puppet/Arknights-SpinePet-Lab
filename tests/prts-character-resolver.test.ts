import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PrtsCharacterNotFoundError,
  PrtsCharacterResolver,
} from "../src/main/prts-character-resolver.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PrtsCharacterResolver", () => {
  it.each(["圣约送葬人", "Executor the Ex Foedere"])("resolves %s to the canonical name for all skin resource paths", async query => {
    const html = `<script>RLCONF={"wgTitle":"圣约送葬人"};</script>${pageFixture("char_1032_excu2", "Executor the Ex Foedere")}`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      name: "char_1032_excu2", prefix: "https://torappu.prts.wiki/assets/char_spine/char_1032_excu2/",
      skin: Object.fromEntries(["默认", "众志归一", "蒸汽寻踪者"].map(skin => [skin, { 基建: { file: `${skin}/build`, skin } }])),
    }))));
    const resolver = new PrtsCharacterResolver({ assetsRoot: "C:/controlled/character-packages",
      loadPage: async () => ({ finalUrl: "https://prts.wiki/w/圣约送葬人", html }) });
    const result = await resolver.resolve(query);
    expect(result.name).toBe("圣约送葬人");
    expect(result.skins).toHaveLength(3);
    for (const skin of result.skins) for (const model of skin.models) {
      expect(model.characterName).toBe("圣约送葬人");
      expect(model.localPackagePath).toContain("圣约送葬人");
      expect(model.localPackagePath).not.toContain("Executor");
    }
  });
  it("resolves an exact character name through the existing page and meta pipeline", async () => {
    const loadPage = vi.fn(async (url: string) => ({
      finalUrl: url,
      html: pageFixture("char_1037_amiya3", "阿米娅(医疗)"),
    }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(metaFixture()), {
      status: 200,
      headers: { "content-type": "application/json" },
    })));
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage,
    });

    const result = await resolver.resolve("阿米娅(医疗)");

    expect(loadPage).toHaveBeenCalledWith(
      "https://prts.wiki/w/%E9%98%BF%E7%B1%B3%E5%A8%85(%E5%8C%BB%E7%96%97)",
      undefined,
    );
    expect(result).toMatchObject({
      id: "char_1037_amiya3",
      name: "阿米娅(医疗)",
      source: "PRTS Wiki",
      skins: [{
        id: "默认",
        name: "默认",
        models: [{
          id: "默认/基建",
          characterId: "char_1037_amiya3",
          skinId: "默认",
          modelType: "基建",
        }],
      }],
    });
  });

  it("classifies a PRTS missing-page fixture as not found", async () => {
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage: async (url) => ({
        finalUrl: url,
        html: '<html><body class="mediawiki"><div class="noarticletext">没有与标题相匹配的页面</div></body></html>',
      }),
    });

    await expect(resolver.resolve("不存在的干员"))
      .rejects.toBeInstanceOf(PrtsCharacterNotFoundError);
  });

  it("propagates an unreachable page without attempting meta hydration", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage: async () => { throw new Error("PRTS page unreachable"); },
    });

    await expect(resolver.resolve("银灰")).rejects.toThrow("PRTS page unreachable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an unexpected page structure", async () => {
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage: async (url) => ({
        finalUrl: url,
        html: '<html><h1 id="firstHeading">银灰</h1><p>页面结构已改变</p></html>',
      }),
    });

    await expect(resolver.resolve("银灰")).rejects.toThrow("没有 #spine-root 模型元数据");
  });

  it("rejects corrupt meta data", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ name: "char_test" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })));
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage: async (url) => ({ finalUrl: url, html: pageFixture("char_test", "测试角色") }),
    });

    await expect(resolver.resolve("测试角色")).rejects.toThrow("PRTS meta 缺少 prefix/name");
  });

  it("rejects a final redirect outside the PRTS allowlist before hydration", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage: async () => ({
        finalUrl: "https://example.com/captured",
        html: pageFixture("char_test", "测试角色"),
      }),
    });

    await expect(resolver.resolve("测试角色")).rejects.toThrow("拒绝非 PRTS 资源 URL");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes AbortSignal through page loading and meta hydration", async () => {
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage: async (_url, signal) => {
        observedSignal = signal;
        controller.abort(new DOMException("cancelled", "AbortError"));
        return { finalUrl: "https://prts.wiki/w/test", html: pageFixture("char_test", "测试角色") };
      },
    });

    await expect(resolver.resolve("测试角色", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(observedSignal).toBe(controller.signal);
  });

  it("normalizes multiple skins and models with the established descriptor pipeline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      name: "char_test",
      prefix: "https://torappu.prts.wiki/assets/char_spine/char_test/",
      skin: {
        默认: {
          基建: { file: "default/build" },
          正面: { file: "default/front" },
        },
        雪境: {
          基建: { file: "winter/build", skin: "雪境" },
          背面: { file: "winter/back", skin: "雪境" },
        },
      },
    }), { status: 200 })));
    const resolver = new PrtsCharacterResolver({
      assetsRoot: "C:/controlled/character-packages",
      loadPage: async (url) => ({ finalUrl: url, html: pageFixture("char_test", "测试角色") }),
    });

    const resolved = await resolver.resolve("测试角色");

    expect(resolved.skins.map((skin) => ({
      name: skin.name,
      models: skin.models.map((model) => model.modelType),
    }))).toEqual([
      { name: "默认", models: ["基建", "正面"] },
      { name: "雪境", models: ["基建", "背面"] },
    ]);
  });
});

function pageFixture(characterId: string, title: string): string {
  return `<html><body><h1 id="firstHeading">${title}</h1><div id="spine-root" data-id="${characterId}"></div></body></html>`;
}

function metaFixture() {
  return {
    name: "char_1037_amiya3",
    prefix: "https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/",
    skin: {
      默认: {
        基建: { file: "defaultskin/build/build_char_1037_amiya3", skin: "默认" },
      },
    },
  };
}
