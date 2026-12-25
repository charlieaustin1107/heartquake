// HEARTQUAKE ground: the 128 hex slabs, the island they sit on, the four arenas around it and the arena events.
// =====================================================================================================================
//   const ground = buildGround(cfg, viewSide);        // cfg = the sim's cfg: { arena, players: [{ side, giant }, ...] }
//   fieldGroup.add(ground.root);                       // root is in FIELD space: X = x - 7, Z = 13 - y, Y up. The stage
//                                                      // turns its field group 180 degrees for a side-1 viewer; the scenery
//                                                      // inside root is counter-turned so tall props always stand far away.
//   ground.update({ t, dt, S });                       // every frame. Reads S.own (flips slabs by itself), S.horn, S.tide,
//                                                      // S.drop and S.t. Allocates nothing.
//   ground.setOwner(i, owner, animate);                // optional (update() already follows S.own): 0 neutral, 1, 2
//   ground.showDeploy(side | null);                    // light the ground that side may deploy on, dim the rest
//   ground.mood / ground.arena.mood                    // { bg, fog: { color, amount, near, far }, key: { color, intensity, pos },
//                                                      //   fill: { sky, ground, intensity }, rim: { color, intensity, pos }, sky, floor, ambient,
//                                                      //   exposure }  light positions are in viewer space (+Z = near end)
//   ground.rockMesh                                    // the central rock (casts a shadow, radius under ROCK.r)
//   ground.dispose()
// Also exported: ARENA_MOODS[arenaId], GROUND_GIANTS (material order), slabTop(i) via ground.slabY[i] (0 .. -0.045).
//
// Draw calls: slabs 1, front line 1, rock 1, terrain 1, props 1, fog 1, abyss 1, plus 2 to 6 for the arena's own life.
import * as THREE from '../../vendor/three.min.js';
import { HEXES, HEX_R } from '../sim/sim.js';
import { W, H, GIANT_IDS, ARENAS } from '../sim/data.js';
import { MAT, PAINT, TEAM, at, box, cyl, rope, chain, blob, ball, spike, loft, bake, rng } from './kit.js';

const PI = Math.PI, TAU = PI * 2;
const sat = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, k) => a + (b - a) * k;
const sm = (a, b, v) => { const k = sat((v - a) / (b - a)); return k * k * (3 - 2 * k); };

export const GROUND_GIANTS = GIANT_IDS;       // vulkar, thalgrim, rotwald, ironmaw, noxgar, skarn -> materials 1..6 (0 = neutral)

// ---------------------------------------------------------------------------------------------------------------------
// Light moods. Clarity first: a warm key, a cool rim, a dim fill; each arena shifts the balance and the fog.
// ---------------------------------------------------------------------------------------------------------------------
const mood = (bg, fogC, amount, keyC, keyI, keyPos, sky, floor, ambient, rimC, rimI, rimPos) => ({ bg, fog: { color: fogC, amount, near: 44, far: 150 },
  key: { color: keyC, intensity: keyI, pos: keyPos }, fill: { sky, ground: floor, intensity: ambient }, rim: { color: rimC, intensity: rimI, pos: rimPos }, sky, floor, ambient, exposure: 1.1 });
export const ARENA_MOODS = {
  moor: mood(0x0f1518, 0x1b2428, 0.2, 0xffe9cf, 2.7, [7, 15, 8], 0x73858e, 0x1c1b17, 0.55, 0x86b4cc, 1.0, [-8, 7, -11]),        // cold rain light
  marsh: mood(0x130b0a, 0x251514, 0.2, 0xffdcaa, 2.6, [-7, 15, 8], 0x7d6457, 0x200d0b, 0.5, 0x86c9b0, 0.9, [8, 7, -11]),         // sick warm haze, green rim
  ossuary: mood(0x0a0909, 0x16120f, 0.16, 0xffcf96, 2.7, [6, 15, 7], 0x555564, 0x1c1611, 0.45, 0xa3b6dc, 0.95, [-8, 7, -11]),    // candle warm in the dark
  ashfall: mood(0x131010, 0x261c19, 0.2, 0xffd8b4, 2.5, [8, 14, 6], 0x6e5f5b, 0x2d150c, 0.55, 0x93a8c8, 0.85, [-7, 6, -12]),     // grey ash, fire from below
};
// What each arena is made of. Colours are sRGB hex; fogs: [y, alpha] layers of mist below the field.
const LOOK = {
  moor: { rock: 0x3f3b35, top: 0x3a3a2a, kerb: 0x2e2c27, rimBase: 1.35, rimAmp: 1.0, fogs: [[-3.2, 0.34], [-5.8, 0.46], [-8.8, 0.6], [-12, 0.8]], boulder: 0x4a4741, cap: 0x3c3e2a, mist: 1.9 },
  marsh: { rock: 0x33261f, top: 0x2a2219, kerb: 0x2c2520, rimBase: 1.0, rimAmp: 0.8, fogs: [[-1.0, 0.16], [-1.75, 0.3]], boulder: 0x443c36, cap: 0x333a26, mist: 2.3 },
  ossuary: { rock: 0x35302c, top: 0x3d3934, kerb: 0x322e2a, rimBase: 1.15, rimAmp: 0.08, fogs: [[-3.5, 0.3], [-6.5, 0.45], [-9.5, 0.6], [-12.5, 0.8]], boulder: 0x4c463f, cap: 0x6e685c, mist: 1.5 },
  ashfall: { rock: 0x282524, top: 0x48433f, kerb: 0x2d2a28, rimBase: 1.4, rimAmp: 1.1, fogs: [[-3.2, 0.34], [-5.8, 0.46], [-8.8, 0.58], [-12, 0.72]], boulder: 0x35312f, cap: 0x55504c, mist: 1.7 },
};

// ---------------------------------------------------------------------------------------------------------------------
// Noise (build time only)
// ---------------------------------------------------------------------------------------------------------------------
function ih(x, y, s) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn(x, y, s, p = 0) {                  // value noise; p > 0 makes it tile every p units
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  let x0 = xi, x1 = xi + 1, y0 = yi, y1 = yi + 1;
  if (p) { x0 = ((x0 % p) + p) % p; x1 = ((x1 % p) + p) % p; y0 = ((y0 % p) + p) % p; y1 = ((y1 % p) + p) % p; }
  const a = ih(x0, y0, s), b = ih(x1, y0, s), c = ih(x0, y1, s), d = ih(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct = 4, p = 0) { let a = 0.5, sum = 0, n = 0; for (let o = 0; o < oct; o++) { sum += a * vn(x, y, s + o * 17, p); n += a; a *= 0.5; x *= 2; y *= 2; p *= 2; } return sum / n; }
let vF1 = 0, vF2 = 0, vId = 0;
function voro(x, y, s) {                       // cell noise: vF1, vF2 = distance to the nearest two cell points, vId = cell hash
  const xi = Math.floor(x), yi = Math.floor(y); vF1 = 9; vF2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, px = cx + 0.15 + 0.7 * ih(cx, cy, s), py = cy + 0.15 + 0.7 * ih(cx, cy, s + 7), d = Math.sqrt((px - x) * (px - x) + (py - y) * (py - y));
    if (d < vF1) { vF2 = vF1; vF1 = d; vId = ih(cx, cy, s + 13); } else if (d < vF2) vF2 = d;
  }
}
const hexDist = (x, y) => { x = Math.abs(x); y = Math.abs(y); return Math.max(x, x * 0.5 + y * 0.8660254) / 0.8660254; };   // pointy along y, 1 on the rim

// ---------------------------------------------------------------------------------------------------------------------
// Slab surfaces: an atlas of 256px tiles (two per material), painted once, only for the materials a match uses.
// Albedo (sRGB), ORM (r = glow mask, g = roughness, b = metalness) and a normal map from the painted height.
// ---------------------------------------------------------------------------------------------------------------------
const TS = 256, AT = 4, AS = TS * AT, HEX_UV = 0.47;
let ATLAS = null;
let oR = 0, oG = 0, oB = 0, oRo = 1, oMe = 0, oEm = 0, oH = 0.5;
const set = (r, g, b, k = 1) => { oR = r * k; oG = g * k; oB = b * k; };
const PAINTERS = [
  // 0 neutral: worn flagstone, a few hairline cracks
  { str: 2.2, f(u, v, s) {
    const n = fbm(u * 3, v * 3, s), n2 = fbm(u * 9, v * 9, s + 5, 3); voro(u * 1.5 + 4, v * 1.5, s);
    const crack = (1 - sm(0, 0.035, vF2 - vF1)) * sm(0.42, 0.52, fbm(u * 1.1 + 7, v * 1.1, s + 3, 2));
    set(74, 71, 67, (0.84 + 0.3 * (n - 0.5) + 0.12 * (n2 - 0.5)) * (1 - 0.45 * crack));
    oRo = 0.9; oMe = 0; oEm = 0; oH = 0.5 + 0.25 * (n - 0.5) + 0.1 * (n2 - 0.5) - 0.45 * crack; } },
  // 1 vulkar: scorched basalt, columnar joints, a dull ember deep in some of them
  { str: 3.2, f(u, v, s) {
    voro(u * 2.5, v * 2.5, s); const e = vF2 - vF1, id = vId, crack = 1 - sm(0.0, 0.07, e), n = fbm(u * 5, v * 5, s, 3);
    const hot = sm(0.5, 0.62, fbm(u * 1.2 + 3, v * 1.2, s + 9, 2)) * (1 - sm(0.0, 0.03, e));
    set(50, 41, 37, (0.84 + 0.3 * id) * (0.86 + 0.28 * n) * (1 - 0.6 * crack));
    oR += hot * 120; oG += hot * 34; oB += hot * 8;
    oRo = 0.82 - 0.12 * id; oMe = 0; oEm = hot * 0.55; oH = 0.5 + 0.22 * id + 0.1 * n - 0.6 * crack; } },
  // 2 thalgrim: wet tide-stone, a shallow sheet of water lying in the hollows
  { str: 1.3, f(u, v, s) {
    const n = fbm(u * 1.15 + 2, v * 1.15, s, 2), pud = sm(0.5, 0.66, n), n2 = fbm(u * 7, v * 7, s + 3, 3), k = 0.86 + 0.28 * n2;
    set(mix(34 * k, 27, pud), mix(60 * k, 50, pud), mix(64 * k, 57, pud));
    oRo = mix(0.5, 0.12, pud); oMe = 0; oEm = 0; oH = mix(0.56 + 0.16 * (n2 - 0.5), 0.5, pud); } },
  // 3 rotwald: grave moss over old stone
  { str: 2.4, f(u, v, s) {
    const n = fbm(u * 1.9, v * 1.9, s, 3), moss = sm(0.36, 0.56, n), n2 = fbm(u * 10, v * 10, s + 4, 3), n3 = fbm(u * 4, v * 4, s + 8, 2), k = 0.82 + 0.36 * n2;
    set(mix(58 * (0.88 + 0.24 * n2), mix(44, 56, n3) * k, moss), mix(58 * (0.88 + 0.24 * n2), mix(56, 64, n3) * k, moss), mix(52 * (0.88 + 0.24 * n2), mix(28, 32, n3) * k, moss));
    oRo = mix(0.88, 1, moss); oMe = 0; oEm = 0; oH = mix(0.42 + 0.1 * n2, 0.52 + 0.3 * n2, moss); } },
  // 4 ironmaw: forge plate, raised border, corner rivets, one seam, tread in the middle
  { str: 3, f(u, v, s) {
    const hd = hexDist(u, v), n = fbm(u * 6, v * 6, s, 3), streak = fbm(u * 2, v * 13, s + 2, 2);
    const border = sm(0.7, 0.73, hd), groove = sm(0.66, 0.69, hd) * (1 - border), k6 = Math.round((Math.atan2(v, u) - PI / 2) / (PI / 3)), ca = PI / 2 + k6 * PI / 3;
    const dx = u - Math.cos(ca) * 0.83, dy = v - Math.sin(ca) * 0.83, riv = 1 - sm(0.055, 0.075, Math.sqrt(dx * dx + dy * dy));
    const sa = (s % 3) * PI / 3 + PI / 6, seam = Math.max(groove, (1 - sm(0.008, 0.02, Math.abs(u * Math.cos(sa) + v * Math.sin(sa)))) * (1 - border));
    const tread = (1 - sm(0.6, 0.68, hd)) * Math.max(0, Math.sin((u + v) * 20) * Math.sin((u - v) * 20));
    set(92, 76, 54, (0.84 + 0.26 * n) * (0.9 + 0.2 * streak) * (1 + 0.3 * riv) * (1 - 0.55 * seam) * (1 + 0.1 * border));
    oRo = 0.4 + 0.26 * n + 0.1 * tread; oMe = 0.85; oEm = 0; oH = 0.42 + 0.12 * border + 0.45 * riv - 0.4 * seam + 0.1 * tread; } },
  // 5 noxgar: fog-pale bone dust, wind ripples, a few shards
  { str: 2, f(u, v, s) {
    const n = fbm(u * 2, v * 2, s), rip = Math.sin((v + 0.3 * fbm(u * 1.4, v * 1.4, s + 7, 2)) * 26) * 0.5 + 0.5; let bone = 0;
    for (let k = 0; k < 3; k++) {
      const bx = (ih(k, 1, s) - 0.5) * 1.2, by = (ih(k, 2, s) - 0.5) * 1.2, a = ih(k, 3, s) * PI, ca = Math.cos(a), sa = Math.sin(a), bl = 0.05 + 0.09 * ih(k, 4, s);
      const px = u - bx, py = v - by, t = Math.max(-bl, Math.min(bl, px * ca + py * sa)), qx = px - ca * t, qy = py - sa * t;
      bone = Math.max(bone, 1 - sm(0.018, 0.034, Math.sqrt(qx * qx + qy * qy)));
    }
    const k = 0.88 + 0.22 * (n - 0.5) + 0.05 * rip;
    set(mix(86 * k, 122, bone), mix(83 * k, 116, bone), mix(92 * k, 102, bone));
    oRo = 0.97; oMe = 0; oEm = 0; oH = 0.42 + 0.2 * n + 0.1 * rip + 0.3 * bone; } },
  // 6 skarn: storm-glass, fused dark and smooth, pale fracture veins
  { str: 1.5, f(u, v, s) {
    const wx = (fbm(u * 3, v * 3, s + 1, 2) - 0.5) * 0.5, wy = (fbm(u * 3 + 5, v * 3, s + 2, 2) - 0.5) * 0.5; voro(u * 1.25 + wx, v * 1.25 + wy, s);
    const vein = 1 - sm(0.0, 0.03, vF2 - vF1), cloud = fbm(u * 2.4, v * 2.4, s + 3);
    set(24 + vein * 22, 34 + vein * 46, 54 + vein * 70, 0.78 + 0.5 * cloud);
    oRo = 0.22 + 0.14 * cloud + 0.3 * vein; oMe = 0; oEm = vein * 0.16; oH = 0.5 - 0.35 * vein + 0.06 * cloud; } },
];
function dataTex(data, w, h, srgb, repeat) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true; return t;
}
function heightToNormal(hgt, n, str, out, ox, oy, stride, wrap) {
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const xl = wrap ? (x + n - 1) % n : Math.max(0, x - 1), xr = wrap ? (x + 1) % n : Math.min(n - 1, x + 1), yd = wrap ? (y + n - 1) % n : Math.max(0, y - 1), yu = wrap ? (y + 1) % n : Math.min(n - 1, y + 1);
    const dx = (hgt[y * n + xr] - hgt[y * n + xl]) * str, dy = (hgt[yu * n + x] - hgt[yd * n + x]) * str, l = 1 / Math.sqrt(dx * dx + dy * dy + 1), o = ((oy + y) * stride + ox + x) * 4;
    out[o] = (-dx * l * 0.5 + 0.5) * 255; out[o + 1] = (-dy * l * 0.5 + 0.5) * 255; out[o + 2] = (l * 0.5 + 0.5) * 255; out[o + 3] = 255;
  }
}
function atlas() {
  if (ATLAS) return ATLAS;
  const alb = new Uint8Array(AS * AS * 4), orm = new Uint8Array(AS * AS * 4), nrm = new Uint8Array(AS * AS * 4);
  for (let i = 0; i < AS * AS * 4; i += 4) { alb[i] = alb[i + 1] = alb[i + 2] = 40; alb[i + 3] = 255; orm[i + 1] = 230; orm[i + 3] = 255; nrm[i] = nrm[i + 1] = 128; nrm[i + 2] = 255; nrm[i + 3] = 255; }
  ATLAS = { alb, orm, nrm, done: new Uint8Array(16), hgt: new Float32Array(TS * TS),
    map: dataTex(alb, AS, AS, true), ormMap: dataTex(orm, AS, AS, false), nrmMap: dataTex(nrm, AS, AS, false) };
  return ATLAS;
}
function ensureTile(t) {
  const A = atlas(); if (A.done[t]) return; A.done[t] = 1;
  const m = t >> 1, P = PAINTERS[m], seed = 101 + t * 37, ox = (t % AT) * TS, oy = Math.floor(t / AT) * TS, hgt = A.hgt;
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const u = ((x + 0.5) / TS - 0.5) / HEX_UV, v = ((y + 0.5) / TS - 0.5) / HEX_UV, hd = hexDist(u, v);
    P.f(u, v, seed);
    const edge = 1 - 0.2 * sm(0.78, 1.0, hd), o = ((oy + y) * AS + ox + x) * 4;
    A.alb[o] = Math.min(255, oR * edge); A.alb[o + 1] = Math.min(255, oG * edge); A.alb[o + 2] = Math.min(255, oB * edge);
    A.orm[o] = sat(oEm) * 255; A.orm[o + 1] = sat(oRo) * 255; A.orm[o + 2] = sat(oMe) * 255;
    hgt[y * TS + x] = oH - 0.25 * sm(0.9, 1.02, hd);
  }
  heightToNormal(hgt, TS, P.str, A.nrm, ox, oy, AS, false);
  A.map.needsUpdate = A.ormMap.needsUpdate = A.nrmMap.needsUpdate = true;
}

// Small tiling textures shared by every arena: rock detail (+ normal), drifting mist, water ripples.
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const n = 256, a = new Uint8Array(n * n * 4), nm = new Uint8Array(n * n * 4), h = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n * 8, v = y / n * 8, f = fbm(u, v, 5, 5, 8), r = 1 - Math.abs(fbm(u * 0.5 + 3, v * 0.5, 9, 4, 4) * 2 - 1);   // lumps + ridges
    const g = 150 + 105 * sat(0.5 + (f - 0.5) * 1.5 - (1 - r) * 0.25), o = (y * n + x) * 4;
    a[o] = a[o + 1] = a[o + 2] = g; a[o + 3] = 255; h[y * n + x] = f * 0.7 + r * 0.5;
  }
  heightToNormal(h, n, 5, nm, 0, 0, n, true);
  const m = 128, fog = new Uint8Array(m * m * 4), wn = new Uint8Array(m * m * 4), wh = new Float32Array(m * m);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const f = sat((fbm(x / m * 4, y / m * 4, 21, 4, 4) - 0.28) * 2.3), o = (y * m + x) * 4;
    fog[o] = fog[o + 1] = fog[o + 2] = f * 255; fog[o + 3] = 255; wh[y * m + x] = fbm(x / m * 6, y / m * 6, 33, 3, 6);
  }
  heightToNormal(wh, m, 3, wn, 0, 0, m, true);
  const FW = 128, FH = 64, fade = new Uint8Array(FW * FH * 4);   // the tide's ragged shoreline
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const o = (y * FW + x) * 4, v = Math.min(y, FH - 1 - y) / FH, u = Math.min(x, FW - 1 - x) / FW, k = sm(0.05, 0.2, v + (fbm(x / FW * 9, y / FH * 3, 51, 3) - 0.5) * 0.2) * sm(0, 0.03, u) * 255; fade[o] = fade[o + 1] = fade[o + 2] = k; fade[o + 3] = 255; }
  const fadeT = dataTex(fade, FW, FH, false); fadeT.generateMipmaps = false; fadeT.minFilter = THREE.LinearFilter;
  SHARED = { rock: dataTex(a, n, n, true, true), rockN: dataTex(nm, n, n, false, true), mist: dataTex(fog, m, m, false, true), waterN: dataTex(wn, m, m, false, true), fade: fadeT };
  return SHARED;
}

// ---------------------------------------------------------------------------------------------------------------------
// Hex bookkeeping (static)
// ---------------------------------------------------------------------------------------------------------------------
const N = HEXES.length, SLAB_R = HEX_R * 0.965, SLAB_T = 0.34, BEV = 0.06, BEV_H = 0.045, HEX_STEP = W / 8;
const CX = new Float32Array(N), CZ = new Float32Array(N), CY = new Float32Array(N), NB = new Int16Array(N * 6);
const COS6 = [], SIN6 = [];                    // corner k of a hex in WORLD offsets
for (let k = 0; k < 7; k++) { const a = PI / 2 + k * PI / 3; COS6.push(Math.cos(a)); SIN6.push(-Math.sin(a)); }
{
  const key = (x, y) => Math.round(x * 8) + ':' + Math.round(y * 8), map = new Map();
  for (const h of HEXES) { CX[h.i] = h.x - W / 2; CZ[h.i] = H / 2 - h.y; CY[h.i] = -0.045 * ih(h.i, 3, 77); map.set(key(h.x, h.y), h.i); }
  for (const h of HEXES) for (let e = 0; e < 6; e++) { const a = (120 + 60 * e) * PI / 180, j = map.get(key(h.x + Math.cos(a) * HEX_STEP, h.y + Math.sin(a) * HEX_STEP)); NB[h.i * 6 + e] = j === undefined ? -1 : j; }
}
function fieldOutline() {                      // the zigzag edge of the whole field as one loop of [X, Z]
  const key = (x, z) => Math.round(x / (HEX_STEP / 2)) + ':' + Math.round(z / (HEX_R / 2)), next = new Map();
  for (let i = 0; i < N; i++) for (let e = 0; e < 6; e++) if (NB[i * 6 + e] < 0) {
    const ax = CX[i] + COS6[e] * HEX_R, az = CZ[i] + SIN6[e] * HEX_R, bx = CX[i] + COS6[e + 1] * HEX_R, bz = CZ[i] + SIN6[e + 1] * HEX_R;
    next.set(key(ax, az), [bx, bz]);
  }
  const first = next.keys().next().value, loop = []; let k = first, guard = 0;
  do { const p = next.get(k); if (!p) break; loop.push(p); k = key(p[0], p[1]); } while (k !== first && ++guard < 2000);
  return loop;
}
function slabGeometry() {
  const pos = [], nor = [], uv = [], face = [], col = [], R = SLAB_R, T = SLAB_T / 2;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const tri = (p, q, r, want, f, shade) => {     // want: a direction the face must look toward
    a.fromArray(p); b.fromArray(q); c.fromArray(r); n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
    const ord = n.dot(want) >= 0 ? [p, q, r] : [p, r, q]; if (n.dot(want) < 0) n.negate();
    for (const v of ord) { pos.push(v[0], v[1], v[2]); nor.push(n.x, n.y, n.z); uv.push(0.5 + v[0] / R * HEX_UV, 0.5 + (f ? -v[2] : v[2]) / R * HEX_UV); face.push(f); col.push(shade, shade, shade); }
  };
  const want = new THREE.Vector3();
  for (let k = 0; k < 6; k++) {
    const c0 = Math.cos(PI / 2 + k * PI / 3), s0 = Math.sin(PI / 2 + k * PI / 3), c1 = Math.cos(PI / 2 + (k + 1) * PI / 3), s1 = Math.sin(PI / 2 + (k + 1) * PI / 3), ri = R - BEV;
    for (const f of [0, 1]) {
      const y = f ? -T : T, yb = f ? -T + BEV_H : T - BEV_H;
      tri([0, y, 0], [c0 * ri, y, s0 * ri], [c1 * ri, y, s1 * ri], want.set(0, f ? -1 : 1, 0), f, 1);
      want.set(c0 + c1, f ? -1.5 : 1.5, s0 + s1);
      tri([c0 * ri, y, s0 * ri], [c0 * R, yb, s0 * R], [c1 * R, yb, s1 * R], want, f, 1);
      tri([c0 * ri, y, s0 * ri], [c1 * R, yb, s1 * R], [c1 * ri, y, s1 * ri], want, f, 1);
    }
    want.set(c0 + c1, 0, s0 + s1);
    tri([c0 * R, T - BEV_H, s0 * R], [c0 * R, -T + BEV_H, s0 * R], [c1 * R, -T + BEV_H, s1 * R], want, 0, 0.2);
    tri([c0 * R, T - BEV_H, s0 * R], [c1 * R, -T + BEV_H, s1 * R], [c1 * R, T - BEV_H, s1 * R], want, 0, 0.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
function slabMaterial(U) {
  const A = atlas();
  const m = new THREE.MeshStandardMaterial({ map: A.map, roughnessMap: A.ormMap, metalnessMap: A.ormMap, normalMap: A.nrmMap, roughness: 1, metalness: 1, vertexColors: true, envMapIntensity: 0.55 });
  m.normalScale.set(0.9, 0.9);
  m.onBeforeCompile = sh => {
    sh.uniforms.uDeploy = U.deploy; sh.uniforms.uDeployCol = U.deployCol; sh.uniforms.uTime = U.time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo;\nattribute float aVar;\nattribute float aFace;\nvarying vec2 vHex;\nvarying float vLegal;\nvarying float vVar;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        { vec2 hq = uv - 0.5; vHex = hq / ${HEX_UV.toFixed(3)}; vLegal = aInfo.w; vVar = aVar;
          float tile = aFace > 0.5 ? aInfo.y : aInfo.x, an = aInfo.z * 1.0471976, cs = cos(an), sn = sin(an);
          hq = vec2(hq.x * cs - hq.y * sn, hq.x * sn + hq.y * cs);
          vec2 tuv = (vec2(mod(tile, 4.0), floor(tile / 4.0)) + 0.5 + hq) * 0.25;
          vMapUv = tuv; vRoughnessMapUv = tuv; vMetalnessMapUv = tuv; vNormalMapUv = tuv; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDeploy;\nuniform vec3 uDeployCol;\nuniform float uTime;\nvarying vec2 vHex;\nvarying float vLegal;\nvarying float vVar;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float hqLegal = step(0.5, vLegal);
        diffuseColor.rgb *= vVar * mix(1.0, mix(0.42, 1.1, hqLegal), uDeploy);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * texture2D(roughnessMap, vRoughnessMapUv).r * 2.4;
        { vec2 ha = abs(vHex); float hd = max(ha.x, ha.x * 0.5 + ha.y * 0.8660254) / 0.8660254;
          float band = smoothstep(0.7, 0.86, hd) * (1.0 - smoothstep(0.86, 0.92, hd));
          totalEmissiveRadiance += uDeployCol * uDeploy * hqLegal * (0.006 + 0.075 * band) * (0.85 + 0.15 * sin(uTime * 3.0)); }`);
  };
  m.customProgramCacheKey = () => 'hq-slab';
  return m;
}

// ---------------------------------------------------------------------------------------------------------------------
// Terrain: one indexed mesh with vertex colours (strata, top dressing, depth haze) over a tiling rock detail texture.
// ---------------------------------------------------------------------------------------------------------------------
class Geo {
  constructor() { this.p = []; this.c = []; this.u = []; this.i = []; this.n = 0; }
  v(x, y, z, r, g, b, u, w) { this.p.push(x, y, z); this.c.push(r, g, b); this.u.push(u, w); return this.n++; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i); g.computeVertexNormals(); return g;
  }
}
const _c = new THREE.Color();
function rockTint(L, x, y, z, topW) {            // -> _c
  const st = 0.62 + 0.62 * vn(x * 0.3 + 9, y * 1.9 + vn(x * 0.4, z * 0.4, 3) * 1.2, 11), tw = sat(topW * (0.82 + 0.24 * vn(x * 0.8, z * 0.8, 5)));
  _c.setRGB(mix(L.rockC.r * st, L.topC.r, tw), mix(L.rockC.g * st, L.topC.g, tw), mix(L.rockC.b * st, L.topC.b, tw));
  const f = sat((-y - 0.8) / 12), k = f * (2 - f) * 0.9; _c.lerp(L.fogC, k);
  return _c;
}
const HW = 7.5, HD = 13.66, RC = 0.5, _pm = { x: 0, z: 0, nx: 0, nz: 0 };
function perim(k) {                              // a point on the rounded rectangle round the field, k 0..1 -> _pm
  const a = HW - RC, b = HD - RC, q = PI * RC / 2, seg = [2 * b, q, 2 * a, q, 2 * b, q, 2 * a, q]; let s = k * (4 * (a + b) + 4 * q), i = 0;
  while (i < 7 && s > seg[i]) { s -= seg[i]; i++; }
  const t = s / seg[i], side = i >> 1, o = _pm;
  if (!(i & 1)) {
    if (side === 0) { o.x = HW; o.z = -b + 2 * b * t; o.nx = 1; o.nz = 0; } else if (side === 1) { o.x = a - 2 * a * t; o.z = HD; o.nx = 0; o.nz = 1; }
    else if (side === 2) { o.x = -HW; o.z = b - 2 * b * t; o.nx = -1; o.nz = 0; } else { o.x = -a + 2 * a * t; o.z = -HD; o.nx = 0; o.nz = -1; }
  } else {
    const ang = (side + t) * PI / 2, cx = side === 0 || side === 3 ? a : -a, cz = side < 2 ? b : -b;
    o.nx = Math.cos(ang); o.nz = Math.sin(ang); o.x = cx + o.nx * RC; o.z = cz + o.nz * RC;
  }
  return o;
}
const tri01 = k => 1 - Math.abs(((k % 1) + 1) % 1 * 2 - 1);
function rimWidth(L, k, seed) { return Math.max(1.05, L.rimBase + L.rimAmp * (0.55 * Math.sin(k * TAU * 3 + seed) + 0.4 * Math.sin(k * TAU * 7 + seed * 2.3) + 0.25 * Math.sin(k * TAU * 13 + seed * 4.1))); }
function buildIsland(G, L, seed) {
  const M = 132, outline = [];
  // kerb: flat rock between the zigzag field edge and the rounded rectangle
  const shape = new THREE.Shape(); for (let i = 0; i < M; i++) { const p = perim(i / M); if (i) shape.lineTo(p.x, p.z); else shape.moveTo(p.x, p.z); outline.push([p.x, p.z, p.nx, p.nz]); }
  const hole = new THREE.Path(), fo = fieldOutline(); fo.forEach((p, i) => (i ? hole.lineTo(p[0], p[1]) : hole.moveTo(p[0], p[1]))); shape.holes.push(hole);
  const sg = new THREE.ShapeGeometry(shape), sp = sg.attributes.position, si = sg.index.array, base = G.n;
  for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), z = sp.getY(i), k = 0.82 + 0.3 * vn(x * 0.9, z * 0.9, 41); G.v(x, -0.05, z, L.kerbC.r * k, L.kerbC.g * k, L.kerbC.b * k, x * 0.21, z * 0.21); }
  for (let i = 0; i < si.length; i += 3) {
    const a = si[i], b = si[i + 1], c = si[i + 2], up = (sp.getX(b) - sp.getX(a)) * (sp.getY(c) - sp.getY(a)) - (sp.getY(b) - sp.getY(a)) * (sp.getX(c) - sp.getX(a));
    if (up > 0) G.i.push(base + a, base + c, base + b); else G.i.push(base + a, base + b, base + c);
  }
  sg.dispose();
  // the dark floor of the pit the slabs turn over in
  { const a = G.v(-HW, -1.85, -HD, 0.004, 0.004, 0.004, 0, 0), b = G.v(-HW, -1.85, HD, 0.004, 0.004, 0.004, 0, 1), c = G.v(HW, -1.85, HD, 0.004, 0.004, 0.004, 1, 1), d = G.v(HW, -1.85, -HD, 0.004, 0.004, 0.004, 1, 0); G.quad(a, b, c, d); }
  // rim and cliffs: rings stepping out and down in ledges. [extra distance, y, top dressing, crease (start a new vertex ring)]
  const rings = [[0, -0.05, 1, 0], [0.5, -0.07, 1, 0], [1, -0.2, 0.85, 0], [1, -0.2, 0.1, 1], [1.03, -1.15, 0, 0], [1.2, -1.4, 0, 0], [1.24, -3.5, 0, 0], [1.5, -3.85, 0, 0], [1.56, -6.8, 0, 0], [1.95, -7.3, 0, 0], [2.1, -11, 0, 0], [2.9, -16.5, 0, 0]];
  const jag = []; for (let i = 0; i < M; i++) jag.push(ih(i, 7, seed)); for (let i = 0; i < M; i++) jag[i] = (jag[i] * 2 + jag[(i + 1) % M]) / 3;
  let prev = -1;
  rings.forEach((R, j) => {
    const start = G.n;
    for (let i = 0; i < M; i++) {
      const o = outline[i], k = i / M, e = rimWidth(L, k, seed);
      const d = j < 4 ? e * R[0] : e + (R[0] - 1) * 2.6 + (jag[i] - 0.5) * (0.5 + j * 0.06) + (vn(i * 0.9, j * 1.3, seed + 3) - 0.5) * 0.3;
      let y = R[1]; if (j === 1) y += (vn(k * 60, 1, seed + 5) - 0.5) * 0.12; if (j === 2 || j === 3) y += (vn(k * 45, 2, seed + 6) - 0.5) * 0.2; if (j > 3) y += (vn(i * 0.7, j * 3.1, seed + 8) - 0.5) * 0.35;
      const x = o[0] + o[2] * d, z = o[1] + o[3] * d; rockTint(L, x, y, z, R[2]);
      if (j < 3) G.v(x, y, z, _c.r, _c.g, _c.b, x * 0.21, z * 0.21); else G.v(x, y, z, _c.r, _c.g, _c.b, tri01(k * 2) * 14, y * 0.21);
    }
    if (prev >= 0 && !R[3]) for (let i = 0; i < M; i++) { const i2 = (i + 1) % M; G.quad(prev + i, prev + i2, start + i2, start + i); }
    prev = start;
  });
}
// A free-standing rock stack: a small plateau at `top`, cliffs flaring out below. Returns nothing; props are placed by the caller.
function stack(G, L, x, z, top, r, depth, seed, flare = 0.5) {
  const M = 18, rs = rng(seed), sq = 0.8 + rs() * 0.4, rot = rs() * PI, jag = [];
  for (let i = 0; i < M; i++) jag.push(0.78 + 0.44 * rs()); for (let i = 0; i < M; i++) jag[i] = (jag[i] * 2 + jag[(i + 1) % M]) / 3;
  const f = flare, prof = [[0, 0.74, 1], [0, 1, 0.85], [0, 1, 0.1], [0.03, 1.03, 0], [0.12, 0.97, 0], [0.14, 1.12, 0], [0.3, 1.06 + 0.1 * f, 0], [0.33, 1.22 + 0.15 * f, 0], [0.6, 1.18 + 0.45 * f, 0], [0.63, 1.36 + 0.5 * f, 0], [1, 1.34 + f, 0]];
  rockTint(L, x, top, z, 1); const ctr = G.v(x, top + 0.07 * r, z, _c.r, _c.g, _c.b, x * 0.21, z * 0.21);
  let prev = -1;
  prof.forEach((P, j) => {
    const start = G.n;
    for (let i = 0; i < M; i++) {
      const a = i / M * TAU, wob = jag[i] * (1 + (j > 2 ? (vn(i * 1.7, j * 2.1, seed) - 0.5) * 0.14 : 0));
      const y = top - P[0] * depth - (j === 1 || j === 2 ? 0.1 : 0) + (j === 0 ? 0.04 * r * vn(i, 3, seed) : 0) + (j > 3 ? (vn(i * 0.8, j * 2.7, seed + 4) - 0.5) * 0.3 : 0);
      const lx = Math.cos(a) * r * P[1] * wob * sq, lz = Math.sin(a) * r * P[1] * wob / sq, px = x + lx * Math.cos(rot) - lz * Math.sin(rot), pz = z + lx * Math.sin(rot) + lz * Math.cos(rot);
      rockTint(L, px, y, pz, P[2]);
      if (j < 2) G.v(px, y, pz, _c.r, _c.g, _c.b, px * 0.21, pz * 0.21); else G.v(px, y, pz, _c.r, _c.g, _c.b, tri01(i / M * 2) * r * 0.7, y * 0.21);
    }
    if (j === 0) for (let i = 0; i < M; i++) G.i.push(ctr, start + (i + 1) % M, start + i);
    else if (j !== 2) for (let i = 0; i < M; i++) { const i2 = (i + 1) % M; G.quad(prev + i, prev + i2, start + i2, start + i); }
    prev = start;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Props (kit shapes, baked into one mesh per arena)
// ---------------------------------------------------------------------------------------------------------------------
const M_ = { post: MAT.of(0x2f251e, 0.9), postLt: MAT.of(0x43362b, 0.9), ruin: MAT.of(0x4b5046, 0.75), ruinDk: MAT.of(0x363a33, 0.8), char: MAT.of(0x131110, 0.85), charLt: MAT.of(0x24201e, 0.9),
  grass: MAT.of(0x5b5636, 1), grassDk: MAT.of(0x3d3b27, 1), reed: MAT.of(0x4a4a2a, 1), reedHead: MAT.of(0x2a1c14, 1), crow: MAT.of(0x0b0b0e, 0.55), beak: MAT.of(0x1c1a18, 0.4),
  wax: MAT.of(0xa89c80, 0.5), horn: MAT.of(0x58482f, 0.45), hornTip: MAT.of(0x1f1912, 0.4), slab: MAT.of(0x45423e, 0.9), corpse: MAT.of(0x6c7466, 0.6), sack: MAT.of(0x4e4636, 0.95),
  ember: MAT.of(0xff5a1c, 0.6, 0, 0.5), ashPile: MAT.of(0x45413e, 1), mason: MAT.of(0x34312e, 0.9), masonLt: MAT.of(0x47433e, 0.85) };
function blades(list, mat, w = 0.035) {          // grass and reeds: list of [x, y, z, height, lean, count, seed]
  const pos = [], nor = [];
  for (const b of list) {
    const r = rng(b[6]);
    for (let i = 0; i < b[5]; i++) {
      const a = r() * TAU, ca = Math.cos(a), sa = Math.sin(a), hh = b[3] * r.range(0.55, 1), ln = b[4] * r.range(0.2, 1), bx = b[0] + ca * 0.07 * r(), bz = b[2] + sa * 0.07 * r(), ww = w * (0.7 + b[3] * 0.5);
      const tx = bx + ca * ln * hh, ty = b[1] + hh, tz = bz + sa * ln * hh, sx = -sa * ww, sz = ca * ww;
      pos.push(bx - sx, b[1], bz - sz, bx + sx, b[1], bz + sz, tx, ty, tz, bx + sx, b[1], bz + sz, bx - sx, b[1], bz - sz, tx, ty, tz);
      for (let k = 0; k < 6; k++) nor.push(ca * 0.3, 0.95, sa * 0.3);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return new THREE.Mesh(g, mat);
}
function gibbet(P, x, y, z, ry, h = 4.3, s = 1) { // an L-shaped gallows; the arm points along local +X. Returns the hang point.
  const g = new THREE.Group(), arm = 1.75;
  g.add(at(box(0.24, h, 0.24, M_.post, 0.03), 0, h / 2 - 0.3, 0, 0, 0.2, 0.03));
  g.add(at(box(arm + 0.35, 0.2, 0.2, M_.post, 0.03), arm / 2 - 0.1, h - 0.55, 0));
  g.add(at(box(1.25, 0.14, 0.14, M_.postLt, 0.02), 0.42, h - 0.98, 0, 0, 0, PI / 4));
  g.add(at(box(0.34, 0.1, 0.34, MAT.rust, 0.02), 0, h - 0.5, 0)); g.add(at(box(0.3, 0.08, 0.3, MAT.rust, 0.02), 0, 0.5, 0));
  g.add(at(box(0.5, 0.3, 0.5, M_.post, 0.04), 0, -0.05, 0, 0, 0.5, 0));
  g.add(at(cyl(0.035, 0.035, 0.3, MAT.rope, 5), arm - 0.25, h - 0.55, 0, PI / 2, 0, 0, [3.4, 1, 3.4]));
  at(g, x, y, z, 0, ry, 0, s); P.add(g);
  const lx = (arm - 0.25) * s, c = Math.cos(ry), sn = Math.sin(ry);
  return [x + lx * c, y + (h - 0.66) * s, z - lx * sn];
}
function cageGeometry() {                        // a hanging iron cage with what is left of its tenant. Hangs from the origin.
  const g = new THREE.Group(), I = MAT.blackiron, r = 0.3, top = -0.75, H2 = 1.3;
  g.add(chain(0.72, 0.085, MAT.iron));
  g.add(at(cyl(0.03, r * 1.05, 0.28, I, 8), 0, top + 0.12, 0));
  for (const y of [top, top - H2 * 0.5, top - H2]) g.add(at(cyl(r * 1.04, r * 1.04, 0.05, I, 10, { open: true }), 0, y, 0));
  for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; g.add(at(cyl(0.017, 0.017, H2, I, 4), Math.cos(a) * r, top - H2 / 2, Math.sin(a) * r)); }
  g.add(at(cyl(r, r * 0.9, 0.05, MAT.rust, 10), 0, top - H2, 0));
  g.add(at(skull(0.1), 0.03, top - 0.2, 0.02, 0.5, 0.4, 0.2));
  g.add(at(blob(0.15, 0.24, 0.12, MAT.oldbone, { detail: 1 }), 0, top - 0.68, 0, 0.25));
  g.add(at(box(0.3, 0.42, 0.2, M_.sack, 0.06), 0, top - 0.84, 0, 0.2, 0.3, 0));
  for (const s of [-1, 1]) { g.add(at(cyl(0.022, 0.028, 0.75, MAT.oldbone, 5), s * 0.09, top - H2 - 0.22, 0.12, 0.25, 0, s * 0.12)); g.add(at(cyl(0.02, 0.02, 0.5, MAT.oldbone, 5), s * 0.2, top - 0.75, 0.04, 0, 0, s * 0.35)); }
  return bake(g).children[0].geometry;
}
function crowPerched(P, x, y, z, ry, s = 1) {
  const g = new THREE.Group();
  g.add(at(blob(0.1, 0.11, 0.2, M_.crow, { detail: 1 }), 0, 0.14, 0, -0.5)); g.add(at(ball(0.07, M_.crow, 1), 0, 0.27, 0.12));
  g.add(at(spike(0.025, 0.11, M_.beak, 5), 0, 0.26, 0.17, PI / 2 + 0.2)); g.add(at(box(0.09, 0.02, 0.2, M_.crow, 0.008), 0, 0.06, -0.2, 0.5));
  at(g, x, y, z, 0, ry, 0, s * 1.5); P.add(g);
}
function skull(r, mat = MAT.bone) {                // scenery skull, about 120 triangles, hanging from its crown at the origin
  const g = new THREE.Group();
  g.add(at(blob(r * 0.85, r, r * 0.95, mat, { detail: 1 }), 0, -r, 0)); g.add(at(box(r * 0.9, r * 0.5, r * 0.6, MAT.oldbone, 0), 0, -r * 1.85, r * 0.35));
  for (const s of [1, -1]) g.add(at(box(r * 0.44, r * 0.42, r * 0.3, MAT.dark, 0), s * r * 0.36, -r * 0.98, r * 0.84));
  g.add(at(box(r * 0.16, r * 0.22, r * 0.2, MAT.dark, 0), 0, -r * 1.42, r * 0.86));
  return g;
}
function hexRubble(P, x, y, z, rx, ry, rz) { P.add(at(cyl(0.95, 0.95, 0.34, M_.slab, 6), x, y, z, rx, ry, rz)); }
function bonePile(P, x, y, z, n, seed, s = 1) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU, d = r() * 0.42 * s * Math.sqrt(n / 5);
    if (r() < 0.6) P.add(at(skull(0.1 * s, r() < 0.3 ? MAT.bone : MAT.oldbone), x + Math.cos(a) * d, y + 0.2 * s + r() * 0.1, z + Math.sin(a) * d, r.range(-0.75, -0.25), r.range(-0.8, 0.8), r.range(-0.3, 0.3)));
    else P.add(at(cyl(0.022 * s, 0.03 * s, 0.5 * s, MAT.oldbone, 5), x + Math.cos(a) * d, y + 0.04 + r() * 0.08, z + Math.sin(a) * d, PI / 2 + r.range(-0.2, 0.2), r() * TAU, 0));
  }
}
function candles(P, F, x, y, z, n, seed, s = 1) { // wax stubs; their flames go to the flame list F as [x, y, z, w, h]
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU, d = n === 1 ? 0 : r.range(0.08, 0.3) * s, hh = r.range(0.12, 0.42) * s, rad = r.range(0.035, 0.055) * s, cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
    P.add(at(cyl(rad * 0.9, rad * 1.15, hh, M_.wax, 7), cx, y + hh / 2, cz));
    F.push([cx, y + hh + 0.01, cz, 0.12 * s, 0.26 * s]);
  }
}
function deadTree(P, x, y, z, h, seed, s = 1) {  // a burnt trunk: four crooked lengths, snapped limbs
  const r = rng(seed), root = new THREE.Group(), lens = [0.34, 0.27, 0.22, 0.17], r0 = 0.13 * s * (0.8 + h * 0.07); let parent = root, rad = r0, up = 0;
  for (let i = 0; i < 4; i++) {
    const len = h * lens[i], sg = new THREE.Group(); at(sg, 0, up, 0, i ? r.range(-0.32, 0.32) : r.range(-0.1, 0.1), r() * TAU, i ? r.range(-0.32, 0.32) : r.range(-0.1, 0.1));
    sg.add(at(cyl(rad * 0.78, rad, len * 1.04, M_.char, 6), 0, len / 2, 0));
    for (let b = 0; b < (i ? 2 : 1); b++) { const bl = h * r.range(0.14, 0.28), br = new THREE.Group(); at(br, 0, len * r.range(0.35, 0.95), 0, 0, r() * TAU, r.range(0.75, 1.25));
      br.add(at(cyl(rad * 0.3, rad * 0.55, bl, M_.char, 5), 0, bl / 2, 0)); br.add(at(spike(rad * 0.3, bl * 0.7, M_.charLt, 4), 0, bl, 0, r.range(-0.7, 0.7), 0, r.range(-0.5, 0.5))); sg.add(br); }
    parent.add(sg); parent = sg; up = len; rad *= 0.78;
  }
  parent.add(at(spike(rad, h * 0.1, M_.charLt, 5), 0, up, 0, 0.2, 0, -0.2));
  root.add(at(cyl(r0 * 1.05, r0 * 1.9, 0.3, M_.char, 7), 0, 0.1, 0));
  at(root, x, y, z); P.add(root);
}
function column(P, x, y, z, h, rad, lean, seed, broken) {
  const r = rng(seed), g = new THREE.Group();
  g.add(at(box(rad * 2.7, 0.35, rad * 2.7, M_.ruinDk, 0.05), 0, 0.17, 0));
  const drums = Math.max(1, Math.round(h / 1.1)), dh = (h - 0.35) / drums;
  for (let i = 0; i < drums; i++) g.add(at(cyl(rad * (1 - 0.02 * i), rad * (1 - 0.02 * i + 0.02), dh * 0.97, i & 1 ? M_.ruinDk : M_.ruin, 10), (r() - 0.5) * 0.05, 0.35 + dh * (i + 0.5), (r() - 0.5) * 0.05, 0, r() * TAU, 0));
  if (!broken) g.add(at(box(rad * 2.9, 0.32, rad * 2.9, M_.ruin, 0.05), 0, h + 0.14, 0));
  else g.add(at(blob(rad * 0.95, 0.22, rad * 0.95, M_.ruinDk, { detail: 1 }), 0, h, 0, 0.2, 0, 0.15));
  at(g, x, y, z, lean * Math.cos(seed), 0, lean * Math.sin(seed)); P.add(g);
}

// ---------------------------------------------------------------------------------------------------------------------
// Small animated systems (each one draw call)
// ---------------------------------------------------------------------------------------------------------------------
const OUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';
function flameSet(list, U, gain = 1) {           // list of [x, y, z, w, h]: upright billboards, a soft teardrop with a little halo
  const base = new THREE.BufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  base.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); base.setIndex([0, 1, 2, 0, 2, 3]);
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv;
  const p = new Float32Array(list.length * 3), s = new Float32Array(list.length * 3);
  list.forEach((f, i) => { p.set([f[0], f[1], f[2]], i * 3); s.set([f[3], f[4], ih(i, 5, 9)], i * 3); });
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(p, 3)); g.setAttribute('aSz', new THREE.InstancedBufferAttribute(s, 3)); g.instanceCount = list.length;
  const m = new THREE.ShaderMaterial({ uniforms: { uT: U.time, uGain: { value: gain } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 aPos; attribute vec3 aSz; uniform float uT; varying vec2 vUv;
      void main() { vUv = uv; float ph = aSz.z * 6.283, sw = sin(uT * 5.0 + ph + position.y * 2.0) * 0.1 * position.y, hg = 1.0 + 0.13 * sin(uT * 8.0 + ph * 3.0);
        vec4 mv = modelViewMatrix * vec4(aPos, 1.0); vec3 up = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), rt = normalize(cross(up, vec3(0.0, 0.0, 1.0)));
        mv.xyz += rt * (position.x * 2.4 + sw) * aSz.x + up * (position.y * 1.25 - 0.12) * aSz.y * hg;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uGain; varying vec2 vUv;
      void main() { float x = (vUv.x - 0.5) * 2.4, y = vUv.y * 1.25 - 0.12;
        float w = 0.44 * sqrt(max(0.0, 1.0 - y)) * smoothstep(-0.05, 0.2, y), d = abs(x) / max(w, 0.0001);
        float body = (1.0 - smoothstep(0.3, 1.0, d)) * step(y, 1.0), core = 1.0 - smoothstep(0.0, 0.65, d);
        vec3 col = mix(vec3(0.85, 0.2, 0.03), vec3(1.0, 0.62, 0.22), core) * body;
        col += vec3(1.0, 0.38, 0.1) * exp(-(x * x * 1.8 + (y - 0.3) * (y - 0.3) * 3.2)) * 0.14;
        gl_FragColor = vec4(col * uGain, 1.0);\n${OUT}\n }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 3; return mesh;
}
function weather(kind, U) {                      // 'rain': slanting streaks; 'ash': slow pale flakes
  const rain = kind === 'rain', n = rain ? 240 : 170, r = rng(rain ? 5 : 6), g = new THREE.BufferGeometry();
  const per = rain ? 2 : 1, aP = new Float32Array(n * per * 4), aE = new Float32Array(n * per);
  for (let i = 0; i < n; i++) { const x = r.range(-17, 17), z = r.range(-22, 15), ph = r(), sp = rain ? r.range(15, 21) : r.range(0.5, 1.3); for (let k = 0; k < per; k++) { aP.set([x, z, ph, sp], (i * per + k) * 4); aE[i * per + k] = k; } }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * per * 3), 3)); g.setAttribute('aP', new THREE.BufferAttribute(aP, 4)); g.setAttribute('aE', new THREE.BufferAttribute(aE, 1));
  const uni = { uT: U.time, uGust: U.gust, uVH: { value: 800 } };
  const m = new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false,
    vertexShader: rain ? `attribute vec4 aP; attribute float aE; uniform float uT; uniform float uGust; varying float vA;
      void main() { float f = mod(aP.z * 19.0 + uT * aP.w * (1.0 + uGust * 0.4), 19.0); vec3 sl = vec3(0.16 + uGust * 0.45, -1.0, 0.04);
        vec3 p = vec3(aP.x, 15.0, aP.y) + sl * (f + aE * (0.75 + uGust * 0.4)); vA = 1.0 - aE * 0.7;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`
      : `attribute vec4 aP; uniform float uT; uniform float uVH; varying float vA;
      void main() { float f = mod(aP.z * 16.0 + uT * aP.w, 16.0);
        vec3 p = vec3(aP.x + sin(uT * 0.6 + aP.z * 40.0) * 0.7, 13.0 - f, aP.y + cos(uT * 0.45 + aP.z * 31.0) * 0.5);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vA = 0.6 + 0.4 * fract(aP.z * 7.0);
        gl_PointSize = max(1.0, 0.075 * (0.6 + fract(aP.z * 13.0)) * projectionMatrix[1][1] * uVH * 0.5 / -mv.z); }`,
    fragmentShader: rain ? `varying float vA; void main() { gl_FragColor = vec4(vec3(0.55, 0.62, 0.66), 0.22 * vA);\n${OUT}\n }`
      : `varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.5, 0.48, 0.46), smoothstep(1.0, 0.4, d) * 0.5 * vA);\n${OUT}\n }` });
  const o = rain ? new THREE.LineSegments(g, m) : new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = 4;
  if (!rain) { const v2 = new THREE.Vector2(); o.onBeforeRender = rdr => { rdr.getDrawingBufferSize(v2); uni.uVH.value = v2.y; }; }
  return o;
}
function crowFlock(n, U) {                       // far-off crows wheeling: one instanced mesh, wings beat in the shader
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.3, 0.07, 0, 0, -0.07, 0, 0, 0.07, 0, 0, 0, 0, -0.34, -0.07, 0, 0,
    0.05, 0, 0.14, 0.62, 0, -0.02, 0.05, 0, -0.14, -0.05, 0, 0.14, -0.05, 0, -0.14, -0.62, 0, -0.02, 0.62, 0, -0.02, 0.36, 0, -0.2, 0.05, 0, -0.14, -0.62, 0, -0.02, -0.05, 0, -0.14, -0.36, 0, -0.2], 3));
  const m = new THREE.MeshBasicMaterial({ color: 0x070709, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => { sh.uniforms.uT = U.time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float w = max(0.0, abs(position.x) - 0.05); transformed.y += w * 0.75 * sin(uT * 9.0 + instanceMatrix[3][0] * 2.1 + instanceMatrix[3][2]); }'); };
  m.customProgramCacheKey = () => 'hq-crow';
  const mesh = new THREE.InstancedMesh(g, m, n); mesh.frustumCulled = false; return mesh;
}

// The Ossuary's wall of skulls: drawn once with canvas 2D (colour and height), normal map from the height.
let SKULLS = null;
function skullWall() {
  if (SKULLS) return SKULLS;
  const S2 = 512, mk = () => { const c = document.createElement('canvas'); c.width = c.height = S2; return c; }, ca = mk(), ch = mk(), A = ca.getContext('2d'), Hc = ch.getContext('2d');
  A.fillStyle = '#0d0b09'; A.fillRect(0, 0, S2, S2); Hc.fillStyle = '#000'; Hc.fillRect(0, 0, S2, S2);
  const r = rng(77), cell = S2 / 5;
  const skull = (c, x, y, s, shade, tilt, hgt, jaw) => {
    c.save(); c.translate(x, y); c.rotate(tilt); c.scale(s, s);
    const bone = k => (hgt ? `rgb(${255 * k},${255 * k},${255 * k})` : `rgb(${Math.round(172 * shade * k)},${Math.round(158 * shade * k)},${Math.round(128 * shade * k)})`);
    if (jaw) { c.fillStyle = bone(hgt ? 0.45 : 0.72); c.beginPath(); c.roundRect(-0.27, 0.12, 0.54, 0.36, 0.1); c.fill(); }
    const g = c.createRadialGradient(-0.08, -0.22, 0.04, 0, -0.12, 0.5); g.addColorStop(0, bone(1)); g.addColorStop(0.7, bone(hgt ? 0.6 : 0.8)); g.addColorStop(1, bone(hgt ? 0.15 : 0.5));
    c.fillStyle = g; c.beginPath(); c.ellipse(0, -0.12, 0.42, 0.43, 0, 0, TAU); c.fill();
    c.fillStyle = hgt ? '#000' : '#080605';
    for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(sx * 0.17, -0.02, 0.115, 0.13, sx * 0.2, 0, TAU); c.fill(); }
    c.beginPath(); c.moveTo(0, 0.1); c.lineTo(-0.06, 0.25); c.lineTo(0, 0.22); c.lineTo(0.06, 0.25); c.closePath(); c.fill();
    if (jaw) { for (let i = 0; i < 6; i++) { c.fillStyle = bone(hgt ? 0.7 : 0.95); c.fillRect(-0.21 + i * 0.071, 0.33, 0.058, 0.1); } }
    c.restore();
  };
  for (let row = -1; row < 6; row++) for (let col = -1; col < 6; col++) {
    const seed = ((row + 5) % 5) * 5 + ((col + 5) % 5), rr = rng(seed + 200), x = (col + 0.5 + (row & 1 ? 0.5 : 0)) * cell + (rr() - 0.5) * 8, y = (row + 0.5) * cell + (rr() - 0.5) * 8, s = cell * rr.range(1.0, 1.14), shade = rr.range(0.62, 1), tilt = rr.range(-0.22, 0.22), jaw = rr() < 0.75;
    for (const dx of [0, -S2, S2]) for (const dy of [0, -S2, S2]) { skull(A, x + dx, y + dy, s, shade, tilt, false, jaw); skull(Hc, x + dx, y + dy, s, shade, tilt, true, jaw); }
  }
  void r;
  const hd = Hc.getImageData(0, 0, S2, S2).data, hf = new Float32Array(S2 * S2), nm = new Uint8Array(S2 * S2 * 4);
  for (let i = 0; i < S2 * S2; i++) hf[i] = hd[i * 4] / 255;
  heightToNormal(hf, S2, 6, nm, 0, 0, S2, true);
  const map = new THREE.CanvasTexture(ca); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 4;
  const nrm = dataTex(nm, S2, S2, false, true); nrm.flipY = true; nrm.needsUpdate = true;
  SKULLS = { map, nrm }; return SKULLS;
}

// ---------------------------------------------------------------------------------------------------------------------
// buildGround
// ---------------------------------------------------------------------------------------------------------------------
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler(), _axX = new THREE.Vector3(1, 0, 0);
const FLIP_T = 0.72;

export function buildGround(cfg, viewSide = 0) {
  const arenaId = ARENAS[cfg.arena] ? cfg.arena : 'moor', mood = ARENA_MOODS[arenaId], L = Object.assign({}, LOOK[arenaId]);
  L.rockC = new THREE.Color(L.rock); L.topC = new THREE.Color(L.top); L.kerbC = new THREE.Color(L.kerb); L.fogC = new THREE.Color(mood.fog.color);
  const SH = shared(), U = { time: { value: 0 }, deploy: { value: 0 }, deployCol: { value: new THREE.Color(TEAM.me) }, gust: { value: 0 } };
  const root = new THREE.Group(); root.name = 'ground';
  const scenery = new THREE.Group(); scenery.name = 'scenery'; if (viewSide === 1) scenery.rotation.y = PI; root.add(scenery);
  const disposables = [];
  const own = m => { disposables.push(m); return m; };

  // ---- who owns which material ------------------------------------------------------------------------------------
  const sides = [[], []]; (cfg.players || []).forEach(p => sides[p.side ? 1 : 0].push(p.giant));
  const matOf = (i, owner) => {
    if (!owner) return 0;
    const s = owner - 1, ids = sides[s], x = HEXES[i].x, right = s ? x < W / 2 : x >= W / 2, g = ids.length ? ids[right && ids.length > 1 ? 1 : 0] : null, k = GIANT_IDS.indexOf(g);
    return k < 0 ? 0 : k + 1;
  };
  const tileOf = (i, owner) => matOf(i, owner) * 2 + (ih(i, 1, 5) < 0.5 ? 0 : 1);
  for (let t = 0; t < 2; t++) ensureTile(t);
  for (const ids of sides) for (const g of ids) { const k = GIANT_IDS.indexOf(g); if (k >= 0) { ensureTile((k + 1) * 2); ensureTile((k + 1) * 2 + 1); } }

  // ---- slabs ---------------------------------------------------------------------------------------------------------
  const slabGeo = own(slabGeometry()), slabMat = own(slabMaterial(U));
  const aInfo = new Float32Array(N * 4), aVar = new Float32Array(N);
  const slabs = new THREE.InstancedMesh(slabGeo, slabMat, N); slabs.name = 'slabs'; slabs.receiveShadow = true; slabs.frustumCulled = false;
  const infoAttr = new THREE.InstancedBufferAttribute(aInfo, 4); infoAttr.setUsage(THREE.DynamicDrawUsage);
  slabGeo.setAttribute('aInfo', infoAttr); slabGeo.setAttribute('aVar', new THREE.InstancedBufferAttribute(aVar, 1));
  const target = new Uint8Array(N), shown = new Uint8Array(N), flipT = new Float32Array(N).fill(-1), flipDir = new Int8Array(N), active = new Int16Array(N); let nActive = 0;
  const FLUX = 255;
  const place = (i, drop, ang) => { _p.set(CX[i], CY[i] - SLAB_T / 2 + drop, CZ[i]); _q.setFromAxisAngle(_axX, ang); _m4.compose(_p, _q, _s); slabs.setMatrixAt(i, _m4); };
  for (let i = 0; i < N; i++) {
    const o = HEXES[i].r <= 6 ? 1 : HEXES[i].r >= 10 ? 2 : 0; target[i] = shown[i] = o;
    aInfo[i * 4] = aInfo[i * 4 + 1] = tileOf(i, o); aInfo[i * 4 + 2] = Math.floor(ih(i, 2, 9) * 6); aVar[i] = 0.9 + 0.2 * ih(i, 4, 3);
    place(i, 0, 0);
  }
  root.add(slabs);

  // ---- front line -----------------------------------------------------------------------------------------------------
  const LMAX = N * 6 * 12, lpos = new Float32Array(LMAX * 3), lcol = new Float32Array(LMAX * 4), lineGeo = own(new THREE.BufferGeometry());
  const lposA = new THREE.BufferAttribute(lpos, 3), lcolA = new THREE.BufferAttribute(lcol, 4); lposA.setUsage(THREE.DynamicDrawUsage); lcolA.setUsage(THREE.DynamicDrawUsage);
  lineGeo.setAttribute('position', lposA); lineGeo.setAttribute('color', lcolA);
  const lineMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const line = new THREE.Mesh(lineGeo, lineMat); line.name = 'frontline'; line.frustumCulled = false; line.renderOrder = 1; root.add(line);
  const teamCol = [new THREE.Color(viewSide === 0 ? TEAM.me : TEAM.foe), new THREE.Color(viewSide === 1 ? TEAM.me : TEAM.foe)];
  const R0 = SLAB_R - BEV - 0.012, R1 = R0 - 0.055, R2 = R0 - 0.3; let lineDirty = true;
  function rebuildLine() {
    let n = 0; lineDirty = false;
    const put = (x, y, z, c, a) => { lpos[n * 3] = x; lpos[n * 3 + 1] = y; lpos[n * 3 + 2] = z; lcol[n * 4] = c.r; lcol[n * 4 + 1] = c.g; lcol[n * 4 + 2] = c.b; lcol[n * 4 + 3] = a; n++; };
    for (let i = 0; i < N; i++) {
      const o = shown[i]; if (o !== 1 && o !== 2) continue;
      const c = teamCol[o - 1], x = CX[i], z = CZ[i], y = CY[i] + 0.012;
      for (let e = 0; e < 6; e++) {
        const j = NB[i * 6 + e]; if (j < 0 || shown[j] === o) continue;
        const ax = COS6[e], az = SIN6[e], bx = COS6[e + 1], bz = SIN6[e + 1];
        put(x + ax * R0, y, z + az * R0, c, 0.95); put(x + bx * R0, y, z + bz * R0, c, 0.95); put(x + bx * R1, y, z + bz * R1, c, 0.95);
        put(x + ax * R0, y, z + az * R0, c, 0.95); put(x + bx * R1, y, z + bz * R1, c, 0.95); put(x + ax * R1, y, z + az * R1, c, 0.95);
        put(x + ax * R1, y, z + az * R1, c, 0.3); put(x + bx * R1, y, z + bz * R1, c, 0.3); put(x + bx * R2, y, z + bz * R2, c, 0);
        put(x + ax * R1, y, z + az * R1, c, 0.3); put(x + bx * R2, y, z + bz * R2, c, 0); put(x + ax * R2, y, z + az * R2, c, 0);
      }
    }
    lineGeo.setDrawRange(0, n); lposA.needsUpdate = true; lcolA.needsUpdate = true;
  }

  // ---- ownership ------------------------------------------------------------------------------------------------------
  let deploySide = -1;
  const legal = i => (deploySide >= 0 && target[i] === deploySide + 1 ? 1 : 0);
  function endFlip(i) { flipT[i] = -1; shown[i] = target[i]; aInfo[i * 4] = aInfo[i * 4 + 1]; place(i, 0, 0); lineDirty = true; }
  function setOwner(i, owner, animate) {
    if (i < 0 || i >= N || target[i] === owner) return;
    if (flipT[i] >= 0) { endFlip(i); for (let k = 0; k < nActive; k++) if (active[k] === i) { active[k] = active[--nActive]; break; } }
    target[i] = owner; aInfo[i * 4 + 1] = tileOf(i, owner); aInfo[i * 4 + 3] = legal(i);
    if (animate) { flipT[i] = 0; flipDir[i] = owner === 2 ? 1 : -1; shown[i] = FLUX; active[nActive++] = i; }
    else { shown[i] = owner; aInfo[i * 4] = aInfo[i * 4 + 1]; }
    infoAttr.needsUpdate = true; lineDirty = true;
  }
  function showDeploy(side) {
    deploySide = side === null || side === undefined || side === false ? -1 : side | 0;
    if (deploySide >= 0) { U.deployCol.value.set(deploySide === viewSide ? TEAM.me : TEAM.foe); for (let i = 0; i < N; i++) aInfo[i * 4 + 3] = legal(i); infoAttr.needsUpdate = true; }
  }

  // ---- terrain, props -----------------------------------------------------------------------------------------------
  const G = new Geo(), P = new THREE.Group(), flames = [], fires = [], seed0 = { moor: 3, marsh: 11, ossuary: 19, ashfall: 27 }[arenaId];
  buildIsland(G, L, seed0);
  const life = [];                               // per-frame callbacks (dt, t, S)
  const tops = [];                               // stack tops for dressing: [x, y, z, r]
  const addStack = (x, z, top, r, depth, flare) => { stack(G, L, x, z, top, r, depth, seed0 * 31 + tops.length * 7 + 1, flare); tops.push([x, top, z, r]); return tops[tops.length - 1]; };
  const rimPoint = (k, d) => { const p = perim(k); return [p.x + p.nx * d, p.z + p.nz * d, Math.atan2(-p.nz, p.nx)]; };   // [x, z, yaw facing outward]

  if (arenaId === 'moor') buildMoor(); else if (arenaId === 'marsh') buildMarsh(); else if (arenaId === 'ossuary') buildOssuary(); else buildAshfall();

  // fallen slabs and hanging chains: the field is breaking away at the edges
  { const r = rng(seed0 + 90);
    for (let i = 0; i < Math.min(4, tops.length); i++) { const t = tops[(i * 3 + 1) % tops.length]; hexRubble(P, t[0] + r.range(-0.4, 0.4) * t[3], t[1] + 0.22, t[2] + r.range(-0.4, 0.4) * t[3], r.range(-0.35, 0.35), r() * PI, r.range(-0.35, 0.35)); }
    if (arenaId !== 'marsh') for (const k of [0.1, 0.31, 0.6, 0.86]) { const p = rimPoint(k + r.range(-0.02, 0.02), rimWidth(L, k, seed0) + 0.12), len = r.range(2.2, 4.5); P.add(at(chain(len, 0.12, MAT.rust), p[0], -0.2, p[1])); P.add(at(spike(0.06, 0.3, MAT.rust, 5), p[0], -0.2 - len, p[1], PI)); }
  }

  const terrainMat = own(new THREE.MeshStandardMaterial({ vertexColors: true, map: SH.rock, normalMap: SH.rockN, roughness: 0.94, metalness: 0, envMapIntensity: 0.35 }));
  terrainMat.normalScale.set(0.8, 0.8);
  const terrain = new THREE.Mesh(own(G.build()), terrainMat); terrain.name = 'terrain'; terrain.receiveShadow = true; scenery.add(terrain);
  if (P.children.length) {
    bake(P);
    for (const m of P.children) if (m.isMesh) {
      m.name = 'props'; m.castShadow = false; m.receiveShadow = true; own(m.geometry);
      const pa = m.geometry.attributes.position, ca = m.geometry.attributes.color;
      if (ca) for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); if (y < -1.2) { const f = sat((-y - 1.2) / 12), k = f * (2 - f) * 0.85; ca.setXYZ(i, mix(ca.getX(i), L.fogC.r, k), mix(ca.getY(i), L.fogC.g, k), mix(ca.getZ(i), L.fogC.b, k)); } }
    }
    scenery.add(P);
  }
  if (flames.length) scenery.add(own2(flameSet(flames, U, 1.1)));
  if (fires.length) scenery.add(own2(flameSet(fires, U, 0.9)));

  // ---- mist layers and the bottom of the abyss -------------------------------------------------------------------------
  { const g = new THREE.BufferGeometry(), pos = [], col = [], uv = [], idx = [], SZ = 110;
    L.fogs.forEach((f, i) => { const b = i * 4, rep = 2.2 + i * 0.7, off = i * 0.37;
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(sx * SZ, f[0], sz * SZ); col.push(1, 1, 1, f[1]); uv.push((sx * 0.5 + 0.5) * rep + off, (sz * 0.5 + 0.5) * rep + off * 2); }
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2); });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const mistTex = SH.mist.clone(); mistTex.needsUpdate = true; disposables.push(mistTex);
    const mm = own(new THREE.MeshBasicMaterial({ color: mood.fog.color, alphaMap: mistTex, vertexColors: true, transparent: true, depthWrite: false, fog: false }));
    mm.color.multiplyScalar(L.mist);
    const mist = new THREE.Mesh(own(g), mm); mist.name = 'mist'; mist.frustumCulled = false; mist.renderOrder = 2; scenery.add(mist);
    life.push(dt => { mistTex.offset.x += dt * 0.006; mistTex.offset.y += dt * 0.0025; });
  }
  if (arenaId !== 'marsh') {
    const seg = arenaId === 'ashfall' ? 44 : 1, geo = new THREE.PlaneGeometry(260, 260, seg, seg), pa = geo.attributes.position, col = new Float32Array(pa.count * 3), c = new THREE.Color(), lava = new THREE.Color(0x6a2408);
    for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i); c.copy(L.fogC).multiplyScalar(0.75);
      if (arenaId === 'ashfall') c.lerp(lava, sm(0.8, 0.97, 1 - Math.abs(fbm(x * 0.035 + 4, y * 0.035, 8, 3) * 2 - 1)) * sm(0.35, 0.6, fbm(x * 0.012, y * 0.012 + 7, 5, 2)));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const abyss = new THREE.Mesh(own(geo), own(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }))); abyss.name = 'abyss'; abyss.rotation.x = -PI / 2; abyss.position.y = -16; abyss.frustumCulled = false; scenery.add(abyss);
  }
  function own2(mesh) { disposables.push(mesh.geometry, mesh.material); return mesh; }

  // ---- the central rock ---------------------------------------------------------------------------------------------
  const rockMesh = (() => {
    const r = rng(seed0 + 5), planes = []; for (let i = 0; i < 13; i++) { const a = r() * TAU, y = r.range(-0.25, 1), l = Math.sqrt(1 - Math.min(0.96, y * y)); planes.push([Math.cos(a) * l, y, Math.sin(a) * l, r.range(0.6, 0.92)]); }
    const base = new THREE.Color(L.boulder), cap = new THREE.Color(L.cap), blood = new THREE.Color(0x230505);
    const b = blob(1, 1, 1, MAT.of(L.boulder, 0.92), { detail: 3,
      deform(p, u) { let x = u.x, y = u.y, z = u.z; for (const pl of planes) { const d = x * pl[0] + y * pl[1] + z * pl[2] - pl[3]; if (d > 0) { x -= pl[0] * d; y -= pl[1] * d; z -= pl[2] * d; } }
        const n = 1 + (fbm(x * 2.2 + 5, y * 2.2 + z * 1.7, seed0, 3) - 0.5) * 0.12, k = y < 0 ? 1 + 0.1 * -y : 1; p.set(x * 1.3 * n * k, Math.max(-0.06, y * 1.55 * n + 0.5), z * 1.18 * n * k); },
      paint(c, p) { const st = 0.66 + 0.6 * vn(p.x * 0.9 + 3, p.y * 2.8 + vn(p.x, p.z, 4), 7), top = sm(1.25, 1.8, p.y + vn(p.x * 3, p.z * 3, 9) * 0.4) * 0.7, run = sm(0.6, 0.72, vn(p.x * 2.4 + 1, p.z * 2.4, 15)) * sm(0.15, 1.2, p.y) * (p.x > -0.2 ? 0.8 : 0);
        c.copy(base).multiplyScalar(st * (0.5 + 0.5 * sat(p.y / 0.6))).lerp(cap, top).lerp(blood, run); } });
    const g = b.geometry, pa = g.attributes.position, uv = new Float32Array(pa.count * 2);
    for (let i = 0; i < pa.count; i++) { uv[i * 2] = (pa.getX(i) + pa.getZ(i) * 0.6) * 0.45; uv[i * 2 + 1] = (pa.getY(i) + pa.getZ(i) * 0.3) * 0.45; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const mat = own(new THREE.MeshStandardMaterial({ vertexColors: true, map: SH.rock, normalMap: SH.rockN, roughness: 0.9, metalness: 0, envMapIntensity: 0.4 })); mat.normalScale.set(1.1, 1.1);
    const mesh = new THREE.Mesh(own(g), mat); mesh.name = 'rock'; mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  })();
  root.add(rockMesh);

  // ---- arenas ---------------------------------------------------------------------------------------------------------
  function dress(list, mat, tall, lean, per) {    // tufts on the island rim and on every stack top
    const r = rng(seed0 + 60), out = [];
    for (let i = 0; i < 70; i++) { const k = r(), e = rimWidth(L, k, seed0), p = rimPoint(k, r.range(0.12, 0.92) * e); if (Math.abs(p[1]) > 13.4 && Math.abs(p[0]) < 5.5) continue; out.push([p[0], -0.12, p[1], tall * r.range(0.6, 1.2), lean, per, i + 1]); }
    for (const t of list) for (let i = 0; i < 5; i++) { const a = r() * TAU, d = r() * t[3] * 0.7; out.push([t[0] + Math.cos(a) * d, t[1] - 0.02, t[2] + Math.sin(a) * d, tall * r.range(0.7, 1.4), lean, per, i + 500]); }
    P.add(blades(out, mat));
  }

  function buildMoor() {
    const S1 = addStack(-7.9, -18.4, -0.5, 2.5, 15), S0 = addStack(-11.6, -9.5, -0.9, 2.3, 15), S2 = addStack(11.4, -7.5, -1.1, 2.3, 15), S3 = addStack(-12.6, 1.5, -2.4, 2.2, 13), S4 = addStack(12.6, 3.2, -2.9, 2.5, 13);
    const S5 = addStack(-11.2, 10, -1.3, 1.9, 14), S6 = addStack(11, 11.2, -0.9, 1.8, 14), S7 = addStack(-15.5, -19, -3.2, 3.2, 12), S8 = addStack(8.1, -19.2, -1.0, 2.3, 14); addStack(14.8, -21, -2.8, 2.8, 12);
    addStack(-19.5, -5, -5.5, 3, 10); addStack(19.5, -1.5, -6.2, 3.2, 10); addStack(-18, 9, -4.8, 2.6, 10); addStack(18.5, 12.5, -5.2, 2.4, 10); addStack(-9.5, -21, -4.2, 2.2, 11); addStack(9, -22.5, -5, 2.4, 11);
    const hang = [];
    // gallows along both long edges, arms out over the drop
    for (const [k, h] of [[0.035, 4.4], [0.115, 3.9], [0.2, 4.6], [0.3, 4.1], [0.535, 4.5], [0.62, 4.0], [0.705, 4.7], [0.79, 4.2]]) { const p = rimPoint(k, 0.62); hang.push(gibbet(P, p[0], -0.1, p[1], p[2] + (ih(Math.round(k * 100), 1, 2) - 0.5) * 0.5, h)); }
    hang.push(gibbet(P, S2[0] - 0.3, S2[1], S2[2], 0.5, 5.2, 1.15)); hang.push(gibbet(P, S3[0], S3[1], S3[2] - 0.2, PI + 0.4, 5.6, 1.2)); hang.push(gibbet(P, S4[0], S4[1], S4[2], -0.3, 5.4, 1.2));
    hang.push(gibbet(P, S5[0], S5[1], S5[2], PI - 0.6, 4.6, 1)); hang.push(gibbet(P, S6[0], S6[1], S6[2], 0.7, 4.4, 1)); hang.push(gibbet(P, S7[0], S7[1], S7[2], PI + 0.9, 6.5, 1.5)); hang.push(gibbet(P, S8[0] + 0.4, S8[1], S8[2], PI + 0.5, 4.3, 1.3)); hang.push(gibbet(P, S0[0], S0[1], S0[2], PI + 0.3, 5, 1.15));
    // crooked stakes and a rope between them on the near stacks
    const r = rng(41);
    for (const k of [0.07, 0.16, 0.25, 0.33, 0.57, 0.66, 0.75, 0.83]) for (let i = 0; i < 3; i++) { const p = rimPoint(k + i * 0.008, rimWidth(L, k, seed0) * 0.85); P.add(at(cyl(0.035, 0.05, r.range(0.6, 1.0), M_.postLt, 5), p[0], 0.2, p[1], r.range(-0.25, 0.25), 0, r.range(-0.25, 0.25))); }
    for (let i = 0; i < 4; i++) crowPerched(P, hang[i * 2][0] + 0.25 * Math.sign(-hang[i * 2][0]), hang[i * 2][1] + 0.16, hang[i * 2][2], r() * TAU);
    crowPerched(P, S1[0] + 1.9, S1[1] + 0.02, S1[2] - 0.6, 1.2); crowPerched(P, S5[0] - 0.6, S5[1] + 0.02, S5[2] + 0.7, 2.2);
    dress(tops, M_.grass, 0.5, 0.7, 7);
    // cages, swinging
    const cg = cageGeometry(); disposables.push(cg);
    const cages = new THREE.InstancedMesh(cg, PAINT, hang.length); cages.name = 'cages'; cages.castShadow = false; cages.frustumCulled = false; scenery.add(cages);
    const swing = (t, gust) => { for (let i = 0; i < hang.length; i++) { const h = hang[i], a = 0.07 + gust * 0.12; _e.set(Math.sin(t * 0.9 + i * 1.7) * a, i * 2.1 + Math.sin(t * 0.3 + i) * 0.3, Math.sin(t * 0.7 + i * 2.9) * a); _q.setFromEuler(_e); _p.set(h[0], h[1], h[2]); _s.setScalar(i > 7 ? 1.25 : 1); _m4.compose(_p, _q, _s); cages.setMatrixAt(i, _m4); } _s.set(1, 1, 1); cages.instanceMatrix.needsUpdate = true; };
    // the war horn on the far-left stack
    const hornG = new THREE.Group(), rings = [], NR = 14, HR = 3.6, ha = k => -0.35 + k * 1.5, hr = k => 0.07 + 0.92 * Math.pow(k, 1.6);
    for (let i = 0; i <= NR; i++) { const k = i / NR, a = ha(k), rad = hr(k), cx = Math.sin(a) * HR, cz = (1 - Math.cos(a)) * HR, tx = Math.cos(a), tz = Math.sin(a), ring = [];
      for (let j = 0; j < 12; j++) { const b = j / 12 * TAU, o = Math.cos(b) * rad; ring.push([cx - tz * o, k * 0.5 + Math.sin(b) * rad, cz + tx * o]); } rings.push(ring); }
    hornG.add(loft(rings, M_.horn));
    for (const i of [2, 5, 9, 14]) { const k = i / NR, a = ha(k), rad = hr(k); hornG.add(at(cyl(rad * 1.07, rad * 1.02, i === 14 ? 0.2 : 0.14, i === 14 ? MAT.brass : MAT.blackiron, 12, { open: true }), Math.sin(a) * HR, k * 0.5, (1 - Math.cos(a)) * HR, 0, -a, PI / 2)); }
    hornG.add(at(cyl(0.05, 0.09, 0.32, M_.hornTip, 6), Math.sin(ha(0)) * HR - 0.12, 0, (1 - Math.cos(ha(0))) * HR + 0.05, 0, -ha(0), PI / 2));
    { const a = ha(1), rad = hr(1); hornG.add(at(cyl(rad * 0.87, rad * 0.87, 0.03, MAT.dark, 14), Math.sin(a) * HR + Math.cos(a) * 0.012, 0.5, (1 - Math.cos(a)) * HR + Math.sin(a) * 0.012, 0, -a, PI / 2)); }
    bake(hornG); const hornPivot = new THREE.Group(); hornPivot.add(hornG); hornG.position.set(-1.0, 1.0, -1.3);
    hornPivot.position.set(S1[0], S1[1], S1[2]); hornPivot.rotation.y = -0.2; scenery.add(hornPivot);
    for (const m of hornG.children) { own(m.geometry); m.castShadow = false; }
    // its cradle (static)
    { const c = new THREE.Group(); for (const [dx, dz, h] of [[-0.9, -1.0, 1.3], [0.9, -0.5, 1.7]]) for (const s of [-1, 1]) c.add(at(box(0.18, h * 1.5, 0.18, M_.post, 0.02), dx, h * 0.55, dz + s * 0.1, s * 0.55, 0.3, 0)); c.add(at(box(2.6, 0.14, 0.14, M_.postLt, 0.02), 0, 0.2, -1.5, 0, 0.3, 0)); c.add(at(box(2.6, 0.14, 0.14, M_.postLt, 0.02), 0, 0.2, 0.1, 0, 0.3, 0));
      at(c, S1[0], S1[1], S1[2], 0, -0.2, 0); P.add(c); }
    // the blast: rings rolling over the field from the horn while S.horn runs
    const ringMat = own(new THREE.MeshBasicMaterial({ color: 0xd9cfb4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide }));
    const ring = new THREE.Mesh(own(new THREE.RingGeometry(0.955, 1, 96)), ringMat); ring.rotation.x = -PI / 2; ring.visible = false; ring.renderOrder = 2;
    ring.position.set((viewSide ? -1 : 1) * (S1[0] + 2), 0.05, (viewSide ? -1 : 1) * (S1[2] + 1)); root.add(ring);
    const rain = weather('rain', U); own2(rain); scenery.add(rain);
    const flock = crowFlock(6, U); own2(flock); scenery.add(flock);
    let hornOn = 0, hornT = 9;
    life.push((dt, t, S) => {
      const on = S && S.horn > S.t ? 1 : 0; if (on && !hornOn) hornT = 0; hornOn = on; hornT += dt;
      U.gust.value += ((on ? 1 : 0) - U.gust.value) * Math.min(1, dt * 2.5);
      swing(t, U.gust.value);
      const blast = on ? Math.max(0, 1 - (hornT % 2.6) / 0.9) : 0;
      hornPivot.rotation.z = Math.sin(t * 43) * 0.012 * blast; hornG.scale.setScalar(1 + 0.025 * blast * Math.sin(t * 60));
      const k = hornT < 7.9 || on ? (hornT % 2.6) / 1.7 : 2;
      if (k < 1 && (on || hornT < 9)) { ring.visible = true; ring.scale.setScalar(1 + k * 34); ringMat.opacity = 0.34 * (1 - k) * (1 - k) * sm(0, 0.08, k); } else ring.visible = false;
      for (let i = 0; i < 6; i++) { const sp = (0.22 + i * 0.03) * (1 + U.gust.value * 1.6), a = t * sp + i * 1.9, rad = 2.6 + (i % 3) * 0.9, cx = i & 1 ? 14.5 : -15, cz = -15 + i * 4.5;
        _p.set(cx + Math.cos(a) * rad, 3.5 + i * 0.8 + Math.sin(t * 0.4 + i) * 0.8, cz + Math.sin(a) * rad * 0.7); _e.set(0, -a, -0.35); _q.setFromEuler(_e); _s.setScalar(0.9); _m4.compose(_p, _q, _s); flock.setMatrixAt(i, _m4); }
      _s.set(1, 1, 1); flock.instanceMatrix.needsUpdate = true;
    });
  }

  function buildMarsh() {
    const WY = -2.2, banks = [[-11.2, -8.5, 3.2], [12, -10.5, 2.8], [-12.8, 3, 2.6], [11.6, 5.2, 3], [-10.8, 11.5, 2.2], [12.8, -1.5, 2.2], [-16.5, -18, 3.6], [15.5, -20, 3.2], [-20, -3, 3], [20.5, 7, 3.2], [-7.6, -19.6, 2.6], [7.8, -21.2, 2.8], [18, -12, 2.4], [-18.5, 10, 2.6]];
    for (const b of banks) addStack(b[0], b[1], WY + 0.22, b[2], 3, 0.9);
    // drowned ruins
    column(P, -9.9, WY - 0.5, -11.6, 5.4, 0.46, 0.05, 1); column(P, -10.9, WY - 0.5, -6.4, 2.6, 0.46, 0.16, 2, true); column(P, -10.2, WY - 0.6, 6.2, 1.7, 0.5, 0.2, 3, true);
    column(P, 9.9, WY - 0.5, -9.4, 3.4, 0.46, 0.2, 4, true); column(P, 10.9, WY - 0.6, 2.6, 3.4, 0.44, 0.24, 6, true);
    column(P, -15.5, WY - 0.5, -16.5, 6.2, 0.55, 0.08, 7); column(P, 15, WY - 0.5, -18.6, 5.2, 0.5, 0.1, 9); column(P, 19.5, WY - 0.5, 4, 3.8, 0.5, 0.2, 10, true); column(P, -19, WY - 0.5, 0, 4.6, 0.5, 0.12, 11);
    // far end, either side of the giant: an arch still standing on the right, a leaning column and a stump on the left
    column(P, 5.9, WY - 0.5, -20.4, 4.6, 0.5, 0.02, 5); column(P, 9.7, WY - 0.5, -20.4, 4.6, 0.5, 0.02, 12);
    { const arch = new THREE.Group(), R = 1.9; for (let i = 0; i < 9; i++) { const a = i / 8 * PI; arch.add(at(box(0.66, 0.52, 0.8, i & 1 ? M_.ruin : M_.ruinDk, 0.04), 0, Math.sin(a) * R, Math.cos(a) * R, PI / 2 - a, 0, 0)); } at(arch, 7.8, WY + 4.4, -20.4, 0, PI / 2, 0); P.add(arch); }
    column(P, -8.3, WY - 0.5, -18.2, 5.6, 0.52, 0.13, 13); column(P, -6.2, WY - 0.5, -21.5, 2.4, 0.52, 0.2, 8, true);
    { const wall = new THREE.Group(); const r = rng(8); for (let row = 0; row < 5; row++) for (let i = 0; i < 5 - row; i++) wall.add(at(box(1.1, 0.6, 0.8, (i + row) & 1 ? M_.ruin : M_.ruinDk, 0.05), i * 1.12 + row * 0.2 + (r() - 0.5) * 0.08, row * 0.62 + 0.3, (r() - 0.5) * 0.08));
      at(wall, 13.2, WY - 0.3, -14.5, 0, 0.5, 0.04); P.add(wall); const w2 = wall.clone(true); at(w2, -14.5, WY - 0.3, 6.5, 0, 1.9, -0.05); P.add(w2); }
    // rotten mooring posts
    const r = rng(52);
    for (const [x, z] of [[-9.2, -2], [-9.5, -0.6], [9.3, 8.2], [9.6, 9.8], [-9.3, 13], [9.4, -13.5], [-14, -9], [14.5, 0.5]]) { const h = r.range(1.8, 3); P.add(at(cyl(0.11, 0.15, h, M_.post, 6), x, WY + h / 2 - 0.4, z, r.range(-0.2, 0.2), 0, r.range(-0.2, 0.2))); if (r() < 0.4) P.add(at(skull(0.13, MAT.oldbone), x, WY + h - 0.2, z + 0.02, 0, r() * TAU, 0)); }
    // the drowned: backs and heads just breaking the surface
    for (const [x, z, a] of [[-9.6, 2.2, 0.6], [10.4, -2.4, 2.4], [-12.2, -13.2, 4], [11.2, 12.5, 1.2]]) { const c = new THREE.Group();
      c.add(at(blob(0.3, 0.13, 0.5, M_.sack, { detail: 1 }), 0, 0, 0)); c.add(at(ball(0.13, M_.corpse, 1), 0.03, -0.03, 0.62)); c.add(at(blob(0.09, 0.07, 0.34, M_.corpse, { detail: 1 }), 0.36, -0.05, 0.42, 0, 0.7, 0));
      at(c, x, WY + 0.0, z, 0, a, 0); P.add(c); }
    // reeds
    { const out = [], heads = new THREE.Group(), rr = rng(63);
      const clump = (x, y, z, n) => { for (let i = 0; i < n; i++) { const a = rr() * TAU, d = rr() * 0.55, h = rr.range(1.3, 2.4), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; out.push([px, y, pz, h, 0.16, 3, out.length + 1]); if (rr() < 0.55) heads.add(at(cyl(0.035, 0.035, 0.3, M_.reedHead, 5), px + (rr() - 0.5) * 0.1, y + h * 0.86, pz + (rr() - 0.5) * 0.1, rr.range(-0.15, 0.15), 0, rr.range(-0.15, 0.15))); } };
      for (const b of banks) for (let i = 0; i < 4; i++) { const a = rr() * TAU, d = rr() * b[2] * 0.75; clump(b[0] + Math.cos(a) * d, WY + 0.2, b[1] + Math.sin(a) * d, 6); }
      for (let i = 0; i < 26; i++) { const k = rr(), p = rimPoint(k, rimWidth(L, k, seed0) + rr.range(0.9, 1.6)); if (Math.abs(p[1]) > 14.5 && Math.abs(p[0]) < 6) continue; clump(p[0], WY - 0.05, p[1], 5); }
      P.add(blades(out, M_.reed, 0.022)); P.add(heads); }
    // moss on the rim
    dress([], M_.grassDk, 0.32, 0.9, 5);
    // red water all round, and the tide over the middle rows
    const wn = SH.waterN.clone(); wn.repeat.set(36, 36); wn.needsUpdate = true; disposables.push(wn);
    const water = new THREE.Mesh(own(new THREE.PlaneGeometry(240, 240)), own(new THREE.MeshStandardMaterial({ color: 0x1d0506, roughness: 0.16, metalness: 0, normalMap: wn, envMapIntensity: 0.9 })));
    water.material.normalScale.set(0.3, 0.3); water.rotation.x = -PI / 2; water.position.y = WY; water.name = 'water'; water.receiveShadow = true; water.frustumCulled = false; scenery.add(water);
    const tn = SH.waterN.clone(); tn.repeat.set(5, 2); tn.needsUpdate = true; disposables.push(tn);
    const tideMat = own(new THREE.MeshStandardMaterial({ color: 0x4a0708, roughness: 0.16, metalness: 0, normalMap: tn, alphaMap: SH.fade, transparent: true, opacity: 0.84, depthWrite: false, envMapIntensity: 1.0 }));
    tideMat.normalScale.set(0.35, 0.35);
    const tide = new THREE.Mesh(own(new THREE.PlaneGeometry(W + 1.6, 7.4)), tideMat); tide.rotation.x = -PI / 2; tide.name = 'tide'; tide.visible = false; tide.renderOrder = 2; tide.receiveShadow = true; root.add(tide);
    let lvl = 0;
    life.push((dt, t, S) => {
      const on = S && S.tide > S.t ? 1 : 0; lvl += (on - lvl) * Math.min(1, dt * (on ? 1.6 : 0.7)); if (!on && lvl < 0.004) lvl = 0;
      wn.offset.x = t * 0.004; wn.offset.y = t * 0.0025; water.position.y = WY + lvl * 0.7;
      tide.visible = lvl > 0; if (lvl > 0) { tide.position.y = -0.55 + 0.63 * sm(0, 1, lvl) + Math.sin(t * 1.3) * 0.012; tideMat.opacity = 0.84 * sm(0, 0.5, lvl); tn.offset.x = t * 0.02; tn.offset.y = Math.sin(t * 0.5) * 0.03; }
    });
  }

  function buildOssuary() {
    const WX = 13.2, sk = skullWall(), wallMat = own(new THREE.MeshStandardMaterial({ map: sk.map, normalMap: sk.nrm, roughness: 0.85, metalness: 0, color: 0xb0aaa0, envMapIntensity: 0.5 }));
    wallMat.normalScale.set(1.2, 1.2);
    // walls of skulls: both sides and the far end, running down into the dark
    { const g = new THREE.BufferGeometry(), pos = [], uv = [], nor = [], idx = [], T = 4.6;
      const wall = (x0, z0, x1, z1, nx, nz) => { const b = pos.length / 3, len = Math.hypot(x1 - x0, z1 - z0), y0 = -16, y1 = 5.5; pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0); uv.push(0, y0 / T, len / T, y0 / T, len / T, y1 / T, 0, y1 / T); for (let i = 0; i < 4; i++) nor.push(nx, 0, nz); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
      wall(-WX, 20, -WX, -27, 1, 0); wall(WX, -27, WX, 20, -1, 0); wall(-WX, -27, WX, -27, 0, 1);
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
      const walls = new THREE.Mesh(own(g), wallMat); walls.name = 'walls'; walls.receiveShadow = true; scenery.add(walls); }
    // piers: stepped caps crowned with skulls and candles, a shelf lower down the shaft
    const pier = (x, z, s, lit) => {
      P.add(at(box(1.5, 22, 1.5, M_.mason, 0.06), x, -5.4, z)); P.add(at(box(1.95, 0.45, 1.95, M_.masonLt, 0.08), x, 5.2, z)); P.add(at(box(1.2, 0.5, 1.2, M_.mason, 0.06), x, 5.85, z));
      P.add(at(box(1.9, 0.4, 1.9, M_.masonLt, 0.08), x, 0.3, z)); P.add(at(box(1.9, 0.4, 1.9, M_.masonLt, 0.08), x, -5.3, z)); P.add(at(box(1.9, 0.4, 1.9, M_.masonLt, 0.08), x, -10.3, z));
      bonePile(P, x, 6.05, z, 5, Math.round(z * 3 + x), 2.2);
      if (lit) { candles(P, flames, x, 6.1, z, 3, Math.round(z * 7 + s), 2.6); P.add(at(box(1.1, 0.18, 1.5, M_.masonLt, 0.03), x - s * 1.05, -5.0, z)); candles(P, flames, x - s * 1.1, -4.9, z, 3, Math.round(z * 3 + s), 2.4); }
    };
    for (const s of [-1, 1]) {
      [-20.5, -13.5, -6.5, 0.5, 7.5, 14.5].forEach((z, i) => pier(s * (WX - 0.55), z, s, (i + (s > 0 ? 1 : 0)) % 2 === 0));
      for (const [y, d] of [[-5.6, 1.1], [-10.6, 1.5]]) P.add(at(box(d, 0.3, 46, M_.mason, 0.05), s * (WX - d / 2 - 0.05), y, -3.5));
    }
    for (const x of [-8.5, 8.5]) pier(x, -26.45, 0, false);
    // bones and candles on the ledge round the field
    for (const [k, n] of [[0.03, 9], [0.13, 6], [0.22, 12], [0.31, 7], [0.53, 10], [0.63, 6], [0.72, 12], [0.81, 8]]) { const p = rimPoint(k, 0.62); bonePile(P, p[0], -0.16, p[1], n, Math.round(k * 100), 1.5); }
    for (const k of [0.085, 0.265, 0.58, 0.765]) { const p = rimPoint(k, 0.7); candles(P, flames, p[0], -0.12, p[1], 4, Math.round(k * 977), 2.0); }
    // chains from the ledge to the walls
    for (const [z, s] of [[-10, -1], [4, -1], [-3, 1], [11, 1]]) { const x0 = s * 8.55, x1 = s * (WX - 1.2); P.add(chain([[x0, -0.3, z], [(x0 + x1) / 2, -2.6, z + 0.3], [x1, -0.6, z + 0.5]], 0.14, MAT.blackiron)); }
    // the bone chandelier, off the far right corner, swaying on its chain
    const ch = new THREE.Group(), cf = [], CR = 1.75;
    ch.add(at(chain(8, 0.15, MAT.blackiron), 0, 8.9, 0));
    for (let i = 0; i < 10; i++) { const a = (i + 0.5) / 10 * TAU; ch.add(at(cyl(0.05, 0.065, CR * 0.66, MAT.oldbone, 6), Math.cos(a) * CR * 0.97, 0, Math.sin(a) * CR * 0.97, PI / 2, -a, 0)); ch.add(at(ball(0.085, MAT.oldbone, 1), Math.cos(a - PI / 10) * CR, 0, Math.sin(a - PI / 10) * CR)); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU, c = Math.cos(a), s = Math.sin(a);
      ch.add(at(cyl(0.04, 0.055, CR, MAT.oldbone, 6), c * CR / 2, 0.02, s * CR / 2, 0, -a, PI / 2)); ch.add(rope([[c * CR, 0.05, s * CR], [c * CR * 0.4, 0.75, s * CR * 0.4], [0, 0.95, 0]], 0.022, MAT.blackiron, 4));
      ch.add(at(skull(0.19), c * CR, 0.42, s * CR, 0, PI / 2 - a, 0)); candles(ch, cf, c * CR, 0.42, s * CR, 1, i + 3, 2.4);
      const a2 = a + TAU / 10; ch.add(at(spike(0.045, 0.5, MAT.oldbone, 5), Math.cos(a2) * CR, -0.05, Math.sin(a2) * CR, PI, 0, 0)); ch.add(at(skull(0.13, MAT.oldbone), Math.cos(a2) * CR * 0.55, -0.1, Math.sin(a2) * CR * 0.55, 0, PI / 2 - a2, 0)); }
    ch.add(at(blob(0.3, 0.36, 0.3, MAT.oldbone, { detail: 1 }), 0, 0, 0)); ch.add(at(spike(0.09, 1.1, MAT.bone, 6), 0, -0.2, 0, PI, 0, 0));
    bake(ch); for (const m of ch.children) if (m.isMesh) { own(m.geometry); m.castShadow = false; }
    const chFl = flameSet(cf, U, 1.1); own2(chFl); ch.add(chFl);
    const chPivot = new THREE.Group(); chPivot.position.set(7.5, 18.9, -17.4); ch.position.y = -14.9; chPivot.add(ch); scenery.add(chPivot);
    life.push((dt, t) => { chPivot.rotation.z = Math.sin(t * 0.55) * 0.012; chPivot.rotation.x = Math.sin(t * 0.43 + 1) * 0.01; ch.rotation.y = Math.sin(t * 0.2) * 0.15; });
    // the fresh kill: a bleeding heart drops at S.drop and beats until someone takes it
    const hg = new THREE.Group();
    hg.add(blob(0.42, 0.5, 0.36, MAT.flesh, { detail: 2, deform(p, u) { if (u.y < 0) { const k = 1 + u.y * 0.55; p.x *= k; p.z *= k; p.x += u.y * 0.08; } else { p.y += 0.13 * Math.abs(u.x) * u.y - 0.1 * Math.exp(-u.x * u.x * 18) * u.y; } },
      paint(c, p) { c.multiplyScalar(0.75 + 0.5 * vn(p.x * 6, p.y * 6 + p.z * 4, 3)); } }));
    hg.add(at(cyl(0.085, 0.11, 0.34, MAT.gut, 7), -0.08, 0.52, 0, 0, 0, 0.25)); hg.add(at(cyl(0.06, 0.075, 0.26, MAT.flesh, 6), 0.16, 0.5, 0.03, 0, 0, -0.5)); hg.add(at(cyl(0.045, 0.05, 0.2, MAT.gut, 6), 0.02, 0.5, -0.12, -0.4, 0, 0));
    hg.add(rope([[-0.2, 0.3, 0.3], [-0.05, 0.05, 0.36], [0.1, -0.25, 0.22]], 0.022, MAT.blood)); hg.add(rope([[0.25, 0.25, 0.22], [0.2, 0, 0.3], [0.02, -0.3, 0.2]], 0.018, MAT.blood));
    bake(hg); for (const m of hg.children) if (m.isMesh) { own(m.geometry); m.castShadow = true; }
    const heart = new THREE.Group(); heart.add(hg); heart.visible = false; root.add(heart);
    const pool = new THREE.Mesh(own(new THREE.CircleGeometry(1, 28)), MAT.blood); pool.rotation.x = -PI / 2; pool.visible = false; pool.receiveShadow = true; root.add(pool);
    const markMat = own(new THREE.MeshBasicMaterial({ color: 0xe6d9b8, transparent: true, opacity: 0.6, depthWrite: false, fog: false, toneMapped: false }));
    const mark = new THREE.Mesh(own(new THREE.RingGeometry(0.93, 1, 48)), markMat); mark.rotation.x = -PI / 2; mark.visible = false; mark.renderOrder = 2; root.add(mark);
    let dropT = -1, gone = 1;
    life.push((dt, t, S) => {
      const d = S ? S.drop : null;
      if (d) { if (dropT < 0) { dropT = 0; gone = 0; } dropT += dt; heart.position.x = pool.position.x = mark.position.x = d.x - W / 2; heart.position.z = pool.position.z = mark.position.z = H / 2 - d.y; }
      else if (dropT >= 0) { gone += dt * 6; if (gone >= 1) { dropT = -1; heart.visible = pool.visible = mark.visible = false; } }
      if (dropT < 0) return;
      const fall = sat(dropT / 0.55), land = dropT - 0.55, bt = Math.max(0, land) * 1.25 * TAU, beat = Math.pow(Math.max(0, Math.sin(bt)), 8) + 0.6 * Math.pow(Math.max(0, Math.sin(bt - 0.9)), 8);
      const sq = land > 0 ? Math.exp(-land * 7) * Math.cos(land * 22) * 0.38 : 0, sc = (1 + 0.09 * beat) * (1 - sat(gone)) * 1.25;
      heart.visible = true; heart.position.y = 0.48 + (1 - fall * fall) * 11 - (land > 0 ? 0.1 * (1 - Math.exp(-land * 7)) : 0); heart.scale.set(sc * (1 + sq * 0.5), sc * (1 - sq), sc * (1 + sq * 0.5)); heart.rotation.z = 0.25; heart.rotation.y = 0.5;
      pool.visible = land > 0; pool.position.y = 0.02; pool.scale.setScalar(0.25 + 0.95 * (1 - Math.exp(-Math.max(0, land) * 0.9)));
      mark.visible = land > 0 && gone < 0.2; mark.position.y = 0.03; mark.scale.setScalar(1.35 + 0.12 * Math.sin(t * 4)); markMat.opacity = 0.55 * sm(0, 0.3, land);
    });
  }

  function buildAshfall() {
    const S1 = addStack(-11.4, -9.2, -0.7, 2.6, 15), S2 = addStack(11.6, -7.2, -1.2, 2.4, 15), S3 = addStack(-12.8, 2, -2.6, 2.3, 13), S4 = addStack(12.4, 4, -2.2, 2.5, 13), S5 = addStack(-11, 10.5, -1.1, 1.9, 14), S6 = addStack(11.2, 11.5, -1.5, 1.8, 14);
    const F1 = addStack(-16.5, -18.5, -4.2, 3.4, 11), F2 = addStack(15, -20.5, -3.4, 3, 11), F3 = addStack(-20, -5, -6, 3.2, 9), F4 = addStack(20, -1, -6.6, 3.4, 9), F5 = addStack(-18.5, 10, -5.4, 2.6, 9), F6 = addStack(19, 13, -5.8, 2.6, 9), F7 = addStack(-8.6, -19.6, -1.6, 2.3, 13), F8 = addStack(8.8, -20.6, -2.6, 2.5, 12);
    // charred trees on the rim and the stacks
    let n = 0; for (const [k, h] of [[0.03, 4.6], [0.1, 3.4], [0.18, 5.2], [0.255, 3.8], [0.325, 4.4], [0.53, 5.0], [0.6, 3.6], [0.685, 4.8], [0.76, 3.4], [0.83, 4.6]]) { const p = rimPoint(k, 0.6); deadTree(P, p[0], -0.2, p[1], h, 300 + n++); }
    deadTree(P, S1[0], S1[1], S1[2], 6.4, 311, 1.3); deadTree(P, S1[0] + 1.3, S1[1], S1[2] + 0.9, 3.6, 312); deadTree(P, S2[0], S2[1], S2[2], 5.8, 313, 1.2); deadTree(P, S3[0], S3[1], S3[2], 6.6, 314, 1.3); deadTree(P, S4[0], S4[1], S4[2], 6.0, 315, 1.2);
    deadTree(P, S5[0], S5[1], S5[2], 4.6, 316); deadTree(P, S6[0], S6[1], S6[2], 5.2, 317); deadTree(P, F1[0] - 1, F1[1], F1[2], 7.5, 318, 1.5); deadTree(P, F2[0] + 0.8, F2[1], F2[2], 7, 319, 1.5); deadTree(P, F7[0] - 0.7, F7[1], F7[2] - 0.4, 6.4, 320, 1.3); deadTree(P, F8[0] + 0.9, F8[1], F8[2] - 0.5, 5.6, 321, 1.2);
    // distant fires on the low stacks: charred logs, a dull bed of embers, flame
    const fire = (t, dx, dz, s) => { const x = t[0] + dx, y = t[1], z = t[2] + dz; for (let i = 0; i < 4; i++) P.add(at(cyl(0.1 * s, 0.13 * s, 1.5 * s, M_.char, 6), x, y + 0.18 * s, z, PI / 2 - 0.25, i * PI / 4, 0)); P.add(at(cyl(0.6 * s, 0.75 * s, 0.07, M_.ember, 10), x, y + 0.04, z));
      fires.push([x, y + 0.1, z, 1.0 * s, 2.0 * s], [x + 0.25 * s, y + 0.1, z + 0.1, 0.6 * s, 1.3 * s], [x - 0.22 * s, y + 0.1, z - 0.12, 0.55 * s, 1.1 * s]); };
    fire(F1, 1.2, 0.6, 1.5); fire(F2, -1.0, 0.4, 1.4); fire(F3, 0, 0, 1.7); fire(F4, 0.3, 0, 1.7); fire(F5, 0, 0.3, 1.4); fire(F6, 0, 0, 1.4); fire(F8, -0.5, 0.5, 1.2); fire(F7, 0.7, 0.6, 1.0); fire(S3, 0.9, 0.9, 0.8); fire(S4, -1.0, 0.8, 0.8);
    // ash drifts and fallen trunks
    const r = rng(71);
    for (const [k, a] of [[0.14, 0.4], [0.29, 1.2], [0.64, 2.2], [0.8, 0.2]]) { const p = rimPoint(k, 0.8); P.add(at(cyl(0.13, 0.17, 1.9, M_.char, 7), p[0], 0.02, p[1], PI / 2, a, 0)); }
    const ash = weather('ash', U); own2(ash); scenery.add(ash);
  }

  // ---- update -----------------------------------------------------------------------------------------------------------
  let time = 0;
  function update(st) {
    const dt = st && st.dt > 0 ? Math.min(st.dt, 0.1) : 0, S = st ? st.S : null;
    time = st && st.t !== undefined ? st.t : time + dt; U.time.value = time;
    if (S && S.own) for (let i = 0; i < N; i++) if (S.own[i] !== target[i]) setOwner(i, S.own[i], true);
    if (nActive) {
      for (let k = nActive - 1; k >= 0; k--) {
        const i = active[k], t = flipT[i] + dt; flipT[i] = t;
        if (t >= FLIP_T) { endFlip(i); active[k] = active[--nActive]; continue; }
        const q = t / FLIP_T, turn = sm(0.12, 0.8, q), drop = -0.16 * sm(0, 0.15, q) * (1 - sm(0.78, 1, q)) - 0.44 * Math.sin(PI * turn) + 0.03 * Math.sin(PI * sat((q - 0.85) / 0.15));
        place(i, drop, flipDir[i] * PI * turn);
      }
      slabs.instanceMatrix.needsUpdate = true; infoAttr.needsUpdate = true;
    }
    if (lineDirty) rebuildLine();
    U.deploy.value += ((deploySide >= 0 ? 1 : 0) - U.deploy.value) * Math.min(1, dt * 9 + (dt ? 0 : 1));
    for (let i = 0; i < life.length; i++) life[i](dt, time, S);
  }
  function dispose() { for (const d of disposables) if (d && d.dispose) d.dispose(); if (root.parent) root.parent.remove(root); }

  rebuildLine(); update({ t: 0, dt: 0 });
  const arena = { id: arenaId, name: ARENAS[arenaId].name, mood };
  return { root, setOwner, update, showDeploy, rockMesh, mood, arena, slabY: CY, dispose };
}
