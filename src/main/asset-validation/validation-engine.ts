import { dirname, join } from "node:path";
import { digestFile } from "../fetcher.js";
import { inspectAndExerciseRuntime, type RuntimeDiagnostics } from "../runtime-validator.js";
import { validateManifestFile } from "../validator.js";
import type { CharacterManifest } from "../types.js";

export class AssetValidationEngine {
  #diagnostics = new Map<string, RuntimeDiagnostics>();
  constructor(private readonly exercise = inspectAndExerciseRuntime) {}

  async inspectRuntime(manifest: CharacterManifest, modelDir: string): Promise<RuntimeDiagnostics> {
    // Actual content, never file timestamps or a manifest's unverified hash claims.
    const key = JSON.stringify([manifest.skeleton, manifest.atlas, manifest.textures, manifest.spineVersion,
      await digestFile(join(modelDir, manifest.skeleton)), await digestFile(join(modelDir, manifest.atlas))]);
    let diagnostics = this.#diagnostics.get(key);
    if (!diagnostics) diagnostics = await this.exercise(manifest, modelDir);
    this.#diagnostics.delete(key); this.#diagnostics.set(key, diagnostics);
    while (this.#diagnostics.size > 8) this.#diagnostics.delete(this.#diagnostics.keys().next().value!);
    return structuredClone(diagnostics);
  }

  async inspectPackage(manifestPath: string) {
    const result = await validateManifestFile(manifestPath);
    if (result.errors.length) return result;
    try { await this.inspectRuntime(result.manifest, dirname(manifestPath)); }
    catch (error) { result.errors.push(`runtime 校验失败: ${error instanceof Error ? error.message : String(error)}`); }
    return result;
  }
}
