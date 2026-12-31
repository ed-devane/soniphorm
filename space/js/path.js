// The way actually walked: through the points of the route in order, bending round corners by itself to stay inside the walls.
import { K, RAD, Z } from './spaces.js';
import { levelled, tilted } from './height.js';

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
  const geo = K.compile(levelled(parts)),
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
// Where the floor drops away, or a wall has to be climbed, the way goes straight down or up, just clear of the edge. A point may
// have a third number: metres above the usual height over the floor there. The fourth is how far the floor has dropped since
// the start, all steps together. The two added up tell how far the way goes down or up, which counts like any other metres
function withFalls(parts, { pts, legs }) {
  if (!tilted(parts)) return { pts, legs };
  const G = K.compile(parts),
    out = [pts[0]],
    ol = [];
  let down = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      L = dist(a, b),
      at = (t) => [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L],
      floor = (t) => K.ear(G, ...at(t), 0.05),
      drops = [],
      n = L > 0.01 ? Math.ceil(L / 0.1) : 0,
      add = (t, h) => {
        out.push([...at(t), h, down]);
        ol.push(legs[i - 1]);
      };
    let z = n && floor(0);
    for (let k = 1; k <= n; k++) {
      const y = floor((L * k) / n);
      if (Math.abs(y - z) > 0.13) {
        // steeper than any slope can be: close in on the edge
        let lo = (L * (k - 1)) / n,
          hi = (L * k) / n,
          zl = z,
          zh = y;
        while (hi - lo > 1e-4) {
          const m = (lo + hi) / 2,
            zm = floor(m);
          if (Math.abs(zm - zl) > Math.abs(zh - zm)) {
            hi = m;
            zh = zm;
          } else {
            lo = m;
            zl = zm;
          }
        }
        if (Math.abs(zl - zh) > 0.05) drops.push({ lo, hi, h: zl - zh });
      }
      z = y;
    }
    drops.forEach(({ lo, hi, h }, k) => {
      if (h > 0) {
        // over the edge, then down
        const t = hi + Math.min(0.4, ((k + 1 < drops.length ? drops[k + 1].lo : L) - hi) / 2);
        add(lo, 0);
        down -= h;
        add(hi, h);
        add(t, h);
        add(t, 0);
      } else {
        const t = lo - Math.min(0.4, (lo - (k ? drops[k - 1].hi : 0)) / 2);
        add(t, 0);
        add(t, -h);
        add(lo, -h);
        down -= h;
        add(hi, 0);
      }
    });
    out.push([b[0], b[1], 0, down]);
    ol.push(legs[i - 1]);
  }
  return { pts: out, legs: ol };
}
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
    return withFalls(s.parts, { pts, legs });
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
      return { d, w: q.w, n, t: turn(q.t), c: [p.x + m[0] + n[0] * 0.05, p.y + m[1] + n[1] * 0.05] };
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
          .map(([, e]) => [p.x + e * (p.l / 2 - 0.05) * Math.cos(p.rot * RAD), p.y + e * (p.l / 2 - 0.05) * Math.sin(p.rot * RAD)])
      : [],
  );
function standing(s, p) {
  const geo = spaceOf(s.parts)[1].geo,
    solid = s.parts.filter((q) => q.type !== 'wall');
  // nothing closes the space in: only walls, or a wall standing outdoors
  if (!solid.length || s.parts.some((q) => q.type === 'wall' && !indoors(geo, [q.x, q.y]))) return p;
  const doors = doorways(solid),
    at = doors.find((q) => dist(q.c, p) < 0.4);
  if (at) return at.c; // dropped near a doorway it goes right into it
  const M = [...mouths(solid), ...doors.map((q) => [q.c[0] + q.n[0] * 0.13, q.c[1] + q.n[1] * 0.13])],
    through = (p) =>
      doors.some((q) => {
        const x = p[0] - q.c[0],
          y = p[1] - q.c[1];
        return Math.abs(x * q.n[0] + y * q.n[1]) < 0.36 && Math.abs(x * q.t[0] + y * q.t[1]) <= Math.max(0, q.w / 2 - 0.2);
      }),
    fine = (q) => roomy(geo, q) || through(q) || (!indoors(geo, q) && M.some((m) => dist(m, q) <= OUT + 0.01 && clear(geo, m, q)));
  if (fine(p)) return p;
  let best = null,
    least = Infinity;
  const offer = (q) => {
    if (dist(p, q) < least && fine(q)) {
      least = dist(p, q);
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
        w = [q.x + X * c - Y * n, q.y + X * n + Y * c];
      if (roomy(geo, w)) {
        offer(w);
        break;
      }
      if (!r) break;
    }
  }
  for (const m of M) {
    const d = dist(m, p),
      k = Math.min(1, OUT / d);
    offer([m[0] + (p[0] - m[0]) * k, m[1] + (p[1] - m[1]) * k]);
  }
  return best ? best.map((v) => Math.round(v * 100) / 100) : p;
}
// after the space has changed: bring in a mic or source that was left outside
function bringIn(s) {
  const geo = spaceOf(s.parts)[1].geo,
    settle = (p) => (indoors(geo, p) ? p : standing(s, p)); // close to a wall is fine here
  const a = settle(s.src);
  if (a !== s.src) {
    s.src = a;
    s.route[0] = [...a];
  }
  if (!s.carry) s.lis = settle(s.lis);
}
export { walk, walkPath, keepInside, standing, doorSpot, bringIn };
