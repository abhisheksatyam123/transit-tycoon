/**
 * Wave 20 Track C1 — District Heating Network (`heating_plant`, `coal_power_plant`, `heat_exchanger`).
 * Pure and deterministic (zero DOM, zero Math.random, zero UI/renderer imports).
 *
 * `state.heatingNetwork` is lazily created only when `recomputeHeatingNetwork(state)` is invoked
 * (gated by `republicMode` in `simulation/industry/supplyChain.js` and `simulation/city/citizenNeeds.js`), keeping Classic Mode
 * world hashes byte-identical.
 */
import { CITY_BUILDING_BY_ID } from '../../../config/city/cityBuildings.js';
import {
  HEATING_PLANT_CAPACITY,
  HEATING_PLANT_RADIUS,
  COAL_PLANT_HEATING_RADIUS,
} from '../../../config/industry/supplyBuildings.js';
import { HEAT_EXCHANGER_ID, UTILITY_BUILDING_BY_ID } from '../../../config/city/utilityBuildings.js';
import { staffingRatio, workforceEnabled, powerGridEnabled, powerRatio } from '../cityStateHelpers.js';
import { nodesConnectedByCorridor } from './utilityLinks.js';

/** Max Manhattan pipe link range (tiles) between heating plants and heat exchangers in Visual Mode. */
export const HEAT_PIPE_LINK_RANGE = 24;

/** Manhattan residential service radius (tiles) of a `heat_exchanger`. */
export const HEAT_EXCHANGER_RADIUS = 12;

/** Rated resident population capacity of a single `heat_exchanger`. */
export const HEAT_EXCHANGER_CAPACITY = 800;

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : (n > 1 ? 1 : n);
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function isCompleted(b) {
  if (!b || typeof b !== 'object') return false;
  if (typeof b.stage === 'number') return b.stage === 3;
  return b.completed === true;
}

function originOf(building) {
  if (!building) return null;
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

function specOf(buildingId) {
  if (!buildingId) return null;
  return CITY_BUILDING_BY_ID[buildingId] || UTILITY_BUILDING_BY_ID[buildingId] || null;
}

function isHeatExchanger(b, spec) {
  if (!b) return false;
  return b.buildingId === HEAT_EXCHANGER_ID
    || b.heatingNode === 'exchanger'
    || !!(spec && spec.heatingNode === 'exchanger');
}

function isHeatingPlant(b, spec) {
  if (!b || isHeatExchanger(b, spec)) return false;
  const id = b.buildingId;
  if (id === 'heating_plant' || id === 'coal_power_plant' || id === 'district_heating_plant') return true;
  if (typeof b.heatingCapacity === 'number' && b.heatingCapacity > 0) return true;
  if (spec && typeof spec.heatingCapacity === 'number' && spec.heatingCapacity > 0) return true;
  return false;
}

function isShopBuilding(b, spec) {
  const category = b.category || (spec && spec.category);
  return category === 'commercial';
}

function linkRangeOf(node) {
  const r = node.b?.heatingLinkRange ?? node.spec?.heatingLinkRange;
  return Number.isFinite(r) && r >= 0 ? r : HEAT_PIPE_LINK_RANGE;
}

function plantServiceRadiusOf(b, spec) {
  if (typeof b.heatingRadius === 'number' && b.heatingRadius > 0) return b.heatingRadius;
  if (spec && typeof spec.heatingRadius === 'number' && spec.heatingRadius > 0) return spec.heatingRadius;
  return b.buildingId === 'coal_power_plant' ? COAL_PLANT_HEATING_RADIUS : HEATING_PLANT_RADIUS;
}

function exchangerServiceRadiusOf(b, spec) {
  if (typeof b.heatingServiceRadius === 'number' && b.heatingServiceRadius > 0) return b.heatingServiceRadius;
  if (spec && typeof spec.heatingServiceRadius === 'number' && spec.heatingServiceRadius > 0) return spec.heatingServiceRadius;
  return HEAT_EXCHANGER_RADIUS;
}

function plantBaseCapacityOf(b, spec) {
  if (typeof b.heatingCapacity === 'number' && b.heatingCapacity > 0) return b.heatingCapacity;
  if (spec && typeof spec.heatingCapacity === 'number' && spec.heatingCapacity > 0) return spec.heatingCapacity;
  return HEATING_PLANT_CAPACITY;
}

function exchangerCapacityOf(b, spec) {
  if (typeof b.heatingCapacity === 'number' && b.heatingCapacity > 0) return b.heatingCapacity;
  if (spec && typeof spec.heatingCapacity === 'number' && spec.heatingCapacity > 0) return spec.heatingCapacity;
  return HEAT_EXCHANGER_CAPACITY;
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

/** Collect completed heating nodes (plants + exchangers) in ascending id order. */
function collectHeatingNodes(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const nodes = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isCompleted(b)) continue;
    const spec = specOf(b.buildingId);
    let kind = null;
    if (isHeatExchanger(b, spec)) kind = 'exchanger';
    else if (isHeatingPlant(b, spec)) kind = 'plant';
    if (!kind) continue;
    const o = originOf(b);
    if (!o) continue;
    nodes.push({
      b,
      spec,
      kind,
      x: o.x,
      y: o.y,
      id: typeof b.id === 'number' ? b.id : Infinity,
      order: i,
    });
  }
  nodes.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return nodes;
}

/**
 * Recompute `state.heatingNetwork` (`{ networks, byBuilding, exchangerLoad, unheated }`).
 *
 * Links `heating_plant` / `coal_power_plant` (`plant`) and `heat_exchanger` (`exchanger`) via
 * Manhattan `<= 24` in Visual Mode or `nodesConnectedByCorridor(state, 'heating_pipe', nodes)`
 * when `state.settings?.physicalUtilityCorridors === true`.
 * Assigns residential buildings to nearest `heat_exchanger` (radius 12) or directly to
 * `heating_plant`/`coal_power_plant` (radius 18/14), clamping by plant supply, exchanger load,
 * and exchanger `powerRatio`.
 *
 * @param {object} state game state
 * @returns {{networks:Array<object>,byBuilding:Record<string,number>,exchangerLoad:Record<string,number>,unheated:number}|null}
 */
export function recomputeHeatingNetwork(state) {
  if (!state) return null;

  const nodes = collectHeatingNodes(state);
  const physicalCorridors = state.settings?.physicalUtilityCorridors === true;

  let components;
  if (physicalCorridors) {
    components = nodesConnectedByCorridor(state, 'heating_pipe', nodes).components;
  } else {
    const parent = nodes.map((_, i) => i);
    const rank = nodes.map(() => 0);
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
        if (d > Math.min(linkRangeOf(a), linkRangeOf(b))) continue;
        const ra = findRoot(parent, i);
        const rb = findRoot(parent, j);
        if (ra === rb) continue;
        if (rank[ra] < rank[rb]) parent[ra] = rb;
        else if (rank[ra] > rank[rb]) parent[rb] = ra;
        else { parent[rb] = ra; rank[ra]++; }
      }
    }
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

  const useWf = workforceEnabled(state) && !!state.workforce;
  const usePwr = powerGridEnabled(state) && !!state.powerGrid;

  const exchangerPower = new Array(nodes.length).fill(1);
  const nodePower = new Array(nodes.length).fill(1);
  const networks = components.map((indices, ci) => {
    let supply = 0;
    const ids = [];
    for (const ni of indices) {
      const node = nodes[ni];
      ids.push(node.id);
      if (node.kind === 'exchanger') {
        const pwr = typeof node.b.powerRatio === 'number'
          ? clamp01(node.b.powerRatio)
          : (usePwr ? clamp01(powerRatio(state, node.b.id)) : 1);
        exchangerPower[ni] = pwr;
        nodePower[ni] = pwr;
        continue;
      }
      if (node.b.lastRan !== true) {
        nodePower[ni] = 0;
        continue;
      }
      const baseCap = plantBaseCapacityOf(node.b, node.spec);
      const staff = typeof node.b.staffingRatio === 'number'
        ? clamp01(node.b.staffingRatio)
        : (useWf ? clamp01(staffingRatio(state, node.b.id)) : 1);
      let pwr = 1;
      if (typeof node.b.powerRatio === 'number') {
        pwr = clamp01(node.b.powerRatio);
      } else if (node.b.buildingId !== 'coal_power_plant' && usePwr) {
        pwr = clamp01(powerRatio(state, node.b.id));
      }
      nodePower[ni] = pwr;
      supply += baseCap * staff * pwr;
    }
    const first = nodes[indices[0]];
    return {
      id: Number.isFinite(first.id) ? first.id : 'heat' + ci,
      supply: round3(supply),
      demand: 0,
      ratio: 1,
      nodes: ids,
    };
  });

  // Collect completed residential consumers in ascending id order
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const consumers = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isCompleted(b)) continue;
    const spec = specOf(b.buildingId);
    if (isShopBuilding(b, spec) || isHeatExchanger(b, spec) || isHeatingPlant(b, spec)) continue;
    const pop = typeof b.pop === 'number' ? b.pop : (spec && typeof spec.pop === 'number' ? spec.pop : 0);
    if (!(pop > 0)) continue;
    const o = originOf(b);
    consumers.push({
      b,
      id: typeof b.id === 'number' ? b.id : Infinity,
      rawId: b.id,
      order: i,
      x: o ? o.x : null,
      y: o ? o.y : null,
      pop,
      nodeIndex: -1,
      network: -1,
    });
  }
  consumers.sort((a, b) => (a.id - b.id) || (a.order - b.order));

  // Assign each residential building to nearest live/powered node (supply > 0 && powerRatio > 0),
  // falling back to nearest dead/unpowered node only when no live node covers the home.
  const isNodeLive = (ni) => {
    const netIdx = networkOfNode[ni];
    if (netIdx < 0 || !(networks[netIdx].supply > 0)) return false;
    return nodePower[ni] > 0;
  };
  const exchangerAssigned = new Map();
  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    if (c.x === null || c.y === null) continue;
    let bestIdx = -1;
    let bestDist = Infinity;
    let bestLive = false;
    let bestNode = null;
    for (let ni = 0; ni < nodes.length; ni++) {
      const node = nodes[ni];
      const radius = node.kind === 'exchanger'
        ? exchangerServiceRadiusOf(node.b, node.spec)
        : plantServiceRadiusOf(node.b, node.spec);
      const d = Math.abs(node.x - c.x) + Math.abs(node.y - c.y);
      if (d > radius) continue;
      const live = isNodeLive(ni);
      const better =
        bestNode === null ||
        (live && !bestLive) ||
        (live === bestLive && (
          d < bestDist ||
          (d === bestDist && (node.id < bestNode.id || (node.id === bestNode.id && node.order < bestNode.order)))
        ));
      if (better) {
        bestNode = node;
        bestIdx = ni;
        bestDist = d;
        bestLive = live;
      }
    }
    if (bestIdx >= 0) {
      c.nodeIndex = bestIdx;
      c.network = networkOfNode[bestIdx];
      if (nodes[bestIdx].kind === 'exchanger') {
        exchangerAssigned.set(bestIdx, (exchangerAssigned.get(bestIdx) || 0) + c.pop);
      } else {
        networks[c.network].demand += c.pop;
      }
    }
  }

  // Cap per-exchanger network demand at exchangerCapacityOf(...) so an overloaded exchanger
  // cannot starve sibling exchangers on the same heating network.
  for (const [ni, assigned] of exchangerAssigned.entries()) {
    const node = nodes[ni];
    const cap = exchangerCapacityOf(node.b, node.spec);
    const netIdx = networkOfNode[ni];
    if (netIdx >= 0) {
      networks[netIdx].demand += Math.min(assigned, cap);
    }
  }

  for (const net of networks) {
    net.ratio = net.demand > 0 ? Math.min(1, net.supply / net.demand) : (net.supply > 0 ? 1 : 0);
  }

  const exchangerLoad = {};
  for (let ni = 0; ni < nodes.length; ni++) {
    const node = nodes[ni];
    if (node.kind !== 'exchanger') continue;
    const exId = Number.isFinite(node.id) ? node.id : 'hex' + ni;
    const cap = exchangerCapacityOf(node.b, node.spec);
    const assigned = exchangerAssigned.get(ni) || 0;
    exchangerLoad[exId] = cap > 0 ? round3(assigned / cap) : 0;
  }

  const byBuilding = {};
  let unheated = 0;
  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    let ratio = c.network >= 0 ? networks[c.network].ratio : 0;
    if (c.nodeIndex >= 0 && nodes[c.nodeIndex].kind === 'exchanger') {
      const exNode = nodes[c.nodeIndex];
      const exId = Number.isFinite(exNode.id) ? exNode.id : 'hex' + c.nodeIndex;
      const load = exchangerLoad[exId] || 0;
      if (load > 1) ratio = Math.min(ratio, 1 / load);
      ratio *= exchangerPower[c.nodeIndex];
    }
    ratio = round3(clamp01(ratio));
    const key = c.rawId != null ? c.rawId : 'h' + i;
    byBuilding[key] = ratio;
    if (!(ratio > 0)) unheated++;
  }

  state.heatingNetwork = { networks, byBuilding, exchangerLoad, unheated };
  return state.heatingNetwork;
}
