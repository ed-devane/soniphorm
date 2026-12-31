// Starts everything.
import { rebuild } from './view.js';
import { panel } from './panels.js';
import { changed } from './audio.js';
import { tick } from './modes.js';
import './edit.js';
import './walk.js';
import './full.js';
import './designs.js';

rebuild();
panel();
changed();
requestAnimationFrame(tick);
