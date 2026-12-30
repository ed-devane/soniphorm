// Live sound: a queue of calculations sent to workers, then cross-fades between their responses.
import { app } from './app.js';
import { $, K, RAD, Z, clamp } from './spaces.js';
import { pat, mpat, micAz, save } from './state.js';
import { geo, here } from './view.js';
import { rlen, along, nowBox, makeProfile, drawProfile } from './route.js';
import { synthSound } from './sounds.js';
import { drawResp } from './graph.js';
import { rReady } from './render.js';

let ac = null,
  G = null,
  playing = null,
  sounds = {},
  fileBuf = null,
  testKind = 'clap';
const POOL = [];
const cores = navigator.hardwareConcurrency || 2; // usually twice the real number
const nW = clamp(cores >> 1, 1, 6);
const most = () => (playing ? clamp(cores >> 2, 1, 2) : nW); // while sound plays, leave room for it or it breaks up
const small = matchMedia('(max-width: 900px), (pointer: coarse)').matches; // phones get fewer places along the route
const CORE = document.querySelector('script[src*="core.js"]').src; // same version number as the page
let queue = [];
app.solN = 1;
let errMsg = '';
function pump() {
  let busy = POOL.filter((w) => w.job).length;
  for (const w of POOL) {
    if (busy >= most()) return;
    if (w.job) continue;
    let i = queue.findIndex((j) => j.w === undefined || j.w === w.i);
    if (i < 0) continue;
    const j = queue.splice(i, 1)[0];
    w.job = j;
    busy++;
    w.wk.postMessage({ id: 1, kind: j.kind, sol: j.sol, parts: j.parts, src: j.src, lis: j.lis, o: j.o });
  }
}
for (let i = 0; i < nW; i++) {
  const w = { i, wk: new Worker(CORE), job: null };
  w.wk.onmessage = ({ data }) => {
    const j = w.job;
    w.job = null;
    if (data.err) {
      errMsg = data.err;
      console.error(data.err);
    }
    if (j && !j.dead) j.cb(data);
    pump();
  };
  w.wk.onerror = (e) => {
    errMsg = e.message || 'the page could not start its calculator';
    w.job = null;
    lastSt = null;
    drawResp();
  };
  POOL.push(w);
}
const kill = (tag) => {
  queue = queue.filter((j) => j.tag !== tag);
  POOL.forEach((w) => {
    if (w.job && w.job.tag === tag) w.job.dead = true;
  });
};
const SR = () => 48000,
  copy = (o) => JSON.parse(JSON.stringify(o));
const STEP = 22.5;
let seq = { v: 0, kind: 'build', ir: new Map(), n: 0 },
  live = new Map(),
  voices = new Map(),
  lastSt = null;
const lisOf = (s, p) => (s.carry ? [p[0], p[1], Z] : [s.lis[0], s.lis[1], Z]);
const headB = (s) => (s.carry ? 90 * RAD : Math.atan2(s.src[1] - s.lis[1], s.src[0] - s.lis[0]));
let deb = 0;
function changed() {
  save();
  if (app.mode === 'walk') {
    makeProfile();
    drawProfile();
    app.distance = Math.min(app.distance, rlen());
    nowBox();
  }
  clearTimeout(deb);
  deb = setTimeout(start, 130);
}
function start() {
  kill('live');
  const v = seq.v + 1;
  if (!app.scene.parts.length) {
    seq = { v, kind: app.mode, ir: new Map(), n: 0 };
    apply();
    lastSt = null;
    drawResp();
    return;
  }
  app.mode === 'walk' ? startWalk(v) : app.mode === 'build' && startBuild(v);
}
let solKey = '',
  solId = 0;
function startBuild(v) {
  const s = copy(app.scene),
    key = JSON.stringify([s.parts, s.src, lisOf(s, s.src)]);
  if (key !== solKey) {
    solKey = key;
    solId = app.solN++;
  }
  const sol = solId, // the worker keeps this trace, so turning the mic or changing a pattern does not redo it
    n = pat(s) || (s.carry && mpat(s)) ? 360 / STEP : 1,
    next = { v, kind: 'build', ir: new Map(), n, wet: 0 };
  const job = (i, first) => ({
    tag: 'live',
    w: 0,
    kind: 'synth',
    sol,
    parts: s.parts,
    src: [...s.src, Z],
    lis: lisOf(s, s.src),
    o: { sr: SR(), pat: pat(s), mic: mpat(s), maz: micAz(s, i * STEP * RAD), az: i * STEP * RAD, head: headB(s), budget: 9e5, maxT: 6 },
    cb: (d) => {
      if (d.err) return;
      d.wet = d.st.wet;
      next.direct = d.direct;
      next.ir.set(i, d);
      if (first) {
        seq = next;
        seq.wet = d.wet;
      }
      if (Math.abs(((i * STEP - app.scene.rot + 540) % 360) - 180) <= STEP / 2 || n === 1) {
        lastSt = d.st;
        drawResp();
      }
      apply();
      $('view').dataset.ready = seq.ir.size + '/' + n;
    },
  });
  const i0 = n === 1 ? 0 : Math.round(s.rot / STEP) % n,
    ord = (n === 1 ? [0] : [0, 8, 4, 12, 2, 14, 6, 10, 1, 15, 3, 13, 5, 11, 7, 9]).map((k) => (i0 + k) % n); // coarse turn first, then fill in
  $('view').dataset.ready = '0';
  ord.forEach((i, k) => queue.push(job(i, k === 0)));
  pump();
}
const stops = (s, max) => {
  const T = rlen(s.route),
    n = clamp(Math.ceil(T), 1, max);
  return { T, n, at: (i) => along((T * i) / n, s) };
};
function startWalk(v) {
  const s = copy(app.scene),
    W = stops(s, small ? 24 : 48),
    next = { v, kind: 'walk', ir: new Map(), n: W.n + 1, T: W.T, wet: 0, on: 0 };
  for (let i = 0; i <= W.n; i++) {
    const q = W.at(i);
    next.on = Math.max(next.on, directTo(s, q.p, q.a, geo).on);
  }
  seq = next;
  $('go').disabled = false;
  const i0 = Math.round((app.distance / W.T) * W.n) || 0,
    ord = [...Array(W.n + 1).keys()].sort((a, b) => (a % 4 > 0) - (b % 4 > 0) || Math.abs(a - i0) - Math.abs(b - i0)); // every fourth place first, so the whole route can be heard early
  const say = () => {
    $('prep').textContent =
      next.ir.size < next.n
        ? `Calculating the route: ${next.ir.size} of ${next.n} places`
        : 'Every place on the route is calculated';
    $('view').dataset.ready = next.ir.size + '/' + next.n;
  };
  say();
  ord.forEach((i) => {
    const q = W.at(i);
    queue.push({
      tag: 'live',
      kind: 'solve',
      sol: app.solN++,
      parts: s.parts,
      src: [...q.p, Z],
      lis: lisOf(s, q.p),
      o: {
        sr: SR(),
        pat: pat(s),
        mic: mpat(s),
        maz: micAz(s, q.a),
        az: q.a,
        head: s.carry ? q.h : Math.atan2(s.route[0][1] - s.lis[1], s.route[0][0] - s.lis[0]),
        budget: 4e5,
        maxT: 5,
        early: 20,
      },
      cb: (d) => {
        if (d.err) return;
        d.wet = d.st.wet;
        next.wet = Math.max(next.wet, d.wet);
        next.ir.set(i, d);
        say();
        if (seq === next) apply();
      },
    });
  });
  pump();
}
function directTo(s, p, az, G0) {
  // direct sound to the mic: distance, what is in the way, and which way the source faces
  if (s.carry) return { g: 1, sh: 0, m: 0, on: 1 };
  const v = [s.lis[0] - p[0], s.lis[1] - p[1]],
    m = Math.hypot(...v);
  if (m < 0.3) return { g: 1, sh: 0, m: 0, on: 1 };
  const u = [v[0] / m, v[1] / m, 0],
    h = K.hit(G0, p[0], p[1], Z, u[0], u[1], 0);
  if (h && h.t < m - 0.01) return { g: 0, sh: 0, m, on: 0 };
  const pt = pat(s),
    c = Math.cos(az),
    d = Math.sin(az),
    lo = K.sendGain(pt, u, c, d, 1),
    hi = K.sendGain(pt, u, c, d, 3),
    on = 1 / Math.max(1, m),
    ma = micAz(s, az),
    heard = K.sendGain(mpat(s), [-u[0], -u[1], 0], Math.cos(ma), Math.sin(ma), 1);
  return { g: lo * on * heard, sh: 20 * Math.log10(hi / lo), m, on };
}
const micGain = (s, wet, on) => Math.min(40, 1 / Math.sqrt(on * on + wet + 1e-9)); // like setting the preamp: far mics are turned up. It must not follow the level sliders, or it would undo them
const dbGain = (v) => (v <= -40 ? 0 : Math.pow(10, v / 20)),
  spaceGain = (s) => dbGain(s.level),
  directGain = (s) => dbGain(s.direct);
function levels() {
  if (!ac) return;
  const t = ac.currentTime,
    H = here(),
    d = directTo(app.scene, H.p, H.a, geo),
    g = micGain(app.scene, seq.wet || 0, Math.max(d.on, seq.on || 0));
  G.wet.gain.setTargetAtTime(g * spaceGain(app.scene), t, 0.04);
  G.dry.gain.setTargetAtTime(g * d.g * directGain(app.scene), t, 0.04);
  G.dsh.gain.setTargetAtTime(d.sh, t, 0.04);
  G.dl.delayTime.setTargetAtTime(d.m / 343, t, 0.04);
  const wg = g * spaceGain(app.scene),
    dg = app.scene.carry ? 0 : g * d.g * directGain(app.scene),
    top = Math.max(0, ...weights().map(([i]) => (seq.ir.get(i) || { pk: 0 }).pk));
  G.fbd.gain.setTargetAtTime(app.scene.carry ? 0 : 1, t, 0.04);
  G.fb.gain.setTargetAtTime(playing ? loopGain(app.scene, wg * top + dg) : 0, t, playing ? 0.08 : 0.02);
}
// The loop: mic -> short delay -> speaker range -> gain -> soft limit -> source. Gain is set against the loudest pitch of the
// space, so 0 dB is about where it starts to howl. The soft limit is the amp running out of power; it keeps the howl steady.
const loopGain = (s, most) => (s.fb <= -21 || most < 1e-6 ? 0 : Math.min(3000, Math.pow(10, s.fb / 20) / most));
function loop(cx) {
  const N = {
    in: cx.createGain(),
    dly: cx.createDelay(0.1),
    hp: cx.createBiquadFilter(),
    lp: cx.createBiquadFilter(),
    fb: cx.createGain(),
    sat: cx.createWaveShaper(),
    hiss: cx.createBufferSource(),
    hg: cx.createGain(),
  };
  N.in.channelCount = 1;
  N.in.channelCountMode = 'explicit';
  N.dly.delayTime.value = 0.003;
  N.hp.type = 'highpass';
  N.hp.frequency.value = 55;
  N.lp.type = 'lowpass';
  N.lp.frequency.value = 5500;
  const c = new Float32Array(4097);
  for (let i = 0; i < 4097; i++) {
    const v = (i / 2048 - 1) * 4;
    c[i] = 0.25 * Math.tanh(v);
  }
  N.pre = cx.createGain();
  N.pre.gain.value = 1;
  N.sat.curve = c;
  const b = cx.createBuffer(1, 96000, 48000),
    x = b.getChannelData(0);
  let r = 11;
  for (let i = 0; i < x.length; i++) {
    r = (r * 16807) % 2147483647;
    x[i] = r / 1073741823.5 - 1;
  }
  N.hiss.buffer = b;
  N.hiss.loop = true;
  N.hg.gain.value = 0.0003;
  N.hiss.connect(N.hg).connect(N.in);
  N.hiss.start();
  N.in.connect(N.dly).connect(N.hp).connect(N.lp).connect(N.fb).connect(N.sat);
  return N;
}
function weights() {
  // which responses should sound now
  if (!seq.ir.size) return [];
  const N = seq.n;
  if (seq.kind === 'build') {
    if (N === 1) return [[0, 1]];
    const x = (app.scene.rot / STEP) % N;
    let a = Math.floor(x),
      b = a + 1,
      k = 0;
    while (!seq.ir.has((a + N) % N) && k++ < N) a--;
    k = 0;
    while (!seq.ir.has(b % N) && k++ < N) b++;
    const A = (a + N) % N,
      B = b % N;
    return A === B
      ? [[A, 1]]
      : [
          [A, 1 - (x - a) / (b - a)],
          [B, (x - a) / (b - a)],
        ];
  }
  const x = seq.T ? (app.distance / seq.T) * (N - 1) : 0;
  let a = Math.floor(x),
    f = x - a,
    b = a + 1;
  if (b >= N) {
    a = b = N - 1;
    f = 0;
  }
  const ha = seq.ir.has(a),
    hb = seq.ir.has(b);
  if (ha && hb && a !== b)
    return [
      [a, Math.cos((f * Math.PI) / 2)],
      [b, Math.sin((f * Math.PI) / 2)],
    ];
  if (ha) return [[a, 1]];
  if (hb) return [[b, 1]];
  let best = -1,
    bd = 1e9;
  for (const k of seq.ir.keys())
    if (Math.abs(k - x) < bd) {
      bd = Math.abs(k - x);
      best = k;
    }
  return [[best, 1]];
}
function apply() {
  if (!ac || !playing) return;
  const t = ac.currentTime,
    W = weights(),
    want = new Set();
  levels();
  for (const [i, g] of W) {
    const k = seq.v + ':' + i;
    want.add(k);
    let n = live.get(k);
    if (!n) {
      const d = seq.ir.get(i),
        buf = ac.createBuffer(2, d.L.length, d.sr);
      buf.copyToChannel(d.L, 0);
      buf.copyToChannel(d.R, 1);
      n = { c: new ConvolverNode(ac, { disableNormalization: true, buffer: buf }), g: ac.createGain() };
      n.g.gain.value = 0;
      G.bus.connect(n.c);
      n.c.connect(n.g);
      n.g.connect(G.wet);
      live.set(k, n);
    }
    n.g.gain.setTargetAtTime(g, t, 0.05);
  }
  for (const [k, n] of live)
    if (!want.has(k)) {
      live.delete(k);
      n.g.gain.setTargetAtTime(0, t, 0.05);
      setTimeout(() => {
        try {
          G.bus.disconnect(n.c);
        } catch (e) {}
        n.c.disconnect();
        n.g.disconnect();
      }, 500);
    }
  glide(ac, G, voices, blend(seq, app.distance), t, 0.06);
  levels();
}
function blend(q, d) {
  // single reflections: same path at both stops -> its delay glides, as it does when you walk
  const m = new Map();
  if (q.kind !== 'walk') return m;
  const x = q.T ? clamp(d / q.T, 0, 1) * (q.n - 1) : 0,
    a = Math.min(q.n - 1, Math.floor(x)),
    b = Math.min(q.n - 1, a + 1),
    f = x - a,
    A = q.ir.get(a),
    B = q.ir.get(b);
  if (A) A.ea.forEach((e) => m.set(e.key, { ...e, w: B && a !== b ? 1 - f : 1, solo: true }));
  if (B && b !== a)
    B.ea.forEach((e) => {
      const p = m.get(e.key);
      if (p)
        m.set(e.key, {
          key: e.key,
          t: p.t + (e.t - p.t) * f,
          lo: p.lo + (e.lo - p.lo) * f,
          hi: p.hi + (e.hi - p.hi) * f,
          side: p.side + (e.side - p.side) * f,
          w: 1,
        });
      else m.set(e.key, { ...e, w: A ? f : 1 });
    });
  return m;
}
function glide(cx, N, vs, m, t, tc) {
  for (const [k, e] of m) {
    let v = vs.get(k);
    const fresh = !v;
    if (fresh) {
      v = { d: cx.createDelay(2), f: cx.createBiquadFilter(), g: cx.createGain(), p: cx.createStereoPanner() };
      v.f.type = 'highshelf';
      v.f.frequency.value = 1600;
      if (tc) for (const q of [v.f.gain, v.f.frequency, v.f.Q, v.f.detune, v.p.pan]) q.automationRate = 'k-rate'; // live: far cheaper than updating every sample
      v.g.gain.value = 0;
      v.d.delayTime.value = e.t;
      N.bus.connect(v.d);
      v.d.connect(v.f).connect(v.g).connect(v.p).connect(N.wet);
      vs.set(k, v);
    }
    const g = e.lo * e.w * 1.33,
      sh = clamp(20 * Math.log10(Math.max(1e-4, e.hi / Math.max(1e-9, e.lo))), -36, 6);
    if (tc) {
      if (!fresh) v.d.delayTime.setTargetAtTime(e.t, t, tc);
      v.g.gain.setTargetAtTime(g, t, tc);
      v.p.pan.setTargetAtTime(clamp(e.side * 0.75, -1, 1), t, tc);
      v.f.gain.setTargetAtTime(sh, t, tc);
    } else {
      if (fresh) {
        v.g.gain.setValueAtTime(0, Math.max(0, t - 0.05));
        v.d.delayTime.setValueAtTime(e.t, Math.max(0, t - 0.05));
        v.f.gain.setValueAtTime(sh, Math.max(0, t - 0.05));
      }
      v.d.delayTime.linearRampToValueAtTime(e.t, t);
      v.g.gain.linearRampToValueAtTime(g, t);
      v.p.pan.linearRampToValueAtTime(clamp(e.side * 0.75, -1, 1), t);
      v.f.gain.linearRampToValueAtTime(sh, t);
    }
  }
  for (const [k, v] of vs)
    if (!m.has(k)) {
      vs.delete(k);
      if (tc) {
        v.g.gain.setTargetAtTime(0, t, tc);
        setTimeout(() => {
          try {
            N.bus.disconnect(v.d);
          } catch (e) {}
          v.p.disconnect();
        }, 600);
      } else v.g.gain.linearRampToValueAtTime(0, t);
    }
}
let aimT = 0;
function aim() {
  save();
  apply();
  const i = Math.round(app.scene.rot / STEP) % (seq.n || 1),
    d = seq.ir.get(i);
  if (d && seq.kind === 'build') {
    lastSt = d.st;
    const n = performance.now();
    if (n - aimT > 40) {
      aimT = n;
      drawResp();
    }
  }
}
function buffer() {
  return $('sound').value === 'file' && fileBuf ? fileBuf : testSound().b;
}
function testSound() {
  // the built-in sound chosen last, even when a loaded file is selected now
  const k = testKind;
  if (!sounds[k]) {
    const x = synthSound(k, SR());
    sounds[k] = new AudioBuffer({ length: x.length, sampleRate: SR(), numberOfChannels: 1 });
    sounds[k].copyToChannel(x, 0);
  }
  return { b: sounds[k], n: $('sound').querySelector(`[value="${k}"]`).textContent };
}
function ensure() {
  if (ac) return;
  ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000, latencyHint: 'playback' });
  G = {
    bus: ac.createGain(),
    dry: ac.createGain(),
    dsh: ac.createBiquadFilter(),
    dl: ac.createDelay(2),
    wet: ac.createGain(),
    out: ac.createGain(),
    lim: ac.createDynamicsCompressor(),
    an: ac.createAnalyser(),
  };
  G.dsh.type = 'highshelf';
  G.dsh.frequency.value = 1600;
  G.bus.connect(G.dl).connect(G.dsh).connect(G.dry).connect(G.out);
  G.wet.connect(G.out);
  G.out.gain.value = 1;
  G.lim.threshold.value = -4;
  G.lim.ratio.value = 20;
  G.lim.knee.value = 2;
  G.lim.attack.value = 0.002;
  G.lim.release.value = 0.12;
  G.out.connect(G.lim).connect(ac.destination);
  G.lim.connect(G.an);
  const N = loop(ac);
  G.fb = N.fb;
  G.fbd = ac.createGain();
  G.wet.connect(N.in);
  G.dry.connect(G.fbd).connect(N.in);
  N.sat.connect(G.bus);
}
function stopSound() {
  if (!playing) return;
  try {
    playing.stop();
  } catch (e) {}
  playing = null;
  pump();
  levels();
  $('listen').textContent = 'Listen';
  setTimeout(() => {
    if (playing) return;
    for (const n of live.values()) {
      n.c.disconnect();
      n.g.disconnect();
      try {
        G.bus.disconnect(n.c);
      } catch (e) {}
    }
    live.clear();
    for (const v of voices.values()) {
      v.p.disconnect();
      try {
        G.bus.disconnect(v.d);
      } catch (e) {}
    }
    voices.clear();
  }, 6000);
}
function playSound() {
  ensure();
  ac.resume();
  if (playing) {
    try {
      playing.stop();
    } catch (e) {}
  }
  playing = ac.createBufferSource();
  playing.buffer = buffer();
  playing.loop = true;
  playing.connect(G.bus);
  playing.start();
  $('listen').textContent = 'Stop';
  apply();
}
$('listen').onclick = () => {
  if (playing) {
    stopSound();
    app.walking = false;
    $('go').textContent = 'Walk';
  } else playSound();
};
$('sound').onchange = () => {
  if ($('sound').value !== 'file') testKind = $('sound').value;
  if (playing) playSound();
};
$('load').onclick = () => $('file').click(); // always opens the picker, so a new file can replace the last one
async function loadFile(f) {
  ensure();
  const b = await ac.decodeAudioData(await f.arrayBuffer()),
    n = Math.min(b.length, b.sampleRate * 180),
    m = new AudioBuffer({ length: n, sampleRate: b.sampleRate, numberOfChannels: 1 }),
    x = m.getChannelData(0);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const y = b.getChannelData(c);
    for (let i = 0; i < n; i++) x[i] += y[i] / b.numberOfChannels;
  }
  fileBuf = m;
  const o = $('sound').lastElementChild;
  o.hidden = o.disabled = false;
  o.textContent = f.name.slice(0, 28);
  $('sound').value = 'file';
  return b.length > n;
}
$('file').onchange = async () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (!f) return;
  $('rMsg').textContent = 'Reading the file…';
  try {
    const cut = await loadFile(f);
    if (app.mode === 'render') {
      app.rSound = { b: fileBuf, n: f.name };
      $('rName').textContent =
        `${f.name}, ${fileBuf.duration.toFixed(1)} s${cut ? '. Only the first 3 minutes will be used' : ''}`;
      rReady();
    } else playSound();
  } catch (e) {
    $('rMsg').textContent = $('tip').textContent = 'This browser could not read that file. Try a WAV or MP3.';
  }
};
export {
  G,
  playing,
  queue,
  errMsg,
  pump,
  kill,
  copy,
  STEP,
  seq,
  live,
  voices,
  lastSt,
  lisOf,
  headB,
  changed,
  stops,
  directTo,
  micGain,
  spaceGain,
  directGain,
  levels,
  loopGain,
  loop,
  apply,
  blend,
  glide,
  aim,
  testSound,
  stopSound,
  playSound,
};
