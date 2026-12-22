/** Camera helper for HUD jump-to actions. */

export function focusCameraOnTile(game, renderer, x, y) {
  if (!renderer?.camera || typeof renderer.camera.centerOn !== 'function') return;
  const rx = Math.round(x);
  const ry = Math.round(y);
  let h = 0;
  if (game && typeof game.inBounds === 'function' && game.inBounds(rx, ry) && typeof game.tile === 'function') {
    const tile = game.tile(rx, ry);
    if (tile && Number.isFinite(tile.height)) h = tile.height;
  }
  renderer.camera.centerOn(x, y, h);
}
