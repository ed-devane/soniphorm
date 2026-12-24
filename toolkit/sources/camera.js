// Camera: a grid over the picture. A zone fires when something moves inside it,
// when the picked colour is in it, or when a fingertip is in it.

import { colourMatcher, zoneColour } from './colour.js?v=29';
import { loadFingertips } from './hands.js?v=29';
import { PARTS, bodySignals, createBody, loadPose } from './pose.js?v=82';
import { createTake } from './take.js?v=82';
import { drawFigure } from './figure.js?v=82';
import { after, frames } from '../clock.js?v=109';

// Share of movement (0 to 1) in each zone between two greyscale frames.
export function zoneMovement(before, after, width, height, cols, rows) {
  const total = new Array(cols * rows).fill(0);
  const count = new Array(cols * rows).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const zone = Math.floor((y * rows) / height) * cols + Math.floor((x * cols) / width);
      const i = y * width + x;
      // Small differences are camera noise, so only clear changes count.
      if (Math.abs(after[i] - before[i]) > 24) total[zone]++;
      count[zone]++;
    }
  }
  return total.map((n, z) => n / count[z]);
}

const W = 96;
const H = 72;

export function createCamera(video, canvas, { tags } = {}) {
  let stream = null;
  let frame = null;
  let emit = null;
  let last = null;
  let active = [];
  const off = new Set(); // zones switched off by tapping them
  const small = document.createElement('canvas');
  small.width = W;
  small.height = H;
  const pen = small.getContext('2d', { willReadFrequently: true });

  let running = false;
  let fingertips = null; // finds the fingers, once loaded
  let tips = [];
  let levels = []; // the last amount sent for each zone
  let pose = null; // finds the body, once loaded
  let skeleton = null; // the points last found, for drawing
  let follow = createBody();
  let sent = {}; // the last value sent for each body signal
  const hits = new Map(); // signal: the timer that lets it go
  const picture = document.createElement('canvas'); // what the body tracker sees
  let recording = null; // the take being made
  const copy = document.createElement('canvas'); // for the little copies of the picture
  const tellTake = () => camera.onTake({ recording: Boolean(recording) });
  // Ends a recording and hands the take over, if there was anything in it.
  function stopRecording() {
    if (!recording) return;
    const made = recording.finish();
    recording = null;
    tellTake();
    if (made) camera.onRecorded(made);
  }

  // The chosen camera, or the back one if none is chosen or it has gone.
  async function openStream() {
    const ask = (video) => navigator.mediaDevices.getUserMedia({ video, audio: false });
    if (camera.deviceId) {
      try { return await ask({ deviceId: { exact: camera.deviceId } }); }
      catch (error) { if (error.name === 'NotAllowedError') throw error; }
    }
    return ask({ facingMode: 'environment' });
  }
  const flipped = () => camera.mirrored && !camera.feed?.noMirror;
  // Cropping: view is the part of the whole picture on show, [left, top, width, height] as fractions.
  const WHOLE = [0, 0, 1, 1];
  let view = WHOLE;
  // While choosing a new crop: what was on show before, to go back to if it is cancelled.
  let before = null;
  let crop = null; // the last crop, kept while the whole picture is on show
  // Picking a colour: the grid is put away so the true colours show, and a tap goes to the
  // picture, not to a zone or a video underneath.
  let picking = false;
  function setPicking(on) {
    picking = on;
    if (on) release();
    stage?.classList.toggle('picking', on);
    draw();
  }
  // The toolkit's own picture box can crop; a room phone's cannot.
  const stage = canvas.parentElement.classList.contains('stage') ? canvas.parentElement : null;
  // A link's player crops itself, so what is captured from it needs no more cropping.
  const shown = () => (camera.feed?.setView ? WHOLE : view);
  // The part being read, as fractions of the video.
  function reading() {
    const [x, y, w, h] = shown();
    return [flipped() ? 1 - x - w : x, y, w, h];
  }
  function setView(next) {
    view = next;
    last = null; // the frame before was of a different area
    camera.feed?.setView?.(view);
    if (view !== WHOLE) crop = view;
    // With the whole picture showing and a crop made, a new box can be dragged straight on it.
    stage?.classList.toggle('redraw', view === WHOLE && Boolean(crop));
    camera.onView(view !== WHOLE, Boolean(before));
    draw();
  }
  function endSelect(next) {
    if (!before) return;
    const previous = before;
    before = null;
    selection = null;
    stage.classList.remove('selecting');
    setView(next ?? previous);
  }
  async function show() {
    video.classList.toggle('mirrored', flipped());
    if (camera.feed) {
      await camera.feed.open(video);
      if (!running) { camera.feed.close(); video.srcObject = null; return; }
      endSelect();
      crop = null;
      setView(WHOLE);
      return;
    }
    const next = await openStream();
    if (!running) { next.getTracks().forEach((t) => t.stop()); return; } // stopped while opening
    stream = next;
    video.srcObject = next;
    await video.play();
    endSelect();
    crop = null;
    setView(WHOLE);
    camera.deviceId = next.getVideoTracks()[0].getSettings().deviceId ?? '';
    camera.onOpen();
  }

  const camera = {
    id: 'camera',
    name: 'Vision',
    cols: 2,
    rows: 2,
    sensitivity: 0.7, // 0 to 1
    deviceId: '', // which camera; empty means the back one
    mode: 'movement', // or 'colour', 'finger', 'body' or 'tags'
    parts: ['leftArm', 'rightArm'], // which parts of the body give signals
    setParts(next) {
      release();
      camera.parts = Object.keys(PARTS).filter((p) => next.includes(p));
      follow = createBody();
    },
    colour: null, // [red, green, blue] picked from the picture
    tolerance: 0.35, // 0 to 1: how far from that colour still counts
    onStatus: () => {},
    feed: null, // where the picture comes from if not a camera: see video.js
    makeFeed: () => null,
    onView: () => {}, // told whether the picture is cropped
    onTake: () => {}, // told when recording starts or stops
    onRecorded: () => {}, // given each finished take
    hideVideo: false, // show only the figure
    // Starts a recording of the body, or ends it.
    record() {
      if (camera.mode !== 'body' || !running) return;
      if (recording) return stopRecording();
      recording = createTake();
      tellTake();
    },
    // Changes where the picture comes from while running.
    async setFeed(feed) {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      video.srcObject = null;
      release();
      camera.feed = feed;
      if (running) await show();
    },
    pickColour() { setPicking(true); },
    // The crop, showing it again if there is one, or asking for one to be dragged.
    showCrop() {
      if (!stage || !running || before || view !== WHOLE) return;
      if (crop) return setView(crop);
      setPicking(false);
      before = view;
      release();
      stage.classList.add('selecting');
      setView(WHOLE);
    },
    showWhole() {
      if (before) return endSelect();
      setView(WHOLE);
    },
    setMode(mode) {
      stopRecording();
      camera.mode = mode;
      setPicking(mode === 'colour' && !camera.colour);
      release();
      last = null;
      tips = [];
      skeleton = null;
      follow = createBody();
      if (running) prepare();
      draw();
    },
    onOpen: () => {}, // told each time a camera opens
    // The cameras on this device. Their names are only given once one is allowed.
    async list() {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
    },
    async choose(id) {
      camera.deviceId = id;
      if (!running || camera.feed) return;
      // Phones often can't have two cameras open, so close the old one first.
      stream?.getTracks().forEach((t) => t.stop());
      release();
      await show();
    },
    mirrored: false, // left and right swapped, on screen and in the zones
    setMirror(on) {
      // Crops are places on screen, so they swap sides with the picture and stay on the same subject.
      if (on !== camera.mirrored) {
        const swap = (c) => (c && c !== WHOLE ? [1 - c[0] - c[2], c[1], c[2], c[3]] : c);
        view = swap(view);
        crop = swap(crop);
        before = swap(before);
      }
      camera.mirrored = on;
      video.classList.toggle('mirrored', flipped());
      last = null; // the previous frame faced the other way
    },
    // Each zone gives a gate (on or off) and an amount (how much is happening in it, 0 to 1).
    get zones() {
      return Array.from({ length: camera.cols * camera.rows },
        (_, i) => ({ id: 'camera.zone' + (i + 1), label: 'Zone ' + (i + 1) }));
    },
    get amounts() {
      return Array.from({ length: camera.cols * camera.rows },
        (_, i) => ({ id: 'camera.amount' + (i + 1), label: 'Zone ' + (i + 1) + ' amount' }));
    },
    // "All zones" is one source standing for every zone: patch it once and each zone plays its own note.
    // Following tags, the signals are the tags' own.
    get signals() { return camera.mode === 'tags' ? [] : camera.mode === 'body' ? bodySignals(camera.parts) : [{ id: 'camera.zones', label: 'All zones' }, ...camera.zones, ...camera.amounts]; },
    // Following the body, only each part's speed gets a bar, to keep the card short.
    get meters() { return camera.mode === 'tags' ? [] : camera.mode === 'body' ? camera.signals.filter((s) => s.id.endsWith('.speed')) : camera.amounts; }, // the amount bars show the gate too, so only they are drawn
    setGrid(cols, rows) {
      release();
      camera.cols = cols;
      camera.rows = rows;
      off.clear();
      draw();
    },
    async start(send) {
      emit = send;
      running = true;
      camera.feed = camera.makeFeed();
      try { await show(); }
      catch (error) { running = false; camera.feed?.close(); camera.feed = null; throw error; }
      prepare();
      let then = 0;
      const tick = (now) => {
        if (!video.videoWidth) return;
        // Zones are read about 15 times a second; a body as often as the picture changes, up to 30.
        if (now - then >= (camera.mode === 'body' ? 32 : 66)) {
          then = now;
          if (camera.feed?.jumped?.()) last = null; // a loop going round is not movement
          read();
        }
        draw(); // every frame, so the picture moves smoothly
      };
      frame = frames(tick);
    },
    stop() {
      running = false;
      frame?.();
      stopRecording();
      tags?.close();
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      camera.feed?.close();
      camera.feed = null;
      endSelect();
      crop = null;
      setView(WHOLE);
      release();
      draw();
    },
  };

  // Fetches the hand tracker the first time fingertips are wanted.
  async function prepare() {
    if (camera.mode === 'tags') return tags.open(emit, camera.onStatus);
    tags?.close();
    const wanted = camera.mode === 'finger' ? !fingertips : camera.mode === 'body' && !pose;
    if (!wanted) return camera.onStatus('');
    const what = camera.mode === 'finger' ? 'hand' : 'body';
    camera.onStatus(`Loading ${what} tracking...`);
    try {
      if (what === 'hand') fingertips = await loadFingertips();
      else pose = await loadPose();
      camera.onStatus('');
    } catch (error) {
      camera.onStatus('Tracking did not load. Check the internet, then choose it again.');
    }
  }

  function set(i, on) {
    if (on === Boolean(active[i])) return;
    active[i] = on;
    emit('camera.zone' + (i + 1), on ? 1 : 0);
  }

  // An amount is only sent when it has moved a little, to keep the traffic down.
  function level(i, value) {
    const v = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
    if (v === (levels[i] ?? 0)) return;
    levels[i] = v;
    emit('camera.amount' + (i + 1), v);
  }

  function release() {
    for (const [signal, timer] of hits) { timer(); emit?.(signal, 0); }
    hits.clear();
    sent = {};
    active.forEach((on, i) => { if (on) emit?.('camera.zone' + (i + 1), 0); });
    levels.forEach((v, i) => { if (v) emit?.('camera.amount' + (i + 1), 0); });
    active = [];
    levels = [];
  }

  // The frame as it is shown, shrunk, so reading it is quick.
  function grab() {
    pen.setTransform(flipped() ? -1 : 1, 0, 0, 1, flipped() ? W : 0, 0);
    const [x, y, w, h] = reading();
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    pen.drawImage(video, x * vw, y * vh, w * vw, h * vh, 0, 0, W, H);
    return pen.getImageData(0, 0, W, H).data;
  }

  // A zone needs this much of itself to fire, and half as much to stay on.
  function fill(amounts) {
    const need = 0.01 + (1 - camera.sensitivity) * 0.3;
    amounts.forEach((amount, i) => {
      set(i, !off.has(i) && amount > (active[i] ? need * 0.5 : need));
      // Full at three times what it takes to switch the zone on.
      level(i, off.has(i) ? 0 : amount / (need * 3));
    });
  }

  // Follows the body: the picture goes to the tracker unmirrored, so left stays the dancer's left.
  function body() {
    if (!pose) return;
    const [x, y, w, h] = reading();
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const scale = Math.min(1, 960 / Math.max(w * vw, h * vh));
    picture.width = Math.max(2, Math.round(w * vw * scale));
    picture.height = Math.max(2, Math.round(h * vh * scale));
    picture.getContext('2d').drawImage(video, x * vw, y * vh, w * vw, h * vh, 0, 0, picture.width, picture.height);
    let found;
    try { found = pose(picture); }
    catch { return; } // a frame the tracker could not use: try the next
    skeleton = found?.flat ?? null;
    const out = follow(performance.now(), found?.flat, found?.deep, picture.width, picture.height, camera.parts);
    // Across goes with what is on screen, so a mirrored picture turns it round.
    const values = {};
    for (const [name, value] of Object.entries(out.values)) {
      values[name] = Math.round((flipped() && /\.(across|turn|tilt)$/.test(name) ? 1 - value : value) * 100) / 100;
    }
    // Every value goes in the take, so it starts from the right place each time round.
    if (recording) {
      const kept = recording.add(performance.now(), { flat: skeleton?.map(({ x, y }) => ({ x, y })) ?? null, values, events: out.events,
        shape: picture.width / picture.height, parts: camera.parts, mirrored: flipped() });
      if (kept) {
        const scale = Math.min(1, 480 / Math.max(picture.width, picture.height));
        copy.width = Math.round(picture.width * scale);
        copy.height = Math.round(picture.height * scale);
        copy.getContext('2d').drawImage(picture, 0, 0, copy.width, copy.height);
        copy.toBlob((blob) => { kept.pic = blob; }, 'image/jpeg', 0.6);
      }
      if (recording.full) stopRecording();
    }
    give(values, out.events);
  }

  function give(values, events) {
    for (const [name, v] of Object.entries(values)) {
      if (v === sent[name]) continue;
      sent[name] = v;
      emit('camera.' + name, v);
    }
    for (const [name, strength] of Object.entries(events)) {
      const signal = 'camera.' + name;
      if (hits.has(signal)) { hits.get(signal)(); emit(signal, 0); }
      emit(signal, strength);
      hits.set(signal, after(150, () => { hits.delete(signal); emit(signal, 0); }));
    }
  }

  function drawBody(g, dot) {
    if (skeleton) drawFigure(g, canvas.width, canvas.height, skeleton, camera.parts, flipped(), dot);
  }

  function read() {
    if (before) return; // choosing an area: nothing fires
    if (camera.mode === 'body') return body();
    if (camera.mode === 'finger') return point();
    if (camera.mode === 'tags') {
      const [x, y, w, h] = reading();
      tags.mirrored = flipped();
      return tags.look(video, x * video.videoWidth, y * video.videoHeight, w * video.videoWidth, h * video.videoHeight);
    }
    const pixels = grab();
    if (camera.mode === 'colour') {
      if (!camera.colour || picking) return;
      // Tapping picks the colour here, so no zone is switched off.
      off.clear();
      return fill(zoneColour(pixels, W, H, camera.cols, camera.rows, colourMatcher(camera.colour, camera.tolerance)));
    }
    const grey = new Uint8Array(W * H);
    for (let i = 0; i < grey.length; i++) {
      grey[i] = (pixels[i * 4] + pixels[i * 4 + 1] + pixels[i * 4 + 2]) / 3;
    }
    if (last) fill(zoneMovement(last, grey, W, H, camera.cols, camera.rows));
    last = grey;
  }

  let handSeen = 0;
  let handHint = false;
  function point() {
    if (!fingertips) return;
    const [cx, cy, cw, ch] = reading();
    try {
      tips = fingertips(video).map((p) => ({ x: (p.x - cx) / cw, y: (p.y - cy) / ch }))
        .filter((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)
        .map((p) => ({ x: flipped() ? 1 - p.x : p.x, y: p.y }));
    }
    catch { return; } // a frame the tracker could not use: try the next
    // Say so when nothing is found, rather than leaving it looking broken.
    const now = performance.now();
    if (tips.length) { handSeen = now; if (handHint) { handHint = false; camera.onStatus(''); } }
    else if (!handHint && now - (handSeen || (handSeen = now)) > 2500) { handHint = true; camera.onStatus('No hand seen. Hold your hand up so the camera sees all of it, with the finger pointing up.'); }
    for (let i = 0; i < camera.cols * camera.rows; i++) {
      const col = i % camera.cols;
      const row = Math.floor(i / camera.cols);
      // A finger already in a zone has to go a little past the edge to leave it.
      const slack = active[i] ? 0.12 : 0;
      set(i, !off.has(i) && tips.some(({ x, y }) =>
        x * camera.cols >= col - slack && x * camera.cols < col + 1 + slack &&
        y * camera.rows >= row - slack && y * camera.rows < row + 1 + slack));
      level(i, active[i] ? 1 : 0);
    }
  }

  function draw() {
    const [sx, sy, sw, sh] = reading();
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const g = canvas.getContext('2d');
    // A link's player is underneath, so the canvas is see-through and takes the box's shape.
    const paint = stage && !camera.feed?.setView;
    if (stage) {
      if (paint) {
        const [, , w, h] = view;
        stage.style.setProperty('--ar', video.videoWidth ? (w * vw) / (h * vh) : 4 / 3);
      }
      canvas.width = canvas.clientWidth || 640;
      canvas.height = canvas.clientHeight || 480;
    } else {
      canvas.width = vw;
      canvas.height = vh;
    }
    // Only the figure: a plain ground, over the player too if there is one.
    const bare = camera.mode === 'body' && camera.hideVideo && !before;
    if (bare) {
      g.fillStyle = '#111111';
      g.fillRect(0, 0, canvas.width, canvas.height);
    } else if (paint && video.videoWidth) {
      g.save();
      if (flipped()) { g.translate(canvas.width, 0); g.scale(-1, 1); }
      g.drawImage(video, sx * vw, sy * vh, sw * vw, sh * vh, 0, 0, canvas.width, canvas.height);
      g.restore();
    }
    // Line widths as they appear on screen, whatever size the video is.
    const dot = canvas.width / (canvas.clientWidth || canvas.width);
    if (picking || before) {
      // A dashed edge, black and white by turns so it shows on any picture. Once a box is
      // being drawn, only the box shows.
      if (!selection) {
        g.lineWidth = 2 * dot;
        g.setLineDash([8 * dot, 8 * dot]);
        for (const [colour, shift] of [['#000000', 0], ['#ffffff', 8 * dot]]) {
          g.strokeStyle = colour;
          g.lineDashOffset = shift;
          g.strokeRect(dot, dot, canvas.width - 2 * dot, canvas.height - 2 * dot);
        }
        g.setLineDash([]);
        g.lineDashOffset = 0;
      }
      return drawSelection(g, dot);
    }
    if (camera.mode === 'body') { drawBody(g, dot); return drawSelection(g, dot); }
    if (camera.mode === 'tags') { if (running) tags.draw(g, canvas.width, canvas.height, dot); return drawSelection(g, dot); }
    g.font = '24px monospace';
    const w = canvas.width / camera.cols;
    const h = canvas.height / camera.rows;
    for (let i = 0; i < camera.cols * camera.rows; i++) {
      const x = (i % camera.cols) * w;
      const y = Math.floor(i / camera.cols) * h;
      const amount = levels[i] ?? 0;
      if (off.has(i)) { g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, w, h); }
      else if (amount > 0) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x, y + h * (1 - amount), w, h * amount); } // the zone's amount, filling up from the bottom
      for (const [colour, width] of [['#000000', 7], ['#ffffff', 3]]) {
        g.strokeStyle = colour;
        g.lineWidth = width * dot;
        g.strokeRect(x, y, w, h);
      }
      g.fillStyle = '#ffffff';
      g.fillText(String(i + 1), x + 10, y + 30);
      if (amount > 0 && !off.has(i)) {
        g.font = '18px monospace';
        g.fillText(String(Math.round(amount * 100)), x + 10, y + h - 10);
        g.font = '24px monospace';
      }
    }
    if (camera.mode !== 'finger' || !running) return drawSelection(g, dot);
    for (const { x, y } of tips) {
      g.beginPath();
      g.arc(x * canvas.width, y * canvas.height, canvas.width / 40, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.strokeStyle = '#111111';
      g.stroke();
    }
    drawSelection(g, dot);
  }

  // Choosing an area: drag from one corner to the other. Nothing moves until it is let go.
  let selection = null; // [fromX, fromY, toX, toY] as fractions of the canvas
  function drawSelection(g, dot) {
    if (!selection) return;
    const [ax, ay, bx, by] = selection;
    const rect = [ax * canvas.width, ay * canvas.height, (bx - ax) * canvas.width, (by - ay) * canvas.height];
    for (const [colour, dash] of [['#000000', []], ['#ffffff', [10 * dot, 8 * dot]]]) {
      g.strokeStyle = colour;
      g.lineWidth = 1.5 * dot;
      g.setLineDash(dash);
      g.strokeRect(...rect);
    }
    g.setLineDash([]);
  }
  const spot = (e) => {
    const box = canvas.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (e.clientY - box.top) / box.height))];
  };
  let dragged = false; // the drag was a box, so the click ending it does nothing else
  canvas.addEventListener('pointerdown', (e) => {
    dragged = Boolean(before);
    if (!before && !(stage && !picking && view === WHOLE && crop)) return;
    const [x, y] = spot(e);
    selection = [x, y, x, y];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!selection) return;
    [selection[2], selection[3]] = spot(e);
    const box = canvas.getBoundingClientRect();
    // More than a wobble is a drag, not a tap on a zone.
    if (Math.hypot((selection[2] - selection[0]) * box.width, (selection[3] - selection[1]) * box.height) > 8) dragged = true;
  });
  canvas.addEventListener('pointerup', () => {
    if (!selection) return;
    const [ax, ay, bx, by] = selection;
    selection = null;
    // Too small to be meant: stay here.
    if (Math.abs(bx - ax) < 0.05 || Math.abs(by - ay) < 0.05) return draw();
    const next = [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)];
    if (before) endSelect(next); else setView(next);
  });
  canvas.addEventListener('pointercancel', () => { selection = null; });

  canvas.addEventListener('click', (e) => {
    if (dragged) return; // that was a rectangle, not a tap
    const box = canvas.getBoundingClientRect();
    // Where the tap was, 0 to 1.
    const u = (e.clientX - box.left) / box.width;
    const v = (e.clientY - box.top) / box.height;
    if (camera.mode === 'body') return; // no zones to switch off
    if (camera.mode === 'colour') {
      if (!picking || !running || !video.videoWidth) return;
      // The average of a few pixels around the tap.
      const pixels = grab();
      const at = (v, size) => Math.min(size - 2, Math.max(1, Math.floor(v * size)));
      const cx = at(u, W);
      const cy = at(v, H);
      const sum = [0, 0, 0];
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (let x = cx - 1; x <= cx + 1; x++) sum.forEach((_, k) => { sum[k] += pixels[(y * W + x) * 4 + k]; });
      }
      camera.colour = sum.map((v) => Math.round(v / 9));
      setPicking(false);
      camera.onColour();
      return;
    }
    const col = Math.min(camera.cols - 1, Math.floor(u * camera.cols));
    const row = Math.min(camera.rows - 1, Math.floor(v * camera.rows));
    const zone = row * camera.cols + col;
    if (off.has(zone)) off.delete(zone);
    else {
      off.add(zone);
      if (active[zone]) { active[zone] = false; emit?.('camera.zone' + (zone + 1), 0); }
      if (levels[zone]) { levels[zone] = 0; emit?.('camera.amount' + (zone + 1), 0); }
    }
    draw();
  });

  draw();
  return camera;
}
