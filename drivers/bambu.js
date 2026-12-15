const tls = require('tls');
const mqtt = require('mqtt');

const RECONNECT_DELAY_MS = 5000;
const BAMBU_CAM_PORT = 6000;
const BAMBU_MQTT_PORT = 8883;
const AUTH_PACKET_SIZE = 80;
const FRAME_HEADER_SIZE = 16;
const MAX_JPEG_SIZE = 10 * 1024 * 1024;

function buildAuthPacket(accessCode) {
  const buf = Buffer.alloc(AUTH_PACKET_SIZE, 0);
  buf.writeUInt32LE(0x40, 0);
  buf.writeUInt32LE(0x3000, 4);
  buf.write('bblp', 16, 32, 'utf8');
  buf.write(String(accessCode || ''), 48, 32, 'utf8');
  return buf;
}

function formatBambuError(printError, hmsList, gcodeState) {
  if (Array.isArray(hmsList) && hmsList.length > 0) {
    const item = hmsList[0];
    if (item && item.attr !== undefined && item.code !== undefined) {
      const a = (Number(item.attr) >>> 0).toString(16).toUpperCase().padStart(8, '0');
      const c = (Number(item.code) >>> 0).toString(16).toUpperCase().padStart(8, '0');
      return `HMS_${a.slice(0, 4)}_${a.slice(4, 8)}_${c.slice(0, 4)}_${c.slice(4, 8)}`;
    }
    return 'Printer HMS error';
  }
  const errCode = Number(printError);
  if (Number.isFinite(errCode) && errCode !== 0) {
    const hex = (errCode >>> 0).toString(16).toUpperCase();
    return `Printer error (0x${hex})`;
  }
  if (gcodeState === 'FAILED') {
    return 'Print failed';
  }
  return null;
}

class BambuDriver {
  constructor(printer, { onFrame, onStatus }) {
    this.printer = printer;
    this.onFrame = onFrame;
    this.onStatus = onStatus;
    this.stopped = false;
    this.camSocket = null;
    this.camTimer = null;
    this.mqttClient = null;
    this.mqttTimer = null;
    this.mqttConnId = 0;
    this.isConnecting = false;
    this.lastPrintError = 0;
    this.lastHms = [];
    this.rawError = null;
    this.visibleError = null;
    this.errorTimer = null;
    this.status = {
      id: printer.id,
      online: false,
      connectionState: 'connecting',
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
    this.status.connectionState = 'connecting';
    this.emitStatus();
    this.connectCamera();
    this.connectMqtt();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.camTimer);
    clearTimeout(this.mqttTimer);
    this.camTimer = null;
    this.mqttTimer = null;
    this.clearErrorState();

    if (this.camSocket) {
      this.camSocket.removeAllListeners();
      this.camSocket.on('error', () => {});
      this.camSocket.destroy();
      this.camSocket = null;
    }

    this.cleanupMqttClient();
  }

  cleanupMqttClient() {
    this.mqttConnId += 1;
    this.isConnecting = false;
    if (this.mqttClient) {
      const old = this.mqttClient;
      this.mqttClient = null;
      old.removeAllListeners();
      old.on('error', () => {});
      try {
        old.end(true);
      } catch {
      }
    }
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
        console.log('[Bambu Error pending]', nextRawError);
      }
      this.rawError = nextRawError;
      if (this.visibleError !== null) {
        if (this.visibleError !== nextRawError) {
          this.visibleError = nextRawError;
          this.status.error = nextRawError;
          return true;
        }
        return false;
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
      return false;
    }

    clearTimeout(this.errorTimer);
    this.errorTimer = null;
    this.rawError = null;
    if (this.visibleError !== null) {
      this.visibleError = null;
      this.status.error = null;
      return true;
    }
    return false;
  }

  emitStatus() {
    if (!this.stopped) {
      this.onStatus({ ...this.status });
    }
  }

  connectCamera() {
    if (this.stopped || !this.printer.ip || !this.printer.accessCode) return;

    let buffer = Buffer.alloc(0);
    const socket = tls.connect({
      host: this.printer.ip,
      port: BAMBU_CAM_PORT,
      rejectUnauthorized: false,
    });
    this.camSocket = socket;

    socket.on('secureConnect', () => {
      if (this.stopped) return;
      socket.write(buildAuthPacket(this.printer.accessCode));
    });

    socket.on('data', (chunk) => {
      if (this.stopped) return;
      buffer = Buffer.concat([buffer, chunk]);

      while (buffer.length >= FRAME_HEADER_SIZE) {
        const jpegSize = buffer.readUInt32LE(0);
        if (jpegSize === 0 || jpegSize > MAX_JPEG_SIZE) {
          buffer = Buffer.alloc(0);
          break;
        }
        if (buffer.length < FRAME_HEADER_SIZE + jpegSize) break;

        const jpeg = buffer.subarray(FRAME_HEADER_SIZE, FRAME_HEADER_SIZE + jpegSize);
        buffer = buffer.subarray(FRAME_HEADER_SIZE + jpegSize);
        this.onFrame(this.printer.id, jpeg.toString('base64'));
      }
    });

    const scheduleReconnect = (err) => {
      if (err) {
        console.warn(`[Bambu CAM ${this.printer.name}]`, err.message || err);
        if (!this.status.online && this.status.connectionState === 'connecting') {
          this.status.connectionState = 'offline';
          this.emitStatus();
        }
      }
      if (this.camSocket === socket) {
        this.camSocket.removeAllListeners();
        this.camSocket.on('error', () => {});
        this.camSocket.destroy();
        this.camSocket = null;
      }
      if (!this.stopped && !this.camTimer) {
        this.camTimer = setTimeout(() => {
          this.camTimer = null;
          this.connectCamera();
        }, RECONNECT_DELAY_MS);
      }
    };

    socket.on('error', (err) => scheduleReconnect(err));
    socket.on('close', () => scheduleReconnect(null));
  }

  connectMqtt() {
    const ip = String(this.printer.ip || '').trim();
    const accessCode = String(this.printer.accessCode || '').trim();
    const serial = (this.printer.serial || '').trim().toUpperCase();
    if (this.stopped || !ip || !accessCode || !serial) {
      if (!this.stopped) {
        this.status.connectionState = 'offline';
        this.emitStatus();
      }
      return;
    }

    this.cleanupMqttClient();
    const myId = ++this.mqttConnId;
    this.isConnecting = true;

    const client = mqtt.connect({
      host: ip,
      port: BAMBU_MQTT_PORT,
      protocol: 'mqtts',
      protocolVersion: 4,
      clean: true,
      username: 'bblp',
      password: accessCode,
      rejectUnauthorized: false,
      checkServerIdentity: () => undefined,
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.2',
      connectTimeout: 8000,
      reconnectPeriod: 10000,
      keepalive: 30,
      clientId: `printdeck_${String(this.printer.id).slice(0, 8)}_${Date.now().toString(36)}`,
    });
    this.mqttClient = client;

    const reportTopic = `device/${serial}/report`;
    const requestTopic = `device/${serial}/request`;
    let loggedFirstPrint = false;

    client.on('connect', () => {
      if (this.stopped || myId !== this.mqttConnId) return;
      this.isConnecting = false;
      console.log(`[Bambu MQTT ${this.printer.name}] Connected -> ${reportTopic}`);
      this.status.online = true;
      this.status.connectionState = 'connected';
      this.emitStatus();
      if (serial) {
        client.subscribe(reportTopic, { qos: 0 }, (err) => {
          if (this.stopped || myId !== this.mqttConnId) return;
          if (err) {
            console.warn(`[Bambu MQTT ${this.printer.name}] Error: ${err.code || ''} ${err.message}`);
            return;
          }
          client.publish(
            requestTopic,
            JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }),
            { qos: 0 }
          );
        });
      }
    });

    client.on('packetreceive', (packet) => {
      if (this.stopped || myId !== this.mqttConnId) return;
      if (packet && packet.cmd === 'connack' && packet.returnCode !== 0) {
        console.warn(`[Bambu MQTT ${this.printer.name}] CONNACK returnCode: ${packet.returnCode}`);
      }
    });

    client.on('message', (_topic, payload) => {
      if (this.stopped || myId !== this.mqttConnId) return;
      this.isConnecting = false;
      try {
        const msg = JSON.parse(payload.toString('utf8'));
        const print = msg && (msg.print || msg);
        if (!print || typeof print !== 'object') return;

        if (!loggedFirstPrint) {
          loggedFirstPrint = true;
          console.log(
            `[Bambu MQTT ${this.printer.name}] First report: state=${print.gcode_state}, mc_percent=${print.mc_percent}, layer_num=${print.layer_num}`
          );
        }

        const wasOffline = !this.status.online;
        let changed = false;
        if (print.mc_percent !== undefined) {
          this.status.percent = Number(print.mc_percent);
          changed = true;
        }
        if (print.layer_num !== undefined) {
          this.status.layer = Number(print.layer_num);
          changed = true;
        }
        if (print.total_layer_num !== undefined) {
          this.status.totalLayers = Number(print.total_layer_num);
          changed = true;
        }
        if (print.mc_remaining_time !== undefined) {
          this.status.remainingMin = Number(print.mc_remaining_time);
          changed = true;
        }
        if (print.gcode_state !== undefined) {
          this.status.state = String(print.gcode_state);
          changed = true;
        }
        if (print.subtask_name !== undefined || print.gcode_file !== undefined) {
          const rawName = String(print.subtask_name || print.gcode_file || '').trim();
          this.status.filename = rawName || null;
          changed = true;
        }
        if (print.print_error !== undefined) {
          this.lastPrintError = Number(print.print_error) || 0;
        }
        if (Array.isArray(print.hms)) {
          this.lastHms = print.hms;
        }
        if (Array.isArray(print.lights_report)) {
          const chamber = print.lights_report.find((item) => item && item.node === 'chamber_light');
          if (chamber) {
            const nextLight = chamber.mode === 'on';
            if (this.status.lightOn !== nextLight) {
              this.status.lightOn = nextLight;
              changed = true;
            }
          }
        }
        if (
          print.print_error !== undefined ||
          Array.isArray(print.hms) ||
          print.gcode_state !== undefined
        ) {
          const nextError = formatBambuError(this.lastPrintError, this.lastHms, this.status.state);
          if (this.updateErrorState(nextError)) {
            changed = true;
          }
        }
        if (changed || wasOffline) {
          this.status.online = true;
          this.status.connectionState = 'connected';
          this.emitStatus();
        }
      } catch {
      }
    });

    const markOffline = (err) => {
      if (this.stopped || myId !== this.mqttConnId) return;
      this.isConnecting = false;
      if (err) {
        console.warn(`[Bambu MQTT ${this.printer.name}] Error: ${err.code || ''} ${err.message}`);
      }
      this.clearErrorState();
      if (this.status.online || this.status.connectionState !== 'offline') {
        this.status.online = false;
        this.status.connectionState = 'offline';
        this.emitStatus();
      }
    };

    client.on('error', (err) => markOffline(err));
    client.on('close', () => markOffline(null));
    client.on('offline', () => markOffline(null));
  }

  async setLight(on) {
    if (this.stopped) return { ok: false };
    const serial = (this.printer.serial || '').trim().toUpperCase();
    if (!this.mqttClient || !this.mqttClient.connected || !serial) {
      return { ok: false };
    }
    const nextOn = Boolean(on);
    this.mqttClient.publish(
      `device/${serial}/request`,
      JSON.stringify({
        system: {
          sequence_id: '0',
          command: 'ledctrl',
          led_node: 'chamber_light',
          led_mode: nextOn ? 'on' : 'off',
          led_on_time: 500,
          led_off_time: 500,
          loop_times: 0,
          interval_time: 0,
        },
      }),
      { qos: 0 }
    );
    this.status.lightOn = nextOn;
    this.emitStatus();
    return { ok: true, lightOn: nextOn };
  }

  checkNow() {
    if (this.stopped) {
      return { ok: false };
    }
    try {
      const serial = (this.printer.serial || '').trim().toUpperCase();
      if (this.mqttClient?.connected) {
        if (serial) {
          this.mqttClient.publish(
            `device/${serial}/request`,
            JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }),
            { qos: 0 }
          );
        }
        if (!this.status.online) {
          this.status.online = true;
          this.status.connectionState = 'connected';
          this.emitStatus();
        }
        return { ok: true, alreadyOnline: true };
      }
      if (this.isConnecting) {
        return { ok: true, connecting: true };
      }
      this.connectMqtt();
      if (!this.camSocket && !this.stopped) {
        clearTimeout(this.camTimer);
        this.camTimer = null;
        this.connectCamera();
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, detail: err?.message || 'checkNow failed' };
    }
  }
}

module.exports = { BambuDriver };
