export type ModelKind = "基建" | "正面" | "背面" | string;

export interface PrtsModelEntry {
  file: string;
  skin?: string;
}

export interface PrtsSpineMeta {
  prefix: string;
  name: string;
  skin: Record<string, Record<ModelKind, PrtsModelEntry>>;
}

export interface ResolvedCharacter {
  characterName: string;
  source: "PRTS Wiki";
  sourcePage: string;
  spineMetaUrl: string;
  internalId: string;
  meta: PrtsSpineMeta;
}

export interface AssetFile {
  file: string;
  sourceUrl: string;
  bytes: number;
  sha256: string;
}

export interface CharacterManifest {
  schemaVersion: 1;
  characterName: string;
  internalId: string;
  source: "PRTS Wiki";
  sourcePage: string;
  spineMetaUrl: string;
  skin: string;
  modelType: ModelKind;
  resourcePrefix: string;
  skeleton: string;
  atlas: string;
  textures: string[];
  files: AssetFile[];
  spineVersion: string | null;
  animations: string[];
  validation: {
    status: "valid" | "invalid";
    checkedAt: string;
    errors: string[];
  };
}

