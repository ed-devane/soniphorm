/* Acoustic Space Explorer: acoustic core. Shared by the page (drawing), the workers (sound) and the tests.
   Every space is a union of solid shapes. Where shapes overlap they open into each other.
   A ray leaves the union only through a surface (it reflects) or an open face (it is gone). */
const Core = (() => {
  const C = 343,
    NB = 5,
    RAD = Math.PI / 180;
  const BANDS = ['125', '500', '2k', '4k', '8k'];
  const AIR = [0.0004, 0.002, 0.009, 0.024, 0.09]; // dB per metre
  // Absorption at 125, 500, 2k, 4k Hz: typical textbook values. 8k is extended from 4k.
  const MATS = {
    concrete: { n: 'Concrete', a: [0.01, 0.02, 0.02, 0.03, 0.04], s: 0.1 },
    brick: { n: 'Brick', a: [0.03, 0.03, 0.05, 0.07, 0.09], s: 0.2 },
    timber: { n: 'Timber', a: [0.15, 0.1, 0.07, 0.07, 0.08], s: 0.15 },
    stone: { n: 'Rubble', a: [0.05, 0.07, 0.1, 0.13, 0.16], s: 0.6 },
    earth: { n: 'Earth', a: [0.06, 0.08, 0.11, 0.15, 0.2], s: 0.5 }, // dug and trodden hard, an estimate. Loose soil takes about half of the sound at each bounce
    carpet: { n: 'Carpet', a: [0.02, 0.14, 0.6, 0.65, 0.7], s: 0.3 },
    curtain: { n: 'Curtain', a: [0.14, 0.55, 0.7, 0.65, 0.65], s: 0.4 },
    metal: { n: 'Metal', a: [0.04, 0.02, 0.02, 0.02, 0.02], s: 0.03 },
    padded: { n: 'Padding', a: [0.6, 0.85, 0.95, 0.96, 0.96], s: 0.3 }, // thick studio absorbers
    dead: { n: 'No echo', a: [0.9999, 0.9999, 0.9999, 0.9999, 0.9999], s: 0.01 }, // only the direct sound is left
  };
  // ---- geometry: a part becomes convex cells: box bounds + optional quadric + optional planes
  // faces: 0 near end, 1 far end, 2/3 sides, 4 floor, 5 ceiling, 6 curve, 7+ planes
  function cells(p) {
    const l = p.l / 2,
      w = p.w / 2,
      h = p.h,
      B = 1e4;
    if (p.type === 'wall') return [];
    if (p.type === 'round') {
      const c = [{ b: [-B, B, -B, B, 0, h], q: [0, 0, 0, 1 / l, 1 / l, 0] }];
      if (p.cap > 0.05) c.push({ b: [-B, B, -B, B, h, B], q: [0, 0, h, 1 / l, 1 / l, 1 / p.cap] });
      return c;
    }
    if (p.type === 'dome') return [{ b: [-B, B, -B, B, 0, B], q: [0, 0, 0, 1 / l, 1 / l, 1 / h] }];
    if (p.type === 'tunnel') {
      const rise = Math.min(w, h * 0.7),
        s = h - rise;
      return [{ b: [-l, l, -w, w, 0, s] }, { b: [-l, l, -B, B, s, B], q: [0, 0, s, 0, 1 / w, 1 / rise] }];
    }
    if (p.type === 'wedge') {
      // narrow end at -l (width w2), wide end at +l
      const k = (p.w - p.w2) / 2 / p.l,
        m = Math.hypot(1, k),
        c = (p.w + p.w2) / 4;
      return [
        {
          b: [-l, l, -B, B, 0, h],
          p: [
            [-k / m, 1 / m, 0, c / m],
            [-k / m, -1 / m, 0, c / m],
          ],
        },
      ];
    }
    const r = Math.min(p.r || 0, l, w);
    if (r < 0.03) return [{ b: [-l, l, -w, w, 0, h] }];
    const c = [];
    if (l - r > 0.001) c.push({ b: [-l + r, l - r, -w, w, 0, h] });
    if (w - r > 0.001) c.push({ b: [-l, l, -w + r, w - r, 0, h] });
    for (const sx of l - r > 0.001 ? [-1, 1] : [0])
      for (const sy of w - r > 0.001 ? [-1, 1] : [0])
        c.push({ b: [-B, B, -B, B, 0, h], q: [sx * (l - r), sy * (w - r), 0, 1 / r, 1 / r, 0] });
    return c;
  }
  // ---- doorways. A part may have doors: [{ s: which wall, u: place along it from -1 to 1, a: degrees round a round part, w, h }]
  // the straight walls of a part in plan: middle, outward normal n, direction along it t, half its length
  function sides(p) {
    const l = p.l / 2,
      w = p.w / 2,
      v = p.type === 'wedge' ? p.w2 / 2 : w,
      m = Math.hypot(p.l, w - v),
      tx = p.l / m,
      ty = (w - v) / m;
    return {
      near: { c: [-l, 0], n: [-1, 0], t: [0, 1], half: v },
      far: { c: [l, 0], n: [1, 0], t: [0, 1], half: w },
      left: { c: [0, (w + v) / 2], n: [-ty, tx], t: [tx, ty], half: m / 2 },
      right: { c: [0, -(w + v) / 2], n: [-ty, -tx], t: [tx, -ty], half: m / 2 },
    };
  }
  // the place on the walls of a part nearest to X, Y (in its own plan), for something w metres wide. only: stay on this wall
  function nearWall(p, X, Y, w, only, exact) {
    if (p.type === 'round' || p.type === 'dome') return { a: (Math.round(Math.atan2(Y, X) / RAD) + 360) % 360 };
    let best = Infinity,
      at = null;
    for (const [s, S] of Object.entries(sides(p))) {
      if (S.half < 0.45 || (only && s !== only)) continue;
      const dx = X - S.c[0],
        dy = Y - S.c[1],
        u = dx * S.t[0] + dy * S.t[1],
        m = Math.hypot(dx * S.n[0] + dy * S.n[1], Math.max(0, Math.abs(u) - S.half));
      if (m < best) {
        best = m;
        const v = Math.max(-1, Math.min(1, u / Math.max(0.1, S.half - w / 2)));
        at = { s, u: !exact && Math.abs(v) < 0.05 ? 0 : v }; // settles in the middle
      }
    }
    return at;
  }
  const THICK = 0.2; // metres the passage sticks out of the wall
  // where a doorway is and the size it really gets, or null when its wall is too short.
  // on(u, z): the point of the wall's surface u metres along from its middle, at height z
  function doorAt(p, d) {
    const l = p.l / 2,
      root = (v) => Math.sqrt(Math.max(0, v));
    let c = [0, 0],
      n,
      t,
      w,
      h = Math.min(d.h, p.h),
      depth = () => 0,
      over = 0;
    if (p.type === 'wall') return null;
    if (p.type === 'round' || p.type === 'dome') {
      const a = (d.a || 0) * RAD,
        R = p.type === 'dome' ? (z) => l * root(1 - (z / p.h) ** 2) : () => l;
      if (p.type === 'dome') h = Math.min(h, p.h * 0.8);
      n = [Math.cos(a), Math.sin(a)];
      t = [-n[1], n[0]];
      w = Math.min(d.w, 1.3 * R(h));
      depth = (u, z) => root(R(z) ** 2 - u * u);
    } else {
      const S = sides(p)[d.s];
      if (!S || S.half < 0.45) return null;
      let most = Infinity;
      if (p.type === 'tunnel') {
        const half = p.w / 2,
          rise = Math.min(half, p.h * 0.7),
          s0 = p.h - rise,
          y = (z) => (z <= s0 ? half : half * root(1 - ((z - s0) / rise) ** 2));
        h = Math.min(h, s0 + rise * 0.8);
        if (d.s === 'near' || d.s === 'far') most = 2 * y(h);
        else depth = (u, z) => y(z) - half;
      }
      const r = p.type === 'tunnel' || p.type === 'wedge' ? 0 : Math.min(p.r || 0, l, p.w / 2),
        flat = Math.max(0.4, S.half - r);
      w = Math.min(d.w, 2 * flat - 0.1, most);
      const off = Math.max(-1, Math.min(1, d.u || 0)) * Math.max(0, flat - w / 2 - 0.05);
      n = S.n;
      t = S.t;
      c = [S.c[0] + t[0] * off, S.c[1] + t[1] * off];
      const past = Math.abs(off) + w / 2 - (S.half - r);
      if (past > 0 && r > 0) over = r - root(r * r - past * past); // reaches into a rounded corner
    }
    const d0 = depth(0, 0);
    return {
      x: c[0] + n[0] * d0,
      y: c[1] + n[1] * d0,
      n,
      t,
      w,
      h,
      deep: d0 - depth(w / 2, h) + over + 0.1,
      on: (u, z) => {
        const k = depth(u, z);
        return [c[0] + n[0] * k + t[0] * u, c[1] + n[1] * k + t[1] * u, z];
      },
    };
  }
  // the floor of a part as a plane: height z at x, y, climbing gx and gy metres a metre. p.z: height at its middle,
  // p.rise: how much higher the far end is than the near one. Walls stay upright, so a slope is a skew, not a turn
  function lean(p) {
    const k = (p.rise || 0) / p.l,
      a = p.rot * RAD;
    return p.floor || { x: p.x, y: p.y, z: p.z || 0, gx: k * Math.cos(a), gy: k * Math.sin(a) };
  }
  const floorOf = (P, x, y) => P.z0 + P.gx * (x - P.x) + P.gy * (y - P.y);
  // each doorway becomes a short passage through the wall, open at its outer end. own: the part it belongs to
  const passages = (parts) =>
    parts.flatMap((p, own) =>
      (p.doors || []).flatMap((d) => {
        const q = doorAt(p, d);
        if (!q) return [];
        const c = Math.cos(p.rot * RAD),
          s = Math.sin(p.rot * RAD),
          k = (THICK - q.deep) / 2,
          x = q.x + q.n[0] * k,
          y = q.y + q.n[1] * k;
        return {
          type: 'door',
          own,
          x: p.x + x * c - y * s,
          y: p.y + x * s + y * c,
          rot: p.rot + Math.atan2(q.n[1], q.n[0]) / RAD,
          l: THICK + q.deep,
          w: q.w,
          h: q.h,
          mat: p.mat,
          rough: p.rough,
          open: { far: true },
          floor: lean(p), // the same floor as its part, carried on through the wall
        };
      }),
    );
  function compile(parts) {
    const S = { P: [], n: 0 };
    let base = 0;
    [...parts, ...passages(parts)].forEach((p, i) => {
      const a = p.rot * RAD,
        fl = lean(p),
        m = MATS[p.mat],
        open = p.open || {};
      const o = {
        p,
        i,
        x: p.x,
        y: p.y,
        z0: fl.z + fl.gx * (p.x - fl.x) + fl.gy * (p.y - fl.y),
        gx: fl.gx,
        gy: fl.gy,
        c: Math.cos(a),
        s: Math.sin(a),
        cells: cells(p),
        base,
        wall: p.type === 'wall',
        door: p.type === 'door',
        own: p.type === 'door' ? p.own : i, // which part of the design this belongs to
        l: p.l / 2,
        h: p.h,
        R: Math.hypot(p.l / 2, (p.type === 'round' || p.type === 'dome' ? p.l : p.w) / 2, 0) + 0.01,
        refl: m.a.map((x) => 1 - x),
        scat: p.rough,
        open: [!!open.near, !!open.far, false, false, false, !!open.top],
      };
      base += Math.max(1, o.cells.length);
      S.P.push(o);
      S.n += o.cells.length;
    });
    const n = S.n + 1;
    S.ti = new Float64Array(n);
    S.to = new Float64Array(n);
    S.fi = new Int16Array(n);
    S.fo = new Int16Array(n);
    S.pi = new Int16Array(n);
    S.ci = new Int16Array(n);
    S.h = { t: 0, nx: 0, ny: 0, nz: 0, part: null, face: 0, key: 0, curved: false };
    return S;
  }
  const QN = { t0: 0, t1: 0 };
  function gather(S, ox, oy, wz, dx, dy, dw) {
    // fills interval lists, returns count
    let n = 0;
    const { ti, to, fi, fo, pi, ci } = S;
    for (const P of S.P) {
      if (P.wall) continue;
      const ex = ox - P.x,
        ey = oy - P.y,
        hh = dx * dx + dy * dy,
        bb = ex * dx + ey * dy,
        cc = ex * ex + ey * ey - P.R * P.R;
      if (hh < 1e-12 ? cc > 0 : (cc > 0 && bb > 0) || bb * bb < hh * cc) continue;
      const x = ex * P.c + ey * P.s,
        y = -ex * P.s + ey * P.c,
        u = dx * P.c + dy * P.s,
        v = -dx * P.s + dy * P.c,
        oz = wz - P.z0 - P.gx * ex - P.gy * ey, // heights above this part's own floor
        dz = dw - P.gx * dx - P.gy * dy;
      for (let k = 0; k < P.cells.length; k++) {
        const c = P.cells[k],
          b = c.b;
        let a = -1e9,
          z = 1e9,
          fa = 0,
          fz = 0,
          t0,
          t1;
        if (Math.abs(u) < 1e-12) {
          if (x < b[0] || x > b[1]) continue;
        } else {
          t0 = (b[0] - x) / u;
          t1 = (b[1] - x) / u;
          if (u > 0) {
            if (t0 > a) {
              a = t0;
              fa = 0;
            }
            if (t1 < z) {
              z = t1;
              fz = 1;
            }
          } else {
            if (t1 > a) {
              a = t1;
              fa = 1;
            }
            if (t0 < z) {
              z = t0;
              fz = 0;
            }
          }
        }
        if (Math.abs(v) < 1e-12) {
          if (y < b[2] || y > b[3]) continue;
        } else {
          t0 = (b[2] - y) / v;
          t1 = (b[3] - y) / v;
          if (v > 0) {
            if (t0 > a) {
              a = t0;
              fa = 2;
            }
            if (t1 < z) {
              z = t1;
              fz = 3;
            }
          } else {
            if (t1 > a) {
              a = t1;
              fa = 3;
            }
            if (t0 < z) {
              z = t0;
              fz = 2;
            }
          }
        }
        if (Math.abs(dz) < 1e-12) {
          if (oz < b[4] || oz > b[5]) continue;
        } else {
          t0 = (b[4] - oz) / dz;
          t1 = (b[5] - oz) / dz;
          if (dz > 0) {
            if (t0 > a) {
              a = t0;
              fa = 4;
            }
            if (t1 < z) {
              z = t1;
              fz = 5;
            }
          } else {
            if (t1 > a) {
              a = t1;
              fa = 5;
            }
            if (t0 < z) {
              z = t0;
              fz = 4;
            }
          }
        }
        if (a >= z) continue;
        const q = c.q;
        if (q) {
          const X = (x - q[0]) * q[3],
            Y = (y - q[1]) * q[4],
            Z = (oz - q[2]) * q[5],
            U = u * q[3],
            V = v * q[4],
            W = dz * q[5];
          const A = U * U + V * V + W * W,
            Bq = X * U + Y * V + Z * W,
            Cq = X * X + Y * Y + Z * Z - 1;
          if (A < 1e-14) {
            if (Cq > 0) continue;
          } else {
            const D = Bq * Bq - A * Cq;
            if (D <= 0) continue;
            const s = Math.sqrt(D);
            t0 = (-Bq - s) / A;
            t1 = (-Bq + s) / A;
            if (t0 > a) {
              a = t0;
              fa = 6;
            }
            if (t1 < z) {
              z = t1;
              fz = 6;
            }
          }
        }
        if (c.p) {
          let bad = false;
          for (let j = 0; j < c.p.length; j++) {
            const g = c.p[j],
              e = g[3] - (g[0] * x + g[1] * y + g[2] * oz),
              f = g[0] * u + g[1] * v + g[2] * dz;
            if (Math.abs(f) < 1e-12) {
              if (e < 0) {
                bad = true;
                break;
              }
            } else {
              const t = e / f;
              if (f > 0) {
                if (t < z) {
                  z = t;
                  fz = 7 + j;
                }
              } else if (t > a) {
                a = t;
                fa = 7 + j;
              }
            }
          }
          if (bad) continue;
        }
        if (z - a < 1e-7 || z < 0) continue;
        ti[n] = a;
        to[n] = z;
        fi[n] = fa;
        fo[n] = fz;
        pi[n] = P.i;
        ci[n] = k;
        n++;
      }
    }
    return n;
  }
  function hit(S, ox, oy, oz, dx, dy, dz) {
    const n = gather(S, ox, oy, oz, dx, dy, dz),
      { ti, to, fi, fo, pi, ci, h } = S;
    let cur = 1e-7,
      inside = false,
      last = -1,
      got = -1,
      face = 0,
      T = Infinity;
    for (let g = 0; g < 200; g++) {
      let best = cur + 1e-6,
        bi = -1;
      for (let i = 0; i < n; i++)
        if (ti[i] <= cur + 1e-6 && to[i] > best) {
          best = to[i];
          bi = i;
        }
      if (bi >= 0) {
        inside = true;
        cur = best;
        last = bi;
        continue;
      }
      if (inside) {
        inside = false;
        if (S.P[pi[last]].open[fo[last]]) continue;
        got = last;
        face = fo[last];
        T = cur;
        break;
      }
      let e = Infinity,
        ei = -1;
      for (let i = 0; i < n; i++)
        if (ti[i] > cur && ti[i] < e) {
          e = ti[i];
          ei = i;
        }
      if (ei < 0) break;
      if (S.P[pi[ei]].open[fi[ei]]) {
        cur = e;
        continue;
      }
      got = ei;
      face = fi[ei];
      T = e;
      break;
    }
    let wall = null;
    for (const P of S.P)
      if (P.wall) {
        const ex = ox - P.x,
          ey = oy - P.y,
          y = -ex * P.s + ey * P.c,
          v = -dx * P.s + dy * P.c;
        if (Math.abs(v) < 1e-12) continue;
        const t = -y / v;
        if (t < 1e-7 || t >= T) continue;
        const x = ex * P.c + ey * P.s + t * (dx * P.c + dy * P.s),
          z = oz + t * dz - P.z0;
        if (x < -P.l || x > P.l || z < 0 || z > P.h) continue;
        T = t;
        wall = P;
      }
    if (T === Infinity) return null;
    h.t = T;
    if (wall) {
      h.nx = -wall.s;
      h.ny = wall.c;
      h.nz = 0;
      h.part = wall;
      h.face = 2;
      h.key = wall.base * 16 + 2;
      h.curved = false;
    } else {
      const P = S.P[pi[got]],
        c = P.cells[ci[got]];
      let a = 0,
        b = 0,
        z = 0;
      if (face < 2) a = 1;
      else if (face < 4) b = 1;
      else if (face < 6) z = 1;
      else if (face === 6) {
        const q = c.q,
          ex = ox + T * dx - P.x,
          ey = oy + T * dy - P.y;
        a = (ex * P.c + ey * P.s - q[0]) * q[3] * q[3];
        b = (-ex * P.s + ey * P.c - q[1]) * q[4] * q[4];
        z = (oz + T * dz - floorOf(P, ox + T * dx, oy + T * dy) - q[2]) * q[5] * q[5];
        const m = Math.hypot(a, b, z) || 1;
        a /= m;
        b /= m;
        z /= m;
      } else {
        const g = c.p[face - 7];
        a = g[0];
        b = g[1];
        z = g[2];
      }
      h.nx = a * P.c - b * P.s - z * P.gx;
      h.ny = a * P.s + b * P.c - z * P.gy;
      h.nz = z;
      if (P.gx || P.gy) {
        const m = Math.hypot(h.nx, h.ny, z);
        h.nx /= m;
        h.ny /= m;
        h.nz /= m;
      }
      h.part = P;
      h.face = face;
      h.curved = face === 6;
      // the same flat plane split over two cells of a rounded box is one surface
      h.key = face >= 6 ? (P.base + ci[got]) * 16 + face : P.base * 16 + face;
    }
    if (h.nx * dx + h.ny * dy + h.nz * dz > 0) {
      h.nx = -h.nx;
      h.ny = -h.ny;
      h.nz = -h.nz;
    }
    return h;
  }
  function inside(S, x, y, wz, skip, doors) {
    // which part holds this point. skip: leave this part out; doors: but not its doorways
    for (const P of S.P) {
      if (P.wall || (P.own === skip && !(doors && P.door))) continue;
      const ex = x - P.x,
        ey = y - P.y,
        X = ex * P.c + ey * P.s,
        Y = -ex * P.s + ey * P.c,
        z = wz - floorOf(P, x, y);
      for (const c of P.cells) {
        const b = c.b,
          q = c.q;
        if (X < b[0] || X > b[1] || Y < b[2] || Y > b[3] || z < b[4] || z > b[5]) continue;
        if (q && ((X - q[0]) * q[3]) ** 2 + ((Y - q[1]) * q[4]) ** 2 + ((z - q[2]) * q[5]) ** 2 > 1) continue;
        if (c.p && c.p.some((g) => g[0] * X + g[1] * Y + g[2] * z > g[3])) continue;
        return P.own;
      }
    }
    return -1;
  }
  // the open spaces above one another at x, y, lowest first: [floor, ceiling] of each. Parts that overlap make one space
  function levels(S, x, y) {
    const n = gather(S, x, y, -1e4, 0, 0, 1),
      A = [],
      out = [];
    for (let i = 0; i < n; i++) A.push([S.ti[i], S.to[i]]);
    A.sort((p, q) => p[0] - q[0]);
    for (const q of A) {
      const l = out[out.length - 1];
      if (l && q[0] <= l[1] + 1e-6) l[1] = Math.max(l[1], q[1]);
      else out.push(q);
    }
    for (const q of out) {
      q[0] -= 1e4;
      q[1] -= 1e4;
    }
    return out;
  }
  // the one of them nearest to height near; without it the lowest. Null outside
  function span(S, x, y, near) {
    const L = levels(S, x, y);
    if (!L.length) return null;
    if (near === undefined || L.length === 1) return L[0];
    const off = (q) => Math.max(0, q[0] - near, near - q[1]);
    return L.reduce((p, q) => (off(q) < off(p) ? q : p));
  }
  // the ground out in the open: level with the nearest part
  function ground(S, x, y) {
    let best = Infinity,
      z = 0;
    for (const P of S.P) {
      if (P.wall && S.P.some((q) => !q.wall)) continue;
      const ex = x - P.x,
        ey = y - P.y,
        rd = P.p.type === 'round' || P.p.type === 'dome',
        w = P.p.w / 2,
        X = ex * P.c + ey * P.s,
        Y = -ex * P.s + ey * P.c,
        k = rd ? Math.min(1, P.l / (Math.hypot(X, Y) || 1)) : 0,
        a = rd ? X * k : Math.max(-P.l, Math.min(P.l, X)),
        b = rd ? Y * k : Math.max(-w, Math.min(w, Y)),
        d = Math.hypot(X - a, Y - b);
      if (d < best - 1e-6) {
        best = d;
        z = floorOf(P, P.x + a * P.c - b * P.s, P.y + a * P.s + b * P.c);
      }
    }
    return z;
  }
  // the height of something held up metres above the floor at x, y, kept under the ceiling
  function ear(S, x, y, up, near) {
    const s = span(S, x, y, near);
    return s ? s[0] + Math.max(0.05, Math.min(up, s[1] - s[0] - 0.1)) : ground(S, x, y) + up;
  }
  function rng(a) {
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- diffraction: sound bending round doorway edges and the ends and tops of walls.
  // Edges are found in plan at height z. The shortest route round them is taken, as a stretched string would lie.
  const FC = [125, 500, 2000, 4000, 9000];
  function plan(p, z) {
    // plan outline at height z, local coordinates, anticlockwise
    const l = p.l / 2,
      w = p.w / 2;
    if (z >= p.h + (p.type === 'round' ? p.cap || 0 : 0)) return null;
    const ring = (r) =>
      Array.from({ length: 64 }, (_, i) => [r * Math.cos((i * Math.PI) / 32), r * Math.sin((i * Math.PI) / 32)]);
    if (p.type === 'round') return ring(z <= p.h ? l : l * Math.sqrt(1 - ((z - p.h) / p.cap) ** 2));
    if (p.type === 'dome') return ring(l * Math.sqrt(1 - (z / p.h) ** 2));
    if (p.type === 'wedge')
      return [
        [-l, -p.w2 / 2],
        [l, -w],
        [l, w],
        [-l, p.w2 / 2],
      ];
    let y = w;
    if (p.type === 'tunnel') {
      const rise = Math.min(w, p.h * 0.7),
        s0 = p.h - rise;
      if (z > s0) y = w * Math.sqrt(1 - ((z - s0) / rise) ** 2);
    }
    const r = p.type === 'tunnel' ? 0 : Math.min(p.r || 0, l, w);
    if (r < 0.03)
      return [
        [-l, -y],
        [l, -y],
        [l, y],
        [-l, y],
      ];
    const o = [];
    [
      [1, -1, -90],
      [1, 1, 0],
      [-1, 1, 90],
      [-1, -1, 180],
    ].forEach(([a, b, d]) => {
      for (let i = 0; i <= 6; i++)
        o.push([a * (l - r) + r * Math.cos((d + i * 15) * RAD), b * (w - r) + r * Math.sin((d + i * 15) * RAD)]);
    });
    return o;
  }
  // z: height above the floor. The points come back at their real height
  function edges(S, z, gap = 0.03) {
    const E = [],
      uneven = S.P.some((P) => P.z0 || P.gx || P.gy),
      W = (P, q) => [P.x + q[0] * P.c - q[1] * P.s, P.y + q[0] * P.s + q[1] * P.c],
      O = S.P.map((P) => {
        if (P.wall) return null;
        const o = plan(P.p, z);
        return o && o.map((q) => W(P, q));
      });
    S.P.forEach((P, i) => {
      if (P.wall) {
        if (z < P.h) [-1, 1].forEach((e) => E.push([...W(P, [e * (P.l + gap), 0]), P.z0 + z]));
        return;
      }
      const A = O[i];
      if (!A) return;
      for (let j = i + 1; j < S.P.length; j++) {
        const B = O[j];
        if (!B || Math.hypot(S.P[j].x - P.x, S.P[j].y - P.y) > P.R + S.P[j].R) continue; // jambs: where two outlines cross
        const first = E.length;
        for (let m = 0; m < A.length; m++)
          for (let n = 0; n < B.length; n++) {
            const a = A[m],
              b = A[(m + 1) % A.length],
              c = B[n],
              d = B[(n + 1) % B.length],
              ux = b[0] - a[0],
              uy = b[1] - a[1],
              vx = d[0] - c[0],
              vy = d[1] - c[1],
              D = ux * vy - uy * vx;
            if (Math.abs(D) < 1e-9) continue;
            const u = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / D,
              v = ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / D;
            if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
            const lu = Math.hypot(ux, uy),
              lv = Math.hypot(vx, vy),
              x = a[0] + u * ux + gap * (-uy / lu - vy / lv),
              y = a[1] + u * uy + gap * (ux / lu + vx / lv);
            if (!uneven) {
              E.push([x, y, z]);
              continue;
            }
            // floors at different heights: keep to the opening they share
            const f = [P, S.P[j]].map((q) => floorOf(q, x, y)),
              lo = Math.max(...f),
              hi = Math.min(f[0] + P.p.h, f[1] + S.P[j].p.h);
            if (hi - lo > 0.1) E.push([x, y, Math.min(lo + z, hi - 0.05)]);
          }
        const own = E.slice(first);
        if (uneven && own.length) E.push([0, 1, 2].map((k) => own.reduce((t, q) => t + q[k], 0) / own.length)); // over a crest or under a brow
      }
      if (P.p.type !== 'round' && P.p.type !== 'dome')
        [
          [0, -1],
          [1, 1],
        ].forEach(([f, e]) => {
          if (!P.open[f]) return;
          const w =
            (P.p.type === 'wedge' && e < 0 ? P.p.w2 : A === null ? 0 : Math.max(...plan(P.p, z).map((q) => q[1]))) /
            (P.p.type === 'wedge' && e < 0 ? 2 : 1);
          [-1, 1].forEach((k) => {
            const q = W(P, [e * (P.l + gap), k * (w - gap)]);
            E.push([...q, floorOf(P, ...q) + z]);
          });
        }); // mouths open to the air
    });
    return E;
  }
  function clearLine(S, a, b) {
    const x = b[0] - a[0],
      y = b[1] - a[1],
      z = b[2] - a[2],
      m = Math.hypot(x, y, z);
    if (m < 1e-6) return true;
    const h = hit(S, a[0], a[1], a[2], x / m, y / m, z / m);
    return !h || h.t > m - 1e-3;
  }
  // loss at one bend, Kurze and Anderson's fit to Maekawa's screen measurements. d: extra distance round the edge
  function bendLoss(d, f) {
    const x = Math.sqrt((2 * Math.PI * 2 * Math.max(0, d) * f) / C);
    return Math.min(24, 5 + (x < 1e-3 ? 0 : 20 * Math.log10(x / Math.tanh(x))));
  }
  function around(S, src, lis) {
    // [] when the mic is in plain view
    if (clearLine(S, src, lis)) return [];
    const N = [src, lis, ...edges(S, Math.min(...[src, lis].map((q) => q[2] - (span(S, q[0], q[1], q[2]) || [ground(S, q[0], q[1])])[0])))];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    S.P.forEach((P) => {
      if (!P.wall) return;
      const f = (p) => -(p[0] - P.x) * P.s + (p[1] - P.y) * P.c,
        g = (p) => (p[0] - P.x) * P.c + (p[1] - P.y) * P.s,
        a = f(src),
        b = f(lis);
      if (a * b >= 0) return;
      const u = Math.abs(a) / (Math.abs(a) + Math.abs(b)),
        x = Math.max(-P.l, Math.min(P.l, g(src) + u * (g(lis) - g(src))));
      N.push([P.x + x * P.c, P.y + x * P.s, P.z0 + P.h + 0.03]);
    }); // over the top
    const n = N.length,
      see = new Map(),
      vis = (i, j) => {
        const k = i < j ? i * n + j : j * n + i;
        let v = see.get(k);
        if (v === undefined) see.set(k, (v = clearLine(S, N[i], N[j])));
        return v;
      },
      make = (ids) => {
        let len = 0;
        const loss = new Float64Array(NB);
        for (let i = 1; i < ids.length; i++) {
          len += dist(N[ids[i - 1]], N[ids[i]]);
          if (i < ids.length - 1) {
            const a = N[ids[i - 1]],
              b = N[ids[i]],
              c = N[ids[i + 1]],
              d = dist(a, b) + dist(b, c) - dist(a, c);
            for (let k = 0; k < NB; k++) loss[k] += bendLoss(d, FC[k]);
          }
        }
        const u = (a, b) => {
          const m = dist(a, b);
          return [(b[0] - a[0]) / m, (b[1] - a[1]) / m, (b[2] - a[2]) / m];
        };
        return {
          len,
          loss,
          l: u(N[ids[0]], N[ids[1]]),
          a: u(lis, N[ids[ids.length - 2]]),
          key: ids.reduce((k, i) => Math.imul(k ^ i, 16777619), 99),
          bends: ids.length - 2,
          pts: ids.map((i) => N[i]),
        };
      };
    const one = [];
    for (let i = 2; i < n; i++) if (vis(0, i) && vis(i, 1)) one.push(make([0, i, 1]));
    if (one.length) return one.sort((a, b) => a.len - b.len).slice(0, 4);
    const D = new Float64Array(n).fill(Infinity),
      from = new Int32Array(n).fill(-1),
      done = new Uint8Array(n);
    D[0] = 0;
    for (let g = 0; g < n; g++) {
      let i = -1;
      for (let j = 0; j < n; j++) if (!done[j] && (i < 0 || D[j] < D[i])) i = j;
      if (i < 0 || D[i] === Infinity || i === 1) break;
      done[i] = 1;
      for (let j = 0; j < n; j++)
        if (!done[j]) {
          const v = D[i] + dist(N[i], N[j]);
          if (v < D[j] && vis(i, j)) {
            D[j] = v;
            from[j] = i;
          }
        }
    }
    if (D[1] === Infinity) return [];
    const ids = [1];
    while (ids[0] !== 0) ids.unshift(from[ids[0]]);
    return ids.length > 8 ? [] : [make(ids)];
  }

  // ---- sound: trace rays from src, collect everything that reaches lis
  function solve(parts, src, lis, opt = {}) {
    const S = compile(parts),
      rnd = rng(opt.seed || 7),
      budget = opt.budget || 9e5,
      maxT = opt.maxT || 6,
      maxD = maxT * C;
    let clear = 1e3;
    for (let i = 0; i < 90; i++) {
      const z = 1 - (2 * (i + 0.5)) / 90,
        a = i * 2.399963,
        q = Math.sqrt(1 - z * z),
        h = hit(S, lis[0], lis[1], lis[2], q * Math.cos(a), q * Math.sin(a), z);
      if (h && h.t < clear) clear = h.t;
    }
    const walk = (dx, dy, dz, cb) => {
      // one ray; cb decides whether to go on
      let x = src[0],
        y = src[1],
        z = src[2];
      for (let b = 0; b < 4000; b++) {
        const h = hit(S, x, y, z, dx, dy, dz);
        const r = cb(x, y, z, dx, dy, dz, h, b);
        if (!h || !r) return;
        x += dx * h.t + h.nx * 2e-5;
        y += dy * h.t + h.ny * 2e-5;
        z += dz * h.t + h.nz * 2e-5;
        dx = r[0];
        dy = r[1];
        dz = r[2];
      }
    };
    // pilot: how far do rays run here? then spend the budget
    let count = 0,
      U = [0, 0, 0];
    const step = (dx, dy, dz, h) => {
      const P = h.part,
        { nx, ny, nz } = h;
      if (rnd() < P.scat) {
        let a = rnd() * 6.2831853,
          zc = 2 * rnd() - 1,
          q = Math.sqrt(1 - zc * zc),
          X = nx + q * Math.cos(a),
          Y = ny + q * Math.sin(a),
          Z = nz + zc,
          m = Math.hypot(X, Y, Z) || 1;
        U[0] = X / m;
        U[1] = Y / m;
        U[2] = Z / m;
        if (U[0] * nx + U[1] * ny + U[2] * nz < 1e-3) {
          U[0] = nx;
          U[1] = ny;
          U[2] = nz;
        }
        return true;
      }
      const k = 2 * (dx * nx + dy * ny + dz * nz);
      U[0] = dx - k * nx;
      U[1] = dy - k * ny;
      U[2] = dz - k * nz;
      return false;
    };
    let CULL = 50,
      gone = 0;
    const NP = 200;
    for (let i = 0; i < NP; i++) {
      const zc = 2 * rnd() - 1,
        a = rnd() * 6.2831853,
        q = Math.sqrt(1 - zc * zc);
      let d = 0,
        e = 1,
        lim = CULL;
      walk(q * Math.cos(a), q * Math.sin(a), zc, (x, y, z, dx, dy, dz, h) => {
        count++;
        if (!h) {
          gone++;
          return null;
        }
        d += h.t;
        e *= Math.max(h.part.refl[0], h.part.refl[1], h.part.refl[2]);
        if (d > maxD || e < 3e-7) return null;
        while (d > lim) {
          lim *= 2;
          if (rnd() < 0.5) return null;
        }
        step(dx, dy, dz, h);
        return U;
      });
    }
    const airy = gone > NP * 0.5;
    if (airy) CULL = 1e9;
    const N = Math.round(Math.max(1500, Math.min(opt.maxRays || (airy ? 200000 : 60000), budget / (count / NP))));
    const G = 9,
      rec = []; // contributions: t, 5 amps, launch xyz packed, arrival xyz
    let cap = 1 << 15,
      n = 0,
      D = new Float32Array(cap * 12);
    const put = (t, sg, E, e, l, a) => {
      if (n === cap) {
        cap *= 2;
        const M = new Float32Array(cap * 12);
        M.set(D);
        D = M;
      }
      let o = n++ * 12;
      D[o++] = t;
      for (let b = 0; b < NB; b++) D[o++] = sg * Math.sqrt(E * e[b] * Math.pow(10, (-AIR[b] * t * C) / 10));
      D[o++] = l[0];
      D[o++] = l[1];
      D[o++] = l[2];
      D[o++] = a[0];
      D[o++] = a[1];
      D[o++] = a[2];
    };
    const paths = new Map(),
      e = new Float64Array(NB),
      rk = Math.sqrt(24 / N);
    let bounces = 0,
      escaped = 0;
    const launch = [0, 0, 0],
      arr = [0, 0, 0],
      one = [1, 1, 1, 1, 1];
    for (let i = 0; i < N; i++) {
      const zc = 1 - (2 * (i + 0.5)) / N,
        a = i * 2.39996322972865,
        q = Math.sqrt(1 - zc * zc);
      launch[0] = q * Math.cos(a);
      launch[1] = q * Math.sin(a);
      launch[2] = zc;
      let d = 0,
        w = 1,
        key = 17,
        spec = true,
        curved = false,
        lastDiff = false,
        lim = CULL,
        keepS = 1,
        cullP = 1,
        order = 0;
      e.fill(1);
      walk(launch[0], launch[1], launch[2], (x, y, z, dx, dy, dz, h, b) => {
        bounces++;
        if (b && !lastDiff) {
          // does this straight run pass the ears?
          const lx = lis[0] - x,
            ly = lis[1] - y,
            lz = lis[2] - z,
            al = lx * dx + ly * dy + lz * dz;
          if (al > 0 && (!h || al < h.t)) {
            const L = d + al,
              b2 = lx * lx + ly * ly + lz * lz - al * al,
              r = Math.max(0.3, Math.min(rk * L, clear * 0.9));
            if (b2 < r * r && L < maxD) {
              const E = (4 * w) / (N * r * r);
              arr[0] = -dx;
              arr[1] = -dy;
              arr[2] = -dz;
              if (spec) {
                let p = paths.get(key);
                if (!p)
                  paths.set(
                    key,
                    (p = {
                      key,
                      E: 0,
                      n: 0,
                      t: 0,
                      D: 0,
                      e: Float64Array.from(e),
                      l: [0, 0, 0],
                      a: [0, 0, 0],
                      curved,
                      r,
                      keepS,
                      cullP,
                      order,
                    }),
                  );
                p.E += E;
                p.n++;
                const DD = Math.sqrt(L * L + b2);
                p.t += E * (curved ? L : DD);
                for (let k = 0; k < 3; k++) {
                  p.l[k] += E * launch[k];
                  p.a[k] += E * arr[k];
                }
              } else put(L / C, rnd() < 0.5 ? -1 : 1, E, e, launch, arr);
            }
          }
        }
        if (!h) {
          escaped++;
          return null;
        }
        d += h.t;
        const P = h.part;
        for (let k = 0; k < NB; k++) e[k] *= P.refl[k];
        const top = Math.max(e[0], e[1], e[2]);
        if (d > maxD || top < 3e-7) return null;
        while (d > lim) {
          lim *= 2;
          cullP *= 0.5;
          if (rnd() < 0.5) return null;
          w *= 2;
        }
        const { nx, ny, nz } = h,
          key1 = h.key,
          cv = h.curved,
          sc = P.scat,
          px = x + dx * h.t + nx * 2e-5,
          py = y + dy * h.t + ny * 2e-5,
          pz = z + dz * h.t + nz * 2e-5;
        const dif = step(dx, dy, dz, h),
          ux = U[0],
          uy = U[1],
          uz = U[2],
          T = h.t;
        if (sc > 0.005) {
          const pr = Math.min(1, Math.max(0.12, sc * 1.2));
          if (rnd() < pr) {
            // scattered light from this spot straight to the ears
            let lx = lis[0] - px,
              ly = lis[1] - py,
              lz = lis[2] - pz;
            const m = Math.hypot(lx, ly, lz);
            if (m > 0.05) {
              lx /= m;
              ly /= m;
              lz /= m;
              const cs = lx * nx + ly * ny + lz * nz;
              if (cs > 0) {
                const g = hit(S, px, py, pz, lx, ly, lz);
                if (!g || g.t > m - 1e-3) {
                  arr[0] = -lx;
                  arr[1] = -ly;
                  arr[2] = -lz;
                  put((d + m) / C, rnd() < 0.5 ? -1 : 1, (4 * w * sc * cs) / (N * Math.max(0.25, m * m) * pr), e, launch, arr);
                }
              }
            }
          }
        }
        h.t = T;
        h.nx = nx;
        h.ny = ny;
        h.nz = nz; // hit() reuses its record
        lastDiff = dif;
        if (dif) spec = false;
        else keepS *= 1 - sc;
        key = Math.imul(key ^ key1, 0x9e3779b1);
        key = ((key << 13) | (key >>> 19)) ^ key1;
        if (cv) curved = true;
        order++;
        U[0] = ux;
        U[1] = uy;
        U[2] = uz;
        return U;
      });
    }
    const list = [];
    for (const p of paths.values()) {
      const t = p.t / p.E,
        exp = ((N * p.r * p.r) / (4 * t * t)) * p.keepS * p.cullP;
      let E = p.E;
      if (!p.curved && exp >= 2 && p.n > exp * 0.2)
        E = p.keepS / (t * t); // flat mirrors: the exact answer is known
      else if (!p.curved && airy) E = Math.min(E, p.keepS / (t * t));
      for (let k = 0; k < 3; k++) {
        p.l[k] /= p.E;
        p.a[k] /= p.E;
      }
      put(t / C, 1, E, p.e, p.l, p.a);
      list.push({ key: p.key, i: n - 1, t: t / C, E: E * p.e[1], order: p.order, n: p.n });
    }
    // sound bending round corners, when the mic is out of sight
    const bent = Math.hypot(lis[0] - src[0], lis[1] - src[1], lis[2] - src[2]) > 0.3 ? around(S, src, lis) : [];
    for (const p of bent) {
      put(
        p.len / C,
        1,
        1 / Math.max(1, p.len * p.len),
        Array.from(p.loss, (v) => Math.pow(10, -v / 10)),
        p.l,
        p.a,
      );
      list.push({ key: p.key, i: n - 1, t: p.len / C, E: Math.pow(10, -p.loss[1] / 10) / (p.len * p.len), order: 0 });
    }
    // direct sound: carried amp counts as one metre away
    const dv = [lis[0] - src[0], lis[1] - src[1], lis[2] - src[2]],
      dd = Math.hypot(...dv);
    let direct = { d: 1, seen: true, l: [0, 0, 0], a: [0, 0, 0] };
    if (dd > 0.3) {
      const u = dv.map((v) => v / dd),
        h = hit(S, src[0], src[1], src[2], u[0], u[1], u[2]);
      direct = { d: dd, seen: !h || h.t > dd - 1e-3, l: u, a: u.map((v) => -v) };
    }
    list.sort((p, q) => q.E - p.E);
    return {
      D,
      n,
      N,
      bounces,
      escaped: escaped / N,
      list,
      direct,
      clear,
      bent: bent.length ? { t: bent[0].len / C, bends: bent[0].bends, loss: Array.from(bent[0].loss) } : null,
    };
  }
  // ---- directivity: polar pattern per band. First-order patterns are |A + (1 - A) cos|, as for microphones;
  // real sources drift towards omnidirectional in the bass, so A rises there. floor: what still leaks into the nulls.
  // horn: ((1 + cos) / 2) ^ p, which gives coverage (-6 dB) of about 108, 77, 60 and 55 degrees from 500 Hz up.
  const SOURCES = {
    omni: { n: 'All round', eg: 'Throws sound equally in every direction, like a hand clap.', A: [1, 1, 1, 1, 1], floor: 1 },
    sub: {
      n: 'Wide',
      eg: 'Loud all round, brighter in front. Like many acoustic instruments.',
      A: [0.97, 0.9, 0.75, 0.66, 0.6],
      floor: 0.1,
    },
    cardioid: {
      n: 'Forward',
      eg: 'Spreads about 190° in front, with bass wrapping round behind. Like a speaker or a closed amp.',
      A: [0.9, 0.72, 0.55, 0.52, 0.5],
      floor: 0.06,
    },
    horn: {
      n: 'Narrow beam',
      eg: 'A beam about 75° wide that tightens with pitch. Bass still spreads. Like a horn speaker.',
      p: [0.25, 3, 6, 10, 12],
      floor: 0.04,
    },
    eight: {
      n: 'Front and back',
      eg: 'About 125° each way, little to the sides. Like an open-backed amp.',
      A: [0.08, 0.05, 0.1, 0.28, 0.36],
      floor: 0.08,
    },
  };
  // microphone pickup: textbook first-order patterns, the same at every pitch
  const MICS = {
    omni: { n: 'Omnidirectional', eg: 'Hears the same from every direction.', a: 1 },
    cardioid: { n: 'Cardioid', eg: 'Hears the front best and rejects what is behind it.', a: 0.5 },
    hyper: { n: 'Hypercardioid', eg: 'Tighter in front than cardioid, but hears a little from behind.', a: 0.25 },
    eight: { n: 'Figure of eight', eg: 'Hears front and back, and rejects the sides.', a: 0 },
  };
  // A head is a ball 17.5 cm across (Brown and Duda's model). By the angle between the sound and the ear it gives:
  // the level in each band and how much later sound arrives. A ball lets too much creep round to the far ear, because it has
  // no outer ears, hair or shoulders, so the far side gets the extra shadow (FAR, in dB) that is measured on real heads
  const HEAD = 0.0875,
    EARS = 512,
    FAR = [0.3, 2, 4, 6, 9],
    shade = BANDS.map(() => new Float32Array(EARS + 1)),
    lag = new Float32Array(EARS + 1);
  for (let i = 0; i <= EARS; i++) {
    const c = (2 * i) / EARS - 1,
      th = Math.acos(c),
      al = 1.05 + 0.95 * Math.cos((th * 180) / 150);
    [125, 500, 2000, 4000, 8000].forEach((f, b) => {
      const x = (Math.PI * f * HEAD) / C;
      shade[b][i] = Math.sqrt((1 + (al * x) ** 2) / (1 + x * x)) * Math.pow(10, (-FAR[b] * Math.max(0, -c) ** 2) / 20);
    });
    lag[i] = (HEAD / C) * (th < Math.PI / 2 ? -c : th - Math.PI / 2); // past the side it creeps round the head
  }
  const BACK = [1, 1, 1, 0.75, 0.6]; // the outer ear dulls what is behind
  // Height is heard as a change of tone. The outer ear brightens the very top of what comes from overhead and thins it just below
  // that; the shoulders and body dull what comes from underneath. In dB for each band, straight above and straight below.
  // Sound from level is left as it is. These are typical of measured heads, rounded to five bands: everyone's ears differ
  const ABOVE = [0, 0, -2, -5, 6],
    BELOW = [0, 0, -3, -7, -11];
  // how two mics are set up. ang: degrees between them, gap: metres apart
  const PAIRS = {
    ears: { n: 'Ears', eg: 'Two ears on a head. The most lifelike on headphones.', ang: 0, gap: 0.22 },
    xy: { n: 'X/Y', eg: 'Two mics at one point, angled apart. Clear left and right, and safe in mono.', ang: 90, gap: 0 },
    ortf: { n: 'ORTF', eg: 'Always 17 cm apart and 110° between them. Clear direction with some width.', ang: 110, gap: 0.17 },
    ab: { n: 'Spaced pair', eg: 'Two mics side by side. Wide and roomy, because sound reaches one before the other.', ang: 0, gap: 0.6 },
  };
  // the left and right mic: which way each points (ax, ay), its own side (rx, ry) and its place from the middle (ox, oy)
  function capsules(r) {
    return [1, -1].map((k) => {
      const a = r.az + (k * r.ang) / 2,
        rx = -k * Math.sin(r.az),
        ry = k * Math.cos(r.az);
      return { ears: r.ears, high: r.high || 0, fx: Math.cos(r.az), fy: Math.sin(r.az), A: r.A, ax: Math.cos(a), ay: Math.sin(a), rx, ry, ox: (rx * r.gap) / 2, oy: (ry * r.gap) / 2 };
    });
  }
  // how loud one mic hears a sound that comes from direction x, y. Behind a figure of eight the sign turns over, as in a real one
  const earAt = (c, x, y) => Math.max(0, Math.min(EARS, Math.round(((x * c.rx + y * c.ry + 1) * EARS) / 2)));
  // z: how far up it comes from, 1 is straight above and -1 straight below. Only ears tell the difference
  const hear = (c, x, y, b, z = 0) => {
    if (!c.ears) return c.A + (1 - c.A) * (x * c.ax + y * c.ay);
    const front = x * c.fx + y * c.fy;
    const tone = c.high && z ? Math.pow(10, (c.high * Math.min(1, Math.abs(z)) * (z > 0 ? ABOVE : BELOW)[b]) / 20) : 1;
    return tone * shade[b][earAt(c, x, y)] * (front < 0 ? 1 + (1 - BACK[b]) * front : 1);
  };
  // how much later than the middle of the pair one mic hears it, in seconds
  const late = (c, x, y) => (c.ears ? lag[earAt(c, x, y)] : -(c.ox * x + c.oy * y) / C);
  function pattern(kind, amount) {
    const S = SOURCES[kind] || SOURCES.sub,
      k = Math.min(1, (amount === undefined ? 100 : amount) / 100);
    return kind === 'omni' || k === 0 ? null : { A: S.A || null, p: S.p || null, floor: S.floor, k };
  }
  function sendGain(pt, l, ax, ay, b) {
    if (!pt) return 1;
    const c = Math.max(-1, Math.min(1, l[0] * ax + l[1] * ay)),
      g = pt.p ? Math.pow((1 + c) / 2, pt.p[b]) : Math.abs(pt.A[b] + (1 - pt.A[b]) * c);
    return 1 - pt.k + pt.k * Math.max(pt.floor, g);
  }

  const TW = new Map();
  function stages(re, im, tc, ts, sg, n, from, to, first, last) {
    for (let len = first; len <= last; len <<= 1) {
      const h = len >> 1,
        st = n / len;
      for (let i = from; i < to; i += len)
        for (let j = 0, k = 0; j < h; j++, k += st) {
          const a = i + j,
            b = a + h,
            c = tc[k],
            s = ts[k] * sg,
            x = re[b] * c - im[b] * s,
            y = re[b] * s + im[b] * c;
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
    }
  }
  function fft(re, im, inv) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let b = n >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    let tw = TW.get(n);
    if (!tw) {
      const half = n >> 1;
      tw = [new Float64Array(half), new Float64Array(half)];
      for (let i = 0; i < half; i++) {
        const a = (-2 * Math.PI * i) / n;
        tw[0][i] = Math.cos(a);
        tw[1][i] = Math.sin(a);
      }
      if (TW.size > 3) TW.clear();
      TW.set(n, tw);
    }
    const tc = tw[0],
      ts = tw[1],
      sg = inv ? -1 : 1;
    // short stages first, one block at a time, so the numbers stay in fast memory
    const block = Math.min(n, 4096);
    for (let o = 0; o < n; o += block) stages(re, im, tc, ts, sg, n, o, o + block, 2, block);
    // then the long ones, two at a time, to go through memory half as often
    let len = block << 1;
    for (; len << 1 <= n; len <<= 2) {
      const h = len >> 1,
        s1 = n / len,
        s2 = s1 >> 1;
      for (let i = 0; i < n; i += len << 1)
        for (let j = 0, k = 0, m = 0; j < h; j++, k += s1, m += s2) {
          const a = i + j,
            b = a + h,
            c = b + h,
            d = c + h,
            c1 = tc[k],
            d1 = ts[k] * sg,
            c2 = tc[m],
            d2 = ts[m] * sg,
            bx = re[b] * c1 - im[b] * d1,
            by = re[b] * d1 + im[b] * c1,
            dx = re[d] * c1 - im[d] * d1,
            dy = re[d] * d1 + im[d] * c1,
            ax = re[a] + bx,
            ay = im[a] + by,
            ex = re[a] - bx,
            ey = im[a] - by,
            cx = re[c] + dx,
            cy = im[c] + dy,
            fx = re[c] - dx,
            fy = im[c] - dy,
            px = cx * c2 - cy * d2,
            py = cx * d2 + cy * c2,
            qx = sg * (fx * d2 + fy * c2), // a quarter turn further round
            qy = sg * (fy * d2 - fx * c2);
          re[a] = ax + px;
          im[a] = ay + py;
          re[c] = ax - px;
          im[c] = ay - py;
          re[b] = ex + qx;
          im[b] = ey + qy;
          re[d] = ex - qx;
          im[d] = ey - qy;
        }
    }
    if (len <= n) stages(re, im, tc, ts, sg, n, 0, n, len, len);
    if (inv)
      for (let i = 0; i < n; i++) {
        re[i] /= n;
        im[i] /= n;
      }
  }
  // a mono sound through a stereo response, by FFT in blocks: left and right travel as the two halves of one complex signal
  function convolve(x, L, R) {
    const B = 32768,
      N = 2 * B,
      len = x.length + L.length,
      F64 = () => new Float64Array(N),
      outL = new Float32Array(len),
      outR = new Float32Array(len),
      X = [],
      H = [];
    for (let o = 0; o < x.length; o += B) {
      const a = F64(),
        b = F64();
      a.set(x.subarray(o, o + B));
      fft(a, b, false);
      X.push([a, b]);
    }
    for (let o = 0; o < L.length; o += B) {
      const a = F64(),
        b = F64();
      a.set(L.subarray(o, o + B));
      b.set(R.subarray(o, o + B));
      fft(a, b, false);
      H.push([a, b]);
    }
    const p = F64(),
      q = F64();
    for (let k = 0; k < X.length + H.length - 1; k++) {
      p.fill(0);
      q.fill(0);
      for (let i = Math.max(0, k - H.length + 1); i <= Math.min(k, X.length - 1); i++) {
        const [a, b] = X[i],
          [c, d] = H[k - i];
        for (let n = 0; n < N; n++) {
          p[n] += a[n] * c[n] - b[n] * d[n];
          q[n] += a[n] * d[n] + b[n] * c[n];
        }
      }
      fft(p, q, true);
      const o = k * B,
        m = Math.min(N, len - o);
      for (let n = 0; n < m; n++) {
        outL[o + n] += p[n];
        outR[o + n] += q[n];
      }
    }
    return { L: outL, R: outR };
  }
  // single reflections while walking: each is a delay and a tone in one ear that slide smoothly from one step to the next.
  // tracks: { s, c, p } from step s in channel c, with three numbers a step: delay in seconds, gain, treble in dB
  function glides(x, len, sr, step, tracks) {
    const L = new Float32Array(len),
      R = new Float32Array(len),
      w0 = (2 * Math.PI * 1600) / sr,
      cw = Math.cos(w0),
      al = Math.sin(w0) * Math.SQRT1_2,
      BL = 64;
    for (const { s, c, p } of tracks) {
      const n = p.length / 3,
        out = c ? R : L,
        at = (i, k) => (k === 1 && (i < 0 || i >= n) ? 0 : p[Math.max(0, Math.min(n - 1, i)) * 3 + k]);
      let z1 = 0,
        z2 = 0;
      for (let i = -1; i < n; i++) {
        const from = Math.round((s + i) * step),
          to = Math.min(len, Math.round((s + i + 1) * step)),
          N = to - from;
        for (let b = Math.max(0, from); b < to; b += BL) {
          const e = Math.min(to, b + BL),
            f = (b - from) / N,
            mix = (k) => at(i, k) + (at(i + 1, k) - at(i, k)) * f,
            A = Math.pow(10, mix(2) / 40),
            r = 2 * Math.sqrt(A) * al,
            a0 = A + 1 - (A - 1) * cw + r,
            b0 = (A * (A + 1 + (A - 1) * cw + r)) / a0,
            b1 = (-2 * A * (A - 1 + (A + 1) * cw)) / a0,
            b2 = (A * (A + 1 + (A - 1) * cw - r)) / a0,
            a1 = (2 * (A - 1 - (A + 1) * cw)) / a0,
            a2 = (A + 1 - (A - 1) * cw - r) / a0,
            d0 = at(i, 0) * sr,
            dd = (at(i + 1, 0) * sr - d0) / N,
            g0 = at(i, 1),
            dg = (at(i + 1, 1) - g0) / N;
          for (let j = b; j < e; j++) {
            const u = j - from,
              y = j - (d0 + dd * u),
              k = Math.floor(y),
              h = y - k,
              v = k < -1 || k >= x.length ? 0 : (k < 0 ? 0 : x[k]) * (1 - h) + (k + 1 < x.length ? x[k + 1] : 0) * h,
              o = b0 * v + z1;
            z1 = b1 * v - a1 * o + z2;
            z2 = b2 * v - a2 * o;
            out[j] += (g0 + dg * u) * o;
          }
        }
      }
    }
    return { L, R };
  }
  const EDGE = [250, 1000, 2828, 5657];
  const ramp = (f, c) => {
    const x = Math.log2(Math.max(f, 1e-3) / c) + 0.5;
    return x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x);
  };
  // Echo tail: the first 50 ms after the first echo tell the ear where a sound is, the rest comes from all round and hides it.
  // Returns the level for an echo by its time; r.tail is the level of the late ones close to the mic. Further away, or round
  // a corner, they come back up: from 12 m the reverb is at its full, true level, as in a real space.
  // 1 in plain view, falling to 0 a little way round a corner
  const inSight = (sol) => (sol.direct.seen ? 1 : sol.bent ? Math.max(0, 1 - Math.max(0, sol.bent.loss[1] - 5) / 7) : 0);
  function fading(sol, r) {
    const way = sol.bent ? sol.bent.t * C : sol.direct.d,
      // out of sight it is never close, however thin the ground in between: then the cloud of echoes is nearly all there is
      near = inSight(sol) * Math.max(0, Math.min(1, (12 - way) / 9)),
      tail = r.tail === undefined ? 1 : Math.pow(r.tail, near);
    if (sol.first === undefined) {
      sol.first = Infinity;
      for (let i = 0; i < sol.n; i++) sol.first = Math.min(sol.first, sol.D[i * 12]);
    }
    return (t) => 1 + (tail - 1) * Math.max(0, Math.min(1, (t - sol.first - 0.05) / 0.05));
  }
  // Scattered echoes overlap by the thousand and blur into a cloud. But where little sound finds its way, as down a well or along
  // several tunnels, only a few rays arrive, and each would be heard as one clean copy of the sound. So an arrival that holds a
  // large share of the sound around that moment is spread out into the many echoes it stands for, with the same energy, from
  // slightly different directions. Mirror reflections that several rays agree on are real single echoes and stay sharp.
  function cloud(sol) {
    if (sol.cloud) return sol.cloud;
    const { D, n } = sol,
      BIN = 0.04,
      RATE = 6000, // echoes a second that the ear takes for a smooth blur
      sharp = new Uint8Array(n);
    let t0 = Infinity,
      t1 = 0;
    for (const p of sol.list) if (p.n === undefined || p.n >= 3) sharp[p.i] = 1;
    for (let i = 0; i < n; i++) {
      t0 = Math.min(t0, D[i * 12]);
      t1 = Math.max(t1, D[i * 12]);
    }
    const B = new Float64Array(n ? Math.ceil(t1 / BIN) + 3 : 3),
      energy = (i) => D[i * 12 + 2] ** 2 + D[i * 12 + 3] ** 2;
    for (let i = 0; i < n; i++) {
      // shared between the two nearest bins, so nothing jumps at their edges
      const x = D[i * 12] / BIN,
        k = x | 0,
        e = energy(i);
      B[k] += e * (1 - x + k);
      B[k + 1] += e * (x - k);
    }
    const hidden = 1 - inSight(sol),
      at = [],
      of = [],
      dx = [],
      dy = [],
      dz = [],
      g = [];
    let q = 1;
    const rnd = () => (q = (Math.imul(q, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < n; i++) {
      const o = i * 12,
        t = D[o],
        x = t / BIN,
        k = x | 0,
        share = energy(i) / (B[k] * (1 - x + k) + B[k + 1] * (x - k) + 1e-30),
        wide = sharp[i] ? 0 : Math.min(share * BIN * 1.5, 0.3 * (t - t0) + 0.05 * hidden * t),
        m = Math.max(1, Math.min(400, Math.round(wide * RATE)));
      if (m < 2) {
        at.push(t);
        of.push(i);
        dx.push(D[o + 9]);
        dy.push(D[o + 10]);
        dz.push(D[o + 11]);
        g.push(1);
        continue;
      }
      q = (i + 1) * 7919;
      rnd();
      const from = Math.max(t0, t - wide / 2);
      for (let j = 0; j < m; j++) {
        const a = [0, 1, 2].map((c) => D[o + 9 + c] + 1.2 * (rnd() - 0.5)),
          l = Math.hypot(...a) || 1;
        at.push(from + (wide * (j + rnd())) / m);
        of.push(i);
        dx.push(a[0] / l);
        dy.push(a[1] / l);
        dz.push(a[2] / l);
        g.push((rnd() < 0.5 ? -1 : 1) / Math.sqrt(m));
      }
    }
    return (sol.cloud = { at: Float64Array.from(at), of: Uint32Array.from(of), dx: Float32Array.from(dx), dy: Float32Array.from(dy), dz: Float32Array.from(dz), g: Float32Array.from(g) });
  }
  // ---- contributions -> stereo impulse response. az: where the source points. rig: how the two mics are set up.
  function synth(sol, o) {
    const { D, n } = sol,
      sr = o.sr,
      pw = o.pat,
      caps = capsules(o.rig),
      fade = fading(sol, o.rig),
      ax = Math.cos(o.az),
      ay = Math.sin(o.az),
      P = cloud(sol),
      skip = o.skip;
    const maxN = Math.ceil((o.maxT || 6) * sr),
      PRE = 1024,
      nb = 400,
      env = [new Float32Array(nb), new Float32Array(nb)],
      binT = (o.maxT || 6) / nb,
      eb = new Float64Array(2000),
      es = 2000 / (o.maxT || 6);
    const G = new Float32Array(n * NB),
      l = [0, 0, 0];
    let tot = 0,
      tMax = 0;
    for (let i = 0; i < n; i++) {
      const p = i * 12,
        t = D[p];
      l[0] = D[p + 6];
      l[1] = D[p + 7];
      let m = 0;
      const w = fade(t);
      for (let b = 0; b < NB; b++) {
        const g = w * D[p + 1 + b] * (pw ? sendGain(pw, l, ax, ay, b) : 1);
        G[i * NB + b] = g;
        if (b === 1) m = g * g;
      }
      const k = (t * es) | 0;
      if (k < 2000) eb[k] += m;
      tot += m;
    }
    let acc = 0,
      k60 = 1999;
    for (let k = 1999; k >= 0; k--) {
      acc += eb[k];
      if (acc > tot * 1e-6) {
        k60 = k;
        break;
      }
    }
    const len = Math.max(2048, Math.min(maxN, Math.ceil(((k60 + 2) / es) * sr) + 512));
    let N = 4096;
    while (N < len + 2 * PRE) N <<= 1;
    const R = new Float64Array(N),
      I = new Float64Array(N),
      re = new Float64Array(N),
      im = new Float64Array(N);
    for (let b = 0; b < NB; b++) {
      re.fill(0);
      im.fill(0);
      for (let j = 0; j < P.at.length; j++) {
        const i = P.of[j];
        if (skip && skip.has(i)) continue;
        const g = G[i * NB + b] * P.g[j],
          fx = P.dx[j],
          fy = P.dy[j],
          fz = P.dz[j],
          t = P.at[j];
        for (let ch = 0; ch < 2; ch++) {
          const c = caps[ch],
            x = (t + late(c, fx, fy)) * sr + PRE,
            k = Math.floor(x);
          if (k < 0 || k >= len + PRE) continue;
          const f = x - k,
            v = g * hear(c, fx, fy, b, fz),
            A = ch ? im : re;
          A[k] += v * (1 - f);
          A[k + 1] += v * f;
        }
      }
      fft(re, im, false);
      for (let k = 0; k < N; k++) {
        const f = (Math.min(k, N - k) * sr) / N,
          h = (b === 0 ? ramp(f, 38) : ramp(f, EDGE[b - 1])) - (b < 4 ? ramp(f, EDGE[b]) : 0);
        if (h) {
          R[k] += re[k] * h;
          I[k] += im[k] * h;
        }
      }
    }
    let pk = 0,
      pf = 0;
    for (let k = 1; k < N / 2; k++) {
      const f = (k * sr) / N;
      if (f < 50) continue;
      if (f > 8000) break;
      const j = N - k,
        lr = (R[k] + R[j]) / 2,
        li = (I[k] - I[j]) / 2,
        rr = (I[k] + I[j]) / 2,
        ri = (R[j] - R[k]) / 2,
        m = Math.hypot(lr + rr, li + ri) / 2;
      if (m > pk) {
        pk = m;
        pf = f;
      }
    }
    fft(R, I, true);
    const L = new Float32Array(len),
      Q = new Float32Array(len),
      fo = Math.min(len >> 3, (sr * 0.1) | 0);
    for (let i = 0; i < len; i++) {
      const f = i > len - fo ? (len - i) / fo : 1;
      L[i] = R[i + PRE] * f;
      Q[i] = I[i + PRE] * f;
    }
    return { L, R: Q, sr, pk, pf };
  }
  function early(sol, o, max) {
    // the clearest single reflections, for gliding while walking
    const { D } = sol,
      pw = o.pat,
      caps = capsules(o.rig),
      fade = fading(sol, o.rig),
      ax = Math.cos(o.az),
      ay = Math.sin(o.az),
      out = [];
    for (const p of sol.list) {
      if (out.length >= max) break;
      if (p.order > 3 || p.t > 0.9) continue;
      const q = p.i * 12,
        l = [D[q + 6], D[q + 7], 0],
        fx = D[q + 9],
        fy = D[q + 10],
        fz = D[q + 11],
        w = fade(p.t),
        lo = w * D[q + 2] * sendGain(pw, l, ax, ay, 1),
        hi = w * D[q + 4] * sendGain(pw, l, ax, ay, 3);
      out.push({
        key: p.key,
        i: p.i,
        // left and right: arrival time, low and high level
        ch: caps.map((c) => [p.t + late(c, fx, fy), lo * hear(c, fx, fy, 1, fz), hi * hear(c, fx, fy, 3, fz)]),
      });
    }
    return out;
  }
  function stats(sol, o) {
    // energy over time, decay time, strongest returns
    const { D, n } = sol,
      pw = o.pat,
      caps = capsules(o.rig),
      fade = fading(sol, o.rig),
      raw = new Float32Array(3000), // decay time is the room's own, whatever the tail is set to
      both = (x, y) => (o.rig.ears ? 1 : Math.hypot(hear(caps[0], x, y, 1), hear(caps[1], x, y, 1)) * Math.SQRT1_2),
      ax = Math.cos(o.az),
      ay = Math.sin(o.az),
      BIN = 0.002,
      M = 3000,
      lo = new Float32Array(M),
      hi = new Float32Array(M);
    let tot = 0,
      rawTot = 0;
    for (let i = 0; i < n; i++) {
      const p = i * 12,
        k = (D[p] / BIN) | 0;
      if (k >= M) continue;
      const l = [D[p + 6], D[p + 7], 0],
        w = fade(D[p]),
        mg = w * both(D[p + 9], D[p + 10]),
        a = D[p + 2] * sendGain(pw, l, ax, ay, 1) * mg,
        h = D[p + 4] * sendGain(pw, l, ax, ay, 3) * mg;
      lo[k] += a * a;
      raw[k] += (a * a) / (w * w);
      rawTot += (a * a) / (w * w);
      hi[k] += h * h;
      tot += a * a;
    }
    let acc = 0,
      t5 = 0,
      t25 = 0,
      t35 = 0;
    for (let k = M - 1; k >= 0; k--) {
      acc += raw[k];
      const db = 10 * Math.log10(acc / rawTot + 1e-30);
      if (db < -35) t35 = k;
      if (db < -25) t25 = k;
      if (db < -5) t5 = k;
    }
    const strong = [];
    for (const p of sol.list.slice(0, 400)) {
      const q = p.i * 12,
        g = fade(p.t) * D[q + 2] * sendGain(pw, [D[q + 6], D[q + 7], 0], ax, ay, 1) * both(D[q + 9], D[q + 10]);
      strong.push({ t: p.t, g });
    }
    strong.sort((a, b) => b.g - a.g);
    return {
      bin: BIN,
      lo,
      hi,
      rt: tot > 0 && t35 > t5 ? (t35 - t5) * BIN * 2 : 0,
      wet: tot,
      strong: strong.slice(0, 12),
      escaped: sol.escaped,
      rays: sol.N,
      bent: sol.bent,
    };
  }
  return {
    C,
    RAD,
    BANDS,
    AIR,
    MATS,
    cells,
    sides,
    doorAt,
    nearWall,
    compile,
    hit,
    gather,
    inside,
    lean,
    floorOf,
    span,
    levels,
    ground,
    ear,
    edges,
    around,
    bendLoss,
    solve,
    synth,
    early,
    stats,
    SOURCES,
    MICS,
    PAIRS,
    capsules,
    hear,
    late,
    pattern,
    sendGain,
    fft,
    convolve,
    glides,
  };
})();
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  // traces of the space are kept, so turning a mic does not mean tracing again. The oldest go first
  const kept = new Map(),
    ROOM = (navigator.deviceMemory || 4) >= 8 ? 60e6 : 20e6;
  function trace(m) {
    let sol = m.kind === 'synth' && kept.get(m.sol);
    if (!sol) sol = Core.solve(m.parts, m.src, m.lis, m.o);
    if (m.kind !== 'synth') return sol;
    kept.delete(m.sol);
    kept.set(m.sol, sol);
    let size = 0;
    for (const v of kept.values()) size += v.D.byteLength;
    for (const [k, v] of kept) {
      if (size <= ROOM || kept.size === 1) break;
      size -= v.D.byteLength;
      kept.delete(k);
    }
    return sol;
  }
  self.onmessage = ({ data: m }) => {
    try {
      if (m.kind === 'conv' || m.kind === 'glide') {
        const y = m.kind === 'conv' ? Core.convolve(m.x, m.L, m.R) : Core.glides(m.x, m.o.len, m.o.sr, m.o.step, m.o.tracks);
        return self.postMessage({ id: m.id, L: y.L, R: y.R }, [y.L.buffer, y.R.buffer]);
      }
      const o = m.o,
        sol = trace(m);
      const ea = o.early ? Core.early(sol, o, o.early) : null;
      if (ea) o.skip = new Set(ea.map((e) => e.i));
      const ir = Core.synth(sol, o);
      self.postMessage(
        {
          id: m.id,
          sol: m.sol,
          L: ir.L,
          R: ir.R,
          sr: ir.sr,
          st: Core.stats(sol, o),
          ea,
          direct: sol.direct,
          pk: ea ? Math.hypot(ir.pk, 2 * Math.hypot(...ea.map((e) => (e.ch[0][1] + e.ch[1][1]) / 2))) : ir.pk,
          pf: ir.pf,
        },
        [ir.L.buffer, ir.R.buffer],
      );
    } catch (e) {
      self.postMessage({ id: m.id, sol: m.sol, err: String((e && e.stack) || e) });
    }
  };
}
if (typeof module !== 'undefined') module.exports = Core;
