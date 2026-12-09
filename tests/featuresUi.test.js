/**
 * UI visibility of switched-off project features (js/config/features.js, js/ui/featureUi.js).
 * The suite preloads every flag ON (tests/setup/allFeatures.js); each test here switches flags off and
 * restores all of them to on afterwards.
 */
import { test, expect, describe, beforeAll, afterEach } from 'bun:test';
import { currentFeatures, setFeatures, DEFAULT_FEATURES } from '../js/config/features.js';
import { featureItemShown } from '../js/ui/featureUi.js';
import { TOOL_BUTTONS, TOOL_GROUPS, TOP_TOOLS, toolShownForSettings } from '../js/ui/toolbar.js';
import { MINIMAP_LENSES, visibleMinimapLenses } from '../js/ui/minimapLenses.js';
import { collectCommandPaletteItems } from '../js/ui/commandPalette.js';
import { HOTKEY_ACTIONS, defaultKeys, shortcutTable } from '../js/ui/hotkeys.js';
import { SETTING_META, settingShown } from '../js/ui/settingsGroups.js';
import { CONSTRUCTION_HUB_TABS } from '../js/ui/windows/constructionManager.js';

const ALL_ON = Object.fromEntries(Object.keys(DEFAULT_FEATURES).map((k) => [k, true]));
const ALL_OFF = Object.fromEntries(Object.keys(DEFAULT_FEATURES).map((k) => [k, false]));

/** Ids owned by each switched-off feature, across toolbar, hotkeys, lenses, settings and construction hub. */
const TRAM_IDS = ['tram', 'tramStop', 'tramCurveCap', 'tramQueue'];
const METRO_IDS = ['metro', 'win:metro', 'toggle:metroOverlay', 'metroOverlay', 'lens:metro'];
const CAR_IDS = []; // private-car items were removed with the private-car simulation
const CAR_SETTINGS = []; // private-car settings were removed

let saved;
beforeAll(() => { saved = currentFeatures(); });
afterEach(() => setFeatures(saved));

describe('featureItemShown', () => {
  test('tram and metro items are hidden while their flag is off', () => {
    setFeatures(ALL_OFF);
    for (const id of [...TRAM_IDS, ...METRO_IDS, ...CAR_IDS]) expect(featureItemShown(id)).toBe(false);
  });

  test('the same items come back when the flags are on again', () => {
    setFeatures(ALL_OFF);
    setFeatures(ALL_ON);
    for (const id of [...TRAM_IDS, ...METRO_IDS, ...CAR_IDS]) expect(featureItemShown(id)).toBe(true);
  });

  test('ungated items and undefined ids are always shown', () => {
    setFeatures(ALL_OFF);
    for (const id of ['rail', 'road', 'busStop', 'win:vehicles', undefined]) expect(featureItemShown(id)).toBe(true);
  });

  test('each flag only hides its own items', () => {
    setFeatures({ ...ALL_ON, trams: false });
    for (const id of TRAM_IDS) expect(featureItemShown(id)).toBe(false);
    for (const id of [...METRO_IDS, ...CAR_IDS]) expect(featureItemShown(id)).toBe(true);
  });
});

describe('toolbar', () => {
  test('tram tools are not shown when trams are off, and TOP_TOOLS / flyout groups drop them', () => {
    setFeatures(ALL_OFF);
    expect(toolShownForSettings(undefined, 'tramStop')).toBe(false);
    expect(toolShownForSettings(undefined, 'tram')).toBe(false);
    expect(toolShownForSettings(undefined, 'busStop')).toBe(true);
    const visibleTop = TOP_TOOLS.filter(featureItemShown);
    expect(visibleTop).not.toContain('tramStop');
    const visibleGroupItems = TOOL_GROUPS.flatMap((g) => g[3].filter(featureItemShown));
    expect(visibleGroupItems).not.toContain('tram');
    expect(visibleGroupItems).not.toContain('win:metro');
    expect(visibleGroupItems).not.toContain('toggle:metroOverlay');
    expect(visibleGroupItems).toContain('oneWay');
  });

  test('with every flag on the tram and metro toolbar items are listed again', () => {
    setFeatures(ALL_ON);
    expect(toolShownForSettings(undefined, 'tramStop')).toBe(true);
    expect(TOP_TOOLS).not.toContain('tramStop'); // mode tools live in their group
    const road = TOOL_GROUPS.find((g) => g[0] === 'road')[3].filter(featureItemShown);
    expect(road).toContain('tramStop');
    expect(road).toContain('tram');
    expect(TOOL_GROUPS.flatMap((g) => g[3])).toContain('win:metro');
    expect(TOOL_BUTTONS.some((b) => b[0] === 'tram')).toBe(true);
  });
});

describe('minimap lenses', () => {
  test('the metro lens is removed from the lens bar while off', () => {
    setFeatures(ALL_OFF);
    expect(visibleMinimapLenses()).toEqual(['default', 'zones', 'environment', 'utility']);
    expect(MINIMAP_LENSES).toContain('metro'); // the constant is untouched; only the UI list is filtered
  });

  test('all lenses are listed when the flags are on', () => {
    setFeatures(ALL_ON);
    expect(visibleMinimapLenses()).toEqual(MINIMAP_LENSES);
  });

  test('command palette has no lens entries for hidden lenses', () => {
    setFeatures(ALL_OFF);
    const ids = collectCommandPaletteItems({ minimap: { lens: 'default' } }).map((it) => it.id);
    expect(ids).not.toContain('lens:metro');
    expect(ids).not.toContain('lens:traffic');
    expect(ids).toContain('lens:default');
    expect(ids).toContain('lens:zones');
    setFeatures(ALL_ON);
    const on = collectCommandPaletteItems({ minimap: { lens: 'default' } }).map((it) => it.id);
    expect(on).toContain('lens:metro');
  });
});

describe('hotkeys', () => {
  const handlers = Object.fromEntries(HOTKEY_ACTIONS.map((a) => [a.id, () => {}]));

  test('metro window and metro overlay keys are not dispatched while off', () => {
    setFeatures(ALL_OFF);
    const table = shortcutTable(defaultKeys(), handlers);
    expect(table.u).toBeUndefined(); // win:metro
    expect(table.j).toBeUndefined(); // metroOverlay
    expect(table.p).toBeDefined(); // win:map still bound
  });

  test('metro keys are dispatched again when the flags are on', () => {
    setFeatures(ALL_ON);
    const table = shortcutTable(defaultKeys(), handlers);
    expect(table.u).toBeDefined();
    expect(table.j).toBeDefined();
  });
});

describe('settings rows', () => {
  test('tram settings rows are hidden while their flag is off', () => {
    setFeatures(ALL_OFF);
    for (const k of [...CAR_SETTINGS, 'tramCurveCap', 'tramQueue']) expect(settingShown(k)).toBe(false);
    expect(settingShown('customs')).toBe(true);
    const shown = SETTING_META.filter((m) => settingShown(m.key)).map((m) => m.key);
    expect(shown).not.toContain('townTraffic');
    expect(shown).not.toContain('tramQueue');
  });

  test('every setting row is listed when the flags are on', () => {
    setFeatures(ALL_ON);
    for (const m of SETTING_META) expect(settingShown(m.key)).toBe(true);
  });
});

describe('construction hub', () => {
  test('tram track and tram stop tools are dropped from the hub tools while trams are off', () => {
    const toolIds = CONSTRUCTION_HUB_TABS.flatMap((t) => (t.tools || []).map((x) => x.id));
    expect(toolIds).toContain('tram');
    expect(toolIds).toContain('tramStop');
    setFeatures(ALL_OFF);
    const shown = toolIds.filter(featureItemShown);
    expect(shown).not.toContain('tram');
    expect(shown).not.toContain('tramStop');
    expect(shown).toContain('busStop');
  });
});
