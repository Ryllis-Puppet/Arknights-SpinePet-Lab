import type { RuntimeDiagnostics } from "./runtime-validator.js";
import type { ModelSwitchRequest } from "./desktop-switch.js";
import type { loadLocalCharacterPackage } from "./local-package.js";

export interface PreparedDesktopModel {
  request: ModelSwitchRequest;
  localPackage: Awaited<ReturnType<typeof loadLocalCharacterPackage>>;
  diagnostics: RuntimeDiagnostics;
}
