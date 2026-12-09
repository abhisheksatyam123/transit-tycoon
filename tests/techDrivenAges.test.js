/**
 * Wave 7 Track A tests: Tech-Driven Ages & Unlocks (Config + Simulation).
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { TECH_AGES, TECH_AGE_BY_ID, TECH_TREE } from '../js/config/techTree.js';
import {
  DEFAULT_SETTINGS,
  REPUBLIC_MODE_SETTINGS,
  REALISTIC_REPUBLIC_SETTINGS,
  setSetting,
} from '../js/simulation/settings.js';
import {
  isTechDrivenAges,
  getCurrentTechAge,
  TRANSPORT_TECH_REQUIREMENTS,
  getTransportTechRequirement,
  isVehicleUnlocked,
  isTrackTypeUnlocked,
  isRoadTypeUnlocked,
  isBridgeTypeUnlocked,
  autoBridgeTypeForState,
  isAirportTypeUnlocked,
  unlockTech,
  getResearchSnapshot,
} from '../js/simulation/techTree.js';
import { listModels } from '../js/simulation/queries.js';
import { convertRail } from '../js/simulation/cmdElectrify.js';
import { buildLandBridge } from '../js/simulation/landBridges.js';
import { planRctPiece } from '../js/simulation/rctBuilder.js';
import { buildAirport } from '../js/simulation/cmdAirport.js';
import { setAutoreplace, replacementCandidates } from '../js/simulation/autoreplace.js';
import { ERA_HOUSES, houseAllowedInYear, houseAllowedForState } from '../js/simulation/buildingEras.js';
import { VEHICLE_MODELS, AI_ROBOTICS_VEHICLE_MODELS, ALL_VEHICLE_MODELS, MODEL_BY_ID } from '../js/config/vehicles.js';
import { AIRPORT_TYPES, vehicleFitsAirport } from '../js/simulation/airportTypes.js';
import {
  dailyReliabilityLoss,
  armBreakdownTimer,
  monthlyRunningCost,
} from '../js/simulation/loco/vehicle.js';
import {
  vehicleUsesLiquidFuel,
  vehicleFuelRatio,
  tickFuel,
} from '../js/simulation/fuel.js';

function prepFlatState(seed = 101, year = 1950, techDrivenAges = true) {
  const g = flatGame(seed);
  const s = g.state;
  s.date.year = year;
  s.company.money = 5_000_000;
  if (techDrivenAges) {
    setSetting(s, 'techDrivenAges', true);
  }
  return { g, s };
}

describe('Wave 7A: TECH_AGES config & settings defaults', () => {
  test('exports 6 ordered TECH_AGES and TECH_AGE_BY_ID plus unlocksTransport on TECH_TREE', () => {
    expect(TECH_AGES.length).toBe(6);
    expect(TECH_AGES.map((a) => a.id)).toEqual([
      'steam_foundations',
      'industrial_rail',
      'electrification_aviation',
      'modern_logistics',
      'high_tech_republic',
      'ai_robotics_age',
    ]);
    expect(TECH_AGES.map((a) => a.roman)).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI']);
    expect(TECH_AGES.map((a) => a.minTier)).toEqual([0, 1, 2, 3, 4, 5]);
    for (let i = 0; i < TECH_AGES.length; i++) {
      expect(TECH_AGES[i].index).toBe(i);
      expect(TECH_AGE_BY_ID[TECH_AGES[i].id]).toBe(TECH_AGES[i]);
    }
    for (const t of TECH_TREE) {
      expect(Array.isArray(t.unlocksTransport)).toBe(true);
    }
  });

  test('DEFAULT_SETTINGS.techDrivenAges is false; Republic modes enable it', () => {
    expect(DEFAULT_SETTINGS.techDrivenAges).toBe(false);
    expect(REPUBLIC_MODE_SETTINGS.techDrivenAges).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.techDrivenAges).toBe(true);
  });

  test('Classic Mode read-only helpers never allocate state.research or state.settings', () => {
    const state = { date: { year: 1950 } };
    expect(isTechDrivenAges(state)).toBe(false);
    expect(getCurrentTechAge(state).id).toBe('steam_foundations');
    expect(isTrackTypeUnlocked(state, 0)).toBe(true);
    expect(isTrackTypeUnlocked(state, 2)).toBe(false); // 1998 year wall in Classic
    expect(isRoadTypeUnlocked(state, 'highway')).toBe(true);
    expect(isBridgeTypeUnlocked(state, 'girder_steel')).toBe(true);
    expect(isBridgeTypeUnlocked(state, 'tubular_steel')).toBe(false);
    expect(isAirportTypeUnlocked(state, 'international')).toBe(false);
    expect(state.research).toBeUndefined();
    expect(state.settings).toBeUndefined();
  });
});

describe('Wave 7A: Tech-Driven Age progression independent of calendar year', () => {
  test('Age stays Age I in year 2050 with 0 techs researched', () => {
    const state = { date: { year: 2050 }, settings: { techDrivenAges: true } };
    const age = getCurrentTechAge(state);
    expect(age.id).toBe('steam_foundations');
    expect(age.index).toBe(0);
    expect(age.roman).toBe('I');
    expect(state.research).toBeUndefined();

    const snap = getResearchSnapshot(state);
    expect(snap.age.id).toBe('steam_foundations');
    expect(snap.nextAge.id).toBe('industrial_rail');
  });

  test('Researching Tier 1 -> Age II, Tier 2 -> Age III, Tier 3 -> Age IV, Tier 4 -> Age V even in year 1950', () => {
    const state = { date: { year: 1950 }, settings: { techDrivenAges: true } };
    expect(getCurrentTechAge(state).index).toBe(0);

    expect(unlockTech(state, 'industrial_metallurgy', { free: true }).ok).toBe(true);
    expect(getCurrentTechAge(state).id).toBe('industrial_rail');
    expect(getCurrentTechAge(state).index).toBe(1);
    expect(getResearchSnapshot(state).nextAge.id).toBe('electrification_aviation');

    expect(unlockTech(state, 'bauxite_refining', { free: true }).ok).toBe(true);
    expect(getCurrentTechAge(state).id).toBe('electrification_aviation');
    expect(getCurrentTechAge(state).index).toBe(2);
    expect(getResearchSnapshot(state).nextAge.id).toBe('modern_logistics');

    expect(unlockTech(state, 'semiconductors', { free: true }).ok).toBe(true);
    expect(getCurrentTechAge(state).id).toBe('modern_logistics');
    expect(getCurrentTechAge(state).index).toBe(3);
    expect(getResearchSnapshot(state).nextAge.id).toBe('high_tech_republic');

    expect(unlockTech(state, 'automation_robotics', { free: true }).ok).toBe(true);
    expect(getCurrentTechAge(state).id).toBe('high_tech_republic');
    expect(getCurrentTechAge(state).index).toBe(4);
    expect(getResearchSnapshot(state).nextAge.id).toBe('ai_robotics_age');

    expect(unlockTech(state, 'neural_compute_grid', { free: true }).ok).toBe(true);
    expect(getCurrentTechAge(state).id).toBe('ai_robotics_age');
    expect(getCurrentTechAge(state).index).toBe(5);
    expect(getCurrentTechAge(state).roman).toBe('VI');
    expect(getResearchSnapshot(state).nextAge).toBeNull();
  });
});

describe('Wave 7A: Tech unlocks bypass calendar-year walls in 1950', () => {
  test('Researching semiconductors unlocks Monorail & International Airports; smart_traffic_control unlocks Electric Rail', () => {
    const { g, s } = prepFlatState(102, 1950, true);
    const ctx = { state: s };

    // Before researching either tech: all three are blocked
    expect(isTrackTypeUnlocked(s, 2)).toBe(false);
    expect(isTrackTypeUnlocked(s, 0, true)).toBe(false);
    expect(isAirportTypeUnlocked(s, 'international')).toBe(false);
    expect(g.buildRail(10, 10, 14, 10, { trk: 2 }).ok).toBe(false);
    expect(g.buildRail(10, 12, 14, 12).ok).toBe(true);
    expect(convertRail(ctx, 10, 12, 14, 12).ok).toBe(false);
    expect(buildAirport(ctx, 20, 20, { type: 'international' }).ok).toBe(false);

    // Unlock semiconductors in year 1950 (normally Monorail=1998, International=1990)
    expect(unlockTech(s, 'semiconductors', { free: true }).ok).toBe(true);

    expect(isTrackTypeUnlocked(s, 2)).toBe(true);
    expect(isAirportTypeUnlocked(s, 'international')).toBe(true);
    // Electric Rail / catenary is unlocked in Tier 2 via smart_traffic_control
    expect(isTrackTypeUnlocked(s, 0, true)).toBe(false);
    expect(convertRail(ctx, 10, 12, 14, 12).ok).toBe(false);

    expect(g.buildRail(10, 10, 14, 10, { trk: 2 }).ok).toBe(true);
    expect(buildAirport(ctx, 20, 20, { type: 'international' }).ok).toBe(true);

    // Unlock smart_traffic_control -> Electric Rail & catenary conversion unlock immediately
    expect(unlockTech(s, 'smart_traffic_control', { free: true }).ok).toBe(true);
    expect(isTrackTypeUnlocked(s, 0, true)).toBe(true);
    expect(convertRail(ctx, 10, 12, 14, 12).ok).toBe(true);
  });

  test('Researching automation_robotics in 1950 immediately unlocks Maglev tracks, trains, and Tubular Silicon bridges', () => {
    const { g, s } = prepFlatState(103, 1950, true);
    const ctx = { state: s };

    // Before automation_robotics: Maglev blocked
    expect(isTrackTypeUnlocked(s, 3)).toBe(false);
    expect(isVehicleUnlocked(s, 'eng_maglev_lev1')).toBe(false);
    expect(isBridgeTypeUnlocked(s, 'tubular_silicon')).toBe(false);
    expect(g.buildRail(10, 10, 15, 10, { trk: 3 }).ok).toBe(false);

    // Unlock automation_robotics in year 1950 (normally Maglev=2020, Tubular Silicon=2010)
    expect(unlockTech(s, 'automation_robotics', { free: true }).ok).toBe(true);

    expect(isTrackTypeUnlocked(s, 3)).toBe(true);
    expect(isVehicleUnlocked(s, 'eng_maglev_lev1')).toBe(true);
    expect(isBridgeTypeUnlocked(s, 'tubular_silicon')).toBe(true);
    expect(autoBridgeTypeForState(s, 6).id).toBe('tubular_silicon');

    expect(g.buildRail(10, 10, 15, 10, { trk: 3 }).ok).toBe(true);
    const dep = g.buildDepot(12, 11, 'rail', 1);
    expect(dep.ok).toBe(true);
    const buy = g.buyVehicle(dep.depotId, { modelId: 'eng_maglev_lev1', wagonModelId: 'wag_maglev_pass', wagons: 2 });
    expect(buy.ok).toBe(true);
    expect(buy.vehicle.modelId).toBe('eng_maglev_lev1');
  });
});

describe('Wave 7A: Age I starters vs gated vehicles, roads, bridges, airports, autoreplace & building eras', () => {
  test('Starter vehicles stay unlocked in Age I (even in 2050 past obsoleteYear); gated vehicles require tech', () => {
    const { g, s } = prepFlatState(104, 2050, true);
    expect(g.buildRoad(10, 20, 18, 20).ok).toBe(true);
    const roadDep = g.buildDepot(12, 21, 'road', 1);
    expect(roadDep.ok).toBe(true);

    // Starter bus (obsoleteYear 1972) still buyable in 2050 under techDrivenAges
    expect(isVehicleUnlocked(s, 'bus_city')).toBe(true);
    expect(g.buyVehicle(roadDep.depotId, { modelId: 'bus_city' }).ok).toBe(true);

    // Starter steam engine, basic wagon, basic truck, basic ship, heritage tram are unlocked in Age I
    expect(isVehicleUnlocked(s, 'eng_puffer')).toBe(true);
    expect(isVehicleUnlocked(s, 'wag_coach')).toBe(true);
    expect(isVehicleUnlocked(s, 'trk_bulk')).toBe(true);
    expect(isVehicleUnlocked(s, 'ship_ferry')).toBe(true);
    expect(isVehicleUnlocked(s, 'tram_heritage')).toBe(true);

    // Gated vehicles blocked in Age I even in year 2050
    expect(isVehicleUnlocked(s, 'eng_thunder')).toBe(false);
    expect(isVehicleUnlocked(s, 'trk_heavy')).toBe(false);
    expect(isVehicleUnlocked(s, 'bus_lowfloor_ev')).toBe(false);
    expect(isVehicleUnlocked(s, 'ac_li2')).toBe(false);
    expect(isVehicleUnlocked(s, 'ship_hydrofoil')).toBe(false);
    expect(g.buyVehicle(roadDep.depotId, { modelId: 'trk_heavy' }).ok).toBe(false);

    // listModels returns all modelAvailable road models (bypassing purchasable year filter) so UI can show badges
    const roadModels = listModels(s, 'road');
    expect(roadModels.some((m) => m.id === 'bus_city')).toBe(true);
    expect(roadModels.some((m) => m.id === 'trk_heavy')).toBe(true);
    expect(roadModels.some((m) => m.id === 'bus_lowfloor_ev')).toBe(true);

    // Autoreplace blocks locked target in techDrivenAges, then succeeds after unlock
    expect(setAutoreplace(s, 'trk_bulk', 'trk_heavy').ok).toBe(false);
    expect(replacementCandidates('trk_bulk', 2050, false, s).some((m) => m.id === 'trk_heavy')).toBe(false);

    expect(unlockTech(s, 'automotive_engineering', { free: true }).ok).toBe(true);
    expect(isVehicleUnlocked(s, 'trk_heavy')).toBe(true);
    expect(g.buyVehicle(roadDep.depotId, { modelId: 'trk_heavy' }).ok).toBe(true);
    expect(setAutoreplace(s, 'trk_bulk', 'trk_heavy').ok).toBe(true);
    expect(replacementCandidates('trk_bulk', 2050, false, s).some((m) => m.id === 'trk_heavy')).toBe(true);
  });

  test('Roads gate avenue/boulevard on urban_planning and highway on smart_traffic_control', () => {
    const { g, s } = prepFlatState(105, 1950, true);
    expect(TRANSPORT_TECH_REQUIREMENTS.road_avenue).toBe('urban_planning');
    expect(TRANSPORT_TECH_REQUIREMENTS.road_boulevard).toBe('urban_planning');
    expect(TRANSPORT_TECH_REQUIREMENTS.road_highway).toBe('smart_traffic_control');

    expect(isRoadTypeUnlocked(s, 'street')).toBe(true);
    expect(isRoadTypeUnlocked(s, 'oneway')).toBe(true);
    expect(isRoadTypeUnlocked(s, 'avenue')).toBe(false);
    expect(isRoadTypeUnlocked(s, 'boulevard')).toBe(false);
    expect(isRoadTypeUnlocked(s, 'highway')).toBe(false);

    // Street builds fine; avenue/highway build & upgrade blocked
    expect(g.buildRoad(10, 15, 15, 15, { roadType: 'street' }).ok).toBe(true);
    expect(g.buildRoad(10, 17, 15, 17, { roadType: 'avenue' }).ok).toBe(false);
    expect(g.buildRoad(10, 15, 15, 15, { roadType: 'avenue', upgrade: true }).ok).toBe(false);
    expect(g.buildRoad(10, 19, 15, 19, { roadType: 'highway' }).ok).toBe(false);
    expect(planRctPiece(s, { x: 10, y: 22, dir: 1, elev: 1 }, 'straight', { layer: 'road', roadType: 'highway' }).ok).toBe(false);

    // Unlock urban_planning -> avenue & boulevard unlocked, highway still locked
    expect(unlockTech(s, 'urban_planning', { free: true }).ok).toBe(true);
    expect(isRoadTypeUnlocked(s, 'avenue')).toBe(true);
    expect(isRoadTypeUnlocked(s, 'boulevard')).toBe(true);
    expect(isRoadTypeUnlocked(s, 'highway')).toBe(false);
    expect(g.buildRoad(10, 17, 15, 17, { roadType: 'avenue' }).ok).toBe(true);
    expect(g.buildRoad(10, 15, 15, 15, { roadType: 'boulevard', upgrade: true }).ok).toBe(true);
    expect(g.buildRoad(10, 19, 15, 19, { roadType: 'highway' }).ok).toBe(false);

    // Unlock smart_traffic_control -> highway unlocked
    expect(unlockTech(s, 'smart_traffic_control', { free: true }).ok).toBe(true);
    expect(isRoadTypeUnlocked(s, 'highway')).toBe(true);
    expect(g.buildRoad(10, 19, 15, 19, { roadType: 'highway' }).ok).toBe(true);
    expect(planRctPiece(s, { x: 10, y: 22, dir: 1, elev: 1 }, 'straight', { layer: 'road', roadType: 'highway' }).ok).toBe(true);
  });

  test('Bridges gate steel on industrial_metallurgy, tubular_steel on semiconductors, tubular_silicon on automation_robotics', () => {
    const { s } = prepFlatState(106, 1950, true);
    const W = s.map.width;
    // Create a valley across x=11..14 at y=15 (heads at x=10 and x=15 height 2, valley height 1)
    s.map.tiles[15 * W + 10].height = 2;
    s.map.tiles[15 * W + 15].height = 2;
    for (let x = 11; x <= 14; x++) s.map.tiles[15 * W + x].height = 1;

    expect(isBridgeTypeUnlocked(s, 'wooden')).toBe(true);
    expect(isBridgeTypeUnlocked(s, 'concrete')).toBe(true);
    expect(isBridgeTypeUnlocked(s, 'suspension_concrete')).toBe(true);
    expect(isBridgeTypeUnlocked(s, 'girder_steel')).toBe(false);
    expect(isBridgeTypeUnlocked(s, 'tubular_steel')).toBe(false);
    expect(isBridgeTypeUnlocked(s, 'tubular_silicon')).toBe(false);
    expect(autoBridgeTypeForState(s, 6).id).toBe('suspension_concrete');

    expect(buildLandBridge({ state: s }, 10, 15, 15, 15, { layer: 'rail', bridgeType: 'girder_steel', dryRun: true }).ok).toBe(false);
    expect(buildLandBridge({ state: s }, 10, 15, 15, 15, { layer: 'rail', bridgeType: 'wooden', dryRun: true }).ok).toBe(true);

    expect(unlockTech(s, 'industrial_metallurgy', { free: true }).ok).toBe(true);
    expect(isBridgeTypeUnlocked(s, 'girder_steel')).toBe(true);
    expect(buildLandBridge({ state: s }, 10, 15, 15, 15, { layer: 'rail', bridgeType: 'girder_steel', dryRun: true }).ok).toBe(true);
    expect(isBridgeTypeUnlocked(s, 'tubular_steel')).toBe(false);

    expect(unlockTech(s, 'semiconductors', { free: true }).ok).toBe(true);
    expect(isBridgeTypeUnlocked(s, 'tubular_steel')).toBe(true);
    expect(autoBridgeTypeForState(s, 6).id).toBe('tubular_steel');
  });

  test('Airports gate basic types on bauxite_refining and major types on semiconductors', () => {
    const { s } = prepFlatState(107, 1950, true);
    expect(getTransportTechRequirement('airport_basic').id).toBe('bauxite_refining');
    expect(getTransportTechRequirement('airport_major').id).toBe('semiconductors');

    for (const id of ['small', 'city', 'commuter', 'heliport']) {
      expect(isAirportTypeUnlocked(s, id)).toBe(false);
    }
    for (const id of ['metropolitan', 'international', 'helidepot', 'helistation']) {
      expect(isAirportTypeUnlocked(s, id)).toBe(false);
    }

    expect(unlockTech(s, 'bauxite_refining', { free: true }).ok).toBe(true);
    for (const id of ['small', 'city', 'commuter', 'heliport']) {
      expect(isAirportTypeUnlocked(s, id)).toBe(true);
    }
    for (const id of ['metropolitan', 'international', 'helidepot', 'helistation']) {
      expect(isAirportTypeUnlocked(s, id)).toBe(false);
    }
    expect(buildAirport({ state: s }, 20, 20, { type: 'small', dryRun: true }).ok).toBe(true);
    expect(buildAirport({ state: s }, 20, 20, { type: 'metropolitan', dryRun: true }).ok).toBe(false);

    expect(unlockTech(s, 'semiconductors', { free: true }).ok).toBe(true);
    for (const id of ['metropolitan', 'international', 'helidepot', 'helistation']) {
      expect(isAirportTypeUnlocked(s, id)).toBe(true);
    }
    expect(buildAirport({ state: s }, 20, 20, { type: 'metropolitan', dryRun: true }).ok).toBe(true);
  });

  test('houseAllowedForState maps house min-year buckets to tech age when techDrivenAges is true, preserving houseAllowedInYear when false', () => {
    const cottage = ERA_HOUSES.find((h) => h.id === 25); // min 0
    const flats = ERA_HOUSES.find((h) => h.id === 27); // min 1935
    const tallOffice = ERA_HOUSES.find((h) => h.id === 0); // min 1963
    const largeOffice = ERA_HOUSES.find((h) => h.id === 4); // min 1975
    const modernOffice = ERA_HOUSES.find((h) => h.id === 19); // min 1985

    // Classic mode (techDrivenAges: false): delegates to houseAllowedInYear
    const classic1950 = { date: { year: 1950 } };
    expect(houseAllowedForState(classic1950, cottage)).toBe(houseAllowedInYear(cottage, 1950));
    expect(houseAllowedForState(classic1950, modernOffice)).toBe(false);

    // Tech-driven mode in year 2050 with 0 techs (Age I): only Age I houses allowed
    const techState = { date: { year: 2050 }, settings: { techDrivenAges: true } };
    expect(houseAllowedForState(techState, cottage)).toBe(true);
    expect(houseAllowedForState(techState, flats)).toBe(false);
    expect(houseAllowedForState(techState, tallOffice)).toBe(false);
    expect(houseAllowedForState(techState, largeOffice)).toBe(false);
    expect(houseAllowedForState(techState, modernOffice)).toBe(false);

    // Tier 1 -> Age II unlocks flats
    unlockTech(techState, 'industrial_metallurgy', { free: true });
    expect(houseAllowedForState(techState, flats)).toBe(true);
    expect(houseAllowedForState(techState, tallOffice)).toBe(false);

    // Tier 2 -> Age III unlocks tallOffice
    unlockTech(techState, 'bauxite_refining', { free: true });
    expect(houseAllowedForState(techState, tallOffice)).toBe(true);
    expect(houseAllowedForState(techState, largeOffice)).toBe(false);

    // Tier 3 -> Age IV unlocks largeOffice
    unlockTech(techState, 'semiconductors', { free: true });
    expect(houseAllowedForState(techState, largeOffice)).toBe(true);
    expect(houseAllowedForState(techState, modernOffice)).toBe(false);

    // Tier 4 -> Age V unlocks modernOffice
    unlockTech(techState, 'automation_robotics', { free: true });
    expect(houseAllowedForState(techState, modernOffice)).toBe(true);
  });
});

describe('Wave 11A: Age VI autonomous fleet, vertiport gating, reliability/cost perks & zero-fuel exemption', () => {
  test('AI_ROBOTICS_VEHICLE_MODELS exports 5 autonomous models in ALL_VEHICLE_MODELS without altering VEHICLE_MODELS', () => {
    expect(VEHICLE_MODELS.length).toBe(23);
    expect(AI_ROBOTICS_VEHICLE_MODELS.length).toBe(5);
    for (const m of AI_ROBOTICS_VEHICLE_MODELS) {
      expect(m.autonomous).toBe(true);
      expect(m.news).toBe(false);
      expect(m.introYear >= 2035 && m.introYear <= 2045).toBe(true);
      expect(ALL_VEHICLE_MODELS.some((x) => x.id === m.id)).toBe(true);
      expect(MODEL_BY_ID[m.id]).toBe(m);
      expect(VEHICLE_MODELS.some((x) => x.id === m.id)).toBe(false);
    }
  });

  test('gates autonomous vehicles and vertiport on Tier 5 technologies', () => {
    const { s } = prepFlatState(111, 1950, true);

    // Locked before Tier 5 techs
    expect(getTransportTechRequirement('bus_robo_pod').id).toBe('neural_compute_grid');
    expect(getTransportTechRequirement('trk_robo_hauler').id).toBe('neural_compute_grid');
    expect(getTransportTechRequirement('eng_ai_maglev').id).toBe('neural_compute_grid');
    expect(getTransportTechRequirement('air_cargo_drone').id).toBe('aerial_smart_mobility');
    expect(getTransportTechRequirement('air_evtol_taxi').id).toBe('aerial_smart_mobility');
    expect(getTransportTechRequirement('vertiport').id).toBe('aerial_smart_mobility');

    expect(isVehicleUnlocked(s, 'bus_robo_pod')).toBe(false);
    expect(isVehicleUnlocked(s, 'trk_robo_hauler')).toBe(false);
    expect(isVehicleUnlocked(s, 'eng_ai_maglev')).toBe(false);
    expect(isVehicleUnlocked(s, 'air_cargo_drone')).toBe(false);
    expect(isVehicleUnlocked(s, 'air_evtol_taxi')).toBe(false);
    expect(isAirportTypeUnlocked(s, 'vertiport')).toBe(false);

    // Unlock neural_compute_grid -> road + maglev autonomous fleet unlocks, aerial stays locked
    expect(unlockTech(s, 'neural_compute_grid', { free: true }).ok).toBe(true);
    expect(isVehicleUnlocked(s, 'bus_robo_pod')).toBe(true);
    expect(isVehicleUnlocked(s, 'trk_robo_hauler')).toBe(true);
    expect(isVehicleUnlocked(s, 'eng_ai_maglev')).toBe(true);
    expect(isVehicleUnlocked(s, 'air_cargo_drone')).toBe(false);
    expect(isVehicleUnlocked(s, 'air_evtol_taxi')).toBe(false);
    expect(isAirportTypeUnlocked(s, 'vertiport')).toBe(false);

    // Unlock aerial_smart_mobility -> cargo drone, eVTOL taxi & vertiport unlock
    expect(unlockTech(s, 'aerial_smart_mobility', { free: true }).ok).toBe(true);
    expect(isVehicleUnlocked(s, 'air_cargo_drone')).toBe(true);
    expect(isVehicleUnlocked(s, 'air_evtol_taxi')).toBe(true);
    expect(isAirportTypeUnlocked(s, 'vertiport')).toBe(true);
    expect(buildAirport({ state: s }, 20, 20, { type: 'vertiport', dryRun: true }).ok).toBe(true);

    // Vertiport specs & aircraft fit rules
    const vp = AIRPORT_TYPES.vertiport;
    expect([vp.w, vp.h, vp.catchment, vp.cost, vp.introYear, vp.planes, vp.depotPart]).toEqual([
      2, 2, 6, 32000, 2035, 'none', 'hangar',
    ]);
    expect(vehicleFitsAirport(MODEL_BY_ID.air_cargo_drone, 'vertiport')).toBe(true);
    expect(vehicleFitsAirport(MODEL_BY_ID.air_evtol_taxi, 'vertiport')).toBe(true);
    expect(vehicleFitsAirport(MODEL_BY_ID.ac_li2, 'vertiport')).toBe(false);
  });

  test('autonomous vehicles get 0.5x reliability decay, skip obsolescence, 2x breakdown interval, 20% running cost discount, tech runningCostMult, and 0 fuel burn', () => {
    const regularBus = { id: 1, modelId: 'bus_city', kind: 'bus', reliability: 0.9, runningCost: 1200, age: 100, maxAge: 5000, state: 'running', tx: 5, ty: 5 };
    const autoBus = { id: 2, modelId: 'bus_robo_pod', kind: 'bus', reliability: 0.9, runningCost: 1200, age: 100, maxAge: 5000, state: 'running', tx: 5, ty: 5 };

    // Reliability decay: 0.5x and skips obsolescence
    const regLoss = dailyReliabilityLoss(regularBus, false, null);
    const regObsLoss = dailyReliabilityLoss(regularBus, true, null);
    const autoLoss = dailyReliabilityLoss(autoBus, false, null);
    const autoObsLoss = dailyReliabilityLoss(autoBus, true, null);
    expect(autoLoss).toBeCloseTo(regLoss * 0.5, 10);
    expect(autoObsLoss).toBeCloseTo(autoLoss, 10);
    expect(regObsLoss).toBeGreaterThan(regLoss);

    // Breakdown interval doubled for autonomous vehicles
    const fakeRng = () => ({ next: () => 0.5 });
    armBreakdownTimer(regularBus, fakeRng(), null);
    armBreakdownTimer(autoBus, fakeRng(), null);
    expect(autoBus.timeoutToBreakdown).toBe(regularBus.timeoutToBreakdown * 2);

    // Running cost: 20% autonomous discount, plus tech runningCostMult ONLY when techDrivenAges || techTreeGating is active
    expect(monthlyRunningCost(regularBus, null)).toBe(100);
    expect(monthlyRunningCost(autoBus, null)).toBe(80);

    // Classic mode state (no techDrivenAges / techTreeGating): runningCostMult from research is NOT applied
    const classicState = { settings: {}, research: { unlocked: ['neural_compute_grid'] } };
    expect(monthlyRunningCost(regularBus, classicState)).toBe(100);
    expect(monthlyRunningCost(autoBus, classicState)).toBe(80);

    // Tech-driven state with neural_compute_grid (-0.10 runningCostMult -> 0.9)
    const techState = { settings: { techDrivenAges: true }, research: { unlocked: ['neural_compute_grid'] } };
    expect(monthlyRunningCost(regularBus, techState)).toBe(90);
    expect(monthlyRunningCost(autoBus, techState)).toBe(72); // 100 * 0.8 = 80, * 0.9 = 72

    // Fuel exemption: all 5 autonomous models do not consume liquid fuel and never starve in Republic Mode
    for (const m of AI_ROBOTICS_VEHICLE_MODELS) {
      expect(vehicleUsesLiquidFuel({ id: 99, modelId: m.id, kind: m.kind })).toBe(false);
    }
    const fuelState = {
      tick: 96,
      settings: { fuelSupply: true, republicMode: true },
      cityBuildings: [],
      vehicles: [regularBus, autoBus],
    };
    const fuelRes = tickFuel(fuelState, { force: true });
    expect(fuelRes.ran).toBe(true);
    expect(vehicleFuelRatio(fuelState, regularBus.id)).toBeLessThan(1);
    expect(vehicleFuelRatio(fuelState, autoBus.id)).toBe(1);
  });
});
