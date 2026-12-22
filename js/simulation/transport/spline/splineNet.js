/**
 * Pure Layer 2 continuous node + cubic Bézier spline road & rail graph module.
 *
 * Eliminates 4-bit tile-snapped road/rail restrictions with C1-continuous cubic
 * Bézier segments, arc-length LUT sampling, Catmull-Rom chain construction, and
 * intersection auto-snapping. Zero DOM, zero UI/renderer imports.
 */
import { campaignSplineBill, paySplineBill } from './campaignSpline.js';

const DEFAULT_LUT_STEPS = 32;

/**
 * Idempotently initialize the continuous spline network container on `state`.
 * @param {object} state
 * @returns {{ nodes: object[], segments: object[], vehicles: object[], nextNodeId: number, nextSegId: number, nextVehId: number }}
 */
export function initSplineNet(state) {
  if (!state || typeof state !== 'object') {
    return { nodes: [], segments: [], vehicles: [], nextNodeId: 1, nextSegId: 1, nextVehId: 1 };
  }
  if (!state.splineNet || typeof state.splineNet !== 'object') {
    state.splineNet = {
      nodes: [],
      segments: [],
      vehicles: [],
      nextNodeId: 1,
      nextSegId: 1,
      nextVehId: 1,
    };
  }
  const net = state.splineNet;
  if (!Array.isArray(net.nodes)) net.nodes = [];
  if (!Array.isArray(net.segments)) net.segments = [];
  if (!Array.isArray(net.vehicles)) net.vehicles = [];
  if (!Number.isFinite(net.nextNodeId) || net.nextNodeId < 1) net.nextNodeId = 1;
  if (!Number.isFinite(net.nextSegId) || net.nextSegId < 1) net.nextSegId = 1;
  if (!Number.isFinite(net.nextVehId) || net.nextVehId < 1) net.nextVehId = 1;
  return net;
}

/**
 * Evaluate a 3D cubic Bézier curve at parameter `t` in [0, 1].
 * @param {{ x: number, y: number, z?: number }} p0
 * @param {{ x: number, y: number, z?: number }} cp1
 * @param {{ x: number, y: number, z?: number }} cp2
 * @param {{ x: number, y: number, z?: number }} p3
 * @param {number} t
 * @returns {{ x: number, y: number, z: number }}
 */
export function evalCubicBezier(p0, cp1, cp2, p3, t) {
  const ct = Math.max(0, Math.min(1, Number(t) || 0));
  const u = 1 - ct;
  const u2 = u * u;
  const u3 = u2 * u;
  const t2 = ct * ct;
  const t3 = t2 * ct;

  const z0 = Number.isFinite(p0.z) ? p0.z : 0;
  const z1 = Number.isFinite(cp1.z) ? cp1.z : 0;
  const z2 = Number.isFinite(cp2.z) ? cp2.z : 0;
  const z3 = Number.isFinite(p3.z) ? p3.z : 0;

  return {
    x: u3 * p0.x + 3 * u2 * ct * cp1.x + 3 * u * t2 * cp2.x + t3 * p3.x,
    y: u3 * p0.y + 3 * u2 * ct * cp1.y + 3 * u * t2 * cp2.y + t3 * p3.y,
    z: u3 * z0 + 3 * u2 * ct * z1 + 3 * u * t2 * z2 + t3 * z3,
  };
}

/**
 * Evaluate the normalized 2D tangent vector and heading angle of a cubic Bézier curve at `t`.
 * @param {{ x: number, y: number, z?: number }} p0
 * @param {{ x: number, y: number, z?: number }} cp1
 * @param {{ x: number, y: number, z?: number }} cp2
 * @param {{ x: number, y: number, z?: number }} p3
 * @param {number} t
 * @returns {{ dx: number, dy: number, angle: number }}
 */
export function evalCubicBezierTangent(p0, cp1, cp2, p3, t) {
  const ct = Math.max(0, Math.min(1, Number(t) || 0));
  const u = 1 - ct;

  let tx =
    3 * u * u * (cp1.x - p0.x) +
    6 * u * ct * (cp2.x - cp1.x) +
    3 * ct * ct * (p3.x - cp2.x);
  let ty =
    3 * u * u * (cp1.y - p0.y) +
    6 * u * ct * (cp2.y - cp1.y) +
    3 * ct * ct * (p3.y - cp2.y);

  let len = Math.hypot(tx, ty);
  if (len < 1e-9) {
    tx = p3.x - p0.x;
    ty = p3.y - p0.y;
    len = Math.hypot(tx, ty);
  }
  if (len < 1e-9) {
    return { dx: 1, dy: 0, angle: 0 };
  }

  const dx = tx / len;
  const dy = ty / len;
  return { dx, dy, angle: Math.atan2(dy, dx) };
}

/**
 * Approximate the arc length of a cubic Bézier curve in world units using polyline subdivision.
 * @param {{ x: number, y: number, z?: number }} p0
 * @param {{ x: number, y: number, z?: number }} cp1
 * @param {{ x: number, y: number, z?: number }} cp2
 * @param {{ x: number, y: number, z?: number }} p3
 * @param {number} [steps=20]
 * @returns {number}
 */
export function approximateSplineLength(p0, cp1, cp2, p3, steps = 20) {
  const n = Math.max(1, Math.round(Number(steps) || 20));
  let total = 0;
  let prev = evalCubicBezier(p0, cp1, cp2, p3, 0);

  for (let i = 1; i <= n; i++) {
    const cur = evalCubicBezier(p0, cp1, cp2, p3, i / n);
    total += Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
    prev = cur;
  }
  return total;
}

/**
 * Look up a node by ID from either a Map or a plain object dictionary.
 * @param {Map|object} nodesById
 * @param {number|string} id
 * @returns {object|null}
 */
function lookupNode(nodesById, id) {
  if (!nodesById || id == null) return null;
  if (typeof nodesById.get === 'function') return nodesById.get(id) ?? null;
  return nodesById[id] ?? null;
}

/**
 * Build or retrieve a cached non-enumerable cumulative arc-length LUT for `seg`.
 * @param {object} seg
 * @param {object} p0
 * @param {object} p3
 * @returns {number[]}
 */
function getArcLengthLut(seg, p0, p3) {
  if (seg._arcLut && seg._arcLut.length === DEFAULT_LUT_STEPS + 1) {
    return seg._arcLut;
  }
  const lut = new Array(DEFAULT_LUT_STEPS + 1);
  lut[0] = 0;
  let prev = evalCubicBezier(p0, seg.cp1, seg.cp2, p3, 0);
  let acc = 0;
  for (let i = 1; i <= DEFAULT_LUT_STEPS; i++) {
    const cur = evalCubicBezier(p0, seg.cp1, seg.cp2, p3, i / DEFAULT_LUT_STEPS);
    acc += Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
    lut[i] = acc;
    prev = cur;
  }
  Object.defineProperty(seg, '_arcLut', {
    value: lut,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  return lut;
}

/**
 * Sample a spline segment at an exact arc-length distance `dist` using a cached
 * arc-length LUT and binary search for constant-speed motion along curves.
 * @param {object} seg
 * @param {Map|object} nodesById
 * @param {number} dist
 * @param {boolean} [reversed=false]
 * @returns {{ x: number, y: number, z: number, angle: number, t: number }}
 */
export function sampleSplineAtDistance(seg, nodesById, dist, reversed = false) {
  const p0 = lookupNode(nodesById, seg?.fromNodeId);
  const p3 = lookupNode(nodesById, seg?.toNodeId);
  if (!seg || !p0 || !p3) {
    return { x: 0, y: 0, z: 0, angle: 0, t: 0 };
  }

  const lut = getArcLengthLut(seg, p0, p3);
  const steps = lut.length - 1;
  const totalLen = lut[steps];
  const clampedDist = Math.max(0, Math.min(totalLen, Number(dist) || 0));
  const targetS = reversed ? totalLen - clampedDist : clampedDist;

  let t = 0;
  if (totalLen <= 1e-9) {
    t = reversed ? 1 : 0;
  } else {
    let lo = 0;
    let hi = steps;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (lut[mid] <= targetS) lo = mid;
      else hi = mid;
    }
    const s0 = lut[lo];
    const s1 = lut[hi];
    const frac = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
    t = (lo + frac) / steps;
  }

  const pos = evalCubicBezier(p0, seg.cp1, seg.cp2, p3, t);
  const tan = evalCubicBezierTangent(p0, seg.cp1, seg.cp2, p3, t);
  const angle = reversed ? Math.atan2(-tan.dy, -tan.dx) : tan.angle;

  return { x: pos.x, y: pos.y, z: pos.z, angle, t };
}

/**
 * Find the nearest spline intersection node within `maxDist` tiles, optionally
 * restricting to nodes that are either unconnected or belong to `kind` ('road' | 'rail').
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {number} [maxDist=1.2]
 * @param {string|null} [kind=null]
 * @returns {object|null}
 */
export function findNearestSplineNode(state, x, y, maxDist = 1.2, kind = null) {
  const net = state?.splineNet;
  if (!net || !Array.isArray(net.nodes)) return null;

  let segsById = null;
  if (kind) {
    segsById = new Map();
    for (let i = 0; i < net.segments.length; i++) {
      const s = net.segments[i];
      if (s) segsById.set(s.id, s);
    }
  }

  let best = null;
  let bestDist = Number.isFinite(maxDist) ? maxDist : 1.2;

  for (let i = 0; i < net.nodes.length; i++) {
    const n = net.nodes[i];
    if (!n) continue;

    if (kind && Array.isArray(n.segIds) && n.segIds.length > 0) {
      let hasMatchingKind = false;
      for (let j = 0; j < n.segIds.length; j++) {
        const s = segsById.get(n.segIds[j]);
        if (s && s.kind === kind) {
          hasMatchingKind = true;
          break;
        }
      }
      if (!hasMatchingKind) continue;
    }

    const d = Math.hypot(n.x - x, n.y - y);
    if (d <= bestDist) {
      bestDist = d;
      best = n;
    }
  }

  return best;
}

/**
 * Add a continuous spline node at `(x, y, z)` and return it.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {number} [z=0]
 * @returns {{ id: number, x: number, y: number, z: number, segIds: number[] }}
 */
export function addSplineNode(state, x, y, z = 0, opts = {}) {
  const net = initSplineNet(state);
  const node = {
    id: net.nextNodeId++,
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    z: Number.isFinite(z) ? z : 0,
    segIds: [],
    ...(opts && opts.factionId != null ? { factionId: opts.factionId } : {}),
  };
  net.nodes.push(node);
  return node;
}

/**
 * Compute a C1-continuous handle direction leaving `node` based on an existing
 * attached segment of the same `kind`, if one aligns roughly with `(dirX, dirY)`.
 * @param {object} net
 * @param {object} node
 * @param {string} kind
 * @param {number} dirX
 * @param {number} dirY
 * @returns {{ dx: number, dy: number } | null}
 */
function inferNodeTangent(net, node, kind, dirX, dirY) {
  if (!node || !Array.isArray(node.segIds) || node.segIds.length === 0) return null;
  for (let i = node.segIds.length - 1; i >= 0; i--) {
    const seg = net.segments.find((s) => s && s.id === node.segIds[i] && s.kind === kind);
    if (!seg) continue;
    const p0 = net.nodes.find((n) => n && n.id === seg.fromNodeId);
    const p3 = net.nodes.find((n) => n && n.id === seg.toNodeId);
    if (!p0 || !p3) continue;
    const tan =
      seg.toNodeId === node.id
        ? evalCubicBezierTangent(p0, seg.cp1, seg.cp2, p3, 1)
        : (() => {
            const t0 = evalCubicBezierTangent(p0, seg.cp1, seg.cp2, p3, 0);
            return { dx: -t0.dx, dy: -t0.dy };
          })();
    if (tan.dx * dirX + tan.dy * dirY > 0.1) {
      return { dx: tan.dx, dy: tan.dy };
    }
  }
  return null;
}

/**
 * Add a C1-smooth cubic Bézier spline segment between two existing nodes, link both
 * nodes to it, and return the created segment.
 * @param {object} state
 * @param {number} fromNodeId
 * @param {number} toNodeId
 * @param {{ cp1?: { x: number, y: number, z?: number }, cp2?: { x: number, y: number, z?: number }, kind?: string, lanes?: number, speedLimit?: number, electrified?: boolean, elevated?: boolean }} [opts={}]
 * @returns {object|null}
 */
export function addSplineSegment(state, fromNodeId, toNodeId, opts = {}) {
  const net = initSplineNet(state);
  if (fromNodeId === toNodeId) return null;

  const fromNode = net.nodes.find((n) => n && n.id === fromNodeId);
  const toNode = net.nodes.find((n) => n && n.id === toNodeId);
  if (!fromNode || !toNode) return null;

  const kind = opts.kind || 'road';
  const dx = toNode.x - fromNode.x;
  const dy = toNode.y - fromNode.y;
  const dz = (toNode.z || 0) - (fromNode.z || 0);
  const chord = Math.hypot(dx, dy);
  const handleLen = chord / 3;

  let cp1;
  if (opts.cp1 && Number.isFinite(opts.cp1.x) && Number.isFinite(opts.cp1.y)) {
    cp1 = {
      x: opts.cp1.x,
      y: opts.cp1.y,
      z: Number.isFinite(opts.cp1.z) ? opts.cp1.z : (fromNode.z || 0) + dz / 3,
    };
  } else {
    const tan = chord > 1e-6 ? inferNodeTangent(net, fromNode, kind, dx / chord, dy / chord) : null;
    cp1 = tan
      ? {
          x: fromNode.x + tan.dx * handleLen,
          y: fromNode.y + tan.dy * handleLen,
          z: (fromNode.z || 0) + dz / 3,
        }
      : {
          x: fromNode.x + dx / 3,
          y: fromNode.y + dy / 3,
          z: (fromNode.z || 0) + dz / 3,
        };
  }

  let cp2;
  if (opts.cp2 && Number.isFinite(opts.cp2.x) && Number.isFinite(opts.cp2.y)) {
    cp2 = {
      x: opts.cp2.x,
      y: opts.cp2.y,
      z: Number.isFinite(opts.cp2.z) ? opts.cp2.z : (fromNode.z || 0) + (2 * dz) / 3,
    };
  } else {
    const tan =
      chord > 1e-6 ? inferNodeTangent(net, toNode, kind, -dx / chord, -dy / chord) : null;
    cp2 = tan
      ? {
          x: toNode.x + tan.dx * handleLen,
          y: toNode.y + tan.dy * handleLen,
          z: (fromNode.z || 0) + (2 * dz) / 3,
        }
      : {
          x: fromNode.x + (2 * dx) / 3,
          y: fromNode.y + (2 * dy) / 3,
          z: (fromNode.z || 0) + (2 * dz) / 3,
        };
  }

  const length = approximateSplineLength(fromNode, cp1, cp2, toNode, 24);
  const maxZ = Math.max(fromNode.z || 0, toNode.z || 0, cp1.z || 0, cp2.z || 0);

  const seg = {
    id: net.nextSegId++,
    fromNodeId,
    toNodeId,
    cp1,
    cp2,
    kind,
    lanes: Number.isFinite(opts.lanes) ? opts.lanes : 2,
    speedLimit: Number.isFinite(opts.speedLimit) ? opts.speedLimit : 0.14,
    electrified: !!opts.electrified,
    elevated: !!(opts.elevated || opts.isBridge || maxZ > 0),
    isBridge: !!opts.isBridge,
    length,
    ...(opts && opts.factionId != null ? { factionId: opts.factionId } : {}),
  };

  net.segments.push(seg);
  if (!fromNode.segIds.includes(seg.id)) fromNode.segIds.push(seg.id);
  if (!toNode.segIds.includes(seg.id)) toNode.segIds.push(seg.id);

  return seg;
}

/**
 * Build a smooth Catmull-Rom-derived cubic Bézier spline chain through an array of
 * continuous `{ x, y, z? }` points, auto-snapping endpoints to nearby intersections.
 * @param {object} state
 * @param {Array<{ x: number, y: number, z?: number }>} points
 * @param {{ kind?: string, lanes?: number, speedLimit?: number, electrified?: boolean, elevated?: boolean, snapDist?: number, tension?: number }} [opts={}]
 * @returns {{ ok: boolean, nodeIds: number[], segmentIds: number[], totalLength: number }}
 */
export function buildSplineChain(state, points, opts = {}) {
  initSplineNet(state);
  if (!Array.isArray(points) || points.length < 2) {
    return { ok: false, nodeIds: [], segmentIds: [], totalLength: 0 };
  }

  const kind = opts.kind || 'road';
  const bill = campaignSplineBill(state, points, opts);
  if (!bill.ok) return { ok: false, nodeIds: [], segmentIds: [], totalLength: 0, error: bill.error, reason: bill.reason };
  const snapDist = Number.isFinite(opts.snapDist) ? opts.snapDist : 1.2;
  const alpha = Number.isFinite(opts.tension) ? opts.tension : 1 / 6;

  const nodes = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const z = Number.isFinite(pt.z) ? pt.z : 0;
    const isEndpoint = i === 0 || i === points.length - 1;
    let node = isEndpoint ? findNearestSplineNode(state, pt.x, pt.y, snapDist, kind) : null;
    if (node && opts.factionId != null && node.factionId != null && node.factionId !== opts.factionId) {
      node = null;
    }
    if (!node) {
      node = addSplineNode(state, pt.x, pt.y, z, opts.factionId != null ? { factionId: opts.factionId } : undefined);
    }
    if (nodes.length === 0 || nodes[nodes.length - 1].id !== node.id) {
      nodes.push(node);
    }
  }

  if (nodes.length < 2) {
    return { ok: false, nodeIds: nodes.map((n) => n.id), segmentIds: [], totalLength: 0 };
  }

  const isClosed = nodes.length >= 3 && nodes[0].id === nodes[nodes.length - 1].id;
  const spanCount = nodes.length - 1;
  const segmentIds = [];
  let totalLength = 0;

  for (let i = 0; i < spanCount; i++) {
    const p1 = nodes[i];
    const p2 = nodes[i + 1];

    const p0 =
      i > 0
        ? nodes[i - 1]
        : isClosed
          ? nodes[spanCount - 1]
          : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y, z: 2 * p1.z - p2.z };

    const p3 =
      i + 2 < nodes.length
        ? nodes[i + 2]
        : isClosed
          ? nodes[1]
          : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y, z: 2 * p2.z - p1.z };

    const cp1 = {
      x: p1.x + (p2.x - p0.x) * alpha,
      y: p1.y + (p2.y - p0.y) * alpha,
      z: (p1.z || 0) + ((p2.z || 0) - (p0.z || 0)) * alpha,
    };
    const cp2 = {
      x: p2.x - (p3.x - p1.x) * alpha,
      y: p2.y - (p3.y - p1.y) * alpha,
      z: (p2.z || 0) - ((p3.z || 0) - (p1.z || 0)) * alpha,
    };

    const seg = addSplineSegment(state, p1.id, p2.id, { ...opts, kind, cp1, cp2 });
    if (seg) {
      segmentIds.push(seg.id);
      totalLength += seg.length;
    }
  }

  return {
    ok: segmentIds.length > 0,
    nodeIds: nodes.map((n) => n.id),
    segmentIds,
    totalLength,
    ...(segmentIds.length > 0 ? paySplineBill(state, bill) : {}),
  };
}

/**
 * Remove a spline segment by ID, unlink it from its endpoints, and prune any
 * resulting orphan nodes.
 * @param {object} state
 * @param {number} segId
 * @returns {boolean}
 */
export function removeSplineSegment(state, segId) {
  const net = state?.splineNet;
  if (!net || !Array.isArray(net.segments)) return false;

  const idx = net.segments.findIndex((s) => s && s.id === segId);
  if (idx === -1) return false;

  const [removed] = net.segments.splice(idx, 1);
  const endpointIds = [removed.fromNodeId, removed.toNodeId];

  for (let i = 0; i < endpointIds.length; i++) {
    const nodeIdx = net.nodes.findIndex((n) => n && n.id === endpointIds[i]);
    if (nodeIdx === -1) continue;
    const node = net.nodes[nodeIdx];
    if (Array.isArray(node.segIds)) {
      const sIdx = node.segIds.indexOf(segId);
      if (sIdx !== -1) node.segIds.splice(sIdx, 1);
    }
    if (!node.segIds || node.segIds.length === 0) {
      net.nodes.splice(nodeIdx, 1);
    }
  }

  return true;
}

const ROAD_SYNERGY_RADIUS = 2.2;
const WHEELED_OR_MOUNTED_TYPES = new Set([
  'war_chariot',
  'trade_cart',
  'bullock_cart',
  'merchant_truck',
  'cavalry',
  'horse_archer',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'hussar',
  'paladin',
  'camel_rider',
  'camel_archer',
  'war_elephant',
]);

/**
 * Compute the movement speed multiplier for a land unit near any Layer 2 spline
 * road segment (`kind === 'road'`). Chariots, trade carts, and cavalry receive
 * a +45% road bonus (`1.45`); other land units receive +30% (`1.3`).
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {object|null} [unit=null]
 * @returns {number}
 */
export function getSplineRoadSpeedMultiplier(state, x, y, unit = null) {
  const net = state?.splineNet;
  if (!net || !Array.isArray(net.segments) || net.segments.length === 0) return 1.0;
  if (!Array.isArray(net.nodes) || net.nodes.length === 0) return 1.0;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 1.0;
  if (unit && (unit.domain === 'naval' || unit.domain === 'air' || unit.role === 'naval' || unit.role === 'air_ai')) {
    return 1.0;
  }

  const nodesById = new Map();
  for (let i = 0; i < net.nodes.length; i++) {
    const n = net.nodes[i];
    if (n) nodesById.set(n.id, n);
  }

  const rSq = ROAD_SYNERGY_RADIUS * ROAD_SYNERGY_RADIUS;
  for (let i = 0; i < net.segments.length; i++) {
    const seg = net.segments[i];
    if (!seg || (seg.kind || 'road') !== 'road') continue;
    const p0 = nodesById.get(seg.fromNodeId);
    const p3 = nodesById.get(seg.toNodeId);
    if (!p0 || !p3) continue;

    const cp1 = seg.cp1 || p0;
    const cp2 = seg.cp2 || p3;

    const minX = Math.min(p0.x, p3.x, cp1.x, cp2.x) - ROAD_SYNERGY_RADIUS;
    const maxX = Math.max(p0.x, p3.x, cp1.x, cp2.x) + ROAD_SYNERGY_RADIUS;
    if (x < minX || x > maxX) continue;
    const minY = Math.min(p0.y, p3.y, cp1.y, cp2.y) - ROAD_SYNERGY_RADIUS;
    const maxY = Math.max(p0.y, p3.y, cp1.y, cp2.y) + ROAD_SYNERGY_RADIUS;
    if (y < minY || y > maxY) continue;

    const samples = [0, 0.25, 0.5, 0.75, 1];
    for (let s = 0; s < samples.length; s++) {
      const pt = evalCubicBezier(p0, cp1, cp2, p3, samples[s]);
      const dx = pt.x - x;
      const dy = pt.y - y;
      if (dx * dx + dy * dy <= rSq) {
        const isFastClass =
          unit &&
          (WHEELED_OR_MOUNTED_TYPES.has(unit.typeId) || unit.role === 'cavalry');
        return isFastClass ? 1.45 : 1.3;
      }
    }
  }
  return 1.0;
}

const GATEHOUSE_EFFECT_RADIUS = 4.5;
const GATEHOUSE_ALLY_SPEED_MULT = 1.15;
const GATEHOUSE_HOSTILE_SPEED_MULT = 0.55;

function isGatehouseFriendly(state, factionA, factionB) {
  if (factionA == null || factionB == null) return false;
  if (factionA === factionB) return true;
  const dip = state?.civDiplomacy;
  if (!dip || typeof dip !== 'object') return false;
  const a = String(factionA);
  const b = String(factionB);
  const entry =
    dip[`${a}:${b}`] ??
    dip[`${b}:${a}`] ??
    dip[`${a}-${b}`] ??
    dip[`${b}-${a}`] ??
    dip[`${a}_${b}`] ??
    dip[`${b}_${a}`] ??
    dip[a]?.[b] ??
    dip[b]?.[a] ??
    null;
  const status = typeof entry === 'string' ? entry : (entry?.status ?? entry?.state ?? null);
  return status === 'alliance' || status === 'allied' || status === 'peace';
}

/**
 * Compute the transit & defensive speed effect of nearby completed `gatehouse`
 * buildings on a unit or vehicle at `(x, y)` belonging to `factionId`.
 * Allied/friendly traffic passes freely with a +15% speed boost (`1.15`),
 * while hostile units are slowed to `0.55x`.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {number|string|null} factionId
 * @returns {{ speedMult: number, relation: 'allied'|'hostile'|'none', gatehouseId: number|null }}
 */
export function getGatehouseTransitEffect(state, x, y, factionId) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings) || buildings.length === 0) {
    return { speedMult: 1.0, relation: 'none', gatehouseId: null };
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { speedMult: 1.0, relation: 'none', gatehouseId: null };
  }

  const nowTick = Number.isFinite(state?.tick) ? state.tick : 0;
  const rSq = GATEHOUSE_EFFECT_RADIUS * GATEHOUSE_EFFECT_RADIUS;
  let alliedGateId = null;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.typeId !== 'gatehouse' || !b.completed || (Number(b.hp) || 0) <= 0) continue;
    if (Number.isFinite(b.sabotagedUntilTick) && nowTick < b.sabotagedUntilTick) continue;

    const bx = (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5;
    const by = (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5;
    const dx = x - bx;
    const dy = y - by;
    if (dx * dx + dy * dy > rSq) continue;

    if (!isGatehouseFriendly(state, factionId, b.factionId)) {
      return {
        speedMult: GATEHOUSE_HOSTILE_SPEED_MULT,
        relation: 'hostile',
        gatehouseId: b.id ?? null,
      };
    }
    if (alliedGateId == null) alliedGateId = b.id ?? null;
  }

  if (alliedGateId != null) {
    return {
      speedMult: GATEHOUSE_ALLY_SPEED_MULT,
      relation: 'allied',
      gatehouseId: alliedGateId,
    };
  }
  return { speedMult: 1.0, relation: 'none', gatehouseId: null };
}

/**
 * Build a unified Layer 2 spline bridge segment (road or rail) spanning across
 * river or water tiles, marked with `isBridge: true` and `elevated: true`.
 * @param {object} state
 * @param {{ x: number, y: number, z?: number }} start
 * @param {{ x: number, y: number, z?: number }} end
 * @param {{ kind?: 'road'|'rail', lanes?: number, speedLimit?: number, electrified?: boolean, snapDist?: number, clearanceZ?: number }} [opts={}]
 * @returns {{ ok: boolean, nodeIds: number[], segmentIds: number[], totalLength: number, kind: string, isBridge: true }}
 */
export function buildUnifiedBridgeSegment(state, start, end, opts = {}) {
  initSplineNet(state);
  if (
    !start || !end ||
    !Number.isFinite(start.x) || !Number.isFinite(start.y) ||
    !Number.isFinite(end.x) || !Number.isFinite(end.y)
  ) {
    return { ok: false, nodeIds: [], segmentIds: [], totalLength: 0, kind: opts.kind || 'road', isBridge: true };
  }

  const kind = opts.kind === 'rail' ? 'rail' : 'road';
  const clearanceZ = Number.isFinite(opts.clearanceZ) && opts.clearanceZ > 0 ? opts.clearanceZ : 1.5;
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const startPt = { x: start.x, y: start.y, z: Number.isFinite(start.z) ? start.z : 0 };
  const endPt = { x: end.x, y: end.y, z: Number.isFinite(end.z) ? end.z : 0 };
  const points =
    dist > 2.0
      ? [
          startPt,
          { x: (startPt.x + endPt.x) * 0.5, y: (startPt.y + endPt.y) * 0.5, z: clearanceZ },
          endPt,
        ]
      : [startPt, endPt];

  const res = buildSplineChain(state, points, {
    lanes: Number.isFinite(opts.lanes) ? opts.lanes : 2,
    speedLimit: Number.isFinite(opts.speedLimit) ? opts.speedLimit : (kind === 'rail' ? 1.8 : 1.1),
    electrified: Boolean(opts.electrified),
    snapDist: Number.isFinite(opts.snapDist) ? opts.snapDist : 1.2,
    ...opts,
    kind,
    elevated: true,
    isBridge: true,
  });

  if (res.ok && state._civPathCache instanceof Map) {
    state._civPathCache.clear();
  }
  return {
    ...res,
    kind,
    isBridge: true,
  };
}

/**
 * Lazily maintain a non-enumerable node lookup Map on `net` keyed by `net.nodes.length`
 * and `net.nextNodeId` to avoid per-call Map allocations inside pathfinding hot loops.
 * @param {object} net
 * @returns {Map<number, object>}
 */
export function getCachedSplineNodesById(net) {
  const ver = `${net.nodes.length}:${net.nextNodeId || 0}`;
  if (net._nodesByIdCache instanceof Map && net._nodesByIdVer === ver) {
    return net._nodesByIdCache;
  }
  const map = new Map();
  for (let i = 0; i < net.nodes.length; i++) {
    const n = net.nodes[i];
    if (n) map.set(n.id, n);
  }
  Object.defineProperty(net, '_nodesByIdCache', {
    value: map,
    writable: true,
    configurable: true,
    enumerable: false,
  });
  Object.defineProperty(net, '_nodesByIdVer', {
    value: ver,
    writable: true,
    configurable: true,
    enumerable: false,
  });
  return map;
}

/**
 * Return true if `(x, y)` lies within `radius` world units of any Layer 2 spline
 * bridge segment (`isBridge === true`). Uses adaptive arc-length sampling so long
 * bridges (>16 tiles) have zero impassable water gaps.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {number} [radius=1.6]
 * @returns {boolean}
 */
export function hasSplineBridgeAt(state, x, y, radius = 1.6) {
  const net = state?.splineNet;
  if (!net || !Array.isArray(net.segments) || net.segments.length === 0) return false;
  if (!Array.isArray(net.nodes) || net.nodes.length === 0) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

  const nodesById = getCachedSplineNodesById(net);
  const rSq = radius * radius;
  const stepDiv = Math.max(0.5, radius * 0.75);

  for (let i = 0; i < net.segments.length; i++) {
    const seg = net.segments[i];
    if (!seg || !seg.isBridge) continue;
    const p0 = nodesById.get(seg.fromNodeId);
    const p3 = nodesById.get(seg.toNodeId);
    if (!p0 || !p3) continue;

    const cp1 = seg.cp1 || p0;
    const cp2 = seg.cp2 || p3;
    const minX = Math.min(p0.x, p3.x, cp1.x, cp2.x) - radius;
    const maxX = Math.max(p0.x, p3.x, cp1.x, cp2.x) + radius;
    if (x < minX || x > maxX) continue;
    const minY = Math.min(p0.y, p3.y, cp1.y, cp2.y) - radius;
    const maxY = Math.max(p0.y, p3.y, cp1.y, cp2.y) + radius;
    if (y < minY || y > maxY) continue;

    const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
    const segLen = Number.isFinite(seg.length) && seg.length > 0 ? seg.length : chord;
    const steps = Math.max(6, Math.ceil(segLen / stepDiv));

    for (let s = 0; s <= steps; s++) {
      const pt = evalCubicBezier(p0, cp1, cp2, p3, s / steps);
      const dx = pt.x - x;
      const dy = pt.y - y;
      if (dx * dx + dy * dy <= rSq) return true;
    }
  }
  return false;
}
