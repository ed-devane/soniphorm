// Paper tags: printed ArUco squares the camera finds. Each tag you choose gives whether it is
// seen, where it is (across and up), which way it is turned and how big it looks (near or far).
// Same tags as Soniphorm Centipede (ARUCO_5X5_1000). Print them from tags.html.

export const MAX_ID = 399;
const GONE = 350; // ms unseen before a tag counts as gone, so one missed frame doesn't flicker

// A tag as the reader gives it, as 0 to 1 amounts. Turn goes round once: 0.5 is upright, and it jumps at the ends.
// Mirrored, it is as seen on a screen that shows the picture flipped: left and right swap and the turn runs the other way.
export function tagValues(tag, frameWidth, mirrored = false) {
  return {
    across: clamp(mirrored ? 1 - tag.x : tag.x),
    up: clamp(1 - tag.y),
    turn: clamp(((mirrored ? -tag.rot : tag.rot) + 180) / 360),
    // Full when the tag is a third of the picture wide.
    size: clamp(tag.px / (frameWidth / 3)),
  };
}
const clamp = (v) => Math.min(1, Math.max(0, v));

// "0-3, 7" as [0, 1, 2, 3, 7]. Ignores anything else, at most 8.
export function parseIds(text) {
  const ids = [];
  for (const part of String(text).split(',')) {
    const found = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!found) continue;
    const from = Number(found[1]);
    const to = Number(found[2] ?? found[1]);
    for (let id = Math.min(from, to); id <= Math.min(Math.max(from, to), MAX_ID); id++) {
      if (!ids.includes(id) && ids.length < 8) ids.push(id);
    }
  }
  return ids;
}

const KINDS = [
  ['seen', 'seen'], ['across', 'across'], ['up', 'up'], ['turn', 'turn'], ['size', 'size'],
];

export function createTags() {
  let worker = null;
  let running = false;
  let busy = false;
  let frameId = 0;
  let emit = () => {};
  let status = () => {};
  const grab = document.createElement('canvas');
  const pen = grab.getContext('2d', { willReadFrequently: true });
  const state = new Map(); // id -> { lastSeen, sent: { kind: value } }
  let shown = []; // tags in the last read, for drawing
  let timer = null;

  const tags = {
    id: 'tags',
    name: 'Paper tags',
    ids: [0, 1, 2, 3],
    mirrored: false, // whether the picture is shown flipped
    get signals() {
      return tags.ids.flatMap((n) => KINDS.map(([kind, word]) => ({ id: `tags.${kind}${n}`, label: `Tag ${n} ${word}` })));
    },
    get meters() { return []; }, // the picture outlines the tags it sees
    onLost: () => {}, // told when the last tag in view goes
    setIds(ids) {
      release();
      tags.ids = ids;
    },
    // Vision calls these: open when it starts following tags, look with each frame, close after.
    open(send, say) {
      if (running) return;
      emit = send;
      status = say;
      worker = new Worker(new URL('../tags/tagReader.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { busy = false; found(e.data.tags); };
      worker.onerror = () => status('The tag reader did not load.');
      running = true;
      busy = false;
      timer = setInterval(check, 100);
      status('Looking for tags...');
    },
    close() {
      if (!running) return;
      running = false;
      clearInterval(timer);
      worker.terminate();
      worker = null;
      release();
      shown = [];
    },
    // Reads the part [x, y, w, h] of the video, in its own pixels, unless still busy with the last.
    look(video, x, y, w, h) {
      if (!running || busy || !w || !h) return;
      const scale = Math.min(1, 1280 / Math.max(w, h));
      const width = Math.round(w * scale);
      const height = Math.round(h * scale);
      if (grab.width !== width || grab.height !== height) { grab.width = width; grab.height = height; }
      pen.drawImage(video, x, y, w, h, 0, 0, width, height);
      const image = pen.getImageData(0, 0, width, height);
      busy = true;
      frameId++;
      worker.postMessage({ id: frameId, width, height, buffer: image.data.buffer }, [image.data.buffer]);
    },
    // Outlines the tags in view on a picture of the given size.
    draw(g, width, height, dot) {
      g.lineWidth = 3 * dot;
      g.font = `${20 * dot}px monospace`;
      for (const tag of shown) {
        const mine = tags.ids.includes(tag.id);
        const flip = (x) => (tags.mirrored ? 1 - x : x) * width;
        g.strokeStyle = mine ? '#ff3b30' : '#ffffff';
        g.beginPath();
        tag.corners.forEach(([x, y], i) => (i ? g.lineTo(flip(x), y * height) : g.moveTo(flip(x), y * height)));
        g.closePath();
        g.stroke();
        g.fillStyle = mine ? '#ff3b30' : '#ffffff';
        g.fillText(String(tag.id), flip(tag.x) - 8 * dot, tag.y * height + 7 * dot);
      }
    },
  };

  function send(n, kind, value) {
    const s = state.get(n);
    const v = Math.round(value * 100) / 100;
    if (s.sent[kind] === v) return;
    s.sent[kind] = v;
    emit(`tags.${kind}${n}`, v);
  }

  function found(list) {
    const now = performance.now();
    shown = list;
    for (const tag of list) {
      if (!tags.ids.includes(tag.id)) continue;
      if (!state.has(tag.id)) state.set(tag.id, { lastSeen: 0, sent: {} });
      state.get(tag.id).lastSeen = now;
      const v = tagValues(tag, grab.width, tags.mirrored);
      send(tag.id, 'seen', 1);
      send(tag.id, 'across', v.across);
      send(tag.id, 'up', v.up);
      send(tag.id, 'turn', v.turn);
      send(tag.id, 'size', v.size);
    }
    const seen = list.filter((t) => tags.ids.includes(t.id)).map((t) => t.id);
    status(seen.length ? 'Seeing tag ' + seen.join(', ') : list.length ? `Tag ${list.map((t) => t.id).join(', ')} seen, not in your list.` : 'No tag seen. Hold one up, flat to the camera.');
  }

  // A tag unseen for a moment goes quiet: its gate closes and its amounts go to nothing.
  function check() {
    const now = performance.now();
    let lost = false;
    for (const [n, s] of state) {
      if (s.lastSeen && now - s.lastSeen > GONE) { s.lastSeen = 0; send(n, 'seen', 0); lost = true; }
    }
    if (lost && [...state.values()].every((s) => !s.lastSeen)) tags.onLost();
  }

  function release() {
    for (const [n, s] of state) {
      for (const [kind] of KINDS) if (s.sent[kind]) emit(`tags.${kind}${n}`, 0);
    }
    state.clear();
  }

  return tags;
}
