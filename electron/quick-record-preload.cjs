// Sandboxed control-bar bridge for the built-in region recorder. Only these messages are exposed to the page.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quickRecordNative", {
  init: () => ipcRenderer.invoke("quick-record-window:init"),
  save: (payload) => ipcRenderer.invoke("quick-record-window:save", payload),
  fail: (code, detail) => ipcRenderer.invoke("quick-record-window:fail", { code: String(code || "failed"), detail: String(detail || "") }),
  cancel: () => ipcRenderer.invoke("quick-record-window:cancel"),
  // Lets the main process hide the bar as soon as recording starts and reveal it again when the pointer reaches the top strip.
  phase: (phase) => ipcRenderer.invoke("quick-record-window:phase", { phase: String(phase || "") }),
  // Streams each finished 1s chunk to the main process while recording (raw WebM tee + live hardware encode).
  chunk: (bytes) => ipcRenderer.send("quick-record-window:chunk", bytes),
});
