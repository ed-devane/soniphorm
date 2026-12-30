// What is being edited, undo and saving. Everything several files write to lives in `app`.
import { app } from './app.js';
import { $, K, RAD, clamp, NAMES, PRE } from './spaces.js';

const norm = (d) => ((Math.round(d) % 360) + 360) % 360;
// maz: where the mic points. On its own it is a direction in the space; with the source it is measured from the way the source points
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
const mpat = (s) => K.micPattern(s.mic);
const micAz = (s, az) => (s.carry ? az : 0) + s.maz * RAD;
const pat = (s) => K.pattern(s.source, s.amt);
app.scene = fresh('hub');
app.selected = null;
app.mode = 'build';
let hist = [];
app.distance = 0;
app.spin = false;
app.adding = false;
try {
  const s = JSON.parse(localStorage.getItem('soniphorm-space') || 'null');
  if (s && s.parts && s.parts.every((p) => NAMES[p.type] && K.MATS[p.mat])) {
    app.scene = { ...fresh('hub'), ...s };
    startAtSource(app.scene);
    if (!K.MICS[s.mic]) app.scene.mic = 'omni';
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
export { startAtSource, norm, atSource, mpat, micAz, fresh, pat, hist, save, mark, part };
