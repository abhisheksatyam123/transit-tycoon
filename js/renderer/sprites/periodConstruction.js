/**
 * Era-appropriate (pre-industrial) construction-site art. Render-only canvas drawing, no sim state.
 * Used when periodThemeActive(): replaces cones/Jersey barriers/steel scaffolds/strobes and the
 * modern construction vehicles with stakes + twine, log/stone piles, a timber pole frame and labourers.
 */
import { isReduceMotion } from '../transport/vehicleFx.js';

/** Work-zone art for one tile. (p = tileToScreen point, hw/hh half tile size.) era: 0-1 Stone/Bronze, 2+ later. */
export function drawPeriodWorkTile(ctx, p, hw, hh, x, y, paused, progress, era) {
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - hh); ctx.lineTo(p.x + hw, p.y); ctx.lineTo(p.x, p.y + hh); ctx.lineTo(p.x - hw, p.y);
  ctx.closePath();
  ctx.fillStyle = paused ? 'rgba(120,113,108,0.2)' : 'rgba(120,83,45,0.22)'; // trampled earth
  ctx.fill();

  const corners = [[p.x, p.y - hh + 3], [p.x + hw - 6, p.y], [p.x, p.y + hh - 3], [p.x - hw + 6, p.y]];
  // twine/rope loop between stakes (solid, slightly sagging) instead of a dashed safety outline
  ctx.strokeStyle = paused ? '#a8a29e' : '#c9a66b';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(corners[0][0], corners[0][1] - 4);
  for (let i = 1; i <= 4; i++) {
    const a = corners[i - 1], b = corners[i % 4];
    ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 1.5, b[0], b[1] - 4);
  }
  ctx.stroke();
  // wooden stakes (sharpened poles)
  ctx.strokeStyle = '#6b4423';
  ctx.lineWidth = 1.6;
  for (const [cx, cy] of corners) {
    ctx.beginPath(); ctx.moveTo(cx, cy + 1); ctx.lineTo(cx, cy - 5); ctx.stroke();
  }

  // staged materials: stone heap / stacked logs / thatch bundles
  const variant = Math.abs((x * 7 + y * 13) | 0) % 3;
  if (variant === 0) {
    ctx.fillStyle = '#9a948a';
    for (const [dx, dy, r] of [[-11, 2, 2.6], [-7, 3, 2.2], [-9, 0, 2.2]]) {
      ctx.beginPath(); ctx.ellipse(p.x + dx, p.y + dy, r, r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (variant === 1) {
    for (const [dx, dy, c] of [[-13, 3, '#7c4a21'], [-13, 1, '#8a5a2b'], [-12, -1, '#6b4423']]) {
      ctx.fillStyle = c; ctx.fillRect(p.x + dx, p.y + dy, 8, 1.8);
    }
    ctx.fillStyle = '#d6b27a';
    ctx.fillRect(p.x - 5.4, p.y + 1, 0.8, 1.8);
  } else {
    ctx.fillStyle = '#c9b458'; // thatch bundles
    ctx.fillRect(p.x - 13, p.y + 1, 8, 2.2);
    ctx.fillRect(p.x - 12, p.y - 1.2, 7, 2.2);
    ctx.strokeStyle = '#7c5a22'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(p.x - 10, p.y + 1); ctx.lineTo(p.x - 10, p.y + 3.2); ctx.stroke();
  }

  // timber pole frame (lashed) growing with progress; bronze+ gets a middle crossbar earlier
  const prog = Math.max(0.1, Math.min(1, Number(progress) || 0));
  const h = 4 + prog * 11;
  ctx.strokeStyle = '#7a5230';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(p.x + 5, p.y + 1); ctx.lineTo(p.x + 5, p.y + 1 - h);
  ctx.moveTo(p.x + 13, p.y - 2); ctx.lineTo(p.x + 13, p.y - 2 - h);
  ctx.moveTo(p.x + 5, p.y + 1 - h); ctx.lineTo(p.x + 13, p.y - 2 - h);
  if (prog >= (era >= 2 ? 0.3 : 0.45)) { ctx.moveTo(p.x + 5, p.y + 1 - h * 0.5); ctx.lineTo(p.x + 13, p.y - 2 - h * 0.5); }
  ctx.stroke();
  ctx.fillStyle = '#d9c28f'; // lashings
  ctx.fillRect(p.x + 4.2, p.y - h * 0.5, 1.6, 1);
  ctx.fillRect(p.x + 12.2, p.y - 3 - h * 0.5, 1.6, 1);
}

/**
 * Draw a period labourer for a construction worker / dispatched vehicle record.
 * @param {{animFrame?:number, progress?:number, paused?:boolean, dir?:number, vehicleType?:string}} w
 */
export function drawPeriodLabourer(ctx, px, py, w, era = 0) {
  if (!ctx || !w) return;
  const frozen = Boolean(w.paused) || isReduceMotion();
  const f = frozen ? 0 : (typeof w.animFrame === 'number' ? w.animFrame : Math.floor((Number(w.progress) || 0) * 60));
  const flip = w.dir === 8 || w.dir === 1;
  const swing = Math.sin(f * 0.25);
  // later eras: a small ox-sledge for hauling (vehicle types that haul)
  const hauler = era >= 2 && /dump|haul|mixer|bus|truck/i.test(String(w.vehicleType || ''));
  ctx.save();
  ctx.translate(px, py);
  if (flip) ctx.scale(-1, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(0, 1.5, 5, 2.2, 0, 0, Math.PI * 2); ctx.fill();
  if (hauler) {
    ctx.fillStyle = '#7c4a21'; ctx.fillRect(-9, -1, 10, 2.2);       // sledge
    ctx.fillStyle = '#9a6a3a'; ctx.fillRect(-8, -3, 8, 2);          // log load
    ctx.fillStyle = '#6b4a2e'; ctx.fillRect(7, -5, 7, 3.2);         // ox body
    ctx.fillRect(13, -6, 2.4, 2.4);
    ctx.strokeStyle = '#3f2a18'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(8, 0.6); ctx.moveTo(12, -2); ctx.lineTo(12, 0.6);
    ctx.moveTo(1, -1.5); ctx.lineTo(7, -3); ctx.stroke();
    ctx.translate(-2, 0);
  }
  // legs
  ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-0.8, -3.5); ctx.lineTo(-1.2 + swing * 0.8, 0.5); ctx.moveTo(0.8, -3.5); ctx.lineTo(1.2 - swing * 0.8, 0.5); ctx.stroke();
  // tunic (hide / linen)
  ctx.fillStyle = era >= 2 ? '#b99a68' : '#8a6a45';
  ctx.fillRect(-2, -8, 4, 5);
  // head + hair
  ctx.fillStyle = '#d9a77d'; ctx.beginPath(); ctx.arc(0, -10, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3b2a1a'; ctx.fillRect(-1.8, -12, 3.6, 1.2);
  // tool: stone hammer / digging stick that swings, or a carried log
  const carrying = /dump|haul|truck|bus|mixer/i.test(String(w.vehicleType || '')) || (Number(w.progress) || 0) > 0.66;
  ctx.lineWidth = 1.1;
  if (carrying) {
    ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-5, -11.6, 10, 2.2); // log on shoulder
    ctx.strokeStyle = '#d9a77d'; ctx.beginPath(); ctx.moveTo(1.5, -7); ctx.lineTo(2.5, -9.5); ctx.stroke();
  } else {
    const a = -0.9 + swing * 0.7;
    ctx.strokeStyle = '#6b4423';
    const ex = 2 + Math.cos(a) * 5.5, ey = -7 + Math.sin(a) * 5.5;
    ctx.beginPath(); ctx.moveTo(2, -7); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.fillStyle = '#8c877e';
    if ((f >> 4) % 2 === 0 || frozen) { ctx.fillRect(ex - 1.4, ey - 1.4, 2.8, 2.4); } // stone hammer head
  }
  ctx.restore();
}
