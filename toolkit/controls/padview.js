// A drawing of the game controller that moves as it is used. Tap a control to add it to the
// patch. A controller the browser doesn't recognise is set up once by using each control.

const KEY = 'toolkit-pads';
const NS = 'http://www.w3.org/2000/svg';

// Names and places for a controller the browser says has the standard layout.
export function padStyle(id) {
  if (/054c|playstation|dualshock|dualsense/i.test(id)) return 'playstation';
  if (/057e|nintendo|pro controller/i.test(id)) return 'nintendo';
  if (/045e|xbox|xinput/i.test(id)) return 'xbox';
  return 'plain';
}
const FACES = { playstation: ['✕', '○', '□', '△'], xbox: ['A', 'B', 'X', 'Y'], nintendo: ['B', 'A', 'Y', 'X'], plain: ['1', '2', '3', '4'] };

export function standardLayout(style) {
  const b = (i) => 'gamepad.button' + i;
  const low = style === 'playstation'; // both sticks low, the cross pad high on the left
  const stick = (x, y, n, press) => ({ type: 'stick', x, y, ax: 'gamepad.axis' + n, ay: 'gamepad.axis' + (n + 1), press });
  const dot = (x, y, signal, text, r = 15) => ({ type: 'button', x, y, signal, text, r });
  const [cx, cy] = low ? [85, 100] : [130, 160];
  const faces = FACES[style];
  return [
    stick(low ? 135 : 85, low ? 165 : 100, 1, b(11)), stick(265, 165, 3, b(12)),
    dot(cx, cy - 22, b(13), '▲', 11), dot(cx, cy + 22, b(14), '▼', 11), dot(cx - 22, cy, b(15), '◀', 11), dot(cx + 22, cy, b(16), '▶', 11),
    dot(315, 122, b(1), faces[0]), dot(343, 94, b(2), faces[1]), dot(287, 94, b(3), faces[2]), dot(315, 66, b(4), faces[3]),
    dot(105, 20, b(5), 'L1'), dot(295, 20, b(6), 'R1'), dot(65, 20, b(7), 'L2'), dot(335, 20, b(8), 'R2'),
    dot(170, 80, b(9), '−', 10), dot(230, 80, b(10), '+', 10), dot(200, 112, b(17), '●', 10),
  ];
}

// The axis that has moved furthest from where it was, if far enough: [signal, which way].
export function furthest(before, now, taken = []) {
  let best = null;
  for (const [signal, value] of now) {
    if (!signal.startsWith('gamepad.axis') || taken.includes(signal)) continue;
    const change = value - (before.get(signal) ?? value);
    if (Math.abs(change) > 0.3 && (!best || Math.abs(change) > Math.abs(best[1]))) best = [signal, change];
  }
  return best && [best[0], Math.sign(best[1])];
}

// A layout from what was found when setting up: sticks, then buttons, then other sliders.
const ARROWS = { hatup: '▲', hatdown: '▼', hatleft: '◀', hatright: '▶' };
export function customLayout({ sticks = [], buttons = [], sliders = [] }) {
  const items = sticks.map((s, i) => ({ type: 'stick', x: sticks.length === 1 ? 200 : 90 + i * 220, y: 55, ...s }));
  buttons.forEach((signal, i) => items.push({ type: 'button', x: 40 + (i % 9) * 40, y: 135 + Math.floor(i / 9) * 38, signal, text: ARROWS[signal.slice('gamepad.'.length)] ?? signal.replace('gamepad.button', ''), r: 16 }));
  sliders.forEach((signal, i) => items.push({ type: 'slider', x: 200 + (i - (sliders.length - 1) / 2) * 34, y: 55, signal, text: signal.replace('gamepad.axis', '') }));
  return items;
}

// Whether this controller has been set up before.
export const isSetUp = (id) => { try { return Boolean(JSON.parse(localStorage.getItem(KEY))?.[id]); } catch { return false; } };

const STEPS = [
  { stick: 0, way: 'right', say: 'Push the LEFT stick to the right and hold it.' },
  { stick: 0, way: 'up', say: 'Now push the LEFT stick up and hold it.' },
  { stick: 1, way: 'right', say: 'Push the RIGHT stick to the right and hold it.' },
  { stick: 1, way: 'up', say: 'Now push the RIGHT stick up and hold it.' },
  { buttons: true, say: 'Press every button, one at a time, including the cross pad. Then tap Next.' },
  { sliders: true, say: 'Move any other sliders or triggers. Then tap Next.' },
];

export function createPadView({ box, onPick, patched }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'pad-drawing');
  const text = document.createElement('p');
  text.className = 'hint';
  const setUp = document.createElement('button');
  const next = document.createElement('button');
  setUp.className = next.className = 'btn-secondary';
  setUp.textContent = 'Set up this controller';
  const row = document.createElement('p');
  row.className = 'row';
  row.append(setUp, next);
  box.append(svg, text, row);

  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
  let pad = null; // { id, mapping }
  let items = [];
  let parts = []; // the drawn pieces to update
  let wizard = null;
  let values = new Map();

  const make = (name, attrs, parent) => {
    const el = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    parent.append(el);
    return el;
  };
  // One name at a time, drawn last so it sits over its neighbours.
  let tip = null;
  const unname = () => { tip?.remove(); tip = null; };
  function name(words, x, y) {
    unname();
    tip = make('g', { class: 'tip' }, svg);
    const back = make('rect', { y: y - 11, height: 15 }, tip);
    const label = make('text', { x, y }, tip);
    label.textContent = words;
    const width = label.getComputedTextLength() + 10;
    const middle = Math.min(Math.max(x, width / 2), 400 - width / 2);
    label.setAttribute('x', middle);
    back.setAttribute('x', middle - width / 2);
    back.setAttribute('width', width);
  }

  // A control, which can be tapped. A thick outline says it is patched; pointing at it says to what.
  function control(signals, x, y, under) {
    const g = make('g', { class: 'control', tabindex: 0, role: 'button' }, svg);
    g.addEventListener('click', () => onPick(signals));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter') onPick(signals); });
    const does = [...new Set(signals.map(patched).filter(Boolean))].join(', ');
    if (does) {
      g.setAttribute('aria-label', does);
      for (const on of ['pointerenter', 'focus']) g.addEventListener(on, () => name(does, x, y + under));
      for (const off of ['pointerleave', 'blur']) g.addEventListener(off, unname);
    }
    return { g, lit: Boolean(does) };
  }

  function draw() {
    svg.textContent = '';
    parts = [];
    for (const item of items) {
      if (item.type === 'stick') {
        const signals = [item.ax, item.ay].filter(Boolean);
        const { g, lit } = control(signals, item.x, item.y, 44);
        make('circle', { cx: item.x, cy: item.y, r: 30, class: lit ? 'well patched' : 'well' }, g);
        parts.push({ item, knob: make('circle', { cx: item.x, cy: item.y, r: 13, class: 'knob' }, g) });
      } else if (item.type === 'button') {
        const { g, lit } = control([item.signal], item.x, item.y, item.r + 9);
        parts.push({ item, face: make('circle', { cx: item.x, cy: item.y, r: item.r, class: lit ? 'key patched' : 'key' }, g) });
        parts.at(-1).label = make('text', { x: item.x, y: item.y + 4, class: 'name' }, g);
        parts.at(-1).label.textContent = item.text;
      } else {
        const { g, lit } = control([item.signal], item.x, item.y, 48);
        make('rect', { x: item.x - 9, y: item.y - 34, width: 18, height: 68, class: lit ? 'well patched' : 'well' }, g);
        parts.push({ item, fill: make('rect', { x: item.x - 9, width: 18, class: 'knob' }, g) });
        make('text', { x: item.x, y: item.y - 38, class: 'number' }, g).textContent = item.text;
      }
    }
    const height = Math.max(210, ...items.map((i) => i.y + 60));
    svg.setAttribute('viewBox', `0 -12 400 ${height}`);
    move();
  }

  function move() {
    const at = (signal, rest = 0.5) => values.get(signal) ?? rest;
    for (const { item, knob, face, label, fill } of parts) {
      if (knob) {
        knob.setAttribute('cx', item.x + (at(item.ax) - 0.5) * 34 * (item.fx ?? 1));
        knob.setAttribute('cy', item.y + (at(item.ay) - 0.5) * 34 * (item.fy ?? 1));
        if (item.press) knob.classList.toggle('down', at(item.press, 0) > 0.5);
      } else if (face) {
        const down = at(item.signal, 0) > 0.5;
        face.classList.toggle('down', down);
        label.classList.toggle('down', down);
      } else {
        const v = at(item.signal);
        fill.setAttribute('y', item.y + 34 - v * 68);
        fill.setAttribute('height', v * 68);
      }
    }
  }

  function choose() {
    const own = pad && saved()[pad.id];
    const standard = pad?.mapping === 'standard';
    items = own ? customLayout(own) : standard ? standardLayout(padStyle(pad.id)) : [];
    text.textContent = !pad ? '' : items.length ? 'Tap a control to add it to the patch.'
      : 'This controller doesn\'t say where its controls are. Set it up once and it is remembered.';
    setUp.hidden = !pad;
    setUp.textContent = own ? 'Set up again' : 'Set up this controller';
    next.hidden = true;
    draw();
  }

  // Kept after every step, so leaving part way through loses nothing.
  function keep() {
    const sticks = wizard.sticks.filter(Boolean);
    if (!sticks.length && !wizard.buttons.size && !wizard.sliders.size) return;
    const all = saved();
    all[pad.id] = { sticks, buttons: [...wizard.buttons], sliders: [...wizard.sliders] };
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* not remembered */ }
  }

  // A large sign of what is wanted, where the drawing will be.
  function sign(mark) {
    svg.textContent = '';
    svg.setAttribute('viewBox', '0 -12 400 140');
    make('text', { x: 200, y: 90, class: 'sign' }, svg).textContent = mark;
  }

  function step() {
    keep();
    const s = STEPS[wizard.at];
    if (!s) {
      wizard = null;
      choose();
      text.textContent = 'Saved. This controller will be remembered. Tap a control to add it to the patch.';
      return;
    }
    wizard.before = new Map(values);
    wizard.holding = null;
    text.textContent = `${wizard.at + 1} of ${STEPS.length}. ${s.say}`;
    sign(s.way === 'right' ? '→' : s.way === 'up' ? '↑' : '●');
    next.textContent = s.stick === undefined ? 'Next' : 'Skip';
    next.hidden = false;
  }

  function learn() {
    const s = STEPS[wizard.at];
    const taken = wizard.sticks.flatMap((st) => [st?.ax, st?.ay]).filter(Boolean);
    if (s.stick !== undefined) {
      // Found: wait for it to be let go before asking for the next push.
      if (wizard.holding) {
        if (Math.abs(values.get(wizard.holding.signal) - wizard.holding.rest) > 0.2) return;
        wizard.at += 1;
        return step();
      }
      // The same stick's other direction can't be the axis just used.
      const found = furthest(wizard.before, values, taken);
      if (!found) return;
      const [signal, way] = found;
      const stick = wizard.sticks[s.stick] ??= {};
      // Drawn so that right is right and up is up, whichever way the numbers run.
      if (s.way === 'right') { stick.ax = signal; stick.fx = way; } else { stick.ay = signal; stick.fy = -way; }
      wizard.holding = { signal, rest: wizard.before.get(signal) };
      text.textContent = 'Got it. Now let go of the stick.';
      sign('✓');
      next.hidden = true;
      return;
    }
    let added = false;
    for (const [signal, value] of values) {
      const changed = Math.abs(value - (wizard.before.get(signal) ?? value)) > 0.5;
      if (!changed) continue;
      const set = s.buttons && /^gamepad\.(button\d+|hat)/.test(signal) && value > 0.5 ? wizard.buttons
        : s.sliders && signal.startsWith('gamepad.axis') && !taken.includes(signal) ? wizard.sliders : null;
      if (set && !set.has(signal)) { set.add(signal); added = true; }
    }
    if (!added) return;
    keep();
    const found = s.buttons ? wizard.buttons : wizard.sliders;
    text.textContent = `${wizard.at + 1} of ${STEPS.length}. ${s.say} Found ${found.size}.`;
  }

  setUp.addEventListener('click', () => {
    wizard = { at: 0, sticks: [], buttons: new Set(), sliders: new Set() };
    items = [];
    draw();
    step();
  });
  next.addEventListener('click', () => { wizard.at += 1; step(); });
  choose();

  return {
    read(info, now) {
      values = now;
      if (info.id !== pad?.id || info.index !== pad.index) {
        const settingUp = Boolean(wizard);
        pad = info;
        wizard = null;
        choose();
        // Never drop a set-up without saying: start it again on the controller now in use.
        if (settingUp) { setUp.click(); text.textContent = 'Switched to another controller, so starting again. ' + text.textContent; }
        return;
      }
      if (wizard) learn(); else move();
    },
    stop() { pad = null; wizard = null; values = new Map(); choose(); },
    redraw() { if (!wizard) draw(); },
  };
}
