const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('api', {
  listPrinters: () => ipcRenderer.invoke('printers:list'),
  savePrinter: (printer) => ipcRenderer.invoke('printers:save', printer),
  deletePrinter: (id) => ipcRenderer.invoke('printers:delete', id),
  reorderPrinters: (orderedIds) => ipcRenderer.invoke('printers:reorder', orderedIds),
  enterOverlay: () => ipcRenderer.invoke('mode:overlay'),
  enterNormal: () => ipcRenderer.invoke('mode:normal'),
  getOverlayScale: () => ipcRenderer.invoke('overlay:get-scale'),
  setOverlayScale: (scale) => ipcRenderer.invoke('overlay:set-scale', scale),
  resizeOverlay: (width, height) => ipcRenderer.invoke('overlay:resize', { width, height }),
  fastBigStart: () => ipcRenderer.invoke('overlay:fast-big-start'),
  fastBigEnd: (prevBounds) => ipcRenderer.invoke('overlay:fast-big-end', prevBounds),
  exportProfile: (printers) => ipcRenderer.invoke('profiles:export', printers),
  importProfile: () => ipcRenderer.invoke('profiles:import'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (partial) => ipcRenderer.invoke('settings:update', partial),
  showFastBigPreview: (zoomPct) => ipcRenderer.invoke('preview:fast-big-update', zoomPct),
  hideFastBigPreview: () => ipcRenderer.invoke('preview:fast-big-hide'),
  onBambuFrame: (cb) => subscribe('bambu:frame', cb),
  onPrinterStatus: (cb) => subscribe('printer:status', cb),
  onPrintersUpdated: (cb) => subscribe('printers:updated', cb),
  onSettingsUpdated: (cb) => subscribe('settings:updated', cb),
});
