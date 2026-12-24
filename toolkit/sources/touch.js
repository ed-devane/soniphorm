// XY pad: up to five fingers, each giving across (x), up (y) and whether it is down.
// It can also be split into segments (a grid up to 4 by 4). Each segment gives a gate, as a
// drum pad does: down while a finger is in it. The gate's strength is how high in the segment the
// hit landed (or full, if that option is off). Every segment also gives its live height as an amount.

// Which segment (0 based, row by row from the top) a place on the pad is in. x and y are 0 to 1, y up.
export function cellOf(x, y, cols, rows) {
  const col = Math.min(cols - 1, Math.floor(x * cols));
  const row = Math.min(rows - 1, Math.floor((1 - y) * rows));
  return row * cols + col;
}
// How high in its segment a place is, 0 (bottom) to 1 (top).
export function heightIn(y, rows) {
  const h = (y * rows) % 1;
  return y >= 1 ? 1 : h;
}
// A hit's strength: never silent, harder higher up. Full when the option is off.
export const strength = (height, byHeight) => (byHeight ? Math.max(0.1, height) : 1);

export const MAX_FINGERS = 5;

export function createTouch(pad, send) {
  const slots = new Array(MAX_FINGERS).fill(null); // pointer id for each finger number
  const inCell = new Array(MAX_FINGERS).fill(-1); // the segment each finger is in
  const held = []; // how many fingers are in each segment
  const dots = [];
  const grid = document.createElement('div'); // the segment lines, lit while held
  grid.className = 'cells';
  pad.append(grid);

  for (let i = 0; i < MAX_FINGERS; i++) {
    const dot = document.createElement('i');
    dot.hidden = true;
    dot.textContent = i + 1;
    pad.append(dot);
    dots.push(dot);
  }

  function drawCells() {
    grid.textContent = '';
    grid.hidden = touch.cols * touch.rows === 1;
    grid.style.gridTemplateColumns = `repeat(${touch.cols}, 1fr)`;
    grid.style.gridTemplateRows = `repeat(${touch.rows}, 1fr)`;
    for (let n = 1; n <= touch.cols * touch.rows; n++) {
      const cell = document.createElement('b');
      cell.innerHTML = `<span>${n}</span>`;
      cell.classList.toggle('lit', (held[n - 1] ?? 0) > 0);
      grid.append(cell);
    }
  }
  const lights = (n, on) => grid.children[n]?.classList.toggle('lit', on);
  // The segment shows how high it is struck, filling from the bottom, instead of a bar of its own.
  const fill = (n, h) => grid.children[n]?.style.setProperty('--h', h);
  const amount = (n, h) => { fill(n, h); send(`touch.amount${n + 1}`, h); };

  function enter(i, n, x, y) {
    inCell[i] = n;
    held[n] = (held[n] ?? 0) + 1;
    if (held[n] > 1) return; // already down: a second finger doesn't strike it again
    lights(n, true);
    amount(n, heightIn(y, touch.rows));
    send(`touch.zone${n + 1}`, strength(heightIn(y, touch.rows), touch.byHeight));
  }
  function leave(i) {
    const n = inCell[i];
    if (n < 0) return;
    inCell[i] = -1;
    held[n] = Math.max(0, (held[n] ?? 1) - 1);
    if (held[n]) return;
    lights(n, false);
    send(`touch.zone${n + 1}`, 0);
    amount(n, 0);
  }

  function place(i, e) {
    const box = pad.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, 1 - (e.clientY - box.top) / box.height));
    dots[i].style.left = x * 100 + '%';
    dots[i].style.top = (1 - y) * 100 + '%';
    // With segments, the pad gives discrete hits only. Without, it gives continuous values.
    if (touch.cols * touch.rows === 1) {
      send(`touch.x${i + 1}`, x);
      send(`touch.y${i + 1}`, y);
    } else {
      const n = cellOf(x, y, touch.cols, touch.rows);
      if (n !== inCell[i]) { leave(i); enter(i, n, x, y); }
      else if (held[n]) amount(n, heightIn(y, touch.rows));
    }
  }

  pad.addEventListener('pointerdown', (e) => {
    const i = slots.indexOf(null);
    if (i === -1) return; // a sixth finger is ignored
    slots[i] = e.pointerId;
    pad.setPointerCapture(e.pointerId);
    dots[i].hidden = false;
    place(i, e);
    if (touch.cols * touch.rows === 1) send(`touch.on${i + 1}`, 1);
  });
  pad.addEventListener('pointermove', (e) => {
    const i = slots.indexOf(e.pointerId);
    if (i !== -1) place(i, e);
  });
  const lift = (e) => {
    const i = slots.indexOf(e.pointerId);
    if (i === -1) return;
    slots[i] = null;
    leave(i);
    dots[i].hidden = true;
    if (touch.cols * touch.rows === 1) send(`touch.on${i + 1}`, 0);
    if (slots.every((s) => s === null)) touch.onRelease();
  };
  pad.addEventListener('pointerup', lift);
  pad.addEventListener('pointercancel', lift);

  const touch = {
    id: 'touch',
    name: 'XY pad',
    cols: 1,
    rows: 1,
    byHeight: true, // a hit is stronger the higher in its segment
    setGrid(cols, rows) {
      for (let i = 0; i < MAX_FINGERS; i++) leave(i);
      touch.cols = cols;
      touch.rows = rows;
      held.length = 0;
      inCell.fill(-1);
      for (let i = 0; i < MAX_FINGERS; i++) if (slots[i] !== null) slots[i] = null, dots[i].hidden = true; // a finger down during the change is let go
      drawCells();
    },
    get zones() {
      const n = touch.cols * touch.rows;
      return n === 1 ? [] : Array.from({ length: n }, (_, i) => ({ id: `touch.zone${i + 1}`, label: `Segment ${i + 1}` }));
    },
    get amounts() {
      const n = touch.cols * touch.rows;
      return n === 1 ? [] : Array.from({ length: n }, (_, i) => ({ id: `touch.amount${i + 1}`, label: `Segment ${i + 1} height` }));
    },
    get signals() {
      const fingers = Array.from({ length: MAX_FINGERS }, (_, i) => [
        { id: `touch.x${i + 1}`, label: `Finger ${i + 1} across (x axis)` },
        { id: `touch.y${i + 1}`, label: `Finger ${i + 1} up (y axis)` },
        { id: `touch.on${i + 1}`, label: `Finger ${i + 1} down` },
      ]).flat();
      return touch.zones.length ? [{ id: 'touch.zones', label: 'All segments' }, ...touch.zones, ...touch.amounts] : fingers;
    },
    get meters() { return touch.zones.length ? [] : touch.signals.slice(0, 3); }, // segments show their own readout on the pad
    onRelease: () => {}, // told when the last finger lifts
  };
  drawCells();
  return touch;
}
