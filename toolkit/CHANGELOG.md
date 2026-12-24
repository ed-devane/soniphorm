# Toolkit changelog

## 2026-12-23

Not committed or pushed.

- Each Voice has an Octave setting, two down to two up.
- Loops and MIDI now carry on when the browser is behind another program or in a background tab (they are timed by a background worker).
- The MIDI out port is remembered and connected again when the page opens (not if you disconnected it). The line above the patch says where a Voice's MIDI is going.
- MIDI out no longer picks Windows' built-in synth by default when another port is there.
- Voices have three new sockets for playing the patch live: Note from and Range from move that cable to another movement (a button steps, a fader or stick sweeps), and Steps sets how many notes Note is split into.
- Pausing a loop now quietens only the Voices it feeds, not all of them.
- A line above the patch says why each Voice is or isn't sounding.
- Fixed: a Voice could stay silent after re-recording a loop. A socket fed by a limb the new loop didn't have kept the old value (often Loudness at nothing); it now goes back to its normal setting.
- Body loops: two faders under each. Speed now runs both ways, stopped in the middle and normal speed by default (it replaces the Reverse button; mapped speed and reverse controls still work). Part picks a start and end, and dragging between them slides the selection along at the same length.
- Game controller drawing: what a control is patched to now shows when you point at it, not under every control, so names no longer overlap. The thick outline still marks patched controls.
- **Voice** (new output): one sound with sockets for Note, Range, Tone, Length, Loudness and Open. Note splits a movement into steps (2 to 24, pentatonic, major, minor or all notes) and plays each one crossed, both ways, rolling a fast move; or glides. Range shifts the notes an octave either way; Open lets it sound only past a point. The Tone and Play note outputs are still there.
- **Up to four voices** (+ Voice), each with its own sound and MIDI channel. **From**: the live body or a loop; the same cables play either. **Out**: here, MIDI or both (notes, and CC 102 range, 74 tone, 103 length, 11 loudness). **Map** sends one controller only, with a slider, for MIDI mapping. Glide goes out over MIDI as steps. New `controls/voicebar.js`.
- "USB MIDI out" in the menu is now "MIDI out", with a line about loopMIDI.
- Later cache-busting: `app.js`, `router.js`, `relay.js`, `instrument.js`, `voicebar.js`, `patcher.js`, `style.css` at `?v=97`. MIDI checked against a stand-in port, not Ableton.
- **Sound** (test tone) and the 16 **Play note** outputs are gone from the patch. The Voice has a **Strike** socket instead: each cable plays its own note, and All zones gives each zone one. Old routes are converted (tone pitch to Note on glide, brightness to Tone, notes to Strike). `outputs/synth.js` is still used by the room screen. `?v=98`.
- Fixed: several cables into Note queued notes ever further into the future, so the Voice fell silent. The queue is now capped at 0.3 s, and a new cable into Note, Range, Tone, Length or Loudness replaces the old one. `?v=99`.
- A loop shows only what it holds: the limbs tracked and seen while recording are drawn (with the trunk), and the patch lists only movements and hits that have data. `?v=100`.
- Tested with faders in hidden Chrome. Not tested: body movement, sound by ear, phones.
- Cache-busting: `app.js?v=96`, `patcher.js?v=96`, `instrument.js?v=96`.

## 2026-12-22

Not committed or pushed.

### Video sources for the camera grid
- **Picture from**: camera, video file, YouTube or Instagram link, or another tab. New `sources/video.js` and `controls/picture.js`.
- Loop from/to and play/pause for files and YouTube. The jump back is not counted as movement.
- Links: the player is shown under the grid and captured from the toolkit's own tab (Element Capture, so the grid is not in the picture). Chrome and Edge on a computer only. Crop button: shows the whole picture, drag one box, it crops on release (every source). Whole picture undoes it. The picture is drawn on the canvas (link players are scaled instead), and on screens 900 px and wider it can be wider than its card. Choosing a source or pasting a link starts it.
- The source choice is not saved. Loop points and the last link are.
- Tested in hidden Chrome: video file works; a YouTube link works when started first. Started after a video file, the capture sent no picture (now gives up with a message). Not known whether that happens in a normal window.
- Cropping tested on a video file and a YouTube link in hidden Chrome. Not tested: a real camera since the picture moved to the canvas, Instagram, another tab, loop sliders, phones, the room phone page.
- Cache-busting: `app.js?v=55`, `style.css?v=55`, `camera.js?v=55` (also in `room/phone.js`).

### Body tracking
- **Fire on: Body**: left and right arm, left and right leg, head, each with continuous signals and hits (MediaPipe Pose, "full" model, one person). Measured against the body, so position in the frame doesn't matter. New `sources/pose.js`; `router.js` treats body hits like pad strikes (strength becomes velocity).
- Trial page `pose-test.html` for one arm with live readouts.
- Tested on a moving photo in hidden Chrome (tracking, skeleton, patch list). Not tested: playing notes from body hits, legs and head on real movement, phones.
- `app.js?v=61`, `camera.js?v=61`, `router.js?v=61`.
- Joint angles at all three joints of each limb (shoulder, elbow, wrist; hip, knee, ankle). Body adds no routes by itself.
- **Linked routes** (any input): Settings, Link to, then Only while, Scale, or Shift. In `router.js`. Unit tested; not tried by playing.
- Latest cache-busting: `app.js?v=65`, `router.js?v=65`, `camera.js?v=64`, `pose.js?v=64`.
- **Body loop**: Hide video, Record, loop at a quarter to four times; `Dancer loop: speed` patch target. New `sources/take.js`. Takes are not saved. Each panel can Reverse; `loop.record`, `loop.reverse*` and `loop.speed*` can be patched from MIDI.
- **Game controller**: reads the controller last touched (not just the first listed), up to 10 axes and 24 buttons, and says what is moving. Tested with a made-up controller only.
- Cache-busting now `app.js?v=68`, `camera.js?v=68`, `gamepad.js?v=68`.
- **Controller drawing** (`controls/padview.js`): live, tap a control to add a route, and a one-time set-up for pads with no standard layout (remembered by name). Cross pads on a hat axis become four signals. Tested with a made-up pad only. `app.js?v=71`.
- **Four loops** (`controls/loops.js`, `sources/figure.js`): replaces the single body loop. Each take keeps small JPEG copies of the picture (480 px, up to 60 s), has its own signals (`loops.l1.*`), speed, video switch; Lock to first, Restart all, full screen of recorded loops only. Takes are not saved. Tested with a moving photo in hidden Chrome. `app.js?v=82`.
- **Column patcher** (`controls/patcher.js`): the patch as inputs, outputs and cables; tap or (mouse) drag to connect; one settings panel per cable, including links. Nodes/List switch, same routes. Tested in hidden Chrome at desktop and phone width. `app.js?v=85`.
- **Vision** (was Camera grid): Paper tags is now a Fire on choice inside it, so tags work from any picture source and crop; the Paper tags card is gone. Loop targets show only with Vision on or a loop recorded; New patch in the menu; top bar fixed. `app.js?v=90`.
- **QWERTY** (`controls/qwerty.js`): Keyboard card switches between Piano and the computer keyboard, offered only with a mouse/trackpad or after a physical key is typed. Each key used becomes a signal. `app.js?v=91`.

- **Link removed**: no second-signal Only while / Scale / Shift, in either view or the router; saved links are dropped. `app.js?v=92`.

- Threshold, smoothing and direction are offered only for signals that vary (`isSwitch` in router.js). `app.js?v=93`.

- No dots on cables: an underlined name at either end opens its settings; panel only where there is something to set. Play note routes can choose their note (`route.plays`). `app.js?v=94`.

- A record button and a `loop.recordN` target for each loop (old `loop.record` becomes loop 1). `app.js?v=95`.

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
