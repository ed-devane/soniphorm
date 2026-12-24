// The Voice: one sound with a socket for each thing about it, so different movements (or
// anything else) can each shape part of the same sound.

import { after } from '../clock.js?v=109';
export const SCALES = {
  pentatonic: [0, 2, 4, 7, 9],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

// The note a number of scale steps above (or below) middle C. A fraction slides between two.
export function noteAt(step, scale = 'pentatonic') {
  const notes = SCALES[scale] ?? SCALES.pentatonic;
  const whole = (i) => 60 + 12 * Math.floor(i / notes.length) + notes[((i % notes.length) + notes.length) % notes.length];
  const low = Math.floor(step);
  return whole(low) + (whole(low + 1) - whole(low)) * (step - low);
}

// Which of the steps a value from 0 to 1 is on. It has to go a little past an edge before the
// step changes, so a hand resting on one doesn't chatter.
export function stepFor(value, count, before) {
  const at = Math.min(1, Math.max(0, value)) * count;
  const here = Math.min(count - 1, Math.floor(at));
  if (before === null || before > count - 1) return here;
  return at > before + 1.15 || at < before - 0.15 || value <= 0 || value >= 1 ? here : before;
}

// The steps passed through on the way from one to another, ending on the new one.
export const between = (from, to) => Array.from({ length: Math.abs(to - from) }, (_, i) => from + Math.sign(to - from) * (i + 1));

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// What each socket is at with nothing plugged in.
const EMPTY = { range: 0.5, tone: 0.7, length: 0.45, loud: 0.8 };
const ROLL = 0.035; // seconds between the notes of a fast move
const BEHIND = 0.3; // seconds of notes that may be waiting; any more are dropped
// The controller number each socket sends over MIDI. Fixed, so a mapping made once stays good.
export const CC = { range: 102, tone: 74, length: 103, loud: 11 };

// number: 1 to 4, which is also its MIDI channel. midi: { note(bytes), control(channel, cc, value, force) }.
export function createInstrument(getContext, getOutput, { number = 1, midi = null, wave: first = 'triangle', swap = null } = {}) {
  const id = number === 1 ? 'voice' : 'voice' + number;
  const channel = number - 1;
  let out = 'here';
  let octave = 0; // moves every note of this Voice
  let mapping = null; // the socket being mapped
  const due = new Set(); // MIDI notes of a roll still to be sent
  const sounding = new Map(); // MIDI note -> the timer that ends it
  let held = null; // the MIDI note held while gliding
  let filter = null;
  let loud = null;
  let gate = null;
  let drone = null;
  let droneGain = null;
  let wave = first;
  const is = { ...EMPTY };
  let step = null; // the step last on
  let steps = null; // the number of steps, when something is plugged into Steps
  let position = 0; // where Note last was, 0 to 1
  let gated = false; // something is plugged into Open
  let opened = false; // and it is open now
  let next = 0; // when the next note of a roll may start
  let played = 0; // when a note last started (ms)

  const open = () => !gated || opened;
  const cutoff = () => 250 * 2 ** (is.tone * 6);

  function build() {
    if (filter) return;
    const c = getContext();
    filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff();
    loud = c.createGain();
    loud.gain.value = is.loud;
    gate = c.createGain();
    gate.gain.value = open() ? 1 : 0;
    filter.connect(loud).connect(gate).connect(getOutput());
  }

  // Tone, loudness and Open act on notes already ringing.
  function shape() {
    if (!filter) return;
    const t = getContext().currentTime;
    filter.frequency.setTargetAtTime(cutoff(), t, 0.03);
    loud.gain.setTargetAtTime(is.loud, t, 0.03);
    gate.gain.setTargetAtTime(open() ? 1 : 0, t, 0.03);
  }

  const here = () => out !== 'midi';
  const away = () => Boolean(midi) && out !== 'here';
  const ring = () => 0.15 * 20 ** is.length;
  const velocity = (strength) => Math.max(1, Math.round(is.loud * strength * 127));

  function noteOff(note) {
    sounding.get(note)?.();
    if (sounding.delete(note)) midi.note([0x80 | channel, note, 0]);
  }
  function noteOn(note, lasting, strength = 1) {
    noteOff(note); // struck again while still on
    midi.note([0x90 | channel, note, velocity(strength)]);
    sounding.set(note, lasting ? after(lasting * 1000, () => noteOff(note)) : null);
  }
  function endNotes() {
    due.forEach((cancel) => cancel());
    due.clear();
    for (const note of [...sounding.keys()]) noteOff(note);
    held = null;
  }

  // A movement's notes roll one after another. A strike sounds at once, as hard as it was hit.
  function pluck(note, strength = 1, rolled = true) {
    const c = getContext();
    // Without a limit, a jittery movement queues notes faster than they can roll, and they
    // fall further and further into the future: silence, then a backlog.
    if (rolled && next > c.currentTime + BEHIND) return;
    const t = rolled ? Math.max(c.currentTime, next) : c.currentTime;
    if (rolled) next = t + ROLL;
    played = Date.now();
    note += 12 * octave;
    const length = ring();
    if (away()) {
      const timer = after((t - c.currentTime) * 1000, () => { due.delete(timer); noteOn(note, length, strength); });
      due.add(timer);
    }
    if (!here()) return;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = wave;
    osc.frequency.value = hz(note);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime((rolled ? 0.22 : 0.3) * strength, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(filter);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  function hold(note) {
    note += 12 * octave;
    // Over MIDI a glide goes out a step at a time.
    if (away() && Math.round(note) !== held) {
      if (held !== null) noteOff(held);
      held = Math.round(note);
      noteOn(held);
    }
    if (!here()) return;
    const c = getContext();
    if (!drone) {
      drone = c.createOscillator();
      droneGain = c.createGain();
      droneGain.gain.value = 0;
      drone.type = wave;
      drone.frequency.value = hz(note);
      drone.connect(droneGain).connect(filter);
      drone.start();
    }
    drone.frequency.setTargetAtTime(hz(note), c.currentTime, 0.03);
    droneGain.gain.setTargetAtTime(0.2, c.currentTime, 0.03);
  }

  const hushHere = () => droneGain?.gain.setTargetAtTime(0, getContext().currentTime, 0.05);
  const hush = () => { hushHere(); endNotes(); };

  return {
    id,
    number,
    name: 'Voice ' + number,
    from: 0, // 0 for the live body, or a loop from 1 to 4
    get wave() { return wave; },
    // What it is doing, for saying why it can or can't be heard.
    get state() { return { loud: is.loud, open: open(), played }; },
    set wave(type) { wave = type; if (drone) drone.type = type; },
    get out() { return out; },
    set out(value) { out = value; if (value === 'here') endNotes(); if (value === 'midi') hushHere(); },
    get octave() { return octave; },
    set octave(value) { octave = value; },
    get mapping() { return mapping; },
    set mapping(socket) { mapping = socket; },
    // Moves the controller being mapped by hand.
    nudge(value) { if (mapping) midi?.control(channel, CC[mapping], value, true); },
    targets: [['note', 'Note'], ['range', 'Range'], ['tone', 'Tone'], ['length', 'Length'], ['loud', 'Loudness'], ['strike', 'Strike'], ['open', 'Open'], ['steps', 'Steps'], ['notefrom', 'Note from'], ['rangefrom', 'Range from']]
      .map(([socket, label]) => ({ id: id + '.' + socket, label, kind: socket === 'open' || socket === 'strike' ? 'trigger' : 'value' })),
    set(target, value, from, exact, route) {
      const socket = target.slice(id.length + 1);
      if (socket === 'open') { opened = Boolean(value); build(); shape(); if (!opened) endNotes(); return; }
      // These two move another cable's start to a different movement.
      if (socket === 'notefrom' || socket === 'rangefrom') { swap?.(socket.slice(0, -4), value, from); return; }
      if (socket === 'steps') {
        const count = 2 + Math.round(value * 14);
        // Note's place is worked out again, so changing the number doesn't set off a run.
        if (count !== steps && step !== null) step = stepFor(position, count, null);
        steps = count;
        return;
      }
      if (socket === 'strike') {
        if (!value || !open()) return;
        build();
        // Each cable plays its own note; Range moves it an octave either way.
        pluck((route?.plays ?? 60) + 12 * Math.round((is.range - 0.5) * 2), route?.velocity ?? 1, false);
        return;
      }
      if (socket !== 'note') {
        is[socket] = value;
        shape();
        if (away()) midi.control(channel, CC[socket], value, mapping === socket);
        return;
      }
      build();
      const count = steps ?? route?.count ?? 8;
      position = value;
      const scale = route?.scale ?? 'pentatonic';
      // Range moves the notes up or down, an octave each way.
      const shift = Math.round((is.range - 0.5) * 2 * (SCALES[scale] ?? SCALES.pentatonic).length) + (route?.shift ?? 0);
      if (route?.glide) {
        step = null;
        hold(noteAt(value * (count - 1) + shift, scale));
        return;
      }
      hushHere();
      if (held !== null) { noteOff(held); held = null; }
      const now = stepFor(value, count, step);
      // The first reading only says where the movement starts.
      if (step !== null && open()) for (const i of between(Math.min(step, count - 1), now)) pluck(noteAt(i + shift, scale));
      step = now;
    },
    // The routes in use now. A socket with nothing plugged in goes back to its own setting.
    sync(routes) {
      const used = new Set(routes.map((r) => r.to));
      for (const socket of Object.keys(EMPTY)) if (!used.has(id + '.' + socket)) is[socket] = EMPTY[socket];
      // Only the held note: struck notes are left to finish.
      if (!used.has(id + '.note')) { step = null; hushHere(); if (held !== null) { noteOff(held); held = null; } }
      gated = used.has(id + '.open');
      if (!used.has(id + '.steps')) steps = null;
      shape();
    },
    // Note's cable now starts somewhere else: the next reading only says where it is.
    swapped() { step = null; },
    // The patch changed: the router will say again whether Open is open.
    repatched() { opened = false; step = null; hush(); },
    hush,
  };
}
