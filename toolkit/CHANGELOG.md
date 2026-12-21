# Toolkit changelog

## 2026-12-21

Nothing from this session is committed or pushed. Nothing has been tried on a real phone, controller or MIDI device. Tested in desktop Chrome only (with a faked GPS position) and with Node unit tests.

### Rooms (new, `toolkit/room/`)
Many phones join one screen by QR code. Each person gets a role (a colour on their phone). The screen averages the people on each role and routes the result with the toolkit's own `router.js` and outputs.
- `room.html` + `screen.js`: the screen. Makes a random code and QR code, lists roles (phone signal and screen action), starts the room, can republish on the old channel.
- `join.html` + `phone.js`: the phone. Starts tilt, starts the camera only if its role needs it, sends only its role's signal.
- `config.js`, `message.js`, `people.js`, `link.js`: settings, message format (`id name=value`), who has joined and role handing-out (ported from Tilt Together's `room.js`), and the MQTT link.
- Topics: `soniphorm/toolkit/room/<code>/in` and `/out`. "Send on the channel" republishes in the old `{name, value}` and `{midi}` format on `soniphorm/toolkit/<code>`, so `receive.html` and Centipede are unaffected.
- Camera is shared as numbers only (movement per zone), never video. One role is one signal, so one phone covers one zone.
- Presence: 1 s keep-alive, silent 6 s means gone, same role back within 10 min, max 60 people.
- Tests: `room/tests/room.test.mjs`. Notes: `room/NOTES.md`.
- Not linked from the toolkit page yet.

### New inputs (main toolkit page)
- **Device detection** (`capabilities.js`): cards and menu items marked `data-needs` are hidden when the browser lacks the feature. On iPhone browsers other than Bluefy, the Bluetooth MIDI button and MIDI in card are greyed with "needs Bluefy". Checks features, not device names.
- **Game controller** (`sources/gamepad.js`): 4 stick axes, 16 buttons, with a Learn button that adds a route for the next control moved.
- **MIDI in** (`sources/midi.js`): controllers, notes and pitch bend by USB or Bluetooth, signals appear as heard, Learn button.
- **XY pad** (`sources/touch.js`): up to 5 fingers, each with across, up and down. Starter patch plays pitch and brightness. Lifting the last finger quiets the tone.
- **GPS zones** (`sources/gps.js`, `controls/gpsmap.js`): up to 6 named circles, each giving "inside" and "distance". Edge hysteresis of 20%. Plain canvas map, no map library. Zones are saved on the device only, not in patches.
- **Compass** (`sources/compass.js`, part of the GPS card): heading (jumps at zero), facing zero (no jump), and a "Zero compass here" button.
- Cache-busting: new files and `app.js` bumped (`app.js?v=33`, new sources `?v=30` to `?v=32`), `style.css?v=34` in `index.html`, `receive.html` and `room/room.html`.
- Tests: `tests/toolkit.test.mjs` (7 passing).

### Paper tags (added later 2026-12-21)
- **Paper tags card** (`sources/tags.js`, `tags/`): the camera finds printed ArUco tags (same `ARUCO_5X5_1000` as Centipede; reader and js-aruco2 copied from `PlayfulSystems/docs/camera`). Pick up to 8 ids (0 to 399). Each gives seen, across, up, turn (0.5 upright, jumps at the ends) and size. A tag unseen for 350 ms goes quiet. Starter patch: across to pitch, up to brightness. Ids are saved in the patch.
- **`tags.html`**: printable sheet, any ids, any size in mm, Save PNG per tag.
- Own camera (back one), so don't run it with the Camera grid at once. Not in rooms yet.
- Tests: 10 in `tests/toolkit.test.mjs` (includes drawing a tag and reading it back). Browser: card and print page load with no errors; camera reading not tried on a real phone.
- Cache-busting: `app.js?v=36`. Mirror checkbox flips the picture, across and turn, saved in the patch.

### XY pad segments (added later 2026-12-21)
- Across and Down 1 to 4 split the pad into segments (drum pad). Each gives a gate (`touch.zoneN`), a live height (`touch.amountN`) and an "All segments" signal that plays a note in each, like the camera's "All zones". Auto-patched to the phone's notes when you first split it.
- Several fingers play at once. Sliding from one segment into another ends the first and strikes the second. A second finger entering a held segment doesn't re-strike it.
- "Harder higher up" (global, saved): the strike's strength is the height in the segment, minimum 0.1. Off means full strength. The strength reaches the sound (loudness) and MIDI (velocity 1 to 127) as `route.velocity`. Other inputs still send MIDI velocity 100.
- `router.js` now spreads `touch.zones` as well as `camera.zones`, and a struck segment fires at any strength (ignores the route threshold). `room/screen.js` shares the router, synth and relay, so those got the same version bumps.
- With segments the pad gives only segment signals (no finger across/up/down), so a drum pad never also plays a gliding tone. No segments gives the continuous finger signals as before. The starter patch follows. Default is no segments.
- Segment readout is on the pad itself: each segment fills from the bottom with its live height and gets a heavier border while held. No meter bars with segments.
- Cache-busting: `app.js?v=44`, `style.css?v=37`.

### Compass on the GPS map (added later 2026-12-21)
- A small dial in the map's top-right corner (N, E, S, W; needle points the way the phone faces), shown whenever the compass has a reading, also before the first GPS fix. The line out from your dot now uses the true heading too (before it was counted from the zero you set). The `gps.heading` signal still counts from zero.
- Not tried with a real compass. 19 tests pass. Tried in desktop Chrome with simulated touches only.

### Fewer bars (later 2026-12-21)
- Meter bars cut to a minimum: GPS shows 3 (west to east, south to north, distance), game controller shows the 4 sticks (no button bars), Paper tags shows none (the picture outlines seen tags), XY segments show on the pad. Signals are all still in the patch picker.

### Real map option on the GPS card (later 2026-12-21)
- **Satellite map** tickbox (off by default, saved): off is the offline diagram, on is Esri World Imagery. Street map (OpenStreetMap) is built in `realmap.js` but has no control. Leaflet 1.9.4 is loaded from cdnjs and the tiles come from the internet, only once a real map is chosen and there is a position. Shows you (dark dot, white ring), each zone as a circle (fills when you are inside), the area square, and the compass dial. Failure to load falls back to the diagram with a note.
- Press and hold (right-click on desktop) on the map to put a zone there. Zones can't be dragged yet. Name and size are edited in the zones list as before.
- Centres on the first fix, or again after "Centre here". Doesn't follow you, so panning isn't fought. Uses current Esri imagery, not the dated Wayback tiles from Carrickfin (those were picked for the tide).
- New: `controls/realmap.js`. `sources/gps.js` gains `addZoneAt` and a `centre`, `hereLL` in `view()`.

### Header (later 2026-12-21)
- Sound on/off moved from the header into the top of the menu, so the header shows the logo and the Toolkit title on phones too (the title used to be hidden under 600 px). The sound shape row is now called Tone. `app.js?v=45`, `style.css?v=39`.

### USB MIDI out (later 2026-12-21)
- Menu: **USB MIDI out: connect**. Lists the MIDI outputs the browser can see (Web MIDI) and sends the patch's MIDI notes (with velocity) and controllers to the chosen one, as well as to the relay and Bluetooth. If there is one output it is used straight away, if several a Port picker appears. Note-offs go out on disconnect.
- Aimed at Android: plug the phone into a computer, choose MIDI in the USB notification, connect. The computer should see the phone as a class-compliant MIDI device, so a DAW needs no loopMIDI and no internet. **Not tried on a real phone.** Whether Chrome on Android lists the phone's own USB port as a Web MIDI output is the open question.
- Hidden on browsers with no Web MIDI (same `data-needs="midi"` as MIDI in). Only MIDI targets are sent, not the generic A to D values.
- `app.js?v=46`, `outputs/relay.js?v=46`, `style.css?v=39`. Test added (14 passing).

### Files changed
`app.js`, `index.html`, `receive.html`, `style.css`, `sources/gps.js`.
New: `capabilities.js`, `controls/gpsmap.js`, `sources/gamepad.js`, `sources/midi.js`, `sources/touch.js`, `sources/compass.js`, `tests/`, `room/`.

### Still to check on real devices
- Does Bluefy expose Bluetooth MIDI and Web MIDI, and show those cards?
- Gamepad: try your son's controllers. One that reports as a keyboard won't be seen by Learn.
- Compass on Android (absolute heading) and iPhone (`webkitCompassHeading`).
- Rooms on real phones over https, including camera roles.

### Known gaps
- `room/phone.js` asks for the wake lock once. Tilt Together's `wake.js` re-requests it when the tab comes back, and that should be ported.
- A room camera role covers one zone. An all-zones role (a phone sending its whole grid) is not built.
- Camera mode and grid size are fixed in `room/config.js`.
- Room roles have no per-role smoothing, range or MIDI note settings yet.

### Next, in agreed order
1. ~~ArUco tags~~ done, see above (try on a phone, then maybe a room role).
2. Data feeds: paste a URL, pick fields, scale to 0 to 1. Test CORS on the real targets first (Dublin Bikes). Feeds with API keys are single-user only, not allowed in rooms.
3. Body pose (MediaPipe, shares loading with `hands.js`).
4. WebHID for the SpaceMouse (optional, desktop and Android Chrome only).
5. Shaping fields (curve, quantise, probability, hold) and a `router.listen` hook, held until rooms have been used on real phones.

Dropped: mic percussive features (existing mic is good enough).
