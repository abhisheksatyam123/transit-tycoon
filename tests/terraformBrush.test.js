/** I2: brush rect, size prefs, vertical-drag steps, hill/dig, preview label. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { brushRect } from '../js/ui/tools/geometry.js';
import { clampBrush, parseBrushPrefs, dragSteps, brushLabel } from '../js/ui/tools/terraformPrefs.js';

const R = (x, y) => ({ x0: x, y0: y, x1: x, y1: y });
const map = { width: 64, height: 64 };

describe('brushRect', () => {
  test('odd/even sizes centre and clamp to map', () => {
    expect(brushRect({ x: 10, y: 10 }, 1, map)).toEqual({ x0: 10, y0: 10, x1: 10, y1: 10 });
    expect(brushRect({ x: 10, y: 10 }, 3, map)).toEqual({ x0: 9, y0: 9, x1: 11, y1: 11 });
    expect(brushRect({ x: 10, y: 10 }, 4, map)).toEqual({ x0: 9, y0: 9, x1: 12, y1: 12 });
    expect(brushRect({ x: 0, y: 63 }, 5, map)).toEqual({ x0: 0, y0: 61, x1: 2, y1: 63 });
    expect(brushRect({ x: 5, y: 5 }, 99, map).x1).toBe(5 - 3 + 7);
  });
});

describe('prefs and drag steps', () => {
  test('size clamps 1..8 and parses bad data', () => {
    expect(clampBrush(0)).toBe(1); expect(clampBrush(20)).toBe(8); expect(clampBrush('x')).toBe(1);
    expect(parseBrushPrefs('{"size":5}').size).toBe(5);
    expect(parseBrushPrefs('junk').size).toBe(1);
    expect(parseBrushPrefs('{"size":99}').size).toBe(8);
  });
  test('16 px per step, up = raise', () => {
    expect(dragSteps(100, 100)).toBe(0);
    expect(dragSteps(100, 85)).toBe(0);
    expect(dragSteps(100, 84)).toBe(1);
    expect(dragSteps(100, 50)).toBe(3);
    expect(dragSteps(100, 116)).toBe(-1);
    expect(dragSteps(100, 140)).toBe(-2);
  });
  test('preview label shows both costs and size', () => {
    const f = (c) => '$' + c;
    expect(brushLabel({ ok: true, cost: 10 }, { ok: true, cost: 20 }, 3, f)).toBe('Raise $10 / Lower $20 \u00b7 Size 3');
    expect(brushLabel({ ok: false, cost: 0, error: 'bad' }, { ok: true, cost: 20 }, 2, f)).toContain('Raise \u2717 bad');
  });
});

describe('hill / dig', () => {
  test('hill raises centre r levels with a falloff; cost equals dry run', () => {
    const g = flatGame();
    const h = g.tile(30, 30).height;
    const dry = g.terraform('hill', R(30, 30), { radius: 3, dryRun: true });
    expect(dry.ok).toBe(true);
    const before = g.state.company.money;
    const r = g.terraform('hill', R(30, 30), { radius: 3 });
    expect(r.cost).toBe(dry.cost);
    expect(before - g.state.company.money).toBe(dry.cost);
    expect(g.tile(30, 30).height).toBe(h + 3);
    expect(g.tile(31, 30).height).toBe(h + 2);
    expect(g.tile(32, 31).height).toBe(h + 1);
    expect(g.tile(33, 30).height).toBe(h);
  });
  test('dig clamps at 0 and refuses nothing-to-do / bad radius / water', () => {
    const g = flatGame();
    g.terraform('hill', R(30, 30), { radius: 2 });
    const top = g.tile(30, 30).height;
    expect(g.terraform('dig', R(30, 30), { radius: 5 }).ok).toBe(true);
    expect(g.tile(30, 30).height).toBe(Math.max(0, top - 5));
    expect(g.terraform('hill', R(30, 30), { radius: 9 }).ok).toBe(false);
    g.tile(40, 40).terrain = 'water';
    expect(g.terraform('hill', R(40, 40), { radius: 2 }).ok).toBe(false);
    expect(g.terraform('hill', R(39, 40), { radius: 2 }).ok).toBe(false); // next to water
  });
});
