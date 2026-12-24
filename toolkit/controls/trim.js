// A fader with two breakpoints, for choosing part of a loop. Drag an end to move it, or drag
// between them to slide the whole selection along.

export function createTrim(el, changed, done) {
  let from = 0;
  let to = 1;
  let least = 0.02; // the shortest selection, as a part of the whole
  let drag = null;
  el.innerHTML = '<span class="trim-part" tabindex="0" role="slider" aria-label="Loop selection"></span><span class="trim-end" tabindex="0" role="slider" aria-label="Loop start"></span><span class="trim-end" tabindex="0" role="slider" aria-label="Loop end"></span>';
  const [part, start, end] = el.children;

  function draw() {
    part.style.left = start.style.left = from * 100 + '%';
    part.style.width = (to - from) * 100 + '%';
    end.style.left = to * 100 + '%';
    for (const [handle, v] of [[part, from], [start, from], [end, to]]) handle.setAttribute('aria-valuenow', Math.round(v * 100));
  }

  // Moves one end, or with 'part' both, to where the pointer or key asks.
  function move(what, at) {
    if (what === 'from') from = Math.min(to - least, Math.max(0, at));
    else if (what === 'to') to = Math.max(from + least, Math.min(1, at));
    else {
      const size = to - from;
      from = Math.min(1 - size, Math.max(0, at));
      to = from + size;
    }
    draw();
    changed(from, to, what);
  }

  const where = (e) => {
    const box = el.getBoundingClientRect();
    return (e.clientX - box.left) / box.width;
  };
  el.addEventListener('pointerdown', (e) => {
    const x = where(e);
    const width = el.getBoundingClientRect().width;
    // A short selection keeps a middle to take hold of.
    const inside = Math.min(8 / width, (to - from) / 4);
    let what = x > from + inside && x < to - inside ? 'part' : Math.abs(x - from) < Math.abs(x - to) ? 'from' : 'to';
    drag = { what, offset: what === 'part' ? x - from : x - (what === 'from' ? from : to) };
    // Pressed well away from an end: that end comes to the pointer.
    if (what !== 'part' && Math.abs(drag.offset) > 12 / width) { drag.offset = 0; move(what, x); }
    el.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => { if (drag) move(drag.what, where(e) - drag.offset); });
  for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, () => { if (drag) done(); drag = null; });
  el.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key];
    if (!by) return;
    e.preventDefault();
    const what = e.target === start ? 'from' : e.target === end ? 'to' : 'part';
    move(what, (what === 'to' ? to : from) + by);
    done();
  });

  draw();
  return {
    set(a, b, shortest) { from = a; to = b; least = shortest; draw(); },
  };
}
