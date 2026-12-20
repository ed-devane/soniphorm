// Wires the inputs, the patch and the outputs to the page.

import { createRouter, newRoute } from './router.js?v=2';
import { createTilt } from './sources/tilt.js?v=2';
import { createMic } from './sources/mic.js?v=2';
import { noteName } from './sources/pitch.js?v=2';
import { createCamera } from './sources/camera.js?v=2';
import { createGps } from './sources/gps.js?v=2';
import { ROOTS, SCALES, guessKeys, allowedNotes, snap, degreeNote } from './sources/key.js?v=2';
import { createRecorder, createPlayer } from './sources/loop.js?v=2';
import { createVoice } from './outputs/voice.js?v=2';
import { createKeys } from './sources/keys.js?v=2';
import { createTuner, tuning } from './sources/tuner.js?v=2';
import { createSynth } from './outputs/synth.js?v=2';
import { createRelay } from './outputs/relay.js?v=2';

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
const sources = [createTilt(), mic, camera, keyboard, gps];
const synth = createSynth(getContext, getOutput);
const relay = createRelay();
const voice = createVoice(getContext, getOutput);
const outputs = [synth, relay];

const targetById = new Map(outputs.flatMap((o) => o.targets.map((t) => [t.id, { ...t, output: o }])));
const router = createRouter((id) => targetById.get(id)?.kind, (id, v, from, note) => targetById.get(id).output.set(id, v, from, note));

const route = (from, to, extra = {}) => ({ ...newRoute(from, to), ...extra });
const defaults = () => [
  route('tilt.roll', 'synth.pitch', { smooth: 0.5 }),
  route('tilt.pitch', 'synth.bright', { smooth: 0.5 }),
  ...[1, 2, 3, 4].map((n) => route('camera.zone' + n, 'synth.note' + n)),
];

let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* start fresh */ }
// Older patches had the mic's note twice.
const upToDate = (routes) => routes.map((r) => (r.from === 'mic.pitch' ? { ...r, from: 'mic.note' } : r));
router.setRoutes(upToDate(saved.routes ?? defaults()));
camera.setGrid(saved.cols ?? 2, saved.rows ?? 2);
$('channel').value = saved.channel || Math.random().toString(36).slice(2, 8);

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(
      { routes: router.routes, cols: camera.cols, rows: camera.rows, channel: $('channel').value,
        gate: mic.gate, low: mic.low, high: mic.high, settle: mic.settle, size: gps.size,
        a4: keyVoice.a4, octave: keys.octave, sense: camera.sensitivity, mirror: camera.mirrored, sound: soundOn, wave: $('wave').value,
        root: $('root').value, scale: $('scale').value, played, take }));
  } catch { /* private browsing: the patch just isn't kept */ }
}

// ---- inputs -----------------------------------------------------------------
const meters = new Map();
function emit(id, value, note) {
  const meter = meters.get(id);
  if (meter) meter.style.width = (note === 0 ? 0 : Math.round(value * 100)) + '%';
  router.emit(id, value, note);
}

function showMeters(source) {
  const box = $(source.id + '-meters');
  box.textContent = '';
  for (const signal of source.signals) {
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
  fold.addEventListener('click', () => open(id, fold.getAttribute('aria-expanded') !== 'true'));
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

// One mark for each note on the slider's scale; the one being heard stands as tall as it is loud.
const marks = new Map();
for (let note = Number(ends[0].min); note <= Number(ends[0].max); note++) {
  const mark = document.createElement('i');
  mark.style.setProperty('--at', (note - ends[0].min) / (ends[0].max - ends[0].min));
  marks.set(note, mark);
  $('mic-heard').append(mark);
}
let lit = null;
mic.onHeard = (note, level) => {
  const mark = marks.get(note) ?? null;
  if (lit && lit !== mark) lit.style.height = '0';
  if (mark) mark.style.height = Math.round(level * 100) + '%';
  lit = mark;
};
camera.sensitivity = saved.sense ?? camera.sensitivity;
$('cam-sense').value = camera.sensitivity;
$('cam-sense').addEventListener('input', (e) => { camera.sensitivity = Number(e.target.value); save(); });
function setMirror(on) {
  camera.setMirror(on);
  $('cam-mirror').checked = on;
}
setMirror(saved.mirror ?? false);
$('cam-mirror').addEventListener('change', (e) => { setMirror(e.target.checked); save(); });
const showGrid = () => { $('cam-cols').value = camera.cols; $('cam-rows').value = camera.rows; };
showGrid();
for (const id of ['cam-cols', 'cam-rows']) {
  $(id).addEventListener('change', () => {
    camera.setGrid(Number($('cam-cols').value), Number($('cam-rows').value));
    showMeters(camera);
    drawPatch();
    save();
  });
}

// ---- notes: key, snapping, loop and oscillator -------------------------------
let played = saved.played ?? []; // note names heard in the last Learn take
let take = saved.take ?? null; // the last Learn take, for the loop
let recorder = null;

for (const [i, name] of ROOTS.entries()) $('root').append(new Option(name, i));
$('scale').append(new Option('Off', 'off'));
for (const [id, s] of Object.entries(SCALES)) $('scale').append(new Option(s.label, id));
$('scale').append(new Option('My own notes', 'played'));
$('root').value = saved.root ?? 0;
$('scale').value = saved.scale ?? 'off';

const allowed = () => allowedNotes(Number($('root').value), $('scale').value, played);
const snapped = (note) => snap(note, allowed());
relay.snap = snapped;
// Zones and triggers play notes that belong to the scale.
relay.noteFor = synth.noteFor = (i) => degreeNote(i, Number($('root').value), allowed());

// Every note, live or from the loop, goes through here.
let position = null; // where the last note sat in the range, 0 to 1
function sendNote(raw) {
  const note = raw === null ? null : snapped(raw);
  if (note !== null) {
    const span = mic.high - mic.low;
    // The bottom of the range is 0, the top is 1. It stays put in silence.
    position = span ? Math.min(1, Math.max(0, (note - mic.low) / span)) : 0;
  }
  if (position !== null) emit('mic.note', position, note ?? 0);
  voice.play(player.playing ? note : null); // only the loop is heard here
  const name = note === null ? 'No note' : `${player.playing ? 'Loop' : 'Hearing'} ${noteName(note)} (${note})`;
  $('mic-status').textContent = note !== null && note !== raw ? `${name}, snapped from ${noteName(raw)}` : name;
}
const player = createPlayer(sendNote);
mic.onNote = (note) => {
  if (player.playing || keyHeld !== null) return; // the loop or a key has the floor
  recorder?.add(note);
  sendNote(note);
};

function showLoop() {
  $('play-loop').disabled = !take;
  $('play-loop').textContent = player.playing ? 'Stop loop' : 'Play loop';
}
function choose(root, scale) {
  $('root').value = root;
  $('scale').value = scale;
  save();
}
$('learn').addEventListener('click', () => {
  if (!recorder) {
    player.stop();
    showLoop();
    recorder = createRecorder();
    $('learn').textContent = 'Stop learning';
    $('guesses').textContent = 'Listening...';
    return;
  }
  const result = recorder.finish();
  recorder = null;
  $('learn').textContent = 'Learn';
  $('guesses').textContent = '';
  if (!result) { $('guesses').textContent = 'No notes came in. Start the microphone or play the keyboard.'; return; }
  take = { events: result.events, length: result.length };
  played = result.heard.flatMap((time, i) => (time ? [i] : []));
  const guesses = guessKeys(result.heard).slice(0, 3);
  $('guesses').append('Sounds like');
  for (const key of guesses) {
    const button = document.createElement('button');
    button.className = 'plain';
    button.textContent = `${ROOTS[key.root]} ${key.scale}`;
    button.addEventListener('click', () => choose(key.root, key.scale));
    $('guesses').append(button);
  }
  choose(guesses[0].root, guesses[0].scale);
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
for (const id of ['root', 'scale']) {
  $(id).addEventListener('change', save);
}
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

function drawPatch() {
  const list = $('routes');
  list.textContent = '';
  router.routes.forEach((r, index) => {
    const row = document.createElement('div');
    row.className = 'route';

    const from = picker(sources.map((s) => ({ name: s.name, items: s.signals })), r.from, 'When');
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
    const invert = document.createElement('label');
    invert.innerHTML = '<input type="checkbox"> Invert';
    invert.firstChild.checked = r.invert;
    invert.firstChild.addEventListener('change', (e) => { r.invert = e.target.checked; save(); });
    more.append(invert);

    const when = document.createElement('span');
    when.textContent = 'When';
    const then = document.createElement('span');
    then.textContent = 'do';
    row.append(when, from, then, to, remove, more);
    list.append(row);
  });
}

$('add-route').addEventListener('click', () => changePatch([...router.routes, newRoute()]));
$('reset').addEventListener('click', () => {
  camera.setGrid(2, 2);
  showGrid();
  showMeters(camera);
  changePatch(defaults());
});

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
  routes: router.routes, cols: camera.cols, rows: camera.rows, sense: camera.sensitivity, mirror: camera.mirrored,
  gate: mic.gate, low: mic.low, high: mic.high, settle: mic.settle, size: gps.size,
  root: $('root').value, scale: $('scale').value, played,
}));
function load(patch) {
  const p = JSON.parse(JSON.stringify(patch));
  camera.setGrid(p.cols, p.rows);
  showGrid();
  showMeters(camera);
  camera.sensitivity = p.sense;
  $('cam-sense').value = p.sense;
  setMirror(Boolean(p.mirror));
  Object.assign(mic, { gate: p.gate, low: p.low, high: p.high });
  $('mic-gate').value = p.gate;
  mic.settle = p.settle ?? 80;
  showSettle();
  showRange();
  gps.resize(p.size);
  $('gps-size').value = p.size;
  showSize();
  played = p.played;
  $('root').value = p.root;
  $('scale').value = p.scale;
  changePatch(upToDate(p.routes));
}
$('patches').addEventListener('change', () => {
  const name = $('patches').value;
  $('patch-delete').hidden = !name;
  if (!name) return;
  $('patch-name').value = name;
  load(patches[name]);
});
$('patch-save').addEventListener('click', () => {
  const name = $('patch-name').value.trim();
  if (!name) return $('patch-name').focus();
  patches[name] = snapshot();
  keepPatches();
  showPatches(name);
});
$('patch-delete').addEventListener('click', () => {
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
  $('connect').textContent = 'Connect';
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
    $('connect').textContent = 'Disconnect';
  } catch (error) {
    state(error.message);
  }
});

showReceiveLink();
drawPatch();
save();
