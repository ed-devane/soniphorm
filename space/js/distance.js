// Distance from the source to the mic, and the extra dulling and quietening that comes with it.
// The room calculation already holds the true-to-life losses. This adds to them, because real air does little over a few metres.
import { K, clamp } from './spaces.js';
import { srcAt, micAt3 } from './height.js';
import { onFoot } from './path.js';

// metres the sound travels to the mic, round corners if it has to
function pathTo(s, p, geo) {
  if (s.carry) return 0;
  const a = srcAt(s, geo, p),
    b = micAt3(s, geo, p),
    d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  if (d < 0.3) return d;
  const bent = K.around(geo, a, b); // empty when the mic is in plain view
  if (bent.length) return bent[0].len;
  const h = K.hit(geo, ...a, ...a.map((v, i) => (b[i] - v) / d));
  // too many corners, floors or tunnels in between: as far as it is on foot, not straight through the ground
  return h && h.t < d - 0.01 ? Math.max(d, onFoot(s, p, s.lis)) : d;
}
const NEAR = 2; // closer than this nothing is added
// at 100%: 0.6 dB more for each metre, and air that dulls 10 times as fast. The spreading of sound, 6 dB for each doubling, falls
// fast close by and hardly at all far off. A steady loss per metre tapers the far end without making the near end steeper
const farGain = (s, d) => Math.pow(10, (-0.006 * s.dist * Math.max(0, d - NEAR)) / 20);
const farTone = (s, d) => clamp(8000 * Math.sqrt(33 / Math.max(0.01, 0.1 * s.dist * Math.max(0, d - NEAR))), 300, 20000);
const active = (s) => !s.carry && s.dist > 0;
export { pathTo, farGain, farTone, active };
