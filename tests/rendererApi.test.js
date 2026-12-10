import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Renderer } from '../js/renderer/renderer.js';
import { RENDERER_API_METHODS, RENDERER_API_FIELDS, RENDERER_API_MEMBERS } from '../js/renderer/apiMembers.js';

const src = readFileSync(new URL('../js/renderer/renderer.js', import.meta.url), 'utf8');
const dts = readFileSync(new URL('../js/renderer/api.d.ts', import.meta.url), 'utf8');

test('Renderer prototype implements every API method', () => {
  for (const m of RENDERER_API_METHODS) expect(typeof Renderer.prototype[m]).toBe('function');
});
test('Renderer assigns every API field (this.<name> = ...)', () => {
  for (const f of RENDERER_API_FIELDS) expect(new RegExp('this\\.' + f + '\\s*=').test(src)).toBe(true);
});
test('api.d.ts declares every member', () => {
  for (const m of RENDERER_API_MEMBERS) expect(new RegExp('^\\s+' + m + '\\??[:(]', 'm').test(dts)).toBe(true);
});

// GpuRenderer (?renderer=gpu) must satisfy the same API. It extends Renderer, so check the prototype chain and field assignments
// without constructing it (needs WebGPU/DOM).
const gpuMod = await import('../js/gpu/GpuRenderer.ts');
const GpuRenderer = gpuMod.GpuRenderer;
const gpuSrc = readFileSync(new URL('../js/gpu/GpuRenderer.ts', import.meta.url), 'utf8');
test('GpuRenderer extends Renderer and implements every API method', () => {
  expect(Object.getPrototypeOf(GpuRenderer.prototype)).toBe(Renderer.prototype);
  for (const m of RENDERER_API_METHODS) expect(typeof GpuRenderer.prototype[m]).toBe('function');
});
test('GpuRenderer overrides keep the base arity (no dropped parameters)', () => {
  for (const m of Object.getOwnPropertyNames(GpuRenderer.prototype)) {
    if (!RENDERER_API_METHODS.includes(m)) continue;
    expect(GpuRenderer.prototype[m].length).toBeGreaterThanOrEqual(Renderer.prototype[m].length);
  }
});
test('GpuRenderer inherits or assigns every API field', () => {
  for (const f of RENDERER_API_FIELDS) expect(new RegExp('this\\.' + f + '\\s*=').test(src + gpuSrc)).toBe(true);
});
