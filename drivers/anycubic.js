const net = require('net');
const { URL } = require('url');

const CHECK_INTERVAL_MS = 10000;
const PROBE_TIMEOUT_MS = 3000;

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
    }
  }
}

module.exports = { AnycubicDriver, getStreamUrl };
