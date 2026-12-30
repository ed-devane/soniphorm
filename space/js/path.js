// The way actually walked: through the points of the route in order, bending round corners by itself to stay inside the walls.
import { K, Z } from './spaces.js';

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
function shortest(geo, a, b, corners) {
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
      const v = D[i] + dist(N[i], N[j]) + 0.01; // fewer turns when two ways are as long
      if (!done[j] && v < D[j] && clear(geo, N[i], N[j])) {
        D[j] = v;
        from[j] = i;
      }
    }
  }
  const out = [];
  for (let i = 1; i >= 0; i = from[i]) out.unshift(N[i]);
  return out;
}
function space(parts) {
  const geo = K.compile(parts),
    at = (gap) => K.edges(geo, Z, gap).filter((p) => gap < 0.1 || parts.some((q) => q.type === 'wall') || roomy(geo, p));
  let wide, tight;
  return {
    geo,
    leg: (a, b) =>
      clear(geo, a, b) ? [a, b] : shortest(geo, a, b, (wide = wide || at(0.45))) || shortest(geo, a, b, (tight = tight || at(0.03))),
  };
}
// the nearest place to p that can be walked to from a
function reach(sp, a, p) {
  if (sp.leg(a, p)) return p;
  for (let r = 0.25; r < 60; r += 0.25)
    for (let i = 0; i < 32; i++) {
      const q = [p[0] + r * Math.cos((i * Math.PI) / 16), p[1] + r * Math.sin((i * Math.PI) / 16)];
      if (roomy(sp.geo, q) && sp.leg(a, q)) return q;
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
        b = reach(sp, a, s.route[i]) || s.route[i];
      for (const p of (sp.leg(a, b) || [a, b]).slice(1)) {
        pts.push(p);
        legs.push(i - 1);
      }
    }
    return { pts, legs };
  });
}
const walkPath = (s) => walk(s).pts;
// a route point dropped outside the walls slides to the nearest place inside
const keepInside = (s, i, p) => (i > 0 ? reach(spaceOf(s.parts)[1], s.route[0], p) || p : p);
export { walk, walkPath, keepInside };
