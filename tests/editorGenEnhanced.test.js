/**
 * Track A (Round 28) tests: Enhanced Map Generator & Editor Generation Engine.
 * Runs directly in Node ESM (`node --test tests/editorGenEnhanced.test.js`).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/simulation/game.js';
import { EDITOR_TOOLS } from '../js/simulation/scenarioEditor.js';
import {
  MAP_PRESETS,
  getEditorMapStats,
  regenerateEditorTerrain,
  connectEditorTowns,
  seedEditorStarterZones,
  manyRandomTowns,
  manyRandomIndustries,
} from '../js/simulation/editorGen.js';
import { getZoneSummary } from '../js/simulation/zoning.js';
import { getTile, neighbours } from '../js/simulation/map.js';

const makeEditor = (extra = {}) =>
  Game.create({ editor: true, seed: 42, width: 64, height: 64, startYear: 1965, emptyFlat: true, ...extra });

describe('Enhanced Editor Map Generator (Track A)', () => {
  it('exports 6 frozen curated MAP_PRESETS and regenerates valid terrain for each', () => {
    assert.equal(Object.isFrozen(MAP_PRESETS), true);
    assert.equal(MAP_PRESETS.length, 6);

    const expectedIds = [
      'temperate_valley',
      'archipelago',
      'alpine_pass',
      'tropical_coast',
      'river_delta',
      'flat_sandbox',
    ];
    assert.deepEqual(
      MAP_PRESETS.map((p) => p.id),
      expectedIds,
    );

    for (const preset of MAP_PRESETS) {
      const g = makeEditor();
      const res = regenerateEditorTerrain(g, { ...preset.opts, seed: 101 });
      assert.equal(res.ok, true, `preset ${preset.id} should succeed`);
      assert.equal(res.seed, 101);
      assert.equal(res.stats.width, 64);
      assert.equal(res.stats.height, 64);
      assert.equal(res.stats.totalTiles, 64 * 64);
      assert.equal(res.stats.towns, 0);
      assert.equal(res.stats.industries, 0);
      assert.equal(res.stats.roadTiles, 0);
      assert.equal(res.stats.zonedTiles, 0);
      assert.ok(res.stats.landPct > 0, `preset ${preset.id} should have land`);

      if (preset.id === 'flat_sandbox') {
        assert.equal(res.stats.landPct, 100);
        assert.equal(res.stats.waterPct, 0);
        assert.equal(g.state.map.tiles.every((t) => t.terrain === 'grass' && t.height === 1), true);
        assert.equal('mapgen' in g.state, false);
      } else if (preset.id === 'archipelago') {
        assert.ok(res.stats.waterPct >= 20, 'archipelago should have substantial water');
        // All 4 borders flooded to water height 0
        for (let x = 0; x < 64; x++) {
          assert.equal(getTile(g.state.map, x, 0).terrain, 'water');
          assert.equal(getTile(g.state.map, x, 63).terrain, 'water');
        }
        for (let y = 0; y < 64; y++) {
          assert.equal(getTile(g.state.map, 0, y).terrain, 'water');
          assert.equal(getTile(g.state.map, 63, y).terrain, 'water');
        }
      } else if (preset.id === 'alpine_pass') {
        const hasSnow = g.state.map.tiles.some((t) => t.terrain === 'snow');
        assert.equal(hasSnow, true, 'alpine_pass should generate snow tiles');
        assert.equal(g.state.mapgen.climate, 'arctic');
        assert.equal(g.state.mapgen.mountainStyle, 'on');
        assert.equal(g.state.mapgen.cliffs, 'on');
      } else if (preset.id === 'tropical_coast') {
        assert.equal(g.state.mapgen.climate, 'tropic');
        // South and east borders flooded
        for (let x = 0; x < 64; x++) assert.equal(getTile(g.state.map, x, 63).terrain, 'water');
        for (let y = 0; y < 64; y++) assert.equal(getTile(g.state.map, 63, y).terrain, 'water');
      }
    }
  });

  it('is strictly deterministic across two runs with the same seed and preset', () => {
    for (const preset of MAP_PRESETS) {
      const a = makeEditor({ seed: 77 });
      const b = makeEditor({ seed: 77 });
      const ra = regenerateEditorTerrain(a, { ...preset.opts, seed: 2026 });
      const rb = regenerateEditorTerrain(b, { ...preset.opts, seed: 2026 });

      assert.deepEqual(ra.stats, rb.stats);
      assert.equal(a.state.rngState, b.state.rngState);
      assert.equal(a.state.map.tiles.length, b.state.map.tiles.length);
      for (let i = 0; i < a.state.map.tiles.length; i++) {
        const ta = a.state.map.tiles[i];
        const tb = b.state.map.tiles[i];
        assert.equal(ta.terrain, tb.terrain, `terrain mismatch at ${i} for ${preset.id}`);
        assert.equal(ta.height, tb.height, `height mismatch at ${i} for ${preset.id}`);
        assert.equal(ta.river || 0, tb.river || 0, `river mismatch at ${i} for ${preset.id}`);
      }
    }
  });

  it('clears existing towns, industries, zones, roads, and cityBuildings on regenerateEditorTerrain', () => {
    const g = makeEditor();
    manyRandomTowns(g);
    manyRandomIndustries(g);
    connectEditorTowns(g);
    seedEditorStarterZones(g);
    g.state.cityBuildings = [{ id: 1, typeId: 'cottage', x: 5, y: 5 }];

    const before = getEditorMapStats(g.state);
    assert.ok(before.towns > 0);
    assert.ok(before.industries > 0);
    assert.ok(before.roadTiles > 0);
    assert.ok(before.zonedTiles > 0);
    assert.equal(before.cityBuildings, 1);

    const res = regenerateEditorTerrain(g, { ...MAP_PRESETS[0].opts, seed: 555 });
    assert.equal(res.ok, true);
    assert.equal(res.stats.towns, 0);
    assert.equal(res.stats.industries, 0);
    assert.equal(res.stats.cityBuildings, 0);
    assert.equal(res.stats.zonedTiles, 0);
    assert.equal(res.stats.roadTiles, 0);
    assert.equal(g.state.stations.length, 0);
    assert.equal(g.state.depots.length, 0);
    assert.equal(g.state.vehicles.length, 0);
    assert.equal('hasZones' in g.state, false);
  });

  it('connectEditorTowns builds intercity roads between founded towns', () => {
    const g = makeEditor({ width: 64, height: 64 });
    const tRes = manyRandomTowns(g);
    assert.equal(tRes.ok, true);
    assert.ok(g.state.towns.length >= 2, 'need at least 2 towns to connect');

    const beforeRoads = getEditorMapStats(g.state).roadTiles;
    const cRes = connectEditorTowns(g);
    assert.equal(cRes.ok, true);
    assert.ok(cRes.roadTiles > beforeRoads, 'connectEditorTowns should add intercity road tiles');
    assert.equal(cRes.roadTiles, getEditorMapStats(g.state).roadTiles);
  });

  it('seedEditorStarterZones paints deterministic R/C/I zones adjacent to town roads', () => {
    const a = makeEditor({ seed: 99 });
    const b = makeEditor({ seed: 99 });
    manyRandomTowns(a);
    manyRandomTowns(b);

    const za = seedEditorStarterZones(a);
    const zb = seedEditorStarterZones(b);
    assert.equal(za.ok, true);
    assert.ok(za.painted > 0, 'should paint starter zones around towns');
    assert.equal(za.painted, zb.painted, 'starter zone count should be deterministic');
    assert.equal(a.state.hasZones, true);

    const summary = getZoneSummary(a.state);
    assert.ok(summary.R > 0, 'should paint Residential zones');
    assert.ok(summary.C > 0, 'should paint Commercial zones');
    assert.ok(summary.I > 0, 'should paint Industrial zones');
    assert.equal(summary.R + summary.C + summary.I, za.painted);

    // Every painted tile must be road-adjacent and match between runs
    const { width, height, tiles } = a.state.map;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const ta = tiles[y * width + x];
        const tb = b.state.map.tiles[y * width + x];
        assert.equal(ta.zone, tb.zone, `zone mismatch at (${x},${y})`);
        if (ta.zone) {
          const adjRoad = neighbours(a.state.map, x, y).some((n) => n.tile && n.tile.road);
          assert.equal(adjRoad, true, `zoned tile (${x},${y}) should be adjacent to a road`);
        }
      }
    }
  });

  it('getEditorMapStats reports accurate counts and percentages', () => {
    const g = makeEditor({ width: 48, height: 48 });
    manyRandomTowns(g);
    manyRandomIndustries(g);
    connectEditorTowns(g);
    seedEditorStarterZones(g);

    const stats = getEditorMapStats(g.state);
    assert.equal(stats.width, 48);
    assert.equal(stats.height, 48);
    assert.equal(stats.totalTiles, 48 * 48);
    assert.equal(stats.landPct, 100);
    assert.equal(stats.waterPct, 0);
    assert.equal(stats.forestPct, 0);
    assert.equal(stats.towns, g.state.towns.length);
    assert.equal(
      stats.population,
      g.state.towns.reduce((s, t) => s + (t.population || 0), 0),
    );
    assert.equal(stats.industries, g.state.industries.length);
    assert.equal(stats.cityBuildings, 0);
    assert.ok(stats.zonedTiles > 0);
    assert.ok(stats.roadTiles > 0);
  });

  it('refuses mutating editor generation helpers outside editor mode', () => {
    const normal = Game.create({ seed: 15, width: 48, height: 48, townCount: 2, industryCount: 2 });
    const townsBefore = normal.state.towns.length;
    const roadsBefore = getEditorMapStats(normal.state).roadTiles;

    assert.equal(regenerateEditorTerrain(normal, { emptyFlat: true }).ok, false);
    assert.equal(connectEditorTowns(normal).ok, false);
    assert.equal(seedEditorStarterZones(normal).ok, false);
    assert.equal(normal.state.towns.length, townsBefore);
    assert.equal(getEditorMapStats(normal.state).roadTiles, roadsBefore);
  });

  it('EDITOR_TOOLS includes road, cityBuilding, and zone while excluding rail and airport', () => {
    assert.equal(EDITOR_TOOLS.includes('road'), true);
    assert.equal(EDITOR_TOOLS.includes('cityBuilding'), true);
    assert.equal(EDITOR_TOOLS.includes('zone'), true);
    assert.equal(EDITOR_TOOLS.includes('rail'), false);
    assert.equal(EDITOR_TOOLS.includes('airport'), false);
  });
});
