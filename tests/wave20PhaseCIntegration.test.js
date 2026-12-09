/**
 * Wave 20 Gate C0 — Phase C End-to-End Integration Test Suite.
 * Verifies frozen Phase C contracts wired across settings, settingsGroups, cityBuildings,
 * Game.create Story Scenario defaults, Game commands, commandBus allowlist, and UI tools.
 */
import { describe, test, expect } from 'bun:test';
import {
  DEFAULT_SETTINGS,
  REPUBLIC_MODE_SETTINGS,
  REALISTIC_REPUBLIC_SETTINGS,
  getSetting,
} from '../js/simulation/settings.js';
import { SETTING_META } from '../js/ui/settingsGroups.js';
import {
  CITY_BUILDINGS,
  CITY_BUILDING_BY_ID,
  CITY_BUILDINGS_BY_CATEGORY,
} from '../js/config/cityBuildings.js';
import {
  placeCityBuilding,
  tickCityBuildingConstruction,
} from '../js/simulation/cityBuildings.js';
import { Game } from '../js/simulation/game.js';
import {
  COMMAND_ALLOWLIST,
  COMMAND_OPTS_INDEX,
  executeCommand,
} from '../js/simulation/commandBus.js';
import { createTools } from '../js/ui/tools/index.js';
import { serviceRadiusForBuilding } from '../js/ui/tools/cityBuilding.js';

describe('Wave 20 Gate C0 — Catalog, Settings & UI Tools Wiring', () => {
  test('CITY_BUILDINGS includes heat_exchanger and rail_construction_office with expected specs', () => {
    const hx = CITY_BUILDING_BY_ID.heat_exchanger;
    const rco = CITY_BUILDING_BY_ID.rail_construction_office;

    expect(hx).toBeDefined();
    expect(hx.category).toBe('utilities');
    expect(hx.w).toBe(1);
    expect(hx.h).toBe(1);
    expect(hx.pollutionDelta).toBe(0);
    expect(hx.heatingNode).toBe('exchanger');
    expect(hx.heatingServiceRadius).toBe(12);
    expect(CITY_BUILDINGS.some((b) => b.id === 'heat_exchanger')).toBe(true);
    expect(CITY_BUILDINGS_BY_CATEGORY.utilities.some((b) => b.id === 'heat_exchanger')).toBe(true);

    expect(rco).toBeDefined();
    expect(rco.category).toBe('industrial');
    expect(rco.w).toBe(3);
    expect(rco.h).toBe(2);
    expect(rco.railRange).toBe(48);
    expect(CITY_BUILDINGS.some((b) => b.id === 'rail_construction_office')).toBe(true);
    expect(CITY_BUILDINGS_BY_CATEGORY.industrial.some((b) => b.id === 'rail_construction_office')).toBe(true);

    const hxPreview = serviceRadiusForBuilding(hx);
    const rcoPreview = serviceRadiusForBuilding(rco);
    expect(hxPreview && hxPreview.radius).toBe(12);
    expect(rcoPreview && rcoPreview.radius).toBe(48);
  });

  test('DEFAULT_SETTINGS, presets, and SETTING_META include all 3 Phase C flags', () => {
    const flags = ['physicalUtilityCorridors', 'factoryConduits', 'railConstructionOffice'];
    for (const key of flags) {
      expect(DEFAULT_SETTINGS[key]).toBe(false);
      expect(REALISTIC_REPUBLIC_SETTINGS[key]).toBe(true);
      const meta = SETTING_META.find((m) => m.key === key);
      expect(meta).toBeDefined();
      expect(meta.type).toBe('check');
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.help.length).toBeGreaterThan(0);
    }
    expect(REPUBLIC_MODE_SETTINGS.factoryConduits).toBe(true);
  });

  test('createTools registers utility_link and conduit tools', () => {
    const mockApp = {
      game: null,
      renderer: { overlay: {} },
      ui: { updateHint() {} },
      toast() {},
      exec() {},
    };
    const tools = createTools(mockApp);
    expect(tools.utility_link).toBeDefined();
    expect(tools.utility_link.id).toBe('utility_link');
    expect(tools.conduit).toBeDefined();
    expect(tools.conduit.id).toBe('conduit');
  });
});

describe('Wave 20 Gate C0 — Story Scenario Game.create Defaults Merge', () => {
  test('Story Scenarios apply authored defaults and set state.scenario while allowing explicit overrides', () => {
    const iron = Game.create({ scenario: 'iron_valley_1960' });
    expect(iron.state.scenario).toBe('iron_valley_1960');
    expect(iron.state.date.year).toBe(1960);
    expect(iron.state.seed).toBe(1960);
    expect(iron.state.map.width).toBe(96);
    expect(iron.state.map.height).toBe(96);
    expect(getSetting(iron.state, 'republicMode')).toBe(true);
    expect(getSetting(iron.state, 'factoryConduits')).toBe(true);
    expect(iron.state.mapgen && iron.state.mapgen.terrain).toBe('hilly');

    const krasny = Game.create({ scenario: 'krasny_frostline' });
    expect(krasny.state.scenario).toBe('krasny_frostline');
    expect(krasny.state.date.year).toBe(1965);
    expect(krasny.state.seed).toBe(1965);
    expect(krasny.state.mapgen && krasny.state.mapgen.climate).toBe('arctic');
    expect(getSetting(krasny.state, 'physicalUtilityCorridors')).toBe(true);
    expect(getSetting(krasny.state, 'factoryConduits')).toBe(true);
    expect(getSetting(krasny.state, 'railConstructionOffice')).toBe(true);

    const delta = Game.create({ scenario: 'delta_free_port' });
    expect(delta.state.scenario).toBe('delta_free_port');
    expect(delta.state.date.year).toBe(1975);
    expect(delta.state.seed).toBe(1975);
    expect(delta.state.map.width).toBe(128);
    expect(delta.state.map.height).toBe(128);
    expect(getSetting(delta.state, 'techDrivenAges')).toBe(true);
    expect(delta.state.objective && delta.state.objective.type).toBe('companyValue');

    const frontier = Game.create({ scenario: 'frontier_dawn' });
    expect(frontier.state.scenario).toBe('frontier_dawn');
    expect(frontier.state.date.year).toBe(1950);
    expect(frontier.state.seed).toBe(1001);
    expect(frontier.state.nation).toBeDefined();

    // Explicit opts override scenario defaults
    const overridden = Game.create({
      scenario: 'iron_valley_1960',
      seed: 4242,
      startYear: 1972,
      settings: { factoryConduits: false },
    });
    expect(overridden.state.scenario).toBe('iron_valley_1960');
    expect(overridden.state.seed).toBe(4242);
    expect(overridden.state.date.year).toBe(1972);
    expect(getSetting(overridden.state, 'republicMode')).toBe(true);
    expect(getSetting(overridden.state, 'factoryConduits')).toBe(false);

    // Classic Mode untouched
    const classic = Game.create({ seed: 1 });
    expect(classic.state.scenario).toBeUndefined();
    expect(getSetting(classic.state, 'physicalUtilityCorridors')).toBe(false);
    expect(getSetting(classic.state, 'factoryConduits')).toBe(false);
    expect(getSetting(classic.state, 'railConstructionOffice')).toBe(false);
  });
});

describe('Wave 20 Gate C0 — Game Commands, CommandBus & RCO Auto-Registration', () => {
  function makeFlatGame() {
    const game = Game.create({ seed: 77, width: 32, height: 32, editor: true, emptyFlat: true });
    delete game.state.editor;
    game.state.company.money = 500000;
    for (let x = 2; x <= 20; x++) {
      game.state.map.tiles[10 * 32 + x].road = 15;
    }
    return game;
  }

  test('all 6 Phase C commands are allowlisted in commandBus and execute end-to-end', () => {
    const cmds = [
      'placeUtilityLink',
      'removeUtilityLink',
      'placeFactoryConduit',
      'removeFactoryConduit',
      'registerRailConstructionOffice',
      'assignTracklayerToOffice',
    ];
    for (const c of cmds) {
      expect(COMMAND_ALLOWLIST.has(c)).toBe(true);
      expect(c in COMMAND_OPTS_INDEX).toBe(true);
    }

    const game = makeFlatGame();

    // 1. Utility link place + remove via Game and commandBus
    const uPlace = executeCommand(game, 'placeUtilityLink', ['power_line', 4, 4, 8, 4]);
    expect(uPlace.ok).toBe(true);
    expect(game.state.utilityLinks.links.length).toBe(1);

    const uRem = executeCommand(game, 'removeUtilityLink', [6, 4, 'power_line']);
    expect(uRem.ok).toBe(true);
    expect(game.state.utilityLinks.links.length).toBe(0);

    // 2. Factory conduit place + remove via Game and commandBus
    const src = placeCityBuilding(game.state, game.state.company, 'coal_mine', 4, 11, 0, { ignoreDeposits: true });
    const dst = placeCityBuilding(game.state, game.state.company, 'coal_power_plant', 8, 11, 0);
    expect(src.ok).toBe(true);
    expect(dst.ok).toBe(true);

    const cPlace = executeCommand(game, 'placeFactoryConduit', ['conveyor', src.id, dst.id]);
    expect(cPlace.ok).toBe(true);
    expect(game.state.factoryConduits.links.length).toBe(1);

    const cRem = executeCommand(game, 'removeFactoryConduit', [cPlace.link.id]);
    expect(cRem.ok).toBe(true);
    expect(game.state.factoryConduits.links.length).toBe(0);

    // 3. RCO instant placement auto-registers, duplicate registration is idempotent, tracklayer assigns via commandBus
    const rcoInstant = placeCityBuilding(game.state, game.state.company, 'rail_construction_office', 12, 11, 0);
    expect(rcoInstant.ok).toBe(true);
    expect(game.state.construction.railOffices.length).toBe(1);
    const officeId = game.state.construction.railOffices[0].id;

    // Explicit re-registration by building ID does not duplicate
    const rcoDup = executeCommand(game, 'registerRailConstructionOffice', [rcoInstant.id]);
    expect(rcoDup.ok).toBe(true);
    expect(rcoDup.alreadyRegistered).toBe(true);
    expect(game.state.construction.railOffices.length).toBe(1);

    // Assign tracklayer via commandBus
    const tl = executeCommand(game, 'assignTracklayerToOffice', [officeId, 'tracklayer_edk']);
    expect(tl.ok).toBe(true);
    expect(game.state.construction.tracklayers.length).toBe(1);
    expect(tl.unit.vehicleType).toBe('tracklayer_edk');

    // 4. Staged RCO registers only when reaching stage === 3
    const rcoStaged = placeCityBuilding(game.state, game.state.company, 'rail_construction_office', 16, 11, 0, { staged: true });
    expect(rcoStaged.ok).toBe(true);
    expect(rcoStaged.building.stage).toBe(0);
    expect(game.state.construction.railOffices.length).toBe(1);

    for (let i = 0; i < 80; i++) {
      tickCityBuildingConstruction(game.state);
      if (rcoStaged.building.stage === 3) break;
    }
    expect(rcoStaged.building.stage).toBe(3);
    expect(game.state.construction.railOffices.length).toBe(2);
  });
});
