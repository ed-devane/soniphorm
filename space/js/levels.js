// Walking in a space with floors at different heights, some above others: tunnels under rooms, shafts between them.
// A place is x, y and one of the open spaces above each other there. Two places next to each other connect where their spaces
// share an opening. Where the floor drops away, or has to be climbed, the way goes straight down or up, just clear of the edge.
import { K, RAD, Z } from './spaces.js';
import { levelled, onFloor } from './height.js';

const STEP = 0.1, // metres between the places looked at along a line
  OPEN = 0.4; // the least height of an opening to go through
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const share = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]);

// which parts open into each other, as groups. The open air is group -1's partner: parts with an open end or a doorway reach it
function groups(parts) {
  const one = parts.map((p) => (p.type === 'wall' ? null : K.compile([p]))),
    up = [...parts.keys(), parts.length],
    top = (i) => (up[i] === i ? i : (up[i] = top(up[i]))),
    R = parts.map((p) => Math.hypot(p.l, p.w) / 2 + 1);
  const meet = (i, j) => {
    const [a, b] = [parts[i], parts[j]];
    if (dist([a.x, a.y], [b.x, b.y]) > R[i] + R[j]) return false;
    // look over the smaller one, finely enough to find a doorway
    const [s, S, T] = a.l * a.w < b.l * b.w ? [a, one[i], one[j]] : [b, one[j], one[i]],
      c = Math.cos(s.rot * RAD),
      n = Math.sin(s.rot * RAD),
      L = s.l / 2 + 0.6,
      W = s.w / 2 + 0.6,
      d = Math.max(0.12, Math.sqrt((4 * L * W) / 40000));
    for (let x = -L; x <= L; x += d)
      for (let y = -W; y <= W; y += d) {
        const X = s.x + x * c - y * n,
          Y = s.y + x * n + y * c,
          t = K.levels(T, X, Y);
        if (t.length && K.levels(S, X, Y).some((q) => t.some((r) => share(q, r) > 0.02))) return true; // a hole in a floor needs no height
      }
    return false;
  };
  for (let i = 0; i < parts.length; i++) {
    if (!one[i]) continue;
    if (Object.values(parts[i].open || {}).some(Boolean) || (parts[i].doors || []).length) up[top(i)] = top(parts.length);
    for (let j = 0; j < i; j++) if (one[j] && top(i) !== top(j) && meet(i, j)) up[top(i)] = top(j);
  }
  return {
    of: (G, p) => {
      const v = K.span(G, p[0], p[1], p[2]),
        i = v ? K.inside(G, p[0], p[1], Math.max(v[0] + 0.05, Math.min(p[2] === undefined ? v[0] : p[2] + 0.05, v[1] - 0.01))) : -1;
      return top(i < 0 ? parts.length : i);
    },
  };
}
function levelPaths(parts, flatClear, shortest) {
  const G = K.compile(parts),
    solid = parts.filter((p) => p.type !== 'wall'),
    walls = parts.filter((p) => p.type === 'wall'),
    flat = K.compile(levelled(solid)),
    group = groups(parts),
    at = (x, y) => {
      const L = K.levels(G, x, y);
      return L.length ? L : [[K.ground(G, x, y), 1e4]];
    },
    near = (L, z) => {
      if (z === undefined) return L[0];
      const off = (q) => Math.max(0, q[0] - z, z - q[1]);
      return L.reduce((p, q) => (off(q) < off(p) ? q : p));
    },
    indoors = (p) => !!K.span(G, p[0], p[1]),
    roomy = (p) => {
      const v = K.span(G, p[0], p[1], p[2]);
      return !!v && [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].every(([x, y]) => K.levels(G, p[0] + x, p[1] + y).some((q) => share(q, v) >= OPEN));
    };
  // the floors walked over in a straight line from a to b, every STEP or so, with the least climbing. Null when there is no way
  function track(a, b) {
    const L = dist(a, b),
      n = Math.max(1, Math.ceil(L / STEP)),
      P = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
      rows = [[{ v: near(at(a[0], a[1]), a[2]), c: 0, up: null }]];
    for (let k = 1; k <= n; k++) {
      const row = [];
      for (const v of at(...P(k / n))) {
        let best = null;
        for (const q of rows[k - 1]) {
          if (share(q.v, v) < OPEN) continue;
          const c = q.c + Math.abs(q.v[0] - v[0]);
          if (!best || c < best.c) best = { v, c, up: q };
        }
        if (best) row.push(best);
      }
      if (!row.length) return null;
      rows.push(row);
    }
    const goal = near(at(b[0], b[1]), b[2]),
      end = rows[n].find((q) => Math.abs(q.v[0] - goal[0]) < 1e-6);
    if (!end) return null;
    const way = [];
    for (let q = end; q; q = q.up) way.unshift(q.v);
    const z = way.map((v) => v[0]);
    for (const w of walls) {
      // a single wall stands in the way only on its own floor
      const c = Math.cos(w.rot * RAD),
        s = Math.sin(w.rot * RAD),
        f = (p) => -(p[0] - w.x) * s + (p[1] - w.y) * c,
        u = f(a) / (f(a) - f(b));
      if (!(u >= 0 && u <= 1)) continue;
      const p = P(u),
        h = z[Math.round(u * n)] + Z - (w.z || 0);
      if (Math.abs((p[0] - w.x) * c + (p[1] - w.y) * s) < w.l / 2 && h > 0 && h < w.h) return null;
    }
    return { way, z, n, L, P, cost: L + end.c };
  }
  const see = (a, b) => {
    if (!flatClear(flat, a, b)) return Infinity; // shut off even in plan
    const t = track(a, b);
    return t ? t.cost : Infinity;
  };
  const corners = (gap) => K.edges(G, Z, gap).filter((p) => gap < 0.1 || walls.length || roomy(p));
  let wide, tight;
  // a straight piece of the way with a point at every change of slope and the drops as they are walked
  function trace(a, b) {
    const T = track(a, b);
    if (!T || T.L < 0.01) return [a, b];
    const { way, z, n, L, P } = T,
      // the floor between looked-at places k and k + 1: of the space that opens into both
      floor = (t, k) => at(...P(t / L)).reduce((m, v) => {
          const e = Math.min(share(v, way[k]), share(v, way[k + 1]));
          return e > m[0] ? [e, v[0]] : m;
        }, [-Infinity, z[k]])[1],
      zAt = (t) => {
        const k = Math.min(n - 1, Math.floor((t / L) * n));
        return floor(t, k);
      },
      drops = [];
    for (let k = 1; k <= n; k++) {
      if (Math.abs(z[k] - z[k - 1]) < 0.13) continue; // no more than a slope
      let lo = (L * (k - 1)) / n,
        hi = (L * k) / n,
        zl = z[k - 1],
        zh = z[k];
      while (hi - lo > 1e-4) {
        const m = (lo + hi) / 2,
          zm = floor(m, k - 1);
        if (Math.abs(zm - zl) > Math.abs(zh - zm)) {
          hi = m;
          zh = zm;
        } else {
          lo = m;
          zl = zm;
        }
      }
      if (Math.abs(zl - zh) > 0.05) drops.push({ lo, hi, zl, zh });
    }
    const out = [],
      put = (t, h) => out.push([...P(t / L), h]),
      // the floor from t0 to t1, with as few points as describe it to a few centimetres
      run = (t0, t1) => {
        const Q = [[t0, zAt(t0)]];
        for (let k = Math.ceil((t0 / L) * n + 0.01); (k * L) / n < t1 - 0.001; k++) Q.push([(k * L) / n, z[k]]);
        Q.push([t1, zAt(t1)]);
        const thin = (i, j) => {
          let far = 0.03,
            m = -1;
          for (let k = i + 1; k < j; k++) {
            const e = Math.abs(Q[k][1] - Q[i][1] - ((Q[j][1] - Q[i][1]) * (Q[k][0] - Q[i][0])) / (Q[j][0] - Q[i][0]));
            if (e > far) {
              far = e;
              m = k;
            }
          }
          return m < 0 ? [Q[j]] : [...thin(i, m), ...thin(m, j)];
        };
        [Q[0], ...thin(0, Q.length - 1)].forEach((q) => put(...q));
      };
    let from = 0;
    drops.forEach((d, k) => {
      const down = d.zh < d.zl;
      if (down) {
        // over the edge, then down
        const t = d.hi + Math.min(0.4, ((k + 1 < drops.length ? drops[k + 1].lo : L) - d.hi) / 2);
        run(from, Math.max(from, d.lo));
        put(t, d.zl);
        from = t;
      } else {
        const t = Math.max(from, d.lo - Math.min(0.4, (d.lo - (k ? drops[k - 1].hi : 0)) / 2));
        run(from, t);
        put(t, d.zh);
        from = d.hi;
      }
    });
    run(from, L);
    return out;
  }
  return {
    indoors,
    roomy,
    clear: (a, b) => see(a, b) < Infinity,
    foot: (p) => onFloor(G, p),
    trace,
    leg: (a, b) =>
      group.of(G, a) !== group.of(G, b)
        ? null
        : see(a, b) < Infinity
          ? [a, b]
          : shortest(see, a, b, (wide = wide || corners(0.45))) || shortest(see, a, b, (tight = tight || corners(0.03))),
  };
}
export { levelPaths };
