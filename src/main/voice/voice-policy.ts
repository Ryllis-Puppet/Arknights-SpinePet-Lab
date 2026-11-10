export type VoiceTrigger = "chat" | "interaction" | "greeting";

export interface VoicePolicy {
  group: "daily" | "interaction" | "narrative" | "excluded";
  retain: boolean;
  trigger: VoiceTrigger | null;
}

const GREETINGS = new Set(["HOME_PLACE", "GACHA", "BUILDING_PLACE", "GREETING"]);
const INTERACTIONS = new Set(["BUILDING_TOUCHING", "BUILDING_FAVOR_BUBBLE"]);

/** One whitelist shared by installation, preview authorization and event selection. */
export function voicePolicy(category: string, condition: string): VoicePolicy {
  const text = condition.trim();
  if (category === "HOME_SHOW") {
    const progression = /^(?:提升至精英阶段[12]|提升信赖至(?:40|100|200)%)以查看$/.test(text);
    return {
      group: text ? "narrative" : "daily",
      retain: true,
      trigger: !text || progression ? "chat" : null,
    };
  }
  if (category === "HOME_WAIT") return { group: "daily", retain: true, trigger: text ? null : "chat" };
  if (GREETINGS.has(category)) return { group: "daily", retain: true, trigger: text ? null : "greeting" };
  if (INTERACTIONS.has(category)) return { group: "interaction", retain: true, trigger: text ? null : "interaction" };
  return { group: "excluded", retain: false, trigger: null };
}
