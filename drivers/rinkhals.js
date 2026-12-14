const http = require('http');

const POLL_INTERVAL_MS = 3000;
const REQUEST_TIMEOUT_MS = 3000;

function fetchJson(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (err) {
          reject(err);
        }
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('Request timeout'));
    });
    req.on('error', reject);
  });
}

function httpJsonRequest(url, method = 'GET', timeoutMs = 3500) {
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

async function fetchMoonrakerLightStatus(ip, port = 7125) {
  const res = await httpJsonRequest(
    `http://${ip}:${port}/machine/device_power/devices`,
    'GET',
    3500
  );
  if (!res.ok) return null;
  const devices = Array.isArray(res.data?.result?.devices) ? res.data.result.devices : [];
  const matched =
    devices.find((d) => d && d.device === 'chamber_light') ||
    devices.find((d) => d && /light|led/i.test(String(d.device || '')));
  const deviceName = matched?.device || 'chamber_light';
  const lightOn = matched && typeof matched.status === 'string' ? matched.status === 'on' : null;
  return { deviceName, lightOn };
}

async function setMoonrakerLight(ip, port = 7125, on = true, currentLightOn = false, cachedDevice = null) {
  let deviceName = cachedDevice;
  if (!deviceName) {
    const info = await fetchMoonrakerLightStatus(ip, port);
    deviceName = info?.deviceName || 'chamber_light';
  }
  const action = on ? 'on' : 'off';
  const primaryUrl = `http://${ip}:${port}/machine/device_power/device?device=${encodeURIComponent(
    deviceName
  )}&action=${action}`;
  let res = await httpJsonRequest(primaryUrl, 'POST', 3500);
  if (!res.ok) {
    const fallbackUrl = `http://${ip}:${port}/machine/device_power/${action}?${encodeURIComponent(
      deviceName
    )}`;
    res = await httpJsonRequest(fallbackUrl, 'POST', 3500);
  }
  if (!res.ok) {
    console.warn('[Anycubic Light] error:', res.detail);
    return { ok: false, lightOn: Boolean(currentLightOn), detail: res.detail, deviceName };
  }
  const resultState = res.data?.result?.[deviceName];
  const lightOn = typeof resultState === 'string' ? resultState === 'on' : Boolean(on);
  console.log('[Anycubic Light]', deviceName, '->', lightOn ? 'on' : 'off');
  return { ok: true, lightOn, deviceName };
}

class RinkhalsDriver {
  constructor(printer, { onStatus, pollIntervalMs }) {
    this.printer = printer;
    this.onStatus = onStatus;
    this.pollIntervalMs = Number(pollIntervalMs) || POLL_INTERVAL_MS;
    this.stopped = false;
    this.timer = null;
    this.polling = false;
    this.metadataCache = new Map();
    this.rawError = null;
    this.visibleError = null;
    this.errorTimer = null;
    this.status = {
      id: printer.id,
      online: false,
      hasTelemetry: true,
      percent: null,
      layer: null,
      totalLayers: null,
      remainingMin: null,
      state: null,
      filename: null,
      error: null,
      lightOn: false,
    };
  }

  start() {
    this.stopped = false;
    this.emitStatus();
    this.poll();
    this.timer = setInterval(() => this.poll(), this.pollIntervalMs);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    this.timer = null;
    this.clearErrorState();
  }

  clearErrorState() {
    clearTimeout(this.errorTimer);
    this.errorTimer = null;
    this.rawError = null;
    this.visibleError = null;
    this.status.error = null;
  }

  updateErrorState(nextRawError) {
    if (nextRawError) {
      if (nextRawError !== this.rawError) {
        console.log('[Anycubic Error pending]', nextRawError);
      }
      this.rawError = nextRawError;
      if (this.visibleError !== null) {
        this.visibleError = nextRawError;
        this.status.error = nextRawError;
        return;
      }
      if (!this.errorTimer) {
        this.errorTimer = setTimeout(() => {
          this.errorTimer = null;
          if (!this.stopped && this.rawError) {
            this.visibleError = this.rawError;
            this.status.error = this.visibleError;
            this.emitStatus();
          }
        }, 5000);
      }
      return;
    }

    clearTimeout(this.errorTimer);
    this.errorTimer = null;
    this.rawError = null;
    if (this.visibleError !== null) {
      this.visibleError = null;
      this.status.error = null;
    }
  }

  emitStatus() {
    if (!this.stopped) {
      this.onStatus({ ...this.status });
    }
  }

  async getEstimatedTime(baseUrl, filename) {
    if (!filename) return null;
    if (this.metadataCache.has(filename)) {
      return this.metadataCache.get(filename);
    }
    try {
      const meta = await fetchJson(
        `${baseUrl}/server/files/metadata?filename=${encodeURIComponent(filename)}`
      );
      const est = typeof meta?.result?.estimated_time === 'number' ? meta.result.estimated_time : null;
      this.metadataCache.set(filename, est);
      return est;
    } catch {
      this.metadataCache.set(filename, null);
      return null;
    }
  }

  async poll() {
    if (this.stopped || this.polling) return;
    const ip = String(this.printer.ip || '').trim();
    if (!ip) return;

    const port = Number(this.printer.port) || 7125;
    const baseUrl = `http://${ip}:${port}`;
    this.polling = true;

    try {
      await fetchJson(`${baseUrl}/printer/info`);
      const data = await fetchJson(
        `${baseUrl}/printer/objects/query?webhooks&extruder&heater_bed&print_stats&virtual_sdcard&display_status`
      );
      if (this.stopped) return;

      const s = data && data.result && data.result.status;
      if (s) {
        const progress =
          typeof s.display_status?.progress === 'number'
            ? s.display_status.progress
            : typeof s.virtual_sdcard?.progress === 'number'
              ? s.virtual_sdcard.progress
              : null;

        const filename = s.print_stats?.filename ? String(s.print_stats.filename) : null;
        const durationSec =
          typeof s.print_stats?.print_duration === 'number' ? s.print_stats.print_duration : 0;

        const estimatedSec = await this.getEstimatedTime(baseUrl, filename);
        if (this.stopped) return;

        let remainingSec = null;
        if (typeof estimatedSec === 'number' && estimatedSec > 0) {
          remainingSec = Math.max(0, estimatedSec - durationSec);
        } else if (progress !== null && progress > 0.01 && durationSec > 0) {
          remainingSec = (durationSec / progress) - durationSec;
        }

        const info = s.print_stats?.info;
        const webhookState = s.webhooks?.state;
        const printState = s.print_stats?.state;
        let errorMsg = null;
        if (webhookState === 'error' || webhookState === 'shutdown' || printState === 'error') {
          const rawMsg = s.webhooks?.state_message || s.print_stats?.message || '';
          errorMsg = String(rawMsg).trim() || (webhookState === 'shutdown' ? 'Printer shutdown' : 'Printer error');
        }
        this.status.online = true;
        this.status.percent = progress !== null ? Math.round(progress * 100) : null;
        this.status.state = printState || null;
        this.status.filename = filename;
        this.status.layer = typeof info?.current_layer === 'number' ? info.current_layer : null;
        this.status.totalLayers = typeof info?.total_layer === 'number' ? info.total_layer : null;
        this.status.remainingMin = remainingSec !== null ? Math.round(remainingSec / 60) : null;
        this.updateErrorState(errorMsg);
        if (!this.lightDeviceName) {
          const lightInfo = await fetchMoonrakerLightStatus(ip, port).catch(() => null);
          if (lightInfo) {
            this.lightDeviceName = lightInfo.deviceName;
            if (typeof lightInfo.lightOn === 'boolean') {
              this.status.lightOn = lightInfo.lightOn;
              console.log(
                '[Anycubic Light]',
                this.lightDeviceName,
                '->',
                this.status.lightOn ? 'on' : 'off'
              );
            }
          }
        }
        this.emitStatus();
      }
    } catch {
      if (this.status.online) {
        this.status.online = false;
        this.emitStatus();
      }
    } finally {
      this.polling = false;
    }
  }

  async setLight(on) {
    if (this.stopped) return { ok: false, lightOn: this.status.lightOn, detail: 'Driver stopped' };
    const ip = String(this.printer.ip || '').trim();
    if (!ip) return { ok: false, lightOn: this.status.lightOn, detail: 'Missing IP' };
    const port = Number(this.printer.port) || 7125;
    try {
      const res = await setMoonrakerLight(ip, port, on, this.status.lightOn, this.lightDeviceName);
      if (res.deviceName) this.lightDeviceName = res.deviceName;
      if (res.ok) {
        this.status.lightOn = res.lightOn;
        this.emitStatus();
      }
      return res;
    } catch (err) {
      return { ok: false, lightOn: this.status.lightOn, detail: err?.message || 'Light error' };
    }
  }

  async checkNow() {
    if (this.stopped || this.status.online) {
      return { ok: true, alreadyOnline: true };
    }
    if (this.polling) {
      return { ok: true, busy: true };
    }
    await this.poll();
    return { ok: true };
  }
}

module.exports = { RinkhalsDriver, setMoonrakerLight };
