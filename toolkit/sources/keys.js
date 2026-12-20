// A one octave piano keyboard, C to C. One note at a time.

import { NAMES } from './pitch.js?v=27';

// press(midi) when a key goes down or the finger slides to another, press(null)
// when it lifts.
export function createKeys(box, press) {
  let octave = 4; // the octave of the left-hand C (4 is middle C)
  let held = null;
  const keys = [];
  let white = 0;
  for (let step = 0; step <= 12; step++) {
    const key = document.createElement('button');
    const black = NAMES[step % 12].length > 1;
    key.type = 'button';
    key.className = black ? 'key black' : 'key';
    key.dataset.step = step;
    if (black) key.style.left = `${white * 12.5 - 4}%`;
    else white++;
    keys.push(key);
    box.append(key);
  }

  const base = () => 12 * (octave + 1); // MIDI number of the left-hand C
  function label() {
    keys.forEach((key, step) => key.setAttribute('aria-label', NAMES[step % 12] + (octave + (step === 12 ? 1 : 0))));
  }
  label();

  function hold(step) {
    const note = step === null ? null : base() + step;
    if (note === held) return;
    held = note;
    keys.forEach((key, i) => key.classList.toggle('down', note !== null && i === note - base()));
    press(note);
  }
  const under = (e) => {
    const key = document.elementFromPoint(e.clientX, e.clientY)?.closest('.key');
    return key && box.contains(key) ? Number(key.dataset.step) : null;
  };
  let pointer = null;
  box.addEventListener('pointerdown', (e) => {
    pointer = e.pointerId;
    box.setPointerCapture(pointer);
    hold(under(e));
  });
  box.addEventListener('pointermove', (e) => { if (e.pointerId === pointer) hold(under(e)); });
  for (const type of ['pointerup', 'pointercancel']) {
    box.addEventListener(type, (e) => { if (e.pointerId === pointer) { pointer = null; hold(null); } });
  }
  keys.forEach((key, step) => {
    key.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(step); } });
    key.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') hold(null); });
    key.addEventListener('blur', () => { if (pointer === null) hold(null); });
  });

  return {
    get octave() { return octave; },
    set octave(next) { hold(null); octave = Math.min(7, Math.max(1, next)); label(); },
    get base() { return base(); },
  };
}
