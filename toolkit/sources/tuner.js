// Instrument tuner: the nearest note and how far off it is.

import { detectPitch, noteName } from './pitch.js?v=23';

// a4: the frequency A above middle C is tuned to.
export function tuning(hz, a4 = 440) {
  const exact = 69 + 12 * Math.log2(hz / a4);
  const note = Math.round(exact);
  return { note, name: noteName(note), cents: Math.round((exact - note) * 100) };
}

export const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

// show(hz) about ten times a second while a clear note sounds.
export function createTuner(getContext, show) {
  let stream = null;
  let source = null;
  let timer = null;

  return {
    async start() {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const context = getContext();
      source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 4096; // long enough for a bass guitar's low notes
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let recent = [];
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const { hz } = detectPitch(samples, context.sampleRate,
          { MIN_HZ: 30, MAX_HZ: 1500, MIN_LEVEL: 0.004, CONFIDENCE: 0.9 });
        if (hz === null) { recent = []; return; } // the last reading stays on screen
        // A jump to another note starts afresh; otherwise take the middle of a few.
        if (recent.length && Math.abs(Math.log2(hz / recent.at(-1))) > 1 / 24) recent = [];
        recent = [...recent, hz].slice(-5);
        show(median(recent));
      }, 100);
    },
    stop() {
      clearInterval(timer);
      source?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
    },
  };
}
