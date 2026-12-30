// Starts everything.
import { rebuild } from './view.js';
import { panel } from './panels.js';
import { changed } from './audio.js';
import { tick } from './modes.js';
import './edit.js';

rebuild();
panel();
changed();
requestAnimationFrame(tick);
