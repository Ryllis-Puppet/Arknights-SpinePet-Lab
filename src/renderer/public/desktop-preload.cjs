const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopPet", {
  setInteractionBounds(bounds) {
    ipcRenderer.send("desktop:set-interaction-bounds", bounds);
  },
  updatePointer(point) {
    ipcRenderer.send("desktop:update-pointer", point);
  },
  clearPointer() {
    ipcRenderer.send("desktop:clear-pointer");
  },
  setMovement(direction) {
    ipcRenderer.send("desktop:set-movement", direction);
  },
  expandSpecialWindow(overflow) {
    return ipcRenderer.invoke("desktop:expand-special-window", overflow);
  },
  restoreSpecialWindow() {
    return ipcRenderer.invoke("desktop:restore-special-window");
  },
  onMovementEnded(listener) {
    const handler = () => listener();
    ipcRenderer.on("desktop:movement-ended", handler);
    return () => ipcRenderer.removeListener("desktop:movement-ended", handler);
  },
});
