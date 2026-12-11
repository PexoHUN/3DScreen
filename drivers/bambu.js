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
    this.connectCamera();
    this.connectMqtt();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.camTimer);
    clearTimeout(this.mqttTimer);
    this.camTimer = null;
    this.mqttTimer = null;

    if (this.camSocket) {
      this.camSocket.removeAllListeners();
      this.camSocket.on('error', () => {});
      this.camSocket.destroy();
      this.camSocket = null;
    }

    if (this.mqttClient) {
      this.mqttClient.removeAllListeners();
      this.mqttClient.on('error', () => {});
      this.mqttClient.end(true);
      this.mqttClient = null;
    }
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
      return;
    }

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
      connectTimeout: 15000,
      reconnectPeriod: 5000,
      keepalive: 30,
      clientId: `3dscreen_${String(this.printer.id).slice(0, 8)}_${Date.now().toString(36)}`,
    });
    this.mqttClient = client;

    const reportTopic = `device/${serial}/report`;
    const requestTopic = `device/${serial}/request`;
    let loggedFirstPrint = false;

    client.on('connect', () => {
      if (this.stopped) return;
      console.log(`[Bambu MQTT ${this.printer.name}] Connected -> ${reportTopic}`);
      this.status.online = true;
      this.emitStatus();
      if (serial) {
        client.subscribe(reportTopic, { qos: 0 }, (err) => {
          if (err) {
            console.warn(`[Bambu MQTT ${this.printer.name}] Error: ${err.code || ''} ${err.message}`);
            return;
          }
          if (!this.stopped) {
            client.publish(
              requestTopic,
              JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }),
              { qos: 0 }
            );
          }
        });
      }
    });

    client.on('packetreceive', (packet) => {
      if (packet && packet.cmd === 'connack' && packet.returnCode !== 0) {
        console.warn(`[Bambu MQTT ${this.printer.name}] CONNACK returnCode: ${packet.returnCode}`);
      }
    });

    client.on('message', (_topic, payload) => {
      if (this.stopped) return;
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
        if (changed) {
          this.status.online = true;
          this.emitStatus();
        }
      } catch {
      }
    });

    const markOffline = (err) => {
      if (err) {
        console.warn(`[Bambu MQTT ${this.printer.name}] Error: ${err.code || ''} ${err.message}`);
      }
      if (this.status.online) {
        this.status.online = false;
        this.emitStatus();
      }
    };

    client.on('error', (err) => markOffline(err));
    client.on('close', () => markOffline(null));
    client.on('offline', () => markOffline(null));
  }
}

module.exports = { BambuDriver };
