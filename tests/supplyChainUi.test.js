/**
 * Package 3 (Round 9) tests:
 *  - Verifies all 9 buildings in SUPPLY_AND_RESEARCH_BUILDINGS have valid footprints,
 *    required CITY_BUILDINGS schema fields, unique IDs, and no collisions with CITY_BUILDINGS.
 *  - Verifies openSupplyChainWindow is exported cleanly and registers the Supply Chain & Tech Tree window.
 */
import { test, expect, describe } from 'bun:test';
import { SUPPLY_AND_RESEARCH_BUILDINGS, SUPPLY_BUILDING_BY_ID } from '../js/config/supplyBuildings.js';
import { CITY_BUILDINGS, rotatedFootprint } from '../js/config/cityBuildings.js';
import { openSupplyChainWindow, SUPPLY_CHAIN_TABS } from '../js/ui/windows/supplyChain.js';

const EXPECTED_IDS = [
  'iron_mine',
  'bauxite_mine',
  'coal_mine',
  'steel_mill',
  'aluminum_smelter',
  'concrete_plant',
  'university',
  'research_lab',
  'tech_campus',
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

describe('SUPPLY_AND_RESEARCH_BUILDINGS config', () => {
  test('exports exactly 9 unique buildings matching expected IDs', () => {
    expect(Array.isArray(SUPPLY_AND_RESEARCH_BUILDINGS)).toBe(true);
    expect(SUPPLY_AND_RESEARCH_BUILDINGS.length).toBe(9);

    const ids = SUPPLY_AND_RESEARCH_BUILDINGS.map((b) => b.id);
    expect(new Set(ids).size).toBe(9);
    for (const id of EXPECTED_IDS) {
      expect(ids).toContain(id);
      expect(SUPPLY_BUILDING_BY_ID[id]).toBeDefined();
    }

    // CITY_BUILDINGS spreads these in; each supply id must appear there exactly once (no collision).
    const cityIds = CITY_BUILDINGS.map((b) => b.id);
    for (const id of ids) {
      expect(cityIds.filter((c) => c === id).length).toBe(1);
    }
  });

  test('every building has valid footprint, schema fields, and colors', () => {
    for (const b of SUPPLY_AND_RESEARCH_BUILDINGS) {
      expect(typeof b.id).toBe('string');
      expect(typeof b.name).toBe('string');
      expect(b.name.length).toBeGreaterThan(0);
      expect(['industrial', 'education']).toContain(b.category);

      expect(Number.isInteger(b.w) && b.w >= 1 && b.w <= 4).toBe(true);
      expect(Number.isInteger(b.h) && b.h >= 1 && b.h <= 4).toBe(true);
      expect(typeof b.rotatable).toBe('boolean');

      expect(typeof b.cost).toBe('number');
      expect(b.cost).toBeGreaterThan(0);
      expect(typeof b.pop).toBe('number');
      expect(b.pop).toBeGreaterThanOrEqual(0);
      expect(typeof b.jobs).toBe('number');
      expect(b.jobs).toBeGreaterThan(0);

      expect(typeof b.noiseDelta).toBe('number');
      expect(typeof b.pollutionDelta).toBe('number');
      expect(typeof b.requiresRoadAccess).toBe('boolean');
      expect(b.requiresRoadAccess).toBe(true);
      expect(typeof b.maxNoiseTolerance).toBe('number');
      expect(b.maxNoiseTolerance).toBeGreaterThan(0);
      expect(b.maxNoiseTolerance).toBeLessThanOrEqual(100);

      expect(typeof b.buildTicks).toBe('number');
      expect(b.buildTicks).toBeGreaterThan(0);
      expect(typeof b.visualScale).toBe('number');
      expect(b.visualScale).toBeGreaterThan(0);
      expect(Number.isInteger(b.floors) && b.floors >= 1).toBe(true);

      expect(b.colors && typeof b.colors).toBe('object');
      expect(HEX_COLOR_RE.test(b.colors.wall)).toBe(true);
      expect(HEX_COLOR_RE.test(b.colors.roof)).toBe(true);
      expect(HEX_COLOR_RE.test(b.colors.accent)).toBe(true);

      expect(typeof b.style).toBe('string');
      expect(b.style.length).toBeGreaterThan(0);
      expect(typeof b.industryKind).toBe('string');
      expect(b.industryKind.length).toBeGreaterThan(0);
    }
  });

  test('rotatable footprints swap w/h on quarter turns and non-rotatable stay fixed', () => {
    const steel = SUPPLY_BUILDING_BY_ID.steel_mill;
    expect(steel.w).toBe(3);
    expect(steel.h).toBe(2);
    expect(steel.rotatable).toBe(true);
    const rotSteel = rotatedFootprint(steel, 10, 10, 1);
    expect(rotSteel.w).toBe(2);
    expect(rotSteel.h).toBe(3);
    expect(rotSteel.tiles.length).toBe(6);

    const campus = SUPPLY_BUILDING_BY_ID.tech_campus;
    expect(campus.w).toBe(3);
    expect(campus.h).toBe(3);
    expect(campus.rotatable).toBe(false);
    const rotCampus = rotatedFootprint(campus, 5, 5, 1);
    expect(rotCampus.w).toBe(3);
    expect(rotCampus.h).toBe(3);
    expect(rotCampus.tiles.length).toBe(9);
  });

  test('matches key economic and environmental specs for mines, smelters, and education', () => {
    expect(SUPPLY_BUILDING_BY_ID.iron_mine).toMatchObject({
      name: 'Iron Ore Mine', category: 'industrial', w: 2, h: 2, cost: 14000, jobs: 110, style: 'mine_iron', industryKind: 'mining',
    });
    expect(SUPPLY_BUILDING_BY_ID.aluminum_smelter).toMatchObject({
      name: 'Aluminum Smelter', category: 'industrial', w: 3, h: 2, rotatable: true, cost: 38000, jobs: 320, style: 'smelter', industryKind: 'metals',
    });
    expect(SUPPLY_BUILDING_BY_ID.university).toMatchObject({
      name: 'City University', category: 'education', w: 3, h: 2, rotatable: true, cost: 36000, pop: 40, jobs: 220, pollutionDelta: -4, style: 'university', industryKind: 'education',
    });
    expect(SUPPLY_BUILDING_BY_ID.tech_campus).toMatchObject({
      name: 'Innovation & R&D Campus', category: 'education', w: 3, h: 3, cost: 54000, pop: 30, jobs: 420, pollutionDelta: -8, style: 'tech_campus', industryKind: 'research',
    });
  });
});

describe('Supply Chain & Tech Tree UI window', () => {
  test('exports openSupplyChainWindow and 2 expected tabs', () => {
    expect(typeof openSupplyChainWindow).toBe('function');
    expect(SUPPLY_CHAIN_TABS.map((t) => t.id)).toEqual(['supply', 'research']);
  });

  test('openSupplyChainWindow registers draggable window id and title via app.wm.open', () => {
    let openedId = null;
    let openedOpts = null;
    const mockApp = {
      wm: {
        open(id, opts) {
          openedId = id;
          openedOpts = opts;
          return { id, opts };
        },
      },
      game: {
        getSupplyChainSnapshot: () => null,
        getResearchSnapshot: () => null,
        selectResearch: () => ({ ok: true }),
      },
    };
    const win = openSupplyChainWindow(mockApp);
    expect(win.id).toBe('supplyChain');
    expect(openedId).toBe('supplyChain');
    expect(openedOpts.title).toBe('Supply Chain & Tech Tree');
    expect(typeof openedOpts.build).toBe('function');
  });
});
