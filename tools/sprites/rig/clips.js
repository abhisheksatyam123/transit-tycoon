// clips.js - procedural AnimationClips for the auto-rigged humanoid (names match game poses idle/walk/attack/death).
// Convention (rig from autorig.js): bone local rotation about X: negative = forward (+Z is the knight's front),
// about Z: positive = toward +X (character's left), negative = outward on the right side.
import * as THREE from 'three';
import { makeRoleClips } from './roles.js';

const TAU = Math.PI * 2;
const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
// piecewise smooth interpolation over [[u,v],...] with u ascending
function keyed(pts, u) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [u0, v0] = pts[i], [u1, v1] = pts[i + 1];
    if (u <= u1) return v0 + (v1 - v0) * smooth(clamp01((u - u0) / (u1 - u0)));
  }
  return pts[pts.length - 1][1];
}
const ease = (t) => t * t; // ease-in

// Each pose fn: (u in [0,1], duration) -> { boneName: [rx, ry, rz], hips: [x,y,z] (position offset) }
const POSES = {
  idle(u) {
    const b = Math.sin(TAU * u);
    return {
      hips: [0, 0.006 * b, 0],
      spine: [0.02 * b, 0, 0], chest: [0.03 * b, 0, 0], neck: [-0.02 * b, 0, 0], head: [0, 0.03 * Math.sin(TAU * u + 0.6), 0],
      R_upperArm: [-0.6, 0, -0.35], R_foreArm: [-0.3, 0, 0], R_hand: [0, 0, 0],
      L_upperArm: [-0.2, 0, 0.2], L_foreArm: [-0.8, 0, 0],
    };
  },
  walk(u) {
    const s = Math.sin(TAU * u), c2 = Math.cos(2 * TAU * u);
    const ph = TAU * u;
    return {
      hips: [0, 0.012 * (1 - c2) * 0.5, 0], // dips at footfall
      spine: [0.03, 0.05 * Math.sin(ph), 0], chest: [0.02, -0.04 * Math.sin(ph), 0],
      L_thigh: [-0.42 * s, 0, 0], R_thigh: [0.42 * s, 0, 0],
      L_shin: [0.3 * Math.max(0, -s), 0, 0], R_shin: [0.3 * Math.max(0, s), 0, 0],
      L_upperArm: [0.3 * s, 0, 0.15], L_foreArm: [-0.3, 0, 0],
      R_upperArm: [-0.5 - 0.12 * s, 0, -0.35], R_foreArm: [-0.3, 0, 0],
    };
  },
  attack(u) {
    // Bold overhead diagonal slash (rig convention: upper-arm rx>0 = arm raised back/over head; rx<0 = forward/down).
    // wind-up 0-0.3 (sword raised over head), hold 0.3-0.4, fast diagonal cut 0.4-0.52 (overhead -> down-across the body), recover to guard by 1.0.
    // upper arm: rx 3.0 = straight up over head (shoulder->elbow 0.18 + forearm 0.19 => hand ~1.0); cut continues forward 3.0 -> 5.4 (= -0.9, forward-down), recover to 5.68 (= -0.6 mod 2pi, loop-closed)
    const up = [[0, -0.6], [0.3, 3.0], [0.4, 3.0], [0.52, 5.4], [0.75, 5.6], [1, 5.68]];
    const across = [[0, -0.35], [0.3, -0.6], [0.4, -0.6], [0.52, 0.4], [0.75, 0.0], [1, -0.35]];
    const fore = [[0, -0.3], [0.3, -0.1], [0.4, -0.1], [0.52, -0.3], [1, -0.3]]; // blade kept straight in line with the arm
    const twist = [[0, 0], [0.3, 0.4], [0.45, -0.5], [0.7, -0.2], [1, 0]];
    const lean = [[0, 0], [0.3, -0.12], [0.45, 0.22], [1, 0]];
    return {
      spine: [keyed(lean, u), keyed(twist, u), 0],
      chest: [keyed(lean, u) * 0.5, keyed(twist, u) * 0.4, 0],
      neck: [0, 0, 0], head: [0, 0, 0],
      R_upperArm: [keyed(up, u), 0, keyed(across, u)], R_foreArm: [keyed(fore, u), 0, 0], R_hand: [0, 0, 0],
      L_upperArm: [-0.9, 0, 0.3], L_foreArm: [-1.2, 0, 0], // shield arm braced forward
      L_thigh: [-0.15, 0, 0], R_thigh: [0.1, 0, 0],
    };
  },
  death(u) {
    // S-facing collapse backwards over 0-0.7 (lean back from spine, hips drop + slide back, knees give), lies still 0.7-1.0 (no loop)
    const f = ease(clamp01(u / 0.7));
    return {
      hips: [0, 0, -0.06 * f], // no vertical hip drop: it would push the feet below the ground line
      spine: [-1.0 * f, 0, 0], chest: [-0.6 * f, 0, 0], neck: [-0.3 * f, 0, 0], head: [-0.25 * f, 0, 0], // torso rolls back toward horizontal
      L_thigh: [-0.6 * f, 0, 0], R_thigh: [-0.6 * f, 0, 0], L_shin: [0.2 * f, 0, 0], R_shin: [0.2 * f, 0, 0], // legs fold forward, knees give
      R_upperArm: [-0.6 + 0.9 * f, 0, -0.35], L_upperArm: [-0.2 + 0.9 * f, 0, 0.2],
    };
  },
};

export const CLIP_SPEC = {
  idle: { duration: 3.2, frames: 8, loop: true },
  walk: { duration: 1.0, frames: 8, loop: true },
  attack: { duration: 1.4, frames: 8, loop: true },
  death: { duration: 1.0, frames: 6, loop: false },
};

// Build a THREE.AnimationClip sampled at 30 keys/s. Loop clips return to their start exactly.
// T9b optional per-body tuning (landmarks.clipTuning): shoulders (rx) and thighs (rx) scaled per clip; undefined = unchanged.
// tune = { shoulder: { attack: 0.8, death: 0.8 }, thigh: { death: 0.7 } }
function tuned(name, p, tune) {
  if (!tune) return p;
  const out = { ...p }, sh = (tune.shoulder || {})[name], th = (tune.thigh || {})[name];
  if (sh !== undefined) for (const b of ['R_upperArm', 'L_upperArm']) if (out[b]) out[b] = [out[b][0] * sh, out[b][1], out[b][2]];
  if (th !== undefined) for (const b of ['L_thigh', 'R_thigh']) if (out[b]) out[b] = [out[b][0] * th, out[b][1], out[b][2]];
  return out;
}
export function makeClip(name, rest = [0, 0, 0], tune) {
  const spec = CLIP_SPEC[name], pose0 = POSES[name], pose = (u) => tuned(name, pose0(u), tune);
  const N = Math.round(spec.duration * 30);
  const times = [];
  const tracks = {};
  for (let k = 0; k <= N; k++) times.push(k / N * spec.duration);
  const sample = (fn, key) => { const out = []; for (let k = 0; k <= N; k++) { const p = fn(k / N); out.push(p[key]); } return out; };
  const names = new Set(); for (let k = 0; k <= N; k++) for (const b of Object.keys(pose(k / N))) names.add(b);
  const tr = [];
  for (const b of names) {
    if (b === 'hipsRot' || b === 'hips') continue;
    const frames = [];
    for (let k = 0; k <= N; k++) {
      const p = pose(k / N)[b] || [0, 0, 0];
      frames.push(new THREE.Quaternion().setFromEuler(new THREE.Euler(p[0], p[1], p[2], 'XYZ')));
    }
    const vals = []; frames.forEach(q => vals.push(q.x, q.y, q.z, q.w));
    tr.push(new THREE.QuaternionKeyframeTrack(b + '.quaternion', times, vals));
  }
  // hips: rotation (death only, via hipsRot) and position bob/offset
  const hr = []; const hp = [];
  for (let k = 0; k <= N; k++) {
    const p = pose(k / N);
    const r = p.hipsRot || [0, 0, 0];
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ'));
    hr.push(q.x, q.y, q.z, q.w);
    const o = p.hips || [0, 0, 0];
    hp.push(rest[0] + o[0], rest[1] + o[1], rest[2] + o[2]); // position tracks are absolute: add rest pose
  }
  if (name === 'death' || tr.length) {
    tr.push(new THREE.QuaternionKeyframeTrack('hips.quaternion', times, hr));
    tr.push(new THREE.VectorKeyframeTrack('hips.position', times, hp));
  }
  return new THREE.AnimationClip(name, spec.duration, tr);
}

// ctx (optional): { joints, role, landmarks, root } from rigscene.setupKnight. A known role (rig/roles.js) gets the
// role-specific IK clips (idle/walk/attack/death with their own frame counts); otherwise the legacy clips above.
export function makeClips(rest, tune, ctx) {
  if (ctx && ctx.role && ctx.joints) { const rc = makeRoleClips(ctx); if (rc) return rc; }
  return Object.keys(CLIP_SPEC).map(n => makeClip(n, rest, tune));
}
// frames/duration/loop per clip for the bake: role clips carry userData.spec, legacy clips use CLIP_SPEC durations and
// the legacy bake frame counts (idle 4, walk 8, attack 6, death 3).
const LEGACY_FRAMES = { idle: 4, walk: 8, attack: 6, death: 3 };
export function clipSpecFor(clips) {
  const out = {};
  for (const c of clips) {
    const s = c.userData && c.userData.spec;
    out[c.name] = s ? { ...s } : { frames: LEGACY_FRAMES[c.name] || 4, duration: c.duration, loop: CLIP_SPEC[c.name] ? CLIP_SPEC[c.name].loop : true };
  }
  return out;
}
