// Wires the inputs, the patch and the outputs to the page.

import { createRouter, newRoute } from './router.js?v=29';
import { createTilt } from './sources/tilt.js?v=29';
import { createMic } from './sources/mic.js?v=29';
import { noteName } from './sources/pitch.js?v=29';
import { createCamera } from './sources/camera.js?v=29';
import { createGps } from './sources/gps.js?v=29';
import { createRecorder, createPlayer } from './sources/loop.js?v=29';
import { createVoice } from './outputs/voice.js?v=29';
import { createKeys } from './sources/keys.js?v=29';
import { createTuner, tuning } from './sources/tuner.js?v=29';
import { createFaders } from './sources/faders.js?v=29';
import { createDrive, drawDrive } from './controls/drive.js?v=29';
import { createSynth, NOTES } from './outputs/synth.js?v=29';
import { createRelay } from './outputs/relay.js?v=29';

const $ = (id) => document.getElementById(id);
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

const camera = createCamera($('cam-video'), $('cam-grid'));
const mic = createMic(getContext);
const gps = createGps();
const keyboard = {
  id: 'keys',
  name: 'Keyboard',
  signals: [
    { id: 'keys.note', label: 'Note' },
  ],
};
const tilt = createTilt();
const faders = createFaders($('faders'), (id, value) => emit(id, value));
const sources = [tilt, mic, camera, keyboard, faders, gps];
const synth = createSynth(getContext, getOutput);
const relay = createRelay();
const voice = createVoice(getContext, getOutput);
const outputs = [synth, relay];

const targetById = new Map(outputs.flatMap((o) => o.targets.map((t) => [t.id, { ...t, output: o }])));
// A route from "All zones" becomes a route for each zone: its own note on the phone's tone or on MIDI.
const spreadZone = (r, n) => r.to === 'synth.notes' ? { ...r, to: 'synth.note' + n }
  // From the route's start note: up the scale the phone plays, or one semitone for each zone.
  : r.to === 'relay.note' ? { ...r, note: Math.min(127, r.note + (r.steps === 'semitones' ? n - 1 : (NOTES[n - 1] ?? 0) - NOTES[0])) }
  : r;
const router = createRouter((id) => targetById.get(id)?.kind, (id, v, from, note, route) => targetById.get(id).output.set(id, v, from, note, route), spreadZone);

const route = (from, to, extra = {}) => ({ ...newRoute(from, to), ...extra });
// What each input is patched to the first time it is used.
const starter = {
  tilt: () => [route('tilt.roll', 'synth.pitch', { smooth: 0.5 }), route('tilt.pitch', 'synth.bright', { smooth: 0.5 })],
  mic: () => [route('mic.note', 'relay.follow')],
  camera: () => [route('camera.zones', 'synth.notes')],
  keys: () => [route('keys.note', 'relay.follow')],
  faders: () => faders.signals.map(({ id }) => route(id, 'relay.cc', { cc: 19 + Number(id.slice('fader.'.length)) })),
  gps: () => [route('gps.east', 'relay.cc', { cc: 24 }), route('gps.north', 'relay.cc', { cc: 25 })],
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
function fillZones(routes) {
  const notes = routes.filter((r) => /^camera\.zone\d+$/.test(r.from));
  if (!notes.length) return routes; // the camera isn't patched, so there is nothing to continue
  const midi = notes.some((r) => r.to === 'relay.note');
  const sound = !midi || notes.some((r) => r.to.startsWith('synth.note'));
  const added = [];
  for (const { id } of camera.zones) {
    if (notes.some((r) => r.from === id)) continue;
    const i = Number(id.slice('camera.zone'.length)) - 1;
    if (sound) added.push(route(id, 'synth.note' + (i + 1)));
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
const offGrid = (r) => (r.from.startsWith('camera.') && !camera.signals.some((s) => s.id === r.from))
  || (r.from.startsWith('fader.') && !faders.signals.some((s) => s.id === r.from));

let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* start fresh */ }
// Older patches had the mic's note twice.
const upToDate = (routes) => routes.map((r) => {
  if (r.from === 'mic.pitch') r = { ...r, from: 'mic.note' };
  // Each MIDI note used to be a target of its own.
  const note = /^relay\.note(\d+)$/.exec(r.to);
  if (note) return { ...r, to: 'relay.note', note: Number(note[1]) };
  const cc = /^relay\.cc(\d+)$/.exec(r.to);
  return cc ? { ...r, to: 'relay.cc', cc: Number(cc[1]) } : r;
});
router.setRoutes(upToDate(saved.routes ?? []));
camera.setGrid(saved.cols ?? 2, saved.rows ?? 2);
faders.setCount(saved.faders ?? 4);
// The patch used to start with a route for every input. Take out the ones nobody changed.
if (!saved.lazy) {
  const unchanged = (r) => {
    const n = Number(/(\d+)$/.exec(r.from)?.[1]);
    return (r.from === 'tilt.roll' && r.to === 'synth.pitch' && r.smooth === 0.5)
      || (r.from === 'tilt.pitch' && r.to === 'synth.bright' && r.smooth === 0.5)
      || (r.from.startsWith('camera.zone') && (r.to === 'synth.note' + n || (r.to === 'relay.note' && r.note === NOTES[n - 1])))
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
        gate: mic.gate, low: mic.low, high: mic.high, settle: mic.settle, size: gps.size,
        a4: keyVoice.a4, octave: keys.octave, sense: camera.sensitivity, mirror: camera.mirrored, device: camera.deviceId, mode: camera.mode, colour: camera.colour, tolerance: camera.tolerance, sound: soundOn, wave: $('wave').value,
        take, lazy: true, introduced: [...introduced], faders: faders.count, drive: drive.state() }));
  } catch { /* private browsing: the patch just isn't kept */ }
}

// A phone at rest goes quiet: the tone it was playing stops, and its MIDI notes end.
tilt.onStill = () => {
  if (router.routes.some((r) => r.from.startsWith('tilt.') && r.to === 'synth.pitch')) synth.hush();
  for (const { id } of tilt.signals) relay.rest(id);
};

// ---- inputs -----------------------------------------------------------------
const meters = new Map();
function emit(id, value, note) {
  const meter = meters.get(id);
  if (meter) meter.style.width = (note === 0 ? 0 : Math.round(value * 100)) + '%';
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
    if (id === 'keys' || id === 'faders') {
      if (yes) { active.add(id); introduce(id); } else active.delete(id);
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
      drawPatch();
      open(source.id, false);
      button.textContent = 'Start';
      note.textContent = '';
      synth.hush();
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
// Full screen: the picture fills the screen, for watching while performing. Phones that
// won't take the browser's own full screen still get the page's, which hides everything else.
const stage = $('cam-stage');
function fullScreen(yes) {
  const aspect = $('cam-video').videoWidth / ($('cam-video').videoHeight || 1);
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
$('cam-video').addEventListener('resize', () => { const v = $('cam-video'); if (v.videoWidth) stage.style.setProperty('--ar', v.videoWidth / v.videoHeight); });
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
  $('cam-sense-row').hidden = camera.mode === 'finger';
  $('cam-off-hint').hidden = camera.mode === 'colour';
  $('cam-tolerance').value = camera.tolerance;
  $('cam-swatch').style.background = camera.colour ? `rgb(${camera.colour})` : '';
}
camera.onStatus = (text) => { $('camera-status').textContent = text; };
camera.onColour = () => { showMode(); save(); };
camera.colour = saved.colour ?? null;
camera.tolerance = saved.tolerance ?? camera.tolerance;
camera.setMode(saved.mode ?? 'movement');
showMode();
$('cam-mode').addEventListener('change', (e) => { camera.setMode(e.target.value); showMode(); save(); });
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
$('gps-centre').addEventListener('click', () => {
  if (!gps.centreHere()) $('gps-status').textContent = 'Start GPS first.';
});

// ---- patch ------------------------------------------------------------------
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

function changePatch(routes) {
  relay.release();
  router.setRoutes(routes);
  synth.hush();
  save();
  drawPatch();
}

let zonesOpen = false; // the fold stays as it was left when the list is redrawn
function drawPatch() {
  // Nothing to patch until an input has been started.
  $('patch').hidden = !active.size;
  const list = $('routes');
  list.textContent = '';
  // With "All zones" in the patch, routes for single zones go in a fold of their own.
  const hasAll = router.routes.some((r) => r.from === 'camera.zones');
  let fold = null;
  const single = (r) => hasAll && /^camera\.(zone|amount)\d+$/.test(r.from);
  router.routes.forEach((r, index) => {
    if (offGrid(r) || (r.from && !active.has(inputOf(r.from)))) return;
    const row = document.createElement('div');
    row.className = 'route';

    const from = picker(sources.filter((s) => active.has(s.id) || s.id === inputOf(r.from)).map((s) => ({ name: s.name, items: s.signals })), r.from, 'When');
    const to = picker(outputs.map((o) => ({ name: o.name, items: o.targets })), r.to, 'Do');
    from.className = 'from';
    to.className = 'to';
    from.addEventListener('change', () => { r.from = from.value; changePatch(router.routes); });
    to.addEventListener('change', () => { r.to = to.value; changePatch(router.routes); });

    const remove = document.createElement('button');
    remove.className = 'plain';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove this route');
    remove.addEventListener('click', () => changePatch(router.routes.filter((_, i) => i !== index)));

    const more = document.createElement('details');
    more.innerHTML = '<summary>Settings</summary>';
    // Notes pass straight to "follow the note": nothing to adjust.
    const straight = r.to === 'relay.follow' && (r.from === 'mic.note' || r.from === 'keys.note');
    if (straight) {
      more.hidden = true;
    } else if (targetById.get(r.to)?.kind === 'trigger') {
      more.append(slider(r, 'threshold', 'Threshold'));
    } else {
      more.append(slider(r, 'min', 'Low'), slider(r, 'max', 'High'), slider(r, 'smooth', 'Smoothing'));
    }
    // MIDI targets say which note or controller, and which channel, right on the row.
    let notePick = null;
    if (['relay.note', 'relay.cc', 'relay.follow'].includes(r.to)) {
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
      if (r.to === 'relay.note' && r.from === 'camera.zones') {
        pick.append(field('Start note', 'note', 0, 127, noteName));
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
      pick.append(field('Channel', 'channel', 1, 16));
      notePick = pick;
    }
    const invert = document.createElement('label');
    invert.innerHTML = '<input type="checkbox"> Invert';
    invert.firstChild.checked = r.invert;
    invert.firstChild.addEventListener('change', (e) => { r.invert = e.target.checked; save(); });
    more.append(invert);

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

$('add-route').addEventListener('click', () => changePatch([...router.routes, newRoute()]));
$('reset').addEventListener('click', () => {
  camera.setGrid(2, 2);
  showGrid();
  showMeters(camera);
  faders.setCount(4);
  introduced.clear();
  changePatch([]);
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
  mode: camera.mode, colour: camera.colour, tolerance: camera.tolerance,
  gate: mic.gate, low: mic.low, high: mic.high, settle: mic.settle, size: gps.size,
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
  camera.setMode(p.mode ?? 'movement');
  showMode();
  Object.assign(mic, { gate: p.gate, low: p.low, high: p.high });
  $('mic-gate').value = p.gate;
  mic.settle = p.settle ?? 80;
  showSettle();
  showRange();
  gps.resize(p.size);
  $('gps-size').value = p.size;
  showSize();
  Object.keys(starter).forEach((id) => introduced.add(id)); // a saved patch says what is routed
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
  $('sound').textContent = soundOn ? 'Sound on' : 'Sound off';
  $('sound').setAttribute('aria-pressed', soundOn);
}
$('sound').addEventListener('click', () => {
  soundOn = !soundOn;
  getOutput().gain.setTargetAtTime(soundOn ? 1 : 0, getContext().currentTime, 0.02);
  showSound();
  save();
});
showSound();
function setWave() { voice.wave = keyVoice.wave = synth.wave = $('wave').value; }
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
drawPatch();
save();
