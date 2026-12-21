# Toolkit rooms: notes

Many phones join one screen by QR code. Each person gets a role (a colour on their phone).
The screen averages the people on each role and routes the result with the toolkit's own
`router.js` and outputs. Nothing in the existing toolkit page or topics was changed.

- Screen: `toolkit/room/room.html`. Phones: `join.html?r=<code>` (the QR code).
- Not yet linked from the toolkit page.

## Files
| File | Job |
|---|---|
| `config.js` | All settings, colours, the list of signals phones can send, default roles |
| `message.js` | The phone's text message: `id name=value ...`, values 0 to 1 |
| `people.js` | Who is here, role handing-out, rejoin, average per role (ported from Tilt Together `room.js`) |
| `link.js` | MQTT link. `soniphorm/toolkit/room/<code>/in` (phones) and `/out` (screen) |
| `screen.js`, `phone.js` | The two pages |
| `tests/room.test.mjs` | `node --test toolkit/room/tests/*.test.mjs` |

## How it behaves
- A role = one signal the phone sends + one target the screen does. Edited on the screen.
- A phone sends only its role's signal, so a camera phone sends numbers, never the picture.
- Phones send at most 10/s, only on change (0.005), plus a 1 s keep-alive, because toolkit
  tilt only emits while moving.
- Silent 6 s = gone. Same role back within 10 min. Max 60.
- Sources are the toolkit's own (`tilt.js`, `camera.js`), unchanged.
- "Send on the channel" publishes in the old `{name, value}` / `{midi}` format on
  `soniphorm/toolkit/<code>`, so `receive.html` and Centipede still work.
- Cache-busting: room files use `?v=1`; shared toolkit files stay `?v=29`. Bump when changed.

## Not done yet
- A camera role covers one zone. An "all zones" role (a phone sending its whole grid) is next.
- Camera mode (movement/colour/finger) and grid size are fixed in `config.js`.
- Not tried on real phones. The page needs https.
