import type { ModelSwitchResult } from "./desktop-switch.js";

export interface SpecialSessionRecoveryOperations {
  rebuild(): Promise<ModelSwitchResult>;
  report(result: ModelSwitchResult): Promise<void>;
  controlledFailure(failure: unknown): Promise<void>;
}

export async function recoverSpecialSession(
  operations: SpecialSessionRecoveryOperations,
): Promise<void> {
  try {
    const result = await operations.rebuild();
    if (result.switched
      || result.reason === "activation-failed"
      || result.reason === "rollback-failed") {
      await operations.report(result);
      return;
    }
    await operations.controlledFailure(result);
  } catch (error) {
    await operations.controlledFailure(error);
  }
}
