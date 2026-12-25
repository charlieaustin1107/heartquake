# Heartquake

A grim, darkly funny real-time card battler for phones. You are a giant. So is the other one. Each of you has a
heart at your end of the field and two huge hands guarding it. You spend blood to raise fighters, they claim ground
hex by hex, sever the enemy's hands and tear out his heart.

**For adults (18+).** Heavy cartoon gore: blood sprays, bodies come apart, the ground stays stained all match. Gore
can be switched off under More (ash and sparks instead of blood, and bodies stay in one piece). The jokes stay.

Heartquake is an original game. Every giant, fighter, name, emblem, layout and sound was made for it.

## Playing

- **Goal.** Burst the enemy heart before yours bursts. Severing a hand cracks the ribs around that heart open.
- **Blood.** It fills by itself, up to 10. Every card costs some. Drag a card from your hand onto the field, or tap
  the card and then tap the ground. You can only raise fighters on ground you own; the ghost snaps to the nearest
  legal spot.
- **Spells work two ways.** Drop one on the enemy to hurt him, or drop it on one of your own fighters to power him
  up (the card tells you what that does while you aim).
- **Wrath.** Your giant's own attack fills slowly, and faster when your hands and heart are hit. When it is full,
  tap it and pick a spot.
- **It always ends.** At 2:00 blood comes twice as fast. At 3:00 the heartquake starts: both hearts bleed until one
  bursts.
- **Between battles.** Every battle pays gold and a coffin. Coffins hold copies of fighters; copies and gold level
  them up. Wins also tear out a heart, and hearts level up your giant. Pick 9 of the 30 cards for your warband and
  one of six giants, each with their own ground, hand attack and wrath.

### With a friend

1. Tap **Battle**, then **Friend**, then **Make a room**.
2. Send the link (or read out the 5-letter code). Opening the link puts your friend straight into the room.
3. When they are ready, start the battle. **Fair fight** puts everyone at level 9 with mods off.

**Team** makes a room for two against two, or co-op against two computers; empty seats are filled by computers.
**Same phone** lays the battle flat: one player at each end of the phone, the far end upside down.

Friend battles connect the two phones directly (WebRTC through PeerJS); the public PeerJS broker only introduces
them. Some locked-down networks block that; the game says so in plain words when it happens.

### Mod menu

More, then Mod menu: a clearly marked cheat screen. Faster blood, free cards, endless wrath, unkillable hands and
heart, gold, coffins, copies, max everything, any card's level, reset. Mods are ignored in fair fight battles.

## How it is built

A static website: `index.html` loads plain ES modules from `src/`. No build step, no server, no framework.
It runs from GitHub Pages or any static host. The build contract for all modules is `docs/BUILD.md`.

| Path | What it is |
|---|---|
| `src/sim/` | Rules data (`data.js`), the deterministic battle engine (`sim.js`: 20 steps a second, same commands give the same battle on every phone) and the computer players (`ai.js`) |
| `src/progress.js` | The save: gold, levels, coffins, trophies, settings, mods. Kept in the browser's local storage, on this phone only |
| `src/game/match.js` | The match loop: fixed steps, local plays, computer players, online lockstep through the host |
| `src/net/net.js` | Rooms over PeerJS: codes, links, seats, ready, rematch |
| `src/render/` | The 3D stage (three.js): arenas, giants, fighters, effects, card portraits |
| `src/audio/audio.js` | All sound, synthesised with Web Audio. There are no audio files |
| `src/main.js`, `src/ui/` | The app shell: menus, the battle HUD and touch input, the guided first battle |
| `assets/` | Home-screen icons and the web manifest |
| `vendor/` | three.js and PeerJS, checked in. Nothing is loaded from a CDN except two web fonts, which have fallbacks |

`src/main.js` loads the stage, match, net and sound modules with `import()` behind small adapters. If one is
missing or fails (no WebGL, say), the game still runs with a plain stand-in and logs one warning.

### Running it

Any static file server works, for example:

```sh
npx serve .          # or: python3 -m http.server
```

Then open the address it prints. Phones on the same Wi-Fi can open it by the computer's address. To put it on a
phone's home screen, use the browser's "Add to Home Screen".

`?room=ABCDE` joins a room on load. `?speed=4` runs offline battles four times faster (for testing).

### Tests

```sh
node --test                      # engine, computer players, progress, match loop and net code
node tools/play.cjs shots        # plays the game in a real browser at 390x844 and saves screenshots to ./shots
```

`tools/play.cjs` needs Playwright with Chromium. It types a name, plays the opening of the guided first battle,
fights a whole solo battle with taps and drags until a heart bursts, opens the coffin it won, visits every menu
screen, uses the mod menu and starts a same-phone battle. It exits with code 1 if the page logged any error or the
battle did not finish. Other tools in `tools/` render fighters, effects and sounds on their own.

## Licences of vendored libraries

- **three.js** (`vendor/three.min.js`): MIT licence, copyright three.js authors. See `vendor/three.LICENSE`.
- **PeerJS** (`vendor/peerjs.min.js`): MIT licence, copyright Michelle Bu and Eric Zhang. See `vendor/peerjs.LICENSE`.
- Fonts, loaded from Google Fonts with system fallbacks: **Pirata One** and **Barlow Condensed**, both under the
  SIL Open Font Licence 1.1.
