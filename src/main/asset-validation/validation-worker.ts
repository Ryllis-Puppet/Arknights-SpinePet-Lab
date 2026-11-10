import { constants, setPriority } from "node:os";
import { AssetValidationEngine } from "./validation-engine.js";
import type { ValidationRequest } from "./background-validator.js";

// Only this CPU worker gets lower priority; audio and UI retain their priorities.
setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL);
const engine = new AssetValidationEngine();
process.parentPort.on("message", async ({ data }: { data: ValidationRequest & { id: number } }) => {
  try {
    const value = data.kind === "package" ? await engine.inspectPackage(data.manifestPath)
      : await engine.inspectRuntime(data.manifest, data.modelDir);
    process.parentPort.postMessage({ id: data.id, value });
  } catch (error) {
    process.parentPort.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
});
