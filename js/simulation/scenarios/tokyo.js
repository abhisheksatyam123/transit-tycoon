/**
 * Tokyo Bay Metropolis (1995) — Second Showcase Modern Scenario.
 *
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer/worker imports.
 * Builds a 128x128 Tokyo Bay terrain with:
 *  - Eastern/southeastern Tokyo Bay deep water, flat central urban plain, gentle western hills
 *  - 7 iconic Tokyo wards connected by paved arterials, signalized Shinjuku-Ginza intersections,
 *    and two 3x3 roundabouts
 *  - 100%-connected surface Yamanote Commuter Rail Loop (4 stations, 1 depot, 0 failed track tiles,
 *    2 active passenger trains running with valid orders and 0 lost vehicles)
 *  - Modern coastal industrial & civic cluster + starter R/C/I zones + active coastal freight shuttle
 *    bridged via `syncSupplyStations(state, { force: true })`
 *  - Modern simulation settings (`rushHourTraffic`, `trafficEnvironment`, `contracts`, `cityEvents`)
 *    and 5 Tokyo campaign goals seeded on `state.goals`
 */
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { VEHICLE_MODELS } from '../../config/vehicles.js';
import { createMap, inBounds, getTile } from '../map.js';
import { placeCityBuilding } from '../cityBuildings.js';
import { paintZoneRect } from '../zoning.js';
import { setSetting } from '../settings.js';
import { selectResearch } from '../techTree.js';
import { updateMonthly as tickContracts } from '../contracts.js';
import { purchasable } from '../vehicles.js';
import { BRIDGE_RADIUS, syncSupplyStations } from '../supplyFreightBridge.js';
import { configureTrafficLight, syncTrafficLightCorridor } from '../trafficSignals.js';
import { buildRoundaboutSized } from '../trafficPrefabs.js';
import { createTraffic } from '../traffic.js';
import { recomputeAllAcceptance, addWaiting } from '../stations.js';
import { recomputePopulation } from '../towns.js';
import { initGoals } from '../goals.js';
import { computeCityHappiness } from '../cityServices.js';
import { allocId } from '../state.js';
import { replan } from '../movement.js';

/** Scenario registry metadata for Tokyo Bay Metropolis. */
export const TOKYO_SCENARIO_META = {
  id: 'tokyo',
  name: 'Tokyo Bay Metropolis',
  startYear: 1995,
  width: 128,
  height: 128,
  description: 'Circular Yamanote commuter rail, Tokyo Bay coastal industry, signalized Shinjuku–Ginza arterials, and modern supply chains.',
};

/** Starting capital for Tokyo Bay Metropolis. */
export const TOKYO_STARTING_MONEY = 5_000_000;

/** Starter research project enabled on day 1. */
export const TOKYO_STARTER_TECH_ID = 'industrial_metallurgy';

const PLACE_OPTS = Object.freeze({ free: true, staged: false, skipEnv: true });

// Cardinal road link directions: N=1, E=2, S=4, W=8
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const BIT = [1, 2, 4, 8];
const OPP = [4, 8, 1, 2];

/** Iconic Tokyo wards placed across the central plain. */
export const TOKYO_WARDS = Object.freeze([
  Object.freeze({ name: 'Shinjuku', x: 32, y: 56, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Shibuya', x: 40, y: 72, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Tokyo Station', x: 72, y: 56, radius: 4, baseLevel: 3 }),
  Object.freeze({ name: 'Ginza', x: 84, y: 56, radius: 3, baseLevel: 2 }),
  Object.freeze({ name: 'Shinagawa', x: 72, y: 80, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Ueno', x: 72, y: 24, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Ikebukuro', x: 40, y: 24, radius: 4, baseLevel: 2 }),
]);

/** 5 Tokyo Bay Metropolis campaign goals matching `moscowGoals.js` schema. */
export const TOKYO_CAMPAIGN_GOALS = Object.freeze([
  Object.freeze({
    id: 'tokyo_yamanote_commuters',
    title: 'Yamanote Rush Hour',
    desc: 'Carry 3,000 passengers in a single month across Tokyo.',
    reward: 200000,
    target: 3000,
    progress: ({ state }) => ({
      v: state?.goals?.month?.PASS ?? 0,
      t: 3000,
    }),
  }),
  Object.freeze({
    id: 'tokyo_bay_industry',
    title: 'Tokyo Bay Industrial Engine',
    desc: 'Produce 120 vehicles through the Tokyo Bay coastal supply chain.',
    reward: 250000,
    target: 120,
    progress: ({ state }) => ({
      v: state?.supplyChain?.totalProduced?.vehicles || 0,
      t: 120,
    }),
  }),
  Object.freeze({
    id: 'tokyo_tech_innovation',
    title: 'Shinjuku Innovation Hub',
    desc: 'Unlock 2 technologies in the Tech Tree.',
    reward: 200000,
    target: 2,
    progress: ({ state }) => ({
      v: state?.research?.unlocked?.length || 0,
      t: 2,
    }),
  }),
  Object.freeze({
    id: 'tokyo_citizen_happiness',
    title: 'Harmonious Metropolis',
    desc: 'Reach 75% Citizen Happiness across Tokyo Bay.',
    reward: 300000,
    target: 75,
    progress: ({ state }) => ({
      v: computeCityHappiness(state).overall,
      t: 75,
    }),
  }),
  Object.freeze({
    id: 'tokyo_green_wave',
    title: 'Shinjuku–Ginza Green Wave',
    desc: 'Maintain at least 65% average road speed with at least 120 active vehicles.',
    reward: 350000,
    target: 65,
    progress: ({ state }) => {
      const tStats = state?.traffic?.stats;
      const active = Number.isFinite(tStats?.active) ? tStats.active : 0;
      const avgSpeedRatio = Number.isFinite(tStats?.avgSpeedRatio) ? tStats.avgSpeedRatio : 0;
      return {
        v: active >= 120 ? Math.round(avgSpeedRatio * 100) : 0,
        t: 65,
      };
    },
  }),
]);

/** Deterministic eastern/southeastern Tokyo Bay coastline X coordinate for a given row `y`. */
function tokyoBayCoastX(y) {
  // Curves gently southwestward from x=108 in the north to x=92 in the south,
  // with a subtle bay indentation near Shinagawa/Odaiba (y ~ 80..110).
  const base = 108 - Math.floor((y * 16) / 128);
  const wave = Math.round(2 * Math.sin((y / 128) * Math.PI * 2.5));
  return Math.max(92, Math.min(114, base + wave));
}

/** Generate deterministic 128x128 Tokyo Bay terrain: eastern/SE bay, flat central plain, gentle western hills. */
function buildTokyoTerrain(width, height) {
  const map = createMap(width, height);
  const tiles = map.tiles;

  for (let y = 0; y < height; y++) {
    const coastX = tokyoBayCoastX(y);
    for (let x = 0; x < width; x++) {
      const t = tiles[y * width + x];

      // 1. Eastern and southeastern Tokyo Bay deep water
      const inSouthEastBay = y >= 108 && x >= 76 - Math.floor((y - 108) * 1.1);
      if (x >= coastX || inSouthEastBay) {
        t.terrain = 'water';
        t.height = 0;
        continue;
      }

      // 2. Gentle western hills (Musashino / Tama foothills, x < 18)
      if (x < 18) {
        const ridge = 18 - x + Math.round(1.5 * Math.sin((y / 24) * Math.PI));
        if (ridge >= 13) {
          t.height = 3;
          t.terrain = ((x * 5 + y * 3) % 4 === 0) ? 'forest' : 'grass';
        } else if (ridge >= 6) {
          t.height = 2;
          t.terrain = ((x * 7 + y * 11) % 5 === 0) ? 'forest' : 'grass';
        } else {
          t.height = 1;
          t.terrain = 'grass';
        }
        continue;
      }

      // 3. Flat central Tokyo urban plain (height = 1, grass)
      t.height = 1;
      t.terrain = 'grass';
    }
  }

  return map;
}

/** Link two orthogonally adjacent road tiles directly on `map`. */
function linkRoadPair(map, x0, y0, x1, y1) {
  if (!inBounds(map, x0, y0) || !inBounds(map, x1, y1)) return false;
  const dx = x1 - x0;
  const dy = y1 - y0;
  let dir = -1;
  for (let d = 0; d < 4; d++) {
    if (DX[d] === dx && DY[d] === dy) { dir = d; break; }
  }
  if (dir < 0) return false;
  const t0 = getTile(map, x0, y0);
  const t1 = getTile(map, x1, y1);
  if (!t0 || !t1 || t0.terrain === 'water' || t1.terrain === 'water') return false;
  t0.road |= BIT[dir];
  t1.road |= OPP[dir];
  t0.owner = t0.owner || 'town';
  t1.owner = t1.owner || 'town';
  return true;
}

/** Lay a straight paved road segment between (x0, y0) and (x1, y1) (inclusive). */
function layPavedRoadLine(map, x0, y0, x1, y1, opts = {}) {
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  if (dx !== 0 && dy !== 0) return 0;
  let x = x0;
  let y = y0;
  let laid = 0;
  while (x !== x1 || y !== y1) {
    const nx = x + dx;
    const ny = y + dy;
    if (linkRoadPair(map, x, y, nx, ny)) {
      laid++;
      if (opts.avenue) {
        const t0 = getTile(map, x, y);
        const t1 = getTile(map, nx, ny);
        if (t0) t0.avenue = opts.avenue;
        if (t1) t1.avenue = opts.avenue;
      }
    }
    x = nx;
    y = ny;
  }
  return laid;
}

/** Build the Tokyo arterial road grid + coastal industrial roads. */
function buildTokyoRoadNetwork(map, log) {
  let segments = 0;

  // Major E-W arterials across central Tokyo (x = 24..88)
  const ewArterials = [24, 40, 56, 72, 88];
  for (const y of ewArterials) {
    const avenue = y === 56 ? 1 : 2; // y=56 is the Shinjuku-Ginza grand arterial
    segments += layPavedRoadLine(map, 24, y, 88, y, { avenue });
  }

  // Major N-S arterials across central Tokyo (y = 24..88)
  const nsArterials = [24, 40, 56, 72, 88];
  for (const x of nsArterials) {
    const avenue = x === 56 || x === 72 ? 1 : 2;
    segments += layPavedRoadLine(map, x, 24, x, 88, { avenue });
  }

  // Coastal industrial road grid in SE Tokyo Bay (y = 88..96, x = 56..88)
  segments += layPavedRoadLine(map, 56, 96, 88, 96, { avenue: 2 });
  for (const x of [56, 64, 72, 80, 88]) {
    segments += layPavedRoadLine(map, x, 88, x, 96, { avenue: 2 });
  }

  // Shinagawa & local ward feeder streets (strictly clear of Yamanote loop at x=34,76 and y=20,76)
  segments += layPavedRoadLine(map, 64, 80, 88, 80, {});
  segments += layPavedRoadLine(map, 28, 52, 28, 60, {});
  segments += layPavedRoadLine(map, 84, 52, 84, 60, {});

  log.push(`roads: laid ${segments} paved arterial & coastal street segments`);
  return segments;
}

/** Place 2 clean 3x3 roundabouts and configure signalized Shinjuku-Ginza arterial intersections. */
function configureTokyoTrafficInfrastructure(state, log) {
  const { map } = state;

  // Two 3x3 roundabouts at clean 4-way arterial hubs (away from Yamanote rail & ward buildings)
  const roundaboutCenters = [
    { x: 40, y: 40, label: 'Shinjuku-North Plaza' },
    { x: 56, y: 72, label: 'Shibuya-Shinagawa Plaza' },
  ];
  let roundabouts = 0;
  for (const rb of roundaboutCenters) {
    const res = buildRoundaboutSized(state, null, rb.x, rb.y, 3);
    if (res && res.ok) {
      roundabouts++;
    }
  }

  // Signalize major 4-way arterial intersections, especially the Shinjuku-Ginza corridor (y=56)
  const signalHubs = [
    { x: 40, y: 56 },
    { x: 56, y: 56 },
    { x: 72, y: 56 },
    { x: 56, y: 40 },
    { x: 72, y: 40 },
    { x: 72, y: 72 },
    { x: 56, y: 24 },
  ];

  let signalized = 0;
  for (const h of signalHubs) {
    const t = getTile(map, h.x, h.y);
    if (!t || t.road !== 15 || t.roundabout || t.trafficControl === 'roundabout') continue;
    t.trafficControl = 'lights';
    const res = configureTrafficLight(state, h.x, h.y, {
      nsTicks: 28,
      ewTicks: 28,
      protectedTurnTicks: 6,
      enableIfUnset: true,
    });
    if (res && res.ok) signalized++;
  }

  // Synchronize Shinjuku-Ginza green-wave corridor centered on (56, 56)
  const waveRes = syncTrafficLightCorridor(state, 56, 56, {
    radius: 24,
    stepTicks: 4,
    baseOffset: 0,
    syncGroup: 1,
  });
  const greenWaveSynced = waveRes && waveRes.ok ? waveRes.syncedCount : 0;

  log.push(
    `traffic: built ${roundabouts} 3x3 roundabouts, ${signalized} signalized arterial intersections (green-wave synced=${greenWaveSynced})`,
  );
  return { roundabouts, signalized, greenWaveSynced };
}

/** True when a tile is reserved for Yamanote rail loop, coastal freight rail, or roundabout clearance. */
function isReservedForRailOrPlaza(x, y) {
  // Yamanote loop rectangle: x=34..76, y=20..76 (keep 1-tile buffer around loop & depot at 50,19)
  if ((y >= 18 && y <= 22) && x >= 33 && x <= 77) return true;
  if ((y >= 75 && y <= 77) && x >= 33 && x <= 77) return true;
  if ((x >= 33 && x <= 35) && y >= 19 && y <= 77) return true;
  if ((x >= 75 && x <= 77) && y >= 19 && y <= 77) return true;
  // Roundabouts at (40,40) and (56,72)
  if (Math.abs(x - 40) <= 2 && Math.abs(y - 40) <= 2) return true;
  if (Math.abs(x - 56) <= 2 && Math.abs(y - 72) <= 2) return true;
  // Coastal freight rail corridor along y=97..101, x=59..84
  if (y >= 97 && y <= 101 && x >= 59 && x <= 84) return true;
  return false;
}

/** Create the 7 iconic Tokyo wards and populate deterministic road-adjacent houses. */
function buildTokyoWards(state, log) {
  const { map } = state;
  let totalHouses = 0;

  for (const w of TOKYO_WARDS) {
    const town = {
      id: allocId(state),
      name: w.name,
      x: w.x,
      y: w.y,
      population: 0,
      houses: [],
      layout: 'grid',
    };
    state.towns.push(town);

    // Deterministically place road-adjacent houses around the ward center
    for (let dy = -w.radius; dy <= w.radius; dy++) {
      for (let dx = -w.radius; dx <= w.radius; dx++) {
        const hx = w.x + dx;
        const hy = w.y + dy;
        if (!inBounds(map, hx, hy)) continue;
        if (isReservedForRailOrPlaza(hx, hy)) continue;
        const t = getTile(map, hx, hy);
        if (!t || t.terrain === 'water' || t.road || t.rail || t.building || t.object) continue;

        // Require orthogonal road adjacency so town traffic & passengers flow naturally
        let adjRoad = false;
        for (let d = 0; d < 4; d++) {
          const nt = getTile(map, hx + DX[d], hy + DY[d]);
          if (nt && nt.road) { adjRoad = true; break; }
        }
        if (!adjRoad) continue;

        // Leave small deterministic breathing gaps for civic buildings and aesthetics
        if (((hx * 3 + hy * 5) % 4) === 0 && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) continue;

        const dist = Math.abs(dx) + Math.abs(dy);
        const level = Math.max(0, Math.min(3, w.baseLevel - Math.floor(dist / 3)));
        const variant = (hx * 7 + hy * 13) & 15;
        t.building = { type: 'house', townId: town.id, level, variant };
        t.owner = 'town';
        town.houses.push({ x: hx, y: hy });
        totalHouses++;
      }
    }

    recomputePopulation(state, town);
  }

  const totalPop = state.towns.reduce((acc, t) => acc + (t.population || 0), 0);
  log.push(`wards: created ${state.towns.length} Tokyo wards with ${totalHouses} houses (population ${totalPop})`);
  return { wards: state.towns.length, houses: totalHouses, population: totalPop };
}

/** Pick a deterministic purchasable plain-rail locomotive for the scenario year. */
function pickEngineId(state, preferred) {
  const year = state?.date?.year ?? TOKYO_SCENARIO_META.startYear;
  for (let i = 0; i < preferred.length; i++) {
    const m = VEHICLE_MODELS.find((q) => q.id === preferred[i]);
    if (m && purchasable(m, year, false)) return m.id;
  }
  const any = VEHICLE_MODELS.find((q) => q.kind === 'engine' && !q.optIn && purchasable(q, year, true));
  return any ? any.id : 'eng_bolt';
}

/**
 * Build the 100%-connected surface Yamanote Commuter Rail Loop:
 *  - Closed rectangular loop: x = 34..76, y = 20..76 (0 failed track tiles)
 *  - 4 rail stations (Ikebukuro, Tokyo Station, Shibuya, Shinjuku), length 3 each
 *  - 1 rail depot at (50, 19) facing South into the North leg (50, 20)
 *  - 2 active passenger trains running staggered clockwise orders around the loop
 */
function buildYamanoteLoop(game, log) {
  const { state } = game;
  const xMin = 34;
  const xMax = 76;
  const yMin = 20;
  const yMax = 76;

  // Build clockwise closed loop coordinates
  const loopPts = [];
  for (let x = xMin; x <= xMax; x++) loopPts.push({ x, y: yMin });
  for (let y = yMin + 1; y <= yMax; y++) loopPts.push({ x: xMax, y });
  for (let x = xMax - 1; x >= xMin; x--) loopPts.push({ x, y: yMax });
  for (let y = yMax - 1; y >= yMin + 1; y--) loopPts.push({ x: xMin, y });

  let failedTrackTiles = 0;
  const trackRes = game.buildRailPath(loopPts, { loop: true });
  if (!trackRes || !trackRes.ok) {
    failedTrackTiles += loopPts.length;
    log.push(`yamanote: failed to build loop track (${trackRes?.error || 'unknown'})`);
    return { yamanoteStations: [], depotId: null, vehicleIds: [], trackTiles: 0, failedTrackTiles };
  }

  // 4 Yamanote Loop rail stations placed cleanly on straight segments (length 3 each)
  const stationSpecs = [
    { name: 'Ikebukuro Yamanote', x: 42, y: yMin, axis: 'x', length: 3 },
    { name: 'Tokyo Yamanote', x: xMax, y: 48, axis: 'y', length: 3 },
    { name: 'Shibuya Yamanote', x: xMin, y: 66, axis: 'y', length: 3 },
    { name: 'Shinjuku Yamanote', x: xMin, y: 52, axis: 'y', length: 3 },
  ];

  const yamanoteStations = [];
  for (const sp of stationSpecs) {
    const res = game.buildRailStation(sp.x, sp.y, sp.axis, sp.length);
    if (res && res.ok) {
      const st = state.stations.find((s) => s.id === res.stationId);
      if (st) st.name = sp.name;
      yamanoteStations.push({ ...sp, stationId: res.stationId });
    }
  }

  // 1 rail depot at (33, 59) facing East (dir = 2) into plain straight track tile (34, 59)
  const depRes = game.buildDepot(xMin - 1, 59, 'rail', 2);
  const depotId = depRes && depRes.ok ? depRes.depotId : null;

  const vehicleIds = [];
  if (depotId && yamanoteStations.length === 4) {
    const engineId = pickEngineId(state, ['eng_bolt', 'eng_arrow', 'eng_comet']);
    const paxConsist = [
      { modelId: 'wag_coach', cargoId: 'PASS' },
      { modelId: 'wag_coach', cargoId: 'PASS' },
      { modelId: 'wag_coach', cargoId: 'PASS' },
    ];

    // Two staggered Yamanote commuter trains (starting at Shinjuku & Shibuya so both deliver within 360 ticks)
    const orderSets = [
      [
        { stationId: yamanoteStations[3].stationId, full: false },
        { stationId: yamanoteStations[2].stationId, full: false },
        { stationId: yamanoteStations[1].stationId, full: false },
        { stationId: yamanoteStations[0].stationId, full: false },
      ],
      [
        { stationId: yamanoteStations[2].stationId, full: false },
        { stationId: yamanoteStations[3].stationId, full: false },
        { stationId: yamanoteStations[0].stationId, full: false },
        { stationId: yamanoteStations[1].stationId, full: false },
      ],
    ];

    for (let i = 0; i < orderSets.length; i++) {
      const buyRes = game.buyVehicle(depotId, { modelId: engineId, consist: paxConsist });
      if (buyRes && buyRes.ok && buyRes.vehicle) {
        const vid = buyRes.vehicle.id;
        game.setOrders(vid, orderSets[i]);
        game.startVehicle(vid);
        vehicleIds.push(vid);
      }
    }
  }

  log.push(
    `yamanote: built ${loopPts.length}-tile surface loop, ${yamanoteStations.length} stations, depot #${depotId}, ${vehicleIds.length} passenger trains`,
  );
  return {
    yamanoteStations,
    depotId,
    vehicleIds,
    trackTiles: loopPts.length,
    failedTrackTiles,
  };
}

/** Collect orthogonal road tiles adjacent to a `w x h` footprint at `(cx, cy)`. */
function hasAdjacentRoad(map, cx, cy, w, h) {
  for (let dx = 0; dx < w; dx++) {
    const n = getTile(map, cx + dx, cy - 1);
    const s = getTile(map, cx + dx, cy + h);
    if ((n && n.road) || (s && s.road)) return true;
  }
  for (let dy = 0; dy < h; dy++) {
    const wTile = getTile(map, cx - 1, cy + dy);
    const eTile = getTile(map, cx + w, cy + dy);
    if ((wTile && wTile.road) || (eTile && eTile.road)) return true;
  }
  return false;
}

/** Deterministically place a city building near `(ax, ay)` on clear road-adjacent land. */
function placeBuildingNear(state, buildingId, ax, ay, maxRadius = 12) {
  const spec = CITY_BUILDING_BY_ID[buildingId];
  const { map } = state;
  if (!spec || !map) return null;

  const tried = new Set();
  for (let rad = 0; rad <= maxRadius; rad++) {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (rad > 0 && Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
        const cx = Math.max(2, Math.min(map.width - spec.w - 2, ax + dx));
        const cy = Math.max(2, Math.min(map.height - spec.h - 2, ay + dy));
        const key = cy * map.width + cx;
        if (tried.has(key)) continue;
        tried.add(key);

        // Avoid encroaching on Yamanote rail or coastal freight corridor
        let blocked = false;
        for (let by = 0; by < spec.h && !blocked; by++) {
          for (let bx = 0; bx < spec.w; bx++) {
            if (isReservedForRailOrPlaza(cx + bx, cy + by)) {
              blocked = true;
              break;
            }
          }
        }
        if (blocked) continue;
        if (spec.requiresRoadAccess !== false && !hasAdjacentRoad(map, cx, cy, spec.w, spec.h)) {
          continue;
        }

        const res = placeCityBuilding(state, null, buildingId, cx, cy, 0, PLACE_OPTS);
        if (res && res.ok) return res;
      }
    }
  }
  return null;
}

/** Place modern Tokyo Bay industrial supply-chain cluster + central civic facilities + starter R/C/I zones. */
function buildTokyoIndustryCivicAndZones(state, log) {
  // Coastal Tokyo Bay industrial cluster (along y=96 road, within BRIDGE_RADIUS=6 of y=98 freight stations)
  const industrialTargets = [
    { id: 'iron_mine', x: 60, y: 94 },
    { id: 'coal_mine', x: 65, y: 94 },
    { id: 'steel_mill', x: 76, y: 94 },
    { id: 'concrete_plant', x: 69, y: 93 },
    { id: 'car_factory', x: 81, y: 93 },
    { id: 'electronics_fab', x: 81, y: 84 },
  ];

  // Central Tokyo civic & education landmarks (note: 'civic_park' is the canonical cityBuildings.js id)
  const civicTargets = [
    { id: 'university', x: 56, y: 25 },
    { id: 'hospital', x: 36, y: 60 },
    { id: 'civic_park', x: 38, y: 64 },
    { id: 'hospital', x: 74, y: 58 },
    { id: 'university', x: 72, y: 66 },
    { id: 'civic_park', x: 76, y: 56 },
    { id: 'hospital', x: 56, y: 26 },
    { id: 'civic_park', x: 70, y: 26 },
    { id: 'hospital', x: 72, y: 78 },
  ];

  const placedIds = [];
  for (const item of [...industrialTargets, ...civicTargets]) {
    const res = placeBuildingNear(state, item.id, item.x, item.y, 14);
    if (res && res.ok) placedIds.push(item.id);
  }

  // Starter R/C/I zones adjacent to arterial roads (clear of rail & roundabouts)
  const zoneSpecs = [
    { zoneType: 'R', x0: 25, y0: 25, w: 4, h: 3 },
    { zoneType: 'C', x0: 45, y0: 57, w: 4, h: 3 },
    { zoneType: 'I', x0: 57, y0: 89, w: 4, h: 3 },
  ];

  let zonedTiles = 0;
  for (const z of zoneSpecs) {
    const res = paintZoneRect(state, z.x0, z.y0, z.x0 + z.w - 1, z.y0 + z.h - 1, z.zoneType);
    if (res && res.ok && res.painted > 0) zonedTiles += res.painted;
  }
  if (zonedTiles > 0) state.hasZones = true;

  log.push(
    `ecosystem: placed ${placedIds.length} industrial/civic buildings (${placedIds.join(', ')}) and ${zonedTiles} starter R/C/I zone tiles`,
  );
  return { placedIds, zonedTiles };
}

/**
 * Build the active Tokyo Bay Coastal Freight Shuttle:
 *  - 2 surface rail stations along y=98 within BRIDGE_RADIUS (6) of the coastal industrial cluster
 *  - Straight surface rail track connecting the 2 stations (0 failed track tiles)
 *  - 1 rail depot at (70, 99) facing North (dir=1) into (70, 98)
 *  - 1 active freight train hauling STEL / IORE / GOOD
 *  - Calls `syncSupplyStations(state, { force: true })` so cargo bridges immediately
 */
function buildCoastalFreightShuttle(game, log) {
  const { state } = game;
  const trackY = 98;
  const stAX = 62;
  const stBX = 76;
  const stLen = 2;

  // Build straight surface freight rail from x=60 to x=79 inclusive
  const pts = [];
  for (let x = stAX; x <= stBX + stLen - 1; x++) {
    pts.push({ x, y: trackY });
  }

  let failedTrackTiles = 0;
  const trackRes = game.buildRailPath(pts);
  if (!trackRes || !trackRes.ok) {
    failedTrackTiles += pts.length;
    log.push(`freight: failed to build coastal freight track (${trackRes?.error || 'unknown'})`);
    return { freightStations: [], depotId: null, vehicleId: null, failedTrackTiles, bridgedStations: 0 };
  }

  const resA = game.buildRailStation(stAX, trackY, 'x', stLen);
  const resB = game.buildRailStation(stBX, trackY, 'x', stLen);
  const freightStations = [];
  if (resA && resA.ok) {
    const st = state.stations.find((s) => s.id === resA.stationId);
    if (st) st.name = 'Tokyo Bay West Freight';
    freightStations.push({ name: 'Tokyo Bay West Freight', x: stAX, y: trackY, axis: 'x', length: stLen, stationId: resA.stationId });
  }
  if (resB && resB.ok) {
    const st = state.stations.find((s) => s.id === resB.stationId);
    if (st) st.name = 'Tokyo Bay East Freight';
    freightStations.push({ name: 'Tokyo Bay East Freight', x: stBX, y: trackY, axis: 'x', length: stLen, stationId: resB.stationId });
  }

  // Depot at (69, 99) facing North (dir = 1) into plain rail tile (69, 98)
  const depRes = game.buildDepot(69, trackY + 1, 'rail', 1);
  const depotId = depRes && depRes.ok ? depRes.depotId : null;

  let vehicleId = null;
  if (depotId && freightStations.length === 2) {
    const engineId = pickEngineId(state, ['eng_arrow', 'eng_bolt', 'eng_comet']);
    const freightConsist = [
      { modelId: 'wag_flat', cargoId: 'STEL' },
      { modelId: 'wag_hopper', cargoId: 'IORE' },
      { modelId: 'wag_box', cargoId: 'GOOD' },
    ];
    const buyRes = game.buyVehicle(depotId, { modelId: engineId, consist: freightConsist });
    if (buyRes && buyRes.ok && buyRes.vehicle) {
      vehicleId = buyRes.vehicle.id;
      game.setOrders(vehicleId, [
        { stationId: freightStations[0].stationId, full: false },
        { stationId: freightStations[1].stationId, full: false },
      ]);
      game.startVehicle(vehicleId);
    }
  }

  // Bridge coastal supply-chain outputs onto the rail stations immediately
  const bridgeRes = syncSupplyStations(state, { force: true });

  log.push(
    `freight: built coastal shuttle (${freightStations.length} stations within BRIDGE_RADIUS=${BRIDGE_RADIUS}, depot #${depotId}, train #${vehicleId}, bridged=${bridgeRes.bridgedStations}, loaded=${bridgeRes.loaded})`,
  );

  return {
    freightStations,
    depotId,
    vehicleId,
    failedTrackTiles,
    bridgedStations: bridgeRes.bridgedStations,
  };
}

/** Enable modern Tokyo gameplay systems & seed 5 Tokyo campaign goals on `state.goals`. */
function enableTokyoModernSystemsAndGoals(state, log) {
  setSetting(state, 'townTraffic', true);
  setSetting(state, 'transitModeShift', true);
  setSetting(state, 'congestionRouting', true);
  setSetting(state, 'rushHourTraffic', true);
  setSetting(state, 'trafficEnvironment', true);
  setSetting(state, 'contracts', true);
  setSetting(state, 'cityEvents', true);

  // Activate Tier 1 research and generate initial contract offers
  const res = selectResearch(state, TOKYO_STARTER_TECH_ID);
  const activeTechId = res && res.ok ? res.activeTechId : null;
  if (state.date && Array.isArray(state.news)) {
    tickContracts({ state, ctx: { state } });
  }

  // Initialize standard scenario goal tracker (`state.goals`) and attach 5 JSON-serializable Tokyo goals
  initGoals(state);
  state.goals.scenario = TOKYO_SCENARIO_META.id;
  state.goals.items = TOKYO_CAMPAIGN_GOALS.map((g) => ({
    id: g.id,
    title: g.title,
    desc: g.desc,
    reward: g.reward,
    target: g.target,
  }));

  log.push(
    `systems: enabled rushHourTraffic, trafficEnvironment, contracts, cityEvents; research=${activeTechId || 'none'}; seeded ${state.goals.items.length} Tokyo campaign goals`,
  );
  return { activeTechId, goalsCount: state.goals.items.length };
}

/** Mark stations served by prebuilt trains as already having seen their first arrival. */
function markServedStations(state) {
  const byId = new Map(state.stations.map((s) => [s.id, s]));
  for (const v of state.vehicles) {
    const key = v.kind === 'train' ? 'train' : v.kind === 'aircraft' ? 'air' : 'road';
    for (const o of v.orders || []) {
      const st = byId.get(o.stationId);
      if (st && st.arrived) st.arrived[key] = true;
    }
  }
}

/**
 * Build the complete deterministic 128x128 Tokyo Bay Metropolis scenario onto `game`.
 *
 * @param {object} game Game instance
 * @returns {{ log: string[], meta: { yamanoteStations: object[], freightStations: object[], failedTrackTiles: number, towns: number, roundabouts: number, signalizedIntersections: number, bridgedStations: number, goalsCount: number } }}
 */
export function buildTokyoScenario(game) {
  const { state } = game;
  const log = [];

  state.scenario = TOKYO_SCENARIO_META.id;
  state.date = { year: TOKYO_SCENARIO_META.startYear, month: 0, day: 1 };
  state.tick = 0;
  state.dayCounter = 0;

  // Reset world collections cleanly so buildTokyoScenario works on any freshly created Game
  state.map = buildTokyoTerrain(TOKYO_SCENARIO_META.width, TOKYO_SCENARIO_META.height);
  state.towns = [];
  state.industries = [];
  state.cityBuildings = [];
  state.stations = [];
  state.depots = [];
  state.vehicles = [];
  state.company.money = TOKYO_STARTING_MONEY;

  // 1. Paved arterial & coastal road network
  buildTokyoRoadNetwork(state.map, log);

  // 2. 2 x 3x3 roundabouts + signalized Shinjuku-Ginza arterial intersections
  const trafficInfra = configureTokyoTrafficInfrastructure(state, log);

  // 3. 7 iconic Tokyo wards with road-adjacent urban housing
  const wardsInfo = buildTokyoWards(state, log);

  // 4. 100%-connected surface Yamanote Commuter Rail Loop (4 stations, 1 depot, 2 passenger trains)
  const yamanote = buildYamanoteLoop(game, log);

  // 5. Modern Tokyo industrial & civic cluster + starter R/C/I zones
  buildTokyoIndustryCivicAndZones(state, log);

  // 6. Active coastal freight rail shuttle + supply-station bridge sync
  const freight = buildCoastalFreightShuttle(game, log);

  // 7. Traffic simulation, station acceptance, and modern systems + 5 Tokyo campaign goals
  state.traffic = createTraffic(state);
  recomputeAllAcceptance(state);

  // Ensure Day-1 passenger acceptance & initial commuter waiting pool on Yamanote stations
  for (const sp of yamanote.yamanoteStations) {
    const st = state.stations.find((s) => s.id === sp.stationId);
    if (!st) continue;
    if (!st.accepts) st.accepts = {};
    st.accepts.PASS = true;
    addWaiting(st, 'PASS', 60, st.x, st.y, 0, 240);
  }
  // Ensure complementary freight acceptance on coastal shuttle stations after acceptance recompute
  if (freight.freightStations.length >= 2) {
    const stWest = state.stations.find((s) => s.id === freight.freightStations[0].stationId);
    const stEast = state.stations.find((s) => s.id === freight.freightStations[1].stationId);
    if (stWest) {
      if (!stWest.accepts) stWest.accepts = {};
      stWest.accepts.STEL = true;
      stWest.accepts.IORE = true;
    }
    if (stEast) {
      if (!stEast.accepts) stEast.accepts = {};
      stEast.accepts.IORE = true;
      stEast.accepts.STEL = true;
      stEast.accepts.COAL = true;
    }
  }

  const sysInfo = enableTokyoModernSystemsAndGoals(state, log);

  // Replan any prebuilt vehicle that might be lost (defensive guardrail)
  for (const v of state.vehicles) {
    if (v.state === 'lost') replan(game.ctx, v);
  }
  markServedStations(state);

  // Restore clean starting balance after prebuilt scenario infrastructure
  state.company.money = TOKYO_STARTING_MONEY;

  const failedTrackTiles = yamanote.failedTrackTiles + freight.failedTrackTiles;
  const meta = {
    yamanoteStations: yamanote.yamanoteStations,
    freightStations: freight.freightStations,
    failedTrackTiles,
    towns: wardsInfo.wards,
    roundabouts: trafficInfra.roundabouts,
    signalizedIntersections: trafficInfra.signalized,
    bridgedStations: freight.bridgedStations,
    goalsCount: sysInfo.goalsCount,
  };

  state.scenarioMeta = {
    ...meta,
    focus: { x: 56, y: 56 },
  };
  state.scenarioLog = log;

  return { log, meta };
}
