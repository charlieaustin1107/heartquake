// HEARTQUAKE model kit: materials, shapes, rigs and procedural animation for every fighter, giant and prop.
// =====================================================================================================================
// HOW TO BUILD A FIGHTER (a units file needs about this much):
//
//   import { makeHumanoid, GEAR, MAT, prefab } from './kit.js';
//   function build(ctx) {                                    // ctx = { team: 'me' | 'foe' | 'ally', gore: bool }
//     const h = makeHumanoid({ ...ctx, height: 1.7, bulk: 1.1, gait: 'soldier', hold: { R: 'ready', L: 'shield' },
//                              attack: ['thrust', 'bash'], face: { beard: 'full', scar: true } });
//     h.helm('kettle').cuirass().belt().tabard().greaves();
//     h.hold('R', GEAR.sword()); h.strapOn('L', GEAR.shield({ team: ctx.team }));
//     return h.finish();                                     // -> actor { root, update(st), death(k, st), height, radius }
//   }
//   export const UNITS = { guard: ctx => prefab('guard:' + ctx.team + ctx.gore, () => build(ctx)) };   // clones share geometry
//
// CONVENTIONS. 1 unit = 1 pace. Y up. An actor stands on y = 0 and FACES +Z; its left is +X, its right is -X.
//   Angles are radians: pitch + bends forward, yaw + turns to its left, roll + leans to its right. Limbs hang down -Y.
//   Weapons and props: grip at the origin, length up +Y, cutting edge or front toward +Z. Shields face +Z.
//   Build a fighter at true size (a man is about 1.7 tall). Colours are hex numbers. Seeded, so both players see the same.
//
// ACTOR CONTRACT. actor.update(st) every frame while alive; actor.death(k, st) with k 0..1 once dead (never update again).
//   st: { t, dt, speed (paces/s over the ground: drives the stride, feet do not skate), attack (seconds into the swing, or
//   -1), attackDur, hurt (seconds since last hit), stunned, frozen, raging, burning, spawn (0..1), z (height off the
//   ground), huge, u (the sim unit) }. Optional extras: st.attackHit (seconds from swing start to the blow; default
//   min(0.4, u.int * 0.35), the sim's timing), st.deathKind (force a death by name).
//   The kit does for itself: hit flash, frost, burn and rage tint on the actor's own material; a 1.45x grow when st.huge
//   (opts.noHuge to stop it); the pool a fighter claws up out of while st.spawn < 1 (opts.pool: false to stop it); sinking
//   the remains at the end of a death. THE STAGE must: place and turn root, lift root.position.y for flyers, draw blood,
//   sparks and shadows. Useful to stage and fx: actor.deathTime (seconds a death lasts; play k = t / deathTime),
//   actor.deathKind (after death starts), actor.wounds (joints that are bleeding stumps), actor.j (all joints by name),
//   actor.cycleTime(speed) (seconds per stride, for footstep sounds), actor.clone().
//   Hooks: actor.onPose = (P, st, actor) => {} to push the pose before it is applied; actor.onUpdate = (st, actor) => {}
//   to move your own extra joints after it.
//
// PERFORMANCE. Everything painted with MAT.* is merged by finish()/bake() into ONE mesh per moving joint, all sharing one
//   shader (colour, roughness, metal and glow ride on the vertices). A humanoid is about 30 draw calls and 6-12k
//   triangles; use face.detail 'low' and fewer extras for swarm fighters. Always hand out clones (prefab) for repeats.
//   update() allocates nothing. Do not give a mesh its own material unless it must be transparent or animated; if you do,
//   set mesh.userData.keep = true so bake leaves it alone.
//
// EXPORTS
//   Maths: clamp sat lerp smooth remap(v, a, b) hash(n) rng(seed) EASE{lin,in,out,io,back,bounce} spring()
//   Colour: TEAM {me, foe, ally}  teamHex(team)  SKIN_TONES  PAINT  makePaint()
//   MAT: steel iron blackiron rust brass gold obsidian leather hide wood darkwood bone oldbone tooth rope stone fur blood
//        dryblood flesh gut dark eye ash; and makers MAT.of(hex, rough = 0.8, metal = 0, glow = 0), MAT.cloth(team, shade),
//        MAT.paint(team, shade), MAT.rag(hex), MAT.skin(tone | hex), MAT.hair(hex), MAT.glow(hex, power).
//        Team colour belongs on cloth and paint only, in two or three clear places per fighter. Glow: rare and small.
//   Shapes (each returns a mesh or group; place with at(o, x, y, z, rx, ry, rz, scale | [sx, sy, sz])):
//     grp(...objs)  mirror(o)
//     box(w, h, d, mat, bevel)                      bevelled box, centred
//     cyl(rTop, rBot, h, mat, seg)                  plain cylinder, centred
//     taper(len, r0, r1, mat, {bulge, at, fwd, flat, seg, capTop, capBot})   limb: from the origin DOWN -Y, muscle bulge
//     lathe([[r, y], ...], mat, seg, {arc, flat})   turned form round Y (pots, helms, bosses, hafts)
//     blob(rx, ry, rz, mat, {detail 1..4, deform(p, unit), paint(colour, p, unit)})   organic lump, smooth normals
//     ball(r, mat, detail)   spike(r, len, mat, seg) up +Y
//     plate(r, h, arc, mat, {bulge, thick, top, bot, flat})   curved armour plate facing +Z
//     strap(r, w, mat, {thick, flat})   rivets(n, r, size, mat, {arc, y})   studs(n, [x,y,z], [x,y,z], size, mat)
//     rope(points, r, mat)   chain(points, linkSize, mat)   strip(w, len, mat, {taper, ragged, wave, segs})   static cloth
//     loft(rings, mat, {flat})   blade(len, w, thick, mat, {tip, single, belly, curve, notch})
//   bake(group)  merge every painted mesh under each joint into one; done for you by finish().
//   ownPaint(root)  give an actor its own copy of the shader (returned) so it can flash and tint alone.
//   makeEnv(renderer)  -> scene.environment texture: dim overcast sky, warm key, cold rim. Makes metal read as metal.
//   GEAR (weapons and props, built to the conventions above, opts are all optional):
//     sword dagger cleaver axe mace maul spear staff bow crossbow shield({kind: 'round'|'kite'|'tower'|'plank', team})
//     skull pouch quiver.   maul and spear carry a second grip: set actor.twoHand = true and the off hand holds it.
//
//   makeHumanoid(opts) -> Humanoid (still open: add parts, then finish()). opts, all optional:
//     team, gore, seed, height 1.7, heads (body height in heads, 6.4: lower = bigger head), bulk 1, belly 0..1, hunch 0..1,
//     legs (share of height, 0.47), arms 1, shoulders 1, hips 1, hands 1, feet 1, neck 1, head 1, radius, skin: tone | hex,
//     look: { torso, arms, legs, feet, hands, pelvis, belly, neck, shoulders, forearms, shins: material }  (clothes as paint),
//     face: { ...see buildHead } | false (no head: add your own to joint 'head'),  body: false (skeleton only),
//     fingers: 'claw',  gait: 'soldier' | 'brute' | 'sneak' | 'feral' | 'shamble' | 'strut' | { ...GAITS.x, stride: 1.1 },
//     hold: { R, L: 'side' | 'low' | 'ready' | 'high' | 'shoulder' | 'shield' | 'guard' | 'claw' | 'port' | 'staff' | 'bow'
//       | 'aim' } (how each arm carries its load), attack: name or list, used in turn: 'chop' | 'slash' | 'thrust' | 'smash'
//       | 'dual' | 'bash' | 'bow' | 'crossbow' | 'throw' | 'cast' | 'claw' | 'bite' | 'punch' | a move(),
//     lefty: true (mirror the attacks), deaths: ['collapse', 'knockback', 'decap', 'split', 'burst'] (gore off: the first
//     two only), detail: 'low', noHuge, pool: false.
//   Humanoid methods (all chain except hold/strapOn/add, which return the object added):
//     add(joint, obj, x, y, z, rx, ry, rz, s)      fix anything to a joint
//     both(joint, side => obj, x, y, z, ...)       the same on 'arm' | 'elbow' | 'hand' | 'leg' | 'knee' | 'foot' L and R
//     hold('R' | 'L', weapon)   strapOn('L' | 'R', shield)
//     cloth(joint, {w, len, mat, segs, x, y, z, ry, taper, ragged, stiff})   a strip that swings with the body
//     dangle(joint, obj, {x, y, z, stiff, swing})  anything hanging free (skull, pouch, chain, plait)
//     helm('pot' | 'nasal' | 'kettle' | 'great' | 'horned' | 'spiked' | 'hood' | 'cap', {mat, trim})
//     pauldron('both' | 'L' | 'R', {size, spikes, mat})  cuirass({mat, trim, team})  bracers({mat})  greaves({mat})
//     belt({mat, buckle})  tabard({w, len, team, mat, back})  skirt({n, len, mat})  cape({w, len, team, mat})
//     wraps('elbow' | 'knee' | 'arm' | 'leg', {n, mat})   finish()   clone()
//   Joints: body hips spine chest belly neck head jaw eyeL eyeR lids browL browR, and L/R of shoulder arm elbow hand leg
//     knee foot. Sockets: weaponL weaponR shieldL shieldR back belt helm. Detachable for gore: head, arms, legs, top half.
//   buildHead(rig, headJoint, R, f)  the face on its own, for giants and oddities. f: { skin, seed, eye, iris, mad 0..1,
//     glowEyes: hex, jaw, chin, brow, nose, ears, teeth, bad 0..1, tongue: true | 'loll', hair: 'bald' | 'crop' | 'mohawk'
//     | 'topknot' | 'wild' | 'long', hairHex, beard: 'none' | 'stubble' | 'full' | 'braid' | 'chops', scar, patch: 'L' | 'R',
//     paint: 'none' | 'band' | 'half' | 'jaw' | 'skull', team, detail: 'low' }.  poseFace(j, P)  faceLife(P, t, seed)
//
//   makeQuadruped(opts) -> Quadruped: four IK legs with a walk that slides into a trot and a bounding gallop, lagging
//     tail, bite / pounce / ram, flinch, stun, spawn, deaths. opts and joints are listed above the class.
//     Methods: add, four(joint, (side, front) => obj, x, y, z), finish, clone.
//   makeFlyer(opts) -> Flyer: body, two-part wings ('feather' | 'bat' | 'insect'), beat that slows into a glide, dive or
//     peck, drops out of the air on death. opts and joints are listed above the class.
//   prefab(key, build)  build once, clone afterwards.
//
//   Lower level, for giants and anything that is not man, beast or bird:
//     Rig: rig.joint(name, parent, x, y, z), rig.add(joint, obj, ...), rig.j[name], rig.root. Joints survive bake and clone.
//     solveLimb(upperJoint, lowerJoint, lenA, lenB, tx, ty, tz, poleX, poleY, poleZ)   two-bone IK in the parent's space
//     move([[phase, ease, {channel: value}], ...], end)  playMove(m, phase, P, weight)  mirrorMove(m)   keyframed moves:
//       phase 0..1 is the wind-up, the blow lands at exactly 1, 1..2 is follow-through and recovery.
//     POSE_KEYS newPose zeroPose blendPose HOLDS GAITS ATTACKS BEAST_ATTACKS  (add your own entries before building)
//     makeChain(rig, parent, {name, n, len, x, y, z, droop}) -> chain.swing(dt, side, up, wag)   tails, plaits, tentacles
//     flap(out, phase, amp) -> out.inner, out.outer, out.bob   wing beat for your own wings
//     surfaceFx(material, st, rage)   spawnPool(actor, st.spawn)   flingPart(root, joint, vx, vy, vz, spin, floorR)
//     flightPart(part, seconds, sink)   the pieces of the standard effects and gore, for hand-built actors.
// =====================================================================================================================
import * as THREE from '../../vendor/three.min.js';

// =====================================================================================================================
// 1. Small maths
// =====================================================================================================================
const PI = Math.PI, TAU = PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sat = v => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = k => { k = sat(k); return k * k * (3 - 2 * k); };
export const remap = (v, a, b) => sat((v - a) / (b - a));           // 0..1 as v goes a..b
export const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export function rng(seed) {                                          // small seeded generator: r() -> 0..1, r.range(a, b)
  let s = (seed * 2654435761) >>> 0 || 1;
  const r = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (a, b) => a + (b - a) * r();
  r.pick = arr => arr[Math.floor(r() * arr.length) % arr.length];
  return r;
}
export const EASE = {
  lin: k => k,
  in: k => k * k * k,                         // accelerate (a strike)
  out: k => 1 - (1 - k) * (1 - k) * (1 - k),  // settle (anticipation, follow-through)
  io: smooth,
  back: k => { const s = 1.9; k -= 1; return k * k * ((s + 1) * k + s) + 1; },  // overshoot then settle
  bounce: k => (k < 0.62 ? (k / 0.62) * (k / 0.62) : 1 - 0.16 * Math.sin((k - 0.62) / 0.38 * PI)),
};
// A damped spring for secondary motion: s = spring(); s.step(target, dt, stiffness, damping) -> s.x. s.kick(v) adds velocity.
export function spring(x = 0) {
  return { x, v: 0,
    step(target, dt, k = 120, c = 14) { if (dt > 0.034) dt = 0.034; this.v += ((target - this.x) * k - this.v * c) * dt; this.x += this.v * dt; return this.x; },
    kick(v) { this.v += v; } };
}

// =====================================================================================================================
// 2. Materials and team colours
// =====================================================================================================================
export const TEAM = { me: 0xff7a2a, foe: 0x3fa9ff, ally: 0xffc24a };
export const teamHex = team => (typeof team === 'number' ? team : TEAM[team] ?? TEAM.me);

// One shader draws everything a fighter is made of. Colour, roughness, metalness and glow are stored per vertex, so bake()
// can merge steel, skin, cloth and bone on one moving part into ONE draw call. `PAINT` is the shared instance; an actor
// gets its own copy (same compiled program) so it can be flashed and tinted on its own.
function paintShader(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 pbr;\nvarying vec3 vPbr;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr;')
    // Folded fighters (skin.js) are rigid: every vertex follows one bone, so one matrix lookup instead of four.
    .replace('#include <skinbase_vertex>', '#ifdef USE_SKINNING\nmat4 boneMatX = getBoneMatrix( skinIndex.x );\n#endif')
    .replace('#include <skinnormal_vertex>', '#ifdef USE_SKINNING\nobjectNormal = ( bindMatrixInverse * ( boneMatX * ( bindMatrix * vec4( objectNormal, 0.0 ) ) ) ).xyz;\n#endif')
    .replace('#include <skinning_vertex>', '#ifdef USE_SKINNING\ntransformed = ( bindMatrixInverse * ( boneMatX * ( bindMatrix * vec4( transformed, 1.0 ) ) ) ).xyz;\n#endif');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPbr;')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( roughness * vPbr.x, 0.04, 1.0 );')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vPbr.y;')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = emissive + vColor.rgb * vPbr.z * 2.5;');
}
export function makePaint() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, emissive: 0x000000 });
  m.onBeforeCompile = paintShader; m.customProgramCacheKey = () => 'hq-paint'; m.userData.isPaint = true;
  return m;
}
export const PAINT = makePaint();

const matCache = new Map();
// A paintable surface: colour, roughness, metalness, glow (0..1+). Usable directly as a material; bake() folds it into PAINT.
function surf(hex, rough, metal = 0, emit = 0) {
  const key = hex + '|' + rough + '|' + metal + '|' + emit;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
    if (emit) { m.emissive.set(hex); m.emissiveIntensity = emit * 2.5; }
    m.userData.paint = { c: new THREE.Color(hex), r: rough, m: metal, e: emit };
    matCache.set(key, m);
  }
  return m;
}
const SKIN = { pale: 0xb39a88, tan: 0x94705a, ruddy: 0x9c6c5a, dark: 0x54392c, ash: 0x85807a, rot: 0x6c7256, grey: 0x666a6e, bruise: 0x7c6a7c, corpse: 0x8b958c };
const _c = new THREE.Color();
export const MAT = {
  of: surf,                                   // MAT.of(hex, roughness, metalness = 0, glow = 0): any other surface
  steel: surf(0xc2c8cf, 0.36, 0.9),
  iron: surf(0x7d8188, 0.48, 0.8),
  blackiron: surf(0x45474d, 0.5, 0.75),
  rust: surf(0x5a3a2a, 0.8, 0.45),
  brass: surf(0x9c7a3a, 0.4, 1),
  gold: surf(0xc79a3c, 0.3, 1),
  obsidian: surf(0x0b0b10, 0.07, 0.6),
  leather: surf(0x6b4630, 0.7),
  hide: surf(0x3d2c22, 0.8),
  wood: surf(0x6a4c36, 0.82),
  darkwood: surf(0x3e2e24, 0.85),
  bone: surf(0xcfc5a8, 0.6),
  oldbone: surf(0x9c9072, 0.7),
  tooth: surf(0xc8b98a, 0.45),
  rope: surf(0x7d6a48, 0.95),
  stone: surf(0x55524e, 0.9),
  fur: surf(0x2d241d, 1),
  blood: surf(0x5c0406, 0.12),                // wet
  dryblood: surf(0x2e0506, 0.6),
  flesh: surf(0x8c2a26, 0.35),                // what is inside
  gut: surf(0xa2545a, 0.25),
  dark: surf(0x060606, 1),                    // mouths, eye sockets, holes
  eye: surf(0xd8d2c0, 0.25),
  ash: surf(0x3a3836, 1),
  cloth: (team, shade = 1) => { _c.setHex(teamHex(team)).multiplyScalar(0.82 * shade); return surf(_c.getHex(), 0.92); },
  paint: (team, shade = 1) => { _c.setHex(teamHex(team)).multiplyScalar(shade); return surf(_c.getHex(), 0.55); },   // war paint, enamel
  rag: (hex = 0x6a6052) => surf(hex, 0.95),   // neutral cloth
  skin: (tone = 'tan') => surf(typeof tone === 'number' ? tone : SKIN[tone] ?? SKIN.tan, 0.58),
  hair: (hex = 0x1c1612) => surf(hex, 0.75),
  glow: (hex, power = 1) => surf(hex, 0.6, 0, power),
};
export const SKIN_TONES = SKIN;

// =====================================================================================================================
// 3. bake: merge everything static on a moving part into one mesh
// =====================================================================================================================
const _m4 = new THREE.Matrix4();
function prepGeometry(mesh, matrix) {
  let g = mesh.geometry.clone();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color' && name !== 'pbr') g.deleteAttribute(name);
  g.morphAttributes = {};
  if (!g.index) { const n = g.attributes.position.count, idx = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
  if (!g.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  if (matrix.determinant() < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 2]; a[i + 2] = t; } }
  const n = g.attributes.position.count, p = mesh.material.userData.paint;
  if (p) {
    if (!g.attributes.color) { const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = p.c.r; c[i * 3 + 1] = p.c.g; c[i * 3 + 2] = p.c.b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    else if (g.attributes.color.itemSize !== 3) { const s = g.attributes.color, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = s.getX(i); c[i * 3 + 1] = s.getY(i); c[i * 3 + 2] = s.getZ(i); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    if (!g.attributes.pbr) { const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = p.r; c[i * 3 + 1] = p.m; c[i * 3 + 2] = p.e; } g.setAttribute('pbr', new THREE.BufferAttribute(c, 3)); }
  } else { g.deleteAttribute('color'); g.deleteAttribute('pbr'); }
  return g;
}
function bakeJoint(joint, paint) {
  const painted = [], other = new Map(), gone = [], lift = [];
  const walk = (o, m) => {
    for (const c of o.children) {
      if (c.userData.baked || (o === joint && (c.userData.joint || c.userData.keep))) continue;
      c.updateMatrix();
      if (c.userData.joint || c.userData.keep) { lift.push([c, m.clone().multiply(c.matrix)]); continue; }   // a joint inside a plain group: keep it, on this joint
      const cm = m.clone().multiply(c.matrix);
      if (o === joint) gone.push(c);
      if (c.isMesh && c.visible) {
        const g = prepGeometry(c, cm);
        if (c.material.userData.paint) painted.push(g);
        else { if (!other.has(c.material)) other.set(c.material, []); other.get(c.material).push(g); }
      }
      walk(c, cm);
    }
  };
  walk(joint, new THREE.Matrix4());
  for (const c of gone) joint.remove(c);
  for (const [c, m] of lift) { m.decompose(c.position, c.quaternion, c.scale); joint.add(c); }
  const put = (list, mat) => {
    if (!list.length) return;
    const g = list.length === 1 ? list[0] : THREE.mergeGeometries(list, false);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.baked = true; mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    joint.add(mesh);
  };
  put(painted, paint);
  for (const [mat, list] of other) put(list, mat);
}
// bake(group, paint = PAINT): for the group and every joint below it (anything made by Rig.joint or flagged
// userData.joint), merge its static child meshes into one mesh per material (ONE mesh for all MAT.* surfaces).
// Meshes flagged userData.keep are left alone. Plain sub-groups are flattened, so never hide a joint inside one.
export function bake(group, paint = PAINT) {
  const joints = [group];
  group.traverse(o => { if (o !== group && o.userData.joint) joints.push(o); });
  for (const j of joints) bakeJoint(j, paint);
  return group;
}
// Give a baked tree its own paint material (for per-actor flash and tint). Returns the material.
export function ownPaint(root) {
  const m = makePaint();
  root.traverse(o => { if (o.isMesh && o.material.userData.isPaint) o.material = m; });
  return m;
}

// Image-based lighting that suits the game: a dark overcast vault, a warm key from the upper front-right, a cool rim from
// behind. Use: scene.environment = makeEnv(renderer).
export function makeEnv(renderer) {
  const scene = new THREE.Scene();
  const dome = new THREE.SphereGeometry(40, 24, 12), n = dome.attributes.position.count, col = new Float32Array(n * 3);
  const top = new THREE.Color(0x77828d), mid = new THREE.Color(0x5a5653), low = new THREE.Color(0x24201d), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const y = dome.attributes.position.getY(i) / 40;
    if (y > 0) c.copy(mid).lerp(top, Math.pow(y, 0.7)); else c.copy(mid).lerp(low, Math.pow(-y, 0.5));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  dome.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (hex, power, x, y, z, w, h) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); scene.add(m);
  };
  panel(0xffd2a0, 8, 14, 20, 16, 22, 16);     // warm key
  panel(0x8fb4ff, 4, -16, 10, -20, 14, 10);   // cool rim
  panel(0xb0b6c0, 0.7, 0, 30, 0, 30, 30);     // soft top fill
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(scene, 0.03).texture;
  pm.dispose(); dome.dispose();
  return tex;
}

// =====================================================================================================================
// 4. Shape helpers. Every helper returns a THREE.Mesh you can place with at() and hand to a joint; bake() merges them.
// =====================================================================================================================
const _v = new THREE.Vector3(), _u = new THREE.Vector3();
export function at(o, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {   // place, turn (radians) and scale; returns o
  o.position.set(x, y, z); o.rotation.set(rx, ry, rz);
  if (typeof s === 'number') o.scale.setScalar(s); else o.scale.set(s[0], s[1], s[2]);
  return o;
}
export function grp(...kids) { const g = new THREE.Group(); for (const k of kids) if (k) g.add(k); return g; }
export function mirror(o) { const g = new THREE.Group(); g.add(o.clone(true)); g.scale.x = -1; return g; }   // left-right copy
const mesh = (g, m) => new THREE.Mesh(g, m);

// Bevelled box, centred. r = bevel radius (default 12% of the smallest side); r = 0 gives a plain hard box (cheap: teeth).
export function box(w, h, d, mat, r) {
  if (r === 0) return mesh(new THREE.BoxGeometry(w, h, d), mat);
  const s = Math.min(w, h, d);
  return mesh(new THREE.RoundedBoxGeometry(w, h, d, 1, Math.min(r ?? s * 0.12, s * 0.49)), mat);
}
// Cylinder or cone frustum, centred, smooth sides with hard caps. o.open leaves the ends off.
export function cyl(rTop, rBot, h, mat, seg = 10, o) { return mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, !!(o && o.open)), mat); }
// Lathed form from a profile [[radius, y], ...] (either direction: it is turned to face outward; o.inside = true flips it).
// o.arc (radians, centred on +Z) for a partial turn; o.flat squashes z.
export function lathe(profile, mat, seg = 12, o = {}) {
  let area = 0; const n = profile.length;                              // turn the profile so the surface faces outward
  for (let i = 0; i < n + 2; i++) { const a = i < n ? profile[i] : i === n ? [0, profile[n - 1][1]] : [0, profile[0][1]], b = i + 1 < n ? profile[i + 1] : i + 1 === n ? [0, profile[n - 1][1]] : i + 1 === n + 1 ? [0, profile[0][1]] : profile[0]; area += a[0] * b[1] - b[0] * a[1]; }
  if ((area < 0) !== !!o.inside) profile = profile.slice().reverse();
  const pts = profile.map(p => new THREE.Vector2(Math.max(p[0], 0.0001), p[1]));
  const arc = o.arc ?? TAU, g = new THREE.LatheGeometry(pts, seg, o.arc ? -arc / 2 : 0, arc);
  if (o.flat) g.scale(1, 1, o.flat);
  return mesh(g, mat);
}
// Tapered limb hanging from the origin down -Y: radius r0 at the top, r1 at the bottom, rounded ends.
// o.bulge (extra radius, muscle) peaking at o.at (0..1 down the limb), o.fwd (push the bulge toward +Z: biceps; -Z: calf),
// o.flat (z squash), o.seg, o.capTop/capBot = false.
export function taper(len, r0, r1, mat, o = {}) {
  const pts = [], n = o.rings ?? 6, b = o.bulge ?? 0, pk = o.at ?? 0.35;
  if (o.capBot !== false) for (let i = 0; i < 3; i++) { const a = (i / 3) * PI / 2; pts.push([r1 * Math.sin(a), -len - r1 * Math.cos(a) * 0.8]); }
  for (let i = n; i >= 0; i--) {
    const k = i / n, w = k < pk ? k / pk : (1 - k) / (1 - pk);
    pts.push([lerp(r0, r1, k) + b * Math.sin(sat(w) * PI / 2) ** 2, -len * k]);
  }
  if (o.capTop !== false) for (let i = 1; i <= 3; i++) { const a = (i / 3) * PI / 2; pts.push([r0 * Math.cos(a), r0 * Math.sin(a) * 0.8]); }
  const m = lathe(pts, mat, o.seg ?? 10, { flat: o.flat });
  if (o.fwd) { const ps = m.geometry.attributes.position; for (let i = 0; i < ps.count; i++) { const k = sat(-ps.getY(i) / len), w = k < pk ? k / pk : (1 - k) / (1 - pk); ps.setZ(i, ps.getZ(i) + o.fwd * Math.sin(sat(w) * PI / 2) ** 2); } }
  return m;
}
// Organic blob with smooth normals: an ellipsoid (rx, ry, rz) you can sculpt.
// o.detail 1..4 (80, 320, 1280, 5120 triangles; default 2), o.deform(p, u) edits the point p in place (u = direction on
// the unit sphere), o.paint(c, p, u) edits the vertex colour c in place (starts as the material colour),
// o.keep(p, u) -> false marks a point for removal (a triangle goes when all three of its points are marked).
const icoCache = [];
function ico(detail) {
  if (!icoCache[detail]) { let g = new THREE.IcosahedronGeometry(1, detail === 1 ? 1 : detail === 2 ? 3 : detail === 3 ? 7 : 15); g.deleteAttribute('uv'); g.deleteAttribute('normal'); icoCache[detail] = THREE.mergeVertices(g, 1e-4); }
  return icoCache[detail].clone();
}
export function blob(rx, ry, rz, mat, o = {}) {
  const g = ico(o.detail ?? 2), pos = g.attributes.position, n = pos.count;
  let col = null; const p = mat.userData.paint, c = new THREE.Color();
  if (o.paint && p) col = new Float32Array(n * 3);
  const keep = o.keep ? new Uint8Array(n) : null;
  for (let i = 0; i < n; i++) {
    _u.fromBufferAttribute(pos, i); _v.set(_u.x * rx, _u.y * ry, _u.z * rz);
    if (o.deform) o.deform(_v, _u);
    pos.setXYZ(i, _v.x, _v.y, _v.z);
    if (col) { c.copy(p.c); o.paint(c, _v, _u); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    if (keep) keep[i] = o.keep(_v, _u) ? 1 : 0;
  }
  if (keep) { const a = g.index.array, out = []; for (let i = 0; i < a.length; i += 3) if (keep[a[i]] || keep[a[i + 1]] || keep[a[i + 2]]) out.push(a[i], a[i + 1], a[i + 2]); g.setIndex(out); }
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return mesh(g, mat);
}
export function ball(r, mat, detail = 1) { return blob(r, r, r, mat, { detail }); }
// Spike: a cone with its base at the origin pointing +Y.
export function spike(r, len, mat, seg = 6) { const g = new THREE.ConeGeometry(r, len, seg, 1); g.translate(0, len / 2, 0); return mesh(g, mat); }
// Curved armour plate wrapping a limb or body of radius r, height h, covering `arc` radians centred on +Z, centred on y = 0.
// o.bulge (0..0.5 barrel), o.thick, o.top / o.bot (radius multipliers to flare or taper), o.flat (z squash), o.seg.
export function plate(r, h, arc, mat, o = {}) {
  const t = o.thick ?? r * 0.08, n = 5, pts = [], top = o.top ?? 1, bot = o.bot ?? 1, b = o.bulge ?? 0.12;
  pts.push([r * bot - t, -h / 2]);
  for (let i = 0; i <= n; i++) { const k = i / n; pts.push([r * lerp(bot, top, k) * (1 + b * Math.sin(k * PI)), -h / 2 + h * k]); }
  pts.push([r * top - t, h / 2]);
  return lathe(pts, mat, o.seg ?? Math.max(4, Math.round(arc * 3)), { arc, flat: o.flat });
}
// Strap or band: a ring of radius r, width w around the Y axis (belts, limb wraps, barrel hoops). o.thick, o.flat (z squash).
export function strap(r, w, mat, o = {}) {
  const t = o.thick ?? Math.max(0.008, r * 0.07);
  return lathe([[r - t * 0.5, -w / 2], [r + t, -w / 2], [r + t, w / 2], [r - t * 0.5, w / 2]], mat, o.seg ?? 12, { flat: o.flat });
}
// Rivets: n studs on a ring of radius r around Y (o.arc to cover only part, centred on +Z; o.y height). One mesh.
export function rivets(n, r, size, mat, o = {}) {
  const arc = o.arc ?? TAU, list = [];
  for (let i = 0; i < n; i++) {
    const a = o.arc ? -arc / 2 + arc * (n === 1 ? 0.5 : i / (n - 1)) : (i / n) * TAU;
    const g = new THREE.IcosahedronGeometry(size, 0); g.deleteAttribute('uv'); g.scale(1, 1, 1); g.translate(Math.sin(a) * r, o.y ?? 0, Math.cos(a) * r * (o.flat ?? 1)); list.push(g);
  }
  return mesh(THREE.mergeGeometries(list, false), mat);
}
// A row of studs along a line from a to b ([x, y, z] each).
export function studs(n, a, b, size, mat) {
  const list = [];
  for (let i = 0; i < n; i++) { const k = n === 1 ? 0.5 : i / (n - 1); const g = new THREE.IcosahedronGeometry(size, 0); g.deleteAttribute('uv'); g.translate(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)); list.push(g); }
  return mesh(THREE.mergeGeometries(list, false), mat);
}
// Rope or tube through points [[x, y, z], ...]; r thickness. Smooth curve.
export function rope(points, r, mat, seg = 5) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])));
  return mesh(new THREE.TubeGeometry(curve, Math.max(2, (points.length - 1) * 4), r, seg, false), mat);
}
// Chain of links through points (or pass a number for a straight chain hanging that far down -Y). size = link radius. One mesh.
export function chain(points, size, mat) {
  if (typeof points === 'number') points = [[0, 0, 0], [0, -points, 0]];
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])));
  const n = Math.max(2, Math.round(curve.getLength() / (size * 1.5))), list = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4(), tw = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n, p = curve.getPointAt(k), t = curve.getTangentAt(k);
    const g = new THREE.TorusGeometry(size, size * 0.32, 4, 7); g.deleteAttribute('uv'); g.scale(0.72, 1.15, 1);
    q.setFromUnitVectors(up, t); tw.setFromAxisAngle(up, (i & 1) * PI / 2); q.multiply(tw);
    g.applyMatrix4(m.compose(p, q, new THREE.Vector3(1, 1, 1))); list.push(g);
  }
  return mesh(THREE.mergeGeometries(list, false), mat);
}
// Cloth strip hanging from the origin down -Y (a static one; use actor.cloth() for strips that swing).
// o.taper (bottom width multiplier), o.ragged (0..1 torn hem), o.wave (z ripple), o.segs, o.thick, o.seed.
export function strip(w, len, mat, o = {}) {
  const segs = o.segs ?? 4, cols = 3, g = new THREE.BoxGeometry(w, len, o.thick ?? 0.012, cols, segs, 1), pos = g.attributes.position, r = rng(o.seed ?? 7);
  const hem = []; for (let i = 0; i <= cols; i++) hem.push(r());
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i) - len / 2, z = pos.getZ(i); const k = -y / len, col = Math.round((x / w + 0.5) * cols);
    x *= lerp(1, o.taper ?? 1, k);
    if (k > 0.99 && o.ragged) y += hem[col] * o.ragged * len * 0.3;
    z += Math.sin(k * 5 + col) * (o.wave ?? 0.006) * k;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return mesh(g, mat);
}
// Skin a stack of cross-sections into a solid. rings = [[[x, y, z], ...], ...], every ring the same length, going round the
// same way. o.flat = true gives hard facets (blades, plates); otherwise smooth. Ends are capped.
export function loft(rings, mat, o = {}) {
  const n = rings[0].length, pos = [], idx = [];
  for (const ring of rings) for (const p of ring) pos.push(p[0], p[1], p[2]);
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + (i + 1) % n, c = a + n, d = b + n; idx.push(a, b, d, a, d, c);
  }
  const cap = (r, flip) => { const base = pos.length / 3; let cx = 0, cy = 0, cz = 0; for (const p of rings[r]) { cx += p[0]; cy += p[1]; cz += p[2]; } pos.push(cx / n, cy / n, cz / n);
    for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; if (flip) idx.push(base, b, a); else idx.push(base, a, b); } };
  cap(0, true); cap(rings.length - 1, false);
  let vol = 0;                                                       // make sure it faces outward whichever way the rings ran
  for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]); }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t; }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  if (o.flat) g = g.toNonIndexed();
  g.computeVertexNormals();
  return mesh(g, mat);
}
// Blade along +Y from the origin, cutting edge toward +Z. w = width (z), t = thickness (x).
// o.tip (0..1 fraction of the length that tapers to the point, default 0.25), o.single = true for a one-edged chopper with
// a thick spine at -Z, o.belly (widening toward the end, cleavers), o.curve (sweep toward -Z, sabres), o.notch (ragged edge).
export function blade(len, w, t, mat, o = {}) {
  const rings = [], n = 6, tip = o.tip ?? 0.25, r = rng(o.seed ?? 3);
  for (let i = 0; i <= n; i++) {
    const k = i / n, y = len * k, tk = k > 1 - tip ? Math.max(0.02, (1 - k) / tip) : 1;
    const ww = w * (1 + (o.belly ?? 0) * k) * (o.single ? lerp(1, tk, 0.75) : tk), zc = -(o.curve ?? 0) * k * k * len;
    const zb = o.single ? -w / 2 : -ww / 2, zf = (o.single ? -w / 2 + ww : ww / 2) - (o.notch && i > 0 && i < n ? r() * o.notch * w : 0);
    const tt = t * lerp(1, tk, 0.5);
    rings.push(o.single
      ? [[-tt / 2, y, zb + zc], [tt / 2, y, zb + zc], [tt / 2, y, lerp(zb, zf, 0.55) + zc], [0, y, zf + zc], [-tt / 2, y, lerp(zb, zf, 0.55) + zc]]
      : [[0, y, zb + zc], [tt / 2, y, zc], [0, y, zf + zc], [-tt / 2, y, zc]]);
  }
  return loft(rings, mat, { flat: true });
}

// =====================================================================================================================
// 5. Rig: named joints, two-bone IK, poses and keyframed moves
// =====================================================================================================================
// Conventions: an actor faces +Z, Y is up, so ITS LEFT IS +X and its right is -X. Limbs hang down -Y from their joint.
// Pitch + = bend forward, yaw + = turn to its left, roll + = lean to its right.
export class Rig {
  constructor(root) {
    this.root = root || new THREE.Group(); this.j = {};
    if (root) root.traverse(o => { if (o.userData.joint && o.name) this.j[o.name] = o; });   // re-bind a cloned tree by name
  }
  // A named joint (a Group) under a parent joint (name or object; default the root) at a local position.
  joint(name, parent, x = 0, y = 0, z = 0) {
    const g = new THREE.Group(); g.name = name; g.userData.joint = true; g.position.set(x, y, z);
    (typeof parent === 'string' ? this.j[parent] : parent || this.root).add(g); this.j[name] = g; return g;
  }
  // Attach a mesh or group to a joint, placed like at(). Returns the object.
  add(joint, o, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    (typeof joint === 'string' ? this.j[joint] : joint).add(at(o, x, y, z, rx, ry, rz, s)); return o;
  }
}

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _e = new THREE.Euler(), _mb = new THREE.Matrix4(), _mi = new THREE.Matrix4();
const XAXIS = new THREE.Vector3(1, 0, 0);
// Two-bone IK. `upper` and `lower` are joints whose bones hang down -Y (lengths a and b). Points the chain at target t
// (in the space of upper's parent) and bends the middle joint toward the pole direction. Returns the bend angle.
export function solveLimb(upper, lower, a, b, tx, ty, tz, px, py, pz) {
  let dx = tx - upper.position.x, dy = ty - upper.position.y, dz = tz - upper.position.z, L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5;
  const inv = 1 / L; L = clamp(L, Math.abs(a - b) + 0.01, (a + b) * 0.998);
  _y.set(-dx * inv, -dy * inv, -dz * inv);
  _z.set(px, py, pz); _z.addScaledVector(_y, -_z.dot(_y));
  if (_z.lengthSq() < 1e-8) { _z.set(0, 0, 1).addScaledVector(_y, -_y.z); if (_z.lengthSq() < 1e-8) _z.set(1, 0, 0); }
  _z.normalize(); _x.crossVectors(_y, _z);
  upper.quaternion.setFromRotationMatrix(_mb.makeBasis(_x, _y, _z));
  const alpha = Math.acos(clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1)), bend = PI - Math.acos(clamp((a * a + b * b - L * L) / (2 * a * b), -1, 1));
  upper.quaternion.multiply(_q.setFromAxisAngle(XAXIS, -alpha));
  lower.rotation.set(bend, 0, 0);
  return bend;
}

// ---- The humanoid pose: plain numbers, radians and paces. update() fills one of these each frame; onPose can edit it.
const SIDES = ['L', 'R'];
export const POSE_KEYS = ['rootX', 'rootY', 'rootZ', 'rootPitch', 'rootYaw', 'rootRoll',   // whole body about the feet (falls, spawn, knock-back)
  'bx', 'by', 'bz', 'hPitch', 'hYaw', 'hRoll',                                    // hips: offset from standing, pelvis turn
  'sPitch', 'sYaw', 'sRoll', 'cPitch', 'cYaw', 'cRoll',                           // lower spine, chest
  'nPitch', 'nYaw', 'nRoll', 'jaw', 'blink', 'brow', 'eyeX', 'eyeY',              // head (neck + skull), face (brow -1 angry .. 1 raised)
  'shL', 'shR',                                                                   // shoulder shrug
  'aSwL', 'aOutL', 'aTwL', 'elL', 'wPitchL', 'wYawL', 'wRollL',                   // arm: swing fwd, lift out, twist, elbow bend, wrist
  'aSwR', 'aOutR', 'aTwR', 'elR', 'wPitchR', 'wYawR', 'wRollR',
  'fxL', 'fyL', 'fzL', 'fPitchL', 'fYawL', 'fxR', 'fyR', 'fzR', 'fPitchR', 'fYawR',   // foot targets from the stance spot: out, up, forward; toe-down, toe-out
  'kneeOut', 'draw', 'tail'];                                                      // knees apart, bow draw 0..1, spare channel
export function newPose() { const P = {}; for (const k of POSE_KEYS) P[k] = 0; return P; }
export function zeroPose(P) { for (let i = 0; i < POSE_KEYS.length; i++) P[POSE_KEYS[i]] = 0; return P; }
export function blendPose(P, Q, w) { for (let i = 0; i < POSE_KEYS.length; i++) { const k = POSE_KEYS[i]; P[k] += (Q[k] - P[k]) * w; } return P; }
const FLIP = { rootX: 1, rootYaw: 1, rootRoll: 1, bx: 1, hYaw: 1, hRoll: 1, sYaw: 1, sRoll: 1, cYaw: 1, cRoll: 1, nYaw: 1, nRoll: 1, eyeX: 1 };
const swapSide = k => (k.endsWith('L') ? k.slice(0, -1) + 'R' : k.endsWith('R') ? k.slice(0, -1) + 'L' : k);

// ---- Keyframed moves. move([[phase, ease, { channel: value, ... }], ...]).
// Phase runs 0..1 over the wind-up (the blow LANDS at 1) and 1..2 over follow-through and recovery; the pose starts from and
// returns to whatever the fighter was doing. A channel keeps its last value until the final return. Ease names: EASE.
export function move(keys, end = 2) {
  const chans = []; for (const k of keys) for (const c in k[2]) if (!chans.includes(c)) chans.push(c);
  const last = {}, v = keys.map(k => chans.map(c => (c in k[2] ? (last[c] = k[2][c]) : c in last ? last[c] : NaN)));
  return { chans, p: keys.map(k => k[0]), e: keys.map(k => EASE[k[1]] || EASE.io), v, end, keys };
}
export function mirrorMove(m) {
  return move(m.keys.map(k => { const o = {}; for (const c in k[2]) o[swapSide(c)] = FLIP[c] ? -k[2][c] : k[2][c]; return [k[0], k[1], o]; }), m.end);
}
// Write move m at phase p (0..m.end) into pose P, on top of what P already holds. w scales the effect (default 1).
export function playMove(m, p, P, w = 1) {
  const n = m.p.length; if (p <= 0 || p >= m.end || !n) return;
  let i = 0; while (i < n && m.p[i] < p) i++;                      // i = the key we are heading for (n = returning home)
  const p0 = i ? m.p[i - 1] : 0, p1 = i < n ? m.p[i] : m.end, k = (i < n ? m.e[i] : EASE.io)((p - p0) / (p1 - p0 || 1));
  const va = i ? m.v[i - 1] : null, vb = i < n ? m.v[i] : null;
  for (let c = 0; c < m.chans.length; c++) {
    const ch = m.chans[c], base = P[ch]; let a = va ? va[c] : base, b = vb ? vb[c] : base;
    if (a !== a) a = base; if (b !== b) b = base;
    P[ch] = base + (a + (b - a) * k - base) * w;
  }
}

// ---- How a hand carries its weapon when nothing is happening: [swing, out, twist, elbow, wristPitch, wristYaw, wristRoll, armSwingAmount]
export const HOLDS = {
  side: [0.04, 0.16, 0, 0.3, 0, 0, 0, 1],            // empty hand or light blade at the thigh
  low: [-0.12, 0.2, 0.1, 0.4, 0.6, 0, 0, 0.5],      // heavy thing hanging, head near the ground
  ready: [0.3, 0.22, -0.15, 1.4, 0.3, 0, 0, 0.3],  // blade up in front of the chest
  high: [0.9, 0.5, 0.1, 1.9, 0, 0, 0, 0.15],      // cocked by the ear, eager
  shoulder: [0.55, 0.28, 0.25, 2.35, 0.55, 0, 0, 0.1],   // haft resting on the shoulder
  shield: [0.5, -0.02, -0.95, 1.55, 0, 0, 0, 0.08],  // forearm across the body
  guard: [0.75, 0.2, -0.5, 1.9, 0, 0, 0, 0.2],       // fist up by the chin
  claw: [0.55, 0.4, -0.2, 1.25, -0.5, 0, 0, 0.6],    // hands out front, feral
  port: [0.42, 0.1, -0.55, 1.5, -0.35, 0, 0, 0.1],   // two-hander held across the body (use with twoHand)
  staff: [0.3, 0.3, 0, 0.9, -0.35, 0, 0, 0.25],     // staff upright like a walking stick
  bow: [0.2, 0.22, 0, 0.55, -0.2, 0, 0, 0.5],        // bow at the side
  aim: [0.6, 0.1, -0.3, 1.35, -0.05, 0, 0, 0.1],     // crossbow at the hip, pointing forward
};

// ---- How a body walks. Numbers scale the standard cycle; makeHumanoid({ gait: 'brute' }) or pass your own object.
export const GAITS = {
  soldier: { stride: 1, bob: 1, sway: 1, hip: 1, arm: 1, lean: 0.05, crouch: 0.02, stance: 1, kneeOut: 0.1, lift: 1, toeOut: 0.2, stagger: 0.06, idleSway: 1, twitch: 0, run: 1 },
  brute: { stride: 0.92, bob: 1.5, sway: 2, hip: 1.4, arm: 0.8, lean: 0.1, crouch: 0.06, stance: 1.55, kneeOut: 0.4, lift: 0.9, toeOut: 0.4, stagger: 0.1, idleSway: 1.5, twitch: 0, run: 1, armOut: 0.2 },
  sneak: { stride: 1.1, bob: 0.6, sway: 0.7, hip: 1.2, arm: 0.45, lean: 0.22, crouch: 0.07, stance: 0.95, kneeOut: 0.3, lift: 1.25, toeOut: 0.25, stagger: 0.16, idleSway: 0.7, twitch: 0.5, run: 1 },
  feral: { stride: 0.9, bob: 1.6, sway: 1.5, hip: 1.5, arm: 1.3, lean: 0.36, crouch: 0.1, stance: 1.35, kneeOut: 0.5, lift: 1.4, toeOut: 0.3, stagger: 0.12, idleSway: 1.2, twitch: 1, run: 1.15 },
  shamble: { stride: 0.72, bob: 0.8, sway: 2.3, hip: 0.6, arm: 0.3, lean: 0.16, crouch: 0.07, stance: 1.1, kneeOut: 0.15, lift: 0.55, toeOut: 0.1, stagger: 0.1, idleSway: 2, twitch: 0.3, run: 0.8, limp: 0.5 },
  strut: { stride: 1.05, bob: 1.1, sway: 1.3, hip: 1.6, arm: 1.4, lean: -0.04, crouch: 0.02, stance: 1.1, kneeOut: 0.15, lift: 1.1, toeOut: 0.3, stagger: 0.08, idleSway: 1, twitch: 0, run: 1 },
};

// ---- Attacks. Right hand is the weapon hand; makeHumanoid({ lefty: true }) mirrors them. Each: { m: move, ... }.
const A = (keys, extra) => Object.assign({ m: move(keys) }, extra);
export const ATTACKS = {
  // Overhead chop with a one-hand weapon: rear back and roar, bring it down through the target, wrench it out.
  chop: A([
    [0.55, 'out', { aSwR: 2.75, aOutR: 0.35, aTwR: 0.1, elR: 1.55, wPitchR: -0.7, cPitch: -0.28, cYaw: -0.4, sPitch: -0.1, sYaw: -0.15, hYaw: -0.12, by: -0.03, bz: -0.07, aSwL: 0.7, aOutL: 0.45, elL: 0.9, nPitch: -0.12, jaw: 0.55, brow: -1, fzR: -0.1, fzL: 0.06 }],
    [1.0, 'in', { aSwR: 0.75, aOutR: 0.02, aTwR: -0.1, elR: 0.2, wPitchR: 0.95, cPitch: 0.42, cYaw: 0.42, sPitch: 0.28, sYaw: 0.15, hYaw: 0.1, by: -0.1, bz: 0.16, aSwL: -0.55, aOutL: 0.5, elL: 0.6, nPitch: 0.05, jaw: 0.2, fzL: 0.14 }],
    [1.22, 'out', { aSwR: 0.38, elR: 0.15, wPitchR: 1.1, cPitch: 0.55, cYaw: 0.52, sPitch: 0.34, by: -0.14, bz: 0.19, aSwL: -0.7 }],
    [1.5, 'io', { aSwR: 0.45, elR: 0.5, wPitchR: 0.7, cPitch: 0.3, cYaw: 0.3, sPitch: 0.2, by: -0.08, bz: 0.1, aSwL: -0.2, jaw: 0, brow: -0.6 }],
  ]),
  // Side slash, right to left, hips leading the shoulders.
  slash: A([
    [0.55, 'out', { aSwR: 1.15, aOutR: 1.45, aTwR: 0.3, elR: 1.1, wPitchR: 0.1, wYawR: 0.5, cYaw: -0.6, sYaw: -0.25, hYaw: -0.15, cRoll: -0.1, by: -0.05, bz: -0.05, aSwL: 0.6, aOutL: 0.3, elL: 1.1, nYaw: 0.5, jaw: 0.4, brow: -1, fzR: -0.08 }],
    [1.0, 'in', { aSwR: 1.3, aOutR: -0.15, aTwR: -0.2, elR: 0.22, wPitchR: 1.05, wYawR: 0, cYaw: 0.45, sYaw: 0.25, hYaw: 0.15, cRoll: 0.08, cPitch: 0.15, by: -0.09, bz: 0.14, aSwL: -0.3, aOutL: 0.7, elL: 0.8, nYaw: -0.25, fzL: 0.1 }],
    [1.22, 'out', { aOutR: -0.75, aSwR: 1.15, elR: 0.5, cYaw: 0.7, sYaw: 0.35, wYawR: -0.4, wPitchR: 0.9, nYaw: -0.45, by: -0.1 }],
    [1.55, 'io', { aOutR: -0.3, aSwR: 0.8, elR: 0.9, wPitchR: 0.5, wYawR: 0, cYaw: 0.4, sYaw: 0.2, hYaw: 0.1, cRoll: 0, cPitch: 0.05, by: -0.05, bz: 0.06, nYaw: -0.15, jaw: 0, brow: -0.5 }],
  ]),
  // Thrust: elbow back, then the whole body drives the point in. Spears, daggers, swords.
  thrust: A([
    [0.6, 'out', { aSwR: -0.75, aOutR: 0.35, elR: 1.9, wPitchR: 1.1, aTwR: -0.1, cYaw: -0.5, sYaw: -0.2, cPitch: 0.1, by: -0.07, bz: -0.1, aSwL: 0.9, aOutL: 0.2, elL: 0.7, nYaw: 0.45, brow: -1, fzR: -0.12 }],
    [1.0, 'in', { aSwR: 2.12, aOutR: 0.05, elR: 0.06, wPitchR: 1.5, cYaw: 0.38, sYaw: 0.18, hYaw: 0.1, cPitch: 0.24, sPitch: 0.18, by: -0.12, bz: 0.26, aSwL: -0.6, aOutL: 0.4, elL: 0.5, nYaw: -0.35, jaw: 0.4, fzL: 0.22 }],
    [1.18, 'out', { aSwR: 2.1, elR: 0.02, cYaw: 0.45, cPitch: 0.28, bz: 0.3, by: -0.14 }],
    [1.5, 'io', { aSwR: 0.5, elR: 1.3, wPitchR: 0.6, cYaw: 0.15, sYaw: 0.05, hYaw: 0, cPitch: 0.1, sPitch: 0.08, by: -0.05, bz: 0.08, aSwL: 0, nYaw: 0, jaw: 0, fzL: 0.08 }],
  ]),
  // Two-hand overhead smash: up on the toes, then everything comes down and the knees take it.
  smash: A([
    [0.6, 'out', { aSwR: 2.85, aOutR: 0.15, elR: 1.25, wPitchR: -0.75, aSwL: 2.85, aOutL: 0.15, elL: 1.25, wPitchL: -0.75, cPitch: -0.42, sPitch: -0.2, by: 0.035, bz: -0.06, nPitch: -0.1, jaw: 0.7, brow: -1, fPitchL: 0.25, fPitchR: 0.25 }],
    [1.0, 'in', { aSwR: 1.2, aOutR: 0.05, elR: 0.15, wPitchR: 0.85, aSwL: 1.2, aOutL: 0.05, elL: 0.15, wPitchL: 0.85, cPitch: 0.4, sPitch: 0.28, by: -0.2, bz: 0.14, nPitch: -0.25, jaw: 0.3, fPitchL: 0, fPitchR: 0, kneeOut: 0.25 }],
    [1.15, 'out', { aSwR: 1.05, wPitchR: 1.0, aSwL: 1.05, wPitchL: 1.0, cPitch: 0.48, sPitch: 0.33, by: -0.25, bz: 0.16 }],
    [1.4, 'io', { by: -0.22, cPitch: 0.42, sPitch: 0.3, aSwR: 1.1, aSwL: 1.1 }],
    [1.75, 'io', { aSwR: 0.9, elR: 0.9, aSwL: 0.9, elL: 0.9, wPitchR: 0, wPitchL: 0, cPitch: 0.15, sPitch: 0.1, by: -0.06, bz: 0.05, jaw: 0, nPitch: 0, kneeOut: 0 }],
  ]),
  // Dual stab: both blades pulled back to the ribs, then punched in low, one a beat after the other.
  dual: A([
    [0.55, 'out', { aSwR: -0.7, aOutR: 0.45, elR: 1.9, wPitchR: 1.0, aSwL: -0.5, aOutL: 0.45, elL: 1.8, wPitchL: 1.0, cPitch: -0.12, sPitch: 0.15, cYaw: -0.25, by: -0.1, bz: -0.08, jaw: 0.6, brow: -1, nPitch: -0.2 }],
    [0.9, 'in', { aSwR: 1.5, aOutR: -0.1, elR: 0.15, wPitchR: 1.3, cYaw: 0.4, cPitch: 0.12, bz: 0.18, by: -0.13, aSwL: -0.2, elL: 1.6 }],
    [1.1, 'in', { aSwL: 1.5, aOutL: -0.1, elL: 0.15, wPitchL: 1.3, cYaw: -0.3, cPitch: 0.16, sPitch: 0.1, bz: 0.24, aSwR: 1.2, elR: 0.5, jaw: 0.3 }],
    [1.3, 'out', { aSwL: 1.3, aSwR: 1.2, elL: 0.3, elR: 0.4, cYaw: 0, cPitch: 0.2, wPitchL: 1.2, wPitchR: 1.2, by: -0.15 }],
    [1.6, 'io', { aSwR: 0.4, aSwL: 0.4, elR: 1.2, elL: 1.2, cPitch: 0.15, sPitch: 0.1, by: -0.06, bz: 0.06, wPitchL: 0.5, wPitchR: 0.5, jaw: 0 }],
  ]),
  // Shield bash with the left arm: coil behind the shield, drive off the back foot.
  bash: A([
    [0.6, 'out', { aSwL: 0.3, aOutL: 0.1, aTwL: -1.1, elL: 2.0, cYaw: 0.6, sYaw: 0.25, cPitch: 0.18, sPitch: 0.1, by: -0.1, bz: -0.1, nYaw: -0.45, brow: -1, aSwR: -0.4, fzL: -0.1 }],
    [1.0, 'in', { aSwL: 1.2, aOutL: 0.05, aTwL: -0.9, elL: 0.95, cYaw: -0.55, sYaw: -0.3, hYaw: -0.2, cPitch: 0.3, sPitch: 0.2, by: -0.12, bz: 0.3, nYaw: 0.3, jaw: 0.4, aSwR: -0.7, fzR: 0.2 }],
    [1.2, 'out', { aSwL: 1.3, elL: 0.75, cYaw: -0.65, bz: 0.34 }],
    [1.55, 'io', { aSwL: 0.6, elL: 1.5, cYaw: -0.1, sYaw: 0, hYaw: 0, cPitch: 0.1, sPitch: 0.05, by: -0.05, bz: 0.08, nYaw: 0, jaw: 0, aSwR: 0, fzR: 0.08 }],
  ]),
  // Bow (held in the left hand): raise, draw to the cheek, hold a breath, loose. `draw` drives the string.
  bow: A([
    [0.3, 'out', { aSwL: 1.45, aOutL: 0.25, aTwL: 0, elL: 0.12, wPitchL: 0.05, aSwR: 1.4, aOutR: -0.25, elR: 0.75, aTwR: -0.6, cYaw: -0.75, sYaw: -0.3, hYaw: -0.2, nYaw: 0.95, cRoll: 0.05, draw: 0.05, brow: -0.6 }],
    [0.85, 'out', { aSwL: 1.5, aOutL: 0.3, elL: 0.04, aSwR: 1.5, aOutR: 0.55, elR: 2.35, aTwR: -0.3, cYaw: -0.95, sYaw: -0.38, nYaw: 1.15, cPitch: -0.08, draw: 1, brow: -1 }],
    [1.0, 'lin', { draw: 1 }],
    [1.07, 'out', { draw: 0, aOutR: 1.0, elR: 1.9, aSwR: 1.45, wPitchL: 0.3, aSwL: 1.42, cYaw: -1.0 }],
    [1.4, 'io', { aSwL: 1.3, wPitchL: 0.1, aSwR: 1.2, aOutR: 0.8, elR: 1.6 }],
  ], { ranged: true }),
  // Crossbow (right hand, left hand supports): up to the shoulder, squeeze, recoil.
  crossbow: A([
    [0.6, 'out', { aSwR: 1.1, aOutR: 0.05, aTwR: -0.25, elR: 0.47, wPitchR: 0, aSwL: 1.2, aOutL: -0.3, aTwL: -0.5, elL: 0.75, cYaw: -0.3, sPitch: 0.1, cPitch: 0.05, nYaw: 0.25, nRoll: 0.12, brow: -1, by: -0.04 }],
    [1.0, 'lin', { aSwR: 1.1 }],
    [1.06, 'out', { aSwR: 1.2, elR: 0.6, wPitchR: -0.25, cPitch: -0.1, sPitch: 0.02, bz: -0.04, nPitch: -0.08 }],
    [1.4, 'io', { aSwR: 1.1, elR: 0.5, wPitchR: 0, cPitch: 0.05, bz: 0 }],
  ], { ranged: true }),
  // Throw (jar, axe, skull): wind up behind the ear, whip through, hand ends empty and low.
  throw: A([
    [0.6, 'out', { aSwR: 2.3, aOutR: 0.7, aTwR: 0.3, elR: 1.9, wPitchR: -0.6, cYaw: -0.7, sYaw: -0.3, cPitch: -0.2, by: -0.04, bz: -0.1, aSwL: 1.1, aOutL: 0.2, elL: 0.4, nYaw: 0.4, brow: -1, fzR: -0.12 }],
    [1.0, 'in', { aSwR: 1.35, aOutR: 0.1, elR: 0.25, wPitchR: 0.5, cYaw: 0.55, sYaw: 0.3, cPitch: 0.35, sPitch: 0.2, by: -0.1, bz: 0.18, aSwL: -0.5, elL: 0.8, nYaw: -0.2, jaw: 0.35, fzL: 0.16 }],
    [1.25, 'out', { aSwR: 0.3, aOutR: -0.25, elR: 0.3, wPitchR: 0.8, cYaw: 0.8, cPitch: 0.5, by: -0.13, bz: 0.22 }],
    [1.6, 'io', { aSwR: 0.2, aOutR: 0.1, elR: 0.5, wPitchR: 0.2, cYaw: 0.2, sYaw: 0.1, cPitch: 0.1, sPitch: 0.05, by: -0.04, bz: 0.06, nYaw: 0, jaw: 0, aSwL: 0 }],
  ], { ranged: true }),
  // Staff cast: staff hauled up and back, free hand clawing at the air, then both shoved at the enemy.
  cast: A([
    [0.6, 'out', { aSwR: 2.1, aOutR: 0.5, elR: 0.7, wPitchR: -0.9, aSwL: 1.0, aOutL: 0.9, elL: 1.3, aTwL: 0.4, cPitch: -0.3, sPitch: -0.12, cYaw: -0.25, by: 0.02, nPitch: -0.25, jaw: 0.7, brow: 1 }],
    [1.0, 'in', { aSwR: 1.3, aOutR: 0.1, elR: 0.25, wPitchR: 0.8, aSwL: 1.4, aOutL: 0.15, elL: 0.2, cPitch: 0.3, sPitch: 0.18, cYaw: 0.2, by: -0.08, bz: 0.12, nPitch: 0.05, jaw: 0.9, brow: -1 }],
    [1.25, 'out', { aSwR: 1.2, wPitchR: 0.95, aSwL: 1.5, cPitch: 0.36, bz: 0.14 }],
    [1.6, 'io', { aSwR: 0.6, elR: 0.9, wPitchR: 0, aSwL: 0.5, elL: 0.6, aOutL: 0.3, cPitch: 0.08, sPitch: 0.04, cYaw: 0, by: -0.02, bz: 0.03, jaw: 0, brow: 0 }],
  ], { ranged: true }),
  // Claw: a fast raking swipe with the bare right hand, body thrown after it.
  claw: A([
    [0.5, 'out', { aSwR: 1.9, aOutR: 1.0, elR: 1.4, cYaw: -0.55, sYaw: -0.2, cPitch: -0.1, by: -0.08, aSwL: 0.8, elL: 1.2, jaw: 0.8, brow: -1, nPitch: -0.15 }],
    [1.0, 'in', { aSwR: 1.0, aOutR: -0.35, elR: 0.5, wPitchR: 0.7, cYaw: 0.6, sYaw: 0.3, cPitch: 0.45, sPitch: 0.3, by: -0.14, bz: 0.2, aSwL: -0.4, jaw: 0.4, fzL: 0.15 }],
    [1.25, 'out', { aSwR: 0.5, aOutR: -0.6, cYaw: 0.8, cPitch: 0.5 }],
    [1.6, 'io', { aSwR: 0.5, aOutR: 0.3, elR: 1.2, wPitchR: 0, cYaw: 0.1, sYaw: 0, cPitch: 0.15, sPitch: 0.1, by: -0.05, bz: 0.05, aSwL: 0.4, jaw: 0, fzL: 0.05 }],
  ]),
  // Head-first bite or butt, for things without patience for weapons.
  bite: A([
    [0.55, 'out', { cPitch: -0.3, sPitch: -0.15, nPitch: -0.45, jaw: 1.0, by: -0.1, bz: -0.1, aSwL: -0.6, aSwR: -0.6, aOutL: 0.6, aOutR: 0.6, brow: -1 }],
    [1.0, 'in', { cPitch: 0.55, sPitch: 0.4, nPitch: 0.1, jaw: 0.05, by: -0.16, bz: 0.3, aSwL: 0.9, aSwR: 0.9, elL: 0.8, elR: 0.8, fzL: 0.2 }],
    [1.2, 'out', { cPitch: 0.6, nRoll: 0.35, nYaw: 0.3, jaw: 0 }],
    [1.35, 'io', { nRoll: -0.35, nYaw: -0.3 }],
    [1.65, 'io', { cPitch: 0.15, sPitch: 0.1, nRoll: 0, nYaw: 0, nPitch: 0, by: -0.05, bz: 0.06, aSwL: 0.3, aSwR: 0.3, fzL: 0.05 }],
  ]),
};
ATTACKS.punch = ATTACKS.thrust;

// =====================================================================================================================
// 6. Faces
// =====================================================================================================================
// buildHead(rig, headJoint, R, f): sculpt a head of radius R on a joint whose origin is the base of the skull.
// Adds joints jaw, eyeL, eyeR, lids, browL, browR (names prefixed with f.prefix for a second head).
// f: { skin: tone|hex, seed, eye: size 1, iris: hex, mad: 0..1 (small pupils, uneven eyes), glowEyes: hex,
//      jaw: width 1, chin: 0..1, brow: weight 1, nose: size 1, ears: size 1, teeth: count 8, bad: 0..1 (gaps, rot),
//      lips: true, tongue: false|true|'loll', hair: 'bald'|'crop'|'mohawk'|'topknot'|'wild'|'long', hairHex,
//      beard: 'none'|'stubble'|'full'|'braid'|'chops', scar: bool, patch: 'L'|'R', paint: 'none'|'band'|'half'|'jaw'|'skull', team,
//      detail: 'full'|'low' (low: eyes, lids and brows are static: for swarm fighters) }
// Returns { R, cy, cz (skull centre in head space), eyeY, eyeZ, eyeX, re } for placing helmets and the like.
export function buildHead(rig, head, R, f = {}) {
  const r = rng(f.seed ?? 1), pre = f.prefix || '', skin = MAT.skin(f.skin), sp = skin.userData.paint.c;
  const hairC = new THREE.Color(f.hairHex ?? 0x18120e), teamC = new THREE.Color(teamHex(f.team)).multiplyScalar(0.8), darkC = MAT.dark.userData.paint.c;
  const cy = R, cz = R * 0.12, jw = f.jaw ?? 1, low = f.detail === 'low', mad = f.mad ?? 0.5, chin = f.chin ?? 0.5, bw = f.brow ?? 1, grin = f.grin ?? 0.7;
  const ex = R * 0.35, ey = -R * 0.04, re = R * 0.135 * (f.eye ?? 1), ym = -R * 0.58, mw = R * 0.5 * jw;
  const hair = f.hair || 'bald', beard = f.beard || 'none', paint = f.paint || 'none', det = low ? 2 : 3;
  // The whole head as one sculpt (skull-centred): cranium, sockets under a brow shelf, cheekbones, a square jaw.
  const sculpt = (p, u) => {
    let x = u.x * 0.8 * R, y = u.y * R, z = u.z * 0.95 * R;
    if (y < 0) y *= 1.13;
    const t = sat(-y / (1.13 * R)), ax = Math.abs(x);
    x *= 1 + (jw - 0.9) * t;                                           // jaw width
    if (u.z < 0) z *= 1 - 0.38 * t; else { z *= 1 - 0.08 * u.z; z += R * 0.13 * sat((t - 0.25) / 0.5) * u.z; if (t > 0.62) z += chin * R * 0.15 * sat((t - 0.62) / 0.38) * u.z; }
    if (u.z > 0) {
      const d = Math.hypot(ax - ex, y - ey), sr = R * 0.3;
      if (d < sr) { const k = 1 - (d / sr) * (d / sr); z -= R * 0.15 * k * k; }
      const by = (y - (ey + R * 0.25)) / (R * 0.1); z += R * 0.1 * bw * Math.exp(-by * by) * sat(1.35 - ax / (R * 0.6));
      const cxx = (ax - R * 0.52) / (R * 0.2), cyy = (y - (ey - R * 0.3)) / (R * 0.15), c = Math.exp(-cxx * cxx - cyy * cyy); z += R * 0.05 * c; x += Math.sign(x) * R * 0.05 * c;
    }
    p.set(x, y, z); return p;
  };
  const lipU = x => (Math.abs(x) < mw ? ym + grin * R * (0.05 + 0.1 * Math.pow(Math.abs(x) / mw, 1.5)) : ym);    // corners curl up: a bad smile
  const lipL = x => (Math.abs(x) < mw ? ym - grin * R * 0.09 : ym);
  const tint = (c, p, u) => {
    const d = Math.hypot(Math.abs(p.x) - ex, p.y - ey);
    if (u.z > 0.2) c.multiplyScalar(lerp(0.5, 1, smooth(d / (R * 0.3))));                                        // shadowed sockets
    if (hair !== 'bald' && hair !== 'mohawk' && hair !== 'topknot') c.lerp(hairC, 0.92 * Math.max(smooth((p.y - R * 0.5 + Math.max(0, u.z) * R * 0.12) / (R * 0.22)), smooth((-u.z - 0.05) / 0.3) * smooth((p.y + R * 0.55) / (R * 0.25))));
    if (beard !== 'none' && p.y < -R * 0.3 && u.z > -0.3) c.lerp(hairC, (beard === 'stubble' ? 0.4 : 0.65) * smooth((-R * 0.3 - p.y) / (R * 0.15)));
    if (paint === 'band' && u.z > -0.3) c.lerp(teamC, 0.95 * (1 - smooth(Math.abs(p.y - ey - R * 0.03) / (R * 0.2))));
    if (paint === 'half' && u.z > -0.4) c.lerp(teamC, 0.92 * smooth(p.x / (R * 0.12)));
    if (paint === 'jaw' && u.z > -0.3) c.lerp(teamC, 0.92 * smooth((-R * 0.42 - p.y) / (R * 0.12)));
    if (paint === 'brow' && u.z > -0.3) c.lerp(teamC, 0.92 * smooth((p.y - R * 0.3) / (R * 0.12)));
    c.multiplyScalar(0.8 + 0.2 * sat(p.y / R + 1.05));                                                           // soft shade under the jaw
  };
  let floor = false;
  rig.add(head, blob(1, 1, 1, skin, { detail: det,
    deform(p, u) { sculpt(p, u); floor = false; if (u.z > -0.22) { const l = lipU(p.x); if (p.y < l) { p.y = l; p.x *= 0.96; p.z *= 0.96; floor = true; } } },
    paint(c, p, u) { if (floor) c.copy(darkC); else tint(c, p, u); },
    keep() { return !floor; } }), 0, cy, cz);
  // the mouth behind the teeth
  rig.add(head, blob(mw * 1.02, R * 0.2, R * 0.42, MAT.dark, { detail: 1 }), 0, cy + ym + R * 0.05, cz + R * 0.36);
  // nose: narrow bridge, broad at the nostrils, usually broken
  const ns = (f.nose ?? 1) * R, nz = sculpt(_t, _u.set(0, -0.2, 0.98).normalize()).z;
  rig.add(head, blob(ns * 0.105, ns * 0.27, ns * 0.15, skin, { detail: 2, deform(p, u) { const k = sat(0.5 - u.y * 0.6); p.x *= 0.4 + 0.8 * k * k; p.z *= 0.55 + 0.7 * k; if (u.y < -0.6) p.y = -0.6 * ns * 0.27 + (p.y + 0.6 * ns * 0.27) * 0.4; }, paint(c, p, u) { c.multiplyScalar(0.9 + 0.1 * u.y); c.r *= 1.05; } }),
    r.range(-0.015, 0.015) * R, cy - R * 0.2, cz + nz + ns * 0.03, -0.32, 0, r.range(-0.14, 0.14));
  const es = (f.ears ?? 1) * R;
  for (const s of [1, -1]) rig.add(head, blob(es * 0.06, es * 0.19, es * 0.12, skin, { detail: 1, paint(c) { c.multiplyScalar(0.92); } }), s * R * 0.8, cy - R * 0.08, cz - R * 0.08, 0, s * -0.4, s * -0.14);
  // jaw: the same sculpt below the lip line, hinged under the ears
  const pv = [0, -R * 0.2, -R * 0.25], jaw = rig.joint(pre + 'jaw', head, pv[0], cy + pv[1], cz + pv[2]);
  rig.add(jaw, blob(1, 1, 1, skin, { detail: det,
    deform(p, u) { sculpt(p, u); floor = false; const l = lipL(p.x); if (p.y > l) { p.y = l; p.x *= 0.95; p.z *= 0.95; floor = true; } if (u.z < -0.22) { p.x *= 0.82; p.z = Math.max(p.z, -R * 0.42); p.y = Math.max(p.y, -R * 0.75); } },
    paint(c, p, u) { if (floor) c.copy(darkC); else tint(c, p, u); },
    keep(p, u) { return !floor && u.z > -0.5; } }), -pv[0], -pv[1], -pv[2]);
  rig.add(jaw, blob(mw * 0.98, R * 0.16, R * 0.4, MAT.dark, { detail: 1 }), 0, ym - R * 0.16 - pv[1], R * 0.36 - pv[2]);
  // teeth: uneven, some missing or rotten, following the curve of the face
  const nT = f.teeth ?? 9, bad = f.bad ?? 0.5;
  const tooth = (upper, i) => {
    const a = (i + 0.5 - nT / 2) / nT * 1.9, big = 1 - Math.abs(a) * 0.3;
    sculpt(_t, _u.set(Math.sin(a), -0.54, Math.cos(a)).normalize());
    if (r() < bad * 0.28) return null;
    const hgt = R * r.range(0.13, 0.19) * big * (upper ? 1 : 0.8), w = (mw * 2.1 / nT) * r.range(0.7, 0.96);
    const m = r() < bad * 0.2 ? MAT.rust : r() < bad * 0.5 ? MAT.oldbone : MAT.tooth, k = upper ? 0.93 : 0.88;
    return at(box(w, hgt, R * 0.06, m, 0), _t.x * k, upper ? lipU(_t.x) + R * 0.035 - hgt / 2 : lipL(_t.x) - R * 0.04 + hgt / 2, _t.z * k, 0, a * 0.9, r.range(-0.22, 0.22) * bad);
  };
  for (let i = 0; i < nT; i++) { const t = tooth(true, i); if (t) { t.position.y += cy; t.position.z += cz; head.add(t); } }
  for (let i = 0; i < nT; i++) { const t = tooth(false, i); if (t) { t.position.x -= pv[0]; t.position.y -= pv[1]; t.position.z -= pv[2]; jaw.add(t); } }
  if (f.tongue) rig.add(jaw, blob(R * 0.2, R * 0.055, R * (f.tongue === 'loll' ? 0.4 : 0.3), MAT.gut, { detail: 1 }), f.tongue === 'loll' ? R * 0.12 : 0, ym - R * 0.1 - pv[1], R * (f.tongue === 'loll' ? 0.72 : 0.45) - pv[2], f.tongue === 'loll' ? 0.55 : 0, 0.25, 0);
  const hm = MAT.hair(f.hairHex);
  if (beard === 'full') rig.add(jaw, blob(R * 0.62 * jw, R * 0.55, R * 0.5, hm, { detail: 2, deform(p, u) { if (u.y > 0) p.y *= 0.35; if (u.z < 0) p.z *= 0.5; p.x *= 1 + 0.25 * u.y; } }), 0, -R * 1.12 - pv[1], R * 0.5 - pv[2]);
  if (beard === 'braid') { rig.add(jaw, taper(R * 0.95, R * 0.17, R * 0.05, hm, { seg: 6 }), 0, -R * 1.02 - pv[1], R * 0.72 - pv[2], -0.12); rig.add(jaw, strap(R * 0.1, R * 0.09, MAT.iron, { seg: 6 }), 0, -R * 1.7 - pv[1], R * 0.82 - pv[2]); }
  if (beard === 'chops') for (const s of [1, -1]) rig.add(jaw, blob(R * 0.12, R * 0.36, R * 0.3, hm, { detail: 1 }), s * R * 0.66 * jw - pv[0], -R * 0.62 - pv[1], R * 0.25 - pv[2]);
  // eyes: small, deep-set, too much white. Each eyeball turns; one pair of heavy lids blinks.
  const ezs = sculpt(_t, _u.set(ex / (0.8 * R), ey / R, 0).setZ(Math.sqrt(Math.max(0, 1 - (ex / (0.8 * R)) ** 2 - (ey / R) ** 2)))).z;
  const eyeZ = ezs - re * 0.42, lidC = _c.copy(sp).multiplyScalar(0.7).getHex(), lidMat = MAT.of(lidC, 0.55);
  const lids = low ? new THREE.Group() : rig.joint(pre + 'lids', head, 0, cy + ey, cz + eyeZ);
  if (low) { lids.position.set(0, cy + ey, cz + eyeZ); lids.rotation.x = -0.6; head.add(lids); }
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    if (f.patch === side) {
      rig.add(head, blob(re * 1.55, re * 1.4, re * 0.5, MAT.leather, { detail: 1 }), s * ex, cy + ey, cz + ezs + re * 0.75, 0, s * 0.3, 0);
      rig.add(head, strap(R * 0.86, R * 0.06, MAT.hide, { seg: 16, thick: R * 0.02, flat: 1.12 }), 0, cy + ey + R * 0.22, cz - R * 0.02, 0.1, 0, s * 0.5);
      continue;
    }
    const k = re * (1 + (s > 0 ? 0.25 : -0.1) * mad), e = low ? new THREE.Group() : rig.joint(pre + 'eye' + side, head, s * ex, cy + ey, cz + eyeZ);
    if (low) { e.position.set(s * ex, cy + ey, cz + eyeZ); head.add(e); }
    e.add(mesh(new THREE.SphereGeometry(k, 12, 8), f.glowEyes != null ? MAT.glow(f.glowEyes, 1) : MAT.of(0xbdb49c, 0.22)));
    if (f.glowEyes == null) {
      const cap = (rad, ang, m, ax = 0, ay = 0) => { const g = new THREE.SphereGeometry(rad, 10, 3, 0, TAU, 0, ang); g.rotateX(PI / 2 + ax); g.rotateY(ay); return mesh(g, m); };
      e.add(cap(k * 1.02, lerp(0.7, 0.46, mad), MAT.of(f.iris ?? 0x4a3d1c, 0.2)));
      e.add(cap(k * 1.035, lerp(0.36, 0.2, mad), MAT.of(0x040404, 0.1)));
      e.add(cap(k * 1.05, 0.1, MAT.of(0xffffff, 0.1, 0, 0.35), -0.35, 0.3));
    }
    rig.add(head, mesh(new THREE.SphereGeometry(k * 1.13, 10, 4, 0, TAU, PI * 0.6, PI * 0.4), MAT.of(_c.copy(sp).multiplyScalar(0.55).getHex(), 0.6)), s * ex, cy + ey, cz + eyeZ - k * 0.02, -0.3);   // bag under the eye
    lids.add(at(mesh(new THREE.SphereGeometry(k * 1.13, 10, 4, 0, TAU, 0, PI * 0.5), lidMat), s * ex, 0, 0));
  }
  // brows: heavy, low, hinged so they can scowl harder
  const browMat = hair === 'bald' && beard === 'none' ? MAT.of(_c.copy(sp).multiplyScalar(0.5).getHex(), 0.7) : hm;
  const bz = sculpt(_t, _u.set(0.42, 0.24, 0.87).normalize()).z;
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R', px = s * ex * 1.05, py = cy + ey + R * 0.25, pz = cz + bz + R * 0.015;
    const b = low ? new THREE.Group() : rig.joint(pre + 'brow' + side, head, px, py, pz);
    if (low) { b.position.set(px, py, pz); b.rotation.z = s * 0.15; head.add(b); } else b.userData.amp = R * 0.2;
    b.add(at(blob(R * 0.27, R * 0.062 * bw, R * 0.085, browMat, { detail: 1, deform(p, u) { p.y *= 1 - 0.4 * s * u.x; } }), 0, 0, 0, 0.3, s * 0.42, 0));
  }
  if (f.scar) { const s = f.patch === 'L' ? -1 : f.patch === 'R' ? 1 : r() < 0.5 ? 1 : -1; rig.add(head, box(R * 0.035, R * 0.8, R * 0.03, MAT.of(0x7a3a36, 0.5), 0), s * ex * 1.25, cy + ey - R * 0.12, cz + ezs + R * 0.1, -0.12, s * 0.5, s * 0.22); }
  // hair
  const top = (a, b) => sculpt(_t, _u.set(Math.sin(b) * Math.cos(a), Math.cos(b) * Math.cos(a), -Math.sin(a)).normalize());   // a: back from the crown, b: to the side
  if (hair === 'mohawk') for (let i = 0; i < 7; i++) { const a = -0.75 + i * 0.4; top(a, 0); rig.add(head, spike(R * 0.11, R * r.range(0.38, 0.6), hm, 5), 0, cy + _t.y * 0.96, cz + _t.z * 0.96, -a, 0, 0, [0.45, 1, 1.5]); }
  if (hair === 'topknot') { top(0.35, 0); rig.add(head, ball(R * 0.22, hm), 0, cy + _t.y + R * 0.08, cz + _t.z); rig.add(head, taper(R * 0.8, R * 0.11, R * 0.03, hm, { seg: 6 }), 0, cy + _t.y + R * 0.1, cz + _t.z - R * 0.1, -1.0); rig.add(head, strap(R * 0.14, R * 0.07, MAT.cloth(f.team), { seg: 6 }), 0, cy + _t.y - R * 0.03, cz + _t.z); }
  if (hair === 'wild') for (let i = 0; i < 11; i++) { const a = r.range(-0.5, 1.5), b = r.range(-1.1, 1.1); top(a, b); rig.add(head, spike(R * 0.13, R * r.range(0.25, 0.5), hm, 4), _t.x * 0.95, cy + _t.y * 0.95, cz + _t.z * 0.95, -a * 0.9, 0, -b * 0.9); }
  if (hair === 'long') for (let i = 0; i < 5; i++) { const b = (i - 2) * 0.5; rig.add(head, strip(R * 0.44, R * r.range(1.2, 1.7), hm, { taper: 0.5, ragged: 0.5, seed: i + 3, thick: R * 0.05 }), Math.sin(b) * R * 0.74, cy + R * 0.2, cz - Math.cos(b) * R * 0.82, 0.1, -b, 0); }
  return { R, cy, cz, ex, ey: cy + ey, eyeZ: cz + eyeZ, re, low };
}
// Apply the face channels of a pose (jaw, blink, brow, eyeX, eyeY) to head joints. j = rig.j, pre = name prefix.
export function poseFace(j, P, pre = '') {
  const jaw = j[pre + 'jaw']; if (jaw) jaw.rotation.x = P.jaw * 0.55;
  const l = j[pre + 'lids']; if (l) l.rotation.x = lerp(-0.72 - Math.max(0, P.brow) * 0.35, 0.55, sat(P.blink)) + Math.min(0, P.brow) * -0.2;
  const eL = j[pre + 'eyeL'], eR = j[pre + 'eyeR'];
  if (eL) eL.rotation.set(-P.eyeY * 0.35, P.eyeX * 0.5, 0); if (eR) eR.rotation.set(-P.eyeY * 0.35, P.eyeX * 0.5, 0);
  const bL = j[pre + 'browL'], bR = j[pre + 'browR'];
  if (bL) { bL.rotation.z = 0.1 - P.brow * 0.22; bL.position.y = (bL.userData.y0 ?? (bL.userData.y0 = bL.position.y)) + P.brow * 0.3 * (bL.userData.amp ?? 0.03); }
  if (bR) { bR.rotation.z = -0.1 + P.brow * 0.22; bR.position.y = (bR.userData.y0 ?? (bR.userData.y0 = bR.position.y)) + P.brow * 0.3 * (bR.userData.amp ?? 0.03); }
}
// Life in the eyes: writes blink, eyeX, eyeY into P from time t and a per-fighter seed (darting looks, uneven blinks).
export function faceLife(P, t, seed = 0, twitch = 0.5) {
  const rate = 0.7 + twitch * 1.2, s = t * rate + seed * 13.7, i = Math.floor(s), f = s - i, k = smooth(f / 0.12);
  const ax = (hash(i + seed * 7.1) - 0.5) * 2, bx = (hash(i + 1 + seed * 7.1) - 0.5) * 2, ay = (hash(i * 1.7 + seed) - 0.5), by = (hash((i + 1) * 1.7 + seed) - 0.5);
  const still = hash(i * 3.3 + seed) < 0.35 ? 0 : 1, still2 = hash((i + 1) * 3.3 + seed) < 0.35 ? 0 : 1;
  P.eyeX += lerp(ax * still, bx * still2, k) * 0.9; P.eyeY += lerp(ay * still, by * still2, k) * 0.7;
  const bt = t * 0.45 + seed * 3.1, bi = Math.floor(bt), bf = (bt - bi) / 0.45 - hash(bi + seed) * 1.6;   // one blink per ~2.2s, jittered
  if (bf > 0 && bf < 0.16) P.blink = Math.max(P.blink, Math.sin(bf / 0.16 * PI));
}

// =====================================================================================================================
// 7. The humanoid: skeleton, anatomy, gear
// =====================================================================================================================
function humanDims(o) {
  const H = o.height ?? 1.6, bulk = o.bulk ?? 1, R = H / (o.heads ?? 5) / 2 * (o.head ?? 1), feet = o.feet ?? 1.15, arms = o.arms ?? 1;
  const legLen = H * (o.legs ?? 0.45), ankleH = 0.042 * H * feet, thigh = (legLen - ankleH) * 0.5, neckLen = 0.03 * H * (o.neck ?? 1);
  const T = Math.max(0.14 * H, H - R * 2 - neckLen - legLen), bk = 0.6 + 0.4 * bulk;
  return { H, bulk, R, legLen, ankleH, thigh, shin: thigh, neckLen, T, belly: o.belly ?? 0, hunch: o.hunch ?? 0,
    sh: 0.15 * H * (o.shoulders ?? 1) * (0.7 + 0.3 * bulk), hip: 0.058 * H * (o.hips ?? 1) * (0.75 + 0.25 * bulk), depth: 0.092 * H * bulk,
    upper: 0.16 * H * arms, fore: 0.15 * H * arms, hand: 0.066 * H * (o.hands ?? 1.3), footLen: 0.15 * H * feet,
    rArm: 0.044 * H * (0.3 + 0.7 * bulk), rFore: 0.041 * H * (0.3 + 0.7 * bulk), rWrist: 0.027 * H * bk, rThigh: 0.064 * H * (0.25 + 0.75 * bulk), rKnee: 0.042 * H * bk, rCalf: 0.05 * H * (0.3 + 0.7 * bulk), rAnkle: 0.03 * H * bk,
    rNeck: R * 0.44 * Math.sqrt(bulk), stance: 0.058 * H * (o.hips ?? 1) * (0.75 + 0.25 * bulk) };
}

export class Humanoid {
  // Use makeHumanoid(opts). `from` (internal) re-binds a cloned tree.
  constructor(o = {}, from) {
    this.o = o; const D = this.D = humanDims(o);
    this.team = o.team || 'me'; this.gore = o.gore !== false; this.seed = o.seed ?? 1;
    this.height = D.H; this.radius = o.radius ?? D.sh * 1.5;
    this.gait = Object.assign({}, GAITS.soldier, typeof o.gait === 'string' ? GAITS[o.gait] : o.gait);
    this.holdR = HOLDS[o.hold?.R || o.holdR || 'side']; this.holdL = HOLDS[o.hold?.L || o.holdL || 'side'];
    this.attacks = (Array.isArray(o.attack) ? o.attack : [o.attack || 'chop']).map(a => { const m = typeof a === 'string' ? ATTACKS[a] : a; return o.lefty ? Object.assign({}, m, { m: mirrorMove(m.m) }) : m; });
    this.deaths = o.deaths || ['collapse', 'knockback', 'decap', 'split', 'burst'];
    this.P = newPose(); this.Q = newPose();
    this.dyn = from ? from.dyn.map(d => Object.assign({}, d, { s: d.names.map(() => [spring(), spring()]) })) : [];
    this.s = { t: 0, phase: this.seed * 0.37 % 1, move: 0, run: 0, speed: 0, atk: -1, atkN: -1, stun: 0, rage: 0, fly: 0, lagR: spring(), lagL: spring(), belly: spring(), lastBy: 0, lastBz: 0, lastYaw: 0, lastSwR: 0, lastSwL: 0, scale: 1, dead: null, vBob: 0, vFwd: 0, vYaw: 0, hurtSeed: 0, flash: 0 };
    if (from) { this.rig = new Rig(from.root.clone(true)); this.face = from.face; this.done = true; this._bind(); }
    else { this.rig = new Rig(); this.rig.root.name = 'actor'; this._skeleton(); if (o.body !== false) this._anatomy(); this.face = o.face === false ? null : buildHead(this.rig, this.rig.j.head, D.R, Object.assign({ skin: o.skin, seed: this.seed, team: this.team, detail: o.detail }, o.face)); }
    this.root = this.rig.root; this.j = this.rig.j;
  }
  _skeleton() {
    const g = this.rig, D = this.D;
    g.joint('body'); g.joint('hips', 'body', 0, D.legLen, 0); g.joint('spine', 'hips', 0, D.T * 0.1, 0); g.joint('chest', 'spine', 0, D.T * 0.4, 0);
    if (D.belly > 0.25) g.joint('belly', 'spine', 0, D.T * 0.12, 0);
    g.joint('neck', 'chest', 0, D.T * 0.5, 0); g.joint('head', 'neck', 0, D.neckLen, 0);
    for (const S of SIDES) {
      const s = S === 'L' ? 1 : -1;
      g.joint('shoulder' + S, 'chest', s * D.sh * 0.5, D.T * 0.4, 0); g.joint('arm' + S, 'shoulder' + S, s * D.sh * 0.5, 0, 0).rotation.order = 'XZY';
      g.joint('elbow' + S, 'arm' + S, 0, -D.upper, 0); g.joint('hand' + S, 'elbow' + S, 0, -D.fore, 0);
      g.joint('weapon' + S, 'hand' + S, -s * D.hand * 0.08, -D.hand * 0.62, 0).rotation.x = PI / 2;
      g.joint('shield' + S, 'elbow' + S, s * D.rFore * 1.05, -D.fore * 0.55, 0).rotation.y = s * PI / 2;
      g.joint('leg' + S, 'hips', s * D.hip, -0.02 * D.H, 0); g.joint('knee' + S, 'leg' + S, 0, -D.thigh, 0); g.joint('foot' + S, 'knee' + S, 0, -D.shin, 0);
    }
    g.joint('back', 'chest', 0, D.T * 0.25, -D.depth * 1.05); g.joint('belt', 'hips', 0, D.T * 0.08, 0); g.joint('helm', 'head', 0, D.R, D.R * 0.12);
  }
  _bind() { }
  _anatomy() {
    const g = this.rig, D = this.D, o = this.o, L = o.look || {}, skin = MAT.skin(o.skin), H = D.H;
    const mT = L.torso || skin, mA = L.arms || skin, mLeg = L.legs || MAT.rag(0x39322a), mF = L.feet || MAT.hide, mH = L.hands || skin, det = o.detail === 'low' ? 1 : 2;
    const shade = (c, p, u) => c.multiplyScalar(0.84 + 0.16 * sat(u.y * 0.7 + 0.6));
    g.add('hips', blob(D.hip + D.rThigh * 0.95, 0.078 * H, D.depth * 0.95, L.pelvis || mLeg, { detail: det }), 0, 0.012 * H, 0);
    const b = D.belly, bj = g.j.belly || g.j.spine, by0 = g.j.belly ? D.T * 0.08 : D.T * 0.2;
    g.add(bj, blob(D.sh * 0.76 * (1 + b * 0.5), D.T * (0.33 + b * 0.08), D.depth * (0.92 + b * 0.95), L.belly || mT, { detail: det + (b > 0.3 ? 1 : 0), paint: shade,
      deform(p, u) { if (u.z > 0 && b) { p.y -= b * D.T * 0.12 * u.z; p.z *= 1 + b * 0.25 * sat(-u.y + 0.3); } if (u.z < 0) p.z *= 0.9; } }), 0, by0, b * D.depth * 0.32);
    if (g.j.belly) g.add('spine', blob(D.sh * 0.7, D.T * 0.3, D.depth * 0.85, mT, { detail: 1 }), 0, D.T * 0.2, -D.depth * 0.08);
    g.add('chest', blob(D.sh * 1.0, D.T * 0.36, D.depth * 1.1, mT, { detail: det + 1, paint: shade,
      deform(p, u) { if (u.y < 0) p.x *= 1 + u.y * 0.3; if (u.z > 0) { const px = (Math.abs(u.x) - 0.42) / 0.3, py = (u.y - 0.12) / 0.34; p.z *= 1 + 0.2 * Math.exp(-px * px - py * py) - 0.05 * Math.exp(-u.x * u.x / 0.008) * sat(u.y + 0.5); } else p.z *= 0.9 + 0.06 * sat(u.y); } }), 0, D.T * 0.21, 0.01 * H);
    g.add('chest', blob(D.sh * 0.78, 0.05 * H * (0.6 + 0.4 * D.bulk), D.depth * 0.72, mT, { detail: det }), 0, D.T * 0.43, -0.012 * H);
    g.add('neck', cyl(D.rNeck * 0.9, D.rNeck * 1.12, D.neckLen + D.R * 0.5, L.neck || skin, 10), 0, D.neckLen * 0.5 + D.R * 0.05, 0);
    if (this.gore) {                                                    // what shows when he comes apart
      g.add('neck', cyl(D.rNeck * 0.84, D.rNeck * 0.84, 0.012, MAT.flesh, 8), 0, D.neckLen + D.R * 0.3, 0); g.add('neck', cyl(D.rNeck * 0.3, D.rNeck * 0.3, 0.02, MAT.bone, 6), 0, D.neckLen + D.R * 0.3, -D.rNeck * 0.2);
      g.add('head', cyl(D.rNeck * 0.84, D.rNeck * 0.84, 0.012, MAT.flesh, 8), 0, D.R * 0.22, 0);
      g.add('hips', cyl(D.sh * 0.6, D.sh * 0.6, 0.014, MAT.flesh, 10), 0, D.T * 0.1, 0, 0, 0, 0, [1, 1, D.depth * 0.8 / (D.sh * 0.6)]); g.add('hips', cyl(D.rNeck * 0.4, D.rNeck * 0.4, 0.05, MAT.bone, 6), 0, D.T * 0.11, -D.depth * 0.3);
      g.add('spine', cyl(D.sh * 0.6, D.sh * 0.6, 0.014, MAT.flesh, 10), 0, 0.005, 0, 0, 0, 0, [1, 1, D.depth * 0.8 / (D.sh * 0.6)]);
      for (let i = 0; i < 3; i++) g.add('spine', taper(D.T * (0.25 + i * 0.1), D.depth * 0.22, D.depth * 0.16, MAT.gut, { seg: 6 }), (i - 1) * D.sh * 0.3, D.T * 0.12, D.depth * 0.1, 0.1, 0, (i - 1) * 0.25);
    }
    for (const S of SIDES) {
      const s = S === 'L' ? 1 : -1, hl = D.hand;
      g.add('arm' + S, blob(D.rArm * 1.42, D.rArm * 1.36, D.rArm * 1.42, L.shoulders || mA, { detail: det }), s * 0.004 * H, -D.rArm * 0.15, 0);
      g.add('arm' + S, taper(D.upper, D.rArm * 1.02, D.rArm * 0.78, mA, { bulge: D.rArm * 0.22, at: 0.45, fwd: D.rArm * 0.18 }));
      g.add('elbow' + S, taper(D.fore, D.rFore * 0.98, D.rWrist, L.forearms || mA, { bulge: D.rFore * 0.22, at: 0.22, flat: 0.88 }));
      const hand = this.o.fingers === 'claw' ? this._clawHand(s, mH) : this._fist(s, mH);
      g.j['hand' + S].add(hand);
      g.add('leg' + S, taper(D.thigh, D.rThigh, D.rKnee, mLeg, { bulge: D.rThigh * 0.14, at: 0.3, fwd: D.rThigh * 0.12 }));
      g.add('knee' + S, taper(D.shin, D.rKnee * 0.98, D.rAnkle, L.shins || mLeg, { bulge: D.rCalf - D.rKnee * 0.8, at: 0.3, fwd: -D.rCalf * 0.22 }));
      const fl = D.footLen, fw = fl * 0.21 * (0.7 + 0.3 * D.bulk), ah = D.ankleH;
      g.add('foot' + S, blob(fw, ah * 1.25, fl * 0.52, mF, { detail: det,
        deform(p, u) { if (u.z > 0) { p.y -= u.z * ah * 0.45 * sat(u.y + 0.5); p.x *= 1 + 0.12 * Math.sin(u.z * PI); } else p.x *= 0.85; if (p.y < -ah * 0.55) p.y = -ah * 0.55; },
        paint(c, p) { if (p.y < -ah * 0.4) c.multiplyScalar(0.45); } }), 0, -ah * 0.45, fl * 0.2);
      g.add('foot' + S, cyl(D.rAnkle * 1.25, D.rAnkle * 1.4, ah * 0.9, mF, 8), 0, ah * 0.05, 0);
    }
  }
  _fist(s, m) {
    const hl = this.D.hand, G = new THREE.Group();
    G.add(at(box(hl * 0.5, hl * 0.62, hl * 0.92, m, hl * 0.16), 0, -hl * 0.4, 0));
    for (let i = 0; i < 4; i++) G.add(at(box(hl * 0.44, hl * 0.34, hl * 0.215, m, hl * 0.09), -s * hl * 0.13, -hl * 0.8, (i - 1.5) * hl * 0.225));
    G.add(at(taper(hl * 0.4, hl * 0.13, hl * 0.1, m, { seg: 6 }), -s * hl * 0.3, -hl * 0.42, hl * 0.36, -0.5, 0, s * 0.25));
    return G;
  }
  _clawHand(s, m) {
    const hl = this.D.hand, G = new THREE.Group(), nail = MAT.oldbone;
    G.add(at(box(hl * 0.36, hl * 0.6, hl * 0.86, m, hl * 0.14), 0, -hl * 0.36, 0));
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Group(), a = (i - 1.5) * 0.3;
      f.add(taper(hl * 0.42, hl * 0.1, hl * 0.085, m, { seg: 5 }));
      f.add(at(taper(hl * 0.36, hl * 0.085, hl * 0.06, m, { seg: 5 }), 0, -hl * 0.42, 0, 0, 0, -s * 0.8));
      f.add(at(spike(hl * 0.055, hl * 0.22, nail, 4), -s * hl * 0.28, -hl * 0.68, 0, 0, 0, PI + s * 0.9));
      G.add(at(f, 0, -hl * 0.62, (i - 1.5) * hl * 0.23, a, 0, -s * 0.35));
    }
    G.add(at(taper(hl * 0.42, hl * 0.12, hl * 0.07, m, { seg: 5 }), -s * hl * 0.1, -hl * 0.3, hl * 0.4, -1.0, 0, -s * 0.4));
    return G;
  }
  // ---- building: add things, then finish() ----
  // add(joint, object, x, y, z, rx, ry, rz, scale): attach to a named joint. Returns the object.
  add(joint, o, x, y, z, rx, ry, rz, s) { return this.rig.add(joint, o, x, y, z, rx, ry, rz, s); }
  // both(jointBase, makeFn(side: 1 left | -1 right), ...placement for the LEFT, mirrored for the right)
  both(joint, make, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) { for (const S of SIDES) { const k = S === 'L' ? 1 : -1; this.rig.add(joint + S, make(k), k * x, y, z, rx, k * ry, k * rz, s); } return this; }
  // hold('R' | 'L', weapon): put a weapon in a fist. Weapons are built grip at the origin, length along +Y, front/edge toward +Z.
  hold(side, o, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) { return this.rig.add('weapon' + side, o, x, y, z, rx, ry, rz, s); }
  // strap('L' | 'R', shield): on the forearm. Shields are built facing +Z, centred.
  strapOn(side, o, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) { return this.rig.add('shield' + side, o, x, y, z, rx, ry, rz, s); }
  // cloth(joint, { w, len, mat, segs = 3, x, y, z, ry (which way it faces: 0 front, PI back), taper, ragged, stiff, front }):
  // a strip that hangs from the joint and swings with the body. Returns this.
  cloth(joint, c = {}) {
    const segs = c.segs ?? 3, w = c.w ?? 0.2, len = c.len ?? 0.4, names = [], id = this.dyn.length, sl = len / segs, r = rng(c.seed ?? id + 5);
    let parent = this.rig.j[joint];
    const holder = new THREE.Group(); holder.position.set(c.x ?? 0, c.y ?? 0, c.z ?? 0); holder.rotation.y = c.ry ?? 0; holder.name = 'dynh' + id; holder.userData.joint = true; parent.add(holder); parent = holder;
    for (let i = 0; i < segs; i++) {
      const n = 'dyn' + id + '_' + i, jn = this.rig.joint(n, parent, 0, i ? -sl : 0, 0), k0 = i / segs, k1 = (i + 1) / segs, tp = c.taper ?? 0.8;
      const piece = strip(w * lerp(1, tp, k0), sl * 1.04, c.mat || MAT.cloth(this.team), { segs: 2, taper: lerp(1, tp, k1) / lerp(1, tp, k0), ragged: i === segs - 1 ? c.ragged ?? 0.5 : 0, seed: r() * 99, thick: c.thick ?? 0.014 });
      jn.add(piece); names.push(n); parent = jn;
    }
    this.dyn.push({ kind: 'cloth', names, stiff: c.stiff ?? 1, front: c.front ?? ((c.ry ?? 0) === 0 ? 1 : -1), s: names.map(() => [spring(), spring()]), rest: c.rest ?? 0.04, side: Math.sign(c.x ?? 0) * (Math.abs(c.ry ?? 0) === PI / 2 ? 1 : 0) });
    return this;
  }
  // dangle(joint, object, { x, y, z, stiff = 1, swing = 1 }): hang something that swings freely (pouch, skull, chain, lantern, plait).
  // Build the object hanging down -Y from its origin.
  dangle(joint, obj, c = {}) {
    const id = this.dyn.length, n = 'dyn' + id + '_0', jn = this.rig.joint(n, joint, c.x ?? 0, c.y ?? 0, c.z ?? 0);
    jn.add(obj); this.dyn.push({ kind: 'dangle', names: [n], stiff: c.stiff ?? 1, swing: c.swing ?? 1, front: 0, s: [[spring(), spring()]], rest: 0, side: 0 });
    return this;
  }
  // finish(): bake to one mesh per moving part and return the actor (this). Call once, after all parts are on.
  finish() {
    if (!this.done) { bake(this.root); this.done = true; }
    this.mat = ownPaint(this.root);
    this._cache();
    this.update(REST_STATE);
    return this;
  }
  // clone(): a new independent actor sharing all geometry (cheap: use for swarms and repeat spawns).
  clone() { const c = new Humanoid(this.o, this); c.onPose = this.onPose; c.onUpdate = this.onUpdate; c.twoHand = this.twoHand; return c.finish(); }
}
const REST_STATE = { t: 0, dt: 0, speed: 0, moving: false, attack: -1, attackDur: 1, hurt: 9, spawn: 1, z: 0 };
// makeHumanoid(opts) -> a Humanoid still open for building. See the header for opts.
export function makeHumanoid(opts) { return new Humanoid(opts); }

// ---- Deaths, keyed in SECONDS (never return). Lengths are for a 1.6-pace fighter and are scaled to fit.
const DIE = {
  collapse: move([
    [0.16, 'out', { by: 0.02, nPitch: -0.4, cPitch: -0.22, aOutL: 0.6, aOutR: 0.6, elL: 0.7, elR: 0.7, jaw: 0.9, brow: 1 }],
    [0.5, 'in', { by: -0.3, fzL: -0.3, fzR: -0.24, fPitchL: 1.35, fPitchR: 1.35, kneeOut: 0.3, sPitch: 0.32, cPitch: 0.2, nPitch: 0.55, aSwL: 0.1, aSwR: 0.1, elL: 0.2, elR: 0.2, aOutL: 0.22, aOutR: 0.22, jaw: 0.4, blink: 0.6, brow: 0.3 }],
    [0.58, 'out', { by: -0.27 }],
    [0.8, 'io', { by: -0.3, sPitch: 0.18, cPitch: 0.1, sRoll: 0.1, nRoll: 0.3 }],
    [1.2, 'in', { rootPitch: 1.5, rootY: 0.13, rootZ: -0.3, by: -0.02, fzL: 0, fzR: -0.02, fPitchL: 1.3, fPitchR: 1.2, sPitch: 0.02, cPitch: 0, sRoll: 0, nPitch: -0.35, nYaw: 0.9, nRoll: 0, aSwL: 1.0, aOutL: 0.8, elL: 1.3, aSwR: -0.15, aOutR: 0.45, elR: 0.3, blink: 1, jaw: 0.6 }],
    [1.3, 'out', { rootPitch: 1.42, rootY: 0.16 }],
    [1.45, 'in', { rootPitch: 1.52, rootY: 0.12 }],
  ], 99),
  knockback: move([
    [0.12, 'out', { rootZ: -0.12, rootY: 0.22, rootPitch: -0.5, cPitch: 0.35, sPitch: 0.3, nPitch: 0.4, aSwL: 1.5, aSwR: 1.3, aOutL: 0.6, aOutR: 0.8, elL: 0.3, elR: 0.3, fzL: 0.35, fyL: 0.2, fzR: 0.2, fyR: 0.1, jaw: 1, brow: 1 }],
    [0.5, 'lin', { rootZ: -0.58, rootY: 0.3, rootPitch: -1.25, cPitch: 0.15, sPitch: 0.2, aSwL: 2.0, aSwR: 1.8, fzL: 0.3, fyL: 0.3, fzR: 0.1, fyR: 0.35 }],
    [0.72, 'in', { rootZ: -0.81, rootY: 0.13, rootPitch: -1.52, cPitch: -0.05, sPitch: 0, nPitch: -0.25, aSwL: 2.6, aOutL: 0.7, aSwR: 0.6, aOutR: 1.2, elL: 0.6, elR: 0.5, fzL: 0, fyL: 0.02, fzR: -0.05, fyR: 0.25, fPitchL: 0.5, fPitchR: 0.4, by: -0.02 }],
    [0.86, 'out', { rootZ: -0.94, rootY: 0.24, rootPitch: -1.4, fyR: 0.32, fyL: 0.15, nPitch: 0.2 }],
    [1.05, 'in', { rootZ: -1.03, rootY: 0.12, rootPitch: -1.55, fyR: 0.03, fyL: 0, fzR: 0.02, nPitch: -0.2, nYaw: -0.6, blink: 1, jaw: 0.5, kneeOut: 0.5 }],
    [1.4, 'out', { rootZ: -1.10 }],
  ], 99),
  // the body after the head has left: one confused step, then down on its side
  headless: move([
    [0.25, 'out', { by: 0.01, cPitch: -0.15, aSwL: 0.9, aSwR: 0.7, aOutL: 0.5, aOutR: 0.5, elL: 1.6, elR: 1.7, shL: 0.2, shR: 0.2 }],
    [0.6, 'io', { fzL: 0.16, bz: 0.06, cPitch: 0.1, sRoll: 0.15, aSwL: 1.3, elL: 1.9, aSwR: 0.2, elR: 0.5 }],
    [0.95, 'in', { by: -0.3, fzL: -0.2, fzR: -0.28, fPitchL: 1.3, fPitchR: 1.3, sPitch: 0.25, sRoll: -0.1, aSwL: 0.1, aSwR: 0.1, elL: 0.3, elR: 0.3, aOutL: 0.2, aOutR: 0.2, shL: 0, shR: 0 }],
    [1.4, 'in', { rootRoll: 1.5, rootY: 0.17, rootX: -0.25, by: -0.05, fzL: 0.1, fzR: -0.1, fPitchL: 0.9, fPitchR: 0.9, sPitch: 0.3, sRoll: 0.1, aSwL: 0.7, aOutL: 0.1, elL: 0.8, aSwR: 0.3, elR: 0.4 }],
    [1.5, 'out', { rootRoll: 1.42, rootY: 0.2 }],
    [1.62, 'in', { rootRoll: 1.52, rootY: 0.16 }],
  ], 99),
  // legs after the top half has gone
  legs: move([
    [0.45, 'io', { fzR: -0.12, bz: -0.04, hYaw: 0.2 }],
    [0.8, 'in', { by: -0.3, fzL: -0.26, fzR: -0.3, fPitchL: 1.3, fPitchR: 1.3, kneeOut: 0.4 }],
    [1.25, 'in', { rootPitch: -1.45, rootY: 0.12, rootZ: 0.25, by: -0.04, fzL: 0.05, fzR: -0.05, fPitchL: 0.6, fPitchR: 0.5, hPitch: -0.1 }],
    [1.35, 'out', { rootPitch: -1.38, rootY: 0.15 }],
    [1.48, 'in', { rootPitch: -1.48, rootY: 0.11 }],
  ], 99),
};
const LEN_KEYS = ['rootX', 'rootY', 'rootZ', 'bx', 'by', 'bz', 'fxL', 'fyL', 'fzL', 'fxR', 'fyR', 'fzR'];
const _len0 = new Float32Array(24);
function playScaled(m, p, P, sc) {                                   // playMove, with distances scaled by fighter size
  for (let i = 0; i < LEN_KEYS.length; i++) _len0[i] = P[LEN_KEYS[i]];
  playMove(m, p, P);
  if (sc !== 1) for (let i = 0; i < LEN_KEYS.length; i++) { const k = LEN_KEYS[i]; P[k] = _len0[i] + (P[k] - _len0[i]) * sc; }
}
// A thrown-off part: where is it t seconds after leaving, with gravity and two bounces. Writes part.o position and spin.
const _ax = new THREE.Vector3();
function flight(part, t, sink) {
  const g = 11; let x = part.px, z = part.pz, y0 = part.py, vy = part.vy, vx = part.vx, vz = part.vz, tt = t, y = y0, air = 0;
  for (let b = 0; b < 3; b++) {
    const tl = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * Math.max(0, y0 - part.r)))) / g;
    if (tt < tl) { y = y0 + vy * tt - 0.5 * g * tt * tt; x += vx * tt; z += vz * tt; air += tt; tt = 0; break; }
    x += vx * tl; z += vz * tl; tt -= tl; air += tl; vy = (g * tl - vy) * 0.32; vx *= 0.5; vz *= 0.5; y0 = y = part.r;
    if (vy < 0.5) { const sl = 1 - Math.exp(-tt * 4); x += vx * sl * 0.25; z += vz * sl * 0.25; air += sl * 0.12; break; }
  }
  part.o.position.set(x, y - sink, z);
  part.o.quaternion.copy(part.q0).premultiply(_q.setFromAxisAngle(_ax.set(part.wx, part.wy, part.wz), air * part.w));
}

const SIDE_KEYS = SIDES.map(S => ['sh', 'aSw', 'aOut', 'aTw', 'el', 'wPitch', 'wYaw', 'wRoll', 'fx', 'fy', 'fz', 'fPitch', 'fYaw'].map(k => k + S));
Object.assign(Humanoid.prototype, {
  _cache() {
    const j = this.j; this.dynJ = this.dyn.map(d => d.names.map(n => j[n]));
    this.strings = []; this.root.traverse(o => { if (o.name === 'bowstring') this.strings.push(o); });
    this.grip2 = null; this.root.traverse(o => { if (o.name === 'grip2') this.grip2 = o; });
    this.fk = { L: false, R: false };
    this.side = SIDES.map(S => ({ S, sh: j['shoulder' + S], arm: j['arm' + S], el: j['elbow' + S], hand: j['hand' + S], leg: j['leg' + S], knee: j['knee' + S], foot: j['foot' + S] }));
  },
  _cycle(vn) { return this.D.legLen * clamp(0.62 + 0.42 * vn, 0.5, 3.2) * this.gait.stride; },   // ground covered by one full stride (two steps)
  // cycleTime(speed): seconds for one full walk cycle at that speed (for tools and sound: two footfalls per cycle).
  cycleTime(speed) { return this._cycle(speed / this.D.legLen) / Math.max(speed, 0.01); },
  // update(st): pose the fighter for this frame from the actor state (see BUILD.md). Call every frame while alive.
  update(st) {
    const s = this.s, P = zeroPose(this.P), Q = this.Q, D = this.D, G = this.gait, seed = this.seed;
    if (s.dead) return;
    let dt = st.dt ?? 0.016; if (dt > 0.1) dt = 0.1;
    const frozen = !!st.frozen, ldt = frozen ? 0 : dt * (st.raging ? 1.3 : 1);
    s.t += ldt; const t = s.t + seed * 10;
    if (!this.o.noHuge) { s.scale += ((st.huge ? 1.45 : 1) - s.scale) * sat(dt * 5); this.root.scale.setScalar(s.scale); }
    const speed = frozen ? 0 : (st.speed || 0) / s.scale, vn = speed / D.legLen;
    s.move += ((speed > 0.06 ? 1 : 0) - s.move) * sat(ldt * 9);
    s.run += (remap(vn * G.run, 1.9, 3.1) - s.run) * sat(ldt * 6);
    const run = s.run, L = this._cycle(vn);
    s.phase = (s.phase + dt * speed / L) % 1;
    const hR = this.holdR, hL = this.holdL, leg = D.legLen;
    // ---- idle: breathing, weight shift, looking about
    const br = Math.sin(t * 1.9), sw = Math.sin(t * 0.55) * G.idleSway;
    P.cPitch = -0.022 * br; P.shL = P.shR = 0.03 * (br * 0.5 + 0.5); P.by = -leg * G.crouch - 0.004 * D.H * br;
    P.bx = 0.012 * D.H * sw; P.hRoll = 0.035 * sw; P.sRoll = -0.03 * sw; P.cRoll = -0.012 * sw; P.sPitch = G.lean * 0.6; P.cYaw = 0.03 * Math.sin(t * 0.4);
    const ls = t * 0.36, li = Math.floor(ls), lk = smooth((ls - li) / 0.22);
    P.nYaw = lerp((hash(li + seed) - 0.5) * (hash(li * 2.1 + seed) < 0.6 ? 1 : 0.2), (hash(li + 1 + seed) - 0.5) * (hash((li + 1) * 2.1 + seed) < 0.6 ? 1 : 0.2), lk) * 1.1;
    P.nPitch = 0.04 * Math.sin(t * 0.7) - G.lean * 0.3; P.nRoll = G.twitch * 0.14 * Math.sin(t * 11) * (hash(Math.floor(t * 1.3) + seed) > 0.72 ? 1 : 0);
    P.fzL = G.stagger * leg * 0.5; P.fzR = -G.stagger * leg * 0.5; P.fYawL = P.fYawR = G.toeOut; P.fxL = P.fxR = (G.stance - 1) * D.stance; P.kneeOut = G.kneeOut;
    const ao = G.armOut || 0;
    P.aSwL = hL[0] + 0.02 * br; P.aOutL = hL[1] + ao; P.aTwL = hL[2]; P.elL = hL[3] + 0.03 * br; P.wPitchL = hL[4]; P.wYawL = hL[5]; P.wRollL = hL[6];
    P.aSwR = hR[0] + 0.02 * br; P.aOutR = hR[1] + ao; P.aTwR = hR[2]; P.elR = hR[3] + 0.03 * br; P.wPitchR = hR[4]; P.wYawR = hR[5]; P.wRollR = hR[6];
    // ---- walk and run: feet plant and travel back at exactly ground speed
    if (s.move > 0.002) {
      zeroPose(Q);
      const ph = s.phase, d = lerp(0.62, 0.38, run), S = d * L, fl = D.footLen * 0.6, liftH = leg * (0.1 * G.lift + 0.3 * run), limp = G.limp || 0;
      for (let i = 0; i < 2; i++) {
        const u = (ph + (i ? 0.5 + limp * 0.1 : 0)) % 1, lf = i ? 1 - limp * 0.7 : 1; let z, y = 0, pitch;
        if (u < d) { const k = u / d; z = S * (0.5 - k); pitch = k < 0.14 ? -0.3 * (1 - k / 0.14) * (1 - run) : k > 0.6 ? 0.72 * Math.pow((k - 0.6) / 0.4, 1.6) : 0; }
        else { const k = (u - d) / (1 - d); z = S * (smooth(k) - 0.5); y = liftH * lf * Math.sin(PI * Math.pow(k, 0.8)); pitch = lerp(0.72, -0.3 * (1 - run), smooth(k * 1.2)) + 0.5 * run * Math.sin(PI * k); }
        if (pitch > 0) { y += fl * Math.sin(pitch); z += fl * (1 - Math.cos(pitch)); }
        z += leg * (0.03 + 0.05 * run);
        if (i) { Q.fzR = z; Q.fyR = y; Q.fPitchR = pitch; } else { Q.fzL = z; Q.fyL = y; Q.fPitchL = pitch; }
      }
      Q.fYawL = Q.fYawR = G.toeOut * 0.55; Q.fxL = Q.fxR = (G.stance - 1) * D.stance * (1 - 0.5 * run); Q.kneeOut = G.kneeOut;
      const c2 = Math.cos(TAU * ph), cs = Math.cos(TAU * (ph - d / 2)), dbl = Math.cos(2 * TAU * (ph - d / 2)), sl = S / leg;
      const drop = leg * (1 - Math.sqrt(Math.max(0.2, 1 - 0.25 * sl * sl))) * 0.55 * G.bob;      // inverted pendulum: high over the planted foot
      Q.by = lerp(-leg * (G.crouch + 0.012) - drop * (1 - dbl) * 0.5, -leg * (G.crouch + 0.07) - leg * 0.045 * G.bob * dbl, run);
      Q.bx = D.stance * 0.55 * G.sway * (1 - 0.6 * run) * cs;
      Q.hRoll = 0.055 * G.hip * (1 - 0.4 * run) * cs; Q.sRoll = -Q.hRoll * 0.7 + 0.02 * G.sway * cs; Q.cRoll = -Q.hRoll * 0.3;
      Q.hYaw = -(0.13 + 0.1 * run) * G.hip * c2; Q.sYaw = -Q.hYaw * 0.9; Q.cYaw = -Q.hYaw * (0.5 + 0.5 * G.arm);
      Q.hPitch = 0.03 + 0.06 * run; Q.sPitch = G.lean + 0.13 * run + 0.015 * dbl; Q.cPitch = 0.05 * run;
      Q.nYaw = -(Q.hYaw + Q.sYaw + Q.cYaw) * 0.85 + P.nYaw * 0.35; Q.nRoll = -(Q.hRoll + Q.sRoll + Q.cRoll) * 0.9; Q.nPitch = -(Q.hPitch + Q.sPitch + Q.cPitch) * 0.6 + 0.02 * dbl;
      const amp = (0.42 + 0.5 * run) * G.arm, swL = -amp * Math.cos(TAU * ph + 0.3), swR = -swL;
      Q.aSwL = hL[0] + swL * hL[7]; Q.elL = hL[3] + (0.3 * Math.max(0, swL) + 0.9 * run) * hL[7]; Q.aOutL = hL[1] + ao; Q.aTwL = hL[2]; Q.wPitchL = hL[4]; Q.wYawL = hL[5]; Q.wRollL = hL[6];
      Q.aSwR = hR[0] + swR * hR[7]; Q.elR = hR[3] + (0.3 * Math.max(0, swR) + 0.9 * run) * hR[7]; Q.aOutR = hR[1] + ao; Q.aTwR = hR[2]; Q.wPitchR = hR[4]; Q.wYawR = hR[5]; Q.wRollR = hR[6];
      Q.shL = 0.04 * swL * hL[7]; Q.shR = 0.04 * swR * hR[7];
      blendPose(P, Q, smooth(s.move));
    }
    faceLife(P, t, seed, 0.4 + G.twitch * 0.6);
    const sc = D.H / 1.6;
    // ---- attack: anticipation, strike (lands at the sim's hit time), follow-through, recovery
    if (st.attack >= 0 && !frozen && !st.stunned) {
      if (s.atk < 0 || st.attack < s.atk - 0.001) s.atkN++;
      s.atk = st.attack;
      const A = this.attacks[s.atkN % this.attacks.length], dur = st.attackDur || 1;
      const hitT = st.attackHit ?? (st.u && st.u.int ? Math.min(0.4, st.u.int * 0.35) : Math.min(0.4, dur * 0.35));
      const post = clamp(dur - hitT, 0.3, 0.8) * (A.post || 1), p = st.attack < hitT ? st.attack / hitT : 1 + (st.attack - hitT) / post;
      if (p < 2) playScaled(A.m, p, P, sc);
    } else s.atk = -1;
    // ---- overlays
    const h = st.hurt ?? 9;
    if (h < 0.45) {
      const a = Math.min(1, h / 0.04) * (1 - h / 0.45) * (1 - h / 0.45), dir = hash(Math.floor((st.t - h) * 20) + seed) < 0.5 ? -1 : 1;
      P.cPitch -= 0.3 * a; P.sPitch -= 0.12 * a; P.nPitch -= 0.28 * a; P.cYaw += dir * 0.35 * a; P.cRoll += dir * 0.12 * a; P.nRoll -= dir * 0.2 * a;
      P.by -= 0.03 * D.H * a; P.bz -= 0.04 * D.H * a; P.shL += 0.15 * a; P.shR += 0.15 * a; P.aOutL += 0.3 * a; P.aOutR += 0.3 * a; P.jaw += 0.6 * a; P.brow -= a; if (a > 0.45) P.blink = 1;
    }
    s.stun += ((st.stunned ? 1 : 0) - s.stun) * sat(dt * 8);
    if (s.stun > 0.01) {
      const w = s.stun;
      P.sPitch += w * (0.22 + 0.07 * Math.sin(t * 1.7)); P.sRoll += w * 0.13 * Math.sin(t * 2.3); P.cRoll += w * 0.08 * Math.sin(t * 2.3 + 1); P.nRoll += w * 0.42 * Math.sin(t * 1.4); P.nPitch += w * 0.25;
      P.by -= w * 0.06 * leg; P.bx += w * 0.035 * D.H * Math.sin(t * 1.15); P.jaw += w * 0.4; P.brow += w * 0.7; P.kneeOut += w * 0.2;
      P.aSwL = lerp(P.aSwL, 0.1 + 0.1 * Math.sin(t * 2.3), w); P.aSwR = lerp(P.aSwR, 0.1 - 0.1 * Math.sin(t * 2.3), w); P.elL = lerp(P.elL, 0.2, w); P.elR = lerp(P.elR, 0.2, w); P.aOutL = lerp(P.aOutL, 0.2, w); P.aOutR = lerp(P.aOutR, 0.2, w);
      P.eyeX = w * Math.sin(t * 7); P.eyeY = w * Math.cos(t * 7);
    }
    s.rage += ((st.raging ? 1 : 0) - s.rage) * sat(dt * 6);
    if (s.rage > 0.01) { const w = s.rage; P.sPitch += 0.1 * w; P.shL += 0.12 * w; P.shR += 0.12 * w; P.jaw = Math.max(P.jaw, w * (0.45 + 0.2 * Math.sin(t * 9))); P.brow -= w; P.cRoll += 0.02 * w * Math.sin(t * 31); P.aOutL += 0.15 * w; P.aOutR += 0.15 * w; P.cPitch += 0.03 * w * Math.sin(t * 5); }
    if (st.hasted) P.sPitch += 0.06;
    if (st.rooted) { P.sYaw += 0.12 * Math.sin(t * 5); P.cRoll += 0.06 * Math.sin(t * 6.3); P.by -= 0.03 * leg; }
    s.fly += ((st.z > 0.05 ? 1 : 0) - s.fly) * sat(dt * 5);
    if (s.fly > 0.01) {
      const w = s.fly, a = Math.sin(t * 2.2);
      P.by = lerp(P.by, 0, w); P.fyL = lerp(P.fyL, leg * (0.1 + 0.03 * a), w); P.fyR = lerp(P.fyR, leg * (0.04 - 0.03 * a), w); P.fzL = lerp(P.fzL, -leg * 0.05, w); P.fzR = lerp(P.fzR, -leg * 0.16, w);
      P.fPitchL = lerp(P.fPitchL, 0.9, w); P.fPitchR = lerp(P.fPitchR, 1.0, w); P.aOutL += 0.2 * w; P.aOutR += 0.2 * w; P.sPitch += 0.08 * w;
    }
    const sp = st.spawn ?? 1;
    if (sp < 1) {                                                      // claw up out of the blood
      const e = EASE.out(remap(sp, 0.04, 0.78)), w = 1 - smooth(remap(sp, 0.62, 1)), a = Math.sin(sp * 22), mid = Math.sin(PI * remap(sp, 0.25, 1));
      P.rootY -= D.H * 1.04 * (1 - e); P.rootPitch += 0.32 * mid; P.by -= leg * 0.14 * mid;
      P.aSwL = lerp(P.aSwL, 2.75 + 0.22 * a, w); P.aSwR = lerp(P.aSwR, 2.6 - 0.22 * a, w); P.aOutL = lerp(P.aOutL, 0.4, w); P.aOutR = lerp(P.aOutR, 0.4, w);
      P.elL = lerp(P.elL, 0.55 - 0.4 * a, w); P.elR = lerp(P.elR, 0.55 + 0.4 * a, w); P.wPitchL = lerp(P.wPitchL, 0.6 + 0.4 * a, w); P.wPitchR = lerp(P.wPitchR, 0.6 - 0.4 * a, w);
      P.nPitch -= 0.5 * w; P.jaw = Math.max(P.jaw, 0.9 * w); P.brow -= w; P.cPitch -= 0.12 * w; P.sYaw += 0.2 * a * w;
    }
    spawnPool(this, sp, s.scale);
    if (this.onPose) this.onPose(P, st, this);
    this._secondary(P, dt, speed, frozen);
    this.applyPose(P);
    surfaceFx(this.mat, st, s.rage, seed);
    if (this.onUpdate) this.onUpdate(st, this);
  },
  // Secondary motion: weapon lag at the wrist, belly, cloth and dangling things. Springs chase the body.
  _secondary(P, dt, speed, frozen) {
    const s = this.s, D = this.D; if (dt <= 0 || frozen) return;
    const idt = 1 / Math.max(dt, 0.004), yaw = P.hYaw + P.sYaw + P.cYaw + P.rootYaw, fwd = P.bz + P.rootZ;
    const vBob = clamp((P.by + P.rootY - s.lastBy) * idt, -4, 4), vFwd = clamp((fwd - s.lastBz) * idt, -5, 5), vYaw = clamp((yaw - s.lastYaw) * idt, -8, 8);
    const dR = clamp((P.aSwR - s.lastSwR) * idt, -14, 14), dL = clamp((P.aSwL - s.lastSwL) * idt, -14, 14);
    s.lastBy = P.by + P.rootY; s.lastBz = fwd; s.lastYaw = yaw; s.lastSwR = P.aSwR; s.lastSwL = P.aSwL;
    P.wPitchR += s.lagR.step(dR * 0.032, dt, 170, 15); P.wPitchL += s.lagL.step(dL * 0.032, dt, 170, 15);
    const bj = this.j.belly; if (bj) { const b = s.belly.step(-vBob * 0.016 * D.belly, dt, 110, 8); bj.position.y = D.T * 0.12 + b; bj.rotation.x = -b * 5 + vFwd * 0.02; bj.scale.set(1 - b * 1.5, 1 + b * 3, 1 - b * 1.5); }
    const lean = P.sPitch + P.cPitch + P.rootPitch, kick = Math.max(P.fzL, P.fzR) / D.legLen, back = Math.max(-P.fzL, -P.fzR) / D.legLen;
    for (let i = 0; i < this.dyn.length; i++) {
      const d = this.dyn[i], J = this.dynJ[i];
      for (let k = 0; k < J.length; k++) {
        const sp = d.s[k], f = 1 / (1 + k * 0.6), stiff = 70 * d.stiff * f, damp = 7 + 3 * d.stiff;
        let tx, tz = 0;
        if (d.kind === 'cloth') {
          tx = k === 0 ? (d.front > 0 ? -Math.max(0, kick) * 1.1 - d.rest : d.front < 0 ? -(Math.max(0, back) * 0.7 + d.rest + speed * 0.1) : 0) : 0;
          if (k === 0) tx -= lean * 0.6 * d.front;
          tx += -vFwd * 0.05 * d.front + vBob * 0.05 * (k + 1) * d.front; tz = -vYaw * 0.03 * (k + 1);
          if (d.front < 0) tx = -tx;
        } else { tx = -lean * 0.8 - vFwd * 0.08 * d.swing - speed * 0.05; tz = -(P.sRoll + P.cRoll + P.hRoll + P.rootRoll) - vYaw * 0.05 * d.swing; sp[0].kick(vBob * 0.3 * d.swing * dt * 60 * 0.05); }
        J[k].rotation.x = clamp(sp[0].step(tx, dt, stiff, damp), -1.5, 1.5); J[k].rotation.z = clamp(sp[1].step(tz, dt, stiff, damp), -1.1, 1.1);
      }
    }
  },
  // applyPose(P): write a pose onto the joints (legs and optional second hand by IK). For custom animation.
  applyPose(P) {
    const j = this.j, D = this.D, hu = D.hunch;
    j.body.position.set(P.rootX, P.rootY, P.rootZ); j.body.rotation.set(P.rootPitch, P.rootYaw, P.rootRoll, 'YXZ');
    j.hips.position.set(P.bx, D.legLen + P.by, P.bz); j.hips.rotation.set(P.hPitch, P.hYaw, P.hRoll, 'YXZ');
    j.spine.rotation.set(P.sPitch + hu * 0.3, P.sYaw, P.sRoll, 'YXZ'); j.chest.rotation.set(P.cPitch + hu * 0.4, P.cYaw, P.cRoll, 'YXZ');
    j.neck.rotation.set(P.nPitch * 0.4 - hu * 0.2, P.nYaw * 0.4, P.nRoll * 0.4, 'YXZ'); j.head.rotation.set(P.nPitch * 0.6 - hu * 0.4, P.nYaw * 0.6, P.nRoll * 0.6, 'YXZ');
    if (this.face) { poseFace(j, P); if (this.s.stun > 0.3 && j.eyeR) j.eyeR.rotation.set(P.eyeY * 0.35, -P.eyeX * 0.5, 0); }
    j.hips.updateMatrix(); _mi.copy(j.hips.matrix).invert(); _qi.copy(j.hips.quaternion).invert();
    for (let i = 0; i < 2; i++) {
      const c = this.side[i], K = SIDE_KEYS[i], s = i ? -1 : 1, sw = P[K[1]], out = P[K[2]];
      c.sh.rotation.set(0, 0, s * (P[K[0]] + 0.22 * sat((sw - 1.1) / 1.4) + 0.15 * sat(out - 0.6)));
      c.arm.rotation.set(-sw, P[K[3]] * s, out * s); c.el.rotation.set(-P[K[4]], 0, 0);
      c.hand.rotation.set(P[K[5]], P[K[6]] * s, P[K[7]] * s);
      if (this.fk[c.S]) continue;
      const pitch = P[K[11]];
      _t.set(s * (D.stance + P[K[8]]), D.ankleH + Math.max(0, P[K[9]]), P[K[10]]).applyMatrix4(_mi);
      _p.set(s * (0.12 + P.kneeOut), 0, 1).applyQuaternion(_qi);
      solveLimb(c.leg, c.knee, D.thigh, D.shin, _t.x, _t.y, _t.z, _p.x, _p.y, _p.z);
      _qd.setFromEuler(_e.set(pitch, s * P[K[12]], 0, 'YXZ'));
      c.foot.quaternion.copy(c.leg.quaternion).multiply(c.knee.quaternion).invert().multiply(_qi).multiply(_qd);
    }
    if (this.twoHand && this.grip2) this._secondHand();
    for (let i = 0; i < this.strings.length; i++) { const o = this.strings[i], hb = o.userData.hb, pull = P.draw * o.userData.pull + 0.001, up = o.userData.up; o.scale.y = Math.sqrt(hb * hb + pull * pull) / hb; o.rotation.x = up * Math.atan2(pull, hb); }
  },
  // The off hand grips the weapon at its 'grip2' point (two-handers): solve that arm by IK from the weapon hand.
  _secondHand() {
    const j = this.j, D = this.D, g = this.grip2, lefty = !!this.o.lefty, W = lefty ? 'L' : 'R', O = lefty ? 'R' : 'L', s = lefty ? -1 : 1;
    let o = g; _mb.identity();
    const chest = j.chest; _t.set(0, 0, 0);
    while (o && o !== chest) { o.updateMatrix(); _t.applyMatrix4(o.matrix); o = o.parent; }
    if (!o) return;
    const sh = j['shoulder' + O], arm = j['arm' + O]; sh.updateMatrix(); _t.applyMatrix4(_mi.copy(sh.matrix).invert());
    solveLimb(arm, j['elbow' + O], D.upper, D.fore + D.hand * 0.55, _t.x, _t.y, _t.z, s * 0.9, -0.8, -0.5);
    // match the weapon hand's turn so the fist closes round the same haft
    const a = j['arm' + W], e = j['elbow' + W], hW = j['hand' + W], shW = j['shoulder' + W];
    _qd.copy(shW.quaternion).multiply(a.quaternion).multiply(e.quaternion).multiply(hW.quaternion);
    j['hand' + O].quaternion.copy(sh.quaternion).multiply(arm.quaternion).multiply(j['elbow' + O].quaternion).invert().multiply(_qd);
  },
  // death(k, st): k 0..1 over actor.deathTime seconds. Picks one of the fighter's deaths (st.deathKind or opts.deaths; gore
  // off allows only collapse and knockback), detaches parts for the gory ones, and sinks the remains at the end.
  deathTime: 2.4,
  death(k, st = REST_STATE) {
    const s = this.s, D = this.D, j = this.j, sc = D.H / 1.6;
    if (!s.dead) this._startDeath(st);
    const dd = s.dead, t = k * this.deathTime, P = this.P, sink = smooth(remap(k, 0.84, 1)) * D.H * 0.5;
    // carry on from the last living pose, letting go of it over a fifth of a second
    const w = smooth(t / 0.2);
    for (let i = 0; i < POSE_KEYS.length; i++) { const key = POSE_KEYS[i]; P[key] = dd.P0[key] * (1 - w); }
    P.by = dd.P0.by; P.kneeOut = dd.P0.kneeOut; P.fxL = dd.P0.fxL; P.fxR = dd.P0.fxR; P.fYawL = dd.P0.fYawL; P.fYawR = dd.P0.fYawR; P.aOutL += 0.15 * w; P.aOutR += 0.15 * w; P.elL += 0.25 * w; P.elR += 0.25 * w;
    P.blink = 0; P.brow = 1; P.eyeY = 0.9 * w; P.jaw = 0.5 * w;
    const kind = dd.kind;
    if (kind === 'collapse') playScaled(DIE.collapse, t, P, sc);
    else if (kind === 'knockback') playScaled(DIE.knockback, t, P, sc);
    else if (kind === 'decap') playScaled(DIE.headless, t, P, sc);
    else if (kind === 'split') playScaled(DIE.legs, t, P, sc);
    else if (kind === 'burst') { P.rootY = Math.max(-D.legLen * 0.8, 0.9 * t - 5.5 * t * t) ; P.rootPitch = -1.2 * sat(t * 2); P.by = -D.legLen * 0.3 * sat(t * 4); }
    if (dd.dir < 0 && (kind === 'decap')) { P.rootRoll = -P.rootRoll; P.rootX = -P.rootX; }
    P.rootY -= sink;
    this.applyPose(P);
    for (let i = 0; i < dd.parts.length; i++) flight(dd.parts[i], t, sink);
    if (kind === 'split') {                                             // the top half slides off and lands on its back
      const u = dd.upper, e = EASE.in(sat(t / 0.75)), b = t > 0.75 ? Math.sin(sat((t - 0.75) / 0.3) * PI) * 0.06 * sc : 0;
      u.o.position.set(u.px + dd.dir * 0.3 * sc * sat(t / 0.75), lerp(u.py, D.depth * 0.9, e) + b - sink, u.pz - 0.45 * sc * sat(t / 0.75) - 0.1 * sc * (1 - Math.exp(-Math.max(0, t - 0.75) * 3)));
      u.o.rotation.set(-1.45 * EASE.io(sat(t / 0.75)) + b, 0, dd.dir * 0.35 * e);
    }
    if (this.mat) { this.mat.emissive.setRGB(0, 0, 0); const d = 1 - 0.25 * sat(t); this.mat.color.setRGB(d, d, d); }
    this.root.visible = k < 0.995;   // the remains are gone once they have sunk
  },
  _startDeath(st) {
    const s = this.s, D = this.D, j = this.j, id = st.u ? st.u.id || 0 : 0, r = rng(this.seed * 31 + id * 7 + 1);
    let list = this.gore ? this.deaths : this.deaths.filter(d => d === 'collapse' || d === 'knockback');
    if (!list.length) list = ['collapse'];
    let kind = st.deathKind && (this.gore || st.deathKind === 'collapse' || st.deathKind === 'knockback') ? st.deathKind : list[Math.floor(r() * list.length) % list.length];
    const dd = s.dead = { kind, parts: [], dir: r() < 0.5 ? -1 : 1, P0: Object.assign({}, this.P), upper: null };
    if (this.pool) { this.root.remove(this.pool); this.pool = null; }
    this.root.updateWorldMatrix(true, true);
    const sc = D.H / 1.6;
    const fling = (name, vx, vy, vz, spin, rad) => {
      const o = j[name]; if (!o) return; this.root.attach(o);
      dd.parts.push({ o, px: o.position.x, py: o.position.y, pz: o.position.z, vx: vx * sc, vy: vy * Math.sqrt(sc), vz: vz * sc, r: rad, w: spin, wx: r.range(-1, 1), wy: r.range(-0.3, 0.3), wz: r.range(-1, 1), q0: o.quaternion.clone() });
      const p = dd.parts[dd.parts.length - 1], n = Math.hypot(p.wx, p.wy, p.wz) || 1; p.wx /= n; p.wy /= n; p.wz /= n;
    };
    if (kind === 'decap') fling('head', dd.dir * r.range(0.4, 1.0), r.range(3.0, 3.8), r.range(-1.4, -0.5), r.range(7, 11), D.R * 0.8);
    if (kind === 'split') { const o = j.spine; this.root.attach(o); dd.upper = { o, px: o.position.x, py: o.position.y, pz: o.position.z }; }
    if (kind === 'burst') {
      fling('head', r.range(-0.8, 0.8), r.range(3.2, 4.2), r.range(-1.2, 0.4), 9, D.R * 0.8);
      fling('armL', r.range(1.1, 1.9), r.range(2, 3.2), r.range(-0.8, 0.8), 8, D.rArm * 1.3); fling('armR', -r.range(1.1, 1.9), r.range(2, 3.2), r.range(-0.8, 0.8), 8, D.rArm * 1.3);
      fling('chest', r.range(-0.5, 0.5), r.range(2.2, 3.0), r.range(-1.5, -0.8), 5, D.depth);
      this.fk.L = this.fk.R = true;
      fling('legL', r.range(0.6, 1.3), r.range(1.5, 2.4), r.range(0.2, 1.1), 6, D.rThigh); fling('legR', -r.range(0.6, 1.3), r.range(1.5, 2.4), r.range(-0.4, 0.9), 6, D.rThigh);
    }
    this.deathKind = kind;
    this.wounds = kind === 'decap' ? [j.neck] : kind === 'split' ? [j.hips] : kind === 'burst' ? [j.hips, j.spine] : [];
  },
});

// =====================================================================================================================
// 8. Gear. Weapons: grip at the origin, length along +Y, cutting edge / front toward +Z. Sizes in paces for a 1.6 fighter;
//    every builder takes { s: scale } and the usual material overrides. Each returns a Group ready for actor.hold().
// =====================================================================================================================
const grip = (len, r, m = MAT.leather) => at(cyl(r, r * 0.9, len, m, 7), 0, len * 0.18, 0);
const sized = (g, o) => { if (o && o.s) g.scale.setScalar(o.s); return g; };
export const GEAR = {
  sword(o = {}) { const L = o.len ?? 0.78, w = o.w ?? 0.075, m = o.mat || MAT.steel;
    return sized(grp(at(blade(L, w, 0.02, m, { tip: 0.18 }), 0, 0.09, 0), at(box(0.035, 0.035, w * 3.4, o.guard || MAT.iron), 0, 0.085, 0), grip(0.16, 0.021), at(ball(0.034, o.guard || MAT.iron), 0, -0.07, 0)), o); },
  dagger(o = {}) { const L = o.len ?? 0.3, m = o.mat || MAT.steel;
    return sized(grp(at(blade(L, 0.06, 0.016, m, { tip: 0.45 }), 0, 0.07, 0), at(box(0.03, 0.025, 0.12, MAT.iron), 0, 0.065, 0), grip(0.12, 0.019, o.grip || MAT.hide)), o); },
  // butcher's chopper: one edge, heavy belly, notched
  cleaver(o = {}) { const L = o.len ?? 0.4, w = o.w ?? 0.15, m = o.mat || MAT.iron;
    return sized(grp(at(blade(L, w, 0.022, m, { single: true, tip: 0.12, belly: 0.25, notch: 0.12, seed: o.seed ?? 4 }), 0, 0.09, 0.02), grip(0.17, 0.022, MAT.wood), at(strap(0.024, 0.02, MAT.rust, { seg: 6 }), 0, 0.085, 0)), o); },
  // axe: o.double for two bits, o.spike for a back spike; len is the haft above the hand
  axe(o = {}) { const L = o.len ?? 0.62, hd = o.head ?? 0.24, m = o.mat || MAT.iron, g = new THREE.Group();
    g.add(at(cyl(0.02, 0.024, L + 0.2, o.haft || MAT.wood, 7), 0, (L - 0.2) / 2 + 0.02, 0));
    const bit = () => loft([[0, -0.05, 0.0], [0, 0.05, 0.0]].length ? [
      [[-0.03, -hd * 0.16, 0], [0.03, -hd * 0.16, 0], [0.03, hd * 0.16, 0], [-0.03, hd * 0.16, 0]],
      [[-0.018, -hd * 0.28, hd * 0.4], [0.018, -hd * 0.28, hd * 0.4], [0.018, hd * 0.3, hd * 0.4], [-0.018, hd * 0.3, hd * 0.4]],
      [[-0.002, -hd * 0.62, hd * 0.82], [0.002, -hd * 0.62, hd * 0.82], [0.002, hd * 0.5, hd * 0.86], [-0.002, hd * 0.5, hd * 0.86]]] : [], m, { flat: true });
    g.add(at(bit(), 0, L - hd * 0.3, 0.012));
    if (o.double) g.add(at(bit(), 0, L - hd * 0.3, -0.012, 0, PI, 0)); else if (o.spike) g.add(at(spike(0.03, hd * 0.5, m, 4), 0, L - hd * 0.3, -0.02, -PI / 2));
    g.add(at(box(0.07, hd * 0.36, 0.06, m, 0.01), 0, L - hd * 0.3, 0)); g.add(at(strap(0.026, 0.03, MAT.leather, { seg: 6 }), 0, 0.1, 0));
    return sized(g, o); },
  // mace or spiked club: o.spikes count, o.r head radius, o.crude for a nailed wooden club
  mace(o = {}) { const L = o.len ?? 0.55, r = o.r ?? 0.085, g = new THREE.Group(), m = o.mat || (o.crude ? MAT.wood : MAT.iron), n = o.spikes ?? 8;
    if (o.crude) g.add(at(taper(L + 0.14, r, 0.024, m, { seg: 7, bulge: r * 0.2, at: 0.15 }), 0, L, 0)); else { g.add(at(cyl(0.02, 0.023, L + 0.14, MAT.wood, 7), 0, L / 2 - 0.07, 0)); g.add(at(blob(r, r * 1.1, r, m, { detail: 1 }), 0, L, 0)); }
    const rr = rng(o.seed ?? 2);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rr() * 0.4, y = L + (o.crude ? -rr() * L * 0.35 : (i % 2 ? 0.035 : -0.035)); g.add(at(spike(r * 0.22, r * 0.75, o.crude ? MAT.rust : MAT.steel, 4), Math.sin(a) * r * 0.8, y, Math.cos(a) * r * 0.8, PI / 2, 0, -a, 1)).rotation.set(Math.cos(a) * PI / 2, 0, -Math.sin(a) * PI / 2); }
    g.add(grip(0.14, 0.024)); return sized(g, o); },
  // two-hand maul. Has a 'grip2' point for the second hand.
  maul(o = {}) { const L = o.len ?? 0.95, g = new THREE.Group(), m = o.mat || MAT.iron, hw = o.head ?? 0.3;
    g.add(at(cyl(0.024, 0.028, L + 0.3, MAT.wood, 7), 0, L / 2 - 0.15, 0));
    g.add(at(box(0.16, 0.17, hw, m, 0.02), 0, L, 0)); g.add(at(box(0.18, 0.19, 0.04, MAT.blackiron, 0.01), 0, L, hw * 0.42)); g.add(at(box(0.18, 0.19, 0.04, MAT.blackiron, 0.01), 0, L, -hw * 0.42));
    g.add(at(strap(0.03, 0.04, MAT.leather, { seg: 6 }), 0, 0, 0)); g.add(at(strap(0.03, 0.04, MAT.leather, { seg: 6 }), 0, 0.42, 0));
    const g2 = new THREE.Group(); g2.name = 'grip2'; g2.position.set(0, o.grip2 ?? 0.42, 0); g2.userData.joint = true; g.add(g2);
    return sized(g, o); },
  // spear: gripped a third of the way up. 'grip2' for two hands.
  spear(o = {}) { const L = o.len ?? 1.7, g = new THREE.Group(), y0 = -L * 0.38;
    g.add(at(cyl(0.017, 0.02, L, o.haft || MAT.wood, 6), 0, y0 + L / 2, 0)); g.add(at(blade(o.tip ?? 0.26, 0.075, 0.02, o.mat || MAT.steel, { tip: 0.6 }), 0, y0 + L, 0));
    g.add(at(strap(0.02, 0.05, MAT.iron, { seg: 6 }), 0, y0 + L - 0.02, 0)); if (o.team) g.add(at(strip(0.05, 0.22, MAT.cloth(o.team), { ragged: 0.6, taper: 0.6 }), 0.02, y0 + L - 0.06, 0));
    const g2 = new THREE.Group(); g2.name = 'grip2'; g2.position.set(0, 0.45, 0); g2.userData.joint = true; g.add(g2);
    return sized(g, o); },
  // staff: o.top 'skull' | 'crook' | 'orb' (glowing, o.glow hex) | 'fork'
  staff(o = {}) { const L = o.len ?? 1.5, g = new THREE.Group(), y0 = -L * 0.45, top = o.top || 'skull';
    g.add(at(taper(L, 0.022, 0.016, o.mat || MAT.darkwood, { seg: 6 }), 0, y0 + L, 0));
    if (top === 'skull') { g.add(at(blob(0.075, 0.085, 0.09, MAT.bone, { detail: 1 }), 0, y0 + L + 0.06, 0.01)); g.add(at(box(0.07, 0.04, 0.05, MAT.oldbone, 0.01), 0, y0 + L - 0.005, 0.04)); for (const s of [1, -1]) g.add(at(ball(0.022, MAT.dark, 1), s * 0.03, y0 + L + 0.07, 0.075)); }
    if (top === 'orb') { g.add(at(ball(0.07, MAT.glow(o.glow ?? 0x9b4dff, 1.2), 2), 0, y0 + L + 0.08, 0)); for (let i = 0; i < 3; i++) g.add(at(spike(0.012, 0.13, MAT.iron, 4), Math.sin(i * 2.1) * 0.06, y0 + L - 0.02, Math.cos(i * 2.1) * 0.06, Math.cos(i * 2.1) * -0.35, 0, Math.sin(i * 2.1) * 0.35)); }
    if (top === 'crook') g.add(at(rope([[0, 0, 0], [0, 0.12, 0.02], [0, 0.2, 0.1], [0, 0.14, 0.19], [0, 0.05, 0.16]], 0.018, o.mat || MAT.darkwood), 0, y0 + L - 0.02, 0));
    if (top === 'fork') for (const s of [1, -1]) g.add(at(spike(0.014, 0.24, MAT.iron, 4), 0, y0 + L - 0.02, s * 0.03, s * 0.25));
    g.add(at(strap(0.024, 0.1, MAT.leather, { seg: 6 }), 0, 0, 0));
    return sized(g, o); },
  // bow for the LEFT hand. The string draws with the pose channel `draw` (the bow attack drives it).
  bow(o = {}) { const hb = (o.h ?? 1.05) / 2, g = new THREE.Group(), m = o.mat || MAT.darkwood, zt = -hb * 0.22;
    g.add(rope([[0, -hb, zt], [0, -hb * 0.6, 0.02], [0, 0, 0.06], [0, hb * 0.6, 0.02], [0, hb, zt]], 0.017, m, 6)); g.add(at(strap(0.022, 0.12, MAT.leather, { seg: 6 }), 0, 0, 0.06));
    for (const up of [1, -1]) { const sj = new THREE.Group(); sj.name = 'bowstring'; sj.userData = { joint: true, hb, pull: o.pull ?? hb * 0.85, up }; sj.position.set(0, up * hb, zt);
      const st = cyl(0.004, 0.004, hb, MAT.rope, 4); st.position.y = -up * hb / 2; sj.add(st); g.add(sj); }
    return sized(g, o); },
  // crossbow: shoots along +Z (hold with the forearm level: HOLDS.aim).
  crossbow(o = {}) { const L = o.len ?? 0.55, g = new THREE.Group(), w = o.w ?? 0.5;
    g.add(at(box(0.05, 0.06, L, MAT.wood, 0.012), 0, 0.045, L * 0.12)); g.add(at(box(0.04, 0.1, 0.05, MAT.wood, 0.01), 0, -0.02, -0.02, 0.3));
    g.add(at(rope([[-w / 2, 0, -0.09], [-w * 0.3, 0, -0.01], [0, 0, 0.02], [w * 0.3, 0, -0.01], [w / 2, 0, -0.09]], 0.016, o.mat || MAT.iron, 5), 0, 0.055, L * 0.55));
    g.add(at(cyl(0.004, 0.004, w, MAT.rope, 4), 0, 0.06, L * 0.55 - 0.09, 0, 0, PI / 2)); g.add(at(blade(0.26, 0.03, 0.012, MAT.steel, { tip: 0.5 }), 0, 0.085, L * 0.42, PI / 2));
    g.add(at(strap(0.035, 0.012, MAT.iron, { seg: 6 }), 0, 0.045, L * 0.64, PI / 2));
    return sized(g, o); },
  // shield, facing +Z. kind 'round' | 'kite' | 'tower' | 'plank'. Carries the team colour.
  shield(o = {}) { const kind = o.kind || 'round', r = o.r ?? 0.3, g = new THREE.Group(), team = MAT.paint(o.team, 0.8), m = o.mat || MAT.iron;
    if (kind === 'round') {
      g.add(at(lathe([[0.001, 0.05], [r * 0.5, 0.04], [r * 0.9, 0.015], [r, 0], [r * 0.9, -0.012], [0.001, -0.012]], o.face || MAT.wood, 16), 0, 0, 0, PI / 2));
      g.add(at(lathe([[r * 0.3, 0.048], [r * 0.62, 0.036], [r * 0.62, 0.03], [r * 0.3, 0.04]], team, 16), 0, 0, 0.004, PI / 2));
      g.add(at(strap(r, 0.03, m, { seg: 16, thick: 0.012 }), 0, 0, 0.008, PI / 2)); g.add(at(blob(r * 0.26, r * 0.26, r * 0.2, m, { detail: 1 }), 0, 0, 0.05)); g.add(at(rivets(8, r * 0.82, 0.014, m), 0, 0, 0.026, PI / 2));
    } else if (kind === 'kite') {
      const h = r * 2.6, pts = k => [[-r * k, h * 0.38, 0], [r * k, h * 0.38, 0], [r * 1.05 * k, h * 0.1, 0], [r * 0.5 * k, -h * 0.35, 0], [0, -h * 0.62, 0], [-r * 0.5 * k, -h * 0.35, 0], [-r * 1.05 * k, h * 0.1, 0]];
      g.add(loft([pts(1).map(p => [p[0], p[1], -0.015]), pts(1).map(p => [p[0], p[1], 0.012]), pts(0.86).map(p => [p[0], p[1] * 0.9, 0.035])], m, { flat: true }));
      g.add(at(loft([pts(0.8).map(p => [p[0], p[1] * 0.86, 0]), pts(0.74).map(p => [p[0], p[1] * 0.8, 0.012])], team, { flat: true }), 0, 0, 0.028)); g.add(at(blob(r * 0.22, r * 0.22, r * 0.16, MAT.steel, { detail: 1 }), 0, h * 0.06, 0.05));
    } else if (kind === 'tower') {
      const h = r * 3.2; g.add(at(plate(r * 1.5, h, 1.5, o.face || MAT.wood, { thick: 0.03, bulge: 0.02, seg: 6 }), 0, 0, -r * 1.42));
      for (const y of [-0.42, 0, 0.42]) g.add(at(plate(r * 1.53, h * 0.07, 1.56, m, { thick: 0.02, bulge: 0, seg: 6 }), 0, y * h, -r * 1.42)); g.add(at(plate(r * 1.52, h * 0.3, 0.7, team, { thick: 0.01, bulge: 0, seg: 4 }), 0, h * 0.2, -r * 1.42));
    } else {
      const h = r * 2.4; for (let i = 0; i < 4; i++) g.add(at(box(r * 0.48, h * (0.9 + (i % 2) * 0.1), 0.035, o.face || MAT.wood, 0.008), (i - 1.5) * r * 0.5, (i % 2) * 0.03, 0, 0, 0, (i - 1.5) * 0.02));
      for (const y of [-0.3, 0.3]) g.add(at(box(r * 2.05, 0.06, 0.02, m, 0.006), 0, y * h, 0.026)); g.add(at(box(r * 1.2, r * 0.5, 0.01, team, 0), 0, 0, 0.02)); g.add(at(studs(6, [-r * 0.9, h * 0.3, 0.04], [r * 0.9, h * 0.3, 0.04], 0.014, m)));
    }
    return sized(g, o); },
  skull(o = {}) { const r = o.r ?? 0.08, g = new THREE.Group(), m = o.mat || MAT.bone;                   // trophy skull, hanging from its crown at the origin
    g.add(at(blob(r * 0.85, r, r * 0.95, m, { detail: 1 }), 0, -r, 0)); g.add(at(box(r * 0.9, r * 0.5, r * 0.6, MAT.oldbone, r * 0.1), 0, -r * 1.85, r * 0.35));
    for (const s of [1, -1]) g.add(at(ball(r * 0.27, MAT.dark, 1), s * r * 0.36, -r * 1.0, r * 0.78)); return sized(g, o); },
  pouch(o = {}) { const r = o.r ?? 0.06; return sized(grp(at(blob(r, r * 1.2, r * 0.7, o.mat || MAT.leather, { detail: 1 }), 0, -r * 1.1, 0), at(box(r * 1.5, r * 0.5, r * 1.1, MAT.hide, r * 0.1), 0, -r * 0.5, 0.01)), o); },
  quiver(o = {}) { const g = new THREE.Group(); g.add(at(cyl(0.055, 0.045, 0.42, MAT.leather, 7), 0, 0, 0)); for (let i = 0; i < 4; i++) { g.add(at(cyl(0.005, 0.005, 0.2, MAT.bone, 4), (i - 1.5) * 0.018, 0.28, (i % 2) * 0.02 - 0.01)); g.add(at(box(0.03, 0.07, 0.004, MAT.cloth(o.team), 0), (i - 1.5) * 0.018, 0.36, (i % 2) * 0.02 - 0.01, 0, i)); } return sized(g, o); },
};

// ---- Things a Humanoid can wear. Each fits itself to the body and returns the actor, so calls chain.
Object.assign(Humanoid.prototype, {
  // helm(kind, { mat, team, trim }): 'pot' | 'nasal' | 'kettle' | 'great' (hides the face) | 'horned' | 'spiked' | 'hood' | 'cap' (leather)
  helm(kind = 'pot', o = {}) {
    const R = this.D.R, F = this.face || { cy: R * 0.9, cz: R * 0.1 }, m = o.mat || (kind === 'hood' ? MAT.cloth(o.team ?? this.team, 0.7) : kind === 'cap' ? MAT.leather : MAT.iron), trim = o.trim || MAT.blackiron, g = new THREE.Group();
    const dome = (rx, low, mm = m) => { const pts = []; for (let i = 0; i <= 7; i++) { const a = lerp(-low, PI / 2, i / 7); pts.push([Math.cos(a) * rx, Math.sin(a) * rx * 1.08]); } return lathe(pts, mm, 14, { flat: 1.1 }); };
    if (kind === 'great') { g.add(at(lathe([[R * 0.86, -R * 1.02], [R * 0.95, -R * 0.2], [R * 0.93, R * 0.55], [R * 0.6, R * 0.95], [0.001, R * 1.02]], m, 12, { flat: 1.08 }), 0, 0, 0)); g.add(at(box(R * 1.3, R * 0.09, R * 0.3, MAT.dark, 0), 0, R * 0.12, R * 0.9)); g.add(at(box(R * 0.09, R * 1.1, R * 0.08, trim, 0.01), 0, -R * 0.3, R * 1.0)); g.add(at(strap(R * 0.95, R * 0.1, trim, { seg: 12, flat: 1.08 }), 0, R * 0.55, 0)); g.add(at(rivets(8, R * 0.97, R * 0.045, trim, { y: -R * 0.85, flat: 1.08 }), 0, 0, 0)); }
    else if (kind === 'hood') { g.add(at(blob(R * 1.0, R * 1.08, R * 1.1, m, { detail: 2, deform(p, u) { if (u.z > 0.35 && u.y < 0.55) { p.z = Math.min(p.z, R * 0.45); } if (u.y < -0.5) p.x *= 1.15; if (u.z < 0 && u.y > 0.3) p.z -= R * 0.25 * u.y; } }), 0, -R * 0.05, -R * 0.08)); g.add(at(strap(R * 0.8, R * 0.5, m, { seg: 10, flat: 0.9, thick: R * 0.1 }), 0, -R * 0.95, 0)); }
    else {
      g.add(at(dome(R * 0.93, kind === 'cap' ? 0.05 : 0.18), 0, R * 0.12, -R * 0.03)); g.add(at(strap(R * 0.93, R * 0.12, trim, { seg: 14, flat: 1.1 }), 0, R * 0.1, -R * 0.03));
      if (kind === 'nasal' || kind === 'horned' || kind === 'spiked') g.add(at(box(R * 0.16, R * 0.62, R * 0.07, trim, R * 0.02), 0, -R * 0.14, R * 0.98, -0.08));
      if (kind === 'kettle') g.add(at(lathe([[R * 0.9, R * 0.02], [R * 1.5, -R * 0.2], [R * 1.52, -R * 0.24], [R * 0.9, -R * 0.03]], m, 14, { flat: 1.08 }), 0, R * 0.14, -R * 0.03));
      if (kind === 'horned') for (const s of [1, -1]) g.add(at(rope([[0, 0, 0], [s * R * 0.35, R * 0.12, 0], [s * R * 0.6, R * 0.45, 0.02], [s * R * 0.62, R * 0.85, 0.06]], R * 0.11, MAT.oldbone, 6), s * R * 0.78, R * 0.38, -R * 0.05));
      if (kind === 'spiked') g.add(at(spike(R * 0.14, R * 0.6, trim, 6), 0, R * 1.08, -R * 0.03));
      if (kind !== 'cap') g.add(at(rivets(10, R * 0.95, R * 0.04, trim, { y: R * 0.1, flat: 1.1 }), 0, 0, -R * 0.03));
    }
    if (o.crest) g.add(at(strip(R * 0.5, R * 1.1, MAT.cloth(o.team ?? this.team), { taper: 0.6, ragged: 0.6 }), 0, R * 1.05, -R * 0.2, -0.35));
    this.j.helm.add(g); return this;
  },
  // pauldron('L' | 'R' | 'both', { mat, size, spikes, rim, layers })
  pauldron(side = 'both', o = {}) {
    const D = this.D, r = D.rArm * 1.5 * (o.size ?? 1), m = o.mat || MAT.iron;
    for (const S of SIDES) if (side === 'both' || side === S) {
      const s = S === 'L' ? 1 : -1, g = new THREE.Group();
      for (let i = 0; i < (o.layers ?? 1); i++) g.add(at(blob(r * (1 - i * 0.12), r * 0.62, r * 1.08, m, { detail: 2, deform(p, u) { if (u.y < -0.1) p.y = -0.1 * r * 0.62 + (p.y + 0.1 * r * 0.62) * 0.25; p.x += s * Math.max(0, -u.y) * 0; } }), s * i * r * 0.32, -i * r * 0.2, 0, 0, 0, -s * i * 0.35));
      if (o.rim !== false) g.add(at(strap(r * 0.99, r * 0.09, o.trim || MAT.blackiron, { seg: 12, flat: 1.05 }), 0, -r * 0.07, 0));
      for (let i = 0; i < (o.spikes ?? 0); i++) { const a = (i - ((o.spikes - 1) / 2)) * 0.6; g.add(at(spike(r * 0.16, r * 0.7, o.trim || MAT.steel, 5), s * r * 0.3, r * 0.5, Math.sin(a) * r * 0.6, Math.sin(a) * 0.5, 0, -s * 0.5)); }
      this.rig.add('shoulder' + S, g, s * (D.sh * 0.5 + D.rArm * 0.35), D.rArm * 0.75, 0, 0, 0, -s * 0.28);
    } return this;
  },
  // cuirass({ mat, trim, team (painted stripe), back = true }): breastplate over the chest, with a belly plate for fat men
  cuirass(o = {}) {
    const D = this.D, m = o.mat || MAT.iron, trim = o.trim || MAT.blackiron;
    this.rig.add('chest', blob(D.sh * 1.07, D.T * 0.4, D.depth * 1.22, m, { detail: 3, deform(p, u) { if (u.y < 0) p.x *= 1 + u.y * 0.2; if (u.z > 0) p.z *= 1 + 0.2 * sat(u.y + 0.3); else p.z *= o.back === false ? 0.7 : 0.95; if (u.y < -0.62) p.y = -0.62 * D.T * 0.4; if (u.y > 0.8) p.y = 0.8 * D.T * 0.4 + (p.y - 0.8 * D.T * 0.4) * 0.3; if (u.z > 0.2 && Math.abs(u.x) < 0.12) p.z += D.depth * 0.06; } }), 0, D.T * 0.2, 0.012 * D.H);
    this.rig.add('chest', strap(D.sh * 0.84, D.T * 0.06, trim, { seg: 14, flat: D.depth * 1.25 / (D.sh * 0.84) }), 0, D.T * -0.04, 0.012 * D.H);
    if (o.team) this.rig.add('chest', plate(D.sh * 0.5, D.T * 0.3, 1.0, MAT.paint(o.team ?? this.team, 0.8), { thick: 0.004, bulge: 0.1, seg: 4 }), 0, D.T * 0.25, D.depth * 1.28 - D.sh * 0.5 + 0.012 * D.H, 0, 0, 0, [1, 1, 1]);
    return this;
  },
  // bracers({ mat, spikes }) and greaves({ mat, knee }) and gauntlet-style straps
  bracers(o = {}) { const D = this.D, m = o.mat || MAT.leather; return this.both('elbow', s => { const g = grp(at(taper(D.fore * 0.58, D.rFore * 1.2, D.rWrist * 1.32, m, { capTop: false, capBot: false, seg: 8 }), 0, -D.fore * 0.3, 0), at(strap(D.rFore * 1.22, D.fore * 0.06, o.trim || MAT.iron, { seg: 8 }), 0, -D.fore * 0.32, 0), at(strap(D.rWrist * 1.36, D.fore * 0.06, o.trim || MAT.iron, { seg: 8 }), 0, -D.fore * 0.86, 0)); for (let i = 0; i < (o.spikes ?? 0); i++) g.add(at(spike(D.rFore * 0.25, D.rFore * 1.1, MAT.steel, 4), s * D.rFore * 1.0, -D.fore * (0.4 + i * 0.2), 0, 0, 0, -s * PI / 2)); return g; }); },
  greaves(o = {}) { const D = this.D, m = o.mat || MAT.iron; return this.both('knee', s => grp(at(plate(D.rKnee * 1.25, D.shin * 0.72, 3.4, m, { top: 1.05, bot: 0.8, bulge: 0.18, seg: 7, thick: D.rKnee * 0.12 }), 0, -D.shin * 0.48, 0), o.knee === false ? null : at(blob(D.rKnee * 1.15, D.rKnee * 1.15, D.rKnee * 0.8, o.trim || m, { detail: 1 }), 0, -D.rKnee * 0.1, D.rKnee * 0.75))); },
  // belt({ mat, buckle, w }): round the hips. Hang things from it with dangle('belt', ...).
  belt(o = {}) { const D = this.D, rx = (D.hip + D.rThigh) * (1.02 + D.belly * 0.4), w = o.w ?? D.H * 0.035; this.rig.add('belt', strap(rx, w, o.mat || MAT.leather, { seg: 14, flat: D.depth * (1.02 + D.belly * 0.9) / rx, thick: 0.014 }), 0, 0, D.belly * D.depth * 0.25);
    if (o.buckle !== false) this.rig.add('belt', box(w * 1.5, w * 1.5, 0.02, o.buckle || MAT.brass, 0.006), 0, 0, D.depth * (1.04 + D.belly * 0.9) + D.belly * D.depth * 0.25 + 0.012); return this; },
  // tabard({ team, w, len, back = true, mat, segs }): hanging cloth front (and back) in the team colour; swings as he moves
  tabard(o = {}) { const D = this.D, w = o.w ?? D.hip * 2.1, len = o.len ?? D.thigh * 1.15, mat = o.mat || MAT.cloth(o.team ?? this.team), zf = D.depth * (0.98 + D.belly * 0.9) + D.belly * D.depth * 0.25;
    this.cloth('belt', { w, len, mat, segs: o.segs ?? 2, z: zf, ry: 0, ragged: o.ragged ?? 0.5, taper: o.taper ?? 0.85 });
    if (o.back !== false) this.cloth('belt', { w: w * 1.05, len: len * (o.backLen ?? 1.1), mat: o.backMat || mat, segs: o.segs ?? 2, z: -D.depth * 0.98, ry: PI, ragged: o.ragged ?? 0.5, taper: o.taper ?? 0.85 }); return this; },
  // skirt({ n, len, mat, w }): a ring of short hanging straps round the hips (static: keep it shorter than half the thigh)
  skirt(o = {}) { const D = this.D, n = o.n ?? 9, rx = (D.hip + D.rThigh) * 1.06, rz = D.depth * 1.05, len = o.len ?? D.thigh * 0.5, r = rng(this.seed + 9);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.35; this.rig.add('belt', strip(o.w ?? rx * 5.2 / n, len * r.range(0.85, 1.1), o.mat || MAT.leather, { taper: 0.8, ragged: o.ragged ?? 0.2, seed: i, thick: 0.016 }), Math.sin(a) * rx, 0, Math.cos(a) * rz, -0.16, a, 0); } return this; },
  // cape({ team, w, len, mat }): from the shoulders down the back
  cape(o = {}) { const D = this.D; return this.cloth('chest', { w: o.w ?? D.sh * 1.7, len: o.len ?? D.T + D.thigh * 0.9, mat: o.mat || MAT.cloth(o.team ?? this.team, 0.8), segs: o.segs ?? 3, y: D.T * 0.42, z: -D.depth * 0.95, ry: PI, taper: o.taper ?? 1.15, ragged: o.ragged ?? 0.6, rest: 0.1, stiff: 0.7 }); },
  // wraps('elbow' | 'knee' | 'arm' | 'leg', { mat, n }): rag or leather bindings round both limbs
  wraps(joint = 'elbow', o = {}) { const D = this.D, len = joint === 'elbow' ? D.fore : joint === 'knee' ? D.shin : joint === 'arm' ? D.upper : D.thigh, r0 = joint === 'elbow' ? D.rFore : joint === 'knee' ? D.rKnee : joint === 'arm' ? D.rArm : D.rThigh, r1 = joint === 'elbow' ? D.rWrist : joint === 'knee' ? D.rAnkle : r0 * 0.85, n = o.n ?? 3;
    return this.both(joint, () => { const g = new THREE.Group(); for (let i = 0; i < n; i++) { const k = (o.from ?? 0.35) + (o.span ?? 0.5) * (n === 1 ? 0 : i / (n - 1)); g.add(at(strap(lerp(r0, r1, k) * 1.08, len * 0.085, o.mat || MAT.rag(), { seg: 8 }), 0, -len * k, 0, 0.1 * (i % 2 ? 1 : -1), 0, 0.12 * (i % 2 ? -1 : 1))); } return g; }); },
});

// =====================================================================================================================
// 9. Shared actor pieces for non-human fighters
// =====================================================================================================================
// Hit flash, frost, fire and rage on an actor's own paint material. rage 0..1.
export function surfaceFx(m, st, rage = 0, seed = 0) {
  if (!m) return;
  // Kept low: emissive is added flat, so a strong value turns a fighter under steady blows or standing in fire into a
  // shapeless salmon cut-out. The flash should pop for a blink and leave the form readable.
  const h = st.hurt ?? 9, f = h < 0.1 ? (1 - h / 0.1) * (1 - h / 0.1) : 0, b = st.burning ? 0.55 + 0.45 * Math.sin(st.t * 23 + seed) : 0;
  m.emissive.setRGB(f * 0.15 + b * 0.075, f * 0.035 + b * 0.02, f * 0.02);
  if (st.frozen) { m.color.setRGB(0.6, 0.86, 1.3); m.roughness = 0.45; } else { m.color.setRGB(1 + 0.2 * rage, 1 - 0.2 * rage, 1 - 0.25 * rage); m.roughness = 1; }
}
const POOL_GEO = new THREE.CircleGeometry(1, 20);
const POOL_MAT = { blood: new THREE.MeshStandardMaterial({ color: 0x3d0305, roughness: 0.3, envMapIntensity: 0.25 }), ash: new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 1 }) };
// The pool a fighter climbs out of while st.spawn < 1 (blood, or ash with gore off). Call every update; it cleans up after itself.
export function spawnPool(actor, sp, scale = 1) {
  if (sp >= 1) { if (actor.pool) { actor.root.remove(actor.pool); actor.pool = null; } return; }
  if (actor.o && actor.o.pool === false) return;
  if (!actor.pool) { actor.pool = new THREE.Mesh(POOL_GEO, actor.gore === false ? POOL_MAT.ash : POOL_MAT.blood); actor.pool.rotation.x = -PI / 2; actor.pool.position.y = 0.012; actor.pool.userData.keep = true; actor.pool.receiveShadow = true; actor.root.add(actor.pool); }
  const k = smooth(remap(sp, 0, 0.22)) * (1 - smooth(remap(sp, 0.8, 1))), r = actor.radius * 1.35 * k / scale + 0.001;
  actor.pool.scale.set(r, r, 1);
}
// Throw a joint off the body (deaths). Returns a part for flightPart(). Speeds in paces/second; spin in radians/second.
export function flingPart(root, joint, vx, vy, vz, spin, floorR, r = Math.random) {
  root.attach(joint);
  const p = { o: joint, px: joint.position.x, py: joint.position.y, pz: joint.position.z, vx, vy, vz, r: floorR, w: spin, wx: r() * 2 - 1, wy: r() * 0.6 - 0.3, wz: r() * 2 - 1, q0: joint.quaternion.clone() };
  const n = Math.hypot(p.wx, p.wy, p.wz) || 1; p.wx /= n; p.wy /= n; p.wz /= n; return p;
}
export const flightPart = flight;   // flightPart(part, secondsSinceThrown, sink): gravity, two bounces, comes to rest
// A lagging chain (tail, plait, tentacle, spine): makeChain(rig, parentJoint, { name, n, len, x, y, z, droop }) -> chain;
// each frame chain.swing(dt, sideways, upDown, wag) where the first two are how hard the base is being thrown about.
export function makeChain(rig, parent, o = {}) {
  const n = o.n ?? 4, seg = (o.len ?? 0.5) / n, names = []; let p = parent;
  for (let i = 0; i < n; i++) { const nm = (o.name || 'tail') + i; rig.joint(nm, p, i ? 0 : o.x ?? 0, i ? 0 : o.y ?? 0, i ? -seg : o.z ?? 0); names.push(nm); p = nm; }
  return bindChain(rig, { names, seg, droop: o.droop ?? 0.25, stiff: o.stiff ?? 1 });
}
function bindChain(rig, c) {
  const J = c.names.map(n => rig.j[n]), S = c.names.map(() => [spring(), spring()]);
  return Object.assign({}, c, { joints: J,
    swing(dt, side = 0, up = 0, wag = 0) {
      for (let i = 0; i < J.length; i++) { const f = 1 / (1 + i * 0.5), k = 60 * c.stiff * f;
        J[i].rotation.y = clamp(S[i][0].step(side * 0.5 + wag * (i + 1) * 0.3, dt, k, 6), -1, 1); J[i].rotation.x = clamp(S[i][1].step((i === 0 ? c.droop * 1.5 : c.droop) + up * 0.5, dt, k, 6), -1.2, 1.2); }
    } });
}
// Wing beat: flap(out, phase 0..1, amp) -> out.inner (wing root lift, + up), out.outer (tip, trailing a beat behind and
// folding on the way up), out.bob (body rises on the down-stroke). For anything with wings that is not a kit Flyer.
export function flap(out, phase, amp = 1) {
  const a = phase * TAU, up = Math.sin(a);
  out.inner = amp * (0.15 + 0.75 * up); out.outer = amp * (0.55 * Math.sin(a - 1.0) - 0.35 * Math.max(0, Math.cos(a))); out.bob = -0.5 * amp * Math.cos(a - 0.3);
  return out;
}

// =====================================================================================================================
// 10. Quadruped
// =====================================================================================================================
const Q_KEYS = ['rootX', 'rootY', 'rootZ', 'rootPitch', 'rootYaw', 'rootRoll', 'bx', 'by', 'bz', 'pitch', 'yaw', 'roll', 'cPitch', 'cYaw', 'cRoll', 'hPitch', 'hYaw', 'hRoll',
  'nPitch', 'nYaw', 'hdPitch', 'hdYaw', 'hdRoll', 'jaw', 'blink', 'brow', 'eyeX', 'eyeY', 'tailUp', 'wag',
  'fxFL', 'fyFL', 'fzFL', 'fxFR', 'fyFR', 'fzFR', 'fxBL', 'fyBL', 'fzBL', 'fxBR', 'fyBR', 'fzBR'];
const LEGS4 = ['FL', 'FR', 'BL', 'BR'], LEG_KEYS = LEGS4.map(n => ['fx' + n, 'fy' + n, 'fz' + n]);
const Q_LEN = ['rootX', 'rootY', 'rootZ', 'bx', 'by', 'bz', 'fxFL', 'fyFL', 'fzFL', 'fxFR', 'fyFR', 'fzFR', 'fxBL', 'fyBL', 'fzBL', 'fxBR', 'fyBR', 'fzBR'];
// Beast attacks (same phase rule as ATTACKS: the blow lands at 1). Lengths are for a beast 0.7 paces at the shoulder.
export const BEAST_ATTACKS = {
  bite: move([
    [0.55, 'out', { bz: -0.14, by: -0.1, pitch: -0.12, nPitch: -0.3, hdPitch: -0.2, jaw: 1, cPitch: 0.1, fzFL: 0.06, fzFR: 0.06, tailUp: 0.6, brow: -1 }],
    [1.0, 'in', { bz: 0.3, by: -0.04, pitch: 0.1, nPitch: 0.12, hdPitch: 0.05, jaw: 0.05, fzFL: 0.2, fzFR: 0.12, fzBL: -0.1, fzBR: -0.1, tailUp: -0.2 }],
    [1.2, 'out', { hdRoll: 0.5, hdYaw: 0.3, nYaw: 0.2, bz: 0.26 }], [1.35, 'io', { hdRoll: -0.5, hdYaw: -0.3, nYaw: -0.2 }],
    [1.6, 'io', { hdRoll: 0, hdYaw: 0, nYaw: 0, bz: 0.08, pitch: 0, nPitch: 0, by: 0, fzFL: 0.05, fzFR: 0.03, fzBL: 0, fzBR: 0, tailUp: 0 }],
  ]),
  pounce: move([
    [0.5, 'out', { by: -0.16, bz: -0.12, pitch: 0.1, hPitch: 0.2, nPitch: -0.2, jaw: 0.6, tailUp: 0.5, brow: -1 }],
    [0.8, 'in', { by: 0.14, bz: 0.1, pitch: -0.6, fyFL: 0.4, fyFR: 0.45, fzFL: 0.25, fzFR: 0.3, nPitch: 0.3, jaw: 1 }],
    [1.0, 'in', { by: -0.06, bz: 0.32, pitch: 0.2, fyFL: 0, fyFR: 0, fzFL: 0.4, fzFR: 0.36, nPitch: 0.4, jaw: 0.1, fzBL: -0.1, fzBR: -0.1 }],
    [1.2, 'out', { by: -0.12, pitch: 0.26 }],
    [1.6, 'io', { by: 0, bz: 0.08, pitch: 0, fzFL: 0.06, fzFR: 0.04, fzBL: 0, fzBR: 0, nPitch: 0, jaw: 0, tailUp: 0 }],
  ]),
  ram: move([
    [0.55, 'out', { bz: -0.16, by: -0.06, nPitch: 0.5, hdPitch: 0.5, pitch: 0.08, fzFL: -0.08, fzFR: -0.08, brow: -1 }],
    [1.0, 'in', { bz: 0.34, by: -0.02, nPitch: 0.2, hdPitch: -0.3, pitch: -0.1, fzFL: 0.2, fzFR: 0.2, fzBL: -0.12, fzBR: -0.12 }],
    [1.2, 'out', { hdPitch: -0.6, nPitch: -0.2, bz: 0.3 }],
    [1.6, 'io', { bz: 0.06, by: 0, nPitch: 0, hdPitch: 0, pitch: 0, fzFL: 0.04, fzFR: 0.04, fzBL: 0, fzBR: 0 }],
  ]),
};
const Q_DIE = {
  collapse: move([
    [0.15, 'out', { by: 0.03, nPitch: -0.5, jaw: 1, pitch: -0.1 }],
    [0.5, 'in', { by: -0.3, fxFL: 0.12, fxFR: 0.12, fxBL: 0.1, fxBR: 0.1, fzFL: 0.12, fzFR: 0.12, fzBL: -0.1, fzBR: -0.1, nPitch: 0.5, hdPitch: 0.3, jaw: 0.4, tailUp: -0.5 }],
    [0.95, 'in', { rootRoll: 1.5, rootY: 0.14, by: -0.12, fxFL: 0, fxFR: 0, fxBL: 0, fxBR: 0, fzFL: 0.2, fzFR: 0.1, fzBL: -0.2, fzBR: -0.08, fyFR: 0.1, fyBR: 0.12, nPitch: 0.2, hdRoll: 0.3, blink: 1 }],
    [1.05, 'out', { rootRoll: 1.42, rootY: 0.17 }], [1.2, 'in', { rootRoll: 1.52, rootY: 0.13 }],
  ], 99),
  knockback: move([
    [0.12, 'out', { rootZ: -0.15, rootY: 0.18, rootPitch: -0.3, nPitch: 0.4, jaw: 1, fyFL: 0.2, fyFR: 0.25, fzFL: 0.2, fzFR: 0.15 }],
    [0.5, 'lin', { rootZ: -0.6, rootY: 0.24, rootPitch: -0.45, rootRoll: 0.9, fyBL: 0.2, fyBR: 0.15 }],
    [0.75, 'in', { rootZ: -0.85, rootY: 0.13, rootPitch: -0.1, rootRoll: 1.5, by: -0.1, fzFL: 0.2, fzFR: 0.1, fzBL: -0.15, fzBR: -0.05, fyFL: 0.05, fyFR: 0.1, fyBL: 0.02, fyBR: 0.1, nPitch: -0.3 }],
    [0.9, 'out', { rootZ: -0.97, rootY: 0.22, rootRoll: 1.4 }], [1.1, 'in', { rootZ: -1.05, rootY: 0.13, rootRoll: 1.55, blink: 1, nPitch: 0.2 }],
  ], 99),
};
function quadDims(o) {
  const h = o.height ?? 0.7, L = o.length ?? h * 1.25, b = o.bulk ?? 1, paw = 0.07 * h * (o.paws ?? 1), seg = (h - paw) * 0.53;
  return { h, L, b, paw, upper: seg, lower: seg, rc: 0.26 * h * b, rh: 0.2 * h * b, wF: 0.17 * h * b * (o.stance ?? 1), wB: 0.15 * h * b * (o.stance ?? 1), rLeg: 0.075 * h * (0.4 + 0.6 * b),
    neck: (o.neck ?? 0.4) * h, hr: 0.2 * h * (o.head ?? 1), tail: (o.tail ?? 0.8) * h, tailN: o.tailSegs ?? 4 };
}
// makeQuadruped(opts) -> a four-legged actor still open for building (add parts, then finish()).
// opts: { team, gore, seed, height 0.7 (at the shoulder), length, bulk 1, head 1, neck 0.4, tail 0.8 (0 for none), tailSegs,
//   paws 1, stance 1, radius, hide: material, body: false (bring your own meshes), beastHead: false (bring your own head)
//   or { snout 1, ears 1, fangs 1, eyes: hex glow | null, jaw 1 }, attack: 'bite' | 'pounce' | 'ram' | move() | [..],
//   gait: { stride 1, bob 1, sway 1, lope 1 (how soon it breaks into a gallop) }, deaths: ['collapse', 'knockback', 'burst'] }
// Joints: body, trunk, chest, hips, neck, head, jaw, legFL/FR/BL/BR, kneeFL.., footFL.., tail0.., back (socket on the spine).
export class Quadruped {
  constructor(o = {}, from) {
    this.o = o; const D = this.D = quadDims(o);
    this.team = o.team || 'me'; this.gore = o.gore !== false; this.seed = o.seed ?? 1; this.height = D.h + D.rc + D.hr; this.radius = o.radius ?? D.L * 0.42;
    this.gait = Object.assign({ stride: 1, bob: 1, sway: 1, lope: 1 }, o.gait);
    this.attacks = (Array.isArray(o.attack) ? o.attack : [o.attack || 'bite']).map(a => (typeof a === 'string' ? BEAST_ATTACKS[a] : a));
    this.deaths = o.deaths || ['collapse', 'knockback', 'burst'];
    this.P = {}; for (const k of Q_KEYS) this.P[k] = 0;
    this.s = { t: 0, phase: this.seed * 0.31 % 1, move: 0, run: 0, atk: -1, atkN: -1, stun: 0, rage: 0, scale: 1, dead: null, lastYaw: 0, lastBy: 0 };
    if (from) { this.rig = new Rig(from.root.clone(true)); this.done = true; this.tailNames = from.tailNames; }
    else { this.rig = new Rig(); this.rig.root.name = 'actor'; this._skeleton(); if (o.body !== false) this._anatomy(); if (o.beastHead !== false) this._head(o.beastHead || {}); }
    this.root = this.rig.root; this.j = this.rig.j;
  }
  _skeleton() {
    const g = this.rig, D = this.D;
    g.joint('body'); g.joint('trunk', 'body', 0, D.h, 0); g.joint('chest', 'trunk', 0, 0, D.L / 2); g.joint('hips', 'trunk', 0, 0, -D.L / 2);
    g.joint('neck', 'chest', 0, D.rc * 0.35, D.rc * 0.65); g.joint('head', 'neck', 0, D.neck * 0.62, D.neck * 0.78); g.joint('back', 'trunk', 0, D.rc * 0.9, 0);
    for (const n of LEGS4) { const front = n[0] === 'F', s = n[1] === 'L' ? 1 : -1; g.joint('leg' + n, front ? 'chest' : 'hips', s * (front ? D.wF : D.wB), -D.rc * 0.25, 0); g.joint('knee' + n, 'leg' + n, 0, -D.upper, 0); g.joint('foot' + n, 'knee' + n, 0, -D.lower, 0); }
    this.tailNames = [];
    if (D.tail > 0) { const seg = D.tail / D.tailN; for (let i = 0; i < D.tailN; i++) { const nm = 'tail' + i; g.joint(nm, i ? 'tail' + (i - 1) : 'hips', 0, i ? 0 : D.rh * 0.45, i ? -seg : -D.rh * 0.85); this.tailNames.push(nm); } }
  }
  _anatomy() {
    const g = this.rig, D = this.D, m = this.o.hide || MAT.fur, sh = (c, p, u) => c.multiplyScalar(0.8 + 0.2 * sat(u.y + 0.7));
    g.add('chest', blob(D.rc * 0.82, D.rc, D.rc * 1.25, m, { detail: 2, paint: sh, deform(p, u) { if (u.y < 0) p.x *= 1 + 0.25 * u.y; if (u.y > 0.3) p.x *= 1.1; } }), 0, -D.rc * 0.05, -D.rc * 0.15);
    g.add('trunk', blob(D.rc * 0.7, D.rc * 0.78, D.L * 0.42, m, { detail: 2, paint: sh, deform(p, u) { if (u.y < 0) p.y *= 0.85 + 0.15 * u.z; } }), 0, 0, 0);
    g.add('hips', blob(D.rh * 0.95, D.rh * 1.05, D.rh * 1.3, m, { detail: 2, paint: sh }), 0, 0, D.rh * 0.2);
    g.add('neck', taper(D.neck * 1.05, D.rc * 0.55, D.hr * 0.72, m, { seg: 9, bulge: D.rc * 0.05 }), 0, 0, 0, PI - Math.atan2(D.neck * 0.78, D.neck * 0.62));
    for (const n of LEGS4) {
      const front = n[0] === 'F', r = D.rLeg * (front ? 1 : 1.12);
      g.add('leg' + n, taper(D.upper, r * 1.25, r * 0.72, m, { bulge: r * 0.35, at: 0.3, fwd: front ? 0 : -r * 0.3, seg: 8 })); g.add('leg' + n, ball(r * 1.3, m), 0, 0, 0);
      g.add('knee' + n, taper(D.lower, r * 0.72, r * 0.5, m, { seg: 7 }));
      g.add('foot' + n, blob(r * 0.78, D.paw * 0.9, r * 1.15, m, { detail: 1, deform(p) { if (p.y < -D.paw * 0.5) p.y = -D.paw * 0.5; } }), 0, -D.paw * 0.4, r * 0.35);
      for (let i = -1; i <= 1; i++) g.add('foot' + n, spike(r * 0.12, r * 0.42, MAT.oldbone, 4), i * r * 0.4, -D.paw * 0.6, r * 1.25, PI / 2 + 0.3);
    }
    const seg = D.tail / D.tailN;
    this.tailNames.forEach((nm, i) => g.add(nm, taper(seg * 1.05, D.rh * 0.3 * (1 - i / D.tailN * 0.75), D.rh * 0.3 * (1 - (i + 1) / D.tailN * 0.75), m, { seg: 6 }), 0, 0, 0, PI / 2));
  }
  // A long-jawed predator's head: skull, snout, hinged jaw with fangs, small eyes, torn ears.
  _head(f) {
    const g = this.rig, D = this.D, R = D.hr, m = this.o.hide || MAT.fur, sn = (f.snout ?? 1) * R * 1.5, darkC = MAT.dark.userData.paint.c;
    g.add('head', blob(R * 0.85, R * 0.8, R, m, { detail: 2, deform(p, u) { if (u.z > 0.2) { p.x *= 1 - 0.45 * u.z; p.y *= 1 - 0.3 * u.z; } if (u.y > 0.3 && u.z > 0) p.y += R * 0.08; } }), 0, R * 0.15, R * 0.5);
    g.add('head', blob(R * 0.42, R * 0.3, sn * 0.62, m, { detail: 2, deform(p, u) { if (u.y < -0.2) p.y = -0.2 * R * 0.3; p.x *= 1 - 0.2 * u.z; }, paint(c, p, u) { if (u.y < -0.15) c.copy(darkC); if (u.z > 0.85) c.multiplyScalar(0.3); } }), 0, R * 0.12, R * 0.95 + sn * 0.45);
    const jaw = g.joint('jaw', 'head', 0, -R * 0.05, R * 0.55), jl = sn * 1.05 + R * 0.25;
    g.add(jaw, blob(R * 0.36 * (f.jaw ?? 1), R * 0.17, jl * 0.52, m, { detail: 1, deform(p, u) { if (u.y > 0.2) p.y = 0.2 * R * 0.17; }, paint(c, p, u) { if (u.y > 0.15) c.copy(darkC); } }), 0, -R * 0.1, jl * 0.5);
    g.add(jaw, blob(R * 0.2, R * 0.04, jl * 0.36, MAT.gut, { detail: 1 }), 0, -R * 0.04, jl * 0.5);
    const fg = (f.fangs ?? 1) * R;
    for (const s of [1, -1]) {
      g.add('head', spike(fg * 0.07, fg * 0.36, MAT.tooth, 5), s * R * 0.26, R * 0.06, R * 0.95 + sn * 0.82, PI, 0, s * 0.12); g.add(jaw, spike(fg * 0.06, fg * 0.28, MAT.tooth, 5), s * R * 0.2, -R * 0.07, jl * 0.9, 0, 0, s * -0.1);
      for (let i = 0; i < 4; i++) { g.add('head', spike(fg * 0.045, fg * 0.15, MAT.oldbone, 4), s * R * (0.3 - i * 0.012), R * 0.06, R * 0.95 + sn * (0.62 - i * 0.16), PI); g.add(jaw, spike(fg * 0.04, fg * 0.13, MAT.oldbone, 4), s * R * 0.25, -R * 0.07, jl * (0.74 - i * 0.14)); }
      const e = g.joint('eye' + (s > 0 ? 'L' : 'R'), 'head', s * R * 0.5, R * 0.4, R * 0.95);
      e.add(ball(R * 0.13, f.eyes != null ? MAT.glow(f.eyes, 1.2) : MAT.of(0xb9a25a, 0.2), 1)); if (f.eyes == null) e.add(at(ball(R * 0.07, MAT.of(0x050505, 0.1), 1), s * R * 0.03, 0, R * 0.085));
      g.add('head', blob(R * 0.3, R * 0.09, R * 0.2, m, { detail: 1 }), s * R * 0.48, R * 0.56, R * 0.9, 0.3, s * 0.5, s * -0.35);
      g.add('head', spike(R * 0.2, R * 0.6 * (f.ears ?? 1), m, 4), s * R * 0.55, R * 0.7, R * 0.2, -0.5, 0, s * -0.45, [1, 1, 0.4]);
    }
  }
  add(joint, o, x, y, z, rx, ry, rz, s) { return this.rig.add(joint, o, x, y, z, rx, ry, rz, s); }
  // four(make(side, front), x, y, z): put a part on all four upper legs ('leg'), shins ('knee') or paws ('foot')
  four(joint, make, x = 0, y = 0, z = 0) { for (const n of LEGS4) { const s = n[1] === 'L' ? 1 : -1; this.rig.add(joint + n, make(s, n[0] === 'F'), s * x, y, z); } return this; }
  finish() { if (!this.done) { bake(this.root); this.done = true; } this.mat = ownPaint(this.root); this.legs = LEGS4.map(n => ({ leg: this.j['leg' + n], knee: this.j['knee' + n], foot: this.j['foot' + n] })); this.tailC = this.tailNames.length ? bindChain(this.rig, { names: this.tailNames, droop: 0.3, stiff: 1 }) : null; this.fk = false; this.update(REST_STATE); return this; }
  clone() { const c = new Quadruped(this.o, this); c.onPose = this.onPose; c.onUpdate = this.onUpdate; return c.finish(); }
}
Object.assign(Quadruped.prototype, {
  _cycle(vn) { return this.D.h * clamp(0.9 + 0.5 * vn, 0.6, 4) * this.gait.stride; },
  cycleTime(speed) { return this._cycle(speed / this.D.h) / Math.max(speed, 0.01); },
  update(st) {
    const s = this.s, P = this.P, D = this.D, G = this.gait, seed = this.seed; if (s.dead) return;
    for (let i = 0; i < Q_KEYS.length; i++) P[Q_KEYS[i]] = 0;
    let dt = st.dt ?? 0.016; if (dt > 0.1) dt = 0.1;
    const frozen = !!st.frozen, ldt = frozen ? 0 : dt * (st.raging ? 1.3 : 1); s.t += ldt; const t = s.t + seed * 10;
    if (!this.o.noHuge) { s.scale += ((st.huge ? 1.45 : 1) - s.scale) * sat(dt * 5); this.root.scale.setScalar(s.scale); }
    const speed = frozen ? 0 : (st.speed || 0) / s.scale, vn = speed / D.h, h = D.h;
    s.move += ((speed > 0.06 ? 1 : 0) - s.move) * sat(ldt * 9); s.run += (remap(vn * G.lope, 2.2, 3.6) - s.run) * sat(ldt * 5);
    const run = s.run, L = this._cycle(vn); s.phase = (s.phase + dt * speed / L) % 1;
    // idle: breathing, a slow shift of weight, head on the look-out, tail ticking
    const br = Math.sin(t * 2.3), ls = t * 0.4, li = Math.floor(ls), lk = smooth((ls - li) / 0.2);
    P.by = -0.012 * h * br - 0.03 * h; P.cPitch = 0.01 * br; P.nYaw = lerp(hash(li + seed) - 0.5, hash(li + 1 + seed) - 0.5, lk) * 1.2; P.nPitch = 0.1 * Math.sin(t * 0.6); P.hdYaw = P.nYaw * 0.5; P.wag = 0.25 * Math.sin(t * 1.7); P.jaw = 0.12 + 0.08 * br;
    P.bx = 0.01 * h * Math.sin(t * 0.5);
    if (s.move > 0.002) {
      const w = smooth(s.move), ph = s.phase, d = lerp(0.62, 0.3, run), S = d * L, lift = h * (0.14 + 0.2 * run);
      // footfall order slides from a four-beat walk through a trot to a bounding gallop
      const trot = sat(vn * G.lope / 1.6), o1 = lerp(0.25, 0.5, trot), offF = lerp(o1, 0.42, run), offR = lerp(0.5, 0.12, run);
      for (let i = 0; i < 4; i++) {
        const K = LEG_KEYS[i], front = i < 2, right = i & 1;
        const u = (ph + (front ? offF : 0) + (right ? (front ? lerp(0.5, 0.1, run) : offR) : 0)) % 1; let z, y = 0;
        if (u < d) z = S * (0.5 - u / d); else { const k = (u - d) / (1 - d); z = S * (smooth(k) - 0.5); y = lift * Math.sin(PI * Math.pow(k, 0.8)); }
        P[K[2]] += (z + (front ? 0.04 : -0.02) * h) * w; P[K[1]] += y * w;
      }
      const c2 = Math.cos(TAU * ph), dbl = Math.cos(2 * TAU * ph + 1), one = Math.cos(TAU * ph + 0.6);
      P.by += w * (-0.04 * h - 0.03 * h * run + h * 0.03 * G.bob * lerp(dbl, -1.8 * one, run));
      P.pitch += w * run * 0.16 * Math.sin(TAU * ph + 0.9) * G.bob; P.cPitch += w * run * 0.2 * Math.sin(TAU * ph + 0.4); P.hPitch -= w * run * 0.28 * Math.sin(TAU * ph + 0.4);   // the spine coils and opens in a gallop
      P.cYaw += w * (1 - run) * 0.12 * c2 * G.sway; P.hYaw -= w * (1 - run) * 0.14 * c2 * G.sway; P.roll += w * (1 - run) * 0.04 * Math.sin(TAU * ph) * G.sway;
      P.nYaw = lerp(P.nYaw, -P.cYaw * 0.9, w); P.nPitch = lerp(P.nPitch, 0.2 + 0.25 * run - P.pitch - P.cPitch, w); P.hdPitch += w * (-0.15 * run); P.hdYaw *= 1 - w;
      P.tailUp += w * (0.3 + 0.5 * run); P.jaw += w * run * 0.3;
    }
    faceLife(P, t, seed, 0.8);
    const sc = D.h / 0.7;
    if (st.attack >= 0 && !frozen && !st.stunned) {
      if (s.atk < 0 || st.attack < s.atk - 0.001) s.atkN++; s.atk = st.attack;
      const A = this.attacks[s.atkN % this.attacks.length], dur = st.attackDur || 1, hitT = st.attackHit ?? (st.u && st.u.int ? Math.min(0.4, st.u.int * 0.35) : Math.min(0.4, dur * 0.35));
      const post = clamp(dur - hitT, 0.3, 0.8), p = st.attack < hitT ? st.attack / hitT : 1 + (st.attack - hitT) / post;
      if (p < 2) this._play(A, p, sc);
    } else s.atk = -1;
    const hu = st.hurt ?? 9;
    if (hu < 0.45) { const a = Math.min(1, hu / 0.04) * (1 - hu / 0.45) ** 2, dir = hash(Math.floor((st.t - hu) * 20) + seed) < 0.5 ? -1 : 1; P.by -= 0.08 * h * a; P.roll += dir * 0.2 * a; P.cYaw += dir * 0.25 * a; P.nPitch -= 0.3 * a; P.hdRoll += dir * 0.3 * a; P.jaw += 0.7 * a; P.bz -= 0.06 * h * a; P.tailUp -= a; if (a > 0.4) P.blink = 1; }
    s.stun += ((st.stunned ? 1 : 0) - s.stun) * sat(dt * 8);
    if (s.stun > 0.01) { const w = s.stun; P.by -= w * 0.1 * h; P.nPitch += w * 0.6; P.hdPitch += w * 0.3; P.hdRoll += w * 0.4 * Math.sin(t * 1.5); P.roll += w * 0.1 * Math.sin(t * 2.1); P.bx += w * 0.04 * h * Math.sin(t * 1.2); P.jaw += w * 0.5; P.tailUp -= w * 0.6; P.fxFL += w * 0.08 * h; P.fxFR += w * 0.08 * h; }
    s.rage += ((st.raging ? 1 : 0) - s.rage) * sat(dt * 6);
    if (s.rage > 0.01) { const w = s.rage; P.nPitch += 0.15 * w; P.jaw = Math.max(P.jaw, w * (0.6 + 0.25 * Math.sin(t * 9))); P.by -= 0.04 * h * w; P.tailUp += 0.5 * w; P.roll += 0.02 * w * Math.sin(t * 33); }
    if (st.z > 0.05) { for (let i = 0; i < 4; i++) { P[LEG_KEYS[i][1]] += h * 0.1; P[LEG_KEYS[i][2]] += (i < 2 ? 0.12 : -0.14) * h; } P.by = 0.02 * h; }
    const sp = st.spawn ?? 1;
    if (sp < 1) { const e = EASE.out(remap(sp, 0.04, 0.78)), w = 1 - smooth(remap(sp, 0.6, 1)); P.rootY -= this.height * 1.05 * (1 - e); P.rootPitch -= 0.5 * w; P.nPitch -= 0.5 * w; P.jaw = Math.max(P.jaw, w); P.fyFL += h * 0.3 * w * (0.5 + 0.5 * Math.sin(sp * 20)); P.fyFR += h * 0.3 * w * (0.5 - 0.5 * Math.sin(sp * 20)); P.fzFL += h * 0.2 * w; P.fzFR += h * 0.2 * w; }
    spawnPool(this, sp, s.scale);
    if (this.onPose) this.onPose(P, st, this);
    if (this.tailC && !frozen) { const yaw = P.yaw + P.hYaw + P.rootYaw, vy = clamp((yaw - s.lastYaw) / Math.max(dt, 0.004), -8, 8), vb = clamp((P.by - s.lastBy) / Math.max(dt, 0.004), -3, 3); s.lastYaw = yaw; s.lastBy = P.by; this.tailC.swing(dt, -vy * 0.2, -P.tailUp * 1.2 + vb * 0.3 - P.hPitch, P.wag); }
    this.applyPose(P);
    surfaceFx(this.mat, st, s.rage, seed);
    if (this.onUpdate) this.onUpdate(st, this);
  },
  _play(m, p, sc) { const P = this.P; for (let i = 0; i < Q_LEN.length; i++) _len0[i] = P[Q_LEN[i]]; playMove(m, p, P); if (sc !== 1) for (let i = 0; i < Q_LEN.length; i++) { const k = Q_LEN[i]; P[k] = _len0[i] + (P[k] - _len0[i]) * sc; } },
  applyPose(P) {
    const j = this.j, D = this.D;
    j.body.position.set(P.rootX, P.rootY, P.rootZ); j.body.rotation.set(P.rootPitch, P.rootYaw, P.rootRoll, 'YXZ');
    j.trunk.position.set(P.bx, D.h + P.by, P.bz); j.trunk.rotation.set(P.pitch, P.yaw, P.roll, 'YXZ');
    j.chest.rotation.set(P.cPitch, P.cYaw, P.cRoll, 'YXZ'); j.hips.rotation.set(P.hPitch, P.hYaw, P.hRoll, 'YXZ');
    j.neck.rotation.set(P.nPitch, P.nYaw, 0, 'YXZ'); j.head.rotation.set(P.hdPitch - P.nPitch * 0.6, P.hdYaw, P.hdRoll, 'YXZ');
    if (j.jaw) j.jaw.rotation.x = P.jaw * 0.6;
    if (j.eyeL) j.eyeL.rotation.set(-P.eyeY * 0.3, P.eyeX * 0.4, 0); if (j.eyeR) j.eyeR.rotation.set(-P.eyeY * 0.3, P.eyeX * 0.4, 0);
    if (this.fk) return;
    j.trunk.updateMatrix();
    for (let i = 0; i < 4; i++) {
      const K = LEG_KEYS[i], c = this.legs[i], front = i < 2, s = i & 1 ? -1 : 1, par = front ? j.chest : j.hips, leg = c.leg, knee = c.knee;
      par.updateMatrix(); _mi.multiplyMatrices(j.trunk.matrix, par.matrix).invert(); _qi.copy(j.trunk.quaternion).multiply(par.quaternion).invert();
      _t.set(s * ((front ? D.wF : D.wB) + P[K[0]]), D.paw + Math.max(0, P[K[1]]), (front ? D.L / 2 : -D.L / 2) + P[K[2]]).applyMatrix4(_mi);
      _p.set(0, 0.25, -1).applyQuaternion(_qi);
      solveLimb(leg, knee, D.upper, D.lower, _t.x, _t.y, _t.z, _p.x, _p.y, _p.z);
      c.foot.quaternion.copy(leg.quaternion).multiply(knee.quaternion).invert().multiply(_qi);
    }
  },
  deathTime: 2.2,
  death(k, st = REST_STATE) {
    const s = this.s, D = this.D, j = this.j, sc = D.h / 0.7, P = this.P;
    if (!s.dead) {
      const r = rng(this.seed * 31 + (st.u ? st.u.id || 0 : 0) * 7 + 1); let list = this.gore ? this.deaths : this.deaths.filter(d => d !== 'burst'); if (!list.length) list = ['collapse'];
      const kind = st.deathKind && list.includes(st.deathKind) ? st.deathKind : list[Math.floor(r() * list.length) % list.length];
      s.dead = { kind, parts: [], dir: r() < 0.5 ? -1 : 1, P0: Object.assign({}, P) }; this.deathKind = kind; this.wounds = [];
      if (this.pool) { this.root.remove(this.pool); this.pool = null; }
      if (kind === 'burst') {
        this.root.updateWorldMatrix(true, true); this.fk = true; this.wounds = [j.trunk];
        const f = (n, vx, vy, vz, w, rad) => s.dead.parts.push(flingPart(this.root, j[n], vx * sc, vy * Math.sqrt(sc), vz * sc, w, rad, r));
        f('head', r.range(-0.6, 0.6), r.range(2.6, 3.6), r.range(0.4, 1.4), 9, D.hr * 0.7);
        for (const n of LEGS4) f('leg' + n, (n[1] === 'L' ? 1 : -1) * r.range(0.7, 1.5), r.range(1.6, 2.8), (n[0] === 'F' ? 1 : -1) * r.range(0.2, 1), 7, D.rLeg);
        f('hips', r.range(-0.5, 0.5), r.range(1.8, 2.6), -r.range(0.8, 1.5), 5, D.rh); f('chest', r.range(-0.5, 0.5), r.range(2, 2.8), r.range(0.1, 0.6), 5, D.rc);
      }
    }
    const dd = s.dead, t = k * this.deathTime, sink = smooth(remap(k, 0.84, 1)) * this.height * 0.6, w = smooth(t / 0.2);
    for (let i = 0; i < Q_KEYS.length; i++) { const key = Q_KEYS[i]; P[key] = dd.P0[key] * (1 - w); }
    P.jaw = 0.6 * w; P.blink = 0;
    if (dd.kind === 'burst') { P.rootY = Math.max(-D.h * 0.9, 0.6 * t - 5 * t * t); P.rootRoll = 1.2 * sat(t * 2); } else this._play(Q_DIE[dd.kind] || Q_DIE.collapse, t, sc);
    if (dd.dir < 0) { P.rootRoll = -P.rootRoll; }
    P.rootY -= sink; this.applyPose(P);
    for (let i = 0; i < dd.parts.length; i++) flight(dd.parts[i], t, sink);
    if (this.tailC) this.tailC.swing(0.016, 0, 0.4, 0);
    if (this.mat) { this.mat.emissive.setRGB(0, 0, 0); const d = 1 - 0.25 * sat(t); this.mat.color.setRGB(d, d, d); }
    this.root.visible = k < 0.995;   // the remains are gone once they have sunk
  },
});
export function makeQuadruped(opts) { return new Quadruped(opts); }

// =====================================================================================================================
// 11. Flyer: a body between two two-part wings. The STAGE lifts a flyer (root.position.y); the kit only poses it, and on
//     death drops it to the ground from wherever the stage had it.
// =====================================================================================================================
// makeFlyer(opts) -> a winged actor still open for building (add parts, then finish()).
// opts: { team, gore, seed, span 1.2 (tip to tip), length 0.45 (body), bulk 1, head 1, radius,
//   wings: 'feather' | 'bat' | 'insect' | false (bring your own on wingL1/wingL2/wingR1/wingR2), wingMat, hide: body material,
//   beak: 0.5 (length, 0 for none), tail 0.5, legs: true, rate: wing beats per second (default from size), amp 1,
//   body: false (bring your own), attack: 'dive' | 'peck', deaths: ['drop', 'burst'] }
// Joints: body, torso, head, jaw, wingL1, wingL2, wingR1, wingR2, tail, legL, legR.
export class Flyer {
  constructor(o = {}, from) {
    this.o = o; this.team = o.team || 'me'; this.gore = o.gore !== false; this.seed = o.seed ?? 1;
    const span = o.span ?? 1.2, len = o.length ?? 0.45, b = o.bulk ?? 1;
    const D = this.D = { span, len, b, rb: len * 0.3 * b, hr: len * 0.24 * (o.head ?? 1), w1: span * 0.21, w2: span * 0.26, chord: span * 0.2 * (o.chord ?? 1), tail: (o.tail ?? 0.5) * len, beak: (o.beak ?? 0.5) * len };
    this.height = D.rb * 2.2; this.radius = o.radius ?? Math.max(D.rb * 1.6, span * 0.28);
    this.rate = o.rate ?? clamp(3.2 / Math.sqrt(span), 2, 30); this.amp = o.amp ?? 1; this.attackKind = o.attack || 'dive'; this.deaths = o.deaths || ['drop', 'burst'];
    this.s = { t: 0, wp: this.seed * 0.37 % 1, stun: 0, rage: 0, scale: 1, dead: null, atk: -1, legs: spring(), tail: spring(), bank: spring(), F: { inner: 0, outer: 0, bob: 0 } };
    if (from) { this.rig = new Rig(from.root.clone(true)); this.done = true; }
    else { this.rig = new Rig(); this.rig.root.name = 'actor'; this._build(); }
    this.root = this.rig.root; this.j = this.rig.j;
  }
  _build() {
    const g = this.rig, D = this.D, o = this.o, m = o.hide || MAT.fur, wm = o.wingMat || m;
    g.joint('body'); g.joint('torso', 'body', 0, 0, 0); g.joint('head', 'torso', 0, D.rb * 0.45, D.len * 0.42); g.joint('tail', 'torso', 0, D.rb * 0.1, -D.len * 0.45);
    for (const S of SIDES) { const s = S === 'L' ? 1 : -1; g.joint('wing' + S + '1', 'torso', s * D.rb * 0.6, D.rb * 0.45, D.len * 0.12); g.joint('wing' + S + '2', 'wing' + S + '1', s * D.w1, 0, 0); g.joint('leg' + S, 'torso', s * D.rb * 0.4, -D.rb * 0.7, -D.len * 0.1); }
    if (o.body !== false) {
      g.add('torso', blob(D.rb * 0.9, D.rb, D.len * 0.55, m, { detail: 2, deform(p, u) { if (u.z < 0) { p.x *= 1 + 0.35 * u.z; p.y *= 1 + 0.3 * u.z; } if (u.y < 0 && u.z > 0) p.y *= 1.15; }, paint(c, p, u) { c.multiplyScalar(0.8 + 0.2 * sat(u.y + 0.6)); } }));
      g.add('head', blob(D.hr * 0.92, D.hr * 0.95, D.hr * 1.05, m, { detail: 2 }), 0, D.hr * 0.1, D.hr * 0.5);
      if (D.beak > 0) {
        g.add('head', spike(D.hr * 0.42, D.beak, MAT.of(0x2c2722, 0.35), 5), 0, D.hr * 0.18, D.hr * 1.2, PI / 2 + 0.1, 0, 0, [1, 1, 0.7]);
        const jw = g.joint('jaw', 'head', 0, -D.hr * 0.05, D.hr * 1.2); jw.add(at(spike(D.hr * 0.3, D.beak * 0.8, MAT.of(0x1a1714, 0.4), 5), 0, -D.hr * 0.05, 0, PI / 2, 0, 0, [1, 1, 0.45]));
      }
      for (const s of [1, -1]) { g.add('head', ball(D.hr * 0.2, o.eyes != null ? MAT.glow(o.eyes, 1.2) : MAT.of(0xc9c2a8, 0.2), 1), s * D.hr * 0.62, D.hr * 0.32, D.hr * 0.95); if (o.eyes == null) g.add('head', ball(D.hr * 0.11, MAT.of(0x050505, 0.1), 1), s * D.hr * 0.72, D.hr * 0.33, D.hr * 1.06); }
      if (D.tail > 0) for (let i = -1; i <= 1; i++) g.add('tail', blade(D.tail, D.rb * 0.55, 0.01, wm, { tip: 0.4 }), 0, 0, 0, -PI / 2 + 0.1, 0, i * 0.28);
      if (o.legs !== false) for (const S of SIDES) { g.add('leg' + S, taper(D.rb * 0.9, D.rb * 0.16, D.rb * 0.08, MAT.of(0x2a2520, 0.6), { seg: 5 })); for (let i = -1; i <= 1; i++) g.add('leg' + S, spike(D.rb * 0.05, D.rb * 0.4, MAT.of(0x15120f, 0.4), 4), i * D.rb * 0.1, -D.rb * 0.9, D.rb * 0.05, 2.2, 0, i * 0.5); }
    }
    const kind = o.wings === undefined ? 'feather' : o.wings;
    if (kind) for (const S of SIDES) {
      const s = S === 'L' ? 1 : -1, a = new THREE.Group(), b = new THREE.Group(), c = D.chord;
      if (kind === 'feather') {
        a.add(at(taper(D.w1, D.rb * 0.2, D.rb * 0.13, m, { seg: 6 }), 0, 0, c * 0.32, 0, 0, PI / 2)); a.add(at(box(D.w1 * 1.02, 0.016, c * 0.5, m, 0.006), D.w1 * 0.5, 0.002, c * 0.12));
        for (let i = 0; i < 5; i++) a.add(at(blade(c * (0.95 + i * 0.05), D.w1 * 0.3, 0.008, wm, { tip: 0.22 }), D.w1 * (0.1 + i * 0.2), -0.003 * i, c * 0.1, -PI / 2 - 0.04, PI / 2 + 0.06 * i, 0));
        b.add(at(taper(D.w2 * 0.45, D.rb * 0.12, D.rb * 0.05, m, { seg: 5 }), 0, 0, c * 0.32, 0, 0.25, PI / 2));
        for (let i = 0; i < 6; i++) b.add(at(blade(D.w2 * (1.0 - 0.05 * Math.abs(i - 1.5)), c * 0.4, 0.007, wm, { tip: 0.3 }), D.w2 * 0.02 * i, -0.003 * i, c * (0.3 - i * 0.07), 0, 0.12 + i * 0.25, -PI / 2));
      } else if (kind === 'bat') {
        a.add(at(taper(D.w1, D.rb * 0.16, D.rb * 0.1, m, { seg: 5 }), 0, 0, c * 0.3, 0, 0, PI / 2)); a.add(at(box(D.w1 * 1.05, 0.008, c * 1.1, wm, 0), D.w1 * 0.5, 0, -c * 0.2));
        for (let i = 0; i < 3; i++) { const ang = 0.1 + i * 0.5, L = D.w2 * (1 - i * 0.12); b.add(at(taper(L, D.rb * 0.08, D.rb * 0.03, m, { seg: 4 }), 0, 0, c * 0.3, 0, ang, PI / 2)); b.add(at(blade(L * 0.98, c * 0.8, 0.006, wm, { tip: 0.5 }), 0, -0.003, c * 0.05, 0, ang + 0.25, -PI / 2)); }
        b.add(at(spike(D.rb * 0.07, D.rb * 0.4, MAT.oldbone, 4), 0, 0, c * 0.34, PI / 2));
      } else { const im = o.wingMat || MAT.of(0xb9c2b4, 0.15); a.add(at(blade(D.w1 * 1.02, c * 0.7, 0.005, im, { tip: 0.2 }), 0, 0, 0, 0, 0, -PI / 2)); b.add(at(blade(D.w2, c * 0.85, 0.005, im, { tip: 0.6 }), 0, 0, -c * 0.05, 0, 0, -PI / 2)); }
      a.scale.x = s; b.scale.x = s; g.j['wing' + S + '1'].add(a); g.j['wing' + S + '2'].add(b);
    }
  }
  add(joint, o, x, y, z, rx, ry, rz, s) { return this.rig.add(joint, o, x, y, z, rx, ry, rz, s); }
  finish() { if (!this.done) { bake(this.root); this.done = true; } this.mat = ownPaint(this.root); this.update(REST_STATE); return this; }
  clone() { const c = new Flyer(this.o, this); c.onUpdate = this.onUpdate; return c.finish(); }
  update(st) {
    const s = this.s, D = this.D, j = this.j, seed = this.seed; if (s.dead) return;
    let dt = st.dt ?? 0.016; if (dt > 0.1) dt = 0.1;
    const frozen = !!st.frozen, ldt = frozen ? 0 : dt * (st.raging ? 1.3 : 1); s.t += ldt; const t = s.t + seed * 10;
    if (!this.o.noHuge) { s.scale += ((st.huge ? 1.45 : 1) - s.scale) * sat(dt * 5); this.root.scale.setScalar(s.scale); }
    const speed = frozen ? 0 : (st.speed || 0) / s.scale, sp = st.spawn ?? 1;
    s.stun += ((st.stunned ? 1 : 0) - s.stun) * sat(dt * 8); s.rage += ((st.raging ? 1 : 0) - s.rage) * sat(dt * 6);
    // attack phase: 0..1 dive in, 1..2 pull out
    let ap = 0, aw = 0;
    if (st.attack >= 0 && !frozen && !st.stunned) { const dur = st.attackDur || 1, hitT = st.attackHit ?? (st.u && st.u.int ? Math.min(0.4, st.u.int * 0.35) : Math.min(0.4, dur * 0.35)), post = clamp(dur - hitT, 0.3, 0.7); ap = st.attack < hitT ? st.attack / hitT : 1 + (st.attack - hitT) / post; if (ap < 2) aw = ap < 1 ? EASE.in(ap) : 1 - smooth(ap - 1); }
    const fold = Math.max(this.attackKind === 'dive' ? aw * 0.85 : 0, sp < 1 ? 1 - smooth(remap(sp, 0.3, 0.8)) : 0);
    const rate = this.rate * (1 + 0.25 * s.rage - 0.5 * s.stun) * (1 - fold * 0.7) * (0.85 + 0.15 * Math.sin(t * 0.7));
    s.wp = (s.wp + ldt * rate) % 1;
    const F = flap(s.F, s.wp, this.amp * (1 - 0.35 * sat(speed * 0.4)) * (1 - fold) * (1 - 0.5 * s.stun));
    const hu = st.hurt ?? 9, ha = hu < 0.4 ? Math.min(1, hu / 0.04) * (1 - hu / 0.4) ** 2 : 0, hd = hash(Math.floor((st.t - hu) * 20) + seed) < 0.5 ? -1 : 1;
    const bank = s.bank.step(0.12 * Math.sin(t * 0.9) + ha * hd * 0.6, dt, 40, 6), pitch = 0.12 + Math.min(0.4, speed * 0.12) + (this.attackKind === 'dive' ? aw * 0.85 : 0) - ha * 0.4 + s.stun * 0.3 * Math.sin(t * 5);
    j.body.position.set(0, -D.rb * 2.5 * (1 - EASE.out(remap(sp, 0.04, 0.8))) * (sp < 1 ? 1 + this.root.position.y / (D.rb * 2.5 * s.scale) : 0), 0); j.body.rotation.set(0, 0, 0);
    j.torso.position.set(0.03 * D.span * Math.sin(t * 1.3), D.rb * 0.35 * F.bob - s.stun * D.rb * 0.6 - aw * D.rb * (this.attackKind === 'dive' ? 1.6 : 0.2) - ha * D.rb * 0.4, aw * D.len * (this.attackKind === 'dive' ? 1.1 : 0.5));
    j.torso.rotation.set(pitch, 0, bank, 'YXZ');
    const ls = t * 0.5, li = Math.floor(ls), look = lerp(hash(li + seed) - 0.5, hash(li + 1 + seed) - 0.5, smooth((ls - li) / 0.15)) * 1.4;
    j.head.rotation.set(-pitch * 0.8 + (this.attackKind === 'peck' ? aw * 0.9 : 0) + 0.1 * Math.sin(t * 2), look * (1 - aw), -bank * 0.8 + ha * hd * 0.5, 'YXZ');
    if (j.jaw) j.jaw.rotation.x = Math.max(ha, ap > 0.3 && ap < 1.2 ? 0.8 : 0, s.rage * 0.5, 0.05 + 0.05 * Math.sin(t * 3)) * 0.7;
    const sweep = fold * 1.15;
    j.wingL1.rotation.set(0, sweep, F.inner + fold * 0.3, 'YZX'); j.wingR1.rotation.set(0, -sweep, -F.inner - fold * 0.3, 'YZX');
    j.wingL2.rotation.set(0, sweep * 0.9, F.outer - fold * 0.5, 'YZX'); j.wingR2.rotation.set(0, -sweep * 0.9, -F.outer + fold * 0.5, 'YZX');
    j.tail.rotation.set(s.tail.step(-pitch * 0.6 + F.bob * 0.25, dt, 60, 7), 0, -bank);
    const lg = s.legs.step(-pitch + 0.5 + speed * 0.25 + aw * 1.2, dt, 50, 6); j.legL.rotation.x = lg; j.legR.rotation.x = lg * 0.9 + 0.1;
    spawnPool(this, sp, s.scale); if (this.pool) this.pool.position.y = 0.012 - this.root.position.y / s.scale;
    surfaceFx(this.mat, st, s.rage, seed);
    if (this.onUpdate) this.onUpdate(st, this);
  }
  deathTime = 1.8;
  death(k, st = REST_STATE) {
    const s = this.s, D = this.D, j = this.j;
    if (!s.dead) {
      const r = rng(this.seed * 31 + (st.u ? st.u.id || 0 : 0) * 7 + 1); let list = this.gore ? this.deaths : ['drop'];
      const kind = st.deathKind && list.includes(st.deathKind) ? st.deathKind : list[Math.floor(r() * list.length) % list.length];
      s.dead = { kind, parts: [], dir: r() < 0.5 ? -1 : 1, drop: this.root.position.y / s.scale, w1: j.wingL1.rotation.z, spin: r.range(5, 9) }; this.deathKind = kind; this.wounds = kind === 'burst' ? [j.torso] : [];
      if (this.pool) { this.root.remove(this.pool); this.pool = null; }
      if (kind === 'burst') { this.root.updateWorldMatrix(true, true); for (const n of ['wingL1', 'wingR1', 'head']) s.dead.parts.push(flingPart(this.root, j[n], (n === 'wingL1' ? 1 : n === 'wingR1' ? -1 : 0) * r.range(1, 2), r.range(1, 2.5), r.range(-1, 1), 8, 0.03 - s.dead.drop, r)); }
    }
    const dd = s.dead, t = k * this.deathTime, g = 11, fall = Math.sqrt(2 * Math.max(0.01, dd.drop) / g), sink = smooth(remap(k, 0.84, 1)) * D.rb * 3;
    const ground = -dd.drop + D.rb * 0.6, y = t < fall ? -0.5 * g * t * t : ground + Math.max(0, Math.sin(sat((t - fall) / 0.25) * PI)) * D.rb * 0.7;
    const air = Math.min(t, fall), fw = smooth(t / 0.25);
    j.body.position.set(dd.dir * 0.25 * air, Math.max(y, ground) - sink, -0.5 * air); j.body.rotation.set(air * dd.spin * 0.6, air * dd.spin, t < fall ? 0 : 0, 'YXZ');
    j.torso.rotation.set(lerp(j.torso.rotation.x, t < fall ? 0.4 : 1.4, 0.2), 0, t < fall ? 0 : dd.dir * 0.6);
    if (dd.kind !== 'burst') { const flutter = (1 - fw) * 0.5 * Math.sin(t * 40); j.wingL1.rotation.set(0, 0.9 * fw, lerp(dd.w1, t < fall ? 1.1 : -0.1, fw) + flutter, 'YZX'); j.wingR1.rotation.set(0, -0.9 * fw, -lerp(dd.w1, t < fall ? 0.9 : 0.25, fw) - flutter, 'YZX'); j.wingL2.rotation.z = -0.8 * fw; j.wingR2.rotation.z = 0.6 * fw; }
    j.head.rotation.set(0.5 * fw, dd.dir * 0.8 * fw, 0); if (j.jaw) j.jaw.rotation.x = 0.6;
    for (const p of dd.parts) flight(p, t, sink);
    if (this.mat) { this.mat.emissive.setRGB(0, 0, 0); const d = 1 - 0.25 * sat(t); this.mat.color.setRGB(d, d, d); }
    this.root.visible = k < 0.995;   // the remains are gone once they have sunk
  }
}
export function makeFlyer(opts) { return new Flyer(opts); }
// prefab(key, build): build an actor once and hand out cheap clones after that (same geometry, own pose and material).
// Use it in a units file: `scabs: ctx => prefab('scabs:' + ctx.team + ctx.gore, () => buildScab(ctx))`.
const prefabs = new Map();
export function prefab(key, build) { let p = prefabs.get(key); if (!p) { p = build(); prefabs.set(key, p); } return p.clone ? p.clone() : build(); }
