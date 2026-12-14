<div align="center">

<img src="assets/icon.png" alt="PrintDeck Logo" width="96" height="96" />

# PrintDeck

**Lightweight LAN-only 3D printer monitor & always-on-top HUD overlay for Bambu Lab & Anycubic, with eWeLink smart plug control — by Pexo**

[![Latest Release](https://img.shields.io/github/v/release/PexoHUN/3DScreen?color=19c7eb&style=for-the-badge&label=Release)](https://github.com/PexoHUN/3DScreen/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-19c7eb?style=for-the-badge)](https://github.com/PexoHUN/3DScreen/releases/latest)
[![Electron](https://img.shields.io/badge/Electron-45-19c7eb?style=for-the-badge&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![License](https://img.shields.io/badge/License-ISC-19c7eb?style=for-the-badge)](package.json)
[![Downloads](https://img.shields.io/github/downloads/PexoHUN/3DScreen/total?color=19c7eb&style=for-the-badge)](https://github.com/PexoHUN/3DScreen/releases)

[Download](#-download) • [Features](#-features) • [Screenshots](#-screenshots) • [Development](#-development)

</div>

---

## ✨ Features

- **🔒 LAN-Only & Zero-Cloud Printers** — Direct local network connection to **Bambu Lab A1 / A1 mini** (FTPS/TLS camera + MQTT telemetry) and **Anycubic Kobra S1** (Rinkhals MJPEG & Stock FLV) with no cloud dependency.
- **🪟 Always-on-Top HUD Overlay** — Transparent, frameless, zoomable overlay (50%–150% + hold-to-zoom **Fast Big** up to 220%) with multi-monitor dragging, automatic dominant-display edge snapping, and taskbar-aware positioning.
- **🔌 Built-in eWeLink Smart Plug & Chamber Light Control** — Toggle printer power plugs and chamber lights directly from each card, with a collapsible eWeLink sidebar, pinned favorites, and edit mode.
- **🎨 Modern Dark UI (`#19c7eb`)** — Drag & drop card reordering, custom scrollbars, smooth 60 FPS animations, and profile export/import.

---

## 📸 Screenshots

<!--
| Normal Mode | Overlay HUD Mode |
| :---: | :---: |
| ![Normal Mode](docs/screenshot-normal.png) | ![Overlay Mode](docs/screenshot-overlay.png) |
-->

*Screenshots coming soon — drop images into `docs/` and uncomment the table above.*

---

## ⬇️ Download

Get the latest Windows installer (`.exe`) or portable build from the Releases page:

👉 **[Download PrintDeck (Latest Release)](https://github.com/PexoHUN/3DScreen/releases/latest)**

---

## 🛠️ Development

```bash
git clone https://github.com/PexoHUN/3DScreen.git
cd 3DScreen
npm install
npm start
```

### Build

```bash
# Windows (NSIS installer + portable .exe)
npm run build:win

# macOS (DMG)
npm run build:mac
```

---

<div align="center">
<sub>Made by <strong>Pexo</strong></sub>
</div>
