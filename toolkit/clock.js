// Timing that carries on when the window is covered or in the background. A browser slows or
// stops a hidden page's own timers, which would stall the loops and the MIDI just when another
// program is in front. A worker's timers are left alone.

const waiting = new Map(); // id -> { fn, repeat }
let last = 0;
let worker = null;

function start() {
  if (worker || typeof Worker === 'undefined' || typeof URL.createObjectURL !== 'function') return worker;
  const code = `const timers = new Map();
    onmessage = ({ data: { id, ms, repeat } }) => {
      if (ms === undefined) { clearTimeout(timers.get(id)); timers.delete(id); return; }
      timers.set(id, (repeat ? setInterval : setTimeout)(() => { if (!repeat) timers.delete(id); postMessage(id); }, ms));
    };`;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  } catch { return null; }
  worker.onmessage = ({ data: id }) => {
    const timer = waiting.get(id);
    if (!timer) return;
    if (!timer.repeat) waiting.delete(id);
    timer.fn();
  };
  return worker;
}

function timer(ms, fn, repeat) {
  if (!start()) { // no workers (the tests): the ordinary timers
    const id = (repeat ? setInterval : setTimeout)(fn, ms);
    return () => (repeat ? clearInterval : clearTimeout)(id);
  }
  const id = ++last;
  waiting.set(id, { fn, repeat });
  worker.postMessage({ id, ms, repeat });
  return () => { if (waiting.delete(id)) worker.postMessage({ id }); };
}

// Both return a function that cancels.
export const after = (ms, fn) => timer(ms, fn, false);
export const every = (ms, fn) => timer(ms, fn, true);

// Calls fn(now) once a frame: in step with the screen while it is being drawn, and about thirty
// times a second when it isn't. Returns a function that stops it.
export function frames(fn) {
  let stopped = false;
  let frame = 0;
  let spare = null;
  function next() {
    const run = () => {
      cancelAnimationFrame(frame);
      spare();
      if (stopped) return;
      next();
      fn(performance.now());
    };
    frame = requestAnimationFrame(run);
    spare = after(34, run);
  }
  next();
  return () => { stopped = true; cancelAnimationFrame(frame); spare(); };
}
