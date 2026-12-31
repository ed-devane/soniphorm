// Live sound: a queue of calculations sent to workers, then cross-fades between their responses.
import { app } from './app.js';
import { $, K, RAD, clamp } from './spaces.js';
import { pat, rig, save, autoAim } from './state.js';
import { geo, here } from './view.js';
import { rlen, along, nowBox, makeProfile, drawProfile } from './route.js';
import { synthSound } from './sounds.js';
import { drawResp } from './graph.js';
import { walkPath, bringIn } from './path.js';
import { srcAt, micAt3 } from './height.js';
import { pathTo, farGain, farTone, active } from './distance.js';
import { rReady } from './render.js';
import { hanging, fitted, reach, atRest, Motion, stopsOf, shares, table, lag } from './hang.js';

let ac = null,
  G = null,
  playing = null,
  sounds = {},
  fileBuf = null,
  testKind = 'clap';
const POOL = [],
  owner = new Map(); // which worker holds which trace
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
    w.wk.postMessage({ id: 1, kind: j.kind, sol: j.sol, parts: j.parts, src: j.src, lis: j.lis, o: j.o, x: j.x, L: j.L, R: j.R });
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
    if (j && j.kind === 'synth' && !data.err) owner.set(j.sol, w.i);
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
  lastSt = null;
const lisOf = (s, p, G = geo) => micAt3(s, G, p);
let deb = 0,
  waiting = false;
// is every place on the route worked out, for the space as it is now?
const settled = () => !waiting && seq.kind === 'walk' && seq.n > 0 && seq.ir.size === seq.n;
function changed() {
  bringIn(app.scene);
  autoAim(app.scene);
  save();
  if (app.mode === 'walk') {
    makeProfile();
    drawProfile();
    app.distance = Math.min(app.distance, rlen());
    nowBox();
  }
  clearTimeout(deb);
  waiting = true;
  deb = setTimeout(start, 130);
}
function start() {
  waiting = false;
  kill('live');
  const v = seq.v + 1;
  if (!app.scene.parts.length) {
    seq = { v, kind: app.mode, ir: new Map(), n: 0 };
    apply();
    lastSt = null;
    drawResp();
    return;
  }
  if (app.mode === 'walk') startWalk(v);
  else if (app.mode === 'build') hanging(app.scene) ? startHang(v) : startBuild(v);
}
let solKey = '',
  solId = 0;
function startBuild(v) {
  const s = copy(app.scene),
    key = JSON.stringify([s.parts, srcAt(s, geo, s.src), lisOf(s, s.src)]);
  if (key !== solKey) {
    solKey = key;
    solId = app.solN++;
  }
  const sol = solId, // the worker keeps this trace, so turning the mic or changing a pattern does not redo it
    n = pat(s) || s.carry ? 360 / STEP : 1,
    next = { v, kind: 'build', ir: new Map(), n, wet: 0 };
  const job = (i, first) => ({
    tag: 'live',
    w: 0,
    kind: 'synth',
    sol,
    parts: s.parts,
    src: srcAt(s, geo, s.src),
    lis: lisOf(s, s.src),
    o: { sr: SR(), pat: pat(s), rig: rig(s, i * STEP * RAD), az: i * STEP * RAD, budget: 9e5, maxT: 6 },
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
// a hanging source: the space worked out at several heights
const zsOf = (s, G0, most) => stopsOf(reach(fitted(s, G0)), most);
// what changes with the height of the source, as rows of numbers: metres to the mic, level, tone, then gain, 2 kHz, 8 kHz and delay for each mic
function hangTable(s, G0) {
  const on = active(s);
  let most = 0;
  const T = table(reach(fitted(s, G0)), (z) => {
    const q = { ...s, up: z },
      d = directTo(q, s.src, s.rot * RAD, G0),
      far = on ? pathTo(q, s.src, G0) : 0;
    most = Math.max(most, d.on);
    return [d.m, on ? farGain(s, far) : 1, on ? farTone(s, far) : 20000, ...d.ch.flatMap((c) => [c.g, c.sh, c.top, c.t])];
  });
  const m = T.rows.map((r) => r[0]);
  return { ...T, on: most, span: [Math.min(...m), Math.max(...m)] };
}
let hangKey = '',
  hangIds = [];
function startHang(v) {
  const s = copy(app.scene),
    zs = zsOf(s, geo, small ? 5 : 9),
    lis = lisOf(s, s.src),
    key = JSON.stringify([s.parts, s.src, lis, zs]),
    next = { v, kind: 'hang', ir: new Map(), n: zs.length, zs, wet: 0, tab: hangTable(s, geo) },
    HEAD = 0.14;
  next.on = next.tab.on;
  if (key !== hangKey) {
    hangKey = key;
    hangIds = zs.map(() => app.solN++);
  }
  const rest = atRest(s, geo).up,
    mid = zs.reduce((a, z, i) => (Math.abs(z - rest) < Math.abs(zs[a] - rest) ? i : a), 0);
  next.mid = mid;
  $('view').dataset.ready = '0';
  zs.map((_, i) => i)
    .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))
    .forEach((i) =>
      queue.push({
        tag: 'live',
        kind: 'synth',
        sol: hangIds[i],
        w: owner.get(hangIds[i]),
        parts: s.parts,
        src: srcAt({ ...s, up: zs[i] }, geo, s.src),
        lis,
        o: { sr: SR(), pat: pat(s), rig: rig(s, s.rot * RAD), az: s.rot * RAD, budget: 5e5, maxT: 4 },
        cb: (d) => {
          if (d.err) return;
          d.wet = d.st.wet;
          next.wet = Math.max(next.wet, d.wet);
          next.ir.set(i, d);
          if (i === mid) {
            const both = d.L.map((q, k) => Math.abs(q) + Math.abs(d.R[k])),
              most = both.reduce((q, w) => Math.max(q, w), 0);
            next.cut = both.findIndex((q) => q >= most * 0.02) + Math.round(HEAD * d.sr);
            lastSt = d.st;
            drawResp();
          }
          if (!next.ir.has(mid)) return; // the tail comes from this one
          seq = next;
          apply();
          $('view').dataset.ready = next.ir.size + '/' + next.n;
        },
      }),
    );
  pump();
}
// the movement itself, laid down a fifth of a second ahead of what is heard
const FINE = 0.005;
let motion = null,
  laid = 0, // up to when
  trail = [], // [time, height], for the picture
  tick4 = 0;
const swinging = () => !!playing && seq.kind === 'hang';
function layDown() {
  if (!swinging() || !motion) return;
  const t = ac.currentTime,
    h = fitted(app.scene, geo),
    T = seq.tab,
    ch = G.dry.ch,
    dg = micGain(app.scene, seq.wet, seq.on) * directGain(app.scene),
    all = [G.dop.delayTime, G.far.gain, G.tone.frequency, ...ch.flatMap((n) => [n.g.gain, n.sh.gain, n.top.gain, n.dl.delayTime])];
  if (!G.hung || laid < t) {
    // starting, or the page was held up
    laid = t + 0.02;
    all.forEach((p) => {
      const v = p.value;
      p.cancelScheduledValues(0);
      p.setValueAtTime(v, t);
    });
    G.hung = true;
  }
  while (laid < t + 0.2) {
    const z = motion.step(h, FINE);
    laid += FINE;
    const r = T.at(z);
    G.dop.delayTime.linearRampToValueAtTime(clamp(lag(h, r[0], T.span), 0, 4.9), laid);
    ch.forEach((n, c) => n.dl.delayTime.linearRampToValueAtTime(r[6 + c * 4], laid));
    if (++tick4 % 4) continue;
    trail.push([laid, z]);
    G.far.gain.linearRampToValueAtTime(r[1], laid);
    G.tone.frequency.linearRampToValueAtTime(r[2], laid);
    ch.forEach((n, c) => {
      n.g.gain.linearRampToValueAtTime(r[3 + c * 4] * dg, laid);
      n.sh.gain.linearRampToValueAtTime(r[4 + c * 4], laid);
      n.top.gain.linearRampToValueAtTime(r[5 + c * 4], laid);
    });
    const g = shares(seq.zs, z, (i) => seq.ir.has(i));
    g.forEach((v, i) => {
      const n = live.get(seq.v + ':' + i);
      if (n && n.gate) n.gate.gain.linearRampToValueAtTime(v, laid);
    });
  }
}
setInterval(layDown, 40);
// height of the speaker as it is heard now, or null when it hangs still
function hangNow() {
  if (!swinging() || !trail.length) return null;
  const t = ac.currentTime - (ac.outputLatency || 0);
  while (trail.length > 2 && trail[1][0] <= t) trail.shift();
  const [a, b = a] = trail;
  return b[0] > a[0] ? a[1] + (b[1] - a[1]) * clamp((t - a[0]) / (b[0] - a[0]), 0, 1) : a[1];
}
// lets it fall from the top; plays the sound if it was not
function dropIt() {
  if (!playing) return playSound();
  if (motion) motion.haul();
}
const stops = (s, max) => {
  const T = rlen(walkPath(s)),
    n = clamp(Math.ceil(T), 1, max);
  return { T, n, at: (i) => along((T * i) / n, s) };
};
let walkKey = '',
  walkIds = [];
function startWalk(v) {
  const s = copy(app.scene),
    W = stops(s, small ? 24 : 48),
    next = { v, kind: 'walk', ir: new Map(), n: W.n + 1, T: W.T, wet: 0, on: 0 };
  for (let i = 0; i <= W.n; i++) {
    const q = W.at(i);
    next.on = Math.max(next.on, directTo(s, q.p, q.a, geo).on);
  }
  const key = JSON.stringify([s.parts, s.carry || s.lis, s.up, s.micUp, W.n, walkPath(s)]);
  if (key !== walkKey) {
    walkKey = key;
    walkIds = Array.from({ length: W.n + 1 }, () => app.solN++);
    owner.clear();
  }
  seq = next;
  $('go').disabled = false;
  const i0 = Math.round((app.distance / W.T) * W.n) || 0,
    ord = [...Array(W.n + 1).keys()].sort((a, b) => (a % 4 > 0) - (b % 4 > 0) || Math.abs(a - i0) - Math.abs(b - i0)); // every fourth place first, so the whole route can be heard early
  const say = () => {
    $('view').dataset.ready = next.ir.size + '/' + next.n;
  };
  say();
  ord.forEach((i) => {
    const q = W.at(i);
    queue.push({
      tag: 'live',
      kind: 'synth',
      sol: walkIds[i],
      w: owner.get(walkIds[i]), // the worker that already traced this place, if any
      parts: s.parts,
      src: srcAt(s, geo, q.p),
      lis: lisOf(s, q.p),
      o: {
        sr: SR(),
        pat: pat(s),
        rig: rig(s, q.a),
        az: q.a,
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
// Direct sound to each mic: distance, what is in the way, which way the source faces and which way the mic does.
// m: metres. ch: left and right, each { g: gain, sh and top: 2 kHz and 8 kHz against the band below in dB, t: delay in seconds }
function directTo(s, p, az, G0) {
  const same = { g: 1, on: 1, m: 0, ch: [0, 1].map(() => ({ g: 1, sh: 0, top: 0, t: 0 })) };
  if (s.carry) return same;
  const A = srcAt(s, G0, p),
    B = micAt3(s, G0, p),
    v = B.map((q, i) => q - A[i]),
    m = Math.hypot(...v);
  if (m < 0.3) return same;
  const u = v.map((q) => q / m),
    h = K.hit(G0, ...A, ...u),
    open = !(h && h.t < m - 0.01),
    pt = pat(s),
    c = Math.cos(az),
    d = Math.sin(az),
    send = [1, 2, 4].map((b) => K.sendGain(pt, u, c, d, b)),
    ch = K.capsules(rig(s, az)).map((k) => {
      const x = p[0] - s.lis[0] - k.ox,
        y = p[1] - s.lis[1] - k.oy,
        r = Math.max(0.05, Math.hypot(x, y, v[2])),
        l = [1, 2, 4].map((b, i) => send[i] * K.hear(k, x / r, y / r, b, -v[2] / r)),
        // one band against another, in dB, with what the air takes on the way
        step = (i, j, A, B) => clamp(20 * Math.log10(Math.max(1e-4, Math.abs(l[j])) / Math.max(1e-4, Math.abs(l[i]))) - (K.AIR[B] - K.AIR[A]) * r, -36, 9);
      return {
        g: open ? l[0] / Math.max(1, r) : 0,
        sh: step(0, 1, 1, 2),
        top: step(1, 2, 2, 4),
        t: k.ears ? Math.max(0, m / 343 + K.late(k, x / r, y / r)) : r / 343,
      };
    });
  return { g: Math.abs(ch[0].g + ch[1].g) / 2, on: open ? 1 / Math.max(1, m) : 0, m, ch };
}
// the direct sound as audio nodes, one line for each mic
function directPair(cx) {
  const N = { in: cx.createGain(), out: cx.createChannelMerger(2) };
  N.ch = [0, 1].map((c) => {
    const n = { dl: cx.createDelay(2), sh: cx.createBiquadFilter(), top: cx.createBiquadFilter(), g: cx.createGain() };
    n.sh.type = n.top.type = 'highshelf';
    [n.sh, n.top].forEach((q) => [q.frequency, q.gain].forEach((v) => (v.automationRate = 'k-rate'))); // much lighter, and as smooth to the ear
    n.sh.frequency.value = 1000;
    n.top.frequency.value = 4000;
    n.g.gain.value = 0;
    N.in.connect(n.dl).connect(n.sh).connect(n.top).connect(n.g).connect(N.out, 0, c);
    return n;
  });
  // set(d, gain, fn): hands every control and its value to fn
  N.set = (d, gain, fn) =>
    N.ch.forEach((n, c) => {
      fn(n.g.gain, d.ch[c].g * gain);
      fn(n.sh.gain, d.ch[c].sh);
      fn(n.top.gain, d.ch[c].top);
      fn(n.dl.delayTime, d.ch[c].t);
    });
  return N;
}
const micGain = (s, wet, on) => Math.min(40, 1 / Math.sqrt(on * on + wet + 1e-9)); // like setting the preamp: far mics are turned up. It must not follow the level sliders, or it would undo them
const dbGain = (v) => (v <= -40 ? 0 : Math.pow(10, v / 20)),
  spaceGain = (s) => dbGain(s.level),
  directGain = (s) => dbGain(s.direct);
// how far the source is from the mic: worked out again only when something has moved
let farKey = '',
  farGeo = null,
  far = 0;
function farNow(p) {
  const k = [p, app.scene.lis, app.scene.carry].join();
  if (k !== farKey || farGeo !== geo) {
    far = pathTo(app.scene, p, geo);
    farKey = k;
    farGeo = geo;
  }
  return far;
}
function levels() {
  if (!ac) return;
  const t = ac.currentTime,
    H = here(),
    d = directTo(app.scene, H.p, H.a, geo),
    g = micGain(app.scene, seq.wet || 0, Math.max(d.on, seq.on || 0));
  if (seq.kind === 'hang' && playing) {
    // the rest is laid down with the movement
    const wg = g * spaceGain(app.scene),
      pk = Math.max(0, ...[...seq.ir.values()].map((q) => q.pk));
    G.wet.gain.setTargetAtTime(wg, t, 0.04);
    G.fbd.gain.setTargetAtTime(1, t, 0.04);
    G.fb.gain.setTargetAtTime(loopGain(app.scene, wg * pk + g * directGain(app.scene) * Math.max(...seq.tab.rows.map((r) => Math.abs(r[3])))), t, 0.08);
    return;
  }
  if (G.hung) {
    // back to a source that stays where it is
    G.hung = false;
    [G.dop.delayTime, G.far.gain, G.tone.frequency, ...G.dry.ch.flatMap((n) => [n.g.gain, n.sh.gain, n.top.gain, n.dl.delayTime])].forEach((p) => {
      const v = p.value;
      p.cancelScheduledValues(0);
      p.setValueAtTime(v, t);
    });
    G.dop.delayTime.setTargetAtTime(0, t, 0.1);
  }
  const on = active(app.scene),
    way = on ? farNow(H.p) : 0;
  G.far.gain.setTargetAtTime(on ? farGain(app.scene, way) : 1, t, 0.04);
  G.tone.frequency.setTargetAtTime(on ? farTone(app.scene, way) : 20000, t, 0.04);
  G.wet.gain.setTargetAtTime(g * spaceGain(app.scene), t, 0.04);
  G.dry.set(d, g * directGain(app.scene), (p, v) => p.setTargetAtTime(v, t, 0.04));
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
  N.fb.gain.value = 0; // closed until someone asks for feedback: a new gain starts at 1, which howls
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
  if (seq.kind === 'hang') return [['tail', 1], ...[...seq.ir.keys()].map((i) => [i, 1])]; // all of them; the gates in front share out the sound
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
// Long echoes take much work to play, and late ones are nearly the same from any height. So each height of a hanging source
// plays only its first echoes, and all of them share one tail
function shareOut(x, cut, sr, tail) {
  const f = Math.round(0.06 * sr),
    y = tail ? x.slice() : x.slice(0, cut + f);
  for (let i = 0; i < y.length; i++) {
    const a = (clamp((i - cut) / f, 0, 1) * Math.PI) / 2;
    y[i] *= tail ? Math.sin(a) : Math.cos(a);
  }
  return y;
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
      const d = seq.ir.get(i === 'tail' ? seq.mid : i),
        hang = seq.kind === 'hang',
        [L, R] = hang ? [d.L, d.R].map((x) => shareOut(x, seq.cut, d.sr, i === 'tail')) : [d.L, d.R],
        buf = ac.createBuffer(2, L.length, d.sr);
      buf.copyToChannel(L, 0);
      buf.copyToChannel(R, 1);
      n = { c: new ConvolverNode(ac, { disableNormalization: true, buffer: buf }), g: ac.createGain() };
      n.g.gain.value = 0;
      n.in = n.c;
      if (hang && i !== 'tail') {
        // what is sent from a height goes on ringing as from there, so the sound is faded going in, not coming out
        n.in = n.gate = ac.createGain();
        n.gate.gain.value = 0;
        n.gate.connect(n.c);
      }
      G.bus.connect(n.in);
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
          G.bus.disconnect(n.in);
        } catch (e) {}
        n.c.disconnect();
        n.g.disconnect();
      }, 500);
    }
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
  if (A) A.ea.forEach((e) => m.set(e.key, { ch: e.ch, w: B && a !== b ? 1 - f : 1 }));
  if (B && b !== a)
    B.ea.forEach((e) => {
      const p = m.get(e.key);
      if (p) m.set(e.key, { ch: p.ch.map((u, c) => u.map((v, i) => v + (e.ch[c][i] - v) * f)), w: 1 });
      else m.set(e.key, { ch: e.ch, w: A ? f : 1 });
    });
  return m;
}
// left and right: delay, gain, treble
const glideTo = (e) =>
  e.ch.map(([t, lo, hi]) => [t, lo * e.w, clamp(20 * Math.log10(Math.max(1e-4, Math.abs(hi) / Math.max(1e-9, Math.abs(lo)))), -36, 6)]);
let aimT = 0;
let aimed = 0;
function aim() {
  if (hanging(app.scene) && app.mode === 'build') {
    // each height has to be worked out again for the new direction
    if (performance.now() - aimed < 400 && app.spin) return;
    aimed = performance.now();
    return changed();
  }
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
    dop: ac.createDelay(5),
    tone: ac.createBiquadFilter(),
    far: ac.createGain(),
    bus: ac.createGain(),
    dry: directPair(ac),
    wet: ac.createGain(),
    out: ac.createGain(),
    lim: ac.createDynamicsCompressor(),
    an: ac.createAnalyser(),
  };
  G.tone.type = 'lowpass';
  G.tone.Q.value = -3;
  G.tone.frequency.value = 20000;
  G.tone.frequency.automationRate = 'k-rate';
  G.dop.connect(G.tone).connect(G.far).connect(G.bus);
  G.bus.connect(G.dry.in);
  G.dry.out.connect(G.out);
  G.wet.connect(G.out);
  G.out.gain.value = 0; // playSound opens it, so Walk can never hear the live side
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
  G.dry.out.connect(G.fbd).connect(N.in);
  N.sat.connect(G.bus);
}
function mute() {
  // cut what is still ringing; playSound opens it again
  if (G) G.out.gain.setTargetAtTime(0, ac.currentTime, 0.03);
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
        G.bus.disconnect(n.in);
      } catch (e) {}
    }
    live.clear();
  }, 6000);
}
function playSound() {
  ensure();
  ac.resume();
  G.out.gain.setTargetAtTime(1, ac.currentTime, 0.01);
  if (playing) {
    try {
      playing.stop();
    } catch (e) {}
  }
  playing = ac.createBufferSource();
  playing.buffer = buffer();
  playing.loop = true;
  playing.connect(G.dop);
  playing.start();
  motion = new Motion(fitted(app.scene, geo));
  trail = [];
  laid = 0;
  $('listen').textContent = 'Stop';
  apply();
}
$('listen').onclick = () => {
  if (playing) stopSound();
  else playSound();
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
    } else if (app.mode === 'build') playSound();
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
  lastSt,
  lisOf,
  changed,
  stops,
  directTo,
  directPair,
  micGain,
  spaceGain,
  directGain,
  levels,
  loopGain,
  loop,
  apply,
  zsOf,
  hangTable,
  hangNow,
  swinging,
  dropIt,
  blend,
  glideTo,
  aim,
  ensure,
  settled,
  mute,
  buffer,
  testSound,
  stopSound,
  playSound,
};
