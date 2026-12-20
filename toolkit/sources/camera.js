// Camera: a grid over the picture. A zone fires when something moves inside it.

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
    get signals() {
      return Array.from({ length: camera.cols * camera.rows },
        (_, i) => ({ id: 'camera.zone' + (i + 1), label: 'Zone ' + (i + 1) }));
    },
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

  function release() {
    active.forEach((on, i) => { if (on) emit?.('camera.zone' + (i + 1), 0); });
    active = [];
  }

  function read() {
    pen.setTransform(camera.mirrored ? -1 : 1, 0, 0, 1, camera.mirrored ? W : 0, 0);
    pen.drawImage(video, 0, 0, W, H);
    const pixels = pen.getImageData(0, 0, W, H).data;
    const grey = new Uint8Array(W * H);
    for (let i = 0; i < grey.length; i++) {
      grey[i] = (pixels[i * 4] + pixels[i * 4 + 1] + pixels[i * 4 + 2]) / 3;
    }
    if (last) {
      const need = 0.01 + (1 - camera.sensitivity) * 0.3;
      zoneMovement(last, grey, W, H, camera.cols, camera.rows).forEach((amount, i) => {
        const on = !off.has(i) && amount > (active[i] ? need * 0.5 : need);
        if (on !== Boolean(active[i])) { active[i] = on; emit('camera.zone' + (i + 1), on ? 1 : 0); }
      });
    }
    last = grey;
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
      if (off.has(i)) { g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, w, h); }
      else if (active[i]) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x, y, w, h); }
      g.strokeStyle = '#ffffff';
      g.strokeRect(x, y, w, h);
      g.fillStyle = '#ffffff';
      g.fillText(String(i + 1), x + 10, y + 30);
    }
  }

  canvas.addEventListener('click', (e) => {
    const box = canvas.getBoundingClientRect();
    const col = Math.floor(((e.clientX - box.left) / box.width) * camera.cols);
    const row = Math.floor(((e.clientY - box.top) / box.height) * camera.rows);
    const zone = row * camera.cols + col;
    if (off.has(zone)) off.delete(zone);
    else {
      off.add(zone);
      if (active[zone]) { active[zone] = false; emit?.('camera.zone' + (zone + 1), 0); }
    }
    draw();
  });

  draw();
  return camera;
}
