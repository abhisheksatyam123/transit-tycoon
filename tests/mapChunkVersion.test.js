import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  CHUNK_SIZE,
  ensureChunkVersions,
  markTileDirty,
  markAreaDirty,
  getChunkVersion,
} from '../js/simulation/map.js';
import { changeWater } from '../js/simulation/cmdWater.js';
import { placeCityBuilding, tickCityBuildingConstruction, demolishCityBuilding } from '../js/simulation/cityBuildings.js';
import { paintZoneRect, tickZoning } from '../js/simulation/zoning.js';
import { startNationConstruction, tickNationConstructionDaily, demolishNationStructure } from '../js/simulation/nationConstruction.js';
import { setSetting } from '../js/simulation/settings.js';
import { flatGame } from './helpers.js';

/** Snapshot all chunk versions on a map as a plain array of numbers. */
function snapshotVersions(map) {
  const cols = Math.ceil(map.width / CHUNK_SIZE);
  const rows = Math.ceil(map.height / CHUNK_SIZE);
  const out = [];
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      out.push(getChunkVersion(map, cx, cy));
    }
  }
  return out;
}

/** Return sorted list of "cx,cy" chunk keys whose version increased between two snapshots. */
function diffChunks(map, before, after) {
  const cols = Math.ceil(map.width / CHUNK_SIZE);
  const rows = Math.ceil(map.height / CHUNK_SIZE);
  const changed = [];
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const idx = cy * cols + cx;
      if (after[idx] > before[idx]) changed.push(`${cx},${cy}`);
    }
  }
  return changed.sort();
}

/** Build a clean flat 64x64 test game (4x4 chunks) with abundant money and modern year for airports. */
function cleanGame() {
  const g = Game.create({ seed: 7, width: 64, height: 64, startYear: 1960, editor: true, emptyFlat: true });
  g.state.company.money = 5_000_000;
  return g;
}

describe('map chunkVersion dirty tracking', () => {
  test('CHUNK_SIZE is 16 and _chunkVersions is non-enumerable with byte-identical JSON.stringify(state)', () => {
    expect(CHUNK_SIZE).toBe(16);
    const g = Game.create({ seed: 1, width: 64, height: 64 });
    const jsonBefore = JSON.stringify(g.state);

    expect(getChunkVersion(g.state.map, 0, 0)).toBe(0);
    expect(getChunkVersion(g.state.map, -1, 0)).toBe(0);
    expect(getChunkVersion(g.state.map, 99, 99)).toBe(0);

    const arr = ensureChunkVersions(g.state.map);
    expect(arr).toBeInstanceOf(Uint32Array);
    expect(arr.length).toBe(16); // 4 * 4

    markTileDirty(g.state.map, 5, 5);
    markAreaDirty(g.state.map, { x0: 16, y0: 16, x1: 31, y1: 31 });
    expect(getChunkVersion(g.state.map, 0, 0)).toBe(1);
    expect(getChunkVersion(g.state.map, 1, 1)).toBe(1);
    expect(getChunkVersion(g.state.map, 2, 2)).toBe(0);

    const desc = Object.getOwnPropertyDescriptor(g.state.map, '_chunkVersions');
    expect(desc.enumerable).toBe(false);
    expect(Object.keys(g.state.map)).not.toContain('_chunkVersions');
    expect(Object.keys(g.state.map)).not.toContain('_chunkCols');

    const jsonAfter = JSON.stringify(g.state);
    expect(jsonAfter).toBe(jsonBefore);
  });

  test('buildRail, buildRoad, convertRoad, and demolish bump exact chunks and skip dryRun', () => {
    const g = cleanGame();
    const map = g.state.map;

    // buildRail dryRun + dryRun with plan must not bump versions
    let before = snapshotVersions(map);
    expect(g.buildRail(2, 2, 10, 2, { dryRun: true }).ok).toBe(true);
    expect(g.buildRail(2, 2, 10, 2, { dryRun: true, plan: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);

    // Real buildRail inside chunk (0,0)
    expect(g.buildRail(2, 2, 10, 2).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,0']);

    // Real buildRail spanning chunks (1,0) and (2,0)
    before = snapshotVersions(map);
    expect(g.buildRail(20, 4, 35, 4).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,0', '2,0']);

    // buildRoad dryRun vs real inside chunk (1,1)
    before = snapshotVersions(map);
    expect(g.buildRoad(18, 18, 22, 18, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildRoad(18, 18, 22, 18).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);

    // convertRoad dryRun vs real inside chunk (1,1)
    before = snapshotVersions(map);
    expect(g.convertRoad(18, 18, 22, 18, { to: 'tram', dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.convertRoad(18, 18, 22, 18, { to: 'tram' }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);

    // demolish dryRun vs real on rail in chunk (0,0)
    before = snapshotVersions(map);
    expect(g.demolish(2, 2, 10, 2, { dryRun: true }).ok).toBe(true);
    expect(g.demolish(2, 2, 10, 2, { dryRun: true, plan: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.demolish(2, 2, 10, 2).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,0']);
  });

  test('buildRailStation, buildRoadStop, and buildDepot bump exact chunks and skip dryRun', () => {
    const g = cleanGame();
    const map = g.state.map;

    // Rail station spanning chunk (0,1) -> (1,1)
    let before = snapshotVersions(map);
    expect(g.buildRailStation(14, 20, 'x', 4, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildRailStation(14, 20, 'x', 4).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,1', '1,1']);

    // Road stop inside chunk (2,2)
    before = snapshotVersions(map);
    expect(g.buildRoadStop(36, 36, 'bus', { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildRoadStop(36, 36, 'bus').ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,2']);

    // Depot inside chunk (3,2)
    before = snapshotVersions(map);
    expect(g.buildDepot(50, 36, 'rail', 2, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildDepot(50, 36, 'rail', 2).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['3,2']);
  });

  test('terraform bumps exact chunk + neighbouring chunk on chunk boundary (pad = 1) and skips dryRun', () => {
    const g = cleanGame();
    const map = g.state.map;

    // Interior tile (24, 24) in chunk (1,1) — 1-tile pad stays inside chunk (1,1)
    let before = snapshotVersions(map);
    expect(g.terraform('raise', { x0: 24, y0: 24, x1: 24, y1: 24 }, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.terraform('raise', { x0: 24, y0: 24, x1: 24, y1: 24 }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);

    // Boundary tile (16, 40) on west edge of chunk (1,2) — pad=1 MUST bump chunk (0,2) too!
    before = snapshotVersions(map);
    expect(g.terraform('raise', { x0: 16, y0: 40, x1: 16, y1: 40 }, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.terraform('raise', { x0: 16, y0: 40, x1: 16, y1: 40 }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,2', '1,2']);

    // Corner boundary tile (31, 31) at SE corner of chunk (1,1) — pad=1 bumps (1,1), (2,1), (1,2), (2,2)
    before = snapshotVersions(map);
    expect(g.terraform('raise', { x0: 31, y0: 31, x1: 31, y1: 31 }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1', '1,2', '2,1', '2,2']);
  });

  test('changeWater bumps affected chunks (+ pad = 1) and skips dryRun', () => {
    const g = cleanGame();
    const map = g.state.map;

    // Carve a small enclosed basin at (20..22, 20..22) inside chunk (1,1) at height 1, surrounded by height 2 rim
    for (let y = 18; y <= 24; y++) {
      for (let x = 18; x <= 24; x++) {
        map.tiles[y * map.width + x].height = 2;
      }
    }
    for (let y = 20; y <= 22; y++) {
      for (let x = 20; x <= 22; x++) {
        map.tiles[y * map.width + x].height = 1;
      }
    }

    let before = snapshotVersions(map);
    expect(changeWater(g.ctx, 'raise', 2, { x0: 21, y0: 21, x1: 21, y1: 21 }, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(changeWater(g.ctx, 'raise', 2, { x0: 21, y0: 21, x1: 21, y1: 21 }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);

    // Draining the lake also bumps chunk (1,1) and skips dryRun
    before = snapshotVersions(map);
    expect(changeWater(g.ctx, 'lower', 0, { x0: 21, y0: 21, x1: 21, y1: 21 }, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(changeWater(g.ctx, 'lower', 0, { x0: 21, y0: 21, x1: 21, y1: 21 }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);
  });

  test('buildAirport, buildCanal, buildDock, buildShipDepot, buildBuoy, and buildObject bump exact chunks and skip dryRun', () => {
    const g = cleanGame();
    const map = g.state.map;

    // Airport (small 4x3) at (4, 4) inside chunk (0,0)
    let before = snapshotVersions(map);
    expect(g.buildAirport(4, 4, { type: 'small', dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildAirport(4, 4, { type: 'small' }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,0']);

    // Canal along x=20..24, y=20 inside chunk (1,1)
    before = snapshotVersions(map);
    expect(g.buildCanal(20, 20, 24, 20, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildCanal(20, 20, 24, 20).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);

    // Make a small open water patch in chunk (2,1) for dock / ship depot / buoy
    for (let y = 20; y <= 23; y++) {
      for (let x = 36; x <= 39; x++) {
        const t = map.tiles[y * map.width + x];
        t.terrain = 'water';
        t.height = 0;
      }
    }

    // Dock on land tile (35, 21) adjacent to water at (36, 21) — both in chunk (2,1)
    before = snapshotVersions(map);
    expect(g.buildDock(35, 21, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildDock(35, 21).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,1']);

    // Ship depot on water tile (37, 21) in chunk (2,1)
    before = snapshotVersions(map);
    expect(g.buildShipDepot(37, 21, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildShipDepot(37, 21).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,1']);

    // Buoy on water tile (38, 22) in chunk (2,1)
    before = snapshotVersions(map);
    expect(g.buildBuoy(38, 22, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildBuoy(38, 22).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,1']);

    // Object (owned land) on tile (52, 52) in chunk (3,3)
    before = snapshotVersions(map);
    expect(g.buildObject('owned', 52, 52, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildObject('owned', 52, 52).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['3,3']);
  });

  test('buildRail on flatGame does not corrupt serialization', () => {
    const g = flatGame();
    const res = g.buildRail(10, 20, 20, 20);
    expect(res.ok).toBe(true);
    expect(getChunkVersion(g.state.map, 0, 1)).toBeGreaterThan(0);
    expect(getChunkVersion(g.state.map, 1, 1)).toBeGreaterThan(0);
    const saved = g.serialize();
    expect(saved).not.toContain('_chunkVersions');
    expect(saved).not.toContain('_chunkCols');
  });

  test('buildHQ, convertRail, and toggleOneWay bump exact chunks and skip dryRun / failed commands', () => {
    const g = cleanGame();
    g.state.date.year = 1980;
    const map = g.state.map;

    // buildHQ (2x2) spanning chunk boundary (15, 20) -> (16, 21) touches (0,1) and (1,1)
    let before = snapshotVersions(map);
    expect(g.buildHQ(15, 20, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildHQ(15, 20).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,1', '1,1']);

    // Relocating HQ to (40, 40) in chunk (2,2) bumps old (0,1)/(1,1) and new (2,2)
    before = snapshotVersions(map);
    expect(g.buildHQ(40, 40, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.buildHQ(40, 40).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,1', '1,1', '2,2']);

    // convertRail (electrify / unelectrify) across (10,10) -> (20,10) in chunks (0,0) and (1,0)
    expect(g.buildRail(10, 10, 20, 10).ok).toBe(true);
    before = snapshotVersions(map);
    expect(g.convertRail(10, 10, 20, 10, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.convertRail(10, 10, 20, 10).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,0', '1,0']);

    before = snapshotVersions(map);
    expect(g.convertRail(10, 10, 20, 10, { unelectrify: true, dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.convertRail(10, 10, 20, 10, { unelectrify: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['0,0', '1,0']);

    // toggleOneWay on straight road in chunk (1,1); failed + dryRun must not bump
    expect(g.buildRoad(20, 24, 24, 24).ok).toBe(true);
    before = snapshotVersions(map);
    expect(g.toggleOneWay(5, 5).ok).toBe(false);
    expect(g.toggleOneWay(22, 24, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    expect(g.toggleOneWay(22, 24).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);
  });

  test('cityBuildings (place, stage advance, demolish), zoning, and nationConstruction bump exact chunks', () => {
    const g = cleanGame();
    const map = g.state.map;
    expect(g.buildRoad(18, 18, 22, 18).ok).toBe(true);

    // placeCityBuilding dryRun vs real (staged cottage in chunk 1,1)
    let before = snapshotVersions(map);
    expect(placeCityBuilding(g.state, g.state.company, 'cottage', 20, 19, 0, { dryRun: true, staged: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    const placed = placeCityBuilding(g.state, g.state.company, 'cottage', 20, 19, 0, { staged: true });
    expect(placed.ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);

    // Advancing progress within stage 0 must NOT bump; crossing stage boundaries MUST bump
    let sawStageBump = false;
    let sawNoStageBump = false;
    for (let i = 0; i < 30 && placed.building.stage < 3; i++) {
      const sBefore = placed.building.stage;
      const vBefore = snapshotVersions(map);
      tickCityBuildingConstruction(g.state);
      const changed = diffChunks(map, vBefore, snapshotVersions(map));
      if (placed.building.stage !== sBefore) {
        expect(changed).toEqual(['1,1']);
        sawStageBump = true;
      } else {
        expect(changed).toEqual([]);
        sawNoStageBump = true;
      }
    }
    expect(placed.building.stage).toBe(3);
    expect(sawStageBump).toBe(true);
    expect(sawNoStageBump).toBe(true);

    // demolishCityBuilding bumps chunk (1,1)
    before = snapshotVersions(map);
    expect(demolishCityBuilding(g.state, g.state.company, 20, 19).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['1,1']);

    // zoning: paintZoneRect, idempotent re-paint, clear, and tickZoning building spawn in chunk (2,2)
    expect(g.buildRoad(36, 36, 40, 36).ok).toBe(true);
    before = snapshotVersions(map);
    expect(paintZoneRect(g.state, 36, 37, 39, 37, 'R').ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,2']);

    before = snapshotVersions(map);
    expect(paintZoneRect(g.state, 36, 37, 39, 37, 'R').ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);

    before = snapshotVersions(map);
    expect(paintZoneRect(g.state, 39, 37, 39, 37, null).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,2']);

    before = snapshotVersions(map);
    g.state.tick = 48;
    const zRes = tickZoning(g.state);
    expect(zRes.developed).toBeGreaterThan(0);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,2']);

    // nationConstruction: start, complete, demolish in chunk (3,3)
    before = snapshotVersions(map);
    const ns = startNationConstruction(g.state, 'mudbrick_huts', 50, 50, { pullFromStockpile: true });
    expect(ns.ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['3,3']);

    before = snapshotVersions(map);
    tickNationConstructionDaily(g.state, { workPerDay: 10 });
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['3,3']);

    before = snapshotVersions(map);
    expect(demolishNationStructure(g.state, { x: 50, y: 50 }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['3,3']);
  });

  test('foundTown, fundIndustry, expandTown, deleteTown, and demolishIndustry bump exact chunks and skip dryRun', () => {
    const g = cleanGame();
    setSetting(g.state, 'townFounding', 'allowed');
    const map = g.state.map;

    // foundTown dryRun vs real at (8, 8)
    let before = snapshotVersions(map);
    expect(g.foundTown(8, 8, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    const ft = g.foundTown(8, 8, { layout: '2x2' });
    expect(ft.ok).toBe(true);
    const townChunks = diffChunks(map, before, snapshotVersions(map));
    expect(townChunks).toContain('0,0');

    // fundIndustry dryRun vs real at (40, 20) in chunk (2,1)
    before = snapshotVersions(map);
    expect(g.fundIndustry('coal_mine', 40, 20, { dryRun: true }).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual([]);
    const fi = g.fundIndustry('coal_mine', 40, 20);
    expect(fi.ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,1']);

    // expandTown + deleteTown
    before = snapshotVersions(map);
    let grew = false;
    for (let i = 0; i < 10 && !grew; i++) {
      const ex = g.expandTown(ft.town.id);
      expect(ex.ok).toBe(true);
      if (ex.grew) grew = true;
    }
    expect(grew).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toContain('0,0');

    before = snapshotVersions(map);
    const dt = g.deleteTown(ft.town.id);
    expect(dt.ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toContain('0,0');

    // demolishIndustry
    before = snapshotVersions(map);
    expect(g.demolishIndustry(fi.industry.id).ok).toBe(true);
    expect(diffChunks(map, before, snapshotVersions(map))).toEqual(['2,1']);

    // _chunkVersions remains non-enumerable and excluded from JSON.stringify(state)
    const json = JSON.stringify(g.state);
    expect(json).not.toContain('_chunkVersions');
    expect(json).not.toContain('_chunkCols');
  });
});
