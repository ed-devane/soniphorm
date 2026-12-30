// Slider markup and number formats.
import { app } from './app.js';
import { $, clamp } from './spaces.js';

const slider = (id, label, a, b, st, v, fmt) =>
  `<div class="sl"><label for="${id}"><span>${label}</span><output id="${id}-t">${fmt(v)}</output></label><div class="r"><i id="${id}-f" style="width:${((clamp(v, a, b) - a) / (b - a)) * 100}%"></i><input type="range" id="${id}" min="${a}" max="${b}" step="${st}" value="${v}"></div></div>`;
const bind = (id, fmt, fn) => {
  const e = $(id);
  if (!e) return;
  e.oninput = () => {
    const v = +e.value;
    $(id + '-t').textContent = fmt(v);
    $(id + '-f').style.width = ((v - e.min) / (e.max - e.min)) * 100 + '%';
    fn(v);
  };
  e.onchange = () => {
    app.lastMark = '';
  };
};
const m1 = (v) => (+v).toFixed(v % 1 ? ((v * 10) % 1 ? 2 : 1) : 0) + ' m',
  deg = (v) => v + '°',
  mps = (v) => (+v).toFixed(1) + ' m/s',
  pc = (v) => Math.round(v) + '%',
  dB = (v) => (v <= -40 ? 'Off' : v === 0 ? 'True to life' : (v > 0 ? '+' : '') + v + ' dB');
export { slider, bind, m1, mps, deg, pc, dB };
