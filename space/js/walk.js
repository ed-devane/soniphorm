// The Walk page: works out the whole walk, mixes it into one recording, then plays that in time with the picture.
// It gets ready by itself as soon as the page opens or something changes. Feedback belongs to Build and is never used here.
import { app } from './app.js';
import { $, clamp } from './spaces.js';
import { rlen, drawProfile } from './route.js';
import { G, ensure, kill, buffer, copy, seq, settled, errMsg } from './audio.js';
import { renderSound } from './render.js';

const CALC = 0.85; // share of the progress bar for the calculation; mixing is the rest
let mix = null, // { key, sound, buf }
  src = null,
  from = 0,
  t0 = 0,
  job = 0,
  wanted = false, // Walk was pressed before it was ready
  preparing = false,
  failed = '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const key = () => {
  const s = app.scene;
  return JSON.stringify([s.parts, s.route, s.lis, s.carry, s.source, s.amt, s.pair, s.ang, s.gap, s.mic, s.maz, s.face, s.level, s.direct, s.speed, s.dist, s.tail, s.up, s.micUp]);
};
const silent = () => $('sound').value === 'silence';
const fits = () => mix && mix.key === key() && mix.sound === buffer();
const say = (t) => {
  if ($('prep').textContent !== t) $('prep').textContent = t;
};
const button = () => {
  const t = app.walking ? 'Pause' : wanted ? 'Cancel' : 'Walk';
  if ($('go').textContent !== t) $('go').textContent = t;
};
function progress(p) {
  if (app.ready === p) return;
  app.ready = p;
  drawProfile();
}
function hush() {
  if (!src) return;
  const t = G.out.context.currentTime,
    { n, g } = src;
  src = null;
  n.onended = null;
  g.gain.setTargetAtTime(0, t, 0.01);
  n.stop(t + 0.08);
}
function play() {
  hush();
  const ac = G.out.context,
    n = ac.createBufferSource(),
    g = ac.createGain();
  if (app.distance >= rlen() - 0.1) app.distance = 0;
  n.buffer = mix.buf;
  g.gain.setValueAtTime(0, ac.currentTime);
  g.gain.linearRampToValueAtTime(1, ac.currentTime + 0.015);
  n.connect(g).connect(ac.destination);
  g.connect(G.an);
  from = app.distance;
  t0 = ac.currentTime;
  n.start(t0, from / app.scene.speed);
  src = { n, g };
  n.onended = () => {
    src = null;
  };
  wanted = false;
  app.walking = true;
  button();
}
// where the walker is: read from the sound itself, so the two cannot drift apart
const position = () => {
  if (!src) return app.distance;
  const ac = G.out.context;
  return from + Math.max(0, ac.currentTime - t0 - (ac.outputLatency || 0)) * app.scene.speed;
};
function stopWalk() {
  // leaving the page
  job++;
  if (preparing) kill('render');
  preparing = wanted = app.walking = false;
  hush();
  button();
}
async function prepare() {
  const id = ++job;
  preparing = true;
  try {
    for (;;) {
      let k = key();
      while (!settled() || k !== key()) {
        // places still being calculated, or a slider still moving
        k = key();
        await wait(150);
        if (id !== job) return;
        if (errMsg) throw new Error(errMsg);
      }
      const sound = buffer(),
        q = seq,
        r = await renderSound(
          copy(app.scene),
          sound,
          'walk',
          8,
          true,
          (p) => {
            if (id !== job) return;
            say(`Mixing the walk: ${Math.round(p * 100)}%`);
            progress(CALC + (1 - CALC) * p * 0.99);
          },
          () => id !== job || k !== key() || sound !== buffer(),
          Array.from({ length: q.n }, (_, i) => q.ir.get(i)),
        );
      if (id !== job) return;
      if (!r) continue; // something changed meanwhile
      const buf = new AudioBuffer({ length: r.ch[0].length, sampleRate: r.sr, numberOfChannels: 2 });
      r.ch.forEach((c, i) => buf.copyToChannel(c, i));
      mix = { key: k, sound, buf };
      if (fits()) break;
    }
    preparing = false;
  } catch (e) {
    if (id !== job) return;
    console.error(e);
    preparing = wanted = false;
    failed = key();
    say('The walk could not be prepared: ' + e.message);
    button();
  }
}
// called all the time on the Walk page
function check() {
  if (app.mode !== 'walk') return;
  if (!app.scene.parts.length) {
    wanted = false;
    button();
    progress(0);
    return say('There is nothing to walk through yet. Add a shape in Build');
  }
  if (silent()) {
    if (app.walking) hush();
    wanted = app.walking = false;
    button();
    return say('Choose a sound to walk with. This one is only for feedback in Build');
  }
  if (fits()) {
    progress(1);
    if (!app.walking) say('The walk is ready');
    if (wanted) play();
    return;
  }
  if (app.walking) {
    // changed while walking: get ready again, then carry on from the same place
    hush();
    app.walking = false;
    wanted = true;
    button();
  }
  if (!preparing && failed !== key()) prepare();
  if (!settled()) {
    const n = seq.kind === 'walk' ? seq.ir.size : 0;
    say(`Calculating the route: ${n} of ${seq.kind === 'walk' ? seq.n : '…'} places`);
    progress(seq.kind === 'walk' && seq.n ? (CALC * n) / seq.n : 0);
  }
}
const arrived = () => {
  app.walking = false; // the recording rings out by itself
  button();
};
$('go').onclick = () => {
  if (app.walking) {
    hush();
    app.walking = false;
  } else if (wanted) wanted = false;
  else {
    ensure();
    G.out.context.resume();
    failed = '';
    wanted = true;
  }
  button();
  check();
};
const seekTo = (d) => {
  app.distance = clamp(d, 0, rlen());
  if (app.walking) play();
  else hush();
};
export { position, stopWalk, check, arrived, seekTo };
