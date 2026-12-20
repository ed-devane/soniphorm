// Drive remote: pads and sliders that play the notes a Soniphorm Drive listens for.
// The Drive plays C to G, in any octave: two notes for each of its four channels.
// A is the reverse note and B the forward note on a full H-bridge.

export const noteFor = (channel, side) => 60 + channel * 2 + side; // side 0 is A, 1 is B

const DEAD = 0.08; // how far from the middle a slider has to be before it does anything
const dirAt = (pos) => (pos > 0.5 + DEAD ? 1 : pos < 0.5 - DEAD ? -1 : 0); // up is forward
// Not used by the Drive today, but it is there for when it reads speed from velocity.
const speedAt = (pos) => Math.round(40 + Math.min(1, Math.abs(pos - 0.5) / 0.5) * 87);

export const defaultLayout = () => [
  { mode: 'bi', A: 'motor', B: 'motor' },
  { mode: 'split', A: 'motor', B: 'motor' },
  { mode: 'bi', A: 'motor', B: 'motor' },
  { mode: 'split', A: 'motor', B: 'solenoid' },
];

// The controls a layout gives: one slider for a full H-bridge, a pad for each output otherwise.
export function controlsFor(layout) {
  return layout.flatMap((c, i) => (c.mode === 'bi'
    ? [{ id: 'c' + i, channel: i, kind: 'slider', label: 'Channel ' + (i + 1) }]
    : [0, 1].map((side) => ({
      id: 'c' + i + 'ab'[side], channel: i, side, kind: c[side ? 'B' : 'A'] === 'solenoid' ? 'solenoid' : 'motor',
      label: 'Output ' + (i + 1) + 'AB'[side],
    }))));
}

// send(status, data1, data2) delivers a MIDI message.
export function createDrive(send) {
  const drive = {
    unit: 0, // 0 answers every MIDI channel, so channel 1 is used
    layout: defaultLayout(),
    latch: {}, // control id to true when it latches instead of holding
    onChange: () => {},
  };
  const now = new Map(); // control id to direction on now: -1, 0 or 1 (pads use 1)
  const pressed = new Set();
  const midiChannel = () => (drive.unit ? drive.unit - 1 : 0);
  const find = (id) => controlsFor(drive.layout).find((c) => c.id === id);
  drive.direction = (id) => now.get(id) ?? 0;

  function note(control, side, on, velocity = 100) {
    send((on ? 0x90 : 0x80) | midiChannel(), noteFor(control.channel, side), on ? velocity : 0);
  }
  function setDirection(control, dir, pos = 1) {
    const before = now.get(control.id) ?? 0;
    if (dir === before) return;
    if (before) note(control, before > 0 ? 1 : 0, false);
    if (dir) note(control, dir > 0 ? 1 : 0, true, speedAt(pos));
    now.set(control.id, dir);
    drive.onChange(control.id);
  }
  // A pad is on or off: side A or B of its channel.
  function setPad(control, on) {
    if ((now.get(control.id) ?? 0) === (on ? 1 : 0)) return;
    note(control, control.side, on);
    now.set(control.id, on ? 1 : 0);
    drive.onChange(control.id);
  }

  drive.press = (id, pos) => {
    const control = find(id);
    if (!control) return;
    pressed.add(id);
    if (control.kind === 'slider') {
      if (!drive.latch[id]) setDirection(control, dirAt(pos), pos);
    } else if (drive.latch[id] && control.kind === 'motor') {
      setPad(control, !(now.get(id) ?? 0));
    } else {
      setPad(control, true);
    }
  };
  drive.move = (id, pos) => {
    const control = find(id);
    if (control?.kind === 'slider' && pressed.has(id) && !drive.latch[id]) setDirection(control, dirAt(pos), pos);
  };
  drive.release = (id, pos) => {
    const control = find(id);
    if (!control || !pressed.delete(id)) return;
    if (control.kind === 'slider') {
      if (!drive.latch[id]) return setDirection(control, 0);
      // Latching: where it is let go is where it stays. Letting go the same way again stops it.
      const dir = dirAt(pos);
      setDirection(control, dir === (now.get(id) ?? 0) ? 0 : dir, pos);
    } else if (!(drive.latch[id] && control.kind === 'motor')) {
      setPad(control, false);
    }
  };

  // Stops everything, and tells the Drive so as well in case a note is stuck.
  drive.stopAll = () => {
    pressed.clear();
    const ids = [...now.keys()];
    now.clear();
    send(0xb0 | midiChannel(), 123, 0);
    ids.forEach((id) => drive.onChange(id));
  };
  drive.setLayout = (layout) => { drive.stopAll(); drive.layout = layout; };
  drive.state = () => ({ unit: drive.unit, layout: drive.layout, latch: drive.latch });
  drive.restore = (s) => {
    if (!s) return;
    drive.unit = Number(s.unit) || 0;
    if (Array.isArray(s.layout) && s.layout.length === 4) drive.layout = s.layout;
    drive.latch = s.latch ?? {};
  };
  return drive;
}

// The page part: draws the layout settings and the controls, and passes touches on.
export function drawDrive(drive, { settings, panel, unit, onSave }) {
  unit.textContent = '';
  for (let u = 0; u <= 16; u++) unit.append(new Option(u ? `Unit ${u} (MIDI channel ${u})` : 'Any unit (channel 1)', u));
  unit.value = drive.unit;
  unit.onchange = () => { drive.stopAll(); drive.unit = Number(unit.value); onSave(); };

  function drawSettings() {
    settings.textContent = '';
    drive.layout.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      const pick = (value, options, change) => {
        const select = document.createElement('select');
        for (const [v, text] of options) select.append(new Option(text, v));
        select.value = value;
        select.addEventListener('change', () => change(select.value));
        return select;
      };
      const name = document.createElement('span');
      name.textContent = 'Channel ' + (i + 1);
      const kinds = [['motor', 'Motor'], ['solenoid', 'Solenoid']];
      row.append(name, pick(c.mode, [['bi', 'Full H-bridge'], ['split', 'Two outputs']], (v) => { c.mode = v; changed(); }));
      if (c.mode === 'split') {
        row.append(pick(c.A, kinds, (v) => { c.A = v; changed(); }), pick(c.B, kinds, (v) => { c.B = v; changed(); }));
      }
      settings.append(row);
    });
  }

  const shown = new Map(); // control id to its element, to update when it changes
  function drawPanel() {
    panel.textContent = '';
    shown.clear();
    for (const control of controlsFor(drive.layout)) {
      const box = document.createElement('div');
      box.className = 'ctl';
      const thing = document.createElement('div');
      thing.className = control.kind === 'slider' ? 'bi' : 'pad';
      thing.setAttribute('role', 'button');
      thing.setAttribute('aria-label', control.label);
      const fill = document.createElement('i');
      thing.append(fill);
      const at = (e) => {
        const r = thing.getBoundingClientRect();
        return Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
      };
      thing.addEventListener('pointerdown', (e) => { thing.setPointerCapture(e.pointerId); drive.press(control.id, at(e)); });
      thing.addEventListener('pointermove', (e) => { if (thing.hasPointerCapture(e.pointerId)) drive.move(control.id, at(e)); });
      thing.addEventListener('pointerup', (e) => drive.release(control.id, at(e)));
      thing.addEventListener('pointercancel', (e) => drive.release(control.id, at(e)));
      const label = document.createElement('span');
      label.textContent = control.label.replace('Channel ', 'Ch ').replace('Output ', 'Out ');
      box.append(thing, label);
      if (control.kind !== 'solenoid') {
        const hold = document.createElement('button');
        hold.className = 'btn-secondary';
        const showHold = () => { hold.textContent = drive.latch[control.id] ? 'Latch' : 'Hold'; };
        hold.title = 'Hold: on while touched. Latch: touch to switch on, touch again to switch off.';
        hold.addEventListener('click', () => {
          drive.stopAll();
          drive.latch[control.id] = !drive.latch[control.id];
          showHold();
          onSave();
        });
        showHold();
        box.append(hold);
      }
      shown.set(control.id, { thing, fill, control });
      panel.append(box);
      paint(control.id);
    }
  }

  function paint(id) {
    const item = shown.get(id);
    if (!item) return;
    const dir = drive.direction(id);
    item.thing.classList.toggle('on', dir !== 0);
    if (item.control.kind === 'slider') {
      // The bar runs from the middle up for forward, down for reverse.
      item.fill.style.height = dir ? '45%' : '0';
      item.fill.style.top = dir > 0 ? '5%' : dir < 0 ? '50%' : '50%';
    }
  }
  drive.onChange = paint;

  function changed() {
    drive.setLayout(drive.layout);
    drawSettings();
    drawPanel();
    onSave();
  }
  drawSettings();
  drawPanel();
}
