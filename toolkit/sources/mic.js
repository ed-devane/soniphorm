// Microphone: level, gate (on while loud enough) and note. A note is only
// reported while the gate is open and it falls inside the chosen range.

import { detectPitch, createNoteTracker } from './pitch.js?v=29';
import { every } from '../clock.js?v=109';

export function createMic(getContext) {
  let stream = null;
  let source = null;
  let timer = null;
  let open = false;
  let send = null;

  const mic = {
    id: 'mic',
    name: 'Microphone',
    gate: 0.08, // loudness that opens the gate, set by the slider
    low: 36, // lowest and highest note listened for (MIDI numbers), set by the range slider
    high: 72,
    settle: 80, // milliseconds a note must hold before it's sent
    onHeard: () => {}, // told the steady note (in or out of the range, or null) and its level
    onNote: () => {}, // told the steady note inside the range, or null, about 25 times a second
    signals: [
      { id: 'mic.gate', label: 'Gate' },
      { id: 'mic.level', label: 'Level' },
      { id: 'mic.note', label: 'Note' },
    ],
    async start(emit) {
      send = emit;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const context = getContext();
      source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const track = createNoteTracker(2);
      const trackHeard = createNoteTracker(2);

      timer = every(40, () => {
        analyser.getFloatTimeDomainData(samples);
        const found = detectPitch(samples, context.sampleRate,
          { MIN_HZ: 65, MAX_HZ: 1100, MIN_LEVEL: 0.01, CONFIDENCE: 0.8 });
        const level = Math.min(1, found.level * 4);
        emit('mic.level', level);
        const next = open ? level > mic.gate * 0.6 : level > mic.gate;
        if (next !== open) { open = next; emit('mic.gate', open ? 1 : 0); }
        mic.onHeard(trackHeard(open ? found.midi : null), level);
        const wanted = open && found.midi >= mic.low && found.midi <= mic.high ? found.midi : null;
        const need = Math.max(1, Math.round(mic.settle / 40)); // readings are 40 ms apart
        // Silence is taken sooner, so long smoothing doesn't leave notes hanging.
        mic.onNote(track(wanted, wanted === null ? Math.min(3, need) : need));
      });
    },
    stop() {
      timer?.();
      mic.onHeard(null, 0);
      mic.onNote(null);
      source?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      if (open) { open = false; send('mic.gate', 0); }
    },
  };
  return mic;
}
