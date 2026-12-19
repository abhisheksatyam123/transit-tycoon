// segweights.mjs (T9) - segmentation-based skin weights for bodies. Pure functions (browser + node). Rig code is NOT modified:
// page.js calls computeSegWeights() after the rig is built and overwrites skinIndex/skinWeight; bones and bind pose are unchanged.
// 1) hard labels per vertex: torso (incl. head/neck) | armL | armR | legL | legR
//    leg: y < crotch (side by sign of x); arm: |x| > armBoundary(side, y) inside [handLowY-0.03, shoulderY+0.04] (side by sign of x); else torso.
//    armBoundary = per-height midpoint of the measured arm-torso gap (landmarks.segmentation.armBoundary, from analyze-body.mjs).
// 2) candidate bones = bones of the vertex's own family only. Cross-family bones are allowed ONLY inside a joint band
//    (distance to shoulder/hip joint < BAND): torso<->arm at shoulders, torso<->leg at hips.
// 3) distance falloff (as autorig) over the candidates, top-4, normalised. Rigid props/regions still come from rig/volumes.mjs overrideMap.
import { overrideMap, segDist } from './rig/volumes.mjs';
export const BAND = 0.09; // T9b: widened from 0.07 (blend bands at armpits/crotch)
export const FAMILY = { hips: 'torso', spine: 'torso', chest: 'torso', neck: 'torso', head: 'torso',
  L_upperArm: 'armL', L_foreArm: 'armL', L_hand: 'armL', R_upperArm: 'armR', R_foreArm: 'armR', R_hand: 'armR',
  L_thigh: 'legL', L_shin: 'legL', L_foot: 'legL', R_thigh: 'legR', R_shin: 'legR', R_foot: 'legR' };
const SEG = { hips: ['hipL', 'hipR'], spine: ['hips', 'chest'], chest: ['chest', 'neck'], neck: ['neck', 'head'], head: ['head', 'headTop'],
  L_upperArm: ['shL', 'elL'], L_foreArm: ['elL', 'haL'], L_hand: ['haL', 'haL'], R_upperArm: ['shR', 'elR'], R_foreArm: ['elR', 'haR'], R_hand: ['haR', 'haR'],
  L_thigh: ['hipL', 'knL'], L_shin: ['knL', 'anL'], L_foot: ['anL', 'toL'], R_thigh: ['hipR', 'knR'], R_shin: ['knR', 'anR'], R_foot: ['anR', 'toR'] };
// bones allowed across a joint band: [bone, joint]
const CROSS = [['L_upperArm', 'shL', 'armL'], ['R_upperArm', 'shR', 'armR'], ['chest', 'shL', 'armL'], ['chest', 'shR', 'armR'],
  ['L_thigh', 'hipL', 'legL'], ['R_thigh', 'hipR', 'legR'], ['hips', 'hipL', 'legL'], ['hips', 'hipR', 'legR']];

// linear interpolation in a [[y,x],...] table; null entries skipped; falls back to x0 when the table is empty
export function tableAt(tab, y, x0) {
  const pts = (tab || []).filter(p => p[1] !== null);
  if (!pts.length) return x0;
  if (y <= pts[0][0]) return pts[0][1];
  if (y >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 0; i < pts.length - 1; i++) if (y <= pts[i + 1][0]) { const t = (y - pts[i][0]) / (pts[i + 1][0] - pts[i][0]); return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t; }
  return x0;
}
export function bodyCx(J) { return J.bodyCenterX ?? J.hips[0]; }
export function labelOf(x0, y, z, J, crotch, seg) {
  const x = x0 - bodyCx(J);
  const shY = J.shL[1], handLow = Math.min(J.haL[1], J.haR[1]);
  if (y >= J.neck[1]) return 'torso';
  // T9b: arm test BEFORE the leg test. Forearms/hands below crotch height (y < crotch) are arms, not legs
  // (previously they were labelled legL/legR and skinned to the thighs).
  const ax = Math.abs(x);
  if (y >= handLow - 0.03 && y <= shY + 0.04) {
    const bL = tableAt(seg.armBoundary.L, y, 0.125), bR = tableAt(seg.armBoundary.R, y, 0.125);
    const b = x >= 0 ? bL : bR;
    if (ax > b) return x >= 0 ? 'armL' : 'armR';
  }
  if (y < crotch) return x >= 0 ? 'legL' : 'legR';
  return 'torso';
}
function dist3(x, y, z, p) { return Math.hypot(x - p[0], y - p[1], z - p[2]); }

// T9b seam: arm/torso mix is a continuous function of POSITION (smoothstep over |x| - boundary in [-SEAM, +SEAM]),
// so two vertices at the same place always get the same blend (no tears). Weight 0.5 on the boundary.
export const SEAM = 0.03;
const TORSO_F = 'torso';
function seamZone(x0, y, z, J, seg) {
  const x = x0 - bodyCx(J);
  if (!seg) return null;
  const shY = J.shL[1], handLow = Math.min(J.haL[1], J.haR[1]);
  if (y >= J.neck[1] || y < handLow - 0.03 || y > shY + 0.04) return null;
  const W = seg.seam || SEAM; // landmarks.segmentation.seam overrides the band width
  const b = x >= 0 ? tableAt(seg.armBoundary.L, y, 0.125) : tableAt(seg.armBoundary.R, y, 0.125);
  const d = Math.abs(x) - b;
  if (Math.abs(d) >= W) return null;
  return { side: x >= 0 ? 'armL' : 'armR', t: Math.min(1, Math.max(0, (d + W) / (2 * W))) }; // t = arm share
}
// T9b seam (arm<->leg at the bottom of the arm zone, y = handLow-0.03): outside the arm boundary, arm share ramps 0->1 over [thr-W, thr+W]
function ySeamZone(x0, y, J, seg) {
  if (!seg) return null;
  const x = x0 - bodyCx(J);
  const handLow = Math.min(J.haL[1], J.haR[1]), thr = handLow - 0.03;
  const W = seg.seamY || SEAM; // landmarks.segmentation.seamY (height seam)
  if (Math.abs(y - thr) >= W) return null;
  const b = x >= 0 ? tableAt(seg.armBoundary.L, y, 0.125) : tableAt(seg.armBoundary.R, y, 0.125);
  if (Math.abs(x) <= b) return null;
  return { side: x >= 0 ? 'armL' : 'armR', leg: x >= 0 ? 'legL' : 'legR', t: Math.min(1, Math.max(0, (y - thr + W) / (2 * W))) };
}
// returns { skinIndex, skinWeight, labels (Uint8: 0 torso,1 armL,2 armR,3 legL,4 legR), stats }
export function computeSegWeights(pos, bones, J, crotch, spec, boneIndex) {
  const n = pos.length / 3, skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4);
  const labels = new Uint8Array(n), LAB = ['torso', 'armL', 'armR', 'legL', 'legR'];
  const seamMask = new Uint8Array(n); // T9b: 1 where the vertex is inside a position-based seam blend (exempt from label contradiction check)
  const R = 0.12, overrides = overrideMap(pos, spec), seg = spec.segmentation;
  const stats = { torso: 0, armL: 0, armR: 0, legL: 0, legR: 0, bandVerts: 0, overrides: overrides.size, seamVerts: 0, fallback: 0 };
  // unnormalised candidate list for family f at a point: own-family bones + cross-band bones within BAND of their joint
  const candFor = (f, x, y, z) => {
    const out = [];
    const addIfNear = (b) => { const d = segDist(x, y, z, J[SEG[b][0]], J[SEG[b][1]]); const w = d < R ? (1 - d / R) * (1 - d / R) : 0; if (w > 0) out.push([boneIndex[b], w]); };
    for (const b of Object.keys(FAMILY)) if (FAMILY[b] === f) addIfNear(b);
    for (const [b, j, cf] of CROSS) { if (cf !== f) continue; if (dist3(x, y, z, J[j]) < BAND) addIfNear(b); }
    return out;
  };
  // nearest bone of family f (fallback when no candidate is in range)
  const nearestOf = (f, x, y, z) => { let best = null, bd = 1e9; for (const b of Object.keys(FAMILY)) { if (FAMILY[b] !== f) continue; const d = segDist(x, y, z, J[SEG[b][0]], J[SEG[b][1]]); if (d < bd) { bd = d; best = b; } } return [[boneIndex[best || 'hips'], 1]]; };
  // merge duplicate bones, keep top 4, normalise to sum 1
  const topk = (list) => { const m = new Map(); for (const [bi, w] of list) m.set(bi, (m.get(bi) || 0) + w); const a = [...m].filter(q => q[1] > 0).sort((p, q) => q[1] - p[1]).slice(0, 4); const tot = a.reduce((t, q) => t + q[1], 0); return a.map(q => [q[0], q[1] / tot]); };
  const famList = (f, x, y, z) => { const c = candFor(f, x, y, z); if (c.length) return topk(c); stats.fallback++; return nearestOf(f, x, y, z); };
  for (let v = 0; v < n; v++) {
    const x = pos[3 * v], y = pos[3 * v + 1], z = pos[3 * v + 2];
    const lab = labelOf(x, y, z, J, crotch, seg);
    labels[v] = LAB.indexOf(lab); stats[lab]++;
    let ws;
    const ov = overrides.get(v), sz = ov ? null : seamZone(x, y, z, J, seg);
    if (ov) ws = ov.weights.map(([b, w]) => [boneIndex[b], w]);
    else if (!sz && ySeamZone(x, y, J, seg)) { // T9b seam: arm <-> leg mix by height (position-based)
      const yz = ySeamZone(x, y, J, seg); stats.seamVerts++; seamMask[v] = 1;
      const A = famList(yz.side, x, y, z), Lg = famList(yz.leg, x, y, z);
      ws = topk([...A.map(([b, w]) => [b, w * yz.t]), ...Lg.map(([b, w]) => [b, w * (1 - yz.t)])]);
    }
    else if (sz) { // T9b seam: continuous arm/torso mix by position
      stats.seamVerts++; seamMask[v] = 1;
      const A = famList(sz.side, x, y, z), T = famList(TORSO_F, x, y, z);
      ws = topk([...A.map(([b, w]) => [b, w * sz.t]), ...T.map(([b, w]) => [b, w * (1 - sz.t)])]);
    } else {
      const cand = candFor(lab, x, y, z);
      if (cand.length) ws = topk(cand);
      else { stats.fallback++; ws = nearestOf(lab, x, y, z); }
    }
    for (let k = 0; k < 4; k++) { skinIndex[4 * v + k] = ws[k] ? ws[k][0] : 0; skinWeight[4 * v + k] = ws[k] ? ws[k][1] : 0; }
  }
  return { skinIndex, skinWeight, labels, LAB, stats, seamMask };
}
// Static contradiction count: vertex label family vs dominant bone family, outside the joint bands (0 expected by construction)
export function contradictions(labels, skinIndex, skinWeight, pos, J, boneNames, seamMask) {
  let bad = 0, inBandDisagree = 0; const LAB = ['torso', 'armL', 'armR', 'legL', 'legR'];
  for (let v = 0; v < labels.length; v++) {
    let best = 0; for (let k = 1; k < 4; k++) if (skinWeight[4 * v + k] > skinWeight[4 * v + best]) best = k;
    const b = boneNames[skinIndex[4 * v + best]], f = FAMILY[b];
    if (seamMask && seamMask[v]) continue; // position-based seam blend: dominant bone may be the other family by design
    if (f !== LAB[labels[v]]) { const x = pos[3 * v], y = pos[3 * v + 1], z = pos[3 * v + 2]; const near = Math.min(dist3(x, y, z, J.shL), dist3(x, y, z, J.shR), dist3(x, y, z, J.hipL), dist3(x, y, z, J.hipR)); if (near < BAND) inBandDisagree++; else bad++; }
  }
  return { outsideBand: bad, insideBandDominantCross: inBandDisagree };
}
