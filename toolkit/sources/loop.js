// Remembers the notes of a Learn take, with their timing, and plays them round.

export function createRecorder(now = () => performance.now()) {
  let events = []; // [milliseconds from the first note, note or null]
  let start = null;
  let last = null;
  return {
    add(note) {
      if (start === null) {
        if (note === null) return; // wait for the first note
        start = now();
      }
      if (note !== last) events.push([Math.round(now() - start), note]);
      last = note;
    },
    // Returns { events, length, heard } where heard is time spent on each of the
    // 12 note names, or null if no note came in.
    finish() {
      if (start === null) return null;
      const end = events.at(-1);
      // Silence after the last note is cut to a short breath.
      const length = end[1] === null ? end[0] + 300 : Math.round(now() - start) + 300;
      if (end[1] !== null) events.push([length - 300, null]);
      const heard = new Array(12).fill(0);
      events.forEach(([at, note], i) => {
        if (note !== null) heard[note % 12] += (events[i + 1]?.[0] ?? length) - at;
      });
      return { events, length, heard };
    },
  };
}

export const noteAt = (take, time) => take.events.findLast(([at]) => at <= time % take.length)?.[1] ?? null;

export function createPlayer(play) {
  let timer = null;
  return {
    get playing() { return timer !== null; },
    start(take) {
      const began = performance.now();
      clearInterval(timer);
      timer = setInterval(() => play(noteAt(take, performance.now() - began)), 30);
    },
    stop() {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
      play(null);
    },
  };
}
