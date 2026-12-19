// Pure pose sampler for the character rig. No DOM. phase is normalized (wraps every clip cycle).
// Output is in GLOBAL coordinates; rig.js solves limbs with IK and writes SVG transforms.
import { WEAPONS } from './models.js';

export const TAU = Math.PI * 2;
export const BASE_ROOT_Y = 4;   // hips sit a little low so knees keep a soft bend
export const FOOT_Y = 331;      // ankle height when grounded (boot bottom is at 350)
export const FOOT_X = 44;       // neutral ankle distance from centre (legs slightly outward)
const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];

export const wrap = (p) => p - Math.floor(p);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// Cosine-eased keyframes over [0,1]. keys: [[t, [v0..vn]], ...], first t=0, last t=1 equal to first.
function keyed(keys, p) {
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (p >= t0 && p <= t1) {
      const u = (p - t0) / (t1 - t0);
      const e = (1 - Math.cos(Math.PI * u)) / 2;
      return v0.map((a, k) => a + (v1[k] - a) * e);
    }
  }
  return keys[keys.length - 1][1].slice();
}

// Smooth 0..1..0 window between a and b, zero outside.
const bump = (p, a, b) => (p <= a || p >= b ? 0 : Math.sin((Math.PI * (p - a)) / (b - a)));

// Attack vectors: [leftHandDx, leftHandDy, rightHandDx, rightHandDy, weaponDeg, torsoDeg, rootDx, rootDy].
// Anticipation -> strike -> follow-through -> recovery; first and last keys identical (seamless loop).
// Amplitudes are bounded so every weapon tip stays inside the wide attack frame (see check.mjs).
const ATTACK = {
  thrust: [
    [0, Z8], [0.22, [10, -18, 4, 2, 6, 2, 2, 0]], [0.42, [-22, -4, -4, 2, -14, -3, -4, 2]],
    [0.6, [-18, -2, -3, 2, -10, -2, -3, 1]], [0.82, Z8], [1, Z8],
  ],
  slash: [
    [0, Z8], [0.22, [50, -30, 6, -6, 40, 4, 2, 0]], [0.42, [50, 20, -8, 4, -112, -5, -3, 2]],
    [0.6, [50, 26, -10, 6, -116, -6, -4, 2]], [0.66, [50, 20, -8, 4, -60, -4, -2, 1]],
    [0.74, [40, 14, -4, 4, -30, -2, -1, 1]], [0.82, Z8], [1, Z8],
  ],
  overhead: [
    [0, Z8], [0.25, [-4, -60, 6, -60, -50, -3, 0, -3]], [0.45, [0, 10, 10, 16, 2, 4, 0, 5]],
    [0.62, [-2, 8, 8, 12, -4, 3, 0, 3]], [0.82, Z8], [1, Z8],
  ],
  recoil: [
    [0, Z8], [0.2, [-10, -18, -14, -12, -6, 0, -2, 0]], [0.38, [-10, -18, -14, -12, -6, 1, -2, 0]],
    [0.42, [-3, -26, -9, -22, -12, 2, -3, -1]], [0.58, [-6, -18, -12, -16, -6, 1, -2, 0]], [0.82, Z8], [1, Z8],
  ],
  strike: [
    [0, Z8], [0.22, [-10, -8, 0, 0, 14, 2, 2, 0]], [0.45, [-36, 14, 0, 0, -20, -3, -4, 2]],
    [0.62, [-32, 10, 0, 0, -14, -2, -3, 1]], [0.82, Z8], [1, Z8],
  ],
};
// Contact effect window per attack style, kept small and close to the weapon tip.
const HIT = {
  thrust: { kind: 'flash', a: 0.38, b: 0.5 },
  slash: { kind: 'slash', a: 0.36, b: 0.52 },
  overhead: { kind: 'ring', a: 0.42, b: 0.6 },
  recoil: { kind: 'flash', a: 0.4, b: 0.48 },
  strike: { kind: 'burst', a: 0.42, b: 0.56 },
};

// Gait parameters. S = foot stride, H = foot lift, sway = weight shift, bob = hip dip at mid-stance,
// torso = counter-twist, armX = arm swing (opposed to legs).
const GAIT = {
  walk: { S: 3, H: 10, sway: 3, bob: 3, torso: -1.0, armX: 3 },
  run: { S: 7, H: 18, sway: 5, bob: 5, torso: -2.0, armX: 8 },
};

function gait(p, cfg) {
  const feet = {};
  const dust = [0, 0];
  for (const [side, sgn, off] of [['L', -1, 0], ['R', 1, 0.5]]) {
    const u = wrap(p + off);
    const base = sgn * FOOT_X;
    let x;
    let y = FOOT_Y;
    if (u < 0.5) {
      x = base + cfg.S * Math.cos(Math.PI * 2 * u);
    } else {
      const v = 2 * (u - 0.5);
      x = base - cfg.S * Math.cos(Math.PI * v);
      y = FOOT_Y - cfg.H * Math.sin(Math.PI * v);
    }
    feet[side] = [x, y];
    // contact dust at heel strike (u=0) and toe-off (u=0.5)
    const edge = Math.min(u, Math.abs(u - 0.5), 1 - u);
    dust[side === 'L' ? 0 : 1] = clamp(1 - edge / 0.08);
  }
  const s = Math.sin(TAU * p);
  const c = Math.cos(TAU * p);
  return {
    feet,
    dust,
    root: [-cfg.sway * s, BASE_ROOT_Y + (cfg.bob * (1 - Math.cos(2 * TAU * p))) / 2],
    torso: cfg.torso * s,
    head: -0.4 * s,
    d: [cfg.armX * s, -0.2 * cfg.armX * Math.abs(c), -cfg.armX * s, 0, 0.5 * cfg.armX * s, 0, 0, 0],
  };
}

export function samplePose(clipId, phase, model) {
  const p = wrap(phase);
  const s = Math.sin(TAU * p);
  const c = Math.cos(TAU * p);
  const breathe = (1 - c) / 2;
  let root = [0, BASE_ROOT_Y];
  let torso = 0;
  let head = 0;
  let feet = { L: [-FOOT_X - 1, FOOT_Y], R: [FOOT_X, FOOT_Y] };
  let d = Z8.slice();
  let blink = 1;
  const fx = { dust: [0, 0], speed: 0, hit: { kind: null, value: 0 }, outfit: 0 };

  switch (clipId) {
    case 'idle': {
      root = [1.5 * s, BASE_ROOT_Y - 0.9 * breathe];
      torso = -0.5 * s - 0.4 * breathe;
      head = 0.5 * Math.sin(TAU * p + 1.0);
      d = [0.6 * s, -0.8 * breathe, -0.6 * s, -0.8 * breathe, 1.0 * s, 0, 0, 0];
      blink = 1 - 0.9 * bump(p, 0.62, 0.68);
      break;
    }
    case 'walk':
    case 'run': {
      const g = gait(p, GAIT[clipId]);
      feet = g.feet;
      fx.dust = g.dust;
      root = g.root;
      torso = g.torso;
      head = g.head;
      d = g.d;
      fx.speed = clipId === 'run' ? 1 : 0;
      break;
    }
    case 'attack': {
      const style = WEAPONS[model.weapon].style;
      d = keyed(ATTACK[style], p);
      torso = d[5];
      root = [d[6], BASE_ROOT_Y + d[7]];
      const h = HIT[style];
      fx.hit = { kind: h.kind, value: bump(p, h.a, h.b) };
      fx.outfit = fx.hit.value;
      break;
    }
    case 'guard': {
      // slow, low stance: hands drawn in to the chest, weight rocks gently, weapon tilts across the body
      const g = 0.5 - 0.5 * Math.cos(TAU * p);
      root = [2.5 * s, BASE_ROOT_Y + 5 + 1.2 * breathe];
      torso = 1.2 * s;
      head = -1.5 * s;
      d = [12 + 2 * s, -24 + 2 * s, -10 - 2 * s, -22 + 2 * s, -6 + 6 * g, 1 * s, 0, 0];
      break;
    }
    case 'victory': {
      // arms sweep up and out, hold, then flourish with a double bounce
      const raise = keyed([[0, Z8], [0.35, [4, -66, 8, -66, -20, 0, 0, 0]], [0.8, [2, -70, 10, -70, -24, 0, 0, 0]], [1, Z8]], p);
      const bounce = 3 * Math.sin(2 * TAU * p);
      root = [0, BASE_ROOT_Y - Math.max(0, bounce)];
      torso = 1.5 * s;
      head = 2 * s;
      d = [raise[0], raise[1] - Math.abs(bounce), raise[2], raise[3] - Math.abs(bounce), raise[4], 0, 0, 0];
      break;
    }
    default:
      throw new Error('motion.js: unknown clip ' + clipId);
  }

  const rest = model.rest;
  const ro = [root[0], root[1] - BASE_ROOT_Y];
  return {
    root: { x: root[0], y: root[1] },
    torso,
    head,
    feet,
    // right-hand values are offsets from rest; two-handed models attach the hand to the weapon in rig.js
    hands: {
      L: [rest.handL[0] + d[0] + ro[0], rest.handL[1] + d[1] + ro[1]],
      R: [rest.handR[0] + d[2] + ro[0], rest.handR[1] + d[3] + ro[1]],
    },
    weapon: { L: rest.weaponAngle + d[4] },
    shield: model.offhand ? model.offhand.angle : 0,
    fx,
    blink,
  };
}
