/**
 * Renderer factory: WebGPU-only 2D-Sprite isometric renderer (js/gpu2d/Gpu2DRenderer.js).
 */

/** @returns {'webgpu'} */
export function rendererPreference() {
  return 'webgpu';
}

/**
 * Create the WebGPU 2D-Sprite renderer attached to `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {any} game
 * @param {any} [opts]
 * @returns {Promise<any>} RendererApi
 */
export async function createRenderer(canvas, game, opts = {}) {
  const mod = await import('../gpu2d/Gpu2DRenderer.js');
  return await mod.createGpu2DRenderer(canvas, game, opts);
}
