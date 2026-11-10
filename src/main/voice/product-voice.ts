import { ipcMain, powerMonitor } from "electron";
import { join } from "node:path";
import { fetchPrts } from "../fetcher.js";
import { characterPageUrl, spineMetaUrl } from "../prts.js";
import { commitJsonAtomically, readJsonFile } from "../manifest-store.js";
import type { ProductStateStore } from "../product/product-state.js";
import type { ManagementWindowSender } from "../product/management-window.js";
import { AudioHost } from "./audio-host.js";
import { VoiceAssetStore } from "./voice-assets.js";
import { VoiceService, type VoiceSelection } from "./voice-service.js";
import { VoiceSettingsStore } from "./voice-settings.js";
import { parseVoicePage, type VoiceCatalog } from "./voice-source.js";
import { parseVoiceCommand } from "./voice-commands.js";
import { bindVoiceSkins } from "./voice-selection.js";
import { installCharacterVoice } from "./voice-installer.js";
import { SleepAwareVoiceHost } from "./voice-sleep-host.js";

export interface DesktopVoiceEvent {
  kind: "state" | "interaction";
  behavior: string;
  dragging: boolean;
  menuOpen: boolean;
  visible: boolean;
  dnd: boolean;
}

export async function startProductVoice(options: {
  projectRoot: string; userData: string; state: ProductStateStore;
  managementSender(): ManagementWindowSender | undefined;
  setVoicePlayback?(active: boolean): Promise<void>;
}) {
  const root = join(options.userData, "voice");
  const settings = new VoiceSettingsStore(join(options.userData, "voice-settings.json"));
  try { await settings.load(); } catch (error) { console.warn("[voice] preferences unavailable", error); }
  let service: VoiceService;
  const host: AudioHost = new AudioHost({ projectRoot: options.projectRoot,
    readResource: id => assets.readResource(id), onFinished: request => service.finished(request), onFailed: request => service.failed(request) });
  const assets: VoiceAssetStore = new VoiceAssetStore(root, bytes => host.verify(bytes));
  const playbackHost = new SleepAwareVoiceHost(host, active => options.setVoicePlayback?.(active) ?? Promise.resolve(), () => service?.playing ?? null);
  try { await assets.initialize(); } catch (error) { console.warn("[voice] cache recovery unavailable", error); }
  const loadCatalog = async (selection: VoiceSelection, signal: AbortSignal) => {
    const path = join(root, "sources", `${selection.identity.characterId}.json`);
    const cached = await readJsonFile(path, signal);
    let parsed: VoiceCatalog | undefined;
    if (cached.status === "valid" && typeof cached.value === "string") {
      try { parsed = parseVoicePage(cached.value, selection.identity.characterId); } catch { /* Refresh unsupported cache. */ }
    }
    if (!parsed) {
      const response = await fetchPrts(`${characterPageUrl(selection.characterName)}/${encodeURIComponent("语音记录")}`, signal);
      const html = await response.text();
      parsed = parseVoicePage(html, selection.identity.characterId);
      await commitJsonAtomically(path, html, { signal });
    }
    if (!parsed.variants.length) return parsed;
    try {
      const metaPath = join(root, "sources", `${selection.identity.characterId}.models.json`);
      const cachedMeta = await readJsonFile(metaPath, signal);
      if (cachedMeta.status === "valid") try { return bindVoiceSkins(parsed, cachedMeta.value); } catch { /* Refresh invalid model evidence. */ }
      const metadata: unknown = await (await fetchPrts(spineMetaUrl(selection.identity.characterId), AbortSignal.any([signal, AbortSignal.timeout(10_000)]))).json();
      const linked = bindVoiceSkins(parsed, metadata);
      await commitJsonAtomically(metaPath, metadata, { signal });
      return linked;
    } catch (error) { signal.throwIfAborted(); console.warn("[voice] outfit binding unavailable", error); }
    return parsed;
  };
  service = new VoiceService({ settings, host: playbackHost, assets, catalog: loadCatalog });
  let frozen = false;
  const synchronize = () => {
    const { session } = options.state.snapshot();
    if (session.phase === "ACTIVE" && session.active) { frozen = false; void service.setActive(session.active); }
    else if (!frozen) { frozen = true; service.freeze(); }
  };
  const unsubscribeState = options.state.subscribe(synchronize);
  synchronize();
  const unsubscribeVoice = service.subscribe(() => {
    void playbackHost.synchronize().catch(error => console.warn("[voice] sleep protection update failed", error));
    const sender = options.managementSender();
    if (sender && !sender.isDestroyed()) sender.send("voice:snapshot", service.snapshot());
  });
  let screenLocked = false, suspended = false;
  const synchronizePower = () => {
    service.setEnvironment({ locked: screenLocked || suspended });
    if (screenLocked || suspended) service.stop();
    service.resetSchedule();
  };
  const lock = () => { screenLocked = true; synchronizePower(); };
  const unlock = () => { screenLocked = false; synchronizePower(); };
  const suspend = () => { suspended = true; synchronizePower(); };
  const resume = () => { suspended = false; synchronizePower(); };
  powerMonitor.on("lock-screen", lock); powerMonitor.on("suspend", suspend);
  powerMonitor.on("unlock-screen", unlock); powerMonitor.on("resume", resume);
  ipcMain.handle("voice:command", async (event, payload: unknown) => {
    const authorized = () => { const sender = options.managementSender(); if (!sender || sender.isDestroyed() || event.sender !== sender) throw new Error("Unauthorized voice sender"); };
    authorized();
    const command = parseVoiceCommand(payload);
    switch (command.command) {
      case "snapshot": break;
      case "stop": service.stop(); break;
      case "cancel": service.cancelDownload(); break;
      case "preview": await service.preview(command.clipId); break;
      case "preview-page": service.setEnvironment({ previewPage: command.active }); break;
      case "preferences": await service.updatePreferences(command.patch); break;
      case "locale": host.recover(); void service.requestLocale(command.locale); break;
      case "download": {
        host.recover();
        const snapshot = service.snapshot();
        const preferred = (snapshot.characterId ? snapshot.settings.characterOverrides[snapshot.characterId] : undefined) ?? snapshot.settings.defaultLocale;
        void service.requestLocale(preferred, false); break;
      }
    }
    authorized(); return service.snapshot();
  });
  return {
    service,
    async installCharacter(characterId: string, characterName: string, signal: AbortSignal, installedSkins: readonly string[]) {
      const selection = { identity: { characterId, skinId: "默认", modelId: "默认/基建" }, characterName };
      const catalog = await loadCatalog(selection, signal);
      const preference = settings.snapshot();
      const preferred = preference.characterOverrides[characterId] ?? preference.defaultLocale;
      return installCharacterVoice(catalog, preferred, installedSkins, signal, assets, pack => {
        if (service.snapshot().characterId === characterId) void service.refreshAssets(pack).catch(error => console.warn("[voice] refresh failed", error));
      });
    },
    desktopEvent(event: DesktopVoiceEvent) {
      service.setEnvironment({ visible: event.visible, dnd: event.dnd, sleeping: event.behavior === "SLEEP", dragging: event.dragging, menuOpen: event.menuOpen });
      if (event.kind === "interaction") void service.interact();
      service.tick(performance.now(), event.behavior === "IDLE" || event.behavior === "SIT");
    },
    managementHidden() { service.setEnvironment({ previewPage: false }); },
    async dispose() {
      unsubscribeState(); unsubscribeVoice(); ipcMain.removeHandler("voice:command");
      powerMonitor.removeListener("lock-screen", lock); powerMonitor.removeListener("suspend", suspend);
      powerMonitor.removeListener("unlock-screen", unlock); powerMonitor.removeListener("resume", resume);
      await service.dispose(); await host.dispose(); await settings.flush();
    },
  };
}
