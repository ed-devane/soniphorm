// Pictures for the camera grid that don't come from a camera: a video file, a YouTube or
// Instagram link, or another tab. Each is a "feed" with open(video), close(), and as needed
// jumped() (the video went back, so don't compare with the frame before) and crop.

export function parseLink(text) {
  let url;
  try { url = new URL(text.trim().replace(/^(?!https?:)/, 'https://')); } catch { return null; }
  const host = url.hostname.replace(/^(www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'youtube.com') {
    const id = host === 'youtu.be' ? parts[0]
      : url.searchParams.get('v') ?? (['shorts', 'embed', 'live'].includes(parts[0]) ? parts[1] : null);
    return /^[\w-]{11}$/.test(id ?? '') ? { site: 'youtube', id } : null;
  }
  if (host === 'instagram.com') {
    const at = parts.findIndex((p) => ['reel', 'reels', 'p', 'tv'].includes(p));
    const id = at < 0 ? null : parts[at + 1];
    return /^[\w-]+$/.test(id ?? '') ? { site: 'instagram', id } : null;
  }
  return null;
}

// The part of the video to loop, in seconds. Either slider can be the start.
export function loopRange(a, b, duration) {
  const start = Math.min(a, b) * duration;
  return [start, Math.min(duration, Math.max(Math.max(a, b) * duration, start + 0.2))];
}

// Watches where a player has got to, sends it round, and says when the picture has jumped.
export function createLooper(loop, now = () => performance.now()) {
  let before = 0;
  let quiet = 0;
  return (time, duration, seek) => {
    if (!duration) return false;
    const [start, end] = loopRange(loop.from, loop.to, duration);
    // A little slack: players land just short of where they were told to go.
    if ((time >= end - 0.05 || time < start - 0.5) && now() >= quiet) {
      seek(start);
      quiet = now() + 300; // while it is still catching up
    }
    const back = time < before - 0.05;
    before = time;
    return back || now() < quiet;
  };
}

export function fileFeed(file, loop) {
  const looper = createLooper(loop);
  let video = null;
  let address = null;
  return {
    kind: 'file',
    async open(element) {
      video = element;
      address = URL.createObjectURL(file);
      video.loop = true;
      video.src = address;
      try { await video.play(); }
      catch { throw new Error('This browser cannot play that video. An MP4 usually works.'); }
    },
    jumped: () => looper(video.currentTime, video.duration, (t) => { video.currentTime = t; }),
    toggle() { if (video.paused) video.play(); else video.pause(); },
    close() {
      video.loop = false;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(address);
    },
  };
}

// Chrome and Edge on a computer can capture one part of their own tab, without anything drawn over it.
export const canCaptureTab = () => Boolean(globalThis.navigator?.mediaDevices?.getDisplayMedia);
export const canCaptureElement = () => canCaptureTab() && 'RestrictionTarget' in globalThis;

let youtube = null;
function youtubeApi() {
  youtube ??= new Promise((resolve, reject) => {
    globalThis.onYouTubeIframeAPIReady = () => resolve(globalThis.YT);
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { youtube = null; script.remove(); reject(new Error('YouTube did not load. Check the internet.')); };
    document.head.append(script);
  });
  return youtube;
}

async function capture(options, onEnd) {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, ...options });
  stream.getVideoTracks()[0].addEventListener('ended', onEnd); // "Stop sharing" in the browser
  return stream;
}
// A capture can open and then send no picture, which would leave Start waiting for ever.
function playOrGiveUp(video) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('No picture came through. Reload the page and try again.')), 8000);
  });
  return Promise.race([video.play(), late]).finally(() => clearTimeout(timer));
}
const stopTracks = (stream) => stream?.getTracks().forEach((t) => t.stop());

// The link's own player, shown in box, and that box captured from this tab.
export function linkFeed(link, box, loop, { onEnd, onStatus }) {
  const looper = createLooper(loop);
  let stream = null;
  let player = null;
  let ready = false;
  // The player keeps one size and is scaled and shifted inside the box, so cropping is
  // only a matter of which part of it shows. The capture is of the box.
  const size = link.site === 'youtube' ? (link.tall ? [360, 640] : [960, 540]) : [540, 900];
  let view = [0, 0, 1, 1];
  let holder = null;
  const lay = () => {
    const [x, y, w, h] = view;
    box.parentElement.style.setProperty('--ar', (size[0] * w) / (size[1] * h));
    if (!holder) return;
    const k = box.clientWidth / (size[0] * w);
    holder.style.cssText = `width:${size[0]}px;height:${size[1]}px;transform-origin:0 0;transform:scale(${k}) translate(${-x * size[0]}px,${-y * size[1]}px)`;
  };
  const resized = new ResizeObserver(lay);
  // Instagram's player says how tall it is: give it that much room, so nothing is squeezed or cut.
  const measure = (e) => {
    if (e.origin !== 'https://www.instagram.com') return;
    let message = e.data;
    try { if (typeof message === 'string') message = JSON.parse(message); } catch { return; }
    const height = message?.type === 'MEASURE' ? message.details?.height : null;
    if (height) { size[1] = height; lay(); }
  };
  return {
    kind: link.site,
    noMirror: true,
    // Puts Instagram's player back to the start, without asking to share the tab again.
    reload() { const frame = box.querySelector('iframe'); if (link.site === 'instagram' && frame) frame.src = frame.src; },
    setView(next) { view = next; lay(); },
    async open(video) {
      // Asked first: the browser only allows it straight after a tap.
      stream = await capture({ preferCurrentTab: true }, onEnd);
      const [track] = stream.getVideoTracks();
      try {
        box.hidden = false;
        await track.restrictTo(await globalThis.RestrictionTarget.fromElement(box));
      } catch {
        this.close();
        throw new Error('Choose "This tab" when the browser asks what to share.');
      }
      holder = document.createElement('div');
      box.replaceChildren(holder);
      resized.observe(box);
      lay();
      if (link.site === 'youtube') {
        const YT = await youtubeApi();
        const slot = document.createElement('div');
        holder.append(slot);
        player = new YT.Player(slot, {
          videoId: link.id,
          width: '100%',
          height: '100%',
          playerVars: { autoplay: 1, mute: 1, controls: 0, playsinline: 1, rel: 0, iv_load_policy: 3 },
          events: {
            onReady: () => { ready = true; player.mute(); player.playVideo(); },
            onStateChange: (e) => { if (e.data === 0) { player.seekTo(loopRange(loop.from, loop.to, player.getDuration())[0], true); player.playVideo(); } },
            onError: () => onStatus('YouTube will not play that video here. Its owner may have blocked it.'),
          },
        });
      } else {
        const frame = document.createElement('iframe');
        frame.src = `https://www.instagram.com/reel/${link.id}/embed`;
        frame.allow = 'autoplay; encrypted-media';
        // No new windows: a tap on the player stays on this page.
        frame.sandbox = 'allow-scripts allow-same-origin allow-presentation';
        addEventListener('message', measure);
        holder.append(frame);
      }
      // Attached last, once the capture is narrowed to the box.
      video.srcObject = stream;
      try { await playOrGiveUp(video); }
      catch (error) { this.close(); throw error; }
    },
    jumped: () => ready && looper(player.getCurrentTime(), player.getDuration(), (t) => player.seekTo(t, true)),
    toggle() { if (ready) { if (player.getPlayerState() === 1) player.pauseVideo(); else player.playVideo(); } },
    close() {
      removeEventListener('message', measure);
      stopTracks(stream);
      resized.disconnect();
      holder = null;
      player?.destroy();
      player = null;
      ready = false;
      box.replaceChildren();
      box.hidden = true;
    },
  };
}

// Picking a tab to share would jump to it. This asks the browser to stay here instead.
export function stayHere() {
  if (!globalThis.CaptureController) return {};
  const controller = new globalThis.CaptureController();
  for (const behaviour of ['focus-capturing-application', 'no-focus-change']) {
    try { controller.setFocusBehavior(behaviour); break; } catch { /* this browser knows fewer choices */ }
  }
  return { controller };
}

// Any other tab or window.
export function tabFeed({ onEnd }) {
  let stream = null;
  return {
    kind: 'tab',
    async open(video) {
      stream = await capture({ selfBrowserSurface: 'exclude', ...stayHere() }, onEnd);
      video.srcObject = stream;
      await video.play();
    },
    close: () => stopTracks(stream),
  };
}
