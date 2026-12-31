// The kinds of part, the starting spaces and the material swatches.
import { app } from './app.js';

const $ = (i) => document.getElementById(i),
  K = Core,
  RAD = Math.PI / 180,
  Z = 1.4;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  snap = (v) => Math.round(v * 4) / 4;
const NAMES = {
  room: 'Room',
  round: 'Round room',
  dome: 'Dome',
  tunnel: 'Tunnel',
  corridor: 'Corridor',
  wedge: 'Wedge',
  wall: 'Single wall',
};
const BASE = {
  room: { l: 8, w: 6, h: 3.2 },
  round: { l: 9, w: 9, h: 3, cap: 0 },
  dome: { l: 16, w: 16, h: 8 },
  tunnel: { l: 24, w: 5, h: 4.4 },
  corridor: { l: 12, w: 2.2, h: 2.6 },
  wedge: { l: 16, w: 12, w2: 1.5, h: 5 },
  wall: { l: 12, w: 0.1, h: 8 },
};
const BIG = { l: 200, w: 100, h: 60 }; // the largest a part can be, in metres
app.uid = 1;
const mk = (type, o = {}) => ({
  id: app.uid++,
  type,
  x: 0,
  y: 0,
  rot: 0,
  z: 0, // height of the floor in the middle
  rise: 0, // how much higher the far end is
  r: 0,
  cap: 0,
  w2: 1.5,
  mat: 'concrete',
  rough: 0.15,
  open: {},
  ...BASE[type],
  ...o,
});
// source, mic and route for a space that is one single part
const inside = (p) => {
  const y = p.type === 'wall' ? -4 : 0; // stand in front of a wall, not in it
  return {
    src: [snap(-p.l / 4), y],
    lis: [snap(p.l / 5), y + snap(p.w / 6)],
    carry: false,
    rot: 0,
    route: [
      [snap(-p.l / 4), y],
      [snap(p.l * 0.38), y],
    ],
  };
};
const solo = (type) => () => {
  const p = mk(type);
  return { parts: [p], ...inside(p) };
};
// simple shapes to build from come first, then finished examples (eg)
const PRE = {
  box: { n: 'Room', f: solo('room') },
  drum: { n: 'Round room', f: solo('round') },
  ball: { n: 'Dome', f: solo('dome') },
  tube: { n: 'Tunnel', f: solo('tunnel') },
  tunnel: {
    n: 'Tunnel to dome',
    eg: true,
    f: () => ({
      tail: 0, // the late echoes are the point here
      parts: [
        mk('tunnel', { l: 40, w: 6, h: 5, x: -20, mat: 'stone', rough: 0.45, open: { near: true } }),
        mk('corridor', { l: 14, w: 2.4, h: 2.6, x: -3, y: 9, rot: 90 }),
        mk('dome', { l: 20, w: 20, h: 10, x: -3, y: 25, mat: 'brick', rough: 0.2 }),
      ],
      src: [-30, 0],
      lis: [-34, 0],
      rot: 0,
      source: 'cardioid',
      route: [
        [-37, 0],
        [-3, 0],
        [-3, 26],
      ],
    }),
  },
  hub: {
    n: 'Radial hub',
    eg: true,
    f: () => ({
      parts: [
        mk('round', { l: 10, w: 10, h: 2.8, cap: 2.6 }),
        ...[4, 7, 10, 13, 16, 19, 22, 25].map((L, i) =>
          mk('corridor', {
            l: L + 1,
            w: 2.4,
            h: 2.6,
            x: (4.5 + L / 2) * Math.cos(i * 45 * RAD),
            y: (4.5 + L / 2) * Math.sin(i * 45 * RAD),
            rot: i * 45,
            rough: 0.12,
          }),
        ),
      ],
      src: [0, 0],
      lis: [2.5, 1.5],
      carry: false,
      rot: 315,
      route: [
        [0, 0],
        [18, -18],
      ],
    }),
  },
  warren: {
    n: 'Tunnel network',
    eg: true, // two huts joined underground, on three levels
    f: () => {
      const dug = { w: 1.4, h: 1.8, mat: 'earth', rough: 0.4 };
      return {
        parts: [
          mk('room', { l: 6, w: 5, h: 2.6, mat: 'timber' }),
          mk('round', { l: 1.6, w: 1.6, h: 3.4, x: 2, z: -3, mat: 'earth', rough: 0.4 }),
          mk('corridor', { ...dug, l: 12.2, x: -3.9, z: -3 }),
          mk('round', { l: 5, w: 5, h: 2.4, x: -12, z: -3, mat: 'earth', rough: 0.4 }),
          mk('corridor', { ...dug, l: 14, x: -12, y: -8.5, rot: 270, z: -5, rise: -4 }),
          mk('room', { l: 6, w: 5, h: 2.4, x: -12, y: -17.5, z: -7, mat: 'earth', rough: 0.4 }),
          mk('corridor', { ...dug, l: 30.8, x: -1, y: -4.5, rot: 54.25, z: -7 }),
          mk('round', { l: 1.6, w: 1.6, h: 7.4, x: 8, y: 8, z: -7, mat: 'earth', rough: 0.4 }),
          mk('room', { l: 5, w: 4, h: 2.6, x: 9, y: 9, mat: 'timber' }),
        ],
        src: [-1.5, 1, 0],
        lis: [-12, 1.2, -3],
        carry: false,
        rot: 0,
        speed: 2,
        route: [
          [-1.5, 1, 0],
          [10, 10, 0],
        ],
      };
    },
  },
  wedge: {
    n: 'Wedge',
    eg: true,
    f: () => ({
      tail: 0, // the late echoes are the point here
      parts: [mk('wedge', { l: 26, w: 18, w2: 1.2, h: 6 })],
      src: [-9, 0],
      lis: [6, 0],
      carry: false,
      rot: 0,
      route: [
        [-12, 0],
        [11, 0],
      ],
    }),
  },
  walls: {
    n: 'Two walls',
    eg: true,
    f: () => ({
      tail: 0, // the late echoes are the point here
      parts: [mk('wall', { l: 26, h: 12, y: 17 }), mk('wall', { l: 26, h: 12, y: -17 })],
      src: [0, 0],
      lis: [3, 0],
      carry: false,
      rot: 90,
      level: 20,
      route: [
        [0, 0],
        [0, 14],
        [0, -14],
      ],
    }),
  },
  dry: {
    n: 'No echoes',
    eg: true, // for judging distance and direction on their own
    f: () => ({
      parts: [mk('tunnel', { l: 200, w: 6, h: 5, mat: 'dead', rough: 0.01 })],
      src: [-99, 1],
      lis: [0, -0.5],
      speed: 5,
      carry: false,
      rot: 0,
      route: [
        [-99, 1],
        [99, 1],
      ],
    }),
  },
};
const ICON = {
  warren: '<path d="M12 22V10H34V22zM76 22V10H98V22zM22 22V36H48V44H22M28 22V36M48 30H62V44H48zM52 44L44 60M58 44L52 60M30 60H56V72H30zM56 63H90V22M56 69H96V22"/>',
  dry: '<path d="M8 50L70 22L102 34L40 62z" stroke-dasharray="4 4"/><path d="M24 56L86 28"/><circle cx="55" cy="42" r="5" fill="#111"/>',
  box: '<path d="M14 32L58 18L96 30L52 46zM14 32V50L52 64V46M52 64L96 48V30"/>',
  drum: '<ellipse cx="55" cy="26" rx="34" ry="10"/><path d="M21 26V52a34 10 0 0 0 68 0V26"/>',
  ball: '<path d="M17 52a38 38 0 0 1 76 0"/><ellipse cx="55" cy="52" rx="38" ry="11"/><path d="M55 14V41M55 14C38 18 32 34 32 43M55 14C72 18 78 34 78 43"/>',
  tube: '<path d="M14 62V46a12 12 0 0 1 24 0v16zM26 34L74 12M38 62L92 40V25a12 12 0 0 0 -18 -13"/>',
  tunnel:
    '<path d="M10 60V48a9 9 0 0 1 18 0v12zM19 39l38-14M28 60l30-12"/><path d="M52 48a24 24 0 0 1 48 0zM52 48a24 7 0 0 0 48 0"/>',
  hub:
    '<circle cx="52" cy="39" r="11"/>' +
    [8, 10, 12, 14, 18, 18, 20, 34]
      .map((L, i) => {
        const a = (i * Math.PI) / 4,
          c = Math.cos(a),
          s = Math.sin(a),
          p = (x, y) => (52 + x * c - y * s).toFixed(1) + ' ' + (39 + x * s + y * c).toFixed(1);
        L = Math.abs(s) > 0.9 ? Math.min(L, 20) : L;
        return `<path d="M${p(10.6, -3)}L${p(11 + L, -3)}L${p(11 + L, 3)}L${p(10.6, 3)}"/>`;
      })
      .join(''),
  wedge: '<path d="M14 34L86 10L98 40zM14 34V54L98 64V40"/>',
  walls: '<path d="M20 24L42 12V54L20 66zM68 24L90 12V54L68 66z"/>',
  mine: '<path d="M22 50L52 62L90 44L60 32zM22 50V28L52 40V62M52 40L90 22V44M22 28L60 10L90 22M60 10V32"/>',
};
const card = (id, n, on) =>
  `<button class="card" data-pre="${id}" aria-pressed="${!!on}"><svg viewBox="0 0 110 78" aria-hidden="true">${ICON[id]}</svg>${n}</button>`;
const PAT = {
  concrete: 'radial-gradient(#111 .9px,transparent 1.1px) 0 0/7px 7px',
  brick:
    'repeating-linear-gradient(0deg,#111 0 1px,transparent 1px 7px),repeating-linear-gradient(90deg,#111 0 1px,transparent 1px 16px)',
  timber: 'repeating-linear-gradient(90deg,#111 0 1px,transparent 1px 9px)',
  stone: 'repeating-linear-gradient(45deg,#111 0 1px,transparent 1px 7px)',
  earth: 'radial-gradient(#111 1.4px,transparent 1.6px) 0 0/9px 6px',
  carpet:
    'repeating-linear-gradient(45deg,#111 0 1px,transparent 1px 5px),repeating-linear-gradient(-45deg,#111 0 1px,transparent 1px 5px)',
  curtain: 'repeating-linear-gradient(90deg,#111 0 2px,transparent 2px 5px)',
  metal: 'linear-gradient(#fff,#fff)',
  padded: 'conic-gradient(from 135deg at 50% 50%,#111 90deg,transparent 0) 0 0/10px 12px',
  dead: 'linear-gradient(#111,#111)',
};
export { $, BIG, K, RAD, Z, clamp, snap, NAMES, mk, inside, PRE, card, PAT };
