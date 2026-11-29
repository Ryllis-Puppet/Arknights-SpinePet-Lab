const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("spinePetProduct", {
  voice(command) { return ipcRenderer.invoke("voice:command", command); },
  onVoice(listener) {
    const handle = (_event, snapshot) => listener(snapshot);
    ipcRenderer.on("voice:snapshot", handle);
    return () => ipcRenderer.removeListener("voice:snapshot", handle);
  },
  operatorInfo(identity) { return ipcRenderer.invoke('product:operator-info', identity); },
  operatorName(identity) { return ipcRenderer.invoke('product:operator-name',identity); },
  minimize() {
    return ipcRenderer.invoke("product:command", {command:"minimize"});
  },
  closeManagement() {
    return ipcRenderer.invoke("product:command", { command: "close-management" });
  },
  portraitLayout(identity, layout, portraitKey) {
    return ipcRenderer.invoke("product:portrait-layout", {identity, ...(layout===undefined?{}:{layout}), ...(portraitKey===undefined?{}:{portraitKey})});
  },
  portrait(identity, portraitKey) {
    return ipcRenderer.invoke("product:portrait", portraitKey===undefined ? identity : {identity,portraitKey});
  },
  selectPortrait(identity,portraitKey){return ipcRenderer.invoke('product:select-portrait',{identity,portraitKey});},
  preview(identity) {
    return ipcRenderer.invoke("product:preview", identity);
  },
  getSnapshot() {
    return ipcRenderer.invoke("product:get-snapshot");
  },
  onSnapshot(listener) {
    const handler = (_event, snapshot) => listener(snapshot);
    ipcRenderer.on("product:snapshot-changed", handler);
    return () => ipcRenderer.removeListener("product:snapshot-changed", handler);
  },
  requestExit() {
    return ipcRenderer.invoke("product:command", { command: "exit" });
  },
  activate(identity) {
    return ipcRenderer.invoke("product:command", { command: "activate", identity });
  },
  search(requestId, name) {
    return ipcRenderer.invoke("product:command", { command: "search", requestId, name });
  },
  chooseSearchResult(requestId, searchId, name) {
    return ipcRenderer.invoke("product:command", { command: "choose-search-result", requestId, searchId, name });
  },
  cancelSearch(requestId) {
    return ipcRenderer.invoke("product:command", { command: "cancel-search", requestId });
  },
  installCharacter(requestId, searchId) {
    return ipcRenderer.invoke("product:command", { command: "install-character", requestId, searchId });
  },
  cancelInstall(jobId) {
    return ipcRenderer.invoke("product:command", { command: "cancel-install", jobId });
  },
});
