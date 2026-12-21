// The patch: routes from input signals to output targets. No browser code here.
// Every signal is a number from 0 to 1. A trigger or gate is 1 (on) or 0 (off).

export const clamp = (v) => Math.min(1, Math.max(0, v));

export function newRoute(from = '', to = '') {
  return { from, to, min: 0, max: 1, invert: false, smooth: 0, threshold: 0.5, note: 60, cc: 20, channel: 1 };
}

// getKind(targetId) is 'value' or 'trigger'. send(targetId, number, from, note, route) delivers.
// Inputs that play notes also give the note itself (0 when it stops).
// spread(route, n) says what a route from 'camera.zones' (or 'touch.zones') becomes for zone n.
export function createRouter(getKind, send, spread = (route) => route) {
  let routes = [];
  const memory = new Map(); // per route: last smoothed value, or whether it is on

  return {
    get routes() { return routes; },
    setRoutes(next) { routes = next; memory.clear(); },
    emit(signal, value, note) {
      routes.forEach((own, index) => {
        // One route from "All zones" acts as a route of its own for every zone.
        const zone = /^(camera|touch)\.zone(\d+)$/.exec(signal);
        const grouped = zone && own.from === zone[1] + '.zones';
        if (!grouped && own.from !== signal) return;
        const route = grouped ? spread(own, Number(zone[2])) : own;
        if (!route.to) return;
        const key = grouped ? index + signal : own;
        const kind = getKind(route.to);
        let input = route.invert ? 1 - clamp(value) : clamp(value);
        if (kind === 'trigger' && note !== undefined) input = note ? 1 : 0; // any note presses, silence lets go
        if (kind === 'trigger') {
          // Fires on the way up through the threshold, releases a little below it.
          const on = memory.get(key) === true;
          // A pad segment is struck at any strength, and carries that strength as the hit's velocity.
          const struck = signal.startsWith('touch.zone');
          const next = struck ? input > 0 : on ? input > route.threshold - 0.05 : input >= route.threshold && input > 0;
          if (next !== on) { memory.set(key, next); send(route.to, next ? 1 : 0, route.from, note, struck && next ? { ...route, velocity: input } : route); }
        } else if (kind === 'value') {
          const last = memory.get(key);
          const eased = last === undefined ? input : last + (input - last) * (1 - route.smooth);
          memory.set(key, eased);
          send(route.to, route.min + (route.max - route.min) * eased, route.from, note, route);
        }
      });
    },
  };
}
