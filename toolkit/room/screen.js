// The room screen: shows the QR code, lists the roles, and passes the combined
// values of the people on each role to the toolkit's router and outputs.

import { COLOURS, DEFAULT_ROLES, MAX_ROLES, SETTINGS, SIGNALS, isCode, randomCode } from './config.js?v=1';
import { openLink } from './link.js?v=1';
import { readReading } from './message.js?v=1';
import { createRoom } from './people.js?v=1';
import { createRouter, newRoute } from '../router.js?v=37';
import { createSynth } from '../outputs/synth.js?v=37';
import { createRelay } from '../outputs/relay.js?v=46';

const $ = (id) => document.getElementById(id);
const KEY = 'soniphorm-toolkit-room-' + SETTINGS.ROUND;

// The code is made once and kept, so the QR code stays the same.
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* start fresh */ }
const code = isCode(saved.code) ? saved.code : randomCode(6);
const recipe = (saved.roles?.length ? saved.roles : DEFAULT_ROLES).slice(0, MAX_ROLES);
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify({ code, roles: recipe })); } catch { /* private browsing */ }
};

// ---- sound and outputs ---------------------------------------------------------
let context = null;
let master = null;
const getContext = () => {
  context ??= new (window.AudioContext || window.webkitAudioContext)();
  if (context.state === 'suspended') context.resume();
  return context;
};
const getOutput = () => {
  if (!master) { master = getContext().createGain(); master.connect(getContext().destination); }
  return master;
};
const synth = createSynth(getContext, getOutput);
const relay = createRelay();
const outputs = [synth, relay];
const targets = new Map(outputs.flatMap((o) => o.targets.map((t) => [t.id, { ...t, output: o }])));
const router = createRouter((id) => targets.get(id)?.kind, (id, v, from, note, route) => targets.get(id).output.set(id, v, from, note, route));

// ---- the room ------------------------------------------------------------------
const room = createRoom();
let link = null;

// One route for each role, from "role.N", with the recipe's target.
function patch() {
  router.setRoutes(recipe.map((r, i) => ({ ...newRoute('role.' + i, r.to), smooth: 0.3 })));
  synth.hush();
  relay.release();
}
function setRecipe() {
  room.setRoles(recipe);
  patch();
  save();
  draw();
  tell();
}

// What the phones are told: each role's signal, and who has which role.
const tell = () => link?.send('out', JSON.stringify({ roles: recipe.map((r) => r.signal), who: room.assignments() }));

function onMessage(text) {
  const reading = readReading(text);
  if (!reading) return;
  const result = room.hear(reading);
  if (result === 'joined') {
    console.log(`${reading.id} joined as role ${room.assignments()[reading.id] + 1}`);
    tell(); // straight away, so the new phone gets its colour
    show();
  }
}

// Passes each role's average on. A role nobody is sending to is left alone.
let anyone = false;
setInterval(() => {
  const values = room.values();
  values.forEach((value, i) => { if (value !== null) router.emit('role.' + i, value); });
  const now = room.count() > 0;
  if (anyone && !now) { synth.hush(); relay.release(); }
  anyone = now;
  show();
}, SETTINGS.ROUTE_EVERY_MS);
setInterval(tell, SETTINGS.SCREEN_REPORT_MS);

// ---- page ----------------------------------------------------------------------
function show() {
  const n = room.count();
  $('count').textContent = n === 0 ? 'Nobody yet' : `${n} joined`;
  const counts = room.perRole();
  document.querySelectorAll('[data-people]').forEach((el) => { el.textContent = counts[el.dataset.people] ?? 0; });
}

function picker(groups, value, label) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', label);
  for (const group of groups) {
    const box = document.createElement('optgroup');
    box.label = group.name;
    for (const item of group.items) box.append(new Option(item.label, item.id));
    select.append(box);
  }
  select.value = value;
  return select;
}

function draw() {
  const list = $('roles');
  list.textContent = '';
  recipe.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'role';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = COLOURS[i][1];
    dot.title = COLOURS[i][0];
    const people = document.createElement('b');
    people.dataset.people = i;
    const from = picker([{ name: 'Phone', items: SIGNALS }], r.signal, 'Phone sends');
    const to = picker(outputs.map((o) => ({ name: o.name, items: o.targets })), r.to, 'Screen does');
    from.addEventListener('change', () => { r.signal = from.value; setRecipe(); });
    to.addEventListener('change', () => { r.to = to.value; setRecipe(); });
    const remove = document.createElement('button');
    remove.className = 'plain';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove this role');
    remove.disabled = recipe.length <= 1;
    remove.addEventListener('click', () => { recipe.splice(i, 1); setRecipe(); });
    row.append(dot, people, from, to, remove);
    list.append(row);
  });
  $('add-role').disabled = recipe.length >= MAX_ROLES;
  show();
}

$('add-role').addEventListener('click', () => {
  if (recipe.length < MAX_ROLES) { recipe.push({ signal: 'tilt.roll', to: 'synth.pitch' }); setRecipe(); }
});

const address = new URL('join.html?r=' + code, location.href).href;
$('address').href = $('address').textContent = address;
if (typeof qrcode === 'undefined') {
  $('code').textContent = 'The QR code library did not load. Type the address instead.';
} else {
  const qr = qrcode(0, 'M');
  qr.addData(address);
  qr.make();
  $('code').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 16, scalable: true });
}

// Sound has to start with a tap.
$('start').addEventListener('click', async () => {
  getOutput();
  link ??= await openLink({
    code, listen: 'in', onMessage,
    onState: (connected, text) => { $('state').textContent = text; },
  });
  $('start').hidden = true;
  tell();
});

// The combined values can also go out in the toolkit's own format, to receive.html or Centipede.
let sending = false;
$('connect').addEventListener('click', async () => {
  if (sending) { relay.disconnect(); sending = false; $('connect').textContent = 'Send on the channel: connect'; return; }
  try {
    await relay.connect(code, (text) => { $('relay-status').textContent = text; });
    sending = true;
    $('connect').textContent = 'Send on the channel: disconnect';
  } catch (error) { $('relay-status').textContent = error.message; }
});
$('receive-link').href = '../receive.html#' + encodeURIComponent(code);

room.setRoles(recipe);
patch();
draw();
