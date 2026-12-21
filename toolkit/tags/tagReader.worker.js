// Reads tags off the main thread, so a slow frame never stalls the page.
import { createTagReader } from './tagReader.js';

const readTags = createTagReader();

self.onmessage = (event) => {
  const { id, width, height, buffer } = event.data;
  const tags = readTags(width, height, new Uint8ClampedArray(buffer));
  self.postMessage({ id, tags });
};
