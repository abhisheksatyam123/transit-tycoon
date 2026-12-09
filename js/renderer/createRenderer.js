/**
 * Renderer factory + preference. 'canvas' (default) = the 2D Renderer exactly as before;
 * 'gpu' = js/gpu/GpuRenderer.ts (three.js WebGPU/WebGL2), only available when the page is served by Vite
 * (the plain Bun server cannot transpile .ts: the dynamic import fails and we fall back to canvas).
 */
import { Renderer } from './renderer.js';

/** @returns {'canvas'|'gpu'} URL ?renderer=gpu first, then localStorage 'tt.renderer'. */
export function rendererPreference() {
  try {
    const q = new URLSearchParams(globalThis.location?.search || '').get('renderer');
    if (q === 'gpu' || q === 'canvas') return q;
    const s = globalThis.localStorage?.getItem('tt.renderer');
    if (s === 'gpu' || s === 'canvas') return s;
  } catch { /* storage blocked */ }
  return 'canvas';
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {any} game
 * @param {'canvas'|'gpu'} [kind]
 * @returns {Promise<any>} RendererApi
 */
export async function createRenderer(canvas, game, kind = rendererPreference()) {
  if (kind === 'gpu') {
    try {


      const mod = await import('../gpu/GpuRenderer.ts');
      return await mod.createGpuRenderer(canvas, game);
    } catch (e) {
      console.warn('[renderer] gpu renderer unavailable (needs the Vite build/dev server); using canvas.', e);
    }
  }
  return new Renderer(canvas, game);
}
