import type { InstalledCatalogEntrySummary } from "../main/product/installed-catalog";

export interface InstalledCatalogRow {
  id: string;
  characterName: string;
  skinName: string;
  modelType: string;
  validityLabel: string;
  validityKind: "valid" | "invalid";
  failureReason: string;
}

export function toInstalledCatalogRows(
  entries: readonly InstalledCatalogEntrySummary[],
): InstalledCatalogRow[] {
  return entries.map((entry) => ({
    id: entry.id,
    characterName: entry.characterName,
    skinName: entry.skinName,
    modelType: entry.modelType,
    validityLabel: entry.validity === "VALID" ? "有效" : "校验失败",
    validityKind: entry.validity === "VALID" ? "valid" : "invalid",
    failureReason: entry.errors.length ? entry.errors.join("；") : "—",
  }));
}
