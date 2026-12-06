import { describe, test, expect } from 'bun:test';
import { flatGame as makeFlatGame } from './helpers.js';
import { rctPieceGeometry, RCT_PIECES, RCT_SLOPES, allowedSlopes, steepAllowed, planRctPiece } from '../js/simulation/rctBuilder.js';
import { ROAD_TYPES } from '../js/config/roadTypes.js';
import { RAIL_TYPES } from '../js/config/railTypes.js';
import { deckCorners } from '../js/renderer/sprites/landBridge.js';

function flatGame() {
  const g = makeFlatGame(42);
  g.state.company.money = 1e8;
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass'; t.height = 1; t.road = 0; t.rail = 0;
    delete t.building; delete t.rshape; delete t.trees;
  }
  return g;
}
const T = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];

describe('per-piece allowed slopes', () => {
  test('straight -1..1 (steep by trait), arcs -1..1, tight/S-bend flat', () => {
    expect(allowedSlopes('straight', 'road', { roadType: 'street' })).toEqual([-2, -1, 0, 1, 2]);
    expect(allowedSlopes('straight', 'road', { roadType: 'highway' })).toEqual([-1, 0, 1]);
    expect(allowedSlopes('right_med')).toEqual([-1, 0, 1]);
    expect(allowedSlopes('left_wide')).toEqual([-1, 0, 1]);
    for (const id of ['left_tight', 'right_tight', 's_left', 's_right']) expect(allowedSlopes(id)).toEqual([0]);
    const c = { x: 10, y: 10, dir: 1, elev: 2 };
    expect(rctPieceGeometry(c, 'right_tight', 1).ok).toBe(false);
    expect(rctPieceGeometry(c, 's_left', -1).ok).toBe(false);
    expect(rctPieceGeometry(c, 'right_med', 2).ok).toBe(false); // steep is straight only
    expect(RCT_SLOPES.filter((s) => s.steep).map((s) => s.dz)).toEqual([-2, 2]);
    expect(RCT_PIECES.filter((p) => p.allowsSlope).map((p) => p.id).sort()).toEqual(['left_med', 'left_wide', 'right_med', 'right_wide', 'straight']);
  });
});

describe('curve ramps', () => {
  test('arc elevation per step: flat to the ramp tile, then exit level', () => {
    for (const [piece, n] of [['right_med', 5], ['right_wide', 7], ['left_wide', 7]]) {
      for (const dz of [1, -1]) {
        const g = rctPieceGeometry({ x: 10, y: 10, dir: 1, elev: 3 }, piece, dz);
        expect(g.ok).toBe(true);
        expect(g.steps.length).toBe(n);
        expect(g.nextCursor.elev).toBe(3 + dz);
        expect(g.steps[0].fromH).toBe(3);
        expect(g.steps[0].toH).toBe(3 + dz);
        for (const s of g.steps.slice(1)) { expect(s.fromH).toBe(3 + dz); expect(s.toH).toBe(3 + dz); }
      }
    }
  });
  test('placing a sloped arc builds one ramp tile and flat decks, undo restores, cost == dry run', () => {
    const g = flatGame();
    const c = { x: 12, y: 12, dir: 1, elev: 1 };
    const o = { layer: 'road', slope: 1, roadType: 'avenue' };
    const plan = g.planRctPiece(c, 'right_wide', o);
    expect(plan.ok).toBe(true);
    const m0 = g.state.company.money;
    const r = g.placeRctPiece(c, 'right_wide', o);
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(plan.cost);
    expect(m0 - g.state.company.money).toBe(plan.cost);
    expect(r.nextCursor.elev).toBe(2);
    const ramps = plan.tiles.filter((t) => t.ramp);
    expect(ramps.length).toBe(1);
    const rt = T(g, ramps[0].x, ramps[0].y);
    expect(deckCorners(rt)).toEqual([1, 2, 2, 1]); // heading east: same drawing as a straight ramp
    for (const t of plan.tiles.filter((q) => !q.ramp)) expect(T(g, t.x, t.y).bridgeDeck).toBe(2);
    g.undoRctPiece(r.undoRecord);
    expect(g.state.company.money).toBe(m0);
    for (const t of plan.tiles) expect(T(g, t.x, t.y).road | 0).toBe(0);
    for (const t of plan.tiles) expect(T(g, t.x, t.y).bridgeDeck).toBeUndefined();
  });
});

describe('steep slope trait', () => {
  test('trait table', () => {
    expect(ROAD_TYPES.filter((t) => t.steep).map((t) => t.id)).toEqual(['street', 'oneway', 'avenue']);
    expect(RAIL_TYPES[0].steep).toBe(false);
    expect(RAIL_TYPES[2].steep && RAIL_TYPES[3].steep).toBe(true);
    expect(steepAllowed('road', { roadType: 'highway' })).toBe(false);
    expect(steepAllowed('rail', { trk: 0 })).toBe(false);
  });
  test('steep builds only where the type allows it', () => {
    const g = flatGame();
    g.state.date.year = 2000;
    const c = { x: 12, y: 12, dir: 1, elev: 1 };
    expect(g.planRctPiece(c, 'straight', { layer: 'road', slope: 2, roadType: 'street' }).ok).toBe(true);
    const hw = g.planRctPiece(c, 'straight', { layer: 'road', slope: 2, roadType: 'highway' });
    expect(hw.ok).toBe(false);
    expect(hw.error).toMatch(/steep/i);
    expect(g.planRctPiece(c, 'straight', { layer: 'rail', slope: 2, trk: 0 }).ok).toBe(false);
    const mono = g.planRctPiece(c, 'straight', { layer: 'rail', slope: 2, trk: 2 });
    expect(mono.ok).toBe(true);
    expect(mono.nextCursor.elev).toBe(3);
    const r = g.placeRctPiece(c, 'straight', { layer: 'road', slope: -2, roadType: 'street' });
    expect(r.ok).toBe(false); // elev 1 -> -1: below sea level
    const up = g.placeRctPiece(c, 'straight', { layer: 'road', slope: 2, roadType: 'street' });
    expect(up.ok).toBe(true);
    expect(deckCorners(T(g, 12, 12))).toEqual([1, 3, 3, 1]);
  });
});

describe('auto tunnel / bridge (opts.auto)', () => {
  const hill = (g) => {
    for (const x of [12, 16]) T(g, x, 12).height = 2;
    for (const x of [13, 14, 15]) T(g, x, 12).height = 3;
  };
  const cur = { x: 12, y: 12, dir: 1, elev: 1 };
  const o = { layer: 'rail', slope: 0 };

  test('without auto the clip refusal stays (API default)', () => {
    const g = flatGame(); hill(g);
    const p = g.planRctPiece(cur, 'straight', o);
    expect(p.ok).toBe(false);
    expect(p.error).toMatch(/clips/);
  });
  test('auto tunnel through a hill: plan, place == plan cost, undo restores', () => {
    const g = flatGame(); hill(g);
    const plan = g.planRctPiece(cur, 'straight', { ...o, auto: true });
    expect(plan.ok).toBe(true);
    expect(plan.isTunnel).toBe(true);
    expect(plan.tiles.length).toBe(5);
    expect(plan.nextCursor).toEqual({ x: 17, y: 12, dir: 1, elev: 2 });
    const m0 = g.state.company.money;
    const r = g.placeRctPiece(cur, 'straight', { ...o, auto: true });
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(plan.cost);
    expect(m0 - g.state.company.money).toBe(plan.cost);
    expect(T(g, 14, 12).tunnel).toBe(1);
    expect(T(g, 12, 12).tunnelPortal).toBe(1);
    g.undoRctPiece(r.undoRecord);
    expect(g.state.company.money).toBe(m0);
    for (let x = 12; x <= 16; x++) {
      const t = T(g, x, 12);
      expect(t.rail | 0).toBe(0);
      expect(t.tunnel).toBeUndefined();
      expect(t.playerTunnel).toBeUndefined();
      expect(t.tunnelPortal).toBeUndefined();
    }
  });
  test('refusal kept when the clip is too deep or no exit portal exists', () => {
    const g = flatGame(); hill(g);
    T(g, 12, 12).height = 4; // clips by 3
    expect(g.planRctPiece(cur, 'straight', { ...o, auto: true }).error).toMatch(/clips/);
    const g2 = flatGame();
    for (let x = 12; x < 50; x++) T(g2, x, 12).height = x === 12 ? 2 : 3; // never comes back down
    const p = g2.planRctPiece(cur, 'straight', { ...o, auto: true });
    expect(p.ok).toBe(false);
    expect(p.error).toMatch(/clips/);
  });
  test('auto bridge over a valley: one plan spans to the far bank; cost == dry run; undo', () => {
    const g = flatGame();
    for (let x = 13; x <= 16; x++) { const t = T(g, x, 12); t.terrain = 'water'; t.height = 0; }
    T(g, 17, 12).height = 2;
    T(g, 12, 12).height = 1;
    const c = { x: 12, y: 12, dir: 1, elev: 2 }; // deck 1 level above the near bank
    const one = g.planRctPiece(c, 'straight', { layer: 'road', roadType: 'street' });
    expect(one.tiles.length).toBe(1);
    const opts = { layer: 'road', roadType: 'street', auto: true };
    const plan = g.planRctPiece(c, 'straight', opts);
    expect(plan.ok).toBe(true);
    expect(plan.autoBridge).toBe(true);
    expect(plan.tiles.length).toBe(5); // x = 12..16
    expect(plan.nextCursor).toEqual({ x: 17, y: 12, dir: 1, elev: 2 });
    const m0 = g.state.company.money;
    const r = g.placeRctPiece(c, 'straight', opts);
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(plan.cost);
    expect(m0 - g.state.company.money).toBe(plan.cost);
    for (let x = 12; x <= 16; x++) expect(T(g, x, 12).bridgeDeck).toBe(2);
    g.undoRctPiece(r.undoRecord);
    for (let x = 12; x <= 16; x++) expect(T(g, x, 12).bridgeDeck).toBeUndefined();
    expect(g.state.company.money).toBe(m0);
  });
  test('auto bridge falls back to one piece when the far bank is higher than the deck', () => {
    const g = flatGame();
    for (let x = 13; x <= 14; x++) { const t = T(g, x, 12); t.terrain = 'water'; t.height = 0; }
    T(g, 15, 12).height = 4;
    const p = planRctPiece(g.state, { x: 12, y: 12, dir: 1, elev: 2 }, 'straight', { layer: 'road', auto: true });
    expect(p.ok).toBe(true);
    expect(p.autoBridge).toBeUndefined();
    expect(p.tiles.length).toBe(1);
  });
});

describe('builder slope chips (lineDrag options)', () => {
  test('steep offered only for steep-capable road types; piece pick limits allowed slopes', async () => {
    const { createLineTool } = await import('../js/ui/tools/lineDrag.js');
    const game = flatGame();
    const app = { game, renderer: { overlay: {} }, exec() {}, ui: {} };
    const tool = createLineTool(app, { id: 'road', label: 'Road', layer: 'road', command: (g, ...a) => g.buildRoad(...a), tiles: (x0, y0) => [{ x: x0, y: y0 }] });
    tool.setOption('shape', 'curve');
    tool.setOption('roadType', 'street');
    expect(tool.getOptions().rctSteep).toBe(true);
    tool.setOption('roadType', 'highway');
    expect(tool.getOptions().rctSteep).toBe(false);
    tool.setOption('rctSlope', 2); // refused: highway has no steep trait
    expect(Math.abs(tool.getOptions().rctSlope)).toBeLessThan(2);
    tool.setOption('rctPiece', 'right_tight');
    expect(tool.getOptions().rctAllowed).toEqual([0]);
    tool.setOption('rctPiece', 'right_wide');
    expect(tool.getOptions().rctAllowed).toEqual([-1, 0, 1]);
  });
});
