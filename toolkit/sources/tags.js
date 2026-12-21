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

export function createTags(video, canvas) {
  let stream = null;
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
    mirrored: false,
    setMirror(on) { tags.mirrored = on; video.classList.toggle('mirrored', on); },
    get signals() {
      return tags.ids.flatMap((n) => KINDS.map(([kind, word]) => ({ id: `tags.${kind}${n}`, label: `Tag ${n} ${word}` })));
    },
    get meters() { return []; }, // the picture outlines the tags it sees
    onLost: () => {}, // told when the last tag in view goes
    setIds(ids) {
      release();
      tags.ids = ids;
    },
    async start(send, { status: say }) {
      emit = send;
      status = say;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('No camera here (needs https)');
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
      });
      video.srcObject = stream;
      await video.play();
      worker = new Worker(new URL('../tags/tagReader.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { busy = false; found(e.data.tags); next(); };
      worker.onerror = () => status('The tag reader did not load.');
      running = true;
      busy = false;
      timer = setInterval(check, 100);
      status('Looking for tags...');
      next();
    },
    stop() {
      running = false;
      clearInterval(timer);
      worker?.terminate();
      worker = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      video.srcObject = null;
      release();
      shown = [];
      draw();
    },
  };

  // Wait for a new picture, read it, and only then ask for another.
  function next() {
    if (!running || busy) return;
    const go = () => {
      if (!running || busy) return;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || video.readyState < 2) return next();
      if (grab.width !== w) { grab.width = w; grab.height = h; }
      pen.drawImage(video, 0, 0, w, h);
      const image = pen.getImageData(0, 0, w, h);
      busy = true;
      frameId++;
      worker.postMessage({ id: frameId, width: w, height: h, buffer: image.data.buffer }, [image.data.buffer]);
    };
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(go);
    else setTimeout(go, 30);
  }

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
    draw();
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

  function draw() {
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const g = canvas.getContext('2d');
    g.lineWidth = 3;
    g.font = '24px monospace';
    for (const tag of shown) {
      const mine = tags.ids.includes(tag.id);
      g.strokeStyle = mine ? '#ffffff' : 'rgba(255,255,255,0.4)';
      g.beginPath();
      const flip = (x) => (tags.mirrored ? 1 - x : x) * canvas.width;
      tag.corners.forEach(([x, y], i) => (i ? g.lineTo(flip(x), y * canvas.height) : g.moveTo(flip(x), y * canvas.height)));
      g.closePath();
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillText(String(tag.id), flip(tag.x) - 10, tag.y * canvas.height + 8);
    }
  }

  return tags;
}
