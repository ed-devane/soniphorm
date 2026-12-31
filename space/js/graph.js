// The graph of what comes back over time.
import { app } from './app.js';
import { $, K, Z, clamp } from './spaces.js';
import { geo } from './view.js';
import { drawProfile } from './route.js';
import { atRest } from './hang.js';
import { errMsg, lastSt, directTo } from './audio.js';

function drawResp() {
  const c = $('resp'),
    w = c.clientWidth,
    h = 120,
    d = Math.min(2, devicePixelRatio || 1);
  if (!w) return;
  c.width = w * d;
  c.height = h * d;
  const g = c.getContext('2d');
  g.scale(d, d);
  const s = lastSt;
  if (!s || !(s.wet > 0)) {
    $('read').innerHTML =
      `<span class="hint">${errMsg ? 'The sound could not be calculated here: ' + errMsg.replace(/[<&]/g, '') : app.scene.parts.length && !s ? 'Calculating the sound…' : !app.scene.carry && app.scene.parts.some((p) => p.type !== 'wall') && K.inside(geo, app.scene.lis[0], app.scene.lis[1], Z) < 0 ? 'Nothing reaches the mic. Drag it inside the space.' : 'Nothing comes back. Add a surface for the sound to hit.'}</span>`;
    return;
  }
  const T = clamp(Math.max(0.25, s.rt * 0.75, ...s.strong.slice(0, 6).map((p) => p.t * 1.15)), 0.25, 5),
    px = 2,
    n = Math.floor(w / px),
    base = h - 18;
  let top = 1e-20;
  const A = [new Float32Array(n), new Float32Array(n)];
  [s.lo, s.hi].forEach((q, k) => {
    for (let i = 0; i < q.length; i++) {
      const x = Math.floor(((i * s.bin) / T) * n);
      if (x < n) A[k][x] += q[i];
    }
  });
  for (const v of A[0]) top = Math.max(top, v);
  [
    ['#111', 0],
    ['#a0a4ac', 1],
  ].forEach(([col, k]) => {
    g.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const v = A[k][i];
      if (v <= 0) continue;
      const y = clamp(1 + (10 * Math.log10(v / top)) / 55, 0, 1) * (base - 16);
      g.fillRect(i * px, base - y, px - (k ? 0.8 : 0), y);
    }
  });
  g.fillStyle = '#111';
  g.fillRect(0, base, w, 1);
  g.font = "12px 'Segoe UI','Open Sans',sans-serif";
  g.fillStyle = '#555';
  const st = [0.02, 0.05, 0.1, 0.2, 0.5, 1].find((x) => T / x <= (w < 500 ? 5 : 9)) || 1;
  for (let t = 0; t < T; t += st) {
    const s2 = t < 1 && st < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(1) + ' s';
    g.fillText(s2, Math.min((t / T) * w, w - 36), h - 4);
  }
  const first = Math.min(...s.strong.filter((p) => p.g > s.strong[0].g * 0.1).map((p) => p.t)),
    big = s.strong[0];
  g.fillStyle = '#4f46e5';
  if (big) {
    const x = (big.t / T) * w;
    g.fillRect(x - 1, 14, 2, base - 14);
    g.fillText(Math.round(big.t * 1000) + ' ms', clamp(x + 5, 0, w - 50), 14);
  }
  const dm = app.mode === 'build' && !app.scene.carry ? directTo(atRest(app.scene, geo), app.scene.src, 0, geo) : null;
  $('read').innerHTML =
    `${dm ? `<span>Direct sound <b>${dm.on ? Math.round((dm.m / 343) * 1000) + ' ms' : s.bent ? 'round the corner, ' + Math.round(s.bent.t * 1000) + ' ms' : 'blocked'}</b></span>` : ''}<span>First return <b>${Math.round(first * 1000)} ms</b></span><span>Strongest return <b style="color:#4f46e5">${Math.round(big.t * 1000)} ms</b></span><span>Dies away in <b>${s.rt ? s.rt.toFixed(1) + ' s' : 'one echo'}</b></span><span class="hint">Black is low pitch, grey is high</span>`;
}
new ResizeObserver(() => {
  drawResp();
  drawProfile();
}).observe($('strip'));
export { drawResp };
