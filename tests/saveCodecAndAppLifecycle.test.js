import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { serializeState, serializeStateAsync, parseState, SAVE_REVISION, MIGRATIONS } from '../js/simulation/save.js';
import { fastPlainTileJson, packTilesSteps, unpackTiles } from '../js/simulation/saveCodec.js';
import { App } from '../js/ui/app.js';
import { syncBuilderDock } from '../js/ui/builderDock.js';
import { AutosaveController } from '../js/ui/autosaveController.js';

function drainGen(gen) {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

function makeFakeRenderer() {
  return {
    camera: { x: 0, y: 0, zoom: 1, centerOn() {}, clamp() {} },
    overlay: { selection: null, catchment: null, selectedVehicleId: null, preview: null, hover: null },
    setGame() {},
    addFloatingText() {},
    invalidateGround() {},
    tileCenterScreen(x, y) { return { x, y }; },
  };
}

function makeFakeDomContainer() {
  const children = [];
  return {
    children,
    appendChild(el) { children.push(el); return el; },
    removeChild(el) {
      const i = children.indexOf(el);
      if (i >= 0) children.splice(i, 1);
      return el;
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener() {},
    removeEventListener() {},
  };
}

describe('saveCodec fast-path tile packer & save facade', () => {
  test('save.js preserves public exports', () => {
    expect(typeof serializeState).toBe('function');
    expect(typeof serializeStateAsync).toBe('function');
    expect(typeof parseState).toBe('function');
    expect(typeof SAVE_REVISION).toBe('number');
    expect(Array.isArray(MIGRATIONS)).toBe(true);
  });

  test('fastPlainTileJson matches JSON.stringify byte-for-byte on standard plain tiles', () => {
    const samples = [
      { terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: null },
      { terrain: 'water', height: 0, rail: 0, road: 0, building: null, owner: null },
      { terrain: 'forest', height: 3, rail: 5, road: 2, building: null, owner: 1 },
      { terrain: 'desert', height: 1, rail: 0, road: 15, building: null, owner: 'player' },
      { terrain: 'custom_biome', height: 4, rail: 0, road: 0, building: null, owner: 0 },
    ];
    for (const tile of samples) {
      const fast = fastPlainTileJson(tile);
      expect(fast).not.toBeNull();
      expect(fast).toBe(JSON.stringify(tile));
    }
  });

  test('fastPlainTileJson returns null for non-standard tiles (falls back to JSON.stringify)', () => {
    // non-null building
    expect(fastPlainTileJson({ terrain: 'grass', height: 0, rail: 0, road: 0, building: { type: 'house' }, owner: null })).toBeNull();
    // extra key
    expect(fastPlainTileJson({ terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: null, zone: 'res' })).toBeNull();
    // wrong key order
    expect(fastPlainTileJson({ height: 0, terrain: 'grass', rail: 0, road: 0, building: null, owner: null })).toBeNull();
    // missing key
    expect(fastPlainTileJson({ terrain: 'grass', height: 0, rail: 0, road: 0, building: null })).toBeNull();
    // string needing JSON escaping
    expect(fastPlainTileJson({ terrain: 'gra"ss', height: 0, rail: 0, road: 0, building: null, owner: null })).toBeNull();
    expect(fastPlainTileJson({ terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: 'a\\b' })).toBeNull();
    // non-finite number
    expect(fastPlainTileJson({ terrain: 'grass', height: NaN, rail: 0, road: 0, building: null, owner: null })).toBeNull();
  });

  test('packTilesSteps produces byte-identical tiles-rle-v1 output and round-trips mixed tiles', () => {
    const tiles = [
      { terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: null },
      { terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: null },
      { terrain: 'water', height: 0, rail: 0, road: 0, building: null, owner: null },
      { terrain: 'grass', height: 1, rail: 0, road: 3, building: null, owner: null, zone: 'res' },
      { height: 2, terrain: 'rock', rail: 0, road: 0, building: null, owner: null },
      { terrain: 'grass', height: 0, rail: 0, road: 0, building: { type: 'depot', depotId: 1 }, owner: 0 },
    ];
    const packed = drainGen(packTilesSteps(tiles));
    expect(packed.format).toBe('tiles-rle-v1');
    expect(packed.n).toBe(tiles.length);

    // Every signature must be byte-identical to JSON.stringify of the original tile
    const expectedSigs = [];
    for (const t of tiles) {
      const s = JSON.stringify(t);
      if (!expectedSigs.includes(s)) expectedSigs.push(s);
    }
    expect(packed.sigs).toEqual(expectedSigs);

    const unpacked = unpackTiles(packed);
    expect(unpacked).toEqual(tiles);
    // No shared mutable references
    expect(unpacked[0]).not.toBe(unpacked[1]);
  });

  test('serializeState / serializeStateAsync / parseState packed roundtrip is byte-identical', async () => {
    const game = Game.create({ seed: 4242, width: 32, height: 32, townCount: 2, industryCount: 2 });
    const syncPacked = serializeState(game.state, { pack: true });
    const asyncPacked = await serializeStateAsync(game.state, undefined, undefined, { pack: true });
    expect(asyncPacked).toBe(syncPacked);

    const parsedJson = JSON.parse(syncPacked);
    expect(parsedJson.map.tiles.format).toBe('tiles-rle-v1');

    const restored = parseState(syncPacked);
    expect(restored.map.tiles.length).toBe(game.state.map.tiles.length);
    expect(restored.map.tiles[0]).toEqual(game.state.map.tiles[0]);
    expect(serializeState(restored, { pack: true })).toBe(syncPacked);
  });
});

describe('App lifecycle (onGameChanged, onSpeedChanged, destroy, builderDock)', () => {
  test('onGameChanged, onSpeedChanged and destroy() work and unsubscribe cleanly', () => {
    const game1 = Game.create({ seed: 101, width: 24, height: 24, townCount: 1, industryCount: 1 });
    const game2 = Game.create({ seed: 202, width: 24, height: 24, townCount: 1, industryCount: 1 });
    const fakeWin = /** @type {any} */ ({});
    const prevWindow = globalThis.window;
    globalThis.window = fakeWin;

    try {
      const app = new App({
        game: game1,
        renderer: /** @type {any} */ (makeFakeRenderer()),
        minimap: { lastBase: 0 },
        windowsEl: /** @type {any} */ (makeFakeDomContainer()),
        toastsEl: /** @type {any} */ (makeFakeDomContainer()),
        GameClass: Game,
      });

      expect(fakeWin.__app).toBe(app);

      const gameChanges = [];
      const unsubGame = app.onGameChanged((next, prev) => gameChanges.push([next.state.seed, prev.state.seed]));

      const speedChanges = [];
      const unsubSpeed = app.onSpeedChanged((s) => speedChanges.push(s));

      app.setSpeed(2);
      app.setSpeed(0);
      expect(speedChanges).toEqual([2, 0]);

      unsubSpeed();
      app.setSpeed(1);
      expect(speedChanges).toEqual([2, 0]);

      app.setGame(game2);
      expect(gameChanges).toEqual([[202, 101]]);

      unsubGame();
      app.setGame(game1);
      expect(gameChanges).toEqual([[202, 101]]);

      let toolCancelled = false;
      app.tool = /** @type {any} */ ({ id: 'dummy', cancel() { toolCancelled = true; } });

      let closedAll = false;
      app.wm.closeAll = () => { closedAll = true; };

      expect(app.subs.length).toBeGreaterThan(0);
      app.destroy();

      expect(toolCancelled).toBe(true);
      expect(app.tool).toBeNull();
      expect(app.subs.length).toBe(0);
      expect(closedAll).toBe(true);
      expect(fakeWin.__app).toBeUndefined();

      // Re-calling destroy is idempotent and does not clobber another owner's window.__app
      const other = {};
      fakeWin.__app = other;
      app.destroy();
      expect(fakeWin.__app).toBe(other);
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    }
  });

  test('syncBuilderDock catches rejected async open() promises safely', async () => {
    const fakeApp = {
      tool: { id: 'road' },
      wm: { windows: new Map(), isOpen: () => false, close() {}, anchorWindow() {}, focus() {} },
      open() { return Promise.reject(new Error('lazy load failed')); },
    };
    expect(() => syncBuilderDock(fakeApp, 'road')).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
  });
});

describe('AutosaveController lifecycle', () => {
  test('monthly autosave, pause Continue-slot save, visibilitychange, beforeunload, realtime, and dispose()', async () => {
    const speedListeners = new Set();
    const toasts = [];
    const fakeApp = {
      game: { state: { editor: false, settings: { autosaveInterval: '1min' } } },
      isMultiplayerGuest: () => false,
      toast: (msg, kind) => toasts.push({ msg, kind }),
      onSpeedChanged(fn) {
        speedListeners.add(fn);
        return () => speedListeners.delete(fn);
      },
    };

    const docTarget = new EventTarget();
    Object.defineProperty(docTarget, 'hidden', { value: true, configurable: true });
    const winTarget = new EventTarget();

    const asyncCalls = [];
    const syncCalls = [];
    const idleQueue = [];
    let nowMs = 1_000_000;
    let nextAsyncResult = { ok: true };

    const ctrl = new AutosaveController(fakeApp, {
      saveToSlotAsync: (slot, game, stats) => {
        asyncCalls.push(slot);
        if (stats) stats.maxSliceMs = 4;
        return Promise.resolve(nextAsyncResult);
      },
      saveToSlot: (slot) => { syncCalls.push(slot); },
      slotMeta: () => null,
      autosaveSlotLocked: () => false,
      loadAutosavePrefs: () => ({ interval: 1 }),
      getSetting: (st, k) => st?.settings?.[k],
      modalOpen: () => false,
      whenIdle: (fn) => idleQueue.push(fn),
      now: () => nowMs,
      doc: docTarget,
      win: winTarget,
    });

    // 1. Monthly autosave schedules idle rotating-ring save
    ctrl.onMonth();
    expect(ctrl.dirty).toBe(true);
    expect(idleQueue.length).toBe(1);
    idleQueue.shift()();
    await Promise.resolve();
    await Promise.resolve();
    expect(asyncCalls).toEqual(['auto-1']);
    expect(ctrl.autosaveBusy).toBe(false);

    // 2. Quota failure warns once
    nextAsyncResult = { ok: false, quota: true };
    ctrl.autosave();
    await Promise.resolve();
    await Promise.resolve();
    expect(toasts.length).toBe(1);
    ctrl.autosave();
    await Promise.resolve();
    await Promise.resolve();
    expect(toasts.length).toBe(1); // warned only once
    nextAsyncResult = { ok: true };

    // 3. Speed change to 0 triggers idle Continue-slot save
    for (const fn of speedListeners) fn(0);
    expect(idleQueue.length).toBe(1);
    idleQueue.shift()();
    await Promise.resolve();
    await Promise.resolve();
    expect(asyncCalls[asyncCalls.length - 1]).toBe('autosave');
    expect(ctrl.dirty).toBe(false);

    // 4. visibilitychange when hidden + dirty triggers saveContinue
    ctrl.dirty = true;
    docTarget.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    await Promise.resolve();
    expect(asyncCalls[asyncCalls.length - 1]).toBe('autosave');
    expect(ctrl.dirty).toBe(false);

    // 5. beforeunload triggers synchronous saveToSlot('autosave')
    winTarget.dispatchEvent(new Event('beforeunload'));
    expect(syncCalls).toEqual(['autosave']);

    // 6. checkRealtime triggers once 1min (60000ms) has elapsed
    const beforeRt = asyncCalls.length;
    ctrl.checkRealtime(nowMs + 59_999);
    expect(asyncCalls.length).toBe(beforeRt);
    ctrl.checkRealtime(nowMs + 60_000);
    await Promise.resolve();
    await Promise.resolve();
    expect(asyncCalls.length).toBe(beforeRt + 1);
    expect(asyncCalls[asyncCalls.length - 1]).toBe('autosave');

    // 7. dispose() removes listeners and prevents future saves
    ctrl.dirty = true;
    ctrl.dispose();
    expect(speedListeners.size).toBe(0);
    const countAfterDispose = asyncCalls.length;
    docTarget.dispatchEvent(new Event('visibilitychange'));
    winTarget.dispatchEvent(new Event('beforeunload'));
    ctrl.onMonth();
    ctrl.checkRealtime(nowMs + 1_000_000);
    expect(asyncCalls.length).toBe(countAfterDispose);
    expect(syncCalls.length).toBe(1);
  });
});
