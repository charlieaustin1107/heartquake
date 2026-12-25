// HEARTQUAKE stage: owns the renderer, the camera and everything that is drawn during a battle.
// =====================================================================================================================
//   const stage = await createStage(canvas, { gore: true, quality: 'auto' });
//   stage.begin(cfg, viewPlayerIndex, S);       build the arena, the enemy giant, hands and hearts
//   stage.onEvents(S.events, S);                after every sim step
//   stage.frame(S, alpha, dt);                  every animation frame (dt: real seconds). frame(null, 0, dt) for the menu
//   stage.toField(clientX, clientY)             -> { x, y } in field paces, or null
//   stage.setGhost({ card, x, y, ok, unit } | null)
//   stage.showDeploy(bool)   stage.menu(giantId | null)   stage.portrait('card' | 'giant', id, size) -> data URL
//   stage.setOptions({ gore, quality, topDown, grain })    quality: 'auto' | 'low' | 'mid' | 'high'
//   stage.shake(amount 0..1)   stage.slowmo(seconds)   stage.timeScale (1, or below 1 during slow motion: the game loop
//   should run its clock at this rate)   stage.info() -> { quality, calls, triangles, actors, missing }
//   stage.end()   stage.resize()   stage.dispose()
//
// Spaces. Field paces (x 0..14, y 0..26) live in `field`, a group whose local space is X = x - 7, Z = 13 - y. For a
// side-1 viewer the group is turned half a circle, so the viewer's own heart is always nearest the camera (+Z in world).
// Ground, effects, actors, rings and ghosts are children of `field`; lights, camera, giant, bars and badges are in world.
//
// What this file expects from the other render modules (each is loaded with import() and may be missing: then a plain,
// obvious stand-in is used and one warning is logged):
//   units-a/b/c.js  UNITS[cardId](ctx) -> actor            ctx = { team: 'me' | 'foe' | 'ally', gore }
//   giants.js       buildGiant(id, { team, gore, twin }) -> { root, update(st), wrath(), flinch(), die(k) }
//                   buildHand(id, ctx) / buildHeart(id, ctx) -> actor
//                   giant st: { t, dt, S, alpha, look: Vector3 in world space, hp: heart health 0..1, hands: alive,
//                   lead: -1..1, menu: bool }; stood GIANT_BACK (giants.js) paces behind the far end line
//   ground.js       buildGround(cfg, viewSide) -> { root (field-local, NOT turned for the viewer: the stage turns it),
//                   setOwner(i, owner, animate), update({ t, dt, S, alpha }), showDeploy(side | null), rockMesh,
//                   mood: { sky, fog: { color }, key: { color, intensity, pos }, fill: { sky, ground, intensity },
//                   rim: { color, intensity, pos }, exposure }, dispose() }. The stage sets fog distances itself, from
//                   its own camera distance (they change with the screen shape).
//   fx.js           createFx(ctx) -> { root (field-local), onEvent(e, S), sync(S, alpha, dt), clear(), dispose(),
//                   setGore(bool), setQuality(0.35..1) }
//                   ctx = { gore, viewSide, viewPlayer, shake(a), slowmo(sec), camera, teamOf(side, p) or teamOf(unit),
//                   height(u) -> top of that fighter, flyHeight, groundY, actor(id) -> actor | null }
//   portraits.js    renderPortrait(renderer, kind, id, size, { gore }) -> canvas (canvas.done), pausePortraits(bool),
//                   clearPortraits()
// =====================================================================================================================
import * as THREE from '../../vendor/three.min.js';
import { makeEnv, TEAM } from './kit.js';
import { skinActor } from './skin.js';
import { CARDS, TOKENS, GIANTS, ARENAS, W, H, ROCK, TICK } from '../sim/data.js';
import { HEXES, HEX_R } from '../sim/sim.js';

const PI = Math.PI, TAU = PI * 2;
const sat = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = k => { k = sat(k); return k * k * (3 - 2 * k); };
// Fighters are drawn larger than their footprint in the rules so a phone can read them; buildings a little larger.
const VIS = 1.3, VIS_STRUCT = 1.12;
const FLY_H = 2.3;                 // how high a flyer (z = 1) is carried above the ground
const MAX_RINGS = 420, MAX_BARS = 200, MAX_BADGES = 24;
// Where a pack lands around the drop point (mirrors deploy() in sim.js; only used to draw the placement ghost).
const FORM = { scabs: [[-.5, -.4], [.5, -.4], [-.5, .5], [.5, .5]], crows: [[0, .7], [-.7, .2], [.7, .2], [-.4, -.6], [.4, -.6]], brothers: [[-.5, .3], [.5, -.3, 'bolter']] };
const ONE = [[0, 0]];
const QUALITY = [
  { name: 'low', ratio: 1.25, shadow: 0, bloom: false, samples: 0 },
  { name: 'mid', ratio: 1.5, shadow: 1024, bloom: true, samples: 2 },
  { name: 'high', ratio: 2, shadow: 2048, bloom: true, samples: 4 },
];
// The light mood of each arena, used when the ground module does not bring its own.
// The cool back light is what cuts dark fighters (black iron, charred hands) out of the dark ground: it runs hot on purpose.
const RIM_GAIN = 2.3, FRONT_FILL = 1.5;
const MOODS = {
  moor: { bg: 0x0c0f12, fog: { color: 0x10151a, amount: 0.2 }, key: { color: 0xffe0b8, intensity: 3.1 }, rim: { color: 0x8fb0ff, intensity: 1.1 }, sky: 0x8a9099, floor: 0x2a2622, ambient: 0.5 },
  marsh: { bg: 0x100909, fog: { color: 0x170c0c, amount: 0.22 }, key: { color: 0xffd9b0, intensity: 3.0 }, rim: { color: 0x9aa6c8, intensity: 1.0 }, sky: 0x94868a, floor: 0x2c1f1e, ambient: 0.5 },
  ossuary: { bg: 0x0e0e0d, fog: { color: 0x16150f, amount: 0.18 }, key: { color: 0xfff0d6, intensity: 3.1 }, rim: { color: 0x9db4e0, intensity: 1.1 }, sky: 0x9a968c, floor: 0x2b2924, ambient: 0.55 },
  ashfall: { bg: 0x110b08, fog: { color: 0x180f0a, amount: 0.22 }, key: { color: 0xffcf9e, intensity: 3.2 }, rim: { color: 0x86a2e8, intensity: 1.15 }, sky: 0x8f8580, floor: 0x2e211a, ambient: 0.48 },
};
const GHOST_OK = 0xf2e6cf, GHOST_BAD = 0xc8141c, MENU_BG = 0x0a0b0d;

const warned = new Set();
function warnOnce(key, what, err) { if (warned.has(key)) return; warned.add(key); console.warn('[stage] ' + what + (err ? ': ' + (err.message || err) : '')); }
async function load(name) {
  try { return await import(`./${name}.js`); } catch (e) { warnOnce('mod:' + name, `${name}.js is not available, using stand-ins`, e); return null; }
}

// =====================================================================================================================
// Stand-ins: plain shapes that read clearly while a real module is missing. One shared set of geometry and materials.
// =====================================================================================================================
let SG = null;
const SM = new Map();
function standGeo() {
  if (SG) return SG;
  SG = {
    body: new THREE.CylinderGeometry(0.72, 1, 1, 14).translate(0, 0.5, 0),
    head: new THREE.SphereGeometry(1, 14, 10),
    band: new THREE.CylinderGeometry(0.93, 0.98, 0.2, 14),
    box: new THREE.BoxGeometry(1, 1, 1),
    tower: new THREE.CylinderGeometry(0.78, 1, 1, 6).translate(0, 0.5, 0),
    hex: new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, -0.5, 0),
    ball: new THREE.SphereGeometry(1, 10, 8),
  };
  return SG;
}
function standMat(key, hex, rough = 0.75, metal = 0) {
  let m = SM.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal }); SM.set(key, m); }
  return m;
}
function part(geo, mat, x, y, z, sx, sy, sz) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; m.receiveShadow = true; return m;
}
function standActor(card, ctx, spec) {
  const G = standGeo(), root = new THREE.Group(), pose = new THREE.Group(); root.add(pose);
  const team = standMat('team:' + ctx.team, TEAM[ctx.team]), iron = standMat('iron', 0x55524e, 0.55, 0.5), dark = standMat('dark', 0x2c2a28, 0.8), skin = standMat('skin', 0x94735c, 0.7);
  const r = spec.r || 0.4;
  let height, kind = 'man', beat = null, wingL = null, wingR = null;
  if (card === 'heart') {
    kind = 'heart'; height = 2.3;
    beat = part(G.head, standMat('heart', 0x7a1016, 0.35), 0, 1.15, 0, 0.8, 0.95, 0.8); pose.add(beat);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; pose.add(part(G.box, standMat('bone', 0xb9ae98, 0.7), Math.sin(a) * 1.05, 1.05, Math.cos(a) * 1.05, 0.13, 2.1, 0.13)); }
    pose.add(part(G.band, team, 0, 0.12, 0, 1.2, 1, 1.2));
  } else if (card === 'hand') {
    kind = 'hand'; height = 2.4;
    pose.add(part(G.box, skin, 0, 0.75, 0, 1.25, 1.1, 0.6));
    for (let i = 0; i < 4; i++) pose.add(part(G.box, skin, -0.48 + i * 0.32, 1.75 + (i === 1 || i === 2 ? 0.12 : 0), 0, 0.24, 0.95, 0.3));
    pose.add(part(G.box, skin, 0.78, 0.95, 0.1, 0.26, 0.7, 0.3));
    pose.add(part(G.band, team, 0, 0.16, 0, 0.85, 1.3, 0.5));
  } else if (spec.type === 'building') {
    kind = 'tower'; height = 1.9;
    pose.add(part(G.tower, dark, 0, 0, 0, r, 1.7, r), part(G.band, team, 0, 1.2, 0, r * 0.9, 1, r * 0.9), part(G.head, iron, 0, 1.85, 0, r * 0.45, r * 0.45, r * 0.45));
  } else if (spec.fly) {
    kind = 'flyer'; height = r * 1.6;
    pose.add(part(G.head, dark, 0, r * 0.7, 0, r * 0.55, r * 0.5, r * 1.0), part(G.box, team, 0, r * 0.95, -r * 0.2, r * 0.5, r * 0.18, r * 0.6));
    wingL = new THREE.Group(); wingR = new THREE.Group(); wingL.position.set(r * 0.3, r * 0.8, 0); wingR.position.set(-r * 0.3, r * 0.8, 0);
    wingL.add(part(G.box, iron, r * 0.75, 0, 0, r * 1.5, 0.05, r * 0.8)); wingR.add(part(G.box, iron, -r * 0.75, 0, 0, r * 1.5, 0.05, r * 0.8));
    pose.add(wingL, wingR);
  } else {
    height = 0.75 + r * 2.1;
    const bh = height * 0.66, hr = Math.max(0.17, r * 0.5);
    pose.add(part(G.body, iron, 0, 0, 0, r * 0.95, bh, r * 0.8), part(G.band, team, 0, bh * 0.72, 0, r * 0.86, 1.25, r * 0.74), part(G.head, skin, 0, bh + hr * 0.8, 0, hr, hr, hr));
    pose.add(part(G.box, dark, -r * 0.85, bh * 0.62, r * 0.75, 0.09, 0.09, r * 1.5 + (spec.range > 2 ? 0.5 : 0.25)));   // the weapon shows where he faces
  }
  return {
    root, radius: r, height, deathTime: card === 'hand' || card === 'heart' ? 1.6 : 1.1, standIn: true,
    update(st) {
      const s = smooth(st.spawn);
      pose.scale.set(1, 0.02 + 0.98 * s, 1); pose.rotation.x = 0; pose.position.y = 0;
      if (kind === 'man') {
        pose.position.y = st.moving ? Math.abs(Math.sin(st.t * 9)) * 0.06 : 0;
        const a = st.attack >= 0 ? Math.sin(sat(st.attack / Math.max(0.2, st.attackDur * 0.6)) * PI) : 0;
        pose.position.z = a * 0.28; pose.rotation.x = a * 0.3 + (st.stunned ? 0.25 * Math.sin(st.t * 7) : 0);
      } else if (kind === 'flyer') {
        const f = Math.sin(st.t * 14) * 0.7; wingL.rotation.z = f; wingR.rotation.z = -f;
      } else if (kind === 'heart') {
        const hp = st.u ? st.u.hp / st.u.max : 1, b = 1 + 0.07 * Math.pow(Math.max(0, Math.sin(st.t * (5 + 7 * (1 - hp)))), 6);
        beat.scale.set(0.8 * b, 0.95 * b, 0.8 * b);
      } else if (kind === 'hand') {
        const a = st.attack >= 0 ? Math.sin(sat(st.attack / 0.4) * PI) : 0; pose.rotation.x = a * 0.35;
      }
    },
    death(k) {
      const fall = smooth(k / 0.45), sink = smooth((k - 0.6) / 0.4);
      pose.rotation.x = -fall * (kind === 'tower' || kind === 'heart' ? 0.25 : PI * 0.48);
      pose.position.y = -sink * height * 0.9;
      if (kind === 'heart' || kind === 'hand') { pose.position.y = -sink * height * 0.55; }
      else if (k >= 1) root.visible = false;
    },
  };
}
function standGiant(id) {
  const G = standGeo(), root = new THREE.Group();
  const hide = standMat('giant:' + id, new THREE.Color(GIANTS[id] ? GIANTS[id].color : '#777777').multiplyScalar(0.16).getHex(), 0.85), eye = standMat('giantEye', 0xd8d0c0, 0.4);
  const head = new THREE.Group(); head.position.set(0, 5.1, 0.4); root.add(head);
  head.add(part(G.head, hide, 0, 0, 0, 1.7, 1.95, 1.7), part(G.box, hide, 0, -1.3, 0.5, 2.1, 0.9, 1.6), part(G.ball, eye, 0.65, 0.25, 1.5, 0.2, 0.13, 0.1), part(G.ball, eye, -0.65, 0.25, 1.5, 0.2, 0.13, 0.1));
  root.add(part(G.box, hide, 0, 1.7, -0.2, 9, 3.6, 2.6), part(G.head, hide, 3.9, 3.3, -0.2, 1.5, 1.2, 1.5), part(G.head, hide, -3.9, 3.3, -0.2, 1.5, 1.2, 1.5));
  let jolt = 0, roar = 0;
  return {
    root, standIn: true,
    update(st) {
      jolt = Math.max(0, jolt - st.dt * 3); roar = Math.max(0, roar - st.dt * 0.7);
      head.position.y = 5.1 + Math.sin(st.t * 0.9) * 0.08 + roar * 0.3; head.rotation.x = -jolt * 0.12 - roar * 0.25;
      if (st.look) head.rotation.y = Math.atan2(st.look.x - root.position.x, 30) * 0.8;
      root.position.y += 0;
    },
    wrath() { roar = 1; }, flinch() { jolt = 1; },
    die(k) { head.rotation.x = smooth(k) * 0.9; head.position.y = 5.1 - smooth(k) * 1.2; },
  };
}
// Stand-in ground: flat hex slabs tinted by owner, the rock, and a dark apron around the field.
function standGround(cfg, viewSide) {
  const G = standGeo(), root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
  const slabs = new THREE.InstancedMesh(G.hex, mat, HEXES.length); slabs.receiveShadow = true;
  const m4 = new THREE.Matrix4(), c = new THREE.Color();
  const tint = [0x2d2c2a, 0x3a2a22, 0x222c38], own = new Uint8Array(HEXES.length);
  let deploy = -1;
  const paint = i => {
    const o = own[i], mine = o && o - 1 === viewSide;
    c.setHex(o === 0 ? tint[0] : mine ? tint[1] : tint[2]).multiplyScalar((0.86 + 0.14 * ((i * 7919) % 13) / 12) * (deploy >= 0 && o - 1 === deploy ? 1.75 : 1));
    slabs.setColorAt(i, c);
  };
  HEXES.forEach((h, i) => { m4.makeScale(HEX_R * 0.955, 0.6, HEX_R * 0.955); m4.setPosition(h.x - W / 2, 0, H / 2 - h.y); slabs.setMatrixAt(i, m4); own[i] = h.r <= 6 ? 1 : h.r >= 10 ? 2 : 0; paint(i); });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(240, 240).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ color: 0x121213, roughness: 1 })); apron.position.y = -0.12; apron.receiveShadow = true;
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(ROCK.r * 0.95, 1), new THREE.MeshStandardMaterial({ color: 0x4b4a48, roughness: 0.95, flatShading: true }));
  rock.position.set(ROCK.x - W / 2, 0.35, H / 2 - ROCK.y); rock.scale.y = 0.8; rock.castShadow = true; rock.receiveShadow = true;
  root.add(slabs, apron, rock);
  return {
    root, rockMesh: rock, standIn: true,
    setOwner(i, o) { if (own[i] === o) return; own[i] = o; paint(i); slabs.instanceColor.needsUpdate = true; },
    showDeploy(side) { deploy = side == null ? -1 : side; for (let i = 0; i < own.length; i++) paint(i); slabs.instanceColor.needsUpdate = true; },
    update() {},
    dispose() { mat.dispose(); slabs.dispose(); apron.geometry.dispose(); apron.material.dispose(); rock.geometry.dispose(); rock.material.dispose(); },
  };
}

// =====================================================================================================================
// Overlay shaders: rings on the ground, health bars, level badges, vignette. All instanced, one draw call each.
// =====================================================================================================================
const TONE = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
function ringMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute vec4 aRing;                       // radius, kind, alpha, quad half size
      varying vec2 vP; varying vec3 vCol; varying vec3 vRing;
      void main() {
        vP = position.xz * aRing.w; vCol = instanceColor; vRing = aRing.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vP; varying vec3 vCol; varying vec3 vRing;
      float band(float d, float r, float w, float aa) { return 1.0 - smoothstep(w * 0.5 - aa, w * 0.5 + aa, abs(d - r)); }
      float dash(float n, float spin) { float f = fract(atan(vP.y, vP.x) / 6.2831853 * n + spin); return smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(0.56, 0.64, f)); }
      void main() {
        float d = length(vP), r = vRing.x, kind = vRing.y, aa = fwidth(d) * 0.9 + 0.0001, a = 0.0;
        vec3 col = vCol;
        if (kind < 0.5) {                          // team ring under a fighter
          a = band(d, r, 0.075, aa) * 0.95 + 0.07 * (1.0 - smoothstep(r - 0.04, r, d));
        } else if (kind < 1.5) {                   // flyer: broken ring on the ground below
          a = band(d, r, 0.075, aa) * dash(floor(r * 9.0) + 6.0, 0.0);
        } else if (kind < 2.5) {                   // own fighter that the spell will power up
          float p = fract(uTime * 0.9);
          a = band(d, r, 0.17, aa) + band(d, r * (1.75 - 0.75 * p), 0.09, aa) * p + 0.28 * (1.0 - smoothstep(r - 0.05, r, d));
        } else if (kind < 3.5) {                   // contact shadow when real shadows are off
          a = 0.5 * (1.0 - smoothstep(r * 0.25, r, d));
        } else if (kind < 4.5) {                   // area of a spell
          a = band(d, r, 0.1, aa) + 0.17 * (1.0 - smoothstep(r - 0.05, r, d));
        } else {                                   // range of a fighter
          a = band(d, r, 0.065, aa) * dash(floor(r * 5.0) + 8.0, uTime * 0.05) * 0.8;
        }
        a *= vRing.z;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, min(a, 1.0));${TONE}
      }`,
  });
}
function barMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `
      attribute vec4 aBar;                        // health, health a moment ago, shield, alpha
      varying vec2 vUv; varying vec3 vCol; varying vec4 vBar;
      void main() { vUv = uv; vCol = instanceColor; vBar = aBar; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; varying vec3 vCol; varying vec4 vBar;
      void main() {
        vec2 e = fwidth(vUv) * 1.1;
        float inside = step(e.x, vUv.x) * step(vUv.x, 1.0 - e.x) * step(e.y, vUv.y) * step(vUv.y, 1.0 - e.y);
        float x = (vUv.x - e.x) / max(0.0001, 1.0 - 2.0 * e.x);
        vec3 col = vec3(0.035, 0.03, 0.028);
        if (x < vBar.y) col = vec3(0.85, 0.8, 0.7);
        if (x < vBar.x) col = vCol * mix(0.72, 1.0, step(0.42, vUv.y));
        if (x < vBar.z && vUv.y > 0.5) col = vec3(0.78, 0.86, 0.95);
        col = mix(vec3(0.0), col, inside);
        gl_FragColor = vec4(col, vBar.w * mix(0.8, 0.96, inside));${TONE}
      }`,
  });
}
function badgeTexture() {                         // 4 x 4 cells, levels 1..16. R: number, G: rim, A: plate shape
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 34px "Arial Narrow", "Roboto Condensed", Impact, sans-serif';
  for (let i = 0; i < 16; i++) {
    const cx = (i % 4) * 64 + 32, cy = Math.floor(i / 4) * 64 + 32;
    const hex = (rad, fill) => { g.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + PI / 6; g.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); } g.closePath(); g.fillStyle = fill; g.fill(); };
    hex(29, 'rgb(0,255,0)'); hex(24, 'rgb(0,0,0)');
    g.fillStyle = 'rgb(255,0,0)'; g.fillText(String(i + 1), cx, cy + 2);
  }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  return t;
}
function badgeMaterial(tex) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, uniforms: { uMap: { value: tex } },
    vertexShader: `
      attribute vec4 aBadge;                      // cell x, cell y, alpha
      varying vec2 vUv; varying vec3 vCol; varying float vA;
      void main() { vUv = (aBadge.xy + vec2(uv.x, 1.0 - uv.y)) * 0.25; vCol = instanceColor; vA = aBadge.z;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D uMap; varying vec2 vUv; varying vec3 vCol; varying float vA;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        vec3 col = mix(vec3(0.045, 0.04, 0.038), vCol, t.g);
        col = mix(col, vec3(0.9, 0.85, 0.74), t.r);
        gl_FragColor = vec4(col, t.a * vA);${TONE}
      }`,
  });
}
function vignetteMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false,
    uniforms: { uAmount: { value: 0.5 }, uGrain: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform float uAmount, uGrain, uTime, uAspect; varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec2 p = vUv - 0.5; p.x *= mix(1.0, uAspect, 0.5);
        float v = smoothstep(0.32, 0.86, length(p)) * uAmount;
        float g = uGrain > 0.0 ? (h(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * uGrain : 0.0;
        gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(v + g, 0.0, 1.0));
      }`,
  });
}

function disposeMaterial(m) {
  if (!m) return;
  for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
  if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture) v.dispose(); }
  m.dispose();
}
// Free what a tree holds on the graphics card. Shared kit geometry is safe to free: three uploads it again when used.
function disposeTree(root, geometry) {
  if (!root) return;
  root.traverse(o => {
    if (geometry && o.geometry) o.geometry.dispose();
    if (o.material) { if (Array.isArray(o.material)) o.material.forEach(disposeMaterial); else disposeMaterial(o.material); }
    if (o.isInstancedMesh) o.dispose();
  });
}
function disposeOwnPaint(root) {                 // an actor's private shader copy (hit flash, frost): free it with the actor
  root.traverse(o => { const m = o.material; if (m && !Array.isArray(m) && m.userData && m.userData.isPaint) m.dispose(); });
}

// =====================================================================================================================
// The stage
// =====================================================================================================================
export async function createStage(canvas, opts = {}) {
  const [UA, UB, UC, GI, GR, FX, PO] = await Promise.all(['units-a', 'units-b', 'units-c', 'giants', 'ground', 'fx', 'portraits'].map(load));
  const UNITS = Object.assign({}, opts.units, UA && UA.UNITS, UB && UB.UNITS, UC && UC.UNITS);   // opts.units: stand-ins a tool may lend
  const missing = ['units-a', 'units-b', 'units-c', 'giants', 'ground', 'fx', 'portraits'].filter((n, i) => ![UA, UB, UC, GI, GR, FX, PO][i]);

  let gore = opts.gore !== false, topDown = !!opts.topDown, grain = !!opts.grain;
  let disposed = false, mode = 'idle';            // 'idle' | 'battle' | 'menu'

  // ---- renderer ----
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, stencil: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c0f12);
  scene.fog = new THREE.Fog(0x10151a, 50, 200);
  const env = makeEnv(renderer); scene.environment = env; scene.environmentIntensity = 0.8;

  const camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
  scene.add(camera);
  const field = new THREE.Group(); field.visible = false; scene.add(field);
  const actorsRoot = new THREE.Group(), ghostRoot = new THREE.Group(); field.add(actorsRoot, ghostRoot);
  // Actors scale their own root (huge, spawn), so the drawing scale lives on a parent group per size class.
  const fightersRoot = new THREE.Group(), structsRoot = new THREE.Group(); fightersRoot.scale.setScalar(VIS); structsRoot.scale.setScalar(VIS_STRUCT); actorsRoot.add(fightersRoot, structsRoot);
  const menuRoot = new THREE.Group(); menuRoot.visible = false; scene.add(menuRoot);

  // ---- lights: one warm key with the shadows, one cool rim from behind, soft sky fill ----
  const key = new THREE.DirectionalLight(0xffe0b8, 3.1); key.position.set(9, 22, 12); key.target.position.set(0, 0, 0);
  key.castShadow = true; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.03; key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(0x8fb0ff, 1.1); rim.position.set(-9, 10, -16);
  const hemi = new THREE.HemisphereLight(0x8a9099, 0x2a2622, 0.5);
  // A low light from the viewer's end. It barely touches the flat ground (grazing) but lands full on the upright faces
  // of fighters, hands and hearts turned toward the camera, so they stand brighter than what they stand on.
  const front = new THREE.DirectionalLight(0xffe6cc, FRONT_FILL); front.position.set(1.5, 5, 18);
  scene.add(key, key.target, rim, hemi, front);

  // ---- overlays ----
  const ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
  const ringAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RINGS * 4), 4); ringAttr.setUsage(THREE.DynamicDrawUsage);
  ringGeo.setAttribute('aRing', ringAttr);
  const ringMat = ringMaterial();
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
  rings.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RINGS * 3), 3);
  rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage); rings.instanceColor.setUsage(THREE.DynamicDrawUsage);
  rings.frustumCulled = false; rings.renderOrder = 5; rings.count = 0; field.add(rings);
  { const a = rings.instanceMatrix.array; for (let i = 0; i < MAX_RINGS; i++) { a[i * 16 + 5] = 1; a[i * 16 + 15] = 1; } }

  const quadGeo = () => new THREE.PlaneGeometry(1, 1);
  const barGeo = quadGeo(), barAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BARS * 4), 4); barAttr.setUsage(THREE.DynamicDrawUsage);
  barGeo.setAttribute('aBar', barAttr);
  const barMat = barMaterial();
  const bars = new THREE.InstancedMesh(barGeo, barMat, MAX_BARS);
  bars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BARS * 3), 3);
  bars.instanceMatrix.setUsage(THREE.DynamicDrawUsage); bars.instanceColor.setUsage(THREE.DynamicDrawUsage);
  bars.frustumCulled = false; bars.renderOrder = 9000; bars.count = 0; scene.add(bars);

  const badgeGeo = quadGeo(), badgeAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BADGES * 4), 4); badgeAttr.setUsage(THREE.DynamicDrawUsage);
  badgeGeo.setAttribute('aBadge', badgeAttr);
  const badgeTex = badgeTexture(), badgeMat = badgeMaterial(badgeTex);
  const badges = new THREE.InstancedMesh(badgeGeo, badgeMat, MAX_BADGES);
  badges.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BADGES * 3), 3);
  badges.instanceMatrix.setUsage(THREE.DynamicDrawUsage); badges.instanceColor.setUsage(THREE.DynamicDrawUsage);
  badges.frustumCulled = false; badges.renderOrder = 9001; badges.count = 0; scene.add(badges);

  const vigMat = vignetteMaterial();
  const vignette = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), vigMat); vignette.frustumCulled = false; vignette.renderOrder = 9999; camera.add(vignette);

  // Colours in the renderer's working space.
  const COL = {
    me: new THREE.Color(TEAM.me), foe: new THREE.Color(TEAM.foe), ally: new THREE.Color(TEAM.ally),
    ok: new THREE.Color(GHOST_OK), bad: new THREE.Color(GHOST_BAD), black: new THREE.Color(0x000000), lift: new THREE.Color(0xffe9b0),
  };
  const zoneCol = { fire: new THREE.Color(0xff5a1c), gunk: new THREE.Color(0x8a0d12), hole: new THREE.Color(0x7b55d0), erupt: new THREE.Color(0xff5a1c), wave: new THREE.Color(0x2fb8b0), storm: new THREE.Color(0x58c4ff), star: new THREE.Color(0xff8a3a), tunnel: new THREE.Color(0x8a7a5c), trail: new THREE.Color(0xff5a1c) };

  // ---- post-processing and quality ----
  const size = { w: 1, h: 1, ratio: 1 };
  let composer = null, bloom = null, composerSamples = -1;
  let auto = true, level = 1, cap = 2, slowWindows = 0, fastWindows = 0, accT = 0, accN = 0, sinceDrop = 99, rises = 0;
  function makeComposer(samples) {
    killComposer();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    composer = new THREE.EffectComposer(renderer, rt);
    composer.addPass(new THREE.RenderPass(scene, camera));
    bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.14, 0.35, 1.15);
    composer.addPass(bloom);
    composer.addPass(new THREE.OutputPass());
    composerSamples = samples;
  }
  function killComposer() {
    if (!composer) return;
    for (const p of composer.passes) if (p.dispose) p.dispose();
    composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); if (composer.dispose) composer.dispose();
    composer = null; bloom = null; composerSamples = -1;
  }
  function applyQuality() {
    const Q = QUALITY[level];
    if (Q.bloom) { if (composerSamples !== Q.samples) { try { makeComposer(Q.samples); } catch (e) { warnOnce('composer', 'post-processing is not available', e); killComposer(); } } }
    else killComposer();
    const want = Q.shadow > 0;
    if (key.castShadow !== want) key.castShadow = want;
    if (want && key.shadow.mapSize.x !== Q.shadow) { key.shadow.mapSize.set(Q.shadow, Q.shadow); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } }
    if (fx && fx.setQuality) fx.setQuality(FX_Q[level]);
    fxCtx.quality = level;
    resize();
  }
  function setQuality(q) {
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (q === 'auto' || q == null) { auto = true; cap = 2; level = coarse ? 1 : 2; }
    else { auto = false; level = typeof q === 'number' ? q : Math.max(0, ['low', 'mid', 'high'].indexOf(q)); level = Math.min(2, Math.max(0, level)); }
    slowWindows = fastWindows = accT = accN = 0;
  }
  function measure(dt) {                           // adaptive quality from measured frame time
    sinceDrop += dt;
    if (!auto || dt > 0.5 || dt <= 0) return;       // a long gap is a hidden tab, not a slow phone
    accT += dt; accN++; if (accT < 1 || accN < 6) return;
    const avg = accT / accN; accT = 0; accN = 0;
    if (avg > 0.0235) { fastWindows = 0; if (++slowWindows >= 2 && level > 0) { level--; cap = Math.min(cap, level + (rises > 1 ? 0 : 1)); slowWindows = 0; sinceDrop = 0; applyQuality(); } }
    else if (avg < 0.0125) { slowWindows = 0; if (++fastWindows >= 6 && level < cap && sinceDrop > 25 && rises < 3) { level++; rises++; fastWindows = 0; applyQuality(); } }
    else { slowWindows = 0; fastWindows = 0; }
  }

  // ---- camera ----
  const fit = { d: 60, tz: 0, pitch: 0.9, px: 0, py: 40, pz: 40 };
  const fitCam = new THREE.PerspectiveCamera(), v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), q0 = new THREE.Quaternion(), baseQ = new THREE.Quaternion(), m0 = new THREE.Matrix4(), s0 = new THREE.Vector3(), ext = { xm: 0, y0: 0, y1: 0 };
  const CORNERS = [[-7.35, 0, 13.35], [7.35, 0, 13.35], [-7.35, 0, -13.35], [7.35, 0, -13.35], [0, 2.4, -11.1]];
  function aim(cam, d, tz, pitch) {
    cam.position.set(0, Math.sin(pitch) * d, tz + Math.cos(pitch) * d);
    if (topDown) cam.up.set(0, 0, -1); else cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, tz);
  }
  function extent(d, tz, pitch) {
    aim(fitCam, d, tz, pitch); fitCam.updateMatrixWorld(true); fitCam.matrixWorldInverse.copy(fitCam.matrixWorld).invert();
    ext.xm = 0; ext.y0 = 1e9; ext.y1 = -1e9;
    const n = topDown ? 4 : 5;
    for (let i = 0; i < n; i++) { const c = CORNERS[i]; v0.set(c[0], c[1], c[2]).project(fitCam); ext.xm = Math.max(ext.xm, Math.abs(v0.x)); ext.y0 = Math.min(ext.y0, v0.y); ext.y1 = Math.max(ext.y1, v0.y); }
  }
  function fitCamera() {
    const aspect = size.w / size.h, wide = aspect > 0.8;
    const fov = topDown ? 22 : 23, pitch = topDown ? PI / 2 - 0.0001 : 47 * PI / 180;
    // Safe box in clip space: the HUD owns the bottom 24%; the giant and the top bar get the top.
    const bottom = topDown ? 0.1 : 0.25, top = topDown ? 0.1 : wide ? 0.21 : 0.17, side = 0.025;
    const yb = -1 + 2 * bottom, yt = 1 - 2 * top, mx = 1 - 2 * side;
    // The near edge of the field sits on the HUD line (top-down: the field is centred); all spare height goes to the giant.
    const low = () => (topDown ? (ext.y0 + ext.y1) / 2 < (yb + yt) / 2 : ext.y0 < yb);
    fitCam.fov = fov; fitCam.aspect = aspect; fitCam.near = 1; fitCam.far = 400; fitCam.updateProjectionMatrix();
    let lo = 12, hi = 420, tz = 0;
    for (let i = 0; i < 26; i++) {
      const d = (lo + hi) / 2; let a = -60, b = 60;
      for (let j = 0; j < 22; j++) { tz = (a + b) / 2; extent(d, tz, pitch); if (low()) a = tz; else b = tz; }
      if (ext.xm <= mx && ext.y1 - ext.y0 <= yt - yb) hi = d; else lo = d;
    }
    { let a = -60, b = 60; for (let j = 0; j < 22; j++) { tz = (a + b) / 2; extent(hi, tz, pitch); if (low()) a = tz; else b = tz; } }
    fit.d = hi; fit.tz = tz; fit.pitch = pitch;
    camera.fov = fov; camera.aspect = aspect; camera.near = Math.max(1, hi * 0.25); camera.far = hi * 4 + 120; camera.updateProjectionMatrix();
    applyFog();
  }
  let fogAmount = 0.2;
  function applyFog() {                            // `amount` of fog at the far edge of the field, whatever the screen shape
    const far = fit.d + 14;
    scene.fog.near = fit.d * 0.92; scene.fog.far = scene.fog.near + (far - scene.fog.near) / Math.max(0.03, fogAmount);
  }
  function resize() {
    if (disposed) return;
    const w = Math.max(1, canvas.clientWidth || canvas.width), h = Math.max(1, canvas.clientHeight || canvas.height);
    const ratio = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, QUALITY[level].ratio, 2);
    size.w = w; size.h = h; size.ratio = ratio;
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
    if (composer) { composer.setPixelRatio(ratio); composer.setSize(w, h); }
    vigMat.uniforms.uAspect.value = w / h;
    fitCamera();
  }

  // ---- shake, slow motion, push-in ----
  let trauma = 0, slowT = 0, slowDur = 0, pushK = 0, pushOn = false, time = 0;
  const pushAt = new THREE.Vector3();
  function shake(a) { trauma = Math.min(1, trauma + (a > 0 ? a : 0)); }
  function slowmo(sec) { if (sec > slowT) { slowT = sec; slowDur = sec; } }
  function timeScale() { return slowT > 0 ? 1 - 0.7 * smooth(slowT / 0.5) * smooth((slowDur - slowT) / 0.12 + 0.3) : 1; }
  function placeCamera(dt) {
    if (mode === 'menu') {
      const aspect = size.w / size.h, vf = 34 * PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
      const d = Math.max(6.1 / Math.tan(hf / 2), 5.4 / Math.tan(vf / 2));
      camera.fov = 34; camera.near = 1; camera.far = d * 3 + 80; camera.updateProjectionMatrix();
      camera.up.set(0, 1, 0); camera.position.set(Math.sin(time * 0.11) * 0.6, 1.6 + d * 0.05, d); camera.lookAt(0, 3.9 - d * 0.03, 0);
      scene.fog.near = d * 1.1; scene.fog.far = d * 2.2;
      baseQ.copy(camera.quaternion);
      return;
    }
    if (pushOn) pushK = Math.min(1, pushK + dt / 2.6);
    const k = smooth(pushK), d = fit.d * (1 - 0.26 * k), tz = fit.tz + (pushAt.z - fit.tz) * 0.55 * k;
    aim(camera, d, tz, fit.pitch);
    camera.position.x = pushAt.x * 0.5 * k;
    baseQ.copy(camera.quaternion);
    if (trauma > 0) {
      const s = trauma * trauma, t = time * 37;
      camera.position.x += s * 0.42 * (Math.sin(t) + 0.5 * Math.sin(t * 2.3 + 1.7));
      camera.position.y += s * 0.34 * (Math.sin(t * 1.31 + 4) + 0.5 * Math.sin(t * 2.9));
      camera.rotation.z += s * 0.012 * Math.sin(t * 1.7 + 2);
      trauma = Math.max(0, trauma - dt * 1.9);
    }
  }

  // ---- battle state ----
  let view = 0, viewSide = 0, sgn = 1, cfgNow = null, ground = null, fx = null, mood = MOODS.moor, deployOn = false;
  const giants = [null, null];                    // by side
  const giantSt = { t: 0, dt: 0, S: null, alpha: 0, look: new THREE.Vector3(), hp: 1, hands: 2, lead: 0, menu: false };
  const groundSt = { t: 0, dt: 0, S: null, alpha: 0 };
  let giantDie = -1, giantDieSide = -1, flinchAt = -9;
  const list = [], byId = new Map(), ownSeen = new Uint8Array(HEXES.length).fill(255);
  const pendingBadge = new Map();
  let stamp = 0, nRing = 0, nBar = 0, nBadge = 0, barBack = 0;
  const ctxKey = {};
  const fxCtx = {
    gore, quality: 1, viewSide: 0, viewPlayer: 0, camera, shake, slowmo,
    flyHeight: FLY_H, groundY: 0,
    teamOf: (a, p) => (a && typeof a === 'object' ? teamOf(a) : a !== viewSide ? 'foe' : p == null || p < 0 || p === view ? 'me' : 'ally'),
    height: u => { const e = byId.get(u.id); return e ? e.height * e.vis * (u.huge && !e.big ? 1.45 : 1) : u.r * 3.7; },
    actor: id => { const e = byId.get(id); return e ? e.actor : null; },
  };
  const FX_Q = [0.45, 0.75, 1];
  function teamOf(u) { return u.side !== viewSide ? 'foe' : (u.p === view || u.card === 'heart') ? 'me' : 'ally'; }
  function ctxFor(team) { return ctxKey[team + gore] || (ctxKey[team + gore] = { team, gore }); }

  function buildActor(card, team, giantId) {
    const spec = CARDS[card] || TOKENS[card] || (card === 'hand' ? { r: 1.15 } : card === 'heart' ? { r: 1.25 } : { r: 0.4 });
    const ctx = ctxFor(team);
    try {
      if (card === 'hand') { if (GI && GI.buildHand) return GI.buildHand(giantId, ctx); }
      else if (card === 'heart') { if (GI && GI.buildHeart) return GI.buildHeart(giantId, ctx); }
      else if (UNITS[card]) { const a = UNITS[card](ctx); if (a && a.root && a.update) return a; warnOnce('unit:' + card, `UNITS.${card} did not return an actor`); }
      else if (!missing.length || !missing.some(n => n.startsWith('units'))) warnOnce('unit:' + card, `no model for "${card}", using a stand-in`);
    } catch (e) { warnOnce('unit:' + card, `the model for "${card}" failed, using a stand-in`, e); }
    return standActor(card, ctx, spec);
  }
  function makeSt() {
    return { t: 0, dt: 0, speed: 0, moving: false, attack: -1, attackDur: 1, hurt: 9, stunned: false, frozen: false, burning: false, raging: false, hasted: false, slowed: false, rooted: false, shielded: false, huge: false, spawn: 1, z: 0, u: null, S: null };
  }
  function addActor(u, S) {
    const team = teamOf(u), actor = buildActor(u.card, team, u.giant);
    const e = {
      id: u.id, u, actor, card: u.card, team, col: COL[team], st: makeSt(), stamp: 0, x: u.x, y: u.y, yaw: 0, speed: 0,
      dead: false, dk: 0, keep: u.card === 'hand' || u.card === 'heart', big: u.card === 'hand' ? 1 : u.card === 'heart' ? 2 : 0,
      dep0: Math.max(1, u.dep), lag: u.hp / u.max, barA: 0, badge: 0, badgeT: 9, broken: false, fly: 0,
      height: actor.height || 1.8, radius: actor.radius || u.r,
      vis: 1, home: actorsRoot, goneT: u.gone ? 9 : 0,
    };
    if (!e.big) { const st = !!(CARDS[u.card] && CARDS[u.card].type === 'building') || !!u.struct; e.vis = st ? VIS_STRUCT : VIS; e.home = st ? structsRoot : fightersRoot; }
    e.yaw = faceYaw(u);
    const lv = pendingBadge.get(u.id);
    if (lv) { e.badge = lv; e.badgeT = 0; pendingBadge.delete(u.id); }
    actor.root.rotation.y = e.yaw;
    if (!actor.standIn && !actor.shadowSet) { actor.root.traverse(o => { if (o.isMesh && !o.material.transparent) { o.castShadow = true; } }); actor.shadowSet = true; }
    // Fold the fighter's thirty-odd joint meshes into one skinned mesh: one draw call each instead of thirty.
    e.fold = null;
    if (!actor.standIn) { try { e.fold = skinActor(actor.root, e.big ? null : u.card + ':' + team + ':' + gore); } catch (err) { warnOnce('fold:' + u.card, `could not fold "${u.card}" into one mesh`, err); } }
    e.home.add(actor.root);
    list.push(e); byId.set(u.id, e);
    return e;
  }
  function removeAt(i) {
    const e = list[i];
    e.home.remove(e.actor.root);
    if (e.fold) { e.fold.dispose(); e.fold = null; }
    // Fighters are clones that share their geometry with a prefab: only their private shader copy goes. Hands and hearts
    // are built fresh for every battle, so all of theirs goes.
    if (e.big) disposeTree(e.actor.root, true); else disposeOwnPaint(e.actor.root);
    if (e.actor.dispose) e.actor.dispose();
    byId.delete(e.id);
    list[i] = list[list.length - 1]; list.pop();
  }
  function faceYaw(u) {
    let fx_ = u.fx, fy_ = u.fy;
    if (u.card === 'heart' || (fx_ === 0 && fy_ === 0)) { fx_ = 0; fy_ = u.side ? -1 : 1; }
    return Math.atan2(fx_, -fy_);
  }

  // ---- instanced overlays: writers that allocate nothing ----
  function pushRing(X, Z, radius, kind, alpha, col, y) {
    if (nRing >= MAX_RINGS) return;
    const half = (kind === 2 ? radius * 1.8 : radius) + 0.2, m = rings.instanceMatrix.array, o = nRing * 16;
    m[o] = half; m[o + 10] = half; m[o + 12] = X; m[o + 13] = y; m[o + 14] = Z;
    const a = ringAttr.array, p = nRing * 4; a[p] = radius; a[p + 1] = kind; a[p + 2] = alpha; a[p + 3] = half;
    const c = rings.instanceColor.array, q = nRing * 3; c[q] = col.r; c[q + 1] = col.g; c[q + 2] = col.b;
    nRing++;
  }
  function pushBar(X, Y, Z, w, h, fill, lag, shield, alpha, col) {
    if (nBar >= MAX_BARS) return;
    v0.set(X * sgn, Y, Z * sgn); if (topDown) v0.z -= barBack;   // seen from straight above, a bar sits beyond its owner, not on him
    s0.set(w, h, 1); m0.compose(v0, baseQ, s0); m0.toArray(bars.instanceMatrix.array, nBar * 16);
    const a = barAttr.array, p = nBar * 4; a[p] = fill; a[p + 1] = lag; a[p + 2] = shield; a[p + 3] = alpha;
    const c = bars.instanceColor.array, q = nBar * 3; c[q] = col.r; c[q + 1] = col.g; c[q + 2] = col.b;
    nBar++;
  }
  function pushBadge(X, Y, Z, s, lv, alpha, col) {
    if (nBadge >= MAX_BADGES) return;
    v0.set(X * sgn, Y, Z * sgn); if (topDown) v0.z -= barBack + 0.75;
    s0.set(s, s, 1); m0.compose(v0, baseQ, s0); m0.toArray(badges.instanceMatrix.array, nBadge * 16);
    const i = Math.min(15, Math.max(0, lv - 1)), a = badgeAttr.array, p = nBadge * 4; a[p] = i % 4; a[p + 1] = Math.floor(i / 4); a[p + 2] = alpha;
    const c = badges.instanceColor.array, q = nBadge * 3; c[q] = col.r; c[q + 1] = col.g; c[q + 2] = col.b;
    nBadge++;
  }

  // ---- actors, every frame ----
  function updateLive(e, u, S, alpha, dt, vdt) {
    const a = e.actor, st = e.st, root = a.root, now = S.t + alpha;
    const x = u.px + (u.x - u.px) * alpha, y = u.py + (u.y - u.py) * alpha;
    e.x = x; e.y = y;
    const X = x - W / 2, Z = H / 2 - y;
    e.fly += (u.z - e.fly) * Math.min(1, dt * 8);
    root.position.set(X / e.vis, e.fly * FLY_H / e.vis, Z / e.vis);
    let dy = faceYaw(u) - e.yaw; dy -= Math.round(dy / TAU) * TAU;
    e.yaw += dy * Math.min(1, dt * (e.big ? 5 : 11)); root.rotation.y = e.yaw;
    const dx = u.x - u.px, dz = u.y - u.py; let sp = Math.sqrt(dx * dx + dz * dz) * TICK; if (sp > 30) sp = 0;
    e.speed += (sp - e.speed) * Math.min(1, dt * 10);
    // Going underground: the fighter keeps animating for a moment (his dive), then is hidden until he comes back up.
    if (u.gone) e.goneT += dt; else e.goneT = 0;
    const gone = e.goneT > 0.35; root.visible = !gone;
    st.t = time; st.dt = vdt; st.speed = e.speed; st.moving = !!u.moving;
    const at = (now - u.at) / TICK, dur = Math.max(0.3, u.int * 0.95);
    st.attack = at >= 0 && at < dur ? at : -1; st.attackDur = dur;
    st.hurt = Math.min(9, Math.max(0, (now - u.hurt) / TICK));
    st.stunned = u.stun > 0; st.frozen = u.ice > 0; st.burning = u.burn > 0 || u.blaze > 0; st.raging = !!u.rage; st.hasted = u.haste > 0;
    st.slowed = u.slow > 0; st.rooted = u.root > 0; st.shielded = u.shield > 0; st.huge = !!u.huge;
    st.spawn = u.dep > 0 ? sat(1 - (u.dep - alpha) / e.dep0) : 1; st.z = u.z; st.u = u; st.S = S;
    if (!gone && !e.broken) { try { a.update(st); } catch (err) { e.broken = true; warnOnce('update:' + e.card, `update() of "${e.card}" failed`, err); } }
    if (gone) return;
    if (e.fold) e.fold.sync();
    if (u.gone) return;                             // diving: no ring, no bar
    // ring, bar, badge
    const r = u.r, ringA = st.spawn;
    // Real shadows for fighters only at high quality (they double the triangles drawn); a soft blob otherwise.
    const cast = shadowsOn && (fighterShadows || e.big > 0);
    if (e.fold && e.fold.mesh.castShadow !== cast) e.fold.mesh.castShadow = cast;
    if (!cast) pushRing(X, Z, r * 1.25, 3, 0.9 * ringA * (1 - 0.45 * sat(e.fly)), COL.black, 0.03);
    pushRing(X, Z, r + 0.12, u.z > 0.3 ? 1 : 0, ringA, e.col, 0.045);
    const hp = sat(u.hp / u.max);
    if (hp > e.lag) e.lag = hp; else e.lag += (hp - e.lag) * Math.min(1, dt * 3.5);
    const show = u.dep <= 0 && (e.big > 0 || hp < 0.995 || u.shield > 0);
    e.barA += ((show ? 1 : 0) - e.barA) * Math.min(1, dt * 10);
    const top = e.height * e.vis * (st.huge && !e.big ? 1.45 : 1) + e.fly * FLY_H;
    barBack = r + 0.55;
    if (e.barA > 0.02) {
      const w = e.big === 2 ? 3.0 : e.big === 1 ? 2.3 : Math.min(2.2, Math.max(0.85, r * 2.3)), h = e.big ? 0.27 : 0.17;
      pushBar(X, top + (e.big ? 0.5 : 0.34), Z, w, h, hp, e.lag, sat(u.shield / u.max), e.barA, e.col);
    }
    if (e.badgeT < 2.6) {
      e.badgeT += dt;
      const t = e.badgeT, pop = t < 0.18 ? 0.6 + 0.4 * (t / 0.18) + 0.25 * Math.sin(t / 0.18 * PI) : 1, al = sat(t / 0.12) * sat((2.6 - t) / 0.45);
      pushBadge(X, top + 0.95, Z, 0.9 * pop, e.badge, al, e.col);
    }
  }
  function syncActors(S, alpha, dt, vdt) {
    stamp++;
    const us = S.units;
    for (let i = 0; i < us.length; i++) {
      const u = us[i]; if (u.dead) continue;
      let e = byId.get(u.id);
      if (!e) e = addActor(u, S);
      if (e.dead) continue;
      e.u = u; e.stamp = stamp;
      updateLive(e, u, S, alpha, dt, vdt);
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (e.dead) {
        if (e.dk >= 1) continue;                   // the remains of a hand or heart stay where they fell
        e.dk = Math.min(1, e.dk + vdt / (e.actor.deathTime || 1.4));
        e.st.t = time; e.st.dt = vdt; e.st.attack = -1; e.st.hurt = 9;
        if (!e.broken) { try { e.actor.death(e.dk, e.st); } catch (err) { e.broken = true; warnOnce('death:' + e.card, `death() of "${e.card}" failed`, err); e.dk = 1; } }
        if (e.fold) e.fold.sync();
        const fade = 1 - sat(e.dk * 4);
        if (fade > 0.01) pushRing(e.x - W / 2, H / 2 - e.y, e.radius + 0.12, 0, fade, e.col, 0.045);
        if (e.dk >= 1 && !e.keep) removeAt(i);
      } else if (e.stamp !== stamp) removeAt(i);     // left the battle without dying (skinned, or state replaced)
    }
  }

  // ---- ghost (placement preview) ----
  const ghost = { on: false, card: null, x: 0, y: 0, ok: true, unit: 0, built: null, okShown: null, spec: null, n: 0 };
  const ghostMat = [new THREE.MeshBasicMaterial({ color: GHOST_OK, transparent: true, opacity: 0.5, fog: false }), new THREE.MeshBasicMaterial({ color: GHOST_BAD, transparent: true, opacity: 0.5, fog: false })];
  const ghostSt = makeSt();
  function clearGhostModels() {
    for (let i = ghostRoot.children.length - 1; i >= 0; i--) { const c = ghostRoot.children[i]; ghostRoot.remove(c); disposeOwnPaint(c); }
    ghost.built = null; ghost.okShown = null;
  }
  function buildGhost(card) {
    clearGhostModels();
    const C = CARDS[card]; ghost.spec = C || null; ghost.built = card;
    if (!C || C.type === 'spell') return;
    const form = FORM[card] || ONE, f = viewSide ? -1 : 1;
    for (const o of form) {
      const id = o[2] || card, a = buildActor(id, 'me');
      ghostSt.t = 0; ghostSt.dt = 0.016; ghostSt.spawn = 1; ghostSt.z = (CARDS[id] || TOKENS[id]).fly ? 1 : 0; ghostSt.u = null; ghostSt.S = null;
      try { a.update(ghostSt); } catch (e) { /* a still figure is enough for a ghost */ }
      a.root.position.set(o[0] * f, ghostSt.z * FLY_H, -o[1] * f); a.root.rotation.y = viewSide ? 0 : PI;
      a.root.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; if (m.material && m.material.userData && m.material.userData.isPaint && m.material !== ghostMat[0]) { /* private copies are freed below */ } } });
      disposeOwnPaint(a.root);
      ghostRoot.add(a.root);
    }
  }
  function tintGhost(ok) {
    const m = ghostMat[ok ? 0 : 1];
    ghostRoot.traverse(o => { if (o.isMesh) o.material = m; });
    ghost.okShown = ok;
  }
  function setGhost(g) {
    if (!g || !g.card || mode !== 'battle') { ghost.on = false; ghostRoot.visible = false; return; }
    ghost.on = true; ghost.x = g.x; ghost.y = g.y; ghost.ok = g.ok !== false; ghost.unit = g.unit || 0;
    if (ghost.card !== g.card || ghost.built !== g.card) { ghost.card = g.card; buildGhost(g.card); }
    if (ghost.okShown !== ghost.ok) tintGhost(ghost.ok);
    ghostRoot.position.set(g.x - W / 2, 0, H / 2 - g.y);
    ghostRoot.visible = !ghost.unit && ghostRoot.children.length > 0;
  }
  function drawGhost() {
    if (!ghost.on) return;
    const C = ghost.spec, X = ghost.x - W / 2, Z = H / 2 - ghost.y, col = ghost.ok ? COL.ok : COL.bad;
    if (ghost.unit) {
      const e = byId.get(ghost.unit);
      if (e && !e.dead) { pushRing(e.x - W / 2, H / 2 - e.y, e.u.r + 0.3, 2, 1, COL.lift, 0.06); return; }
    }
    if (!C) return;
    if (C.type === 'spell') { pushRing(X, Z, C.rad || 1.5, 4, 1, col, 0.06); return; }
    pushRing(X, Z, (C.r || 0.4) * (FORM[ghost.card] ? 2.6 : 1) + 0.15, 4, 0.9, col, 0.06);
    if (C.range > 1.6) pushRing(X, Z, C.range + (C.r || 0), 5, 1, col, 0.06);
    if (C.min) pushRing(X, Z, C.min, 5, 0.6, col, 0.06);
  }

  // ---- mood ----
  // Takes the ground module's mood ({ sky, fog: { color }, key: { color, intensity, pos }, fill: { sky, ground, intensity },
  // rim: { color, intensity, pos }, exposure }; positions in viewer space, +Z = the near end) or this file's own MOODS.
  const fieldBox = [[-7.8, 0], [7.8, 0], [-7.8, 4.2], [7.8, 4.2]], up = new THREE.Vector3(0, 1, 0), lm = new THREE.Matrix4();
  function fitShadow() {                            // the smallest shadow box that still covers the whole field
    const c = key.shadow.camera;
    lm.lookAt(key.position, key.target.position, up).setPosition(key.position).invert();
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < 8; i++) {
      const b = fieldBox[i >> 1]; v0.set(b[0], b[1], i & 1 ? 13.9 : -13.9).applyMatrix4(lm);
      x0 = Math.min(x0, v0.x); x1 = Math.max(x1, v0.x); y0 = Math.min(y0, v0.y); y1 = Math.max(y1, v0.y); z0 = Math.min(z0, v0.z); z1 = Math.max(z1, v0.z);
    }
    c.left = x0; c.right = x1; c.bottom = y0; c.top = y1; c.near = Math.max(0.5, -z1 - 6); c.far = -z0 + 2; c.updateProjectionMatrix();
  }
  function applyMood(m) {
    const d = MOODS[cfgNow && MOODS[cfgNow.arena] ? cfgNow.arena : 'moor'];
    mood = m || d;
    const fill = mood.fill || null, f = mood.fog || d.fog, k = mood.key || d.key, r = mood.rim || d.rim;
    scene.background.set(mood.bg != null ? mood.bg : fill && mood.sky != null ? mood.sky : d.bg);
    scene.fog.color.set(f.color != null ? f.color : d.fog.color); fogAmount = f.amount != null ? Math.min(0.6, Math.max(0, f.amount)) : d.fog.amount;
    key.color.set(k.color != null ? k.color : d.key.color); key.intensity = k.intensity != null ? k.intensity : d.key.intensity;
    rim.color.set(r.color != null ? r.color : d.rim.color); rim.intensity = (r.intensity != null ? r.intensity : d.rim.intensity) * RIM_GAIN;
    if (k.pos) key.position.set(k.pos[0], k.pos[1], k.pos[2]).normalize().multiplyScalar(42); else key.position.set(9, 22, 12).normalize().multiplyScalar(42);
    if (r.pos) rim.position.set(r.pos[0], r.pos[1], r.pos[2]); else rim.position.set(-9, 10, -16);
    if (fill) { hemi.color.set(fill.sky); hemi.groundColor.set(fill.ground); hemi.intensity = fill.intensity; }
    else { hemi.color.set(mood.sky != null ? mood.sky : d.sky); hemi.groundColor.set(mood.floor != null ? mood.floor : d.floor); hemi.intensity = mood.ambient != null ? mood.ambient : d.ambient; }
    renderer.toneMappingExposure = mood.exposure || 1.2;
    fitShadow(); applyFog();
  }

  // ---- giants ----
  function makeGiant(id, team, twin) {
    let g = null;
    try { if (GI && GI.buildGiant) g = GI.buildGiant(id, { team, gore, twin }); } catch (e) { warnOnce('giant:' + id, `the giant "${id}" failed, using a stand-in`, e); }
    if (!g || !g.root) g = standGiant(id);
    g.fold = null;
    if (!g.standIn) { try { g.fold = skinActor(g.root, null); } catch (e) { warnOnce('fold:giant', 'could not fold the giant into one mesh', e); } }
    return g;
  }
  function dropGiant(g) { if (!g) return; if (g.root.parent) g.root.parent.remove(g.root); disposeTree(g.root, true); if (g.fold) { g.fold.dispose(); g.fold = null; } if (g.dispose) g.dispose(); }
  let menuGiant = null, menuId = null;

  // ---- lifecycle ----
  let shadowsOn = true, fighterShadows = true;
  function end() {
    for (let i = list.length - 1; i >= 0; i--) removeAt(i);
    byId.clear(); pendingBadge.clear();
    clearGhostModels(); ghost.on = false; ghost.card = null; ghostRoot.visible = false;
    if (fx) { try { fx.clear(); if (fx.dispose) fx.dispose(); } catch (e) { warnOnce('fx:end', 'fx clean-up failed', e); } if (fx.root) { field.remove(fx.root); disposeTree(fx.root, true); } fx = null; }
    if (ground) { field.remove(ground.root); try { if (ground.dispose) ground.dispose(); } catch (e) { warnOnce('ground:end', 'ground clean-up failed', e); } disposeTree(ground.root, true); ground = null; }
    for (let s = 0; s < 2; s++) { dropGiant(giants[s]); giants[s] = null; }
    ownSeen.fill(255); rings.count = bars.count = badges.count = 0;
    trauma = 0; slowT = 0; pushK = 0; pushOn = false; giantDie = -1; deployOn = false;
    field.visible = false; cfgNow = null;
    if (mode === 'battle') { mode = 'idle'; if (PO && PO.pausePortraits) PO.pausePortraits(false); }
  }
  function begin(cfg, viewPlayerIndex, S) {
    end(); menu(null);
    cfgNow = cfg; view = viewPlayerIndex | 0; viewSide = S.players[view] ? S.players[view].side : 0; sgn = viewSide ? -1 : 1;
    fxCtx.viewSide = viewSide; fxCtx.viewPlayer = view; fxCtx.gore = gore;
    field.rotation.y = viewSide ? PI : 0; field.visible = true; mode = 'battle';
    if (PO && PO.pausePortraits) PO.pausePortraits(true);
    try { if (GR && GR.buildGround) ground = GR.buildGround(cfg, viewSide); } catch (e) { warnOnce('ground', 'the ground failed, using a stand-in', e); ground = null; }
    if (!ground || !ground.root) ground = standGround(cfg, viewSide);
    field.add(ground.root);
    applyMood(ground.mood || MOODS[cfg.arena]);
    try { if (FX && FX.createFx) { fx = FX.createFx(fxCtx); if (fx && fx.root) field.add(fx.root); if (fx && fx.setQuality) fx.setQuality(FX_Q[level]); } } catch (e) { warnOnce('fx', 'effects failed to start', e); fx = null; }
    if (!topDown) {
      const foe = 1 - viewSide, ids = S.side[foe].map(i => S.players[i].giant);
      const g = giants[foe] = makeGiant(ids[0], 'foe', ids[1]);
      g.root.position.set(0, g.standIn ? -0.6 : 0, -(H / 2 + (GI && GI.GIANT_BACK > 0 ? GI.GIANT_BACK : 3.6))); scene.add(g.root);
    }
    for (let i = 0; i < S.units.length; i++) { const u = S.units[i]; if (!u.dead && !byId.has(u.id)) addActor(u, S); }
    syncOwners(S, false);
    applyQuality();
  }
  function syncOwners(S, animate) {
    const own = S.own;
    for (let i = 0; i < own.length; i++) if (own[i] !== ownSeen[i]) { ownSeen[i] = own[i]; try { ground.setOwner(i, own[i], animate); } catch (e) { warnOnce('ground:own', 'ground.setOwner failed', e); } }
  }
  function onEvents(events, S) {
    if (mode !== 'battle' || !events) return;
    let packCard = null, packSide = -1;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (fx) { try { fx.onEvent(e, S); } catch (err) { warnOnce('fx:' + e.k, `fx.onEvent("${e.k}") failed`, err); } }
      if (e.k === 'spawn') {
        if (CARDS[e.card] && !(packCard === e.card && packSide === e.side)) {   // one badge for a whole pack
          const u = findUnit(S, e.id), P = u && S.players[u.p];
          if (P && !u.skin) pendingBadge.set(e.id, (P.lv && P.lv[e.card]) || 1);
          packCard = e.card; packSide = e.side;
        }
      } else if (e.k === 'die') {
        const a = byId.get(e.id);
        if (a && !a.dead) { a.dead = true; a.dk = 0; if (a.u) { a.x = a.u.x; a.y = a.u.y; } }
        pendingBadge.delete(e.id);
        if (e.card === 'heart') {
          pushAt.set((e.x - W / 2) * sgn, 0, (H / 2 - e.y) * sgn); pushOn = true; slowmo(2.8); shake(0.7);
          giantDie = 0; giantDieSide = e.side;
        } else if (e.card === 'hand') shake(0.45);
      } else if (e.k === 'hit') {
        if ((e.card === 'hand' || e.card === 'heart') && giants[e.side] && time - flinchAt > 0.35) { flinchAt = time; try { giants[e.side].flinch(); } catch (err) { warnOnce('giant:flinch', 'giant.flinch failed', err); } }
      } else if (e.k === 'wrath') {
        if (giants[e.side]) { try { giants[e.side].wrath(); } catch (err) { warnOnce('giant:wrath', 'giant.wrath failed', err); } }
        shake(0.3);
      }
    }
  }
  function findUnit(S, id) { const us = S.units; for (let i = us.length - 1; i >= 0; i--) if (us[i].id === id) return us[i]; return null; }

  function updateGiants(S, alpha, dt, vdt) {
    for (let s = 0; s < 2; s++) {
      const g = giants[s]; if (!g) continue;
      // What the giant watches: the enemy fighter deepest in its ground, else the middle of the field.
      let best = null, bd = 1e9, heart = null, other = null, hands = 0;
      if (S) for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (u.card === 'heart') { if (u.side === s) heart = u; else other = u; continue; }
        if (u.card === 'hand' && u.side === s && !u.dead) hands++;
        if (u.side === s || u.struct || u.gone) continue;
        const d = s ? H - u.y : u.y; if (d < bd) { bd = d; best = u; }
      }
      if (best) giantSt.look.set((best.x - W / 2) * sgn, 1, (H / 2 - best.y) * sgn); else giantSt.look.set(0, 1, 0);
      giantSt.t = time; giantSt.dt = vdt; giantSt.S = S; giantSt.alpha = alpha; giantSt.hp = heart ? sat(heart.hp / heart.max) : 0; giantSt.hands = hands; giantSt.menu = false;
      giantSt.lead = Math.max(-1, Math.min(1, (giantSt.hp - (other ? sat(other.hp / other.max) : 0)) * 2));
      try {
        if (giantDie >= 0 && giantDieSide === s) { giantDie = Math.min(1, giantDie + vdt / 2.4); g.die(giantDie); if (!g.standIn && giantDie < 1) g.update(giantSt); }
        else g.update(giantSt);
      } catch (e) { warnOnce('giant:update', 'the giant failed while animating', e); }
      if (g.fold) g.fold.sync();
    }
  }

  function render() {
    vigMat.uniforms.uTime.value = time; ringMat.uniforms.uTime.value = time;
    if (composer) composer.render(); else renderer.render(scene, camera);
  }
  function frame(S, alpha, dt) {
    if (disposed) return;
    measure(dt);
    dt = dt > 0 ? Math.min(dt, 0.1) : 0;
    if (slowT > 0) slowT = Math.max(0, slowT - dt);
    const vdt = dt * timeScale();
    time += vdt;
    nRing = nBar = nBadge = 0;
    renderer.info.reset();
    placeCamera(dt);
    if (mode === 'battle' && S) {
      shadowsOn = key.castShadow; fighterShadows = level >= 2;
      syncOwners(S, true);
      syncActors(S, alpha || 0, dt, vdt);
      if (!fx) drawZones(S);
      drawGhost();
      updateGiants(S, alpha || 0, dt, vdt);
      groundSt.t = time; groundSt.dt = vdt; groundSt.S = S; groundSt.alpha = alpha || 0;
      try { if (ground.update) ground.update(groundSt); } catch (e) { warnOnce('ground:update', 'ground.update failed', e); }
      if (fx) { try { fx.sync(S, alpha || 0, vdt); } catch (e) { warnOnce('fx:sync', 'fx.sync failed', e); } }
    } else if (mode === 'menu' && menuGiant) {
      giantSt.t = time; giantSt.dt = vdt; giantSt.S = null; giantSt.alpha = 0; giantSt.hp = 1; giantSt.hands = 2; giantSt.lead = 0.3; giantSt.menu = true;
      giantSt.look.set(Math.sin(time * 0.23) * 5, 2 + Math.sin(time * 0.31) * 1.5, 26);
      try { menuGiant.update(giantSt); } catch (e) { warnOnce('giant:update', 'the giant failed while animating', e); }
      if (menuGiant.fold) menuGiant.fold.sync();
    }
    rings.count = nRing; bars.count = nBar; badges.count = nBadge;
    if (nRing) { rings.instanceMatrix.needsUpdate = true; rings.instanceColor.needsUpdate = true; ringAttr.needsUpdate = true; }
    if (nBar) { bars.instanceMatrix.needsUpdate = true; bars.instanceColor.needsUpdate = true; barAttr.needsUpdate = true; }
    if (nBadge) { badges.instanceMatrix.needsUpdate = true; badges.instanceColor.needsUpdate = true; badgeAttr.needsUpdate = true; }
    render();
  }
  function drawZones(S) {                           // only while the effects module is missing: show where zones are
    const zs = S.zones;
    for (let i = 0; i < zs.length; i++) { const z = zs[i]; pushRing(z.x - W / 2, H / 2 - z.y, z.rad || 1, 4, 0.7, zoneCol[z.kind] || COL.ok, 0.05); }
  }

  // ---- input ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function toField(clientX, clientY) {
    const b = canvas.getBoundingClientRect(); if (!b.width || !b.height) return null;
    ndc.set((clientX - b.left) / b.width * 2 - 1, 1 - (clientY - b.top) / b.height * 2);
    camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(plane, v1)) return null;
    const x = v1.x * sgn + W / 2, y = H / 2 - v1.z * sgn;
    if (x < -1.5 || x > W + 1.5 || y < -1.5 || y > H + 1.5) return null;
    return { x: Math.min(W, Math.max(0, x)), y: Math.min(H, Math.max(0, y)) };
  }

  // ---- menu and portraits ----
  function menu(id) {
    if (id === menuId && (id == null || menuGiant)) return;
    if (menuGiant) { dropGiant(menuGiant); menuGiant = null; }
    menuId = id || null; menuRoot.visible = !!id;
    if (!id) { if (mode === 'menu') mode = 'idle'; return; }
    if (mode === 'battle') end();
    mode = 'menu'; cfgNow = null; applyMood(MOODS.moor); scene.background.set(MENU_BG); scene.fog.color.set(MENU_BG);
    menuGiant = makeGiant(id, 'me'); menuGiant.root.position.set(0, 0, 0); menuRoot.add(menuGiant.root);
    if (!menuFloor) {                               // a pool of dim light on the ground that dies away into the dark: no horizon
      const g = new THREE.RingGeometry(0.01, 26, 48, 10).rotateX(-PI / 2), ps = g.attributes.position, col = new Float32Array(ps.count * 3);
      const a = new THREE.Color(0x2b2826), b = new THREE.Color(MENU_BG), c = new THREE.Color();
      for (let n = 0; n < ps.count; n++) { const k = smooth(1 - Math.hypot(ps.getX(n), ps.getZ(n) * 1.25) / 26); c.copy(b).lerp(a, k * k); col[n * 3] = c.r; col[n * 3 + 1] = c.g; col[n * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      menuFloor = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false })); menuRoot.add(menuFloor);
    }
  }
  let menuFloor = null;
  const portraits = new Map();
  function portrait(kind, id, px = 256) {
    const k = kind + ':' + id + ':' + px;
    let url = portraits.get(k); if (url) return url;
    let done = true;
    try {
      if (PO && PO.renderPortrait) { const c = PO.renderPortrait(renderer, kind, id, px, { gore }); if (c && c.toDataURL) { url = c.toDataURL('image/png'); done = c.done !== false; } }
    } catch (e) { warnOnce('portrait:' + kind + id, `portrait of ${kind} "${id}" failed, using a stand-in`, e); }
    if (!url) url = standPortrait(kind, id, px);
    if (done) portraits.set(k, url);                // an unfinished one is asked for again next time
    return url;
  }
  function standPortrait(kind, id, px) {
    const c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d');
    const gr = g.createRadialGradient(px / 2, px * 0.42, px * 0.05, px / 2, px / 2, px * 0.75);
    const tint = kind === 'giant' && GIANTS[id] ? GIANTS[id].color : '#6b6257';
    gr.addColorStop(0, '#2b2724'); gr.addColorStop(1, '#0b0a0a'); g.fillStyle = gr; g.fillRect(0, 0, px, px);
    g.fillStyle = tint; g.globalAlpha = 0.55; g.beginPath(); g.arc(px / 2, px * 0.4, px * 0.17, 0, TAU); g.fill(); g.fillRect(px * 0.27, px * 0.6, px * 0.46, px * 0.4); g.globalAlpha = 1;
    const name = kind === 'giant' ? (GIANTS[id] || {}).name : (CARDS[id] || TOKENS[id] || {}).name;
    g.fillStyle = '#cfc6b4'; g.textAlign = 'center'; g.font = `700 ${Math.round(px * 0.1)}px "Arial Narrow", sans-serif`; g.fillText(name || id, px / 2, px * 0.93, px * 0.92);
    return c.toDataURL('image/png');
  }

  function setOptions(o) {
    if (!o) return;
    if (o.gore != null && !!o.gore !== gore) { gore = !!o.gore; fxCtx.gore = gore; if (fx && fx.setGore) fx.setGore(gore); if (PO && PO.clearPortraits) { PO.clearPortraits(); portraits.clear(); } }
    if (o.grain != null) grain = !!o.grain;
    vigMat.uniforms.uGrain.value = grain ? 0.07 : 0;
    if (o.topDown != null && !!o.topDown !== topDown) {
      topDown = !!o.topDown;
      for (let s = 0; s < 2; s++) if (giants[s]) giants[s].root.visible = !topDown;
      fitCamera();
    }
    if (o.quality != null) { setQuality(o.quality); applyQuality(); }
  }
  function showDeploy(on) {
    deployOn = !!on;
    if (ground && ground.showDeploy) { try { ground.showDeploy(deployOn ? viewSide : null); } catch (e) { warnOnce('ground:deploy', 'ground.showDeploy failed', e); } }
  }
  function info() {
    const r = renderer.info.render;
    return { quality: QUALITY[level].name, auto, calls: r.calls, triangles: r.triangles, actors: list.length, missing: missing.slice(), geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs ? renderer.info.programs.length : 0 };
  }
  function dispose() {
    if (disposed) return;
    end(); menu(null);
    disposed = true;
    if (menuFloor) { menuFloor.geometry.dispose(); menuFloor.material.dispose(); }
    killComposer();
    for (const m of [rings, bars, badges]) { m.geometry.dispose(); m.material.dispose(); m.dispose(); }
    badgeTex.dispose(); vignette.geometry.dispose(); vigMat.dispose(); ghostMat[0].dispose(); ghostMat[1].dispose();
    if (key.shadow.map) key.shadow.map.dispose();
    env.dispose(); scene.environment = null;
    if (SG) { for (const k in SG) SG[k].dispose(); SG = null; }
    for (const m of SM.values()) m.dispose(); SM.clear();
    portraits.clear();
    renderer.renderLists.dispose(); renderer.dispose();
  }

  setQuality(opts.quality == null ? 'auto' : opts.quality);
  vigMat.uniforms.uGrain.value = grain ? 0.07 : 0;
  applyQuality();

  return {
    begin, onEvents, frame, toField, setGhost, showDeploy, menu, portrait, setOptions, end, resize, dispose, shake, slowmo, info,
    get timeScale() { return timeScale(); },
    renderer, scene, camera, field,
  };
}
