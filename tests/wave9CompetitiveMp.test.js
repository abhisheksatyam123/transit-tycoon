/**
 * Wave 9 Track B tests — Competitive Multiplayer Simulation:
 * Ownership Protection, Per-Company Tech Trees, City Building Ownership & Match Parity.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { executeCommand, stateChecksum } from '../js/simulation/commandBus.js';
import { RIVAL_OWNED, tileOwnerId, isHumanOwner } from '../js/simulation/owner.js';
import { findPath } from '../js/simulation/pathfinder.js';
import {
  RESEARCH_CYCLE_TICKS,
  getTransportTechRequirement,
  isTechUnlocked,
  tickResearch,
} from '../js/simulation/techTree.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';
import { setSetting } from '../js/simulation/settings.js';
import { EXPORT_LOCAL_SHARE, ensureBorderCustomsHouse, settleVehicleExport } from '../js/simulation/customs.js';
import { unload } from '../js/simulation/orders.js';
import { budgetWages, budgetUtilities } from '../js/simulation/stateBudget.js';
import { updateMonthly } from '../js/simulation/aiCompanies.js';

function clearRect(g, x0, y0, x1, y1) {
  const { map } = g.state;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tiles[y * map.width + x];
      t.terrain = 'grass';
      t.height = 1;
      t.rail = 0;
      t.road = 0;
      t.tram = 0;
      t.building = null;
      t.owner = null;
      delete t.rivalId;
      delete t.signal;
      delete t.object;
    }
  }
}

function makeCompetitiveGame(seed = 77) {
  const g = flatGame(seed);
  g.state.company.money = 1_000_000;
  const guest = g.createHumanCompany('Guest Rail Co.', '#2b7fd9');
  guest.money = 1_000_000;
  clearRect(g, 8, 8, 35, 30);
  return { g, guest };
}

describe('Wave 9 Track B — Competitive Multiplayer Ownership & Rail Protection', () => {
  test('Guest cannot demolish Host station, depot, HQ, rail, or city building; Guest CAN demolish their own', () => {
    const { g, guest } = makeCompetitiveGame(901);

    // Host builds rail, rail station, rail depot, HQ, road + city building
    expect(executeCommand(g, 'buildRail', [10, 10, 14, 10], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildRailStation', [15, 10, 'x', 2], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildDepot', [12, 11, 'rail', 1], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildHQ', [20, 10], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildRoad', [25, 10, 29, 10], { companyId: null }).ok).toBe(true);
    const hostCity = executeCommand(g, 'placeCityBuilding', ['school', 26, 11, 0], { companyId: null });
    expect(hostCity.ok).toBe(true);

    // Guest attempts to demolish each Host asset -> all rejected with RIVAL_OWNED
    const rRail = executeCommand(g, 'demolish', [10, 10, 10, 10], { companyId: guest.id });
    expect(rRail.ok).toBe(false);
    expect(rRail.error).toBe(RIVAL_OWNED);

    const rStation = executeCommand(g, 'demolish', [15, 10, 15, 10], { companyId: guest.id });
    expect(rStation.ok).toBe(false);
    expect(rStation.error).toBe(RIVAL_OWNED);

    const rDepot = executeCommand(g, 'demolish', [12, 11, 12, 11], { companyId: guest.id });
    expect(rDepot.ok).toBe(false);
    expect(rDepot.error).toBe(RIVAL_OWNED);

    const rHq = executeCommand(g, 'demolish', [20, 10, 20, 10], { companyId: guest.id });
    expect(rHq.ok).toBe(false);
    expect(rHq.error).toBe(RIVAL_OWNED);

    const rCity = executeCommand(g, 'demolish', [26, 11, 26, 11], { companyId: guest.id });
    expect(rCity.ok).toBe(false);
    expect(rCity.error).toBe(RIVAL_OWNED);

    const rCityDirect = executeCommand(g, 'demolishCityBuilding', [26, 11], { companyId: guest.id });
    expect(rCityDirect.ok).toBe(false);
    expect(rCityDirect.error).toBe(RIVAL_OWNED);

    // Guest builds their own rail, station, depot, HQ, road + city building
    expect(executeCommand(g, 'buildRail', [10, 20, 14, 20], { companyId: guest.id }).ok).toBe(true);
    expect(tileOwnerId(g.state.map.tiles[20 * g.state.map.width + 10])).toBe(guest.id);
    expect(executeCommand(g, 'buildRailStation', [15, 20, 'x', 2], { companyId: guest.id }).ok).toBe(true);
    expect(executeCommand(g, 'buildDepot', [12, 21, 'rail', 1], { companyId: guest.id }).ok).toBe(true);
    expect(executeCommand(g, 'buildHQ', [20, 20], { companyId: guest.id }).ok).toBe(true);
    expect(executeCommand(g, 'buildRoad', [25, 20, 29, 20], { companyId: guest.id }).ok).toBe(true);
    const guestCity = executeCommand(g, 'placeCityBuilding', ['school', 26, 21, 0], { companyId: guest.id });
    expect(guestCity.ok).toBe(true);
    expect(guestCity.building.ownerId).toBe(guest.id);

    // Host cannot demolish Guest's assets either
    expect(executeCommand(g, 'demolish', [10, 20, 10, 20], { companyId: null }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'demolish', [26, 21, 26, 21], { companyId: null }).error).toBe(RIVAL_OWNED);

    // Guest CAN demolish all of their own assets
    expect(executeCommand(g, 'demolish', [10, 20, 10, 20], { companyId: guest.id }).ok).toBe(true);
    expect(executeCommand(g, 'demolish', [15, 20, 16, 20], { companyId: guest.id }).ok).toBe(true);
    expect(executeCommand(g, 'demolish', [12, 21, 12, 21], { companyId: guest.id }).ok).toBe(true);
    expect(executeCommand(g, 'demolish', [20, 20, 20, 20], { companyId: guest.id }).ok).toBe(true);
    expect(executeCommand(g, 'demolish', [26, 21, 26, 21], { companyId: guest.id }).ok).toBe(true);
  });

  test('Guest rail cannot hijack Host signaled rail or wipe Host signals', () => {
    const { g, guest } = makeCompetitiveGame(902);
    expect(executeCommand(g, 'buildRail', [10, 15, 18, 15], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildSignal', [14, 15], { companyId: null }).ok).toBe(true);

    const tileBefore = g.state.map.tiles[15 * g.state.map.width + 14];
    expect(tileBefore.signal).toBeTruthy();

    // Guest tries to build rail crossing/overlapping Host's signaled tile
    const hijack = executeCommand(g, 'buildRail', [14, 13, 14, 17], { companyId: guest.id });
    expect(hijack.ok).toBe(false);
    expect(hijack.error).toBe(RIVAL_OWNED);

    // Host signal and ownership remain completely intact
    expect(tileBefore.signal).toBeTruthy();
    expect(tileOwnerId(tileBefore)).toBe(null);
  });

  test('Rail pathfinder skips rival-owned rail tiles', () => {
    const { g, guest } = makeCompetitiveGame(903);
    // Host builds rail from (10,10) to (16,10)
    expect(executeCommand(g, 'buildRail', [10, 10, 16, 10], { companyId: null }).ok).toBe(true);

    const hostTrain = { id: 1, ownerId: null };
    const guestTrain = { id: 2, ownerId: guest.id };

    const hostPath = findPath(g.state.map, { x: 10, y: 10 }, [{ x: 16, y: 10 }], 'rail', { vehicle: hostTrain });
    expect(hostPath).not.toBeNull();
    expect(hostPath.length).toBe(7);

    const guestPath = findPath(g.state.map, { x: 10, y: 10 }, [{ x: 16, y: 10 }], 'rail', { vehicle: guestTrain });
    expect(guestPath).toBeNull();
  });

  test('isHumanOwner identifies Host and human rivals only', () => {
    const { g, guest } = makeCompetitiveGame(904);
    expect(isHumanOwner(g.state, null)).toBe(true);
    expect(isHumanOwner(g.state, guest.id)).toBe(true);
    g.state.rivals.push({ id: 999, name: 'AI Bot', isHuman: false });
    expect(isHumanOwner(g.state, 999)).toBe(false);
  });
});

describe('Wave 9 Track B — Per-Company Tech Trees, 1x/Day Pacing & Electric Rail', () => {
  test('RESEARCH_CYCLE_TICKS equals TICKS_PER_DAY (96) and electric_rail is Tier 2 smart_traffic_control', () => {
    expect(RESEARCH_CYCLE_TICKS).toBe(TICKS_PER_DAY);
    expect(RESEARCH_CYCLE_TICKS).toBe(96);

    expect(getTransportTechRequirement('electric_rail')?.id).toBe('smart_traffic_control');
    expect(getTransportTechRequirement('eng_volt')?.id).toBe('smart_traffic_control');
    // Monorail, High-Speed Rail, and Major Airports stay on semiconductors
    expect(getTransportTechRequirement('monorail')?.id).toBe('semiconductors');
    expect(getTransportTechRequirement('high_speed_rail')?.id).toBe('semiconductors');
    expect(getTransportTechRequirement('airport_major')?.id).toBe('semiconductors');
  });

  test('School bootstrap trap fixed: unpowered/dry school keeps +1.0 baseline town RP floor', () => {
    const g = flatGame(905);
    setSetting(g.state, 'techTreeGating', true);
    setSetting(g.state, 'powerGrid', true);
    g.state.powerGrid = { networks: [], byBuilding: {} };
    g.state.cityBuildings = [{ id: 1, buildingId: 'school', stage: 3, originX: 10, originY: 10 }];
    g.state.tick = RESEARCH_CYCLE_TICKS;

    const res = tickResearch(g.state);
    expect(res.ticked).toBe(true);
    expect(res.dailyRp).toBe(1);
    expect(res.paused).toBe(true);
  });

  test('Competitive mode: Host and Guest have independent Tech Trees & Ages; Co-op shares state.research', () => {
    const { g, guest } = makeCompetitiveGame(906);
    setSetting(g.state, 'techDrivenAges', true);

    // Initially both Host and Guest are Age I (index 0)
    expect(g.getCurrentAge(null).index).toBe(0);
    expect(g.getCurrentAge(guest.id).index).toBe(0);

    // Host researches industrial_metallurgy (Tier 1 -> Age II, index 1)
    // Wave 24 commandBus strips untrusted { free: true } options; fund Host RP directly
    g.state.research = g.state.research || { points: 0, unlocked: [], activeTechId: null };
    g.state.research.points = 100;
    const hostUnlock = executeCommand(g, 'unlockTech', ['industrial_metallurgy'], { companyId: null });
    expect(hostUnlock.ok).toBe(true);

    expect(isTechUnlocked(g.state, 'industrial_metallurgy', null)).toBe(true);
    expect(isTechUnlocked(g.state, 'industrial_metallurgy', guest.id)).toBe(false);
    expect(g.getCurrentAge(null).index).toBe(1);
    expect(g.getCurrentAge(guest.id).index).toBe(0);

    // Guest selects and researches mechanized_farming independently
    const guestSel = executeCommand(g, 'selectResearch', ['mechanized_farming'], { companyId: guest.id });
    expect(guestSel.ok).toBe(true);
    expect(g.getResearchSnapshot(guest.id).activeTechId).toBe('mechanized_farming');
    expect(g.getResearchSnapshot(null).activeTechId).toBeNull();

    // Ticking research advances both Host and Guest independently
    const checksumBefore = stateChecksum(g.state);
    g.state.tick = RESEARCH_CYCLE_TICKS;
    tickResearch(g.state);
    expect(g.getResearchSnapshot(guest.id).points).toBeGreaterThan(0);
    expect(g.getResearchSnapshot(null).points).toBeGreaterThan(0);
    expect(stateChecksum(g.state)).not.toBe(checksumBefore);

    // Co-op mode (companyId = null) shares state.research
    const coopSel = executeCommand(g, 'selectResearch', ['urban_planning'], { companyId: null });
    expect(coopSel.ok).toBe(true);
    expect(g.state.research.activeTechId).toBe('urban_planning');
    expect(g.getResearchSnapshot().activeTechId).toBe('urban_planning');
  });
});

describe('Wave 9 Track B — Starter Construction Office, Customs & Budget Parity', () => {
  test('First construction_office spawns equipped with starter machinery [excavator, crane]', () => {
    const g = flatGame(907);
    g.state.company.money = 1_000_000;
    clearRect(g, 8, 8, 22, 22);
    expect(g.buildRoad(10, 10, 16, 10).ok).toBe(true);
    const placed = g.placeCityBuilding('construction_office', 12, 11, 0, { staged: true });
    expect(placed.ok).toBe(true);
    expect(placed.building.stage).toBe(3);

    const offices = g.state.construction?.offices || [];
    expect(offices.length).toBe(1);
    const vehicleTypes = offices[0].vehicles.map((v) => v.vehicleType);
    expect(vehicleTypes).toEqual(['excavator', 'crane']);
  });

  test('Guest customs exports credit Guest company, not Host', () => {
    const { g, guest } = makeCompetitiveGame(908);
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'customs', true);

    const hostBefore = g.state.company.money;
    const guestBefore = guest.money;

    // Direct settleVehicleExport with guest.id
    const exp = settleVehicleExport(g.state, 'COAL', 20, null, guest.id);
    expect(exp.ok).toBe(true);
    expect(exp.local).toBeGreaterThan(0);
    expect(guest.money).toBe(guestBefore + exp.local);
    expect(g.state.company.money).toBe(hostBefore);

    // End-to-end via orders.unload() at a border customs station
    const house = ensureBorderCustomsHouse(g.state);
    expect(house).toBeTruthy();
    const guestStation = {
      id: 999,
      x: house.originX,
      y: house.originY,
      ownerId: guest.id,
      isCustoms: true,
      tiles: [{ x: house.originX, y: house.originY, kind: 'truck' }],
      accepts: {},
      cargo: {},
      arrived: {},
    };
    const guestTruck = {
      id: 500,
      kind: 'road',
      modelId: 'trk_coal',
      ownerId: guest.id,
      cargoId: 'COAL',
      capacity: 40,
      load: { amount: 25, sourceX: 30, sourceY: 30, sinceTick: 0, fromStationId: 1 },
      orders: [{ stationId: 999 }],
      orderIndex: 0,
      profitThisYear: 0,
    };
    const hostMid = g.state.company.money;
    const guestMid = guest.money;
    const hardMid = g.state.customs.hardCurrency;
    const guestHardMid = guest.hardCurrency || 0;
    const paid = unload(g.ctx, guestTruck, guestStation);
    const expectedLocal = Math.round(paid * EXPORT_LOCAL_SHARE);
    const expectedHard = paid - expectedLocal;
    expect(paid).toBeGreaterThan(0);
    expect(guest.money).toBe(guestMid + expectedLocal);
    // Wave 23: non-host MP hard currency credits guest.hardCurrency, never host's state.customs.hardCurrency
    expect(g.state.customs.hardCurrency).toBe(hardMid);
    expect(guest.hardCurrency).toBe(guestHardMid + expectedHard);
    expect(g.state.company.money).toBe(hostMid);
  });

  test('State budget wages/utilities are scoped per company and human rivals are never silently wound up', () => {
    const { g, guest } = makeCompetitiveGame(909);
    setSetting(g.state, 'stateBudget', true);
    expect(executeCommand(g, 'buildRoad', [10, 10, 20, 10], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildRoad', [10, 20, 20, 20], { companyId: guest.id }).ok).toBe(true);

    expect(executeCommand(g, 'placeCityBuilding', ['coal_power_plant', 12, 11, 0], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'placeCityBuilding', ['coal_power_plant', 12, 21, 0], { companyId: guest.id }).ok).toBe(true);

    const hostWages = budgetWages(g.state, null);
    const guestWages = budgetWages(g.state, guest.id);
    expect(hostWages).toBeGreaterThan(0);
    expect(guestWages).toBe(hostWages);
    expect(budgetUtilities(g.state, null)).toBeGreaterThan(0);
    expect(budgetUtilities(g.state, guest.id)).toBe(budgetUtilities(g.state, null));

    // Human rival with deeply negative value over 15 months must NOT get takeoverOffer or bankrupt windUp
    guest.money = -500_000;
    guest.negValueMonths = 15;
    updateMonthly(g);
    expect(guest.bankrupt).toBeFalsy();
    expect(guest.takeoverOffer).toBeUndefined();
  });
});
