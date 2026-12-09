import { describe, test, expect } from 'bun:test';
import { drawUtilityConduits } from '../js/renderer/layers/utilityOverlays.js';
import { drawFactoryConduits } from '../js/renderer/layers/conduits.js';
import {
  engineScene,
  wagonScene,
  vehicleScene,
} from '../js/renderer/svg/vehicles/vehicleSvg.js';
import { drawEngine, drawWagon } from '../js/renderer/sprites/trains.js';
import {
  UTILITIES_SERVICES_IDS,
  utilitiesServicesSvgScene,
} from '../js/renderer/svg/buildings/utilitiesServicesSvg.js';
import {
  SUPPLY_IND_SVG_IDS,
  supplyIndScene,
} from '../js/renderer/svg/buildings/supplyIndustrySvg.js';

function makeMockCtx() {
  const ops = [];
  const state = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
  const stack = [];
  const ctx = {
    ops,
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; },
    set lineJoin(v) { state.lineJoin = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    save() { stack.push({ ...state }); ops.push({ op: 'save' }); },
    restore() { Object.assign(state, stack.pop() || {}); ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    quadraticCurveTo(cpx, cpy, x, y) {
      ops.push({ op: 'quadraticCurveTo', cpx, cpy, x, y, strokeStyle: state.strokeStyle, lineWidth: state.lineWidth });
    },
    ellipse(x, y, rx, ry, rot, sa, ea) {
      ops.push({ op: 'ellipse', x, y, rx, ry, fillStyle: state.fillStyle, strokeStyle: state.strokeStyle });
    },
    arc(x, y, r, sa, ea) {
      ops.push({ op: 'arc', x, y, r, fillStyle: state.fillStyle, strokeStyle: state.strokeStyle });
    },
    rect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: state.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: state.strokeStyle }); },
    fill() { ops.push({ op: 'fill', fillStyle: state.fillStyle, globalAlpha: state.globalAlpha }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, globalAlpha: state.globalAlpha }); },
    setLineDash(d) { ops.push({ op: 'setLineDash', d }); },
    translate(x, y) { ops.push({ op: 'translate', x, y }); },
    rotate(a) { ops.push({ op: 'rotate', a }); },
    scale(x, y) { ops.push({ op: 'scale', x, y }); },
    fillText(t, x, y) { ops.push({ op: 'fillText', t, x, y }); },
  };
  return ctx;
}

describe('Wave 37: High-Voltage Pylons, Heating Pipes & Substation Jumpers', () => {
  test('drawUtilityConduits anchors power spans strictly pylon-to-pylon (no mid-air odd-tile spans) with 5-wire catenary & aviation spheres', () => {
    const ctx = makeMockCtx();
    // 5-tile path: pylons at indices [0, 2, 4] => 2 pylon-to-pylon spans (each ~71.5px; 7-tile path with jump >90px tested too)
    const state = {
      map: { width: 20, height: 20 },
      utilityLinks: {
        links: [
          {
            kind: 'power_line',
            active: true,
            tiles: [
              { x: 2, y: 2 },
              { x: 3, y: 2 },
              { x: 4, y: 2 },
              { x: 5, y: 2 },
              { x: 6, y: 2 },
            ],
          },
        ],
      },
    };
    const spans = drawUtilityConduits(ctx, state, null, null, { mode: 'power' });
    // Pylons at [0, 2, 4] -> strictly 2 pylon-to-pylon spans (not 4 tile-to-tile spans!)
    expect(spans).toBe(2);

    // Each pylon-to-pylon span draws 5 catenary wires + 1 ground shadow curve = 6 quadratic curves per span -> 12 total
    const qCurves = ctx.ops.filter((o) => o.op === 'quadraticCurveTo');
    expect(qCurves.length).toBe(12);

    // Pylons draw elliptical ground shadows + 3-disc ceramic insulators (4 tips x 3 discs)
    const ellipses = ctx.ops.filter((o) => o.op === 'ellipse');
    expect(ellipses.length).toBeGreaterThanOrEqual(3);

    // Long span (dist > 90px): 3-tile jump between pylon 0 and pylon 2 draws aviation warning spheres
    const longCtx = makeMockCtx();
    const longState = {
      map: { width: 20, height: 20 },
      utilityLinks: {
        links: [
          {
            kind: 'power_line',
            active: true,
            tiles: [
              { x: 2, y: 2 },
              { x: 4, y: 2 },
              { x: 6, y: 2 },
            ],
          },
        ],
      },
    };
    drawUtilityConduits(longCtx, longState, null, null, { mode: 'power' });
    const redSpheres = longCtx.ops.filter((o) => o.op === 'arc' && (o.fillStyle === '#dc2626' || o.fillStyle === '#ef4444'));
    expect(redSpheres.length).toBeGreaterThanOrEqual(1);
  });

  test('drawUtilityConduits renders twin insulated heating pipes, sleeper stanchions, expansion U-loops & manifold valve', () => {
    const ctx = makeMockCtx();
    const state = {
      map: { width: 20, height: 20 },
      utilityLinks: {
        links: [
          {
            kind: 'heating_pipe',
            active: true,
            tiles: [
              { x: 2, y: 4 },
              { x: 4, y: 4 },
              { x: 6, y: 4 },
            ],
          },
        ],
      },
    };
    const spans = drawUtilityConduits(ctx, state, null, null, { mode: 'heating' });
    expect(spans).toBe(2);

    // Twin insulated pipes use dark ink outline (#1e293b) + top specular highlight
    const strokes = ctx.ops.filter((o) => o.op === 'stroke');
    expect(strokes.some((s) => s.strokeStyle === '#1e293b')).toBe(true);
    expect(strokes.some((s) => String(s.strokeStyle).includes('248, 250, 252') || String(s.strokeStyle).includes('255, 255, 255'))).toBe(true);
    // Manifold risers include pressure-relief valve & concrete anchor pad
    const arcs = ctx.ops.filter((o) => o.op === 'arc');
    expect(arcs.length).toBeGreaterThanOrEqual(2);
  });

  test('substation uses curved sagged Q-path busbar jumpers & 2-disc ceramic transformer bushings', () => {
    const scene = supplyIndScene('substation', 0);
    expect(scene).toBeTruthy();
    const qPaths = scene.items.filter((it) => typeof it.d === 'string' && it.d.includes('Q'));
    expect(qPaths.length).toBeGreaterThanOrEqual(4);
    const ceramicDiscs = scene.items.filter((it) => it.fill === '#b45309' || it.fill === '#c2410c');
    // 2 transformers x 3 stalks x 2 discs = 12 terracotta ceramic bushing discs
    expect(ceramicDiscs.length).toBeGreaterThanOrEqual(12);
  });
});

describe('Wave 37: 3-Tone Fluid Pipelines & Covered Truss Conveyors', () => {
  test('drawFactoryConduits renders 3-tone cylindrical pipelines with sleeper plinths & midpoint flanged gate-valve', () => {
    const ctx = makeMockCtx();
    const state = {
      tick: 12,
      map: { width: 20, height: 20 },
      factoryConduits: {
        links: [
          {
            id: 'p1',
            kind: 'pipeline',
            resource: 'OIL',
            active: true,
            tiles: [
              { x: 2, y: 2 },
              { x: 4, y: 2 },
              { x: 6, y: 2 },
            ],
          },
        ],
      },
    };
    drawFactoryConduits(ctx, state, null, null, { zoom: 1.5 });

    const strokes = ctx.ops.filter((o) => o.op === 'stroke');
    // Outline, underside shade, and top specular highlight strokes present
    expect(strokes.some((s) => s.strokeStyle === '#0f172a')).toBe(true);
    expect(strokes.some((s) => String(s.strokeStyle).includes('248, 250, 252'))).toBe(true);
    // Midpoint flanged gate-valve handwheel (red/yellow circle)
    const valveWheels = ctx.ops.filter((o) => o.op === 'arc' && (o.strokeStyle === '#ef4444' || o.strokeStyle === '#f59e0b' || o.fillStyle === '#7f1d1d' || o.fillStyle === '#78350f'));
    expect(valveWheels.length).toBeGreaterThanOrEqual(1);
  });

  test('drawFactoryConduits renders covered truss conveyor galleries with cutaway weather hood & cargo-shaped silhouettes', () => {
    const cargos = ['COAL', 'WOOD', 'GRAI'];
    for (const resource of cargos) {
      const ctx = makeMockCtx();
      const state = {
        tick: 15,
        map: { width: 20, height: 20 },
        factoryConduits: {
          links: [
            {
              id: `c_${resource}`,
              kind: 'conveyor',
              resource,
              active: true,
              tiles: [
                { x: 2, y: 2 },
                { x: 4, y: 2 },
                { x: 6, y: 2 },
              ],
            },
          ],
        },
      };
      drawFactoryConduits(ctx, state, null, null, { zoom: 1.5 });
      // Cutaway weather hood renders steel canopy + specular ridge + rib ticks in highDetail
      const strokes = ctx.ops.filter((o) => o.op === 'stroke');
      expect(strokes.some((s) => String(s.strokeStyle).includes('148, 163, 184'))).toBe(true);
      expect(strokes.some((s) => String(s.strokeStyle).includes('226, 232, 240'))).toBe(true);
      // Bulk material silhouettes + chutes + truss footings render filled primitives
      const fills = ctx.ops.filter((o) => o.op === 'fill' || o.op === 'fillRect');
      expect(fills.length).toBeGreaterThanOrEqual(7);
    }
  });
});

describe('Wave 37: Cargo-Aware Wagons, 16-Angle Parity, Vector Maglev & Static Wheels', () => {
  test('container flatcars, construction flatbeds, WOOD chains, STEL straps, tanker UN placard & q > 0.05 heaps work across cardinal and rotated angles', () => {
    // Low-fill hopper (q = 0.1 > 0.05 directly, q = 0.25 via quantized vehicleScene) now shows visible faceted mineral heap
    const emptyCoal = wagonScene(2, 'COAL', 0, 'wag_hopper');
    const lowCoal = wagonScene(2, 'COAL', 0.1, 'wag_hopper');
    expect(lowCoal.items.length).toBeGreaterThan(emptyCoal.items.length + 5);

    const rotEmptyCoal = vehicleScene('wagon', 2, 'COAL', 0, { modelId: 'wag_hopper' }, null, null, Math.PI / 6);
    const rotLowCoal = vehicleScene('wagon', 2, 'COAL', 0.25, { modelId: 'wag_hopper' }, null, null, Math.PI / 6);
    expect(rotLowCoal.items.length).toBeGreaterThan(rotEmptyCoal.items.length + 5);

    // Container flatcar (MACH / ELEC / GOOD default) vs explicit box van (wag_box)
    const machCont = wagonScene(2, 'MACH', 0.8, '');
    const machContRot = vehicleScene('wagon', 2, 'MACH', 0.8, {}, null, null, Math.PI / 5);
    expect(machCont.items.length).toBeGreaterThan(20);
    expect(machContRot.items.length).toBeGreaterThan(20);

    // Construction flatbeds: BRICKS, PREFAB, BOARDS
    for (const c of ['BRICKS', 'PREFAB', 'BOARDS']) {
      const card = wagonScene(2, c, 0.8, '');
      const rot = vehicleScene('wagon', 2, c, 0.8, {}, null, null, Math.PI / 4);
      expect(card.items.length).toBeGreaterThan(20);
      expect(rot.items.length).toBeGreaterThan(20);
    }

    // WOOD binding chains & STEL coil straps/chocks & Tanker UN hazard diamond
    const woodRot = vehicleScene('wagon', 2, 'WOOD', 0.8, {}, null, null, Math.PI / 6);
    expect(woodRot.items.some((it) => it.fill === '#171f2c' || it.fill === '#1b2535' || it.fill === '#1e293b')).toBe(true);
    const stelRot = vehicleScene('wagon', 2, 'STEL', 0.8, {}, null, null, Math.PI / 6);
    expect(stelRot.items.some((it) => it.fill === '#171f2c' || it.fill === '#1b2535' || it.fill === '#1e293b')).toBe(true);
    const oilRot = vehicleScene('wagon', 2, 'OIL', 0.8, { modelId: 'wag_tanker' }, null, null, Math.PI / 6);
    expect(oilRot.items.some((it) => it.fill === '#f97316')).toBe(true);

    // Rotated truck cargo body parity (logs, crates, flat, bulk, mixer)
    for (const [cargo, modelId] of [
      ['WOOD', 'trk_log'],
      ['GOOD', 'trk_crate'],
      ['STEL', 'trk_flat'],
      ['COAL', 'trk_bulk'],
      ['CONCRETE', 'trk_mixer'],
    ]) {
      const truckRot = vehicleScene('truck', 2, cargo, 0.8, { modelId }, null, null, Math.PI / 5);
      expect(truckRot.items.length).toBeGreaterThan(25);
    }
  });

  test('eng_maglev_lev1/2/3/x use dedicated bogie-less vector maglev family with 16 distinct rotated headings', () => {
    const hstCard = engineScene(2, 'hst', 0);
    for (const id of ['eng_maglev_lev1', 'eng_maglev_lev2', 'eng_maglev_lev3', 'eng_maglev_x']) {
      const card = vehicleScene('loco', 2, 'PASS', 0, { modelId: id, id: 1 }, null, null);
      expect(card.items.length).toBeGreaterThan(15);
      // Distinct from HST (no longer mapped to HST) and includes cyan guideway underglow
      expect(card.items.length).not.toBe(hstCard.items.length);
      expect(card.items.some((it) => it.fill === '#06b6d4' || it.stroke === '#38bdf8' || it.fill === '#22d3ee' || it.stroke === '#0284c7')).toBe(true);
    }
    const sigs = new Set();
    for (let bin = 0; bin < 16; bin++) {
      const ang = (bin * Math.PI * 2) / 16;
      const sc = vehicleScene('loco', 2, 'PASS', 0, { modelId: 'eng_maglev_x', id: 1 }, null, null, ang);
      sigs.add(sc.items.map((it) => `${it.d}|${it.fill || ''}`).join(';'));
    }
    expect(sigs.size).toBe(16);
  });

  test('diesel and electric locomotives include roof blister/chevrons/busbar/terracotta insulators and trains.js keeps wheels strictly static (0 arcs)', () => {
    // Electric terracotta ceramic insulators & HV orange busbar (cardinal & rotated)
    const elecCard = engineScene(2, 'electric', 0);
    expect(elecCard.items.some((it) => it.stroke === '#ea580c' || it.fill === '#ea580c' || it.fill === '#d9490d' || it.fill === '#943109')).toBe(true);

    const elecRot = vehicleScene('loco', 2, 'PASS', 0, { modelId: 'eng_volt', id: 2 }, null, null, Math.PI / 6);
    expect(elecRot.items.some((it) => it.stroke === '#ea580c' || it.fill === '#ea580c')).toBe(true);

    // Diesel nose warning chevrons (#facc15 / #18181b) & soot/numberboards
    const dieselRot = vehicleScene('loco', 2, 'COAL', 0, { modelId: 'eng_thunder', id: 3 }, null, null, Math.PI / 6);
    expect(dieselRot.items.some((it) => it.fill === '#facc15')).toBe(true);
    expect(dieselRot.items.some((it) => it.fill === '#18181b')).toBe(true);

    // trains.js drawEngine & drawWagon: strictly NO spinning/arc wheels
    for (const fam of ['steam_small', 'steam_big', 'diesel', 'electric', 'hst', 'maglev', 'neural_maglev']) {
      const ctx = makeMockCtx();
      drawEngine(ctx, 'u', 1, fam, 0);
      expect(ctx.ops.filter((o) => o.op === 'arc').length).toBe(0);
    }
    for (const [cargo, mid] of [['GOOD', 'wag_box'], ['WOOD', 'wag_flat'], ['COAL', 'wag_hopper']]) {
      const ctx = makeMockCtx();
      drawWagon(ctx, 'u', 1, cargo, 0.75, mid);
      expect(ctx.ops.filter((o) => o.op === 'arc').length).toBe(0);
      expect(ctx.ops.filter((o) => o.op === 'fill').length).toBeGreaterThan(8);
    }
  });
});

describe('Wave 37: Industrial & Utility Materiality & Frozen Catalog Counts', () => {
  test('UTILITIES_SERVICES_IDS stays frozen at 8 and SUPPLY_IND_SVG_IDS stays frozen at 38', () => {
    expect(UTILITIES_SERVICES_IDS.length).toBe(8);
    expect(SUPPLY_IND_SVG_IDS.length).toBe(38);
  });

  test('buildCoalPowerPlant and buildRepairWorkshop include upgraded structural materiality', () => {
    const coal = utilitiesServicesSvgScene('coal_power_plant');
    expect(coal).toBeTruthy();
    // Cooling tower shadows, V-struts, formwork ribs, smokestack aviation bands/ladder, boiler cladding/mullions, coal mound + X-braced truss
    expect(coal.items.length).toBeGreaterThan(110);
    expect(coal.items.some((it) => it.fill === 'rgba(15,23,42,0.28)')).toBe(true);

    const shop = utilitiesServicesSvgScene('repair_workshop');
    expect(shop).toBeTruthy();
    // Plinth, weathering streaks, slatted roll-up bay doors, cross-braced gantry crane + hoist trolley
    expect(shop.items.length).toBeGreaterThan(55);
    expect(shop.items.some((it) => String(it.stroke || '').includes('rgba(30,41,59'))).toBe(true);
  });

  test('supplyIndustrySvg industrial silos/tanks gain rust/oil weathering, top safety guardrails & side caged ladders via cyl()', () => {
    const siloScene = supplyIndScene('grain_silo', 0);
    expect(siloScene).toBeTruthy();
    // Weathering drips (rgba(92,52,28,0.28) / rgba(15,23,42,0.22)) + caged ladder hoops (Q paths) + guardrail ring
    expect(siloScene.items.some((it) => String(it.stroke || '').includes('rgba(92,52,28'))).toBe(true);
    expect(siloScene.items.some((it) => typeof it.d === 'string' && it.d.includes('Q') && it.stroke === '#475569')).toBe(true);
  });
});
