/**
 * Deterministic tile-scaled city building placement, staged construction, and demolition.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.cityBuildings` is created lazily on first `placeCityBuilding` call so baseline
 * world-hashes of untouched games remain completely unchanged.
 */
import { CITY_BUILDING_BY_ID, rotatedFootprint } from '../config/cityBuildings.js';
import { inBounds, getTile } from './map.js';
import { levelThenBuild } from './levelFootprint.js';
import { objectBlocks } from './trackRules.js';
import { spend } from './economy.js';
import { constructionTotal } from './prices.js';
import { infiniteMoney } from './settings.js';
import { computeEnvironmentMap } from './environment.js';
import { isBuildingUnlocked, getBuildingTechRequirement } from './cityServices.js';
import { consumeBuildingMaterials, physicalResourcesEnabled, SUPPLY_CYCLE_TICKS } from './supplyChain.js';
import { BUILDING_MATERIAL_BONUS } from '../config/supplyChain.js';
import { getTechBonuses } from './techTree.js';
import {
  materialConstructionEnabled,
  createSiteForBuilding,
  siteProgressAllowance,
  drawSiteFromStorages,
} from './constructionSites.js';

/** Ordered construction stages indexed 0..3. */
export const BUILDING_STAGES = ['excavation', 'foundation', 'frame', 'complete'];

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
  if (!isBuildingUnlocked(state, spec.id)) {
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
    // level the footprint to one height first (levelFootprint.js), one action: refused -> ground untouched.
    // opts.dryRun prices it (level + building) without changing anything.
    const v0 = validateBuildingPlacement(state, buildingId, cx, cy, rot, { ...opts, skipEnv: true });
    if (!v0.ok) return { ok: false, error: v0.error, id: null, cost: 0, tiles: v0.tiles, building: null, suitability: v0.suitability };
    const res = levelThenBuild({ state }, v0.tiles, opts, (c, o) => {
      const co = !company ? company : company === state.company ? c.state.company : ((c.state.companies || []).find((k) => k.id === company.id) || company);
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

  const free = !!opts.free;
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

  const staged = !!opts.staged;
  const stage = staged ? 0 : 3;
  const progress = staged ? 0 : 100;

  for (let i = 0; i < v.tiles.length; i++) {
    const { x, y } = v.tiles[i];
    const tile = getTile(state.map, x, y);
    tile.building = {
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
  }

  let speedMultiplier = 1;
  let materialsUsed = false;
  // Material construction: staged sites need steel/concrete delivered (see constructionSites.js).
  // It replaces the old optional stockpile bonus path; with the setting off the code below is unchanged.
  const materialSite = !!(opts && opts.staged && !opts.free && materialConstructionEnabled(state));
  if (opts && opts.staged && !opts.free && !materialSite) {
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
  // Sites stay on the finished record (plain JSON for saves); the inspector hides them at stage 3.
  if (materialSite) createSiteForBuilding(building);
  state.cityBuildings.push(building);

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
  const { buildSpeedMult } = getTechBonuses(state);
  const techBuildMult = buildSpeedMult > 0 && Number.isFinite(buildSpeedMult) ? buildSpeedMult : 1;

  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (!b || b.stage >= 3) continue;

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
    b.progress = target;
    b.stage = stageForProgress(b.progress);

    if (state.map && Array.isArray(b.tiles)) {
      for (let j = 0; j < b.tiles.length; j++) {
        const { x, y } = b.tiles[j];
        const tile = getTile(state.map, x, y);
        if (tile && tile.building && tile.building.type === 'city' && tile.building.id === b.id) {
          tile.building.stage = b.stage;
          tile.building.progress = b.progress;
        }
      }
    }

    advanced++;
    if (b.stage === 3) completed++;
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
export function demolishCityBuilding(state, company, x, y) {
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
  for (let i = 0; i < coords.length; i++) {
    const t = getTile(state.map, coords[i].x, coords[i].y);
    if (t && t.building && t.building.type === 'city' && t.building.id === id) {
      t.building = null;
      tilesCleared++;
    }
  }

  if (Array.isArray(state.cityBuildings)) {
    state.cityBuildings = state.cityBuildings.filter((b) => b && b.id !== id);
  }

  return {
    ok: true,
    id,
    buildingId,
    tilesCleared,
    tiles: coords,
  };
}
