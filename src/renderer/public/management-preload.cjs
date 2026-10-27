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
});
