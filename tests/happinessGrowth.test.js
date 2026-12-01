/** Happiness -> town growth feedback (happinessGrowth.js) and the City play style preset. */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { DEFAULT_SETTINGS, CITY_MODE_SETTINGS, getSetting } from '../js/simulation/settings.js';
import { happinessGrowthBonus, happyBuildSpeed, applyHappinessGrowth, MAX_HAPPY_BUILD_SPEED } from '../js/simulation/happinessGrowth.js';

/** Place `ids` as close as possible to the town centre; returns how many were placed. */
function placeNear(g, town, ids) {
  let n = 0;
  for (const id of ids) {
    let done = false;
    for (let r = 2; r < 12 && !done; r++) for (let dy = -r; dy <= r && !done; dy++) for (let dx = -r; dx <= r && !done; dx++) {
      const res = g.placeCityBuilding(id, town.x + dx, town.y + dy, 0);
      if (res && res.ok) { n++; done = true; }
    }
  }
  return n;
}

describe('happinessGrowth', () => {
  test('default off; the City preset turns it on with the other city systems', () => {
    expect(DEFAULT_SETTINGS.happinessGrowth).toBe(false);
    expect(CITY_MODE_SETTINGS.happinessGrowth).toBe(true);
    for (const k of Object.keys(CITY_MODE_SETTINGS)) expect(k in DEFAULT_SETTINGS).toBe(true);
  });

  test('bonus steps and clamping', () => {
    expect(happinessGrowthBonus(90)).toBe(2);
    expect(happinessGrowthBonus(80)).toBe(2);
    expect(happinessGrowthBonus(65)).toBe(1);
    expect(happinessGrowthBonus(40)).toBe(1);
    expect(happinessGrowthBonus(39)).toBe(0);
    expect(happinessGrowthBonus(10)).toBe(-1);
    expect(happinessGrowthBonus(22)).toBe(0); // the no-services baseline (about 25-35) is not penalised
    expect(happyBuildSpeed(1, 10)).toBe(1); // unhappy: slower, never below 1
    expect(happyBuildSpeed(3, 9)).toBe(0); // unrest (<10): no new houses
    expect(happyBuildSpeed(3, 0)).toBe(0);
    expect(happyBuildSpeed(4, 95)).toBe(MAX_HAPPY_BUILD_SPEED);
    expect(happyBuildSpeed(2, 65)).toBe(3);
  });

  test('off: no state written', () => {
    const g = Game.create({ seed: 3 });
    expect(applyHappinessGrowth(g.state)).toBe(false);
    for (const t of g.state.towns) expect(t.happiness).toBeUndefined();
  });

  test('on: services near a town raise its happiness and its growth over a year', () => {
    const run = (withServices) => {
      const g = Game.create({ seed: 1, settings: { happinessGrowth: true } });
      expect(getSetting(g.state, 'happinessGrowth')).toBe(true);
      g.state.company.money = 1e6;
      const town = [...g.state.towns].sort((a, b) => b.population - a.population)[0];
      if (withServices) expect(placeNear(g, town, ['clinic', 'school', 'civic_park', 'pocket_park', 'clinic', 'school'])).toBeGreaterThanOrEqual(4);
      const p0 = town.population;
      g.stepDays(365);
      return { happy: town.happiness, grew: town.population - p0 };
    };
    const plain = run(false), served = run(true);
    expect(typeof plain.happy).toBe('number');
    expect(served.happy).toBeGreaterThan(plain.happy + 15);
    expect(served.grew).toBeGreaterThan(plain.grew);
  }, 60000); // two game-years of simulation: slow under a loaded full-suite run

  test('deterministic across save/load', () => {
    const g = Game.create({ seed: 5, settings: { ...CITY_MODE_SETTINGS } });
    g.stepDays(40);
    const copy = Game.deserialize(g.serialize());
    g.stepDays(40); copy.stepDays(40);
    expect(copy.serialize()).toBe(g.serialize());
  });
});

describe('serviceUpkeep', () => {
  test('off by default; on in the City preset; 1% of build price per month for finished civic buildings', async () => {
    const { serviceUpkeep, buildingUpkeep, SERVICE_UPKEEP_PERCENT } = await import('../js/simulation/serviceUpkeep.js');
    expect(DEFAULT_SETTINGS.serviceUpkeep).toBe(false);
    expect(CITY_MODE_SETTINGS.serviceUpkeep).toBe(true);
    const bs = [
      { buildingId: 'clinic', category: 'civic', stage: 3, cost: 10000 },
      { buildingId: 'school', category: 'civic', stage: 1, cost: 14000 }, // unfinished: free
      { buildingId: 'cottage', category: 'residential', stage: 3, cost: 1200 }, // not a service
    ];
    expect(buildingUpkeep(bs[0])).toBe((10000 * SERVICE_UPKEEP_PERCENT) / 100);
    expect(serviceUpkeep({ settings: {}, cityBuildings: bs })).toBe(0);
    expect(serviceUpkeep({ settings: { serviceUpkeep: true }, cityBuildings: bs })).toBe(100);
  });

  test('charged monthly in the ledger as services', () => {
    const g = Game.create({ seed: 2, settings: { serviceUpkeep: true } });
    g.state.company.money = 1e6;
    const town = g.state.towns[0];
    expect(placeNear(g, town, ['clinic'])).toBe(1);
    g.stepDays(65);
    const months = [g.state.company.ledger.current, ...g.state.company.ledger.history];
    expect(months.some((m) => (m.byType || {}).services > 0)).toBe(true);
  }, 60000);
});
