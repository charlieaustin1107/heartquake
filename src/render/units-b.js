// HEARTQUAKE fighters, set B: bloat, obsidian, hivemaw, mortar, voidpriest, gallows, wyrm, hulk, surgeon and the tokens
// bolter, kevin, hornet. Every design here is our own. Each entry of UNITS is ctx => actor (see kit.js for the contract).
//
// Card-specific state the actors read from st.u / st.S (all optional: without them the actor shows its normal state):
//   gallows   u.a           stilt chops left, 6..0 (the stilts are cut shorter one chop at a time); u.toppled picks the death
//   mortar    u.b > S.t     clamped shut inside his shell
//   bloat     u.born, S.t   where he is in the 4.5 second cycle of pumping up and letting go of a Kevin
//   hulk      u.b           which tower maniac shot last (flips at every shot)
import * as THREE from '../../vendor/three.min.js';
import { clamp, sat, lerp, smooth, remap, hash, rng, EASE, spring, MAT, at, grp, box, cyl, taper, lathe, blob, ball, spike, plate, strap, rivets,
  studs, rope, chain, strip, blade, bake, ownPaint, GEAR, GAITS, makeHumanoid, buildHead, poseFace, faceLife, makeQuadruped, makeFlyer, prefab,
  Rig, move, POSE_KEYS, surfaceFx, spawnPool, flingPart, flightPart } from './kit.js';

const PI = Math.PI, TAU = PI * 2;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const XA = new THREE.Vector3(1, 0, 0);

// ---- shared pieces --------------------------------------------------------------------------------------------------
const MIRROR = MAT.of(0xb4bec6, 0.16, 1);            // polished steel
const OBS = MAT.of(0x17171f, 0.12, 0.7);              // polished obsidian plate
const MAIL = MAT.of(0x2c2d35, 0.6, 0.55);            // dark mail under it
const COMB = MAT.of(0xc08a2a, 0.5);                  // hornet comb
const WAX = MAT.of(0x6e4a16, 0.6);
const GLASS = MAT.of(0x6a0508, 0.08, 0.1);           // a jar of blood
const VOID = MAT.of(0x030305, 0.15, 0.2);
const VIOLET = 0x8a5cff, STORM = 0xa9d2ff;

// prefab + per-instance hooks: `dress(actor)` runs on every clone (hooks and state are per actor).
function make(key, ctx, build, dress) { const a = prefab(key + ':' + ctx.team + (ctx.gore === false ? 0 : 1), () => build(ctx)); if (dress) dress(a, ctx); return a; }
// seconds from the start of the swing to the blow, as the kit works it out
const hitTime = st => st.attackHit ?? (st.u && st.u.int ? Math.min(0.4, st.u.int * 0.35) : Math.min(0.4, (st.attackDur || 1) * 0.35));
const hurtAmt = (st, len = 0.45) => { const h = st.hurt ?? 9; return h < len ? Math.min(1, h / 0.04) * (1 - h / len) * (1 - h / len) : 0; };
function copyPose(P, Q) { for (let i = 0; i < POSE_KEYS.length; i++) { const k = POSE_KEYS[i]; P[k] = Q[k]; } return P; }
// start and end of a hand-made death on a kit actor
function deathStart(a) { if (a.pool) { a.root.remove(a.pool); a.pool = null; } if (!a.s.dead) a.s.dead = { custom: true }; a.wounds = a.wounds || []; a.root.updateWorldMatrix(true, true); }
function deathEnd(a, k, t) { if (a.mat) { a.mat.emissive.setRGB(0, 0, 0); const d = 1 - 0.25 * sat(t); a.mat.color.setRGB(d, d, d); } a.root.visible = k < 0.995; }
const sinkAt = (k, depth) => smooth(remap(k, 0.84, 1)) * depth;
// stitches across a seam: short threads at each point, lying on a body whose centre is c
function stitches(points, c, len, thick, mat = MAT.rope) {
  const g = new THREE.Group(), t = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < points.length; i++) {
    const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); n.set(p[0] - c[0], p[1] - c[1], p[2] - c[2]).normalize(); d.crossVectors(t, n).normalize();
    const m = box(len, thick, thick, mat, 0); m.position.set(p[0] + n.x * thick * 0.2, p[1] + n.y * thick * 0.2, p[2] + n.z * thick * 0.2); m.quaternion.setFromUnitVectors(XA, d); g.add(m);
  }
  g.add(rope(points, thick * 0.45, MAT.dark, 4));
  return g;
}

// =====================================================================================================================
// KEVIN: a corpse so full of gas that it floats. Built twice: a small still one on the herder's rope, and the token.
// =====================================================================================================================
const KEVIN_SKIN = 0x8e9a86, KEVIN_LOW = new THREE.Color(0x5d4f63);
function kevinBelly(r) {
  const g = new THREE.Group(), skin = MAT.skin(KEVIN_SKIN);
  g.add(blob(r, r * 1.06, r * 0.98, skin, { detail: 3,
    deform(p, u) { if (u.y > 0.55) { p.x *= 0.93; p.z *= 0.93; } if (u.z > 0.2) p.z *= 1 + 0.08 * sat(0.6 - Math.abs(u.y)); },
    paint(c, p, u) { c.lerp(KEVIN_LOW, 0.55 * sat(-u.y * 0.9 + 0.05)); c.multiplyScalar(0.86 + 0.14 * sat(u.y + 0.6)); } }));
  const seam = []; for (let i = 0; i <= 8; i++) { const a = lerp(-0.95, 1.05, i / 8); seam.push([0, Math.sin(a) * r * 1.07, Math.cos(a) * r * 1.07]); }
  g.add(stitches(seam, [0, 0, 0], r * 0.2, r * 0.035));
  g.add(at(ball(r * 0.07, skin, 1), 0, -r * 0.2, r * 1.03));
  return g;
}
function kevinLimb(len, r, skin, foot) {
  const g = new THREE.Group();
  g.add(taper(len, r, r * 0.62, skin, { seg: 8, bulge: r * 0.25, at: 0.3 }));
  g.add(at(foot ? blob(r * 0.6, r * 0.42, r * 1.1, skin, { detail: 1 }) : blob(r * 0.6, r * 0.75, r * 0.5, skin, { detail: 1 }), 0, -len - r * 0.3, foot ? r * 0.45 : 0));
  return g;
}
// the still one: one lump, no joints
function kevinFigure(r, team) {
  const g = new THREE.Group(), skin = MAT.skin(KEVIN_SKIN);
  g.add(kevinBelly(r));
  for (const s of [1, -1]) {
    g.add(at(kevinLimb(r * 0.62, r * 0.2, skin, false), s * r * 0.86, r * 0.34, 0, 0, 0, s * (PI / 2 + 0.4)));
    g.add(at(kevinLimb(r * 0.7, r * 0.23, skin, true), s * r * 0.42, -r * 0.88, 0, 0, 0, s * 0.5));
    g.add(at(ball(r * 0.075, MAT.eye, 1), s * r * 0.13, r * 1.12, r * 0.48)); g.add(at(ball(r * 0.035, MAT.dark, 1), s * r * 0.14, r * 1.125, r * 0.545));
  }
  g.add(at(blob(r * 0.3, r * 0.32, r * 0.3, skin, { detail: 2 }), 0, r * 1.06, r * 0.26));
  g.add(at(box(r * 0.26, r * 0.07, r * 0.05, MAT.dark, 0.01), 0, r * 0.93, r * 0.52, 0.2));
  g.add(at(strap(r * 0.985, r * 0.13, MAT.cloth(team), { seg: 18, thick: r * 0.035 }), 0, -r * 0.28, 0));
  return g;
}
const kevinProtos = new Map();
function kevinRig(ctx) {
  const key = ctx.team + (ctx.gore === false ? 0 : 1); let p = kevinProtos.get(key);
  if (!p) {
    const g = new Rig(); g.root.name = 'actor'; const r = 0.33, skin = MAT.skin(KEVIN_SKIN);
    g.joint('body'); g.joint('belly', 'body');
    g.add('belly', kevinBelly(r)); g.add('belly', strap(r * 0.985, r * 0.13, MAT.cloth(ctx.team), { seg: 18, thick: r * 0.035 }), 0, -r * 0.28, 0);
    g.add('belly', box(r * 0.2, r * 0.2, 0.03, MAT.brass, 0.008), 0, -r * 0.28, r * 0.98);
    for (const S of ['L', 'R']) {
      const s = S === 'L' ? 1 : -1;
      g.joint('arm' + S, 'body', s * r * 0.86, r * 0.34, 0.02); g.add('arm' + S, kevinLimb(r * 0.62, r * 0.2, skin, false));
      g.joint('leg' + S, 'body', s * r * 0.42, -r * 0.88, 0); g.add('leg' + S, kevinLimb(r * 0.7, r * 0.23, skin, true));
    }
    // the cut end of the herder's rope, still tied to one ankle
    g.add('legL', rope([[0, -r * 0.62, 0], [0.03, -r * 1.2, -0.02], [-0.02, -r * 1.9, 0.02], [0.02, -r * 2.5, 0]], 0.012, MAT.rope), 0, 0, 0);
    g.add('legL', strap(r * 0.17, 0.03, MAT.rope, { seg: 8 }), 0, -r * 0.6, 0);
    g.add('legL', strip(0.07, 0.2, MAT.cloth(ctx.team), { ragged: 0.8, taper: 0.5 }), 0.02, -r * 2.2, 0);
    g.joint('head', 'body', 0, r * 0.78, r * 0.2);
    g.add('head', blob(r * 0.42, r * 0.2, r * 0.4, skin, { detail: 2 }), 0, r * 0.04, -r * 0.05);      // the neck he no longer has
    buildHead(g, g.j.head, 0.105, { skin: KEVIN_SKIN, seed: 9, mad: 1, eye: 1.45, jaw: 1.15, chin: 0.2, brow: 0.5, nose: 0.9, teeth: 6, bad: 0.9, tongue: 'loll', hair: 'bald', grin: 1 });
    bake(g.root); p = g.root; kevinProtos.set(key, p);
  }
  return new Rig(p.clone(true));
}
function kevin(ctx) {
  const rig = kevinRig(ctx), j = rig.j, R = 0.33;
  const F = { jaw: 0, blink: 0, brow: 0, eyeX: 0, eyeY: 0 };
  const s = { t: 0, scale: 1, rage: 0, stun: 0, move: 0, swell: spring(1), spin: spring(0), dead: null }, seed = 9;
  const a = { root: rig.root, j, rig, radius: 0.4, height: 0.8, team: ctx.team, gore: ctx.gore !== false, s, deathTime: 1.5, wounds: [], mat: ownPaint(rig.root), pool: null,
    update(st) {
      if (s.dead) return;
      let dt = st.dt ?? 0.016; if (dt > 0.1) dt = 0.1;
      const frozen = !!st.frozen, ldt = frozen ? 0 : dt; s.t += ldt; const t = s.t + seed;
      s.scale += ((st.huge ? 1.45 : 1) - s.scale) * sat(dt * 5); a.root.scale.setScalar(s.scale);
      s.move += ((!frozen && (st.speed || 0) > 0.06 ? 1 : 0) - s.move) * sat(dt * 4);
      s.stun += ((st.stunned ? 1 : 0) - s.stun) * sat(dt * 8); s.rage += ((st.raging ? 1 : 0) - s.rage) * sat(dt * 6);
      const sp = st.spawn ?? 1, e = EASE.out(remap(sp, 0.04, 0.85)), ha = hurtAmt(st), atk = st.attack >= 0 && !frozen ? sat(st.attack / 0.3) : 0;
      const sw = s.swell.step(1 + 0.24 * atk + 0.1 * s.rage, dt, 160, 9) + (atk > 0 ? 0.03 * Math.sin(t * 46) : 0), grow = lerp(0.35, 1, e);
      const lift = a.root.position.y / s.scale;
      j.body.position.set(0.04 * Math.sin(t * 0.8), 0.07 * Math.sin(t * 1.7) - (lift + R * 0.6) * (1 - e) - s.stun * 0.12, 0);
      j.body.rotation.set(0.1 * Math.sin(t * 0.9) + 0.34 * s.move - 0.4 * ha + s.stun * 0.5, 0.3 * Math.sin(t * 0.5) + s.spin.step(ha * 1.6, dt, 30, 4), 0.16 * Math.sin(t * 0.7 + 1) + s.stun * 0.3 * Math.sin(t * 3), 'YXZ');
      j.body.scale.setScalar(grow);
      const br = 0.025 * Math.sin(t * 2.6);
      j.belly.scale.set(sw * (1 + br + 0.16 * ha), sw * (1 - br - 0.16 * ha), sw * (1 + br + 0.16 * ha));
      for (let i = 0; i < 2; i++) {
        const S = i ? 'R' : 'L', k = i ? -1 : 1, w = Math.sin(t * 2.3 + i * 2), w2 = Math.sin(t * 1.9 + i * 1.3);
        j['arm' + S].rotation.set(0.25 * w2 - 0.3 * s.move, 0, k * (PI / 2 + 0.4 + 0.16 * w + 0.5 * ha + 0.3 * atk));
        j['arm' + S].position.x = k * R * 0.86 * sw;
        j['leg' + S].rotation.set(0.2 * Math.sin(t * 1.6 + i * 2.6) + 0.5 * s.move, 0, k * (0.5 + 0.12 * w2 + 0.3 * ha));
      }
      F.jaw = 0.55 + 0.2 * Math.sin(t * 1.3) + 0.4 * atk; F.blink = 0; F.brow = 0.6 + 0.4 * atk; F.eyeX = 0; F.eyeY = 0.2;
      faceLife(F, t, seed, 0.2); F.blink *= 0.5; poseFace(j, F);
      j.head.rotation.set(-0.25 + 0.12 * Math.sin(t * 1.1) - 0.3 * s.move, 0.4 * Math.sin(t * 0.63), 0.3 * Math.sin(t * 0.8 + 2), 'YXZ');
      j.head.position.y = R * 0.78 * (0.5 + 0.5 * sw);
      spawnPool(a, sp, s.scale); if (a.pool) a.pool.position.y = 0.012 - lift;
      surfaceFx(a.mat, st, s.rage, seed);
    },
    // pops. Gore on: the belly is gone in a blink and the rest of him leaves in five directions. Gore off: he lets the
    // gas go and whizzes away like a balloon.
    death(k, st) {
      const t = k * a.deathTime;
      if (!s.dead) {
        if (a.pool) { a.root.remove(a.pool); a.pool = null; }
        const r = rng(31 + (st && st.u ? st.u.id || 0 : 0) * 7), drop = a.root.position.y / s.scale;
        s.dead = { parts: [], drop, dir: r() < 0.5 ? -1 : 1, kind: a.gore ? 'pop' : 'deflate' }; a.deathKind = s.dead.kind;
        a.root.updateWorldMatrix(true, true);
        if (a.gore) {
          const f = (n, vx, vy, vz) => s.dead.parts.push(flingPart(a.root, j[n], vx, vy, vz, r.range(7, 12), 0.05 - drop, r));
          f('head', r.range(-0.5, 0.5), r.range(3.2, 4.2), r.range(0.2, 1)); f('armL', r.range(2, 3), r.range(1.5, 2.6), r.range(-0.6, 0.6)); f('armR', -r.range(2, 3), r.range(1.5, 2.6), r.range(-0.6, 0.6));
          f('legL', r.range(0.8, 1.6), r.range(0.4, 1.4), r.range(-1.2, 0.4)); f('legR', -r.range(0.8, 1.6), r.range(0.4, 1.4), r.range(-0.4, 1.2));
          a.wounds = [j.body];
        }
      }
      const dd = s.dead;
      if (dd.kind === 'pop') {
        const sw = t < 0.07 ? 1 + 4.5 * t : 0.001;
        j.belly.scale.setScalar(sw); j.belly.visible = t < 0.07;
        const sink = sinkAt(k, 0.25);
        for (let i = 0; i < dd.parts.length; i++) flightPart(dd.parts[i], Math.max(0, t - 0.06), sink);
      } else {
        const g = Math.max(0.001, 1 - smooth(t / 0.9)), z = t * 3;
        j.body.scale.setScalar(g); j.belly.scale.set(1, 1, 1);
        j.body.position.set(dd.dir * 0.5 * Math.sin(z * 2.3) * sat(t * 3), 1.6 * t + 0.3 * Math.sin(z * 3.1), -1.2 * t + 0.4 * Math.cos(z * 2.3) * sat(t * 3));
        j.body.rotation.set(z * 2.2, z * 3.1, z * 1.3);
      }
      a.mat.emissive.setRGB(0, 0, 0); a.root.visible = k < 0.995 && (dd.kind === 'pop' || t < 0.95);
    } };
  a.update({ t: 0, dt: 0, spawn: 1 });
  return a;
}

// =====================================================================================================================
// BLOAT HERDER: a gaunt drover with a peg on his nose and the next Kevin filling on a rope above him.
// =====================================================================================================================
const TETHER = 1.25;
function buildBloat(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 31, height: 1.82, heads: 5.4, bulk: 0.8, hunch: 0.4, arms: 1.08, shoulders: 0.95, radius: 0.44, skin: 'ash',
    gait: { ...GAITS.shamble, stride: 0.85, sway: 1.6, limp: 0.3 }, hold: { R: 'staff', L: 'side' }, attack: 'cast', deaths: ['collapse'],
    look: { torso: MAT.rag(0x4b4636), legs: MAT.rag(0x302c26), feet: MAT.hide, forearms: MAT.rag(0x4b4636) },
    face: { mad: 0.55, eye: 1.1, jaw: 0.9, chin: 0.8, brow: 0.8, nose: 1.5, teeth: 7, bad: 0.9, hair: 'long', hairHex: 0x55503f, beard: 'stubble', grin: 0.35 } });
  const D = h.D, R = D.R, F = h.face;
  h.helm('kettle', { mat: MAT.hide, trim: MAT.leather });
  // the peg on his nose: the joke, and the reason he can do this job
  h.add('head', box(R * 0.09, R * 0.14, R * 0.5, MAT.wood, R * 0.02), R * 0.07, F.cy - R * 0.3, F.cz + R * 1.2, -0.3);
  h.add('head', box(R * 0.09, R * 0.14, R * 0.5, MAT.wood, R * 0.02), -R * 0.07, F.cy - R * 0.3, F.cz + R * 1.2, -0.3);
  h.add('head', strap(R * 0.12, R * 0.09, MAT.iron, { seg: 6 }), 0, F.cy - R * 0.24, F.cz + R * 1.3, PI / 2 - 0.3);
  h.belt({ buckle: MAT.iron }).tabard({ w: D.hip * 2.4, len: D.thigh * 1.25, mat: MAT.rag(0x3c382d), backMat: MAT.rag(0x3c382d) }).wraps('knee', { mat: MAT.leather, n: 3 });
  h.cape({ len: D.T + D.thigh * 0.55, w: D.sh * 1.9 });
  h.add('neck', strap(D.rNeck * 1.5, 0.09, MAT.cloth(ctx.team), { seg: 10, thick: 0.03 }), 0, D.neckLen * 0.6, 0.01, 0.2);
  h.hold('R', GEAR.staff({ top: 'crook', len: 1.95, mat: MAT.darkwood }));
  h.dangle('belt', grp(at(lathe([[0.03, 0], [0.07, -0.05], [0.075, -0.2], [0.04, -0.24]], MAT.leather, 8), 0, 0, 0), at(spike(0.02, 0.1, MAT.iron, 5), 0, -0.24, 0, PI)), { x: 0.2, z: 0.1 });   // bellows
  // the next Kevin, on a rope tied to the harness between his shoulders
  h.add('chest', box(D.sh * 0.9, 0.06, 0.05, MAT.leather, 0.01), 0, D.T * 0.28, -D.depth * 1.08);
  h.rig.joint('tether', 'chest', 0, D.T * 0.3, -D.depth * 1.15);
  h.add('tether', cyl(0.012, 0.012, TETHER, MAT.rope, 5), 0, TETHER / 2, 0);
  h.rig.joint('pet', 'tether', 0, TETHER, 0);
  h.add('pet', kevinFigure(0.25, ctx.team), 0, 0.33, 0);
  h.add('pet', strap(0.05, 0.03, MAT.rope, { seg: 6 }), -0.1, 0.1, 0);
  return h.finish();
}
function dressBloat(a) {
  const j = a.j, x = { lean: 0, roll: 0, sx: spring(0), sz: spring(0), g: spring(0.85), up: 0 };
  a.height = 1.82 + 0.9;
  a.onPose = (P, st) => { x.lean = P.sPitch + P.cPitch + a.D.hunch * 0.7 + P.rootPitch + P.hPitch; x.roll = P.sRoll + P.cRoll + P.hRoll + P.rootRoll; P.nPitch += 0.12; };
  a.onUpdate = st => {
    const dt = Math.min(st.dt ?? 0.016, 0.1), t = st.t || 0, sp = st.speed || 0;
    // the balloon stays upright over him and trails behind when he walks
    j.tether.rotation.set(-x.lean + x.sx.step(-0.16 * sp + 0.06 * Math.sin(t * 0.9), dt, 14, 2.5), 0, -x.roll + x.sz.step(0.08 * Math.sin(t * 0.7 + 1), dt, 14, 2.5));
    let g = 0.85, fly = 0, strain = 0;
    if (st.u && st.S && st.u.born != null) {
      const c = ((((st.S.t - st.u.born) - 30) % 90) + 90) % 90 / 90;       // 0 at the moment the sim lets one go
      if (c < 0.07) { fly = c / 0.07; g = 1 - fly; } else g = 0.45 + 0.55 * smooth((c - 0.07) / 0.8);
      strain = sat((c - 0.85) / 0.15);
    }
    const sc = Math.max(0.001, x.g.step(g, dt, 120, 14) * (1 + 0.03 * strain * Math.sin(t * 38)));
    j.pet.scale.setScalar(sc); j.pet.position.set(0, TETHER + fly * 0.5, fly * 0.9);
    j.pet.rotation.set(0.1 * Math.sin(t * 1.1), 0.5 * Math.sin(t * 0.4), 0.12 * Math.sin(t * 0.8));
  };
  const kitDeath = a.death; let loose = false, y0 = 0;
  a.death = (k, st) => {                                                 // he folds up; the one on the rope drifts off, rope and all
    kitDeath.call(a, k, st);
    const t = k * a.deathTime;
    if (!loose) { loose = true; a.root.updateWorldMatrix(true, true); a.root.attach(j.tether); y0 = j.tether.position.y; }
    j.tether.position.y = y0 + 0.5 * t * t + 0.3 * t; j.tether.rotation.x *= 0.95; j.tether.rotation.z = 0.15 * Math.sin(t * 2);
    j.tether.scale.setScalar(Math.max(0.001, 1 - smooth((t - 1.3) / 0.6)));
  };
}

// =====================================================================================================================
// BLACK MIRROR: a vain knight in polished obsidian with a mirror for a face and another on his arm.
// =====================================================================================================================
function buildObsidian(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 41, height: 1.9, heads: 5.6, bulk: 1.22, shoulders: 1.12, radius: 0.48, face: false, gait: 'strut', hold: { R: 'ready', L: 'shield' },
    attack: ['chop', 'thrust'], deaths: ['split'], look: { torso: MAIL, arms: MAIL, legs: MAIL, feet: OBS, hands: OBS, pelvis: MAIL, neck: MAIL, shoulders: MAIL } });
  const D = h.D, R = D.R;
  // helm: a smooth black egg with a blank mirror where the face should be and a crown of broken glass
  h.add('head', blob(R * 0.9, R * 1.14, R * 0.98, OBS, { detail: 3, deform(p, u) { if (u.y < -0.3) { p.x *= 0.92; } } }), 0, R * 1.0, R * 0.05);
  h.add('head', blob(R * 0.6, R * 0.86, R * 0.22, MIRROR, { detail: 3 }), 0, R * 0.92, R * 0.84);
  h.add('head', strap(R * 0.61, R * 0.06, MAT.steel, { seg: 16, flat: 0.1 }), 0, R * 0.92, R * 0.86, PI / 2, 0, 0, [1, 1, 1.42]);
  h.add('head', box(R * 0.03, R * 0.7, R * 0.02, MAT.dark, 0), R * 0.14, R * 1.2, R * 1.06, 0, 0, 0.5);                    // one hairline crack
  for (let i = 0; i < 5; i++) { const k = i / 4; h.add('head', spike(R * 0.17, R * (0.75 + 0.5 * Math.sin(k * PI) + (i % 2) * 0.2), OBS, 4), 0, R * (2.0 - 0.25 * Math.abs(k - 0.4)), R * lerp(0.55, -0.6, k), lerp(0.5, -0.7, k), PI / 4, 0, [0.45, 1, 1]); }
  h.add('neck', strap(D.rNeck * 1.5, R * 0.3, OBS, { seg: 12 }), 0, D.neckLen * 0.6, 0);
  h.cuirass({ mat: OBS, trim: MAT.steel }).pauldron('both', { mat: OBS, trim: MAT.steel, size: 1.3, layers: 2 }).bracers({ mat: OBS, trim: MAT.steel }).greaves({ mat: OBS, trim: MAT.steel });
  h.add('chest', lathe([[0.001, 0.03], [D.sh * 0.3, 0.022], [D.sh * 0.4, 0], [0.001, -0.005]], MIRROR, 18), 0, D.T * 0.27, D.depth * 1.2, PI / 2);
  h.belt({ mat: MAT.blackiron, buckle: MAT.steel }).tabard({ len: D.thigh * 1.05, w: D.hip * 1.9 }).cape({ len: D.T + D.thigh * 0.95, w: D.sh * 1.75 });
  h.hold('R', GEAR.sword({ len: 0.98, w: 0.1, mat: OBS, guard: MAT.steel }));
  // the mirror: a big polished disc in a black rim
  const r = 0.36, sh = new THREE.Group();
  sh.add(at(lathe([[0.001, 0.035], [r * 0.6, 0.026], [r * 0.94, 0.006], [r * 0.94, -0.01], [0.001, -0.01]], MIRROR, 24), 0, 0, 0, PI / 2));
  sh.add(at(strap(r * 0.97, 0.04, OBS, { seg: 24, thick: 0.03 }), 0, 0, 0.004, PI / 2));
  sh.add(at(rivets(8, r * 0.985, 0.016, MAT.steel), 0, 0, 0.03, PI / 2));
  h.strapOn('L', sh);
  return h.finish();
}
function dressObsidian(a) {
  let admire = 0;
  a.onPose = (P, st) => {                                                // now and then he checks his reflection
    const dt = Math.min(st.dt ?? 0.016, 0.1), t = (st.t || 0) + 2, idle = (st.speed || 0) < 0.05 && st.attack < 0 && !st.stunned && !st.frozen && (st.hurt ?? 9) > 0.6;
    const want = idle && (t % 6.5) > 4.2 ? 1 : 0; admire += (want - admire) * sat(dt * 4);
    if (admire > 0.01) { const w = smooth(admire); P.aSwL = lerp(P.aSwL, 1.25, w); P.aOutL = lerp(P.aOutL, 0.25, w); P.aTwL = lerp(P.aTwL, -1.05, w); P.elL = lerp(P.elL, 1.75, w); P.nYaw += 0.55 * w; P.nPitch += 0.12 * w; P.nRoll += 0.18 * w * Math.sin(t * 2.2); P.cYaw += 0.15 * w; }
    P.cPitch -= 0.05; P.nPitch -= 0.06;
  };
}

// =====================================================================================================================
// HIVEMAW: a dead bear, sewn shut badly, with a hornet nest where its insides were.
// =====================================================================================================================
const MAUL = move([
  [0.6, 'out', { pitch: -0.55, by: 0.12, bz: -0.1, fyFL: 0.5, fyFR: 0.4, fzFL: 0.08, fzFR: 0.22, nPitch: -0.25, hdPitch: -0.3, jaw: 1, brow: -1 }],
  [1.0, 'in', { pitch: 0.18, by: -0.1, bz: 0.26, fyFL: 0, fyFR: 0, fzFL: 0.42, fzFR: 0.34, nPitch: 0.35, hdPitch: 0.1, jaw: 0.1, fzBL: -0.08, fzBR: -0.08 }],
  [1.2, 'out', { by: -0.16, pitch: 0.24 }],
  [1.6, 'io', { pitch: 0, by: 0, bz: 0.06, fzFL: 0.05, fzFR: 0.04, fzBL: 0, fzBR: 0, nPitch: 0, hdPitch: 0, jaw: 0 }],
]);
const NBEES = 4;
function buildHivemaw(ctx) {
  const FUR = MAT.of(0x3a2c22, 1);
  const q = makeQuadruped({ ...ctx, seed: 51, height: 1.0, length: 1.42, bulk: 1.5, head: 1.2, neck: 0.34, tail: 0, paws: 1.6, stance: 1.2, radius: 0.65, hide: FUR,
    beastHead: { snout: 0.72, ears: 0.4, fangs: 1.15, jaw: 1.25 }, attack: [MAUL, 'bite'], gait: { stride: 0.85, bob: 1.4, sway: 1.7, lope: 0.45 }, deaths: ['burst', 'collapse'] });
  const D = q.D, rc = D.rc, rh = D.rh, comb = combLump;
  // shoulder hump, and the back split open along the spine with comb standing out of it
  q.add('chest', blob(rc * 0.7, rc * 0.55, rc * 0.8, FUR, { detail: 2 }), 0, rc * 0.62, -rc * 0.3);
  q.add('trunk', blob(rc * 0.5, rc * 0.2, D.L * 0.36, MAT.flesh, { detail: 2 }), 0, rc * 0.7, -0.02);
  q.add('trunk', comb(rc * 0.42, rc * 0.42, rc * 0.5), 0, rc * 0.84, 0.16);
  q.add('trunk', comb(rc * 0.36, rc * 0.36, rc * 0.42), 0.03, rc * 0.8, -0.22);
  q.add('hips', comb(rh * 0.5, rh * 0.42, rh * 0.5), -0.02, rh * 0.86, 0.12);
  q.add('trunk', blob(rc * 0.2, rc * 0.5, rc * 0.2, WAX, { detail: 1 }), rc * 0.68, rc * 0.12, 0.1, 0, 0, -0.4);          // wax running down a flank
  // the sewing: round the neck, down the shoulder, across the rump
  const ring = (r, n, y0, z0, flat) => { const p = []; for (let i = 0; i <= n; i++) { const a2 = lerp(-2.3, 2.3, i / n); p.push([Math.sin(a2) * r, y0 + Math.cos(a2) * r * flat, z0]); } return p; };
  q.add('chest', stitches(ring(rc * 0.86, 9, -rc * 0.02, rc * 0.62, 1.12), [0, 0, rc * 0.62], 0.13, 0.03), 0, 0, 0);
  q.add('hips', stitches(ring(rh * 0.99, 8, 0, 0.0, 1.08), [0, 0, 0], 0.12, 0.028), 0, 0, 0);
  q.four('leg', (s2, front) => blob(D.rLeg * (front ? 1.7 : 2.0), D.upper * 0.5, D.rLeg * (front ? 2.0 : 2.5), FUR, { detail: 2 }), 0, -D.upper * 0.3, 0);
  q.four('knee', () => taper(D.lower * 0.95, D.rLeg * 1.15, D.rLeg * 1.0, FUR, { seg: 8 }), 0, 0, 0);
  q.four('foot', () => blob(D.rLeg * 1.35, D.paw * 1.1, D.rLeg * 1.8, FUR, { detail: 1, deform(p2) { if (p2.y < -D.paw * 0.5) p2.y = -D.paw * 0.5; } }), 0, -D.paw * 0.4, D.rLeg * 0.4);
  // head: one eye is comb now, the jaw hangs, a team rag is nailed through one ear
  const R = D.hr;
  q.add('head', comb(R * 0.3, R * 0.3, R * 0.26), -R * 0.5, R * 0.42, R * 0.92);
  q.add('head', stitches([[R * 0.1, R * 0.95, R * 0.2], [R * 0.2, R * 0.9, R * 0.6], [R * 0.16, R * 0.7, R * 1.0], [R * 0.1, R * 0.45, R * 1.4]], [0, R * 0.15, R * 0.6], 0.09, 0.022), 0, 0, 0);
  q.add('neck', strap(rc * 0.62, 0.1, MAT.cloth(ctx.team), { seg: 12, thick: 0.035 }), 0, D.neck * 0.3, D.neck * 0.36, 0.9);
  q.add('neck', strip(0.16, 0.34, MAT.cloth(ctx.team), { ragged: 0.8, taper: 0.7 }), rc * 0.5, D.neck * 0.2, D.neck * 0.4, 0, 0, -0.25);
  // broken spear left in him
  q.add('hips', grp(at(cyl(0.02, 0.02, 0.55, MAT.wood, 6), 0, 0.27, 0), at(strip(0.08, 0.2, MAT.cloth(ctx.team), { ragged: 0.8, taper: 0.6 }), 0.02, 0.5, 0)), rh * 0.4, rh * 0.5, -0.1, -0.5, 0, -0.5);
  // the ones that are always out
  for (let i = 0; i < NBEES; i++) {
    q.rig.joint('bee' + i, 'trunk', 0, rc, 0);
    q.add('bee' + i, grp(at(blob(0.03, 0.03, 0.06, MAT.of(0x1a1410, 0.5), { detail: 1 }), 0, 0, 0), at(strap(0.031, 0.025, MAT.paint(ctx.team), { seg: 6 }), 0, 0, -0.012, PI / 2),
      at(blade(0.09, 0.035, 0.003, MAT.of(0xb9c2b4, 0.15), { tip: 0.5 }), 0.02, 0.025, 0.01, 0, 0, -1.1), at(blade(0.09, 0.035, 0.003, MAT.of(0xb9c2b4, 0.15), { tip: 0.5 }), -0.02, 0.025, 0.01, 0, 0, 1.1)));
  }
  return q.finish();
}
function dressHivemaw(a) {
  const j = a.j, rc = a.D.rc, bees = []; for (let i = 0; i < NBEES; i++) bees.push(j['bee' + i]);
  let stir = 0, tt = 0, away = 0;
  const fly = (t, out) => { for (let i = 0; i < NBEES; i++) { const b = bees[i], sp = 4.2 + i * 0.9, an = t * sp + i * 1.9, r = (0.34 + 0.1 * Math.sin(t * 1.7 + i)) * (1 + stir * 0.9) + out;
    b.position.set(Math.sin(an) * r, rc * 1.25 + 0.12 * Math.sin(t * 2.9 + i * 2) + stir * 0.15 + out * 1.4, Math.cos(an) * r * 1.25); b.rotation.set(0, an + PI / 2, 0.3); } };
  a.onPose = (P, st) => { P.jaw = Math.max(P.jaw, 0.42); P.nPitch += 0.12; P.hdRoll += 0.12; };
  a.onUpdate = st => { const dt = Math.min(st.dt ?? 0.016, 0.1); tt += dt * (1 + stir); stir += ((hurtAmt(st, 0.9) > 0.02 || st.raging ? 1 : 0) - stir) * sat(dt * 5); fly(tt, 0); };
  const kitDeath = a.death;
  a.death = (k, st) => { kitDeath.call(a, k, st); away = k * a.deathTime; stir = 1; tt += 0.03; fly(tt, away * 0.9); const s = Math.max(0.001, 1 - sat(away - 0.8)); for (let i = 0; i < NBEES; i++) bees[i].scale.setScalar(s); };
}

// a lump of comb: wax dome with rows of open cells
function combLump(rx, ry, rz) {
  const g = new THREE.Group(), list = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  g.add(blob(rx, ry, rz, COMB, { detail: 2, paint(c, pp, u) { c.multiplyScalar(0.82 + 0.25 * sat(u.y)); } }));
  const cell = Math.min(rx, ry, rz) * 0.2, rows = 4;
  for (let i = 0; i < rows; i++) {
    const lat = lerp(1.25, 0.12, i / (rows - 1)), cnt = Math.max(1, Math.round(TAU * Math.cos(lat) * Math.min(rx, rz) / (cell * 2.5)));
    for (let k = 0; k < cnt; k++) {
      const lon = (k + (i % 2) * 0.5) / cnt * TAU; n.set(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
      p.set(n.x * rx, n.y * ry, n.z * rz); n.set(n.x / rx, n.y / ry, n.z / rz).normalize(); p.addScaledVector(n, 0.004);
      const c = new THREE.CircleGeometry(cell, 6); c.deleteAttribute('uv'); c.applyMatrix4(m.compose(p, q.setFromUnitVectors(up, n), one)); list.push(c);
    }
  }
  g.add(new THREE.Mesh(THREE.mergeGeometries(list, false), MAT.of(0x2e1c07, 0.8)));
  return g;
}

// ---- HORNET: what comes out when you hit him ----------------------------------------------------------------------
function buildHornet(ctx) {
  const DARK = MAT.of(0x17110d, 0.45), f = makeFlyer({ ...ctx, seed: 7, span: 0.66, length: 0.4, bulk: 1, wings: 'insect', body: false, beak: 0, tail: 0.5, legs: false, rate: 21, amp: 0.8,
    attack: 'dive', deaths: ['drop'], radius: 0.22, chord: 0.9 });
  const D = f.D, rb = D.rb, band = new THREE.Color(MAT.paint(ctx.team).userData.paint.c), dk = DARK.userData.paint.c;
  f.add('torso', blob(rb * 0.8, rb * 0.8, rb * 1.1, DARK, { detail: 2 }), 0, 0, 0.02);
  f.add('torso', blob(rb * 0.62, rb * 0.6, rb * 0.55, DARK, { detail: 2 }), 0, -rb * 0.1, D.len * 0.36);
  for (const s of [1, -1]) {
    f.add('torso', blob(rb * 0.26, rb * 0.36, rb * 0.3, MAT.of(0x6a0d0a, 0.15), { detail: 1 }), s * rb * 0.42, rb * 0.02, D.len * 0.42);                // eyes
    f.add('torso', spike(rb * 0.09, rb * 0.5, MAT.oldbone, 4), s * rb * 0.18, -rb * 0.5, D.len * 0.5, PI - 0.5, 0, s * 0.35);                           // mandibles
    for (let i = 0; i < 3; i++) f.add('torso', taper(rb * 1.5, rb * 0.07, rb * 0.03, DARK, { seg: 4 }), s * rb * 0.5, -rb * 0.5, (i - 1) * rb * 0.5, 0.3 - i * 0.5, 0, s * 0.5);
  }
  f.add('tail', blob(rb * 0.82, rb * 0.82, rb * 1.7, DARK, { detail: 3,
    deform(p, u) { if (u.z < 0) { p.x *= 1 + 0.5 * u.z; p.y *= 1 + 0.5 * u.z; } },
    paint(c, p, u) { const k = (u.z + 1) * 2.6; if ((k - Math.floor(k)) < 0.5) c.copy(band); else c.copy(dk); } }), 0, -rb * 0.15, -rb * 1.5, 0.35);
  f.add('tail', spike(rb * 0.12, rb * 0.9, MAT.oldbone, 5), 0, -rb * 0.72, -rb * 2.95, -PI / 2 - 0.35);
  return f.finish();
}

// =====================================================================================================================
// MORTARBACK: an old gunner bent double under an iron shell with a mortar through the top. Blindfolded for decades.
// =====================================================================================================================
const SHELL_R = 0.56, RIM_Z = 0.2;
const FIRE = { m: move([
  [0.7, 'out', { by: -0.06, sPitch: 0.1, aSwL: 0.45, aSwR: 0.45, aOutL: 0.4, aOutR: 0.4, elL: 0.1, elR: 0.1, nPitch: 0.3, kneeOut: 0.3, brow: -1, jaw: 0.3 }],
  [1.0, 'in', { by: -0.1 }],
  [1.07, 'out', { by: -0.3, bz: -0.2, sPitch: -0.16, cPitch: -0.22, nPitch: 0.6, jaw: 0.9, fzL: 0.06, fzR: 0.06 }],
  [1.5, 'io', { by: -0.08, bz: -0.03, sPitch: 0.04, cPitch: 0, jaw: 0.2, nPitch: 0.2 }],
]), ranged: true };
function buildMortar(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 61, height: 1.55, heads: 4.8, bulk: 1.4, belly: 0.3, hunch: 1, arms: 1.22, hands: 1.6, shoulders: 1.05, legs: 0.44, radius: 0.6, skin: 'ruddy',
    gait: { ...GAITS.brute, stride: 0.8, bob: 1.5, arm: 0.5, lean: 0.02, crouch: 0.1, limp: 0.2 }, hold: { R: 'side', L: 'side' }, attack: FIRE, deaths: ['collapse'],
    look: { torso: MAT.rag(0x4d463a), legs: MAT.rag(0x35302a), feet: MAT.hide },
    face: { mad: 0.3, jaw: 1.2, chin: 0.9, brow: 1.4, nose: 1.5, teeth: 5, bad: 1, hair: 'bald', beard: 'braid', hairHex: 0x9a958a, grin: 0.5 } });
  const D = h.D, R = D.R, F = h.face, cy = 0.1;
  // the blindfold
  h.add('head', strap(R * 0.84, R * 0.34, MAT.rag(0x8d8471), { seg: 14, flat: 1.14, thick: R * 0.05 }), 0, F.ey + R * 0.02, F.cz - R * 0.02);
  h.add('head', strip(R * 0.3, R * 0.9, MAT.rag(0x8d8471), { ragged: 0.6, taper: 0.6 }), R * 0.3, F.ey, F.cz - R * 0.95, -0.3, 0, -0.2);
  h.belt({ buckle: MAT.iron }).wraps('elbow', { mat: MAT.leather, n: 3 }).wraps('knee', { mat: MAT.leather, n: 2 });
  // the shell: an iron dome over his back (its axis runs out of his back), banded, with a painted ring
  const dome = (r, hgt, m) => { const p = []; for (let i = 0; i <= 8; i++) { const a2 = (i / 8) * PI / 2; p.push([Math.cos(a2) * r, Math.sin(a2) * hgt]); } p.push([0.001, hgt * 0.93]); p.push([r * 0.93, 0]); return lathe(p, m, 22); };
  const sh = new THREE.Group(), SR = SHELL_R, SH = 0.5;
  sh.add(dome(SR, SH, MAT.iron));
  sh.add(at(strap(SR * 1.005, 0.07, MAT.blackiron, { seg: 22, thick: 0.03 }), 0, 0.035, 0));
  sh.add(at(rivets(14, SR * 1.03, 0.022, MAT.steel), 0, 0.035, 0));
  const ringAt = (k, w, m) => { const a2 = k * PI / 2; return at(strap(Math.cos(a2) * SR * 1.005, w, m, { seg: 22, thick: 0.012 }), 0, Math.sin(a2) * SH, 0); };
  sh.add(ringAt(0.36, 0.11, MAT.paint(ctx.team, 0.85)));
  for (let i = 0; i < 6; i++) { const a2 = (i / 6) * TAU + 0.5; sh.add(at(box(0.05, 0.02, SR * 0.7, MAT.blackiron, 0.005), Math.sin(a2) * SR * 0.62, SH * 0.72, Math.cos(a2) * SR * 0.62, -0.75, a2, 0)); }
  sh.add(at(blob(0.09, 0.03, 0.13, MAT.rust, { detail: 1 }), SR * 0.55, SH * 0.6, -SR * 0.4, 0.4, 0, -0.5));
  h.add('chest', sh, 0, cy, RIM_Z, -PI / 2);
  for (const s of [1, -1]) h.add('chest', strap(D.sh * 0.5, 0.05, MAT.leather, { seg: 8, flat: 0.8 }), s * D.sh * 0.42, D.T * 0.25, 0, 0, 0, s * 0.2);
  // the mortar: a fat barrel through the top of the shell, pointing over his head
  h.rig.joint('mount', 'chest', 0, cy + 0.12, RIM_Z - SH * 0.84).rotation.x = -0.5;
  h.add('mount', lathe([[0.29, -0.08], [0.31, 0.02], [0.23, 0.1], [0.23, -0.08]], MAT.blackiron, 14), 0, 0, 0);
  h.rig.joint('barrel', 'mount', 0, 0, 0);
  h.add('barrel', lathe([[0.1, -0.12], [0.2, -0.08], [0.21, 0.1], [0.18, 0.46], [0.22, 0.5], [0.22, 0.6], [0.14, 0.6], [0.14, 0.3], [0.001, 0.3]], MAT.blackiron, 14));
  h.add('barrel', strap(0.2, 0.07, MAT.iron, { seg: 14 }), 0, 0.26, 0);
  h.add('barrel', cyl(0.138, 0.138, 0.02, MAT.dark, 12), 0, 0.5, 0);
  h.add('barrel', strip(0.15, 0.32, MAT.cloth(ctx.team), { ragged: 0.7, taper: 0.7 }), 0, 0.5, -0.22, -0.4, PI, 0);
  return h.finish();
}
// push a pose toward "shut": flat on his knees under the dome, head and hands pulled in. w 0..1
function clampPose(P, D, w) {
  P.sPitch += w * 0.5; P.cPitch += w * 0.3; P.by = lerp(P.by, -D.legLen + 0.25, w); P.bz = lerp(P.bz, -0.36, w); P.bx *= 1 - w; P.kneeOut = lerp(P.kneeOut, 0.7, w);
  P.nPitch += w * 1.3; P.nYaw *= 1 - w; P.hYaw *= 1 - w; P.sYaw *= 1 - w; P.cYaw *= 1 - w; P.hRoll *= 1 - w; P.sRoll *= 1 - w; P.cRoll *= 1 - w;
  P.aSwL = lerp(P.aSwL, 0.2, w); P.aSwR = lerp(P.aSwR, 0.2, w); P.aOutL = lerp(P.aOutL, 0.1, w); P.aOutR = lerp(P.aOutR, 0.1, w); P.elL = lerp(P.elL, 2.5, w); P.elR = lerp(P.elR, 2.5, w);
  P.fzL = lerp(P.fzL, 0.05, w); P.fzR = lerp(P.fzR, 0.0, w); P.fyL *= 1 - w; P.fyR *= 1 - w; P.fPitchL *= 1 - w; P.fPitchR *= 1 - w; P.fxL = lerp(P.fxL, 0.08, w); P.fxR = lerp(P.fxR, 0.08, w);
}
function dressMortar(a) {
  const j = a.j, D = a.D, shut = spring(0); let P0 = null, parts = null;
  a.height = 1.5;
  a.onPose = (P, st) => {
    const dt = Math.min(st.dt ?? 0.016, 0.1), want = st.u && st.S && st.u.b > st.S.t && (st.spawn ?? 1) >= 1 ? 1 : 0;
    P.sPitch += 0.25; P.cPitch += 0.15; P.nPitch += 0.75; P.aSwL += 0.3; P.aSwR += 0.3;
    const w = sat(shut.step(want, dt, want ? 260 : 60, want ? 22 : 12));
    if (w > 0.002) { clampPose(P, D, w); P.by += 0.02 * Math.sin((st.t || 0) * 30) * w * sat(1 - (st.hurt ?? 9) * 4); }
  };
  a.onUpdate = st => {
    const tA = st.attack >= 0 ? st.attack - hitTime(st) : -1;
    j.barrel.position.y = tA >= 0 && tA < 1.6 ? -0.34 * Math.exp(-tA * 3.2) * (1 - Math.exp(-tA * 60)) : 0;
  };
  // dies in his shell: slams shut for good, the mortar breaks off and rolls away
  a.death = (k, st) => {
    const t = k * a.deathTime, P = a.P;
    if (!P0) { deathStart(a); P0 = Object.assign({}, P); a.deathKind = 'clamp'; const r = rng(61 + (st && st.u ? st.u.id || 0 : 0));
      parts = [flingPart(a.root, j.barrel, r.range(-0.6, 0.6), 2.6, -1.3, 5, 0.17, r)]; a.wounds = [j.hips]; }
    copyPose(P, P0);
    const w = EASE.in(sat(t / 0.3)), b = t > 0.3 ? 0.06 * Math.exp(-(t - 0.3) * 6) * Math.abs(Math.cos((t - 0.3) * 14)) : 0, sink = sinkAt(k, 0.7);
    clampPose(P, D, w); P.by += b; P.sRoll += 0.5 * b; P.jaw = 0.8 * w; P.rootY -= sink;
    a.applyPose(P);
    flightPart(parts[0], t, sink);
    deathEnd(a, k, t);
  };
}

// =====================================================================================================================
// VOID PRIEST: tall, thin, lidless. Carries a hole in the world on the end of a stick, and in the end it takes him.
// =====================================================================================================================
function voidOrb(r) {
  const g = new THREE.Group();
  g.add(ball(r, VOID, 3));
  return g;
}
function buildVoidpriest(ctx) {
  const ROBE = MAT.rag(0x2b2733), h = makeHumanoid({ ...ctx, seed: 71, height: 2.0, heads: 6.2, bulk: 0.74, shoulders: 0.92, arms: 1.15, hands: 1.35, hunch: 0.12, radius: 0.44, skin: 'grey', fingers: 'claw',
    gait: { ...GAITS.soldier, stride: 0.62, bob: 0.3, sway: 0.5, hip: 0.4, arm: 0.15, lean: 0.03, lift: 0.5, toeOut: 0.05, stagger: 0.03, idleSway: 1.6, twitch: 0.6 },
    hold: { R: 'staff', L: 'claw' }, attack: 'cast', look: { torso: ROBE, legs: ROBE, feet: MAT.hide, pelvis: ROBE, arms: ROBE },
    face: { mad: 1, eye: 1.6, jaw: 0.8, chin: 0.85, brow: 0.5, nose: 1.1, teeth: 9, bad: 0.4, hair: 'bald', grin: 0.2, iris: 0xb9a8ff } });
  const D = h.D, R = D.R, F = h.face;
  // an iron halo bolted to the back of his skull
  h.add('head', strap(R * 1.55, R * 0.12, MAT.blackiron, { seg: 26, thick: R * 0.1 }), 0, F.cy + R * 0.2, F.cz - R * 0.75, PI / 2);
  h.add('head', box(R * 0.14, R * 0.14, R * 0.5, MAT.blackiron, 0.01), 0, F.cy + R * 0.2, F.cz - R * 0.6);
  for (let i = 0; i < 7; i++) { const a2 = (i - 3) * 0.42; h.add('head', spike(R * 0.07, R * 0.5, MAT.blackiron, 4), Math.sin(a2) * R * 1.55, F.cy + R * 0.2 + Math.cos(a2) * R * 1.55, F.cz - R * 0.75, 0, 0, -a2); }
  // robe: long panels over dark legs, a team stole down the front
  const len = D.legLen * 0.9, rz = D.depth * 1.02, rx = D.hip + D.rThigh;
  h.belt({ mat: MAT.rope, buckle: false });
  h.cloth('belt', { w: rx * 1.7, len, mat: ROBE, segs: 3, z: -rz, ry: PI, taper: 1.25, ragged: 0.5 });
  h.cloth('belt', { w: rz * 2.2, len, mat: ROBE, segs: 3, x: rx * 1.02, ry: PI / 2, taper: 1.2, ragged: 0.5 });
  h.cloth('belt', { w: rz * 2.2, len, mat: ROBE, segs: 3, x: -rx * 1.02, ry: -PI / 2, taper: 1.2, ragged: 0.5 });
  h.cloth('belt', { w: rx * 1.7, len: len * 0.98, mat: ROBE, segs: 3, z: rz, ry: 0, taper: 1.25, ragged: 0.4 });
  h.cloth('belt', { w: rx * 0.7, len: len * 0.9, mat: MAT.cloth(ctx.team), segs: 3, z: rz + 0.02, ry: 0, taper: 0.9, ragged: 0.3 });
  h.add('chest', plate(D.sh * 0.34, D.T * 0.6, 1.1, MAT.cloth(ctx.team), { thick: 0.012, bulge: 0.1, seg: 4, flat: D.depth * 1.18 / (D.sh * 0.34) }), 0, D.T * 0.12, 0);
  h.add('chest', blob(D.sh * 1.05, D.T * 0.16, D.depth * 1.15, ROBE, { detail: 2 }), 0, D.T * 0.46, -0.01);                 // cowl collar
  h.both('elbow', () => taper(D.fore * 0.95, D.rFore * 1.3, D.rFore * 2.3, ROBE, { seg: 8, capBot: false }), 0, 0, 0);       // wide sleeves
  // staff: a tall iron fork gripping the hole
  const L = 2.0, top = -L * 0.45 + L;
  h.hold('R', GEAR.staff({ top: 'fork', len: L, mat: MAT.blackiron }));
  h.rig.joint('orb', 'weaponR', 0, top + 0.22, 0);
  h.add('orb', voidOrb(0.13));
  h.rig.joint('halo', 'orb');
  h.add('halo', strap(0.175, 0.012, MAT.glow(VIOLET, 0.9), { seg: 22, thick: 0.012 }));
  // what is left of him afterwards (hidden while he lives)
  h.rig.joint('well', 'body', 0, 1, 0);
  h.add('well', voidOrb(0.13)); h.add('well', strap(0.175, 0.012, MAT.glow(VIOLET, 0.9), { seg: 22, thick: 0.012 }), 0, 0, 0, 0.5);
  return h.finish();
}
function dressVoidpriest(a) {
  const j = a.j, D = a.D, pulse = spring(1); let P0 = null; const c = new THREE.Vector3();
  j.well.visible = false; a.height = 2.3; a.deathTime = 2.0;
  a.onPose = (P, st) => { P.blink = 0; P.brow = 1; P.nPitch -= 0.08; P.jaw = Math.max(P.jaw, 0.12); };       // he cannot close his eyes any more
  a.onUpdate = st => {
    const dt = Math.min(st.dt ?? 0.016, 0.1), t = st.t || 0, tA = st.attack >= 0 ? st.attack - hitTime(st) : -9;
    const g = pulse.step(tA > -0.4 && tA < 0.25 ? 1.75 : 1, dt, 200, 10) + 0.04 * Math.sin(t * 3.1);
    j.orb.scale.setScalar(g); j.halo.rotation.set(0.5 + 0.3 * Math.sin(t * 0.9), t * (tA > -0.4 && tA < 0.6 ? 9 : 1.6), 0.25);
  };
  // the hole takes him: stretched thin, wound in, gone. The hole drops, bounces once and shuts.
  a.death = (k, st) => {
    const t = k * a.deathTime, P = a.P;
    if (!P0) { deathStart(a); P0 = Object.assign({}, P); a.deathKind = 'implode'; j.orb.getWorldPosition(c); a.root.worldToLocal(c); j.orb.visible = false; j.well.visible = true; a.root.attach(j.well); }
    copyPose(P, P0);
    const w = smooth(t / 0.3), e = EASE.in(sat((t - 0.2) / 0.75));
    P.cPitch -= 0.45 * w; P.sPitch -= 0.2 * w; P.nPitch -= 0.5 * w; P.jaw = w; P.brow = 1; P.blink = 0; P.aOutL += 0.9 * w; P.aOutR += 0.5 * w; P.aSwL += 0.6 * w; P.elL = lerp(P.elL, 0.3, w); P.fyL += 0.12 * e; P.fyR += 0.2 * e;
    a.applyPose(P);
    const s = Math.max(0.001, 1 - e), tw = e * e * 7;
    j.body.scale.set(s * (1 - 0.5 * Math.sin(e * PI)), s * (1 + 0.5 * Math.sin(e * PI)), s * (1 - 0.5 * Math.sin(e * PI)));
    j.body.rotation.set(-0.5 * Math.sin(e * PI), tw, 0, 'YXZ');
    j.body.position.set(c.x * (1 - j.body.scale.x), c.y * (1 - j.body.scale.y), c.z * (1 - j.body.scale.z));
    // the hole itself
    const t2 = t - 0.95, g = 11, fall = Math.sqrt(2 * Math.max(0.01, c.y - 0.13) / g);
    let y = c.y, sc = 1 + 0.6 * Math.sin(sat(t / 0.95) * PI);
    if (t2 > 0) { if (t2 < fall) y = c.y - 0.5 * g * t2 * t2; else { const b = t2 - fall; y = 0.13 + Math.max(0, 0.35 * b - 0.5 * g * b * b * 0.6); sc = Math.max(0.001, 1 - smooth((b - 0.25) / 0.4)); } }
    j.well.position.set(c.x, y, c.z); j.well.scale.setScalar(sc); j.well.rotation.y = t * 5;
    deathEnd(a, k, t);
  };
}

// =====================================================================================================================
// GALLOWSTRIDER: hanged, cut down by nobody, walking about on the posts with the beam still on his back.
// =====================================================================================================================
const STILT_SEG = 0.4, STUMP = 0.14, STILT_FULL = STUMP + 3 * STILT_SEG;
function buildGallows(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 81, height: 1.8, heads: 5.2, bulk: 0.92, legs: 0.49, arms: 1.1, hands: 1.4, hunch: 0.1, radius: 0.5, skin: 'bruise',
    gait: { ...GAITS.soldier, stride: 1.3, bob: 0.6, sway: 2.2, hip: 1.3, arm: 0.5, lean: 0.06, stance: 1.5, lift: 1.9, toeOut: 0.0, stagger: 0.04, idleSway: 2.6, twitch: 0.3, run: 0, armOut: 0.25 },
    hold: { R: 'low', L: 'side' }, attack: 'chop', deaths: ['collapse'],
    look: { torso: MAT.rag(0x6d6556), legs: MAT.rag(0x3a352e), feet: MAT.skin('bruise') },
    face: { mad: 1, eye: 1.35, jaw: 1.0, chin: 0.6, brow: 0.9, nose: 1.2, teeth: 8, bad: 0.8, tongue: 'loll', hair: 'wild', hairHex: 0x231c18, beard: 'stubble', grin: 0.9 } });
  const D = h.D, R = D.R;
  // the noose, and its mark
  h.add('neck', strap(D.rNeck * 1.25, 0.05, MAT.rope, { seg: 10, thick: 0.03 }), 0, D.neckLen * 0.7, 0, 0.15);
  h.add('neck', cyl(0.035, 0.035, 0.13, MAT.rope, 6), 0, D.neckLen * 0.7 + 0.07, -D.rNeck * 1.3, 0.2);
  // the gallows on his back: post, beam, brace, and the rope that still runs from the beam to his neck
  const top = D.T * 0.5 + D.neckLen + R * 2 + 0.42, post = top + D.T * 0.75, W = MAT.darkwood;
  h.add('back', box(0.11, post, 0.11, W, 0.012), 0, top - post / 2, -0.06);
  h.add('back', box(0.1, 0.1, 0.66, W, 0.012), 0, top - 0.05, 0.24);
  h.add('back', box(0.07, 0.5, 0.07, W, 0.01), 0, top - 0.25, 0.1, -0.78);
  h.add('back', strap(0.09, 0.05, MAT.iron, { seg: 4 }), 0, top - 0.5, -0.06); h.add('back', strap(0.09, 0.05, MAT.rope, { seg: 6 }), 0, top - 0.05, 0.5, PI / 2);
  h.add('back', rope([[0, top - 0.08, 0.5], [0.01, top - 0.3, 0.46], [0, top - 0.42 + 0.0, 0.3], [0, D.T * 0.5 + D.neckLen + 0.12 - D.T * 0.25, 0.02]], 0.02, MAT.rope), 0, 0, 0);
  h.add('back', box(D.sh * 1.3, 0.07, 0.05, MAT.leather, 0.01), 0, D.T * 0.12, 0.0); h.add('back', box(D.sh * 1.1, 0.07, 0.05, MAT.leather, 0.01), 0, -D.T * 0.3, 0.0);
  h.cloth('back', { w: 0.24, len: 0.6, mat: MAT.cloth(ctx.team), segs: 3, y: top - 0.02, z: -0.13, ry: PI, taper: 0.7, ragged: 0.8, stiff: 0.6 });      // a banner off the beam
  // prison rags, broken irons
  h.belt({ mat: MAT.rope, buckle: false }).tabard({ w: D.hip * 1.7, len: D.thigh * 0.75, back: true, ragged: 0.9 });
  h.both('elbow', () => grp(at(strap(D.rWrist * 1.45, 0.06, MAT.iron, { seg: 8, thick: 0.014 }), 0, -D.fore * 0.88, 0)), 0, 0, 0);
  h.dangle('elbowL', chain(0.26, 0.022, MAT.iron), { x: D.rWrist * 1.5, y: -D.fore * 0.88 });
  // feet lashed to the stilts: a foot board each, then the post (its own joint, so a chop can shorten it)
  h.wraps('knee', { mat: MAT.rope, n: 3, from: 0.55, span: 0.4 });
  for (const S of ['L', 'R']) {
    h.add('foot' + S, box(0.17, 0.045, D.footLen * 1.25, W, 0.008), 0, -D.ankleH - 0.012, D.footLen * 0.2);
    h.add('foot' + S, strap(0.085, 0.035, MAT.rope, { seg: 6, flat: 1.5 }), 0, -D.ankleH * 0.3, D.footLen * 0.3, PI / 2);
    h.rig.joint('stilt' + S, 'foot' + S, 0, -D.ankleH - 0.03, 0);
    h.add('stilt' + S, box(0.105, STILT_FULL, 0.105, W, 0.012), 0, -STILT_FULL / 2, 0);
    h.add('foot' + S, box(0.06, 0.3, 0.06, W, 0.008), 0, -D.ankleH - 0.14, D.footLen * 0.42, 0.75);        // brace under the board
  }
  h.hold('R', GEAR.axe({ len: 1.5, head: 0.42, haft: MAT.darkwood, spike: true }));
  return h.finish();
}
function dressGallows(a) {
  const j = a.j, D = a.D, hL = spring(STILT_FULL), hR = spring(STILT_FULL); let P0 = null, lift0 = 0, dir = 1, fwd = true;
  const lens = st => { const n = st && st.u && typeof st.u.a === 'number' && st.u.card === 'gallows' ? clamp(st.u.a, 0, 6) : 6, nL = n >> 1, nR = n - nL; _v.x = STUMP + nL * STILT_SEG; _v.y = STUMP + nR * STILT_SEG; };
  const setStilts = () => { j.stiltL.scale.y = hL.x / STILT_FULL; j.stiltR.scale.y = hR.x / STILT_FULL; };
  a.height = 2.25 + STILT_FULL;
  a.onPose = (P, st) => {
    const dt = Math.min(st.dt ?? 0.016, 0.1), sp = st.spawn ?? 1; lens(st);
    const l = Math.max(0.05, hL.step(_v.x, dt, 140, 9)), r = Math.max(0.05, hR.step(_v.y, dt, 140, 9)), low = Math.min(l, r);
    P.rootY += (low + 0.03) * smooth(sp * 1.4); P.fyL += l - low; P.fyR += r - low; P.hRoll += (l - r) * 0.35; P.sRoll -= (l - r) * 0.3; P.bx += (r - l) * 0.12;
    P.fPitchL *= 0.1; P.fPitchR *= 0.1; P.fYawL = 0; P.fYawR = 0;
    P.nRoll += 0.62; P.nYaw = P.nYaw * 0.4 - 0.25; P.nPitch += 0.1; P.jaw = Math.max(P.jaw, 0.5);             // the neck never set straight
    const mv = sat((st.speed || 0) * 2); P.aOutL += 0.3 * mv + 0.1 * Math.sin((st.t || 0) * 2.1); P.elL += 0.3 * mv;
    a.height = 2.25 + low;
  };
  a.onUpdate = setStilts;
  // felled like a tree. Chopped down: flat on his face, on top of whoever did it. Shot down: over sideways.
  a.death = (k, st) => {
    const t = k * a.deathTime, P = a.P;
    if (!P0) { deathStart(a); P0 = Object.assign({}, P); lift0 = Math.min(hL.x, hR.x) + 0.03; fwd = !!(st && st.u && (st.u.toppled || st.u.a <= 0)); dir = hash((st && st.u ? st.u.id || 0 : 0) + 3) < 0.5 ? -1 : 1; a.deathKind = fwd ? 'topple' : 'keel'; }
    copyPose(P, P0);
    const T = 0.95, w = smooth(t / 0.25), e = Math.pow(sat(t / T), 2.4), hit = t - T;
    const ang = 1.5 * e - (hit > 0 ? 0.07 * Math.exp(-hit * 7) * Math.abs(Math.sin(hit * 13)) : 0), fl = hit < 0 ? Math.sin(t * 17) : 0;
    P.aSwL = lerp(P.aSwL, 2.3 + 0.5 * fl, w); P.aSwR = lerp(P.aSwR, 2.1 - 0.5 * fl, w); P.aOutL = lerp(P.aOutL, 0.7, w); P.aOutR = lerp(P.aOutR, 0.6, w); P.elL = lerp(P.elL, 0.4, w); P.elR = lerp(P.elR, 0.5, w);
    P.cPitch -= 0.25 * w * (1 - e); P.jaw = 1; P.brow = 1; P.blink = 0; P.nPitch -= 0.3 * w;
    P.fyL = P0.fyL; P.fyR = P0.fyR; P.fPitchL = P.fPitchR = 0;
    if (hit > 0) { const sl = sat(hit / 0.3); P.aSwL = lerp(P.aSwL, 2.9, sl); P.aSwR = lerp(P.aSwR, 2.7, sl); P.nPitch = lerp(P.nPitch, -0.6, sl); P.cPitch = lerp(P.cPitch, 0, sl); }
    a.applyPose(P);
    const sink = sinkAt(k, 0.6), y = lift0 * Math.cos(ang) + 0.2 * Math.sin(ang) - sink, d = lift0 * Math.sin(ang);
    if (fwd) { j.body.position.set(0, y, d); j.body.rotation.set(ang, 0, 0, 'YXZ'); }
    else { j.body.position.set(-dir * d, y, 0); j.body.rotation.set(0, 0, dir * ang, 'YXZ'); }
    setStilts(); deathEnd(a, k, t);
  };
}

// =====================================================================================================================
// STORM WYRM: a spine that flies. No wings, no skin, a thunderstorm caught in its ribs.
// =====================================================================================================================
const WN = 12, WSEG = 0.2;
const wyrmProtos = new Map();
function wyrmRig(ctx) {
  const key = ctx.team; let p = wyrmProtos.get(key);
  if (!p) {
    const g = new Rig(); g.root.name = 'actor'; g.joint('body');
    const B = MAT.bone, OB = MAT.oldbone, ribR = [0, 0.2, 0.31, 0.33, 0.3, 0.24, 0.17, 0.1];
    for (let i = 0; i < WN; i++) {
      const f = 1 - 0.62 * (i / (WN - 1)), r = 0.078 * f, n = 'v' + i; g.joint(n, 'body', 0, 0, -(i + 0.5) * WSEG);
      g.add(n, lathe([[r, -WSEG * 0.36], [r * 0.66, 0], [r, WSEG * 0.36]], B, 8), 0, 0, 0, PI / 2);
      g.add(n, ball(r * 0.74, MAT.flesh, 1), 0, 0, -WSEG * 0.5);
      g.add(n, spike(r * 0.5, r * 3.6, B, 4), 0, r * 0.5, 0, -0.6, 0, 0, [0.6, 1, 1.5]);
      for (const s of [1, -1]) {
        g.add(n, spike(r * 0.36, r * 1.7, B, 4), s * r * 0.6, 0, 0, 0, 0, -s * PI / 2);
        const R = ribR[i] || 0;
        if (R) g.add(n, rope([[s * r, 0, 0], [s * R * 0.95, -R * 0.25, -0.02], [s * R * 0.9, -R * 1.0, -0.05], [s * R * 0.45, -R * 1.6, -0.03], [s * R * 0.12, -R * 1.72, 0.02]], 0.02 * (0.7 + R), i % 2 ? OB : B, 5));
      }
    }
    // the storm it swallowed: a black cloud behind the ribs with the lightning showing through
    const cloud = (rx, ry, rz) => blob(rx, ry, rz, MAT.of(0x2a2f38, 1), { detail: 2, deform(p2, u) { const k = 1 + 0.16 * Math.sin(u.x * 7 + 1) * Math.sin(u.y * 6) + 0.1 * Math.sin(u.z * 9); p2.multiplyScalar(k); } });
    g.add('v2', cloud(0.2, 0.17, 0.2), 0, -0.25, 0.04); g.add('v3', cloud(0.21, 0.18, 0.22), 0.02, -0.26, 0); g.add('v4', cloud(0.17, 0.14, 0.18), -0.02, -0.22, 0);
    g.joint('spark', 'v3', 0, -0.26, 0.1);
    const bolt = MAT.glow(STORM, 1.5);
    for (let i = 0; i < 4; i++) { const a2 = i * 1.7 + 0.4; g.add('spark', grp(at(box(0.016, 0.2, 0.016, bolt, 0), 0, 0.1, 0, 0, 0, 0.35), at(box(0.014, 0.17, 0.014, bolt, 0), -0.062, 0.26, 0, 0, 0, -0.45)), 0, 0, 0, Math.cos(a2) * 1.5, a2, Math.sin(a2) * 1.5); }
    g.add('spark', ball(0.05, bolt, 1));
    // team rags knotted round the spine
    for (const [i, len] of [[5, 0.62], [8, 0.46]]) {
      const f = 1 - 0.62 * (i / (WN - 1)), n = 'v' + i;
      g.add(n, strap(0.078 * f * 1.25, 0.07, MAT.cloth(ctx.team), { seg: 8, thick: 0.02 }), 0, 0, 0, PI / 2);
      g.add(n, strip(0.16, len, MAT.cloth(ctx.team), { ragged: 0.8, taper: 0.6, segs: 4, wave: 0.03 }), 0.03, 0.06, -0.02, 1.25, 0, 0.15);
      g.add(n, strip(0.12, len * 0.75, MAT.cloth(ctx.team, 0.8), { ragged: 0.8, taper: 0.6, segs: 4, wave: 0.03, seed: 4 }), -0.05, 0.03, -0.02, 1.4, 0, -0.3);
    }
    g.add('v' + (WN - 1), blade(0.36, 0.13, 0.03, OB, { tip: 0.6, belly: 0.2 }), 0, 0, -WSEG * 0.4, -PI / 2, 0, PI / 2);
    // skull: long, horned, all teeth
    g.joint('head', 'body', 0, 0, 0.02);
    g.add('head', blob(0.14, 0.115, 0.18, B, { detail: 3, deform(p2, u) { if (u.z > 0) { p2.x *= 1 - 0.3 * u.z; } if (u.y > 0.3 && u.z > 0.2) p2.y += 0.02; } }), 0, 0.03, 0.12);
    g.add('head', blob(0.085, 0.06, 0.22, B, { detail: 2, deform(p2, u) { if (u.y < -0.1) p2.y = -0.006; p2.x *= 1 - 0.25 * u.z; } }), 0, 0.0, 0.38);
    g.add('head', blob(0.03, 0.02, 0.05, MAT.dark, { detail: 1 }), 0, 0.045, 0.52);
    for (const s of [1, -1]) {
      g.add('head', blob(0.048, 0.04, 0.05, MAT.dark, { detail: 1 }), s * 0.082, 0.06, 0.235);
      g.add('head', ball(0.017, MAT.glow(STORM, 1.6), 1), s * 0.094, 0.062, 0.255);
      g.add('head', rope([[s * 0.08, 0.1, 0.06], [s * 0.17, 0.18, -0.04], [s * 0.21, 0.22, -0.2], [s * 0.17, 0.2, -0.38]], 0.03, OB, 6));
      g.add('head', spike(0.03, 0.12, OB, 5), s * 0.17, 0.2, -0.38, -PI / 2 - 0.1, 0, s * 0.3);
      g.add('head', spike(0.025, 0.14, B, 4), s * 0.12, -0.02, 0.02, 0, 0, -s * 2.0);
      for (let i = 0; i < 5; i++) g.add('head', spike(0.014, i === 3 ? 0.085 : 0.055, MAT.tooth, 4), s * (0.07 - i * 0.008), -0.002, 0.27 + i * 0.062, PI, 0, s * 0.12);
    }
    g.joint('jaw', 'head', 0, -0.035, 0.1);
    g.add('jaw', blob(0.075, 0.03, 0.22, OB, { detail: 2, deform(p2, u) { if (u.y > 0.1) p2.y = 0.004; p2.x *= 1 - 0.3 * u.z; } }), 0, -0.02, 0.2);
    g.add('jaw', blob(0.04, 0.012, 0.15, MAT.flesh, { detail: 1 }), 0, -0.01, 0.2);
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) g.add('jaw', spike(0.013, i === 2 ? 0.075 : 0.05, MAT.tooth, 4), s * (0.058 - i * 0.008), -0.012, 0.2 + i * 0.062, 0, 0, s * -0.1);
    bake(g.root); p = g.root; wyrmProtos.set(key, p);
  }
  return new Rig(p.clone(true));
}
function wyrm(ctx) {
  const rig = wyrmRig(ctx), j = rig.j, V = []; for (let i = 0; i < WN; i++) V.push(j['v' + i]);
  const s = { t: 0, ph: 1.3, scale: 1, rage: 0, stun: 0, amp: spring(0.25), bank: spring(0), dead: null }, seed = 5;
  const a = { root: rig.root, j, rig, radius: 0.6, height: 0.9, team: ctx.team, gore: ctx.gore !== false, s, deathTime: 2.0, wounds: [], mat: ownPaint(rig.root), pool: null,
    update(st) {
      if (s.dead) return;
      let dt = st.dt ?? 0.016; if (dt > 0.1) dt = 0.1;
      const frozen = !!st.frozen, ldt = frozen ? 0 : dt * (st.raging ? 1.3 : 1); s.t += ldt; const t = s.t + seed;
      s.scale += ((st.huge ? 1.45 : 1) - s.scale) * sat(dt * 5); a.root.scale.setScalar(s.scale);
      s.stun += ((st.stunned ? 1 : 0) - s.stun) * sat(dt * 8); s.rage += ((st.raging ? 1 : 0) - s.rage) * sat(dt * 6);
      const speed = frozen ? 0 : (st.speed || 0) / s.scale, sp = st.spawn ?? 1, e = EASE.out(remap(sp, 0.04, 0.85)), ha = hurtAmt(st);
      // attack: 0..1 rear back with the jaw open, 1 strike, 1..2 settle
      let ap = 0, rear = 0, snap = 0, flare = 0;
      if (st.attack >= 0 && !frozen && !st.stunned) { const hit = hitTime(st), post = clamp((st.attackDur || 1) - hit, 0.3, 0.7); ap = st.attack < hit ? st.attack / hit : 1 + (st.attack - hit) / post;
        if (ap < 2) { rear = ap < 1 ? EASE.out(ap) : 1 - smooth((ap - 1) / 0.25); snap = ap < 1 ? 0 : Math.sin(sat((ap - 1) / 0.7) * PI); flare = ap < 1 ? ap * ap * 0.7 : Math.exp(-(ap - 1) * 5); } }
      s.ph += ldt * (2.4 + speed * 2.2 + s.rage * 1.5 - s.stun * 1.4);
      const A = s.amp.step(0.25 + 0.06 * sat(speed) + 0.12 * ha + 0.07 * rear + 0.05 * s.rage, dt, 60, 8), Q = 2.5, lift = a.root.position.y / s.scale;
      const bank = s.bank.step(0.1 * Math.sin(t * 0.7) + ha * 0.5, dt, 30, 5);
      j.body.position.set(0, 0.06 * Math.sin(t * 1.5) - (lift + 0.2) * (1 - e) - s.stun * 0.15, 1.15 + 0.5 * (1 - e) * 0);
      j.body.rotation.set(-0.5 * (1 - e) + 0.06 * Math.sin(t * 0.9), 0, bank * 0.4, 'YXZ');
      for (let i = 0; i < WN; i++) {
        const u = (i + 0.5) * WSEG, env = 0.3 + 0.7 * sat(u / 1.3), an = s.ph - u * Q, an2 = s.ph * 0.55 - u * 1.5 + 1.3, front = Math.exp(-i * 0.55);
        const x = A * env * Math.sin(an), dx = -A * env * Q * Math.cos(an), y = 0.13 * env * Math.sin(an2) - 0.05 * u * u * s.stun + rear * 0.2 * front, dy = -0.13 * env * 1.5 * Math.cos(an2) - rear * 0.28 * front;
        V[i].position.set(x, y, -u - rear * 0.1 * front + snap * 0.22 * front);
        V[i].rotation.set(Math.atan(dy), Math.atan(-dx), -dx * 0.5 + bank + ha * 0.6 * Math.sin(i * 1.7), 'YXZ');
      }
      const hx = A * 0.3 * Math.sin(s.ph), ls = t * 0.45, li = Math.floor(ls), look = lerp(hash(li + seed) - 0.5, hash(li + 1 + seed) - 0.5, smooth((ls - li) / 0.2));
      j.head.position.set(hx, 0.09 * 0.3 * Math.sin(s.ph * 0.55 + 1.3) + rear * 0.26, 0.04 - rear * 0.16 + snap * 0.34);
      j.head.rotation.set(-0.62 * rear + 0.35 * snap + 0.08 * Math.sin(t * 1.3) - 0.3 * ha + 0.4 * s.stun, Math.atan(A * 0.3 * Q * Math.cos(s.ph)) * 0.6 + look * 0.7 * (1 - rear), bank + 0.5 * s.stun * Math.sin(t * 2), 'YXZ');
      j.jaw.rotation.x = Math.max(0.12 + 0.08 * Math.sin(t * 2.1), rear * 0.95, ha * 0.8, s.rage * 0.5, snap > 0.3 ? 0 : 0);
      // lightning: restless, and bright for a moment when it strikes
      const fi = Math.floor(t * 13), fk = hash(fi + 0.5), on = fk > 0.55 ? 1 : 0.25;
      j.spark.scale.setScalar(Math.max(0.05, (0.55 + 0.45 * fk) * on + flare * 1.5 + s.rage * 0.3) * (frozen ? 0.2 : 1));
      j.spark.rotation.set(fk * 6, hash(fi + 7.7) * 6, hash(fi + 3.1) * 6);
      spawnPool(a, sp, s.scale); if (a.pool) a.pool.position.y = 0.012 - lift;
      surfaceFx(a.mat, st, s.rage, seed);
    },
    // comes apart: every bone lets go of the next, tail first, and they rain down. The skull lands last.
    death(k, st) {
      const t = k * a.deathTime;
      if (!s.dead) {
        if (a.pool) { a.root.remove(a.pool); a.pool = null; }
        const r = rng(77 + (st && st.u ? st.u.id || 0 : 0) * 7), drop = a.root.position.y / s.scale + j.body.position.y, parts = [];
        const add = (o, d, rad, vz) => { const p = { o, px: o.position.x, py: o.position.y, pz: o.position.z, vx: r.range(-0.9, 0.9), vy: r.range(0.2, 1.6), vz: vz + r.range(-0.5, 0.5), r: rad - drop, w: r.range(3, 8), wx: r() * 2 - 1, wy: r() * 0.6 - 0.3, wz: r() * 2 - 1, q0: o.quaternion.clone(), d };
          const n = Math.hypot(p.wx, p.wy, p.wz) || 1; p.wx /= n; p.wy /= n; p.wz /= n; parts.push(p); };
        for (let i = 0; i < WN; i++) add(V[i], (WN - 1 - i) * 0.035, 0.06, 0.2);
        add(j.head, WN * 0.035 + 0.05, 0.1, 1.2);
        s.dead = { parts, drop }; a.deathKind = 'scatter'; a.wounds = [];
        j.body.rotation.set(0, 0, 0);
      }
      const dd = s.dead, sink = sinkAt(k, 0.3);
      for (let i = 0; i < dd.parts.length; i++) { const p = dd.parts[i]; if (t > p.d) flightPart(p, t - p.d, sink); else { p.o.position.x = p.px + 0.02 * Math.sin(t * 60 + i); } }
      j.jaw.rotation.x = 0.9; j.spark.scale.setScalar(Math.max(0.001, 1.6 * (1 - sat(t / 0.35))));
      a.mat.emissive.setRGB(0, 0, 0); const d = 1 - 0.25 * sat(t); a.mat.color.setRGB(d, d, d); a.root.visible = k < 0.995;
    } };
  a.update({ t: 0, dt: 0, spawn: 1 });
  return a;
}

// =====================================================================================================================
// DREADHULK: a huge, happy idiot with a siege tower strapped to his back and two maniacs in it.
// =====================================================================================================================
function towerManiac(h, n, x, y, z, seed, team) {
  const rig = h.rig, R = 0.105, rag = MAT.rag(seed % 2 ? 0x57503f : 0x443c35), skin = seed % 2 ? 'pale' : 'tan';
  rig.joint(n, 'tower', x, y, z);
  rig.add(n, blob(0.15, 0.2, 0.12, rag, { detail: 2 }), 0, 0.2, 0);
  rig.add(n, strap(0.14, 0.05, MAT.cloth(team), { seg: 8, flat: 0.8, thick: 0.02 }), 0, 0.36, 0, 0.5, 0, 0.7);
  for (const s of [1, -1]) {
    rig.add(n, taper(0.2, 0.05, 0.04, MAT.skin(skin), { seg: 6 }), s * 0.16, 0.34, 0.02, -1.2, 0, s * 0.15);
    rig.add(n, taper(0.18, 0.045, 0.04, MAT.skin(skin), { seg: 6 }), s * 0.13, 0.27, 0.2, -1.5, 0, -s * 0.55);
  }
  rig.add(n, GEAR.crossbow({ s: 0.8, w: 0.42 }), 0, 0.26, 0.3);
  rig.joint(n + 'h', n, 0, 0.4, 0.02);
  buildHead(rig, rig.j[n + 'h'], R, { prefix: n, detail: 'low', skin, seed, mad: 1, eye: 1.3, teeth: 7, bad: 0.8, jaw: 1.05, hair: seed % 2 ? 'mohawk' : 'wild', hairHex: seed % 2 ? 0x7a2a1a : 0x1d1814, tongue: seed % 2 ? 'loll' : false, paint: 'band', team });
}
function buildHulk(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 91, height: 2.7, heads: 7.6, bulk: 1.62, belly: 0.4, hunch: 0.3, shoulders: 1.22, arms: 1.22, hands: 1.75, feet: 1.3, legs: 0.41, radius: 0.85, skin: 'tan',
    gait: { ...GAITS.brute, stride: 0.9, bob: 1.7, sway: 2.2, arm: 1.0 }, hold: { R: 'side', L: 'side' }, attack: 'smash', deaths: ['collapse'], noHuge: false,
    look: { legs: MAT.hide, feet: MAT.blackiron, pelvis: MAT.hide },
    face: { mad: 0.15, eye: 0.85, jaw: 1.45, chin: 1, brow: 1.7, nose: 1.4, teeth: 5, bad: 0.9, tongue: true, hair: 'bald', beard: 'stubble', grin: 1.1, ears: 1.4 } });
  const D = h.D, R = D.R, W = MAT.wood, DW = MAT.darkwood;
  h.belt({ w: 0.11, buckle: MAT.iron }).tabard({ len: D.thigh * 0.9, w: D.hip * 2.0 }).bracers({ mat: MAT.iron }).wraps('knee', { mat: MAT.leather, n: 3 });
  h.both('hand', () => strap(D.hand * 0.5, D.hand * 0.5, MAT.iron, { seg: 8, flat: 1.5, thick: 0.03 }), 0, -D.hand * 0.75, 0);     // iron knuckle bands
  // harness: a yoke across the shoulders, crossed chains on the chest
  h.add('chest', box(D.sh * 2.5, 0.16, 0.2, DW, 0.03), 0, D.T * 0.5, -D.depth * 0.55);
  for (const s of [1, -1]) h.add('chest', chain([[s * D.sh * 0.85, D.T * 0.46, -D.depth * 0.2], [s * D.sh * 0.5, D.T * 0.3, D.depth * 1.1], [-s * D.sh * 0.35, -D.T * 0.05, D.depth * 1.3]], 0.04, MAT.iron));
  // the tower: four posts up from the yoke, a planked fighting top over his head, a banner
  const ty = D.T * 0.5 + D.neckLen + R * 2 + 0.16, tw = 1.12, td = 0.92;
  h.rig.joint('tower', 'chest', 0, D.T * 0.5, -D.depth * 0.55);
  const yb = ty - D.T * 0.5;                                                     // platform height above the tower joint
  for (const sx of [1, -1]) for (const sz of [1, -1]) h.add('tower', box(0.1, yb + 0.5, 0.1, DW, 0.012), sx * (tw / 2 - 0.05), (yb + 0.5) / 2 - 0.02, sz * (td / 2 - 0.05) + 0.02, sz * -0.03, 0, sx * 0.03);
  h.add('tower', box(0.07, 1.25, 0.07, DW, 0.01), 0, yb * 0.5, -td / 2 + 0.04, 0, 0, 0.75); h.add('tower', box(0.07, 1.25, 0.07, DW, 0.01), 0, yb * 0.5, -td / 2 + 0.04, 0, 0, -0.75);
  h.add('tower', box(tw + 0.12, 0.07, td + 0.12, W, 0.012), 0, yb, 0.02);
  const plank = (w, hh, x, z, ry, i) => at(box(w, hh, 0.04, i % 3 === 1 ? DW : W, 0.008), x, yb + 0.035 + hh / 2, z, 0, ry, (hash(i * 3.1) - 0.5) * 0.05);
  for (let i = 0; i < 6; i++) { const x = (i - 2.5) * (tw / 6); h.add('tower', plank(tw / 6 - 0.012, i === 1 || i === 4 ? 0.2 : 0.36 + hash(i) * 0.08, x, td / 2 + 0.04, 0, i)); h.add('tower', plank(tw / 6 - 0.012, 0.4 + hash(i + 9) * 0.1, x, -td / 2, 0, i + 6)); }
  for (let i = 0; i < 5; i++) { const z = (i - 2) * (td / 5) + 0.02; for (const s of [1, -1]) h.add('tower', plank(td / 5 - 0.012, 0.34 + hash(i + s * 4 + 20) * 0.1, s * (tw / 2 + 0.03), z, PI / 2, i + (s > 0 ? 12 : 17))); }
  h.add('tower', box(tw + 0.16, 0.045, 0.05, MAT.iron, 0.006), 0, yb + 0.2, td / 2 + 0.065); h.add('tower', studs(7, [-tw / 2, yb + 0.2, td / 2 + 0.095], [tw / 2, yb + 0.2, td / 2 + 0.095], 0.018, MAT.steel));
  h.add('tower', GEAR.shield({ kind: 'round', r: 0.2, team: ctx.team }), -tw / 2 - 0.07, yb + 0.2, 0.05, 0, -PI / 2, 0);
  h.add('tower', GEAR.shield({ kind: 'round', r: 0.2, team: ctx.team }), tw / 2 + 0.07, yb + 0.2, 0.05, 0, PI / 2, 0);
  h.add('tower', cyl(0.025, 0.03, 1.3, DW, 6), tw / 2 - 0.08, yb + 0.65, -td / 2 + 0.08);
  h.cloth('tower', { w: 0.5, len: 0.66, mat: MAT.cloth(ctx.team), segs: 3, x: tw / 2 - 0.08, y: yb + 1.27, z: -td / 2 + 0.06, ry: PI, taper: 0.75, ragged: 0.7, stiff: 0.5 });
  towerManiac(h, 'manL', tw * 0.24, yb + 0.035, td * 0.2, 2, ctx.team);
  towerManiac(h, 'manR', -tw * 0.24, yb + 0.035, td * 0.2, 3, ctx.team);
  return h.finish();
}
function dressHulk(a) {
  const j = a.j, men = [j.manL, j.manR], heads = [j.manLh, j.manRh], jaws = [j.manLjaw, j.manRjaw], kick = [spring(0), spring(0)]; let lastB = -1, part = null, P0 = false;
  a.height = 2.7 + 1.0;
  a.onPose = (P, st) => { P.nPitch -= 0.1; P.jaw = Math.max(P.jaw, 0.2); P.brow = Math.max(P.brow, 0.4); };
  a.onUpdate = st => {
    const dt = Math.min(st.dt ?? 0.016, 0.1), t = st.t || 0, b = st.u && typeof st.u.b === 'number' ? st.u.b : -1;
    if (b !== lastB) { if (lastB >= 0 && b >= 0) kick[b & 1].kick(9); lastB = b; }
    const sw = a.s.speed !== undefined ? 0 : 0, lean = j.chest.rotation.x + j.spine.rotation.x;
    for (let i = 0; i < 2; i++) {
      const k = kick[i].step(0, dt, 90, 9), s = i ? -1 : 1, look = Math.sin(t * (0.7 + i * 0.23) + i * 2);
      men[i].rotation.set(-lean * 0.8 + 0.18 - k * 0.5 + 0.05 * Math.sin(t * 2.3 + i), s * 0.25 + 0.35 * look, 0.06 * Math.sin(t * 1.7 + i * 3), 'YXZ');
      men[i].position.y = men[i].userData.y0 ?? (men[i].userData.y0 = men[i].position.y); men[i].position.y += 0.03 * Math.abs(Math.sin(t * 3.1 + i * 1.5)) - k * 0.03;
      heads[i].rotation.set(-0.15 + 0.1 * Math.sin(t * 1.9 + i), 0.3 * Math.sin(t * 1.1 + i * 4), 0.15 * Math.sin(t * 2.6 + i));
      if (jaws[i]) jaws[i].rotation.x = 0.25 + 0.2 * Math.sin(t * 5 + i * 2) + Math.max(0, k) * 0.6;
    }
  };
  // down on his knees and onto his face; the tower tears off his back and goes over his head. The maniacs have jumped.
  const kitDeath = a.death;
  a.death = (k, st) => {
    const t = k * a.deathTime;
    if (!P0) { P0 = true; men[0].visible = men[1].visible = false; kitDeath.call(a, k, st); a.root.updateWorldMatrix(true, true); part = flingPart(a.root, j.tower, 0.25, 1.6, 1.5, 1.7, 0.45, rng(91 + (st && st.u ? st.u.id || 0 : 0))); part.wx = 1; part.wy = 0; part.wz = 0.15; part.t0 = 0.55; }
    else kitDeath.call(a, k, st);
    if (t > part.t0) flightPart(part, t - part.t0, sinkAt(k, 1.3));
    else { part.o.position.set(part.px, part.py - 0.25 * smooth(t / part.t0), part.pz + 0.3 * smooth(t / part.t0)); }
  };
}

// =====================================================================================================================
// BLOOD SURGEON: apron, saw, a rack of somebody else's blood. Heals with one hand what he took with the other.
// =====================================================================================================================
function bloodJar(r = 0.07) {
  return grp(at(lathe([[0.001, -r * 1.3], [r * 0.9, -r * 1.3], [r, -r * 1.0], [r, r * 0.5], [r * 0.55, r * 0.95], [r * 0.55, r * 1.25], [0.001, r * 1.25]], GLASS, 10), 0, 0, 0),
    at(cyl(r * 0.5, r * 0.58, r * 0.4, MAT.wood, 8), 0, r * 1.4, 0), at(strap(r * 0.6, r * 0.14, MAT.rope, { seg: 8 }), 0, r * 1.05, 0));
}
function buildSurgeon(ctx) {
  const APRON = MAT.of(0x5a2420, 0.42), RED = MAT.of(0x4e0a0b, 0.3);
  const h = makeHumanoid({ ...ctx, seed: 101, height: 1.64, heads: 4.9, bulk: 1.12, belly: 0.3, hunch: 0.22, arms: 1.05, hands: 1.45, radius: 0.42, skin: 'pale',
    gait: { ...GAITS.soldier, stride: 0.92, bob: 1.3, sway: 1.2, twitch: 0.8, lean: 0.1 }, hold: { R: 'high', L: 'ready' }, attack: 'throw', deaths: ['decap', 'knockback'],
    look: { torso: MAT.rag(0x8c8571), legs: MAT.rag(0x3a3530), feet: MAT.hide, forearms: RED, hands: RED },
    face: { mad: 1, eye: 1.3, jaw: 1.1, chin: 0.6, brow: 1.1, nose: 1.2, teeth: 10, bad: 0.5, hair: 'bald', beard: 'chops', hairHex: 0x8a8272, grin: 1.2 } });
  const D = h.D, R = D.R, F = h.face;
  h.helm('cap', { mat: MAT.rag(0x9a927c), trim: MAT.leather });
  h.add('neck', strap(D.rNeck * 1.45, 0.08, MAT.cloth(ctx.team), { seg: 10, thick: 0.03 }), 0, D.neckLen * 0.5, 0.01, 0.25);
  h.add('chest', strip(0.13, 0.2, MAT.cloth(ctx.team), { ragged: 0.6, taper: 0.5 }), 0.05, D.T * 0.47, D.depth * 1.02, -0.25, 0, -0.2);
  // a brass loupe strapped over one eye
  h.add('head', strap(R * 0.2, R * 0.14, MAT.brass, { seg: 10, thick: R * 0.05 }), F.ex, F.ey, F.eyeZ + R * 0.12, PI / 2);
  h.add('head', strap(R * 0.84, R * 0.07, MAT.leather, { seg: 14, flat: 1.12 }), 0, F.ey + R * 0.05, F.cz - R * 0.02, 0, 0, 0.12);
  // the apron: wet leather from collar to shin, team sash over it
  const zf = D.depth * 1.3 + D.belly * D.depth * 0.25;
  h.add('chest', plate(D.sh * 0.78, D.T * 0.55, 2.0, APRON, { thick: 0.014, bulge: 0.1, seg: 6, flat: D.depth * 1.22 / (D.sh * 0.78) }), 0, D.T * 0.17, 0.008);
  h.add('neck', strap(D.rNeck * 1.25, 0.03, MAT.leather, { seg: 8 }), 0, D.neckLen * 0.3, 0, 0.5);
  h.belt({ buckle: MAT.brass });
  h.cloth('belt', { w: D.hip * 2.6, len: D.thigh * 1.5, mat: APRON, segs: 3, z: zf, ry: 0, taper: 1.05, ragged: 0.25, stiff: 1.4 });
  h.cloth('belt', { w: D.hip * 1.2, len: D.thigh * 0.8, mat: MAT.cloth(ctx.team), segs: 2, x: -D.hip * 1.25, z: 0, ry: -PI / 2, taper: 0.7, ragged: 0.6 });
  h.wraps('elbow', { mat: MAT.rag(0x8c8571), n: 2, from: 0.0, span: 0.15 });
  // rack of jars on his back
  const rk = new THREE.Group();
  rk.add(at(box(0.44, 0.68, 0.05, MAT.wood, 0.01), 0, 0.08, 0)); rk.add(at(box(0.48, 0.04, 0.2, MAT.darkwood, 0.008), 0, -0.22, -0.09)); rk.add(at(box(0.48, 0.04, 0.2, MAT.darkwood, 0.008), 0, 0.03, -0.09));
  for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) if (!(i === 2 && k === 1)) rk.add(at(bloodJar(0.062), (i - 1) * 0.15, -0.115 + k * 0.25, -0.1));
  rk.add(at(box(0.5, 0.16, 0.012, MAT.cloth(ctx.team), 0), 0, 0.33, -0.01)); rk.add(at(box(0.5, 0.03, 0.02, MAT.leather, 0), 0, -0.1, -0.19)); rk.add(at(box(0.5, 0.03, 0.02, MAT.leather, 0), 0, 0.15, -0.19));
  h.add('back', rk, 0, 0.02, -0.04);
  for (const s of [1, -1]) h.add('chest', strap(D.sh * 0.5, 0.04, MAT.leather, { seg: 8, flat: 0.8 }), s * D.sh * 0.4, D.T * 0.28, 0, 0, 0, s * 0.25);
  // bone saw in the left hand, the next jar in the right
  const saw = grp(at(blade(0.36, 0.085, 0.01, MAT.steel, { single: true, tip: 0.1, notch: 0.35, seed: 6 }), 0, 0.08, 0.01), at(cyl(0.02, 0.018, 0.15, MAT.bone, 7), 0, 0.01, 0),
    at(rope([[0, 0.07, -0.03], [0, 0.2, -0.1], [0, 0.38, -0.08], [0, 0.44, -0.03]], 0.011, MAT.iron), 0, 0, 0));
  h.hold('L', saw);
  h.rig.joint('jar', 'weaponR', 0, 0.02, 0);
  h.add('jar', bloodJar(0.075), 0, 0.03, 0);
  h.dangle('belt', GEAR.pouch({ r: 0.07 }), { x: 0.22, z: 0.1 });
  return h.finish();
}
function dressSurgeon(a) {
  const jar = a.j.jar, g = spring(1);
  a.onPose = (P, st) => { P.jaw = Math.max(P.jaw, 0.3); P.brow += 0.3; };
  a.onUpdate = st => {
    const dt = Math.min(st.dt ?? 0.016, 0.1), tA = st.attack >= 0 ? st.attack - hitTime(st) : -1, gone = tA >= -0.02 && tA < 0.55;
    if (gone) { g.x = 0; g.v = 0; }
    jar.scale.setScalar(Math.max(0.001, g.step(gone ? 0 : 1, dt, 150, 14)));
  };
}

// ---- BOLT BROTHER: the one with the crossbow ------------------------------------------------------------------------
function buildBolter(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 111, height: 1.76, heads: 5.2, bulk: 0.92, hunch: 0.16, arms: 1.05, radius: 0.42, skin: 'tan', gait: 'sneak', hold: { R: 'aim', L: 'side' }, attack: 'crossbow',
    deaths: ['knockback', 'decap'], look: { torso: MAT.leather, legs: MAT.rag(0x2f2c28), feet: MAT.hide },
    face: { mad: 0.85, eye: 1.1, jaw: 1.05, chin: 0.7, brow: 1.2, nose: 1.3, teeth: 8, bad: 0.7, hair: 'topknot', hairHex: 0x2a1a12, beard: 'chops', scar: true, paint: 'band', grin: 0.8 } });
  const D = h.D;
  h.pauldron('L', { size: 1.1, mat: MAT.iron }).belt({ buckle: MAT.iron }).tabard({ w: D.hip * 1.7, len: D.thigh * 0.9 }).bracers().wraps('knee', { mat: MAT.leather });
  h.cape({ len: D.T * 0.9, w: D.sh * 1.5 });
  h.add('chest', strap(D.sh * 0.82, 0.06, MAT.hide, { seg: 12, flat: D.depth * 1.2 / (D.sh * 0.82) }), 0, D.T * 0.2, 0.01, 0, 0, 0.62);
  h.add('back', GEAR.quiver({ team: ctx.team }), 0.1, 0.02, -0.05, 0, 0, -0.45);
  h.hold('R', GEAR.crossbow({ s: 1.3 }));
  h.dangle('belt', GEAR.skull({ r: 0.06 }), { x: -0.2, z: 0.1 });
  return h.finish();
}

// =====================================================================================================================
export const UNITS = {
  bloat: ctx => make('bloat', ctx, buildBloat, dressBloat),
  obsidian: ctx => make('obsidian', ctx, buildObsidian, dressObsidian),
  hivemaw: ctx => make('hivemaw', ctx, buildHivemaw, dressHivemaw),
  mortar: ctx => make('mortar', ctx, buildMortar, dressMortar),
  voidpriest: ctx => make('voidpriest', ctx, buildVoidpriest, dressVoidpriest),
  gallows: ctx => make('gallows', ctx, buildGallows, dressGallows),
  wyrm: ctx => wyrm(ctx),
  hulk: ctx => make('hulk', ctx, buildHulk, dressHulk),
  surgeon: ctx => make('surgeon', ctx, buildSurgeon, dressSurgeon),
  bolter: ctx => make('bolter', ctx, buildBolter),
  kevin: ctx => kevin(ctx),
  hornet: ctx => make('hornet', ctx, buildHornet),
};
