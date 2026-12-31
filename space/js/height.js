// Heights. The design is laid out in plan; the source and the mic are held a set height above whatever floor is under them.
import { K, RAD, clamp } from './spaces.js';

const DEEP = 60; // how far up or down a part may be, in metres
const slopes = (p) => p.type === 'tunnel' || p.type === 'corridor' || p.type === 'wedge';
// Points in the design are [x, y, floor]: the third number tells which floor they are on where there are several above each other.
// On the way down a drop it is the height reached. footAt: where the feet are; without a third number on the lowest floor
const footAt = (G, p) => {
  const v = K.span(G, p[0], p[1], p[2]);
  return v ? Math.max(v[0], Math.min(p[2] === undefined ? v[0] : p[2], v[1] - 0.2)) : K.ground(G, p[0], p[1]);
};
const heldAt = (G, p, up) => {
  const v = K.span(G, p[0], p[1], p[2]),
    f = footAt(G, p);
  return [p[0], p[1], v ? f + Math.max(0.05, Math.min(up, v[1] - f - 0.1)) : f + up];
};
const srcAt = (s, G, p) => heldAt(G, p, s.up);
// p: where the source is, for a mic that travels with it
const micAt3 = (s, G, p) => (s.carry ? srcAt(s, G, p) : heldAt(G, s.lis, s.micUp));
// the point, on the floor nearest to where it was
const onFloor = (G, p) => {
  const v = K.span(G, p[0], p[1], p[2]);
  return [p[0], p[1], Math.round((v ? v[0] : K.ground(G, p[0], p[1])) * 1e4) / 1e4 || 0];
};
// the floor of a part at a place in the design
const floorIn = (p, x, y) => (p.z || 0) + ((p.rise || 0) * ((x - p.x) * Math.cos(p.rot * RAD) + (y - p.y) * Math.sin(p.rot * RAD))) / p.l;
// the same parts all on one flat floor: walking is worked out in plan
const levelled = (parts) => parts.map((p) => (p.z || p.rise ? { ...p, z: 0, rise: 0 } : p));
const tilted = (parts) => parts.some((p) => p.z || p.rise);
// floor height at the near (-1) or far (1) end
const endZ = (p, e) => (p.z || 0) + (e * (p.rise || 0)) / 2;
// moves one end up or down and leaves the other where it is. No steeper than 45 degrees
function setEnd(p, e, z) {
  const other = endZ(p, -e),
    d = clamp(clamp(z, -DEEP, DEEP) - other, -p.l, p.l);
  p.rise = e * d;
  p.z = other + d / 2;
}
const endXY = (p, e, gap = 0) => [p.x + e * (p.l / 2 - gap) * Math.cos(p.rot * RAD), p.y + e * (p.l / 2 - gap) * Math.sin(p.rot * RAD)];
// everything in a design that stands on a floor
const standers = (s) => [s.src, s.lis, ...s.route];
// raises a part by dz (parts that are on it follow by themselves), and with it the ends of the tunnels and corridors that open into it
function raise(parts, p, dz, on = () => false, pts = []) {
  const all = K.compile(parts),
    // the mic, source and route points that stand in it go along
    riders = pts.filter((q) => {
      const r = parts[K.inside(all, q[0], q[1], footAt(all, q) + 0.3)];
      return r && (r === p || on(r));
    }),
    G = K.compile([{ ...p, doors: [] }]),
    to = clamp((p.z || 0) + dz, -DEEP, DEEP),
    d = to - (p.z || 0);
  for (const q of parts) {
    if (q === p || !slopes(q) || on(q)) continue;
    const joined = [-1, 1].filter((e) => [0.3, q.h / 2, q.h - 0.3].some((h) => K.inside(G, ...endXY(q, e, 0.02), endZ(q, e) + h) >= 0));
    if (joined.length === 2) q.z = (q.z || 0) + d;
    else if (joined.length) setEnd(q, joined[0], endZ(q, joined[0]) + d);
  }
  p.z = to;
  riders.forEach((q) => (q[2] = (q[2] || 0) + d));
}
const angle = (p) => Math.round(Math.atan(Math.abs(p.rise || 0) / p.l) / RAD);
export { DEEP, slopes, footAt, heldAt, onFloor, floorIn, standers, srcAt, micAt3, levelled, tilted, endZ, setEnd, raise, angle };
