// Run from the soniphorm folder:  node --test toolkit/room/tests/*.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';
import { SETTINGS, isId, randomCode } from '../config.js';
import { readReading, writeReading } from '../message.js';
import { createRoom } from '../people.js';

const who = (n) => `person${String(n).padStart(2, '0')}`;
const roles = [{ signal: 'tilt.roll', to: 'synth.pitch' }, { signal: 'camera.amount1', to: 'synth.bright' }];
const room2 = (random = () => 0) => { const r = createRoom(random); r.setRoles(roles, 0); return r; };

test('readings round-trip and bad ones are refused', () => {
  const text = writeReading('abcd2345', { 'tilt.roll': 0.25, 'camera.amount1': 1 });
  assert.deepEqual(readReading(text), { id: 'abcd2345', values: { 'tilt.roll': 0.25, 'camera.amount1': 1 } });
  assert.deepEqual(readReading('abcd2345'), { id: 'abcd2345', values: {} });
  for (const bad of ['', 'short tilt.roll=1', 'abcd2345 tilt.roll', 'abcd2345 tilt.roll=x', 'abcd2345 a=1', 'abcd2345 tilt.roll=']) {
    assert.equal(readReading(bad), null, bad);
  }
  assert.equal(readReading('abcd2345 tilt.roll=7').values['tilt.roll'], 1); // clamped
  assert.ok(isId(randomCode()));
});

test('people are spread evenly over the roles', () => {
  const room = room2(Math.random);
  for (let n = 0; n < 6; n++) room.hear({ id: who(n), values: {} }, 0);
  assert.deepEqual(room.perRole(0), [3, 3]);
});

test('people on one role are averaged, and a role nobody sends to rests', () => {
  const room = room2();
  room.hear({ id: who(0), values: { 'tilt.roll': 0.2 } }, 0); // role 0
  room.hear({ id: who(1), values: { 'camera.amount1': 0.9 } }, 0); // role 1
  room.hear({ id: who(2), values: { 'tilt.roll': 0.6 } }, 0); // role 0 again (lowest count is role 0 after 1 each, ties take the first)
  const values = room.values(0);
  assert.ok(Math.abs(values[0] - 0.4) < 1e-9);
  assert.equal(values[1], 0.9);
  const empty = room2();
  empty.hear({ id: who(0), values: {} }, 0);
  assert.deepEqual(empty.values(0), [null, null]);
});

test('a still phone is kept by its keep-alive, a silent one leaves', () => {
  const room = room2();
  room.hear({ id: who(0), values: { 'tilt.roll': 0.5 } }, 0);
  room.hear({ id: who(0), values: {} }, 5000); // keep-alive with nothing new
  assert.equal(room.count(5000 + SETTINGS.SILENT_MS - 1), 1);
  assert.equal(room.values(5000)[0], 0.5); // still has its last value
  assert.equal(room.count(5000 + SETTINGS.SILENT_MS), 0);
  assert.equal(room.values(5000 + SETTINGS.SILENT_MS)[0], null);
});

test('someone who drops out gets the same role back, until forgotten', () => {
  const room = room2(Math.random);
  room.hear({ id: who(0), values: {} }, 0);
  const first = room.assignments(0)[who(0)];
  room.hear({ id: who(1), values: {} }, 0);
  assert.equal(room.hear({ id: who(0), values: {} }, SETTINGS.SILENT_MS * 5), 'joined');
  assert.equal(room.assignments(SETTINGS.SILENT_MS * 5)[who(0)], first);
  room.hear({ id: who(1), values: {} }, SETTINGS.REMEMBER_MS * 3);
  assert.equal(room.hear({ id: who(0), values: {} }, SETTINGS.REMEMBER_MS * 3), 'joined');
});

test('the room is capped, and removing a role moves its people', () => {
  const room = room2();
  for (let n = 0; n < SETTINGS.MAX_PEOPLE; n++) room.hear({ id: 'p' + String(n).padStart(7, '0'), values: {} }, 0);
  assert.equal(room.hear({ id: 'extra001', values: {} }, 0), null);
  room.setRoles([roles[0]], 0);
  assert.ok(Object.values(room.assignments(0)).every((r) => r === 0));
  assert.equal(createRoom().hear({ id: who(0), values: {} }, 0), null); // no roles yet
});
