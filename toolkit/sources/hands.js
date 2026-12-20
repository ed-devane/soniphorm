// Index fingertips, found by Google's MediaPipe hand tracker. It is a large
// download, so it is only fetched when fingertips are chosen.

const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let loading = null;

async function load() {
  const { FilesetResolver, HandLandmarker } = await import(LIB + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(LIB + '/wasm');
  const make = (delegate) => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2,
  });
  // The graphics chip is faster, but not every phone allows it.
  try { return await make('GPU'); } catch { return make('CPU'); }
}

// Resolves to a function giving the tip of each index finger seen, as 0 to 1 across and down.
export async function loadFingertips() {
  loading ??= load();
  let tracker;
  try { tracker = await loading; }
  catch (error) { loading = null; throw error; } // try again next time
  return (video) => tracker.detectForVideo(video, performance.now()).landmarks.map((hand) => hand[8]);
}
