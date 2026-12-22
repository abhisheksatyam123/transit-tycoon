/**
 * Civ+RTS individual citizen transit bridge: connects civilian daily commutes
 * with both tile-based passenger vehicles (buses, trams, trains, ships, aircraft)
 * and Layer 2 continuous cubic Bézier spline vehicles (`state.splineNet`).
 *
 * Pure simulation module: zero DOM, zero renderer/UI imports, zero circular imports.
 */

import { getCivUnit, getCivBuilding, initCivState } from '../../civ/units/civUnits.js';
import { getDayHour } from '../../world/dayCycle.js';
import {
  initSplineNet,
  buildSplineChain,
  getSplineRoadSpeedMultiplier,
  buildUnifiedBridgeSegment as buildUnifiedBridgeSegmentNet,
  hasSplineBridgeAt,
  getCachedSplineNodesById,
} from './splineNet.js';
import { creditCompany } from '../../company/economy.js';
import { campaignCraftBill, paySplineBill } from './campaignSpline.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { findSplinePath } from './splinePathfinder.js';
import { invalidateCivPathCache } from '../../civ/units/civPathfinder.js';
import { getSplineVehicleWorldPos, spawnSplineVehicle } from './splineVehicles.js';
import { getCivFaction, allocCivId } from '../../civ/units/civUnits.js';

const REBUILD_INTERVAL_TICKS = 30;
const WAIT_TIMEOUT_TICKS = 240;
const STATION_ARRIVAL_DIST = 2.0;
const LONG_COMMUTE_DIST = 10;
const MIN_COMMUTE_DIST = 3;
const SPLINE_HUB_BOARD_DIST = 3.0;
const SPLINE_VEHICLE_BOARD_DIST = 2.5;
const SPLINE_DISEMBARK_DIST = 2.5;
const DEFAULT_SPLINE_ROAD_CAP = 16;
const DEFAULT_SPLINE_RAIL_CAP = 48;
const CIVILIAN_ROLES = new Set(['civilian', 'villager', 'worker', 'builder', 'gatherer']);

/**
 * Return true if the unit is a civilian role eligible for transit commutes.
 * @param {object|null|undefined} unit
 * @returns {boolean}
 */
function isCivilianUnit(unit) {
  return Boolean(unit && CIVILIAN_ROLES.has(unit.role));
}

/**
 * Return true if the vehicle can carry passengers ('PASS' cargo, passenger consist
 * wagon, or bus/tram road vehicle without a conflicting freight cargoId).
 * @param {object|null|undefined} v
 * @returns {boolean}
 */
function isPassengerVehicle(v) {
  if (!v) return false;
  if (v.cargoId === 'PASS') return true;
  if (Array.isArray(v.consist) && v.consist.some((w) => w && w.cargoId === 'PASS')) {
    return true;
  }
  if (!v.cargoId && (v.roadType === 'bus' || v.roadType === 'tram')) return true;
  return false;
}

/**
 * Extract ordered, non-depot, non-conditional, non-via station IDs from a vehicle's orders.
 * @param {object|null|undefined} v
 * @returns {Array<number|string>}
 */
function vehicleOrderStationIds(v) {
  if (!v || !Array.isArray(v.orders) || v.orders.length < 2) return [];
  const ids = [];
  for (let i = 0; i < v.orders.length; i++) {
    const o = v.orders[i];
    if (
      !o ||
      o.stationId == null ||
      o.depotId != null ||
      o.depot === 'nearest' ||
      o.cond != null ||
      o.stop === 'via'
    ) {
      continue;
    }
    ids.push(o.stationId);
  }
  return ids;
}

/**
 * Look up a station by ID in state.stations.
 * @param {object} state
 * @param {number|string} stationId
 * @returns {object|null}
 */
function getStationById(state, stationId) {
  const stations = state?.stations;
  if (!Array.isArray(stations) || stationId == null) return null;
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (st && st.id === stationId) return st;
  }
  return null;
}

/**
 * Remove a citizen ID from a station's waitingCitizenIds array if present.
 * @param {object|null|undefined} station
 * @param {number} unitId
 */
function removeFromStationWaiting(station, unitId) {
  if (!station || !Array.isArray(station.waitingCitizenIds)) return;
  const idx = station.waitingCitizenIds.indexOf(unitId);
  if (idx !== -1) station.waitingCitizenIds.splice(idx, 1);
}

/**
 * Lazily ensure civStats and civSfxQueue containers exist on state.
 * @param {object} state
 */
function ensureTransitStats(state) {
  if (!state.civStats || typeof state.civStats !== 'object') {
    state.civStats = {};
  }
  if (!Number.isFinite(state.civStats.transitBoardings)) {
    state.civStats.transitBoardings = 0;
  }
  if (!Number.isFinite(state.civStats.transitDeliveries)) {
    state.civStats.transitDeliveries = 0;
  }
  if (!Array.isArray(state.civSfxQueue)) {
    state.civSfxQueue = [];
  }
}

/**
 * Compute the center coordinates of a Civ+RTS building.
 * @param {object} b
 * @returns {{ x: number, y: number }}
 */
function buildingCenter(b) {
  const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 2;
  const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 2;
  return { x: b.x + w * 0.5, y: b.y + h * 0.5 };
}

/**
 * Resolve a spline vehicle's effective passenger capacity.
 * @param {object} v
 * @returns {number}
 */
function splineVehicleCapacity(v) {
  if (Number.isFinite(v?.capacity) && v.capacity > 0) return Math.round(v.capacity);
  return v?.kind === 'rail' ? DEFAULT_SPLINE_RAIL_CAP : DEFAULT_SPLINE_ROAD_CAP;
}

/**
 * Collect unique node IDs served by a spline vehicle (from routeNodeIds and active hops).
 * @param {object} v
 * @returns {number[]}
 */
function splineVehicleNodeIds(v) {
  const ids = [];
  if (Array.isArray(v?.routeNodeIds)) {
    for (let i = 0; i < v.routeNodeIds.length; i++) {
      const id = v.routeNodeIds[i];
      if (id != null && !ids.includes(id)) ids.push(id);
    }
  }
  if (Array.isArray(v?.hops)) {
    for (let i = 0; i < v.hops.length; i++) {
      const h = v.hops[i];
      if (!h) continue;
      if (h.fromNodeId != null && !ids.includes(h.fromNodeId)) ids.push(h.fromNodeId);
      if (h.toNodeId != null && !ids.includes(h.toNodeId)) ids.push(h.toNodeId);
    }
  }
  return ids;
}

/**
 * Resolve the commute building destination for a civilian unit based on time of day
 * and distance from home/work.
 * @param {object} state
 * @param {object} u
 * @param {number} hour
 * @param {boolean} isMorning
 * @param {boolean} isEvening
 * @returns {object|null}
 */
function resolveCommuteBuilding(state, u, hour, isMorning, isEvening) {
  let destBuilding = null;
  if (isMorning) {
    const work = u.workBuildingId != null ? getCivBuilding(state, u.workBuildingId) : null;
    if (work && work.hp > 0) destBuilding = work;
  } else if (isEvening) {
    const home = u.homeBuildingId != null ? getCivBuilding(state, u.homeBuildingId) : null;
    if (home && home.hp > 0) destBuilding = home;
  }

  if (!destBuilding) {
    const work = u.workBuildingId != null ? getCivBuilding(state, u.workBuildingId) : null;
    const home = u.homeBuildingId != null ? getCivBuilding(state, u.homeBuildingId) : null;
    const first = hour >= 10.5 && hour < 16.5 ? work : home;
    const second = hour >= 10.5 && hour < 16.5 ? home : work;

    if (first && first.hp > 0) {
      const c = buildingCenter(first);
      if (Math.hypot(c.x - u.x, c.y - u.y) > LONG_COMMUTE_DIST) destBuilding = first;
    }
    if (!destBuilding && second && second.hp > 0) {
      const c = buildingCenter(second);
      if (Math.hypot(c.x - u.x, c.y - u.y) > LONG_COMMUTE_DIST) destBuilding = second;
    }
  }

  return destBuilding;
}

/**
 * Remove a citizen ID from a spline vehicle's `passengers` array if present.
 * @param {object|null|undefined} v
 * @param {number} unitId
 */
function removeFromSplinePassengers(v, unitId) {
  if (!v || !Array.isArray(v.passengers)) return;
  const idx = v.passengers.indexOf(unitId);
  if (idx !== -1) v.passengers.splice(idx, 1);
}

/**
 * Scan active passenger-capable vehicles with >= 2 orders and build a
 * station-to-station reachability map (`stationId -> Set<destStationId>`),
 * cached on `state._civTransitGraph` with `lastBuildTick`.
 * @param {object} state
 * @returns {{ adj: Map<number|string, Set<number|string>>, lastBuildTick: number }}
 */
const MAX_SFX_QUEUE = 20;

function pushCappedSfx(state, cue) {
  if (!state || typeof state !== 'object') return;
  if (!Array.isArray(state.civSfxQueue)) state.civSfxQueue = [];
  state.civSfxQueue.push(cue);
  if (state.civSfxQueue.length > MAX_SFX_QUEUE) {
    state.civSfxQueue.splice(0, state.civSfxQueue.length - MAX_SFX_QUEUE);
  }
}

export function rebuildTransitReachability(state) {
  const adj = new Map();
  const vehicles = state?.vehicles;
  if (Array.isArray(vehicles)) {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!isPassengerVehicle(v)) continue;
      const stationIds = vehicleOrderStationIds(v);
      if (stationIds.length < 2) continue;

      const unique = [];
      for (let j = 0; j < stationIds.length; j++) {
        if (!unique.includes(stationIds[j])) unique.push(stationIds[j]);
      }
      if (unique.length < 2) continue;

      for (let a = 0; a < unique.length; a++) {
        const fromId = unique[a];
        let dests = adj.get(fromId);
        if (!dests) {
          dests = new Set();
          adj.set(fromId, dests);
        }
        for (let b = 0; b < unique.length; b++) {
          if (a === b) continue;
          dests.add(unique[b]);
        }
      }
    }
  }

  const graph = {
    adj,
    lastBuildTick: Number.isFinite(state?.tick) ? state.tick : 0,
  };
  if (state && typeof state === 'object') {
    state._civTransitGraph = graph;
  }
  return graph;
}

/**
 * Find a reachable origin station within `maxWalkDist` of `(fromX, fromY)` and
 * destination station within `maxWalkDist` of `(toX, toY)`.
 * @param {object} state
 * @param {number} fromX
 * @param {number} fromY
 * @param {number} toX
 * @param {number} toY
 * @param {number} [maxWalkDist=12]
 * @returns {{ originStationId: number|string, destStationId: number|string, originX: number, originY: number, destX: number, destY: number }|null}
 */
export function findTransitRouteForCitizen(state, fromX, fromY, toX, toY, maxWalkDist = 12) {
  if (
    !state ||
    !Array.isArray(state.stations) ||
    state.stations.length < 2 ||
    !Number.isFinite(fromX) ||
    !Number.isFinite(fromY) ||
    !Number.isFinite(toX) ||
    !Number.isFinite(toY)
  ) {
    return null;
  }

  const graph =
    state._civTransitGraph && state._civTransitGraph.adj instanceof Map
      ? state._civTransitGraph
      : rebuildTransitReachability(state);
  const { adj } = graph;
  if (adj.size === 0) return null;

  const limit = Number.isFinite(maxWalkDist) && maxWalkDist > 0 ? maxWalkDist : 12;
  const originCandidates = [];
  const destCandidates = [];

  for (let i = 0; i < state.stations.length; i++) {
    const st = state.stations[i];
    if (!st || !Number.isFinite(st.x) || !Number.isFinite(st.y)) continue;
    const sx = st.x + 0.5;
    const sy = st.y + 0.5;

    if (adj.has(st.id)) {
      const dOrigin = Math.hypot(sx - fromX, sy - fromY);
      if (dOrigin <= limit) {
        originCandidates.push({ st, sx, sy, dist: dOrigin });
      }
    }

    const dDest = Math.hypot(sx - toX, sy - toY);
    if (dDest <= limit) {
      destCandidates.push({ st, sx, sy, dist: dDest });
    }
  }

  if (originCandidates.length === 0 || destCandidates.length === 0) return null;

  let best = null;
  let bestWalkDist = Infinity;

  for (let i = 0; i < originCandidates.length; i++) {
    const o = originCandidates[i];
    const reachable = adj.get(o.st.id);
    if (!reachable || reachable.size === 0) continue;

    for (let j = 0; j < destCandidates.length; j++) {
      const d = destCandidates[j];
      if (o.st.id === d.st.id) continue;
      if (!reachable.has(d.st.id)) continue;

      const totalWalk = o.dist + d.dist;
      if (totalWalk < bestWalkDist) {
        bestWalkDist = totalWalk;
        best = {
          originStationId: o.st.id,
          destStationId: d.st.id,
          originX: o.sx,
          originY: o.sy,
          destX: d.sx,
          destY: d.sy,
        };
      }
    }
  }

  return best;
}

/**
 * Advance Layer 2 continuous spline vehicle boarding, riding sync, and
 * disembarking for individual Civ+RTS citizens.
 * @param {object} state
 * @returns {{ boarded: number, disembarked: number }}
 */
export function tickSplineCitizenTransit(state) {
  const result = { boarded: 0, disembarked: 0 };
  if (!state || !state.settings?.civRtsMode) return result;

  const net = state.splineNet;
  if (!net || !Array.isArray(net.nodes) || !Array.isArray(net.vehicles)) return result;
  if (net.nodes.length === 0 || net.vehicles.length === 0) return result;

  initCivState(state);
  const units = state.civUnits;
  if (!Array.isArray(units) || units.length === 0) return result;

  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  const hour = getDayHour(state);
  const isMorning = hour >= 5.5 && hour < 10.5;
  const isEvening = hour >= 16.5 && hour < 21.5;

  const nodesById = new Map();
  for (let i = 0; i < net.nodes.length; i++) {
    const n = net.nodes[i];
    if (n && Number.isFinite(n.x) && Number.isFinite(n.y)) {
      nodesById.set(n.id, n);
    }
  }
  if (nodesById.size === 0) return result;

  const vehiclesById = new Map();
  const vehiclePosById = new Map();
  for (let i = 0; i < net.vehicles.length; i++) {
    const v = net.vehicles[i];
    if (!v) continue;
    vehiclesById.set(v.id, v);
    vehiclePosById.set(v.id, getSplineVehicleWorldPos(state, v));
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || !isCivilianUnit(u)) continue;

    // 1. Citizen currently riding a Layer 2 spline vehicle: sync position and check disembark.
    if (u.ridingSplineVehicleId != null) {
      const v = vehiclesById.get(u.ridingSplineVehicleId);
      const st = u.splineTransit || null;
      const finalX = st && Number.isFinite(st.finalX) ? st.finalX : null;
      const finalY = st && Number.isFinite(st.finalY) ? st.finalY : null;

      if (!v) {
        u.ridingSplineVehicleId = null;
        u.vehicleId = null;
        u.splineTransit = null;
        if (finalX != null && finalY != null) {
          u.targetX = finalX;
          u.targetY = finalY;
          u.action = 'walk';
        } else {
          u.action = 'idle';
        }
        continue;
      }

      const vPos = vehiclePosById.get(v.id) || getSplineVehicleWorldPos(state, v);
      u.x = vPos.x;
      u.y = vPos.y;
      u.vx = 0;
      u.vy = 0;

      let shouldDisembark = false;

      // Disembark if within 2.5 tiles of final destination.
      if (finalX != null && finalY != null) {
        if (Math.hypot(vPos.x - finalX, vPos.y - finalY) <= SPLINE_DISEMBARK_DIST) {
          shouldDisembark = true;
        }
      }

      // Disembark if vehicle reached the citizen's destination hub node.
      if (!shouldDisembark && st && st.destNodeId != null) {
        const destNode = nodesById.get(st.destNodeId);
        if (
          destNode &&
          destNode.id !== st.boardNodeId &&
          Math.hypot(vPos.x - destNode.x, vPos.y - destNode.y) <= SPLINE_DISEMBARK_DIST
        ) {
          shouldDisembark = true;
        }
      }

      // Disembark if vehicle reached the other end of its spline segment (a non-boarding hub node).
      if (!shouldDisembark && st && tick > (st.boardedTick ?? -1)) {
        const boardNode = st.boardNodeId != null ? nodesById.get(st.boardNodeId) : null;
        const boardDistToFinal =
          boardNode && finalX != null && finalY != null
            ? Math.hypot(boardNode.x - finalX, boardNode.y - finalY)
            : Infinity;

        const vNodeIds = splineVehicleNodeIds(v);
        for (let k = 0; k < vNodeIds.length; k++) {
          const nid = vNodeIds[k];
          if (nid === st.boardNodeId) continue;
          const node = nodesById.get(nid);
          if (!node) continue;
          if (Math.hypot(vPos.x - node.x, vPos.y - node.y) <= SPLINE_DISEMBARK_DIST) {
            if (
              finalX == null ||
              finalY == null ||
              Math.hypot(node.x - finalX, node.y - finalY) < boardDistToFinal
            ) {
              shouldDisembark = true;
              break;
            }
          }
        }
      }

      if (!st) {
        shouldDisembark = true;
      }

      if (shouldDisembark) {
        removeFromSplinePassengers(v, u.id);
        u.x = vPos.x;
        u.y = vPos.y;
        u.vx = 0;
        u.vy = 0;
        u.ridingSplineVehicleId = null;
        u.vehicleId = null;
        u.targetX = finalX != null ? finalX : vPos.x;
        u.targetY = finalY != null ? finalY : vPos.y;
        u.splineTransit = null;
        u.action = 'walk';
        ensureTransitStats(state);
        state.civStats.transitDeliveries += 1;
        result.disembarked += 1;
      }
      continue;
    }

    // 2. Skip citizens already riding tile vehicles, waiting for tile transit, sleeping, or player-ordered.
    if (
      u.action === 'riding' ||
      u.action === 'wait_transit' ||
      u.action === 'sleep' ||
      u.playerOrdered ||
      u.insideBuildingId != null ||
      u.transit != null
    ) {
      continue;
    }

    // Determine citizen's active walking destination (walk target or work/home commute).
    let finalX = null;
    let finalY = null;
    if (u.action === 'walk' && Number.isFinite(u.targetX) && Number.isFinite(u.targetY)) {
      finalX = u.targetX;
      finalY = u.targetY;
    } else {
      const destBuilding = resolveCommuteBuilding(state, u, hour, isMorning, isEvening);
      if (destBuilding) {
        const c = buildingCenter(destBuilding);
        finalX = c.x;
        finalY = c.y;
      }
    }

    if (finalX == null || finalY == null) continue;
    const directDist = Math.hypot(finalX - u.x, finalY - u.y);
    if (directDist <= SPLINE_DISEMBARK_DIST) continue;

    // Check if citizen is within 3.0 tiles of a spline hub/stop node.
    let nearestHub = null;
    let nearestHubDist = SPLINE_HUB_BOARD_DIST;
    for (let j = 0; j < net.nodes.length; j++) {
      const node = net.nodes[j];
      if (!node || !Number.isFinite(node.x) || !Number.isFinite(node.y)) continue;
      const d = Math.hypot(node.x - u.x, node.y - u.y);
      if (d <= nearestHubDist) {
        nearestHubDist = d;
        nearestHub = node;
      }
    }
    if (!nearestHub) continue;

    const hubDistToFinal = Math.hypot(nearestHub.x - finalX, nearestHub.y - finalY);

    // Find an active spline vehicle within 2.5 tiles with free capacity heading toward destination.
    let chosenVeh = null;
    let chosenDestNode = null;
    let bestDestDist = hubDistToFinal;

    for (let j = 0; j < net.vehicles.length; j++) {
      const v = net.vehicles[j];
      if (!v) continue;

      const cap = splineVehicleCapacity(v);
      const aboard = Array.isArray(v.passengers) ? v.passengers.length : 0;
      if (aboard >= cap) continue;

      const vPos = vehiclePosById.get(v.id);
      if (!vPos) continue;

      const distVehToHub = Math.hypot(vPos.x - nearestHub.x, vPos.y - nearestHub.y);
      const distVehToUnit = Math.hypot(vPos.x - u.x, vPos.y - u.y);
      if (distVehToHub > SPLINE_VEHICLE_BOARD_DIST && distVehToUnit > SPLINE_VEHICLE_BOARD_DIST) {
        continue;
      }

      const vNodeIds = splineVehicleNodeIds(v);
      if (vNodeIds.length < 2) continue;

      for (let k = 0; k < vNodeIds.length; k++) {
        const nid = vNodeIds[k];
        if (nid === nearestHub.id) continue;
        const candidateNode = nodesById.get(nid);
        if (!candidateNode) continue;
        const dFinal = Math.hypot(candidateNode.x - finalX, candidateNode.y - finalY);
        if (dFinal < bestDestDist) {
          bestDestDist = dFinal;
          chosenVeh = v;
          chosenDestNode = candidateNode;
        }
      }
    }

    if (!chosenVeh || !chosenDestNode) continue;

    const boardPos = vehiclePosById.get(chosenVeh.id) || getSplineVehicleWorldPos(state, chosenVeh);
    if (!Array.isArray(chosenVeh.passengers)) chosenVeh.passengers = [];
    if (!chosenVeh.passengers.includes(u.id)) {
      chosenVeh.passengers.push(u.id);
    }

    u.ridingSplineVehicleId = chosenVeh.id;
    u.vehicleId = null;
    u.action = 'riding';
    u.x = boardPos.x;
    u.y = boardPos.y;
    u.vx = 0;
    u.vy = 0;
    u.targetX = null;
    u.targetY = null;
    u.splineTransit = {
      boardNodeId: nearestHub.id,
      destNodeId: chosenDestNode.id,
      finalX,
      finalY,
      boardedTick: tick,
    };

    ensureTransitStats(state);
    state.civStats.transitBoardings += 1;
    pushCappedSfx(state, 'transit_board');
    result.boarded += 1;
  }

  return result;
}

/**
 * Advance individual citizen transit commutes for Civ+RTS mode:
 * - Rebuilds transit reachability every 30 ticks.
 * - Routes civilians via tile-based transit during morning/evening commutes or long trips.
 * - Transitions arriving citizens to `wait_transit` at their origin station.
 * - Times out citizens waiting > 240 ticks so nobody gets permanently stuck.
 * - Advances Layer 2 continuous spline vehicle boarding/riding/disembarking.
 * @param {object} state
 */
export function tickCivTransitCommutes(state) {
  if (!state || !state.settings?.civRtsMode) return;
  initCivState(state);

  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  if (
    !state._civTransitGraph ||
    !(state._civTransitGraph.adj instanceof Map) ||
    tick - (state._civTransitGraph.lastBuildTick ?? -Infinity) >= REBUILD_INTERVAL_TICKS
  ) {
    rebuildTransitReachability(state);
  }

  const hour = getDayHour(state);
  const isMorning = hour >= 5.5 && hour < 10.5;
  const isEvening = hour >= 16.5 && hour < 21.5;

  const units = state.civUnits;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || !isCivilianUnit(u)) continue;

    if (u.action === 'riding' || u.ridingSplineVehicleId != null) {
      continue;
    }

    // Active tile-based transit trip: monitor arrival at origin station and waiting timeout.
    if (u.transit) {
      const originStation = getStationById(state, u.transit.originStationId);

      if (u.playerOrdered) {
        removeFromStationWaiting(originStation, u.id);
        u.transit = null;
        continue;
      }

      const waitedTicks = tick - (Number.isFinite(u.transit.startedTick) ? u.transit.startedTick : tick);
      if (!originStation || waitedTicks > WAIT_TIMEOUT_TICKS) {
        removeFromStationWaiting(originStation, u.id);
        const fx = Number.isFinite(u.transit.finalX) ? u.transit.finalX : u.x;
        const fy = Number.isFinite(u.transit.finalY) ? u.transit.finalY : u.y;
        u.transit = null;
        u.targetX = fx;
        u.targetY = fy;
        u.action = 'walk';
        continue;
      }

      const ox = originStation.x + 0.5;
      const oy = originStation.y + 0.5;
      const distToOrigin = Math.hypot(ox - u.x, oy - u.y);

      if (distToOrigin <= STATION_ARRIVAL_DIST) {
        u.action = 'wait_transit';
        u.vx = 0;
        u.vy = 0;
        u.targetX = null;
        u.targetY = null;
        if (!Array.isArray(originStation.waitingCitizenIds)) {
          originStation.waitingCitizenIds = [];
        }
        if (!originStation.waitingCitizenIds.includes(u.id)) {
          originStation.waitingCitizenIds.push(u.id);
        }
      } else if (u.action !== 'walk') {
        u.targetX = ox;
        u.targetY = oy;
        u.action = 'walk';
      }
      continue;
    }

    // No active transit trip: check if citizen should start a tile-based transit commute.
    if (u.playerOrdered || u.insideBuildingId != null || u.action === 'sleep') continue;

    const destBuilding = resolveCommuteBuilding(state, u, hour, isMorning, isEvening);
    if (!destBuilding) continue;

    const { x: finalX, y: finalY } = buildingCenter(destBuilding);
    const directDist = Math.hypot(finalX - u.x, finalY - u.y);
    if (directDist <= MIN_COMMUTE_DIST) continue;

    const route = findTransitRouteForCitizen(state, u.x, u.y, finalX, finalY);
    if (!route) continue;

    u.transit = {
      originStationId: route.originStationId,
      destStationId: route.destStationId,
      destX: route.destX,
      destY: route.destY,
      finalX,
      finalY,
      vehicleId: null,
      startedTick: tick,
    };
    u.targetX = route.originX;
    u.targetY = route.originY;
    u.action = 'walk';
  }

  // Layer 2 free-form cubic Bézier spline citizen boarding/riding/disembarking & economy/cargo flow.
  if (state.splineNet && Array.isArray(state.splineNet.vehicles) && state.splineNet.vehicles.length > 0) {
    tickSplineCitizenTransit(state);
    tickUnifiedTransitEconomy(state);
  }
  if (state.civRts && Array.isArray(state.civRts.unifiedCrafts) && state.civRts.unifiedCrafts.length > 0) {
    tickUnifiedAirAndNavalTrade(state);
  }
}

/**
 * Board waiting citizens at `station` onto `vehicle` when Civ+RTS mode is active.
 * @param {object} state
 * @param {object} vehicle
 * @param {object} station
 * @returns {number} Number of citizens boarded.
 */
export function boardCitizensOntoVehicle(state, vehicle, station) {
  if (!state?.settings?.civRtsMode || !vehicle || !station) return 0;
  if (!isPassengerVehicle(vehicle)) return 0;
  if (!Array.isArray(station.waitingCitizenIds) || station.waitingCitizenIds.length === 0) {
    return 0;
  }

  const capacity = Number(vehicle.capacity) > 0 ? vehicle.capacity : 0;
  if (capacity <= 0) return 0;

  if (!Array.isArray(vehicle.passengerIds)) vehicle.passengerIds = [];
  let available = capacity - vehicle.passengerIds.length;
  if (available <= 0) return 0;

  const orderStationIds = new Set(vehicleOrderStationIds(vehicle));
  let visitsOtherStation = false;
  for (const sid of orderStationIds) {
    if (sid !== station.id) {
      visitsOtherStation = true;
      break;
    }
  }
  if (!visitsOtherStation) return 0;

  // Partition valid waiting citizens so exact destination matches board first.
  const exactMatches = [];
  const fallbackMatches = [];
  const stillWaiting = [];

  for (let i = 0; i < station.waitingCitizenIds.length; i++) {
    const uid = station.waitingCitizenIds[i];
    const u = getCivUnit(state, uid);
    if (!u || u.action === 'dead' || u.action !== 'wait_transit') {
      continue;
    }
    if (u.transit && u.transit.destStationId != null && orderStationIds.has(u.transit.destStationId)) {
      exactMatches.push(u);
    } else if (vehicle.cargoId === 'PASS' || isPassengerVehicle(vehicle)) {
      fallbackMatches.push(u);
    } else {
      stillWaiting.push(uid);
    }
  }

  const orderedCandidates = exactMatches.concat(fallbackMatches);
  let boarded = 0;

  for (let i = 0; i < orderedCandidates.length; i++) {
    const u = orderedCandidates[i];
    if (available <= 0) {
      stillWaiting.push(u.id);
      continue;
    }
    if (!vehicle.passengerIds.includes(u.id)) {
      vehicle.passengerIds.push(u.id);
    }
    u.action = 'riding';
    u.vehicleId = vehicle.id;
    u.vx = 0;
    u.vy = 0;
    if (u.transit) {
      u.transit.vehicleId = vehicle.id;
    }
    boarded++;
    available--;
  }

  station.waitingCitizenIds = stillWaiting;

  if (boarded > 0) {
    ensureTransitStats(state);
    state.civStats.transitBoardings += boarded;
    pushCappedSfx(state, 'transit_board');
  }

  return boarded;
}

/**
 * Disembark citizens from `vehicle` at `station` when Civ+RTS mode is active.
 * @param {object} state
 * @param {object} vehicle
 * @param {object} station
 * @param {boolean} [forceAll=false]
 * @returns {number} Number of citizens disembarked.
 */
export function disembarkCitizensFromVehicle(state, vehicle, station, forceAll = false) {
  if (!state?.settings?.civRtsMode || !vehicle || !station) return 0;
  if (!Array.isArray(vehicle.passengerIds) || vehicle.passengerIds.length === 0) return 0;

  const sx = station.x + 0.5;
  const sy = station.y + 0.5;
  const remaining = [];
  let disembarked = 0;

  for (let i = 0; i < vehicle.passengerIds.length; i++) {
    const uid = vehicle.passengerIds[i];
    const u = getCivUnit(state, uid);
    if (!u || u.action === 'dead') continue;

    let shouldDisembark = Boolean(forceAll);
    if (!shouldDisembark && u.transit) {
      if (u.transit.destStationId === station.id) {
        shouldDisembark = true;
      } else if (
        station.id !== u.transit.originStationId &&
        Number.isFinite(u.transit.finalX) &&
        Number.isFinite(u.transit.finalY)
      ) {
        const originSt = getStationById(state, u.transit.originStationId);
        if (originSt && Number.isFinite(originSt.x) && Number.isFinite(originSt.y)) {
          const originDist = Math.hypot(
            u.transit.finalX - (originSt.x + 0.5),
            u.transit.finalY - (originSt.y + 0.5),
          );
          const hereDist = Math.hypot(u.transit.finalX - sx, u.transit.finalY - sy);
          if (hereDist < originDist) {
            shouldDisembark = true;
          }
        }
      }
    } else if (!u.transit) {
      shouldDisembark = true;
    }

    if (shouldDisembark) {
      const fx = u.transit && Number.isFinite(u.transit.finalX) ? u.transit.finalX : sx;
      const fy = u.transit && Number.isFinite(u.transit.finalY) ? u.transit.finalY : sy;
      u.x = sx;
      u.y = sy;
      u.vx = 0;
      u.vy = 0;
      u.vehicleId = null;
      u.targetX = fx;
      u.targetY = fy;
      u.transit = null;
      u.action = 'walk';
      disembarked++;
    } else {
      remaining.push(uid);
    }
  }

  vehicle.passengerIds = remaining;

  if (disembarked > 0) {
    ensureTransitStats(state);
    state.civStats.transitDeliveries += disembarked;
  }

  return disembarked;
}

export { getSplineRoadSpeedMultiplier };

const UNIFIED_VEHICLE_PRESETS = Object.freeze({
  train: Object.freeze({
    kind: 'rail',
    speed: 0.24,
    cars: 3,
    capacity: 48,
    color: '#2563eb',
    label: 'Express Train',
    cargoProfile: Object.freeze({ gold: 22, iron: 6, stone: 6, wood: 4 }),
  }),
  bus: Object.freeze({
    kind: 'road',
    speed: 0.16,
    cars: 1,
    capacity: 24,
    color: '#f59e0b',
    label: 'City Bus',
    cargoProfile: Object.freeze({ gold: 14, food: 3 }),
  }),
  truck: Object.freeze({
    kind: 'road',
    speed: 0.14,
    cars: 1,
    capacity: 8,
    color: '#10b981',
    label: 'Freight Truck',
    cargoProfile: Object.freeze({ gold: 12, wood: 8, stone: 6, iron: 4, food: 5 }),
  }),
  car: Object.freeze({
    kind: 'road',
    speed: 0.21,
    cars: 1,
    capacity: 4,
    color: '#ef4444',
    label: 'Motorcar',
    cargoProfile: Object.freeze({ gold: 8 }),
  }),
});

/**
 * Find two connected spline nodes of matching `kind` so unified transit vehicles
 * can be spawned with zero manual node plumbing.
 * @param {object} state
 * @param {string} kind
 * @returns {{ startNodeId: number, destNodeId: number }|null}
 */
function findDefaultSplineEndpoints(state, kind, factionId = null) {
  const net = state?.splineNet;
  if (!net || !Array.isArray(net.segments) || net.segments.length === 0) return null;
  const matchingSegs = net.segments.filter((s) => s && (s.kind || 'road') === kind);
  if (matchingSegs.length === 0) return null;

  let pool = matchingSegs;
  if (factionId != null) {
    const ownedSegs = matchingSegs.filter((s) => s.factionId === factionId);
    if (ownedSegs.length > 0) {
      pool = ownedSegs;
    } else if (Array.isArray(state.civBuildings) && state.civBuildings.length > 0) {
      const cap =
        state.civBuildings.find((b) => b && b.factionId === factionId && b.typeId === 'civic_center' && (Number(b.hp) || 0) > 0) ||
        state.civBuildings.find((b) => b && b.factionId === factionId && (Number(b.hp) || 0) > 0);
      if (cap && Number.isFinite(cap.x) && Number.isFinite(cap.y)) {
        const nodesById = getCachedSplineNodesById(net);
        const cx = cap.x + (Number(cap.w) || 2) * 0.5;
        const cy = cap.y + (Number(cap.h) || 2) * 0.5;
        pool = matchingSegs.slice().sort((a, b) => {
          const na1 = nodesById.get(a.fromNodeId);
          const na2 = nodesById.get(a.toNodeId);
          const nb1 = nodesById.get(b.fromNodeId);
          const nb2 = nodesById.get(b.toNodeId);
          const dax = na1 && na2 ? (na1.x + na2.x) * 0.5 - cx : 1e9;
          const day = na1 && na2 ? (na1.y + na2.y) * 0.5 - cy : 1e9;
          const dbx = nb1 && nb2 ? (nb1.x + nb2.x) * 0.5 - cx : 1e9;
          const dby = nb1 && nb2 ? (nb1.y + nb2.y) * 0.5 - cy : 1e9;
          return dax * dax + day * day - (dbx * dbx + dby * dby);
        });
      }
    }
  }

  const first = pool[0];
  const last = pool[pool.length - 1];
  if (first.fromNodeId !== last.toNodeId) {
    const path = findSplinePath(state, first.fromNodeId, last.toNodeId, kind);
    if (path.ok && path.hops.length > 0) {
      return { startNodeId: first.fromNodeId, destNodeId: last.toNodeId };
    }
  }
  return { startNodeId: first.fromNodeId, destNodeId: first.toNodeId };
}

/**
 * Build a Layer 2 continuous cubic Bézier spline road chain in the unified world.
 * @param {object} state
 * @param {Array<{ x: number, y: number, z?: number }>} points
 * @param {object} [opts={}]
 * @returns {{ ok: boolean, nodeIds: number[], segmentIds: number[], totalLength: number, kind: 'road' }}
 */
export function buildUnifiedSplineRoad(state, points, opts = {}) {
  initSplineNet(state);
  const res = buildSplineChain(state, points, {
    lanes: 2,
    speedLimit: 1.0,
    ...opts,
    kind: 'road',
  });
  return { ...res, kind: 'road' };
}

/**
 * Build a Layer 2 continuous cubic Bézier spline rail chain in the unified world.
 * @param {object} state
 * @param {Array<{ x: number, y: number, z?: number }>} points
 * @param {object} [opts={}]
 * @returns {{ ok: boolean, nodeIds: number[], segmentIds: number[], totalLength: number, kind: 'rail' }}
 */
export function buildUnifiedSplineRail(state, points, opts = {}) {
  initSplineNet(state);
  const res = buildSplineChain(state, points, {
    lanes: 2,
    speedLimit: 1.8,
    electrified: Boolean(opts.electrified),
    ...opts,
    kind: 'rail',
  });
  return { ...res, kind: 'rail' };
}

/**
 * Spawn a unified Layer 2 transit vehicle (`train`, `bus`, `truck`, or `car`)
 * that carries citizens and delivers commerce gold + cargo into the faction treasury.
 * @param {object} state
 * @param {{ vehicleType?: string, type?: string, kind?: string, factionId?: number, startNodeId?: number, destNodeId?: number, routeNodeIds?: number[], speed?: number, cars?: number, capacity?: number, name?: string, color?: string, cargoProfile?: object }} [spec={}]
 * @returns {object|null}
 */
export function spawnUnifiedTransitVehicle(state, spec = {}) {
  if (!state || typeof state !== 'object') return null;
  initSplineNet(state);

  const rawType = String(spec.vehicleType || spec.type || (spec.kind === 'rail' ? 'train' : 'bus')).toLowerCase();
  const preset = UNIFIED_VEHICLE_PRESETS[rawType] || UNIFIED_VEHICLE_PRESETS.bus;
  const kind = spec.kind || preset.kind;

  let startNodeId = spec.startNodeId;
  let destNodeId = spec.destNodeId;
  if (
    (!Number.isFinite(startNodeId) || !Number.isFinite(destNodeId)) &&
    (!Array.isArray(spec.routeNodeIds) || spec.routeNodeIds.length < 2)
  ) {
    const targetFactionId = spec.factionId != null ? spec.factionId : 1;
    const endpoints = findDefaultSplineEndpoints(state, kind, targetFactionId);
    if (!endpoints) return null;
    startNodeId = endpoints.startNodeId;
    destNodeId = endpoints.destNodeId;
  }

  const nextNum = (state.splineNet.nextVehId || state.splineNet.vehicles.length + 1);
  const veh = spawnSplineVehicle(state, {
    kind,
    modelId: spec.modelId,
    name: spec.name || `${preset.label} #${nextNum}`,
    startNodeId,
    destNodeId,
    routeNodeIds: spec.routeNodeIds,
    speed: Number.isFinite(spec.speed) ? spec.speed : preset.speed,
    cars: Number.isFinite(spec.cars) ? spec.cars : preset.cars,
    capacity: Number.isFinite(spec.capacity) ? spec.capacity : preset.capacity,
    color: spec.color || preset.color,
    chargeAs: rawType,
    factionId: spec.factionId,
  });
  if (!veh || veh.ok === false) return veh;

  veh.vehicleType = UNIFIED_VEHICLE_PRESETS[rawType] ? rawType : (kind === 'rail' ? 'train' : 'bus');
  veh.factionId = Number.isFinite(spec.factionId) ? spec.factionId : 1;
  veh.cargoProfile = spec.cargoProfile ? { ...spec.cargoProfile } : { ...preset.cargoProfile };
  veh._arrivalsPending = 0;
  veh.totalTrips = 0;
  return veh;
}

/**
 * Credit gold commerce and physical cargo (`wood`, `stone`, `iron`, `food`) into
 * the owning Civ-RTS faction stockpile (and company treasury if present) whenever
 * unified spline transit vehicles complete route legs.
 * @param {object} state
 * @returns {{ deliveries: number, goldAdded: number, cargoAdded: number }}
 */
export function tickUnifiedTransitEconomy(state) {
  const out = { deliveries: 0, goldAdded: 0, cargoAdded: 0 };
  const vehicles = state?.splineNet?.vehicles;
  if (!Array.isArray(vehicles) || vehicles.length === 0) return out;
  // R14 (campaign only): no income without real passengers actually carried from a source to a destination.
  // Spline vehicles have no cargo model, so only citizens aboard (boarded at another node than the arrival)
  // pay a fare; the invented cargoProfile cargo/gold is not credited. Skirmish / Battle Lab keep the old rule.
  const campaign = campaignMatch(state);

  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || !(v._arrivalsPending > 0)) continue;

    const trips = v._arrivalsPending;
    v._arrivalsPending = 0;

    const faction = getCivFaction(state, v.factionId ?? 1);
    if (!faction || !isFactionAlive(state, faction.id)) continue;

    if (!faction.stockpile || typeof faction.stockpile !== 'object') {
      faction.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
    }

    const preset =
      UNIFIED_VEHICLE_PRESETS[v.vehicleType] ||
      (v.kind === 'rail' ? UNIFIED_VEHICLE_PRESETS.train : UNIFIED_VEHICLE_PRESETS.bus);
    const profile = v.cargoProfile && typeof v.cargoProfile === 'object' ? v.cargoProfile : preset.cargoProfile;

    let carriedPassengers = 0;
    if (campaign) {
      const ids = Array.isArray(v.passengers) ? v.passengers : [];
      const units = Array.isArray(state.civUnits) ? state.civUnits : [];
      for (let k = 0; k < ids.length; k++) {
        const u = units.find((x) => x && x.id === ids[k]);
        if (!u || u.action === 'dead' || u.ridingSplineVehicleId !== v.id) continue;
        const st = u.splineTransit;
        if (!st || st.boardNodeId == null || st.boardNodeId !== v.lastArrivedNodeId) carriedPassengers++;
      }
      if (carriedPassengers <= 0) continue;
    }

    const passengerBonus = campaign ? carriedPassengers * 2 : (Array.isArray(v.passengers) ? v.passengers.length * 2 : 0);
    const goldGain = campaign
      ? passengerBonus * trips
      : ((Number(profile.gold) || 0) + passengerBonus) * trips;
    if (goldGain > 0) {
      // Campaign D6: one wallet; creditCompany below is the single income (stockpile.gold is company.money).
      if (!campaign) faction.stockpile.gold = (Number(faction.stockpile.gold) || 0) + goldGain;
      out.goldAdded += goldGain;
      if (faction.isPlayer && state.company && typeof state.company === 'object') {
        creditCompany(state.company, goldGain * 10, 'income');
      }
    }

    let cargoSum = 0;
    const cargoKeys = campaign ? [] : ['wood', 'stone', 'iron', 'food'];
    for (let k = 0; k < cargoKeys.length; k++) {
      const key = cargoKeys[k];
      const amt = (Number(profile[key]) || 0) * trips;
      if (amt > 0) {
        faction.stockpile[key] = (Number(faction.stockpile[key]) || 0) + amt;
        cargoSum += amt;
      }
    }
    out.cargoAdded += cargoSum;
    out.deliveries += trips;

    ensureTransitStats(state);
    faction.transitDeliveries = (Number(faction.transitDeliveries) || 0) + trips;
    if (faction.isPlayer) {
      state.civStats.transitDeliveries = (Number(state.civStats.transitDeliveries) || 0) + trips;
      state.civStats.transitCommerceGold = (Number(state.civStats.transitCommerceGold) || 0) + goldGain;
      state.civStats.transitCargoDelivered = (Number(state.civStats.transitCargoDelivered) || 0) + cargoSum;
    }

    pushCappedFloatingEvent(state, {
      type: 'trade',
      factionId: faction.id,
      text: cargoSum > 0 ? `+${goldGain}g +${cargoSum} cargo` : `+${goldGain}g`,
      x: Number.isFinite(v.x) ? v.x : 0,
      y: Number.isFinite(v.y) ? v.y : 0,
      ttl: 45,
    });
  }

  return out;
}


const MAX_FLOATING_EVENTS = 60;

/**
 * Return true if `factionId` owns at least one alive building or alive unit.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {boolean}
 */
function isFactionAlive(state, factionId) {
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b && b.factionId === factionId && (Number(b.hp) || 0) > 0) return true;
    }
  }
  const units = state?.civUnits;
  if (Array.isArray(units)) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u && u.factionId === factionId && u.action !== 'dead' && (Number(u.hp) || 0) > 0) return true;
    }
  }
  return false;
}

/**
 * Push a floating event onto `state.civFloatingEvents`, capped at 60 entries.
 * @param {object} state
 * @param {object} evt
 */
function pushCappedFloatingEvent(state, evt) {
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  state.civFloatingEvents.push(evt);
  if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
    state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
  }
}

/**
 * Build a unified Layer 2 spline bridge segment and invalidate the A* path cache.
 * @param {object} state
 * @param {{ x: number, y: number, z?: number }} start
 * @param {{ x: number, y: number, z?: number }} end
 * @param {object} [opts={}]
 * @returns {object}
 */
export function buildUnifiedBridgeSegment(state, start, end, opts = {}) {
  const res = buildUnifiedBridgeSegmentNet(state, start, end, opts);
  if (res && res.ok) invalidateCivPathCache(state);
  return res;
}

export { hasSplineBridgeAt };

const UNIFIED_CRAFT_PRESETS = Object.freeze({
  cargo_plane: Object.freeze({
    domain: 'air',
    speed: 0.55,
    z: 4.5,
    label: 'Cargo Plane',
    cargoProfile: Object.freeze({ gold: 32, iron: 8, food: 6, wood: 4 }),
  }),
  fighter_jet: Object.freeze({
    domain: 'air',
    speed: 0.78,
    z: 5.5,
    label: 'Fighter Jet',
    cargoProfile: Object.freeze({ gold: 10, iron: 2 }),
  }),
  cargo_ship: Object.freeze({
    domain: 'naval',
    speed: 0.25,
    z: 0,
    label: 'Cargo Ship',
    cargoProfile: Object.freeze({ gold: 26, iron: 7, food: 8, wood: 10 }),
  }),
  war_galley: Object.freeze({
    domain: 'naval',
    speed: 0.28,
    z: 0,
    label: 'War Galley',
    cargoProfile: Object.freeze({ gold: 8, food: 4, wood: 3 }),
  }),
});

function resolveCraftEndpoints(state, domain, factionId, opts = {}) {
  if (
    opts.origin &&
    opts.dest &&
    Number.isFinite(opts.origin.x) &&
    Number.isFinite(opts.origin.y) &&
    Number.isFinite(opts.dest.x) &&
    Number.isFinite(opts.dest.y)
  ) {
    return {
      origin: { x: opts.origin.x, y: opts.origin.y },
      dest: { x: opts.dest.x, y: opts.dest.y },
    };
  }

  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const preferredTypes =
    domain === 'air'
      ? new Set(['military_airfield', 'civic_center', 'market'])
      : new Set(['shipyard', 'civic_center', 'market']);

  const ownedHubs = [];
  const otherHubs = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.completed === false || (Number(b.hp) || 0) <= 0 || !preferredTypes.has(b.typeId)) continue;
    const pt = buildingCenter(b);
    if (b.factionId === factionId) ownedHubs.push(pt);
    else otherHubs.push(pt);
  }

  if (ownedHubs.length >= 2) {
    return { origin: ownedHubs[0], dest: ownedHubs[ownedHubs.length - 1] };
  }
  if (ownedHubs.length === 1 && otherHubs.length >= 1) {
    return { origin: ownedHubs[0], dest: otherHubs[0] };
  }

  const mapW = Number.isInteger(state?.map?.width) ? state.map.width : 64;
  const mapH = Number.isInteger(state?.map?.height) ? state.map.height : 64;
  if (ownedHubs.length === 1) {
    const o = ownedHubs[0];
    const dx = o.x < mapW * 0.5 ? 16 : -16;
    const dy = o.y < mapH * 0.5 ? 12 : -12;
    return {
      origin: o,
      dest: {
        x: Math.max(2, Math.min(mapW - 3, o.x + dx)),
        y: Math.max(2, Math.min(mapH - 3, o.y + dy)),
      },
    };
  }

  const midY = Math.floor(mapH * 0.5);
  return {
    origin: { x: Math.max(4, Math.floor(mapW * 0.25)), y: midY },
    dest: { x: Math.min(mapW - 5, Math.floor(mapW * 0.75)), y: midY },
  };
}

/**
 * Spawn a unified Air or Naval craft (`cargo_plane`, `fighter_jet`, `cargo_ship`,
 * `war_galley`) with automatic route endpoints and register it in
 * `state.civRts.unifiedCrafts` for continuous shuttle movement and cargo/gold trade.
 * @param {object} state
 * @param {string|object} craftTypeOrOpts
 * @param {number} [factionId=1]
 * @param {object} [opts={}]
 * @returns {object|null}
 */
export function spawnUnifiedAirOrNavalCraft(state, craftTypeOrOpts, factionId = 1, opts = {}) {
  if (!state || typeof state !== 'object') return null;
  initCivState(state);

  let resolvedType = craftTypeOrOpts;
  let resolvedFactionId = factionId;
  let resolvedOpts = opts || {};
  if (craftTypeOrOpts && typeof craftTypeOrOpts === 'object') {
    resolvedOpts = craftTypeOrOpts;
    resolvedType = craftTypeOrOpts.craftType || craftTypeOrOpts.type || 'cargo_plane';
    resolvedFactionId = Number.isFinite(craftTypeOrOpts.factionId) ? craftTypeOrOpts.factionId : 1;
  }

  const key = String(resolvedType || 'cargo_plane').toLowerCase();
  const preset = UNIFIED_CRAFT_PRESETS[key] || UNIFIED_CRAFT_PRESETS.cargo_plane;
  const craftKey = UNIFIED_CRAFT_PRESETS[key] ? key : 'cargo_plane';

  if (!state.civRts || typeof state.civRts !== 'object') state.civRts = {};
  if (!Array.isArray(state.civRts.unifiedCrafts)) state.civRts.unifiedCrafts = [];

  const bill = campaignCraftBill(state, craftKey, resolvedFactionId);
  if (!bill.ok) return { ok: false, error: bill.error, reason: bill.reason };
  paySplineBill(state, bill);
  const { origin, dest } = resolveCraftEndpoints(state, preset.domain, resolvedFactionId, resolvedOpts);
  const id = allocCivId(state);
  const craft = {
    id,
    craftType: craftKey,
    domain: preset.domain,
    factionId: resolvedFactionId,
    name: resolvedOpts.name || `${preset.label} #${id}`,
    x: origin.x,
    y: origin.y,
    z: Number.isFinite(resolvedOpts.z) ? resolvedOpts.z : preset.z,
    angle: Math.atan2(dest.y - origin.y, dest.x - origin.x),
    speed: Number.isFinite(resolvedOpts.speed) && resolvedOpts.speed > 0 ? resolvedOpts.speed : preset.speed,
    origin,
    dest,
    leg: 'outbound',
    totalTrips: 0,
    cargoProfile: resolvedOpts.cargoProfile ? { ...resolvedOpts.cargoProfile } : { ...preset.cargoProfile },
  };

  state.civRts.unifiedCrafts.push(craft);
  return craft;
}

/**
 * Advance all unified Air and Naval craft along their shuttle routes and credit
 * Gold, Iron, Food, and Wood into the owning Civ-RTS faction stockpile and
 * `state.company.money` upon each completed trip.
 * @param {object} state
 * @returns {{ deliveries: number, goldAdded: number, cargoAdded: number }}
 */
export function tickUnifiedAirAndNavalTrade(state) {
  const out = { deliveries: 0, goldAdded: 0, cargoAdded: 0 };
  const crafts = state?.civRts?.unifiedCrafts;
  if (!Array.isArray(crafts) || crafts.length === 0) return out;
  // R14 (campaign only): these shuttles track no real cargo or passengers, so the campaign credits nothing.
  const campaign = campaignMatch(state);

  for (let i = 0; i < crafts.length; i++) {
    const c = crafts[i];
    if (!c || !c.origin || !c.dest) continue;

    const target = c.leg === 'return' ? c.origin : c.dest;
    if (
      !Number.isFinite(c.x) ||
      !Number.isFinite(c.y) ||
      !Number.isFinite(c.origin.x) ||
      !Number.isFinite(c.origin.y) ||
      !Number.isFinite(c.dest.x) ||
      !Number.isFinite(c.dest.y) ||
      !Number.isFinite(target.x) ||
      !Number.isFinite(target.y)
    ) {
      continue;
    }
    const routeLen = Math.hypot(c.dest.x - c.origin.x, c.dest.y - c.origin.y);
    if (!Number.isFinite(routeLen) || routeLen < 0.5) continue;

    const dx = target.x - c.x;
    const dy = target.y - c.y;
    const dist = Math.hypot(dx, dy);
    const rawSpeed = Number(c.speed);
    const step = Math.max(1e-4, Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 0.25);

    if (dist > step) {
      const nx = dx / dist;
      const ny = dy / dist;
      c.x += nx * step;
      c.y += ny * step;
      c.angle = Math.atan2(ny, nx);
      continue;
    }

    // Arrived at leg endpoint: snap, flip leg, and credit trade/cargo
    c.x = target.x;
    c.y = target.y;
    c.leg = c.leg === 'return' ? 'outbound' : 'return';
    c.totalTrips = (c.totalTrips || 0) + 1;
    if (campaign) continue;

    const faction = getCivFaction(state, c.factionId ?? 1);
    if (!faction || !isFactionAlive(state, faction.id)) continue;

    if (!faction.stockpile || typeof faction.stockpile !== 'object') {
      faction.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
    }

    const preset = UNIFIED_CRAFT_PRESETS[c.craftType] || UNIFIED_CRAFT_PRESETS.cargo_plane;
    const profile = c.cargoProfile && typeof c.cargoProfile === 'object' ? c.cargoProfile : preset.cargoProfile;

    const goldGain = Number(profile.gold) || 0;
    if (goldGain > 0) {
      // Campaign D6: one wallet; creditCompany below is the single income (stockpile.gold is company.money).
      if (!campaign) faction.stockpile.gold = (Number(faction.stockpile.gold) || 0) + goldGain;
      out.goldAdded += goldGain;
      if (faction.isPlayer && state.company && typeof state.company === 'object') {
        creditCompany(state.company, goldGain * 10, 'income');
      }
    }

    let cargoSum = 0;
    const keys = ['iron', 'food', 'wood', 'stone'];
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      const amt = Number(profile[key]) || 0;
      if (amt > 0) {
        faction.stockpile[key] = (Number(faction.stockpile[key]) || 0) + amt;
        cargoSum += amt;
      }
    }
    out.cargoAdded += cargoSum;
    out.deliveries += 1;

    ensureTransitStats(state);
    faction.transitDeliveries = (Number(faction.transitDeliveries) || 0) + 1;
    if (faction.isPlayer) {
      state.civStats.transitDeliveries = (Number(state.civStats.transitDeliveries) || 0) + 1;
      state.civStats.transitCommerceGold = (Number(state.civStats.transitCommerceGold) || 0) + goldGain;
      state.civStats.transitCargoDelivered = (Number(state.civStats.transitCargoDelivered) || 0) + cargoSum;
    }

    pushCappedFloatingEvent(state, {
      type: 'trade',
      factionId: faction.id,
      text: cargoSum > 0 ? `+${goldGain}g +${cargoSum} ${c.domain}` : `+${goldGain}g`,
      x: c.x,
      y: c.y,
      ttl: 45,
    });
  }

  return out;
}
