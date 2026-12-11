const { app, BrowserWindow, ipcMain, session, screen, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { BambuDriver } = require('./drivers/bambu');
const { AnycubicDriver } = require('./drivers/anycubic');
const { RinkhalsDriver } = require('./drivers/rinkhals');

let mainWindow = null;
let overlayWindow = null;
let previewWindow = null;
let isQuitting = false;
let printers = [];
let overlayScale = 1.0;
const DEFAULT_SETTINGS = {
  language: 'en',
  fastBigZoom: 160,
  controlsOpacity: 80,
  refreshIntervalMs: 2000,
};
let appSettings = { ...DEFAULT_SETTINGS };
const drivers = new Map();
const statusCache = new Map();
const frameCache = new Map();
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');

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

function syncCachedStatusesTo(win) {
  if (!win || win.isDestroyed()) return;
  for (const status of statusCache.values()) {
    win.webContents.send('printer:status', status);
  }
  for (const [id, frame] of frameCache.entries()) {
    win.webContents.send('bambu:frame', { id, frame });
  }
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
    backgroundColor: '#0f172a',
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

  const savedPos = loadJson('overlay-bounds.json', {});

  overlayWindow = new BrowserWindow({
    width,
    height,
    x: typeof savedPos.x === 'number' ? savedPos.x : undefined,
    y: typeof savedPos.y === 'number' ? savedPos.y : undefined,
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
  } else {
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  overlayWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), {
    query: { mode: 'overlay' },
  });

  const persistPosition = () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      const [x, y] = overlayWindow.getPosition();
      saveJson('overlay-bounds.json', { x, y, scale: overlayScale });
    }
  };

  overlayWindow.on('moved', persistPosition);
  overlayWindow.webContents.on('did-finish-load', () => syncCachedStatusesTo(overlayWindow));
  overlayWindow.on('close', persistPosition);
  overlayWindow.on('closed', () => {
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

function safeSetBounds(win, next) {
  if (!win || win.isDestroyed() || !next) return;
  const b = {
    x: Math.round(next.x),
    y: Math.round(next.y),
    width: Math.round(next.width),
    height: Math.round(next.height),
  };
  if (b.width <= 0 || b.height <= 0) return;
  const cur = win.getBounds();
  if (cur.x === b.x && cur.y === b.y && cur.width === b.width && cur.height === b.height) {
    return;
  }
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
    createOverlayWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
    return true;
  });

  ipcMain.handle('mode:normal', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    } else {
      createMainWindow();
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.close();
    }
  });

  ipcMain.handle('overlay:get-scale', () => overlayScale);

  ipcMain.handle('overlay:set-scale', (_event, scale) => {
    overlayScale = clampScale(scale);
    const saved = loadJson('overlay-bounds.json', {});
    saveJson('overlay-bounds.json', { ...saved, scale: overlayScale });
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      const { width, height } = getOverlayDimensions();
      const oldBounds = overlayWindow.getBounds();
      const x = Math.round(oldBounds.x + (oldBounds.width - width) / 2);
      safeSetBounds(overlayWindow, { x, y: oldBounds.y, width, height });
    }
    return overlayScale;
  });

  ipcMain.handle('overlay:resize', (_event, { width, height }) => {
    if (overlayWindow && !overlayWindow.isDestroyed() && width > 0 && height > 0) {
      const w = Math.ceil(width);
      const h = Math.ceil(height);
      const oldBounds = overlayWindow.getBounds();
      const x = Math.round(oldBounds.x + (oldBounds.width - w) / 2);
      safeSetBounds(overlayWindow, { x, y: oldBounds.y, width: w, height: h });
    }
  });

  ipcMain.handle('overlay:fast-big-start', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return null;
    const prevBounds = overlayWindow.getBounds();
    const workArea = screen.getDisplayMatching(prevBounds).workArea;
    safeSetBounds(overlayWindow, workArea);
    return { prevBounds, workArea };
  });

  ipcMain.handle('overlay:fast-big-end', (_event, prevBounds) => {
    safeSetBounds(overlayWindow, prevBounds);
  });

  ipcMain.handle('profiles:export', async (_event, list) => {
    const targetWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const { canceled, filePath } = await dialog.showSaveDialog(targetWin, {
      title: 'Profil exportálása',
      defaultPath: 'printscreen-profile.json',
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
    const next = {
      language: partial?.language === 'hu' ? 'hu' : 'en',
      fastBigZoom: Math.max(110, Math.min(220, Number(partial?.fastBigZoom) || appSettings.fastBigZoom)),
      controlsOpacity: Math.max(40, Math.min(100, Number(partial?.controlsOpacity) || appSettings.controlsOpacity)),
      refreshIntervalMs: [1000, 2000, 5000].includes(Number(partial?.refreshIntervalMs))
        ? Number(partial.refreshIntervalMs)
        : appSettings.refreshIntervalMs,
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
}

app.whenReady().then(() => {
  setupCorsHeaders();
  setupIpc();

  const savedSettings = loadJson('settings.json', {});
  appSettings = { ...DEFAULT_SETTINGS, ...(savedSettings && typeof savedSettings === 'object' ? savedSettings : {}) };

  const savedOverlay = loadJson('overlay-bounds.json', {});
  overlayScale = clampScale(savedOverlay.scale);

  const loaded = loadJson('printers.json', []);
  printers = Array.isArray(loaded) ? loaded : [];
  for (const printer of printers) {
    startDriver(printer);
  }

  createMainWindow();
});

app.on('before-quit', () => {
  isQuitting = true;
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
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
