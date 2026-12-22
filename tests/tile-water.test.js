/** The dry-footing shortcut of the water guard and the tile cache of the separation pass. */
import { expect, test } from 'bun:test';
import { isLandFootDry } from '../js/simulation/civ/units/civSteering.js';
import { snapLandUnitToLand } from '../js/simulation/civ/units/civUnits.js';
import { createTileCache, isDryFooting, resetTileCache, tileClass, TILE_DRY, TILE_WET, TILE_MISSING } from '../js/simulation/civ/units/tileWater.js';

const WET = ['water', 'river', 'deep_water', 'ocean', 'sea', 'canal'];

function randomMap(random, width, height) {
  const tiles = [];
  for (let i = 0; i < width * height; i++) {
    const r = random();
    tiles.push(r < 0.01 ? null : r < 0.25 ? { terrain: WET[i % WET.length] } : r < 0.3 ? { terrain: 'grass', isWater: true } : { terrain: 'grass', isWater: false });
  }
  return { width, height, tiles };
}

let seed = 1;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

test('dry footing only where the full water guard would leave the unit alone', () => {
  const map = randomMap(random, 9, 7);
  const state = { map };
  const coords = [NaN, Infinity, -Infinity, -1, -0.5, -0, 0, 0.5, 6.5, 7, 8.4999999999, 8.5, 9];
  for (let i = 0; i < 6000; i++) coords.push(Math.floor(random() * 48) / 4 - 1.5, random() * 12 - 1.5);
  let dry = 0, other = 0;
  for (let i = 0; i < 40000; i++) {
    const x = coords[Math.floor(random() * coords.length)];
    const y = coords[Math.floor(random() * coords.length)];
    if (!isDryFooting(map, x, y)) { other++; continue; }
    dry++;
    const tile = map.tiles[Math.floor(y) * map.width + Math.floor(x)];
    expect(tile.isWater !== true && !WET.includes(tile.terrain)).toBe(true);
    expect(isLandFootDry(state, x, y)).toBe(true);
    const unit = { typeId: 'clubman', x, y };
    expect(snapLandUnitToLand(state, unit)).toBe(false);
    expect([unit.x, unit.y]).toEqual([x, y]);
  }
  expect(dry).toBeGreaterThan(2000);
  expect(other).toBeGreaterThan(2000);
});

test('the tile cache forgets on reset', () => {
  const map = { width: 2, height: 1, tiles: [{ terrain: 'grass' }, null] };
  const cache = resetTileCache(createTileCache(), map);
  expect([tileClass(cache, 0, 0), tileClass(cache, 1, 0)]).toEqual([TILE_DRY, TILE_MISSING]);
  map.tiles[0].terrain = 'water';
  resetTileCache(cache, map);
  expect(tileClass(cache, 0, 0)).toBe(TILE_WET);
  expect(resetTileCache(cache, { width: 2.5, height: 1, tiles: [] }).width).toBe(0);
});
