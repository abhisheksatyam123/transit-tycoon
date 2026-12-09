import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { drawSidewalkPedestrians, drawCurbsideParkedCars } from '../js/renderer/layers/streetLife.js';
import { drawNightBuildingLights } from '../js/renderer/layers/atmosphere.js';
import { drawCityBuildingNightWindows, drawCityBuildingLiveProps } from '../js/renderer/layers/cityBuildings.js';
import { houseScene } from '../js/renderer/svg/buildings/buildingSvg.js';
import { cityResScene } from '../js/renderer/svg/buildings/cityResidentialSvg.js';
import { civicScene } from '../js/renderer/svg/buildings/civicSvg.js';
import { techEduSvgScene } from '../js/renderer/svg/buildings/techEduSvg.js';
import { cultureHospitalitySvgScene } from '../js/renderer/svg/buildings/cultureHospitalitySvg.js';
import { tileToScreen } from '../js/renderer/iso.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function makeMockCtx() {
  const ops = [];
  const ctx = {
    ops,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r, fillStyle: ctx.fillStyle }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry, fillStyle: ctx.fillStyle, strokeStyle: ctx.strokeStyle }); },
    fill() { ops.push({ op: 'fill', fillStyle: ctx.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: ctx.fillStyle }); },
  };
  return ctx;
}

function makeRoadMap(w, h, setup) {
  const tiles = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      tiles.push({ height: 0, road: 0, building: null });
    }
  }
  const map = { width: w, height: h, tiles };
  setup(map);
  return map;
}

describe('Wave 37: Road-Axis Pedestrians & Intersection-Safe Parked Cars', () => {
  test('drawSidewalkPedestrians aligns pedestrians to road axis, clamps 4-way intersections, and animates stride', () => {
    const ewTile = { road: 10, hasSidewalk: true };
    const nsTile = { road: 5, hasSidewalk: true };
    const interTile = { road: 15, hasSidewalk: true };

    const ctxEW0 = makeMockCtx();
    const ctxEW12 = makeMockCtx();
    const ctxNS = makeMockCtx();
    const ctxInter = makeMockCtx();
    drawSidewalkPedestrians(ctxEW0, ewTile, 4, 3, 200, 120, 0, 1, null);
    drawSidewalkPedestrians(ctxEW12, ewTile, 4, 3, 200, 120, 12, 1, null);
    drawSidewalkPedestrians(ctxNS, nsTile, 4, 3, 200, 120, 0, 1, null);
    drawSidewalkPedestrians(ctxInter, interTile, 4, 3, 200, 120, 0, 1, null);

    const rectsEW0 = ctxEW0.ops.filter((o) => o.op === 'fillRect');
    const rectsEW12 = ctxEW12.ops.filter((o) => o.op === 'fillRect');
    const rectsNS = ctxNS.ops.filter((o) => o.op === 'fillRect');
    const rectsInter = ctxInter.ops.filter((o) => o.op === 'fillRect');

    expect(rectsEW0.length).toBeGreaterThanOrEqual(3);
    expect(rectsNS.length).toBeGreaterThanOrEqual(3);
    expect(rectsInter.length).toBeGreaterThanOrEqual(3);
    // Walking progresses across frames and alternates stride legs
    expect(JSON.stringify(rectsEW0)).not.toBe(JSON.stringify(rectsEW12));
    // NS road axis places pedestrians differently from EW road axis on the same tile coord
    expect(JSON.stringify(rectsEW0)).not.toBe(JSON.stringify(rectsNS));
    // 4-way intersection clamps pedestrians differently from straight EW road
    expect(JSON.stringify(rectsEW0)).not.toBe(JSON.stringify(rectsInter));
  });

  test('drawCurbsideParkedCars skips 3/4-way intersections and corners, renders isometric polygon cabins & night lights on straight roads', () => {
    // Intersections & corners (masks 3, 6, 7, 15) must all be skipped
    const interCtx = makeMockCtx();
    const badMasks = [3, 6, 7, 15];
    for (let x = 0; x < 16; x++) {
      drawCurbsideParkedCars(interCtx, { road: badMasks[x % badMasks.length], hasSidewalk: true }, x, 1, 100 + x * 20, 100, 1, null, 0.8);
    }
    expect(interCtx.ops.filter((o) => o.op === 'fill').length).toBe(0);

    // Straight EW (10) & NS (5) roads render isometric polygon cabins + optional night lights
    const dayCtx = makeMockCtx();
    const nightCtx = makeMockCtx();
    for (let x = 0; x < 16; x++) {
      const tile = { road: x % 2 === 0 ? 10 : 5, hasSidewalk: true };
      drawCurbsideParkedCars(dayCtx, tile, x, 1, 100 + x * 20, 100, 1, null, 0);
      drawCurbsideParkedCars(nightCtx, tile, x, 1, 100 + x * 20, 100, 1, null, 0.8);
    }

    // Isometric parallelogram cabins use moveTo/lineTo/closePath/fill
    expect(dayCtx.ops.filter((o) => o.op === 'closePath').length).toBeGreaterThan(0);
    // Night mode adds headlight (#fef08a) & taillight (#ef4444) arcs
    const nightHeadlights = nightCtx.ops.filter((o) => o.op === 'arc' && o.fillStyle === '#fef08a');
    const nightTaillights = nightCtx.ops.filter((o) => o.op === 'arc' && o.fillStyle === '#ef4444');
    expect(nightHeadlights.length).toBeGreaterThan(0);
    expect(nightTaillights.length).toBeGreaterThan(0);
    expect(dayCtx.ops.filter((o) => o.op === 'arc' && o.fillStyle === '#fef08a').length).toBe(0);
  });
});

describe('Wave 37: Level-Aware Isometric Night Emissives & Storefront Spill', () => {
  test('drawNightBuildingLights scales house windows by level, spans both isometric faces, routes lv=5 upper dots to electric, and adds storefront spill', () => {
    const heights = { centerH: () => 0 };
    const runSingle = (level, variant) => {
      const map = makeRoadMap(5, 5, (m) => {
        m.tiles[2 * 5 + 2].building = { type: 'house', level, variant };
      });
      const ctx = makeMockCtx();
      drawNightBuildingLights(ctx, map, heights, { x0: 0, y0: 0, x1: 4, y1: 4 }, 0.85, null);
      return ctx;
    };

    const ctx1 = runSingle(1, 0);
    const ctx3Even = runSingle(3, 0);
    const ctx3Odd = runSingle(3, 1);
    const ctx5 = runSingle(5, 2);

    const rects1 = ctx1.ops.filter((o) => o.op === 'fillRect');
    const rects3 = ctx3Even.ops.filter((o) => o.op === 'fillRect');
    const rects5 = ctx5.ops.filter((o) => o.op === 'fillRect');
    expect(rects3.length).toBeGreaterThan(rects1.length);
    expect(rects5.length).toBeGreaterThan(rects3.length);

    // Both isometric walls (left of center p.x and right of center p.x)
    const center = tileToScreen(2, 2, 0);
    expect(rects5.some((r) => r.x < center.x - 2)).toBe(true);
    expect(rects5.some((r) => r.x > center.x + 2)).toBe(true);

    // lv=5 upper dots routed into electric bucket (rgba(186, 230, 253, ...))
    expect(rects5.some((r) => r.fillStyle.startsWith('rgba(186, 230, 253,'))).toBe(true);

    // Warm sidewalk storefront spill for lv >= 3 && v % 2 === 0, absent for v % 2 === 1
    expect(ctx3Even.ops.some((o) => o.op === 'fill' && o.fillStyle.startsWith('rgba(255, 206, 108,'))).toBe(true);
    expect(ctx3Odd.ops.some((o) => o.op === 'fill' && o.fillStyle.startsWith('rgba(255, 206, 108,'))).toBe(false);
  });

  test('drawCityBuildingNightWindows projects onto both isometric facades and adds commercial/hospitality sidewalk spill', () => {
    const ctx = makeMockCtx();
    drawCityBuildingNightWindows(
      ctx,
      { buildingId: 'shopping_mall', floors: 4, stage: 3 },
      4,
      4,
      { w: 2, h: 2, floors: 4, stage: 3, category: 'commercial' },
      0,
      0.85,
      { cityBuildings: [] },
    );
    const rects = ctx.ops.filter((o) => o.op === 'fillRect');
    expect(rects.length).toBeGreaterThan(6);
    expect(rects[0].w).toBe(2.6);
    expect(rects[0].h).toBe(2);
    // Spans both SW and SE facades around front corner
    const front = tileToScreen(5, 5, 0);
    expect(rects.some((r) => r.x < front.x - 4)).toBe(true);
    expect(rects.some((r) => r.x > front.x + 4)).toBe(true);
    // Commercial storefront sidewalk spill
    expect(ctx.ops.some((o) => o.op === 'fill' && o.fillStyle.startsWith('rgba(255, 206, 108,'))).toBe(true);
  });
});

describe('Wave 37: Animated Landmark Micro-Life & Plaza Patrons', () => {
  test('drawCityBuildingLiveProps renders plaza patrons at zoom >= 0.65 and skips them at low zoom', () => {
    const b = { buildingId: 'bakery_cafe', stage: 3 };
    const meta = { w: 1, h: 1, floors: 2, stage: 3, category: 'commercial' };
    const hiCtx = makeMockCtx();
    const loCtx = makeMockCtx();
    drawCityBuildingLiveProps(hiCtx, b, 3, 4, meta, 0, 15, false, 0.9, 0);
    drawCityBuildingLiveProps(loCtx, b, 3, 4, meta, 0, 15, false, 0.4, 0);
    expect(hiCtx.ops.filter((o) => o.op === 'arc' && o.fillStyle === '#f3d0b0').length).toBeGreaterThanOrEqual(2);
    expect(loCtx.ops.filter((o) => o.op === 'arc' && o.fillStyle === '#f3d0b0').length).toBe(0);
  });

  test('drawCityBuildingLiveProps animates flags, pool ripples, HVAC fans, and marquee glow respecting reduceMotion', () => {
    const cases = [
      { id: 'school', meta: { w: 2, h: 2, floors: 3, stage: 3, category: 'civic' } },
      { id: 'penthouse_condo', meta: { w: 2, h: 2, floors: 6, stage: 3, category: 'residential' } },
      { id: 'office_block', meta: { w: 2, h: 2, floors: 6, stage: 3, category: 'office' } },
      { id: 'cinema_plaza', meta: { w: 2, h: 2, floors: 3, stage: 3, category: 'commercial' } },
    ];
    for (const tc of cases) {
      const c0 = makeMockCtx();
      const c1 = makeMockCtx();
      const cr0 = makeMockCtx();
      const cr1 = makeMockCtx();
      drawCityBuildingLiveProps(c0, { buildingId: tc.id, stage: 3 }, 2, 2, tc.meta, 0, 0, false, 1, 0.7);
      drawCityBuildingLiveProps(c1, { buildingId: tc.id, stage: 3 }, 2, 2, tc.meta, 0, 25, false, 1, 0.7);
      drawCityBuildingLiveProps(cr0, { buildingId: tc.id, stage: 3 }, 2, 2, tc.meta, 0, 0, true, 1, 0.7);
      drawCityBuildingLiveProps(cr1, { buildingId: tc.id, stage: 3 }, 2, 2, tc.meta, 0, 25, true, 1, 0.7);
      expect(c0.ops.length).toBeGreaterThan(0);
      expect(JSON.stringify(c0.ops)).not.toBe(JSON.stringify(c1.ops));
      expect(JSON.stringify(cr0.ops)).toBe(JSON.stringify(cr1.ops));
    }
  });
});

describe('Wave 37: Rooftop Archetypes, Mansard Roof, Snow-Cap Integration & Facade Depth', () => {
  test('buildingSvg houseScene dispatches 4 distinct flat-roof archetypes, mansard roof, skylights, wrap-around awnings & snow-caps', () => {
    // 4 flat-roof archetypes on lv=3
    const flatScenes = [0, 1, 2, 3].map((v) => houseScene(3, v));
    const sigs = new Set(flatScenes.map((s) => JSON.stringify(s.items)));
    expect(sigs.size).toBe(4);
    // Archetype 1 has sedum garden (#5f8f47) when temperate, frosted snow beds (#e2e8f0) when snowy
    expect(flatScenes[1].items.some((it) => it.fill === '#5f8f47')).toBe(true);
    const flatSnow = houseScene(3, 1, { climate: 'arctic', snowy: true });
    expect(flatSnow.items.some((it) => it.fill === '#edf2f7')).toBe(true);
    expect(flatSnow.items.some((it) => it.fill === '#f8fafc')).toBe(true);
    expect(flatSnow.items.some((it) => it.fill === '#e2e8f0')).toBe(true);

    // Mansard roof on lv=2, v=3 (slate #475569)
    const mansard = houseScene(2, 3);
    expect(mansard.items.length).toBeGreaterThan(25);
    // Snow-cap pitched roof highlights (#f8fafc ridge & 1.3px eave lips)
    const snowyGable = houseScene(1, 0, { climate: 'arctic', snowy: true });
    expect(snowyGable.items.some((it) => it.stroke === '#f8fafc' && it.w === 1.3)).toBe(true);
    expect(snowyGable.items.some((it) => it.stroke === '#f8fafc' && it.w === 1.35)).toBe(true);

    // Flush skylight on standard pitched gable v % 3 === 1
    const skylightHouse = houseScene(1, 1);
    expect(skylightHouse.items.some((it) => it.fill === '#8dc5e6')).toBe(true);

    // Corner wrap-around storefront awning (v=0 has more items than v=2)
    expect(flatScenes[0].items.length).not.toBe(flatScenes[2].items.length);
  });

  test('recessed window depth (head-shadows & sill drop-shadows) and residential rooftop upgrades are emitted across SVG builders', () => {
    const h = houseScene(2, 0);
    expect(h.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.42)')).toBe(true);
    expect(h.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.24)')).toBe(true);

    const courtyard = cityResScene('courtyard_apts', 0);
    expect(courtyard.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.42)')).toBe(true);
    expect(courtyard.items.some((it) => it.stroke === '#7c5338')).toBe(true);

    const mid0 = cityResScene('midrise_apts', 0);
    const mid1 = cityResScene('midrise_apts', 1);
    expect(mid1.items.some((it) => it.fill === '#7db5d8')).toBe(true);
    expect(mid1.items.length).toBeGreaterThan(mid0.items.length);

    const school = civicScene('school', 0);
    expect(school.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.42)')).toBe(true);
    expect(school.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.24)')).toBe(true);

    const uni = techEduSvgScene('university', 0);
    expect(uni.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.42)')).toBe(true);

    const hotel = cultureHospitalitySvgScene('grand_hotel', 0);
    expect(hotel.items.some((it) => it.fill === 'rgba(15, 23, 42, 0.42)')).toBe(true);
  });

  test('zero Math.random across all 8 edited Wave 37 files', () => {
    const owned = [
      'js/renderer/layers/streetLife.js',
      'js/renderer/layers/atmosphere.js',
      'js/renderer/layers/cityBuildings.js',
      'js/renderer/svg/buildings/buildingSvg.js',
      'js/renderer/svg/buildings/cityResidentialSvg.js',
      'js/renderer/svg/buildings/civicSvg.js',
      'js/renderer/svg/buildings/techEduSvg.js',
      'js/renderer/svg/buildings/cultureHospitalitySvg.js',
    ];
    for (const rel of owned) {
      const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      expect(content).not.toContain('Math.random');
    }
  });
});
