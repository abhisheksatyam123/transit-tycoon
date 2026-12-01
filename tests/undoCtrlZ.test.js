/** Ctrl+Z / Cmd+Z undo alias (ui/hotkeys.js shortcutTable, undoKeysLabel) and the road keys in the help list. */
import { test, expect, describe } from 'bun:test';
import { shortcutTable, effectiveKeys, defaultKeys, keyFromEvent, undoKeysLabel, UNDO_ALIAS, READ_ONLY_HOTKEYS } from '../js/ui/hotkeys.js';

describe('Ctrl+Z undo alias', () => {
  test('Ctrl+Z and Cmd+Z dispatch undoBuild next to its own key', () => {
    const calls = [];
    const t = shortcutTable(defaultKeys(), { undoBuild: () => calls.push('undo') });
    expect(t['!']).toBeDefined();
    const combo = keyFromEvent({ key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(combo).toBe(UNDO_ALIAS);
    expect(keyFromEvent({ key: 'z', code: 'KeyZ', metaKey: true })).toBe(UNDO_ALIAS);
    t[combo]();
    expect(calls).toEqual(['undo']);
  });

  test('a player binding of Ctrl+Z to another action wins; no alias without an undo handler', () => {
    const calls = [];
    const keys = effectiveKeys({ 'tool:rail': 'ctrl+z' });
    const t = shortcutTable(keys, { 'tool:rail': () => calls.push('rail'), undoBuild: () => calls.push('undo') });
    t['ctrl+z']();
    expect(calls).toEqual(['rail']);
    expect(undoKeysLabel(keys)).toBe('!');
    expect(shortcutTable(defaultKeys(), {})['ctrl+z']).toBeUndefined();
  });

  test('undo label lists both keys once', () => {
    expect(undoKeysLabel(defaultKeys())).toBe('Ctrl+Z or !');
    expect(undoKeysLabel(effectiveKeys({ undoBuild: 'ctrl+z' }))).toBe('Ctrl+Z');
  });

  test('help list shows Ctrl+Z and the road G / V / R keys', () => {
    const text = READ_ONLY_HOTKEYS.map((r) => `${r.label}: ${r.keys}`).join(' | ');
    expect(text).toContain('Ctrl+Z');
    expect(text).toContain('V (Road tool)');
    expect(text).toContain('R (Road or Trumpet tool)');
    expect(text).toContain('G (Road tool)');
  });
});
