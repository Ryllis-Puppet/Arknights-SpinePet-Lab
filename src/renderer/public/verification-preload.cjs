const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('verification',{load:identity=>ipcRenderer.invoke('verification:preview',identity)});
