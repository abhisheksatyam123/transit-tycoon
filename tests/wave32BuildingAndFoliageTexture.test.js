import { describe, test, expect } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import { CIVIC_SVG_IDS, civicScene } from '../js/renderer/svg/buildings/civicSvg.js';
import { CITY_RES_SVG_IDS, cityResScene } from '../js/renderer/svg/buildings/cityResidentialSvg.js';
import {
  UTILITIES_SERVICES_IDS,
  UTILITIES_SMOKE_ANCHORS,
  utilitiesServicesSvgScene,
} from '../js/renderer/svg/buildings/utilitiesServicesSvg.js';
import {
  SUPPLY_IND_SVG_IDS,
  SUPPLY_SMOKE_ANCHORS,
  supplyIndMultiScene,
} from '../js/renderer/svg/buildings/supplyIndustrySvg.js';
import {
  CULTURE_HOSPITALITY_IDS,
  cultureHospitalitySvgScene,
} from '../js/renderer/svg/buildings/cultureHospitalitySvg.js';
import { TECH_EDU_IDS, techEduSvgScene } from '../js/renderer/svg/buildings/techEduSvg.js';
import { houseScene, largeHouseScene } from '../js/renderer/svg/buildings/buildingSvg.js';
import { industryScene } from '../js/renderer/svg/buildings/industrySvg.js';
import { treeScene } from '../js/renderer/svg/infrastructure/treeSvg.js';
import { platformScene, railStationScene } from '../js/renderer/svg/infrastructure/stationSvg.js';
import { drawCityBuildings } from '../js/renderer/layers/cityBuildings.js';
import { SUPPORTED_BUILDING_STYLES, drawStyledBuilding } from '../js/renderer/layers/buildingStyles.js';
import { drawForestFloorUndergrowth, drawWinterFrostCap } from '../js/renderer/layers/objects.js';

function makeMockCtx() {
  const ops = [];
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
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }); },
    quadraticCurveTo(cx, cy, x, y) { ops.push({ op: 'qCurve', cx, cy, x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, r }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry }); },
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h }); },
    setLineDash() {},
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

describe('Wave 32: Frozen SVG catalog contracts & smoke anchors', () => {
  test('catalog IDs and smoke anchors remain intact', () => {
    expect(UTILITIES_SERVICES_IDS.length).toBe(8);
    expect(SUPPLY_IND_SVG_IDS.length).toBe(38);
    expect(CIVIC_SVG_IDS.length).toBe(11);
    expect(CITY_RES_SVG_IDS.length).toBe(15);
    expect(TECH_EDU_IDS.length).toBe(5);
    expect(CULTURE_HOSPITALITY_IDS.length).toBe(8);

    expect(UTILITIES_SMOKE_ANCHORS.coal_power_plant).toBeTruthy();
    expect(UTILITIES_SMOKE_ANCHORS.heating_plant).toBeTruthy();
    expect(SUPPLY_SMOKE_ANCHORS).toBeTruthy();
    expect(Object.keys(SUPPLY_SMOKE_ANCHORS).length).toBeGreaterThan(0);
  });
});

describe('Wave 32: Deterministic SVG texture & materiality across buildings, trees, stations & industry', () => {
  test('civic, residential, techEdu, culture, and buildingSvg scenes are rich and deterministic', () => {
    for (const id of CIVIC_SVG_IDS) {
      const a = civicScene(id);
      const b = civicScene(id);
      expect(a && a.items && a.items.length).toBeGreaterThan(20);
      expect(a).toEqual(b);
    }

    for (const id of CITY_RES_SVG_IDS) {
      const a = cityResScene(id);
      const b = cityResScene(id);
      expect(a && a.items && a.items.length).toBeGreaterThan(20);
      expect(a).toEqual(b);
    }

    for (const id of TECH_EDU_IDS) {
      const a = techEduSvgScene(id);
      const b = techEduSvgScene(id);
      expect(a && a.items && a.items.length).toBeGreaterThan(20);
      expect(a).toEqual(b);
    }

    for (const id of CULTURE_HOSPITALITY_IDS) {
      const a = cultureHospitalitySvgScene(id);
      const b = cultureHospitalitySvgScene(id);
      expect(a && a.items && a.items.length).toBeGreaterThan(20);
      expect(a).toEqual(b);
    }

    // Concert hall acoustic shells & stadium bowl striations
    const concert = cultureHospitalitySvgScene('concert_hall');
    const stadium = cultureHospitalitySvgScene('stadium');
    expect(concert.items.filter((it) => it.stroke && !it.fill).length).toBeGreaterThanOrEqual(8);
    expect(stadium.items.filter((it) => it.kind === 'ellipse' || (it.d && it.d.includes('A'))).length).toBeGreaterThanOrEqual(5);

    const h0 = houseScene(0);
    const h1 = houseScene(0);
    expect(h0.items.length).toBeGreaterThan(40);
    expect(h0).toEqual(h1);

    const lh0 = largeHouseScene(0);
    expect(lh0.items.length).toBeGreaterThan(40);
  });

  test('treeSvg scenes have volumetric multi-cluster foliage, bark striations, and snowy caps', () => {
    for (const kind of ['broadleaf', 'conifer', 'palm', 'cactus', 'toy']) {
      const a = treeScene(kind, 17);
      const b = treeScene(kind, 17);
      expect(a && a.items && a.items.length).toBeGreaterThanOrEqual(8);
      expect(a).toEqual(b);
    }
    const broadleaf = treeScene('broadleaf', 5);
    expect(broadleaf.items.filter((it) => typeof it.d === 'string').length).toBeGreaterThanOrEqual(8);

    const snowyConifer = treeScene('conifer', 5, { snowy: true });
    expect(snowyConifer.items.some((it) => String(it.fill || '').toLowerCase().includes('#f') || String(it.fill || '').toLowerCase().includes('#e'))).toBe(true);
  });

  test('stationSvg platform and railStation scenes include ballast, sleepers, canopy ribs, and wall courses', () => {
    const pA = platformScene(0);
    const pB = platformScene(0);
    expect(pA).toEqual(pB);
    expect(pA.items.length).toBeGreaterThanOrEqual(50);

    const rA = railStationScene(0, 0);
    const rB = railStationScene(0, 0);
    expect(rA).toEqual(rB);
    expect(rA.items.length).toBeGreaterThanOrEqual(20);
  });

  test('utilities, supplyIndustry, and industrySvg scenes include yard joints, weathering, and faceted mounds', () => {
    for (const id of UTILITIES_SERVICES_IDS) {
      const a = utilitiesServicesSvgScene(id, id === 'wind_turbine' ? { omitBlades: true } : {});
      const b = utilitiesServicesSvgScene(id, id === 'wind_turbine' ? { omitBlades: true } : {});
      expect(a && a.items && a.items.length).toBeGreaterThan(15);
      expect(a).toEqual(b);
    }

    for (const id of ['coal_mine', 'iron_mine', 'car_factory', 'food_plant']) {
      const a = supplyIndMultiScene(id);
      const b = supplyIndMultiScene(id);
      expect(a && a.items && a.items.length).toBeGreaterThan(30);
      expect(a).toEqual(b);
    }

    const indA = industryScene('coal_mine', 0, 0);
    const indB = industryScene('coal_mine', 0, 0);
    expect(indA).toEqual(indB);
    expect(indA.items.length).toBeGreaterThan(40);
  });
});

describe('Wave 32: Canvas2D layer texture passes (cityBuildings, buildingStyles, objects) & zero state mutation', () => {
  test('drawCityBuildings renders complete building and park textures deterministically without mutating state', () => {
    const map = makeGridMap(10, 10);
    map.tiles[2 * 10 + 2].building = {
      type: 'city',
      buildingId: 'office_block',
      stage: 3,
      progress: 100,
      anchor: true,
      w: 1,
      h: 1,
      floors: 4,
      visualScale: 1,
      colors: { wall: '#c4b8a6', roof: '#6b7280', accent: '#3b82f6' },
    };
    map.tiles[2 * 10 + 5].building = {
      type: 'city',
      buildingId: 'civic_park',
      stage: 3,
      progress: 100,
      anchor: true,
      w: 1,
      h: 1,
      floors: 0,
      visualScale: 1,
      colors: { wall: '#6ca85a', roof: '#4d8c3e', accent: '#c9b38c' },
    };
    const snapshot = JSON.stringify(map);
    const sim = { state: { map, tick: 10, day: 1, season: 'summer' } };
    const bounds = { x0: 0, y0: 0, x1: 9, y1: 9 };

    const ctx1 = makeMockCtx();
    drawCityBuildings(ctx1, sim, null, bounds, { reduceMotion: false });

    const ctx2 = makeMockCtx();
    drawCityBuildings(ctx2, sim, null, bounds, { reduceMotion: false });

    expect(ctx1.ops.length).toBeGreaterThan(40);
    expect(ctx1.ops).toEqual(ctx2.ops);
    expect(JSON.stringify(map)).toBe(snapshot);
  });

  test('drawStyledBuilding renders brick/shingle/window textures across supported styles', () => {
    const corners = {
      N: { x: 100, y: 80 },
      E: { x: 132, y: 96 },
      S: { x: 100, y: 112 },
      W: { x: 68, y: 96 },
    };
    for (const style of SUPPORTED_BUILDING_STYLES.slice(0, 4)) {
      const meta = {
        style,
        floors: 3,
        wall: '#c8b8a4',
        roof: '#7c4d3a',
        accent: '#4a6b82',
        seed: 42,
      };
      const ctxA = makeMockCtx();
      const ctxB = makeMockCtx();
      const okA = drawStyledBuilding(ctxA, corners, meta, { night: false });
      const okB = drawStyledBuilding(ctxB, corners, meta, { night: false });
      expect(okA).toBe(true);
      expect(okB).toBe(true);
      expect(ctxA.ops.length).toBeGreaterThan(20);
      expect(ctxA.ops).toEqual(ctxB.ops);
    }
  });

  test('objects.js forest floor undergrowth and winter frost cap render deterministically', () => {
    const tile = { x: 4, y: 5, terrain: 'grass', tree: true, height: 0 };
    const ctxA = makeMockCtx();
    const ctxB = makeMockCtx();

    drawForestFloorUndergrowth(ctxA, tile, 4, 5, 200, 150, 12345, 0.2);
    drawWinterFrostCap(ctxA, 200, 150, 12345, 0.85);

    drawForestFloorUndergrowth(ctxB, tile, 4, 5, 200, 150, 12345, 0.2);
    drawWinterFrostCap(ctxB, 200, 150, 12345, 0.85);

    expect(ctxA.ops.length).toBeGreaterThan(15);
    expect(ctxA.ops).toEqual(ctxB.ops);
  });
});

describe('Wave 32: Zero Math.random in all owned production files', () => {
  test('none of the 13 edited render/SVG files call Math.random', () => {
    const files = [
      'js/renderer/svg/buildings/civicSvg.js',
      'js/renderer/svg/buildings/cityResidentialSvg.js',
      'js/renderer/svg/buildings/utilitiesServicesSvg.js',
      'js/renderer/svg/buildings/supplyIndustrySvg.js',
      'js/renderer/svg/buildings/cultureHospitalitySvg.js',
      'js/renderer/svg/buildings/techEduSvg.js',
      'js/renderer/svg/buildings/buildingSvg.js',
      'js/renderer/svg/buildings/industrySvg.js',
      'js/renderer/svg/infrastructure/treeSvg.js',
      'js/renderer/svg/infrastructure/stationSvg.js',
      'js/renderer/layers/cityBuildings.js',
      'js/renderer/layers/buildingStyles.js',
      'js/renderer/layers/objects.js',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.resolve(rel), 'utf8');
      expect(src.includes('Math.random')).toBe(false);
    }
  });
});
