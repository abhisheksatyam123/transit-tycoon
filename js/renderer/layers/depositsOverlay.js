/**
 * Geological Deposits Overlay Renderer (render-only; never mutates simulation state).
 * Draws crisp isometric diamond highlights and small centered resource badges for
 * tiles with `tile.deposit` inside the visible tile range.
 * No imports from js/ui/.
 */
import { tileToScreen, HALF_W, HALF_H, TILE_H } from '../iso.js';
import { DEPOSIT_BY_ID } from '../../simulation/deposits.js';
import { getCurrentNationEra } from '../../simulation/nationProgress.js';

/**
 * Nation Mode era gating for deposits (T5): the current era index, or null outside Nation Mode (show all).
 * @param {object} state
 * @returns {number|null}
 */
export function depositRevealEra(state) {
  if (!state || !state.nation || !state.nation.enabled) return null;
  const era = getCurrentNationEra(state);
  return era && Number.isFinite(era.index) ? era.index : 0;
}

/** True when a deposit's era (DEPOSIT_TYPES eraMin) is already reached; null era = everything shown. */
export function isDepositRevealed(dep, eraIndex) {
  if (!dep) return false;
  if (eraIndex === null || eraIndex === undefined) return true;
  const spec = DEPOSIT_BY_ID[dep.type];
  return !spec || (spec.eraMin | 0) <= eraIndex;
}

/** Short 1-2 character badge glyphs for each deposit type. */
const DEPOSIT_BADGES = {
  timber: 'T',
  stone: 'St',
  clay: 'Cl',
  fertile: 'F',
  copper: 'Cu',
  iron: 'Fe',
  coal: 'C',
  oil: 'Oi',
  bauxite: 'Al',
  uranium: 'U',
};

/** Trace an isometric tile diamond centered at (cx, cy) scaled by `scale`. */
function traceDiamond(ctx, cx, cy, scale = 1) {
  const hw = HALF_W * scale;
  const hh = HALF_H * scale;
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
}

/**
 * Draw isometric diamond highlights and centered resource badges for tiles with
 * `tile.deposit` within `range`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number,height:number,tiles:object[]}} map
 * @param {{x0:number,x1:number,y0:number,y1:number}} [range]
 * @param {{centerH?:(x:number,y:number)=>number,tileH?:(x:number,y:number)=>number}|((x:number,y:number)=>number)|null} [heights]
 * @param {string|null} [filterType=null] optional deposit type id to filter by
 * @param {number|null} [zoom=null] optional camera zoom (skips badges when < 0.55)
 * @param {number|null} [eraIndex=null] Nation era index: deposits of later eras are hidden, the next era's
 *   deposits are drawn as faint prospects (no badge). null = show all (classic games).
 */
export function drawDepositsOverlay(ctx, map, range, heights, filterType = null, zoom = null, eraIndex = null) {
  if (!ctx || !map || !Array.isArray(map.tiles)) return;

  const W = map.width | 0;
  const H = map.height | 0;
  if (W <= 0 || H <= 0) return;

  const r = range || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
  const x0 = Math.max(0, r.x0 | 0);
  const x1 = Math.min(W - 1, r.x1 | 0);
  const y0 = Math.max(0, r.y0 | 0);
  const y1 = Math.min(H - 1, r.y1 | 0);
  if (x0 > x1 || y0 > y1) return;

  const hAt = (x, y) => {
    if (heights && typeof heights.centerH === 'function') return heights.centerH(x, y);
    if (heights && typeof heights.tileH === 'function') return heights.tileH(x, y);
    if (typeof heights === 'function') return heights(x, y);
    return map.tiles[y * W + x]?.height || 0;
  };

  let effectiveZoom = typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : null;
  if (effectiveZoom === null && typeof ctx.getTransform === 'function') {
    const t = ctx.getTransform();
    if (t && Number.isFinite(t.a) && Number.isFinite(t.b)) {
      const mag = Math.hypot(t.a, t.b);
      if (mag > 0) effectiveZoom = mag;
    }
  }
  const drawBadges = effectiveZoom === null || effectiveZoom >= 0.55;

  const badgeRadius = Math.max(5, Math.round(TILE_H * 0.24));
  const fontSize = Math.max(7, Math.round(TILE_H * 0.25));
  const badges = drawBadges ? [] : null;

  ctx.save();

  // Pass 1: Translucent isometric diamonds & crisp outlines
  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[row + x];
      const dep = tile && tile.deposit;
      if (!dep || !dep.type) continue;
      if (filterType && dep.type !== filterType) continue;

      const spec = DEPOSIT_BY_ID[dep.type];
      if (!spec) continue;
      const prospect = eraIndex !== null && eraIndex !== undefined && (spec.eraMin | 0) === eraIndex + 1;
      if (!isDepositRevealed(dep, eraIndex) && !prospect) continue;

      const c = tileToScreen(x, y, hAt(x, y));
      const richness = Number.isFinite(dep.richness) ? dep.richness : 50;
      const fillAlpha = prospect ? 0.12 : Math.max(0.2, Math.min(0.5, 0.2 + (richness / 100) * 0.28));

      // Translucent isometric diamond highlight
      ctx.globalAlpha = fillAlpha;
      traceDiamond(ctx, c.x, c.y, 0.94);
      ctx.fillStyle = spec.color;
      ctx.fill();

      // Crisp diamond outline
      ctx.globalAlpha = prospect ? 0.35 : 0.88;
      ctx.lineWidth = 1.4;
      traceDiamond(ctx, c.x, c.y, 0.90);
      ctx.strokeStyle = spec.color;
      ctx.stroke();

      if (badges && !prospect) {
        badges.push({
          x: c.x,
          y: c.y,
          color: spec.color,
          glyph: DEPOSIT_BADGES[dep.type] || spec.name.slice(0, 2),
        });
      }
    }
  }

  // Pass 2: Centered resource badges on top of all diamonds (skipped when zoom < 0.55)
  if (badges && badges.length > 0) {
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${fontSize}px sans-serif`;
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ffffff';

    for (let i = 0; i < badges.length; i++) {
      const b = badges[i];
      ctx.beginPath();
      ctx.arc(b.x, b.y, badgeRadius, 0, Math.PI * 2);
      ctx.fillStyle = b.color;
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.fillText(b.glyph, b.x, b.y);
    }
  }

  ctx.restore();
}
