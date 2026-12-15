const { app, BrowserWindow, ipcMain, session, screen, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { BambuDriver } = require('./drivers/bambu');
const { AnycubicDriver } = require('./drivers/anycubic');
const { RinkhalsDriver } = require('./drivers/rinkhals');
const { EwelinkClient } = require('./drivers/ewelink');

app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let overlayWindow = null;
let previewWindow = null;
let isQuitting = false;
let isOverlayFastBig = false;
let fastBigPrevBounds = null;
let printers = [];
let overlayScale = 1.0;
const DEFAULT_SETTINGS = {
  language: 'en',
  fastBigZoom: 160,
  controlsOpacity: 80,
  refreshIntervalMs: 2000,
  autoRefreshSeconds: 30,
};
let appSettings = { ...DEFAULT_SETTINGS };
const drivers = new Map();
const statusCache = new Map();
const frameCache = new Map();
let errorUiState = { testErrors: {}, dismissedErrors: {} };
let ewelinkClient = null;
let ewelinkRefreshTimer = null;
const ICON_PATH = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

function getDataPath(filename) {
  return path.join(app.getPath('userData'), filename);
}

function loadJson(filename, fallback) {
  try {
    const raw = fs.readFileSync(getDataPath(filename), 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveJson(filename, data) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getDataPath(filename), JSON.stringify(data, null, 2), 'utf8');
}

function broadcast(channel, ...args) {
  for (const win of [mainWindow, overlayWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, ...args);
    }
  }
}

function startDriver(printer) {
  stopDriver(printer.id);

  const onStatus = (status) => {
    statusCache.set(printer.id, status);
    broadcast('printer:status', status);
  };

  const onFrame = (id, base64Jpeg) => {
    frameCache.set(id, base64Jpeg);
    broadcast('bambu:frame', { id, frame: base64Jpeg });
  };

  let driver;
  if (printer.type === 'bambu') {
    driver = new BambuDriver(printer, { onFrame, onStatus });
  } else if (printer.type === 'rinkhals') {
    driver = new RinkhalsDriver(printer, { onStatus, pollIntervalMs: appSettings.refreshIntervalMs });
  } else {
    driver = new AnycubicDriver(printer, { onStatus });
  }

  drivers.set(printer.id, driver);
  driver.start();
}

function stopDriver(id) {
  const existing = drivers.get(id);
  if (existing) {
    existing.stop();
    drivers.delete(id);
  }
}

function getEwelinkStatePayload() {
  return {
    loggedIn: Boolean(ewelinkClient && ewelinkClient.at),
    email: ewelinkClient?.email || '',
    region: ewelinkClient?.region || 'eu',
    devices: Array.isArray(ewelinkClient?.devices) ? ewelinkClient.devices : [],
  };
}

async function refreshEwelinkDevices() {
  if (!ewelinkClient || !ewelinkClient.at) return getEwelinkStatePayload();
  try {
    await ewelinkClient.getDevices();
    const payload = getEwelinkStatePayload();
    broadcast('ewelink:state', payload);
    return payload;
  } catch (err) {
    console.warn('[eWeLink] refresh failed:', err?.message || err);
    return getEwelinkStatePayload();
  }
}

function syncCachedStatusesTo(win) {
  if (!win || win.isDestroyed()) return;
  for (const status of statusCache.values()) {
    win.webContents.send('printer:status', status);
  }
  for (const [id, frame] of frameCache.entries()) {
    win.webContents.send('bambu:frame', { id, frame });
  }
  win.webContents.send('error:ui-state', errorUiState);
  win.webContents.send('ewelink:state', getEwelinkStatePayload());
}

const OVERLAY_BASE_SCALE = 0.8;

function clampScale(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 1.0;
  return Math.round(Math.max(0.5, Math.min(1.5, num)) * 100) / 100;
}

function getOverlayDimensions() {
  const pinned = printers.filter((p) => p.pinned);
  const count = Math.max(1, pinned.length);
  const hasTelemetry = pinned.some((p) => p.type === 'bambu' || p.type === 'rinkhals');
  const effectiveScale = overlayScale * OVERLAY_BASE_SCALE;
  const CARD_W = 280;
  const CARD_H = hasTelemetry ? 300 : 194;
  const GAP = 10;
  const PAD = 8;
  const scaledCardWidth = Math.round(CARD_W * effectiveScale);
  const scaledCardHeight = Math.round(CARD_H * effectiveScale);
  const scaledGap = Math.round(GAP * effectiveScale);
  const scaledPad = Math.round(PAD * effectiveScale);
  const width = count * scaledCardWidth + (count - 1) * scaledGap + scaledPad * 2;
  const height = scaledCardHeight + scaledPad * 2;
  return { width, height };
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 640,
    minHeight: 480,
    show: true,
    backgroundColor: '#090d14',
    icon: ICON_PATH,
    frame: true,
    transparent: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.webContents.on('did-finish-load', () => syncCachedStatusesTo(mainWindow));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createOverlayWindow() {
  const { width, height } = getOverlayDimensions();

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setSize(width, height);
    overlayWindow.show();
    return;
  }

  const savedPos = loadJson('overlay-bounds.json', {}) || {};
  const hasSavedPos = Number.isFinite(savedPos.x) && Number.isFinite(savedPos.y);
  const fallbackArea = screen.getPrimaryDisplay().workArea;
  const baseBounds = hasSavedPos
    ? { x: savedPos.x, y: savedPos.y, width, height }
    : {
        x: Math.round(fallbackArea.x + (fallbackArea.width - width) / 2),
        y: fallbackArea.y + 24,
        width,
        height,
      };
  const initBounds = clampBoundsToWorkArea(baseBounds, getActiveWorkArea(baseBounds));

  overlayWindow = new BrowserWindow({
    width: initBounds.width,
    height: initBounds.height,
    minWidth: 100,
    minHeight: 60,
    x: initBounds.x,
    y: initBounds.y,
    icon: ICON_PATH,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    useContentSize: true,
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.platform === 'darwin') {
    overlayWindow.setAlwaysOnTop(true, 'floating');
    overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    overlayWindow.setHasShadow(false);
  } else {
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  overlayWindow.setMinimumSize(100, 60);
  overlayWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), {
    query: { mode: 'overlay' },
  });
  overlayWindow.show();
  overlayWindow.moveTop();

  let moveClampTimer = null;
  let isClampingOverlay = false;
  const persistPosition = () => {
    if (overlayWindow && !overlayWindow.isDestroyed() && !isOverlayFastBig) {
      const [x, y] = overlayWindow.getPosition();
      saveJson('overlay-bounds.json', { x, y, scale: overlayScale });
    }
  };

  const enforceOverlayBounds = (useCursor = false) => {
    if (!overlayWindow || overlayWindow.isDestroyed() || isOverlayFastBig || isClampingOverlay) return;
    const cur = overlayWindow.getBounds();
    const clamped = clampOverlayBounds(cur, useCursor);
    if (clamped.x !== cur.x || clamped.y !== cur.y) {
      isClampingOverlay = true;
      try {
        safeSetBounds(overlayWindow, {
          x: clamped.x,
          y: clamped.y,
          width: cur.width,
          height: cur.height,
        });
      } finally {
        isClampingOverlay = false;
      }
    }
  };

  const clampAfterMove = () => {
    if (!overlayWindow || overlayWindow.isDestroyed() || isOverlayFastBig) return;
    enforceOverlayBounds(false);
    persistPosition();
    emitOverlayZone();
  };

  const snapAfterMove = () => {
    if (!overlayWindow || overlayWindow.isDestroyed() || isOverlayFastBig || isClampingOverlay) return;
    const cur = overlayWindow.getBounds();
    const snapped = snapOverlayToDominantDisplay(cur);
    if (snapped.x !== cur.x || snapped.y !== cur.y) {
      isClampingOverlay = true;
      try {
        safeSetBounds(overlayWindow, {
          x: snapped.x,
          y: snapped.y,
          width: cur.width,
          height: cur.height,
        });
      } finally {
        isClampingOverlay = false;
      }
    }
    persistPosition();
    emitOverlayZone();
  };

  overlayWindow.on('will-move', (event, newBounds) => {
    if (!overlayWindow || overlayWindow.isDestroyed() || isOverlayFastBig || isClampingOverlay) return;
    const cur = overlayWindow.getBounds();
    const candidate = {
      x: Math.round(newBounds.x),
      y: Math.round(newBounds.y),
      width: cur.width,
      height: cur.height,
    };
    const clamped = clampOverlayBounds(candidate, true);
    if (clamped.x !== candidate.x || clamped.y !== candidate.y) {
      event.preventDefault();
      isClampingOverlay = true;
      try {
        safeSetBounds(overlayWindow, clamped);
      } finally {
        isClampingOverlay = false;
      }
    }
  });
  overlayWindow.on('move', () => {
    enforceOverlayBounds(true);
    clearTimeout(moveClampTimer);
    moveClampTimer = setTimeout(clampAfterMove, 120);
  });
  overlayWindow.on('moved', () => {
    clearTimeout(moveClampTimer);
    snapAfterMove();
  });
  overlayWindow.webContents.on('did-finish-load', () => {
    syncCachedStatusesTo(overlayWindow);
    emitOverlayZone();
  });
  overlayWindow.on('close', () => {
    clearTimeout(moveClampTimer);
    persistPosition();
  });
  overlayWindow.on('closed', () => {
    clearTimeout(moveClampTimer);
    isOverlayFastBig = false;
    fastBigPrevBounds = null;
    overlayWindow = null;
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  });
}

function setupCorsHeaders() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    delete headers['access-control-allow-origin'];
    delete headers['Access-Control-Allow-Origin'];
    headers['Access-Control-Allow-Origin'] = ['*'];
    callback({ responseHeaders: headers });
  });
}

function getActiveWorkArea(bounds) {
  if (
    !bounds ||
    !Number.isFinite(bounds.x) ||
    !Number.isFinite(bounds.y) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height)
  ) {
    return screen.getPrimaryDisplay().workArea;
  }
  const cx = Math.round(bounds.x + bounds.width / 2);
  const cy = Math.round(bounds.y + bounds.height / 2);
  return screen.getDisplayNearestPoint({ x: cx, y: cy }).workArea;
}

function snapOverlayToDominantDisplay(bounds) {
  const displays = screen.getAllDisplays();
  let bestDisplay = null;
  let maxArea = 0;

  for (const d of displays) {
    const wa = d.workArea;
    const overlapW = Math.max(
      0,
      Math.min(bounds.x + bounds.width, wa.x + wa.width) - Math.max(bounds.x, wa.x)
    );
    const overlapH = Math.max(
      0,
      Math.min(bounds.y + bounds.height, wa.y + wa.height) - Math.max(bounds.y, wa.y)
    );
    const area = overlapW * overlapH;
    if (area > maxArea) {
      maxArea = area;
      bestDisplay = d;
    }
  }

  if (!bestDisplay) {
    bestDisplay = screen.getDisplayMatching(bounds);
  }

  const wa = bestDisplay.workArea;
  const x =
    bounds.width >= wa.width
      ? wa.x
      : Math.min(Math.max(bounds.x, wa.x), wa.x + wa.width - bounds.width);
  const y =
    bounds.height >= wa.height
      ? wa.y
      : Math.min(Math.max(bounds.y, wa.y), wa.y + wa.height - bounds.height);

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  };
}

function clampOverlayBounds(bounds, useCursor = false) {
  const displays = screen.getAllDisplays();
  const activeDisplay = useCursor
    ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    : screen.getDisplayMatching(bounds);
  const wa = activeDisplay.workArea;
  let x = Math.round(bounds.x);
  let y = Math.round(bounds.y);
  const width = Math.round(bounds.width);
  const height = Math.round(bounds.height);

  const overlapsY = (d) => d.workArea.y < y + height && d.workArea.y + d.workArea.height > y;
  const overlapsX = (d) => d.workArea.x < x + width && d.workArea.x + d.workArea.width > x;

  if (x < wa.x) {
    const leftDisplays = displays.filter(
      (d) =>
        d.id !== activeDisplay.id &&
        d.workArea.x + d.workArea.width <= wa.x + 2 &&
        d.workArea.x < wa.x &&
        overlapsY(d)
    );
    if (leftDisplays.length === 0) {
      x = wa.x;
    } else {
      const minX = Math.min(...leftDisplays.map((d) => d.workArea.x));
      if (x < minX) x = minX;
    }
  }

  if (x + width > wa.x + wa.width) {
    const rightDisplays = displays.filter(
      (d) =>
        d.id !== activeDisplay.id &&
        d.workArea.x >= wa.x + wa.width - 2 &&
        overlapsY(d)
    );
    if (rightDisplays.length === 0) {
      x = Math.max(wa.x, wa.x + wa.width - width);
    } else {
      const maxRight = Math.max(...rightDisplays.map((d) => d.workArea.x + d.workArea.width));
      if (x + width > maxRight) x = Math.max(wa.x, maxRight - width);
    }
  }

  if (y < wa.y) {
    const topDisplays = displays.filter(
      (d) =>
        d.id !== activeDisplay.id &&
        d.workArea.y + d.workArea.height <= wa.y + 2 &&
        d.workArea.y < wa.y &&
        overlapsX(d)
    );
    if (topDisplays.length === 0) {
      y = wa.y;
    } else {
      const minY = Math.min(...topDisplays.map((d) => d.workArea.y));
      if (y < minY) y = minY;
    }
  }

  if (y + height > wa.y + wa.height) {
    const bottomDisplays = displays.filter(
      (d) =>
        d.id !== activeDisplay.id &&
        d.workArea.y >= wa.y + wa.height - 2 &&
        overlapsX(d)
    );
    if (bottomDisplays.length === 0) {
      y = Math.max(wa.y, wa.y + wa.height - height);
    } else {
      const maxBottom = Math.max(...bottomDisplays.map((d) => d.workArea.y + d.workArea.height));
      if (y + height > maxBottom) y = Math.max(wa.y, maxBottom - height);
    }
  }

  return { x: Math.round(x), y: Math.round(y), width, height };
}

function clampBoundsToWorkArea(bounds, workArea) {
  const area = workArea || screen.getPrimaryDisplay().workArea;
  const rawW = Number.isFinite(bounds?.width) ? bounds.width : 280;
  const rawH = Number.isFinite(bounds?.height) ? bounds.height : 250;
  const width = Math.max(100, Math.round(Math.min(rawW, area.width)));
  const height = Math.max(80, Math.round(Math.min(rawH, area.height)));
  const rawX = Number.isFinite(bounds?.x) ? bounds.x : area.x;
  const rawY = Number.isFinite(bounds?.y) ? bounds.y : area.y;
  const x = Math.round(Math.max(area.x, Math.min(rawX, area.x + area.width - width)));
  const y = Math.round(Math.max(area.y, Math.min(rawY, area.y + area.height - height)));
  return { x, y, width, height };
}

function getZoomZone(bounds, workArea) {
  if (!bounds || !workArea || workArea.width <= 0 || workArea.height <= 0) {
    return 'top-left';
  }
  const rx = (bounds.x + bounds.width / 2 - workArea.x) / workArea.width;
  const ry = (bounds.y + bounds.height / 2 - workArea.y) / workArea.height;
  if (rx >= 0.3 && rx <= 0.7 && ry >= 0.3 && ry <= 0.7) {
    return 'center';
  }
  const h = rx < 0.5 ? 'left' : 'right';
  const v = ry < 0.5 ? 'top' : 'bottom';
  return `${v}-${h}`;
}

function computeZonedBounds(oldBounds, newWidth, newHeight, lockedZone = null) {
  const workArea = getActiveWorkArea(oldBounds);
  const zone = lockedZone || getZoomZone(oldBounds, workArea);
  let newX = oldBounds.x;
  let newY = oldBounds.y;

  if (zone === 'top-right') {
    newX = oldBounds.x + oldBounds.width - newWidth;
  } else if (zone === 'bottom-left') {
    newY = oldBounds.y + oldBounds.height - newHeight;
  } else if (zone === 'bottom-right') {
    newX = oldBounds.x + oldBounds.width - newWidth;
    newY = oldBounds.y + oldBounds.height - newHeight;
  } else if (zone === 'center') {
    newX = oldBounds.x + (oldBounds.width - newWidth) / 2;
    newY = oldBounds.y + (oldBounds.height - newHeight) / 2;
  }

  return clampBoundsToWorkArea(
    { x: newX, y: newY, width: newWidth, height: newHeight },
    workArea
  );
}

function emitOverlayZone() {
  if (!overlayWindow || overlayWindow.isDestroyed() || isOverlayFastBig) return;
  const bounds = overlayWindow.getBounds();
  const zone = getZoomZone(bounds, getActiveWorkArea(bounds));
  overlayWindow.webContents.send('overlay:zone-changed', zone);
}

function safeSetBounds(win, next) {
  if (!win || win.isDestroyed() || !next) return;
  if (
    !Number.isFinite(next.x) ||
    !Number.isFinite(next.y) ||
    !Number.isFinite(next.width) ||
    !Number.isFinite(next.height)
  ) {
    return;
  }
  const b = {
    x: Math.round(next.x),
    y: Math.round(next.y),
    width: Math.round(next.width),
    height: Math.round(next.height),
  };
  if (b.width < 100 || b.height < 60) return;
  const cur = win.getBounds();
  if (cur.x === b.x && cur.y === b.y && cur.width === b.width && cur.height === b.height) {
    return;
  }
  if (!win.isResizable()) {
    win.setResizable(true);
  }
  win.setMaximumSize(0, 0);
  win.setBounds(b);
}

function setupIpc() {
  ipcMain.handle('printers:list', () => printers);

  ipcMain.handle('printers:save', (_event, input) => {
    const id = input.id || crypto.randomUUID();
    const allowedTypes = ['bambu', 'anycubic', 'rinkhals'];
    const type = allowedTypes.includes(input.type) ? input.type : 'bambu';
    const record = {
      id,
      name: String(input.name || '').trim() || 'Nyomtató',
      type,
      ip: String(input.ip || '').trim(),
      port: String(input.port || '').trim(),
      accessCode: String(input.accessCode || '').trim(),
      serial: String(input.serial || '').trim(),
      streamUrl: String(input.streamUrl || '').trim(),
      ewelinkDeviceId: String(input.ewelinkDeviceId || '').trim(),
      pinned: Boolean(input.pinned),
    };

    const idx = printers.findIndex((p) => p.id === id);
    const existing = idx >= 0 ? printers[idx] : null;
    const connectionChanged =
      !existing ||
      existing.type !== record.type ||
      existing.ip !== record.ip ||
      (existing.port || '') !== record.port ||
      existing.accessCode !== record.accessCode ||
      existing.serial !== record.serial ||
      existing.streamUrl !== record.streamUrl;

    if (idx >= 0) {
      printers[idx] = record;
    } else {
      printers.push(record);
    }

    saveJson('printers.json', printers);
    if (connectionChanged) {
      startDriver(record);
    }
    broadcast('printers:updated', printers);
    return printers;
  });

  ipcMain.handle('printers:delete', (_event, id) => {
    printers = printers.filter((p) => p.id !== id);
    stopDriver(id);
    statusCache.delete(id);
    frameCache.delete(id);
    saveJson('printers.json', printers);
    broadcast('printers:updated', printers);
    return printers;
  });

  ipcMain.handle('printers:reorder', (_event, orderedIds) => {
    if (!Array.isArray(orderedIds)) return printers;
    const byId = new Map(printers.map((p) => [p.id, p]));
    const next = [];
    for (const id of orderedIds) {
      const item = byId.get(id);
      if (item) {
        next.push(item);
        byId.delete(id);
      }
    }
    for (const rest of byId.values()) {
      next.push(rest);
    }
    printers = next;
    saveJson('printers.json', printers);
    broadcast('printers:updated', printers);
    return printers;
  });

  ipcMain.handle('mode:overlay', () => {
    const pinnedPrinters = printers.filter((p) => p.pinned);
    if (pinnedPrinters.length === 0) return false;
    try {
      createOverlayWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.hide();
      }
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        if (process.platform === 'darwin') {
          overlayWindow.setAlwaysOnTop(true, 'floating');
          overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
          overlayWindow.setHasShadow(false);
        } else {
          overlayWindow.setAlwaysOnTop(true, 'screen-saver');
        }
        overlayWindow.show();
        overlayWindow.moveTop();
      }
      return true;
    } catch (err) {
      console.error('[mode:overlay]', err);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
      }
      return false;
    }
  });

  ipcMain.handle('mode:normal', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    } else {
      createMainWindow();
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      if (process.platform === 'darwin') {
        overlayWindow.setAlwaysOnTop(false);
        overlayWindow.setVisibleOnAllWorkspaces(false);
        overlayWindow.setHasShadow(true);
      }
      overlayWindow.close();
    }
  });

  ipcMain.handle('overlay:get-scale', () => overlayScale);

  ipcMain.handle('overlay:get-zone', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return 'top-left';
    const bounds = overlayWindow.getBounds();
    return getZoomZone(bounds, getActiveWorkArea(bounds));
  });

  ipcMain.handle('overlay:set-scale', (_event, scale) => {
    overlayScale = clampScale(scale);
    const saved = loadJson('overlay-bounds.json', {});
    saveJson('overlay-bounds.json', { ...saved, scale: overlayScale });
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      emitOverlayZone();
    }
    return overlayScale;
  });

  ipcMain.handle('overlay:resize', (_event, { width, height, lockedZone, growOnly }) => {
    if (overlayWindow && !overlayWindow.isDestroyed() && !isOverlayFastBig && width > 0 && height > 0) {
      const oldBounds = overlayWindow.getBounds();
      const workAreaSize = screen.getDisplayMatching(oldBounds).workAreaSize;
      const targetWidth = Math.min(
        growOnly ? Math.max(oldBounds.width, Math.round(width)) : Math.ceil(width),
        workAreaSize.width
      );
      const targetHeight = Math.min(
        growOnly ? Math.max(oldBounds.height, Math.round(height)) : Math.ceil(height),
        workAreaSize.height
      );
      if (growOnly && targetWidth === oldBounds.width && targetHeight === oldBounds.height) {
        return;
      }
      const zoned = computeZonedBounds(
        oldBounds,
        targetWidth,
        targetHeight,
        lockedZone || null
      );
      const nextBounds = clampOverlayBounds(
        {
          x: zoned.x,
          y: zoned.y,
          width: Math.min(zoned.width, workAreaSize.width),
          height: Math.min(zoned.height, workAreaSize.height),
        },
        false
      );
      safeSetBounds(overlayWindow, nextBounds);
      emitOverlayZone();
    }
  });

  ipcMain.handle('overlay:fast-big-start', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return null;
    isOverlayFastBig = true;
    const prevBounds = overlayWindow.getBounds();
    fastBigPrevBounds = prevBounds;
    const workArea = getActiveWorkArea(prevBounds);
    safeSetBounds(overlayWindow, workArea);
    return { prevBounds, workArea };
  });

  ipcMain.handle('overlay:fast-big-end', (_event, prevBounds) => {
    const targetBounds = prevBounds || fastBigPrevBounds;
    fastBigPrevBounds = null;
    isOverlayFastBig = false;
    if (targetBounds && overlayWindow && !overlayWindow.isDestroyed()) {
      const clamped = clampBoundsToWorkArea(targetBounds, getActiveWorkArea(targetBounds));
      safeSetBounds(overlayWindow, clamped);
      emitOverlayZone();
    }
  });

  ipcMain.handle('printer:setLight', async (_event, { id, on }) => {
    const driver = drivers.get(id);
    if (!driver || typeof driver.setLight !== 'function') {
      return { ok: false, detail: 'Driver not found' };
    }
    try {
      return await driver.setLight(Boolean(on));
    } catch (err) {
      return { ok: false, detail: err?.message || 'Light error' };
    }
  });

  ipcMain.handle('printer:checkNow', async (_event, id) => {
    const driver = drivers.get(id);
    if (!driver || typeof driver.checkNow !== 'function') {
      return { ok: false };
    }
    try {
      return await driver.checkNow();
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('refresh-printer', async (_event, printerId) => {
    const printer = printers.find((p) => p.id === printerId);
    if (!printer) return { ok: false };
    const driver = drivers.get(printerId);
    if (!driver) {
      startDriver(printer);
      return { ok: true, online: false };
    }
    if (driver.isConnecting) {
      return { ok: true, connecting: true, online: Boolean(statusCache.get(printerId)?.online) };
    }
    if (typeof driver.checkNow === 'function') {
      try {
        await driver.checkNow();
      } catch {
      }
    }
    return { ok: true, online: Boolean(statusCache.get(printerId)?.online) };
  });

  ipcMain.handle('profiles:export', async (_event, list) => {
    const targetWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const { canceled, filePath } = await dialog.showSaveDialog(targetWin, {
      title: 'Profil exportálása',
      defaultPath: 'printdeck-profile.json',
      filters: [{ name: 'JSON profil', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    const exportPrinters = Array.isArray(list) ? list : printers;
    await fs.promises.writeFile(
      filePath,
      JSON.stringify({ version: 1, printers: exportPrinters }, null, 2),
      'utf8'
    );
    return { ok: true, count: exportPrinters.length };
  });

  ipcMain.handle('profiles:import', async () => {
    const targetWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(targetWin, {
      title: 'Profil importálása',
      properties: ['openFile'],
      filters: [{ name: 'JSON profil', extensions: ['json'] }],
    });
    if (canceled || !filePaths || filePaths.length === 0) return { canceled: true };

    try {
      const raw = await fs.promises.readFile(filePaths[0], 'utf8');
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.printers) ? parsed.printers : null;
      if (!list) return { ok: false, error: 'Érvénytelen profilfájl.' };

      const allowedTypes = ['bambu', 'anycubic', 'rinkhals'];
      let added = 0;
      let skipped = 0;

      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const type = allowedTypes.includes(item.type) ? item.type : null;
        const ip = String(item.ip || '').trim();
        const streamUrl = String(item.streamUrl || '').trim();
        if (!type || (!ip && !streamUrl)) continue;

        const duplicate = printers.some((p) => p.type === type && p.ip === ip);
        if (duplicate) {
          skipped++;
          continue;
        }

        const record = {
          id: crypto.randomUUID(),
          name: String(item.name || '').trim() || 'Nyomtató',
          type,
          ip,
          port: String(item.port || '').trim(),
          accessCode: String(item.accessCode || '').trim(),
          serial: String(item.serial || '').trim(),
          streamUrl,
          ewelinkDeviceId: String(item.ewelinkDeviceId || '').trim(),
          pinned: Boolean(item.pinned),
        };
        printers.push(record);
        startDriver(record);
        added++;
      }

      if (added === 0 && skipped === 0 && list.length > 0) {
        return { ok: false, error: 'Érvénytelen profilfájl.' };
      }

      if (added > 0) {
        saveJson('printers.json', printers);
        broadcast('printers:updated', printers);
      }
      return { ok: true, added, skipped, printers };
    } catch {
      return { ok: false, error: 'Érvénytelen profilfájl.' };
    }
  });

  ipcMain.handle('settings:get', () => appSettings);

  ipcMain.handle('settings:update', (_event, partial) => {
    const prevRefresh = appSettings.refreshIntervalMs;
    const nextAutoRefresh = Number(partial?.autoRefreshSeconds);
    const autoRefreshSeconds = Number.isFinite(nextAutoRefresh)
      ? Math.max(5, Math.min(300, Math.round(nextAutoRefresh)))
      : appSettings.autoRefreshSeconds || 30;
    const next = {
      language: partial?.language === 'hu' ? 'hu' : 'en',
      fastBigZoom: Math.max(110, Math.min(220, Number(partial?.fastBigZoom) || appSettings.fastBigZoom)),
      controlsOpacity: Math.max(40, Math.min(100, Number(partial?.controlsOpacity) || appSettings.controlsOpacity)),
      refreshIntervalMs: [1000, 2000, 5000].includes(Number(partial?.refreshIntervalMs))
        ? Number(partial.refreshIntervalMs)
        : appSettings.refreshIntervalMs,
      autoRefreshSeconds,
    };
    appSettings = next;
    saveJson('settings.json', appSettings);
    broadcast('settings:updated', appSettings);
    if (next.refreshIntervalMs !== prevRefresh) {
      for (const printer of printers) {
        if (printer.type === 'rinkhals') startDriver(printer);
      }
    }
    return appSettings;
  });

  ipcMain.handle('preview:fast-big-update', (_event, zoomPct) => {
    const pct = Math.max(110, Math.min(220, Number(zoomPct) || 160));
    const effective = (pct / 100) * OVERLAY_BASE_SCALE;
    const cardW = Math.round(280 * effective);
    const cardH = Math.round(250 * effective);
    const gap = Math.round(10 * effective);
    const pad = 12;
    const winW = cardW * 2 + gap + pad * 2;
    const winH = cardH + pad * 2;
    const refBounds =
      mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : { x: 0, y: 0, width: 800, height: 600 };
    const workArea = screen.getDisplayMatching(refBounds).workArea;
    const x = Math.round(workArea.x + (workArea.width - winW) / 2);
    const y = Math.round(workArea.y + (workArea.height - winH) / 2);

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:${pad}px;background:transparent;overflow:hidden;font-family:sans-serif;user-select:none;">
      <div style="position:relative;display:flex;gap:${gap}px;align-items:center;">
        ${[0, 1].map(() => `<div style="width:${cardW}px;height:${cardH}px;box-sizing:border-box;border:2px dashed rgba(34,197,94,0.85);border-radius:10px;background:rgba(15,23,42,0.55);display:flex;flex-direction:column;padding:${Math.max(4, Math.round(6 * effective))}px;gap:${Math.max(3, Math.round(5 * effective))}px;">
          <div style="height:${Math.max(6, Math.round(14 * effective))}px;width:55%;border-radius:4px;background:rgba(148,163,184,0.3);"></div>
          <div style="flex:1;border-radius:6px;border:1px dashed rgba(148,163,184,0.4);background:rgba(2,6,23,0.35);"></div>
          <div style="height:${Math.max(4, Math.round(8 * effective))}px;width:100%;border-radius:999px;background:rgba(34,197,94,0.45);"></div>
        </div>`).join('')}
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#f8fafc;font-size:15px;font-weight:700;text-shadow:0 2px 8px rgba(0,0,0,0.85);">Fast Big — ${pct}%</div>
      </div>
    </body></html>`;

    if (!previewWindow || previewWindow.isDestroyed()) {
      previewWindow = new BrowserWindow({
        x,
        y,
        width: winW,
        height: winH,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        focusable: false,
        skipTaskbar: true,
        hasShadow: false,
        resizable: false,
      });
      previewWindow.setIgnoreMouseEvents(true);
      previewWindow.setAlwaysOnTop(true, 'screen-saver');
      previewWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    } else {
      safeSetBounds(previewWindow, { x, y, width: winW, height: winH });
      previewWindow.webContents
        .executeJavaScript(
          `document.body.innerHTML = ${JSON.stringify(
            `<div style="position:relative;display:flex;gap:${gap}px;align-items:center;">${[0, 1]
              .map(
                () =>
                  `<div style="width:${cardW}px;height:${cardH}px;box-sizing:border-box;border:2px dashed rgba(34,197,94,0.85);border-radius:10px;background:rgba(15,23,42,0.55);display:flex;flex-direction:column;padding:${Math.max(4, Math.round(6 * effective))}px;gap:${Math.max(3, Math.round(5 * effective))}px;"><div style="height:${Math.max(6, Math.round(14 * effective))}px;width:55%;border-radius:4px;background:rgba(148,163,184,0.3);"></div><div style="flex:1;border-radius:6px;border:1px dashed rgba(148,163,184,0.4);background:rgba(2,6,23,0.35);"></div><div style="height:${Math.max(4, Math.round(8 * effective))}px;width:100%;border-radius:999px;background:rgba(34,197,94,0.45);"></div></div>`
              )
              .join('')}<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#f8fafc;font-size:15px;font-weight:700;text-shadow:0 2px 8px rgba(0,0,0,0.85);">Fast Big — ${pct}%</div></div>`
          )};`
        )
        .catch(() => {});
    }
  });

  ipcMain.handle('preview:fast-big-hide', () => {
    if (previewWindow && !previewWindow.isDestroyed()) {
      previewWindow.close();
      previewWindow = null;
    }
  });

  ipcMain.handle('error:sync-ui-state', (_event, state) => {
    errorUiState = {
      testErrors: state?.testErrors && typeof state.testErrors === 'object' ? { ...state.testErrors } : {},
      dismissedErrors:
        state?.dismissedErrors && typeof state.dismissedErrors === 'object' ? { ...state.dismissedErrors } : {},
    };
    broadcast('error:ui-state', errorUiState);
  });

  ipcMain.handle('ewelink:getState', () => getEwelinkStatePayload());

  ipcMain.handle('ewelink:login', async (_event, creds) => {
    if (!ewelinkClient) {
      ewelinkClient = new EwelinkClient(null, (auth) => {
        if (auth) saveJson('ewelink.json', auth);
      });
    }
    try {
      await ewelinkClient.login(creds || {});
      saveJson('ewelink.json', ewelinkClient.exportAuth());
      await ewelinkClient.getDevices().catch(() => []);
      const payload = getEwelinkStatePayload();
      broadcast('ewelink:state', payload);
      return { ok: true, state: payload };
    } catch (err) {
      return { ok: false, error: err?.message || 'Sikertelen bejelentkezés' };
    }
  });

  ipcMain.handle('ewelink:logout', () => {
    if (ewelinkClient) {
      ewelinkClient.clearAuth();
    }
    try {
      fs.unlinkSync(getDataPath('ewelink.json'));
    } catch {
    }
    const payload = getEwelinkStatePayload();
    broadcast('ewelink:state', payload);
    return payload;
  });

  ipcMain.handle('ewelink:refresh', async () => {
    if (!ewelinkClient || !ewelinkClient.at) {
      return { ok: false, error: 'Nincs bejelentkezve', state: getEwelinkStatePayload() };
    }
    try {
      await ewelinkClient.getDevices();
      const payload = getEwelinkStatePayload();
      broadcast('ewelink:state', payload);
      return { ok: true, state: payload };
    } catch (err) {
      return { ok: false, error: err?.message || 'Frissítési hiba', state: getEwelinkStatePayload() };
    }
  });

  ipcMain.handle('ewelink:setPower', async (_event, { deviceId, on, outlet = 0 }) => {
    if (!ewelinkClient || !ewelinkClient.at) {
      return { ok: false, error: 'Nincs bejelentkezve' };
    }
    const res = await ewelinkClient.setPower(deviceId, Boolean(on), Number(outlet) || 0);
    const payload = getEwelinkStatePayload();
    broadcast('ewelink:state', payload);
    return { ...res, state: payload };
  });
}

if (gotTheLock) {
  app.on('second-instance', () => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : overlayWindow;
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}

function migrateLegacyUserData() {
  const newDir = app.getPath('userData');
  const appDataDir = app.getPath('appData');
  const configFiles = ['printers.json', 'settings.json', 'overlay-bounds.json', 'ewelink.json'];
  if (fs.existsSync(path.join(newDir, 'printers.json'))) return;

  for (const legacyName of ['printscreen', '3DScreen']) {
    const legacyDir = path.join(appDataDir, legacyName);
    if (legacyDir === newDir || !fs.existsSync(legacyDir)) continue;
    let copiedAny = false;
    for (const file of configFiles) {
      const src = path.join(legacyDir, file);
      const dst = path.join(newDir, file);
      if (fs.existsSync(src) && !fs.existsSync(dst)) {
        try {
          fs.mkdirSync(newDir, { recursive: true });
          fs.copyFileSync(src, dst);
          copiedAny = true;
        } catch {
        }
      }
    }
    if (copiedAny) break;
  }
}

app.whenReady().then(() => {
  if (!gotTheLock) return;
  migrateLegacyUserData();
  setupCorsHeaders();
  setupIpc();

  const savedSettings = loadJson('settings.json', {});
  appSettings = { ...DEFAULT_SETTINGS, ...(savedSettings && typeof savedSettings === 'object' ? savedSettings : {}) };

  const savedOverlay = loadJson('overlay-bounds.json', {});
  overlayScale = clampScale(savedOverlay.scale);

  const loaded = loadJson('printers.json', []);
  printers = Array.isArray(loaded) ? loaded : [];

  const savedEwelink = loadJson('ewelink.json', null);
  ewelinkClient = new EwelinkClient(savedEwelink, (auth) => {
    if (auth) saveJson('ewelink.json', auth);
  });

  createMainWindow();

  setImmediate(() => {
    for (const printer of printers) {
      startDriver(printer);
    }
    if (ewelinkClient.at) {
      refreshEwelinkDevices();
    }
    ewelinkRefreshTimer = setInterval(() => {
      if (ewelinkClient && ewelinkClient.at) {
        refreshEwelinkDevices();
      }
    }, 25000);
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  clearInterval(ewelinkRefreshTimer);
  ewelinkRefreshTimer = null;
  if (previewWindow && !previewWindow.isDestroyed()) {
    previewWindow.close();
    previewWindow = null;
  }
  for (const id of drivers.keys()) {
    stopDriver(id);
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});

app.on('window-all-closed', () => {
  clearInterval(ewelinkRefreshTimer);
  ewelinkRefreshTimer = null;
  if (previewWindow && !previewWindow.isDestroyed()) {
    previewWindow.close();
    previewWindow = null;
  }
  for (const id of drivers.keys()) {
    stopDriver(id);
  }
  app.quit();
});
