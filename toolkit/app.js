// Wires the inputs, the patch and the outputs to the page.

import { createRouter, newRoute, isSwitch } from './router.js?v=106';
import { createTilt } from './sources/tilt.js?v=29';
import { createMic } from './sources/mic.js?v=109';
import { noteName } from './sources/pitch.js?v=29';
import { createCamera } from './sources/camera.js?v=109';
import { createLoops } from './controls/loops.js?v=109';
import { createPatcher } from './controls/patcher.js?v=110';
import { createQwerty, whenKeyboard, CODES } from './controls/qwerty.js?v=91';
import { setupPicture } from './controls/picture.js?v=82';
import { createGps } from './sources/gps.js?v=43';
import { drawMap } from './controls/gpsmap.js?v=43';
import { createRealMap } from './controls/realmap.js?v=43';
import { createRecorder, createPlayer } from './sources/loop.js?v=29';
import { createVoice } from './outputs/voice.js?v=29';
import { createKeys } from './sources/keys.js?v=29';
import { createTuner, tuning } from './sources/tuner.js?v=29';
import { createFaders } from './sources/faders.js?v=29';
import { createDrive, drawDrive } from './controls/drive.js?v=29';
import { NOTES } from './outputs/synth.js?v=94';
import { createRelay } from './outputs/relay.js?v=109';
import { voiceBar } from './controls/voicebar.js?v=110';
import { createInstrument, SCALES, stepFor } from './outputs/instrument.js?v=110';
import { createGamepad } from './sources/gamepad.js?v=109';
import { createPadView, isSetUp } from './controls/padview.js?v=101';
import { createMidi } from './sources/midi.js?v=30';
import { createTouch } from './sources/touch.js?v=47';
import { createTags, parseIds } from './sources/tags.js?v=90';
import { detect, applyAvailability } from './capabilities.js?v=30';

const $ = (id) => document.getElementById(id);
// Hides, or explains, what this browser can't do.
applyAvailability(document, detect());
const STORE = 'soniphorm-toolkit-v1';

let context = null;
const getContext = () => {
  context ??= new (window.AudioContext || window.webkitAudioContext)();
  if (context.state === 'suspended') context.resume();
  return context;
};

// One switch and one waveform for everything heard on this device.
let soundOn = true;
let master = null;
const getOutput = () => {
  if (!master) {
    master = getContext().createGain();
    master.gain.value = soundOn ? 1 : 0;
    master.connect(getContext().destination);
  }
  return master;
};

const camera = createCamera($('cam-video'), $('cam-grid'), { tags: { open: (...a) => tags.open(...a), close: () => tags.close(), look: (...a) => tags.look(...a), draw: (...a) => tags.draw(...a), set mirrored(on) { tags.mirrored = on; } } });
const mic = createMic(getContext);
const gps = createGps();
// Computer keys join the list as they are used, so the patch isn't buried under all of them.
const usedKeys = new Set();
let qwerty = null;
const keyLabel = (code) => (code === 'Space' ? 'Space bar' : `${qwerty?.name(code) ?? code} key`);
const keyboard = {
  id: 'keys',
  name: 'Keyboard',
  get signals() {
    return [{ id: 'keys.note', label: 'Note' },
      ...CODES.filter((code) => usedKeys.has(code)).map((code) => ({ id: 'keys.' + code, label: keyLabel(code) }))];
  },
};
const tilt = createTilt();
const faders = createFaders($('faders'), (id, value) => emit(id, value));
const gamepad = createGamepad();
const midi = createMidi();
const touch = createTouch($('xy'), (id, value) => emit(id, value));
const tags = createTags();
// The recorded loops are an input of their own: they play whether or not the camera is on.
let loops = null;
const loopInput = { id: 'loops', name: 'Loops', get signals() { return loops?.signals ?? []; }, start: null, stop() {} };
const sources = [tilt, mic, camera, tags, keyboard, faders, touch, gamepad, midi, gps, loopInput];
// Up to four Voices, each on its own MIDI channel. They are all made now; voiceCount are in use.
const voiceMidi = { note: (bytes) => relay.direct(bytes), control: (...a) => relay.control(...a) };
const WAVES = ['triangle', 'sine', 'square', 'sawtooth'];
const voices = WAVES.map((wave, i) => createInstrument(getContext, getOutput, { number: i + 1, wave, midi: voiceMidi, swap: (socket, value, from) => swapSource(i, socket, value, from) }));
let voiceCount = 1;
function setVoices(list) {
  voiceCount = Math.min(4, Math.max(1, list.length));
  voices.forEach((v, i) => {
    const { from = 0, out = 'here', wave = WAVES[i], octave = 0 } = list[i] ?? {};
    Object.assign(v, { from, out, wave, octave, mapping: null });
  });
  relay.solo = false;
}
const voiceSettings = () => voices.slice(0, voiceCount).map(({ from, out, wave, octave }) => ({ from, out, wave, octave }));
const voiceOf = (to) => { const m = /^voice(\d?)\./.exec(to); return m ? voices[(Number(m[1]) || 1) - 1] : null; };
// A Voice set to a loop hears the loop's copy of each body signal cabled to it.
const BODY = /^camera\.((leftArm|rightArm|leftLeg|rightLeg|head|arms)\..+)$/;
const heard = (r) => {
  const loop = voiceOf(r.to)?.from;
  const body = loop && BODY.exec(r.from);
  return body ? `loops.l${loop}.${body[1]}` : r.from;
};
const relay = createRelay();
const voice = createVoice(getContext, getOutput);
// The loops can be worked from the patch too, so a MIDI key, a controller button or a fader
// can record, reverse and set their speed.
const looper = {
  id: 'loop',
  name: 'Loops',
  targets: [
    { id: 'loop.reverse', label: 'All loops: reverse', kind: 'trigger' },
    { id: 'loop.speed', label: 'All loops: speed', kind: 'value' },
    ...[1, 2, 3, 4].flatMap((n) => [
      { id: 'loop.record' + n, label: `Loop ${n}: record / stop`, kind: 'trigger' },
      { id: 'loop.reverse' + n, label: `Loop ${n}: reverse`, kind: 'trigger' },
      { id: 'loop.speed' + n, label: `Loop ${n}: speed`, kind: 'value' },
    ]),
  ],
  set(target, value) {
    const [, what, n] = /^loop\.([a-z]+)(\d?)$/.exec(target);
    const only = n ? Number(n) - 1 : undefined;
    if (what === 'speed') { for (let i = 0; i < 4; i++) if (only === undefined || only === i) loops?.setSpeed(i, value); }
    else if (!value) return; // a press acts; letting go does nothing
    else if (what === 'record') toggleRecord(only);
    else loops?.reverse(only);
  },
};
const outputs = [...voices, relay, looper];

const targetById = new Map(outputs.flatMap((o) => o.targets.map((t) => [t.id, { ...t, output: o }])));
// A route from "All zones" becomes a route for each zone: its own note on the phone's tone or on MIDI.
// Zones go up the scale, or one semitone for each, from the route's start note.
const zoneStep = (r, n) => (r.steps === 'semitones' ? n - 1 : (NOTES[n - 1] ?? 0) - NOTES[0]);
const spreadZone = (r, n) => /\.strike$/.test(r.to) ? { ...r, plays: Math.min(127, (r.plays ?? 60) + zoneStep(r, n)) }
  // From the route's start note: up the scale the phone plays, or one semitone for each zone.
  : r.to === 'relay.note' ? { ...r, note: Math.min(127, r.note + zoneStep(r, n)) }
  : r;
const router = createRouter((id) => targetById.get(id)?.kind, (id, v, from, note, route) => targetById.get(id).output.set(id, v, from, note, route), spreadZone, heard);

const route = (from, to, extra = {}) => ({ ...newRoute(from, to), ...extra });
// A held note sliding over two octaves, C3 to C5.
const GLIDE = { glide: true, scale: 'chromatic', count: 25, shift: -12 };
const glide = (from, extra) => route(from, 'voice.note', { ...GLIDE, ...extra });
// What each input is patched to the first time it is used.
const starter = {
  tilt: () => [glide('tilt.roll', { smooth: 0.5 }), route('tilt.pitch', 'voice.tone', { smooth: 0.5 })],
  mic: () => [route('mic.note', 'relay.follow')],
  camera: () => [route('camera.zones', 'voice.strike')],
  keys: () => [route('keys.note', 'relay.follow')],
  faders: () => faders.signals.map(({ id }) => route(id, 'relay.cc', { cc: 19 + Number(id.slice('fader.'.length)) })),
  gps: () => [route('gps.east', 'relay.cc', { cc: 24 }), route('gps.north', 'relay.cc', { cc: 25 })],
  tags: () => [glide('tags.across' + tags.ids[0], { smooth: 0.3 }), route('tags.up' + tags.ids[0], 'voice.tone', { smooth: 0.3 })],
  touch: () => touch.zones.length ? [route('touch.zones', 'voice.strike')] : [glide('touch.x1', { smooth: 0.3 }), route('touch.y1', 'voice.tone', { smooth: 0.3 })],
};
// Inputs that are on now. A stopped input's routes are kept but not listed.
const active = new Set();
const inputOf = (from) => { const part = from.split('.')[0]; return part === 'fader' ? 'faders' : part; };
// Inputs already patched once. Routes you remove are not put back.
const introduced = new Set();
function introduce(id) {
  if (introduced.has(id)) return;
  introduced.add(id);
  changePatch([...router.routes, ...(starter[id]?.() ?? [])]);
}

// Gives every zone in the grid that has no route a note of its own, on whichever
// outputs the other zones already play: the phone, MIDI, or both.
function fillZones(routes, source = camera) {
  const prefix = source.id;
  const notes = routes.filter((r) => new RegExp('^' + prefix + '\\.zone\\d+$').test(r.from));
  if (!notes.length) return routes; // it isn't patched, so there is nothing to continue
  const midi = notes.some((r) => r.to === 'relay.note');
  const sound = !midi || notes.some((r) => r.to === 'voice.strike');
  const added = [];
  for (const { id } of source.zones) {
    if (notes.some((r) => r.from === id)) continue;
    const i = Number(id.slice((prefix + '.zone').length)) - 1;
    if (sound) added.push(route(id, 'voice.strike', { plays: NOTES[i] }));
    if (midi) added.push(route(id, 'relay.note', { note: NOTES[i] }));
  }
  return [...routes, ...added];
}
// A fader added later gets a MIDI controller, continuing from 20.
function fillFaders(routes, only) {
  const added = faders.signals
    .filter(({ id }) => id === only && !routes.some((r) => r.from === id))
    .map(({ id }) => route(id, 'relay.cc', { cc: 19 + Number(id.slice('fader.'.length)) }));
  return [...routes, ...added];
}
// A zone or fader outside the grid or row keeps its route for when it comes back, but isn't listed.
const offGrid = (r) => (r.from.startsWith('touch.') && !touch.signals.some((s) => s.id === r.from))
  || (r.from.startsWith('camera.') && !camera.signals.some((s) => s.id === r.from))
  || (r.from.startsWith('loops.') && !loopInput.signals.some((s) => s.id === r.from))
  || (r.from.startsWith('fader.') && !faders.signals.some((s) => s.id === r.from))
  || (r.from.startsWith('tags.') && !tags.signals.some((s) => s.id === r.from))
  || (r.from.startsWith('gps.zone') && !gps.signals.some((s) => s.id === r.from));

let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* start fresh */ }
// Older patches had the mic's note twice.
const upToDate = (routes) => routes.map(({ link, how, linkAt, linkDepth, ...r }) => { // links are no more
  if (r.from === 'mic.pitch') r = { ...r, from: 'mic.note' };
  // The test tone and the sixteen Play notes are now sockets of the Voice.
  const old = /^synth\.(pitch|bright|notes|note(\d+))$/.exec(r.to);
  if (old) {
    if (old[1] === 'pitch') return { ...r, to: 'voice.note', ...GLIDE };
    if (old[1] === 'bright') return { ...r, to: 'voice.tone' };
    return { ...r, to: 'voice.strike', plays: r.plays ?? (old[2] ? NOTES[old[2] - 1] : 60) };
  }
  // Each MIDI note used to be a target of its own.
  const note = /^relay\.note(\d+)$/.exec(r.to);
  if (note) return { ...r, to: 'relay.note', note: Number(note[1]) };
  if (r.to === 'loop.record') return { ...r, to: 'loop.record1' }; // each loop now has its own
  const cc = /^relay\.cc(\d+)$/.exec(r.to);
  return cc ? { ...r, to: 'relay.cc', cc: Number(cc[1]) } : r;
});
// Body used to add a note for each arm flick by itself. Take those out, once.
const selfMade = (r) => !saved.quietBody && r.to === 'voice.strike' && ((r.from === 'camera.leftArm.flick' && r.plays === 60) || (r.from === 'camera.rightArm.flick' && r.plays === 64));
router.setRoutes(upToDate(saved.routes ?? []).filter((r) => !selfMade(r)));
setVoices(saved.voices ?? [{}]);
for (const r of router.routes) midi.remember(r.from);
const rememberKeys = () => { for (const { from } of router.routes) if (CODES.includes(from.slice('keys.'.length))) usedKeys.add(from.slice('keys.'.length)); };
rememberKeys();
camera.setGrid(saved.cols ?? 2, saved.rows ?? 2);
faders.setCount(saved.faders ?? 4);
tags.setIds(saved.tagIds ?? tags.ids);
touch.setGrid(...(saved.touchGrid ?? [1, 1]));
touch.byHeight = saved.touchVel ?? true;
// The patch used to start with a route for every input. Take out the ones nobody changed.
if (!saved.lazy) {
  const unchanged = (r) => {
    const n = Number(/(\d+)$/.exec(r.from)?.[1]);
    return (r.from === 'tilt.roll' && r.to === 'voice.note' && r.smooth === 0.5)
      || (r.from === 'tilt.pitch' && r.to === 'voice.tone' && r.smooth === 0.5)
      || (r.from.startsWith('camera.zone') && ((r.to === 'voice.strike' && r.plays === NOTES[n - 1]) || (r.to === 'relay.note' && r.note === NOTES[n - 1])))
      || (r.from.startsWith('fader.') && r.to === 'relay.cc' && r.cc === 19 + n);
  };
  router.setRoutes(router.routes.filter((r) => !unchanged(r)));
  for (const r of router.routes) introduced.add(r.from.split('.')[0].replace(/^fader$/, 'faders'));
} else {
  for (const id of saved.introduced ?? []) introduced.add(id);
}
$('channel').value = saved.channel || Math.random().toString(36).slice(2, 8);

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(
      { routes: router.routes, cols: camera.cols, rows: camera.rows, channel: $('channel').value,
        gate: mic.gate, low: mic.low, high: mic.high, settle: mic.settle, size: gps.size, zones: gps.zones, compassZero: gps.compass.zero,
        voices: voiceSettings(), a4: keyVoice.a4, octave: keys.octave, sense: camera.sensitivity, mirror: camera.mirrored, device: camera.deviceId, mode: camera.mode, parts: camera.parts, colour: camera.colour, tolerance: camera.tolerance, sound: soundOn, wave: $('wave').value,
        touchGrid: [touch.cols, touch.rows], touchVel: touch.byHeight, mapView, tagIds: tags.ids, take, lazy: true, quietBody: true, introduced: [...introduced], faders: faders.count, drive: drive.state() }));
  } catch { /* private browsing: the patch just isn't kept */ }
}

// A held note of a Voice stops along with the input that was holding it.
function quietVoice(prefix) {
  for (const r of router.routes) if (heard(r).startsWith(prefix) && /^voice\d?\.note$/.test(r.to)) voiceOf(r.to).hush();
}
const hushVoices = () => voices.forEach((v) => v.hush());

// Moving a Voice's Note or Range cable to another movement while it plays. A button goes to the
// next one; a fader or stick sweeps through them all.
const latest = new Map(); // what each signal last said
const swapHeld = new Map(); // control -> whether it is down
function swapSource(n, socket, value, control) {
  const press = isSwitch(control);
  if (press) {
    const down = value > 0.5;
    const was = swapHeld.get(control + socket + n);
    swapHeld.set(control + socket + n, down);
    if (!down || was) return;
  }
  const voice = voices[n];
  const cable = router.routes.find((r) => r.from && r.to === `${voice.id}.${socket}`);
  if (!cable) return;
  // The others from the same place: what that loop recorded, or the same input's other readings.
  const now = heard(cable);
  const loop = /^loops\.l\d\./.exec(now)?.[0];
  const list = loop ? loopInput.signals.filter((s) => s.id.startsWith(loop))
    : sources.find((s) => s.signals.some((x) => x.id === now))?.signals ?? [];
  const choices = list.map((s) => s.id).filter((id) => !isSwitch(id));
  if (!choices.length) return;
  const at = choices.indexOf(now);
  const next = choices[press ? (at + 1) % choices.length : stepFor(value, choices.length, at < 0 ? null : at)];
  if (next === now) return;
  // A Voice set to a loop keeps its cable on the body, so From still works.
  cable.from = loop && cable.from.startsWith('camera.') ? 'camera.' + next.slice(loop.length) : next;
  if (socket === 'note') voice.swapped();
  if (latest.has(next)) router.feed(cable, latest.get(next));
  save();
  drawPatch();
}

// One line for each Voice with cables, saying why it is or isn't sounding.
const sourceName = (signal) => {
  const body = /^(loops\.l(\d)|camera)\.(leftArm|rightArm|leftLeg|rightLeg|head|arms)\./.exec(signal);
  if (!body) return signal;
  const part = body[3].replace(/[A-Z]/, (c) => ' ' + c.toLowerCase());
  return (body[2] ? `Loop ${body[2]} ` : 'the camera\'s ') + part;
};
function whyVoice(v) {
  const cables = router.routes.filter((r) => r.from && voiceOf(r.to) === v);
  if (!cables.length) return '';
  const live = cables.filter((r) => active.has(inputOf(heard(r))) && !offGrid({ ...r, from: heard(r) }));
  const into = (list, socket) => list.filter((r) => r.to.endsWith('.' + socket));
  const notes = [...into(live, 'note'), ...into(live, 'strike')];
  const { loud, open, played } = v.state;
  if (!soundOn && v.out !== 'midi') return 'Sound is off (in the menu).';
  if (context && context.state !== 'running' && v.out !== 'midi') return 'The browser is holding the sound back. Click anywhere on the page.';
  if (!notes.length) {
    // Only ever names what a loop does hold, never the missing limb an old cable points at.
    const loop = [...into(cables, 'note'), ...into(cables, 'strike')].map((r) => /^loops\.l(\d)\./.exec(heard(r))?.[1]).find(Boolean);
    if (!loop) return 'Silent: nothing is cabled to Note or Strike.';
    const has = [...new Set(loopInput.signals.filter((s) => s.id.startsWith(`loops.l${loop}.`)).map((s) => sourceName(s.id)))];
    return has.length ? `Silent: cable something from ${has.join(' or ')} to Note.` : `Silent: Loop ${loop} has nothing recorded.`;
  }
  if (loud < 0.05) return `Silent: Loudness is at nothing${into(live, 'loud').length ? ` (from ${sourceName(heard(into(live, 'loud')[0]))})` : ''}.`;
  if (!open) return 'Silent: Open is shut.';
  if (notes.some((r) => r.glide) || Date.now() - played < 2000) return 'Playing. If you hear nothing, check the tab and the computer\'s speakers.';
  return into(live, 'note').length ? 'Waiting: a note sounds only when Note moves to a new step.' : 'Waiting for a strike.';
}
// For a Voice sending MIDI, where it is going.
const midiLine = (v) => (v.out === 'here' ? '' : relay.usb ? ` MIDI to ${relay.usb}.`
  : relay.connected ? '' : ' MIDI out is not connected (in the menu).');
setInterval(() => {
  const text = voices.slice(0, voiceCount).map((v) => { const why = whyVoice(v); return why && `${v.name}. ${why}${midiLine(v)}`; }).filter(Boolean).join('\n');
  if ($('voice-why').textContent !== text) $('voice-why').textContent = text;
}, 500);

// A phone at rest goes quiet: the tone it was playing stops, and its MIDI notes end.
tilt.onStill = () => {
  quietVoice('tilt.');
  for (const { id } of tilt.signals) relay.rest(id);
};

// A tag taken out of view quietens the tone.
tags.onLost = () => {
  quietVoice('tags.');
};

// Lifting the last finger quietens the tone, as a phone coming to rest does.
touch.onRelease = () => {
  quietVoice('touch.');
  for (const { id } of touch.signals) relay.rest(id);
};

// ---- inputs -----------------------------------------------------------------
const meters = new Map();
function emit(id, value, note) {
  latest.set(id, note === 0 ? 0 : value);
  const meter = meters.get(id);
  if (meter) meter.style.width = (note === 0 ? 0 : Math.round(value * 100)) + '%';
  patcher?.signal(id, note === 0 ? 0 : value);
  router.emit(id, value, note);
}

function showMeters(source) {
  const box = $(source.id + '-meters');
  if (!box) return;
  box.textContent = '';
  for (const signal of source.meters ?? source.signals) {
    const row = document.createElement('div');
    row.className = 'meter';
    row.innerHTML = `<span>${signal.label}</span><b><i></i></b>`;
    meters.set(signal.id, row.querySelector('i'));
    box.append(row);
  }
}

async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed: carry on */ }
}

// Paper tags are part of Vision: their signals are live while it is following them.
function syncTags() {
  if (active.has('camera') && camera.mode === 'tags') { active.add('tags'); introduce('tags'); }
  else active.delete('tags');
}

function open(id, yes) {
  document.querySelector(`[aria-controls="${id}-body"]`).setAttribute('aria-expanded', yes);
  $(id + '-body').classList.toggle('closed', !yes);
}
for (const fold of document.querySelectorAll('.fold')) {
  const id = fold.getAttribute('aria-controls').replace('-body', '');
  fold.addEventListener('click', () => {
    const yes = fold.getAttribute('aria-expanded') !== 'true';
    open(id, yes);
    // These have no Start button: opening one is what puts it in the patch.
    if (id === 'keys' || id === 'faders' || id === 'touch') {
      if (yes) { active.add(id); introduce(id); } else { active.delete(id); if (id === 'keys') qwerty?.release(); }
      drawPatch();
    }
  });
}

for (const source of sources) {
  if ($(source.id + '-meters')) showMeters(source);
  const button = $(source.id + '-start');
  if (!button) continue; // the keyboard is always ready
  const note = $(source.id + '-status');
  let running = false;
  button.addEventListener('click', async () => {
    if (running) {
      source.stop();
      running = false;
      active.delete(source.id);
      syncTags();
      drawPatch();
      open(source.id, false);
      button.textContent = 'Start';
      note.textContent = '';
      hushVoices();
      return;
    }
    button.disabled = true;
    note.textContent = '';
    try {
      getContext(); // must be made during a tap on iPhone
      await source.start(emit, { status: (text) => { note.textContent = text; } });
      running = true;
      active.add(source.id);
      introduce(source.id);
      syncTags();
      drawPatch();
      open(source.id, true);
      button.textContent = 'Stop';
      keepAwake();
    } catch (error) {
      note.textContent = 'Could not start: ' + error.message;
    }
    button.disabled = false;
  });
}

mic.gate = saved.gate ?? mic.gate;
mic.low = saved.low ?? mic.low;
mic.high = saved.high ?? mic.high;
$('mic-gate').value = mic.gate;
$('mic-gate').addEventListener('input', (e) => { mic.gate = Number(e.target.value); save(); });

function showSettle() {
  $('mic-settle').value = mic.settle;
  $('mic-settle-text').textContent = mic.settle + ' ms';
}
mic.settle = saved.settle ?? mic.settle;
showSettle();
$('mic-settle').addEventListener('input', (e) => { mic.settle = Number(e.target.value); showSettle(); save(); });

const ends = [$('mic-low'), $('mic-high')];
function showRange() {
  const [low, high] = ends;
  low.value = mic.low;
  high.value = mic.high;
  $('mic-range-text').textContent = `${noteName(mic.low)} to ${noteName(mic.high)} (${mic.low} to ${mic.high})`;
  const place = (note) => (note - low.min) / (low.max - low.min);
  low.parentElement.style.setProperty('--from', place(mic.low));
  low.parentElement.style.setProperty('--to', place(mic.high));
  $('mic-heard').style.setProperty('--from', place(mic.low));
  $('mic-heard').style.setProperty('--to', place(mic.high));
  // With both handles at the far right, the low one must be on top to be dragged back.
  low.style.zIndex = mic.low > (Number(low.min) + Number(low.max)) / 2 ? 2 : 1;
}
ends.forEach((input, i) => input.addEventListener('input', () => {
  // A handle can push up to the other one but not pass it.
  if (i === 0) mic.low = Math.min(Number(input.value), mic.high);
  else mic.high = Math.max(Number(input.value), mic.low);
  showRange();
  save();
}));
showRange();

// One cell for each note on the slider's scale; the one being heard fills as high as it is loud.
// Across is pitch, up is loudness. A label stands over each C.
const marks = new Map();
for (let note = Number(ends[0].min); note <= Number(ends[0].max); note++) {
  const at = (note - ends[0].min) / (ends[0].max - ends[0].min);
  const cell = document.createElement('span');
  // Drawn like a keyboard underneath: black keys are shorter, and C and F start a new run of white keys.
  const pc = note % 12;
  cell.className = 'cell' + ([1, 3, 6, 8, 10].includes(pc) ? ' black' : '') + (pc === 0 ? ' octave' : pc === 5 ? ' split' : '');
  cell.style.setProperty('--at', at);
  const mark = document.createElement('i');
  cell.append(mark);
  marks.set(note, mark);
  $('mic-heard').append(cell);
  if (note % 12 === 0) {
    const label = document.createElement('b');
    label.textContent = noteName(note);
    label.style.setProperty('--at', at);
    $('mic-heard').append(label);
  }
}
// Press the strip to hear a note: for checking what the notes are, or that something is in tune.
// It is only heard here, nothing is sent, and the microphone is ignored while it sounds.
let previewing = false;
const named = document.createElement('span');
named.className = 'name';
$('mic-heard').append(named);
let pressed = null;
function preview(event) {
  const box = $('mic-heard').getBoundingClientRect();
  const low = Number(ends[0].min);
  const high = Number(ends[0].max);
  const at = Math.min(1, Math.max(0, (event.clientX - box.left - 11) / (box.width - 22)));
  const note = Math.round(low + at * (high - low));
  if (note === pressed) return;
  if (pressed !== null) marks.get(pressed).parentElement.classList.remove('press');
  pressed = note;
  marks.get(note).parentElement.classList.add('press');
  named.textContent = `${noteName(note)} (${note})`;
  keyVoice.play(note);
}
function stopPreview() {
  if (!previewing) return;
  previewing = false;
  keyVoice.play(null);
  if (pressed !== null) marks.get(pressed).parentElement.classList.remove('press');
  pressed = null;
  named.textContent = '';
}
$('mic-heard').addEventListener('pointerdown', (e) => {
  $('mic-heard').setPointerCapture(e.pointerId);
  previewing = true;
  pressed = null;
  preview(e);
});
$('mic-heard').addEventListener('pointermove', (e) => { if (previewing) preview(e); });
$('mic-heard').addEventListener('pointerup', stopPreview);
$('mic-heard').addEventListener('pointercancel', stopPreview);
let lit = null;
mic.onHeard = (note, level) => {
  const mark = marks.get(note) ?? null;
  if (lit && lit !== mark) lit.style.height = '0';
  if (mark) mark.style.height = Math.round(level * 100) + '%';
  lit = mark;
};
camera.sensitivity = saved.sense ?? camera.sensitivity;
setupPicture(camera, $);
// Full screen: the picture fills the screen, for watching while performing. Phones that
// won't take the browser's own full screen still get the page's, which hides everything else.
const stage = $('cam-stage');
function fullScreen(yes) {
  const aspect = $('cam-grid').width / ($('cam-grid').height || 1);
  if (aspect) stage.style.setProperty('--ar', aspect);
  stage.classList.toggle('full', yes);
  document.body.classList.toggle('performing', yes);
  $('cam-exit').hidden = !yes;
  if (yes) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('cam-full').addEventListener('click', () => fullScreen(true));
$('cam-exit').addEventListener('click', () => fullScreen(false));
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && stage.classList.contains('full')) fullScreen(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stage.classList.contains('full')) fullScreen(false); });
$('cam-sense').value = camera.sensitivity;
$('cam-sense').addEventListener('input', (e) => { camera.sensitivity = Number(e.target.value); save(); });
function setMirror(on) {
  camera.setMirror(on);
  $('cam-mirror').checked = on;
}
setMirror(saved.mirror ?? false);
$('cam-mirror').addEventListener('change', (e) => { setMirror(e.target.checked); save(); });
camera.deviceId = saved.device ?? '';
camera.onOpen = async () => {
  const list = $('cam-device');
  list.textContent = '';
  for (const [i, device] of (await camera.list()).entries()) {
    list.append(new Option(device.label || 'Camera ' + (i + 1), device.deviceId));
  }
  list.value = camera.deviceId;
  list.disabled = false;
  save();
};
$('cam-device').addEventListener('change', async (e) => {
  try {
    await camera.choose(e.target.value);
    $('camera-status').textContent = '';
  } catch (error) {
    $('camera-status').textContent = 'Could not open that camera: ' + error.message;
  }
});
function showMode() {
  $('cam-mode').value = camera.mode;
  $('cam-colour').hidden = camera.mode !== 'colour';
  const body = camera.mode === 'body';
  const tagged = camera.mode === 'tags';
  $('cam-tags').hidden = !tagged;
  $('cam-body-parts').hidden = !body;
  for (const box of $('cam-body-parts').querySelectorAll('.parts input')) box.checked = camera.parts.includes(box.value);
  for (const el of document.querySelectorAll('.cam-zones')) el.hidden = body || tagged;
  $('cam-sense-row').hidden = body || tagged || camera.mode === 'finger';
  $('cam-off-hint').hidden = body || tagged || camera.mode === 'colour';
  $('cam-tolerance').value = camera.tolerance;
  $('cam-swatch').style.background = camera.colour ? `rgb(${camera.colour})` : '';
}
camera.onStatus = (text) => { $('camera-status').textContent = text; };
camera.onColour = () => { showMode(); save(); };
camera.colour = saved.colour ?? null;
camera.setParts(saved.parts ?? camera.parts);
camera.tolerance = saved.tolerance ?? camera.tolerance;
camera.setMode(saved.mode ?? 'movement');
showMode();
$('cam-mode').addEventListener('change', (e) => {
  camera.setMode(e.target.value);
  if (camera.mode === 'colour') camera.pickColour(); // choosing Colour starts by picking one
  showMode();
  showMeters(camera);
  syncTags();
  drawPatch();
  save();
});
$('cam-hide').addEventListener('change', (e) => { camera.hideVideo = e.target.checked; });
let recordingInto = 0; // the loop being recorded, or last recorded, 0 to 3
let isRecording = false;
const recordButtons = [...$('cam-record').querySelectorAll('button')];
// Each loop has its own button: pressing it starts that loop, pressing it again ends it.
// A loop already recorded is replaced when the new take ends.
function toggleRecord(slot) {
  const say = (text) => { $('camera-status').textContent = text; };
  if (!active.has('camera') || camera.mode !== 'body') return say('To record a loop, start the camera with Fire on set to Body.');
  say('');
  getContext(); // so a loop can sound even if nothing else has been started
  if (isRecording) {
    const same = recordingInto === slot;
    camera.record(); // ends the one in progress
    if (same) return;
  }
  recordingInto = slot;
  camera.record();
}
recordButtons.forEach((button, i) => button.addEventListener('click', () => toggleRecord(i)));
function showRecord(recording = isRecording) {
  recordButtons.forEach((button, i) => {
    const on = recording && i === recordingInto;
    button.textContent = on ? `Stop ${i + 1}` : i + 1;
    button.setAttribute('aria-pressed', on);
    button.classList.toggle('filled', Boolean(loops?.has(i)));
  });
}
camera.onTake = ({ recording }) => { isRecording = recording; showRecord(); };
camera.onRecorded = (take) => { loops.add(take, recordingInto); showRecord(); };
loops = createLoops({
  box: $('loops'),
  emit,
  quiet: (i) => quietVoice(`loops.l${i + 1}.`),
  changed() {
    if (loops.count) active.add('loops'); else active.delete('loops');
    showRecord();
    drawPatch();
  },
});
for (const box of $('cam-body-parts').querySelectorAll('.parts input')) {
  box.addEventListener('change', () => {
    camera.setParts([...$('cam-body-parts').querySelectorAll('.parts input:checked')].map((i) => i.value));
    showMeters(camera);
    drawPatch();
    save();
  });
}
$('cam-pick').addEventListener('click', () => camera.pickColour());
$('cam-tolerance').addEventListener('input', (e) => { camera.tolerance = Number(e.target.value); save(); });
const showGrid = () => { $('cam-cols').value = camera.cols; $('cam-rows').value = camera.rows; };
showGrid();
for (const id of ['cam-cols', 'cam-rows']) {
  $(id).addEventListener('change', () => {
    camera.setGrid(Number($('cam-cols').value), Number($('cam-rows').value));
    showMeters(camera);
    changePatch(fillZones(router.routes));
  });
}

// The drawing of the controller. Tapping a control on it adds it to the patch.
const padView = createPadView({
  box: $('gamepad-view'),
  patched: (signal) => router.routes.filter((r) => r.from === signal && r.to).map((r) => targetById.get(r.to)?.label.replace(/^(Tone: |MIDI )/, '')).join(', '),
  onPick(signals) {
    const fresh = signals.filter((s) => !router.routes.some((r) => r.from === s));
    if (fresh.length) changePatch([...router.routes, ...fresh.map((s) => route(s, ''))]);
    $('patch').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },
});
gamepad.onRead = (info, values) => padView.read(info, values);
// A controller set up before starts by itself. The browser shows it after its first button press.
addEventListener('gamepadconnected', (e) => {
  const button = $('gamepad-start');
  if (!active.has('gamepad') && isSetUp(e.gamepad.id) && !button.closest('[hidden]')) button.click();
});
$('gamepad-start').addEventListener('click', () => { if (!active.has('gamepad')) padView.stop(); });

// Learn: the next control moved or pressed gets a route of its own, and you choose what it does.
for (const source of [gamepad, midi]) {
  const button = $(source.id + '-learn');
  const note = $(source.id + '-status');
  let waiting = false;
  button.addEventListener('click', () => {
    if (waiting) { source.cancelLearn(); waiting = false; button.textContent = 'Learn'; note.textContent = ''; return; }
    if (!active.has(source.id)) { note.textContent = 'Tap Start first.'; return; }
    waiting = true;
    button.textContent = 'Cancel';
    note.textContent = source === gamepad ? 'Move a stick or press a button...' : 'Turn a knob or play a key...';
    source.learn((id) => {
      waiting = false;
      button.textContent = 'Learn';
      const label = source.signals.find((s) => s.id === id)?.label ?? id;
      note.textContent = `${label} added to the patch. Choose what it does below.`;
      changePatch([...router.routes, route(id, '')]);
    });
  });
}

// ---- XY pad segments ----------------------------------------------------------
const showTouchGrid = () => { $('touch-cols').value = touch.cols; $('touch-rows').value = touch.rows; $('touch-vel').checked = touch.byHeight; $('touch-vel-row').hidden = touch.cols * touch.rows === 1; };
showTouchGrid();
for (const id of ['touch-cols', 'touch-rows']) {
  $(id).addEventListener('change', () => {
    touch.setGrid(Number($('touch-cols').value), Number($('touch-rows').value));
    showTouchGrid();
    showMeters(touch);
    // Going from one segment to several: "All segments" plays a note in each, unless it is already patched.
    const has = router.routes.some((r) => r.from === 'touch.zones');
    changePatch(touch.zones.length && !has ? [...router.routes, route('touch.zones', 'voice.strike')] : fillZones(router.routes, touch));
  });
}
$('touch-vel').addEventListener('change', (e) => { touch.byHeight = e.target.checked; save(); });

// ---- paper tags: which numbers to look for ---------------------------------
$('tags-ids').value = tags.ids.join(', ');
$('tags-ids').addEventListener('change', () => {
  const ids = parseIds($('tags-ids').value);
  if (!ids.length) { $('tags-ids').value = tags.ids.join(', '); return; }
  tags.setIds(ids);
  $('tags-ids').value = ids.join(', ');
  changePatch(router.routes); // routes for tags no longer listed are kept but not shown
});

// ---- notes: key, snapping, loop and oscillator -------------------------------
let take = saved.take ?? null; // the last Learn take, for the loop
let recorder = null;

// Every note, live or from the loop, goes through here.
let position = null; // where the last note sat in the range, 0 to 1
function sendNote(note) {
  if (note !== null) {
    const span = mic.high - mic.low;
    // The bottom of the range is 0, the top is 1. It stays put in silence.
    position = span ? Math.min(1, Math.max(0, (note - mic.low) / span)) : 0;
  }
  if (position !== null) emit('mic.note', position, note ?? 0);
  voice.play(player.playing ? note : null); // only the loop is heard here
  $('mic-status').textContent = note === null ? 'No note' : `${player.playing ? 'Loop' : 'Hearing'} ${noteName(note)} (${note})`;
}
const player = createPlayer(sendNote);
mic.onNote = (note) => {
  if (player.playing || keyHeld !== null || previewing) return; // the loop, a key or a preview has the floor
  recorder?.add(note);
  sendNote(note);
};

function showLoop() {
  $('play-loop').disabled = !take;
  $('play-loop').textContent = player.playing ? 'Stop loop' : 'Play loop';
}
$('learn').addEventListener('click', () => {
  if (!recorder) {
    player.stop();
    showLoop();
    recorder = createRecorder();
    $('learn').textContent = 'Stop learning';
    $('learn-status').textContent = 'Listening...';
    return;
  }
  const result = recorder.finish();
  recorder = null;
  $('learn').textContent = 'Learn';
  $('learn-status').textContent = result ? '' : 'No notes came in. Start the microphone or play the keyboard.';
  if (!result) return;
  take = { events: result.events, length: result.length };
  showLoop();
});
$('play-loop').addEventListener('click', () => {
  getContext();
  if (player.playing) player.stop();
  else {
    if (recorder) $('learn').click();
    if (take) player.start(take);
  }
  showLoop();
});
showLoop();

// ---- keyboard ---------------------------------------------------------------
const keyVoice = createVoice(getContext, getOutput);
keyVoice.a4 = saved.a4 ?? 440;
let keyHeld = null;
let keyPosition = 0;
const keys = createKeys($('piano'), (note) => {
  keyHeld = note;
  keyVoice.play(note);
  if (note !== null) keyPosition = (note - keys.base) / 12;
  emit('keys.note', keyPosition, note ?? 0);
  recorder?.add(note);
});
// The computer's keyboard, as the other way of using this card, where there is one.
const VIEW = 'toolkit-keys-view';
const usingQwerty = () => $('keys-qwerty').getAttribute('aria-pressed') === 'true';
qwerty = createQwerty($('qwerty'), {
  listening: () => active.has('keys') && usingQwerty(),
  press(code, down) {
    if (down) {
      getContext();
      if (!usedKeys.has(code)) { usedKeys.add(code); drawPatch(); } // first use: it joins the patch's inputs
    }
    emit('keys.' + code, down ? 1 : 0);
  },
});
function markKeys() {
  qwerty?.show((code) => router.routes.filter((r) => r.from === 'keys.' + code && r.to).map((r) => targetById.get(r.to)?.label).join(', '));
}
function showKeys(computer) {
  qwerty.release();
  $('keys-piano').setAttribute('aria-pressed', !computer);
  $('keys-qwerty').setAttribute('aria-pressed', computer);
  $('piano').hidden = $('octave').hidden = computer;
  $('qwerty').hidden = !computer;
}
for (const [id, computer] of [['keys-piano', false], ['keys-qwerty', true]]) {
  $(id).addEventListener('click', () => { showKeys(computer); try { localStorage.setItem(VIEW, computer ? 'qwerty' : 'piano'); } catch { /* not remembered */ } });
}
whenKeyboard(() => {
  $('keys-view').hidden = false;
  showKeys(localStorage.getItem(VIEW) === 'qwerty');
});
markKeys();
keys.octave = saved.octave ?? 4;
const showOctave = () => { $('octave-text').textContent = `${noteName(keys.base)} to ${noteName(keys.base + 12)}`; };
showOctave();
for (const [id, step] of [['octave-down', -1], ['octave-up', 1]]) {
  $(id).addEventListener('click', () => { keys.octave += step; showOctave(); save(); });
}

// ---- tuner ------------------------------------------------------------------
$('a4').value = keyVoice.a4;
$('a4').addEventListener('change', () => {
  keyVoice.a4 = Math.min(466, Math.max(415, Number($('a4').value) || 440));
  $('a4').value = keyVoice.a4;
  save();
});
const tuner = createTuner(getContext, (hz) => {
  const { name, cents } = tuning(hz, keyVoice.a4);
  const good = Math.abs(cents) <= 5;
  $('tuner-note').textContent = name;
  $('tuner').classList.toggle('in-tune', good);
  $('tuner-needle').style.visibility = 'visible';
  $('tuner-needle').style.left = 50 + cents + '%';
  $('tuner-detail').textContent = `${good ? 'in tune' : (cents > 0 ? '+' : '') + cents + ' cents'}, ${hz.toFixed(1)} Hz`;
});
let tuningNow = false;
$('tuner-start').addEventListener('click', async () => {
  if (tuningNow) {
    tuner.stop();
    tuningNow = false;
    $('tuner-start').textContent = 'Start';
    return;
  }
  $('tuner-start').disabled = true;
  $('tuner-status').textContent = '';
  try {
    getContext();
    await tuner.start();
    tuningNow = true;
    $('tuner-start').textContent = 'Stop';
    open('tuner', true);
    keepAwake();
  } catch (error) {
    $('tuner-status').textContent = 'Could not start: ' + error.message;
  }
  $('tuner-start').disabled = false;
});

// ---- GPS controls -----------------------------------------------------------
gps.size = saved.size ?? gps.size;
$('gps-size').value = gps.size;
const showSize = () => { $('gps-size-text').textContent = gps.size + ' m'; };
showSize();
$('gps-size').addEventListener('input', (e) => { gps.resize(Number(e.target.value)); showSize(); save(); });
gps.setZones(saved.zones ?? []);
gps.compass.zero = saved.compassZero ?? 0;
// The map: the plain diagram, or (if chosen) a real satellite or street map once there is a position.
let mapView = saved.mapView === 'satellite' ? 'satellite' : 'diagram';
let loadingMap = false;
$('gps-view').checked = mapView !== 'diagram';
const realMap = createRealMap($('gps-real'), $('gps-dial'), (lat, lon) => {
  if (!gps.addZoneAt(lat, lon)) $('gps-status').textContent = 'There is room for six zones.';
  else zonesChanged();
});
function redrawMap() {
  const view = gps.view();
  // A saved choice of real map is only loaded once there is a position to show.
  if (mapView !== 'diagram' && view && !realMap.ready && !loadingMap) { loadingMap = true; chooseMap(mapView).finally(() => { loadingMap = false; }); }
  const real = mapView !== 'diagram' && view && realMap.ready;
  $('gps-map').hidden = real;
  $('gps-real').hidden = !real;
  $('gps-real-hint').hidden = mapView === 'diagram';
  if (!real) $('gps-dial').hidden = true;
  if (real) realMap.update(view, gps.compass.bearing);
  else drawMap($('gps-map'), view, gps.compass.bearing);
}
async function chooseMap(kind) {
  mapView = kind;
  $('gps-view').checked = kind !== 'diagram';
  if (kind !== 'diagram') {
    $('gps-real').hidden = false; // Leaflet needs a visible box to measure
    try { await realMap.show(kind); } catch (error) {
      $('gps-status').textContent = error.message + ' Showing the diagram.';
      mapView = 'diagram';
      $('gps-view').checked = false;
    }
  }
  redrawMap();
  save();
}
$('gps-view').addEventListener('change', (e) => chooseMap(e.target.checked ? 'satellite' : 'diagram'));
gps.onMove = redrawMap;
gps.compass.onTurn = redrawMap;
function drawZones() {
  const list = $('gps-zones');
  list.textContent = '';
  gps.zones.forEach((zone, n) => {
    const row = document.createElement('p');
    row.className = 'row';
    const name = document.createElement('input');
    Object.assign(name, { type: 'text', value: zone.name, maxLength: 16 });
    name.setAttribute('aria-label', 'Zone name');
    const radius = document.createElement('input');
    Object.assign(radius, { type: 'number', min: 5, max: 500, step: 1, value: zone.radius });
    radius.setAttribute('aria-label', 'Zone radius in metres');
    const remove = document.createElement('button');
    remove.className = 'plain';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove this zone');
    const apply = (zones) => { gps.setZones(zones); zonesChanged(); };
    name.addEventListener('change', () => apply(gps.zones.map((z, i) => (i === n ? { ...z, name: name.value.trim() } : z))));
    radius.addEventListener('change', () => apply(gps.zones.map((z, i) => (i === n ? { ...z, radius: Number(radius.value) } : z))));
    remove.addEventListener('click', () => apply(gps.zones.filter((_, i) => i !== n)));
    row.append(name, radius, ' m ', remove);
    list.append(row);
  });
}
function zonesChanged() {
  drawZones();
  showMeters(gps);
  drawPatch();
  redrawMap();
  save();
}
$('gps-zone-add').addEventListener('click', () => {
  if (!gps.addZoneHere()) $('gps-status').textContent = 'Start GPS and wait for a position first. There is room for six zones.';
  else zonesChanged();
});
$('compass-zero').addEventListener('click', () => {
  if (gps.compass.degrees === null) $('gps-status').textContent = 'No compass reading yet. Start GPS and allow motion access.';
  else { gps.compass.zeroHere(); save(); }
});
drawZones();
showMeters(gps); // after the saved zones are in, so they get meters
redrawMap();
$('gps-centre').addEventListener('click', () => {
  if (!gps.centreHere()) $('gps-status').textContent = 'Start GPS first.';
  else realMap.forget();
});

// ---- patch ------------------------------------------------------------------
// The MIDI note and controller are the most used, so they head the list, then the phone's sound, then the rest of Send.
const MIDI_FIRST = ['relay.note', 'relay.cc'];
const targetGroups = [
  { name: 'MIDI', items: MIDI_FIRST.map((id) => targetById.get(id)) },
  ...outputs.map((o) => ({ name: o.name, items: o.targets.filter((t) => !MIDI_FIRST.includes(t.id)) })).sort((a, b) => (a.name === 'Send') - (b.name === 'Send')),
];

// Loops are recorded from the picture, so their controls wait until Vision is on or there is a
// loop. One already in the patch stays listed.
function targetsNow(used = '') {
  const loopsAbout = active.has('camera') || active.has('loops') || used.startsWith('loop.') || router.routes.some((r) => r.to.startsWith('loop.'));
  const spare = voices.slice(voiceCount).map((v) => v.name);
  return targetGroups.filter((g) => (loopsAbout || g.name !== 'Loops') && !spare.includes(g.name));
}

// The inputs in the patch: those that are on, and the camera while a Voice plays its cables from a loop.
function inputsNow() {
  const wanted = new Set(shown().map((r) => inputOf(r.from)));
  return sources.filter((s) => (active.has(s.id) || wanted.has(s.id)) && s.signals.length);
}

function barFor(v) {
  return voiceBar(v, {
    connected: relay.connected,
    change: () => changePatch(router.routes),
    map(socket) {
      voices.forEach((other) => { other.mapping = null; });
      relay.solo = false;
      voices.forEach((other) => other.hush());
      relay.release(); // nothing left sounding, and the next value is sent afresh
      v.mapping = socket;
      relay.solo = Boolean(socket);
      drawPatch();
    },
    remove: v.number === voiceCount && voiceCount > 1 ? () => {
      const keep = router.routes.filter((r) => voiceOf(r.to) !== v);
      setVoices(voiceSettings().slice(0, -1));
      changePatch(keep);
    } : null,
  });
}
const addVoice = () => { setVoices([...voiceSettings(), {}]); save(); drawPatch(); };

function picker(groups, value, label) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', label);
  select.append(new Option('choose...', ''));
  for (const group of groups) {
    const box = document.createElement('optgroup');
    box.label = group.name;
    for (const item of group.items) box.append(new Option(item.label, item.id));
    select.append(box);
  }
  select.value = value;
  return select;
}

function slider(r, key, label) {
  const wrap = document.createElement('label');
  wrap.textContent = label;
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', min: 0, max: key === 'smooth' ? 0.95 : 1, step: 0.01 });
  input.value = r[key];
  input.addEventListener('input', () => { r[key] = Number(input.value); save(); });
  wrap.append(input);
  return wrap;
}

// Settings left open, so a row doesn't shut when something in it redraws the patch.
const openRoutes = new WeakSet();
function changePatch(routes) {
  for (const r of routes) midi.remember(r.from);
  relay.release();
  router.setRoutes(routes);
  voices.forEach((v) => v.repatched());
  rememberKeys(); // a loaded patch brings its keys with it
  save();
  drawPatch();
  padView.redraw();
  markKeys();
}

let patcher = null; // the column view, made once everything it needs is here
let zonesOpen = false; // the fold stays as it was left when the list is redrawn
function drawPatch() {
  // Nothing to patch until an input has been started.
  $('patch').hidden = !active.size;
  // A cable from something that isn't there now (a limb the loop was recorded without) feeds nothing,
  // so its socket goes back to its own setting instead of keeping the last value.
  const fed = router.routes.filter((r) => r.from && active.has(inputOf(heard(r))) && !offGrid({ ...r, from: heard(r) }));
  voices.forEach((v) => v.sync(fed));
  patcher?.draw();
  const list = $('routes');
  list.textContent = '';
  // With "All zones" in the patch, routes for single zones go in a fold of their own.
  const hasAll = router.routes.some((r) => r.from.endsWith('.zones'));
  let fold = null;
  const single = (r) => hasAll && /^(camera|touch)\.(zone|amount)\d+$/.test(r.from);
  for (const v of voices.slice(0, voiceCount)) {
    const box = document.createElement('div');
    box.className = 'route-voice';
    const title = document.createElement('h4');
    title.textContent = v.name;
    box.append(title, barFor(v));
    list.append(box);
  }
  if (voiceCount < 4) {
    const add = document.createElement('button');
    add.className = 'pt-add';
    add.textContent = '+ Voice';
    add.addEventListener('click', addVoice);
    list.append(add);
  }
  router.routes.forEach((r, index) => {
    if (offGrid(r) || (r.from && !isFed(r))) return;
    const row = document.createElement('div');
    row.className = 'route';

    const from = picker(sources.filter((s) => (active.has(s.id) || s.id === inputOf(r.from)) && s.signals.length).map((s) => ({ name: s.name, items: s.signals })), r.from, 'When');
    const to = picker(targetsNow(r.to), r.to, 'Do');
    from.className = 'from';
    to.className = 'to';
    from.addEventListener('change', () => { r.from = from.value; changePatch(router.routes); });
    to.addEventListener('change', () => {
      r.to = to.value;
      // A loop button should answer a soft key press too.
      if (/^loop\.(record|reverse)/.test(r.to)) r.threshold = 0.01;
      changePatch(router.routes);
    });

    const remove = document.createElement('button');
    remove.className = 'plain';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove this route');
    remove.addEventListener('click', () => changePatch(router.routes.filter((_, i) => i !== index)));

    const more = document.createElement('details');
    more.innerHTML = '<summary>Settings</summary>';
    // Notes pass straight to "follow the note": nothing to adjust.
    const straight = r.to === 'relay.follow' && (r.from === 'mic.note' || r.from === 'keys.note');
    const onOff = isSwitch(r.from);
    // An on/off signal into a hit, or into a note, leaves nothing to adjust.
    if (straight || (onOff && targetById.get(r.to)?.kind === 'trigger')) {
      more.hidden = true;
    } else if (targetById.get(r.to)?.kind === 'trigger') {
      more.append(slider(r, 'threshold', 'Threshold'));
    } else {
      more.append(slider(r, 'min', 'Low'), slider(r, 'max', 'High'));
      if (!onOff) more.append(slider(r, 'smooth', 'Smoothing'));
    }
    // The Voice's note has its own few settings, set below.
    if (/^voice\d?\.note$/.test(r.to)) { more.textContent = ''; more.innerHTML = '<summary>Settings</summary>'; }
    // MIDI targets say which note or controller, and which channel, right on the row.
    let notePick = null;
    const strike = /^voice\d?\.strike$/.test(r.to);
    if (strike || ['relay.note', 'relay.cc', 'relay.follow'].includes(r.to)) {
      const pick = document.createElement('div');
      pick.className = 'note-pick';
      const field = (label, key, min, max, text) => {
        const wrap = document.createElement('label');
        wrap.append(label + ' ');
        const box = document.createElement('input');
        Object.assign(box, { type: 'number', min, max, step: 1 });
        box.value = r[key] ?? (key === 'channel' ? 1 : key === 'cc' ? 20 : 60);
        const hint = document.createElement('span');
        const show = () => { hint.textContent = text ? text(Math.min(max, Math.max(min, Number(box.value) || min))) : ''; };
        show();
        box.addEventListener('input', show);
        // On change, not on each key press, so a held note is ended once.
        box.addEventListener('change', () => {
          r[key] = Math.min(max, Math.max(min, Math.round(Number(box.value)) || min));
          changePatch(router.routes);
        });
        wrap.append(box, ' ', hint);
        return wrap;
      };
      if ((strike || r.to === 'relay.note') && r.from.endsWith('.zones')) {
        pick.append(field('Start note', strike ? 'plays' : 'note', 0, 127, noteName));
        const steps = document.createElement('label');
        steps.append('Zones go up by ');
        const choose = document.createElement('select');
        choose.innerHTML = '<option value="scale">scale steps</option><option value="semitones">semitones</option>';
        choose.value = r.steps ?? 'scale';
        choose.addEventListener('change', () => { r.steps = choose.value; changePatch(router.routes); });
        steps.append(choose);
        pick.append(steps);
      } else if (r.to === 'relay.note') pick.append(field('Note', 'note', 0, 127, noteName));
      if (r.to === 'relay.cc') pick.append(field('Controller', 'cc', 0, 127));
      if (strike && !r.from.endsWith('.zones')) pick.append(field('Note', 'plays', 0, 127, noteName));
      else if (!strike) pick.append(field('Channel', 'channel', 1, 16));
      notePick = pick;
    }
    if (/^voice\d?\.note$/.test(r.to)) {
      const pick = document.createElement('div');
      pick.className = 'note-pick';
      const add = (label, control) => {
        const wrap = document.createElement('label');
        wrap.append(label + ' ', control);
        pick.append(wrap);
      };
      const steps = document.createElement('input');
      Object.assign(steps, { type: 'number', min: 2, max: 24, step: 1, value: r.count ?? 8 });
      steps.addEventListener('change', () => { r.count = Math.min(24, Math.max(2, Math.round(Number(steps.value)) || 8)); changePatch(router.routes); });
      add('Steps', steps);
      const scale = document.createElement('select');
      for (const name of Object.keys(SCALES)) scale.append(new Option(name, name));
      scale.value = r.scale ?? 'pentatonic';
      scale.addEventListener('change', () => { r.scale = scale.value; delete r.shift; changePatch(router.routes); });
      add('Scale', scale);
      const play = document.createElement('select');
      play.append(new Option('stepped', ''), new Option('glide', 'glide'));
      play.value = r.glide ? 'glide' : '';
      play.addEventListener('change', () => { r.glide = play.value === 'glide'; delete r.shift; changePatch(router.routes); });
      add('Play', play);
      notePick = pick;
    }
    const invert = document.createElement('label');
    invert.innerHTML = '<input type="checkbox"> Invert';
    invert.firstChild.checked = r.invert;
    invert.firstChild.addEventListener('change', (e) => { r.invert = e.target.checked; save(); });
    // Kept in sight if it was already ticked, so it can be unticked.
    if (!onOff || r.invert) more.append(invert);
    more.open = openRoutes.has(r);
    more.addEventListener('toggle', () => { if (more.open) openRoutes.add(r); else openRoutes.delete(r); });

    const when = document.createElement('span');
    when.textContent = 'When';
    const then = document.createElement('span');
    then.textContent = 'do';
    row.append(when, from, then, to, remove);
    if (notePick) row.append(notePick);
    row.append(more);
    if (single(r)) {
      if (!fold) {
        fold = document.createElement('details');
        fold.className = 'zone-fold';
        fold.innerHTML = '<summary></summary><div></div>';
        fold.open = zonesOpen;
        fold.addEventListener('toggle', () => { zonesOpen = fold.open; });
        list.append(fold);
      }
      fold.lastChild.append(row);
      fold.firstChild.textContent = 'Individual zones (' + fold.lastChild.children.length + ')';
    } else list.append(row);
  });
}

function isFed(r) { return active.has(inputOf(r.from)) || active.has(inputOf(heard(r))); }
// The routes on show: not those of an input that is off, or of a zone that is gone.
const shown = () => router.routes.filter((r) => !offGrid(r) && (!r.from || isFed(r)));
patcher = createPatcher($('patcher'), {
  getState: () => ({
    routes: shown(),
    inputs: inputsNow().map((s) => ({ name: s.name, items: s.signals })),
    outputs: targetsNow().map((g) => {
      const v = voices.find((v) => v.name === g.name);
      return v ? { ...g, top: () => barFor(v) } : g;
    }),
    more: voiceCount < 4 ? { label: '+ Voice', click: addVoice } : null,
    heard,
    kindOf: (to) => targetById.get(to)?.kind,
  }),
  hear(r) { getContext(); targetById.get(r.to).output.set(r.to, 1, r.from, undefined, r); },
  connect(from, to) {
    // A loop button should answer a soft key press too.
    const extra = /^loop\.(record|reverse)/.test(to) ? { threshold: 0.01 } : {};
    // Each new cable into Strike takes the next note that isn't in use.
    if (/\.strike$/.test(to) && !from.endsWith('.zones')) {
      const used = router.routes.filter((r) => r.to === to).map((r) => r.plays ?? 60);
      extra.plays = NOTES.find((n) => !used.includes(n)) ?? 60;
    }
    const made = route(from, to, extra);
    // A socket that takes a moving value takes one cable: two would fight over it.
    const one = /^voice\d?\.(note|range|tone|length|loud|steps)$/.test(to);
    changePatch([...router.routes.filter((r) => !(one && r.to === to)), made]);
    return made;
  },
  change: () => changePatch(router.routes),
  tune: save,
  remove: (gone) => changePatch(router.routes.filter((r) => r !== gone)),
});

// Two ways of looking at the same patch.
function showView(view) {
  const nodes = view !== 'list';
  $('view-nodes').setAttribute('aria-pressed', nodes);
  $('view-list').setAttribute('aria-pressed', !nodes);
  $('patcher').hidden = !nodes;
  $('routes').hidden = nodes;
  $('add-route').hidden = nodes;
  try { localStorage.setItem('toolkit-patch-view', view); } catch { /* not allowed: carry on */ }
  drawPatch();
}
$('view-nodes').addEventListener('click', () => showView('nodes'));
$('view-list').addEventListener('click', () => showView('list'));

$('add-route').addEventListener('click', () => changePatch([...router.routes, newRoute()]));
$('reset').addEventListener('click', () => {
  camera.setGrid(2, 2);
  touch.setGrid(1, 1);
  showTouchGrid();
  showGrid();
  showMeters(camera);
  faders.setCount(4);
  introduced.clear();
  usedKeys.clear();
  setVoices([{}]);
  changePatch([]);
  // Nothing is chosen or named now; patches saved earlier are untouched.
  $('patch-name').value = '';
  showPatches();
  $('patch-status').textContent = 'New patch.';
});

// ---- menu -------------------------------------------------------------------
function showMenu(yes) {
  $('menu').hidden = !yes;
  $('menu-btn').setAttribute('aria-expanded', yes);
}
$('menu-btn').addEventListener('click', () => showMenu($('menu').hidden));
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu-wrap')) showMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') showMenu(false); });

// ---- saved patches ----------------------------------------------------------
const PATCHES = 'soniphorm-toolkit-patches';
let patches = {};
try { patches = JSON.parse(localStorage.getItem(PATCHES)) || {}; } catch { /* none yet */ }

function showPatches(chosen = '') {
  const list = $('patches');
  list.textContent = '';
  list.append(new Option(Object.keys(patches).length ? 'Load a patch...' : 'No saved patches', ''));
  for (const name of Object.keys(patches).sort()) list.append(new Option(name, name));
  list.value = chosen;
  $('patch-delete').hidden = !chosen;
}
function keepPatches() {
  try { localStorage.setItem(PATCHES, JSON.stringify(patches)); } catch { /* private browsing */ }
}
// A patch is the routes and how the inputs are set up.
const snapshot = () => JSON.parse(JSON.stringify({
  routes: router.routes, faders: faders.count, cols: camera.cols, rows: camera.rows, sense: camera.sensitivity, mirror: camera.mirrored,
  mode: camera.mode, parts: camera.parts, colour: camera.colour, tolerance: camera.tolerance, touchGrid: [touch.cols, touch.rows], touchVel: touch.byHeight,
  gate: mic.gate, low: mic.low, high: mic.high, settle: mic.settle, size: gps.size, voices: voiceSettings(),
}));
function load(patch) {
  const p = JSON.parse(JSON.stringify(patch));
  faders.setCount(p.faders ?? faders.count);
  camera.setGrid(p.cols, p.rows);
  showGrid();
  showMeters(camera);
  camera.sensitivity = p.sense;
  $('cam-sense').value = p.sense;
  setMirror(Boolean(p.mirror));
  camera.colour = p.colour ?? null;
  camera.tolerance = p.tolerance ?? 0.35;
  camera.setParts(p.parts ?? ['leftArm', 'rightArm']);
  camera.setMode(p.mode ?? 'movement');
  showMode();
  touch.setGrid(...(p.touchGrid ?? [1, 1]));
  touch.byHeight = p.touchVel ?? true;
  showTouchGrid();
  showMeters(touch);
  Object.assign(mic, { gate: p.gate, low: p.low, high: p.high });
  $('mic-gate').value = p.gate;
  mic.settle = p.settle ?? 80;
  showSettle();
  showRange();
  gps.resize(p.size);
  $('gps-size').value = p.size;
  showSize();
  Object.keys(starter).forEach((id) => introduced.add(id)); // a saved patch says what is routed
  setVoices(p.voices ?? [{}]);
  changePatch(upToDate(p.routes));
}
$('patches').addEventListener('change', () => {
  const name = $('patches').value;
  $('patch-delete').hidden = !name;
  if (!name) return;
  $('patch-name').value = name;
  load(patches[name]);
  $('patch-status').textContent = 'Loaded "' + name + '". Its routes show once their inputs are on.';
});
$('patch-save').addEventListener('click', () => {
  const name = $('patch-name').value.trim();
  if (!name) return $('patch-name').focus();
  patches[name] = snapshot();
  keepPatches();
  showPatches(name);
  $('patch-status').textContent = 'Saved "' + name + '".';
});
$('patch-delete').addEventListener('click', () => {
  $('patch-status').textContent = 'Deleted "' + $('patches').value + '".';
  delete patches[$('patches').value];
  keepPatches();
  $('patch-name').value = '';
  showPatches();
});
showPatches();

// ---- outputs ----------------------------------------------------------------
soundOn = saved.sound ?? true;
function showSound() {
  // The switch drawn beside the word shows the state (see style.css).
  $('sound').textContent = 'Sound';
  $('sound').setAttribute('aria-pressed', soundOn);
}
$('sound').addEventListener('click', () => {
  soundOn = !soundOn;
  getOutput().gain.setTargetAtTime(soundOn ? 1 : 0, getContext().currentTime, 0.02);
  showSound();
  save();
});
showSound();
function setWave() { voice.wave = keyVoice.wave = $('wave').value; }
$('wave').value = saved.wave ?? 'triangle';
$('wave').addEventListener('change', () => { setWave(); save(); });
setWave();

let sending = false;
const state = (text) => { $('relay-status').textContent = text; };
function showReceiveLink() {
  $('receive-link').href = 'receive.html#' + encodeURIComponent($('channel').value.trim());
}
function disconnect() {
  relay.disconnect();
  sending = false;
  $('connect').textContent = 'Internet relay: connect';
  state('');
}
$('channel').addEventListener('change', () => { if (sending) disconnect(); showReceiveLink(); save(); });
$('connect').addEventListener('click', async () => {
  if (sending) return disconnect();
  const channel = $('channel').value.trim();
  if (!channel) return state('Type a channel name first.');
  try {
    state('Connecting...');
    await relay.connect(channel, state);
    sending = true;
    $('connect').textContent = 'Internet relay: disconnect';
  } catch (error) {
    state(error.message);
  }
});

// Bluetooth MIDI goes straight to a device, without the internet.
const showBluetooth = (text = '') => {
  $('bt-connect').textContent = relay.bluetooth ? 'Bluetooth MIDI: disconnect' : 'Bluetooth MIDI: connect';
  $('bt-status').textContent = text || (relay.bluetooth ? 'Connected to ' + relay.bluetooth + '.' : '');
};
relay.onBluetoothLost = () => showBluetooth('Bluetooth disconnected.');
$('bt-connect').addEventListener('click', async () => {
  if (relay.bluetooth) { relay.disconnectBluetooth(); return showBluetooth(); }
  $('bt-connect').disabled = true;
  showBluetooth('Choose a device...');
  try {
    await relay.connectBluetooth();
    showBluetooth();
  } catch (error) {
    // Closing the chooser without picking anything is not a fault.
    showBluetooth(error.name === 'NotFoundError' ? '' : 'Could not connect: ' + error.message);
  }
  $('bt-connect').disabled = false;
});

// USB MIDI out: a cable to a computer, or any other MIDI output the browser can see.
const showUsb = (text = '') => {
  $('usb-connect').textContent = relay.usb ? 'MIDI out: disconnect' : 'MIDI out: connect';
  $('usb-status').textContent = text || (relay.usb ? 'Sending to ' + relay.usb + '.' : '');
  if (!relay.usb) $('usb-choose').hidden = true;
};
relay.onUsbError = (text) => showUsb('The MIDI port refused a message: ' + text + '. Disconnect and connect again.');
relay.onUsbLost = () => showUsb('The MIDI port went away. Check the cable and USB mode, then connect again.');
// The port last used is remembered, and connected again when the page is next opened.
const PORT = 'toolkit-midi-port';
const lastPort = () => { try { return localStorage.getItem(PORT); } catch { return null; } };
const keepPort = (name) => { try { name ? localStorage.setItem(PORT, name) : localStorage.removeItem(PORT); } catch { /* not remembered */ } };

// With `again`, only the remembered port will do, and nothing is said if it isn't there.
async function connectUsb(again) {
  $('usb-connect').disabled = true;
  try {
    const { access, outputs } = await relay.usbOutputs();
    // Windows' own synth is listed first but is rarely what is wanted, so it goes to the bottom.
    const builtIn = (o) => Number(/wavetable synth/i.test(o.name));
    outputs.sort((a, b) => builtIn(a) - builtIn(b));
    const before = outputs.find((o) => o.name === lastPort());
    const use = (output) => { relay.useUsb(access, output); keepPort(output.name); showUsb(); };
    if (again && !before) { /* the port isn't there just now */ }
    else if (!outputs.length) showUsb('No MIDI port found. On Android, pull down the USB notification and choose MIDI first.');
    else {
      // More than one: pick which. The phone's own port to the computer is usually named for USB or the phone.
      if (outputs.length > 1) {
        const list = $('usb-port');
        list.textContent = '';
        for (const o of outputs) list.append(new Option(o.name || o.id, o.id));
        list.value = (before ?? outputs[0]).id;
        list.onchange = () => { relay.disconnectUsb(); use(outputs.find((o) => o.id === list.value)); };
        $('usb-choose').hidden = false;
      }
      use(before ?? outputs[0]);
    }
  } catch (error) {
    showUsb('Could not connect: ' + error.message);
  }
  $('usb-connect').disabled = false;
}
$('usb-connect').addEventListener('click', () => {
  if (!relay.usb) return connectUsb(false);
  relay.disconnectUsb();
  keepPort(null); // switched off by hand, so it stays off
  showUsb();
});
// Only where MIDI has already been allowed, so opening the page never asks for anything.
if (lastPort()) navigator.permissions?.query({ name: 'midi' }).then((p) => { if (p.state === 'granted') connectUsb(true); }).catch(() => {});

// ---- faders and the Drive remote --------------------------------------------
$('fader-add').addEventListener('click', () => {
  faders.setCount(faders.count + 1);
  if (introduced.has('faders')) changePatch(fillFaders(router.routes, 'fader.' + faders.count));
  else introduce('faders');
});
$('fader-remove').addEventListener('click', () => {
  faders.setCount(faders.count - 1);
  changePatch(router.routes);
});

const drive = createDrive((status, a, b) => {
  const sent = relay.direct([status, a, b]);
  $('drive-status').textContent = sent ? '' : 'Connect Bluetooth MIDI or Send below first.';
});
drive.restore(saved.drive);
drawDrive(drive, { settings: $('drive-settings'), panel: $('drive-panel'), unit: $('drive-unit'), onSave: save });
$('drive-stop').addEventListener('click', () => drive.stopAll());

showReceiveLink();
showView(localStorage.getItem('toolkit-patch-view') ?? 'nodes');
drawPatch();
save();
