// The computer's own keyboard as an input: a drawing of it that lights as you type. Each key is
// a signal of its own. A key can also be pressed with the mouse.

// Rows by physical position, so they are right whatever the layout prints on them.
const ROWS = [
  ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
  ['Space'],
];
export const CODES = ROWS.flat();
const MARKS = { Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', Space: 'Space' };

// press(code, down) for every key going down or up. listening() says whether keys count just now.
export function createQwerty(box, { press, listening }) {
  const keys = new Map();
  const names = new Map(CODES.map((code) => [code, MARKS[code] ?? code.replace(/^(Key|Digit)/, '')]));
  const held = new Set();

  for (const [i, row] of ROWS.entries()) {
    const line = document.createElement('div');
    line.className = 'qw-row';
    line.style.setProperty('--in', i);
    for (const code of row) {
      const key = document.createElement('button');
      key.type = 'button';
      key.className = code === 'Space' ? 'qw-key space' : 'qw-key';
      key.textContent = names.get(code);
      key.addEventListener('pointerdown', (e) => { e.preventDefault(); key.setPointerCapture(e.pointerId); set(code, true); });
      for (const type of ['pointerup', 'pointercancel']) key.addEventListener(type, () => set(code, false));
      keys.set(code, key);
      line.append(key);
    }
    box.append(line);
  }

  function set(code, down) {
    if (down === held.has(code)) return;
    if (down) held.add(code); else held.delete(code);
    keys.get(code).classList.toggle('down', down);
    press(code, down);
  }
  const release = () => { for (const code of [...held]) set(code, false); };

  // Typing in a box, and the browser's own shortcuts, are left alone.
  const typing = (el) => el.isContentEditable || el.matches?.('textarea, select, input:not([type="checkbox"]):not([type="range"]):not([type="radio"])');
  addEventListener('keydown', (e) => {
    if (!keys.has(e.code) || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || !listening()) return;
    e.preventDefault(); // Space would scroll, or press whatever button was last used
    if (!e.repeat) set(e.code, true);
  });
  addEventListener('keyup', (e) => {
    if (!held.has(e.code)) return;
    e.preventDefault();
    set(e.code, false);
  });
  addEventListener('blur', release);

  // The letters as printed on this keyboard, where the browser will say.
  navigator.keyboard?.getLayoutMap?.().then((map) => {
    for (const [code, key] of keys) {
      const mark = map.get(code);
      if (mark && code !== 'Space') { names.set(code, mark.toUpperCase()); key.textContent = names.get(code); }
    }
  }).catch(() => {});

  return {
    release,
    name: (code) => names.get(code),
    // Marks the keys in the patch, with what they do when pointed at.
    show(does) {
      for (const [code, key] of keys) {
        const what = does(code);
        key.classList.toggle('patched', Boolean(what));
        key.title = what;
      }
    },
  };
}

// A phone has no keyboard worth drawing. There is no asking the browser, so go by a mouse or
// trackpad, or by a key having been typed outside a text box.
export function whenKeyboard(found) {
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) return found();
  const heard = (e) => {
    if (!CODES.includes(e.code) || e.target.matches?.('input, textarea')) return;
    removeEventListener('keydown', heard);
    found();
  };
  addEventListener('keydown', heard);
}
