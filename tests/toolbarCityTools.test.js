/**
 * Toolbar city & traffic tools: verifies every plain tool id in TOOL_GROUPS has a matching
 * TOOL_BUTTONS entry (so createToolbar does not silently filter it out) and is registered.
 */
import { describe, expect, test } from 'bun:test';
import { TOOL_BUTTONS, TOOL_GROUPS, SHOT_ITEMS } from '../js/ui/toolbar.js';
import { createTools } from '../js/ui/tools/index.js';
import { flatGame } from './helpers.js';

describe('toolbar TOOL_GROUPS vs TOOL_BUTTONS', () => {
  const buttonIds = new Set(TOOL_BUTTONS.map((b) => b[0]));

  test('every plain tool id in TOOL_GROUPS has an entry in TOOL_BUTTONS', () => {
    const missing = [];
    for (const [gid, , , members] of TOOL_GROUPS) {
      for (const m of members) {
        if (m.startsWith('win:') || m.startsWith('toggle:') || SHOT_ITEMS[m]) continue;
        if (!buttonIds.has(m)) missing.push(`${gid}:${m}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test('zone and cityBuilding are present in Landscape group and TOOL_BUTTONS', () => {
    const landscape = TOOL_GROUPS.find((g) => g[0] === 'landscape');
    expect(landscape).toBeDefined();
    expect(landscape[3]).toContain('zone');
    expect(landscape[3]).toContain('cityBuilding');
    expect(buttonIds.has('zone')).toBe(true);
    expect(buttonIds.has('cityBuilding')).toBe(true);
  });

  test('Road+ traffic tools are present in Road+ group and TOOL_BUTTONS', () => {
    const road = TOOL_GROUPS.find((g) => g[0] === 'road');
    expect(road).toBeDefined();
    const trafficTools = [
      'highway', 'addLane', 'removeLane', 'roundaboutMini', 'roundabout',
      'roundaboutGrand', 'interchange', 'cloverleaf', 'trumpet',
      'trafficLights', 'junctionInspector',
    ];
    for (const id of trafficTools) {
      expect(road[3]).toContain(id);
      expect(buttonIds.has(id)).toBe(true);
    }
  });

  test('every TOOL_BUTTONS entry is well-formed, unique, and registered in createTools()', () => {
    const dummyApp = { game: flatGame(), renderer: { overlay: {} }, ui: {}, setTool() {}, exec(fn) { return fn; } };
    const registered = createTools(dummyApp);
    const seen = new Set();
    for (const entry of TOOL_BUTTONS) {
      expect(Array.isArray(entry)).toBe(true);
      expect(entry.length).toBe(4);
      const [id, label, iconName, shortcut] = entry;
      expect(typeof id).toBe('string');
      expect(id.length).toBeGreaterThan(0);
      expect(seen.has(id)).toBe(false);
      seen.add(id);
      expect(typeof label).toBe('string');
      expect(label.length).toBeGreaterThan(0);
      expect(typeof iconName).toBe('string');
      expect(iconName.length).toBeGreaterThan(0);
      expect(typeof shortcut).toBe('string');
      expect(registered[id]).toBeDefined();
    }
  });
});
