import { describe, expect, it } from "vitest";
import { bindVoiceSkins, resolveVoiceSelection, voiceClipTexts } from "../src/main/voice/voice-selection.js";
import { parseVoicePage } from "../src/main/voice/voice-source.js";

const id = "char_003_kalts";
const catalog = () => parseVoicePage(`<div id="voice-data-root" data-voice-key="${id}" data-voice-base="日语:voice/${id},中文-普通话:voice_cn/${id},日语(残余):voice/${id}_boc__6,中文-普通话(残余):voice_cn/${id}_boc__6"><div class="voice-data-item" data-voice-index="2" data-title="交谈1" data-place-type="HOME_SHOW" data-voice-filename="cn_002.wav"><div data-kind-name="中文">默认文本</div><div data-kind-name="日文">default</div><div data-kind-name="中文(残余)">配套文本</div></div></div>`, id);
const meta = () => ({ name: "凯尔希", prefix: `https://torappu.prts.wiki/assets/char_spine/${id}/`, skin: { 残余: { 基建: { file: `${id}_boc_6/build/build_${id}_boc_6` } }, 默认: { 基建: { file: `defaultskin/build/build_${id}` } } } });

describe("verified outfit voice selection", () => {
  it("binds only an exact unique outfit in the same character's verified model table", () => {
    const linked = bindVoiceSkins(catalog(), meta());
    expect(resolveVoiceSelection(linked, { characterId: id, skinId: "残余" }, "中文-普通话")).toMatchObject({ locale: "中文-普通话", variant: "残余" });
    expect(resolveVoiceSelection(linked, { characterId: id, skinId: "默认" }, "中文-普通话").variant).toBeUndefined();
    expect(resolveVoiceSelection(linked, { characterId: id, skinId: "残余 新" }, "中文-普通话").variant).toBeUndefined();
    expect(() => resolveVoiceSelection(linked, { characterId: "char_other", skinId: "残余" }, "日语")).toThrow();
  });

  it("rejects foreign model identities and leaves unverified or ambiguous names on the default set", () => {
    expect(() => bindVoiceSkins(catalog(), { ...meta(), prefix: "https://torappu.prts.wiki/assets/char_spine/char_other/" })).toThrow();
    expect(resolveVoiceSelection(catalog(), { characterId: id, skinId: "残余" }, "日语").variant).toBeUndefined();
    const duplicate = catalog(); duplicate.variants.push(structuredClone(duplicate.variants[0]!));
    expect(resolveVoiceSelection(bindVoiceSkins(duplicate, meta()), { characterId: id, skinId: "残余" }, "日语").variant).toBeUndefined();
    const absent = { ...meta(), skin: { 默认: meta().skin.默认 } };
    expect(resolveVoiceSelection(bindVoiceSkins(catalog(), absent), { characterId: id, skinId: "残余" }, "日语").variant).toBeUndefined();
  });

  it("falls back to default audio in the same language when an outfit does not provide it", () => {
    const c = catalog(); c.variants[0]!.locales = c.variants[0]!.locales.filter(locale => locale.name === "日语");
    const result = resolveVoiceSelection(bindVoiceSkins(c, meta()), { characterId: id, skinId: "残余" }, "中文-普通话");
    expect(result).toMatchObject({ locale: "中文-普通话", variant: undefined });
    expect(result.reason).toContain("使用角色默认语音");
  });

  it("uses the outfit's text and does not mislabel base dialogue as missing outfit translations", () => {
    const c = bindVoiceSkins(catalog(), meta());
    expect(voiceClipTexts(c, "2", "中文-普通话", "残余")).toEqual({ 中文: "配套文本" });
    expect(voiceClipTexts(c, "2", "日语", "残余").日文).toBeUndefined();
    expect(voiceClipTexts(c, "2", "日语").日文).toBe("default");
  });
});
