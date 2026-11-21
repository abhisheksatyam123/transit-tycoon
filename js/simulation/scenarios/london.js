/**
 * London Thames & Crossrail (2000) — Fourth Showcase Modern Scenario.
 *
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer/worker imports.
 * Builds a 128x128 Greater London terrain with:
 *  - Wide navigable east-west River Thames channel across the center-south, flat urban basins
 *    north and south of the river, and gentle Hampstead/Surrey hills on the north/south fringes
 *  - 7 iconic London boroughs (Westminster, City of London, Canary Wharf, Camden, Greenwich,
 *    Stratford, Paddington) connected by paved arterial roads, 2 x 3x3 roundabouts, and
 *    6 signalized arterial intersections
 *  - 100%-connected surface Crossrail Commuter Trunk north of the Thames (4 stations, 1 depot,
 *    0 failed track tiles, 2 active passenger trains running with valid orders and 0 lost vehicles)
 *  - Thames Clipper Ferry Line along the River Thames (2 docks, 1 ship depot, 1 active ship_ferry)
 *  - Stratford–Thames Gateway industrial & civic cluster + starter R/C/I zones + active freight
 *    rail shuttle bridged via `syncSupplyStations(state, { force: true })`
 *  - Modern simulation settings (`rushHourTraffic`, `trafficEnvironment`, `contracts`, `cityEvents`)
 *    and 5 London campaign goals seeded on `state.goals`
 */
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { VEHICLE_MODELS } from '../../config/vehicles.js';
import { SHIP_MODELS } from '../../config/ships.js';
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

/** Scenario registry metadata for London Thames & Crossrail. */
export const LONDON_SCENARIO_META = {
  id: 'london',
  name: 'London Thames & Crossrail',
  startYear: 2000,
  width: 128,
  height: 128,
  description: 'Winding River Thames metropolis with Crossrail commuter trunk, Thames Clipper river ferries, signalized West End arterials, and Thames Gateway industry.',
};

/** Starting capital for London Thames & Crossrail. */
export const LONDON_STARTING_MONEY = 5_000_000;

/** Starter research project enabled on day 1. */
export const LONDON_STARTER_TECH_ID = 'industrial_metallurgy';

/** Canonical passenger ferry modelId from ships config. */
export const LONDON_FERRY_MODEL_ID = (
  SHIP_MODELS.find((m) => m.id === 'ship_ferry')
  || SHIP_MODELS.find((m) => m.kind === 'ship' && Array.isArray(m.cargos) && m.cargos.includes('PASS'))
  || { id: 'ship_ferry' }
).id;

const PLACE_OPTS = Object.freeze({ free: true, staged: false, skipEnv: true });

// Cardinal road link directions: N=1, E=2, S=4, W=8
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const BIT = [1, 2, 4, 8];
const OPP = [4, 8, 1, 2];

/** 7 iconic London boroughs spanning north and south of the River Thames. */
export const LONDON_BOROUGHS = Object.freeze([
  Object.freeze({ name: 'Paddington', x: 24, y: 52, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Camden', x: 48, y: 32, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Westminster', x: 40, y: 60, radius: 4, baseLevel: 3 }),
  Object.freeze({ name: 'City of London', x: 64, y: 52, radius: 4, baseLevel: 3 }),
  Object.freeze({ name: 'Canary Wharf', x: 84, y: 60, radius: 4, baseLevel: 3 }),
  Object.freeze({ name: 'Stratford', x: 92, y: 32, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Greenwich', x: 80, y: 102, radius: 4, baseLevel: 2 }),
]);

/** 5 London Thames & Crossrail campaign goals. */
export const LONDON_CAMPAIGN_GOALS = Object.freeze([
  Object.freeze({
    id: 'london_crossrail_commuters',
    title: 'Crossrail Commuter Surge',
    desc: 'Carry 4,000 passengers in a single month across Greater London.',
    reward: 200000,
    target: 4000,
    progress: ({ state }) => ({
      v: state?.goals?.month?.PASS ?? 0,
      t: 4000,
    }),
  }),
  Object.freeze({
    id: 'london_thames_gateway_industry',
    title: 'Thames Gateway Manufacturing',
    desc: 'Produce 120 vehicles through the Stratford–Thames Gateway supply chain.',
    reward: 250000,
    target: 120,
    progress: ({ state }) => ({
      v: state?.supplyChain?.totalProduced?.vehicles || 0,
      t: 120,
    }),
  }),
  Object.freeze({
    id: 'london_tech_innovation',
    title: 'Bloomsbury Research Milestone',
    desc: 'Unlock 2 technologies in the Tech Tree.',
    reward: 200000,
    target: 2,
    progress: ({ state }) => ({
      v: state?.research?.unlocked?.length || 0,
      t: 2,
    }),
  }),
  Object.freeze({
    id: 'london_citizen_happiness',
    title: 'Thriving Thames Metropolis',
    desc: 'Reach 75% Citizen Happiness across London.',
    reward: 300000,
    target: 75,
    progress: ({ state }) => ({
      v: computeCityHappiness(state).overall,
      t: 75,
    }),
  }),
  Object.freeze({
    id: 'london_west_end_flow',
    title: 'West End Green Wave',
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

/** Deterministic River Thames centerline Y coordinate (winds east-west across center-south). */
function thamesCenterY(x) {
  const wave = Math.round(3 * Math.sin((x / 128) * Math.PI * 2.5));
  return 86 + wave;
}

/** Deterministic River Thames half-width in tiles (widens slightly toward the eastern estuary). */
function thamesHalfWidth(x) {
  return 5 + Math.floor((x * 2) / 128);
}

/** North riverbank Y coordinate (first water tile; north bank land is at y = thamesNorthBankY(x) - 1). */
function thamesNorthBankY(x) {
  return thamesCenterY(x) - thamesHalfWidth(x);
}

/** South riverbank Y coordinate (last water tile; south bank land is at y = thamesSouthBankY(x) + 1). */
function thamesSouthBankY(x) {
  return thamesCenterY(x) + thamesHalfWidth(x);
}

/**
 * Generate deterministic 128x128 Greater London terrain:
 *  - Wide navigable east-west River Thames channel across center-south (y ~ 77..95)
 *  - Flat urban basins north (y = 18..northBank-1) and south (y = southBank+1..111)
 *  - Gentle Hampstead hills along northern fringe (y < 18) and Surrey hills along southern fringe (y >= 112)
 */
function buildLondonTerrain(width, height) {
  const map = createMap(width, height);
  const tiles = map.tiles;

  for (let x = 0; x < width; x++) {
    const northWaterY = thamesNorthBankY(x);
    const southWaterY = thamesSouthBankY(x);

    for (let y = 0; y < height; y++) {
      const t = tiles[y * width + x];

      // 1. Wide navigable east-west River Thames channel
      if (y >= northWaterY && y <= southWaterY) {
        t.terrain = 'water';
        t.height = 0;
        continue;
      }

      // 2. Gentle Hampstead Hills on northern fringe (y < 18)
      if (y < 18) {
        const ridge = 18 - y + Math.round(1.5 * Math.sin((x / 22) * Math.PI));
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

      // 3. Gentle Surrey Hills / North Downs on southern fringe (y >= 112)
      if (y >= 112) {
        const ridge = (y - 111) + Math.round(1.5 * Math.sin((x / 24) * Math.PI + 0.7));
        if (ridge >= 12) {
          t.height = 3;
          t.terrain = ((x * 3 + y * 5) % 4 === 0) ? 'forest' : 'grass';
        } else if (ridge >= 5) {
          t.height = 2;
          t.terrain = ((x * 11 + y * 7) % 5 === 0) ? 'forest' : 'grass';
        } else {
          t.height = 1;
          t.terrain = 'grass';
        }
        continue;
      }

      // 4. Flat urban basins north and south of the River Thames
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

/** Build London's paved West End arterial grid, Stratford–Thames Gateway industrial roads, and Greenwich south-bank grid. */
function buildLondonRoadNetwork(map, log) {
  let segments = 0;

  // North-of-Thames E-W arterials (x = 24..96): Euston/Stratford (32), Oxford/Holborn (48), Piccadilly/Strand (60), Embankment (68)
  const ewArterials = [32, 48, 60, 68];
  for (const y of ewArterials) {
    const avenue = y === 48 || y === 60 ? 1 : 2;
    segments += layPavedRoadLine(map, 24, y, 96, y, { avenue });
  }

  // North-of-Thames N-S arterials (y = 32..68): Paddington (24), Park Lane/Whitehall (40), Kingsway (56), Bishopsgate (72), Canary Wharf (84), Stratford (96)
  const nsArterials = [24, 40, 56, 72, 84, 96];
  for (const x of nsArterials) {
    const avenue = x === 40 || x === 56 || x === 72 ? 1 : 2;
    segments += layPavedRoadLine(map, x, 32, x, 68, { avenue });
  }

  // Stratford–Thames Gateway industrial road grid in the northeast (y = 24..32, x = 84..112)
  segments += layPavedRoadLine(map, 84, 24, 112, 24, { avenue: 2 });
  segments += layPavedRoadLine(map, 96, 32, 112, 32, { avenue: 2 });
  for (const x of [84, 90, 96, 102, 108, 112]) {
    segments += layPavedRoadLine(map, x, 24, x, 32, { avenue: 2 });
  }

  // Greenwich south-of-Thames arterial road grid (y = 98..106, x = 64..96)
  for (const y of [98, 102, 106]) {
    const avenue = y === 102 ? 1 : 2;
    segments += layPavedRoadLine(map, 64, y, 96, y, { avenue });
  }
  for (const x of [64, 72, 80, 88, 96]) {
    segments += layPavedRoadLine(map, x, 98, x, 106, { avenue: 2 });
  }

  log.push(`roads: laid ${segments} paved Greater London arterial & Thames Gateway street segments`);
  return segments;
}

/** Place 2 clean 3x3 roundabouts and configure 6 signalized arterial intersections. */
function configureLondonTrafficInfrastructure(state, log) {
  const { map } = state;

  // Two 3x3 roundabouts at major 4-way West End & City arterial hubs (away from rail & borough centers)
  const roundaboutCenters = [
    { x: 40, y: 48, label: 'Marble Arch Roundabout' },
    { x: 72, y: 60, label: 'Aldgate Roundabout' },
  ];
  let roundabouts = 0;
  for (const rb of roundaboutCenters) {
    const res = buildRoundaboutSized(state, null, rb.x, rb.y, 3);
    if (res && res.ok) {
      roundabouts++;
    }
  }

  // 6 signalized 4-way arterial intersections along West End & City corridors
  const signalHubs = [
    { x: 40, y: 60 },
    { x: 56, y: 48 },
    { x: 56, y: 60 },
    { x: 72, y: 48 },
    { x: 84, y: 48 },
    { x: 84, y: 60 },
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

  // Synchronize West End green-wave corridor centered on Holborn (56, 48)
  const waveRes = syncTrafficLightCorridor(state, 56, 48, {
    radius: 36,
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

/** True when a tile is reserved for Crossrail, Thames Gateway freight rail, or roundabout clearance. */
function isReservedForRailOrPlaza(x, y) {
  // Crossrail Commuter Trunk along y=70..73, x=22..90 (includes depot at 54,71)
  if (y >= 70 && y <= 73 && x >= 22 && x <= 90) return true;
  // Stratford–Thames Gateway Freight Rail Shuttle along y=18..22, x=85..109 (includes depot at 95,19)
  if (y >= 18 && y <= 22 && x >= 85 && x <= 109) return true;
  // Roundabouts at (40,48) and (72,60)
  if (Math.abs(x - 40) <= 2 && Math.abs(y - 48) <= 2) return true;
  if (Math.abs(x - 72) <= 2 && Math.abs(y - 60) <= 2) return true;
  return false;
}

/** Create the 7 iconic London boroughs and populate deterministic road-adjacent houses. */
function buildLondonBoroughs(state, log) {
  const { map } = state;
  let totalHouses = 0;

  for (const b of LONDON_BOROUGHS) {
    const town = {
      id: allocId(state),
      name: b.name,
      x: b.x,
      y: b.y,
      population: 0,
      houses: [],
      layout: 'grid',
    };
    state.towns.push(town);

    for (let dy = -b.radius; dy <= b.radius; dy++) {
      for (let dx = -b.radius; dx <= b.radius; dx++) {
        const hx = b.x + dx;
        const hy = b.y + dy;
        if (!inBounds(map, hx, hy)) continue;
        if (isReservedForRailOrPlaza(hx, hy)) continue;
        const t = getTile(map, hx, hy);
        if (!t || t.terrain === 'water' || t.road || t.rail || t.building || t.object) continue;

        let adjRoad = false;
        for (let dir = 0; dir < 4; dir++) {
          const nt = getTile(map, hx + DX[dir], hy + DY[dir]);
          if (nt && nt.road) { adjRoad = true; break; }
        }
        if (!adjRoad) continue;

        if (((hx * 3 + hy * 5) % 4) === 0 && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) continue;

        const dist = Math.abs(dx) + Math.abs(dy);
        const level = Math.max(0, Math.min(3, b.baseLevel - Math.floor(dist / 3)));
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
  log.push(`boroughs: created ${state.towns.length} London boroughs with ${totalHouses} houses (population ${totalPop})`);
  return { boroughs: state.towns.length, houses: totalHouses, population: totalPop };
}

/** Pick a deterministic purchasable plain-rail locomotive for the scenario year. */
function pickEngineId(state, preferred) {
  const year = state?.date?.year ?? LONDON_SCENARIO_META.startYear;
  for (let i = 0; i < preferred.length; i++) {
    const m = VEHICLE_MODELS.find((q) => q.id === preferred[i]);
    if (m && purchasable(m, year, false)) return m.id;
  }
  const any = VEHICLE_MODELS.find((q) => q.kind === 'engine' && !q.optIn && purchasable(q, year, true));
  return any ? any.id : 'eng_bolt';
}

/**
 * Build the 100%-connected surface Crossrail Commuter Trunk north of the Thames:
 *  - Straight E-W surface trunk along y = 72, x = 23..88 (66 tiles, 0 failed track tiles)
 *  - 4 rail stations (Paddington, Westminster, Liverpool Street, Canary Wharf), length 3 each
 *  - 1 rail depot at (54, 71) facing South (dir = 4) into plain horizontal rail tile (54, 72)
 *  - 2 active passenger trains running staggered orders along the trunk
 */
function buildCrossrailTrunk(game, log) {
  const { state } = game;
  const trackY = 72;
  const xMin = 23;
  const xMax = 88;

  const trunkPts = [];
  for (let x = xMin; x <= xMax; x++) {
    trunkPts.push({ x, y: trackY });
  }

  let failedTrackTiles = 0;
  const trackRes = game.buildRailPath(trunkPts);
  if (!trackRes || !trackRes.ok) {
    failedTrackTiles += trunkPts.length;
    log.push(`crossrail: failed to build Crossrail trunk (${trackRes?.error || 'unknown'})`);
    return { crossrailStations: [], depotId: null, vehicleIds: [], trackTiles: 0, failedTrackTiles };
  }

  const stationSpecs = [
    { name: 'Paddington Crossrail', x: 38, y: trackY, axis: 'x', length: 3 },
    { name: 'Westminster Crossrail', x: 48, y: trackY, axis: 'x', length: 3 },
    { name: 'Liverpool Street Crossrail', x: 59, y: trackY, axis: 'x', length: 3 },
    { name: 'Canary Wharf Crossrail', x: 69, y: trackY, axis: 'x', length: 3 },
  ];

  const crossrailStations = [];
  for (const sp of stationSpecs) {
    const res = game.buildRailStation(sp.x, sp.y, sp.axis, sp.length);
    if (res && res.ok) {
      const st = state.stations.find((s) => s.id === res.stationId);
      if (st) st.name = sp.name;
      crossrailStations.push({ ...sp, stationId: res.stationId });
    }
  }

  // 1 rail depot at (54, 71) facing South (dir = 4) into plain horizontal track tile (54, 72)
  const depRes = game.buildDepot(54, trackY - 1, 'rail', 4);
  const depotId = depRes && depRes.ok ? depRes.depotId : null;

  const vehicleIds = [];
  if (depotId && crossrailStations.length === 4) {
    const engineId = pickEngineId(state, ['eng_bolt', 'eng_arrow', 'eng_comet']);
    const paxConsist = [
      { modelId: 'wag_coach', cargoId: 'PASS' },
      { modelId: 'wag_coach', cargoId: 'PASS' },
      { modelId: 'wag_coach', cargoId: 'PASS' },
    ];

    // Two staggered Crossrail commuter trains (starting at Westminster & Liverpool Street for day-1 revenue)
    const orderSets = [
      [
        { stationId: crossrailStations[1].stationId, full: false },
        { stationId: crossrailStations[0].stationId, full: false },
        { stationId: crossrailStations[1].stationId, full: false },
        { stationId: crossrailStations[2].stationId, full: false },
        { stationId: crossrailStations[3].stationId, full: false },
        { stationId: crossrailStations[2].stationId, full: false },
      ],
      [
        { stationId: crossrailStations[2].stationId, full: false },
        { stationId: crossrailStations[3].stationId, full: false },
        { stationId: crossrailStations[2].stationId, full: false },
        { stationId: crossrailStations[1].stationId, full: false },
        { stationId: crossrailStations[0].stationId, full: false },
        { stationId: crossrailStations[1].stationId, full: false },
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
    `crossrail: built ${trunkPts.length}-tile Crossrail trunk, ${crossrailStations.length} stations, depot #${depotId}, ${vehicleIds.length} passenger trains`,
  );
  return {
    crossrailStations,
    depotId,
    vehicleIds,
    trackTiles: trunkPts.length,
    failedTrackTiles,
  };
}

/**
 * Build the Thames Clipper Ferry Line along the River Thames:
 *  - 2 river docks (Westminster Pier on the north bank near x=40, Greenwich Pier on the south bank near x=80)
 *  - 1 ship depot on open Thames water between the piers
 *  - 1 active `ship_ferry` passenger ferry running between the two docks
 */
function buildThamesClipperFerries(game, log) {
  const { state } = game;
  const dockTargets = [
    { name: 'Westminster Pier', targetX: 52, bank: 'north' },
    { name: 'Greenwich Pier', targetX: 56, bank: 'north' },
  ];

  const riverDocks = [];
  const usedStationIds = new Set();

  for (const target of dockTargets) {
    let placed = null;
    for (let dx = 0; dx <= 10 && !placed; dx++) {
      const xs = dx === 0 ? [target.targetX] : [target.targetX + dx, target.targetX - dx];
      for (const x of xs) {
        if (x < 16 || x > 112) continue;
        const by = target.bank === 'north'
          ? thamesNorthBankY(x) - 1
          : thamesSouthBankY(x) + 1;
        const dry = game.buildDock(x, by, { dryRun: true });
        if (dry && dry.ok) {
          const res = game.buildDock(x, by);
          if (res && res.ok && !usedStationIds.has(res.stationId)) {
            usedStationIds.add(res.stationId);
            const st = state.stations.find((s) => s.id === res.stationId);
            if (st) st.name = target.name;
            placed = { name: target.name, x, y: by, stationId: res.stationId };
            break;
          }
        }
      }
    }
    if (placed) riverDocks.push(placed);
  }

  // Place 1 ship depot on open Thames water right off Westminster Pier
  let depotId = null;
  for (let dx = 0; dx <= 16 && depotId == null; dx++) {
    const x = 52 + (dx % 2 === 0 ? Math.floor(dx / 2) : -Math.ceil(dx / 2));
    if (x < 24 || x > 104) continue;
    const baseWaterY = thamesNorthBankY(x) + 1;
    for (let dy = 0; dy <= 4; dy++) {
      const wy = baseWaterY + (dy % 2 === 0 ? Math.floor(dy / 2) : -Math.ceil(dy / 2));
      const dry = game.buildShipDepot(x, wy, { dryRun: true });
      if (dry && dry.ok) {
        const res = game.buildShipDepot(x, wy);
        if (res && res.ok) {
          depotId = res.depotId;
          break;
        }
      }
    }
  }

  const ferryIds = [];
  if (depotId != null && riverDocks.length >= 2) {
    const buyRes = game.buyVehicle(depotId, { modelId: LONDON_FERRY_MODEL_ID });
    if (buyRes && buyRes.ok && buyRes.vehicle) {
      const vid = buyRes.vehicle.id;
      game.setOrders(vid, [
        { stationId: riverDocks[0].stationId, full: false },
        { stationId: riverDocks[1].stationId, full: false },
      ]);
      game.startVehicle(vid);
      ferryIds.push(vid);
    }
  }

  log.push(
    `thames: placed ${riverDocks.length} Thames Clipper docks, ship depot #${depotId}, ${ferryIds.length} passenger ferry (${LONDON_FERRY_MODEL_ID})`,
  );
  return { riverDocks, depotId, ferryIds };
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
function placeBuildingNear(state, buildingId, ax, ay, maxRadius = 14) {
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

/** Place Stratford–Thames Gateway industrial supply-chain cluster + civic landmarks + starter R/C/I zones. */
function buildLondonIndustryCivicAndZones(state, log) {
  // Stratford–Thames Gateway industrial cluster along y=24..32 roads (within BRIDGE_RADIUS=6 of y=20 freight stations)
  const industrialTargets = [
    { id: 'iron_mine', x: 85, y: 25 },
    { id: 'coal_mine', x: 91, y: 25 },
    { id: 'steel_mill', x: 97, y: 25 },
    { id: 'concrete_plant', x: 103, y: 25 },
    { id: 'car_factory', x: 103, y: 29 },
    { id: 'electronics_fab', x: 91, y: 29 },
  ];

  // Central London civic & educational landmarks (Bloomsbury university, St Thomas' hospital, Hyde Park)
  const civicTargets = [
    { id: 'university', x: 58, y: 34 },
    { id: 'hospital', x: 72, y: 54 },
    { id: 'civic_park', x: 26, y: 50 },
    { id: 'hospital', x: 38, y: 56 },
    { id: 'university', x: 74, y: 56 },
    { id: 'civic_park', x: 42, y: 60 },
    { id: 'hospital', x: 48, y: 34 },
    { id: 'civic_park', x: 82, y: 58 },
    { id: 'civic_park', x: 48, y: 36 },
  ];

  const placedIds = [];
  for (const item of [...industrialTargets, ...civicTargets]) {
    const res = placeBuildingNear(state, item.id, item.x, item.y, 14);
    if (res && res.ok) placedIds.push(item.id);
  }

  // Starter R/C/I zones adjacent to arterial roads (clear of rail & roundabouts)
  const zoneSpecs = [
    { zoneType: 'R', x0: 46, y0: 33, w: 4, h: 3 },
    { zoneType: 'C', x0: 46, y0: 49, w: 4, h: 3 },
    { zoneType: 'I', x0: 85, y0: 28, w: 4, h: 3 },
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
 * Build the active Stratford–Thames Gateway Freight Rail Shuttle:
 *  - 2 surface rail stations along y=20 within BRIDGE_RADIUS (6) of the industrial cluster
 *  - Straight surface rail track connecting the 2 stations (0 failed track tiles)
 *  - 1 rail depot at (95, 19) facing South (dir=4) into (95, 20)
 *  - 1 active freight train hauling STEL / IORE / GOOD
 *  - Calls `syncSupplyStations(state, { force: true })` so cargo bridges immediately
 */
function buildThamesGatewayFreightShuttle(game, log) {
  const { state } = game;
  const trackY = 20;
  const stAX = 86;
  const stBX = 98;
  const stLen = 2;

  const pts = [];
  for (let x = stAX; x <= stBX + stLen - 1; x++) {
    pts.push({ x, y: trackY });
  }

  let failedTrackTiles = 0;
  const trackRes = game.buildRailPath(pts);
  if (!trackRes || !trackRes.ok) {
    failedTrackTiles += pts.length;
    log.push(`freight: failed to build Thames Gateway freight track (${trackRes?.error || 'unknown'})`);
    return { freightStations: [], depotId: null, vehicleId: null, failedTrackTiles, bridgedStations: 0 };
  }

  const resA = game.buildRailStation(stAX, trackY, 'x', stLen);
  const resB = game.buildRailStation(stBX, trackY, 'x', stLen);
  const freightStations = [];
  if (resA && resA.ok) {
    const st = state.stations.find((s) => s.id === resA.stationId);
    if (st) st.name = 'Stratford Freight Yard';
    freightStations.push({ name: 'Stratford Freight Yard', x: stAX, y: trackY, axis: 'x', length: stLen, stationId: resA.stationId });
  }
  if (resB && resB.ok) {
    const st = state.stations.find((s) => s.id === resB.stationId);
    if (st) st.name = 'Thames Gateway Freight';
    freightStations.push({ name: 'Thames Gateway Freight', x: stBX, y: trackY, axis: 'x', length: stLen, stationId: resB.stationId });
  }

  // Depot at (92, 19) facing South (dir = 4) into plain rail tile (92, 20)
  const depRes = game.buildDepot(92, trackY - 1, 'rail', 4);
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

  // Bridge Stratford–Thames Gateway supply-chain outputs onto the freight rail stations immediately
  const bridgeRes = syncSupplyStations(state, { force: true });

  log.push(
    `freight: built Thames Gateway shuttle (${freightStations.length} stations within BRIDGE_RADIUS=${BRIDGE_RADIUS}, depot #${depotId}, train #${vehicleId}, bridged=${bridgeRes.bridgedStations}, loaded=${bridgeRes.loaded})`,
  );

  return {
    freightStations,
    depotId,
    vehicleId,
    failedTrackTiles,
    bridgedStations: bridgeRes.bridgedStations,
  };
}

/** Enable modern London gameplay systems & seed 5 London campaign goals on `state.goals`. */
function enableLondonModernSystemsAndGoals(state, log) {
  setSetting(state, 'townTraffic', true);
  setSetting(state, 'transitModeShift', true);
  setSetting(state, 'congestionRouting', true);
  setSetting(state, 'rushHourTraffic', true);
  setSetting(state, 'trafficEnvironment', true);
  setSetting(state, 'contracts', true);
  setSetting(state, 'cityEvents', true);

  const res = selectResearch(state, LONDON_STARTER_TECH_ID);
  const activeTechId = res && res.ok ? res.activeTechId : null;
  if (state.date && Array.isArray(state.news)) {
    tickContracts({ state, ctx: { state } });
  }

  initGoals(state);
  state.goals.scenario = LONDON_SCENARIO_META.id;
  state.goals.items = LONDON_CAMPAIGN_GOALS.map((g) => ({
    id: g.id,
    title: g.title,
    desc: g.desc,
    reward: g.reward,
    target: g.target,
  }));

  log.push(
    `systems: enabled rushHourTraffic, trafficEnvironment, contracts, cityEvents; research=${activeTechId || 'none'}; seeded ${state.goals.items.length} London campaign goals`,
  );
  return { activeTechId, goalsCount: state.goals.items.length };
}

/** Seed a small cluster of town houses within station catchment so PASS acceptance persists across recomputes. */
function seedStationNeighborhood(state, st, maxHouses = 4) {
  if (!st || !state?.map || !Array.isArray(state.towns) || state.towns.length === 0) return 0;
  const { map } = state;
  let town = state.towns[0];
  let bestDist = Infinity;
  for (const t of state.towns) {
    const d = Math.hypot(t.x - st.x, t.y - st.y);
    if (d < bestDist) { bestDist = d; town = t; }
  }
  let placed = 0;
  for (let rad = 1; rad <= 3 && placed < maxHouses; rad++) {
    for (let dy = -rad; dy <= rad && placed < maxHouses; dy++) {
      for (let dx = -rad; dx <= rad && placed < maxHouses; dx++) {
        if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
        const hx = st.x + dx;
        const hy = st.y + dy;
        if (!inBounds(map, hx, hy) || isReservedForRailOrPlaza(hx, hy)) continue;
        const tile = getTile(map, hx, hy);
        if (!tile || tile.terrain === 'water' || tile.road || tile.rail || tile.building || tile.object) continue;
        tile.building = { type: 'house', townId: town.id, level: 2, variant: (hx * 7 + hy * 13) & 15 };
        tile.owner = 'town';
        town.houses.push({ x: hx, y: hy });
        placed++;
      }
    }
  }
  if (placed > 0) recomputePopulation(state, town);
  return placed;
}

/** Mark stations served by prebuilt vehicles as already having seen their first arrival. */
function markServedStations(state) {
  const byId = new Map(state.stations.map((s) => [s.id, s]));
  for (const v of state.vehicles) {
    const key = v.kind === 'train' ? 'train' : v.kind === 'aircraft' ? 'air' : v.kind === 'ship' ? 'ship' : 'road';
    for (const o of v.orders || []) {
      const st = byId.get(o.stationId);
      if (st && st.arrived) st.arrived[key] = true;
    }
  }
}

/**
 * Build the complete deterministic 128x128 London Thames & Crossrail scenario onto `game`.
 *
 * @param {object} game Game instance
 * @returns {{ log: string[], meta: { crossrailStations: object[], freightStations: object[], riverDocks: object[], failedTrackTiles: number, towns: number, roundabouts: number, signalizedIntersections: number, bridgedStations: number, goalsCount: number } }}
 */
export function buildLondonScenario(game) {
  const { state } = game;
  const log = [];

  state.scenario = LONDON_SCENARIO_META.id;
  state.date = { year: LONDON_SCENARIO_META.startYear, month: 0, day: 1 };
  state.tick = 0;
  state.dayCounter = 0;

  // Reset world collections cleanly so buildLondonScenario works on any freshly created Game
  state.map = buildLondonTerrain(LONDON_SCENARIO_META.width, LONDON_SCENARIO_META.height);
  state.towns = [];
  state.industries = [];
  state.cityBuildings = [];
  state.stations = [];
  state.depots = [];
  state.vehicles = [];
  state.company.money = LONDON_STARTING_MONEY;

  // 1. Paved Greater London arterial, Thames Gateway industrial & Greenwich south-bank road network
  buildLondonRoadNetwork(state.map, log);

  // 2. 2 x 3x3 roundabouts + 6 signalized arterial intersections
  const trafficInfra = configureLondonTrafficInfrastructure(state, log);

  // 3. 7 iconic London boroughs with road-adjacent urban housing
  const boroughsInfo = buildLondonBoroughs(state, log);

  // 4. 100%-connected surface Crossrail Commuter Trunk (4 stations, 1 depot, 2 passenger trains)
  const crossrail = buildCrossrailTrunk(game, log);

  // 5. Thames Clipper Ferry Line along the River Thames (2 docks, 1 ship depot, 1 ship_ferry)
  const thames = buildThamesClipperFerries(game, log);

  // 6. Stratford–Thames Gateway industrial & civic cluster + starter R/C/I zones
  buildLondonIndustryCivicAndZones(state, log);

  // 7. Active Stratford–Thames Gateway freight rail shuttle + supply-station bridge sync
  const freight = buildThamesGatewayFreightShuttle(game, log);

  // 8. Traffic simulation, station acceptance, and modern systems + 5 London campaign goals
  // Seed station & waterfront neighborhood houses so Crossrail & Thames piers permanently accept PASS
  for (const sp of [...crossrail.crossrailStations, ...thames.riverDocks]) {
    const st = state.stations.find((s) => s.id === sp.stationId);
    if (st) seedStationNeighborhood(state, st, 4);
  }
  state.traffic = createTraffic(state);
  recomputeAllAcceptance(state);

  // Ensure Day-1 passenger acceptance & initial commuter waiting pool on Crossrail stations & Thames piers
  for (const sp of [...crossrail.crossrailStations, ...thames.riverDocks]) {
    const st = state.stations.find((s) => s.id === sp.stationId);
    if (!st) continue;
    if (!st.accepts) st.accepts = {};
    st.accepts.PASS = true;
    addWaiting(st, 'PASS', 60, st.x, st.y, 0, 240);
  }
  // Ensure complementary freight acceptance on Stratford–Thames Gateway shuttle stations after acceptance recompute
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

  const sysInfo = enableLondonModernSystemsAndGoals(state, log);

  // Replan any prebuilt vehicle that might be lost (defensive guardrail)
  for (const v of state.vehicles) {
    if (v.state === 'lost') replan(game.ctx, v);
  }
  markServedStations(state);

  // Restore clean starting balance after prebuilt scenario infrastructure
  state.company.money = LONDON_STARTING_MONEY;

  const failedTrackTiles = crossrail.failedTrackTiles + freight.failedTrackTiles;
  const meta = {
    crossrailStations: crossrail.crossrailStations,
    freightStations: freight.freightStations,
    riverDocks: thames.riverDocks,
    failedTrackTiles,
    towns: boroughsInfo.boroughs,
    roundabouts: trafficInfra.roundabouts,
    signalizedIntersections: trafficInfra.signalized,
    bridgedStations: freight.bridgedStations,
    goalsCount: sysInfo.goalsCount,
  };

  state.scenarioMeta = {
    ...meta,
    focus: { x: 56, y: 64 },
  };
  state.scenarioLog = log;

  return { log, meta };
}
