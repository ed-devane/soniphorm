// The built-in test sounds.

function synthSound(kind, sr) {
  // built-in test sounds
  const len = ({ clap: 1.6, clap1: 3, pluck: 8, beat: 4, drone: 8, silence: 10 }[kind] * sr) | 0,
    x = new Float32Array(len);
  let s = 7;
  const R = () => {
    s = (s * 16807) % 2147483647;
    return s / 1073741823.5 - 1;
  };
  if (kind === 'silence') return x;
  if (kind === 'clap' || kind === 'clap1') {
    let lp = 0;
    // steady clapping, two and a half a second, or one clap with time to hear the space die away
    const n = kind === 'clap' ? 4 : 1;
    for (let k = 0; k < n; k++)
      for (let i = 0; i < sr * 0.09; i++) {
        const t = i / sr,
          e = Math.exp(-t * 90) + (t > 0.011 ? Math.exp(-(t - 0.011) * 70) : 0);
        lp += (R() - lp) * 0.55;
        x[((k * 0.4 * sr) | 0) + i + 200] = lp * e * 0.8;
      }
  } else if (kind === 'pluck') {
    [
      [0, 110],
      [0.5, 164.8],
      [1, 220],
      [1.5, 277.2],
      [2, 329.6],
      [3, 246.9],
      [4, 98],
      [4.5, 146.8],
      [5, 196],
      [5.5, 293.7],
      [6, 392],
    ].forEach(([at, f]) => {
      const N = Math.round(sr / f),
        b = new Float32Array(N).map(R);
      let j = 0,
        p = 0;
      const o = (at * sr) | 0;
      for (let i = 0; i < sr * 1.9 && o + i < len; i++) {
        const v = b[j];
        b[j] = 0.996 * (0.5 * v + 0.5 * p);
        p = v;
        j = (j + 1) % N;
        x[o + i] += v * 0.3 * Math.min(1, (sr * 1.9 - i) / 800);
      }
    });
  } else if (kind === 'beat') {
    for (let k = 0; k < 8; k++) {
      const o = (k * 0.5 * sr) | 0;
      if (k % 4 === 0 || k === 5)
        for (let i = 0; i < sr * 0.3 && o + i < len; i++) {
          const t = i / sr;
          x[o + i] += Math.sin(2 * Math.PI * (48 * t + 4.5 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 11) * 0.8;
        }
      if (k % 4 === 2)
        for (let i = 0; i < sr * 0.2; i++) {
          const t = i / sr;
          x[o + i] += (R() * 0.5 + Math.sin(2 * Math.PI * 190 * t) * 0.4) * Math.exp(-t * 24) * 0.7;
        }
      for (let i = 0; i < sr * 0.04; i++) x[o + i] += R() * Math.exp((-i / sr) * 120) * 0.14;
    }
  } else {
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let v = 0;
      [55, 82.5, 110, 165.25, 220.5].forEach((f, k) => {
        f = Math.round(f * 8) / 8;
        for (let h = 1; h < 7; h++)
          v += (Math.sin(2 * Math.PI * f * h * t + k) / h / (k + 2)) * (0.6 + 0.4 * Math.sin(((2 * Math.PI * t) / 8) * (k + 1)));
      });
      x[i] = v * 0.14;
    }
  }
  return x;
}
export { synthSound };
