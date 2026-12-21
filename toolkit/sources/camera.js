// Camera: a grid over the picture. A zone fires when something moves inside it,
// when the picked colour is in it, or when a fingertip is in it.

import { colourMatcher, zoneColour } from './colour.js?v=29';
import { loadFingertips } from './hands.js?v=29';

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

export function createCamera(video, canvas) {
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

  // The chosen camera, or the back one if none is chosen or it has gone.
  async function openStream() {
    const ask = (video) => navigator.mediaDevices.getUserMedia({ video, audio: false });
    if (camera.deviceId) {
      try { return await ask({ deviceId: { exact: camera.deviceId } }); }
      catch (error) { if (error.name === 'NotAllowedError') throw error; }
    }
    return ask({ facingMode: 'environment' });
  }
  async function show() {
    const next = await openStream();
    if (!running) { next.getTracks().forEach((t) => t.stop()); return; } // stopped while opening
    stream = next;
    video.srcObject = next;
    await video.play();
    last = null;
    camera.deviceId = next.getVideoTracks()[0].getSettings().deviceId ?? '';
    camera.onOpen();
  }

  const camera = {
    id: 'camera',
    name: 'Camera grid',
    cols: 2,
    rows: 2,
    sensitivity: 0.7, // 0 to 1
    deviceId: '', // which camera; empty means the back one
    mode: 'movement', // or 'colour' or 'finger'
    colour: null, // [red, green, blue] picked from the picture
    tolerance: 0.35, // 0 to 1: how far from that colour still counts
    onStatus: () => {},
    onColour: () => {},
    setMode(mode) {
      camera.mode = mode;
      release();
      last = null;
      tips = [];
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
      if (!running) return;
      // Phones often can't have two cameras open, so close the old one first.
      stream?.getTracks().forEach((t) => t.stop());
      release();
      await show();
    },
    mirrored: false, // left and right swapped, on screen and in the zones
    setMirror(on) {
      camera.mirrored = on;
      video.classList.toggle('mirrored', on);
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
    get signals() { return [{ id: 'camera.zones', label: 'All zones' }, ...camera.zones, ...camera.amounts]; },
    get meters() { return camera.amounts; }, // the amount bars show the gate too, so only they are drawn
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
      await show();
      prepare();
      let then = 0;
      const tick = (now) => {
        frame = requestAnimationFrame(tick);
        if (now - then < 66 || !video.videoWidth) return; // about 15 times a second
        then = now;
        read();
        draw();
      };
      frame = requestAnimationFrame(tick);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      release();
      draw();
    },
  };

  // Fetches the hand tracker the first time fingertips are wanted.
  async function prepare() {
    if (camera.mode !== 'finger' || fingertips) return camera.onStatus('');
    camera.onStatus('Loading hand tracking...');
    try {
      fingertips = await loadFingertips();
      camera.onStatus('');
    } catch (error) {
      camera.onStatus('Hand tracking did not load. Check the internet, then choose it again.');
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
    active.forEach((on, i) => { if (on) emit?.('camera.zone' + (i + 1), 0); });
    levels.forEach((v, i) => { if (v) emit?.('camera.amount' + (i + 1), 0); });
    active = [];
    levels = [];
  }

  // The frame as it is shown, shrunk, so reading it is quick.
  function grab() {
    pen.setTransform(camera.mirrored ? -1 : 1, 0, 0, 1, camera.mirrored ? W : 0, 0);
    pen.drawImage(video, 0, 0, W, H);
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

  function read() {
    if (camera.mode === 'finger') return point();
    const pixels = grab();
    if (camera.mode === 'colour') {
      if (!camera.colour) return;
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
    try { tips = fingertips(video).map((p) => ({ x: camera.mirrored ? 1 - p.x : p.x, y: p.y })); }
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
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const g = canvas.getContext('2d');
    const w = canvas.width / camera.cols;
    const h = canvas.height / camera.rows;
    g.lineWidth = 2;
    g.font = '24px monospace';
    for (let i = 0; i < camera.cols * camera.rows; i++) {
      const x = (i % camera.cols) * w;
      const y = Math.floor(i / camera.cols) * h;
      const amount = levels[i] ?? 0;
      if (off.has(i)) { g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, w, h); }
      else if (amount > 0) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x, y + h * (1 - amount), w, h * amount); } // the zone's amount, filling up from the bottom
      g.strokeStyle = '#ffffff';
      g.strokeRect(x, y, w, h);
      g.fillStyle = '#ffffff';
      g.fillText(String(i + 1), x + 10, y + 30);
      if (amount > 0 && !off.has(i)) {
        g.font = '18px monospace';
        g.fillText(String(Math.round(amount * 100)), x + 10, y + h - 10);
        g.font = '24px monospace';
      }
    }
    if (camera.mode !== 'finger' || !running) return;
    for (const { x, y } of tips) {
      g.beginPath();
      g.arc(x * canvas.width, y * canvas.height, canvas.width / 40, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.strokeStyle = '#111111';
      g.stroke();
    }
  }

  canvas.addEventListener('click', (e) => {
    const box = canvas.getBoundingClientRect();
    if (camera.mode === 'colour') {
      if (!running || !video.videoWidth) return;
      // The average of a few pixels around the tap.
      const pixels = grab();
      const at = (v, size) => Math.min(size - 2, Math.max(1, Math.floor(v * size)));
      const cx = at((e.clientX - box.left) / box.width, W);
      const cy = at((e.clientY - box.top) / box.height, H);
      const sum = [0, 0, 0];
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (let x = cx - 1; x <= cx + 1; x++) sum.forEach((_, k) => { sum[k] += pixels[(y * W + x) * 4 + k]; });
      }
      camera.colour = sum.map((v) => Math.round(v / 9));
      camera.onColour();
      return;
    }
    const col = Math.floor(((e.clientX - box.left) / box.width) * camera.cols);
    const row = Math.floor(((e.clientY - box.top) / box.height) * camera.rows);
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
