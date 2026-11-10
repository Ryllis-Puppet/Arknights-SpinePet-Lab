import { utilityProcess } from "electron";
import { fileURLToPath } from "node:url";
import { BackgroundAssetValidator } from "./background-validator.js";

export function createBackgroundAssetValidator(): BackgroundAssetValidator {
  return new BackgroundAssetValidator(() => utilityProcess.fork(
    fileURLToPath(new URL("./validation-worker.js", import.meta.url)), [],
    { serviceName: "Model Asset Validator", stdio: "inherit" },
  ));
}
