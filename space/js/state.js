// What is being edited, undo and saving. Everything several files write to lives in `app`.
import { app } from './app.js';
import { $, K, RAD, clamp, NAMES, PRE } from './spaces.js';

const norm = (d) => ((Math.round(d) % 360) + 360) % 360;
// maz: where the mic pair points. On its own it is a direction in the space; with the source it is measured from the way the source points
const atSource = (s) => (s.carry ? 0 : norm(Math.atan2(s.src[1] - s.lis[1], s.src[0] - s.lis[0]) / RAD));
// the walk starts where the source stands: one position for Build, Walk and Render
const startAtSource = (s) => {
  s.route[0] = [...s.src];
  return s;
};
const fresh = (id) => {
  const s = {
    carry: true,
    source: 'omni',
    amt: 100,
    pair: 'ears', // how the two mics are set up
    ang: 90, // degrees between them, for the setups that let you choose
    gap: 0.6, // metres apart, for a spaced pair
    mic: 'omni',
    dist: 50, // extra loss with distance: 0 is true to life
    level: 0,
    direct: 0,
    fb: -21,
    face: 0,
    speed: 1.4, // metres a second: an ordinary walk
    name: id,
    ...PRE[id].f(),
  };
  s.maz = atSource(s);
  return startAtSource(s);
};
const PSRC = (k) => (K.SOURCES[k] ? k : k === 'hyper' ? 'cardioid' : 'omni');
const micAz = (s, az) => (s.carry ? az : 0) + s.maz * RAD;
// everything the calculation needs to know about the mics, with the source pointing az
const rig = (s, az) => {
  const P = K.PAIRS[s.pair];
  return {
    ears: s.pair === 'ears',
    A: K.MICS[s.mic].a,
    az: micAz(s, az),
    ang: (s.pair === 'xy' || s.pair === 'ab' ? s.ang : P.ang) * RAD,
    gap: s.pair === 'ab' ? s.gap : P.gap,
  };
};
const pat = (s) => K.pattern(s.source, s.amt);
app.scene = fresh('box');
app.selected = null;
app.mode = 'build';
let hist = [];
app.distance = 0;
app.spin = false;
app.adding = false;
try {
  const s = JSON.parse(localStorage.getItem('soniphorm-space') || 'null');
  if (s && s.parts && s.parts.every((p) => NAMES[p.type] && K.MATS[p.mat])) {
    app.scene = { ...fresh('box'), ...s };
    startAtSource(app.scene);
    if (!K.MICS[s.mic]) app.scene.mic = 'omni';
    if (!K.PAIRS[s.pair]) {
      // saved before the mic was a pair
      app.scene.pair = app.scene.mic === 'omni' ? 'ears' : 'xy';
      if (app.scene.mic === 'omni') s.maz = null;
    }
    if (!isFinite(s.maz) || s.maz === null) app.scene.maz = atSource(app.scene);
    app.uid = Math.max(0, ...app.scene.parts.map((p) => p.id)) + 1;
  }
} catch (e) {}
const save = () => {
  try {
    localStorage.setItem('soniphorm-space', JSON.stringify(app.scene));
  } catch (e) {}
};
app.scene.source = PSRC(app.scene.source);
app.scene.amt = clamp(app.scene.amt, 0, 100);
app.lastMark = '';
const mark = (tag) => {
  if (tag && tag === app.lastMark) return;
  app.lastMark = tag || '';
  hist.push(JSON.stringify(app.scene));
  if (hist.length > 60) hist.shift();
  $('undo').disabled = false;
};
const part = () => app.scene.parts.find((p) => p.id === app.selected);
export { startAtSource, norm, atSource, rig, micAz, fresh, pat, hist, save, mark, part };
