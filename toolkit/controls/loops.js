// Four loops of recorded body movement, side by side. Each plays by itself, drives the patch
// with signals of its own, and needs neither the camera nor the video it came from.

import { PARTS, bodySignals } from '../sources/pose.js?v=82';
import { controlFor, createPlayer, lockedLength, recorded, speedFor } from '../sources/take.js?v=102';
import { createTrim } from './trim.js?v=102';
import { drawFigure } from '../sources/figure.js?v=100';
import { after, frames } from '../clock.js?v=109';

export const SLOTS = 4;

export function createLoops({ box, emit, changed, quiet }) {
  const slots = Array(SLOTS).fill(null);
  const order = []; // slot numbers in the order recorded: the first sets the lock
  let locked = false;
  let previous = null;

  box.innerHTML = `<div class="loops-head">
      <h3>Loops</h3>
      <label><input type="checkbox" class="lock"> Lock to first</label>
      <button class="btn-secondary restart">Restart all</button>
      <button class="cam-full" title="Full screen" aria-label="Loops full screen">⛶</button>
    </div>
    <div class="loops-row"></div>
    <p class="status" role="status"></p>`;
  const row = box.querySelector('.loops-row');
  const status = box.querySelector('.status');

  const panels = slots.map((_, i) => {
    const el = document.createElement('div');
    el.className = 'loop empty';
    el.innerHTML = `<div class="loop-view"><canvas></canvas><span>Loop ${i + 1}</span></div>
      <div class="loop-controls">
        <p class="row"><button class="btn-secondary play">Pause</button> <button class="btn-secondary clear" aria-label="Clear loop ${i + 1}">✕</button></p>
        <label><input type="checkbox" class="video" checked> Video</label>
        <label class="wide">Speed <span class="speed-text">1x</span><input type="range" class="speed" min="0" max="1" step="0.005" value="0.75" title="Middle stops, left plays backwards. Double click for normal speed."></label>
        <div class="wide">Part <span class="trim-text"></span><div class="trim"></div></div>
      </div>`;
    row.append(el);
    return { el, canvas: el.querySelector('canvas') };
  });

  // The signals of one loop: the camera's, under the loop's own name.
  const signalsOf = (i) => bodySignals(slots[i].parts).filter(({ id }) => slots[i].names.has(id.slice('camera.'.length))).map(({ id, label }) => ({ id: id.replace('camera.', `loops.l${i + 1}.`), label: `Loop ${i + 1}: ${label}` }));

  function release(i) {
    const slot = slots[i];
    if (!slot) return;
    for (const [signal, timer] of slot.hits) { timer(); emit(signal, 0); }
    slot.hits.clear();
    slot.sent = {};
  }

  // Players afresh, so all start together: after a new take, a change of lock, or Restart all.
  function restart() {
    slots.forEach((slot, i) => {
      if (!slot) return;
      release(i);
      slot.player = createPlayer(slot.take);
    });
  }

  // The part of a take that loops, in ms: where it starts, how long each time round, where it stops.
  const chosen = (slot) => (slot.to - slot.from) * slot.take.length;
  function partOf(slot) {
    const first = slots[order[0]];
    const length = locked && first ? lockedLength(chosen(slot), chosen(first)) : chosen(slot);
    return [slot.from * slot.take.length, length, slot.to * slot.take.length];
  }

  function speedOf(i) {
    // Locked loops keep time, so they all go at the first one's speed, each still its own way round.
    const own = slots[i].speed;
    const first = slots[order[0]];
    return locked && first && i !== order[0] ? Math.abs(first.speed) * (own < 0 ? -1 : 1) : own;
  }
  function showSpeeds() {
    slots.forEach((slot, i) => {
      const follows = locked && slot && i !== order[0];
      const input = panels[i].el.querySelector('.speed');
      input.disabled = Boolean(follows);
      const speed = slot ? speedOf(i) : 1;
      input.value = controlFor(speed);
      panels[i].el.querySelector('.speed-text').textContent = Math.round(speed * 100) / 100 + 'x';
    });
  }

  function showPart(i) {
    const slot = slots[i];
    const secs = (part) => (part * slot.take.length / 1000).toFixed(1);
    panels[i].el.querySelector('.trim-text').textContent = `${secs(slot.from)} to ${secs(slot.to)} s`;
  }

  // A new selection. A loop that isn't moving shows the moment at the end being dragged.
  function select(i, from, to, what) {
    const slot = slots[i];
    slot.from = from;
    slot.to = to;
    showPart(i);
    if (!slot.paused && speedOf(i)) return;
    const at = (what === 'to' ? to : from) * slot.take.length;
    const { frames } = slot.take;
    slot.frame = (what === 'to' ? frames.findLast((f) => f.at < at) : frames.find((f) => f.at >= at)) ?? slot.frame;
    if (!slot.paused && slot.frame) give(i, { values: slot.frame.values, events: {} });
  }

  function show() {
    box.hidden = !order.length;
    slots.forEach((slot, i) => {
      panels[i].el.classList.toggle('empty', !slot);
      panels[i].el.querySelector('.play').textContent = slot?.paused ? 'Play' : 'Pause';
      if (!slot) return;
      panels[i].el.querySelector('.loop-view').style.aspectRatio = slot.shape;
      panels[i].trim.set(slot.from, slot.to, Math.min(1, 200 / slot.take.length));
      showPart(i);
    });
    showSpeeds();
  }

  function give(i, frame) {
    const slot = slots[i];
    const name = (n) => `loops.l${i + 1}.${n}`;
    for (const [n, v] of Object.entries(frame.values)) {
      if (v === slot.sent[n]) continue;
      slot.sent[n] = v;
      emit(name(n), v);
    }
    for (const [n, strength] of Object.entries(frame.events)) {
      const signal = name(n);
      if (slot.hits.has(signal)) { slot.hits.get(signal)(); emit(signal, 0); }
      emit(signal, strength);
      slot.hits.set(signal, after(150, () => { slot.hits.delete(signal); emit(signal, 0); }));
    }
  }

  // The kept picture for a frame is unpacked when first wanted, and drawn when it is ready.
  function unpack(slot, frame) {
    if (!frame.pic || slot.unpacking || slot.shown === frame.pic) return;
    slot.unpacking = true;
    createImageBitmap(frame.pic).then((bitmap) => {
      slot.bitmap?.close();
      slot.bitmap = bitmap;
      slot.shown = frame.pic;
    }).catch(() => {}).finally(() => { slot.unpacking = false; });
  }

  function draw(i) {
    const slot = slots[i];
    const { canvas, el } = panels[i];
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !slot) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const g = canvas.getContext('2d');
    g.fillStyle = '#111111';
    g.fillRect(0, 0, width, height);
    const frame = slot.frame;
    if (!frame) return;
    // Fitted in whole, whatever shape the panel is (in full screen they are all one height).
    const w = Math.min(width, height * slot.shape);
    const h = w / slot.shape;
    g.save();
    g.translate((width - w) / 2, (height - h) / 2);
    if (el.querySelector('.video').checked) {
      unpack(slot, frame);
      if (slot.bitmap) {
        g.save();
        if (frame.mirrored) { g.translate(w, 0); g.scale(-1, 1); }
        g.drawImage(slot.bitmap, 0, 0, w, h);
        g.restore();
      }
    }
    if (frame.flat) drawFigure(g, w, h, frame.flat, slot.parts, frame.mirrored, Math.min(1, w / 320), true);
    g.restore();
  }

  function tick(now) {
    const step = previous === null ? 0 : now - previous;
    previous = now;
    slots.forEach((slot, i) => {
      if (!slot) return;
      if (!slot.paused) {
        for (const frame of slot.player(step * speedOf(i), ...partOf(slot))) { slot.frame = frame; give(i, frame); }
      }
      if (!document.hidden) draw(i);
    });
  }
  frames(tick);

  function clear(i) {
    release(i);
    slots[i].bitmap?.close();
    slots[i] = null;
    order.splice(order.indexOf(i), 1);
    panels[i].canvas.width = 0;
    if (locked) restart();
    quiet(i);
    show();
    changed();
  }

  panels.forEach(({ el }, i) => {
    el.querySelector('.play').addEventListener('click', () => {
      const slot = slots[i];
      slot.paused = !slot.paused;
      if (slot.paused) { release(i); quiet(i); }
      show();
    });
    el.querySelector('.clear').addEventListener('click', () => clear(i));
    const speed = el.querySelector('.speed');
    // Holds a little at stop and at normal speed either way, so they are easy to find.
    speed.addEventListener('input', () => {
      const v = Number(speed.value);
      api.setSpeed(i, [0.25, 0.5, 0.75].find((mark) => Math.abs(v - mark) < 0.015) ?? v);
    });
    speed.addEventListener('dblclick', () => api.setSpeed(i, 0.75));
    // Locked loops are lined up again once a selection has been changed.
    panels[i].trim = createTrim(el.querySelector('.trim'), (from, to, what) => select(i, from, to, what), () => { if (locked) restart(); });
  });
  box.querySelector('.lock').addEventListener('change', (e) => { locked = e.target.checked; restart(); show(); });
  box.querySelector('.restart').addEventListener('click', restart);
  // Full screen shows only the loops there are.
  const full = (yes) => {
    box.classList.toggle('full', yes);
    document.body.classList.toggle('performing', yes);
    if (yes) box.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  box.querySelector('.cam-full').addEventListener('click', () => full(!box.classList.contains('full')));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && box.classList.contains('full')) full(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.classList.contains('full')) full(false); });

  const api = {
    get count() { return order.length; },
    get signals() { return slots.flatMap((s, i) => (s ? signalsOf(i) : [])); },
    setSpeed(i, control) {
      const slot = slots[locked && order.length ? order[0] : i];
      if (!slot) return;
      slot.speed = speedFor(control);
      showSpeeds();
    },
    // Turns one loop round, or with no number all of them.
    reverse(only) {
      slots.forEach((slot, i) => { if (slot && (only === undefined || only === i)) slot.speed = -slot.speed; });
      show();
    },
    has: (i) => Boolean(slots[i]),
    // Puts a take in loop i, in place of anything there.
    add(take, i) {
      if (slots[i]) {
        release(i);
        slots[i].bitmap?.close();
        order.splice(order.indexOf(i), 1);
        quiet(i);
      }
      const first = take.frames[0];
      // Only the limbs that were being tracked, and of those only what was actually seen.
      const names = recorded(take.frames);
      const parts = (first.parts ?? Object.keys(PARTS)).filter((part) => [...names].some((n) => n.startsWith(part + '.')));
      slots[i] = { take, shape: first.shape, names, parts, speed: 1, from: 0, to: 1, paused: false, sent: {}, hits: new Map(), frame: null, bitmap: null };
      order.push(i);
      if (locked) restart();
      else slots[i].player = createPlayer(take);
      show();
      changed();
    },
  };
  show();
  return api;
}
