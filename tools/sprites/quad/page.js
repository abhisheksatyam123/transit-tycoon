// quad/page.js - browser side of the quadruped + rider bake (A3-quad). Pure additions: reuses ../rig (humanoid rider rig, read-only)
// and ../compact/segweights.mjs (read-only). Scene units: horse normalised to height 1 (feet y=0, centred x/z, front +Z).
// window.api.loadHorse(url) / loadCavalry(horseUrl, riderUrl, riderLandmarks) ; frame(clip, dirIdx, u, C, mode) -> {png, feet[4], hipsErr}
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { setupKnight, addLights } from '../rig/rigscene.js';
import { computeSegWeights } from '../segweights.mjs';
import { fitQuad, skinQuad, BONES, LEGS, posePose, applyLandmarks } from './quadrig.js';

export const DIRS = [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4, Math.PI]; // S, SW, W, NW, N (camera azimuth from +Z)
const EL = Math.atan(0.5);
export const PX_PER_UNIT = 50;   // same px per horse-normalised unit for horse (cell 96) and cavalry (cell 128)
export const FEET_ROW = 0.86;    // ground line at 86% from the top of the cell
export const RIDER_SCALE = 0.84; // rider (1.75 m) vs horse normalised (withers ~0.77 units ~ 1.6 m)
let S = null;                    // { horse, rider|null, renderer }
let PPU = PX_PER_UNIT;            // px per unit for the current job (setPpu; carts are wider than a horse)

function renderer() {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setClearColor(0x000000, 0); return r;
}
function cameraFor(C, az) {
  const k = PPU;
  const cam = new THREE.OrthographicCamera(-C / 2 / k, C / 2 / k, 1, -1, 0.01, 100);
  const d = 10, target = new THREE.Vector3(0, 0.5, 0);
  cam.position.set(Math.sin(az) * Math.cos(EL) * d, target.y + Math.sin(EL) * d, Math.cos(az) * Math.cos(EL) * d);
  cam.lookAt(target); cam.updateMatrixWorld(true);
  const py = new THREE.Vector3(0, 0, 0).applyMatrix4(cam.matrixWorldInverse).y;
  cam.top = py + FEET_ROW * C / k; cam.bottom = cam.top - C / k; cam.updateProjectionMatrix();
  return cam;
}
function renderCanvas(scene, cam, C) {
  const r = S.renderer;
  r.setSize(2 * C, 2 * C, false); r.setViewport(0, 0, 2 * C, 2 * C); r.clear(); r.render(scene, cam);
  const out = document.createElement('canvas'); out.width = C; out.height = C;
  const g = out.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(r.domElement, 0, 0, C, C);
  return out;
}

// ---- horse: normalise, fit, skin, skeleton
const JOINT_OF = { hips: 'hips', spine1: 'spine1', spine2: 'spine2', spine3: 'spine3', neck: 'neck', head: 'head', tail1: 'tail1', tail2: 'tail2' };
for (const l of LEGS) { JOINT_OF[l + '_upper'] = l + '_hip'; JOINT_OF[l + '_lower'] = l + '_knee'; JOINT_OF[l + '_foot'] = l + '_ank'; }
const PARENT_OF = { spine1: 'hips', spine2: 'spine1', spine3: 'spine2', neck: 'spine3', head: 'neck', tail1: 'hips', tail2: 'tail1' };
for (const l of LEGS) { PARENT_OF[l + '_upper'] = (l[1] === 'F') ? 'spine3' : 'hips'; PARENT_OF[l + '_lower'] = l + '_upper'; PARENT_OF[l + '_foot'] = l + '_lower'; }

async function buildHorse(url, hlm = null) {
  const gltf = await new GLTFLoader().loadAsync(url);
  let src = null; gltf.scene.traverse(o => { if (!src && o.isMesh) src = o; });
  const geom = src.geometry.clone();
  const raw = geom.attributes.position.array;
  geom.computeBoundingBox(); const bb = geom.boundingBox;
  const H = bb.max.y - bb.min.y, cx = (bb.max.x + bb.min.x) / 2, cz = (bb.max.z + bb.min.z) / 2, y0 = bb.min.y;
  const P = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) { P[i] = (raw[i] - cx) / H; P[i + 1] = (raw[i + 1] - y0) / H; P[i + 2] = (raw[i + 2] - cz) / H; }
  geom.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geom.computeVertexNormals();
  const fit = applyLandmarks(fitQuad(P), hlm), sk = skinQuad(P, fit);
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sk.skinIndex, 4));
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sk.skinWeight, 4));
  const J = fit.J, bones = {};
  for (const b of BONES) { const bn = new THREE.Bone(); bn.name = b; bones[b] = bn; }
  const root = new THREE.Group(); root.name = 'horseRoot';
  for (const b of BONES) {
    const j = J[JOINT_OF[b]];
    if (!PARENT_OF[b]) bones[b].position.set(j[0], j[1], j[2]);
    else { const pj = J[JOINT_OF[PARENT_OF[b]]]; bones[b].position.set(j[0] - pj[0], j[1] - pj[1], j[2] - pj[2]); bones[PARENT_OF[b]].add(bones[b]); }
  }
  const mat = new THREE.MeshLambertMaterial({ map: src.material.map || null, color: src.material.map ? 0xffffff : 0xb08060, side: THREE.DoubleSide });
  const mesh = new THREE.SkinnedMesh(geom, mat); mesh.name = 'horse';
  mesh.add(bones.hips); root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONES.map(b => bones[b]));
  mesh.bind(skeleton);
  return { root, mesh, bones, skeleton, J, fit, sk, P, geom, rawH: H, restHips: bones.hips.position.clone(), notes: fit.notes, stats: sk.stats };
}

// ---- rider: humanoid rig (rigscene.setupKnight) + segmentation weights, attached to horse spine2
async function buildRider(url, lm) {
  const K = await setupKnight(url, lm);
  const geom = K.rig.mesh.geometry;
  const P = geom.attributes.position.array;
  const bi = {}; K.rig.skeleton.bones.forEach((b, i) => bi[b.name] = i);
  const sw = computeSegWeights(P, K.rig.skeleton.bones, K.rig.joints, K.rig.crotch, lm, bi);
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sw.skinIndex, 4));
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw.skinWeight, 4));
  K.labels = sw.labels; K.segStats = sw.stats;
  K.restHips = K.rig.bones.hips.position.clone();
  K.rig.root.scale.setScalar(RIDER_SCALE);
  K.rig.root.position.copy(K.restHips).multiplyScalar(-RIDER_SCALE);
  return K;
}

function setQ(bone, rx, ry, rz) { bone.quaternion.setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ')); }

function applyHorsePose(name, u) {
  const p = posePose(name, u), B = S.horse.bones;
  for (const b of BONES) { const r = p.bones[b] || [0, 0, 0]; setQ(B[b], r[0], r[1], r[2]); }
  B.hips.position.copy(S.horse.restHips); B.hips.position.y += p.hipsOffset[1];
  S.horse.root.updateMatrixWorld(true);
  if (name === 'death') { // keep the body on the ground: lowest skinned vertex -> y=0
    S.horse.mesh.position.y = 0; S.horse.mesh.updateMatrixWorld(true); S.horse.skeleton.update();
    let minY = 1e9; const v = new THREE.Vector3(); const n = S.horse.geom.attributes.position.count;
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(S.horse.geom.attributes.position, i); S.horse.mesh.applyBoneTransform(i, v); minY = Math.min(minY, v.y); }
    S.horse.mesh.position.y = -minY; S.horse.root.updateMatrixWorld(true);
  } else { S.horse.mesh.position.y = 0; }
}

// rider: humanoid clip via its mixer, then seated overrides (thighs forward ~80 deg, knees ~90 deg, hands forward on reins)
function applyRiderPose(name, u) {
  const K = S.rider, spec = K.clipSpec;
  K.rig.root.rotation.set(0, 0, 0);
  if (name === 'death') { // rider slumps off the saddle as the mount falls: limp limbs, torso tips to the fall side
    K.mixer.stopAllAction(); const B = K.rig.bones, s = Math.min(1, u * 1.6);
    B.hips.position.copy(K.restHips); B.hips.quaternion.identity();
    K.rig.root.rotation.set(0, 0, 0.9 * s);
    setQ(B.L_thigh, -1.4 * (1 - s), 0, 0.12); setQ(B.R_thigh, -1.4 * (1 - s), 0, -0.12);
    setQ(B.L_shin, 1.5 * (1 - s), 0, 0); setQ(B.R_shin, 1.5 * (1 - s), 0, 0);
    setQ(B.L_upperArm, -1.05 * (1 - s) + 0.4 * s, 0, 0.12); setQ(B.R_upperArm, -1.05 * (1 - s) + 0.4 * s, 0, -0.12);
    setQ(B.L_foreArm, -0.9 * (1 - s), 0, 0); setQ(B.R_foreArm, -0.9 * (1 - s), 0, 0);
    K.rig.root.updateMatrixWorld(true); return;
  }
  K.mixer.stopAllAction();
  const a = K.actions[name]; a.reset(); a.play();
  K.mixer.setTime(Math.min(u, 0.999999) * spec[name].duration);
  const B = K.rig.bones;
  B.hips.position.copy(K.restHips); B.hips.quaternion.identity();
  setQ(B.L_thigh, -1.40, 0, 0.12); setQ(B.R_thigh, -1.40, 0, -0.12);
  setQ(B.L_shin, 1.50, 0, 0); setQ(B.R_shin, 1.50, 0, 0);
  setQ(B.L_foot, 0, 0, 0); setQ(B.R_foot, 0, 0, 0);
  if (name !== 'attack') { // reins: both arms forward, elbows slightly bent
    setQ(B.L_upperArm, -1.05, 0, 0.12); setQ(B.R_upperArm, -1.05, 0, -0.12);
    setQ(B.L_foreArm, -0.9, 0, 0); setQ(B.R_foreArm, -0.9, 0, 0);
  }
  K.rig.root.updateMatrixWorld(true);
}

window.api = {
  async loadHorse(url, hlm = null) {
    const horse = await buildHorse(url, hlm);
    S = { horse, rider: null, renderer: renderer(), scene: null };
    S.scene = new THREE.Scene(); S.scene.add(horse.root); addLights(S.scene);
    return { verts: horse.P.length / 3, notes: horse.notes, stats: horse.stats, J: horse.J, belly: horse.fit.belly, rawH: horse.rawH };
  },
  async loadCavalry(horseUrl, riderUrl, lm, hlm = null) {
    const horse = await buildHorse(horseUrl, hlm);
    const rider = await buildRider(riderUrl, lm);
    rider.clipSpec = { idle: { duration: 3.2 }, walk: { duration: 1.0 }, attack: { duration: 1.4 }, death: { duration: 1.0 } };
    horse.bones.spine2.add(rider.rig.root); // rider hips parented to horse spine2 (saddle = top of back)
    S = { horse, rider, renderer: renderer(), scene: new THREE.Scene() };
    S.scene.add(horse.root); addLights(S.scene);
    // rider.mixer / rider.actions come from setupKnight (humanoid clips.js, same durations)
    return { riderSegStats: rider.segStats, riderVerts: rider.rig.mesh.geometry.attributes.position.count, riderScale: RIDER_SCALE };
  },
  // Attach after riderHeights(): gear must not change the runtime reference height.
  async attachWeapons(specs) {
    S.weapons = [];
    for (const spec of specs) {
      const { scene } = await new GLTFLoader().loadAsync(spec.url);
      scene.traverse(o => {
        if (!o.isMesh) return;
        const { map, color } = o.material;
        o.material = new THREE.MeshLambertMaterial({ map, color: map ? 0xffffff : color, side: THREE.DoubleSide });
      });
      const grip = new THREE.Group();
      grip.add(scene);
      grip.position.fromArray(spec.offset || [0, 0, 0]);
      grip.rotation.set(...(spec.rotationDeg || [0, 0, 0]).map(THREE.MathUtils.degToRad));
      grip.scale.setScalar(spec.scale || 1); // inherits RIDER_SCALE once through the hand
      grip.visible = false;
      S.rider.rig.bones[spec.bone].add(grip);
      S.weapons.push({ grip, key: spec.key, hand: spec.bone[0] });
    }
  },
  // render one frame. mode 'color' | 'mask' (rider torso weight: white on rider torso, black elsewhere)
  frame(clip, dirIdx, u, C, mode = 'color') {
    applyHorsePose(clip, u);
    let hipsErr = 0;
    if (S.rider) {
      applyRiderPose(clip, u);
      const hw = new THREE.Vector3(), sw = new THREE.Vector3();
      S.rider.rig.bones.hips.getWorldPosition(hw); S.horse.bones.spine2.getWorldPosition(sw);
      hipsErr = hw.distanceTo(sw);
    }
    const restore = [];
    const hornMat = S.horse.mesh.material; if (mode === 'rider') S.horse.mesh.material.visible = false; // rider-only pass (coverage check); material hide keeps rider children visible
    if (mode === 'mask') {
      const all = [S.horse.mesh].concat(S.rider ? [S.rider.rig.mesh] : []);
      for (const m of all) {
        const g = m.geometry, n = g.attributes.position.count, col = new Float32Array(n * 3);
        if (S.rider && m === S.rider.rig.mesh) for (let i = 0; i < n; i++) col[3 * i] = col[3 * i + 1] = col[3 * i + 2] = S.rider.labels[i] === 0 ? 1 : 0;
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        restore.push([m, m.material]);
        m.material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
      }
    }
    S.scene.updateMatrixWorld(true);
    const cam = cameraFor(C, DIRS[dirIdx]);
    const can = renderCanvas(S.scene, cam, C);
    const weapons = [];
    if (mode === 'color' && S.weapons?.length) {
      // Hide materials, not meshes: the rider and grips descend from the horse mesh.
      const mats = [S.horse.mesh.material, S.rider.rig.mesh.material];
      const depth = o => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(cam.matrixWorldInverse).z;
      const chest = depth(S.rider.rig.bones.chest);
      for (const mat of mats) mat.visible = false;
      for (const { grip, key, hand } of S.weapons) {
        grip.visible = true;
        weapons.push({ key, hand, front: depth(grip) > chest, png: renderCanvas(S.scene, cam, C).toDataURL() });
        grip.visible = false;
      }
      for (const mat of mats) mat.visible = true;
    }
    for (const [m, mt] of restore) { m.material = mt; m.geometry.deleteAttribute('color'); }
    S.horse.mesh.material = hornMat; S.horse.mesh.material.visible = true;
    const feet = LEGS.map(l => { const v = new THREE.Vector3(); S.horse.bones[l + '_foot'].getWorldPosition(v); return v.y; });
    return { png: can.toDataURL('image/png'), feet, hipsErr, weapons };
  },
  setPpu(k) { PPU = k; },
  // A3c cart: horse (+ optional landmarks) pulling a vehicle GLB. Vehicle scaled by the horse's raw height (same metre scale),
  // ground at y=0, centred on x, its FRONT (max z) placed at hitch = horse centre - distance*horseLength (default 0.55).
  async loadCart(horseUrl, vehUrl, hlm = null, parts = null) {
    const horse = await buildHorse(horseUrl, hlm);
    const gltf = await new GLTFLoader().loadAsync(vehUrl);
    const veh = new THREE.Group(); veh.name = 'vehicle'; veh.add(gltf.scene);
    veh.scale.setScalar(1 / horse.rawH); veh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(veh), c = box.getCenter(new THREE.Vector3());
    let zmin = 1e9, zmax = -1e9; const Ph = horse.P;
    for (let i = 0; i < Ph.length; i += 3) { zmin = Math.min(zmin, Ph[i + 2]); zmax = Math.max(zmax, Ph[i + 2]); }
    const Lh = zmax - zmin, zc = (zmin + zmax) / 2;
    const dist = parts && parts.hitch && typeof parts.hitch.distance === 'number' ? parts.hitch.distance : 0.55;
    const off = (parts && parts.offset) || [0, 0, 0];
    const frontZ = zc - dist * Lh;
    veh.position.set(-c.x + off[0], -box.min.y + off[1], frontZ - box.max.z + off[2]);
    veh.updateMatrixWorld(true);
    S = { horse, rider: null, renderer: renderer(), scene: new THREE.Scene() };
    S.scene.add(horse.root); S.scene.add(veh); addLights(S.scene);
    const all = new THREE.Box3().setFromObject(S.scene), sz = all.getSize(new THREE.Vector3());
    return { horseLen: Lh, hitchZ: frontZ, extentX: sz.x, extentY: sz.y, extentZ: sz.z, vehicleRawSize: box.getSize(new THREE.Vector3()).multiplyScalar(1 / (1 / horse.rawH)).toArray(), notes: horse.notes };
  },
  // A5b: scene-unit heights for the rider/mount proportion check (call after loadCavalry)
  riderHeights() {
    const out = {};
    const hb = new THREE.Box3().setFromObject(S.horse.root);
    out.horseTop = hb.max.y; out.horseFeet = hb.min.y; out.horseH = hb.max.y - hb.min.y;
    // withers ~ highest horse vertex in the middle 40% of the body length (back line, not head/neck)
    const g = S.horse.mesh.geometry, P = g.attributes.position.array;
    let zmin = 1e9, zmax = -1e9; for (let i = 2; i < P.length; i += 3) { if (P[i] < zmin) zmin = P[i]; if (P[i] > zmax) zmax = P[i]; }
    let wy = -1e9; for (let i = 0; i < P.length; i += 3) { const z = P[i + 2]; const t = (z - zmin) / (zmax - zmin); if (t > 0.3 && t < 0.7 && P[i + 1] > wy) wy = P[i + 1]; }
    out.withersY = wy; out.withersH = wy - hb.min.y;
    if (S.rider) { const rb = new THREE.Box3().setFromObject(S.rider.rig.root); out.riderH = rb.max.y - rb.min.y; out.riderTop = rb.max.y; out.riderFeet = rb.min.y; out.riderScale = RIDER_SCALE; }
    return out;
  },
  // skeleton/skin info for the report
  info() { return { bones: BONES.length, legs: LEGS, pxPerUnit: PX_PER_UNIT, feetRow: FEET_ROW, riderScale: RIDER_SCALE }; },
};
window.apiReady = true;
