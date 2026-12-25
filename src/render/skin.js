// One draw call per fighter.
// The kit bakes a fighter into one painted mesh per moving joint (about 30), all on the same shader. On a phone that is
// 30 draw calls a fighter, twice with shadows. skinActor() folds those meshes into ONE rigidly skinned mesh: every
// vertex follows exactly one "bone", and the bones are the original joint meshes themselves, so the actor's own
// animation code keeps driving the same objects and never knows. The originals stay in the tree (their matrices are
// the bones) but move to a layer no camera draws.
//
//   const skin = skinActor(actor.root, cacheKey | null);   // null: nothing to fold (fewer than 3 painted meshes)
//   skin.sync();        // every frame after actor.update()/death(): hides the parts the actor has hidden or removed
//   skin.dispose();     // frees the bone texture (the folded geometry is shared between clones and kept)
//
// cacheKey: clones of one prefab share their geometry, so the folded geometry is built once per key. Pass null for
// one-off actors (hands, hearts, giants): they get their own geometry, which then belongs to their tree.
import * as THREE from '../../vendor/three.min.js';

const HIDDEN_LAYER = 7;
const cache = new Map();            // key -> { src: [geometry...], geo }
const IDENTITY = new THREE.Matrix4();

function fold(meshes) {
  let nv = 0, ni = 0;
  for (const m of meshes) { const g = m.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), pbr = new Float32Array(nv * 3);
  const bone = new Uint8Array(nv * 4), wgt = new Uint8Array(nv * 4), idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
  let v = 0, k = 0;
  for (let b = 0; b < meshes.length; b++) {
    const m = meshes[b], g = m.geometry, n = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, R = g.attributes.pbr;
    for (let i = 0; i < n; i++) {
      const o = (v + i) * 3;
      pos[o] = P.getX(i); pos[o + 1] = P.getY(i); pos[o + 2] = P.getZ(i);
      nor[o] = N.getX(i); nor[o + 1] = N.getY(i); nor[o + 2] = N.getZ(i);
      if (C) { col[o] = C.getX(i); col[o + 1] = C.getY(i); col[o + 2] = C.getZ(i); } else { col[o] = col[o + 1] = col[o + 2] = 0.5; }
      if (R) { pbr[o] = R.getX(i); pbr[o + 1] = R.getY(i); pbr[o + 2] = R.getZ(i); } else { pbr[o] = 0.8; }
      bone[(v + i) * 4] = b; wgt[(v + i) * 4] = 255;
    }
    // A joint under a mirrored parent draws inside out unless its triangles are turned round.
    const flip = m.matrixWorld.determinant() < 0, I = g.index, c = I ? I.count : n;
    for (let i = 0; i + 2 < c; i += 3) {
      const a = I ? I.getX(i) : i, b2 = I ? I.getX(i + 1) : i + 1, c2 = I ? I.getX(i + 2) : i + 2;
      idx[k++] = v + a; idx[k++] = v + (flip ? c2 : b2); idx[k++] = v + (flip ? b2 : c2);
    }
    v += n;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(bone, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(wgt, 4, true));
  geo.setIndex(new THREE.BufferAttribute(k === ni ? idx : idx.subarray(0, k), 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1e4);   // never culled: the bones carry it anywhere
  return geo;
}

function same(a, meshes) { if (a.length !== meshes.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== meshes[i].geometry) return false; return true; }

export function skinActor(root, key) {
  const meshes = [];
  let mat = null;
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.material || !o.material.userData || !o.material.userData.isPaint || o.material.transparent) return;
    if (!mat) mat = o.material;
    if (o.material === mat && meshes.length < 255) meshes.push(o);
  });
  if (meshes.length < 3) return null;
  root.updateMatrixWorld(true);
  let hit = key ? cache.get(key) : null;
  if (!hit || !same(hit.src, meshes)) { hit = { src: meshes.map(m => m.geometry), geo: fold(meshes) }; if (key) cache.set(key, hit); }
  const n = meshes.length, inverses = [];
  for (let i = 0; i < n; i++) { inverses.push(IDENTITY); meshes[i].layers.set(HIDDEN_LAYER); }
  const skeleton = new THREE.Skeleton(meshes, inverses);
  const mesh = new THREE.SkinnedMesh(hit.geo, mat);
  mesh.bind(skeleton, IDENTITY);
  mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.skin = true;
  mesh.matrixAutoUpdate = false;
  root.add(mesh);
  // Which bones are hidden right now: a part is drawn only if it and everything above it is visible and still attached.
  const shown = new Uint8Array(n), index = new Map();
  for (let i = 0; i < n; i++) index.set(meshes[i], i);
  let any = false;
  const walk = o => {
    const kids = o.children;
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i]; if (!c.visible) continue;
      if (c.isMesh) { const b = index.get(c); if (b !== undefined) shown[b] = 1; }
      if (c.children.length) walk(c);
    }
  };
  const update = skeleton.update;
  skeleton.update = function () {
    update.call(this);
    if (!any) return;
    const m = this.boneMatrices;
    for (let i = 0; i < n; i++) if (!shown[i]) m.fill(0, i * 16, i * 16 + 16);
  };
  return {
    mesh, count: n,
    sync() {
      shown.fill(0); if (root.visible) walk(root);
      any = false; for (let i = 0; i < n; i++) if (!shown[i]) { any = true; break; }
    },
    dispose() { skeleton.dispose(); if (mesh.parent) mesh.parent.remove(mesh); if (!key) hit.geo.dispose(); },
  };
}
