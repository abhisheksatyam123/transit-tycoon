// page.js - browser side of the character/static bake (loaded by bake.html; rig + clips come from ./rig/*).
// window.api.load(url, landmarks, {noProps, role, tintRule, weights, weapons}) -> character rig (+ info.clipSpec from the role clips).
//   Multi-mesh GLBs are merged first (node transforms applied, one texture).
// Framing (measured, no zoom): api.measure(clips) -> posed extents in px at api.setFraming().P around the ground anchor
//   (ankle midpoint, y=0); api.setFraming({P, W, H, px, py}) -> every render is a W x H cell, P px per normalised
//   unit of height, ground anchor at (px, py). Default framing = the legacy 64 cell (P = FIG*64, pivot 32, FEET_ROW*64).
// frame(clip,dir,u,C,mode) -> {png, sockets{handR,handL: x,y,angle,front,z,m}}; m = 2x3 hand-local -> screen matrix (cell px per local unit), row-major [x0,x1,x2,y0,y1,y2].
//   (C is ignored: kept for call compatibility, the cell comes from setFraming.)
// frameProps(clip,dir,u,C,prop) -> props-only pass (ground truth for weapon IoU). weapon(prop,dir,C) -> bind-pose sprite + bind socket + bind m.
// Role extras (K.extras: real held gear animated by the role clips) are drawn in colour passes, black in the mask pass,
// hidden in weapon/prop-only passes.
// texStats(rule) -> tint analysis per texture region.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as BGU from 'three/addons/utils/BufferGeometryUtils.js';
import { setupKnight, makeRenderer, makeCamera, pose, DIRS, EL, FEET_ROW, FIG, lambertFrom, addLights, overlayCanvas, weightCanvas } from './rig/rigscene.js';
import { inVolume } from './rig/volumes.mjs';
import { computeSegWeights, labelOf, contradictions, BAND, FAMILY } from './segweights.mjs';

let K = null, R = null, maskMat = null, bindSaved = null, bodyIdx = null, fullIdx = null, propTris = {}, propInfo = [], noPropsMode = false;
let REG = null, TEX_W = 1, TEX_H = 1, mergeInfo = null;
// framing: P px per normalised unit, W x H cell, ground anchor G drawn at (px, py)
const FR = { P: FIG * 64, W: 64, H: 64, px: 32, py: FEET_ROW * 64, G: new THREE.Vector3() };
const BLACK = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
let S = null; // static scene state
const P3 = new THREE.Vector3();
const AXIS_LEN = 0.1; // local probe length (world units) for the hand affine

// Tint rules. OLD = the T7 rule (hard hue band, no region limit). NEW = T8: soft ramps, stricter sat, cloth regions only, 4 levels.
export const RULE_OLD = { name: 'old-t7', hueLo: 185, hueHi: 265, hueRamp: 0, satLo: 0.22, satHi: 0.22, satRamp: 0, valLo: 0.15, regions: null, levels: 0 };
export const RULE_NEW = { name: "new-t8", hueLo: 190, hueHi: 260, hueRamp: 10, satLo: 0.35, satHi: 0.50, valLo: 0.15, valRamp: 0.08, regions: ['tabard', 'shield'], levels: 4 };
// T9: body rule. Clothing tint = saturated texels (sat>=0.3) in torso + upper-leg segmentation regions, skin-hued texels excluded (hue 0-50 with val>=0.55).
export const RULE_BODY = { name: 'body-cloth-t9', hueLo: 0, hueHi: 360, hueRamp: 0, satLo: 0.3, satHi: 0.3, valLo: 0.15, valRamp: 0, regions: ['torso', 'upperleg'], levels: 4, skinHue: [0, 50], skinValMin: 0.55 };
export const REG_NAMES = ['none', 'tabard', 'shield', 'helmet', 'arm', 'leg', 'torso', 'sword', 'head', 'upperleg', 'lowerleg'];
let WEAPONS = [];       // T9 modular weapons: {name, grp (Group under bone), bone}
let SEGMENT = null;     // T9 segmentation labels per vertex (0 torso,1 armL,2 armR,3 legL,4 legR) when segmented weights are active
let WEIGHT_MODE = 'dist';

const extrasOf = () => (K && Array.isArray(K.extras)) ? K.extras : [];
// run fn with every role extra hidden (weapon/prop-only passes); restores the posed visibility afterwards
function withoutExtras(fn) {
  const ex = extrasOf(), vis = ex.map(e => e.visible);
  ex.forEach(e => { e.visible = false; });
  try { return fn(); } finally { ex.forEach((e, i) => { e.visible = vis[i]; }); }
}
// run fn with every role extra drawn black (mask pass): occludes the body, carries no tint
function withBlackExtras(fn) {
  const saved = [];
  for (const e of extrasOf()) e.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = BLACK; } });
  try { return fn(); } finally { for (const [o, m] of saved) o.material = m; }
}
function bindPose() {
  K.mixer.stopAllAction();
  K.rig.skeleton.bones.forEach((b, i) => { b.position.copy(bindSaved[i].p); b.quaternion.copy(bindSaved[i].q); b.scale.set(1, 1, 1); });
  K.rig.root.updateMatrixWorld(true);
}
function setIndex(arr) { K.rig.mesh.geometry.setIndex(new THREE.BufferAttribute(arr, 1)); }
function applyBodyIndex() { setIndex(noPropsMode ? bodyIdx : fullIdx); }

// hue (deg) / sat / value of an RGB 0..255 triple
function hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx > 0 ? d / mx : 0, mx];
}

// ---- multi-mesh: merge every mesh of the GLB (node transforms applied) into one mesh; export to a blob GLB for the rig loader
async function mergeSource(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const meshes = []; gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
  if (meshes.length <= 1) return { url, parts: meshes.length, merged: false };
  const tex0 = meshes[0].material.map || null;
  for (const m of meshes) {
    const t = m.material.map || null;
    if (t !== tex0 && !(t && tex0 && t.image === tex0.image)) throw new Error('multi-mesh merge: parts use different textures; atlas them first');
  }
  const geoms = meshes.map(m => {
    const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); return g;
  });
  const allIdx = geoms.every(g => g.index), noIdx = geoms.every(g => !g.index);
  const names = geoms[0].attributes; const common = Object.keys(names).filter(k => geoms.every(g => g.attributes[k]));
  const prepared = geoms.map(g => {
    let x = g; for (const k of Object.keys(x.attributes)) if (!common.includes(k)) x.deleteAttribute(k);
    if (!allIdx && !noIdx) x = x.toNonIndexed();
    return x;
  });
  const merged = BGU.mergeGeometries(prepared, false);
  const mesh = new THREE.Mesh(merged, meshes[0].material);
  const sc = new THREE.Scene(); sc.add(mesh);
  const buf = await new GLTFExporter().parseAsync(sc, { binary: true });
  const blobUrl = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
  return { url: blobUrl, parts: meshes.length, merged: true, partVerts: meshes.map(m => m.geometry.attributes.position.count), mergedVerts: merged.attributes.position.count, indexed: !!merged.index };
}

// ---- texture regions: rasterise every triangle's UV footprint into a texel -> region map (region from the triangle centroid in rig space)
function regionOfPoint(x, y, z, spec) {
  if (spec.segmentation && K) { // T9 bodies: segmentation labels
    const lab = labelOf(x, y, z, K.rig.joints, K.rig.crotch, spec.segmentation);
    if (lab === 'torso') return y >= K.rig.joints.neck[1] ? 'head' : 'torso';
    if (lab === 'armL' || lab === 'armR') return 'arm';
    return y >= K.rig.crotch - 0.25 ? 'upperleg' : 'lowerleg';
  }
  for (const p of spec.props || []) if (inVolume(x, y, z, p)) return p.type === 'kite' ? 'shield' : 'sword';
  for (const b of spec.regions || []) if (inVolume(x, y, z, b)) { if (b.name === 'tabard') return 'tabard'; if (b.name === 'helmet_face') return 'helmet'; }
  if (Math.abs(x) > 0.16 && y > 0.3 && y < 0.72) return 'arm';
  if (y < 0.36) return 'leg';
  return 'torso';
}
function regionMap(geom, spec, W, H) {
  const P = geom.attributes.position, UV = geom.attributes.uv, idx = geom.index ? geom.index.array : null;
  const n = idx ? idx.length : P.count, map = new Uint8Array(W * H);
  for (let t = 0; t < n; t += 3) {
    const i0 = idx ? idx[t] : t, i1 = idx ? idx[t + 1] : t + 1, i2 = idx ? idx[t + 2] : t + 2;
    const r = REG_NAMES.indexOf(regionOfPoint((P.getX(i0) + P.getX(i1) + P.getX(i2)) / 3, (P.getY(i0) + P.getY(i1) + P.getY(i2)) / 3, (P.getZ(i0) + P.getZ(i1) + P.getZ(i2)) / 3, spec));
    const ax = UV.getX(i0) * W, ay = UV.getY(i0) * H, bx = UV.getX(i1) * W, by = UV.getY(i1) * H, cx = UV.getX(i2) * W, cy = UV.getY(i2) * H;
    const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const miny = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-12) continue;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const px = x + 0.5, py = y + 0.5;
      const l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den, l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den, l2 = 1 - l0 - l1;
      if (l0 >= -1e-6 && l1 >= -1e-6 && l2 >= -1e-6) map[y * W + x] = r;
    }
  }
  return map;
}
// tint weight 0..1 for one opaque texel under a rule (region-limited when rule.regions is set)
function tintWeight(hu, s, v, rule, reg) {
  if (rule.regions && !rule.regions.includes(REG_NAMES[reg])) return 0;
  if (rule.skinHue && hu >= rule.skinHue[0] && hu <= rule.skinHue[1] && v >= rule.skinValMin) return 0; // skin-hued: never tinted
  const ramp = (x, lo, hi) => hi > lo ? Math.max(0, Math.min(1, (x - lo) / (hi - lo))) : (x >= lo ? 1 : 0);
  let hw = 1;
  if (hu < rule.hueLo || hu > rule.hueHi) hw = rule.hueRamp > 0 ? Math.max(0, 1 - Math.max(rule.hueLo - hu, hu - rule.hueHi, 0) / rule.hueRamp) : 0;
  const sw = rule.satHi > rule.satLo ? ramp(s, rule.satLo, rule.satHi) : (s >= rule.satLo ? 1 : 0);
  const vw = rule.valRamp ? ramp(v, rule.valLo, rule.valLo + rule.valRamp) : (v >= rule.valLo ? 1 : 0);
  let w = hw * sw * vw;
  if (rule.levels) w = Math.round(w * (rule.levels - 1)) / (rule.levels - 1);
  return w;
}

// Tint mask texture: greyscale weight per texel (R=G=B), from the rule. Texels not opaque -> 0.
function buildMask(tex, rule) {
  const img = tex.image, w = img.width, h = img.height;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  const src = g.getImageData(0, 0, w, h).data, out = g.createImageData(w, h);
  let opaque = 0, tinted = 0;
  for (let i = 0; i < w * h; i++) {
    const a = src[4 * i + 3]; let t = 0;
    if (a > 8) { opaque++; const [hu, s, v] = hsv(src[4 * i], src[4 * i + 1], src[4 * i + 2]); const wt = tintWeight(hu, s, v, rule, REG ? REG[i] : 0); if (wt > 0) { tinted++; t = Math.round(wt * 255); } }
    out.data[4 * i] = out.data[4 * i + 1] = out.data[4 * i + 2] = t; out.data[4 * i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const mt = new THREE.CanvasTexture(cv); mt.flipY = false; // GLTF textures use flipY=false; keep UV mapping identical
  return { mat: new THREE.MeshBasicMaterial({ map: mt, side: THREE.DoubleSide }), opaque, tinted };
}

// Game-iso orthographic camera (same elevation/azimuth convention as rig/rigscene makeCamera) aimed at the ground
// anchor G: FR.P px per unit of world height, G lands at (FR.px, FR.py) of the FR.W x FR.H cell. With the default
// FR this is exactly makeCamera(64, az) (feet at (32, 53.76), figure height 40.96 px).
function camAt(az, P = FR.P) {
  const k = P / Math.cos(EL); // px per camera unit (a vertical unit projects to cos(EL) camera units)
  const cam = new THREE.OrthographicCamera(-FR.px / k, (FR.W - FR.px) / k, FR.py / k, -(FR.H - FR.py) / k, 0.01, 100);
  const t = FR.G, d = 10;
  cam.position.set(t.x + Math.sin(az) * Math.cos(EL) * d, t.y + Math.sin(EL) * d, t.z + Math.cos(az) * Math.cos(EL) * d);
  cam.lookAt(t); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  return cam;
}
function makeCam(C, az) { return camAt(az); }

function drawScene(cam) {
  const W = FR.W, H = FR.H;
  R.setSize(2 * W, 2 * H, false); R.setViewport(0, 0, 2 * W, 2 * H); R.clear(); R.render(K ? K.scene : S.scene, cam);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const g = out.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(R.domElement, 0, 0, W, H);
  return out;
}
function proj(obj, cam) {
  obj.getWorldPosition(P3); const v = P3.clone().applyMatrix4(cam.matrixWorldInverse).z; P3.project(cam);
  return { x: (P3.x + 1) / 2 * FR.W, y: (1 - P3.y) / 2 * FR.H, z: v };
}
// project a bone-local point to screen px
function boneToScreen(bone, local, cam) {
  const w = bone.localToWorld(local.clone()).project(cam);
  return [(w.x + 1) / 2 * FR.W, (1 - w.y) / 2 * FR.H];
}
// world-space vertices of everything drawn in a colour pass (body triangles of the current index, visible role extras,
// visible modular weapons), posed. fn(x, y, z) per vertex.
const V3 = new THREE.Vector3();
function forEachPosedVertex(fn, { body = true, extras = true, weapons = true } = {}) {
  const mesh = K.rig.mesh;
  if (body && USED) {
    mesh.updateMatrixWorld(true);
    const P = mesh.geometry.attributes.position;
    for (let n = 0; n < USED.length; n++) { const i = USED[n]; V3.fromBufferAttribute(P, i); mesh.applyBoneTransform(i, V3); V3.applyMatrix4(mesh.matrixWorld); fn(V3.x, V3.y, V3.z); }
  }
  const visibleChain = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const roots = [];
  if (extras) roots.push(...extrasOf());
  if (weapons) roots.push(...WEAPONS.map(w => w.grp));
  for (const r of roots) r.traverse(o => {
    if (!o.isMesh || !visibleChain(o)) return;
    o.updateMatrixWorld(true);
    const P = o.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) { V3.fromBufferAttribute(P, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, V3); V3.applyMatrix4(o.matrixWorld); fn(V3.x, V3.y, V3.z); }
  });
}
let USED = null; // unique vertex ids referenced by the body index (what a colour pass draws)
function refreshUsed() {
  const idx = K.rig.mesh.geometry.index;
  const seen = new Uint8Array(K.rig.mesh.geometry.attributes.position.count);
  if (idx) for (let i = 0; i < idx.count; i++) seen[idx.getX(i)] = 1; else seen.fill(1);
  const out = []; for (let i = 0; i < seen.length; i++) if (seen[i]) out.push(i);
  USED = Uint32Array.from(out);
}
// 2x3 affine: hand-local (x,y,z) -> screen (px). Orthographic camera => exact for the rigid bone; the 2D use is an approximation (see compose/verify).
function handAff(bone, cam) {
  bone.updateWorldMatrix(true, false);
  const o = boneToScreen(bone, new THREE.Vector3(0, 0, 0), cam);
  const ex = boneToScreen(bone, new THREE.Vector3(AXIS_LEN, 0, 0), cam), ey = boneToScreen(bone, new THREE.Vector3(0, AXIS_LEN, 0), cam), ez = boneToScreen(bone, new THREE.Vector3(0, 0, AXIS_LEN), cam);
  const c = (e) => [(e[0] - o[0]) / AXIS_LEN, (e[1] - o[1]) / AXIS_LEN];
  const x = c(ex), y = c(ey), z = c(ez);
  return [x[0], y[0], z[0], x[1], y[1], z[1]].map(v => +v.toFixed(5));
}
function handSocket(bone, cam) {
  const h = proj(bone, cam), f = proj(bone.parent, cam);
  const c = proj(K.rig.bones.chest, cam);
  return { x: +h.x.toFixed(3), y: +h.y.toFixed(3), angle: +(Math.atan2(h.y - f.y, h.x - f.x) * 180 / Math.PI).toFixed(3), front: h.z > c.z, z: +h.z.toFixed(4), chestZ: +c.z.toFixed(4), m: handAff(bone, cam) };
}

window.api = {
  async load(url, landmarks, opts = {}) {
    const t0 = performance.now();
    const tintRule = opts.tintRule === 'none' ? null : opts.tintRule === 'old' ? RULE_OLD : (opts.tintRule === 'body' || (landmarks && landmarks.segmentation)) ? RULE_BODY : RULE_NEW;
    mergeInfo = await mergeSource(url);
    const role = opts.role || new URLSearchParams(location.search).get('role') || null;
    K = await setupKnight(mergeInfo.url, landmarks, { role });
    R = makeRenderer();
    const mesh = K.rig.mesh, geom = mesh.geometry, P = geom.attributes.position, n = P.count;
    const idxArr = geom.index ? Array.from(geom.index.array) : Array.from({ length: n }, (_, i) => i);
    const tris = []; for (let i = 0; i < idxArr.length; i += 3) tris.push([idxArr[i], idxArr[i + 1], idxArr[i + 2]]);
    const spec = landmarks || {};
    const pv = {}; propInfo = []; propTris = {};
    for (const pr of spec.props || []) {
      const a = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (inVolume(P.getX(i), P.getY(i), P.getZ(i), pr)) a[i] = 1;
      pv[pr.name] = a;
      let cnt = 0; for (let i = 0; i < n; i++) cnt += a[i];
      propTris[pr.name] = tris.filter(t => (a[t[0]] + a[t[1]] + a[t[2]]) >= 2).flat();
      propInfo.push({ name: pr.name, bone: pr.bone, verts: cnt, tris: propTris[pr.name].length / 3 });
    }
    const anyProp = new Uint8Array(n);
    for (const k in pv) for (let i = 0; i < n; i++) anyProp[i] |= pv[k][i];
    const bodyT = tris.filter(t => !(anyProp[t[0]] || anyProp[t[1]] || anyProp[t[2]])).flat();
    bodyIdx = new Uint32Array(bodyT); fullIdx = new Uint32Array(idxArr);
    noPropsMode = !!opts.noProps;
    applyBodyIndex();
    bindSaved = K.rig.skeleton.bones.map(b => ({ p: b.position.clone(), q: b.quaternion.clone() }));
    // T9 segmentation weights (bodies with landmarks.segmentation; opts.weights 'dist' forces the rig's distance weights)
    WEIGHT_MODE = 'dist'; SEGMENT = null;
    if (spec.segmentation && opts.weights !== 'dist') {
      const bi = {}; K.rig.skeleton.bones.forEach((b, i) => bi[b.name] = i);
      const sw = computeSegWeights(P.array, K.rig.skeleton.bones, K.rig.joints, K.rig.crotch, spec, bi);
      geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sw.skinIndex, 4));
      geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw.skinWeight, 4));
      SEGMENT = sw; WEIGHT_MODE = 'segment';
    }
    // T9 weapons: separate meshes rigidly parented to a hand bone (grip offset/rotation from attach config); body is empty-handed
    WEAPONS = [];
    for (const w of opts.weapons || []) {
      const gltf = await new GLTFLoader().loadAsync(w.url);
      const grp = new THREE.Group(); grp.name = w.name;
      gltf.scene.traverse(o => { if (o.isMesh) { const src = o.material; o.material = new THREE.MeshLambertMaterial({ map: src.map || null, color: src.map ? 0xffffff : (src.color ? src.color.clone() : 0xcccccc), side: THREE.DoubleSide }); } });
      grp.add(gltf.scene);
      grp.position.fromArray(w.offset || [0, 0, 0]);
      const r = (w.rotationDeg || [0, 0, 0]).map(d => d * Math.PI / 180);
      grp.rotation.set(r[0], r[1], r[2], 'XYZ');
      grp.scale.setScalar(w.scale || 1);
      K.rig.bones[w.bone].add(grp);
      WEAPONS.push({ name: w.name, grp, bone: w.bone });
      propInfo.push({ name: w.name, bone: w.bone, verts: 0, tris: 0, weapon: true });
    }
    K.rig.root.updateMatrixWorld(true);
    refreshUsed();
    // ground anchor = ankle midpoint (x/z) on the ground plane: the feet stay centred on the pivot even when gear
    // makes the normalised bbox asymmetric
    const J = K.rig.joints || {};
    if (J.anL && J.anR) FR.G.set((J.anL[0] + J.anR[0]) / 2, 0, (J.anL[2] + J.anR[2]) / 2); else FR.G.set(0, 0, 0);
    const tex = mesh.material.map;
    TEX_W = tex ? tex.image.width : 1; TEX_H = tex ? tex.image.height : 1;
    REG = tex ? regionMap(geom, spec, TEX_W, TEX_H) : null;
    const rule = tintRule || { name: 'none' };
    const m = (tex && tintRule) ? buildMask(tex, rule) : { mat: new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }), opaque: 0, tinted: 0 };
    maskMat = m.mat;
    const clipSpec = K.clipSpec ? JSON.parse(JSON.stringify(K.clipSpec)) : null;
    return {
      ms: +(performance.now() - t0).toFixed(0), autorigMs: K.rig.timings, bones: K.rig.skeleton.bones.length,
      verts: n, tris: tris.length, joints: K.rig.joints, autoJoints: K.rig.autoJoints, crotch: K.rig.crotch, fit: K.rig.fit,
      props: propInfo, bodyTris: bodyT.length / 3, opaqueTexels: m.opaque, tintTexels: m.tinted, tintRule: rule.name,
      role, clipSpec, extras: extrasOf().map(e => e.name || e.type), ground: FR.G.toArray().map(v => +v.toFixed(4)),
      merge: { parts: mergeInfo.parts, merged: mergeInfo.merged, partVerts: mergeInfo.partVerts || null, mergedVerts: mergeInfo.mergedVerts || null, indexed: mergeInfo.indexed ?? null },
      clips: K.clips.map(c => c.name),
    };
  },
  // cell framing for every following render (see header). Returns the active framing.
  setFraming(f) {
    for (const k of ['P', 'W', 'H', 'px', 'py']) if (f && Number.isFinite(f[k])) FR[k] = f[k];
    FR.W = Math.round(FR.W); FR.H = Math.round(FR.H);
    return { P: FR.P, W: FR.W, H: FR.H, px: FR.px, py: FR.py, G: FR.G.toArray() };
  },
  // Exact posed extents (px at P per unit, relative to the ground anchor; y down) of everything a colour pass draws,
  // over clips [{name, frames, loop}] x all DIRS. Returns the union plus the worst frame per side.
  measure(clips, P = FR.P) {
    const k = P / Math.cos(EL), cams = DIRS.map(d => camAt(d.az, P));
    const ext = { left: 0, right: 0, up: 0, down: 0 }, worst = {};
    const per = [];
    for (const c of clips) for (let i = 0; i < c.frames; i++) {
      const u = c.loop ? i / c.frames : i / (c.frames - 1);
      pose(K, c.name, u);
      const e = DIRS.map(() => ({ l: 0, r: 0, u: 0, d: 0 }));
      const vg = new THREE.Vector3(), g0 = cams.map(cm => FR.G.clone().applyMatrix4(cm.matrixWorldInverse));
      forEachPosedVertex((x, y, z) => {
        for (let d = 0; d < cams.length; d++) {
          vg.set(x, y, z).applyMatrix4(cams[d].matrixWorldInverse);
          const sx = (vg.x - g0[d].x) * k, sy = -(vg.y - g0[d].y) * k, q = e[d];
          if (-sx > q.l) q.l = -sx; if (sx > q.r) q.r = sx; if (-sy > q.u) q.u = -sy; if (sy > q.d) q.d = sy;
        }
      });
      e.forEach((q, d) => {
        const tag = c.name + '/' + DIRS[d].name + '/' + i;
        for (const [side, v] of [['left', q.l], ['right', q.r], ['up', q.u], ['down', q.d]]) if (v > ext[side]) { ext[side] = v; worst[side] = tag; }
        per.push({ tag, l: +q.l.toFixed(2), r: +q.r.toFixed(2), u: +q.u.toFixed(2), d: +q.d.toFixed(2) });
      });
    }
    for (const s in ext) ext[s] = +ext[s].toFixed(3);
    return { P, ext, worst, frames: per.length, per };
  },
  // TEST ONLY (T8 multi-mesh): split the GLB into 2 meshes by the plane x=0 (triangle centroid), part B under a node translation
  // T=(0.2,0,0) with geometry shifted by -T so world positions are unchanged; export with GLTFExporter. Returns base64 GLB + counts.
  async makeSplitGlb(url) {
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    let src = null; gltf.scene.traverse(o => { if (!src && o.isMesh) src = o; });
    const g = src.geometry, P = g.attributes.position, idx = g.index ? g.index.array : null, n = idx ? idx.length : P.count;
    const T = new THREE.Vector3(0.2, 0, 0);
    const part = (pred) => {
      const remap = new Map(), keep = [];
      for (let t = 0; t < n; t += 3) {
        const i = [idx ? idx[t] : t, idx ? idx[t + 1] : t + 1, idx ? idx[t + 2] : t + 2];
        const cx = (P.getX(i[0]) + P.getX(i[1]) + P.getX(i[2])) / 3;
        if (pred(cx)) keep.push(i);
      }
      const pos = [], nor = [], uv = [], ind = [];
      const N = g.attributes.normal, U = g.attributes.uv;
      const vid = (v) => { if (!remap.has(v)) { remap.set(v, pos.length / 3); pos.push(P.getX(v), P.getY(v), P.getZ(v)); if (N) nor.push(N.getX(v), N.getY(v), N.getZ(v)); if (U) uv.push(U.getX(v), U.getY(v)); } return remap.get(v); };
      for (const tri of keep) for (const v of tri) ind.push(vid(v));
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (N) bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      if (U) bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      bg.setIndex(ind);
      return { geom: bg, tris: keep.length };
    };
    const A = part(x => x > 0), B = part(x => x <= 0);
    B.geom.translate(-T.x, -T.y, -T.z); // geometry in node space; node translation T restores world positions
    const root = new THREE.Group();
    const mA = new THREE.Mesh(A.geom, src.material); mA.name = 'partA';
    const mB = new THREE.Mesh(B.geom, src.material); mB.name = 'partB'; mB.position.copy(T);
    root.add(mA, mB);
    const buf = await new GLTFExporter().parseAsync(root, { binary: true });
    let bin = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return { b64: btoa(bin), origVerts: P.count, origTris: n / 3, partA: { verts: A.geom.attributes.position.count, tris: A.tris }, partB: { verts: B.geom.attributes.position.count, tris: B.tris }, texture: !!src.material.map };
  },
  // tint analysis: per region opaque texels, texels tinted under OLD and NEW rules, mean NEW weight, blue-band saturation histogram
  texStats(rule = RULE_NEW) {
    const img = K.rig.mesh.material.map.image; const w = img.width, h = img.height;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0, w, h); const src = g.getImageData(0, 0, w, h).data;
    const res = {}; REG_NAMES.forEach(r => res[r] = { opaque: 0, oldTinted: 0, newTinted: 0, newWeightSum: 0, blueSatHist: new Array(10).fill(0), valHistBlue: new Array(10).fill(0) });
    for (let i = 0; i < w * h; i++) {
      if (src[4 * i + 3] <= 8) continue;
      const [hu, s, v] = hsv(src[4 * i], src[4 * i + 1], src[4 * i + 2]);
      const r = REG_NAMES[REG[i]], e = res[r]; e.opaque++;
      const inBand = hu >= 185 && hu <= 265;
      if (inBand && s >= 0.22 && v >= 0.15) e.oldTinted++;
      const wt = tintWeight(hu, s, v, rule, REG[i]); if (wt > 0) e.newTinted++; e.newWeightSum += wt;
      if (inBand) { e.blueSatHist[Math.min(9, Math.floor(s * 10))]++; e.valHistBlue[Math.min(9, Math.floor(v * 10))]++; }
    }
    for (const r of REG_NAMES) { const e = res[r]; e.newMean = +(e.newWeightSum / Math.max(1, e.opaque)).toFixed(4); delete e.newWeightSum; }
    return { texW: w, texH: h, regions: res };
  },
  // mode 'color' (texture) or 'mask' (tint weight). Renders at C (internal 2x supersample by rigscene convention).
  // mode 'color' = body only (weapons hidden), 'full' = body + weapons (ground truth), 'mask' = tint weight of the body
  frame(clip, dirIdx, u, C, mode) {
    const mesh = K.rig.mesh, orig = mesh.material;
    if (mode === 'mask') mesh.material = maskMat;
    const showW = mode === 'full';
    for (const w of WEAPONS) w.grp.visible = showW;
    pose(K, clip, u);
    const cam = makeCam(C, DIRS[dirIdx].az);
    const sockets = { handR: handSocket(K.rig.bones.R_hand, cam), handL: handSocket(K.rig.bones.L_hand, cam) };
    const c = mode === 'mask' ? withBlackExtras(() => drawScene(cam)) : drawScene(cam);
    mesh.material = orig;
    for (const w of WEAPONS) w.grp.visible = false;
    return { png: c.toDataURL('image/png'), sockets };
  },
  // T9 weapon-only pass for one weapon in the same pose (body hidden). Ground truth for the weapon sprite.
  frameWeapon(clip, dirIdx, u, C, wName) {
    const w = WEAPONS.find(q => q.name === wName); if (!w) throw new Error('no weapon ' + wName);
    pose(K, clip, u);
    setIndex(new Uint32Array(0)); /* hide body triangles: mesh.visible would also hide the bone children */ for (const q of WEAPONS) q.grp.visible = q === w;
    const cam = makeCam(C, DIRS[dirIdx].az);
    const c = withoutExtras(() => drawScene(cam));
    applyBodyIndex(); w.grp.visible = false;
    return { png: c.toDataURL('image/png') };
  },
  // props-only pass in the same pose: ground truth for the weapon composite
  frameProps(clip, dirIdx, u, C, propName) {
    if (WEAPONS.find(q => q.name === propName)) return this.frameWeapon(clip, dirIdx, u, C, propName);
    if (!propTris[propName]) throw new Error('no prop ' + propName);
    pose(K, clip, u);
    setIndex(new Uint32Array(propTris[propName]));
    const cam = makeCam(C, DIRS[dirIdx].az);
    const c = withoutExtras(() => drawScene(cam));
    applyBodyIndex();
    return { png: c.toDataURL('image/png') };
  },
  // bind-pose prop sprite for one source direction, with its bind hand socket (anchor) and bind affine m
  weapon(propName, dirIdx, C) {
    const info = propInfo.find(p => p.name === propName);
    if (!info) throw new Error('no prop ' + propName);
    if (info.weapon) { // T9 modular weapon: bind pose, body hidden
      bindPose(); setIndex(new Uint32Array(0)); /* hide body triangles: mesh.visible would also hide the bone children */ const w = WEAPONS.find(q => q.name === propName); for (const q of WEAPONS) q.grp.visible = q === w;
      const cam = makeCam(C, DIRS[dirIdx].az); const hb = K.rig.bones[info.bone]; const sock = handSocket(hb, cam);
      const c = withoutExtras(() => drawScene(cam)); applyBodyIndex(); w.grp.visible = false;
      return { png: c.toDataURL('image/png'), anchor: { x: sock.x, y: sock.y }, angle: sock.angle, front: sock.front, bone: info.bone, m: sock.m };
    }
    bindPose();
    setIndex(new Uint32Array(propTris[propName]));
    const cam = makeCam(C, DIRS[dirIdx].az);
    const hb = K.rig.bones[info.bone];
    const sock = handSocket(hb, cam);
    const c = withoutExtras(() => drawScene(cam));
    applyBodyIndex();
    return { png: c.toDataURL('image/png'), anchor: { x: sock.x, y: sock.y }, angle: sock.angle, front: sock.front, bone: info.bone, m: sock.m };
  },
  // T9 checks / review helpers (rig untouched)
  weaponInfo(name) { const w = WEAPONS.find(q => q.name === name); if (!w) return null; const box = new THREE.Box3().setFromObject(w.grp); let meshes = 0, tris = 0; w.grp.traverse(o => { if (o.isMesh) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return { meshes, tris, min: box.min.toArray().map(v => +v.toFixed(3)), max: box.max.toArray().map(v => +v.toFixed(3)), visible: w.grp.visible, parent: w.grp.parent && w.grp.parent.name, scaleW: w.grp.scale.x }; },
  // grip check: weapon origin (grip) must sit at hand bone world pos + bone-local offset, every frame. returns max error (world units)
  gripCheck(clip, u) {
    let worst = 0;
    pose(K, clip, u);
    for (const w of WEAPONS) {
      const bone = K.rig.bones[w.bone]; const hb = new THREE.Vector3(); bone.getWorldPosition(hb);
      const g = new THREE.Vector3(); w.grp.getWorldPosition(g);
      const expect = hb.clone().add(new THREE.Vector3(...(w.grp.position.toArray())).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion())));
      worst = Math.max(worst, g.distanceTo(expect));
    }
    return worst;
  },
  // per-frame segmentation check: static dominant-bone labels vs segmentation labels; plus posed-vertex sanity (finite, no NaN)
  skinCheck(clip, u) {
    if (!SEGMENT) return { mode: WEIGHT_MODE };
    pose(K, clip, u);
    const P = K.rig.mesh.geometry.attributes.position.array, bn = K.rig.skeleton.bones.map(b => b.name);
    const c = contradictions(SEGMENT.labels, K.rig.mesh.geometry.attributes.skinIndex.array, K.rig.mesh.geometry.attributes.skinWeight.array, P, K.rig.joints, bn, SEGMENT.seamMask);
    // family share: weight on own-family bones per vertex (outside joint band must be 1)
    let share1 = 0, n = SEGMENT.labels.length; const si = K.rig.mesh.geometry.attributes.skinIndex.array, sw = K.rig.mesh.geometry.attributes.skinWeight.array;
    for (let v = 0; v < n; v++) { const lab = SEGMENT.LAB[SEGMENT.labels[v]]; let own = 0; for (let k = 0; k < 4; k++) { const b = bn[si[4 * v + k]]; if (FAMILY[b] === lab) own += sw[4 * v + k]; } if (own < 0.999) share1++; }
    let nan = 0; for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i])) nan++;
    return { mode: WEIGHT_MODE, outsideBandContradictions: c.outsideBand, insideBandCrossBones: c.insideBandDominantCross, verticesWithForeignWeight: share1, nanCoords: nan, labelCounts: SEGMENT.stats };
  },
  // T9b: posed-triangle stretch for one clip frame (linear-blend skinning via SkinnedMesh.applyBoneTransform).
  // Edge ratio = posed length / bind length. Returns max, p99, and counts of edges stretched >1.5x or compressed <0.6x.
  stretch(clip, u) {
    pose(K, clip, u);
    const g = K.rig.mesh.geometry, Pa = g.attributes.position, n = Pa.count, bind = Pa.array;
    const posed = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { v.set(bind[3 * i], bind[3 * i + 1], bind[3 * i + 2]); K.rig.mesh.applyBoneTransform(i, v); posed[3 * i] = v.x; posed[3 * i + 1] = v.y; posed[3 * i + 2] = v.z; }
    const idx = g.index ? g.index.array : null, nt = idx ? idx.length / 3 : n / 3;
    const ratios = []; let over = 0, under = 0, tiny = 0; const worst = [];
    const edge = (a, b) => {
      const bl = Math.hypot(bind[3*a]-bind[3*b], bind[3*a+1]-bind[3*b+1], bind[3*a+2]-bind[3*b+2]);
      if (bl < 0.004) { tiny++; return; } // T9b: ignore degenerate-ish bind edges (<0.4% of height)
      const pl = Math.hypot(posed[3*a]-posed[3*b], posed[3*a+1]-posed[3*b+1], posed[3*a+2]-posed[3*b+2]);
      const r = pl / bl; ratios.push(r); if (r > 1.5) over++; if (r < 0.6) under++;
      if (worst.length < 3 || r > worst[worst.length - 1].r) { worst.push({ r: +r.toFixed(2), bl: +bl.toFixed(4), pl: +pl.toFixed(4), a, b, bindA: [...bind.slice(3*a,3*a+3)].map(q=>+q.toFixed(3)), bindB: [...bind.slice(3*b,3*b+3)].map(q=>+q.toFixed(3)) }); worst.sort((p1, p2) => p2.r - p1.r); worst.length = Math.min(worst.length, 3); }
    };
    for (let t = 0; t < nt; t++) {
      const a = idx ? idx[3*t] : 3*t, b = idx ? idx[3*t+1] : 3*t+1, c = idx ? idx[3*t+2] : 3*t+2;
      edge(a, b); edge(b, c); edge(c, a);
    }
    ratios.sort((x, y) => x - y);
    return { max: +ratios[ratios.length - 1].toFixed(3), p99: +ratios[Math.floor(0.99 * (ratios.length - 1))].toFixed(3), over15: over, under06: under, edges: ratios.length, tinySkipped: tiny, worst };
  },
  // review renders (returns PNG data URLs): skeleton overlay and weight debug (dominant bone colour)
  overlay(az, C) { pose(K, 'idle', 0); const c = overlayCanvas(K, R, 'idle', 0, C, az); return c.toDataURL('image/png'); },
  weightDebug(az, C) { const c = weightCanvas(K, R, C, az); return c.toDataURL('image/png'); },
  // extract a sub-mesh (triangles with >=2 verts inside a prop volume) as a GLB with the origin moved to `origin` (no rotation)
  extractProp(url, landmarks, propName, origin) {
    const pr = (landmarks.props || []).find(p => p.name === propName); if (!pr) throw new Error('no prop ' + propName);
    const g = K.rig.mesh.geometry, Pz = g.attributes.position, UV = g.attributes.uv, idx = g.index ? g.index.array : null;
    const nT = idx ? idx.length : Pz.count; const keep = [];
    const inV = (i) => inVolume(Pz.getX(i), Pz.getY(i), Pz.getZ(i), pr);
    for (let t = 0; t < nT; t += 3) { const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2; if ((inV(a) + inV(b) + inV(c)) >= 2) keep.push(a, b, c); }
    const remap = new Map(), pos = [], uv = [], ind = [];
    for (const v of keep) { if (!remap.has(v)) { remap.set(v, pos.length / 3); pos.push(Pz.getX(v) - origin[0], Pz.getY(v) - origin[1], Pz.getZ(v) - origin[2]); if (UV) uv.push(UV.getX(v), UV.getY(v)); } ind.push(remap.get(v)); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (UV) bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); bg.setIndex(ind); bg.computeVertexNormals();
    const mesh = new THREE.Mesh(bg, new THREE.MeshLambertMaterial({ map: K.rig.mesh.material.map || null, side: THREE.DoubleSide }));
    mesh.name = propName; const sc = new THREE.Scene(); sc.add(mesh);
    return new Promise((res, rej) => new GLTFExporter().parse(sc, (buf) => { let bin = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); res({ b64: btoa(bin), tris: ind.length / 3, verts: pos.length / 3 }); }, rej, { binary: true }));
  },
  // tint coverage per region with the body rule (opaque texels in region, tinted texels, skin-hued texels)
  tintCoverage() {
    const img = K.rig.mesh.material.map.image; const w = img.width, h = img.height;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.drawImage(img, 0, 0, w, h); const src = g.getImageData(0, 0, w, h).data;
    const res = {}; REG_NAMES.forEach(r => res[r] = { opaque: 0, tinted: 0, skinHued: 0 });
    for (let i = 0; i < w * h; i++) { if (src[4 * i + 3] <= 8) continue; const [hu, s, v] = hsv(src[4 * i], src[4 * i + 1], src[4 * i + 2]); const e = res[REG_NAMES[REG[i]]]; e.opaque++; if (hu >= 0 && hu <= 50 && v >= 0.55) e.skinHued++; if (tintWeight(hu, s, v, RULE_BODY, REG[i]) > 0) e.tinted++; }
    for (const r of REG_NAMES) { const e = res[r]; e.coveragePct = e.opaque ? +(100 * e.tinted / e.opaque).toFixed(2) : null; }
    return { rule: RULE_BODY.name, texW: w, texH: h, regions: res };
  },
  // ---- static models (trees/buildings/weapons/props): no rig, 5 dirs, 1 frame
  async loadStatic(url) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const scene = gltf.scene;
    scene.traverse(o => {
      if (!o.isMesh) return;
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      const src = o.material; const map = Array.isArray(src) ? src[0].map : src.map;
      o.material = new THREE.MeshLambertMaterial({ map: map || null, color: map ? 0xffffff : (src.color ? src.color.clone() : 0xcccccc), side: THREE.DoubleSide });
    });
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const c = box.getCenter(new THREE.Vector3());
    S = { scene: new THREE.Scene(), c, box, lightsAdded: true };
    S.scene.add(scene); addLights(S.scene);
    R = R || makeRenderer();
    return { size: box.getSize(new THREE.Vector3()).toArray(), min: box.min.toArray(), max: box.max.toArray() };
  },
  // pick a square cell that fits the projected bbox at k px per unit (shrinks k if above maxC); pivots = ground point per dir
  staticPlan(k, maxC) {
    const { box, c } = S;
    const corners = []; for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    const ground = [[box.min.x, box.min.y, box.min.z], [box.max.x, box.min.y, box.min.z], [box.min.x, box.min.y, box.max.z], [box.max.x, box.min.y, box.max.z]];
    const run = (kk) => {
      let hw = 0, hh = 0; const pivots = [];
      for (let d = 0; d < DIRS.length; d++) {
        const cam = staticCam(DIRS[d].az, kk);
        for (const p of corners) { const v = p.clone().sub(c).applyMatrix4(cam.matrixWorldInverse); hw = Math.max(hw, Math.abs(v.x) * kk); hh = Math.max(hh, Math.abs(v.y) * kk); }
        const gp = new THREE.Vector3(c.x, box.min.y, c.z).sub(c).applyMatrix4(cam.matrixWorldInverse);
        pivots.push([gp.x * kk, -gp.y * kk]);
      }
      return { hw, hh, pivots };
    };
    let kk = k, r = run(kk);
    let C = Math.ceil(2 * Math.max(r.hw, r.hh) * 1.08) + 4; if (C % 2) C++;
    if (C > maxC) { kk = k * maxC / C; r = run(kk); C = Math.ceil(2 * Math.max(r.hw, r.hh) * 1.08) + 4; if (C % 2) C++; C = Math.min(C, maxC); }
    return { C, k: kk, pivots: r.pivots.map(([x, y]) => [C / 2 + x, C / 2 + y]), dirs: DIRS.map(d => d.name) };
  },
  staticFrame(dirIdx, C, k) {
    const cam = staticCam(DIRS[dirIdx].az, k, C);
    return drawStatic(cam, C);
  },
};
function staticCam(az, k, C = 1000) {
  const cam = new THREE.OrthographicCamera(-C / 2 / k, C / 2 / k, C / 2 / k, -C / 2 / k, 0.01, 2000);
  const t = S.c, d = 200;
  cam.position.set(t.x + Math.sin(az) * Math.cos(EL) * d, t.y + Math.sin(EL) * d, t.z + Math.cos(az) * Math.cos(EL) * d);
  cam.lookAt(t); cam.updateMatrixWorld(true);
  return cam;
}
function drawStatic(cam, C) {
  R.setSize(2 * C, 2 * C, false); R.setViewport(0, 0, 2 * C, 2 * C); R.clear(); R.render(S.scene, cam);
  const out = document.createElement('canvas'); out.width = C; out.height = C;
  const g = out.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(R.domElement, 0, 0, C, C);
  return { png: out.toDataURL('image/png') };
}
window.apiReady = true;
