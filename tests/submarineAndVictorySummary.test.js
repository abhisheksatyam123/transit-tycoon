/**
 * Wave 24D regression suite:
 * - Submarine stealth & sonar/radar detection (updateSubmarineStealth, isUnitStealthedTo,
 *   civCombat targeting suppression & 45-tick post-attack reveal, drawCivUnitModel submarine 0.55 alpha)
 * - getCivScenarioObjectives (all 4 skirmish presets + standard mode) & getCivVictorySummary
 * - civRtsHud.js Objectives modal & Victory Summary modal (one-shot auto-open, dismiss persistence, New Skirmish)
 * - CIV_SFX_KINDS includes sonar_ping, victory_fanfare, diplomacy_chime (30 total)
 * - drawSonarSweep & drawTradeCaravanRoute (civBattleVfx.js) + civWorldLayer integration
 * - saveMigrate.js preservation/sanitization of Wave 24 fields
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { spawnCivUnit, placeCivBuilding, getCivFaction } from '../js/simulation/civUnits.js';
import { updateSubmarineStealth, isUnitStealthedTo } from '../js/simulation/civNaval.js';
import { tickCivCombat } from '../js/simulation/civCombat.js';
import {
  evaluateCivVictory,
  getCivScenarioObjectives,
  getCivVictorySummary,
} from '../js/simulation/civVictory.js';
import { applyCivSkirmishPreset } from '../js/simulation/civSkirmishPresets.js';
import { recordWarDamage, recordWarHeal, recordCityCapture } from '../js/simulation/civWarStats.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { CIV_SFX_KINDS, playCivSfx } from '../js/audio/civSfx.js';
import { drawCivUnitModel } from '../js/renderer/civUnitModels.js';
import { drawSonarSweep, drawTradeCaravanRoute } from '../js/renderer/models/civBattleVfx.js';
import { drawCivRtsWorld } from '../js/renderer/layers/civWorldLayer.js';
import { createCivRtsHud } from '../js/ui/windows/civRtsHud.js';

function createMockCtx() {
  let saveDepth = 0;
  let drawCalls = 0;
  let nanArgs = 0;
  const alphasSeen = [];
  let _alpha = 1;

  const checkFinite = (...args) => {
    for (let i = 0; i < args.length; i++) {
      if (typeof args[i] === 'number' && !Number.isFinite(args[i])) nanArgs++;
    }
  };

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineDashOffset: 0,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    get globalAlpha() { return _alpha; },
    set globalAlpha(v) {
      _alpha = v;
      alphasSeen.push(v);
    },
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

  return {
    ctx,
    reset() { saveDepth = 0; drawCalls = 0; nanArgs = 0; alphasSeen.length = 0; _alpha = 1; },
    getStats: () => ({ saveDepth, drawCalls, nanArgs, alphasSeen: alphasSeen.slice() }),
  };
}

function createInteractiveDomShim(mockCtx) {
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
    const listeners = new Map();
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
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      click() {
        const list = listeners.get('click') || [];
        for (const fn of list) fn({ target: el, currentTarget: el, preventDefault() {} });
      },
      setAttribute(k, v) { el[k] = v; },
      getAttribute(k) { return el[k] ?? null; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          if (!node || !Array.isArray(node.children)) return;
          for (const ch of node.children) {
            if (sel === '[data-action="new-skirmish"]' && ch.dataset?.action === 'new-skirmish') out.push(ch);
            else if (sel === '[data-preset-id]' && ch.dataset?.presetId) out.push(ch);
            else if (sel.startsWith('.') && String(ch.className || '').split(/\s+/).includes(sel.slice(1))) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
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
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  return { doc, body };
}

describe('Wave 24: Submarine Stealth, Objectives, Victory Summary, SFX, VFX & Persistence', () => {
  test('submarine stealth, sonar/radar detection, combat targeting suppression, 45-tick post-attack reveal, and 0.55 alpha rendering', () => {
    const game = Game.create({ seed: 2401, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    game.civSetDiplomacy(1, 2, 'war');
    state.tick = 100;

    // 1. Submerged submarine is stealthed to hostile faction without nearby sonar/radar
    const sub = spawnCivUnit(state, { factionId: 1, typeId: 'submarine', x: 20, y: 20 });
    const enemyShip = spawnCivUnit(state, { factionId: 2, typeId: 'battleship', x: 22, y: 20 });
    const subHpBefore = sub.hp;

    updateSubmarineStealth(state);
    expect(sub.isSubmerged).toBe(true);
    expect(isUnitStealthedTo(sub, 2, state)).toBe(true);
    expect(isUnitStealthedTo(sub, 1, state)).toBe(false);

    // 2. Hostile battleship cannot target stealthed sub; sub attacking reveals itself for 45 ticks
    enemyShip.targetUnitId = sub.id;
    sub.targetUnitId = enemyShip.id;
    tickCivCombat(state, 0.25);
    expect(sub.hp).toBe(subHpBefore); // battleship did not hit stealthed sub
    expect(sub.revealedUntilTick).toBe(state.tick + 45);
    expect(isUnitStealthedTo(sub, 2, state)).toBe(false);

    // 3. After 45 ticks, sub re-cloaks until a hostile destroyer (sonar) enters range
    state.tick += 50;
    updateSubmarineStealth(state);
    expect(isUnitStealthedTo(sub, 2, state)).toBe(true);

    const destroyer = spawnCivUnit(state, { factionId: 2, typeId: 'destroyer', x: 24, y: 20 });
    expect(destroyer).toBeTruthy();
    updateSubmarineStealth(state);
    expect(isUnitStealthedTo(sub, 2, state)).toBe(false);

    // 4. drawCivUnitModel renders stealthed submarine with 0.55 alpha and balanced save/restore
    const mock = createMockCtx();
    drawCivUnitModel(mock.ctx, { ...sub, isSubmerged: true, revealedUntilTick: 0 }, {
      typeId: 'submarine',
      era: 6,
      nightAlpha: 0,
      phase: 0.3,
      currentTick: state.tick,
    });
    const stats = mock.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.nanArgs).toBe(0);
    expect(stats.drawCalls).toBeGreaterThan(0);
    expect(stats.alphasSeen.some((a) => Math.abs(a - 0.55) < 0.02)).toBe(true);
  });

  test('getCivScenarioObjectives covers all 4 skirmish presets + standard mode, and getCivVictorySummary reports full match telemetry', () => {
    // 1. Standard mode objectives
    const gStd = Game.create({ seed: 2402, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const stdObjs = getCivScenarioObjectives(gStd.state, 1);
    expect(Array.isArray(stdObjs)).toBe(true);
    expect(stdObjs.length).toBeGreaterThanOrEqual(2);
    for (const o of stdObjs) {
      expect(typeof o.id).toBe('string');
      expect(typeof o.label).toBe('string');
      expect(typeof o.done).toBe('boolean');
      expect(typeof o.progressText).toBe('string');
    }

    // 2. All 4 skirmish presets produce tailored scenario objectives
    const presetIds = ['continental_divide', 'archipelago_straits', 'highland_crossroads', 'mass_war_arena'];
    for (const pid of presetIds) {
      const gp = Game.create({ seed: 2403, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
      const applied = applyCivSkirmishPreset(gp.state, pid);
      expect(applied.ok).toBe(true);
      const objs = getCivScenarioObjectives(gp.state, 1);
      expect(objs.length).toBeGreaterThanOrEqual(2);
      expect(objs.some((o) => o.id.startsWith('preset_'))).toBe(true);
    }

    // 3. getCivVictorySummary reports winner, duration, K/D, damage, heals, interceptions, captures & Wonder Points
    const gWin = Game.create({ seed: 2404, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const st = gWin.state;
    st.tick = 1234;
    placeCivBuilding(st, { factionId: 1, typeId: 'wonder_pyramids', x: 10, y: 10, completed: true });
    recordWarDamage(st, 1, 2, 420, true, 'infantry');
    recordWarHeal(st, 1, 85);
    recordCityCapture(st, 1);
    st.civRts.missiles = [{ id: 99, factionId: 2, intercepted: true }];

    // Trigger Wonder Victory directly for clean summary test
    st.civVictory = {
      winnerFactionId: 1,
      victoryType: 'wonder',
      tick: 1234,
      summary: 'Player won via Wonder Victory.',
    };
    evaluateCivVictory(st);

    const summary = getCivVictorySummary(st);
    expect(summary.over).toBe(true);
    expect(summary.winnerId).toBe(1);
    expect(typeof summary.winnerName).toBe('string');
    expect(summary.victoryType).toBe('wonder');
    expect(summary.durationTicks).toBe(1234);
    expect(summary.factions.length).toBeGreaterThanOrEqual(2);

    const f1Row = summary.factions.find((r) => r.factionId === 1);
    expect(f1Row.kills).toBe(1);
    expect(f1Row.damage).toBe(420);
    expect(f1Row.heals).toBe(85);
    expect(f1Row.captures).toBe(1);
    expect(f1Row.interceptions).toBeGreaterThanOrEqual(1);
    expect(f1Row.wonderPoints).toBeGreaterThanOrEqual(1);
  });

  test('civRtsHud Objectives & Victory Summary modals auto-open once on match end, persist dismiss, and wire New Skirmish button', () => {
    const mock = createMockCtx();
    const { doc, body } = createInteractiveDomShim(mock.ctx);
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    globalThis.document = doc;
    globalThis.window = {
      innerWidth: 1024,
      innerHeight: 768,
      addEventListener() {},
      removeEventListener() {},
    };

    const game = Game.create({ seed: 2405, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });

    try {
      const hud = createCivRtsHud({ game, renderer: { camera: {} }, container: body });

      // 1. Open Objectives modal
      hud.openObjectives();
      const objModal = body.querySelector('.civ-obj-modal');
      expect(objModal).toBeTruthy();
      expect(objModal.hidden).toBe(false);
      hud.closeObjectives();
      expect(objModal.hidden).toBe(true);

      // 2. Victory Summary one-shot auto-open on match end
      const sumModal = body.querySelector('.civ-summary-modal');
      expect(sumModal).toBeTruthy();
      expect(sumModal.hidden).toBe(true);

      game.state.civVictory = {
        winnerFactionId: 1,
        victoryType: 'conquest',
        tick: 500,
        summary: 'Conquest Victory achieved!',
      };
      hud.update();
      expect(sumModal.hidden).toBe(false);

      // 3. Dismiss persists across subsequent hud.update() calls
      hud.closeVictorySummary();
      expect(sumModal.hidden).toBe(true);
      hud.update();
      expect(sumModal.hidden).toBe(true);

      // 4. Re-open summary and click New Skirmish -> closes summary & opens Skirmish modal
      hud.openVictorySummary();
      const newSkirmishBtn = body.querySelector('[data-action="new-skirmish"]');
      expect(newSkirmishBtn).toBeTruthy();
      newSkirmishBtn.click();
      expect(sumModal.hidden).toBe(true);
      const skirmishCards = body.querySelectorAll('[data-preset-id]');
      expect(skirmishCards).toHaveLength(6);

      hud.destroy();
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
    }
  });

  test('CIV_SFX_KINDS includes sonar_ping, victory_fanfare, and diplomacy_chime (30 total) and plays headless', () => {
    expect(CIV_SFX_KINDS).toHaveLength(30);
    expect(CIV_SFX_KINDS.includes('sonar_ping')).toBe(true);
    expect(CIV_SFX_KINDS.includes('victory_fanfare')).toBe(true);
    expect(CIV_SFX_KINDS.includes('diplomacy_chime')).toBe(true);
    expect(() => {
      playCivSfx('sonar_ping');
      playCivSfx('victory_fanfare');
      playCivSfx('diplomacy_chime');
    }).not.toThrow();
  });

  test('drawSonarSweep & drawTradeCaravanRoute render with balanced save/restore and integrate into civWorldLayer', () => {
    const mock = createMockCtx();

    drawSonarSweep(mock.ctx, 200, 180, 48, 1.25);
    drawTradeCaravanRoute(mock.ctx, 120, 140, 340, 260, 2.5);
    let stats = mock.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.nanArgs).toBe(0);
    expect(stats.drawCalls).toBeGreaterThan(0);

    // civWorldLayer integration with destroyer (sonar) and active trade_cart route
    const game = Game.create({ seed: 2406, width: 32, height: 32, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const st = game.state;
    const m1 = placeCivBuilding(st, { factionId: 1, typeId: 'market', x: 10, y: 10, completed: true });
    const m2 = placeCivBuilding(st, { factionId: 1, typeId: 'market', x: 18, y: 14, completed: true });
    const tc = spawnCivUnit(st, { factionId: 1, typeId: 'trade_cart', x: 14, y: 12 });
    tc.tradeRoute = { fromId: m1.id, toId: m2.id, leg: 'outbound', goldEarned: 30 };
    spawnCivUnit(st, { factionId: 1, typeId: 'destroyer', x: 16, y: 12 });

    const cam = {
      zoom: 1,
      viewW: 4096,
      viewH: 4096,
      worldToScreen(wx, wy, wz = 0) {
        return { x: 1500 + wx * 0.5, y: 500 + wy * 0.5 - (Number(wz) || 0) * 8 };
      },
    };
    mock.reset();
    const { doc } = createInteractiveDomShim(mock.ctx);
    const prevDoc = globalThis.document;
    globalThis.document = doc;
    try {
      drawCivRtsWorld(mock.ctx, st, cam, { width: 4096, height: 4096 }, {});
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    }
    stats = mock.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.nanArgs).toBe(0);
    expect(stats.drawCalls).toBeGreaterThan(0);
  });

  test('saveMigrate preserves and sanitizes Wave 24 fields (activePreset, tradeRoute, submarine stealth, cooldowns, relationScore)', () => {
    const game = Game.create({ seed: 2407, width: 32, height: 32, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const st = game.state;
    const m1 = placeCivBuilding(st, { factionId: 1, typeId: 'market', x: 8, y: 8, completed: true });
    const m2 = placeCivBuilding(st, { factionId: 1, typeId: 'market', x: 14, y: 8, completed: true });
    const silo = placeCivBuilding(st, { factionId: 1, typeId: 'missile_silo', x: 10, y: 12, completed: true });
    silo.sabotagedUntilTick = 400;
    silo.productionStunTicks = 90;
    silo.missileCooldownUntilTick = 550;

    const sub = spawnCivUnit(st, { factionId: 1, typeId: 'submarine', x: 12, y: 12 });
    sub.isSubmerged = true;
    sub.revealedUntilTick = 220;

    const spy = spawnCivUnit(st, { factionId: 1, typeId: 'spy', x: 13, y: 12 });
    spy.spyCooldownUntilTick = 310;

    const carrier = spawnCivUnit(st, { factionId: 1, typeId: 'aircraft_carrier', x: 15, y: 12 });
    carrier.sortieCooldownUntilTick = 460;

    const cart = spawnCivUnit(st, { factionId: 1, typeId: 'trade_cart', x: 10, y: 8 });
    cart.tradeRoute = { fromId: m1.id, toId: m2.id, leg: 'outbound', goldEarned: 75 };

    st.civRts = st.civRts || {};
    st.civRts.activePreset = '  highland_crossroads  ';
    st.civDiplomacy = {
      '1:2': { factionA: 1, factionB: 2, state: 'neutral', relationScore: 250 },
      '1:3': { factionA: 1, factionB: 3, state: 'war', relationScore: -999 },
    };

    const migrated = migrate(JSON.parse(JSON.stringify(st)));
    expect(migrated.civRts.activePreset).toBe('highland_crossroads');
    expect(migrated.civDiplomacy['1:2'].relationScore).toBe(100);
    expect(migrated.civDiplomacy['1:3'].relationScore).toBe(-100);

    const mSilo = migrated.civBuildings.find((b) => b.id === silo.id);
    expect(mSilo.sabotagedUntilTick).toBe(400);
    expect(mSilo.productionStunTicks).toBe(90);
    expect(mSilo.missileCooldownUntilTick).toBe(550);

    const mSub = migrated.civUnits.find((u) => u.id === sub.id);
    expect(mSub.isSubmerged).toBe(true);
    expect(mSub.revealedUntilTick).toBe(220);

    const mSpy = migrated.civUnits.find((u) => u.id === spy.id);
    expect(mSpy.spyCooldownUntilTick).toBe(310);

    const mCarrier = migrated.civUnits.find((u) => u.id === carrier.id);
    expect(mCarrier.sortieCooldownUntilTick).toBe(460);

    const mCart = migrated.civUnits.find((u) => u.id === cart.id);
    expect(mCart.tradeRoute).toEqual({ fromId: m1.id, toId: m2.id, leg: 'outbound', goldEarned: 75 });
  });
});
