/**
 * Dedicated 2.5D Resource Node, Environment Prop & Battle VFX Models.
 *
 * Pure Canvas 2D procedural renderer with zero DOM globals and zero external
 * dependencies. All numeric inputs are guarded against NaN/Infinity, and every
 * ctx.save() is strictly paired with ctx.restore().
 *
 * Exports:
 *  - RESOURCE_MODEL_IDS
 *  - PROJECTILE_MODEL_IDS
 *  - drawResourceNodeModel(ctx, node, opts)
 *  - drawBattleProjectileModel(ctx, proj, opts)
 */

export const RESOURCE_MODEL_IDS = Object.freeze([
  'wood',
  'stone',
  'gold',
  'iron',
  'food',
  'oil',
]);

export const PROJECTILE_MODEL_IDS = Object.freeze([
  'arrow',
  'javelin',
  'boulder',
  'cannonball',
  'bullet',
  'sniper_trace',
  'rail_beam',
  'rocket',
  'flame_jet',
]);

const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Safe math & primitive helpers
// ---------------------------------------------------------------------------

function safeNum(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  const n = safeNum(v, min);
  return n < min ? min : n > max ? max : n;
}

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1) {
  const arx = Math.max(0.1, safeNum(rx, 1));
  const ary = Math.max(0.1, safeNum(ry, 1));
  ctx.beginPath();
  ctx.ellipse(safeNum(cx, 0), safeNum(cy, 0), arx, ary, 0, 0, TWO_PI);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(0.1, safeNum(lineWidth, 1));
    ctx.stroke();
  }
}

function drawRadialGlow(ctx, cx, cy, r, innerColor, outerColor) {
  const nr = Math.max(0.5, safeNum(r, 4));
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  const grad = ctx.createRadialGradient(x, y, nr * 0.08, x, y, nr);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, nr, 0, TWO_PI);
  ctx.fill();
}

function drawSparkle(ctx, cx, cy, size, color) {
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  const s = Math.max(0.4, safeNum(size, 2));
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s * 1.4);
  ctx.lineTo(x + s * 0.38, y - s * 0.38);
  ctx.lineTo(x + s * 1.4, y);
  ctx.lineTo(x + s * 0.38, y + s * 0.38);
  ctx.lineTo(x, y + s * 1.4);
  ctx.lineTo(x - s * 0.38, y + s * 0.38);
  ctx.lineTo(x - s * 1.4, y);
  ctx.lineTo(x - s * 0.38, y - s * 0.38);
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Resource Node Renderers
// ---------------------------------------------------------------------------

function drawTreeStump(ctx, x, y) {
  drawEllipse(ctx, x, y + 1.0, 3.2, 1.6, 'rgba(15,23,42,0.22)');
  ctx.fillStyle = '#6b4423';
  ctx.beginPath();
  ctx.moveTo(x - 2.4, y + 0.8);
  ctx.lineTo(x - 2.0, y - 2.2);
  ctx.lineTo(x + 2.0, y - 2.2);
  ctx.lineTo(x + 2.4, y + 0.8);
  ctx.closePath();
  ctx.fill();
  // Cut wood grain ring top
  drawEllipse(ctx, x, y - 2.2, 2.1, 1.0, '#d6b482', '#6b4423', 0.6);
  drawEllipse(ctx, x, y - 2.2, 0.9, 0.45, null, '#9a6b3e', 0.5);
}

function drawPineTree(ctx, x, y, h, r, sway) {
  // Shaded trunk
  ctx.strokeStyle = '#5c3416';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + sway * 0.35, y - h * 0.55);
  ctx.stroke();

  // 3 layered wind-swaying pine tiers
  const tiers = [
    { dy: 0.32, w: r * 1.05, th: h * 0.42, col: '#14532d' },
    { dy: 0.56, w: r * 0.86, th: h * 0.4, col: '#15803d' },
    { dy: 0.78, w: r * 0.62, th: h * 0.36, col: '#16a34a' },
  ];
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const sw = sway * (0.5 + i * 0.32);
    const by = y - h * t.dy;
    ctx.beginPath();
    ctx.moveTo(x + sw, by - t.th);
    ctx.lineTo(x + t.w + sw * 0.6, by);
    ctx.quadraticCurveTo(x + sw * 0.6, by + 1.8, x - t.w + sw * 0.6, by);
    ctx.closePath();
    ctx.fillStyle = t.col;
    ctx.fill();
    ctx.strokeStyle = '#052e16';
    ctx.lineWidth = 0.55;
    ctx.stroke();
  }
}

function drawOakTree(ctx, x, y, h, r, sway) {
  // Shaded bark trunk + root flare
  ctx.strokeStyle = '#6b3e1b';
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + sway * 0.35, y - h * 0.62);
  ctx.stroke();

  // Layered lush oak canopy puffs
  const cy = y - h * 0.85;
  drawEllipse(ctx, x - r * 0.45 + sway * 0.85, cy + 1.4, r * 0.68, r * 0.52, '#14532d');
  drawEllipse(ctx, x + r * 0.45 + sway * 0.85, cy + 1.2, r * 0.65, r * 0.5, '#166534');
  drawEllipse(ctx, x + sway, cy - 1.2, r * 0.84, r * 0.68, '#15803d', '#052e16', 0.6);
  // Sunlit crown highlight
  drawEllipse(ctx, x - r * 0.22 + sway * 1.05, cy - r * 0.28, r * 0.46, r * 0.34, '#22c55e');
}

function drawWoodNode(ctx, amountPct, timeSec) {
  // Soft forest floor shadow
  drawEllipse(ctx, 0, 2.5, 17, 8.5, 'rgba(15,23,42,0.24)');

  const grove = [
    { x: -7.5, y: -3.0, h: 15.0, r: 6.4, pine: true, phase: 0.2 },
    { x: 6.8, y: -2.2, h: 14.5, r: 6.2, pine: false, phase: 1.5 },
    { x: -1.5, y: 1.2, h: 17.5, r: 7.4, pine: false, phase: 2.6 },
    { x: 7.2, y: 3.4, h: 13.5, r: 5.8, pine: true, phase: 3.8 },
    { x: -8.2, y: 3.6, h: 13.0, r: 5.6, pine: true, phase: 4.7 },
  ];

  // Number of standing trees shrinks smoothly as amountPct drops; felled ones become stumps
  const standing = Math.round(clamp(amountPct, 0, 1) * grove.length);
  for (let i = 0; i < grove.length; i++) {
    const tr = grove[i];
    if (i < standing) {
      const sway = Math.sin(timeSec * 1.85 + tr.phase) * 1.35;
      if (tr.pine) {
        drawPineTree(ctx, tr.x, tr.y, tr.h, tr.r, sway);
      } else {
        drawOakTree(ctx, tr.x, tr.y, tr.h, tr.r, sway);
      }
    } else {
      drawTreeStump(ctx, tr.x, tr.y);
    }
  }
}

function drawFacetedBoulder(ctx, cx, cy, rx, ry, h, topCol, leftCol, rightCol) {
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy + ry * 0.2);
  ctx.lineTo(cx - rx * 0.65, cy - h * 0.78);
  ctx.lineTo(cx + rx * 0.15, cy - h);
  ctx.lineTo(cx + rx * 0.88, cy - h * 0.42);
  ctx.lineTo(cx + rx, cy + ry * 0.25);
  ctx.lineTo(cx - rx * 0.12, cy + ry * 0.65);
  ctx.closePath();
  ctx.fillStyle = leftCol;
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.42)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Sunlit top chiseled facet
  ctx.beginPath();
  ctx.moveTo(cx - rx * 0.65, cy - h * 0.78);
  ctx.lineTo(cx + rx * 0.15, cy - h);
  ctx.lineTo(cx + rx * 0.52, cy - h * 0.34);
  ctx.lineTo(cx - rx * 0.28, cy - h * 0.22);
  ctx.closePath();
  ctx.fillStyle = topCol;
  ctx.fill();

  // Right shaded facet
  ctx.beginPath();
  ctx.moveTo(cx + rx * 0.52, cy - h * 0.34);
  ctx.lineTo(cx + rx * 0.88, cy - h * 0.42);
  ctx.lineTo(cx + rx, cy + ry * 0.25);
  ctx.lineTo(cx - rx * 0.12, cy + ry * 0.65);
  ctx.closePath();
  ctx.fillStyle = rightCol;
  ctx.fill();
}

function drawStoneNode(ctx, amountPct) {
  const s = 0.65 + 0.35 * Math.sqrt(clamp(amountPct, 0.08, 1));
  drawEllipse(ctx, 0, 3.0, 16 * s, 8.2 * s, 'rgba(15,23,42,0.28)');

  ctx.save();
  ctx.scale(s, s);
  // Rear granite boulder
  drawFacetedBoulder(ctx, -6.5, -1.8, 7.5, 4.8, 10.5, '#cbd5e1', '#94a3b8', '#64748b');
  // Main central stepped limestone block
  drawFacetedBoulder(ctx, 1.5, 1.2, 10.5, 6.2, 13.0, '#e2e8f0', '#94a3b8', '#475569');
  // Front-right companion boulder
  drawFacetedBoulder(ctx, 9.2, 3.2, 5.6, 3.6, 6.8, '#cbd5e1', '#94a3b8', '#64748b');
  // Scattered quarry pebbles
  drawEllipse(ctx, -10.5, 4.5, 2.2, 1.2, '#94a3b8', '#475569', 0.5);
  drawEllipse(ctx, -5.5, 6.0, 1.6, 0.9, '#cbd5e1', '#475569', 0.5);
  ctx.restore();
}

function drawGoldNode(ctx, amountPct, nightAlpha, timeSec) {
  const s = 0.65 + 0.35 * Math.sqrt(clamp(amountPct, 0.08, 1));
  drawEllipse(ctx, 0, 3.0, 16 * s, 8.2 * s, 'rgba(15,23,42,0.28)');

  ctx.save();
  ctx.scale(s, s);
  // Quartz-and-gold rock outcrop
  drawFacetedBoulder(ctx, -5.5, -1.0, 7.2, 4.6, 9.8, '#e7e5e4', '#a8a29e', '#78716c');
  drawFacetedBoulder(ctx, 2.0, 1.4, 10.2, 6.0, 12.8, '#f5f5f4', '#b5aca0', '#78716c');

  // Rich embedded gold seams
  const veins = [
    { x: -4.2, y: -5.4, w: 3.6, h: 2.2 },
    { x: 1.4, y: -7.6, w: 4.2, h: 2.5 },
    { x: 4.8, y: -2.6, w: 3.8, h: 2.4 },
    { x: -1.5, y: -1.6, w: 3.4, h: 2.0 },
    { x: 7.2, y: 1.0, w: 2.8, h: 1.8 },
  ];
  for (const v of veins) {
    drawEllipse(ctx, v.x, v.y, v.w * 0.55, v.h * 0.55, '#eab308', '#854d0e', 0.5);
    drawEllipse(ctx, v.x - 0.4, v.y - 0.3, v.w * 0.28, v.h * 0.28, '#fef08a');
  }

  // Animated shimmering golden glints + warm night glint
  const glint1 = Math.max(0, Math.sin(timeSec * 3.4));
  const glint2 = Math.max(0, Math.sin(timeSec * 3.4 + 2.1));
  if (glint1 > 0.2) {
    drawSparkle(ctx, 1.5, -7.8, 2.8 * glint1, `rgba(254,249,195,${glint1.toFixed(3)})`);
  }
  if (glint2 > 0.2) {
    drawSparkle(ctx, -4.4, -5.4, 2.4 * glint2, `rgba(253,224,71,${glint2.toFixed(3)})`);
  }
  if (nightAlpha > 0.15) {
    drawRadialGlow(
      ctx,
      1.0,
      -4.0,
      12.5 * nightAlpha,
      `rgba(250,204,21,${(0.45 * nightAlpha).toFixed(3)})`,
      'rgba(234,179,8,0)',
    );
  }
  ctx.restore();
}

function drawIronNode(ctx, amountPct, timeSec) {
  const s = 0.65 + 0.35 * Math.sqrt(clamp(amountPct, 0.08, 1));
  drawEllipse(ctx, 0, 3.0, 16 * s, 8.2 * s, 'rgba(15,23,42,0.3)');

  ctx.save();
  ctx.scale(s, s);
  // Dark metallic iron-ore seam base boulders
  drawFacetedBoulder(ctx, -5.8, -1.2, 7.6, 4.8, 10.2, '#475569', '#334155', '#1e293b');
  drawFacetedBoulder(ctx, 2.2, 1.4, 10.4, 6.0, 12.4, '#64748b', '#334155', '#0f172a');

  // Faceted angular hematite crystal shards jutting out
  const crystals = [
    { x: -3.5, y: -6.2, dx: -2.4, dy: -5.4, w: 2.1 },
    { x: 1.8, y: -7.5, dx: 1.5, dy: -6.2, w: 2.4 },
    { x: 6.2, y: -2.2, dx: 4.0, dy: -4.2, w: 2.0 },
    { x: -0.5, y: -1.5, dx: -1.2, dy: -4.6, w: 1.8 },
  ];
  for (const c of crystals) {
    ctx.beginPath();
    ctx.moveTo(c.x - c.w, c.y);
    ctx.lineTo(c.x + c.dx, c.y + c.dy);
    ctx.lineTo(c.x + c.w, c.y);
    ctx.closePath();
    ctx.fillStyle = '#94a3b8';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.65;
    ctx.stroke();
    // Cool steel specular edge highlight
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(c.x - c.w * 0.4, c.y - 0.6);
    ctx.lineTo(c.x + c.dx, c.y + c.dy);
    ctx.stroke();
  }

  // Subtle rust-iron oxide accents & cold metallic glint
  drawEllipse(ctx, -1.5, 2.0, 3.0, 1.4, 'rgba(154,52,18,0.45)');
  const sheen = Math.max(0, Math.sin(timeSec * 2.5 + 1.0));
  if (sheen > 0.35) {
    drawSparkle(ctx, 3.2, -13.2, 2.0 * sheen, `rgba(224,242,254,${(0.8 * sheen).toFixed(3)})`);
  }
  ctx.restore();
}

function drawFoodNode(ctx, amountPct, timeSec) {
  const ratio = clamp(amountPct, 0.1, 1);
  drawEllipse(ctx, 0, 2.8, 16.5, 8.2, 'rgba(15,23,42,0.22)');

  // Lush swaying golden wheat stalks on left half
  const stalkCount = Math.max(3, Math.round(ratio * 8));
  for (let i = 0; i < stalkCount; i++) {
    const sx = -11.5 + (i % 4) * 3.1 + Math.floor(i / 4) * 1.4;
    const sy = 2.8 - Math.floor(i / 4) * 2.8;
    const sway = Math.sin(timeSec * 2.6 + i * 0.65) * 2.2;
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + sway * 0.5, sy - 5.5, sx + sway, sy - 10.5);
    ctx.stroke();
    // Golden wheat ear head
    drawEllipse(ctx, sx + sway, sy - 11.0, 1.3, 2.4, '#facc15', '#a16207', 0.45);
  }

  // Wild berry shrubs on right/front
  const bushSway = Math.sin(timeSec * 2.1) * 0.7;
  drawEllipse(ctx, 3.5 + bushSway, 1.5, 7.8, 5.2, '#15803d', '#052e16', 0.65);
  drawEllipse(ctx, 8.2 + bushSway, 2.4, 5.8, 4.2, '#166534', '#052e16', 0.6);
  drawEllipse(ctx, 5.4 + bushSway, -1.8, 6.8, 4.8, '#16a34a', '#052e16', 0.6);

  // Bright red berries
  const berries = [
    [1.2, 0.5], [4.5, -2.5], [7.8, 0.2], [9.5, 2.6],
    [3.8, 2.5], [6.5, -3.2], [2.2, -2.2], [8.2, 3.4],
  ];
  const bCount = Math.max(2, Math.ceil(ratio * berries.length));
  for (let i = 0; i < bCount; i++) {
    const [bx, by] = berries[i];
    drawEllipse(ctx, bx + bushSway, by, 1.45, 1.45, '#ef4444', '#7f1d1d', 0.4);
    drawEllipse(ctx, bx + bushSway - 0.35, by - 0.35, 0.45, 0.45, '#fecaca');
  }
}

function drawOilNode(ctx, amountPct, nightAlpha, timeSec) {
  // Dark bubbling crude-oil seep pool
  drawEllipse(ctx, 0, 2.2, 16.5, 8.6, '#090d16', '#334155', 1.0);
  // Iridescent petroleum sheen rings
  drawEllipse(ctx, -2.5, 1.4, 10.5, 4.8, 'rgba(99,102,241,0.2)');
  drawEllipse(ctx, 3.2, 2.8, 8.0, 3.4, 'rgba(20,184,166,0.18)');

  // Animated crude oil bubbles popping on surface
  for (let i = 0; i < 3; i++) {
    const bp = (timeSec * 0.85 + i * 0.33) % 1;
    const bx = -6.5 + i * 6.5;
    const by = 2.6 + (i % 2 === 0 ? -0.8 : 1.0) - bp * 1.4;
    const br = 1.0 + bp * 2.2;
    drawEllipse(ctx, bx, by, br, br * 0.6, null, `rgba(148,163,184,${(0.7 * (1 - bp)).toFixed(3)})`, 0.8);
  }

  // Smoothly bobbing wooden/steel pumpjack silhouette beside/over seep
  const rockAngle = Math.sin(timeSec * 2.4) * (0.28 * (0.4 + 0.6 * clamp(amountPct, 0, 1)));
  ctx.save();
  ctx.translate(1.5, -1.5);

  // Steel/timber A-frame Samson post
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-4.5, 3.0);
  ctx.lineTo(0, -11.5);
  ctx.lineTo(4.5, 3.0);
  ctx.stroke();
  // Crossbar
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-2.8, -2.5);
  ctx.lineTo(2.8, -2.5);
  ctx.stroke();

  // Polished wellhead rod going down into oil seep
  const rodTopY = -11.5 + Math.sin(rockAngle) * 8.5;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-8.2, rodTopY);
  ctx.lineTo(-8.2, 3.8);
  ctx.stroke();

  // Rocking walking beam & horsehead
  ctx.save();
  ctx.translate(0, -11.5);
  ctx.rotate(rockAngle);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-8.5, 0);
  ctx.lineTo(7.5, 0);
  ctx.stroke();
  // Curved pumpjack horsehead on left tip
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.moveTo(-8.2, -3.4);
  ctx.quadraticCurveTo(-11.2, 0, -8.2, 3.4);
  ctx.lineTo(-6.2, 1.5);
  ctx.lineTo(-6.2, -1.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Counterweight on right end
  drawEllipse(ctx, 7.6, 0.4, 2.2, 1.6, '#1e293b', '#64748b', 0.6);
  ctx.restore();

  // Subtle red industrial warning beacon at night
  if (nightAlpha > 0.15) {
    const blink = Math.sin(timeSec * 5.0) > 0 ? 1 : 0.35;
    drawRadialGlow(
      ctx,
      0,
      -13.2,
      6.5 * nightAlpha * blink,
      `rgba(239,68,68,${(0.85 * nightAlpha * blink).toFixed(3)})`,
      'rgba(239,68,68,0)',
    );
    drawEllipse(ctx, 0, -13.2, 1.0, 1.0, '#fecaca');
  }

  ctx.restore();
}

/**
 * Draw a detailed 2.5D resource node at `(opts.x, opts.y)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} node - `{ type, resourceType, amount, maxAmount }`
 * @param {{
 *   x?: number,
 *   y?: number,
 *   scale?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 *   amountPct?: number,
 * }} [opts]
 */
export function drawResourceNodeModel(ctx, node, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);

  let amountPct = opts?.amountPct;
  if (!Number.isFinite(amountPct)) {
    const maxAmt = Number.isFinite(node?.maxAmount) && node.maxAmount > 0 ? node.maxAmount : 100;
    const amt = Number.isFinite(node?.amount) ? Math.max(0, node.amount) : maxAmt;
    amountPct = clamp(amt / maxAmt, 0, 1);
  } else {
    amountPct = clamp(amountPct, 0, 1);
  }

  const type = node?.type || node?.resourceType || 'wood';

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  switch (type) {
    case 'wood':
      drawWoodNode(ctx, amountPct, timeSec);
      break;
    case 'stone':
      drawStoneNode(ctx, amountPct);
      break;
    case 'gold':
      drawGoldNode(ctx, amountPct, nightAlpha, timeSec);
      break;
    case 'iron':
      drawIronNode(ctx, amountPct, timeSec);
      break;
    case 'food':
      drawFoodNode(ctx, amountPct, timeSec);
      break;
    case 'oil':
      drawOilNode(ctx, amountPct, nightAlpha, timeSec);
      break;
    default:
      drawStoneNode(ctx, amountPct);
      break;
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Battle Projectile VFX Renderers
// ---------------------------------------------------------------------------

/**
 * Normalize legacy or game-specific projectile kind aliases onto the 9 canonical
 * `PROJECTILE_MODEL_IDS`.
 */
function normalizeProjectileKind(rawKind) {
  const k = typeof rawKind === 'string' ? rawKind.toLowerCase() : 'arrow';
  if (PROJECTILE_MODEL_IDS.includes(k)) return k;
  if (k === 'laser' || k === 'beam' || k === 'plasma' || k === 'railgun') return 'rail_beam';
  if (k === 'musket' || k === 'tracer' || k === 'tank_shell' || k === 'rifle') return 'bullet';
  if (k === 'sniper') return 'sniper_trace';
  if (k === 'shell' || k === 'artillery' || k === 'bombard') return 'cannonball';
  if (k === 'rock' || k === 'trebuchet' || k === 'catapult' || k === 'fire_rock') return 'boulder';
  if (k === 'missile' || k === 'bazooka' || k === 'sam') return 'rocket';
  if (k === 'flame' || k === 'flamethrower' || k === 'fire') return 'flame_jet';
  return 'arrow';
}

/**
 * Draw a crisp 2.5D battle projectile VFX centered at `(opts.x, opts.y)` oriented
 * along `opts.angle` (radians).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} proj - `{ kind, type, color }`
 * @param {{
 *   x?: number,
 *   y?: number,
 *   angle?: number,
 *   scale?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 * }} [opts]
 */
export function drawBattleProjectileModel(ctx, proj, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const angle = safeNum(opts?.angle, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);
  const kind = normalizeProjectileKind(proj?.kind || proj?.type || 'arrow');
  const accentColor = typeof proj?.color === 'string' && proj.color.length > 0 ? proj.color : '#f8fafc';

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  switch (kind) {
    case 'arrow': {
      // Crisp air motion streak
      ctx.strokeStyle = 'rgba(248,250,252,0.42)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-14.0, 0);
      ctx.lineTo(-4.8, 0);
      ctx.stroke();

      // Wooden shaft
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-5.0, 0);
      ctx.lineTo(5.0, 0);
      ctx.stroke();

      // Steel broadhead tip
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(4.6, -1.5);
      ctx.lineTo(8.2, 0);
      ctx.lineTo(4.6, 1.5);
      ctx.closePath();
      ctx.fill();

      // Feathered fletching
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-4.2, 0);
      ctx.lineTo(-6.8, -1.9);
      ctx.moveTo(-4.2, 0);
      ctx.lineTo(-6.8, 1.9);
      ctx.stroke();
      break;
    }

    case 'javelin': {
      // Aerodynamic motion lines
      ctx.strokeStyle = 'rgba(248,250,252,0.36)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-17.0, -0.8);
      ctx.lineTo(-7.5, -0.8);
      ctx.moveTo(-15.5, 0.9);
      ctx.lineTo(-7.5, 0.9);
      ctx.stroke();

      // Heavy throwing spear shaft
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(-7.5, 0);
      ctx.lineTo(7.2, 0);
      ctx.stroke();
      // Leather grip wrap
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(-1.8, 0);
      ctx.lineTo(1.2, 0);
      ctx.stroke();
      // Leaf-shaped bronze/iron spearhead
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(6.8, -1.8);
      ctx.lineTo(11.8, 0);
      ctx.lineTo(6.8, 1.8);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'boulder': {
      // Flaming trebuchet rock + orange fire trail
      const flicker = 0.85 + 0.15 * Math.sin(timeSec * 22.0);
      // Trailing fire & smoke
      drawEllipse(ctx, -11.5, 0, 5.2, 3.0, 'rgba(148,163,184,0.35)');
      ctx.beginPath();
      ctx.moveTo(2.0, -4.0);
      ctx.quadraticCurveTo(-7.5, -5.2 * flicker, -14.5 * flicker, 0);
      ctx.quadraticCurveTo(-7.5, 5.2 * flicker, 2.0, 4.0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(249,115,22,0.82)';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(1.0, -2.4);
      ctx.quadraticCurveTo(-5.0, -2.8 * flicker, -9.5 * flicker, 0);
      ctx.quadraticCurveTo(-5.0, 2.8 * flicker, 1.0, 2.4);
      ctx.closePath();
      ctx.fillStyle = 'rgba(254,240,138,0.92)';
      ctx.fill();

      drawRadialGlow(
        ctx,
        0,
        0,
        (9.5 + nightAlpha * 6.5) * flicker,
        'rgba(251,146,60,0.65)',
        'rgba(234,88,12,0)',
      );
      // Craggy tumbling stone boulder
      ctx.save();
      ctx.rotate(timeSec * 6.0);
      ctx.beginPath();
      ctx.moveTo(-3.8, -1.6);
      ctx.lineTo(-1.2, -4.2);
      ctx.lineTo(3.2, -3.0);
      ctx.lineTo(4.2, 1.4);
      ctx.lineTo(0.8, 4.0);
      ctx.lineTo(-3.2, 2.8);
      ctx.closePath();
      ctx.fillStyle = '#57534e';
      ctx.fill();
      ctx.strokeStyle = '#292524';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'cannonball': {
      // Dark black-powder smoke puffs trailing behind
      for (let i = 1; i <= 3; i++) {
        const rad = 2.2 + i * 0.9;
        drawEllipse(ctx, -i * 4.4, Math.sin(timeSec * 10 + i) * 0.8, rad, rad * 0.85, `rgba(148,163,184,${(0.45 - i * 0.1).toFixed(3)})`);
      }
      // Heavy cast-iron sphere
      drawEllipse(ctx, 0, 0, 3.4, 3.4, '#1e293b', '#64748b', 0.8);
      drawEllipse(ctx, -1.0, -1.0, 1.1, 1.1, '#94a3b8');
      // Glowing fuse spark
      drawRadialGlow(ctx, -3.0, 0, 4.5 + nightAlpha * 3.0, 'rgba(254,240,138,0.9)', 'rgba(249,115,22,0)');
      break;
    }

    case 'bullet': {
      // Golden tracer streak
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(251,191,36,0.85)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-14.0, 0);
      ctx.lineTo(2.5, 0);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-6.5, 0);
      ctx.lineTo(3.0, 0);
      ctx.stroke();

      drawRadialGlow(ctx, 2.5, 0, 4.0 + nightAlpha * 2.5, 'rgba(254,249,195,0.9)', 'rgba(245,158,11,0)');
      break;
    }

    case 'sniper_trace': {
      // Long crisp supersonic white-gold vapor line
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(254,240,138,0.58)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-34.0, 0);
      ctx.lineTo(6.0, 0);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-26.0, 0);
      ctx.lineTo(6.5, 0);
      ctx.stroke();

      // Supersonic shock rings
      ctx.strokeStyle = 'rgba(254,249,195,0.65)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(-8.0, 0, 1.2, 3.2, 0, 0, TWO_PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(-18.0, 0, 1.0, 2.4, 0, 0, TWO_PI);
      ctx.stroke();
      break;
    }

    case 'rail_beam': {
      // Glowing cyan plasma bolt + hot white core
      const pulse = 0.88 + 0.12 * Math.sin(timeSec * 30.0);
      const beamCol = accentColor !== '#f8fafc' ? accentColor : '#22d3ee';
      ctx.lineCap = 'round';
      ctx.strokeStyle = beamCol;
      ctx.globalAlpha = clamp(safeNum(ctx.globalAlpha, 1) * 0.42, 0, 1);
      ctx.lineWidth = (7.2 + nightAlpha * 2.4) * pulse;
      ctx.beginPath();
      ctx.moveTo(-22.0, 0);
      ctx.lineTo(10.0, 0);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.2 * pulse;
      ctx.beginPath();
      ctx.moveTo(-20.0, 0);
      ctx.lineTo(10.0, 0);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-16.0, 0);
      ctx.lineTo(10.5, 0);
      ctx.stroke();

      drawRadialGlow(ctx, 10.0, 0, 7.5 + nightAlpha * 4.5, 'rgba(224,242,254,0.95)', 'rgba(34,211,238,0)');
      break;
    }

    case 'rocket': {
      // Trailing white exhaust smoke puffs
      for (let i = 1; i <= 3; i++) {
        const rad = 2.0 + i * 1.1;
        drawEllipse(ctx, -9.0 - i * 4.5, Math.sin(timeSec * 16 + i) * 1.0, rad, rad * 0.78, `rgba(226,232,240,${(0.5 - i * 0.12).toFixed(3)})`);
      }
      // Fiery exhaust plume
      const flameLen = 7.5 + Math.sin(timeSec * 28.0) * 2.2;
      ctx.beginPath();
      ctx.moveTo(-6.2, -2.0);
      ctx.lineTo(-6.2 - flameLen, 0);
      ctx.lineTo(-6.2, 2.0);
      ctx.closePath();
      ctx.fillStyle = '#f97316';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-6.2, -1.1);
      ctx.lineTo(-6.2 - flameLen * 0.6, 0);
      ctx.lineTo(-6.2, 1.1);
      ctx.closePath();
      ctx.fillStyle = '#fef08a';
      ctx.fill();

      drawRadialGlow(ctx, -7.5, 0, 7.0 + nightAlpha * 4.0, 'rgba(253,224,71,0.8)', 'rgba(249,115,22,0)');

      // Tail stabilizing fins
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(-6.2, -1.6);
      ctx.lineTo(-8.2, -3.6);
      ctx.lineTo(-3.8, -1.6);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-6.2, 1.6);
      ctx.lineTo(-8.2, 3.6);
      ctx.lineTo(-3.8, 1.6);
      ctx.closePath();
      ctx.fill();

      // Missile fuselage & red warhead cone
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-6.2, -1.7, 10.5, 3.4);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(4.2, -1.7);
      ctx.lineTo(8.8, 0);
      ctx.lineTo(4.2, 1.7);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'flame_jet': {
      // Roaring orange/yellow/white-hot fire particles expanding along jet
      const count = 6;
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const px = -14.0 + t * 24.0;
        const py = Math.sin(timeSec * 18.0 + i * 1.9) * (1.2 + t * 2.6);
        const rad = 2.4 + t * 4.4;
        const col = t < 0.35
          ? 'rgba(254,249,195,0.92)'
          : t < 0.72
            ? 'rgba(251,146,60,0.82)'
            : 'rgba(220,38,38,0.62)';
        drawEllipse(ctx, px, py, rad * 1.15, rad * 0.85, col);
      }
      drawRadialGlow(
        ctx,
        2.0,
        0,
        13.0 + nightAlpha * 7.0,
        'rgba(254,240,138,0.72)',
        'rgba(234,88,12,0)',
      );
      break;
    }

    default:
      drawEllipse(ctx, 0, 0, 2.5, 2.5, '#fef08a');
      break;
  }

  ctx.restore();
}
