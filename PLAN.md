# PLAN.md – 3DScreen (Electron)

## Cél
Könnyűsúlyú, csak helyi hálózaton (LAN) működő, read-only Electron desktop alkalmazás Bambu Lab (A1, A1 mini) és gyári firmware-es Anycubic Kobra S1 nyomtatók kameraképének és nyomtatási folyamatjelzőjének monitorozására. Támogatja a mentett nyomtatólistát, az új gépek dinamikus hozzáadását, valamint egy keret és háttér nélküli, mindig felül lévő (Always on Top) Overlay módot.

## Érintett fájlok
- `package.json` – Electron, `mqtt`, `mpegts.js` függőségek és indító scriptek.
- `main.js` – Electron fő folyamat, ablakkezelés (Normál + külön átlátszó Overlay ablak), CORS-engedélyezés helyi streamhez, IPC, `printers.json` mentés/betöltés (`app.getPath('userData')`).
- `preload.js` – Biztonságos `contextBridge` API a renderer és a main között.
- `drivers/bambu.js` – Bambu Lab LAN kamera kliens (TLS port `6000`, JPEG frame stream) és LAN MQTT státusz kliens (`mqtts://<ip>:8883`, csak olvasás).
- `drivers/anycubic.js` – Anycubic Kobra S1 gyári LAN FLV stream URL kezelő (`http://<ip>:18088/flv` vagy egyedi URL) és kapcsolat-ellenőrzés.
- `renderer/index.html` – Felület váza (Normál nézet + Overlay nézet query paraméter alapján, pl. `?mode=overlay`).
- `renderer/style.css` – Sötét téma, átlátszó Overlay stílus, zöld folyamatjelző csík.
- `renderer/app.js` – Nyomtatókártyák renderelése, Bambu JPEG képfrissítés, Anycubic FLV lejátszás (`mpegts.js`), hozzáadás/szerkesztés/törlés modal, Overlay pinelés.

## Megvalósítási lépések

1. **Projekt inicializálása (`package.json`)**
   - `npm init -y` + `electron`, `mqtt`, `mpegts.js` telepítése (`--quiet`).
   - `start`: `electron .` script beállítása.

2. **Adattárolás, CORS és ablakkezelés (`main.js`, `preload.js`)**
   - Nyomtatók perzisztens mentése `printers.json` fájlba a `userData` mappában. Séma elemenként: `{ id, name, type: "bambu" | "anycubic", ip, accessCode, serial, streamUrl, pinned }`.
   - Indításkor automatikusan betölti a mentett nyomtatókat és elindítja a drivereket.
   - `session.defaultSession.webRequest.onHeadersReceived` biztosítson `Access-Control-Allow-Origin: *` fejlécet a helyi HTTP FLV streamekhez, hogy a `file://` renderer ne dobjon CORS-hibát.
   - **Kétablakos megoldás Windows-kompatibilitás miatt:**
     - `mainWindow`: normál ablak sötét háttérrel (`frame: true`, `transparent: false`).
     - `overlayWindow`: Overlay módba váltáskor nyílik meg (`frame: false`, `transparent: true`, `alwaysOnTop: true`, `hasShadow: false`, `resizable: true`), miközben a `mainWindow` elrejtődik. Visszaváltáskor bezáródik, és visszajön a `mainWindow`.
     - Az Overlay ablak utolsó pozíciója és mérete mentődjön el a konfigba.
   - IPC csatornák: `printers:list`, `printers:save`, `printers:delete`, `mode:overlay`, `mode:normal`, valamint események: `bambu:frame`, `printer:status`.

3. **Bambu Lab driver (`drivers/bambu.js`)**
   - **Kamera (TLS `6000`):** `tls.connect({ host: ip, port: 6000, rejectUnauthorized: false })`. Csatlakozáskor 80 bájtos auth csomag küldése: 4 byte payload hossz (`0x40` LE), 4 byte típus (`0x3000` LE), 8 byte nulla, 32 byte `"bblp"` (nullával feltöltve), 32 byte `accessCode` (nullával feltöltve). Bejövő adatokból 16 bájtos fejléc (első 4 byte LE = JPEG méret) alapján JPEG képkockák kinyerése és továbbítása base64-ként vagy `Uint8Array`-ként a renderernek.
   - **Státusz (MQTTS `8883`):** `mqtt.connect('mqtts://' + ip + ':8883', { username: 'bblp', password: accessCode, rejectUnauthorized: false })`. Feliratkozás: `device/${serial}/report`, csatlakozáskor egyszeri `{"pushing":{"sequence_id":"0","command":"pushall"}}` küldése a `device/${serial}/request` topicra.
   - Kinyert mezők: `percent` (`mc_percent`), `layer` (`layer_num`), `totalLayers` (`total_layer_num`), `remainingMin` (`mc_remaining_time`), `state` (`gcode_state`).
   - Automatikus újracsatlakozás (5 mp backoff) hiba vagy lekapcsolódás esetén, leállításkor tiszta socket/kliens lezárás.

4. **Anycubic Kobra S1 driver (`drivers/anycubic.js`)**
   - Gyári LAN módban a kamera stream alapértelmezett címe `http://${ip}:18088/flv` (ha a felhasználó megadott egyedi `streamUrl`-t, azt használja).
   - Egyszerű elérhetőség-ellenőrzés (online/offline státusz). Mivel a gyári Kobra S1 LAN firmware nem ad ki nyílt státusz API-t, státuszként `hasTelemetry: false` jelzőt küld, így a felület nem mutat hibás/üres csíkot alatta.

5. **Felület és Overlay mód (`renderer/index.html`, `renderer/style.css`, `renderer/app.js`)**
   - `mpegts.js` betöltése bundler nélkül, közvetlenül az `index.html`-ben: `<script src="../node_modules/mpegts.js/dist/mpegts.js"></script>`.
   - **Normál mód:**
     - Felső sáv: `+ Nyomtató hozzáadása` gomb és `Overlay mód` gomb.
     - Nyomtatókártyák rácsban: kamerakép (`<img>` Bambuhoz, `<video muted autoplay>` + `mpegts.js` Anycubichoz), alatta a folyamatjelző csík, felül kis fejléc a névvel, online ponttal, `Pin (Overlay)` kapcsolóval, szerkesztés/törlés ikonnal.
     - Hozzáadás/szerkesztés modal: típusválasztó (`Bambu Lab A1 / A1 mini` vagy `Anycubic Kobra S1`), dinamikusan csak a releváns mezőkkel (Bambu: Név, IP, Access Code, Sorozatszám; Anycubic: Név, IP, opcionális egyedi stream URL).
   - **Folyamatjelző csík dizájnja (amikor van telemetria):**
     - Felső sor: bal oldalon vastag, élénkzöld százalék (`#22c55e`, pl. `38%`), jobb oldalon halvány szürke szöveggel `Réteg: 20/158   -27min`.
     - Alatta teljes szélességű, lekerekített csík: világosszürke sín (`#e5e7eb`) és zöld kitöltés (`#22c55e`).
   - **Overlay mód (`?mode=overlay`):**
     - Teljesen átlátszó `html`/`body` háttér (`background: transparent`), semmilyen keret vagy külső panel nincs a dobozok mögött.
     - Csak a `pinned: true` nyomtatók jelennek meg kompakt dobozokban egymás mellett (flex row, kis `gap`), mindegyikben a kamerakép + alatta a folyamatjelző csík (ha elérhető).
     - A dobozok felső sávja vagy a teljes kártya húzható (`-webkit-app-region: drag`), a visszaváltó gomb (`-webkit-app-region: no-drag`) pedig csak egér fölé vitelkor (`:hover`) jelenik meg diszkréten a sarokban.

## Szigorú korlátok
- Kizárólag read-only monitorozás: tilos bármilyen nyomtatóvezérlő parancsot (pause, stop, hőmérséklet, lámpa) implementálni.
- Tiszta vanilla HTML/CSS/JS a rendererben, ne adj hozzá Reactot, Tailwindet vagy bundlert.
- Ne adj hozzá nem kért feature-t (pl. system tray, autostart, külön beállítások ablak), és ne refaktorálj érintetlen részeket.
- Ne írj felesleges inline kommenteket a kódba, tartsd a fájlokat tömören és modulárisan (egyik fájl se legyen 400+ soros).
- Ne csevegj feleslegesen: a munka végén legfeljebb 3 rövid pontban írd le, mit hoztál létre/módosítottál.
- Zajos terminálparancsoknál használj `--quiet` kapcsolót, és csak a hiba vagy az utolsó ~30 sor érdekel.

## Ellenőrzési pontok
- [ ] `npm start` hiba nélkül elindítja a Normál ablakot.
- [ ] Nyomtató felvétele után újraindításkor automatikusan betölt a mentett lista `printers.json`-ból.
- [ ] Bambu A1 kamerakép és élő folyamatjelző csík (százalék, réteg, hátralévő perc) megjelenik.
- [ ] Anycubic Kobra S1 LAN FLV stream elindul CORS-hiba nélkül (vagy tiszta offline/újracsatlakozás állapotot mutat).
- [ ] Overlay módban csak a pinelt nyomtatók dobozai látszanak egymás mellett átlátszó háttérrel, mindig felül, húzhatóan, és hoverre visszaváltható Normál módba.