// Compass: which way the phone's top edge points. Part of the GPS source.

// Degrees clockwise from north, or null if this reading isn't from the compass.
// iPhones give it directly. Android gives an absolute angle round the vertical axis.
export const headingDegrees = (e) => (typeof e.webkitCompassHeading === 'number' ? e.webkitCompassHeading
  : e.absolute && e.alpha !== null ? (360 - e.alpha) % 360 : null);

// 0 to 1 round the full circle, counting from wherever "zero" was set.
export const toSignal = (degrees, zero) => ((((degrees - zero) % 360) + 360) % 360) / 360;

// "Facing north" without the jump from 1 back to 0: 1 straight ahead, 0 directly behind.
export const facing = (degrees, zero) => (1 + Math.cos(((degrees - zero) * Math.PI) / 180)) / 2;

// Eases from one heading towards another by the shortest way round.
export const smoothDegrees = (from, to, amount) => {
  const turn = ((to - from + 540) % 360) - 180;
  return (from + turn * amount + 360) % 360;
};

export function createCompass() {
  let emit = null;
  let degrees = null;
  let sent = null;
  let zero = 0;
  let name = '';

  function onTurn(e) {
    const raw = headingDegrees(e);
    if (raw === null) return;
    degrees = degrees === null ? raw : smoothDegrees(degrees, raw, 0.4);
    if (sent !== null && Math.abs(((degrees - sent + 540) % 360) - 180) < 0.5) return;
    sent = degrees;
    emit('gps.heading', toSignal(degrees, zero));
    emit('gps.facing', facing(degrees, zero));
    compass.onTurn(degrees - zero);
  }

  const compass = {
    onTurn: () => {}, // told the heading in degrees, for drawing
    get bearing() { return degrees; }, // true heading for drawing, not counted from the zero
    get degrees() { return degrees === null ? null : (degrees - zero + 360) % 360; },
    // Makes the way the phone points now the zero of the signal.
    zeroHere() { if (degrees !== null) zero = degrees; },
    get zero() { return zero; },
    set zero(value) { zero = value; },
    // Must be called straight from a tap: iPhones only ask for permission then.
    async start(send) {
      emit = send;
      degrees = sent = null;
      const ask = window.DeviceOrientationEvent?.requestPermission;
      if (typeof ask === 'function' && (await ask.call(window.DeviceOrientationEvent)) !== 'granted') {
        throw new Error('Compass access was refused.');
      }
      name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
      addEventListener(name, onTurn);
    },
    stop() { removeEventListener(name, onTurn); degrees = null; },
  };
  return compass;
}
