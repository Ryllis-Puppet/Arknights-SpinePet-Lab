const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("spinePetAudio", {
  onCommand(listener) {
    const handle = (_event, value) => listener(value);
    ipcRenderer.on("voice-audio:command", handle);
    return () => ipcRenderer.removeListener("voice-audio:command", handle);
  },
  reply(value) { ipcRenderer.send("voice-audio:reply", value); },
});
