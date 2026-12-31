'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('appApi', {
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  copy: (text) => ipcRenderer.invoke('app:copy', text),
  sshLoad: () => ipcRenderer.invoke('ssh:load'),
  sshPick: () => ipcRenderer.invoke('ssh:pick'),
  sshSave: (p) => ipcRenderer.invoke('ssh:save', p),
  sshEffective: (a) => ipcRenderer.invoke('ssh:effective', a),
});
