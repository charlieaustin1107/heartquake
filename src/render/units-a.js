// HEARTQUAKE fighters, set A: scabs, hound, corpselight, coffin, splinter, crows, thief, digger, chain, gorewheel, drummer,
// brothers (the axe brother; his crossbow twin `bolter` lives in units-b). Built on kit.js. Every design here is our own.
//   export const UNITS = { cardId: ctx => actor }      ctx = { team: 'me' | 'foe' | 'ally', gore: bool }
// Each card is built once per team and cloned afterwards (shared geometry); what a clone needs of its own (hooks, springs,
// card state such as lid planks left) is set up in that card's `setup`. Nothing here allocates inside update().
import * as THREE from '../../vendor/three.min.js';
import { MAT, GEAR, ATTACKS, makeHumanoid, makeQuadruped, makeFlyer, at, grp, box, cyl, taper, lathe, blob, ball, spike, plate, strap, studs,
  rope, chain, strip, loft, blade, mirrorMove, flingPart, flightPart, sat, lerp, smooth, remap, rng, spring, EASE } from './kit.js';

const PI = Math.PI, TAU = PI * 2;
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const NOU = {};                                                       // stands in for st.u when the stage gives none

// ---- plumbing ---------------------------------------------------------------------------------------------------------
const bases = new Map();
function fab(id, ctx, build, setup) {
  const key = id + ':' + (ctx.team ?? 'me') + (ctx.gore === false ? ':clean' : '');
  let b = bases.get(key); if (!b) { b = build(ctx); bases.set(key, b); }
  const a = b.clone(); a.card = id; if (setup) setup(a, ctx); return a;
}
// Run extra work alongside the kit's death: start(actor, st) once, each(actor, seconds, k, st) every frame.
function onDeath(a, start, each) {
  const kitDeath = a.death; let begun = false;
  a.death = function (k, st) { kitDeath.call(this, k, st); if (!begun) { begun = true; if (start) start(this, st); } if (each) each(this, k * this.deathTime, k, st); };
}
const sinkOf = (a, k) => smooth(remap(k, 0.84, 1)) * a.height * 0.5;   // how far the kit has sunk the remains
// Point a part's +Y along a direction, at a place.
function aim(o, x, y, z, dx, dy, dz, s = 1) { o.position.set(x, y, z); o.quaternion.setFromUnitVectors(UP, _v.set(dx, dy, dz).normalize()); o.scale.setScalar(s); return o; }
// Let a joint hang straight down in the world from whatever is carrying it, with a little swing. sp = [spring, spring].
function hang(o, sp, dt, stiff = 46, damp = 4.5) {
  o.parent.getWorldQuaternion(_q).invert(); _v.set(0, -1, 0).applyQuaternion(_q);
  if (!sp.live) { sp.live = true; sp[0].x = _v.x; sp[1].x = _v.z; }
  _v.x = sp[0].step(_v.x, dt, stiff, damp); _v.z = sp[1].step(_v.z, dt, stiff, damp);
  o.quaternion.setFromUnitVectors(DOWN, _v.normalize());
}
const springs = () => [spring(), spring()];
// Take a joint off the body and remember where it was, to fly it somewhere by hand.
function loose(a, joint) { a.root.updateWorldMatrix(true, true); a.root.attach(joint); return { o: joint, p: joint.position.clone(), q: joint.quaternion.clone(), to: new THREE.Quaternion() }; }
// A tongue of fire: hot at the root, dark at the tip. Stands up +Y from its origin.
function flame(len, w) {
  const pts = []; for (let i = 0; i <= 7; i++) { const k = i / 7; pts.push(new THREE.Vector2(Math.max(0.0005, w * Math.sin(Math.min(1, k * 3.2) * PI / 2) * Math.pow(1 - k, 0.8) * 1.35), len * k)); }
  const g = new THREE.LatheGeometry(pts, 7); g.scale(1, 1, 0.62); g.deleteAttribute('uv');
  for (let i = 0, ps = g.attributes.position; i < ps.count; i++) { const k = ps.getY(i) / len; ps.setX(i, ps.getX(i) + w * 0.9 * k * k * Math.sin(k * 4)); }   // a lick, not a cone
  g.computeVertexNormals();
  const n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color(), hot = new THREE.Color(0xffb53c), mid = new THREE.Color(0xf2560f), tip = new THREE.Color(0x7c1505);
  for (let i = 0; i < n; i++) { const k = sat(g.attributes.position.getY(i) / len); if (k < 0.45) c.copy(hot).lerp(mid, k / 0.45); else c.copy(mid).lerp(tip, (k - 0.45) / 0.55); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Mesh(g, MAT.glow(0xf2560f, 0.4));
}
const stitch = (len, m = MAT.of(0x17100d, 0.8)) => box(len * 0.22, len, len * 0.2, m, 0);
// A flayed face, hanging from its brow at the origin.
function flatFace(tone, s = 1) {
  const g = new THREE.Group(), m = MAT.skin(tone);
  g.add(at(blob(0.075, 0.1, 0.014, m, { detail: 1, deform(p, u) { if (u.y < 0) p.x *= 1 + 0.25 * u.y; } }), 0, -0.1, 0));
  for (const k of [1, -1]) g.add(at(blob(0.02, 0.014, 0.012, MAT.dark, { detail: 1 }), k * 0.03, -0.075, 0.008));
  g.add(at(blob(0.028, 0.018, 0.012, MAT.dark, { detail: 1 }), 0, -0.15, 0.006)); g.add(at(blob(0.012, 0.028, 0.016, m, { detail: 1 }), 0, -0.105, 0.012));
  g.scale.setScalar(s); return g;
}

// =====================================================================================================================
// Scab Pack: four feral runts with cleavers. All ears, scabs and bad intentions.
// =====================================================================================================================
function buildScab(ctx) {
  const skin = 0x7f705a;
  const h = makeHumanoid({ ...ctx, seed: 21, detail: 'low', height: 1.04, heads: 3.7, bulk: 1.05, hunch: 0.55, arms: 1.32, legs: 0.36, hands: 1.8, feet: 1.3, shoulders: 1.1, radius: 0.32, skin,
    gait: 'feral', hold: { R: 'high', L: 'claw' }, attack: ['chop', 'slash'], deaths: ['burst', 'decap', 'split', 'knockback'],
    look: { legs: MAT.rag(0x3a2f26), feet: MAT.skin(skin) },
    face: { mad: 1, eye: 1.2, teeth: 6, bad: 1, tongue: 'loll', ears: 2.2, hair: 'bald', paint: 'band', jaw: 1.3, chin: 0.5, nose: 0.9, brow: 1.7, iris: 0x8a7a1c } });
  const D = h.D, R = D.R, scab = MAT.of(0x4d1613, 0.75), sore = MAT.of(0x86302a, 0.4);
  h.add('head', blob(R * 0.36, R * 0.07, R * 0.32, scab, { detail: 1 }), R * 0.26, R * 1.93, R * 0.1, 0.05, 0, -0.33);
  h.add('head', blob(R * 0.24, R * 0.06, R * 0.28, sore, { detail: 1 }), -R * 0.4, R * 1.8, -R * 0.25, -0.3, 0, 0.5);
  h.add('head', blob(R * 0.2, R * 0.22, R * 0.06, scab, { detail: 1 }), -R * 0.1, R * 1.25, -R * 0.82);
  h.add('chest', blob(D.sh * 0.34, D.T * 0.16, 0.022, scab, { detail: 1 }), -D.sh * 0.25, D.T * 0.3, -D.depth * 0.98, 0, 0, 0.4);
  h.add('chest', blob(D.sh * 0.2, D.T * 0.1, 0.02, sore, { detail: 1 }), D.sh * 0.4, D.T * 0.12, -D.depth * 0.86, 0, 0.3, -0.3);
  h.both('arm', () => blob(D.rArm * 0.5, D.rArm * 0.9, D.rArm * 0.7, scab, { detail: 1 }), D.rArm * 0.82, -D.upper * 0.35, 0);
  h.belt({ mat: MAT.rope, buckle: false }).tabard({ w: D.hip * 2.6, len: D.thigh * 1.05, segs: 1, backLen: 0.9 }).wraps('elbow', { n: 2 });
  h.add('chest', rope([[-D.sh * 0.72, D.T * 0.5, 0.02], [-D.sh * 0.4, D.T * 0.3, D.depth * 0.95], [0, D.T * 0.2, D.depth * 1.15], [D.sh * 0.4, D.T * 0.3, D.depth * 0.95], [D.sh * 0.72, D.T * 0.5, 0.02]], 0.009, MAT.rope));
  for (let i = -2; i <= 2; i++) h.add('chest', spike(0.014, 0.06, MAT.tooth, 4), i * D.sh * 0.19, D.T * (0.2 + Math.abs(i) * 0.045), D.depth * (1.16 - Math.abs(i) * 0.09), PI, 0, i * 0.12);
  // a crest of rusty nails somebody hammered in. He kept them.
  for (let i = 0; i < 5; i++) { const an = -0.55 + i * 0.36; h.j.head.add(aim(spike(R * 0.07, R * (0.42 + (i % 2) * 0.14), MAT.rust, 4), (i % 2 ? 0.04 : -0.04) * R, R + Math.cos(an) * R * 0.93, R * 0.12 - Math.sin(an) * R * 0.88, (i % 2 ? 0.15 : -0.15), Math.cos(an), -Math.sin(an))); }
  h.hold('R', GEAR.cleaver({ len: 0.36, w: 0.16 }));
  return h.finish();
}

// =====================================================================================================================
// Cinder Hound: charred to the bone and still burning. Opens with a flat-out flaming lunge (sim: u.kt while u.a).
// =====================================================================================================================
const FLAMES = ['fl0', 'fl1', 'fl2', 'fl3', 'fl4'];
function buildHound(ctx) {
  const hide = MAT.of(0x241b17, 0.9), ember = MAT.glow(0xff5a12, 0.55);
  const q = makeQuadruped({ ...ctx, seed: 4, height: 0.68, length: 0.92, bulk: 1.2, neck: 0.42, head: 1.15, tail: 0.75, radius: 0.42, hide, attack: 'bite', gait: { lope: 1.15 },
    beastHead: { snout: 1.15, fangs: 1.5, eyes: 0xff8a1e, ears: 1.25, jaw: 1.1 }, deaths: ['collapse', 'knockback', 'burst'] });
  const D = q.D, rc = D.rc, L = D.L;
  // ribs showing through the burnt hide, and the fire still alive in the cracks along the spine
  for (let i = 0; i < 4; i++) q.add('trunk', strap(rc * (0.74 - i * 0.02), 0.022, MAT.of(0x7c6a55, 0.7), { seg: 10, flat: 1.1, thick: 0.012 }), 0, 0, L * (0.2 - i * 0.12), PI / 2);
  q.add('trunk', studs(7, [0, rc * 0.76, L * 0.3], [0, rc * 0.74, -L * 0.34], 0.024, ember));
  q.add('chest', studs(3, [rc * 0.5, rc * 0.62, 0.02], [rc * 0.72, rc * 0.1, 0.06], 0.02, ember)); q.add('chest', studs(3, [-rc * 0.5, rc * 0.62, -0.02], [-rc * 0.74, rc * 0.05, 0.04], 0.02, ember));
  q.add('hips', studs(3, [0, D.rh * 0.98, 0.05], [0, D.rh * 0.8, -D.rh * 0.8], 0.02, ember));
  // spiked collar in the team colour, a link of broken chain still on it
  const cy = D.neck * 0.3, cz = D.neck * 0.38, cr = rc * 0.56;
  q.add('neck', strap(cr, 0.07, MAT.cloth(ctx.team), { thick: 0.02, seg: 10 }), 0, cy, cz, 0.9);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.5; q.rig.j.neck.add(aim(spike(0.02, 0.08, MAT.steel, 4), Math.sin(a) * cr, cy - Math.cos(a) * cr * 0.78, cz + Math.cos(a) * cr * 0.62, Math.sin(a), -Math.cos(a) * 0.78, Math.cos(a) * 0.62)); }
  q.add('neck', chain(0.16, 0.022, MAT.iron), 0, cy - cr * 0.8, cz + cr * 0.62);
  // fire: a mane, two crests on the back, the rump and the tail tip. Each is one joint so it can flicker.
  const tuft = (name, joint, x, y, z, list) => { const j = q.rig.joint(name, joint, x, y, z); for (const f of list) j.add(at(flame(f[0], f[1]), f[2], 0, f[3], f[4] ?? 0, 0, f[5] ?? 0)); };
  tuft('fl0', 'neck', 0, D.neck * 0.62, D.neck * 0.3, [[0.34, 0.07, 0, 0.03, -0.25], [0.26, 0.055, 0.05, -0.05, -0.5, -0.35], [0.26, 0.055, -0.05, -0.05, -0.5, 0.35]]);
  tuft('fl1', 'trunk', 0, rc * 0.72, L * 0.2, [[0.3, 0.065, 0, 0, -0.2], [0.2, 0.05, 0.04, -0.09, -0.45, -0.3], [0.2, 0.05, -0.04, -0.09, -0.45, 0.3]]);
  tuft('fl2', 'trunk', 0, rc * 0.7, -L * 0.14, [[0.26, 0.06, 0, 0, -0.25], [0.18, 0.045, -0.03, -0.09, -0.5, 0.25]]);
  tuft('fl3', 'hips', 0, D.rh * 0.9, -D.rh * 0.2, [[0.22, 0.055, 0, 0, -0.35], [0.15, 0.04, 0.03, -0.08, -0.6, -0.3]]);
  tuft('fl4', q.tailNames[q.tailNames.length - 1], 0, 0, -D.tail / D.tailN, [[0.2, 0.05, 0, 0, -1.1], [0.13, 0.035, 0.02, 0.02, -1.5, -0.4]]);
  return q.finish();
}
function setupHound(a) {
  a.x = { lunge: 0, heat: 1 };
  a.onPose = houndPose; a.onUpdate = houndFire;
  onDeath(a, null, (a, t) => { const k = 1 - smooth(t / 0.9); for (let i = 0; i < FLAMES.length; i++) { const f = a.j[FLAMES[i]]; f.scale.set(k, k * (0.8 + 0.2 * Math.sin(t * 30 + i)), k); f.visible = k > 0.02; } });
}
function houndPose(P, st, a) {
  const u = st.u || NOU, x = a.x, h = a.D.h, dt = st.dt || 0;
  const on = u.kt > 0 && u.a && (u.kx * u.fx + u.ky * u.fy) > 0 ? 1 : 0;
  x.lunge += (on - x.lunge) * sat(dt * (on ? 30 : 7));
  const w = x.lunge; if (w < 0.004) return;
  // stretched flat in the air: forelegs reaching, hind legs trailing, jaws wide
  P.by = lerp(P.by, 0.1 * h, w); P.pitch = lerp(P.pitch, -0.14, w); P.cPitch = lerp(P.cPitch, -0.12, w); P.hPitch = lerp(P.hPitch, 0.2, w);
  P.fzFL = lerp(P.fzFL, 0.62 * h, w); P.fzFR = lerp(P.fzFR, 0.5 * h, w); P.fyFL = lerp(P.fyFL, 0.5 * h, w); P.fyFR = lerp(P.fyFR, 0.42 * h, w);
  P.fzBL = lerp(P.fzBL, -0.62 * h, w); P.fzBR = lerp(P.fzBR, -0.5 * h, w); P.fyBL = lerp(P.fyBL, 0.4 * h, w); P.fyBR = lerp(P.fyBR, 0.3 * h, w);
  P.nPitch = lerp(P.nPitch, 0.5, w); P.hdPitch = lerp(P.hdPitch, -0.1, w); P.nYaw *= 1 - w; P.hdYaw *= 1 - w; P.jaw = Math.max(P.jaw, w); P.tailUp = lerp(P.tailUp, 0.9, w); P.brow = -w;
}
function houndFire(st, a) {
  const u = st.u || NOU, x = a.x, t = st.t, v = st.speed || 0;
  // hottest before the lunge is spent, roaring during it, out when frozen
  const want = st.frozen ? 0 : (x.lunge > 0.3 ? 1.9 : u.a ? 0.85 : 1.2) * sat((st.spawn ?? 1) * 1.6 - 0.3) * (st.raging ? 1.25 : 1) * (st.attack >= 0 ? 1.15 : 1);
  x.heat += (want - x.heat) * sat((st.dt || 0) * 8);
  const lean = -Math.min(0.9, v * 0.3) - x.lunge * 0.7;
  for (let i = 0; i < FLAMES.length; i++) {
    const f = a.j[FLAMES[i]], n = 0.78 + 0.22 * Math.sin(t * 17 + i * 2.1) + 0.16 * Math.sin(t * 31 + i * 4.3), w = 0.92 + 0.12 * Math.sin(t * 23 + i * 1.3);
    f.visible = x.heat > 0.03; f.scale.set(w * Math.min(1.2, x.heat + 0.2), n * x.heat, w);
    f.rotation.x = lean * (i === 4 ? 0.3 : 1) + 0.1 * Math.sin(t * 13 + i * 3); f.rotation.z = 0.14 * Math.sin(t * 9 + i * 1.7);
  }
}

// =====================================================================================================================
// Corpselight: a gaunt lamplighter with something screaming in his lantern. The lantern always hangs true and swings.
// =====================================================================================================================
const WISP = 0x74e03c;
function buildCorpselight(ctx) {
  const robe = MAT.rag(0x2b2a2c), robe2 = MAT.rag(0x232225);
  const h = makeHumanoid({ ...ctx, seed: 31, height: 1.8, heads: 5.5, bulk: 0.74, hunch: 0.42, arms: 1.14, shoulders: 0.92, hands: 1.4, radius: 0.4, skin: 'corpse',
    gait: { stride: 0.85, bob: 0.9, sway: 1.7, hip: 0.8, arm: 0.5, lean: 0.2, crouch: 0.06, stance: 1.0, kneeOut: 0.2, lift: 0.8, toeOut: 0.15, stagger: 0.12, idleSway: 1.6, twitch: 0.7, run: 0.8 },
    hold: { R: 'staff', L: 'claw' }, attack: 'cast', deaths: ['collapse', 'knockback'], fingers: 'claw',
    look: { torso: robe, arms: robe, shoulders: robe, forearms: MAT.skin('corpse'), legs: robe2, pelvis: robe, feet: MAT.hide },
    face: { mad: 1, eye: 1.35, iris: 0x8fae5a, teeth: 9, bad: 0.85, jaw: 0.86, chin: 0.9, brow: 0.8, nose: 1.45, ears: 0.8, hair: 'bald', grin: 1, tongue: true } });
  const D = h.D;
  h.helm('hood').belt({ mat: MAT.rope, buckle: false });
  h.tabard({ w: D.hip * 3.0, len: D.thigh * 1.65, mat: robe, segs: 3, ragged: 0.9, taper: 1.05 });
  h.cloth('belt', { w: D.hip * 0.9, len: D.thigh * 1.1, z: D.depth * 1.06, segs: 2, ragged: 0.8, taper: 0.7 });            // team sash
  h.cloth('chest', { w: D.sh * 1.5, len: D.T * 0.9, mat: MAT.cloth(ctx.team, 0.7), segs: 2, y: D.T * 0.5, z: -D.depth * 1.45, ry: PI, ragged: 0.9, taper: 0.8, rest: 0.16 });   // the hood's ragged tail
  // spare candles and a tinderbox: the screaming does not light itself
  for (let i = 0; i < 3; i++) h.add('belt', cyl(0.014, 0.016, 0.13 - i * 0.02, MAT.of(0xc9bf9d, 0.5), 6), -D.hip * 1.5 + i * 0.035, -0.07, D.depth * 0.75, 0, 0, 0.12 * (i - 1));
  // the pole: a long hooked staff, the lantern on a ring at its tip
  const L = 1.8, y0 = -L * 0.4, pole = new THREE.Group();
  pole.add(at(taper(L, 0.022, 0.017, MAT.darkwood, { seg: 6 }), 0, y0 + L, 0));
  pole.add(rope([[0, y0 + L - 0.1, 0], [0, y0 + L + 0.08, 0.02], [0, y0 + L + 0.15, 0.14], [0, y0 + L + 0.1, 0.27], [0, y0 + L + 0.06, 0.29]], 0.014, MAT.blackiron, 5));
  pole.add(at(strap(0.026, 0.1, MAT.leather, { seg: 6 }), 0, 0, 0)); pole.add(at(strap(0.024, 0.04, MAT.blackiron, { seg: 6 }), 0, y0 + L - 0.1, 0));
  pole.add(at(spike(0.02, 0.1, MAT.blackiron, 5), 0, y0, 0, PI));
  h.hold('R', pole);
  const tip = h.rig.joint('lampTip', 'weaponR', 0, y0 + L + 0.06, 0.29), lamp = h.rig.joint('lamp', tip), r = 0.105, ir = MAT.blackiron;
  lamp.add(at(strap(0.028, 0.012, ir, { seg: 6, thick: 0.008 }), 0, -0.03, 0, 0, 0, PI / 2));
  lamp.add(lathe([[0.014, -0.055], [r * 0.45, -0.075], [r * 1.15, -0.13], [r * 1.15, -0.146], [0.001, -0.146]], ir, 8));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.26; lamp.add(at(cyl(0.008, 0.008, 0.23, ir, 4), Math.sin(a) * r, -0.26, Math.cos(a) * r)); }
  lamp.add(at(strap(r, 0.016, ir, { seg: 8, thick: 0.008 }), 0, -0.26, 0)); lamp.add(at(cyl(r * 1.12, r * 0.85, 0.034, MAT.of(0x19191b, 0.9), 8), 0, -0.39, 0)); lamp.add(at(spike(0.02, 0.06, ir, 4), 0, -0.4, 0, PI));
  // what is inside: a small furious skull of cold light
  const wisp = h.rig.joint('wisp', lamp, 0, -0.27, 0), gm = MAT.glow(WISP, 0.5);
  wisp.add(blob(0.062, 0.07, 0.066, gm, { detail: 1, deform(p, u) { if (u.y < -0.3) p.x *= 0.72; } }));
  for (const k of [1, -1]) wisp.add(at(blob(0.02, 0.024, 0.014, MAT.dark, { detail: 1 }), k * 0.026, 0.012, 0.056, 0, 0, k * 0.4));
  wisp.add(at(blob(0.024, 0.034, 0.016, MAT.dark, { detail: 1 }), 0, -0.042, 0.052));
  return h.finish();
}
function setupCorpselight(a, ctx) {
  a.x = { sp: springs(), lamp: null, wisp: null, wy: 0 };
  a.onUpdate = (st, a) => {
    const t = st.t, w = a.j.wisp, hot = st.attack >= 0 ? 1.3 : 1;
    if (!st.frozen) hang(a.j.lamp, a.x.sp, st.dt || 0.016);
    w.rotation.set(0.2 * Math.sin(t * 19), 0.5 * Math.sin(t * 2.3) + 0.2 * Math.sin(t * 27), 0.3 * Math.sin(t * 23));
    w.position.set(0.012 * Math.sin(t * 31), -0.27 + 0.014 * Math.sin(t * 17), 0.012 * Math.sin(t * 29 + 1));
    w.scale.setScalar(hot * (0.94 + 0.08 * Math.sin(t * 13)) * (st.frozen ? 0.6 : 1));
  };
  // the lantern drops and rolls; the thing inside gets out
  onDeath(a, (a, st) => {
    const x = a.x, r = rng(7 + (st.u ? st.u.id || 0 : 0));
    a.root.updateWorldMatrix(true, true); a.root.attach(a.j.wisp); x.wisp = a.j.wisp; x.wy = x.wisp.position.y; x.wx = x.wisp.position.x; x.wz = x.wisp.position.z;
    x.lamp = flingPart(a.root, a.j.lamp, r.range(-0.5, 0.5), 1.6, r.range(0.5, 1.1), 5, 0.11, r);
  }, (a, t, k) => {
    const x = a.x, e = EASE.io(sat((t - 0.15) / 1.3)), s = Math.max(0.001, (1 + 0.5 * sat(t * 6)) * (1 - smooth(remap(t, 0.5, 1.45))));
    flightPart(x.lamp, t, sinkOf(a, k));
    x.wisp.position.set(x.wx + 0.12 * Math.sin(t * 9) * e, x.wy + 1.5 * e, x.wz + 0.08 * Math.cos(t * 7) * e); x.wisp.scale.setScalar(s); x.wisp.rotation.z = Math.sin(t * 25) * 0.4; x.wisp.visible = s > 0.01;
  });
}

// =====================================================================================================================
// Coffinguard: an undertaker's bruiser behind his own coffin lid. The lid loses a plank for each of the 4 hits it eats
// (sim: u.a 4 -> 0). When he dies he finally gets some use out of it.
// =====================================================================================================================
const LID = { H: 1.3, t: 0.046, wc: 0.168, ws: 0.335, ys: 0.3 }, LOSE = ['plank3', 'plank0', 'plank2', 'plank1'];
function buildCoffin(ctx) {
  const coat = MAT.rag(0x1f1d1e), black = MAT.of(0x141315, 0.62);
  const h = makeHumanoid({ ...ctx, seed: 41, height: 1.84, heads: 5.3, bulk: 1.3, belly: 0.2, shoulders: 1.12, hands: 1.4, radius: 0.5, skin: 'pale',
    gait: { ...{ stride: 0.95, bob: 1.2, sway: 1.5, hip: 1.1, arm: 0.7, lean: 0.07, crouch: 0.04, stance: 1.35, kneeOut: 0.25, lift: 0.9, toeOut: 0.3, stagger: 0.14, idleSway: 1.1, twitch: 0, run: 1 } },
    hold: { R: 'shoulder', L: 'shield' }, attack: ['chop', 'bash'], deaths: ['knockback'],
    look: { torso: coat, arms: coat, shoulders: coat, forearms: coat, legs: MAT.rag(0x19181a), pelvis: coat, feet: MAT.blackiron },
    face: { mad: 0.25, eye: 0.95, teeth: 8, bad: 0.35, jaw: 1.25, chin: 0.85, brow: 1.6, nose: 1.2, beard: 'chops', hair: 'crop', hairHex: 0x2a2624, grin: 0.15, scar: true } });
  const D = h.D, R = D.R;
  // a mourner's tall hat, dented, with the team's band round it
  const hat = new THREE.Group();
  hat.add(at(lathe([[R * 0.86, 0], [R * 1.42, -R * 0.06], [R * 1.44, -R * 0.02], [R * 0.86, R * 0.06]], black, 14, { flat: 1.08 }), 0, 0, 0));
  hat.add(at(lathe([[R * 0.8, 0], [R * 0.76, R * 0.7], [R * 0.9, R * 1.5], [R * 0.84, R * 1.56], [0.001, R * 1.5]], black, 12), 0, 0.02, 0));
  hat.add(at(strap(R * 0.82, R * 0.26, MAT.cloth(ctx.team), { seg: 12, thick: 0.012 }), 0, R * 0.22, 0));
  h.add('helm', hat, 0, R * 0.62, -R * 0.06, -0.14, 0, 0.1);
  h.pauldron('R', { size: 1.15, mat: MAT.blackiron }).belt({ w: D.H * 0.04 }).bracers({ mat: MAT.hide });
  h.tabard({ w: D.hip * 2.0, len: D.thigh * 1.0, backLen: 1.25 });
  for (const k of [1, -1]) h.cloth('belt', { w: D.hip * 1.5, len: D.thigh * 1.3, mat: coat, segs: 2, x: k * D.hip * 1.55, z: -D.depth * 0.85, ry: PI, ragged: 0.3, taper: 1.1 });   // coat tails
  h.add('chest', studs(4, [0.02, D.T * 0.36, D.depth * 1.12], [0.02, -D.T * 0.02, D.depth * 1.06], 0.016, MAT.brass));
  h.add('neck', strap(D.rNeck * 1.25, D.R * 0.4, MAT.of(0x8f887c, 0.8), { seg: 10 }), 0, D.neckLen * 0.4, 0);                     // high collar
  h.hold('R', GEAR.maul({ len: 0.6, head: 0.26, grip2: 0.3 }));
  h.dangle('belt', grp(at(strap(0.035, 0.008, MAT.iron, { seg: 8, thick: 0.006 }), 0, -0.04, 0, PI / 2), ...[0, 1, 2, 3].map(i => at(spike(0.012, 0.15, MAT.iron, 4), (i - 1.5) * 0.02, -0.07, 0, PI, 0, (i - 1.5) * 0.18))), { x: -D.hip * 1.5, z: D.depth * 0.7 });   // coffin nails
  // the lid: a tapered six-sided coffin lid on an iron-bound frame. Four planks, each on its own joint.
  const { H, t, wc, ws, ys } = LID, lid = h.rig.joint('lid', 'shieldL', 0, 0, 0), iron = MAT.blackiron;
  lid.rotation.z = -PI / 2; lid.position.set(-0.14, 0.02, 0.03);
  const half = y => (y > ys ? lerp(ws, wc, (y - ys) / (H / 2 - ys)) : lerp(wc, ws, (y + H / 2) / (ys + H / 2)));
  lid.add(at(box(0.075, H * 0.9, 0.028, MAT.darkwood, 0.006), 0, -0.02, -t / 2 - 0.012));
  for (const y of [ys - 0.04, -H * 0.24]) { lid.add(at(box(half(y) * 1.9, 0.07, 0.026, MAT.darkwood, 0.006), 0, y, -t / 2 - 0.012)); lid.add(at(box(half(y) * 2.02, 0.055, 0.014, iron, 0.004), 0, y, t / 2 + 0.006)); lid.add(at(studs(5, [-half(y) * 0.9, y, t / 2 + 0.016], [half(y) * 0.9, y, t / 2 + 0.016], 0.013, MAT.iron))); }
  const g = 0.007, shapes = [[[-ws, ys], [-wc - g, -H / 2], [-wc - g, H / 2]], [[-wc + g, -H / 2], [-g, -H / 2], [-g, H / 2], [-wc + g, H / 2]], [[g, -H / 2], [wc - g, -H / 2], [wc - g, H / 2], [g, H / 2]], [[ws, ys], [wc + g, H / 2], [wc + g, -H / 2]]];
  shapes.forEach((s, i) => {
    const j = h.rig.joint('plank' + i, lid, 0, 0, 0), m = i % 2 ? MAT.wood : MAT.of(0x5c4231, 0.85);
    j.add(loft([s.map(p => [p[0], p[1], -t / 2]), s.map(p => [p[0], p[1], t / 2])], m, { flat: true }));
    if (i === 1 || i === 2) { const k = i === 1 ? -1 : 1; j.add(at(box(wc * 0.62, 0.36, 0.008, MAT.paint(ctx.team, 0.85), 0), k * (wc * 0.31 + g), 0.02, t / 2 + 0.002)); j.add(at(box(wc * 0.3, 0.13, 0.008, MAT.paint(ctx.team, 0.85), 0), k * (wc * 0.15 + g), 0.265, t / 2 + 0.002)); }
  });
  return h.finish();
}
function setupCoffin(a) {
  a.x = { left: -1, parts: [null, null, null, null], age: [9, 9, 9, 9], r: rng(13), lid: null };
  a.onUpdate = (st, a) => {
    const x = a.x, u = st.u || NOU, left = typeof u.a === 'number' ? Math.max(0, Math.min(4, u.a | 0)) : 4, dt = st.dt || 0;
    if (x.left < 0) { x.left = left; for (let i = 0; i < 4; i++) a.j[LOSE[i]].visible = i >= 4 - left; }        // however many he arrived with
    while (x.left > left) {                                             // a hit was eaten: that plank bursts off the frame
      const i = 4 - x.left, r = x.r; x.left--;
      x.parts[i] = flingPart(a.root, a.j[LOSE[i]], r.range(-1.6, 1.6), r.range(2.2, 3.4), r.range(0.8, 2.2), r.range(6, 11), 0.05, r); x.age[i] = 0;
    }
    for (let i = 0; i < 4; i++) if (x.parts[i]) { x.age[i] += dt; if (x.age[i] > 1.6) { x.parts[i].o.visible = false; x.parts[i] = null; } else { flightPart(x.parts[i], x.age[i], smooth(remap(x.age[i], 1.1, 1.6)) * 0.12); } }
  };
  onDeath(a, a => { const x = a.x; x.lid = loose(a, a.j.lid); x.lid.to.setFromEuler(new THREE.Euler(-PI / 2 + 0.06, 0.12, 0)); for (let i = 0; i < 4; i++) if (x.parts[i]) { x.parts[i].o.visible = false; x.parts[i] = null; } },
    (a, t, k) => {
      const L = a.x.lid, sc = a.D.H / 1.6, e = EASE.io(sat(t / 1.12)), drop = t < 1.12 ? Math.sin(sat(t / 1.12) * PI) * 0.75 : Math.sin(sat((t - 1.12) / 0.22) * PI) * 0.05;
      L.o.position.set(lerp(L.p.x, 0, e), lerp(L.p.y, a.D.depth * 2.1 + 0.05, EASE.in(sat(t / 1.12))) + drop - sinkOf(a, k), lerp(L.p.z, -1.1 * sc - a.D.H * 0.5, e));
      L.o.quaternion.copy(L.q).slerp(L.to, EASE.io(sat(t / 0.95)));
    });
}

// =====================================================================================================================
// Splinterbow: shoots sharpened ribs off a bow made of them, and wears the rest of the donor.
// =====================================================================================================================
function ribShaft(len, team) {                                         // a sharpened rib, flying +Z from the nock at the origin
  const g = grp(rope([[0, 0, 0], [0, 0.035, len * 0.45], [0, 0, len]], 0.02, MAT.bone, 5), at(spike(0.03, 0.14, MAT.bone, 5), 0, 0, len - 0.01, PI / 2));
  if (team) g.add(at(strip(0.05, 0.1, MAT.cloth(team), { ragged: 0.6, taper: 0.5, segs: 1 }), 0, 0.01, 0.03, -PI / 2 + 0.3));
  return g;
}
function buildSplinter(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 51, height: 1.74, heads: 5.4, bulk: 0.86, hunch: 0.16, arms: 1.1, hands: 1.35, radius: 0.4, skin: 'tan',
    gait: 'sneak', hold: { L: 'bow', R: 'side' }, attack: 'bow', deaths: ['knockback', 'decap', 'collapse'],
    look: { torso: MAT.rag(0x3b3329), legs: MAT.rag(0x2b2825), feet: MAT.hide, forearms: MAT.leather },
    face: { patch: 'L', mad: 0.8, eye: 1.15, teeth: 8, bad: 0.7, jaw: 0.95, chin: 0.7, nose: 1.3, beard: 'stubble', hair: 'bald', scar: true, grin: 0.9 } });
  const D = h.D, R = D.R, bone = MAT.bone;
  // somebody's skull for a cap
  const cap = new THREE.Group();
  cap.add(blob(R * 0.9, R * 0.98, R * 1.04, bone, { detail: 2, keep: (p, u) => u.y > -0.05, paint(c, p, u) { c.multiplyScalar(0.82 + 0.18 * sat(u.y + 0.3)); } }));
  for (const k of [1, -1]) cap.add(at(blob(R * 0.2, R * 0.17, R * 0.08, MAT.dark, { detail: 1 }), k * R * 0.3, R * 0.26, R * 0.93, -0.25, k * 0.3, 0));
  cap.add(at(blob(R * 0.07, R * 0.12, R * 0.06, MAT.dark, { detail: 1 }), 0, R * 0.04, R * 1.0));
  for (let i = -3; i <= 3; i++) cap.add(at(box(R * 0.085, R * 0.15, R * 0.05, MAT.tooth, 0), Math.sin(i * 0.2) * R * 0.86, -R * 0.1, Math.cos(i * 0.2) * R * 0.98 - R * 0.02, 0, i * 0.2, 0));
  h.add('helm', cap, 0, R * 0.74, -R * 0.1, -0.22, 0, 0, 0.9);
  // his ribs over a leather jerkin, breastbone and all
  for (let i = 0; i < 4; i++) h.add('chest', plate(D.sh * (0.96 - i * 0.07), 0.034, 2.7, bone, { thick: 0.016, bulge: 0, seg: 9, flat: (D.depth * 1.22) / (D.sh * 0.92) }), 0, D.T * (0.38 - i * 0.115), 0.012 * D.H, 0.12);
  h.add('chest', box(0.045, D.T * 0.42, 0.02, MAT.oldbone, 0.006), 0, D.T * 0.21, D.depth * 1.2);
  h.belt({ buckle: MAT.bone }).wraps('knee', { mat: MAT.leather });
  h.tabard({ w: D.hip * 1.7, len: D.thigh * 0.8, back: false });
  h.cloth('chest', { w: D.sh * 0.9, len: D.T * 1.0, segs: 2, x: -D.sh * 0.45, y: D.T * 0.44, z: -D.depth * 0.9, ry: PI, ragged: 0.9, taper: 0.6, rest: 0.1 });   // half cape
  // quiver of ribs on his back
  const qv = new THREE.Group(); qv.add(cyl(0.065, 0.05, 0.44, MAT.leather, 7)); qv.add(at(strap(0.066, 0.03, MAT.hide, { seg: 7 }), 0, 0.2, 0));
  for (let i = 0; i < 5; i++) qv.add(at(rope([[0, 0, 0], [0.03, 0.16, 0], [0.01, 0.32, 0]], 0.012, i % 2 ? bone : MAT.oldbone, 4), (i - 2) * 0.022, 0.2, (i % 2) * 0.03 - 0.015, 0, i * 1.3, (i - 2) * 0.09));
  h.add('back', qv, D.sh * 0.3, 0.02, -0.03, 0.1, 0, -0.42);
  const bow = GEAR.bow({ h: 1.3, mat: bone, pull: 0.5 });
  for (const y of [-0.36, -0.2, 0.2, 0.36]) bow.add(at(ball(0.026, MAT.oldbone, 1), 0, y, 0.035 - Math.abs(y) * 0.05));   // knuckled like a spine
  h.hold('L', bow);
  h.rig.joint('arrow', 'weaponL', 0, 0.03, -0.14).add(ribShaft(0.66, ctx.team));
  return h.finish();
}
function setupSplinter(a) {
  a.x = { draw: 0 };
  a.onPose = (P, st, a) => { a.x.draw = P.draw; };
  a.onUpdate = (st, a) => {
    const j = a.j.arrow, hit = st.attackHit ?? Math.min(0.4, ((st.u && st.u.int) || st.attackDur || 1) * 0.35);
    j.visible = st.attack >= 0 && st.attack < hit + 0.01 && a.x.draw > 0.02 && !st.stunned;
    j.position.z = -0.143 - a.x.draw * 0.5;
  };
}

// =====================================================================================================================
// Carrion Crows: ragged, half-eaten, and only ever going one way. They dive once and burst.
// =====================================================================================================================
const FEATHERS = ['fth0', 'fth1', 'fth2', 'fth3', 'gutb'];
function buildCrow(ctx) {
  const black = MAT.of(0x18171c, 0.55), wing = MAT.of(0x111015, 0.42);
  const f = makeFlyer({ ...ctx, seed: 2, span: 1.08, length: 0.44, bulk: 1.1, head: 1.15, beak: 0.62, tail: 0.55, hide: black, wingMat: wing, radius: 0.28, attack: 'dive', deaths: ['burst'] });
  const D = f.D;
  // picked half clean already: ribs and a trailing gut
  for (let i = 0; i < 3; i++) f.add('torso', strap(D.rb * (0.86 - i * 0.07), 0.016, MAT.bone, { seg: 8, thick: 0.008, flat: 1.1 }), 0, -D.rb * 0.04, D.len * (0.08 - i * 0.1), PI / 2);
  f.add('torso', blob(D.rb * 0.5, D.rb * 0.34, D.len * 0.3, MAT.flesh, { detail: 1 }), 0, -D.rb * 0.62, -D.len * 0.02);
  f.add('torso', rope([[0, -D.rb * 0.8, -D.len * 0.1], [0.02, -D.rb * 1.25, -D.len * 0.22], [-0.01, -D.rb * 1.5, -D.len * 0.42]], 0.014, MAT.gut, 4));
  for (const k of [1, -1]) f.add('head', ball(D.hr * 0.24, MAT.of(0xc22a1c, 0.2), 1), k * D.hr * 0.64, D.hr * 0.33, D.hr * 0.97);
  f.add('head', blob(D.hr * 0.5, D.hr * 0.3, D.hr * 0.6, MAT.of(0x7a2a25, 0.5), { detail: 1 }), 0, D.hr * 0.72, D.hr * 0.4);          // bald raw crown
  f.add('legR', strip(0.05, 0.26, MAT.cloth(ctx.team), { ragged: 0.8, taper: 0.5, segs: 2 }), 0, -D.rb * 0.5, -0.01, 0.9);       // somebody tagged them
  f.add('tail', strip(0.07, 0.2, MAT.cloth(ctx.team), { ragged: 0.8, taper: 0.6, segs: 2 }), 0, 0.012, -D.tail * 0.2, PI / 2 - 0.1);
  // what comes off when one bursts (hidden until then)
  for (let i = 0; i < 4; i++) f.rig.joint('fth' + i, 'torso', (i - 1.5) * 0.05, 0, -0.03).add(at(blade(0.2 + (i % 2) * 0.06, 0.05, 0.006, i % 2 ? wing : black, { tip: 0.4 }), 0, 0, 0, PI / 2));
  const gb = f.rig.joint('gutb', 'torso', 0, -0.02, 0); gb.add(blob(0.06, 0.045, 0.07, MAT.gut, { detail: 1 })); gb.add(at(blob(0.04, 0.035, 0.05, MAT.flesh, { detail: 1 }), 0.04, 0.01, -0.04));
  return f.finish();
}
function setupCrow(a, ctx) {
  for (const n of FEATHERS) a.j[n].visible = false;
  a.x = { parts: null };
  onDeath(a, (a, st) => {
    if (a.deathKind !== 'burst') return;
    const r = rng(3 + (st.u ? st.u.id || 0 : 0)), floor = 0.03 - a.root.position.y / (a.root.scale.x || 1); a.x.parts = [];
    for (const n of FEATHERS) { a.j[n].visible = true; a.x.parts.push(flingPart(a.root, a.j[n], r.range(-1.6, 1.6), r.range(0.6, 2.6), r.range(-1.4, 1.4), r.range(5, 12), floor, r)); }
  }, (a, t, k) => {
    const P = a.x.parts; if (!P) return;
    for (let i = 0; i < P.length; i++) { flightPart(P[i], i < 4 ? t * 0.62 : t, 0); if (i < 4) P[i].o.position.x += 0.1 * Math.sin(t * 5 + i * 2); }   // feathers fall slowly, rocking
  });
}

// =====================================================================================================================
// Fleshthief: wears somebody else's face, badly stitched on, and is shopping for the next one.
// =====================================================================================================================
function buildThief(ctx) {
  const own = MAT.skin('grey');
  const h = makeHumanoid({ ...ctx, seed: 61, height: 1.76, heads: 5.2, bulk: 0.84, hunch: 0.34, arms: 1.16, hands: 1.5, shoulders: 0.98, fingers: 'claw', radius: 0.42, skin: 'grey',
    gait: 'sneak', hold: { R: 'ready', L: 'claw' }, attack: ['slash', 'thrust'], deaths: ['decap', 'split', 'collapse'],
    look: { legs: MAT.rag(0x2a2523), feet: MAT.hide, pelvis: MAT.hide },
    face: { skin: 'tan', mad: 1, eye: 1.3, iris: 0x9a2a1a, teeth: 10, bad: 0.5, jaw: 1.05, chin: 0.6, brow: 0.7, nose: 1.1, hair: 'bald', grin: 0.25, lips: true } });
  const D = h.D, R = D.R;
  // his own grey scalp behind the stolen face, the seam stitched all the way round, loose skin under the jaw
  h.add('helm', blob(R * 0.86, R * 1.05, R * 1.0, own, { detail: 2, keep: (p, u) => u.z < 0.2, paint(c, p, u) { c.multiplyScalar(0.85 + 0.15 * sat(u.y + 0.5)); } }), 0, 0, -R * 0.03);
  for (let i = 0; i < 15; i++) { const a = (i / 15) * TAU, x = Math.sin(a) * R * 0.85, y = Math.cos(a) * R * 1.06; if (y < -R * 0.86) continue; h.add('helm', stitch(R * 0.2), x, y, R * 0.16 - Math.abs(Math.sin(a)) * R * 0.04, 0, 0, -a + PI / 2 + 0.25 * (i % 2 ? 1 : -1)); }
  for (const k of [1, -1]) h.add('head', strip(R * 0.3, R * 0.5, MAT.skin('tan'), { ragged: 0.9, taper: 0.5, segs: 1, thick: 0.01 }), k * R * 0.62, R * 0.25, R * 0.3, 0.15, k * 0.9, k * 0.12);
  h.add('neck', strap(D.rNeck * 1.2, 0.03, MAT.of(0x17100d, 0.8), { seg: 8 }), 0, D.neckLen * 0.5, 0, 0.15);
  // a cloak of other people, one patch in the team colour so his own side know him
  const id = h.dyn.length, cw = D.sh * 1.75, cl = D.T * 1.25, sl = cl / 2;
  h.cloth('chest', { w: cw, len: cl, mat: MAT.skin('tan'), segs: 2, y: D.T * 0.5, z: -D.depth * 1.5, ry: PI, taper: 1.05, ragged: 0.9, rest: 0.22, stiff: 0.8 });
  for (let i = 0; i < 2; i++) {
    const j = 'dyn' + id + '_' + i;
    h.add(j, box(cw * 0.46, sl * 0.86, 0.01, i ? MAT.cloth(ctx.team) : MAT.skin('pale'), 0), (i ? 0.24 : -0.25) * cw, -sl * 0.5, 0.008, 0, 0, i ? 0.06 : -0.05);
    h.add(j, box(cw * 0.4, sl * 0.8, 0.01, MAT.skin(i ? 'pale' : 'ruddy'), 0), (i ? -0.26 : 0.25) * cw, -sl * 0.52, 0.008, 0, 0, 0.04);
    for (let n = 0; n < 4; n++) h.add(j, stitch(0.07), 0, -sl * (0.14 + n * 0.24), 0.016, 0, 0, PI / 2 + (n % 2 ? 0.4 : -0.4));
  }
  h.add('dyn' + id + '_1', flatFace('pale', 1.5), -0.26 * cw, -sl * 0.1, 0.012);     // one of them is still looking
  h.belt({ mat: MAT.hide, buckle: MAT.bone }).tabard({ w: D.hip * 1.5, len: D.thigh * 1.0, back: false, ragged: 0.8 }).wraps('elbow', { mat: MAT.leather, n: 3 });
  h.add('armR', strap(D.rArm * 1.12, 0.05, MAT.cloth(ctx.team), { seg: 8 }), 0, -D.upper * 0.5, 0);
  // the collection so far
  h.dangle('belt', flatFace('ruddy'), { x: D.hip * 1.45, y: -0.02, z: D.depth * 0.75, swing: 1.3 });
  h.dangle('belt', flatFace('dark', 0.92), { x: -D.hip * 1.5, y: -0.02, z: D.depth * 0.6, swing: 1.3 });
  // a hooked skinning knife, and a second for the fiddly bits
  const knife = grp(at(blade(0.44, 0.11, 0.016, MAT.steel, { single: true, tip: 0.55, curve: 0.3, belly: 0.25 }), 0, 0.07, 0.01), at(cyl(0.02, 0.018, 0.14, MAT.bone, 6), 0, 0.01, 0), at(strap(0.022, 0.02, MAT.iron, { seg: 6 }), 0, 0.075, 0));
  h.hold('R', knife);
  h.add('belt', grp(at(blade(0.2, 0.04, 0.01, MAT.steel, { tip: 0.5 }), 0, -0.24, 0, 0), at(cyl(0.015, 0.015, 0.09, MAT.bone, 5), 0, 0.0, 0)), 0.02, 0.02, D.depth * 1.08, PI, 0, 0.5);
  return h.finish();
}

// =====================================================================================================================
// Gravedigger: carries his own headstone to work. Digs under (sim: u.gone), erupts 8 paces on, and when he dies he goes
// down the hole himself and the stone marks the spot.
// =====================================================================================================================
function shovel() {
  const g = new THREE.Group(), L = 1.05, ir = MAT.of(0x4a4a4d, 0.6, 0.55);
  g.add(at(cyl(0.022, 0.026, L + 0.34, MAT.wood, 7), 0, (L - 0.34) / 2, 0));
  g.add(at(box(0.15, 0.035, 0.035, MAT.wood, 0.01), 0, -0.36, 0)); g.add(at(box(0.03, 0.1, 0.03, MAT.wood, 0.008), 0.06, -0.31, 0)); g.add(at(box(0.03, 0.1, 0.03, MAT.wood, 0.008), -0.06, -0.31, 0));
  const w = 0.17, b = (z, k) => [[-w * k, 0, z], [-w * k, 0.26, z + 0.012], [-w * 0.45 * k, 0.43, z + 0.03], [0, 0.48, z + 0.036], [w * 0.45 * k, 0.43, z + 0.03], [w * k, 0.26, z + 0.012], [w * k, 0, z]];
  g.add(at(loft([b(-0.012, 1), b(0.006, 0.97)], ir, { flat: true }), 0, L - 0.02, 0)); g.add(at(cyl(0.03, 0.034, 0.16, ir, 7), 0, L - 0.06, 0));
  g.add(at(box(w * 2.05, 0.03, 0.03, MAT.blackiron, 0.006), 0, L - 0.01, 0));
  g.add(at(blob(0.11, 0.07, 0.012, MAT.of(0x2a221b, 1), { detail: 1 }), 0.03, L + 0.36, 0.026));        // grave dirt
  const g2 = new THREE.Group(); g2.name = 'grip2'; g2.position.set(0, 0.5, 0); g2.userData.joint = true; g.add(g2);
  return g;
}
const STONE = { w: 0.5, h: 0.74, t: 0.1 };
function buildDigger(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 71, height: 1.64, heads: 4.9, bulk: 1.38, belly: 0.4, hunch: 0.3, shoulders: 1.16, arms: 1.06, legs: 0.42, hands: 1.5, radius: 0.46, skin: 'ruddy',
    gait: 'brute', hold: { R: 'port' }, attack: 'smash', deaths: ['collapse'],
    look: { torso: MAT.rag(0x767362), arms: MAT.rag(0x767362), shoulders: MAT.rag(0x767362), legs: MAT.rag(0x2c2823), feet: MAT.hide, forearms: MAT.of(0x6a4a3c, 0.75), hands: MAT.of(0x4d382c, 0.8) },
    face: { mad: 0.55, eye: 1.05, teeth: 7, bad: 0.8, jaw: 1.3, chin: 0.7, brow: 1.4, nose: 1.5, beard: 'full', hair: 'bald', hairHex: 0x4a4038, grin: 0.8 } });
  h.twoHand = true;
  const D = h.D, R = D.R;
  const hat = new THREE.Group(), felt = MAT.of(0x2a2420, 0.95);                 // a slouch hat, pushed back so he can see what he is burying
  hat.add(lathe([[R * 0.9, 0], [R * 0.96, R * 0.3], [R * 0.7, R * 0.72], [0.001, R * 0.8]], felt, 14, { flat: 1.1 }));
  hat.add(lathe([[R * 0.9, R * 0.03], [R * 1.62, -R * 0.1], [R * 1.66, -R * 0.06], [R * 0.9, R * 0.09]], felt, 14, { flat: 1.08 }));
  hat.add(at(strap(R * 0.95, R * 0.2, MAT.cloth(ctx.team), { seg: 14, flat: 1.1, thick: 0.012 }), 0, R * 0.16, 0));
  h.add('helm', hat, 0, R * 0.42, -R * 0.12, -0.3, 0, 0.06);
  h.belt({ w: D.H * 0.04 }).wraps('knee', { mat: MAT.rag(0x5a5040) }).bracers({ mat: MAT.hide });
  h.tabard({ w: D.hip * 2.5, len: D.thigh * 1.1, mat: MAT.hide, back: false, ragged: 0.15, taper: 0.95 });                  // apron
  h.cloth('belt', { w: D.hip * 1.1, len: D.thigh * 0.8, z: -D.depth * 1.0, ry: PI, segs: 2, ragged: 0.7, x: D.hip * 0.9 });
  // the stone, roped to his back. His name is not on it yet.
  const S = STONE, stone = h.rig.joint('stone', 'back', 0, 0.1, -S.t * 0.5 - 0.02), sm = MAT.of(0x66635e, 0.92), out = [];
  stone.rotation.set(0.1, 0, 0.05);
  for (let i = 0; i <= 8; i++) { const a = PI * (i / 8); out.push([Math.cos(a) * S.w / 2, S.h / 2 - S.w / 2 + Math.sin(a) * S.w / 2]); }
  out.push([-S.w / 2, -S.h / 2], [S.w / 2, -S.h / 2]);
  stone.add(loft([out.map(p => [p[0], p[1], -S.t / 2]), out.map(p => [p[0] * 0.96, p[1] * 0.98, 0]), out.map(p => [p[0], p[1], S.t / 2])].reverse(), sm));
  for (const z of [1, -1]) { stone.add(at(box(S.w * 0.62, 0.06, 0.012, MAT.paint(ctx.team, 0.85), 0), 0, S.h * 0.2, z * (S.t / 2 + 0.002))); for (let i = 0; i < 3; i++) stone.add(at(box(S.w * (0.5 - i * 0.08), 0.014, 0.01, MAT.of(0x34322f, 1), 0), 0, S.h * 0.02 - i * 0.06, z * (S.t / 2 + 0.001))); }
  stone.add(at(blob(S.w * 0.3, 0.03, S.t * 0.6, MAT.of(0x46553a, 1), { detail: 1 }), -S.w * 0.12, S.h / 2 - 0.02, 0));       // moss
  for (const k of [1, -1]) h.add('chest', strap(D.sh * 0.9, 0.035, MAT.rope, { seg: 12, flat: (D.depth * 1.16) / (D.sh * 0.9), thick: 0.014 }), 0, D.T * 0.2, 0.01, 0, 0, k * 0.55);
  h.hold('R', shovel());
  // the hole he comes and goes by
  const hole = new THREE.Mesh(HOLE_GEO, HOLE_MAT); hole.name = 'hole'; hole.userData.keep = true; hole.rotation.x = -PI / 2; hole.position.y = 0.014; hole.scale.setScalar(0.001); hole.visible = false; hole.receiveShadow = false;
  h.root.add(hole);
  return h.finish();
}
const HOLE_GEO = new THREE.CircleGeometry(1, 20), HOLE_MAT = new THREE.MeshBasicMaterial({ color: 0x070605 });
function setupDigger(a) {
  let hole = null; for (const c of a.root.children) if (c.name === 'hole') hole = c;
  a.x = { under: 0, was: false, seen: -1, up: 9, hole, stone: null };
  a.onPose = (P, st, a) => {
    const x = a.x, u = st.u || NOU, dt = st.dt || 0, H = a.D.H, gone = !!u.gone;
    // the stage hides him and stops calling update while he is under, so a gap in time is also a return to the surface
    if (!gone && (x.was || (x.seen >= 0 && st.t - x.seen > 0.5 && u.c === -1))) x.up = 0;
    x.was = gone; x.seen = st.t; x.up += dt; if (!gone && x.up === dt) x.under = 0;
    x.under += ((gone ? 1 : 0) - x.under) * sat(dt * (gone ? 7 : 14));
    const w = smooth(x.under);
    if (w > 0.003) {                                                    // going down: shovel overhead, straight into the dirt
      P.rootY -= H * 1.25 * w; P.aSwR = lerp(P.aSwR, 2.7, w); P.elR = lerp(P.elR, 0.5, w); P.cPitch += 0.3 * w; P.nPitch += 0.3 * w; P.by -= a.D.legLen * 0.2 * w;
    }
    if (x.up < 0.7) {                                                   // coming up: thrown clear of the ground, shovel first
      const k = x.up / 0.7, air = Math.sin(PI * Math.min(1, k * 1.15)), e = 1 - smooth(k);
      P.rootY += H * 0.42 * air; P.rootPitch -= 0.25 * e; P.aSwR = lerp(P.aSwR, 2.8, e); P.elR = lerp(P.elR, 0.7, e); P.cPitch -= 0.3 * e; P.jaw = Math.max(P.jaw, e);
      P.fyL += H * 0.12 * air; P.fyR += H * 0.2 * air; P.fzL += 0.1 * air; P.fzR -= 0.12 * air; P.kneeOut += 0.3 * air; P.brow = -e;
    }
    const hs = Math.max(w, x.up < 0.9 ? 1 - smooth(remap(x.up, 0.45, 0.9)) : 0);
    x.hole.visible = hs > 0.01; x.hole.scale.setScalar(Math.max(0.001, a.radius * 1.25 * hs));
  };
  onDeath(a, a => { const x = a.x; x.stone = loose(a, a.j.stone); x.stone.to.setFromEuler(new THREE.Euler(-0.07, 0, 0.05)); },
    (a, t, k) => {
      const x = a.x, H = a.D.H, b = a.j.body, down = EASE.in(remap(t, 0.3, 1.15)), S = x.stone, sink = sinkOf(a, k);
      // he does not fall over: the ground opens and he goes down it feet first, one hand still up
      b.rotation.set(0.12 * sat(t * 3) - 0.1 * down, 0, 0.1 * Math.sin(t * 6) * (1 - down)); b.position.set(0, -H * 1.3 * down, 0.05);
      const hs = smooth(remap(t, 0, 0.3)) * (1 - smooth(remap(t, 1.25, 1.7)));
      x.hole.visible = hs > 0.01; x.hole.scale.setScalar(Math.max(0.001, a.radius * 1.3 * hs));
      // the stone slides off his back and stands
      const e = EASE.io(remap(t, 0.25, 1.05)), thud = t > 1.05 ? Math.sin(sat((t - 1.05) / 0.2) * PI) * 0.03 : 0;
      S.o.position.set(lerp(S.p.x, 0, e), lerp(S.p.y, STONE.h * 0.5 - 0.07, EASE.in(remap(t, 0.25, 1.05))) + thud - sink * 1.5, lerp(S.p.z, -0.42, e));
      S.o.quaternion.copy(S.q).slerp(S.to, e);
    });
}

// =====================================================================================================================
// Chainwarden: a jailer who locked his own head in. Throws a barbed hook (the hand is empty while it is out).
// =====================================================================================================================
function buildChain(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 81, height: 1.8, heads: 5.2, bulk: 1.22, belly: 0.18, shoulders: 1.12, hands: 1.45, radius: 0.45, skin: 'dark',
    gait: { stride: 0.95, bob: 1.1, sway: 1.3, hip: 1, arm: 0.7, lean: 0.06, crouch: 0.03, stance: 1.3, kneeOut: 0.2, lift: 0.9, toeOut: 0.3, stagger: 0.1, idleSway: 1.1, twitch: 0.2, run: 1 },
    hold: { R: 'ready', L: 'low' }, attack: 'throw', deaths: ['decap', 'collapse', 'knockback'],
    look: { legs: MAT.rag(0x25221f), feet: MAT.blackiron, pelvis: MAT.hide },
    face: { mad: 0.9, eye: 1.2, teeth: 9, bad: 0.45, jaw: 1.2, chin: 0.6, brow: 1.2, nose: 1.15, hair: 'bald', beard: 'stubble', grin: 1, iris: 0x7a6a2a } });
  const D = h.D, R = D.R, ir = MAT.blackiron;
  // the head cage: cap, bars, a hoop under the jaw, and the padlock he has lost the key to
  h.helm('pot', { mat: MAT.iron, trim: ir, crest: true });
  const cage = new THREE.Group();
  for (let i = -3; i <= 3; i++) { if (i === 0) continue; const a = i * 0.36; cage.add(at(cyl(R * 0.045, R * 0.045, R * 1.5, ir, 5), Math.sin(a) * R * 0.98, -R * 0.62, Math.cos(a) * R * 1.08)); }
  for (const k of [1, -1]) cage.add(at(cyl(R * 0.045, R * 0.045, R * 1.5, ir, 5), k * R * 0.9, -R * 0.62, -R * 0.45));
  cage.add(at(strap(R * 0.98, R * 0.11, ir, { seg: 14, flat: 1.1, thick: R * 0.05 }), 0, -R * 1.36, 0)); cage.add(at(strap(R * 0.98, R * 0.07, ir, { seg: 14, flat: 1.1, thick: R * 0.04 }), 0, -R * 0.62, 0));
  cage.add(at(box(R * 0.36, R * 0.4, R * 0.16, MAT.brass, R * 0.04), 0, -R * 1.62, R * 1.1)); cage.add(at(strap(R * 0.12, R * 0.05, MAT.iron, { seg: 6, thick: R * 0.03 }), 0, -R * 1.4, R * 1.1, 0, 0, PI / 2));
  h.add('helm', cage, 0, 0, -R * 0.03);
  // chains wound across the chest, a team tabard, keys he no longer needs
  const loop = k => { const p = []; for (let i = 0; i <= 14; i++) { const a = (i / 14) * TAU; p.push([Math.sin(a) * D.sh * 0.98, D.T * 0.22 + k * Math.sin(a) * D.T * 0.26, Math.cos(a) * D.depth * 1.22 + 0.012 * D.H]); } return chain(p, 0.034, MAT.iron); };
  h.add('chest', loop(1)); h.add('chest', loop(-1));
  h.pauldron('L', { size: 1.1, mat: ir }).belt({ w: D.H * 0.042, buckle: MAT.iron }).tabard({ w: D.hip * 2.1, len: D.thigh * 1.15 }).bracers({ mat: ir, trim: MAT.iron }).greaves({ mat: ir });
  const keys = grp(at(strap(0.05, 0.01, MAT.brass, { seg: 8, thick: 0.008 }), 0, -0.05, 0, PI / 2));
  for (let i = 0; i < 4; i++) keys.add(at(grp(at(cyl(0.007, 0.007, 0.12, MAT.brass, 4), 0, -0.06, 0), at(box(0.03, 0.03, 0.008, MAT.brass, 0), 0.014, -0.11, 0)), (i - 1.5) * 0.014, -0.09, 0, 0, i * 0.8, (i - 1.5) * 0.22));
  h.dangle('belt', keys, { x: -D.hip * 1.5, z: D.depth * 0.6, swing: 1.4 });
  // the hook: barbed, on a length of chain; the rest of the chain is coiled in his off hand
  const hook = h.rig.joint('hook', 'weaponR', 0, 0, 0);
  hook.add(rope([[0, -0.04, 0], [0, 0.22, 0], [0, 0.36, 0.04], [0, 0.4, 0.15], [0, 0.31, 0.24], [0, 0.2, 0.22]], 0.024, MAT.iron, 6));
  hook.add(at(spike(0.026, 0.12, MAT.steel, 5), 0, 0.2, 0.22, PI + 0.5)); hook.add(at(spike(0.02, 0.09, MAT.steel, 4), 0, 0.3, 0.235, -2.2)); hook.add(at(spike(0.018, 0.08, MAT.steel, 4), 0, 0.37, 0.07, 0.9));
  hook.add(at(strap(0.03, 0.02, ir, { seg: 6, thick: 0.012 }), 0, -0.06, 0, PI / 2));
  h.rig.joint('hookTail', hook, 0, -0.08, 0).add(chain(0.34, 0.03, MAT.iron));
  const coil = h.rig.joint('coil', 'weaponL', 0, 0, 0);
  for (let i = 0; i < 4; i++) coil.add(at(chain(Array.from({ length: 11 }, (_, n) => { const a = (n / 10) * TAU; return [Math.sin(a) * (0.13 - i * 0.008), -0.16 + Math.cos(a) * 0.16, (i - 1.5) * 0.022]; }), 0.028, i % 2 ? MAT.iron : ir), 0, 0, 0, 0, i * 0.25, 0));
  return h.finish();
}
function setupChain(a) {
  a.x = { tail: springs(), coil: springs() };
  a.onUpdate = (st, a) => {
    const dur = st.attackDur || 1, hit = st.attackHit ?? Math.min(0.4, ((st.u && st.u.int) || dur) * 0.35), dt = st.dt || 0.016;
    a.j.hook.visible = !(st.attack >= hit && st.attack < Math.max(hit + 0.3, dur * 0.82));   // it is out there, in somebody
    if (!st.frozen) { hang(a.j.hookTail, a.x.tail, dt, 60, 5); hang(a.j.coil, a.x.coil, dt, 70, 7); }
  };
}

// =====================================================================================================================
// Gorewheel: plated like a woodlouse, spiked all over. Tucks in and rolls; the roll is true to the ground and the sim
// speeds him up as the charge (u.a) builds, so he spins faster the further he has come. No steering.
// =====================================================================================================================
const WHEEL = { R: 0.52, roll: 0.64, hy: -0.2, hz: 0.08, a0: 1.3, a1: 4.4, w: 0.27 };
function buildWheel(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 111, height: 1.5, heads: 4.3, bulk: 1.5, belly: 0.15, hunch: 0.5, shoulders: 1.2, arms: 1.04, legs: 0.38, hands: 1.55, feet: 1.2, radius: 0.55, skin: 'ruddy',
    gait: 'brute', hold: { R: 'guard', L: 'guard' }, attack: 'bite', deaths: ['burst', 'knockback'],
    look: { legs: MAT.hide, feet: MAT.blackiron, pelvis: MAT.hide },
    face: { mad: 1, eye: 1.25, teeth: 8, bad: 0.7, jaw: 1.35, chin: 0.8, brow: 1.5, nose: 1.25, beard: 'stubble', hair: 'bald', tongue: true, grin: 1, paint: 'jaw' } });
  const D = h.D, R = D.R, ir = MAT.iron, bk = MAT.blackiron, H = D.H, W = WHEEL, Rw = W.R, hw = W.w;
  // half an iron wheel, strapped to his back: a banded, spiked rim between two cheek plates. `hub` is its centre; when he
  // tucks in, everything else of him is inside that circle and the rim is what meets the ground.
  h.rig.joint('hub', 'chest', 0, W.hy, W.hz);
  const sh = new THREE.Group(), arc = W.a1 - W.a0, mid = (W.a0 + W.a1) / 2, t = 0.04;
  sh.add(at(lathe([[Rw - t, -hw], [Rw * 0.985, -hw], [Rw, -hw * 0.7], [Rw * 1.012, 0], [Rw, hw * 0.7], [Rw * 0.985, hw], [Rw - t, hw], [Rw - t, -hw]], ir, 22, { arc }), 0, 0, 0, -mid, 0, PI / 2));
  for (const k of [1, -1]) sh.add(at(lathe([[0.25, k * hw], [Rw - t, k * hw], [Rw - t, k * (hw - 0.022)], [0.25, k * (hw - 0.022)], [0.25, k * hw]], bk, 22, { arc }), 0, 0, 0, -mid, 0, PI / 2));
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const a = W.a0 + 0.06 + (arc - 0.12) * (i / n), y = Math.sin(a), z = Math.cos(a);
    sh.add(at(box(hw * 2.12, 0.05, 0.04, bk, 0.008), 0, y * (Rw + 0.012), z * (Rw + 0.012), -a, 0, 0));                           // the bands
    for (const x of i % 2 ? [-0.12, 0.12] : [-0.2, 0, 0.2]) sh.add(aim(spike(0.036, 0.15, MAT.steel, 5), x, y * Rw, z * Rw, x * 0.6, y, z));
    for (const k of [1, -1]) sh.add(at(ball(0.02, ir, 1), k * (hw + 0.004), y * (Rw - 0.07), z * (Rw - 0.07)));
  }
  sh.add(at(lathe([[Rw * 1.016, -hw * 0.8], [Rw * 1.024, 0], [Rw * 1.016, hw * 0.8]], MAT.paint(ctx.team, 0.85), 5, { arc: arc / n - 0.1 }), 0, 0, 0, -(W.a0 + 0.06 + (arc - 0.12) * (2.5 / n)), 0, PI / 2));   // one band in the team colour, high on the back
  for (const k of [1, -1]) sh.add(at(lathe([[0.3, k * (hw + 0.004)], [Rw - 0.1, k * (hw + 0.004)]], MAT.paint(ctx.team, 0.85), 5, { arc: 0.5 }), 0, 0, 0, -(mid - 0.3), 0, PI / 2));
  h.add('chest', sh, 0, W.hy, W.hz);
  for (const k of [1, -1]) h.add('chest', strap(D.sh * 0.95, 0.06, MAT.leather, { seg: 12, flat: (D.depth * 1.2) / (D.sh * 0.95), thick: 0.016 }), 0, D.T * 0.2, 0.01, 0, 0, k * 0.55);   // harness
  // spiked cap, shoulders, forearms, knees and boots: something sharp whichever way up he is
  h.helm('pot', { mat: ir, trim: bk });
  for (let i = 0; i < 3; i++) { const a = -0.45 + i * 0.5; h.j.helm.add(aim(spike(R * 0.17, R * 0.7, MAT.steel, 5), 0, R * 0.12 + Math.cos(a) * R * 0.95, -R * 0.03 - Math.sin(a) * R * 1.0, 0, Math.cos(a), -Math.sin(a))); }
  h.pauldron('both', { size: 1.15, spikes: 2, mat: ir }).bracers({ mat: bk, trim: ir, spikes: 2 }).greaves({ mat: ir }).belt({ w: H * 0.045, buckle: MAT.iron });
  h.both('knee', () => grp(at(spike(D.rKnee * 0.42, D.rKnee * 1.8, MAT.steel, 5), 0, -D.rKnee * 0.1, D.rKnee * 1.3, PI / 2 - 0.25), at(spike(D.rKnee * 0.34, D.rKnee * 1.5, MAT.steel, 5), 0, -D.shin * 0.5, D.rKnee * 1.25, PI / 2)));
  h.both('foot', () => at(spike(D.rAnkle * 0.6, D.footLen * 0.45, MAT.steel, 5), 0, -D.ankleH * 0.2, D.footLen * 0.62, PI / 2));
  h.tabard({ w: D.hip * 2.0, len: D.thigh * 0.85, back: false });
  return h.finish();
}
const CURL = { bx: 0, by: -0.56, bz: -0.03, hPitch: 0.5, hYaw: 0, hRoll: 0, sPitch: 0.6, sYaw: 0, sRoll: 0, cPitch: 0.8, cYaw: 0, cRoll: 0, nPitch: 1.35, nYaw: 0, nRoll: 0,
  fzL: 0.2, fzR: 0.2, fyL: 0, fyR: 0, fxL: -0.2, fxR: -0.2, fPitchL: -0.5, fPitchR: -0.5, kneeOut: 0.5,
  aSwL: 1.2, aSwR: 1.2, aOutL: 0.2, aOutR: 0.2, aTwL: -0.5, aTwR: -0.5, elL: 1.75, elR: 1.75, wPitchL: 0, wPitchR: 0, jaw: 0.8 };
const CURL_KEYS = Object.keys(CURL), CURL_LEG = { by: 1, fzL: 1, fzR: 1 }, CURL_ST = { fxL: 1, fxR: 1 };
function setupWheel(a) {
  a.x = { curl: 0, th: 0 };
  a.onPose = (P, st, a) => {
    const x = a.x, u = st.u || NOU, dt = st.dt || 0, leg = a.D.legLen;
    const v = u.px != null && st.S ? Math.hypot(u.x - u.px, u.y - u.py) * 20 : st.speed || 0;
    const rolling = v > 0.12 && !st.stunned && !st.frozen && (st.spawn ?? 1) >= 1 && !(u.kt > 0);
    x.curl += ((rolling ? 1 : 0) - x.curl) * sat(dt * (rolling ? 9 : 6));
    if (rolling && x.curl > 0.35) x.th += (v / WHEEL.roll) * dt * (1.7 + 0.03 * (u.a || 0));   // a little faster than honest rolling: it has to read as spin from above
    else if (x.th !== 0) { const to = Math.ceil(x.th / TAU - 0.04) * TAU; x.th += (to - x.th) * sat(dt * 11); if (to - x.th < 0.01) x.th = 0; }   // finish the turn, land on his feet
    const w = smooth(x.curl); if (w < 0.003) return;
    for (let i = 0; i < CURL_KEYS.length; i++) { const k = CURL_KEYS[i]; P[k] = lerp(P[k], CURL[k] * (CURL_LEG[k] ? leg : CURL_ST[k] ? a.D.stance : 1), w); }
  };
  a.onUpdate = (st, a) => {
    const x = a.x, w = smooth(x.curl), th = x.th; if (w < 0.003 && th === 0) return;
    const j = a.j, b = j.body, s = Math.sin(th), c = Math.cos(th);
    j.hips.updateMatrix(); j.spine.updateMatrix(); j.chest.updateMatrix();
    _v.copy(j.hub.position).applyMatrix4(j.chest.matrix).applyMatrix4(j.spine.matrix).applyMatrix4(j.hips.matrix);      // the hub, in body space
    const cy = _v.y, cz = _v.z;
    b.rotation.x += th; b.position.y += cy - (cy * c - cz * s) + w * (WHEEL.roll - cy); b.position.z += cz - (cy * s + cz * c);
  };
}

// =====================================================================================================================
// Skindrummer: the drum used to be a guy who asked him to keep it down. Every 3.5 s of his age both thigh bones go up
// and come down together, exactly on the sim's beat.
// =====================================================================================================================
const BEAT = 3.5;
const DRUM_UP = { aSwL: 2.55, aSwR: 2.7, aOutL: 0.55, aOutR: 0.55, aTwL: 0, aTwR: 0, elL: 0.75, elR: 0.6, wPitchL: -0.9, wPitchR: -0.9, cPitch: -0.36, sPitch: -0.16, nPitch: -0.4, jaw: 1, brow: -1, by: 0.02, cYaw: 0, sYaw: 0 };
const DRUM_DOWN = { aSwL: 0.72, aSwR: 0.72, aOutL: 0.12, aOutR: 0.12, aTwL: -0.25, aTwR: -0.25, elL: 0.62, elR: 0.62, wPitchL: 0.75, wPitchR: 0.75, cPitch: 0.3, sPitch: 0.16, nPitch: 0.25, jaw: 0.35, brow: -1, by: -0.09, cYaw: 0, sYaw: 0 };
const DRUM_KEYS = Object.keys(DRUM_UP);
function buildDrummer(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 91, height: 1.76, heads: 5.0, bulk: 1.45, belly: 0.75, shoulders: 1.2, arms: 1.12, hands: 1.55, legs: 0.42, radius: 0.52, skin: 'ruddy',
    gait: 'brute', hold: { R: 'ready', L: 'ready' }, attack: [ATTACKS.chop, { m: mirrorMove(ATTACKS.chop.m) }], deaths: ['knockback'],
    look: { legs: MAT.hide, feet: MAT.hide, pelvis: MAT.hide },
    face: { mad: 0.85, eye: 1.1, teeth: 8, bad: 0.5, jaw: 1.35, chin: 0.6, brow: 1.3, nose: 1.3, beard: 'braid', hair: 'topknot', hairHex: 0x201612, grin: 1 } });
  const D = h.D, T = D.T, bone = MAT.bone;
  h.belt({ w: D.H * 0.045, buckle: MAT.bone }).bracers({ mat: MAT.hide }).wraps('knee', { mat: MAT.hide });
  h.cloth('belt', { w: D.hip * 2.6, len: D.thigh * 1.15, z: -D.depth * 1.0, ry: PI, segs: 2, ragged: 0.6 });
  h.both('arm', () => strap(D.rArm * 1.16, 0.05, MAT.cloth(ctx.team), { seg: 8 }), 0, -D.upper * 0.42, 0);
  // the drum, slung on his gut and tipped up so the whole field can see who it was
  const r = 0.37, dh = 0.34, drum = h.rig.joint('drum', 'spine', 0, T * 0.06, D.depth * 1.55 + 0.2), sk = MAT.skin('pale');
  drum.rotation.x = 0.62;
  drum.add(lathe([[r * 0.8, -dh / 2], [r * 0.99, -dh * 0.12], [r, dh * 0.3], [r * 0.95, dh / 2], [0.001, dh / 2], [0.001, -dh / 2]], MAT.darkwood, 16));
  drum.add(at(strap(r * 0.99, 0.07, MAT.paint(ctx.team, 0.85), { seg: 16, thick: 0.01 }), 0, dh * 0.08, 0)); drum.add(at(strap(r * 0.97, 0.03, MAT.blackiron, { seg: 16, thick: 0.014 }), 0, dh * 0.44, 0)); drum.add(at(strap(r * 0.86, 0.03, MAT.blackiron, { seg: 16, thick: 0.014 }), 0, -dh * 0.4, 0));
  const head = h.rig.joint('drumhead', drum, 0, dh / 2, 0);
  head.add(at(cyl(r * 0.97, r * 0.97, 0.016, sk, 18), 0, 0.006, 0));
  head.add(at(blob(0.05, 0.03, 0.09, sk, { detail: 1 }), 0, 0.012, 0.01));                                                         // what is left of his nose
  for (const k of [1, -1]) { head.add(at(blob(0.062, 0.008, 0.04, MAT.dark, { detail: 1 }), k * 0.125, 0.016, -0.085, 0, k * -0.25, 0)); head.add(at(blob(0.04, 0.02, 0.075, sk, { detail: 1 }), k * r * 0.98, 0.0, -0.02)); head.add(at(blob(0.09, 0.01, 0.016, MAT.of(0x6b5548, 0.7), { detail: 1 }), k * 0.125, 0.018, -0.15, 0, k * 0.3, 0)); }
  head.add(at(blob(0.15, 0.007, 0.028, MAT.dark, { detail: 1 }), 0, 0.017, 0.155));                                                // the mouth, sewn shut at last
  for (let i = -3; i <= 3; i++) head.add(at(stitch(0.075), i * 0.04, 0.02, 0.155, PI / 2, 0, 0.2 * (i % 2 ? 1 : -1)));
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; drum.add(at(rope([[0, dh * 0.44, 0], [0.015, 0, 0.012], [0, -dh * 0.4, -0.02]], 0.009, MAT.rope, 4), Math.sin(a) * r * 0.985, 0, Math.cos(a) * r * 0.985, 0, a, 0)); }
  for (const k of [1, -1]) h.add('spine', box(0.05, T * 0.75, 0.016, MAT.leather, 0.004), k * D.sh * 0.62, T * 0.46, D.depth * 1.3, -0.5, 0, k * 0.22);   // sling
  // two thigh bones
  const femur = () => grp(at(cyl(0.022, 0.026, 0.5, bone, 6), 0, 0.2, 0), at(ball(0.04, bone, 1), 0.02, 0.46, 0), at(ball(0.036, bone, 1), -0.022, 0.455, 0), at(ball(0.034, MAT.oldbone, 1), 0, -0.06, 0), at(strap(0.028, 0.07, MAT.leather, { seg: 6 }), 0, 0, 0));
  h.hold('R', femur()); h.hold('L', femur());
  h.dangle('belt', GEAR.skull({ r: 0.07 }), { x: D.hip * 1.7, y: -0.02, z: -D.depth * 0.3 });
  return h.finish();
}
function setupDrummer(a) {
  a.x = { age: -1, pulse: 0, drum: null };
  a.onPose = (P, st, a) => {
    const x = a.x, u = st.u || NOU, dt = st.dt || 0;
    const sim = st.S && u.born != null ? (st.S.t - u.born) / 20 : st.t;
    if (x.age < 0 || Math.abs(x.age + dt - sim) > 0.12) x.age = sim; else x.age += st.frozen ? 0 : dt;
    const age = x.age, ph = age % BEAT, pre = BEAT - ph; let up = 0, down = 0;
    if (age + pre > BEAT * 0.5 + 0.9 && pre < 0.7) { if (pre > 0.11) up = EASE.out((0.7 - pre) / 0.59); else { down = EASE.in(1 - pre / 0.11); up = 1; } }
    else if (age > 1 && ph < 0.7) { up = 1; down = 1; up = down = ph < 0.14 ? 1 : 1 - smooth((ph - 0.14) / 0.56); }
    x.pulse = age > 1 && ph < 0.35 ? (1 - ph / 0.35) * Math.cos(ph * 38) : 0;
    if (st.stunned || st.frozen || (st.spawn ?? 1) < 1) return;
    if (up > 0) for (let i = 0; i < DRUM_KEYS.length; i++) { const k = DRUM_KEYS[i]; P[k] = lerp(P[k], lerp(DRUM_UP[k], DRUM_DOWN[k], down), up); }
  };
  a.onUpdate = (st, a) => { const p = a.x.pulse, d = a.j.drum; d.scale.set(1 + 0.05 * p, 1 - 0.1 * p, 1 + 0.05 * p); a.j.drumhead.position.y = 0.17 - 0.035 * Math.max(0, p); };
  // the drum outlives him, briefly, and rolls off
  onDeath(a, (a, st) => { const r = rng(5 + (st.u ? st.u.id || 0 : 0)); a.j.drum.scale.setScalar(1); a.x.drum = flingPart(a.root, a.j.drum, r.range(-0.7, 0.7), 2.7, 1.9, 5, 0.3, r); },
    (a, t, k) => { flightPart(a.x.drum, t, sinkOf(a, k)); });
}

// =====================================================================================================================
// Blood Brothers, the axe one. Red crest, half a painted face, half a chain: the other half is on his brother (units-b
// `bolter`). When the brother dies the sim sets rage and the kit does the rest.
// =====================================================================================================================
function buildBrother(ctx) {
  const h = makeHumanoid({ ...ctx, seed: 101, height: 1.82, heads: 5.3, bulk: 1.16, shoulders: 1.14, hands: 1.4, radius: 0.44, skin: 'tan',
    gait: 'strut', hold: { R: 'shoulder', L: 'side' }, attack: ['chop', 'slash'], deaths: ['split', 'decap', 'knockback'],
    look: { legs: MAT.rag(0x2d2623), feet: MAT.hide, pelvis: MAT.hide },
    face: { mad: 0.7, eye: 1.05, teeth: 9, bad: 0.4, jaw: 1.25, chin: 0.9, brow: 1.4, nose: 1.2, beard: 'stubble', hair: 'mohawk', hairHex: 0x7c1712, paint: 'half', scar: true, grin: 0.8 } });
  const D = h.D;
  h.pauldron('L', { size: 1.3, spikes: 2, layers: 2 }).belt({ w: D.H * 0.042 }).tabard({ w: D.hip * 2.0, len: D.thigh * 1.1 }).bracers({ trim: MAT.iron }).greaves({ mat: MAT.blackiron });
  h.add('chest', strap(D.sh * 0.92, 0.07, MAT.leather, { seg: 12, flat: (D.depth * 1.16) / (D.sh * 0.92), thick: 0.016 }), 0, D.T * 0.2, 0.01, 0, 0, 0.6);
  h.add('chest', box(0.06, 0.06, 0.02, MAT.iron, 0.008), -D.sh * 0.18, D.T * 0.32, D.depth * 1.18, 0, 0, 0.6);
  h.add('chest', box(0.012, D.T * 0.42, 0.006, MAT.of(0x7a3a36, 0.5), 0), D.sh * 0.32, D.T * 0.22, D.depth * 1.06, 0, 0.3, -0.5);          // an old cut across the ribs
  // the manacle and his half of the chain
  h.add('elbowL', strap(D.rWrist * 1.5, 0.06, MAT.blackiron, { seg: 8, thick: 0.016 }), 0, -D.fore * 0.88, 0);
  h.rig.joint('cuff', 'elbowL', D.rWrist * 1.3, -D.fore * 0.88, 0).add(chain(0.42, 0.032, MAT.iron));
  h.hold('R', GEAR.axe({ double: true, len: 0.84, head: 0.36 }));
  h.dangle('belt', GEAR.skull({ r: 0.065 }), { x: D.hip * 1.5, y: -0.02, z: D.depth * 0.5 });
  return h.finish();
}
function setupBrother(a) {
  a.x = { cuff: springs(), mad: 0 };
  // his brother is dead: head down, teeth out, shaking with it
  a.onPose = (P, st, a) => {
    const x = a.x; x.mad += ((st.raging ? 1 : 0) - x.mad) * sat((st.dt || 0) * 5); const w = x.mad; if (w < 0.01 || st.frozen) return;
    P.cPitch += 0.16 * w; P.nPitch += 0.14 * w; P.by -= 0.03 * w; P.jaw = Math.max(P.jaw, 0.75 * w + 0.25 * w * Math.sin(st.t * 21)); P.brow = lerp(P.brow, -1, w);
    P.nYaw += 0.1 * w * Math.sin(st.t * 37); P.cYaw += 0.05 * w * Math.sin(st.t * 29); P.aOutL += 0.3 * w; P.elL += 0.5 * w;
  };
  a.onUpdate = (st, a) => { if (!st.frozen) hang(a.j.cuff, a.x.cuff, st.dt || 0.016, 55, 4); };
}

export const UNITS = {
  scabs: ctx => fab('scabs', ctx, buildScab),
  hound: ctx => fab('hound', ctx, buildHound, setupHound),
  corpselight: ctx => fab('corpselight', ctx, buildCorpselight, setupCorpselight),
  coffin: ctx => fab('coffin', ctx, buildCoffin, setupCoffin),
  splinter: ctx => fab('splinter', ctx, buildSplinter, setupSplinter),
  crows: ctx => fab('crows', ctx, buildCrow, setupCrow),
  thief: ctx => fab('thief', ctx, buildThief),
  digger: ctx => fab('digger', ctx, buildDigger, setupDigger),
  chain: ctx => fab('chain', ctx, buildChain, setupChain),
  gorewheel: ctx => fab('gorewheel', ctx, buildWheel, setupWheel),
  drummer: ctx => fab('drummer', ctx, buildDrummer, setupDrummer),
  brothers: ctx => fab('brothers', ctx, buildBrother, setupBrother),
};
