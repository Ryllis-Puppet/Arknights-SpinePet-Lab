const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopPet", {
  setMovement(direction) {
    ipcRenderer.send("desktop:set-movement", direction);
  },
  onMovementEnded(listener) {
    const handler = () => listener();
    ipcRenderer.on("desktop:movement-ended", handler);
    return () => ipcRenderer.removeListener("desktop:movement-ended", handler);
  },
});
