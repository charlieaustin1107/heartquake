// HEARTQUAKE effects: everything that flies, burns, bleeds, cracks or falls from the sky.
// =====================================================================================================================
//   const fx = createFx(ctx);  stage.field.add(fx.root);
//   fx.onEvent(e, S)        for every entry of S.events, right after each sim step
//   fx.sync(S, alpha, dt)   once per animation frame (alpha blends px,py -> x,y; dt in real seconds)
//   fx.clear()              wipe everything (new match)
//   fx.setGore(bool)  fx.setQuality(0.35..1)  fx.stats() -> { particles, decals }     (extras)
// ctx (all optional): gore (true), shake(amount 0..1), slowmo(seconds), viewSide (0) or teamOf(side) -> 'me'|'foe'|'ally',
//   height(u) -> top of that fighter in paces (else a guess from the card), flyHeight (1.6: how far the stage lifts a
//   flyer at z = 1; must match the stage), groundY (0).
// Call onEvent for every event BEFORE the frame's sync, and sync every frame, so an impact is drawn on the step it lands.
// Damage numbers take the colour of whoever dealt them (yours ember, theirs blue); over 250 they are big.
// fx.root lives in FIELD space: X = x - 7, Z = 13 - y, Y up. Put it inside the group the stage turns for a side-1 viewer.
//
// HOW IT IS BUILT. Six instanced draw calls carry almost everything, and none of them is simulated on the CPU:
//   particles (billboards: position, velocity, gravity, drag, colour and size ramps are solved in the vertex shader from a
//   birth time), ribbons (camera-facing segments: lightning, chains, jets, trails), ground rings (shock waves, glows,
//   shadows, cracks), ground decals (blood that dries), digits (damage numbers), plus a "live" twin of the first three that
//   is rewritten every frame for things that follow the sim (status marks, zones, projectiles). A birth time in the future
//   is a free delay, so nothing here schedules callbacks. Hard budgets: every pool is a ring that overwrites its oldest.
//   Only gibs, spikes, the fist and a few zone meshes are real lit meshes, all pooled and built once.
import * as THREE from '../../vendor/three.min.js';
import { HEXES } from '../sim/sim.js';

const TEAM = { me: 0xff7a2a, foe: 0x3fa9ff, ally: 0xffc24a };
const TICK = 20, GRAV = 13;
const _c = new THREE.Color();
const lin = hex => { _c.setHex(hex); return [_c.r, _c.g, _c.b]; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sat = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// linear-space palette (a restrained one: dark reds, bone, ash, iron sparks; hot colours only for real fire and lightning)
const C = {
  blood: lin(0x5e0707), bloodL: lin(0xb3120f), bloodD: lin(0x2a0404), ash: lin(0x8a8782), ashD: lin(0x34322f), bone: lin(0xd9cfb6),
  fire1: lin(0xffd27a), fire2: lin(0xff6a1a), fire3: lin(0x7a1604), smoke: lin(0x242120), smokeL: lin(0x4f4944), dust: lin(0x6a5c4d),
  dirt: lin(0x7a5e42), spark: lin(0xffc27a), white: lin(0xfff4e0), ice: lin(0xc6e8ff), iceD: lin(0x4f97c8), void1: lin(0x8a5be0),
  voidD: lin(0x06040c), water: lin(0x1f5d66), waterL: lin(0xc4e2e0), bile: lin(0x8f9a33), zap: lin(0x4aa2ff), cloud: lin(0x39424f), cloudD: lin(0x15191f), iron: lin(0x5a5854), wood: lin(0x6b4a2b),
  woodL: lin(0xa98a5c), stone: lin(0x77716a), lava: lin(0xff7a1c), soul: lin(0xcbb9f5), brass: lin(0xd09a45), heal: lin(0x9bc25a),
  black: lin(0x08080a), raven: lin(0x121318), ravenL: lin(0x2b2f3a), skin: lin(0xb98a6a), gas: lin(0x6f7a2a), rain: lin(0x9db6c4), tar: lin(0x0c0b0b),
  ghost: lin(0xb4f0c0), fireA: lin(0xff9a38), me: lin(TEAM.me), foe: lin(TEAM.foe), ally: lin(TEAM.ally), grey: lin(0x8c8780),
};

// ---------------------------------------------------------------------------------------------------------------------
// textures (drawn once; no image files)
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, mip = true) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = mip;
  t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 2; return t;
}
function seeded(s) { return () => { s = (s * 1664525 + 1013904223) | 0; return (s >>> 0) / 4294967296; }; }

// 4 x 4 sprite sheet. Shapes are white (tinted per particle) unless they need their own dark features.
export const CELL = { soft: 0, smoke: 1, drop: 2, streak: 3, flame: 4, chunk: 5, feather: 6, raven: 7, skull: 8, tooth: 9, ring: 10, scream: 11, shard: 12, splinter: 13, raven2: 14, flake: 15 };
function spriteSheet() {
  const N = 128, cv = canvas(N * 4, N * 4), g = cv.getContext('2d'), r = seeded(7);
  const cell = (i, f) => { g.save(); g.translate((i % 4) * N + N / 2, Math.floor(i / 4) * N + N / 2); g.scale(N * 0.43, N * 0.43); f(); g.restore(); };
  const glow = (x, y, rad, a, stops) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); for (const s of stops) gr.addColorStop(s[0], `rgba(255,255,255,${s[1] * a})`); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); };
  const poly = (pts, fill) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = fill; g.fill(); };
  const GAUSS = [[0, 1], [0.25, 0.72], [0.5, 0.34], [0.75, 0.1], [1, 0]];
  cell(0, () => glow(0, 0, 1, 1, GAUSS));
  cell(1, () => { for (let i = 0; i < 9; i++) { const a = r() * 6.3, d = r() * 0.42; glow(Math.cos(a) * d, Math.sin(a) * d, 0.34 + r() * 0.22, 0.5, [[0, 1], [0.5, 0.6], [1, 0]]); } });
  cell(2, () => glow(0, 0, 0.9, 1, [[0, 1], [0.7, 1], [0.86, 0.75], [1, 0]]));
  cell(3, () => { g.scale(0.2, 1); glow(0, 0, 1, 1, [[0, 1], [0.3, 0.8], [0.7, 0.25], [1, 0]]); });
  cell(4, () => { for (let i = 0; i < 6; i++) { const k = i / 5; glow(Math.sin(k * 5) * 0.08, 0.45 - k * 1.15, 0.5 - k * 0.36, 0.55, [[0, 1], [0.6, 0.5], [1, 0]]); } });
  cell(5, () => { poly([[-0.7, -0.2], [-0.25, -0.75], [0.5, -0.6], [0.8, 0.05], [0.35, 0.7], [-0.45, 0.6]], '#fff'); poly([[-0.25, -0.75], [0.5, -0.6], [0.1, -0.05], [-0.7, -0.2]], '#b9b9b9'); poly([[0.1, -0.05], [0.8, 0.05], [0.35, 0.7]], '#dcdcdc'); });
  cell(6, () => { g.beginPath(); g.moveTo(0, -0.95); g.bezierCurveTo(0.42, -0.5, 0.36, 0.3, 0.05, 0.62); g.lineTo(0, 0.95); g.lineTo(-0.05, 0.62); g.bezierCurveTo(-0.36, 0.3, -0.42, -0.5, 0, -0.95); g.fillStyle = '#cfcfcf'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(0, -0.9); g.lineTo(0, 0.95); g.stroke(); });
  const raven = up => { // flying away from the camera's left to right: body along x, wings up or down
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(0, 0, 0.42, 0.14, 0, 0, 7); g.fill();
    poly([[0.36, -0.08], [0.62, -0.12], [0.86, 0.0], [0.6, 0.05], [0.38, 0.08]], '#fff');   // head and beak
    poly([[-0.4, -0.06], [-0.92, 0.12], [-0.86, -0.02], [-0.95, -0.1], [-0.4, 0.06]], '#fff'); // tail
    const s = up ? -1 : 1;
    poly([[0.22, 0], [0.1, s * 0.5], [-0.05, s * 0.92], [-0.2, s * 0.7], [-0.28, s * 0.88], [-0.36, s * 0.6], [-0.48, s * 0.7], [-0.3, 0]], '#fff');
    poly([[0.15, 0], [0.3, -s * 0.2], [-0.1, -s * 0.34], [-0.3, 0]], '#e2e2e2');
  };
  cell(7, () => raven(true)); cell(14, () => raven(false));
  cell(8, () => { // skull
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(0, -0.18, 0.66, 0.62, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(-0.44, 0.2); g.lineTo(0.44, 0.2); g.lineTo(0.34, 0.82); g.lineTo(-0.34, 0.82); g.closePath(); g.fill();
    g.fillStyle = '#0b0908'; g.beginPath(); g.ellipse(-0.27, -0.1, 0.19, 0.22, 0.25, 0, 7); g.fill(); g.beginPath(); g.ellipse(0.27, -0.1, 0.19, 0.22, -0.25, 0, 7); g.fill();
    poly([[0, 0.14], [0.1, 0.36], [-0.1, 0.36]], '#0b0908');
    g.strokeStyle = '#0b0908'; g.lineWidth = 0.045; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * 0.13, 0.5); g.lineTo(i * 0.13, 0.82); g.stroke(); } g.beginPath(); g.moveTo(-0.38, 0.52); g.lineTo(0.38, 0.52); g.stroke();
  });
  cell(9, () => { // a knocked-out molar, root still bloody
    g.fillStyle = '#8a0d0b'; g.beginPath(); g.moveTo(-0.42, 0); g.quadraticCurveTo(-0.5, 0.75, -0.22, 0.92); g.quadraticCurveTo(-0.1, 0.6, 0, 0.3); g.quadraticCurveTo(0.1, 0.6, 0.22, 0.92); g.quadraticCurveTo(0.5, 0.75, 0.42, 0); g.closePath(); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-0.5, -0.55); g.quadraticCurveTo(-0.3, -0.95, 0, -0.72); g.quadraticCurveTo(0.3, -0.95, 0.5, -0.55); g.quadraticCurveTo(0.6, 0.05, 0.4, 0.3); g.lineTo(-0.4, 0.3); g.quadraticCurveTo(-0.6, 0.05, -0.5, -0.55); g.fill();
    g.fillStyle = '#d9d2c0'; g.beginPath(); g.ellipse(0.2, -0.2, 0.16, 0.34, 0, 0, 7); g.fill();
  });
  cell(10, () => { g.strokeStyle = '#fff'; g.lineWidth = 0.07; g.beginPath(); g.arc(0, 0, 0.86, 0, 7); g.stroke(); });
  cell(11, () => { // the thing in the lantern: head leads (+y is forward for stretched sprites, canvas y is down)
    for (let i = 0; i < 7; i++) { const k = i / 6; glow(Math.sin(k * 7) * 0.1, -0.4 + k * 1.25, 0.46 - k * 0.34, 0.6, [[0, 1], [0.55, 0.7], [1, 0]]); }
    g.fillStyle = '#060807'; g.beginPath(); g.ellipse(-0.17, -0.5, 0.09, 0.13, 0.3, 0, 7); g.fill(); g.beginPath(); g.ellipse(0.17, -0.5, 0.09, 0.13, -0.3, 0, 7); g.fill();
    g.beginPath(); g.ellipse(0, -0.2, 0.11, 0.2, 0, 0, 7); g.fill();
  });
  cell(12, () => { poly([[0, -0.95], [0.34, 0.1], [0.08, 0.9], [-0.3, 0.2]], '#fff'); poly([[0, -0.95], [0.34, 0.1], [0.02, 0.15]], '#c4c4c4'); });
  cell(13, () => { poly([[0, -0.98], [0.1, -0.1], [0.05, 0.95], [-0.09, 0.4]], '#fff'); poly([[0, -0.98], [0.1, -0.1], [0, 0.1]], '#c9c9c9'); });
  cell(15, () => { g.beginPath(); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, d = 0.5 + r() * 0.4; i ? g.lineTo(Math.cos(a) * d, Math.sin(a) * d) : g.moveTo(Math.cos(a) * d, Math.sin(a) * d); } g.closePath(); g.fillStyle = 'rgba(255,255,255,0.92)'; g.fill(); });
  return tex(cv);
}

// 4 x 4 ground decals, 256 px each. Alpha = shape, green = wet highlight (fades as the blood dries).
export const DECAL = { splat: 0, splat2: 1, spray: 2, spray2: 3, drops: 4, pool: 5, scorch: 6, burst: 7, cracks: 8, frost: 9, smear: 10, drip: 11 };
function decalSheet() {
  const N = 256, cv = canvas(N * 4, N * 4), g = cv.getContext('2d');
  const cell = (i, f) => { g.save(); g.beginPath(); g.rect((i % 4) * N, Math.floor(i / 4) * N, N, N); g.clip(); g.translate((i % 4) * N + N / 2, Math.floor(i / 4) * N + N / 2); g.scale(N * 0.46, N * 0.46); f(seeded(i * 77 + 5)); g.restore(); };
  const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const shine = (r, n, spread) => { g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgb(255,255,0)'; for (let i = 0; i < n; i++) { const x = (r() - 0.6) * spread, y = (r() - 0.6) * spread; g.beginPath(); g.ellipse(x, y, 0.03 + r() * 0.07, 0.012 + r() * 0.02, -0.6, 0, 7); g.fill(); } g.globalCompositeOperation = 'source-over'; };
  const body = (r, rad, lumps, arms, sats) => {
    g.fillStyle = 'rgb(255,0,0)';
    for (let i = 0; i < lumps; i++) { const a = r() * 6.283, d = r() * rad * 0.55; dot(Math.cos(a) * d, Math.sin(a) * d, rad * (0.35 + r() * 0.3)); }
    for (let i = 0; i < arms; i++) { const a = r() * 6.283, L = rad * (0.9 + r() * 0.9); let w = rad * (0.1 + r() * 0.1); for (let k = 0.35; k < 1; k += 0.035) { dot(Math.cos(a) * L * k, Math.sin(a) * L * k, w * (1.05 - k)); } dot(Math.cos(a) * L * 1.04, Math.sin(a) * L * 1.04, w * 0.5); }
    for (let i = 0; i < sats; i++) { const a = r() * 6.283, d = rad * (1.1 + r() * 0.9); if (d < 0.95) dot(Math.cos(a) * d, Math.sin(a) * d, 0.015 + r() * 0.04); }
  };
  cell(0, r => { body(r, 0.5, 12, 9, 16); shine(r, 5, 0.6); });
  cell(1, r => { body(r, 0.42, 9, 13, 22); shine(r, 4, 0.5); });
  const spray = (r, n) => { g.fillStyle = 'rgb(255,0,0)'; // thrown along +x: fat near the origin, long tapering tongues and beads ahead
    for (let i = 0; i < n; i++) { const y = (r() - 0.5) * 0.5, x0 = -0.8 + r() * 0.3, L = 0.6 + r() * 1.0, w = 0.05 + r() * 0.07; for (let k = 0; k < 1; k += 0.03) dot(x0 + L * k, y * (0.4 + k * 1.1), w * (1 - k * 0.85)); dot(x0 + L * 1.06, y * 1.6, w * 0.3); }
    for (let i = 0; i < 14; i++) dot(-0.2 + r() * 1.1, (r() - 0.5) * 0.9, 0.012 + r() * 0.03); dot(-0.62, 0, 0.2); };
  cell(2, r => { spray(r, 5); shine(r, 3, 0.5); });
  cell(3, r => { spray(r, 8); shine(r, 3, 0.5); });
  cell(4, r => { g.fillStyle = 'rgb(255,0,0)'; for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = r() * r() * 0.9; dot(Math.cos(a) * d, Math.sin(a) * d, 0.02 + r() * r() * 0.11); } shine(r, 3, 0.7); });
  cell(5, r => { g.fillStyle = 'rgb(255,0,0)'; g.beginPath(); for (let i = 0; i <= 48; i++) { const a = i / 48 * 6.283, d = 0.78 + Math.sin(a * 3 + 1) * 0.07 + Math.sin(a * 7 + 2) * 0.05 + Math.sin(a * 13) * 0.025; i ? g.lineTo(Math.cos(a) * d, Math.sin(a) * d) : g.moveTo(Math.cos(a) * d, Math.sin(a) * d); } g.fill(); body(r, 0.5, 0, 0, 14);
    g.globalCompositeOperation = 'source-atop'; g.strokeStyle = 'rgb(255,255,0)'; g.lineWidth = 0.035; g.beginPath(); g.arc(0.05, 0.05, 0.6, 3.5, 4.6); g.stroke(); g.globalCompositeOperation = 'source-over'; shine(r, 4, 0.7); });
  const soft = (x, y, rad, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(255,0,0,${a})`); gr.addColorStop(0.6, `rgba(255,0,0,${a * 0.5})`); gr.addColorStop(1, 'rgba(255,0,0,0)'); g.fillStyle = gr; dot(x, y, rad); };
  cell(6, r => { soft(0, 0, 0.95, 0.9); for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = 0.3 + r() * 0.5; soft(Math.cos(a) * d, Math.sin(a) * d, 0.1 + r() * 0.16, 0.5); } });
  cell(7, r => { soft(0, 0, 0.6, 1); for (let i = 0; i < 22; i++) { const a = r() * 6.283, L = 0.5 + r() * 0.45; for (let k = 0.2; k < 1; k += 0.06) soft(Math.cos(a) * L * k, Math.sin(a) * L * k, 0.11 * (1.1 - k), 0.55); } });
  cell(8, r => { g.strokeStyle = 'rgb(255,0,0)'; g.lineCap = 'round'; // cracks
    const crack = (x, y, a, L, w, d) => { let n = 0; while (L > 0 && n++ < 30) { const s = 0.07 + r() * 0.07, nx = x + Math.cos(a) * s, ny = y + Math.sin(a) * s; if (nx * nx + ny * ny > 0.92) return; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); x = nx; y = ny; a += (r() - 0.5) * 0.9; L -= s; w *= 0.93; if (d < 2 && r() < 0.22) crack(x, y, a + (r() < 0.5 ? 0.8 : -0.8), L * 0.6, w * 0.7, d + 1); } };
    for (let i = 0; i < 9; i++) crack(0, 0, i / 9 * 6.283 + r() * 0.4, 0.6 + r() * 0.4, 0.045, 0); soft(0, 0, 0.3, 0.8); });
  cell(9, r => { g.strokeStyle = 'rgba(255,0,0,0.8)'; g.lineCap = 'round'; soft(0, 0, 0.9, 0.55); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283 + r() * 0.2, L = 0.5 + r() * 0.42; g.lineWidth = 0.02; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * L, Math.sin(a) * L); g.stroke(); for (let k = 0.3; k < 0.95; k += 0.2) for (const s of [-1, 1]) { g.lineWidth = 0.012; g.beginPath(); g.moveTo(Math.cos(a) * L * k, Math.sin(a) * L * k); g.lineTo(Math.cos(a) * L * k + Math.cos(a + s) * 0.1, Math.sin(a) * L * k + Math.sin(a + s) * 0.1); g.stroke(); } } });
  cell(10, r => { g.fillStyle = 'rgb(255,0,0)'; for (let i = 0; i < 7; i++) { const y = (i - 3) * 0.07 + (r() - 0.5) * 0.04, x0 = -0.9 + r() * 0.25, x1 = 0.5 + r() * 0.42; for (let x = x0; x < x1; x += 0.03) dot(x, y + Math.sin(x * 5 + i) * 0.015, 0.04 * (1 - Math.abs(x) * 0.5)); } dot(-0.7, 0, 0.17); shine(r, 3, 0.4); });
  cell(11, r => { g.fillStyle = 'rgb(255,0,0)'; dot(0, 0, 0.42); for (let i = 0; i < 7; i++) { const a = r() * 6.283; dot(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.1 + r() * 0.1); } for (let i = 0; i < 6; i++) { const a = r() * 6.283, d = 0.6 + r() * 0.3; dot(Math.cos(a) * d, Math.sin(a) * d, 0.03 + r() * 0.04); } shine(r, 3, 0.35); });
  const t = tex(cv); t.colorSpace = THREE.NoColorSpace; return t;
}

function digitSheet() {
  const cv = canvas(1024, 128), g = cv.getContext('2d');
  g.font = '900 104px "Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  for (let i = 0; i < 10; i++) { const x = i * 102.4 + 51.2; g.save(); g.translate(x, 68); g.scale(0.92, 1); g.lineWidth = 17; g.strokeStyle = '#0a0706'; g.strokeText(String(i), 0, 0); g.fillStyle = '#fff'; g.fillText(String(i), 0, 0); g.restore(); }
  return tex(cv);
}

// ---------------------------------------------------------------------------------------------------------------------
// shaders
const TAIL = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * fa, fa * (1.0 - fadd));`;   // premultiplied: one blend mode does alpha and additive

const PART_VS = `
attribute vec4 aP, aV, aC, aD, aS, aM, aX;   // start+birth | velocity+life | colour+alpha | end colour+additive | size0,size1,gravity,drag | cell,stretch,rot,spin | fadeStart,stick,-,-
uniform float uT, uFloor;
varying vec2 vUv; varying vec4 vCol; varying float vAdd;
void main() {
  float age = uT - aP.w, life = aV.w, k = age / max(life, 1e-4);
  if (age < 0.0 || k >= 1.0 || life <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float drag = aS.w, e = exp(-drag * age), ft = drag > 0.0 ? (1.0 - e) / drag : age;
  vec3 p = aP.xyz + aV.xyz * ft; p.y -= 0.5 * aS.z * age * age;
  vec3 vel = aV.xyz * (drag > 0.0 ? e : 1.0); vel.y -= aS.z * age;
  if (aX.y > 0.5 && p.y < uFloor) { p.y = uFloor; vel.y = 0.0; }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec2 c = position.xy; float size = mix(aS.x, aS.y, 1.0 - (1.0 - k) * (1.0 - k));
  if (aM.y > 0.0) {
    vec3 vv = (modelViewMatrix * vec4(vel, 0.0)).xyz; float sp = length(vv.xy); vec2 d = sp > 1e-4 ? vv.xy / sp : vec2(0.0, 1.0);
    mv.xy += d * c.y * size * (1.0 + aM.y * sp) + vec2(d.y, -d.x) * c.x * size;
  } else { float r = aM.z + aM.w * age, cs = cos(r), sn = sin(r); mv.xy += vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * size; }
  gl_Position = projectionMatrix * mv;
  float cell = aM.x, cx = mod(cell, 4.0), cy = floor(cell / 4.0);
  vUv = vec2((cx + c.x * 0.5 + 0.5) * 0.25, 1.0 - (cy + 0.5 - c.y * 0.5) * 0.25);
  vCol = vec4(mix(aC.rgb, aD.rgb, k), aC.a * min(1.0, age * 30.0) * (1.0 - smoothstep(aX.x, 1.0, k)));
  vAdd = aD.a;
}`;
const PART_FS = `
uniform sampler2D uMap; varying vec2 vUv; varying vec4 vCol; varying float vAdd;
void main() {
  vec4 t = texture2D(uMap, vUv); float fa = t.a * vCol.a, fadd = vAdd; if (fa < 0.004) discard;
  gl_FragColor = vec4(t.rgb * vCol.rgb, 1.0);${TAIL}
}`;

const SEG_VS = `
attribute vec4 aA, aB, aC, aW;   // A+birth | B+life | colour+additive | width0,width1,style,alpha
uniform float uT;
varying vec2 vUv; varying vec4 vCol; varying float vAdd, vStyle, vLen;
void main() {
  float age = uT - aA.w, life = aB.w, k = age / max(life, 1e-4);
  if (age < 0.0 || k >= 1.0 || life <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec3 a = (modelViewMatrix * vec4(aA.xyz, 1.0)).xyz, b = (modelViewMatrix * vec4(aB.xyz, 1.0)).xyz;
  float t = position.y * 0.5 + 0.5; vec3 m = mix(a, b, t), d = b - a;
  vec3 side = cross(d, m); float sl = length(side); side = sl > 1e-6 ? side / sl : vec3(1.0, 0.0, 0.0);
  float w = mix(aW.x, aW.y, t) * (aW.z > 0.5 && aW.z < 1.5 ? 1.0 - k * 0.6 : 1.0);
  m += side * position.x * w;
  gl_Position = projectionMatrix * vec4(m, 1.0);
  vUv = vec2(position.x, t); vLen = length(d); vStyle = aW.z; vAdd = aC.a;
  vCol = vec4(aC.rgb, aW.w * (1.0 - k * k));
}`;
const SEG_FS = `
varying vec2 vUv; varying vec4 vCol; varying float vAdd, vStyle, vLen;
void main() {
  float x = abs(vUv.x), fa = vCol.a, fadd = vAdd; vec3 col = vCol.rgb;
  if (vStyle < 0.5) fa *= 1.0 - smoothstep(0.55, 1.0, x);                                         // 0 plain soft-edged line
  else if (vStyle < 1.5) { float core = 1.0 - smoothstep(0.06, 0.24, x); fa *= core + pow(1.0 - x, 1.6) * 0.85; col = mix(col, vec3(1.0), core * 0.8); }   // 1 lightning
  else if (vStyle < 2.5) { float l = fract(vUv.y * vLen / 0.16); float link = smoothstep(0.0, 0.12, l) * (1.0 - smoothstep(0.78, 0.9, l)); fa *= (1.0 - smoothstep(0.6, 1.0, x)) * mix(0.45, 1.0, link) * (l > 0.45 ? 1.0 : 0.82); col *= 0.7 + 0.5 * (1.0 - x); }   // 2 chain
  else if (vStyle < 3.5) { fa *= 1.0 - smoothstep(0.7, 1.0, x); col *= 0.55 + 0.6 * (1.0 - x) + 0.15 * sin(vUv.y * vLen * 40.0); }   // 3 root / rope: solid, shaded like a cylinder
  else fa *= (1.0 - smoothstep(0.4, 1.0, x)) * vUv.y * vUv.y;                                     // 4 streak: fades toward its tail (A)
  if (fa < 0.004) discard;
  gl_FragColor = vec4(col, 1.0);${TAIL}
}`;

const RING_VS = `
attribute vec4 aA, aB, aC, aD;   // x,z,birth,life | r0,r1,width,style | colour+alpha | additive,y,seed,fade power
uniform float uT;
varying vec2 vUv; varying vec4 vCol; varying vec4 vP;
void main() {
  float age = uT - aA.z, life = aA.w, k = age / max(life, 1e-4);
  if (age < 0.0 || k >= 1.0 || life <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float e = 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k), r = mix(aB.x, aB.y, e);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aA.x + position.x * r, aD.y, aA.y + position.y * r, 1.0);
  vUv = position.xy; vCol = vec4(aC.rgb, aC.a * pow(1.0 - k, aD.w) * min(1.0, age * 40.0)); vP = vec4(aB.z, aB.w, aD.x, aD.z);
}`;
const RING_FS = `
uniform float uT; varying vec2 vUv; varying vec4 vCol; varying vec4 vP;
void main() {
  float d = length(vUv), w = vP.x, style = vP.y, fadd = vP.z, seed = vP.w, fa = vCol.a; vec3 col = vCol.rgb;
  float ang = atan(vUv.y, vUv.x);
  if (style < 0.5) fa *= smoothstep(1.0 - w * 1.8, 1.0 - w * 0.5, d) * (1.0 - smoothstep(1.0 - w * 0.35, 1.0, d));                 // 0 shock ring
  else if (style < 1.5) { float q = 1.0 - smoothstep(0.0, 1.0, d); fa *= q * q; }                                                 // 1 soft disc
  else if (style < 2.5) { float dd = d + 0.035 * sin(ang * 5.0 + seed) + 0.02 * sin(ang * 11.0 - seed * 2.0); fa *= 1.0 - smoothstep(0.86, 0.93, dd); }   // 2 solid disc, ragged edge
  else if (style < 3.5) { float n = abs(sin(ang * 5.5 + seed + sin(d * 7.0 + seed) * 0.55)); float c1 = smoothstep(0.1, 0.0, n); float n2 = abs(sin(ang * 13.0 - seed * 3.0 + sin(d * 12.0) * 0.4)); float c2 = smoothstep(0.05, 0.0, n2) * step(0.45, d) * 0.6;
    fa *= max(c1, c2) * smoothstep(1.0, 0.75, d) * (0.55 + 0.45 * sin(uT * 7.0 + d * 9.0 + seed)) + (1.0 - smoothstep(0.0, 0.5, d)) * 0.5 * fa; }   // 3 glowing cracks
  else if (style < 4.5) fa *= (1.0 - smoothstep(0.93, 1.0, d)) * (0.5 + 0.5 * smoothstep(0.82, 0.9, d) + 0.25 * smoothstep(0.5, 0.0, d));   // 4 shadow with a hard rim (something is about to land here)
  else if (style < 5.5) { float arm = sin(ang * 3.0 + d * 9.0 + uT * 5.0 + seed); fa *= smoothstep(0.3, 1.0, arm) * smoothstep(1.0, 0.7, d) * smoothstep(0.1, 0.4, d); }   // 5 spiral arms (void)
  else { float h = max(abs(vUv.x), abs(vUv.x) * 0.5 + abs(vUv.y) * 0.866) * 1.1547; fa *= smoothstep(1.0 - w * 2.0, 1.0 - w, h) * (1.0 - smoothstep(1.0 - w * 0.5, 1.0, h)); }   // 6 hexagon outline
  if (fa < 0.004) discard;
  gl_FragColor = vec4(col, 1.0);${TAIL}
}`;

const DECAL_VS = `
attribute vec4 aA, aB, aC;   // x,z,rot,birth | sx,sz,cell,wet | colour+alpha
uniform float uT, uY;
varying vec2 vUv; varying vec4 vCol; varying vec2 vAge;
void main() {
  float age = uT - aA.w;
  if (age < 0.0 || aC.a <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float grow = 0.55 + 0.45 * (1.0 - exp(-age * 9.0)), cs = cos(aA.z), sn = sin(aA.z);
  vec2 l = position.xy * aB.xy * grow;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aA.x + l.x * cs - l.y * sn, uY, aA.y + l.x * sn + l.y * cs, 1.0);
  float cell = aB.z, cx = mod(cell, 4.0), cy = floor(cell / 4.0);
  vUv = vec2((cx + position.x * 0.5 + 0.5) * 0.25, 1.0 - (cy + 0.5 - position.y * 0.5) * 0.25);
  vCol = aC; vAge = vec2(age, aB.w);
}`;
const DECAL_FS = `
uniform sampler2D uMap; varying vec2 vUv; varying vec4 vCol; varying vec2 vAge;
void main() {
  vec4 t = texture2D(uMap, vUv); float wet = vAge.y * (1.0 - smoothstep(0.0, 16.0, vAge.x)), dry = vAge.y > 0.0 ? smoothstep(1.5, 40.0, vAge.x) : 0.0;
  float fa = t.a * vCol.a * (1.0 - 0.18 * dry), fadd = 0.0; if (fa < 0.01) discard;
  vec3 col = vCol.rgb * mix(1.0, 0.34, dry) + vec3(0.75, 0.5, 0.45) * t.g * wet * 0.55;
  gl_FragColor = vec4(col, 1.0);${TAIL}
}`;

const NUM_VS = `
attribute vec4 aA, aB, aC;   // anchor+birth | digit, x slot, scale, life | colour, crit
uniform float uT;
varying vec2 vUv; varying vec4 vCol;
void main() {
  float age = uT - aA.w, life = aB.w, k = age / max(life, 1e-4);
  if (age < 0.0 || k >= 1.0 || life <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec4 mv = modelViewMatrix * vec4(aA.xyz, 1.0);
  float pop = 1.0 + (0.45 + 0.5 * aC.a) * exp(-age * 16.0);
  mv.y += ((1.0 - exp(-age * 5.0)) * 0.5 + age * 0.22) * (1.0 + aC.a * 0.4);
  mv.xy += vec2(aB.y * 0.4 + position.x * 0.3, position.y * 0.5) * aB.z * pop;
  gl_Position = projectionMatrix * mv;
  vUv = vec2((aB.x + position.x * 0.5 + 0.5) * 0.1, position.y * 0.5 + 0.5);
  vCol = vec4(aC.rgb, 1.0 - smoothstep(0.72, 1.0, k));
}`;
const NUM_FS = `
uniform sampler2D uMap; varying vec2 vUv; varying vec4 vCol;
void main() {
  vec4 t = texture2D(uMap, vUv); float fa = t.a * vCol.a, fadd = 0.0; if (fa < 0.02) discard;
  gl_FragColor = vec4(mix(t.rgb, t.rgb * vCol.rgb, t.r), 1.0);${TAIL}
}`;

function shader(vs, fs, uniforms, depthTest = true) {
  return new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms, transparent: true, depthWrite: false, depthTest, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true });
}

// one instanced quad batch. Ring mode: alloc() overwrites the oldest. Live mode: reset every frame, draw what was pushed.
const QUAD_POS = new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3), QUAD_IDX = new THREE.Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1);
function batch(cap, names, material, live, order) {
  const stride = names.length * 4, data = new Float32Array(cap * stride);
  const ib = new THREE.InstancedInterleavedBuffer(data, stride, 1); ib.setUsage(THREE.DynamicDrawUsage);
  const g = new THREE.InstancedBufferGeometry(); g.setIndex(QUAD_IDX); g.setAttribute('position', QUAD_POS);
  names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4)));
  g.instanceCount = live ? 0 : cap;
  const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false;
  return { cap, stride, data, ib, g, mesh, n: 0, lo: cap, hi: -1, live, used: 0, range: { start: 0, count: 0 } };
}
function alloc(B) {
  let i = B.n;
  if (B.live) { if (i >= B.cap) i = B.cap - 1; else B.n = i + 1; return i * B.stride; }
  B.n = i + 1 === B.cap ? 0 : i + 1; if (i < B.lo) B.lo = i; if (i > B.hi) B.hi = i; if (B.used < B.cap) B.used++;
  return i * B.stride;
}
function flush(B) {
  if (B.live) { B.g.instanceCount = B.n; B.mesh.visible = B.n > 0; if (B.n) upload(B, 0, B.n * B.stride); return; }
  if (B.hi >= B.lo) { upload(B, B.lo * B.stride, (B.hi - B.lo + 1) * B.stride); B.lo = B.cap; B.hi = -1; }
}
function upload(B, start, count) {   // one reused range object: nothing is allocated per frame
  const u = B.ib.updateRanges; u.length = 0; B.range.start = start; B.range.count = count; u.push(B.range); B.ib.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------------------------------
// small lit models (vertex-coloured, merged, built once)
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q2 = new THREE.Quaternion();
const ZAXIS = new THREE.Vector3(0, 0, 1), YAXIS = new THREE.Vector3(0, 1, 0);
function paint(g, hex, f) {   // f(colour, x, y, z) may alter the colour per vertex
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { _c.setHex(hex); if (f) f(_c, p.getX(i), p.getY(i), p.getZ(i)); a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function put(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) { _e.set(rx, ry, rz); _q.setFromEuler(_e); g.applyMatrix4(_m4.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz))); return g; }
const weld = list => { const g = THREE.mergeGeometries(list); for (const o of list) o.dispose(); return g; };
function lumpy(g, amt, seed) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (hash(Math.round(x * 31) + Math.round(y * 57) * 3 + Math.round(z * 91) * 7 + seed) - 0.5) * amt; p.setXYZ(i, x * k, y * k, z * k); } g.computeVertexNormals(); return g; }
const box = (w, h, d, hex, r = 0.06, f) => paint(new THREE.RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2)), hex, f);
const cyl = (r0, r1, h, hex, seg = 8, f) => paint(new THREE.CylinderGeometry(r0, r1, h, seg), hex, f);
const ball = (r, hex, d = 1, f) => paint(new THREE.IcosahedronGeometry(r, d), hex, f);
const cone = (r, h, hex, seg = 6, f) => paint(new THREE.ConeGeometry(r, h, seg), hex, f);

// projectiles fly along +Z
function projectileGeos() {
  const G = {};
  G.rib = weld([0, 1, 2, 3].map(i => put(cyl(0.05 - i * 0.011, 0.06 - i * 0.011, 0.25, i === 3 ? 0x8e1a12 : 0xd9cfb6, 6), 0, 0.03 - (i - 1.5) * (i - 1.5) * 0.02, -0.36 + i * 0.24, Math.PI / 2 + (i - 1.5) * 0.14)).concat([put(cone(0.03, 0.2, 0x8e1a12, 6), 0, -0.04, 0.6, Math.PI / 2 + 0.3)]));
  G.bolt = weld([put(cyl(0.022, 0.022, 0.62, 0x4a3320, 6), 0, 0, 0, Math.PI / 2), put(cone(0.05, 0.16, 0x9a9da0, 4), 0, 0, 0.38, Math.PI / 2), put(box(0.14, 0.012, 0.16, 0x6d1f16, 0.004), 0, 0, -0.26), put(box(0.012, 0.14, 0.16, 0x6d1f16, 0.004), 0, 0, -0.26)]);
  G.skull = weld([put(ball(0.2, 0xd6ccb2, 2), 0, 0.02, 0, 0, 0, 0, 1, 0.95, 1.12), put(box(0.2, 0.1, 0.16, 0xc9bea2, 0.03), 0, -0.14, 0.1), put(ball(0.062, 0x0c0a09, 1), -0.08, 0.02, 0.185), put(ball(0.062, 0x0c0a09, 1), 0.08, 0.02, 0.185), put(cone(0.03, 0.06, 0x0c0a09, 3), 0, -0.06, 0.21, Math.PI)]);
  G.shell = weld([lumpy(ball(0.23, 0x2b2c2e, 2), 0.05, 3), put(paint(new THREE.TorusGeometry(0.225, 0.03, 5, 14), 0x4a4640), 0, 0, 0, Math.PI / 2), put(cyl(0.05, 0.07, 0.1, 0x5a4a32, 6), 0, 0.24, 0), put(ball(0.035, 0xff8a2a, 0), 0, 0.31, 0)]);
  G.jar = weld([put(cyl(0.13, 0.12, 0.26, 0x7a0c0c, 10, (c, x, y) => { if (y > 0.07) c.setHex(0x9fb0a4); }), 0, 0, 0), put(cyl(0.09, 0.13, 0.06, 0xa9b8ac, 10), 0, 0.16, 0), put(cyl(0.075, 0.075, 0.07, 0x7a5a36, 8), 0, 0.21, 0), put(paint(new THREE.TorusGeometry(0.1, 0.014, 4, 10), 0x3b3026), 0, 0.17, 0, Math.PI / 2)]);
  G.hook = weld([put(paint(new THREE.TorusGeometry(0.15, 0.032, 5, 12, Math.PI * 1.25), 0x3d3f43), 0, 0, 0.12, 0, Math.PI / 2, -0.6), put(cone(0.045, 0.16, 0x8f9296, 4), 0, 0.2, 0.06, -0.9), put(cyl(0.03, 0.03, 0.3, 0x3d3f43, 6), 0, -0.13, -0.08, Math.PI / 2 - 0.2), put(paint(new THREE.TorusGeometry(0.06, 0.02, 4, 8), 0x3d3f43), 0, -0.15, -0.26, 0, Math.PI / 2)]);
  G.orb = ball(0.2, 0x050308, 2);
  G.gob = lumpy(ball(0.17, 0x7f8a2c, 2, (c, x, y) => { if (y > 0.08) c.setHex(0xa8b04a); }), 0.3, 11);
  G.rock = lumpy(ball(0.62, 0x2a2523, 2, (c, x, y, z) => { if (hash(Math.round(x * 9) + Math.round(y * 13) * 5 + Math.round(z * 7) * 11) > 0.72) c.setHex(0x8a2a08); }), 0.35, 23);
  // unlit, hot
  G.lava = lumpy(ball(0.26, 0xff8a22, 2, (c, x, y, z) => { const h = hash(Math.round(x * 14) + Math.round(y * 17) * 5 + Math.round(z * 11) * 9); if (h > 0.6) c.setHex(0x2a0c05); else if (h < 0.2) c.setHex(0xffd27a); }), 0.25, 5);
  G.rivet = weld([put(cyl(0.035, 0.035, 0.16, 0xffb35a, 6), 0, 0, 0, Math.PI / 2), put(ball(0.07, 0xffd9a0, 0), 0, 0, 0.1, 0, 0, 0, 1, 1, 0.6)]);
  return G;
}
function gibGeos() {
  const meat = lumpy(ball(0.11, 0x6e0c0c, 1, (c, x, y, z) => { const h = hash(Math.round(x * 40) + Math.round(y * 37) * 5 + Math.round(z * 29) * 9); if (h > 0.78) c.setHex(0xb9836a); else if (h < 0.25) c.setHex(0x3d0606); }), 0.55, 2); meat.scale(1.3, 0.8, 1);
  const bone = weld([put(cyl(0.026, 0.03, 0.3, 0xd9cfb6, 6), 0, 0, 0, 0, 0, Math.PI / 2), put(ball(0.05, 0xd2c7ab, 1), 0.16, 0, 0, 0, 0, 0, 1, 1, 1.3), put(ball(0.05, 0x8e1a12, 1), -0.16, 0, 0)]);
  return { meat, bone };
}
function spikeGeos() {
  const ice = weld([put(cone(0.24, 1.0, 0xcfeaff, 5, (c, x, y) => { if (y < 0) c.setHex(0x77b2dc); }), 0, 1.1, 0), put(cyl(0.24, 0.3, 0.6, 0x77b2dc, 5), 0, 0.3, 0), put(cone(0.13, 0.6, 0xbfe2fb, 4), 0.22, 0.42, 0.05, 0, 0, -0.5), put(cone(0.1, 0.5, 0xa9d4f2, 4), -0.2, 0.34, -0.08, 0.2, 0, 0.6)]);
  const root = weld([put(paint(new THREE.ConeGeometry(0.15, 1.7, 6, 5), 0x3b2a1c, (c, x, y) => { if (y > 0.3) c.setHex(0x6e5a3c); if (y > 0.6) c.setHex(0x7a1310); }), 0, 0.85, 0), put(cone(0.05, 0.3, 0x2c2016, 4), 0.12, 0.5, 0, 0, 0, -1.1), put(cone(0.05, 0.28, 0x2c2016, 4), -0.1, 0.85, 0.04, 0, 0, 1.0), put(cone(0.045, 0.24, 0x2c2016, 4), 0.02, 0.3, 0.12, 1.1), put(paint(new THREE.TorusGeometry(0.16, 0.035, 4, 8), 0x2c2016), 0, 0.12, 0, Math.PI / 2)]);
  const block = weld([put(cyl(0.6, 0.72, 1.5, 0x9fcdee, 6, (c, x, y) => { if (y > 0.5) c.setHex(0xd6eeff); }), 0, 0.75, 0), put(cone(0.6, 0.55, 0xd6eeff, 6), 0, 1.77, 0), put(cone(0.24, 0.9, 0xc2e4fb, 5), 0.5, 0.5, 0.2, 0.2, 0, -0.5), put(cone(0.2, 0.8, 0xb5dcf6, 5), -0.5, 0.42, -0.15, -0.2, 0, 0.55), put(cone(0.18, 0.6, 0xb5dcf6, 5), 0.1, 0.3, -0.55, -0.7)]);
  return { ice, root, block };
}
// the Giant's Fist. Origin: the middle of the striking face. `thumb`: a separate piece, curled or pointing down.
function fistGeos() {
  const rock = (c, x, y, z) => { const h = hash(Math.round(x * 5.3) + Math.round(y * 4.1) * 7 + Math.round(z * 6.7) * 13); c.multiplyScalar(0.82 + h * 0.3); };
  const B = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => put(box(w, h, d, 0x6e6861, 0.13, rock), x, y, z, rx, ry, rz);
  const parts = [B(2.3, 1.25, 1.5, 0, 1.0, -0.18)];
  for (let i = 0; i < 4; i++) { const x = -0.9 + i * 0.6, s = i === 3 ? 0.9 : 1;   // knuckle, the long bone facing forward, the tip tucked under
    parts.push(B(0.56 * s, 0.6, 0.95, x, 1.42 - (i === 3 ? 0.06 : 0), 0.5, 0.35), B(0.54 * s, 1.0, 0.56, x, 0.62, 0.86, -0.06), B(0.5 * s, 0.45, 0.8, x, 0.24, 0.3)); }
  parts.push(put(cyl(1.02, 1.12, 0.42, 0x2b2a2c, 12), 0, 1.86, -0.2), put(cyl(0.95, 0.8, 13, 0x625d57, 10, rock), 0, 8.5, -0.2));
  for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; parts.push(put(ball(0.075, 0x8d8a86, 0), Math.cos(a) * 1.09, 1.86, -0.2 + Math.sin(a) * 1.09)); }
  const body = weld(parts);
  const curl = weld([B(0.62, 0.62, 1.1, 1.24, 0.85, 0.3, 0.5), B(1.3, 0.5, 0.5, 0.45, 0.42, 1.08, 0, 0, 0.12)]);
  const down = weld([B(0.66, 0.66, 0.9, 1.24, 0.75, 0.2), B(0.6, 1.0, 0.6, 1.24, 0.0, 0.3), B(0.52, 0.8, 0.54, 1.24, -0.8, 0.3)]);
  const band = put(cyl(1.0, 1.0, 0.2, 0xffffff, 12), 0, 2.2, -0.2);
  return { body, curl, down, band };
}
function waveGeo() {   // travels toward +Z; 15 paces wide
  const prof = [[-2.6, 0.02], [-1.5, 0.3], [-0.6, 0.95], [0.05, 1.6], [0.5, 1.85], [0.82, 1.6], [0.72, 1.15], [0.86, 0.5], [1.15, 0.03]], NX = 20, pos = [], col = [], idx = [];
  const dark = lin(0x08242a), mid = lin(0x1b5560), foam = lin(0xcfe5e0);
  for (let i = 0; i <= NX; i++) { const x = -7.6 + i / NX * 15.2, hk = 0.82 + 0.2 * Math.sin(i * 1.7) + 0.1 * Math.sin(i * 0.6 + 1), zk = Math.sin(i * 0.9) * 0.22;
    prof.forEach((p, j) => { pos.push(x, p[1] * hk, p[0] + zk); const k = sat((p[1] - 0.3) / 1.4), f = j === 4 || j === 5 || j === 8 ? 1 : j === 3 || j === 6 ? 0.45 : 0; col.push(dark[0] + (mid[0] - dark[0]) * k + (foam[0] - mid[0]) * f, dark[1] + (mid[1] - dark[1]) * k + (foam[1] - mid[1]) * f, dark[2] + (mid[2] - dark[2]) * k + (foam[2] - mid[2]) * f); }); }
  const M = prof.length; for (let i = 0; i < NX; i++) for (let j = 0; j < M - 1; j++) { const a = i * M + j, b = a + M; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function gunkGeo() {
  const g = new THREE.CircleGeometry(1, 40); g.rotateX(-Math.PI / 2); const p = g.attributes.position;
  for (let i = 1; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 7 + 2) + 0.03 * Math.sin(a * 12); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  const parts = [paint(g, 0x4c0707)], r = seeded(4);
  for (let i = 0; i < 16; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 0.82, s = 0.05 + r() * 0.1; parts.push(put(ball(1, 0x2c0404, 1), Math.cos(a) * d, 0.0, Math.sin(a) * d, 0, r() * 6, 0, s, s * 0.3, s * (0.7 + r() * 0.6))); }
  const out = weld(parts); out.computeVertexNormals(); return out;
}
function moundGeo() {
  const pts = [[1.3, 0.0], [1.12, 0.16], [0.85, 0.3], [0.62, 0.2], [0.5, 0.0]].map(p => new THREE.Vector2(p[0], p[1]));
  const m = lumpy(paint(new THREE.LatheGeometry(pts, 14), 0x6a5038, (c, x, y, z) => { c.multiplyScalar(0.7 + hash(Math.round(x * 12) + Math.round(z * 9) * 7) * 0.6); }), 0.14, 9);
  const hole = paint(new THREE.CircleGeometry(0.66, 14), 0x020202); hole.rotateX(-Math.PI / 2); hole.translate(0, 0.05, 0);
  const g = weld([m, hole]); g.computeVertexNormals(); return g;
}
function wingGeo() {   // one wing, root at the origin, spreading along +X; long primaries at the tip, short coverts by the body
  const parts = [], feather = (len, w, hex) => { const g = new THREE.PlaneGeometry(w, len, 1, 3), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.5 - p.getY(i) / len; p.setX(i, p.getX(i) * (1 - k * k * 0.85)); p.setY(i, p.getY(i) - len / 2); } return paint(g, hex); };
  for (let i = 0; i < 10; i++) { const k = i / 9, len = 0.34 + k * k * 0.62; parts.push(put(feather(len, 0.15, i % 2 ? 0x0e0f13 : 0x1b1d25), 0.1 + k * 0.72, 0.12 + Math.sin(k * 2.6) * 0.2, -i * 0.004, 0, 0, 0.1 + k * 1.15)); }
  for (let i = 0; i < 6; i++) { const k = i / 5; parts.push(put(feather(0.24, 0.14, 0x23262f), 0.08 + k * 0.6, 0.16 + Math.sin(k * 2.6) * 0.2, 0.012, 0, 0, 0.05 + k * 0.7)); }
  parts.push(put(cyl(0.03, 0.05, 0.86, 0x0c0c10, 5), 0.45, 0.24, 0, 0, 0, Math.PI / 2 - 0.3));
  return weld(parts);
}

// ---------------------------------------------------------------------------------------------------------------------
let SHARED = null;   // textures and geometries are the same for every fx instance
function shared() {
  return SHARED || (SHARED = { sprites: spriteSheet(), decals: decalSheet(), digits: digitSheet(), proj: projectileGeos(), gib: gibGeos(), spike: spikeGeos(), fist: fistGeos(), wave: waveGeo(), gunk: gunkGeo(), mound: moundGeo(), wing: wingGeo() });
}

export function createFx(ctx = {}) {
  const SH = shared(), root = new THREE.Group(); root.name = 'fx';
  let gore = ctx.gore !== false, quality = 1, T = 0, frame = 0, seed = 12345;
  const gy = ctx.groundY || 0, FLY = ctx.flyHeight || 1.6;
  const R = () => { seed = (seed * 1664525 + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  const RS = () => R() * 2 - 1;
  const cnt = n => { const v = n * quality, f = Math.floor(v); return f + (R() < v - f ? 1 : 0); };
  const shake = a => { if (ctx.shake) ctx.shake(a); };
  const teamOf = (side, p) => (ctx.teamOf ? ctx.teamOf(side, p) : side === (ctx.viewSide || 0) ? 'me' : 'foe');
  const teamCol = side => C[teamOf(side, -1)] || C.me;

  // ---- batches ----
  const uT = { value: 0 };
  const mPart = shader(PART_VS, PART_FS, { uT, uMap: { value: SH.sprites }, uFloor: { value: gy + 0.03 } });
  const mSeg = shader(SEG_VS, SEG_FS, { uT });
  const mRing = shader(RING_VS, RING_FS, { uT });
  const mDecal = shader(DECAL_VS, DECAL_FS, { uT, uMap: { value: SH.decals }, uY: { value: gy + 0.012 } });
  const mNum = shader(NUM_VS, NUM_FS, { uT, uMap: { value: SH.digits } }, false);
  mDecal.polygonOffset = mRing.polygonOffset = true; mDecal.polygonOffsetFactor = mRing.polygonOffsetFactor = -2; mDecal.polygonOffsetUnits = mRing.polygonOffsetUnits = -2;
  const PN = ['aP', 'aV', 'aC', 'aD', 'aS', 'aM', 'aX'], SN = ['aA', 'aB', 'aC', 'aW'], RN = ['aA', 'aB', 'aC', 'aD'], DN = ['aA', 'aB', 'aC'];
  const decals = batch(400, DN, mDecal, false, 1);
  const rings = batch(96, RN, mRing, false, 2), ringsL = batch(64, RN, mRing, true, 3);
  const segs = batch(320, SN, mSeg, false, 6), segsL = batch(160, SN, mSeg, true, 6);
  const parts = batch(1800, PN, mPart, false, 7), partsL = batch(320, PN, mPart, true, 8);
  const nums = batch(200, DN, mNum, false, 20);
  const BATCHES = [decals, rings, ringsL, segs, segsL, parts, partsL, nums];
  for (const b of BATCHES) root.add(b.mesh);

  // ---- writers (positional on purpose: these run thousands of times) ----
  function emit(cell, x, y, z, vx, vy, vz, life, s0, s1, c0, a, c1, add, grav, drag, stretch, rot, spin, fade, stick, delay) {
    const d = parts.data, o = alloc(parts); c1 = c1 || c0;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = T + (delay || 0);
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = c0[0]; d[o + 9] = c0[1]; d[o + 10] = c0[2]; d[o + 11] = a;
    d[o + 12] = c1[0]; d[o + 13] = c1[1]; d[o + 14] = c1[2]; d[o + 15] = add;
    d[o + 16] = s0; d[o + 17] = s1; d[o + 18] = grav; d[o + 19] = drag;
    d[o + 20] = cell; d[o + 21] = stretch; d[o + 22] = rot; d[o + 23] = spin;
    d[o + 24] = fade; d[o + 25] = stick; d[o + 26] = 0; d[o + 27] = 0;
  }
  // a sprite for this frame only. Give it a velocity and stretch > 0 to point it along its travel.
  function sprite(cell, x, y, z, size, c, a, add, rot, vx, vy, vz, stretch) {
    const d = partsL.data, o = alloc(partsL);
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = T - 1;
    d[o + 4] = vx || 0; d[o + 5] = vy || 0; d[o + 6] = vz || 0; d[o + 7] = 1e6;
    d[o + 8] = d[o + 12] = c[0]; d[o + 9] = d[o + 13] = c[1]; d[o + 10] = d[o + 14] = c[2]; d[o + 11] = a; d[o + 15] = add;
    d[o + 16] = d[o + 17] = size; d[o + 18] = 0; d[o + 19] = 0; d[o + 20] = cell; d[o + 21] = stretch || 0; d[o + 22] = rot || 0; d[o + 23] = 0;
    d[o + 24] = 0.99; d[o + 25] = 0; d[o + 26] = 0; d[o + 27] = 0;
  }
  function segW(B, ax, ay, az, bx, by, bz, w0, w1, life, c, a, add, style, delay) {
    const d = B.data, o = alloc(B);
    d[o] = ax; d[o + 1] = ay; d[o + 2] = az; d[o + 3] = B.live ? T - 0.0001 : T + (delay || 0);
    d[o + 4] = bx; d[o + 5] = by; d[o + 6] = bz; d[o + 7] = B.live ? 1e6 : life;
    d[o + 8] = c[0]; d[o + 9] = c[1]; d[o + 10] = c[2]; d[o + 11] = add;
    d[o + 12] = w0; d[o + 13] = w1; d[o + 14] = style; d[o + 15] = a;
  }
  const seg = (ax, ay, az, bx, by, bz, w0, w1, life, c, a, add, style, delay) => segW(segs, ax, ay, az, bx, by, bz, w0, w1, life, c, a, add, style, delay);
  const line = (ax, ay, az, bx, by, bz, w0, w1, c, a, add, style) => segW(segsL, ax, ay, az, bx, by, bz, w0, w1, 0, c, a, add, style, 0);
  function ringW(B, x, z, r0, r1, width, life, c, a, add, style, y, delay, pow, sd) {
    const d = B.data, o = alloc(B);
    d[o] = x; d[o + 1] = z; d[o + 2] = B.live ? T - 1 : T + (delay || 0); d[o + 3] = B.live ? 1e6 : life;
    d[o + 4] = r0; d[o + 5] = r1; d[o + 6] = width; d[o + 7] = style;
    d[o + 8] = c[0]; d[o + 9] = c[1]; d[o + 10] = c[2]; d[o + 11] = a;
    d[o + 12] = add; d[o + 13] = gy + (y || 0.03); d[o + 14] = sd || 0; d[o + 15] = pow || 1.5;
  }
  const ring = (x, z, r0, r1, width, life, c, a, add, style, y, delay, pow, sd) => ringW(rings, x, z, r0, r1, width, life, c, a, add, style, y, delay, pow, sd);
  const disc = (x, z, r, c, a, add, style, y, sd, width) => ringW(ringsL, x, z, r, r, width || 0.1, 0, c, a, add, style, y, 0, 1, sd);
  function decal(cell, x, z, rot, sx, sz, c, a, wet, delay) {
    if (x < -7.3 || x > 7.3 || z < -13.3 || z > 13.3) return;
    const d = decals.data, o = alloc(decals);
    d[o] = x; d[o + 1] = z; d[o + 2] = rot; d[o + 3] = T + (delay || 0);
    d[o + 4] = sx; d[o + 5] = sz; d[o + 6] = cell; d[o + 7] = wet;
    d[o + 8] = c[0]; d[o + 9] = c[1]; d[o + 10] = c[2]; d[o + 11] = a;
  }
  function number(x, y, z, value, c, crit) {
    let v = Math.max(1, Math.round(value)), n = v > 999 ? 4 : v > 99 ? 3 : v > 9 ? 2 : 1; if (v > 9999) v = 9999;
    const scale = crit ? 0.72 : 0.5, life = crit ? 1.25 : 0.85, jx = RS() * 0.22;
    for (let i = n - 1; i >= 0; i--) {
      const d = nums.data, o = alloc(nums), dig = v % 10; v = Math.floor(v / 10);
      d[o] = x + jx; d[o + 1] = y; d[o + 2] = z; d[o + 3] = T;
      d[o + 4] = dig; d[o + 5] = i - (n - 1) / 2; d[o + 6] = scale; d[o + 7] = life;
      d[o + 8] = c[0]; d[o + 9] = c[1]; d[o + 10] = c[2]; d[o + 11] = crit ? 1 : 0;
    }
  }

  // ---- presets ----
  const TAU = 6.2832;
  // wet stuff thrown from (x,y,z) along (dx,dz): droplets that arc, land, and leave marks where they land
  function blood(x, y, z, dx, dz, pow, n, marks, c) {
    if (!gore) { ashes(x, y, z, dx, dz, pow, n); return; }
    const h = Math.max(0.05, y - gy); n = cnt(n);
    for (let i = 0; i < n; i++) {
      const sp = pow * (0.3 + R() * 0.9), vx = dx * sp + RS() * pow * 0.42, vz = dz * sp + RS() * pow * 0.42, vy = 0.6 + R() * 2.4 * Math.min(1.5, 0.5 + pow * 0.25);
      const tl = (vy + Math.sqrt(vy * vy + 2 * GRAV * h)) / GRAV, s = 0.045 + R() * 0.06;
      emit(CELL.drop, x, y, z, vx, vy, vz, tl, s, s * 0.85, c || C.bloodL, 1, c || C.blood, 0, GRAV, 0, 0.16, 0, 0, 0.98, 0, 0);
      if (i < marks) { const big = i === 0 ? 1.5 : 1, ds = (0.1 + R() * 0.16) * big; decal(i === 0 ? DECAL.spray : R() < 0.5 ? DECAL.drops : DECAL.drip, x + vx * tl, z + vz * tl, Math.atan2(vz, vx), ds * (1.2 + sp * 0.12), ds, c || C.blood, 0.95, 1, tl); }
    }
    if (n > 4 && (dx || dz)) for (let i = 0; i < 4; i++) { const sp = pow * (1.1 + R() * 0.9); emit(CELL.streak, x, y, z, dx * sp + RS() * pow * 0.3, 0.6 + R() * 1.4, dz * sp + RS() * pow * 0.3, 0.2 + R() * 0.1, 0.06, 0.03, c || C.bloodL, 0.95, c || C.blood, 0, 6, 2, 0.22, 0, 0, 0.4, 0, 0); }
    if (n > 4) for (let i = 0; i < 2; i++) emit(CELL.smoke, x, y, z, dx * pow * (0.3 + i * 0.5), 0.4, dz * pow * (0.3 + i * 0.5), 0.3 + i * 0.1, 0.14, 0.3 + pow * 0.07, c || C.bloodL, 0.75, c || C.bloodD, 0, 1, 3, 0, R() * 6, RS(), 0.25, 0, 0);
  }
  function ashes(x, y, z, dx, dz, pow, n) {   // gore off: grey flakes and a few pale sparks
    n = cnt(n * 0.7);
    for (let i = 0; i < n; i++) emit(CELL.flake, x, y, z, dx * pow * 0.5 + RS() * 1.2, 0.8 + R() * 1.6, dz * pow * 0.5 + RS() * 1.2, 0.5 + R() * 0.5, 0.03 + R() * 0.035, 0.02, C.ash, 0.9, C.ashD, 0, 3, 2.2, 0, R() * 6, RS() * 8, 0.6, 0, 0);
    sparks(x, y, z, dx, dz, 2, C.white, 3);
    emit(CELL.smoke, x, y, z, 0, 0.4, 0, 0.4, 0.12, 0.34, C.ash, 0.3, C.ashD, 0, 0, 2, 0, R() * 6, RS(), 0.2, 0, 0);
  }
  function sparks(x, y, z, dx, dz, n, c, sp, c1) {
    n = cnt(n);
    for (let i = 0; i < n; i++) { const v = sp * (0.4 + R() * 0.9); emit(CELL.streak, x, y, z, dx * v + RS() * sp * 0.55, 0.5 + R() * sp * 0.6, dz * v + RS() * sp * 0.55, 0.16 + R() * 0.28, 0.022 + R() * 0.018, 0.008, c, 1, c1 || C.fire3, 1, 11, 1.2, 0.14, 0, 0, 0.5, 1, 0); }
  }
  function puff(x, y, z, n, size, c, a, life, spread, up, c1) {   // smoke, dust, steam
    n = cnt(n);
    for (let i = 0; i < n; i++) emit(CELL.smoke, x + RS() * spread * 0.4, y + R() * spread * 0.3, z + RS() * spread * 0.4, RS() * spread, up * (0.5 + R() * 0.8), RS() * spread, life * (0.7 + R() * 0.6), size * (0.45 + R() * 0.3), size * (1 + R() * 0.6), c, a, c1 || c, 0, -0.4, 1.8, 0, R() * 6, RS() * 0.8, 0.15, 0, 0);
  }
  function dustRing(x, z, r, n, c, a) {   // rolls outward along the ground
    n = cnt(n);
    for (let i = 0; i < n; i++) { const an = (i + R()) / n * TAU, sp = r * (1.6 + R() * 1.2); emit(CELL.smoke, x + Math.cos(an) * r * 0.25, gy + 0.15 + R() * 0.15, z + Math.sin(an) * r * 0.25, Math.cos(an) * sp, 0.25 + R() * 0.5, Math.sin(an) * sp, 0.55 + R() * 0.5, 0.16 + r * 0.06, 0.34 + r * 0.16, c || C.dust, a || 0.42, C.smoke, 0, -0.3, 2.6, 0, R() * 6, RS() * 0.7, 0.15, 0, 0); }
  }
  function debris(x, y, z, n, c, size, sp, cell, c1, up) {   // hard bits that fly, land and lie there
    n = cnt(n);
    for (let i = 0; i < n; i++) { const an = R() * TAU, v = sp * (0.3 + R()); emit(cell || CELL.chunk, x, y, z, Math.cos(an) * v, (up || 2) + R() * sp * 0.9, Math.sin(an) * v, 0.9 + R() * 1.3, size * (0.5 + R() * 0.8), size * (0.45 + R() * 0.5), c, 1, c1 || c, 0, GRAV, 0.9, 0, R() * 6, RS() * 9, 0.75, 1, 0); }
  }
  function flames(x, y, z, r, n, scale, delay) {
    n = cnt(n);
    for (let i = 0; i < n; i++) { const an = R() * TAU, d = Math.sqrt(R()) * r, s = scale * (0.7 + R() * 0.6); emit(CELL.flame, x + Math.cos(an) * d, y + s * 0.6 + R() * 0.1, z + Math.sin(an) * d, RS() * 0.25, (1.1 + R() * 1.3) * scale * 2.4, RS() * 0.25, 0.32 + R() * 0.36, s * 1.5, s * 0.5, C.fireA, 0.95, C.fire3, 0.5, 0, 0.6, 0, RS() * 0.25, 0, 0.3, 0, (delay || 0) * R()); }
  }
  function embers(x, y, z, r, n, up) {
    n = cnt(n);
    for (let i = 0; i < n; i++) { const an = R() * TAU, d = R() * r; emit(CELL.soft, x + Math.cos(an) * d, y, z + Math.sin(an) * d, RS() * 0.9, up * (0.5 + R()), RS() * 0.9, 0.6 + R() * 0.9, 0.03 + R() * 0.025, 0.01, C.fireA, 1, C.fire3, 0.8, -0.6, 0.7, 0, 0, 0, 0.4, 0, 0); }
  }
  function burstFire(x, y, z, r, big) {   // a blast: flash, fire ball, smoke after
    emit(CELL.soft, x, y + 0.2, z, 0, 0, 0, 0.1, r * 1.0, r * 1.7, C.fire1, 0.5, C.fire2, 1, 0, 0, 0, 0, 0, 0, 0, 0);
    const n = cnt(big ? 12 : 7);
    for (let i = 0; i < n; i++) { const an = R() * TAU, d = R() * r * 0.5; emit(CELL.smoke, x + Math.cos(an) * d, y + R() * 0.4, z + Math.sin(an) * d, Math.cos(an) * r * 1.3, 0.8 + R() * 2.2, Math.sin(an) * r * 1.3, 0.3 + R() * 0.3, r * 0.26, r * 0.56, C.fire2, 0.95, C.smoke, 0.45, -1, 2.6, 0, R() * 6, RS(), 0.25, 0, 0); }
    puff(x, y + 0.5, z, big ? 7 : 4, r * 0.55, C.smoke, 0.5, 1.2, r * 0.7, 1.4, C.smokeL);
    embers(x, y + 0.2, z, r * 0.6, big ? 10 : 5, 2.6);
  }
  function shards(x, y, z, n, c, sp, cell, size, c1) {
    n = cnt(n);
    for (let i = 0; i < n; i++) { const an = R() * TAU, v = sp * (0.4 + R()); emit(cell || CELL.shard, x, y, z, Math.cos(an) * v, 1.5 + R() * sp, Math.sin(an) * v, 0.7 + R() * 0.8, size * (0.6 + R() * 0.8), size * 0.5, c, 0.95, c1 || c, 0.15, GRAV, 0.8, 0, R() * 6, RS() * 12, 0.7, 1, 0); }
  }
  function feathers(x, y, z, n, sp) {
    n = cnt(n);
    for (let i = 0; i < n; i++) { const an = R() * TAU, v = sp * (0.3 + R()); emit(CELL.feather, x, y, z, Math.cos(an) * v, 0.5 + R() * 2, Math.sin(an) * v, 1.2 + R() * 1.4, 0.09 + R() * 0.06, 0.08, C.raven, 1, C.raven, 0, 1.6, 2.4, 0, R() * 6, RS() * 5, 0.75, 1, 0); }
  }
  function splash(x, y, z, n, c, c1, sp) {   // water, bile: bright beads, no marks
    n = cnt(n);
    for (let i = 0; i < n; i++) { const an = R() * TAU, v = sp * (0.3 + R()); emit(CELL.drop, x, y, z, Math.cos(an) * v, 1.5 + R() * sp, Math.sin(an) * v, 0.35 + R() * 0.4, 0.03 + R() * 0.04, 0.02, c1, 0.9, c, 0, GRAV, 0, 0.14, 0, 0, 0.8, 0, 0); }
  }
  function pool(x, z, r, delay) {   // what a body leaves behind
    if (gore) { decal(R() < 0.5 ? DECAL.splat : DECAL.splat2, x, z, R() * TAU, r, r, C.blood, 0.96, 1, delay); decal(DECAL.pool, x + RS() * r * 0.2, z + RS() * r * 0.2, R() * TAU, r * 0.55, r * 0.55, C.blood, 0.9, 1, (delay || 0) + 0.25); }
    else decal(DECAL.scorch, x, z, R() * TAU, r * 0.9, r * 0.9, C.ashD, 0.5, 0, delay);
  }
  const scorch = (x, z, r, a) => decal(R() < 0.5 ? DECAL.scorch : DECAL.burst, x, z, R() * TAU, r, r, C.black, a || 0.75, 0, 0);
  // forked lightning from a to b
  function lightning(ax, ay, az, bx, by, bz, c, w, life, delay) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.sqrt(dx * dx + dy * dy + dz * dz), n = clamp(Math.round(L * 1.6), 3, 9), j = Math.min(0.5, L * 0.12);
    let px = ax, py = ay, pz = az;
    for (let i = 1; i <= n; i++) {
      const k = i / n, e = i === n ? 0 : 1, x = ax + dx * k + RS() * j * e, y = ay + dy * k + RS() * j * e, z = az + dz * k + RS() * j * e;
      seg(px, py, pz, x, y, z, w, w, life, c, 1, 1, 1, delay);
      if (i < n && R() < 0.35) seg(x, y, z, x + RS() * 0.9, y + RS() * 0.7, z + RS() * 0.9, w * 0.5, w * 0.1, life * 0.7, c, 0.8, 1, 1, delay);
      px = x; py = y; pz = z;
    }
    emit(CELL.soft, bx, by, bz, 0, 0, 0, life, 0.5, 0.25, C.white, 0.9, c, 1, 0, 0, 0, 0, 0, 0, 0, delay || 0);
  }

  // ---- lit meshes: projectiles, gibs, spikes, zone props, the fist ----
  const litMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.08 });
  const hotMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const iceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.62, emissive: 0x16334a, depthWrite: false });
  const spikeIceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0, emissive: 0x143048, flatShading: true });
  const gunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.96 });
  const waveMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.93, side: THREE.DoubleSide });
  const wingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
  const OWNED = [litMat, hotMat, iceMat, spikeIceMat, gunkMat, waveMat, wingMat, mPart, mSeg, mRing, mDecal, mNum];
  function imesh(geo, mat, cap, shadow) {
    const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = !!shadow; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.userData.cap = cap; root.add(m); return m;
  }
  const PM = {}; for (const k in SH.proj) PM[k] = imesh(SH.proj[k], k === 'lava' || k === 'rivet' ? hotMat : litMat, k === 'rivet' ? 32 : k === 'rock' ? 4 : 20, k === 'rock');
  const mMeat = imesh(SH.gib.meat, litMat, 44), mBone = imesh(SH.gib.bone, litMat, 28);
  const mIce = imesh(SH.spike.ice, spikeIceMat, 40, true), mRoot = imesh(SH.spike.root, litMat, 44, true), mBlock = imesh(SH.spike.block, iceMat, 12);
  mBlock.renderOrder = 5;
  const IM = [...Object.values(PM), mMeat, mBone, mIce, mRoot, mBlock];
  function place(m, x, y, z, dx, dy, dz, spin, sx, sy, sz) {   // forward (+Z of the model) along d, rolled by spin
    if (m.count >= m.userData.cap) return;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; _v2.set(dx / l, dy / l, dz / l); _q.setFromUnitVectors(ZAXIS, _v2);
    if (spin) { _q2.setFromAxisAngle(ZAXIS, spin); _q.multiply(_q2); }
    m.setMatrixAt(m.count++, _m4.compose(_v.set(x, y, z), _q, _s.set(sx, sy === undefined ? sx : sy, sz === undefined ? sx : sz)));
  }
  function placeE(m, x, y, z, rx, ry, rz, sx, sy, sz) {
    if (m.count >= m.userData.cap) return;
    _e.set(rx, ry, rz); _q.setFromEuler(_e); m.setMatrixAt(m.count++, _m4.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz)));
  }

  // zone props (few, so plain meshes)
  const props = (geo, mat, n) => { const a = []; for (let i = 0; i < n; i++) { const m = new THREE.Mesh(geo, mat); m.visible = false; m.userData.zone = 0; root.add(m); a.push(m); } return a; };
  const gunks = props(SH.gunk, gunkMat, 4), waves = props(SH.wave, waveMat, 2), mounds = props(SH.mound, litMat, 8);
  for (const g of gunks) g.renderOrder = 2;
  const takeProp = (list, id) => { for (const m of list) if (m.userData.zone === id) return m; for (const m of list) if (!m.userData.zone) { m.userData.zone = id; return m; } return null; };
  const freeProps = (list, id) => { for (const m of list) if (m.userData.zone === id) { m.userData.zone = 0; m.visible = false; } };
  // wings for a fighter under Black Wings
  const wings = []; for (let i = 0; i < 4; i++) { const g = new THREE.Group(), l = new THREE.Mesh(SH.wing, wingMat), r = new THREE.Mesh(SH.wing, wingMat); r.scale.x = -1; g.add(l, r); g.visible = false; g.userData = { id: 0, l, r, seen: 0 }; root.add(g); wings.push(g); }
  // fists
  const fists = []; for (let i = 0; i < 2; i++) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, transparent: true }), bandMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, transparent: true });
    const g = new THREE.Group(), body = new THREE.Mesh(SH.fist.body, mat), curl = new THREE.Mesh(SH.fist.curl, mat), down = new THREE.Mesh(SH.fist.down, mat), band = new THREE.Mesh(SH.fist.band, bandMat);
    body.castShadow = curl.castShadow = down.castShadow = true; g.add(body, curl, down, band); g.visible = false; root.add(g); OWNED.push(mat, bandMat);
    fists.push({ g, mat, bandMat, curl, down, on: false, t0: 0, x: 0, z: 0, uid: 0, own: false, hit: false, top: 0, yaw: 0 });
  }

  // gibs: tiny rigid bodies, structure-of-arrays
  const GN = 72, gb = { on: new Uint8Array(GN), p: new Float32Array(GN * 3), v: new Float32Array(GN * 3), r: new Float32Array(GN * 3), w: new Float32Array(GN * 3), s: new Float32Array(GN), t: new Float32Array(GN), kind: new Uint8Array(GN), n: 0 };
  function gib(kind, x, y, z, vx, vy, vz, s) {
    const i = gb.n; gb.n = (i + 1) % GN; gb.on[i] = 1; gb.kind[i] = kind; gb.s[i] = s; gb.t[i] = T;
    gb.p[i * 3] = x; gb.p[i * 3 + 1] = y; gb.p[i * 3 + 2] = z; gb.v[i * 3] = vx; gb.v[i * 3 + 1] = vy; gb.v[i * 3 + 2] = vz;
    gb.r[i * 3] = R() * 6; gb.r[i * 3 + 1] = R() * 6; gb.r[i * 3 + 2] = R() * 6; gb.w[i * 3] = RS() * 12; gb.w[i * 3 + 1] = RS() * 12; gb.w[i * 3 + 2] = RS() * 12;
  }
  function gibs(x, y, z, n, sp, scale, dx, dz) {
    if (!gore) return; n = cnt(n);
    for (let i = 0; i < n; i++) { const an = R() * TAU, v = sp * (0.35 + R() * 0.8); gib(R() < 0.68 ? 0 : 1, x + RS() * 0.15, y + R() * 0.3, z + RS() * 0.15, Math.cos(an) * v + (dx || 0) * sp * 0.6, 2.2 + R() * sp * 1.1, Math.sin(an) * v + (dz || 0) * sp * 0.6, scale * (0.7 + R() * 0.7)); }
  }
  function stepGibs(dt) {
    for (let i = 0; i < GN; i++) {
      if (!gb.on[i]) continue;
      const a = i * 3, age = T - gb.t[i]; let s = gb.s[i];
      if (age > 9) { gb.on[i] = 0; continue; } if (age > 8) s *= 9 - age;
      const fl = gy + 0.05 * s + 0.02;
      gb.v[a + 1] -= GRAV * dt; gb.p[a] += gb.v[a] * dt; gb.p[a + 1] += gb.v[a + 1] * dt; gb.p[a + 2] += gb.v[a + 2] * dt;
      if (gb.p[a + 1] < fl) {
        gb.p[a + 1] = fl;
        if (gb.v[a + 1] < -1.6) { gb.v[a + 1] *= -0.32; if (gore) decal(DECAL.drip, gb.p[a], gb.p[a + 2], R() * TAU, 0.13 * s + 0.05, 0.13 * s + 0.05, C.blood, 0.95, 1, 0); gb.w[a] *= 0.5; gb.w[a + 1] *= 0.5; gb.w[a + 2] *= 0.5; } else { gb.v[a + 1] = 0; gb.w[a] = gb.w[a + 1] = gb.w[a + 2] = 0; }
        const f = Math.max(0, 1 - 7 * dt); gb.v[a] *= f; gb.v[a + 2] *= f;
      }
      gb.r[a] += gb.w[a] * dt; gb.r[a + 1] += gb.w[a + 1] * dt; gb.r[a + 2] += gb.w[a + 2] * dt;
      placeE(gb.kind[i] ? mBone : mMeat, gb.p[a], gb.p[a + 1], gb.p[a + 2], gb.r[a], gb.r[a + 1], gb.r[a + 2], s, s, s);
    }
  }

  // spikes that burst out of the ground, stand, then sink (ice) or stay a while (roots)
  const SN_ = 84, sk = { on: new Uint8Array(SN_), kind: new Uint8Array(SN_), x: new Float32Array(SN_), z: new Float32Array(SN_), h: new Float32Array(SN_), rot: new Float32Array(SN_), tx: new Float32Array(SN_), tz: new Float32Array(SN_), t0: new Float32Array(SN_), hold: new Float32Array(SN_), n: 0 };
  function spike(kind, x, z, h, hold, delay, tx, tz) {
    const i = sk.n; sk.n = (i + 1) % SN_; sk.on[i] = 1; sk.kind[i] = kind; sk.x[i] = x; sk.z[i] = z; sk.h[i] = h; sk.rot[i] = R() * TAU; sk.tx[i] = tx || RS() * 0.25; sk.tz[i] = tz || RS() * 0.25; sk.t0[i] = T + delay; sk.hold[i] = hold;
  }
  function stepSpikes() {
    for (let i = 0; i < SN_; i++) {
      if (!sk.on[i]) continue;
      const age = T - sk.t0[i]; if (age < 0) continue;
      let k; if (age < 0.14) { const q = age / 0.14 - 1; k = 1 + 2.2 * q * q * q + 1.2 * q * q; } else if (age < sk.hold[i]) k = 1; else { k = 1 - (age - sk.hold[i]) / 0.3; if (k <= 0) { sk.on[i] = 0; continue; } }
      placeE(sk.kind[i] ? mRoot : mIce, sk.x[i], gy - 0.02, sk.z[i], sk.tx[i], sk.rot[i], sk.tz[i], sk.h[i] * (0.8 + 0.2 * k), sk.h[i] * k, sk.h[i] * (0.8 + 0.2 * k));
    }
  }

  // ---- reading the sim ----
  const TOPS = { hand: 1.4, heart: 2.6, hulk: 3.0, gallows: 3.3, scorch: 2.6, geyser: 0.9, bonepit: 1.0, mortar: 1.3, hivemaw: 1.8, wyrm: 1.0, crows: 0.5, hornet: 0.3, kevin: 1.0, hound: 0.9, gorewheel: 1.3 };
  const topOf = u => (ctx.height ? ctx.height(u) : (TOPS[u.card] || u.r * 3.7) * (u.huge ? 1.4 : 1));
  const baseOf = u => gy + u.z * FLY;
  const midOf = u => baseOf(u) + topOf(u) * 0.55;
  const find = (S, id) => { if (id) { const U = S.units; for (let i = 0; i < U.length; i++) if (U[i].id === id) return U[i]; } return null; };
  const PKIND = { splinter: 'rib', bolter: 'bolt', maniac: 'bolt', corpselight: 'scream', bonepit: 'skull', mortar: 'shell', surgeon: 'jar', chain: 'hook', voidpriest: 'orb', bloat: 'gob', vulkar: 'lava', thalgrim: 'water', rotwald: 'root', ironmaw: 'rivet', noxgar: 'soul' };

  const precs = [], zrecs = [], recPool = [];
  const newRec = () => recPool.pop() || { id: 0, kind: '', seen: 0, x: 0, y: 0, z: 0, dx: 0, dz: 0, h0: 0, h1: 0, sx: 0, sz: 0, tid: 0, side: 0, acc: 0, born: 0, a: 0 };
  const frost = new Map(), locked = new Map();   // unit id -> sim step until which it shows ice / shackles instead of the plain stun mark

  function syncProj(S, alpha, dt) {
    const P = S.proj;
    for (let i = 0; i < P.length; i++) {
      const q = P[i]; let r = recGet(precs, q.id);
      const kind = PKIND[q.giant || q.card] || 'bolt';
      if (!r) {
        r = newRec(); r.id = q.id; r.kind = kind; r.acc = 0; r.born = T; r.tid = q.tid; r.side = q.side; precs.push(r);
        const src = find(S, q.src); r.h0 = q.back ? gy + 1 : !src ? gy + 1 : src.card === 'hand' ? gy + 1.5 : q.high ? gy + topOf(src) * 0.96 : src.card === 'mortar' ? gy + 1.3 : midOf(src) + topOf(src) * 0.12; r.h1 = gy + 0.9;
      }
      r.seen = frame;
      const tg = q.lob ? null : find(S, q.tid); if (tg) r.h1 = midOf(tg); else if (q.lob) r.h1 = gy + 0.15;
      const x = q.px + (q.x - q.px) * alpha, y = q.py + (q.y - q.py) * alpha;
      const ax = x - q.sx, ay = y - q.sy, bx = q.tx - x, by = q.ty - y, d0 = Math.sqrt(ax * ax + ay * ay), d1 = Math.sqrt(bx * bx + by * by), tot = d0 + d1 || 1, p = d0 / tot;
      const arc = q.lob ? 0.9 + tot * 0.22 : tot * 0.035, wy = r.h0 + (r.h1 - r.h0) * p + arc * 4 * p * (1 - p);
      const wx = x - 7, wz = 13 - y, l = d1 || 1, dx = bx / l, dz = -by / l, dy = ((r.h1 - r.h0) + arc * 4 * (1 - 2 * p)) / tot;
      r.x = wx; r.y = wy; r.z = wz; r.dx = dx; r.dz = dz; r.sx = q.sx - 7; r.sz = 13 - q.sy;
      r.acc += dt; const tick = r.acc > 0.03; if (tick) r.acc = 0;
      const v = q.v * TICK;
      switch (kind) {
        case 'rib': place(PM.rib, wx, wy, wz, dx, dy, dz, q.id, 1.15); if (tick) emit(CELL.streak, wx, wy, wz, dx * 0.5, 0, dz * 0.5, 0.12, 0.03, 0.01, C.bone, 0.35, C.bone, 0, 0, 0, 0.5, 0, 0, 0.1, 0, 0); break;
        case 'bolt': place(PM.bolt, wx, wy, wz, dx, dy, dz, 0, 1.25); if (tick) emit(CELL.streak, wx, wy, wz, dx * 0.5, 0, dz * 0.5, 0.1, 0.025, 0.01, C.ash, 0.3, C.ash, 0, 0, 0, 0.5, 0, 0, 0.1, 0, 0); break;
        case 'skull': place(PM.skull, wx, wy, wz, dx, dy + 0.3, dz, T * 9 + q.id, 1.1); if (tick) emit(CELL.smoke, wx, wy, wz, 0, 0.1, 0, 0.3, 0.07, 0.14, C.bone, 0.22, C.dust, 0, 0, 1, 0, R() * 6, 0, 0.1, 0, 0); break;
        case 'shell': placeE(PM.shell, wx, wy, wz, T * 5 + q.id, 0, T * 3, 1.15, 1.15, 1.15); if (tick) { emit(CELL.smoke, wx, wy + 0.28, wz, RS() * 0.2, 0.3, RS() * 0.2, 0.55, 0.07, 0.2, C.smokeL, 0.4, C.smoke, 0, -0.3, 1, 0, R() * 6, RS(), 0.1, 0, 0); emit(CELL.soft, wx, wy + 0.3, wz, RS(), 1, RS(), 0.2, 0.035, 0.01, C.fire1, 1, C.fire2, 1, 3, 0, 0, 0, 0, 0.3, 0, 0); } break;
        case 'jar': placeE(PM.jar, wx, wy, wz, T * 7 + q.id, 0, T * 2, 1.2, 1.2, 1.2); if (tick && gore && R() < 0.5) emit(CELL.drop, wx, wy, wz, RS() * 0.4, 0.2, RS() * 0.4, 0.3, 0.03, 0.02, C.bloodL, 0.9, C.blood, 0, GRAV, 0, 0.1, 0, 0, 0.8, 0, 0); break;
        case 'hook': { place(PM.hook, wx, wy, wz, dx, dy, dz, 0, 1.3); const src = find(S, q.src); if (src) line(src.x - 7, midOf(src) + 0.1, 13 - src.y, wx, wy, wz, 0.05, 0.05, C.iron, 0.95, 0, 2); break; }
        case 'orb': place(PM.orb, wx, wy, wz, dx, dy, dz, 0, 1); sprite(CELL.ring, wx, wy, wz, 0.27, C.void1, 0.9, 0.7, T * 3); sprite(CELL.soft, wx, wy, wz, 0.5, C.void1, 0.3, 1, 0);
          if (tick) emit(CELL.soft, wx + RS() * 0.25, wy + RS() * 0.25, wz + RS() * 0.25, -dx * 0.5, 0, -dz * 0.5, 0.3, 0.05, 0.01, C.void1, 0.8, C.voidD, 0.6, 0, 0, 0, 0, 0, 0.2, 0, 0); break;
        case 'gob': place(PM.gob, wx, wy, wz, dx, dy, dz, T * 6, 1.1, 1.1, 1.35); if (tick) emit(CELL.drop, wx, wy, wz, RS() * 0.3, 0, RS() * 0.3, 0.3, 0.035, 0.015, C.bile, 0.8, C.gas, 0, GRAV * 0.6, 0, 0.1, 0, 0, 0.6, 0, 0); break;
        case 'lava': placeE(PM.lava, wx, wy, wz, T * 4, q.id, T * 3, 1, 1, 1); sprite(CELL.soft, wx, wy, wz, 0.55, C.lava, 0.4, 1, 0);
          if (tick) { emit(CELL.smoke, wx, wy, wz, RS() * 0.2, 0.2, RS() * 0.2, 0.5, 0.1, 0.24, C.smokeL, 0.35, C.smoke, 0, -0.4, 1, 0, R() * 6, RS(), 0.1, 0, 0); emit(CELL.soft, wx, wy, wz, RS() * 0.8, -0.5, RS() * 0.8, 0.45, 0.04, 0.012, C.fire1, 1, C.fire2, 1, GRAV * 0.5, 0, 0, 0, 0, 0.4, 0, 0); } break;
        case 'rivet': place(PM.rivet, wx, wy, wz, dx, dy, dz, 0, 1.7); line(wx - dx * 0.9, wy - dy * 0.9, wz - dz * 0.9, wx, wy, wz, 0.02, 0.07, C.spark, 0.85, 1, 4); break;
        case 'water': { const L = Math.min(d0, 1.5); line(wx - dx * L, wy - dy * L + 0.02, wz - dz * L, wx, wy, wz, 0.05, 0.16, C.waterL, 0.9, 0.15, 4); sprite(CELL.drop, wx, wy, wz, 0.15, C.waterL, 0.95, 0.2, 0);
          if (tick) emit(CELL.drop, wx, wy, wz, RS() * 0.9 - dx * v * 0.2, 0.6 + R(), RS() * 0.9 - dz * v * 0.2, 0.35, 0.03, 0.015, C.waterL, 0.85, C.water, 0, GRAV, 0, 0.14, 0, 0, 0.7, 0, 0); break; }
        case 'root': { // a whip of root from the hand to its tip: drawn whole each frame, sagging and waving
          const N = 7, ox = r.sx, oy = r.h0, oz = r.sz; let px = ox, py = oy, pz = oz;
          for (let k = 1; k <= N; k++) { const t = k / N, w = Math.sin(t * 9 - T * 22) * 0.16 * (1 - t) * 2 * t, x2 = ox + (wx - ox) * t - dz * w, y2 = oy + (wy - oy) * t + Math.sin(t * 3.14) * 0.3, z2 = oz + (wz - oz) * t + dx * w; line(px, py, pz, x2, y2, z2, 0.085 - t * 0.05 + 0.007, 0.085 - (t + 1 / N) * 0.05, C.wood, 1, 0, 3); px = x2; py = y2; pz = z2; }
          sprite(CELL.splinter, wx, wy, wz, 0.14, C.woodL, 1, 0, 0, dx, dy, dz, 0.001); break; }
        case 'soul': sprite(CELL.soft, wx, wy, wz, 0.34, C.soul, 0.35, 1, 0); sprite(CELL.skull, wx, wy, wz, 0.14, C.soul, 0.9, 0.25, Math.sin(T * 8) * 0.2);
          if (tick) emit(CELL.soft, wx, wy, wz, RS() * 0.2, 0.1, RS() * 0.2, 0.4, 0.07, 0.01, C.soul, 0.5, C.void1, 0.8, 0, 0, 0, 0, 0, 0.1, 0, 0); break;
        case 'scream': sprite(CELL.soft, wx, wy, wz, 0.6, C.heal, 0.3, 1, 0); sprite(CELL.scream, wx, wy, wz, 0.4 + Math.sin(T * 30 + q.id) * 0.03, C.ghost, 1, 0.3, 0, dx, dy, dz, 0.012);
          if (tick) emit(CELL.smoke, wx, wy, wz, RS() * 0.2, 0.15, RS() * 0.2, 0.4, 0.16, 0.04, C.ghost, 0.4, C.heal, 0.4, 0, 0, 0, R() * 6, 0, 0.1, 0, 0); break;
      }
    }
    for (let i = precs.length - 1; i >= 0; i--) { const r = precs[i]; if (r.seen === frame) continue;   // gone: it landed (the sim's hit/boom events draw the impact; these are the extras)
      if (r.kind === 'water') splash(r.x, r.y, r.z, 7, C.water, C.waterL, 2.2);
      else if (r.kind === 'soul') { for (let i = 0; i < 6; i++) { const k = i / 6; emit(CELL.soft, r.x, r.y, r.z, (r.sx - r.x) * 1.6, (r.h0 - r.y) * 1.6 + 0.6, (r.sz - r.z) * 1.6, 0.6, 0.06, 0.02, C.bloodL, 0.9, C.soul, 0.6, 0, 0, 0.2, 0, 0, 0.6, 0, k * 0.2); } }
      else if (r.kind === 'gob') splash(r.x, r.y, r.z, 6, C.gas, C.bile, 1.8);
      else if (r.kind === 'rivet') sparks(r.x, r.y, r.z, -r.dx, -r.dz, 3, C.spark, 3);
      else if (r.kind === 'scream') puff(r.x, r.y, r.z, 2, 0.25, C.waterL, 0.3, 0.4, 0.4, 0.6, C.heal);
      precs[i] = precs[precs.length - 1]; precs.pop(); recPool.push(r);
    }
  }

  function syncZones(S, alpha, dt) {
    const Z = S.zones, st = S.t - 1 + alpha;
    for (let i = 0; i < Z.length; i++) {
      const z = Z[i]; let r = recGet(zrecs, z.id); const fresh = !r;
      if (!r) { r = newRec(); r.id = z.id; r.kind = z.kind; r.born = T; r.a = R() * 9; zrecs.push(r); }
      r.seen = frame;
      const x = (z.px + (z.x - z.px) * alpha) - 7, zz = 13 - (z.py + (z.y - z.py) * alpha), age = T - r.born, left = (z.end - st) / TICK, io = sat(age * 4) * sat(left * 3), rad = z.rad;
      r.x = x; r.z = zz;
      switch (z.kind) {
        case 'fire': {
          if (fresh) { scorch(x, zz, rad * 1.05, 0.7); flames(x, gy, zz, rad * 0.8, rad * 6, 0.3); }
          disc(x, zz, rad * 1.2, C.fire2, (0.2 + 0.05 * Math.sin(T * 17 + r.a)) * io, 1, 1, 0.035); disc(x, zz, rad * 1.02, C.lava, 0.5 * io, 0.9, 3, 0.03, r.a);
          const n = rad * rad * 8 * dt * io; flames(x, gy + 0.02, zz, rad * 0.9, n, 0.24);   // low flames: the fighters standing in it must still read
          if (R() < rad * 2.2 * dt) emit(CELL.smoke, x + RS() * rad * 0.6, gy + 0.6, zz + RS() * rad * 0.6, RS() * 0.2, 1.1, RS() * 0.2, 1.3, 0.22, 0.6, C.smoke, 0.3, C.smokeL, 0, -0.2, 0.6, 0, R() * 6, RS() * 0.5, 0.1, 0, 0);
          if (R() < rad * 3 * dt) embers(x, gy + 0.2, zz, rad * 0.8, 1, 2.2);
          break; }
        case 'gunk': {
          const m = takeProp(gunks, z.id); if (m) { const s = rad * (0.25 + 0.75 * (1 - Math.pow(1 - sat(age * 2.2), 3))) * (0.3 + 0.7 * sat(left * 2)); m.visible = true; m.position.set(x, gy + 0.03, zz); m.scale.set(s, 1, s); m.rotation.y = r.a; }
          if (fresh) { blood(x, gy + 0.3, zz, 0, 0, 3.4, 16, 5, gore ? null : C.tar); ring(x, zz, 0.3, rad, 0.1, 0.4, gore ? C.blood : C.tar, 0.6, 0, 0, 0.04); }
          if (R() < 2.5 * dt) { const an = R() * TAU, d = Math.sqrt(R()) * rad * 0.8; ring(x + Math.cos(an) * d, zz + Math.sin(an) * d, 0.02, 0.1 + R() * 0.1, 0.3, 0.5, gore ? C.bloodL : C.ashD, 0.6, 0, 0, 0.05); }
          break; }
        case 'hole': {
          const pull = sat(age * 3) * sat(left * 4), core = rad * 0.34 * pull;
          disc(x, zz, rad * 1.02 * pull, C.voidD, 0.5, 0, 1, 0.03); disc(x, zz, rad * 0.95 * pull, C.void1, 0.3, 0.85, 5, 0.04, r.a); disc(x, zz, core, C.voidD, 1, 0, 2, 0.05, r.a + T); disc(x, zz, core * 1.12, C.void1, 0.9, 0.6, 0, 0.055, 0, 0.09);
          const n = cnt(26 * dt * pull); for (let k = 0; k < n; k++) { const an = R() * TAU, d = rad * (0.6 + R() * 0.45), life = 0.45 + R() * 0.2, sp = d / life * 1.05; emit(CELL.streak, x + Math.cos(an) * d, gy + 0.1 + R() * 0.5, zz + Math.sin(an) * d, -Math.cos(an) * sp + Math.sin(an) * 1.2, -0.2, -Math.sin(an) * sp - Math.cos(an) * 1.2, life, 0.028, 0.012, C.void1, 0.85, C.voidD, 0.7, 0, 0.3, 0.12, 0, 0, 0.6, 0, 0); }
          if (fresh) { ring(x, zz, rad * 1.2, core, 0.08, 0.35, C.void1, 0.8, 0.8, 0, 0.05); shake(0.12); }
          break; }
        case 'erupt': {
          disc(x, zz, rad * 1.5, C.fire2, 0.3 * io, 1, 1, 0.025); disc(x, zz, rad * 1.15, C.lava, io, 0.9, 3, 0.03, r.a); disc(x, zz, 0.9, C.fire1, 0.8 * io, 1, 1, 0.035);
          { const n = cnt(24 * dt * io); for (let k = 0; k < n; k++) { const an = R() * TAU, sp = 0.8 + R() * 2.2, vy = 6 + R() * 7; emit(CELL.drop, x, gy + 0.2, zz, Math.cos(an) * sp, vy, Math.sin(an) * sp, 2 * vy / GRAV, 0.06 + R() * 0.06, 0.05, C.fireA, 1, C.fire3, 0.6, GRAV, 0, 0.12, 0, 0, 0.9, 0, 0); } flames(x, gy, zz, 0.5, 26 * dt * io, 0.5); }
          if (R() < 30 * dt) embers(x, gy + 0.1, zz, rad * 0.9, 1, 3.4);
          if (R() < 7 * dt) puff(x + RS() * rad * 0.7, gy + 0.3, zz + RS() * rad * 0.7, 1, 0.4, C.smoke, 0.35, 1.4, 0.3, 1.6, C.smokeL);
          break; }
        case 'wave': {
          const m = takeProp(waves, z.id), f = z.side ? 1 : -1;   // world z direction of travel
          if (m) { m.visible = true; m.position.set(0, gy - 0.02, zz); m.rotation.y = f > 0 ? 0 : Math.PI; const s = sat(age * 3) * sat(left * 5); m.scale.set(1, (0.86 + 0.1 * Math.sin(T * 9)) * s, 1); }
          const n = cnt(70 * dt); for (let k = 0; k < n; k++) { const px = RS() * 7.2; emit(R() < 0.6 ? CELL.smoke : CELL.drop, px, gy + 1.3 + R() * 0.5, zz + f * (0.5 + R() * 0.4), RS() * 0.6, 0.8 + R() * 1.8, f * (4 + R() * 3), 0.4 + R() * 0.35, 0.05 + R() * 0.08, 0.16, C.waterL, 0.75, C.waterL, 0.1, GRAV * 0.7, 0.4, 0, R() * 6, 0, 0.3, 0, 0); }
          const n2 = cnt(26 * dt); for (let k = 0; k < n2; k++) emit(CELL.smoke, RS() * 7.2, gy + 0.08, zz - f * (0.6 + R() * 1.6), 0, 0.05, f * 1.5, 0.9, 0.2, 0.42, C.waterL, 0.22, C.water, 0, 0, 1.5, 0, R() * 6, 0, 0.1, 0, 0);
          if (fresh) shake(0.5);
          break; }
        case 'storm': {
          disc(x, zz, rad * 1.35, C.black, 0.6 * io, 0, 1, 0.03); disc(x, zz, rad, C.zap, 0.5 * io, 0.3, 0, 0.035, 0, 0.03);
          for (let k = 0; k < 14; k++) { const an = k * 2.4 + T * (0.2 + (k % 3) * 0.07) + r.a, d = rad * (0.1 + 0.75 * hash(k + 3)), low = k < 5; sprite(CELL.smoke, x + Math.cos(an) * d, gy + (low ? 2.9 : 3.5) + Math.sin(k * 1.9 + T * 0.7) * 0.15, zz + Math.sin(an) * d, (low ? 1.5 : 1.2) + hash(k) * 0.6, low ? C.cloudD : C.cloud, 0.92 * io, 0, an * 0.3); }
          if (Math.sin(T * 23 + r.a) > 0.93) sprite(CELL.soft, x + RS() * rad * 0.4, gy + 3.1, zz + RS() * rad * 0.4, 1.4, C.zap, 0.35 * io, 1, 0);
          const n = cnt(46 * dt * io); for (let k = 0; k < n; k++) { const an = R() * TAU, d = Math.sqrt(R()) * rad; emit(CELL.streak, x + Math.cos(an) * d, gy + 2.9, zz + Math.sin(an) * d, 0.6, -10, 0.2, 0.28, 0.016, 0.016, C.rain, 0.6, C.rain, 0.2, 0, 0, 0.07, 0, 0, 0.9, 0, 0); }
          break; }
        case 'star': {
          const p = sat((S.t + alpha - z.born) / Math.max(1, z.end - 1 - z.born));
          disc(x, zz, rad * (0.35 + 0.65 * p), C.black, 0.4 + 0.4 * p, 0, 4, 0.035); disc(x, zz, rad * (0.35 + 0.65 * p), C.fire2, (0.45 + 0.5 * p) * (0.75 + 0.25 * Math.sin(T * 18)), 0.6, 0, 0.04, 0, 0.07);
          if (p < 1) { const h = (1 - p) * 17, fx_ = x + (1 - p) * 4.5 * (x > 0 ? 1 : -1), fz = zz - (1 - p) * 3; placeE(PM.rock, fx_, gy + 0.3 + h, fz, T * 3, T * 2, r.a, 1, 1, 1); sprite(CELL.soft, fx_, gy + 0.3 + h, fz, 1.5, C.fire2, 0.55, 1, 0);
            const n = cnt(60 * dt); for (let k = 0; k < n; k++) emit(CELL.smoke, fx_ + RS() * 0.3, gy + 0.5 + h + RS() * 0.3, fz + RS() * 0.3, RS() * 0.4, 1.5, RS() * 0.4, 0.5 + R() * 0.4, 0.34, 0.7, C.fire2, 0.85, C.smoke, 0.25, 0, 0.5, 0, R() * 6, RS(), 0.2, 0, 0); }
          break; }
        case 'tunnel': {
          const a = takeProp(mounds, z.id), s = sat(age * 5) * sat(left * 3);
          if (a) { a.visible = true; a.position.set(x, gy + 0.005, zz); a.scale.set(0.9, 0.9 * s, 0.9); a.rotation.y = r.a; }
          const b = takeProp(mounds, -z.id); if (b) { b.visible = true; b.position.set(z.ex - 7, gy + 0.005, 13 - z.ey); b.scale.set(1.0, 1.0 * s, 1.0); b.rotation.y = r.a + 2; }
          break; }
        case 'trail': {
          const x0 = z.x0 - 7, z0 = 13 - z.y0, x1 = z.x1 - 7, z1 = 13 - z.y1;
          if (fresh) for (let k = 0; k < 4; k++) { const t = (k + 0.5) / 4; decal(DECAL.scorch, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, R() * TAU, 0.55, 0.55, C.black, 0.6, 0, 0); }
          const n = cnt(110 * dt * sat(left * 1.4)); for (let k = 0; k < n; k++) { const t = R(); flames(x0 + (x1 - x0) * t, gy + 0.02, z0 + (z1 - z0) * t, 0.25, 1, 0.26); }
          break; }
      }
    }
    for (let i = zrecs.length - 1; i >= 0; i--) { const r = zrecs[i]; if (r.seen === frame) continue;
      if (r.kind === 'gunk') freeProps(gunks, r.id); else if (r.kind === 'wave') freeProps(waves, r.id); else if (r.kind === 'tunnel') { freeProps(mounds, r.id); freeProps(mounds, -r.id); }
      else if (r.kind === 'hole') { ring(r.x, r.z, 0.2, 1.6, 0.14, 0.35, C.void1, 0.8, 0.8, 0, 0.05); debris(r.x, gy + 0.2, r.z, 6, C.voidD, 0.05, 2.6); }
      zrecs[i] = zrecs[zrecs.length - 1]; zrecs.pop(); recPool.push(r);
    }
  }

  // marks on fighters: read straight off the unit every frame, so they can never drift out of step with the sim
  function syncUnits(S, alpha, dt) {
    const U = S.units, now = S.t;
    for (let i = 0; i < U.length; i++) {
      const u = U[i]; if (u.dep > 0) continue;
      const x = u.px + (u.x - u.px) * alpha - 7, z = 13 - (u.py + (u.y - u.py) * alpha), r = u.r;
      if (u.gone) {   // the Gravedigger under the ground: a travelling heave of dirt
        if (u.c > 0) { disc(x, z, 0.75, C.dirt, 0.75, 0, 1, 0.03); if (R() < 40 * dt) debris(x + RS() * 0.3, gy + 0.05, z + RS() * 0.3, 1, C.dirt, 0.06, 1.4, CELL.chunk, C.dirt, 1.6); if (R() < 14 * dt) puff(x, gy + 0.1, z, 1, 0.3, C.dust, 0.4, 0.6, 0.3, 0.5); }
        continue;
      }
      const base = baseOf(u), top = topOf(u), mid = base + top * 0.55, head = base + top;
      if (u.ice > 0) { const pulse = u.ice < 12 ? 1 + 0.05 * Math.sin(T * 50) : 1, s = (r + 0.28) / 0.66 * pulse; placeE(mBlock, x, base - 0.02, z, 0, u.id * 1.3, 0, s, (top + 0.35) / 2.3, s); if (R() < 3 * dt) emit(CELL.smoke, x + RS() * r, base + 0.2, z + RS() * r, RS() * 0.2, 0.15, RS() * 0.2, 1, 0.15, 0.4, C.ice, 0.22, C.iceD, 0.2, 0, 1, 0, R() * 6, 0, 0.1, 0, 0); }
      else if (u.stun > 0) {
        const fr = frost.get(u.id), lk = locked.get(u.id);
        if (fr > now) { const s = (r + 0.15) / 0.66; placeE(mBlock, x, base - 0.02, z, 0, u.id * 1.3, 0, s, top * 0.5 / 2.3, s); }
        else if (lk > now) {   // Dead Stop: shackled to the ground
          disc(x, z, r + 0.3, C.brass, 0.85, 0.2, 0, 0.045, 0, 0.12);
          for (let k = 0; k < 3; k++) { const an = k * 2.094 + u.id; line(x + Math.cos(an) * (r + 0.75), gy + 0.03, z + Math.sin(an) * (r + 0.75), x + Math.cos(an) * r * 0.5, mid, z + Math.sin(an) * r * 0.5, 0.045, 0.045, C.iron, 0.95, 0, 2); }
        } else {         // stunned: his own teeth circle his head
          if (fr) frost.delete(u.id); if (lk) locked.delete(u.id);
          const rr = Math.min(0.7, r * 0.8 + 0.16), n = u.struct ? 6 : 4, sz = u.struct ? 0.16 : 0.125;
          for (let k = 0; k < n; k++) { const an = T * 4.2 + k * TAU / n + u.id; sprite(CELL.tooth, x + Math.cos(an) * rr, head + 0.2 + Math.sin(an * 2 + k) * 0.05, z + Math.sin(an) * rr * 0.55, sz, C.white, 1, 0, an * 1.7); }
          if (gore && R() < 2.2 * dt) emit(CELL.drop, x + RS() * rr, head + 0.15, z + RS() * rr * 0.5, 0, 0, 0, 0.45, 0.028, 0.02, C.bloodL, 0.95, C.blood, 0, GRAV, 0, 0.12, 0, 0, 0.9, 0, 0);
        }
      }
      if (u.root > 0) for (let k = 0; k < 4; k++) { const an = k * 1.571 + u.id * 0.7; line(x + Math.cos(an) * (r + 0.42), gy + 0.02, z + Math.sin(an) * (r + 0.42), x + Math.cos(an + 1.1) * r * 0.55, base + top * 0.42, z + Math.sin(an + 1.1) * r * 0.55, 0.06, 0.025, C.wood, 1, 0, 3); }
      if (u.slow > 0 && !u.struct && R() < 7 * dt) emit(CELL.drop, x + RS() * r * 0.7, base + top * 0.4 * R(), z + RS() * r * 0.7, 0, 0, 0, 0.4, 0.035, 0.025, gore ? C.blood : C.tar, 0.95, gore ? C.bloodD : C.tar, 0, GRAV * 0.5, 0, 0.1, 0, 0, 0.9, 0, 0);
      if (u.burn > 0) { if (R() < 16 * dt) flames(x, base + top * (0.15 + R() * 0.6), z, r * 0.6, 1, 0.15); if (R() < 2 * dt) emit(CELL.smoke, x, head, z, RS() * 0.2, 0.9, RS() * 0.2, 0.9, 0.14, 0.36, C.smoke, 0.3, C.smokeL, 0, 0, 0.6, 0, R() * 6, 0, 0.1, 0, 0); }
      if (u.blaze > 0) { sprite(CELL.soft, x, mid + 0.15, z, r * 1.3 + 0.3, C.fire2, 0.22 + 0.05 * Math.sin(T * 21 + u.id), 1, 0); if (R() < 20 * dt) flames(x + u.fx * r * 0.7, mid + R() * top * 0.3, z - u.fy * r * 0.7, r * 0.45, 1, 0.17); if (R() < 5 * dt) embers(x, mid, z, r, 1, 2); }
      if (u.haste > 0) { if (u.moving && R() < 16 * dt) emit(CELL.streak, x + RS() * r, base + R() * top * 0.8, z + RS() * r, -u.fx * 2.5, 0.1, u.fy * 2.5, 0.25, 0.03, 0.012, gore ? C.bloodL : C.ash, 0.6, gore ? C.blood : C.ashD, 0.15, 0, 0, 0.25, 0, 0, 0.2, 0, 0); if (R() < 4 * dt) emit(CELL.drop, x + u.fx * r * 0.5, head - top * 0.14, z - u.fy * r * 0.5, u.fx * 0.4, 0.3, -u.fy * 0.4, 0.5, 0.022, 0.02, C.waterL, 0.8, C.waterL, 0, GRAV, 0, 0.14, 0, 0, 0.9, 0, 0); }
      if (u.rage && R() < 7 * dt) emit(CELL.smoke, x + RS() * r * 0.5, head - 0.1, z + RS() * r * 0.5, RS() * 0.3, 1.2, RS() * 0.3, 0.6, 0.1, 0.3, gore ? C.bloodL : C.ash, 0.4, C.bloodD, 0, 0, 1, 0, R() * 6, RS(), 0.1, 0, 0);
      if (u.shield > 0 && !u.struct) sprite(CELL.ring, x, mid, z, Math.max(r * 1.5, top * 0.5) + 0.12, C.bone, 0.34 + 0.06 * Math.sin(T * 6 + u.id), 0.15, 0);
      if (u.poss > 0) { for (let k = -1; k <= 1; k++) line(x + k * r * 0.6, head - 0.1, z, x + k * r * 0.25 + Math.sin(T * 2 + k) * 0.1, head + 3.4, z - 0.3, 0.014, 0.004, C.soul, 0.75, 0.3, 0); sprite(CELL.soft, x, head + 0.1, z, 0.5, C.void1, 0.22, 1, 0); }
      if (u.second) sprite(CELL.skull, x, head + 0.42 + Math.sin(T * 2.4 + u.id) * 0.05, z, 0.13, C.soul, 0.75, 0.2, 0);
      if (u.linkT > now) { for (let j = i + 1; j < U.length; j++) { const o = U[j]; if (o.tag === u.tag && o.linkT > now && !o.gone) { line(x, mid, z, o.px + (o.x - o.px) * alpha - 7, midOf(o), 13 - (o.py + (o.y - o.py) * alpha), 0.055, 0.055, C.iron, 0.95, 0, 2); break; } } }
      if (u.wing > 0) {
        let w = null; for (let k = 0; k < wings.length; k++) if (wings[k].userData.id === u.id) w = wings[k]; if (!w) for (let k = 0; k < wings.length; k++) if (wings[k].userData.seen < frame - 1) { w = wings[k]; w.userData.id = u.id; break; }
        if (w) { const d = w.userData, s = top / 1.9, fl = Math.sin(T * 11 + u.id) * 0.55 + 0.25, yaw = Math.atan2(u.fx, -u.fy); d.seen = frame; w.visible = true; w.position.set(x - Math.sin(yaw) * r * 0.5, base + top * 0.74, z - Math.cos(yaw) * r * 0.5); w.rotation.y = yaw; w.scale.setScalar(s * (u.wing < 8 ? u.wing / 8 : 1)); d.l.rotation.z = fl; d.r.rotation.z = -fl; }
        if (R() < 1.5 * dt) feathers(x, mid, z, 1, 0.6);
      }
      if (u.card === 'scorch') {     // the burning eye's beam, from the lid to the ground where it cooks
        if (!u.stun) { const ex = x, ey = base + top * 0.86, ez = z, bx = x + u.a * u.range, bz = z - u.b * u.range, fl = 0.85 + 0.15 * Math.sin(T * 40);
          line(ex, ey, ez, bx, gy + 0.3, bz, 0.1, 0.2 * fl, C.fire2, 0.9, 1, 1); sprite(CELL.soft, bx, gy + 0.3, bz, 0.55 * fl, C.fire1, 0.6, 1, 0); disc(bx, bz, 0.8, C.fire2, 0.35 * fl, 1, 1, 0.035);
          if (R() < 14 * dt) embers(bx, gy + 0.15, bz, 0.3, 1, 2.2); if (R() < 5 * dt) emit(CELL.smoke, bx, gy + 0.3, bz, RS() * 0.2, 0.9, RS() * 0.2, 0.7, 0.12, 0.34, C.smoke, 0.3, C.smokeL, 0, 0, 0.6, 0, R() * 6, 0, 0.1, 0, 0); }
      } else if (u.card === 'gorewheel') { if (u.a > 2.5 && u.moving && R() < u.a * 5 * dt) { puff(x - u.fx * r, gy + 0.12, z + u.fy * r, 1, 0.26, C.dust, 0.38, 0.5, 0.2, 0.4); if (u.a > 6) sparks(x, gy + 0.08, z, -u.fx, u.fy, 1, C.spark, 2.5); } }
      else if (u.card === 'kevin') { if (R() < 4 * dt) emit(CELL.smoke, x + RS() * 0.2, mid - 0.2, z + RS() * 0.2, RS() * 0.1, -0.25, RS() * 0.1, 0.9, 0.1, 0.28, C.gas, 0.3, C.bile, 0, 0, 0.5, 0, R() * 6, 0, 0.1, 0, 0); }
      else if (u.card === 'wyrm') { if (R() < 1.6 * dt) seg(x + RS() * r, mid + RS() * 0.3, z + RS() * r, x + RS() * r * 1.6, mid + RS() * 0.5, z + RS() * r * 1.6, 0.03, 0.01, 0.1, C.zap, 0.9, 1, 1, 0); }
    }
    for (let k = 0; k < wings.length; k++) if (wings[k].userData.seen !== frame) { wings[k].visible = false; if (wings[k].userData.seen < frame - 1) wings[k].userData.id = 0; }
  }

  // Noxgar's Last Eclipse: the field goes dark under a black sun, and his fighters drink
  function syncGlobal(S, alpha, dt) {
    const st = S.t - 1 + alpha;
    for (let i = 0; i < S.players.length; i++) {
      const P = S.players[i], e = P.eclipse || 0; if (e <= st) continue;
      const k = sat((e - st) / 12) * sat((st - (e - 120)) / 8 + 0.3);
      disc(0, 0, 21, C.voidD, 0.62 * k, 0, 1, 0.02);
      const sy = gy + 7.5, sz = 0;
      sprite(CELL.soft, 0, sy, sz, 2.6, C.soul, 0.3 * k, 1, 0); sprite(CELL.drop, 0, sy, sz, 1.0, C.voidD, k, 0, 0); sprite(CELL.ring, 0, sy, sz, 1.12 + 0.015 * Math.sin(T * 9), C.soul, 0.95 * k, 0.8, T * 0.2);
      for (let j = 0; j < S.units.length; j++) { const u = S.units[j]; if (u.side === P.side && !u.struct && !u.dep && !u.gone && R() < 3 * dt) emit(CELL.soft, u.x - 7 + RS() * u.r, baseOf(u) + 0.2, 13 - u.y + RS() * u.r, 0, 0.9, 0, 0.9, 0.04, 0.01, C.soul, 0.8, C.void1, 0.8, 0, 0, 0, 0, 0, 0.3, 0, 0); }
    }
    for (let i = dots.length - 1; i >= 0; i--) { const d = dots[i]; if (T - d.t > 0.7) { number(d.x, d.y, d.z, d.sum, d.c, false); dots[i] = dots[dots.length - 1]; dots.pop(); dotPool.push(d); } }
  }

  // the Giant's Fist
  const THUMB = [1.24, -1.2, 0.3];
  function castFist(S, e) {
    let f = fists[0]; if (f.on && (!fists[1].on || fists[1].t0 < f.t0)) f = fists[1];
    f.on = true; f.hit = false; f.t0 = T; f.x = e.x - 7; f.z = 13 - e.y; f.uid = e.on || 0; f.own = !!e.on; f.side = e.side;
    f.yaw = (teamOf(e.side, -1) === 'foe' ? Math.PI : 0) + RS() * 0.25;
    f.curl.visible = !f.own; f.down.visible = f.own; f.bandMat.color.setHex(TEAM[teamOf(e.side, -1)] || TEAM.me);
    const u = find(S, f.uid); f.top = u ? baseOf(u) + topOf(u) : gy;
  }
  function stepFists(S, alpha) {
    for (let i = 0; i < fists.length; i++) {
      const f = fists[i]; if (!f.on) continue;
      const t = T - f.t0, FALL = 0.08, HOLD = f.own ? 0.75 : 0.6; let y, op = 1;
      if (f.own && S) { const u = find(S, f.uid); if (u) { f.x = u.px + (u.x - u.px) * alpha - 7; f.z = 13 - (u.py + (u.y - u.py) * alpha); f.top = baseOf(u) + topOf(u); } }
      const land = f.own ? f.top + 0.04 : gy;
      if (t < FALL) { const k = t / FALL; y = land + 11 * (1 - k * k); }
      else if (t < HOLD) {
        if (!f.hit) { f.hit = true; fistLands(f); }
        const q = t - FALL; y = land + (f.own ? -0.12 * Math.exp(-q * 9) * Math.cos(q * 24) : 0.05 * Math.exp(-q * 12) * Math.sin(q * 30));
      } else { const k = (t - HOLD) / 0.55; y = land + k * k * 8; op = 1 - k * k; if (k >= 1) { f.on = false; f.g.visible = false; continue; } }
      f.g.visible = true; f.mat.opacity = f.bandMat.opacity = op; f.g.rotation.set(0, f.yaw, 0);
      if (f.own) { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); f.g.position.set(f.x - (THUMB[0] * c + THUMB[2] * s), y - THUMB[1], f.z - (-THUMB[0] * s + THUMB[2] * c)); }
      else f.g.position.set(f.x, y, f.z);
      f.g.scale.setScalar(f.own ? 1 : 1.45);
    }
  }
  function fistLands(f) {
    const x = f.x, z = f.z;
    if (f.own) {   // the thumb presses down and the fighter swells
      shake(0.22); ring(x, z, 0.3, 1.9, 0.1, 0.5, teamCol(f.side), 0.8, 0.2, 0, 0.05); ring(x, z, 0.2, 1.3, 0.16, 0.4, C.white, 0.5, 0.2, 0, 0.05, 0.08); dustRing(x, z, 0.8, 8);
      for (let k = 0; k < 8; k++) { const an = k / 8 * TAU; emit(CELL.streak, x + Math.cos(an) * 0.5, gy + 0.2, z + Math.sin(an) * 0.5, Math.cos(an) * 0.6, 3.2, Math.sin(an) * 0.6, 0.45, 0.035, 0.01, C.white, 0.8, teamCol(f.side), 0.4, 0, 1, 0.2, 0, 0, 0.3, 0, 0.05); }
      return;
    }
    shake(0.75);
    decal(DECAL.cracks, x, z, R() * TAU, 2.5, 2.5, C.black, 0.9, 0, 0); decal(DECAL.scorch, x, z, 0, 2.1, 2.1, C.black, 0.45, 0, 0);
    ring(x, z, 1.2, 3.6, 0.12, 0.45, C.dust, 0.7, 0, 0, 0.06); ring(x, z, 1.0, 2.6, 0.3, 0.3, C.white, 0.35, 0.3, 0, 0.05);
    dustRing(x, z, 1.9, 22, C.dust, 0.5); debris(x, gy + 0.2, z, 22, C.stone, 0.085, 4.6, CELL.chunk, C.dirt, 3); debris(x, gy + 0.2, z, 10, C.dirt, 0.05, 3, CELL.chunk, C.dirt, 4.5);
    for (let k = 0; k < 10; k++) { const an = k / 10 * TAU + R(); puff(x + Math.cos(an) * 1.5, gy + 0.3, z + Math.sin(an) * 1.5, 1, 0.55, C.dust, 0.4, 1.3, 0.5, 1.1, C.smoke); }
  }

  // ---- events ----
  const dots = [], dotPool = [];   // burn / void / link damage is summed per fighter and shown as one number
  const MATK = { obsidian: 'glass', gorewheel: 'iron', mortar: 'iron', hulk: 'wood', risen: 'bone', wyrm: 'bone', geyser: 'stone', bonepit: 'bone', scorch: 'stone', kevin: 'gas', hornet: 'bug', crows: 'feather', bloat: 'flesh' };
  const NUMC = { me: lin(0xffa24a), foe: lin(0x6fbfff), ally: lin(0xffd070) };
  const recGet = (L, id) => { for (let i = 0; i < L.length; i++) if (L[i].id === id) return L[i]; return null; };
  let dirX = 0, dirZ = 1, flipT = -1, flipN = 0;
  function hitDir(S, e) {   // where the blow came from: the attacker mid-swing, the shot that just landed, or simply the enemy's end
    dirX = 0; dirZ = e.side === 0 ? 1 : -1; let bd = 1e9;
    if (e.kind === 'proj') { for (let i = 0; i < precs.length; i++) { const r = precs[i]; if (r.tid !== e.id) continue; const d = (r.x - (e.x - 7)) * (r.x - (e.x - 7)) + (r.z - (13 - e.y)) * (r.z - (13 - e.y)); if (d < bd && d < 6) { bd = d; dirX = r.dx; dirZ = r.dz; } } return; }
    const U = S.units;
    for (let i = 0; i < U.length; i++) { const o = U[i]; if (o.side === e.side || o.tgt !== e.id || S.t - o.at > 12) continue; const ax = e.x - o.x, az = -(e.y - o.y), d = ax * ax + az * az; if (d < bd && d > 1e-4) { bd = d; const l = Math.sqrt(d); dirX = ax / l; dirZ = az / l; } }
  }
  function onHit(e, S) {
    const u = find(S, e.id), x = e.x - 7, z = 13 - e.y, top = u ? topOf(u) : (TOPS[e.card] || 1.4), base = gy + (e.z || 0) * FLY, y = base + top * 0.6, r = u ? u.r : 0.4, dmg = e.dmg, k = e.kind;
    const numC = NUMC[teamOf(e.side, -1) === 'foe' ? 'me' : 'foe'];
    if (k === 'burn' || k === 'void' || k === 'link') {
      let d = recGet(dots, e.id); if (!d) { d = dotPool.pop() || { id: 0, sum: 0, t: 0, x: 0, y: 0, z: 0, c: null }; d.id = e.id; d.sum = 0; d.t = T; dots.push(d); }
      d.sum += dmg; d.x = x; d.y = base + top + 0.2; d.z = z; d.c = numC;
      if (k === 'burn') { if (R() < 0.6) embers(x, y, z, r, 1, 1.8); }
      else if (k === 'void') { for (let i = cnt(3); i > 0; i--) emit(CELL.soft, x + RS() * r, y + RS() * 0.3, z + RS() * r, RS(), 1.2, RS(), 0.35, 0.05, 0.01, C.void1, 0.9, C.voidD, 0.7, 0, 0, 0, 0, 0, 0.2, 0, 0); }
      else { sparks(x, y, z, 0, 0, 2, C.white, 2.5); blood(x, y, z, 0, 0, 1.6, 3, 1); }
      return;
    }
    // Only blows that matter get a number: a number on every scratch buries a crowded fight in digits (bars show the rest).
    if (dmg >= 100) number(x, base + top + 0.2 + (e.id % 3) * 0.24, z, dmg, numC, dmg > 250);
    hitDir(S, e); const dx = dirX, dz = dirZ, hx = x - dx * r * 0.5, hz = z - dz * r * 0.5;
    if (k === 'fire') { flames(x, y - 0.2, z, r, 6, 0.2); embers(x, y, z, r, 4, 2.4); puff(x, y + 0.3, z, 1, 0.3, C.smoke, 0.35, 0.7, 0.2, 0.9); return; }
    if (k === 'zap') { sparks(x, y, z, 0, 0, 7, C.white, 3.2, C.zap); emit(CELL.soft, x, y, z, 0, 0, 0, 0.1, 0.45, 0.2, C.zap, 0.7, C.zap, 1, 0, 0, 0, 0, 0, 0, 0, 0); puff(x, y + 0.3, z, 1, 0.22, C.smokeL, 0.3, 0.6, 0.2, 0.8); return; }
    if (k === 'water') { splash(x, y - 0.2, z, 12, C.water, C.waterL, 3); puff(x, y, z, 2, 0.35, C.waterL, 0.3, 0.5, 0.4, 0.5, C.water); return; }
    const giant = e.card === 'hand' || e.card === 'heart', m = giant ? 'flesh' : (e.card === 'coffin' ? 'flesh' : MATK[e.card] || 'flesh');
    const n = clamp(5 + dmg / 11, 5, 24) * (giant ? 1.3 : 1), pow = 2.4 + Math.min(3, dmg / 90);
    emit(CELL.soft, hx, y, hz, 0, 0, 0, 0.07, 0.1 + Math.min(0.25, dmg / 600), 0.3, C.white, 0.55, C.white, 1, 0, 0, 0, 0, 0, 0, 0, 0);
    if (m === 'flesh') { blood(hx, y, hz, dx, dz, pow, n, 1 + Math.min(3, Math.floor(dmg / 70))); if (k === 'blood') puff(x, y, z, 2, 0.3, C.ash, 0.25, 0.6, 0.3, 0.9); }
    else if (m === 'glass') { shards(hx, y, hz, n * 0.6, C.black, 3, CELL.shard, 0.06, C.smokeL); sparks(hx, y, hz, dx, dz, n * 0.6, C.white, 3.5); }
    else if (m === 'iron') { sparks(hx, y, hz, dx, dz, n, C.spark, 4); blood(hx, y, hz, dx, dz, pow * 0.7, n * 0.3, 1); }
    else if (m === 'wood') { shards(hx, y, hz, n * 0.7, C.woodL, 3, CELL.splinter, 0.08, C.wood); puff(hx, y, hz, 1, 0.3, C.dust, 0.35, 0.5, 0.3, 0.4); }
    else if (m === 'bone') { shards(hx, y, hz, n * 0.6, C.bone, 3, CELL.chunk, 0.04); puff(hx, y, hz, 1, 0.28, C.bone, 0.25, 0.5, 0.3, 0.4, C.dust); }
    else if (m === 'stone') { debris(hx, y, hz, n * 0.6, C.stone, 0.05, 2.6); puff(hx, y, hz, 2, 0.32, C.dust, 0.4, 0.6, 0.3, 0.5); }
    else if (m === 'gas') { puff(hx, y, hz, 2, 0.3, C.gas, 0.4, 0.6, 0.3, 0.3, C.bile); blood(hx, y, hz, dx, dz, pow * 0.7, n * 0.4, 1); }
    else if (m === 'bug') splash(hx, y, hz, 3, C.gas, C.bile, 1.6);
    else { feathers(hx, y, hz, 3, 1.8); blood(hx, y, hz, dx, dz, pow * 0.7, n * 0.4, 1); }
    if (e.card === 'heart') shake(0.06);
  }
  function onDie(e, S) {
    const x = e.x - 7, z = 13 - e.y, base = gy + (e.z || 0) * FLY, r = e.r, top = TOPS[e.card] || r * 3.7, y = base + top * 0.55;
    if (e.card === 'heart') {
      if (ctx.slowmo) ctx.slowmo(1.6); shake(1);
      ring(x, z, 1, 9, 0.08, 0.9, gore ? C.bloodL : C.ash, 0.8, 0.1, 0, 0.06); ring(x, z, 0.5, 5, 0.2, 0.45, C.white, 0.25, 0.5, 0, 0.05);
      for (let i = 0; i < 12; i++) { const an = i / 12 * TAU; blood(x, base + 1.6, z, Math.cos(an), Math.sin(an), 6.5, 7, 2); }
      blood(x, base + 2, z, 0, 0, 3, 30, 6); pool(x, z, 2.7, 0.2); gibs(x, base + 1.4, z, 22, 6, 2.2);
      const n = cnt(90); for (let i = 0; i < n; i++) {   // and then it rains
        const px = x + RS() * 6.5, pz = z + RS() * 7.5, h = 7 + R() * 3, vy = -6 - R() * 3, d = 0.3 + R() * 2.2, tl = (vy + Math.sqrt(vy * vy + 2 * GRAV * h)) / GRAV;
        emit(gore ? CELL.drop : CELL.flake, px, gy + h, pz, 0.4, vy, 0.2, tl, 0.045, 0.04, gore ? C.bloodL : C.ash, 1, gore ? C.blood : C.ashD, 0, GRAV, 0, 0.14, 0, 0, 0.98, 0, d);
        if (gore && i % 2 === 0) decal(R() < 0.5 ? DECAL.drops : DECAL.drip, px + 0.4 * tl, pz + 0.2 * tl, R() * TAU, 0.16 + R() * 0.22, 0.16 + R() * 0.22, C.blood, 0.95, 1, d + tl);
      }
      puff(x, base + 1.5, z, 10, 1.2, gore ? C.blood : C.ash, 0.5, 1.6, 1.6, 1.4, C.bloodD); return;
    }
    if (e.card === 'hand') {   // severed: the stump pumps for a while
      shake(0.6); pool(x, z, 1.9, 0.1); gibs(x, base + 1, z, 7, 4, 1.8); blood(x, base + 1.2, z, 0, 0, 4.5, 26, 6);
      ring(x, z, 0.5, 3.4, 0.1, 0.6, gore ? C.bloodL : C.ash, 0.7, 0, 0, 0.05); dustRing(x, z, 1.4, 10);
      const n = cnt(70); for (let i = 0; i < n; i++) { const d = i / n * 2.4, pulse = 0.55 + 0.45 * Math.abs(Math.sin(d * 9)), vx = RS() * 1.5, vz = RS() * 1.5, vy = (4.5 + R() * 3.5) * pulse * (1 - d * 0.28), h = 1.1, tl = (vy + Math.sqrt(vy * vy + 2 * GRAV * h)) / GRAV;
        emit(gore ? CELL.drop : CELL.flake, x, base + h, z, vx, vy, vz, tl, 0.06, 0.045, gore ? C.bloodL : C.ash, 1, gore ? C.blood : C.ashD, 0, GRAV, 0, 0.16, 0, 0, 0.98, 0, d);
        if (gore && i % 3 === 0) decal(DECAL.drops, x + vx * tl, z + vz * tl, R() * TAU, 0.2 + R() * 0.2, 0.2 + R() * 0.2, C.blood, 0.95, 1, d + tl); }
      return;
    }
    if (e.struct) {
      debris(x, base + 0.5, z, 16, e.card === 'bonepit' ? C.bone : C.stone, 0.08, 3.6); dustRing(x, z, r * 1.6, 12); puff(x, base + 0.6, z, 5, 0.7, C.dust, 0.45, 1.3, 0.6, 1.2, C.smoke); scorch(x, z, r * 1.7, 0.5); shake(0.25);
      if (e.card === 'geyser') blood(x, base + 0.5, z, 0, 0, 3.5, 22, 5); else if (e.card === 'scorch') { burstFire(x, base + top * 0.8, z, 0.8, false); shards(x, base + top * 0.8, z, 8, C.fire1, 3, CELL.shard, 0.05, C.smoke); }
      return;
    }
    if (e.card === 'kevin') return;   // his 'boom' says it all
    if (e.card === 'crows') { feathers(x, y, z, 7, 2.2); blood(x, y, z, 0, 0, 2.4, 6, 2); return; }
    if (e.card === 'hornet') { splash(x, y, z, 4, C.gas, C.bile, 1.6); return; }
    const m = MATK[e.card] || 'flesh', big = r > 0.6 ? 1.6 : 1;
    if (m === 'bone') { shards(x, y, z, 12, C.bone, 3.4, CELL.chunk, 0.05); puff(x, y, z, 3, 0.4, C.bone, 0.3, 0.8, 0.4, 0.6, C.dust); if (gore) gibs(x, y, z, 3, 3, 0.9); }
    else { blood(x, y, z, 0, 0, 3.6 * big, 20 * big, 5); gibs(x, y, z, 3 + r * 7, 3.4 * big, clamp(r / 0.42, 0.7, 1.9)); }
    pool(x, z, r * 1.9 + 0.2, 0.15);
    if (e.card === 'hulk') { debris(x, base + 1.4, z, 20, C.wood, 0.09, 4, CELL.splinter, C.wood); debris(x, base + 1, z, 10, C.stone, 0.08, 3.5); dustRing(x, z, 1.6, 14); shake(0.4); }
    else if (e.card === 'gorewheel' || e.card === 'mortar') { sparks(x, y, z, 0, 0, 10, C.spark, 4); debris(x, y, z, 6, C.ashD, 0.06, 3); }
    else if (e.card === 'obsidian') shards(x, y, z, 14, C.black, 4, CELL.shard, 0.08, C.smokeL);
    else if (e.card === 'hivemaw') splash(x, y, z, 10, C.gas, C.bile, 2.6);
  }
  function onBoom(e, S) {
    const x = e.x - 7, z = 13 - e.y, r = e.r;
    switch (e.kind) {
      case 'wheel': sparks(x, gy + 0.6, z, 0, 0, 14, C.spark, 5); dustRing(x, z, r, 8); ring(x, z, 0.3, r * 1.6, 0.14, 0.3, C.white, 0.5, 0.3, 0, 0.05); shake(0.16); break;
      case 'crow': feathers(x, gy + 1.0, z, 9, 2.6); blood(x, gy + 0.9, z, 0, 0, 3, 10, 3); gibs(x, gy + 0.9, z, 1, 2.5, 0.6); break;
      case 'blood': shards(x, gy + 0.2, z, 6, C.waterL, 2.6, CELL.shard, 0.04); blood(x, gy + 0.25, z, 0, 0, 3.2, 26, 6); pool(x, z, r * 0.62, 0); ring(x, z, 0.2, r, 0.12, 0.4, gore ? C.bloodL : C.ash, 0.6, 0, 0, 0.05); break;
      case 'vulkar': burstFire(x, gy + 0.2, z, r * 0.8, false); splash(x, gy + 0.2, z, 12, C.fire2, C.fire1, 3.2); scorch(x, z, r * 1.2, 0.7); ring(x, z, 0.2, r * 1.3, 0.16, 0.3, C.fire2, 0.6, 1, 0, 0.05); shake(0.1); break;
      case 'mortar': burstFire(x, gy + 0.25, z, r, true); debris(x, gy + 0.1, z, 14, C.dirt, 0.07, 4.2); dustRing(x, z, r, 12); scorch(x, z, r * 1.35, 0.85); ring(x, z, 0.3, r * 1.9, 0.1, 0.35, C.white, 0.5, 0.3, 0, 0.06); shake(0.32); break;
      case 'voidpriest': ring(x, z, r * 1.6, 0.1, 0.14, 0.3, C.void1, 0.9, 0.7, 0, 0.05); emit(CELL.soft, x, gy + 0.6, z, 0, 0, 0, 0.16, 0.9, 0.2, C.void1, 0.6, C.voidD, 0.8, 0, 0, 0, 0, 0, 0, 0, 0);
        for (let i = cnt(12); i > 0; i--) { const an = R() * TAU; emit(CELL.streak, x, gy + 0.6, z, Math.cos(an) * 3.4, RS() * 2, Math.sin(an) * 3.4, 0.3, 0.03, 0.01, C.void1, 0.9, C.voidD, 0.7, 0, 2, 0.14, 0, 0, 0.3, 0, 0); } puff(x, gy + 0.5, z, 3, 0.4, C.voidD, 0.5, 0.6, 0.5, 0.4); break;
      case 'bonepit': shards(x, gy + 0.3, z, 8, C.bone, 3, CELL.chunk, 0.045); puff(x, gy + 0.3, z, 2, 0.35, C.bone, 0.3, 0.6, 0.4, 0.5, C.dust); ring(x, z, 0.1, r * 1.3, 0.16, 0.28, C.bone, 0.4, 0, 0, 0.05); break;
      case 'kevin': puff(x, gy + 1.5, z, 10, 0.75, C.bile, 0.5, 1.2, 1.5, 0.5, C.gas); blood(x, gy + 1.5, z, 0, 0, 4, 18, 5); gibs(x, gy + 1.5, z, 4, 3.6, 0.9); splash(x, gy + 1.5, z, 10, C.gas, C.bile, 3.4); ring(x, z, 0.3, r * 1.2, 0.12, 0.4, C.bile, 0.5, 0, 0, 0.05); shake(0.18); break;
      case 'topple': { const fx = e.fx || 0, fz = -(e.fy || 0);
        dustRing(x, z, r, 18, C.dust, 0.5); debris(x, gy + 0.2, z, 18, C.woodL, 0.1, 4, CELL.splinter, C.wood); debris(x, gy + 0.2, z, 8, C.dirt, 0.06, 3); decal(DECAL.cracks, x, z, R() * TAU, r * 1.1, r * 1.1, C.black, 0.8, 0, 0); ring(x, z, 0.4, r * 1.8, 0.1, 0.4, C.dust, 0.6, 0, 0, 0.06);
        for (let k = 0; k < 5; k++) puff(x - fx * k * 0.45, gy + 0.3, z - fz * k * 0.45, 1, 0.5, C.dust, 0.4, 1, 0.3, 0.6, C.smoke); shake(0.5); break; }
      case 'ice': shards(x, gy + 0.9, z, 24, C.ice, 5, CELL.shard, 0.09, C.iceD); puff(x, gy + 0.6, z, 6, 0.7, C.ice, 0.3, 0.9, 1.2, 0.4, C.iceD); ring(x, z, 0.3, r * 1.15, 0.1, 0.4, C.ice, 0.8, 0.4, 0, 0.05); decal(DECAL.frost, x, z, R() * TAU, r, r, C.ice, 0.5, 0, 0);
        for (let k = 0; k < 7; k++) { const an = k / 7 * TAU + R(); spike(0, x + Math.cos(an) * r * 0.6, z + Math.sin(an) * r * 0.6, 0.5 + R() * 0.35, 0.7, 0, Math.sin(an) * 0.6, -Math.cos(an) * 0.6); } shake(0.28); break;
      case 'slam': dustRing(x, z, r, 12); ring(x, z, 0.3, r * 1.6, 0.12, 0.35, C.dust, 0.6, 0, 0, 0.05); debris(x, gy + 0.1, z, 8, C.dirt, 0.06, 3); decal(DECAL.cracks, x, z, R() * TAU, r * 0.8, r * 0.8, C.black, 0.7, 0, 0); shake(0.25); break;
      case 'dig': debris(x, gy + 0.1, z, 26, C.dirt, 0.085, 3.4, CELL.chunk, C.dirt, 5); dustRing(x, z, r, 14, C.dirt, 0.5); puff(x, gy + 0.6, z, 5, 0.6, C.dirt, 0.5, 1.1, 0.6, 1.6, C.dust); ring(x, z, 0.3, r * 1.7, 0.1, 0.35, C.dust, 0.6, 0, 0, 0.05); decal(DECAL.cracks, x, z, R() * TAU, r * 0.9, r * 0.9, C.black, 0.7, 0, 0); shake(0.32); break;
      case 'drum': ring(x, z, 0.5, r, 0.06, 0.45, C.bone, 0.5, 0.1, 0, 0.05, 0, 1.2); ring(x, z, 0.3, r * 0.8, 0.05, 0.45, C.bone, 0.3, 0.1, 0, 0.05, 0.09, 1.2); dustRing(x, z, 0.7, 5, C.dust, 0.3); shake(0.05); break;
      case 'heart': ring(x, z, 1.2, r, 0.07, 0.4, gore ? C.bloodL : C.ash, 0.85, 0.15, 0, 0.05, 0, 1.2); ring(x, z, 1.0, r * 0.8, 0.2, 0.3, gore ? C.blood : C.ashD, 0.4, 0, 0, 0.045); if (gore) for (let k = 0; k < 6; k++) { const an = k / 6 * TAU + R(); blood(x + Math.cos(an) * 1.2, gy + 0.7, z + Math.sin(an) * 1.2, Math.cos(an), Math.sin(an), 2.6, 2, 1); } shake(0.12); break;
      case 'geyser': {
        const n = cnt(30); for (let i = 0; i < n; i++) { const vx = RS() * 0.8, vz = RS() * 0.8, vy = 4 + R() * 5.5, tl = (vy + Math.sqrt(vy * vy + 2 * GRAV * 0.5)) / GRAV, d = R() * 0.12;
          emit(gore ? CELL.drop : CELL.smoke, x + RS() * 0.2, gy + 0.5, z + RS() * 0.2, vx, vy, vz, tl, 0.07, 0.05, gore ? C.bloodL : C.ash, 1, gore ? C.blood : C.ashD, 0, GRAV, 0, 0.2, 0, 0, 0.97, 0, d);
          if (gore && i % 5 === 0) decal(DECAL.drops, x + vx * tl, z + vz * tl, R() * TAU, 0.2, 0.2, C.blood, 0.95, 1, d + tl); }
        puff(x, gy + 1.2, z, 4, 0.5, gore ? C.blood : C.ash, 0.4, 0.8, 0.4, 2.2, C.bloodD); ring(x, z, 0.4, r, 0.1, 0.4, gore ? C.bloodL : C.ash, 0.5, 0, 0, 0.05); break; }
      case 'lava': case 'star': { const big = e.kind === 'star', s = big ? 1.5 : 1;
        if (!big) { seg(x + RS() * 1.5, gy + 9, z - 2.5, x, gy + 0.2, z, 0.03, 0.2, 0.22, C.fireA, 0.95, 1, 4, 0); for (let i = 0; i < 5; i++) { const k = 0.12 + i * 0.13; emit(CELL.smoke, x, gy + 0.3 + k * 6, z - k * 1.7, RS() * 0.2, 0.3, RS() * 0.2, 0.7 + R() * 0.4, 0.22, 0.5, C.smoke, 0.4 * (1 - k), C.smokeL, 0, 0, 1, 0, R() * 6, RS(), 0.1, 0, 0); } }
        burstFire(x, gy + 0.3, z, r * (big ? 1.1 : 0.95), true); flames(x, gy, z, r * 0.7, 10 * s, 0.34); splash(x, gy + 0.2, z, 18 * s, C.fire2, C.fire1, 5.5); debris(x, gy + 0.2, z, 10 * s, C.ashD, 0.08 * s, 4.5); scorch(x, z, r * 1.25, 0.85); dustRing(x, z, r, 10 * s, C.smokeL, 0.45);
        ring(x, z, 0.3, r * (big ? 2.4 : 1.6), 0.12, 0.4, C.fire2, 0.75, 0.9, 0, 0.05); if (big) { decal(DECAL.cracks, x, z, R() * TAU, r * 1.2, r * 1.2, C.black, 0.85, 0, 0); ring(x, z, 0.5, r * 3, 0.06, 0.6, C.white, 0.4, 0.3, 0, 0.06); } shake(big ? 0.7 : 0.3); break; }
      default: dustRing(x, z, r, 8); ring(x, z, 0.2, r * 1.4, 0.12, 0.3, C.dust, 0.5, 0, 0, 0.05);
    }
  }
  function onSpell(e, S) {
    const x = e.x - 7, z = 13 - e.y, own = find(S, e.on), tc = teamCol(e.side);
    switch (e.card) {
      case 'fist': castFist(S, e); break;
      case 'icetomb':
        if (own) { ring(x, z, 1.6, own.r + 0.2, 0.14, 0.3, C.ice, 0.9, 0.4, 0, 0.05); shards(x, gy + 1, z, 8, C.ice, 2.5, CELL.shard, 0.05, C.iceD); puff(x, gy + 0.6, z, 4, 0.5, C.ice, 0.3, 0.8, 0.6, 0.3, C.iceD); }
        else {
          const rad = 2.4, hold = 2.6; decal(DECAL.frost, x, z, R() * TAU, rad * 1.1, rad * 1.1, C.ice, 0.55, 0, 0); ring(x, z, 0.3, rad * 1.1, 0.08, 0.45, C.ice, 0.9, 0.4, 0, 0.05); ring(x, z, 0.2, rad, 0.5, 0.3, C.white, 0.3, 0.4, 0, 0.045);
          for (let k = 0; k < 15; k++) { const an = k / 15 * TAU + RS() * 0.2, d = rad * (0.45 + R() * 0.5), sx = x + Math.cos(an) * d, sz = z + Math.sin(an) * d, h = 0.55 + R() * 0.55, dl = d * 0.03;
            spike(0, sx, sz, h, hold, dl, Math.sin(an) * 0.4, -Math.cos(an) * 0.4);
            for (let j = cnt(3); j > 0; j--) { const a2 = R() * TAU; emit(CELL.shard, sx, gy + h * 0.7, sz, Math.cos(a2) * 2, 1.5 + R() * 2, Math.sin(a2) * 2, 0.8, 0.06, 0.03, C.ice, 0.95, C.iceD, 0.15, GRAV, 0.8, 0, R() * 6, RS() * 12, 0.7, 1, hold + dl); } }
          puff(x, gy + 0.4, z, 8, 0.8, C.ice, 0.28, 1.3, 1.6, 0.3, C.iceD); shake(0.25);
          for (let i = 0; i < S.units.length; i++) { const u = S.units[i], dx = u.x - e.x, dy = u.y - e.y; if (u.side !== e.side && dx * dx + dy * dy < (rad + u.r) * (rad + u.r)) frost.set(u.id, S.t + 54); }
        } break;
      case 'hellfire':
        if (own) { flames(x, gy + 0.1, z, own.r, 14, 0.26); ring(x, z, 0.2, 1.5, 0.14, 0.35, C.fire2, 0.8, 1, 0, 0.05); embers(x, gy + 0.6, z, 0.4, 8, 3); }
        else { ring(x, z, 0.3, 2.5, 0.1, 0.4, C.fire2, 0.85, 1, 0, 0.05); burstFire(x, gy + 0.3, z, 1.5, true); shake(0.2); } break;
      case 'frenzy':
        if (own) { ring(x, z, 0.2, 1.4, 0.14, 0.35, gore ? C.bloodL : C.ash, 0.8, 0.1, 0, 0.05); puff(x, gy + 1, z, 5, 0.4, gore ? C.bloodL : C.ash, 0.45, 0.7, 0.5, 1.4, C.bloodD); blood(x, gy + 1.2, z, 0, 0, 2, 8, 2); }
        break;   // on the ground the gunk zone makes its own splash
      case 'possess': {
        let t = own; if (!t) for (let i = 0; i < S.units.length; i++) { const u = S.units[i]; if (u.poss >= 150 && u.side === e.side && (!t || Math.abs(u.x - e.x) + Math.abs(u.y - e.y) < Math.abs(t.x - e.x) + Math.abs(t.y - e.y))) t = u; }
        if (!t) { puff(x, gy + 0.8, z, 5, 0.5, C.soul, 0.3, 0.8, 0.8, 0.8, C.void1); ring(x, z, 2, 0.2, 0.08, 0.4, C.soul, 0.5, 0.5, 0, 0.05); break; }
        const tx = t.x - 7, tz = 13 - t.y, th = baseOf(t) + topOf(t);
        ring(tx, tz, 2.2, t.r, 0.08, 0.4, C.soul, 0.9, 0.5, 0, 0.05); ring(tx, tz, 0.2, 1.4, 0.2, 0.5, C.void1, 0.5, 0.6, 0, 0.045, 0.3);
        seg(tx, th + 7, tz - 0.6, tx, th, tz, 0.3, 0.05, 0.35, C.soul, 0.7, 0.8, 4, 0);
        emit(CELL.skull, tx, th + 0.2, tz, 0, 1.1, 0, 0.9, 0.2, 0.42, C.soul, 0.85, C.void1, 0.4, 0, 1, 0, 0, 0, 0.3, 0, 0.1);
        for (let k = cnt(10); k > 0; k--) emit(CELL.soft, tx + RS() * 0.5, baseOf(t) + R() * topOf(t), tz + RS() * 0.5, RS() * 0.4, 1 + R(), RS() * 0.4, 0.7, 0.05, 0.01, C.soul, 0.9, C.void1, 0.8, 0, 0.5, 0, 0, 0, 0.3, 0, R() * 0.3);
        break; }
      case 'wings':
        if (own) { feathers(x, gy + 1.2, z, 14, 2.6); ring(x, z, 0.2, 1.5, 0.12, 0.35, C.raven, 0.8, 0, 0, 0.05); puff(x, gy + 1, z, 3, 0.4, C.raven, 0.4, 0.6, 0.5, 0.8); }
        else {   // a storm of ravens tears through, the way the enemy is about to be thrown
          const f = e.side === 0 ? -1 : 1, rot = (teamOf(e.side, -1) === 'foe' ? -1 : 1) * Math.PI / 2, n = cnt(24);
          for (let i = 0; i < n; i++) { const px = x + RS() * 2.3, h = gy + 0.5 + R() * 1.7, sp = 8 + R() * 4, z0 = z - f * (3.4 + R() * 2.4), d0 = R() * 0.3, wob = RS() * 1.2, s = 0.4 + R() * 0.2;
            for (let k = 0; k < 7; k++) { const tt = k * 0.085; emit(k & 1 ? CELL.raven : CELL.raven2, px + wob * tt, h + Math.sin(i + k) * 0.05, z0 + f * sp * tt, wob, 0, f * sp, 0.085, s, s, C.ravenL, 1, C.ravenL, 0, 0, 0, 0, rot + RS() * 0.1, 0, 0.99, 0, d0 + tt); } }
          feathers(x, gy + 1.4, z, 26, 3.6); dustRing(x, z, 1.8, 16, C.dust, 0.4); for (let k = 0; k < 8; k++) puff(x + RS() * 2, gy + 0.5 + R(), z - f * (R() * 2), 1, 0.7, C.dust, 0.3, 0.6, 0.3, 0.2); shake(0.2);
        } break;
    }
    if (own && e.card !== 'fist') for (let k = 0; k < 6; k++) { const an = k / 6 * TAU; emit(CELL.streak, x + Math.cos(an) * 0.45, gy + 0.15, z + Math.sin(an) * 0.45, 0, 2.6, 0, 0.4, 0.03, 0.01, C.white, 0.6, tc, 0.4, 0, 1, 0.2, 0, 0, 0.3, 0, 0); }
  }
  function onWrath(e, S) {
    const x = e.x - 7, z = 13 - e.y;
    switch (e.giant) {
      case 'vulkar': shake(0.5); decal(DECAL.cracks, x, z, R() * TAU, 3.1, 3.1, C.black, 0.85, 0, 0); ring(x, z, 0.4, 3.4, 0.08, 0.6, C.fire2, 0.9, 1, 0, 0.05); puff(x, gy + 0.5, z, 6, 0.9, C.smoke, 0.45, 1.6, 1.6, 2, C.smokeL); flames(x, gy, z, 2.2, 30, 0.34, 0.4); break;
      case 'thalgrim': { const zz = e.side ? -13 : 13; for (let k = 0; k < 14; k++) puff(RS() * 7, gy + 0.6, zz, 1, 0.9, C.waterL, 0.3, 1.2, 0.8, 1, C.water); break; }
      case 'rotwald': {
        shake(0.5); decal(DECAL.cracks, x, z, R() * TAU, 3.3, 3.3, C.black, 0.8, 0, 0); ring(x, z, 0.4, 3.5, 0.08, 0.6, C.heal, 0.8, 0.2, 0, 0.05); dustRing(x, z, 2.4, 18, C.dirt, 0.5);
        for (let k = 0; k < 20; k++) { const an = k / 20 * TAU + RS() * 0.2, d = 3.4 * (0.25 + 0.72 * Math.sqrt(R())), sx = x + Math.cos(an) * d, sz = z + Math.sin(an) * d, dl = d * 0.045; spike(1, sx, sz, 0.75 + R() * 0.6, 3.0 + R() * 0.4, dl, -Math.sin(an) * 0.35, Math.cos(an) * 0.35); debris(sx, gy + 0.1, sz, 2, C.dirt, 0.06, 2, CELL.chunk, C.dirt, 3); }
        for (let i = 0; i < S.units.length; i++) { const u = S.units[i], dx = u.x - e.x, dy = u.y - e.y; if (dx * dx + dy * dy > 11.6) continue; const ux = u.x - 7, uz = 13 - u.y;
          if (u.side === e.side && !u.struct) { for (let k = cnt(8); k > 0; k--) emit(CELL.soft, ux + RS() * u.r, baseOf(u) + R() * 0.4, uz + RS() * u.r, 0, 1 + R(), 0, 0.8, 0.045, 0.01, C.heal, 0.9, C.heal, 0.7, 0, 0.4, 0, 0, 0, 0.3, 0, R() * 0.4); }
          else if (u.side !== e.side) { spike(1, ux + 0.15, uz, 0.9 + u.r, 3, 0.05, 0.1, 0.1); } }
        break; }
      case 'ironmaw': {
        shake(0.6); const hz = e.side ? -11 : 11;
        ring(0, hz, 1, 28, 0.03, 0.8, C.brass, 0.8, 0.3, 0, 0.06, 0, 1); ring(0, hz, 1, 28, 0.012, 0.9, C.white, 0.5, 0.5, 0, 0.06, 0.08, 1);
        for (let i = 0; i < S.units.length; i++) { const u = S.units[i]; if (u.side === e.side) continue; const ux = u.x - 7, uz = 13 - u.y; locked.set(u.id, S.t + 72);
          ring(ux, uz, u.r + 1.4, u.r + 0.3, 0.1, 0.25, C.brass, 0.9, 0.3, 0, 0.05); sparks(ux, midOf(u), uz, 0, 0, 6, C.spark, 3.5); }
        break; }
      case 'noxgar': shake(0.35); ring(0, 0, 1, 22, 0.05, 1.1, C.soul, 0.6, 0.6, 0, 0.06, 0, 1); break;
      case 'skarn': shake(0.45); lightning(x + 0.6, gy + 11, z - 1, x, gy + 0.05, z, C.zap, 0.36, 0.35, 0); ring(x, z, 0.3, 3.2, 0.08, 0.5, C.zap, 0.9, 1, 0, 0.05); scorch(x, z, 1.1, 0.7); sparks(x, gy + 0.2, z, 0, 0, 14, C.white, 5, C.zap); break;
    }
  }
  function nearMid(S, sx, sy) { const U = S.units; for (let i = 0; i < U.length; i++) { const u = U[i], dx = u.x - sx, dy = u.y - sy; if (dx * dx + dy * dy < 0.05) return midOf(u); } return gy + 0.8; }

  function onEvent(e, S) {
    const x = e.x - 7, z = 13 - e.y;
    switch (e.k) {
      case 'hit': onHit(e, S); break;
      case 'die': onDie(e, S); break;
      case 'boom': onBoom(e, S); break;
      case 'spell': onSpell(e, S); break;
      case 'wrath': onWrath(e, S); break;
      case 'spawn': {
        if (e.card === 'hornet' || e.card === 'kevin' || e.card === 'crows' || e.card === 'maniac') break;
        const u = find(S, e.id), r = u ? u.r : 0.4;
        if (u && u.struct) { dustRing(x, z, r * 1.3, 10); debris(x, gy + 0.1, z, 8, C.dirt, 0.06, 2.6); ring(x, z, 0.2, r * 2.2, 0.1, 0.4, teamCol(e.side), 0.7, 0.2, 0, 0.05); shake(0.1); break; }
        pool(x, z, r * 1.5 + 0.12, 0.1); ring(x, z, 0.1, r * 2 + 0.2, 0.1, 0.5, teamCol(e.side), 0.6, 0.2, 0, 0.05, 0.1);
        blood(x, gy + 0.1, z, 0, 0, 1.6, 5, 1); if (e.card === 'risen' || e.card === 'hangman') debris(x, gy + 0.1, z, 6, C.dirt, 0.05, 2.2);
        break; }
      case 'block': { const y = gy + 1; sparks(x, y, z, 0, e.side === 0 ? 1 : -1, 7, C.spark, 3.6); shards(x, y, z, e.left === 0 ? 16 : 4, C.woodL, e.left === 0 ? 4 : 2.6, CELL.splinter, 0.085, C.wood); emit(CELL.soft, x, y, z, 0, 0, 0, 0.08, 0.2, 0.45, C.white, 0.6, C.white, 1, 0, 0, 0, 0, 0, 0, 0, 0);
        if (e.left === 0) { debris(x, y, z, 6, C.wood, 0.08, 3); puff(x, y, z, 2, 0.4, C.dust, 0.4, 0.6, 0.4, 0.5); } break; }
      case 'chop': shards(x, gy + 0.7, z, 7, C.woodL, 2.8, CELL.splinter, 0.08, C.wood); puff(x, gy + 0.6, z, 1, 0.3, C.dust, 0.35, 0.5, 0.3, 0.4); break;
      case 'zap': {
        const P = e.pts, src = find(S, e.id); let ax = P[0][0] - 7, az = 13 - P[0][1], ay = src ? (src.card === 'hand' ? gy + 1.6 : midOf(src)) : gy + 1.2;
        for (let i = 1; i < P.length; i++) { const bx = P[i][0] - 7, bz = 13 - P[i][1], by = nearMid(S, P[i][0], P[i][1]); lightning(ax, ay, az, bx, by, bz, C.zap, i === 1 ? 0.28 : 0.2, 0.2, (i - 1) * 0.03); lightning(ax, ay, az, bx, by, bz, C.zap, 0.08, 0.12, 0.1 + (i - 1) * 0.03); ax = bx; ay = by; az = bz; }
        emit(CELL.soft, P[0][0] - 7, src ? (src.card === 'hand' ? gy + 1.6 : midOf(src)) : gy + 1.2, 13 - P[0][1], 0, 0, 0, 0.12, 0.6, 0.3, C.zap, 0.6, C.zap, 1, 0, 0, 0, 0, 0, 0, 0, 0);
        break; }
      case 'bolt': lightning(x + RS() * 0.8, gy + 3.0, z + RS() * 0.5, x, gy + 0.05, z, C.zap, 0.24, 0.22, 0); lightning(x + RS() * 0.8, gy + 3.0, z + RS() * 0.5, x, gy + 0.05, z, C.zap, 0.1, 0.14, 0.1);
        ring(x, z, 1.6, 1.8, 0.5, 0.22, C.zap, 0.5, 1, 1, 0.04); ring(x, z, 0.2, 1.5, 0.1, 0.3, C.zap, 0.8, 1, 0, 0.05); scorch(x, z, 0.6, 0.6); sparks(x, gy + 0.2, z, 0, 0, 9, C.white, 4.2, C.zap); shake(0.2); break;
      case 'shoot': {
        const u = find(S, e.id), y = u ? midOf(u) : gy + 1, k = e.giant || e.card;
        if (k === 'mortar') { burstFire(x, gy + 1.5, z, 0.45, false); puff(x, gy + 1.5, z, 4, 0.5, C.smokeL, 0.45, 1.1, 0.5, 1.2, C.smoke); shake(0.08); }
        else if (k === 'vulkar') { embers(x, gy + 1.5, z, 0.4, 8, 3); emit(CELL.soft, x, gy + 1.5, z, 0, 0, 0, 0.14, 0.5, 0.9, C.fire2, 0.6, C.fire3, 1, 0, 0, 0, 0, 0, 0, 0, 0); }
        else if (k === 'thalgrim') splash(x, gy + 1.5, z, 5, C.water, C.waterL, 2);
        else if (k === 'ironmaw') { sparks(x, gy + 1.5, z, 0, 0, 3, C.spark, 3); emit(CELL.soft, x, gy + 1.5, z, 0, 0, 0, 0.06, 0.3, 0.4, C.spark, 0.6, C.fire2, 1, 0, 0, 0, 0, 0, 0, 0, 0); }
        else if (k === 'noxgar') emit(CELL.soft, x, gy + 1.5, z, 0, 0, 0, 0.2, 0.5, 0.2, C.soul, 0.4, C.void1, 1, 0, 0, 0, 0, 0, 0, 0, 0);
        else if (k === 'voidpriest') emit(CELL.soft, x, y + 0.3, z, 0, 0, 0, 0.15, 0.4, 0.15, C.void1, 0.5, C.voidD, 1, 0, 0, 0, 0, 0, 0, 0, 0);
        else if (k === 'corpselight') puff(x, y + 0.2, z, 2, 0.22, C.waterL, 0.3, 0.4, 0.3, 0.5, C.heal);
        else if (k === 'bonepit') puff(x, gy + 0.8, z, 2, 0.3, C.bone, 0.3, 0.5, 0.3, 0.8, C.dust);
        else if (k === 'bloat') puff(x, y, z, 2, 0.25, C.bile, 0.35, 0.5, 0.3, 0.4, C.gas);
        else if (k === 'chain') sparks(x, y, z, 0, 0, 3, C.spark, 2.4);
        break; }
      case 'reflect': emit(CELL.soft, x, gy + 1, z, 0, 0, 0, 0.12, 0.25, 0.7, C.white, 0.9, C.ice, 1, 0, 0, 0, 0, 0, 0, 0, 0); emit(CELL.ring, x, gy + 1, z, 0, 0, 0, 0.2, 0.2, 0.7, C.white, 0.9, C.white, 1, 0, 0, 0, 0, 0, 0.2, 0, 0);
        ring(x, z, 0.2, 1.2, 0.1, 0.25, C.white, 0.6, 0.6, 0, 0.05); sparks(x, gy + 1, z, 0, 0, 8, C.white, 4, C.smokeL); shards(x, gy + 1, z, 3, C.black, 2.4, CELL.shard, 0.045, C.smokeL); break;
      case 'shard': { const tx = e.tx - 7, tz = 13 - e.ty; seg(x, gy + 0.95, z, tx, gy + 0.85, tz, 0.012, 0.05, 0.16, C.bone, 0.95, 0.1, 4, 0); shards(x, gy + 0.95, z, 2, C.bone, 2, CELL.splinter, 0.05); break; }
      case 'heal': { const u = find(S, e.id), b = u ? baseOf(u) : gy, t = u ? topOf(u) : 1.5, r = u ? u.r : 0.4;
        for (let k = cnt(7); k > 0; k--) emit(CELL.drop, x + RS() * r, b + R() * t * 0.4, z + RS() * r, 0, 1.2 + R(), 0, 0.6, 0.035, 0.012, gore ? C.bloodL : C.bone, 0.95, C.bone, 0.25, 0, 0.6, 0.12, 0, 0, 0.4, 0, R() * 0.2);
        ring(x, z, r + 0.5, r, 0.12, 0.35, C.bone, 0.5, 0.2, 0, 0.05); break; }
      case 'skin': { const y = gy + 0.9; blood(x, y, z, 0, 0, 3, 16, 4); puff(x, y, z, 3, 0.45, gore ? C.blood : C.ash, 0.45, 0.6, 0.5, 0.6, C.bloodD);
        for (let k = cnt(10); k > 0; k--) { const an = R() * TAU; emit(CELL.flake, x, y, z, Math.cos(an) * 2.2, 1 + R() * 2.4, Math.sin(an) * 2.2, 0.9, 0.07 + R() * 0.05, 0.05, gore ? C.skin : C.ash, 1, gore ? C.blood : C.ashD, 0, 5, 1.4, 0, R() * 6, RS() * 8, 0.7, 1, 0); }
        ring(x, z, 0.2, 1.2, 0.12, 0.35, gore ? C.bloodL : C.ash, 0.6, 0, 0, 0.05); break; }
      case 'rise': ring(x, z, 1.6, 0.3, 0.1, 0.4, C.soul, 0.8, 0.5, 0, 0.05); seg(x, gy, z, x, gy + 4.5, z, 0.3, 0.02, 0.5, C.soul, 0.6, 0.8, 0, 0); emit(CELL.skull, x, gy + 1.2, z, 0, 1.6, 0, 0.8, 0.16, 0.34, C.soul, 0.9, C.void1, 0.4, 0, 1, 0, 0, 0, 0.3, 0, 0);
        for (let k = cnt(10); k > 0; k--) emit(CELL.soft, x + RS() * 0.5, gy + R() * 0.5, z + RS() * 0.5, 0, 1.5 + R() * 2, 0, 0.7, 0.05, 0.01, C.soul, 0.9, C.void1, 0.8, 0, 0.5, 0, 0, 0, 0.3, 0, 0); break;
      case 'rage': ring(x, z, 0.2, 1.7, 0.12, 0.4, gore ? C.bloodL : C.fire2, 0.9, 0.2, 0, 0.05); puff(x, gy + 1.3, z, 5, 0.45, gore ? C.bloodL : C.ash, 0.5, 0.8, 0.5, 1.8, C.bloodD); sparks(x, gy + 1.2, z, 0, 0, 6, C.fire1, 3); shake(0.1); break;
      case 'lunge': flames(x, gy + 0.2, z, 0.4, 10, 0.24); embers(x, gy + 0.4, z, 0.3, 6, 2.4); puff(x, gy + 0.3, z, 2, 0.35, C.smoke, 0.35, 0.6, 0.3, 0.6); break;
      case 'dig': debris(x, gy + 0.1, z, 16, C.dirt, 0.07, 2.6, CELL.chunk, C.dirt, 3.4); dustRing(x, z, 0.8, 8, C.dirt, 0.45); puff(x, gy + 0.3, z, 3, 0.45, C.dirt, 0.45, 0.8, 0.4, 1, C.dust); break;
      case 'tunnel': { const ex = e.ex - 7, ez = 13 - e.ey; puff(x, gy + 0.3, z, 3, 0.4, C.dirt, 0.45, 0.7, 0.4, 0.8, C.dust); debris(ex, gy + 0.1, ez, 10, C.dirt, 0.06, 2.4, CELL.chunk, C.dirt, 3.6); puff(ex, gy + 0.4, ez, 4, 0.45, C.dirt, 0.45, 0.8, 0.4, 1.2, C.dust); break; }
      case 'flip': {   // a hex changes hands: its outline flares in the new owner's colour (capped: a wave flips whole rows)
        if (flipT !== S.t) { flipT = S.t; flipN = 0; } if (++flipN > 9) break;
        const h = HEXES[e.i]; if (h) ring(h.x - 7, 13 - h.y, 0.55, 1.0104, 0.06, 0.7, e.o ? teamCol(e.o - 1) : C.grey, 0.7, 0.25, 6, 0.04);
        break; }
      case 'grab': ring(x, z, 0.2, 1.8, 0.12, 0.5, teamCol(e.side), 0.9, 0.3, 0, 0.05); blood(x, gy + 0.5, z, 0, 0, 3.6, 22, 5); pool(x, z, 0.8, 0);
        for (let k = cnt(12); k > 0; k--) emit(CELL.drop, x + RS() * 0.4, gy + 0.4, z + RS() * 0.4, RS() * 0.5, 4 + R() * 3, RS() * 0.5, 0.6, 0.05, 0.02, gore ? C.bloodL : C.ash, 1, teamCol(e.side), 0.2, 0, 1.2, 0.2, 0, 0, 0.5, 0, R() * 0.15); break;
      case 'arena':
        if (e.kind === 'ossuary') { blood(x, gy + 0.4, z, 0, 0, 3, 18, 5); pool(x, z, 0.9, 0); ring(x, z, 0.2, 1.6, 0.1, 0.4, gore ? C.bloodL : C.ash, 0.7, 0, 0, 0.05); shake(0.15); }
        else if (e.kind === 'marsh') { for (let k = 0; k < 16; k++) puff(RS() * 7, gy + 0.3, RS() * 2.4, 1, 0.9, gore ? C.blood : C.ashD, 0.25, 2, 0.6, 0.3, C.bloodD); }
        else if (e.kind === 'moor') { for (let k = 0; k < 12; k++) puff(RS() * 7, gy + 0.2, RS() * 12, 1, 0.6, C.dust, 0.25, 1.2, 0.8, 0.4); shake(0.12); }
        break;
      case 'phase': shake(e.n === 2 ? 0.6 : 0.25);
        if (e.n === 2) for (let k = 0; k < 14; k++) { const px = RS() * 6.5, pz = RS() * 12; decal(DECAL.cracks, px, pz, R() * TAU, 0.9 + R() * 0.8, 0.9 + R() * 0.8, C.black, 0.6, 0, R() * 0.5); puff(px, gy + 0.2, pz, 1, 0.6, C.dust, 0.35, 1.2, 0.5, 0.9); }
        break;
    }
  }

  // ---- frame ----
  function sync(S, alpha, dt) {
    dt = dt > 0.1 ? 0.1 : dt < 0 ? 0 : dt; T += dt; frame++; uT.value = T;
    ringsL.n = segsL.n = partsL.n = 0; for (let i = 0; i < IM.length; i++) IM[i].count = 0;
    if (S) { syncProj(S, alpha, dt); syncZones(S, alpha, dt); syncUnits(S, alpha, dt); syncGlobal(S, alpha, dt); }
    stepGibs(dt); stepSpikes(); stepFists(S, alpha);
    for (let i = 0; i < IM.length; i++) { const m = IM[i]; m.visible = m.count > 0; if (m.count) m.instanceMatrix.needsUpdate = true; }
    for (let i = 0; i < BATCHES.length; i++) flush(BATCHES[i]);
  }
  function clear() {
    for (const b of BATCHES) { b.data.fill(0); b.n = 0; b.used = 0; b.lo = 0; b.hi = b.cap - 1; if (b.live) { b.lo = b.cap; b.hi = -1; } }
    gb.on.fill(0); sk.on.fill(0); for (const f of fists) { f.on = false; f.g.visible = false; }
    for (const l of [gunks, waves, mounds]) for (const m of l) { m.visible = false; m.userData.zone = 0; }
    for (const w of wings) { w.visible = false; w.userData.id = 0; }
    while (precs.length) recPool.push(precs.pop()); while (zrecs.length) recPool.push(zrecs.pop()); while (dots.length) dotPool.push(dots.pop());
    frost.clear(); locked.clear(); for (const m of IM) { m.count = 0; m.visible = false; }
    for (const b of BATCHES) flush(b);
  }
  function dispose() { for (const b of BATCHES) b.g.dispose(); for (const m of OWNED) m.dispose(); for (const m of IM) m.dispose(); root.removeFromParent(); }
  return {
    root, onEvent, sync, clear, dispose,
    setGore(v) { gore = !!v; }, setQuality(q) { quality = clamp(q, 0.35, 1); },
    stats() { return { particles: parts.used, decals: decals.used, time: T }; },
  };
}
