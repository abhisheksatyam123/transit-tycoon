/**
 * Wave 12 Track 12A — Manual Town Evolution Until Information Age &
 * Player-Placed Residential Population Sync.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  DEFAULT_SETTINGS,
  REPUBLIC_MODE_SETTINGS,
  REALISTIC_REPUBLIC_SETTINGS,
  getSetting,
} from '../js/simulation/settings.js';
import {
  AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX,
  AUTO_TOWN_EVOLUTION_NATION_ERA_INDEX,
  isTownAutoEvolutionBlocked,
  getCurrentTechAge,
} from '../js/simulation/techTree.js';
import { actionList, doTownAction } from '../js/simulation/townAuthority.js';
import { tickZoning } from '../js/simulation/zoning.js';
import {
  placeCityBuilding,
  tickCityBuildingConstruction,
  demolishCityBuilding,
} from '../js/simulation/cityBuildings.js';
import { NATION_ERAS } from '../js/config/nationEras.js';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';

/** Snapshot of every town's houses (coords + level) and total town-owned road tiles on the map. */
function snapshotTownWorld(state) {
  const { map } = state;
  let townRoadCount = 0;
  for (let i = 0; i < map.tiles.length; i++) {
    const t = map.tiles[i];
    if (t && t.road && t.owner === 'town') townRoadCount++;
  }
  const towns = state.towns.map((town) => ({
    id: town.id,
    houseCount: town.houses.length,
    houses: town.houses.map((h) => {
      const t = map.tiles[h.y * map.width + h.x];
      return { x: h.x, y: h.y, level: t?.building?.level ?? 0 };
    }),
  }));
  return { townRoadCount, towns };
}

/** Find a flat road-adjacent `w x h` free grass block near a town (or anywhere on the map). */
function findRoadAdjacentSpot(state, w, h, nearTown = null) {
  const { map } = state;
  const cx = nearTown ? nearTown.x : Math.floor(map.width / 2);
  const cy = nearTown ? nearTown.y : Math.floor(map.height / 2);
  let best = null;
  let bestDist = Infinity;

  for (let y = 2; y < map.height - h - 2; y++) {
    for (let x = 2; x < map.width - w - 2; x++) {
      let ok = true;
      let minH = Infinity;
      let maxH = -Infinity;
      let roadAdj = false;
      for (let dy = 0; dy < h && ok; dy++) {
        for (let dx = 0; dx < w && ok; dx++) {
          const t = map.tiles[(y + dy) * map.width + (x + dx)];
          if (!t || t.terrain === 'water' || t.road || t.rail || t.building || t.object) {
            ok = false;
            break;
          }
          if (t.height < minH) minH = t.height;
          if (t.height > maxH) maxH = t.height;
          const nbs = [
            [x + dx + 1, y + dy],
            [x + dx - 1, y + dy],
            [x + dx, y + dy + 1],
            [x + dx, y + dy - 1],
          ];
          for (const [nx, ny] of nbs) {
            const nt = map.tiles[ny * map.width + nx];
            if (nt && nt.road) roadAdj = true;
          }
        }
      }
      if (!ok || !roadAdj || maxH - minH > 1) continue;
      const d = Math.abs(x - cx) + Math.abs(y - cy);
      if (d < bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
  }
  return best;
}

describe('Wave 12 Track 12A — Manual Town Evolution & Residential Population Sync', () => {
  test('1. Classic Mode defaults leave manualTownEvolutionUntilInfoAge off and unblocked; Republic presets enable it', () => {
    expect(DEFAULT_SETTINGS.manualTownEvolutionUntilInfoAge).toBe(false);
    expect(AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX).toBe(4);
    expect(AUTO_TOWN_EVOLUTION_NATION_ERA_INDEX).toBe(5);

    const classic = Game.create({ seed: 11, width: 48, height: 48, townCount: 2, industryCount: 2 });
    expect(getSetting(classic.state, 'manualTownEvolutionUntilInfoAge')).toBe(false);
    expect(isTownAutoEvolutionBlocked(classic.state)).toBe(false);

    expect(REPUBLIC_MODE_SETTINGS.manualTownEvolutionUntilInfoAge).toBe(true);
    expect(REPUBLIC_MODE_SETTINGS.townGrowthRate).toBe('normal');
    expect(REPUBLIC_MODE_SETTINGS.placeHouses).toBe(true);

    expect(REALISTIC_REPUBLIC_SETTINGS.manualTownEvolutionUntilInfoAge).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.townGrowthRate).toBe('normal');
    expect(REALISTIC_REPUBLIC_SETTINGS.placeHouses).toBe(true);
  });

  test('2. Pre-Info Age lock (Ages I-IV): 120 days veryfast produces 0 town growth, 0 zoning dev, and blocks fund action', () => {
    const game = Game.create({
      seed: 42,
      width: 48,
      height: 48,
      townCount: 2,
      industryCount: 2,
      settings: {
        manualTownEvolutionUntilInfoAge: true,
        techDrivenAges: true,
        townGrowthRate: 'veryfast',
        placeHouses: true,
        allowTownRoads: true,
        fundBuildings: true,
      },
    });

    // Advance up to Age IV (Tier 3) — still below Age V (index 4)
    game.unlockTech('industrial_metallurgy', { free: true }); // Tier 1 -> Age II (1)
    expect(getCurrentTechAge(game.state).index).toBe(1);
    expect(isTownAutoEvolutionBlocked(game.state)).toBe(true);

    game.unlockTech('bauxite_refining', { free: true }); // Tier 2 -> Age III (2)
    expect(getCurrentTechAge(game.state).index).toBe(2);
    expect(isTownAutoEvolutionBlocked(game.state)).toBe(true);

    game.unlockTech('semiconductors', { free: true }); // Tier 3 -> Age IV (3)
    expect(getCurrentTechAge(game.state).index).toBe(3);
    expect(isTownAutoEvolutionBlocked(game.state)).toBe(true);

    // Town authority 'fund' action must be disabled and rejected with clear reason
    const town = game.state.towns[0];
    const actions = actionList(game.state, town);
    const fundEntry = actions.find((a) => a.id === 'fund');
    expect(fundEntry).toBeTruthy();
    expect(fundEntry.enabled).toBe(false);
    expect(fundEntry.ok).toBe(false);
    expect(fundEntry.detail).toBe('Unlocks at Information Age');

    const fundRes = doTownAction(game.ctx, town.id, 'fund');
    expect(fundRes.ok).toBe(false);
    expect(fundRes.error).toBe('Unlocks at Information Age');

    // Paint a residential zone adjacent to a road
    const spot = findRoadAdjacentSpot(game.state, 2, 2, town) || findRoadAdjacentSpot(game.state, 1, 1, town);
    expect(spot).toBeTruthy();
    const paintRes = game.paintZoneRect(spot.x, spot.y, spot.x + 1, spot.y + 1, 'R');
    expect(paintRes.ok).toBe(true);
    expect(paintRes.painted).toBeGreaterThan(0);

    // Direct tickZoning call at a multiple of 48 ticks develops 0 buildings
    game.state.tick = 48;
    const zRes = tickZoning(game.state);
    expect(zRes).toEqual({ developed: 0, buildings: [] });

    // Run 120 full days at veryfast growth rate -> ZERO new town houses, ZERO new town roads, ZERO upgrades
    const before = snapshotTownWorld(game.state);
    game.stepDays(120);
    const after = snapshotTownWorld(game.state);

    expect(after.townRoadCount).toBe(before.townRoadCount);
    expect(after.towns).toEqual(before.towns);
    expect(game.state.cityBuildings || []).toHaveLength(0);
  });

  test('3. Unlock at Age V (index >= 4): emits autoTownEvolutionUnlocked, adds news, and resumes auto growth', () => {
    const game = Game.create({
      seed: 77,
      width: 48,
      height: 48,
      townCount: 2,
      industryCount: 2,
      settings: {
        manualTownEvolutionUntilInfoAge: true,
        techDrivenAges: true,
        townGrowthRate: 'veryfast',
        placeHouses: true,
        allowTownRoads: true,
        fundBuildings: true,
      },
    });

    const ageUpEvents = [];
    game.on('ageUp', (payload) => ageUpEvents.push(payload));

    // Advance to Age IV first: ageUp should NOT carry autoTownEvolutionUnlocked
    game.unlockTech('semiconductors', { free: true });
    expect(ageUpEvents).toHaveLength(1);
    expect(ageUpEvents[0].age.index).toBe(3);
    expect(ageUpEvents[0].autoTownEvolutionUnlocked).toBeUndefined();
    expect(isTownAutoEvolutionBlocked(game.state)).toBe(true);

    // Unlock Tier 4 tech -> crosses into Age V (index 4)
    game.unlockTech('automation_robotics', { free: true });
    expect(getCurrentTechAge(game.state).index).toBe(4);
    expect(isTownAutoEvolutionBlocked(game.state)).toBe(false);

    expect(ageUpEvents).toHaveLength(2);
    expect(ageUpEvents[1].prevAge.index).toBe(3);
    expect(ageUpEvents[1].age.index).toBe(4);
    expect(ageUpEvents[1].autoTownEvolutionUnlocked).toBe(true);

    const hasUnlockNews = game.state.news.some(
      (n) => typeof n.text === 'string' && n.text.includes('Automatic town evolution is now unlocked!')
    );
    expect(hasUnlockNews).toBe(true);

    // Town authority 'fund' is now enabled
    const town = game.state.towns[0];
    const fundEntry = actionList(game.state, town).find((a) => a.id === 'fund');
    expect(fundEntry.enabled).toBe(true);
    expect(fundEntry.ok).toBe(true);

    // Automatic town growth resumes
    const before = snapshotTownWorld(game.state);
    const totalHousesBefore = before.towns.reduce((s, t) => s + t.houseCount, 0);
    const totalLevelsBefore = before.towns.reduce(
      (s, t) => s + t.houses.reduce((hs, h) => hs + h.level, 0),
      0
    );

    game.stepDays(120);

    const after = snapshotTownWorld(game.state);
    const totalHousesAfter = after.towns.reduce((s, t) => s + t.houseCount, 0);
    const totalLevelsAfter = after.towns.reduce(
      (s, t) => s + t.houses.reduce((hs, h) => hs + h.level, 0),
      0
    );
    const grew =
      totalHousesAfter > totalHousesBefore ||
      totalLevelsAfter > totalLevelsBefore ||
      after.townRoadCount > before.townRoadCount;
    expect(grew).toBe(true);
  });

  test('4. Nation Mode lock (Eras 0-4) & unlock (information_age, index 5)', () => {
    const game = Game.create({
      seed: 99,
      width: 48,
      height: 48,
      townCount: 2,
      industryCount: 2,
      settings: {
        manualTownEvolutionUntilInfoAge: true,
      },
    });
    game.startNationMode({ frontier: false, seed: 99 });

    // Eras 0..4 must all be blocked
    for (let i = 0; i < AUTO_TOWN_EVOLUTION_NATION_ERA_INDEX; i++) {
      game.state.nation.era = NATION_ERAS[i].id;
      expect(isTownAutoEvolutionBlocked(game.state)).toBe(true);
    }

    // Era 5 (information_age) unlocks automatic town evolution
    game.state.nation.era = 'information_age';
    expect(isTownAutoEvolutionBlocked(game.state)).toBe(false);

    // Also verify when signaled solely via state.settings.nationMode
    const syntheticState = {
      settings: { manualTownEvolutionUntilInfoAge: true, nationMode: true },
      nation: { era: 'modern_industrial' },
    };
    expect(isTownAutoEvolutionBlocked(syntheticState)).toBe(true);
    syntheticState.nation.era = 'information_age';
    expect(isTownAutoEvolutionBlocked(syntheticState)).toBe(false);
  });

  test('5. Player-placed residential cityBuildings (cottage, midrise_apts) sync nearest town population on completion and demolition', () => {
    const game = Game.create({
      seed: 123,
      width: 48,
      height: 48,
      townCount: 2,
      industryCount: 2,
      settings: {
        manualTownEvolutionUntilInfoAge: true,
        techDrivenAges: true,
      },
    });

    const town = game.state.towns[0];
    const basePop = town.population;

    // 5a. Instant placement of cottage (stage === 3) immediately increases town.population
    const cottageSpot = findRoadAdjacentSpot(game.state, 1, 1, town);
    expect(cottageSpot).toBeTruthy();
    const resCottage = placeCityBuilding(game.state, game.state.company, 'cottage', cottageSpot.x, cottageSpot.y, 0, {
      free: true,
      staged: false,
    });
    expect(resCottage.ok).toBe(true);
    expect(resCottage.building.stage).toBe(3);
    expect(town.population).toBe(basePop + CITY_BUILDING_BY_ID.cottage.pop);

    // 5b. Staged placement of midrise_apts (stage === 0) does NOT increase population until completion
    const aptSpot = findRoadAdjacentSpot(game.state, 2, 1, town);
    expect(aptSpot).toBeTruthy();
    const resApt = placeCityBuilding(game.state, game.state.company, 'midrise_apts', aptSpot.x, aptSpot.y, 0, {
      free: true,
      staged: true,
    });
    expect(resApt.ok).toBe(true);
    expect(resApt.building.stage).toBe(0);
    expect(town.population).toBe(basePop + CITY_BUILDING_BY_ID.cottage.pop);

    // Advance construction until midrise_apts completes (stage === 3)
    let safety = 0;
    while (resApt.building.stage < 3 && safety < 200) {
      tickCityBuildingConstruction(game.state);
      safety++;
    }
    expect(resApt.building.stage).toBe(3);
    expect(town.population).toBe(
      basePop + CITY_BUILDING_BY_ID.cottage.pop + CITY_BUILDING_BY_ID.midrise_apts.pop
    );

    // 5c. Demolish midrise_apts -> town.population drops by midrise_apts.pop
    const demApt = demolishCityBuilding(game.state, game.state.company, aptSpot.x, aptSpot.y);
    expect(demApt.ok).toBe(true);
    expect(town.population).toBe(basePop + CITY_BUILDING_BY_ID.cottage.pop);

    // 5d. Demolish cottage -> town.population returns to basePop
    const demCottage = demolishCityBuilding(game.state, game.state.company, cottageSpot.x, cottageSpot.y);
    expect(demCottage.ok).toBe(true);
    expect(town.population).toBe(basePop);
  });

  test('6. Save/load round-trip preserves manualTownEvolutionUntilInfoAge and lock state', () => {
    const game = Game.create({
      seed: 55,
      width: 48,
      height: 48,
      townCount: 2,
      industryCount: 2,
      settings: {
        manualTownEvolutionUntilInfoAge: true,
        techDrivenAges: true,
      },
    });
    expect(isTownAutoEvolutionBlocked(game.state)).toBe(true);

    // Round-trip while still locked
    const savedLocked = game.serialize();
    const loadedLocked = Game.deserialize(savedLocked);
    expect(getSetting(loadedLocked.state, 'manualTownEvolutionUntilInfoAge')).toBe(true);
    expect(isTownAutoEvolutionBlocked(loadedLocked.state)).toBe(true);

    // Unlock Age V, then round-trip again
    loadedLocked.unlockTech('green_metropolis', { free: true });
    expect(isTownAutoEvolutionBlocked(loadedLocked.state)).toBe(false);

    const savedUnlocked = loadedLocked.serialize();
    const loadedUnlocked = Game.deserialize(savedUnlocked);
    expect(getSetting(loadedUnlocked.state, 'manualTownEvolutionUntilInfoAge')).toBe(true);
    expect(isTownAutoEvolutionBlocked(loadedUnlocked.state)).toBe(false);
  });
});
