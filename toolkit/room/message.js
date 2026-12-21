// What a phone says: "id name=value name=value", values from 0 to 1.
// With no values it is just the id, which still says "I am here".

import { isId } from './config.js?v=1';

export function writeReading(id, values) {
  const parts = Object.entries(values).map(([name, value]) => `${name}=${value.toFixed(3)}`);
  return [id, ...parts].join(' ');
}

// Returns { id, values } or null if the text isn't a reading.
export function readReading(text) {
  const [id, ...parts] = String(text).trim().split(' ');
  if (!isId(id) || parts.length > 16) return null;
  const values = {};
  for (const part of parts) {
    const [name, number, ...extra] = part.split('=');
    const value = Number(number);
    if (!/^[a-z]+\.[a-z0-9]+$/.test(name) || extra.length || number === '' || !Number.isFinite(value)) return null;
    values[name] = Math.min(1, Math.max(0, value));
  }
  return { id, values };
}
