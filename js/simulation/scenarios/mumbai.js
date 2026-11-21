/**
 * Mumbai Suburban & Harbor (1998) — Third Showcase Modern Scenario.
 *
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer/worker imports.
 * Builds a 128x128 Mumbai peninsula terrain with:
 *  - Arabian Sea along the western edge, Mumbai Harbor / Thane Creek along the eastern edge,
 *    flat central peninsula plain, and northern hills (Sanjay Gandhi / Yeoor foothills)
 *  - 7 iconic Mumbai districts (Colaba, Churchgate, Dadar, Bandra, Andheri, Powai, Thane)
 *    connected by paved arterial roads, 2 x 3x3 roundabouts, and 6 signalized arterial intersections
 *  - 100%-connected surface Western Suburban Rail Trunk (4 stations, 1 depot, 0 failed track tiles,
 *    2 active passenger trains running with valid orders and 0 lost vehicles)
 *  - Mumbai Harbor Ferry Line on the eastern harbor water (2 docks, 1 ship depot, 1 active ship_ferry)
 *  - Thane industrial & civic cluster + starter R/C/I zones + active freight rail shuttle
 *    bridged via `syncSupplyStations(state, { force: true })`
 *  - Modern simulation settings (`rushHourTraffic`, `trafficEnvironment`, `contracts`, `cityEvents`)
 *    and 5 Mumbai campaign goals seeded on `state.goals`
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

/** Scenario registry metadata for Mumbai Suburban & Harbor. */
export const MUMBAI_SCENARIO_META = {
  id: 'mumbai',
  name: 'Mumbai Suburban & Harbor',
  startYear: 1998,
  width: 128,
  height: 128,
  description: 'Coastal peninsula with Western Suburban rail, Mumbai Harbor ferries, signalized arterial corridors, and Thane industrial supply chains.',
};

/** Starting capital for Mumbai Suburban & Harbor. */
export const MUMBAI_STARTING_MONEY = 5_000_000;

/** Starter research project enabled on day 1. */
export const MUMBAI_STARTER_TECH_ID = 'industrial_metallurgy';

/** Canonical passenger ferry modelId from ships config. */
export const MUMBAI_FERRY_MODEL_ID = (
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

/** 7 iconic Mumbai districts spanning the peninsula from Colaba to Thane. */
export const MUMBAI_DISTRICTS = Object.freeze([
  Object.freeze({ name: 'Colaba', x: 56, y: 104, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Churchgate', x: 42, y: 88, radius: 4, baseLevel: 3 }),
  Object.freeze({ name: 'Dadar', x: 42, y: 72, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Bandra', x: 42, y: 56, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Andheri', x: 42, y: 40, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Powai', x: 84, y: 44, radius: 4, baseLevel: 2 }),
  Object.freeze({ name: 'Thane', x: 72, y: 24, radius: 4, baseLevel: 2 }),
]);

/** 5 Mumbai Suburban & Harbor campaign goals. */
export const MUMBAI_CAMPAIGN_GOALS = Object.freeze([
  Object.freeze({
    id: 'mumbai_western_commuters',
    title: 'Western Line Rush Hour',
    desc: 'Carry 3,500 passengers in a single month across Mumbai.',
    reward: 200000,
    target: 3500,
    progress: ({ state }) => ({
      v: state?.goals?.month?.PASS ?? 0,
      t: 3500,
    }),
  }),
  Object.freeze({
    id: 'mumbai_thane_industry',
    title: 'Thane Industrial Corridor',
    desc: 'Produce 120 vehicles through the Thane supply chain.',
    reward: 250000,
    target: 120,
    progress: ({ state }) => ({
      v: state?.supplyChain?.totalProduced?.vehicles || 0,
      t: 120,
    }),
  }),
  Object.freeze({
    id: 'mumbai_tech_innovation',
    title: 'Powai Innovation Hub',
    desc: 'Unlock 2 technologies in the Tech Tree.',
    reward: 200000,
    target: 2,
    progress: ({ state }) => ({
      v: state?.research?.unlocked?.length || 0,
      t: 2,
    }),
  }),
  Object.freeze({
    id: 'mumbai_citizen_happiness',
    title: 'Thriving Coastal Metropolis',
    desc: 'Reach 75% Citizen Happiness across Mumbai.',
    reward: 300000,
    target: 75,
    progress: ({ state }) => ({
      v: computeCityHappiness(state).overall,
      t: 75,
    }),
  }),
  Object.freeze({
    id: 'mumbai_arterial_flow',
    title: 'Express Highway Green Wave',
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

/** Deterministic Arabian Sea western coastline X coordinate (water for x < westCoastX(y)). */
function arabianSeaCoastX(y) {
  const base = 18 + Math.floor((y * 10) / 128);
  const wave = Math.round(1.5 * Math.sin((y / 128) * Math.PI * 2.5));
  return Math.max(16, Math.min(30, base + wave));
}

/** Deterministic Mumbai Harbor / Thane Creek eastern coastline X coordinate (water for x >= eastCoastX(y)). */
function mumbaiHarborCoastX(y) {
  const base = 106 - Math.floor((y * 16) / 128);
  const wave = Math.round(1.5 * Math.sin((y / 128) * Math.PI * 2));
  return Math.max(88, Math.min(108, base + wave));
}

/** Generate deterministic 128x128 Mumbai peninsula terrain: Arabian Sea west, Mumbai Harbor east, flat central plain, northern hills. */
function buildMumbaiTerrain(width, height) {
  const map = createMap(width, height);
  const tiles = map.tiles;

  for (let y = 0; y < height; y++) {
    const westX = arabianSeaCoastX(y);
    const eastX = mumbaiHarborCoastX(y);
    for (let x = 0; x < width; x++) {
      const t = tiles[y * width + x];

      // 1. Arabian Sea along the western edge & Mumbai Harbor / Thane Creek along the eastern edge
      if (x < westX || x >= eastX) {
        t.terrain = 'water';
        t.height = 0;
        continue;
      }

      // 2. Northern hills (Sanjay Gandhi National Park / Yeoor foothills, y < 18)
      if (y < 18) {
        const ridge = 18 - y + Math.round(1.5 * Math.sin((x / 20) * Math.PI));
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

      // 3. Flat central Mumbai peninsula plain (height = 1, grass)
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

/** Build Mumbai's paved arterial road grid & Thane industrial road network. */
function buildMumbaiRoadNetwork(map, log) {
  let segments = 0;

  // Major N-S peninsula arterials (y = 24..104): SV Rd (40), Western Express (56), Eastern Express (72), Harbor Blvd (84)
  const nsArterials = [40, 56, 72, 84];
  for (const x of nsArterials) {
    const avenue = x === 56 || x === 72 ? 1 : 2;
    segments += layPavedRoadLine(map, x, 24, x, 104, { avenue });
  }

  // Major E-W cross-peninsula arterials (x = 40..84)
  const ewArterials = [24, 40, 56, 72, 88, 104];
  for (const y of ewArterials) {
    const avenue = y === 56 || y === 72 ? 1 : 2;
    segments += layPavedRoadLine(map, 40, y, 84, y, { avenue });
  }

  // Thane industrial corridor road grid in the northeast (y = 24..32, x = 72..96)
  segments += layPavedRoadLine(map, 84, 24, 96, 24, { avenue: 2 });
  segments += layPavedRoadLine(map, 72, 32, 96, 32, { avenue: 2 });
  for (const x of [78, 90, 96]) {
    segments += layPavedRoadLine(map, x, 24, x, 32, { avenue: 2 });
  }

  // Local harbor & Colaba feeder links (clear of Western Suburban rail at x=38)
  segments += layPavedRoadLine(map, 84, 60, 94, 60, {});
  segments += layPavedRoadLine(map, 84, 96, 90, 96, {});

  log.push(`roads: laid ${segments} paved Mumbai arterial & Thane industrial street segments`);
  return segments;
}

/** Place 2 clean 3x3 roundabouts and configure 6 signalized arterial intersections. */
function configureMumbaiTrafficInfrastructure(state, log) {
  const { map } = state;

  // Two 3x3 roundabouts at major 4-way arterial hubs (away from rail & district centers)
  const roundaboutCenters = [
    { x: 56, y: 72, label: 'Dadar TT Circle' },
    { x: 72, y: 40, label: 'Powai-JVLR Circle' },
  ];
  let roundabouts = 0;
  for (const rb of roundaboutCenters) {
    const res = buildRoundaboutSized(state, null, rb.x, rb.y, 3);
    if (res && res.ok) {
      roundabouts++;
    }
  }

  // 6 signalized 4-way arterial intersections along Western & Eastern Express corridors
  const signalHubs = [
    { x: 56, y: 40 },
    { x: 56, y: 56 },
    { x: 56, y: 88 },
    { x: 72, y: 56 },
    { x: 72, y: 72 },
    { x: 72, y: 88 },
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

  // Synchronize Express Highway green-wave corridor centered on (56, 56)
  const waveRes = syncTrafficLightCorridor(state, 56, 56, {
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

/** True when a tile is reserved for Western Suburban rail, Thane freight rail, or roundabout clearance. */
function isReservedForRailOrPlaza(x, y) {
  // Western Suburban Rail Trunk along x=36..39, y=36..92 (includes depot at 37,63)
  if (x >= 36 && x <= 39 && y >= 36 && y <= 92) return true;
  // Thane Freight Rail Shuttle along y=18..22, x=71..93 (includes depot at 82,19)
  if (y >= 18 && y <= 22 && x >= 71 && x <= 93) return true;
  // Roundabouts at (56,72) and (72,40)
  if (Math.abs(x - 56) <= 2 && Math.abs(y - 72) <= 2) return true;
  if (Math.abs(x - 72) <= 2 && Math.abs(y - 40) <= 2) return true;
  return false;
}

/** Create the 7 iconic Mumbai districts and populate deterministic road-adjacent houses. */
function buildMumbaiDistricts(state, log) {
  const { map } = state;
  let totalHouses = 0;

  for (const d of MUMBAI_DISTRICTS) {
    const town = {
      id: allocId(state),
      name: d.name,
      x: d.x,
      y: d.y,
      population: 0,
      houses: [],
      layout: 'grid',
    };
    state.towns.push(town);

    for (let dy = -d.radius; dy <= d.radius; dy++) {
      for (let dx = -d.radius; dx <= d.radius; dx++) {
        const hx = d.x + dx;
        const hy = d.y + dy;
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
        const level = Math.max(0, Math.min(3, d.baseLevel - Math.floor(dist / 3)));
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
  log.push(`districts: created ${state.towns.length} Mumbai districts with ${totalHouses} houses (population ${totalPop})`);
  return { districts: state.towns.length, houses: totalHouses, population: totalPop };
}

/** Pick a deterministic purchasable plain-rail locomotive for the scenario year. */
function pickEngineId(state, preferred) {
  const year = state?.date?.year ?? MUMBAI_SCENARIO_META.startYear;
  for (let i = 0; i < preferred.length; i++) {
    const m = VEHICLE_MODELS.find((q) => q.id === preferred[i]);
    if (m && purchasable(m, year, false)) return m.id;
  }
  const any = VEHICLE_MODELS.find((q) => q.kind === 'engine' && !q.optIn && purchasable(q, year, true));
  return any ? any.id : 'eng_bolt';
}

/**
 * Build the 100%-connected surface Western Suburban Rail Trunk:
 *  - Straight N-S surface trunk along x = 38, y = 38..90 (53 tiles, 0 failed track tiles)
 *  - 4 rail stations (Andheri, Bandra, Dadar, Churchgate), length 3 each
 *  - 1 rail depot at (37, 63) facing East (dir = 2) into plain rail tile (38, 63)
 *  - 2 active passenger trains running staggered orders along the trunk
 */
function buildWesternSuburbanTrunk(game, log) {
  const { state } = game;
  const trackX = 38;
  const yMin = 38;
  const yMax = 90;

  const trunkPts = [];
  for (let y = yMin; y <= yMax; y++) {
    trunkPts.push({ x: trackX, y });
  }

  let failedTrackTiles = 0;
  const trackRes = game.buildRailPath(trunkPts);
  if (!trackRes || !trackRes.ok) {
    failedTrackTiles += trunkPts.length;
    log.push(`suburban: failed to build Western Suburban trunk (${trackRes?.error || 'unknown'})`);
    return { suburbanStations: [], depotId: null, vehicleIds: [], trackTiles: 0, failedTrackTiles };
  }

  const stationSpecs = [
    { name: 'Andheri Western', x: trackX, y: 42, axis: 'y', length: 3 },
    { name: 'Bandra Western', x: trackX, y: 56, axis: 'y', length: 3 },
    { name: 'Dadar Western', x: trackX, y: 68, axis: 'y', length: 3 },
    { name: 'Churchgate Western', x: trackX, y: 78, axis: 'y', length: 3 },
  ];

  const suburbanStations = [];
  for (const sp of stationSpecs) {
    const res = game.buildRailStation(sp.x, sp.y, sp.axis, sp.length);
    if (res && res.ok) {
      const st = state.stations.find((s) => s.id === res.stationId);
      if (st) st.name = sp.name;
      suburbanStations.push({ ...sp, stationId: res.stationId });
    }
  }

  // 1 rail depot at (37, 63) facing East (dir = 2) into plain vertical track tile (38, 63)
  const depRes = game.buildDepot(trackX - 1, 63, 'rail', 2);
  const depotId = depRes && depRes.ok ? depRes.depotId : null;

  const vehicleIds = [];
  if (depotId && suburbanStations.length === 4) {
    const engineId = pickEngineId(state, ['eng_bolt', 'eng_arrow', 'eng_comet']);
    const paxConsist = [
      { modelId: 'wag_coach', cargoId: 'PASS' },
      { modelId: 'wag_coach', cargoId: 'PASS' },
      { modelId: 'wag_coach', cargoId: 'PASS' },
    ];

    // Two staggered Western Suburban local trains (starting at Bandra & Dadar for day-1 revenue)
    const orderSets = [
      [
        { stationId: suburbanStations[1].stationId, full: false },
        { stationId: suburbanStations[0].stationId, full: false },
        { stationId: suburbanStations[1].stationId, full: false },
        { stationId: suburbanStations[2].stationId, full: false },
        { stationId: suburbanStations[3].stationId, full: false },
        { stationId: suburbanStations[2].stationId, full: false },
      ],
      [
        { stationId: suburbanStations[2].stationId, full: false },
        { stationId: suburbanStations[3].stationId, full: false },
        { stationId: suburbanStations[2].stationId, full: false },
        { stationId: suburbanStations[1].stationId, full: false },
        { stationId: suburbanStations[0].stationId, full: false },
        { stationId: suburbanStations[1].stationId, full: false },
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
    `suburban: built ${trunkPts.length}-tile Western Suburban trunk, ${suburbanStations.length} stations, depot #${depotId}, ${vehicleIds.length} passenger trains`,
  );
  return {
    suburbanStations,
    depotId,
    vehicleIds,
    trackTiles: trunkPts.length,
    failedTrackTiles,
  };
}

/**
 * Build the Mumbai Harbor Ferry Line on the eastern harbor water:
 *  - 2 coastal ferry docks (Ferry Wharf / Mazgaon near y=60 and Gateway of India near y=96)
 *  - 1 ship depot on adjacent eastern harbor water
 *  - 1 active `ship_ferry` passenger ferry running between the two docks
 */
function buildMumbaiHarborFerries(game, log) {
  const { state } = game;
  const dockTargets = [
    { name: 'Ferry Wharf Dock', targetY: 74 },
    { name: 'Gateway of India Dock', targetY: 78 },
  ];

  const harborDocks = [];
  const usedStationIds = new Set();

  for (const target of dockTargets) {
    let placed = null;
    for (let dy = 0; dy <= 10 && !placed; dy++) {
      const ys = dy === 0 ? [target.targetY] : [target.targetY + dy, target.targetY - dy];
      for (const y of ys) {
        if (y < 24 || y > 116) continue;
        const bx = mumbaiHarborCoastX(y) - 1;
        const dry = game.buildDock(bx, y, { dryRun: true });
        if (dry && dry.ok) {
          const res = game.buildDock(bx, y);
          if (res && res.ok && !usedStationIds.has(res.stationId)) {
            usedStationIds.add(res.stationId);
            const st = state.stations.find((s) => s.id === res.stationId);
            if (st) st.name = target.name;
            placed = { name: target.name, x: bx, y, stationId: res.stationId };
            break;
          }
        }
      }
    }
    if (placed) harborDocks.push(placed);
  }

  // Place 1 ship depot on open eastern harbor water right off Ferry Wharf Dock
  let depotId = null;
  for (let dy = 0; dy <= 16 && depotId == null; dy++) {
    const y = 74 + (dy % 2 === 0 ? Math.floor(dy / 2) : -Math.ceil(dy / 2));
    if (y < 30 || y > 110) continue;
    const baseWaterX = mumbaiHarborCoastX(y) + 2;
    for (let dx = 0; dx <= 6; dx++) {
      const wx = baseWaterX + dx;
      const dry = game.buildShipDepot(wx, y, { dryRun: true });
      if (dry && dry.ok) {
        const res = game.buildShipDepot(wx, y);
        if (res && res.ok) {
          depotId = res.depotId;
          break;
        }
      }
    }
  }

  const ferryIds = [];
  if (depotId != null && harborDocks.length >= 2) {
    const buyRes = game.buyVehicle(depotId, { modelId: MUMBAI_FERRY_MODEL_ID });
    if (buyRes && buyRes.ok && buyRes.vehicle) {
      const vid = buyRes.vehicle.id;
      game.setOrders(vid, [
        { stationId: harborDocks[0].stationId, full: false },
        { stationId: harborDocks[1].stationId, full: false },
      ]);
      game.startVehicle(vid);
      ferryIds.push(vid);
    }
  }

  log.push(
    `harbor: placed ${harborDocks.length} Mumbai Harbor docks, ship depot #${depotId}, ${ferryIds.length} passenger ferry (${MUMBAI_FERRY_MODEL_ID})`,
  );
  return { harborDocks, depotId, ferryIds };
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

/** Place Thane industrial supply-chain cluster + civic landmarks + starter R/C/I zones. */
function buildMumbaiIndustryCivicAndZones(state, log) {
  // Thane industrial cluster along y=24..32 roads (within BRIDGE_RADIUS=6 of y=20 freight stations)
  const industrialTargets = [
    { id: 'iron_mine', x: 73, y: 25 },
    { id: 'coal_mine', x: 79, y: 25 },
    { id: 'steel_mill', x: 85, y: 25 },
    { id: 'concrete_plant', x: 91, y: 25 },
    { id: 'car_factory', x: 91, y: 29 },
    { id: 'electronics_fab', x: 79, y: 29 },
  ];

  // Central Mumbai civic & educational landmarks
  const civicTargets = [
    { id: 'university', x: 44, y: 46 },
    { id: 'hospital', x: 44, y: 48 },
    { id: 'civic_park', x: 44, y: 58 },
    { id: 'hospital', x: 44, y: 78 },
    { id: 'university', x: 44, y: 80 },
    { id: 'civic_park', x: 44, y: 88 },
    { id: 'hospital', x: 78, y: 34 },
  ];

  const placedIds = [];
  for (const item of [...industrialTargets, ...civicTargets]) {
    const res = placeBuildingNear(state, item.id, item.x, item.y, 14);
    if (res && res.ok) placedIds.push(item.id);
  }

  // Starter R/C/I zones adjacent to arterial roads (clear of rail & roundabouts)
  const zoneSpecs = [
    { zoneType: 'R', x0: 48, y0: 41, w: 4, h: 3 },
    { zoneType: 'C', x0: 48, y0: 57, w: 4, h: 3 },
    { zoneType: 'I', x0: 73, y0: 28, w: 4, h: 3 },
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
 * Build the active Thane Freight Rail Shuttle:
 *  - 2 surface rail stations along y=20 within BRIDGE_RADIUS (6) of the Thane industrial cluster
 *  - Straight surface rail track connecting the 2 stations (0 failed track tiles)
 *  - 1 rail depot at (82, 19) facing South (dir=4) into (82, 20)
 *  - 1 active freight train hauling STEL / IORE / GOOD
 *  - Calls `syncSupplyStations(state, { force: true })` so cargo bridges immediately
 */
function buildThaneFreightShuttle(game, log) {
  const { state } = game;
  const trackY = 20;
  const stAX = 76;
  const stBX = 89;
  const stLen = 2;

  const pts = [];
  for (let x = stAX; x <= stBX + stLen - 1; x++) {
    pts.push({ x, y: trackY });
  }

  let failedTrackTiles = 0;
  const trackRes = game.buildRailPath(pts);
  if (!trackRes || !trackRes.ok) {
    failedTrackTiles += pts.length;
    log.push(`freight: failed to build Thane freight track (${trackRes?.error || 'unknown'})`);
    return { freightStations: [], depotId: null, vehicleId: null, failedTrackTiles, bridgedStations: 0 };
  }

  const resA = game.buildRailStation(stAX, trackY, 'x', stLen);
  const resB = game.buildRailStation(stBX, trackY, 'x', stLen);
  const freightStations = [];
  if (resA && resA.ok) {
    const st = state.stations.find((s) => s.id === resA.stationId);
    if (st) st.name = 'Thane West Freight';
    freightStations.push({ name: 'Thane West Freight', x: stAX, y: trackY, axis: 'x', length: stLen, stationId: resA.stationId });
  }
  if (resB && resB.ok) {
    const st = state.stations.find((s) => s.id === resB.stationId);
    if (st) st.name = 'Thane East Freight';
    freightStations.push({ name: 'Thane East Freight', x: stBX, y: trackY, axis: 'x', length: stLen, stationId: resB.stationId });
  }

  // Depot at (82, 19) facing South (dir = 4) into plain rail tile (82, 20)
  const depRes = game.buildDepot(82, trackY - 1, 'rail', 4);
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

  // Bridge Thane supply-chain outputs onto the freight rail stations immediately
  const bridgeRes = syncSupplyStations(state, { force: true });

  log.push(
    `freight: built Thane shuttle (${freightStations.length} stations within BRIDGE_RADIUS=${BRIDGE_RADIUS}, depot #${depotId}, train #${vehicleId}, bridged=${bridgeRes.bridgedStations}, loaded=${bridgeRes.loaded})`,
  );

  return {
    freightStations,
    depotId,
    vehicleId,
    failedTrackTiles,
    bridgedStations: bridgeRes.bridgedStations,
  };
}

/** Enable modern Mumbai gameplay systems & seed 5 Mumbai campaign goals on `state.goals`. */
function enableMumbaiModernSystemsAndGoals(state, log) {
  setSetting(state, 'townTraffic', true);
  setSetting(state, 'transitModeShift', true);
  setSetting(state, 'congestionRouting', true);
  setSetting(state, 'rushHourTraffic', true);
  setSetting(state, 'trafficEnvironment', true);
  setSetting(state, 'contracts', true);
  setSetting(state, 'cityEvents', true);

  const res = selectResearch(state, MUMBAI_STARTER_TECH_ID);
  const activeTechId = res && res.ok ? res.activeTechId : null;
  if (state.date && Array.isArray(state.news)) {
    tickContracts({ state, ctx: { state } });
  }

  initGoals(state);
  state.goals.scenario = MUMBAI_SCENARIO_META.id;
  state.goals.items = MUMBAI_CAMPAIGN_GOALS.map((g) => ({
    id: g.id,
    title: g.title,
    desc: g.desc,
    reward: g.reward,
    target: g.target,
  }));

  log.push(
    `systems: enabled rushHourTraffic, trafficEnvironment, contracts, cityEvents; research=${activeTechId || 'none'}; seeded ${state.goals.items.length} Mumbai campaign goals`,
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
 * Build the complete deterministic 128x128 Mumbai Suburban & Harbor scenario onto `game`.
 *
 * @param {object} game Game instance
 * @returns {{ log: string[], meta: { suburbanStations: object[], freightStations: object[], harborDocks: object[], failedTrackTiles: number, towns: number, roundabouts: number, signalizedIntersections: number, bridgedStations: number, goalsCount: number } }}
 */
export function buildMumbaiScenario(game) {
  const { state } = game;
  const log = [];

  state.scenario = MUMBAI_SCENARIO_META.id;
  state.date = { year: MUMBAI_SCENARIO_META.startYear, month: 0, day: 1 };
  state.tick = 0;
  state.dayCounter = 0;

  // Reset world collections cleanly so buildMumbaiScenario works on any freshly created Game
  state.map = buildMumbaiTerrain(MUMBAI_SCENARIO_META.width, MUMBAI_SCENARIO_META.height);
  state.towns = [];
  state.industries = [];
  state.cityBuildings = [];
  state.stations = [];
  state.depots = [];
  state.vehicles = [];
  state.company.money = MUMBAI_STARTING_MONEY;

  // 1. Paved arterial & Thane industrial road network
  buildMumbaiRoadNetwork(state.map, log);

  // 2. 2 x 3x3 roundabouts + 6 signalized arterial intersections
  const trafficInfra = configureMumbaiTrafficInfrastructure(state, log);

  // 3. 7 iconic Mumbai districts with road-adjacent urban housing
  const districtsInfo = buildMumbaiDistricts(state, log);

  // 4. 100%-connected surface Western Suburban Rail Trunk (4 stations, 1 depot, 2 passenger trains)
  const suburban = buildWesternSuburbanTrunk(game, log);

  // 5. Mumbai Harbor Ferry Line on eastern harbor water (2 docks, 1 ship depot, 1 ship_ferry)
  const harbor = buildMumbaiHarborFerries(game, log);

  // 6. Thane industrial & civic cluster + starter R/C/I zones
  buildMumbaiIndustryCivicAndZones(state, log);

  // 7. Active Thane freight rail shuttle + supply-station bridge sync
  const freight = buildThaneFreightShuttle(game, log);

  // 8. Traffic simulation, station acceptance, and modern systems + 5 Mumbai campaign goals
  // Seed waterfront neighborhood houses around harbor docks so PASS acceptance persists across recomputes
  for (const dk of harbor.harborDocks) {
    const st = state.stations.find((s) => s.id === dk.stationId);
    if (st) seedStationNeighborhood(state, st, 4);
  }
  state.traffic = createTraffic(state);
  recomputeAllAcceptance(state);

  // Ensure Day-1 passenger acceptance & initial commuter waiting pool on suburban stations & harbor docks
  for (const sp of [...suburban.suburbanStations, ...harbor.harborDocks]) {
    const st = state.stations.find((s) => s.id === sp.stationId);
    if (!st) continue;
    if (!st.accepts) st.accepts = {};
    st.accepts.PASS = true;
    addWaiting(st, 'PASS', 60, st.x, st.y, 0, 240);
  }
  // Ensure complementary freight acceptance on Thane shuttle stations after acceptance recompute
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

  const sysInfo = enableMumbaiModernSystemsAndGoals(state, log);

  // Replan any prebuilt vehicle that might be lost (defensive guardrail)
  for (const v of state.vehicles) {
    if (v.state === 'lost') replan(game.ctx, v);
  }
  markServedStations(state);

  // Restore clean starting balance after prebuilt scenario infrastructure
  state.company.money = MUMBAI_STARTING_MONEY;

  const failedTrackTiles = suburban.failedTrackTiles + freight.failedTrackTiles;
  const meta = {
    suburbanStations: suburban.suburbanStations,
    freightStations: freight.freightStations,
    harborDocks: harbor.harborDocks,
    failedTrackTiles,
    towns: districtsInfo.districts,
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
