// Game controller: sticks and buttons, once it has been paired with the device and a button pressed.

export const AXES = 4;
export const BUTTONS = 16;
const MOVED = 0.4; // how far a control must move from where it was to be picked by Learn

// A stick goes from -1 to 1. Near the middle it counts as exactly the middle, because sticks rarely rest at 0.
export const axisValue = (v) => (Math.abs(v) < 0.08 ? 0.5 : Math.min(1, Math.max(0, (v + 1) / 2)));

export function createGamepad() {
  let send = null;
  let status = () => {};
  let frame = null;
  let last = new Map();
  let learning = null; // { callback, baseline }

  function read(pad) {
    const now = new Map();
    pad.axes.slice(0, AXES).forEach((v, i) => now.set('gamepad.axis' + (i + 1), axisValue(v)));
    pad.buttons.slice(0, BUTTONS).forEach((b, i) => now.set('gamepad.button' + (i + 1), b.value));
    return now;
  }

  function poll() {
    frame = requestAnimationFrame(poll);
    const pad = [...navigator.getGamepads()].find((p) => p?.connected);
    if (!pad) return;
    const now = read(pad);
    for (const [id, value] of now) {
      if (Math.abs(value - (last.get(id) ?? -1)) >= 0.01) send(id, value);
    }
    if (learning) {
      learning.baseline ??= now;
      for (const [id, value] of now) {
        if (Math.abs(value - learning.baseline.get(id)) >= MOVED) {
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
    signals: [
      ...Array.from({ length: AXES }, (_, i) => ({ id: 'gamepad.axis' + (i + 1), label: 'Stick axis ' + (i + 1) })),
      ...Array.from({ length: BUTTONS }, (_, i) => ({ id: 'gamepad.button' + (i + 1), label: 'Button ' + (i + 1) })),
    ],
    get meters() { return gamepad.signals.slice(0, AXES); }, // the sticks only: 16 button bars would be clutter
    // Calls back with the signal of the next control moved or pressed.
    learn(callback) { learning = { callback, baseline: null }; },
    cancelLearn() { learning = null; },
    async start(emit, { status: say }) {
      send = emit;
      status = say;
      last = new Map();
      addEventListener('gamepadconnected', onConnect);
      addEventListener('gamepaddisconnected', onDisconnect);
      const pad = [...navigator.getGamepads()].find((p) => p?.connected);
      say(pad ? 'Connected: ' + pad.id : 'Pair the controller, then press a button on it.');
      frame = requestAnimationFrame(poll);
    },
    stop() {
      cancelAnimationFrame(frame);
      removeEventListener('gamepadconnected', onConnect);
      removeEventListener('gamepaddisconnected', onDisconnect);
      learning = null;
    },
  };
  return gamepad;
}
