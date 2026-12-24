// What an arm is doing, measured against the body it belongs to, so it reads the same
// wherever the dancer is in the frame. Takes MediaPipe's 33 pose points.

export const ARMS = { left: { shoulder: 11, elbow: 13, wrist: 15, finger: 19 }, right: { shoulder: 12, elbow: 14, wrist: 16, finger: 20 } };
export const CONTINUOUS = ['raise', 'bend', 'tip', 'reach', 'speed', 'across', 'up'];
export const EVENTS = ['snap', 'flick', 'reverse', 'overhead', 'meet'];

const clamp = (v) => Math.min(1, Math.max(0, v));
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) });
const size = (a) => Math.hypot(a.x, a.y, a.z);
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z ?? 0) + (b.z ?? 0)) / 2 });
const degrees = (a, b) => Math.acos(Math.min(1, Math.max(-1, (a.x * b.x + a.y * b.y + a.z * b.z) / (size(a) * size(b) || 1)))) * 180 / Math.PI;

// flat: the points in the picture (0 to 1), with its width and height. deep: the same points
// in metres with depth, used for angles so an arm pointing at the camera reads better.
// Returns null if the arm can't be seen.
export function measure(flat, deep, side, width, height) {
  const arm = ARMS[side];
  if (!flat || [arm.shoulder, arm.elbow, arm.wrist].some((i) => (flat[i].visibility ?? 1) < 0.4)) return null;
  const at = (i) => ({ x: flat[i].x * width, y: flat[i].y * height });
  const d = (i) => deep[i];
  const upper = sub(d(arm.elbow), d(arm.shoulder));
  const lower = sub(d(arm.wrist), d(arm.elbow));
  const down = sub(middle(d(23), d(24)), middle(d(11), d(12)));
  const torso = size(sub(middle(at(23), at(24)), middle(at(11), at(12)))) || 1;
  const armLength = size(sub(at(arm.elbow), at(arm.shoulder))) + size(sub(at(arm.wrist), at(arm.elbow)));
  const from = sub(at(arm.wrist), at(arm.shoulder));
  // Never shorter than the torso suggests, so a foreshortened arm doesn't fling the hand about.
  const span = Math.max(armLength, torso * 0.8);
  // The end joint: the hand against the forearm. Left out when the hand can't be made out.
  const tip = (flat[arm.finger].visibility ?? 1) < 0.4 ? undefined : clamp(degrees(lower, sub(d(arm.finger), d(arm.wrist))) / 80);
  return {
    tip,
    bend: clamp(degrees(upper, lower) / 150),
    raise: clamp(degrees(upper, down) / 180),
    reach: clamp(size(sub(d(arm.wrist), d(arm.shoulder))) / (size(upper) + size(lower) || 1)),
    across: clamp(0.5 + from.x / span / 2),
    up: clamp(0.5 - from.y / span / 2),
    hand: { x: from.x / torso, y: from.y / torso }, // from the shoulder, in torso lengths
    above: at(arm.wrist).y < at(0).y,
    apart: size(sub(at(15), at(16))) / torso,
  };
}

// Turns measurements over time into smoothed values and events with a strength from 0 to 1.
export function createArm() {
  let before = null;
  let values = null;
  let flicking = false;
  let meeting = false;
  let above = false;
  let heading = null; // which way the hand was last going fast
  let bendPeak = 0;
  const last = {};
  return (now, m) => {
    if (!m) { before = null; heading = null; return null; }
    const dt = before ? Math.max(0.005, (now - before.now) / 1000) : 0;
    const velocity = dt ? { x: (m.hand.x - before.m.hand.x) / dt, y: (m.hand.y - before.m.hand.y) / dt } : { x: 0, y: 0 };
    const rate = Math.hypot(velocity.x, velocity.y); // torso lengths a second
    const raw = { ...m, speed: clamp(rate / 6), tip: m.tip ?? values?.tip ?? 0 };
    // Quick smoothing: enough to take the shake out without much lag.
    const keep = values ? Math.exp(-dt / 0.06) : 0;
    values = Object.fromEntries(CONTINUOUS.map((k) => [k, raw[k] * (1 - keep) + (values?.[k] ?? 0) * keep]));
    const events = {};
    const fire = (name, strength) => {
      if (now - (last[name] ?? -1e9) < 200) return;
      last[name] = now;
      events[name] = clamp(Math.max(0.1, strength));
    };
    if (dt) {
      if (!flicking && rate > 3) { flicking = true; fire('flick', rate / 8); }
      else if (rate < 1.5) flicking = false;
      // Snap: from clearly bent to nearly straight within a moment.
      if (m.bend > bendPeak) bendPeak = m.bend;
      else bendPeak = Math.max(m.bend, bendPeak - dt * 1.2);
      if (bendPeak - m.bend > 0.4 && m.bend < 0.3) { fire('snap', bendPeak - m.bend); bendPeak = m.bend; }
      if (rate > 2) {
        if (heading && (velocity.x * heading.x + velocity.y * heading.y) / (rate * Math.hypot(heading.x, heading.y)) < -0.5) fire('reverse', rate / 8);
        heading = velocity;
      }
      if (m.above && !above) fire('overhead', raw.speed);
      if (!meeting && m.apart < 0.3) fire('meet', raw.speed);
    }
    above = m.above;
    meeting = meeting ? m.apart < 0.45 : m.apart < 0.3;
    before = { now, m };
    return { values, events };
  };
}

// ---- legs, head and the whole body ------------------------------------------

export const LEGS = { left: { hip: 23, knee: 25, ankle: 27, toe: 31 }, right: { hip: 24, knee: 26, ankle: 28, toe: 32 } };

// The same measures as an arm: hip for shoulder, knee for elbow, ankle for wrist.
export function measureLeg(flat, deep, side, width, height) {
  const leg = LEGS[side];
  if (!flat || [leg.hip, leg.knee, leg.ankle].some((i) => (flat[i].visibility ?? 1) < 0.4)) return null;
  const at = (i) => ({ x: flat[i].x * width, y: flat[i].y * height });
  const upper = sub(deep[leg.knee], deep[leg.hip]);
  const lower = sub(deep[leg.ankle], deep[leg.knee]);
  const down = sub(middle(deep[23], deep[24]), middle(deep[11], deep[12]));
  const torso = size(sub(middle(at(23), at(24)), middle(at(11), at(12)))) || 1;
  const legLength = size(sub(at(leg.knee), at(leg.hip))) + size(sub(at(leg.ankle), at(leg.knee)));
  const from = sub(at(leg.ankle), at(leg.hip));
  const span = Math.max(legLength, torso);
  // The foot against the shin: 0 pointed, 1 pulled up.
  const tip = (flat[leg.toe].visibility ?? 1) < 0.4 ? undefined : clamp((degrees(lower, sub(deep[leg.toe], deep[leg.ankle])) - 20) / 90);
  return {
    tip,
    bend: clamp(degrees(upper, lower) / 150),
    raise: clamp(degrees(upper, down) / 150),
    reach: clamp(size(sub(deep[leg.ankle], deep[leg.hip])) / (size(upper) + size(lower) || 1)),
    across: clamp(0.5 + from.x / span / 2),
    up: clamp(0.5 - from.y / span / 2),
    hand: { x: from.x / torso, y: from.y / torso }, // the end of the limb: here the foot
    above: at(leg.ankle).y < at(leg.hip).y,
    apart: 9,
  };
}

export function measureHead(flat, deep, width, height) {
  if (!flat || [0, 7, 8].some((i) => (flat[i].visibility ?? 1) < 0.4)) return null;
  const at = (i) => ({ x: flat[i].x * width, y: flat[i].y * height });
  const ears = middle(deep[7], deep[8]);
  const nose = sub(deep[0], ears);
  const angle = (v) => Math.atan2(v, -nose.z || 1e-6) * 180 / Math.PI;
  const [a, b] = [at(7), at(8)].sort((p, q) => p.x - q.x);
  const torso = size(sub(middle(at(23), at(24)), middle(at(11), at(12)))) || 1;
  const from = sub(at(0), middle(at(11), at(12)));
  return {
    turn: clamp(0.5 + angle(nose.x) / 180),
    nod: clamp(0.5 + angle(nose.y) / 120),
    tilt: clamp(0.5 + Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI / 90),
    hand: { x: from.x / torso, y: from.y / torso },
  };
}

export function createHead() {
  let before = null;
  let values = null;
  let flicking = false;
  let heading = null;
  const last = {};
  return (now, m) => {
    if (!m) { before = null; heading = null; return null; }
    const dt = before ? Math.max(0.005, (now - before.now) / 1000) : 0;
    const velocity = dt ? { x: (m.hand.x - before.m.hand.x) / dt, y: (m.hand.y - before.m.hand.y) / dt } : { x: 0, y: 0 };
    const rate = Math.hypot(velocity.x, velocity.y);
    const raw = { ...m, speed: clamp(rate / 3) }; // a head moves less than a hand
    const keep = values ? Math.exp(-dt / 0.06) : 0;
    values = Object.fromEntries(PARTS.head.continuous.map((k) => [k, raw[k] * (1 - keep) + (values?.[k] ?? 0) * keep]));
    const events = {};
    const fire = (name, strength) => {
      if (now - (last[name] ?? -1e9) < 200) return;
      last[name] = now;
      events[name] = clamp(Math.max(0.1, strength));
    };
    if (dt) {
      if (!flicking && rate > 1.5) { flicking = true; fire('flick', rate / 4); }
      else if (rate < 0.8) flicking = false;
      if (rate > 1) {
        if (heading && (velocity.x * heading.x + velocity.y * heading.y) / (rate * Math.hypot(heading.x, heading.y)) < -0.5) fire('reverse', rate / 4);
        heading = velocity;
      }
    }
    before = { now, m };
    return { values, events };
  };
}

// A leg is followed like an arm, with its own names for the events, and a stamp.
export function createLeg() {
  const limb = createArm();
  let before = null;
  let falling = 0; // how fast the foot was last coming down
  return (now, m) => {
    const out = limb(now, m);
    if (!m) { before = null; falling = 0; return null; }
    const { overhead, meet, ...events } = out.events;
    if (overhead !== undefined) events.high = overhead;
    if (before) {
      const down = (m.hand.y - before.m.hand.y) / Math.max(0.005, (now - before.now) / 1000);
      if (down > 2) falling = Math.max(falling, down);
      else if (down < 0.5 && falling) { events.stamp = clamp(falling / 6); falling = 0; }
    }
    before = { now, m };
    return { values: out.values, events };
  };
}

const LIMB = ['raise', 'bend', 'tip', 'reach', 'speed', 'across', 'up'];
export const PARTS = {
  leftArm: { label: 'Left arm', continuous: LIMB, events: ['snap', 'flick', 'reverse', 'overhead'] },
  rightArm: { label: 'Right arm', continuous: LIMB, events: ['snap', 'flick', 'reverse', 'overhead'] },
  leftLeg: { label: 'Left leg', continuous: LIMB, events: ['snap', 'flick', 'reverse', 'high', 'stamp'] },
  rightLeg: { label: 'Right leg', continuous: LIMB, events: ['snap', 'flick', 'reverse', 'high', 'stamp'] },
  head: { label: 'Head', continuous: ['turn', 'nod', 'tilt', 'speed'], events: ['flick', 'reverse'] },
};
export const isHit = (signal) => /^(?:camera|loops\.l\d)\.(leftArm|rightArm|leftLeg|rightLeg|head|arms)\.(snap|flick|reverse|overhead|high|stamp|meet)$/.test(signal);

const WORDS = { overhead: 'overhead', high: 'foot above hip', meet: 'meet', snap: 'snap out', flick: 'flick' };
// The three joints of each limb, from the body outwards.
const JOINTS = {
  Arm: { raise: 'shoulder angle', bend: 'elbow angle', tip: 'wrist angle' },
  Leg: { raise: 'hip angle', bend: 'knee angle', tip: 'ankle angle' },
};
// What can be patched, for the chosen parts. Ids start "camera." as the camera gives them.
export function bodySignals(chosen) {
  const list = chosen.flatMap((part) => [...PARTS[part].continuous, ...PARTS[part].events].map((k) => ({
    id: `camera.${part}.${k}`,
    label: `${PARTS[part].label} ${JOINTS[part.slice(-3)]?.[k] ?? WORDS[k] ?? k}${PARTS[part].events.includes(k) ? ' (hit)' : ''}`,
  })));
  if (chosen.some((p) => p.endsWith('Arm'))) list.push({ id: 'camera.arms.meet', label: 'Hands meet (hit)' });
  return list;
}

export function createBody() {
  const followers = { leftArm: createArm(), rightArm: createArm(), leftLeg: createLeg(), rightLeg: createLeg(), head: createHead() };
  return (now, flat, deep, width, height, chosen) => {
    const values = {};
    const events = {};
    for (const part of chosen) {
      const side = part.startsWith('left') ? 'left' : 'right';
      const m = !flat ? null : part === 'head' ? measureHead(flat, deep, width, height)
        : (part.endsWith('Arm') ? measure : measureLeg)(flat, deep, side, width, height);
      const out = followers[part](now, m);
      if (!out) continue;
      for (const [k, v] of Object.entries(out.values)) values[`${part}.${k}`] = v;
      for (const [k, v] of Object.entries(out.events)) {
        if (k === 'meet') events['arms.meet'] = v;
        else if (PARTS[part].events.includes(k)) events[`${part}.${k}`] = v;
      }
    }
    return { values, events };
  };
}

// ---- the tracker ------------------------------------------------------------
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
let loading = null;
async function load() {
  const { FilesetResolver, PoseLandmarker } = await import(LIB + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(LIB + '/wasm');
  const make = (delegate) => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task', delegate },
    runningMode: 'VIDEO', numPoses: 1,
  });
  return make('GPU').catch(() => make('CPU'));
}
// Resolves to a function giving { flat, deep } for one person in the picture, or null.
export async function loadPose() {
  loading ??= load();
  let tracker;
  try { tracker = await loading; }
  catch (error) { loading = null; throw error; }
  return (picture) => {
    const found = tracker.detectForVideo(picture, performance.now());
    return found.landmarks[0] ? { flat: found.landmarks[0], deep: found.worldLandmarks[0] } : null;
  };
}
