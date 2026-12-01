/**
 * R9 Power grid v1 — power plants, substations and the buildings that need them.
 * Pure and deterministic (no Math.random, no DOM, no UI/renderer imports).
 *
 * Gated by the `powerGrid` setting. With the setting off nothing is computed, `state.powerGrid` is
 * never created and `powerRatio()` returns 1, so every game behaves exactly as before.
 *
 * v1 has no power-line tiles yet: the grid is a node graph. A power plant and a substation are
 * grid nodes; two nodes are linked when the Manhattan distance between their origins is at most
 * `POWER_LINK_RANGE` (16 tiles). Linked nodes form a network. Completed factories (a
 * `BUILDING_RECIPES` entry with inputs) that have jobs > 0 are assigned to their nearest substation
 * within `SUBSTATION_RADIUS` (8 tiles, ties by substation id); tier-1 extraction (mines, farms) and
 * civic/commercial buildings are not wired in v1, so a young country can still mine the coal its
 * first plant needs. A network's ratio is
 * min(1, supply / demand), where supply is the rated output of the running plants and demand is
 * the jobs of the consumers assigned to the network's substations. Consumers outside every
 * substation radius get ratio 0.
 *
 * A plant "runs" in a supply cycle when its fuel recipe ran: supplyChain.js writes
 * `building.lastRan = true/false` for power buildings while the setting is on, and this module
 * reads it at the start of the next cycle (networks are recomputed each supply cycle, v1).
 * Because the recompute happens before production, a plant that first gets fuel powers the grid
 * one cycle later — the same one-cycle lag the rest of the supply chain has.
 *
 * `state.powerGrid` is created lazily only while the setting is on:
 *   { networks: [{ id, supply, demand, ratio, nodes: [buildingId...] }],
 *     byBuilding: { [consumerBuildingId]: ratio }, unpowered: numberOfConsumersAtZero }
 */
import {
  POWER_BUILDING_BY_ID,
  POWER_LINK_RANGE,
  POWER_PLANT_CAPACITY,
  SUBSTATION_RADIUS,
} from '../config/supplyBuildings.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { BUILDING_RECIPES } from '../config/supplyChain.js';
import { getSetting } from './settings.js';
import { staffingRatio, workforceEnabled } from './workforce.js';

/** True when the power grid is enabled for this state. */
export function powerGridEnabled(state) {
  return !!getSetting(state, 'powerGrid');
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
  const r = spec && spec.powerLinkRange;
  return Number.isFinite(r) && r >= 0 ? r : POWER_LINK_RANGE;
}

function serviceRadiusOf(spec) {
  const r = spec && spec.powerServiceRadius;
  return Number.isFinite(r) && r >= 0 ? r : SUBSTATION_RADIUS;
}

function capacityOf(spec) {
  const c = spec && spec.powerCapacity;
  return Number.isFinite(c) && c > 0 ? c : POWER_PLANT_CAPACITY;
}

function buildingJobs(building, spec) {
  if (building && Number.isFinite(building.jobs) && building.jobs > 0) return building.jobs;
  return spec && Number.isFinite(spec.jobs) ? spec.jobs : 0;
}

/** Collect the completed grid nodes (plants and substations) in ascending id order. */
function collectNodes(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const nodes = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const spec = POWER_BUILDING_BY_ID[b.buildingId];
    if (!spec || !spec.powerNode) continue;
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

/** Nearest substation node within its service radius (Manhattan, ties by node id then order). */
function nearestSubstation(nodes, x, y) {
  let best = null;
  let bestIndex = -1;
  let bestDist = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.spec.powerNode !== 'substation') continue;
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
 * Recompute `state.powerGrid` from the current buildings and the plants' last run.
 * No-op returning null when the setting is off or `state` is missing.
 *
 * @param {object} state game state
 * @returns {object|null} the new `state.powerGrid` record
 */
export function recomputePowerGrid(state) {
  if (!state || !powerGridEnabled(state)) return null;

  const nodes = collectNodes(state);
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
  const components = [...byRoot.values()].sort((a, b) => {
    const na = nodes[a[0]];
    const nb = nodes[b[0]];
    return (na.id - nb.id) || (na.order - nb.order);
  });
  const networkOfNode = new Array(nodes.length).fill(-1);
  for (let ci = 0; ci < components.length; ci++) {
    for (const ni of components[ci]) networkOfNode[ni] = ci;
  }

  // Supply: rated output of every running plant, scaled by its staffing share when workforce is on.
  const useWorkforce = workforceEnabled(state);
  const networks = components.map((indices, ci) => {
    let supply = 0;
    const ids = [];
    for (const ni of indices) {
      const node = nodes[ni];
      ids.push(node.id);
      if (node.spec.powerNode !== 'plant') continue;
      if (node.b.lastRan !== true) continue;
      let cap = capacityOf(node.spec);
      if (useWorkforce) cap *= clamp01(staffingRatio(state, node.b.id));
      supply += cap;
    }
    const first = nodes[indices[0]];
    return {
      id: Number.isFinite(first.id) ? first.id : 'net' + ci,
      supply,
      demand: 0,
      ratio: 1,
      nodes: ids,
    };
  });

  // Demand: every completed factory (a recipe with inputs), assigned to its nearest substation.
  // Extraction (tier 1: mines, farms) and civic/commercial buildings are not wired in v1, so a
  // country can bootstrap: mines run without power, their coal starts the first power plant.
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const byBuilding = {};
  const consumers = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    if (POWER_BUILDING_BY_ID[b.buildingId]) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe || !(Object.keys(recipe.inputs || {}).length > 0)) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const jobs = buildingJobs(b, spec);
    if (!(jobs > 0)) continue;
    const o = originOf(b);
    // A consumer without coordinates cannot be in any substation radius: uncovered (ratio 0).
    const hit = o ? nearestSubstation(nodes, o.x, o.y) : null;
    consumers.push({
      id: b.id,
      jobs,
      network: hit ? networkOfNode[hit.index] : -1,
    });
  }
  for (const c of consumers) {
    if (c.network < 0) continue;
    networks[c.network].demand += c.jobs;
  }
  for (const net of networks) {
    net.ratio = net.demand > 0 ? Math.min(1, net.supply / net.demand) : 1;
  }
  let unpowered = 0;
  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    const ratio = c.network >= 0 ? networks[c.network].ratio : 0;
    const key = c.id != null ? c.id : 'c' + i;
    byBuilding[key] = ratio;
    if (!(ratio > 0)) unpowered++;
  }

  state.powerGrid = { networks, byBuilding, unpowered };
  return state.powerGrid;
}

/**
 * Power ratio applied to a building's production (multiplied with the workforce ratio).
 * 1 when the setting is off, for power buildings, and for buildings that are not consumers.
 * Consumers have an entry in `state.powerGrid.byBuilding` after the first recompute.
 *
 * @param {object} state game state
 * @param {number} buildingId city building id
 * @returns {number} 0..1
 */
export function powerRatio(state, buildingId) {
  if (!powerGridEnabled(state)) return 1;
  const pg = state && state.powerGrid;
  if (!pg || !pg.byBuilding || !Object.prototype.hasOwnProperty.call(pg.byBuilding, buildingId)) return 1;
  return clamp01(pg.byBuilding[buildingId]);
}

/**
 * Inspector helper: describe a building's place in the grid without mutating state.
 * Returns null when the setting is off; `kind` is 'plant' | 'substation' | 'consumer' | 'none'.
 *
 * @param {object} state game state
 * @param {number} buildingId city building id
 * @returns {{kind:string, ratio:number, covered:boolean, generating:number, capacity:number}|null}
 */
export function powerStatus(state, buildingId) {
  if (!powerGridEnabled(state)) return null;
  const none = { kind: 'none', ratio: 1, covered: false, generating: 0, capacity: 0 };
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const b = buildings.find((x) => x && x.id === buildingId);
  if (!b) return none;
  const spec = POWER_BUILDING_BY_ID[b.buildingId];
  if (spec && spec.powerNode === 'plant') {
    const capacity = capacityOf(spec);
    let generating = b.lastRan === true ? capacity : 0;
    if (generating > 0 && workforceEnabled(state)) generating *= clamp01(staffingRatio(state, b.id));
    return { kind: 'plant', ratio: 1, covered: true, generating, capacity };
  }
  if (spec && spec.powerNode === 'substation') {
    return { kind: 'substation', ratio: 1, covered: true, generating: 0, capacity: 0 };
  }
  const citySpec = CITY_BUILDING_BY_ID[b.buildingId];
  if (!(buildingJobs(b, citySpec) > 0)) return none;
  // Only factories are wired in v1: mines, farms and civic/commercial buildings are not consumers.
  const recipe = BUILDING_RECIPES[b.buildingId];
  if (!recipe || !(Object.keys(recipe.inputs || {}).length > 0)) return none;
  const o = originOf(b);
  const nodes = collectNodes(state);
  const hit = o ? nearestSubstation(nodes, o.x, o.y) : null;
  return { kind: 'consumer', ratio: powerRatio(state, b.id), covered: !!hit, generating: 0, capacity: 0 };
}
