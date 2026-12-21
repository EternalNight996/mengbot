'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('approvalPrompt', {
  onInit: (callback) => { ipcRenderer.on('approval-confirm:init', (_event, payload) => callback(payload)); },
  respond: (allowed) => { ipcRenderer.send('approval-confirm:respond', allowed === true ? 1 : 0); },
});
