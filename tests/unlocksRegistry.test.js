// Progression registry (config/unlocks.js + simulation/unlocks.js):
//  a. every buildable id has an UNLOCKS entry (guards "asphalt in the Stone Age");
//  b. every alias in UNLOCK_ALIASES points at a real entry whose requirement equals the legacy mapping;
//  c. the migrated gates reproduce tests/fixtures/unlockMatrix.json exactly. That fixture was generated
//     from the LEGACY gates at commit 65f864b (artifacts/gen-unlock-matrix.mjs): a frozen oracle.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Game } from '../js/simulation/game.js';
import { setSetting } from '../js/simulation/settings.js';
import { UNLOCKS } from '../js/config/unlocks.js';
import { isUnlocked, progressionOf, requirementOf, unlockEntry, UNLOCK_ALIASES } from '../js/simulation/unlocks.js';
import { ROAD_TYPES } from '../js/config/roadTypes.js';
import { BRIDGE_TYPES } from '../js/config/bridges.js';
import { AIRPORT_TYPES } from '../js/simulation/airportTypes.js';
import { ALL_VEHICLE_MODELS } from '../js/config/vehicles.js';
import { CITY_BUILDINGS } from '../js/config/cityBuildings.js';
import { NATION_BUILDING_BY_ID } from '../js/simulation/nationConstruction.js';
import { NATION_TECH_TREE, NATION_ERAS } from '../js/config/nationEras.js';
import { TECH_TREE } from '../js/config/techTree.js';
import {
  isAirportTypeUnlocked, isBridgeTypeUnlocked, isRoadTypeUnlocked, isTrackTypeUnlocked, isVehicleUnlocked,
  isTransportUnlocked,
} from '../js/simulation/techTree.js';
import { isBuildingUnlocked } from '../js/simulation/cityServices.js';
import { isNationBuildingUnlocked, isTransportUnlocked as isNationTransportUnlocked } from '../js/simulation/nationProgress.js';
import { bestRoadSurface, roadSurface } from '../js/simulation/roadSurface.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/unlockMatrix.json', import.meta.url), 'utf8'));
const SURFACES = ['dirt', 'cobble', 'asphalt'];
const SURFACE_RANK = { dirt: 0, cobble: 1, asphalt: 2 };
const RAIL_IDS = [0, 1, 2, 3];

function allIds() {
  const out = [];
  for (const r of ROAD_TYPES) out.push(['road', r.id]);
  for (const s of SURFACES) out.push(['surface', s]);
  for (const id of RAIL_IDS) out.push(['rail', id]);
  for (const b of BRIDGE_TYPES) out.push(['bridge', b.id]);
  for (const id of Object.keys(AIRPORT_TYPES)) out.push(['airport', id]);
  for (const m of ALL_VEHICLE_MODELS) out.push(['vehicle', m.id]);
  const buildings = new Set([...CITY_BUILDINGS.map((b) => b.id), ...Object.keys(NATION_BUILDING_BY_ID)]);
  for (const id of buildings) out.push(['building', id]);
  return out;
}

// Each fixture row's call form (must match artifacts/gen-unlock-matrix.mjs).
function callRow(state, row) {
  const { category, id } = row;
  switch (category) {
    case 'road': return isRoadTypeUnlocked(state, id);
    case 'surface': return SURFACE_RANK[id] <= SURFACE_RANK[bestRoadSurface(state)];
    case 'rail': return isTrackTypeUnlocked(state, id, false);
    case 'bridge': return isBridgeTypeUnlocked(state, id);
    case 'airport': return isAirportTypeUnlocked(state, id);
    case 'vehicle': return isVehicleUnlocked(state, id);
    case 'building': return state.nation && state.nation.enabled
      ? isNationBuildingUnlocked(state, id)
      : isBuildingUnlocked(state, id);
    case 'transportKey': return isTransportUnlocked(state, id);
    case 'nationTransportKey': return isNationTransportUnlocked(state, id);
    case 'roadType': return isRoadTypeUnlocked(state, id);
    case 'trackType': return isTrackTypeUnlocked(state, id, false);
    case 'trackTypeElectric': return isTrackTypeUnlocked(state, id, true);
    case 'vehicleNeverExpireT': return isVehicleUnlocked(state, id, true);
    case 'vehicleNeverExpireF': return isVehicleUnlocked(state, id, false);
    default: throw new Error('unknown fixture category ' + category);
  }
}

const game = Game.create({ seed: 11, width: 48, height: 48 });
const state = game.state;

function setProgression(mode, year, researchIds) {
  const nationOn = mode === 'nation';
  state.nation = { ...(state.nation || {}), enabled: nationOn, era: 'stone_age', unlocked: nationOn ? [...researchIds] : ['foraging_stone'] };
  setSetting(state, 'techDrivenAges', mode === 'ages');
  setSetting(state, 'techTreeGating', mode === 'gated');
  state.research = { ...(state.research || {}), unlocked: nationOn ? [] : [...researchIds] };
  state.date = { ...(state.date || {}), year };
}

const tier1 = TECH_TREE.filter((t) => t.tier === 1).map((t) => t.id);
const allAges = TECH_TREE.map((t) => t.id);
const eraIndex = Object.fromEntries(NATION_ERAS.map((e) => [e.id, e.index]));
const nationFrontier = NATION_ERAS.map((era) => NATION_TECH_TREE
  .filter((t) => eraIndex[t.era] <= era.index).map((t) => t.id));

const SCENARIOS = [
  ...[1850, 1930, 1960, 2000, 2030].map((y) => ({ name: 'classic ' + y, mode: 'calendar', year: y, research: [] })),
  { name: 'ages []', mode: 'ages', year: 1960, research: [] },
  { name: 'ages tier1', mode: 'ages', year: 1960, research: tier1 },
  { name: 'ages all', mode: 'ages', year: 1960, research: allAges },
  { name: 'gated []', mode: 'gated', year: 1960, research: [] },
  { name: 'gated all', mode: 'gated', year: 1960, research: allAges },
  ...nationFrontier.map((ids, i) => ({ name: 'nation era ' + i, mode: 'nation', year: 1960, research: ids })),
];

describe('unlocks registry: coverage', () => {
  test('every buildable id has an UNLOCKS entry', () => {
    const missing = allIds().filter(([c, id]) => !unlockEntry(c, id)).map(([c, id]) => c + ':' + id);
    expect(missing).toEqual([]);
  });

  test('every UNLOCKS key names a real catalog id', () => {
    const known = new Set(allIds().map(([c, id]) => c + ':' + id));
    const stale = Object.keys(UNLOCKS).filter((k) => !known.has(k));
    expect(stale).toEqual([]);
  });

  test('asphalt is not buildable before internal combustion (Nation)', () => {
    setProgression('nation', 1960, ['foraging_stone']);
    expect(isUnlocked(state, 'surface', 'asphalt')).toBe(false);
    expect(requirementOf(state, 'surface', 'asphalt')).toEqual({ id: 'internal_combustion', name: 'Petroleum & Paved Roads' });
    expect(roadSurface('asphalt')).toBeTruthy();
  });
});

// Legacy transport keys that the registry deliberately does NOT reproduce. Each one has no caller in js/
// (only the removed legacy tables and a few test/data references): group keys with no catalog entry
// (heavy_trucks, bridge_steel, ...), and model-id *strings* containing "steel" (trk_steel, trk_steel_flatbed)
// that the legacy bridgeTechId() substring match gated as bridges. Vehicle objects, which every caller passes,
// follow the registry. Any NEW divergence fails the oracle test below.
const RETIRED_TRANSPORT_KEYS = [
  'aerial_mobility', 'aircraft', 'aircraft_widebody', 'autonomous_fleet', 'bridge_silicon', 'bridge_steel',
  'bridge_tubular', 'diesel_rail', 'ev_transit', 'heavy_trucks', 'modern_buses', 'modern_trams', 'steel_bridge',
  'trk_steel', 'trk_steel_flatbed',
];
// Aliases whose Nation requirement legacy never had (high_speed_rail: Age tech only, no caller in Nation Mode).
const ALIAS_NATION_EXCEPTIONS = ['high_speed_rail'];

describe('unlocks registry: frozen legacy oracle', () => {
  test('fixture covers the scenarios in this file, in order', () => {
    expect(FIXTURE.scenarios).toEqual(SCENARIOS.map((s) => s.name));
  });

  test('migrated gates reproduce every frozen legacy result, except the retired transport keys', () => {
    const byScenario = new Map();
    for (const row of FIXTURE.rows) {
      if (!byScenario.has(row.scenario)) byScenario.set(row.scenario, []);
      byScenario.get(row.scenario).push(row);
    }
    const mismatches = [];
    const divergentKeys = new Set();
    for (const sc of SCENARIOS) {
      setProgression(sc.mode, sc.year, sc.research);
      for (const row of byScenario.get(sc.name) || []) {
        const got = callRow(state, row);
        if (got === row.unlocked) continue;
        if (row.category === 'transportKey') { divergentKeys.add(row.id); continue; }
        mismatches.push(sc.name + ' ' + row.category + ':' + row.id + ' want ' + row.unlocked + ' got ' + got);
      }
    }
    expect(mismatches.slice(0, 20)).toEqual([]);
    expect([...divergentKeys].sort()).toEqual([...RETIRED_TRANSPORT_KEYS, 'high_speed_rail'].sort());
  });

  test('isUnlocked agrees with the frozen result for every catalog entry (calendar + tech)', () => {
    const mismatches = [];
    for (const sc of SCENARIOS) {
      setProgression(sc.mode, sc.year, sc.research);
      const want = new Map();
      for (const r of FIXTURE.rows) {
        if (r.scenario === sc.name && ['road', 'rail', 'bridge', 'airport', 'vehicle'].includes(r.category)) {
          want.set(r.category + ':' + r.id, r.unlocked);
        }
      }
      for (const [c, id] of allIds()) {
        const key = c + ':' + id;
        if (!want.has(key)) continue;
        if (isUnlocked(state, c, id) !== want.get(key)) mismatches.push(sc.name + ' ' + key);
      }
    }
    expect(mismatches.slice(0, 20)).toEqual([]);
  });
});

describe('unlocks registry: aliases', () => {
  test('every alias targets a real entry', () => {
    const bad = Object.entries(UNLOCK_ALIASES).filter(([, target]) => {
      const at = target.indexOf(':');
      return !unlockEntry(target.slice(0, at), target.slice(at + 1));
    });
    expect(bad).toEqual([]);
  });

  test('every alias carries the frozen legacy Age and Nation requirement', () => {
    const bad = [];
    for (const key of Object.keys(UNLOCK_ALIASES)) {
      const [category, ...rest] = UNLOCK_ALIASES[key].split(':');
      const entry = unlockEntry(category, rest.join(':'));
      const legacy = FIXTURE.requirements[key];
      if (!legacy) { bad.push(key + ' not in fixture'); continue; }
      if ((entry.ages ?? null) !== legacy.ages) bad.push(key + ' ages ' + entry.ages + ' vs ' + legacy.ages);
      if (!ALIAS_NATION_EXCEPTIONS.includes(key) && (entry.nation ?? null) !== legacy.nation) {
        bad.push(key + ' nation ' + entry.nation + ' vs ' + legacy.nation);
      }
    }
    expect(bad).toEqual([]);
  });

  test('every alias gates the same way in each progression state (frozen fixture)', () => {
    const keys = Object.keys(UNLOCK_ALIASES);
    const bad = [];
    for (const sc of SCENARIOS) {
      setProgression(sc.mode, sc.year, sc.research);
      for (const key of keys) {
        const want = FIXTURE.rows.find((r) => r.scenario === sc.name && r.category === 'transportKey' && r.id === key);
        if (sc.mode === 'nation' && ALIAS_NATION_EXCEPTIONS.includes(key)) continue;
        if (want && isTransportUnlocked(state, key) !== want.unlocked) bad.push(sc.name + ' ' + key);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('unlocks registry: progression sanity', () => {
  test('Nation Mode starts with no surface beyond dirt', () => {
    setProgression('nation', 1960, ['foraging_stone']);
    expect(progressionOf(state)).toBe('nation');
    expect(bestRoadSurface(state)).toBe('dirt');
  });
});
