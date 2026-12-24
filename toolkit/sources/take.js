// A recording of what the body did: each frame has its time (ms from the start), the joints
// for drawing, a small copy of the picture, the values that changed and the hits.

export const MOST = 60 * 1000; // ms: the longest take, to keep the pictures' memory in hand

export function createTake() {
  const frames = [];
  let start = null;
  let now = 0;
  return {
    // Returns the stored frame, so its picture can be added when it is ready, or null when full.
    add(time, frame) {
      start ??= time;
      now = time - start;
      if (now > MOST) return null;
      frames.push({ ...frame, at: now });
      return frames.at(-1);
    },
    get full() { return now > MOST; },
    // Null if there was nothing worth looping.
    finish: () => (frames.length > 1 ? { frames, length: frames.at(-1).at + 33 } : null),
  };
}

// What a take actually holds: the names of the values that were ever more than nothing, and
// of the hits that happened. A limb out of sight throughout leaves no name here.
export function recorded(frames) {
  const names = new Set();
  for (const { values = {}, events = {} } of frames) {
    for (const [name, value] of Object.entries(values)) if (value) names.add(name);
    for (const name of Object.keys(events)) names.add(name);
  }
  return names;
}

// Speed and direction for a control from 0 to 1: stopped in the middle, forwards above it and
// backwards below, normal a quarter of the way from either end and four times at the ends.
export function speedFor(v) {
  const x = Math.min(1, Math.max(0, v)) * 2 - 1;
  return 4 * x * Math.abs(x);
}
// Where the control sits for a speed.
export const controlFor = (speed) => 0.5 + Math.sign(speed) * Math.sqrt(Math.abs(speed) / 4) / 2;

// The length a loop takes when locked to the first: the nearest of a quarter, a half,
// or one to four times as long.
export function lockedLength(length, first) {
  const choices = [0.25, 0.5, 1, 2, 3, 4];
  const off = (c) => Math.abs(Math.log(length / (first * c)));
  return first * choices.reduce((best, c) => (off(c) < off(best) ? c : best));
}

// Each step moves on by some time (back, if it is negative) and returns the frames passed, in order. Every frame is
// passed at any speed, so no hit is lost and hits are only spaced differently. It can loop just
// part of the take: from a time, for a length, playing nothing at or after `end`. A loop longer
// than its frames rests on the last one; a shorter one leaves the end off.
export function createPlayer(take) {
  let time = 0; // where in the take we are
  let next = 0; // the first frame not yet passed
  let was = null; // the part looped last step
  const firstAt = (at) => { const i = take.frames.findIndex((f) => f.at >= at); return i < 0 ? take.frames.length : i; };
  return (step, from = 0, length = take.length, end = from + length) => {
    const passed = [];
    const to = from + length;
    const stop = Math.min(to, end);
    if (!was || was.from !== from || was.length !== length) {
      let at = was ? time : from;
      // A part moved along whole carries the playing position with it, keeping its place.
      if (was && Math.abs(was.length - length) < 0.5) at += from - was.from;
      if (at < from || at >= to) at = from + ((((at - from) % length) + length) % length);
      if (!was || at !== time) { time = at; next = firstAt(at); }
      was = { from, length };
    }
    if (step < 0) {
      time += Math.max(step, -length);
      for (;;) {
        while (next > 0 && take.frames[next - 1].at > time && take.frames[next - 1].at >= from) passed.push(take.frames[--next]);
        if (time >= from) return passed;
        time += length;
        // From the far end: every frame that fits in the loop is behind us again.
        next = firstAt(stop);
      }
    }
    time += Math.min(step, length);
    for (;;) {
      while (next < take.frames.length && take.frames[next].at <= time && take.frames[next].at < stop) passed.push(take.frames[next++]);
      if (time < to) return passed;
      time -= length;
      next = firstAt(from);
    }
  };
}
