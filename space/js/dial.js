// The mic seen from above, as a disc to turn. It lines up with the main view, so left on the disc is left in the drawing.
import { app } from './app.js';
import { K, RAD } from './spaces.js';
import { rig, micAz, norm } from './state.js';
import { V, here } from './view.js';

const CX = 120,
  CY = 104,
  RING = 86;
const at = (r, th, x = CX, y = CY) => [x + r * Math.sin(th - V.yaw * RAD), y + r * Math.cos(th - V.yaw * RAD)];
const xy = (p) => p.map((v) => v.toFixed(1)).join(' ');
const toSource = (s, H) => Math.atan2(H.p[1] - s.lis[1], H.p[0] - s.lis[0]);
function dial() {
  const s = app.scene,
    H = here(),
    R = rig(s, H.a),
    a = R.az,
    tip = at(RING, a);
  let g = '';
  for (let i = 0; i < 24; i++) g += `<path d="M${xy(at(RING - (i % 6 ? 4 : 9), (i * Math.PI) / 12))}L${xy(at(RING, (i * Math.PI) / 12))}"/>`;
  let mics = '';
  if (R.ears) {
    const l = at(23, a + Math.PI / 2),
      r = at(23, a - Math.PI / 2);
    mics =
      `<path d="M${xy(at(21, a + 0.35))}L${xy(at(31, a))}L${xy(at(21, a - 0.35))}" fill="#15803d" stroke="none"/><circle cx="${CX}" cy="${CY}" r="22" fill="#fff" stroke="#15803d" stroke-width="2.5"/>` +
      [l, r].map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="5" fill="#15803d"/>`).join('') +
      [
        [a + Math.PI / 2, 'L'],
        [a - Math.PI / 2, 'R'],
      ]
        .map(([th, t]) => label(at(42, th), t))
        .join('');
  } else {
    const off = R.gap ? 6 + 26 * Math.sqrt(R.gap / 3) : 0; // not to scale: it only has to read as close or far
    mics = K.capsules(R)
      .map((c, i) => {
        const side = a + (i ? -1 : 1) * (Math.PI / 2),
          o = at(off, side),
          own = a + ((i ? -1 : 1) * R.ang) / 2;
        let d = '';
        for (let k = 0; k <= 72; k++) d += (k ? 'L' : 'M') + xy(at(40 * Math.abs(R.A + (1 - R.A) * Math.cos(k * 5 * RAD)), own + k * 5 * RAD, ...o));
        const t = R.ang > 0.2 ? at(54, own, ...o) : at(off + 52, side);
        return `<path d="${d}Z" stroke="#15803d" stroke-width="2" fill="#15803d" fill-opacity=".08"${i ? ' stroke-dasharray="5 3"' : ''}/><circle cx="${o[0].toFixed(1)}" cy="${o[1].toFixed(1)}" r="4" fill="#15803d"/>${label(t, i ? 'R' : 'L')}`;
      })
      .join('');
  }
  const m = Math.hypot(H.p[0] - s.lis[0], H.p[1] - s.lis[1]),
    src = s.carry || m < 0.3 ? '' : at(RING, toSource(s, H));
  return `<svg viewBox="0 0 240 208" style="width:100%;display:block" fill="none" aria-hidden="true"><g stroke="#b9bcc3"><circle cx="${CX}" cy="${CY}" r="${RING}"/>${g}</g>${mics}${src ? `<circle cx="${src[0].toFixed(1)}" cy="${src[1].toFixed(1)}" r="6" fill="#d97706"/>` : ''}<path d="M${xy(at(RING - 24, a))}L${xy(tip)}" stroke="#15803d" stroke-width="3"/><circle cx="${tip[0].toFixed(1)}" cy="${tip[1].toFixed(1)}" r="9" fill="#fff" stroke="#15803d" stroke-width="3"/></svg>`;
}
const label = (p, t) =>
  `<text x="${p[0].toFixed(1)}" y="${(p[1] + 5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="600" fill="#15803d">${t}</text>`;
// where the source is, as the mic hears it
function dialText() {
  const s = app.scene,
    H = here(),
    of = (d, zero, back, tail) => (d < 3 || d > 357 ? zero : Math.abs(d - 180) < 3 ? back : `${d < 180 ? d : 360 - d}° to the ${d < 180 ? 'left' : 'right'}${tail}`);
  if (s.carry) return 'Mic points ' + of(norm(s.maz), 'the same way as the source', 'behind the source', ' of the source');
  if (Math.hypot(H.p[0] - s.lis[0], H.p[1] - s.lis[1], (H.p[2] || 0) - (s.lis[2] || 0)) < 0.3) return 'The source is at the mic';
  return 'Source is ' + of(norm((toSource(s, H) - micAz(s, H.a)) / RAD), 'straight ahead', 'straight behind', '');
}
// a place on the disc, in the drawing's own units, as a direction for the mic
const dialAz = (x, y) => norm((Math.atan2(x - CX, y - CY) + V.yaw * RAD - (app.scene.carry ? here().a : 0)) / RAD);
export { dial, dialText, dialAz };
