// Wave 21 Art & Sprites Tests:
//   - Bespoke isometric SVGs for heat_exchanger (1x1) & rail_construction_office (3x2)
//   - Distinct tracklayer_edk & catenary_car silhouettes + RCO alignment + isReduceMotion() guards
//   - drawUtilityConduits z-order (before smoke/colorGrade/atmosphere/aircraft/ghosts) & zoom prop
//   - Zoom LOD, per-corner thermal ring terrain sampling, pylon insulators, conduit hoppers/tees
//   - Category-aware nighttime emissives & blackout (powerRatio === 0) suppression
//   - Zero spinning locomotive wheels invariant

import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  UTILITIES_SERVICES_IDS,
  UTILITIES_SERVICES_META,
  utilitiesServicesSvgScene,
  utilitiesServicesSvgString,
} from '../js/renderer/svg/buildings/utilitiesServicesSvg.js';
import {
  SUPPLY_IND_FOOTPRINTS,
  SUPPLY_IND_SVG_IDS,
  supplyIndMultiScene,
  supplyIndSceneSvg,
} from '../js/renderer/svg/buildings/supplyIndustrySvg.js';
import {
  resolveVehicleSpec,
  constructionSpritePose,
  drawConstructionVehicle,
} from '../js/renderer/sprites/construction.js';
import { drawConstructionSites } from '../js/renderer/layers/construction.js';
import {
  drawUtilityOverlay,
  drawUtilityConduits,
} from '../js/renderer/layers/utilityOverlays.js';
import {
  tileGroundHeight,
  drawFactoryConduits,
} from '../js/renderer/layers/conduits.js';
import { drawWarmEmissivePools } from '../js/renderer/layers/colorGradePass.js';
import { drawNightBuildingLights } from '../js/renderer/layers/atmosphere.js';
import { setReduceMotion, isReduceMotion } from '../js/renderer/vehicleFx.js';
import { tileToScreen, TILE_H } from '../js/renderer/iso.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function makeRecordingCtx() {
  const ops = [];
  const fills = [];
  const strokes = [];
  const texts = [];
  const gradients = [];
  let _fillStyle = '#000';
  let _strokeStyle = '#000';
  return {
    ops,
    fills,
    strokes,
    texts,
    gradients,
    get fillStyle() { return _fillStyle; },
    set fillStyle(v) { _fillStyle = v; if (typeof v === 'string') fills.push(v); },
    get strokeStyle() { return _strokeStyle; },
    set strokeStyle(v) { _strokeStyle = v; if (typeof v === 'string') strokes.push(v); },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { ops.push(['save']); },
    restore() { ops.push(['restore']); },
    translate(x, y) { ops.push(['translate', x, y]); },
    scale(x, y) { ops.push(['scale', x, y]); },
    rotate(a) { ops.push(['rotate', a]); },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo(cpx, cpy, x, y) { ops.push(['quadraticCurveTo', cpx, cpy, x, y]); },
    rect(x, y, w, h) { ops.push(['rect', x, y, w, h]); },
    roundRect(x, y, w, h, r) { ops.push(['roundRect', x, y, w, h, r]); },
    fillRect(x, y, w, h) { ops.push(['fillRect', x, y, w, h, _fillStyle]); },
    strokeRect(x, y, w, h) { ops.push(['strokeRect', x, y, w, h, _strokeStyle]); },
    arc(x, y, r, s, e) { ops.push(['arc', x, y, r, s, e]); },
    ellipse(x, y, rx, ry) { ops.push(['ellipse', x, y, rx, ry]); },
    fill() { ops.push(['fill', _fillStyle]); },
    stroke() { ops.push(['stroke', _strokeStyle]); },
    setLineDash(d) { ops.push(['setLineDash', d]); },
    measureText(t) { return { width: String(t).length * 6 }; },
    fillText(t, x, y) { texts.push(String(t)); ops.push(['fillText', String(t), x, y]); },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const stops = [];
      const g = {
        stops,
        addColorStop(offset, color) { stops.push([offset, color]); },
      };
      gradients.push({ x0, y0, r0, x1, y1, r1, stops });
      return g;
    },
    createLinearGradient(x0, y0, x1, y1) {
      const stops = [];
      const g = {
        stops,
        addColorStop(offset, color) { stops.push([offset, color]); },
      };
      gradients.push({ x0, y0, x1, y1, stops });
      return g;
    },
  };
}

function makeFlatMap(w, h, filler = () => ({ terrain: 'grass', height: 0 })) {
  const tiles = new Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      tiles[y * w + x] = filler(x, y);
    }
  }
  return { width: w, height: h, tiles };
}

describe('Wave 21 P0 — Bespoke Isometric SVGs (heat_exchanger & rail_construction_office)', () => {
  test('heat_exchanger generates valid 1x1 isometric SVG with #fb923c thermal headers and zero raster', () => {
    const scene = utilitiesServicesSvgScene('heat_exchanger');
    expect(scene).not.toBeNull();
    expect(scene.id).toBe('heat_exchanger');
    expect(scene.items.length).toBeGreaterThan(8);

    const svg = utilitiesServicesSvgString('heat_exchanger');
    expect(svg).not.toBeNull();
    expect(svg).toContain('<svg ');
    expect(svg).toContain('width="64"');
    expect(svg).toContain('height="160"');
    expect(svg).toContain('#fb923c');
    expect(svg).not.toContain('<image');

    // Preserve frozen 8-building catalog contract for utilitiesServicesSvg.test.js
    expect(UTILITIES_SERVICES_IDS.length).toBe(8);
    expect(Object.keys(UTILITIES_SERVICES_META).length).toBe(8);
  });

  test('rail_construction_office generates valid 3x2 frontAnchored SVG with #f59e0b amber trim and gantry crane', () => {
    expect(SUPPLY_IND_FOOTPRINTS.rail_construction_office).toEqual([3, 2]);
    // Preserve frozen 38-building catalog contract for supplyIndustrySvg.test.js
    expect(SUPPLY_IND_SVG_IDS.length).toBe(38);

    const scene = supplyIndMultiScene('rail_construction_office', 0);
    expect(scene).not.toBeNull();
    expect(scene.frontAnchored).toBe(true);
    expect(scene.fw).toBe(3);
    expect(scene.fh).toBe(2);
    expect(scene.items.length).toBeGreaterThan(15);

    const svg = supplyIndSceneSvg(scene);
    expect(svg).toContain('<svg ');
    expect(svg).toContain('#f59e0b');
    expect(svg).not.toContain('<image');
  });

  test('cityBuildings.js wires heat_exchanger and rail_construction_office without generic fallback', () => {
    const src = readFileSync(resolve(ROOT, 'js/renderer/layers/cityBuildings.js'), 'utf8');
    expect(src).toContain('getUtilitiesServicesSprite');
    expect(src).toContain('vectorSupplyIndSprite');
    expect(src).toContain('heat_exchanger');
    expect(src).toContain('rail_construction_office');
  });
});

describe('Wave 21 P0 — Distinct tracklayer_edk & catenary_car Silhouettes & RCO Alignment', () => {
  test('resolveVehicleSpec resolves RAIL_CONSTRUCTION_VEHICLES specs', () => {
    const edk = resolveVehicleSpec('tracklayer_edk');
    const cat = resolveVehicleSpec('catenary_car');
    expect(edk.id).toBe('tracklayer_edk');
    expect(cat.id).toBe('catenary_car');
    expect(edk.name).toContain('EDK');
    expect(cat.name).toContain('Catenary');
  });

  test('tracklayer_edk and catenary_car draw distinct bespoke silhouettes with static bogies', () => {
    const ctxEdk = makeRecordingCtx();
    drawConstructionVehicle(ctxEdk, 100, 100, { vehicleType: 'tracklayer_edk', state: 'working', t: 1.5 });
    expect(ctxEdk.fills).toContain('#2563eb');
    expect(ctxEdk.strokes).toContain('#facc15');

    const ctxCat = makeRecordingCtx();
    drawConstructionVehicle(ctxCat, 100, 100, { vehicleType: 'catenary_car', state: 'working', t: 1.5 });
    expect(ctxCat.fills).toContain('#eab308');
    expect(ctxCat.fills).toContain('#1e293b');
    // Distinct palettes between the two RCO vehicles
    expect(ctxEdk.fills).not.toContain('#eab308');
    expect(ctxCat.fills).not.toContain('#2563eb');
  });

  test('layers/construction.js preserves tl.vehicleType and centers drawWorkTile at p.y ± HALF_H', () => {
    const ctx = makeRecordingCtx();
    const heights = { tileH: () => 0 };
    const map = makeFlatMap(16, 16);
    const game = {
      state: {
        day: 10,
        map,
        construction: {
          jobs: [
            {
              id: 'job-1',
              status: 'active',
              progress: 0.4,
              tiles: [{ x: 5, y: 5 }],
              workers: [],
            },
          ],
        },
        railConstruction: {
          enabled: true,
          jobs: [],
        },
      },
    };
    const range = { x0: 0, x1: 12, y0: 0, y1: 12 };
    drawConstructionSites(ctx, game, heights, range);

    // Verify drawWorkTile diamond top vertex is centered at p.y - TILE_H / 2 (not p.y)
    const p = tileToScreen(5, 5, 0);
    const firstMove = ctx.ops.find((op) => op[0] === 'moveTo');
    expect(firstMove).toBeDefined();
    expect(firstMove[2]).toBeCloseTo(p.y - TILE_H / 2, 1);

    // Verify source preserves tl.vehicleType instead of overwriting to 'track_layer'
    const layerSrc = readFileSync(resolve(ROOT, 'js/renderer/layers/construction.js'), 'utf8');
    expect(layerSrc).toContain("vehicleType: tl.vehicleType || 'track_layer'");
    expect(layerSrc).not.toContain("vehicleType: 'track_layer'");
  });

  test('isReduceMotion() freezes constructionSpritePose and guards drawTowerCrane', () => {
    const prev = isReduceMotion();
    try {
      setReduceMotion(true);
      const poseA = constructionSpritePose({ vehicleType: 'tracklayer_edk', state: 'working', t: 0.1 });
      const poseB = constructionSpritePose({ vehicleType: 'tracklayer_edk', state: 'working', t: 7.9 });
      expect(poseA.frame).toBe(poseB.frame);
      expect(poseA.beaconOn).toBe(false);
      expect(poseA.sparkOn).toBe(false);

      const citySrc = readFileSync(resolve(ROOT, 'js/renderer/layers/cityBuildings.js'), 'utf8');
      expect(citySrc).toContain('isReduceMotion');
      expect(citySrc).toMatch(/drawTowerCrane[\s\S]*?isReduceMotion\(\)/);
    } finally {
      setReduceMotion(prev);
    }
  });
});

describe('Wave 21 P0 — drawUtilityConduits Z-Order & Zoom Propagation in renderer.js', () => {
  test('base utility conduits render after drawFactoryConduits and before smoke, colorGrade, atmosphere, aircraft, and buildGhost', () => {
    const src = readFileSync(resolve(ROOT, 'js/renderer/renderer.js'), 'utf8');
    const idxFactory = src.indexOf('drawFactoryConduits(ctx, state, this.heights, range');
    const idxBaseUtil = src.indexOf("mode: 'base', zoom: cam.zoom");
    const idxSmoke = src.indexOf('this.smoke.draw(');
    const idxGrade = src.indexOf('drawTimeOfDayColorGrade(');
    const idxEmissive = src.indexOf('drawWarmEmissivePools(');
    const idxAtmo = src.indexOf('drawAtmosphereOverlay(');
    const idxAircraft = src.indexOf('drawAircraftLayer(');
    const idxGhost = src.indexOf('drawPreviewGhost(');

    expect(idxFactory).toBeGreaterThan(-1);
    expect(idxBaseUtil).toBeGreaterThan(idxFactory);
    expect(idxSmoke).toBeGreaterThan(idxBaseUtil);
    expect(idxGrade).toBeGreaterThan(idxBaseUtil);
    expect(idxEmissive).toBeGreaterThan(idxBaseUtil);
    expect(idxAtmo).toBeGreaterThan(idxBaseUtil);
    expect(idxAircraft).toBeGreaterThan(idxBaseUtil);
    expect(idxGhost).toBeGreaterThan(idxBaseUtil);

    // Zoom propagated to all three draw calls
    expect(src).toContain('drawFactoryConduits(ctx, state, this.heights, range, { zoom: cam.zoom })');
    expect(src).toContain('drawUtilityOverlay(ctx, state, this.heights, { mode: utilityMode, heights: this.heights, range, zoom: cam.zoom })');
    expect(src).toContain('mode: utilityMode, zoom: cam.zoom');
  });
});

describe('Wave 21 P1 — Zoom LOD, Per-Corner Terrain Ring, Pylon Insulators & Conduit Terminals', () => {
  test('drawUtilityOverlay hides ok dispatch pills when zoom < 0.65 while keeping critical/warn alerts', () => {
    const state = {
      map: makeFlatMap(20, 20),
      powerGrid: {
        byBuilding: {
          'ok-b': 1.0,
          'crit-b': 0.0,
        },
      },
      cityBuildings: [
        { id: 'ok-b', buildingId: 'factory', x: 4, y: 4, w: 1, h: 1, powerRatio: 1.0 },
        { id: 'crit-b', buildingId: 'factory', x: 8, y: 8, w: 1, h: 1, powerRatio: 0.0 },
      ],
    };
    const heights = { centerH: () => 0 };
    const range = { x0: 0, x1: 19, y0: 0, y1: 19 };

    const ctxFar = makeRecordingCtx();
    drawUtilityOverlay(ctxFar, state, heights, { mode: 'power', range, zoom: 0.5 });

    const ctxNear = makeRecordingCtx();
    drawUtilityOverlay(ctxNear, state, heights, { mode: 'power', range, zoom: 1.0 });

    // At zoom 1.0 both buildings get pills; at zoom 0.5 only the critical building gets a pill
    expect(ctxNear.texts.length).toBeGreaterThan(ctxFar.texts.length);
    expect(ctxFar.texts.length).toBeGreaterThan(0);
  });

  test('drawThermalCoverageRing samples per-corner terrain heights around heating hubs', () => {
    const sampled = [];
    const heights = {
      centerH(x, y) {
        sampled.push([x, y]);
        return 0;
      },
    };
    const state = {
      map: makeFlatMap(40, 40),
      cityBuildings: [
        { id: 'hp-1', buildingId: 'heating_plant', x: 15, y: 15, w: 1, h: 1, lastRan: true },
      ],
      heatingNetwork: {
        byBuilding: { 'hp-1': { heatRatio: 1, demandMW: 0, supplyMW: 20 } },
      },
    };
    const ctx = makeRecordingCtx();
    drawUtilityOverlay(ctx, state, heights, { mode: 'heating', range: { x0: 0, x1: 39, y0: 0, y1: 39 }, zoom: 1.0 });

    // Must sample distinct N/E/S/W corner coordinates, not only the center (15, 15)
    const distinctCoords = new Set(sampled.map(([x, y]) => `${x},${y}`));
    expect(distinctCoords.size).toBeGreaterThanOrEqual(4);
  });

  test('drawUtilityConduits draws ceramic insulator caps on power pylons and manifold tees on heating pipes', () => {
    const ctx = makeRecordingCtx();
    const heights = { centerH: () => 0 };
    const state = {
      map: makeFlatMap(20, 20),
      utilityLinks: {
        links: [
          { id: 'p-1', kind: 'power_line', tiles: [{ x: 2, y: 2 }, { x: 5, y: 2 }] },
          { id: 'h-1', kind: 'heating_pipe', tiles: [{ x: 2, y: 6 }, { x: 5, y: 6 }] },
        ],
      },
    };
    drawUtilityConduits(ctx, state, heights, { x0: 0, x1: 19, y0: 0, y1: 19 }, { mode: 'base', zoom: 1.0 });

    // Pylon insulator caps use 2x2 rect calls and ceramic off-white fill
    const rectOps = ctx.ops.filter((op) => op[0] === 'rect');
    expect(rectOps.length).toBeGreaterThanOrEqual(4);
    expect(ctx.fills).toContain('#d6d3d1');
    // Heating pipe manifold tees draw orange/slate flange strokes
    expect(ctx.strokes).toContain('#fb923c');
  });

  test('conduits.js tileGroundHeight supports centerH, tileH, and map.tiles fallbacks', () => {
    expect(tileGroundHeight({ centerH: () => 12 }, 3, 4)).toBe(12);
    expect(tileGroundHeight({ tileH: () => 9 }, 3, 4)).toBe(9);
    const map = makeFlatMap(10, 10, () => ({ height: 7 }));
    expect(tileGroundHeight(null, 3, 4, map)).toBe(7);
    expect(tileGroundHeight(null, 3, 4, null)).toBe(0);
  });

  test('drawFactoryConduits reduces detail when zoom < 0.55 and draws endpoint hoppers & tees', () => {
    const state = {
      map: makeFlatMap(20, 20),
      factoryConduits: {
        links: [
          { id: 'c-1', kind: 'conveyor', resource: 'coal', fromId: 'a', toId: 'b', tiles: [{ x: 2, y: 2 }, { x: 6, y: 2 }], active: true },
          { id: 'p-1', kind: 'pipeline', resource: 'crude_oil', fromId: 'c', toId: 'd', tiles: [{ x: 2, y: 5 }, { x: 6, y: 5 }], active: true },
        ],
      },
    };
    const heights = { centerH: () => 0 };
    const range = { x0: 0, x1: 19, y0: 0, y1: 19 };

    const ctxNear = makeRecordingCtx();
    drawFactoryConduits(ctxNear, state, heights, range, { zoom: 1.0 });

    const ctxFar = makeRecordingCtx();
    drawFactoryConduits(ctxFar, state, heights, range, { zoom: 0.4 });

    expect(ctxNear.ops.length).toBeGreaterThan(ctxFar.ops.length);
    // Steel hopper / flange fills present at both zoom levels
    expect(ctxNear.fills).toContain('#475569');
    expect(ctxFar.fills).toContain('#475569');
  });
});

describe('Wave 21 P2 — Category-Aware Nighttime Emissives & Blackout Response', () => {
  const makeNightState = () => {
    const map = makeFlatMap(12, 12);
    map.tiles[2 * 12 + 2] = { terrain: 'grass', height: 0, building: { type: 'city', id: 'blackout-1', buildingId: 'residential', powerRatio: 0 } };
    map.tiles[3 * 12 + 3] = { terrain: 'grass', height: 0, building: { type: 'city', id: 'hx-1', buildingId: 'heat_exchanger', powerRatio: 1 } };
    map.tiles[4 * 12 + 4] = { terrain: 'grass', height: 0, building: { type: 'city', id: 'pw-1', buildingId: 'substation', powerRatio: 1 } };
    map.tiles[5 * 12 + 5] = { terrain: 'grass', height: 0, building: { type: 'city', id: 'rco-1', buildingId: 'rail_construction_office', powerRatio: 1 } };
    return {
      map,
      cityBuildings: [
        { id: 'blackout-1', buildingId: 'residential', x: 2, y: 2, w: 1, h: 1, powerRatio: 0 },
        { id: 'hx-1', buildingId: 'heat_exchanger', x: 3, y: 3, w: 1, h: 1, powerRatio: 1 },
        { id: 'pw-1', buildingId: 'substation', x: 4, y: 4, w: 1, h: 1, powerRatio: 1 },
        { id: 'rco-1', buildingId: 'rail_construction_office', x: 5, y: 5, w: 1, h: 1, powerRatio: 1 },
      ],
      powerGrid: {
        byBuilding: {
          'blackout-1': 0,
          'hx-1': 1,
          'pw-1': 1,
          'rco-1': 1,
        },
      },
      timeOfDay: { hour: 23 },
    };
  };

  test('drawWarmEmissivePools skips powerRatio === 0 buildings and tints heating, power, and RCO pools', () => {
    const state = makeNightState();
    const heights = { centerH: () => 0 };
    const range = { x0: 0, x1: 11, y0: 0, y1: 11 };
    const grade = { hour: 23, emissiveStrength: 1.0, phase: 'night' };

    const ctx = makeRecordingCtx();
    drawWarmEmissivePools(ctx, state, heights, range, grade, null, 0);

    // 3 powered buildings should produce 3 radial gradients; blackout-1 (powerRatio 0) must be skipped
    expect(ctx.gradients.length).toBe(3);
    const stopColors = ctx.gradients.flatMap((g) => g.stops.map((s) => s[1]));
    expect(stopColors.some((c) => c.includes('249, 115, 22'))).toBe(true); // furnace-orange
    expect(stopColors.some((c) => c.includes('56, 189, 248'))).toBe(true); // electric-blue
    expect(stopColors.some((c) => c.includes('245, 158, 11'))).toBe(true); // RCO amber
  });

  test('drawNightBuildingLights skips window dots on powerRatio === 0 buildings and tints category windows', () => {
    const state = makeNightState();
    const heights = { centerH: () => 0 };
    const range = { x0: 0, x1: 11, y0: 0, y1: 11 };

    // First verify blackout-only map emits zero window dots
    const bMap = makeFlatMap(6, 6);
    bMap.tiles[2 * 6 + 2] = { terrain: 'grass', height: 0, building: { type: 'city', id: 'b0', buildingId: 'residential', powerRatio: 0 } };
    const blackoutOnlyState = {
      map: bMap,
      cityBuildings: [{ id: 'b0', buildingId: 'residential', x: 2, y: 2, w: 1, h: 1, powerRatio: 0 }],
    };
    const ctxBlackout = makeRecordingCtx();
    drawNightBuildingLights(ctxBlackout, blackoutOnlyState.map, heights, { x0: 0, x1: 5, y0: 0, y1: 5 }, 1.0, blackoutOnlyState);
    expect(ctxBlackout.ops.filter((op) => op[0] === 'fill').length).toBe(0);

    // Full night state emits category-tinted windows for powered utility/RCO buildings
    const ctx = makeRecordingCtx();
    drawNightBuildingLights(ctx, state.map, heights, range, 1.0, state);
    const fillColors = ctx.ops.filter((op) => op[0] === 'fill').map((op) => op[1]);
    expect(fillColors.length).toBeGreaterThan(0);
    expect(fillColors.some((c) => c.includes('249, 115, 22'))).toBe(true);
    expect(fillColors.some((c) => c.includes('56, 189, 248'))).toBe(true);
    expect(fillColors.some((c) => c.includes('245, 158, 11'))).toBe(true);
  });
});

describe('Wave 21 Invariant — Zero Spinning Locomotive Wheels', () => {
  test('rail sprites and construction vehicles contain no rotating wheel/spoke animations', () => {
    const files = [
      'js/renderer/sprites/trains.js',
      'js/renderer/trainAnim.js',
      'js/renderer/sprites/construction.js',
    ];
    for (const rel of files) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(src).not.toMatch(/wheelAngle|wheelRot|spinWheel|spokeAngle|rotatingWheel/i);
    }
  });
});
