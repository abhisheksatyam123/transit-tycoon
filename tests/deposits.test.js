/**
 * Track A tests:
 *   - Geological Deposits & Blank Frontier Nation Map (`js/simulation/deposits.js`)
 *   - Deposits Overlay Renderer (`js/renderer/layers/depositsOverlay.js`)
 */
import { describe, test, expect } from 'bun:test';
import {
  DEPOSIT_TYPES,
  DEPOSIT_BY_ID,
  generateDeposits,
  getDepositAt,
  getDepositStats,
  validateExtractorPlacement,
  createFrontierNationMap,
  isDepositUnlimited,
  extractFromDeposit,
  isDepositDepleted,
} from '../js/simulation/deposits.js';
import { drawDepositsOverlay } from '../js/renderer/layers/depositsOverlay.js';
import { drawObject } from '../js/renderer/layers/objects.js';

/** Build a deterministic synthetic map with grass, forest, rock, desert, water, and varied heights. */
function makeMixedMap(width = 32, height = 32) {
  const tiles = new Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let terrain = 'grass';
      let h = 1;

      if (x <= 2 || (y === 10 && x < 18)) {
        terrain = 'water';
        h = 0;
      } else if (x >= 22 && y <= 14) {
        terrain = 'rock';
        h = 3 + ((x + y) % 3);
      } else if (x >= 5 && x <= 14 && y >= 15 && y <= 26) {
        terrain = 'forest';
        h = 1;
      } else if (x >= 20 && y >= 20) {
        terrain = 'desert';
        h = 1;
      }

      tiles[y * width + x] = {
        terrain,
        height: h,
        rail: 0,
        road: 0,
        building: null,
        owner: null,
      };
    }
  }
  return { width, height, tiles };
}

/** Build a lightweight recording mock Canvas2D context. */
function makeMockCtx() {
  const ops = [];
  const fills = [];
  const strokes = [];
  const texts = [];
  const arcs = [];
  return {
    ops,
    fills,
    strokes,
    texts,
    arcs,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    arc(x, y, r, a0, a1) {
      arcs.push({ x, y, r, fillStyle: this.fillStyle });
      ops.push(['arc', x, y, r, a0, a1]);
    },
    ellipse(x, y, rx, ry, rot, a0, a1) {
      ops.push(['ellipse', x, y, rx, ry]);
    },
    fill() { fills.push({ style: this.fillStyle, alpha: this.globalAlpha }); ops.push('fill'); },
    stroke() { strokes.push({ style: this.strokeStyle, alpha: this.globalAlpha }); ops.push('stroke'); },
    fillText(str, x, y) {
      texts.push({ str, x, y, fillStyle: this.fillStyle });
      ops.push(['fillText', str, x, y]);
    },
  };
}

describe('deposits catalog & deterministic generation', () => {
  test('exports all 10 DEPOSIT_TYPES including uranium and matching DEPOSIT_BY_ID map', () => {
    const expectedIds = [
      'timber',
      'stone',
      'clay',
      'fertile',
      'copper',
      'iron',
      'coal',
      'oil',
      'bauxite',
      'uranium',
    ];
    expect(DEPOSIT_TYPES.map((d) => d.id)).toEqual(expectedIds);
    expect(DEPOSIT_BY_ID.uranium.name).toBe('Uranium Ore');
    expect(DEPOSIT_BY_ID.uranium.eraMin).toBe(4);
    expect(DEPOSIT_BY_ID.uranium.resourceId).toBe('uranium_ore');
    expect(DEPOSIT_BY_ID.uranium.extractors).toEqual(['uranium_mine']);
    expect(DEPOSIT_BY_ID.bauxite.extractors).not.toContain('uranium_mine');
    for (const dep of DEPOSIT_TYPES) {
      expect(DEPOSIT_BY_ID[dep.id]).toBe(dep);
      expect(typeof dep.name).toBe('string');
      expect(typeof dep.color).toBe('string');
      expect(typeof dep.eraMin).toBe('number');
      expect(typeof dep.resourceId).toBe('string');
      expect(Array.isArray(dep.extractors)).toBe(true);
      expect(dep.extractors.length).toBeGreaterThan(0);
    }
  });

  test('generateDeposits is 100% deterministic for the same seed and varies across seeds', () => {
    const m1 = makeMixedMap(32, 32);
    const m2 = makeMixedMap(32, 32);
    const m3 = makeMixedMap(32, 32);

    generateDeposits(m1, 4242);
    generateDeposits(m2, 4242);
    generateDeposits(m3, 9999);

    expect(m1.tiles.map((t) => t.deposit)).toEqual(m2.tiles.map((t) => t.deposit));
    expect(m1.tiles.map((t) => t.deposit)).not.toEqual(m3.tiles.map((t) => t.deposit));
  });

  test('generateDeposits skips water tiles and keeps richness as integer in 20..100', () => {
    const map = makeMixedMap(32, 32);
    generateDeposits(map, 'frontier-seed-1');

    let depositCount = 0;
    for (const tile of map.tiles) {
      if (tile.terrain === 'water') {
        expect(tile.deposit).toBeNull();
      } else if (tile.deposit) {
        depositCount++;
        expect(DEPOSIT_BY_ID[tile.deposit.type]).toBeTruthy();
        expect(Number.isInteger(tile.deposit.richness)).toBe(true);
        expect(tile.deposit.richness).toBeGreaterThanOrEqual(20);
        expect(tile.deposit.richness).toBeLessThanOrEqual(100);
      }
    }
    expect(depositCount).toBeGreaterThan(20);
  });

  test('getDepositAt and getDepositStats accurately report deposits and averages', () => {
    const map = makeMixedMap(8, 8);
    // Clear and place known deposits
    for (const t of map.tiles) t.deposit = null;
    map.tiles[2 * 8 + 4].deposit = { type: 'iron', richness: 60 };
    map.tiles[3 * 8 + 4].deposit = { type: 'iron', richness: 80 };
    map.tiles[4 * 8 + 5].deposit = { type: 'timber', richness: 55 };

    expect(getDepositAt(map, 4, 2)).toEqual({ type: 'iron', richness: 60 });
    expect(getDepositAt(map, 0, 0)).toBeNull();
    expect(getDepositAt(map, -1, 0)).toBeNull();
    expect(getDepositAt(map, 99, 99)).toBeNull();

    const stats = getDepositStats(map);
    expect(stats.iron).toEqual({ count: 2, avgRichness: 70 });
    expect(stats.timber).toEqual({ count: 1, avgRichness: 55 });
    expect(stats.stone).toEqual({ count: 0, avgRichness: 0 });
    expect(Object.keys(stats).length).toBe(DEPOSIT_TYPES.length);
  });
});

describe('validateExtractorPlacement', () => {
  test('validates extractor buildings against matching deposits and rejects empty or wrong tiles', () => {
    const map = makeMixedMap(12, 12);
    for (const t of map.tiles) t.deposit = null;

    map.tiles[4 * 12 + 4].deposit = { type: 'stone', richness: 74 };
    map.tiles[4 * 12 + 5].deposit = { type: 'stone', richness: 92 };
    map.tiles[5 * 12 + 4].deposit = { type: 'copper', richness: 65 };
    map.tiles[6 * 12 + 6].deposit = { type: 'timber', richness: 50 };
    map.tiles[7 * 12 + 7].deposit = { type: 'clay', richness: 45 };
    map.tiles[8 * 12 + 8].deposit = { type: 'fertile', richness: 88 };
    map.tiles[9 * 12 + 9].deposit = { type: 'iron', richness: 70 };
    map.tiles[2 * 12 + 6].deposit = { type: 'coal', richness: 61 };
    map.tiles[2 * 12 + 7].deposit = { type: 'oil', richness: 83 };
    map.tiles[2 * 12 + 8].deposit = { type: 'bauxite', richness: 54 };
    map.tiles[2 * 12 + 9].deposit = { type: 'uranium', richness: 86 };

    // 2x2 stone_quarry covers (4,4) richness 74 and (5,4) richness 92 -> picks highest richness
    const okStone = validateExtractorPlacement(map, 'stone_quarry', 4, 4, 2, 2);
    expect(okStone.ok).toBe(true);
    expect(okStone.depositType).toBe('stone');
    expect(okStone.richness).toBe(92);

    // Individual extractor checks
    expect(validateExtractorPlacement(map, 'copper_mine', 4, 5).ok).toBe(true);
    expect(validateExtractorPlacement(map, 'timber_camp', 6, 6).ok).toBe(true);
    expect(validateExtractorPlacement(map, 'clay_pit', 7, 7).ok).toBe(true);
    expect(validateExtractorPlacement(map, 'grain_farm', 8, 8).ok).toBe(true);
    expect(validateExtractorPlacement(map, 'iron_mine', 9, 9).ok).toBe(true);
    expect(validateExtractorPlacement(map, 'coal_mine', 6, 2).ok).toBe(true);
    expect(validateExtractorPlacement(map, 'oil_derrick', 7, 2).ok).toBe(true);
    expect(validateExtractorPlacement(map, 'bauxite_mine', 8, 2).ok).toBe(true);
    const okUranium = validateExtractorPlacement(map, 'uranium_mine', 9, 2);
    expect(okUranium.ok).toBe(true);
    expect(okUranium.depositType).toBe('uranium');
    expect(okUranium.richness).toBe(86);
    expect(validateExtractorPlacement(map, 'uranium_mine', 8, 2).ok).toBe(false);

    // Wrong deposit type on tile
    const wrongType = validateExtractorPlacement(map, 'iron_mine', 4, 4, 1, 1);
    expect(wrongType.ok).toBe(false);
    expect(wrongType.depositType).toBe('iron');
    expect(wrongType.richness).toBe(0);
    expect(typeof wrongType.error).toBe('string');

    // Empty tile
    const emptyTile = validateExtractorPlacement(map, 'oil_derrick', 3, 3, 1, 1);
    expect(emptyTile.ok).toBe(false);
    expect(emptyTile.depositType).toBe('oil');

    // Out-of-bounds footprint
    const oob = validateExtractorPlacement(map, 'stone_quarry', 11, 11, 2, 2);
    expect(oob.ok).toBe(false);

    // Non-extractor building passes anywhere
    expect(validateExtractorPlacement(map, 'cottage', 3, 3, 2, 2)).toEqual({ ok: true });
    expect(validateExtractorPlacement(map, 'steel_mill', 3, 3, 2, 2)).toEqual({ ok: true });
  });
});

describe('createFrontierNationMap', () => {
  test('clears pre-existing buildings/roads/rail, generates deposits, and picks deterministic flat grass startTile near timber & stone', () => {
    const map1 = makeMixedMap(32, 32);
    const map2 = makeMixedMap(32, 32);

    // Seed pre-existing town buildings, roads, rail, owners, and zones on map1
    map1.tiles[5 * 32 + 5].building = { type: 'house', level: 2 };
    map1.tiles[5 * 32 + 5].road = 15;
    map1.tiles[5 * 32 + 5].rail = 3;
    map1.tiles[5 * 32 + 5].owner = 0;
    map1.tiles[5 * 32 + 5].zone = 'R';
    map1.towns = [{ id: 1, name: 'Oldtown' }];

    const res1 = createFrontierNationMap(map1, 777);
    const res2 = createFrontierNationMap(map2, 777);

    expect(res1.ok).toBe(true);
    expect(res1.startTile).toEqual(res2.startTile);
    expect(res1.stats).toEqual(res2.stats);

    // Pre-existing structures must be completely cleared
    for (const tile of map1.tiles) {
      expect(tile.building).toBeNull();
      expect(tile.road).toBe(0);
      expect(tile.rail).toBe(0);
      expect(tile.owner).toBeNull();
    }
    expect(map1.towns.length).toBe(0);

    // startTile must be a flat grass tile
    const st = res1.startTile;
    const startTileObj = map1.tiles[st.y * map1.width + st.x];
    expect(startTileObj.terrain).toBe('grass');
    expect(res1.stats.timber.count).toBeGreaterThan(0);
    expect(res1.stats.stone.count).toBeGreaterThan(0);
  });
});

describe('drawDepositsOverlay renderer layer', () => {
  test('draws isometric diamonds & badges for deposits in range, supports filterType, respects elevation, and does not mutate state', () => {
    const map = makeMixedMap(12, 12);
    for (const t of map.tiles) t.deposit = null;

    map.tiles[2 * 12 + 3].deposit = { type: 'iron', richness: 80 };
    map.tiles[3 * 12 + 4].deposit = { type: 'timber', richness: 60 };
    // Outside range (x1=6, y1=6)
    map.tiles[10 * 12 + 10].deposit = { type: 'coal', richness: 75 };

    const before = JSON.stringify(map);
    const ctx = makeMockCtx();
    const flatHeights = { tileH: () => 0 };

    drawDepositsOverlay(ctx, map, { x0: 0, y0: 0, x1: 6, y1: 6 }, flatHeights, null);

    // Exactly 2 deposit tiles inside range -> 2 badges & 2 badge labels
    expect(ctx.texts.map((t) => t.str)).toEqual(['Fe', 'T']);
    expect(ctx.arcs.length).toBe(2);
    expect(ctx.fills.some((f) => f.style === DEPOSIT_BY_ID.iron.color)).toBe(true);
    expect(ctx.fills.some((f) => f.style === DEPOSIT_BY_ID.timber.color)).toBe(true);
    expect(JSON.stringify(map)).toBe(before);

    // Filter by deposit type
    const ctxFiltered = makeMockCtx();
    drawDepositsOverlay(ctxFiltered, map, { x0: 0, y0: 0, x1: 6, y1: 6 }, flatHeights, 'iron');
    expect(ctxFiltered.texts.map((t) => t.str)).toEqual(['Fe']);
    expect(ctxFiltered.arcs.length).toBe(1);

    // Respect heights.tileH elevation offset (2 * HEIGHT_STEP = 16px upward)
    const ctxHigh = makeMockCtx();
    drawDepositsOverlay(ctxHigh, map, { x0: 0, y0: 0, x1: 6, y1: 6 }, { tileH: () => 2 }, 'iron');
    expect(ctxHigh.texts.length).toBe(1);
    expect(ctxHigh.texts[0].x).toBe(ctxFiltered.texts[0].x);
    expect(ctxHigh.texts[0].y).toBe(ctxFiltered.texts[0].y - 16);
  });
});

describe('timber forests, contiguous clusters, and diegetic mineral outcrops', () => {
  test('timber deposits spawn visible forest terrain and tile.trees > 0 with a 1-tile forest fringe', () => {
    const map = makeMixedMap(32, 32);
    generateDeposits(map, 'forest-seed-1');

    const W = map.width;
    const H = map.height;
    let timberCount = 0;
    let fringeCount = 0;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const tile = map.tiles[y * W + x];
        if (tile.deposit && tile.deposit.type === 'timber') {
          timberCount++;
          expect(tile.terrain).toBe('forest');
          expect(tile.trees).toBe(Math.max(2, Math.round(tile.deposit.richness / 25)));
          expect(tile.trees).toBeGreaterThan(0);

          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
              const nt = map.tiles[ny * W + nx];
              if (nt && nt.terrain !== 'water' && !nt.deposit) {
                expect(nt.terrain).toBe('forest');
                expect(nt.trees).toBeGreaterThan(0);
                fringeCount++;
              }
            }
          }
        }
      }
    }

    expect(timberCount).toBeGreaterThan(0);
    expect(fringeCount).toBeGreaterThan(0);
  });

  test('contiguous geological clusters exist for all deposit types on >= 32x32 Frontier maps', () => {
    const map = makeMixedMap(40, 40);
    const res = createFrontierNationMap(map, 2026);
    expect(res.ok).toBe(true);

    const W = map.width;
    const H = map.height;

    const maxClusterSize = (typeId) => {
      const visited = new Uint8Array(W * H);
      let best = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const idx = y * W + x;
          if (visited[idx]) continue;
          const dep = map.tiles[idx]?.deposit;
          if (!dep || dep.type !== typeId) continue;

          let size = 0;
          const stack = [[x, y]];
          visited[idx] = 1;
          while (stack.length > 0) {
            const [cx, cy] = stack.pop();
            size++;
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (const [dx, dy] of dirs) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
              const nIdx = ny * W + nx;
              if (visited[nIdx]) continue;
              const nd = map.tiles[nIdx]?.deposit;
              if (nd && nd.type === typeId) {
                visited[nIdx] = 1;
                stack.push([nx, ny]);
              }
            }
          }
          if (size > best) best = size;
        }
      }
      return best;
    };

    for (const dep of DEPOSIT_TYPES) {
      expect(res.stats[dep.id].count).toBeGreaterThan(0);
      const minExpected = (dep.id === 'timber' || dep.id === 'fertile') ? 6 : 4;
      expect(maxClusterSize(dep.id)).toBeGreaterThanOrEqual(minExpected);
    }
  });

  test('drawObject renders diegetic surface mineral outcrops on unbuilt deposit tiles without mutating state', () => {
    const uraniumTile = {
      terrain: 'rock',
      height: 3,
      rail: 0,
      road: 0,
      building: null,
      deposit: { type: 'uranium', richness: 92 },
    };
    const before = JSON.stringify(uraniumTile);
    const ctx = makeMockCtx();
    drawObject(ctx, uraniumTile, 5, 7, 120, 80, null, null, null);
    expect(ctx.strokes.some((s) => s.style === '#22c55e')).toBe(true);
    expect(ctx.fills.length).toBeGreaterThan(0);
    expect(JSON.stringify(uraniumTile)).toBe(before);

    // Built/rail tiles do not render deposit outcrops
    const builtTile = { ...uraniumTile, rail: 1 };
    const ctxBuilt = makeMockCtx();
    drawObject(ctxBuilt, builtTile, 5, 7, 120, 80, null, null, null);
    expect(ctxBuilt.fills.length).toBe(0);
  });
});

describe('unlimited natural resource deposits (Republic Mode & default)', () => {
  test('deposits never deplete in Republic Mode even after repeated heavy extraction', () => {
    const map = makeMixedMap(12, 12);
    for (const t of map.tiles) t.deposit = null;
    map.tiles[4 * 12 + 4].deposit = { type: 'coal', richness: 65 };
    map.tiles[5 * 12 + 5].deposit = { type: 'iron', richness: 80 };

    const republicState = { settings: { republicMode: true, infiniteDeposits: false } };
    expect(isDepositUnlimited(republicState)).toBe(true);
    expect(isDepositDepleted(map, 4, 4, republicState)).toBe(false);

    for (let i = 0; i < 200; i++) {
      const r = extractFromDeposit(map, 4, 4, 50, republicState);
      expect(r.ok).toBe(true);
      expect(r.unlimited).toBe(true);
      expect(r.depleted).toBe(false);
      expect(r.extracted).toBe(50);
      expect(r.richness).toBe(65);
    }
    expect(getDepositAt(map, 4, 4)).toEqual({ type: 'coal', richness: 65 });
    expect(isDepositDepleted(map, 4, 4, republicState)).toBe(false);

    // Default natural deposits (no state/opts) are also unlimited
    expect(isDepositUnlimited()).toBe(true);
    const defRes = extractFromDeposit(map, 5, 5, 500);
    expect(defRes.ok).toBe(true);
    expect(defRes.unlimited).toBe(true);
    expect(getDepositAt(map, 5, 5)).toEqual({ type: 'iron', richness: 80 });
  });

  test('opt-in finite depletion works when infiniteDeposits is false and republicMode is off', () => {
    const map = makeMixedMap(8, 8);
    for (const t of map.tiles) t.deposit = null;
    map.tiles[2 * 8 + 2].deposit = { type: 'copper', richness: 30 };

    const finiteState = { settings: { republicMode: false, infiniteDeposits: false } };
    expect(isDepositUnlimited(finiteState)).toBe(false);

    const r1 = extractFromDeposit(map, 2, 2, 20, finiteState);
    expect(r1).toEqual({ ok: true, type: 'copper', extracted: 20, richness: 10, unlimited: false, depleted: false });
    expect(isDepositDepleted(map, 2, 2, finiteState)).toBe(false);

    const r2 = extractFromDeposit(map, 2, 2, 25, finiteState);
    expect(r2).toEqual({ ok: true, type: 'copper', extracted: 10, richness: 0, unlimited: false, depleted: true });
    expect(getDepositAt(map, 2, 2)).toBeNull();
    expect(isDepositDepleted(map, 2, 2, finiteState)).toBe(true);
  });
});
