/**
 * Moscow scenario: turns the baked MOSCOW map into a live game state. Entry point is
 * buildMoscow(game, map); the map object is passed in so tests can use a fixture.
 */
import { tl, TS } from './moscowScale.js';
import { createMoscowMap, decodeLayers, applyTerrain, applyBits, markMajor, layLocalStreets, project, embankWaterRoads, upgradeTrunkRoads, setProjectionOrigin } from './moscowTiles.js';
import { MOSCOW_CORE, cropBakedMap } from './moscowCrop.js';
import { MOSCOW_DATA } from './moscowRegistry.js';
import { inBounds } from '../map.js';
import { makeTowns, placeHouses } from './moscowTowns.js';
import { buildMetroLine, pickMetroLines, metroGeometry } from './moscowMetro.js';
import { buildBusLines } from './moscowBuses.js';
import { buildAirports, airportReserve } from './moscowAirports.js';
import { placeIndustry } from '../industries.js';
import { setSetting } from '../settings.js';
import { featureOn } from '../../config/features.js';
import { placeCityBuilding } from '../cityBuildings.js';
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { recomputeAllAcceptance } from '../stations.js';
import { INDUSTRY_BY_ID } from '../../config/industries.js';
import { clearFootprint, pruneRoadIslands, joinRoadComponents, clearLinks, demolishHouseAt } from './moscowLand.js';
import { placeLandmarks } from './moscowLandmarks.js';
import { seedMoscowDistrictServices } from './moscowServices.js';
import { seedMoscowIndustrialCorridors, seedMoscowStarterZones, enableMoscowModernSystems, seedMoscowFreightRail } from './moscowEcosystem.js';
import { buildMoskvaRiverFerries, buildMoscowRingRoundabouts } from './moscowRiverAndPlazas.js';
import { planIndustries, namedSiteFootprint } from './moscowIndustry.js';
import { recomputePopulation } from '../towns.js';
import { cleanRail, pruneUnusedTails } from './moscowRail.js';
import { cleanRoad } from './moscowRoad.js';
import { replan } from '../movement.js';

/** Starting company money for the real-city game. */
export const MOSCOW_MONEY = 4_000_000;
/** Cargo payment rate (percent) for the Moscow scenario (settings.cargoPaymentPercent). */
export const MOSCOW_PAYMENT_PERCENT = 40;

/** Minimum distance (tiles) from the Kremlin to any industry footprint. */
export const INDUSTRY_MIN_DIST = tl(30);

/** Industries at real outskirt sites (MKAD ring / industrial zones): [typeId, lat, lon, label]. */
export const INDUSTRY_SITES = [
  ['refinery', 55.6386, 37.797, 'Kapotnya oil refinery'],
  ['power_station', 55.878, 37.536, 'TETs-21 (north)'],
  ['power_station', 55.844, 37.806, 'TETs-23 (east)'],
  ['power_station', 55.66, 37.83, 'TETs-22 (south-east)'],
  ['power_station', 55.66, 37.453, 'TETs-25 (west)'],
  ['factory', 55.69, 37.74, 'Lyublino factory zone'],
  ['factory', 55.87, 37.6, 'Northern industrial zone'],
  ['steel_mill', 55.81, 37.56, 'Steel works'],
];

/** Landmark position by id, falling back to lat/lon. */
function landmark(map, id, fallback) {
  const l = (map.landmarks || []).find((q) => q.id === id);
  return l ? { x: l.x, y: l.y } : project(fallback[0], fallback[1]);
}

/**
 * Lay terrain, roads, rail and local streets onto state.map (replaces it).
 * @returns {{L:object,major:Uint8Array,streets:object}}
 */
export function buildTiles(state, map) {
  const L = decodeLayers(map);
  state.map = createMoscowMap(map);
  applyTerrain(state.map, L);
  applyBits(state.map, 'road', L.road);
  const major = markMajor(state.map, L);
  applyBits(state.map, 'rail', L.rail);
  embankWaterRoads(state.map);
  const streets = layLocalStreets(state.map, L, major, airportReserve(state.map, map));
  const highways = upgradeTrunkRoads(state.map, L);
  return { L, major, streets, highways };
}

/** Industries at the real sites (nearest clearable footprint). @returns {number} placed */
function buildIndustries(state, major, kremlin, log) {
  let placed = 0;
  for (const [typeId, lat, lon, label] of INDUSTRY_SITES) {
    const type = INDUSTRY_BY_ID[typeId];
    if (!type) { log.push(`industry ${label}: unknown type ${typeId}`); continue; }
    const c = project(lat, lon);
    if (!inBounds(state.map, c.x, c.y)) { log.push(`industry ${label}: site ${c.x},${c.y} outside the map, skipped`); continue; }
    const a = namedSiteFootprint(state, typeId, c.x, c.y, tl(8), major);
    if (!a) { log.push(`industry ${label}: no clearable site within ${tl(8)} tiles of ${c.x},${c.y}`); continue; }
    const far = Math.hypot(a.x + type.w / 2 - kremlin.x, a.y + type.h / 2 - kremlin.y);
    if (far < INDUSTRY_MIN_DIST) { log.push(`industry ${label}: site ${a.x},${a.y} only ${far.toFixed(1)} tiles from Kremlin, skipped`); continue; }
    if (!clearFootprint(state, a.x, a.y, type.w, type.h)) { log.push(`industry ${label}: site ${a.x},${a.y} not clearable`); continue; }
    placeIndustry(state, typeId, a.x, a.y);
    log.push(`industry ${label}: ${type.name} at ${a.x},${a.y} (${far.toFixed(0)} tiles from Kremlin)`);
    placed++;
  }
  return placed;
}

/**
 * Drop road/rail links on landmark footprints (a neighbouring track may have linked into them
 * after the footprint was cleared). Footprints are never part of a route.
 * @returns {number} footprint tiles cleared
 */

/**
 * Deterministically seed an authentic starter Moscow ecosystem of education/research,
 * civic services, and raw-material supply-chain facilities on open road-adjacent land
 * (never overwriting landmarks, stations, or rail).
 */
function seedMoscowCityEcosystem(state, kremlin, log) {
  const map = state.map;
  const W = map.width, H = map.height;
  const targets = [
    { id: 'university', ax: kremlin.x - 45, ay: kremlin.y + 52 },
    { id: 'research_lab', ax: kremlin.x - 15, ay: kremlin.y + 38 },
    { id: 'hospital', ax: kremlin.x + 18, ay: kremlin.y - 22 },
    { id: 'civic_park', ax: kremlin.x - 10, ay: kremlin.y + 22 },
    { id: 'iron_mine', ax: kremlin.x + 85, ay: kremlin.y + 65 },
    { id: 'coal_mine', ax: kremlin.x + 75, ay: kremlin.y + 78 },
    { id: 'bauxite_mine', ax: kremlin.x - 85, ay: kremlin.y - 65 },
    { id: 'steel_mill', ax: kremlin.x + 65, ay: kremlin.y + 58 },
    { id: 'aluminum_smelter', ax: kremlin.x - 70, ay: kremlin.y - 52 },
    { id: 'electronics_fab', ax: kremlin.x - 52, ay: kremlin.y - 38 },
    { id: 'car_factory', ax: kremlin.x + 42, ay: kremlin.y + 45 },
    { id: 'food_plant', ax: kremlin.x - 48, ay: kremlin.y + 18 },
    { id: 'grain_farm', ax: kremlin.x + 95, ay: kremlin.y - 75 },
  ];
  let placed = 0;
  for (const item of targets) {
    const spec = CITY_BUILDING_BY_ID[item.id];
    if (!spec) continue;
    let done = false;
    for (let rad = 0; rad <= 36 && !done; rad += 2) {
      for (let dy = -rad; dy <= rad && !done; dy += 2) {
        for (let dx = -rad; dx <= rad && !done; dx += 2) {
          if (Math.abs(dx) !== rad && Math.abs(dy) !== rad && rad > 0) continue;
          const cx = Math.max(4, Math.min(W - spec.w - 4, item.ax + dx));
          const cy = Math.max(4, Math.min(H - spec.h - 4, item.ay + dy));
          const res = placeCityBuilding(state, null, item.id, cx, cy, 0, { free: true, staged: false, skipEnv: true });
          if (res && res.ok) { placed++; done = true; }
        }
      }
    }
  }
  log.push(`ecosystem: seeded ${placed}/${targets.length} Moscow supply-chain, university, and civic buildings`);
  return placed;
}

export function clearLandmarkLinks(map) {
  let n = 0;
  map.tiles.forEach((t, i) => {
    if (!t.building || t.building.type !== 'landmark') return;
    const hasSurfaceRail = !!(t.rail && !t.tunnel);
    if (!t.road && !hasSurfaceRail) return;
    // Preserve deep underground metro tunnels (t.tunnel === 1) running beneath surface landmarks
    const savedRail = t.tunnel ? t.rail : 0;
    const savedTunnel = t.tunnel;
    const savedMetroColor = t.metroColor;
    clearLinks({ map }, i);
    if (savedTunnel && savedRail) {
      const W = map.width, H = map.height;
      const x = i % W, y = (i / W) | 0;
      const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0], B = [1, 2, 4, 8], O = [4, 8, 1, 2];
      t.rail = savedRail;
      t.tunnel = savedTunnel;
      if (savedMetroColor !== undefined) t.metroColor = savedMetroColor;
      for (let d = 0; d < 4; d++) {
        if (!(savedRail & B[d])) continue;
        const nx = x + DX[d], ny = y + DY[d];
        if (nx >= 0 && ny >= 0 && nx < W && ny < H) map.tiles[ny * W + nx].rail |= O[d];
      }
    } else {
      delete t.tunnel;
      delete t.metroColor;
    }
    n++;
  });
  return n;
}

/**
 * Mark surface tiles where a road and a rail share a tile without a level crossing (grade-separated).
 * Metro (tunnel) tiles are excluded: they never cross the road surface.
 * @returns {number} tiles marked
 */
export function markGradeSeparation(map) {
  let n = 0;
  for (const t of map.tiles) {
    if (t.road && t.rail && !t.tunnel) { t.gradeSep = 1; n++; }
  }
  return n;
}

/**
 * Remove unnecessary houses that wall in transport corridors or crowd the map.
 * Keeps houses spaced apart and clears a buffer beside highways and surface rail so roads/rail
 * remain visible and buildable. The dense centre (near the Kremlin) is left mostly intact.
 * @param {object} state
 * @param {{x:number,y:number}} kremlin
 * @returns {number} houses removed
 */
export function thinBuildings(state, kremlin) {
  const { map } = state;
  const W = map.width, H = map.height;
  const kx = kremlin.x, ky = kremlin.y;
  const isHouse = (i) => map.tiles[i].building?.type === 'house';
  const near = (i, pred, r) => {
    const x = i % W, y = Math.floor(i / W);
    for (let yy = Math.max(0, y - r); yy <= Math.min(H - 1, y + r); yy++)
      for (let xx = Math.max(0, x - r); xx <= Math.min(W - 1, x + r); xx++) {
        if (xx === x && yy === y) continue;
        if (pred(map.tiles[yy * W + xx], yy * W + xx)) return true;
      }
    return false;
  };
  let removed = 0;
  // 1) clear a buffer beside highways and rail (corridors must stay open)
  for (let i = 0; i < map.tiles.length; i++) {
    if (!isHouse(i)) continue;
    const x = i % W, y = Math.floor(i / W);
    if (Math.hypot(x - kx, y - ky) <= tl(10)) continue;
    const t = map.tiles[i];
    const byHwy = near(i, (nt) => nt.highway, tl(1));
    const byRail = near(i, (nt) => nt.rail && !nt.tunnel, tl(1));
    if (byHwy || byRail) { demolishHouseAt(state, i); removed++; }
  }
  // 2) gently break up wall-to-wall house blocks so there is buildable space between places
  for (let i = 0; i < map.tiles.length; i++) {
    if (!isHouse(i)) continue;
    const x = i % W, y = Math.floor(i / W);
    const dK = Math.hypot(x - kx, y - ky);
    if (dK <= tl(14)) continue;
    let adj = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++)
      for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++)
        if ((xx !== x || yy !== y) && isHouse(yy * W + xx)) adj++;
    if (adj >= 6 && ((x * 7 + y * 11) % 4 === 0)) { demolishHouseAt(state, i); removed++; }
  }
  for (const t of state.towns) recomputePopulation(state, t);
  return removed;
}

/** Re-plan prebuilt vehicles left in 'lost' state; returns the count that found a route. */
function replanLost(game, log) {
  const { state } = game;
  let fixed = 0, still = 0;
  for (const v of state.vehicles) {
    if (v.state !== 'lost') continue;
    if (replan(game.ctx, v)) fixed++; else still++;
  }
  if (fixed) log.push(`vehicles: re-planned ${fixed} prebuilt vehicles left lost after road joins`);
  if (still) log.push(`vehicles: ${still} prebuilt vehicles still have no route`);
  return fixed;
}

/** Mark each station as already having had its first arrival for every vehicle kind that serves it. */
function markServedStations(state) {
  const stations = new Map(state.stations.map((st) => [st.id, st]));
  for (const v of state.vehicles) {
    const key = v.kind === 'train' ? 'train' : v.kind === 'aircraft' ? 'air' : 'road';
    for (const o of v.orders || []) {
      const st = stations.get(o.stationId);
      if (st && st.arrived) st.arrived[key] = true;
    }
  }
}

/**
 * Build the whole Moscow scenario onto a freshly created game (state.map is replaced).
 * @param {object} game Game instance (from Game.create with no generation)
 * @param {object} map baked MOSCOW object
 * @returns {{towns:number,population:number,houses:number,streets:number,metro:object[],bus:object,industries:number,log:string[]}}
 */
export function buildMoscow(game, map, opts = {}) {
  // focus mode: the whole baked map is cropped to the core square around the Kremlin (features.js moscowFullMap)
  const crop = !featureOn('moscowFullMap') && !map.crop && isFullBakedMap(map) ? MOSCOW_CORE : null;
  const src = crop ? cropBakedMap(map, crop) : map;
  setProjectionOrigin(src.crop);
  try {
    return buildMoscowMap(game, src, opts);
  } finally {
    setProjectionOrigin(null);
  }
}

/** The baked MOSCOW object (identity once moscowData.js is loaded, or the 457 x 663 baked dimensions). */
function isFullBakedMap(map) {
  return map === MOSCOW_DATA.map || (map.width === 457 && map.height === 663);
}

/** Build on an already-cropped or full map (see buildMoscow). */
function buildMoscowMap(game, map, opts) {
  const { state } = game;
  const log = [];
  // 'transit' variant: same real map, public transport only (no metro or trams)
  const transit = opts.variant === 'transit';
  // project feature flags (js/config/features.js): a switched-off system is not built
  const noMetro = transit || !featureOn('metro');
  state.scenario = 'moscow';
  if (transit) state.scenarioVariant = 'transit';
  state.company.money = MOSCOW_MONEY;
  // OpenLoco loop (~96 ticks/day) makes the prebuilt network earn ~1.1M/month at 100%; 40% keeps the old ~0.4M balance
  setSetting(state, 'cargoPaymentPercent', MOSCOW_PAYMENT_PERCENT);
  const { L, major, streets, highways } = buildTiles(state, map);
  const kremlin = landmark(map, 'kremlin', [55.752, 37.6175]);
  const city = landmark(map, 'moscow_city', [55.749, 37.539]);
  const landmarks = placeLandmarks(state, map, major, log);
  const towns = makeTowns(state, map.districts || [], kremlin, log);
  const houses = placeHouses(state, game.rng, L, towns, { kremlin, city, landmarks, centreTown: towns[0], landuse: L.landuse });
  const thinned = thinBuildings(state, kremlin);
  if (streets.noMajor) log.push('roads: baked map has no major road layer; local streets laid unconnected to any avenue');
  if (highways) log.push(`roads: marked ${highways} motorway/trunk tiles as 4-lane highways`);
  if (streets.pruned) log.push(`streets: pruned ${streets.pruned} tiles of local roads not connected to the major network`);
  if (thinned) log.push(`buildings: removed ${thinned} houses to clear transport corridors and spacing`);
  const metro = [];
  for (const line of noMetro ? [] : pickMetroLines(map.metroLines || [])) {
    const stops = line.stations.map((s) => ({ x: s.x, y: s.y }));
    const geo = metroGeometry(L, map.metroLines || [], line);
    const r = buildMetroLine(game, line, stops, log, metro.length, geo);
    if (r) metro.push(r);
  }
  if (!globalThis.process?.env?.NO_RAILCLEAN) {
    const c = cleanRail(state, L.rail);
    log.push(`rail: cleanRail removed ${c.removedEdges} edges, pruned ${c.prunedTiles} tiles, restored ${c.restored} dead ends, small cycles ${c.smallCyclesBefore}->${c.smallCyclesAfter}`);
    // MR3: the 4 long tails verified unused over a 1-year audit (0 path visits, no
    // stations) are pruned after cleanRail, whose terminal-consistency guard keeps
    // station/depot/tunnel connectivity intact.
    if (!globalThis.process?.env?.MR3_NO_TAILPRUNE) {
      const t = pruneUnusedTails(state.map);
      if (t) log.push(`rail: pruned ${t} tiles of 4 audited-unused long tails`);
    }
  }
  if (!globalThis.process?.env?.NO_ROADCLEAN) {
    const r = cleanRoad(state);
    log.push(`roads: cleanRoad removed ${r.removedEdges} edges, pruned ${r.prunedTiles} spur tiles, collapsed ${r.collapsed} doubled, flagged ${r.flaggedHighway} highway, small cycles ${r.smallCyclesBefore}->${r.smallCyclesAfter}`);
  }
  clearLandmarkLinks(state.map);
  markGradeSeparation(state.map);
  const bus = buildBusLines(game, major, log);
  // airports after buses (aircraft need a free hangar depot); road-connected below by pruneRoadIslands / joins
  const islands = pruneRoadIslands(state, 150 * TS * TS);
  if (islands) log.push(`streets: pruned ${islands} tiles of tiny road islands (bridge stubs)`);
  const joins = joinRoadComponents(state, tl(60), map.crop ? { skipBuildings: true, retry: true } : undefined);
  if (joins.tiles) for (const t of state.towns) recomputePopulation(state, t);
  if (joins.joined) log.push(`streets: joined ${joins.joined} cut-off road pieces with ${joins.tiles} connector tiles`);
  // industries last among the road-changing steps: pruneRoadIslands/joinRoadComponents could strip the access they are sited on
  const industries = buildIndustries(state, major, kremlin, log) + planIndustries(state, map, { L, major, kremlin, log }).placed;
  seedMoscowIndustrialCorridors(state, kremlin, log);
  seedMoscowDistrictServices(state, kremlin, log);
  buildMoscowRingRoundabouts(state, kremlin, log);
  seedMoscowStarterZones(state, kremlin, log);
  enableMoscowModernSystems(state, log);
  if (transit) log.push('variant transit: public transport only (no metro or trams)');
  recomputeAllAcceptance(state);
  state.metro = { lines: metro.map((m) => ({ ref: m.ref, name: m.nameEn, nameEn: m.nameEn, color: m.color, ring: m.ring, stationIds: m.stationIds, vehicleIds: m.vehicleIds })) };
  const air = buildAirports(game, map, log);
  const river = buildMoskvaRiverFerries(game, kremlin, log);
  const freightRail = seedMoscowFreightRail(game, log);
  state.scenarioMeta = { metro, bus, air, river, freightRail, focus: { x: kremlin.x, y: kremlin.y }, landmarks, ...(map.crop ? { crop: map.crop } : {}) };
  // prebuilt vehicles were routed before the last road joins/prunes: re-plan any left lost, so day 0 starts clean
  const replanned = replanLost(game, log);
  // stations served by prebuilt vehicles start with their first-arrival news already seen (no launch spam)
  markServedStations(state);
  state.scenarioLog = log;
  const population = state.towns.reduce((a, t) => a + (t.population || 0), 0);
  return { towns: state.towns.length, population, houses, streets: streets.laid, metro, bus, industries, landmarks: landmarks.length, log };
}

/** Test hook: lay tiles only. */
export function buildTilesOnly(game, map) { return buildTiles(game.state, map); }
