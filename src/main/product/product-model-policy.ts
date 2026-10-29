import type { ModelDescriptor, ModelIdentity } from "../types.js";

export const PRODUCT_MODEL_KIND = "基建";

export function isProductModel(
  model: Pick<ModelDescriptor, "modelType">,
): boolean {
  return model.modelType === PRODUCT_MODEL_KIND;
}

export function stableModelIdentity(model: ModelDescriptor): ModelIdentity {
  return {
    characterId: model.characterId,
    skinId: model.skinId,
    modelId: model.id,
  };
}

export function modelIdentityKey(identity: ModelIdentity): string {
  return JSON.stringify([identity.characterId, identity.skinId, identity.modelId]);
}
