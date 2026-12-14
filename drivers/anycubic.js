const net = require('net');
const http = require('http');
const { URL } = require('url');

const CHECK_INTERVAL_MS = 10000;
const PROBE_TIMEOUT_MS = 3000;
const LIGHT_TIMEOUT_MS = 3500;

function httpJsonRequest(url, method = 'GET', timeoutMs = LIGHT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    try {
      const req = http.request(url, { method, timeout: timeoutMs }, (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
          }
          const okStatus = res.statusCode >= 200 && res.statusCode < 300;
          if (okStatus && !parsed?.error) {
            done({ ok: true, data: parsed });
          } else {
            const detail =
              parsed?.error?.message ||
              (typeof parsed?.error === 'string' ? parsed.error : '') ||
              `HTTP ${res.statusCode}`;
            done({ ok: false, detail });
          }
        });
      });
      req.on('timeout', () => {
        req.destroy();
        done({ ok: false, detail: 'Request timeout' });
      });
      req.on('error', (err) => {
        done({ ok: false, detail: err?.code || err?.message || 'Request error' });
      });
      req.end();
    } catch (err) {
      done({ ok: false, detail: err?.message || 'Invalid URL' });
    }
  });
}

function getStreamUrl(printer) {
  if (printer.streamUrl && printer.streamUrl.trim()) {
    return printer.streamUrl.trim();
  }
  return `http://${printer.ip}:18088/flv`;
}

class AnycubicDriver {
  constructor(printer, { onStatus }) {
    this.printer = printer;
    this.onStatus = onStatus;
    this.stopped = false;
    this.timer = null;
    this.activeSocket = null;
    this.online = false;
    this.error = null;
    this.rawError = null;
    this.visibleError = null;
    this.errorTimer = null;
    this.lightOn = false;
    this.lightDeviceName = null;
  }

  start() {
    this.stopped = false;
    this.emitStatus();
    this.checkReachability();
    this.timer = setInterval(() => this.checkReachability(), CHECK_INTERVAL_MS);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    this.timer = null;
    clearTimeout(this.errorTimer);
    this.errorTimer = null;
    this.rawError = null;
    this.visibleError = null;
    this.error = null;
    if (this.activeSocket) {
      this.activeSocket.destroy();
      this.activeSocket = null;
    }
  }

  emitStatus() {
    if (this.stopped) return;
    this.onStatus({
      id: this.printer.id,
      online: this.online,
      hasTelemetry: false,
      streamUrl: getStreamUrl(this.printer),
      error: this.error,
      lightOn: this.lightOn,
    });
  }

  checkReachability() {
    if (this.stopped) return;
    const streamUrl = getStreamUrl(this.printer);
    let host = this.printer.ip;
    let port = 18088;

    try {
      const parsed = new URL(streamUrl);
      host = parsed.hostname || host;
      port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
    } catch {
      // Fallback to printer.ip and default port 18088
    }

    if (!host) {
      this.setOnline(false);
      return;
    }

    const socket = net.createConnection({ host, port });
    this.activeSocket = socket;
    socket.setTimeout(PROBE_TIMEOUT_MS);

    const finish = (isOnline) => {
      if (this.activeSocket === socket) {
        this.activeSocket = null;
      }
      socket.removeAllListeners();
      socket.destroy();
      this.setOnline(isOnline);
    };

    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false));
    socket.on('error', () => finish(false));
  }

  setOnline(isOnline) {
    if (this.online !== isOnline) {
      this.online = isOnline;
      this.emitStatus();
      if (isOnline) {
        this.fetchLightStatus().catch(() => {});
      }
    }
  }

  async fetchLightStatus() {
    if (this.stopped) return;
    const ip = String(this.printer.ip || '').trim();
    if (!ip) return;
    const port = Number(this.printer.port) || 7125;
    try {
      const res = await httpJsonRequest(
        `http://${ip}:${port}/machine/device_power/devices`,
        'GET',
        LIGHT_TIMEOUT_MS
      );
      if (!res.ok) return;

      const devices = Array.isArray(res.data?.result?.devices) ? res.data.result.devices : [];
      const matched =
        devices.find((d) => d && d.device === 'chamber_light') ||
        devices.find((d) => d && /light|led/i.test(String(d.device || '')));

      this.lightDeviceName = matched?.device || 'chamber_light';
      if (matched && typeof matched.status === 'string') {
        const nextOn = matched.status === 'on';
        const changed = this.lightOn !== nextOn;
        this.lightOn = nextOn;
        console.log('[Anycubic Light]', this.lightDeviceName, '->', this.lightOn ? 'on' : 'off');
        if (changed) {
          this.emitStatus();
        }
      }
    } catch {
    }
  }

  async setLight(on) {
    if (this.stopped) return { ok: false, lightOn: this.lightOn, detail: 'Driver stopped' };
    const ip = String(this.printer.ip || '').trim();
    if (!ip) return { ok: false, lightOn: this.lightOn, detail: 'Missing IP' };
    const port = Number(this.printer.port) || 7125;

    if (!this.lightDeviceName) {
      await this.fetchLightStatus();
    }
    const deviceName = this.lightDeviceName || 'chamber_light';
    const action = on ? 'on' : 'off';

    const primaryUrl = `http://${ip}:${port}/machine/device_power/device?device=${encodeURIComponent(
      deviceName
    )}&action=${action}`;
    let res = await httpJsonRequest(primaryUrl, 'POST', LIGHT_TIMEOUT_MS);

    if (!res.ok) {
      const fallbackUrl = `http://${ip}:${port}/machine/device_power/${action}?${encodeURIComponent(
        deviceName
      )}`;
      res = await httpJsonRequest(fallbackUrl, 'POST', LIGHT_TIMEOUT_MS);
    }

    if (!res.ok) {
      console.warn('[Anycubic Light] error:', res.detail);
      return { ok: false, lightOn: this.lightOn, detail: res.detail };
    }

    const resultState = res.data?.result?.[deviceName];
    this.lightOn = typeof resultState === 'string' ? resultState === 'on' : Boolean(on);
    console.log('[Anycubic Light]', deviceName, '->', this.lightOn ? 'on' : 'off');
    this.emitStatus();
    return { ok: true, lightOn: this.lightOn };
  }

  checkNow() {
    if (this.stopped || this.online) {
      return { ok: true, alreadyOnline: true };
    }
    if (this.activeSocket) {
      return { ok: true, busy: true };
    }
    this.checkReachability();
    return { ok: true };
  }
}

module.exports = { AnycubicDriver, getStreamUrl };
