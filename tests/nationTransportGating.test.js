import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  isVehicleUnlocked, isTrackTypeUnlocked, isRoadTypeUnlocked, isBridgeTypeUnlocked,
  isAirportTypeUnlocked, isProgressionGated, getNationTransportTech, isTransportUnlocked,
} from '../js/simulation/techTree.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';

function nationGame() {
  const g = Game.create({ seed: 12, width: 64, height: 64, nationMode: true, frontier: true });
  g.state.company.money = 1e9;
  return g;
}

/** Find a straight 21-tile row that a plain street can be dry-run built on (terrain differs by seed/mode). */
function findLine(g) {
  for (let y = 2; y < 60; y++) {
    for (let x0 = 2; x0 < 40; x0++) {
      if (g.buildRoad(x0, y, x0 + 20, y, { roadType: 'street', dryRun: true }).ok) return { x0, y, x1: x0 + 20 };
    }
  }
  throw new Error('no buildable line');
}

describe('Nation Mode transport gating', () => {
  test('progression gate includes nation mode', () => {
    expect(isProgressionGated(nationGame().state)).toBe(true);
  });

  test('start: avenue/highway/rail/airport/vehicles locked, street allowed', () => {
    const g = nationGame();
    const L = findLine(g);
    const hw = g.buildRoad(L.x0, L.y, L.x1, L.y, { roadType: 'highway', dryRun: true });
    expect(hw.ok).toBe(false);
    expect(hw.error).toMatch(/Requires research/);
    expect(g.buildRoad(L.x0, L.y, L.x1, L.y, { roadType: 'avenue', dryRun: true }).ok).toBe(false);
    expect(g.buildRoad(L.x0, L.y, L.x1, L.y, { roadType: 'street', dryRun: true }).ok).toBe(true);
    expect(g.buildRail(L.x0, L.y, L.x1, L.y, { dryRun: true }).ok).toBe(false);
    expect(g.buildAirport(10, 10, { type: 'international' }).ok).toBe(false);
    expect(isVehicleUnlocked(g.state, 'bus_city')).toBe(false);
    expect(isVehicleUnlocked(g.state, 'eng_puffer')).toBe(false);
    expect(isTrackTypeUnlocked(g.state, 0)).toBe(false);
    expect(isRoadTypeUnlocked(g.state, 'street')).toBe(true);
    expect(isRoadTypeUnlocked(g.state, 'oneway')).toBe(true);
    expect(isRoadTypeUnlocked(g.state, 'highway')).toBe(false);
    expect(isAirportTypeUnlocked(g.state, 'international')).toBe(false);
    expect(isBridgeTypeUnlocked(g.state, 'wooden')).toBe(false);
    expect(isBridgeTypeUnlocked(g.state, 'girder_steel')).toBe(false);
  });

  test('researching techs unlocks the matching transport', () => {
    const g = nationGame();
    const L = findLine(g);
    g.state.nation.unlocked.push('internal_combustion');
    expect(isRoadTypeUnlocked(g.state, 'avenue')).toBe(true);
    expect(isRoadTypeUnlocked(g.state, 'highway')).toBe(false);
    expect(g.buildRoad(L.x0, L.y, L.x1, L.y, { roadType: 'avenue', dryRun: true }).ok).toBe(true);
    expect(isVehicleUnlocked(g.state, 'bus_city')).toBe(true);
    expect(isVehicleUnlocked(g.state, 'trk_mail')).toBe(true);

    g.state.nation.unlocked.push('interstate_highways');
    expect(g.buildRoad(L.x0, L.y, L.x1, L.y, { roadType: 'highway', dryRun: true }).ok).toBe(true);

    g.state.nation.unlocked.push('steam_locomotion');
    expect(isVehicleUnlocked(g.state, 'eng_puffer')).toBe(true);
    expect(isTrackTypeUnlocked(g.state, 0)).toBe(true);
    expect(g.buildRail(L.x0, L.y, L.x1, L.y, { dryRun: true }).ok).toBe(true);

    g.state.nation.unlocked.push('commercial_aviation');
    expect(isAirportTypeUnlocked(g.state, 'international')).toBe(true);

    g.state.nation.unlocked.push('electrification');
    expect(isTrackTypeUnlocked(g.state, 1)).toBe(true);
    expect(isVehicleUnlocked(g.state, 'eng_volt')).toBe(true);
    expect(isVehicleUnlocked(g.state, 'tram_electric')).toBe(true);
    expect(isVehicleUnlocked(g.state, 'tram_horse')).toBe(false);
    g.state.nation.unlocked.push('masonry_roads');
    expect(isVehicleUnlocked(g.state, 'tram_horse')).toBe(true);

    g.state.nation.unlocked.push('bessemer_steel', 'carpentry_timber');
    expect(isBridgeTypeUnlocked(g.state, 'girder_steel')).toBe(true);
    expect(isBridgeTypeUnlocked(g.state, 'wooden')).toBe(true);
    expect(isBridgeTypeUnlocked(g.state, 'tubular_steel_2')).toBe(false);
  });

  test('nation-only and nationTech fields are honoured (no year gating in nation mode)', () => {
    const g = nationGame();
    const fake = { id: 'anim_test', name: 'T', kind: 'truck', introYear: 1, nationOnly: true, nationTech: 'foraging_stone', speed: 1, capacity: 1, cost: 1, running: 1, cargos: ['PASS'] };
    expect(isVehicleUnlocked(g.state, fake)).toBe(true);
    expect(isTransportUnlocked(g.state, fake)).toBe(true);
    const classic = Game.create({ seed: 12, width: 64, height: 64 });
    expect(isVehicleUnlocked(classic.state, fake)).toBe(false);
  });

  test('getNationTransportTech mapping', () => {
    expect(getNationTransportTech('road_highway')).toBe('interstate_highways');
    expect(getNationTransportTech('street')).toBe(null);
    expect(getNationTransportTech('international')).toBe('commercial_aviation');
    expect(getNationTransportTech(MODEL_BY_ID.eng_mono_x2001)).toBe('computing_networks');
    expect(getNationTransportTech(MODEL_BY_ID.eng_maglev_lev1)).toBe('maglev_propulsion');
    expect(getNationTransportTech(MODEL_BY_ID.tram_horse)).toBe('masonry_roads');
    expect(getNationTransportTech(MODEL_BY_ID.ship_panamax)).toBe('coal_mining_steam');
  });
});

describe('classic games unaffected', () => {
  test('no nationMode: highway, rail and bus allowed as before', () => {
    const g = Game.create({ seed: 12, width: 64, height: 64 });
    g.state.company.money = 1e9;
    const L = findLine(g);
    expect(isProgressionGated(g.state)).toBe(false);
    expect(isRoadTypeUnlocked(g.state, 'highway')).toBe(true);
    expect(isTrackTypeUnlocked(g.state, 0)).toBe(true);
    expect(isVehicleUnlocked(g.state, 'bus_city')).toBe(true);
    expect(isVehicleUnlocked(g.state, 'eng_puffer')).toBe(true);
    expect(g.buildRoad(L.x0, L.y, L.x1, L.y, { roadType: 'highway', dryRun: true }).ok).toBe(true);
    expect(g.buildRail(L.x0, L.y, L.x1, L.y, { dryRun: true }).ok).toBe(true);
  });
});
