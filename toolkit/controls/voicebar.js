// The settings of one Voice, shown inside its box in the patch: what it listens to, where it
// plays, its sound, and mapping its MIDI controllers one at a time.

import { CC } from '../outputs/instrument.js?v=110';

const SOUNDS = [['triangle', 'Soft'], ['sine', 'Pure'], ['square', 'Hollow'], ['sawtooth', 'Bright']];
const WHERE = [['here', 'Here'], ['midi', 'MIDI'], ['both', 'Both']];
const MAPPED = [['range', 'Range'], ['tone', 'Tone'], ['length', 'Length'], ['loud', 'Loud']];

const make = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

// change() after from, out or sound; map(socket) starts or ends mapping; remove() if it may go.
export function voiceBar(voice, { connected, change, map, remove }) {
  const bar = make('div', 'vb');
  function row(label, options, value, pick) {
    const group = make('div', 'vb-choice');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', `Voice ${voice.number} ${label}`);
    for (const [id, text] of options) {
      const button = make('button', '', text);
      button.type = 'button';
      button.setAttribute('aria-pressed', id === value);
      button.addEventListener('click', () => pick(id));
      group.append(button);
    }
    bar.append(make('span', 'vb-label', label), group);
  }
  row('From', [[0, 'Live'], [1, '1'], [2, '2'], [3, '3'], [4, '4']], voice.from, (v) => { voice.from = v; change(); });
  row('Sound', SOUNDS, voice.wave, (v) => { voice.wave = v; change(); });
  row('Octave', [[-2, '-2'], [-1, '-1'], [0, '0'], [1, '+1'], [2, '+2']], voice.octave, (v) => { voice.octave = v; change(); });
  row('Out', WHERE, voice.out, (v) => { voice.out = v; if (v === 'here' && voice.mapping) map(null); change(); });
  if (voice.out !== 'here') {
    row('Map', MAPPED, voice.mapping, (v) => map(v === voice.mapping ? null : v));
    if (voice.mapping) {
      const slider = make('input');
      Object.assign(slider, { type: 'range', min: 0, max: 1, step: 0.01, value: 0.5 });
      slider.setAttribute('aria-label', 'Move the controller being mapped');
      slider.addEventListener('input', () => voice.nudge(Number(slider.value)));
      bar.append(make('span', 'vb-label', 'CC ' + CC[voice.mapping]), slider,
        make('p', 'vb-note', `Only this is being sent, on channel ${voice.number}. Move the slider to map it, then press it again.`));
    }
    if (!connected) bar.append(make('p', 'vb-note', 'Nothing to send to yet: connect MIDI out in the menu.'));
  }
  if (remove) {
    const gone = make('button', 'vb-remove', 'Remove voice');
    gone.type = 'button';
    gone.addEventListener('click', remove);
    bar.append(gone);
  }
  return bar;
}
