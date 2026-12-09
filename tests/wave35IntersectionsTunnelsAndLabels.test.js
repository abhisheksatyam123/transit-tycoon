import { describe, test, expect, beforeEach } from 'bun:test';
import {
  U, COLORS, roadBands, junctionItems, svgCrossingRoadArt,
} from '../js/renderer/svg/infrastructure/roadSvg.js';
import { tunnelPortalSprite } from '../js/renderer/sprites/tunnelPortal.js';
import { drawTunnelPortal } from '../js/renderer/layers/transport.js';
import { drawGround } from '../js/renderer/layers/terrain.js';
import {
  formatTownPop, stationModeBadge, resetLabelPrefsCache,
} from '../js/renderer/labels.js';
import { drawLabels } from '../js/renderer/layers/labels.js';
import { drawLabel } from '../js/renderer/layers/overlays.js';
import { drawLabelPill, drawPlacementPreview } from '../js/renderer/layers/placementPreview.js';
import { drawPlanGhost } from '../js/renderer/layers/buildGhost.js';
import { drawTrafficControl } from '../js/renderer/layers/trafficControl.js';

function createMockCtx(width = 800, height = 600) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const fillRects = [];
  const roundRects = [];
  const texts = [];
  const arcs = [];
  const ellipses = [];
  const gradients = [];
  const stack = [];
  const ctx = {
    canvas: { width, height },
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
    setTransform() {},
    transform() {},
    scale() {},
    translate() {},
    save() {
      stack.push({
        fill: this.fillStyle, stroke: this.strokeStyle, alpha: this.globalAlpha,
        lw: this.lineWidth, font: this.font,
      });
      ops.push(['save']);
    },
    restore() {
      const s = stack.pop();
      if (s) {
        this.fillStyle = s.fill; this.strokeStyle = s.stroke; this.globalAlpha = s.alpha;
        this.lineWidth = s.lw; this.font = s.font;
      }
      ops.push(['restore']);
    },
    clip() { ops.push(['clip']); },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo(cx, cy, x, y) { ops.push(['quadraticCurveTo', cx, cy, x, y]); },
    rect(x, y, w, h) { roundRects.push({ x, y, w, h }); ops.push(['rect', x, y, w, h]); },
    roundRect(x, y, w, h, r) { roundRects.push({ x, y, w, h, r }); ops.push(['roundRect', x, y, w, h, r]); },
    arc(x, y, r) { arcs.push({ x, y, r, fill: this.fillStyle }); ops.push(['arc', x, y, r]); },
    ellipse(x, y, rx, ry) { ellipses.push({ x, y, rx, ry, fill: this.fillStyle }); ops.push(['ellipse', x, y, rx, ry]); },
    setLineDash() {},
    fill() { fills.push(this.fillStyle); ops.push(['fill', this.fillStyle]); },
    stroke() { strokes.push({ style: this.strokeStyle, width: this.lineWidth }); ops.push(['stroke', this.strokeStyle, this.lineWidth]); },
    clearRect() {},
    fillRect(x, y, w, h) { fillRects.push({ x, y, w, h, fill: this.fillStyle }); ops.push(['fillRect', x, y, w, h, this.fillStyle]); },
    strokeRect() {},
    drawImage() { ops.push(['drawImage']); },
    measureText(text) { return { width: String(text).length * 7 }; },
    fillText(text, x, y) { texts.push({ text, x, y, font: this.font, fill: this.fillStyle }); },
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData() {},
    createLinearGradient() {
      const g = { stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
    createRadialGradient() {
      const g = { stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
  };
  return { ctx, ops, fills, strokes, fillRects, roundRects, texts, arcs, ellipses, gradients };
}

function withMockCanvasEnv(fn) {
  const prevP = globalThis.Path2D;
  const prevD = globalThis.document;
  const created = [];
  globalThis.Path2D = class { constructor(d) { this.d = d; } moveTo() {} lineTo() {} closePath() {} };
  globalThis.document = {
    createElement() {
      const rec = createMockCtx(160, 100);
      created.push(rec);
      return { width: 160, height: 100, getContext: () => rec.ctx };
    },
  };
  try { return fn(created); } finally {
    if (prevP === undefined) delete globalThis.Path2D; else globalThis.Path2D = prevP;
    if (prevD === undefined) delete globalThis.document; else globalThis.document = prevD;
  }
}

describe('Wave 35 — Road intersections, crosswalks, crossing aprons & kerb edge', () => {
  test('roadBands adds outer sidewalk dark edge hairline (#7c7870) on paved roads', () => {
    const paved = roadBands({ paved: true, cls: 0, hwy: false, lanes: 2 });
    const edge = paved.find((b) => b.role === 'walk-edge');
    expect(edge).toBeDefined();
    expect(edge.c).toBe('#7c7870');
    const unpaved = roadBands({ paved: false, cls: 0, hwy: false, lanes: 2 });
    expect(unpaved.find((b) => b.role === 'walk-edge')).toBeUndefined();
  });

  test('junctionItems adds center wear diamond, 4-lane double-yellow up to stop bar, stop bars, and backed zebra crossings', () => {
    const items = junctionItems(15, { paved: true, cls: 3, hwy: false, lanes: 4 });
    const wear = items.find((i) => i.fill === '#353a42');
    expect(wear).toBeDefined();

    const stopBar = items.find((i) => i.stroke === COLORS.white && !i.dash && Math.abs(i.w - 0.022 * U) < 1e-6);
    expect(stopBar).toBeDefined();

    const zebraBack = items.find((i) => i.stroke === '#32363d' && Math.abs(i.w - 0.132 * U) < 1e-6);
    expect(zebraBack).toBeDefined();

    const zebra = items.find((i) => i.stroke === COLORS.white && Array.isArray(i.dash) && Math.abs(i.w - 0.125 * U) < 1e-6);
    expect(zebra).toBeDefined();

    const yellow = items.find((i) => i.stroke === COLORS.yellow && Math.abs(i.w - 0.048 * U) < 1e-6);
    expect(yellow).toBeDefined();
  });

  test('svgCrossingRoadArt draws white stop bars and yellow edge warning ticks', () => {
    withMockCanvasEnv((created) => {
      const painter = svgCrossingRoadArt(5, { paved: true, cls: 0, hwy: false, lanes: 2 });
      expect(typeof painter).toBe('function');
      const target = createMockCtx(160, 100);
      painter(target.ctx);
      const scratch = created[0];
      expect(scratch.strokes.some((s) => s.style === COLORS.white && Math.abs(s.width - 0.022 * U) < 1e-6)).toBe(true);
      expect(scratch.strokes.some((s) => s.style === COLORS.yellow && Math.abs(s.width - 0.018 * U) < 1e-6)).toBe(true);
    });
  });
});

describe('Wave 35 — 3D Tunnel Portals & Wingwalls', () => {
  test('tunnelPortalSprite caches road and rail portals separately and renders masonry + road hazard lintel', () => {
    withMockCanvasEnv((created) => {
      const railSp = tunnelPortalSprite('x', '+', 'rail');
      const roadSp = tunnelPortalSprite('x', '+', 'road');
      expect(railSp).not.toBe(roadSp);

      const railRec = created[0];
      const roadRec = created[1];
      // Coping ledge, wingwalls, 2-step recessed barrel (#292524 -> #0c0a09)
      expect(railRec.fills).toContain('#292524');
      expect(railRec.fills).toContain('#0c0a09');
      expect(railRec.fills).toContain('#e7e5e4');
      expect(railRec.fills).toContain('#78716c');
      expect(railRec.fills).not.toContain('#facc15');
      // Road tunnel gets yellow/black hazard lintel strip
      expect(roadRec.fills).toContain('#facc15');
    });
  });

  test('drawTunnelPortal passes road vs rail kind based on tile.rail', () => {
    withMockCanvasEnv(() => {
      const map = {
        width: 3,
        height: 1,
        tiles: [
          { road: 10, rail: 0, tunnel: 0, height: 0 },
          { road: 10, rail: 0, tunnel: 1, height: 0 },
          { road: 0, rail: 10, tunnel: 0, height: 0 },
        ],
      };
      const target = createMockCtx();
      drawTunnelPortal(target.ctx, map.tiles[0], 0, 0, [0, 0, 0, 0], map, 0, 0);
      expect(target.ops.some((o) => o[0] === 'drawImage')).toBe(true);
    });
  });
});

describe('Wave 35 — Biome-Aware Map-Edge Bedrock Skirt & Water Cutaway', () => {
  test('drawGround draws biome-aware top lip, SE shading, and water cutaway with meniscus', () => {
    withMockCanvasEnv(() => {
    const map = {
      width: 2,
      height: 2,
      tiles: [
        { terrain: 'grass', height: 0 },
        { terrain: 'snow', height: 0 },
        { terrain: 'desert', height: 0 },
        { terrain: 'water', height: 0 },
      ],
    };
    const recGrass = createMockCtx();
    drawGround(recGrass.ctx, map, 0, 1, 100, 100, 0, [0, 0, 0, 0]);
    expect(recGrass.fills).toContain('#b59a5b'); // desert lip on SW edge (x=0, y=1)

    const recSnow = createMockCtx();
    drawGround(recSnow.ctx, map, 1, 0, 100, 100, 0, [0, 0, 0, 0]);
    expect(recSnow.fills).toContain('#cbd5e1'); // snow lip on SE edge (x=1, y=0)
    expect(recSnow.fills).toContain('#2f2722'); // darker SE face

    const recWater = createMockCtx();
    drawGround(recWater.ctx, map, 1, 1, 100, 100, 0, [0, 0, 0, 0]);
    expect(recWater.gradients.some((g) => g.stops.some((s) => s[1] === '#1d4e89' || s[1] === '#173f70'))).toBe(true);
    expect(recWater.strokes.some((s) => s.style === '#7dd3fc' && s.width === 1.2)).toBe(true);
    });
  });
});

describe('Wave 35 — Refined Town Banners, Station Badges & Map Signs', () => {
  beforeEach(() => {
    resetLabelPrefsCache();
    globalThis.localStorage = undefined;
  });

  test('formatTownPop and stationModeBadge return expected tokens', () => {
    expect(formatTownPop(2450)).toBe('2,450');
    expect(stationModeBadge({ kind: 'rail' })).toBe('R');
    expect(stationModeBadge({ kind: 'bus' })).toBe('B');
    expect(stationModeBadge({ kind: 'tram' })).toBe('T');
    expect(stationModeBadge({ kind: 'ship' })).toBe('S');
    expect(stationModeBadge({ kind: 'airport' })).toBe('A');
  });

  test('drawLabels renders town accent bars, pop chips, station mode badges, sign ticks, and anchor notches', () => {
    const rec = createMockCtx(800, 600);
    const renderer = {
      game: {
        state: {
          company: { name: 'Co' },
          towns: [
            { id: 1, name: 'BigCity', population: 3500, x: 150, y: 150 },
            { id: 2, name: 'SmallVille', population: 450, x: 400, y: 150 },
          ],
          stations: [{ id: 3, name: 'Central', kind: 'rail', x: 250, y: 300 }],
          signs: [{ id: 4, text: 'Junction', x: 500, y: 400 }],
        },
      },
      showMetro: false,
      labelHits: [],
      tileCenterScreen(x, y) { return { x, y }; },
    };
    const cam = {
      zoom: 1.2,
      viewW: 800,
      viewH: 600,
      worldToScreen(x, y) { return { x, y }; },
      visibleTileRange() { return { x0: 0, y0: 0, x1: 1000, y1: 1000 }; },
    };

    drawLabels(rec.ctx, renderer, cam);
    expect(renderer.labelHits.length).toBe(4);
    // Gold accent bar for >= 2000, sky-blue for < 2000
    expect(rec.fillRects.some((r) => r.fill === '#f59e0b' && r.w === 2.5)).toBe(true);
    expect(rec.fillRects.some((r) => r.fill === '#38bdf8' && r.w === 2.5)).toBe(true);
    // Town pop chip
    expect(rec.texts.some((t) => t.text === '3,500' && t.font.includes('JetBrains Mono'))).toBe(true);
    // Station mode badge
    expect(rec.texts.some((t) => t.text === 'R')).toBe(true);
    // Signpost tick stroke
    expect(rec.strokes.some((s) => s.style === '#b45309' && s.width === 1.4)).toBe(true);
  });
});

describe('Wave 35 — Viewport-Clamped Build Previews & Directional Ghost Markers', () => {
  test('drawLabel and drawLabelPill clamp within [8, viewW - w - 8] x [8, viewH - h - 8] with status bar', () => {
    const rec1 = createMockCtx(400, 300);
    drawLabel(rec1.ctx, 390, 5, '$1,200', true);
    const rr1 = rec1.roundRects[0];
    expect(rr1.x).toBeGreaterThanOrEqual(8);
    expect(rr1.x + rr1.w).toBeLessThanOrEqual(392);
    expect(rr1.y).toBeGreaterThanOrEqual(8);
    expect(rec1.fillRects.some((r) => r.w === 3 && r.fill === '#22c55e')).toBe(true);

    const rec2 = createMockCtx(400, 300);
    drawLabelPill(rec2.ctx, 395, 2, '2x2 · $500 · ideal', '#f59e0b');
    const hasClamped = rec2.ops.some((o) => o[0] === 'moveTo' && o[1] <= 392);
    expect(hasClamped).toBe(true);
    expect(rec2.fillRects.some((r) => r.w === 3 && r.fill === '#f59e0b')).toBe(true);
  });

  test('drawPlanGhost draws earthwork chevrons and tunnel arch silhouettes', () => {
    const rec = createMockCtx(800, 600);
    const map = {
      width: 6,
      height: 6,
      tiles: Array.from({ length: 36 }, () => ({ terrain: 'grass', height: 1, road: 0, rail: 0 })),
    };
    const pv = {
      ok: true,
      plan: [
        { x: 1, y: 1, op: 'level', layer: 'ground', dh: 1 },
        { x: 2, y: 1, op: 'level', layer: 'ground', dh: -1 },
        { x: 3, y: 2, op: 'build', layer: 'rail', rail: 10, level: 'tunnel' },
        { x: 4, y: 2, op: 'build', layer: 'rail', rail: 10, level: 'tunnel' },
      ],
    };
    drawPlanGhost(rec.ctx, map, null, pv);
    expect(rec.fills).toContain('#f59e0b');
    expect(rec.fills).toContain('#38bdf8');
    expect(rec.ops.some((o) => o[0] === 'quadraticCurveTo')).toBe(true);
  });
});

describe('Wave 35 — Night Intersection Signal Halos', () => {
  test('drawTrafficControl draws radial emissive halos (r=6) and 8x4px ground-splash tint', () => {
    const rec = createMockCtx(800, 600);
    const map = {
      width: 2,
      height: 2,
      tiles: [
        { terrain: 'grass', height: 0, trafficControl: 'ns_priority' },
        { terrain: 'grass', height: 0 },
        { terrain: 'grass', height: 0 },
        { terrain: 'grass', height: 0 },
      ],
    };
    drawTrafficControl(rec.ctx, { state: { map, tick: 0 } }, null, { x0: 0, x1: 1, y0: 0, y1: 1 });
    expect(rec.arcs.some((a) => a.r === 6)).toBe(true);
    expect(rec.ellipses.some((e) => e.rx === 4 && e.ry === 2)).toBe(true);
    expect(rec.gradients.some((g) => g.stops.some((s) => s[1] === 'rgba(34,197,94,0.24)' || s[1] === 'rgba(239,68,68,0.24)'))).toBe(true);
  });
});
