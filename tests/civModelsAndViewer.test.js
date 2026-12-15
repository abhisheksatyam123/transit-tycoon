/**
 * Wave 9E regression suite:
 * - 2.5D procedural unit models (UNIT_MODEL_IDS, drawCivUnitModel)
 * - 2.5D procedural building models (BUILDING_MODEL_IDS, drawCivBuildingModel)
 * - 2.5D procedural spline vehicle models (SPLINE_VEHICLE_MODEL_IDS, resolveSplineVehicleModelId, drawSplineVehicleModel)
 * - Spline network layer renderer (drawSplineNetLayer: roads, rails, water bridges, station canopies, articulated trains)
 * - Interactive Model Viewer exports (openCivModelViewer, closeCivModelViewer)
 */
import { describe, test, expect } from 'bun:test';
import { UNIT_MODEL_IDS, drawCivUnitModel } from '../js/renderer/civUnitModels.js';
import { BUILDING_MODEL_IDS, drawCivBuildingModel } from '../js/renderer/civBuildingModels.js';
import {
  SPLINE_VEHICLE_MODEL_IDS,
  resolveSplineVehicleModelId,
  drawSplineVehicleModel,
} from '../js/renderer/splineVehicleModels.js';
import { drawSplineNetLayer } from '../js/renderer/layers/splineNetLayer.js';
import { openCivModelViewer, closeCivModelViewer } from '../js/ui/windows/civModelViewer.js';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { ARCHER_MODEL_VARIANTS, drawArcherModel } from '../js/renderer/models/archerModel.js';
import { INFANTRY_MODEL_TYPES, drawInfantryModel } from '../js/renderer/models/infantryModel.js';
import { CIV_UNIT_TYPES, CIV_BUILDINGS } from '../js/config/civUnits.js';
import { AOE_BUILDING_MODEL_TYPES, drawAoeBuildingModel } from '../js/renderer/models/aoeBuildingModels.js';
import { CORE_BUILDING_MODEL_TYPES, drawCoreBuildingModel } from '../js/renderer/models/coreBuildingModels.js';
import { RON_UNIT_MODEL_TYPES, drawRonUnitModel } from '../js/renderer/models/ronUnitModels.js';
import { RON_BUILDING_MODEL_TYPES, drawRonBuildingModel } from '../js/renderer/models/ronWonderModels.js';
import { CIV_TECHS } from '../js/config/civRtsEras.js';
import { tickCivUnits, spawnCivUnit, placeCivBuilding, getCivFaction } from '../js/simulation/civUnits.js';
import {
  RESOURCE_MODEL_IDS,
  PROJECTILE_MODEL_IDS,
  drawResourceNodeModel,
  drawBattleProjectileModel,
} from '../js/renderer/models/civEnvironmentModels.js';
import { drawCivResourceNode, drawCivProjectile } from '../js/renderer/civSprites.js';
import { BATTLE_VFX_KINDS, drawBattleVfxEvent } from '../js/renderer/models/civBattleVfx.js';
import { createCivMinimap } from '../js/ui/windows/civMinimap.js';
import { FIREARMS_MODEL_TYPES, drawFirearmsModel } from '../js/renderer/models/firearmsModel.js';
import { MOUNTED_MODEL_TYPES, drawMountedModel } from '../js/renderer/models/mountedModel.js';
import { AOE_SIEGE_MODEL_TYPES, drawAoeSiegeModel } from '../js/renderer/models/aoeSiegeModels.js';
import { AOE_COUNTER_MODEL_TYPES, drawAoeCounterModel } from '../js/renderer/models/aoeCounterModels.js';
import { AOE_MOUNTED_MODEL_TYPES, drawAoeMountedModel } from '../js/renderer/models/aoeMountedModels.js';
import { AOE_NAVAL_MODEL_TYPES, drawAoeNavalModel } from '../js/renderer/models/aoeNavalModels.js';
import {
  UNIT_INVENTORY_SLOTS,
  UNIT_GEAR_CATALOG,
  getDefaultUnitInventory,
  getCompatibleGearForSlot,
  resolveUnitInventoryStats,
} from '../js/config/civUnitInventory.js';

/** Lightweight CanvasRenderingContext2D mock that records draw ops and checks save/restore balance. */
function createMockCtx() {
  let saveDepth = 0;
  let drawCalls = 0;
  let nanArgs = 0;

  const checkFinite = (...args) => {
    for (let i = 0; i < args.length; i++) {
      if (typeof args[i] === 'number' && !Number.isFinite(args[i])) {
        nanArgs++;
      }
    }
  };

  const makeGradient = () => ({
    addColorStop(offset, _color) {
      checkFinite(offset);
    },
  });

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save() { saveDepth++; },
    restore() { saveDepth--; },
    translate(x, y) { checkFinite(x, y); },
    rotate(a) { checkFinite(a); },
    scale(x, y) { checkFinite(x, y); },
    transform(a, b, c, d, e, f) { checkFinite(a, b, c, d, e, f); },
    setTransform(a, b, c, d, e, f) { checkFinite(a, b, c, d, e, f); },
    beginPath() {},
    closePath() {},
    moveTo(x, y) { checkFinite(x, y); },
    lineTo(x, y) { checkFinite(x, y); },
    quadraticCurveTo(cpx, cpy, x, y) { checkFinite(cpx, cpy, x, y); },
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) { checkFinite(cp1x, cp1y, cp2x, cp2y, x, y); },
    arc(x, y, r, s, e) { checkFinite(x, y, r, s, e); },
    ellipse(x, y, rx, ry, rot, s, e) { checkFinite(x, y, rx, ry, rot, s, e); },
    rect(x, y, w, h) { checkFinite(x, y, w, h); },
    roundRect(x, y, w, h, r) { checkFinite(x, y, w, h, typeof r === 'number' ? r : 0); },
    fill() { drawCalls++; },
    stroke() { drawCalls++; },
    clip() {},
    fillRect(x, y, w, h) { checkFinite(x, y, w, h); drawCalls++; },
    strokeRect(x, y, w, h) { checkFinite(x, y, w, h); drawCalls++; },
    clearRect(x, y, w, h) { checkFinite(x, y, w, h); },
    fillText(_t, x, y) { checkFinite(x, y); drawCalls++; },
    strokeText(_t, x, y) { checkFinite(x, y); drawCalls++; },
    measureText(t) { return { width: String(t || '').length * 6 }; },
    setLineDash() {},
    getLineDash() { return []; },
    createLinearGradient(x0, y0, x1, y1) { checkFinite(x0, y0, x1, y1); return makeGradient(); },
    createRadialGradient(x0, y0, r0, x1, y1, r1) { checkFinite(x0, y0, r0, x1, y1, r1); return makeGradient(); },
    getStats() { return { saveDepth, drawCalls, nanArgs }; },
  };
  return ctx;
}

describe('Wave 9: 2.5D Procedural Models & Model Viewer', () => {
  test('1. All UNIT_MODEL_IDS render cleanly across day/night, eras 0..7, animation states, and unknown-unit fallback', () => {
    expect(Array.isArray(UNIT_MODEL_IDS)).toBe(true);
    expect(UNIT_MODEL_IDS.length).toBeGreaterThanOrEqual(18);

    const states = ['idle', 'walk', 'chop', 'mine', 'build', 'haul', 'attack', 'dead'];

    for (const typeId of [...UNIT_MODEL_IDS, 'unknown_custom_unit']) {
      const ctx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const eraIndex of [0, 3, 5, 7]) {
          for (const action of states) {
            drawCivUnitModel(
              ctx,
              { typeId, action, dir: 2, animTick: 12 },
              {
                x: 64,
                y: 64,
                scale: 1.2,
                eraIndex,
                nightAlpha,
                timeSec: 1.5,
                teamColor: '#2563eb',
                selected: action === 'idle',
              },
            );
          }
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }

    // Also verify eras 0..7 exhaustively on a representative unit
    const eraCtx = createMockCtx();
    for (let eraIndex = 0; eraIndex <= 7; eraIndex++) {
      drawCivUnitModel(
        eraCtx,
        { typeId: 'villager', action: 'walk', dir: 1, animTick: eraIndex * 5 },
        { x: 50, y: 50, eraIndex, nightAlpha: eraIndex % 2 ? 0.7 : 0, timeSec: eraIndex * 0.4 },
      );
    }
    expect(eraCtx.getStats().saveDepth).toBe(0);
    expect(eraCtx.getStats().nanArgs).toBe(0);
    expect(eraCtx.getStats().drawCalls).toBeGreaterThan(0);
  });

  test('2. All BUILDING_MODEL_IDS render cleanly across eras 0..7, construction stages, damage states, and day/night', () => {
    expect(Array.isArray(BUILDING_MODEL_IDS)).toBe(true);
    expect(BUILDING_MODEL_IDS.length).toBeGreaterThanOrEqual(14);

    const constructionStages = [0.2, 0.5, 0.85, 1.0];
    const damageStates = [0.25, 0.6, 1.0];

    for (const typeId of BUILDING_MODEL_IDS) {
      const ctx = createMockCtx();
      for (const constructionPct of constructionStages) {
        for (const hpPct of damageStates) {
          for (const nightAlpha of [0, 0.85]) {
            drawCivBuildingModel(
              ctx,
              { typeId, occupied: true },
              {
                x: 100,
                y: 100,
                scale: 1.0,
                eraIndex: 4,
                nightAlpha,
                timeSec: 2.0,
                teamColor: '#dc2626',
                constructionPct,
                hpPct,
              },
            );
          }
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }

    // Verify all eras 0..7 on civic_center
    const eraCtx = createMockCtx();
    for (let eraIndex = 0; eraIndex <= 7; eraIndex++) {
      drawCivBuildingModel(
        eraCtx,
        { typeId: 'civic_center', occupied: true },
        { x: 100, y: 100, eraIndex, nightAlpha: 0.4, timeSec: eraIndex * 0.5 },
      );
    }
    expect(eraCtx.getStats().saveDepth).toBe(0);
    expect(eraCtx.getStats().nanArgs).toBe(0);
    expect(eraCtx.getStats().drawCalls).toBeGreaterThan(0);
  });

  test('3. All SPLINE_VEHICLE_MODEL_IDS render cleanly (lead & trailing, day/night) and resolveSplineVehicleModelId maps eras 0..7', () => {
    expect(Array.isArray(SPLINE_VEHICLE_MODEL_IDS)).toBe(true);
    expect(SPLINE_VEHICLE_MODEL_IDS).toHaveLength(10);

    // Era mapping checks for road & rail across eras 0..7
    const roadByEra = [];
    const railByEra = [];
    for (let era = 0; era <= 7; era++) {
      const rId = resolveSplineVehicleModelId({ kind: 'road' }, era);
      const tId = resolveSplineVehicleModelId({ kind: 'rail' }, era);
      expect(SPLINE_VEHICLE_MODEL_IDS).toContain(rId);
      expect(SPLINE_VEHICLE_MODEL_IDS).toContain(tId);
      roadByEra.push(rId);
      railByEra.push(tId);
    }
    expect(roadByEra[0]).toBe('carriage');
    expect(roadByEra[4]).toBe('city_bus');
    expect(roadByEra[5]).toBe('articulated_bus');
    expect(roadByEra[7]).toBe('auto_shuttle');
    expect(railByEra[0]).toBe('steam_train');
    expect(railByEra[5]).toBe('diesel_train');
    expect(railByEra[6]).toBe('bullet_train');
    expect(railByEra[7]).toBe('maglev_train');

    // Explicit modelId override
    expect(resolveSplineVehicleModelId({ kind: 'road', modelId: 'maglev_train' }, 0)).toBe('maglev_train');

    // Render all 8 spline vehicle models (lead + trailing carriage, day + night)
    for (const modelId of SPLINE_VEHICLE_MODEL_IDS) {
      const ctx = createMockCtx();
      for (const isCarriage of [false, true]) {
        for (const nightAlpha of [0, 0.85]) {
          drawSplineVehicleModel(
            ctx,
            { modelId, kind: modelId.includes('train') ? 'rail' : 'road', color: '#2563eb' },
            {
              x: 80,
              y: 80,
              angle: 0.45,
              scale: 1.1,
              eraIndex: 6,
              nightAlpha,
              timeSec: 1.25,
              isLead: !isCarriage,
              isCarriage,
            },
          );
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }
  });

  test('4. drawSplineNetLayer renders curved road/rail segments, water bridges, station canopies, and articulated trains', () => {
    const game = Game.create({
      seed: 42,
      width: 64,
      height: 64,
      settings: { ...CIV_RTS_MODE_SETTINGS },
    });
    const { state } = game;
    const w = state.map.width;

    // Carve a river channel at x = 18..22 so the rail spline renders as a water bridge
    for (let y = 8; y <= 24; y++) {
      for (let x = 18; x <= 22; x++) {
        state.map.tiles[y * w + x].terrain = 'water';
      }
    }

    // Curved rail line crossing the water channel
    const railChain = game.buildSplineTrack(
      [
        { x: 12, y: 14 },
        { x: 20, y: 15 },
        { x: 28, y: 14 },
      ],
      { kind: 'rail' },
    );
    expect(railChain.ok).toBe(true);

    // Curved road line nearby
    const roadChain = game.buildSplineTrack(
      [
        { x: 12, y: 20 },
        { x: 20, y: 21 },
        { x: 28, y: 20 },
      ],
      { kind: 'road' },
    );
    expect(roadChain.ok).toBe(true);

    // Spawn a 3-car articulated train so termini get station canopies & multi-car poses draw
    const train = game.spawnSplineTrainOrBus({
      kind: 'rail',
      startNodeId: railChain.nodeIds[0],
      destNodeId: railChain.nodeIds[railChain.nodeIds.length - 1],
      cars: 3,
      speed: 0.2,
    });
    expect(train.carPoses).toHaveLength(3);

    for (let i = 0; i < 10; i++) game.step();

    const camera = {
      zoom: 1.0,
      viewW: 1280,
      viewH: 720,
      worldToScreen(wx, wy) {
        return {
          x: wx + 640,
          y: wy - 100,
        };
      },
    };

    const ctx = createMockCtx();
    drawSplineNetLayer(
      ctx,
      state,
      camera,
      { width: 1280, height: 720 },
      {
        splinePreview: {
          kind: 'rail',
          points: [
            { x: 12, y: 14 },
            { x: 16, y: 18 },
          ],
          valid: true,
        },
      },
    );

    const stats = ctx.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.nanArgs).toBe(0);
    expect(stats.drawCalls).toBeGreaterThan(20);
  });

  test('5. civModelViewer exports openCivModelViewer and closeCivModelViewer', () => {
    expect(typeof openCivModelViewer).toBe('function');
    expect(typeof closeCivModelViewer).toBe('function');
    // Safe no-op when no viewer overlay is open
    expect(() => closeCivModelViewer()).not.toThrow();
  });

  test('6. drawArcherModel renders all ARCHER_MODEL_VARIANTS across eras 0..7, attack phases, day/night & custom inventory', () => {
    expect(Array.isArray(ARCHER_MODEL_VARIANTS)).toBe(true);
    expect(ARCHER_MODEL_VARIANTS.length).toBeGreaterThanOrEqual(6);

    const customInv = {
      weapon: 'plasma_bow',
      headgear: 'visor_hud',
      armor: 'exo_harness',
      offhand: 'plasma_quiver',
      pack: 'ranger_cloak',
    };

    for (const variant of ARCHER_MODEL_VARIANTS) {
      const ctx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const animTick of [0, 6, 14, 22]) {
          drawArcherModel(
            ctx,
            { typeId: 'archer', variant, action: 'attack', dir: 2, animTick },
            {
              x: 64,
              y: 64,
              scale: 1.2,
              eraIndex: 4,
              nightAlpha,
              timeSec: animTick * 0.1,
              teamColor: '#2563eb',
              variant,
            },
          );
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }

    // All eras 0..7 + custom inventory override
    const eraCtx = createMockCtx();
    for (let eraIndex = 0; eraIndex <= 7; eraIndex++) {
      drawArcherModel(
        eraCtx,
        { typeId: 'archer', action: 'attack', dir: 1, animTick: eraIndex * 4 },
        {
          x: 64,
          y: 64,
          eraIndex,
          nightAlpha: eraIndex % 2 ? 0.85 : 0,
          timeSec: eraIndex * 0.3,
          inventory: eraIndex >= 6 ? customInv : getDefaultUnitInventory('archer', eraIndex),
        },
      );
    }
    expect(eraCtx.getStats().saveDepth).toBe(0);
    expect(eraCtx.getStats().nanArgs).toBe(0);
    expect(eraCtx.getStats().drawCalls).toBeGreaterThan(0);
  });

  test('7. drawInfantryModel renders all INFANTRY_MODEL_TYPES across eras 0..7, attack phases, day/night & custom inventory', () => {
    expect(Array.isArray(INFANTRY_MODEL_TYPES)).toBe(true);
    expect(INFANTRY_MODEL_TYPES.length).toBeGreaterThanOrEqual(6);

    for (const typeId of INFANTRY_MODEL_TYPES) {
      const ctx = createMockCtx();
      for (const eraIndex of [0, 2, 4, 7]) {
        const defaultInv = getDefaultUnitInventory(typeId, eraIndex);
        for (const nightAlpha of [0, 0.85]) {
          for (const action of ['idle', 'walk', 'attack']) {
            for (const animTick of [0, 10, 20]) {
              drawInfantryModel(
                ctx,
                { typeId, action, dir: 2, animTick },
                {
                  x: 64,
                  y: 64,
                  scale: 1.15,
                  eraIndex,
                  nightAlpha,
                  timeSec: animTick * 0.1,
                  teamColor: '#dc2626',
                  inventory: defaultInv,
                },
              );
            }
          }
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }

    // All eras 0..7 exhaustively on spearman & infantry with custom gear override
    const eraCtx = createMockCtx();
    for (let eraIndex = 0; eraIndex <= 7; eraIndex++) {
      drawInfantryModel(
        eraCtx,
        { typeId: 'infantry', action: 'attack', dir: 3, animTick: eraIndex * 3 },
        {
          x: 64,
          y: 64,
          eraIndex,
          nightAlpha: 0.8,
          timeSec: eraIndex * 0.2,
          inventory: {
            ...getDefaultUnitInventory('infantry', eraIndex),
            weapon: getCompatibleGearForSlot('infantry', 'weapon')[0]?.id,
          },
        },
      );
    }
    expect(eraCtx.getStats().saveDepth).toBe(0);
    expect(eraCtx.getStats().nanArgs).toBe(0);
    expect(eraCtx.getStats().drawCalls).toBeGreaterThan(0);
  });

  test('8. civUnitInventory resolves defaults, compatible gear per slot, and stat bonuses for Archer & Infantry', () => {
    expect(UNIT_INVENTORY_SLOTS).toEqual(['weapon', 'headgear', 'armor', 'offhand', 'pack']);
    for (const slot of UNIT_INVENTORY_SLOTS) {
      expect(Array.isArray(UNIT_GEAR_CATALOG[slot])).toBe(true);
      expect(UNIT_GEAR_CATALOG[slot].length).toBeGreaterThan(0);
    }

    for (const unitType of ['archer', 'clubman', 'spearman', 'swordsman', 'musketeer', 'infantry']) {
      for (const slot of UNIT_INVENTORY_SLOTS) {
        const compatible = getCompatibleGearForSlot(unitType, slot);
        expect(Array.isArray(compatible)).toBe(true);
        expect(compatible.length).toBeGreaterThan(0);
      }

      const stoneInv = getDefaultUnitInventory(unitType, 0);
      const aiInv = getDefaultUnitInventory(unitType, 7);
      expect(stoneInv).toBeDefined();
      expect(aiInv).toBeDefined();

      const stoneStats = resolveUnitInventoryStats(unitType, stoneInv);
      const aiStats = resolveUnitInventoryStats(unitType, aiInv);
      for (const k of ['atkBonus', 'defBonus', 'rangeBonus', 'speedBonus']) {
        expect(Number.isFinite(stoneStats[k])).toBe(true);
        expect(Number.isFinite(aiStats[k])).toBe(true);
      }
      expect(aiStats.atkBonus + aiStats.defBonus).toBeGreaterThanOrEqual(
        stoneStats.atkBonus + stoneStats.defBonus,
      );
    }
  });

  test('9. drawCivUnitModel delegates archer and infantry types cleanly with opts.inventory', () => {
    const delegatedTypes = ['archer', 'clubman', 'spearman', 'swordsman', 'musketeer', 'infantry'];

    for (const typeId of delegatedTypes) {
      const ctx = createMockCtx();
      const inv = getDefaultUnitInventory(typeId, 5);
      for (const nightAlpha of [0, 0.85]) {
        for (const action of ['walk', 'attack']) {
          drawCivUnitModel(
            ctx,
            { typeId, action, dir: 2, animTick: 12 },
            {
              x: 64,
              y: 64,
              scale: 1.1,
              eraIndex: 5,
              nightAlpha,
              timeSec: 1.0,
              teamColor: '#16a34a',
              inventory: inv,
            },
          );
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }
  });

  test('10. Every unit in CIV_UNIT_TYPES is in UNIT_MODEL_IDS and renders cleanly via drawCivUnitModel across day/night & states', () => {
    const modelIdSet = new Set(UNIT_MODEL_IDS);
    expect(CIV_UNIT_TYPES.length).toBeGreaterThanOrEqual(49);

    for (const unitDef of CIV_UNIT_TYPES) {
      expect(modelIdSet.has(unitDef.id)).toBe(true);

      const ctx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const action of ['idle', 'walk', 'attack']) {
          drawCivUnitModel(
            ctx,
            { typeId: unitDef.id, action, dir: 2, animTick: 12 },
            {
              x: 64,
              y: 64,
              scale: 1.1,
              eraIndex: 4,
              nightAlpha,
              timeSec: 1.2,
              teamColor: '#2563eb',
            },
          );
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }
  });

  test('11. Dedicated Wave 11+12 model modules render all Firearms (7), Mounted (7), AoE Siege (4), Counter (8), Mounted (5) & Naval (3) types', () => {
    const groups = [
      { name: 'firearms', types: FIREARMS_MODEL_TYPES, expectedCount: 7, draw: drawFirearmsModel },
      { name: 'mounted', types: MOUNTED_MODEL_TYPES, expectedCount: 7, draw: drawMountedModel },
      { name: 'aoeSiege', types: AOE_SIEGE_MODEL_TYPES, expectedCount: 4, draw: drawAoeSiegeModel },
      { name: 'aoeCounter', types: AOE_COUNTER_MODEL_TYPES, expectedCount: 8, draw: drawAoeCounterModel },
      { name: 'aoeMounted', types: AOE_MOUNTED_MODEL_TYPES, expectedCount: 5, draw: drawAoeMountedModel },
      { name: 'aoeNaval', types: AOE_NAVAL_MODEL_TYPES, expectedCount: 3, draw: drawAoeNavalModel },
    ];

    for (const g of groups) {
      expect(Array.isArray(g.types)).toBe(true);
      expect(g.types).toHaveLength(g.expectedCount);
      expect(typeof g.draw).toBe('function');

      for (const typeId of g.types) {
        const ctx = createMockCtx();
        for (const nightAlpha of [0, 0.85]) {
          for (const action of ['idle', 'walk', 'attack']) {
            for (const animTick of [0, 12]) {
              g.draw(
                ctx,
                { typeId, action, dir: 2, animTick },
                {
                  x: 64,
                  y: 64,
                  scale: 1.15,
                  eraIndex: 5,
                  nightAlpha,
                  timeSec: animTick * 0.1 + 0.5,
                  teamColor: '#dc2626',
                },
              );
            }
          }
        }
        const stats = ctx.getStats();
        expect(stats.saveDepth).toBe(0);
        expect(stats.nanArgs).toBe(0);
        expect(stats.drawCalls).toBeGreaterThan(0);
      }
    }
  });

  test('12. Every unit techReq/techRequired exists in CIV_TECHS and every unit has a boolean mounted flag', () => {
    const techIds = new Set(CIV_TECHS.map((t) => t.id));
    expect(CIV_TECHS.length).toBeGreaterThanOrEqual(65);

    for (const u of CIV_UNIT_TYPES) {
      expect(typeof u.mounted).toBe('boolean');
      const req = u.techRequired ?? u.techReq ?? null;
      if (req != null) {
        expect(techIds.has(req)).toBe(true);
      }
    }
  });

  test('13. All 23 CIV_BUILDINGS are in BUILDING_MODEL_IDS and render cleanly with isTraining false/true, eras 0..7, construction & damage', () => {
    expect(CIV_BUILDINGS.length).toBeGreaterThanOrEqual(23);
    expect(BUILDING_MODEL_IDS.length).toBeGreaterThanOrEqual(23);
    const modelSet = new Set(BUILDING_MODEL_IDS);

    for (const bDef of CIV_BUILDINGS) {
      expect(modelSet.has(bDef.id)).toBe(true);

      const ctx = createMockCtx();
      for (const isTraining of [false, true]) {
        for (const nightAlpha of [0, 0.85]) {
          for (const constructionPct of [0.2, 0.5, 0.85, 1.0]) {
            drawCivBuildingModel(
              ctx,
              { typeId: bDef.id, occupied: true },
              {
                x: 100,
                y: 100,
                scale: 1.0,
                eraIndex: 4,
                nightAlpha,
                timeSec: 1.5,
                teamColor: '#2563eb',
                constructionPct,
                hpPct: constructionPct < 1 ? 1.0 : 0.6,
                isTraining,
              },
            );
          }
        }
      }
      // Also check damaged state + eras 0..7
      for (let eraIndex = 0; eraIndex <= 7; eraIndex++) {
        drawCivBuildingModel(
          ctx,
          { typeId: bDef.id, occupied: true },
          {
            x: 100,
            y: 100,
            eraIndex,
            nightAlpha: eraIndex % 2 ? 0.8 : 0,
            timeSec: eraIndex * 0.4,
            hpPct: eraIndex % 2 ? 0.25 : 1.0,
            isTraining: true,
          },
        );
      }

      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }
  });

  test('14. Dedicated drawAoeBuildingModel (6 types) & drawCoreBuildingModel (7 types) render cleanly with isTraining: true', () => {
    const groups = [
      { types: AOE_BUILDING_MODEL_TYPES, expectedCount: 6, draw: drawAoeBuildingModel },
      { types: CORE_BUILDING_MODEL_TYPES, expectedCount: 7, draw: drawCoreBuildingModel },
    ];

    for (const g of groups) {
      expect(Array.isArray(g.types)).toBe(true);
      expect(g.types).toHaveLength(g.expectedCount);
      expect(typeof g.draw).toBe('function');

      for (const typeId of g.types) {
        const ctx = createMockCtx();
        for (const nightAlpha of [0, 0.85]) {
          for (const eraIndex of [0, 3, 5, 7]) {
            g.draw(
              ctx,
              { typeId, occupied: true },
              {
                x: 100,
                y: 100,
                scale: 1.0,
                eraIndex,
                nightAlpha,
                timeSec: 1.25,
                teamColor: '#dc2626',
                isTraining: true,
              },
            );
          }
        }
        const stats = ctx.getStats();
        expect(stats.saveDepth).toBe(0);
        expect(stats.nanArgs).toBe(0);
        expect(stats.drawCalls).toBeGreaterThan(0);
      }
    }
  });

  test('15. Every building trainsUnits entry exists in CIV_UNIT_TYPES and every building techReq/techRequired exists in CIV_TECHS', () => {
    const unitIds = new Set(CIV_UNIT_TYPES.map((u) => u.id));
    const techIds = new Set(CIV_TECHS.map((t) => t.id));

    for (const b of CIV_BUILDINGS) {
      for (const uid of b.trainsUnits || []) {
        expect(unitIds.has(uid)).toBe(true);
      }
      const req = b.techRequired ?? b.techReq ?? null;
      if (req != null) {
        expect(techIds.has(req)).toBe(true);
      }
    }
  });

  test('16. All 8 RON_UNIT_MODEL_TYPES render cleanly via drawRonUnitModel and drawCivUnitModel across day/night, eras 0..7 & states', () => {
    expect(Array.isArray(RON_UNIT_MODEL_TYPES)).toBe(true);
    expect(RON_UNIT_MODEL_TYPES).toHaveLength(8);

    for (const typeId of RON_UNIT_MODEL_TYPES) {
      const directCtx = createMockCtx();
      const delegatedCtx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const action of ['idle', 'walk', 'attack']) {
          for (const eraIndex of [0, 4, 7]) {
            const unit = { typeId, action, dir: 2, animTick: 12 };
            const opts = {
              x: 64,
              y: 64,
              scale: 1.15,
              eraIndex,
              nightAlpha,
              timeSec: 1.4,
              teamColor: '#2563eb',
            };
            drawRonUnitModel(directCtx, unit, opts);
            drawCivUnitModel(delegatedCtx, unit, opts);
          }
        }
      }
      for (const stats of [directCtx.getStats(), delegatedCtx.getStats()]) {
        expect(stats.saveDepth).toBe(0);
        expect(stats.nanArgs).toBe(0);
        expect(stats.drawCalls).toBeGreaterThan(0);
      }
    }
  });

  test('17. All 8 RON_BUILDING_MODEL_TYPES (2 fortifications + 6 Wonders) render cleanly via drawRonBuildingModel and drawCivBuildingModel', () => {
    expect(Array.isArray(RON_BUILDING_MODEL_TYPES)).toBe(true);
    expect(RON_BUILDING_MODEL_TYPES).toHaveLength(8);

    for (const typeId of RON_BUILDING_MODEL_TYPES) {
      const directCtx = createMockCtx();
      const delegatedCtx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const constructionPct of [0.2, 0.5, 0.85, 1.0]) {
          for (const hpPct of [0.25, 1.0]) {
            const b = { typeId, occupied: true };
            const opts = {
              x: 100,
              y: 100,
              scale: 1.0,
              eraIndex: 6,
              nightAlpha,
              timeSec: 1.8,
              teamColor: '#dc2626',
              constructionPct,
              hpPct,
              isTraining: true,
            };
            drawRonBuildingModel(directCtx, b, opts);
            drawCivBuildingModel(delegatedCtx, b, opts);
          }
        }
      }
      for (const stats of [directCtx.getStats(), delegatedCtx.getStats()]) {
        expect(stats.saveDepth).toBe(0);
        expect(stats.nanArgs).toBe(0);
        expect(stats.drawCalls).toBeGreaterThan(0);
      }
    }
  });

  test('18. Wave 32 full roster integrity: 61 units, 32 buildings, 6 Wonders with bonuses, 74 techs & valid cross-references', () => {
    expect(CIV_UNIT_TYPES).toHaveLength(61);
    expect(CIV_BUILDINGS).toHaveLength(32);
    expect(CIV_TECHS).toHaveLength(74);
    expect(UNIT_MODEL_IDS).toHaveLength(65);
    expect(BUILDING_MODEL_IDS).toHaveLength(32);

    const uModelSet = new Set(UNIT_MODEL_IDS);
    const bModelSet = new Set(BUILDING_MODEL_IDS);
    const unitIdSet = new Set(CIV_UNIT_TYPES.map((u) => u.id));
    const techIdSet = new Set(CIV_TECHS.map((t) => t.id));

    for (const u of CIV_UNIT_TYPES) {
      expect(uModelSet.has(u.id)).toBe(true);
      const req = u.techRequired ?? u.techReq ?? null;
      if (req != null) expect(techIdSet.has(req)).toBe(true);
    }

    for (const b of CIV_BUILDINGS) {
      expect(bModelSet.has(b.id)).toBe(true);
      const req = b.techRequired ?? b.techReq ?? null;
      if (req != null) expect(techIdSet.has(req)).toBe(true);
      for (const uid of b.trainsUnits || []) {
        expect(unitIdSet.has(uid)).toBe(true);
      }
    }

    const wonders = CIV_BUILDINGS.filter((b) => b.isWonder === true);
    expect(wonders).toHaveLength(6);
    for (const w of wonders) {
      expect(w.wonderPoints).toBeGreaterThan(0);
      expect(w.wonderBonus).toBeDefined();
      expect(Object.keys(w.wonderBonus).length).toBeGreaterThan(0);
    }
  });

  test('19. Wave 15 environment & VFX models: all 6 RESOURCE_MODEL_IDS and 9 PROJECTILE_MODEL_IDS render cleanly', () => {
    expect(Array.isArray(RESOURCE_MODEL_IDS)).toBe(true);
    expect(RESOURCE_MODEL_IDS).toHaveLength(6);
    expect(Array.isArray(PROJECTILE_MODEL_IDS)).toBe(true);
    expect(PROJECTILE_MODEL_IDS).toHaveLength(9);

    for (const type of RESOURCE_MODEL_IDS) {
      const directCtx = createMockCtx();
      const spriteCtx = createMockCtx();
      for (const amountPct of [0.2, 0.6, 1.0]) {
        for (const nightAlpha of [0, 0.85]) {
          const res = {
            type,
            amount: Math.round(amountPct * 500),
            maxAmount: 500,
            nightAlpha,
          };
          drawResourceNodeModel(directCtx, res, {
            x: 80,
            y: 80,
            scale: 1.15,
            nightAlpha,
            timeSec: 1.4,
            amountPct,
          });
          drawCivResourceNode(spriteCtx, 80, 80, 1.15, res, 84);
        }
      }
      for (const stats of [directCtx.getStats(), spriteCtx.getStats()]) {
        expect(stats.saveDepth).toBe(0);
        expect(stats.nanArgs).toBe(0);
        expect(stats.drawCalls).toBeGreaterThan(0);
      }
    }

    for (const kind of PROJECTILE_MODEL_IDS) {
      const directCtx = createMockCtx();
      const spriteCtx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const progress of [0.15, 0.5, 0.85]) {
          const proj = { kind, type: kind, nightAlpha, timeSec: 1.2 };
          drawBattleProjectileModel(directCtx, proj, {
            x: 100,
            y: 100,
            angle: 0.4,
            scale: 1.1,
            nightAlpha,
            timeSec: 1.2,
          });
          drawCivProjectile(spriteCtx, 40, 80, 180, 120, progress, proj, 1.1);
        }
      }
      for (const stats of [directCtx.getStats(), spriteCtx.getStats()]) {
        expect(stats.saveDepth).toBe(0);
        expect(stats.nanArgs).toBe(0);
        expect(stats.drawCalls).toBeGreaterThan(0);
      }
    }
  });

  test('20. Wave 19 Battle VFX (all 4 BATTLE_VFX_KINDS) render cleanly & civMinimap exports createCivMinimap', () => {
    expect(typeof createCivMinimap).toBe('function');
    expect(Array.isArray(BATTLE_VFX_KINDS)).toBe(true);
    expect(BATTLE_VFX_KINDS).toHaveLength(4);
    expect(BATTLE_VFX_KINDS).toEqual(['explosion', 'hit_spark', 'heal_pulse', 'city_capture']);

    for (const kind of BATTLE_VFX_KINDS) {
      const ctx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const ttl of [3, 15, 27]) {
          drawBattleVfxEvent(
            ctx,
            { kind, ttl, maxTtl: 30, radius: 18, color: '#22c55e' },
            { x: 100, y: 100, scale: 1.1, nightAlpha, timeSec: 1.5 },
          );
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }
  });

  test('21. Wave 26 Civilization Economy Agents: bullock_cart, iron_smith, merchant_truck, scholar config, rendering & tickCivUnits simulation', () => {
    const wave26Ids = ['bullock_cart', 'iron_smith', 'merchant_truck', 'scholar'];
    expect(CIV_UNIT_TYPES).toHaveLength(61);
    expect(UNIT_MODEL_IDS).toHaveLength(65);
    expect(CIV_TECHS).toHaveLength(74);

    const techIdSet = new Set(CIV_TECHS.map((t) => t.id));
    const modelIdSet = new Set(UNIT_MODEL_IDS);

    for (const id of wave26Ids) {
      const def = CIV_UNIT_TYPES.find((u) => u.id === id);
      expect(def).toBeDefined();
      expect(modelIdSet.has(id)).toBe(true);
      const req = def.techRequired ?? def.techReq ?? null;
      expect(req).toBeTruthy();
      expect(techIdSet.has(req)).toBe(true);

      // Render across day/night & states with balanced save/restore
      const ctx = createMockCtx();
      for (const nightAlpha of [0, 0.85]) {
        for (const action of ['idle', 'walk', 'work']) {
          drawCivUnitModel(
            ctx,
            { typeId: id, action, dir: 2, animTick: 12, hp: def.hp, maxHp: def.hp },
            { typeId: id, nightAlpha, phase: 0.4, scale: 1.0 },
          );
        }
      }
      const stats = ctx.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }

    // Simulation: tickCivUnits runs bullock_cart & merchant_truck shuttles, iron_smith gold/iron trickle, scholar science trickle
    const game = Game.create({ seed: 2601, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    const f1 = getCivFaction(state, 1);
    expect(f1).toBeTruthy();

    // Place two completed markets for trade shuttles
    const m1 = placeCivBuilding(state, { factionId: 1, typeId: 'market', x: 12, y: 12, completed: true });
    const m2 = placeCivBuilding(state, { factionId: 1, typeId: 'market', x: 24, y: 12, completed: true });
    expect(m1 && m2).toBeTruthy();

    const bullock = spawnCivUnit(state, { factionId: 1, typeId: 'bullock_cart', x: m1.x + 1, y: m1.y + 1 });
    const truck = spawnCivUnit(state, { factionId: 1, typeId: 'merchant_truck', x: m1.x + 1, y: m1.y + 1 });
    const smith = spawnCivUnit(state, { factionId: 1, typeId: 'iron_smith', x: m1.x + 2, y: m1.y + 1 });
    const scholar = spawnCivUnit(state, { factionId: 1, typeId: 'scholar', x: m1.x + 2, y: m1.y + 2 });
    expect(bullock && truck && smith && scholar).toBeTruthy();

    // Force daytime so civilian sleep doesn't pause trickle
    state.timeOfDay = 0.5;
    const gold0 = Number(f1.stockpile.gold) || 0;
    const iron0 = Number(f1.stockpile.iron) || 0;
    const sci0 = Number(f1.stockpile.science) || 0;

    for (let i = 0; i < 600; i++) {
      state.timeOfDay = 0.5;
      tickCivUnits(state, 0.25);
      if ((bullock.tradeRoute?.goldEarned || 0) > 0 && (truck.tradeRoute?.goldEarned || 0) > 0) {
        break;
      }
    }

    expect(bullock.tradeRoute).toBeTruthy();
    expect(bullock.tradeRoute.goldEarned).toBeGreaterThan(0);
    expect(truck.tradeRoute).toBeTruthy();
    expect(truck.tradeRoute.goldEarned).toBeGreaterThan(0);
    expect(f1.stockpile.gold).toBeGreaterThan(gold0);
    expect(f1.stockpile.iron).toBeGreaterThan(iron0);
    expect(f1.stockpile.science).toBeGreaterThan(sci0);
  });
});
