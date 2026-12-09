/**
 * Members of the renderer seam used outside js/renderer (ui, input, main, tools). The contract is
 * typed in ./api.d.ts (RendererApi); tests/rendererApi.test.js checks the canvas Renderer has all
 * of these so the two cannot drift. `dirty` is a write-only flag set by UI code (optional in the type).
 */
export const RENDERER_API_METHODS = [
  'setGame', 'resize', 'render', 'destroy', 'shareHeights', 'heightAt', 'pickTile', 'pickVehicle',
  'tileCenterScreen', 'tileCenterScreenInto', 'addFloatingText', 'setPackEnabled', 'invalidateGround',
];
export const RENDERER_API_FIELDS = [
  'canvas', 'camera', 'overlay', 'game', 'heights', 'showLinks', 'showMetro', 'linkCargos', 'labelHits',
  'smoke', 'colorGrade', 'perfFrame',
];
export const RENDERER_API_MEMBERS = [...RENDERER_API_METHODS, ...RENDERER_API_FIELDS];
