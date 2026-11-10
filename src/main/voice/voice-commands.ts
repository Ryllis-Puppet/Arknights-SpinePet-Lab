import type { VoicePreferencesPatch } from "./voice-settings.js";

export type VoiceCommand =
  | { command: "snapshot" | "stop" | "cancel" | "download" }
  | { command: "preview"; clipId: string }
  | { command: "locale"; locale: string }
  | { command: "preferences"; patch: VoicePreferencesPatch }
  | { command: "preview-page"; active: boolean };

export function parseVoiceCommand(value: unknown): VoiceCommand {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 1 && ["snapshot", "stop", "cancel", "download"].includes(String(record.command))) return record as VoiceCommand;
  if (keys.length !== 2) throw invalid();
  if (record.command === "preview" && typeof record.clipId === "string" && /^\d{1,20}$/.test(record.clipId)) return { command: "preview", clipId: record.clipId };
  if (record.command === "locale" && validLocale(record.locale)) return { command: "locale", locale: record.locale };
  if (record.command === "preview-page" && typeof record.active === "boolean") return { command: "preview-page", active: record.active };
  if (record.command === "preferences" && record.patch && typeof record.patch === "object" && !Array.isArray(record.patch)) {
    const patch = record.patch as Record<string, unknown>;
    for (const [key, field] of Object.entries(patch)) {
      if ((key === "enabled" || key === "autoChatEnabled") && typeof field === "boolean") continue;
      if (key === "volume" && typeof field === "number" && Number.isFinite(field) && field >= 0 && field <= 1) continue;
      if (key === "defaultLocale" && validLocale(field)) continue;
      throw invalid();
    }
    return { command: "preferences", patch: patch as VoicePreferencesPatch };
  }
  throw invalid();
}

function validLocale(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0 && value.length <= 80 && !/[\x00-\x1f/\\:]/.test(value); }
function invalid(): Error { return new Error("Invalid voice command"); }
