import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bridgeFamily, bridgeDeckHalfWidth, isPierTile, bridgeSpan, suspensionCableRise, archRise,
  drawBridgeVectorBack, drawBridgeVectorFront, PIER_EVERY,
} from '../js/renderer/sprites/bridgeVector.js';
import { carriageHalfWidth } from '../js/config/roadTypes.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Recording 2D context: every drawing call is kept in ops (no pixels). */
function mockCtx() {
  const ops = [];
  const rec = (op, extra = {}) => ops.push({ op, ...extra });
  return {
    ops,
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
    save() { rec('save'); }, restore() { rec('restore'); },
    beginPath() { rec('beginPath'); }, closePath() { rec('closePath'); },
    moveTo(x, y) { rec('moveTo', { x, y }); }, lineTo(x, y) { rec('lineTo', { x, y }); },
    fill() { rec('fill', { fillStyle: this.fillStyle }); },
    stroke() { rec('stroke', { strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    fillRect(x, y, w, h) { rec('fillRect', { x, y, w, h }); },
    ellipse(x, y, rx, ry) { rec('ellipse', { x, y, rx, ry }); },
    drawImage() { rec('drawImage'); },
    arc() { rec('arc'); }, clip() {}, translate() {}, scale() {}, transform() {}, setTransform() {},
    getTransform() { return {}; },
  };
}

/** Straight bridge of n tiles along axis (dx,dy) starting at (x0,y0) over water or land. */
function makeMap({ n = 6, bridgeType = 'concrete', road = 5, rail = 0, lanes = 6, water = true, surface, ramp = false } = {}, dx = 0, dy = 1, x0 = 4, y0 = 4) {
  const W = 16, H = 16;
  const tiles = [];
  for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'land', height: 0 });
  for (let k = 0; k < n; k++) {
    const x = x0 + dx * k, y = y0 + dy * k;
    const t = tiles[y * W + x];
    t.bridgeDeck = 2;
    t.bridgeType = bridgeType;
    t.road = road; t.rail = rail; t.roadLanes = lanes;
    if (water) { t.terrain = 'water'; t.waterH = 0; }
    if (surface) t.roadSurface = surface;
    if (ramp && (k === 0)) t.bridgeRamp = { dir: 0, fromH: 0, toH: 2 };
  }
  const heights = { tileCorners: () => [0, 0, 0, 0] };
  return { width: W, height: H, tiles, heights };
}

describe('pure geometry', () => {
  test('deck half width grows with lanes and covers the carriageway', () => {
    const two = bridgeDeckHalfWidth({ road: 5, roadLanes: 2 });
    const six = bridgeDeckHalfWidth({ road: 5, roadLanes: 6 });
    expect(two).toBeLessThan(six);
    expect(six).toBeGreaterThanOrEqual(carriageHalfWidth(6));
    expect(two).toBeGreaterThanOrEqual(carriageHalfWidth(2));
  });

  test('rail deck uses a fixed ballast width', () => {
    expect(bridgeDeckHalfWidth({ rail: 5, road: 0 })).toBeGreaterThan(0.05);
    expect(bridgeDeckHalfWidth({ rail: 5, road: 0 })).toBeLessThan(0.2);
  });

  test('families map bridge ids; missing id is concrete', () => {
    expect(bridgeFamily(undefined)).toBe('concrete');
    expect(bridgeFamily('wooden')).toBe('timber');
    expect(bridgeFamily('concrete')).toBe('concrete');
    expect(bridgeFamily('suspension_concrete')).toBe('concrete');
    expect(bridgeFamily('girder_steel')).toBe('steel');
    expect(bridgeFamily('cantilever_steel_3')).toBe('steel');
    expect(bridgeFamily('suspension_steel_2')).toBe('suspension');
    expect(bridgeFamily('tubular_silicon')).toBe('tubular');
  });

  test('piers: every 2nd tile concrete, every tile timber, every 3rd steel', () => {
    const pattern = (fam) => [0, 1, 2, 3, 4, 5, 6].map((k) => isPierTile(fam, k));
    expect(pattern('concrete')).toEqual([true, false, true, false, true, false, true]);
    expect(pattern('timber').every(Boolean)).toBe(true);
    expect(pattern('steel')).toEqual([true, false, false, true, false, false, true]);
    expect(PIER_EVERY.suspension).toBe(0);
  });

  test('span extent walks neighbour deck tiles on a straight bridge', () => {
    const m = makeMap({ n: 4 }, 1, 0, 2, 3);
    const s = bridgeSpan(m, 3, 3, 1, 0);
    expect(s.first).toEqual([2, 3]);
    expect(s.last).toEqual([5, 3]);
    expect(s.count).toBe(4);
    expect(s.index).toBe(1);
  });

  test('cable rise is pylon height at the ends and sag at mid span; arch is the reverse', () => {
    expect(suspensionCableRise(0)).toBeCloseTo(5.5);
    expect(suspensionCableRise(1)).toBeCloseTo(5.5);
    expect(suspensionCableRise(0.5)).toBeCloseTo(0.8);
    expect(archRise(0)).toBeCloseTo(0);
    expect(archRise(0.5)).toBeCloseTo(4.5);
  });
});

describe('drawing smoke tests (mock context)', () => {
  const families = ['wooden', 'concrete', 'girder_steel', 'suspension_steel', 'tubular_steel'];
  for (const type of families) {
    for (const water of [true, false]) {
      test(`${type} road deck over ${water ? 'water' : 'land'} draws without throwing`, () => {
        const m = makeMap({ bridgeType: type, water, n: 5 }, 0, 1, 4, 4);
        const ctxB = mockCtx(), ctxF = mockCtx();
        for (let k = 0; k < 5; k++) {
          const t = m.tiles[(4 + k) * 16 + 4];
          const sx = (4 - (4 + k)) * 32;
          const sy = (4 + 4 + k) * 16;
          drawBridgeVectorBack(ctxB, t, sx, sy, m.heights, m, 4, 4 + k);
          drawBridgeVectorFront(ctxF, t, sx, sy, m.heights, m, 4, 4 + k);
        }
        expect(ctxB.ops.length).toBeGreaterThan(10);
        expect(ctxF.ops.length).toBeGreaterThan(0);
      });
    }
  }

  test('rail deck draws ballast and rails without the road ribbon', () => {
    const m = makeMap({ bridgeType: 'girder_steel', road: 0, rail: 5, water: false, n: 3 }, 0, 1, 4, 4);
    const c = mockCtx();
    drawBridgeVectorBack(c, m.tiles[5 * 16 + 4], 0, 0, m.heights, m, 4, 5);
    expect(c.ops.some((o) => o.op === 'fill')).toBe(true);
    expect(c.ops.some((o) => o.op === 'drawImage')).toBe(false);
  });

  test('timber deck with no surface uses plank lines; no drawImage calls anywhere', () => {
    const m = makeMap({ bridgeType: 'wooden', n: 3 }, 1, 0, 4, 4);
    const c = mockCtx();
    drawBridgeVectorBack(c, m.tiles[4 * 16 + 5], 0, 0, m.heights, m, 5, 4);
    expect(c.ops.filter((o) => o.op === 'stroke').length).toBeGreaterThan(5);
    expect(c.ops.some((o) => o.op === 'drawImage')).toBe(false);
  });

  test('ramp tile draws the slope abutment without throwing', () => {
    const m = makeMap({ bridgeType: 'concrete', ramp: true, n: 3 }, 0, 1, 4, 4);
    const c = mockCtx();
    expect(() => drawBridgeVectorBack(c, m.tiles[4 * 16 + 4], 0, 0, m.heights, m, 4, 4)).not.toThrow();
  });

  test('non-bridge tiles draw nothing', () => {
    const c = mockCtx();
    drawBridgeVectorBack(c, { terrain: 'land' }, 0, 0, null, null, 0, 0);
    drawBridgeVectorFront(c, { terrain: 'land' }, 0, 0, null, null, 0, 0);
    expect(c.ops.length).toBe(0);
  });

  test('module never imports the OpenGFX pack blit (modern path cannot use drawDeckBack)', () => {
    const src = readFileSync(resolve(ROOT, 'js/renderer/sprites/bridgeVector.js'), 'utf8');
    expect(src).not.toMatch(/import[^;]*pack\//);
  });
});
