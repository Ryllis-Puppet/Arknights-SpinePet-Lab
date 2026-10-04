export type ModelKind = "基建" | "正面" | "背面" | string;

export interface ModelIdentity {
  characterId: string;
  skinId: string;
  modelId: string;
}

export interface ModelDisplayIdentity {
  characterName: string;
  skinName: string;
  modelName: string;
}

export type BehaviorCapability =
  | "relax"
  | "move"
  | "interact"
  | "sit"
  | "sleep"
  | "special";

export interface AnimationDescriptor {
  name: string;
  duration: number;
}

export interface AnimationCapability {
  status: "unknown" | "available" | "unavailable";
  animation: string | null;
}

export type AnimationCapabilities = Record<BehaviorCapability, AnimationCapability>;

export interface ModelDescriptor {
  id: string;
  characterId: string;
  characterName: string;
  skinId: string;
  skinName: string;
  modelType: ModelKind;
  assetPath: string;
  localPackagePath: string;
  spineVersion: string | null;
  animations: AnimationDescriptor[];
  capabilities: AnimationCapabilities;
}

export interface SkinDescriptor {
  id: string;
  name: string;
  models: ModelDescriptor[];
}

export interface CharacterDescriptor {
  id: string;
  name: string;
  source: "PRTS Wiki";
  sourcePage: string;
  spineMetaUrl: string;
  resourcePrefix: string;
  skins: SkinDescriptor[];
}

export interface PrtsModelEntry {
  file: string;
  skin?: string;
}

export interface PrtsSpineMeta {
  prefix: string;
  name: string;
  skin: Record<string, Record<ModelKind, PrtsModelEntry>>;
}

export type ResolvedCharacter = CharacterDescriptor;

export interface AssetFile {
  file: string;
  sourceUrl: string;
  bytes: number;
  sha256: string;
}

export interface CharacterManifest {
  schemaVersion: 1 | 2;
  characterName: string;
  internalId: string;
  source: "PRTS Wiki";
  sourcePage: string;
  spineMetaUrl: string;
  skin: string;
  skinId?: string;
  modelId?: string;
  modelType: ModelKind;
  assetPath?: string;
  localPackagePath?: string;
  resourcePrefix: string;
  skeleton: string;
  atlas: string;
  textures: string[];
  files: AssetFile[];
  spineVersion: string | null;
  animations: AnimationDescriptor[];
  capabilities?: AnimationCapabilities;
  validation: {
    status: "valid" | "invalid";
    checkedAt: string;
    errors: string[];
  };
}

