// Full screen: only the drawing, with an upright 9:16 frame for recording reels. The controls fade while nothing is touched.
import { app } from './app.js';
import { $ } from './spaces.js';
import { V, fit, fitBest } from './view.js';

const B = document.body,
  doc = document.documentElement;
let was = null,
  timer = 0,
  tall = true;
try {
  tall = localStorage.getItem('soniphorm-space-frame') !== 'wide';
} catch (e) {}
const main = () => (app.mode === 'walk' ? $('go') : app.mode === 'build' ? $('listen') : null);
function label() {
  if (!app.full) return;
  const b = main(),
    busy = b && b.textContent === 'Cancel';
  $('fPlay').hidden = !b;
  if (b) $('fPlay').textContent = b.textContent;
  $('fMsg').textContent = busy ? $('prep').textContent : '';
  $('fFrame').textContent = tall ? 'Wide' : 'Portrait 9:16';
}
function wake() {
  if (!app.full) return;
  B.classList.remove('idle');
  clearTimeout(timer);
  timer = setTimeout(() => {
    if ($('fPlay').textContent === 'Cancel') wake(); // keep the progress in sight
    else B.classList.add('idle');
  }, 2500);
}
const frame = () => {
  B.classList.toggle('tall', app.full && tall);
  requestAnimationFrame(() => app.full && fitBest());
};
function enter() {
  was = { yaw: V.yaw, pitch: V.pitch };
  app.full = true;
  B.classList.add('full');
  $('fv').hidden = false;
  frame();
  label();
  wake();
  if (doc.requestFullscreen) doc.requestFullscreen().catch(() => {}); // iPhones cannot, and simply get the page without panels
}
function leave() {
  if (!app.full) return;
  app.full = false;
  clearTimeout(timer);
  B.classList.remove('full', 'tall', 'idle');
  $('fv').hidden = true;
  Object.assign(V, was);
  V.refit = true;
  requestAnimationFrame(fit);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('full').onclick = enter;
$('fExit').onclick = leave;
$('fPlay').onclick = () => main() && main().click();
$('fFrame').onclick = () => {
  tall = !tall;
  try {
    localStorage.setItem('soniphorm-space-frame', tall ? 'tall' : 'wide');
  } catch (e) {}
  frame();
  label();
};
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) leave();
});
document.addEventListener('keydown', (e) => {
  if (app.full && e.key === 'Escape') leave();
  else wake();
});
['pointermove', 'pointerdown'].forEach((t) => document.addEventListener(t, wake));
const seen = new MutationObserver(label);
['go', 'listen', 'prep'].forEach((i) => seen.observe($(i), { childList: true, characterData: true, subtree: true }));
