// Index fingertips, found by Google's MediaPipe hand tracker. It is a large
// download, so it is only fetched when fingertips are chosen.

const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let loading = null;

async function load() {
  const { FilesetResolver, HandLandmarker } = await import(LIB + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(LIB + '/wasm');
  // Lower bars than the default 0.5, so a hand in dim light or part out of frame still counts.
  // The processor is used, not the graphics chip: on some phones the graphics chip starts
  // without an error and then never finds a hand.
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.3, minHandPresenceConfidence: 0.3, minTrackingConfidence: 0.3,
  });
}

// Resolves to a function giving the tip of each index finger seen, as 0 to 1 across and down.
export async function loadFingertips() {
  loading ??= load();
  let tracker;
  try { tracker = await loading; }
  catch (error) { loading = null; throw error; } // try again next time
  return (video) => tracker.detectForVideo(video, performance.now()).landmarks.map((hand) => hand[8]);
}
