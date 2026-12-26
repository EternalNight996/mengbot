// Sandboxed control-bar bridge for the built-in region recorder. Only these four messages are exposed to the page.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quickRecordNative", {
  init: () => ipcRenderer.invoke("quick-record-window:init"),
  save: (payload) => ipcRenderer.invoke("quick-record-window:save", payload),
  fail: (code) => ipcRenderer.invoke("quick-record-window:fail", { code: String(code || "failed") }),
  cancel: () => ipcRenderer.invoke("quick-record-window:cancel"),
});
