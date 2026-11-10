import type { ModelIdentity } from "../types.js";
import { sameModelIdentity } from "../desktop-switch.js";
import type { SessionCommandResult } from "./desktop-session-coordinator.js";
import type { ProductStateStore } from "./product-state.js";
import { isProductModel } from "./product-model-policy.js";

export interface ProductDesktopMenuControllerOptions {
  voice?(): { enabled: boolean; playing: boolean; toggle(): void; stop(): void };
  state: ProductStateStore;
  openManagement(): Promise<void>;
  activate(identity: ModelIdentity): Promise<SessionCommandResult>;
  reportError?(error: unknown): void;
}

export interface ProductDesktopMenuSkinOption {
  id: string;
  label: string;
  checked: boolean;
  select(): Promise<void>;
}

export class ProductDesktopMenuController {
  constructor(private readonly options: ProductDesktopMenuControllerOptions) {}
  voiceControls() { return this.options.voice?.(); }

  openCharacterSelection(): void {
    void this.options.openManagement().catch((error) => this.options.reportError?.(error));
  }

  skinOptions(active: ModelIdentity): ProductDesktopMenuSkinOption[] {
    const entries = this.options.state.snapshot().catalog.entries.filter((entry) => (
      entry.launchable
      && entry.validity === "VALID"
      && isProductModel(entry)
      && entry.identity?.characterId === active.characterId
    ));
    const modelsBySkin = new Map<string, number>();
    for (const entry of entries) {
      const skinId = entry.identity!.skinId;
      modelsBySkin.set(skinId, (modelsBySkin.get(skinId) ?? 0) + 1);
    }
    return entries.map((entry) => {
      const identity = { ...entry.identity! };
      return {
        id: entry.id,
        label: modelsBySkin.get(identity.skinId)! > 1
          ? `${entry.skinName} · ${identity.modelId}`
          : entry.skinName,
        checked: sameModelIdentity(identity, active),
        select: () => this.#select(identity),
      };
    });
  }

  async #select(identity: ModelIdentity): Promise<void> {
    try {
      const result = await this.options.activate({ ...identity });
      if (!result.accepted) await this.options.openManagement();
    } catch (error) {
      this.options.reportError?.(error);
      try {
        await this.options.openManagement();
      } catch (openError) {
        this.options.reportError?.(openError);
      }
    }
  }
}
