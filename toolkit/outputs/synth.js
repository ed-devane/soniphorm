// On-phone sound: one held tone and the plucked notes.

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// One note for each camera zone, up to 4 by 4: C major pentatonic going up.
export const NOTES = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96];

export function createSynth(getContext, getOutput) {
  let out = null;
  let drone = null;
  let filter = null;
  let droneGain = null;
  let bright = 0.6;
  let wave = 'triangle';

  function build() {
    if (out) return;
    const c = getContext();
    out = c.createGain();
    out.gain.value = 0.5;
    out.connect(getOutput());
    filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    drone = c.createOscillator();
    drone.type = wave;
    droneGain = c.createGain();
    droneGain.gain.value = 0;
    drone.connect(filter).connect(droneGain).connect(out);
    drone.start();
    setBright(bright);
  }
  function setBright(v) {
    bright = v;
    filter?.frequency.setTargetAtTime(200 * 2 ** (v * 5), getContext().currentTime, 0.03);
  }
  function pluck(midi, loudness = 1) {
    const c = getContext();
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = wave;
    osc.frequency.value = hz(midi);
    gain.gain.setValueAtTime(0.5 * loudness, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.6);
    osc.connect(gain).connect(out);
    osc.start();
    osc.stop(c.currentTime + 0.65);
  }

  const synth = {
    id: 'synth',
    name: 'Sound',
    set wave(type) { wave = type; if (drone) drone.type = type; },
    targets: [
      { id: 'synth.pitch', label: 'Tone: pitch', kind: 'value' },
      { id: 'synth.bright', label: 'Tone: brightness', kind: 'value' },
      { id: 'synth.notes', label: 'Play notes (a note for each zone)', kind: 'trigger' },
      ...NOTES.map((_, i) => ({ id: 'synth.note' + (i + 1), label: 'Play note ' + (i + 1), kind: 'trigger' })),
    ],
    set(target, value, from, exact, route) {
      build();
      if (target === 'synth.pitch') {
        const t = getContext().currentTime;
        drone.frequency.setTargetAtTime(hz(48 + value * 24), t, 0.03);
        droneGain.gain.setTargetAtTime(0.25, t, 0.05);
      } else if (target === 'synth.bright') setBright(value);
      else if (value && NOTES[Number(target.slice('synth.note'.length)) - 1]) pluck(route?.plays ?? NOTES[Number(target.slice('synth.note'.length)) - 1], route?.velocity ?? 1); // plays: a note chosen for this route
    },
    hush() { droneGain?.gain.setTargetAtTime(0, getContext().currentTime, 0.05); },
  };
  return synth;
}
