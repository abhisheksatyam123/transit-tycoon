// quadrig.js - procedural quadruped auto-fit rig (pure JS, no three; usable in browser and Node).
// Input: normalised positions (Float32Array, height 1, feet y=0, x/z centred), FRONT = +Z.
// Fit: belly height from the torso band; legs = vertices below belly, split by quadrant
// (L = +X, R = -X, F = +Z, H = -Z); spine/neck/head/tail from the torso z-extent and top profile.
// Skin: hard leg-chain labels below belly (blend band at hip), body by distance to spine segments.
export const LEGS = ['LF', 'RF', 'LH', 'RH'];
export const BONES = ['hips', 'spine1', 'spine2', 'spine3', 'neck', 'head', 'tail1', 'tail2',
  ...LEGS.flatMap(l => [l + '_upper', l + '_lower', l + '_foot'])];
const PARENT = { spine1: 'hips', spine2: 'spine1', spine3: 'spine2', neck: 'spine3', head: 'neck', tail1: 'hips', tail2: 'tail1' };
for (const l of LEGS) { PARENT[l + '_upper'] = l[0] === 'F' || l[1] === 'F' ? 'spine3' : 'hips'; PARENT[l + '_lower'] = l + '_upper'; PARENT[l + '_foot'] = l + '_lower'; }
// hind/fore: LF/RF = fore (attach spine3), LH/RH = hind (attach hips)
export { PARENT };
const BODY_SEG = { hips: ['hips', 'spine1'], spine1: ['spine1', 'spine2'], spine2: ['spine2', 'spine3'], spine3: ['spine3', 'neck'], neck: ['neck', 'head'], head: ['head', 'headTip'], tail1: ['tail1', 'tail2'], tail2: ['tail2', 'tailTip'] };
const BODY_BONES = ['hips', 'spine1', 'spine2', 'spine3', 'neck', 'head', 'tail1', 'tail2'];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const med = (a) => { if (!a.length) return null; const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; };
const cent = (P, idx) => { if (!idx.length) return null; let x = 0, y = 0, z = 0; for (const i of idx) { x += P[3 * i]; y += P[3 * i + 1]; z += P[3 * i + 2]; } return [x / idx.length, y / idx.length, z / idx.length]; };

// Fit joints (normalised units). Returns { J, belly, zc, legs:{LF:{...}}, notes }.
export function fitQuad(P) {
  const n = P.length / 3, notes = [];
  // belly: lowest height where a torso cross-section exists at the centre (|x|<0.2, |z|<0.3)
  let belly = null;
  for (let y = 0.1; y < 0.8 && belly === null; y += 0.005) {
    let c = 0; for (let i = 0; i < n; i++) if (P[3 * i + 1] >= y && P[3 * i + 1] < y + 0.005 && Math.abs(P[3 * i]) < 0.2 && Math.abs(P[3 * i + 2]) < 0.3) c++;
    if (c >= 3) belly = y;
  }
  if (belly === null) { belly = 0.4; notes.push('belly fallback 0.4'); }
  const idx = (pred) => { const o = []; for (let i = 0; i < n; i++) if (pred(P[3 * i], P[3 * i + 1], P[3 * i + 2], i)) o.push(i); return o; };
  // torso z-extent from the band just above the belly
  const band = idx((x, y) => y >= belly + 0.02 && y <= belly + 0.25 && Math.abs(x) < 0.25);
  let zb = Infinity, zf = -Infinity; for (const i of band) { zb = Math.min(zb, P[3 * i + 2]); zf = Math.max(zf, P[3 * i + 2]); }
  if (!band.length) { zb = -0.4; zf = 0.4; notes.push('torso band empty'); }
  const L = zf - zb, zc = (zb + zf) / 2;
  // top-of-back profile: max y of |x|<0.2 verts in z bins
  const topAt = (z) => { let t = belly; for (let i = 0; i < n; i++) { const y = P[3 * i + 1]; if (Math.abs(P[3 * i]) < 0.2 && Math.abs(P[3 * i + 2] - z) < 0.06 && y > t) t = y; } return t; };
  const bodyTop = (z) => Math.max(belly + 0.05, topAt(z));
  const J = {};
  const yMid = (z) => (belly + bodyTop(z)) / 2;
  J.hips = [0, yMid(zb + 0.2 * L), zb + 0.2 * L];
  J.spine1 = [0, yMid(zb + 0.4 * L), zb + 0.4 * L];
  J.spine2 = [0, bodyTop(zb + 0.62 * L) - 0.01, zb + 0.62 * L]; // saddle: top of back
  J.spine3 = [0, yMid(zb + 0.84 * L), zb + 0.84 * L];
  // head: front verts beyond the torso; neck between spine3 and head
  const front = idx((x, y, z) => z > zf + 0.02);
  if (front.length) {
    const ys = front.map(i => P[3 * i + 1]).sort((a, b) => a - b), yHi = ys[Math.floor(ys.length * 0.7)];
    J.head = cent(P, front.filter(i => P[3 * i + 1] >= yHi)) || [0, belly + 0.3, zf + 0.25];
  } else { J.head = [0, belly + 0.3, zf + 0.25]; notes.push('no front verts: head fallback'); }
  J.neck = lerp3(J.spine3, J.head, 0.4);
  // tail: verts behind the torso
  const tail1v = idx((x, y, z) => z < zb - 0.02 && z >= zb - 0.25 && y > belly);
  const tail2v = idx((x, y, z) => z < zb - 0.25 && y > belly * 0.7);
  J.tail1 = cent(P, tail1v) || [0, belly + 0.02, zb - 0.1];
  J.tail2 = cent(P, tail2v) || [0, belly, zb - 0.2];
  J.tailTip = [J.tail2[0], J.tail2[1] - 0.05, J.tail2[2] - 0.05];
  J.headTip = [0, J.head[1] - 0.02, J.head[2] + 0.1];
  // legs: quadrant centroids of low verts (y < belly-0.02) per band
  const low = (x, y) => y < belly - 0.02;
  const legs = {};
  const zF = zc; // fore if z > zc
  for (const l of LEGS) {
    const fore = l[1] === 'F', left = l[0] === 'L';
    const q = (x, z) => (left ? x > 0.02 : x < -0.02) && (fore ? z > zF : z < zF);
    const at = (y0, y1) => { const v = idx((x, y, z) => y >= y0 && y < y1 && q(x, z)); return v.length ? [med(v.map(i => P[3 * i])), med(v.map(i => P[3 * i + 2]))] : null; };
    const hipXZ = at(belly - 0.1, belly - 0.02) || at(0, belly);
    const kneeY = belly * 0.5, ankY = belly * 0.12;
    const kneeXZ = at(kneeY - 0.03, kneeY + 0.03) || hipXZ;
    const ankXZ = at(ankY - 0.02, ankY + 0.02) || kneeXZ;
    const hip = [hipXZ[0], belly - 0.03, hipXZ[1]], knee = [kneeXZ[0], kneeY, kneeXZ[1]], ank = [ankXZ[0], ankY, ankXZ[1]];
    const toe = [ank[0], 0.0, ank[2] + 0.04];
    legs[l] = { hip, knee, ank, toe, fore, left, q };
    J[l + '_hip'] = hip; J[l + '_knee'] = knee; J[l + '_ank'] = ank; J[l + '_toe'] = toe;
  }
  // quadrant label count sanity
  return { J, belly, zc, zb, zf, legs, notes: notes.concat(['belly ' + belly.toFixed(3), 'torso z [' + zb.toFixed(3) + ',' + zf.toFixed(3) + ']']) };
}

// Skin weights. Returns { skinIndex, skinWeight, leg:Uint8Array (0 none, 1..4 = LF,RF,LH,RH), stats }.
export function skinQuad(P, fit) {
  const { J, belly, zc, legs } = fit;
  const n = P.length / 3, skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4), leg = new Uint8Array(n);
  const bi = {}; BONES.forEach((b, i) => bi[b] = i);
  const R = 0.14;
  const segDist = (px, py, pz, a, b) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], l2 = abx * abx + aby * aby + abz * abz;
    let t = l2 > 0 ? ((px - a[0]) * abx + (py - a[1]) * aby + (pz - a[2]) * abz) / l2 : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(a[0] + abx * t - px, a[1] + aby * t - py, a[2] + abz * t - pz);
  };
  const JJ = (k) => J[k];
  const legChain = (l) => [l + '_upper', l + '_lower', l + '_foot'];
  const sm = (t) => Math.max(0, Math.min(1, t)) ** 2 * (3 - 2 * Math.max(0, Math.min(1, t)));
  const stats = { legVerts: 0, legLabelLeg: 0, blendVerts: 0, bodyVerts: 0 };
  const LI = { LF: 1, RF: 2, LH: 3, RH: 4 };
  for (let v = 0; v < n; v++) {
    const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
    const cand = []; // [boneIndex, weight]
    // leg label by quadrant (hard) for verts below the belly + blend band near the hip
    let lg = null;
    if (y < belly + 0.04) {
      let best = null, bd = 1e9;
      for (const l of LEGS) { const L = legs[l]; const d = Math.hypot(x - L.hip[0], z - L.hip[2]); const quad = (L.left ? x > -0.02 : x < 0.02) && (L.fore ? z > zc - 0.02 : z < zc + 0.02); if (quad && d < bd) { bd = d; best = l; } }
      lg = best;
    }
    if (lg && y < belly - 0.02) {
      const L = legs[lg], ch = legChain(lg);
      leg[v] = LI[lg]; stats.legVerts++;
      // chain by height: upper above knee, lower between knee and ankle, foot below ankle (2-bone blends, width 0.02)
      const yK = L.knee[1], yA = L.ank[1];
      let wu = sm((y - yK) / 0.02 + 0.5), wf = sm((yA - y) / 0.02 + 0.5);
      let wl = Math.max(0, 1 - wu - wf);
      const tot = wu + wl + wf;
      cand.push([bi[ch[0]], wu / tot], [bi[ch[1]], wl / tot], [bi[ch[2]], wf / tot]);
      stats.legLabelLeg++;
    } else if (lg && y >= belly - 0.02) {
      // blend band at the hip: leg upper bone with the body bone it attaches to
      const L = legs[lg], bodyB = L.fore ? 'spine3' : 'hips';
      const t = sm((belly + 0.04 - y) / 0.06);
      const w = 0.5 * t;
      cand.push([bi[lg + '_upper'], w], [bi[bodyB], 1 - w]);
      stats.blendVerts++;
    } else {
      stats.bodyVerts++;
      for (const b of BODY_BONES) {
        const s = BODY_SEG[b]; const a = JJ(s[0]) || [0, 0, 0], c = JJ(s[1]) || JJ(s[0]);
        const d = segDist(x, y, z, a, c.length ? c : a);
        const w = d < R ? (1 - d / R) ** 2 : 0; if (w > 0) cand.push([bi[b], w]);
      }
      if (!cand.length) { // nearest body segment takes all
        let bb = 'hips', bd2 = 1e9; for (const b of BODY_BONES) { const s = BODY_SEG[b]; const d = segDist(x, y, z, JJ(s[0]), JJ(s[1])); if (d < bd2) { bd2 = d; bb = b; } }
        cand.push([bi[bb], 1]);
      }
    }
    cand.sort((a, b) => b[1] - a[1]);
    const top = cand.slice(0, 4), tot = top.reduce((s, q) => s + q[1], 0) || 1;
    for (let k = 0; k < 4; k++) { skinIndex[4 * v + k] = top[k] ? top[k][0] : 0; skinWeight[4 * v + k] = top[k] ? top[k][1] / tot : 0; }
  }
  return { skinIndex, skinWeight, leg, stats };
}

// ---- procedural clips (pure data): bone -> [rx,ry,rz] Euler XYZ; plus 'hips' offset and roll.
const TAU = Math.PI * 2, clamp01 = (t) => Math.max(0, Math.min(1, t));
const ease = (t) => t * t * (3 - 2 * t);
export const CLIP_SPEC = {
  idle: { frames: 4, loop: true, duration: 3.2 },
  walk: { frames: 8, loop: true, duration: 1.0 },
  run: { frames: 6, loop: true, duration: 0.6 },
  attack: { frames: 6, loop: true, duration: 1.2 },
  death: { frames: 3, loop: false, duration: 1.0 },
};
// gait: legs in a pair share a phase; LF/RH diagonal (0), RF/LH diagonal (0.5)
const GAIT = { LF: 0, RH: 0, RF: 0.5, LH: 0.5 };
const GAIT_RUN = { LF: 0, RF: 0, LH: 0.35, RH: 0.35 }; // bounding/gallop-ish: fore pair together, hind pair together
function legPose(out, l, th, amp) {
  const s = Math.sin(th);
  out[l + '_upper'] = [-amp * s, 0, 0];
  out[l + '_lower'] = [0.5 * amp * Math.max(0, Math.cos(th)), 0, 0];
  out[l + '_foot'] = [-0.2 * amp * s, 0, 0];
}
export function posePose(name, u) {
  const o = {}, hips = [0, 0, 0];
  if (name === 'idle') {
    const b = Math.sin(TAU * u), c = Math.sin(TAU * u + 0.9);
    o.spine2 = [0.02 * b, 0, 0]; o.spine3 = [0.03 * b, 0, 0]; o.neck = [-0.03 * b, 0, 0]; o.head = [0.02 * c, 0.04 * c, 0];
    o.tail1 = [0.1, 0.35 * Math.sin(TAU * u), 0]; o.tail2 = [0.1, 0.5 * Math.sin(TAU * u + 0.8), 0];
    hips[1] = 0.006 * b;
    for (const l of LEGS) { o[l + '_upper'] = [0, 0, 0]; }
  } else if (name === 'walk' || name === 'run') {
    const run = name === 'run', G = run ? GAIT_RUN : GAIT, amp = run ? 0.6 : 0.38;
    for (const l of LEGS) legPose(o, l, TAU * u + G[l] * TAU, amp);
    o.spine1 = [0.02, 0.04 * Math.sin(TAU * u), 0]; o.spine2 = [0.02, -0.03 * Math.sin(TAU * u), 0];
    o.neck = [-0.1, 0, 0]; o.head = [0.1, 0, 0];
    o.tail1 = [0.1, 0.3 * Math.sin(TAU * u), 0]; o.tail2 = [0.1, 0.3 * Math.sin(TAU * u + 0.5), 0];
    hips[1] = (run ? 0.02 : 0.01) * (1 - Math.cos(2 * TAU * u)) * 0.5;
    if (run) { o.spine2 = [0.04 * Math.sin(TAU * u), 0, 0]; }
  } else if (name === 'attack') {
    // rear & kick: fore legs lift (rear), spine pitches up, RH kicks back in the second half
    const r = 0.5 - 0.5 * Math.cos(TAU * u);                  // 0 -> 1 -> 0
    const k = Math.max(0, Math.sin(TAU * clamp01((u - 0.5) * 2)));  // kick during the second half
    o.LF_upper = [-1.0 * r, 0, 0]; o.RF_upper = [-1.0 * r, 0, 0];
    o.LF_lower = [-0.4 * r, 0, 0]; o.RF_lower = [-0.4 * r, 0, 0];
    o.spine1 = [-0.25 * r, 0, 0]; o.spine2 = [-0.3 * r, 0, 0]; o.spine3 = [-0.15 * r, 0, 0];
    o.neck = [-0.3 * r, 0, 0]; o.head = [-0.25 * r, 0, 0];
    o.RH_upper = [0.9 * k, 0, 0]; o.RH_lower = [0.3 * k, 0, 0];
    o.tail1 = [0.3 * r, 0.2, 0];
    hips[1] = 0.0;
  } else if (name === 'death') {
    const f = ease(clamp01(u / 0.66));
    o.hips = [0, 0, -1.5708 * f];   // roll onto the side (rotation about the long axis is Z here)
    o.neck = [0.2 * f, 0, 0]; o.head = [0.3 * f, 0, 0];
    for (const l of LEGS) { o[l + '_upper'] = [0.5 * f, 0, 0]; o[l + '_lower'] = [0.8 * f, 0, 0]; }
  }
  return { bones: o, hipsOffset: hips };
}

// A3c: manual landmark override. lm = { belly?: number, joints?: { hips:[x,y,z], spine1.., LF_hip.., LF_knee.., LF_ank.., LF_toe.. } }
// Coordinates are horse-normalised (feet y=0, height 1, centred x/z, front +Z) - same space as fit.J. Mutates fit in place.
export function applyLandmarks(fit, lm) {
  if (!lm) return fit;
  if (typeof lm.belly === 'number') fit.belly = lm.belly;
  const j = lm.joints || {}, keys = Object.keys(j).filter(k => Array.isArray(j[k]) && j[k].length === 3);
  for (const k of keys) fit.J[k] = j[k].slice();
  for (const l of LEGS) { const L = fit.legs[l]; if (!L) continue; if (fit.J[l + '_hip']) L.hip = fit.J[l + '_hip']; if (fit.J[l + '_knee']) L.knee = fit.J[l + '_knee']; if (fit.J[l + '_ank']) L.ank = fit.J[l + '_ank']; if (fit.J[l + '_toe']) L.toe = fit.J[l + '_toe']; }
  fit.manual = keys;
  fit.notes = (fit.notes || []).concat(['landmarks: ' + keys.length + ' joints overridden' + (typeof lm.belly === 'number' ? ', belly ' + lm.belly : '')]);
  return fit;
}
