import { describe, test, expect } from 'bun:test';
import {
  resolveParallelPolePlacement,
  drawParallelLightPole,
  drawParallelLightPolePools,
} from '../js/renderer/layers/lightPoles.js';
import { drawWarmEmissivePools } from '../js/renderer/layers/colorGradePass.js';
import { AXIS_BITS } from '../js/simulation/constants.js';

function makeMap(width = 16, height = 16) {
  return {
    width,
    height,
    tiles: new Array(width * height).fill(null).map(() => ({ height: 0 })),
  };
}

function setTile(map, x, y, patch) {
  map.tiles[y * map.width + x] = { height: 0, ...patch };
}

function createRecordingCtx() {
  const stack = [];
  const ops = [];
  return {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    saveCount: 0,
    restoreCount: 0,
    ops,
    save() {
      this.saveCount++;
      stack.push({
        globalCompositeOperation: this.globalCompositeOperation,
        globalAlpha: this.globalAlpha,
        fillStyle: this.fillStyle,
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
      });
      ops.push({ op: 'save' });
    },
    restore() {
      this.restoreCount++;
      const prev = stack.pop();
      if (prev) Object.assign(this, prev);
      ops.push({ op: 'restore' });
    },
    beginPath() {
      ops.push({ op: 'beginPath' });
    },
    moveTo(x, y) {
      ops.push({ op: 'moveTo', x, y });
    },
    lineTo(x, y) {
      ops.push({ op: 'lineTo', x, y });
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      ops.push({ op: 'quadraticCurveTo', cpx, cpy, x, y });
    },
    arc(x, y, r, s, e) {
      ops.push({ op: 'arc', x, y, r, s, e });
    },
    ellipse(x, y, rx, ry, rot, s, e) {
      ops.push({ op: 'ellipse', x, y, rx, ry, rot, s, e });
    },
    fill() {
      ops.push({ op: 'fill', fillStyle: this.fillStyle, alpha: this.globalAlpha, gco: this.globalCompositeOperation });
    },
    stroke() {
      ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const grad = { type: 'radial', x0, y0, r0, x1, y1, r1, stops: [] };
      grad.addColorStop = (offset, color) => { grad.stops.push({ offset, color }); };
      ops.push({ op: 'createRadialGradient', grad });
      return grad;
    },
  };
}

describe('resolveParallelPolePlacement', () => {
  test('returns null for single isolated road or single rail track', () => {
    const map = makeMap(12, 12);
    for (let x = 2; x <= 8; x++) {
      setTile(map, x, 3, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 7, { rail: AXIS_BITS.x });
    }

    for (let x = 2; x <= 8; x++) {
      expect(resolveParallelPolePlacement(map, x, 3)).toBeNull();
      expect(resolveParallelPolePlacement(map, x, 7)).toBeNull();
    }
  });

  test('places staggered outer-shoulder poles on 2 parallel paved road tiles (x-axis and y-axis)', () => {
    const map = makeMap(12, 12);
    // East-West 2-lane parallel avenue at y=4 and y=5
    for (let x = 2; x <= 7; x++) {
      setTile(map, x, 4, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 5, { road: AXIS_BITS.x, roadType: 'avenue' });
    }

    // y=4 has neighbor at y=5 (side = -1 -> outer north shoulder), places on even x
    const p42 = resolveParallelPolePlacement(map, 2, 4);
    expect(p42).toEqual({
      x: 2,
      y: 4,
      px: 2,
      py: 4 - 0.44,
      side: -1,
      kind: 'road',
      dirX: 0,
      dirY: -1,
    });
    expect(resolveParallelPolePlacement(map, 3, 4)).toBeNull();

    // y=5 has neighbor at y=4 (side = +1 -> outer south shoulder), places on odd x
    expect(resolveParallelPolePlacement(map, 2, 5)).toBeNull();
    const p53 = resolveParallelPolePlacement(map, 3, 5);
    expect(p53).toEqual({
      x: 3,
      y: 5,
      px: 3,
      py: 5 + 0.44,
      side: 1,
      kind: 'road',
      dirX: 0,
      dirY: 1,
    });

    // North-South 2-lane parallel town road at x=9 and x=10
    for (let y = 2; y <= 6; y++) {
      setTile(map, 9, y, { road: AXIS_BITS.y, owner: 'town' });
      setTile(map, 10, y, { road: AXIS_BITS.y, owner: 'town' });
    }
    const p92 = resolveParallelPolePlacement(map, 9, 2);
    expect(p92).toEqual({
      x: 9,
      y: 2,
      px: 9 - 0.44,
      py: 2,
      side: -1,
      kind: 'road',
      dirX: -1,
      dirY: 0,
    });
    const p103 = resolveParallelPolePlacement(map, 10, 3);
    expect(p103).toEqual({
      x: 10,
      y: 3,
      px: 10 + 0.44,
      py: 3,
      side: 1,
      kind: 'road',
      dirX: 1,
      dirY: 0,
    });
  });

  test('places staggered outer-shoulder poles on 2 parallel rail tracks and shifts 0.15 axially on tile.elec', () => {
    const map = makeMap(12, 12);
    for (let x = 2; x <= 7; x++) {
      setTile(map, x, 4, { rail: AXIS_BITS.x, elec: x >= 4 });
      setTile(map, x, 5, { rail: AXIS_BITS.x, elec: x >= 4 });
    }

    const plainRail = resolveParallelPolePlacement(map, 2, 4);
    expect(plainRail).toEqual({
      x: 2,
      y: 4,
      px: 2,
      py: 4 - 0.44,
      side: -1,
      kind: 'rail',
      dirX: 0,
      dirY: -1,
    });

    const elecRailNorth = resolveParallelPolePlacement(map, 4, 4);
    expect(elecRailNorth).toEqual({
      x: 4,
      y: 4,
      px: 4.15,
      py: 4 - 0.44,
      side: -1,
      kind: 'rail',
      dirX: 0,
      dirY: -1,
    });

    const elecRailSouth = resolveParallelPolePlacement(map, 5, 5);
    expect(elecRailSouth).toEqual({
      x: 5,
      y: 5,
      px: 5.15,
      py: 5 + 0.44,
      side: 1,
      kind: 'rail',
      dirX: 0,
      dirY: 1,
    });
  });

  test('shifts pole axially by ±0.28 when tile.signal is set instead of leaving a 4-tile dark gap', () => {
    const map = makeMap(12, 12);
    for (let x = 2; x <= 7; x++) {
      setTile(map, x, 4, { rail: AXIS_BITS.x, signal: x === 4 });
      setTile(map, x, 5, { rail: AXIS_BITS.x, elec: x === 5, signal: x === 5 });
    }

    const sigNorth = resolveParallelPolePlacement(map, 4, 4);
    expect(sigNorth).not.toBeNull();
    expect(Math.abs(sigNorth.px - 4)).toBeCloseTo(0.28, 6);
    expect(sigNorth.py).toBeCloseTo(4 - 0.44, 6);
    expect(sigNorth.kind).toBe('rail');

    const sigSouthElec = resolveParallelPolePlacement(map, 5, 5);
    expect(sigSouthElec).not.toBeNull();
    expect(Math.abs(sigSouthElec.px - 5)).toBeCloseTo(0.28, 6);
    expect(sigSouthElec.py).toBeCloseTo(5 + 0.44, 6);

    // Y-axis rail signal shifts along Y
    for (let y = 2; y <= 6; y++) {
      setTile(map, 9, y, { rail: AXIS_BITS.y, signal: y === 4 });
      setTile(map, 10, y, { rail: AXIS_BITS.y });
    }
    const sigY = resolveParallelPolePlacement(map, 9, 4);
    expect(sigY).not.toBeNull();
    expect(sigY.px).toBeCloseTo(9 - 0.44, 6);
    expect(Math.abs(sigY.py - 4)).toBeCloseTo(0.28, 6);
  });

  test('skips level crossings, tunnels, bridge ramps, aqueducts, buildings, and non-bridge water', () => {
    const map = makeMap(14, 10);
    for (let x = 1; x <= 12; x++) {
      setTile(map, x, 4, { rail: AXIS_BITS.x });
      setTile(map, x, 5, { rail: AXIS_BITS.x });
    }

    // Inject blocked tiles on even x along y=4 (which would otherwise place a pole)
    setTile(map, 2, 4, { rail: AXIS_BITS.x, road: AXIS_BITS.y }); // level crossing
    setTile(map, 4, 4, { rail: AXIS_BITS.x, tunnel: 1 });          // tunnel
    setTile(map, 6, 4, { rail: AXIS_BITS.x, bridgeRamp: 1 });      // bridge ramp
    setTile(map, 8, 4, { rail: AXIS_BITS.x, aqueduct: 1 });        // aqueduct
    setTile(map, 12, 4, { rail: AXIS_BITS.x, building: { type: 'station' } }); // building

    expect(resolveParallelPolePlacement(map, 2, 4)).toBeNull();
    expect(resolveParallelPolePlacement(map, 4, 4)).toBeNull();
    expect(resolveParallelPolePlacement(map, 6, 4)).toBeNull();
    expect(resolveParallelPolePlacement(map, 8, 4)).toBeNull();
    expect(resolveParallelPolePlacement(map, 12, 4)).toBeNull();

    // Non-bridge water tile check
    setTile(map, 1, 8, { terrain: 'water', rail: AXIS_BITS.x });
    setTile(map, 1, 9, { terrain: 'water', rail: AXIS_BITS.x });
    expect(resolveParallelPolePlacement(map, 1, 8)).toBeNull();
  });

  test('places parapet-mounted lamps on parallel bridge decks (bridgeDeck, overBridge, gradeSep) including over water', () => {
    const map = makeMap(12, 10);
    for (let x = 1; x <= 8; x++) {
      setTile(map, x, 4, { rail: AXIS_BITS.x, bridgeDeck: 2, terrain: 'water' });
      setTile(map, x, 5, { rail: AXIS_BITS.x, bridgeDeck: 2, terrain: 'water' });
    }
    setTile(map, 4, 4, { rail: AXIS_BITS.x, overBridge: 1 });
    setTile(map, 4, 5, { rail: AXIS_BITS.x, overBridge: 1 });
    setTile(map, 6, 4, { road: AXIS_BITS.x, avenue: 1, gradeSep: 1 });
    setTile(map, 6, 5, { road: AXIS_BITS.x, avenue: 1, gradeSep: 1 });

    const deckPole = resolveParallelPolePlacement(map, 2, 4);
    expect(deckPole).toEqual({
      x: 2,
      y: 4,
      px: 2,
      py: 4 - 0.44,
      side: -1,
      kind: 'rail',
      dirX: 0,
      dirY: -1,
      bridge: true,
    });

    const overPole = resolveParallelPolePlacement(map, 4, 4);
    expect(overPole).not.toBeNull();
    expect(overPole.bridge).toBe(true);

    const gradeSepPole = resolveParallelPolePlacement(map, 6, 4);
    expect(gradeSepPole).not.toBeNull();
    expect(gradeSepPole.bridge).toBe(true);
    expect(gradeSepPole.kind).toBe('road');
  });

  test('places twin-arm median poles on the center seam of 4-lane paved roads', () => {
    const map = makeMap(12, 12);
    for (let x = 2; x <= 7; x++) {
      setTile(map, x, 2, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 3, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 4, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 5, { road: AXIS_BITS.x, avenue: 1 });
    }

    // Outer shoulders
    expect(resolveParallelPolePlacement(map, 2, 2)?.median).toBeUndefined();
    expect(resolveParallelPolePlacement(map, 3, 5)?.median).toBeUndefined();

    // Center seam: y=3 has !hasNeg2 && hasNeg && hasPos, staggered on even x
    const medianEven = resolveParallelPolePlacement(map, 2, 3);
    expect(medianEven).toEqual({
      x: 2,
      y: 3,
      px: 2,
      py: 3.5,
      side: 1,
      kind: 'road',
      dirX: 0,
      dirY: 1,
      median: true,
    });
    expect(resolveParallelPolePlacement(map, 3, 3)).toBeNull();

    // Adjacent interior tile y=4 has hasNeg2=true, so it does not double-place
    expect(resolveParallelPolePlacement(map, 2, 4)).toBeNull();
    expect(resolveParallelPolePlacement(map, 3, 4)).toBeNull();
  });
});

describe('drawParallelLightPole & drawParallelLightPolePools', () => {
  test('drawParallelLightPole emits valid Canvas 2D draw calls with balanced save/restore', () => {
    const map = makeMap(10, 10);
    for (let x = 1; x <= 6; x++) {
      setTile(map, x, 4, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 5, { road: AXIS_BITS.x, avenue: 1 });
    }

    const ctx = createRecordingCtx();
    const res = drawParallelLightPole(ctx, map.tiles[4 * 10 + 2], map, 2, 4, 0, 0, null, 0.8);

    expect(res).not.toBeNull();
    expect(res.kind).toBe('road');
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);

    const fills = ctx.ops.filter((o) => o.op === 'fill');
    const strokes = ctx.ops.filter((o) => o.op === 'stroke');
    expect(fills.some((f) => f.fillStyle === 'rgba(20, 30, 52, 0.36)')).toBe(true);
    expect(fills.some((f) => f.fillStyle === '#e0a12b')).toBe(true);
    expect(strokes.some((s) => s.strokeStyle === '#23201c')).toBe(true);
    expect(strokes.some((s) => s.strokeStyle === '#4a443c')).toBe(true);
    expect(ctx.ops.some((o) => o.op === 'quadraticCurveTo')).toBe(true);
    expect(ctx.ops.some((o) => o.op === 'ellipse')).toBe(true);
  });

  test('drawParallelLightPole renders shorter 10.5px parapet lamps on parallel bridge decks using surfaceH', () => {
    const map = makeMap(10, 10);
    for (let x = 1; x <= 6; x++) {
      setTile(map, x, 4, { rail: AXIS_BITS.x, bridgeDeck: 2, terrain: 'water' });
      setTile(map, x, 5, { rail: AXIS_BITS.x, bridgeDeck: 2, terrain: 'water' });
    }

    let surfaceHCalls = 0;
    const heights = {
      surfaceH(px, py, kind) {
        surfaceHCalls++;
        expect(kind).toBe('rail');
        return 2.5;
      },
    };

    const ctx = createRecordingCtx();
    const res = drawParallelLightPole(ctx, map.tiles[4 * 10 + 2], map, 2, 4, 0, 0, heights, 0.9);

    expect(res).not.toBeNull();
    expect(res.bridge).toBe(true);
    expect(res.postH).toBe(10.5);
    expect(surfaceHCalls).toBe(1);
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);
  });

  test('drawParallelLightPole renders twin-arm median lamps with two opposite lanterns and balanced save/restore', () => {
    const map = makeMap(10, 10);
    for (let x = 1; x <= 6; x++) {
      setTile(map, x, 2, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 3, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 4, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 5, { road: AXIS_BITS.x, avenue: 1 });
    }

    const ctx = createRecordingCtx();
    const res = drawParallelLightPole(ctx, map.tiles[3 * 10 + 2], map, 2, 3, 0, 0, null, 0.9);

    expect(res).not.toBeNull();
    expect(res.median).toBe(true);
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);

    const curves = ctx.ops.filter((o) => o.op === 'quadraticCurveTo');
    expect(curves.length).toBe(2);
    const brassCaps = ctx.ops.filter((o) => o.op === 'fill' && o.fillStyle === '#e0a12b');
    expect(brassCaps.length).toBe(2);

    const emitted = [];
    const pools = drawParallelLightPolePools(
      ctx,
      map,
      null,
      { x0: 2, x1: 2, y0: 3, y1: 3 },
      0.9,
      (c, cx, cy, radius, rgb, alpha) => {
        emitted.push({ cx, cy, radius, rgb, alpha });
        return true;
      },
    );
    // Per lantern arm: halo (r 11.5) + ground spill (r 22) + asphalt core (r 9, strength > 0.2) = 3 pools; 2 arms on a median pole.
    expect(pools).toBe(6);
    expect(emitted.filter((e) => e.radius === 11.5).length).toBe(2);
    expect(emitted.filter((e) => e.radius === 22).length).toBe(2);
    expect(emitted.filter((e) => e.radius === 9).length).toBe(2);
  });

  test('drawParallelLightPolePools emits warm halos and ground spill pools when emissiveStrength > 0.05', () => {
    const map = makeMap(10, 10);
    for (let x = 2; x <= 5; x++) {
      setTile(map, x, 4, { rail: AXIS_BITS.x });
      setTile(map, x, 5, { rail: AXIS_BITS.x });
    }
    // Visible poles: (2,4), (4,4) on north shoulder; (3,5), (5,5) on south shoulder -> 4 poles x 3 pools = 12
    const ctx = createRecordingCtx();
    const emitted = [];
    const mockDrawRadial = (c, cx, cy, radius, rgb, alpha) => {
      emitted.push({ cx, cy, radius, rgb, alpha });
      return true;
    };

    expect(drawParallelLightPolePools(ctx, map, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 0.02, mockDrawRadial)).toBe(0);

    const count = drawParallelLightPolePools(ctx, map, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 0.9, mockDrawRadial);
    expect(count).toBe(12);
    expect(emitted.filter((e) => e.radius === 11.5 && e.rgb[0] === 245 && e.rgb[1] === 212 && e.rgb[2] === 162).length).toBe(4);
    expect(emitted.filter((e) => e.radius === 22 && e.rgb[0] === 224 && e.rgb[1] === 161 && e.rgb[2] === 43).length).toBe(4);
    expect(emitted.filter((e) => e.radius === 9 && e.rgb[0] === 255 && e.rgb[1] === 232 && e.rgb[2] === 180).length).toBe(4);
  });

  test('colorGradePass drawWarmEmissivePools includes parallel light pole pools with lighter blending', () => {
    const map = makeMap(10, 10);
    for (let x = 2; x <= 3; x++) {
      setTile(map, x, 4, { road: AXIS_BITS.x, avenue: 1 });
      setTile(map, x, 5, { road: AXIS_BITS.x, avenue: 1 });
    }
    const state = { map, nationBuildings: [], vehicles: [] };
    const ctx = createRecordingCtx();

    const res = drawWarmEmissivePools(ctx, state, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, { emissiveStrength: 1.0 }, null, 0);
    // (2,4) and (3,5) -> 2 poles * 3 pools (halo, spill, core) = 6 pools
    expect(res).toEqual({ poolsDrawn: 6 });
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);
    const fills = ctx.ops.filter((o) => o.op === 'fill');
    expect(fills.length).toBe(6);
    for (const f of fills) {
      expect(f.gco).toBe('lighter');
    }
  });
});
