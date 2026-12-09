/**
 * Utility & Bottleneck Map Overlays + Physical Utility Conduits (render-only; never mutates state).
 * Supports five Republic/Nation utility & bottleneck modes:
 *  - 'power': power plants, substations, and consumer blackout/brownout states
 *  - 'water': water pumps, towers, sewage plants, and dry/overflow states
 *  - 'storage': building storage fill levels and storage_full backpressure
 *  - 'workforce': workplace staffing ratios and zero-commuter stalls
 *  - 'heating': heating plants / coal CHP / heat exchangers thermal coverage and unheated winter homes
 *
 * Also exports `drawUtilityConduits(ctx, state, heights, range, opts)` for lattice power pylons
 * + sagged wires, insulated heating pipes, water pipes in lens mode, and auto-derived MST spans.
 *
 * No imports from js/ui/.
 */
import { tileToScreen, TILE_W, TILE_H, HALF_W, HALF_H, HEIGHT_STEP } from '../iso.js';
import { powerRatio, powerGridEnabled, CLEAN_POWER_PLANTS } from '../../simulation/powerGrid.js';
import { waterRatio, waterEnabled } from '../../simulation/waterNetwork.js';
import { staffingRatio, workforceEnabled } from '../../simulation/workforce.js';
import { STORAGE_CAP } from '../../simulation/supplyChain.js';
import {
  HEATING_PLANT_RADIUS,
  COAL_PLANT_HEATING_RADIUS,
  isWinterMonth,
} from '../../simulation/citizenNeeds.js';
import {
  HEAT_EXCHANGER_RADIUS,
  HEAT_PIPE_LINK_RANGE,
} from '../../simulation/heatingNetwork.js';
import { deriveAutoUtilityLinks } from '../../simulation/utilityLinks.js';
import { NATION_BUILDING_BY_ID } from '../../simulation/nationConstruction.js';
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import {
  POWER_BUILDING_BY_ID,
  WATER_BUILDING_BY_ID,
  WAREHOUSE_STORAGE_CAP,
} from '../../config/supplyBuildings.js';
import { HEAT_EXCHANGER_ID, UTILITY_BUILDING_BY_ID } from '../../config/utilityBuildings.js';
import { BUILDING_RECIPES } from '../../config/supplyChain.js';

export const UTILITY_OVERLAY_MODES = ['power', 'water', 'storage', 'workforce', 'heating'];

const MODE_SET = new Set(UTILITY_OVERLAY_MODES);

const MODE_OK_COLORS = {
  power: { fill: 'rgba(56,189,248,0.32)', stroke: '#38bdf8' },
  water: { fill: 'rgba(6,182,212,0.32)', stroke: '#22d3ee' },
  storage: { fill: 'rgba(167,139,250,0.30)', stroke: '#a78bfa' },
  workforce: { fill: 'rgba(74,222,128,0.30)', stroke: '#4ade80' },
  heating: { fill: 'rgba(249,115,22,0.32)', stroke: '#fb923c' },
};

const STATUS_COLORS = {
  critical: { fill: 'rgba(239,68,68,0.44)', stroke: '#f87171' },
  warn: { fill: 'rgba(245,158,11,0.36)', stroke: '#fbbf24' },
  idle: { fill: 'rgba(148,163,184,0.30)', stroke: '#94a3b8' },
};

const DISPATCH_PILL_BG = 'rgba(28,26,23,0.92)';

function isCompletedBuilding(b) {
  if (!b || typeof b !== 'object') return false;
  if (typeof b.stage === 'number') return b.stage >= 3;
  if (typeof b.completed === 'boolean') return b.completed;
  return true;
}

function buildingTypeId(b) {
  return (b && (b.buildingId || b.type)) || '';
}

function buildingSpec(tid) {
  if (!tid) return null;
  return CITY_BUILDING_BY_ID[tid] || UTILITY_BUILDING_BY_ID[tid] || null;
}

function buildingOrigin(b) {
  if (!b || typeof b !== 'object') return null;
  if (typeof b.originX === 'number' && typeof b.originY === 'number') {
    return { x: b.originX, y: b.originY };
  }
  if (typeof b.x === 'number' && typeof b.y === 'number') {
    return { x: b.x, y: b.y };
  }
  if (Array.isArray(b.tiles) && b.tiles.length > 0 && typeof b.tiles[0]?.x === 'number') {
    return { x: b.tiles[0].x, y: b.tiles[0].y };
  }
  return null;
}

function buildingTiles(b) {
  if (Array.isArray(b.tiles) && b.tiles.length > 0) return b.tiles;
  const o = buildingOrigin(b);
  if (!o) return [];
  const tid = buildingTypeId(b);
  const spec = buildingSpec(tid);
  const nationDef = tid ? NATION_BUILDING_BY_ID[tid] : null;
  const fp = (Array.isArray(b.footprint) && b.footprint.length >= 2)
    ? b.footprint
    : (nationDef && Array.isArray(nationDef.footprint) && nationDef.footprint.length >= 2 ? nationDef.footprint : null);
  const fw = fp ? Math.max(1, Math.round(Number(fp[0]) || 1)) : Math.max(1, Math.round(Number(b.w || spec?.w) || 1));
  const fh = fp ? Math.max(1, Math.round(Number(fp[1]) || 1)) : Math.max(1, Math.round(Number(b.h || spec?.h) || 1));
  if (fw === 1 && fh === 1) return [o];
  const out = [];
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      out.push({ x: o.x + dx, y: o.y + dy });
    }
  }
  return out;
}

function buildingJobsCount(b) {
  const tid = buildingTypeId(b);
  const spec = buildingSpec(tid);
  const nSpec = tid ? NATION_BUILDING_BY_ID[tid] : null;
  if (typeof b?.jobs === 'number') return b.jobs;
  return Number(spec?.jobs) || Number(nSpec?.jobs) || 0;
}

function buildingPopCount(b) {
  const tid = buildingTypeId(b);
  const spec = buildingSpec(tid);
  const nSpec = tid ? NATION_BUILDING_BY_ID[tid] : null;
  if (typeof b?.pop === 'number') return b.pop;
  if (typeof b?.housingCap === 'number') return b.housingCap;
  return Number(spec?.pop) || Number(nSpec?.housingCap) || 0;
}

function isHeatExchangerBuilding(b) {
  const tid = buildingTypeId(b);
  if (tid === HEAT_EXCHANGER_ID || b?.heatingNode === 'exchanger') return true;
  const spec = buildingSpec(tid);
  return !!(spec && spec.heatingNode === 'exchanger');
}

function isHeatingPlantBuilding(b) {
  if (isHeatExchangerBuilding(b)) return false;
  const tid = buildingTypeId(b);
  if (tid === 'heating_plant' || tid === 'coal_power_plant' || tid === 'district_heating_plant') return true;
  if (typeof b?.heatingCapacity === 'number' && b.heatingCapacity > 0) return true;
  const spec = buildingSpec(tid);
  if (spec && typeof spec.heatingCapacity === 'number' && spec.heatingCapacity > 0) return true;
  const nSpec = tid ? NATION_BUILDING_BY_ID[tid] : null;
  if (nSpec && typeof nSpec.heatingCapacity === 'number' && nSpec.heatingCapacity > 0) return true;
  return false;
}

function isWinterState(state) {
  if (!state) return false;
  if (state.activeCityEvent && state.activeCityEvent.id === 'heavy_blizzard') return true;
  if (state.date && typeof state.date.month === 'number') {
    const raw = Math.floor(state.date.month);
    const m1 = raw === 12 ? 12 : (raw >= 0 && raw <= 11 ? raw + 1 : raw);
    return isWinterMonth(m1);
  }
  if (typeof state.month === 'number') return isWinterMonth(state.month);
  return false;
}

function collectAllBuildings(state) {
  const city = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const nation = Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
  if (nation.length === 0) return city;
  if (city.length === 0) return nation;
  return [...city, ...nation];
}

function storageCapacityFor(b) {
  if (!b) return STORAGE_CAP;
  const tid = buildingTypeId(b);
  if (tid === 'warehouse' || tid === 'storage_yard') return WAREHOUSE_STORAGE_CAP;
  const spec = buildingSpec(tid);
  if (spec && typeof spec.waterStorageCap === 'number' && spec.waterStorageCap > 0) return spec.waterStorageCap;
  if (spec && typeof spec.storageCap === 'number' && spec.storageCap > 0) return spec.storageCap;
  return STORAGE_CAP;
}

function makeHeightResolver(heights, map) {
  const W = map ? map.width : 0;
  const H = map ? map.height : 0;
  return (x, y) => {
    const cx = W > 0 ? Math.max(0, Math.min(W - 1, Math.round(x))) : Math.round(x);
    const cy = H > 0 ? Math.max(0, Math.min(H - 1, Math.round(y))) : Math.round(y);
    if (heights && typeof heights.centerH === 'function') return heights.centerH(cx, cy);
    if (heights && typeof heights.tileH === 'function') return heights.tileH(cx, cy);
    if (map && map.tiles && cx >= 0 && cy >= 0 && cx < W && cy < H) {
      const t = map.tiles[cy * W + cx];
      return t ? (t.height || 0) : 0;
    }
    return 0;
  };
}

/**
 * Collect read-only overlay markers for the given utility/bottleneck mode.
 * Pure & deterministic — safe to call in unit tests without DOM or canvas.
 *
 * @param {object} state game state
 * @param {'power'|'water'|'storage'|'workforce'|'heating'} mode
 * @returns {Array<{
 *   buildingId: number,
 *   kind: string,
 *   x: number,
 *   y: number,
 *   tiles: Array<{x:number,y:number}>,
 *   ratio: number,
 *   status: 'ok'|'warn'|'critical'|'idle',
 *   label: string,
 *   radius?: number,
 * }>}
 */
export function collectUtilityOverlayItems(state, mode) {
  if (!state || !MODE_SET.has(mode)) return [];
  const buildings = collectAllBuildings(state);
  if (buildings.length === 0) return [];

  const items = [];

  if (mode === 'power') {
    const usePower = powerGridEnabled(state);
    const byB = state.powerGrid && state.powerGrid.byBuilding ? state.powerGrid.byBuilding : null;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isCompletedBuilding(b)) continue;
      const o = buildingOrigin(b);
      if (!o) continue;
      const tid = buildingTypeId(b);
      const pSpec = POWER_BUILDING_BY_ID[tid] || CLEAN_POWER_PLANTS[tid];
      const nSpec = NATION_BUILDING_BY_ID[tid];
      const powerNode = (pSpec && pSpec.powerNode) || (nSpec && nSpec.powerOutput > 0 ? 'plant' : null);
      if (powerNode) {
        const active = powerNode === 'plant'
          ? (pSpec && pSpec.fuelFree ? b.operational !== false : b.lastRan !== false)
          : true;
        items.push({
          buildingId: b.id,
          kind: powerNode,
          x: o.x,
          y: o.y,
          tiles: buildingTiles(b),
          ratio: active ? 1 : 0,
          status: active ? 'ok' : 'idle',
          label: powerNode === 'plant' ? (active ? 'PWR ON' : 'PWR IDLE') : 'SUB',
        });
        continue;
      }
      const hasExplicit = typeof b.powerRatio === 'number';
      const inGrid = !!(byB && Object.prototype.hasOwnProperty.call(byB, b.id));
      const isConsumer = hasExplicit || inGrid || !!BUILDING_RECIPES[tid] || buildingJobsCount(b) > 0;
      if (!isConsumer) continue;
      const r = hasExplicit ? Math.max(0, Math.min(1, b.powerRatio)) : (usePower ? powerRatio(state, b.id) : 1);
      const status = r === 0 ? 'critical' : r < 1 ? 'warn' : 'ok';
      items.push({
        buildingId: b.id,
        kind: 'consumer',
        x: o.x,
        y: o.y,
        tiles: buildingTiles(b),
        ratio: r,
        status,
        label: r === 0 ? 'NO PWR' : `${Math.round(r * 100)}%`,
      });
    }
    return items;
  }

  if (mode === 'water') {
    const useWater = waterEnabled(state);
    const byB = state.waterNetwork && state.waterNetwork.byBuilding ? state.waterNetwork.byBuilding : null;
    const nets = state.waterNetwork && Array.isArray(state.waterNetwork.networks) ? state.waterNetwork.networks : [];
    const overflowNodes = new Set();
    for (let i = 0; i < nets.length; i++) {
      const net = nets[i];
      if (net && typeof net.sewageRatio === 'number' && net.sewageRatio < 1 && Array.isArray(net.nodes)) {
        for (let j = 0; j < net.nodes.length; j++) overflowNodes.add(net.nodes[j]);
      }
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isCompletedBuilding(b)) continue;
      const o = buildingOrigin(b);
      if (!o) continue;
      const tid = buildingTypeId(b);
      const wSpec = WATER_BUILDING_BY_ID[tid];
      const nSpec = NATION_BUILDING_BY_ID[tid];
      const waterNode = (wSpec && wSpec.waterNode) || (nSpec && nSpec.waterOutput > 0 ? 'pump' : null);
      if (waterNode) {
        const isOverflow = overflowNodes.has(b.id) || (typeof b.sewageRatio === 'number' && b.sewageRatio < 1);
        items.push({
          buildingId: b.id,
          kind: waterNode,
          x: o.x,
          y: o.y,
          tiles: buildingTiles(b),
          ratio: isOverflow ? 0 : 1,
          status: isOverflow ? 'critical' : 'ok',
          label: isOverflow ? 'SEWAGE!' : waterNode.toUpperCase(),
        });
        continue;
      }
      const hasExplicit = typeof b.waterRatio === 'number';
      const inGrid = !!(byB && Object.prototype.hasOwnProperty.call(byB, b.id));
      const hasSewage = typeof b.sewageRatio === 'number' && b.sewageRatio < 1;
      if (!hasExplicit && !inGrid && !hasSewage && buildingJobsCount(b) <= 0) continue;
      const r = hasExplicit ? Math.max(0, Math.min(1, b.waterRatio)) : (useWater ? waterRatio(state, b.id) : 1);
      const status = hasSewage || r === 0 ? 'critical' : r < 1 ? 'warn' : 'ok';
      items.push({
        buildingId: b.id,
        kind: 'consumer',
        x: o.x,
        y: o.y,
        tiles: buildingTiles(b),
        ratio: r,
        status,
        label: hasSewage ? 'SEWAGE!' : (r === 0 ? 'DRY' : `${Math.round(r * 100)}%`),
      });
    }
    return items;
  }

  if (mode === 'storage') {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isCompletedBuilding(b)) continue;
      const o = buildingOrigin(b);
      if (!o) continue;
      const tid = buildingTypeId(b);
      const store = b.storage && typeof b.storage === 'object' ? b.storage : null;
      const isStorageHub = tid === 'warehouse' || tid === 'storage_yard' ||
        tid === 'fuel_depot' || tid === 'water_tower';
      const hasBackpressure = b.bottleneck === 'storage_full';
      if (!store && !isStorageHub && !hasBackpressure) continue;

      const cap = storageCapacityFor(b);
      let maxFill = 0;
      let totalStored = 0;
      if (store) {
        const keys = Object.keys(store);
        for (let k = 0; k < keys.length; k++) {
          const v = Number(store[keys[k]]) || 0;
          if (v > 0) {
            totalStored += v;
            const frac = cap > 0 ? Math.min(1, v / cap) : 0;
            if (frac > maxFill) maxFill = frac;
          }
        }
      }
      if (!isStorageHub && !hasBackpressure && totalStored <= 0) continue;
      const ratio = hasBackpressure ? 1 : maxFill;
      const status = hasBackpressure || ratio >= 0.95 ? 'critical' : ratio >= 0.75 ? 'warn' : 'ok';
      items.push({
        buildingId: b.id,
        kind: isStorageHub ? 'warehouse' : 'producer',
        x: o.x,
        y: o.y,
        tiles: buildingTiles(b),
        ratio,
        status,
        label: hasBackpressure ? 'FULL' : `${Math.round(ratio * 100)}%`,
      });
    }
    return items;
  }

  if (mode === 'heating') {
    const winter = isWinterState(state);
    const usePower = powerGridEnabled(state);
    const byB = state.powerGrid && state.powerGrid.byBuilding ? state.powerGrid.byBuilding : null;
    const heatNet = state.heatingNetwork && typeof state.heatingNetwork === 'object' ? state.heatingNetwork : null;
    const heatByB = heatNet && heatNet.byBuilding ? heatNet.byBuilding : null;
    const suppliedHeatNodeIds = new Set();
    if (heatNet && Array.isArray(heatNet.networks)) {
      for (let i = 0; i < heatNet.networks.length; i++) {
        const net = heatNet.networks[i];
        if (net && net.supply > 0 && Array.isArray(net.nodes)) {
          for (let j = 0; j < net.nodes.length; j++) suppliedHeatNodeIds.add(net.nodes[j]);
        }
      }
    }

    const activePlants = [];
    const activeSources = [];

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isCompletedBuilding(b)) continue;
      if (!isHeatingPlantBuilding(b)) continue;
      const o = buildingOrigin(b);
      if (!o) continue;
      const tid = buildingTypeId(b);
      const spec = buildingSpec(tid);
      const nSpec = tid ? NATION_BUILDING_BY_ID[tid] : null;
      const radius =
        (typeof b.heatingRadius === 'number' && b.heatingRadius > 0 ? b.heatingRadius : 0) ||
        (spec && typeof spec.heatingRadius === 'number' && spec.heatingRadius > 0 ? spec.heatingRadius : 0) ||
        (nSpec && typeof nSpec.heatingRadius === 'number' && nSpec.heatingRadius > 0 ? nSpec.heatingRadius : 0) ||
        (tid === 'coal_power_plant' ? COAL_PLANT_HEATING_RADIUS : HEATING_PLANT_RADIUS);
      const active = b.lastRan !== false;
      if (active) {
        activePlants.push({ x: o.x, y: o.y, radius });
        activeSources.push({ x: o.x, y: o.y, radius });
      }
      items.push({
        buildingId: b.id,
        kind: 'heating_plant',
        x: o.x,
        y: o.y,
        tiles: buildingTiles(b),
        ratio: active ? 1 : 0,
        status: active ? 'ok' : 'idle',
        label: active ? 'HEAT ON' : 'HEAT OFF',
        radius,
      });
    }

    // Heat Exchanger nodes (`HEX ON` / `HEX DRY`)
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isCompletedBuilding(b)) continue;
      if (!isHeatExchangerBuilding(b)) continue;
      const o = buildingOrigin(b);
      if (!o) continue;
      const tid = buildingTypeId(b);
      const spec = buildingSpec(tid);
      const radius =
        (typeof b.heatingServiceRadius === 'number' && b.heatingServiceRadius > 0 ? b.heatingServiceRadius : 0) ||
        (spec && typeof spec.heatingServiceRadius === 'number' && spec.heatingServiceRadius > 0 ? spec.heatingServiceRadius : 0) ||
        HEAT_EXCHANGER_RADIUS;
      const pwr = typeof b.powerRatio === 'number'
        ? Math.max(0, Math.min(1, b.powerRatio))
        : (byB && Object.prototype.hasOwnProperty.call(byB, b.id)
          ? Math.max(0, Math.min(1, byB[b.id]))
          : (usePower ? powerRatio(state, b.id) : 1));
      let hasThermalFeed = false;
      if (heatNet && Array.isArray(heatNet.networks)) {
        hasThermalFeed = suppliedHeatNodeIds.has(b.id);
      } else {
        for (let pi = 0; pi < activePlants.length; pi++) {
          const pl = activePlants[pi];
          if (Math.abs(o.x - pl.x) + Math.abs(o.y - pl.y) <= HEAT_PIPE_LINK_RANGE) {
            hasThermalFeed = true;
            break;
          }
        }
      }
      const active = hasThermalFeed && pwr > 0;
      if (active) activeSources.push({ x: o.x, y: o.y, radius });
      items.push({
        buildingId: b.id,
        kind: 'heat_exchanger',
        x: o.x,
        y: o.y,
        tiles: buildingTiles(b),
        ratio: active ? pwr : 0,
        status: active ? (pwr < 1 ? 'warn' : 'ok') : 'idle',
        label: active ? 'HEX ON' : 'HEX DRY',
        radius,
      });
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isCompletedBuilding(b)) continue;
      if (isHeatingPlantBuilding(b) || isHeatExchangerBuilding(b)) continue;
      const pop = buildingPopCount(b);
      const hasExplicit = typeof b.heatingRatio === 'number';
      if (pop <= 0 && !hasExplicit) continue;
      const o = buildingOrigin(b);
      if (!o) continue;

      let r;
      if (hasExplicit) {
        r = Math.max(0, Math.min(1, b.heatingRatio));
      } else if (heatByB && Object.prototype.hasOwnProperty.call(heatByB, b.id)) {
        const pwr = typeof b.powerRatio === 'number'
          ? Math.max(0, Math.min(1, b.powerRatio))
          : (byB && Object.prototype.hasOwnProperty.call(byB, b.id)
            ? Math.max(0, Math.min(1, byB[b.id]))
            : (usePower ? powerRatio(state, b.id) : 1));
        r = Math.max(0, Math.min(1, heatByB[b.id])) * pwr;
      } else {
        let covered = false;
        for (let pi = 0; pi < activeSources.length; pi++) {
          const pl = activeSources[pi];
          const dist = Math.abs(o.x - pl.x) + Math.abs(o.y - pl.y);
          if (dist <= pl.radius) {
            covered = true;
            break;
          }
        }
        if (!covered) {
          r = 0;
        } else {
          const pwr = typeof b.powerRatio === 'number'
            ? Math.max(0, Math.min(1, b.powerRatio))
            : (byB && Object.prototype.hasOwnProperty.call(byB, b.id)
              ? Math.max(0, Math.min(1, byB[b.id]))
              : (usePower ? powerRatio(state, b.id) : 1));
          r = pwr;
        }
      }

      const status = r === 0 ? (winter ? 'critical' : 'warn') : r < 1 ? 'warn' : 'ok';
      items.push({
        buildingId: b.id,
        kind: 'home',
        x: o.x,
        y: o.y,
        tiles: buildingTiles(b),
        ratio: r,
        status,
        label: r === 0 ? (winter ? 'COLD!' : 'NO HEAT') : (r >= 1 ? 'HEATED' : `${Math.round(r * 100)}%`),
      });
    }
    return items;
  }

  // mode === 'workforce'
  const useWorkforce = workforceEnabled(state);
  const wfByB = state.workforce && state.workforce.byBuilding ? state.workforce.byBuilding : null;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isCompletedBuilding(b)) continue;
    const o = buildingOrigin(b);
    if (!o) continue;
    const jobs = buildingJobsCount(b);
    const hasExplicit = typeof b.staffingRatio === 'number';
    const inWf = !!(wfByB && Object.prototype.hasOwnProperty.call(wfByB, b.id));
    if (jobs <= 0 && !hasExplicit && !inWf) continue;
    const r = hasExplicit ? Math.max(0, Math.min(1, b.staffingRatio)) : (useWorkforce ? staffingRatio(state, b.id) : 1);
    const status = r === 0 ? 'critical' : r < 0.7 ? 'warn' : 'ok';
    items.push({
      buildingId: b.id,
      kind: 'workplace',
      x: o.x,
      y: o.y,
      tiles: buildingTiles(b),
      ratio: r,
      status,
      label: r === 0 ? '0% STAFF' : `${Math.round(r * 100)}%`,
    });
  }
  return items;
}

/** Draw an isometric diamond highlight centered at tile (x, y), conforming to slopes when heights.tileCorners is available. */
function drawTileDiamond(ctx, x, y, h, fill, stroke, heights = null) {
  let cx;
  let cy;
  ctx.beginPath();
  if (heights && typeof heights.tileCorners === 'function') {
    const c = heights.tileCorners(x, y);
    const sx = (x - y) * HALF_W;
    const fy = (x + y) * HALF_H;
    ctx.moveTo(sx, fy - HALF_H - c[0] * HEIGHT_STEP);
    ctx.lineTo(sx + HALF_W, fy - c[1] * HEIGHT_STEP);
    ctx.lineTo(sx, fy + HALF_H - c[2] * HEIGHT_STEP);
    ctx.lineTo(sx - HALF_W, fy - c[3] * HEIGHT_STEP);
    cx = sx;
    cy = fy - ((c[0] + c[1] + c[2] + c[3]) / 4) * HEIGHT_STEP;
  } else {
    const p = tileToScreen(x, y, h);
    const hw = TILE_W / 2;
    const hh = TILE_H / 2;
    ctx.moveTo(p.x, p.y - hh);
    ctx.lineTo(p.x + hw, p.y);
    ctx.lineTo(p.x, p.y + hh);
    ctx.lineTo(p.x - hw, p.y);
    cx = p.x;
    cy = p.y;
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  return { cx, cy };
}

/** Draw a Railhead Dispatch dark pill label at (cx, cy) with status border and left accent bar. */
function drawDispatchPill(ctx, label, cx, cy, borderColor) {
  if (typeof ctx.fillText !== 'function') return;
  ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const measured = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 6;
  const padX = 7;
  const accentW = 2.5;
  const pillW = Math.max(28, Math.ceil(measured) + padX * 2 + accentW);
  const pillH = 16;
  const rx = cx - pillW / 2;
  const ry = cy - pillH / 2;
  const rad = 4;
  const accent = borderColor || '#fb923c';

  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(rx, ry, pillW, pillH, rad);
  } else if (typeof ctx.rect === 'function') {
    ctx.rect(rx, ry, pillW, pillH);
  } else {
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + pillW, ry);
    ctx.lineTo(rx + pillW, ry + pillH);
    ctx.lineTo(rx, ry + pillH);
    ctx.closePath();
  }
  ctx.fillStyle = DISPATCH_PILL_BG;
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  if (typeof ctx.fillRect === 'function') {
    ctx.fillStyle = accent;
    ctx.fillRect(rx + 1, ry + 2, accentW, pillH - 4);
  }

  ctx.fillStyle = '#f3ede0';
  ctx.fillText(label, cx + accentW * 0.5, cy);
}

/** Draw a dark-backed dashed `#fb923c` thermal coverage ring around (ox, oy) at Manhattan radius `radius`. */
function drawThermalCoverageRing(ctx, ox, oy, radius, hAt) {
  if (!(radius > 0)) return;
  const pN = tileToScreen(ox, oy - radius, hAt(ox, oy - radius));
  const pE = tileToScreen(ox + radius, oy, hAt(ox + radius, oy));
  const pS = tileToScreen(ox, oy + radius, hAt(ox, oy + radius));
  const pW = tileToScreen(ox - radius, oy, hAt(ox - radius, oy));

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pN.x, pN.y);
  ctx.lineTo(pE.x, pE.y);
  ctx.lineTo(pS.x, pS.y);
  ctx.lineTo(pW.x, pW.y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(251,146,60,0.06)';
  ctx.fill();

  // Pass 1: solid dark backing stroke for contrast on bright/snowy terrain
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(15, 13, 11, 0.80)';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Pass 2: crisp dashed #fb923c thermal perimeter
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 4]);
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  ctx.restore();
}

/**
 * Pure canvas overlay renderer for Republic/Nation utility & bottleneck modes.
 * Zero state mutation.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} stateOrGame game state (or `{ state }` game wrapper)
 * @param {object|null} [camOrHeights=null] Camera with `visibleTileRange()` or Heights object with `centerH(x,y)`
 * @param {{mode?:'power'|'water'|'storage'|'workforce'|'heating',enabled?:boolean,heights?:any,range?:{x0:number,x1:number,y0:number,y1:number}}} [opts={}]
 * @returns {number} count of rendered overlay items
 */
export function drawUtilityOverlay(ctx, stateOrGame, camOrHeights = null, opts = {}) {
  if (!ctx || opts.enabled === false) return 0;
  const simState = stateOrGame && stateOrGame.map ? stateOrGame : (stateOrGame && stateOrGame.state);
  if (!simState || !simState.map) return 0;

  const mode = opts.mode;
  if (!MODE_SET.has(mode)) return 0;

  const items = collectUtilityOverlayItems(simState, mode);
  if (items.length === 0) return 0;

  const map = simState.map;
  const W = map.width;
  const H = map.height;

  const range = opts.range || (camOrHeights && typeof camOrHeights.visibleTileRange === 'function'
    ? camOrHeights.visibleTileRange()
    : { x0: 0, y0: 0, x1: W - 1, y1: H - 1 });
  const heights = opts.heights || (
    camOrHeights && (typeof camOrHeights.centerH === 'function' || typeof camOrHeights.tileH === 'function')
      ? camOrHeights
      : null
  );

  const inRange = (x, y) => x >= range.x0 && x <= range.x1 && y >= range.y0 && y <= range.y1;
  const hAt = makeHeightResolver(heights, map);

  const zoom = typeof opts.zoom === 'number' && Number.isFinite(opts.zoom)
    ? opts.zoom
    : (camOrHeights && typeof camOrHeights.zoom === 'number' && Number.isFinite(camOrHeights.zoom) ? camOrHeights.zoom : 1);
  const okPalette = MODE_OK_COLORS[mode] || MODE_OK_COLORS.power;
  let rendered = 0;

  ctx.save();

  // In heating mode, draw dashed #fb923c thermal coverage rings around active heating plants & heat exchangers
  if (mode === 'heating') {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if ((item.kind !== 'heating_plant' && item.kind !== 'heat_exchanger') || !(item.ratio > 0)) continue;
      const r = item.radius || (item.kind === 'heat_exchanger' ? HEAT_EXCHANGER_RADIUS : HEATING_PLANT_RADIUS);
      if (
        item.x + r < range.x0 || item.x - r > range.x1 ||
        item.y + r < range.y0 || item.y - r > range.y1
      ) continue;
      drawThermalCoverageRing(ctx, item.x, item.y, r, hAt);
    }
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    // Multi-tile culling: render if ANY tile in the footprint falls within range
    let anyInRange = false;
    for (let t = 0; t < item.tiles.length; t++) {
      if (inRange(item.tiles[t].x, item.tiles[t].y)) {
        anyInRange = true;
        break;
      }
    }
    if (!anyInRange) continue;

    const palette = STATUS_COLORS[item.status] || okPalette;
    let sumCx = 0;
    let sumCy = 0;
    let countPts = 0;
    for (let t = 0; t < item.tiles.length; t++) {
      const tile = item.tiles[t];
      const pt = tileToScreen(tile.x, tile.y, hAt(tile.x, tile.y));
      sumCx += pt.x;
      sumCy += pt.y;
      countPts++;
      if (!inRange(tile.x, tile.y)) continue;
      drawTileDiamond(ctx, tile.x, tile.y, hAt(tile.x, tile.y), palette.fill, palette.stroke, heights);
    }
    const isProducerOrHub = item.kind !== 'consumer' && item.kind !== 'home' && item.kind !== 'workplace';
    const showPill = zoom >= 0.65
      || item.status === 'critical'
      || item.status === 'warn'
      || (isProducerOrHub && item.status !== 'ok');
    if (countPts > 0 && item.label && showPill) {
      drawDispatchPill(ctx, item.label, sumCx / countPts, sumCy / countPts, palette.stroke);
    }
    rendered++;
  }
  ctx.restore();
  return rendered;
}

const PYLON_TOWER_H = 22;
const PYLON_BASE_W = 5.0;
const PYLON_TOP_W = 1.9;
const PYLON_UPPER_ARM_W = 7.4;
const PYLON_LOWER_ARM_W = 5.8;
const PYLON_UPPER_ARM_OFF = 4.0;
const PYLON_LOWER_ARM_OFF = 9.8;
const PYLON_SPIRE_H = 3.6;
const PYLON_INSULATOR_DROP = 3.2;

function drawBoxPath(ctx, x, y, w, h) {
  if (typeof ctx.rect === 'function') {
    ctx.rect(x, y, w, h);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  }
}

function drawEllipseFill(ctx, cx, cy, rx, ry, fillStyle) {
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  } else {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const px = cx + Math.cos(a) * rx;
      const py = cy + Math.sin(a) * ry;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  ctx.fill();
}

/** Draw a 3-bay high-voltage lattice steel power pylon with footings, spire & 3-disc ceramic insulators. */
function drawPowerPylon(ctx, x, y, lensMode) {
  const towerH = PYLON_TOWER_H;
  const baseW = PYLON_BASE_W;
  const topW = PYLON_TOP_W;
  const upperW = PYLON_UPPER_ARM_W;
  const lowerW = PYLON_LOWER_ARM_W;
  const upperY = y - towerH + PYLON_UPPER_ARM_OFF;
  const lowerY = y - towerH + PYLON_LOWER_ARM_OFF;
  const topY = y - towerH;
  const spireY = topY - PYLON_SPIRE_H;

  // 1. Elliptical ground shadow
  drawEllipseFill(ctx, x + 1.4, y + 1.0, 6.8, 2.7, 'rgba(15, 23, 42, 0.24)');

  // 2. Twin poured-concrete pier footings
  ctx.fillStyle = '#94a3b8';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  drawBoxPath(ctx, x - baseW - 1.4, y - 1.2, 2.8, 2.4);
  drawBoxPath(ctx, x + baseW - 1.4, y - 1.2, 2.8, 2.4);
  ctx.fill();
  ctx.stroke();

  // Helper tracing the 3-bay tapered lattice + cross-arms + earth-wire spire
  const traceLattice = () => {
    ctx.beginPath();
    // Tapered main legs
    ctx.moveTo(x - baseW, y);
    ctx.lineTo(x - topW, topY);
    ctx.moveTo(x + baseW, y);
    ctx.lineTo(x + topW, topY);
    // Earth-wire peak spire
    ctx.moveTo(x - topW, topY);
    ctx.lineTo(x, spireY);
    ctx.lineTo(x + topW, topY);
    // 3 bays of horizontal girts + X-bracing diagonals
    const bayFracs = [0.06, 0.36, 0.66, 0.96];
    const halfAt = (f) => baseW + (topW - baseW) * f;
    const yAt = (f) => y - towerH * f;
    for (let b = 0; b < 3; b++) {
      const f0 = bayFracs[b];
      const f1 = bayFracs[b + 1];
      const w0 = halfAt(f0);
      const w1 = halfAt(f1);
      const yb0 = yAt(f0);
      const yb1 = yAt(f1);
      ctx.moveTo(x - w0, yb0);
      ctx.lineTo(x + w0, yb0);
      ctx.moveTo(x - w0, yb0);
      ctx.lineTo(x + w1, yb1);
      ctx.moveTo(x + w0, yb0);
      ctx.lineTo(x - w1, yb1);
    }
    ctx.moveTo(x - topW, topY);
    ctx.lineTo(x + topW, topY);
    // Upper & lower cross-arms with hanger bracing
    ctx.moveTo(x - upperW, upperY);
    ctx.lineTo(x + upperW, upperY);
    ctx.moveTo(x - upperW, upperY);
    ctx.lineTo(x - topW, topY);
    ctx.moveTo(x + upperW, upperY);
    ctx.lineTo(x + topW, topY);

    ctx.moveTo(x - lowerW, lowerY);
    ctx.lineTo(x + lowerW, lowerY);
    ctx.moveTo(x - lowerW, lowerY);
    ctx.lineTo(x - halfAt(0.72), yAt(0.72));
    ctx.moveTo(x + lowerW, lowerY);
    ctx.lineTo(x + halfAt(0.72), yAt(0.72));
  };

  // 3. Dark ink underlay + galvanized steel highlight
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = lensMode ? '#0c4a6e' : '#1e293b';
  ctx.lineWidth = 2.0;
  traceLattice();
  ctx.stroke();

  ctx.strokeStyle = lensMode ? '#38bdf8' : '#cbd5e1';
  ctx.lineWidth = 1.0;
  traceLattice();
  ctx.stroke();

  // 4. Hanging 3-disc ceramic insulator strings at all 4 cross-arm tips
  const armTips = [
    [x - upperW, upperY],
    [x + upperW, upperY],
    [x - lowerW, lowerY],
    [x + lowerW, lowerY],
  ];
  ctx.strokeStyle = lensMode ? '#0369a1' : '#334155';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  for (let i = 0; i < armTips.length; i++) {
    const [tx, ty] = armTips[i];
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx, ty + PYLON_INSULATOR_DROP);
  }
  ctx.stroke();

  ctx.fillStyle = lensMode ? '#bae6fd' : '#d6d3d1';
  ctx.strokeStyle = lensMode ? '#0284c7' : '#78716c';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  for (let i = 0; i < armTips.length; i++) {
    const [tx, ty] = armTips[i];
    for (let d = 0; d < 3; d++) {
      const dy = ty + 0.65 + d * 0.95;
      drawBoxPath(ctx, tx - 1.25, dy, 2.5, 0.68);
    }
  }
  ctx.fill();
  ctx.stroke();
}

/** Draw 5 sagged catenary power wires anchored to pylon insulator tips + ground shadow + aviation spheres. */
function drawPowerSpan(ctx, p0, p1, lensMode) {
  const towerH = PYLON_TOWER_H;
  const upperW = PYLON_UPPER_ARM_W;
  const lowerW = PYLON_LOWER_ARM_W;
  const upperOff = towerH - PYLON_UPPER_ARM_OFF - PYLON_INSULATOR_DROP;
  const lowerOff = towerH - PYLON_LOWER_ARM_OFF - PYLON_INSULATOR_DROP;
  const spireOff = towerH + PYLON_SPIRE_H;

  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const sag = Math.min(13, Math.max(3.2, dist * 0.085));
  const mx = (p0.x + p1.x) * 0.5;

  const traceCat = (x0, y0, x1, y1, s) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    if (typeof ctx.quadraticCurveTo === 'function') {
      ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 + s, x1, y1);
    } else {
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
  };

  // Subtle ground shadow curve
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 1.2;
  traceCat(p0.x + 2, p0.y + 1, p1.x + 2, p1.y + 1, sag * 0.35);

  // 4 phase conductors anchored to the 4 ceramic insulator tips (2 upper, 2 lower)
  const conductors = [
    [-upperW, upperOff, sag],
    [upperW, upperOff, sag],
    [-lowerW, lowerOff, sag * 0.95],
    [lowerW, lowerOff, sag * 0.95],
  ];
  ctx.strokeStyle = lensMode ? 'rgba(56,189,248,0.90)' : 'rgba(30,41,59,0.78)';
  ctx.lineWidth = lensMode ? 1.25 : 0.95;
  for (let i = 0; i < conductors.length; i++) {
    const [ox, elev, cSag] = conductors[i];
    traceCat(p0.x + ox, p0.y - elev, p1.x + ox, p1.y - elev, cSag);
  }

  // 5th wire: overhead earth wire linking pylon peak spires
  const earthSag = sag * 0.62;
  const ey0 = p0.y - spireOff;
  const ey1 = p1.y - spireOff;
  const ecy = (ey0 + ey1) * 0.5 + earthSag;
  ctx.strokeStyle = lensMode ? 'rgba(186,230,253,0.85)' : 'rgba(71,85,105,0.68)';
  ctx.lineWidth = lensMode ? 0.95 : 0.72;
  traceCat(p0.x, ey0, p1.x, ey1, earthSag);

  // Red/white aviation warning spheres on long spans (dist > 90)
  if (dist > 90) {
    const spheres = [
      { t: 0.33, fill: '#ef4444', stroke: '#991b1b' },
      { t: 0.67, fill: '#f8fafc', stroke: '#475569' },
    ];
    for (let i = 0; i < spheres.length; i++) {
      const { t, fill, stroke } = spheres[i];
      const u = 1 - t;
      const sx = u * u * p0.x + 2 * u * t * mx + t * t * p1.x;
      const sy = u * u * ey0 + 2 * u * t * ecy + t * t * ey1;
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      if (typeof ctx.arc === 'function') {
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
      } else {
        drawBoxPath(ctx, sx - 2, sy - 2, 4, 4);
      }
      ctx.fill();
      ctx.stroke();
    }
  }
}

/** Build polyline waypoints for a heating pipe with optional thermal expansion U-loop on spans >= 48px. */
function buildHeatingPipePoints(ax, ay, bx, by, nx, ny, dist) {
  if (dist < 48) {
    return [[ax, ay], [bx, by]];
  }
  const ux = (bx - ax) / dist;
  const uy = (by - ay) / dist;
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const halfLoop = 5.0;
  const loopOut = 6.2;
  const pA = [mx - ux * halfLoop, my - uy * halfLoop];
  const pB = [pA[0] + nx * loopOut, pA[1] + ny * loopOut];
  const pD = [mx + ux * halfLoop, my + uy * halfLoop];
  const pC = [pD[0] + nx * loopOut, pD[1] + ny * loopOut];
  return [[ax, ay], pA, pB, pC, pD, [bx, by]];
}

function strokePolyline(ctx, pts, dy = 0) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1] + dy);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1] + dy);
  }
  ctx.stroke();
}

/** Draw twin parallel insulated district heating pipes with sleeper stanchions, seam rings & U-loops. */
function drawHeatingPipeSpan(ctx, p0, p1, lensMode) {
  const elev = 4.5;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Ground shadow
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.20)';
  ctx.lineWidth = 5.4;
  ctx.beginPath();
  ctx.moveTo(p0.x + 1.0, p0.y + 1.0);
  ctx.lineTo(p1.x + 1.0, p1.y + 1.0);
  ctx.stroke();

  // 2. Concrete sleeper stanchions every 22px with steel H-frame saddles
  const stepPx = 22;
  const count = Math.max(1, Math.floor(dist / stepPx));
  for (let i = 1; i <= count; i++) {
    const frac = i / (count + 1);
    const gx = p0.x + dx * frac;
    const gy = p0.y + dy * frac;
    const ey = gy - elev;
    // Concrete sleeper pad
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    drawBoxPath(ctx, gx - 2.6, gy - 0.9, 5.2, 2.0);
    ctx.fill();
    ctx.stroke();
    // Steel H-frame saddle
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(gx - 1.7, gy);
    ctx.lineTo(gx - 1.7, ey + 0.6);
    ctx.moveTo(gx + 1.7, gy);
    ctx.lineTo(gx + 1.7, ey + 0.6);
    ctx.moveTo(gx - 2.4, ey + 0.6);
    ctx.lineTo(gx + 2.4, ey + 0.6);
    ctx.stroke();
  }

  // 3. Twin parallel supply/return insulated pipes (±1.4px) with optional U-loop (dist >= 48)
  const pipeOffsets = [-1.4, 1.4];
  const jacketColors = lensMode ? ['#ea580c', '#fb923c'] : ['#cbd5e1', '#b8c4d0'];
  const stripeColors = ['#fb923c', '#f97316'];

  for (let pi = 0; pi < pipeOffsets.length; pi++) {
    const off = pipeOffsets[pi];
    const ax = p0.x + nx * off;
    const ay = p0.y - elev + ny * off;
    const bx = p1.x + nx * off;
    const by = p1.y - elev + ny * off;
    const pts = buildHeatingPipePoints(ax, ay, bx, by, nx, ny, dist);

    // #1e293b outline
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = lensMode ? 3.2 : 2.7;
    strokePolyline(ctx, pts);

    // Insulated aluminum/thermal jacket
    ctx.strokeStyle = jacketColors[pi];
    ctx.lineWidth = lensMode ? 2.0 : 1.7;
    strokePolyline(ctx, pts);

    // Thermal orange identification core stripe
    ctx.strokeStyle = stripeColors[pi];
    ctx.lineWidth = lensMode ? 1.0 : 0.7;
    strokePolyline(ctx, pts);

    // Top specular sheen
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.65;
    strokePolyline(ctx, pts, -0.65);
  }

  // 4. Aluminum-jacket seam rings every ~12px along span
  const seamStep = 12;
  const seamCount = Math.floor(dist / seamStep);
  if (seamCount >= 1) {
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let s = 1; s < seamCount; s++) {
      const f = (s * seamStep) / dist;
      if (dist >= 48 && Math.abs(f - 0.5) < 6 / dist) continue;
      const sx = p0.x + dx * f;
      const sy = p0.y - elev + dy * f;
      ctx.moveTo(sx - nx * 2.5, sy - ny * 2.5);
      ctx.lineTo(sx + nx * 2.5, sy + ny * 2.5);
    }
    ctx.stroke();
  }
}

/** Draw a flanged manifold tee riser with concrete anchor pad, bolted collar & pressure-relief valve. */
function drawHeatingPipeManifoldTee(ctx, p, lensMode) {
  const elev = 4.5;
  // Concrete anchor pad
  ctx.fillStyle = '#94a3b8';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  drawBoxPath(ctx, p.x - 4.5, p.y - 1.4, 9.0, 3.2);
  ctx.fill();
  ctx.stroke();

  // Twin vertical drop risers to anchor pad
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(p.x - 1.3, p.y - elev);
  ctx.lineTo(p.x - 1.3, p.y + 0.5);
  ctx.moveTo(p.x + 1.3, p.y - elev);
  ctx.lineTo(p.x + 1.3, p.y + 0.5);
  ctx.stroke();

  ctx.strokeStyle = lensMode ? '#ea580c' : '#cbd5e1';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(p.x - 1.3, p.y - elev);
  ctx.lineTo(p.x - 1.3, p.y + 0.5);
  ctx.moveTo(p.x + 1.3, p.y - elev);
  ctx.lineTo(p.x + 1.3, p.y + 0.5);
  ctx.stroke();

  // Bolted flange collar across pipe elevation
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  drawBoxPath(ctx, p.x - 4.4, p.y - elev - 1.4, 8.8, 2.8);
  ctx.fill();
  ctx.stroke();
  // Flange bolts
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  drawBoxPath(ctx, p.x - 3.6, p.y - elev - 0.5, 1.0, 1.0);
  drawBoxPath(ctx, p.x + 2.6, p.y - elev - 0.5, 1.0, 1.0);
  ctx.fill();

  // Pressure-relief valve stem + cap
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - elev - 1.4);
  ctx.lineTo(p.x, p.y - elev - 4.8);
  ctx.stroke();
  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  if (typeof ctx.arc === 'function') {
    ctx.arc(p.x, p.y - elev - 5.0, 1.4, 0, Math.PI * 2);
  } else {
    drawBoxPath(ctx, p.x - 1.4, p.y - elev - 6.4, 2.8, 2.8);
  }
  ctx.fill();
  ctx.stroke();
}

/** Draw an underground water pipe span (revealed in `'water'` lens mode). */
function drawWaterPipeSpan(ctx, p0, p1) {
  ctx.save();
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([5, 3]);
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.stroke();
  ctx.restore();
}

function collectConduitNodes(state, kind) {
  const buildings = collectAllBuildings(state);
  const nodes = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isCompletedBuilding(b)) continue;
    const o = buildingOrigin(b);
    if (!o) continue;
    const tid = buildingTypeId(b);
    if (kind === 'power_line') {
      const pSpec = POWER_BUILDING_BY_ID[tid] || CLEAN_POWER_PLANTS[tid];
      if (!pSpec || !pSpec.powerNode) continue;
      nodes.push({ b, spec: pSpec, x: o.x, y: o.y, id: typeof b.id === 'number' ? b.id : i });
    } else if (kind === 'water_pipe') {
      const wSpec = WATER_BUILDING_BY_ID[tid];
      if (!wSpec || !wSpec.waterNode) continue;
      nodes.push({ b, spec: wSpec, x: o.x, y: o.y, id: typeof b.id === 'number' ? b.id : i });
    } else if (kind === 'heating_pipe') {
      if (!isHeatingPlantBuilding(b) && !isHeatExchangerBuilding(b)) continue;
      const spec = buildingSpec(tid);
      nodes.push({ b, spec, x: o.x, y: o.y, id: typeof b.id === 'number' ? b.id : i });
    }
  }
  nodes.sort((a, b) => a.id - b.id);
  return nodes;
}

/**
 * Draw physical utility corridors (`power_line`, `heating_pipe`, and `water_pipe` in water lens)
 * plus auto-derived MST spans (`deriveAutoUtilityLinks`) when `physicalUtilityCorridors` is off.
 * Pure & read-only — never mutates `state`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} state game state
 * @param {object|null} heights Heights object with `centerH(x,y)`
 * @param {{x0:number,y0:number,x1:number,y1:number}|null} range visible tile bounds
 * @param {{mode?:'base'|'power'|'water'|'heating'}} [opts={}]
 * @returns {number} count of rendered conduit spans/segments
 */
export function drawUtilityConduits(ctx, state, heights, range, opts = {}) {
  if (!ctx || !state || !state.map) return 0;
  const mode = opts.mode || 'base';
  const map = state.map;
  const bounds = range || { x0: 0, y0: 0, x1: map.width - 1, y1: map.height - 1 };
  const inRange = (x, y) => x >= bounds.x0 && x <= bounds.x1 && y >= bounds.y0 && y <= bounds.y1;
  const hAt = makeHeightResolver(heights, map);

  const showPower = mode === 'base' || mode === 'power';
  const showHeating = mode === 'base' || mode === 'heating';
  const showWater = mode === 'water';

  let drawn = 0;
  ctx.save();

  // 1. Explicit physical utility links from `state.utilityLinks.links`
  const links = state.utilityLinks && Array.isArray(state.utilityLinks.links)
    ? state.utilityLinks.links
    : [];
  for (let li = 0; li < links.length; li++) {
    const link = links[li];
    if (!link || !Array.isArray(link.tiles) || link.tiles.length === 0) continue;
    if (link.kind === 'power_line' && !showPower) continue;
    if (link.kind === 'heating_pipe' && !showHeating) continue;
    if (link.kind === 'water_pipe' && !showWater) continue;

    let anyVisible = false;
    for (let ti = 0; ti < link.tiles.length; ti++) {
      if (inRange(link.tiles[ti].x, link.tiles[ti].y)) {
        anyVisible = true;
        break;
      }
    }
    if (!anyVisible) continue;

    const pts = link.tiles.map((t) => tileToScreen(t.x, t.y, hAt(t.x, t.y)));
    if (link.kind === 'power_line') {
      const pylonIdx = [];
      for (let ti = 0; ti < pts.length; ti++) {
        if (ti === 0 || ti === pts.length - 1 || ti % 2 === 0) {
          pylonIdx.push(ti);
        }
      }
      for (let pi = 0; pi < pylonIdx.length; pi++) {
        const pt = pts[pylonIdx[pi]];
        drawPowerPylon(ctx, pt.x, pt.y, mode === 'power');
      }
      for (let pi = 1; pi < pylonIdx.length; pi++) {
        drawPowerSpan(ctx, pts[pylonIdx[pi - 1]], pts[pylonIdx[pi]], mode === 'power');
        drawn++;
      }
      if (pylonIdx.length === 1) drawn++;
    } else if (link.kind === 'heating_pipe') {
      for (let ti = 1; ti < pts.length; ti++) {
        drawHeatingPipeSpan(ctx, pts[ti - 1], pts[ti], mode === 'heating');
        drawn++;
      }
      if (pts.length > 0) {
        drawHeatingPipeManifoldTee(ctx, pts[0], mode === 'heating');
        if (pts.length > 1) drawHeatingPipeManifoldTee(ctx, pts[pts.length - 1], mode === 'heating');
      }
      if (pts.length === 1) drawn++;
    } else if (link.kind === 'water_pipe') {
      for (let ti = 1; ti < pts.length; ti++) {
        drawWaterPipeSpan(ctx, pts[ti - 1], pts[ti]);
        drawn++;
      }
      if (pts.length === 1) drawn++;
    }
  }

  // 2. Auto-derived MST visual spans when physicalUtilityCorridors is off
  const physicalCorridors = state.settings?.physicalUtilityCorridors === true;
  if (!physicalCorridors) {
    const autoKinds = [];
    if (showPower) autoKinds.push('power_line');
    if (showHeating) autoKinds.push('heating_pipe');
    if (showWater) autoKinds.push('water_pipe');

    for (let ki = 0; ki < autoKinds.length; ki++) {
      const kind = autoKinds[ki];
      const nodes = collectConduitNodes(state, kind);
      if (nodes.length < 2) continue;
      const edges = deriveAutoUtilityLinks(state, kind, nodes);
      for (let ei = 0; ei < edges.length; ei++) {
        const e = edges[ei];
        if (!inRange(e.x0, e.y0) && !inRange(e.x1, e.y1)) continue;
        const p0 = tileToScreen(e.x0, e.y0, hAt(e.x0, e.y0));
        const p1 = tileToScreen(e.x1, e.y1, hAt(e.x1, e.y1));
        if (kind === 'power_line') {
          drawPowerPylon(ctx, p0.x, p0.y, mode === 'power');
          drawPowerPylon(ctx, p1.x, p1.y, mode === 'power');
          drawPowerSpan(ctx, p0, p1, mode === 'power');
        } else if (kind === 'heating_pipe') {
          drawHeatingPipeSpan(ctx, p0, p1, mode === 'heating');
          drawHeatingPipeManifoldTee(ctx, p0, mode === 'heating');
          drawHeatingPipeManifoldTee(ctx, p1, mode === 'heating');
        } else if (kind === 'water_pipe') {
          drawWaterPipeSpan(ctx, p0, p1);
        }
        drawn++;
      }
    }
  }

  ctx.restore();
  return drawn;
}

/**
 * Toggle or select a utility overlay mode on the renderer.
 * - With explicit `mode`: toggles that mode on/off (switching off any other utility mode).
 * - Without `mode`: cycles off -> 'power' -> 'water' -> 'storage' -> 'workforce' -> 'heating' -> off.
 *
 * @param {object} renderer
 * @param {'power'|'water'|'storage'|'workforce'|'heating'} [mode]
 * @returns {string|false}
 */
export function toggleUtilityOverlay(renderer, mode) {
  if (!renderer) return false;
  if (!renderer.overlay) renderer.overlay = {};
  const cur = renderer.overlay.utility || false;
  let next;
  if (mode !== undefined) {
    if (!MODE_SET.has(mode)) return cur;
    next = cur === mode ? false : mode;
  } else {
    const idx = cur ? UTILITY_OVERLAY_MODES.indexOf(cur) : -1;
    next = idx < 0 ? UTILITY_OVERLAY_MODES[0]
      : (idx + 1 < UTILITY_OVERLAY_MODES.length ? UTILITY_OVERLAY_MODES[idx + 1] : false);
  }
  renderer.overlay.utility = next;
  return next;
}

/** Read current active utility overlay mode (or false). */
export function getUtilityOverlayMode(renderer) {
  const cur = renderer && renderer.overlay ? renderer.overlay.utility : false;
  return MODE_SET.has(cur) ? cur : false;
}
