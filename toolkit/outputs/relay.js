// Sends values to other devices: through a free public MQTT broker, to a Bluetooth MIDI device,
// or out of a USB MIDI port (on an Android phone, the cable to a computer).

import { every } from '../clock.js?v=109';
export const BROKER = 'wss://broker.hivemq.com:8884/mqtt';
export const topicFor = (channel) => 'soniphorm/toolkit/' + channel;
const NAMES = ['A', 'B', 'C', 'D'];
// The standard Bluetooth MIDI service, which any Bluetooth MIDI device offers.
export const BLE_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const BLE_CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';
// A note still sounding is kept as its channel and note together.
const keyOf = (channel, note) => (channel << 7) | note;

export function loadMqtt() {
  if (window.mqtt) return Promise.resolve();
  return new Promise((done, fail) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js';
    script.onload = done;
    script.onerror = () => fail(new Error('The connection library did not load. Check the internet.'));
    document.head.append(script);
  });
}

export function createRelay() {
  let client = null;
  let topic = '';
  const waiting = new Map(); // readings not yet sent, at most 20 sends a second
  let timer = null;
  const held = new Set(); // MIDI notes still on, as channel and note
  const following = new Map(); // "follow" target: the note each input is holding

  let ble = null; // the Bluetooth MIDI device, once connected: { device, char }
  let bleQueue = Promise.resolve(); // writes go one after another, so none is lost
  let usb = null; // a Web MIDI output, once chosen: { access, output }
  const live = () => Boolean(client?.connected || ble || usb);

  function startTimer() { timer ??= every(50, flush); }
  function stopTimer() { if (!live()) { timer?.(); timer = null; } }

  // A message goes to the internet relay and, if it is MIDI, to the Bluetooth device and the USB port.
  function publish(message) {
    if (client?.connected) client.publish(topic, JSON.stringify(message), { qos: 0 });
    if (usb && message.midi) {
      try { usb.output.send(message.midi); } catch (error) {
        // Say so once, rather than for every message that follows.
        if (!usb.failed) { usb.failed = true; relay.onUsbError(error.message || String(error)); }
      }
    }
    if (ble && message.midi) {
      const packet = new Uint8Array([0x80, 0x80, ...message.midi]); // two timestamp bytes, then the message
      const { char } = ble;
      bleQueue = bleQueue.then(() => char.writeValueWithoutResponse(packet)).catch(() => {});
    }
  }

  // Something that glides, such as tilt, would change its note hundreds of times a second.
  // It may change note at most 8 times a second, and the latest wanted note is the one played.
  const gliding = new Map(); // input -> { note, channel } wanted
  const changedAt = new Map(); // input -> when its note last changed
  const lastCC = new Map(); // controller slot -> the value last sent

  function flush() {
    if (!live()) return;
    const now = performance.now();
    for (const [from, want] of gliding) {
      if (now - (changedAt.get(from) ?? 0) < 125) continue;
      gliding.delete(from);
      changedAt.set(from, now);
      follow(from, want.note, want.channel);
    }
    for (const messages of waiting.values()) messages.forEach(publish);
    waiting.clear();
  }

  // Ends every note that is still on, wherever it is going.
  function endNotes() {
    for (const key of held) publish({ midi: [0x80 | (key >> 7), key & 127, 0] });
    held.clear();
    following.clear();
    gliding.clear();
    lastCC.clear();
    waiting.clear();
  }

  function closeInternet() {
    endNotes();
    client?.end(!client.connected); // let the note-offs go out first
    client = null;
    stopTimer();
  }

  // Each input keeps its own note, so a silent one doesn't cut off another.
  function follow(from, note, channel = 0) {
    const key = note ? keyOf(channel, note) : 0;
    const before = following.get(from) ?? 0;
    if (key === before) return;
    following.delete(from);
    const sounding = (k) => [...following.values()].includes(k);
    const messages = waiting.get('note-follow') ?? [];
    if (before && !sounding(before)) { messages.push({ midi: [0x80 | (before >> 7), before & 127, 0] }); held.delete(before); }
    if (key) {
      if (!sounding(key)) { messages.push({ midi: [0x90 | channel, note, 100] }); held.add(key); }
      following.set(from, key);
    }
    if (messages.length) waiting.set('note-follow', messages);
  }

  const relay = {
    id: 'relay',
    name: 'Send',
    targets: [
      { id: 'relay.follow', label: 'MIDI: follow the note', kind: 'value' },
      ...NAMES.map((n) => ({ id: 'relay.value' + n, label: 'Send value ' + n, kind: 'value' })),
      ...NAMES.map((n) => ({ id: 'relay.trigger' + n, label: 'Send trigger ' + n, kind: 'trigger' })),
      { id: 'relay.cc', label: 'MIDI controller', kind: 'value' }, // which controller and channel are set on each route
      { id: 'relay.note', label: 'MIDI note', kind: 'trigger' }, // which note and channel are set on each route
    ],
    set(target, value, from, exact, route) {
      if (!live() || relay.solo) return;
      let name = target.slice('relay.'.length);
      const channel = Math.min(16, Math.max(1, Number(route?.channel) || 1)) - 1;
      if (name === 'follow') {
        if (exact !== undefined) return follow(from, exact, channel); // a played note goes straight out
        // A moving value is played on a scale of four octaves, C2 to C6, and eased as above.
        gliding.set(from, { note: value > 0 ? 36 + Math.round(value * 48) : 0, channel });
        return;
      }
      if (name === 'note') name += route?.note ?? 60;
      if (name === 'cc') name += route?.cc ?? 20;
      let message = { name, value: Math.round(value * 1000) / 1000 };
      if (name.startsWith('cc')) {
        const level = Math.round(value * 127);
        const slotKey = name + '@' + channel;
        if (lastCC.get(slotKey) === level) return; // nothing new to say
        lastCC.set(slotKey, level);
        message = { midi: [0xb0 | channel, Number(name.slice(2)), level] };
      }
      if (name.startsWith('note')) {
        const note = Number(name.slice(4));
        const velocity = route?.velocity === undefined ? 100 : Math.max(1, Math.round(route.velocity * 127)); // a struck pad segment says how hard
        message = { midi: value ? [0x90 | channel, note, velocity] : [0x80 | channel, note, 0] };
        if (value) held.add(keyOf(channel, note)); else held.delete(keyOf(channel, note));
      }
      // Values only need the latest reading; triggers and notes keep every on and off.
      const every = name.startsWith('trigger') || name.startsWith('note');
      const slot = name.startsWith('cc') || name.startsWith('note') ? name + '@' + channel : name;
      waiting.set(slot, [...(every ? waiting.get(slot) ?? [] : []), message]);
    },
    // MIDI for a control that sends straight out, such as the Drive remote. False if nothing is connected.
    direct(bytes) {
      if (!live()) return false;
      const [status, note, velocity] = bytes;
      const on = (status & 0xf0) === 0x90 && velocity > 0;
      if (on && relay.solo) return false;
      const off = (status & 0xf0) === 0x80 || ((status & 0xf0) === 0x90 && !velocity);
      if (on) held.add(keyOf(status & 15, note));
      else if (off) held.delete(keyOf(status & 15, note));
      publish({ midi: bytes });
      return true;
    },
    // While a controller is being mapped, only what is forced through gets sent.
    solo: false,
    get connected() { return live(); },
    // A MIDI controller from 0 to 1, sent with the other values, latest wins.
    control(channel, number, value, force) {
      if (!live() || (relay.solo && !force)) return;
      const level = Math.round(value * 127);
      const slot = 'cc' + number + '@' + channel;
      if (lastCC.get(slot) === level) return;
      lastCC.set(slot, level);
      waiting.set(slot, [{ midi: [0xb0 | channel, number, level] }]);
    },
    rest(from) { gliding.delete(from); if (live()) follow(from, 0); }, // let go of one input's note
    release() { if (live()) endNotes(); }, // lets go of every note
    async connect(channel, onState) {
      await loadMqtt();
      closeInternet();
      topic = topicFor(channel);
      client = window.mqtt.connect(BROKER, { reconnectPeriod: 2000 });
      client.on('connect', () => onState('Connected. Sending on channel ' + channel + '.'));
      client.on('reconnect', () => onState('Reconnecting...'));
      client.on('error', (e) => onState('Connection problem: ' + e.message));
      startTimer();
    },
    disconnect: closeInternet,
    get bluetooth() { return ble?.device.name || (ble ? 'Bluetooth device' : ''); },
    onBluetoothLost: () => {},
    async connectBluetooth() {
      if (!navigator.bluetooth) throw new Error('This browser cannot use Bluetooth. On an iPhone, use the Bluefy browser.');
      const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [BLE_SERVICE] }] });
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(BLE_SERVICE);
      const char = await service.getCharacteristic(BLE_CHARACTERISTIC);
      device.addEventListener('gattserverdisconnected', () => {
        if (ble?.device !== device) return; // we closed it ourselves
        ble = null;
        held.clear();
        following.clear();
        waiting.clear();
        stopTimer();
        relay.onBluetoothLost();
      });
      ble = { device, char };
      startTimer();
    },
    // USB MIDI out: any MIDI output this browser can see. On an Android phone in USB MIDI mode,
    // that is the cable to the computer, which then sees the phone as a MIDI device.
    get usb() { return usb?.output.name || ''; },
    onUsbLost: () => {},
    onUsbError: () => {}, // told once when the port refuses a message
    async usbOutputs() {
      if (!navigator.requestMIDIAccess) throw new Error('This browser cannot use MIDI.');
      const access = await navigator.requestMIDIAccess();
      return { access, outputs: [...access.outputs.values()].filter((o) => o.state !== 'disconnected') };
    },
    useUsb(access, output) {
      usb = { access, output };
      access.onstatechange = (e) => {
        if (e.port.id !== usb?.output.id || e.port.state !== 'disconnected') return;
        usb = null;
        held.clear();
        following.clear();
        waiting.clear();
        stopTimer();
        relay.onUsbLost();
      };
      startTimer();
    },
    disconnectUsb() {
      if (!usb) return;
      endNotes();
      usb.access.onstatechange = null;
      usb = null;
      stopTimer();
    },
    disconnectBluetooth() {
      if (!ble) return;
      endNotes();
      const { device } = ble;
      ble = null;
      stopTimer();
      bleQueue = bleQueue.then(() => device.gatt.disconnect());
    },
  };
  return relay;
}
