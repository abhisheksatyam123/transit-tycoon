import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { BaseOverlayRenderer } from '../js/renderer/baseOverlayRenderer.js';
import { Gpu2DRenderer } from '../js/gpu2d/Gpu2DRenderer.js';
import { RENDERER_API_METHODS, RENDERER_API_FIELDS, RENDERER_API_MEMBERS } from '../js/renderer/apiMembers.js';

const baseSrc = readFileSync(new URL('../js/renderer/baseOverlayRenderer.js', import.meta.url), 'utf8');
const gpu2dSrc = readFileSync(new URL('../js/gpu2d/Gpu2DRenderer.js', import.meta.url), 'utf8');
const dts = readFileSync(new URL('../js/renderer/api.d.ts', import.meta.url), 'utf8');

test('Gpu2DRenderer extends BaseOverlayRenderer and implements every API method', () => {
  expect(Object.getPrototypeOf(Gpu2DRenderer.prototype)).toBe(BaseOverlayRenderer.prototype);
  for (const m of RENDERER_API_METHODS) expect(typeof Gpu2DRenderer.prototype[m]).toBe('function');
});

test('Gpu2DRenderer assigns or inherits every API field (this.<name> = ...)', () => {
  for (const f of RENDERER_API_FIELDS) expect(new RegExp('this\\.' + f + '\\s*=').test(baseSrc + gpu2dSrc)).toBe(true);
});

test('api.d.ts declares every member', () => {
  for (const m of RENDERER_API_MEMBERS) expect(new RegExp('^\\s+' + m + '\\??[:(]', 'm').test(dts)).toBe(true);
});
