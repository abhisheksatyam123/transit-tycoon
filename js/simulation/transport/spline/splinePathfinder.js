/**
 * Pure Node-Graph A* pathfinder for Layer 2 continuous spline road & rail networks.
 *
 * Expands only intersection nodes along matching-kind spline segments, making it
 * orders of magnitude faster than tile-grid pathfinding. Zero DOM, zero UI imports.
 */

import { initSplineNet } from './splineNet.js';

/**
 * Compute the Euclidean heuristic distance between two spline nodes.
 * @param {object} a
 * @param {object} b
 * @returns {number}
 */
function heuristic(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
}

/**
 * Find the shortest path between `startNodeId` and `goalNodeId` across spline
 * segments of `kind` ('road' | 'rail') using Node-Graph A* search.
 * @param {object} state
 * @param {number} startNodeId
 * @param {number} goalNodeId
 * @param {string} [kind='road']
 * @returns {{ ok: boolean, hops: Array<{ segmentId: number, fromNodeId: number, toNodeId: number, reversed: boolean, length: number }>, totalLength?: number }}
 */
export function findSplinePath(state, startNodeId, goalNodeId, kind = 'road') {
  const net = initSplineNet(state);
  if (startNodeId == null || goalNodeId == null) {
    return { ok: false, hops: [] };
  }

  const nodesById = new Map();
  for (let i = 0; i < net.nodes.length; i++) {
    const n = net.nodes[i];
    if (n) nodesById.set(n.id, n);
  }

  const startNode = nodesById.get(startNodeId);
  const goalNode = nodesById.get(goalNodeId);
  if (!startNode || !goalNode) {
    return { ok: false, hops: [] };
  }

  if (startNodeId === goalNodeId) {
    return { ok: true, hops: [], totalLength: 0 };
  }

  const segsById = new Map();
  for (let i = 0; i < net.segments.length; i++) {
    const s = net.segments[i];
    if (s) segsById.set(s.id, s);
  }

  const gScore = new Map([[startNodeId, 0]]);
  const fScore = new Map([[startNodeId, heuristic(startNode, goalNode)]]);
  const cameFrom = new Map();
  const closed = new Set();
  const open = [startNodeId];
  const inOpen = new Set([startNodeId]);

  while (open.length > 0) {
    let bestIdx = 0;
    let bestF = fScore.get(open[0]) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const f = fScore.get(open[i]) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }

    const currentId = open.splice(bestIdx, 1)[0];
    inOpen.delete(currentId);

    if (currentId === goalNodeId) {
      const hops = [];
      let totalLength = 0;
      let cur = goalNodeId;
      while (cameFrom.has(cur)) {
        const step = cameFrom.get(cur);
        hops.push(step.hop);
        totalLength += step.hop.length;
        cur = step.prevNodeId;
      }
      hops.reverse();
      return { ok: true, hops, totalLength };
    }

    closed.add(currentId);
    const currentNode = nodesById.get(currentId);
    const segIds = currentNode?.segIds;
    if (!Array.isArray(segIds)) continue;

    const currentG = gScore.get(currentId) ?? Infinity;

    for (let i = 0; i < segIds.length; i++) {
      const seg = segsById.get(segIds[i]);
      if (!seg) continue;
      if (kind && seg.kind !== kind) continue;

      const reversed = seg.toNodeId === currentId;
      const neighborId = reversed ? seg.fromNodeId : seg.toNodeId;
      if (closed.has(neighborId)) continue;

      const neighborNode = nodesById.get(neighborId);
      if (!neighborNode) continue;

      const segLen = Number.isFinite(seg.length) && seg.length > 0 ? seg.length : 1e-3;
      const tentativeG = currentG + segLen;

      if (tentativeG < (gScore.get(neighborId) ?? Infinity)) {
        cameFrom.set(neighborId, {
          prevNodeId: currentId,
          hop: {
            segmentId: seg.id,
            fromNodeId: currentId,
            toNodeId: neighborId,
            reversed,
            length: segLen,
          },
        });
        gScore.set(neighborId, tentativeG);
        fScore.set(neighborId, tentativeG + heuristic(neighborNode, goalNode));
        if (!inOpen.has(neighborId)) {
          open.push(neighborId);
          inOpen.add(neighborId);
        }
      }
    }
  }

  return { ok: false, hops: [] };
}
