// HEARTQUAKE giants: the six colossal players, their hands on the field and the heart in its rib cage.
// =====================================================================================================================
//   buildGiant(id, ctx) -> { root, update(st), wrath(i), flinch(i), die(k), heads, height, width }
//     ctx: { team, gore, twin: otherGiantId (one body, two heads: head 0 = id on its own left, head 1 = twin),
//            tilt: radians the chin is lifted (default 0.3: he looks down his nose at the field, so the face reads from the
//            steep game camera) }
//     root: origin on the ground under the middle of the chest, FACING +Z (toward the field). About 9 wide, 7 tall
//       (antlers and chimneys reach higher). Stand it GIANT_BACK paces behind the end line of the field.
//     update(st): st = { t, dt, look: {x, y, z} WORLD point the eyes follow (omit: he scans the field), hp: heart health
//       0..1 (he breathes harder and rages as it falls), hands: hands alive 2 | 1 | 0, lead: -1..1 (winning: grins more),
//       mood: optional override 'menace' | 'grin' | 'rage' | 'pain' | 'despair' }.
//     wrath(i) roar (2 s). flinch(i) recoil in pain when a hand or the heart is hit (0.9 s). i = head index (twin), omit = all.
//     die(k): k 0..1: despair, then collapse; he stays slumped at k = 1.
//   buildHand(id, ctx) -> actor (radius 1.15): the forearm bursts out of the ground, the hand guards. update(st) reads
//     st.attack / st.attackDur (one move per giant, see handText), st.hurt, st.frozen, st.stunned, st.u.hp / st.u.max for
//     the damage states (whole, wounded, mangled). death(k, st): fingers curl, the hand is severed and the stump gushes.
//     actor.muzzle: THREE.Object3D at the place the shot leaves (read its world position for projectiles).
//   buildHeart(id, ctx) -> actor (radius 1.25): update(st) reads st.hands (2 | 1 | 0: ribs closed, half open, open; if it
//     is missing it is counted from st.S), st.u.hp / st.u.max (beat rate), st.attack (the pulse), st.hurt.
//     death(k, st): torn out and bursts. actor.beat = 0..1 pulse right now (for sound and light), actor.bpm.
//   Gore off: blood becomes ash and embers, nothing is severed (the hand withers and sinks, the heart turns to cinder).
// =====================================================================================================================
import * as THREE from '../../vendor/three.min.js';
import { clamp, sat, lerp, smooth, remap, hash, rng, EASE, spring, MAT, teamHex, at, grp, box, cyl, taper, lathe, spike, strap,
  rivets, studs, rope, chain, strip, bake, ownPaint, Rig, surfaceFx, flingPart, flightPart } from './kit.js';
import { GIANTS } from '../sim/data.js';

const PI = Math.PI, TAU = PI * 2;
export const GIANT_BACK = 3;            // paces from the giant's root to the end line of the field in front of him
export const GIANT_IDS = ['vulkar', 'thalgrim', 'rotwald', 'ironmaw', 'noxgar', 'skarn'];

// =====================================================================================================================
// 1. Sculpting: an ellipsoid pushed about by a function, with colour, roughness, metal and glow painted per vertex
// =====================================================================================================================
const NOISE = new THREE.SimplexNoise({ random: rng(11) });
const n3 = (x, y, z) => NOISE.noise3d(x, y, z);
const fbm = (x, y, z) => n3(x, y, z) * 0.6 + n3(x * 2.3 + 7, y * 2.3, z * 2.3) * 0.28 + n3(x * 5.1, y * 5.1 + 3, z * 5.1) * 0.12;
const h3 = (x, y, z, k) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + k * 19.19) * 43758.5453; return s - Math.floor(s); };
const W = { f1: 0, f2: 0, id: 0, key: 0, px: 0, py: 0, pz: 0 };
function worley(x, y, z) {                                             // cells in space: distance to the nearest two centres
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let f1 = 9, f2 = 9, id = 0, key = 0, px = 0, py = 0, pz = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const cx = xi + a, cy = yi + b, cz = zi + c, dx = cx + h3(cx, cy, cz, 1) - x, dy = cy + h3(cx, cy, cz, 2) - y, dz = cz + h3(cx, cy, cz, 3) - z, d = dx * dx + dy * dy + dz * dz;
    if (d < f1) { f2 = f1; f1 = d; id = h3(cx, cy, cz, 4); key = (cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791); px = dx + x; py = dy + y; pz = dz + z; } else if (d < f2) f2 = d;
  }
  W.f1 = Math.sqrt(f1); W.f2 = Math.sqrt(f2); W.id = id; W.key = key; W.px = px; W.py = py; W.pz = pz; return W;
}
const gs = (u, x, y, z, r) => { const dx = u.x - x, dy = u.y - y, dz = u.z - z; return Math.exp(-(dx * dx + dy * dy + dz * dz) / (r * r)); };
const C = hex => new THREE.Color(hex);
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _v2 = new THREE.Vector2();
const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);
const icoCache = {};
function ico(d) {
  if (!icoCache[d]) { const g = new THREE.IcosahedronGeometry(1, d); g.deleteAttribute('uv'); g.deleteAttribute('normal'); icoCache[d] = THREE.mergeVertices(g, 1e-4); }
  return icoCache[d];
}
const SS = { c: new THREE.Color(), rough: 1, metal: 0, glow: 0, keep: true };
// sculpt(rx, ry, rz, mat, detail, fn(p, u, s), o): detail 3 | 5 | 7 | 11 | 15 (320 .. 5120 triangles). fn moves the point p
// (u = its direction on the unit sphere) and may edit s.c (colour), s.rough, s.metal, s.glow, s.keep (false: cut away).
// o.flat: hard facets. o.flip: turned inside out (the lining of a hood).
function sculpt(rx, ry, rz, mat, detail, fn, o = {}) {
  const src = ico(detail), sp = src.attributes.position, n = sp.count, P = mat.userData.paint;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), pbr = new Float32Array(n * 3); let keep = null;
  for (let i = 0; i < n; i++) {
    _u.fromBufferAttribute(sp, i); _v.set(_u.x * rx, _u.y * ry, _u.z * rz);
    SS.c.copy(P.c); SS.rough = P.r; SS.metal = P.m; SS.glow = P.e; SS.keep = true;
    if (fn) fn(_v, _u, SS);
    pos[i * 3] = _v.x; pos[i * 3 + 1] = _v.y; pos[i * 3 + 2] = _v.z;
    col[i * 3] = SS.c.r; col[i * 3 + 1] = SS.c.g; col[i * 3 + 2] = SS.c.b;
    pbr[i * 3] = SS.rough; pbr[i * 3 + 1] = SS.metal; pbr[i * 3 + 2] = SS.glow;
    if (!SS.keep) { if (!keep) keep = new Uint8Array(n).fill(1); keep[i] = 0; }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
  const a = src.index.array, idx = [];
  for (let i = 0; i < a.length; i += 3) if (!keep || (keep[a[i]] && keep[a[i + 1]] && keep[a[i + 2]])) { if (o.flip) idx.push(a[i + 2], a[i + 1], a[i]); else idx.push(a[i], a[i + 1], a[i + 2]); }
  g.setIndex(idx);
  if (o.flat) g = g.toNonIndexed();
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}
// A sculpted limb from a to b: fn works in the limb's own space (it hangs down -Y from the origin, length len).
function limb(a, b, r0, r1, mat, detail, fn, o) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  const m = sculpt(1, 1, 1, mat, detail, (p, u, s) => {
    const k = sat(0.5 - u.y * 0.5), r = lerp(r0, r1, k), rr = Math.sqrt(Math.max(0, 1 - u.y * u.y));
    p.set(u.x / (rr || 1) * r * Math.min(1, rr * 2.2), -k * len - (u.y < -0.8 ? (-(u.y + 0.8) / 0.2) * r1 * 0.5 : 0) + (u.y > 0.8 ? ((u.y - 0.8) / 0.2) * r0 * 0.5 : 0), u.z / (rr || 1) * r * Math.min(1, rr * 2.2));
    if (fn) fn(p, u, s, k);
  }, o);
  m.position.set(a[0], a[1], a[2]); m.quaternion.setFromUnitVectors(DOWN, _v.set(dx, dy, dz).normalize());
  return m;
}
// Plain tapered branch from a to b (antlers, roots, pipes).
function stick(a, b, r0, r1, mat, seg = 7) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  const m = taper(len, r0, r1, mat, { seg, rings: 2 });
  m.position.set(a[0], a[1], a[2]); m.quaternion.setFromUnitVectors(DOWN, _v.set(dx, dy, dz).normalize());
  return m;
}
// A row of teeth round the front of an ellipse (rx, rz) at height y. dir +1 = lower teeth (pointing up), -1 = upper.
// o: { n, arc, w, h, d, mat, jitter, missing: [i...], point: 0..1 (0 slab, 1 fang), lean, seed, big: {i: scale} }
function teeth(rx, rz, y, dir, o) {
  const g = new THREE.Group(), r = rng(o.seed ?? 5), n = o.n ?? 10, arc = o.arc ?? 2.2;
  for (let i = 0; i < n; i++) {
    const a = -arc / 2 + arc * (i + 0.5) / n, j = o.jitter ?? 0.15, sc = (o.big && o.big[i]) || 1, hh = (o.h ?? 0.3) * (1 + (r() - 0.5) * j * 2) * sc, ww = (o.w ?? 0.2) * (1 + (r() - 0.5) * j) * Math.min(sc, 1.5);
    const tilt = (r() - 0.5) * j * 0.9, tw = (r() - 0.5) * j;
    if (o.missing && o.missing.includes(i)) continue;
    let t;
    if ((o.point ?? 0) > 0.5) { t = spike(ww * 0.55, hh, o.mat, 5); t.scale.z = (o.d ?? 0.16) / ww; if (dir < 0) t.rotation.x = PI; }
    else { t = box(ww, hh, o.d ?? 0.16, o.mat, Math.min(ww, hh) * 0.22); t.position.y = dir * hh * 0.5; }
    const h = new THREE.Group(); h.add(t); h.position.set(Math.sin(a) * rx, y, Math.cos(a) * rz); h.rotation.set((o.lean ?? 0) * dir, a + tw, tilt); g.add(h);
  }
  return g;
}

// Soft round puffs (smoke, steam): one draw call, positions written from time alone, nothing allocated per frame.
const PUFF_VS = 'attribute vec2 ps; varying float vA; uniform float uH; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = ps.x * projectionMatrix[1][1] * uH * 0.5 / max(0.1, -mv.z); vA = ps.y; }';
const PUFF_FS = 'uniform vec3 uColor; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(1.0, 0.0, dot(d, d) * 4.0); gl_FragColor = vec4(uColor, a * a * vA); }';
function makePuffs(n, hex, o = {}) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), ps = new Float32Array(n * 2);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('ps', new THREE.BufferAttribute(ps, 2));
  const m = new THREE.ShaderMaterial({ vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false, uniforms: { uColor: { value: C(hex) }, uH: { value: 800 } }, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.userData.keep = true;
  pts.onBeforeRender = r => { r.getDrawingBufferSize(_v2); m.uniforms.uH.value = _v2.y; };
  const rise = o.rise ?? 2.4, s0 = o.s0 ?? 0.35, s1 = o.s1 ?? 1.3, rate = o.rate ?? 0.22, drift = o.drift ?? 0.5, alpha = o.alpha ?? 0.4;
  // set(t, power): power 0..1+ scales how thick it is; origin(i, out) optional per-puff start point
  pts.userData.set = (t, power = 1) => {
    for (let i = 0; i < n; i++) {
      const ph = (t * rate * (0.8 + 0.4 * hash(i + 3)) + hash(i)) % 1, sx = hash(i * 7 + 1) - 0.5, sz = hash(i * 13 + 2) - 0.5, o0 = o.origins ? o.origins[i % o.origins.length] : null;
      pos[i * 3] = (o0 ? o0[0] : 0) + sx * 0.2 + (sx + 0.6 * Math.sin(t * 0.3 + i)) * drift * ph * ph; pos[i * 3 + 1] = (o0 ? o0[1] : 0) + rise * ph; pos[i * 3 + 2] = (o0 ? o0[2] : 0) + sz * 0.2 + (sz - 0.5) * drift * ph * ph;
      ps[i * 2] = lerp(s0, s1, ph) * (0.8 + 0.4 * hash(i + 9)); ps[i * 2 + 1] = alpha * Math.min(1, ph * 6) * (1 - ph) * (1 - ph) * power;
    }
    g.attributes.position.needsUpdate = true; g.attributes.ps.needsUpdate = true;
  };
  pts.userData.set(0, 1);
  return pts;
}

// =====================================================================================================================
// 2. Surfaces of the six giants (shared by head, body, arms, hand and ribs so a giant is one material all over)
// =====================================================================================================================
const K = {
  basalt: C(0x2b2a2e), basaltLit: C(0x45444a), basaltDeep: C(0x080707), lava: C(0xf03a06), lavaHot: C(0xff8a2a),
  drown: C(0x4d5c56), drownLivid: C(0x2b3342), drownPale: C(0x7c8b7f), drownDark: C(0x10161a), barnacle: C(0x9a9482),
  bark: C(0x2b241e), barkHi: C(0x463d33), barkDeep: C(0x0c0907), moss: C(0x38421f), heartwood: C(0x8a6c48),
  bone: C(0xb9b09c), boneStain: C(0x6e6351), boneDeep: C(0x1a1714), mail: C(0x2a2b30),
  glass: C(0x1c2a3c), glassHi: C(0x6f93b8), spark: C(0xbfe4ff),
  blood: C(0x5c0406), bloodDark: C(0x2a0304), ash: C(0x2b2a29),
};
// Break a sculpted mesh into hard plates along the cells of a Worley pattern: every triangle joins the cell under its
// middle, each plate is flattened toward its own plane, pulled in from its neighbours (a real gap you can see into) and
// set at its own height. o: { f: cells per pace, fy: cell stretch up and down (bark < 1), flat 0..1, gap 0..0.3,
// jit: height scatter, tone: light-dark scatter, sx: pattern offset }. Returns a new mesh (hard facets).
function plated(mesh, o = {}) {
  const g = mesh.geometry, ps = g.attributes.position, cs = g.attributes.color, bs = g.attributes.pbr, ix = g.index.array, nt = ix.length / 3, nv = ps.count;
  const f = o.f ?? 1.2, fy = (o.fy ?? 1) * f, sx = o.sx ?? 0, flat = o.flat ?? 0.5, gap = o.gap ?? 0.1, jit = o.jit ?? 0.1, tone = o.tone ?? 0.3;
  const cells = new Map(), tc = new Array(nt), vc = new Array(nv), A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3();
  const cell = () => { let c = cells.get(W.key); if (!c) { c = { n: new THREE.Vector3(), p: new THREE.Vector3(), w: 0, id: W.id, fx: W.px, fy: W.py, fz: W.pz }; cells.set(W.key, c); } return c; };
  for (let i = 0; i < nv; i++) { worley(ps.getX(i) * f + sx, ps.getY(i) * fy, ps.getZ(i) * f); vc[i] = cell(); }
  for (let t = 0; t < nt; t++) {
    A.fromBufferAttribute(ps, ix[t * 3]); B.fromBufferAttribute(ps, ix[t * 3 + 1]); D.fromBufferAttribute(ps, ix[t * 3 + 2]);
    const cx = (A.x + B.x + D.x) / 3, cy = (A.y + B.y + D.y) / 3, cz = (A.z + B.z + D.z) / 3;
    worley(cx * f + sx, cy * fy, cz * f); const c = cell();
    N.subVectors(B, A).cross(D.sub(A)); const w = N.length() + 1e-9;
    c.n.add(N); c.p.x += cx * w; c.p.y += cy * w; c.p.z += cz * w; c.w += w; tc[t] = c;
  }
  for (const c of cells.values()) if (c.w) { c.n.normalize(); c.p.multiplyScalar(1 / c.w); }
  const pos = new Float32Array(nt * 9), col = new Float32Array(nt * 9), pbr = new Float32Array(nt * 9);
  for (let t = 0; t < nt; t++) {
    const c = tc[t], lift = c.id * jit, tn = 1 + (c.id - 0.5) * tone;
    for (let k = 0; k < 3; k++) {
      const i = ix[t * 3 + k], o9 = t * 9 + k * 3, c2 = vc[i]; A.fromBufferAttribute(ps, i);
      if (c2 !== c) {                                                 // a point over the border: slide it back onto the line between the two plates
        const qx = A.x * f + sx, qy = A.y * fy, qz = A.z * f, ax = c.fx - qx, ay = c.fy - qy, az = c.fz - qz, bx = qx - c2.fx, by = qy - c2.fy, bz = qz - c2.fz;
        const a2 = ax * ax + ay * ay + az * az, b2 = bx * bx + by * by + bz * bz, cc = bx * ax + by * ay + bz * az, sl = clamp((a2 - b2) / (2 * (a2 + cc) || 1), 0, 1);
        let mx = sl * ax / f, my = sl * ay / fy, mz = sl * az / f; const dn = mx * c.n.x + my * c.n.y + mz * c.n.z; A.x += mx - dn * c.n.x; A.y += my - dn * c.n.y; A.z += mz - dn * c.n.z;
      }
      const dist = (A.x - c.p.x) * c.n.x + (A.y - c.p.y) * c.n.y + (A.z - c.p.z) * c.n.z;
      A.addScaledVector(c.n, -dist * (dist < 0 ? flat : flat * 0.25) + lift); A.lerp(B.copy(c.p).addScaledVector(c.n, lift), gap);
      pos[o9] = A.x; pos[o9 + 1] = A.y; pos[o9 + 2] = A.z;
      col[o9] = cs.getX(i) * tn; col[o9 + 1] = cs.getY(i) * tn; col[o9 + 2] = cs.getZ(i) * tn;
      pbr[o9] = bs.getX(i); pbr[o9 + 1] = bs.getY(i); pbr[o9 + 2] = bs.getZ(i);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
  out.computeVertexNormals();
  const m = new THREE.Mesh(out, mesh.material); m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale);
  return m;
}
// Vulkar: basalt. `rock` colours the plates; `magma` colours the body under them, which shows only down the gaps.
function rock(p, u, s) {
  const n = fbm(p.x * 0.5, p.y * 0.5, p.z * 0.5);
  s.c.copy(K.basalt).lerp(K.basaltLit, sat(u.y * 0.7 + 0.3 + n * 0.5) * 0.8); s.rough = 0.82;
}
function magma(p, u, s, glow = 1, rare = 0.5) {                         // glow only where a slow noise says so: rare and deep
  const hot = glow * smooth(remap(n3(p.x * 0.32 + 4, p.y * 0.32, p.z * 0.32), rare, rare + 0.3));
  s.c.copy(K.basaltDeep); s.rough = 1;
  if (hot > 0.01) { s.c.lerp(K.lava, hot); s.glow = hot * 0.6; }
}
// A plated mass: hard plates over a darker body that shows down the gaps. shape(p, u, s, isCore) forms it.
// o: plated() options plus skin(p, u, s) / under(p, u, s) painters (default basalt over magma), in (core inset), glow, rare.
function shellOf(rx, ry, rz, detail, shape, o = {}) {
  const skin = o.skin || rock, under = o.under || ((p, u, s) => magma(p, u, s, o.glow ?? 1, o.rare ?? 0.5));
  const shell = plated(sculpt(rx, ry, rz, MAT.stone, detail, (p, u, s) => { skin(p, u, s); if (shape) shape(p, u, s, false); }), o);
  const core = sculpt(rx, ry, rz, MAT.stone, Math.max(3, detail > 7 ? 7 : 5), (p, u, s) => { if (shape) shape(p, u, s, true); p.addScaledVector(u, -(o.in ?? 0.1)); under(p, u, s); if (o.core) o.core(p, u, s); });
  return grp(shell, core);
}
const crag = shellOf;
function shellLimb(a, b, r0, r1, detail, o = {}) {
  const skin = o.skin || rock, under = o.under || ((p, u, s) => magma(p, u, s, o.glow ?? 1, o.rare ?? 0.5));
  const shell = plated(limb(a, b, r0, r1, MAT.stone, detail, (p, u, s, k) => { skin(p, u, s); if (o.shape) o.shape(p, u, s, k); }), o);
  const core = limb(a, b, r0 - (o.in ?? 0.1), r1 - (o.in ?? 0.1), MAT.stone, 5, (p, u, s) => under(p, u, s));
  return grp(shell, core);
}
const cragLimb = shellLimb;
// Rotwald: bark in long plates, moss where rain would sit.
function barkSkin(p, u, s) {
  const n = fbm(p.x * 0.8, p.y * 0.25, p.z * 0.8); s.c.copy(K.bark).lerp(K.barkHi, sat(0.45 + n)); s.rough = 0.95;
  const m = sat((u.y - 0.55) * 2.2 + n3(p.x * 0.5 + 9, p.y * 0.5, p.z * 0.5) * 0.5); if (m > 0) s.c.lerp(K.moss, m * 0.6);
}
function barkUnder(p, u, s) { s.c.copy(K.barkDeep); s.rough = 1; }
const BARK = { skin: barkSkin, under: barkUnder, f: 1.5, fy: 0.26, flat: 0.3, gap: 0.07, jit: 0.16, tone: 0.22, in: 0.12 };
// Thalgrim: drowned flesh, livid and wet.
function drowned(p, u, s) {
  const n = fbm(p.x * 0.45 + 3, p.y * 0.45, p.z * 0.45), m = n3(p.x * 1.1, p.y * 1.1 + 5, p.z * 1.1), v = 1 - smooth(Math.abs(n3(p.x * 0.9 + 8, p.y * 0.9, p.z * 0.9)) / 0.16);
  s.c.copy(K.drown).lerp(K.drownLivid, smooth(remap(n, -0.25, 0.45)) * 0.8).lerp(K.drownPale, sat(m * 0.7) * 0.4).lerp(K.drownDark, v * 0.4); s.rough = 0.24 + 0.1 * m;
}
// Noxgar: old bone.
function boneSkin(p, u, s, dirt = 0) {
  const n = fbm(p.x * 0.7, p.y * 0.7, p.z * 0.7); s.c.copy(K.bone).lerp(K.boneStain, sat(0.2 + n * 0.5 + dirt)); s.rough = 0.6;
}
// Skarn: fused storm-glass, near black, with a cold light far down in a few seams.
function glassSkin(p, u, s) { const n = fbm(p.x * 0.5, p.y * 0.5, p.z * 0.5); s.c.setRGB(0.012, 0.02, 0.035).lerp(K.glass, sat(0.3 + n * 0.6)); s.rough = 0.16; s.metal = 0.35; }
function glassUnder(p, u, s) {
  const hot = smooth(remap(n3(p.x * 0.4 + 2, p.y * 0.4, p.z * 0.4), 0.45, 0.8)); s.c.setRGB(0.004, 0.006, 0.012); s.rough = 1;
  if (hot > 0.01) { s.c.lerp(K.spark, hot * 0.6); s.glow = hot * 0.45; }
}
const GLASS = { skin: glassSkin, under: glassUnder, f: 1.1, flat: 0.7, gap: 0.05, jit: 0.22, tone: 0.5 };
// Merge loose meshes into one mesh of a material that bake() must not touch (glass, water).
function fuse(objs, mat) {
  const holder = grp(...objs), list = []; holder.updateMatrixWorld(true);
  holder.traverse(o => { if (!o.isMesh) return; let g = o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    if (g.index) g = g.toNonIndexed(); g.applyMatrix4(o.matrixWorld);
    if (!g.attributes.color) { const n = g.attributes.position.count, c = new Float32Array(n * 3), pc = o.material.userData.paint ? o.material.userData.paint.c : o.material.color; for (let i = 0; i < n; i++) { c[i * 3] = pc.r; c[i * 3 + 1] = pc.g; c[i * 3 + 2] = pc.b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    list.push(g); });
  const m = new THREE.Mesh(THREE.mergeGeometries(list, false), mat); m.userData.keep = true; m.castShadow = true; return m;
}
// The shapes every skull shares. Returns how deep in a socket this point is (for painting).
function skullShape(p, u) {
  const front = sat(u.z * 1.4), low = smooth(remap(-u.y, 0, 0.65));
  p.x *= 1 - 0.3 * low * front; p.z -= 0.16 * sat(-u.z) * sat(0.4 - u.y); p.y += 0.1 * sat(u.y) * sat(-u.z + 0.5);
  p.addScaledVector(u, -0.13 * (gs(u, 0.86, 0, 0.5, 0.3) + gs(u, -0.86, 0, 0.5, 0.3)) + 0.11 * (gs(u, 0.33, 0.36, 0.87, 0.17) + gs(u, -0.33, 0.36, 0.87, 0.17))
    + 0.12 * (gs(u, 0.62, -0.17, 0.77, 0.15) + gs(u, -0.62, -0.17, 0.77, 0.15)) + 0.08 * gs(u, 0, -0.5, 0.86, 0.3));
  const so = gs(u, 0.37, 0.1, 0.92, 0.19) + gs(u, -0.37, 0.1, 0.92, 0.19), dx = u.x / 0.085, dy = (u.y + 0.23) / 0.15, na = u.z > 0 ? Math.exp(-(dx * dx + dy * dy)) : 0;
  p.addScaledVector(u, -0.46 * so - 0.34 * na);
  return so + na;
}
// A drifting scrolling streak texture for falling water (no DOM, so it also loads under node).
function streakTex() {
  const w = 32, h = 64, d = new Uint8Array(w * h * 4);
  for (let x = 0; x < w; x++) { const col = 0.35 + 0.65 * hash(x * 3.1), ph = hash(x * 7.7) * h, len = 10 + hash(x * 1.3) * 30;
    for (let y = 0; y < h; y++) { const k = ((y + ph) % h) / len, v = k < 1 ? col * (0.5 + 0.5 * Math.cos(k * PI)) : col * 0.25, i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = Math.round(255 * sat(v * Math.sin(PI * (x + 0.5) / w) ** 0.6)); d[i + 3] = 255; } }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

// =====================================================================================================================
// 3. The giant: body, one or two heads, and the life in them
// =====================================================================================================================
function eyeball(r, o = {}) {                                          // looks along +Z
  const white = C(o.white ?? 0x8f8a7c), iris = C(o.iris ?? 0x5a4a2a), pupil = C(0x050505), ir = o.ir ?? 0.5, pr = o.pr ?? 0.22;
  return sculpt(r, r, r, MAT.of(o.white ?? 0x8f8a7c, o.rough ?? 0.25), 5, (p, u, s) => {
    const a = Math.acos(clamp(u.z, -1, 1));
    if (a < pr) s.c.copy(pupil); else if (a < ir) { s.c.copy(iris).multiplyScalar(0.75 + 0.5 * sat((a - pr) / (ir - pr))); s.glow = o.glow ?? 0; }
    else { s.c.copy(white).multiplyScalar(1 - 0.35 * sat((a - ir) * 0.9)); if (o.veins) s.c.lerp(K.blood, 0.35 * sat(n3(u.x * 6, u.y * 6, u.z * 6))); }
  });
}
function lidDome(r, mat) {                                              // upper lid: a half shell, hinge on X
  const g = new THREE.SphereGeometry(r, 12, 5, 0, TAU, 0, PI / 2); g.deleteAttribute('uv');
  return new THREE.Mesh(g, mat);
}

function makeHead(G, hid, i, n) {
  const d = DEFS[hid], rig = G.rig, s = n > 1 ? 0.76 : 1, x = n > 1 ? (i ? -1.95 : 1.95) : 0, p = 'h' + i, sgn = n > 1 ? (i ? -1 : 1) : 0;
  const neck = rig.joint(p + 'neck', 'body', x, 3.75 - Math.abs(sgn) * 0.25, 0.15); neck.scale.setScalar(s);
  const head = rig.joint(p + 'head', neck, 0, d.headY, d.headZ ?? 0.45);
  const jaw = rig.joint(p + 'jaw', head, 0, d.hinge[0], d.hinge[1]);
  const H = { G, d, id: hid, i, sgn, neck, head, jaw, eye: [], lid: [], brow: [], scale: s, seed: 1 + i * 3.7 + GIANT_IDS.indexOf(hid),
    hx: x, hy: 3.75 + d.headY * s, hz: 0.15 + (d.headZ ?? 0.45) * s,
    jawA: 0.06, anger: 0.5, raise: 0, lidA: 0.25, yaw: 0, pitch: 0, roll: 0, ex: 0, ey: 0, roar: -1, pain: -1, blink: 0, nextBlink: 2 + i, lift: 0, power: 1, grin: 0, rage: 0,
    add(j, o, ...r) { return rig.add(typeof j === 'string' ? rig.j[p + j] : j, o, ...r); } };
  for (let k = 0; k < 2; k++) {
    const sd = k ? -1 : 1, e = d.eye;
    H.eye.push(rig.joint(p + 'eye' + k, head, e[0] * sd, e[1], e[2]));
    H.lid.push(rig.joint(p + 'lid' + k, head, e[0] * sd, e[1], e[2]));
    H.brow.push(rig.joint(p + 'brow' + k, head, d.brow[0] * sd, d.brow[1], d.brow[2]));
  }
  d.head(H);
  H.browY = H.brow[0].position.y; H.hy = 3.75 + (d.headY + (d.cy ?? 0)) * s;
  return H;
}

const FXST = { hurt: 9, t: 0, burning: false, frozen: false };
export function buildGiant(id, ctx = {}) {
  if (!DEFS[id]) id = 'vulkar';
  const rig = new Rig(), root = rig.root, gore = ctx.gore !== false, ids = ctx.twin && DEFS[ctx.twin] ? [id, ctx.twin] : [id];
  rig.joint('body', null, 0, 0, 0);
  rig.joint('sh0', 'body', 3.2, 3.3, 0); rig.joint('sh1', 'body', -3.2, 3.3, 0);
  const G = { id, rig, root, gore, team: ctx.team || 'foe', ticks: [], heads: [], twin: ids.length > 1, t: 0, dead: 0, tilt: ctx.tilt ?? 0.3 };
  DEFS[id].body(G);
  ids.forEach((hid, i) => G.heads.push(makeHead(G, hid, i, ids.length)));
  bake(root);
  const paint = ownPaint(root), J = rig.j;
  let hurt = 9;
  function life(st, t, dt, dead) {
    const hp = st.hp ?? 1, hands = st.hands ?? 2, stress = dead ? 0 : sat((1 - hp) * 0.75 + (2 - hands) * 0.2);
    let rise = 0, shake = 0;
    for (const H of G.heads) { headLife(H, st, t, dt, stress, dead); rise = Math.max(rise, H.lift); shake = Math.max(shake, H.rage); }
    const br = Math.sin(t * (0.95 + stress * 1.3)) * (1 - dead), heave = 1 + stress * 0.8;
    J.body.scale.set(1 + 0.006 * br * heave, 1 + 0.014 * br * heave, 1 + 0.02 * br * heave);
    J.body.position.y = rise * 0.35 - dead * 1.5; J.body.rotation.x = dead * 0.3 - rise * 0.05; J.body.rotation.z = dead * 0.07;
    for (let k = 0; k < 2; k++) { const sh = J['sh' + k]; sh.position.y = 3.3 + 0.07 * br * heave + rise * 0.3 - dead * 0.45; sh.rotation.z = (k ? 1 : -1) * (rise * 0.1 - dead * 0.16) + Math.sin(t * 37 + k) * 0.004 * shake; }
    hurt += dt; FXST.hurt = hurt; FXST.t = t; surfaceFx(paint, FXST, 0);
    for (let k = 0; k < G.ticks.length; k++) G.ticks[k](st, t, dt, dead);
  }
  const DST = { t: 0, dt: 0, mood: 'despair' };
  let lastK = 0;
  return {
    root, heads: G.heads, height: 7, width: 9, id,
    update(st) { G.t = st.t; life(st, st.t, Math.min(st.dt || 0.016, 0.05), 0); },
    wrath(i) { for (const H of G.heads) if (i == null || H.i === i) { H.roar = 0; H.pain = -1; } },
    flinch(i) { hurt = 0; for (const H of G.heads) if ((i == null || H.i === i) && H.roar < 0) H.pain = 0; },
    die(k) {
      k = sat(k); const dt = Math.max(0, k - lastK) * 3.2; lastK = k; G.t += dt; DST.t = G.t; DST.dt = dt;
      G.dead = k; life(DST, G.t, dt, EASE.bounce(remap(k, 0.24, 0.72)));
    },
  };
}

function headLife(H, st, t, dt, stress, dead) {
  const d = H.d, G = H.G, mood = st.mood, dk = G.dead;
  if (H.roar >= 0) { H.roar += dt; if (H.roar > 2) H.roar = -1; }
  if (H.pain >= 0) { H.pain += dt; if (H.pain > 0.9) H.pain = -1; }
  // ---- where he is looking (root space)
  let lx, ly, lz;
  if (st.look) { _w.set(st.look.x, st.look.y, st.look.z); G.root.worldToLocal(_w); lx = _w.x; ly = _w.y; lz = _w.z; }
  else { lx = Math.sin(t * 0.21 + H.seed) * 5.5; ly = 0; lz = 9 + Math.sin(t * 0.33 + H.seed * 2) * 4; }
  const ddx = lx - H.hx, ddz = Math.max(1, lz - H.hz), lookYaw = clamp(Math.atan2(ddx, ddz), -0.9, 0.9), lookPitch = clamp(Math.atan2(H.hy - ly, Math.hypot(ddx, ddz)), -0.5, 1);
  // ---- mood
  const P = d.laugh ? 6.5 : 11, ph = (t + H.seed * 2.9) % P, gdur = d.laugh ? 3.2 : 2.6;
  let grin = mood === 'grin' ? 1 : mood ? 0 : smooth(remap(ph, 0, 0.5)) * (1 - smooth(remap(ph, gdur - 0.5, gdur))) * (1 - stress * 0.85) * sat(1 + (st.lead ?? 0));
  let rage = mood === 'rage' ? 1 : mood ? 0 : smooth(remap(stress, 0.4, 0.95));
  const despair = mood === 'despair' ? 1 : 0;
  let jawT = (d.jaw0 ?? 0.05) + grin * 0.32 + rage * (0.3 + 0.08 * Math.sin(t * 23 + H.seed)), angerT = 0.5 - grin * 0.35 + rage * 0.5, raiseT = grin * 0.5, lidT = 0.22 + grin * 0.25 - rage * 0.15;
  let pitch = -G.tilt + lookPitch * 0.22 + rage * 0.12, yaw = lookYaw * 0.5, roll = grin * 0.1 * (H.seed % 2 > 1 ? 1 : -1) - H.sgn * 0.1, lift = 0, rate = 7;
  let bounce = 0;
  if (d.laugh && grin > 0.05) { const hb = Math.sin(t * 12.5); jawT += 0.3 * grin * (0.5 + 0.5 * hb); pitch -= 0.2 * grin; bounce = hb * 0.05 * grin; }
  yaw += Math.sin(t * 34 + H.seed) * 0.014 * rage;
  if (despair) { const sh = 1 - dead; jawT = 0.75; angerT = -1; raiseT = 1; lidT = lerp(-0.25, 0.85, smooth(remap(dk, 0.4, 0.8))); pitch = lerp(-G.tilt - 0.22 * sh, 0.75, dead); yaw = lerp(Math.sin(t * 5) * 0.16 * sh, 0.2 * (H.sgn || 1), dead); roll = 0.38 * dead * (H.sgn || 1); rate = 9; }
  if (H.pain >= 0) {
    const e = (1 - H.pain / 0.9) ** 2, sn = sat(H.pain / 0.07);
    pitch -= 0.26 * e * sn; yaw += 0.3 * e * sn * (H.seed % 2 > 1 ? 1 : -1); roll += 0.12 * e; jawT = Math.max(jawT, 0.62 * e); angerT = lerp(angerT, 1, sat(e * 2)); lidT = lerp(lidT, 1, sat(e * 2.5)); rate = 22;
    yaw += Math.sin(t * 46) * 0.03 * e;
  }
  if (H.roar >= 0) {
    const r = H.roar, wind = smooth(remap(r, 0, 0.38)) * (1 - smooth(remap(r, 0.38, 0.52))), out = smooth(remap(r, 0.4, 0.55)) * (1 - smooth(remap(r, 1.55, 2)));
    pitch += 0.3 * wind - 0.3 * out; jawT = lerp(jawT, 1, out) * (1 - wind * 0.8); angerT = lerp(angerT, 1.1, Math.max(wind, out)); lidT = lerp(lidT, -0.2, out); raiseT *= 1 - out;
    yaw = yaw * (1 - out * 0.5) + Math.sin(t * 41) * 0.035 * out; roll += Math.sin(t * 29) * 0.02 * out; lift = wind * 0.6 + out; rate = 16; rage = Math.max(rage, out); grin *= 1 - out;
  }
  // ---- blink
  H.nextBlink -= dt; if (H.nextBlink < 0) { H.blink = 0.16; H.nextBlink = 2.5 + 4 * hash(Math.floor(t * 3) + H.seed); }
  if (H.blink > 0) H.blink -= dt;
  const k = 1 - Math.exp(-dt * rate), ke = 1 - Math.exp(-dt * 12);
  H.jawA += (jawT - H.jawA) * k; H.anger += (angerT - H.anger) * k; H.raise += (raiseT - H.raise) * k; H.lidA += (lidT - H.lidA) * k;
  H.pitch += (pitch - H.pitch) * k; H.yaw += (yaw - H.yaw) * k * 0.6; H.roll += (roll - H.roll) * k; H.lift += (lift - H.lift) * k; H.grin = grin; H.rage = rage;
  H.ex += (clamp(lookYaw - H.yaw, -0.55, 0.55) * (1 - dead) - H.ex) * ke; H.ey += (clamp(lookPitch - H.pitch, -0.35, 0.6) * (1 - dead) - H.ey) * ke;
  H.power = 1 - smooth(remap(dk, 0.35, 0.95));
  // ---- apply
  H.head.rotation.set(H.pitch, H.yaw, H.roll); H.head.position.y = d.headY + bounce + Math.sin(t * 0.95 + 0.6) * 0.03;
  H.neck.rotation.z = -H.sgn * 0.14 + dead * 0.2 * (H.sgn || 1); H.neck.rotation.x = dead * 0.25;
  H.jaw.rotation.x = H.jawA * d.jawMax;
  const lid = H.blink > 0 ? 1 : H.lidA, l0 = d.lid ? d.lid[0] : 0.4, l1 = d.lid ? d.lid[1] : 1.5;
  for (let s = 0; s < 2; s++) {
    const sd = s ? -1 : 1;
    H.eye[s].rotation.set(H.ey, H.ex, 0);
    H.lid[s].rotation.x = lerp(l0, l1, lid);
    H.brow[s].rotation.z = sd * H.anger * (d.browTurn ?? 0.3); H.brow[s].position.y = H.browY + H.raise * 0.1 - Math.max(0, H.anger) * 0.06;
  }
  if (d.face) d.face(H, st, t, dt, dead);
}

// =====================================================================================================================
// 4. The six
// =====================================================================================================================
const DEFS = {};

// Hard-faceted fang or shard, base at the origin, point up +Y.
function shard(r, len, mat, seg = 4, twist = 0) {
  let g = new THREE.ConeGeometry(r, len, seg, 1); g.deleteAttribute('uv'); g.rotateY(twist); g.translate(0, len / 2, 0); g = g.toNonIndexed(); g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

// ---- VULKAR, the Burning Mountain: a head like a volcano, crater smoking, lava only down the deepest seams -----------
DEFS.vulkar = {
  headY: 1.95, headZ: 0.55, hinge: [-0.6, -0.5], jawMax: 0.5, eye: [0.7, 0.42, 1.36], brow: [0.78, 0.92, 1.62], lid: [0.2, 1.4], browTurn: 0.26,
  body(G) {
    const r = G.rig;
    r.add('body', crag(4.3, 2.7, 2.3, 11, (p, u) => { p.y += 1.1 * Math.exp(-u.x * u.x / 0.3) * sat(u.y + 0.2); p.z *= 1 - 0.25 * sat(u.y); }, { f: 0.75, flat: 0.45, gap: 0.055, jit: 0.1, glow: 1 }), 0, 1.2, -0.8);
    for (let k = 0; k < 2; k++) {
      const sd = k ? -1 : 1, j = 'sh' + k;
      r.add(j, crag(1.75, 1.45, 1.75, 7, (p, u) => { p.y *= 1 + 0.35 * sat(u.y); }, { sx: 3 + k * 9, f: 0.95, flat: 0.45, gap: 0.055, jit: 0.1 }), sd * 0.3, 0, -0.2);
      const peak = (x, y, z, h, w, lean) => r.add(j, crag(w, h, w * 0.9, 5, (p, u) => { const kk = sat(u.y * 0.5 + 0.5); p.x *= 1 - kk * 0.8; p.z *= 1 - kk * 0.8; p.y = (kk * 1.9 - 0.5) * h; }, { sx: x * 3 + k, f: 1.3, flat: 0.45, gap: 0.055, jit: 0.1, glow: 0 }), sd * x, y, z, 0.1, 0, -sd * lean);
      peak(0.1, 1.2, -0.7, 1.5, 0.85, 0.1); peak(1.05, 0.6, -0.4, 1.0, 0.66, 0.32); peak(-0.9, 1.05, -1.1, 0.95, 0.62, -0.1);
      r.add(j, cragLimb([sd * 0.75, -0.2, 0.2], [sd * 1.3, -3.6, 1.8], 1.1, 0.9, 7, { sx: 20 + k * 7, f: 0.95, flat: 0.45, gap: 0.055, jit: 0.1 }));
    }
  },
  head(H) {
    const cut = -0.6, d = H.d, mouth = C(0x0d0606), jy = cut - d.hinge[0], jz = 0.12 - d.hinge[1];
    const shape = (p, u, s) => {
      const w = 1 + 0.25 * sat(0.1 - u.y) - 0.22 * sat(u.y); p.x *= w; p.z *= w;
      const rim = Math.exp(-((u.y - 0.8) ** 2) / 0.01), ang = Math.atan2(u.x, u.z), cr = smooth(remap(u.y, 0.84, 0.97));
      p.y += rim * (0.3 + 0.28 * n3(Math.sin(ang) * 2.4, Math.cos(ang) * 2.4, 3)) - cr * 1.1;
      p.z += 0.42 * gs(u, 0.3, 0.46, 0.84, 0.33) + 0.42 * gs(u, -0.3, 0.46, 0.84, 0.33) + 0.3 * gs(u, 0, -0.02, 1, 0.2) + 0.12 * gs(u, 0, -0.3, 0.95, 0.4);   // brow shelf, nose, muzzle
      const so = gs(u, 0.37, 0.2, 0.91, 0.17) + gs(u, -0.37, 0.2, 0.91, 0.17);
      p.addScaledVector(u, -0.6 * so); s.c.lerp(K.basaltDeep, sat(so * 1.6));
      if (cr > 0.05) s.c.lerp(K.basaltDeep, cr * 0.9);
      if (p.y < cut) { if (p.y < cut - 0.12) s.c.copy(mouth); p.y = cut; }
    };
    H.add('head', crag(1.9, 2.05, 1.8, 15, shape, { f: 1.25, flat: 0.45, gap: 0.055, jit: 0.1,
      core(p, u, s) { const cr = smooth(remap(u.y, 0.93, 0.995)); if (cr > 0) { s.c.lerp(K.lava, cr); s.glow = Math.max(s.glow, cr * 0.9); } } }));
    const jshape = (p, u, s) => {
      const sq = 1 + 0.3 * sat(-u.y * 1.6); p.x *= sq * (1 + 0.1 * sat(-u.z + 0.3)); p.z = p.z * sq + 0.28 * sat(u.z) * sat(0.9 + u.y);
      if (p.y < -1.05) p.y = -1.05 - (-1.05 - p.y) * 0.25;
      if (u.y > 0) { if (u.y > 0.12) s.c.copy(mouth); p.y = 0; }
    };
    H.add('jaw', crag(2.02, 1.35, 1.9, 11, jshape, { sx: 5, f: 1.2, flat: 0.45, gap: 0.055, jit: 0.1 }), 0, jy, jz);
    const tooth = MAT.of(0x141416, 0.22, 0.25);
    const fangs = (rx, rz, y, dir, list, seed) => { const g = new THREE.Group(), rr = rng(seed); for (const [a, h, w] of list) { const t = shard(w, h, tooth, 4, rr() * 2); t.scale.z = 0.75; const hd = grp(t); hd.position.set(Math.sin(a) * rx, y, Math.cos(a) * rz); hd.rotation.set(dir < 0 ? PI + (rr() - 0.5) * 0.25 : (rr() - 0.5) * 0.25, a, (rr() - 0.5) * 0.3); g.add(hd); } return g; };
    H.add('head', fangs(1.72, 1.78, cut + 0.05, -1, [[-0.95, 0.4, 0.2], [-0.7, 0.55, 0.22], [-0.42, 0.42, 0.2], [-0.16, 0.5, 0.2], [0.12, 0.36, 0.18], [0.4, 0.55, 0.22], [0.68, 0.34, 0.19], [0.95, 0.46, 0.2]], 4));
    H.add('jaw', fangs(1.86, 2.02, -0.05, 1, [[-0.9, 0.5, 0.22], [-0.62, 1.25, 0.3], [-0.3, 0.42, 0.2], [0, 0.5, 0.22], [0.3, 0.38, 0.2], [0.62, 1.05, 0.28], [0.9, 0.5, 0.22]], 9), 0, jy, jz);
    for (let k = 0; k < 2; k++) {
      const sd = k ? -1 : 1;
      H.add(H.eye[k], eyeball(0.24, { white: 0x070606, iris: 0xff5210, glow: 1.25, ir: 0.5, pr: 0.26, rough: 0.1 }));
      H.add(H.lid[k], sculpt(0.29, 0.29, 0.29, MAT.stone, 3, (p, u, s) => { if (p.y < 0) p.y = 0; s.c.copy(K.basalt).multiplyScalar(0.7); }, { flat: true }));
      H.add(H.brow[k], crag(0.8, 0.3, 0.5, 5, (p, u) => { p.y -= 0.16 * u.x * sd; }, { sx: 30 + k, f: 2, flat: 0.45, gap: 0.055, jit: 0.1, glow: 0 }), 0, 0, 0, 0.3, sd * 0.3, 0);
    }
    H.smoke = H.add('head', makePuffs(9, 0x131212, { rise: 3.8, s0: 0.8, s1: 2.5, rate: 0.13, drift: 1.2, alpha: 0.4 }), 0, 1.45, -0.1);
  },
  face(H, st, t) { H.smoke.userData.set(t, (0.7 + H.rage * 0.7 + (H.roar >= 0 ? 1.2 : 0)) * H.power); },
};

// Something hanging free from a joint (kelp, chains, hanged men). It stays plumb while its parent tips, sways in the
// wind and lags when a head turns. o: { H: the head it hangs from (or none: the body), amp, freq, ph, stiff }
function dangle(G, parent, name, obj, x, y, z, o = {}) {
  const j = G.rig.joint(name, parent, x, y, z); j.add(obj);
  const sx = spring(), sz = spring(), H = o.H, amp = o.amp ?? 0.05, fr = o.freq ?? 1.1, ph = o.ph ?? x * 1.7 + z; let py = 0, pp = 0;
  G.ticks.push((st, t, dt, dead) => {
    const yaw = H ? H.yaw : 0, pit = H ? H.pitch : 0, rol = H ? H.roll : 0;
    if (dt > 0) { sz.kick((yaw - py) * (o.lag ?? 26)); sx.kick((pit - pp) * (o.lag ?? 26) * 0.6); } py = yaw; pp = pit;
    const k = o.stiff ?? 14;
    j.rotation.x = -pit + sx.step(Math.sin(t * fr + ph) * amp, dt, k, 1.6); j.rotation.z = -rol + sz.step(Math.sin(t * fr * 0.77 + ph * 2.1) * amp * 0.8, dt, k, 1.6);
  });
  return j;
}
function barnacles(n, spread, size, seed) {                              // a cluster on the XZ plane, growing up +Y
  const g = new THREE.Group(), r = rng(seed), m = MAT.of(0x8f8a78, 0.9), dark = MAT.of(0x1b1a17, 1);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * spread, sz = size * (0.55 + r() * 0.75);
    const b = grp(lathe([[1, -0.3], [0.86, 0.5], [0.5, 0.82], [0.36, 0.8]].map(q => [q[0] * sz, q[1] * sz]), m, 7), at(cyl(sz * 0.36, sz * 0.36, 0.02, dark, 7), 0, sz * 0.74, 0));
    g.add(at(b, Math.cos(a) * d, 0, Math.sin(a) * d, (r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5));
  }
  return g;
}
// Put a thing on an ellipsoid's skin at direction (x, y, z), its +Y pointing out.
function onSkin(o, rx, ry, rz, x, y, z, lift = 0) {
  const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
  o.position.set(x * (rx + lift), y * (ry + lift), z * (rz + lift)); o.quaternion.setFromUnitVectors(UP, _v.set(x / rx, y / ry, z / rz).normalize()); return o;
}
function kelp(n, len, seed) {
  const g = new THREE.Group(), r = rng(seed), m = MAT.of(0x222e1a, 0.34), m2 = MAT.of(0x34401f, 0.4);
  for (let i = 0; i < n; i++) g.add(at(strip(0.16 + r() * 0.14, len * (0.55 + r() * 0.5), r() < 0.5 ? m : m2, { taper: 0.25, wave: 0.1, segs: 6, seed: seed + i, thick: 0.03 }), (r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.3, (r() - 0.5) * 0.25, r() * 3, (r() - 0.5) * 0.25));
  return g;
}

// ---- THALGRIM, the Drowned: bloated, barnacled, weed-hung, the sea still pouring out of him --------------------------
DEFS.thalgrim = {
  headY: 1.5, headZ: 0.6, hinge: [-0.45, -0.5], jawMax: 0.42, jaw0: 0.22, eye: [0.72, 0.36, 1.36], brow: [0.74, 0.74, 1.74], lid: [0.45, 1.45], browTurn: 0.22,
  body(G) {
    const m = MAT.of(0x4d5c56, 0.26), r = G.rig;
    r.add('body', sculpt(4.4, 2.7, 2.5, m, 15, (p, u, s) => { p.y += 0.8 * Math.exp(-u.x * u.x / 0.4) * sat(u.y + 0.2); p.addScaledVector(u, 0.07 * Math.sin(u.y * 9 + 1) * sat(u.z + 0.3)); drowned(p, u, s); }), 0, 1.2, -0.7);
    r.add('body', chain([[-3.5, 3.9, 0.6], [-2.2, 2.6, 1.75], [0, 1.9, 2.05], [2.2, 2.6, 1.75], [3.5, 3.9, 0.6]], 0.2, MAT.rust));
    const iron = MAT.of(0x3a2a22, 0.85, 0.5);                           // the anchor he was drowned with
    r.add('body', grp(at(cyl(0.11, 0.13, 1.9, iron, 8), 0, -0.95, 0), at(box(0.9, 0.12, 0.12, iron), 0, -0.25, 0), at(lathe([[0.16, -0.08], [0.24, -0.08], [0.24, 0.08], [0.16, 0.08]], iron, 10), 0, 0.12, 0, PI / 2),
      at(lathe([[0.72, -0.09], [0.86, -0.09], [0.86, 0.09], [0.72, 0.09]], iron, 12, { arc: 2.5 }), 0, -1.35, 0, PI / 2, PI / 2 + PI, 0), at(spike(0.2, 0.45, iron, 4), 0.72, -1.72, 0, 0, 0, -0.5), at(spike(0.2, 0.45, iron, 4), -0.72, -1.72, 0, 0, 0, 0.5)), 0.3, 1.9, 2.2, 0.32, 0, 0.12);
    for (let k = 0; k < 2; k++) {
      const sd = k ? -1 : 1, j = 'sh' + k;
      r.add(j, sculpt(1.85, 1.5, 1.85, m, 7, (p, u, s) => { p.z += 3; drowned(p, u, s); p.z -= 3; }), sd * 0.3, 0, -0.2);
      r.add(j, limb([sd * 0.75, -0.2, 0.2], [sd * 1.3, -3.6, 1.8], 1.15, 0.98, m, 7, (p, u, s, kk) => { p.addScaledVector(u, 0.05 * Math.sin(kk * 14)); p.x += 6; drowned(p, u, s); p.x -= 6; }));
      r.add(j, onSkin(barnacles(9, 0.55, 0.17, 3 + k), 1.85, 1.5, 1.85, sd * 0.5, 0.75, 0.45), sd * 0.3, 0, -0.2);
      dangle(G, r.j[j], 'kelpS' + k, kelp(5, 2.6, 20 + k), sd * 1.5, 0.5, 0.9, { amp: 0.06 });
    }
  },
  head(H) {
    const m = MAT.of(0x4d5c56, 0.26), cut = -0.5, d = H.d, G = H.G, jy = cut - d.hinge[0], jz = 0.1 - d.hinge[1], lipC = C(0x171c24), inC = C(0x0a0607);
    H.add('head', sculpt(2.0, 1.75, 1.8, m, 15, (p, u, s) => {
      p.x *= 1 + 0.22 * sat(0.1 - u.y); p.z *= 1 + 0.08 * sat(-u.y);
      p.z += 0.3 * (gs(u, 0.3, 0.42, 0.86, 0.3) + gs(u, -0.3, 0.42, 0.86, 0.3)) + 0.16 * gs(u, 0, 0.4, 0.92, 0.2) + 0.36 * gs(u, 0, -0.05, 1, 0.16) + 0.14 * gs(u, 0, -0.3, 0.95, 0.42);
      p.x += 0.1 * (gs(u, 0.13, -0.12, 0.98, 0.07) - gs(u, -0.13, -0.12, 0.98, 0.07));
      const so = gs(u, 0.36, 0.2, 0.91, 0.15) + gs(u, -0.36, 0.2, 0.91, 0.15), fold = gs(u, 0.26, -0.18, 0.94, 0.06) + gs(u, -0.26, -0.18, 0.94, 0.06) + gs(u, 0.36, -0.32, 0.88, 0.07) + gs(u, -0.36, -0.32, 0.88, 0.07);
      p.addScaledVector(u, -0.5 * so - 0.09 * fold + 0.06 * (gs(u, 0.38, 0.03, 0.92, 0.09) + gs(u, -0.38, 0.03, 0.92, 0.09)));
      drowned(p, u, s); s.c.lerp(K.drownDark, sat(so * 1.5 + fold * 0.5) * 0.9);
      const nos = gs(u, 0.075, -0.13, 0.99, 0.035) + gs(u, -0.075, -0.13, 0.99, 0.035); if (nos > 0.2) s.c.lerp(K.drownDark, sat(nos));
      if (p.y < cut) { if (p.y < cut - 0.1) { s.c.copy(inC); s.rough = 0.4; } p.y = cut; }
      else { const l = Math.exp(-((p.y - cut - 0.1) ** 2) / 0.02) * sat(u.z * 1.5 - 0.2); p.addScaledVector(u, 0.1 * l); s.c.lerp(lipC, l * 0.8); }
    }));
    H.add('jaw', sculpt(2.3, 1.5, 1.95, m, 11, (p, u, s) => {
      p.x *= 1 + 0.14 * sat(-u.y); p.y *= 1 + 0.2 * sat(u.z); p.x += 2; drowned(p, u, s); p.x -= 2;
      if (u.y > 0) { if (u.y > 0.1) { s.c.copy(inC); s.rough = 0.4; } p.y = 0; }
      else { const l = Math.exp(-((u.y + 0.1) ** 2) / 0.012) * sat(u.z * 1.5 - 0.2); p.addScaledVector(u, 0.17 * l); p.y += 0.04 * l - 0.12 * gs(u, 0, -0.1, 1, 0.5); s.c.lerp(lipC, l * 0.8); p.addScaledVector(u, 0.07 * Math.sin(u.y * 10) * sat(-u.y * 2)); }
    }), 0, jy, jz);
    const tooth = MAT.of(0x6a6042, 0.5), peg = (rx, rz, y, dir, list) => { const g = new THREE.Group(); for (const [a, h, w] of list) { const t = taper(h, w, w * 0.55, tooth, { seg: 6, rings: 2 }); const hd = grp(t); hd.position.set(Math.sin(a) * rx, y, Math.cos(a) * rz); hd.rotation.set(dir > 0 ? PI + 0.1 : -0.1, a, (hash(a * 9) - 0.5) * 0.4); g.add(hd); } return g; };
    H.add('head', peg(1.68, 1.72, cut + 0.1, -1, [[-0.8, 0.34, 0.11], [-0.42, 0.42, 0.13], [-0.14, 0.3, 0.12], [0.3, 0.44, 0.13], [0.78, 0.3, 0.11]]));
    H.add('jaw', peg(1.78, 1.74, -0.12, 1, [[-0.7, 0.36, 0.12], [-0.22, 0.42, 0.13], [0.1, 0.3, 0.11], [0.52, 0.46, 0.13], [0.9, 0.3, 0.11]]), 0, jy, jz);
    for (let k = 0; k < 2; k++) {
      const sd = k ? -1 : 1;
      H.add(H.eye[k], k ? eyeball(0.25, { white: 0x8d8f7c, iris: 0x2f8078, ir: 0.5, pr: 0.2, veins: true, rough: 0.1 }) : eyeball(0.25, { white: 0x9ba69c, iris: 0x8a968c, ir: 0.42, pr: 0.0, rough: 0.1 }));
      H.add(H.lid[k], sculpt(0.3, 0.3, 0.3, m, 5, (p, u, s) => { if (p.y < 0) p.y = 0; drowned(p, u, s); s.c.lerp(K.drownLivid, 0.6); }));
      H.add(H.brow[k], sculpt(0.74, 0.24, 0.4, m, 5, (p, u, s) => { p.y -= 0.14 * u.x * sd; p.x += sd * 5; drowned(p, u, s); p.x -= sd * 5; }), 0, 0, 0, 0.3, sd * 0.32, 0);
    }
    const sk = (o, x, y, z) => onSkin(o, 2.0, 1.75, 1.8, x, y, z);
    H.add('head', sk(barnacles(16, 0.75, 0.16, 5), -0.55, 0.62, 0.55)); H.add('head', sk(barnacles(7, 0.36, 0.13, 6), 0.9, 0.0, 0.45)); H.add('head', sk(barnacles(6, 0.34, 0.12, 9), 0.25, 0.95, 0.1));
    H.add('jaw', onSkin(barnacles(7, 0.4, 0.13, 7), 2.3, 1.5, 1.95, -0.75, -0.4, 0.55), 0, jy, jz);
    dangle(G, H.head, 'h' + H.i + 'kelp0', kelp(7, 3.2, 31), 1.6, 0.95, -0.1, { H, amp: 0.05 });
    dangle(G, H.head, 'h' + H.i + 'kelp1', kelp(7, 2.8, 32), -1.65, 0.9, 0.1, { H, amp: 0.05 });
    dangle(G, H.head, 'h' + H.i + 'kelp2', kelp(5, 2.6, 33), 0.5, 1.6, -0.7, { H, amp: 0.03 });
    dangle(G, H.jaw, 'h' + H.i + 'kelp3', kelp(5, 1.7, 34), 0.3, jy - 1.15, jz + 1.5, { amp: 0.05 });                // a beard of weed
    // the sea coming out of his mouth
    const L = 4.6, g = new THREE.PlaneGeometry(1, 1, 6, 14), ps = g.attributes.position;
    for (let i = 0; i < ps.count; i++) { const xn = ps.getX(i) * 2, k = 0.5 - ps.getY(i), w = lerp(0.8, 1.3, k); ps.setXYZ(i, xn * w * 0.5, -L * Math.pow(k, 1.7), 0.75 * Math.sqrt(k) - 0.22 * xn * xn + 0.05 * Math.sin(k * 9 + xn * 4)); }
    g.computeVertexNormals();
    const tex = streakTex(); tex.repeat.set(1, 1.5);
    const wm = new THREE.MeshStandardMaterial({ color: 0x8fb0ac, alphaMap: tex, transparent: true, opacity: 0.9, roughness: 0.1, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
    const water = new THREE.Mesh(g, wm); water.userData.keep = true;
    H.water = G.rig.joint('h' + H.i + 'water', H.head, 0, cut - 0.04, 1.78); H.water.add(water); H.wtex = tex; H.wmat = wm;
  },
  face(H, st, t, dt) {
    H.wtex.offset.y = (t * 1.25) % 1; H.wmat.opacity = 0.9 * H.power;
    H.water.rotation.x = -H.pitch; H.water.scale.set(0.75 + H.jawA * 0.7, 1, 0.8 + H.jawA * 1.2);
  },
};

// ---- ROTWALD, the Hanging Wood: bark and root, and the hanged swinging from his antlers ------------------------------
function hangedMan(L, seed) {                                          // origin at the knot on the branch; he hangs down -Y
  const r = rng(seed), g = new THREE.Group(), skin = MAT.of(0x6c7064, 0.7), rag = MAT.of([0x40382f, 0x33322f, 0x4a392b][seed % 3], 0.95), ropeM = MAT.rope;
  g.add(at(cyl(0.035, 0.035, L, ropeM, 5), 0, -L / 2, 0), at(cyl(0.07, 0.07, 0.16, ropeM, 6), 0, -L + 0.02, 0));
  const b = new THREE.Group(); b.position.y = -L; b.rotation.set(0.1, r() * 6, (r() - 0.5) * 0.12); g.add(b);
  b.add(at(sculpt(0.17, 0.2, 0.18, skin, 3), 0.05, -0.12, 0.06, 0.5, 0, 0.35));                                  // head, broken neck
  if (seed % 2) b.add(at(sculpt(0.2, 0.24, 0.21, rag, 3), 0.05, -0.1, 0.06, 0.5, 0, 0.35));                     // some die hooded
  b.add(at(taper(0.72, 0.24, 0.2, rag, { seg: 7, bulge: 0.04 }), 0, -0.3, 0));
  b.add(at(strip(0.5, 0.42, rag, { ragged: 0.8, taper: 1.2, seed }), 0, -0.95, 0.19), at(strip(0.5, 0.36, rag, { ragged: 0.8, taper: 1.2, seed: seed + 1 }), 0, -0.95, -0.19));
  for (const sd of [1, -1]) {
    b.add(at(taper(0.4, 0.08, 0.065, rag, { seg: 5 }), sd * 0.27, -0.36, 0, 0.1, 0, sd * 0.16), at(taper(0.4, 0.06, 0.05, skin, { seg: 5 }), sd * 0.34, -0.74, 0.04, -0.15, 0, sd * 0.05));
    if (seed === 2 && sd < 0) { b.add(at(taper(0.3, 0.1, 0.09, rag, { seg: 5 }), sd * 0.11, -1.0, 0)); continue; }                 // one came up a leg short
    b.add(at(taper(0.5, 0.11, 0.085, rag, { seg: 5 }), sd * 0.11, -1.0, 0, -0.06 * sd, 0, sd * 0.04), at(taper(0.5, 0.075, 0.055, seed % 2 ? rag : skin, { seg: 5 }), sd * 0.13, -1.5, -0.03, 0.12, 0, 0), at(taper(0.2, 0.06, 0.04, skin, { seg: 5 }), sd * 0.13, -2.0, 0, 0.5, 0, 0));
  }
  return g;
}
const WOOD = MAT.of(0x2f2720, 0.95);
function branches(list) { const g = new THREE.Group(); for (const [a, b, r0, r1] of list) g.add(stick(a, b, r0, r1, WOOD, 7)); return g; }
DEFS.rotwald = {
  headY: 2.0, headZ: 0.5, hinge: [-0.75, -0.45], jawMax: 0.5, eye: [0.5, 0.5, 1.02], brow: [0.56, 0.98, 1.42], lid: [0.1, 0.1], browTurn: 0.34,
  body(G) {
    const r = G.rig;
    r.add('body', shellOf(3.7, 2.9, 2.2, 11, (p, u) => { p.x *= 1 + 0.3 * sat(-u.y); p.z *= 1 + 0.25 * sat(-u.y); p.y += 0.8 * Math.exp(-u.x * u.x / 0.3) * sat(u.y + 0.2); const a = Math.atan2(u.x, u.z); p.addScaledVector(u, 0.12 * Math.sin(a * 7 + u.y * 2)); }, BARK), 0, 1.2, -0.7);
    for (let k = 0; k < 2; k++) {
      const sd = k ? -1 : 1, j = 'sh' + k;
      r.add(j, shellOf(1.6, 1.35, 1.6, 7, (p, u) => { p.addScaledVector(u, 0.2 * n3(u.x * 2 + k * 5, u.y * 2, u.z * 2)); }, { ...BARK, sx: 4 + k * 3 }), sd * 0.2, 0, -0.2);
      r.add(j, shellLimb([sd * 0.7, -0.2, 0.2], [sd * 1.3, -3.6, 1.8], 0.95, 0.8, 7, { ...BARK, sx: 9 + k * 5, shape: (p, u, s, kk) => { p.x *= 1 + 0.5 * kk * kk; p.z *= 1 + 0.5 * kk * kk; } }));
      r.add(j, branches([[[sd * 0.9, 0.2, 0.9], [sd * 1.9, -1.4, 1.9], 0.3, 0.22], [[sd * 1.9, -1.4, 1.9], [sd * 2.3, -3.5, 2.7], 0.22, 0.12], [[sd * 0.2, 0.3, 0.9], [sd * 0.2, -1.6, 2.1], 0.26, 0.18], [[sd * 0.2, -1.6, 2.1], [-sd * 0.3, -3.5, 2.6], 0.18, 0.1],
        [[sd * 1.3, 0.6, -0.3], [sd * 2.2, 1.9, -0.6], 0.24, 0.1], [[sd * 1.75, 1.25, -0.45], [sd * 2.5, 1.2, 0.1], 0.1, 0.04], [[sd * 0.3, 1.0, -0.6], [sd * 0.5, 2.0, -1.1], 0.2, 0.07]]));
    }
  },
  head(H) {
    const cut = -0.75, d = H.d, G = H.G, jy = cut - d.hinge[0], jz = 0.1 - d.hinge[1], inC = C(0x0c0806);
    H.add('head', shellOf(1.45, 2.05, 1.5, 15, (p, u, s) => {
      p.x *= 1 - 0.16 * sat(-u.y) + 0.14 * Math.exp(-((u.y - 0.35) ** 2) / 0.08); const a = Math.atan2(u.x, u.z);
      p.addScaledVector(u, 0.13 * n3(u.x * 1.6, u.y * 1.1, u.z * 1.6) + 0.05 * Math.sin(a * 9 + u.y * 3));
      p.z += 0.34 * (gs(u, 0.3, 0.46, 0.84, 0.26) + gs(u, -0.3, 0.46, 0.84, 0.26)) + 0.3 * gs(u, 0, 0.0, 1, 0.13);
      const so = gs(u, 0.38, 0.24, 0.9, 0.17) + gs(u, -0.38, 0.24, 0.9, 0.17);
      p.addScaledVector(u, -0.62 * so); s.c.lerp(K.barkDeep, sat(so * 1.7));
      if (p.y < cut) { if (p.y < cut - 0.1) s.c.copy(inC); p.y = cut; }
    }, { ...BARK, f: 1.7 }));
    H.add('jaw', shellOf(1.22, 1.55, 1.42, 11, (p, u, s) => {
      p.x *= 1 - 0.25 * sat(-u.y * 1.3); p.z += 0.2 * sat(u.z) * sat(-u.y * 2);
      if (u.y > 0) { if (u.y > 0.1) s.c.copy(inC); p.y = 0; }
    }, { ...BARK, f: 1.7, sx: 6 }), 0, jy, jz);
    const splint = MAT.of(0x8a6c48, 0.7), fang = (rx, rz, y, dir, n, seed, hmax) => { const g = new THREE.Group(), r = rng(seed); for (let i = 0; i < n; i++) { const a = -0.95 + 1.9 * (i + 0.5) / n + (r() - 0.5) * 0.1, h = hmax * (0.35 + r() * 0.75); const t = shard(0.085 + r() * 0.05, h, splint, 4, r() * 2), hd = grp(t); hd.position.set(Math.sin(a) * rx, y, Math.cos(a) * rz); hd.rotation.set((dir < 0 ? PI : 0) + (r() - 0.5) * 0.4, a, (r() - 0.5) * 0.4); g.add(hd); } return g; };
    H.add('head', fang(1.12, 1.26, cut + 0.04, -1, 13, 3, 0.62)); H.add('jaw', fang(1.02, 1.26, -0.04, 1, 12, 7, 0.7), 0, jy, jz);
    H.add('head', branches([[[0, 0.2, 1.5], [0.1, -0.25, 2.25], 0.2, 0.09]]));                                   // a snapped bough for a nose
    for (let k = 0; k < 2; k++) {
      const sd = k ? -1 : 1;
      H.add(H.eye[k], eyeball(0.2, { white: 0x060504, iris: 0xc9d44a, glow: 1.1, ir: 0.34, pr: 0.1, rough: 0.5 }));
      H.add(H.brow[k], shellOf(0.66, 0.26, 0.4, 5, (p, u) => { p.y -= 0.2 * u.x * sd; }, { ...BARK, f: 2.2, fy: 1, sx: 30 + k, jit: 0.08 }), 0, 0, 0, 0.3, sd * 0.3, 0);
    }
    // antlers: living on his left, storm-broken on his right
    const A = 0.78, v = (x, y, z) => [x * A, 1.25 + y * A, z * A - 0.2];
    H.add('head', branches([[v(0.9, 0, 0), v(2.0, 1.5, -0.4), 0.4, 0.3], [v(2.0, 1.5, -0.4), v(3.0, 3.3, -0.2), 0.3, 0.2], [v(3.0, 3.3, -0.2), v(2.8, 5.0, 0.2), 0.2, 0.05],
      [v(2.0, 1.5, -0.4), v(3.3, 1.8, 0.6), 0.2, 0.06], [v(2.55, 2.5, -0.3), v(4.2, 3.0, 0.3), 0.17, 0.05], [v(1.45, 0.75, -0.2), v(1.3, 2.5, 0.5), 0.17, 0.05], [v(3.0, 3.3, -0.2), v(3.9, 4.3, -0.6), 0.13, 0.04],
      [v(-0.9, 0, 0), v(-2.0, 1.4, -0.3), 0.4, 0.3], [v(-2.0, 1.4, -0.3), v(-2.7, 2.9, -0.5), 0.3, 0.24], [v(-2.0, 1.4, -0.3), v(-3.5, 1.5, 0.5), 0.2, 0.06], [v(-2.4, 2.2, -0.4), v(-3.9, 2.9, 0.1), 0.17, 0.05], [v(-1.4, 0.7, -0.15), v(-1.2, 2.3, 0.5), 0.17, 0.05]]));
    H.add('head', at(shard(0.24, 0.5, MAT.of(0x8a6c48, 0.8), 5), ...v(-2.7, 2.9, -0.5), 0, 0, 0.35));              // the splintered break
    const men = [[v(3.3, 1.8, 0.6), 0.95, 1], [v(4.2, 3.0, 0.3), 1.7, 2], [v(-3.5, 1.5, 0.5), 0.7, 3], [v(-3.9, 2.9, 0.1), 1.6, 4], [v(1.3, 2.5, 0.5), 0.5, 5]];
    men.forEach(([pt, L, seed], i) => dangle(G, H.head, 'h' + H.i + 'man' + i, hangedMan(L, seed), pt[0], pt[1] - 0.02, pt[2], { H, amp: 0.07, freq: 0.8 + i * 0.13, stiff: 7, lag: 16 }));
  },
};
