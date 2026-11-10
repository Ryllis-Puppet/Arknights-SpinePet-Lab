import type { VoiceAssetStore, VoicePackage } from "./voice-assets.js";
import type { VoiceCatalog } from "./voice-source.js";
import { resolveVoiceSelection } from "./voice-selection.js";

/** Models commit first. Only their successful outfit identities may add optional voice sets. */
export async function installCharacterVoice(catalog: VoiceCatalog, preferred: string, installedSkins: readonly string[], signal: AbortSignal,
  assets: Pick<VoiceAssetStore, "install">, report: (pack: VoicePackage) => void): Promise<VoicePackage["status"]> {
  const visited = new Set<string>(), results: VoicePackage["status"][] = [];
  for (const skinId of ["默认", ...installedSkins]) {
    signal.throwIfAborted();
    const { locale, variant } = resolveVoiceSelection(catalog, { characterId: catalog.characterId, skinId }, preferred);
    if (!locale) continue;
    const key = JSON.stringify([locale, variant ?? null]);
    if (visited.has(key)) continue;
    visited.add(key);
    try { results.push((await assets.install(catalog, locale, signal, report, variant)).status); }
    catch (error) { signal.throwIfAborted(); results.push("FAILED"); console.warn("[voice] optional set unavailable", catalog.characterId, variant ?? "default", error); }
  }
  return results.length && results.every(status => status === "READY") ? "READY" : results.some(status => status !== "FAILED") ? "PARTIAL" : "FAILED";
}
