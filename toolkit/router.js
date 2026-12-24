// The patch: routes from input signals to output targets. No browser code here.
// Every signal is a number from 0 to 1. A trigger or gate is 1 (on) or 0 (off).

import { isHit } from './sources/pose.js?v=82';

export const clamp = (v) => Math.min(1, Math.max(0, v));

// Whether a signal is only ever on or off (a key, a pad, a zone, a hit). Such a signal has no
// use for a threshold, a direction or smoothing.
const SWITCH = /^((camera|touch)\.(zones|zone\d+)|keys\..+|midi\.note\d+|gamepad\.(button|hat)\w+|mic\.gate|tilt\.moving|gps\.(near|zone\d+)|tags\.seen\d+)$/;
export const isSwitch = (signal) => isHit(signal) || (signal !== 'keys.note' && SWITCH.test(signal));

export function newRoute(from = '', to = '') {
  return { from, to, min: 0, max: 1, invert: false, smooth: 0, threshold: 0.5, note: 60, cc: 20, channel: 1 };
}

// getKind(targetId) is 'value' or 'trigger'. send(targetId, number, from, note, route) delivers.
// Inputs that play notes also give the note itself (0 when it stops).
// spread(route, n) says what a route from 'camera.zones' (or 'touch.zones') becomes for zone n.
// heard(route) is the signal a route listens to now: a Voice set to a loop takes the loop's
// copy of a body signal.
export function createRouter(getKind, send, spread = (route) => route, heard = (route) => route.from) {
  let routes = [];
  const memory = new Map(); // per route: last smoothed value, or whether it is on

  function apply(index, own, signal, value, note) {
    // One route from "All zones" acts as a route of its own for every zone.
    const zone = /^(camera|touch)\.zone(\d+)$/.exec(signal);
    const grouped = zone && own.from === zone[1] + '.zones';
    if (!grouped && heard(own) !== signal) return;
    const route = grouped ? spread(own, Number(zone[2])) : own;
    if (!route.to) return;
    const key = grouped ? index + signal : own;
    const kind = getKind(route.to);
    let input = route.invert ? 1 - clamp(value) : clamp(value);
    if (kind === 'trigger' && note !== undefined) input = note ? 1 : 0; // any note presses, silence lets go
    if (kind === 'trigger') {
      // Fires on the way up through the threshold, releases a little below it.
      const on = memory.get(key) === true;
      // A pad segment or a body movement is struck at any strength, and carries it as the hit's velocity.
      const struck = signal.startsWith('touch.zone') || isHit(signal);
      const next = struck ? input > 0 : on ? input > Math.max(0, route.threshold - 0.05) : input >= route.threshold && input > 0;
      if (next === on) return;
      memory.set(key, next);
      let out = route;
      if (next && struck) out = { ...route, velocity: input };
      send(route.to, next ? 1 : 0, route.from, note, out);
    } else if (kind === 'value') {
      const last = memory.get(key);
      const eased = last === undefined ? input : last + (input - last) * (1 - route.smooth);
      memory.set(key, eased);
      const result = route.min + (route.max - route.min) * eased;
      send(route.to, result, route.from, note, route);
    }
  }

  return {
    get routes() { return routes; },
    setRoutes(next) { routes = next; memory.clear(); },
    emit(signal, value, note) {
      routes.forEach((own, index) => apply(index, own, signal, value, note));
    },
    // Gives one route what its signal last said, as when its cable has just been moved there.
    feed(route, value) {
      apply(routes.indexOf(route), route, heard(route), value);
    },
  };
}
