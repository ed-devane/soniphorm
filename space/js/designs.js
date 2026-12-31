// Undo, redo and the designs someone has saved. All of it stays in this browser.
import { app } from './app.js';
import { $ } from './spaces.js';
import { hist, ahead, keepHist, fresh, mark, part } from './state.js';
import { rebuild, redraw, fit } from './view.js';
import { panel } from './panels.js';
import { changed, levels } from './audio.js';
import { setMode } from './modes.js';

const KEY = 'soniphorm-space-designs';
const esc = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// put another design on the screen
function show(s, refit) {
  app.scene = { ...fresh('box'), ...s };
  app.uid = Math.max(app.uid, ...app.scene.parts.map((p) => p.id + 1));
  app.lastMark = '';
  if (!part()) app.selected = null;
  rebuild();
  if (refit) fit();
  panel();
  levels();
  changed();
  redraw();
}
const buttons = () => {
  $('undo').disabled = !hist.length;
  $('redo').disabled = !ahead.length;
};
function step(from, to) {
  if (!from.length || app.mode === 'render') return;
  const now = JSON.stringify(app.scene),
    s = JSON.parse(from.pop());
  to.push(now);
  show(s, s.name !== app.scene.name || !app.scene.parts.length);
  keepHist();
  buttons();
}
$('undo').onclick = () => step(hist, ahead);
$('redo').onclick = () => step(ahead, hist);
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.target.matches?.('input:not([type=range]):not([type=checkbox]), select')) return;
  const k = e.key.toLowerCase();
  if (k !== 'z' && k !== 'y') return;
  e.preventDefault();
  k === 'y' || e.shiftKey ? step(ahead, hist) : step(hist, ahead);
});

let list = [],
  naming = false,
  sure = 0, // the design whose Delete was pressed once
  note = '';
const load = () => {
  try {
    list = JSON.parse(localStorage.getItem(KEY)) || [];
  } catch (e) {
    list = [];
  }
};
const store = (L) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(L));
    list = L;
    return true;
  } catch (e) {
    note = 'This browser has no room left to save it.';
    return false;
  }
};
// a name that is not taken, so saving never replaces an older design
const free = (n) => {
  let t = n;
  for (let i = 2; list.some((d) => d.name === t); i++) t = `${n} ${i}`;
  return t;
};
const when = (t) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function draw() {
  $('mine').innerHTML = `<h2>MY DESIGNS</h2>${
    naming
      ? `<form id="nameIt"><input id="dName" maxlength="40" aria-label="Name of the design" value="${esc(free('My space'))}"><div class="two"><button class="dark">Save</button><button type="button" data-do="cancel">Cancel</button></div></form>`
      : '<button data-do="name">Save this design</button>'
  }${note ? `<p class="hint" role="status">${esc(note)}</p>` : ''}${list
    .map(
      (d) =>
        `<div class="saved"><button data-open-design="${d.id}"><span>${esc(d.name)}</span><small>${when(d.t)}</small></button><button data-gone="${d.id}" aria-label="Delete ${esc(d.name)}">${sure === d.id ? 'Delete?' : '×'}</button></div>`,
    )
    .join('')}`;
}
$('mine').addEventListener('click', (e) => {
  e.stopPropagation(); // the list around it adds parts
  const b = e.target.closest('button');
  if (!b || b.form && !b.dataset.do) return;
  const gone = +b.dataset.gone,
    d = list.find((q) => q.id === +b.dataset.openDesign);
  note = '';
  load(); // another tab may have saved one
  if (gone && sure === gone) store(list.filter((q) => q.id !== gone));
  sure = gone && sure !== gone ? gone : 0;
  naming = b.dataset.do === 'name';
  if (d) {
    mark();
    app.distance = 0;
    app.selected = null;
    if (app.mode !== 'build') setMode('build');
    show(JSON.parse(JSON.stringify(d.scene)), true);
    note = `Opened ${d.name}. Changes are not added to it until you save again.`;
  }
  draw();
  if (naming) $('dName').select();
});
$('mine').addEventListener('submit', (e) => {
  e.preventDefault();
  load();
  const name = free($('dName').value.trim() || 'My space');
  naming = false;
  if (store([{ id: Date.now(), name, t: Date.now(), scene: JSON.parse(JSON.stringify(app.scene)) }, ...list])) note = `Saved as ${name}.`;
  draw();
});
load();
draw();
buttons();
