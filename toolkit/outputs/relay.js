// Sends values to other devices through a free public MQTT broker.

import { NOTES } from './synth.js?v=8';

export const BROKER = 'wss://broker.hivemq.com:8884/mqtt';
export const topicFor = (channel) => 'soniphorm/toolkit/' + channel;
const NAMES = ['A', 'B', 'C', 'D'];
// The standard Bluetooth MIDI service, which any Bluetooth MIDI device offers.
export const BLE_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const BLE_CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';
// MIDI is sent on channel 1: controllers 20 to 23, and notes.
const CCS = [20, 21, 22, 23];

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
  const held = new Set(); // MIDI notes still on
  const following = new Map(); // "follow" target: the note each input is holding

  let ble = null; // the Bluetooth MIDI device, once connected: { device, char }
  let bleQueue = Promise.resolve(); // writes go one after another, so none is lost
  const live = () => Boolean(client?.connected || ble);

  function startTimer() { timer ??= setInterval(flush, 50); }
  function stopTimer() { if (!live()) { clearInterval(timer); timer = null; } }

  // A message goes to the internet relay and, if it is MIDI, to the Bluetooth device.
  function publish(message) {
    if (client?.connected) client.publish(topic, JSON.stringify(message), { qos: 0 });
    if (ble && message.midi) {
      const packet = new Uint8Array([0x80, 0x80, ...message.midi]); // two timestamp bytes, then the message
      const { char } = ble;
      bleQueue = bleQueue.then(() => char.writeValueWithoutResponse(packet)).catch(() => {});
    }
  }

  function flush() {
    if (!live()) return;
    for (const messages of waiting.values()) messages.forEach(publish);
    waiting.clear();
  }

  // Ends every note that is still on, wherever it is going.
  function endNotes() {
    for (const note of held) publish({ midi: [0x80, note, 0] });
    held.clear();
    following.clear();
    waiting.clear();
  }

  function closeInternet() {
    endNotes();
    client?.end(!client.connected); // let the note-offs go out first
    client = null;
    stopTimer();
  }

  // Each input keeps its own note, so a silent one doesn't cut off another.
  function follow(from, note) {
    const before = following.get(from) ?? 0;
    if (note === before) return;
    following.delete(from);
    const sounding = (n) => [...following.values()].includes(n);
    const messages = waiting.get('note-follow') ?? [];
    if (before && !sounding(before)) { messages.push({ midi: [0x80, before, 0] }); held.delete(before); }
    if (note) {
      if (!sounding(note)) { messages.push({ midi: [0x90, note, 100] }); held.add(note); }
      following.set(from, note);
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
      ...CCS.map((n) => ({ id: 'relay.cc' + n, label: 'MIDI controller ' + n, kind: 'value' })),
      ...NOTES.map((n) => ({ id: 'relay.note' + n, label: 'MIDI note ' + n, kind: 'trigger' })),
    ],
    set(target, value, from, exact) {
      if (!live()) return;
      const name = target.slice('relay.'.length);
      if (name === 'follow') {
        const note = exact ?? Math.round(value * 127);
        return follow(from, note);
      }
      let message = { name, value: Math.round(value * 1000) / 1000 };
      if (name.startsWith('cc')) message = { midi: [0xb0, Number(name.slice(2)), Math.round(value * 127)] };
      if (name.startsWith('note')) {
        const note = Number(name.slice(4));
        message = { midi: value ? [0x90, note, 100] : [0x80, note, 0] };
        if (value) held.add(note); else held.delete(note);
      }
      // Values only need the latest reading; triggers and notes keep every on and off.
      const every = name.startsWith('trigger') || name.startsWith('note');
      waiting.set(name, [...(every ? waiting.get(name) ?? [] : []), message]);
    },
    rest(from) { if (live()) follow(from, 0); }, // let go of one input's note
    release() { if (live()) for (const from of [...following.keys()]) follow(from, 0); },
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
