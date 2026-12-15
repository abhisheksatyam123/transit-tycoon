/**
 * Wave 21C End-to-End Playtest Harness:
 * Exercises the complete Civ-RTS + 3-Layer Hybrid World simulation, rendering,
 * UI, and save/load pipeline in one integrated playtest:
 *  - Boot Game in civRtsMode: true
 *  - Build buildings + World Wonder (wonder_pyramids), train/spawn units
 *  - Active trade_cart caravan shuttling (tradeRoute.goldEarned > 0 + faction gold gain)
 *  - Rival AI diplomacy (evaluateRivalDiplomacy via tickCivRivalAi), spy ops, transport_ship embark/disembark
 *  - Layer 2 spline road/rail placement & citizen boarding/disembarking
 *  - 500 vs 500 mass war + civWarStats + vfxEvents + civPathfinder stats
 *  - Headless Canvas 2D + DOM shim rendering of civWorldLayer, civMinimap, civRtsHud, civModelViewer
 *  - JSON round-trip + migrate() + post-reload ticking
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import {
  spawnCivUnit,
  placeCivBuilding,
  getCivFaction,
  trainCivUnit,
} from '../js/simulation/civUnits.js';
import { tickCivRts } from '../js/simulation/civTick.js';
import { tickCivRivalAi } from '../js/simulation/civRivalAi.js';
import { getDiplomacyState } from '../js/simulation/civDiplomacy.js';
import { tickCivNaval } from '../js/simulation/civNaval.js';
import { getWarStatsSnapshot } from '../js/simulation/civWarStats.js';
import { getCivPathStats } from '../js/simulation/civPathfinder.js';
import { tickSplineVehicles } from '../js/simulation/splineVehicles.js';
import { tickSplineCitizenTransit } from '../js/simulation/civTransitBridge.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { drawCivRtsWorld } from '../js/renderer/layers/civWorldLayer.js';
import { createCivMinimap } from '../js/ui/windows/civMinimap.js';
import { createCivRtsHud } from '../js/ui/windows/civRtsHud.js';
import { openCivModelViewer, closeCivModelViewer } from '../js/ui/windows/civModelViewer.js';

function createMockCtx() {
  let saveDepth = 0;
  let drawCalls = 0;
  let nanArgs = 0;

  const checkFinite = (...args) => {
    for (let i = 0; i < args.length; i++) {
      if (typeof args[i] === 'number' && !Number.isFinite(args[i])) nanArgs++;
    }
  };

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    setLineDash() {},
    save() { saveDepth++; },
    restore() { saveDepth--; },
    translate(x, y) { checkFinite(x, y); },
    rotate(a) { checkFinite(a); },
    scale(x, y) { checkFinite(x, y); },
    transform(a, b, c, d, e, f) { checkFinite(a, b, c, d, e, f); },
    setTransform(a, b, c, d, e, f) { if (typeof a === 'number') checkFinite(a, b, c, d, e, f); },
    resetTransform() {},
    roundRect(x, y, w, h) { checkFinite(x, y, w, h); },
    beginPath() {},
    closePath() {},
    moveTo(x, y) { checkFinite(x, y); },
    lineTo(x, y) { checkFinite(x, y); },
    quadraticCurveTo(a, b, c, d) { checkFinite(a, b, c, d); },
    bezierCurveTo(a, b, c, d, e, f) { checkFinite(a, b, c, d, e, f); },
    arc(x, y, r, s, e) { checkFinite(x, y, r, s, e); },
    ellipse(x, y, rx, ry, rot, s, e) { checkFinite(x, y, rx, ry, rot, s, e); },
    rect(x, y, w, h) { checkFinite(x, y, w, h); },
    clip() {},
    clearRect(x, y, w, h) { checkFinite(x, y, w, h); },
    fill() { drawCalls++; },
    stroke() { drawCalls++; },
    fillRect(x, y, w, h) { checkFinite(x, y, w, h); drawCalls++; },
    strokeRect(x, y, w, h) { checkFinite(x, y, w, h); drawCalls++; },
    fillText(txt, x, y) { checkFinite(x, y); drawCalls++; },
    strokeText(txt, x, y) { checkFinite(x, y); drawCalls++; },
    measureText(txt) { return { width: String(txt || '').length * 6 }; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    drawImage() { drawCalls++; },
  };

  return { ctx, getStats: () => ({ saveDepth, drawCalls, nanArgs }) };
}

function createMinimalDomShim(mockCtx) {
  const makeClassList = () => {
    const set = new Set();
    return {
      add(...cls) { for (const c of cls) set.add(c); },
      remove(...cls) { for (const c of cls) set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains(c) { return set.has(c); },
    };
  };

  const makeEl = (tag = 'div') => {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      id: '',
      textContent: '',
      innerHTML: '',
      value: '',
      type: '',
      title: '',
      disabled: false,
      hidden: false,
      width: 300,
      height: 150,
      style: {},
      dataset: {},
      children: [],
      parentNode: null,
      classList: makeClassList(),
      appendChild(child) {
        if (child && typeof child === 'object') {
          child.parentNode = el;
          el.children.push(child);
        }
        return child;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (n && typeof n === 'object') el.appendChild(n);
        }
      },
      replaceChildren(...nodes) {
        el.children = [];
        el.append(...nodes);
      },
      removeChild(child) {
        if (child && Array.isArray(el.children)) {
          el.children = el.children.filter((c) => c !== child);
          child.parentNode = null;
        }
        return child;
      },
      remove() {
        if (el.parentNode && Array.isArray(el.parentNode.children)) {
          el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
        }
        el.parentNode = null;
      },
      addEventListener() {},
      removeEventListener() {},
      setAttribute(k, v) { el[k] = v; },
      getAttribute(k) { return el[k] ?? null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, width: el.width || 200, height: el.height || 150 }; },
      getContext(kind) { return kind === '2d' ? mockCtx : null; },
      focus() {},
      blur() {},
      contains(node) { return node === el || el.children.includes(node); },
    };
    return el;
  };

  const body = makeEl('body');
  const doc = {
    body,
    documentElement: makeEl('html'),
    createElement: (tag) => makeEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  return { doc, body, makeEl };
}

function findFlatLandSpots(state, count = 8, minDist = 5) {
  const { width, height, tiles } = state.map;
  const spots = [];
  for (let y = 8; y < height - 8 && spots.length < count; y += 3) {
    for (let x = 8; x < width - 8 && spots.length < count; x += 3) {
      let ok = true;
      for (let dy = 0; dy < 3 && ok; dy++) {
        for (let dx = 0; dx < 3 && ok; dx++) {
          const t = tiles[(y + dy) * width + (x + dx)];
          if (!t || t.isWater || t.terrain === 'water' || t.terrain === 'deep_water') ok = false;
        }
      }
      if (!ok) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.y - y) < minDist)) continue;
      spots.push({ x, y });
    }
  }
  return spots;
}

describe('Wave 21C: End-to-End Playtest Harness', () => {
  test('full Civ-RTS + 3-Layer Hybrid playtest: build, Wonder, trade_cart, Rival AI, spy, naval, spline, 500v500 war, render/UI, and save/load', () => {
    // 1. Boot Game in civRtsMode: true
    const game = Game.create({
      seed: 2026,
      width: 64,
      height: 64,
      settings: { ...CIV_RTS_MODE_SETTINGS, civRtsMode: true },
    });
    const state = game.state;
    expect(state.settings.civRtsMode).toBe(true);
    expect(Array.isArray(state.civFactions)).toBe(true);
    expect(state.civFactions.length).toBeGreaterThanOrEqual(2);

    const p1 = getCivFaction(state, 1);
    const p2 = getCivFaction(state, 2);
    p1.stockpile.wood = 5000;
    p1.stockpile.food = 5000;
    p1.stockpile.stone = 5000;
    p1.stockpile.gold = 5000;
    p1.stockpile.iron = 5000;
    p1.stockpile.science = 5000;
    p1.eraIndex = 4;
    p1.unlockedTechs = ['stone_tools', 'archery', 'gunpowder', 'metallurgy'];
    p2.unlockedTechs = ['stone_tools', 'archery', 'steam_power'];

    const spots = findFlatLandSpots(state, 10, 5);
    expect(spots.length).toBeGreaterThanOrEqual(6);

    // 2. Build buildings + World Wonder (wonder_pyramids), train/spawn units
    const cc1 = state.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center')
      || placeCivBuilding(state, { factionId: 1, typeId: 'civic_center', x: spots[0].x, y: spots[0].y, completed: true });
    const market1 = placeCivBuilding(state, { factionId: 1, typeId: 'market', x: spots[1].x, y: spots[1].y, completed: true });
    const market2 = placeCivBuilding(state, { factionId: 1, typeId: 'market', x: spots[2].x, y: spots[2].y, completed: true });
    const barracks = placeCivBuilding(state, { factionId: 1, typeId: 'barracks', x: spots[3].x, y: spots[3].y, completed: true });
    const archeryRange = placeCivBuilding(state, { factionId: 1, typeId: 'archery_range', x: spots[6].x, y: spots[6].y, completed: true });
    const pyramids = placeCivBuilding(state, { factionId: 1, typeId: 'wonder_pyramids', x: spots[4].x, y: spots[4].y, completed: true });
    expect(pyramids.typeId).toBe('wonder_pyramids');
    expect(pyramids.completed).toBe(true);

    // Queue training from barracks as well as spawning core roster units
    const qRes = trainCivUnit(state, archeryRange.id, 'archer');
    expect(qRes.ok).toBe(true);

    const archer = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: spots[3].x, y: spots[3].y });
    const musketeer = spawnCivUnit(state, { factionId: 1, typeId: 'musketeer', x: spots[3].x + 1, y: spots[3].y });
    const tradeCart = spawnCivUnit(state, { factionId: 1, typeId: 'trade_cart', x: market1.x + 1, y: market1.y + 1 });
    const spy = spawnCivUnit(state, { factionId: 1, typeId: 'spy', x: spots[5].x, y: spots[5].y });
    const transport = spawnCivUnit(state, { factionId: 1, typeId: 'transport_ship', x: spots[5].x + 1, y: spots[5].y });
    expect(archer && musketeer && tradeCart && spy && transport).toBeTruthy();

    // 3. Active trade_cart caravan shuttling -> goldEarned > 0 & faction gold increases
    const goldBeforeTrade = p1.stockpile.gold;
    for (let t = 0; t < 600; t++) {
      tickCivRts(state, 0.25);
      if ((tradeCart.tradeRoute?.goldEarned || 0) > 0) break;
    }
    expect(tradeCart.tradeRoute).toBeTruthy();
    expect(tradeCart.tradeRoute.goldEarned).toBeGreaterThan(0);
    expect(p1.stockpile.gold).toBeGreaterThan(goldBeforeTrade);

    // 4. Rival AI diplomacy (evaluateRivalDiplomacy via tickCivRivalAi), spy ops, and naval transport
    const rivalEnemyBld = placeCivBuilding(state, { factionId: 2, typeId: 'barracks', x: spots[5].x + 2, y: spots[5].y + 1, completed: true });
    const sabRes = game.civSpyAction(spy.id, 'sabotage', rivalEnemyBld.id);
    expect(sabRes.ok).toBe(true);
    state.tick += 200;
    const stealRes = game.civSpyAction(spy.id, 'steal_tech', 2);
    expect(stealRes.ok).toBe(true);
    expect(stealRes.stolenTechId).toBe('steam_power');

    // Naval embark -> move -> sync -> disembark
    archer.x = transport.x + 0.5;
    archer.y = transport.y;
    const embRes = game.civEmbarkUnit({ unitId: archer.id, transportId: transport.id });
    expect(embRes.ok).toBe(true);
    expect(archer.embarkedIn).toBe(transport.id);
    transport.x += 1;
    tickCivNaval(state);
    expect(archer.x).toBe(transport.x);
    const disRes = game.civDisembarkTransport({ transportId: transport.id, x: spots[5].x, y: spots[5].y });
    expect(disRes.ok).toBe(true);
    expect(archer.embarkedIn).toBe(null);

    // Rival AI diplomacy: raise relationScore >= 70 & align tick to AI_DIPLOMACY_INTERVAL (60)
    game.civSetDiplomacy(1, 2, 'neutral');
    const pairKey = '1:2';
    state.civDiplomacy[pairKey].relationScore = 80;
    state.civDiplomacy[pairKey].lastChangedTick = 0;
    state.tick = 480;
    tickCivRivalAi(state);
    expect(getDiplomacyState(state, 1, 2)).toBe('alliance');

    // 5. Layer 2 spline road/rail placement & citizen boarding/disembarking
    const splineStart = { x: spots[0].x + 0.5, y: spots[0].y + 0.5 };
    const splineEnd = { x: spots[5].x + 0.5, y: spots[5].y + 0.5 };
    const splineBuild = game.buildSplineTrack([splineStart, splineEnd], { kind: 'road' });
    expect(splineBuild.ok).toBe(true);
    const sVeh = game.spawnSplineTrainOrBus({
      kind: 'road',
      startNodeId: splineBuild.nodeIds[0],
      destNodeId: splineBuild.nodeIds[1],
      cars: 1,
      speed: 0.45,
    });
    expect(sVeh).toBeDefined();
    const citizen = spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: splineStart.x, y: splineStart.y });
    citizen.targetX = splineEnd.x;
    citizen.targetY = splineEnd.y;
    citizen.action = 'walk';
    citizen.playerOrdered = false;
    let boarded = false;
    let disembarked = false;
    for (let t = 0; t < 160; t++) {
      state.tick += 1;
      tickSplineVehicles(state);
      const tr = tickSplineCitizenTransit(state);
      if (citizen.ridingSplineVehicleId === sVeh.id) boarded = true;
      if (boarded && (tr.disembarked > 0 || citizen.ridingSplineVehicleId == null)) {
        disembarked = true;
        break;
      }
    }
    expect(boarded).toBe(true);
    expect(disembarked).toBe(true);
    expect(Number.isFinite(sVeh.x) && Number.isFinite(sVeh.y)).toBe(true);

    // 6. Launch 500 vs 500 mass war, advance ticks, verify civWarStats + vfxEvents + civPathfinder
    const warRes = game.civSpawnMassWar({ perSide: 500 });
    expect(warRes.ok).toBe(true);
    expect(warRes.totalUnits).toBe(1000);
    for (let t = 0; t < 120; t++) {
      tickCivRts(state, 0.25);
    }
    const warSnap = getWarStatsSnapshot(state);
    expect(Array.isArray(warSnap)).toBe(true);
    const totalDamageDealt = warSnap.reduce((acc, row) => acc + (Number(row?.damageDealt) || 0), 0);
    expect(totalDamageDealt).toBeGreaterThan(0);
    expect(Array.isArray(state.civRts.vfxEvents)).toBe(true);
    expect(state.civRts.vfxEvents.length).toBeLessThanOrEqual(120);
    const pathStats = getCivPathStats(state);
    expect(typeof pathStats.budgetLimit).toBe('number');
    expect(pathStats.budgetLimit).toBe(48);

    // 7. Render civWorldLayer, civMinimap, civRtsHud, and civModelViewer headlessly
    const { ctx, getStats } = createMockCtx();
    const camera = {
      zoom: 1,
      tileSize: 32,
      viewW: 4096,
      viewH: 4096,
      worldToScreen(wx, wy, wz = 0) {
        return {
          x: 1500 + wx * 0.5,
          y: 500 + wy * 0.5 - (Number(wz) || 0) * 8,
        };
      },
      screenToWorld(sx, sy) {
        return { x: (sx - 1500) * 2, y: (sy - 500) * 2 };
      },
    };
    const viewport = { width: 4096, height: 4096 };

    const { doc, body } = createMinimalDomShim(ctx);
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    globalThis.document = doc;
    globalThis.window = {
      innerWidth: 1024,
      innerHeight: 768,
      addEventListener() {},
      removeEventListener() {},
      requestAnimationFrame: () => 1,
      cancelAnimationFrame() {},
    };
    try {
      drawCivRtsWorld(ctx, state, camera, viewport, {});
      const worldStats = getStats();
      expect(worldStats.saveDepth).toBe(0);
      expect(worldStats.nanArgs).toBe(0);
      expect(worldStats.drawCalls).toBeGreaterThan(0);

      const minimap = createCivMinimap(body, game, { camera });
      minimap.update(state);
      minimap.destroy();

      const hud = createCivRtsHud({ game, renderer: { camera }, container: body });
      hud.update();
      hud.destroy();

      const viewer = openCivModelViewer(game);
      expect(viewer).toBeTruthy();
      closeCivModelViewer();
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
    }

    // 8. Save/load round-trip via JSON.stringify/parse + migrate() & continue ticking
    const rawJson = JSON.stringify(state);
    const parsed = JSON.parse(rawJson);
    const migrated = migrate(parsed);
    expect(migrated.civFactions.length).toBeGreaterThanOrEqual(2);
    expect(migrated.civBuildings.length).toBeGreaterThan(0);
    expect(migrated.civUnits.length).toBeGreaterThan(0);
    const tickBefore = migrated.tick;
    for (let t = 0; t < 10; t++) {
      migrated.tick += 1;
      tickCivRts(migrated, 0.25);
    }
    expect(migrated.tick).toBe(tickBefore + 10);
  });
});
