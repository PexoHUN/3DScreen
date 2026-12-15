const ERROR_TEST_MODE = 'off';

const isOverlay = new URLSearchParams(window.location.search).get('mode') === 'overlay';

const appMain = document.getElementById('app-main');
const printerGrid = document.getElementById('printer-grid');
const emptyState = document.getElementById('empty-state');
const topbar = document.getElementById('topbar');
const overlayControls = document.getElementById('overlay-controls');
const zoomSlider = document.getElementById('zoom-slider');
const zoomValue = document.getElementById('zoom-value');
const fastBigBtn = document.getElementById('fast-big-btn');
const exitOverlayBtn = document.getElementById('exit-overlay-btn');
const addBtn = document.getElementById('add-btn');
const profilesBtn = document.getElementById('profiles-btn');
const settingsBtn = document.getElementById('settings-btn');
const overlayBtn = document.getElementById('overlay-btn');
const autoRefreshBadge = document.getElementById('auto-refresh-badge');
const autoRefreshSecondsEl = document.getElementById('auto-refresh-seconds');

const profilesModalBackdrop = document.getElementById('profiles-modal-backdrop');
const profilesCloseBtn = document.getElementById('profiles-close-btn');
const exportProfileBtn = document.getElementById('export-profile-btn');
const importProfileBtn = document.getElementById('import-profile-btn');
const profilesStatus = document.getElementById('profiles-status');

const settingsModalBackdrop = document.getElementById('settings-modal-backdrop');
const settingsCloseBtn = document.getElementById('settings-close-btn');
const settingLanguage = document.getElementById('setting-language');
const settingFastBig = document.getElementById('setting-fast-big');
const settingFastBigVal = document.getElementById('setting-fast-big-val');
const settingOpacity = document.getElementById('setting-opacity');
const settingOpacityVal = document.getElementById('setting-opacity-val');
const settingRefresh = document.getElementById('setting-refresh');
const refreshIntervalInput = document.getElementById('refresh-interval-input');

const deleteModalBackdrop = document.getElementById('delete-modal-backdrop');
const deleteCloseBtn = document.getElementById('delete-close-btn');
const deleteConfirmMsg = document.getElementById('delete-confirm-msg');
const deleteCancelBtn = document.getElementById('delete-cancel-btn');
const deleteConfirmBtn = document.getElementById('delete-confirm-btn');

const modalBackdrop = document.getElementById('modal-backdrop');
const modalTitle = document.getElementById('modal-title');
const printerForm = document.getElementById('printer-form');
const fieldId = document.getElementById('field-id');
const fieldType = document.getElementById('field-type');
const fieldName = document.getElementById('field-name');
const fieldIp = document.getElementById('field-ip');
const fieldPort = document.getElementById('field-port');
const fieldAccessCode = document.getElementById('field-access-code');
const fieldSerial = document.getElementById('field-serial');
const fieldStreamUrl = document.getElementById('field-stream-url');
const fieldEwelinkDevice = document.getElementById('field-ewelink-device');
const bambuFields = document.getElementById('bambu-fields');
const rinkhalsFields = document.getElementById('rinkhals-fields');
const anycubicFields = document.getElementById('anycubic-fields');
const cancelBtn = document.getElementById('cancel-btn');

const ewelinkSidebar = document.getElementById('ewelink-sidebar');
const ewelinkSidebarToggle = document.getElementById('ewelink-sidebar-toggle');
const ewelinkLoggedOut = document.getElementById('ewelink-logged-out');
const ewelinkLoggedIn = document.getElementById('ewelink-logged-in');
const ewelinkRegion = document.getElementById('ewelink-region');
const ewelinkEmail = document.getElementById('ewelink-email');
const ewelinkPassword = document.getElementById('ewelink-password');
const ewelinkLoginBtn = document.getElementById('ewelink-login-btn');
const ewelinkError = document.getElementById('ewelink-error');
const ewelinkEmailLabel = document.getElementById('ewelink-email-label');
const ewelinkEditBtn = document.getElementById('ewelink-edit-btn');
const ewelinkRefreshBtn = document.getElementById('ewelink-refresh-btn');
const ewelinkLogoutBtn = document.getElementById('ewelink-logout-btn');
const ewelinkDeviceList = document.getElementById('ewelink-device-list');

const OVERLAY_BASE_SCALE = 0.8;

let printers = [];
let overlayScale = 1.0;
let isDraggingZoom = false;
let isFastBig = false;
let currentZone = 'top-left';
let lockedDragZone = null;
let pendingZone = null;
let draggedPrinterId = null;
let pendingDeletePrinterId = null;
let appSettings = {
  language: 'en',
  fastBigZoom: 160,
  controlsOpacity: 80,
  refreshIntervalMs: 2000,
  autoRefreshSeconds: 30,
};
const statuses = new Map();
const frames = new Map();
const flvPlayers = new Map();
const cameraStreamFailed = new Set();
const refreshingPrinters = new Set();
const cameraStreamReloaders = new Map();
let autoRefreshSeconds = (() => {
  const saved = Number(localStorage.getItem('printdeck_refresh_interval'));
  return Number.isFinite(saved) && saved >= 5 && saved <= 300 ? Math.round(saved) : 30;
})();
let refreshCountdown = autoRefreshSeconds;
let autoRefreshTimer = null;
let ewelinkState = { loggedIn: false, email: '', region: 'eu', devices: [] };
let ewelinkEditMode = false;
let isClosingEdit = false;
let ewelinkJustToggledEdit = false;
let lastPoppedEwelinkId = null;
let ewelinkPinnedIds = [];
try {
  const savedPins = JSON.parse(localStorage.getItem('ewelinkPinnedIds') || '[]');
  if (Array.isArray(savedPins)) {
    ewelinkPinnedIds = savedPins.map(String);
  }
} catch {
}
const testErrors = new Map();
const dismissedErrors = new Map();
const offlineSinceMap = new Map();
const pinGraceMap = new Map();
const pendingUnpinIds = new Set();
const appStartTime = Date.now();
const STARTUP_GRACE_MS = 6000;
const OFFLINE_UNPIN_MS = 3000;
const lastFastCheckAt = new Map();
let fastCheckCanvas = null;
let fastCheckCtx = null;

function hasLiveNonBlackFrame(mediaEl, allowTaintedTrue = false) {
  if (!mediaEl) return false;
  if (mediaEl.tagName === 'VIDEO') {
    if (mediaEl.readyState < 2 || mediaEl.videoWidth <= 0 || mediaEl.videoHeight <= 0) {
      return false;
    }
  } else {
    if (
      mediaEl.classList.contains('hidden') ||
      !mediaEl.complete ||
      mediaEl.naturalWidth <= 0 ||
      mediaEl.naturalHeight <= 0
    ) {
      return false;
    }
  }
  try {
    if (!fastCheckCanvas) {
      fastCheckCanvas = document.createElement('canvas');
      fastCheckCanvas.width = 16;
      fastCheckCanvas.height = 9;
      fastCheckCtx = fastCheckCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!fastCheckCtx) return false;
    fastCheckCtx.drawImage(mediaEl, 0, 0, 16, 9);
    const data = fastCheckCtx.getImageData(0, 0, 16, 9).data;
    let sum = 0;
    const pixels = 16 * 9;
    for (let i = 0; i < data.length; i += 4) {
      sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
    }
    return sum / pixels > 8;
  } catch {
    return Boolean(allowTaintedTrue);
  }
}

function maybeTriggerFastCheck(printer, mediaEl, fromMediaEvent = false) {
  if (!printer || statuses.get(printer.id)?.online) return;
  const now = Date.now();
  if (now - (lastFastCheckAt.get(printer.id) || 0) < 4000) return;
  if (!hasLiveNonBlackFrame(mediaEl, fromMediaEvent)) return;
  lastFastCheckAt.set(printer.id, now);
  window.api.checkPrinterNow(printer.id).catch(() => {});
}

function syncErrorUiStateToMain() {
  window.api.syncErrorUiState({
    testErrors: Object.fromEntries(testErrors),
    dismissedErrors: Object.fromEntries(dismissedErrors),
  });
}

window.__testPrinterError = (printerId, message) => {
  if (!printerId) return;
  const text = message ? String(message).trim() : '';
  if (text) {
    testErrors.set(printerId, text);
  } else {
    testErrors.delete(printerId);
  }
  syncErrorUiStateToMain();
  updateCardStatus(printerId);
};

function triggerOneShotClass(el, cls, ms = 420) {
  if (!el) return;
  el.classList.remove('anim-light-on', 'anim-light-off', 'anim-power-on', 'anim-power-off', 'ew-flash');
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}

if (!isOverlay) {
  let wasHidden = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      wasHidden = true;
    } else if (wasHidden && appMain) {
      wasHidden = false;
      appMain.classList.remove('mode-restore-anim');
      void appMain.offsetWidth;
      appMain.classList.add('mode-restore-anim');
      setTimeout(() => appMain.classList.remove('mode-restore-anim'), 340);
    }
  });
}

if (isOverlay) {
  document.documentElement.classList.add('overlay-mode');
  document.body.classList.add('overlay-mode');
  topbar.classList.add('hidden');
  overlayControls.classList.remove('hidden');
  document.addEventListener('selectstart', (e) => e.preventDefault());
  document.addEventListener('dragstart', (e) => e.preventDefault());
}

const nextFrame = () =>
  new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

let resizeRafId = null;
let pendingResize = null;
let lastSentSize = { w: 0, h: 0, growOnly: false };

function sendOverlayResize(w, h, growOnly = false) {
  const cw = Math.ceil(w);
  const ch = Math.ceil(h);
  if (cw <= 0 || ch <= 0) return;
  if (lastSentSize.w === cw && lastSentSize.h === ch && lastSentSize.growOnly === growOnly) return;
  pendingResize = { w: cw, h: ch, growOnly };
  if (resizeRafId !== null) return;
  resizeRafId = requestAnimationFrame(() => {
    resizeRafId = null;
    if (!pendingResize) return;
    const { w: nw, h: nh, growOnly: ng } = pendingResize;
    pendingResize = null;
    if (lastSentSize.w === nw && lastSentSize.h === nh && lastSentSize.growOnly === ng) return;
    lastSentSize = { w: nw, h: nh, growOnly: ng };
    window.api.resizeOverlay(nw, nh, lockedDragZone, ng);
  });
}

function syncOverlayWindowSize(allowShrink = true) {
  if (!isOverlay || isFastBig) return;
  const pad = 2;
  const bottomMargin = 3;
  const rightMargin = 4;
  const gap = 6;
  const scale = overlayScale * OVERLAY_BASE_SCALE;
  const rect = printerGrid.getBoundingClientRect();
  const gridW = Math.max(rect.width, (printerGrid.scrollWidth || 0) * scale);
  const gridH = Math.max(rect.height, (printerGrid.scrollHeight || 0) * scale);
  const controlsRect = overlayControls.getBoundingClientRect();
  const controlsW = Math.max(overlayControls.scrollWidth || 0, controlsRect.width || 0);
  const controlsH = Math.max(overlayControls.offsetHeight || 0, controlsRect.height || 0);
  const cards = printerGrid.querySelectorAll('.printer-card');
  let maxCardBottom = 0;
  let maxCardRight = 0;
  for (const card of cards) {
    const cRect = card.getBoundingClientRect();
    if (cRect.bottom > maxCardBottom) maxCardBottom = cRect.bottom;
    if (cRect.right > maxCardRight) maxCardRight = cRect.right;
  }
  const visualH = maxCardBottom > 0 ? maxCardBottom : pad + controlsH + gap + gridH;
  const visualW = Math.max(gridW, controlsW, currentZone.endsWith('left') ? maxCardRight : 0);
  if (gridW > 0 && gridH > 0) {
    if (!allowShrink) {
      const neededW = Math.ceil(visualW + 12);
      const neededH = Math.ceil(visualH + 12);
      sendOverlayResize(neededW, neededH, true);
      return;
    }
    const neededW = Math.ceil(visualW + rightMargin);
    const neededH = Math.ceil(visualH + bottomMargin);
    sendOverlayResize(neededW, neededH, false);
  }
}

function getTransformOriginForZone(zone) {
  if (isDraggingZoom && zone.startsWith('bottom')) {
    return zone === 'bottom-right' ? 'bottom right' : 'bottom left';
  }
  if (zone === 'top-left' || zone === 'bottom-left') return 'top left';
  if (zone === 'top-right' || zone === 'bottom-right') return 'top right';
  return 'top center';
}

function applyZoneClasses(zone) {
  currentZone = zone || 'top-left';
  if (!isOverlay) return;
  appMain.classList.remove('align-left', 'align-right', 'align-center', 'anchor-bottom', 'anchor-top');
  if (currentZone.endsWith('left')) appMain.classList.add('align-left');
  else if (currentZone.endsWith('right')) appMain.classList.add('align-right');
  else appMain.classList.add('align-center');
  appMain.classList.add(currentZone.startsWith('bottom') ? 'anchor-bottom' : 'anchor-top');
  if (!isFastBig) {
    printerGrid.style.transformOrigin = getTransformOriginForZone(currentZone);
  }
}

function updateControlsCompactState(pct) {
  overlayControls.classList.toggle('compact', pct <= 70);
  overlayControls.classList.toggle('ultra-compact', pct <= 55);
}

function applySettingsToUI(settings) {
  appSettings = { ...appSettings, ...settings };
  if (Number.isFinite(Number(appSettings.autoRefreshSeconds))) {
    const clamped = Math.max(5, Math.min(300, Math.round(Number(appSettings.autoRefreshSeconds))));
    if (clamped !== autoRefreshSeconds) {
      autoRefreshSeconds = clamped;
      refreshCountdown = autoRefreshSeconds;
      updateCountdownDisplay();
    }
    try {
      localStorage.setItem('printdeck_refresh_interval', String(autoRefreshSeconds));
    } catch {
    }
  }
  window.I18N.setLang(appSettings.language);
  window.I18N.applyTranslations(document);
  document.documentElement.style.setProperty(
    '--controls-opacity',
    String((appSettings.controlsOpacity || 80) / 100)
  );
  fastBigBtn.title = window.I18N.t('fastBigTooltip', { pct: appSettings.fastBigZoom });
  updateTypeFields();
  renderPrinters();
}

function applyOverlayScale(scale, allowShrink = true) {
  overlayScale = scale;
  if (!isOverlay) return;
  const effectiveScale = scale * OVERLAY_BASE_SCALE;
  printerGrid.style.transform = `scale(${effectiveScale})`;
  printerGrid.style.transformOrigin = getTransformOriginForZone(currentZone);
  const pct = Math.round(scale * 100);
  zoomSlider.value = String(pct);
  zoomValue.textContent = `${pct}%`;
  requestAnimationFrame(() => syncOverlayWindowSize(allowShrink));
}

async function changeOverlayScale(nextScale) {
  const updated = await window.api.setOverlayScale(nextScale);
  applyOverlayScale(updated);
}

function getVisiblePrinters() {
  return isOverlay ? printers.filter((p) => p.pinned) : printers;
}

function destroyAllFlvPlayers() {
  for (const player of flvPlayers.values()) {
    try {
      player.pause();
      player.unload();
      player.detachMediaElement();
      player.destroy();
    } catch {
      // Ignore cleanup errors
    }
  }
  flvPlayers.clear();
}

function withCacheBust(url) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${Date.now()}`;
}

function updateCountdownDisplay() {
  if (autoRefreshSecondsEl) {
    autoRefreshSecondsEl.textContent = `${refreshCountdown}s`;
  }
}

function updateCardRefreshButton(id) {
  const card = printerGrid.querySelector(`[data-printer-id="${id}"]`);
  if (!card) return;
  const overlay = card.querySelector('.camera-refresh-overlay');
  if (!overlay) return;
  const placeholder = card.querySelector('.feed-placeholder');
  const status = statuses.get(id);
  const isOffline = !Boolean(status?.online);
  const camFailed = cameraStreamFailed.has(id);
  const isLoading = refreshingPrinters.has(id);
  const shouldShow = isOffline || camFailed || isLoading;
  overlay.classList.toggle('hidden', !shouldShow);
  overlay.classList.toggle(
    'has-placeholder-text',
    Boolean(placeholder && !placeholder.classList.contains('hidden'))
  );
}

async function refreshSinglePrinter(printer) {
  if (!printer || refreshingPrinters.has(printer.id)) return;
  refreshingPrinters.add(printer.id);
  const card = printerGrid.querySelector(`[data-printer-id="${printer.id}"]`);
  const btn = card ? card.querySelector('.camera-refresh-btn') : null;
  const label = btn ? btn.querySelector('.camera-refresh-label') : null;

  if (btn) {
    btn.classList.add('is-loading');
    btn.disabled = true;
  }
  if (label) {
    label.textContent = 'Ellenőrzés...';
  }
  updateCardRefreshButton(printer.id);

  try {
    const reloadCam = cameraStreamReloaders.get(printer.id);
    if (typeof reloadCam === 'function') {
      reloadCam();
    }
    await Promise.race([
      window.api.refreshPrinter(printer.id).catch(() => ({ ok: false })),
      new Promise((resolve) => setTimeout(resolve, 4500)),
    ]);
  } finally {
    refreshingPrinters.delete(printer.id);
    const currentCard = printerGrid.querySelector(`[data-printer-id="${printer.id}"]`);
    const currentBtn = currentCard ? currentCard.querySelector('.camera-refresh-btn') : null;
    const currentLabel = currentBtn ? currentBtn.querySelector('.camera-refresh-label') : null;
    if (currentBtn) {
      currentBtn.classList.remove('is-loading');
      currentBtn.disabled = false;
    }
    if (currentLabel) {
      currentLabel.textContent = 'Refresh';
    }
    updateCardRefreshButton(printer.id);
  }
}

async function triggerAutoRefreshOfflinePrinters() {
  if (autoRefreshBadge) autoRefreshBadge.classList.add('is-refreshing');
  try {
    const targets = printers.filter((p) => {
      const isOffline = !Boolean(statuses.get(p.id)?.online);
      const camFailed = cameraStreamFailed.has(p.id);
      return isOffline || camFailed;
    });
    await Promise.allSettled(targets.map((p) => refreshSinglePrinter(p)));
  } finally {
    if (autoRefreshBadge) {
      setTimeout(() => autoRefreshBadge.classList.remove('is-refreshing'), 400);
    }
  }
}

function startAutoRefreshTimer() {
  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  refreshCountdown = autoRefreshSeconds;
  updateCountdownDisplay();
  autoRefreshTimer = setInterval(() => {
    refreshCountdown -= 1;
    if (refreshCountdown <= 0) {
      refreshCountdown = autoRefreshSeconds;
      updateCountdownDisplay();
      triggerAutoRefreshOfflinePrinters();
    } else {
      updateCountdownDisplay();
    }
  }, 1000);
}

function attachFlvPlayer(printer, videoEl, placeholderEl, bustCache = false) {
  if (!window.mpegts || !window.mpegts.isSupported()) {
    placeholderEl.textContent = 'FLV nem támogatott';
    cameraStreamFailed.add(printer.id);
    updateCardRefreshButton(printer.id);
    return;
  }

  const prevPlayer = flvPlayers.get(printer.id);
  if (prevPlayer) {
    try {
      prevPlayer.pause();
      prevPlayer.unload();
      prevPlayer.detachMediaElement();
      prevPlayer.destroy();
    } catch {
    }
    flvPlayers.delete(printer.id);
  }

  const baseUrl =
    printer.streamUrl && printer.streamUrl.trim()
      ? printer.streamUrl.trim()
      : `http://${printer.ip}:18088/flv`;
  const url = bustCache ? withCacheBust(baseUrl) : baseUrl;

  const player = window.mpegts.createPlayer(
    { type: 'flv', isLive: true, url },
    { enableWorker: false, liveBufferLatencyChasing: true }
  );

  player.attachMediaElement(videoEl);
  player.load();
  player.play().catch(() => {});

  player.on(window.mpegts.Events.ERROR, () => {
    placeholderEl.classList.remove('hidden');
    placeholderEl.textContent = window.I18N.t('streamOffline');
    cameraStreamFailed.add(printer.id);
    updateCardRefreshButton(printer.id);
  });

  flvPlayers.set(printer.id, player);
}

function cleanFilename(raw) {
  if (!raw) return '';
  const base = String(raw).split(/[\\/]/).pop() || '';
  return base.replace(/\.(gcode|3mf)$/i, '');
}

function formatRemainingTime(totalMinutes) {
  if (typeof totalMinutes !== 'number' || !Number.isFinite(totalMinutes) || totalMinutes <= 0) {
    return '';
  }
  const mins = Math.round(totalMinutes);
  if (mins <= 0) return '';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins === 0 ? `${hours}h` : `${hours}h ${remMins}m`;
}

function formatTelemetry(status) {
  const pct = typeof status?.percent === 'number' ? Math.max(0, Math.min(100, status.percent)) : 0;
  const hasPct = typeof status?.percent === 'number';
  const layerText =
    typeof status?.layer === 'number' && typeof status?.totalLayers === 'number'
      ? `${window.I18N.t('layerPrefix')} ${status.layer}/${status.totalLayers}`
      : '';
  const formattedRem = formatRemainingTime(status?.remainingMin);
  const remText = formattedRem ? `- ${formattedRem}` : '';
  const parts = [layerText, remText].filter(Boolean);
  let metaLabel = parts.join('   ');
  if (!metaLabel) {
    metaLabel =
      status?.state === 'standby' || status?.state === 'IDLE' ? window.I18N.t('idle') : '-';
  }

  return {
    pct,
    pctLabel: hasPct ? `${pct}%` : '--%',
    filename: cleanFilename(status?.filename),
    metaLabel,
  };
}

function updateCardStatus(id) {
  const card = printerGrid.querySelector(`[data-printer-id="${id}"]`);
  if (!card) return;

  const status = statuses.get(id);
  const isOnline = Boolean(status?.online);
  const rawState = String(status?.state || '').toUpperCase();
  card.classList.toggle('is-printing', isOnline && (rawState === 'RUNNING' || rawState === 'PRINTING'));
  const dot = card.querySelector('.status-dot');
  if (dot) {
    dot.classList.toggle('online', isOnline);
  }

  const powerBadge = card.querySelector('.printer-power-badge');
  if (powerBadge) {
    powerBadge.classList.toggle('online', isOnline);
    powerBadge.classList.toggle('offline', !isOnline);
    powerBadge.textContent = isOnline ? 'ON' : 'OFF';
  }

  const lightBtn = card.querySelector('.light-btn');
  if (lightBtn) {
    const isLightOn = Boolean(status?.lightOn);
    lightBtn.disabled = !isOnline;
    lightBtn.classList.toggle('light-on', isLightOn);
    lightBtn.title = isLightOn ? 'Kamralámpa: BE' : 'Kamralámpa: KI';
  }

  const powerPlugBtn = card.querySelector('.power-plug-btn');
  if (powerPlugBtn) {
    const devId = powerPlugBtn.dataset.ewelinkId;
    const dev = (ewelinkState.devices || []).find((d) => d.id === devId);
    const isPlugOnline = Boolean(dev && dev.online);
    const isPlugOn = Boolean(dev && dev.isOn);
    powerPlugBtn.disabled = !isPlugOnline;
    powerPlugBtn.classList.toggle('power-on', isPlugOn);
    powerPlugBtn.classList.toggle('power-off', !isPlugOn);
    powerPlugBtn.title = dev
      ? `${dev.name}: ${dev.online ? (dev.isOn ? 'BE' : 'KI') : 'Offline'}`
      : 'eWeLink eszköz nem található';
  }

  const pinBtn = card.querySelector('.pin-btn');
  if (pinBtn) {
    pinBtn.disabled = !isOnline;
  }

  const testErrBtn = card.querySelector('.test-error-btn');
  if (testErrBtn) {
    testErrBtn.classList.toggle('test-error-active', testErrors.has(id));
  }

  const telemetryBox = card.querySelector('.telemetry-box');
  if (telemetryBox) {
    const { pct, pctLabel, filename, metaLabel } = formatTelemetry(status);
    telemetryBox.querySelector('.telemetry-percent').textContent = pctLabel;
    const fnEl = telemetryBox.querySelector('.telemetry-filename');
    if (fnEl) {
      fnEl.textContent = filename;
      fnEl.title = filename;
    }
    telemetryBox.querySelector('.telemetry-meta').textContent = metaLabel;
    telemetryBox.querySelector('.progress-fill').style.width = `${pct}%`;
  }

  const driverError = status?.error || null;
  if (!driverError) {
    dismissedErrors.delete(id);
  }
  const activeDriverError =
    driverError && dismissedErrors.get(id) !== driverError ? driverError : null;
  const errorMsg = testErrors.get(id) || activeDriverError || null;
  card.classList.toggle('has-error', Boolean(errorMsg));
  const errorBanner = card.querySelector('.printer-error-banner');
  if (errorBanner) {
    const errorTextEl = errorBanner.querySelector('.printer-error-text');
    if (!isOverlay && errorMsg) {
      if (errorTextEl) errorTextEl.textContent = errorMsg;
      errorBanner.title = errorMsg;
      errorBanner.classList.remove('hidden');
    } else {
      if (errorTextEl) errorTextEl.textContent = '';
      errorBanner.title = '';
      errorBanner.classList.add('hidden');
    }
  }
  updateCardRefreshButton(id);
}

function updateOverlayButtonState() {
  if (isOverlay || !overlayBtn) return;
  const hasPinned = printers.some((p) => p.pinned);
  overlayBtn.disabled = !hasPinned;
  overlayBtn.title = hasPinned ? '' : 'Pinelj legalább 1 nyomtatót';
}

function renderPrinters() {
  destroyAllFlvPlayers();
  cameraStreamReloaders.clear();
  printerGrid.innerHTML = '';
  updateOverlayButtonState();

  const list = getVisiblePrinters();
  emptyState.classList.toggle('hidden', isOverlay || list.length > 0);

  for (const printer of list) {
    const card = document.createElement('article');
    card.className = 'printer-card';
    card.dataset.printerId = printer.id;

    const header = document.createElement('div');
    header.className = 'card-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'card-title-wrap';

    const dot = document.createElement('span');
    dot.className = 'status-dot';

    const title = document.createElement('span');
    title.className = 'card-title';
    title.textContent = printer.name;

    if (!isOverlay) {
      const powerBadge = document.createElement('span');
      powerBadge.className = 'printer-power-badge offline';
      powerBadge.textContent = 'OFF';
      titleWrap.append(dot, title, powerBadge);
    } else {
      titleWrap.append(dot, title);
    }
    header.appendChild(titleWrap);

    if (!isOverlay) {
      const actions = document.createElement('div');
      actions.className = 'card-actions';

      if (ERROR_TEST_MODE === 'on') {
        const testErrBtn = document.createElement('button');
        testErrBtn.type = 'button';
        testErrBtn.className = `icon-btn test-error-btn${testErrors.has(printer.id) ? ' test-error-active' : ''}`;
        testErrBtn.textContent = 'Teszt hiba';
        testErrBtn.addEventListener('click', () => {
          if (testErrors.has(printer.id)) {
            testErrors.delete(printer.id);
          } else {
            testErrors.set(printer.id, 'Teszt nyomtatóhiba: Hőmérséklet / kommunikációs hiba');
          }
          syncErrorUiStateToMain();
          updateCardStatus(printer.id);
        });
        actions.appendChild(testErrBtn);
      }

      const isLightOn = Boolean(statuses.get(printer.id)?.lightOn);
      const lightBtn = document.createElement('button');
      lightBtn.type = 'button';
      lightBtn.className = `icon-btn light-btn${isLightOn ? ' light-on' : ''}`;
      lightBtn.textContent = '💡';
      lightBtn.title = isLightOn ? 'Kamralámpa: BE' : 'Kamralámpa: KI';
      lightBtn.disabled = !statuses.get(printer.id)?.online;
      lightBtn.addEventListener('click', async () => {
        if (lightBtn.disabled) return;
        const wasOn = Boolean(statuses.get(printer.id)?.lightOn);
        const nextOn = !wasOn;
        lightBtn.disabled = true;
        try {
          const res = await window.api.setPrinterLight(printer.id, nextOn);
          if (res?.ok) {
            triggerOneShotClass(lightBtn, nextOn ? 'anim-light-on' : 'anim-light-off');
          } else {
            console.warn('[Light]', printer.name, res?.detail || 'Light command failed');
            lightBtn.classList.toggle('light-on', wasOn);
            lightBtn.title = wasOn ? 'Kamralámpa: BE' : 'Kamralámpa: KI';
          }
        } catch (err) {
          console.warn('[Light]', printer.name, err?.message || 'Light IPC error');
          lightBtn.classList.toggle('light-on', wasOn);
          lightBtn.title = wasOn ? 'Kamralámpa: BE' : 'Kamralámpa: KI';
        } finally {
          lightBtn.disabled = !statuses.get(printer.id)?.online;
        }
      });

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `icon-btn pin-btn${printer.pinned ? ' pinned' : ''}`;
      pinBtn.textContent = printer.pinned ? window.I18N.t('pinned') : window.I18N.t('pin');
      pinBtn.title = window.I18N.t('pinTooltip');
      pinBtn.disabled = !statuses.get(printer.id)?.online;
      pinBtn.addEventListener('click', () => {
        if (pinBtn.disabled) return;
        window.api.savePrinter({ ...printer, pinned: !printer.pinned });
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'icon-btn';
      editBtn.textContent = '✎';
      editBtn.title = window.I18N.t('edit');
      editBtn.addEventListener('click', () => openModal(printer));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn danger';
      delBtn.textContent = '🗑';
      delBtn.title = window.I18N.t('delete');
      delBtn.addEventListener('click', () => openDeleteModal(printer));

      actions.append(lightBtn);

      if (printer.ewelinkDeviceId) {
        const powerPlugBtn = document.createElement('button');
        powerPlugBtn.type = 'button';
        powerPlugBtn.className = 'icon-btn power-plug-btn';
        powerPlugBtn.dataset.ewelinkId = printer.ewelinkDeviceId;
        powerPlugBtn.textContent = '⏻';
        powerPlugBtn.addEventListener('click', async () => {
          if (powerPlugBtn.disabled) return;
          const dev = (ewelinkState.devices || []).find((d) => d.id === printer.ewelinkDeviceId);
          if (!dev || !dev.online) return;
          const wasOn = Boolean(dev.isOn);
          const curStatus = statuses.get(printer.id);
          const rawState = String(curStatus?.state || '').toUpperCase();
          if (wasOn && (rawState === 'RUNNING' || rawState === 'PRINTING')) {
            if (!window.confirm('A nyomtató épp nyomtat! Biztosan áramtalanítod?')) {
              return;
            }
          }
          powerPlugBtn.disabled = true;
          try {
            const res = await window.api.setEwelinkPower(printer.ewelinkDeviceId, !wasOn);
            if (res?.ok) {
              triggerOneShotClass(powerPlugBtn, !wasOn ? 'anim-power-on' : 'anim-power-off');
            }
            if (res?.state) {
              applyEwelinkState(res.state);
            }
          } finally {
            updateCardStatus(printer.id);
          }
        });
        actions.append(powerPlugBtn);
      }

      actions.append(pinBtn, editBtn, delBtn);
      header.appendChild(actions);

      card.draggable = true;
      card.addEventListener('dragstart', (e) => {
        if (e.target.closest('button')) {
          e.preventDefault();
          return;
        }
        draggedPrinterId = printer.id;
        card.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', printer.id);
        }
      });
      card.addEventListener('dragover', (e) => {
        if (!draggedPrinterId || draggedPrinterId === printer.id) return;
        e.preventDefault();
        const rect = card.getBoundingClientRect();
        const isLeft = e.clientX < rect.left + rect.width / 2;
        card.classList.toggle('drag-over-left', isLeft);
        card.classList.toggle('drag-over-right', !isLeft);
      });
      card.addEventListener('dragleave', () => {
        card.classList.remove('drag-over-left', 'drag-over-right');
      });
      card.addEventListener('dragend', () => {
        draggedPrinterId = null;
        for (const c of printerGrid.querySelectorAll('.printer-card')) {
          c.classList.remove('dragging', 'drag-over-left', 'drag-over-right');
        }
      });
      card.addEventListener('drop', async (e) => {
        e.preventDefault();
        const targetId = printer.id;
        const fromId = draggedPrinterId;
        const isLeft = card.classList.contains('drag-over-left');
        card.classList.remove('drag-over-left', 'drag-over-right');
        if (!fromId || fromId === targetId) return;

        const fromIdx = printers.findIndex((p) => p.id === fromId);
        let toIdx = printers.findIndex((p) => p.id === targetId);
        if (fromIdx < 0 || toIdx < 0) return;

        const [moved] = printers.splice(fromIdx, 1);
        toIdx = printers.findIndex((p) => p.id === targetId);
        printers.splice(isLeft ? toIdx : toIdx + 1, 0, moved);
        renderPrinters();
        await window.api.reorderPrinters(printers.map((p) => p.id));
      });
    }

    const videoWrap = document.createElement('div');
    videoWrap.className = 'video-wrap';

    const placeholder = document.createElement('div');
    placeholder.className = 'feed-placeholder';
    placeholder.textContent = window.I18N.t('connectingCam');

    if (printer.type === 'bambu') {
      const img = document.createElement('img');
      img.className = 'video-feed hidden';
      img.alt = printer.name;
      img.draggable = false;
      img.addEventListener('load', () => {
        cameraStreamFailed.delete(printer.id);
        updateCardRefreshButton(printer.id);
        maybeTriggerFastCheck(printer, img, true);
        if (isOverlay) requestAnimationFrame(() => syncOverlayWindowSize(true));
      });
      const cachedFrame = frames.get(printer.id);
      if (cachedFrame) {
        img.src = `data:image/jpeg;base64,${cachedFrame}`;
        img.classList.remove('hidden');
        placeholder.classList.add('hidden');
      }
      videoWrap.append(img, placeholder);
    } else if (printer.type === 'rinkhals') {
      const img = document.createElement('img');
      img.className = 'video-feed hidden';
      img.alt = printer.name;
      img.draggable = false;
      const customUrl = printer.streamUrl && printer.streamUrl.trim();
      const primaryUrl = customUrl || `http://${printer.ip}:8080/?action=stream`;
      const fallbackUrl = `http://${printer.ip}/webcam/?action=stream`;
      let triedFallback = false;
      img.addEventListener('load', () => {
        img.classList.remove('hidden');
        placeholder.classList.add('hidden');
        cameraStreamFailed.delete(printer.id);
        updateCardRefreshButton(printer.id);
        maybeTriggerFastCheck(printer, img, true);
        if (isOverlay) requestAnimationFrame(() => syncOverlayWindowSize(true));
      });
      img.addEventListener('error', () => {
        if (!customUrl && !triedFallback) {
          triedFallback = true;
          img.src = withCacheBust(fallbackUrl);
          return;
        }
        img.classList.add('hidden');
        placeholder.classList.remove('hidden');
        placeholder.textContent = window.I18N.t('streamUnavailable');
        cameraStreamFailed.add(printer.id);
        updateCardRefreshButton(printer.id);
      });
      cameraStreamReloaders.set(printer.id, () => {
        triedFallback = false;
        placeholder.textContent = window.I18N.t('connectingCam');
        img.src = withCacheBust(primaryUrl);
      });
      img.src = primaryUrl;
      videoWrap.append(img, placeholder);
    } else {
      const video = document.createElement('video');
      video.className = 'video-feed';
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.addEventListener('loadedmetadata', () => {
        if (isOverlay) requestAnimationFrame(() => syncOverlayWindowSize(true));
      });
      video.addEventListener('loadeddata', () => maybeTriggerFastCheck(printer, video, true));
      video.addEventListener('playing', () => {
        placeholder.classList.add('hidden');
        cameraStreamFailed.delete(printer.id);
        updateCardRefreshButton(printer.id);
        maybeTriggerFastCheck(printer, video, true);
      });
      cameraStreamReloaders.set(printer.id, () => {
        placeholder.classList.remove('hidden');
        placeholder.textContent = window.I18N.t('connectingCam');
        attachFlvPlayer(printer, video, placeholder, true);
      });
      videoWrap.append(video, placeholder);
      attachFlvPlayer(printer, video, placeholder, false);
    }

    const refreshOverlay = document.createElement('div');
    refreshOverlay.className = 'camera-refresh-overlay hidden';
    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'camera-refresh-btn';
    refreshBtn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg><span class="camera-refresh-label">Refresh</span>';
    refreshBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      refreshSinglePrinter(printer);
    });
    refreshOverlay.appendChild(refreshBtn);
    videoWrap.appendChild(refreshOverlay);

    card.append(header, videoWrap);

    const createErrorBanner = () => {
      const errorBanner = document.createElement('div');
      errorBanner.className = 'printer-error-banner hidden';
      const errorTextEl = document.createElement('span');
      errorTextEl.className = 'printer-error-text';
      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'printer-error-dismiss';
      dismissBtn.title = 'Hiba bezárása';
      dismissBtn.textContent = '×';
      dismissBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (testErrors.has(printer.id)) {
          testErrors.delete(printer.id);
        } else {
          const curErr = statuses.get(printer.id)?.error;
          if (curErr) {
            dismissedErrors.set(printer.id, curErr);
          }
        }
        syncErrorUiStateToMain();
        updateCardStatus(printer.id);
      });
      errorBanner.append(errorTextEl, dismissBtn);
      return errorBanner;
    };

    if (printer.type === 'bambu' || printer.type === 'rinkhals') {
      const telemetryBox = document.createElement('div');
      telemetryBox.className = 'telemetry-box';
      telemetryBox.innerHTML = `
        <div class="telemetry-row">
          <span class="telemetry-percent">--%</span>
          <span class="telemetry-filename" title=""></span>
          <span class="telemetry-meta"></span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: 0%"></div>
        </div>
      `;
      if (!isOverlay) {
        telemetryBox.appendChild(createErrorBanner());
      }
      card.appendChild(telemetryBox);
    } else if (!isOverlay) {
      card.appendChild(createErrorBanner());
    }

    printerGrid.appendChild(card);
    updateCardStatus(printer.id);
  }

  if (isOverlay) {
    requestAnimationFrame(() => syncOverlayWindowSize(true));
  }
}

function updateTypeFields() {
  const type = fieldType.value;
  bambuFields.classList.toggle('hidden', type !== 'bambu');
  rinkhalsFields.classList.toggle('hidden', type !== 'rinkhals');
  anycubicFields.classList.toggle('hidden', type === 'bambu');
  fieldStreamUrl.placeholder =
    type === 'rinkhals' ? 'http://IP:8080/?action=stream' : 'http://IP:18088/flv';

  const hints = window.I18N.getFieldHint;
  for (const el of printerForm.querySelectorAll('.field-hint')) {
    const key = el.dataset.hint;
    const text = hints(type, key);
    el.textContent = text;
    el.classList.toggle('hidden', !text);
  }
}

function openModal(printer = null) {
  modalTitle.textContent = printer
    ? window.I18N.t('editPrinterTitle')
    : window.I18N.t('addPrinterTitle');
  fieldId.value = printer ? printer.id : '';
  fieldType.value = printer ? printer.type : 'bambu';
  fieldName.value = printer ? printer.name : '';
  fieldIp.value = printer ? printer.ip : '';
  fieldPort.value = printer ? printer.port || '' : '';
  fieldAccessCode.value = printer ? printer.accessCode || '' : '';
  fieldSerial.value = printer ? printer.serial || '' : '';
  fieldStreamUrl.value = printer ? printer.streamUrl || '' : '';
  populateEwelinkSelect(printer ? printer.ewelinkDeviceId || '' : '');
  updateTypeFields();
  modalBackdrop.classList.remove('hidden');
}

function closeModal() {
  modalBackdrop.classList.add('hidden');
}

fieldType.addEventListener('change', updateTypeFields);
addBtn.addEventListener('click', () => openModal(null));
cancelBtn.addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});

function openProfilesModal() {
  exportProfileBtn.disabled = printers.length === 0;
  profilesStatus.textContent = '';
  profilesStatus.classList.add('hidden');
  profilesStatus.classList.remove('error');
  profilesModalBackdrop.classList.remove('hidden');
}

function closeProfilesModal() {
  profilesModalBackdrop.classList.add('hidden');
}

function setProfilesStatus(text, isError = false) {
  profilesStatus.textContent = text;
  profilesStatus.classList.remove('hidden');
  profilesStatus.classList.toggle('error', isError);
}

profilesBtn.addEventListener('click', openProfilesModal);
profilesCloseBtn.addEventListener('click', closeProfilesModal);
profilesModalBackdrop.addEventListener('click', (e) => {
  if (e.target === profilesModalBackdrop) closeProfilesModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!profilesModalBackdrop.classList.contains('hidden')) closeProfilesModal();
    if (!settingsModalBackdrop.classList.contains('hidden')) closeSettingsModal();
    if (!deleteModalBackdrop.classList.contains('hidden')) closeDeleteModal();
  }
});

function openDeleteModal(printer) {
  pendingDeletePrinterId = printer.id;
  deleteConfirmMsg.textContent = window.I18N.t('deleteConfirmMsg', { name: printer.name });
  deleteModalBackdrop.classList.remove('hidden');
}

function closeDeleteModal() {
  pendingDeletePrinterId = null;
  deleteModalBackdrop.classList.add('hidden');
}

deleteCloseBtn.addEventListener('click', closeDeleteModal);
deleteCancelBtn.addEventListener('click', closeDeleteModal);
deleteModalBackdrop.addEventListener('click', (e) => {
  if (e.target === deleteModalBackdrop) closeDeleteModal();
});
deleteConfirmBtn.addEventListener('click', async () => {
  if (!pendingDeletePrinterId) return;
  const id = pendingDeletePrinterId;
  closeDeleteModal();
  await window.api.deletePrinter(id);
});

function openSettingsModal() {
  settingLanguage.value = appSettings.language || 'en';
  settingFastBig.value = String(appSettings.fastBigZoom || 160);
  settingFastBigVal.textContent = `${settingFastBig.value}%`;
  settingOpacity.value = String(appSettings.controlsOpacity || 80);
  settingOpacityVal.textContent = `${settingOpacity.value}%`;
  settingRefresh.value = String(appSettings.refreshIntervalMs || 2000);
  if (refreshIntervalInput) {
    refreshIntervalInput.value = String(autoRefreshSeconds);
  }
  settingsModalBackdrop.classList.remove('hidden');
}

function closeSettingsModal() {
  window.api.hideFastBigPreview();
  settingsModalBackdrop.classList.add('hidden');
}

settingsBtn.addEventListener('click', openSettingsModal);
settingsCloseBtn.addEventListener('click', closeSettingsModal);
settingsModalBackdrop.addEventListener('click', (e) => {
  if (e.target === settingsModalBackdrop) closeSettingsModal();
});

settingLanguage.addEventListener('change', async () => {
  const updated = await window.api.updateSettings({ ...appSettings, language: settingLanguage.value });
  applySettingsToUI(updated);
});

let previewRafId = null;
let pendingPreviewPct = null;
let lastSentPreviewPct = null;

function scheduleFastBigPreview(pct) {
  if (lastSentPreviewPct === pct && previewRafId === null) return;
  pendingPreviewPct = pct;
  if (previewRafId !== null) return;
  previewRafId = requestAnimationFrame(() => {
    previewRafId = null;
    if (pendingPreviewPct === null) return;
    const nextPct = pendingPreviewPct;
    pendingPreviewPct = null;
    if (lastSentPreviewPct === nextPct) return;
    lastSentPreviewPct = nextPct;
    window.api.showFastBigPreview(nextPct);
  });
}

settingFastBig.addEventListener('pointerdown', () => {
  lastSentPreviewPct = null;
  scheduleFastBigPreview(Number(settingFastBig.value));
});
settingFastBig.addEventListener('input', () => {
  settingFastBigVal.textContent = `${settingFastBig.value}%`;
  scheduleFastBigPreview(Number(settingFastBig.value));
});
const commitFastBigSetting = async () => {
  if (previewRafId !== null) {
    cancelAnimationFrame(previewRafId);
    previewRafId = null;
  }
  pendingPreviewPct = null;
  lastSentPreviewPct = null;
  window.api.hideFastBigPreview();
  const updated = await window.api.updateSettings({
    ...appSettings,
    fastBigZoom: Number(settingFastBig.value),
  });
  applySettingsToUI(updated);
};
settingFastBig.addEventListener('pointerup', commitFastBigSetting);
settingFastBig.addEventListener('pointercancel', () => window.api.hideFastBigPreview());
settingFastBig.addEventListener('blur', () => window.api.hideFastBigPreview());

settingOpacity.addEventListener('input', () => {
  settingOpacityVal.textContent = `${settingOpacity.value}%`;
  document.documentElement.style.setProperty('--controls-opacity', String(Number(settingOpacity.value) / 100));
});
settingOpacity.addEventListener('change', async () => {
  const updated = await window.api.updateSettings({
    ...appSettings,
    controlsOpacity: Number(settingOpacity.value),
  });
  applySettingsToUI(updated);
});

settingRefresh.addEventListener('change', async () => {
  const updated = await window.api.updateSettings({
    ...appSettings,
    refreshIntervalMs: Number(settingRefresh.value),
  });
  applySettingsToUI(updated);
});

if (refreshIntervalInput) {
  const commitAutoRefreshInterval = async () => {
    const val = Math.max(5, Math.min(300, Math.round(Number(refreshIntervalInput.value) || 30)));
    refreshIntervalInput.value = String(val);
    autoRefreshSeconds = val;
    refreshCountdown = val;
    updateCountdownDisplay();
    try {
      localStorage.setItem('printdeck_refresh_interval', String(val));
    } catch {
    }
    const updated = await window.api.updateSettings({
      ...appSettings,
      autoRefreshSeconds: val,
    });
    applySettingsToUI(updated);
  };
  refreshIntervalInput.addEventListener('change', commitAutoRefreshInterval);
}

if (autoRefreshBadge) {
  autoRefreshBadge.addEventListener('click', () => {
    refreshCountdown = autoRefreshSeconds;
    updateCountdownDisplay();
    triggerAutoRefreshOfflinePrinters();
  });
}

exportProfileBtn.addEventListener('click', async () => {
  if (printers.length === 0) return;
  const res = await window.api.exportProfile(printers);
  if (res && res.ok) {
    setProfilesStatus(window.I18N.t('exportedCount', { count: res.count }));
  } else if (res && res.error) {
    setProfilesStatus(res.error, true);
  }
});

importProfileBtn.addEventListener('click', async () => {
  const res = await window.api.importProfile();
  if (!res || res.canceled) return;
  if (!res.ok) {
    setProfilesStatus(res.error || window.I18N.t('importError'), true);
    return;
  }
  exportProfileBtn.disabled = printers.length === 0;
  const skippedInfo =
    res.skipped > 0 ? window.I18N.t('skippedCount', { skipped: res.skipped }) : '';
  setProfilesStatus(`${window.I18N.t('importedCount', { added: res.added })}${skippedInfo}.`);
});

let wasOverlayMode = false;

function triggerOneShotClass(el, cls, ms = 420) {
  if (!el) return;
  el.classList.remove('anim-light-on', 'anim-light-off', 'anim-power-on', 'anim-power-off', 'ew-flash');
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}

if (!isOverlay) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wasOverlayMode && appMain) {
      wasOverlayMode = false;
      appMain.classList.remove('mode-restore-anim');
      void appMain.offsetWidth;
      appMain.classList.add('mode-restore-anim');
      setTimeout(() => appMain.classList.remove('mode-restore-anim'), 340);
    }
  });
}

overlayBtn.addEventListener('click', async () => {
  const ok = await window.api.enterOverlay();
  if (ok) {
    wasOverlayMode = true;
  }
});
exitOverlayBtn.addEventListener('click', () => window.api.enterNormal());

const commitSliderZoom = async () => {
  if (!isDraggingZoom) return;
  isDraggingZoom = false;
  lockedDragZone = null;
  window.removeEventListener('pointerup', commitSliderZoom);
  window.removeEventListener('pointercancel', commitSliderZoom);
  window.removeEventListener('blur', commitSliderZoom);
  appMain.classList.remove('is-dragging-zoom', 'is-dragging-zoom-bottom');
  overlayControls.style.position = '';
  overlayControls.style.bottom = '';
  overlayControls.style.left = '';
  overlayControls.style.right = '';
  overlayControls.style.width = '';
  overlayControls.style.zIndex = '';
  const updated = await window.api.setOverlayScale(Number(zoomSlider.value) / 100);
  lastSentSize = { w: 0, h: 0, growOnly: false };
  updateControlsCompactState(Math.round(updated * 100));
  applyOverlayScale(updated, true);
  if (pendingZone) {
    const nextZone = pendingZone;
    pendingZone = null;
    applyZoneClasses(nextZone);
  }
};

zoomSlider.addEventListener('pointerdown', () => {
  if (!isOverlay || isDraggingZoom) return;
  isDraggingZoom = true;
  lockedDragZone = currentZone;
  if (lockedDragZone === 'bottom-left' || lockedDragZone === 'bottom-right') {
    const barRect = overlayControls.getBoundingClientRect();
    const distFromBottom = Math.max(0, Math.round(window.innerHeight - barRect.bottom));
    const barWidth = Math.round(barRect.width);
    appMain.classList.add('is-dragging-zoom-bottom');
    overlayControls.style.position = 'fixed';
    overlayControls.style.bottom = `${distFromBottom}px`;
    overlayControls.style.width = `${barWidth}px`;
    overlayControls.style.zIndex = '9999';
    if (lockedDragZone === 'bottom-left') {
      overlayControls.style.left = `${Math.round(barRect.left)}px`;
      overlayControls.style.right = 'auto';
    } else {
      overlayControls.style.right = `${Math.max(0, Math.round(window.innerWidth - barRect.right))}px`;
      overlayControls.style.left = 'auto';
    }
  }
  appMain.classList.add('is-dragging-zoom');
  printerGrid.style.transformOrigin = getTransformOriginForZone(currentZone);
  window.addEventListener('pointerup', commitSliderZoom, { once: true });
  window.addEventListener('pointercancel', commitSliderZoom, { once: true });
  window.addEventListener('blur', commitSliderZoom, { once: true });
});

zoomSlider.addEventListener('input', () => {
  const nextScale = Number(zoomSlider.value) / 100;
  applyOverlayScale(nextScale, false);
});

zoomSlider.addEventListener('pointerup', commitSliderZoom);
zoomSlider.addEventListener('change', commitSliderZoom);

fastBigBtn.addEventListener('pointerdown', async (e) => {
  if (!isOverlay || isFastBig) return;
  e.preventDefault();
  isFastBig = true;
  const previousZoom = overlayScale;
  const barRect = overlayControls.getBoundingClientRect();
  let released = false;
  let savedPrevBounds = null;

  if (fastBigBtn.setPointerCapture) {
    try {
      fastBigBtn.setPointerCapture(e.pointerId);
    } catch {
    }
  }

  const restore = async () => {
    if (released) return;
    released = true;
    window.removeEventListener('pointerup', restore);
    window.removeEventListener('pointercancel', restore);
    window.removeEventListener('blur', restore);

    if (resizeRafId !== null) {
      cancelAnimationFrame(resizeRafId);
      resizeRafId = null;
    }
    pendingResize = null;

    printerGrid.style.transition = 'none';
    printerGrid.style.opacity = '0';
    overlayControls.style.transition = 'none';
    overlayControls.style.opacity = '0';
    await new Promise((r) => requestAnimationFrame(r));

    overlayControls.style.position = '';
    overlayControls.style.left = '';
    overlayControls.style.top = '';
    overlayControls.style.width = '';
    overlayControls.style.transform = '';
    overlayControls.style.zIndex = '';

    printerGrid.style.position = '';
    printerGrid.style.left = '';
    printerGrid.style.top = '';
    printerGrid.style.transform = '';
    printerGrid.style.transformOrigin = '';

    await window.api.fastBigEnd(savedPrevBounds || null);
    isFastBig = false;
    lastSentSize = { w: 0, h: 0, growOnly: false };
    applyOverlayScale(previousZoom, true);
    await nextFrame();
    printerGrid.style.opacity = '';
    printerGrid.style.transition = '';
    overlayControls.style.opacity = '';
    overlayControls.style.transition = '';
  };

  window.addEventListener('pointerup', restore, { once: true });
  window.addEventListener('pointercancel', restore, { once: true });
  window.addEventListener('blur', restore, { once: true });

  printerGrid.style.transition = 'none';
  printerGrid.style.opacity = '0';
  overlayControls.style.transition = 'none';
  overlayControls.style.opacity = '0';
  await new Promise((r) => requestAnimationFrame(r));

  const res = await window.api.fastBigStart();
  if (!res) {
    restore();
    return;
  }
  savedPrevBounds = res.prevBounds;
  if (released) {
    await window.api.fastBigEnd(savedPrevBounds);
    return;
  }

  overlayControls.style.position = 'fixed';
  overlayControls.style.left = `${(res.prevBounds.x - res.workArea.x) + barRect.left}px`;
  overlayControls.style.top = `${(res.prevBounds.y - res.workArea.y) + barRect.top}px`;
  overlayControls.style.width = `${barRect.width}px`;
  overlayControls.style.transform = 'none';
  overlayControls.style.zIndex = '9999';

  const bigScale = ((appSettings.fastBigZoom || 160) / 100) * OVERLAY_BASE_SCALE;
  printerGrid.style.position = 'fixed';
  printerGrid.style.left = '50%';
  printerGrid.style.top = '50%';
  printerGrid.style.transform = `translate(-50%, -50%) scale(${bigScale})`;
  printerGrid.style.transformOrigin = 'center center';

  await nextFrame();
  if (!released) {
    printerGrid.style.opacity = '1';
    overlayControls.style.opacity = String((appSettings.controlsOpacity || 80) / 100);
  }
});

printerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const existing = printers.find((p) => p.id === fieldId.value);
  await window.api.savePrinter({
    id: fieldId.value || undefined,
    type: fieldType.value,
    name: fieldName.value,
    ip: fieldIp.value,
    port: fieldPort.value,
    accessCode: fieldAccessCode.value,
    serial: fieldSerial.value,
    streamUrl: fieldStreamUrl.value,
    ewelinkDeviceId: fieldEwelinkDevice ? fieldEwelinkDevice.value : '',
    pinned: existing ? existing.pinned : false,
  });
  closeModal();
});

window.api.onBambuFrame(({ id, frame }) => {
  frames.set(id, frame);
  const card = printerGrid.querySelector(`[data-printer-id="${id}"]`);
  if (!card) return;
  const img = card.querySelector('img.video-feed');
  const placeholder = card.querySelector('.feed-placeholder');
  if (img) {
    img.src = `data:image/jpeg;base64,${frame}`;
    img.classList.remove('hidden');
  }
  if (placeholder) {
    placeholder.classList.add('hidden');
  }
  cameraStreamFailed.delete(id);
  updateCardRefreshButton(id);
});

window.api.onPrinterStatus((status) => {
  statuses.set(status.id, status);
  updateCardStatus(status.id);
});

function evaluatePrinterConnections() {
  const now = Date.now();
  for (const printer of printers) {
    const status = statuses.get(printer.id);
    const isOnline = Boolean(status?.online);

    if (isOnline) {
      offlineSinceMap.delete(printer.id);
      pendingUnpinIds.delete(printer.id);
      continue;
    }

    if (status?.connectionState === 'connecting') {
      continue;
    }

    if (!offlineSinceMap.has(printer.id)) {
      offlineSinceMap.set(printer.id, now);
    }

    const startupReady = now - appStartTime >= STARTUP_GRACE_MS;
    const pinGraceReady = now - (pinGraceMap.get(printer.id) || 0) >= STARTUP_GRACE_MS;
    const offlineDurationReady = now - offlineSinceMap.get(printer.id) >= OFFLINE_UNPIN_MS;

    if (
      printer.pinned &&
      startupReady &&
      pinGraceReady &&
      offlineDurationReady &&
      !pendingUnpinIds.has(printer.id)
    ) {
      pendingUnpinIds.add(printer.id);
      window.api.savePrinter({ ...printer, pinned: false }).catch(() => {
        pendingUnpinIds.delete(printer.id);
      });
    }
  }
}

setInterval(evaluatePrinterConnections, 1000);

setInterval(() => {
  for (const printer of getVisiblePrinters()) {
    if (statuses.get(printer.id)?.online) continue;
    const card = printerGrid.querySelector(`[data-printer-id="${printer.id}"]`);
    if (!card) continue;
    const mediaEl = card.querySelector('video.video-feed, img.video-feed');
    if (mediaEl) {
      maybeTriggerFastCheck(printer, mediaEl, false);
    }
  }
}, 4000);

window.api.onPrintersUpdated((updated) => {
  const prevById = new Map(printers.map((p) => [p.id, p]));
  const now = Date.now();
  for (const next of updated) {
    const prev = prevById.get(next.id);
    if (next.pinned && (!prev || !prev.pinned)) {
      pinGraceMap.set(next.id, now);
      offlineSinceMap.delete(next.id);
      pendingUnpinIds.delete(next.id);
    }
  }
  printers = updated;
  renderPrinters();
  evaluatePrinterConnections();
  renderEwelinkSettings();
});

window.api.onSettingsUpdated((updated) => {
  applySettingsToUI(updated);
});

window.api.onOverlayZoneChanged((zone) => {
  if (isDraggingZoom) {
    pendingZone = zone;
    return;
  }
  applyZoneClasses(zone);
});

window.api.onErrorUiState((state) => {
  testErrors.clear();
  for (const [id, msg] of Object.entries(state?.testErrors || {})) {
    testErrors.set(id, msg);
  }
  dismissedErrors.clear();
  for (const [id, msg] of Object.entries(state?.dismissedErrors || {})) {
    dismissedErrors.set(id, msg);
  }
  for (const printer of getVisiblePrinters()) {
    updateCardStatus(printer.id);
  }
});

function populateEwelinkSelect(selectedId = '') {
  if (!fieldEwelinkDevice) return;
  fieldEwelinkDevice.innerHTML = '<option value="">Nincs</option>';
  for (const dev of ewelinkState.devices || []) {
    const opt = document.createElement('option');
    opt.value = dev.id;
    opt.textContent = `${dev.name}${dev.online ? '' : ' (Offline)'}`;
    fieldEwelinkDevice.appendChild(opt);
  }
  fieldEwelinkDevice.value = selectedId || '';
}

function isPlugAssignedPrinterPrinting(deviceId) {
  for (const p of printers) {
    if (p.ewelinkDeviceId !== deviceId) continue;
    const rawState = String(statuses.get(p.id)?.state || '').toUpperCase();
    if (rawState === 'RUNNING' || rawState === 'PRINTING') {
      return true;
    }
  }
  return false;
}

function createSwitchEl(checked, disabled, small, onChange) {
  const label = document.createElement('label');
  label.className = `ew-switch${small ? ' small' : ''}`;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = Boolean(checked);
  input.disabled = Boolean(disabled);
  const slider = document.createElement('span');
  slider.className = 'ew-slider';
  input.addEventListener('change', () => onChange(input));
  label.append(input, slider);
  return label;
}

function createPulseButton(dev, outlet, pulseWidth) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ew-pulse-btn';
  btn.textContent = 'Indít';
  btn.disabled = !dev.online;
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('pulsing');
    btn.textContent = 'Indítva...';
    const holdMs = Math.max(Number(pulseWidth) || 800, 600);
    try {
      const res = await window.api.setEwelinkPower(dev.id, true, outlet);
      await new Promise((r) => setTimeout(r, holdMs));
      if (res?.state) {
        applyEwelinkState(res.state);
      }
    } finally {
      if (btn.isConnected) {
        btn.classList.remove('pulsing');
        btn.textContent = 'Indít';
        btn.disabled = !dev.online;
      }
    }
  });
  return btn;
}

function renderEwelinkSettings() {
  if (!ewelinkLoggedOut || !ewelinkLoggedIn) return;
  const loggedIn = Boolean(ewelinkState.loggedIn);
  ewelinkLoggedOut.classList.toggle('hidden', loggedIn);
  ewelinkLoggedIn.classList.toggle('hidden', !loggedIn);
  if (!loggedIn) return;

  ewelinkEmailLabel.textContent = ewelinkState.email || 'eWeLink';
  ewelinkDeviceList.innerHTML = '';
  const allDevices = ewelinkState.devices || [];
  const pinnedSet = new Set(ewelinkPinnedIds);
  const visibleDevices = ewelinkEditMode
    ? allDevices
    : allDevices.filter((d) => pinnedSet.has(d.id));

  if (ewelinkEditBtn) {
    const needsPin = !ewelinkEditMode && visibleDevices.length === 0;
    ewelinkEditBtn.classList.toggle('is-editing', ewelinkEditMode);
    ewelinkEditBtn.classList.toggle('needs-pin', needsPin);
    ewelinkEditBtn.title = ewelinkEditMode
      ? 'Szerkesztés befejezése'
      : 'Eszközök kitűzése / szerkesztése';
    const pencil = ewelinkEditBtn.querySelector('.ew-icon-pencil');
    const check = ewelinkEditBtn.querySelector('.ew-icon-check');
    if (pencil) pencil.classList.toggle('hidden', ewelinkEditMode);
    if (check) check.classList.toggle('hidden', !ewelinkEditMode);
  }

  if (allDevices.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ewelink-email-label';
    empty.textContent = 'Nincs elérhető eszköz.';
    ewelinkDeviceList.appendChild(empty);
    return;
  }

  if (!ewelinkEditMode && visibleDevices.length === 0) {
    const emptyBox = document.createElement('div');
    emptyBox.className = 'ew-empty-state';
    emptyBox.innerHTML = `
      <svg class="ew-empty-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 17v5"></path>
        <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path>
      </svg>
      <div class="ew-empty-title">Még nincs kitűzött eszköz</div>
      <div class="ew-empty-text">A fenti ceruza ikonnal válaszd ki, melyik kapcsolók jelenjenek meg itt – így csak azokat látod, amikre tényleg szükséged van.</div>
    `;
    ewelinkDeviceList.appendChild(emptyBox);
    return;
  }

  const shouldStagger = ewelinkJustToggledEdit && ewelinkEditMode;
  ewelinkJustToggledEdit = false;
  const poppedId = lastPoppedEwelinkId;
  lastPoppedEwelinkId = null;

  for (let idx = 0; idx < visibleDevices.length; idx++) {
    const dev = visibleDevices[idx];
    const isPinned = pinnedSet.has(dev.id);
    const card = document.createElement('div');
    card.className = `ew-device-card${
      ewelinkEditMode ? (isPinned ? ' is-pinned-edit' : ' is-unpinned') : ''
    }${shouldStagger ? ' ew-stagger' : ''}`;
    if (shouldStagger) {
      card.style.setProperty('--i', String(idx));
    }

    const mainRow = document.createElement('div');
    mainRow.className = 'ew-device-main';

    const left = document.createElement('div');
    left.className = 'ew-device-left';
    const isAnyOn = dev.isMultiChannel
      ? Array.isArray(dev.channels) && dev.channels.some((ch) => ch.isOn)
      : Boolean(dev.isOn);
    const dot = document.createElement('span');
    dot.className = `status-dot${dev.online && isAnyOn ? ' online' : ''}`;

    const textWrap = document.createElement('div');
    textWrap.className = 'ew-device-text';
    const name = document.createElement('span');
    name.className = 'ewelink-device-name';
    name.textContent = dev.name;
    name.title = dev.name;

    const assignedPrinter = printers.find((p) => p.ewelinkDeviceId === dev.id);
    textWrap.appendChild(name);
    if (assignedPrinter || !dev.online) {
      const sub = document.createElement('div');
      sub.className = 'ew-device-sub';
      if (assignedPrinter) {
        const badge = document.createElement('span');
        badge.className = 'ew-printer-badge';
        badge.textContent = assignedPrinter.name;
        badge.title = assignedPrinter.name;
        sub.appendChild(badge);
      }
      if (!dev.online) {
        const off = document.createElement('span');
        off.textContent = 'Offline';
        sub.appendChild(off);
      }
      textWrap.appendChild(sub);
    }

    left.append(dot, textWrap);
    mainRow.appendChild(left);

    if (ewelinkEditMode) {
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `ew-pin-btn${isPinned ? ' pinned' : ''}${poppedId === dev.id ? ' popping' : ''}`;
      pinBtn.title = isPinned ? 'Kitűzés levétele' : 'Kitűzés';
      pinBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="${isPinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 17v5"></path>
          <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path>
        </svg>
      `;
      pinBtn.addEventListener('click', () => {
        lastPoppedEwelinkId = dev.id;
        if (pinnedSet.has(dev.id)) {
          ewelinkPinnedIds = ewelinkPinnedIds.filter((id) => id !== dev.id);
        } else {
          ewelinkPinnedIds = [...ewelinkPinnedIds, dev.id];
        }
        localStorage.setItem('ewelinkPinnedIds', JSON.stringify(ewelinkPinnedIds));
        renderEwelinkSettings();
      });
      mainRow.appendChild(pinBtn);
    } else if (!dev.isMultiChannel) {
      if (dev.isPulse) {
        mainRow.appendChild(createPulseButton(dev, 0, dev.pulseWidth));
      } else {
        const switchEl = createSwitchEl(dev.isOn, !dev.online, false, async (input) => {
          const nextOn = input.checked;
          if (!nextOn && isPlugAssignedPrinterPrinting(dev.id)) {
            if (!window.confirm('A nyomtató épp nyomtat! Biztosan áramtalanítod?')) {
              input.checked = true;
              return;
            }
          }
          input.disabled = true;
          try {
            const res = await window.api.setEwelinkPower(dev.id, nextOn, 0);
            if (res?.state) applyEwelinkState(res.state);
          } finally {
            renderEwelinkSettings();
          }
        });
        mainRow.appendChild(switchEl);
      }
    }

    card.appendChild(mainRow);

    if (!ewelinkEditMode && dev.isMultiChannel && Array.isArray(dev.channels) && dev.channels.length > 0) {
      const chList = document.createElement('div');
      chList.className = 'ew-channels-row';
      for (const ch of dev.channels) {
        const chItem = document.createElement('div');
        chItem.className = 'ew-channel-item';
        const chLabel = document.createElement('span');
        chLabel.className = 'ew-channel-name';
        chLabel.textContent = ch.name || `CH${ch.outlet + 1}`;
        chLabel.title = chLabel.textContent;
        chItem.appendChild(chLabel);

        if (ch.isPulse) {
          chItem.appendChild(createPulseButton(dev, ch.outlet, ch.pulseWidth));
        } else {
          const chSwitch = createSwitchEl(ch.isOn, !dev.online, true, async (input) => {
            const nextOn = input.checked;
            if (!nextOn && ch.outlet === 0 && isPlugAssignedPrinterPrinting(dev.id)) {
              if (!window.confirm('A nyomtató épp nyomtat! Biztosan áramtalanítod?')) {
                input.checked = true;
                return;
              }
            }
            input.disabled = true;
            try {
              const res = await window.api.setEwelinkPower(dev.id, nextOn, ch.outlet);
              if (res?.state) applyEwelinkState(res.state);
            } finally {
              renderEwelinkSettings();
            }
          });
          chItem.appendChild(chSwitch);
        }
        chList.appendChild(chItem);
      }
      card.appendChild(chList);
    }

    ewelinkDeviceList.appendChild(card);
  }
}

function applyEwelinkState(nextState) {
  ewelinkState = {
    loggedIn: Boolean(nextState?.loggedIn),
    email: nextState?.email || '',
    region: nextState?.region || 'eu',
    devices: Array.isArray(nextState?.devices) ? nextState.devices : [],
  };
  renderEwelinkSettings();
  for (const printer of getVisiblePrinters()) {
    updateCardStatus(printer.id);
  }
}

if (ewelinkSidebar && ewelinkSidebarToggle && !isOverlay) {
  if (localStorage.getItem('ewelinkSidebarOpen') === 'true') {
    ewelinkSidebar.classList.add('open');
  }
  ewelinkSidebarToggle.addEventListener('click', () => {
    const nextOpen = ewelinkSidebar.classList.toggle('open');
    localStorage.setItem('ewelinkSidebarOpen', nextOpen ? 'true' : 'false');
  });
}

if (ewelinkLoginBtn) {
  ewelinkLoginBtn.addEventListener('click', async () => {
    if (ewelinkLoginBtn.disabled) return;
    ewelinkError.classList.add('hidden');
    ewelinkError.textContent = '';
    ewelinkLoginBtn.disabled = true;
    ewelinkLoginBtn.textContent = 'Bejelentkezés...';
    try {
      const res = await window.api.loginEwelink({
        region: ewelinkRegion.value,
        email: ewelinkEmail.value,
        password: ewelinkPassword.value,
      });
      if (!res?.ok) {
        ewelinkError.textContent = res?.error || 'Sikertelen bejelentkezés';
        ewelinkError.classList.remove('hidden');
      } else {
        ewelinkPassword.value = '';
        if (res.state) applyEwelinkState(res.state);
      }
    } finally {
      ewelinkLoginBtn.disabled = false;
      ewelinkLoginBtn.textContent = 'Bejelentkezés';
    }
  });
}

if (ewelinkEditBtn) {
  ewelinkEditBtn.addEventListener('click', () => {
    if (isClosingEdit) return;
    if (!ewelinkEditMode) {
      ewelinkEditMode = true;
      ewelinkJustToggledEdit = true;
      renderEwelinkSettings();
      return;
    }

    const unpinnedCards = Array.from(ewelinkDeviceList.querySelectorAll('.ew-device-card.is-unpinned'));
    if (unpinnedCards.length === 0) {
      ewelinkEditMode = false;
      renderEwelinkSettings();
      return;
    }

    isClosingEdit = true;
    unpinnedCards.forEach((c, idx) => {
      c.style.setProperty('--exit-i', String(idx));
      c.classList.add('ew-card-exit');
    });
    const waitMs = Math.min(220 + unpinnedCards.length * 20, 360);
    setTimeout(() => {
      ewelinkEditMode = false;
      isClosingEdit = false;
      renderEwelinkSettings();
    }, waitMs);
  });
}

if (ewelinkRefreshBtn) {
  ewelinkRefreshBtn.addEventListener('click', async () => {
    if (ewelinkRefreshBtn.disabled) return;
    ewelinkRefreshBtn.disabled = true;
    ewelinkRefreshBtn.classList.add('spinning');
    try {
      const res = await window.api.refreshEwelink();
      if (res?.state) applyEwelinkState(res.state);
    } finally {
      ewelinkRefreshBtn.disabled = false;
      ewelinkRefreshBtn.classList.remove('spinning');
    }
  });
}

if (ewelinkLogoutBtn) {
  ewelinkLogoutBtn.addEventListener('click', async () => {
    ewelinkEditMode = false;
    const state = await window.api.logoutEwelink();
    applyEwelinkState(state);
  });
}

window.api.onEwelinkState((state) => {
  applyEwelinkState(state);
});

(async function init() {
  const [settings, loadedPrinters] = await Promise.all([
    window.api.getSettings(),
    window.api.listPrinters(),
  ]);
  if (isOverlay) {
    const [scale, zone] = await Promise.all([
      window.api.getOverlayScale(),
      window.api.getOverlayZone(),
    ]);
    applyZoneClasses(zone);
    updateControlsCompactState(Math.round(scale * 100));
    applyOverlayScale(scale);
    const ro = new ResizeObserver(() => syncOverlayWindowSize(!isDraggingZoom));
    ro.observe(printerGrid);
    ro.observe(overlayControls);
  }
  printers = loadedPrinters;
  applySettingsToUI(settings);
  if (!isOverlay) {
    startAutoRefreshTimer();
  }
  window.api
    .getEwelinkState()
    .then((initialEwelink) => applyEwelinkState(initialEwelink))
    .catch(() => {});
})();
