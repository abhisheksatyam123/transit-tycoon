// ik.js - world-space pose solver + clip builder for the 17-bone auto-rig (autorig.js).
// Rest rotations are identity, so the rest world frame is the character frame: +X = character left, +Y up, +Z front.
// A pose P is solved to local bone quaternions with two-bone IK (arms, legs), prop-axis aiming for the held prop,
// automatic hip drop (feet never over-reach) and optional mesh grounding (lowest skinned vertex at y = 0).
import * as THREE from 'three';
import { BONE_NAMES, PARENT, BONE_JOINT } from './autorig.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const EU = new THREE.Euler();
export const qE = (r, order = 'YXZ') => new THREE.Quaternion().setFromEuler(EU.set(r ? r[0] || 0 : 0, r ? r[1] || 0 : 0, r ? r[2] || 0 : 0, order));
const swing = (from, to) => new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
const inv = (q) => q.clone().invert();
const mul = (a, b) => a.clone().multiply(b);

// two-bone IK: shoulder/hip S, target T, lengths l1,l2, pole direction -> mid joint E, reached end Tr, err (unreached distance)
export function ik2(S, T, l1, l2, pole) {
  const d = T.clone().sub(S), dist = d.length(), dir = dist > 1e-9 ? d.multiplyScalar(1 / dist) : new THREE.Vector3(0, -1, 0);
  const reach = Math.min((l1 + l2) * 0.9995, Math.max(Math.abs(l1 - l2) + 1e-4, dist));
  const a = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), h = l1 * Math.sqrt(Math.max(0, 1 - a * a));
  let pp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir)));
  if (pp.lengthSq() < 1e-10) pp = new THREE.Vector3(0, 0, 1).sub(dir.clone().multiplyScalar(dir.z));
  pp.normalize();
  const E = S.clone().addScaledVector(dir, l1 * a).addScaledVector(pp, h);
  return { E, T: S.clone().addScaledVector(dir, reach), err: Math.max(0, dist - reach) };
}

export class Rig {
  constructor(J, landmarks = {}) {
    this.J = J; this.rest = {}; this.off = {};
    for (const b of BONE_NAMES) this.rest[b] = V(J[BONE_JOINT[b]]);
    for (const b of BONE_NAMES) this.off[b] = PARENT[b] ? this.rest[b].clone().sub(this.rest[PARENT[b]]) : this.rest[b].clone();
    this.S = {};
    for (const s of ['L', 'R']) {
      const sh = this.rest[s + '_upperArm'], el = this.rest[s + '_foreArm'], ha = this.rest[s + '_hand'];
      const hip = this.rest[s + '_thigh'], kn = this.rest[s + '_shin'], an = this.rest[s + '_foot'], to = V(J['to' + s] || [an.x, 0, an.z + 0.1]);
      const o = { sgn: s === 'R' ? -1 : 1, sh, el, ha, hip, kn, an, to, l1: el.distanceTo(sh), l2: ha.distanceTo(el), t1: kn.distanceTo(hip), t2: an.distanceTo(kn) };
      o.arm = o.l1 + o.l2; o.leg = o.t1 + o.t2; this.S[s] = o;
    }
    this.height = 1;
    // primary held prop: first capsule on a hand bone; axis a -> b (bottom -> top), grip = rest hand joint
    const p = (landmarks.props || []).find(q => q.type === 'capsule' && /_hand$/.test(q.bone || ''));
    this.prop = null;
    if (p) {
      const hand = p.bone[0], a = V(p.a), b = V(p.b), axis = b.clone().sub(a), len = axis.length(); axis.normalize();
      const grip = this.rest[hand + '_hand'], gripT = grip.clone().sub(a).dot(axis);
      const perpOf = (pt) => { const w = V(pt).sub(a); return w.sub(axis.clone().multiplyScalar(w.dot(axis))); };
      let sec = null;
      if (p.head) { const w = perpOf(p.head); if (w.length() > 0.01) sec = w.normalize(); }
      if (!sec && p.tips) { const w = grip.clone().sub(a); w.sub(axis.clone().multiplyScalar(w.dot(axis))); if (w.length() > 0.01) sec = w.normalize(); }
      this.prop = { name: p.name, hand, a, b, axis, len, gripT, sec, head: p.head ? V(p.head) : null, tips: p.tips ? p.tips.map(V) : null, raw: p };
    }
    this.mesh = null;
  }
  // optional mesh samples for grounding: SkinnedMesh with skinIndex/skinWeight in BONE_NAMES order
  setMesh(mesh, maxSamples = 2500) {
    const g = mesh.geometry, P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
    if (!SI || !SW) return;
    const n = P.count, step = Math.max(1, Math.floor(n / maxSamples)), s = [];
    for (let i = 0; i < n; i += step) s.push({ v: new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)), b: [SI.getX(i), SI.getY(i), SI.getZ(i), SI.getW(i)], w: [SW.getX(i), SW.getY(i), SW.getZ(i), SW.getW(i)] });
    this.mesh = s;
  }
  // skinned world positions of the sampled vertices for a solved pose
  skinned(sol, filter) {
    const out = [], t = new THREE.Vector3();
    for (const sm of this.mesh || []) {
      if (filter && !filter(sm)) continue;
      const p = new THREE.Vector3();
      for (let k = 0; k < 4; k++) { const w = sm.w[k]; if (!w) continue; const b = BONE_NAMES[sm.b[k]], W = sol.W[b]; t.copy(sm.v).sub(this.rest[b]).applyQuaternion(W.q).add(W.p); p.addScaledVector(t, w); }
      out.push(p);
    }
    return out;
  }
  minY(sol) { let m = Infinity; for (const p of this.skinned(sol)) m = Math.min(m, p.y); return m; }

  // ---- solve. P: { hips:{off,rot}, spine,chest,neck,head (local euler YXZ), headLevel (0..1: keep head upright, facing the hips yaw + headYaw),
  //   headYaw, legs:{L:{an,yaw,pitch,pole},R}, arms:{R:{hand,space:'chest'|'world',pole,prop,propSpace,sec,handRot}, L:{...,grip:[point in rest hand-of-prop space], gripW}},
  //   drop (default true), fk:{bone:euler} }
  solve(P) {
    const q = {}, W = {}, info = { armErr: {}, legErr: {}, drop: 0 };
    const hipsQ = qE(P.hips && P.hips.rot), hipsP = this.rest.hips.clone().add(V((P.hips && P.hips.off) || [0, 0, 0]));
    // auto hip drop so both ankle targets are reachable
    if (P.drop !== false && P.legs) {
      let dy = 0;
      for (const s of ['L', 'R']) {
        const L = P.legs[s]; if (!L) continue;
        const o = this.S[s], H = hipsP.clone().add(this.off[s + '_thigh'].clone().applyQuaternion(hipsQ)), A = V(L.an), m = o.leg * 0.985;
        const D = H.clone().sub(A), disc = D.y * D.y - D.lengthSq() + m * m;
        if (D.length() > m) dy = Math.max(dy, disc >= 0 ? D.y - Math.sqrt(disc) : D.y);
      }
      hipsP.y -= dy; info.drop = dy;
    }
    q.hips = hipsQ; W.hips = { p: hipsP, q: hipsQ };
    const fk = (b, r) => { const pa = W[PARENT[b]]; q[b] = r instanceof THREE.Quaternion ? r : qE(r); W[b] = { p: pa.p.clone().add(this.off[b].clone().applyQuaternion(pa.q)), q: mul(pa.q, q[b]) }; };
    const fkW = (b, wq) => { const pa = W[PARENT[b]]; q[b] = mul(inv(pa.q), wq); W[b] = { p: pa.p.clone().add(this.off[b].clone().applyQuaternion(pa.q)), q: wq.clone() }; };
    const F = P.fk || {};
    fk('spine', P.spine || F.spine); fk('chest', P.chest || F.chest); fk('neck', P.neck || F.neck);
    if (P.headLevel) {
      const yaw = new THREE.Euler().setFromQuaternion(W.hips.q, 'YXZ').y + (P.headYaw || 0);
      const up = qE([P.headPitch || 0, yaw, 0]);
      const plain = mul(W.neck.q, qE(P.head || F.head));
      fkW('head', plain.slerp(up, P.headLevel));
    } else fk('head', P.head || F.head);
    // legs
    for (const s of ['L', 'R']) {
      const L = P.legs && P.legs[s], o = this.S[s];
      if (!L) { fk(s + '_thigh', F[s + '_thigh']); fk(s + '_shin', F[s + '_shin']); fk(s + '_foot', F[s + '_foot']); continue; }
      const H = W.hips.p.clone().add(this.off[s + '_thigh'].clone().applyQuaternion(W.hips.q));
      const yaw = new THREE.Euler().setFromQuaternion(W.hips.q, 'YXZ').y + (L.yaw || 0);
      const pole = L.pole ? V(L.pole) : new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const r = ik2(H, V(L.an), o.t1, o.t2, pole); info.legErr[s] = r.err;
      const tq = mul(swing(this.off[s + '_shin'].clone().applyQuaternion(W.hips.q), r.E.clone().sub(H)), W.hips.q); fkW(s + '_thigh', tq);
      const sq = mul(swing(this.off[s + '_foot'].clone().applyQuaternion(tq), r.T.clone().sub(r.E)), tq); fkW(s + '_shin', sq);
      fkW(s + '_foot', qE([L.pitch || 0, (L.footYaw !== undefined ? L.footYaw : yaw), L.roll || 0]));
    }
    // arms: chest-space points/dirs follow the chest (rest chest frame -> current chest frame)
    const cq = W.chest.q, cp = W.chest.p, c0 = this.rest.chest;
    const pt = (a, space) => space === 'world' ? V(a) : V(a).sub(c0).applyQuaternion(cq).add(cp);
    const dr = (a, space) => space === 'world' ? V(a).normalize() : V(a).normalize().applyQuaternion(cq);
    const order = (P.arms && P.arms.L && P.arms.L.grip) ? ['R', 'L'] : ['L', 'R'];
    info.pts = {};
    for (const s of order) {
      const A = P.arms && P.arms[s], o = this.S[s];
      if (!A) { fk(s + '_upperArm', F[s + '_upperArm']); fk(s + '_foreArm', F[s + '_foreArm']); fk(s + '_hand', F[s + '_hand']); continue; }
      const Sh = cp.clone().add(this.off[s + '_upperArm'].clone().applyQuaternion(cq));
      let T = A.hand ? pt(A.hand, A.space) : null;
      if (A.handW && A.handWBlend) T = T ? T.lerp(V(A.handW), A.handWBlend) : V(A.handW); // world target (planted staff, etc.)
      let pivotDir = null;
      if (A.butt && A.buttBlend > 0 && this.prop && this.prop.hand === s) { // staff butt planted on the ground; hand stays near its body target, staff tilts
        const B = V(A.butt), dirB = T.clone().sub(B).normalize();
        T = T.clone().lerp(B.clone().addScaledVector(dirB, this.prop.gripT), A.buttBlend); pivotDir = dirB;
      }
      if (A.grip && this.prop && W[this.prop.hand + '_hand']) { // hold a point of the held prop (two-handed grip), blended by gripW
        const hW = W[this.prop.hand + '_hand'], g = V(A.grip).sub(this.rest[this.prop.hand + '_hand']).applyQuaternion(hW.q).add(hW.p);
        const w = A.gripW === undefined ? 1 : A.gripW; T = T ? T.lerp(g, w) : g;
      }
      const pole = A.pole ? dr(A.pole, A.poleSpace || A.space) : new THREE.Vector3(o.sgn, -0.5, -0.6).normalize().applyQuaternion(cq);
      const r = ik2(Sh, T, o.l1, o.l2, pole); info.armErr[s] = r.err;
      const uq = mul(swing(this.off[s + '_foreArm'].clone().applyQuaternion(cq), r.E.clone().sub(Sh)), cq); fkW(s + '_upperArm', uq);
      const fq = mul(swing(this.off[s + '_hand'].clone().applyQuaternion(uq), r.T.clone().sub(r.E)), uq); fkW(s + '_foreArm', fq);
      if (A.prop && this.prop && this.prop.hand === s) {
        const want = dr(A.prop, A.propSpace || A.space);
        if (A.propW && A.propWBlend) want.lerp(V(A.propW).normalize(), A.propWBlend).normalize();
        if (pivotDir) want.lerp(pivotDir, A.buttBlend).normalize();
        if (A.floor !== false && !(A.propWBlend >= 1) && !(A.buttBlend >= 1)) { // keep both prop ends above the ground (no club/spear through the floor)
          const g = W[s + '_foreArm'].p.clone().add(this.off[s + '_hand'].clone().applyQuaternion(fq)), m = A.floorMargin ?? 0.025;
          const up = this.prop.len - this.prop.gripT, dn = this.prop.gripT, lim = g.y - m;
          let wy = want.y;
          if (wy < 0 && -wy * up > lim) wy = -Math.max(0, lim) / up;
          if (wy > 0 && wy * dn > lim) wy = Math.max(0, lim) / dn;
          if (wy !== want.y) { const hz = Math.hypot(want.x, want.z) || 1e-6, k = Math.sqrt(Math.max(0, 1 - wy * wy)) / hz; want.set(want.x * k, wy, want.z * k); }
        }
        let hq = mul(swing(this.prop.axis.clone().applyQuaternion(fq), want), fq);
        if (A.sec && this.prop.sec) {
          const ws = dr(A.sec, A.secSpace || A.propSpace || A.space), cur = this.prop.sec.clone().applyQuaternion(hq);
          const pc = cur.sub(want.clone().multiplyScalar(cur.dot(want))), pw = ws.sub(want.clone().multiplyScalar(ws.dot(want)));
          if (pc.lengthSq() > 1e-8 && pw.lengthSq() > 1e-8) {
            pc.normalize(); pw.normalize();
            const ang = Math.atan2(pc.clone().cross(pw).dot(want), pc.dot(pw));
            hq = mul(new THREE.Quaternion().setFromAxisAngle(want, ang), hq);
          }
        }
        fkW(s + '_hand', hq);
      } else fk(s + '_hand', A.handRot || F[s + '_hand']);
    }
    const sol = { q, W, info, hipsPos: W.hips.p.clone() };
    if (P.ground && this.mesh) { const m = this.minY(sol), k = P.ground === true ? 1 : P.ground; this.shift(sol, -m * k); info.groundShift = -m * k; }
    return sol;
  }
  shift(sol, dy) { for (const b of BONE_NAMES) sol.W[b].p.y += dy; sol.hipsPos.y += dy; }
  // world point of a rest-space point carried rigidly by the held prop's hand
  propPoint(sol, restPt) { const h = this.prop.hand + '_hand', W = sol.W[h]; return V(restPt).sub(this.rest[h]).applyQuaternion(W.q).add(W.p); }
}

// ---- keyed interpolation: Catmull-Rom (C1) through [u, value] keys; values: number | array | nested object of those.
function flat(o, out = []) { if (typeof o === 'number') out.push(o); else if (Array.isArray(o)) o.forEach(v => flat(v, out)); else if (o && typeof o === 'object') Object.keys(o).sort().forEach(k => flat(o[k], out)); return out; }
function unflat(tpl, vals, st = { i: 0 }) {
  if (typeof tpl === 'number') return vals[st.i++];
  if (Array.isArray(tpl)) return tpl.map(v => unflat(v, vals, st));
  if (tpl && typeof tpl === 'object') { const o = {}; Object.keys(tpl).sort().forEach(k => { o[k] = unflat(tpl[k], vals, st); }); return o; }
  return tpl;
}
export function deepMerge(base, over) {
  if (over === undefined) return base;
  if (typeof base !== 'object' || base === null || Array.isArray(base) || typeof over !== 'object' || Array.isArray(over)) return over;
  const o = { ...base }; for (const k of Object.keys(over)) o[k] = deepMerge(base[k], over[k]); return o;
}
// keys: [[u, partialPose], ...] merged over base; loop: periodic (u=1 == u=0). Returns f(u) -> pose object.
export function keyed(base, keys, loop = true) {
  const ks = keys.map(([u, p]) => [u, deepMerge(base, p)]).sort((a, b) => a[0] - b[0]);
  const tpl = ks[0][1], F = ks.map(([u, p]) => [u, flat(p)]);
  const n = F.length;
  return (u) => {
    if (n === 1) return ks[0][1];
    let x = loop ? ((u % 1) + 1) % 1 : Math.max(F[0][0], Math.min(F[n - 1][0], u));
    const get = (i) => {
      if (!loop) { const c = Math.max(0, Math.min(n - 1, i)); return [F[c][0], F[c][1]]; }
      const w = Math.floor(i / n), j = ((i % n) + n) % n; return [F[j][0] + w, F[j][1]];
    };
    let i = -1; for (let k = 0; k < n; k++) if (F[k][0] <= x) i = k;
    if (i < 0) { if (loop) { i = n - 1; x += 1; } else i = 0; }
    const [u0, p0] = get(i), [u1, p1] = get(i + 1), [um, pm] = get(i - 1), [u2, p2] = get(i + 2);
    const h = u1 - u0, t = h > 0 ? Math.max(0, Math.min(1, (x - u0) / h)) : 0;
    const t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    const out = p0.map((v0, k) => {
      const v1 = p1[k];
      let m0 = (p1[k] - pm[k]) / Math.max(1e-6, u1 - um), m1 = (p2[k] - p0[k]) / Math.max(1e-6, u2 - u0);
      if (Math.abs(v1 - v0) < 1e-9) { m0 = 0; m1 = 0; } // holds stay still
      return h00 * v0 + h10 * h * m0 + h01 * v1 + h11 * h * m1;
    });
    return unflat(tpl, out);
  };
}

// ---- clip builder. spec {frames, duration, loop}; poseFn(u) -> P; extrasFn(u, sol) -> {name:{p:[..],q:Quaternion,s:[..],visible}}
const gcd = (a, b) => b ? gcd(b, a % b) : a;
export function buildClip(name, spec, rig, poseFn, extrasFn) {
  const seg = spec.loop ? spec.frames : Math.max(1, spec.frames - 1);
  let N = seg; while (N < spec.duration * 30) N += seg; // every bake sample (u = i/seg) is an exact key
  const times = [], qs = {}, hp = [], ex = {};
  for (const b of BONE_NAMES) qs[b] = [];
  const stats = { armErrMax: 0, legErrMax: 0, minY: [], keys: N + 1 };
  for (let k = 0; k <= N; k++) {
    const u = k / N; times.push(u * spec.duration);
    const sol = rig.solve(poseFn(u));
    for (const b of BONE_NAMES) { const a = qs[b], qq = sol.q[b].clone(); if (a.length) { const p = a[a.length - 1]; if (p.dot(qq) < 0) qq.set(-qq.x, -qq.y, -qq.z, -qq.w); } a.push(qq); }
    hp.push(sol.hipsPos.x, sol.hipsPos.y, sol.hipsPos.z);
    stats.armErrMax = Math.max(stats.armErrMax, ...Object.values(sol.info.armErr), 0);
    stats.legErrMax = Math.max(stats.legErrMax, ...Object.values(sol.info.legErr), 0);
    if (extrasFn) {
      const e = extrasFn(u, sol) || {};
      for (const [nm, t] of Object.entries(e)) {
        const r = ex[nm] || (ex[nm] = { p: [], q: [], s: [], v: [] });
        r.p.push(...(t.p || [0, 0, 0])); const qq = (t.q || new THREE.Quaternion()).clone();
        if (r.q.length) { const pv = r.q[r.q.length - 1]; if (pv.dot(qq) < 0) qq.set(-qq.x, -qq.y, -qq.z, -qq.w); } r.q.push(qq);
        r.s.push(...(t.s || [1, 1, 1])); r.v.push(t.visible !== false);
      }
    }
  }
  const tracks = [];
  for (const b of BONE_NAMES) { const v = []; qs[b].forEach(q => v.push(q.x, q.y, q.z, q.w)); tracks.push(new THREE.QuaternionKeyframeTrack(b + '.quaternion', times, v)); }
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, hp));
  for (const [nm, r] of Object.entries(ex)) {
    const qv = []; r.q.forEach(q => qv.push(q.x, q.y, q.z, q.w));
    tracks.push(new THREE.VectorKeyframeTrack(nm + '.position', times, r.p), new THREE.QuaternionKeyframeTrack(nm + '.quaternion', times, qv),
      new THREE.VectorKeyframeTrack(nm + '.scale', times, r.s), new THREE.BooleanKeyframeTrack(nm + '.visible', times, r.v));
  }
  const clip = new THREE.AnimationClip(name, spec.duration, tracks);
  clip.userData = { spec: { frames: spec.frames, duration: spec.duration, loop: !!spec.loop }, stats };
  return clip;
}
