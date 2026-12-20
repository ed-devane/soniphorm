// Which key a set of notes is in, and snapping notes to a scale.
// No browser code here.

export const ROOTS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export const SCALES = {
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  majorPent: { label: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  minorPent: { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
};

// How strongly each step is usually felt in a key (Krumhansl and Kessler).
const PROFILES = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};

function alike(a, b) {
  const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  const ma = mean(a), mb = mean(b);
  let both = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    both += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? both / Math.sqrt(aa * bb) : 0;
}

// heard: how long each of the 12 note names was heard (index 0 is C).
// Returns all 24 major and minor keys, best match first.
export function guessKeys(heard) {
  if (!heard.some(Boolean)) return [];
  const keys = [];
  for (const [scale, profile] of Object.entries(PROFILES)) {
    for (let root = 0; root < 12; root++) {
      const turned = heard.map((_, i) => heard[(root + i) % 12]);
      keys.push({ root, scale, score: alike(turned, profile) });
    }
  }
  return keys.sort((a, b) => b.score - a.score);
}

// The note names (0 to 11) a scale allows. "played" is used for the scale of
// that name. An empty list means no snapping.
export function allowedNotes(root, scale, played = []) {
  if (scale === 'played') return played;
  return SCALES[scale] ? SCALES[scale].steps.map((step) => (root + step) % 12) : [];
}

// Note number i (0 to 3) for zones and triggers: the first, third and fifth of
// the scale from the key's note, then the octave. C E G C when nothing is chosen.
export function degreeNote(i, root, allowed) {
  if (!allowed.length) return [60, 64, 67, 72][i];
  const above = allowed.map((n) => (n - root + 12) % 12).sort((a, b) => a - b);
  const step = [0, 2, 4, above.length][i];
  return 60 + root + above[step % above.length] + 12 * Math.floor(step / above.length);
}

// The nearest allowed note; halfway goes down.
export function snap(midi, allowed) {
  if (!allowed.length) return midi;
  for (let away = 0; away <= 11; away++) {
    for (const note of [midi - away, midi + away]) {
      if (allowed.includes(((note % 12) + 12) % 12)) return note;
    }
  }
  return midi;
}
