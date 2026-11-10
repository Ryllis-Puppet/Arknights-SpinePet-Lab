const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopPet", {
  voiceEvent(value) { ipcRenderer.send("desktop:voice-event", value); },
  setInteractionBounds(bounds) {
    ipcRenderer.send("desktop:set-interaction-bounds", bounds);
  },
  setRelaxInteractionBounds(bounds) {
    ipcRenderer.send("desktop:set-relax-interaction-bounds", bounds);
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
  requestAutoMove(direction) {
    return ipcRenderer.invoke("desktop:request-auto-move", direction);
  },
  prepareDrag(point, interactionBounds) {
    return ipcRenderer.invoke("desktop:prepare-drag", { point, interactionBounds });
  },
  startDrag(point) {
    return ipcRenderer.invoke("desktop:start-drag", point);
  },
  updateDrag(point) {
    return ipcRenderer.invoke("desktop:update-drag", point);
  },
  endDrag(point) {
    return ipcRenderer.invoke("desktop:end-drag", point);
  },
  cancelDrag() {
    return ipcRenderer.invoke("desktop:cancel-drag");
  },
  setUserScale(userScale, transactionId) {
    return ipcRenderer.invoke("desktop:set-user-scale", { userScale, transactionId });
  },
  completeUserScale(transactionId) {
    return ipcRenderer.invoke("desktop:complete-user-scale", { transactionId });
  },
  getUserScale() {
    return ipcRenderer.invoke("desktop:get-user-scale");
  },
  getDisturbanceState() {
    return ipcRenderer.invoke("desktop:get-disturbance-state");
  },
  showContextMenu() {
    ipcRenderer.send("desktop:show-context-menu");
  },
  recordBehaviorTimeline(entry) {
    ipcRenderer.send("desktop:behavior-timeline", entry);
  },
  recordDisturbanceDebug(entry) {
    ipcRenderer.send("desktop:disturbance-debug", entry);
  },
  expandSpecialWindow(transactionId, overflow) {
    return ipcRenderer.invoke("desktop:expand-special-window", { transactionId, overflow });
  },
  restoreSpecialWindow(transactionId) {
    return ipcRenderer.invoke("desktop:restore-special-window", { transactionId });
  },
  recoverSpecialWindow(transactionId) {
    return ipcRenderer.invoke("desktop:recover-special-window", { transactionId });
  },
  requestSpecialSessionRecovery(transactionId, errors) {
    return ipcRenderer.invoke("desktop:request-special-session-recovery", { transactionId, errors });
  },
  onMovementEnded(listener) {
    const handler = () => listener();
    ipcRenderer.on("desktop:movement-ended", handler);
    return () => ipcRenderer.removeListener("desktop:movement-ended", handler);
  },
  onUserScaleSelected(listener) {
    const handler = (_event, userScale) => listener(userScale);
    ipcRenderer.on("desktop:user-scale-selected", handler);
    return () => ipcRenderer.removeListener("desktop:user-scale-selected", handler);
  },
  onContextMenuVisibilityChanged(listener) {
    const handler = (_event, open) => listener(open);
    ipcRenderer.on("desktop:context-menu-visibility", handler);
    return () => ipcRenderer.removeListener("desktop:context-menu-visibility", handler);
  },
  onDisturbanceModeChanged(listener) {
    const handler = (_event, mode) => listener(mode);
    ipcRenderer.on("desktop:disturbance-mode-changed", handler);
    return () => ipcRenderer.removeListener("desktop:disturbance-mode-changed", handler);
  },
  onActivityAreaModeChanged(listener) {
    const handler = (_event, mode) => listener(mode);
    ipcRenderer.on("desktop:activity-area-mode-changed", handler);
    return () => ipcRenderer.removeListener("desktop:activity-area-mode-changed", handler);
  },
});
