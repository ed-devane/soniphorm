// A plain oscillator that plays one note at a time, for hearing the mic's notes.

export function createVoice(getContext, getOutput) {
  let osc = null;
  let gain = null;
  let playing = null;
  let wave = 'triangle';

  return {
    a4: 440,
    set wave(type) { wave = type; if (osc) osc.type = type; },
    play(midi) {
      if (midi === playing) return;
      playing = midi;
      if (midi === null) {
        gain?.gain.setTargetAtTime(0, getContext().currentTime, 0.03);
        return;
      }
      const context = getContext();
      if (!osc) {
        osc = context.createOscillator();
        gain = context.createGain();
        gain.gain.value = 0;
        osc.type = wave;
        osc.connect(gain).connect(getOutput());
        osc.start();
      }
      osc.frequency.setTargetAtTime(this.a4 * 2 ** ((midi - 69) / 12), context.currentTime, 0.008);
      gain.gain.setTargetAtTime(0.2, context.currentTime, 0.01);
    },
  };
}
