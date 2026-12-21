// Run from the soniphorm folder:  node --test toolkit/tests/*.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';
import { detect, missing } from '../capabilities.js';
import { axisValue } from '../sources/gamepad.js';
import { parseMessage } from '../sources/midi.js';
import { facing, headingDegrees, smoothDegrees, toSignal } from '../sources/compass.js';
import { metresFrom, zoneDistance, zoneState } from '../sources/gps.js';

const desktop = { navigator: { userAgent: 'Chrome', platform: 'Win32', requestMIDIAccess() {}, bluetooth: {}, getGamepads() {} } };
const iphone = { navigator: { userAgent: 'iPhone Safari', platform: 'iPhone', getGamepads() {} } };
const bluefy = { navigator: { userAgent: 'iPhone Bluefy', platform: 'iPhone', bluetooth: {}, requestMIDIAccess() {} } };

test('capabilities are read from the features, not the device name', () => {
  assert.deepEqual([detect(desktop).midi, detect(desktop).bluetooth, detect(desktop).hid], [true, true, false]);
  assert.equal(detect(iphone).ios, true);
  assert.equal(detect(iphone).midi, false);
  assert.equal(detect(bluefy).midi, true); // whatever it is called, if it can, it is shown
});

test('iPhone Safari is told to use Bluefy; others are just hidden', () => {
  assert.equal(missing('midi', detect(desktop)), null);
  assert.match(missing('midi', detect(iphone)).text, /Bluefy/);
  assert.equal(missing('bluetooth', detect(iphone)).show, true);
  assert.equal(missing('vibrate', detect(iphone)).show, false); // Bluefy wouldn't help there
  assert.equal(missing('midi', detect({ navigator: { userAgent: 'Firefox' } })).show, false);
});

test('stick values: middle is steady, ends reach 0 and 1', () => {
  assert.equal(axisValue(0.05), 0.5);
  assert.equal(axisValue(-1), 0);
  assert.equal(axisValue(1), 1);
  assert.ok(Math.abs(axisValue(0.5) - 0.75) < 1e-9);
});

test('MIDI messages become signals from 0 to 1', () => {
  assert.deepEqual(parseMessage([0xb0, 20, 127]), { id: 'midi.cc20', value: 1 });
  assert.deepEqual(parseMessage([0x91, 60, 0]), { id: 'midi.note60', value: 0 });
  assert.deepEqual(parseMessage([0x90, 60, 127]), { id: 'midi.note60', value: 1 });
  assert.deepEqual(parseMessage([0x80, 60, 64]), { id: 'midi.note60', value: 0 });
  assert.equal(parseMessage([0xe0, 127, 127]).value, 1);
  assert.equal(parseMessage([0xf8]), null); // clock
  assert.equal(parseMessage([0xc0, 5]), null); // program change isn't used
});

test('compass: iPhone and Android readings, and the way round zero', () => {
  assert.equal(headingDegrees({ webkitCompassHeading: 90 }), 90);
  assert.equal(headingDegrees({ absolute: true, alpha: 90 }), 270);
  assert.equal(headingDegrees({ absolute: false, alpha: 90 }), null); // a relative angle is not a compass
  assert.equal(headingDegrees({ absolute: true, alpha: null }), null);
  assert.equal(toSignal(90, 0), 0.25);
  assert.equal(toSignal(10, 350), 20 / 360);
  assert.equal(toSignal(350, 10), 340 / 360);
  assert.ok(Math.abs(facing(0, 0) - 1) < 1e-9 && Math.abs(facing(180, 0)) < 1e-9);
  assert.ok(Math.abs(facing(359, 0) - facing(1, 0)) < 1e-9); // no jump at zero
});

test('smoothing a heading goes the short way round', () => {
  assert.ok(Math.abs(smoothDegrees(350, 10, 0.5) - 0) < 1e-9);
  assert.ok(Math.abs(smoothDegrees(10, 350, 0.5) - 0) < 1e-9);
  assert.equal(smoothDegrees(0, 90, 1), 90);
});

test('zones: leaving takes a fifth further than entering, and distance is 0 to 1', () => {
  assert.equal(zoneState(false, 10, 10), true);
  assert.equal(zoneState(false, 10.5, 10), false);
  assert.equal(zoneState(true, 11.5, 10), true); // wobbling at the edge stays inside
  assert.equal(zoneState(true, 12.5, 10), false);
  assert.equal(zoneDistance(0, 10), 0);
  assert.equal(zoneDistance(20, 10), 0.5);
  assert.equal(zoneDistance(400, 10), 1);
  const [east, north] = metresFrom({ latitude: 53, longitude: -6 }, { latitude: 53.0001, longitude: -6 });
  assert.ok(Math.abs(east) < 1e-6 && Math.abs(north - 11.119) < 0.01);
});

import { parseIds, tagValues } from '../sources/tags.js';
import { createTagReader, tagBits } from '../tags/tagReader.js';

test('tag ids: ranges and lists, no repeats, nothing past 399, at most 8', () => {
  assert.deepEqual(parseIds('0-3, 7'), [0, 1, 2, 3, 7]);
  assert.deepEqual(parseIds('5, 5, x, 400, 399'), [5, 399]);
  assert.equal(parseIds('0-50').length, 8);
});

test('tag values: 0 to 1, turn 0.5 is upright, size grows as it nears', () => {
  const v = tagValues({ x: 0.25, y: 0.25, rot: 0, px: 100 }, 1000);
  assert.deepEqual([v.across, v.up, v.turn], [0.25, 0.75, 0.5]);
  assert.ok(tagValues({ x: 0, y: 0, rot: 0, px: 300 }, 1000).size < 1);
  assert.equal(tagValues({ x: 0, y: 0, rot: 0, px: 900 }, 1000).size, 1);
});

test('a drawn tag is read back with its id and place', () => {
  const W = 320, H = 240, cell = 20, left = 100, top = 60;
  const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const paint = (x, y, on) => { for (let j = 0; j < cell; j++) for (let i = 0; i < cell; i++) {
    const p = ((top + y * cell + j) * W + left + x * cell + i) * 4;
    rgba[p] = rgba[p + 1] = rgba[p + 2] = on ? 255 : 0;
  } };
  const bits = tagBits(5);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) paint(x, y, x > 0 && x < 6 && y > 0 && y < 6 && bits[y - 1][x - 1]);
  const found = createTagReader()(W, H, rgba);
  assert.equal(found.length, 1);
  assert.equal(found[0].id, 5);
  assert.ok(Math.abs(found[0].x - (left + 70) / W) < 0.02 && Math.abs(found[0].y - (top + 70) / H) < 0.02);
});

test('tag values mirrored: across flips and turn runs the other way', () => {
  const v = tagValues({ x: 0.25, y: 0.5, rot: 90, px: 100 }, 1000, true);
  assert.equal(v.across, 0.75);
  assert.equal(v.turn, 0.25);
});

import { cellOf, heightIn, strength } from '../sources/touch.js';
import { createRouter } from '../router.js';

test('pad segments: which cell, how high in it, how hard', () => {
  assert.equal(cellOf(0.1, 0.9, 2, 2), 0); // top left is segment 1
  assert.equal(cellOf(0.9, 0.1, 2, 2), 3);
  assert.equal(cellOf(1, 1, 4, 4), 3);
  assert.ok(Math.abs(heightIn(0.75, 2) - 0.5) < 1e-9); // half way up the top segment
  assert.equal(heightIn(1, 2), 1);
  assert.equal(strength(0.02, true), 0.1);
  assert.equal(strength(0.3, false), 1);
});

test('a struck segment fires at any strength and carries it as velocity; "All segments" spreads', () => {
  const got = [];
  const router = createRouter(() => 'trigger', (to, v, from, note, route) => got.push([to, v, route.velocity]), (r, n) => ({ ...r, to: 'synth.note' + n }));
  router.setRoutes([{ from: 'touch.zones', to: 'synth.notes', min: 0, max: 1, invert: false, smooth: 0, threshold: 0.5 }]);
  router.emit('touch.zone3', 0.2);
  router.emit('touch.zone3', 0);
  assert.deepEqual(got, [['synth.note3', 1, 0.2], ['synth.note3', 0, undefined]]);
});

import { createRelay } from '../outputs/relay.js';

test('USB MIDI out: notes and controllers go to the chosen port, with velocity; values do not', async () => {
  const sent = [];
  const output = { id: 'p1', name: 'Android USB Peripheral Port', state: 'connected', send: (bytes) => sent.push([...bytes]) };
  const access = { onstatechange: null };
  const relay = createRelay();
  relay.useUsb(access, output);
  assert.equal(relay.usb, 'Android USB Peripheral Port');
  relay.set('relay.note', 1, 'touch.zone1', undefined, { note: 60, channel: 1, velocity: 0.5 });
  relay.set('relay.cc', 0.5, 'tilt.roll', undefined, { cc: 20, channel: 1 });
  relay.set('relay.valueA', 0.7, 'tilt.pitch', undefined, {});
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(sent, [[0x90, 60, 64], [0xb0, 20, 64]]);
  relay.disconnectUsb(); // ends the note that is still on
  assert.deepEqual(sent.at(-1), [0x80, 60, 0]);
  assert.equal(relay.usb, '');
});
