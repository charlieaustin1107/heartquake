// HEARTQUAKE portraits: card art for all 30 cards (and the tokens) and the 6 giants, rendered from the real models.
// =====================================================================================================================
//   renderPortrait(renderer, kind, id, size, opts) -> canvas
//     kind: 'card' | 'giant'.  id: a card or token id from data.js, or a giant id.  size: pixels (square), [w, h] or { w, h }.
//     opts: { team: 'me', gore: true, lazy: false, warm: true }.
//     Fighters and buildings are posed mid-action; spells are a still of the effect (a giant's fist, a tomb of ice, a wall
//     of fire, a berserker, a puppet on strings, a storm of ravens); giants are a head-and-shoulders study. All are lit like
//     a painting (one warm key, one cold rim) on a dark vignette, drawn through the caller's renderer into an off-screen
//     target, so nothing on screen is touched and the renderer's state is put back.
//     The canvas is CACHED per kind, id, size, team and gore: ask as often as you like.
//     canvas.done (bool), canvas.fallback (bool: a stand-in silhouette was used), canvas.ready (Promise -> canvas).
//   WHEN IT IS DRAWN. Portraits are made lazily, ONE PER FRAME, so a menu never stalls: the first request for a kind and
//     size also queues every other portrait of that kind and size in the background (opts.warm: false to stop that), and
//     warmPortraits(renderer, size) queues the lot up front (call it from the menu). A request for a portrait that the
//     queue has not reached yet is drawn at once, so the canvas you get back is finished whenever the art modules have
//     loaded (opts.lazy: true: never draw at once; you get the stand-in and the canvas fills in later, listen to .ready).
//   warmPortraits(renderer, size = 256, opts) -> Promise     pausePortraits(bool) (hold the queue, e.g. during a battle)
//   portraitsReady() -> Promise: the art modules have been looked for (before it, every call returns the stand-in first)
//   portraitsPending() -> how many are still queued           clearPortraits() (drop the cache, e.g. gore was switched)
//   units-a, units-b, units-c and giants are imported lazily; a model that is missing or throws gets a quiet silhouette.
// =====================================================================================================================
import * as THREE from '../../vendor/three.min.js';
import { MAT, GEAR, makeEnv, makeHumanoid, makeFlyer, at, grp, box, cyl, taper, lathe, blob, ball, spike, strap, rivets, rope, strip, rng, sat, lerp, smooth } from './kit.js';
import { CARDS, TOKENS, GIANTS } from '../sim/data.js';

const PI = Math.PI, TAU = PI * 2, DEG = PI / 180;

// ---------------------------------------------------------------------------------------------------------------------
// Lazy art modules
// ---------------------------------------------------------------------------------------------------------------------
const ART = { units: {}, giants: null, loaded: false, promise: null };
function loadArt() {
  if (ART.promise) return ART.promise;
  const get = name => import(`./${name}.js`).catch(() => null);
  ART.promise = Promise.all(['units-a', 'units-b', 'units-c', 'giants'].map(get)).then(([a, b, c, g]) => {
    for (const m of [a, b, c]) if (m && m.UNITS) Object.assign(ART.units, m.UNITS);
    ART.giants = g && g.buildGiant ? g : null; ART.loaded = true;
  });
  return ART.promise;
}

// ---------------------------------------------------------------------------------------------------------------------
// How each card is shown. anim: 'attack' (at = how far through the wind-up: 1 is the moment the blow lands, above 1 is the
// follow-through), 'run', 'walk', 'idle'; time: seconds, for buildings; yaw, pitch: camera, degrees (yaw + looks from the
// fighter's left); crop: [low, high] share of the figure's height in frame; n: how many; tint: backdrop.
// ---------------------------------------------------------------------------------------------------------------------
const TROOP = { anim: 'attack', at: 0.86, yaw: 24, pitch: 5, crop: [0.0, 1], tint: 0x2e1c15, hero: true, pad: 1.03 };
const SPEC = {
  scabs: { n: 4, anim: 'run', yaw: 16, pitch: 8, pad: 0.86 },
  hound: { anim: 'run', yaw: 40, pitch: 8, pad: 0.92 },
  corpselight: { at: 0.8, yaw: 18 },
  coffin: { at: 0.6, yaw: 30 },
  splinter: { at: 0.95, yaw: 50 },
  crows: { n: 5, anim: 'attack', at: 0.5, yaw: 28, pitch: 0, floor: false, tint: 0x4a525e, fly: true, pad: 0.78, rim: 0.7 },
  thief: { at: 0.8, yaw: 20 },
  digger: { at: 0.8, yaw: 26 },
  chain: { at: 0.9, yaw: 34 },
  gorewheel: { anim: 'attack', at: 0.7, yaw: 30, pitch: 6, pad: 0.96, hero: false },
  drummer: { at: 0.8, yaw: 22, hero: false, pad: 0.94 },
  brothers: { with: 'bolter', at: 0.8, yaw: 12, hero: false, pad: 0.9 },
  bloat: { at: 0.8, yaw: 26, hero: false, pad: 0.95 },
  obsidian: { at: 0.8, yaw: 24, tint: 0x4a505c, rim: 1.7, env: 1.8 },
  hivemaw: { at: 0.85, yaw: 32, pitch: 4, hero: false, pad: 0.92 },
  mortar: { at: 1.05, yaw: 38, pitch: 10, hero: false, pad: 0.92 },
  voidpriest: { at: 0.9, yaw: 20, tint: 0x24193a },
  gallows: { at: 0.8, yaw: 26, pitch: -2, hero: false, crop: [0.5, 1.02] },
  wyrm: { at: 0.8, yaw: 36, pitch: 0, floor: false, tint: 0x25303c, fly: true, hero: false, pad: 0.9 },
  hulk: { anim: 'walk', yaw: 28, pitch: 0, hero: false, crop: [0.2, 1.02], pad: 0.95 },
  surgeon: { at: 0.9, yaw: 30 },
  geyser: { time: 0.13, yaw: 30, pitch: 14, tint: 0x3a1210, hero: false, box: [-0.8, 0, -0.8, 0.8, 1.5, 0.8], pad: 0.86 },
  bonepit: { time: 0.385, yaw: 38, pitch: 9, tint: 0x2c2b26, hero: false, box: [-0.8, 0, -0.8, 0.8, 1.7, 0.8], pad: 0.84 },
  scorch: { time: 1, yaw: 0, pitch: 4, tint: 0x3a1c10, hero: false, crop: [0.42, 1.03], u: { a: 0.62, b: -0.78 } },
  maniac: { at: 0.95, yaw: 50 }, risen: { at: 0.9, yaw: 24 }, hangman: { anim: 'walk', yaw: 20 }, bolter: { at: 0.95, yaw: 40 }, kevin: { fly: true, floor: false, hero: false }, hornet: { fly: true, floor: false, hero: false },
};

// ---------------------------------------------------------------------------------------------------------------------
// The studio: one per renderer
// ---------------------------------------------------------------------------------------------------------------------
const STUDIOS = new WeakMap();
const POST_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const BACK_FS = `varying vec2 vUv; uniform vec3 cA; uniform vec3 cB; uniform vec2 mid; uniform float aspect;
  void main(){ vec2 d = (vUv - mid) * vec2(aspect, 1.0); float k = smoothstep(0.0, 0.78, length(d)); vec3 c = mix(cA, cB, k); c *= 1.0 - 0.35 * smoothstep(0.55, 0.0, vUv.y); gl_FragColor = vec4(c, 1.0); }`;
const POST_FS = `varying vec2 vUv; uniform sampler2D tMap; uniform float exposure; uniform float aspect;
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main(){ vec3 c = texture2D(tMap, vUv).rgb * exposure; c = aces(c);
    vec2 d = (vUv - vec2(0.5, 0.52)) * vec2(min(aspect, 1.0), min(1.0 / aspect, 1.0)); c *= 1.0 - 0.62 * smoothstep(0.3, 0.74, length(d));
    c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.06);
    gl_FragColor = vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)), 1.0); }`;
function studio(renderer) {
  let S = STUDIOS.get(renderer); if (S) return S;
  const scene = new THREE.Scene();
  scene.environment = makeEnv(renderer); scene.environmentIntensity = 0.5;
  const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 400);
  const lights = new THREE.Group(); scene.add(lights);
  const key = new THREE.DirectionalLight(0xffdcb6, 3.6); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.025; key.shadow.radius = 5;
  const rim = new THREE.DirectionalLight(0x8db0ff, 2.6), fill = new THREE.HemisphereLight(0x6c727c, 0x2a1c17, 0.5), under = new THREE.PointLight(0xff5a20, 0, 0, 1.6);
  lights.add(key, key.target, rim, rim.target); scene.add(fill, under);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: POST_VS, fragmentShader: BACK_FS, depthTest: false, depthWrite: false,
    uniforms: { cA: { value: new THREE.Color() }, cB: { value: new THREE.Color(0x050404) }, mid: { value: new THREE.Vector2(0.5, 0.56) }, aspect: { value: 1 } } }));
  back.frustumCulled = false; back.renderOrder = -100; scene.add(back);
  // a dark floor that fades out, so standing figures cast a shadow on something
  const fc = document.createElement('canvas'); fc.width = fc.height = 128; const fg = fc.getContext('2d'), gr = fg.createRadialGradient(64, 64, 6, 64, 64, 64);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, '#999'); gr.addColorStop(0.8, '#000'); gr.addColorStop(1, '#000'); fg.fillStyle = gr; fg.fillRect(0, 0, 128, 128);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ color: 0x080706, roughness: 1, metalness: 0, envMapIntensity: 0.1, transparent: true, alphaMap: new THREE.CanvasTexture(fc), depthWrite: false }));
  floor.receiveShadow = true; floor.renderOrder = -50; scene.add(floor);
  const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: POST_VS, fragmentShader: POST_FS, depthTest: false, depthWrite: false, uniforms: { tMap: { value: null }, exposure: { value: 1.15 }, aspect: { value: 1 } } }));
  post.frustumCulled = false;
  const postScene = new THREE.Scene(); postScene.add(post);
  const hdr = renderer.capabilities.isWebGL2 !== false && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
  S = { renderer, scene, cam, lights, key, rim, fill, under, back, floor, post, postScene, postCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), hdr, rtA: null, rtB: null, w: 0, h: 0, pix: null, tmp: null };
  STUDIOS.set(renderer, S);
  return S;
}
function targets(S, w, h) {
  if (S.rtA && S.w === w && S.h === h) return;
  dropTargets(S);
  S.rtA = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: S.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true });
  S.rtB = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
  S.w = w; S.h = h; S.pix = new Uint8Array(w * h * 4);
  S.tmp = S.tmp || document.createElement('canvas'); S.tmp.width = w; S.tmp.height = h;
}
function dropTargets(S) { if (S.rtA) { S.rtA.dispose(); S.rtB.dispose(); S.rtA = S.rtB = null; S.pix = null; S.w = S.h = 0; } }

// Where the visible, solid parts of a subject are (light beams and anything flagged noFrame are left out).
const _box = new THREE.Box3(), _b2 = new THREE.Box3(), _v = new THREE.Vector3(), _c = new THREE.Vector3(), _col = new THREE.Color();
function solidBox(root, out) {
  out.makeEmpty(); root.updateMatrixWorld(true);
  const walk = o => {
    if (!o.visible || o.userData.noFrame) return;
    if (o.isMesh && o.geometry && o.material && o.material.blending !== THREE.AdditiveBlending) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (!o.geometry.boundingBox.isEmpty()) { _b2.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); out.union(_b2); }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  if (out.isEmpty()) out.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1.7, 0.5));
  return out;
}
// Point the camera and the lights at a subject. f: { yaw, pitch, crop, box, fov, pad, sx, sy, floor, tint, edge, key, rim,
// rimHex, keyHex, env, under: [hex, power, x, y, z], exposure, top }
function frame(S, root, f, aspect) {
  const { cam, key, rim } = S, box = Array.isArray(f.box) ? _box.set(_v.set(f.box[0], f.box[1], f.box[2]), _c.set(f.box[3], f.box[4], f.box[5])) : f.box || solidBox(root, _box);
  if (f.top != null) box.max.y = Math.max(box.max.y, f.top);
  const H = box.max.y - box.min.y, crop = f.crop || [0, 1], F = f.focus;
  const lo = F ? F.lo : box.min.y + crop[0] * H, hi = F ? Math.min(F.hi, box.max.y + 0.04 * H) : box.min.y + crop[1] * H, cropped = !!F || crop[0] > 0.02;
  const yaw = (f.yaw ?? 24) * DEG, pitch = (f.pitch ?? 6) * DEG, tan = Math.tan((f.fov ?? 22) * DEG / 2), pad = f.pad ?? 1.04;
  cam.fov = f.fov ?? 22; cam.aspect = aspect;
  const dx = Math.sin(yaw) * Math.cos(pitch), dy = Math.sin(pitch), dz = Math.cos(yaw) * Math.cos(pitch), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  box.getCenter(_c); _c.y = (lo + hi) / 2;
  if (F) { _c.x = lerp(_c.x, F.x, 0.65); _c.z = lerp(_c.z, F.z, 0.65); }
  // half extents of the (cropped) box as the camera sees it
  let hw = 0, hh = 0, hd = 0;
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? box.max.x : box.min.x) - _c.x, y = (i & 2 ? hi : lo) - _c.y, z = (i & 4 ? box.max.z : box.min.z) - _c.z;
    hw = Math.max(hw, Math.abs(x * rx + z * rz)); hd = Math.max(hd, Math.abs(x * dx + y * dy + z * dz));
    hh = Math.max(hh, Math.abs(y * Math.cos(pitch) - (x * Math.sin(yaw) + z * Math.cos(yaw)) * Math.sin(pitch)));
  }
  const dV = hh / tan, dH = hw / (tan * aspect), dist = (cropped ? Math.max(dV, Math.min(dH, dV * 1.15)) : Math.max(dV, dH)) * pad + hd * 0.5;
  const R = Math.max(hw, hh, 0.4);
  _c.x += rx * (f.sx || 0) * R; _c.z += rz * (f.sx || 0) * R; _c.y += (f.sy || 0) * R;
  cam.position.set(_c.x + dx * dist, _c.y + dy * dist, _c.z + dz * dist); cam.lookAt(_c); cam.near = Math.max(0.05, dist - R * 6); cam.far = dist + R * 12; cam.updateProjectionMatrix();
  // lights travel with the camera: key high on its left, rim low behind on its right
  S.lights.position.copy(_c); S.lights.rotation.y = yaw;
  key.position.set(-R * 2.6, R * 3.6, R * 3.2); key.target.position.set(0, 0, 0); key.intensity = 4.2 * (f.key ?? 1); key.color.setHex(f.keyHex ?? 0xffdcb6);
  const sc = key.shadow.camera; sc.left = sc.bottom = -R * 2.2; sc.right = sc.top = R * 2.2; sc.near = 0.1; sc.far = R * 14; sc.updateProjectionMatrix();
  rim.position.set(R * 3.0, R * 2.0, -R * 3.6); rim.target.position.set(0, 0, 0); rim.intensity = 2.6 * (f.rim ?? 1); rim.color.setHex(f.rimHex ?? 0x8db0ff);
  S.scene.environmentIntensity = 0.42 * (f.env ?? 1); S.fill.intensity = 0.4 * (f.env ?? 1);
  if (f.under) { S.under.color.setHex(f.under[0]); S.under.intensity = f.under[1]; S.under.position.set(f.under[2], f.under[3], f.under[4]); } else S.under.intensity = 0;
  S.floor.visible = f.floor !== false; S.floor.position.set(_c.x, box.min.y + 0.004, _c.z); S.floor.scale.setScalar(Math.max(R * 3.4, 2.5));
  const u = S.back.material.uniforms; u.cA.value.setHex(f.tint ?? 0x2e1c15); u.cB.value.setHex(f.edge ?? 0x050404); u.aspect.value = aspect; u.mid.value.set(0.5, f.glowY ?? 0.58);
  S.post.material.uniforms.exposure.value = 1.15 * (f.exposure ?? 1); S.post.material.uniforms.aspect.value = aspect;
}
// Render the studio scene through the caller's renderer into `canvas`, leaving the renderer as it was found.
const _clear = new THREE.Color();
function shoot(S, root, f, canvas) {
  const r = S.renderer, w = canvas.width, h = canvas.height, ss = Math.max(1, Math.min(2, Math.floor(1024 / Math.max(w, h)))), W = w * ss, Hh = h * ss;
  targets(S, W, Hh);
  S.scene.add(root); frame(S, root, f, w / h);
  const oT = r.getRenderTarget(), oA = r.autoClear, oAlpha = r.getClearAlpha(), oXR = r.xr.enabled, oSA = r.shadowMap.autoUpdate, oSc = r.getScissorTest(); r.getClearColor(_clear);
  try {
    r.xr.enabled = false; r.autoClear = true; r.shadowMap.autoUpdate = true; r.setScissorTest(false); r.setClearColor(0x000000, 1);
    r.setRenderTarget(S.rtA); r.clear(); r.render(S.scene, S.cam);
    S.post.material.uniforms.tMap.value = S.rtA.texture;
    r.setRenderTarget(S.rtB); r.render(S.postScene, S.postCam);
    r.readRenderTargetPixels(S.rtB, 0, 0, W, Hh, S.pix);
  } finally {
    r.setRenderTarget(oT); r.autoClear = oA; r.xr.enabled = oXR; r.shadowMap.autoUpdate = oSA; r.setScissorTest(oSc); r.setClearColor(_clear, oAlpha);
    S.scene.remove(root);
  }
  const tc = S.tmp.getContext('2d'), img = tc.createImageData(W, Hh), row = W * 4;
  for (let y = 0; y < Hh; y++) img.data.set(S.pix.subarray((Hh - 1 - y) * row, (Hh - y) * row), y * row);
  tc.putImageData(img, 0, 0);
  const g = canvas.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.clearRect(0, 0, w, h); g.drawImage(S.tmp, 0, 0, W, Hh, 0, 0, w, h);
}

// ---------------------------------------------------------------------------------------------------------------------
// Subjects: fighters and buildings from the units files
// ---------------------------------------------------------------------------------------------------------------------
function simState(id, card, spec) {
  const u = Object.assign({}, card, { id: 7, card: id, p: 0, side: 0, x: 7, y: 6, px: 7, py: 6, z: card.fly ? 1 : 0, fx: 0, fy: 1, hp: card.hp || 100, max: card.hp || 100, int: card.int ?? 1.2,
    a: id === 'coffin' ? 4 : id === 'gallows' ? 6 : 0, b: 0, at: -999, hurt: -999, wind: 0, dep: 0, stun: 0, ice: 0, burn: 0, cd: 20 }, spec.u);
  return { t: 0, dt: 0, speed: 0, moving: false, attack: -1, attackDur: 1, hurt: 9, stunned: false, frozen: false, burning: false, raging: false, hasted: false, slowed: false, rooted: false, shielded: false,
    huge: false, spawn: 1, z: u.z, u, S: { t: 4000, units: [u], proj: [], zones: [], events: [], players: [], own: [] } };
}
function pose(actor, id, card, spec, k) {
  const st = simState(id, card, spec), int = card.int ?? 1.2, hitT = Math.min(0.4, int * 0.35), dur = Math.max(0.3, int * 0.95), anim = spec.anim || (card.type === 'building' ? 'idle' : 'attack');
  const spd = card.spd ?? 1.1, at = (spec.at ?? 0.86) + (k ? ((k * 0.37) % 0.5) - 0.25 : 0);
  const T = spec.time != null ? spec.time : anim === 'attack' ? (at <= 1 ? hitT * at : hitT + (at - 1) * Math.min(0.6, dur - hitT)) : 1.1 + k * 0.23, dt = 1 / 60;
  st.attackDur = dur;
  for (let x = -0.7; x < T + 1e-6; x += dt) {
    st.t = 20 + x + k * 1.37; st.dt = dt;
    st.attack = (anim === 'attack' || spec.time != null) && x >= 0 ? x : -1;
    st.speed = anim === 'run' ? spd * 2.1 : anim === 'walk' ? spd : 0; st.moving = st.speed > 0;
    actor.update(st);
  }
}
function unitSubject(id, ctx) {
  const card = CARDS[id] || TOKENS[id], make = ART.units[id];
  if (!card || !make) return null;
  const spec = Object.assign({}, TROOP, card.type === 'building' ? { yaw: 26, pitch: 12, tint: 0x2e2620 } : null, SPEC[id]);
  const root = new THREE.Group(), n = spec.n || (spec.with ? 2 : 1), r = card.r || 0.4;
  for (let i = 0; i < n; i++) {
    const mk = spec.with && i === 1 ? ART.units[spec.with] : make; if (!mk) continue;
    const a = mk(ctx), c = spec.with && i === 1 ? (CARDS[spec.with] || TOKENS[spec.with] || card) : card;
    pose(a, spec.with && i === 1 ? spec.with : id, c, spec, i);
    if (n > 1) {            // a loose wedge, the leader in front and nearest the camera
      const row = Math.ceil(i / 2), side = i === 0 ? 0 : i % 2 ? 1 : -1, sp = Math.max(r * 2.3, (a.radius || r) * 2.2);
      if (n === 2) { a.root.position.set(i ? -sp * 0.5 : sp * 0.45, 0, i ? -sp * 0.3 : 0.15); a.root.rotation.y = i ? -0.25 : 0.2; }
      else { a.root.position.set(side * (row - 0.35) * sp * 0.8, spec.fly ? ((i * 2) % 3) * sp * 0.55 : 0, -row * sp * (spec.fly ? 0.5 : 0.75) + (i % 2 ? 0 : -sp * 0.2)); a.root.rotation.y = side * -0.2; }
    }
    root.add(a.root);
    if (n === 1 && spec.hero && a.j && a.j.head && a.j.hips) {          // a man: frame him from the knee up, round the head
      root.updateMatrixWorld(true); a.j.head.getWorldPosition(_v); a.j.hips.getWorldPosition(_c);
      const T = Math.max(0.2, _v.y - _c.y); spec.focus = { lo: _c.y * 0.42, hi: _v.y + T * 1.25, x: _v.x, z: _v.z };
    }
  }
  return { root, f: spec, keepGeometry: card.type !== 'building' };
}

// ---------------------------------------------------------------------------------------------------------------------
// Subjects: the six spells, each a still of the effect
// ---------------------------------------------------------------------------------------------------------------------
function bone(len, r, m = MAT.bone, knob = 1.55) {
  return grp(at(taper(len, r * 0.92, r, m, { seg: 6, capTop: false, capBot: false }), 0, len, 0), at(blob(r * knob, r * knob * 0.8, r * knob * 0.9, m, { detail: 1 }), 0, 0, 0), at(blob(r * knob * 0.9, r * knob * 0.75, r * knob, m, { detail: 1 }), 0, len, 0));
}
// a skeleton hand, wrist at the origin, fingers up +Y, palm toward +Z; curl 0 (open) .. 1 (fist)
function boneHand(s, curl, m = MAT.bone) {
  const g = new THREE.Group();
  g.add(at(blob(0.085 * s, 0.035 * s, 0.06 * s, m, { detail: 1 }), 0, 0, 0));
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.05 * s, sp = (i - 1.5) * -0.14;
    g.add(at(bone(0.12 * s, 0.014 * s, m, 1.4), x, 0.02 * s, 0, 0.1, 0, sp));
    const f1 = at(bone(0.1 * s, 0.014 * s, m, 1.35), x * 1.25, 0.14 * s, 0.012 * s, curl * (0.9 + i * 0.06), 0, sp * 1.2), f2 = at(bone(0.08 * s, 0.012 * s, m, 1.3), 0, 0.1 * s, 0, curl * 1.2);
    f2.add(at(spike(0.012 * s, 0.05 * s, MAT.oldbone, 4), 0, 0.08 * s, 0)); f1.add(f2); g.add(f1);
  }
  const t1 = at(bone(0.09 * s, 0.015 * s, m, 1.35), 0.1 * s, 0.03 * s, 0.02 * s, curl * 0.5, 0, -0.9); t1.add(at(bone(0.07 * s, 0.012 * s, m, 1.3), 0, 0.09 * s, 0, 0.5 + curl * 0.4)); g.add(t1);
  return g;
}
const REST = () => ({ t: 3, dt: 1 / 60, speed: 0, moving: false, attack: -1, attackDur: 1, hurt: 9, stunned: false, frozen: false, burning: false, raging: false, spawn: 1, z: 0, u: { id: 5, int: 1.2 }, S: null });
function settle(actor, st, steps = 50) { for (let i = 0; i < steps; i++) { st.t += 1 / 60; actor.update(st); } }

// Giant's Fist: a grey fist the size of a cart comes down out of the dark; the ground breaks; somebody was standing there.
function spellFist(ctx) {
  const g = new THREE.Group(), r = rng(7), skin = MAT.skin(0x6d6a66), skinD = MAT.skin(0x55524f), rock = MAT.of(0x302d2a, 0.95), rockB = MAT.of(0x423e3a, 0.95), gore = ctx.gore !== false, wet = gore ? MAT.of(0x6a0507, 0.3) : MAT.ash;
  const hand = new THREE.Group(), fist = new THREE.Group();
  fist.add(at(box(1.26, 1.02, 0.74, skin, 0.24), 0, 0.72, -0.16));                                                           // back of the hand
  fist.add(at(blob(0.5, 0.3, 0.4, skin, { detail: 2 }), 0, 1.2, -0.14));
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.318, s = i === 3 ? 0.88 : 1;
    fist.add(at(blob(0.17 * s, 0.16, 0.17, skinD, { detail: 1 }), x, 0.2, -0.46));                                           // knuckle
    fist.add(at(box(0.295 * s, 0.36, 0.76, skin, 0.12), x, 0.2, -0.02));                                                     // first joint, flat on the ground
    fist.add(at(box(0.285 * s, 0.6, 0.32, skin, 0.12), x, 0.52, 0.3, -0.1));                                                 // second joint, standing
    fist.add(at(box(0.2 * s, 0.045, 0.03, skinD, 0.01), x, 0.52, 0.47));                                                     // the crease
    fist.add(at(box(0.18 * s, 0.14, 0.05, MAT.oldbone, 0.02), x, 0.83, 0.3, 0.9));                                           // a nail the size of a spade
  }
  fist.add(at(box(0.38, 0.66, 0.38, skin, 0.16), 0.6, 0.9, 0.1, 0.2, 0, 0.42)); fist.add(at(box(0.31, 0.31, 0.66, skin, 0.14), 0.4, 0.66, 0.46, 0.1, -1.05, 0));        // thumb, folded across
  fist.add(at(box(0.2, 0.1, 0.2, MAT.oldbone, 0.04), 0.13, 0.64, 0.7, 0.2, -1.05, 0));
  for (let i = 0; i < 4; i++) fist.add(at(box(0.035, r.range(0.25, 0.5), 0.02, skinD, 0.01), r.range(-0.45, 0.45), 0.95, 0.215, 0, 0, r.range(-0.6, 0.6)));       // old scars
  if (gore) for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.318; fist.add(at(blob(0.13, 0.11, 0.05, wet, { detail: 1 }), x + r.range(-0.04, 0.04), 0.14, 0.375)); fist.add(at(blob(0.025, r.range(0.1, 0.22), 0.02, wet, { detail: 1 }), x + r.range(-0.08, 0.08), 0.3, 0.475)); }
  fist.scale.setScalar(1.5); hand.add(fist);
  hand.add(at(taper(4.2, 0.9, 0.6, skin, { seg: 16, bulge: 0.22, at: 0.4 }), 0, 5.95, -0.2));                                // forearm, out of the top of the picture
  hand.add(at(strap(0.69, 0.7, MAT.blackiron, { thick: 0.08, seg: 20 }), 0, 2.45, -0.2)); hand.add(at(strap(0.7, 0.11, MAT.iron, { thick: 0.11, seg: 20 }), 0, 2.76, -0.2)); hand.add(at(strap(0.69, 0.11, MAT.iron, { thick: 0.11, seg: 20 }), 0, 2.14, -0.2));
  hand.add(at(rivets(11, 0.79, 0.055, MAT.steel, { y: 2.45 }), 0, 0, -0.2));
  hand.rotation.set(0.06, 0.2, -0.24); hand.position.set(0.1, -0.16, 0); g.add(hand);
  // the ground: slabs levered up round the blow, chips in the air
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU + r.range(-0.1, 0.1), front = Math.cos(a - 0.4) > 0.2, rad = r.range(1.75, 2.0), t = front ? r.range(0.2, 0.35) : r.range(0.5, 0.85);
    const s = at(box(r.range(0.6, 0.95), r.range(0.14, 0.24), r.range(0.7, 1.0), i % 2 ? rock : rockB, 0.04), 0, 0, 0, -t, 0, r.range(-0.15, 0.15)); g.add(at(grp(s), Math.sin(a) * rad, 0.1, Math.cos(a) * rad, 0, a, 0));
  }
  for (let i = 0; i < 9; i++) { const a = r() * TAU, rad = r.range(2.6, 3.3); g.add(at(box(r.range(0.4, 0.8), 0.12, r.range(0.4, 0.7), i % 2 ? rockB : rock, 0.03), Math.sin(a) * rad, 0.05, Math.cos(a) * rad, r.range(-0.2, 0.2), a, r.range(-0.2, 0.2))); }
  for (let i = 0; i < 13; i++) { const a = r() * TAU, rad = r.range(1.5, 3.0), s = r.range(0.06, 0.17); g.add(at(blob(s, s * r.range(0.6, 1), s * r.range(0.7, 1.2), i % 3 ? rock : rockB, { detail: 1 }), Math.sin(a) * rad, r.range(0.6, 2.6), Math.cos(a) * rad, r() * 3, r() * 3, 0)); }
  g.add(at(blob(2.3, 0.03, 2.0, wet, { detail: 2 }), 0.05, 0.02, 0.3));
  for (let i = 0; i < 9; i++) { const a = -1.0 + i / 8 * 2.9 + r.range(-0.1, 0.1); g.add(at(spike(r.range(0.04, 0.08), r.range(0.5, 1.0), wet, 5), Math.sin(a) * 1.3, 0.08, Math.cos(a) * 1.3, 1.42 + r.range(-0.08, 0.08), a, 0)); }
  // whoever it was: one arm and a helmet
  g.add(at(grp(at(taper(0.55, 0.085, 0.065, MAT.skin('tan'), { seg: 8 }), 0, 0, 0), at(box(0.08, 0.15, 0.13, MAT.skin('tan'), 0.03), 0, -0.62, 0), at(strap(0.072, 0.2, MAT.leather, { seg: 8 }), 0, -0.38, 0)), -0.5, 0.1, 1.05, -1.4, -0.45, 0));
  g.add(at(grp(lathe([[0.22, 0], [0.23, 0.09], [0.19, 0.21], [0.09, 0.28], [0.001, 0.29]], MAT.iron, 12), at(strap(0.225, 0.045, MAT.blackiron, { seg: 12 }), 0, 0.035, 0)), 1.55, 0.22, 1.6, 1.9, 0.4, 0.5));
  return { root: g, f: { yaw: -26, pitch: 6, tint: 0x3c2a1e, box: [-2.4, -0.05, -1.5, 2.4, 3.9, 1.5], pad: 0.92, glowY: 0.5, key: 1.1, rim: 1.2 } };
}
// a fighter built here, so the spell art never depends on the other units files
function champion(ctx, o = {}) {
  const h = makeHumanoid({ ...ctx, seed: o.seed ?? 9, height: 1.76, heads: 5.6, bulk: 1.18, shoulders: 1.08, skin: o.skin || 'tan', gait: 'soldier', hold: o.hold || { R: 'high', L: 'guard' }, attack: o.attack || 'chop', pool: false,
    look: { legs: MAT.rag(0x332e29), feet: MAT.hide, torso: o.bare ? undefined : MAT.rag(0x4a4034) }, face: Object.assign({ mad: 0.8, teeth: 7, bad: 0.6, beard: 'full', hair: 'crop', jaw: 1.15, brow: 1.3, scar: true, hairHex: 0x2a1d14 }, o.face) });
  if (!o.bare) h.cuirass({ mat: MAT.iron }).pauldron('both', { size: 1.1 }).bracers({ mat: MAT.iron });
  h.belt().tabard().greaves();
  if (o.helm) h.helm(o.helm);
  if (o.dress) o.dress(h);
  if (o.weapon !== false) h.hold('R', o.weapon || GEAR.axe({ len: 0.7, head: 0.3 }));
  return h.finish();
}
// Ice Tomb: a man caught mid-swing, mouth open, in a block of ice.
function spellIce(ctx) {
  const g = new THREE.Group(), r = rng(12), a = champion(ctx, { helm: 'nasal', seed: 9 });
  a.onPose = P => { P.jaw = 1; P.brow = 1; P.nPitch -= 0.15; };
  const st = REST(); settle(a, st, 30); for (let x = 0; x < 0.3; x += 1 / 60) { st.t += 1 / 60; st.attack = x; a.update(st); }
  st.frozen = true; a.update(st); g.add(a.root);
  const ice = new THREE.MeshStandardMaterial({ color: 0x9fd0ea, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.3, flatShading: true, depthWrite: false, envMapIntensity: 2.2, emissive: 0x123a52, emissiveIntensity: 0.55, side: THREE.DoubleSide });
  const edge = new THREE.LineBasicMaterial({ color: 0xe6f6ff, transparent: true, opacity: 0.55 });
  const shard = (h, rad, x, z, rx, rz, ry) => {
    const body = new THREE.CylinderGeometry(rad * 0.72, rad, h * 0.74, 6), tip = new THREE.ConeGeometry(rad * 0.72, h * 0.26, 6); body.translate(0, h * 0.37, 0); tip.translate(0, h * 0.87, 0);
    const geo = THREE.mergeGeometries([body, tip], false), m = new THREE.Mesh(geo, ice); m.renderOrder = 3; m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edge));
    at(m, x, -0.02, z, rx, ry, rz); g.add(m); return m;
  };
  shard(2.75, 0.78, 0.02, 0.05, 0.03, -0.04, 0.2);
  shard(2.0, 0.5, -0.72, -0.1, -0.05, 0.38, 0.5); shard(2.2, 0.52, 0.76, -0.2, -0.1, -0.36, 0.1); shard(1.05, 0.36, 0.62, 0.55, 0.3, -0.42, 0.9); shard(0.9, 0.34, -0.6, 0.6, 0.3, 0.45, 0.3); shard(1.9, 0.5, -0.1, -0.75, -0.42, 0.08, 0.7);
  for (let i = 0; i < 9; i++) { const an = r() * TAU, rad = r.range(1.0, 1.5); shard(r.range(0.3, 0.7), r.range(0.1, 0.18), Math.sin(an) * rad, Math.cos(an) * rad, Math.cos(an) * 0.6, -Math.sin(an) * 0.6, r() * 3); }
  g.add(at(blob(1.7, 0.02, 1.7, MAT.of(0x4f6f82, 0.3), { detail: 2 }), 0, 0.012, 0));
  return { root: g, f: { yaw: 22, pitch: 6, tint: 0x17303f, edge: 0x030608, rimHex: 0xbfe6ff, rim: 1.4, keyHex: 0xe8f2ff, key: 0.9, env: 1.2, glowY: 0.55, box: [-1.2, 0, -1, 1.2, 2.85, 1], pad: 1.0 } };
}
// one tongue of flame: hot at the root, deep red and thinning to nothing at the lick (drawn additively, so they pile up bright)
function flame(h, rad, seed, hot = 1) {
  const n = 12, m = 7, pos = [], col = [], idx = [], r = rng(seed), ph = r() * 6, c = new THREE.Color(), c0 = new THREE.Color(1.5 * hot, 0.62 * hot, 0.13 * hot), c1 = new THREE.Color(0.95 * hot, 0.17 * hot, 0.02), c2 = new THREE.Color(0.3, 0.02, 0.0);
  for (let i = 0; i <= n; i++) {
    const k = i / n, w = rad * (k < 0.18 ? lerp(0.7, 1, k / 0.18) : Math.pow(Math.max(0, 1 - (k - 0.18) / 0.82), 0.9)) + 0.002, ox = Math.sin(k * 3.4 + ph) * rad * 0.8 * k, oz = Math.cos(k * 2.6 + ph * 1.7) * rad * 0.4 * k;
    if (k < 0.3) c.copy(c0).lerp(c1, k / 0.3); else c.copy(c1).lerp(c2, (k - 0.3) / 0.7);
    const al = k < 0.08 ? k / 0.08 : 1 - smooth((k - 0.45) / 0.55);
    for (let j = 0; j < m; j++) { const a = j / m * TAU; pos.push(ox + Math.cos(a) * w, k * h, oz + Math.sin(a) * w * 0.7); col.push(c.r, c.g, c.b, al); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m; idx.push(a, a + m, b, b, a + m, b + m); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); geo.setIndex(idx);
  return geo;
}
// Hellfire: a wall of flame, a skull on a pike in the middle of it, and two hands that did not get out.
function spellFire(ctx) {
  const g = new THREE.Group(), r = rng(23), char = MAT.of(0x15110f, 0.9), charB = MAT.of(0x241a15, 0.85), fm = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide, fog: false });
  const add = (h, rad, x, z, seed, hot) => { const m = new THREE.Mesh(flame(h, rad, seed, hot), fm); m.position.set(x, 0.02, z); m.renderOrder = 4; g.add(m); };
  for (let i = 0; i < 13; i++) { const k = i / 12, x = lerp(-1.9, 1.9, k) + r.range(-0.1, 0.1); add(lerp(2.7, 1.5, Math.abs(k - 0.5) * 2) * r.range(0.8, 1.12), r.range(0.3, 0.44), x, -0.55 - 0.3 * Math.cos((k - 0.5) * PI), 30 + i, 0.7); }
  for (let i = 0; i < 12; i++) { const k = i / 11, x = lerp(-1.7, 1.7, k) + r.range(-0.12, 0.12); add(r.range(0.9, 1.7), r.range(0.2, 0.3), x, -0.1 + r.range(-0.1, 0.1), 50 + i, 0.9); }
  for (let i = 0; i < 11; i++) { const k = i / 10, x = lerp(-1.85, 1.85, k) + r.range(-0.1, 0.1); if (Math.abs(x) < 0.3) continue; add(r.range(0.35, 0.75), r.range(0.12, 0.2), x, 0.55 + r.range(-0.08, 0.14), 70 + i, 1.0); }
  // the pike and its skull
  g.add(at(cyl(0.03, 0.04, 2.1, char, 6), 0, 1.05, 0.25, 0.04, 0, 0.05)); g.add(at(spike(0.035, 0.26, char, 5), -0.055, 2.08, 0.29, 0.04, 0, 0.05));
  const skull = GEAR.skull({ r: 0.2, mat: charB }); g.add(at(skull, -0.045, 2.02, 0.3, 0.12, -0.28, 0.1));
  g.add(at(box(0.26, 0.05, 0.05, char, 0.01), -0.02, 1.48, 0.27, 0, 0, 0.1));
  for (const s of [1, -1]) {
    const arm = new THREE.Group(); arm.add(bone(0.62, 0.04, charB, 1.5)); const fore = at(grp(at(bone(0.56, 0.026, charB, 1.4), 0.03, 0, 0), at(bone(0.56, 0.022, char, 1.4), -0.03, 0, 0)), 0, 0.62, 0, 0.5 * s, 0, 0);
    fore.add(at(boneHand(1.5, 0.35, charB), 0, 0.58, 0, 0.5, s * 0.6, 0)); arm.add(fore);
    g.add(at(arm, s * 0.95, 0.05, 0.42, -0.18 - (s > 0 ? 0.25 : 0), s * 0.5, -s * 0.32));
  }
  g.add(at(blob(2.0, 0.03, 1.1, MAT.of(0x0c0a09, 1), { detail: 2 }), 0, 0.012, 0.1));
  const ember = MAT.glow(0xff6a1a, 1.4);
  for (let i = 0; i < 16; i++) g.add(at(blob(r.range(0.03, 0.09), 0.012, r.range(0.03, 0.08), ember, { detail: 1 }), r.range(-1.7, 1.7), 0.035, r.range(0.25, 0.95)));
    return { root: g, f: { yaw: 0, pitch: 3, tint: 0x2a0b04, edge: 0x030101, key: 0.1, rim: 0.45, rimHex: 0xff7a30, env: 0.3, under: [0xff6a20, 20, 0, 0.9, -0.2], glowY: 0.4, box: [-1.6, 0, -0.6, 1.6, 2.75, 0.6], pad: 1.0 } };
}
// Blood Frenzy: a man who has stopped feeling anything but this, coming at you through a pool of it.
function spellFrenzy(ctx) {
  const gore = ctx.gore !== false, wet = gore ? MAT.of(0x4a0305, 0.55) : MAT.ash, g = new THREE.Group(), r = rng(5);
  const a = champion(ctx, { seed: 31, bare: true, skin: 'ruddy', weapon: GEAR.axe({ len: 0.62, head: 0.3, spike: true }), hold: { R: 'high', L: 'high' }, attack: 'dual',
    face: { mad: 1, eye: 1.2, teeth: 8, bad: 0.75, beard: 'braid', hair: 'mohawk', jaw: 1.25, chin: 0.8, brow: 1.5, nose: 1.2, hairHex: 0x1a1210 },
    dress(h) {
      const D = h.D;
      h.pauldron('L', { size: 1.25, spikes: 3 }).bracers({ mat: MAT.leather }).skirt({ n: 8, len: D.thigh * 0.6, mat: MAT.hide });
      h.add('chest', strap(D.sh * 1.02, 0.07, MAT.leather, { flat: D.depth * 1.3 / (D.sh * 1.02), thick: 0.02 }), 0, D.T * 0.22, 0, 0, 0, -0.62);
      h.add('chest', strap(D.sh * 1.02, 0.07, MAT.leather, { flat: D.depth * 1.3 / (D.sh * 1.02), thick: 0.02 }), 0, D.T * 0.22, 0, 0, 0, 0.62);
      h.add('chest', lathe([[0.001, 0.02], [0.05, 0.015], [0.065, 0], [0.001, -0.005]], MAT.iron, 8), 0, D.T * 0.22, D.depth * 1.32, PI / 2);
      h.hold('L', GEAR.axe({ len: 0.55, head: 0.26 }));
      if (gore) { h.add('weaponR', blob(0.02, 0.13, 0.1, wet, { detail: 1 }), 0, 0.58, 0.16); h.add('weaponL', blob(0.02, 0.1, 0.09, wet, { detail: 1 }), 0, 0.5, 0.14);
        h.add('jaw', rope([[D.R * 0.14, -D.R * 0.02, D.R * 0.72], [D.R * 0.16, -D.R * 0.3, D.R * 0.76], [D.R * 0.13, -D.R * 0.6, D.R * 0.7]], D.R * 0.03, wet, 5)); }
    } });
  a.onPose = P => { P.jaw = 1; P.brow = -1; P.nPitch -= 0.22; P.blink = 0; P.cPitch += 0.12; };
  const st = REST(); st.raging = true; st.speed = 3.4; st.moving = true; settle(a, st, 50);
  for (let x = 0; x < 0.3; x += 1 / 60) { st.t += 1 / 60; st.attack = x; a.update(st); }
  g.add(a.root);
  g.add(at(blob(1.5, 0.025, 1.3, wet, { detail: 2 }), 0, 0.015, 0.1));
  for (let i = 0; i < 9; i++) { const an = r() * TAU, rad = r.range(0.5, 1.2), s = r.range(0.025, 0.05); g.add(at(blob(s, s * 1.5, s, wet, { detail: 1 }), Math.sin(an) * rad, r.range(0.25, 0.8), Math.cos(an) * rad)); }
  return { root: g, f: { yaw: 18, pitch: -3, tint: 0x4a0a08, edge: 0x050101, rimHex: 0xff3a24, rim: 1.5, key: 1.05, glowY: 0.56, box: [-0.72, 0.62, -0.7, 0.72, 2.22, 0.9], pad: 0.9, fov: 22 } };
}
// Possession: a soldier hung like a puppet from a hand that is not his.
function spellPossess(ctx) {
  const g = new THREE.Group(), glow = 0xcab4ff, thread = MAT.glow(glow, 0.9);
  const a = champion(ctx, { seed: 14, helm: 'kettle', weapon: GEAR.sword(), hold: { R: 'side', L: 'side' }, face: { mad: 0.2, glowEyes: glow, teeth: 6, bad: 0.4, beard: 'stubble', hair: 'crop', jaw: 1.1 } });
  a.onPose = P => { P.rootY = 0.2; P.fPitchL = 1.05; P.fPitchR = 0.9; P.fzL = -0.06; P.fzR = 0.05; P.fxL = -0.02; P.fxR = -0.02; P.by = -0.02; P.kneeOut = 0.02; P.hRoll = 0.06; P.sPitch = 0.12; P.cPitch = 0.1; P.cRoll = -0.05;
    P.nPitch = 0.1; P.nRoll = 0.5; P.nYaw = -0.15; P.jaw = 0.55; P.brow = 1; P.blink = 0; P.shL = 0.35; P.shR = 0.3;
    P.aSwL = 0.15; P.aOutL = 1.3; P.elL = 1.45; P.aTwL = -0.2; P.wPitchL = 0.9; P.aSwR = 0.25; P.aOutR = 1.05; P.elR = 1.3; P.aTwR = 0.2; P.wPitchR = 0.8; };
  const st = REST(); settle(a, st, 60); g.add(a.root); g.updateMatrixWorld(true);
  // the cross, the threads and the hand that holds them
  const top = 2.62, cross = new THREE.Group(); cross.add(at(box(1.5, 0.06, 0.09, MAT.darkwood, 0.015), 0, 0, 0)); cross.add(at(box(0.09, 0.06, 0.9, MAT.darkwood, 0.015), 0, 0.03, 0)); at(cross, 0, top, 0.05, 0.06, 0, -0.1); g.add(cross);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
  const string = (joint, x, z, dy = 0) => {
    a.j[joint].getWorldPosition(p); p.y += dy; q.set(x, top - x * 0.1, z + 0.05); d.subVectors(q, p); const len = d.length(), m = cyl(0.007, 0.007, len, thread, 4);
    m.position.copy(p).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(up, d.normalize()); g.add(m);
  };
  string('handL', 0.68, 0); string('handR', -0.68, 0); string('helm', 0, 0.3, 0.1); string('kneeL', 0.2, -0.35); string('kneeR', -0.2, -0.35);
  const hand = boneHand(3.6, 0.72, MAT.bone); g.add(at(hand, 0.1, top + 0.46, -0.1, PI * 0.5 + 0.35, 0, PI * 0.02));
  g.add(at(grp(at(bone(1.6, 0.07, MAT.bone, 1.4), 0.085, 0, 0), at(bone(1.6, 0.06, MAT.oldbone, 1.4), -0.085, 0, 0)), 0.1, top + 0.46, -0.1, -0.55, 0, 0.12));
  return { root: g, f: { yaw: 14, pitch: -2, tint: 0x2c2042, edge: 0x040308, rimHex: 0xb9a0ff, rim: 1.5, key: 0.8, glowY: 0.66, box: [-1.0, 0.75, -0.6, 1.0, 3.3, 0.6], pad: 0.96, floor: false } };
}
// Black Wings: ravens, coming straight at you.
function spellWings(ctx) {
  const g = new THREE.Group(), r = rng(41), black = MAT.of(0x0e0e11, 0.72), wing = MAT.of(0x0b0b0e, 0.66);
  const proto = makeFlyer({ ...ctx, seed: 2, span: 1.15, length: 0.46, hide: black, wingMat: wing, beak: 0.62, radius: 0.3 }).finish();
  const birds = [[0.1, 1.55, 1.5, 2.1, 0.08, 0.05], [-0.95, 2.2, 0.6, 1.4, 0.35, 0.3], [1.1, 2.05, 0.4, 1.5, -0.4, -0.28], [-0.8, 0.95, 0.5, 1.25, 0.25, 0.45], [0.95, 0.95, 0.1, 1.2, -0.3, -0.4],
    [-1.5, 1.5, -0.5, 1.05, 0.5, 0.2], [1.65, 1.45, -0.8, 1.0, -0.5, 0.1], [0.15, 2.65, -0.6, 1.1, 0.0, -0.2], [-0.45, 1.8, -1.2, 0.85, 0.15, 0.3], [0.7, 2.8, -1.5, 0.7, -0.2, 0], [-1.3, 2.8, -1.4, 0.7, 0.3, -0.1]];
  birds.forEach((b, i) => {
    const f = i ? proto.clone() : proto, st = REST(); st.z = 1; st.speed = 2.5; st.moving = true; st.u = { id: i + 1, int: 1 };
    for (let k = 0; k < 20 + ((i * 7) % 13); k++) { st.t += 1 / 60; f.update(st); }
    at(f.root, b[0], b[1], b[2], -0.12 + (i % 3) * 0.1, b[4], b[5], b[3]); g.add(f.root);
  });
  for (let i = 0; i < 12; i++) g.add(at(strip(0.05, r.range(0.14, 0.26), wing, { taper: 0.25, segs: 2 }), r.range(-1.8, 1.8), r.range(0.5, 3.0), r.range(-1.2, 1.4), r() * 6, r() * 6, r() * 6));
  return { root: g, f: { yaw: 8, pitch: -4, tint: 0x687280, edge: 0x07080a, rimHex: 0xcfe0ff, rim: 0.9, key: 1.0, env: 0.8, floor: false, glowY: 0.54, box: [-1.6, 0.6, -1, 1.6, 3.0, 1.2], pad: 0.96 } };
}
const SPELLS = { fist: spellFist, icetomb: spellIce, hellfire: spellFire, frenzy: spellFrenzy, possess: spellPossess, wings: spellWings };

// ---------------------------------------------------------------------------------------------------------------------
// Subjects: giants
// ---------------------------------------------------------------------------------------------------------------------
function giantSubject(id, ctx) {
  if (!ART.giants || !GIANTS[id]) return null;
  const G = ART.giants.buildGiant(id, { team: ctx.team, gore: ctx.gore, tilt: 0.06 }), st = { t: 7, dt: 1 / 30, hp: 1, hands: 2, lead: 0.4, mood: 'menace', look: { x: 3, y: 5, z: 30 } };
  for (let i = 0; i < 45; i++) { st.t += st.dt; G.update(st); }
  const tint = _col.set(GIANTS[id].color).lerp(_clear.set(0x2a2624), 0.55).multiplyScalar(0.16).getHex();
  return { root: G.root, f: { yaw: 13, pitch: -7, crop: [0.4, 1.02], tint, edge: 0x040404, floor: false, rim: 1.3, glowY: 0.62, pad: 1.02, fov: 24 } };
}

// ---------------------------------------------------------------------------------------------------------------------
// The stand-in: a quiet silhouette on the same vignette (also what a canvas shows until its portrait is drawn)
// ---------------------------------------------------------------------------------------------------------------------
const SHAPES = {
  giant: g => { g.moveTo(0.02, 1); g.bezierCurveTo(0.05, 0.64, 0.24, 0.55, 0.38, 0.52); g.lineTo(0.38, 0.46); g.bezierCurveTo(0.29, 0.41, 0.29, 0.15, 0.5, 0.15); g.bezierCurveTo(0.71, 0.15, 0.71, 0.41, 0.62, 0.46); g.lineTo(0.62, 0.52); g.bezierCurveTo(0.76, 0.55, 0.95, 0.64, 0.98, 1); },
  troop: g => { g.moveTo(0.2, 1); g.bezierCurveTo(0.2, 0.66, 0.31, 0.55, 0.43, 0.53); g.lineTo(0.43, 0.48); g.bezierCurveTo(0.35, 0.44, 0.36, 0.24, 0.5, 0.24); g.bezierCurveTo(0.64, 0.24, 0.65, 0.44, 0.57, 0.48); g.lineTo(0.57, 0.53); g.bezierCurveTo(0.69, 0.55, 0.8, 0.66, 0.8, 1); },
  building: g => { g.moveTo(0.3, 1); g.lineTo(0.38, 0.44); g.lineTo(0.33, 0.44); g.lineTo(0.33, 0.3); g.lineTo(0.42, 0.3); g.lineTo(0.42, 0.36); g.lineTo(0.47, 0.36); g.lineTo(0.47, 0.3); g.lineTo(0.53, 0.3); g.lineTo(0.53, 0.36); g.lineTo(0.58, 0.36); g.lineTo(0.58, 0.3); g.lineTo(0.67, 0.3); g.lineTo(0.67, 0.44); g.lineTo(0.62, 0.44); g.lineTo(0.7, 1); },
  spell: g => { for (let i = 0; i < 16; i++) { const a = i / 16 * TAU - PI / 2, r = i % 2 ? 0.13 : i % 4 ? 0.24 : 0.34; g[i ? 'lineTo' : 'moveTo'](0.5 + Math.cos(a) * r, 0.52 + Math.sin(a) * r); } },
};
function standIn(canvas, kind, id) {
  const g = canvas.getContext('2d'); if (!g) return;
  const w = canvas.width, h = canvas.height, s = Math.min(w, h), card = CARDS[id] || TOKENS[id], shape = kind === 'giant' ? 'giant' : card && card.type === 'spell' ? 'spell' : card && card.type === 'building' ? 'building' : 'troop';
  const tint = kind === 'giant' && GIANTS[id] ? GIANTS[id].color : shape === 'spell' ? '#6a4a8a' : '#8a5a3c';
  g.save(); g.clearRect(0, 0, w, h);
  let gr = g.createRadialGradient(w / 2, h * 0.44, s * 0.04, w / 2, h / 2, Math.hypot(w, h) * 0.56);
  gr.addColorStop(0, '#2b2420'); gr.addColorStop(0.55, '#15110f'); gr.addColorStop(1, '#060505'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.globalAlpha = 0.16; gr = g.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.4, s * 0.5); gr.addColorStop(0, tint); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
  g.translate((w - s) / 2, h - s); g.scale(s, s);
  g.beginPath(); SHAPES[shape](g); g.closePath();
  gr = g.createLinearGradient(0.2, 0.15, 0.8, 1); gr.addColorStop(0, '#1d1917'); gr.addColorStop(1, '#090808'); g.fillStyle = gr; g.fill();
  g.lineWidth = 0.008; g.strokeStyle = tint; g.globalAlpha = 0.28; g.stroke();
  g.restore();
}

// ---------------------------------------------------------------------------------------------------------------------
// Cache, queue and the public calls
// ---------------------------------------------------------------------------------------------------------------------
const CACHE = new Map(), QUEUE = [], WARMED = new Set();
let ticking = false, paused = false;
function dims(size) { const w = Array.isArray(size) ? size[0] : typeof size === 'object' && size ? size.w : size || 256, h = Array.isArray(size) ? size[1] : typeof size === 'object' && size ? size.h : size || 256; return [Math.max(8, Math.round(w)), Math.max(8, Math.round(h))]; }
function subject(kind, id, ctx) {
  if (kind === 'giant') return giantSubject(id, ctx);
  const card = CARDS[id] || TOKENS[id]; if (!card) return null;
  return card.type === 'spell' ? (SPELLS[id] ? SPELLS[id](ctx) : null) : unitSubject(id, ctx);
}
function draw(job) {
  const c = job.canvas; if (c.done) return;
  let sub = null;
  try {
    sub = subject(job.kind, job.id, job.ctx);
    if (sub) { shoot(studio(job.renderer), sub.root, sub.f, c); c.fallback = false; }
    else { standIn(c, job.kind, job.id); c.fallback = true; }
  } catch (e) {
    if (typeof console !== 'undefined') console.warn(`[portraits] ${job.kind} "${job.id}" could not be drawn, using a silhouette:`, e);
    standIn(c, job.kind, job.id); c.fallback = true;
  }
  if (sub && !sub.keepGeometry) sub.root.traverse(o => { if (o.geometry && o.geometry.dispose) o.geometry.dispose(); });
  c.done = true; job.resolve(c);
}
function tick() {
  ticking = false;
  if (!QUEUE.length) return;
  if (!paused && ART.loaded && !(typeof document !== 'undefined' && document.hidden)) {
    const job = QUEUE.shift(); draw(job);
    if (!QUEUE.length) { const S = STUDIOS.get(job.renderer); if (S) dropTargets(S); }
  }
  schedule();
}
function schedule() {
  if (ticking || !QUEUE.length) return;
  ticking = true;
  if (!ART.loaded) loadArt().then(() => { ticking = false; schedule(); });
  else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick); else setTimeout(tick, 16);
}
export function renderPortrait(renderer, kind, id, size = 256, opts = {}) {
  const [w, h] = dims(size), team = opts.team || 'me', gore = opts.gore !== false, key = `${kind}:${id}:${w}x${h}:${team}:${gore ? 1 : 0}`;
  let c = CACHE.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = w; c.height = h; c.done = false; c.fallback = false;
    standIn(c, kind, id);
    const job = { canvas: c, renderer, kind, id, ctx: { team, gore }, resolve: null };
    c.ready = new Promise(res => { job.resolve = res; });
    c.job = job; CACHE.set(key, c);
    if (!renderer) { c.done = c.fallback = true; job.resolve(c); } else { QUEUE.push(job); loadArt(); }
  }
  if (!c.done && renderer) {
    if (ART.loaded && !opts.lazy) { const i = QUEUE.indexOf(c.job); if (i >= 0) QUEUE.splice(i, 1); draw(c.job); }
    else schedule();
  }
  if (renderer && opts.warm !== false) {
    const wk = `${kind}:${w}x${h}:${team}:${gore ? 1 : 0}`;
    if (!WARMED.has(wk)) { WARMED.add(wk); for (const o of kind === 'giant' ? Object.keys(GIANTS) : Object.keys(CARDS)) if (o !== id) renderPortrait(renderer, kind, o, size, Object.assign({}, opts, { lazy: true, warm: false })); }
  }
  return c;
}
// Queue every card and giant portrait at this size, one per frame. Resolves when they are all drawn.
export function warmPortraits(renderer, size = 256, opts = {}) {
  const all = [], o = Object.assign({}, opts, { lazy: true, warm: false });
  for (const id of Object.keys(CARDS)) all.push(renderPortrait(renderer, 'card', id, size, o).ready);
  for (const id of Object.keys(GIANTS)) all.push(renderPortrait(renderer, 'giant', id, opts.giantSize || size, o).ready);
  return Promise.all(all);
}
// Resolves when the art modules have been looked for: after this, a plain renderPortrait() call returns a finished canvas.
export function portraitsReady() { return loadArt(); }
export function pausePortraits(on = true) { paused = !!on; if (!paused) schedule(); }
export function portraitsPending() { return QUEUE.length; }
export function clearPortraits() { for (const c of CACHE.values()) if (!c.done) { c.done = true; c.job.resolve(c); } CACHE.clear(); QUEUE.length = 0; WARMED.clear(); }
loadArt();
