import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { TECH_BY_ID } from '../js/config/techTree.js';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import { VEHICLE_MODELS, MODEL_BY_ID } from '../js/config/vehicles.js';
import { DEFAULT_SETTINGS, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import {
  canResearchTech,
  unlockTech,
  getTechBonuses,
  tickResearch,
  isTownAutoEvolutionBlocked,
  RESEARCH_CYCLE_TICKS,
} from '../js/simulation/techTree.js';
import { REPUBLIC_FIVE_YEAR_GOALS } from '../js/simulation/randomGoals.js';
import { ERA_HOUSES, maxAgeForHouse, houseAllowedForState } from '../js/simulation/buildingEras.js';
import { growTown } from '../js/simulation/loco/townGrow.js';
import { HELI_PAD_TYPES } from '../js/simulation/airportGround.js';
import { AIRPORT_CAPACITY } from '../js/simulation/airportFsa.js';
import { buildAirport } from '../js/simulation/cmdAirport.js';
import {
  registerConstructionOffice,
  assignMachineryToOffice,
  removeMachineryFromOffice,
  setOfficeWorkers,
  stockOfficeMaterials,
  dispatchConstructionOffices,
} from '../js/simulation/constructionManager.js';
import {
  placeCityBuilding,
  validateBuildingPlacement,
  tickCityBuildingConstruction,
} from '../js/simulation/cityBuildings.js';
import { isBuildingUnlocked } from '../js/simulation/cityServices.js';
import { initNationProgress, isNationBuildingUnlocked } from '../js/simulation/nationProgress.js';
import { stateChecksum, executeCommand } from '../js/simulation/commandBus.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { initMpVictory } from '../js/simulation/mpVictory.js';

function makeHumanRival(id = 101, name = 'Guest Corp') {
  return {
    id,
    name,
    isHuman: true,
    bankrupt: false,
    money: 500000,
    loan: 0,
    ledger: { current: { expenses: 0, income: 0, byType: {} } },
    color: '#e11d48',
    research: {
      points: 0,
      totalEarned: 0,
      unlocked: [],
      activeTechId: null,
      dailyRp: 0,
      educationLevel: 0,
    },
  };
}

function makeFlatState(w = 24, h = 24, settings = {}) {
  const tiles = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      tiles.push({ terrain: 'grass', height: 2, rail: 0, road: 0, building: null, owner: null });
    }
  }
  // Lay a horizontal road along y = 10
  for (let x = 2; x < w - 2; x++) {
    tiles[10 * w + x].road = 10; // E+W
    tiles[10 * w + x].owner = 'town';
  }
  return {
    version: 1,
    tick: 0,
    dayCounter: 0,
    rngState: 12345,
    nextId: 100,
    date: { year: 1950, month: 1, day: 1 },
    map: { width: w, height: h, tiles },
    company: { name: 'Host Co', money: 500000, loan: 0, ledger: { current: { expenses: 0, income: 0, byType: {} } }, cargoDelivered: {} },
    rivals: [],
    towns: [{ id: 1, name: 'Metrograd', x: 10, y: 10, population: 500, size: 3, houses: [] }],
    industries: [],
    stations: [],
    depots: [],
    vehicles: [],
    cityBuildings: [],
    settings: { ...settings },
  };
}

describe('Wave 13 Track 13B — Tech Tree, Goals, Smart-City & Autonomous Vehicles', () => {
  test('closes Tier-3 skip on green_metropolis by requiring high_density_skyline', () => {
    expect(TECH_BY_ID.green_metropolis.requires).toEqual([
      'mechanized_farming',
      'higher_education',
      'high_density_skyline',
    ]);
    const state = makeFlatState();
    unlockTech(state, 'mechanized_farming', { free: true });
    unlockTech(state, 'urban_planning', { free: true });
    unlockTech(state, 'higher_education', { free: true });
    expect(canResearchTech(state, 'green_metropolis')).toBe(false);

    unlockTech(state, 'industrial_metallurgy', { free: true });
    unlockTech(state, 'high_density_skyline', { free: true });
    expect(canResearchTech(state, 'green_metropolis')).toBe(true);
  });

  test('strict research keeps 1.0 RP/day floor when facilities are offline and updates pauseReason', () => {
    const state = makeFlatState(16, 16, { techTreeGating: true, powerGrid: true });
    state.tick = RESEARCH_CYCLE_TICKS;
    state.cityBuildings.push({
      id: 1,
      buildingId: 'university',
      originX: 4,
      originY: 4,
      stage: 3,
      powered: false,
    });
    const res = tickResearch(state);
    expect(res.ticked).toBe(true);
    expect(res.dailyRp).toBe(1);
    expect(res.paused).toBe(true);
    expect(res.pauseReason).toContain('Research facilities offline (baseline 1 RP/day only)');
    expect(res.pauseReason).toContain('unpowered');
  });

  test('MIN_ENV_MULT lowered to 0.25 so aerial_smart_mobility pollution reduction is not clipped', () => {
    const state = makeFlatState();
    for (const id of [
      'urban_planning',
      'automation_robotics',
      'green_metropolis',
      'aerial_smart_mobility',
    ]) {
      unlockTech(state, id, { free: true });
    }
    const b = getTechBonuses(state);
    expect(b.pollutionMult).toBe(0.25); // 1 - 0.20 - 0.30 - 0.25 = 0.25
    expect(b.noiseMult).toBe(0.4); // 1 - 0.15 - 0.25 - 0.20 = 0.40
  });

  test('randomGoals rep_age5 is Information Age and rep_age6 completes Five-Year Plan', () => {
    const g5 = REPUBLIC_FIVE_YEAR_GOALS.find((g) => g.id === 'rep_age5');
    const g6 = REPUBLIC_FIVE_YEAR_GOALS.find((g) => g.id === 'rep_age6');
    expect(g5.title).toBe('Reach Age V: Information Age');
    expect(g5.hint).not.toContain('Five-Year Plan');
    expect(g6.hint).toContain('Five-Year Plan');
  });

  test('REPUBLIC_MODE_SETTINGS enables buildingEras while DEFAULT_SETTINGS keeps it false', () => {
    expect(DEFAULT_SETTINGS.buildingEras).toBe(false);
    expect(REPUBLIC_MODE_SETTINGS.buildingEras).toBe(true);
  });

  test('maxAgeForHouse retires obsolete houses in techDrivenAges and townGrow returns true on upgrade', () => {
    const cottage = ERA_HOUSES.find((h) => h.id === 25); // max 1952
    expect(maxAgeForHouse(cottage)).toBe(1);

    const state = makeFlatState(16, 16, { buildingEras: true, techDrivenAges: true });
    expect(houseAllowedForState(state, cottage)).toBe(true);
    unlockTech(state, 'industrial_metallurgy', { free: true });
    unlockTech(state, 'bauxite_refining', { free: true }); // Age III (index 2)
    expect(houseAllowedForState(state, cottage)).toBe(false);

    // Level-4 house upgraded to Level-5 in Age VI sets changed = true on growTown
    unlockTech(state, 'neural_compute_grid', { free: true }); // Age VI (index 5)
    const town = state.towns[0];
    town.size = 3; // baseCap 4 -> Age VI cap 5
    // Place level-4 houses on both sides of the road at y=9 and y=11
    for (let x = 4; x <= 14; x++) {
      for (const y of [9, 11]) {
        state.map.tiles[y * 16 + x].building = { type: 'house', townId: town.id, level: 4, houseId: 0 };
        town.houses.push({ x, y });
      }
    }
    const rng = {
      next: () => 0.001,
      chance: () => true,
      int: (a) => a,
      range: (a) => a,
    };
    const changed = growTown({ state, rng }, town, { allowRoadExpansion: false, allowRoadBranching: false });
    expect(changed).toBe(true);
    const upgraded = town.houses.some((h) => state.map.tiles[h.y * 16 + h.x].building.level === 5);
    expect(upgraded).toBe(true);
  });

  test('autonomous vehicles fix hullClass/default cargo and preserve VEHICLE_MODELS length 23', () => {
    expect(VEHICLE_MODELS.length).toBe(23);
    const hauler = MODEL_BY_ID.trk_robo_hauler;
    expect(hauler.hullClass).toBe('packaged');
    expect(hauler.cargos).toEqual(['GOOD', 'FOOD', 'MAIL']);
    expect('cargo' in hauler).toBe(false);

    const drone = MODEL_BY_ID.air_cargo_drone;
    expect(drone.cargos).toEqual(['GOOD', 'MAIL', 'FOOD', 'PASS']);
    expect('cargo' in drone).toBe(false);
  });
});

describe('Wave 13 Track 13B — Vertiport Wiring & Competitive MP Ownership', () => {
  test('vertiport is wired into HELI_PAD_TYPES, AIRPORT_CAPACITY, owner tech check, and auto-naming', () => {
    expect(HELI_PAD_TYPES.has('vertiport')).toBe(true);
    expect(AIRPORT_CAPACITY.vertiport).toEqual({ terminals: 0, helipads: 2 });

    const state = makeFlatState(24, 24, { techDrivenAges: true });
    const guest = makeHumanRival(202, 'SkyLink');
    state.rivals.push(guest);

    // Host unlocks aerial_smart_mobility, Guest does not
    unlockTech(state, 'aerial_smart_mobility', { free: true }, null);
    const guestFail = buildAirport({ state }, 4, 4, { type: 'vertiport', owner: guest.id });
    expect(guestFail.ok).toBe(false);

    // Guest unlocks aerial_smart_mobility -> succeeds and auto-names "<Town> Vertiport"
    unlockTech(state, 'aerial_smart_mobility', { free: true }, guest.id);
    const guestOk = buildAirport({ state }, 4, 4, { type: 'vertiport', owner: guest.id });
    expect(guestOk.ok).toBe(true);
    const st = state.stations.find((s) => s.id === guestOk.stationId);
    expect(st.name).toBe('Metrograd Vertiport');
    expect(st.ownerId).toBe(guest.id);
  });

  test('Competitive MP Guest Age V unlocks global town auto-evolution (bankrupt guest ignored)', () => {
    const state = makeFlatState(16, 16, {
      techDrivenAges: true,
      manualTownEvolutionUntilInfoAge: true,
    });
    const guest = makeHumanRival(101, 'Guest Republic');
    state.rivals.push(guest);

    expect(isTownAutoEvolutionBlocked(state)).toBe(true);

    // Guest reaches Age V (Tier 4 tech)
    unlockTech(state, 'automation_robotics', { free: true }, guest.id);
    expect(isTownAutoEvolutionBlocked(state)).toBe(false);

    // Bankrupt guest does not unlock global town evolution
    guest.bankrupt = true;
    expect(isTownAutoEvolutionBlocked(state)).toBe(true);
  });

  test('Construction Office ownerId isolation & per-company isFirstConstructionOffice', () => {
    const state = makeFlatState(24, 24, { stagedConstruction: true, materialConstruction: true });
    const guest = makeHumanRival(301, 'Guest Builders');
    state.rivals.push(guest);

    // Host places its first construction office -> completes immediately (stage 3) with starter vehicles
    const hostPlace = placeCityBuilding(state, state.company, 'construction_office', 4, 8, 0, {
      staged: true,
      owner: null,
    });
    expect(hostPlace.ok).toBe(true);
    expect(hostPlace.building.stage).toBe(3);
    const hostOffice = state.construction.offices.find((o) => o.buildingId === hostPlace.id);
    expect(hostOffice.ownerId).toBeNull();
    expect(hostOffice.vehicles.length).toBe(2);

    // Guest places its first construction office -> ALSO completes immediately (per-company bootstrap!)
    const guestPlace = placeCityBuilding(state, guest, 'construction_office', 12, 8, 0, {
      staged: true,
      owner: guest.id,
    });
    expect(guestPlace.ok).toBe(true);
    expect(guestPlace.building.stage).toBe(3);
    const guestOffice = state.construction.offices.find((o) => o.buildingId === guestPlace.id);
    expect(guestOffice.ownerId).toBe(guest.id);
    expect(guestOffice.vehicles.length).toBe(2);

    // Cross-owner mutations on Host's office are rejected when Guest is caller
    expect(assignMachineryToOffice(state, hostOffice.id, 'paver', { owner: guest.id }).ok).toBe(false);
    expect(removeMachineryFromOffice(state, hostOffice.id, hostOffice.vehicles[0].id, { owner: guest.id }).ok).toBe(false);
    expect(setOfficeWorkers(state, hostOffice.id, 4, { owner: guest.id }).ok).toBe(false);
    expect(stockOfficeMaterials(state, hostOffice.id, 'steel', 10, { owner: guest.id }).ok).toBe(false);

    // Host's second office is staged (not instant)
    const hostSecond = placeCityBuilding(state, state.company, 'construction_office', 8, 8, 0, {
      staged: true,
      owner: null,
    });
    expect(hostSecond.ok).toBe(true);
    expect(hostSecond.building.stage).toBe(0);

    // Dispatch isolation: stock materials only on Guest's office; Host's staged site must NOT receive Guest materials
    stockOfficeMaterials(state, guestOffice.id, 'steel', 50, { owner: guest.id });
    stockOfficeMaterials(state, guestOffice.id, 'concrete', 50, { owner: guest.id });
    dispatchConstructionOffices(state);
    expect(hostSecond.building.site.assignedOfficeId).toBe(hostOffice.id);
    expect(hostSecond.building.site.delivered.steel || 0).toBe(0);
  });

  test('isBuildingUnlocked & validateBuildingPlacement check owner tech, and tickCityBuildingConstruction uses per-owner tech bonuses', () => {
    const state = makeFlatState(24, 24, { techTreeGating: true });
    const guest = makeHumanRival(401, 'Tech Guest');
    state.rivals.push(guest);

    unlockTech(state, 'industrial_metallurgy', { free: true }, guest.id);
    expect(isBuildingUnlocked(state, 'steel_mill', null)).toBe(false);
    expect(isBuildingUnlocked(state, 'steel_mill', guest.id)).toBe(true);

    const smH = CITY_BUILDING_BY_ID.steel_mill.h;
    const vHost = validateBuildingPlacement(state, 'steel_mill', 4, 10 - smH, 0, { owner: null });
    const vGuest = validateBuildingPlacement(state, 'steel_mill', 4, 10 - smH, 0, { owner: guest.id });
    expect(vHost.ok).toBe(false);
    expect(vGuest.ok).toBe(true);

    // Guest unlocks high_density_skyline (+20% buildSpeedMult); Host does not
    unlockTech(state, 'high_density_skyline', { free: true }, guest.id);
    const bHost = placeCityBuilding(state, state.company, 'cottage', 4, 9, 0, { staged: true, owner: null }).building;
    const bGuest = placeCityBuilding(state, guest, 'cottage', 6, 9, 0, { staged: true, owner: guest.id }).building;
    tickCityBuildingConstruction(state);
    expect(bGuest.progress).toBeGreaterThan(bHost.progress);
  });

  test('Guest ageUp and techUnlocked events carry companyId (direct unlock & tickResearch auto-unlock)', () => {
    const game = Game.create({
      seed: 7,
      width: 32,
      height: 32,
      settings: { techDrivenAges: true, manualTownEvolutionUntilInfoAge: true },
    });
    const guest = makeHumanRival(501, 'Guest R&D');
    if (!Array.isArray(game.state.rivals)) game.state.rivals = [];
    game.state.rivals.push(guest);

    const techEvents = [];
    const ageEvents = [];
    game.on('techUnlocked', (e) => techEvents.push(e));
    game.on('ageUp', (e) => ageEvents.push(e));

    // Direct unlock via executeCommand for guest
    // Wave 24 commandBus strips untrusted { free: true } options; fund Guest RP directly
    guest.research = guest.research || { points: 0, unlocked: [], activeTechId: null };
    guest.research.points = 100;
    const res = executeCommand(game, 'unlockTech', ['industrial_metallurgy'], { companyId: guest.id });
    expect(res.ok).toBe(true);
    expect(techEvents.length).toBe(1);
    expect(techEvents[0].companyId).toBe(guest.id);
    expect(ageEvents.length).toBe(1);
    expect(ageEvents[0].companyId).toBe(guest.id);

    // Auto-unlock on tickResearch for guest
    guest.research.activeTechId = 'bauxite_refining';
    guest.research.points = 100;
    // Step until next RESEARCH_CYCLE_TICKS
    const stepsNeeded = RESEARCH_CYCLE_TICKS - (game.state.tick % RESEARCH_CYCLE_TICKS);
    for (let i = 0; i < stepsNeeded; i++) game.step();

    expect(techEvents.some((e) => e.companyId === guest.id && e.techId === 'bauxite_refining')).toBe(true);
    expect(ageEvents.some((e) => e.companyId === guest.id && e.age.index === 2)).toBe(true);
  });
});

describe('Wave 13 Track 13B — Nation Mode, Checksum & Save Hardening', () => {
  test('Nation Mode gates Age VI buildings in Stone Age and emits autoTownEvolutionUnlocked on information_age', () => {
    const state = makeFlatState(16, 16);
    initNationProgress(state);

    for (const bid of ['ai_data_center', 'robotics_factory', 'automation_hub', 'arcology_spire']) {
      expect(isNationBuildingUnlocked(state, bid)).toBe(false);
    }

    state.nation.unlocked.push('computing_networks', 'maglev_propulsion', 'sustainable_future');
    for (const bid of ['ai_data_center', 'robotics_factory', 'automation_hub', 'arcology_spire']) {
      expect(isNationBuildingUnlocked(state, bid)).toBe(true);
    }

    // Nation Mode reaching information_age emits autoTownEvolutionUnlocked: true and skips tickResearch
    const game = Game.create({
      seed: 9,
      width: 32,
      height: 32,
      settings: { manualTownEvolutionUntilInfoAge: true, techDrivenAges: true },
    });
    game.startNationMode();
    game.state.nation.unlocked.push('semiconductor_fab');
    game.state.nation.era = 'modern_industrial';
    game.state.nation.activeTechId = 'computing_networks';
    game.state.nation.rp = 1000;

    const ageUps = [];
    game.on('ageUp', (e) => ageUps.push(e));
    game.stepDays(1);

    expect(game.state.nation.era).toBe('information_age');
    expect(game.state._lastNationResearchEvent?.autoTownEvolutionUnlocked).toBe(true);
    expect(ageUps.some((e) => e.autoTownEvolutionUnlocked === true)).toBe(true);
    // tickResearch did NOT run under Nation Mode
    expect(game.state.research).toBeUndefined();
  });

  test('stateChecksum detects tech ID strings, mpVictory, cityBuildings, vehicles, offices, and settings', () => {
    const base = makeFlatState(12, 12, { techDrivenAges: true, techTreeGating: true, manualTownEvolutionUntilInfoAge: false });
    base.research = { points: 10, totalEarned: 10, unlocked: ['industrial_metallurgy'], activeTechId: null, dailyRp: 1, educationLevel: 0 };
    initMpVictory(base, { mode: 'age5', target: 5000000 });
    registerConstructionOffice(base, { x: 4, y: 10, vehicles: ['excavator'] });
    base.vehicles.push({ id: 1, ownerId: null, x: 4, y: 10, speed: 0, orderIndex: 0, state: 'stopped', modelId: 'trk_goods' });
    base.cityBuildings.push({ id: 1, buildingId: 'cottage', originX: 4, originY: 9, stage: 1, progress: 30, ownerId: null });

    const h0 = stateChecksum(base);

    // Same unlocked length (1) but different tech ID string -> different checksum
    const sTech = structuredClone(base);
    sTech.research.unlocked = ['urban_planning'];
    expect(stateChecksum(sTech)).not.toBe(h0);

    // Different mpVictory winner -> different checksum
    const sVic = structuredClone(base);
    sVic.mpVictory.winner = { companyId: null, mode: 'age5', tick: 50 };
    expect(stateChecksum(sVic)).not.toBe(h0);

    // Different building progress -> different checksum
    const sProg = structuredClone(base);
    sProg.cityBuildings[0].progress = 55;
    expect(stateChecksum(sProg)).not.toBe(h0);

    // Different vehicle modelId -> different checksum
    const sVeh = structuredClone(base);
    sVeh.vehicles[0].modelId = 'trk_robo_hauler';
    expect(stateChecksum(sVeh)).not.toBe(h0);

    // Different office worker count -> different checksum
    const sOff = structuredClone(base);
    sOff.construction.offices[0].workersAvailable = 3;
    expect(stateChecksum(sOff)).not.toBe(h0);

    // Different core setting -> different checksum
    const sSet = structuredClone(base);
    sSet.settings.manualTownEvolutionUntilInfoAge = true;
    expect(stateChecksum(sSet)).not.toBe(h0);
  });

  test('save.js restores con.nextVehicleId from max office.vehicles[].id and hardens state.mpVictory', () => {
    const state = makeFlatState(12, 12);
    state.construction = {
      nextId: 1,
      jobs: [],
      completed: 0,
      canceled: 0,
      nextOfficeId: 1,
      offices: [
        {
          id: 4,
          ownerId: null,
          x: 4,
          y: 10,
          vehicles: [{ id: 17, vehicleType: 'excavator', status: 'idle', assignedSiteId: null }],
        },
      ],
    };
    state.mpVictory = { mode: 'invalid_mode', target: -999, winner: 'corrupted' };

    const json = serializeState(state);
    const loaded = parseState(json);

    expect(loaded.construction.nextOfficeId).toBe(5);
    expect(loaded.construction.nextVehicleId).toBe(18);
    expect(loaded.mpVictory).toEqual({ mode: 'sandbox', target: 100000, winner: null });
  });
});
