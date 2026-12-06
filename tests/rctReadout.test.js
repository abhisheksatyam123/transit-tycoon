import { describe, test, expect } from 'bun:test';
import { rctReadout } from '../js/ui/windows/rctReadout.js';
import { openRoadBuilder } from '../js/ui/windows/roadBuilder.js';
import { openRailBuilder } from '../js/ui/windows/railBuilder.js';
import { flatGame } from './helpers.js';

describe('rctReadout', () => {
  test('valid plan: cost text, enabled, ghost = plan tiles', () => {
    const r = rctReadout({ ok: true, cost: 1234, tiles: [{ x: 1, y: 2, bits: 3 }, { x: 2, y: 2 }] });
    expect(r.text).toMatch(/^Cost: .*1,?234/);
    expect(r.disabled).toBe(false);
    expect(r.ghostTiles).toEqual([{ x: 1, y: 2 }, { x: 2, y: 2 }]);
  });
  test('invalid plan: error text, disabled, bad tiles', () => {
    const r = rctReadout({ ok: false, error: 'Blocked', badTiles: [{ x: 5, y: 6, z: 1 }] });
    expect(r.text).toBe("Can't build: Blocked");
    expect(r.disabled).toBe(true);
    expect(r.ghostTiles).toEqual([{ x: 5, y: 6 }]);
  });
  test('no plan is disabled', () => { expect(rctReadout(null).disabled).toBe(true); });
  test('real plan matches readout', () => {
    const pl = flatGame().planRctPiece({ x: 10, y: 10, dir: 1, elev: 0 }, 'straight', { layer: 'road', slope: 0 });
    const r = rctReadout(pl);
    expect(r.disabled).toBe(!pl.ok);
    if (pl.ok) expect(r.ghostTiles.length).toBe(pl.tiles.length);
  });
  test('closing the builder windows clears overlay.preview', () => {
    for (const open of [openRoadBuilder, openRailBuilder]) {
      let spec;
      const app = { game: flatGame(), renderer: { overlay: { preview: { tiles: [] } } },
        wm: { open(id, s) { spec = s; return { body: {}, spec: s }; } }, tool: null };
      try { open(app); } catch { /* build() needs DOM; spec captured before */ }
      expect(typeof spec.onClose).toBe('function');
      spec.onClose();
      expect(app.renderer.overlay.preview).toBeNull();
    }
  });
});
