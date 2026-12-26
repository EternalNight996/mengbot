const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quickShotNative", {
  init: () => ipcRenderer.invoke("quick-shot-window:init"),
  commit: (payload) => ipcRenderer.invoke("quick-shot-window:commit", payload),
  cancel: () => ipcRenderer.invoke("quick-shot-window:cancel"),
  record: (rect) => ipcRenderer.invoke("quick-shot-window:record", rect),
});
