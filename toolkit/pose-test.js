// A trial of body tracking on a video: the skeleton over the picture, and what one arm is doing.

import { stayHere } from './sources/video.js?v=60';
import { ARMS, CONTINUOUS, EVENTS, createArm, measure } from './sources/pose.js?v=64';

const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const model = (kind) => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${kind}/float16/1/pose_landmarker_${kind}.task`;
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const NAMES = { raise: 'Shoulder', bend: 'Elbow', tip: 'Wrist', reach: 'Reach', speed: 'Speed', across: 'Across', up: 'Up',
  snap: 'Snap out', flick: 'Flick', reverse: 'Reverse', overhead: 'Overhead', meet: 'Hands meet' };

const $ = (id) => document.getElementById(id);
const video = $('video');
const view = $('view');
const pen = view.getContext('2d');
const input = document.createElement('canvas'); // the cropped picture the tracker sees

let tracker = null;
let crop = [0, 0, 1, 1];
let arm = createArm();
let selection = null;
let seen = [];
let lastTime = -1;

for (const k of CONTINUOUS) $('bars').insertAdjacentHTML('beforeend', `<div class="bar"><span>${NAMES[k]}</span><b><i id="bar-${k}"></i></b><span id="num-${k}"></span></div>`);
for (const k of EVENTS) $('events').insertAdjacentHTML('beforeend', `<span id="event-${k}">${NAMES[k]}</span>`);

async function load() {
  const old = tracker;
  tracker = null;
  old?.close();
  $('status').textContent = 'Loading the tracker...';
  try {
    const { FilesetResolver, PoseLandmarker } = await import(LIB + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(LIB + '/wasm');
    const make = (delegate) => PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: model($('model').value), delegate }, runningMode: 'VIDEO', numPoses: 1,
    });
    tracker = await make('GPU').catch(() => make('CPU'));
    $('status').textContent = video.srcObject || video.src ? '' : 'Ready. Share the tab with the reel, or choose a video file.';
  } catch (error) {
    $('status').textContent = 'The tracker did not load: ' + error.message;
  }
}

function show(values, events) {
  for (const k of CONTINUOUS) {
    $('bar-' + k).style.width = (values ? values[k] * 100 : 0) + '%';
    $('num-' + k).textContent = values ? values[k].toFixed(2) : '';
  }
  for (const k of Object.keys(events ?? {})) {
    const el = $('event-' + k);
    el.classList.add('on');
    clearTimeout(el.timer);
    el.timer = setTimeout(() => el.classList.remove('on'), 250);
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!video.videoWidth || video.currentTime === lastTime) return;
  lastTime = video.currentTime;
  const [x, y, w, h] = crop;
  const width = Math.round(w * video.videoWidth);
  const height = Math.round(h * video.videoHeight);
  if (input.width !== width || input.height !== height) { input.width = view.width = width; input.height = view.height = height; }
  input.getContext('2d').drawImage(video, x * video.videoWidth, y * video.videoHeight, width, height, 0, 0, width, height);
  pen.drawImage(input, 0, 0);
  if (tracker) {
    const found = tracker.detectForVideo(input, now);
    const points = found.landmarks[0];
    const side = $('arm').value;
    const m = points ? measure(points, found.worldLandmarks[0], side, width, height) : null;
    const out = arm(now, m);
    show(out?.values, out?.events);
    if (points) skeleton(points, ARMS[side]);
    seen.push([now, Boolean(m)]);
    while (seen[0][0] < now - 5000) seen.shift();
    const share = Math.round(100 * seen.filter((s) => s[1]).length / seen.length);
    const rate = seen.length > 1 ? Math.round((seen.length - 1) * 1000 / (now - seen[0][0])) : 0;
    $('stats').textContent = `Arm tracked ${share}% of the last 5 seconds, ${rate} times a second.`;
  }
  if (selection) {
    const [ax, ay, bx, by] = selection;
    pen.setLineDash([12, 8]);
    pen.strokeStyle = '#fff';
    pen.lineWidth = 3;
    pen.strokeRect(ax * view.width, ay * view.height, (bx - ax) * view.width, (by - ay) * view.height);
    pen.setLineDash([]);
  }
}

function skeleton(points, chosen) {
  const dot = view.width / (view.clientWidth || view.width);
  const mine = Object.values(chosen);
  const line = (a, b, colour, thick) => {
    pen.strokeStyle = colour;
    pen.lineWidth = thick * dot;
    pen.beginPath();
    pen.moveTo(points[a].x * view.width, points[a].y * view.height);
    pen.lineTo(points[b].x * view.width, points[b].y * view.height);
    pen.stroke();
  };
  for (const [a, b] of BONES) {
    const lit = mine.includes(a) && mine.includes(b);
    line(a, b, '#000', lit ? 10 : 6);
    line(a, b, lit ? '#ff3b30' : '#fff', lit ? 6 : 2);
  }
}

async function start(set) {
  try {
    video.srcObject?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    video.removeAttribute('src');
    await set();
    await video.play();
    crop = [0, 0, 1, 1];
    arm = createArm();
    seen = [];
    lastTime = -1;
    $('status').textContent = tracker ? '' : 'Loading the tracker...';
  } catch (error) {
    $('status').textContent = 'Could not start: ' + error.message;
  }
}
$('tab').addEventListener('click', () => start(async () => {
  video.srcObject = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, selfBrowserSurface: 'exclude', ...stayHere() });
}));
$('file').addEventListener('change', (e) => e.target.files[0] && start(async () => {
  video.loop = true;
  video.src = URL.createObjectURL(e.target.files[0]);
}));
$('model').addEventListener('change', load);
$('arm').addEventListener('change', () => { arm = createArm(); seen = []; });
$('whole').addEventListener('click', () => { crop = [0, 0, 1, 1]; arm = createArm(); });

const spot = (e) => {
  const box = view.getBoundingClientRect();
  return [Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (e.clientY - box.top) / box.height))];
};
view.addEventListener('pointerdown', (e) => { const [x, y] = spot(e); selection = [x, y, x, y]; view.setPointerCapture(e.pointerId); });
view.addEventListener('pointermove', (e) => { if (selection) [selection[2], selection[3]] = spot(e); });
view.addEventListener('pointerup', () => {
  if (!selection) return;
  const [ax, ay, bx, by] = selection;
  selection = null;
  if (Math.abs(bx - ax) < 0.1 || Math.abs(by - ay) < 0.1) return;
  const [x, y, w, h] = crop;
  crop = [x + Math.min(ax, bx) * w, y + Math.min(ay, by) * h, Math.abs(bx - ax) * w, Math.abs(by - ay) * h];
  arm = createArm();
});

load();
requestAnimationFrame(frame);
