# Heartquake: build contract

Heartquake is an ORIGINAL grim dark-fantasy real-time card battler for phones (18+, gory, darkly funny).
It is a static website (GitHub Pages, no server, no build step): `index.html` loads plain ES modules from `src/`.
Players are living giants. Their two hands guard the field, their heart is the goal. Fighters are raised with blood.
Never imitate another game's characters, layout, names, emblems or art. Everything here is our own design.

Rules data and the battle engine are DONE and tested: `src/sim/data.js`, `src/sim/sim.js`, `src/sim/ai.js`, `src/progress.js`
(`node --test`). Read them; do not change game rules unless you find a real bug (then fix it and add a test).
The engine must stay deterministic (see the header of sim.js).

## Field and units (from the engine)
- Field: x 0..14, y 0..26 paces. Side 0's heart is near y=1.9, side 1's near y=24.1. A rock sits at (7,13) r 1.35.
- Ground: 128 hexes (`HEXES`, `S.own[i]` = 0 neutral, 1 side 0, 2 side 1). You deploy only on ground you own.
- `S.units[]`: id, card, p (player), side, x, y, px, py (previous step: interpolate), z (0 ground..1 flying), fx, fy (facing),
  hp, max, r, fly, struct, dep (>0: still arriving), stun, ice, burn, blaze, haste, slow, root, shield, huge, rage, gone
  (underground: hide), moving, wind (>0: attack wind-up), at (tick the attack started), hurt (tick last hit), giant, slot, skin, linkT.
  Special cards are `hand` and `heart` (struct). Coffinguard `a` = lid hits left; Gallowstrider `a` = stilt chops left;
  Scorchlight (a,b) = beam direction; Gorewheel `a` = roll charge; Mortarback `b` > S.t = clamped shut.
- `S.proj[]`: card, giant, x, y, px, py, sx, sy, tx, ty, lob, high, back. `S.zones[]`: kind (fire, gunk, hole, erupt, wave,
  storm, star, tunnel, trail), x, y, rad, born, end, side. `S.drop` (ossuary heart), `S.horn`, `S.tide`.
- `S.events` (filled by every `step`): spawn, play, spell, wrath, hit, block, chop, boom{kind}, zap{pts}, shoot, reflect,
  shard, heal, skin, rise, die, flip, phase, arena, grab, swing, lunge, dig, tunnel, rage, bolt. Read sim.js for fields.
- 20 steps a second. Times in events are step counts.

## View
The local player always looks from their own end: their heart at the bottom of the screen, the enemy giant looming at the top.
World space: `X = x - 7`, `Z = 13 - y`, `Y` up, 1 pace = 1 unit. For a side-1 viewer the whole field group is turned 180 degrees.
Portrait phones first (390x844); must also look right on desktop (letterboxed portrait field with atmosphere around it).

## Art direction (the owner's words: clean, realistic, impressive, manly, grim, lots of blood, unhinged but cool, no slop)
- CLARITY FIRST. A player must read the fight at a glance on a phone. The first concept image failed here: it was noisy,
  over-glowing and crowded. So: a calm, dark, low-contrast ground; fighters lit brighter than the ground with one clear warm key
  light, soft shadows and a cool rim light; no speckle or glitter noise on materials; glow only where it means something.
- Team reading: every fighter stands on a thin ring in their team colour (you: ember orange `#ff7a2a`, enemy: cold blue `#3fa9ff`,
  team-mate: amber `#ffc24a`), carries cloth or paint accents in it, and has a small health bar in it. Never rely on glow alone.
- Ground ownership: restrained. Each giant's ground has its own material character (scorched basalt, wet tide-stone, grave moss,
  forge plate, fog-pale bone dust, storm-glass), shown by surface and a soft tint, plus a thin bright line along the front.
- Realistic materials and proportions: steel, iron, leather, cloth, bone, skin, wood, rope, wet blood. Smooth shading with
  bevels and hard creases where real objects have them. Fighters are heroic (about 5 heads tall, big hands and weapons so they
  read small). Faces carry the humour: mad eyes, bad teeth, grins. Brutal and masculine. Nothing cute.
- Blood: wounds spray dark red, bodies come apart, decals stay on the ground all match and dry darker. Gore can be switched off
  (`gore: false` replaces blood with ash and sparks and removes dismemberment).
- Motion: every fighter has weight. Walk cycles with foot plants, hip and shoulder counter-rotation, cloth and weapon lag;
  wind-up, strike and follow-through on attacks; flinches; staggered stuns; distinct deaths. Nothing slides or pops.
- Performance: phones. Merge static meshes per moving part, share materials and geometries, pool effects, no per-frame
  allocation, device pixel ratio capped at 2, adaptive quality (shadows, bloom, pixel ratio) from measured frame time.

## Modules and who owns them
`THREE` comes only from `vendor/three.min.js` (r188 core plus mergeGeometries, mergeVertices, toCreasedNormals,
RoundedBoxGeometry, RoomEnvironment, EffectComposer, RenderPass, UnrealBloomPass, ShaderPass, OutputPass, SimplexNoise).
`Peer` comes from `vendor/peerjs.min.js`. No other dependencies, no CDN scripts.

### src/render/kit.js (model kit)
Shared materials (`MAT.steel`, `.iron`, `.leather`, `.cloth(team)`, `.skin(tone)`, `.bone`, `.wood`, `.blood`, `.glow(color)` ...),
team colours `TEAM = { me, foe, ally }`, shape helpers, `bake(group)` (merge static meshes per material),
a humanoid `Rig` with parametric proportions and joints (hips, spine, chest, neck, head, jaw, shoulders, elbows, hands, legs,
knees, feet, sockets for weapon and shield) and an animation library driven by time and state, a face builder (eyes that look
around and blink, brows, jaw, teeth, tongue), and `makeEnv(renderer)` for image-based lighting.
Every fighter is an ACTOR:
```js
{ root: THREE.Group,          // origin at the feet, facing +Z, sized in paces
  radius, height,             // for rings, bars and effects
  update(st), death(k, st) }  // k: 0..1 over the death; the stage removes the actor afterwards
// st: { t, dt,               seconds
//       speed,               paces per second right now
//       moving, attack,      attack: seconds since the current attack began (or -1), attackDur: seconds
//       hurt,                seconds since last hit (or 9)
//       stunned, frozen, burning, raging, hasted, slowed, rooted, shielded, huge,
//       spawn,               0..1 while arriving (rise out of a pool of blood), 1 after
//       z,                   0 ground..1 flying
//       u, S }               the raw unit and sim state for card-specific animation
```
Also `tools/model-viewer.html` + `tools/shot.cjs`: render any actor in any animation state to a PNG contact sheet.

### src/render/units-a.js, units-b.js, units-c.js (fighters)
Each exports `export const UNITS = { cardId: ctx => actor }` where `ctx = { team: 'me'|'foe'|'ally', gore }`.
- units-a: scabs, hound, corpselight, coffin, splinter, crows, thief, digger, chain, gorewheel, drummer, brothers
- units-b: bloat, obsidian, hivemaw, mortar, voidpriest, gallows, wyrm, hulk, surgeon, and tokens bolter, kevin, hornet
- units-c: buildings geyser, bonepit, scorch; tokens maniac, risen, hangman; plus `export function spellFx` hooks are NOT here
  (effects own those). units-c also owns `src/render/portraits.js`: `renderPortrait(renderer, kind, id, size) -> canvas`
  for card art (a posed, lit bust or full figure on a dark vignette) for all 30 cards and 6 giants, cached.

### src/render/giants.js
`buildGiant(id, ctx) -> { root, update(st), wrath(), flinch(), die(k) }`: the colossal head, shoulders and arms that loom
behind an end of the field (about 9 wide, 7 tall), alive: breathing, eyes tracking the fight, grinning, reacting when their hand
or heart is hit, roaring on wrath. Six giants with unmistakable silhouettes and faces.
`buildHand(id, ctx) -> actor` (the giant's hand planted on the field, r 1.15: it attacks as described in `GIANTS[id].handText`;
`death` = fingers curl, it is severed and gushes) and `buildHeart(id, ctx) -> actor` (r 1.25: a huge beating heart in a rib cage;
the ribs stand closed while both hands live and crack open as hands die; beats faster as hp drops; `death` = torn out and bursts).
In team battles one side is one body with two heads: `buildGiant` accepts `{ twin: otherGiantId }`.

### src/render/ground.js
`buildGround(cfg, viewSide) -> { root, setOwner(i, owner, animate), update(st), rockMesh }`: the 128 hex slabs (instanced),
four arenas (`ARENAS` in data.js: Gallows Moor, Blood Marsh, The Ossuary, Ashfall) with their own surroundings, props, fog and
light mood, ownership materials per giant, the front line, deploy-zone highlight (`showDeploy(side|null)`), arena events.

### src/render/fx.js
`createFx(ctx) -> { root, onEvent(e, S), sync(S, alpha, dt), clear() }`: projectiles for every shooter, zones, spell and wrath
effects, hit sparks, blood spray and persistent decals, gibs, damage numbers, deploy effect, flip effect, screen shake requests
(`ctx.shake(amount)`), slow-motion request on heart death (`ctx.slowmo(sec)`). Pooled, capped, gore-aware.

### src/render/stage.js (owner of the renderer; composes everything above)
```js
const stage = await createStage(canvas, { gore, quality: 'auto' });
stage.begin(cfg, viewPlayerIndex, S);   // build the arena, giants, hands, hearts
stage.onEvents(events, S);              // after every sim step
stage.frame(S, alpha, dt);              // every animation frame; alpha interpolates px,py -> x,y
stage.toField(clientX, clientY)         // -> { x, y } on the ground or null
stage.setGhost({ card, x, y, ok, unit } | null);  // placement preview; `unit` = id of own fighter a spell will power up
stage.showDeploy(bool);
stage.menu(giantId | null);             // menu backdrop: this giant alone, slowly alive
stage.portrait(kind, id, size)          // -> data URL ('card' | 'giant')
stage.setOptions({ gore, quality, topDown });   // topDown: same-phone mode camera, straight down, no giants cropping
stage.end(); stage.resize();
```
It owns the camera (fixed, whole field visible in portrait, with small shake and a slow push-in on heart death), lights, shadows,
post-processing, health bars, team rings, level badges, actor lifecycle (spawn, interpolate, face, death animation, removal).

### src/audio/audio.js
All sound is synthesised with Web Audio: no audio files. `audio.unlock()` (first tap), `audio.onEvents(events, S, viewSide)`,
`audio.ui(name)`, `audio.music('menu' | 'battle' | 'rush' | 'quake' | 'win' | 'loss' | null)`, `audio.set({ sound, music })`,
`audio.haptic(name)`. Distinct, weighty sounds for: every card's deploy (a voice bark or signature noise per fighter), melee
hits by material (flesh, shield, bone, stone), arrows, each giant's hand attack, each spell, each wrath, deaths (wet), hands
severed, heart beat that speeds up, heart burst, coins, coffin creak and open, level up, card ready, not enough blood, countdown,
war horn, phase changes. Layered generative music: low drums, drones, a choir-like pad, intensity rising through the phases.
Limit voices and duck under big moments. Nothing may play before unlock; respect settings.

### src/game/match.js and src/net/net.js
`createMatch({ cfg, local: [playerIndex...], bots: { playerIndex: level }, transport }) -> match` with `match.S`,
`match.update(nowMs) -> { events, alpha }` (fixed 20 steps a second, catches up, never spirals), `match.play(cmd)`,
`match.result`, `match.pause(bool)` (offline only), `match.onDesync`, `match.onPeer`.
Online play is lockstep through one host (the player who made the room): everyone sends their plays to the host; every 2 steps
the host broadcasts `{ turn, cmds }` (bots are run by the host only and appear in the same stream); every device steps the same
engine with the same commands. Devices hold at the last turn they received and catch up smoothly. A hash (`hashSim`) is
compared every 2 seconds; on mismatch the host sends its full state and clients adopt it. Handle a player dropping: their seat
becomes a bot (host) or, if the host drops, the match ends with a clear message.
`src/net/net.js`: rooms over PeerJS (`createRoom()`, `joinRoom(code)`): 5-letter room codes (peer id `heartquake-<code>`),
a share link `?room=CODE`, lobby state (names, giants, seats, ready, mode, arena, "fair fight" option), reconnect attempt,
ping display. `transport` is an interface so tests use an in-memory one. Node tests prove two and four simulated devices stay
identical with delay, jitter and reordering, and that a late hash mismatch is healed.

### index.html, src/main.js, src/ui/*
Screens: home (your giant alive behind the menu, Battle button, gold, trophies), battle setup (Solo vs computer with 4 difficulty
levels; Friend 1v1; 2v2 and Co-op with seats, bots filling gaps; Same phone), lobby (code, share link, copy button), warband
(pick 9 of 30, card details with stats at your level, upgrade button, average cost), giants (pick, upgrade, details), coffins
(open with a proper reveal: lid creaks, gold, cards fanned out one at a time), results (win or loss, rewards, coffin won),
settings (sound, music, gore, haptics, name), how to play (short, visual), and the MOD MENU (a clearly marked cheat screen:
toggles from `MODS` in progress.js, add gold, add coffins, add copies, max everything, set any card's level, reset; a line
saying mods are ignored in "fair fight" friend battles).
Battle HUD: 4 cards in hand plus the next card, blood meter with whole-blood ticks, drag a card onto the field (or tap card then
tap field) with a live ghost and legal-ground highlight, spells snap to your own fighter to power him up (show the `self` text),
wrath button that fills, timer and phase banner, both hearts' and all hands' health, emotes (6 unhinged original taunts, text and
sound, rate limited), pause or surrender, ping online.
Type: a blackletter or chiselled display face for titles with a sturdy condensed sans for everything else (Google Fonts with
fallbacks). UI is dark iron, bone and blood: framed, tactile, with weight; no emoji, no neon, no generic rounded cards.
Sentence case. Plain words. Everything reachable with a thumb; 44px targets; safe-area padding; no page scroll in battle.
Save through progress.js only. First visit: ask for a name, then straight into a short guided first battle against the computer.

## Definition of done
`node --test` passes. `tools/play.cjs` (Playwright) plays a whole match against the computer at 390x844 with no console errors,
and screenshots show a battlefield a stranger can read. Two browser pages can play each other through a local PeerJS server.

## Resume note (read this before you start)

An earlier build run was cut off part-way. The file or files you own may ALREADY EXIST, partly or fully written by the developer before you (see `ls -la src/render src/audio src/net src/ui src/game tools`). Do not start again from nothing: read what is there first, keep what is good, finish what is missing, then verify it the way your brief says. A file may be cut off mid-function; check it parses (`node --check`) before anything else. `src/render/kit.js` and `src/render/units-b.js` are finished.
