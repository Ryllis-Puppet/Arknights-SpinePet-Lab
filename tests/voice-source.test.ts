import { describe, expect, it } from "vitest";
import { parseVoicePage, voiceClipUrl } from "../src/main/voice/voice-source.js";

// Minimal metadata contract observed on PRTS; text is synthetic, not copied dialogue.
const page = (extra = "", clips = `<div class="voice-data-item" data-title="交谈" data-voice-index="2" data-place-type="HOME&#95;SHOW" data-voice-filename="CN&#95;002.wav" data-cond=""><div data-kind-name="中文">测试 &amp; 文本</div><div data-kind-name="繁体中文">測試</div></div><div class="voice-data-item" data-title="触摸" data-voice-index="36" data-place-type="BUILDING_FAVOR_BUBBLE" data-voice-filename="CN_036.wav" data-cond=""></div>`) => `<div id="voice-data-root" data-voice-key="char_2015_dusk" data-voice-base="日语:voice/char_2015_dusk,中文-普通话:voice_cn/char_2015_dusk" ${extra}>${clips}</div>`;

describe("PRTS voice source contract", () => {
  it("uses approved exact-title-and-condition fallbacks only when the source category is missing", () => {
    const html = page("", `<div class="voice-data-item" data-voice-index="999" data-title="交谈1" data-place-type="" data-voice-filename="cn_999.wav" data-cond=""></div>
      <div class="voice-data-item" data-voice-index="10" data-title="晋升后交谈1" data-place-type="" data-voice-filename="cn_010.wav" data-cond="提升至精英阶段1以查看"></div>
      <div class="voice-data-item" data-voice-index="11" data-title="晋升后交谈1" data-place-type="" data-voice-filename="cn_011.wav" data-cond="未知条件"></div>
      <div class="voice-data-item" data-voice-index="12" data-title="战斗交谈1" data-place-type="" data-voice-filename="cn_012.wav" data-cond=""></div>
      <div class="voice-data-item" data-voice-index="13" data-title="交谈1" data-place-type="BATTLE_SKILL_1" data-voice-filename="cn_013.wav" data-cond=""></div>`);
    const catalog = parseVoicePage(html, "char_2015_dusk");
    expect(catalog.clips.map(clip => clip.category)).toEqual(["HOME_SHOW", "HOME_SHOW", "UNSUPPORTED", "UNSUPPORTED", "BATTLE_SKILL_1"]);
    expect(catalog.clips[0]?.categorySource).toBe("title-fallback");
    expect(catalog.clips[4]?.categorySource).toBe("source");
  });

  it("keeps explicit outfit variants separate from actual audio locales", () => {
    const html = page().replace("日语:voice/char_2015_dusk,", "日语:voice/char_2015_dusk,日语(新枝):voice/skin_explicit,");
    const catalog = parseVoicePage(html, "char_2015_dusk");
    expect(catalog.locales.map(locale => locale.name)).toEqual(["日语", "中文-普通话"]);
    expect(catalog.variants.map(variant => variant.label)).toEqual(["新枝"]);
    expect(voiceClipUrl(catalog, "2", "日语", "新枝")).toContain("/voice/skin_explicit/");
    expect(voiceClipUrl(catalog, "2", "日语", "unknown")).toBeNull();
  });

  it("decodes metadata and keeps text variants distinct from audio locales", () => {
    const catalog = parseVoicePage(page(), "char_2015_dusk");
    expect(catalog.locales.map(locale => locale.name)).toEqual(["日语", "中文-普通话"]);
    expect(catalog.clips.map(clip => clip.id)).toEqual(["2", "36"]);
    expect(catalog.clips[0]).toMatchObject({ category: "HOME_SHOW", texts: { 中文: "测试 & 文本", 繁体中文: "測試" } });
    expect(voiceClipUrl(catalog, "2", "中文-普通话")).toBe("https://torappu.prts.wiki/assets/audio/voice_cn/char_2015_dusk/cn_002.mp3");
    expect(voiceClipUrl(catalog, "3", "日语")).toBeNull();
    expect(voiceClipUrl(catalog, "2", "繁体中文")).toBeNull();
  });

  it("honors direct links per locale without changing the supplied encoding", () => {
    const catalog = parseVoicePage(page("", `<div class="voice-data-item" data-voice-index="34" data-title="触摸" data-place-type="BUILDING_TOUCHING" data-voice-filename="CN_034.wav" data-direct-links="中文-普通话:https://media.prts.wiki/custom.mp3?x=1&amp;y=2"></div>`), "char_2015_dusk");
    expect(voiceClipUrl(catalog, "34", "中文-普通话")).toBe("https://media.prts.wiki/custom.mp3?x=1&y=2");
  });

  it("applies ILLUST overrides only to source-defined overridable categories", () => {
    const catalog = parseVoicePage(page('data-override-voice-base="日语:1:voice/skin_explicit"'), "char_2015_dusk");
    expect(voiceClipUrl(catalog, "2", "日语")).toContain("/voice/char_2015_dusk/");
    expect(voiceClipUrl(catalog, "36", "日语")).toContain("/voice/skin_explicit/");
  });

  it("preserves source ALL-mode behavior instead of guessing that every category inherits", () => {
    const catalog = parseVoicePage(page('data-override-voice-base="日语:2:voice/skin_explicit"'), "char_2015_dusk");
    expect(voiceClipUrl(catalog, "36", "日语")).toContain("/voice/char_2015_dusk/");
  });

  it("accepts only the observed unused optional override placeholder", () => {
    expect(parseVoicePage(page('data-override-voice-base="&#123;&#123;&#123;覆盖路径&#125;&#125;&#125;"'), "char_2015_dusk").clips).toHaveLength(2);
    expect(() => parseVoicePage(page('data-override-voice-base="日语:9:voice/unknown"'), "char_2015_dusk")).toThrow();
  });

  it.each(["https://example.com/clip.mp3", "http://media.prts.wiki/clip.mp3", "https://prts.wiki.evil.test/clip.mp3", "https://user:secret@prts.wiki/clip.mp3"])("rejects unsafe direct media link %s", url => {
    expect(() => parseVoicePage(page("", `<div class="voice-data-item" data-voice-index="1" data-place-type="HOME_SHOW" data-direct-links="日语:${url}"></div>`), "char_2015_dusk")).toThrow();
  });

  it("rejects mismatched identities, multiple roots, traversal and unresolved mandatory metadata", () => {
    expect(() => parseVoicePage(page(), "char_1037_amiya3")).toThrow();
    expect(() => parseVoicePage(page() + page(), "char_2015_dusk")).toThrow();
    expect(() => parseVoicePage(page().replace("voice/char_2015_dusk", "voice/../other"), "char_2015_dusk")).toThrow();
    expect(() => parseVoicePage(page().replace("CN&#95;002.wav", "{{{filename}}}"), "char_2015_dusk")).toThrow();
  });
});
