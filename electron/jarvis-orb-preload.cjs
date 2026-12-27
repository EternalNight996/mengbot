// The orb window's whole bridge (electron/jarvis-orb.mjs checks every sender). It can only report gestures and ask main
// to resize, move or forward a mute / hang-up tap; it can never reach the call, the app's data or Node itself.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel) {
  return (callback) => {
    if (typeof callback !== "function") return () => {};
    const handler = (_event, value) => callback(value);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld("jarvisOrb", {
  /** Settings, layout and the newest call frame main held when this window loaded. */
  hello: () => ipcRenderer.invoke("jarvis-orb:hello"),
  onState: subscribe("jarvis-orb:state"),
  onSettings: subscribe("jarvis-orb:settings"),
  onCommand: subscribe("jarvis-orb:command"),
  /** Where the grown window would pin the ball (bottom-right normally, mirrored near a left/top screen edge). Resizes nothing. */
  planPanel: (open) => ipcRenderer.invoke("jarvis-orb:panel-plan", open === true).then((result) => ({
    ok: result?.ok === true,
    expanded: result?.expanded === true,
    placement: {
      horizontal: result?.placement?.horizontal === "left" ? "left" : "right",
      vertical: result?.placement?.vertical === "top" ? "top" : "bottom",
    },
  })),
  /** true grows the window to show the panel beside the orb; false folds it back to just the ball. */
  setPanel: (open) => ipcRenderer.invoke("jarvis-orb:panel", open === true).then((result) => ({ ok: result?.ok === true, expanded: result?.expanded === true })),
  dragStart: () => ipcRenderer.send("jarvis-orb:drag-start"),
  dragMove: () => ipcRenderer.send("jarvis-orb:drag-move"),
  dragEnd: () => ipcRenderer.invoke("jarvis-orb:drag-end"),
  setMuted: (muted) => ipcRenderer.send("jarvis-orb:mute", muted === true),
  /** Manual camera / desktop source: only the two fixed names and a boolean cross to main. */
  setVideo: (source, enabled) => ipcRenderer.send("jarvis-orb:video", source === "desktop" ? "desktop" : "camera", enabled === true),
  hangUp: () => ipcRenderer.send("jarvis-orb:hangup"),
  /** Expand (double click, Expand button) or exit: both give the main window back. */
  restore: () => ipcRenderer.send("jarvis-orb:restore"),
  updateSettings: (patch) => ipcRenderer.invoke("jarvis-orb:settings-set", {
    ...(patch && typeof patch === "object" ? { size: patch.size, opacity: patch.opacity, rememberPosition: patch.rememberPosition, enabled: patch.enabled, autoOrb: patch.autoOrb, showWave: patch.showWave, showCaptions: patch.showCaptions, autoCollapse: patch.autoCollapse, alwaysOnTop: patch.alwaysOnTop } : {}),
  }),
  contextMenu: (labels) => ipcRenderer.send("jarvis-orb:menu", labels && typeof labels === "object" ? {
    expand: typeof labels.expand === "string" ? labels.expand.slice(0, 48) : "",
    settings: typeof labels.settings === "string" ? labels.settings.slice(0, 48) : "",
    quit: typeof labels.quit === "string" ? labels.quit.slice(0, 48) : "",
  } : {}),
});
