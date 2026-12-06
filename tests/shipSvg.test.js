import { describe, test, expect } from 'bun:test';
import { binToAngle, HEADING_STEPS } from '../js/renderer/svg/isoAngle.js';
import { shipScene, vectorShipSprite, clearShipSprites, dockScene, shipDepotScene, buoyScene, vectorDockSprite, vectorShipDepotSprite, vectorBuoySprite } from '../js/renderer/svg/vehicles/shipSvg.js';

const MODELS = ['ship_ferry', 'ship_oiltanker', 'ship_cargo', 'ship_hydrofoil', 'ship_panamax', 'unknown'];
const SHIP_MODELS = MODELS.slice(0, 5);
const DIRS = [1, 2, 4, 8];

/** all numeric coordinates of a scene's path data */
function coords(scene) {
  const out = [];
  for (const it of scene.items) {
    const n = it.d.match(/-?\d+(\.\d+)?/g).map(Number);
    for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
  }
  return out;
}

describe('vector ships', () => {
  test('every model renders a bounded, finite scene in all 4 directions', () => {
    for (const m of MODELS) for (const d of DIRS) {
      const sc = shipScene(m, d);
      expect(sc.items.length).toBeGreaterThan(10);
      expect([sc.w, sc.h, sc.ax, sc.ay]).toEqual([56, 56, 28, 37]); // same box/anchor as sprites/ships.js
      for (const [x, y] of coords(sc)) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(-sc.ax - 0.6); expect(x).toBeLessThanOrEqual(sc.w - sc.ax + 0.6);
        expect(y).toBeGreaterThanOrEqual(-sc.ay - 0.6); expect(y).toBeLessThanOrEqual(sc.h - sc.ay + 0.6);
      }
    }
  });

  test('every ship model renders bounded, finite, 16-angle smooth rotation across all 16 headings', () => {
    for (const m of SHIP_MODELS) {
      const unique = new Set();
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const ang = binToAngle(bin);
        const sc = shipScene(m, 2, undefined, ang);
        expect(sc.bin).toBe(bin);
        expect(sc.items.length).toBeGreaterThan(10);
        expect([sc.w, sc.h, sc.ax, sc.ay]).toEqual([56, 56, 28, 37]);
        for (const [x, y] of coords(sc)) {
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(-sc.ax - 0.6); expect(x).toBeLessThanOrEqual(sc.w - sc.ax + 0.6);
          expect(y).toBeGreaterThanOrEqual(-sc.ay - 0.6); expect(y).toBeLessThanOrEqual(sc.h - sc.ay + 0.6);
        }
        unique.add(JSON.stringify(sc.items));
      }
      expect(unique.size).toBe(16);
    }
  });

  test('cardinal angleRad stays exact backward-compatible while diagonal headings render distinct rotated hulls', () => {
    const cardinalMap = [
      [0, 2],
      [Math.PI / 2, 4],
      [Math.PI, 8],
      [-Math.PI / 2, 1],
    ];
    for (const m of SHIP_MODELS) {
      const cardinalSet = new Set();
      for (const [ang, dir] of cardinalMap) {
        const byDir = JSON.stringify(shipScene(m, dir).items);
        const byAng = JSON.stringify(shipScene(m, 2, undefined, ang).items);
        expect(byAng).toBe(byDir);
        cardinalSet.add(byDir);
      }
      // Diagonal bins (e.g. bin 1, 2, 3) must not snap to any cardinal scene
      for (const bin of [1, 2, 3, 5, 6, 7]) {
        const diag = JSON.stringify(shipScene(m, 2, undefined, binToAngle(bin)).items);
        expect(cardinalSet.has(diag)).toBe(false);
      }
    }
  });

  test('the bow points along the travel direction', () => {
    // hull outline tip (local a = +L) lands at the screen extreme in the travel direction
    const tipX = (d) => Math.max(...coords(shipScene('ship_cargo', d)).map(([x]) => x));
    const minX = (d) => Math.min(...coords(shipScene('ship_cargo', d)).map(([x]) => x));
    // E (+u) and S (+v) are the screen-right / screen-left lower ends; the scene is mirrored between 2 and 8
    expect(tipX(2)).toBeCloseTo(-minX(8), 0);
    expect(JSON.stringify(shipScene('ship_cargo', 2).items)).not.toBe(JSON.stringify(shipScene('ship_cargo', 8).items));
  });

  test('player colour paints the hull; invalid colours fall back to the model hull', () => {
    const base = JSON.stringify(shipScene('ship_ferry', 2).items);
    expect(JSON.stringify(shipScene('ship_ferry', 2, '#e11d48').items)).not.toBe(base);
    expect(JSON.stringify(shipScene('ship_ferry', 2, 'nope').items)).toBe(base);
  });

  test('models differ (superstructure / cargo details)', () => {
    const seen = new Set(SHIP_MODELS.map((m) => JSON.stringify(shipScene(m, 2).items)));
    expect(seen.size).toBe(5);
  });

  test('no Path2D in bun: classic fallback (null sprite)', () => {
    expect(vectorShipSprite('ship_ferry', 2)).toBe(null);
    expect(vectorShipSprite('ship_ferry', 2, undefined, Math.PI / 4)).toBe(null);
    expect(() => clearShipSprites()).not.toThrow();
  });
});

describe('vector docks, ship depots and buoys', () => {
  const inside = (sc) => {
    for (const [x, y] of coords(sc)) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(-sc.ax - 0.6); expect(x).toBeLessThanOrEqual(sc.w - sc.ax + 0.6);
      expect(y).toBeGreaterThanOrEqual(-sc.ay - 0.6); expect(y).toBeLessThanOrEqual(sc.h - sc.ay + 0.6);
    }
  };
  test('same sprite boxes as sprites/ships.js and bounded geometry', () => {
    for (const w of ['N', 'E', 'S', 'W']) { const sc = dockScene(w); expect([sc.w, sc.h, sc.ax, sc.ay]).toEqual([64, 72, 32, 56]); inside(sc); }
    for (const d of DIRS) inside(shipDepotScene(d));
    inside(buoyScene());
  });
  test('the dock pier follows the water side', () => {
    const all = new Set(['N', 'E', 'S', 'W'].map((w) => JSON.stringify(dockScene(w).items)));
    expect(all.size).toBe(4);
  });
  test('no Path2D in bun: classic fallback (null sprites)', () => {
    expect(vectorDockSprite('S')).toBe(null);
    expect(vectorShipDepotSprite(4)).toBe(null);
    expect(vectorBuoySprite()).toBe(null);
  });
});
