/**
 * Construction Sites map layer (render-only).
 * Draws work-zone outlines, safety cones, depth-sorted animated construction vehicle sprites,
 * and floating progress bars over every active/paused Construction Manager job.
 */
import { tileToScreen, TILE_W, TILE_H } from '../iso.js';
import { constructionWorkers } from '../../simulation/constructionManager.js';
import { drawConstructionVehicle } from '../sprites/construction.js';

/** Draw isometric work-zone diamond outline for a tile under construction. */
function drawWorkTile(ctx, x, y, h, paused) {
  const p = tileToScreen(x, y, h);
  const hw = TILE_W / 2, hh = TILE_H / 2;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x + hw, p.y + hh);
  ctx.lineTo(p.x, p.y + TILE_H);
  ctx.lineTo(p.x - hw, p.y + hh);
  ctx.closePath();
  ctx.fillStyle = paused ? 'rgba(148,163,184,0.22)' : 'rgba(245,158,11,0.24)';
  ctx.fill();
  ctx.strokeStyle = paused ? '#94a3b8' : '#f59e0b';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Draw a compact progress bar above the midpoint of an active construction job. */
function drawJobBar(ctx, x, y, h, job) {
  const p = tileToScreen(x, y, h);
  const w = 44, bh = 5;
  const bx = p.x - w / 2, by = p.y - 16;
  ctx.fillStyle = 'rgba(15,23,42,0.82)';
  ctx.fillRect(bx - 1, by - 1, w + 2, bh + 2);
  ctx.fillStyle = job.status === 'paused' ? '#94a3b8' : '#f59e0b';
  ctx.fillRect(bx, by, Math.round(w * (job.progress || 0)), bh);
}

/**
 * Draw all visible construction zones and animated construction vehicles.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game
 * @param {any} heights
 * @param {{x0:number,x1:number,y0:number,y1:number}} range
 */
export function drawConstructionSites(ctx, game, heights, range) {
  const state = game && game.state;
  const store = state && state.construction;
  if (!store || !store.jobs.length) return;
  const W = state.map.width;
  const inRange = (x, y) => x >= range.x0 - 1 && x <= range.x1 + 1 && y >= range.y0 - 1 && y <= range.y1 + 1;
  const hAt = (x, y) => {
    const ix = Math.max(0, Math.min(W - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(state.map.height - 1, Math.round(y)));
    return heights && typeof heights.tileH === 'function' ? heights.tileH(ix, iy) : (state.map.tiles[iy * W + ix]?.height || 0);
  };

  ctx.save();
  for (const job of store.jobs) {
    if (job.status !== 'active' && job.status !== 'paused') continue;
    for (const t of job.tiles) {
      if (inRange(t.x, t.y)) drawWorkTile(ctx, t.x, t.y, hAt(t.x, t.y), job.status === 'paused');
    }
    const mid = job.tiles[Math.floor(job.tiles.length / 2)];
    if (mid && inRange(mid.x, mid.y)) drawJobBar(ctx, mid.x, mid.y, hAt(mid.x, mid.y), job);
  }

  const workers = constructionWorkers(state).sort((a, b) => (a.x + a.y) - (b.x + b.y));
  for (const w of workers) {
    if (!inRange(w.x, w.y)) continue;
    const p = tileToScreen(w.x, w.y, hAt(w.x, w.y));
    drawConstructionVehicle(ctx, p.x, p.y + TILE_H / 2, w);
  }
  ctx.restore();
}
