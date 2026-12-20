// Sends values to other devices through a free public MQTT broker.

export const BROKER = 'wss://broker.hivemq.com:8884/mqtt';
export const topicFor = (channel) => 'soniphorm/toolkit/' + channel;
const NAMES = ['A', 'B', 'C', 'D'];
// MIDI is sent on channel 1: controllers 20 to 23, and notes.
const CCS = [20, 21, 22, 23];
const NOTES = [60, 64, 67, 72];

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
  const sounding = new Map(); // note targets: the note each one started
  const following = new Map(); // "follow" target: the note each input is holding

  function flush() {
    if (!client?.connected) return;
    for (const messages of waiting.values()) {
      for (const message of messages) client.publish(topic, JSON.stringify(message), { qos: 0 });
    }
    waiting.clear();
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
    snap: (note) => note, // the chosen scale, set by the page
    noteFor: (i) => NOTES[i],
    targets: [
      { id: 'relay.follow', label: 'MIDI: follow the note', kind: 'value' },
      ...NAMES.map((n) => ({ id: 'relay.value' + n, label: 'Send value ' + n, kind: 'value' })),
      ...NAMES.map((n) => ({ id: 'relay.trigger' + n, label: 'Send trigger ' + n, kind: 'trigger' })),
      ...CCS.map((n) => ({ id: 'relay.cc' + n, label: 'MIDI controller ' + n, kind: 'value' })),
      ...NOTES.map((n, i) => ({ id: 'relay.note' + n, label: 'MIDI note ' + (i + 1), kind: 'trigger' })),
    ],
    set(target, value, from, exact) {
      if (!client?.connected) return;
      const name = target.slice('relay.'.length);
      if (name === 'follow') {
        const note = exact ?? Math.round(value * 127);
        return follow(from, note && from !== 'keys.note' ? relay.snap(note) : note); // keys play as pressed
      }
      let message = { name, value: Math.round(value * 1000) / 1000 };
      if (name.startsWith('cc')) message = { midi: [0xb0, Number(name.slice(2)), Math.round(value * 127)] };
      if (name.startsWith('note')) {
        const note = value ? relay.noteFor(NOTES.indexOf(Number(name.slice(4)))) : sounding.get(name);
        if (note === undefined) return;
        message = { midi: value ? [0x90, note, 100] : [0x80, note, 0] };
        if (value) { held.add(note); sounding.set(name, note); }
        else { held.delete(note); sounding.delete(name); }
      }
      // Values only need the latest reading; triggers and notes keep every on and off.
      const every = name.startsWith('trigger') || name.startsWith('note');
      waiting.set(name, [...(every ? waiting.get(name) ?? [] : []), message]);
    },
    release() { if (client?.connected) for (const from of [...following.keys()]) follow(from, 0); },
    async connect(channel, onState) {
      await loadMqtt();
      this.disconnect();
      topic = topicFor(channel);
      client = window.mqtt.connect(BROKER, { reconnectPeriod: 2000 });
      client.on('connect', () => onState('Connected. Sending on channel ' + channel + '.'));
      client.on('reconnect', () => onState('Reconnecting...'));
      client.on('error', (e) => onState('Connection problem: ' + e.message));
      timer = setInterval(flush, 50);
    },
    disconnect() {
      clearInterval(timer);
      if (client?.connected) {
        for (const note of held) client.publish(topic, JSON.stringify({ midi: [0x80, note, 0] }), { qos: 0 });
      }
      held.clear();
      following.clear();
      sounding.clear();
      waiting.clear();
      client?.end(!client.connected); // let the note-offs go out first
      client = null;
    },
  };
  return relay;
}
