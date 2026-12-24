// The "Picture from" part of the camera card: camera, video file, link or another tab.

import { canCaptureElement, canCaptureTab, fileFeed, linkFeed, parseLink, tabFeed } from '../sources/video.js?v=60';

const KEY = 'toolkit-video';

export function setupPicture(camera, $) {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } })();
  const loop = { from: saved.from ?? 0, to: saved.to ?? 1 };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...loop, link: $('cam-link').value })); } catch { /* storage off */ } };
  const stage = $('cam-stage');
  const status = (text) => { $('camera-status').textContent = text; };
  const running = () => $('camera-start').textContent === 'Stop';
  // Stopping folds the card away, which would hide the controls being used, so open it again.
  const stop = (why) => {
    if (running()) $('camera-start').click();
    const fold = document.querySelector('[aria-controls="camera-body"]');
    if (fold.getAttribute('aria-expanded') !== 'true') fold.click();
    status(why);
  };
  let file = null;

  if (!canCaptureElement()) $('cam-from').querySelector('[value="link"]').remove();
  if (!canCaptureTab()) $('cam-from').querySelector('[value="tab"]').remove();

  function make() {
    const onEnd = () => stop('Sharing stopped.');
    switch ($('cam-from').value) {
      case 'file': {
        if (!file) return { kind: 'file', open: async () => { throw new Error('Choose a video file first.'); }, close() {} };
        return fileFeed(file, loop);
      }
      case 'link': {
        const link = parseLink($('cam-link').value);
        if (!link) return { kind: 'link', open: async () => { throw new Error('Paste a YouTube or Instagram link first.'); }, close() {} };
        link.tall = /shorts/.test($('cam-link').value);
        return linkFeed(link, $('cam-embed'), loop, { onEnd, onStatus: status });
      }
      case 'tab': return tabFeed({ onEnd });
      default: return null;
    }
  }

  function show() {
    const from = $('cam-from').value;
    const link = from === 'link' ? parseLink($('cam-link').value) : null;
    const hide = (id, yes) => { $(id).hidden = yes; };
    hide('cam-device-row', from !== 'camera');
    hide('cam-mirror-row', from === 'link');
    hide('cam-file-row', from !== 'file');
    hide('cam-link-row', from !== 'link');
    hide('cam-loop', !(from === 'file' || link?.site === 'youtube'));
    hide('cam-touch-row', from !== 'link');
    hide('cam-sound-hint', link?.site !== 'instagram');
    hide('cam-reload-row', link?.site !== 'instagram');
    $('cam-touch').checked = link?.site === 'instagram'; // its player needs a tap to start
    stage.classList.toggle('touch', $('cam-touch').checked);
    stage.classList.toggle('embed', from === 'link');
  }

  // What is still needed before the chosen source can start, if anything.
  function needs() {
    const from = $('cam-from').value;
    if (from === 'file' && !file) return 'Choose a video file.';
    if (from === 'link' && !parseLink($('cam-link').value)) return 'Paste a YouTube or Instagram link.';
    return '';
  }

  // Starts, or switches to, the chosen source as soon as it has all it needs. Always called
  // straight from a tap or a paste, which the browser insists on before sharing a tab.
  async function go() {
    show();
    if (needs()) {
      if (running()) stop(needs());
      else status(needs());
      return;
    }
    status('');
    if (!running()) return $('camera-start').click();
    try {
      camera.feed?.close();
      await camera.setFeed(make());
    } catch (error) {
      stop('Could not open that: ' + error.message);
    }
  }

  // The feed is made just before the grid starts, from whatever is chosen then.
  camera.makeFeed = make;
  $('cam-from').addEventListener('change', go);
  $('cam-file').addEventListener('change', (e) => { file = e.target.files[0] ?? null; go(); });
  $('cam-link').value = saved.link ?? '';
  let opened = ''; // the link already started, so it isn't started twice
  function newLink() {
    const link = $('cam-link').value.trim();
    if (link === opened || !parseLink(link)) return;
    opened = link;
    loop.from = 0;
    loop.to = 1;
    showLoop();
    save();
    go();
  }
  // Pasting is enough. A typed link starts on Enter.
  $('cam-link').addEventListener('input', (e) => { if (e.inputType?.startsWith('insertFrom')) newLink(); });
  $('cam-link').addEventListener('keydown', (e) => { if (e.key === 'Enter') { opened = ''; newLink(); } });
  $('cam-play').addEventListener('click', () => camera.feed?.toggle?.());
  // Whether taps reach the player underneath, or the grid on top (zones, picking a colour).
  const touch = (yes) => {
    $('cam-touch').checked = yes;
    stage.classList.toggle('touch', yes);
  };
  $('cam-touch').addEventListener('change', (e) => touch(e.target.checked));
  // A tap inside another site's player can't be seen, but the page losing focus to it can.
  // One tap starts a reel, so the next one goes to the grid.
  addEventListener('blur', () => setTimeout(() => {
    if (running() && $('cam-touch').checked && $('cam-embed').contains(document.activeElement)) {
      document.activeElement.blur();
      touch(false);
    }
  }, 300));
  $('cam-mode').addEventListener('change', (e) => { if (e.target.value === 'colour') touch(false); });

  const showLoop = () => { $('cam-from-time').value = loop.from; $('cam-to-time').value = loop.to; };
  showLoop();
  for (const [id, key] of [['cam-from-time', 'from'], ['cam-to-time', 'to']]) {
    $(id).addEventListener('input', (e) => { loop[key] = Number(e.target.value); save(); });
  }

  $('cam-reload').addEventListener('click', () => {
    camera.feed?.reload?.();
    $('cam-touch').checked = true; // so the next tap presses play
    stage.classList.add('touch');
  });
  // One switch: on shows the crop (or asks for one), off shows the whole picture.
  const cropping = () => $('cam-select').getAttribute('aria-pressed') === 'true';
  $('cam-select').addEventListener('click', () => {
    if (!cropping()) return camera.showCrop();
    if (link()) touch(false); // so a new box can be dragged over the player
    camera.showWhole();
  });
  camera.onView = (cropped, selecting) => {
    $('cam-select').setAttribute('aria-pressed', cropped || selecting);
    $('cam-draw-hint').hidden = !selecting && !$('cam-stage').classList.contains('redraw');
    $('cam-draw-hint').textContent = selecting ? 'Drag from one corner of the part you want to the other.' : 'Drag a new box to crop again.';
  };
  const link = () => $('cam-from').value === 'link';
  show();
}
