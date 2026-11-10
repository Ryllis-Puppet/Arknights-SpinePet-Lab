import {
  downloadResolvedModel,
  type DownloadCharacterOptions,
} from "../package-manager.js";
import type { ModelIdentity } from "../types.js";
import type {
  DownloadJobInstaller,
  DownloadJobProgress,
  TrustedDownloadSelection,
} from "./download-job-coordinator.js";
import type {
  GenerationInstallHooks,
  GenerationStore,
  GenerationWriter,
  CommittedGeneration,
} from "./generation-store.js";
import type { InstalledCatalogSnapshot } from "./installed-catalog.js";
import type { ProductState, ProductStateStore } from "./product-state.js";

export type DownloadToGenerationStaging = (
  selection: TrustedDownloadSelection,
  stagingDirectory: string,
  options: DownloadCharacterOptions,
) => Promise<void>;

interface GenerationStoreInstaller {
  install(
    identity: ModelIdentity,
    populate: GenerationWriter,
    signal?: AbortSignal,
    hooks?: GenerationInstallHooks,
  ): ReturnType<GenerationStore["install"]>;
}

interface CatalogRefresher {
  scan(signal?: AbortSignal): Promise<InstalledCatalogSnapshot>;
  refreshCommitted?(committed: CommittedGeneration): Promise<InstalledCatalogSnapshot>;
}

export interface ProductGenerationInstallerOptions {
  preparePortrait?(selection: TrustedDownloadSelection, signal: AbortSignal): Promise<unknown>;
  state: ProductStateStore;
  store: GenerationStoreInstaller;
  catalog: CatalogRefresher;
  downloadToStaging?: DownloadToGenerationStaging;
  downloadOptions?: Pick<DownloadCharacterOptions, "fetchResponse" | "inspectRuntime">;
}

export class ProductGenerationInstaller {
  readonly install: DownloadJobInstaller;

  constructor(private readonly options: ProductGenerationInstallerOptions) {
    this.install = (selection, signal, report) => this.#install(selection, signal, report);
  }

  async #install(
    selection: TrustedDownloadSelection,
    signal: AbortSignal,
    report: (progress: DownloadJobProgress) => void,
  ): Promise<ModelIdentity> {
    const progress = emptyProgress("DOWNLOADING");
    report(progress);
    try { await this.options.preparePortrait?.(selection, signal); }
    catch (error) {
      signal.throwIfAborted();
      console.warn("[product] optional portrait unavailable", error);
    }
    signal.throwIfAborted();
    const download = this.options.downloadToStaging ?? downloadSelectionToStaging;
    const committed = await this.options.store.install(
      selection.modelIdentity,
      async (stagingDirectory, stagingSignal) => {
        await download(selection, stagingDirectory, {
          ...this.options.downloadOptions,
          ...(stagingSignal ? { signal: stagingSignal } : {}),
          onProgress: (value) => {
            Object.assign(progress, value);
            report({ ...progress, phase: "DOWNLOADING" });
          },
        });
      },
      signal,
      {
        onVerifying: () => report({ ...progress, phase: "VERIFYING" }),
        onCommitting: () => report({ ...progress, phase: "COMMITTING" }),
      },
    );
    // The pointer is committed: a late cancellation must not hide this result.
    const snapshot = await (this.options.catalog.refreshCommitted?.(committed) ?? this.options.catalog.scan());
    this.options.state.update((current) => updateCatalog(current, snapshot));
    const installed = snapshot.entries.find((entry) => entry.identity
      && sameIdentity(entry.identity, selection.modelIdentity)
      && entry.validity === "VALID"
      && entry.launchable);
    if (!installed) {
      throw new Error("committed generation 未出现在可启动 catalog 中");
    }
    return { ...selection.modelIdentity };
  }
}

async function downloadSelectionToStaging(
  selection: TrustedDownloadSelection,
  stagingDirectory: string,
  options: DownloadCharacterOptions,
): Promise<void> {
  await downloadResolvedModel(
    selection.resolved,
    selection.modelIdentity,
    stagingDirectory,
    options,
  );
}

function emptyProgress(phase: DownloadJobProgress["phase"]): DownloadJobProgress {
  return {
    phase,
    filesCompleted: 0,
    filesTotal: 0,
    bytesReceived: 0,
    bytesTotal: null,
  };
}

function updateCatalog(
  current: Readonly<ProductState>,
  snapshot: InstalledCatalogSnapshot,
): ProductState {
  return {
    ...current,
    app: { ...current.app },
    session: { ...current.session },
    catalog: {
      status: "READY",
      entries: snapshot.entries,
      scanErrors: snapshot.scanErrors,
    },
  };
}

function sameIdentity(left: ModelIdentity, right: ModelIdentity): boolean {
  return left.characterId === right.characterId
    && left.skinId === right.skinId
    && left.modelId === right.modelId;
}
