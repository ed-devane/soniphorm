// The walked route and the walls around it.
import { app } from './app.js';
import { $, K, RAD, Z, clamp, NAMES } from './spaces.js';
import { plane, geo } from './view.js';
import { srcAt, tilted } from './height.js';
import { walkPath } from './path.js';

// from one point of the way to the next, up and down included
const gap = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] || 0) - (a[2] || 0));
const rlen = (R = walkPath(app.scene)) => R.reduce((a, p, i) => (i ? a + gap(R[i - 1], p) : 0), 0);
function pt(d, R) {
  for (let i = 1; i < R.length; i++) {
    const l = gap(R[i - 1], R[i]);
    if (d <= l || i === R.length - 1) {
      const t = l ? clamp(d / l, 0, 1) : 0;
      return [0, 1, 2].map((k) => (R[i - 1][k] || 0) + ((R[i][k] || 0) - (R[i - 1][k] || 0)) * t);
    }
    d -= l;
  }
  return R[0];
}
function along(d, s = app.scene) {
  const R = walkPath(s),
    T = rlen(R);
  let a, b;
  // on the way straight down it keeps facing the way it was going
  for (let r = 0.8; ; r *= 1.5) {
    a = pt(Math.max(0, d - r), R);
    b = pt(Math.min(T, d + r), R);
    if (r > T || Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.3) break;
  }
  const h = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return { p: pt(d, R), h, a: h + s.face * RAD };
}
const partAt = () => {
  const p = pt(app.distance, walkPath(app.scene)),
    i = K.inside(geo, ...srcAt(app.scene, geo, p));
  return i < 0 ? null : app.scene.parts[i];
};
const around = (p) => {
  const r = [],
    tilt = tilted(app.scene.parts), // then along the real floor, not in plan
    q = tilt ? srcAt(app.scene, geo, p) : [p[0], p[1], Z],
    on = tilt ? K.inside(geo, ...q) : -1,
    { gx, gy } = on < 0 ? { gx: 0, gy: 0 } : geo.P.find((P) => P.own === on),
    below = tilt && K.span(geo, ...q),
    air = below ? clamp((q[2] - below[0] - 2) / 2, 0, 1) : 0; // off the floor, as on the way down a shaft: up and down count too
  for (let i = 0; i < 40; i++) {
    const x = Math.cos((i * Math.PI) / 20 + 0.01),
      y = Math.sin((i * Math.PI) / 20 + 0.01),
      e = air * Math.asin(1 - (2 * (((i * 13) % 40) + 0.5)) / 40),
      z = (1 - air) * (gx * x + gy * y) + Math.tan(e),
      m = Math.hypot(1, z),
      h = K.hit(tilt ? geo : plane, ...q, x / m, y / m, z / m);
    if (h) r.push(h.t);
  }
  if (air)
    [1, -1].forEach((z) => {
      const h = K.hit(geo, ...q, 0, 0, z);
      if (h) r.push(air < 1 && r.length ? h.t * air + r[0] * (1 - air) : h.t);
    });
  return r;
};
let nowId = -2;
function nowBox() {
  const p = pt(app.distance, walkPath(app.scene)),
    q = partAt(),
    r = around(p),
    ms = (x) => Math.round(((2 * x) / 343) * 1000) + ' ms';
  if ($('nw')) {
    $('nw').textContent = q ? 'Now in the ' + NAMES[q.type].toLowerCase() : 'Now in open air';
    $('n1').textContent = r.length ? ms(Math.min(...r)) : 'none';
    $('n2').textContent = r.length ? ms(Math.max(...r)) : 'none';
  }
  $('pos').textContent = `${(app.distance / app.scene.speed).toFixed(0)} of ${(rlen() / app.scene.speed).toFixed(0)} s, ${app.distance.toFixed(0)} of ${rlen().toFixed(0)} m`;
  $('seek').value = rlen() ? (app.distance / rlen()) * 1000 : 0;
  nowId = q ? q.id : -1;
}
let profile = [];
function makeProfile() {
  const R = walkPath(app.scene),
    T = rlen(R);
  profile = [];
  for (let i = 0; i <= 150; i++) {
    const r = around(pt((T * i) / 150, R));
    profile.push(r.length ? r.reduce((a, b) => a + Math.min(b, 40), 0) / Math.max(40, r.length) : 0);
  }
}
function drawProfile() {
  const c = $('prof').firstElementChild,
    w = c.clientWidth,
    h = 74,
    d = Math.min(2, devicePixelRatio || 1);
  if (!w) return;
  c.width = w * d;
  c.height = h * d;
  const g = c.getContext('2d');
  g.scale(d, d);
  const M = Math.max(4, ...profile),
    y = (v) => Math.max(1, (v / M) * 34);
  // grey until worked out: the black part grows with the calculation
  const shape = new Path2D();
  profile.forEach((v, i) => shape.lineTo((i / 150) * w, 37 - y(v)));
  [...profile].reverse().forEach((v, i) => shape.lineTo(((150 - i) / 150) * w, 37 + y(v)));
  g.fillStyle = '#d0d3d9';
  g.fill(shape);
  g.save();
  g.beginPath();
  g.rect(0, 0, (app.ready || 0) * w, h);
  g.clip();
  g.fillStyle = '#111';
  g.fill(shape);
  g.restore();
  g.fillStyle = '#4f46e5';
  g.fillRect((rlen() ? app.distance / rlen() : 0) * w - 1, 0, 3, h);
}
export { rlen, pt, along, partAt, nowId, nowBox, makeProfile, drawProfile };
