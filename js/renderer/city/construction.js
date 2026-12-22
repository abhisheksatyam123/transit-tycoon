/**
 * Construction Sites map layer (render-only).
 * Draws work-zone outlines, safety cones, depth-sorted animated construction vehicle sprites,
 * floating progress bars, and compact stall-reason warning pills over stalled Construction Manager jobs.
 */
import { tileToScreen, TILE_W, TILE_H } from '../core/iso.js';
import { constructionWorkers } from '../../simulation/city/constructionManager.js';
import { getActiveTracklayers } from '../../simulation/transport/rail/railConstruction.js';
import { drawConstructionVehicle } from '../sprites/construction.js';
import { drawPeriodWorkTile, drawPeriodLabourer } from '../sprites/periodConstruction.js';
import { periodThemeActive, periodEra } from '../effects/periodTheme.js';
import { isReduceMotion, getLastFxFrame } from '../transport/vehicleFx.js';

/**
 * Map a construction stallReason string to a compact pill label and amber/red palette.
 * @param {string} reason
 * @returns {{text:string, bg:string, border:string}}
 */
function stallPillMeta(reason) {
  const r = String(reason || '').toLowerCase();
  // U1b: villager-gated road jobs say what the player must do (no machinery/crew wording).
  if (r === 'no_builders') {
    return { text: 'ASSIGN VILLAGERS', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
  }
  if (r === 'builders_en_route') {
    return { text: 'BUILDERS EN ROUTE', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
  }
  if (r.includes('rail') || r.includes('rco')) {
    return { text: 'NO RAIL', bg: 'rgba(185,28,28,0.92)', border: '#fca5a5' };
  }
  if (r.includes('material')) {
    return { text: 'NO MAT', bg: 'rgba(185,28,28,0.92)', border: '#fca5a5' };
  }
  if (r.includes('office')) {
    return { text: 'NO CO', bg: 'rgba(185,28,28,0.92)', border: '#fca5a5' };
  }
  if (r.includes('worker') || r.includes('labor')) {
    return { text: 'NO CREW', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
  }
  if (r.includes('machinery') || r.includes('equip') || r.includes('tracklayer') || r.includes('catenary')) {
    return { text: 'NO EQP', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
  }
  return { text: 'STALLED', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
}

/** Draw isometric work-zone diamond outline, cones/barriers, staged materials, scaffolding, and warning strobes. */
function drawWorkTile(ctx, x, y, h, paused, progress = 0, animFrame = 0) {
  const p = tileToScreen(x, y, h);
  const hw = TILE_W / 2, hh = TILE_H / 2;
  if (periodThemeActive()) { drawPeriodWorkTile(ctx, p, hw, hh, x, y, paused, progress, periodEra()); return; }
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - hh);
  ctx.lineTo(p.x + hw, p.y);
  ctx.lineTo(p.x, p.y + hh);
  ctx.lineTo(p.x - hw, p.y);
  ctx.closePath();
  ctx.fillStyle = paused ? 'rgba(148,163,184,0.22)' : 'rgba(245,158,11,0.24)';
  ctx.fill();
  ctx.strokeStyle = paused ? '#94a3b8' : '#f59e0b';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Deterministic Jersey barriers along front-left and front-right edges
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(p.x - hw * 0.55, p.y + hh * 0.45);
  ctx.lineTo(p.x - hw * 0.15, p.y + hh * 0.85);
  ctx.moveTo(p.x + hw * 0.15, p.y + hh * 0.85);
  ctx.lineTo(p.x + hw * 0.55, p.y + hh * 0.45);
  ctx.stroke();

  // Deterministic safety cones at corners
  const corners = [
    [p.x, p.y - hh + 4],
    [p.x + hw - 7, p.y],
    [p.x, p.y + hh - 4],
    [p.x - hw + 7, p.y],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(cx - 2, cy + 1.5);
    ctx.lineTo(cx, cy - 3.5);
    ctx.lineTo(cx + 2, cy + 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cx - 1, cy - 1.5, 2, 1);
  }

  // Staged material piles (gravel mound, steel I-beams, stacked timber)
  const variant = Math.abs((x * 7 + y * 13) | 0) % 3;
  if (variant === 0) {
    // Gravel pile
    ctx.fillStyle = '#78716c';
    ctx.beginPath();
    ctx.moveTo(p.x - 14, p.y + 3);
    ctx.lineTo(p.x - 9, p.y - 2.5);
    ctx.lineTo(p.x - 4, p.y + 3);
    ctx.closePath();
    ctx.fill();
  } else if (variant === 1) {
    // Steel I-beams
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(p.x - 13, p.y + 2); ctx.lineTo(p.x - 4, p.y + 6);
    ctx.moveTo(p.x - 11, p.y + 0.5); ctx.lineTo(p.x - 2, p.y + 4.5);
    ctx.stroke();
  } else {
    // Stacked timber
    ctx.fillStyle = '#92400e';
    ctx.fillRect(p.x - 13, p.y + 1, 7, 2);
    ctx.fillStyle = '#b45309';
    ctx.fillRect(p.x - 12, p.y - 1, 7, 2);
  }

  // Progressive rebar / scaffolding frame scaling with job.progress
  const prog = Math.max(0.1, Math.min(1, Number(progress) || 0));
  const scafH = 4 + prog * 12;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(p.x + 5, p.y + 1); ctx.lineTo(p.x + 5, p.y + 1 - scafH);
  ctx.moveTo(p.x + 13, p.y - 2); ctx.lineTo(p.x + 13, p.y - 2 - scafH);
  ctx.moveTo(p.x + 5, p.y + 1 - scafH); ctx.lineTo(p.x + 13, p.y - 2 - scafH);
  if (prog >= 0.45) {
    ctx.moveTo(p.x + 5, p.y + 1 - scafH * 0.5);
    ctx.lineTo(p.x + 13, p.y - 2 - scafH * 0.5);
  }
  ctx.stroke();

  // Animated amber corner warning strobes when active & motion allowed
  if (!paused && !isReduceMotion()) {
    const pulse = 0.5 + 0.5 * Math.sin((Number(animFrame) || 0) * 0.25 + (x * 3 + y * 5));
    if (pulse > 0.35) {
      ctx.fillStyle = `rgba(245,158,11,${+(0.35 + 0.45 * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x - hw + 7, p.y - 3, 2.8, 0, Math.PI * 2);
      ctx.arc(p.x + hw - 7, p.y - 3, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(p.x - hw + 7, p.y - 3, 1.3, 0, Math.PI * 2);
      ctx.arc(p.x + hw - 7, p.y - 3, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Draw a compact floating stall-reason pill above the job progress bar. */
function drawStallPill(ctx, cx, barTopY, reason) {
  const pill = stallPillMeta(reason);
  const ph = 13;
  ctx.font = 'bold 9px monospace';
  const tw = typeof ctx.measureText === 'function' ? ctx.measureText(pill.text).width : pill.text.length * 6;
  const pw = Math.max(36, Math.ceil(tw) + 8);
  const px = Math.round(cx - pw / 2);
  const py = Math.round(barTopY - ph - 4);

  ctx.fillStyle = pill.bg;
  ctx.strokeStyle = pill.border;
  ctx.lineWidth = 1;
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 3);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeRect(px, py, pw, ph);
  }

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pill.text, cx, py + ph / 2 + 0.5);
}

/** Draw a compact progress bar (and optional stall pill) above the midpoint of an active construction job. */
function drawJobBar(ctx, x, y, h, job) {
  const p = tileToScreen(x, y, h);
  const w = 44, bh = 5;
  const bx = p.x - w / 2, by = p.y - 16;
  ctx.fillStyle = 'rgba(15,23,42,0.82)';
  ctx.fillRect(bx - 1, by - 1, w + 2, bh + 2);
  ctx.fillStyle = job.stallReason ? '#ef4444' : (job.status === 'paused' ? '#94a3b8' : '#f59e0b');
  ctx.fillRect(bx, by, Math.round(w * (job.progress || 0)), bh);

  if (job.stallReason) {
    drawStallPill(ctx, p.x, by, job.stallReason);
  }
}

/**
 * Draw all visible construction zones, animated construction vehicles, and active RCO tracklayers.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game
 * @param {any} heights
 * @param {{x0:number,x1:number,y0:number,y1:number}} range
 */
export function drawConstructionSites(ctx, game, heights, range) {
  const state = game && game.state;
  const store = state && state.construction;
  const tracklayers = getActiveTracklayers(state);
  const hasJobs = Boolean(store && Array.isArray(store.jobs) && store.jobs.length > 0);
  if (!hasJobs && tracklayers.length === 0) return;

  const W = state.map.width;
  const inRange = (x, y) => x >= range.x0 - 1 && x <= range.x1 + 1 && y >= range.y0 - 1 && y <= range.y1 + 1;
  const hAt = (x, y) => {
    const ix = Math.max(0, Math.min(W - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(state.map.height - 1, Math.round(y)));
    return heights && typeof heights.tileH === 'function' ? heights.tileH(ix, iy) : (state.map.tiles[iy * W + ix]?.height || 0);
  };

  ctx.save();
  if (hasJobs) {
    for (const job of store.jobs) {
      if (job.status !== 'active' && job.status !== 'paused') continue;
      const animFrame = Number.isFinite(Number(state.tick)) ? Number(state.tick) : getLastFxFrame();
      for (const t of job.tiles) {
        if (inRange(t.x, t.y)) drawWorkTile(ctx, t.x, t.y, hAt(t.x, t.y), job.status === 'paused', job.progress, animFrame);
      }
      const mid = job.tiles[Math.floor(job.tiles.length / 2)];
      if (mid && inRange(mid.x, mid.y)) drawJobBar(ctx, mid.x, mid.y, hAt(mid.x, mid.y), job);
    }

    const workers = constructionWorkers(state).sort((a, b) => (a.x + a.y) - (b.x + b.y));
    for (const w of workers) {
      if (!inRange(w.x, w.y)) continue;
      const p = tileToScreen(w.x, w.y, hAt(w.x, w.y));
      if (periodThemeActive()) drawPeriodLabourer(ctx, p.x, p.y, w, periodEra());
      else drawConstructionVehicle(ctx, p.x, p.y, w);
    }
  }

  if (tracklayers.length > 0) {
    const sorted = [...tracklayers].sort((a, b) => (a.x + a.y) - (b.x + b.y));
    for (const tl of sorted) {
      if (!inRange(tl.x, tl.y)) continue;
      const p = tileToScreen(tl.x, tl.y, hAt(tl.x, tl.y));
      const rec = { ...tl, vehicleType: tl.vehicleType || 'track_layer' };
      if (periodThemeActive()) drawPeriodLabourer(ctx, p.x, p.y, rec, periodEra());
      else drawConstructionVehicle(ctx, p.x, p.y, rec);
    }
  }
  ctx.restore();
}
