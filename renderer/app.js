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
const bambuFields = document.getElementById('bambu-fields');
const rinkhalsFields = document.getElementById('rinkhals-fields');
const anycubicFields = document.getElementById('anycubic-fields');
const cancelBtn = document.getElementById('cancel-btn');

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
let appSettings = { language: 'en', fastBigZoom: 160, controlsOpacity: 80, refreshIntervalMs: 2000 };
const statuses = new Map();
const frames = new Map();
const flvPlayers = new Map();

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
  const gap = 6;
  const rect = printerGrid.getBoundingClientRect();
  const controlsW = overlayControls.scrollWidth || 0;
  const controlsH = overlayControls.offsetHeight || 0;
  if (rect.width > 0 && rect.height > 0) {
    if (!allowShrink) {
      const neededW = Math.ceil(Math.max(rect.width, controlsW) + 24);
      const neededH = Math.ceil(controlsH + gap + rect.height + 24);
      sendOverlayResize(neededW, neededH, true);
      return;
    }
    const neededW = Math.ceil(Math.max(rect.width, controlsW) + pad * 2);
    const neededH = Math.ceil(controlsH + gap + rect.height + pad * 2);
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

function attachFlvPlayer(printer, videoEl, placeholderEl) {
  if (!window.mpegts || !window.mpegts.isSupported()) {
    placeholderEl.textContent = 'FLV nem támogatott';
    return;
  }

  const url =
    printer.streamUrl && printer.streamUrl.trim()
      ? printer.streamUrl.trim()
      : `http://${printer.ip}:18088/flv`;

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
  });

  videoEl.addEventListener('playing', () => {
    placeholderEl.classList.add('hidden');
  });

  flvPlayers.set(printer.id, player);
}

function cleanFilename(raw) {
  if (!raw) return '';
  const base = String(raw).split(/[\\/]/).pop() || '';
  return base.replace(/\.(gcode|3mf)$/i, '');
}

function formatTelemetry(status) {
  const pct = typeof status?.percent === 'number' ? Math.max(0, Math.min(100, status.percent)) : 0;
  const hasPct = typeof status?.percent === 'number';
  const layerText =
    typeof status?.layer === 'number' && typeof status?.totalLayers === 'number'
      ? `${window.I18N.t('layerPrefix')} ${status.layer}/${status.totalLayers}`
      : '';
  const remText =
    typeof status?.remainingMin === 'number' ? `- ${status.remainingMin}min` : '';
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
  const dot = card.querySelector('.status-dot');
  if (dot) {
    dot.classList.toggle('online', Boolean(status?.online));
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
}

function updateOverlayButtonState() {
  if (isOverlay || !overlayBtn) return;
  const hasPinned = printers.some((p) => p.pinned);
  overlayBtn.disabled = !hasPinned;
  overlayBtn.title = hasPinned ? '' : 'Pinelj legalább 1 nyomtatót';
}

function renderPrinters() {
  destroyAllFlvPlayers();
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

    titleWrap.append(dot, title);
    header.appendChild(titleWrap);

    if (!isOverlay) {
      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `icon-btn${printer.pinned ? ' pinned' : ''}`;
      pinBtn.textContent = printer.pinned ? window.I18N.t('pinned') : window.I18N.t('pin');
      pinBtn.title = window.I18N.t('pinTooltip');
      pinBtn.addEventListener('click', () => {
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
      });
      img.addEventListener('error', () => {
        if (!customUrl && !triedFallback) {
          triedFallback = true;
          img.src = fallbackUrl;
          return;
        }
        img.classList.add('hidden');
        placeholder.classList.remove('hidden');
        placeholder.textContent = window.I18N.t('streamUnavailable');
      });
      img.src = primaryUrl;
      videoWrap.append(img, placeholder);
    } else {
      const video = document.createElement('video');
      video.className = 'video-feed';
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      videoWrap.append(video, placeholder);
      attachFlvPlayer(printer, video, placeholder);
    }

    card.append(header, videoWrap);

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
      card.appendChild(telemetryBox);
    }

    printerGrid.appendChild(card);
    updateCardStatus(printer.id);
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

overlayBtn.addEventListener('click', () => window.api.enterOverlay());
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

    isFastBig = false;
    applyOverlayScale(previousZoom, false);
    if (savedPrevBounds) {
      await window.api.fastBigEnd(savedPrevBounds);
    }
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
});

window.api.onPrinterStatus((status) => {
  statuses.set(status.id, status);
  updateCardStatus(status.id);
});

window.api.onPrintersUpdated((updated) => {
  printers = updated;
  renderPrinters();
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

(async function init() {
  const settings = await window.api.getSettings();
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
  printers = await window.api.listPrinters();
  applySettingsToUI(settings);
})();
