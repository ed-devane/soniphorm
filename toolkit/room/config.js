// All the settings for rooms in one place. The screen and the phone page share them.

export const SETTINGS = {
  // Raise this by one to give every screen a new code. Phones then have to scan again.
  ROUND: 1,

  MAX_PEOPLE: 60,
  REMEMBER_MS: 10 * 60 * 1000, // someone who drops out gets the same role back
  SILENT_MS: 6000,             // a phone not heard for this long has left

  SEND_EVERY_MS: 100,    // fastest each phone sends (many phones share the relay)
  SEND_CHANGE: 0.005,    // change in a signal (0 to 1) worth sending, about 1 degree of tilt
  KEEP_ALIVE_MS: 1000,   // phones send this often even when still, so "still" is not "gone"
  SCREEN_REPORT_MS: 2000, // the screen repeats who has which role this often
  ROUTE_EVERY_MS: 50,    // how often the screen passes the combined values on

  // Topics sit under soniphorm/toolkit/room/, apart from the channel topics that
  // receive.html and Centipede listen to.
  TOPIC_ROOT: 'soniphorm/toolkit/room/',
};

// The colours a phone can show. Each role has one, and the phone doesn't say what it does.
export const COLOURS = [
  ['Blue', '#3f7cff'], ['Green', '#2fd06b'], ['Pink', '#ff4fa3'], ['Orange', '#ff9130'],
  ['Purple', '#a463ff'], ['Yellow', '#ffe03d'], ['Red', '#ff4040'], ['Turquoise', '#25d6d6'],
  ['Grey', '#9aa3ab'], ['Brown', '#a9714b'],
];
export const MAX_ROLES = COLOURS.length;

// What a phone can send: signals of the toolkit's own sources, unchanged. Only
// numbers go over the relay, never the camera picture.
export const CAMERA_GRID = [2, 2]; // columns and rows the phone's camera is divided into
export const SIGNALS = [
  { id: 'tilt.roll', label: 'Tilt left and right' },
  { id: 'tilt.pitch', label: 'Tilt forward and back' },
  { id: 'tilt.yaw', label: 'Turn round' },
  { id: 'tilt.shake', label: 'Shake' },
  ...Array.from({ length: CAMERA_GRID[0] * CAMERA_GRID[1] }, (_, i) =>
    ({ id: 'camera.amount' + (i + 1), label: 'Camera: movement in zone ' + (i + 1) })),
];
export const sourceOf = (signal) => signal.split('.')[0]; // 'tilt' or 'camera'

// The roles a new room starts with: which signal each one sends, and what the
// screen does with the average of everyone on it.
export const DEFAULT_ROLES = [
  { signal: 'tilt.roll', to: 'synth.pitch' },
  { signal: 'tilt.pitch', to: 'synth.bright' },
];

export const isCode = (text) => /^[a-z0-9]{4,20}$/.test(text);
export const isId = (text) => /^[a-z0-9]{8}$/.test(text);

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes
export const randomCode = (length = 8) =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (n) => LETTERS[n % LETTERS.length]).join('');
