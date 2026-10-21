export interface ProductionDesktopActivation<TDiagnostics> {
  installRequiredHandlers(): void;
  bootRenderer(): Promise<TDiagnostics>;
}

/**
 * The production renderer may ask Main for autonomous movement while it boots.
 * Keep the ordering in one executable seam so Session rebuilds and rollbacks use
 * the same handler-ready and visible-presentation contract as initial startup.
 */
export async function activateProductionDesktopSession<TDiagnostics>(
  activation: ProductionDesktopActivation<TDiagnostics>,
): Promise<TDiagnostics> {
  activation.installRequiredHandlers();
  return activation.bootRenderer();
}
