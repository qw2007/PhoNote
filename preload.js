'use strict';

const { contextBridge, ipcRenderer } = require('electron');

async function copyCapture(captureId) {
  const src = await ipcRenderer.invoke('phonote:image', captureId);
  if (!src) throw new Error('找不到这张截图');
  // Chromium decodes the stored WebP; Windows clipboard consumers accept PNG.
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d').drawImage(image, 0, 0);
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('无法复制此截图');
  await ipcRenderer.invoke('phonote:copy-png', new Uint8Array(await png.arrayBuffer()));
}

// 只暴露这组方法，不把 ipcRenderer 本体交给页面。
contextBridge.exposeInMainWorld('phonote', {
  config: () => ipcRenderer.invoke('phonote:config'),
  saveConfig: (patch) => ipcRenderer.invoke('phonote:save-config', patch),
  openAssistant: (provider, target = 'window') => ipcRenderer.invoke('phonote:assistant-open', provider, target),
  clearAssistantSession: (provider) => ipcRenderer.invoke('phonote:assistant-clear', provider),
  copyCapture,
  rest: (request) => ipcRenderer.invoke('phonote:rest', request),
  capture: () => ipcRenderer.invoke('phonote:capture'),
  displays: () => ipcRenderer.invoke('phonote:displays'),
  pickFolder: () => ipcRenderer.invoke('phonote:pick-folder'),
  image: (captureId) => ipcRenderer.invoke('phonote:image', captureId),
  mediaUrl: (image) => ipcRenderer.invoke('phonote:media-url', image),
  openFolder: (folder) => ipcRenderer.invoke('phonote:open-folder', folder),
  serverStatus: () => ipcRenderer.invoke('phonote:server-status'),
  hotkeyStatus: () => ipcRenderer.invoke('phonote:hotkey-status'),
  onSaveBeforeClose: (handler) => {
    ipcRenderer.on('phonote:save-before-close', () => handler());
    return ipcRenderer.invoke('phonote:editor-ready');
  },
  finishClose: () => ipcRenderer.invoke('phonote:finish-close'),
  onServer: (handler) => {
    ipcRenderer.on('phonote:server', (_event, status) => handler(status));
  },
  onCaptured: (handler) => {
    ipcRenderer.on('phonote:captured', (_event, payload) => handler(payload));
  },
  onError: (handler) => {
    ipcRenderer.on('phonote:error', (_event, message) => handler(message));
  },
});
