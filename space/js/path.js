// The way actually walked: through the points of the route in order, bending round corners by itself to stay inside the walls.
import { K, RAD, Z } from './spaces.js';
import { levelled, tilted, onFloor, floorIn } from './height.js';
import { levelPaths } from './levels.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function clear(geo, a, b) {
  const m = dist(a, b);
  if (m < 1e-3) return true;
  const h = K.hit(geo, a[0], a[1], Z, (b[0] - a[0]) / m, (b[1] - a[1]) / m, 0);
  return !h || h.t > m - 1e-3;
}
const indoors = (geo, p) => K.inside(geo, p[0], p[1], Z) >= 0;
// can a person stand here, not half in the wall?
const roomy = (geo, p) => [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].every(([x, y]) => indoors(geo, [p[0] + x, p[1] + y]));
// shortest way from a to b past the given corners, or null
function shortest(see, a, b, corners) {
  const N = [a, b, ...corners],
    D = N.map(() => Infinity),
    from = N.map(() => -1),
    done = N.map(() => false);
  D[0] = 0;
  for (;;) {
    let i = -1;
    for (let j = 0; j < N.length; j++) if (!done[j] && D[j] < Infinity && (i < 0 || D[j] < D[i])) i = j;
    if (i < 0) return null;
    if (i === 1) break;
    done[i] = true;
    for (let j = 1; j < N.length; j++) {
      if (done[j] || D[i] + dist(N[i], N[j]) + 0.01 >= D[j]) continue; // the 0.01: fewer turns when two ways are as long
      const v = D[i] + see(N[i], N[j]) + 0.01;
      if (v < D[j]) {
        D[j] = v;
        from[j] = i;
      }
    }
  }
  const out = [];
  for (let i = 1; i >= 0; i = from[i]) out.unshift(N[i]);
  return out;
}
// how the space is walked. indoors, roomy: can a person be here; leg: the way from a to b, or null; trace: a straight piece of it
// with every change of height; foot: the point on the floor it belongs to
function space(parts) {
  if (tilted(parts) && parts.some((p) => p.type !== 'wall')) return levelPaths(parts, clear, shortest);
  const geo = K.compile(levelled(parts)),
    G = K.compile(parts),
    see = (a, b) => (clear(geo, a, b) ? dist(a, b) : Infinity),
    at = (gap) => K.edges(geo, Z, gap).filter((p) => gap < 0.1 || parts.some((q) => q.type === 'wall') || roomy(geo, p));
  let wide, tight;
  return {
    indoors: (p) => indoors(geo, p),
    roomy: (p) => roomy(geo, p),
    clear: (a, b) => clear(geo, a, b),
    foot: (p) => onFloor(G, p),
    trace: (a, b) => [a, b],
    leg: (a, b) =>
      clear(geo, a, b) ? [a, b] : shortest(see, a, b, (wide = wide || at(0.45))) || shortest(see, a, b, (tight = tight || at(0.03))),
  };
}
// the nearest place to p that can be walked to from a
function reach(sp, a, p) {
  if (sp.leg(a, p)) return p;
  for (let r = 0.25; r < 60; r += 0.25)
    for (let i = 0; i < 32; i++) {
      const q = [p[0] + r * Math.cos((i * Math.PI) / 16), p[1] + r * Math.sin((i * Math.PI) / 16), p[2]];
      if (sp.roomy(q) && sp.leg(a, q)) return q;
    }
  return null;
}
const seen = new Map();
const remember = (k, make) => {
  let v = seen.get(k);
  if (!v) {
    if (seen.size > 24) seen.clear();
    seen.set(k, (v = make()));
  }
  return v;
};
const feet = new Map();
const remember2 = (k, make) => {
  if (!feet.has(k)) {
    if (feet.size > 4000) feet.clear();
    feet.set(k, make());
  }
  return feet.get(k);
};
const spaceOf = (parts) => {
  const k = JSON.stringify(parts);
  return [k, remember(k, () => space(parts))];
};
// { pts, legs }: the corners walked through, and for each stretch which route point it sets out from
function walk(s) {
  const [k, sp] = spaceOf(s.parts);
  return remember(k + JSON.stringify(s.route), () => {
    const pts = [s.route[0]],
      legs = [];
    for (let i = 1; i < s.route.length; i++) {
      const a = pts[pts.length - 1],
        b = reach(sp, a, s.route[i]) || s.route[i],
        way = sp.leg(a, b) || [a, b];
      for (let k = 1; k < way.length; k++)
        for (const p of sp.trace(way[k - 1], way[k]).slice(1)) {
          pts.push(p);
          legs.push(i - 1);
        }
    }
    return { pts, legs };
  });
}
// metres on foot from a to b, or 0 when there is no way. Places are taken to the nearest half metre: this is asked for all the time
function onFoot(s, a, b) {
  const [k, sp] = spaceOf(s.parts),
    at = a.map((v) => Math.round((v || 0) * 2) / 2);
  return remember2(k + at + '|' + b, () => {
    const w = sp.leg(a, b);
    let m = 0;
    for (let i = 1; w && i < w.length; i++) sp.trace(w[i - 1], w[i]).forEach((q, j, Q) => j && (m += Math.hypot(...q.map((v, d) => (v || 0) - (Q[j - 1][d] || 0)))));
    return m;
  });
}
const walkPath = (s) => walk(s).pts;
// a route point dropped outside the walls slides to the nearest place inside
const keepInside = (s, i, p) => (i > 0 ? reach(spaceOf(s.parts)[1], s.route[0], p) || p : p);

// ---- where the mic and the source may stand: inside the space, or in the open air in front of an open end
const OUT = 20; // metres they may go out of an open end
// doorways in the space, as they are cut: c is the middle, t the way along the wall, n the way out
const doorways = (parts) =>
  parts.flatMap((p) =>
    (p.doors || []).flatMap((d) => {
      const q = K.doorAt(p, d);
      if (!q) return [];
      const c = Math.cos(p.rot * RAD),
        s = Math.sin(p.rot * RAD),
        turn = ([x, y]) => [x * c - y * s, x * s + y * c],
        n = turn(q.n),
        m = turn([q.x, q.y]);
      const at = [p.x + m[0] + n[0] * 0.05, p.y + m[1] + n[1] * 0.05];
      return { d, w: q.w, n, t: turn(q.t), c: [...at, floorIn(p, ...at)] };
    }),
  );
const doorSpot = (p, i) => {
  const q = doorways([{ ...p, doors: [p.doors[i]] }])[0];
  return q ? q.c : null;
};
// the middle of each open end, just inside it
const mouths = (parts) =>
  parts.flatMap((p) =>
    ['room', 'corridor', 'tunnel', 'wedge'].includes(p.type)
      ? [['near', -1], ['far', 1]]
          .filter(([k]) => (p.open || {})[k])
          .map(([, e]) => [p.x + e * (p.l / 2 - 0.05) * Math.cos(p.rot * RAD), p.y + e * (p.l / 2 - 0.05) * Math.sin(p.rot * RAD), (p.z || 0) + (e * (p.rise || 0)) / 2])
      : [],
  );
function standing(s, p) {
  const sp = spaceOf(s.parts)[1],
    { indoors, roomy, clear } = sp,
    near = (q) => p[2] === undefined || q[2] === undefined || Math.abs(q[2] - p[2]) < 1.5, // on the same floor
    solid = s.parts.filter((q) => q.type !== 'wall');
  // nothing closes the space in: only walls, or a wall standing outdoors
  if (!solid.length || s.parts.some((q) => q.type === 'wall' && !indoors([q.x, q.y, q.z || 0]))) return p;
  const doors = doorways(solid),
    at = doors.find((q) => dist(q.c, p) < 0.4 && near(q.c));
  if (at) return at.c; // dropped near a doorway it goes right into it
  const M = [...mouths(solid), ...doors.map((q) => [q.c[0] + q.n[0] * 0.13, q.c[1] + q.n[1] * 0.13, q.c[2]])],
    through = (p) =>
      doors.some((q) => {
        const x = p[0] - q.c[0],
          y = p[1] - q.c[1];
        return near(q.c) && Math.abs(x * q.n[0] + y * q.n[1]) < 0.36 && Math.abs(x * q.t[0] + y * q.t[1]) <= Math.max(0, q.w / 2 - 0.2);
      }),
    fine = (q) => roomy(q) || through(q) || (!indoors(q) && M.some((m) => dist(m, q) <= OUT + 0.01 && clear(m, q)));
  if (fine(p)) return p;
  let best = null,
    least = Infinity;
  const offer = (q) => {
    const d = dist(p, q) + (near(q) ? 0 : Math.abs(q[2] - p[2])); // rather on the same floor
    if (d < least && fine(q)) {
      least = d;
      best = q;
    }
  };
  for (const q of solid) {
    // the nearest place in this part: straight in from its edge
    const c = Math.cos(q.rot * RAD),
      n = Math.sin(q.rot * RAD),
      x = (p[0] - q.x) * c + (p[1] - q.y) * n,
      y = -(p[0] - q.x) * n + (p[1] - q.y) * c,
      round = q.type === 'round' || q.type === 'dome',
      lim = Math.max(0, q.l / 2 - 0.31),
      ax = round ? 0 : Math.max(-lim, Math.min(lim, x)), // heading for the middle, or for the middle line
      far = (round ? Math.hypot(x, y) : Math.abs(y)) || 1,
      ux = round ? x / far : 0,
      uy = y / far;
    for (let r = Math.min(far, Math.max(q.l, q.w) / 2); ; r = Math.max(0, r - 0.05)) {
      const X = ax + ux * r,
        Y = uy * r,
        w = [q.x + X * c - Y * n, q.y + X * n + Y * c, (q.z || 0) + ((q.rise || 0) * X) / q.l];
      if (roomy(w)) {
        offer(w);
        break;
      }
      if (!r) break;
    }
  }
  for (const m of M) {
    const d = dist(m, p),
      k = Math.min(1, OUT / d);
    offer([m[0] + (p[0] - m[0]) * k, m[1] + (p[1] - m[1]) * k, m[2]]);
  }
  return best ? best.map((v) => Math.round(v * 100) / 100) : p;
}
// after the space has changed: bring in a mic or source that was left outside, and put every point on its floor
function bringIn(s) {
  const sp = spaceOf(s.parts)[1],
    settle = (p) => sp.foot(sp.indoors(p) ? p : standing(s, p)); // close to a wall is fine here
  s.src = settle(s.src);
  s.route = [[...s.src], ...s.route.slice(1).map(sp.foot)];
  s.lis = s.carry ? sp.foot(s.lis) : settle(s.lis);
}
export { onFoot, walk, walkPath, keepInside, standing, doorSpot, bringIn };
