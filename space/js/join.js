// Faces of a part, and parts joined to them. A joined part keeps join: { id: the part it is on, s: which wall, u: place along
// it from -1 to 1, a: degrees round a round part, da: how far it is turned from straight out, dz: its floor against the floor there }
import { K, RAD, NAMES } from './spaces.js';
import { endZ } from './height.js';

const round = (p) => p.type === 'round' || p.type === 'dome';
const WALL = { near: 'start', far: 'far end', left: 'left side', right: 'right side' };
const faceName = (p, f) => (f.k === 'dia' ? 'wall' : WALL[f.k]) + ' of the ' + NAMES[p.type].toLowerCase();
const turned = (p, x, y) => {
  const c = Math.cos(p.rot * RAD),
    s = Math.sin(p.rot * RAD);
  return [x * c - y * s, x * s + y * c];
};
// where p meets the wall of its host q: the point on the wall, the way out, and how deep p must reach in to open fully
function anchor(q, p) {
  const j = p.join,
    w = round(p) ? p.l * 0.5 : p.type === 'wedge' ? Math.max(0.8, p.w2) : p.w,
    d = K.doorAt(q, { s: j.s, u: j.u, a: j.a, w, h: p.h });
  if (!d) return null;
  const at = turned(q, d.x, d.y),
    n = turned(q, ...d.n);
  return {
    x: q.x + at[0],
    y: q.y + at[1],
    z: endZ(q, (2 * d.x) / q.l),
    a: Math.atan2(n[1], n[0]) / RAD,
    n,
    deep: Math.min(p.l * 0.45, Math.max(round(p) || round(q) ? 0.8 : 0.4, d.deep + 0.1)),
  };
}
const norm = (d) => ((d % 360) + 360) % 360;
const tidy = (v) => Math.round(v * 1000) / 1000;
// puts p where its join says
function seat(parts, p) {
  const q = p.join && parts.find((r) => r.id === p.join.id),
    A = q && anchor(q, p);
  if (!A) {
    delete p.join; // its host has gone, or the wall got too short
    return;
  }
  const j = p.join;
  p.rot = tidy(norm(A.a + j.da));
  const r = p.rot * RAD,
    out = p.l / 2 - (round(p) ? A.deep : 0),
    x = round(p) ? A.x + A.n[0] * out : A.x - A.n[0] * A.deep + Math.cos(r) * out,
    y = round(p) ? A.y + A.n[1] * out : A.y - A.n[1] * A.deep + Math.sin(r) * out;
  p.x = tidy(x);
  p.y = tidy(y);
  p.z = tidy(A.z + j.dz + (p.rise || 0) / 2);
}
// after p itself was turned or raised by hand: its join takes that over
function learn(parts, p) {
  const q = parts.find((r) => r.id === p.join.id),
    A = q && anchor(q, p);
  if (!A) return;
  p.join.da = tidy(norm(p.rot - A.a));
  p.join.dz = tidy(endZ(p, -1) - A.z);
}
// everything that is joined goes back to its wall, hosts before the parts on them. own: the id of the part being changed
function seatAll(parts, own) {
  if (!parts.some((p) => p.join)) return;
  const me = parts.find((p) => p.id === own);
  if (me && me.join) learn(parts, me);
  const done = new Set(),
    go = (p) => {
      if (done.has(p.id)) return;
      done.add(p.id);
      if (!p.join) return;
      const q = parts.find((r) => r.id === p.join.id);
      if (q) go(q);
      seat(parts, p);
    };
  parts.forEach(go);
}
// is p on q, or on something that is?
function isOn(parts, p, q) {
  for (let i = 0; p && p.join && i < 50; i++) {
    if (p.join.id === q.id) return true;
    p = parts.find((r) => r.id === p.join.id);
  }
  return false;
}
// joins new part p to face f of q
function joinTo(parts, q, f, p) {
  p.join = { id: q.id, s: f.k === 'dia' ? 'far' : f.k, u: 0, a: f.turn || 0, da: 0, dz: 0 };
  seat(parts, p);
}
// slides p along the walls of its host to the place nearest x, y
function slide(parts, p, x, y) {
  const q = parts.find((r) => r.id === p.join.id);
  if (!q) return;
  const c = Math.cos(q.rot * RAD),
    s = Math.sin(q.rot * RAD),
    X = (x - q.x) * c + (y - q.y) * s,
    Y = -(x - q.x) * s + (y - q.y) * c,
    spot = K.nearWall(q, X, Y, round(p) ? p.l * 0.5 : p.type === 'wedge' ? p.w2 : p.w);
  Object.assign(p.join, spot);
  seat(parts, p);
}
// the face of p that a straight line of sight meets: the wall in front, or through the ceiling the wall behind
function faceAlong(p, o, d) {
  const G = K.compile([{ ...p, doors: [] }]),
    n = K.gather(G, ...o, ...d);
  if (!n || p.type === 'wall') return null;
  let i = 0,
    e = 0;
  for (let k = 1; k < n; k++) {
    if (G.ti[k] < G.ti[i]) i = k;
    if (G.to[k] > G.to[e]) e = k;
  }
  const name = (f, t) => {
    if (f === 4 || f === 5) return null;
    const x = o[0] + d[0] * t - p.x,
      y = o[1] + d[1] * t - p.y,
      c = Math.cos(p.rot * RAD),
      s = Math.sin(p.rot * RAD),
      X = x * c + y * s,
      Y = -x * s + y * c,
      z = o[2] + d[2] * t - endZ(p, (2 * X) / p.l);
    if (round(p)) {
      if (z > (p.type === 'dome' ? p.h * 0.8 : p.h)) return null;
      return { k: 'dia', turn: (Math.round(Math.atan2(Y, X) / RAD / 45) * 45 + 360) % 360 };
    }
    if (f === 0) return { k: 'near' };
    if (f === 1) return { k: 'far' };
    if (p.type === 'tunnel' && f === 6 && Math.abs(Y) < p.w * 0.2) return null; // the top of the arch
    if (p.type === 'tunnel' || p.type === 'wedge' || f < 4) return { k: Y > 0 ? 'left' : 'right' };
    return { k: K.nearWall(p, X, Y, 0).s }; // a rounded corner
  };
  const f = name(G.fi[i], G.ti[i]) || name(G.fo[e], G.to[e]);
  if (!f) return null;
  if (f.k !== 'dia' && K.sides(p)[f.k].half < 0.45) return null; // too narrow to join
  return { id: p.id, ...f };
}
// its outline, to fill in the drawing
function facePoints(p, f) {
  const up = [],
    N = 10,
    out = [];
  let at, H = p.h;
  if (f.k === 'dia') {
    const R = p.type === 'dome' ? (z) => (p.l / 2) * Math.sqrt(1 - (z / p.h) ** 2) : () => p.l / 2;
    if (p.type === 'dome') H = p.h * 0.8;
    at = (e, z) => {
      const a = (f.turn + e * 22.5) * RAD;
      return [R(z) * Math.cos(a), R(z) * Math.sin(a), z];
    };
  } else {
    const S = K.sides(p)[f.k],
      rise = Math.min(p.w / 2, p.h * 0.7),
      s0 = p.h - rise,
      y = (z) => (p.type !== 'tunnel' || z <= s0 ? 1 : Math.sqrt(Math.max(0, 1 - ((z - s0) / rise) ** 2))),
      side = f.k === 'left' || f.k === 'right',
      r = p.type === 'room' || p.type === 'corridor' ? Math.min(p.r || 0, p.l / 2, p.w / 2) : 0;
    if (p.type === 'tunnel' && side) H = s0 + rise * 0.9;
    at = (e, z) => {
      const u = e * Math.max(0.2, S.half - r) * (side ? 1 : y(z)),
        k = side ? ((y(z) - 1) * p.w) / 2 : 0;
      return [S.c[0] + S.t[0] * u + S.n[0] * k, S.c[1] + S.t[1] * u + S.n[1] * k, z];
    };
  }
  for (let i = 0; i <= N; i++) up.push(H * Math.sin((i * Math.PI) / 2 / N));
  up.forEach((z) => out.push(at(-1, z)));
  for (let i = 1; i < N; i++) out.push(at(-1 + (2 * i) / N, H));
  up.reverse().forEach((z) => out.push(at(1, z)));
  for (let i = 1; i < N; i++) out.push(at(1 - (2 * i) / N, 0));
  return out.map(([X, Y, z]) => {
    const q = turned(p, X, Y);
    return [p.x + q[0], p.y + q[1], z + endZ(p, (2 * X) / p.l)];
  });
}
const same = (a, b) => (!a && !b) || (!!a && !!b && a.id === b.id && a.k === b.k && a.turn === b.turn);
export { round, faceName, seat, seatAll, isOn, joinTo, slide, faceAlong, facePoints, same };
