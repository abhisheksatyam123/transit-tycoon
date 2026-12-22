/**
 * Deterministic tile-scaled city building placement, staged construction, and demolition.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.cityBuildings` is created lazily on first `placeCityBuilding` call so baseline
 * world-hashes of untouched games remain completely unchanged.
 */
import { CITY_BUILDING_BY_ID, rotatedFootprint } from '../../config/city/cityBuildings.js';
import { inBounds, getTile, markAreaDirty } from '../world/map.js';
import { levelThenBuild } from '../world/levelFootprint.js';
import { objectBlocks } from '../transport/build/trackRules.js';
import { spend } from '../company/economy.js';
import { ownerMismatch, RIVAL_OWNED } from '../core/owner.js';
import { constructionTotal } from '../company/prices.js';
import { infiniteMoney, getSetting } from '../core/settings.js';
import { validateExtractorPlacement, getDepositAt, DEPOSIT_BY_ID } from '../industry/deposits.js';
import { computeEnvironmentMap } from './environment.js';
import { isBuildingUnlocked, getBuildingTechRequirement } from './cityServices.js';
import { consumeBuildingMaterials, physicalResourcesEnabled, SUPPLY_CYCLE_TICKS } from '../industry/supplyChain.js';
import { BUILDING_MATERIAL_BONUS } from '../../config/industry/supplyChain.js';
import { getTechBonuses } from '../progression/techTree.js';
import {
  materialConstructionEnabled,
  createSiteForBuilding,
  siteProgressAllowance,
  drawSiteFromStorages,
} from './constructionSites.js';
import { registerConstructionOffice } from './constructionManager.js';
import { registerRailConstructionOffice } from '../transport/rail/railConstruction.js';
import { nearestTown } from '../core/state.js';
import { recomputePopulation, tileHasSpecialInfra } from './towns.js';
import { recomputeAllAcceptance } from '../transport/stations/stations.js';

/** Sync nearest town's population and station acceptance after a residential city building completes or is demolished. */
function syncTownPopulationForBuilding(state, b, fallbackX, fallbackY) {
  if (!state || !b || !(b.pop > 0) || !Array.isArray(state.towns) || state.towns.length === 0) return;
  const bx = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : fallbackX);
  const by = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : fallbackY);
  if (typeof bx !== 'number' || typeof by !== 'number') return;
  const nt = nearestTown(state, bx, by);
  if (nt) {
    recomputePopulation(state, nt);
    if (Array.isArray(state.stations)) recomputeAllAcceptance(state);
  }
}

/** Auto-register a completed `construction_office` city building in `state.construction.offices` (idempotent). */
function autoRegisterConstructionOffice(state, building, isFirst = false) {
  if (!state || !building || building.buildingId !== 'construction_office' || building.stage !== 3) return null;
  const existing = state.construction && Array.isArray(state.construction.offices)
    ? state.construction.offices.find((o) => o && o.buildingId === building.id)
    : null;
  if (existing) return existing;
  const ownerId = building.ownerId ?? null;
  const ownerHasOffice = Boolean(
    state.construction &&
    Array.isArray(state.construction.offices) &&
    state.construction.offices.some((o) => o && (o.ownerId ?? null) === ownerId),
  );
  const isFirstOffice = isFirst || !ownerHasOffice;
  const res = registerConstructionOffice(state, {
    x: building.originX,
    y: building.originY,
    w: building.w,
    h: building.h,
    buildingId: building.id,
    ownerId,
    name: `Construction Office #${building.id}`,
    vehicles: isFirstOffice ? ['excavator', 'crane'] : undefined,
    sourceConfig: { autoSource: true, allowCustomsImport: true, preferLocal: true },
  });
  return res && res.ok ? res.office : null;
}

/** Auto-register a completed `rail_construction_office` city building in `state.construction.railOffices` (idempotent). */
function autoRegisterRailConstructionOffice(state, building) {
  if (!state || !building || building.buildingId !== 'rail_construction_office' || building.stage !== 3) return null;
  const existing = state.construction && Array.isArray(state.construction.railOffices)
    ? state.construction.railOffices.find((o) => o && o.buildingId === building.id)
    : null;
  if (existing) return existing;
  const res = registerRailConstructionOffice(state, {
    x: building.originX,
    y: building.originY,
    w: building.w,
    h: building.h,
    buildingId: building.id,
    ownerId: building.ownerId ?? null,
    name: `Rail Construction Office #${building.id}`,
  });
  return res && res.ok ? res.office : null;
}

/** Ordered construction stages indexed 0..3. */
export const BUILDING_STAGES = ['excavation', 'foundation', 'frame', 'complete'];

/** Tier-1 extractors gated by geological deposits when Republic Mode is active on a deposit map. */
export const REPUBLIC_DEPOSIT_EXTRACTORS = Object.freeze({
  iron_mine: 'iron',
  bauxite_mine: 'bauxite',
  coal_mine: 'coal',
  grain_farm: 'fertile',
  gravel_quarry: 'stone',
  oil_pumpjack: 'oil',
  logging_camp: 'timber',
});

/** True when `map` has geological deposits enabled (explicit `map.deposits` or any `tile.deposit`). */
function mapHasDeposits(map) {
  if (!map) return false;
  if (map.deposits) return true;
  if (!Array.isArray(map.tiles)) return false;
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] && map.tiles[i].deposit) return true;
  }
  return false;
}

/** Normalize quarter-turn rotation to 0..3 (or 0 for non-rotatable specs). */
function normalizeRot(spec, rot) {
  if (!spec || !spec.rotatable) return 0;
  return ((Math.trunc(Number(rot) || 0) % 4) + 4) % 4;
}

/** Collect all perimeter road tiles orthogonally adjacent to the footprint rectangle. */
function findAdjacentRoadEdges(map, cx, cy, w, h) {
  const edges = [];
  // North edge
  for (let dx = 0; dx < w; dx++) {
    const x = cx + dx;
    const y = cy - 1;
    const t = getTile(map, x, y);
    if (t && t.road) edges.push({ x, y, side: 'north' });
  }
  // East edge
  for (let dy = 0; dy < h; dy++) {
    const x = cx + w;
    const y = cy + dy;
    const t = getTile(map, x, y);
    if (t && t.road) edges.push({ x, y, side: 'east' });
  }
  // South edge
  for (let dx = 0; dx < w; dx++) {
    const x = cx + dx;
    const y = cy + h;
    const t = getTile(map, x, y);
    if (t && t.road) edges.push({ x, y, side: 'south' });
  }
  // West edge
  for (let dy = 0; dy < h; dy++) {
    const x = cx - 1;
    const y = cy + dy;
    const t = getTile(map, x, y);
    if (t && t.road) edges.push({ x, y, side: 'west' });
  }
  return edges;
}

/** Derive stage index (0..3) from completion percentage (0..100). */
function stageForProgress(progress) {
  if (progress >= 100) return 3;
  if (progress >= 60) return 2;
  if (progress >= 25) return 1;
  return 0;
}

/**
 * Validate placement of a city building at `(cx, cy)` with rotation `rot`.
 * Does not mutate `state`.
 *
 * @param {object} state game state containing `map`
 * @param {string|object} buildingId building id from `CITY_BUILDING_BY_ID` or spec object
 * @param {number} cx origin tile x
 * @param {number} cy origin tile y
 * @param {number} [rot=0] quarter-turn rotation
 * @returns {{
 *   ok:boolean, error:string|null, spec:object|null, w:number, h:number, rot:number,
 *   tiles:{x:number,y:number}[], cost:number, hasRoadAccess:boolean,
 *   roadEdges:{x:number,y:number,side:string}[], avgNoise:number, avgPollution:number,
 *   suitability:'ideal'|'fair'|'poor', warnings:string[]
 * }}
 */
export function validateBuildingPlacement(state, buildingId, cx, cy, rot = 0, opts = null) {
  const spec = typeof buildingId === 'string' ? CITY_BUILDING_BY_ID[buildingId] : buildingId;
  if (!spec || !spec.id) {
    return {
      ok: false,
      error: 'Unknown building type',
      spec: null,
      w: 0,
      h: 0,
      rot: 0,
      tiles: [],
      cost: 0,
      hasRoadAccess: false,
      roadEdges: [],
      avgNoise: 0,
      avgPollution: 0,
      suitability: 'poor',
      warnings: [],
    };
  }
  if (!isBuildingUnlocked(state, spec.id, opts && opts.owner !== undefined ? opts.owner : undefined)) {
    const req = getBuildingTechRequirement(spec.id);
    const fp = rotatedFootprint(spec, cx, cy, rot);
    return {
      ok: false,
      error: `Requires research: ${req ? req.name : spec.id}`,
      spec,
      w: fp.w,
      h: fp.h,
      rot,
      tiles: fp.tiles,
      cost: spec.cost,
      hasRoadAccess: false,
      roadEdges: [],
      avgNoise: 0,
      avgPollution: 0,
      suitability: 'poor',
      warnings: [`Unlock ${req ? req.name : 'required tech'} in Tech Tree`],
    };
  }

  const normRot = normalizeRot(spec, rot);
  const { w, h, tiles } = rotatedFootprint(spec, cx, cy, normRot);
  const cost = state ? constructionTotal(state, spec.cost) : Math.round(spec.cost);
  const map = state && state.map;

  if (!map || !map.tiles) {
    return {
      ok: false,
      error: 'Missing map',
      spec,
      w,
      h,
      rot: normRot,
      tiles,
      cost,
      hasRoadAccess: false,
      roadEdges: [],
      avgNoise: 0,
      avgPollution: 0,
      suitability: 'poor',
      warnings: [],
    };
  }

  let error = null;
  let minH = Infinity;
  let maxH = -Infinity;

  for (let i = 0; i < tiles.length; i++) {
    const { x, y } = tiles[i];
    if (!inBounds(map, x, y)) {
      if (!error) error = 'Out of map bounds';
      continue;
    }
    const tile = getTile(map, x, y);
    const th = typeof tile.height === 'number' ? tile.height : 0;
    if (th < minH) minH = th;
    if (th > maxH) maxH = th;

    if (!error) {
      if (tile.terrain === 'water') error = "Can't build on water";
      else if (tile.building) error = 'Tile occupied by an existing building';
      else if (tile.road) error = 'Road in the way';
      else if (tile.rail) error = 'Rail in the way';
      else if (objectBlocks(tile)) error = 'Transmitter or lighthouse in the way';
      else if (tileHasSpecialInfra(tile)) error = 'Bridge, tunnel, or aqueduct in the way';
    }
  }

  if (!error && minH !== Infinity && (maxH - minH) > 1 && !(opts && opts.levelGround)) {
    error = 'Terrain slope too steep across footprint';
  }

  const roadEdges = findAdjacentRoadEdges(map, cx, cy, w, h);
  const hasRoadAccess = roadEdges.length > 0;
  if (!error && spec.requiresRoadAccess !== false && !hasRoadAccess) {
    error = 'Requires adjacent road access';
  }

  let depositRichness = null;
  const requiredDepositType = REPUBLIC_DEPOSIT_EXTRACTORS[spec.id] || null;
  if (
    !error &&
    !(opts && opts.ignoreDeposits) &&
    getSetting(state, 'republicMode') === true &&
    requiredDepositType &&
    mapHasDeposits(map)
  ) {
    let depCheck = validateExtractorPlacement(map, spec.id, cx, cy, w, h);
    if (depCheck.ok && !depCheck.depositType) {
      let bestRichness = 0;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const dep = getDepositAt(map, cx + dx, cy + dy);
          if (dep && dep.type === requiredDepositType && dep.richness > bestRichness) {
            bestRichness = dep.richness;
          }
        }
      }
      if (bestRichness > 0) {
        depCheck = { ok: true, depositType: requiredDepositType, richness: bestRichness, error: null };
      } else {
        const depSpec = DEPOSIT_BY_ID[requiredDepositType];
        depCheck = {
          ok: false,
          depositType: requiredDepositType,
          richness: 0,
          error: `${spec.id} requires a ${depSpec ? depSpec.name : requiredDepositType} deposit within its footprint.`,
        };
      }
    }
    if (!depCheck.ok) {
      error = depCheck.error || `${spec.id} requires a matching geological deposit within its footprint.`;
    } else if (typeof depCheck.richness === 'number') {
      depositRichness = depCheck.richness;
    }
  }

  // Evaluate live noise and pollution across in-bounds footprint tiles
  const env = opts && opts.skipEnv ? null : computeEnvironmentMap(state);
  let noiseSum = 0;
  let pollSum = 0;
  let sampleCount = 0;
  if (env && env.width > 0 && env.height > 0) {
    for (let i = 0; i < tiles.length; i++) {
      const { x, y } = tiles[i];
      if (!inBounds(map, x, y)) continue;
      const idx = y * env.width + x;
      noiseSum += env.noise[idx] || 0;
      pollSum += env.pollution[idx] || 0;
      sampleCount++;
    }
  }

  const avgNoise = sampleCount > 0 ? Math.round((noiseSum / sampleCount) * 100) / 100 : 0;
  const avgPollution = sampleCount > 0 ? Math.round((pollSum / sampleCount) * 100) / 100 : 0;

  const warnings = [];
  const tol = typeof spec.maxNoiseTolerance === 'number' ? spec.maxNoiseTolerance : 70;
  const highNoise = avgNoise > tol;
  const modNoise = !highNoise && avgNoise > tol * 0.75;
  const highPoll = avgPollution > 45;
  const modPoll = !highPoll && avgPollution > 25;

  if (highNoise) warnings.push(`Noise (${avgNoise}) exceeds tolerance (${tol})`);
  else if (modNoise) warnings.push(`Elevated noise (${avgNoise})`);
  if (highPoll) warnings.push(`High pollution (${avgPollution})`);
  else if (modPoll) warnings.push(`Moderate pollution (${avgPollution})`);

  let suitability = 'ideal';
  if (highNoise || highPoll) suitability = 'poor';
  else if (modNoise || modPoll) suitability = 'fair';

  return {
    ok: !error,
    error,
    spec,
    w,
    h,
    rot: normRot,
    tiles,
    cost,
    hasRoadAccess,
    roadEdges,
    avgNoise,
    avgPollution,
    suitability,
    warnings,
    depositRichness,
  };
}

/**
 * Place a tile-scaled city building on the map, charging `company` unless `opts.free`.
 * Lazily initializes `state.cityBuildings` on first placement.
 *
 * @param {object} state game state
 * @param {object|null} company company paying construction cost
 * @param {string} buildingId building id from `CITY_BUILDING_BY_ID`
 * @param {number} cx origin tile x
 * @param {number} cy origin tile y
 * @param {number} [rot=0] quarter-turn rotation
 * @param {{free?:boolean, staged?:boolean}} [opts={}]
 * @returns {{ok:boolean, error?:string, id:number|null, cost:number, tiles:{x:number,y:number}[], building:object|null, suitability:string}}
 */
export function placeCityBuilding(state, company, buildingId, cx, cy, rot = 0, opts = {}) {
  if (opts && opts.levelGround) {
    // level the footprint to one height first (simulation/world/levelFootprint.js), one action: refused -> ground untouched.
    // opts.dryRun prices it (level + building) without changing anything.
    const v0 = validateBuildingPlacement(state, buildingId, cx, cy, rot, { ...opts, skipEnv: true });
    if (!v0.ok) return { ok: false, error: v0.error, id: null, cost: 0, tiles: v0.tiles, building: null, suitability: v0.suitability };
    const res = levelThenBuild({ state }, v0.tiles, opts, (c, o) => {
      const co = !company ? company : company === state.company ? c.state.company : ((c.state.rivals || []).find((k) => k.id === company.id) || company);
      return placeCityBuildingCore(c.state, co, buildingId, cx, cy, rot, o);
    });
    return res.ok || res.id !== undefined ? res : { ...res, id: null, cost: 0, tiles: v0.tiles, building: null, suitability: v0.suitability };
  }
  return placeCityBuildingCore(state, company, buildingId, cx, cy, rot, opts);
}

function placeCityBuildingCore(state, company, buildingId, cx, cy, rot = 0, opts = {}) {
  const v = validateBuildingPlacement(state, buildingId, cx, cy, rot, opts);
  if (!v.ok) {
    return {
      ok: false,
      error: v.error,
      id: null,
      cost: 0,
      tiles: v.tiles,
      building: null,
      suitability: v.suitability,
    };
  }

  const free = !!opts.free || !!(state && state.editor);
  const cost = free ? 0 : v.cost;
  if (!free && company && !infiniteMoney(state) && company.money < cost) {
    return {
      ok: false,
      error: 'Not enough money',
      id: null,
      cost: 0,
      tiles: v.tiles,
      building: null,
      suitability: v.suitability,
    };
  }

  if (opts && opts.dryRun) {
    return { ok: true, id: null, cost, tiles: v.tiles, building: null, suitability: v.suitability };
  }

  if (!free && company && cost > 0) {
    spend(company, 'construction', cost);
  }

  if (!Array.isArray(state.cityBuildings)) state.cityBuildings = [];
  let maxId = state._cityBuildingSeq || 0;
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (b && b.id > maxId) maxId = b.id;
  }
  const id = maxId + 1;
  state._cityBuildingSeq = id;

  const ownerId = (opts && opts.owner !== undefined)
    ? (opts.owner ?? null)
    : (state && state.activeCompanyId != null
      ? state.activeCompanyId
      : (company && company !== state.company && company.id != null ? company.id : null));

  // Bootstrap rule: each company's first construction_office completes immediately (stage 3) and
  // auto-registers even under staged / noInstantConstruction mode, avoiding a chicken-and-egg deadlock.
  const ownerHasOffice = Boolean(
    state.construction &&
    Array.isArray(state.construction.offices) &&
    state.construction.offices.some((o) => o && (o.ownerId ?? null) === ownerId),
  );
  const isFirstConstructionOffice =
    v.spec.id === 'construction_office' &&
    !ownerHasOffice;
  const staged = isFirstConstructionOffice ? false : !!opts.staged;
  const stage = staged ? 0 : 3;
  const progress = staged ? 0 : 100;

  for (let i = 0; i < v.tiles.length; i++) {
    const { x, y } = v.tiles[i];
    const tile = getTile(state.map, x, y);
    const tileRec = {
      type: 'city',
      id,
      buildingId: v.spec.id,
      originX: cx,
      originY: cy,
      w: v.w,
      h: v.h,
      rot: v.rot,
      anchor: x === cx && y === cy,
      stage,
      progress,
    };
    if (ownerId != null) tileRec.ownerId = ownerId;
    tile.building = tileRec;
  }
  markAreaDirty(state.map, { x0: cx, y0: cy, x1: cx + v.w - 1, y1: cy + v.h - 1 });

  let speedMultiplier = 1;
  let materialsUsed = false;
  // Material construction: staged sites need steel/concrete delivered (see constructionSites.js).
  // It replaces the old optional stockpile bonus path; with the setting off the code below is unchanged.
  const materialSite = !!(staged && !opts.free && materialConstructionEnabled(state));
  if (staged && !opts.free && !materialSite) {
    const matBonus = BUILDING_MATERIAL_BONUS[v.spec.category];
    if (matBonus) {
      const matRes = consumeBuildingMaterials(state, matBonus.steel || 0, matBonus.concrete || 0);
      speedMultiplier = matRes.speedMultiplier || 1;
      materialsUsed = !!matRes.used;
    }
  }
  const building = {
    id,
    buildingId: v.spec.id,
    category: v.spec.category,
    originX: cx,
    originY: cy,
    w: v.w,
    h: v.h,
    rot: v.rot,
    tiles: v.tiles.map((t) => ({ x: t.x, y: t.y })),
    stage,
    progress,
    buildTicks: v.spec.buildTicks,
    speedMultiplier,
    materialsUsed,
    cost,
    suitability: v.suitability,
    pop: v.spec.pop,
    jobs: v.spec.jobs,
    builtTick: state.tick || 0,
  };
  if (ownerId != null) {
    building.ownerId = ownerId;
  }
  if (typeof v.depositRichness === 'number') {
    building.depositRichness = v.depositRichness;
  }
  // Sites stay on the finished record (plain JSON for saves); the inspector hides them at stage 3.
  if (materialSite) createSiteForBuilding(building, state);
  state.cityBuildings.push(building);
  if (building.buildingId === 'construction_office' && building.stage === 3) {
    autoRegisterConstructionOffice(state, building, isFirstConstructionOffice);
  }
  if (building.buildingId === 'rail_construction_office' && building.stage === 3) {
    autoRegisterRailConstructionOffice(state, building);
  }
  if (building.stage === 3 && building.pop > 0) {
    syncTownPopulationForBuilding(state, building);
  }

  return {
    ok: true,
    id,
    cost,
    tiles: building.tiles,
    building,
    suitability: v.suitability,
  };
}

/**
 * Deterministically advance all staged city buildings (`stage < 3`) by one simulation tick.
 * Updates `progress` by `100 / buildTicks`, transitions stages at 25% / 60% / 100%,
 * and syncs every footprint tile.
 *
 * @param {object} state game state
 * @returns {{advanced:number, completed:number}}
 */
export function tickCityBuildingConstruction(state) {
  if (!state || !Array.isArray(state.cityBuildings) || state.cityBuildings.length === 0) {
    return { advanced: 0, completed: 0 };
  }

  let advanced = 0;
  let completed = 0;
  const materialOn = materialConstructionEnabled(state);
  // Non-physical games pull outstanding site materials from the global stockpile once per supply
  // cycle (physical resources are delivered by vehicles instead; see constructionSites.js).
  if (materialOn && !physicalResourcesEnabled(state) && (Math.trunc(state.tick) || 0) % SUPPLY_CYCLE_TICKS === 0) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b || b.stage >= 3 || !b.site) continue;
      drawSiteFromStorages(state, b);
    }
  }
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (!b || b.stage >= 3) continue;

    const { buildSpeedMult } = getTechBonuses(state, b.ownerId ?? null);
    const techBuildMult = buildSpeedMult > 0 && Number.isFinite(buildSpeedMult) ? buildSpeedMult : 1;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const buildTicks = Math.max(1, b.buildTicks || (spec ? spec.buildTicks : 20));
    const stepBase = (100 / buildTicks) * (b.speedMultiplier || 1);
    const step = techBuildMult !== 1 ? stepBase * techBuildMult : stepBase;
    const nextProgress = b.progress + step;
    let target = nextProgress >= 99.9999 ? 100 : Math.min(100, nextProgress);
    // Material sites cap progress at the fraction of materials delivered; work resumes as more arrives.
    if (materialOn && b.site) {
      const allowance = siteProgressAllowance(b);
      const capProgress = allowance >= 1 ? 100 : allowance * 100;
      if (target > capProgress) target = capProgress;
    }
    const prevStage = b.stage;
    b.progress = target;
    b.stage = stageForProgress(b.progress);

    if (state.map && Array.isArray(b.tiles)) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let j = 0; j < b.tiles.length; j++) {
        const { x, y } = b.tiles[j];
        const tile = getTile(state.map, x, y);
        if (tile && tile.building && tile.building.type === 'city' && tile.building.id === b.id) {
          tile.building.stage = b.stage;
          tile.building.progress = b.progress;
          if (x < x0) x0 = x;
          if (y < y0) y0 = y;
          if (x > x1) x1 = x;
          if (y > y1) y1 = y;
        }
      }
      if (b.stage !== prevStage && x0 <= x1) {
        markAreaDirty(state.map, { x0, y0, x1, y1 });
      }
    }

    advanced++;
    if (b.stage === 3) {
      completed++;
      if (b.buildingId === 'construction_office') {
        autoRegisterConstructionOffice(state, b);
      }
      if (b.buildingId === 'rail_construction_office') {
        autoRegisterRailConstructionOffice(state, b);
      }
      if (b.pop > 0) {
        syncTownPopulationForBuilding(state, b);
      }
    }
  }

  return { advanced, completed };
}

/**
 * Demolish the city building occupying `(x, y)` (anchor or any footprint tile),
 * clearing every tile of its footprint and removing it from `state.cityBuildings`.
 *
 * @param {object} state game state
 * @param {object|null} company company performing demolition
 * @param {number} x tile x
 * @param {number} y tile y
 * @returns {{ok:boolean, error?:string, id:number|null, buildingId?:string|null, tilesCleared:number, tiles:{x:number,y:number}[]}}
 */
export function demolishCityBuilding(state, company, x, y, opts = {}) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, error: 'Out of map bounds', id: null, buildingId: null, tilesCleared: 0, tiles: [] };
  }

  const tile = getTile(state.map, x, y);
  if (!tile || !tile.building || tile.building.type !== 'city') {
    return { ok: false, error: 'No city building at tile', id: null, buildingId: null, tilesCleared: 0, tiles: [] };
  }

  const { id, buildingId, originX, originY, w, h } = tile.building;
  let rec = null;
  if (Array.isArray(state.cityBuildings)) {
    rec = state.cityBuildings.find((b) => b && b.id === id) || null;
  }

  const caller = (opts && opts.owner !== undefined)
    ? (opts.owner ?? null)
    : (state && state.activeCompanyId != null
      ? state.activeCompanyId
      : (company && company !== state.company && company.id != null ? company.id : null));
  if (ownerMismatch(rec || tile.building, { owner: caller })) {
    return { ok: false, error: RIVAL_OWNED, id: null, buildingId: null, tilesCleared: 0, tiles: [] };
  }

  const coords = [];
  if (rec && Array.isArray(rec.tiles)) {
    for (let i = 0; i < rec.tiles.length; i++) coords.push({ x: rec.tiles[i].x, y: rec.tiles[i].y });
  } else {
    const fw = w || 1;
    const fh = h || 1;
    for (let dy = 0; dy < fh; dy++) {
      for (let dx = 0; dx < fw; dx++) {
        coords.push({ x: originX + dx, y: originY + dy });
      }
    }
  }

  let tilesCleared = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < coords.length; i++) {
    const cx0 = coords[i].x, cy0 = coords[i].y;
    const t = getTile(state.map, cx0, cy0);
    if (t && t.building && t.building.type === 'city' && t.building.id === id) {
      t.building = null;
      tilesCleared++;
      if (cx0 < x0) x0 = cx0;
      if (cy0 < y0) y0 = cy0;
      if (cx0 > x1) x1 = cx0;
      if (cy0 > y1) y1 = cy0;
    }
  }
  if (tilesCleared > 0) {
    markAreaDirty(state.map, { x0, y0, x1, y1 });
  }

  if (Array.isArray(state.cityBuildings)) {
    state.cityBuildings = state.cityBuildings.filter((b) => b && b.id !== id);
  }
  if (state.factoryConduits && Array.isArray(state.factoryConduits.links)) {
    state.factoryConduits.links = state.factoryConduits.links.filter(
      (l) => l && l.fromId !== id && l.toId !== id,
    );
  }
  if (state.utilityLinks && Array.isArray(state.utilityLinks.links)) {
    const coordSet = new Set(coords.map((c) => `${c.x},${c.y}`));
    state.utilityLinks.links = state.utilityLinks.links.filter((l) => {
      if (!l) return false;
      if (l.fromId === id || l.toId === id || l.fromBuildingId === id || l.toBuildingId === id) return false;
      if (coordSet.has(`${l.x0},${l.y0}`) || coordSet.has(`${l.x1},${l.y1}`)) return false;
      return true;
    });
  }
  if (buildingId === 'construction_office' && state.construction && Array.isArray(state.construction.offices)) {
    const removedCoIds = new Set();
    state.construction.offices = state.construction.offices.filter((o) => {
      if (!o) return false;
      if (o.buildingId === id) {
        removedCoIds.add(o.id);
        return false;
      }
      return true;
    });
    if (removedCoIds.size > 0 && state.dispatchTrips && Array.isArray(state.dispatchTrips.trips)) {
      state.dispatchTrips.trips = state.dispatchTrips.trips.filter(
        (t) => t && !((!t.domain || t.domain === 'co') && removedCoIds.has(t.officeId)),
      );
    }
  }
  if (state.technicalServices && typeof state.technicalServices === 'object') {
    if (state.technicalServices.wasteByBuilding && typeof state.technicalServices.wasteByBuilding === 'object') {
      delete state.technicalServices.wasteByBuilding[id];
    }
    if (state.technicalServices.tankerWaterUntil && typeof state.technicalServices.tankerWaterUntil === 'object') {
      delete state.technicalServices.tankerWaterUntil[id];
    }
    if (state.technicalServices.tankerSewageUntil && typeof state.technicalServices.tankerSewageUntil === 'object') {
      delete state.technicalServices.tankerSewageUntil[id];
    }
  }
  if (buildingId === 'rail_construction_office' && state.construction && Array.isArray(state.construction.railOffices)) {
    const removedOfficeIds = new Set();
    state.construction.railOffices = state.construction.railOffices.filter((o) => {
      if (!o) return false;
      if (o.buildingId === id) {
        removedOfficeIds.add(o.id);
        return false;
      }
      return true;
    });
    if (removedOfficeIds.size > 0 && Array.isArray(state.construction.tracklayers)) {
      state.construction.tracklayers = state.construction.tracklayers.filter(
        (u) => u && !removedOfficeIds.has(u.officeId),
      );
    }
  }
  if (rec && rec.pop > 0) {
    syncTownPopulationForBuilding(state, rec, originX, originY);
  }

  return {
    ok: true,
    id,
    buildingId,
    tilesCleared,
    tiles: coords,
  };
}
