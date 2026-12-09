import { describe, test, expect } from 'bun:test';
import {
  Smoke,
  KIND_SMOKE,
  KIND_DARK,
  KIND_STEAM_WISP,
  KIND_FOUNTAIN_SPRAY,
} from '../js/renderer/particles.js';
import {
  prepareCityBuildingBuckets,
  drawCityBuildings,
  drawCityBuildingLiveProps,
} from '../js/renderer/layers/cityBuildings.js';
import {
  UTILITIES_SERVICES_IDS,
  UTILITIES_SMOKE_ANCHORS,
  utilitiesServicesSvgScene,
} from '../js/renderer/svg/buildings/utilitiesServicesSvg.js';
import {
  SUPPLY_IND_SVG_IDS,
  SUPPLY_SMOKE_ANCHORS,
} from '../js/renderer/svg/buildings/supplyIndustrySvg.js';
import { CIVIC_SVG_IDS } from '../js/renderer/svg/buildings/civicSvg.js';
import { CITY_RES_SVG_IDS } from '../js/renderer/svg/buildings/cityResidentialSvg.js';
import {
  drawStationLife,
  drawSidewalkPedestrians,
  drawCurbsideParkedCars,
} from '../js/renderer/layers/streetLife.js';

function makeMockCtx() {
  const ops = [];
  return {
    ops,
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() {},
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry }); },
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle, alpha: this.globalAlpha }); },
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

describe('Wave 31: particles.js volumetric smoke, steam wisp & fountain spray', () => {
  test('pool size is 1000 and exports KIND_STEAM_WISP=9 & KIND_FOUNTAIN_SPRAY=10', () => {
    expect(KIND_STEAM_WISP).toBe(9);
    expect(KIND_FOUNTAIN_SPRAY).toBe(10);

    const smoke = new Smoke();
    for (let i = 0; i < 1000; i++) {
      expect(smoke.add(10, 10, 2, KIND_STEAM_WISP, 1.5)).toBe(true);
    }
    expect(smoke.count).toBe(1000);
    expect(smoke.add(10, 10, 2, KIND_STEAM_WISP, 1.5)).toBe(false);
  });

  test('KIND_STEAM_WISP drifts sinusoidally and KIND_FOUNTAIN_SPRAY falls under gravity and expires', () => {
    const smoke = new Smoke();
    const ctx = makeMockCtx();
    smoke.add(100, 100, 3, KIND_STEAM_WISP, 1.0, 0, -10);
    smoke.add(200, 200, 1.5, KIND_FOUNTAIN_SPRAY, 0.5, 4, -20);
    expect(smoke.count).toBe(2);

    smoke.draw(ctx, 0.25);
    expect(smoke.count).toBe(2);
    // Fountain spray vy increases under gravity (+62 * 0.25)
    expect(smoke.vy[1]).toBeGreaterThan(-20);

    // Advance past fountain spray life (0.5s), keep steam wisp (1.0s)
    smoke.draw(ctx, 0.35);
    expect(smoke.count).toBe(1);
    expect(smoke.kind[0]).toBe(KIND_STEAM_WISP);

    // Advance past steam wisp life
    smoke.draw(ctx, 0.6);
    expect(smoke.count).toBe(0);
  });

  test('KIND_SMOKE and KIND_DARK render 2-lobe volumetric puffs (outer halo + inner core)', () => {
    const smoke = new Smoke();
    const ctx = makeMockCtx();
    smoke.add(50, 50, 3, KIND_SMOKE, 2.0);
    smoke.add(80, 80, 3, KIND_DARK, 2.0);
    smoke.draw(ctx, 0.1);
    const arcs = ctx.ops.filter((o) => o.op === 'arc');
    const fills = ctx.ops.filter((o) => o.op === 'fill');
    expect(arcs.length).toBe(4);
    expect(fills.length).toBe(4);
  });
});

describe('Wave 31: SVG anchors, omitBlades & frozen catalog preservation', () => {
  test('UTILITIES_SMOKE_ANCHORS and SUPPLY_SMOKE_ANCHORS cover key stacks and catalogs remain intact', () => {
    expect(UTILITIES_SERVICES_IDS.length).toBe(8);
    expect(CIVIC_SVG_IDS.length).toBe(11);
    expect(CITY_RES_SVG_IDS.length).toBe(15);
    expect(SUPPLY_IND_SVG_IDS.length).toBeGreaterThanOrEqual(35);

    expect(Array.isArray(UTILITIES_SMOKE_ANCHORS.coal_power_plant)).toBe(true);
    expect(UTILITIES_SMOKE_ANCHORS.coal_power_plant.length).toBe(3);
    expect(Array.isArray(UTILITIES_SMOKE_ANCHORS.heating_plant)).toBe(true);
    expect(UTILITIES_SMOKE_ANCHORS.heating_plant.length).toBeGreaterThanOrEqual(1);

    for (const id of ['steel_mill', 'smelter', 'car_factory', 'food_plant', 'logistics_hub']) {
      expect(Array.isArray(SUPPLY_SMOKE_ANCHORS[id])).toBe(true);
      expect(SUPPLY_SMOKE_ANCHORS[id].length).toBeGreaterThanOrEqual(1);
    }
  });

  test('wind_turbine supports omitBlades: true without altering default scene', () => {
    const full = utilitiesServicesSvgScene('wind_turbine');
    const noBlades = utilitiesServicesSvgScene('wind_turbine', { omitBlades: true });
    expect(full).toBeTruthy();
    expect(noBlades).toBeTruthy();
    expect(noBlades.items.length).toBeLessThan(full.items.length);
  });
});

describe('Wave 31: cityBuildings.js smoke hooks, live props, parks, fallback & stages 0-1', () => {
  test('prepareCityBuildingBuckets emits smoke/steam/fountain particles when smoke & smokeOn are passed, and skips when reduceMotion is true', () => {
    const map = makeGridMap(16, 16);
    map.tiles[4 * 16 + 4].building = { type: 'city', anchor: true, buildingId: 'coal_power_plant', w: 3, h: 3, stage: 3, floors: 2 };
    map.tiles[10 * 16 + 4].building = { type: 'city', anchor: true, buildingId: 'steel_mill', w: 3, h: 2, stage: 3, floors: 2 };
    map.tiles[4 * 16 + 10].building = { type: 'city', anchor: true, buildingId: 'bakery_cafe', w: 1, h: 1, stage: 3, floors: 2 };
    map.tiles[8 * 16 + 10].building = { type: 'city', anchor: true, buildingId: 'pocket_park', w: 1, h: 1, stage: 3, floors: 0 };
    const state = { tick: 10, map, cityBuildings: [] };

    // Backward-compatible without smoke
    const passNoSmoke = prepareCityBuildingBuckets(state, null, { x0: 0, y0: 0, x1: 15, y1: 15 });
    expect(passNoSmoke.count).toBe(4);

    // Emits when smoke & smokeOn: true & !reduceMotion
    const smoke = new Smoke();
    prepareCityBuildingBuckets(state, null, { x0: 0, y0: 0, x1: 15, y1: 15 }, { smoke, smokeOn: true, reduceMotion: false });
    expect(smoke.count).toBeGreaterThanOrEqual(7);
    const kinds = new Set();
    for (let i = 0; i < smoke.count; i++) kinds.add(smoke.kind[i]);
    expect(kinds.has(KIND_STEAM_WISP)).toBe(true);
    expect(kinds.has(KIND_DARK)).toBe(true);
    expect(kinds.has(KIND_FOUNTAIN_SPRAY)).toBe(true);

    // reduceMotion suppresses emission
    const smokeRM = new Smoke();
    prepareCityBuildingBuckets(state, null, { x0: 0, y0: 0, x1: 15, y1: 15 }, { smoke: smokeRM, smokeOn: true, reduceMotion: true });
    expect(smokeRM.count).toBe(0);
  });

  test('drawCityBuildingLiveProps draws animated wind_turbine rotor and pulsing rooftop beacons, freezing on reduceMotion', () => {
    const ctxA = makeMockCtx();
    const ctxB = makeMockCtx();
    const turbine = { buildingId: 'wind_turbine', stage: 3 };
    const meta = { w: 1, h: 1, floors: 2, visualScale: 1, stage: 3 };

    drawCityBuildingLiveProps(ctxA, turbine, 5, 5, meta, 0, 10, false);
    drawCityBuildingLiveProps(ctxB, turbine, 5, 5, meta, 0, 25, false);
    const moveA = ctxA.ops.find((o) => o.op === 'moveTo');
    const moveB = ctxB.ops.find((o) => o.op === 'moveTo');
    expect(moveA).toBeTruthy();
    expect(moveB).toBeTruthy();
    expect(moveA.x).not.toBe(moveB.x);

    // reduceMotion freezes rotor regardless of tick
    const ctxR1 = makeMockCtx();
    const ctxR2 = makeMockCtx();
    drawCityBuildingLiveProps(ctxR1, turbine, 5, 5, meta, 0, 10, true);
    drawCityBuildingLiveProps(ctxR2, turbine, 5, 5, meta, 0, 99, true);
    expect(ctxR1.ops.find((o) => o.op === 'moveTo')).toEqual(ctxR2.ops.find((o) => o.op === 'moveTo'));

    // Beacons on all registered beacon buildings
    for (const bid of ['sky_residences', 'mega_tower', 'penthouse_condo', 'police_hq', 'fire_station', 'observatory']) {
      const ctx = makeMockCtx();
      drawCityBuildingLiveProps(ctx, { buildingId: bid, stage: 3 }, 3, 4, { w: 2, h: 2, floors: 6, visualScale: 1, stage: 3 }, 0, 12, false);
      expect(ctx.ops.filter((o) => o.op === 'arc').length).toBeGreaterThanOrEqual(2);
    }
  });

  test('drawCityBuildings renders park fountain/pedestrians, fallback <4 floor building, and stages 0-1', () => {
    const map = makeGridMap(12, 12);
    map.tiles[2 * 12 + 2].building = { type: 'city', anchor: true, buildingId: 'custom_park', w: 2, h: 2, floors: 0, stage: 3, category: 'park' };
    map.tiles[5 * 12 + 2].building = { type: 'city', anchor: true, buildingId: 'unknown_lowrise', w: 1, h: 1, floors: 2, stage: 3, category: 'commercial' };
    map.tiles[2 * 12 + 6].building = { type: 'city', anchor: true, buildingId: 'cottage', w: 1, h: 1, floors: 1, stage: 0 };
    map.tiles[5 * 12 + 6].building = { type: 'city', anchor: true, buildingId: 'cottage', w: 1, h: 1, floors: 1, stage: 1 };

    const ctx = makeMockCtx();
    drawCityBuildings(ctx, { state: { tick: 18, map } }, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { reduceMotion: false });
    expect(ctx.ops.filter((o) => o.op === 'fillRect').length).toBeGreaterThanOrEqual(8);
    expect(ctx.ops.filter((o) => o.op === 'arc').length).toBeGreaterThanOrEqual(10);
  });
});

describe('Wave 31: streetLife.js station commuters, sidewalk pedestrians, parked cars & zoom LOD', () => {
  test('drawStationLife draws waiting passengers for rail/bus/tram/metro and cargo crates for truck stops', () => {
    for (const stationType of ['rail', 'bus', 'tram', 'metro']) {
      const ctx = makeMockCtx();
      const tile = { building: { type: 'station', stationType } };
      drawStationLife(ctx, tile, 4, 5, 100, 100, 12, 1.0);
      expect(ctx.ops.filter((o) => o.op === 'arc').length).toBeGreaterThanOrEqual(2);
    }

    const truckCtx = makeMockCtx();
    const truckTile = { building: { type: 'station', stationType: 'truck' } };
    drawStationLife(truckCtx, truckTile, 4, 5, 100, 100, 12, 1.0);
    expect(truckCtx.ops.filter((o) => o.op === 'fillRect').length).toBeGreaterThanOrEqual(6);
  });

  test('drawSidewalkPedestrians and drawCurbsideParkedCars obey urban adjacency, zoom LOD, and never mutate state', () => {
    const map = makeGridMap(8, 8);
    map.tiles[3 * 8 + 3].building = { type: 'city', anchor: true, buildingId: 'cottage' };
    // Road adjacent to city tile
    map.tiles[3 * 8 + 4].road = 5;
    // Isolated rural road far from buildings
    map.tiles[7 * 8 + 7].road = 5;

    const snapshot = JSON.stringify(map);

    const urbanCtx = makeMockCtx();
    drawSidewalkPedestrians(urbanCtx, map.tiles[3 * 8 + 4], 4, 3, 200, 150, 20, 1.0, map);
    expect(urbanCtx.ops.filter((o) => o.op === 'fillRect').length).toBeGreaterThanOrEqual(1);

    const ruralCtx = makeMockCtx();
    drawSidewalkPedestrians(ruralCtx, map.tiles[7 * 8 + 7], 7, 7, 300, 250, 20, 1.0, map);
    expect(ruralCtx.ops.length).toBe(0);

    // Zoom LOD culling (< 0.65)
    const zoomOutCtx = makeMockCtx();
    drawSidewalkPedestrians(zoomOutCtx, map.tiles[3 * 8 + 4], 4, 3, 200, 150, 20, 0.5, map);
    drawStationLife(zoomOutCtx, { building: { type: 'station', stationType: 'rail' } }, 4, 3, 200, 150, 20, 0.5);
    drawCurbsideParkedCars(zoomOutCtx, map.tiles[3 * 8 + 4], 4, 3, 200, 150, 0.5, map);
    expect(zoomOutCtx.ops.length).toBe(0);

    // Find at least one urban road tile that deterministically spawns a curbside parked car
    let carDrawn = 0;
    for (let x = 0; x < 12; x++) {
      const m = makeGridMap(16, 8);
      m.tiles[2 * 16 + x].building = { type: 'house' };
      m.tiles[3 * 16 + x].road = 10;
      const cCtx = makeMockCtx();
      drawCurbsideParkedCars(cCtx, m.tiles[3 * 16 + x], x, 3, 150, 150, 1.0, m);
      if (cCtx.ops.length > 0) carDrawn++;
    }
    expect(carDrawn).toBeGreaterThanOrEqual(1);

    // Zero state mutation
    expect(JSON.stringify(map)).toBe(snapshot);
  });
});
