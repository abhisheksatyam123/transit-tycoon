/**
 * A1: lake rendering (waterH) + water tools in toolbar.
 * Verifies Heights water vertices, terrain.js flat lake & shore drawing (sea unchanged),
 * groundCache signature invalidation on waterH, and toolbar waterRaise/waterLower gating.
 */
import { describe, test, expect, beforeAll, afterEach, afterAll } from 'bun:test';
import { Heights } from '../js/renderer/heights.js';
import { drawGround } from '../js/renderer/layers/terrain.js';
import { GroundCache, CHUNK } from '../js/renderer/groundCache.js';
import { HEIGHT_STEP } from '../js/renderer/iso.js';
import { currentFeatures, setFeatures } from '../js/config/features.js';
import { TOOL_BUTTONS, TOOL_GROUPS, TOOL_SECTIONS, toolShownForSettings } from '../js/ui/toolbar.js';
import { createTools } from '../js/ui/tools/index.js';

function makeMap(W = 32, H = 32, height = 1) {
  const tiles = [];
  for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'grass', height, rail: 0, road: 0 });
  return { width: W, height: H, tiles };
}

function makeBasinMap() {
  // 5x5 basin at 4..8: rim height 3, interior lake 5..7 at waterH = 2 (land height 1), centre (6,6) dry island height 2
  const map = makeMap(16, 16, 1);
  for (let y = 4; y <= 8; y++) {
    for (let x = 4; x <= 8; x++) {
      const t = map.tiles[y * map.width + x];
      const rim = x === 4 || x === 8 || y === 4 || y === 8;
      if (rim) {
        t.height = 3;
      } else if (x === 6 && y === 6) {
        t.height = 2; // dry land island
      } else {
        t.terrain = 'water';
        t.height = 1;
        t.waterH = 2;
      }
    }
  }
  return map;
}

function mock2dContext() {
  const ops = [];
  const ctx = {
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() { ops.push(['save']); },
    restore() { ops.push(['restore']); },
    scale() {},
    translate() {},
    setTransform() {},
    transform(...a) { ops.push(['transform', ...a]); },
    beginPath() { ops.push(['beginPath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    closePath() { ops.push(['closePath']); },
    clip() {},
    fill() { ops.push(['fill']); },
    fillRect() {},
    quadraticCurveTo() {},
    stroke() { ops.push(['stroke', ctx.strokeStyle]); },
    drawImage(_img, x, y, w, h) { ops.push(['drawImage', x, y, w, h]); },
  };
  return { ctx, ops };
}

function withMockDocument(fn) {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      const { ctx } = mock2dContext();
      return { width: 0, height: 0, getContext: () => ctx };
    },
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

let saved;
beforeAll(() => {
  saved = currentFeatures();
  setFeatures({ waterLevels: true });
});

afterEach(() => {
  setFeatures({ waterLevels: true });
});

afterAll(() => {
  setFeatures(saved);
});

describe('Heights water vertex logic (A1)', () => {
  test('lake tile corners sit flat at waterH and neighbouring higher land slopes to waterH', () => {
    const map = makeBasinMap();
    const hs = new Heights(map);

    // Lake tile (5,5) at waterH=2: all four corners are 2
    expect(hs.tileCorners(5, 5)).toEqual([2, 2, 2, 2]);
    expect(hs.centerH(5, 5)).toBe(2);
    expect(hs.surfaceH(5, 5)).toBe(2);

    // Higher land rim to the west (4,5) has height 3 on W/N and 2 on E/S (touching lake 5,5)
    expect(hs.tileCorners(4, 5)).toEqual([3, 2, 2, 3]);
    // Higher land rim to the north (5,4) has height 3 on N/E and 2 on S/W (touching lake 5,5)
    expect(hs.tileCorners(5, 4)).toEqual([3, 3, 2, 2]);
    // Interior island (6,6) at height 2 surrounded by waterH=2 lake stays flat at 2
    expect(hs.tileCorners(6, 6)).toEqual([2, 2, 2, 2]);
  });

  test('sea tiles (no waterH) stay at 0 and neighbours slope to 0', () => {
    const map = makeMap(10, 10, 1);
    map.tiles[4 * 10 + 4].terrain = 'water'; // sea, no waterH
    const hs = new Heights(map);

    expect(hs.tileCorners(4, 4)).toEqual([0, 0, 0, 0]);
    expect(hs.tileCorners(3, 4)).toEqual([1, 0, 0, 1]);
    expect(hs.tileCorners(4, 3)).toEqual([1, 1, 0, 0]);
  });

  test('rivers and canals keep terrain vertex heights; refreshArea updates lake changes', () => {
    const map = makeMap(10, 10, 1);
    map.tiles[2 * 10 + 2].height = 2;
    map.tiles[2 * 10 + 2].terrain = 'water';
    map.tiles[2 * 10 + 2].river = 1;
    const hs = new Heights(map);
    expect(hs.cornerH(2, 2)).toBe(2);

    // Convert (5,5) from land height 1 to lake waterH=3 and refresh
    map.tiles[5 * 10 + 5].terrain = 'water';
    map.tiles[5 * 10 + 5].waterH = 3;
    hs.refreshArea(5, 5, 5, 5);
    expect(hs.tileCorners(5, 5)).toEqual([3, 3, 3, 3]);

    // Drain it back to land height 1
    delete map.tiles[5 * 10 + 5].waterH;
    map.tiles[5 * 10 + 5].terrain = 'grass';
    hs.refreshArea(5, 5, 5, 5);
    expect(hs.tileCorners(5, 5)).toEqual([1, 1, 1, 1]);
  });
});

describe('terrain.js lake surface & shore drawing (A1)', () => {
  test('draws lake flat at waterH with shore edges against higher land, and sea unchanged at 0', () => {
    withMockDocument(() => {
      const map = makeBasinMap();
      const hs = new Heights(map);

      // Lake corner tile (5,5): borders higher land on N (5,4) and W (4,5), and lake on E (6,5) and S (5,6)
      const lakeRec = mock2dContext();
      drawGround(lakeRec.ctx, map, 5, 5, 100, 200, 0, hs.tileCorners(5, 5), hs);
      const lakeDraw = lakeRec.ops.find((o) => o[0] === 'drawImage');
      expect(lakeDraw).toBeDefined();
      expect(lakeRec.ops.some((o) => o[0] === 'transform')).toBe(false); // flat blit, no slope warp
      const lakeStroke = lakeRec.ops.filter((o) => o[0] === 'stroke');
      expect(lakeStroke.length).toBe(1);
      // 2 land edges (N and W) => 2 moveTo + 2 lineTo in the shore stroke path, at y shifted by -waterH*HEIGHT_STEP
      const shoreMoves = lakeRec.ops.filter((o) => o[0] === 'moveTo');
      expect(shoreMoves.length).toBe(2);
      for (const [, , my] of shoreMoves) {
        expect(Math.abs(my - (200 - HEIGHT_STEP * 2))).toBeLessThan(20);
      }

      // Lake tile at (5,6) vs sea tile at 0: compare blit y-offset (difference must be waterH * HEIGHT_STEP)
      const seaMap = makeMap(10, 10, 1);
      seaMap.tiles[5 * 10 + 5].terrain = 'water';
      const seaHs = new Heights(seaMap);
      const seaRec = mock2dContext();
      drawGround(seaRec.ctx, seaMap, 5, 5, 100, 200, 0, seaHs.tileCorners(5, 5), seaHs);
      const seaDraw = seaRec.ops.find((o) => o[0] === 'drawImage');
      expect(seaDraw).toBeDefined();
      expect(seaRec.ops.some((o) => o[0] === 'transform')).toBe(false);
      expect(seaDraw[2] - lakeDraw[2]).toBe(2 * HEIGHT_STEP);
    });
  });

  test('interior lake tile surrounded by water draws no shore edges', () => {
    withMockDocument(() => {
      const map = makeMap(10, 10, 1);
      for (let y = 3; y <= 5; y++) for (let x = 3; x <= 5; x++) {
        map.tiles[y * 10 + x].terrain = 'water';
        map.tiles[y * 10 + x].waterH = 3;
      }
      const hs = new Heights(map);
      const rec = mock2dContext();
      drawGround(rec.ctx, map, 4, 4, 100, 200, 0, hs.tileCorners(4, 4), hs);
      expect(rec.ops.some((o) => o[0] === 'stroke')).toBe(false);
    });
  });
});

describe('groundCache signature includes waterH (A1)', () => {
  test('signature changes when waterH changes on a tile in the chunk or its halo; sea unchanged', () => {
    const map = makeMap(48, 48, 1);
    const heights = { cw: 49, data: new Float32Array(49 * 49) };
    const cache = new GroundCache();
    cache.reset(map, heights);

    // Sea tile (waterH absent) keeps same hash as undefined
    const t = map.tiles[20 * 48 + 20];
    t.terrain = 'water';
    const sigSea = cache.signature(1, 1);

    // Setting waterH on a tile inside chunk (1,1) changes signature
    t.waterH = 2;
    const sigLake2 = cache.signature(1, 1);
    expect(sigLake2).not.toBe(sigSea);

    // Changing waterH from 2 -> 3 changes signature again
    t.waterH = 3;
    const sigLake3 = cache.signature(1, 1);
    expect(sigLake3).not.toBe(sigLake2);

    // Changing waterH on a 1-tile halo neighbour (west of chunk 1,1: x=15, y=20) also changes chunk (1,1) signature
    const halo = map.tiles[20 * 48 + (CHUNK - 1)];
    halo.terrain = 'water';
    const beforeHalo = cache.signature(1, 1);
    halo.waterH = 2;
    expect(cache.signature(1, 1)).not.toBe(beforeHalo);
  });

  test('startJob refreshes stale Heights across chunk and 1-tile halo so NW/NE shores match waterH (F1)', () => {
    withMockDocument(() => {
      // Simulate a map whose heights were previously built at height 3, then a 5x5 pit at (5..9, 5..9)
      // was carved to height 1, ringed by height 2, and flooded to waterH=2 without calling heights.refreshArea
      const map = makeMap(32, 32, 3);
      const hs = new Heights(map);
      const cache = new GroundCache();
      cache.reset(map, hs);

      for (let y = 3; y <= 11; y++) for (let x = 3; x <= 11; x++) {
        const d = Math.max(Math.abs(x - 7), Math.abs(y - 7));
        const t = map.tiles[y * 32 + x];
        t.height = d >= 3 ? 2 : 1;
        if (d <= 2) {
          t.terrain = 'water';
          t.waterH = 2;
        }
      }
      // Before chunk rebuild, Heights is still stale at 3 on all shores
      expect(hs.tileCorners(4, 6)).toEqual([3, 3, 3, 3]);

      const job = cache.startJob(0, 0, cache.signature(0, 0));
      // After startJob, NW, NE, SE, SW shores and lake corners all sit cleanly at 2 with no gap
      expect(hs.tileCorners(4, 6)).toEqual([2, 2, 2, 2]); // NW shore
      expect(hs.tileCorners(6, 4)).toEqual([2, 2, 2, 2]); // NE shore
      expect(hs.tileCorners(10, 6)).toEqual([2, 2, 2, 2]); // SE shore
      expect(hs.tileCorners(6, 10)).toEqual([2, 2, 2, 2]); // SW shore
      expect(hs.tileCorners(5, 5)).toEqual([2, 2, 2, 2]); // lake corner
      expect(job.sig).toBe(cache.signature(0, 0));
    });
  });
});

describe('terrain.js cliff walls against raised lakes (F1)', () => {
  test('height-3 shore/island bordering waterH=2 lake (height 1) does not draw spurious cliff wall', () => {
    withMockDocument(() => {
      const map = makeBasinMap();
      map.tiles[6 * 16 + 6].height = 3; // raised island 1 level above waterH=2 (but 2 above bed height=1)
      const hs = new Heights(map);
      const nwRim = mock2dContext();
      drawGround(nwRim.ctx, map, 4, 5, 100, 200, 0, hs.tileCorners(4, 5), hs);
      // Tile top blit + Wave 20 1-level coastal embankment (no multi-level cliff wall)
      const draws = nwRim.ops.filter((o) => o[0] === 'drawImage');
      expect(draws.length).toBe(2);
    });
  });
});

describe('toolbar Water group wiring for waterRaise / waterLower (A1)', () => {
  test('waterRaise and waterLower are registered and wired in the Water group', () => {
    const waterGroup = TOOL_GROUPS.find((g) => g[0] === 'water');
    expect(waterGroup).toBeDefined();
    expect(waterGroup[3]).toContain('waterRaise');
    expect(waterGroup[3]).toContain('waterLower');
    const waterways = TOOL_SECTIONS.water.find(([title]) => title === 'Waterways');
    expect(waterways[1]).toContain('waterRaise');
    expect(waterways[1]).toContain('waterLower');
    expect(TOOL_BUTTONS.some((b) => b[0] === 'waterRaise')).toBe(true);
    expect(TOOL_BUTTONS.some((b) => b[0] === 'waterLower')).toBe(true);

    const tools = createTools({ game: { state: { map: makeMap(8, 8) } } });
    expect(tools.waterRaise.id).toBe('waterRaise');
    expect(tools.waterLower.id).toBe('waterLower');
  });

  test('waterRaise and waterLower are shown only when featureOn("waterLevels") is true', () => {
    setFeatures({ waterLevels: false });
    expect(toolShownForSettings(undefined, 'waterRaise')).toBe(false);
    expect(toolShownForSettings(undefined, 'waterLower')).toBe(false);
    expect(toolShownForSettings(undefined, 'canal')).toBe(true);

    setFeatures({ waterLevels: true });
    expect(toolShownForSettings(undefined, 'waterRaise')).toBe(true);
    expect(toolShownForSettings(undefined, 'waterLower')).toBe(true);
  });
});
