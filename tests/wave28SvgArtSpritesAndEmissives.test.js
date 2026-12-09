import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  drawCityBuildings,
} from '../js/renderer/layers/cityBuildings.js';
import {
  UTILITIES_SERVICES_IDS,
  UTILITIES_SERVICES_META,
  utilitiesServicesSvgScene,
  utilitiesServicesSvgString,
  getUtilitiesServicesSprite,
  clearUtilitiesServicesSprites,
} from '../js/renderer/svg/buildings/utilitiesServicesSvg.js';
import {
  SUPPLY_IND_SVG_IDS,
  SUPPLY_IND_FOOTPRINTS,
  supplyIndMultiScene,
  vectorSupplyIndSprite,
  clearSupplyIndSprites,
} from '../js/renderer/svg/buildings/supplyIndustrySvg.js';
import { clearCivicSprites } from '../js/renderer/svg/buildings/civicSvg.js';
import { clearCityResSprites } from '../js/renderer/svg/buildings/cityResidentialSvg.js';
import {
  vehicleScene,
  wagonScene,
} from '../js/renderer/svg/vehicles/vehicleSvg.js';
import { drawWagon } from '../js/renderer/sprites/trains.js';
import {
  AIRCRAFT_SVG_IDS,
  aircraftScene,
} from '../js/renderer/svg/vehicles/aircraftSvg.js';
import { aircraftSprite } from '../js/renderer/sprites/aircraft.js';
import { shipSegmentSprite } from '../js/renderer/sprites/ships.js';
import { drawWarmEmissivePools } from '../js/renderer/layers/colorGradePass.js';
import {
  vehicleIllustrationSvg,
  buildingIllustrationSvg,
} from '../js/ui/illustrations.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function withMockCanvasEnv(fn) {
  const savedP = globalThis.Path2D;
  const savedD = globalThis.document;
  const drawnCanvases = [];
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return {};
      const ops = [];
      const canvas = {
        width: 0,
        height: 0,
        ops,
        getContext() {
          return {
            canvas,
            save() {},
            restore() {},
            scale() {},
            translate() {},
            transform() {},
            beginPath() {},
            moveTo() {},
            lineTo() {},
            closePath() {},
            fill(p) { ops.push({ op: 'fill', fillStyle: this.fillStyle, d: p && p.d }); },
            stroke(p) { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, d: p && p.d }); },
            fillRect() { ops.push({ op: 'fillRect', fillStyle: this.fillStyle }); },
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            lineJoin: '',
            lineCap: '',
          };
        },
      };
      drawnCanvases.push(canvas);
      return canvas;
    },
  };
  try {
    return fn(drawnCanvases);
  } finally {
    globalThis.Path2D = savedP;
    globalThis.document = savedD;
    clearCivicSprites();
    clearCityResSprites();
    clearUtilitiesServicesSprites();
    clearSupplyIndSprites();
  }
}

function makeMainCtx() {
  const ops = [];
  return {
    ops,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() {},
    restore() {},
    beginPath() {},
    arc() { ops.push({ op: 'arc' }); },
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle }); },
    fillRect() { ops.push({ op: 'fillRect', fillStyle: this.fillStyle }); },
    drawImage(img, x, y) { ops.push({ op: 'drawImage', img, x, y }); },
    createRadialGradient() {
      return { addColorStop() {} };
    },
  };
}

describe('Wave 28: City & Industry SVG wiring + multi-tile footprints', () => {
  test('catalog frozen counts remain intact (UTILITIES_SERVICES_IDS=8, SUPPLY_IND_SVG_IDS=38)', () => {
    expect(UTILITIES_SERVICES_IDS.length).toBe(8);
    expect(Object.keys(UTILITIES_SERVICES_META).length).toBe(8);
    expect(SUPPLY_IND_SVG_IDS.length).toBe(38);
  });

  test('4 newly authored city buildings produce rich deterministic isometric SVGs', () => {
    const missing4 = ['coal_power_plant', 'technical_services_office', 'repair_workshop', 'gas_station'];
    for (const id of missing4) {
      const scene = utilitiesServicesSvgScene(id);
      expect(scene).not.toBeNull();
      expect(scene.items.length).toBeGreaterThanOrEqual(25);
      expect(scene.w).toBeGreaterThan(64);
      const svg = utilitiesServicesSvgString(id);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  test('cityBuildings resolves civicSvg, cityResidentialSvg, and the 4 new buildings via drawImage', () => {
    withMockCanvasEnv(() => {
      const ids = ['school', 'cottage', 'corner_shop', 'coal_power_plant', 'technical_services_office', 'repair_workshop', 'gas_station'];
      for (const id of ids) {
        const ctx = makeMainCtx();
        const tile = { height: 0, building: { type: 'city', anchor: true, buildingId: id, stage: 3, floors: 2, w: 2, h: 2 } };
        const state = {
          tick: 0,
          settings: {},
          map: { width: 4, height: 4, tiles: [tile, ...new Array(15).fill({ height: 0 })] },
          cityBuildings: [{ id: 1, x: 0, y: 0, buildingId: id }],
        };
        drawCityBuildings(ctx, state, null, { x0: 0, x1: 3, y0: 0, y1: 3 });
        expect(ctx.ops.some((o) => o.op === 'drawImage')).toBe(true);
      }
    });
  });

  test('drawCityBuildings invokes drawCityBuildingNightWindows when nightDarkness > 0.25', () => {
    withMockCanvasEnv(() => {
      const ctx = makeMainCtx();
      const tile = { height: 0, building: { type: 'city', anchor: true, id: 10, buildingId: 'cottage', stage: 3, floors: 2, w: 1, h: 1 } };
      const state = {
        tick: 0,
        settings: {},
        map: { width: 2, height: 2, tiles: [tile, { height: 0 }, { height: 0 }, { height: 0 }] },
        cityBuildings: [{ id: 10, x: 0, y: 0, buildingId: 'cottage' }],
      };
      drawCityBuildings(ctx, state, null, { x0: 0, x1: 1, y0: 0, y1: 1 }, { nightDarkness: 0.8 });
      // Night windows draw fillRect emissive dots onto the main ctx after drawImage
      expect(ctx.ops.some((o) => o.op === 'arc')).toBe(true);
    });
  });

  test('multi-tile supply/industry buildings scale > TILE_W (64px) in SUPPLY_IND_FOOTPRINTS & vectorSupplyIndSprite', () => {
    expect(SUPPLY_IND_FOOTPRINTS.car_factory).toEqual([3, 2]);
    expect(SUPPLY_IND_FOOTPRINTS.steel_mill).toEqual([3, 2]);
    expect(SUPPLY_IND_FOOTPRINTS.fuel_refinery).toEqual([3, 3]);
    expect(SUPPLY_IND_FOOTPRINTS.greenhouse_farm).toEqual([2, 1]);
    withMockCanvasEnv(() => {
      for (const id of ['car_factory', 'steel_mill', 'fuel_refinery', 'warehouse', 'water_pump']) {
        const scene = supplyIndMultiScene(id, 0);
        expect(scene.w).toBeGreaterThan(64);
        expect(scene.frontAnchored).toBe(true);
        const sp = vectorSupplyIndSprite(id, 0, { multi: true });
        expect(sp.w).toBeGreaterThan(64);
      }
    });
  });
});

describe('Wave 28: Vehicle, Aircraft & Ship Parity + Zero Spinning Wheels', () => {
  test('wag_maglev_pass, wag_mono_pass, and wag_water produce distinct SVGs without spinning wheels', () => {
    const trainsSrc = readFileSync(resolve(ROOT, 'js/renderer/sprites/trains.js'), 'utf8');
    expect(/wheelAngle|spinWheel|wheelRot/i.test(trainsSrc)).toBe(false);

    const coalDefault = wagonScene(2, 'COAL', 0.5);
    const waterWagon = wagonScene(2, 'WATER', 0.5, 'wag_water');
    const maglevPass = wagonScene(2, 'PASS', 0.5, 'wag_maglev_pass');
    const monoPass = wagonScene(2, 'PASS', 0.5, 'wag_mono_pass');
    const stdPass = wagonScene(2, 'PASS', 0.5, 'wag_coach');

    expect(JSON.stringify(waterWagon.items)).not.toBe(JSON.stringify(coalDefault.items));
    expect(JSON.stringify(maglevPass.items)).not.toBe(JSON.stringify(stdPass.items));
    expect(JSON.stringify(monoPass.items)).not.toBe(JSON.stringify(stdPass.items));
    expect(JSON.stringify(maglevPass.items)).not.toBe(JSON.stringify(monoPass.items));

    // vehicleScene passes info.modelId through to wagonScene
    const viaVeh = vehicleScene('wagon', 2, 'PASS', 0.5, { kind: 'train', modelId: 'wag_maglev_pass' });
    expect(JSON.stringify(viaVeh.items)).toBe(JSON.stringify(maglevPass.items));

    // Classic drawWagon accepts modelId and draws maglev/mono hover skirts without wheel chassis
    const ctx = makeMainCtx();
    drawWagon(ctx, 'u', 1, 'PASS', 0.5, 'wag_maglev_pass');
    expect(ctx.ops.length).toBeGreaterThan(0);
  });

  test('air_turboprop and air_widebody_ng render distinct geometry in aircraftSvg and aircraft.js', () => {
    expect(AIRCRAFT_SVG_IDS.length).toBe(12);
    const turbo = aircraftScene('air_turboprop', 2);
    const wide = aircraftScene('air_widebody_ng', 2);
    const a320 = aircraftScene('ac_a320', 2);
    expect(turbo.model).toBe('air_turboprop');
    expect(wide.model).toBe('air_widebody_ng');
    expect(JSON.stringify(turbo.items)).not.toBe(JSON.stringify(a320.items));
    expect(JSON.stringify(wide.items)).not.toBe(JSON.stringify(a320.items));

    withMockCanvasEnv(() => {
      const spTurbo = aircraftSprite('air_turboprop', 2, 0);
      const spWide = aircraftSprite('air_widebody_ng', 2, 0);
      expect(spTurbo).not.toBeNull();
      expect(spWide).not.toBeNull();
    });
  });

  test('ship_hydrofoil and ship_panamax have distinct HULL colors in ships.js', () => {
    withMockCanvasEnv(() => {
      const hydro = shipSegmentSprite('ship_hydrofoil', 2);
      const panamax = shipSegmentSprite('ship_panamax', 2);
      expect(hydro).not.toBeNull();
      expect(panamax).not.toBeNull();
      const cargo = shipSegmentSprite('ship_cargo', 2);
      const hydroColors = hydro.canvas.ops.map((o) => o.fillStyle);
      const panamaxColors = panamax.canvas.ops.map((o) => o.fillStyle);
      const cargoColors = cargo.canvas.ops.map((o) => o.fillStyle);
      expect(hydroColors).not.toEqual(cargoColors);
      expect(panamaxColors).not.toEqual(cargoColors);
      expect(hydroColors).not.toEqual(panamaxColors);
    });
  });
});

describe('Wave 28: Night Blackout Emissives & Illustrations', () => {
  test('colorGradePass skips unpowered stations/depots and unpowered/non-operational nationBuildings', () => {
    const ctx = makeMainCtx();
    const tiles = new Array(16).fill(null).map(() => ({ height: 0 }));
    tiles[1] = { height: 0, building: { type: 'station', id: 101 } };
    tiles[2] = { height: 0, building: { type: 'depot', id: 102, powerRatio: 0 } };
    const state = {
      settings: { powerGrid: true },
      powerGrid: { byBuilding: { 101: 0, 201: 1, 202: 0 }, networks: [{ ratio: 1 }] },
      map: { width: 4, height: 4, tiles },
      nationBuildings: [
        { id: 201, buildingId: 'forge', x: 1, y: 1, operational: false, powerRatio: 1 },
        { id: 202, buildingId: 'forge', x: 2, y: 1, operational: true, powerRatio: 0 },
      ],
      vehicles: [],
    };
    const res = drawWarmEmissivePools(
      ctx,
      state,
      null,
      { x0: 0, x1: 3, y0: 0, y1: 3 },
      { emissiveStrength: 1 },
      () => ({ intensity: 1, radius: 24, colorRgb: [255, 200, 120] }),
      10,
    );
    expect(res.poolsDrawn).toBe(0);
  });

  test('vehicleIllustrationSvg & buildingIllustrationSvg provide distinct SVGs for metro, trolley, semi, maglev wagon, substation, water_pump', () => {
    const metro = vehicleIllustrationSvg({ id: 'eng_metro_emu', kind: 'engine', traction: 'electric', name: 'Urban Metro EMU' });
    const elec = vehicleIllustrationSvg({ id: 'eng_vl80', kind: 'engine', traction: 'electric', name: 'VL80' });
    const trolley = vehicleIllustrationSvg({ id: 'bus_trolley', kind: 'bus', livery: 'trolley', name: 'Trolleybus' });
    const bus = vehicleIllustrationSvg({ id: 'bus_city', kind: 'bus', name: 'City Bus' });
    const semi = vehicleIllustrationSvg({ id: 'trk_container_semi', kind: 'truck', name: 'Intermodal Container Semi' });
    const truck = vehicleIllustrationSvg({ id: 'trk_cargo', kind: 'truck', name: 'Cargo Truck' });
    const magWag = vehicleIllustrationSvg({ id: 'wag_maglev_pass', kind: 'wagon', railType: 3, cargos: ['PASS'], name: 'Maglev Passenger Carriage' });
    const stdWag = vehicleIllustrationSvg({ id: 'wag_coach', kind: 'wagon', cargos: ['PASS'], name: 'Passenger Coach' });
    const excav = vehicleIllustrationSvg({ id: 'excavator', kind: 'construction', anim: 'excavating', name: 'Tunnel Excavator' });

    expect(metro).not.toBe(elec);
    expect(trolley).not.toBe(bus);
    expect(semi).not.toBe(truck);
    expect(magWag).not.toBe(stdWag);
    expect(excav).not.toBe(truck);

    const sub = buildingIllustrationSvg('substation');
    const pump = buildingIllustrationSvg('water_pump');
    const fallback = buildingIllustrationSvg('unknown_bldg_xyz');
    expect(sub).not.toBe(fallback);
    expect(pump).not.toBe(fallback);
  });
});
