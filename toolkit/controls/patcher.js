// The patch as two columns: what comes in on the left, what it does on the right, and a cable
// for every route. Cables behave as in Centipede: click an input, the cable follows the mouse,
// click an output to drop it, click a cable to take it out. Where a cable has something to set, the
// name at its end is underlined: click the name.
// It draws and edits the same routes as the list, so saved patches are the same.

import { noteName } from '../sources/pitch.js?v=29';
import { isSwitch } from '../router.js?v=106';
import { SCALES } from '../outputs/instrument.js?v=110';

const NS = 'http://www.w3.org/2000/svg';
const PART = { leftArm: 'Left arm', rightArm: 'Right arm', leftLeg: 'Left leg', rightLeg: 'Right leg', head: 'Head', arms: 'Both arms' };

// Which fold an input signal goes in, and its short name there.
function place(source, signal) {
  const body = /^(?:camera|loops\.l(\d))\.(leftArm|rightArm|leftLeg|rightLeg|head|arms)\./.exec(signal.id);
  const loop = /^loops\.l(\d)\./.exec(signal.id);
  if (!body) return { group: loop ? `Loop ${loop[1]}` : source.name, label: signal.label };
  const [, n, part] = body;
  const short = signal.label.replace(/^Loop \d: /, '').replace(new RegExp(`^(${PART[part]}|Hands) `, 'i'), (m) => (part === 'arms' ? m : ''));
  return { group: (n ? `Loop ${n} · ` : '') + PART[part], label: short.charAt(0).toUpperCase() + short.slice(1) };
}

const make = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

// getState() gives { routes, inputs: [{ name, items }], outputs: [{ name, items }], kindOf(to) }.
// connect(from, to) makes a route; hear(route) plays it once; change() after a route is altered in shape;
// tune() after only a number has moved; remove(route).
export function createPatcher(box, { getState, connect, change, tune, remove, hear }) {
  box.innerHTML = `<div class="pt-board">
      <svg class="pt-cables" aria-hidden="true"></svg>
      <div class="pt-col pt-in"><h4>Inputs</h4><div></div></div>
      <div class="pt-col pt-out"><h4>Outputs</h4><div></div></div>
    </div>
    <p class="pt-hint" role="status"></p>
    <div class="pt-panel" hidden></div>`;
  const board = box.querySelector('.pt-board');
  const svg = box.querySelector('svg');
  const hint = box.querySelector('.pt-hint');
  const panel = box.querySelector('.pt-panel');
  const columns = { in: box.querySelector('.pt-in > div'), out: box.querySelector('.pt-out > div') };

  const folds = new Map(); // group key -> open, once the user has chosen
  const peeked = new Set(); // output folds opened by bringing a cable to them
  let ports = new Map(); // 'in:id' or 'out:id' -> the element a cable meets
  let cables = []; // { route, path }
  const values = new Map(); // last value of each input signal
  let armed = null; // { side, id } tapped first, waiting for the other side
  let selected = null; // { side, id } whose settings are open
  let mouse = null; // where the pointer was last seen, for the cable that follows it

  function tapped(side, id) {
    // A cable starts at an input. Another input moves its start; the same one puts it down.
    if (side === 'in') {
      armed = armed?.id === id ? null : { side, id };
      return armed ? mark() : draw();
    }
    if (!armed) return;
    const from = armed.id;
    const to = id;
    armed = null;
    if (getState().routes.some((r) => r.from === from && r.to === to)) return draw();
    for (const key of peeked) folds.delete(key);
    connect(from, to);
    draw();
  }

  // Whether there is anything to set on a route. A key that records a loop, say, has nothing.
  function adjustable(route, kind) {
    if (/^voice\d?\.(notefrom|rangefrom)$/.test(route.to)) return false;
    if (['relay.note', 'relay.cc', 'relay.follow'].includes(route.to) || /^voice\d?\.(note|strike)$/.test(route.to)) return true;
    return kind !== 'trigger' || !isSwitch(route.from);
  }
  // The routes at one port that have settings.
  const settingsAt = (state, side, id) => state.routes.filter((r) => r.to && r.from && (side === 'in' ? r.from : r.to) === id && adjustable(r, state.kindOf(r.to)));
  const chosen = (route) => Boolean(selected) && (selected.side === 'in' ? route.from : route.to) === selected.id;

  function column(side, groups, used, state, tops) {
    const list = columns[side];
    list.textContent = '';
    for (const [name, items] of groups) {
      const key = side + name;
      const open = peeked.has(key) || (folds.get(key) ?? items.some((i) => used.has(i.id)));
      const group = make('div', 'pt-group' + (open ? ' open' : ''));
      group.dataset.key = key;
      const head = make('button', 'pt-head', name);
      head.type = 'button';
      head.setAttribute('aria-expanded', open);
      head.addEventListener('click', () => { peeked.delete(key); folds.set(key, !open); draw(); });
      group.append(head);
      if (open && tops.has(name)) group.append(tops.get(name)());
      for (const item of items) {
        if (!open) { ports.set(side + ':' + item.id, head); continue; } // cables meet the fold
        const port = make('button', 'pt-port', item.label);
        port.type = 'button';
        port.title = item.full;
        port.dataset.id = item.id;
        const settable = settingsAt(state, side, item.id).length > 0;
        port.classList.toggle('adjust', settable);
        port.addEventListener('click', (e) => {
          // On an input the dot starts a cable and the name opens the settings.
          const onDot = !e.detail || port.getBoundingClientRect().right - e.clientX < 28;
          if (settable && !armed && (side === 'out' || !onDot)) {
            selected = selected?.side === side && selected.id === item.id ? null : { side, id: item.id };
            return draw();
          }
          tapped(side, item.id);
        });
        ports.set(side + ':' + item.id, port);
        group.append(port);
      }
      list.append(group);
    }
  }

  // A loose cable brought to a folded output box, or just short of its left edge, opens it.
  // Boxes stay open until the cable is put down, so nothing moves away from under the pointer.
  function peek() {
    for (const group of columns.out.children) {
      if (group.classList.contains('open')) continue;
      const r = group.getBoundingClientRect();
      if (mouse.x < r.left - 24 || mouse.x > r.right || mouse.y < r.top || mouse.y > r.bottom) continue;
      peeked.add(group.dataset.key);
      // Opening it by hand earlier and shutting it again shouldn't stop a cable getting in.
      return draw();
    }
  }

  // Shows what is waiting for a tap.
  function mark() {
    for (const [key, el] of ports) el.classList.toggle('armed', Boolean(armed) && key === armed.side + ':' + armed.id);
    hint.textContent = armed ? 'Now tap an output.'
      : cables.length ? 'Tap an underlined name to set it up, or a cable to remove it.' : 'Tap an input, then an output.';
    follow();
  }

  // The loose cable, from the port it started at to the pointer.
  function follow() {
    svg.querySelector('.pt-loose')?.remove();
    const origin = board.getBoundingClientRect();
    const start = armed && ports.get('in:' + armed.id)?.getBoundingClientRect();
    if (!start || !mouse) return;
    const a = [start.right - origin.left, start.top + start.height / 2 - origin.top];
    const b = [mouse.x - origin.left, mouse.y - origin.top];
    svgPath('pt-loose').setAttribute('d', curve(a, b));
  }
  const curve = (a, b) => {
    const bend = Math.abs(b[0] - a[0]) * 0.3; // Centipede's curve
    return `M${a} C${a[0] + bend},${a[1]} ${b[0] - bend},${b[1]} ${b}`;
  };

  function svgPath(className) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('class', className);
    svg.append(path);
    return path;
  }

  function lines() {
    svg.textContent = '';
    const origin = board.getBoundingClientRect();
    if (!origin.width) return;
    const at = (key, side) => {
      const r = ports.get(key)?.getBoundingClientRect();
      return r && [(side === 'in' ? r.right : r.left) - origin.left, r.top + r.height / 2 - origin.top];
    };
    cables.forEach((cable) => {
      const { route } = cable;
      const a = at('in:' + route.from, 'in');
      const b = at('out:' + route.to, 'out');
      cable.path = null;
      if (!a || !b) return;
      const d = curve(a, b);
      const state = chosen(route) ? ' chosen' : '';
      cable.path = svgPath('pt-cable' + state);
      cable.path.setAttribute('d', d);
      const hit = svgPath('pt-hit');
      hit.setAttribute('d', d);
      hit.addEventListener('click', () => {
        armed = null;
        remove(route);
      });
    });
    light();
    follow();
  }

  // ---- the settings: one label and one control to a line ----

  let grid = null; // where the next line goes

  function line(label, control) {
    grid.append(make('span', 'pt-label', label), control);
    return control;
  }
  function range(route, key, label, fallback, max = 1) {
    const input = make('input');
    Object.assign(input, { type: 'range', min: 0, max, step: 0.01 });
    input.value = route[key] ?? fallback;
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => { route[key] = Number(input.value); tune(); });
    line(label, input);
  }
  function choice(options, value, label, pick) {
    const group = make('div', 'pt-choice');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    for (const [id, text] of options) {
      const button = make('button', '', text);
      button.type = 'button';
      button.setAttribute('aria-pressed', id === value);
      button.addEventListener('click', () => pick(id));
      group.append(button);
    }
    line(label, group);
  }
  function number(route, key, label, min, max, fallback, named) {
    const wrap = make('div', 'pt-number');
    const input = make('input');
    Object.assign(input, { type: 'number', min, max, step: 1 });
    input.value = route[key] ?? fallback;
    input.setAttribute('aria-label', label);
    const name = make('span', '', named ? named(Number(input.value)) : '');
    input.addEventListener('change', () => {
      route[key] = Math.min(max, Math.max(min, Math.round(Number(input.value)) || min));
      change();
    });
    wrap.append(input, name);
    line(label, wrap);
  }

  function showPanel(state) {
    const routes = selected ? settingsAt(state, selected.side, selected.id) : [];
    if (!routes.length) selected = null;
    panel.hidden = !selected;
    if (!selected) return;
    const names = new Map([...state.inputs, ...state.outputs].flatMap((g) => g.items.map((i) => [i.id, i.label])));
    panel.innerHTML = '<div class="pt-title"><strong></strong><button type="button" class="pt-close" aria-label="Close">×</button></div>';
    panel.querySelector('strong').textContent = names.get(selected.id) ?? selected.id;
    panel.querySelector('.pt-close').addEventListener('click', () => { selected = null; draw(); });
    for (const route of routes) {
      const other = selected.side === 'in' ? route.to : route.from;
      panel.append(make('p', 'pt-other', (selected.side === 'in' ? 'To ' : 'From ') + (names.get(other) ?? other)));
      grid = make('div', 'pt-grid');
      panel.append(grid);
      controls(route, state.kindOf(route.to) === 'trigger');
    }
  }

  function controls(r, trigger) {
    if (/^voice\d?\.note$/.test(r.to)) {
      number(r, 'count', 'Steps', 2, 24, 8);
      choice(Object.keys(SCALES).map((s) => [s, s === 'pentatonic' ? 'Penta' : s === 'chromatic' ? 'All' : s]), r.scale ?? 'pentatonic', 'Scale', (id) => { r.scale = id; delete r.shift; change(); });
      choice([[false, 'Stepped'], [true, 'Glide']], Boolean(r.glide), 'Play', (id) => { r.glide = id; delete r.shift; change(); });
      if (!isSwitch(r.from) || r.invert) choice([[false, 'Normal'], [true, 'Inverted']], Boolean(r.invert), 'Direction', (id) => { r.invert = id; change(); });
      return;
    }
    if (/^voice\d?\.strike$/.test(r.to)) {
      const zones = r.from.endsWith('.zones');
      number(r, 'plays', zones ? 'Start note' : 'Note', 0, 127, 60, noteName);
      grid.querySelector('input[type="number"]').addEventListener('change', () => hear(r));
      if (zones) choice([['scale', 'Scale'], ['semitones', 'Semitones']], r.steps ?? 'scale', 'Steps', (id) => { r.steps = id; change(); });
    }
    if (r.to === 'relay.note') {
      const zones = r.from.endsWith('.zones');
      number(r, 'note', zones ? 'Start note' : 'Note', 0, 127, 60, noteName);
      if (zones) choice([['scale', 'Scale'], ['semitones', 'Semitones']], r.steps ?? 'scale', 'Steps', (id) => { r.steps = id; change(); });
    }
    if (r.to === 'relay.cc') number(r, 'cc', 'Controller', 0, 127, 20);
    if (['relay.note', 'relay.cc', 'relay.follow'].includes(r.to)) number(r, 'channel', 'Channel', 1, 16, 1);

    const straight = r.to === 'relay.follow' && (r.from === 'mic.note' || r.from === 'keys.note');
    // Threshold, smoothing and direction only mean something for a signal that varies.
    const onOff = isSwitch(r.from);
    if (!straight) {
      if (trigger) { if (!onOff) range(r, 'threshold', 'Threshold', 0.5); }
      else {
        range(r, 'min', 'Low', 0);
        range(r, 'max', 'High', 1);
        if (!onOff) range(r, 'smooth', 'Smooth', 0, 0.95);
      }
      if (!onOff || r.invert) choice([[false, 'Normal'], [true, 'Inverted']], Boolean(r.invert), 'Direction', (id) => { r.invert = id; change(); });
    }
  }

  // Ports and cables brighten with what is coming in.
  function light() {
    const { heard } = getState();
    for (const [key, el] of ports) {
      if (el.classList.contains('pt-port') && key.startsWith('in:')) el.style.setProperty('--v', values.get(key.slice(3)) ?? 0);
    }
    for (const { route, path } of cables) path?.classList.toggle('live', (values.get(heard(route)) ?? 0) > 0.05);
  }
  let pending = false;

  function draw() {
    if (box.hidden) return;
    if (!armed) peeked.clear(); // those with a cable now stay open by themselves
    const state = getState();
    cables = state.routes.filter((r) => r.from && r.to).map((route) => ({ route }));
    const used = new Set(cables.flatMap(({ route }) => [route.from, route.to]));
    ports = new Map();
    for (const side of ['in', 'out']) {
      const groups = new Map();
      for (const group of state[side === 'in' ? 'inputs' : 'outputs']) {
        for (const item of group.items) {
          const at = side === 'in' ? place(group, item)
            : { group: group.name, label: item.label };
          if (!groups.has(at.group)) groups.set(at.group, []);
          groups.get(at.group).push({ id: item.id, label: at.label, full: item.label });
        }
      }
      const tops = new Map(state[side === 'in' ? 'inputs' : 'outputs'].filter((g) => g.top).map((g) => [g.name, g.top]));
      column(side, groups, used, state, tops);
    }
    if (state.more) {
      const add = make('button', 'pt-add', state.more.label);
      add.type = 'button';
      add.addEventListener('click', state.more.click);
      columns.out.append(add);
    }
    showPanel(state);
    lines();
    mark();
  }

  new ResizeObserver(() => lines()).observe(board);
  const see = (e) => { mouse = { x: e.clientX, y: e.clientY }; };
  document.addEventListener('pointerdown', see, true);
  document.addEventListener('pointermove', (e) => {
    see(e);
    if (!armed) return;
    follow();
    if (e.pointerType === 'mouse') peek();
  });
  const putDown = () => { if (armed || selected) { armed = null; selected = null; draw(); } };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') putDown(); });
  // A click on nothing puts the cable down.
  document.addEventListener('click', (e) => {
    if (armed && !e.composedPath().some((el) => el.matches?.('button, input, select, .pt-panel, .pt-hit'))) putDown();
  });

  return {
    draw,
    // Called for every input signal as it arrives.
    signal(id, value) {
      values.set(id, value);
      // A zone also lights "All zones".
      const zone = /^(camera|touch)\.zone\d+$/.exec(id);
      if (zone) values.set(zone[1] + '.zones', value);
      if (pending || box.hidden) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; light(); });
    },
  };
}
