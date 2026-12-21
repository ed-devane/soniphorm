// What this browser can do. Checks for the feature itself, not the device name, so it stays
// right as browsers change. The device name is only used to say what to do about a gap.

export function detect(env = globalThis) {
  const nav = env.navigator ?? {};
  const ua = nav.userAgent ?? '';
  return {
    ios: /iPhone|iPad|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1),
    bluefy: /Bluefy/i.test(ua),
    midi: 'requestMIDIAccess' in nav,
    bluetooth: 'bluetooth' in nav,
    gamepad: 'getGamepads' in nav,
    hid: 'hid' in nav,
    serial: 'serial' in nav,
    nfc: 'NDEFReader' in env,
    vibrate: 'vibrate' in nav,
  };
}

// null if this is available. Otherwise whether to show a note about it, and what it says.
export function missing(need, caps) {
  if (caps[need]) return null;
  if (caps.ios && !caps.bluefy && (need === 'midi' || need === 'bluetooth')) {
    return { show: true, text: 'This needs the Bluefy browser on iPhone. Open this page in Bluefy.' };
  }
  return { show: false, text: '' };
}

// Anything marked data-needs="midi" (or several, comma separated) is hidden when the
// browser can't do it, or, where there is something to do about it, greyed with a note.
export function applyAvailability(root, caps) {
  for (const el of root.querySelectorAll('[data-needs]')) {
    const gap = el.dataset.needs.split(',').map((need) => missing(need.trim(), caps)).find(Boolean);
    if (!gap) continue;
    if (!gap.show) { el.hidden = true; continue; }
    el.classList.add('unavailable');
    for (const control of el.querySelectorAll('button, input, select')) control.disabled = true;
    const note = root.createElement('p');
    note.className = 'hint';
    note.textContent = gap.text;
    el.append(note);
  }
}
