// Send a sound through the space and save the result.
import { app } from './app.js';
import { $, K, RAD, clamp, PRE, card } from './spaces.js';
import { srcAt } from './height.js';
import { fresh, pat, rig } from './state.js';
import { slider, bind, mps } from './controls.js';
import { rlen, along, pt } from './route.js';
import { walkPath } from './path.js';
import { pathTo, farGain, farTone, active } from './distance.js';
import { rebuild, redraw, fit } from './view.js';
import {
  queue,
  pump,
  kill,
  copy,
  STEP,
  lisOf,
  directPair,
  stops,
  directTo,
  micGain,
  spaceGain,
  directGain,
  loopGain,
  loop,
  blend,
  glideTo,
  testSound,
  zsOf,
  hangTable,
} from './audio.js';
import { hanging, fitted, Motion, shares, lag } from './hang.js';

let rSpace = 'mine';
app.rSound = null;
let rMove = 'still';
let rTurn = 8;
let rSpeed = 1.4;
let rJob = 0;
let rWav = null;
let rUrls = [];
const rScene = () => (rSpace === 'mine' ? copy(app.scene) : fresh(rSpace));
const cards = () => {
  $('rCards').innerHTML =
    card('mine', 'Your design', rSpace === 'mine') +
    Object.keys(PRE)
      .map((k) => card(k, PRE[k].n, rSpace === k))
      .join('');
};
function pace() {
  $('rPace').innerHTML = slider('pace', 'Walking speed', 0.5, 10, 0.1, rSpeed, mps);
  bind('pace', mps, (v) => {
    rSpeed = app.preview.speed = v;
    redraw();
  });
}
// draws the chosen space in the main view
function preview() {
  app.preview = rScene();
  rSpeed = app.preview.speed;
  pace();
  app.previewWalk = rMove === 'walk';
  rebuild();
  fit();
}
$('rCards').onclick = (e) => {
  const b = e.target.closest('button');
  if (b) {
    rSpace = b.dataset.pre;
    cards();
    preview();
    rReady();
  }
};
$('rMove').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  rMove = b.dataset.m;
  [...$('rMove').children].forEach((x) => x.setAttribute('aria-pressed', x === b));
  $('rTurn').hidden = rMove !== 'spin';
  $('rPace').hidden = rMove !== 'walk';
  app.previewWalk = rMove === 'walk';
  rReady();
  redraw();
};
$('rTurn').innerHTML = slider('turn', 'One full turn takes', 2, 40, 1, rTurn, (v) => v + ' s');
bind(
  'turn',
  (v) => v + ' s',
  (v) => {
    rTurn = v;
  },
);
$('rFile').onclick = () => $('file').click();
$('rTest').onclick = () => {
  app.rSound = testSound();
  $('rName').textContent = `${app.rSound.n}, ${app.rSound.b.duration.toFixed(1)} s`;
  rReady();
};
function rReady() {
  const busy = !$('rStop').hidden,
    s = rScene(),
    ok = s.parts.length > 0,
    same = rMove === 'spin' && !pat(s) && !s.carry;
  $('rGo').disabled = !app.rSound || busy || !ok;
  if (!busy)
    $('rMsg').textContent = !ok
      ? 'Your design is empty. Add a part in Build, or choose another space.'
      : app.rSound
        ? same
          ? 'Ready, but this source sends sound all round, so spinning it changes nothing.'
          : rMove === 'still' && hanging(s)
            ? 'Ready to send. The source moves as you set it in Build.'
            : 'Ready to send.'
        : 'Choose a sound first.';
}
$('rStop').onclick = () => {
  rJob++;
  kill('render');
  rDone('Cancelled.');
};
function rDone(m) {
  $('rStop').hidden = true;
  $('rBar').hidden = true;
  rReady();
  $('rMsg').textContent = m;
}
function wav(ch, sr) {
  const n = ch[0].length,
    b = new DataView(new ArrayBuffer(44 + n * 6)),
    s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF');
  b.setUint32(4, 36 + n * 6, true);
  s(8, 'WAVEfmt ');
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 2, true);
  b.setUint32(24, sr, true);
  b.setUint32(28, sr * 6, true);
  b.setUint16(32, 6, true);
  b.setUint16(34, 24, true);
  s(36, 'data');
  b.setUint32(40, n * 6, true);
  let o = 44;
  for (let i = 0; i < n; i++)
    for (const c of ch) {
      const v = Math.round(clamp(c[i], -1, 1) * 8388607);
      b.setUint8(o, v & 255);
      b.setUint8(o + 1, (v >> 8) & 255);
      b.setUint8(o + 2, (v >> 16) & 255);
      o += 3;
    }
  return new Blob([b.buffer], { type: 'audio/wav' });
}
// the sound as it leaves for a far mic: quieter and duller, moment by moment when it walks
async function distant(s, x, sr, move, T) {
  const oc = new OfflineAudioContext(1, x.length, sr),
    b = oc.createBuffer(1, x.length, sr),
    q = oc.createBufferSource(),
    f = oc.createBiquadFilter(),
    g = oc.createGain(),
    geo = K.compile(s.parts),
    way = walkPath(s);
  b.copyToChannel(x, 0);
  q.buffer = b;
  f.type = 'lowpass';
  f.Q.value = -3;
  f.frequency.automationRate = 'k-rate';
  q.connect(f).connect(g).connect(oc.destination);
  const d0 = pathTo(s, move === 'walk' ? s.route[0] : s.src, geo);
  f.frequency.setValueAtTime(farTone(s, d0), 0);
  g.gain.setValueAtTime(farGain(s, d0), 0);
  if (move === 'walk') {
    const n = Math.min(3000, Math.ceil(T * 4));
    for (let i = 1; i <= n; i++) {
      const d = pathTo(s, pt((T * i) / n, way), geo),
        t = (T * i) / n / s.speed;
      f.frequency.linearRampToValueAtTime(farTone(s, d), t);
      g.gain.linearRampToValueAtTime(farGain(s, d), t);
    }
  }
  q.start();
  return (await oc.startRendering()).getChannelData(0);
}
// the source on its cord, or going up and down: the same movement as in Build, from the moment it is let go
async function renderHang(s, snd, dry, prog, dead) {
  const sr = 48000,
    G0 = K.compile(s.parts),
    h = fitted(s, G0),
    zs = zsOf(s, G0, 13),
    tab = hangTable(s, G0),
    N0 = Math.ceil(snd.duration * sr),
    pc = new OfflineAudioContext(1, N0, sr),
    ps = pc.createBufferSource();
  ps.buffer = snd;
  ps.connect(pc.destination);
  ps.start();
  const plain = (await pc.startRendering()).getChannelData(0),
    az = s.rot * RAD;
  let done = 0;
  const res = await Promise.all(
    zs.map(
      (z) =>
        new Promise((ok, no) => {
          queue.push({
            tag: 'render',
            kind: 'solve',
            sol: app.solN++,
            parts: s.parts,
            src: srcAt({ ...s, up: z }, G0, s.src),
            lis: lisOf(s, s.src, G0),
            o: { sr, pat: pat(s), maxT: 8, budget: 1.2e6, az, rig: rig(s, az) },
            cb: (d) => {
              if (d.err) return no(new Error(d.err));
              prog((0.75 * ++done) / zs.length);
              ok(d);
            },
          });
        }),
    ).concat((pump(), [])),
  );
  if (dead()) return null;
  // the whole movement as curves
  const step = 0.005,
    n = Math.ceil(snd.duration / step) + 2,
    curve = () => new Float32Array(n),
    C = { dop: curve(), row: Array.from({ length: 11 }, curve), gate: zs.map(curve) },
    M = new Motion(h);
  for (let i = 0; i < n; i++) {
    const z = i ? M.step(h, step) : M.z,
      r = tab.at(z);
    C.dop[i] = clamp(lag(h, r[0], tab.span), 0, 4.9);
    r.forEach((v, k) => (C.row[k][i] = v));
    shares(zs, z).forEach((v, k) => (C.gate[k][i] = v));
  }
  const mg = micGain(s, Math.max(...res.map((r) => r.st.wet)), tab.on),
    late = Math.ceil(5 * sr * (Math.max(...C.dop) > 0 ? Math.max(...C.dop) / 5 : 0)),
    len = N0 + late + Math.max(...res.map((r) => r.L.length)) + sr / 4,
    oc = new OfflineAudioContext(2, len, sr),
    play = (p, c) => p.setValueCurveAtTime(c, 0, (n - 1) * step),
    b = oc.createBuffer(1, N0, sr),
    q = oc.createBufferSource(),
    dop = oc.createDelay(5),
    tone = oc.createBiquadFilter(),
    far = oc.createGain(),
    wet = oc.createGain(),
    dp = directPair(oc);
  b.copyToChannel(plain, 0);
  q.buffer = b;
  tone.type = 'lowpass';
  tone.Q.value = -3;
  wet.gain.value = mg * spaceGain(s);
  play(dop.delayTime, C.dop);
  play(far.gain, C.row[1]);
  play(tone.frequency, C.row[2]);
  const dg = dry ? mg * directGain(s) : 0;
  dp.ch.forEach((d, c) => {
    play(d.g.gain, C.row[3 + c * 4].map((v) => v * dg));
    play(d.sh.gain, C.row[4 + c * 4]);
    play(d.top.gain, C.row[5 + c * 4]);
    play(d.dl.delayTime, C.row[6 + c * 4]);
  });
  q.connect(dop).connect(tone).connect(far);
  far.connect(dp.in);
  dp.out.connect(oc.destination);
  res.forEach((r, i) => {
    const g = oc.createGain(),
      ib = oc.createBuffer(2, r.L.length, sr);
    ib.copyToChannel(r.L, 0);
    ib.copyToChannel(r.R, 1);
    play(g.gain, C.gate[i]);
    far.connect(g).connect(new ConvolverNode(oc, { disableNormalization: true, buffer: ib })).connect(wet);
  });
  wet.connect(oc.destination);
  q.start();
  const y = await oc.startRendering();
  if (dead()) return null;
  const ch = [0, 1].map((c) => y.getChannelData(c).slice());
  let pk = 0;
  ch.forEach((v) => {
    for (const u of v) pk = Math.max(pk, Math.abs(u));
  });
  const k = pk > 1e-6 ? 0.89 / pk : 1;
  ch.forEach((v) => {
    for (let j = 0; j < v.length; j++) v[j] *= k;
  });
  prog(1);
  return { ch, sr, dry: plain, peak: pk * k, loops: 1, speed: 0 };
}
// pre: responses already worked out by Walk, one for each place. With them only the walk itself is mixed, not the rest of a longer sound
async function renderSound(s, snd, move, turn, dry, prog, dead, pre) {
  if (move === 'still' && hanging(s)) return renderHang(s, snd, dry, prog, dead);
  const sr = 48000,
    T = rlen(walkPath(s)),
    arrive = T / s.speed; // seconds to walk the route
  let dur = snd.duration,
    loops = 1;
  if (move === 'walk') loops = Math.max(1, Math.ceil(arrive / dur - 1e-6)); // a longer sound carries on where the walk ends
  dur = pre ? arrive : dur * loops;
  const N0 = Math.ceil(dur * sr),
    pc = new OfflineAudioContext(1, N0, sr),
    ps = pc.createBufferSource();
  ps.buffer = snd;
  ps.loop = loops > 1;
  ps.connect(pc.destination);
  ps.start();
  const plain = (await pc.startRendering()).getChannelData(0),
    x = active(s) ? await distant(s, plain, sr, move, T) : plain;
  let stopsN, info; // each stop: when it is centred, and what it needs
  const sol = app.solN++,
    job = (o) =>
      new Promise((ok, no) => {
        queue.push({ tag: 'render', ...o, cb: (d) => (d.err ? no(new Error(d.err)) : ok(d)) });
        pump();
      });
  if (move === 'still') stopsN = [{ t: 0, a: s.rot * RAD }];
  else if (move === 'spin') {
    const n = Math.max(1, Math.ceil((dur / turn) * 16));
    stopsN = Array.from({ length: n + 1 }, (_, i) => ({ t: (i / 16) * turn, k: (i + Math.round(s.rot / STEP)) % 16 }));
  } else {
    const W = stops(s, pre ? pre.length - 1 : 72);
    stopsN = Array.from({ length: W.n + 1 }, (_, i) => ({ t: (i / W.n) * arrive, ...W.at(i) }));
  }
  let done = 0;
  const geoR = K.compile(s.parts),
    base = { parts: s.parts },
    res = [],
    tick2 = (n, f0, f1) => {
      done++;
      prog(f0 + ((f1 - f0) * done) / n);
    };
  const O = { sr, pat: pat(s), maxT: 8 };
  if (pre) res.push(...pre);
  else if (move === 'walk')
    await Promise.all(
      stopsN.map((q, i) =>
        job({
          ...base,
          kind: 'solve',
          sol: app.solN++,
          src: srcAt(s, geoR, q.p),
          lis: lisOf(s, q.p, geoR),
          o: {
            ...O,
            budget: 9e5,
            az: q.a,
            rig: rig(s, q.a),
            early: 24,
          },
        }).then((d) => {
          res[i] = d;
          tick2(stopsN.length, 0, 0.7);
        }),
      ),
    );
  else {
    const ks = move === 'still' ? [0] : [...new Set(stopsN.map((q) => q.k))],
      got = {};
    for (const k of ks) {
      const az = move === 'still' ? s.rot * RAD : k * STEP * RAD;
      got[k] = await job({
        ...base,
        w: 0,
        kind: 'synth', // the worker traces the space once, then reuses it for every angle
        sol,
        src: srcAt(s, geoR, s.src),
        lis: lisOf(s, s.src, geoR),
        o: { ...O, budget: 4e6, maxRays: 150000, az, rig: rig(s, az) },
      });
      if (dead()) return null;
      tick2(ks.length, 0, 0.7);
    }
    stopsN.forEach((q, i) => {
      res[i] = got[move === 'still' ? 0 : q.k];
    });
  }
  if (dead()) return null;
  const wetE = Math.max(...res.map((r) => r.st.wet)),
    nearest = move === 'walk' ? Math.max(...stopsN.map((q) => directTo(s, q.p, q.a, geoR).on)) : directTo(s, s.src, 0, geoR).on,
    mg = micGain(s, wetE, nearest),
    g = mg * spaceGain(s),
    tail = Math.max(...res.map((r) => r.L.length)),
    M = N0 + tail + sr * (move === 'walk' ? 1 : 0),
    out = [new Float32Array(M), new Float32Array(M)];
  done = 0;
  if (move === 'still' && s.fb > -21) {
    // feedback: the whole loop has to run as one piece
    const r = res[0],
      D = directTo(s, s.src, s.rot * RAD, geoR),
      len = N0 + Math.min(tail, sr * 6),
      oc = new OfflineAudioContext(2, len, sr),
      sb = oc.createBuffer(1, N0, sr),
      ib = oc.createBuffer(2, r.L.length, sr);
    sb.copyToChannel(x, 0);
    ib.copyToChannel(r.L, 0);
    ib.copyToChannel(r.R, 1);
    const q = oc.createBufferSource(),
      bus = oc.createGain(),
      wet = oc.createGain(),
      dp = directPair(oc),
      dG = dry ? mg * directGain(s) : 0,
      out2 = oc.createGain(),
      F = loop(oc);
    q.buffer = sb;
    wet.gain.value = g;
    dp.set(D, dG, (p, v) => (p.value = v));
    q.connect(bus);
    bus
      .connect(new ConvolverNode(oc, { disableNormalization: true, buffer: ib }))
      .connect(wet)
      .connect(out2);
    bus.connect(dp.in);
    dp.out.connect(out2);
    out2.connect(oc.destination);
    wet.connect(F.in);
    if (!s.carry) dp.out.connect(F.in);
    F.sat.connect(bus);
    const k0 = loopGain(s, g * r.pk + (s.carry ? 0 : dG * D.g));
    F.fb.gain.setValueAtTime(k0, 0);
    F.fb.gain.setValueAtTime(k0, N0 / sr);
    F.fb.gain.linearRampToValueAtTime(0, N0 / sr + 0.3); // the loop opens when the sound ends, and the space rings out
    q.start();
    const y = await oc.startRendering();
    prog(1);
    let pk = 0;
    const ch = [0, 1].map((c) => y.getChannelData(c).slice());
    ch.forEach((v) => {
      for (const u of v) pk = Math.max(pk, Math.abs(u));
    });
    const k = pk > 1e-6 ? 0.89 / pk : 1;
    ch.forEach((v) => {
      for (let j = 0; j < v.length; j++) v[j] *= k;
    });
    return { ch, sr, dry: plain, peak: pk * k, loops, speed: 0, raw: pk, pf: r.pf, L: r.L, R: r.R };
  }
  const parts = []; // walking: the pieces are worked out side by side, then added up below
  for (let i = 0; i < stopsN.length; i++) {
    // the sound made near each stop rings through that stop's response
    const a = i ? (stopsN[i - 1].t * sr) | 0 : 0,
      m = (stopsN[i].t * sr) | 0,
      b = i < stopsN.length - 1 ? (stopsN[i + 1].t * sr) | 0 : N0,
      one = stopsN.length === 1,
      e = Math.min(N0, b);
    if (a >= N0) break;
    const seg = new Float32Array(Math.max(1, e - a));
    for (let j = 0; j < seg.length; j++) {
      const p = a + j;
      let w = 1;
      if (!one) {
        if (p < m) w = (p - a) / (m - a);
        else if (i < stopsN.length - 1) w = 1 - (p - m) / Math.max(1, b - m);
        if (move === 'walk') w = Math.sin((clamp(w, 0, 1) * Math.PI) / 2);
      }
      seg[j] = x[p] * w;
    }
    if (move === 'walk') {
      parts.push(
        job({ kind: 'conv', x: seg, L: res[i].L, R: res[i].R }).then((y) => {
          [y.L, y.R].forEach((v, c) => {
            for (let j = 0; j < v.length && a + j < M; j++) out[c][a + j] += v[j] * g;
          });
          tick2(stopsN.length, pre ? 0 : 0.7, 0.9);
        }),
      );
      continue;
    }
    const r = res[i],
      oc = new OfflineAudioContext(2, seg.length + r.L.length, sr),
      sb = oc.createBuffer(1, seg.length, sr),
      ib = oc.createBuffer(2, r.L.length, sr);
    sb.copyToChannel(seg, 0);
    ib.copyToChannel(r.L, 0);
    ib.copyToChannel(r.R, 1);
    const q = oc.createBufferSource();
    q.buffer = sb;
    q.connect(new ConvolverNode(oc, { disableNormalization: true, buffer: ib })).connect(oc.destination);
    q.start();
    const y = await oc.startRendering();
    for (let c = 0; c < 2; c++) {
      const v = y.getChannelData(c),
        O2 = out[c];
      for (let j = 0; j < v.length && a + j < M; j++) O2[a + j] += v[j] * g;
    }
    tick2(stopsN.length, 0.7, 0.95);
    if (dead()) return null;
  }
  await Promise.all(parts);
  if (dead()) return null;
  const oc = new OfflineAudioContext(2, M, sr),
    xb = oc.createBuffer(1, N0, sr);
  xb.copyToChannel(x, 0);
  const q = oc.createBufferSource();
  q.buffer = xb;
  const dp = directPair(oc);
  q.connect(dp.in);
  dp.out.connect(oc.destination);
  const D = dry ? mg * directGain(s) : 0;
  const face = (t) =>
      move === 'walk' ? along(Math.min(T, t * s.speed), s) : { p: s.src, a: s.rot * RAD + (move === 'spin' ? (t / turn) * 2 * Math.PI : 0) },
    at0 = directTo(s, face(0).p, face(0).a, geoR);
  dp.set(at0, D, (p, v) => p.setValueAtTime(v, 0));
  if (move !== 'still')
    for (let t = 0.05; t < dur; t += 0.05) {
      const w = face(t),
        e = directTo(s, w.p, w.a, geoR);
      dp.set(e, D, (p, v) => p.linearRampToValueAtTime(v, t));
    }
  if (move === 'walk') {
    const sq = { kind: 'walk', T, n: stopsN.length, ir: new Map(res.map((r, i) => [i, r])) },
      vs = new Map(),
      tracks = [];
    for (let i = 1; i * 0.05 < dur; i++)
      for (const [k, e] of blend(sq, Math.min(T, i * 0.05 * s.speed))) {
        let v = vs.get(k);
        if (!v || v[0].s + v[0].p.length / 3 !== i) {
          v = [0, 1].map((c) => ({ s: i, c, p: [] }));
          vs.set(k, v);
          tracks.push(...v);
        }
        glideTo(e).forEach((a, c) => v[c].p.push(...a));
      }
    const n = 6;
    await Promise.all(
      Array.from({ length: n }, (_, c) =>
        job({ kind: 'glide', x, o: { len: M, sr, step: 0.05 * sr, tracks: tracks.filter((_, i) => i % n === c) } }).then((y) => {
          [y.L, y.R].forEach((v, c) => {
            for (let j = 0; j < M; j++) out[c][j] += v[j] * g;
          });
        }),
      ),
    );
    if (dead()) return null;
  }
  q.start();
  const y = await oc.startRendering();
  let pk = 0;
  for (let c = 0; c < 2; c++) {
    const v = y.getChannelData(c);
    for (let j = 0; j < M; j++) {
      out[c][j] += v[j];
      pk = Math.max(pk, Math.abs(out[c][j]));
    }
  }
  const k = pk > 1e-6 ? 0.89 / pk : 1;
  out.forEach((o) => {
    for (let j = 0; j < M; j++) o[j] *= k;
  });
  prog(1);
  return { ch: out, sr, dry: plain, peak: pk * k, loops, speed: s.speed, arrive, dur };
}
$('rGo').onclick = async () => {
  const id = ++rJob;
  $('rGo').disabled = true;
  $('rStop').hidden = false;
  $('rBar').hidden = false;
  $('rBar').firstElementChild.style.width = '0';
  $('rMsg').textContent = 'Calculating the space…';
  const s = { ...rScene(), speed: rSpeed };
  try {
    const r = await renderSound(
      s,
      app.rSound.b,
      rMove,
      rTurn,
      $('rDry').checked,
      (p) => {
        if (id !== rJob) return;
        $('rBar').firstElementChild.style.width = p * 100 + '%';
        if (p > 0.7) $('rMsg').textContent = 'Playing your sound through the space…';
      },
      () => id !== rJob,
    );
    if (!r || id !== rJob) return;
    rUrls.forEach(URL.revokeObjectURL);
    rWav = wav(r.ch, r.sr);
    rUrls = [URL.createObjectURL(wav([r.dry, r.dry], r.sr)), URL.createObjectURL(rWav)];
    $('aA').src = rUrls[0];
    $('aB').src = rUrls[1];
    $('rOut').hidden = false;
    $('rH4').className = '';
    $('rSaved').textContent = '';
    $('rInfo').textContent =
      `${(r.ch[0].length / r.sr).toFixed(1)} s, stereo, 48 kHz, 24-bit WAV, ${(rWav.size / 1e6).toFixed(1)} MB` +
      (rMove === 'walk'
        ? `. Walking at ${r.speed.toFixed(1)} metres a second${r.loops > 1 ? `, with the sound repeated ${r.loops} times to cover the route` : r.dur > r.arrive + 1 ? `. The walk ends after ${r.arrive.toFixed(0)} s and the sound carries on there` : ''}.`
        : '.') +
      (s.fb > -21 && (rMove !== 'still' || hanging(s)) ? ' Feedback is only rendered when the source stays in place.' : '');
    rDone('Done.');
  } catch (e) {
    console.error(e);
    if (id === rJob) rDone('That did not work: ' + e.message);
  }
};
$('rSave').onclick = async () => {
  const name = `${(app.rSound.n || 'sound').replace(/\.[^.]+$/, '').replace(/[^\p{L}\d]+/gu, '-')}-${rSpace === 'mine' ? 'my-space' : rSpace}.wav`;
  let dl = null;
  try {
    dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
  } catch (e) {}
  try {
    if (dl) await dl.save({ filename: name, data: rWav });
    else {
      const a = document.createElement('a');
      a.href = rUrls[1];
      a.download = name;
      a.click();
    }
    $('rSaved').textContent = 'Sent to your downloads.';
  } catch (e) {
    $('rSaved').textContent = 'The download did not go through.';
  }
};
export { cards, preview, rReady, renderSound };
