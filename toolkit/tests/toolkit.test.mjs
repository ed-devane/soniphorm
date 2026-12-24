// Run from the soniphorm folder:  node --test toolkit/tests/*.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';
import { detect, missing } from '../capabilities.js';
import { axisValue } from '../sources/gamepad.js';
import { parseMessage } from '../sources/midi.js';
import { facing, headingDegrees, smoothDegrees, toSignal } from '../sources/compass.js';
import { metresFrom, zoneDistance, zoneState } from '../sources/gps.js';
import { createLooper, loopRange, parseLink } from '../sources/video.js';
import { createArm, measure } from '../sources/pose.js';
import { createPlayer, createTake, lockedLength, recorded, controlFor, speedFor } from '../sources/take.js';
import { customLayout, furthest, padStyle, standardLayout } from '../controls/padview.js';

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
import { createRouter, newRoute, isSwitch } from '../router.js';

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

import { noteAt, stepFor, between, createInstrument } from '../outputs/instrument.js';

test('voice notes go up the scale, and slide between steps', () => {
  assert.deepEqual([0, 1, 4, 5, -1].map((i) => noteAt(i)), [60, 62, 69, 72, 57]);
  assert.equal(noteAt(0.5, 'chromatic'), 60.5);
});

test('voice steps do not chatter on an edge, and a jump passes through each', () => {
  assert.equal(stepFor(0.5, 8, null), 4);
  assert.equal(stepFor(0.49, 8, 4), 4); // just under the edge
  assert.equal(stepFor(0.45, 8, 4), 3);
  assert.equal(stepFor(1, 8, 6), 7);
  assert.deepEqual(between(2, 5), [3, 4, 5]);
  assert.deepEqual(between(5, 3), [4, 3]);
});

test('voice plays both ways, and only while Open is open', () => {
  const played = [];
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: { ...param(), set value(v) { played.push(Math.round(v)); } }, connect: (to) => to, start() {}, stop() {} });
  const context = { currentTime: 0, createGain: node, createOscillator: node, createBiquadFilter: () => ({ ...node(), frequency: param() }) };
  const voice = createInstrument(() => context, () => node());
  const move = (v) => voice.set('voice.note', v, 'x', undefined, {});
  voice.sync([{ to: 'voice.note' }]);
  move(0); move(0.3);
  assert.equal(played.length, 2);
  move(0);
  assert.equal(played.length, 4);
  voice.sync([{ to: 'voice.note' }, { to: 'voice.open' }]);
  move(0.3);
  assert.equal(played.length, 4); // shut
  voice.set('voice.open', 1);
  move(0);
  assert.equal(played.length, 6);
});

test('notes never queue far into the future, however much a value jitters', () => {
  const starts = [];
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), connect: (to) => to, start: (t) => starts.push(t ?? 0), stop() {} });
  const context = { currentTime: 0, createGain: node, createOscillator: node, createBiquadFilter: node };
  const voice = createInstrument(() => context, () => node());
  voice.sync([{ to: 'voice.note' }]);
  for (let i = 0; i < 200; i++) voice.set('voice.note', i % 2, 'x', undefined, {});
  assert.ok(Math.max(...starts) < 0.35);
});

test('a take lists only what was actually seen', () => {
  const names = recorded([{ values: { 'leftArm.bend': 0, 'leftArm.tip': 0 }, events: {} }, { values: { 'leftArm.bend': 0.4, 'leftArm.tip': 0 }, events: { 'leftArm.flick': 0.5 } }]);
  assert.deepEqual([...names].sort(), ['leftArm.bend', 'leftArm.flick']);
});

test('a voice sends notes and controllers on its own channel', async () => {
  const sent = [];
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), connect: (to) => to, start() {}, stop() {} });
  const context = { currentTime: 0, createGain: node, createOscillator: node, createBiquadFilter: node };
  const midi = { note: (bytes) => sent.push(bytes), control: (...a) => sent.push(a) };
  const voice = createInstrument(() => context, () => node(), { number: 2, midi });
  voice.out = 'midi';
  voice.sync([{ to: 'voice2.note' }, { to: 'voice2.tone' }]);
  voice.set('voice2.note', 0, 'x', undefined, {});
  voice.set('voice2.note', 0.2, 'x', undefined, {});
  voice.set('voice2.tone', 0.5);
  await new Promise((done) => setTimeout(done, 20));
  voice.hush();
  assert.deepEqual(sent, [[1, 74, 0.5, false], [0x91, 62, 102], [0x81, 62, 0]]);
});

test('a route can listen to another signal than the one it was cabled from', () => {
  const got = [];
  const router = createRouter(() => 'value', (to, v) => got.push(v), undefined, () => 'loops.l1.leftArm.bend');
  router.setRoutes([{ from: 'camera.leftArm.bend', to: 'voice.note', min: 0, max: 1, invert: false, smooth: 0 }]);
  router.emit('camera.leftArm.bend', 0.2);
  router.emit('loops.l1.leftArm.bend', 0.7);
  assert.deepEqual(got, [0.7]);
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

test('USB MIDI out: a refused message is reported once, and later ones are still tried', async () => {
  let tries = 0;
  const output = { id: 'p2', name: 'Port', state: 'connected', send: () => { tries++; throw new Error('busy'); } };
  const relay = createRelay();
  const errors = [];
  relay.onUsbError = (text) => errors.push(text);
  relay.useUsb({ onstatechange: null }, output);
  relay.set('relay.note', 1, 'a', undefined, { note: 60, channel: 1 });
  relay.set('relay.note', 1, 'b', undefined, { note: 62, channel: 1 });
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(errors, ['busy']);
  assert.equal(tries, 2);
  relay.disconnectUsb();
});

test('video links are recognised', () => {
  for (const url of ['https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=3', 'youtu.be/aqz-KE-bpKQ', 'https://m.youtube.com/shorts/aqz-KE-bpKQ']) {
    assert.deepEqual(parseLink(url), { site: 'youtube', id: 'aqz-KE-bpKQ' });
  }
  assert.deepEqual(parseLink('https://www.instagram.com/reel/C1a_b-2/?igsh=x'), { site: 'instagram', id: 'C1a_b-2' });
  assert.deepEqual(parseLink('https://www.instagram.com/someone/p/C1a/'), { site: 'instagram', id: 'C1a' });
  assert.equal(parseLink('https://example.com/watch?v=aqz-KE-bpKQ'), null);
  assert.equal(parseLink(''), null);
});

test('a loop goes back to its start and says the picture jumped', () => {
  assert.deepEqual(loopRange(0.5, 0.2, 10), [2, 5]);
  let clock = 0;
  const seeks = [];
  const look = createLooper({ from: 0.2, to: 0.5 }, () => clock);
  const at = (time) => look(time, 10, (t) => seeks.push(t));
  assert.equal(at(3), false);
  assert.equal(at(5), true); // at the end: sent back
  clock = 400;
  assert.equal(at(2), true); // the frame after the jump
  assert.equal(at(2.1), false);
  assert.deepEqual(seeks, [2]);
});

// A standing figure with the left arm either hanging straight or folded up.
const figure = (elbow, wrist, shift = 0) => {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5 + shift, y: 0.1, z: 0 }));
  const put = (i, x, y) => { p[i] = { x: x + shift, y, z: 0 }; };
  put(11, 0.6, 0.3); put(12, 0.4, 0.3); put(23, 0.57, 0.6); put(24, 0.43, 0.6);
  put(13, ...elbow); put(15, ...wrist); put(16, 0.35, 0.55);
  return p;
};
const read = (p) => measure(p, p, 'left', 100, 100);

test('arm measures belong to the body, not the frame', () => {
  const hanging = read(figure([0.62, 0.45], [0.64, 0.6]));
  const moved = read(figure([0.62, 0.45], [0.64, 0.6], 0.2));
  for (const k of ['bend', 'raise', 'reach', 'across', 'up']) assert.ok(Math.abs(hanging[k] - moved[k]) < 1e-9, k);
  assert.ok(hanging.bend < 0.05 && hanging.raise < 0.1 && hanging.reach > 0.99);
  const out = read(figure([0.75, 0.3], [0.75, 0.15]));
  assert.ok(out.bend > 0.5 && out.raise > 0.4);
});

test('a bent arm thrown straight gives a snap and a flick', () => {
  const arm = createArm();
  arm(0, read(figure([0.75, 0.3], [0.62, 0.3])));
  arm(50, read(figure([0.75, 0.3], [0.62, 0.3])));
  const { events } = arm(100, read(figure([0.75, 0.3], [0.9, 0.3])));
  assert.ok(events.snap > 0.3 && events.flick > 0.3);
  assert.equal(arm(150, null), null);
});

test('a take loops at any speed without losing hits', () => {
  const take = createTake();
  [0, 100, 200, 300].forEach((at, i) => take.add(1000 + at, { n: i }));
  const made = take.finish();
  const step = createPlayer(made);
  assert.deepEqual(step(150).map((f) => f.n), [0, 1]);
  assert.deepEqual(step(200).map((f) => f.n), [2, 3, 0]); // round the end
  assert.deepEqual(createPlayer(made)(250).map((f) => f.n), [0, 1, 2]); // fast: none skipped
  assert.deepEqual([0, 0.25, 0.5, 0.75, 1].map(speedFor), [-4, -1, 0, 1, 4]);
  assert.deepEqual([-4, -1, 0, 1, 4].map(controlFor), [0, 0.25, 0.5, 0.75, 1]);
});

test('a loop can play part of a take, and the part can be slid along', () => {
  const take = createTake();
  [0, 100, 200, 300, 400, 500].forEach((at, i) => take.add(at, { n: i }));
  const step = createPlayer(take.finish());
  const n = (frames) => frames.map((f) => f.n);
  assert.deepEqual(n(step(0, 100, 200)), [1]); // starts at the selection
  assert.deepEqual(n(step(250, 100, 200)), [2, 1]); // round within it
  assert.deepEqual(n(step(100, 300, 200)), [3, 4]); // slid along: same place within it
  assert.deepEqual(n(step(-150, 300, 200)), [4, 3]); // and backwards
});

test('controllers: style by vendor, and finding the stick that moved', () => {
  assert.equal(padStyle('Wireless Controller (Vendor: 054c Product: 09cc)'), 'playstation');
  assert.equal(padStyle('Unknown Gamepad (Vendor: beef Product: 046d)'), 'plain');
  assert.equal(standardLayout('xbox').filter((i) => i.type === 'stick').length, 2);
  const before = new Map([['gamepad.axis1', 0.5], ['gamepad.axis2', 0.5]]);
  const now = new Map([['gamepad.axis1', 0.6], ['gamepad.axis2', 0]]);
  assert.deepEqual(furthest(before, now), ['gamepad.axis2', -1]);
  assert.equal(furthest(before, now, ['gamepad.axis2']), null);
  assert.equal(customLayout({ sticks: [{ ax: 'gamepad.axis1' }], buttons: ['gamepad.button1'], sliders: ['gamepad.axis5'] }).length, 3);
});

test('a locked loop takes a simple multiple of the first', () => {
  assert.equal(lockedLength(2100, 2000), 2000);
  assert.equal(lockedLength(900, 2000), 1000);
  assert.equal(lockedLength(5500, 2000), 6000);
  const take = createTake();
  [0, 100, 200].forEach((at, i) => take.add(at, { n: i }));
  const { frames } = take.finish();
  assert.deepEqual(createPlayer({ frames, length: 150 })(140).map((f) => f.n), [0, 1]); // shortened
  const long = createPlayer({ frames, length: 500 });
  assert.equal(long(450).length, 3);
  assert.deepEqual(long(60).map((f) => f.n), [0]); // rested, then round again
});

test('a loop plays backwards, round the start, and turns about mid way', () => {
  const take = createTake();
  [0, 100, 200, 300].forEach((at, i) => take.add(at, { n: i }));
  const step = createPlayer(take.finish()); // 333 ms long
  assert.deepEqual(step(-50).map((f) => f.n), [3]); // from the far end
  assert.deepEqual(step(-200).map((f) => f.n), [2, 1]);
  assert.deepEqual(step(150).map((f) => f.n), [1, 2]); // forwards again
});

test('a trigger with a very low threshold still lets go', () => {
  const sent = [];
  const router = createRouter(() => 'trigger', (to, v) => sent.push(v));
  router.setRoutes([{ ...newRoute('midi.cc1', 'loop.record'), threshold: 0.01 }]);
  [1, 0, 1, 0].forEach((v) => router.emit('midi.cc1', v));
  assert.deepEqual(sent, [1, 0, 1, 0]);
});

test('on/off signals are told apart from ones that vary', () => {
  for (const on of ['camera.zone3', 'camera.zones', 'keys.KeyA', 'midi.note60', 'gamepad.button2', 'camera.leftArm.flick']) assert.ok(isSwitch(on), on);
  for (const varies of ['keys.note', 'midi.cc7', 'camera.amount1', 'camera.leftArm.elbow', 'gamepad.axis1', 'mic.level']) assert.ok(!isSwitch(varies), varies);
});

test('a cable moved to another signal can be given what it last said', () => {
  const got = [];
  const router = createRouter(() => 'value', (to, v) => got.push(v));
  router.setRoutes([{ ...newRoute('fader.1', 'voice.note') }]);
  router.routes[0].from = 'fader.2';
  router.feed(router.routes[0], 0.25);
  router.emit('fader.1', 0.9);
  assert.deepEqual(got, [0.25]);
});
