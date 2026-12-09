import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { packState } from '../js/renderer/pack/state.js';
import { drawDeckBack, drawPillarColumn, drawBridgeGroundShadow } from '../js/renderer/pack/bridgeDeck.js';
import { drawLandBridgeBack, drawLandBridgeFront } from '../js/renderer/sprites/landBridge.js';
import { lanternGlobeColor, drawParallelLightPole, drawParallelLightPolePools } from '../js/renderer/layers/lightPoles.js';
import { drawRails } from '../js/renderer/sprites/transport.js';
import { U, railRibbonItems } from '../js/renderer/svg/infrastructure/railSvg.js';
import { COLORS, junctionItems } from '../js/renderer/svg/infrastructure/roadSvg.js';
import { railStationScene, stopScene } from '../js/renderer/svg/infrastructure/stationSvg.js';
import { drawStationLife } from '../js/renderer/layers/streetLife.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function makeRecordingCtx(minimal = false) {
  const ops = [];
  const ctx = {
    ops,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    quadraticCurveTo(cx, cy, x, y) { ops.push({ op: 'quadraticCurveTo', cx, cy, x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r, fillStyle: this.fillStyle }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    drawImage() { ops.push({ op: 'drawImage' }); },
    clip() {},
    translate() {},
    scale() {},
    transform() {},
    setTransform() {},
  };
  if (!minimal) {
    ctx.closePath = () => { ops.push({ op: 'closePath' }); };
    ctx.ellipse = (x, y, rx, ry) => { ops.push({ op: 'ellipse', x, y, rx, ry, fillStyle: ctx.fillStyle }); };
    ctx.setLineDash = (d) => { ops.push({ op: 'setLineDash', dash: d }); };
  }
  return ctx;
}

function withMockCanvas(fn) {
  const savedDoc = globalThis.document;
  const savedDpr = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 1;
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return {};
      const ctx = makeRecordingCtx();
      return { width: 0, height: 0, ops: ctx.ops, getContext: () => ctx };
    },
  };
  try {
    return fn();
  } finally {
    globalThis.document = savedDoc;
    globalThis.devicePixelRatio = savedDpr;
  }
}

describe('Wave 38 — 1. OpenGFX Bridge Deck Shadows & 3-Tone Chamfered Piers', () => {
  test('drawDeckBack emits ground shadow ribbon before pillars/deck and passes isWater to drawPillarColumn', () => {
    const savedPack = packState.pack;
    const dummyImg = { width: 32, height: 32 };
    packState.pack = {
      atlases: [dummyImg],
      sprites: {
        2493: [0, 0, 0, 32, 32, 0, 0, 0],
        2505: [0, 0, 0, 32, 32, 0, 0, 0],
      },
    };
    try {
      const landCtx = makeRecordingCtx();
      const landTile = { bridgeDeck: 3, rail: 5, terrain: 'grass' };
      const okLand = drawDeckBack(landCtx, landTile, 100, 100, [0, 0, 0, 0]);
      expect(okLand).toBe(true);

      const shadowIdx = landCtx.ops.findIndex((o) => o.op === 'fill' && o.fillStyle === 'rgba(12, 18, 28, 0.24)');
      const firstImgIdx = landCtx.ops.findIndex((o) => o.op === 'drawImage');
      expect(shadowIdx).toBeGreaterThanOrEqual(0);
      expect(firstImgIdx).toBeGreaterThan(shadowIdx);

      // 3-tone chamfered pier shaft (#cbd5e1, #94a3b8, #64748b), 1.2px AO band, hammerhead cap, land shadow
      expect(landCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#cbd5e1')).toBe(true);
      expect(landCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#94a3b8' && Math.abs(o.w - 4.4) < 1e-6)).toBe(true);
      expect(landCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#64748b')).toBe(true);
      expect(landCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === 'rgba(15, 23, 42, 0.30)' && Math.abs(o.h - 1.2) < 1e-6)).toBe(true);
      expect(landCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === 'rgba(15, 23, 42, 0.32)')).toBe(true);
      expect(landCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === 'rgba(186, 230, 253, 0.42)')).toBe(false);

      // Water pier: submerged contact shadow, pointed cutwater collar, pale-cyan waterline ripple
      const waterCtx = makeRecordingCtx();
      const waterTile = { bridgeDeck: 3, rail: 5, terrain: 'water' };
      const okWater = drawDeckBack(waterCtx, waterTile, 100, 100, [0, 0, 0, 0]);
      expect(okWater).toBe(true);
      expect(waterCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === 'rgba(12, 28, 44, 0.38)')).toBe(true);
      expect(waterCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#64748b')).toBe(true);
      expect(waterCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === 'rgba(186, 230, 253, 0.42)')).toBe(true);
    } finally {
      packState.pack = savedPack;
    }
  });

  test('drawPillarColumn and drawBridgeGroundShadow work cleanly on minimal headless ctx', () => {
    const minCtx = makeRecordingCtx(true);
    drawBridgeGroundShadow(minCtx, 80, 80, [0, 0, 0, 0], 'y', 21);
    drawPillarColumn(minCtx, 80, 80, 0, 0, 21, 0, true);
    expect(minCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === 'rgba(12, 18, 28, 0.24)')).toBe(true);
    expect(minCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === 'rgba(12, 28, 44, 0.38)')).toBe(true);
  });
});

describe('Wave 38 — 2. Land Bridge Ground Shadows, Ramp Abutments & Parapet Details', () => {
  test('drawLandBridgeBack projects cast-shadow diamond when deck >= 0.25 levels above ground and draws ramp abutments', () => {
    withMockCanvas(() => {
      const heights = { tileCorners: () => [0, 0, 0, 0] };

      // Elevated deck -> cast shadow diamond rgba(12, 18, 28, 0.22)
      const elevCtx = makeRecordingCtx();
      drawLandBridgeBack(elevCtx, { bridgeDeck: 2, road: 5, bridgeType: 'stone_arch', terrain: 'grass', height: 0 }, 0, 0, heights, null, 2, 2);
      expect(elevCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === 'rgba(12, 18, 28, 0.22)')).toBe(true);

      // Flush deck (diff < 0.25) -> no cast shadow diamond
      const flushCtx = makeRecordingCtx();
      drawLandBridgeBack(flushCtx, { bridgeDeck: 0, road: 5, bridgeType: 'stone_arch', terrain: 'grass', height: 0 }, 0, 0, heights, null, 2, 2);
      expect(flushCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === 'rgba(12, 18, 28, 0.22)')).toBe(false);

      // Bridge ramp -> sloped retaining embankment side-walls with stone courses and ground-contact AO line
      const rampCtx = makeRecordingCtx();
      const rampTile = {
        bridgeDeck: 1,
        bridgeRamp: { dir: 0, fromH: 0, toH: 2 },
        road: 5,
        bridgeType: 'stone_arch',
        terrain: 'grass',
        height: 0,
      };
      drawLandBridgeBack(rampCtx, rampTile, 0, 0, heights, null, 2, 2);
      expect(rampCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#64748b')).toBe(true);
      expect(rampCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === 'rgba(30, 41, 59, 0.38)')).toBe(true);
      expect(rampCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === 'rgba(15, 23, 42, 0.36)')).toBe(true);
    });
  });

  test('drawLandBridgeFront adds masonry drainage scupper notches and steel bolted splice-plates', () => {
    const heights = { tileCorners: () => [0, 0, 0, 0] };

    const masonryCtx = makeRecordingCtx();
    drawLandBridgeFront(masonryCtx, { bridgeDeck: 2, road: 5, bridgeType: 'stone_arch' }, 0, 0, heights, null, 2, 2);
    expect(masonryCtx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#0f172a' && Math.abs(o.h - 1.0) < 1e-6).length).toBeGreaterThanOrEqual(2);

    const steelCtx = makeRecordingCtx();
    drawLandBridgeFront(steelCtx, { bridgeDeck: 2, road: 5, bridgeType: 'steel_girder' }, 0, 0, heights, null, 2, 2);
    expect(steelCtx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#1e293b').length).toBeGreaterThanOrEqual(4);
    expect(steelCtx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === '#cbd5e1').length).toBeGreaterThanOrEqual(2);
  });
});

describe('Wave 38 — 3. Frosted Daytime Lanterns, Finial/Plinth & Richer Night Pools', () => {
  test('lanternGlobeColor renders cool frosted glass by day and warms smoothly to #ffe7b8 at night', () => {
    expect(lanternGlobeColor(0)).toBe('rgb(206, 216, 224)');
    expect(lanternGlobeColor(0.08)).toBe('rgb(206, 216, 224)');
    expect(lanternGlobeColor(1)).toBe('rgb(255, 231, 184)');
    const dusk = lanternGlobeColor(0.54);
    expect(dusk).not.toBe('rgb(206, 216, 224)');
    expect(dusk).not.toBe('rgb(255, 231, 184)');
  });

  test('drawParallelLightPole draws finial tip & plinth collar, and drawParallelLightPolePools emits upgraded halo/spill/core pools', () => {
    const W = 6, H = 6;
    const tiles = Array.from({ length: W * H }, () => ({ terrain: 'grass', height: 0, road: 0, rail: 0 }));
    tiles[2 * W + 2].road = 10; tiles[2 * W + 2].roadType = 'avenue';
    tiles[3 * W + 2].road = 10; tiles[3 * W + 2].roadType = 'avenue';
    const map = { width: W, height: H, tiles };

    const dayCtx = makeRecordingCtx();
    const res = drawParallelLightPole(dayCtx, tiles[2 * W + 2], map, 2, 2, 0, 0, null, 0);
    expect(res).not.toBeNull();
    // 0.8px finial tip in brass cap color & stepped plinth collar
    expect(dayCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#e0a12b' && Math.abs(o.lineWidth - 0.8) < 1e-6)).toBe(true);
    expect(dayCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#4a443c' && Math.abs(o.lineWidth - 1.1) < 1e-6)).toBe(true);
    // Frosted daytime globe fill
    expect(dayCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === 'rgb(206, 216, 224)')).toBe(true);

    // Night pools (strength = 1.0): halo r=11.5 (0.36), spill r=22 (0.28), core r=9 (0.16, [255, 232, 180])
    const nightCalls = [];
    const nPools = drawParallelLightPolePools(dayCtx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 1.0, (_ctx, cx, cy, radius, rgb, alpha) => {
      nightCalls.push({ cx, cy, radius, rgb, alpha });
      return true;
    });
    expect(nPools).toBe(3);
    expect(nightCalls[0].radius).toBe(11.5);
    expect(nightCalls[0].alpha).toBeCloseTo(0.36, 5);
    expect(nightCalls[1].radius).toBe(22);
    expect(nightCalls[1].alpha).toBeCloseTo(0.28, 5);
    expect(nightCalls[2].radius).toBe(9);
    expect(nightCalls[2].alpha).toBeCloseTo(0.16, 5);
    expect(nightCalls[2].rgb).toEqual([255, 232, 180]);

    // Low twilight (strength = 0.15 <= 0.2): omits inner asphalt core pool
    const dimCalls = [];
    const dPools = drawParallelLightPolePools(dayCtx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 0.15, (_ctx, cx, cy, radius, rgb, alpha) => {
      dimCalls.push({ cx, cy, radius, rgb, alpha });
      return true;
    });
    expect(dPools).toBe(2);
    expect(dimCalls.some((c) => c.radius === 9)).toBe(false);
  });
});

describe('Wave 38 — 4. Rail Turnout Hardware & SVG Fishplates / Ballast Oil', () => {
  test('drawRails renders frog diamond, guard rails & switch-stand on 3+/4-way junctions but not on straights', () => {
    const straightCtx = makeRecordingCtx();
    drawRails(straightCtx, 5, true, false);
    expect(straightCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#272b33')).toBe(false);
    expect(straightCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#ef4444')).toBe(false);

    const tCtx = makeRecordingCtx();
    drawRails(tCtx, 7, true, false); // N|E|S turnout
    expect(tCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#272b33')).toBe(true);
    expect(tCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#64748b')).toBe(true);
    expect(tCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#94a3b8' && Math.abs(o.lineWidth - 0.85) < 1e-6)).toBe(true);
    expect(tCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#ef4444')).toBe(true);
    expect(tCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#f8fafc')).toBe(true);

    const xCtx = makeRecordingCtx(true); // minimal ctx on 4-way mask 15
    drawRails(xCtx, 15, true, false);
    expect(xCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#272b33')).toBe(true);
  });

  test('railRibbonItems emits fishplate dashes on both rails and ballast-oil patina on non-bridge tracks', () => {
    const polys = [{ p: [0, 64, 128, 64], t0: 0 }];
    const landItems = railRibbonItems(polys, { bridge: false });
    const oil = landItems.filter((it) => it.role === 'ballast-oil');
    expect(oil.length).toBe(1);
    expect(oil[0].stroke).toBe('rgba(30, 28, 26, 0.18)');
    expect(oil[0].w).toBeCloseTo(0.08 * U, 5);

    const fishplates = landItems.filter((it) => it.role === 'fishplate');
    expect(fishplates.length).toBe(2);
    for (const fp of fishplates) {
      expect(fp.stroke).toBe('#475569');
      expect(fp.dash[0]).toBeCloseTo(0.022 * U, 5);
      expect(fp.dash[1]).toBeCloseTo(0.478 * U, 5);
    }

    const bridgeItems = railRibbonItems(polys, { bridge: true });
    expect(bridgeItems.some((it) => it.role === 'ballast-oil')).toBe(false);
    expect(bridgeItems.filter((it) => it.role === 'fishplate').length).toBe(2);
  });
});

describe('Wave 38 — 5. Road Junction Manholes, Storm-Drain Grates, Chevrons & Dead-End Bollards', () => {
  test('junctionItems adds manhole cover, storm-drain grates, and 4+ lane chevrons on paved multi-way junctions', () => {
    const items4 = junctionItems(15, { paved: true, cls: 3, hwy: false, lanes: 4 });
    expect(items4.some((it) => it.fill === '#2a2e35')).toBe(true);
    expect(items4.some((it) => it.stroke === '#4e545e')).toBe(true);
    expect(items4.some((it) => it.fill === '#262a30')).toBe(true);
    expect(items4.some((it) => it.stroke === COLORS.white && !it.dash && Math.abs(it.w - 0.011 * U) < 1e-6)).toBe(true);

    // 2-lane junction gets manhole & grates but no 4+ lane chevrons
    const items2 = junctionItems(15, { paved: true, cls: 0, hwy: false, lanes: 2 });
    expect(items2.some((it) => it.fill === '#2a2e35')).toBe(true);
    expect(items2.some((it) => it.stroke === COLORS.white && !it.dash && Math.abs(it.w - 0.011 * U) < 1e-6)).toBe(false);
  });

  test('junctionItems adds stone kerb turning collar and twin red/white bollards on paved dead-end stubs', () => {
    const stub = junctionItems(1, { paved: true, cls: 0, hwy: false, lanes: 2 });
    expect(stub.some((it) => it.stroke === COLORS.kerb && Math.abs(it.w - 0.036 * U) < 1e-6 && it.d.includes('A'))).toBe(true);
    expect(stub.some((it) => it.fill === '#ef4444')).toBe(true);
    expect(stub.some((it) => it.fill === '#f8fafc')).toBe(true);
  });
});

describe('Wave 38 — 6. Station Clocks, Departure Boards, Stop Shadows & Platform-Aligned Commuters', () => {
  test('stationSvg adds 10:10 brass clock on lv>=2 houses, departure boards on canopies/stops, and stop shadow strip', () => {
    const st1 = railStationScene('x', 1, 'standard', null, true);
    expect(st1.items.some((it) => it.fill === '#f8fafc' && it.stroke === '#b45309')).toBe(false);

    const st2 = railStationScene('x', 2, 'standard', null, true);
    expect(st2.items.some((it) => it.fill === '#f8fafc' && it.stroke === '#b45309')).toBe(true);
    expect(st2.items.some((it) => it.stroke === '#0f172a' && Math.abs(it.w - 0.55) < 1e-6)).toBe(true);
    // Canopy departure display
    expect(st2.items.some((it) => it.fill === '#0f172a')).toBe(true);
    expect(st2.items.some((it) => it.stroke === '#fbbf24')).toBe(true);

    const busStop = stopScene('bus', 'x', 'standard');
    expect(busStop.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.22)')).toBe(true);
    expect(busStop.items.some((it) => it.fill === '#0f172a')).toBe(true);
    expect(busStop.items.some((it) => it.stroke === '#fbbf24')).toBe(true);
  });

  test('drawStationLife aligns rail commuters onto outer platforms along st.axis and adds deterministic suitcases', () => {
    const sx = 200;
    const sy = 150;
    const ctxX = makeRecordingCtx(true); // minimal ctx (no ellipse)
    const ctxY = makeRecordingCtx(true);

    drawStationLife(ctxX, { station: { kind: 'rail', axis: 'x' } }, 4, 5, sx, sy, 0, 1);
    drawStationLife(ctxY, { station: { kind: 'rail', axis: 'y' } }, 4, 5, sx, sy, 0, 1);

    const headsX = ctxX.ops.filter((o) => o.op === 'arc' && o.fillStyle === '#fde68a');
    const headsY = ctxY.ops.filter((o) => o.op === 'arc' && o.fillStyle === '#fde68a');
    expect(headsX.length).toBeGreaterThanOrEqual(2);
    expect(headsY.length).toBe(headsX.length);
    // Different track axes produce distinct platform positions
    expect(JSON.stringify(headsX)).not.toBe(JSON.stringify(headsY));

    // Verify commuters stand on outer platforms, away from track centerline
    // For axis='x', centerline has (dx - 2*dy_ground) === 0 along (+1, +0.5); perpendicular distance ~9px
    for (const h of headsX) {
      const dx = h.x - sx;
      const dy = (h.y + 5.2 + 3) - sy; // undo head offset (-5.2) & platform lift (-3)
      const perp = Math.abs(-0.5 * dx + dy);
      expect(perp).toBeGreaterThan(5);
    }

    // Deterministic suitcase/briefcase (2.2x1.8px in #78350f or #334155) appears across tile coords
    let luggageCount = 0;
    for (let tx = 0; tx < 10; tx++) {
      const c = makeRecordingCtx();
      drawStationLife(c, { station: { kind: 'rail', axis: 'x' } }, tx, 2, sx, sy, 0, 1);
      luggageCount += c.ops.filter(
        (o) => o.op === 'fillRect'
          && Math.abs(o.w - 2.2) < 1e-6
          && Math.abs(o.h - 1.8) < 1e-6
          && (o.fillStyle === '#78350f' || o.fillStyle === '#334155'),
      ).length;
    }
    expect(luggageCount).toBeGreaterThan(0);
  });
});

describe('Wave 38 — Guardrails (Zero Math.random across owned files)', () => {
  test('all 8 owned Wave 38 source files contain zero Math.random calls', () => {
    const owned = [
      'js/renderer/pack/bridgeDeck.js',
      'js/renderer/sprites/landBridge.js',
      'js/renderer/layers/lightPoles.js',
      'js/renderer/sprites/transport.js',
      'js/renderer/svg/infrastructure/railSvg.js',
      'js/renderer/svg/infrastructure/roadSvg.js',
      'js/renderer/svg/infrastructure/stationSvg.js',
      'js/renderer/layers/streetLife.js',
    ];
    for (const rel of owned) {
      const txt = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(txt).not.toContain('Math.random(');
    }
  });
});
