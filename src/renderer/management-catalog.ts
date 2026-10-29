import type { InstalledCatalogEntrySummary } from "../main/product/installed-catalog";
import type { ModelIdentity } from "../main/types";
import { isProductModel } from "../main/product/product-model-policy";

export interface InstalledCatalogRow {
  id: string;
  characterName: string;
  skinName: string;
  modelType: string;
  validityLabel: string;
  validityKind: "valid" | "invalid";
  failureReason: string;
  identity: ModelIdentity | null;
  launchable: boolean;
}

export function toInstalledCatalogRows(
  entries: readonly InstalledCatalogEntrySummary[],
): InstalledCatalogRow[] {
  return entries.filter(isProductModel).map((entry) => ({
    id: entry.id,
    characterName: entry.characterName,
    skinName: entry.skinName,
    modelType: entry.modelType,
    validityLabel: entry.validity === "VALID" ? "有效" : "校验失败",
    validityKind: entry.validity === "VALID" ? "valid" : "invalid",
    failureReason: entry.errors.length ? entry.errors.join("；") : "—",
    identity: entry.identity ? { ...entry.identity } : null,
    launchable: entry.launchable,
  }));
}
