// The wireframe: turns the scene into lines, hides or blurs what is behind, draws markers and handles.
import { app } from './app.js';
import { BIG, $, K, RAD, Z, clamp, snap } from './spaces.js';
import { DEEP, slopes, footAt, heldAt, standers, srcAt, micAt3, levelled, tilted, endZ, setEnd, raise, angle } from './height.js';
import { norm, pat, rig, micAz, part } from './state.js';
import { drag } from './edit.js';
import { m1 } from './controls.js';
import { hanging, fitted, restZ } from './hang.js';
import { walkPath, walk } from './path.js';
import { seatAll, isOn, faceAlong, facePoints, same as sameFace } from './join.js';
import { along, pt as routeAt, rlen } from './route.js';

const V = { yaw: -62, pitch: 46, s: 12, tx: 0, ty: 0, tz: 0, hold: null, W: 800, H: 500 };
// the space on screen: your design, or the one chosen in Render
const shown = () => app.preview || app.scene;
let geo = null,
  plane = null, // the same with every floor level, for anything worked out in plan
  edges = [];
const cam = () => {
  const a = V.yaw * RAD,
    e = V.pitch * RAD;
  return { ca: Math.cos(a), sa: Math.sin(a), ce: Math.cos(e), se: Math.sin(e) };
};
const proj = (c, x, y, z) => {
  x -= V.tx;
  y -= V.ty;
  z -= V.tz;
  return [V.W / 2 + V.s * (-c.sa * x + c.ca * y), V.H / 2 - V.s * (-c.se * (c.ca * x + c.sa * y) + c.ce * z)];
};
// seen from the side a level plane is only a line: then the pointer moves things sideways, and they keep their distance (V.hold)
const edgeOn = () => Math.abs(V.pitch) < 10;
const floor = (sx, sy, z) => {
  const c = cam(),
    X = (sx - V.W / 2) / V.s,
    Y = -(sy - V.H / 2) / V.s,
    q = edgeOn() ? (V.hold ? (V.hold[0] - V.tx) * c.ca + (V.hold[1] - V.ty) * c.sa : 0) : (c.ce * (z - V.tz) - Y) / c.se;
  return [-c.sa * X + c.ca * q + V.tx, c.ca * X + c.sa * q + V.ty];
};
// the line of sight through a point of the screen: where it starts, far in front, and the way towards the eye
const sight = (sx, sy, far = 1000) => {
  const c = cam(),
    X = (sx - V.W / 2) / V.s,
    Y = -(sy - V.H / 2) / V.s,
    v = [c.ce * c.ca, c.ce * c.sa, c.se];
  return { o: [V.tx - c.sa * X - c.se * c.ca * Y + v[0] * far, V.ty + c.ca * X - c.se * c.sa * Y + v[1] * far, V.tz + c.ce * Y + v[2] * far], v };
};
// what a drag or a zoom takes hold of: the ground, or from the side the plane of the screen
const spot = (sx, sy) => (edgeOn() ? sight(sx, sy, 0).o : [...floor(sx, sy, 0), 0]);
const nudge = (a, b) => {
  V.tx += a[0] - b[0];
  V.ty += a[1] - b[1];
  V.tz += a[2] - b[2];
};
// the place on a surface that is under the pointer. fn: its height at x, y; near: the height to stay closest to
// strict: null unless it is really there, not only the edge of it
function under(sx, sy, fn, near, strict) {
  const at = floor(sx, sy, near),
    off = (z) => fn(...floor(sx, sy, z)) - z;
  if (Math.abs(off(near)) < 1e-3) return at; // still on the same level floor
  let lo = near - 2,
    hi = near + 2;
  shown().parts.forEach((p) => {
    lo = Math.min(lo, endZ(p, 1), endZ(p, -1)) - 0.1;
    hi = Math.max(hi, endZ(p, 1) + p.h, endZ(p, -1) + p.h) + 0.1;
  });
  let best = null,
    a = lo,
    fa = off(lo);
  for (let i = 1; i <= 120; i++) {
    const b = lo + ((hi - lo) * i) / 120,
      fb = off(b);
    if (fa * fb <= 0) {
      let l = a,
        h = b,
        fl = fa;
      for (let k = 0; k < 16; k++) {
        const m = (l + h) / 2,
          fm = off(m);
        if (fl * fm <= 0) h = m;
        else {
          l = m;
          fl = fm;
        }
      }
      if ((!strict || Math.abs(off(l)) < 0.05) && (best === null || Math.abs(l - near) < Math.abs(best - near))) best = l;
    }
    a = b;
    fa = fb;
  }
  return best === null ? (strict ? null : at) : floor(sx, sy, best);
}
// where something held up metres above a floor goes when it is dragged here: [x, y, floor]. It stays on the floor it was on (foot)
// as long as that floor is under the pointer, then takes the nearest other one. From the side the pointer's height picks the floor
function land(sx, sy, up, z, foot) {
  if (edgeOn()) {
    const p = floor(sx, sy, z);
    foot = sight(sx, sy, 0).o[2] - up;
    return [...p, footAt(geo, [...p, K.span(geo, ...p, foot)?.[0] ?? foot])];
  }
  const p =
    (tilted(shown().parts) && under(sx, sy, (X, Y) => (K.span(geo, X, Y) ? K.ear(geo, X, Y, up, foot) : NaN), z, true)) ||
    under(sx, sy, (X, Y) => K.ear(geo, X, Y, up, foot), z);
  return [...p, K.span(geo, ...p, foot)?.[0] ?? footAt(geo, p)];
}
// how high the source is held: a hanging one where it is just now
const upNow = () => {
  const s = shown();
  if (app.mode === 'walk' || (app.preview && app.previewWalk) || !hanging(s)) return s.up;
  return app.hangZ ?? restZ(fitted(s, geo));
};
const srcZ = (p) => heldAt(geo, p, upNow())[2],
  micZ = (p) => heldAt(geo, p, shown().micUp)[2],
  footZ = (p) => footAt(geo, p);
// the walk as a line that follows the floor, with the stretch of the route each piece belongs to
function trail(s) {
  const { pts, legs } = walk(s),
    out = [{ q: srcAt(s, geo, pts[0]), leg: -1 }];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]],
      n = tilted(s.parts) ? clamp(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5), 1, 400) : 1;
    for (let k = 1; k <= n; k++) out.push({ q: srcAt(s, geo, [0, 1, 2].map((d) => (a[d] || 0) + (((b[d] || 0) - (a[d] || 0)) * k) / n)), leg: legs[i - 1] });
  }
  return out;
}
function outline(p) {
  // floor plan of a part, exact points on its surface
  const l = p.l / 2,
    w = p.w / 2,
    o = [],
    k = [];
  if (p.type === 'round' || p.type === 'dome') {
    for (let i = 0; i <= 64; i++) o.push([l * Math.cos((i * Math.PI) / 32), l * Math.sin((i * Math.PI) / 32)]);
    return { o, k: p.type === 'round' ? [4, 12, 20, 28, 36, 44, 52, 60] : [] };
  }
  if (p.type === 'wedge')
    return {
      o: [
        [-l, -p.w2 / 2],
        [l, -w],
        [l, w],
        [-l, p.w2 / 2],
        [-l, -p.w2 / 2],
      ],
      k: [0, 1, 2, 3],
    };
  if (p.type === 'wall')
    return {
      o: [
        [-l, 0],
        [l, 0],
      ],
      k: [0, 1],
    };
  const r = p.type === 'tunnel' ? 0 : Math.min(p.r, l, w);
  if (r < 0.03)
    return {
      o: [
        [-l, -w],
        [l, -w],
        [l, w],
        [-l, w],
        [-l, -w],
      ],
      k: [0, 1, 2, 3],
    };
  [
    [1, -1, -90],
    [1, 1, 0],
    [-1, 1, 90],
    [-1, -1, 180],
  ].forEach(([a, b, s]) => {
    k.push(o.length);
    for (let i = 0; i <= 8; i++) {
      const t = (s + i * 11.25) * RAD;
      o.push([a * (l - r) + r * Math.cos(t), b * (w - r) + r * Math.sin(t)]);
    }
    k.push(o.length - 1);
  });
  o.push(o[0]);
  return { o, k };
}
function lines(p) {
  const L = [],
    { o, k } = outline(p),
    at = (z) => o.map((q) => [q[0], q[1], z]);
  L.push(at(0));
  if (p.type === 'tunnel') {
    const w = p.w / 2,
      rise = Math.min(w, p.h * 0.7),
      s = p.h - rise,
      sec = (x) => {
        const a = [[x, -w, 0]];
        for (let i = 0; i <= 24; i++) a.push([x, -w * Math.cos((i * Math.PI) / 24), s + rise * Math.sin((i * Math.PI) / 24)]);
        a.push([x, w, 0]);
        return a;
      };
    const n = Math.max(1, Math.round(p.l / 5));
    for (let i = 0; i <= n; i++) L.push(sec(-p.l / 2 + (p.l * i) / n));
    [0, 6, 12, 18, 24].forEach((i) => {
      const y = -w * Math.cos((i * Math.PI) / 24),
        z = s + rise * Math.sin((i * Math.PI) / 24);
      L.push([
        [-p.l / 2, y, z],
        [p.l / 2, y, z],
      ]);
    });
  } else if (p.type === 'dome' || (p.type === 'round' && p.cap > 0.05)) {
    const R = p.l / 2,
      z0 = p.type === 'dome' ? 0 : p.h,
      H = p.type === 'dome' ? p.h : p.cap,
      M = p.type === 'dome' ? 20 : 16,
      Q = p.type === 'dome' ? 5 : 3;
    if (z0) L.push(at(z0));
    for (let i = 1; i < Q; i++) {
      const f = ((i * 90) / Q) * RAD;
      L.push(o.map((q) => [q[0] * Math.cos(f), q[1] * Math.cos(f), z0 + H * Math.sin(f)]));
    }
    for (let i = 0; i < M; i++) {
      const a = (i * 2 * Math.PI) / M,
        m = [];
      for (let j = 0; j <= 14; j++) {
        const f = ((j * 90) / 14) * RAD;
        m.push([R * Math.cos(f) * Math.cos(a), R * Math.cos(f) * Math.sin(a), z0 + H * Math.sin(f)]);
      }
      L.push(m);
    }
  } else L.push(at(p.h));
  if (p.type !== 'dome' && p.type !== 'tunnel')
    k.forEach((i) =>
      L.push([
        [...o[i], 0],
        [...o[i], p.h],
      ]),
    );
  return L;
}
function rebuild() {
  // world polylines, minus what lies inside a neighbour, plus doorway outlines
  if (!app.preview) seatAll(app.scene.parts, app.selected);
  geo = K.compile(shown().parts);
  plane = K.compile(levelled(shown().parts));
  edges = [];
  shown().parts.forEach((p, i) => {
    const c = Math.cos(p.rot * RAD),
      s = Math.sin(p.rot * RAD),
      W = (q) => [p.x + q[0] * c - q[1] * s, p.y + q[0] * s + q[1] * c, q[2] + endZ(p, (2 * q[0]) / p.l)],
      out = { id: p.id, L: [] };
    lines(p).forEach((pl) => {
      let run = [],
        last = null, // the point before, and whether it was inside a neighbour
        was = false;
      const sunk = (q) => geo.P.length > 1 && K.inside(geo, q[0], q[1], q[2], i, true) >= 0,
        meet = (a, b) => {
          // the exact spot between a (outside) and b (inside) where the line stops
          for (let k = 0; k < 6; k++) {
            const m = a.map((v, d) => (v + b[d]) / 2);
            if (sunk(m)) b = m;
            else a = m;
          }
          return a;
        };
      for (let j = 1; j < pl.length; j++) {
        const a = pl[j - 1],
          b = pl[j],
          n = clamp(Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 0.45), 1, 90);
        for (let t = j === 1 ? 0 : 1; t <= n; t++) {
          const q = W([0, 1, 2].map((d) => a[d] + ((b[d] - a[d]) * t) / n));
          const now = sunk(q);
          if (now) {
            if (last && !was) run.push(meet(last, q));
            if (run.length > 1) out.L.push(run);
            run = [];
          } else {
            if (last && was) run.push(meet(q, last));
            run.push(q);
          }
          last = q;
          was = now;
        }
      }
      if (run.length > 1) out.L.push(run);
    });
    (p.doors || []).forEach((d) => {
      // the frame, following the wall
      const q = K.doorAt(p, d);
      if (!q) return;
      const f = [];
      for (let k = 0; k <= 8; k++) f.push(q.on(-q.w / 2, (q.h * k) / 8));
      for (let k = 1; k <= 12; k++) f.push(q.on(-q.w / 2 + (q.w * k) / 12, q.h));
      for (let k = 7; k >= 0; k--) f.push(q.on(q.w / 2, (q.h * k) / 8));
      out.L.push(f.map(W));
    });
    if (['room', 'corridor', 'tunnel', 'wedge'].includes(p.type))
      shown().parts.forEach((q, j) => {
        if (j === i || q.type === 'wall') return;
        const one = K.compile([{ ...q, open: {}, doors: [] }]);
        [-1, 1].forEach((e) => {
          const w = (p.type === 'wedge' && e < 0 ? p.w2 : p.w) / 2,
            ring = [];
          if (K.inside(one, ...W([e * (p.l / 2 - 0.01), 0, 0.5])) < 0) return;
          const tilt = Math.hypot(1, (p.rise || 0) / p.l),
            back = [-e * c, -e * s, (-e * (p.rise || 0)) / p.l].map((v) => v / tilt); // from the end back along the slope
          const per = [[-w, 0.001]];
          if (p.type === 'tunnel') {
            const rise = Math.min(w, p.h * 0.7);
            for (let a = 0; a <= 20; a++)
              per.push([-w * Math.cos((a * Math.PI) / 20), p.h - rise + rise * Math.sin((a * Math.PI) / 20)]);
          } else {
            for (let a = 0; a <= 6; a++) per.push([-w, 0.001 + ((p.h - 0.001) * a) / 6]);
            for (let a = 1; a <= 10; a++) per.push([-w + (2 * w * a) / 10, p.h]);
            for (let a = 5; a >= 0; a--) per.push([w, 0.001 + ((p.h - 0.001) * a) / 6]);
          }
          per.push([w, 0.001]);
          let run = [];
          const flush = () => {
            if (run.length > 1) out.L.push(run);
            run = [];
          };
          per.forEach(([y, z]) => {
            const a = W([e * (p.l / 2 - 0.005), y * 0.999, z * 0.999 + 0.0005]),
              h = K.inside(one, ...a) >= 0 && K.hit(one, ...a, ...back);
            if (h && h.t < p.l * tilt) run.push(a.map((v, i) => v + back[i] * h.t));
            else flush();
          });
          flush();
        });
      });
    edges.push(out);
  });
}
function hidden(q, v) {
  const n = K.gather(geo, q[0], q[1], q[2], v[0], v[1], v[2]);
  let a = -1,
    k = 0;
  for (let i = 0; i < n; i++)
    if (geo.to[i] > 0.06 && geo.pi[i] !== a && !geo.P[geo.pi[i]].door) {
      a = geo.pi[i];
      if (++k > 1) return 2;
    }
  for (const P of geo.P)
    if (P.wall) {
      const ey = -(q[0] - P.x) * P.s + (q[1] - P.y) * P.c,
        d = -v[0] * P.s + v[1] * P.c;
      if (Math.abs(d) < 1e-6) continue;
      const t = -ey / d;
      if (t < 0.02) continue;
      const x = (q[0] - P.x) * P.c + (q[1] - P.y) * P.s + t * (v[0] * P.c + v[1] * P.s),
        z = q[2] + t * v[2] - P.z0;
      if (Math.abs(x) < P.l && z > 0 && z < P.h) k++;
    }
  return Math.min(2, k);
}
const CX = ['c0', 'c1', 'c2'].map((i) => $(i).getContext('2d'));
app.dirty = true;
const redraw = () => {
  app.dirty = true;
};
function here() {
  if (app.preview && app.previewWalk) return along(0, app.preview);
  return app.mode === 'walk' ? along(app.distance) : { p: shown().src, a: shown().rot * RAD };
}
// handles on the selected part: pull a free end or side to stretch it, the top to raise it, the round one to turn it
function handles(p) {
  const c = Math.cos(p.rot * RAD),
    s = Math.sin(p.rot * RAD),
    W = (x, y, z) => [p.x + x * c - y * s, p.y + x * s + y * c, z + endZ(p, (2 * x) / p.l)],
    l = p.l / 2,
    w = p.w / 2,
    z = Math.min(Z, p.h / 2),
    rd = p.type === 'round' || p.type === 'dome',
    out = [],
    me = shown().parts.indexOf(p);
  const free = (q) => K.inside(geo, q[0], q[1], q[2], me) < 0,
    add = (k, q, ax, turn) => {
      if (free(q)) out.push({ k, q, ax, turn });
    };
  if (rd) {
    [0, 90, 180, 270].forEach((d) => {
      const x = Math.cos(d * RAD),
        y = Math.sin(d * RAD);
      add('dia', W(l * x * 0.999, l * y * 0.999, p.type === 'dome' ? 0.05 : z), [x * c - y * s, x * s + y * c, 0], d);
    });
  } else {
    for (const [k, e] of [['far', 1], ['near', -1]]) {
      const q = W(e * l, 0, z);
      if (!free(q)) continue;
      out.push({ k, q, ax: [e * c, e * s, 0], arrow: slopes(p) });
      if (!slopes(p)) continue;
      out.push({ k: 'end', e, q, ax: null }); // free in plan, or up and down with Shift
      out.push({ k: 'climb', e, q: W(e * l, 0, p.h), ax: [0, 0, 1], arrow: true });
    }
    if (p.type === 'wedge') {
      add('left', W(l, w, z), [-s, c, 0]);
      add('right', W(l, -w, z), [s, -c, 0]);
    } else if (p.type !== 'wall') {
      add('left', W(0, w, z), [-s, c, 0]);
      add('right', W(0, -w, z), [s, -c, 0]);
    }
    const nearIn = !free(W(-l, 0, z)),
      farIn = !free(W(l, 0, z)),
      end = farIn && !nearIn ? -1 : 1;
    out.push({
      k: 'turn',
      q: W(end * l, end * w, 0),
      ax: null,
      pivot: nearIn && !farIn ? W(-l, 0, 0) : farIn && !nearIn ? W(l, 0, 0) : null,
    });
  }
  (p.doors || []).forEach((d, i) => {
    const q = K.doorAt(p, d);
    if (q) out.push({ k: 'door', i, q: W(...q.on(0, q.h)), ax: null });
  });
  out.push({
    k: p.type === 'round' && p.cap > 0.05 ? 'cap' : 'h',
    q: W(0, 0, p.h + (p.type === 'round' ? p.cap : 0)),
    ax: [0, 0, 1],
  });
  out.push({ k: 'base', q: W(0, 0, 0), ax: [0, 0, -1] });
  return out;
}
const hpx = (c, h) => {
  const q = proj(c, ...h.q);
  if (h.k === 'door' || h.k === 'end') return q;
  if (h.k === 'turn') {
    const p = part(),
      o = proj(c, p.x, p.y, p.z || 0),
      m = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
    return [q[0] + ((q[0] - o[0]) / m) * 20, q[1] + ((q[1] - o[1]) / m) * 20];
  }
  const e = proj(c, h.q[0] + h.ax[0], h.q[1] + h.ax[1], h.q[2] + h.ax[2]),
    n = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1,
    r = h.arrow ? 36 : h.ax[2] ? 30 : 20;
  return [q[0] + ((e[0] - q[0]) / n) * r, q[1] + ((e[1] - q[1]) / n) * r];
}; // on short stems, so the part itself stays free to grab
// the face of a part under the pointer
function faceUnder(x, y, p = part()) {
  const { o, v } = sight(x, y);
  return p ? faceAlong(p, o, v.map((q) => -q)) : null;
}
// the face chosen for the next part to join: { id, k, turn }
const isFace = (h) => {
  const f = app.face;
  return !!f && f.id === app.selected && f.k === h.k && f.turn === h.turn && ['far', 'near', 'left', 'right', 'dia'].includes(h.k);
};
const handleAt = (c, x, y, r) => {
  const p = app.mode === 'build' && part();
  if (!p) return null;
  let b = r,
    f = null;
  handles(p).forEach((h) => {
    if (h.ax && h.ax[2] && Math.abs(V.pitch) > 80) return;
    const q = hpx(c, h),
      d = Math.hypot(q[0] - x, q[1] - y);
    if (d < b) {
      b = d;
      f = h;
    }
  });
  return f;
};
// metres up for a pointer that has moved up the screen
const lift = (d, y) => (Math.abs(V.pitch) > 80 ? 0 : (d.y - y) / (V.s * cam().ce));
const signed = (v) => (v > 0 ? '+' : '') + m1(v);
// the heights of all parts, to go back to while dragging
const heights = () => app.scene.parts.map((q) => ({ id: q.id, z: q.z, rise: q.rise, dz: q.join && q.join.dz }));
function asWas(d) {
  app.scene.parts.forEach((q) => {
    const w = d.all.find((r) => r.id === q.id);
    q.z = w.z || 0;
    q.rise = w.rise || 0;
    if (q.join && w.dz !== undefined) q.join.dz = w.dz;
  });
}
// the floor of a part, or the end of a slope, as it was when the drag began plus dz
function level(d, dz) {
  asWas(d);
  raise(app.scene.parts, part(), snap(dz), (q) => isOn(app.scene.parts, q, part()), standers(app.scene));
  return signed(part().z);
}
function climb(p, o, e, dz) {
  p.z = o.z || 0;
  p.rise = o.rise || 0;
  setEnd(p, e, snap(endZ(o, e) + dz));
  return `${signed(endZ(p, e))}, ${angle(p)}°`;
}
function pull(d, x, y, shift) {
  // d: drag record with the part as it was
  const p = part(),
    o = d.o,
    c = cam();
  if (d.h.k === 'end') {
    const e = d.h.e;
    if (shift) {
      Object.assign(p, { x: o.x, y: o.y, l: o.l, rot: o.rot });
      return climb(p, o, e, lift(d, y));
    }
    // the other end stays put, this one follows the pointer
    const a = o.rot * RAD,
      px = o.x - (e * Math.cos(a) * o.l) / 2,
      py = o.y - (e * Math.sin(a) * o.l) / 2,
      f = floor(x, y, d.h.q[2]),
      dx = f[0] - px,
      dy = f[1] - py;
    let t = Math.atan2(e * dy, e * dx) / RAD;
    if (Math.abs(t - Math.round(t / 15) * 15) < 2) t = Math.round(t / 15) * 15; // settles on tidy angles
    p.rot = norm(t);
    p.l = clamp(snap(Math.hypot(dx, dy)), 1, BIG.l);
    p.x = px + (e * Math.cos(p.rot * RAD) * p.l) / 2;
    p.y = py + (e * Math.sin(p.rot * RAD) * p.l) / 2;
    climb(p, o, e, 0);
    p.r = Math.min(p.r, p.l / 2, p.w / 2);
    return `${m1(p.l)}, ${p.rot}°`;
  }
  if (d.h.k === 'climb') return climb(p, o, d.h.e, lift(d, y));
  if (d.h.k === 'base') {
    // the floor goes down or up and the ceiling stays. With Shift the whole part goes
    p.h = o.h;
    if (shift) return level(d, lift(d, y));
    asWas(d);
    p.h = clamp(snap(o.h - lift(d, y)), 1.6, Math.min(BIG.h, o.h + (o.z || 0) + DEEP));
    p.z = Math.round(((o.z || 0) + o.h - p.h) * 1000) / 1000;
    // what is joined to its walls stays at its own height
    app.scene.parts.forEach((q) => q.join && q.join.id === p.id && (q.join.dz += p.h - o.h));
    return m1(p.h);
  }
  if (d.h.k === 'door') {
    // the doorway goes to the nearest place on any wall
    const k = d.h.q[2] - endZ(p, 2 * (((d.h.q[0] - p.x) * Math.cos(p.rot * RAD) + (d.h.q[1] - p.y) * Math.sin(p.rot * RAD)) / p.l)),
      f = under(x, y, (X, Y) => k + endZ(p, 2 * (((X - p.x) * Math.cos(p.rot * RAD) + (Y - p.y) * Math.sin(p.rot * RAD)) / p.l)), d.h.q[2]),
      a = p.rot * RAD,
      X = (f[0] - p.x) * Math.cos(a) + (f[1] - p.y) * Math.sin(a),
      Y = -(f[0] - p.x) * Math.sin(a) + (f[1] - p.y) * Math.cos(a),
      v = p.doors[d.h.i];
    if (p.type === 'round' || p.type === 'dome') {
      v.a = norm(Math.atan2(Y, X) / RAD);
      return v.a + '°';
    }
    Object.assign(v, K.nearWall(p, X, Y, v.w));
    return '';
  }
  if (d.h.k === 'turn') {
    const v = d.h.pivot || [o.x, o.y],
      f = floor(x, y, p.z || 0),
      e = Math.atan2(f[1] - v[1], f[0] - v[0]) - Math.atan2(d.f[1] - v[1], d.f[0] - v[0]),
      t = Math.round(e / RAD),
      r = t * RAD,
      dx = o.x - v[0],
      dy = o.y - v[1];
    p.rot = (((o.rot + t) % 360) + 360) % 360;
    p.x = v[0] + dx * Math.cos(r) - dy * Math.sin(r);
    p.y = v[1] + dx * Math.sin(r) + dy * Math.cos(r);
    return p.rot + '°';
  }
  const A = proj(c, ...d.h.q),
    B = proj(c, d.h.q[0] + d.h.ax[0], d.h.q[1] + d.h.ax[1], d.h.q[2] + d.h.ax[2]),
    ux = B[0] - A[0],
    uy = B[1] - A[1],
    t = ((x - d.x) * ux + (y - d.y) * uy) / Math.max(ux * ux + uy * uy, (0.15 * V.s) ** 2);
  const grow = (key, lo, hi) => {
    p[key] = clamp(snap(o[key] + t), lo, hi);
    const e = (p[key] - o[key]) / 2;
    p.x = o.x + d.h.ax[0] * e;
    p.y = o.y + d.h.ax[1] * e;
    return p[key];
  };
  let v;
  if (d.h.k === 'far' || d.h.k === 'near') {
    v = grow('l', 1, BIG.l);
    if (slopes(p)) climb(p, o, d.h.k === 'far' ? 1 : -1, 0);
  }
  else if (d.h.k === 'left' || d.h.k === 'right') {
    if (p.type === 'wedge') v = p.w = clamp(snap(o.w + 2 * t), 0.8, BIG.w);
    else v = grow('w', 0.8, 50);
  } else if (d.h.k === 'dia') {
    v = p.l = clamp(snap(o.l + 2 * t), 1, BIG.l);
    p.w = p.l;
  } else if (d.h.k === 'cap') v = p.cap = clamp(snap(o.cap + t), 0.25, 12);
  else v = p.h = clamp(snap(o.h + t), 1.6, BIG.h);
  p.r = Math.min(p.r, p.l / 2, p.w / 2);
  return m1(v);
}
const micAt = (c) => {
  const p = here().p;
  if (!shown().carry) return proj(c, shown().lis[0], shown().lis[1], micZ(shown().lis));
  const s = proj(c, p[0], p[1], srcZ(p));
  return [s[0] - 34, s[1] - 14];
}; // carried: drawn beside the source, on a short lead
// where the mic points, as a handle on a short stem
const micTip = (c) => {
  const H = here(),
    a = micAz(shown(), H.a),
    m = micAt(c),
    o = proj(c, H.p[0], H.p[1], Z),
    t = proj(c, H.p[0] + Math.cos(a), H.p[1] + Math.sin(a), Z),
    k = 25 / (Math.hypot(t[0] - o[0], t[1] - o[1]) || 1); // always the same length, so it stays clear of the source
  return [m[0] + (t[0] - o[0]) * k, m[1] + (t[1] - o[1]) * k];
};
function setCarry(on) {
  // join or part the mic and the source, keeping the way the mic points
  const s = app.scene,
    a = here().a,
    was = micAz(s, a);
  s.carry = on;
  s.maz = norm((was - (on ? a : 0)) / RAD);
}
let still = null; // the wireframe as last worked out, reused while the view and the space stay the same
function draw() {
  const c = cam(),
    v = [c.ce * c.ca, c.ce * c.sa, c.se],
    dpr = Math.min(2, devicePixelRatio || 1);
  const key = [V.yaw, V.pitch, V.s, V.tx, V.ty, V.tz, V.W, V.H, dpr, app.selected].join(),
    same = still && still.key === key && still.edges === edges;
  CX.forEach((g, i) => {
    if (same && i) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, V.W, V.H);
    g.lineJoin = g.lineCap = 'round';
  });
  const P = same ? still.P : [0, 1, 2].map(() => [new Path2D(), new Path2D()]);
  if (!same) edges.forEach((e) => {
    const t = e.id === app.selected ? 1 : 0;
    e.L.forEach((pl) => {
      let a = pl[0],
        pa = proj(c, ...a),
        ca = hidden(a, v);
      for (let i = 1; i < pl.length; i++) {
        const b = pl[i],
          pb = proj(c, ...b),
          cb = hidden(b, v),
          k = Math.max(ca, cb);
        const q = P[k][t];
        q.moveTo(pa[0], pa[1]);
        q.lineTo(pb[0], pb[1]);
        pa = pb;
        ca = cb;
      }
    });
  });
  const st = (g, p, col, w) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.stroke(p);
  };
  if (!same) {
    st(CX[2], P[2][0], '#9a9ea6', 1.2);
    st(CX[2], P[2][1], '#8f8ae8', 1.4);
    st(CX[1], P[1][0], '#7d828b', 1);
    st(CX[1], P[1][1], '#726be8', 1.4);
  }
  still = { key, edges, P };
  const g = CX[0],
    H = here(),
    o = H.p,
    pt = pat(shown()),
    nr = 36,
    hx = Math.cos(H.a),
    hy = Math.sin(H.a),
    oz = srcZ(o),
    tilt = tilted(shown().parts),
    on = tilt && K.inside(geo, o[0], o[1], oz),
    G = on === false || on < 0 ? { gx: 0, gy: 0 } : geo.P[on];
  // rays go out level, and at two steeper angles so the picture shows the ceiling at work too
  // off the floor (falling, hanging or held high) the level ones open out, until all together they fill a ball evenly
  const below = K.span(geo, o[0], o[1], oz),
    air = below ? clamp((oz - below[0] - 2) / 2, 0, 1) : 0,
    rays = [];
  for (let i = 0; i < nr; i++) rays.push([((i + 0.5) * 2 * Math.PI) / nr, 0, air * Math.asin((1.2 * (((i * 13) % nr) + 0.5)) / nr - 1)]);
  for (let i = 0; i < 12; i++) rays.push([((i + 0.25) * Math.PI) / 6, 35 * RAD], [((i + 0.75) * Math.PI) / 6, 65 * RAD]);
  for (const [turn, up, open = up] of rays) {
    const an = H.a + turn,
      R = [new Path2D(), new Path2D(), new Path2D()];
    let p = [o[0], o[1], oz],
      d = [Math.cos(an) * Math.cos(open), Math.sin(an) * Math.cos(open), Math.sin(open)];
    if (!up && tilt) {
      // along the slope
      d[2] += (1 - air) * (G.gx * d[0] + G.gy * d[1]);
      const m = Math.hypot(...d);
      d = d.map((v) => v / m);
    }
    const solid = up || tilt || air;
    let
      a = proj(c, ...p);
    const power = K.sendGain(pt, d, hx, hy, 2);
    for (let b = 0; b < 4; b++) {
      const h = K.hit(geo, ...p, ...d, 0);
      if (!h && (up || air)) break; // open sky: nothing comes back
      const t = h ? h.t : 25,
        q = p.map((v, i) => v + d[i] * t),
        s = proj(c, ...q),
        pth = R[b === 0 ? 0 : b < 2 ? 1 : 2];
      pth.moveTo(...a);
      pth.lineTo(...s);
      if (!h || (!solid && Math.abs(h.nz) > 0.7)) break;
      // level rays stay level, so they still read as a floor plan
      const n = solid ? [h.nx, h.ny, h.nz] : [h.nx, h.ny, 0],
        m = Math.hypot(...n) || 1,
        k = (2 * (d[0] * n[0] + d[1] * n[1] + d[2] * n[2])) / (m * m);
      const was = d;
      d = d.map((v, i) => v - k * n[i]);
      p = q.map((v, i) => v + (n[i] / m) * 1e-4);
      if (h.part.cells && !h.part.wall && K.inside(geo, ...p) < 0) {
        // right into a corner: straight back
        d = was.map((v) => -v);
        p = q.map((v, i) => v - was[i] * 1e-3);
      }
      a = s;
    }
    [0.9, 0.5, 0.26].forEach((v, k) => {
      g.globalAlpha = v * Math.max(0.12, power) * (up ? 0.7 : 1);
      st(g, R[k], '#d97706', 0.6 + power * 0.4);
    });
  }
  g.globalAlpha = 1;
  if (app.mode === 'build' && part())
    [app.face, sameFace(app.face, app.hover) ? null : app.hover].forEach((f, i) => {
      const p = f && app.scene.parts.find((r) => r.id === f.id);
      if (!p || (!i && p !== part())) return;
      const q = new Path2D(),
        goal = i && p !== part(); // where the picked part would go
      facePoints(p, f).forEach((v, k) => (k ? q.lineTo(...proj(c, ...v)) : q.moveTo(...proj(c, ...v))));
      q.closePath();
      g.fillStyle = goal ? 'rgba(217,119,6,.28)' : i ? 'rgba(79,70,229,.09)' : 'rgba(79,70,229,.3)';
      g.fill(q);
      if (!i || goal) st(g, q, goal ? '#d97706' : '#4f46e5', 3);
    });
  st(g, P[0][0], '#111', 0.9);
  st(g, P[0][1], '#4f46e5', 1.5);
  if (app.mode === 'walk' || (app.preview && app.previewWalk)) {
    const p = new Path2D();
    trail(shown()).forEach(({ q }, i) => {
      const s = proj(c, ...q);
      i ? p.lineTo(...s) : p.moveTo(...s);
    });
    g.globalAlpha = 0.45;
    st(g, p, '#4f46e5', 2);
    g.globalAlpha = 1;
    // one dot for every second of walking, with the time written where there is room
    const R = walkPath(shown()),
      v1 = shown().speed,
      secs = rlen(R) / v1,
      every = [1, 2, 5, 10, 20, 30, 60, 120].find((n) => n * v1 * V.s > 60) || 300;
    g.font = "600 12px 'Segoe UI','Open Sans',sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 1; i < secs; i++) {
      const q = routeAt(i * v1, R),
        s = proj(c, q[0], q[1], srcZ(q)),
        big = i % every === 0;
      g.fillStyle = '#4f46e5';
      g.beginPath();
      g.arc(...s, big ? 3.5 : 1.8, 0, 7);
      g.fill();
      if (!big) continue;
      g.lineWidth = 4;
      g.strokeStyle = '#fff';
      g.strokeText(i + ' s', s[0], s[1] - 14);
      g.fillText(i + ' s', s[0], s[1] - 14);
    }
    shown().route.forEach((q) => {
      const s = proj(c, q[0], q[1], srcZ(q));
      g.beginPath();
      g.arc(...s, 6, 0, 7);
      g.fillStyle = '#fff';
      g.fill();
      g.strokeStyle = '#4f46e5';
      g.lineWidth = 2;
      g.stroke();
    });
  }
  const s = proj(c, o[0], o[1], oz),
    f = proj(c, o[0], o[1], footZ(o)),
    tip = proj(c, o[0] + (Math.cos(H.a) * 34) / V.s, o[1] + (Math.sin(H.a) * 34) / V.s, oz);
  if (app.mode === 'build' && part())
    handles(part()).forEach((h) => {
      if (h.ax && h.ax[2] && Math.abs(V.pitch) > 80) return;
      const q = hpx(c, h),
        on = drag && drag.h && drag.h.k === h.k && drag.h.i === h.i && drag.h.e === h.e;
      g.fillStyle = on || isFace(h) ? '#4f46e5' : '#fff';
      g.strokeStyle = '#4f46e5';
      g.lineWidth = 2;
      const b = proj(c, ...h.q);
      g.beginPath();
      g.moveTo(b[0], b[1]);
      g.lineTo(...q);
      g.stroke();
      g.beginPath();
      if (h.k === 'door') {
        g.fillStyle = '#4f46e5';
        g.arc(...q, 6, 0, 7);
      } else if (h.k === 'end') g.arc(...q, 6, 0, 7);
      else if (h.arrow) {
        const m = Math.hypot(q[0] - b[0], q[1] - b[1]) || 1,
          ux = (q[0] - b[0]) / m,
          uy = (q[1] - b[1]) / m;
        g.moveTo(q[0] + ux * 7, q[1] + uy * 7);
        g.lineTo(q[0] - ux * 6 - uy * 7, q[1] - uy * 6 + ux * 7);
        g.lineTo(q[0] - ux * 6 + uy * 7, q[1] - uy * 6 - ux * 7);
        g.closePath();
      } else if (h.k === 'turn') g.arc(...q, 7, 0, 7);
      else g.rect(q[0] - 6, q[1] - 6, 12, 12);
      g.fill();
      g.stroke();
      if (on && drag.say) {
        g.font = "600 14px 'Segoe UI','Open Sans',sans-serif";
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.lineWidth = 5;
        g.strokeStyle = '#fff';
        g.strokeText(drag.say, q[0] + 14, q[1] - 14);
        g.fillStyle = '#4f46e5';
        g.fillText(drag.say, q[0] + 14, q[1] - 14);
      }
    });
  if (app.mode !== 'walk' && !(app.preview && app.previewWalk) && hanging(shown())) {
    // the cord, coiled when it is slack and drawn out when it is stretched; for an LFO the line it travels along
    const h = fitted(shown(), geo),
      z0 = footZ(o),
      at = (z) => proj(c, o[0], o[1], z0 + z),
      p = new Path2D();
    if (h.k === 'lfo') {
      p.moveTo(...at(h.low));
      p.lineTo(...at(h.high));
      [h.low, h.high].forEach((z) => {
        const q = at(z);
        p.moveTo(q[0] - 7, q[1]);
        p.lineTo(q[0] + 7, q[1]);
      });
    } else {
      const a = at(h.top),
        L = Math.max(0.01, h.top - upNow()),
        wide = clamp(9 * Math.sqrt(Math.max(0.05, (h.cord + h.sag) / L)), 2, 14);
      p.moveTo(a[0] - 9, a[1]);
      p.lineTo(a[0] + 9, a[1]);
      p.moveTo(...a);
      for (let i = 1; i < 14; i++) p.lineTo(a[0] + ((s[0] - a[0]) * i) / 14 + (i % 2 ? wide : -wide), a[1] + ((s[1] - a[1]) * i) / 14);
      p.lineTo(...s);
    }
    st(g, p, '#d97706', 1.5);
  }
  const m = micAt(c),
    mf = shown().carry ? s : proj(c, shown().lis[0], shown().lis[1], footZ(shown().lis));
  g.lineWidth = 1;
  g.strokeStyle = '#555';
  g.beginPath();
  g.moveTo(...s);
  g.lineTo(...f);
  g.moveTo(...m);
  g.lineTo(...mf);
  g.stroke();
  if (pt) {
    g.strokeStyle = '#d97706';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(...s);
    g.lineTo(...tip);
    g.stroke();
    if (app.mode === 'build') {
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(...tip, 5, 0, 7);
      g.fill();
      g.lineWidth = 2;
      g.stroke();
    }
  }
  g.fillStyle = '#d97706';
  g.beginPath();
  g.arc(...s, 9, 0, 7);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.stroke();
  const q = micTip(c),
    pair = rig(shown(), here().a);
  g.strokeStyle = '#15803d';
  if (pair.ang > 0.05) {
    // which way the left and right mic point
    const l = Math.hypot(q[0] - m[0], q[1] - m[1]),
      o = proj(c, 0, 0, Z);
    g.lineWidth = 2;
    for (const k of K.capsules(pair)) {
      const t = proj(c, k.ax, k.ay, Z),
        n = (l * 1.1) / (Math.hypot(t[0] - o[0], t[1] - o[1]) || 1);
      g.beginPath();
      g.moveTo(...m);
      g.lineTo(m[0] + (t[0] - o[0]) * n, m[1] + (t[1] - o[1]) * n);
      g.stroke();
    }
  }
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(...m);
  g.lineTo(...q);
  g.stroke();
  if (app.mode !== 'render') {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(...q, 5, 0, 7);
    g.fill();
    g.lineWidth = 2;
    g.stroke();
  }
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.fillStyle = '#15803d';
  g.beginPath();
  g.arc(...m, 13, 0, 7);
  g.fill();
  g.stroke(); // the mic
  const [mx, my] = m;
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(mx - 2.8, my - 8, 5.6, 9, 2.8);
  g.fill();
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(mx, my - 1.5, 5, 0, Math.PI);
  g.moveTo(mx, my + 3.5);
  g.lineTo(mx, my + 7);
  g.moveTo(mx - 3, my + 7);
  g.lineTo(mx + 3, my + 7);
  g.stroke();
  g.font = "600 13px 'Segoe UI','Open Sans',sans-serif";
  g.textBaseline = 'middle';
  const tag = (t, x, y, col, left) => {
    g.textAlign = left ? 'right' : 'left';
    x += left ? -17 : 17;
    g.lineWidth = 4;
    g.strokeStyle = '#fff';
    g.strokeText(t, x, y);
    g.fillStyle = col;
    g.fillText(t, x, y);
  };
  const flip = m[0] < s[0];
  tag('Mic', m[0], m[1], '#15803d', flip);
  tag('Source', s[0], s[1] - 2, '#92400e', !flip);
}
function fit() {
  if (!edges.length) {
    V.s = 20;
    V.tx = V.ty = V.tz = 0;
    return redraw();
  }
  const c = cam();
  V.s = 1;
  V.tx = V.ty = V.tz = 0;
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  let a = 1e9,
    b = -1e9,
    d = 1e9,
    e = -1e9;
  edges.forEach((q) =>
    q.L.forEach((l) =>
      l.forEach((p) => {
        const [x, y] = proj(c, ...p);
        p.forEach((v, i) => {
          lo[i] = Math.min(lo[i], v);
          hi[i] = Math.max(hi[i], v);
        });
        a = Math.min(a, x);
        b = Math.max(b, x);
        d = Math.min(d, y);
        e = Math.max(e, y);
      }),
    ),
  );
  const mx = (a + b) / 2,
    my = (d + e) / 2,
    m = spot(mx, my);
  if (edgeOn()) {
    // turn about the middle of the design
    const { v } = sight(mx, my, 0),
      k = v.reduce((t, q, i) => t + q * ((lo[i] + hi[i]) / 2 - m[i]), 0);
    v.forEach((q, i) => (m[i] += q * k));
  }
  const room = app.full ? Math.max(110, V.H * (V.H > V.W ? 0.36 : 0.26)) : 110; // full screen: clear of the name in the corner
  V.s = Math.min((V.W - 50) / (b - a), (V.H - room) / (e - d), 60);
  V.tx = m[0];
  V.ty = m[1];
  V.tz = m[2];
  redraw();
}
// full screen: turn the space to the angle that fills the frame best
function fitBest() {
  if (V.H > V.W) V.pitch = 58;
  let best = V.yaw,
    top = 0;
  for (let y = 0; y < 360; y += 5) {
    V.yaw = y - 180;
    fit();
    if (V.s > top * 1.01) {
      top = V.s;
      best = V.yaw;
    }
  }
  V.yaw = best;
  fit();
}
new ResizeObserver(() => {
  const r = $('view').getBoundingClientRect();
  if (r.width < 10) return;
  const first = !V.ok || V.refit || Math.abs(r.width / V.W - 1) > 0.2;
  V.W = r.width;
  V.H = r.height;
  const d = Math.min(2, devicePixelRatio || 1);
  CX.forEach((g) => {
    g.canvas.width = V.W * d;
    g.canvas.height = V.H * d;
  });
  V.ok = 1;
  still = null; // resizing wipes the canvases
  V.refit = false;
  app.full ? fitBest() : first ? fit() : redraw();
}).observe($('view'));
export { V, geo, plane, cam, proj, floor, sight, spot, nudge, heights, land, trail, srcZ, micZ, level, lift, faceUnder, rebuild, redraw, here, handles, hpx, handleAt, pull, micAt, micTip, setCarry, draw, fit, fitBest };
