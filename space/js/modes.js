// Build, Walk and Render, and the animation clock.
import { app } from './app.js';
import { $ } from './spaces.js';
import { V, rebuild, fit, redraw, draw } from './view.js';
import { panel, syncRot } from './panels.js';
import { rlen, nowId, nowBox, makeProfile, drawProfile } from './route.js';
import { playing, kill, changed, apply, aim, stopSound, playSound } from './audio.js';
import { cards, preview, rReady } from './render.js';

app.walking = false;
function setMode(m) {
  if (m === app.mode) return;
  const back = app.mode === 'render';
  app.mode = m;
  app.spin = false;
  app.walking = false;
  app.adding = false;
  $('go').textContent = 'Walk';
  if (m === 'render') {
    stopSound();
    kill('live');
  }
  document.querySelectorAll('.tabs [data-mode]').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === m));
  $('work').dataset.mode = m;
  ['pal', 'strip', 'set', 'undo'].forEach((i) => ($(i).hidden = m === 'render'));
  $('render').hidden = m !== 'render';
  if (back || m === 'render') V.refit = true; // the drawing area changes size
  $('snd').hidden = m === 'render';
  $('sBuild').hidden = m !== 'build';
  $('sWalk').hidden = m !== 'walk';
  if (m === 'render') {
    app.selected = null;
    cards();
    preview();
    rReady();
    $('tip').textContent = 'Drag to orbit';
  } else {
    if (back) {
      app.preview = null;
      rebuild();
      fit();
    }
    if (m === 'walk') {
      app.selected = null;
      makeProfile();
    }
    panel();
    changed();
    redraw();
    drawProfile();
  }
}
document.querySelector('.tabs').onclick = (e) => {
  const b = e.target.closest('button');
  if (b) setMode(b.dataset.mode);
};
$('go').onclick = () => {
  app.walking = !app.walking;
  $('go').textContent = app.walking ? 'Pause' : 'Walk';
  if (app.walking) {
    if (app.distance >= rlen() - 0.1) app.distance = 0;
    if (!playing) playSound();
  }
};
$('seek').oninput = () => {
  app.distance = ($('seek').value / 1000) * rlen();
  moved();
};
function moved() {
  apply();
  redraw();
  drawProfile();
  const o = nowId;
  nowBox();
  if (o !== nowId) panel();
}
let last = 0,
  lastA = 0;
function tick(t) {
  const dt = Math.min(0.1, (t - last) / 1000);
  last = t;
  if (app.spin) {
    app.scene.rot = (app.scene.rot + dt * 30) % 360;
    redraw();
    if (t - lastA > 40) {
      lastA = t;
      const r = app.scene.rot;
      app.scene.rot = Math.round(r);
      syncRot();
      app.scene.rot = r;
      aim();
    }
  }
  if (app.walking) {
    app.distance += dt * 1.4;
    if (app.distance >= rlen()) {
      app.distance = rlen();
      app.walking = false;
      $('go').textContent = 'Walk';
    }
    redraw();
    if (t - lastA > 50) {
      lastA = t;
      moved();
    }
  }
  if (app.dirty && V.ok) {
    app.dirty = false;
    draw();
  }
  requestAnimationFrame(tick);
}
export { setMode, tick };
