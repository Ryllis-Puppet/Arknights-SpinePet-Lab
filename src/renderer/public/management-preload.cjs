const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("spinePetProduct", {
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
