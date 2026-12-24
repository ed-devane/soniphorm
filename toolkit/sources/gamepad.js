// Game controller: sticks and buttons, once it has been paired with the device and a button pressed.

import { frames } from '../clock.js?v=109';
// Cheap and older controllers put sticks on axes well past the first four, so read plenty.
export const AXES = 10;
export const BUTTONS = 24;
const HAT = [['up', [7, 0, 1]], ['right', [1, 2, 3]], ['down', [3, 4, 5]], ['left', [5, 6, 7]]];
const MOVED = 0.4; // how far a control must move from where it was to be picked by Learn

// A stick goes from -1 to 1. Near the middle it counts as exactly the middle, because sticks rarely rest at 0.
export const axisValue = (v) => (Math.abs(v) < 0.08 ? 0.5 : Math.min(1, Math.max(0, (v + 1) / 2)));

export function createGamepad() {
  let send = null;
  let status = () => {};
  let frame = null;
  let last = new Map();
  let learning = null; // { callback, baseline }
  const resting = new Map(); // per controller: how its axes and buttons were when last looked at
  let chosen = null; // the number of the controller being read
  let shown = '';
  const hats = new Set(); // which axes are cross pads

  function read(pad) {
    const now = new Map();
    pad.axes.slice(0, AXES).forEach((v, i) => now.set('gamepad.axis' + (i + 1), axisValue(v)));
    pad.buttons.slice(0, BUTTONS).forEach((b, i) => now.set('gamepad.button' + (i + 1), b.value));
    // Older pads give the cross pad as one "hat" axis, which rests outside the usual -1 to 1.
    pad.axes.slice(0, AXES).forEach((v, i) => {
      if (Math.abs(v) > 1.01) hats.add(pad.index + ':' + i);
      if (!hats.has(pad.index + ':' + i)) return;
      now.delete('gamepad.axis' + (i + 1));
      const way = Math.abs(v) > 1.01 ? null : Math.round((v + 1) * 3.5); // 0 is up, then round clockwise
      HAT.forEach(([name, ways]) => now.set('gamepad.hat' + name, way !== null && ways.includes(way) ? 1 : 0));
    });
    return now;
  }

  function poll() {
    // A computer can list several devices as controllers. Read the one last touched.
    const pads = [...navigator.getGamepads()].filter((p) => p?.connected);
    // Each is compared with how it was when last settled, not with the frame before, so a
    // stick pushed slowly counts as much as one flicked.
    const stateOf = (p) => [...p.axes, ...p.buttons.map((b) => b.value)];
    for (const p of pads) {
      if (!resting.has(p.index)) resting.set(p.index, stateOf(p));
      if (p.index === chosen) continue;
      const before = resting.get(p.index);
      if (stateOf(p).some((v, i) => Math.abs(v - before[i]) > 0.3)) {
        chosen = p.index;
        last = new Map();
        for (const other of pads) resting.set(other.index, stateOf(other));
      }
    }
    // With several listed and none touched yet, don't guess: the first may not be a real one.
    if (chosen === null && pads.length === 1) chosen = pads[0].index;
    if (!pads.some((p) => p.index === chosen) && pads.length > 1) {
      const waiting = `${pads.length} controllers listed. Move a stick or press a button on yours.`;
      if (waiting !== shown) status(shown = waiting);
      return;
    }
    const pad = pads.find((p) => p.index === chosen) ?? pads[0];
    if (!pad) return;
    // Say what is being read, and what is moving, so a dud is easy to spot.
    const moving = pad.axes.map((v, i) => (Math.abs(v) > 0.3 && Math.abs(v) <= 1 ? 'axis ' + (i + 1) : null))
      .concat(pad.buttons.map((b, i) => (b.value > 0.5 ? 'button ' + (i + 1) : null))).filter(Boolean);
    const text = `Reading: ${pad.id} (${pad.axes.length} axes, ${pad.buttons.length} buttons${pads.length > 1 ? `, ${pads.length} controllers listed` : ''}). ${moving.length ? 'Moving: ' + moving.join(', ') : 'Nothing moving.'}`;
    if (text !== shown) status(shown = text);
    const now = read(pad);
    gamepad.onRead({ id: pad.id, index: pad.index, mapping: pad.mapping }, now);
    for (const [id, value] of now) {
      if (Math.abs(value - (last.get(id) ?? -1)) >= 0.01) send(id, value);
    }
    if (learning) {
      learning.baseline ??= now;
      for (const [id, value] of now) {
        if (Math.abs(value - (learning.baseline.get(id) ?? value)) >= MOVED) {
          const { callback } = learning;
          learning = null;
          callback(id);
          break;
        }
      }
    }
    last = now;
  }

  const onConnect = (e) => status('Connected: ' + e.gamepad.id);
  const onDisconnect = () => status('Controller disconnected. Press a button to reconnect.');

  const gamepad = {
    id: 'gamepad',
    name: 'Game controller',
    onRead: () => {}, // told what every control is at, for the drawing
    signals: [
      ...Array.from({ length: AXES }, (_, i) => ({ id: 'gamepad.axis' + (i + 1), label: 'Stick axis ' + (i + 1) })),
      ...Array.from({ length: BUTTONS }, (_, i) => ({ id: 'gamepad.button' + (i + 1), label: 'Button ' + (i + 1) })),
      ...HAT.map(([name]) => ({ id: 'gamepad.hat' + name, label: 'Cross pad ' + name })),
    ],
    meters: [], // the drawing shows what is moving
    // Calls back with the signal of the next control moved or pressed.
    learn(callback) { learning = { callback, baseline: null }; },
    cancelLearn() { learning = null; },
    async start(emit, { status: say }) {
      send = emit;
      status = say;
      last = new Map();
      resting.clear();
      chosen = null;
      shown = '';
      addEventListener('gamepadconnected', onConnect);
      addEventListener('gamepaddisconnected', onDisconnect);
      const pad = [...navigator.getGamepads()].find((p) => p?.connected);
      say(pad ? 'Connected: ' + pad.id : 'Pair the controller, then press a button on it.');
      frame = frames(poll);
    },
    stop() {
      frame?.();
      removeEventListener('gamepadconnected', onConnect);
      removeEventListener('gamepaddisconnected', onDisconnect);
      learning = null;
    },
  };
  return gamepad;
}
