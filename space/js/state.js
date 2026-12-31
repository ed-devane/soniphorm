// What is being edited, undo and saving. Everything several files write to lives in `app`.
import { app } from './app.js';
import { $, K, RAD, clamp, NAMES, PRE } from './spaces.js';
import { walkPath } from './path.js';

const norm = (d) => ((Math.round(d) % 360) + 360) % 360;
// maz: where the mic pair points. On its own it is a direction in the space; with the source it is measured from the way the source points
const atSource = (s) => (s.carry ? 0 : norm(Math.atan2(s.src[1] - s.lis[1], s.src[0] - s.lis[0]) / RAD));
// Facing the place where the walk comes closest, so the source passes from one side to the other
const across = (s) => {
  const P = walkPath(s);
  let best = Infinity,
    az = s.maz;
  for (let i = 1; i < P.length; i++) {
    const [a, b] = [P[i - 1], P[i]],
      ux = b[0] - a[0],
      uy = b[1] - a[1],
      t = clamp(((s.lis[0] - a[0]) * ux + (s.lis[1] - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1),
      x = a[0] + t * ux - s.lis[0],
      y = a[1] + t * uy - s.lis[1],
      d = Math.hypot(x, y);
    if (d < best - 1e-6) {
      best = d;
      az = norm((d > 0.3 ? Math.atan2(y, x) : Math.atan2(ux, -uy)) / RAD);
    }
  }
  return az;
};
// until someone turns the mic by hand it keeps facing across the walk
const autoAim = (s) => {
  if (s.auto) s.maz = s.carry ? 0 : across(s);
};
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
    auto: true, // the mic aims itself across the walk
    tail: -9, // dB: level of the late echoes when the source is close to the mic
    high: 100, // per cent: how strongly ears hear above from below
    mic: 'omni',
    up: 1.4, // metres the source is above the floor
    micUp: 1.4,
    dist: 50, // extra loss with distance: 0 is true to life
    level: 0,
    direct: 0,
    fb: -21,
    hang: { k: 'off' }, // see hang.js
    face: 0,
    speed: 1.4, // metres a second: an ordinary walk
    name: id,
    ...PRE[id].f(),
  };
  startAtSource(s);
  s.maz = atSource(s);
  autoAim(s);
  return s;
};
const PSRC = (k) => (K.SOURCES[k] ? k : k === 'hyper' ? 'cardioid' : 'omni');
const micAz = (s, az) => (s.carry ? az : 0) + s.maz * RAD;
// everything the calculation needs to know about the mics, with the source pointing az
const rig = (s, az) => {
  const P = K.PAIRS[s.pair];
  return {
    ears: s.pair === 'ears',
    high: s.high / 100,
    A: K.MICS[s.mic].a,
    az: micAz(s, az),
    ang: (s.pair === 'xy' || s.pair === 'ab' ? s.ang : P.ang) * RAD,
    gap: s.pair === 'ab' ? s.gap : P.gap,
    tail: Math.pow(10, s.tail / 20),
  };
};
const pat = (s) => K.pattern(s.source, s.amt);
app.scene = fresh('box');
app.selected = null;
app.mode = 'build';
const hist = [], // designs to go back to, and after an undo the ones to go forward to
  ahead = [],
  HKEY = 'soniphorm-space-undo';
try {
  const h = JSON.parse(localStorage.getItem(HKEY) || '{}');
  hist.push(...(h.back || []));
  ahead.push(...(h.ahead || []));
} catch (e) {}
// they outlive a refresh
let later = 0;
const writeHist = () => {
  clearTimeout(later);
  later = 0;
  try {
    localStorage.setItem(HKEY, JSON.stringify({ back: hist.slice(-40), ahead: ahead.slice(-40) }));
  } catch (e) {}
};
const keepHist = () => {
  if (!later) later = setTimeout(writeHist, 400);
};
addEventListener('pagehide', () => later && writeHist());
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
    if (s.auto === undefined) {
      // saved before the mic could aim itself: only take over if it was never turned
      app.scene.auto = Math.abs(((app.scene.maz - atSource(app.scene) + 540) % 360) - 180) <= 3;
      autoAim(app.scene);
      if (s.parts.every((p) => p.type === 'wall')) app.scene.tail = 0;
    }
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
  const now = JSON.stringify(app.scene);
  if (hist[hist.length - 1] !== now) hist.push(now);
  ahead.length = 0;
  $('redo').disabled = true;
  keepHist();
  if (hist.length > 60) hist.shift();
  $('undo').disabled = false;
};
const part = () => app.scene.parts.find((p) => p.id === app.selected);
export { startAtSource, norm, atSource, autoAim, rig, micAz, fresh, pat, hist, ahead, keepHist, save, mark, part };
