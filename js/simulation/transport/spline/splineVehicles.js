/**
 * Pure continuous spline vehicle & articulated multi-car train simulation module.
 *
 * Advances vehicles at exact constant arc-length speed along cubic Bézier spline
 * hops, handles route looping/reversing at termini, computes exact trailing
 * arc-length poses for every car in a consist, and keeps aboard citizen units
 * synchronized with their vehicle's live world position.
 * Zero DOM, zero UI/renderer imports.
 */

import { campaignSplineVehicleBill, paySplineBill } from './campaignSpline.js';
import { initSplineNet, sampleSplineAtDistance, getGatehouseTransitEffect, getCachedSplineNodesById } from './splineNet.js';
import { findSplinePath } from './splinePathfinder.js';

const DEFAULT_RAIL_CAR_SPACING = 1.15;
const DEFAULT_ROAD_CAR_SPACING = 0.9;
const DEFAULT_ROAD_CAPACITY = 16;
const DEFAULT_RAIL_CAPACITY = 48;

/**
 * Resolve default passenger capacity for a spline vehicle kind.
 * @param {string} kind
 * @returns {number}
 */
function defaultCapacityForKind(kind) {
  return kind === 'rail' ? DEFAULT_RAIL_CAPACITY : DEFAULT_ROAD_CAPACITY;
}

/**
 * Build fast lookup maps for spline nodes and segments.
 * @param {object} net
 * @returns {{ nodesById: Map<number, object>, segsById: Map<number, object> }}
 */
function buildNetMaps(net) {
  const nodesById = new Map();
  for (let i = 0; i < net.nodes.length; i++) {
    const n = net.nodes[i];
    if (n) nodesById.set(n.id, n);
  }
  const segsById = new Map();
  for (let i = 0; i < net.segments.length; i++) {
    const s = net.segments[i];
    if (s) segsById.set(s.id, s);
  }
  return { nodesById, segsById };
}

/**
 * Compute the live continuous world position and heading of a spline vehicle.
 * Reuses the exact arc-length cubic Bézier sampling along the active hop when
 * available, falling back to the vehicle's stored coordinates.
 * @param {object} state
 * @param {object} vehicle
 * @returns {{ x: number, y: number, z: number, angle: number }}
 */
export function getSplineVehicleWorldPos(state, vehicle) {
  if (!vehicle) {
    return { x: 0, y: 0, z: 0, angle: 0 };
  }

  const fallback = {
    x: Number.isFinite(vehicle.x) ? vehicle.x : 0,
    y: Number.isFinite(vehicle.y) ? vehicle.y : 0,
    z: Number.isFinite(vehicle.z) ? vehicle.z : 0,
    angle: Number.isFinite(vehicle.angle) ? vehicle.angle : 0,
  };

  const net = state?.splineNet;
  if (
    !net ||
    !Array.isArray(net.nodes) ||
    !Array.isArray(net.segments) ||
    !Array.isArray(vehicle.hops) ||
    vehicle.hops.length === 0
  ) {
    return fallback;
  }

  const clampedHopIdx = Math.max(0, Math.min(vehicle.hops.length - 1, vehicle.hopIndex || 0));
  const leadHop = vehicle.hops[clampedHopIdx];
  if (!leadHop) return fallback;

  let leadSeg = null;
  for (let i = 0; i < net.segments.length; i++) {
    const s = net.segments[i];
    if (s && s.id === leadHop.segmentId) {
      leadSeg = s;
      break;
    }
  }
  if (!leadSeg) return fallback;

  const nodesById = getCachedSplineNodesById(net);
  const fromNode = nodesById.get(leadSeg.fromNodeId);
  const toNode = nodesById.get(leadSeg.toNodeId);
  if (!fromNode || !toNode) return fallback;

  const pose = sampleSplineAtDistance(leadSeg, nodesById, vehicle.distOnHop || 0, leadHop.reversed);
  return { x: pose.x, y: pose.y, z: pose.z, angle: pose.angle };
}

/**
 * Sample a vehicle's lead pose and all trailing `carPoses` at exact trailing
 * arc-length offsets along its active hop chain.
 * @param {object} v
 * @param {Map<number, object>} nodesById
 * @param {Map<number, object>} segsById
 */
function updateVehiclePoses(v, nodesById, segsById) {
  if (!Array.isArray(v.hops) || v.hops.length === 0) {
    v.carPoses = [{ x: v.x, y: v.y, z: v.z, angle: v.angle }];
    return;
  }

  const clampedHopIdx = Math.max(0, Math.min(v.hops.length - 1, v.hopIndex));
  const leadHop = v.hops[clampedHopIdx];
  const leadSeg = segsById.get(leadHop.segmentId);
  if (!leadSeg) return;

  const leadPose = sampleSplineAtDistance(leadSeg, nodesById, v.distOnHop, leadHop.reversed);
  v.x = leadPose.x;
  v.y = leadPose.y;
  v.z = leadPose.z;
  v.angle = leadPose.angle;

  const carCount = Math.max(1, Math.round(v.cars || 1));
  const spacing =
    Number.isFinite(v.carSpacing) && v.carSpacing > 0
      ? v.carSpacing
      : v.kind === 'rail'
        ? DEFAULT_RAIL_CAR_SPACING
        : DEFAULT_ROAD_CAR_SPACING;

  const poses = new Array(carCount);
  poses[0] = { x: leadPose.x, y: leadPose.y, z: leadPose.z, angle: leadPose.angle };

  for (let c = 1; c < carCount; c++) {
    let hIdx = clampedHopIdx;
    let d = v.distOnHop - c * spacing;

    while (d < 0 && hIdx > 0) {
      hIdx -= 1;
      const prevHop = v.hops[hIdx];
      const prevLen = Number.isFinite(prevHop?.length) ? prevHop.length : 0;
      d += prevLen;
    }

    const hop = v.hops[hIdx];
    const seg = segsById.get(hop.segmentId);
    if (!seg) {
      poses[c] = { x: leadPose.x, y: leadPose.y, z: leadPose.z, angle: leadPose.angle };
      continue;
    }

    if (d >= 0) {
      const p = sampleSplineAtDistance(seg, nodesById, d, hop.reversed);
      poses[c] = { x: p.x, y: p.y, z: p.z, angle: p.angle };
    } else {
      // Smoothly extrapolate behind hop 0 along its starting tangent so trailing
      // cars remain spaced cleanly before clearing the origin node.
      const startPose = sampleSplineAtDistance(seg, nodesById, 0, hop.reversed);
      const back = -d;
      poses[c] = {
        x: startPose.x - Math.cos(startPose.angle) * back,
        y: startPose.y - Math.sin(startPose.angle) * back,
        z: startPose.z,
        angle: startPose.angle,
      };
    }
  }

  v.carPoses = poses;
}

/**
 * Synchronize every riding citizen unit's `(x, y)` with their spline vehicle's
 * live continuous position and prune any dead or detached passenger IDs.
 * @param {object} v
 * @param {Map<number, object>} unitsById
 */
function syncVehiclePassengers(v, unitsById) {
  if (!Array.isArray(v.passengers) || v.passengers.length === 0) return;

  const active = [];
  for (let i = 0; i < v.passengers.length; i++) {
    const uid = v.passengers[i];
    const u = unitsById.get(uid);
    if (!u || u.action === 'dead' || u.ridingSplineVehicleId !== v.id) {
      continue;
    }
    u.x = v.x;
    u.y = v.y;
    u.vx = 0;
    u.vy = 0;
    active.push(uid);
  }
  v.passengers = active;
}

/**
 * Spawn a continuous spline vehicle (road vehicle or multi-car train), compute its
 * initial A* spline path, and register it in `state.splineNet.vehicles`.
 * @param {object} state
 * @param {{ kind?: string, name?: string, startNodeId: number, destNodeId: number, speed?: number, cars?: number, color?: string, routeNodeIds?: number[], carSpacing?: number, capacity?: number, passengers?: number[] }} spec
 * @returns {object}
 */
export function spawnSplineVehicle(
  state,
  {
    kind = 'road',
    vehicleType,
    modelId,
    name,
    startNodeId,
    destNodeId,
    speed = 0.12,
    cars = 1,
    color,
    routeNodeIds,
    carSpacing,
    capacity,
    passengers,
    chargeAs,
    factionId,
  } = {},
) {
  const net = initSplineNet(state);
  let resolvedStart = startNodeId;
  let resolvedDest = destNodeId;
  if ((!Array.isArray(routeNodeIds) || routeNodeIds.length < 2) && (resolvedStart == null || resolvedDest == null)) {
    const matchingSeg = net.segments.find((s) => s && (s.kind || 'road') === kind) || net.segments[0];
    if (matchingSeg) {
      resolvedStart = matchingSeg.fromNodeId ?? matchingSeg.a;
      resolvedDest = matchingSeg.toNodeId ?? matchingSeg.b;
    }
  }
  const route =
    Array.isArray(routeNodeIds) && routeNodeIds.length >= 2
      ? routeNodeIds.slice()
      : [resolvedStart, resolvedDest];

  const firstFrom = route[0];
  const firstTo = route[1];
  const { nodesById, segsById } = buildNetMaps(net);
  const startNode = nodesById.get(firstFrom);
  const hasMatchingSeg = net.segments.some((s) => s && (s.kind || 'road') === kind);
  if (!startNode || !hasMatchingSeg) {
    return null;
  }

  const bill = campaignSplineVehicleBill(state, { kind, type: chargeAs || vehicleType, modelId, cars, factionId });
  if (!bill.ok) return { ok: false, error: bill.error, reason: bill.reason };

  const path = findSplinePath(state, firstFrom, firstTo, kind);
  paySplineBill(state, bill);
  const id = net.nextVehId++;

  const vehicle = {
    id,
    kind,
    ...(typeof vehicleType === 'string' && vehicleType ? { vehicleType } : {}),
    ...(typeof modelId === 'string' && modelId ? { modelId } : {}),
    name: name || `${kind === 'rail' ? 'Spline Train' : 'Spline Bus'} #${id}`,
    color: color || (kind === 'rail' ? '#2563eb' : '#f59e0b'),
    speed: Number.isFinite(speed) && speed > 0 ? speed : 0.12,
    cars: Math.max(1, Math.round(cars || 1)),
    capacity:
      Number.isFinite(capacity) && capacity > 0
        ? Math.round(capacity)
        : defaultCapacityForKind(kind),
    passengers: Array.isArray(passengers) ? passengers.slice() : [],
    hopIndex: 0,
    distOnHop: 0,
    hops: path.ok ? path.hops : [],
    routeNodeIds: route,
    routeIdx: route.length > 1 ? 1 : 0,
    x: startNode ? startNode.x : 0,
    y: startNode ? startNode.y : 0,
    z: startNode ? startNode.z || 0 : 0,
    angle: 0,
    carPoses: [],
  };

  if (Number.isFinite(carSpacing) && carSpacing > 0) {
    vehicle.carSpacing = carSpacing;
  }

  updateVehiclePoses(vehicle, nodesById, segsById);
  net.vehicles.push(vehicle);
  return vehicle;
}

/**
 * Advance all spline vehicles by their configured arc-length speed for one tick,
 * transitioning smoothly across hops, looping/reversing between `routeNodeIds`,
 * updating every vehicle's `carPoses`, and syncing riding citizen positions.
 * @param {object} state
 */
export function tickSplineVehicles(state) {
  const net = initSplineNet(state);
  if (net.vehicles.length === 0) return;

  const { nodesById, segsById } = buildNetMaps(net);
  let unitsById = null;
  const ensureUnitsMap = () => {
    if (unitsById) return unitsById;
    unitsById = new Map();
    const list = state?.civUnits;
    if (Array.isArray(list)) {
      for (let k = 0; k < list.length; k++) {
        const u = list[k];
        if (u) unitsById.set(u.id, u);
      }
    }
    return unitsById;
  };

  for (let i = 0; i < net.vehicles.length; i++) {
    const v = net.vehicles[i];
    if (!v) continue;

    if (!Array.isArray(v.passengers)) v.passengers = [];
    if (!Number.isFinite(v.capacity) || v.capacity <= 0) {
      v.capacity = defaultCapacityForKind(v.kind);
    }

    if (!Array.isArray(v.hops) || v.hops.length === 0) {
      if (Array.isArray(v.routeNodeIds) && v.routeNodeIds.length >= 2) {
        const curIdx = ((v.routeIdx || 0) - 1 + v.routeNodeIds.length) % v.routeNodeIds.length;
        const fromId = v.routeNodeIds[curIdx];
        const toId = v.routeNodeIds[v.routeIdx % v.routeNodeIds.length];
        const retry = findSplinePath(state, fromId, toId, v.kind);
        if (retry.ok && retry.hops.length > 0) {
          v.hops = retry.hops;
          v.hopIndex = 0;
          v.distOnHop = 0;
        }
      }
      if (!Array.isArray(v.hops) || v.hops.length === 0) {
        if (v.passengers.length > 0) syncVehiclePassengers(v, ensureUnitsMap());
        continue;
      }
    }

    const baseStepSpeed = Number.isFinite(v.speed) && v.speed > 0 ? v.speed : 0.12;
    const gateEffect = getGatehouseTransitEffect(state, v.x, v.y, v.factionId ?? 1);
    const stepSpeed = baseStepSpeed * gateEffect.speedMult;
    v.distOnHop += stepSpeed;

    let guard = 0;
    while (guard++ < 32 && v.hopIndex < v.hops.length) {
      const hop = v.hops[v.hopIndex];
      const seg = segsById.get(hop.segmentId);
      const hopLen = Number.isFinite(seg?.length) && seg.length > 0 ? seg.length : hop.length || 0;

      if (!Number.isFinite(hopLen) || hopLen <= 1e-6) {
        v.hopIndex += 1;
        break;
      }

      if (v.distOnHop < hopLen) break;

      v.distOnHop -= hopLen;
      v.hopIndex += 1;

      if (v.hopIndex >= v.hops.length) {
        const arrivedNodeId = hop.toNodeId;
        v._arrivalsPending = (v._arrivalsPending || 0) + 1;
        v.totalTrips = (v.totalTrips || 0) + 1;
        v.lastArrivedNodeId = arrivedNodeId;
        let rerouted = false;

        if (Array.isArray(v.routeNodeIds) && v.routeNodeIds.length >= 2) {
          const nextRouteIdx = ((v.routeIdx || 0) + 1) % v.routeNodeIds.length;
          const nextDestId = v.routeNodeIds[nextRouteIdx];
          const nextPath = findSplinePath(state, arrivedNodeId, nextDestId, v.kind);
          if (nextPath.ok && nextPath.hops.length > 0) {
            v.routeIdx = nextRouteIdx;
            v.hops = nextPath.hops;
            v.hopIndex = 0;
            rerouted = true;
          }
        }

        if (!rerouted) {
          // Reverse along the existing hops as a graceful fallback.
          v.hops = v.hops
            .slice()
            .reverse()
            .map((h) => ({
              segmentId: h.segmentId,
              fromNodeId: h.toNodeId,
              toNodeId: h.fromNodeId,
              reversed: !h.reversed,
              length: h.length,
            }));
          v.hopIndex = 0;
          v.distOnHop = Math.min(v.distOnHop, v.hops[0]?.length || 0);
        }
      }
    }

    updateVehiclePoses(v, nodesById, segsById);
    if (v.passengers.length > 0) {
      syncVehiclePassengers(v, ensureUnitsMap());
    }
  }
}
