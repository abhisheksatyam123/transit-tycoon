import { test, expect, describe, beforeEach } from 'bun:test';
import {
  NEW_GAME_SETTING_KEYS, parseNewGameSettings, loadNewGameSettings, saveNewGameSetting, carryOverNewGameSettings,
  clearNewGameSettings,
} from '../js/ui/newGamePrefs.js';

describe('new-game settings carry-over (tt.newGameSettings)', () => {
  let store;
  beforeEach(() => {
    store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  });

  test('only settings marked newGame are remembered', () => {
    expect(NEW_GAME_SETTING_KEYS).toContain('largeHouses');
    expect(NEW_GAME_SETTING_KEYS).toContain('farmFields');
    expect(NEW_GAME_SETTING_KEYS).not.toContain('treeGrowth');
    expect(parseNewGameSettings('{"largeHouses":true,"treeGrowth":true,"aiCompanies":2,"farmFields":"yes"}'))
      .toEqual({ largeHouses: true, aiCompanies: 2 });
  });

  test('invalid JSON, arrays and null give nothing', () => {
    expect(parseNewGameSettings('{nope')).toEqual({});
    expect(parseNewGameSettings('[true]')).toEqual({});
    expect(parseNewGameSettings(null)).toEqual({});
    expect(parseNewGameSettings(undefined)).toEqual({});
  });

  test('save then load round-trips through localStorage', () => {
    expect(loadNewGameSettings()).toEqual({});
    saveNewGameSetting('largeHouses', true);
    saveNewGameSetting('farmFields', true);
    saveNewGameSetting('treeGrowth', true);
    expect(loadNewGameSettings()).toEqual({ largeHouses: true, farmFields: true });
    saveNewGameSetting('farmFields', false);
    expect(loadNewGameSettings()).toEqual({ largeHouses: true, farmFields: false });
  });

  test('clearing forgets remembered new-game settings', () => {
    saveNewGameSetting('largeHouses', true);
    saveNewGameSetting('aiCompanies', 2);
    expect(loadNewGameSettings()).toEqual({ largeHouses: true, aiCompanies: 2 });
    clearNewGameSettings();
    expect(loadNewGameSettings()).toEqual({});
  });

  test('unavailable storage never throws', () => {
    globalThis.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
    expect(loadNewGameSettings()).toEqual({});
    expect(() => saveNewGameSetting('largeHouses', true)).not.toThrow();
  });

  test('carry-over merges remembered settings; explicit dialog choices win', () => {
    const opts = { seed: 3, width: 96, settings: { farmFields: false } };
    const out = carryOverNewGameSettings(opts, { largeHouses: true, farmFields: true, aiCompanies: 2 });
    expect(out.settings).toEqual({ largeHouses: true, farmFields: false, aiCompanies: 2 });
    expect(out.seed).toBe(3);
    expect(opts.settings).toEqual({ farmFields: false }); // input not mutated
  });

  test('nothing remembered: options returned unchanged (defaults stay identical)', () => {
    const opts = { seed: 3, width: 96 };
    expect(carryOverNewGameSettings(opts, {})).toBe(opts);
    expect(carryOverNewGameSettings(opts, undefined)).toBe(opts);
    expect('settings' in carryOverNewGameSettings(opts, {})).toBe(false);
  });

  test('editor games are not changed', () => {
    const rem = { largeHouses: true };
    const e = { editor: true, width: 64 };
    expect(carryOverNewGameSettings(e, rem)).toBe(e);
    expect(carryOverNewGameSettings({ scenario: 'metropolis' }, rem).settings).toEqual({ largeHouses: true });
  });
});

describe('play style (newGamePrefs)', () => {
  test('defaults to city; city adds CITY_MODE_SETTINGS, classic adds nothing', async () => {
    const { loadPlayStyle, savePlayStyle, playStyleSettings, PLAY_STYLE_KEY } = await import('../js/ui/newGamePrefs.js');
    const { CITY_MODE_SETTINGS } = await import('../js/simulation/settings.js');
    const store = new Map();
    const prev = globalThis.localStorage;
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    try {
      expect(loadPlayStyle()).toBe('singularity'); // default play style is the Singularity campaign
      savePlayStyle('classic');
      expect(store.get(PLAY_STYLE_KEY)).toBe('classic');
      expect(loadPlayStyle()).toBe('classic');
      savePlayStyle('bogus');
      expect(loadPlayStyle()).toBe('classic');
      expect(playStyleSettings('classic')).toEqual({});
      const city = playStyleSettings('city');
      expect(city).toEqual({ ...CITY_MODE_SETTINGS });
      city.contracts = false; // a copy: the preset itself is not changed
      expect(CITY_MODE_SETTINGS.contracts).toBe(true);
    } finally {
      globalThis.localStorage = prev;
    }
  });

  test('realistic_republic is in PLAY_STYLES, round-trips through localStorage, and returns a fresh copy of REALISTIC_REPUBLIC_SETTINGS', async () => {
    const { PLAY_STYLES, loadPlayStyle, savePlayStyle, playStyleSettings, PLAY_STYLE_KEY } = await import('../js/ui/newGamePrefs.js');
    const { REALISTIC_REPUBLIC_SETTINGS } = await import('../js/simulation/settings.js');
    const store = new Map();
    const prev = globalThis.localStorage;
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    try {
      expect(PLAY_STYLES).toContain('realistic_republic');
      savePlayStyle('realistic_republic');
      expect(store.get(PLAY_STYLE_KEY)).toBe('realistic_republic');
      expect(loadPlayStyle()).toBe('realistic_republic');
      const preset = playStyleSettings('realistic_republic');
      expect(preset).toEqual({ ...REALISTIC_REPUBLIC_SETTINGS });
      preset.realisticConstruction = false;
      expect(REALISTIC_REPUBLIC_SETTINGS.realisticConstruction).toBe(true);
    } finally {
      globalThis.localStorage = prev;
    }
  });

  test('Republic and Realistic Republic boot with dual-bloc East & West border Customs Houses while Classic stays untouched', async () => {
    const { Game } = await import('../js/simulation/game.js');
    const { playStyleSettings } = await import('../js/ui/newGamePrefs.js');
    const { getSetting } = await import('../js/simulation/settings.js');

    for (const style of ['republic', 'realistic_republic']) {
      const g = Game.create({ seed: 7, width: 64, height: 64, townCount: 2, industryCount: 2, settings: playStyleSettings(style) });
      const customs = (g.state.cityBuildings || []).filter((b) => b && b.buildingId === 'customs_house');
      expect(customs.length).toBe(2);
      const blocs = customs.map((b) => b.customsBloc).sort();
      expect(blocs).toEqual(['east', 'west']);
      for (const b of customs) {
        expect(b.stage).toBe(3);
        expect(b.isBorder).toBe(true);
      }
      if (style === 'realistic_republic') {
        expect(getSetting(g.state, 'realisticConstruction')).toBe(true);
        expect(getSetting(g.state, 'noInstantConstruction')).toBe(true);
      }
    }

    const classic = Game.create({ seed: 7, width: 64, height: 64, townCount: 2, industryCount: 2 });
    expect(classic.state.cityBuildings).toBeUndefined();
  });
});
