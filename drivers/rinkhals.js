const http = require('http');

const POLL_INTERVAL_MS = 3000;
const REQUEST_TIMEOUT_MS = 3000;

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: REQUEST_TIMEOUT_MS }, (res) => {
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

class RinkhalsDriver {
  constructor(printer, { onStatus, pollIntervalMs }) {
    this.printer = printer;
    this.onStatus = onStatus;
    this.pollIntervalMs = Number(pollIntervalMs) || POLL_INTERVAL_MS;
    this.stopped = false;
    this.timer = null;
    this.polling = false;
    this.metadataCache = new Map();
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
        `${baseUrl}/printer/objects/query?extruder&heater_bed&print_stats&virtual_sdcard&display_status`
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
        this.status.online = true;
        this.status.percent = progress !== null ? Math.round(progress * 100) : null;
        this.status.state = s.print_stats?.state || null;
        this.status.filename = filename;
        this.status.layer = typeof info?.current_layer === 'number' ? info.current_layer : null;
        this.status.totalLayers = typeof info?.total_layer === 'number' ? info.total_layer : null;
        this.status.remainingMin = remainingSec !== null ? Math.round(remainingSec / 60) : null;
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
}

module.exports = { RinkhalsDriver };
