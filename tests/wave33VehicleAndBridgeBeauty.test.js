import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { drawHighSpeedViaductEdge, drawHighSpeedViaductNode } from '../js/renderer/sprites/viaductRail.js';
import { drawLandBridgeBack, drawLandBridgeFront } from '../js/renderer/sprites/landBridge.js';
import { gradeSepSprite } from '../js/renderer/sprites/gradeSep.js';
import { drawEngine, drawWagon } from '../js/renderer/sprites/trains.js';
import { carSprite, CAR_TYPES } from '../js/renderer/sprites/cars.js';
import { shipSegmentSprite, shipDockSprite, buoySprite, shipDepotSprite } from '../js/renderer/sprites/ships.js';
import { aircraftSprite } from '../js/renderer/sprites/aircraft.js';
import { drawConstructionVehicle } from '../js/renderer/sprites/construction.js';
import { carScene, vehicleScene, wagonScene, truckScene, engineScene } from '../js/renderer/svg/vehicles/vehicleSvg.js';
import { AIRCRAFT_SVG_IDS, EXTRA_AIRCRAFT_SPECS, aircraftScene } from '../js/renderer/svg/vehicles/aircraftSvg.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function makeRecordingCtx() {
  const ops = [];
  return {
    ops,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    translate(x, y) { ops.push({ op: 'translate', x, y }); },
    scale(x, y) { ops.push({ op: 'scale', x, y }); },
    rotate(a) { ops.push({ op: 'rotate', a }); },
    setLineDash() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    clip() {},
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: this.strokeStyle }); },
    createLinearGradient() { return { addColorStop() {} }; },
    drawImage() {},
    transform() {},
    setTransform() {},
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
  };
}

function withMockCanvas(fn) {
  const savedDoc = globalThis.document;
  const savedDpr = globalThis.devicePixelRatio;
  const canvases = [];
  globalThis.devicePixelRatio = 1;
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return {};
      const ctx = makeRecordingCtx();
      const c = {
        width: 0,
        height: 0,
        ops: ctx.ops,
        getContext() { return ctx; },
      };
      canvases.push(c);
      return c;
    },
  };
  try {
    return fn(canvases);
  } finally {
    globalThis.document = savedDoc;
    globalThis.devicePixelRatio = savedDpr;
  }
}

describe('Wave 33 Vehicle, Ship, Aircraft & Bridge Texture & Beauty', () => {
  test('viaductRail.js renders bearings, AO shadow, formwork grooves, and segment ticks', () => {
    const ctx = makeRecordingCtx();
    const edge = {
      trk: 2,
      pts: new Float32Array([0, 0, 1, 0, 2, 0, 3, 0, 4, 0]),
      len: new Float32Array([0, 1, 2, 3, 4]),
    };
    const heights = { surfaceH: () => 0, tileCorners: () => [0, 0, 0, 0] };
    drawHighSpeedViaductEdge(ctx, edge, heights, 2);
    const fills = ctx.ops.filter((o) => o.op === 'fillRect').map((o) => o.fillStyle);
    const strokes = ctx.ops.filter((o) => o.op === 'stroke').map((o) => o.strokeStyle);
    // Elastomeric bearing pads (#1e293b) + cap-underside AO shadow
    expect(fills).toContain('#1e293b');
    expect(fills.some((c) => String(c).includes('rgba(15, 23, 42'))).toBe(true);
    // Formwork grooves + segment ticks
    expect(strokes.some((c) => String(c).includes('rgba(51, 65, 85'))).toBe(true);
    expect(strokes.some((c) => String(c).includes('rgba(30, 41, 59'))).toBe(true);

    const nodeCtx = makeRecordingCtx();
    drawHighSpeedViaductNode(nodeCtx, 2, 2, { trk: 3, rail: 5, height: 0 }, heights, 5);
    expect(nodeCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#1e293b')).toBe(true);
  });

  test('landBridge.js renders steel X-bracing, masonry ashlar/voussoirs, fascia ribs, and parapet inner shadow', () => {
    withMockCanvas(() => {
    const steelCtx = makeRecordingCtx();
    const steelTile = { bridgeDeck: 4, road: 5, bridgeType: 'steel_girder', terrain: 'grass', height: 0 };
    const heights = { tileCorners: () => [0, 0, 0, 0] };
    drawLandBridgeBack(steelCtx, steelTile, 0, 0, heights, null, 2, 2);
    drawLandBridgeFront(steelCtx, steelTile, 0, 0, heights, null, 2, 2);
    expect(steelCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#cbd5e1')).toBe(true);
    expect(steelCtx.ops.some((o) => o.op === 'stroke' && String(o.strokeStyle).includes('rgba(15, 23, 42'))).toBe(true);

    const masonryCtx = makeRecordingCtx();
    const masonryTile = { bridgeDeck: 4, rail: 5, bridgeType: 'stone_arch', terrain: 'grass', height: 0 };
    drawLandBridgeBack(masonryCtx, masonryTile, 0, 0, heights, null, 2, 2);
    drawLandBridgeFront(masonryCtx, masonryTile, 0, 0, heights, null, 2, 2);
    expect(masonryCtx.ops.some((o) => o.op === 'fillRect' && o.fillStyle === '#e7dfd1')).toBe(true);
    expect(masonryCtx.ops.some((o) => o.op === 'stroke' && String(o.strokeStyle).includes('rgba(30, 41, 59'))).toBe(true);
    });
  });

  test('gradeSep.js renders cast shadow, girder soffit/fascia, and abutment anchors', () => {
    withMockCanvas(() => {
      const sp = gradeSepSprite(5, 10, 3);
      const fills = sp.canvas.ops.filter((o) => o.op === 'fillRect').map((o) => o.fillStyle);
      const strokes = sp.canvas.ops.filter((o) => o.op === 'stroke').map((o) => o.strokeStyle);
      expect(strokes.some((c) => String(c).includes('rgba(12, 18, 28'))).toBe(true);
      expect(strokes).toContain('#1e293b');
      expect(strokes).toContain('#64748b');
      expect(fills).toContain('#475569');
    });
  });

  test('trains.js renders boiler bands, louvres, seams, tanker straps, box ribs, hopper stakes with static wheels', () => {
    for (const fam of ['steam_small', 'steam_big', 'diesel', 'electric', 'hst', 'maglev', 'neural_maglev']) {
      const ctx = makeRecordingCtx();
      drawEngine(ctx, 'u', 1, fam, 0);
      expect(ctx.ops.length).toBeGreaterThan(10);
      // No spinning wheel arcs in trains.js
      expect(ctx.ops.filter((o) => o.op === 'arc').length).toBe(0);
    }
    const tankCtx = makeRecordingCtx();
    drawWagon(tankCtx, 'u', 1, 'OIL', 0.8, 'wag_tanker');
    expect(tankCtx.ops.some((o) => o.op === 'fill' && o.fillStyle === '#ffffff')).toBe(true);

    const boxCtx = makeRecordingCtx();
    drawWagon(boxCtx, 'u', 1, 'GOOD', 0.5, 'wag_box');
    expect(boxCtx.ops.filter((o) => o.op === 'fill').length).toBeGreaterThan(12);

    const hopCtx = makeRecordingCtx();
    drawWagon(hopCtx, 'u', 1, 'COAL', 0.9, 'wag_coal');
    expect(hopCtx.ops.filter((o) => o.op === 'fill').length).toBeGreaterThan(10);
  });

  test('cars.js renders windshield/roof accents, bumper highlights, truck ribs, and tanker bands', () => {
    withMockCanvas(() => {
      const sedan = carSprite(CAR_TYPES.indexOf('sedan'), 0, 2);
      expect(sedan.canvas.ops.some((o) => o.op === 'fill' && o.fillStyle === '#bae6fd')).toBe(true);
      const truck = carSprite(CAR_TYPES.indexOf('truck'), 0, 2);
      const boxTruck = carSprite(CAR_TYPES.indexOf('box_truck'), 0, 2);
      const tanker = carSprite(CAR_TYPES.indexOf('tanker_truck'), 0, 2);
      expect(truck.canvas.ops.filter((o) => o.op === 'fill').length).toBeGreaterThan(20);
      expect(boxTruck.canvas.ops.filter((o) => o.op === 'fill').length).toBeGreaterThan(20);
      expect(tanker.canvas.ops.some((o) => o.op === 'fill' && o.fillStyle === '#ffffff')).toBe(true);
    });
  });

  test('ships.js renders enriched vessels, dock, buoy, and ship depot sprites', () => {
    withMockCanvas(() => {
      for (const model of ['ship_cargo', 'ship_panamax', 'ship_oiltanker', 'ship_ferry', 'ship_hydrofoil']) {
        const sp = shipSegmentSprite(model, 2);
        expect(sp.canvas.ops.length).toBeGreaterThan(15);
      }
      const dock = shipDockSprite();
      const buoy = buoySprite();
      const depot = shipDepotSprite();
      expect(dock.canvas.ops.some((o) => o.op === 'stroke')).toBe(true);
      expect(buoy.canvas.ops.some((o) => o.op === 'arc')).toBe(true);
      expect(depot.canvas.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#94a3b8')).toBe(true);
    });
  });

  test('aircraft.js renders wing leading edges, flap seams, nav lights, and heli/eVTOL glints', () => {
    withMockCanvas(() => {
      const jet = aircraftSprite('ac_a320', 2, 0, false);
      const heli = aircraftSprite('ac_tricario', 2, 0, false);
      const evtol = aircraftSprite('air_evtol_taxi', 2, 0, false);
      expect(jet.canvas.ops.some((o) => o.op === 'arc')).toBe(true);
      expect(jet.canvas.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#e2e8f0')).toBe(true);
      expect(heli.canvas.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#bae6fd')).toBe(true);
      expect(evtol.canvas.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#bae6fd')).toBe(true);
    });
  });

  test('construction.js renders bevelled roofs, tread dots, crane lattice, roller highlight, excavator rams, static rail bogies', () => {
    for (const vt of ['crane', 'roller', 'excavator', 'bulldozer', 'tracklayer_edk', 'catenary_car']) {
      const ctx = makeRecordingCtx();
      drawConstructionVehicle(ctx, 50, 50, { vehicleType: vt, dir: 2, animFrame: 5 });
      expect(ctx.ops.length).toBeGreaterThan(6);
    }
    const edkCtx = makeRecordingCtx();
    drawConstructionVehicle(edkCtx, 50, 50, { vehicleType: 'tracklayer_edk', dir: 2, animFrame: 5 });
    // Only the safety beacon uses arc(); rail bogies remain strictly static rects
    expect(edkCtx.ops.filter((o) => o.op === 'arc').length).toBeLessThanOrEqual(2);
  });

  test('vehicleSvg.js maintains cardinal/rotated parity, dorsal sheen, and static rail wheels', () => {
    const ang = Math.PI / 6; // rotated heading
    const rotTankCar = carScene(CAR_TYPES.indexOf('tanker_truck'), 0, 2, ang);
    expect(rotTankCar.items.length).toBeGreaterThan(20);
    expect(rotTankCar.items.some((it) => String(it.fill).includes('255,255,255'))).toBe(true);

    const rotTankTruck = vehicleScene('truck', 2, 'OIL', 0.8, { modelId: 'trk_tanker' }, null, null, ang);
    expect(rotTankTruck.items.some((it) => String(it.fill).includes('255,255,255'))).toBe(true);

    const rotBoxWagon = vehicleScene('wagon', 2, 'GOOD', 0.5, { modelId: 'wag_box' }, null, null, ang);
    expect(rotBoxWagon.items.length).toBeGreaterThan(25);

    const rotCoach = vehicleScene('bus', 2, 'PASS', 0.5, { modelId: 'bus_city' }, null, null, ang);
    expect(rotCoach.items.length).toBeGreaterThan(18);

    const cardTank = truckScene(2, 'tank', 'OIL', 0.8, '#1e6fd9');
    expect(cardTank.items.length).toBeGreaterThan(15);

    const cardBox = wagonScene(2, 'GOOD', 0.5, 'wag_box');
    expect(cardBox.items.length).toBeGreaterThan(20);

    const steam = engineScene(2, 'steam_big', 0);
    expect(steam.items.some((it) => String(it.fill).includes('255,255,255'))).toBe(true);
    const rotSteam = vehicleScene('loco', 2, 'PASS', 0, { modelId: 'eng_comet' }, null, null, ang);
    expect(rotSteam.items.some((it) => String(it.fill).includes('255,255,255'))).toBe(true);
  });

  test('aircraftSvg.js preserves frozen catalog and adds wing, fuselage, turbofan, and eVTOL details', () => {
    expect(AIRCRAFT_SVG_IDS.length).toBe(12);
    expect(Object.keys(EXTRA_AIRCRAFT_SPECS)).toEqual(['air_turboprop', 'air_widebody_ng']);

    const jet = aircraftScene('ac_a320', 3, '#2563eb');
    expect(jet.items.some((it) => it.stroke === '#f1f5f9')).toBe(true);
    expect(jet.items.some((it) => it.fill === '#f8fafc' && it.d && it.d.includes('C'))).toBe(true);

    const evtol = aircraftScene('air_evtol_taxi', 2, '#2563eb');
    expect(evtol.items.some((it) => it.stroke === '#64748b')).toBe(true);
  });

  test('zero Math.random in all 10 owned Wave 33 files', () => {
    const files = [
      'js/renderer/sprites/viaductRail.js',
      'js/renderer/sprites/landBridge.js',
      'js/renderer/sprites/gradeSep.js',
      'js/renderer/sprites/trains.js',
      'js/renderer/sprites/cars.js',
      'js/renderer/sprites/ships.js',
      'js/renderer/sprites/aircraft.js',
      'js/renderer/sprites/construction.js',
      'js/renderer/svg/vehicles/vehicleSvg.js',
      'js/renderer/svg/vehicles/aircraftSvg.js',
    ];
    for (const rel of files) {
      const txt = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(txt).not.toContain('Math.random');
    }
  });
});
