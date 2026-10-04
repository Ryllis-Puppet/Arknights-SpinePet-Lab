import { join } from "node:path";
import type {
  AnimationDescriptor,
  CharacterDescriptor,
  ModelDescriptor,
  ModelIdentity,
  ModelKind,
  PrtsSpineMeta,
} from "./types.js";
import {
  detectAnimationCapabilities,
  unknownAnimationCapabilities,
} from "./animation-capabilities.js";

export function modelIdentityFromManifest(manifest: {
  internalId: string;
  skin: string;
  skinId?: string;
  modelType: ModelKind;
  modelId?: string;
}): ModelIdentity {
  const skinId = manifest.skinId ?? manifest.skin;
  return {
    characterId: manifest.internalId,
    skinId,
    modelId: manifest.modelId ?? `${skinId}/${manifest.modelType}`,
  };
}

export function normalizePrtsCharacter(
  characterName: string,
  sourcePage: string,
  internalId: string,
  spineMetaUrl: string,
  meta: PrtsSpineMeta,
  assetsRoot: string,
): CharacterDescriptor {
  return {
    id: internalId,
    name: characterName,
    source: "PRTS Wiki",
    sourcePage,
    spineMetaUrl,
    resourcePrefix: meta.prefix,
    skins: Object.entries(meta.skin).map(([skinName, entries]) => {
      const skinId = Object.values(entries)
        .map((entry) => entry.skin)
        .find((value): value is string => Boolean(value)) ?? skinName;
      return {
        id: skinId,
        name: skinName,
        models: Object.entries(entries).map(([modelType, entry]) => ({
          id: `${skinId}/${modelType}`,
          characterId: internalId,
          characterName,
          skinId,
          skinName,
          modelType,
          assetPath: entry.file,
          localPackagePath: join(
            assetsRoot,
            safePathSegment(characterName),
            safePathSegment(skinName),
            safePathSegment(modelType),
          ),
          spineVersion: null,
          animations: [],
          capabilities: unknownAnimationCapabilities(),
        })),
      };
    }),
  };
}

export function inspectedModelDescriptor(
  model: ModelDescriptor,
  spineVersion: string,
  animations: AnimationDescriptor[],
): ModelDescriptor {
  return {
    ...model,
    spineVersion,
    animations,
    capabilities: detectAnimationCapabilities(animations),
  };
}

export function safePathSegment(value: string): string {
  const segment = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  if (!segment || segment === "." || segment === "..") {
    throw new Error(`非法路径段: ${value}`);
  }
  return segment;
}

export function preferredModelKinds(): readonly ModelKind[] {
  return ["基建", "build", "base"];
}
