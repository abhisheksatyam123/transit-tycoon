// Progression registry (config/unlocks.js + simulation/unlocks.js):
//  a. every buildable id has an UNLOCKS entry (guards "asphalt in the Stone Age");
//  b. isUnlocked() equals the legacy gate function for every entry in every progression state.
import { describe, expect, test } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { setSetting } from '../js/simulation/settings.js';
import { UNLOCKS } from '../js/config/unlocks.js';
import { isUnlocked, progressionOf, requirementOf, unlockEntry } from '../js/simulation/unlocks.js';
import { ROAD_TYPES } from '../js/config/roadTypes.js';
import { BRIDGE_TYPES } from '../js/config/bridges.js';
import { RAIL_TYPES } from '../js/config/railTypes.js';
import { AIRPORT_TYPES } from '../js/simulation/airportTypes.js';
import { ALL_VEHICLE_MODELS } from '../js/config/vehicles.js';
import { CITY_BUILDINGS } from '../js/config/cityBuildings.js';
import { NATION_BUILDING_BY_ID } from '../js/simulation/nationConstruction.js';
import { NATION_TECH_TREE, NATION_ERAS } from '../js/config/nationEras.js';
import { TECH_TREE } from '../js/config/techTree.js';
import {
  isAirportTypeUnlocked, isBridgeTypeUnlocked, isRoadTypeUnlocked, isTrackTypeUnlocked, isVehicleUnlocked,
} from '../js/simulation/techTree.js';
import { isBuildingUnlocked } from '../js/simulation/cityServices.js';
import { isNationBuildingUnlocked } from '../js/simulation/nationProgress.js';
import { bestRoadSurface, roadSurface, surfaceRank } from '../js/simulation/roadSurface.js';

const SURFACES = ['dirt', 'cobble', 'asphalt'];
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

// Legacy gate for each category, called exactly as the callers do.
function legacy(state, category, id) {
  switch (category) {
    case 'road': return isRoadTypeUnlocked(state, id);
    case 'surface': return surfaceRank(id) <= surfaceRank(bestRoadSurface(state));
    case 'rail': return isTrackTypeUnlocked(state, id, false);
    case 'bridge': return isBridgeTypeUnlocked(state, id);
    case 'airport': return isAirportTypeUnlocked(state, id);
    case 'vehicle': return isVehicleUnlocked(state, id);
    case 'building': return state.nation && state.nation.enabled
      ? isNationBuildingUnlocked(state, id)
      : isBuildingUnlocked(state, id);
    default: throw new Error('unknown category ' + category);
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

describe('unlocks registry: equivalence with legacy gates', () => {
  test('isUnlocked === legacy gate for every entry in every progression state', () => {
    const mismatches = [];
    for (const sc of SCENARIOS) {
      setProgression(sc.mode, sc.year, sc.research);
      expect(progressionOf(state)).toBe(sc.mode === 'calendar' ? 'calendar' : sc.mode);
      for (const [c, id] of allIds()) {
        const want = legacy(state, c, id);
        const got = isUnlocked(state, c, id);
        if (want !== got) mismatches.push(` : legacy= registry=`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  test('electrified rail: rail:1 matches legacy electric flag on rail 0', () => {
    const mismatches = [];
    for (const sc of SCENARIOS) {
      setProgression(sc.mode, sc.year, sc.research);
      const legacyElectric = isTrackTypeUnlocked(state, 0, true);
      if (legacyElectric !== isUnlocked(state, 'rail', 1)) mismatches.push(sc.name);
    }
    expect(mismatches).toEqual([]);
  });

  test('requirementOf names the tech that isUnlocked waits for', () => {
    setProgression('ages', 1960, []);
    expect(requirementOf(state, 'vehicle', 'eng_shinkansen')).toEqual({ id: 'semiconductors', name: 'Semiconductors' });
    expect(isUnlocked(state, 'vehicle', 'eng_shinkansen')).toBe(false);
    setProgression('calendar', 1960, []);
    expect(requirementOf(state, 'vehicle', 'eng_shinkansen')).toBeNull();
  });
});
