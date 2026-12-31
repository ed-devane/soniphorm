// Heights. The design is laid out in plan; the source and the mic are held a set height above whatever floor is under them.
import { K, RAD, clamp } from './spaces.js';

const DEEP = 60; // how far up or down a part may be, in metres
const slopes = (p) => p.type === 'tunnel' || p.type === 'corridor' || p.type === 'wedge';
// p may have a third number, for a source on its way down a drop: metres above its usual height
const srcAt = (s, G, p) => {
  const z = K.ear(G, p[0], p[1], s.up);
  if (!p[2]) return [p[0], p[1], z];
  const v = K.span(G, p[0], p[1]);
  return [p[0], p[1], v ? Math.max(z, Math.min(z + p[2], v[1] - 0.1)) : z + p[2]];
};
// p: where the source is, for a mic that travels with it
const micAt3 = (s, G, p) => (s.carry ? srcAt(s, G, p) : [s.lis[0], s.lis[1], K.ear(G, s.lis[0], s.lis[1], s.micUp)]);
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
// raises a part by dz (parts that are on it follow by themselves), and with it the ends of the tunnels and corridors that open into it
function raise(parts, p, dz, on = () => false) {
  const G = K.compile([{ ...p, doors: [] }]),
    to = clamp((p.z || 0) + dz, -DEEP, DEEP),
    d = to - (p.z || 0);
  for (const q of parts) {
    if (q === p || !slopes(q) || on(q)) continue;
    const joined = [-1, 1].filter((e) => [0.3, q.h / 2, q.h - 0.3].some((h) => K.inside(G, ...endXY(q, e, 0.02), endZ(q, e) + h) >= 0));
    if (joined.length === 2) q.z = (q.z || 0) + d;
    else if (joined.length) setEnd(q, joined[0], endZ(q, joined[0]) + d);
  }
  p.z = to;
}
const angle = (p) => Math.round(Math.atan(Math.abs(p.rise || 0) / p.l) / RAD);
export { DEEP, slopes, srcAt, micAt3, levelled, tilted, endZ, setEnd, raise, angle };
