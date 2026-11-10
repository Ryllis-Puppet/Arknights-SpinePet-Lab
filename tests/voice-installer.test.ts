import { expect, it } from "vitest";
import { installCharacterVoice } from "../src/main/voice/voice-installer.js";
import { parseVoicePage } from "../src/main/voice/voice-source.js";
import type { VoicePackage } from "../src/main/voice/voice-assets.js";

it("installs default plus unique voice sets only for successfully installed outfits", async () => {
  const c = parseVoicePage('<div id="voice-data-root" data-voice-key="char_test" data-voice-base="日语:voice/char_test,日语(主题):voice/char_test_theme,日语(失败款):voice/char_test_failed"><div class="voice-data-item" data-voice-index="2" data-place-type="HOME_SHOW" data-voice-filename="cn_002.wav"></div></div>', "char_test");
  c.skinBindings = [{ skinId: "主题", variant: "主题" }, { skinId: "失败款", variant: "失败款" }];
  const variants: Array<string | undefined> = [];
  const result = await installCharacterVoice(c, "日语", ["默认", "主题", "主题"], new AbortController().signal, {
    install: async (_catalog, locale, _signal, report, variant) => {
      variants.push(variant);
      const pack: VoicePackage = { characterId: "char_test", locale, variant: variant ?? null, total: 1, status: variant ? "PARTIAL" : "READY", clips: [{ id: "2", resourceId: "verified", bytes: 1, duration: 1, mediaUrl: "https://torappu.prts.wiki/clip" }] };
      report(pack); return pack;
    },
  }, () => {});
  expect(variants).toEqual([undefined, "主题"]);
  expect(result).toBe("PARTIAL");
});
