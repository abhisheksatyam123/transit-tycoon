/**
 * Bottleneck Lens map overlay (render-only; never mutates simulation state).
 * Highlights three operational trouble spots directly on the isometric map:
 *  - Overcrowded or low-rating player stations (amber/red diamond)
 *  - Congested / jammed road tiles (orange/red tile outline)
 *  - Lost, broken-down, or loss-making player vehicles (red ring)
 */
import { tileToScreen, TILE_W, TILE_H } from '../iso.js';

/** Station waiting-cargo threshold to flag as overcrowded. */
export const OVERCROWDED_WAITING = 120;
/** Station cargo rating below which a served station is flagged. */
export const LOW_RATING_THRESHOLD = 35;
/** Road jam EMA threshold (matches config/traffic.js JAM_CONGESTED). */
export const ROAD_JAM_THRESHOLD = 0.25;

/**
 * Collect current operational bottlenecks from game state (pure, read-only, testable without DOM).
 * @param {any} state
 * @returns {{stations:Array<{id:number,x:number,y:number,severity:'high'|'med',reason:string}>,
 *            vehicles:Array<{id:number,x:number,y:number,severity:'high'|'med',reason:string}>,
 *            roads:Array<{x:number,y:number,jam:number,severity:'high'|'med'}>}}
 */
export function collectBottlenecks(state) {
  const stations = [];
  const vehicles = [];
  const roads = [];
  if (!state) return { stations, vehicles, roads };

  for (const st of state.stations || []) {
    if (st.ownerId != null) continue;
    let waiting = 0;
    for (const list of Object.values(st.cargo || {})) {
      if (Array.isArray(list)) for (const p of list) waiting += p.amount || 0;
    }
    let minRating = 100;
    let hasRating = false;
    for (const r of Object.values(st.rating || {})) {
      if (typeof r === 'number') { hasRating = true; if (r < minRating) minRating = r; }
    }
    if (waiting >= OVERCROWDED_WAITING) {
      stations.push({ id: st.id, x: st.x, y: st.y, severity: waiting >= OVERCROWDED_WAITING * 2 ? 'high' : 'med', reason: `${waiting} waiting` });
    } else if (hasRating && minRating < LOW_RATING_THRESHOLD) {
      stations.push({ id: st.id, x: st.x, y: st.y, severity: minRating < 20 ? 'high' : 'med', reason: `${Math.round(minRating)}% rating` });
    }
  }

  for (const v of state.vehicles || []) {
    if (v.ownerId != null || v.state === 'depot') continue;
    if (v.state === 'lost' || v.state === 'broken') {
      vehicles.push({ id: v.id, x: v.tx, y: v.ty, severity: 'high', reason: v.state });
    } else if ((v.profitLastYear || 0) < 0) {
      vehicles.push({ id: v.id, x: v.tx, y: v.ty, severity: 'med', reason: 'loss-making' });
    }
  }

  const tr = state.traffic;
  if (tr && tr.jam && state.map) {
    const W = state.map.width;
    for (let i = 0; i < tr.jam.length; i++) {
      const jam = tr.jam[i] || 0;
      if (jam >= ROAD_JAM_THRESHOLD && state.map.tiles[i]?.road) {
        roads.push({ x: i % W, y: Math.floor(i / W), jam, severity: jam >= 0.5 ? 'high' : 'med' });
      }
    }
  }

  return { stations, vehicles, roads };
}

/** Toggle the Bottleneck Lens overlay on the renderer. */
export function toggleBottlenecks(renderer) {
  if (!renderer || !renderer.overlay) return false;
  renderer.overlay.bottlenecks = !renderer.overlay.bottlenecks;
  return !!renderer.overlay.bottlenecks;
}

/** Draw an isometric diamond highlight at tile (x,y). */
function drawDiamond(ctx, x, y, h, fill, stroke) {
  const p = tileToScreen(x, y, h);
  const hw = TILE_W / 2, hh = TILE_H / 2;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x + hw, p.y + hh);
  ctx.lineTo(p.x, p.y + TILE_H);
  ctx.lineTo(p.x - hw, p.y + hh);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  return { cx: p.x, cy: p.y + hh };
}

/**
 * Draw active bottlenecks within the visible tile range.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game
 * @param {any} heights
 * @param {{x0:number,x1:number,y0:number,y1:number}} range
 */
export function drawBottlenecks(ctx, game, heights, range) {
  const state = game && game.state;
  if (!state) return;
  const { stations, vehicles, roads } = collectBottlenecks(state);
  const inRange = (x, y) => x >= range.x0 && x <= range.x1 && y >= range.y0 && y <= range.y1;
  const hAt = (x, y) => (heights && typeof heights.tileH === 'function' ? heights.tileH(x, y) : (state.map.tiles[y * state.map.width + x]?.height || 0));

  ctx.save();
  for (const r of roads) {
    if (!inRange(r.x, r.y)) continue;
    drawDiamond(ctx, r.x, r.y, hAt(r.x, r.y),
      r.severity === 'high' ? 'rgba(239,68,68,0.34)' : 'rgba(249,115,22,0.28)',
      r.severity === 'high' ? '#ef4444' : '#f97316');
  }
  for (const s of stations) {
    if (!inRange(s.x, s.y)) continue;
    drawDiamond(ctx, s.x, s.y, hAt(s.x, s.y),
      s.severity === 'high' ? 'rgba(239,68,68,0.40)' : 'rgba(245,158,11,0.34)',
      s.severity === 'high' ? '#f87171' : '#fbbf24');
  }
  for (const v of vehicles) {
    if (!inRange(v.x, v.y)) continue;
    const p = tileToScreen(v.x, v.y, hAt(v.x, v.y));
    ctx.beginPath();
    ctx.arc(p.x, p.y + TILE_H / 2 - 4, 9, 0, Math.PI * 2);
    ctx.strokeStyle = v.severity === 'high' ? '#ef4444' : '#facc15';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  ctx.restore();
}
