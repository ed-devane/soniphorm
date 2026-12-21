// Who has joined, which role each was given, and what the people on a role add up to.

import { SETTINGS, MAX_ROLES } from './config.js?v=1';

export function createRoom(random = Math.random) {
  const people = new Map(); // id -> { role, values, heard }
  let roles = []; // the recipe: [{ signal, to }]

  const isHere = (person, now) => now - person.heard < SETTINGS.SILENT_MS;
  const here = (now) => [...people.values()].filter((person) => isHere(person, now));

  // A role picked by chance from those with the fewest people, so they stay even.
  function freeRole(now) {
    const present = here(now);
    const counts = roles.map((_, index) => present.filter((p) => p.role === index).length);
    const lowest = Math.min(...counts);
    const choices = counts.flatMap((count, index) => (count === lowest ? [index] : []));
    return choices[Math.floor(random() * choices.length)];
  }

  return {
    // Sets the recipe. People whose role no longer exists are given another.
    setRoles(next, now = Date.now()) {
      roles = next.slice(0, MAX_ROLES);
      for (const person of people.values()) {
        if (person.role >= roles.length) person.role = roles.length ? freeRole(now) : 0;
      }
    },
    get roles() { return roles; },

    // Records a reading. Returns "joined", "moved", or null if the room is full or has no roles.
    hear({ id, values }, now = Date.now()) {
      if (!roles.length) return null;
      for (const [other, person] of people) {
        if (now - person.heard > SETTINGS.REMEMBER_MS) people.delete(other);
      }
      const known = people.get(id);
      const wasHere = known !== undefined && isHere(known, now);
      if (!wasHere && here(now).length >= SETTINGS.MAX_PEOPLE) return null;
      const role = known && known.role < roles.length ? known.role : freeRole(now);
      // A phone that only sends what changed keeps what it said before.
      people.set(id, { role, values: { ...known?.values, ...values }, heard: now });
      return wasHere ? 'moved' : 'joined';
    },

    count: (now = Date.now()) => here(now).length,

    // { id: role number } for everyone present, to tell the phones.
    assignments(now = Date.now()) {
      return Object.fromEntries(
        [...people].filter(([, person]) => isHere(person, now)).map(([id, p]) => [id, p.role]));
    },

    // For each role, the average of the people on it, from 0 to 1. null if nobody
    // on it has sent that role's signal yet, so the screen leaves it alone.
    values(now = Date.now()) {
      const present = here(now);
      return roles.map(({ signal }, index) => {
        const readings = present.filter((p) => p.role === index && signal in p.values).map((p) => p.values[signal]);
        return readings.length ? readings.reduce((sum, v) => sum + v, 0) / readings.length : null;
      });
    },

    // How many are on each role right now.
    perRole(now = Date.now()) {
      const present = here(now);
      return roles.map((_, index) => present.filter((p) => p.role === index).length);
    },
  };
}
