const TRANSLATIONS = {
  en: {
    addPrinter: 'Add Printer',
    profiles: 'Profiles',
    settings: 'Settings',
    overlayMode: 'Overlay Mode',
    emptyState: 'No saved printers yet. Click "+ Add Printer" to get started.',
    pin: 'Pin',
    pinned: 'Pinned',
    pinTooltip: 'Pin (Overlay)',
    edit: 'Edit',
    delete: 'Delete',
    connectingCam: 'Connecting to camera...',
    streamOffline: 'Stream offline / reconnecting...',
    flvUnsupported: 'FLV not supported',
    streamUnavailable: 'Camera stream unavailable',
    idle: 'Idle',
    layerPrefix: 'Layer:',
    printerDefaultName: 'Printer',
    addPrinterTitle: 'Add Printer',
    editPrinterTitle: 'Edit Printer',
    typeLabel: 'Type',
    typeBambu: 'Bambu Lab A1 / A1 mini',
    typeRinkhals: 'Anycubic Kobra S1 (Rinkhals)',
    typeAnycubic: 'Anycubic Kobra S1 (Stock FLV)',
    nameLabel: 'Name',
    namePlaceholder: 'e.g. Bambu A1',
    ipLabel: 'IP Address',
    ipPlaceholder: 'e.g. 192.168.1.50',
    accessCodeLabel: 'Access Code',
    accessCodePlaceholder: '8-character LAN code',
    serialLabel: 'Serial Number',
    serialPlaceholder: 'e.g. 03919A...',
    portLabel: 'Port (optional)',
    streamUrlLabel: 'Camera / Stream URL (optional)',
    cancel: 'Cancel',
    save: 'Save',
    profilesTitle: 'Profiles',
    close: 'Close',
    exportProfile: 'Export Profile',
    importProfile: 'Import Profile',
    exportedCount: '{count} printer(s) exported.',
    importedCount: '{added} new printer(s) added',
    skippedCount: ' ({skipped} duplicate skipped)',
    importError: 'Import error.',
    settingsTitle: 'Settings',
    languageLabel: 'Language / Nyelv',
    fastBigSizeLabel: 'Fast Big Size',
    controlsOpacityLabel: 'Overlay Controls Opacity',
    refreshIntervalLabel: 'Refresh Interval',
    deleteConfirmTitle: 'Delete Printer',
    deleteConfirmMsg: 'Are you sure you want to delete "{name}"?',
    deleteConfirmBtn: 'Delete',
    zoomTooltip: 'Zoom',
    fastBigTooltip: 'Hold for {pct}%',
    fastBigBtn: '🔍 Fast Big',
    exitOverlay: '✕ Normal Mode',
    exitOverlayTooltip: 'Back to Normal Mode',
    hint: {
      bambu: {
        name: 'Display name shown on the printer card.',
        ip: 'On printer screen: Settings → WLAN (LAN Only Mode enabled).',
        accessCode: '8-character code in Settings → WLAN on the printer.',
        serial: 'Found in Settings → Device or on the printer frame sticker.',
      },
      rinkhals: {
        name: 'Display name shown on the printer card.',
        ip: 'On printer screen: Settings → Network / Wi-Fi, or in your router device list.',
        port: 'Default Rinkhals Moonraker API port: 7125.',
        streamUrl: 'Leave blank for default: http://<IP>:8080/?action=stream (requires mjpg-streamer).',
      },
      anycubic: {
        name: 'Display name shown on the printer card.',
        ip: 'On printer screen: Settings → Network / Wi-Fi.',
        streamUrl: 'Leave blank for default: http://<IP>:18088/flv (stock LAN mode).',
      },
    },
  },
  hu: {
    addPrinter: 'Nyomtató hozzáadása',
    profiles: 'Profilok',
    settings: 'Beállítások',
    overlayMode: 'Overlay mód',
    emptyState: 'Nincs még mentett nyomtató. Kattints a „+ Nyomtató hozzáadása” gombra.',
    pin: 'Pin',
    pinned: 'Pinned',
    pinTooltip: 'Pin (Overlay)',
    edit: 'Szerkesztés',
    delete: 'Törlés',
    connectingCam: 'Csatlakozás a kamerához...',
    streamOffline: 'Stream offline / újracsatlakozás...',
    flvUnsupported: 'FLV nem támogatott',
    streamUnavailable: 'Kamera stream nem elérhető',
    idle: 'Készenlét',
    layerPrefix: 'Réteg:',
    printerDefaultName: 'Nyomtató',
    addPrinterTitle: 'Nyomtató hozzáadása',
    editPrinterTitle: 'Nyomtató szerkesztése',
    typeLabel: 'Típus',
    typeBambu: 'Bambu Lab A1 / A1 mini',
    typeRinkhals: 'Anycubic Kobra S1 (Rinkhals)',
    typeAnycubic: 'Anycubic Kobra S1 (Gyári FLV)',
    nameLabel: 'Név',
    namePlaceholder: 'pl. Bambu A1',
    ipLabel: 'IP cím',
    ipPlaceholder: 'pl. 192.168.1.50',
    accessCodeLabel: 'Access Code',
    accessCodePlaceholder: '8 karakteres LAN kód',
    serialLabel: 'Sorozatszám',
    serialPlaceholder: 'pl. 03919A...',
    portLabel: 'Port (opcionális)',
    streamUrlLabel: 'Kamera / Stream URL (opcionális)',
    cancel: 'Mégse',
    save: 'Mentés',
    profilesTitle: 'Profilok',
    close: 'Bezárás',
    exportProfile: 'Profil exportálása',
    importProfile: 'Profil importálása',
    exportedCount: '{count} nyomtató exportálva.',
    importedCount: '{added} új nyomtató hozzáadva',
    skippedCount: ' ({skipped} duplikált átugorva)',
    importError: 'Importálási hiba.',
    settingsTitle: 'Beállítások',
    languageLabel: 'Nyelv / Language',
    fastBigSizeLabel: 'Fast Big méret',
    controlsOpacityLabel: 'Overlay gombok átlátszósága',
    refreshIntervalLabel: 'Frissítési gyakoriság',
    deleteConfirmTitle: 'Nyomtató törlése',
    deleteConfirmMsg: 'Biztosan törölni szeretnéd a(z) „{name}” nyomtatót?',
    deleteConfirmBtn: 'Igen, törlés',
    zoomTooltip: 'Nagyítás',
    fastBigTooltip: 'Nyomva tartva {pct}%',
    fastBigBtn: '🔍 Fast Big',
    exitOverlay: '✕ Normál mód',
    exitOverlayTooltip: 'Vissza normál módba',
    hint: {
      bambu: {
        name: 'Tetszőleges megjelenített név a kártyán.',
        ip: 'Kijelzőn: Settings → WLAN (LAN Only Mode bekapcsolva).',
        accessCode: 'Kijelzőn: Settings → WLAN menüben található 8 karakteres kód.',
        serial: 'Settings → Device menüben, vagy a nyomtató vázán lévő matricán.',
      },
      rinkhals: {
        name: 'Tetszőleges megjelenített név a kártyán.',
        ip: 'Nyomtató kijelzőn: Settings → Network / Wi-Fi, vagy a routered eszközei között (pl. 192.168.x.x).',
        port: 'Rinkhals alapértelmezett Moonraker API port: 7125.',
        streamUrl: 'Üresen hagyva alapértelmezett: http://<IP>:8080/?action=stream (Rinkhals mjpg-streamer szükséges).',
      },
      anycubic: {
        name: 'Tetszőleges megjelenített név a kártyán.',
        ip: 'Nyomtató kijelzőn: Settings → Network / Wi-Fi menüben.',
        streamUrl: 'Üresen hagyva alapértelmezett: http://<IP>:18088/flv (gyári LAN mód).',
      },
    },
  },
};

let currentLang = 'en';

function t(key, vars = {}) {
  const dict = TRANSLATIONS[currentLang] || TRANSLATIONS.en;
  let str = dict[key] ?? TRANSLATIONS.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replace(`{${k}}`, String(v));
  }
  return str;
}

function getFieldHint(type, key) {
  const dict = TRANSLATIONS[currentLang] || TRANSLATIONS.en;
  return dict.hint?.[type]?.[key] || TRANSLATIONS.en.hint?.[type]?.[key] || '';
}

function setLang(lang) {
  currentLang = lang === 'hu' ? 'hu' : 'en';
}

function getLang() {
  return currentLang;
}

function applyTranslations(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    el.title = t(el.dataset.i18nTitle);
  }
}

window.I18N = { t, getFieldHint, setLang, getLang, applyTranslations };
