/**
 * Scenario editor generation tools (OpenTTD town_gui.cpp / industry_gui.cpp ScenarioEditor windows):
 * random town (one, chosen size), many random towns (~area/1024), many random industries (same count
 * as the new-game default), remove all towns / remove all industries, curated map presets,
 * terrain regeneration, map stats, inter-town road connection, and starter R/C/I zone seeding.
 * Editor-only: every mutating entry point refuses outside an editor map. Uses the game rng
 * (deterministic); editing is free.
 * Removing towns keeps their roads (OpenTTD keeps town roads); houses and the town record go.
 */
import { isEditor } from './scenarioEditor.js';
import { createTown, generateTowns, townSpotOk } from './towns.js';
import { generateIndustries, industryTiles } from './industries.js';
import { removeIndustry } from './loco/industryManager.js';
import { recomputeAllAcceptance } from './stations.js';
import { TOWN_MIN_DIST } from './cmdFound.js';
import { makeTile, generateTerrain, getTile, inBounds, neighbours } from './map.js';
import { createRng, hashSeed } from './rng.js';
import { createTraffic } from './traffic.js';
import { connectTowns, repairTownRoads } from './townRoads.js';
import { paintZoneRect } from './zoning.js';
import { mapgenOptions } from './game.js';

/** Town size choices of the editor window (layout size 1..3). */
const TOWN_SIZES = Object.freeze({ small: 1, medium: 2, large: 3 });

const NOT_EDITOR = { ok: false, error: 'not in the scenario editor' };

/**
 * Curated terrain presets for the enhanced scenario editor map generator.
 * Every option value is verified against `generateTerrain` in `map.js` and `MAPGEN_DEFAULTS` in `game.js`.
 */
export const MAP_PRESETS = Object.freeze([
  Object.freeze({
    id: 'temperate_valley',
    name: 'River Valley',
    icon: '🏞️',
    opts: Object.freeze({ climate: 'temperate', terrain: 'normal', seaLevel: 'low', rivers: 'flowing', lakes: 'few', smoothness: 'smooth' }),
  }),
  Object.freeze({
    id: 'archipelago',
    name: 'Archipelago',
    icon: '🏝️',
    opts: Object.freeze({ climate: 'temperate', terrain: 'hilly', seaLevel: 'high', waterBorders: 'all', rivers: 'few', variety: 3 }),
  }),
  Object.freeze({
    id: 'alpine_pass',
    name: 'Alpine Pass',
    icon: '🏔️',
    opts: Object.freeze({ climate: 'arctic', terrain: 'mountainous', seaLevel: 'none', rivers: 'many', mountainStyle: 'on', cliffs: 'on', snowLine: 4 }),
  }),
  Object.freeze({
    id: 'tropical_coast',
    name: 'Tropical Coast',
    icon: '🌴',
    opts: Object.freeze({ climate: 'tropic', terrain: 'normal', seaLevel: 'medium', rivers: 'few', lakes: 'few', waterBorders: 'south,east' }),
  }),
  Object.freeze({
    id: 'river_delta',
    name: 'River Delta',
    icon: '🌊',
    opts: Object.freeze({ climate: 'temperate', terrain: 'flat', seaLevel: 'low', rivers: 'many', lakes: 'many', smoothness: 'smooth' }),
  }),
  Object.freeze({
    id: 'flat_sandbox',
    name: 'Flat Sandbox',
    icon: '🧱',
    opts: Object.freeze({ emptyFlat: true }),
  }),
]);

/**
 * Compute summary statistics for an editor (or game) map.
 * @param {object} state
 * @returns {{width:number,height:number,totalTiles:number,landPct:number,waterPct:number,forestPct:number,towns:number,population:number,industries:number,cityBuildings:number,zonedTiles:number,roadTiles:number}}
 */
export function getEditorMapStats(state) {
  const map = state && state.map;
  const width = map ? map.width : 0;
  const height = map ? map.height : 0;
  const tiles = (map && map.tiles) || [];
  const totalTiles = tiles.length;
  let landCount = 0;
  let waterCount = 0;
  let forestCount = 0;
  let zonedTiles = 0;
  let roadTiles = 0;

  for (let i = 0; i < totalTiles; i++) {
    const t = tiles[i];
    if (!t) continue;
    if (t.terrain === 'water') {
      waterCount++;
    } else {
      landCount++;
      if (t.terrain === 'forest') forestCount++;
    }
    if (t.zone) zonedTiles++;
    if (t.road) roadTiles++;
  }

  const pct = (n) => (totalTiles > 0 ? Math.round((n / totalTiles) * 1000) / 10 : 0);
  const townList = Array.isArray(state && state.towns) ? state.towns : [];
  let population = 0;
  for (let i = 0; i < townList.length; i++) {
    population += Number(townList[i] && townList[i].population) || 0;
  }

  return {
    width,
    height,
    totalTiles,
    landPct: pct(landCount),
    waterPct: pct(waterCount),
    forestPct: pct(forestCount),
    towns: townList.length,
    population,
    industries: Array.isArray(state && state.industries) ? state.industries.length : 0,
    cityBuildings: Array.isArray(state && state.cityBuildings) ? state.cityBuildings.length : 0,
    zonedTiles,
    roadTiles,
  };
}

/**
 * Regenerate terrain in place inside the scenario editor.
 * Clears existing towns, industries, cityBuildings, stations, depots, vehicles, and zones,
 * resets the tile grid to blank `makeTile()` entries of the same dimensions, re-seeds the RNG,
 * and generates either flat grass at height 1 (`opts.emptyFlat`) or procedural terrain.
 * @param {{state:object, rng:object}} game
 * @param {object} [opts]
 * @returns {{ok:true, seed:number|string, stats:object}|{ok:false, error:string}}
 */
export function regenerateEditorTerrain(game, opts = {}) {
  const { state } = game;
  if (!isEditor(state)) return NOT_EDITOR;

  const { width, height } = state.map;
  state.towns = [];
  state.industries = [];
  state.cityBuildings = [];
  state.stations = [];
  state.depots = [];
  state.vehicles = [];
  if ('hasZones' in state) delete state.hasZones;
  if (state.subsidies) {
    if (state.subsidies.offers) state.subsidies.offers = [];
    if (state.subsidies.awarded) state.subsidies.awarded = [];
  }

  const tiles = new Array(width * height);
  for (let i = 0; i < tiles.length; i++) tiles[i] = makeTile();
  state.map.tiles = tiles;

  if (opts.seed !== undefined && opts.seed !== null && opts.seed !== '') {
    state.seed = opts.seed;
  }
  state.rngState = hashSeed(state.seed);
  game.rng = createRng(state);

  if (opts.emptyFlat) {
    for (let i = 0; i < tiles.length; i++) {
      tiles[i].terrain = 'grass';
      tiles[i].height = 1;
    }
    delete state.mapgen;
  } else {
    const mg = mapgenOptions(opts);
    if (Object.keys(mg).length) state.mapgen = mg;
    else delete state.mapgen;
    generateTerrain(state.map, game.rng, { ...mg, seed: state.seed });
  }

  state.traffic = createTraffic(state);
  recomputeAllAcceptance(state);
  return { ok: true, seed: state.seed, stats: getEditorMapStats(state) };
}

/**
 * Connect all founded towns by intercity roads and repair split town road cores.
 * @param {{state:object}} game
 * @returns {{ok:true, roadTiles:number}|{ok:false, error:string}}
 */
export function connectEditorTowns(game) {
  const { state } = game;
  if (!isEditor(state)) return NOT_EDITOR;
  connectTowns(state);
  repairTownRoads(state);
  let roadTiles = 0;
  const tiles = state.map.tiles;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] && tiles[i].road) roadTiles++;
  }
  return { ok: true, roadTiles };
}

/** True when (x, y) is orthogonally adjacent to at least one road tile. */
function isAdjacentToRoad(map, x, y) {
  const nb = neighbours(map, x, y);
  for (let i = 0; i < nb.length; i++) {
    if (nb[i].tile && nb[i].tile.road) return true;
  }
  return false;
}

/**
 * Deterministically paint small R/C/I starter zone patches on free buildable tiles
 * adjacent to town roads around every town in `state.towns`.
 * @param {{state:object}} game
 * @returns {{ok:true, painted:number}|{ok:false, error:string}}
 */
export function seedEditorStarterZones(game) {
  const { state } = game;
  if (!isEditor(state)) return NOT_EDITOR;
  const { map, towns } = state;
  const RADIUS = 6;
  let totalPainted = 0;

  for (let ti = 0; ti < towns.length; ti++) {
    const town = towns[ti];
    const candidates = [];
    for (let y = town.y - RADIUS; y <= town.y + RADIUS; y++) {
      for (let x = town.x - RADIUS; x <= town.x + RADIUS; x++) {
        if (!inBounds(map, x, y)) continue;
        const t = getTile(map, x, y);
        if (!t || t.terrain === 'water' || t.road || t.rail || t.building || t.zone) continue;
        if (!isAdjacentToRoad(map, x, y)) continue;
        const dist2 = (x - town.x) * (x - town.x) + (y - town.y) * (y - town.y);
        candidates.push({ x, y, dist2 });
      }
    }
    // Deterministic ordering: closest to town center first, then row-major (y, x)
    candidates.sort((a, b) => a.dist2 - b.dist2 || a.y - b.y || a.x - b.x);

    // Partition candidates into C (core), R (mid-ring), and I (outer edge)
    const maxTiles = Math.min(candidates.length, 14);
    if (maxTiles === 0) continue;
    const cCount = Math.max(1, Math.min(4, Math.floor(maxTiles * 0.3)));
    const rCount = Math.max(1, Math.min(6, Math.floor(maxTiles * 0.45)));
    const iStart = Math.min(maxTiles, cCount + rCount);

    for (let k = 0; k < maxTiles; k++) {
      const p = candidates[k];
      let zoneType;
      if (k < cCount) zoneType = 'C';
      else if (k < iStart) zoneType = 'R';
      else zoneType = 'I';
      const res = paintZoneRect(state, p.x, p.y, p.x, p.y, zoneType);
      if (res.ok && res.painted > 0) totalPainted += res.painted;
    }
  }

  if (totalPainted > 0) state.hasZones = true;
  return { ok: true, painted: totalPainted };
}

/**
 * Found one random town of the given size ('small'|'medium'|'large'|'random') on a free site.
 * @param {{state:object, rng:object}} game
 * @returns {{ok:true, town:object}|{ok:false, error:string}}
 */
export function randomTown(game, size = 'random') {
  const { state, rng } = game;
  if (!isEditor(state)) return NOT_EDITOR;
  const layout = size === 'random' ? undefined : TOWN_SIZES[size];
  if (size !== 'random' && layout === undefined) return { ok: false, error: `unknown town size ${size}` };
  const { map } = state;
  for (let attempt = 0; attempt < 600; attempt++) {
    const x = rng.int(6, map.width - 7), y = rng.int(6, map.height - 7);
    if (!townSpotOk(state, x, y, TOWN_MIN_DIST)) continue;
    const town = createTown(state, rng, x, y, undefined, layout);
    recomputeAllAcceptance(state);
    return { ok: true, town: { id: town.id, name: town.name, x, y } };
  }
  return { ok: false, error: 'No free site for a town' };
}

/** Number of towns for ~area/1024 (OpenTTD 'normal' scale). */
export function manyTownCount(state) {
  return Math.max(1, Math.round((state.map.width * state.map.height) / 1024));
}

/**
 * Found about area/1024 random towns (the generator's own site search).
 * @returns {{ok:true, added:number}|{ok:false, error:string}}
 */
export function manyRandomTowns(game) {
  const { state, rng } = game;
  if (!isEditor(state)) return NOT_EDITOR;
  const before = state.towns.length;
  generateTowns(state, rng, manyTownCount(state));
  recomputeAllAcceptance(state);
  return { ok: true, added: state.towns.length - before };
}

/** Industry count of the new-game default for this map size (18 at 96x96). */
export function manyIndustryCount(state) {
  return Math.max(1, Math.round((18 * state.map.width * state.map.height) / (96 * 96)));
}

/**
 * Place about the new-game default count of random industries (all types, round-robin).
 * @returns {{ok:true, added:number}|{ok:false, error:string}}
 */
export function manyRandomIndustries(game) {
  const { state, rng } = game;
  if (!isEditor(state)) return NOT_EDITOR;
  const before = state.industries.length;
  generateIndustries(state, rng, manyIndustryCount(state));
  recomputeAllAcceptance(state);
  return { ok: true, added: state.industries.length - before };
}

/**
 * Remove every town: its houses go (tiles cleared, owner reset); its roads stay, as in OpenTTD.
 * @returns {{ok:true, removed:number}|{ok:false, error:string}}
 */
export function removeAllTowns(game) {
  const { state } = game;
  if (!isEditor(state)) return NOT_EDITOR;
  const removed = state.towns.length;
  const ids = new Set(state.towns.map((t) => t.id));
  for (const t of state.map.tiles) {
    if (t.building && t.building.type === 'house' && ids.has(t.building.townId)) {
      t.building = null;
      if (t.owner === 'town') t.owner = null;
    }
  }
  state.towns = [];
  // mirror deleteTown: subsidies and traffic tied to the removed towns go too
  if (state.subsidies) {
    const hit = (e) => e && e.type === 'town' && ids.has(e.id);
    const keep = (s) => !hit(s.src) && !hit(s.dst);
    if (state.subsidies.offers) state.subsidies.offers = state.subsidies.offers.filter(keep);
    if (state.subsidies.awarded) state.subsidies.awarded = state.subsidies.awarded.filter(keep);
  }
  if (state.traffic && Array.isArray(state.traffic.cars)) {
    state.traffic.cars = state.traffic.cars.filter((c) => !ids.has(c.townId));
    if (state.traffic.perTown) for (const id of ids) delete state.traffic.perTown[id];
  }
  recomputeAllAcceptance(state);
  return { ok: true, removed };
}

/**
 * Remove every industry: footprints cleared, records dropped (uses the industry removal of the game).
 * @returns {{ok:true, removed:number}|{ok:false, error:string}}
 */
export function removeAllIndustries(game) {
  const { state } = game;
  if (!isEditor(state)) return NOT_EDITOR;
  const list = state.industries.slice();
  for (const ind of list) removeIndustry(game, ind);
  // any footprint tile left behind (defensive) is cleared too
  for (const ind of list) for (const p of industryTiles(ind)) {
    const t = state.map.tiles[p.y * state.map.width + p.x];
    if (t.building && t.building.type === 'industry' && t.building.industryId === ind.id) t.building = null;
  }
  recomputeAllAcceptance(state);
  return { ok: true, removed: list.length };
}
