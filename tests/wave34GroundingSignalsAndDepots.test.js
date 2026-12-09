import { describe, test, expect } from 'bun:test';

import { houseScene } from '../js/renderer/svg/buildings/buildingSvg.js';
import { drawCityBuildings, drawCityBuildingNightWindows } from '../js/renderer/layers/cityBuildings.js';
import { treeScene } from '../js/renderer/svg/infrastructure/treeSvg.js';
import {
  depotScene,
  vectorDepotSprite,
  platformScene,
  stopScene,
  setStationStyle,
  clearStationSprites,
} from '../js/renderer/svg/infrastructure/stationSvg.js';
import { drawObject } from '../js/renderer/layers/objects.js';
import { drawRailSpan, drawBufferStop } from '../js/renderer/net/drawRail.js';
import { drawRails, crossingSprite } from '../js/renderer/sprites/transport.js';
import { drawSignalPost, signalPostSideSign } from '../js/renderer/layers/signals.js';
import {
  sampleCurvedCatenaryEdge,
  drawCatenary,
  drawTramWires,
} from '../js/renderer/layers/catenary.js';
import { setNetActive } from '../js/renderer/net/state.js';

function makeMockCtx() {
  const ops = [];
  const stateStack = [];
  return {
    ops,
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {
      stateStack.push({ globalAlpha: this.globalAlpha });
      ops.push({ op: 'save' });
    },
    restore() {
      const prev = stateStack.pop();
      if (prev) this.globalAlpha = prev.globalAlpha;
      ops.push({ op: 'restore' });
    },
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x: +x.toFixed(2), y: +y.toFixed(2) }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x: +x.toFixed(2), y: +y.toFixed(2) }); },
    quadraticCurveTo(cx, cy, x, y) { ops.push({ op: 'qCurve', cx, cy, x, y }); },
    arc(x, y, r, sa, ea) { ops.push({ op: 'arc', x: +x.toFixed(2), y: +y.toFixed(2), r, sa, ea }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x: +x.toFixed(2), y: +y.toFixed(2), rx, ry }); },
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle, globalAlpha: this.globalAlpha }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x: +x.toFixed(2), y: +y.toFixed(2), w: +w.toFixed(2), h: +h.toFixed(2), fillStyle: this.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x: +x.toFixed(2), y: +y.toFixed(2), w: +w.toFixed(2), h: +h.toFixed(2), strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    setLineDash() {},
    scale() {},
    translate() {},
    measureText(t) { return { width: String(t).length * 6 }; },
    fillText() {},
    drawImage(img, x, y) { ops.push({ op: 'drawImage', img, x, y }); },
  };
}

function makeGridMap(w = 12, h = 12) {
  const tiles = new Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      tiles[y * w + x] = { x, y, terrain: 'grass', height: 0 };
    }
  }
  return { width: w, height: h, tiles };
}

describe('Wave 34: Building Grounding, Snow Borders, Park Lamps & Tree Shadows', () => {
  test('buildingSvg uses two-layer AO + cast shadow, snow-aware lv<=2 border, and lv>=3 forecourt micro-props', () => {
    const snowyLow = houseScene(1, 0, { climate: 'arctic', snowy: true });
    expect(snowyLow.items[0].stroke).toBe('rgba(148, 163, 184, 0.28)');

    const greenLow = houseScene(1, 0, { climate: 'temperate', snowy: false });
    expect(greenLow.items[0].stroke).not.toBe('rgba(148, 163, 184, 0.28)');

    const fills = greenLow.items.map((it) => it.fill).filter(Boolean);
    expect(fills).toContain('rgba(15, 23, 42, 0.14)');
    expect(fills).toContain('rgba(15, 23, 42, 0.30)');

    const lv3 = houseScene(3, 0, { climate: 'temperate', snowy: false });
    const lv3Strokes = lv3.items.map((it) => it.stroke).filter(Boolean);
    expect(lv3Strokes).toContain('#334155');
  });

  test('cityBuildings draws directional cast shadow, park wrought-iron lamps, and crisp rectangular night windows', () => {
    const ctx = makeMockCtx();
    const map = makeGridMap(6, 6);
    map.tiles[2 * 6 + 2].building = {
      type: 'city',
      anchor: true,
      buildingId: 'unknown_tower',
      w: 1,
      h: 1,
      floors: 4,
      category: 'commercial',
      stage: 3,
      colors: { wall: '#94a3b8', roof: '#475569', accent: '#38bdf8' },
    };
    map.tiles[2 * 6 + 4].building = {
      type: 'city',
      anchor: true,
      buildingId: 'city_park',
      w: 1,
      h: 1,
      floors: 0,
      category: 'park',
      stage: 3,
      colors: { wall: '#4f9d4a', roof: '#3f8340', accent: '#d6cfc2' },
    };
    drawCityBuildings(ctx, { state: { tick: 10, map } }, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, { reduceMotion: false });

    const fills = ctx.ops.filter((o) => o.op === 'fill').map((o) => o.fillStyle);
    expect(fills).toContain('rgba(15, 23, 42, 0.24)');
    expect(fills).toContain('#f5d4a2');
    const strokes = ctx.ops.filter((o) => o.op === 'stroke').map((o) => o.strokeStyle);
    expect(strokes).toContain('#23201c');

    const winCtx = makeMockCtx();
    drawCityBuildingNightWindows(
      winCtx,
      { buildingId: 'office_block', floors: 4, stage: 3 },
      2,
      2,
      { w: 1, h: 1, floors: 4, stage: 3, category: 'office' },
      0,
      0.8,
      { cityBuildings: [] },
    );
    const rects = winCtx.ops.filter((o) => o.op === 'fillRect');
    expect(rects.length).toBeGreaterThan(0);
    expect(rects[0].w).toBe(2.6);
    expect(rects[0].h).toBe(2);
  });

  test('treeSvg offsets ground shadows toward (+3.5, +1.8) under unified NW key-light and boosts snowy shadow alpha', () => {
    const green = treeScene('conifer', 0, false);
    const snowy = treeScene('conifer', 0, true);
    expect(green.items[0].d).toContain('3.5');
    expect(green.items[0].d).not.toContain('-3.5');
    expect(green.items[0].d).toContain('1.8');
    expect(snowy.items[1].fill).toBe('rgba(30, 48, 72, 0.22)');
  });
});

describe('Wave 34: Vector Depots, Buffer Stops, Level Crossings, Signals, Catenary & Station Micro-Props', () => {
  test('depotScene & vectorDepotSprite produce rich rail/road scenes and objects.js routes through vectorDepotSprite', () => {
    for (const kind of ['rail', 'road']) {
      for (const dir of [1, 2, 4, 8]) {
        const sc = depotScene(kind, dir);
        expect(sc.items.length).toBeGreaterThan(20);
        const fills = sc.items.map((it) => it.fill).filter(Boolean);
        expect(fills).toContain('rgba(15, 23, 42, 0.28)');
        if (dir === 2 || dir === 4) {
          expect(fills).toContain('#111827');
        }
      }
    }

    // Without Path2D in Node tests, vectorDepotSprite returns null -> objects.js falls back cleanly to classic depotSprite
    clearStationSprites();
    setStationStyle('vector');
    expect(vectorDepotSprite('rail', 4)).toBeNull();
    const prevDoc = globalThis.document;
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => makeMockCtx() }) };
    try {
      const ctx = makeMockCtx();
      const map = makeGridMap(4, 4);
      drawObject(ctx, { building: { type: 'depot', kind: 'rail', dir: 4 } }, 1, 1, 64, 64, map, {});
      expect(ctx.ops.some((o) => o.op === 'drawImage')).toBe(true);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  test('drawRailSpan & drawBufferStop render 3D buffer stops on degree === 1 endpoints and crossingSprite adds planks/stop bars/pads', () => {
    const bCtx = makeMockCtx();
    drawBufferStop(bCtx, 100, 100, 10, 5, false);
    const bFills = bCtx.ops.filter((o) => o.op === 'fill').map((o) => o.fillStyle);
    const bStrokes = bCtx.ops.filter((o) => o.op === 'stroke').map((o) => o.strokeStyle);
    expect(bFills).toContain('#1e293b');
    expect(bFills).toContain('#94a3b8');
    expect(bStrokes).toContain('#dc2626');
    expect(bStrokes).toContain('#f8fafc');

    const spanCtx = makeMockCtx();
    const e = {
      pts: new Float32Array([0, 0, 1, 0]),
      len: new Float32Array([0, 1]),
      deadEndB: true,
    };
    drawRailSpan(spanCtx, e, 0, new Float32Array([10, 10, 50, 30]), 2, false);
    expect(spanCtx.ops.filter((o) => o.op === 'stroke').map((o) => o.strokeStyle)).toContain('#dc2626');

    const rCtx = makeMockCtx();
    drawRails(rCtx, 2, true, false, false);
    expect(rCtx.ops.filter((o) => o.op === 'stroke').map((o) => o.strokeStyle)).toContain('#dc2626');

    const prevDoc = globalThis.document;
    const spriteCtx = makeMockCtx();
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => spriteCtx }) };
    try {
      const sp = crossingSprite(5, 10, 3, 0);
      expect(sp).toBeTruthy();
      expect(spriteCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#94a3b8' && o.w === 4.4)).toBe(true);
      expect(spriteCtx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#f8fafc')).toBe(true);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  test('signals.js draws concrete base pad, directional shadow, relay box, emissive halo, visor arc & outlined dir arrow', () => {
    const ctx = makeMockCtx();
    drawSignalPost(ctx, 100, 100, 'green', 'path', 2, 1);

    const rects = ctx.ops.filter((o) => o.op === 'fillRect');
    expect(rects.some((r) => r.fillStyle === '#94a3b8' && r.w === 4 && r.h === 2.2)).toBe(true);
    expect(rects.some((r) => r.fillStyle === '#64748b')).toBe(true);

    const halos = ctx.ops.filter((o) => o.op === 'arc' && o.r === 5.2);
    expect(halos.length).toBeGreaterThan(0);

    const visors = ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#0f172a' && o.lineWidth === 1.5);
    expect(visors.length).toBeGreaterThan(0);

    const dirOutlines = ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#0f172a' && o.lineWidth === 0.7);
    expect(dirOutlines.length).toBeGreaterThan(0);
  });

  test('catenary.js draws twin-mast portal gantries on parallel tracks, opposite-shoulder masts on signal tiles, and upgraded tram wires', () => {
    const map = makeGridMap(6, 4);
    for (let x = 0; x < 6; x++) {
      map.tiles[1 * 6 + x].rail = 10;
      map.tiles[1 * 6 + x].elec = 1;
      map.tiles[2 * 6 + x].rail = 10;
      map.tiles[2 * 6 + x].elec = 1;
    }
    const edge1 = {
      pts: new Float32Array([0, 1, 1, 1, 2, 1, 3, 1, 4, 1]),
      len: new Float32Array([0, 1, 2, 3, 4]),
      tiles: [7, 8, 9],
    };
    const edge2 = {
      pts: new Float32Array([0, 2, 1, 2, 2, 2, 3, 2, 4, 2]),
      len: new Float32Array([0, 1, 2, 3, 4]),
      tiles: [13, 14, 15],
    };
    const s1 = sampleCurvedCatenaryEdge(map, edge1, null);
    const s2 = sampleCurvedCatenaryEdge(map, edge2, null);
    expect(s1.masts.length).toBeGreaterThan(0);
    expect(s1.masts.every((m) => m.isPortal)).toBe(true);
    expect(s2.masts.length).toBe(0);

    // Signal tile places catenary mast on opposite shoulder (-signalPostSideSign.value)
    setNetActive(false);
    signalPostSideSign.value = 1;
    const sigCtx = makeMockCtx();
    drawCatenary(sigCtx, { rail: 10, elec: 1, signal: { dir: 2 } }, { elec: 1 }, null, 100, 100, 1, map, 0, 0, null);
    const plinth = sigCtx.ops.find((o) => o.op === 'fill' && o.fillStyle === '#94a3b8');
    expect(plinth).toBeTruthy();
    const plinthMoves = sigCtx.ops.filter((o) => o.op === 'moveTo' && o.x < 100);
    expect(plinthMoves.length).toBeGreaterThan(0);

    // Tram wires dual-stroke + plinth + bracket
    const tramCtx = makeMockCtx();
    drawTramWires(tramCtx, { tram: 10 }, 100, 100, [0, 0, 0, 0], 1);
    const tramStrokes = tramCtx.ops.filter((o) => o.op === 'stroke').map((o) => o.strokeStyle);
    expect(tramStrokes).toContain('#cbd5e1');
    expect(tramCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#94a3b8')).toBe(true);
  });

  test('stationSvg platformScene and stopScene include forecourt and freight bay micro-props', () => {
    const plat = platformScene('x', 'standard');
    expect(plat.items.some((it) => it.fill === '#fde68a')).toBe(true);
    expect(plat.items.some((it) => it.fill === '#1e3a5f')).toBe(true);

    const bus = stopScene('bus', 'x');
    expect(bus.items.some((it) => it.stroke === '#0f172a')).toBe(true);
    expect(bus.items.some((it) => it.stroke === '#facc15')).toBe(true);

    const truck = stopScene('truck', 'x');
    expect(truck.items.some((it) => it.stroke === '#facc15')).toBe(true);
    expect(truck.items.some((it) => it.fill === '#d4a36a')).toBe(true);
  });
});
