/**
 * Smooth vehicle poses on the net renderer's ribbons (render-only).
 * Vehicles project their tile-space position onto the smooth edge centreline of the net and take
 * its tangent as heading, so they drive along the drawn road/rail (diagonals, curves) instead of
 * the tile grid. Only tiles covered by the net are affected; node tiles keep the sim pose.
 */
import { getNet, netCovers } from './index.js';
import { netActive } from './state.js';

/** Shared output record: smoothPose returns this same object each call (read it immediately). */
const OUT = { x: 0, y: 0, angle: 0, edge: -1, s: 0, w: 1 };
/** Blend length (tile units) over which a pose fades from the sim lane at edge ends. */
const POSE_BLEND = 0.25;
/** Heading weight in the edge choice (squared tile distance units). */
const HEADING_W = 0.05;

/** @type {any} map used by the renderer-side helpers (set once per frame by the renderer). */
let poseMap = null;
/** @param {any} map the game map (or null to disable) */
export function setPoseMap(map) { poseMap = map || null; }
/** @returns {any} the current pose map */
export function getPoseMap() { return poseMap; }

/** Heading (rad) of a travel bit (1=N, 2=E, 4=S, 8=W) in tile space. */
export function angleFromBit(bit) {
  return bit === 1 ? -Math.PI / 2 : bit === 8 ? Math.PI : bit === 4 ? Math.PI / 2 : 0;
}

/**
 * Project (x,y) onto the smooth centreline of the net and return the closest point, its tangent
 * oriented with `heading` (when given) and its arc position. Returns null when the tile has no
 * ribbon. The returned object is shared (OUT); copy fields before the next call.
 * @param {any} map
 * @param {'road'|'rail'} kind
 * @param {number} x tile-space x (tile centres at integers)
 * @param {number} y tile-space y
 * @param {number} [headingRad] travel heading; orients the tangent and breaks ties between edges
 * @returns {{x:number,y:number,angle:number,edge:number,s:number,w:number}|null} w: 0..1 blend
 *   weight (fades to 0 within POSE_BLEND of a node end of the edge)
 */
export function smoothPose(map, kind, x, y, headingRad, edgeFilter = -1) {
  if (!map) return null;
  const W = map.width, H = map.height;
  const tx = Math.round(x), ty = Math.round(y);
  if (tx < 0 || ty < 0 || tx >= W || ty >= H) return null;
  const ti = ty * W + tx;
  const net = getNet(map, kind);
  // On a covered degree-2 interior tile, net.tileEdge[ti] identifies the unique owning edge so a nearby
  // parallel track whose visual RIBBON_MARGIN (0.6) overlaps byTile[ti] can never hijack the vehicle pose.
  const ownerEdge = net.tileEdge ? net.tileEdge[ti] : -1;
  const reqEdge = edgeFilter >= 0 ? edgeFilter : ownerEdge;
  const spans = net.byTile[ti];
  const hasH = headingRad !== undefined && headingRad !== null;
  const hc = hasH ? Math.cos(headingRad) : 0, hs = hasH ? Math.sin(headingRad) : 0;
  let best = Infinity, bx = 0, by = 0, bdx = 1, bdy = 0, be = -1, bs = 0, bk = 0, bt = 0;
  if (spans && spans.length) {
    for (let q = 0; q < spans.length; q++) {
      const sp = spans[q];
      if (reqEdge >= 0 && sp.e !== reqEdge) continue;
      const P = net.edges[sp.e].pts, L = net.edges[sp.e].len;
      for (let k = sp.i0; k + 1 <= sp.i1; k++) {
        const ax = P[2 * k], ay = P[2 * k + 1];
        const dx = P[2 * k + 2] - ax, dy = P[2 * k + 3] - ay;
        const l2 = dx * dx + dy * dy;
        let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + dx * t - x, py = ay + dy * t - y;
        const d2 = px * px + py * py;
        let score = d2;
        const l = Math.sqrt(l2) || 1;
        if (hasH) score += HEADING_W * (1 - Math.abs((dx * hc + dy * hs) / l));
        if (score < best) {
          best = score; bx = ax + dx * t; by = ay + dy * t; bdx = dx / l; bdy = dy / l;
          be = sp.e; bk = k; bt = t; bs = L[k] + (L[k + 1] - L[k]) * t;
        }
      }
    }
  }
  // If reqEdge's smooth curve pulled outside RIBBON_MARGIN of ti, project directly onto reqEdge itself
  if (be < 0 && reqEdge >= 0 && net.edges[reqEdge]) {
    const P = net.edges[reqEdge].pts, L = net.edges[reqEdge].len;
    for (let k = 0; k + 1 < L.length; k++) {
      const ax = P[2 * k], ay = P[2 * k + 1];
      const dx = P[2 * k + 2] - ax, dy = P[2 * k + 3] - ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t - x, py = ay + dy * t - y;
      const l = Math.sqrt(l2) || 1;
      let score = px * px + py * py;
      if (hasH) score += HEADING_W * (1 - Math.abs((dx * hc + dy * hs) / l));
      if (score < best) {
        best = score; bx = ax + dx * t; by = ay + dy * t; bdx = dx / l; bdy = dy / l;
        be = reqEdge; bk = k; bt = t; bs = L[k] + (L[k + 1] - L[k]) * t;
      }
    }
  }
  if (be < 0) return null;
  let ang = Math.atan2(bdy, bdx);
  if (hasH) {
    const cd = Math.cos(ang - headingRad);
    if (cd < -1e-6 || (Math.abs(cd) <= 1e-6 && Math.sin(ang - headingRad) < 0)) ang += Math.PI;
  }
  const E = net.edges[be];
  const total = E.len[E.len.length - 1];
  let w = 1;
  if (E.a >= 0 && bs < POSE_BLEND) w = Math.min(w, bs / POSE_BLEND);
  if (E.b >= 0 && total - bs < POSE_BLEND) w = Math.min(w, Math.max(0, total - bs) / POSE_BLEND);
  void bk; void bt;
  OUT.x = bx; OUT.y = by; OUT.angle = ang; OUT.edge = be; OUT.s = bs; OUT.w = w;
  return OUT;
}

/**
 * Whether the smooth pose applies at tile-space (x,y) for `kind` (net on and tile covered).
 * @param {any} map
 * @param {'road'|'rail'} kind
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function poseCovered(map, kind, x, y) {
  return !!map && netActive() && netCovers(map, kind, Math.round(x), Math.round(y));
}
/**
 * Sample exact (x, y, angle) at arc-length `sTarget` along smooth edge `edgeIdx`.
 * Wraps cleanly around closed loops (E.a < 0); returns null when `sTarget` lies outside an open edge.
 * @param {any} map
 * @param {'road'|'rail'} kind
 * @param {number} edgeIdx
 * @param {number} sTarget
 * @param {1|-1} [forwardSign=1]
 * @returns {{x:number,y:number,angle:number}|null}
 */
export function poseAtArc(map, kind, edgeIdx, sTarget, forwardSign = 1) {
  if (!map || edgeIdx < 0) return null;
  const net = getNet(map, kind);
  const E = net && net.edges && net.edges[edgeIdx];
  if (!E || !E.len || E.len.length < 2) return null;
  const L = E.len, P = E.pts;
  const total = L[L.length - 1];
  if (!(total > 1e-6)) return null;
  let s = sTarget;
  if (E.a < 0) {
    s = ((s % total) + total) % total;
  } else if (s < 0 || s > total) {
    return null;
  }
  let lo = 0, hi = L.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (L[mid] <= s) lo = mid; else hi = mid - 1;
  }
  const segLen = L[lo + 1] - L[lo];
  const t = segLen > 1e-9 ? Math.max(0, Math.min(1, (s - L[lo]) / segLen)) : 0;
  const ax = P[2 * lo], ay = P[2 * lo + 1];
  const bx = P[2 * lo + 2], by = P[2 * lo + 3];
  const x = ax + (bx - ax) * t;
  const y = ay + (by - ay) * t;
  let angle = Math.atan2(by - ay, bx - ax);
  if (forwardSign < 0) angle += Math.PI;
  return { x, y, angle };
}

/**
 * Position a multi-wagon train consist (head + trailing engines/wagons) at exact constant
 * true arc-length `spacing` along the smooth curved rail spline, preventing wagon telescoping
 * on 45-degree diagonals and corner jumps on 90-degree L-bends.
 * Mutates segment positions/angles in place (render-only) and marks `seg._posed = true`.
 * @param {any} map
 * @param {'rail'|'road'} kind
 * @param {any[]} segs
 * @param {number} [spacing=0.65]
 * @returns {boolean} true if the consist was arc-posed
 */

/** Clamp local curvature heading delta across +-0.25 arc-length (radians). */
const CURV_SAMPLE_DS = 0.25;
const CURV_MAX_RAD = 0.12;

/**
 * Sample local spline curvature (heading delta across +-0.25 arc-length, clamped to [-0.12, 0.12] rad)
 * at arc position `s` along edge `edgeIdx`.
 * @param {any} map
 * @param {'road'|'rail'} kind
 * @param {number} edgeIdx
 * @param {number} s
 * @param {1|-1} [forwardSign=1]
 * @returns {number}
 */
export function curvatureAtArc(map, kind, edgeIdx, s, forwardSign = 1) {
  if (!map || edgeIdx < 0) return 0;
  const ahead = poseAtArc(map, kind, edgeIdx, s + forwardSign * CURV_SAMPLE_DS, forwardSign);
  const behind = poseAtArc(map, kind, edgeIdx, s - forwardSign * CURV_SAMPLE_DS, forwardSign);
  const a1 = ahead || poseAtArc(map, kind, edgeIdx, s, forwardSign);
  const a0 = behind || poseAtArc(map, kind, edgeIdx, s, forwardSign);
  if (!a1 || !a0 || a1 === a0) return 0;
  let da = a1.angle - a0.angle;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  if (!ahead || !behind) da *= 2;
  return da < -CURV_MAX_RAD ? -CURV_MAX_RAD : da > CURV_MAX_RAD ? CURV_MAX_RAD : da;
}

export function poseConsist(map, kind, segs, spacing = 0.65) {
  if (!map || !netActive() || !Array.isArray(segs) || segs.length < 2) return false;
  const net = getNet(map, kind);
  if (!net || !net.edges) return false;
  const stepAt = Array.isArray(spacing)
    ? (k) => (Number.isFinite(spacing[k]) && spacing[k] > 0 ? spacing[k] : 0.65)
    : () => spacing;
  const cumSpacing = (m) => {
    if (!Array.isArray(spacing)) return m * spacing;
    let sum = 0;
    for (let i = 1; i <= m; i++) sum += stepAt(i);
    return sum;
  };

  // Resolve the head pose (either on a covered edge, or on a node tile using its own position/heading)
  const head = segs[0];
  if (!head || head.x === undefined) return false;
  let curEdge = -1, curS = 0, curSign = 1;
  let nodeSpanInfo = null;
  if (poseCovered(map, kind, head.x, head.y)) {
    const hpRaw = smoothPose(map, kind, head.x, head.y, angleFromBit(head.dir));
    if (hpRaw && hpRaw.edge >= 0) {
      const hp = { ...hpRaw };
      const probe = poseAtArc(map, kind, hp.edge, hp.s, 1);
      curSign = probe && Math.cos(hp.angle - probe.angle) < 0 ? -1 : 1;
      curEdge = hp.edge;
      curS = hp.s;
      head.x = hp.x;
      head.y = hp.y;
      head.ang = hp.angle;
      head._curv = curvatureAtArc(map, kind, curEdge, curS, curSign);
      head._posed = true;
    }
  }
  if (!head._posed) {
    head.ang = angleFromBit(head.dir);
    head._curv = 0;
    head._posed = true;
    // Head is on a node tile (crossing, junction, station): bridge smoothly onto the first trailing covered edge
    for (let m = 1; m < segs.length; m++) {
      const hm = segs[m];
      if (!hm || !poseCovered(map, kind, hm.x, hm.y)) continue;
      const tpRaw = smoothPose(map, kind, hm.x, hm.y, angleFromBit(hm.dir));
      if (!tpRaw || tpRaw.edge < 0) continue;
      const E2 = net.edges[tpRaw.edge];
      if (!E2 || !E2.len || E2.len.length < 2) break;
      const tot2 = E2.len[E2.len.length - 1];
      const probe2 = poseAtArc(map, kind, tpRaw.edge, tpRaw.s, 1);
      const sign2 = probe2 && Math.cos(tpRaw.angle - probe2.angle) < 0 ? -1 : 1;
      const e2EntryS = sign2 > 0 ? tot2 : 0;
      const e2EntryPt = sign2 > 0
        ? { x: E2.pts[E2.pts.length - 2], y: E2.pts[E2.pts.length - 1] }
        : { x: E2.pts[0], y: E2.pts[1] };
      const dx = head.x - e2EntryPt.x, dy = head.y - e2EntryPt.y;
      const dNode = Math.hypot(dx, dy);
      const dot = dx * Math.cos(head.ang) + dy * Math.sin(head.ang);
      if (dNode <= cumSpacing(m) + 0.75 && dot >= -0.15) {
        nodeSpanInfo = {
          fromPt: { x: head.x, y: head.y },
          toPt: e2EntryPt,
          span: dNode,
          distOnSpan: 0,
          edge: tpRaw.edge,
          entryS: e2EntryS,
          sign: sign2,
          ang: dNode > 1e-4 ? Math.atan2(dy, dx) : head.ang,
        };
      }
      break;
    }
  }

  // Place each trailing car at exact arc-length `spacing` behind the previous car,
  // seamlessly chaining across node junctions (crossings, switches, Figure-8s) onto the trailing edge.
  for (let k = 1; k < segs.length; k++) {
    const seg = segs[k];
    if (!seg) continue;
    let placed = false;

    const step = stepAt(k);
    if (nodeSpanInfo) {
      const nextDist = nodeSpanInfo.distOnSpan + step;
      if (nextDist < nodeSpanInfo.span && nodeSpanInfo.span > 1e-4) {
        const u = nextDist / nodeSpanInfo.span;
        seg.x = nodeSpanInfo.fromPt.x + (nodeSpanInfo.toPt.x - nodeSpanInfo.fromPt.x) * u;
        seg.y = nodeSpanInfo.fromPt.y + (nodeSpanInfo.toPt.y - nodeSpanInfo.fromPt.y) * u;
        seg.ang = nodeSpanInfo.ang;
        seg._curv = 0;
        seg._posed = true;
        nodeSpanInfo.distOnSpan = nextDist;
        placed = true;
      } else {
        const overshoot = Math.max(0, nextDist - nodeSpanInfo.span);
        const s2 = nodeSpanInfo.entryS - nodeSpanInfo.sign * overshoot;
        const ap2 = poseAtArc(map, kind, nodeSpanInfo.edge, s2, nodeSpanInfo.sign);
        if (ap2) {
          curEdge = nodeSpanInfo.edge;
          curS = s2;
          curSign = nodeSpanInfo.sign;
          seg.x = ap2.x;
          seg.y = ap2.y;
          seg.ang = ap2.angle;
          seg._curv = curvatureAtArc(map, kind, curEdge, curS, curSign);
          seg._posed = true;
          placed = true;
        }
        nodeSpanInfo = null;
      }
    }

    if (!placed && curEdge >= 0) {
      const oldEdge = curEdge;
      const E = net.edges[curEdge];
      const total = E && E.len ? E.len[E.len.length - 1] : 0;
      const nextS = curS - curSign * step;
      const ap = poseAtArc(map, kind, curEdge, nextS, curSign);
      if (ap) {
        curS = E.a < 0 ? ((nextS % total) + total) % total : nextS;
        seg.x = ap.x;
        seg.y = ap.y;
        seg.ang = ap.angle;
        seg._curv = curvatureAtArc(map, kind, curEdge, curS, curSign);
        seg._posed = true;
        placed = true;
      } else {
        // Crossed a node boundary! Compute remaining arc overshoot and continue on the trailing car's edge.
        const rem = curSign > 0 ? -nextS : nextS - total;
        const endPt = curSign > 0
          ? { x: E.pts[0], y: E.pts[1] }
          : { x: E.pts[E.pts.length - 2], y: E.pts[E.pts.length - 1] };
        const endNode = curSign > 0 ? E.a : E.b;
        curEdge = -1;
        // Find the trailing edge using the first subsequent segment on a connected different covered edge
        let tp = null;
        for (let m = k; m < segs.length; m++) {
          const sm = segs[m];
          if (!sm || !poseCovered(map, kind, sm.x, sm.y)) continue;
          const cand = smoothPose(map, kind, sm.x, sm.y, angleFromBit(sm.dir));
          if (cand && cand.edge >= 0 && cand.edge !== oldEdge) {
            const cE = net.edges[cand.edge];
            if (endNode >= 0 && cE && cE.a !== endNode && cE.b !== endNode) continue;
            tp = { ...cand };
            break;
          }
        }
        if (tp) {
          const E2 = net.edges[tp.edge];
          const tot2 = E2.len[E2.len.length - 1];
          const probe2 = poseAtArc(map, kind, tp.edge, tp.s, 1);
          const sign2 = probe2 && Math.cos(tp.angle - probe2.angle) < 0 ? -1 : 1;
          const e2EntryS = sign2 > 0 ? tot2 : 0;
          const e2EntryPt = sign2 > 0
            ? { x: E2.pts[E2.pts.length - 2], y: E2.pts[E2.pts.length - 1] }
            : { x: E2.pts[0], y: E2.pts[1] };
          const nodeSpan = Math.hypot(endPt.x - e2EntryPt.x, endPt.y - e2EntryPt.y);
          if (rem < nodeSpan && nodeSpan > 1e-4) {
            // Car sits right on the node crossing between the two edges; remember pending entry for following cars
            const u = rem / nodeSpan;
            const nodeAng = Math.atan2(endPt.y - e2EntryPt.y, endPt.x - e2EntryPt.x);
            seg.x = endPt.x + (e2EntryPt.x - endPt.x) * u;
            seg.y = endPt.y + (e2EntryPt.y - endPt.y) * u;
            seg.ang = nodeAng;
            seg._curv = 0;
            seg._posed = true;
            nodeSpanInfo = {
              fromPt: endPt,
              toPt: e2EntryPt,
              span: nodeSpan,
              distOnSpan: rem,
              edge: tp.edge,
              entryS: e2EntryS,
              sign: sign2,
              ang: nodeAng,
            };
            placed = true;
          } else {
            const s2 = e2EntryS - sign2 * Math.max(0, rem - nodeSpan);
            const ap2 = poseAtArc(map, kind, tp.edge, s2, sign2);
            if (ap2) {
              curEdge = tp.edge;
              curS = s2;
              curSign = sign2;
              seg.x = ap2.x;
              seg.y = ap2.y;
              seg.ang = ap2.angle;
              seg._curv = curvatureAtArc(map, kind, curEdge, curS, curSign);
              seg._posed = true;
              placed = true;
            }
          }
        }
      }
    }

    if (!placed) {
      // Fallback: step onto a covered edge if available, otherwise keep grid pose
      if (poseCovered(map, kind, seg.x, seg.y)) {
        const spRaw = smoothPose(map, kind, seg.x, seg.y, angleFromBit(seg.dir));
        if (spRaw && spRaw.edge >= 0) {
          const sp = { ...spRaw };
          const probe = poseAtArc(map, kind, sp.edge, sp.s, 1);
          curSign = probe && Math.cos(sp.angle - probe.angle) < 0 ? -1 : 1;
          curEdge = sp.edge;
          curS = sp.s;
          seg.x = sp.x;
          seg.y = sp.y;
          seg.ang = sp.angle;
          seg._curv = curvatureAtArc(map, kind, curEdge, curS, curSign);
          seg._posed = true;
          placed = true;
        }
      }
      if (!placed) {
        seg.ang = angleFromBit(seg.dir);
        seg._curv = 0;
        seg._posed = true;
      }
    }
  }
  return true;
}
