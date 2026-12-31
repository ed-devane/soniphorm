// Build, Walk and Render, and the animation clock.
import { app } from './app.js';
import { $ } from './spaces.js';
import { V, rebuild, fit, redraw, draw } from './view.js';
import { panel, syncRot, syncMic } from './panels.js';
import { rlen, nowId, nowBox, makeProfile, drawProfile } from './route.js';
import { kill, changed, apply, aim, stopSound, mute, hangNow } from './audio.js';
import { cards, preview, rReady } from './render.js';
import { position, stopWalk, check, arrived, seekTo } from './walk.js';

app.walking = false;
app.hangZ = null; // height of a hanging source while it moves
function setMode(m) {
  if (m === app.mode) return;
  const back = app.mode === 'render';
  app.mode = m;
  app.spin = false;
  stopWalk();
  app.adding = false;
  if (m === 'render') {
    stopSound();
    kill('live');
  }
  document.querySelectorAll('.tabs [data-mode]').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === m));
  $('work').dataset.mode = m;
  ['pal', 'strip', 'set', 'undo', 'clear'].forEach((i) => ($(i).hidden = m === 'render'));
  $('render').hidden = m !== 'render';
  if (back || m === 'render') V.refit = true; // the drawing area changes size
  $('snd').hidden = m === 'render';
  $('listen').hidden = m === 'walk'; // here you hear the walk, not a loop from one spot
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
      stopSound();
      mute();
      app.distance = 0;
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
$('seek').oninput = () => {
  seekTo(($('seek').value / 1000) * rlen());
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
// The space bar plays and stops, whatever was clicked last. Someone moving about with Tab keeps it for pressing buttons
let tabbing = false;
addEventListener('pointerdown', () => (tabbing = false), true);
const playKey = (e) => {
  if (e.key === 'Tab') tabbing = true;
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target;
  if (t.matches?.('input:not([type=range]):not([type=checkbox]), textarea, audio')) return false;
  if (tabbing && t.matches?.('button, select, input[type=checkbox], a')) return false;
  e.preventDefault(); // no scrolling, and no second press of the button clicked last
  return !e.repeat;
};
addEventListener('keyup', playKey, true);
addEventListener(
  'keydown',
  (e) => {
    if (!playKey(e)) return;
    if (app.mode === 'build') $('listen').click();
    else if (app.mode === 'walk') $('go').click();
    else if (!$('rOut').hidden) {
      // Render: the finished sound, or whichever of the two is playing
      const on = [$('aA'), $('aB')].find((a) => !a.paused);
      on ? on.pause() : $('aB').play();
    }
  },
  true,
);
let last = 0,
  lastA = 0,
  lastC = 0;
function tick(t) {
  const dt = Math.min(2, (t - last) / 1000); // real time, so a slow computer still walks at the right speed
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
  const z = app.mode === 'build' ? hangNow() : null;
  if (z !== app.hangZ) {
    app.hangZ = z;
    redraw();
  }
  if (app.walking) {
    app.distance = position();
    if (app.distance >= rlen()) {
      app.distance = rlen();
      arrived();
    }
    redraw();
    if (t - lastA > 50) {
      lastA = t;
      moved();
    }
  }
  if (app.mode === 'walk' && t - lastC > 60) {
    lastC = t;
    check();
  }
  if (app.dirty && V.ok) {
    app.dirty = false;
    draw();
    syncMic();
  }
  requestAnimationFrame(tick);
}
export { setMode, tick };
