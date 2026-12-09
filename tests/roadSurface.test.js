import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { ROAD_SURFACES, roadSurfaceOf, bestRoadSurface, surfaceRank, roadSurfaceSpeedCap, roadSurfaceLabel } from '../js/simulation/roadSurface.js';

const X1 = 22; // x 23..25 is water for seed 12 (frontier map)
function street(g) {
  g.state.company.money = 1e9;
  return g.buildRoad(5, 14, X1, 14, {});
}
function surfacesAt(g) {
  const out = [];
  for (let x = 5; x <= X1; x++) {
    const t = g.state.map.tiles[14 * g.state.map.width + x];
    if (t.road) out.push(roadSurfaceOf(t));
  }
  return out;
}

describe('road surfaces', () => {
  test('catalog and rank', () => {
    expect(ROAD_SURFACES.map((s) => s.id)).toEqual(['dirt', 'cobble', 'asphalt']);
    expect(surfaceRank('dirt')).toBe(0);
    expect(surfaceRank('asphalt')).toBe(2);
    expect(Object.isFrozen(ROAD_SURFACES)).toBe(true);
  });

  test('nation mode: dirt -> cobble -> asphalt by research, never downgrade', () => {
    const g = Game.create({ seed: 12, width: 64, height: 64, nationMode: true, frontier: true });
    expect(bestRoadSurface(g.state)).toBe('dirt');
    street(g);
    expect(surfacesAt(g).length).toBeGreaterThan(0);
    expect(surfacesAt(g).every((s) => s === 'dirt')).toBe(true);
    expect(roadSurfaceSpeedCap(g.state.map.tiles[14 * g.state.map.width + 5])).toBe(25);
    g.state.nation.unlocked.push('masonry_roads');
    expect(bestRoadSurface(g.state)).toBe('cobble');
    street(g);
    expect(surfacesAt(g).every((s) => s === 'cobble')).toBe(true);
    g.state.nation.unlocked.push('internal_combustion');
    street(g);
    expect(surfacesAt(g).every((s) => s === 'asphalt')).toBe(true);
    // downgrade attempt: research removed, rebuilding must not lower the surface
    g.state.nation.unlocked = ['masonry_roads'];
    street(g);
    expect(surfacesAt(g).every((s) => s === 'asphalt')).toBe(true);
  });

  test('classic game: no field written, surface asphalt', () => {
    const g = Game.create({ seed: 12, width: 64, height: 64 });
    g.state.company.money = 1e9;
    let r = null;
    for (let y = 2; y < 62 && !(r && r.ok); y++) r = g.buildRoad(2, y, 20, y, {});
    expect(r.ok).toBe(true);
    const t = g.state.map.tiles[g.state.map.tiles.findIndex((q) => q.road)];
    expect(t.road).toBeTruthy();
    expect('roadSurface' in t).toBe(false);
    expect(roadSurfaceOf(t)).toBe('asphalt');
    expect(roadSurfaceSpeedCap(t)).toBe(Infinity);
    expect(roadSurfaceLabel(g.state)).toBe('Asphalt road');
  });

  test('label and speed caps', () => {
    const g = Game.create({ seed: 12, width: 64, height: 64, nationMode: true, frontier: true });
    expect(roadSurfaceLabel(g.state)).toBe('Dirt track (max 25 km/h)');
    expect(roadSurfaceSpeedCap({ road: 1, roadSurface: 'cobble' })).toBe(45);
    expect(roadSurfaceSpeedCap({ road: 1, roadSurface: 'asphalt' })).toBe(Infinity);
    expect(roadSurfaceSpeedCap({ road: 1 })).toBe(Infinity);
    expect(roadSurfaceOf({ road: 0, roadSurface: 'dirt' })).toBe(null);
  });
});
