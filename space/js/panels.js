// The parts list and the settings panel.
import { app } from './app.js';
import { $, BIG, K, RAD, clamp, snap, NAMES, mk, inside, PRE, card, PAT } from './spaces.js';
import { norm, fresh, pat, save, mark, part } from './state.js';
import { V, geo, plane, cam, proj, rebuild, redraw, here, handles, setCarry, fit } from './view.js';
import { slopes, floorIn, standers, endZ, setEnd, raise, angle, srcAt, micAt3 } from './height.js';
import { round, faceName, isOn, joinTo, seat } from './join.js';
import { slider, bind, m1, mps, deg, pc, dB } from './controls.js';
import { partAt, nowBox } from './route.js';
import { doorSpot } from './path.js';
import { changed, levels, aim, dropIt } from './audio.js';
import { hanging, fitted, ceiling, suited, atRest } from './hang.js';
import { setMode } from './modes.js';
import { dial, dialText, dialAz } from './dial.js';

// a clear place for a part that is not joined to anything, as near as possible to X, Y: by itself the middle of the view
function alone(n, X = V.tx, Y = V.ty) {
  const c = Math.cos(n.rot * RAD),
    s = Math.sin(n.rot * RAD);
  const room = (x, y) => {
    for (let i = -6; i <= 6; i++)
      for (let k = -4; k <= 4; k++) {
        const u = (i / 6) * (n.l / 2 + 1),
          v = (k / 4) * (n.w / 2 + 1);
        if (K.inside(plane, x + u * c - v * s, y + u * s + v * c, 1) >= 0) return false;
      }
    return true;
  };
  for (let r = 0; r < 300; r += 2)
    for (let i = 0; i < (r ? 16 : 1); i++) {
      const x = snap(X + r * Math.cos((i * Math.PI) / 8)),
        y = snap(Y + r * Math.sin((i * Math.PI) / 8));
      if (room(x, y)) return [x, y];
    }
  return [snap(X), snap(Y)];
}
// a copy of p, not joined to anything, selected. In a clear spot next to p, or with here right where p is, to be dragged away
function copyPart(p, here) {
  const n = { ...JSON.parse(JSON.stringify(p)), id: app.uid++ };
  delete n.join;
  if (!here) [n.x, n.y] = alone(n, p.x, p.y);
  app.scene.parts.push(n);
  app.selected = n.id;
  app.face = app.hover = null;
  rebuild();
  // all of it in sight?
  const R = Math.hypot(n.l, n.type === 'wall' ? 0 : n.w) / 2,
    seen = [0, 1, 2, 3].every((i) =>
      [n.z || 0, (n.z || 0) + n.h].every((z) => {
        const [x, y] = proj(cam(), n.x + R * Math.cos((i * Math.PI) / 2 + n.rot * RAD), n.y + R * Math.sin((i * Math.PI) / 2 + n.rot * RAD), z);
        return x > 0 && y > 0 && x < V.W && y < V.H;
      }),
    );
  if (!here && !seen) fit();
  panel();
  changed();
  redraw();
}
// says what the next part will do
function nextPart() {
  const p = part(),
    f = app.mode === 'build' && p && app.face && app.face.id === p.id ? app.face : null;
  $('joinTo').innerHTML = f
    ? `The next part joins the <b>${faceName(p, f)}</b>. Or tap a wall of another part, and this one moves there. <button id="unface">Clear</button>`
    : 'The next part stands on its own. To join it to another, tap a part, then tap one of its walls.';
  if (f)
    $('unface').onclick = (e) => {
      e.stopPropagation();
      app.face = null;
      nextPart();
      redraw();
    };
}
const starts = (eg) =>
  `<div class="cards" style="padding:6px">${Object.keys(PRE)
    .filter((k) => !!PRE[k].eg === eg)
    .map((k) => card(k, PRE[k].n))
    .join('')}</div>`;
$('pal').innerHTML = `<div id="mine"></div><h2>START FROM</h2>${starts(false)}<h2>ADD A PART</h2><p class="hint" id="joinTo"></p><div class="parts">${Object.keys(NAMES)
  .map((t) => `<button class="p" data-add="${t}">${NAMES[t]}</button>`)
  .join(
    '',
  )}</div><p class="hint" style="padding:12px 6px">Parts that overlap open into each other. Ctrl-click a part to copy it, or Ctrl-drag to pull a copy out.</p><h2>EXAMPLES</h2>${starts(true)}`;
$('pal').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  mark();
  if (b.dataset.pre) {
    app.scene = { ...fresh(b.dataset.pre) };
    app.distance = 0;
    setMode('build');
    app.selected = PRE[b.dataset.pre].eg ? null : app.scene.parts[0].id; // a simple shape is ready to be reshaped
    rebuild();
    fit();
  } else {
    if (app.mode === 'walk') app.selected = (partAt() || {}).id || null;
    const from = app.selected;
    setMode('build');
    app.selected = from;
    const t = b.dataset.add,
      p = part(),
      n = mk(t);
    if (p && t !== 'wall' && app.face && app.face.id === p.id) {
      joinTo(app.scene.parts, p, app.face, n);
      n.mat = p.mat;
      n.rough = p.rough;
    } else if (app.scene.parts.length) {
      [n.x, n.y] = alone(n);
    } else {
      // the first part of an empty design: put the source, the mic and the route in it
      Object.assign(app.scene, inside(n));
    }
    if (t === 'wall') {
      n.rot = 0;
    }
    app.scene.parts.push(n);
    app.selected = n.id;
    app.face = null;
    rebuild();
    fit();
  }
  panel();
  changed();
  redraw();
};
$('clear').onclick = () => {
  if (!app.scene.parts.length) return;
  mark();
  app.scene = { ...fresh('box'), parts: [] };
  app.selected = null;
  app.distance = 0;
  setMode('build');
  rebuild();
  fit();
  panel();
  levels();
  changed();
  redraw();
};
function remove() {
  mark();
  app.scene.parts = app.scene.parts.filter((p) => p.id !== app.selected);
  app.selected = null;
  rebuild();
  panel();
  changed();
  redraw();
}
function surface(p) {
  const M = K.MATS[p.mat];
  return `<h3>Surface</h3><div class="mats" role="group" aria-label="Surface">${Object.keys(K.MATS)
    .map(
      (k) =>
        `<button data-mat="${k}" aria-pressed="${k === p.mat}"><span style="background:${PAT[k]}"></span>${K.MATS[k].n}</button>`,
    )
    .join(
      '',
    )}</div><div><div style="font-size:14px;padding-bottom:4px">Damping by pitch</div><div class="damp">${M.a.map((a, i) => `<span><div><i style="height:${Math.max(4, Math.sqrt(a) * 100)}%"></i></div>${K.BANDS[i]}</span>`).join('')}</div></div>${slider('rough', 'Roughness', 0, 100, 1, Math.round(p.rough * 100), pc)}<button id="all">Use this surface everywhere</button>`;
}
function polar(pt = pat(app.scene)) {
  // polar plot, front at the top, rings every 10 dB
  const r = (g) => Math.max(0, 1 + (20 * Math.log10(g)) / 30) * 62,
    line = (b) => {
      let d = '';
      for (let i = 0; i <= 72; i++) {
        const an = i * 5 * RAD,
          q = r(K.sendGain(pt, [Math.cos(an), 0, 0], 1, 0, b));
        d += (i ? 'L' : 'M') + (80 + q * Math.sin(an)).toFixed(1) + ' ' + (72 - q * Math.cos(an)).toFixed(1);
      }
      return d + 'Z';
    };
  const name = K.SOURCES[app.scene.source].n.toLowerCase(),
    curves = [
      [0, '#a0a4ac', '125 Hz'],
      [2, '#111', '2 kHz'],
      [3, '#d97706', '4 kHz'],
    ];
  return `<svg viewBox="0 0 270 144" role="img" aria-label="Polar plot: ${name} source" style="width:100%;display:block" fill="none"><g stroke="#cfcfcf"><circle cx="80" cy="72" r="62"/><circle cx="80" cy="72" r="41.3"/><circle cx="80" cy="72" r="20.7"/><path d="M80 10V134M18 72H142"/></g>${curves.map(([b, col]) => `<path d="${line(b)}" stroke="${col}" stroke-width="2"/>`).join('')}${curves.map(([, col, t], i) => `<path d="M160 ${46 + i * 26}h18" stroke="${col}" stroke-width="3"/><text x="186" y="${50 + i * 26}" fill="#111" font-size="13">${t}</text>`).join('')}<text x="160" y="128" fill="#555" font-size="12">Rings: 10 dB</text></svg>`;
}
const distT = (v) => (v ? v + '%' : 'True to life');
const tailT = (v) => (v ? dB(v) : 'True to life');
const gapT = (v) => (v / 100).toFixed(1) + ' m';
function micBox() {
  const s = app.scene,
    p = here().p,
    A = srcAt(app.mode === 'build' ? atRest(s, geo) : s, geo, p),
    d = Math.hypot(...micAt3(s, geo, p).map((v, i) => v - A[i]));
  return `<section><h2>Mic</h2><div class="two"><button id="still" aria-pressed="${!app.scene.carry}">On its own</button><button id="carry" aria-pressed="${app.scene.carry}">With the source</button></div><p class="hint">${app.scene.carry ? 'The mic moves with the source, as when you carry the amp. Drag it away to place it on its own.' : `${d.toFixed(1)} m from the source. Drag the green mic anywhere. Drop it on the source to join them.`}</p>${s.carry ? '' : heightBox('micUp', s.lis)}<h3>Stereo setup</h3><div class="two" role="group" aria-label="Stereo setup">${Object.keys(K.PAIRS)
    .map((k) => `<button data-pair="${k}" aria-pressed="${k === s.pair}">${K.PAIRS[k].n}</button>`)
    .join('')}</div><p class="hint">${K.PAIRS[s.pair].eg}</p><div id="dial" class="dial" role="slider" tabindex="0" aria-label="Mic direction" aria-valuemin="0" aria-valuemax="359" aria-valuenow="${s.maz}">${dial()}</div><p class="hint" id="dialT" style="text-align:center">${dialText()}</p>${s.carry ? '<button id="dialTo">Point the same way as the source</button>' : `<div class="two"><button id="dialAuto" aria-pressed="${s.auto}">Across the walk</button><button id="dialTo">At the source</button></div>`}${s.pair === 'xy' || s.pair === 'ab' ? slider('pang', 'Angle between them', 0, 180, 5, s.ang, deg) : ''}${s.pair === 'ab' ? slider('gap', 'Distance apart', 20, 300, 10, Math.round(s.gap * 100), gapT) : ''}${
    s.pair === 'ears'
      ? slider('high', 'Height cues', 0, 200, 10, s.high, pc) + '<p class="hint">Sound from above is brighter at the very top, sound from below is duller. Best on headphones, with sounds that have some treble.</p>'
      : `<h3>Pickup pattern</h3><div class="two" role="group" aria-label="Pickup pattern">${Object.keys(K.MICS)
          .map((k) => `<button data-mic="${k}" aria-pressed="${k === s.mic}">${K.MICS[k].n}</button>`)
          .join('')}</div><p class="hint">${s.mic === 'omni' && s.pair === 'xy' ? 'Two of these at one point hear the same, so this is mono.' : K.MICS[s.mic].eg}</p>`
  }${app.scene.carry ? '' : slider('dist', 'Distance effect', 0, 100, 5, app.scene.dist, distT) + '<p class="hint">How much quieter and duller the source gets as it moves away from the mic.</p>'}</section>`;
}
const levelT = (v) => (v ? (v > 0 ? '+' : '') + m1(v) : 'Ground');
const climbT = (p) => (v) => (v ? `${m1(Math.abs(v))} ${v > 0 ? 'up' : 'down'}, ${angle(p)}°` : 'Level');
// a slider for how high the source (up) or the mic (micUp) is held, as far as the ceiling there
function heightBox(k, at) {
  const v = K.span(geo, at[0], at[1], at[2]),
    top = v ? Math.max(0.5, Math.floor((v[1] - v[0] - 0.1) * 10) / 10) : 20;
  return slider(k, 'Height above the floor', 0.2, top, 0.1, Math.min(app.scene[k], top), m1);
}
const fbT = (v) => (v <= -21 ? 'Off' : (v > 0 ? '+' : '') + v + ' dB');
function fbBox() {
  return `<section><h2>Feedback</h2>${slider('fb', 'Loop gain', -21, 12, 1, app.scene.fb, fbT)}<p class="hint">Sends the mic back out through the source. Around 0 dB the space starts to sing at its own pitches. Turn your volume down first.</p></section>`;
}
// the source on a cord, or going up and down by itself
const MOVES = { off: 'Stays put', bungee: 'Bungee', lfo: 'LFO' },
  SHAPES = { sine: 'Smooth', triangle: 'Even', drop: 'Haul and drop' },
  BEATS = [0.5, 1, 2, 4, 8];
const everyT = (v) => (v >= 1 ? v.toFixed(v % 1 ? 2 : 0) + ' a second' : 'every ' + (1 / v).toFixed(1) + ' s'),
  lastT = (v) => v + ' s',
  bpmT = (v) => v + ' bpm',
  dopT = (v) => (v === 100 ? 'True to life' : v ? v / 100 + ' times' : 'Off');
// the speed slider is even to the ear: each step is a few per cent
const toRate = (x) => +(0.05 * 2 ** (x / 10)).toFixed(3),
  fromRate = (r) => Math.round(10 * Math.log2(r / 0.05));
function moveBox() {
  const s = app.scene,
    on = hanging(s),
    h = on ? fitted(s, geo) : { k: 'off' },
    c = ceiling(s, geo),
    pick = (o, now, d) => Object.keys(o).map((k) => `<button data-${d}="${k}" aria-pressed="${k === now}">${o[k]}</button>`).join('');
  let q = `<section><h2>Movement</h2><div class="row" role="group" aria-label="Movement of the source">${pick(MOVES, h.k, 'hang')}</div>`;
  if (!on) return q + `<p class="hint">Hang the source up and let it bounce, or move it up and down like an LFO.</p></section>`;
  if (h.k === 'bungee')
    q += `<button id="hdrop" class="dark">Drop it</button>${slider('htop', 'Hangs from', 0.5, c, 0.1, h.top, m1)}${slider('hcord', 'Cord length', 0, c, 0.1, h.cord, m1)}${slider('hsag', 'Stretch', 0.1, 8, 0.1, h.sag, m1)}${slider('hlast', 'Bounces for', 2, 90, 1, h.last, lastT)}<label class="chk"><input type="checkbox" id="hrep" ${h.rep ? 'checked' : ''}>Haul it up and drop it again</label><p class="hint">Stretch is how far the speaker pulls the cord when it hangs still. More stretch is a slower, deeper bounce.</p>`;
  else
    q += `${slider('hlow', 'Lowest', 0.2, c, 0.1, h.low, m1)}${slider('hhigh', 'Highest', 0.2, c, 0.1, h.high, m1)}<h3>Shape</h3><div class="row" role="group" aria-label="Shape">${pick(SHAPES, h.shape, 'shape')}</div><label class="chk"><input type="checkbox" id="hsync" ${h.sync ? 'checked' : ''}>Keep to a tempo</label>${
      h.sync
        ? slider('hbpm', 'Tempo', 40, 220, 1, h.bpm, bpmT) + `<h3>Beats for once down and up</h3><div class="row" role="group" aria-label="Beats">${BEATS.map((b) => `<button data-beats="${b}" aria-pressed="${b === h.beats}">${b === 0.5 ? '1/2' : b}</button>`).join('')}</div>`
        : slider('hrate', 'Speed', 0, 70, 1, fromRate(h.rate), (x) => everyT(toRate(x)))
    }`;
  return q + `${slider('hdop', 'Doppler', 0, 1000, 50, h.dop, dopT)}<p class="hint">How much the pitch bends as the source comes nearer and moves away.</p></section>`;
}
function bindMove() {
  const s = app.scene;
  document.querySelectorAll('[data-hang]').forEach(
    (b) =>
      (b.onclick = () => {
        const k = b.dataset.hang;
        mark();
        if (k !== 'off' && s.carry) setCarry(false); // the mic has to stay behind to hear it move
        s.hang = s.hang && s.hang.top ? { ...s.hang, k } : k === 'off' ? { k } : suited(s, geo, k);
        changed();
        panel();
        redraw();
      }),
  );
  if (!hanging(s)) return;
  const set = (id, key, fmt, space, f = (v) => v) =>
    bind(id, fmt, (v) => {
      mark('hang' + key);
      s.hang = { ...s.hang, [key]: f(v) };
      space ? changed() : save();
      redraw();
    });
  set('htop', 'top', m1, true);
  set('hcord', 'cord', m1, true);
  set('hsag', 'sag', m1, true);
  set('hlast', 'last', lastT);
  set('hlow', 'low', m1, true);
  set('hhigh', 'high', m1, true);
  set('hbpm', 'bpm', bpmT);
  set('hrate', 'rate', (x) => everyT(toRate(x)), false, toRate);
  set('hdop', 'dop', dopT);
  const put = (o) => {
    mark();
    s.hang = { ...s.hang, ...o };
    save();
    panel();
  };
  document.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => put({ shape: b.dataset.shape })));
  document.querySelectorAll('[data-beats]').forEach((b) => (b.onclick = () => put({ beats: +b.dataset.beats })));
  if ($('hsync')) $('hsync').onchange = () => put({ sync: $('hsync').checked });
  if ($('hrep')) $('hrep').onchange = () => put({ rep: $('hrep').checked });
  if ($('hdrop')) $('hdrop').onclick = dropIt;
}
function sourceBox() {
  const aims = app.scene.source !== 'omni' || app.scene.carry; // is there a direction to set?
  return `<section><h2>Sound source</h2>${app.mode === 'build' && hanging(app.scene) ? '' : heightBox('up', here().p)}<h3>Projection</h3><div class="two" role="group" aria-label="Projection">${Object.keys(K.SOURCES)
    .map((k) => `<button data-src="${k}" aria-pressed="${k === app.scene.source}">${K.SOURCES[k].n}</button>`)
    .join(
      '',
    )}</div><p class="hint">${K.SOURCES[app.scene.source].eg}</p><div id="polar">${polar()}</div>${app.scene.source === 'omni' ? '' : slider('amt', 'Focus', 0, 100, 5, app.scene.amt, pc)}${!aims ? '' : app.mode === 'build' ? slider('rot', 'Points towards', 0, 359, 1, app.scene.rot, deg) + `<button id="spin" aria-pressed="${app.spin}">Spin the source</button>` : `<label class="kv" style="align-items:center">Source points<select id="face"><option value="0">Ahead</option><option value="180">Behind</option><option value="90">Left</option><option value="-90">Right</option></select></label>`}${slider('level', 'Level of the space', -40, 24, 1, app.scene.level, dB)}${slider('dry', 'Direct sound', -40, 24, 1, app.scene.direct, dB)}${slider('tail', 'Echo tail', -30, 0, 1, app.scene.tail, tailT)}<p class="hint">Turns down late echoes when the source is near, for a clearer left and right. From about 12 m the reverb always takes over.</p></section>`;
}
// doorways of the selected part; app.door is the one being changed
const WALLS = { near: 'Start', far: 'Far end', left: 'Left', right: 'Right' };
const place = (v) => (v ? Math.abs(v) + '% ' + (v < 0 ? 'back' : 'on') : 'Middle');
function doorBox(p) {
  const D = p.doors || [];
  app.door = clamp(app.door || 0, 0, Math.max(0, D.length - 1));
  const d = D[app.door],
    rd = p.type === 'round' || p.type === 'dome',
    S = rd ? null : K.sides(p);
  let h = `<section><h2>Doorways</h2>`;
  if (D.length > 1)
    h += `<div class="row" role="group" aria-label="Doorway to change">${D.map((_, i) => `<button data-door="${i}" aria-pressed="${i === app.door}">${i + 1}</button>`).join('')}</div>`;
  if (d) {
    h += rd
      ? slider('da', 'Place round the wall', 0, 359, 1, d.a, deg)
      : `<div class="two" role="group" aria-label="Wall">${Object.keys(WALLS)
          .filter((k) => S[k].half >= 0.45)
          .map((k) => `<button data-side="${k}" aria-pressed="${k === d.s}">${WALLS[k]}</button>`)
          .join('')}</div>${slider('du', 'Place along the wall', -100, 100, 5, Math.round(d.u * 100), place)}`;
    h += `${slider('dw', 'Doorway width', 0.6, 20, 0.1, d.w, m1)}${slider('dh', 'Doorway height', 1.6, 20, 0.1, d.h, m1)}<div class="two"><button id="dmic">Put the mic in it</button><button id="ddel">Remove</button></div><p class="hint">Drag the blue dot to slide it along the walls. A doorway leads outside, or into a part on the other side of the wall.</p>`;
  }
  return h + `<button id="dadd">Add a doorway</button></section>`;
}
function bindDoors(p) {
  if (!$('dadd')) return;
  const d = (p.doors || [])[app.door],
    show = () => {
      rebuild();
      changed();
      redraw();
    },
    set = (k, f) => (v) => {
      mark('door' + app.door + k);
      d[k] = f ? f(v) : v;
      show();
    };
  $('dadd').onclick = () => {
    mark();
    const D = (p.doors = p.doors || []),
      S = K.sides(p),
      walls = ['far', 'near', 'left', 'right'].filter((k) => S[k].half >= 0.45);
    // the first wall without one, that does not already open into another part
    const s =
      walls.find((k) => !D.some((q) => q.s === k) && !p.open[k] && handles(p).some((q) => q.k === k)) ||
      walls.find((k) => !D.some((q) => q.s === k)) ||
      walls[0];
    let a = 0;
    while (D.some((q) => q.a === a) && a < 330) a += 30;
    D.push({ s, u: 0, a, w: 1, h: 2.1 });
    app.door = D.length - 1;
    show();
    panel();
  };
  document.querySelectorAll('[data-door]').forEach(
    (e) =>
      (e.onclick = () => {
        app.door = +e.dataset.door;
        panel();
      }),
  );
  if (!d) return;
  document.querySelectorAll('[data-side]').forEach(
    (e) =>
      (e.onclick = () => {
        mark();
        d.s = e.dataset.side;
        show();
        panel();
      }),
  );
  bind('da', deg, set('a'));
  bind('du', place, set('u', (v) => v / 100));
  bind('dw', m1, set('w'));
  bind('dh', m1, set('h'));
  $('ddel').onclick = () => {
    mark();
    p.doors.splice(app.door, 1);
    show();
    panel();
  };
  $('dmic').onclick = () => {
    const at = doorSpot(p, app.door);
    if (!at) return;
    mark();
    if (app.scene.carry) setCarry(false);
    app.scene.lis = at;
    changed();
    panel();
    redraw();
  };
}
// a part that is joined to another one
function joinBox(p) {
  const q = p.join && app.scene.parts.find((r) => r.id === p.join.id);
  if (!q) return '';
  const j = p.join;
  return `<section><h2>Joined</h2><p class="hint">To the ${faceName(q, { k: round(q) ? 'dia' : j.s })}. It follows when that moves or changes. Drag it to slide it along that wall.</p>${
    round(q) ? slider('ja', 'Place round the wall', 0, 359, 1, Math.round(j.a), deg) : slider('ju', 'Place along the wall', -100, 100, 5, Math.round(j.u * 100), place)
  }<div class="two"><button id="jout">Straight out</button><button id="joff">Let go</button></div></section>`;
}
function bindJoin(p) {
  if (!$('joff')) return;
  const go = (f) => {
    f(p.join);
    seat(app.scene.parts, p);
    rebuild();
    changed();
    redraw();
  };
  bind('ja', deg, (v) => {
    mark(p.id + 'join');
    go((j) => (j.a = v));
  });
  bind('ju', place, (v) => {
    mark(p.id + 'join');
    go((j) => (j.u = v / 100));
  });
  $('jout').onclick = () => {
    mark();
    go((j) => (j.da = 0));
    panel();
  };
  $('joff').onclick = () => {
    mark();
    delete p.join;
    changed();
    panel();
    redraw();
  };
}
function panel() {
  nextPart();
  if (!app.spin) app.scene.rot = Math.round(app.scene.rot) % 360;
  const p = app.mode === 'walk' ? partAt() : part();
  let h = '';
  if (app.mode === 'walk')
    h += `<div class="now"><div id="nw" style="font-weight:600;font-size:14px"></div><div class="two"><div><b id="n1"></b><small>nearest wall</small></div><div><b id="n2"></b><small>farthest wall</small></div></div></div><section><h2>Route</h2>${slider('speed', 'Walking speed', 0.5, 10, 0.1, app.scene.speed, mps)}<p class="hint">Each dot on the route is one second.</p><div class="row"><button id="addp" aria-pressed="${app.adding}">Tap to add points</button><button id="rem" ${app.scene.route.length < 3 ? 'disabled' : ''}>Remove last</button><button id="ends">Walk end to end</button></div><p class="hint">The route stays inside the walls by itself. Drag the line to add a bend, drag a point to move it, and double-tap a point to remove it.</p></section>`;
  if (app.mode === 'build' && p) {
    h += `<section><div class="kv" style="align-items:center"><h2>${NAMES[p.type]}</h2><span class="row"><button id="dup">Copy</button><button id="del">Delete</button></span></div>`;
    const rd = p.type === 'round' || p.type === 'dome';
    h += slider('l', rd ? 'Diameter' : 'Length', 1, BIG.l, 0.5, p.l, m1);
    if (!rd && p.type !== 'wall') h += slider('w', p.type === 'wedge' ? 'Wide end' : 'Width', 0.8, BIG.w, 0.1, p.w, m1);
    if (p.type === 'wedge') h += slider('w2', 'Narrow end', 0, 20, 0.1, p.w2, m1);
    h += slider('h', 'Height', 1.6, BIG.h, 0.1, p.h, m1);
    if (p.type === 'round') h += slider('cap', 'Domed ceiling', 0, 12, 0.1, p.cap, m1);
    if (p.type === 'room' || p.type === 'corridor')
      h += slider('r', 'Round edges', 0, +(Math.min(p.l, p.w) / 2).toFixed(1), 0.1, p.r, m1);
    if (p.type !== 'dome' && p.type !== 'round') h += slider('ang', 'Rotate', 0, 359, 1, ((p.rot % 360) + 360) % 360, deg);
    h += slider('lev', 'Level of the floor', -30, 30, 0.25, p.z || 0, levelT);
    if (slopes(p)) {
      const most = Math.min(60, p.l);
      h += slider('climb', 'Climb to the far end', -most, most, 0.25, p.rise || 0, climbT(p));
    }
    if (p.type !== 'wall' && p.type !== 'dome')
      h += `<div><h3>Open to the air</h3><div class="row" style="gap:0 14px">${(p.type === 'round' ? (p.cap > 0.05 ? [] : [['top', 'Ceiling']]) : [['near', 'Start'], ['far', 'Far end'], ...(p.type === 'tunnel' ? [] : [['top', 'Ceiling']])]).map(([k, n]) => `<label class="chk"><input type="checkbox" data-open="${k}" ${p.open[k] ? 'checked' : ''}>${n}</label>`).join('')}</div></div>`;
    h += `</section>${joinBox(p)}${p.type === 'wall' ? '' : doorBox(p)}<section>${surface(p)}</section>`;
  } else if (app.mode === 'walk' && p) h += `<section><h2>${NAMES[p.type]}</h2>${surface(p)}</section>`;
  else if (app.mode === 'build') h += `<p class="hint">Tap a part of the drawing to change its size, edges and surface.</p>`;
  $('set').innerHTML =
    app.mode === 'build' && p
      ? h + micBox() + moveBox() + fbBox() + sourceBox()
      : app.mode === 'build'
        ? micBox() + moveBox() + fbBox() + sourceBox() + `<section>${h}</section>`
        : h + micBox() + sourceBox();
  $('tip').textContent =
    app.mode === 'build' && p && app.face && app.face.id === p.id && app.scene.parts.length > 1
      ? 'Now tap a wall of another part, and this part moves there and joins it'
      : app.mode === 'walk'
      ? app.adding
        ? 'Tap the floor to carry the route on to there'
        : 'Drag to orbit. Drag the blue line or its points to change the route'
      : p
        ? slopes(p)
          ? 'Pull an arrow to stretch or climb, or the dot to swing the end. Hold Shift for up and down. The square underneath pulls the floor down'
          : 'Pull a square to stretch: the one underneath pulls the floor down, or with Shift moves the whole part. Tap a wall to join another part there'
        : app.scene.parts.length
          ? 'Drag the source and the mic to place them. Drag elsewhere to orbit, right round to underneath'
          : 'Empty. Pick a shape or add a part to begin';
  if (p) {
    bindDoors(p);
    bindJoin(p);
    const set =
      (k, f = (v) => v) =>
      (v) => {
        mark(p.id + k);
        const was = p[k],
          h = k === 'l' && p.type !== 'round' && p.type !== 'dome' ? handles(p).map((q) => q.k) : [];
        p[k] = f(v);
        if (h.includes('far') !== h.includes('near')) {
          const e = ((p.l - was) / 2) * (h.includes('far') ? 1 : -1);
          p.x += Math.cos(p.rot * RAD) * e;
          p.y += Math.sin(p.rot * RAD) * e;
        } // a joined end stays put
        if ((p.type === 'round' || p.type === 'dome') && k === 'l') p.w = p.l;
        p.r = Math.min(p.r, p.l / 2, p.w / 2);
        rebuild();
        changed();
        redraw();
      };
    [
      ['l', m1],
      ['w', m1],
      ['w2', m1],
      ['h', m1],
      ['cap', m1],
      ['r', m1],
    ].forEach(([k, f]) => bind(k, f, set(k)));
    bind('ang', deg, set('rot'));
    bind('lev', levelT, (v) => {
      mark(p.id + 'lev');
      raise(app.scene.parts, p, v - (p.z || 0), (q) => isOn(app.scene.parts, q, p), standers(app.scene));
      rebuild();
      changed();
      redraw();
    });
    bind('climb', climbT(p), (v) => {
      // a joined end stays where it is
      mark(p.id + 'climb');
      const free = handles(p).map((q) => q.k),
        e = free.includes('near') && !free.includes('far') ? -1 : 1;
      setEnd(p, e, endZ(p, -e) + e * v);
      $('climb-t').textContent = climbT(p)(p.rise);
      rebuild();
      changed();
      redraw();
    });
    bind(
      'rough',
      pc,
      set('rough', (v) => v / 100),
    );
    document.querySelectorAll('[data-open]').forEach(
      (e) =>
        (e.onchange = () => {
          mark();
          p.open[e.dataset.open] = e.checked;
          rebuild();
          changed();
          redraw();
        }),
    );
    document.querySelectorAll('[data-mat]').forEach(
      (e) =>
        (e.onclick = () => {
          mark();
          p.mat = e.dataset.mat;
          p.rough = K.MATS[p.mat].s;
          rebuild();
          panel();
          changed();
        }),
    );
    $('all').onclick = () => {
      mark();
      app.scene.parts.forEach((q) => {
        q.mat = p.mat;
        q.rough = p.rough;
      });
      rebuild();
      changed();
    };
    if ($('dup')) {
      $('dup').onclick = () => {
        mark();
        copyPart(p);
      };
      $('del').onclick = remove;
    }
  }
  for (const k of ['up', 'micUp'])
    bind(k, m1, (v) => {
      mark(k);
      app.scene[k] = v;
      changed();
      redraw();
    });
  bind('rot', deg, (v) => {
    mark('rot');
    app.scene.rot = v;
    aim();
    redraw();
  });
  bind('amt', pc, (v) => {
    mark('amt');
    app.scene.amt = v;
    $('polar').innerHTML = polar();
    changed();
    redraw();
  });
  document.querySelectorAll('[data-src]').forEach(
    (e) =>
      (e.onclick = () => {
        mark();
        app.scene.source = e.dataset.src;
        if (e.dataset.src === 'omni') app.spin = false;
        panel();
        changed();
        redraw();
      }),
  );
  document.querySelectorAll('[data-mic]').forEach(
    (e) =>
      (e.onclick = () => {
        mark();
        app.scene.mic = e.dataset.mic;
        panel();
        changed();
        redraw();
      }),
  );
  bind('tail', tailT, (v) => {
    mark('tail');
    app.scene.tail = v;
    changed();
  });
  bind('dist', distT, (v) => {
    mark('dist');
    app.scene.dist = v;
    levels();
    save();
  });
  if ($('ends'))
    $('ends').onclick = () => {
      // from one end to the other of the part the walk is in, as far to the side as the source already is
      const s = app.scene,
        q = partAt() || s.parts[0];
      if (!q) return;
      const c = Math.cos(q.rot * RAD),
        n = Math.sin(q.rot * RAD),
        lim = Math.max(0, Math.min(q.w, q.type === 'wedge' ? q.w2 : q.w) / 2 - 0.4),
        y = q.type === 'wall' ? -4 : clamp(-(s.src[0] - q.x) * n + (s.src[1] - q.y) * c, -lim, lim),
        e = Math.max(0.5, q.l / 2 - 1),
        at = (x) => {
          const p = [q.x + x * c - y * n, q.y + x * n + y * c];
          return [...p, floorIn(q, ...p)];
        };
      mark();
      s.route = [at(-e), at(e)];
      s.src = [...s.route[0]];
      app.distance = 0;
      panel();
      changed();
      redraw();
    };
  bind('speed', mps, (v) => {
    mark('speed');
    app.scene.speed = v;
    save();
    nowBox();
    redraw();
  });
  document.querySelectorAll('[data-pair]').forEach(
    (e) =>
      (e.onclick = () => {
        const s = app.scene;
        mark();
        s.pair = e.dataset.pair;
        s.ang = K.PAIRS[s.pair].ang;
        if ((s.pair === 'xy' || s.pair === 'ortf') && s.mic === 'omni') s.mic = 'cardioid'; // two omnis at one point hear the same
        panel();
        changed();
        redraw();
      }),
  );
  bind('pang', deg, (v) => {
    mark('pang');
    app.scene.ang = v;
    changed();
    redraw();
  });
  bind('high', pc, (v) => {
    mark('high');
    app.scene.high = v;
    changed();
  });
  bind('gap', gapT, (v) => {
    mark('gap');
    app.scene.gap = v / 100;
    changed();
    redraw();
  });
  if ($('dial')) {
    const D = $('dial'),
      turn = (v) => {
        app.scene.auto = false;
        if ($('dialAuto')) $('dialAuto').setAttribute('aria-pressed', false);
        app.scene.maz = v;
        changed();
        redraw();
      },
      by = (d) => {
        mark('maz');
        turn((app.scene.maz + d + 360) % 360);
      },
      to = (e) => {
        const r = D.firstElementChild.getBoundingClientRect();
        turn(dialAz(((e.clientX - r.left) / r.width) * 240, ((e.clientY - r.top) / r.height) * 208));
      };
    D.onpointerdown = (e) => {
      mark();
      D.setPointerCapture(e.pointerId);
      to(e);
    };
    D.onpointermove = (e) => {
      if (D.hasPointerCapture(e.pointerId)) to(e);
    };
    D.onkeydown = (e) => {
      const d = { ArrowLeft: 5, ArrowUp: 5, ArrowRight: -5, ArrowDown: -5 }[e.key];
      if (!d) return;
      e.preventDefault();
      by(d);
    };
    D.addEventListener(
      'wheel',
      (e) => {
        if (document.activeElement !== D) return; // only once it has been clicked, so scrolling the panel cannot turn the mic
        e.preventDefault();
        by(e.deltaY > 0 ? -5 : 5);
      },
      { passive: false },
    );
    if ($('dialAuto'))
      $('dialAuto').onclick = () => {
        mark();
        app.scene.auto = true;
        changed();
        panel();
        redraw();
      };
    $('dialTo').onclick = () => {
      const s = app.scene,
        p = here().p;
      mark();
      turn(s.carry ? 0 : norm(Math.atan2(p[1] - s.lis[1], p[0] - s.lis[0]) / RAD));
    };
  }
  bindMove();
  bind('fb', fbT, (v) => {
    mark('fb');
    app.scene.fb = v;
    levels();
    save();
  });
  bind('level', dB, (v) => {
    mark('level');
    app.scene.level = v;
    levels();
    save();
  });
  bind('dry', dB, (v) => {
    mark('direct');
    app.scene.direct = v;
    levels();
    save();
  });
  if ($('spin'))
    $('spin').onclick = () => {
      app.spin = !app.spin;
      if (!app.spin) {
        app.scene.rot = Math.round(app.scene.rot) % 360;
        syncRot();
        aim();
        redraw();
      }
      $('spin').setAttribute('aria-pressed', app.spin);
    };
  if ($('face')) {
    $('face').value = app.scene.face;
    $('face').onchange = () => {
      mark();
      app.scene.face = +$('face').value;
      changed();
      redraw();
    };
  }
  $('carry').onclick = () => {
    mark();
    setCarry(true);
    panel();
    changed();
    redraw();
  };
  $('still').onclick = () => {
    mark();
    setCarry(false);
    panel();
    changed();
    redraw();
  };
  if ($('addp')) {
    $('addp').onclick = () => {
      app.adding = !app.adding;
      panel();
    };
    $('rem').onclick = () => {
      mark();
      app.scene.route.pop();
      panel();
      changed();
      redraw();
    };
  }
  if (app.mode === 'walk') nowBox();
}
function syncRot() {
  if ($('rot')) {
    $('rot').value = app.scene.rot;
    $('rot-t').textContent = app.scene.rot + '°';
    $('rot-f').style.width = (app.scene.rot / 359) * 100 + '%';
  }
}
function syncMic() {
  // the disc follows the view and, on a walk, the source
  if (!$('dial')) return;
  const d = dial(),
    t = dialText();
  if (d !== dialWas) $('dial').innerHTML = dialWas = d;
  if ($('dialT').textContent !== t) $('dialT').textContent = t;
  $('dial').setAttribute('aria-valuenow', app.scene.maz);
}
let dialWas = '';
export { copyPart, remove, panel, syncRot, syncMic };
