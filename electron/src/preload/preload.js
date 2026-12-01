const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Window controls
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  fullscreen: () => ipcRenderer.send('window:fullscreen'),
  setFullscreen: (on) => ipcRenderer.send('window:set-fullscreen', on),
  onFullscreenChange: (cb) => {
    const listener = (_e, on) => cb(on);
    ipcRenderer.on('window:fullscreen-changed', listener);
    return () => ipcRenderer.removeListener('window:fullscreen-changed', listener);
  },

  // Backend status
  onBackendReady: (cb) => ipcRenderer.on('backend:ready', cb),
  onBackendError: (cb) => ipcRenderer.on('backend:error', (_e, msg) => cb(msg)),

  // Platform info
  platform: process.platform,
});
