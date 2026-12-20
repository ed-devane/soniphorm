// Which note is being played. Adapted for live sound from "Sound to Notes", the
// recording analyser made by a participant (Tina) with ChatGPT. It follows the
// same idea: skip quiet moments, compare the sound with a delayed copy of itself
// to find how often it repeats, and ignore results it isn't sure about.
//
// Changed from the original: it takes the first strong repeat rather than the
// very strongest, which avoids answers an octave or more too low.

export const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

// Note numbers are MIDI numbers: 60 is middle C, 69 is A at 440 Hz.
export const noteName = (midi) => NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);

export const loudness = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

// How alike the sound is to itself a number of samples ("lag") later, -1 to 1.
function likeness(x, lag) {
  let both = 0, first = 0, second = 0;
  for (let i = 0; i < x.length - lag; i++) {
    const u = x[i], v = x[i + lag];
    both += u * v;
    first += u * u;
    second += v * v;
  }
  return first > 0 && second > 0 ? both / Math.sqrt(first * second) : 0;
}

// samples: a short stretch of sound. Returns { level, hz, midi, confidence };
// hz and midi are null if there is no clear note.
export function detectPitch(samples, sampleRate, { MIN_HZ, MAX_HZ, MIN_LEVEL, CONFIDENCE }) {
  const mean = samples.reduce((sum, v) => sum + v, 0) / samples.length;
  const x = Float32Array.from(samples, (v) => v - mean);
  const level = loudness(x);
  const nothing = (confidence = 0) => ({ level, hz: null, midi: null, confidence });
  if (level < MIN_LEVEL) return nothing();

  const minLag = Math.max(2, Math.floor(sampleRate / MAX_HZ));
  const maxLag = Math.min(Math.ceil(sampleRate / MIN_HZ), x.length >> 1);
  const scores = new Float32Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) scores[lag] = likeness(x, lag);

  const peaks = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (scores[lag] >= scores[lag - 1] && scores[lag] > scores[lag + 1]) peaks.push(lag);
  }
  const best = Math.max(0, ...peaks.map((lag) => scores[lag]));
  if (best < CONFIDENCE) return nothing(best);
  const lag = peaks.find((peak) => scores[peak] >= 0.9 * best);

  // The true repeat usually falls between two samples: estimate where.
  const before = scores[lag - 1], here = scores[lag], after = scores[lag + 1];
  const bend = before - 2 * here + after;
  const shift = Math.abs(bend) > 1e-8 ? 0.5 * (before - after) / bend : 0;
  const hz = sampleRate / (lag + Math.max(-0.5, Math.min(0.5, shift)));
  return { level, hz, midi: Math.round(69 + 12 * Math.log2(hz / 440)), confidence: here };
}

// Steadies the readings: a note (or silence) must be heard "hold" times in a row
// before it counts, so single wrong readings are ignored.
export function createNoteTracker(hold) {
  let note = null;
  let candidate = null;
  let times = 0;
  return (midi, need = hold) => {
    times = midi === candidate ? times + 1 : 1;
    candidate = midi;
    if (times >= need) note = candidate;
    return note;
  };
}
