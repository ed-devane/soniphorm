// Pointer, touch and keyboard on the drawing: select, move, stretch, orbit, zoom.
import { app } from './app.js';
import { $, K, RAD, clamp, snap } from './spaces.js';
import { startAtSource, norm, pat, mark, part } from './state.js';
import { V, geo, cam, proj, floor, sight, spot, nudge, heights, rebuild, redraw, here, land, faceUnder, trail, srcZ, micZ, level, lift, handleAt, pull, micAt, micTip, setCarry, fit } from './view.js';
import { remove, copyPart, panel, syncRot, syncMic } from './panels.js';
import { hanging } from './hang.js';
import { footAt } from './height.js';
import { keepInside, standing } from './path.js';
import { changed, aim } from './audio.js';
import { slide, same, link, isOn, facePos } from './join.js';

const ptr = new Map();
let drag = null;
const xy = (e) => {
  const r = $('c0').getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
function pick(x, y) {
  const { o, v } = sight(x, y),
    n = K.gather(geo, ...o, -v[0], -v[1], -v[2]);
  let b = 1e9,
    id = null;
  for (let i = 0; i < n; i++)
    if (geo.ti[i] < b) {
      b = geo.ti[i];
      id = app.scene.parts[geo.P[geo.pi[i]].own].id;
    }
  geo.P.forEach((P) => {
    if (!P.wall) return;
    const ey = -(o[0] - P.x) * P.s + (o[1] - P.y) * P.c,
      d = v[0] * P.s - v[1] * P.c,
      t = -ey / d;
    if (!(t > 0 && t < b)) return;
    const X = (o[0] - P.x) * P.c + (o[1] - P.y) * P.s - t * (v[0] * P.c + v[1] * P.s),
      z = o[2] - t * v[2] - P.z0;
    if (Math.abs(X) < P.l && z > 0 && z < P.h) {
      b = t;
      id = P.p.id;
    }
  });
  return id;
}
// which stretch of the route is under the pointer? -1 when none
function onRoute(c, x, y, r) {
  const pts = trail(app.scene);
  let best = r,
    leg = -1;
  for (let i = 1; i < pts.length; i++) {
    const a = proj(c, ...pts[i - 1].q),
      b = proj(c, ...pts[i].q),
      ux = b[0] - a[0],
      uy = b[1] - a[1],
      t = clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1),
      d = Math.hypot(a[0] + t * ux - x, a[1] + t * uy - y);
    if (d < best) {
      best = d;
      leg = pts[i].leg;
    }
  }
  return leg;
}
let tapped = { i: -1, t: 0 };
$('c0').addEventListener('pointerdown', (e) => {
  const [x, y] = xy(e);
  ptr.set(e.pointerId, [x, y]);
  try {
    $('c0').setPointerCapture(e.pointerId);
  } catch (q) {}
  if (ptr.size === 2) {
    const [a, b] = [...ptr.values()];
    drag = { k: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: V.s, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    return;
  }
  const c = cam(),
    near = (p, r = 20) => {
      const q = proj(c, p[0], p[1], srcZ(p));
      return Math.hypot(q[0] - x, q[1] - y) < r;
    },
    H = here(),
    tip = [
      app.scene.src[0] + (Math.cos(app.scene.rot * RAD) * 34) / V.s,
      app.scene.src[1] + (Math.sin(app.scene.rot * RAD) * 34) / V.s,
    ];
  let k = 'orbit',
    i = -1;
  const mp = micAt(c),
    mt = micTip(c),
    ms = proj(c, H.p[0], H.p[1], srcZ(H.p)),
    md = Math.hypot(mt[0] - x, mt[1] - y);
  if (app.mode === 'render') k = 'orbit'; // the drawing is only for looking at here
  else if (md < 14 && md < Math.hypot(ms[0] - x, ms[1] - y) && md < Math.hypot(mp[0] - x, mp[1] - y)) k = 'maim';
  else if (Math.hypot(mp[0] - x, mp[1] - y) < 24) k = 'lis';
  else if (app.mode === 'walk' && (i = app.scene.route.findIndex((p) => near(p))) >= 0) k = 'route';
  else if (app.mode === 'walk' && (i = onRoute(c, x, y, e.pointerType === 'touch' ? 18 : 10)) >= 0) k = 'bend';
  else if (app.mode === 'build' && pat(app.scene) && near(tip, 16)) k = 'aim';
  else if (app.mode === 'build' && near(app.scene.src)) k = 'src';
  const hd = k === 'orbit' && handleAt(c, x, y, e.pointerType === 'touch' ? 22 : 13);
  if (hd) {
    k = 'pull';
    if (hd.k === 'door') app.door = hd.i;
  } else if (k === 'orbit' && app.mode === 'build' && app.selected && pick(x, y) === app.selected) k = 'part';
  // Ctrl (or Cmd): copy the part under the pointer
  const twin = (e.ctrlKey || e.metaKey) && app.mode === 'build' ? app.scene.parts.find((q) => q.id === pick(x, y)) : null;
  if (twin) {
    V.hold = [twin.x, twin.y];
    drag = { k: 'copy', twin, x, y, f: floor(x, y, twin.z || 0), moved: false };
    return;
  }
  const p = part();
  // what is being held, for when the view is from the side
  V.hold = hd ? hd.q : k === 'lis' || k === 'maim' ? (app.scene.carry ? H.p : app.scene.lis) : k === 'route' || k === 'bend' ? app.scene.route[i] : k === 'part' ? [p.x, p.y] : H.p;
  const f = floor(x, y, hd ? hd.q[2] : k === 'part' ? p.z || 0 : 0);
  drag = {
    k,
    i,
    h: hd || null,
    o: hd ? { ...p } : null,
    all: heights(),
    up: { src: app.scene.up, lis: app.scene.micUp },
    held: srcZ(H.p) - footAt(geo, H.p),
    z: k === 'lis' ? micZ(app.scene.lis) : k === 'route' || k === 'bend' ? srcZ(app.scene.route[i]) : srcZ(H.p),
    foot: (k === 'lis' ? app.scene.lis : k === 'route' || k === 'bend' ? app.scene.route[i] : H.p)[2],
    x,
    y,
    yaw: V.yaw,
    pitch: V.pitch,
    f,
    p: p && [p.x, p.y],
    moved: false,
    pan: e.shiftKey || e.button === 2,
    was: { src: [...app.scene.src], lis: [...app.scene.lis], route: app.scene.route.map((q) => [...q]) },
  };
});
$('c0').addEventListener('pointermove', (e) => {
  const [x, y] = xy(e);
  if (!drag && e.pointerType === 'mouse' && app.mode === 'build') {
    // a wall of the selected part, or with one picked a wall of any part it could go to
    const id = app.selected === null ? null : pick(x, y),
      f = id !== null && (id === app.selected || picked()) ? faceUnder(x, y, app.scene.parts.find((p) => p.id === id)) : null;
    if (!same(f, app.hover)) {
      app.hover = f;
      redraw();
    }
    return;
  }
  if (!ptr.has(e.pointerId) || !drag) return;
  ptr.set(e.pointerId, [x, y]);
  if (drag.k === 'pinch') {
    if (ptr.size < 2) return;
    const [a, b] = [...ptr.values()],
      m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      p = spot(...drag.m);
    V.s = clamp((drag.s * Math.hypot(a[0] - b[0], a[1] - b[1])) / drag.d, 0.8, 150);
    nudge(p, spot(...m));
    drag.m = m;
    return redraw();
  }
  if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
  if (!drag.moved) {
    drag.moved = true;
    app.hover = null;
    if (drag.k !== 'orbit') mark();
    if (drag.k === 'copy') {
      copyPart(drag.twin, true);
      Object.assign(drag, {
        k: 'part',
        p: [part().x, part().y],
        all: heights(),
        was: { src: [...app.scene.src], lis: [...app.scene.lis], route: app.scene.route.map((q) => [...q]) },
      });
    }
    if (drag.k === 'bend') {
      // pulling the line puts a new point there
      app.scene.route.splice(drag.i + 1, 0, [0, 0]);
      drag.k = 'route';
      drag.i++;
    }
  }
  if (drag.k === 'orbit') {
    if (drag.pan) {
      nudge(spot(drag.x, drag.y), spot(x, y));
      drag.x = x;
      drag.y = y;
    } else {
      V.yaw = drag.yaw - (x - drag.x) * 0.35;
      V.pitch = clamp(drag.pitch + (y - drag.y) * 0.3, -89, 89);
    }
    return redraw();
  }
  if (drag.k === 'pull' || drag.k === 'part') {
    // a wall may push the mic and source along; they go back if it does
    app.scene.src = [...drag.was.src];
    app.scene.lis = [...drag.was.lis];
    app.scene.route = drag.was.route.map((q) => [...q]);
    startAtSource(app.scene);
  }
  if (drag.k === 'pull') {
    drag.say = pull(drag, x, y, e.shiftKey);
    rebuild();
    changed();
    return redraw();
  }
  const high = { src: 'up', lis: 'micUp' }[drag.k];
  if (e.shiftKey && high && !(drag.k === 'src' && hanging(app.scene)) && !(drag.k === 'lis' && app.scene.carry)) {
    // Shift: up and down on the spot
    app.scene[high] = clamp(snap(drag.up[drag.k] + lift(drag, y)), 0.25, 60);
    changed();
    panel();
    return redraw();
  }
  if (e.shiftKey && drag.k === 'part') {
    level(drag, lift(drag, y));
    rebuild();
    changed();
    panel();
    return redraw();
  }
  const held = drag.k === 'lis' ? app.scene.micUp : drag.k === 'src' ? drag.held : app.scene.up,
    f = drag.k === 'part' ? floor(x, y, part().z || 0) : land(x, y, held, drag.z, drag.foot);
  if (drag.k !== 'part') {
    // stay on this floor
    drag.foot = f[2];
    drag.z = K.ear(geo, f[0], f[1], held, f[2]);
  }
  const g = [snap(f[0]), snap(f[1]), f[2]];
  if (drag.k === 'part') {
    const p = part();
    if (p.join) {
      // it stays on the wall it is joined to
      drag.at = drag.at || facePos(p);
      slide(app.scene.parts, p, drag.at[0] + f[0] - drag.f[0], drag.at[1] + f[1] - drag.f[1]);
    } else {
      p.x = snap(drag.p[0] + f[0] - drag.f[0]);
      p.y = snap(drag.p[1] + f[1] - drag.f[1]);
    }
    rebuild();
  } else if (drag.k === 'aim') {
    app.scene.rot = Math.round((Math.atan2(f[1] - app.scene.src[1], f[0] - app.scene.src[0]) / RAD + 360) % 360);
    syncRot();
    aim();
    return redraw();
  } else if (drag.k === 'maim') {
    const m = micAt(cam()),
      z = app.scene.carry ? srcZ(here().p) : micZ(app.scene.lis),
      b = floor(...m, z),
      f = floor(x, y, z);
    app.scene.auto = false;
    app.scene.maz = norm((Math.atan2(f[1] - b[1], f[0] - b[0]) - (app.scene.carry ? here().a : 0)) / RAD);
    syncMic();
  } else if (drag.k === 'route') {
    app.scene.route[drag.i] = drag.i ? keepInside(app.scene, drag.i, g) : standing(app.scene, g);
    if (!drag.i) app.scene.src = [...app.scene.route[0]];
  }
  else {
    app.scene[drag.k] = standing(app.scene, g);
    if (drag.k === 'src') startAtSource(app.scene);
    if (drag.k === 'lis' && app.scene.carry) {
      setCarry(false);
      panel();
    }
  }
  changed();
  redraw();
});
// has a wall of the selected part been picked?
const picked = () => !!app.face && app.face.id === app.selected;
// a wall is picked and another part was tapped: the picked wall goes to the wall that was tapped
function joinPicked(x, y, id) {
  const { parts } = app.scene,
    p = part(),
    q = parts.find((r) => r.id === id),
    f = faceUnder(x, y, q);
  let say = '';
  drag = null;
  if (q.type === 'wall') say = 'A single wall has no inside to join to';
  else if (!f) say = 'Tap one of the walls of that part to join it there';
  else if (isOn(parts, q, p)) say = 'That part is already joined to the one you picked, so it moves along with it';
  else {
    mark();
    if (link(app.scene, p, app.face, q, f)) {
      app.face = app.hover = null;
      rebuild();
      changed();
      say = 'Joined. Drag the part to slide it along that wall';
    } else say = 'That wall is too short to join to';
  }
  panel();
  $('tip').textContent = say;
  redraw();
}
const up = (e) => {
  ptr.delete(e.pointerId);
  if (drag && drag.k === 'route' && drag.moved) panel();
  if (drag && drag.k === 'pull') {
    const { k, turn, e } = drag.h,
      face = k === 'end' ? (e > 0 ? 'far' : 'near') : k;
    if (!drag.moved && ['far', 'near', 'left', 'right', 'dia'].includes(face)) {
      // tapped: the next part goes here. Tap again to let go
      const f = turn === undefined ? { id: app.selected, k: face } : { id: app.selected, k: face, turn };
      app.face = same(f, app.face) ? null : f;
    }
    drag.h = null;
    panel();
    redraw();
  }
  if (drag && drag.k === 'lis' && drag.moved && !app.scene.carry) {
    const p = here().p;
    // right under a hanging speaker is a fine place for the mic
    if (!hanging(app.scene) && Math.hypot(app.scene.lis[0] - p[0], app.scene.lis[1] - p[1], (app.scene.lis[2] || 0) - (p[2] || 0)) < 0.6) {
      setCarry(true);
      changed();
      redraw();
    }
    panel();
  }
  if (app.mode !== 'render' && drag && !drag.moved && drag.k !== 'pinch' && e.type === 'pointerup') {
    const [x, y] = xy(e);
    if (app.mode === 'walk' && app.adding) {
      mark();
      const R = app.scene.route,
        l = R[R.length - 1],
        f = land(x, y, app.scene.up, srcZ(l), l[2]);
      app.scene.route.push(keepInside(app.scene, 1, [snap(f[0]), snap(f[1]), f[2]]));
      panel();
      changed();
    } else if (drag.k === 'route') {
      // two quick taps on a point take it away; the start belongs to the source
      const twice = tapped.i === drag.i && e.timeStamp - tapped.t < 450;
      tapped = { i: drag.i, t: e.timeStamp };
      if (twice && drag.i > 0 && app.scene.route.length > 2) {
        mark();
        app.scene.route.splice(drag.i, 1);
        tapped.i = -1;
        panel();
        changed();
      }
    } else if (drag.k === 'copy') {
      mark();
      copyPart(drag.twin);
    } else if (drag.k === 'orbit' || drag.k === 'part') {
      // the first tap selects a part, the next one a face of it
      const id = pick(x, y);
      if (app.mode === 'build' && picked() && id !== null && id !== app.selected) return joinPicked(x, y, id);
      const f = app.mode === 'build' && id !== null && id === app.selected ? faceUnder(x, y) : null;
      app.face = same(f, app.face) ? null : f;
      app.selected = id;
      panel();
    }
    redraw();
  }
  if (!ptr.size) drag = V.hold = null;
  else if (drag && drag.k === 'pinch') drag = { k: 'none', moved: true };
};
$('c0').addEventListener('pointerup', up);
$('c0').addEventListener('pointercancel', up);
$('c0').addEventListener('contextmenu', (e) => e.preventDefault());
$('c0').addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const [x, y] = xy(e),
      a = spot(x, y);
    V.s = clamp(V.s * Math.exp(-e.deltaY * 0.0012), 0.8, 150);
    nudge(a, spot(x, y));
    redraw();
  },
  { passive: false },
);
$('c0').addEventListener('keydown', (e) => {
  const p = part(),
    k = e.key;
  if (k.startsWith('Arrow')) {
    e.preventDefault();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k];
    if (p && app.mode === 'build') {
      mark('key');
      p.x += d[0] * 0.25;
      p.y += d[1] * 0.25;
      rebuild();
      changed();
    } else {
      V.yaw += d[0] * 5;
      V.pitch = clamp(V.pitch + d[1] * 5, -89, 89);
    }
    redraw();
  } else if (p && (k === 'Delete' || k === 'Backspace')) remove();
});
$('fit').onclick = fit;
$('plan').onclick = () => {
  if (V.pitch > 85) {
    V.pitch = 46;
    V.yaw = -62;
  } else {
    V.pitch = 89;
    V.yaw = -90;
  }
  fit();
};
export { drag };
