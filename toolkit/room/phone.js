// The phone page: starts what its role needs, sends those numbers, and shows its colour.
// It deliberately doesn't say what the person controls.

import { COLOURS, CAMERA_GRID, SETTINGS, isCode, isId, randomCode, sourceOf } from './config.js?v=1';
import { openLink } from './link.js?v=1';
import { writeReading } from './message.js?v=1';
import { createTilt } from '../sources/tilt.js?v=29';
import { createCamera } from '../sources/camera.js?v=29';

const element = (id) => document.getElementById(id);
const say = (text) => { element('status').textContent = text; };
const code = (new URLSearchParams(location.search).get('r') ?? '').trim().toLowerCase();

// Each browser tab is one person, and stays the same person if reloaded.
function personId() {
  let id = sessionStorage.getItem('toolkitRoomId') ?? '';
  if (!isId(id)) {
    id = randomCode();
    sessionStorage.setItem('toolkitRoomId', id);
  }
  return id;
}

const tilt = createTilt();
const camera = createCamera(element('cam-video'), element('cam-grid'));
camera.onStatus = (text) => say(text);
let id = '';
let link = null;
let latest = {};     // the latest value of every signal the sources have given
let signal = null;   // the one signal this person's role sends
let sent = null;
let sentAt = 0;
let screenAt = 0;
let relay = { connected: false, text: 'Connecting...' };
let cameraOn = false;

const emit = (name, value) => { latest[name] = value; };

async function useCamera(yes) {
  if (yes === cameraOn) return;
  cameraOn = yes;
  element('cam-box').hidden = !yes;
  if (!yes) return camera.stop();
  try {
    camera.setGrid(...CAMERA_GRID);
    await camera.start(emit, { status: say });
  } catch (error) {
    cameraOn = false;
    element('cam-box').hidden = true;
    say('Could not open the camera: ' + error.message);
  }
}

function onScreen(text) {
  let message;
  try { message = JSON.parse(text); } catch { return console.warn('Ignored a message that wasn\'t from the screen'); }
  screenAt = Date.now();
  const role = message?.who?.[id];
  const next = message?.roles?.[role];
  if (next === undefined) return;
  if (next !== signal) { signal = next; sent = null; }
  const [name, colour] = COLOURS[role] ?? COLOURS[0];
  document.body.style.background = colour;
  element('heading').textContent = `You are ${name}`;
  useCamera(sourceOf(signal) === 'camera');
}

function send() {
  if (document.hidden || !link) return;
  const now = Date.now();
  const value = signal === null ? undefined : latest[signal];
  const moved = value !== undefined && (sent === null || Math.abs(value - sent) >= SETTINGS.SEND_CHANGE);
  if (!moved && now - sentAt < SETTINGS.KEEP_ALIVE_MS) return;
  // With no reading yet, the id alone says "I am here".
  link.send('in', writeReading(id, value === undefined ? {} : { [signal]: value }));
  if (value !== undefined) sent = value;
  sentAt = now;
}

function report() {
  if (!relay.connected) say(relay.text);
  else if (Date.now() - screenAt > SETTINGS.SILENT_MS) say("Can't see the screen yet. Is the room page open?");
  else if (signal === null) say('Joining...');
  else if (sourceOf(signal) === 'tilt' && !('tilt.roll' in latest)) say('Move the phone. If nothing happens, this phone may have no motion sensor.');
  else say("You're in. Watch the big screen.");
}

async function join() {
  element('start').disabled = true;
  try {
    // Straight after the tap, because iPhones only allow motion access then.
    await tilt.start(emit, { status: say });
  } catch (error) {
    say('Could not get motion access: ' + error.message + ' Close this tab, scan again and allow it.');
    element('start').disabled = false;
    return;
  }
  element('start').hidden = true;
  id = personId();
  link = await openLink({ code, listen: 'out', onMessage: onScreen, onState: (connected, text) => { relay = { connected, text }; } });
  if (!link) return say(relay.text);
  try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed: carry on */ }
  setInterval(send, SETTINGS.SEND_EVERY_MS);
  setInterval(report, 500);
}

if (!isCode(code)) {
  element('start').hidden = true;
  say('Scan the QR code on the big screen to open this page.');
} else if (!window.isSecureContext) {
  element('start').hidden = true;
  say('Sensors need an https address.');
} else {
  element('start').addEventListener('click', join);
}
