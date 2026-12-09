/**
 * Toolbar regroup: every rail / road / water / air tool sits behind its mode's single group icon;
 * only cross-mode tools (demolish, query) stay as top-level buttons. Flyout sections flatten to the group.
 */
import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { TOOL_BUTTONS, TOOL_GROUPS, TOOL_SECTIONS, TOP_TOOLS } from '../js/ui/toolbar.js';

const group = (id) => TOOL_GROUPS.find((g) => g[0] === id);
const MODE = {
  rail: ['rail', 'station', 'railDepot', 'signal', 'electrify', 'waypoint', 'win:railBuilder', 'win:routeWizard'],
  road: ['road', 'viaduct', 'busStop', 'truckStop', 'tramStop', 'roadDepot', 'busTerminal', 'truckTerminal', 'roadWaypoint', 'oneWay', 'blueprint', 'tram', 'highway',
    'addLane', 'removeLane', 'roundaboutMini', 'roundabout', 'roundaboutGrand', 'roundaboutSpiral', 'interchange', 'cloverleaf', 'trumpet', 'trafficLights', 'junctionInspector', 'win:roadBuilder', 'win:routeWizard'],
  water: ['dock', 'shipDepot', 'buoy', 'canal', 'lock', 'waterRaise', 'waterLower'],
  air: ['airport', 'smallAirport', 'commuterAirport', 'metroAirport', 'intlAirport', 'heliport', 'helidepot', 'helistation', 'vertiport'],
};

describe('toolbar mode groups', () => {
  test('top row keeps only the cross-mode tools', () => {
    expect(TOP_TOOLS).toEqual(['demolish', 'query']);
  });

  test('each mode group is one icon labelled Rail / Road / Water / Air holding every tool of that mode', () => {
    const want = { rail: ['Rail', 'rail'], road: ['Road', 'road'], water: ['Water', 'dock'], air: ['Air', 'airport'] };
    for (const [gid, tools] of Object.entries(MODE)) {
      const g = group(gid);
      expect(g).toBeDefined();
      expect([g[1], g[2]]).toEqual(want[gid]);
      expect([...g[3]].sort()).toEqual([...tools].sort());
    }
  });

  test('landscape group includes utility_link and conduit in its flyout sections', () => {
    const g = group('landscape');
    expect(g).toBeDefined();
    expect(g[3]).toContain('utility_link');
    expect(g[3]).toContain('conduit');
    expect(TOOL_SECTIONS.landscape.flatMap((s) => s[1])).toContain('utility_link');
    expect(TOOL_SECTIONS.landscape.flatMap((s) => s[1])).toContain('conduit');
  });

  test('every tool button appears exactly once: in TOP_TOOLS or in one group', () => {
    const placed = [...TOP_TOOLS, ...TOOL_GROUPS.flatMap((g) => g[3]).filter((m) => !m.includes(':') && !m.startsWith('shot'))];
    const ids = TOOL_BUTTONS.map((b) => b[0]);
    expect([...placed].sort()).toEqual([...ids].sort());
    expect(new Set(placed).size).toBe(placed.length);
  });

  test('flyout sections have headings and flatten to the group members in order', () => {
    for (const [gid, secs] of Object.entries(TOOL_SECTIONS)) {
      expect(secs.length).toBeGreaterThan(1);
      for (const [title, ids] of secs) { expect(title.length).toBeGreaterThan(0); expect(ids.length).toBeGreaterThan(0); }
      expect(secs.flatMap((s) => s[1])).toEqual(group(gid)[3]);
    }
    expect(TOOL_SECTIONS.road.map((s) => s[0])).toEqual(['Roads', 'Stops & depots', 'Junctions']);
  });

  test('every tool icon exists in the icon set (no silent fallback to the query glyph)', () => {
    const src = readFileSync(new URL('../js/ui/icons.js', import.meta.url), 'utf8');
    const names = new Set([...src.matchAll(/^ {2}([A-Za-z0-9_]+): '/gm)].map((m) => m[1]));
    for (const [id, , ic] of TOOL_BUTTONS) expect(`${id}:${names.has(ic)}`).toBe(`${id}:true`);
    for (const g of TOOL_GROUPS) expect(names.has(g[2])).toBe(true);
  });

  test('road tools no longer share one generic road glyph', () => {
    const iconOf = new Map(TOOL_BUTTONS.map((b) => [b[0], b[2]]));
    const roadIcons = MODE.road.map((id) => iconOf.get(id));
    expect(roadIcons.filter((i) => i === 'road').length).toBe(1); // only the Road tool itself
  });
});
