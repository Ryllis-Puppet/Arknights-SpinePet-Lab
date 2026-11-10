import type { ModelIdentity } from "../types.js";
import { PRTS_ASSET_ORIGIN, validateMeta } from "../prts.js";
import { voiceClipUrl, type VoiceCatalog } from "./voice-source.js";

/** User-approved exact-name binding, confined to a verified character model table. */
export function bindVoiceSkins(catalog: VoiceCatalog, modelMetadata: unknown): VoiceCatalog {
  const meta = validateMeta(modelMetadata);
  if (meta.prefix !== `${PRTS_ASSET_ORIGIN}/assets/char_spine/${catalog.characterId}/`) throw new Error("Voice/model character mismatch");
  const skinBindings = catalog.variants.filter(set => set.label !== "默认"
    && Object.hasOwn(meta.skin, set.label) && Object.keys(meta.skin[set.label]!).length > 0
    && catalog.variants.filter(other => other.label === set.label).length === 1)
    .map(set => ({ skinId: set.label, variant: set.label }));
  return { ...catalog, skinBindings };
}

function boundVariant(catalog: VoiceCatalog, skinId: string) {
  if (skinId === "默认") return undefined;
  const bindings = catalog.skinBindings.filter(binding => binding.skinId === skinId);
  const variants = catalog.variants.filter(set => set.label === bindings[0]?.variant);
  return bindings.length === 1 && variants.length === 1 ? variants[0] : undefined;
}

export function availableVoiceLocales(catalog: VoiceCatalog, skinId: string): string[] {
  return [...new Set([...catalog.locales, ...(boundVariant(catalog, skinId)?.locales ?? [])].map(locale => locale.name))];
}

export function resolveVoiceSelection(catalog: VoiceCatalog, identity: Pick<ModelIdentity, "characterId" | "skinId">, preferred: string) {
  if (catalog.characterId !== identity.characterId) throw new Error("Voice character mismatch");
  const set = boundVariant(catalog, identity.skinId);
  const available = availableVoiceLocales(catalog, identity.skinId);
  const locale = [preferred, "日语", "英语", "韩语", ...available].find(name => available.includes(name)) ?? null;
  const variant = set?.locales.some(entry => entry.name === locale) ? set.label : undefined;
  const reasons: string[] = [];
  if (locale && locale !== preferred) reasons.push(`当前可用语音暂未提供${preferred}，使用${locale}`);
  if (variant) reasons.push(`当前使用“${variant}”配套语音`);
  else if (set) reasons.push(`当前时装暂无${locale ?? preferred}，使用角色默认语音`);
  else if (identity.skinId !== "默认" && catalog.variants.some(entry => entry.label === identity.skinId)) reasons.push("当前时装语音关联尚未确认，使用角色默认语音");
  return { locale, variant, reason: reasons.join(" · ") };
}

export function voiceClipTexts(catalog: VoiceCatalog, clipId: string, locale: string, variant?: string): Record<string, string> {
  const clip = catalog.clips.find(clip => clip.id === clipId);
  if (!clip) return {};
  if (!variant) return { ...clip.texts };
  const url = voiceClipUrl(catalog, clipId, locale, variant);
  const texts: Record<string, string> = url && url === voiceClipUrl(catalog, clipId, locale) ? { ...clip.texts } : {};
  for (const [key, value] of Object.entries(clip.texts)) {
    for (const suffix of [`(${variant})`, `（${variant}）`]) if (key.endsWith(suffix)) texts[key.slice(0, -suffix.length)] = value;
  }
  return texts;
}
