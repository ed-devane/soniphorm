// The walked route and the walls around it.
import { app } from './app.js';
import { $, K, RAD, Z, clamp, NAMES } from './spaces.js';
import { plane } from './view.js';
import { walkPath } from './path.js';

const rlen = (R = walkPath(app.scene)) => R.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - R[i - 1][0], p[1] - R[i - 1][1]) : 0), 0);
function pt(d, R) {
  for (let i = 1; i < R.length; i++) {
    const l = Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]);
    if (d <= l || i === R.length - 1) {
      const t = l ? clamp(d / l, 0, 1) : 0;
      return [R[i - 1][0] + (R[i][0] - R[i - 1][0]) * t, R[i - 1][1] + (R[i][1] - R[i - 1][1]) * t];
    }
    d -= l;
  }
  return R[0];
}
function along(d, s = app.scene) {
  const R = walkPath(s),
    T = rlen(R),
    a = pt(Math.max(0, d - 0.8), R),
    b = pt(Math.min(T, d + 0.8), R),
    h = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return { p: pt(d, R), h, a: h + s.face * RAD };
}
const partAt = () => {
  const p = pt(app.distance, walkPath(app.scene)),
    i = K.inside(plane, p[0], p[1], Z);
  return i < 0 ? null : app.scene.parts[i];
};
const around = (p) => {
  const r = [];
  for (let i = 0; i < 40; i++) {
    const h = K.hit(plane, p[0], p[1], Z, Math.cos((i * Math.PI) / 20 + 0.01), Math.sin((i * Math.PI) / 20 + 0.01), 0);
    if (h) r.push(h.t);
  }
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
    profile.push(r.length ? r.reduce((a, b) => a + Math.min(b, 40), 0) / 40 : 0);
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
