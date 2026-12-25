// HEARTQUAKE fighters, part C: the three buildings (Blood Geyser, Bone Pit, Scorchlight) and the tokens that other cards
// make (Tower Maniac, Risen, Hangman). Every design here is our own.
//   export const UNITS = { cardId: ctx => actor }      ctx = { team: 'me' | 'foe' | 'ally', gore }
// Buildings are hand-built actors (same contract as the kit's fighters): they rise out of the ground while st.spawn < 1,
// shudder when hit, flash through the kit's surfaceFx and come apart in death(k). Their attack clock is st.attack when the
// stage gives one, otherwise (S.t - u.at) / 20, so they keep time with the engine either way.
//   Blood Geyser: builds pressure, then throws a column of blood every u.int seconds.
//   Bone Pit: a giant skeleton arm in a grave hurls skulls overhand; the blow leaves the hand at the engine's hit time.
//   Scorchlight: the eye and its beam turn to the engine's beam direction (u.a, u.b) whatever way the stage turns the root.
import * as THREE from '../../vendor/three.min.js';
import { MAT, GEAR, Rig, bake, ownPaint, makeHumanoid, prefab, at, grp, box, cyl, taper, lathe, blob, ball, spike, strap, rivets, rope, chain, strip,
  move, playMove, surfaceFx, spawnPool, flingPart, flightPart, rng, sat, lerp, smooth, remap, EASE, clamp } from './kit.js';

const PI = Math.PI, TAU = PI * 2;

// ---------------------------------------------------------------------------------------------------------------------
// Shared pieces for buildings
// ---------------------------------------------------------------------------------------------------------------------
// seconds since this building last struck (a big number when it never has)
function sinceAttack(st) {
  if (st.attack >= 0) return st.attack;
  const u = st.u, S = st.S;
  if (u && S && u.at != null && S.t != null && u.at > -900) return (S.t - u.at) / 20;
  return 99;
}
// A long bone standing up +Y from the origin, knuckled at both ends.
function bone(len, r, m = MAT.bone, knob = 1.55) {
  return grp(at(taper(len, r * 0.92, r, m, { seg: 6, capTop: false, capBot: false }), 0, len, 0),
    at(blob(r * knob, r * knob * 0.8, r * knob * 0.9, m, { detail: 1 }), 0, 0, 0), at(blob(r * knob * 0.9, r * knob * 0.75, r * knob, m, { detail: 1 }), 0, len, 0));
}
function structure(rig, ctx, o) {
  bake(rig.root);
  const a = { root: rig.root, rig, j: rig.j, mat: ownPaint(rig.root), team: ctx.team || 'me', gore: ctx.gore !== false, radius: o.radius, height: o.height, deathTime: o.deathTime ?? 1.7,
    wounds: [], deathKind: null, o: {}, s: { dead: null, parts: null, x: 0 } };
  rig.root.name = 'actor';
  return a;
}
// Rise out of the ground on arrival, shudder when hit. Returns how hard it is shaking (0..1).
function settle(a, st) {
  const b = a.j.body, sp = st.spawn ?? 1, h = st.hurt ?? 9;
  let shake = h < 0.3 ? (1 - h / 0.3) * (1 - h / 0.3) : 0;
  if (sp < 1) {
    const e = EASE.out(remap(sp, 0.05, 0.86));
    b.position.y = -(1 - e) * a.height * 1.03; shake = Math.max(shake, (1 - e) * 0.8 + 0.35 * (1 - smooth(remap(sp, 0.8, 1))));
  } else b.position.y = 0;
  b.position.x = shake * 0.02 * Math.sin(st.t * 71); b.position.z = shake * 0.02 * Math.sin(st.t * 83 + 1);
  b.rotation.z = shake * 0.03 * Math.sin(st.t * 57); b.rotation.x = shake * 0.025 * Math.sin(st.t * 49 + 2);
  spawnPool(a, sp);
  return shake;
}
function startDeath(a, kind) { a.s.dead = { t: 0 }; a.deathKind = kind; if (a.pool) { a.root.remove(a.pool); a.pool = null; } a.mat.emissive.setRGB(0, 0, 0); a.mat.color.setRGB(1, 1, 1); }

// ---------------------------------------------------------------------------------------------------------------------
// Blood Geyser
// ---------------------------------------------------------------------------------------------------------------------
const JET = { geo: null, mats: {}, drop: null };
function jetParts(gore) {
  if (!JET.geo) {
    JET.geo = new THREE.LatheGeometry([[0.07, 0], [0.085, 0.22], [0.12, 0.55], [0.19, 0.82], [0.2, 0.92], [0.13, 0.985], [0.001, 1]].map(p => new THREE.Vector2(p[0], p[1])), 12);
    JET.drop = new THREE.IcosahedronGeometry(1, 1);
  }
  const k = gore ? 'blood' : 'ash';
  if (!JET.mats[k]) JET.mats[k] = gore ? new THREE.MeshStandardMaterial({ color: 0x7a0609, roughness: 0.16, metalness: 0, emissive: 0x2a0002 })
    : new THREE.MeshStandardMaterial({ color: 0x5d5955, roughness: 1, metalness: 0, emissive: 0x141312 });
  return JET.mats[k];
}
const N_DROP = 7;
function buildGeyser(ctx) {
  const rig = new Rig(), r = rng(31), team = ctx.team, gore = ctx.gore !== false;
  const wet = gore ? MAT.of(0x650507, 0.38) : MAT.of(0x1f1d1c, 0.4), stain = gore ? MAT.dryblood : MAT.ash, stoneA = MAT.of(0x4d4a48, 0.92), stoneB = MAT.of(0x3d3b3a, 0.95), stoneC = MAT.of(0x5a5754, 0.9);
  rig.joint('body');
  // the well: a ring of rough-cut blocks in four chunks (they are thrown apart when it dies)
  const N = 11, R = 0.55;
  for (let c = 0; c < 4; c++) { const ac = (c + 0.5) / 4 * TAU; rig.joint('chunk' + c, 'body', Math.sin(ac) * R, 0.15, Math.cos(ac) * R); }
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) / N * TAU, c = Math.floor(i / N * 4), ac = (c + 0.5) / 4 * TAU, h = r.range(0.25, 0.37), w = r.range(0.27, 0.31), d = r.range(0.22, 0.27);
    const x = Math.sin(a) * R - Math.sin(ac) * R, z = Math.cos(a) * R - Math.cos(ac) * R, y = h / 2 - 0.05 - 0.15;
    rig.add('chunk' + c, box(w, h, d, [stoneA, stoneB, stoneC][i % 3], 0.035), x, y, z, r.range(-0.06, 0.06), a + r.range(-0.08, 0.08), r.range(-0.05, 0.05));
    if (i % 4 !== 0) for (let q = 0; q < 2; q++) { const o = r.range(-0.1, 0.1), dl = r.range(0.1, 0.24); rig.add('chunk' + c, blob(0.02, dl * 0.5, 0.012, stain, { detail: 1 }), x + Math.sin(a) * d * 0.5 + Math.cos(a) * o, y + h * 0.5 - dl * 0.42, z + Math.cos(a) * d * 0.5 - Math.sin(a) * o, 0, a, 0); }
    if (i % 4 === 0) {   // a pennant in the team colour on the outside, splayed so it reads from above
      rig.add('chunk' + c, at(strip(0.17, 0.24, MAT.cloth(team), { ragged: 0.5, taper: 0.75, seed: i + 3 }), 0, 0, 0, 0.75), x + Math.sin(a) * (d * 0.5 + 0.035), y + h * 0.5 - 0.03, z + Math.cos(a) * (d * 0.5 + 0.035), 0, a, 0);
      rig.add('chunk' + c, box(0.2, 0.035, 0.03, MAT.blackiron, 0.008), x + Math.sin(a) * (d * 0.5 + 0.02), y + h * 0.5 - 0.02, z + Math.cos(a) * (d * 0.5 + 0.02), 0, a, 0);
    }
  }
  rig.add('body', lathe([[0.74, 0], [0.7, 0.07], [0.44, 0.09], [0.4, 0.0]], MAT.of(0x2a2522, 1), 16));          // churned earth round the foot
  // the vent: a riveted iron throat with a flared lip
  rig.joint('pipe', 'body');
  rig.add('pipe', lathe([[0.21, 0.02], [0.18, 0.13], [0.115, 0.3], [0.1, 0.44], [0.14, 0.52], [0.165, 0.545], [0.15, 0.56], [0.1, 0.5], [0.085, 0.42]], MAT.blackiron, 12));
  rig.add('pipe', strap(0.118, 0.05, MAT.brass, { thick: 0.014 }), 0, 0.4, 0);
  rig.add('pipe', strap(0.125, 0.07, MAT.paint(team, 0.85), { thick: 0.012 }), 0, 0.3, 0);
  rig.add('pipe', rivets(9, 0.196, 0.017, MAT.iron, { y: 0.1 }));
  rig.add('pipe', rivets(8, 0.16, 0.014, MAT.iron, { y: 0.53 }));
  rig.add('pipe', cyl(0.092, 0.092, 0.012, wet, 10), 0, 0.455, 0);
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + 0.5; rig.add('body', box(0.05, 0.035, 0.38, MAT.blackiron, 0.008), Math.sin(a) * 0.33, 0.25, Math.cos(a) * 0.33, 0.1, a, 0); }
  rig.add('body', chain([[0.1, 0.5, 0.1], [0.24, 0.3, 0.24], [0.36, 0.3, 0.38]], 0.022, MAT.rust));
  // a pressure wheel on the throat: it spins up before every eruption
  rig.joint('valve', 'pipe', -0.165, 0.2, 0.0);
  rig.add('pipe', cyl(0.022, 0.022, 0.1, MAT.iron, 6), -0.15, 0.2, 0, 0, 0, PI / 2);
  rig.add('valve', strap(0.075, 0.022, MAT.rust, { thick: 0.016, seg: 10 }), 0, 0, 0, 0, 0, PI / 2);
  rig.add('valve', box(0.016, 0.15, 0.02, MAT.rust, 0.004)); rig.add('valve', box(0.016, 0.02, 0.15, MAT.rust, 0.004));
  // what is in the well
  rig.joint('pool', 'body', 0, 0.14, 0);
  rig.add('pool', blob(0.45, 0.07, 0.45, wet, { detail: 2 }));
  for (let i = 0; i < 3; i++) { const a = i * 2.2 + 0.7; rig.joint('bub' + i, 'pool', Math.sin(a) * 0.3, 0.05, Math.cos(a) * 0.3); rig.add('bub' + i, ball(0.05, wet, 1)); }
  const a = structure(rig, ctx, { radius: 0.7, height: 0.6, deathTime: 1.7 });
  // the column and its spray: their own glossy material, so bake leaves them alone
  const jm = jetParts(gore), jet = new THREE.Mesh(JET.geo, jm); jet.userData.keep = true; jet.position.y = 0.47; jet.visible = false; jet.castShadow = true; a.j.body.add(jet);
  const drops = [];
  for (let i = 0; i < N_DROP; i++) { const d = new THREE.Mesh(JET.drop, jm); d.userData.keep = true; d.visible = false; a.j.body.add(d); drops.push(d); }
  const dv = new Float32Array(N_DROP * 4); for (let i = 0; i < N_DROP; i++) { const an = i / N_DROP * TAU + r() * 0.6; dv[i * 4] = Math.sin(an) * r.range(0.7, 1.5); dv[i * 4 + 1] = r.range(1.2, 2.8); dv[i * 4 + 2] = Math.cos(an) * r.range(0.7, 1.5); dv[i * 4 + 3] = r.range(0.035, 0.07); }
  const s = a.s; s.valve = 0;
  const erupt = (e, t, H0) => {                     // e: seconds since the burst
    const up = EASE.out(sat(e / 0.13)), fall = smooth(remap(e, 0.4, 0.82)), H = up * (1 - fall);
    jet.visible = H > 0.02;
    if (jet.visible) { const w = 1 - 0.35 * fall + 0.05 * Math.sin(t * 43); jet.scale.set(w, H0 * H * (1 + 0.04 * Math.sin(t * 31)), w); }
    for (let i = 0; i < N_DROP; i++) {
      const d = drops[i], te = e - 0.08, y = 0.47 + H0 * 0.8 + dv[i * 4 + 1] * te - 5.5 * te * te;
      d.visible = te > 0 && y > 0.12 && e < 1.3;
      if (d.visible) { d.position.set(dv[i * 4] * te, y, dv[i * 4 + 2] * te); d.scale.setScalar(dv[i * 4 + 3]); d.scale.y *= 1.5; }
    }
    return H;
  };
  a.update = st => {
    const t = st.t, u = st.u, j = a.j, int = (u && u.int) || 2.4, e = sinceAttack(st);
    settle(a, st); surfaceFx(a.mat, st, 0, 31);
    if (st.frozen) return;
    const alive = (st.spawn ?? 1) >= 1, pre = alive && e < 90 ? smooth(remap(e, int - 0.85, int)) : 0, H = alive ? erupt(e, t, 2.0) : erupt(99, t, 2.0);
    const kick = e < 0.25 ? (1 - e / 0.25) * (1 - e / 0.25) : 0;
    j.pipe.rotation.z = pre * 0.04 * Math.sin(t * 47); j.pipe.rotation.x = pre * 0.035 * Math.sin(t * 53 + 1);
    j.pipe.scale.set(1 + 0.07 * kick + 0.02 * pre * Math.sin(t * 29), 1 - 0.12 * kick + 0.03 * pre, 1 + 0.07 * kick + 0.02 * pre * Math.sin(t * 29));
    s.valve += st.dt * (0.6 + 10 * pre + 16 * H); j.valve.rotation.x = s.valve;
    j.pool.scale.y = 1 + 0.9 * pre + 0.2 * Math.sin(t * 2.1) - 0.7 * H; j.pool.position.y = 0.14 + 0.05 * pre - 0.04 * H;
    for (let i = 0; i < 3; i++) { const p = (t * (0.55 + 1.6 * pre) + i * 0.37) % 1, b = j['bub' + i]; b.scale.setScalar(0.3 + Math.sin(p * PI) * (0.9 + 0.8 * pre)); b.position.y = 0.03 + p * 0.05; }
    for (let c = 0; c < 4; c++) j['chunk' + c].position.y = 0.15 + (pre * 0.006 + kick * 0.02) * Math.sin(t * 61 + c * 1.7);
  };
  a.death = (k, st) => {                            // the well bursts: one last gush, the throat is blown off, the blocks fly
    const j = a.j, T = a.deathTime, t = k * T;
    if (!s.dead) {
      startDeath(a, 'burst'); const q = rng(5); s.parts = [];
      for (let c = 0; c < 4; c++) { const ac = (c + 0.5) / 4 * TAU; s.parts.push(flingPart(a.root, j['chunk' + c], Math.sin(ac) * q.range(1.2, 2.2), q.range(1.6, 2.6), Math.cos(ac) * q.range(1.2, 2.2), q.range(3, 6), 0.14, q)); }
      s.parts.push(flingPart(a.root, j.pipe, 0.5, 5.2, -0.4, 7, 0.12, q));
    }
    const sink = smooth(remap(k, 0.8, 1)) * 0.5;
    for (const p of s.parts) flightPart(p, t, sink);
    erupt(t, t * 3, 2.6);
    j.pool.scale.set(1 + 0.9 * EASE.out(sat(t / 0.6)), 0.5, 1 + 0.9 * EASE.out(sat(t / 0.6))); j.body.position.y = -sink;
    if (k >= 1) a.root.visible = false;
  };
  a.update({ t: 0, dt: 0, attack: -1, hurt: 9, spawn: 1 });
  return a;
}

// ---------------------------------------------------------------------------------------------------------------------
// Bone Pit
// ---------------------------------------------------------------------------------------------------------------------
// phase 0..1 = reach back and whip over (the skull leaves at exactly 1), 1..2 = follow through and reach for the next one
const THROW = move([
  [0.6, 'out', { A: -1.2, B: 0.1, H: -0.75, tw: 0.3, F: 1.25 }],
  [0.74, 'io', { A: -1.28, B: 0.06, H: -0.85, tw: 0.32 }],
  [1.0, 'in', { A: 0.5, B: 0.34, H: 0.55, tw: -0.12, F: 0.25 }],
  [1.25, 'out', { A: 0.58, B: 0.42, H: 0.55, tw: -0.2, F: 0.1 }],
  [1.7, 'io', { A: 0.1, B: 1.1, H: 0.6, tw: 0, F: 0.5 }],
], 2);
function buildBonepit(ctx) {
  const rig = new Rig(), r = rng(47), team = ctx.team, gore = ctx.gore !== false, earth = MAT.of(0x2b2622, 1), earthB = MAT.of(0x1c1917, 1);
  rig.joint('body');
  // the grave: a ring of thrown-up earth round a black hole
  rig.add('body', lathe([[0.76, 0], [0.7, 0.08], [0.56, 0.17], [0.46, 0.15], [0.4, 0.02], [0.4, -0.02]], earth, 16));
  rig.add('body', cyl(0.41, 0.41, 0.02, MAT.dark, 16), 0, 0.03, 0);
  rig.add('body', lathe([[0.42, 0.14], [0.36, 0.03]], earthB, 16));
  for (let i = 0; i < 6; i++) { const a = r() * TAU; rig.add('body', blob(r.range(0.07, 0.12), 0.06, r.range(0.07, 0.11), earthB, { detail: 1 }), Math.sin(a) * 0.63, 0.1, Math.cos(a) * 0.63); }
  // bones thrown up round the rim, and a rib cage half out of the dirt at the back
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * TAU + r.range(-0.2, 0.2), rad = r.range(0.52, 0.68), len = r.range(0.22, 0.36);
    rig.add('body', bone(len, 0.022, i % 3 ? MAT.bone : MAT.oldbone), Math.sin(a) * rad, 0.17 - (rad - 0.52) * 0.5, Math.cos(a) * rad, PI / 2 + r.range(-0.15, 0.15), a + PI / 2 + r.range(-0.6, 0.6), 0);
  }
  for (let i = 0; i < 4; i++) { const z = -0.5 + i * 0.075, h = 0.3 - Math.abs(i - 1.5) * 0.03; rig.add('body', rope([[-0.2, 0.1, z], [-0.22, 0.1 + h * 0.7, z], [-0.1, 0.1 + h, z], [0.04, 0.1 + h * 0.86, z + 0.01]], 0.016, MAT.oldbone, 5), -0.3, 0, -0.04, 0, 0.5, 0); }
  // loose skulls on the rim (they go flying when the pit dies)
  const SK = [[2.25, 0.6, 0.105], [2.75, 0.61, 0.09], [3.9, 0.6, 0.1], [5.4, 0.62, 0.095]];
  SK.forEach((p, i) => { rig.joint('sk' + i, 'body', Math.sin(p[0]) * p[1], 0.17 + p[2], Math.cos(p[0]) * p[1]); rig.add('sk' + i, GEAR.skull({ r: p[2], mat: i % 2 ? MAT.oldbone : MAT.bone }), 0, p[2], 0, r.range(-0.2, 0.1), p[0] + r.range(-0.5, 0.5), r.range(-0.2, 0.2)); });
  // a banner on a thigh bone, so you can tell whose dead these are
  rig.joint('pole', 'body', 0.5, 0.1, -0.46);
  rig.add('pole', bone(1.0, 0.028, MAT.oldbone)); rig.add('pole', at(bone(0.4, 0.02), -0.2, 0.93, 0, 0, 0, -PI / 2));
  rig.joint('flag', 'pole', 0, 0.92, 0.012);
  rig.add('flag', strip(0.32, 0.52, MAT.cloth(team), { ragged: 0.8, taper: 0.8, segs: 5, wave: 0.02, seed: 9 }));
  rig.add('flag', at(GEAR.skull({ r: 0.05 }), 0, -0.1, 0.02));
  // the arm: shoulder down in the dark, elbow, wrist, a hand big enough for a skull
  const L1 = 0.62, L2 = 0.56;
  rig.joint('armA', 'body', 0, 0.02, -0.1); rig.joint('armB', 'armA', 0, L1, 0); rig.joint('armH', 'armB', 0, L2, 0);
  rig.add('armA', bone(L1, 0.05, MAT.bone, 1.6));
  rig.add('armA', strap(0.062, 0.1, MAT.cloth(team, 0.9), { thick: 0.012, seg: 8 }), 0, L1 * 0.52, 0);
  rig.add('armA', at(strip(0.07, 0.2, MAT.cloth(team, 0.9), { ragged: 0.7, taper: 0.6 }), 0, L1 * 0.5, -0.062, -0.25, PI, 0));
  if (gore) { rig.add('armA', blob(0.05, 0.09, 0.035, MAT.flesh, { detail: 1 }), 0.03, L1 * 0.22, 0.025); rig.add('armB', blob(0.06, 0.05, 0.05, MAT.flesh, { detail: 1 }), 0, 0.0, -0.02); }
  rig.add('armB', at(bone(L2, 0.03, MAT.bone, 1.5), 0.038, 0, 0)); rig.add('armB', at(bone(L2, 0.026, MAT.oldbone, 1.5), -0.038, 0, 0.01));
  rig.add('armH', blob(0.085, 0.035, 0.06, MAT.bone, { detail: 1 }), 0, 0.0, 0);
  for (let i = 0; i < 4; i++) rig.add('armH', bone(0.11, 0.014, MAT.bone, 1.4), (i - 1.5) * 0.045, 0.02, 0, 0.12, 0, (i - 1.5) * -0.13);
  // fingers curl on two knuckles each; the thumb on one
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.058, n = 'fin' + i; rig.joint(n, 'armH', x, 0.128, 0.012).rotation.z = (i - 1.5) * -0.16; rig.joint(n + 'b', n, 0, 0.1, 0);
    rig.add(n, bone(0.1, 0.014, MAT.bone, 1.35)); rig.add(n + 'b', bone(0.075, 0.012, MAT.bone, 1.3)); rig.add(n + 'b', spike(0.012, 0.05, MAT.oldbone, 4), 0, 0.075, 0);
  }
  rig.joint('thumb', 'armH', 0.1, 0.03, 0.02).rotation.z = -0.9; rig.add('thumb', bone(0.09, 0.015, MAT.bone, 1.35)); rig.add('thumb', at(bone(0.07, 0.012, MAT.bone, 1.3), 0, 0.09, 0, 0.7));
  rig.joint('ammo', 'armH', 0, 0.2, 0.1);
  rig.add('ammo', GEAR.skull({ r: 0.1 }), 0, 0.09, -0.02, -0.5, 0, 0);
  const a = structure(rig, ctx, { radius: 0.7, height: 1.25, deathTime: 1.8 }), s = a.s, P = { A: 0, B: 0, H: 0, tw: 0, F: 0 };
  s.flag = 0; s.flagV = 0;
  const pose = () => {
    const j = a.j;
    j.armA.rotation.set(P.A, P.tw, 0, 'YXZ'); j.armB.rotation.x = P.B; j.armH.rotation.x = P.H;
    for (let i = 0; i < 4; i++) { j['fin' + i].rotation.x = P.F * (0.85 + i * 0.05); j['fin' + i + 'b'].rotation.x = P.F * 1.1; }
    j.thumb.rotation.x = P.F * 0.5;
  };
  a.update = st => {
    const t = st.t, u = st.u, j = a.j, int = (u && u.int) || 1.4, e = sinceAttack(st), shake = settle(a, st);
    surfaceFx(a.mat, st, 0, 47);
    if (st.frozen) return;
    // idle: the arm waits, weighing the skull, fingers drumming on it
    P.A = -0.2 + 0.05 * Math.sin(t * 1.1); P.B = 0.95 + 0.07 * Math.sin(t * 1.7 + 1); P.H = 0.35 + 0.12 * Math.sin(t * 2.3); P.tw = 0.12 * Math.sin(t * 0.6); P.F = 1.0 + 0.1 * Math.sin(t * 6.3);
    let held = 1;
    if (e < 90) {
      const hitT = st.attackHit ?? Math.min(0.4, int * 0.35), post = clamp(int - hitT, 0.3, 0.75), p = e < hitT ? e / hitT : 1 + (e - hitT) / post;
      if (p < 2) playMove(THROW, p, P);
      held = p < 1 ? 1 : EASE.back(remap(e, hitT + post * 0.72, hitT + post));          // the next skull comes up into the hand
    }
    P.A -= shake * 0.25; P.B += shake * 0.3;
    pose();
    j.ammo.visible = held > 0.02; j.ammo.scale.setScalar(Math.max(0.02, held));
    const sway = 0.1 * Math.sin(t * 1.3) + 0.05 * Math.sin(t * 2.9) + shake * 0.3 * Math.sin(t * 20);
    s.flagV += ((sway - s.flag) * 40 - s.flagV * 5) * Math.min(st.dt, 0.034); s.flag += s.flagV * Math.min(st.dt, 0.034);
    j.flag.rotation.x = s.flag; j.pole.rotation.z = 0.06 + shake * 0.05 * Math.sin(t * 31);
  };
  a.death = (k, st) => {                            // the arm goes slack and drops across the rim; the skulls and the banner go
    const j = a.j, T = a.deathTime, t = k * T;
    if (!s.dead) {
      startDeath(a, 'collapse'); const q = rng(8); s.parts = []; s.A0 = P.A; s.B0 = P.B; s.H0 = P.H;
      for (let i = 0; i < SK.length; i++) s.parts.push(flingPart(a.root, j['sk' + i], Math.sin(SK[i][0]) * q.range(1, 2), q.range(1.8, 3.2), Math.cos(SK[i][0]) * q.range(1, 2), q.range(4, 8), 0.09, q));
      s.parts.push(flingPart(a.root, j.ammo, 0.3, 2.6, 1.3, 6, 0.09, q));
    }
    const sink = smooth(remap(k, 0.8, 1)) * 0.6, f = EASE.bounce(sat((t - 0.15) / 0.75)), g = sat(t / 0.2);
    P.A = lerp(lerp(s.A0, -0.5, g), 1.42, f); P.B = lerp(lerp(s.B0, 0.5, g), 0.12, f); P.H = lerp(s.H0, 0.35, f); P.tw = -0.35 * f; P.F = lerp(1, 0.35, f);
    pose();
    for (const p of s.parts) flightPart(p, t, sink);
    j.pole.rotation.z = 0.06 + 1.45 * EASE.bounce(sat((t - 0.1) / 0.9)); j.flag.rotation.x = -0.8 * sat(t / 0.9);
    j.body.position.y = -sink;
    if (k >= 1) a.root.visible = false;
  };
  a.update({ t: 0, dt: 0, attack: -1, hurt: 9, spawn: 1 });
  return a;
}

// ---------------------------------------------------------------------------------------------------------------------
// Scorchlight
// ---------------------------------------------------------------------------------------------------------------------
const BEAM = {};
const EYE_Y = 1.98, REACH = 5.8;
function beamParts() {
  if (BEAM.core) return BEAM;
  const L = Math.hypot(REACH, EYE_Y - 0.05) - 0.3, tube = (r0, r1) => { const g = new THREE.CylinderGeometry(r1, r0, L, 8, 1, true); g.rotateX(PI / 2); g.translate(0, 0, L / 2 + 0.3); return g; };
  const m = (hex, op) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
  BEAM.L = L; BEAM.core = tube(0.018, 0.034); BEAM.halo = tube(0.05, 0.1);
  BEAM.coreMat = m(0xffc98a, 0.85); BEAM.haloMat = m(0xff4d12, 0.3); BEAM.lineMat = m(0xff5a14, 0.34); BEAM.spotMat = m(0xff8a3c, 0.5);
  BEAM.line = new THREE.PlaneGeometry(0.07, REACH - 0.75); BEAM.line.rotateX(-PI / 2); BEAM.line.translate(0, 0, (REACH + 0.75) / 2);
  BEAM.spot = new THREE.CircleGeometry(0.2, 16); BEAM.spot.rotateX(-PI / 2); BEAM.spot.translate(0, 0, REACH);
  return BEAM;
}
function buildScorch(ctx) {
  const rig = new Rig(), r = rng(63), team = ctx.team, gore = ctx.gore !== false, stoneD = MAT.of(0x3a3734, 0.9), stoneE = MAT.of(0x4b4743, 0.92);
  rig.joint('body'); rig.joint('tower', 'body');
  // footing and a tapered, iron-bound watch post
  rig.add('body', cyl(0.52, 0.6, 0.2, MAT.stone, 8), 0, 0.1, 0, 0, PI / 8); rig.add('tower', cyl(0.4, 0.46, 0.18, stoneE, 8), 0, 0.29, 0);
  rig.add('tower', lathe([[0.33, 0.36], [0.26, 0.95], [0.21, 1.42], [0.29, 1.5], [0.3, 1.6], [0.22, 1.62]], stoneD, 8));
  for (const [y, rr] of [[0.56, 0.315], [1.0, 0.262], [1.38, 0.222]]) { rig.add('tower', strap(rr, 0.055, MAT.blackiron, { seg: 8, thick: 0.016 }), 0, y, 0); rig.add('tower', rivets(8, rr + 0.016, 0.014, MAT.iron, { y }), 0, 0, 0, 0, PI / 8); }
  rig.add('tower', strap(0.248, 0.09, MAT.paint(team, 0.85), { seg: 8, thick: 0.012 }), 0, 1.16, 0);
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + PI / 8; rig.add('tower', spike(0.03, 0.2, MAT.blackiron, 4), Math.sin(a) * 0.27, 1.56, Math.cos(a) * 0.27, 0.95, a, 0, 1); }
  for (const s of [1, -1]) rig.add('tower', at(strip(0.2, 0.52, MAT.cloth(team), { ragged: 0.7, taper: 0.7, seed: 3 + s }), 0, 0, 0, 0.16), s * 0.235, 1.36, 0, 0, s * PI / 2, 0);
  if (gore) for (let i = 0; i < 3; i++) { const a = r() * TAU; rig.add('tower', blob(0.035, 0.16, 0.012, MAT.dryblood, { detail: 1 }), Math.sin(a) * 0.245, 1.3 - i * 0.1, Math.cos(a) * 0.245, -0.12, a, 0); }
  // the head turns as one: an iron fork, the eye on its axle, and the beam
  rig.joint('turn', 'tower');
  rig.add('turn', box(0.3, 0.1, 0.24, MAT.blackiron, 0.02), 0, 1.66, 0);
  for (const s of [1, -1]) {
    rig.add('turn', rope([[s * 0.12, 1.66, 0], [s * 0.34, 1.7, 0], [s * 0.4, 1.86, 0], [s * 0.4, 2.02, 0]], 0.035, MAT.blackiron, 6));
    rig.add('turn', cyl(0.026, 0.026, 0.12, MAT.iron, 6), s * 0.35, EYE_Y, 0, 0, 0, PI / 2); rig.add('turn', ball(0.05, MAT.iron, 1), s * 0.41, EYE_Y + 0.02, 0);
  }
  rig.joint('eye', 'turn', 0, EYE_Y, 0);
  const red = new THREE.Color(0x7a0d0a);
  rig.add('eye', blob(0.3, 0.3, 0.3, MAT.eye, { detail: 3, paint(c, p, u) {           // bloodshot: veins crawl in from the back
    const an = Math.atan2(u.y, u.x), back = smooth(remap(-u.z, -0.25, 0.45)), v = sat(0.9 - u.z * 1.3) * Math.pow(sat(0.5 + 0.5 * Math.sin(an * 11 + Math.sin(an * 4) * 2.2)), 3) * 0.75; c.lerp(red, Math.max(sat(v) * (1 - back), back * 0.92)); } }));
  rig.add('eye', blob(0.172, 0.172, 0.06, MAT.of(0x4a1206, 0.4), { detail: 2 }), 0, 0, 0.248);
  rig.joint('iris', 'eye', 0, 0, 0.262);
  rig.add('iris', blob(0.15, 0.15, 0.05, MAT.glow(0xff5a14, 0.75), { detail: 2, paint(c, p, u) { const k = Math.hypot(u.x, u.y); c.multiplyScalar(0.45 + 0.75 * k * k); } }));
  rig.joint('pupil', 'iris', 0, 0, 0.034); rig.add('pupil', blob(0.045, 0.105, 0.022, MAT.dark, { detail: 1 }));
  rig.add('eye', rope([[0, 0, -0.27], [0.02, -0.1, -0.34], [0, -0.24, -0.2], [0, -0.3, -0.05]], 0.04, gore ? MAT.flesh : MAT.hide, 6));
  // the lids, pulled back and nailed to an iron ring
  const lidM = MAT.skin('ruddy'), rimM = MAT.flesh;
  rig.add('eye', strap(0.345, 0.05, MAT.blackiron, { thick: 0.026, seg: 16 }), 0, 0, 0.02, PI / 2);
  for (const s of [1, -1]) {
    rig.add('eye', blob(0.318, 0.318, 0.318, lidM, { detail: 3, keep: (p, u) => s * u.y > 0.56 && u.z > -0.45, paint(c, p, u) { if (s * u.y < 0.68) c.copy(rimM.userData.paint.c); } }));
    for (let i = -1; i <= 1; i++) { const an = i * 0.42; rig.add('eye', grp(at(cyl(0.011, 0.011, 0.17, MAT.iron, 5), 0, 0, 0), at(cyl(0.028, 0.028, 0.012, MAT.iron, 6), 0, 0.085, 0)), Math.sin(an) * 0.3, s * Math.cos(an) * 0.3, 0.14, s > 0 ? -0.75 : PI + 0.75, 0, -s * an * 0.8); }
  }
  if (gore) { rig.add('eye', blob(0.028, 0.12, 0.02, MAT.blood, { detail: 1 }), 0.09, -0.3, 0.12, 0.3); rig.add('turn', blob(0.1, 0.02, 0.08, MAT.blood, { detail: 1 }), 0.05, 1.715, 0.07); }
  const a = structure(rig, ctx, { radius: 0.65, height: 2.3, deathTime: 2.0 }), s = a.s, B = beamParts(), j = a.j;
  const aim = new THREE.Group(); aim.position.set(0, EYE_Y, 0); aim.rotation.x = Math.atan2(EYE_Y - 0.05, REACH); aim.userData.keep = true; j.turn.add(aim);
  const mk = (g, m, parent) => { const o = new THREE.Mesh(g, m); o.userData.keep = true; o.frustumCulled = false; o.renderOrder = 5; parent.add(o); return o; };
  const core = mk(B.core, B.coreMat, aim), halo = mk(B.halo, B.haloMat, aim), line = mk(B.line, B.lineMat, j.turn), spot = mk(B.spot, B.spotMat, j.turn);
  line.position.y = 0.035; spot.position.y = 0.04;
  const lit = on => { core.visible = halo.visible = line.visible = spot.visible = on; };
  s.yaw = null; s.on = 0;
  a.update = st => {
    const t = st.t, u = st.u, shake = settle(a, st);
    surfaceFx(a.mat, st, 0, 63);
    if (st.frozen) { lit(false); return; }
    // where the engine's beam points, in the field's space, less however far the stage has turned the root
    const want = u && u.a != null && (u.a || u.b) ? Math.atan2(u.a, -u.b) - a.root.rotation.y : t * (TAU / 4);
    if (s.yaw == null) s.yaw = want;
    let d = (want - s.yaw) % TAU; if (d > PI) d -= TAU; else if (d < -PI) d += TAU;
    s.yaw += d * sat(st.dt * 18 + (st.dt <= 0 ? 1 : 0));                                 // smooths the engine's 20 steps a second
    j.turn.rotation.y = s.yaw;
    const awake = (st.spawn ?? 1) >= 1 && !st.stunned;
    s.on += ((awake ? 1 : 0) - s.on) * sat(st.dt * 9 + (st.dt <= 0 ? 1 : 0));
    const h = st.hurt ?? 9, wince = h < 0.35 ? 1 - h / 0.35 : 0;
    j.eye.rotation.set(aim.rotation.x + 0.012 * Math.sin(t * 9.1) + wince * 0.08 * Math.sin(t * 60), 0.012 * Math.sin(t * 7.3), 0.02 * Math.sin(t * 1.3));
    j.pupil.scale.set(1 - 0.5 * wince + 0.1 * Math.sin(t * 3.1), 1 - 0.3 * wince, 1); j.iris.scale.setScalar(1 + 0.05 * Math.sin(t * 5.3) + 0.12 * wince);
    lit(s.on > 0.03);
    if (s.on > 0.03) {
      const f = 1 + 0.14 * Math.sin(t * 37) + 0.08 * Math.sin(t * 59 + 1), w = s.on;
      core.scale.set(f * w, f * w, 1); halo.scale.set((1.1 - 0.1 * f) * w, (1.1 - 0.1 * f) * w, 1); line.scale.x = w * (0.85 + 0.15 * f); spot.scale.set(w * f, 1, w * f); spot.position.z = REACH * (1 - w * f);
    }
  };
  a.death = (k, st) => {                            // the eye bursts off its axle; the post cracks at the foot and comes down
    const T = a.deathTime, t = k * T;
    if (!s.dead) { startDeath(a, 'topple'); lit(false); const q = rng(4); s.parts = [flingPart(a.root, j.eye, Math.sin(s.yaw || 0) * 1.6, 3.4, Math.cos(s.yaw || 0) * 1.6, 6, 0.3, q)]; s.side = q() < 0.5 ? 1 : -1; }
    const sink = smooth(remap(k, 0.84, 1)) * 1.0, f = EASE.bounce(sat((t - 0.25) / 0.85));
    flightPart(s.parts[0], t, sink); s.parts[0].o.scale.setScalar(1 - 0.25 * smooth(remap(t, 0.5, 0.9)));
    j.tower.position.y = 0.2; j.tower.rotation.z = s.side * (0.04 * Math.sin(t * 30) * (1 - sat(t / 0.3)) + 1.5 * f); j.tower.position.y = 0.0 + 0.2 * f;
    j.body.position.y = -sink;
    if (k >= 1) a.root.visible = false;
  };
  a.update({ t: 0, dt: 0, attack: -1, hurt: 9, spawn: 1 });
  return a;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------------------------------------------------
// Tower Maniac: the wiry lunatic who rides the Dreadhulk's top deck and climbs down, still shooting, when it falls.
function buildManiac(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 21, height: 1.44, heads: 4.5, bulk: 0.8, hunch: 0.22, arms: 1.12, legs: 0.43, hands: 1.45, shoulders: 0.95, radius: 0.36,
    skin: 'tan', gait: 'sneak', hold: { L: 'bow', R: 'side' }, attack: 'bow', look: { legs: MAT.rag(0x3a3129), feet: MAT.skin('tan'), torso: MAT.rag(0x57493a), pelvis: MAT.rag(0x3a3129) },
    face: { mad: 1, eye: 1.3, teeth: 8, bad: 0.85, tongue: 'loll', hair: 'wild', hairHex: 0x231a14, beard: 'stubble', jaw: 1.05, chin: 0.35, nose: 1.35, ears: 1.5, brow: 1.2 } });
  const D = h.D;
  h.belt({ buckle: MAT.iron }).tabard({ w: D.hip * 1.7, len: D.thigh * 0.95 }).wraps('elbow', { n: 3, mat: MAT.rag(0x8a7f6c) }).wraps('knee', { n: 2, mat: MAT.rag(0x8a7f6c) });
  h.add('chest', strap(D.sh * 1.0, 0.05, MAT.leather, { flat: D.depth * 1.3 / (D.sh * 1.0), thick: 0.016 }), 0, D.T * 0.2, 0, 0, 0, 0.6);
  h.add('chest', rivets(5, D.depth * 1.36, 0.013, MAT.iron, { arc: 1.2 }), 0, D.T * 0.2, 0, 0, 0, 0.6);
  h.add('back', GEAR.quiver({ team: ctx.team }), -0.06, 0.02, -0.03, 0.1, 0, 0.5);
  h.add('helm', strap(D.R * 0.93, D.R * 0.24, MAT.cloth(ctx.team), { flat: 1.08, thick: 0.01 }), 0, D.R * 0.2, -D.R * 0.03);            // headband
  h.add('helm', at(strip(D.R * 0.3, D.R * 1.2, MAT.cloth(ctx.team), { ragged: 0.6, taper: 0.6 }), 0, 0, 0, -0.5), -D.R * 0.3, D.R * 0.2, -D.R * 0.95, 0, PI, 0);
  h.hold('L', GEAR.bow({ h: 0.86, mat: MAT.oldbone }));
  h.dangle('belt', GEAR.skull({ r: 0.05 }), { x: 0.16, y: -0.01, z: 0.08 });
  return h.finish();
}

// Risen: an enemy the Bone Pit kept. Mostly skeleton now, still wearing the face, held together by spite.
function buildRisen(ctx) {
  const gore = ctx.gore !== false, B = MAT.bone, O = MAT.oldbone;
  const h = makeHumanoid({ ...ctx, seed: 44, height: 1.6, heads: 5.0, bulk: 0.8, hunch: 0.32, arms: 1.14, legs: 0.46, shoulders: 0.92, radius: 0.36, body: false,
    gait: 'shamble', hold: { R: 'claw', L: 'claw' }, attack: ['claw', 'bite'], deaths: ['collapse', 'burst', 'decap', 'knockback'],
    face: { skin: 0xbfb598, mad: 1, eye: 1.2, teeth: 9, bad: 0.55, jaw: 1.08, chin: 0.5, brow: 1.35, nose: 0.4, ears: 0.01, hair: 'bald', paint: 'skull', grin: 1 } });
  const D = h.D, H = D.H;
  // spine, pelvis, rib cage
  for (let i = 0; i < 3; i++) h.add('spine', blob(0.024, 0.022, 0.026, O, { detail: 1 }), 0, D.T * (-0.02 + i * 0.13), -D.depth * 0.25);
  for (let i = 0; i < 3; i++) h.add('chest', blob(0.024, 0.022, 0.026, O, { detail: 1 }), 0, D.T * (-0.02 + i * 0.15), -D.depth * 0.5);
  h.add('hips', blob(D.hip * 1.75, 0.052 * H, D.depth * 0.7, B, { detail: 2, deform(p, u) { p.y += Math.abs(u.x) * 0.03 * H; if (u.y < 0) p.x *= 0.7; if (u.z > 0.2 && Math.abs(u.x) < 0.45) p.z *= 0.45; } }), 0, 0.018 * H, 0);
  h.add('hips', cyl(0.02, 0.024, 0.07 * H, O, 6), 0, 0.045 * H, -D.depth * 0.25);
  const rw = D.sh * 0.78, rd = D.depth * 1.05;
  for (let i = 0; i < 5; i++) {
    const y = D.T * (0.42 - i * 0.105), w = rw * (1 - 0.06 * Math.abs(i - 1.5)), open = i > 2 ? 0.25 + (i - 2) * 0.2 : 0.04;
    for (const s of [1, -1]) h.add('chest', rope([[s * 0.015, y + 0.02, -rd * 0.55], [s * w * 0.8, y + 0.01, -rd * 0.5], [s * w, y - 0.02, 0.0], [s * w * 0.75, y - 0.05, rd * 0.7], [s * w * open, y - 0.06, rd * 0.92]], 0.011 * H, i % 2 ? B : O, 5));
  }
  h.add('chest', box(0.04, D.T * 0.36, 0.02, B, 0.008), 0, D.T * 0.24, rd * 0.93, -0.1);
  h.add('chest', rope([[-D.sh * 0.98, D.T * 0.42, 0], [-D.sh * 0.5, D.T * 0.46, rd * 0.55], [0, D.T * 0.43, rd * 0.8], [D.sh * 0.5, D.T * 0.46, rd * 0.55], [D.sh * 0.98, D.T * 0.42, 0]], 0.0085 * H, B, 5));
  h.add('neck', cyl(0.02, 0.024, D.neckLen + D.R * 0.5, O, 6), 0, D.neckLen * 0.5 + D.R * 0.05, 0);
  if (gore) { h.add('chest', blob(0.05, 0.065, 0.045, MAT.flesh, { detail: 1 }), 0.025, D.T * 0.22, 0.01); h.add('chest', blob(D.sh * 0.5, D.T * 0.14, 0.02, MAT.of(0x5b3b34, 0.7), { detail: 1 }), -D.sh * 0.3, D.T * 0.34, rd * 0.86, 0, -0.5, 0.3); }
  // limbs: bare bone, knuckled
  const down = (len, rr, m, kn) => grp(at(bone(len, rr, m, kn), 0, -len, 0));
  h.both('arm', () => grp(down(D.upper, 0.017 * H, B, 1.6), at(blob(0.022 * H, 0.02 * H, 0.022 * H, O, { detail: 1 }), 0, 0, 0)));
  h.both('elbow', s => grp(at(down(D.fore, 0.011 * H, B, 1.5), s * 0.011 * H, 0, 0), at(down(D.fore, 0.0095 * H, O, 1.5), -s * 0.011 * H, 0, 0.004)));
  h.both('hand', s => { const g = new THREE.Group(), hl = D.hand; g.add(at(box(hl * 0.25, hl * 0.5, hl * 0.8, B, hl * 0.08), 0, -hl * 0.3, 0));
    for (let i = 0; i < 4; i++) { g.add(at(down(hl * 0.42, hl * 0.06, B, 1.4), 0, -hl * 0.55, (i - 1.5) * hl * 0.22, (i - 1.5) * 0.28, 0, -s * 0.35)); g.add(at(spike(hl * 0.05, hl * 0.42, O, 4), -s * hl * 0.15, -hl * 0.95, (i - 1.5) * hl * 0.33, (i - 1.5) * 0.28, 0, PI + s * 1.0)); }
    g.add(at(down(hl * 0.4, hl * 0.05, B, 1.4), -s * hl * 0.05, -hl * 0.2, hl * 0.42, -1.0, 0, -s * 0.4)); return g; });
  h.both('leg', () => down(D.thigh, 0.021 * H, B, 1.65));
  h.both('knee', s => grp(at(down(D.shin, 0.016 * H, B, 1.5), 0, 0, 0), at(down(D.shin * 0.96, 0.008 * H, O, 1.3), s * 0.02 * H, -D.shin * 0.02, -0.004 * H), at(blob(0.018 * H, 0.02 * H, 0.014 * H, O, { detail: 1 }), 0, 0, 0.016 * H)));
  h.both('foot', () => grp(at(blob(D.footLen * 0.17, D.ankleH * 0.9, D.footLen * 0.3, B, { detail: 1 }), 0, -D.ankleH * 0.35, D.footLen * 0.02),
    ...[-1, 0, 1].map(i => at(bone(D.footLen * 0.48, D.footLen * 0.04, i ? O : B, 1.3), i * D.footLen * 0.1, -D.ankleH * 0.6, D.footLen * 0.14, PI / 2 - 0.1, i * 0.2, 0))));
  // what is left of his kit, in the new owner's colour
  h.belt({ mat: MAT.rope, buckle: MAT.oldbone }).tabard({ w: D.hip * 1.9, len: D.thigh * 0.9 });
  h.add('armL', strap(0.021 * H, 0.03 * H, MAT.cloth(ctx.team), { seg: 8, thick: 0.008 }), 0, -D.upper * 0.45, 0);
  h.add('armL', at(strip(0.035 * H, 0.1 * H, MAT.cloth(ctx.team), { ragged: 0.7, taper: 0.5 }), 0, 0, 0, 0.2), 0.02 * H, -D.upper * 0.45, 0, 0, PI / 2, 0);
  h.cloth('chest', { w: D.sh * 0.7, len: D.T * 0.9, mat: MAT.rag(0x4a4238), y: D.T * 0.4, z: -rd * 0.62, ry: PI, ragged: 0.9, taper: 0.6, segs: 2 });
  h.onPose = P => { P.nRoll += 0.18; P.jaw = Math.max(P.jaw, 0.25); };
  return h.finish();
}

// Hangman: what grows where the Hanging Wood takes root. The rope held; the neck did not. Bark is creeping over him.
function buildHangman(ctx) {
  const bark = MAT.of(0x3b3026, 0.95), moss = MAT.of(0x46512a, 1), gore = ctx.gore !== false;
  const h = makeHumanoid({ ...ctx, seed: 57, height: 1.96, heads: 6.0, bulk: 1.08, hunch: 0.2, arms: 1.16, shoulders: 1.06, hands: 1.45, legs: 0.48, radius: 0.45,
    skin: 0x7f8676, gait: { ...{ stride: 0.86, bob: 1.2, sway: 2.0, hip: 0.9, arm: 0.5, lean: 0.12, crouch: 0.05, stance: 1.2, kneeOut: 0.2, lift: 0.7, toeOut: 0.25, stagger: 0.12 } },
    hold: { R: 'low', L: 'side' }, attack: ['smash', 'chop'], look: { legs: MAT.rag(0x2c2925), feet: bark, forearms: bark, shins: bark, torso: MAT.rag(0x5a5346) },
    face: { mad: 0.85, eye: 1.1, teeth: 6, bad: 1, tongue: 'loll', hair: 'long', hairHex: 0x2a2620, beard: 'stubble', jaw: 1.1, chin: 0.7, brow: 1.3, nose: 1.1 } });
  const D = h.D;
  h.belt({ mat: MAT.rope, buckle: MAT.rust }).tabard({ w: D.hip * 2.2, len: D.thigh * 1.25 }).skirt({ n: 7, len: D.thigh * 0.7, mat: MAT.rag(0x4a4439) });
  h.wraps('elbow', { n: 4, mat: MAT.darkwood }).wraps('knee', { n: 3, mat: MAT.darkwood });
  // the noose, and the length that snapped
  h.add('neck', strap(D.rNeck * 1.22, 0.035, MAT.rope, { thick: 0.016, seg: 10 }), 0, D.neckLen * 0.4, 0, 0.12, 0, 0.1);
  h.add('neck', strap(D.rNeck * 1.2, 0.03, MAT.rope, { thick: 0.016, seg: 10 }), 0, D.neckLen * 0.4 + 0.035, 0, -0.08, 0, -0.06);
  h.add('neck', blob(0.04, 0.075, 0.04, MAT.rope, { detail: 1 }), -D.rNeck * 1.25, D.neckLen * 0.4 + 0.05, -0.01, 0, 0, 0.25);
  h.dangle('neck', grp(rope([[0, 0, 0], [0.015, -0.16, 0.01], [-0.01, -0.34, 0], [0.01, -0.5, 0.01]], 0.017, MAT.rope, 5), at(spike(0.02, 0.06, MAT.rope, 5), 0.01, -0.5, 0.01, PI)), { x: -D.rNeck * 1.3, y: D.neckLen * 0.4, z: 0.02, swing: 1.3 });
  // a dead bough through the left shoulder, moss on the right
  h.add('shoulderL', grp(at(taper(0.5, 0.05, 0.022, bark, { seg: 6 }), 0, 0.5, 0), at(taper(0.26, 0.026, 0.01, bark, { seg: 5 }), 0.0, 0.3, 0, 0, 0, -0.9, 1), at(taper(0.2, 0.02, 0.008, bark, { seg: 5 }), 0, 0.42, 0, 0.8, 0, 0.5), at(blob(0.075, 0.05, 0.07, bark, { detail: 1 }), 0, 0.0, 0)), D.sh * 0.42, D.rArm * 0.5, -0.04, -0.35, 0, -0.4);
  h.add('shoulderR', blob(D.rArm * 1.5, D.rArm * 0.7, D.rArm * 1.5, moss, { detail: 1 }), -D.sh * 0.62, D.rArm * 0.95, 0);
  h.add('chest', blob(D.sh * 0.5, D.T * 0.1, D.depth * 0.6, moss, { detail: 1 }), -D.sh * 0.2, D.T * 0.5, -D.depth * 0.6);
  h.add('armL', at(strip(0.06, 0.2, MAT.cloth(ctx.team), { ragged: 0.7, taper: 0.5 }), 0, 0, 0, 0.2), D.rArm * 1.05, -D.upper * 0.55, 0, 0, PI / 2, 0);
  h.add('armL', strap(D.rArm * 1.02, 0.05, MAT.cloth(ctx.team), { seg: 8, thick: 0.01 }), 0, -D.upper * 0.55, 0);
  // the gallows beam he was hanged from, iron bracket and all
  const beam = grp(at(box(0.085, 1.0, 0.085, MAT.darkwood, 0.012), 0, 0.42, 0), at(box(0.1, 0.1, 0.34, MAT.darkwood, 0.012), 0, 0.86, 0.12), at(box(0.11, 0.05, 0.11, MAT.blackiron, 0.01), 0, 0.7, 0), at(box(0.11, 0.05, 0.11, MAT.blackiron, 0.01), 0, 0.2, 0),
    at(box(0.03, 0.3, 0.03, MAT.blackiron, 0.006), 0, 0.72, 0.13, 0.8), at(rope([[0, 0.83, 0.26], [0, 0.72, 0.27], [0.01, 0.6, 0.26]], 0.014, MAT.rope, 5)), at(spike(0.022, 0.1, MAT.rust, 4), 0, 0.86, 0.29, PI / 2));
  h.hold('R', beam);
  h.onPose = P => { P.nRoll += 0.55; P.nPitch += 0.1; P.jaw = Math.max(P.jaw, 0.3); };          // his neck is broken: the head lies on his shoulder
  return h.finish();
}

const once = (id, build) => ctx => prefab(id + ':' + (ctx.team || 'me') + (ctx.gore === false ? 0 : 1), () => build(ctx));
export const UNITS = {
  geyser: ctx => buildGeyser(ctx),
  bonepit: ctx => buildBonepit(ctx),
  scorch: ctx => buildScorch(ctx),
  maniac: once('maniac', buildManiac),
  risen: once('risen', buildRisen),
  hangman: once('hangman', buildHangman),
};
