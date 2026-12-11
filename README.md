# 3DScreen

Lightweight, 100% local-first Electron desktop monitor for 3D printers on your LAN, featuring a transparent, always-on-top overlay mode.

## Features

- **100% Local-First (No Cloud):** Communicates directly with printers over your local network. No accounts, telemetry, or cloud relays.
- **Uniform Camera Height & Aspect Ratio:** Printer cards share a consistent camera height while automatically adapting card width to each camera's native aspect ratio without cropping or distortion.
- **Transparent Always-on-Top Overlay:** Pin any printers to a frameless transparent overlay with a live zoom slider (`50%`–`150%`) and **Fast Big** hold-to-zoom (`110%`–`220%`) that centers the cards on your screen while held.
- **Drag-and-Drop Reordering:** Reorder printer cards directly in the main view; the order syncs automatically to the overlay.
- **JSON Profile Export & Import:** Share or back up printer lists across machines without duplicates.
- **Bilingual UI:** Switch between **English** (default) and **Magyar** (`hu`) in Settings.

## Supported Printers

| Printer Type | Protocol / Requirements | Telemetry |
| --- | --- | --- |
| **Bambu Lab (A1 / A1 mini)** | LAN Only Mode enabled (`IP`, `Access Code`, `Serial Number`), TLS camera (`6000`) & MQTTS (`8883`) | Progress %, filename, layer count, remaining minutes |
| **Anycubic Kobra S1 (Rinkhals)** | Rinkhals firmware with Moonraker API (`:7125`) and `mjpg-streamer` (`:8080/?action=stream`) | Progress %, filename, layer count, remaining minutes |
| **Anycubic Kobra S1 (Stock FLV)** | Stock LAN mode HTTP FLV stream (`http://<IP>:18088/flv` or custom URL) | Online status + live video |

## Installation

### Windows
Download the latest `.exe` installer (NSIS) or portable `.exe` from the [GitHub Releases](../../releases) page and run it.

### macOS
1. Download the `.dmg` for your Mac (`arm64` for Apple Silicon or `x64` for Intel) from the [GitHub Releases](../../releases) page.
2. Drag **3DScreen.app** into your **Applications** folder.
3. Since the macOS build is unsigned, clear the quarantine attribute before first launch:
   ```bash
   xattr -cr "/Applications/3DScreen.app"
   ```

## Usage

1. Click **Add Printer**, select your printer type, and follow the inline field hints for IP, Access Code, Serial Number, or stream URL.
2. Drag cards to reorder them, or click **Pin** on any card to include it in Overlay Mode.
3. Click **Overlay Mode** to switch to the transparent always-on-top view. Hover over the overlay to adjust zoom, hold **Fast Big** for a temporary centered zoom, or return to Normal Mode.
4. Use **Profiles** to export/import your printer list as `.json`, and **Settings** to configure language, Fast Big size, overlay controls opacity, and refresh interval.

## Build from Source

```bash
npm install
npm start
```

Build installers locally:

```bash
npm run build:win
npm run build:mac
```
