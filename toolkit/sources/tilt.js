// Movement: roll, pitch, yaw and shake, sent only while the phone is moving.

const STILL_MS = 300; // this long without movement closes the gate

const span = (v, low, high) => Math.min(1, Math.max(0, (v - low) / (high - low)));

export function createTilt() {
  let emit = null;
  let shaking = false;
  let heard = false;
  let moving = false;
  let timer = null;
  let angles = {}; // the latest roll, pitch and yaw

  const sendAngles = () => { for (const [id, v] of Object.entries(angles)) emit(id, v); };

  function still() {
    clearTimeout(timer);
    if (!moving) return;
    moving = false;
    emit('tilt.moving', 0);
    tilt.onStill();
  }
  function stir() {
    clearTimeout(timer);
    timer = setTimeout(still, STILL_MS);
    if (moving) return;
    moving = true;
    emit('tilt.moving', 1);
    sendAngles();
  }

  function onOrientation(e) {
    if (e.beta === null || e.gamma === null) return;
    heard = true;
    angles = { 'tilt.roll': span(e.gamma, -90, 90), 'tilt.pitch': span(e.beta, -90, 90) };
    if (e.alpha !== null) angles['tilt.yaw'] = span(e.alpha, 0, 360);
    if (moving) sendAngles();
  }
  function onMotion(e) {
    const a = e.acceleration;
    const r = e.rotationRate; // degrees a second
    const force = a && a.x !== null ? Math.hypot(a.x, a.y, a.z) : 0;
    const turn = r && r.alpha !== null ? Math.hypot(r.alpha, r.beta, r.gamma) : 0;
    // It takes more to open the gate than to hold it open, so a resting hand stays quiet.
    if (turn > (moving ? 5 : 10) || force > (moving ? 0.5 : 1)) stir();
    const next = shaking ? force > 6 : force > 12;
    if (next !== shaking) { shaking = next; emit('tilt.shake', next ? 1 : 0); }
  }

  const tilt = {
    id: 'tilt',
    name: 'Movement',
    signals: [
      { id: 'tilt.roll', label: 'Roll' },
      { id: 'tilt.pitch', label: 'Pitch' },
      { id: 'tilt.yaw', label: 'Yaw' },
      { id: 'tilt.shake', label: 'Shake' },
      { id: 'tilt.moving', label: 'Moving' },
    ],
    onStill: () => {}, // told when the phone comes to rest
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
      still();
      shaking = false;
      angles = {};
    },
  };
  return tilt;
}
