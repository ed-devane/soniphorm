// Pointer, touch and keyboard on the drawing: select, move, stretch, orbit, zoom.
import { app } from './app.js';
import { $, K, RAD, Z, clamp, snap } from './spaces.js';
import { startAtSource, norm, pat, hist, mark, part } from './state.js';
import { V, geo, cam, proj, floor, rebuild, redraw, here, handleAt, pull, micAt, micTip, setCarry, fit } from './view.js';
import { remove, panel, syncRot, syncMic } from './panels.js';
import { walk, keepInside, standing } from './path.js';
import { changed, aim, levels } from './audio.js';

const ptr = new Map();
let drag = null;
const xy = (e) => {
  const r = $('c0').getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
function pick(x, y) {
  const c = cam(),
    f = floor(x, y, 0),
    v = [c.ce * c.ca, c.ce * c.sa, c.se],
    o = [f[0] + v[0] * 400, f[1] + v[1] * 400, v[2] * 400],
    n = K.gather(geo, ...o, -v[0], -v[1], -v[2]);
  let b = 1e9,
    id = null;
  for (let i = 0; i < n; i++)
    if (geo.ti[i] < b) {
      b = geo.ti[i];
      id = app.scene.parts[geo.pi[i]].id;
    }
  geo.P.forEach((P) => {
    if (!P.wall) return;
    const ey = -(o[0] - P.x) * P.s + (o[1] - P.y) * P.c,
      d = v[0] * P.s - v[1] * P.c,
      t = -ey / d;
    if (!(t > 0 && t < b)) return;
    const X = (o[0] - P.x) * P.c + (o[1] - P.y) * P.s - t * (v[0] * P.c + v[1] * P.s),
      z = o[2] - t * v[2];
    if (Math.abs(X) < P.l && z > 0 && z < P.h) {
      b = t;
      id = P.p.id;
    }
  });
  return id;
}
// which stretch of the route is under the pointer? -1 when none
function onRoute(c, x, y, r) {
  const { pts, legs } = walk(app.scene);
  let best = r,
    leg = -1;
  for (let i = 1; i < pts.length; i++) {
    const a = proj(c, pts[i - 1][0], pts[i - 1][1], Z),
      b = proj(c, pts[i][0], pts[i][1], Z),
      ux = b[0] - a[0],
      uy = b[1] - a[1],
      t = clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1),
      d = Math.hypot(a[0] + t * ux - x, a[1] + t * uy - y);
    if (d < best) {
      best = d;
      leg = legs[i - 1];
    }
  }
  return leg;
}
let tapped = { i: -1, t: 0 };
$('c0').addEventListener('pointerdown', (e) => {
  const [x, y] = xy(e);
  ptr.set(e.pointerId, [x, y]);
  try {
    $('c0').setPointerCapture(e.pointerId);
  } catch (q) {}
  if (ptr.size === 2) {
    const [a, b] = [...ptr.values()];
    drag = { k: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: V.s, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    return;
  }
  const c = cam(),
    near = (p, r = 20) => {
      const q = proj(c, p[0], p[1], Z);
      return Math.hypot(q[0] - x, q[1] - y) < r;
    },
    H = here(),
    tip = [
      app.scene.src[0] + (Math.cos(app.scene.rot * RAD) * 34) / V.s,
      app.scene.src[1] + (Math.sin(app.scene.rot * RAD) * 34) / V.s,
    ];
  let k = 'orbit',
    i = -1;
  const mp = micAt(c),
    mt = micTip(c),
    ms = proj(c, H.p[0], H.p[1], Z),
    md = Math.hypot(mt[0] - x, mt[1] - y);
  if (app.mode === 'render') k = 'orbit'; // the drawing is only for looking at here
  else if (md < 14 && md < Math.hypot(ms[0] - x, ms[1] - y) && md < Math.hypot(mp[0] - x, mp[1] - y)) k = 'maim';
  else if (Math.hypot(mp[0] - x, mp[1] - y) < 24) k = 'lis';
  else if (app.mode === 'walk' && (i = app.scene.route.findIndex((p) => near(p))) >= 0) k = 'route';
  else if (app.mode === 'walk' && (i = onRoute(c, x, y, e.pointerType === 'touch' ? 18 : 10)) >= 0) k = 'bend';
  else if (app.mode === 'build' && pat(app.scene) && near(tip, 16)) k = 'aim';
  else if (app.mode === 'build' && near(app.scene.src)) k = 'src';
  const hd = k === 'orbit' && handleAt(c, x, y, e.pointerType === 'touch' ? 22 : 13);
  if (hd) k = 'pull';
  else if (k === 'orbit' && app.mode === 'build' && app.selected && pick(x, y) === app.selected) k = 'part';
  const f = floor(x, y, k === 'part' || k === 'pull' ? 0 : Z),
    p = part();
  drag = {
    k,
    i,
    h: hd || null,
    o: hd ? { ...p } : null,
    x,
    y,
    yaw: V.yaw,
    pitch: V.pitch,
    f,
    p: p && [p.x, p.y],
    moved: false,
    pan: e.shiftKey || e.button === 2,
    t: [V.tx, V.ty],
    was: { src: [...app.scene.src], lis: [...app.scene.lis] },
  };
});
$('c0').addEventListener('pointermove', (e) => {
  if (!ptr.has(e.pointerId) || !drag) return;
  const [x, y] = xy(e);
  ptr.set(e.pointerId, [x, y]);
  if (drag.k === 'pinch') {
    if (ptr.size < 2) return;
    const [a, b] = [...ptr.values()],
      m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      p = floor(...drag.m, 0);
    V.s = clamp((drag.s * Math.hypot(a[0] - b[0], a[1] - b[1])) / drag.d, 0.8, 150);
    const q = floor(...m, 0);
    V.tx += p[0] - q[0];
    V.ty += p[1] - q[1];
    drag.m = m;
    return redraw();
  }
  if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
  if (!drag.moved) {
    drag.moved = true;
    if (drag.k !== 'orbit') mark();
    if (drag.k === 'bend') {
      // pulling the line puts a new point there
      app.scene.route.splice(drag.i + 1, 0, [0, 0]);
      drag.k = 'route';
      drag.i++;
    }
  }
  if (drag.k === 'orbit') {
    if (drag.pan) {
      const a = floor(drag.x, drag.y, 0),
        b = floor(x, y, 0);
      V.tx += a[0] - b[0];
      V.ty += a[1] - b[1];
      drag.x = x;
      drag.y = y;
    } else {
      V.yaw = drag.yaw - (x - drag.x) * 0.35;
      V.pitch = clamp(drag.pitch + (y - drag.y) * 0.3, 10, 89);
    }
    return redraw();
  }
  if (drag.k === 'pull' || drag.k === 'part') {
    // a wall may push the mic and source along; they go back if it does
    app.scene.src = [...drag.was.src];
    app.scene.lis = [...drag.was.lis];
    startAtSource(app.scene);
  }
  if (drag.k === 'pull') {
    drag.say = pull(drag, x, y);
    rebuild();
    changed();
    return redraw();
  }
  const f = floor(x, y, drag.k === 'part' ? 0 : Z),
    g = [snap(f[0]), snap(f[1])];
  if (drag.k === 'part') {
    const p = part();
    p.x = snap(drag.p[0] + f[0] - drag.f[0]);
    p.y = snap(drag.p[1] + f[1] - drag.f[1]);
    rebuild();
  } else if (drag.k === 'aim') {
    app.scene.rot = Math.round((Math.atan2(f[1] - app.scene.src[1], f[0] - app.scene.src[0]) / RAD + 360) % 360);
    syncRot();
    aim();
    return redraw();
  } else if (drag.k === 'maim') {
    const b = floor(...micAt(cam()), Z);
    app.scene.auto = false;
    app.scene.maz = norm((Math.atan2(f[1] - b[1], f[0] - b[0]) - (app.scene.carry ? here().a : 0)) / RAD);
    syncMic();
  } else if (drag.k === 'route') {
    app.scene.route[drag.i] = drag.i ? keepInside(app.scene, drag.i, g) : standing(app.scene, g);
    if (!drag.i) app.scene.src = [...app.scene.route[0]];
  }
  else {
    app.scene[drag.k] = standing(app.scene, g);
    if (drag.k === 'src') startAtSource(app.scene);
    if (drag.k === 'lis' && app.scene.carry) {
      setCarry(false);
      panel();
    }
  }
  changed();
  redraw();
});
const up = (e) => {
  ptr.delete(e.pointerId);
  if (drag && drag.k === 'route' && drag.moved) panel();
  if (drag && drag.k === 'pull') {
    drag.h = null;
    panel();
    redraw();
  }
  if (drag && drag.k === 'lis' && drag.moved && !app.scene.carry) {
    const p = here().p;
    if (Math.hypot(app.scene.lis[0] - p[0], app.scene.lis[1] - p[1]) < 0.6) {
      setCarry(true);
      changed();
      redraw();
    }
    panel();
  }
  if (app.mode !== 'render' && drag && !drag.moved && drag.k !== 'pinch' && e.type === 'pointerup') {
    const [x, y] = xy(e);
    if (app.mode === 'walk' && app.adding) {
      mark();
      const f = floor(x, y, Z);
      app.scene.route.push(keepInside(app.scene, 1, [snap(f[0]), snap(f[1])]));
      panel();
      changed();
    } else if (drag.k === 'route') {
      // two quick taps on a point take it away; the start belongs to the source
      const twice = tapped.i === drag.i && e.timeStamp - tapped.t < 450;
      tapped = { i: drag.i, t: e.timeStamp };
      if (twice && drag.i > 0 && app.scene.route.length > 2) {
        mark();
        app.scene.route.splice(drag.i, 1);
        tapped.i = -1;
        panel();
        changed();
      }
    } else if (drag.k === 'orbit' || drag.k === 'part') {
      app.selected = pick(x, y);
      panel();
    }
    redraw();
  }
  if (!ptr.size) drag = null;
  else if (drag && drag.k === 'pinch') drag = { k: 'none', moved: true };
};
$('c0').addEventListener('pointerup', up);
$('c0').addEventListener('pointercancel', up);
$('c0').addEventListener('contextmenu', (e) => e.preventDefault());
$('c0').addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const [x, y] = xy(e),
      a = floor(x, y, 0);
    V.s = clamp(V.s * Math.exp(-e.deltaY * 0.0012), 0.8, 150);
    const b = floor(x, y, 0);
    V.tx += a[0] - b[0];
    V.ty += a[1] - b[1];
    redraw();
  },
  { passive: false },
);
$('c0').addEventListener('keydown', (e) => {
  const p = part(),
    k = e.key;
  if (k.startsWith('Arrow')) {
    e.preventDefault();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k];
    if (p && app.mode === 'build') {
      mark('key');
      p.x += d[0] * 0.25;
      p.y += d[1] * 0.25;
      rebuild();
      changed();
    } else {
      V.yaw += d[0] * 5;
      V.pitch = clamp(V.pitch + d[1] * 5, 10, 89);
    }
    redraw();
  } else if (p && (k === 'Delete' || k === 'Backspace')) remove();
});
$('fit').onclick = fit;
$('plan').onclick = () => {
  if (V.pitch > 85) {
    V.pitch = 46;
    V.yaw = -62;
  } else {
    V.pitch = 89;
    V.yaw = -90;
  }
  fit();
};
$('undo').disabled = true;
$('undo').onclick = () => {
  const h = hist.pop();
  if (!h) return;
  app.scene = JSON.parse(h);
  app.lastMark = '';
  $('undo').disabled = !hist.length;
  if (!part()) app.selected = null;
  rebuild();
  panel();
  levels();
  changed();
  redraw();
};
export { drag };
