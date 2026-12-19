// roles.js - role-specific humanoid motion (Stone Age set) on top of ik.js.
// Every role gets idle / walk / attack / death clips solved with IK from the body's own landmarks, so poses adapt to
// each model's proportions (chibi arms/legs) and keep feet planted. The held prop (landmarks.props[0], rigid on R_hand)
// is aimed explicitly (club swing, spear thrust, bow, sling...). Procedural extras (arrow, bowstring, berries) are
// added to rig.root as keyframed meshes (userData.roleExtra) and must render black in the tint-mask pass.
// Pose keys use semantic, body-relative units:
//   hands  h:[out, up, fwd] in arm lengths from the shoulder, chest space (out = away from the body midline on that side)
//   dirs   p (prop axis bottom->top), e (elbow pole), s (prop secondary axis, e.g. club head / bow belly): [out, up, fwd]
//   feet   fL/fR:[fwd, lift, pitch, out, yaw] in body units; pitch > 0 lifts the heel (toe pivot), < 0 lifts the toe
//   hip:[x,y,z] offset, rot:[pitch, yaw, roll] (pitch > 0 leans forward), spine/chest/neck/head local [pitch, yaw, roll]
//   hl head level 0..1 (keep the face upright/toward hy yaw), gr mesh grounding 0..1 (death)
import * as THREE from 'three';
import { Rig, keyed, buildClip, deepMerge, qE } from './ik.js';

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sm = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export const ROLE_IDS = ['clubman', 'spearman', 'farmer', 'gatherer', 'archer', 'chief', 'scout', 'shaman', 'elder', 'stone_thrower'];
const ALIAS = {
  villager_stone_age_male: 'farmer', villager_stone_age_female: 'gatherer', stone_age_archer: 'archer', stone_age_chief: 'chief',
  stone_age_scout: 'scout', stone_age_shaman: 'shaman', stone_age_oldman: 'elder', oldman: 'elder', stone_age_stone_thrower: 'stone_thrower',
  slinger: 'stone_thrower', stone_age_clubman: 'clubman', stone_age_spearman: 'spearman',
};
export function resolveRole(key) {
  if (!key) return null;
  const k = String(key).toLowerCase().replace(/\.glb$/, '').replace(/^.*\//, '');
  if (ROLE_IDS.includes(k)) return k;
  if (ALIAS[k]) return ALIAS[k];
  return null;
}
// clip frame counts / durations (seconds) per role; bake samples u = i/frames (loop) or i/(frames-1) (death)
const SPEC = { idle: { frames: 8, duration: 3.2, loop: true }, walk: { frames: 12, duration: 1.0, loop: true }, attack: { frames: 16, duration: 1.4, loop: true }, death: { frames: 8, duration: 1.2, loop: false } };

// ---------------------------------------------------------------- body-relative helpers
function helpers(rig) {
  const S = rig.S, J = rig.J, X = V(1, 0, 0);
  const cx = J.hips[0], leg = (S.L.leg + S.R.leg) / 2;
  const toU = (s, p) => { const o = S[s]; return [(p.x - o.sh.x) * o.sgn / o.arm, (p.y - o.sh.y) / o.arm, (p.z - o.sh.z) / o.arm]; };
  const ph = rig.prop ? rig.prop.hand : 'R';
  const restP = rig.prop ? [rig.prop.axis.x * S[ph].sgn, rig.prop.axis.y, rig.prop.axis.z] : [0, 1, 0];
  const h = {
    rig, S, J, cx, leg, ph,
    restH: { L: toU('L', S.L.ha), R: toU('R', S.R.ha) }, restP,
    gripT: rig.prop ? rig.prop.gripT : 0.3, propLen: rig.prop ? rig.prop.len : 0.5,
    hand(s, u) { const o = S[s]; return [o.sh.x + o.sgn * u[0] * o.arm, o.sh.y + u[1] * o.arm, o.sh.z + u[2] * o.arm]; },
    dir(s, d) { return [S[s].sgn * d[0], d[1], d[2]]; },
    ankle(s, f) {
      const o = S[s], fwd = f[0] || 0, lift = f[1] || 0, pitch = f[2] || 0, dx = o.sgn * (f[3] || 0);
      if (pitch > 0) return V(o.to.x + dx, o.to.y + lift, o.to.z + fwd).add(o.an.clone().sub(o.to).applyAxisAngle(X, pitch));
      if (pitch < 0) { const heel = V(o.an.x, 0, o.an.z - 0.02); return V(heel.x + dx, lift, heel.z + fwd).add(o.an.clone().sub(heel).applyAxisAngle(X, pitch)); }
      return V(o.an.x + dx, o.an.y + lift, o.an.z + fwd);
    },
  };
  return h;
}
const D0 = () => [0, 0, 0];
function basePose(h) {
  return {
    hip: D0(), rot: D0(), spine: D0(), chest: D0(), neck: D0(), head: D0(), hl: 0, hy: 0, hp: 0, gr: 0,
    fL: [0, 0, 0, 0, 0], fR: [0, 0, 0, 0, 0],
    R: { h: h.restH.R.slice(), e: [0.7, -0.4, -0.6], p: h.restP.slice(), s: [0, 0, 0], ss: 0, ssw: 0, sa: 0, pl: 0, pv: 0, b: [0, 0], by: 0, pw: [0, 1, 0], pwb: 0, hw: [0, 0, 0], hwb: 0 },
    L: { h: h.restH.L.slice(), e: [0.7, -0.4, -0.6], g: 0, gt: 0, hw: [0, 0, 0], hwb: 0 },
  };
}
// semantic key -> solver pose
function toP(h, k) {
  const P = { hips: { off: k.hip, rot: k.rot }, spine: k.spine, chest: k.chest, neck: k.neck, head: k.head, headLevel: k.hl, headYaw: k.hy, headPitch: k.hp, legs: {}, arms: {}, ground: k.gr };
  for (const s of ['L', 'R']) {
    const f = k['f' + s], fy = f[4] || 0, py = (k.rot[1] + fy) / 2;
    P.legs[s] = { an: h.ankle(s, f).toArray(), pitch: f[2] > 0 ? f[2] : f[2], footYaw: fy, pole: [Math.sin(py) + h.S[s].sgn * 0.15, 0, Math.cos(py)] };
  }
  for (const s of ['R', 'L']) {
    const A = k[s], a = { hand: h.hand(s, A.h), pole: h.dir(s, A.e) };
    if (s === h.ph && h.rig.prop) {
      a.prop = h.dir(s, A.p);
      if (A.ss > 0) a.sec = h.dir(s, A.s);
      if (A.sa > 0) { a.sec = h.dir(s, [0, -A.p[2], A.p[1]]); } // blade/head kept perpendicular to the shaft in the swing plane
      if (A.pv > 0 && A.pl > 0) { // pivot plant: butt fixed on the ground at b (+lift by), staff tilts toward the hand target
        a.butt = [h.cx + h.S[s].sgn * A.b[0], A.by || 0, A.b[1]]; a.buttBlend = A.pl;
      } else if (A.pl > 0) { // planted prop: butt on the ground at b = [out, fwd] (world), axis pw (world)
        const pw = V(...h.dir(s, A.pw)).normalize(), butt = V(h.cx + h.S[s].sgn * A.b[0], 0, A.b[1]);
        a.handW = butt.addScaledVector(pw, h.gripT).toArray(); a.handWBlend = A.pl; a.propW = pw.toArray(); a.propWBlend = A.pl;
      } else if (A.pwb > 0) { a.propW = V(...h.dir(s, A.pw)).normalize().toArray(); a.propWBlend = A.pwb; }
      if (A.ssw > 0) { a.sec = h.dir(s, A.s); a.secSpace = 'world'; }
    }
    if (A.hwb > 0 && !(A.pl > 0)) { a.handW = [h.cx + A.hw[0], A.hw[1], A.hw[2]]; a.handWBlend = A.hwb; } // world target [x - bodyCx, y, z]
    if (A.g > 0 && h.rig.prop && s !== h.ph) { a.grip = h.rig.prop.a.clone().addScaledVector(h.rig.prop.axis, A.gt).toArray(); a.gripW = A.g; }
    P.arms[s] = a;
  }
  return P;
}

// ---------------------------------------------------------------- shared cycles
// grounded walk: planted stance feet slide back at constant speed (in-place walk), toe-off / heel-strike, hip bob/sway/yaw
function walkCycle(h, u, o = {}) {
  const stride = (o.stride ?? 1.25) * h.leg, lift = (o.lift ?? 0.5) * h.leg, duty = o.duty ?? 0.58, toe = o.toe ?? 0.45;
  const foot = (p) => {
    p = ((p % 1) + 1) % 1;
    if (p < duty) { const s = p / duty; return [stride / 2 - stride * s, 0, s < 0.12 ? -0.18 * (1 - s / 0.12) : toe * sm((s - 0.72) / 0.28)]; }
    const s = (p - duty) / (1 - duty); return [-stride / 2 + stride * sm(s), lift * Math.sin(Math.PI * Math.min(1, s * 1.1)), lerp(toe, -0.18, sm(s))];
  };
  const fl = foot(u), fr = foot(u + 0.5), c = Math.cos(TAU * u), w = o.width ?? -0.01;
  return {
    hip: [(o.sway ?? 0.008) * Math.cos(TAU * (u - 0.3)), (o.bob ?? 0.01) * (Math.cos(2 * TAU * (u - 0.3)) - 1) - (o.crouch ?? 0), 0],
    rot: [o.lean ?? 0.06, -(o.yaw ?? 0.18) * c, (o.roll ?? 0.035) * Math.cos(TAU * (u - 0.3))],
    chest: [0.02, (o.yaw ?? 0.18) * 1.6 * c, -(o.roll ?? 0.03) * Math.cos(TAU * (u - 0.3))],
    fL: [fl[0], fl[1], fl[2], w, 0], fR: [fr[0], fr[1], fr[2], w, 0],
    swing: c, // +1 when the left foot is forward (u=0): left arm back, right arm forward
  };
}
function breathe(u, a = 1) { const b = Math.sin(TAU * u); return { hip: [0.003 * a * Math.sin(TAU * u + 1), -0.004 * a * (1 + b) / 2, 0], spine: [0.015 * a * b, 0, 0], chest: [-0.03 * a * b, 0, 0] }; }
// cane/staff planted like a third foot, synced to the left foot (opposite side to the right hand)
function staffPlant(h, u, wc, o = {}) {
  const duty = o.duty ?? 0.58, stride = (o.stride ?? 1.25) * h.leg * 1.3, p = ((u % 1) + 1) % 1;
  let fwd, lift;
  if (p < duty) { fwd = stride / 2 - stride * (p / duty); lift = 0; } else { const s = (p - duty) / (1 - duty); fwd = -stride / 2 + stride * sm(s); lift = 0.05 * Math.sin(Math.PI * s); }
  return { b: [o.out ?? 0.3, (o.fwd ?? 0.12) + fwd], lift };
}
// generic backward death fall (8 frames, u = i/7), mesh-grounded; props lie on the ground beside the body
function deathPose(h, base, o = {}) {
  // chest space turns with the torso: lying on the back, chest +Z (fwd) points up and chest +Y points backward along the ground
  const side = o.side ?? 0.2;
  const k = [
    [0.0, { rot: [0, 0, 0], spine: [-0.12, 0, 0], chest: [-0.15, 0, 0], head: [-0.25, 0, 0], R: { h: [0.85, -0.1, 0.35], p: [0.35, 0.85, 0.3] }, L: { h: [0.85, -0.15, 0.3] } }],
    [0.16, { hip: [0, -0.02, 0.0], rot: [-0.18, 0.05, side * 0.3], spine: [-0.25, 0, 0], chest: [-0.2, 0, 0], head: [-0.3, 0, 0.1], R: { h: [0.95, 0.15, 0.1], p: [0.75, 0.45, 0.3] }, L: { h: [0.9, 0.2, 0.1] }, fL: [0.02, 0, 0, 0, 0], fR: [-0.01, 0, 0.25, 0, 0] }],
    [0.4, { hip: [0, -0.08, 0.06], rot: [-0.8, 0.1, side * 0.6], spine: [-0.25, 0, 0], chest: [-0.1, 0, 0], head: [-0.15, 0.15, 0.1], R: { h: [0.95, 0.25, -0.1], p: [0.85, 0.5, 0.0] }, L: { h: [0.95, 0.3, -0.05] }, fL: [0.06, 0.0, -0.3, 0.01, 0], fR: [0.05, 0.0, -0.3, 0.01, 0], gr: 1 }],
    [0.62, { hip: [0, -0.12, 0.18], rot: [-1.4, 0.12, side], spine: [-0.1, 0, 0], chest: [0, 0, 0], head: [-0.05, 0.3, 0.1], R: { h: [0.95, 0.3, -0.25], p: [0.8, 0.6, -0.05] }, L: { h: [0.95, 0.25, -0.25] }, fL: [0.17, 0.03, -0.9, 0.02, 0.15], fR: [0.16, 0.02, -0.9, 0.02, -0.15], gr: 1 }],
    [0.8, { hip: [0, -0.13, 0.23], rot: [-1.58, 0.12, side], spine: [-0.04, 0, 0], chest: [0.04, 0, 0], head: [0.1, 0.45, 0.1], R: { h: [0.97, 0.25, -0.3], p: [0.8, 0.6, -0.05] }, L: { h: [0.97, 0.2, -0.3] }, fL: [0.2, 0.0, -1.3, 0.03, 0.25], fR: [0.19, 0.0, -1.3, 0.03, -0.25], gr: 1 }],
    [1.0, { hip: [0, -0.13, 0.24], rot: [-1.6, 0.12, side], spine: [-0.03, 0, 0], chest: [0.05, 0, 0], head: [0.12, 0.55, 0.1], R: { h: [0.97, 0.22, -0.32], p: [0.8, 0.6, -0.05] }, L: { h: [0.97, 0.18, -0.32] }, fL: [0.21, 0.0, -1.35, 0.035, 0.3], fR: [0.2, 0.0, -1.35, 0.035, -0.3], gr: 1 }],
  ];
  return keyed(base, k.map(([u, p]) => [u, deepMerge(p, o.over ? o.over(u) : undefined)]), false);
}

// ---------------------------------------------------------------- roles
// Each returns { idle(u), walk(u), attack(u), death(u) } -> semantic key, optional spec overrides, extras.
const ROLES = {
  clubman(h) {
    const B = basePose(h);
    const ready = { R: { h: [0.75, -0.35, 0.55], p: [0.12, 0.92, 0.38], e: [0.8, -0.5, -0.3] }, L: { h: [0.75, -0.55, 0.25] }, fL: [0.015, 0, 0, 0.005, 0], fR: [-0.015, 0, 0, 0.005, 0] };
    const shoulder = { R: { h: [0.55, -0.15, 0.6], p: [0.25, 0.6, -0.75], e: [0.9, -0.4, -0.1] } }; // club resting back over the shoulder
    const atk = keyed(B, [
      [0.0, deepMerge(ready, { hip: [0, -0.008, 0] })],
      [0.1, { hip: [0, -0.006, -0.006], rot: [-0.06, -0.2, 0], chest: [-0.1, -0.3, 0], R: { h: [0.8, 0.3, 0.2], p: [0.2, 0.85, -0.45], e: [0.9, 0.0, -0.4] }, L: { h: [0.6, -0.2, 0.65] }, fL: [0.02, 0.015, 0, 0.005, 0], fR: [-0.015, 0, 0, 0.005, 0] }],
      [0.24, { hip: [0, -0.004, -0.014], rot: [-0.14, -0.32, 0], chest: [-0.16, -0.45, 0], head: [0.1, 0.4, 0], R: { h: [0.45, 0.75, -0.4], p: [0.15, -0.25, -0.95], e: [0.9, 0.4, -0.2] }, L: { h: [0.55, 0.05, 0.8] }, fL: [0.05, 0.03, 0, 0.005, 0], fR: [-0.02, 0, 0.15, 0.005, 0] }],
      [0.34, { hip: [0, -0.006, -0.01], rot: [-0.12, -0.3, 0], chest: [-0.14, -0.4, 0], head: [0.1, 0.35, 0], R: { h: [0.45, 0.8, -0.3], p: [0.1, -0.1, -1.0], e: [0.9, 0.4, -0.2] }, L: { h: [0.55, 0.05, 0.8] }, fL: [0.06, 0.0, 0, 0.005, 0], fR: [-0.02, 0, 0.18, 0.005, 0] }],
      [0.41, { hip: [0, -0.015, 0.008], rot: [0.05, -0.1, 0], chest: [0.0, -0.1, 0], R: { h: [0.35, 0.85, 0.35], p: [0.0, 0.9, 0.4], e: [1.0, 0.2, -0.2] }, L: { h: [0.7, -0.1, 0.4] }, fL: [0.065, 0.0, 0, 0.005, 0], fR: [-0.03, 0, 0.22, 0.005, 0] }],
      [0.48, { hip: [0, -0.03, 0.025], rot: [0.3, 0.2, 0], spine: [0.1, 0, 0], chest: [0.1, 0.25, 0], hl: 0.6, R: { h: [0.15, -0.3, 0.95], p: [-0.05, -0.45, 1.0], e: [0.9, 0.2, -0.3] }, L: { h: [0.75, -0.5, -0.2] }, fL: [0.065, 0, 0, 0.005, 0], fR: [-0.04, 0, 0.3, 0.005, 0] }],
      [0.57, { hip: [0, -0.032, 0.025], rot: [0.32, 0.25, 0], spine: [0.1, 0, 0], chest: [0.12, 0.3, 0], hl: 0.6, R: { h: [0.0, -0.6, 0.8], p: [-0.25, -0.8, 0.6], e: [0.9, 0.1, -0.3] }, L: { h: [0.75, -0.5, -0.25] }, fL: [0.065, 0, 0, 0.005, 0], fR: [-0.04, 0, 0.3, 0.005, 0] }],
      [0.72, { hip: [0, -0.018, 0.012], rot: [0.12, 0.08, 0], chest: [0.04, 0.1, 0], R: { h: [0.6, -0.45, 0.65], p: [0.1, 0.6, 0.7], e: [0.8, -0.4, -0.3] }, L: { h: [0.75, -0.5, 0.1] }, fL: [0.035, 0, 0, 0.005, 0], fR: [-0.025, 0, 0.1, 0.005, 0] }],
      [0.88, deepMerge(ready, { hip: [0, -0.01, 0.004] })],
    ]);
    return {
      idle: (u) => { const b = breathe(u); return deepMerge(deepMerge(B, ready), { hip: [b.hip[0], -0.008 + b.hip[1], 0], spine: b.spine, chest: b.chest, head: [0, 0.12 * Math.sin(TAU * u), 0], R: { h: [0.75, -0.35 + 0.03 * Math.sin(TAU * u), 0.55] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.3 }); return deepMerge(deepMerge(B, shoulder), { ...w, R: { h: [0.55, -0.15 + 0.04 * w.swing, 0.6 + 0.08 * w.swing] }, L: { h: [0.7, -0.55, 0.25 - 0.65 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B),
    };
  },

  spearman(h) { // two-handed underhand thrust; spear runs from the right hip diagonally forward, left hand ahead on the shaft
    const B = basePose(h), gt = h.gripT + 0.09;
    const planted = { R: { pl: 1, pv: 1, b: [0.24, 0.07], h: h.restH.R.slice() } };
    const dir = [-0.25, 0.22, 0.94]; // spear axis (out<0 = toward the left), slightly up
    const guard = { rot: [0.04, -0.35, 0], chest: [0.02, -0.2, 0], hl: 0.9, R: { h: [0.15, -0.6, 0.75], pwb: 1, pw: dir, e: [0.9, -0.5, -0.4] }, L: { g: 1, gt, e: [0.5, -0.9, 0.1] }, fL: [0.05, 0, 0, 0.0, -0.35], fR: [-0.035, 0, 0, 0.01, -0.25] };
    const atk = keyed(B, [
      [0.0, guard],
      [0.16, deepMerge(guard, { hip: [0, -0.012, -0.02], rot: [-0.03, -0.45, 0], chest: [-0.04, -0.25, 0], R: { h: [0.4, -0.65, 0.4] } })],
      [0.3, deepMerge(guard, { hip: [0, -0.016, -0.03], rot: [-0.05, -0.5, 0], chest: [-0.05, -0.28, 0], R: { h: [0.5, -0.65, 0.25] } })],
      [0.42, deepMerge(guard, { hip: [0, -0.03, 0.045], rot: [0.22, -0.3, 0], chest: [0.08, -0.2, 0], R: { h: [-0.05, -0.35, 0.93], pw: [-0.2, 0.12, 1] }, fL: [0.1, 0, 0, 0.0, -0.35], fR: [-0.05, 0, 0.4, 0.01, -0.25] })],
      [0.55, deepMerge(guard, { hip: [0, -0.032, 0.05], rot: [0.25, -0.28, 0], chest: [0.1, -0.18, 0], R: { h: [-0.08, -0.3, 0.95], pw: [-0.2, 0.1, 1] }, fL: [0.1, 0, 0, 0.0, -0.35], fR: [-0.05, 0, 0.4, 0.01, -0.25] })],
      [0.72, deepMerge(guard, { hip: [0, -0.015, 0.012], rot: [0.1, -0.33, 0], R: { h: [0.1, -0.5, 0.8] }, fL: [0.07, 0, 0, 0.0, -0.35] })],
      [0.88, guard],
    ]);
    return {
      idle: (u) => { const b = breathe(u); return deepMerge(deepMerge(B, planted), { hip: b.hip, spine: b.spine, chest: b.chest, head: [0, 0.1 * Math.sin(TAU * u + 0.5), 0], L: { h: [0.72, -0.65 + 0.02 * Math.sin(TAU * u), 0.25] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.3 }); return deepMerge(B, { ...w, R: { h: [0.7, -0.15 + 0.03 * w.swing, 0.5 + 0.1 * w.swing], p: [0.0, 1, 0.22 + 0.06 * w.swing] }, L: { h: [0.7, -0.55, 0.25 - 0.65 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B),
    };
  },

  farmer(h) { // stone hoe: two-handed raise over the right shoulder, chop into the ground in front, pull back
    const B = basePose(h), gt = Math.max(0.05, h.gripT - 0.12);
    const stand = { R: { h: [0.7, -0.3, 0.5], p: [0.05, 1, 0.12] } };
    const sh = { R: { h: [0.5, -0.1, 0.6], p: [0.3, 0.55, -0.78], e: [0.9, -0.4, -0.2] } };
    const two = { L: { g: 1, gt, e: [0.6, -0.7, -0.2] }, fL: [0.035, 0, 0, 0, -0.1], fR: [-0.025, 0, 0, 0, 0] };
    const k = (o) => deepMerge(two, deepMerge({ R: { sa: 1, ss: 1 } }, o));
    const atk = keyed(B, [
      [0.0, k({ hip: [0, -0.012, 0.005], rot: [0.12, 0.05, 0], R: { h: [0.4, -0.4, 0.8], p: [0.0, -0.6, 0.8] } })],
      [0.09, k({ hip: [0, -0.008, 0], rot: [0.04, -0.05, 0], R: { h: [0.45, -0.05, 0.75], p: [0.05, 0.25, 0.97] } })],
      [0.18, k({ hip: [0, -0.006, -0.01], rot: [-0.05, -0.15, 0], chest: [-0.05, -0.15, 0], R: { h: [0.45, 0.4, 0.45], p: [0.1, 0.95, 0.1] } })],
      [0.3, k({ hip: [0, -0.004, -0.015], rot: [-0.12, -0.25, 0], chest: [-0.1, -0.2, 0], head: [0.1, 0.1, 0], R: { h: [0.3, 0.75, 0.2], p: [0.1, 0.45, -0.88], e: [1, 0.2, -0.2] }, fR: [-0.025, 0, 0.1, 0, 0] })],
      [0.37, k({ hip: [0, -0.008, -0.008], rot: [-0.05, -0.15, 0], chest: [-0.05, -0.1, 0], R: { h: [0.3, 0.75, 0.35], p: [0.05, 0.98, 0.15], e: [1, 0.2, -0.2] }, fR: [-0.025, 0, 0.1, 0, 0] })],
      [0.42, k({ hip: [0, -0.02, 0.01], rot: [0.18, 0.0, 0], chest: [0.04, 0.0, 0], hl: 0.3, R: { h: [0.3, 0.2, 0.8], p: [0.0, 0.3, 0.95] }, fR: [-0.025, 0, 0.12, 0, 0] })],
      [0.48, k({ hip: [0, -0.03, 0.02], rot: [0.36, 0.05, 0], spine: [0.12, 0, 0], chest: [0.08, 0.05, 0], hl: 0.5, R: { h: [0.25, -0.35, 0.92], p: [0.0, -0.6, 0.8] }, fR: [-0.025, 0, 0.15, 0, 0] })],
      [0.6, k({ hip: [0, -0.032, 0.02], rot: [0.38, 0.05, 0], spine: [0.12, 0, 0], chest: [0.08, 0.05, 0], hl: 0.5, R: { h: [0.3, -0.45, 0.85], p: [0.0, -0.72, 0.7] }, fR: [-0.025, 0, 0.15, 0, 0] })],
      [0.78, k({ hip: [0, -0.02, 0.0], rot: [0.22, 0.05, 0], spine: [0.05, 0, 0], R: { h: [0.4, -0.5, 0.65], p: [0.0, -0.65, 0.76] } })],
    ]);
    return {
      idle: (u) => { const b = breathe(u); return deepMerge(deepMerge(B, stand), { hip: b.hip, spine: b.spine, chest: b.chest, head: [0.03 * Math.sin(TAU * u), 0.08 * Math.sin(TAU * u + 1), 0], L: { h: [0.72, -0.62 + 0.02 * Math.sin(TAU * u), 0.25] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.25 }); return deepMerge(deepMerge(B, sh), { ...w, R: { h: [0.5, -0.1 + 0.03 * w.swing, 0.6 + 0.06 * w.swing] }, L: { h: [0.7, -0.55, 0.25 - 0.65 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B),
    };
  },

  gatherer(h) { // basket stays upright in the right hand; left hand picks from the ground and drops into the basket
    const B = basePose(h), up = [0, 1, 0];
    const carry = { R: { h: [0.6, -0.55, 0.45], p: up, e: [0.8, -0.5, -0.3] } };
    const bH = [0.1, -0.5, 0.8]; // basket held in front of the belly while gathering
    const ff = { fL: [0.04, 0, 0, 0.01, 0], fR: [-0.015, 0, 0, 0.01, 0] };
    const atk = keyed(B, [
      [0.0, deepMerge(ff, { R: { h: bH, p: up }, L: { h: [0.45, -0.35, 0.7] } })],
      [0.16, deepMerge(ff, { hip: [0, -0.035, -0.01], rot: [0.4, 0.1, 0], spine: [0.12, 0, 0], chest: [0.08, 0, 0], hl: 0.6, R: { h: [0.45, -0.55, 0.6], p: up }, L: { h: [0.45, -0.7, 0.7], e: [0.6, 0.2, -0.6] } })],
      [0.32, deepMerge(ff, { hip: [0, -0.06, -0.015], rot: [0.62, 0.12, 0], spine: [0.2, 0, 0], chest: [0.15, 0, 0], hl: 0.7, R: { h: [0.5, -0.6, 0.5], p: up }, L: { h: [0.25, -0.98, 0.3], e: [0.6, 0.3, -0.6] }, fR: [-0.015, 0, 0.12, 0.01, 0] })],
      [0.44, deepMerge(ff, { hip: [0, -0.06, -0.015], rot: [0.62, 0.12, 0], spine: [0.2, 0, 0], chest: [0.15, 0, 0], hl: 0.7, R: { h: [0.5, -0.6, 0.5], p: up }, L: { h: [0.3, -0.95, 0.35] }, fR: [-0.015, 0, 0.12, 0.01, 0] })],
      [0.58, deepMerge(ff, { hip: [0, -0.025, 0], rot: [0.22, 0.05, 0], spine: [0.05, 0, 0], hl: 0.3, R: { h: [0.0, -0.3, 0.9], p: up }, L: { h: [-0.05, 0.05, 0.85], e: [0.7, -0.3, -0.5] } })],
      [0.7, deepMerge(ff, { hip: [0, -0.015, 0], rot: [0.12, 0.03, 0], R: { h: [0.0, -0.32, 0.9], p: up }, L: { h: [-0.2, -0.05, 0.85], e: [0.7, -0.3, -0.5] } })],
      [0.84, deepMerge(ff, { R: { h: bH, p: up }, L: { h: [0.3, -0.3, 0.75] } })],
    ]);
    return {
      idle: (u) => { const b = breathe(u), s = Math.sin(TAU * u); return deepMerge(deepMerge(B, carry), { hip: [0.008 * s, b.hip[1], 0], rot: [0, 0, 0.03 * s], spine: b.spine, chest: [b.chest[0], 0, -0.03 * s], head: [0, 0.1 * Math.sin(TAU * u + 1), 0.06 * s], L: { h: [0.7, -0.62, 0.25 + 0.03 * s] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.15, sway: 0.014, roll: 0.06 }); return deepMerge(deepMerge(B, carry), { ...w, R: { h: [0.6, -0.55 + 0.03 * Math.abs(w.swing), 0.45 + 0.08 * w.swing], p: up }, L: { h: [0.7, -0.55, 0.25 - 0.6 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B),
      extras: { berries: { hand: 'L', visible: (u) => u >= 0.36 && u < 0.68 } },
    };
  },

  archer(h) { // bow in the right hand pointed at the target (world +Z), body side-on; left hand draws the string to the chin
    const B = basePose(h), yawB = 0.5, yawC = 0.45, gt = h.gripT;
    const bowW = { hwb: 1, pwb: 1, pw: [0.08, 1, 0], s: [0, 0, 1], ss: 1, ssw: 1, e: [0.4, -0.9, 0.2] };
    const aim = { rot: [0, yawB, 0], chest: [-0.03, yawC, 0], hl: 1, hy: 0, R: { ...bowW, hw: [-0.1, 0.5, 0.29] }, fL: [-0.02, 0, 0, 0.0, 0.6], fR: [0.03, 0, 0, 0.0, 0.7] };
    const anchor = [-0.04, 0.55, 0.06]; // draw hand under the chin (world, x relative to the body midline)
    const atk = keyed(B, [
      [0.0, deepMerge(aim, { R: { hw: [-0.1, 0.42, 0.25], pw: [0.35, 0.9, 0.25] }, L: { g: 1, gt, hw: [0.0, 0.42, 0.12], hwb: 0 } })],
      [0.12, deepMerge(aim, { L: { g: 1, gt, hw: [0.0, 0.5, 0.16], hwb: 0 } })],
      [0.28, deepMerge(aim, { chest: [-0.05, yawC + 0.04, 0], L: { g: 0, hw: anchor, hwb: 1, e: [0.9, 0.2, -0.4] } })],
      [0.44, deepMerge(aim, { chest: [-0.05, yawC + 0.04, 0], L: { g: 0, hw: anchor, hwb: 1, e: [0.9, 0.2, -0.4] } })],
      [0.5, deepMerge(aim, { chest: [-0.07, yawC + 0.07, 0], L: { g: 0, hw: [0.04, 0.63, -0.1], hwb: 1, e: [0.9, 0.3, -0.4] } })],
      [0.62, deepMerge(aim, { chest: [-0.05, yawC + 0.05, 0], L: { g: 0, hw: [0.06, 0.62, -0.13], hwb: 1, e: [0.9, 0.3, -0.4] } })],
      [0.76, deepMerge(aim, { R: { hw: [-0.12, 0.42, 0.24], pw: [0.3, 0.92, 0.2] }, L: { g: 0, hw: [0.1, 0.74, -0.2], hwb: 1, e: [1, 0.5, 0] } })],
      [0.9, deepMerge(aim, { R: { hw: [-0.1, 0.42, 0.25], pw: [0.35, 0.9, 0.25] }, L: { g: 0, hw: [0.02, 0.48, 0.12], hwb: 1 } })],
    ]);
    const hold = (u) => (u < 0.47) || u >= 0.97; // left hand holds the string (arrow nocked)
    const carried = (u) => u >= 0.8 && u < 0.97; // fresh arrow carried from the back to the bow
    return {
      idle: (u) => { const b = breathe(u); return deepMerge(B, { hip: b.hip, spine: b.spine, chest: b.chest, head: [0, 0.1 * Math.sin(TAU * u), 0], R: { h: [0.7, -0.35, 0.45], p: [0.05, 1, 0.1] }, L: { h: [0.72, -0.62, 0.25 + 0.02 * Math.sin(TAU * u)] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.3 }); return deepMerge(B, { ...w, R: { h: [0.7, -0.35 + 0.03 * w.swing, 0.45 + 0.12 * w.swing], p: [0.05, 1, 0.15] }, L: { h: [0.7, -0.55, 0.25 - 0.65 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B),
      extras: { bow: { hold, carried, fullDrawU: 0.37 } },
    };
  },

  chief(h) { // antler staff: planted stately walk, commanding strike + pointing gesture
    const B = basePose(h);
    const planted = { R: { pl: 1, pv: 1, b: [0.26, 0.08], h: [0.75, -0.2, 0.45] } };
    const fist = { L: { h: [0.55, -0.6, -0.15], e: [1, 0.1, -0.5] } }; // fist on the hip
    const atk = keyed(B, [
      [0.0, deepMerge(planted, fist)],
      [0.14, { hip: [0, -0.005, -0.005], rot: [-0.05, -0.1, 0], chest: [-0.06, -0.1, 0], R: { h: [0.65, 0.35, 0.35], p: [0.1, 0.95, -0.2] }, L: { h: [0.6, -0.2, 0.5] } }],
      [0.28, { hip: [0, -0.004, -0.012], rot: [-0.1, -0.2, 0], chest: [-0.12, -0.15, 0], head: [-0.05, 0.1, 0], R: { h: [0.5, 0.85, 0.05], p: [0.05, 0.6, -0.8] }, L: { h: [0.55, 0.65, 0.55], e: [1, 0, -0.3] }, fL: [0.03, 0.02, 0, 0, 0] }],
      [0.36, { hip: [0, -0.008, -0.004], rot: [-0.04, -0.1, 0], chest: [-0.05, -0.05, 0], R: { h: [0.5, 0.85, 0.3], p: [0.05, 1, 0.05] }, L: { h: [0.55, 0.5, 0.7], e: [1, 0, -0.3] }, fL: [0.045, 0.01, 0, 0, 0] }],
      [0.44, { hip: [0, -0.02, 0.02], rot: [0.2, 0.1, 0], chest: [0.08, 0.1, 0], hl: 0.5, R: { h: [0.45, 0.35, 0.85], p: [0.0, 0.45, 0.9] }, L: { h: [0.55, 0.15, 0.9] }, fL: [0.055, 0, 0, 0, 0], fR: [-0.02, 0, 0.15, 0, 0] }],
      [0.53, { hip: [0, -0.03, 0.03], rot: [0.3, 0.15, 0], chest: [0.12, 0.12, 0], hl: 0.7, R: { h: [0.55, -0.15, 0.85], p: [0.0, -0.45, 0.9] }, L: { h: [0.6, 0.05, 0.95], e: [1, 0, -0.2] }, fL: [0.055, 0, 0, 0, 0], fR: [-0.02, 0, 0.2, 0, 0] }],
      [0.7, { hip: [0, -0.022, 0.022], rot: [0.18, 0.1, 0], chest: [0.06, 0.08, 0], hl: 0.6, R: { h: [0.55, -0.2, 0.8], p: [0.0, -0.35, 0.94] }, L: { h: [0.6, 0.08, 0.95], e: [1, 0, -0.2] }, fL: [0.055, 0, 0, 0, 0], fR: [-0.02, 0, 0.1, 0, 0] }],
      [0.79, { hip: [0, -0.012, 0.01], rot: [0.06, 0.05, 0], R: { h: [0.65, 0.0, 0.6], p: [0.03, 0.55, 0.83] }, L: { h: [0.6, -0.2, 0.6] }, fL: [0.035, 0, 0, 0, 0] }],
      [0.9, deepMerge(planted, { L: { h: [0.6, -0.45, 0.25] }, fL: [0.015, 0, 0, 0, 0] })],
    ]);
    return {
      idle: (u) => { const b = breathe(u, 0.8); return deepMerge(deepMerge(deepMerge(B, planted), fist), { hip: b.hip, spine: [-0.04 + b.spine[0], 0, 0], chest: [-0.05 + b.chest[0], 0, 0], head: [-0.04, 0.22 * Math.sin(TAU * u), 0] }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.1, yaw: 0.1, bob: 0.007 }), st = staffPlant(h, u, w, { stride: 1.1, out: 0.27, fwd: 0.1 }); return deepMerge(deepMerge(B, fist), { ...w, spine: [-0.03, 0, 0], R: { pl: 1, pv: 1, b: st.b, by: st.lift, h: [0.75, -0.15, 0.5] } }); },
      attack: atk,
      death: deathPose(h, B),
      spec: { walk: { frames: 12, duration: 1.15, loop: true } },
    };
  },

  scout(h) { // short club/torch: alert crouch, brisk walk, quick horizontal forehand strike
    const B = basePose(h);
    const ready = { hip: [0, -0.015, 0], rot: [0.12, 0, 0], hl: 0.8, R: { h: [0.7, -0.35, 0.55], p: [0.1, 0.8, 0.55] }, L: { h: [0.6, -0.4, 0.5] }, fL: [0.03, 0, 0, 0.01, 0], fR: [-0.02, 0, 0, 0.01, 0] };
    const atk = keyed(B, [
      [0.0, ready],
      [0.12, deepMerge(ready, { rot: [0.08, -0.35, 0], chest: [0, -0.35, 0], R: { h: [0.9, 0.2, -0.15], p: [0.55, 0.45, -0.7], e: [0.6, -0.6, -0.4] }, L: { h: [0.5, -0.2, 0.75] } })],
      [0.22, deepMerge(ready, { hip: [0, -0.02, 0.01], rot: [0.14, -0.15, 0], chest: [0.02, -0.1, 0], R: { h: [0.9, 0.15, 0.4], p: [0.95, 0.25, 0.15], e: [0.6, -0.7, -0.3] }, L: { h: [0.6, -0.3, 0.5] }, fL: [0.05, 0.02, 0, 0.01, 0] })],
      [0.32, deepMerge(ready, { hip: [0, -0.026, 0.022], rot: [0.2, 0.15, 0], chest: [0.05, 0.2, 0], R: { h: [0.4, 0.05, 0.95], p: [-0.3, 0.2, 0.93], e: [0.7, -0.7, -0.2] }, L: { h: [0.7, -0.4, -0.05] }, fL: [0.075, 0, 0, 0.01, 0], fR: [-0.04, 0, 0.3, 0.01, 0] })],
      [0.42, deepMerge(ready, { hip: [0, -0.028, 0.025], rot: [0.22, 0.3, 0], chest: [0.05, 0.35, 0], R: { h: [0.1, 0.0, 0.99], p: [-0.9, 0.15, 0.4], e: [0.6, -0.8, 0] }, L: { h: [0.75, -0.4, -0.2] }, fL: [0.075, 0, 0, 0.01, 0], fR: [-0.04, 0, 0.3, 0.01, 0] })],
      [0.58, deepMerge(ready, { hip: [0, -0.02, 0.012], rot: [0.15, 0.15, 0], chest: [0.02, 0.15, 0], R: { h: [0.45, -0.2, 0.8], p: [-0.25, 0.75, 0.6] }, fL: [0.045, 0, 0, 0.01, 0], fR: [-0.03, 0, 0.1, 0.01, 0] })],
      [0.78, ready],
    ]);
    return {
      idle: (u) => { const b = breathe(u, 1.2); return deepMerge(deepMerge(B, ready), { hip: [b.hip[0], -0.015 + b.hip[1], 0], spine: b.spine, chest: b.chest, hy: 0.45 * Math.sin(TAU * u) }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.45, lift: 0.6, lean: 0.14, bob: 0.012, crouch: 0.01 }); return deepMerge(B, { ...w, hl: 0.7, R: { h: [0.7, -0.3 + 0.04 * w.swing, 0.5 + 0.2 * w.swing], p: [0.1, 0.8, 0.55] }, L: { h: [0.65, -0.45, 0.3 - 0.7 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B, { side: -0.25 }),
      spec: { walk: { frames: 12, duration: 0.8, loop: true }, attack: { frames: 16, duration: 1.0, loop: true } },
    };
  },

  shaman(h) { // round-headed staff: ritual sway, staff walk, raise-and-cast
    const B = basePose(h);
    const planted = { R: { pl: 1, pv: 1, b: [0.24, 0.1], h: [0.7, -0.2, 0.5] } };
    const atk = keyed(B, [
      [0.0, deepMerge(planted, { L: { h: [0.75, -0.3, 0.45] } })],
      [0.18, { hip: [0, -0.004, -0.008], rot: [-0.08, 0, 0], chest: [-0.1, 0, 0], head: [-0.15, 0, 0], R: { h: [0.45, 0.8, 0.25], p: [0.05, 1, 0.05] }, L: { h: [0.95, 0.3, 0.15], e: [1, -0.3, -0.3] } }],
      [0.34, { hip: [0, -0.003, -0.012], rot: [-0.12, 0, 0], chest: [-0.15, 0, 0], head: [-0.2, 0, 0], R: { h: [0.35, 0.9, 0.2], p: [0.0, 1, -0.1] }, L: { h: [0.9, 0.42, 0.05], e: [1, -0.3, -0.3] } }],
      [0.42, { hip: [0, -0.012, 0.012], rot: [0.08, 0.02, 0], chest: [0.0, 0.02, 0], R: { h: [0.3, 0.7, 0.6], p: [0.0, 0.85, 0.5] }, L: { h: [0.8, 0.3, 0.45], e: [1, -0.3, -0.3] }, fL: [0.03, 0.02, 0, 0, 0] }],
      [0.5, { hip: [0, -0.025, 0.03], rot: [0.25, 0.05, 0], chest: [0.1, 0.05, 0], hl: 0.8, R: { h: [0.25, 0.2, 0.95], p: [0.0, 0.25, 1.0] }, L: { h: [0.75, 0.15, 0.7], e: [1, -0.2, -0.2] }, fL: [0.06, 0, 0, 0, 0], fR: [-0.03, 0, 0.25, 0, 0] }],
      [0.66, { hip: [0, -0.025, 0.03], rot: [0.25, 0.05, 0], chest: [0.1, 0.05, 0], hl: 0.8, R: { h: [0.25, 0.15, 0.95], p: [0.0, 0.3, 1.0] }, L: { h: [0.78, 0.2, 0.65], e: [1, -0.2, -0.2] }, fL: [0.06, 0, 0, 0, 0], fR: [-0.03, 0, 0.25, 0, 0] }],
      [0.76, { hip: [0, -0.012, 0.012], rot: [0.1, 0.02, 0], R: { h: [0.5, 0.1, 0.7], p: [0.02, 0.8, 0.6] }, L: { h: [0.75, -0.1, 0.5] }, fL: [0.04, 0, 0, 0, 0] }],
      [0.88, deepMerge(planted, { L: { h: [0.75, -0.3, 0.45] }, fL: [0.015, 0, 0, 0, 0] })],
    ]);
    return {
      idle: (u) => { const s = Math.sin(TAU * u), b = breathe(u); return deepMerge(deepMerge(B, planted), { hip: [0.01 * s, b.hip[1], 0], rot: [0, 0, 0.04 * s], spine: b.spine, chest: [b.chest[0], 0, -0.05 * s], head: [0.05, 0, 0.1 * s], L: { h: [0.8, -0.1 + 0.1 * Math.sin(2 * TAU * u), 0.45], e: [1, -0.2, -0.3] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.15, bob: 0.01 }), st = staffPlant(h, u, w, { stride: 1.15, out: 0.25, fwd: 0.1 }); return deepMerge(B, { ...w, R: { pl: 1, pv: 1, b: st.b, by: st.lift, h: [0.7, -0.15, 0.5] }, L: { h: [0.7, -0.4, 0.3 - 0.5 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B),
    };
  },

  elder(h) { // stooped, leaning on the crook; slow cane walk; cane whack with a scolding fist
    const B = basePose(h);
    const stoop = { rot: [0.12, 0, 0], spine: [0.15, 0, 0], chest: [0.08, 0, 0], hl: 0.85, hip: [0, -0.012, -0.01] };
    const planted = { R: { pl: 1, pv: 1, b: [0.26, 0.14], h: [0.65, -0.3, 0.6] } };
    const shake = (u) => 0.12 * Math.sin(TAU * 4 * u);
    const atk = keyed(B, [
      [0.0, deepMerge(deepMerge(stoop, planted), { L: { h: [0.6, -0.45, 0.45] } })],
      [0.16, deepMerge(stoop, { rot: [0.06, -0.05, 0], R: { h: [0.65, 0.3, 0.5], p: [0.1, 0.95, -0.2] }, L: { h: [0.6, 0.2, 0.55], e: [1, -0.3, -0.2] } })],
      [0.32, deepMerge(stoop, { rot: [-0.02, -0.15, 0], chest: [-0.06, -0.12, 0], R: { h: [0.5, 0.85, 0.2], p: [0.1, 0.3, -0.95], e: [1, 0.2, -0.2] }, L: { h: [0.6, 0.7, 0.45], e: [1, -0.3, -0.2] } })],
      [0.4, deepMerge(stoop, { rot: [0.1, -0.05, 0], R: { h: [0.45, 0.8, 0.45], p: [0.05, 1, 0.1], e: [1, 0.2, -0.2] }, L: { h: [0.6, 0.6, 0.5], e: [1, -0.3, -0.2] } })],
      [0.48, deepMerge(stoop, { rot: [0.34, 0.1, 0], R: { h: [0.35, -0.1, 0.95], p: [0.0, -0.45, 0.9] }, L: { h: [0.6, 0.75, 0.4], e: [1, -0.3, -0.2] }, fL: [0.03, 0, 0, 0, 0], fR: [-0.02, 0, 0.15, 0, 0] })],
      [0.6, deepMerge(stoop, { rot: [0.3, 0.08, 0], R: { h: [0.35, -0.2, 0.92], p: [0.0, -0.55, 0.85] }, L: { h: [0.6, 0.55, 0.4], e: [1, -0.3, -0.2] }, fL: [0.03, 0, 0, 0, 0], fR: [-0.02, 0, 0.15, 0, 0] })],
      [0.72, deepMerge(stoop, { rot: [0.26, 0.06, 0], R: { h: [0.35, -0.2, 0.92], p: [0.0, -0.5, 0.86] }, L: { h: [0.6, 0.75, 0.4], e: [1, -0.3, -0.2] }, fL: [0.03, 0, 0, 0, 0] })],
      [0.86, deepMerge(deepMerge(stoop, planted), { L: { h: [0.6, -0.35, 0.5] } })],
    ]);
    return {
      idle: (u) => { const b = breathe(u, 0.7); return deepMerge(deepMerge(deepMerge(B, stoop), planted), { hip: [b.hip[0], -0.012 + b.hip[1], -0.01], spine: [0.15 + b.spine[0], 0, 0], hp: 0.04 * Math.sin(2 * TAU * u), L: { h: [0.6, -0.45 + 0.03 * Math.sin(TAU * u), 0.45] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 0.85, lift: 0.3, bob: 0.005, yaw: 0.08, lean: 0.12, crouch: 0.012, duty: 0.64 }), st = staffPlant(h, u, w, { stride: 0.85, out: 0.27, fwd: 0.15, duty: 0.64 }); return deepMerge(deepMerge(B, stoop), { ...w, rot: [0.12, w.rot[1], w.rot[2]], R: { pl: 1, pv: 1, b: st.b, by: st.lift, h: [0.65, -0.3, 0.6] }, L: { h: [0.6, -0.5, 0.35 - 0.3 * w.swing] } }); },
      attack: (u) => { const k = atk(u); if (u > 0.44 && u < 0.8) k.L.h = [k.L.h[0], k.L.h[1] + shake(u), k.L.h[2]]; return k; },
      death: deathPose(h, B),
      spec: { walk: { frames: 12, duration: 1.4, loop: true }, idle: { frames: 8, duration: 3.6, loop: true } },
    };
  },

  stone_thrower(h) { // sling: whirl overhead then overhand release; sling cord is rigid (taut under the whirl)
    const B = basePose(h);
    const hang = { R: { h: h.restH.R.slice(), p: h.restP.slice() } };
    const pd = (az, el) => { const c = Math.cos(el); return [-c * Math.sin(az), -Math.sin(el), -c * Math.cos(az)]; }; // p = -(hand->pouch); az 0 = pouch forward, el>0 = pouch below
    const whirl = (az) => pd(az, -0.1);
    const atk = keyed(B, [
      [0.0, deepMerge(hang, { L: { h: [0.6, -0.4, 0.5] } })],
      [0.1, { rot: [-0.05, -0.2, 0], chest: [-0.05, -0.2, 0], R: { h: [0.85, 0.25, 0.2], p: whirl(Math.PI * 0.6), e: [0.6, -0.7, -0.4] }, L: { h: [0.5, -0.1, 0.7] }, fL: [0.03, 0, 0, 0, 0] }],
      [0.2, { rot: [-0.08, -0.25, 0], chest: [-0.08, -0.25, 0], R: { h: [0.45, 0.88, 0.1], p: whirl(Math.PI * 1.05), e: [0.8, 0, -0.5] }, L: { h: [0.5, 0.0, 0.75] }, fL: [0.04, 0.02, 0, 0, 0] }],
      [0.3, { rot: [-0.08, -0.25, 0], chest: [-0.08, -0.25, 0], R: { h: [0.45, 0.88, 0.1], p: whirl(Math.PI * 1.55), e: [0.8, 0, -0.5] }, L: { h: [0.5, 0.0, 0.75] }, fL: [0.05, 0.02, 0, 0, 0] }],
      [0.4, { rot: [-0.1, -0.3, 0], chest: [-0.1, -0.3, 0], R: { h: [0.45, 0.88, 0.0], p: whirl(Math.PI * 2.05), e: [0.8, 0, -0.5] }, L: { h: [0.55, 0.1, 0.75] }, fL: [0.06, 0.0, 0, 0, 0], fR: [-0.02, 0, 0.1, 0, 0] }],
      [0.47, { hip: [0, -0.015, 0.02], rot: [0.12, 0.0, 0], chest: [0.05, 0.05, 0], R: { h: [0.4, 0.9, 0.35], p: pd(Math.PI, -1.1), e: [0.8, 0.2, -0.4] }, L: { h: [0.7, -0.2, 0.0] }, fL: [0.07, 0, 0, 0, 0], fR: [-0.03, 0, 0.2, 0, 0] }],
      [0.53, { hip: [0, -0.025, 0.035], rot: [0.28, 0.25, 0], chest: [0.1, 0.25, 0], hl: 0.7, R: { h: [0.15, 0.45, 0.9], p: pd(0, -0.7), e: [0.8, 0, -0.4] }, L: { h: [0.75, -0.3, -0.25] }, fL: [0.075, 0, 0, 0, 0], fR: [-0.04, 0, 0.3, 0, 0] }],
      [0.64, { hip: [0, -0.028, 0.035], rot: [0.32, 0.3, 0], chest: [0.12, 0.3, 0], hl: 0.7, R: { h: [0.0, -0.3, 0.92], p: pd(0.1, 0.5), e: [0.8, -0.3, -0.4] }, L: { h: [0.75, -0.4, -0.3] }, fL: [0.075, 0, 0, 0, 0], fR: [-0.04, 0, 0.3, 0, 0] }],
      [0.8, { hip: [0, -0.01, 0.01], rot: [0.1, 0.1, 0], R: { h: [0.6, -0.35, 0.6], p: pd(0.3, 1.2) }, L: { h: [0.6, -0.4, 0.4] }, fL: [0.04, 0, 0, 0, 0], fR: [-0.02, 0, 0.05, 0, 0] }],
      [0.92, deepMerge(hang, { L: { h: [0.6, -0.4, 0.5] }, fL: [0.01, 0, 0, 0, 0] })],
    ]);
    return {
      idle: (u) => { const b = breathe(u), s = Math.sin(TAU * u); return deepMerge(deepMerge(B, hang), { hip: b.hip, spine: b.spine, chest: b.chest, head: [0, 0.1 * s, 0], R: { p: [h.restP[0] + 0.12 * s, h.restP[1], h.restP[2] + 0.12 * Math.cos(TAU * u)] }, L: { h: [0.7, -0.6, 0.3] } }); },
      walk: (u) => { const w = walkCycle(h, u, { stride: 1.3 }); return deepMerge(deepMerge(B, hang), { ...w, R: { h: [h.restH.R[0], h.restH.R[1], h.restH.R[2] + 0.15 * w.swing], p: [h.restP[0], h.restP[1], h.restP[2] + 0.4 * Math.cos(TAU * u - 0.6)] }, L: { h: [0.7, -0.55, 0.25 - 0.65 * w.swing] } }); },
      attack: atk,
      death: deathPose(h, B),
      extras: { stone: { from: 0.53, to: 0.66 } },
    };
  },
};

// ---------------------------------------------------------------- procedural extras (single vertex-coloured meshes)
function coloured(geom, hex) { const c = new THREE.Color(hex), n = geom.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[3 * i] = c.r; a[3 * i + 1] = c.g; a[3 * i + 2] = c.b; } geom.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geom.toNonIndexed ? (geom.index ? geom.toNonIndexed() : geom) : geom; }
function mergeG(list) {
  const parts = list.map(g => { const x = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k); return x; });
  let n = 0; parts.forEach(p => n += p.attributes.position.count);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const p of parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}
const MAT = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
function extraMesh(name, geom) { const m = new THREE.Mesh(geom, MAT()); m.name = name; m.userData.roleExtra = true; m.frustumCulled = false; return m; }
// arrow along +Y from the nock (y=0) to the tip (y=len)
function arrowGeom(len) {
  const r = 0.009;
  const shaft = coloured(new THREE.CylinderGeometry(r, r, len * 0.86, 6).translate(0, len * 0.43, 0), 0x8a6a3e);
  const tip = coloured(new THREE.ConeGeometry(r * 2.6, len * 0.14, 6).translate(0, len * 0.93, 0), 0x4a4a4e);
  const fl1 = coloured(new THREE.BoxGeometry(0.03, len * 0.16, 0.002).translate(0, len * 0.1, 0), 0xd8d0c0);
  const fl2 = coloured(new THREE.BoxGeometry(0.002, len * 0.16, 0.03).translate(0, len * 0.1, 0), 0xb03a2a);
  return mergeG([shaft, tip, fl1, fl2]);
}
const unitCyl = (r, hex) => coloured(new THREE.CylinderGeometry(r, r, 1, 5).translate(0, 0.5, 0), hex);
function berriesGeom() {
  const s = (x, y, z, r, c) => coloured(new THREE.SphereGeometry(r, 6, 4).translate(x, y, z), c);
  return mergeG([s(0, 0, 0, 0.028, 0xc0203a), s(0.03, 0.01, 0.008, 0.024, 0x8a1f6e), s(-0.02, 0.02, -0.012, 0.022, 0xd8303a), s(0.008, 0.035, 0.012, 0.02, 0xb01a40), coloured(new THREE.BoxGeometry(0.05, 0.006, 0.026).translate(0.01, 0.05, 0), 0x3f8a2a)]);
}
const UPY = V(0, 1, 0);
const segT = (a, b) => { const d = b.clone().sub(a), l = Math.max(1e-4, d.length()); return { p: a.toArray(), q: new THREE.Quaternion().setFromUnitVectors(UPY, d.multiplyScalar(1 / l)), s: [1, l, 1] }; };

// ---------------------------------------------------------------- entry
// ctx: { joints, role, landmarks, root }. Returns AnimationClip[] (userData.spec = {frames,duration,loop}) or null for unknown roles.
export function makeRoleClips(ctx) {
  const id = resolveRole(ctx.role) || resolveRole(ctx.landmarks && ctx.landmarks.role);
  if (!id) return null;
  const rig = new Rig(ctx.joints, ctx.landmarks || {});
  if (ctx.root) { let sk = null; ctx.root.traverse(o => { if (!sk && o.isSkinnedMesh) sk = o; }); if (sk) rig.setMesh(sk); }
  const h = helpers(rig), def = ROLES[id](h);
  const spec = deepMerge(SPEC, def.spec || {});
  ctx.roleId = id; ctx.rigSolver = rig;
  const exFns = {}, add = (m) => { if (ctx.root) ctx.root.add(m); };
  // extras: built once, posed per key by extrasFn (all extras are keyed in every clip; hidden when unused)
  const E = def.extras || {};
  let arrowLen = 0.3;
  if (E.bow && rig.prop && rig.prop.tips) {
    const fullDraw = rig.solve(toP(h, def.attack(E.bow.fullDrawU ?? 0.37)));
    arrowLen = Math.max(0.22, fullDraw.W.L_hand.p.distanceTo(fullDraw.W.R_hand.p) + 0.08);
    add(extraMesh('xp_arrow', arrowGeom(arrowLen)));
    add(extraMesh('xp_string_lo', unitCyl(0.007, 0xf0e6cc)));
    add(extraMesh('xp_string_hi', unitCyl(0.007, 0xf0e6cc)));
  }
  if (E.berries) add(extraMesh('xp_berries', berriesGeom()));
  if (E.stone) add(extraMesh('xp_stone', coloured(new THREE.DodecahedronGeometry(0.03, 0), 0x8a8780)));
  const extrasFor = (clipName) => (u, sol) => {
    const out = {};
    if (E.bow && rig.prop && rig.prop.tips) {
      const lo = rig.propPoint(sol, rig.prop.tips[0]), hi = rig.propPoint(sol, rig.prop.tips[1]);
      const atk = clipName === 'attack', holding = atk && E.bow.hold(u), carried = atk && E.bow.carried(u);
      const lh = sol.W.L_hand.p.clone();
      const nock = holding ? lh : lo.clone().lerp(hi, 0.5);
      Object.assign(out, { xp_string_lo: segT(lo, nock), xp_string_hi: segT(nock, hi) });
      const grip = sol.W.R_hand.p.clone();
      if (holding) { const t = segT(nock, grip); out.xp_arrow = { p: nock.toArray(), q: t.q, s: [1, 1, 1], visible: true }; }
      else if (carried) { const up = V(0, 1, 0.2).normalize().applyQuaternion(sol.W.chest.q); out.xp_arrow = { p: lh.clone().addScaledVector(up, -arrowLen * 0.45).toArray(), q: new THREE.Quaternion().setFromUnitVectors(UPY, up), s: [1, 1, 1], visible: true }; }
      else out.xp_arrow = { p: grip.toArray(), q: new THREE.Quaternion(), s: [1, 1, 1], visible: false };
    }
    if (E.stone && rig.prop) { // released sling stone flying forward out of the pouch
      const vis = clipName === 'attack' && u >= E.stone.from && u < E.stone.to, t = (u - E.stone.from) / (E.stone.to - E.stone.from);
      const pouch = rig.propPoint(sol, rig.prop.a);
      out.xp_stone = { p: (vis ? pouch.clone().add(V(0, 0.08 * t, 0.08 + 0.16 * t)) : pouch).toArray(), q: new THREE.Quaternion(), s: [1, 1, 1], visible: vis };
    }
    if (E.berries) {
      const W = sol.W.L_hand, vis = clipName === 'attack' && E.berries.visible(u);
      out.xp_berries = { p: W.p.clone().add(V(0, -0.012, 0.012).applyQuaternion(W.q)).toArray(), q: W.q.clone(), s: [1, 1, 1], visible: vis };
    }
    return out;
  };
  const clips = [];
  for (const name of ['idle', 'walk', 'attack', 'death']) {
    const f = def[name]; if (!f) continue;
    clips.push(buildClip(name, spec[name], rig, (u) => toP(h, f(u)), extrasFor(name)));
  }
  return clips;
}
// harness/debug access
export { helpers as _helpers, toP as _toP, ROLES as _ROLES, SPEC as ROLE_SPEC };
