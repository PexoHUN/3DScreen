const crypto = require('crypto');

const APP_CREDENTIALS = [
  {
    appId: 'YzfeftUVcZ6twZw1OoVKPRFYTrGEg01Q',
    appSecret: '4G91qSoboqYO4Y0XJ0LPPKIsq8reH4vz',
  },
  {
    appId: 'oeVkj2lYFGnJu5XUtWisfW4utiN4u9Mq',
    appSecret: '6Nz4n0xA8s8qdxQf2GqurZj2Fs55FUvM',
  },
];

function makeNonce() {
  return crypto.randomBytes(4).toString('hex');
}

function signPayload(bodyStr, appSecret) {
  return crypto.createHmac('sha256', appSecret).update(bodyStr).digest('base64');
}

const SINGLE_CH_MODELS = /^(SWP1|SW1|S26|MINI)/i;
const SINGLE_CH_UIIDS = new Set([1, 6, 14, 15, 32, 77, 78, 138, 182, 190, 210]);
const TWO_CH_UIIDS = new Set([2, 7, 139, 161, 211]);
const THREE_CH_UIIDS = new Set([3, 8, 140]);
const FOUR_CH_UIIDS = new Set([4, 9, 126, 141, 162, 212]);

function resolveOutlets(d, params, channelNames) {
  const model = String(d.productModel || d.extra?.model || '');
  const uiid = Number(d.extra?.uiid);
  const switches = Array.isArray(params.switches) ? params.switches : [];
  const namedOutlets = Object.keys(channelNames)
    .filter((k) => /^\d+$/.test(k) && String(channelNames[k] || '').trim() !== '')
    .map(Number)
    .sort((a, b) => a - b);

  if (SINGLE_CH_MODELS.test(model) || SINGLE_CH_UIIDS.has(uiid)) {
    return [0];
  }
  if (namedOutlets.length > 1) {
    return namedOutlets;
  }
  if (TWO_CH_UIIDS.has(uiid)) {
    return [0, 1];
  }
  if (THREE_CH_UIIDS.has(uiid)) {
    return [0, 1, 2];
  }
  if (FOUR_CH_UIIDS.has(uiid)) {
    return [0, 1, 2, 3];
  }
  if (switches.length > 1 && switches.length < 4) {
    return switches.map((s, idx) => (typeof s.outlet === 'number' ? s.outlet : idx));
  }
  return [0];
}

function normalizeDevice(item) {
  const d = item?.itemData || item || {};
  const params = d.params || {};
  const switches = Array.isArray(params.switches) ? params.switches : [];
  const usesSwitchesArray = switches.length > 0;
  const pulses = Array.isArray(params.pulses) ? params.pulses : [];
  const channelNames =
    d.tags?.ck_channel_name && typeof d.tags.ck_channel_name === 'object'
      ? d.tags.ck_channel_name
      : {};

  const outlets = resolveOutlets(d, params, channelNames);
  const isMultiChannel = outlets.length > 1;

  const channels = outlets.map((outlet) => {
    const sw = switches.find((s) => Number(s.outlet) === outlet) || switches[outlet];
    const isOn = usesSwitchesArray ? sw?.switch === 'on' : params.switch === 'on';
    const rawName = channelNames[String(outlet)];
    const name =
      typeof rawName === 'string' && rawName.trim() ? rawName.trim() : `CH${outlet + 1}`;
    const pulseObj = pulses.find((p) => Number(p.outlet) === outlet);
    const isPulse = Boolean(
      (pulseObj && pulseObj.pulse === 'on') || (!usesSwitchesArray && params.pulse === 'on')
    );
    const pulseWidth = isPulse ? Number(pulseObj?.width || params.pulseWidth) || 0 : 0;
    return { outlet, name, isOn, isPulse, pulseWidth };
  });

  const first = channels[0] || { isOn: false, isPulse: false, pulseWidth: 0 };
  const rawMainChName = channelNames['0'];
  const channelName =
    typeof rawMainChName === 'string' && rawMainChName.trim() ? rawMainChName.trim() : '';

  return {
    id: String(d.deviceid || ''),
    name: String(d.name || d.deviceid || 'eWeLink'),
    model: String(d.productModel || d.extra?.model || ''),
    online: Boolean(d.online),
    usesSwitchesArray,
    isMultiChannel,
    isOn: first.isOn,
    isPulse: first.isPulse,
    pulseWidth: first.pulseWidth,
    channelName,
    channels,
  };
}

class EwelinkClient {
  constructor(saved = null, onTokensUpdated = null) {
    this.region = saved?.region || 'eu';
    this.email = saved?.email || '';
    this.at = saved?.at || '';
    this.rt = saved?.rt || '';
    this.credIndex = Number.isInteger(saved?.credIndex) ? saved.credIndex : 0;
    this.onTokensUpdated = typeof onTokensUpdated === 'function' ? onTokensUpdated : null;
    this.devices = [];
  }

  getCredential() {
    return APP_CREDENTIALS[this.credIndex] || APP_CREDENTIALS[0];
  }

  getBaseUrl(region = this.region) {
    return `https://${region || 'eu'}-apia.coolkit.cc`;
  }

  exportAuth() {
    if (!this.at) return null;
    return {
      region: this.region,
      email: this.email,
      at: this.at,
      rt: this.rt,
      credIndex: this.credIndex,
    };
  }

  clearAuth() {
    this.email = '';
    this.at = '';
    this.rt = '';
    this.devices = [];
  }

  async login({ email, password, region = 'eu', countryCode = '+36' }) {
    const cleanEmail = String(email || '').trim();
    const cleanPassword = String(password || '');
    if (!cleanEmail || !cleanPassword) {
      throw new Error('Add meg az e-mail címet és a jelszót.');
    }

    const payload = JSON.stringify({
      email: cleanEmail,
      password: cleanPassword,
      countryCode: String(countryCode || '+36').trim() || '+36',
    });

    let lastError = 'Sikertelen bejelentkezés';

    for (let idx = 0; idx < APP_CREDENTIALS.length; idx++) {
      const cred = APP_CREDENTIALS[idx];
      let targetRegion = String(region || 'eu').trim().toLowerCase() || 'eu';

      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch(`${this.getBaseUrl(targetRegion)}/v2/user/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CK-Appid': cred.appId,
            'X-CK-Nonce': makeNonce(),
            Authorization: `Sign ${signPayload(payload, cred.appSecret)}`,
          },
          body: payload,
        });

        const json = await res.json().catch(() => ({}));
        if (json?.error === 10004 && json?.data?.region && json.data.region !== targetRegion) {
          targetRegion = String(json.data.region).toLowerCase();
          continue;
        }

        if (json?.error === 0 && json?.data?.at) {
          this.region = targetRegion;
          this.email = String(json.data.user?.email || cleanEmail);
          this.at = String(json.data.at);
          this.rt = String(json.data.rt || '');
          this.credIndex = idx;
          return {
            region: this.region,
            email: this.email,
            at: this.at,
            rt: this.rt,
          };
        }

        lastError = json?.msg || `CoolKit hiba (${json?.error ?? res.status})`;
        if (json?.error === 10001 || json?.error === 10002 || json?.error === 10003) {
          throw new Error(lastError);
        }
        break;
      }
    }

    throw new Error(lastError);
  }

  async refreshToken() {
    if (!this.rt) {
      throw new Error('Nincs refresh token');
    }
    const cred = this.getCredential();
    const payload = JSON.stringify({ rt: this.rt });
    const res = await fetch(`${this.getBaseUrl()}/v2/user/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CK-Appid': cred.appId,
        'X-CK-Nonce': makeNonce(),
        Authorization: `Sign ${signPayload(payload, cred.appSecret)}`,
      },
      body: payload,
    });
    const json = await res.json().catch(() => ({}));
    if (json?.error !== 0 || !json?.data?.at) {
      throw new Error(json?.msg || 'Token frissítés sikertelen');
    }
    this.at = String(json.data.at);
    if (json.data.rt) {
      this.rt = String(json.data.rt);
    }
    if (this.onTokensUpdated) {
      this.onTokensUpdated(this.exportAuth());
    }
    return this.at;
  }

  async requestAuthed(method, apiPath, bodyObj = null, retried = false) {
    if (!this.at) {
      throw new Error('Nincs bejelentkezve');
    }
    const cred = this.getCredential();
    const headers = {
      'X-CK-Appid': cred.appId,
      'X-CK-Nonce': makeNonce(),
      Authorization: `Bearer ${this.at}`,
    };
    const opts = { method, headers };
    if (bodyObj !== null) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(bodyObj);
    }

    const res = await fetch(`${this.getBaseUrl()}${apiPath}`, opts);
    const json = await res.json().catch(() => ({}));

    const needsRefresh =
      res.status === 401 ||
      res.status === 402 ||
      json?.error === 401 ||
      json?.error === 402;
    if (needsRefresh && !retried && this.rt) {
      await this.refreshToken();
      return this.requestAuthed(method, apiPath, bodyObj, true);
    }

    return { status: res.status, json };
  }

  async getDevices() {
    const { status, json } = await this.requestAuthed('GET', '/v2/device/thing?num=0');
    if (json?.error !== 0) {
      throw new Error(json?.msg || `Eszközlekérési hiba (${json?.error ?? status})`);
    }
    const list = Array.isArray(json?.data?.thingList) ? json.data.thingList : [];
    this.devices = list.map(normalizeDevice).filter((d) => d.id);
    return this.devices;
  }

  async setPower(deviceId, on, outlet = 0) {
    const id = String(deviceId || '').trim();
    if (!id) return { ok: false, error: 'Hiányzó eszközazonosító' };

    const dev = this.devices.find((d) => d.id === id);
    const nextSwitch = on ? 'on' : 'off';
    const outletIdx = Number(outlet) || 0;
    const params =
      dev?.usesSwitchesArray || dev?.isMultiChannel
        ? { switches: [{ outlet: outletIdx, switch: nextSwitch }] }
        : { switch: nextSwitch };

    try {
      const { status, json } = await this.requestAuthed('POST', '/v2/device/thing/status', {
        type: 1,
        id,
        params,
      });
      if (json?.error !== 0) {
        return { ok: false, error: json?.msg || `Kapcsolási hiba (${json?.error ?? status})` };
      }
      if (dev) {
        const ch = dev.channels.find((c) => c.outlet === outletIdx);
        if (ch) ch.isOn = Boolean(on);
        if (outletIdx === 0) dev.isOn = Boolean(on);
      }
      return { ok: true, isOn: Boolean(on) };
    } catch (err) {
      return { ok: false, error: err?.message || 'Kapcsolási hiba' };
    }
  }
}

module.exports = { EwelinkClient };
