import { describe, expect, it } from "vitest";
import { voicePolicy } from "../src/main/voice/voice-policy.js";

describe("desktop voice category policy", () => {
  it.each(["HOME_SHOW", "HOME_WAIT"])("retains %s for chat and preview", category => {
    expect(voicePolicy(category, "")).toEqual({ group: "daily", retain: true, trigger: "chat" });
  });

  it.each(["提升至精英阶段1以查看", "提升至精英阶段2以查看", "提升信赖至40%以查看", "提升信赖至100%以查看", "提升信赖至200%以查看"])("includes progression dialogue without simulating unlocks: %s", condition => {
    expect(voicePolicy("HOME_SHOW", condition)).toEqual({ group: "narrative", retain: true, trigger: "chat" });
  });

  it("retains dialogue with unrecognized conditions for preview without automatically triggering it", () => {
    expect(voicePolicy("HOME_SHOW", "仅特殊活动期间")).toEqual({ group: "narrative", retain: true, trigger: null });
  });

  it.each(["BUILDING_TOUCHING", "BUILDING_FAVOR_BUBBLE"])("uses %s for interaction", category => {
    expect(voicePolicy(category, "")).toEqual({ group: "interaction", retain: true, trigger: "interaction" });
    expect(voicePolicy(category, "未知条件").trigger).toBeNull();
  });

  it.each(["HOME_PLACE", "GACHA", "BUILDING_PLACE", "GREETING"])("retains %s as a greeting candidate", category => {
    expect(voicePolicy(category, "")).toEqual({ group: "daily", retain: true, trigger: "greeting" });
  });

  it.each(["SQUAD", "SQUAD_FIRST", "BATTLE_START", "BATTLE_FACE_ENEMY", "BATTLE_SELECT", "BATTLE_PLACE", "BATTLE_SKILL_1", "BATTLE_SKILL_4", "FOUR_STAR", "THREE_STAR", "TWO_STAR", "LOSE", "LEVEL_UP", "EVOLVE_ONE", "EVOLVE_TWO", "LOADING_PANEL", "NEW_YEAR", "BIRTHDAY", "ANNIVERSARY", "BATTLE_NEW_TYPE", "NEW_FESTIVAL", "", "home_show", "constructor", "toString"])("excludes %s from download, preview and triggers", category => {
    expect(voicePolicy(category, "")).toEqual({ group: "excluded", retain: false, trigger: null });
  });

  it("does not turn conditional idle or greeting lines into normal dialogue", () => {
    expect(voicePolicy("HOME_WAIT", "提升信赖至40%以查看").trigger).toBeNull();
    expect(voicePolicy("GREETING", "提升至精英阶段1以查看").trigger).toBeNull();
  });
});
