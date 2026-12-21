// MIDI in: controllers and notes from USB or Bluetooth MIDI devices the browser can see.
// Signals appear as they are heard (midi.cc20, midi.note60), and are kept once they are in a patch.

// Reads one MIDI message. Returns { id, value } with value 0 to 1, or null for anything not used.
export function parseMessage([status, a = 0, b = 0]) {
  const kind = status & 0xf0;
  if (status >= 0xf0) return null; // clock and system messages
  if (kind === 0xb0) return { id: 'midi.cc' + a, value: b / 127 };
  if (kind === 0x90) return { id: 'midi.note' + a, value: b / 127 }; // velocity 0 is a note off
  if (kind === 0x80) return { id: 'midi.note' + a, value: 0 };
  if (kind === 0xe0) return { id: 'midi.bend', value: ((b << 7) | a) / 16383 };
  return null;
}

const labelOf = (id) => id === 'midi.bend' ? 'Pitch bend'
  : id.startsWith('midi.cc') ? 'Controller ' + id.slice(7) : 'Note ' + id.slice(9);
const order = (id) => (id === 'midi.bend' ? -1 : Number(id.replace(/\D/g, '')) + (id.startsWith('midi.note') ? 1000 : 0));

export function createMidi() {
  let access = null;
  let send = null;
  let status = () => {};
  let learning = null;
  const known = new Set(['midi.bend']);

  function names() {
    const list = [...access.inputs.values()].map((input) => input.name);
    status(list.length ? 'Listening to ' + list.join(', ') + '.' : 'No MIDI device found. Plug one in or pair it.');
  }
  function onMessage(event) {
    const message = parseMessage(event.data);
    if (!message) return;
    known.add(message.id);
    send(message.id, message.value, message.id.startsWith('midi.note') ? (message.value ? 1 : 0) : undefined);
    if (learning) { const { callback } = learning; learning = null; callback(message.id); }
  }
  function attach() {
    for (const input of access.inputs.values()) input.onmidimessage = onMessage;
    names();
  }

  const midi = {
    id: 'midi',
    name: 'MIDI in',
    get signals() {
      return [...known].sort((a, b) => order(a) - order(b)).map((id) => ({ id, label: labelOf(id) }));
    },
    remember(id) { if (id.startsWith('midi.')) known.add(id); },
    learn(callback) { learning = { callback }; },
    cancelLearn() { learning = null; },
    async start(emit, { status: say }) {
      send = emit;
      status = say;
      access = await navigator.requestMIDIAccess();
      access.onstatechange = attach;
      attach();
    },
    stop() {
      learning = null;
      if (!access) return;
      for (const input of access.inputs.values()) input.onmidimessage = null;
      access.onstatechange = null;
      access = null;
    },
  };
  return midi;
}
