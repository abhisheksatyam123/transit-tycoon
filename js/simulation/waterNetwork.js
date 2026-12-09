/**
 * R10 Water network v1 — water pumps, towers and a sewage plant, and the buildings they serve.
 * Pure and deterministic (no Math.random, no DOM, no UI/renderer imports).
 *
 * Gated by the `waterNetwork` setting. With the setting off nothing is computed, `state.waterNetwork`
 * is never created and `waterRatio()` returns 1, so every game behaves exactly as before.
 *
 * Reuses the R9 power-grid model (js/simulation/powerGrid.js): v1 has no pipe tiles, the network is a
 * node graph. A pump, a tower and a sewage plant are nodes; two nodes are linked when the Manhattan
 * distance between their origins is at most `WATER_LINK_RANGE` (16 tiles) and linked nodes form one
 * network. Every completed consumer building (a building with jobs > 0 or pop > 0, water buildings
 * excluded) is assigned to its nearest tower within `WATER_TOWER_RADIUS` (8 tiles, ties by tower id).
 * A consumer outside every tower radius is dry (ratio 0). A network's ratio is
 * min(1, supply / demand).
 *
 * Supply is a RATING, like the power grid's POWER_PLANT_CAPACITY: a pump that ran in the last supply
 * cycle rates `WATER_PUMP_CAPACITY` (600) for its network, scaled by its staffed share when the
 * `workforce` setting is on. The pump's recipe output stays `{ water: 6 }` — the physical, truckable
 * water stock it produces per cycle — so network rating and stock production are deliberately
 * separate (the same split as the coal plant's 2 coal/cycle fuel vs its 400 MW rating).
 * A sewage plant rates `SEWAGE_PLANT_CAPACITY` (600) per cycle for display and treatment; it burns
 * `sewage: 2` per cycle from its own storage (physical resources).
 *
 * Demand is 1 unit per job in Classic mode (residential buildings with jobs 0 demand 0). Under
 * `republicMode`, residential buildings also demand `Math.ceil((spec.pop || spec.capacity || 0) * 0.2)`
 * water units, every active network generates `sewageDemand = round3(0.8 * actualWaterConsumed)`,
 * and `state.waterNetwork.untreatedSewage` exposes total untreated sewage across networks.
 * Under Wave 18 (`republicMode`), unpiped buildings with an active Technical Services tanker
 * delivery (`state.technicalServices?.tankerWaterUntil?.[c.id] > state.tick`) receive emergency
 * `ratio = 0.65`.
 *
 * A pump "runs" in a supply cycle when its recipe ran: supplyChain.js writes `building.lastRan` for
 * water buildings while the setting is on, and this module reads it at the start of the next cycle
 * (networks are recomputed each supply cycle, v1), so a pump that first gets workers supplies water
 * one cycle later — the usual one-cycle lag of the rest of the supply chain.
 *
 * `state.waterNetwork` is created lazily only while the setting is on:
 *   Classic:  { networks: [{ id, supply, demand, ratio, sewageCapacity, sewageDemand, sewageRatio, nodes: [buildingId...] }],
 *               byBuilding: { [consumerBuildingId]: ratio }, dry: numberOfConsumersAtZero }
 *   Republic: adds `untreatedSewage: number`.
 */
import {
  SEWAGE_PLANT_CAPACITY,
  WATER_BUILDING_BY_ID,
  WATER_LINK_RANGE,
  WATER_PUMP_CAPACITY,
  WATER_TOWER_RADIUS,
} from '../config/supplyBuildings.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { getSetting } from './settings.js';
import { staffingRatio, workforceEnabled } from './workforce.js';
import { powerGridEnabled, powerRatio } from './powerGrid.js';
import { nodesConnectedByCorridor } from './utilityLinks.js';

/** Water units demanded per job of an assigned consumer (the power grid uses 1 power unit per job). */
export const WATER_DEMAND_PER_JOB = 1;

/** Emergency water ratio granted to unpiped buildings served by a Technical Services water tanker. */
export const TANKER_EMERGENCY_WATER_RATIO = 0.65;

/** True when the water network is enabled for this state. */
export function waterEnabled(state) {
  return !!getSetting(state, 'waterNetwork');
}

function isRepublicMode(state) {
  return !!getSetting(state, 'republicMode');
}

/** Clamp a staffed share to 0..1 (defensive against hand-built test records). */
function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

function originOf(building) {
  if (!building) return null;
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

function linkRangeOf(spec) {
  const r = spec && spec.waterLinkRange;
  return Number.isFinite(r) && r >= 0 ? r : WATER_LINK_RANGE;
}

function serviceRadiusOf(spec) {
  const r = spec && spec.waterServiceRadius;
  return Number.isFinite(r) && r >= 0 ? r : WATER_TOWER_RADIUS;
}

function capacityOf(spec) {
  const fallback = spec && spec.waterNode === 'plant' ? SEWAGE_PLANT_CAPACITY : WATER_PUMP_CAPACITY;
  const c = spec && spec.waterCapacity;
  return Number.isFinite(c) && c > 0 ? c : fallback;
}

function buildingJobs(building, spec) {
  if (building && Number.isFinite(building.jobs) && building.jobs > 0) return building.jobs;
  return spec && Number.isFinite(spec.jobs) ? spec.jobs : 0;
}

function buildingPop(building, spec) {
  if (building && Number.isFinite(building.pop) && building.pop > 0) return building.pop;
  return spec && Number.isFinite(spec.pop) ? spec.pop : 0;
}

function buildingPopOrCap(building, spec) {
  if (building && Number.isFinite(building.pop) && building.pop > 0) return building.pop;
  if (spec && Number.isFinite(spec.pop) && spec.pop > 0) return spec.pop;
  if (building && Number.isFinite(building.capacity) && building.capacity > 0) return building.capacity;
  if (spec && Number.isFinite(spec.capacity) && spec.capacity > 0) return spec.capacity;
  return 0;
}

function isResidentialBuilding(building, spec) {
  if (spec && spec.category === 'residential') return true;
  if (building && building.category === 'residential') return true;
  return !spec && buildingPopOrCap(building, spec) > 0;
}

/** Water units a consumer demands (Classic: 1/job; Republic: adds ceil(pop * 0.2) for residential). */
function demandOf(building, spec, republicMode = false) {
  const jobs = buildingJobs(building, spec);
  let demand = jobs > 0 ? jobs * WATER_DEMAND_PER_JOB : 0;
  if (republicMode && isResidentialBuilding(building, spec)) {
    const pop = buildingPopOrCap(building, spec);
    if (pop > 0) demand += Math.ceil(pop * 0.2);
  }
  return demand;
}

/** True for a completed building that consumes water (jobs or residents, water buildings excluded). */
function isWaterConsumer(building, republicMode = false) {
  if (!building || building.stage !== 3) return false;
  if (WATER_BUILDING_BY_ID[building.buildingId]) return false;
  const spec = CITY_BUILDING_BY_ID[building.buildingId];
  if (buildingJobs(building, spec) > 0 || buildingPop(building, spec) > 0) return true;
  return republicMode && buildingPopOrCap(building, spec) > 0;
}

/** Collect the completed water nodes (pumps, towers, plants) in ascending id order. */
function collectNodes(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const nodes = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const spec = WATER_BUILDING_BY_ID[b.buildingId];
    if (!spec || !spec.waterNode) continue;
    const o = originOf(b);
    if (!o) continue;
    nodes.push({
      b,
      spec,
      x: o.x,
      y: o.y,
      id: typeof b.id === 'number' ? b.id : Infinity,
      order: i,
    });
  }
  nodes.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return nodes;
}

/** Nearest tower node within its service radius (Manhattan, ties by node id then order). */
function nearestTower(nodes, x, y) {
  let best = null;
  let bestIndex = -1;
  let bestDist = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.spec.waterNode !== 'tower') continue;
    const d = Math.abs(node.x - x) + Math.abs(node.y - y);
    if (d > serviceRadiusOf(node.spec)) continue;
    if (
      best === null ||
      d < bestDist ||
      (d === bestDist && (node.id < best.id || (node.id === best.id && node.order < best.order)))
    ) {
      best = node;
      bestIndex = i;
      bestDist = d;
    }
  }
  return bestIndex >= 0 ? { node: best, index: bestIndex, distance: bestDist } : null;
}

function findRoot(parent, i) {
  let root = i;
  while (parent[root] !== root) root = parent[root];
  while (parent[i] !== root) {
    const next = parent[i];
    parent[i] = root;
    i = next;
  }
  return root;
}

/**
 * Recompute `state.waterNetwork` from the current buildings and each node's last run.
 * No-op returning null when the setting is off or `state` is missing.
 *
 * @param {object} state game state
 * @returns {object|null} the new `state.waterNetwork` record
 */
export function recomputeWaterNetwork(state) {
  if (!state || !waterEnabled(state)) return null;

  const republicMode = isRepublicMode(state);
  const nodes = collectNodes(state);
  const physicalCorridors = state.settings?.physicalUtilityCorridors === true;
  let components;
  if (physicalCorridors) {
    components = nodesConnectedByCorridor(state, 'water_pipe', nodes).components;
  } else {
    // Union-find over nodes linked by distance (nodes are already in deterministic id order).
    const parent = nodes.map((_, i) => i);
    const rank = nodes.map(() => 0);
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
        if (d > Math.min(linkRangeOf(a.spec), linkRangeOf(b.spec))) continue;
        const ra = findRoot(parent, i);
        const rb = findRoot(parent, j);
        if (ra === rb) continue;
        if (rank[ra] < rank[rb]) parent[ra] = rb;
        else if (rank[ra] > rank[rb]) parent[rb] = ra;
        else { parent[rb] = ra; rank[ra]++; }
      }
    }

    // Network membership: component root -> network index, ordered by the component's smallest id.
    const byRoot = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const root = findRoot(parent, i);
      if (!byRoot.has(root)) byRoot.set(root, []);
      byRoot.get(root).push(i);
    }
    components = [...byRoot.values()].sort((a, b) => {
      const na = nodes[a[0]];
      const nb = nodes[b[0]];
      return (na.id - nb.id) || (na.order - nb.order);
    });
  }
  const networkOfNode = new Array(nodes.length).fill(-1);
  for (let ci = 0; ci < components.length; ci++) {
    for (const ni of components[ci]) networkOfNode[ni] = ci;
  }

  // Supply: rated output of every running pump (and cleaning rating of every running plant),
  // scaled by the node's staffing share when workforce is on. Under Republic Mode, sewage_plant
  // treats piped sewage directly from staffing x power without requiring a physical 'sewage'
  // item in storage (no building outputs physical sewage).
  const useWorkforce = workforceEnabled(state);
  const usePower = powerGridEnabled(state) && !!state.powerGrid;
  const networks = components.map((indices, ci) => {
    let supply = 0;
    let sewageCapacity = 0;
    const ids = [];
    for (const ni of indices) {
      const node = nodes[ni];
      ids.push(node.id);
      if (node.spec.waterNode === 'plant' && republicMode) {
        let cap = capacityOf(node.spec);
        if (useWorkforce) {
          const staff = typeof node.b.staffingRatio === 'number'
            ? clamp01(node.b.staffingRatio)
            : clamp01(staffingRatio(state, node.b.id));
          cap *= staff;
        }
        const pwr = typeof node.b.powerRatio === 'number'
          ? clamp01(node.b.powerRatio)
          : (usePower ? clamp01(powerRatio(state, node.b.id)) : 1);
        cap *= pwr;
        sewageCapacity += cap;
        continue;
      }
      if (node.b.lastRan !== true) continue;
      let cap = capacityOf(node.spec);
      if (useWorkforce) cap *= clamp01(staffingRatio(state, node.b.id));
      if (node.spec.waterNode === 'pump' && usePower) {
        const pwr = typeof node.b.powerRatio === 'number'
          ? clamp01(node.b.powerRatio)
          : clamp01(powerRatio(state, node.b.id));
        cap *= pwr;
      }
      if (node.spec.waterNode === 'pump') supply += cap;
      else if (node.spec.waterNode === 'plant') sewageCapacity += cap;
    }
    const first = nodes[indices[0]];
    return {
      id: Number.isFinite(first.id) ? first.id : 'net' + ci,
      supply,
      demand: 0,
      ratio: 1,
      sewageCapacity,
      sewageDemand: 0,
      sewageRatio: 1,
      nodes: ids,
    };
  });

  // Demand: 1 unit per job (plus residential per-capita demand in Republic Mode) assigned to nearest tower.
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const byBuilding = {};
  const consumers = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isWaterConsumer(b, republicMode)) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const o = originOf(b);
    // A consumer without coordinates cannot be in any tower radius: dry (ratio 0).
    const hit = o ? nearestTower(nodes, o.x, o.y) : null;
    consumers.push({
      id: b.id,
      demand: demandOf(b, spec, republicMode),
      network: hit ? networkOfNode[hit.index] : -1,
    });
  }
  for (const c of consumers) {
    if (c.network < 0) continue;
    networks[c.network].demand += c.demand;
    if (!republicMode) {
      networks[c.network].sewageDemand += c.demand;
    }
  }

  const tick = typeof state.tick === 'number' ? state.tick : 0;
  const tankerUntil = republicMode && state.technicalServices && state.technicalServices.tankerWaterUntil
    ? state.technicalServices.tankerWaterUntil
    : null;
  const tankerSewageUntil = republicMode && state.technicalServices && state.technicalServices.tankerSewageUntil
    ? state.technicalServices.tankerSewageUntil
    : null;

  for (const net of networks) {
    net.ratio = net.demand > 0 ? Math.min(1, net.supply / net.demand) : 1;
  }

  const tankerSewageCredit = new Array(networks.length).fill(0);
  if (republicMode && tankerSewageUntil) {
    for (let i = 0; i < consumers.length; i++) {
      const c = consumers[i];
      if (c.network >= 0 && c.id != null && tankerSewageUntil[c.id] >= tick) {
        tankerSewageCredit[c.network] += 0.8 * c.demand * networks[c.network].ratio;
      }
    }
  }

  let untreatedSewage = 0;
  for (let ni = 0; ni < networks.length; ni++) {
    const net = networks[ni];
    if (republicMode) {
      const actualWaterConsumed = Math.min(net.supply, net.demand);
      net.sewageDemand = Math.round(0.8 * actualWaterConsumed * 1000) / 1000;
      const effectiveSewageCap = net.sewageCapacity + tankerSewageCredit[ni];
      net.sewageRatio = net.sewageDemand > 0 ? Math.min(1, effectiveSewageCap / net.sewageDemand) : 1;
      untreatedSewage += Math.max(0, net.sewageDemand - effectiveSewageCap);
    } else {
      net.sewageRatio = net.sewageDemand > 0 ? Math.min(1, net.sewageCapacity / net.sewageDemand) : 1;
    }
  }
  if (republicMode) {
    untreatedSewage = Math.round(untreatedSewage * 1000) / 1000;
  }

  let dry = 0;
  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    let ratio = c.network >= 0 ? networks[c.network].ratio : 0;
    if (republicMode && c.network < 0 && tankerUntil && c.id != null && tankerUntil[c.id] > tick) {
      ratio = TANKER_EMERGENCY_WATER_RATIO;
    }
    const key = c.id != null ? c.id : 'c' + i;
    byBuilding[key] = ratio;
    if (!(ratio > 0)) dry++;
  }

  state.waterNetwork = republicMode
    ? { networks, byBuilding, dry, untreatedSewage }
    : { networks, byBuilding, dry };
  return state.waterNetwork;
}

/**
 * Water ratio applied to a building's production (multiplied with the workforce and power ratios).
 * 1 when the setting is off, for water buildings, and for buildings that are not consumers.
 * Consumers have an entry in `state.waterNetwork.byBuilding` after the first recompute.
 *
 * @param {object} state game state
 * @param {number} buildingId city building id
 * @returns {number} 0..1
 */
export function waterRatio(state, buildingId) {
  if (!waterEnabled(state)) return 1;
  const wn = state && state.waterNetwork;
  if (!wn || !wn.byBuilding || !Object.prototype.hasOwnProperty.call(wn.byBuilding, buildingId)) return 1;
  return clamp01(wn.byBuilding[buildingId]);
}

/**
 * Inspector helper: describe a building's place in the water network without mutating state.
 * Returns null when the setting is off; `kind` is 'pump' | 'tower' | 'plant' | 'consumer' | 'none'.
 *
 * @param {object} state game state
 * @param {number} buildingId city building id
 * @returns {{kind:string, ratio:number, covered:boolean, pumping:number, capacity:number, stored:number}|null}
 */
export function waterStatus(state, buildingId) {
  if (!waterEnabled(state)) return null;
  const none = { kind: 'none', ratio: 1, covered: false, pumping: 0, capacity: 0, stored: 0 };
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const b = buildings.find((x) => x && x.id === buildingId);
  if (!b) return none;
  const spec = WATER_BUILDING_BY_ID[b.buildingId];
  if (spec && spec.waterNode === 'pump') {
    const capacity = capacityOf(spec);
    let pumping = b.lastRan === true ? capacity : 0;
    if (pumping > 0 && workforceEnabled(state)) pumping *= clamp01(staffingRatio(state, b.id));
    if (pumping > 0 && powerGridEnabled(state) && state.powerGrid) {
      const pwr = typeof b.powerRatio === 'number' ? clamp01(b.powerRatio) : clamp01(powerRatio(state, b.id));
      pumping *= pwr;
    }
    return { kind: 'pump', ratio: 1, covered: true, pumping, capacity, stored: 0 };
  }
  if (spec && spec.waterNode === 'plant') {
    const capacity = capacityOf(spec);
    const republicMode = isRepublicMode(state);
    let cleaning = (republicMode || b.lastRan === true) ? capacity : 0;
    if (cleaning > 0 && workforceEnabled(state)) {
      const staff = typeof b.staffingRatio === 'number'
        ? clamp01(b.staffingRatio)
        : clamp01(staffingRatio(state, b.id));
      cleaning *= staff;
    }
    if (cleaning > 0 && republicMode) {
      const pwr = typeof b.powerRatio === 'number'
        ? clamp01(b.powerRatio)
        : (powerGridEnabled(state) && state.powerGrid ? clamp01(powerRatio(state, b.id)) : 1);
      cleaning *= pwr;
    }
    return { kind: 'plant', ratio: 1, covered: true, pumping: cleaning, capacity, stored: 0 };
  }
  if (spec && spec.waterNode === 'tower') {
    const capacity = Number.isFinite(spec.waterStorageCap) && spec.waterStorageCap > 0 ? spec.waterStorageCap : 0;
    const stored = b.storage && typeof b.storage === 'object' ? (b.storage.water || 0) : 0;
    return { kind: 'tower', ratio: 1, covered: true, pumping: 0, capacity, stored };
  }
  if (!isWaterConsumer(b, isRepublicMode(state))) return none;
  const o = originOf(b);
  const nodes = collectNodes(state);
  const hit = o ? nearestTower(nodes, o.x, o.y) : null;
  return { kind: 'consumer', ratio: waterRatio(state, b.id), covered: !!hit, pumping: 0, capacity: 0, stored: 0 };
}
