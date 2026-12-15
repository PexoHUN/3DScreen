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
  getOverlayZone: () => ipcRenderer.invoke('overlay:get-zone'),
  setOverlayScale: (scale) => ipcRenderer.invoke('overlay:set-scale', scale),
  resizeOverlay: (width, height, lockedZone, growOnly) =>
    ipcRenderer.invoke('overlay:resize', { width, height, lockedZone, growOnly }),
  fastBigStart: () => ipcRenderer.invoke('overlay:fast-big-start'),
  fastBigEnd: (prevBounds) => ipcRenderer.invoke('overlay:fast-big-end', prevBounds),
  setPrinterLight: (printerId, on) => ipcRenderer.invoke('printer:setLight', { id: printerId, on }),
  checkPrinterNow: (printerId) => ipcRenderer.invoke('printer:checkNow', printerId),
  refreshPrinter: (id) => ipcRenderer.invoke('refresh-printer', id),
  exportProfile: (printers) => ipcRenderer.invoke('profiles:export', printers),
  importProfile: () => ipcRenderer.invoke('profiles:import'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (partial) => ipcRenderer.invoke('settings:update', partial),
  showFastBigPreview: (zoomPct) => ipcRenderer.invoke('preview:fast-big-update', zoomPct),
  hideFastBigPreview: () => ipcRenderer.invoke('preview:fast-big-hide'),
  syncErrorUiState: (state) => ipcRenderer.invoke('error:sync-ui-state', state),
  getEwelinkState: () => ipcRenderer.invoke('ewelink:getState'),
  loginEwelink: (creds) => ipcRenderer.invoke('ewelink:login', creds),
  logoutEwelink: () => ipcRenderer.invoke('ewelink:logout'),
  refreshEwelink: () => ipcRenderer.invoke('ewelink:refresh'),
  setEwelinkPower: (deviceId, on, outlet = 0) =>
    ipcRenderer.invoke('ewelink:setPower', { deviceId, on, outlet }),
  onBambuFrame: (cb) => subscribe('bambu:frame', cb),
  onPrinterStatus: (cb) => subscribe('printer:status', cb),
  onPrintersUpdated: (cb) => subscribe('printers:updated', cb),
  onSettingsUpdated: (cb) => subscribe('settings:updated', cb),
  onOverlayZoneChanged: (cb) => subscribe('overlay:zone-changed', cb),
  onErrorUiState: (cb) => subscribe('error:ui-state', cb),
  onEwelinkState: (cb) => subscribe('ewelink:state', cb),
});
