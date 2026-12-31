// A source that hangs above the floor and moves up and down: on a bungee cord, or steadily like an LFO.
// Everything here is worked out from the design alone. audio.js plays it live and render.js writes it to a file, with the same Motion.
import { K, clamp } from './spaces.js';

const G = 9.81,
  LOW = 0.15; // the speaker itself: as near to the floor as it gets
const BASE = { k: 'off', top: 3, cord: 1, sag: 0.5, last: 20, rep: true, low: 1, high: 3, rate: 0.5, shape: 'sine', sync: false, bpm: 100, beats: 2, dop: 300 };
const hangOf = (s) => ({ ...BASE, ...s.hang });
// a mic that travels with the source hears no movement
const hanging = (s) => !!s.hang && s.hang.k !== 'off' && !s.carry && s.parts.length > 0;
// how high it can hang above the floor under the source
function ceiling(s, geo) {
  const v = K.span(geo, s.src[0], s.src[1], s.src[2]);
  return v ? Math.max(0.5, Math.floor((v[1] - v[0] - 0.15) * 10) / 10) : 60;
}
// settings that suit the space, for when it is first switched on
function suited(s, geo, k) {
  const c = Math.min(ceiling(s, geo), 40);
  return { ...BASE, k, top: c, cord: +(c * 0.3).toFixed(1), sag: +Math.max(0.1, c * 0.12).toFixed(1), low: Math.min(1, c / 2), high: c };
}
// the settings as far as the space allows
function fitted(s, geo) {
  const h = hangOf(s),
    c = ceiling(s, geo);
  h.top = clamp(h.top, 0.5, c);
  h.cord = clamp(h.cord, 0, h.top);
  h.high = clamp(h.high, LOW, c);
  h.low = clamp(h.low, LOW, c);
  return h;
}
// lowest and highest place it can get to
function reach(h) {
  if (h.k === 'lfo') return [Math.min(h.low, h.high), Math.max(h.low, h.high)];
  const x = h.sag + Math.sqrt(h.sag * h.sag + 2 * h.sag * h.cord);
  return [Math.max(LOW, h.top - h.cord - x), h.top];
}
const restZ = (h) => (h.k === 'lfo' ? (h.low + h.high) / 2 : Math.max(LOW, h.top - h.cord - h.sag));
// the design with the source held where it hangs still
const atRest = (s, geo) => (hanging(s) ? { ...s, up: restZ(fitted(s, geo)) } : s);
const rateOf = (h) => (h.sync ? h.bpm / 60 / h.beats : h.rate); // times a second
const wave = {
  sine: (p) => 0.5 + 0.5 * Math.cos(2 * Math.PI * p),
  triangle: (p) => Math.abs(1 - 2 * p),
  drop: (p) => (p < 0.8 ? p / 0.8 : 1 - ((p - 0.8) / 0.2) ** 2), // hauled up slowly, let go
};
// where the speaker is, moment by moment. h may change at any time without a jump
class Motion {
  constructor(h) {
    this.z = h.k === 'lfo' ? h.high : h.top;
    this.v = 0;
    this.p = 0;
    this.t = 0; // since it was let go, or since the haul began
    this.up = false;
  }
  haul() {
    // back up, to be dropped again
    this.up = true;
    this.t = 0;
    this.from = this.z;
  }
  step(h, dt) {
    this.t += dt;
    if (h.k === 'lfo') {
      this.p = (this.p + dt * rateOf(h)) % 1;
      const to = h.low + (h.high - h.low) * (wave[h.shape] || wave.sine)(this.p),
        z = this.z + (to - this.z) * (1 - Math.exp(-dt / 0.012)); // never quite a jump
      this.v = (z - this.z) / dt;
      this.z = z;
      this.up = false;
      return z;
    }
    if (this.up) {
      const T = 1.2 + 0.15 * Math.abs(h.top - this.from),
        x = Math.min(1, this.t / T);
      this.z = this.from + (h.top - this.from) * x * x * (3 - 2 * x);
      this.v = 0;
      if (this.t > T + 0.3) {
        this.up = false;
        this.t = 0;
      }
      return this.z;
    }
    const n = Math.max(1, Math.ceil(dt / 0.001)),
      d = dt / n,
      loss = 8 / h.last; // almost still after `last` seconds
    for (let i = 0; i < n; i++) {
      const ext = h.top - h.cord - this.z; // how far the cord is stretched; slack below 0
      this.v += (-G + (ext > 0 ? (G / h.sag) * ext - this.v * loss : 0)) * d;
      this.z += this.v * d;
      if (this.z < LOW) {
        this.z = LOW; // hits the floor
        this.v = this.v < -0.3 ? -this.v * 0.45 : 0;
      } else if (this.z > h.top) {
        this.z = h.top;
        this.v = -Math.abs(this.v) * 0.3;
      }
    }
    if (h.rep && this.t > h.last) this.haul();
    return this.z;
  }
}
// heights to work the space out at, close enough together to fade from one to the next
function stopsOf([lo, hi], most) {
  const n = clamp(Math.ceil((hi - lo) / 0.7) + 1, 2, most);
  return hi - lo < 0.05 ? [hi] : Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
}
// how loud each of those sounds with the source at height z. has: which of them are ready
function shares(zs, z, has = () => true) {
  let a = -1,
    b = -1;
  zs.forEach((q, i) => {
    if (!has(i)) return;
    if (q <= z) a = i;
    else if (b < 0) b = i;
  });
  const g = new Array(zs.length).fill(0);
  if (a < 0 || b < 0) {
    if (a >= 0 || b >= 0) g[Math.max(a, b)] = 1;
    return g;
  }
  const f = ((z - zs[a]) / (zs[b] - zs[a])) * (Math.PI / 2);
  g[a] = Math.cos(f);
  g[b] = Math.sin(f);
  return g;
}
// the direct sound for heights in between, from places worked out beforehand. at(z) gives the row of numbers `look` made
function table([lo, hi], look, n = 48) {
  const R = Array.from({ length: n + 1 }, (_, i) => look(lo + ((hi - lo) * i) / n));
  return {
    rows: R,
    at(z) {
      const x = hi > lo ? clamp((z - lo) / (hi - lo), 0, 1) * n : 0,
        i = Math.min(n - 1, Math.floor(x)),
        f = x - i;
      return R[i].map((v, k) => v + (R[i + 1][k] - v) * f);
    },
  };
}
// extra delay for the Doppler effect, on top of what the direct sound has by itself (100%). m: metres to the mic, of [nearest, farthest]
const lag = (h, m, [near, far]) => ((h.dop / 100 - 1) * (m - (h.dop >= 100 ? near : far))) / 343;
export { hangOf, hanging, ceiling, suited, fitted, reach, restZ, atRest, rateOf, Motion, stopsOf, shares, table, lag };
