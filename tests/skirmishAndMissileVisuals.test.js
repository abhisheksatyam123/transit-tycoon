/**
 * Wave 23D regression suite:
 * - drawStrategicMissile (civBattleVfx.js): balanced save/restore, viewport culling, intercepted skip,
 *   and civWorldLayer integration
 * - civRivalAi.js AI missile_silo Wonder-priority launch & aircraft_carrier sortie launch
 * - applyCivSkirmishPreset & civLoadSkirmishPreset across all 4 presets (continental_divide,
 *   archipelago_straits, highland_crossroads with Layer 2 splineNet road spine, mass_war_arena with 500v500)
 *   + unknown preset rejection
 * - civRtsHud.js Skirmish modal rendering and civLoadSkirmishPreset dispatch
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { spawnCivUnit, placeCivBuilding, getCivFaction } from '../js/simulation/civUnits.js';
import { tickCivRivalAi } from '../js/simulation/civRivalAi.js';
import {
  CIV_SKIRMISH_PRESETS,
  applyCivSkirmishPreset,
} from '../js/simulation/civSkirmishPresets.js';
import { drawStrategicMissile } from '../js/renderer/models/civBattleVfx.js';
import { drawCivRtsWorld } from '../js/renderer/layers/civWorldLayer.js';
import { createCivRtsHud } from '../js/ui/windows/civRtsHud.js';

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

  return {
    ctx,
    reset() { saveDepth = 0; drawCalls = 0; nanArgs = 0; },
    getStats: () => ({ saveDepth, drawCalls, nanArgs }),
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
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          if (!node || !Array.isArray(node.children)) return;
          for (const ch of node.children) {
            if (sel === '[data-preset-id]' && ch.dataset?.presetId) out.push(ch);
            else if (sel.startsWith('[data-launch-preset="') && ch.dataset?.launchPreset === sel.slice(21, -2)) out.push(ch);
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

describe('Wave 23: Strategic Missile Visuals, AI Ops & Skirmish Presets', () => {
  test('drawStrategicMissile renders cleanly with balanced save/restore, culls off-screen, skips intercepted, and integrates with civWorldLayer', () => {
    const mock = createMockCtx();
    const cam = {
      zoom: 1,
      viewW: 1280,
      viewH: 720,
      worldToScreen(wx, wy, wz = 0) {
        return { x: 640 + wx * 0.5, y: 360 + wy * 0.5 - (Number(wz) || 0) * 8 };
      },
    };
    const missile = {
      id: 1,
      factionId: 1,
      startX: 10,
      startY: 10,
      x: 15,
      y: 12,
      targetX: 20,
      targetY: 15,
      splashRadius: 3.6,
      progress: 0.5,
      intercepted: false,
    };

    // 1. Active in-view missile
    drawStrategicMissile(mock.ctx, missile, cam, 64, { tick: 120 });
    let stats = mock.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.nanArgs).toBe(0);
    expect(stats.drawCalls).toBeGreaterThan(0);

    // 2. Intercepted missile is skipped
    mock.reset();
    drawStrategicMissile(mock.ctx, { ...missile, intercepted: true }, cam, 64, { tick: 120 });
    stats = mock.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.drawCalls).toBe(0);

    // 3. Viewport-culled off-screen missile is skipped
    mock.reset();
    const offCam = {
      zoom: 1,
      viewW: 400,
      viewH: 300,
      worldToScreen() { return { x: 9000, y: 9000 }; },
    };
    drawStrategicMissile(mock.ctx, missile, offCam, 64, { tick: 120 });
    stats = mock.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.drawCalls).toBe(0);

    // 4. civWorldLayer integration renders active missiles in state.civRts.missiles
    const game = Game.create({ seed: 2301, width: 32, height: 32, settings: { ...CIV_RTS_MODE_SETTINGS } });
    if (!game.state.civRts) game.state.civRts = {};
    game.state.civRts.missiles = [missile];
    mock.reset();
    const prevDoc = globalThis.document;
    const { doc } = createInteractiveDomShim(mock.ctx);
    globalThis.document = doc;
    try {
      drawCivRtsWorld(mock.ctx, game.state, { ...cam, viewW: 4096, viewH: 4096 }, { width: 4096, height: 4096 }, {});
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    }
    stats = mock.getStats();
    expect(stats.saveDepth).toBe(0);
    expect(stats.nanArgs).toBe(0);
    expect(stats.drawCalls).toBeGreaterThan(0);
  });

  test('civRivalAi launches missile_silo strikes prioritizing Wonders and launches aircraft_carrier air sorties', () => {
    const game = Game.create({ seed: 2302, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    const rival = getCivFaction(state, 2);
    rival.stockpile.gold = 600;
    rival.stockpile.iron = 400;
    game.civSetDiplomacy(1, 2, 'war');

    // Rival silo + carrier
    placeCivBuilding(state, { factionId: 2, typeId: 'missile_silo', x: 40, y: 40, completed: true });
    const rivalCarrier = spawnCivUnit(state, { factionId: 2, typeId: 'aircraft_carrier', x: 35, y: 35 });

    // Player targets: Civic Center (priority 3) + Wonder Pyramids (priority 4)
    placeCivBuilding(state, { factionId: 1, typeId: 'civic_center', x: 10, y: 10, completed: true });
    const playerWonder = placeCivBuilding(state, { factionId: 1, typeId: 'wonder_pyramids', x: 18, y: 14, completed: true });

    state.tick = 20;
    tickCivRivalAi(state);

    // 1. Silo launched missile targeting Wonder center
    expect(Array.isArray(state.civRts.missiles)).toBe(true);
    expect(state.civRts.missiles.length).toBeGreaterThanOrEqual(1);
    const launched = state.civRts.missiles[0];
    expect(launched.factionId).toBe(2);
    const expectedWx = playerWonder.x + (playerWonder.w || 2) * 0.5;
    const expectedWy = playerWonder.y + (playerWonder.h || 2) * 0.5;
    expect(launched.targetX).toBe(expectedWx);
    expect(launched.targetY).toBe(expectedWy);

    // 2. Carrier launched air sortie units
    const sorties = state.civUnits.filter((u) => u && u.carrierId === rivalCarrier.id);
    expect(sorties.length).toBeGreaterThanOrEqual(1);
  });

  test('applyCivSkirmishPreset and civLoadSkirmishPreset initialize all 4 presets and reject unknown presets', () => {
    expect(CIV_SKIRMISH_PRESETS).toHaveLength(6);

    // 1. continental_divide: central water channel + shipyards + transport_ships
    const g1 = Game.create({ seed: 2303, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const r1 = g1.civLoadSkirmishPreset({ presetId: 'continental_divide' });
    expect(r1.ok).toBe(true);
    expect(r1.presetId).toBe('continental_divide');
    expect(g1.state.civRts.activeSkirmishPreset).toBe('continental_divide');
    const midTile = g1.state.map.tiles[32 * 64 + 32];
    expect(midTile.terrain).toBe('water');
    expect(g1.state.civUnits.some((u) => u.typeId === 'transport_ship')).toBe(true);

    // 2. archipelago_straits: island water map + naval assets
    const g2 = Game.create({ seed: 2304, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const r2 = applyCivSkirmishPreset(g2.state, 'archipelago_straits');
    expect(r2.ok).toBe(true);
    expect(r2.presetId).toBe('archipelago_straits');
    expect(g2.state.map.tiles[0].terrain).toBe('water');
    expect(g2.state.civFactions.length).toBeGreaterThanOrEqual(2);

    // 3. highland_crossroads: Layer 2 splineNet road spine
    const g3 = Game.create({ seed: 2305, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const r3 = applyCivSkirmishPreset(g3.state, 'highland_crossroads');
    expect(r3.ok).toBe(true);
    expect(r3.presetId).toBe('highland_crossroads');
    expect(g3.state.splineNet).toBeTruthy();
    expect(g3.state.splineNet.segments.length).toBeGreaterThan(0);

    // 4. mass_war_arena: 500 vs 500 armies (1,000 units)
    const g4 = Game.create({ seed: 2306, width: 96, height: 96, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const r4 = applyCivSkirmishPreset(g4.state, 'mass_war_arena');
    expect(r4.ok).toBe(true);
    expect(r4.totalUnits).toBe(1000);

    // 5. Unknown preset rejection
    const bad = g4.civLoadSkirmishPreset({ presetId: 'non_existent_preset' });
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBe('unknown_preset');
  });

  test('civRtsHud renders Skirmish modal with all 4 presets and dispatches civLoadSkirmishPreset on launch click', () => {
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

    const dispatched = [];
    const game = Game.create({ seed: 2307, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    game.dispatch = (cmd, payload) => {
      dispatched.push({ cmd, payload });
      if (cmd === 'civLoadSkirmishPreset') {
        return game.civLoadSkirmishPreset(payload);
      }
      return { ok: true };
    };

    try {
      const hud = createCivRtsHud({ game, renderer: { camera: {} }, container: body });
      hud.openSkirmish();

      const cards = body.querySelectorAll('[data-preset-id]');
      expect(cards).toHaveLength(6);

      const launchBtn = body.querySelector('[data-launch-preset="highland_crossroads"]');
      expect(launchBtn).toBeTruthy();
      launchBtn.click();

      expect(dispatched.length).toBe(1);
      expect(dispatched[0].cmd).toBe('civLoadSkirmishPreset');
      expect(dispatched[0].payload.presetId).toBe('highland_crossroads');
      expect(game.state.civRts.activeSkirmishPreset).toBe('highland_crossroads');

      hud.destroy();
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
    }
  });
});
