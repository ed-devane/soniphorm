// Distance from the source to the mic, and the extra dulling and quietening that comes with it.
// The room calculation already holds the true-to-life losses. This adds to them, because real air does little over a few metres.
import { K, Z, clamp } from './spaces.js';

// metres the sound travels to the mic, round corners if it has to
function pathTo(s, p, geo) {
  if (s.carry) return 0;
  const a = [p[0], p[1], Z],
    b = [s.lis[0], s.lis[1], Z],
    d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (d < 0.3) return d;
  const bent = K.around(geo, a, b); // empty when the mic is in plain view
  return bent.length ? bent[0].len : d;
}
const NEAR = 2; // closer than this nothing is added
// at 100%: 6 dB more for each doubling, and air that dulls 15 times as fast
const farGain = (s, d) => Math.pow(Math.max(1, d / NEAR), -s.dist / 100);
const farTone = (s, d) => clamp(8000 * Math.sqrt(33 / Math.max(0.01, 0.15 * s.dist * Math.max(0, d - NEAR))), 300, 20000);
const active = (s) => !s.carry && s.dist > 0;
export { pathTo, farGain, farTone, active };
