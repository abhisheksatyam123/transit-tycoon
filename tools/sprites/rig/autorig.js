// autorig.js - procedural humanoid auto-rig for a static GLB mesh (three r187).
// Pipeline: normalise (height 1, feet y=0, centred x/z) -> fit joints from mesh slices
// (crotch via leg-blob split, neck via width minimum, arms via outer extremes) ->
// optional landmarks override ({joints:{...}} in normalised units) -> 17-bone skeleton
// -> distance-to-segment skin weights (top 4) with leg side restriction and rigid props.
import * as THREE from 'three';
import { overrideMap } from './volumes.mjs';

export const BONE_NAMES = ['hips','spine','chest','neck','head','L_upperArm','L_foreArm','L_hand','R_upperArm','R_foreArm','R_hand','L_thigh','L_shin','L_foot','R_thigh','R_shin','R_foot'];
export const PARENT = { spine:'hips', chest:'spine', neck:'chest', head:'neck', L_upperArm:'chest', L_foreArm:'L_upperArm', L_hand:'L_foreArm', R_upperArm:'chest', R_foreArm:'R_upperArm', R_hand:'R_foreArm', L_thigh:'hips', L_shin:'L_thigh', L_foot:'L_shin', R_thigh:'hips', R_shin:'R_thigh', R_foot:'R_shin' };
// bone -> joint key at the bone head (bone local origin)
export const BONE_JOINT = { hips:'hips', spine:'spine', chest:'chest', neck:'neck', head:'head', L_upperArm:'shL', L_foreArm:'elL', L_hand:'haL', R_upperArm:'shR', R_foreArm:'elR', R_hand:'haR', L_thigh:'hipL', L_shin:'knL', L_foot:'anL', R_thigh:'hipR', R_shin:'knR', R_foot:'anR' };
// bone -> joint segment used for skin distance
const SEG = { hips:['hipL','hipR'], spine:['hips','chest'], chest:['chest','neck'], neck:['neck','head'], head:['head','headTop'], L_upperArm:['shL','elL'], L_foreArm:['elL','haL'], L_hand:['haL','haL'], R_upperArm:['shR','elR'], R_foreArm:['elR','haR'], R_hand:['haR','haR'], L_thigh:['hipL','knL'], L_shin:['knL','anL'], L_foot:['anL','toL'], R_thigh:['hipR','knR'], R_shin:['knR','anR'], R_foot:['anR','toR'] };
const LEG = new Set(['L_thigh','L_shin','L_foot','R_thigh','R_shin','R_foot']);
const ARM_CHAIN = { L: ['shL','elL','haL'], R: ['shR','elR','haR'] };
export const JOINT_KEYS = ['hips','spine','chest','neck','head','headTop','shL','elL','haL','shR','elR','haR','hipL','knL','anL','toL','hipR','knR','anR','toR'];

// Normalise geometry in place: feet y=0, height 1, x/z centred. Returns scale info.
export function normalizeGeometry(geom) {
  geom.computeBoundingBox();
  const bb = geom.boundingBox, H = bb.max.y - bb.min.y;
  const cx = (bb.max.x + bb.min.x) / 2, cz = (bb.max.z + bb.min.z) / 2, y0 = bb.min.y;
  const p = geom.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, (p.getX(i) - cx) / H, (p.getY(i) - y0) / H, (p.getZ(i) - cz) / H);
  p.needsUpdate = true;
  geom.computeBoundingBox(); geom.computeBoundingSphere(); geom.computeVertexNormals();
  return { H, cx, cz, y0 };
}

// Indices of vertices in the y slab [y0,y1).
function slab(pos, y0, y1) {
  const out = [];
  for (let i = 0; i < pos.length / 3; i++) { const y = pos[3 * i + 1]; if (y >= y0 && y < y1) out.push(i); }
  return out;
}
// Number of 4-connected occupied-cell blobs (ignoring blobs under 3 cells) in x/z.
function blobs(pos, idx, cell) {
  const key = (cx, cz) => (cx + 500) * 1000 + (cz + 500);
  const occ = new Set();
  for (const i of idx) occ.add(key(Math.floor((pos[3 * i] + 0.5) / cell), Math.floor((pos[3 * i + 2] + 0.5) / cell)));
  const seen = new Set(); let count = 0;
  for (const k of occ) {
    if (seen.has(k)) continue;
    let size = 0; const stack = [k]; seen.add(k);
    while (stack.length) {
      const c = stack.pop(); size++;
      const cx = Math.floor(c / 1000) - 500, cz = (c % 1000) - 500;
      for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nk = key(cx + dx, cz + dz);
        if (occ.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
      }
    }
    if (size >= 3) count++;
  }
  return count;
}
function median(a) { if (!a.length) return 0; const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; }

// Mesh analysis -> fitted anatomy numbers (normalised units). Also returns debug arrays.
export function fitAnatomy(pos) {
  const notes = [];
  // 1) crotch: legs are 2 blobs low down; the height where they merge is the crotch.
  let crotch = null, sawTwo = false, blobRows = [];
  for (let y = 0.1; y <= 0.6 + 1e-9; y += 0.02) {
    const b = blobs(pos, slab(pos, y, y + 0.02), 0.03);
    blobRows.push([+y.toFixed(2), b]);
    if (b >= 2) sawTwo = true;
    if (crotch === null && sawTwo && b === 1) crotch = y;
  }
  if (crotch === null) { crotch = 0.42; notes.push('crotch fallback 0.42 (no leg split found)'); }
  // 2) neck: narrowest x-width between 0.55 and 0.75 (head sits on the neck)
  let neck = 0.62, bestW = 1e9;
  for (let y = 0.55; y <= 0.75 + 1e-9; y += 0.01) {
    const idx = slab(pos, y, y + 0.01); if (!idx.length) continue;
    let mn = 1e9, mx = -1e9; for (const i of idx) { mn = Math.min(mn, pos[3 * i]); mx = Math.max(mx, pos[3 * i]); }
    if (mx - mn < bestW) { bestW = mx - mn; neck = y; }
  }
  // 3) leg x from low slab split by sign
  const low = slab(pos, 0.05, 0.15);
  const legL = median(low.filter(i => pos[3 * i] > 0).map(i => pos[3 * i])) || 0.13;
  const legR = median(low.filter(i => pos[3 * i] < 0).map(i => pos[3 * i])) || -0.13;
  // 4) arms: outermost 10% of vertices in the shoulder band on each side
  const shY = neck - 0.04;
  const band = slab(pos, shY - 0.25, shY + 0.03);
  const arm = (s) => {
    const c = band.filter(i => s * pos[3 * i] > 0.18);
    c.sort((a, b) => s * pos[3 * b] - s * pos[3 * a]);
    const top = c.slice(0, Math.max(1, Math.floor(c.length * 0.1)));
    const m = [0, 0, 0]; for (const i of top) { m[0] += pos[3*i]; m[1] += pos[3*i+1]; m[2] += pos[3*i+2]; }
    return top.length ? [m[0] / top.length, m[1] / top.length, m[2] / top.length] : null;
  };
  return { crotch, neck, shY, legL, legR, handL: arm(1), handR: arm(-1), notes, blobRows };
}

// Anatomy -> joint table (normalised). Auto hand positions are unreliable (sword/shield); see landmarks.
export function jointsFromAnatomy(a) {
  const hipJY = a.crotch + 0.03;
  const J = {
    hips: [0, hipJY + 0.01, 0], spine: [0, hipJY + 0.08, 0], chest: [0, a.shY - 0.02, 0],
    neck: [0, a.neck, 0], head: [0, (a.neck + 1) / 2, 0], headTop: [0, 1, 0],
    shL: [0.15, a.shY, 0], shR: [-0.15, a.shY, 0],
    hipL: [a.legL, hipJY, 0], hipR: [a.legR, hipJY, 0],
    knL: [a.legL, (hipJY + 0.07) / 2, 0], knR: [a.legR, (hipJY + 0.07) / 2, 0],
    anL: [a.legL, 0.07, 0], anR: [a.legR, 0.07, 0], toL: [a.legL, 0, 0.12], toR: [a.legR, 0, 0.12],
  };
  const elbow = (sh, h) => [(sh[0] + h[0]) / 2, (sh[1] + h[1]) / 2 - 0.05, (sh[2] + h[2]) / 2];
  J.haL = a.handL ? a.handL : [0.27, a.shY - 0.2, 0.05];
  J.haR = a.handR ? a.handR : [-0.27, a.shY - 0.2, 0.05];
  J.elL = elbow(J.shL, J.haL); J.elR = elbow(J.shR, J.haR);
  return J;
}

function segDist(px, py, pz, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 0 ? ((px - a[0]) * abx + (py - a[1]) * aby + (pz - a[2]) * abz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = a[0] + abx * t - px, dy = a[1] + aby * t - py, dz = a[2] + abz * t - pz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Skin weights: smooth falloff on distance to bone segments, leg side restriction, rigid props.
export function computeWeights(pos, J, crotch, spec = {}) {
  const n = pos.length / 3, skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4);
  const R = 0.12, bi = {}; BONE_NAMES.forEach((b, i) => bi[b] = i);
  const overrides = overrideMap(pos, spec); // rigid props (sword/shield) + regions (tabard, helmet)
  const allowed = (b, x, y) => {
    if (LEG.has(b)) {
      if (y > crotch + 0.06) return false;
      if (b[0] === 'L' && x < -0.03) return false;
      if (b[0] === 'R' && x > 0.03) return false;
      return true;
    }
    return y >= crotch - 0.12 || b === 'hips';
  };
  for (let v = 0; v < n; v++) {
    const x = pos[3 * v], y = pos[3 * v + 1], z = pos[3 * v + 2];
    const cand = [];
    for (const b of BONE_NAMES) {
      if (!allowed(b, x, y)) continue;
      const s = SEG[b], d = segDist(x, y, z, J[s[0]], J[s[1]]);
      const w = d < R ? (1 - d / R) * (1 - d / R) : 0;
      if (w > 0) cand.push([bi[b], w]);
    }
    let ws = [];
    const ov = overrides.get(v);
    if (ov) ws = ov.weights.map(([b, w]) => [bi[b], w]);
    else if (cand.length) {
      cand.sort((a, b) => b[1] - a[1]); ws = cand.slice(0, 4);
      const tot = ws.reduce((s, q) => s + q[1], 0); ws = ws.map(q => [q[0], q[1] / tot]);
    } else {
      // nearest allowed bone takes all
      let best = null, bd = 1e9;
      for (const b of BONE_NAMES) { if (!allowed(b, x, y)) continue; const s = SEG[b], d = segDist(x, y, z, J[s[0]], J[s[1]]); if (d < bd) { bd = d; best = b; } }
      ws = [[bi[best || 'hips'], 1]];
    }
    for (let k = 0; k < 4; k++) { skinIndex[4 * v + k] = ws[k] ? ws[k][0] : 0; skinWeight[4 * v + k] = ws[k] ? ws[k][1] : 0; }
  }
  return { skinIndex, skinWeight };
}

// Build the 17-bone skeleton + SkinnedMesh. geom must already be normalised.
export function buildRig(geom, material, J, crotch, spec) {
  const pos = geom.attributes.position.array;
  const { skinIndex, skinWeight } = computeWeights(pos, J, crotch, spec);
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const bones = {};
  for (const b of BONE_NAMES) { const bn = new THREE.Bone(); bn.name = b; bones[b] = bn; }
  const root = new THREE.Group(); root.name = 'rigRoot';
  for (const b of BONE_NAMES) {
    const j = J[BONE_JOINT[b]];
    if (!PARENT[b]) bones[b].position.set(j[0], j[1], j[2]);
    else { const pj = J[BONE_JOINT[PARENT[b]]]; bones[b].position.set(j[0] - pj[0], j[1] - pj[1], j[2] - pj[2]); bones[PARENT[b]].add(bones[b]); }
  }
  const mesh = new THREE.SkinnedMesh(geom, material);
  mesh.name = 'knight';
  mesh.add(bones.hips);
  root.add(mesh);
  root.updateMatrixWorld(true); // bone world matrices must exist before Skeleton computes bind inverses
  const skeleton = new THREE.Skeleton(BONE_NAMES.map(b => bones[b]));
  mesh.bind(skeleton);
  return { root, mesh, skeleton, bones };
}

// Full auto-rig. geometry: THREE.BufferGeometry (mutated/normalised). opts.landmarks: {joints:{...}} overrides.
export function autoRig(geometry, material, opts = {}) {
  const t0 = performance.now();
  geometry.computeVertexNormals();
  const norm = normalizeGeometry(geometry);
  const pos = geometry.attributes.position.array;
  const fit = fitAnatomy(pos);
  const auto = jointsFromAnatomy(fit);
  const J = Object.assign({}, auto, (opts.landmarks && opts.landmarks.joints) || {});
  const t1 = performance.now();
  const crotch = (opts.landmarks && opts.landmarks.crotch) || fit.crotch; // landmark crotch overrides the auto blob split
  const rig = buildRig(geometry, material, J, crotch, opts.landmarks || {});
  const t2 = performance.now();
  return { ...rig, joints: J, autoJoints: auto, crotch, fit: { crotch: fit.crotch, neck: fit.neck, shY: fit.shY, legL: fit.legL, legR: fit.legR, handL: fit.handL, handR: fit.handR, notes: fit.notes }, norm, timings: { fitMs: t1 - t0, skinMs: t2 - t1, totalMs: t2 - t0 }, blobRows: fit.blobRows };
}
