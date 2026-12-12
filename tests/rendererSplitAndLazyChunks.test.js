/**
 * Phase 2D verification:
 *  - helpPrefs.js round-trip & storage error handling
 *  - gettingStarted.js backwards-compatible re-exports
 *  - static-import elimination in main.js, titleMenu.js, toolbar.js, createRenderer.js
 *  - createRenderer() dynamic import of Canvas 2D Renderer (both direct and GPU fallback)
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  HELP_DISMISSED_KEY,
  helpDismissed,
  setHelpDismissed,
  dismissHelp,
} from '../js/ui/helpPrefs.js';
import * as gettingStarted from '../js/ui/windows/gettingStarted.js';
import { createRenderer } from '../js/renderer/createRenderer.js';
import { flatGame } from './helpers.js';

function mockStorage() {
  const map = new Map();
  return {
    map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

describe('helpPrefs & gettingStarted re-exports', () => {
  test('helpPrefs round-trips HELP_DISMISSED_KEY via setHelpDismissed and dismissHelp', () => {
    expect(HELP_DISMISSED_KEY).toBe('tt.helpDismissed');
    const st = mockStorage();
    expect(helpDismissed(st)).toBe(false);

    expect(setHelpDismissed(true, st)).toBe(true);
    expect(st.map.get(HELP_DISMISSED_KEY)).toBe('1');
    expect(helpDismissed(st)).toBe(true);

    expect(setHelpDismissed(false, st)).toBe(true);
    expect(helpDismissed(st)).toBe(false);

    expect(dismissHelp(st)).toBe(true);
    expect(helpDismissed(st)).toBe(true);
  });

  test('helpPrefs handles storage errors gracefully', () => {
    const throwing = {
      getItem() { throw new Error('blocked'); },
      setItem() { throw new Error('blocked'); },
      removeItem() { throw new Error('blocked'); },
    };
    expect(helpDismissed(throwing)).toBe(false);
    expect(setHelpDismissed(true, throwing)).toBe(false);
    expect(setHelpDismissed(false, throwing)).toBe(false);
    expect(dismissHelp(throwing)).toBe(false);
  });

  test('gettingStarted.js re-exports helpPrefs symbols for backwards compatibility', () => {
    expect(gettingStarted.HELP_DISMISSED_KEY).toBe(HELP_DISMISSED_KEY);
    expect(gettingStarted.helpDismissed).toBe(helpDismissed);
    expect(gettingStarted.setHelpDismissed).toBe(setHelpDismissed);
    expect(gettingStarted.dismissHelp).toBe(dismissHelp);

    const st = mockStorage();
    expect(gettingStarted.helpDismissed(st)).toBe(false);
    expect(gettingStarted.dismissHelp(st)).toBe(true);
    expect(gettingStarted.helpDismissed(st)).toBe(true);
  });
});

describe('lazy UI window & renderer code-splitting invariants', () => {
  test('main.js, titleMenu.js, toolbar.js, and createRenderer.js avoid static imports of lazy modules', () => {
    const mainSrc = readFileSync('js/main.js', 'utf8');
    const titleMenuSrc = readFileSync('js/ui/titleMenu.js', 'utf8');
    const toolbarSrc = readFileSync('js/ui/toolbar.js', 'utf8');
    const createRendererSrc = readFileSync('js/renderer/createRenderer.js', 'utf8');

    const staticImportRe = (spec) => new RegExp(`^\\s*import\\s+[\\w*{][^\\n;]*${spec}`, 'm');

    expect(mainSrc).toContain("from './ui/helpPrefs.js'");
    expect(mainSrc).not.toMatch(staticImportRe('gettingStarted\\.js'));

    expect(titleMenuSrc).not.toMatch(staticImportRe('windows/newGame\\.js'));
    expect(titleMenuSrc).not.toMatch(staticImportRe('windows/scenarioEditor\\.js'));
    expect(titleMenuSrc).toContain("app.open('newGame')");
    expect(titleMenuSrc).toContain("app.open('scenarioSetup')");

    expect(toolbarSrc).not.toMatch(staticImportRe('windows/scenarioEditor\\.js'));
    expect(toolbarSrc).toContain("import('./windows/scenarioEditor.js')");

    expect(createRendererSrc).not.toMatch(staticImportRe('Gpu2DRenderer\\.js'));
    expect(createRendererSrc).toContain("await import('../gpu2d/Gpu2DRenderer.js')");
  });
});

describe('createRenderer dynamic WebGPU loading', () => {
  const makeMockCanvas = () => ({
    width: 320,
    height: 200,
    className: '',
    style: { cssText: '' },
    parentElement: { insertBefore() {} },
    getContext: () => ({}),
    remove() {},
  });

  test('loads Gpu2DRenderer dynamically with injected WebGPU backend', async () => {
    const game = flatGame();
    const canvas = /** @type {any} */ (makeMockCanvas());
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    globalThis.document = { createElement: () => makeMockCanvas() };
    globalThis.window = { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };
    try {
      const mockBe = { kind: 'webgpu', resize() {}, createAtlasTexture() { return {}; }, uploadTexture() { return {}; }, uploadSubTexture() {}, destroyTexture() {}, beginFrame() { return true; }, drawBatch() {}, endFrame() {}, dispose() {}, stats: { calls: 0, quads: 0 } };
      const renderer = await createRenderer(canvas, game, { backend: mockBe });
      const { Gpu2DRenderer } = await import('../js/gpu2d/Gpu2DRenderer.js');

      expect(renderer).toBeInstanceOf(Gpu2DRenderer);
      expect(renderer.game).toBe(game);
      expect(renderer.backend).toBe('webgpu');
      renderer.destroy?.();
    } finally {
      globalThis.document = origDoc;
      if (origWin === undefined) delete globalThis.window;
      else globalThis.window = origWin;
    }
  });
});
