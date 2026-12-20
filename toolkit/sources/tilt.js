// Movement: roll, pitch, yaw and shake.

const span = (v, low, high) => Math.min(1, Math.max(0, (v - low) / (high - low)));

export function createTilt() {
  let emit = null;
  let shaking = false;
  let heard = false;

  function onOrientation(e) {
    if (e.beta === null || e.gamma === null) return;
    heard = true;
    emit('tilt.roll', span(e.gamma, -90, 90));
    emit('tilt.pitch', span(e.beta, -90, 90));
    if (e.alpha !== null) emit('tilt.yaw', span(e.alpha, 0, 360));
  }
  function onMotion(e) {
    const a = e.acceleration;
    if (!a || a.x === null) return;
    const force = Math.hypot(a.x, a.y, a.z);
    const next = shaking ? force > 6 : force > 12;
    if (next !== shaking) { shaking = next; emit('tilt.shake', next ? 1 : 0); }
  }

  return {
    id: 'tilt',
    name: 'Movement',
    signals: [
      { id: 'tilt.roll', label: 'Roll' },
      { id: 'tilt.pitch', label: 'Pitch' },
      { id: 'tilt.yaw', label: 'Yaw' },
      { id: 'tilt.shake', label: 'Shake' },
    ],
    async start(send, { status }) {
      emit = send;
      // iPhones only allow this straight after a tap.
      const asks = [window.DeviceOrientationEvent, window.DeviceMotionEvent]
        .filter((type) => type && typeof type.requestPermission === 'function')
        .map((type) => type.requestPermission());
      const answers = await Promise.all(asks);
      if (answers.some((a) => a !== 'granted')) throw new Error('Movement access was refused.');
      heard = false;
      addEventListener('deviceorientation', onOrientation);
      addEventListener('devicemotion', onMotion);
      setTimeout(() => { if (!heard) status('No movement readings. Try this on a phone.'); }, 1500);
    },
    stop() {
      removeEventListener('deviceorientation', onOrientation);
      removeEventListener('devicemotion', onMotion);
      shaking = false;
    },
  };
}
