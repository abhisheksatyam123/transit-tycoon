// Shared articulated SVG rig for the character studio.
// createRig(svgElement, modelId) -> { pose(clipId, phase), setBones(bool) }
// Limbs are solved with two-bone IK in global coordinates (targets come from motion.js).
import { MODELS, CLIPS, WEAPONS } from './models.js';
import { samplePose } from './motion.js';
import { head } from './heads.js';
import { outfit } from './outfits.js';

export { MODELS, CLIPS, WEAPONS };

const DEG = Math.PI / 180;
const T = (x, y) => [1, 0, 0, 1, x, y];
const R = (a) => [Math.cos(a * DEG), Math.sin(a * DEG), -Math.sin(a * DEG), Math.cos(a * DEG), 0, 0];
const MIRROR_X = [-1, 0, 0, 1, 0, 0];
// mul(A, B) applies B first, then A. Matrices are [a, b, c, d, e, f] like SVG matrix().
const mul = (A, B) => [
  A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
  A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
  A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
];
const ap = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
// Absolute angle of a limb direction: rotate(a) maps the down vector (0,1) to (-sin a, cos a).
const angOf = (vx, vy) => Math.atan2(-vx, vy) / DEG;
const fmt = (M) => 'matrix(' + M.map((v) => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(4))).join(' ') + ')';
const f1 = (n) => n.toFixed(1);

// Two-bone IK. pole selects which side the joint bends toward. Returns joint, clamped end and absolute angles.
export function twoBone(o, t, L1, L2, pole, bend) {
  const dx = t[0] - o[0];
  const dy = t[1] - o[1];
  const len = Math.hypot(dx, dy);
  const ux = len > 1e-6 ? dx / len : 0;
  const uy = len > 1e-6 ? dy / len : 1;
  const d = Math.min(L1 + L2 - 1e-3, Math.max(Math.abs(L1 - L2) + 1e-3, len));
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const c1 = [o[0] + L1 * (cosA * ux - sinA * uy), o[1] + L1 * (cosA * uy + sinA * ux)];
  const c2 = [o[0] + L1 * (cosA * ux + sinA * uy), o[1] + L1 * (cosA * uy - sinA * ux)];
  // bend side is chosen by which side of the root->target line the pole lies on (stable, no flips)
  const side = bend === undefined ? ux * (pole[1] - o[1]) - uy * (pole[0] - o[0]) : bend;
  const mid = side >= 0 ? c1 : c2;
  const end = [o[0] + d * ux, o[1] + d * uy];
  return {
    mid,
    end,
    aU: angOf(mid[0] - o[0], mid[1] - o[1]),
    aF: angOf(end[0] - mid[0], end[1] - mid[1]),
  };
}

// Elbow pole: tucked toward the torso normally; two-handed models push it outside the shoulder so
// the elbows stay at the sides and the forearms come in to the weapon instead of crossing the chest.
function armPole(model, sh, sgn) {
  return model.twoHanded ? [sh[0] + sgn * 70, sh[1] + 32] : [sh[0] - sgn * 20, sh[1] + 40];
}
// Two-handed arms bend with a fixed side (outward) so the elbow solution never flips during the clip.
function armBend(model, sgn) {
  return model.twoHanded ? -sgn : undefined;
}

// Solve every bone matrix for a model/clip/phase. Pure: no DOM.
export function solveRig(model, clipId, phase) {
  const pose = samplePose(clipId, phase, model);
  const rootM = T(pose.root.x, pose.root.y);
  const torsoM = mul(mul(rootM, T(0, 110)), R(pose.torso));
  const headM = mul(mul(torsoM, T(0, -46)), R(pose.head));
  const M = { head: headM, torso: torsoM };
  const J = { neck: ap(torsoM, 0, 0), head: ap(headM, 0, 0) };
  const wpn = WEAPONS[model.weapon];

  for (const side of ['L', 'R']) {
    const sgn = side === 'L' ? -1 : 1;
    const hip = ap(torsoM, sgn * 22, 98);
    // knees: mild outward pole so legs stay near vertical with a soft bend
    const leg = twoBone(hip, pose.feet[side], 63, 60, [hip[0] + sgn * 16, hip[1] + 40]);
    const thigh = mul(T(hip[0], hip[1]), R(leg.aU));
    let shin = mul(T(leg.mid[0], leg.mid[1]), R(leg.aF));
    if (side === 'L') shin = mul(shin, MIRROR_X); // left foot is the mirrored shin art (C2)
    M['thigh' + side] = thigh;
    M['shin' + side] = shin;
    J['hip' + side] = hip;
    J['knee' + side] = leg.mid;
    J['ankle' + side] = leg.end;

    if (side === 'L') {
      // left hand holds the weapon; elbow tucked toward the body
      const sh = ap(torsoM, sgn * 39, 20);
      const arm = twoBone(sh, pose.hands.L, 53, 48, armPole(model, sh, sgn), armBend(model, sgn));
      M.upperL = mul(T(sh[0], sh[1]), R(arm.aU));
      M.foreL = mul(T(arm.mid[0], arm.mid[1]), R(arm.aF));
      M.handL = mul(T(arm.end[0], arm.end[1]), R(arm.aF));
      J.shoulderL = sh; J.elbowL = arm.mid; J.handL = arm.end;
      M.weapon = mul(T(arm.end[0], arm.end[1]), R(pose.weapon.L));
      J.grip = arm.end;
    } else {
      const sh = ap(torsoM, sgn * 39, 20);
      let target = pose.hands.R;
      if (model.twoHanded) {
        // second hand stays on the weapon at its hold point (grip moves with the first hand)
        // hold point slides from wpn.hold toward the grip until the shoulder can reach it (keeps the hand on the weapon)
        // continuous hold: keep the natural hold point when reachable, else the nearest point on the
        // shaft that lies on the arm's reach circle (no discrete jumps as the weapon moves)
        const yHold = wpn.hold;
        const lo = Math.max(wpn.tip + 20, yHold - 80);
        const hi = Math.min(wpn.butt - 10, yHold + 80);
        const G = ap(M.weapon, 0, 0);
        const u = [M.weapon[2], M.weapon[3]];           // unit shaft direction (+y in weapon frame)
        const v = [G[0] - sh[0], G[1] - sh[1]];
        const REACH = 99;
        const clampY = (y) => Math.min(hi, Math.max(lo, y));
        const vu = v[0] * u[0] + v[1] * u[1];
        const disc = vu * vu - (v[0] * v[0] + v[1] * v[1] - REACH * REACH);
        let y = yHold;
        const dHold = Math.hypot(v[0] + yHold * u[0], v[1] + yHold * u[1]);
        if (dHold > REACH) {
          if (disc >= 0) {
            const r1 = -vu - Math.sqrt(disc), r2 = -vu + Math.sqrt(disc);
            y = Math.abs(r1 - yHold) <= Math.abs(r2 - yHold) ? r1 : r2;
          } else {
            y = -vu;
          }
        }
        target = ap(M.weapon, 0, clampY(y));
      }
      const arm = twoBone(sh, target, 53, 48, armPole(model, sh, sgn), armBend(model, sgn));
      M.upperR = mul(T(sh[0], sh[1]), R(arm.aU));
      M.foreR = mul(T(arm.mid[0], arm.mid[1]), R(arm.aF));
      M.handR = mul(T(arm.end[0], arm.end[1]), R(arm.aF));
      J.shoulderR = sh; J.elbowR = arm.mid; J.handR = arm.end;
    }
  }
  M.shield = mul(T(J.handR[0], J.handR[1]), R(pose.shield));
  M.outfitFx = M.weapon; // outfit fx sits in the grip frame
  return { pose, M, joints: J, weapon: wpn };
}

let instance = 0;
const SVGNS = 'http://www.w3.org/2000/svg';

export function createRig(svg, modelId) {
  const model = MODELS.find((m) => m.id === modelId);
  if (!model) throw new Error('rig.js: unknown model "' + modelId + '"');
  instance += 1;
  const prefix = 'rig' + instance + '-' + model.id;
  const H = head(model.id, prefix + '-h');
  const O = outfit(model.id, prefix + '-o');
  const burstId = prefix + '-burst';

  const part = (name, body) => '<g data-part="' + name + '">' + body + '</g>';
  // Draw order (back to front): hair, back item, legs, torso, far arm, head, weapon, both hands, shield, outfit fx.
  const markup = [
    '<defs>' + (H.defs || '') + (O.defs || '') +
      '<radialGradient id="' + burstId + '"><stop offset="0" stop-color="#ffffff"/>' +
      '<stop offset="0.5" stop-color="#7ff7ff"/><stop offset="1" stop-color="#7ff7ff" stop-opacity="0"/></radialGradient></defs>',
    part('headBack', H.back),
    part('back', O.back),
    part('thighL', O.thigh), part('shinL', O.shin),
    part('thighR', O.thigh), part('shinR', O.shin),
    part('torso', O.torso),
    part('upperR', O.upperArm), part('foreR', O.forearm),
    part('headFront', H.front),
    part('weapon', O.weapon),
    part('upperL', O.upperArm), part('foreL', O.forearm),
    part('handL', O.hand), part('handR', O.hand),
    part('shield', model.offhand ? O.offhand : ''),
    part('outfitFx', O.fx),
    '<g data-part="fx">' +
      '<ellipse data-fx="dustL" rx="22" ry="6" fill="#e9dcc2" opacity="0" display="none"/>' +
      '<ellipse data-fx="dustR" rx="22" ry="6" fill="#e9dcc2" opacity="0" display="none"/>' +
      '<ellipse data-fx="ring" cx="0" cy="350" rx="40" ry="10" fill="none" stroke="#322737" stroke-width="2.4" opacity="0" display="none"/>' +
      '<g data-fx="hit" opacity="0" display="none"><circle r="9" fill="url(#' + burstId + ')"/>' +
      '<path d="M-7,0 L0,-12 L7,0 L0,12 Z" fill="#ffffff" stroke="#3ef0ff" stroke-width="1"/></g>' +
      '<path data-fx="speed" d="M-150,120 L-112,120 M112,120 L150,120 M-140,150 L-108,150 M108,150 L140,150" stroke="#322737" stroke-width="2" fill="none" opacity="0" display="none"/>' +
      '</g>',
    '<g data-part="overlay" style="display: none;">' +
      '<path data-overlay="bones" d="" fill="none" stroke="#ff4fa3" stroke-width="2" stroke-linecap="round"/>' +
      '<g data-overlay="sockets"></g></g>',
  ].join('');

  svg.innerHTML = markup;
  // Wrap each [data-eyes] group in a carrier so blink scaling never overrides an authored transform.
  svg.querySelectorAll('[data-eyes]').forEach((el) => {
    const g = svg.ownerDocument.createElementNS(SVGNS, 'g');
    g.setAttribute('data-blink', '');
    el.parentNode.insertBefore(g, el);
    g.appendChild(el);
  });

  const part$ = (name) => svg.querySelector('[data-part="' + name + '"]');
  const fx$ = (k) => svg.querySelector('[data-fx="' + k + '"]');
  const blinkEl = svg.querySelector('[data-blink]');
  const bonesPath = svg.querySelector('[data-overlay="bones"]');
  const socketsG = svg.querySelector('[data-overlay="sockets"]');
  const overlay = part$('overlay');
  const outfitFxEl = part$('outfitFx');
  const hitG = fx$('hit');
  const ringEl = fx$('ring');
  const dustL = fx$('dustL');
  const dustR = fx$('dustR');
  const speedEl = fx$('speed');
  let bones = false;
  let last = null;

  const setMat = (name, M) => { const el = part$(name); if (el) el.setAttribute('transform', fmt(M)); };
  // Zero opacity also hides the element from layout (display none) so invisible FX never render.
  const setFx = (el, v) => {
    if (!el) return;
    if (v > 0.001) { el.setAttribute('display', 'inline'); el.setAttribute('opacity', v.toFixed(3)); }
    else { el.setAttribute('display', 'none'); el.setAttribute('opacity', '0'); }
  };

  function drawOverlay(state) {
    const j = state.joints;
    const seg = (a, b) => 'M' + f1(a[0]) + ',' + f1(a[1]) + 'L' + f1(b[0]) + ',' + f1(b[1]);
    bonesPath.setAttribute('d', [
      seg(j.neck, j.head), seg(j.neck, j.hipL), seg(j.neck, j.hipR), seg(j.hipL, j.hipR),
      seg(j.shoulderL, j.elbowL), seg(j.elbowL, j.handL), seg(j.shoulderR, j.elbowR), seg(j.elbowR, j.handR),
      seg(j.hipL, j.kneeL), seg(j.kneeL, j.ankleL), seg(j.hipR, j.kneeR), seg(j.kneeR, j.ankleR),
    ].join(' '));
    const mats = { handL: state.M.handL, handR: state.M.handR, head: state.M.head, torso: state.M.torso, weapon: state.M.weapon };
    socketsG.innerHTML = Object.keys(model.sockets).map((name) => {
      const cfg = model.sockets[name];
      const p = ap(mats[cfg.bone], cfg.x, cfg.y);
      return '<circle cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="5" fill="none" stroke="#ffd34d" stroke-width="2"><title>' + name + '</title></circle>';
    }).join('');
  }

  function clearOverlay() {
    bonesPath.setAttribute('d', '');
    socketsG.innerHTML = '';
  }

  function applyFx(state) {
    const pose = state.pose;
    const hit = pose.fx.hit;
    const v = hit.value;
    if (dustL) { dustL.setAttribute('cx', f1(pose.feet.L[0])); dustL.setAttribute('cy', '350'); }
    if (dustR) { dustR.setAttribute('cx', f1(pose.feet.R[0])); dustR.setAttribute('cy', '350'); }
    setFx(dustL, pose.fx.dust[0] * 0.55);
    setFx(dustR, pose.fx.dust[1] * 0.55);
    if (ringEl) ringEl.setAttribute('rx', f1(30 + 70 * v));
    setFx(ringEl, hit.kind === 'ring' ? v : 0);
    setFx(speedEl, pose.fx.speed * 0.6);
    // small contact flash sits within 15 units of the weapon tip
    if (hitG) {
      const tip = ap(state.M.weapon, 0, state.weapon.tip);
      hitG.setAttribute('transform', 'translate(' + f1(tip[0]) + ' ' + f1(tip[1]) + ') scale(' + (0.6 + 0.4 * v).toFixed(3) + ')');
      setFx(hitG, hit.kind === 'flash' || hit.kind === 'burst' ? v : 0);
    }
    // outfit glow only during the strike window
    setFx(outfitFxEl, pose.fx.outfit);
  }

  function apply(state) {
    const M = state.M;
    setMat('headBack', M.head);
    setMat('headFront', M.head);
    setMat('back', M.torso);
    setMat('torso', M.torso);
    setMat('thighL', M.thighL); setMat('shinL', M.shinL);
    setMat('thighR', M.thighR); setMat('shinR', M.shinR);
    setMat('upperR', M.upperR); setMat('foreR', M.foreR); setMat('handR', M.handR);
    setMat('upperL', M.upperL); setMat('foreL', M.foreL); setMat('handL', M.handL);
    setMat('weapon', M.weapon);
    setMat('outfitFx', M.outfitFx);
    setMat('shield', M.shield);
    if (blinkEl) {
      const k = state.pose.blink.toFixed(3);
      blinkEl.setAttribute('transform', 'translate(0 10) scale(1 ' + k + ') translate(0 -10)');
    }
    applyFx(state);
    if (bones) drawOverlay(state);
  }

  return {
    pose(clipId, phase) {
      last = solveRig(model, clipId, phase);
      apply(last);
    },
    setBones(on) {
      bones = !!on;
      if (overlay) overlay.style.display = bones ? '' : 'none';
      if (bones) { if (last) drawOverlay(last); }
      else clearOverlay();
    },
  };
}
