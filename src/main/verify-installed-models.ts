import { app, BrowserWindow } from "electron";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { InstalledCatalog } from "./product/installed-catalog.js";
import { DesktopSessionCoordinator, type DesktopSessionCoordinatorFactory } from "./product/desktop-session-coordinator.js";
import { ProductStateStore } from "./product/product-state.js";
import type { DesktopSessionReplacementHost } from "./desktop-switch.js";

/** Uses production factories and renderer test APIs; isolated userData, no GUI input. */
export async function verifyInstalledModels(factory: DesktopSessionCoordinatorFactory, host: DesktopSessionReplacementHost): Promise<boolean> {
  const root = process.env.SPINEPET_AUDIT_PACKAGES_ROOT ?? join(app.getPath("appData"), "Electron", "character-packages");
  const catalog = new InstalledCatalog({ characterPackagesRoot: root });
  const snapshot = await catalog.scan();
  const entries = snapshot.entries.filter(e => e.launchable && e.identity
    && (!process.env.SPINEPET_AUDIT_FILTER || e.characterName.includes(process.env.SPINEPET_AUDIT_FILTER)));
  const results: Array<Record<string, unknown>> = [];
  const errors: string[] = [];
  const message = (error: unknown): string => error instanceof Error ? error.stack ?? error.message : String(error);
  const activeWindow = () => {
    const windows = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && w.getTitle().includes("桌宠"));
    if (windows.length !== 1) throw new Error(`Expected one desktop, got ${windows.length}`);
    return windows[0]!;
  };
  const lease = host.beginSessionReplacement();
  const record = async (row: Record<string, unknown>) => {
    results.push(row); console.log(`[installed-audit] ${JSON.stringify(row)}`);
    await writeFile(join(app.getPath("userData"), "report.json"), JSON.stringify({ root, catalog: snapshot, results, errors }, null, 2));
  };
  try {
    for (const entry of process.env.SPINEPET_AUDIT_SWITCH_ONLY === "1" ? [] : entries) {
      let runtime: Awaited<ReturnType<DesktopSessionCoordinatorFactory["create"]>> | undefined;
      let stage = "boot";
      try {
        runtime = await factory.create(await catalog.prepareInstalled(entry.identity!));
        const win = activeWindow();
        // Test input comes only from the renderer's verification API, not the
        // user's cursor passing through a temporary pet while they keep working.
        win.webContents.setBackgroundThrottling(false);
        win.hide();
        const diagnostics = await win.webContents.executeJavaScript("window.spineDesktopReady");
        stage = "scale";
        await win.webContents.executeJavaScript('window.spineDesktop.setDisturbanceModeForVerification("DND")');
        const scales = await win.webContents.executeJavaScript("window.spineDesktop.verifyUserScale()");
        if (scales.runtimeErrors.length) throw new Error(scales.runtimeErrors.join("\n"));
        if (process.env.SPINEPET_AUDIT_ACTIONS === "1") {
          stage = "behavior";
          const behavior = await win.webContents.executeJavaScript("window.spineDesktop.verifyBehavior().catch(error=>({failure:String(error.stack||error),health:window.spineDesktop.getRuntimeHealth()}))");
          if (behavior.failure) throw new Error(JSON.stringify(behavior));
          if (behavior.runtimeErrors.length) throw new Error(behavior.runtimeErrors.join("\n"));
          if (behavior.sitLoopedState !== "SIT" || behavior.sleepState !== "SLEEP" || behavior.sleepWakeState !== "IDLE"
            || behavior.sitScheduledExitState !== "IDLE" || !behavior.sitTrackEntryPreserved
            || (behavior.specialAvailable && (behavior.specialCompletedState !== "IDLE" || behavior.specialWindowCycles.length !== 10))) {
            throw new Error(`Behavior contract failed: ${JSON.stringify(behavior)}`);
          }
        }
        await record({ phase: "boot", name: entry.characterName, skin: entry.skinName, passed: true, scale: diagnostics.effectiveScale });
      } catch (error) {
        await record({ phase: stage, name: entry.characterName, skin: entry.skinName, passed: false, error: message(error) });
      } finally { runtime?.dispose(); }
    }
    const state = new ProductStateStore("legacy");
    const coordinator = new DesktopSessionCoordinator({ state, catalog, factory, hostLifecycle: host, reportError: e => errors.push(message(e)) });
    try {
      const initial=entries[entries.length-1];
      if(initial?.identity&&!(await coordinator.activate(initial.identity)).accepted)throw new Error("Switch matrix baseline failed");
      for(const userScale of [0.75,1,1.25]) {
        await activeWindow().webContents.executeJavaScript(`window.spineDesktop.setUserScale(${userScale})`);
        for (const entry of entries) {
        try {
          const result = await coordinator.activate(entry.identity!);
          if (!result.accepted) throw new Error(JSON.stringify({ result, session: state.snapshot().session }));
          const win = activeWindow(); win.hide(); win.webContents.setBackgroundThrottling(false);
          await win.webContents.executeJavaScript('window.spineDesktop.setDisturbanceModeForVerification("DND")');
          const scale=await win.webContents.executeJavaScript('window.spineDesktop.getScaleSnapshot()');
          if(scale.userScale!==userScale||Math.abs(scale.displayScale-scale.effectiveScale)>1e-6)throw new Error(`Switch scale not preserved: ${JSON.stringify(scale)}`);
          await record({ phase: "switch", name: entry.characterName, skin: entry.skinName, userScale, passed: true });
        } catch (error) { await record({ phase: "switch", name: entry.characterName, skin: entry.skinName, userScale, passed: false, error: message(error) }); }
        }
      }
    } finally { coordinator.dispose(); }
    if(entries.length>1) {
      let failures=0;
      const recoveryState=new ProductStateStore("legacy");
      const recovery=new DesktopSessionCoordinator({state:recoveryState,catalog,hostLifecycle:host,
        reportError:e=>errors.push(message(e)),factory:{create:prepared=>{
          if(failures>0){failures--;return factory.create({...prepared,localPackage:{...prepared.localPackage,modelDir:join(app.getPath("userData"),"missing-assets")}});}
          return factory.create(prepared);
        }}});
      const suppressInput=async()=>{const win=activeWindow();win.hide();win.webContents.setBackgroundThrottling(false);await win.webContents.executeJavaScript('window.spineDesktop.setDisturbanceModeForVerification("DND")');};
      try {
        const a=entries[0]!.identity!,b=entries[entries.length-1]!.identity!;
        if(!(await recovery.activate(a)).accepted)throw new Error("Recovery baseline cannot start");await suppressInput();
        failures=1;
        const rolledBack=await recovery.activate(b);
        if(rolledBack.accepted||rolledBack.reason!=="activation-failed"||!recovery.current)throw new Error("Renderer fault did not restore previous runtime");
        await suppressInput();
        if(!(await recovery.activate(b)).accepted)throw new Error("Retry after renderer fault failed");await suppressInput();
        await record({phase:"recovery",case:"real-renderer-failure-rollback-retry",passed:true});
        failures=2;
        const degraded=await recovery.activate(a);
        if(degraded.accepted||degraded.reason!=="rollback-failed"||recovery.current)throw new Error("Double renderer fault did not enter degraded mode");
        if(!(await recovery.activate(a)).accepted||!recovery.current)throw new Error("Degraded recovery failed");await suppressInput();
        if(!(await recovery.activate(b)).accepted)throw new Error("Switch after degraded recovery failed");
        await record({phase:"recovery",case:"double-failure-recover-switch",passed:true});
      }catch(error){await record({phase:"recovery",passed:false,error:message(error)});}
      finally{recovery.dispose();}
    }
  } finally { lease.release(); }
  const passed = entries.length > 0 && results.every(r => r.passed === true) && snapshot.scanErrors.length === 0;
  console.log(`[installed-audit] ${results.length} checks; passed=${passed}; report=${join(app.getPath("userData"), "report.json")}`);
  return passed;
}
