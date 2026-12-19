/**
 * Dedicated 2.5D Isometric Age of Empires Unit-Production Building Models.
 *
 * Self-contained procedural Canvas 2D renderer with zero DOM globals and zero
 * external dependencies. All numeric inputs are guarded against NaN/Infinity,
 * and every ctx.save() is strictly paired with ctx.restore().
 *
 * Supported building types:
 *  - archery_range   (Timber shooting gallery, bullseye targets, training arrows, night braziers)
 *  - siege_workshop  (Timber-and-stone hangar, animated hoist crane, spare siege wheels, chimney smoke)
 *  - monastery       (Arched stone sanctuary, domed belfry, golden finial, stained-glass rose window)
 *  - castle          (4 crenellated corner turrets, central keep, iron portcullis, banners, torches)
 *  - gunsmith_armory (Brick-and-iron / modern steel arsenal, twin forge chimneys, glowing anvil doorway)
 *  - market          (Striped merchant awnings, spice/cloth/gold stalls, lanterns, coin shimmer)
 */

export const AOE_BUILDING_MODEL_TYPES = Object.freeze([
  'archery_range',
  'siege_workshop',
  'monastery',
  'castle',
  'gunsmith_armory',
  'market',
]);

const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Safe math & color helpers
// ---------------------------------------------------------------------------

function safeNum(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  const n = safeNum(v, min);
  return n < min ? min : n > max ? max : n;
}

function parseHexColor(hex) {
  if (typeof hex !== 'string') return [59, 130, 246];
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [59, 130, 246];
}

function shadeColor(hex, factor, alpha = 1) {
  const [r, g, b] = parseHexColor(hex);
  const f = safeNum(factor, 1);
  const nr = clamp(Math.round(r * f), 0, 255);
  const ng = clamp(Math.round(g * f), 0, 255);
  const nb = clamp(Math.round(b * f), 0, 255);
  const a = clamp(alpha, 0, 1);
  return a < 0.999 ? `rgba(${nr},${ng},${nb},${a.toFixed(3)})` : `rgb(${nr},${ng},${nb})`;
}

// ---------------------------------------------------------------------------
// Isometric 2.5D Primitives
// ---------------------------------------------------------------------------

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

function drawIsoDiamond(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 0.8) {
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  const dx1 = safeNum(rx, 10);
  const dy1 = dx1 * 0.5;
  const dx2 = -safeNum(ry, 10);
  const dy2 = safeNum(ry, 10) * 0.5;

  ctx.beginPath();
  ctx.moveTo(x - dx1 - dx2, y - dy1 - dy2); // N
  ctx.lineTo(x + dx1 - dx2, y + dy1 - dy2); // E
  ctx.lineTo(x + dx1 + dx2, y + dy1 + dy2); // S
  ctx.lineTo(x - dx1 + dx2, y - dy1 + dy2); // W
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(0.1, safeNum(lineWidth, 0.8));
    ctx.stroke();
  }
}

/**
 * Draw a 2:1 isometric prism centered at `(cx, cy)` with half-extents `(rx, ry)`
 * and vertical height `h`.
 */
function drawIsoPrism(ctx, cx, cy, rx, ry, h, topCol, leftCol, rightCol, strokeCol = 'rgba(15,23,42,0.38)') {
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  const dx1 = safeNum(rx, 8);
  const dy1 = dx1 * 0.5;
  const dx2 = -safeNum(ry, 8);
  const dy2 = safeNum(ry, 8) * 0.5;
  const vh = Math.max(0.1, safeNum(h, 8));

  const bxN = x - dx1 - dx2;
  const byN = y - dy1 - dy2;
  const bxE = x + dx1 - dx2;
  const byE = y + dy1 - dy2;
  const bxS = x + dx1 + dx2;
  const byS = y + dy1 + dy2;
  const bxW = x - dx1 + dx2;
  const byW = y - dy1 + dy2;

  // Left (SW) face
  ctx.beginPath();
  ctx.moveTo(bxW, byW);
  ctx.lineTo(bxS, byS);
  ctx.lineTo(bxS, byS - vh);
  ctx.lineTo(bxW, byW - vh);
  ctx.closePath();
  ctx.fillStyle = leftCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Right (SE) face
  ctx.beginPath();
  ctx.moveTo(bxS, byS);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(bxE, byE - vh);
  ctx.lineTo(bxS, byS - vh);
  ctx.closePath();
  ctx.fillStyle = rightCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Top face
  ctx.beginPath();
  ctx.moveTo(bxN, byN - vh);
  ctx.lineTo(bxE, byE - vh);
  ctx.lineTo(bxS, byS - vh);
  ctx.lineTo(bxW, byW - vh);
  ctx.closePath();
  ctx.fillStyle = topCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

/**
 * Draw an isometric gable/pitched roof sitting at height `baseH` above `(cx, cy)`.
 */
function drawIsoPitchedRoof(ctx, cx, cy, rx, ry, baseH, ridgeH, frontSlopeCol, gableCol, ridgeCol = 'rgba(15,23,42,0.4)') {
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0) - safeNum(baseH, 0);
  const dx1 = safeNum(rx, 8);
  const dy1 = dx1 * 0.5;
  const dx2 = -safeNum(ry, 8);
  const dy2 = safeNum(ry, 8) * 0.5;
  const rh = Math.max(0.5, safeNum(ridgeH, 6));

  const nX = x - dx1 - dx2;
  const nY = y - dy1 - dy2;
  const eX = x + dx1 - dx2;
  const eY = y + dy1 - dy2;
  const sX = x + dx1 + dx2;
  const sY = y + dy1 + dy2;
  const wX = x - dx1 + dx2;
  const wY = y - dy1 + dy2;

  // Ridge runs along the rx axis (NW-SE midpoint -> NE-SW midpoint)
  const rStartX = (nX + wX) * 0.5;
  const rStartY = (nY + wY) * 0.5 - rh;
  const rEndX = (eX + sX) * 0.5;
  const rEndY = (eY + sY) * 0.5 - rh;

  // Far slope (N-E-ridge)
  ctx.beginPath();
  ctx.moveTo(nX, nY);
  ctx.lineTo(eX, eY);
  ctx.lineTo(rEndX, rEndY);
  ctx.lineTo(rStartX, rStartY);
  ctx.closePath();
  ctx.fillStyle = shadeColor('#475569', 0.9);
  ctx.fill();

  // Front visible slope (W-S-ridge)
  ctx.beginPath();
  ctx.moveTo(wX, wY);
  ctx.lineTo(sX, sY);
  ctx.lineTo(rEndX, rEndY);
  ctx.lineTo(rStartX, rStartY);
  ctx.closePath();
  ctx.fillStyle = frontSlopeCol;
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.35)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // SE Gable triangle (S-E-rEnd)
  ctx.beginPath();
  ctx.moveTo(sX, sY);
  ctx.lineTo(eX, eY);
  ctx.lineTo(rEndX, rEndY);
  ctx.closePath();
  ctx.fillStyle = gableCol;
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.35)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Ridge cap beam
  ctx.strokeStyle = ridgeCol;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(rStartX, rStartY);
  ctx.lineTo(rEndX, rEndY);
  ctx.stroke();
}

function drawBanner(ctx, x, y, poleH, teamColor, timeSec, size = 1) {
  const px = safeNum(x, 0);
  const py = safeNum(y, 0);
  const ph = Math.max(3, safeNum(poleH, 10));
  const sz = Math.max(0.5, safeNum(size, 1));
  const wave = Math.sin(timeSec * 5.2 + px * 0.3) * 1.6 * sz;

  // Pole
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.1 * sz;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, py - ph);
  ctx.stroke();

  // Finial
  drawEllipse(ctx, px, py - ph - 0.5, 1.0 * sz, 1.0 * sz, '#eab308');

  // Fluttering pennant
  const topY = py - ph + 0.6;
  ctx.beginPath();
  ctx.moveTo(px, topY);
  ctx.quadraticCurveTo(px + 4.5 * sz, topY + wave * 0.6, px + 8.5 * sz, topY + 1.4 * sz + wave);
  ctx.lineTo(px + 5.8 * sz, topY + 2.8 * sz + wave * 0.6);
  ctx.lineTo(px + 8.2 * sz, topY + 4.2 * sz + wave * 0.8);
  ctx.quadraticCurveTo(px + 4.0 * sz, topY + 3.8 * sz + wave * 0.3, px, topY + 4.4 * sz);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = shadeColor(teamColor, 0.68);
  ctx.lineWidth = 0.55;
  ctx.stroke();
}

function drawSmokePlume(ctx, x, y, timeSec, intensity = 1, seed = 0) {
  const count = intensity > 1.2 ? 5 : 3;
  for (let i = 0; i < count; i++) {
    const phase = ((timeSec * (0.45 * intensity) + i / count + seed) % 1);
    const px = safeNum(x, 0) + Math.sin(phase * 4.5 + seed * 3) * 3.0 + phase * 6.5;
    const py = safeNum(y, 0) - phase * (16.0 * intensity);
    const rad = 1.8 + phase * 3.8;
    const alpha = Math.sin(phase * Math.PI) * 0.42;
    drawEllipse(ctx, px, py, rad, rad * 0.78, `rgba(148,163,184,${clamp(alpha, 0, 0.55).toFixed(3)})`);
  }
}

function drawFlameGlow(ctx, x, y, radius, nightAlpha, timeSec, alwaysLit = false) {
  const strength = alwaysLit ? Math.max(0.6, nightAlpha) : nightAlpha;
  if (strength <= 0.15) return;
  const flicker = 0.86 + 0.14 * Math.sin(timeSec * 14.0 + x * 0.7);
  const r = Math.max(1.5, safeNum(radius, 7)) * flicker;
  drawRadialGlow(
    ctx,
    x,
    y,
    r,
    `rgba(253,224,71,${clamp(0.75 * strength, 0, 0.95).toFixed(3)})`,
    'rgba(249,115,22,0)',
  );
  drawEllipse(ctx, x, y, r * 0.18, r * 0.24, '#fef9c3');
}

// ---------------------------------------------------------------------------
// 1. ARCHERY RANGE
// ---------------------------------------------------------------------------

function drawArcheryRange(ctx, teamColor, nightAlpha, timeSec, isTraining) {
  const darkTeam = shadeColor(teamColor, 0.7);
  const lightTeam = shadeColor(teamColor, 1.22);

  // Dirt range courtyard footprint
  drawIsoDiamond(ctx, 0, 2, 24, 21, '#a6895b', '#6b5332', 0.9);
  // Trampled shooting lane strips
  ctx.strokeStyle = 'rgba(107,83,50,0.35)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-12, -1);
  ctx.lineTo(10, 10);
  ctx.moveTo(-6, -4);
  ctx.lineTo(16, 7);
  ctx.stroke();

  // Timber shooting gallery along NW edge
  drawIsoPrism(ctx, -7, -6, 12, 6, 11, '#7c5333', '#6b4423', '#4f3118');
  // Dark recessed firing bays on SE face of gallery
  ctx.fillStyle = '#1e1610';
  ctx.beginPath();
  ctx.moveTo(-2, -1);
  ctx.lineTo(4, -4);
  ctx.lineTo(4, -10.5);
  ctx.lineTo(-2, -7.5);
  ctx.closePath();
  ctx.fill();
  // Vertical timber bay posts
  ctx.strokeStyle = '#9a6b3e';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -2);
  ctx.lineTo(0, -8.5);
  ctx.moveTo(2, -3);
  ctx.lineTo(2, -9.5);
  ctx.stroke();

  // Pitched shingle roof over gallery
  drawIsoPitchedRoof(ctx, -7, -6, 13.2, 7.2, 11, 7.5, '#8c5a2b', '#6b4423', teamColor);
  // Team-colored awning trim along front eave
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-17, -11.5);
  ctx.lineTo(2, -2);
  ctx.stroke();

  // Fluttering pennants on gallery roof ends
  drawBanner(ctx, -13, -21, 9, teamColor, timeSec, 0.85);
  drawBanner(ctx, -1, -15, 9, teamColor, timeSec + 0.8, 0.85);

  // 3 Painted red/white bullseye targets along SE range edge
  const targets = [
    { x: 4, y: 10 },
    { x: 11, y: 6.5 },
    { x: 17.5, y: 3.2 },
  ];
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    // Wooden A-frame stand
    ctx.strokeStyle = '#5c3d28';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(t.x - 1.5, t.y + 1.0);
    ctx.lineTo(t.x, t.y - 6.0);
    ctx.lineTo(t.x + 2.2, t.y + 0.8);
    ctx.stroke();
    // Concentric bullseye disc
    drawEllipse(ctx, t.x, t.y - 4.4, 2.8, 3.3, '#f8fafc', '#5c3d28', 0.7);
    drawEllipse(ctx, t.x, t.y - 4.4, 1.9, 2.2, '#ef4444');
    drawEllipse(ctx, t.x, t.y - 4.4, 1.0, 1.2, '#f8fafc');
    drawEllipse(ctx, t.x, t.y - 4.4, 0.45, 0.55, '#dc2626');
    // Embedded practice arrows stuck in target
    ctx.strokeStyle = '#d6d3d1';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(t.x - 0.4, t.y - 4.6);
    ctx.lineTo(t.x - 3.6, t.y - 6.4);
    ctx.stroke();
    ctx.strokeStyle = i === 1 ? lightTeam : '#ef4444';
    ctx.beginPath();
    ctx.moveTo(t.x - 3.2, t.y - 6.2);
    ctx.lineTo(t.x - 4.2, t.y - 6.8);
    ctx.stroke();
  }

  // Animated target practice arrow glint when isTraining
  if (isTraining) {
    const p = (timeSec * 1.8) % 1;
    const tIdx = Math.floor(timeSec * 1.8) % targets.length;
    const tgt = targets[tIdx];
    const startX = -1;
    const startY = -6;
    const endX = tgt.x;
    const endY = tgt.y - 4.4;
    if (p < 0.72) {
      const f = p / 0.72;
      const ax = startX + (endX - startX) * f;
      const ay = startY + (endY - startY) * f - Math.sin(f * Math.PI) * 5.0;
      const bx = startX + (endX - startX) * Math.max(0, f - 0.16);
      const by = startY + (endY - startY) * Math.max(0, f - 0.16) - Math.sin(Math.max(0, f - 0.16) * Math.PI) * 5.0;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(ax, ay);
      ctx.stroke();
    } else {
      // Impact glint burst on bullseye
      const g = 1 - (p - 0.72) / 0.28;
      drawRadialGlow(ctx, endX, endY, 5.5 * g, `rgba(254,249,195,${(0.85 * g).toFixed(3)})`, 'rgba(250,204,21,0)');
    }
  }

  // Warm iron braziers at night
  const braziers = [{ x: -13, y: 1.5 }, { x: 4, y: -6.5 }];
  for (const b of braziers) {
    drawEllipse(ctx, b.x, b.y, 1.9, 1.2, '#334155', '#0f172a', 0.7);
    drawFlameGlow(ctx, b.x, b.y - 1.2, 9.5, nightAlpha, timeSec, false);
  }
  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, -1, -5, 8.0, `rgba(251,146,60,${(0.32 * nightAlpha).toFixed(3)})`, 'rgba(251,146,60,0)');
  }
  // Suppress unused variable warning for darkTeam
  ctx.fillStyle = darkTeam;
  ctx.fillRect(-16, -2, 0.1, 0.1);
}

// ---------------------------------------------------------------------------
// 2. SIEGE WORKSHOP
// ---------------------------------------------------------------------------

function drawLeaningWheel(ctx, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.65, 1);
  drawEllipse(ctx, 0, 0, r, r, null, '#475569', 1.6);
  drawEllipse(ctx, 0, 0, r - 1.0, r - 1.0, null, '#784c2a', 1.2);
  ctx.strokeStyle = '#9a6b3e';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * (r - 1.2), Math.sin(a) * (r - 1.2));
    ctx.stroke();
  }
  drawEllipse(ctx, 0, 0, 1.2, 1.2, '#334155');
  ctx.restore();
}

function drawSiegeWorkshop(ctx, teamColor, nightAlpha, timeSec, isTraining) {
  // Cobblestone & timber workyard
  drawIsoDiamond(ctx, 0, 2, 24, 22, '#78716c', '#44403c', 0.9);

  // Heavy stone-and-timber workshop hangar
  drawIsoPrism(ctx, -3, -2, 15, 13, 14, '#78716c', '#948b80', '#6b645c');
  // Timber cross-bracing beams on walls
  ctx.strokeStyle = '#5c3d28';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-16, -5);
  ctx.lineTo(-3, 2);
  ctx.moveTo(-3, -12);
  ctx.lineTo(-16, -5);
  ctx.stroke();

  // Wide reinforced hangar double doors on SE face
  ctx.fillStyle = '#3b2618';
  ctx.beginPath();
  ctx.moveTo(-1, 2);
  ctx.lineTo(8, -2.5);
  ctx.lineTo(8, -11.5);
  ctx.lineTo(-1, -7);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#784c2a';
  ctx.lineWidth = 1.0;
  ctx.stroke();
  // Door center seam & iron straps
  ctx.strokeStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(3.5, -0.2);
  ctx.lineTo(3.5, -9.2);
  ctx.stroke();

  // Warm interior glow at night
  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, 3.5, -4.0, 10.5 * nightAlpha, `rgba(251,146,60,${(0.55 * nightAlpha).toFixed(3)})`, 'rgba(251,146,60,0)');
  }

  // Heavy slate pitched roof
  drawIsoPitchedRoof(ctx, -3, -2, 16.2, 14.2, 14, 9.5, '#475569', '#6b4423', teamColor);

  // Stone forge chimney + puffing smoke
  drawIsoPrism(ctx, -11, -10, 3.0, 3.0, 23, '#94a3b8', '#64748b', '#475569');
  drawSmokePlume(ctx, -11, -33, timeSec, isTraining ? 1.55 : 0.95, 0.2);

  // Tall wooden hoist crane extending from front-right corner (swings slowly when isTraining)
  const craneSwing = isTraining ? Math.sin(timeSec * 1.4) * 0.24 : 0;
  const hoistDrop = isTraining ? Math.sin(timeSec * 2.1) * 2.4 : 0;
  ctx.save();
  ctx.translate(10, -2);
  // Vertical crane mast
  ctx.strokeStyle = '#5c3d28';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(0, -24);
  ctx.stroke();
  // Swinging jib arm
  ctx.save();
  ctx.translate(0, -22);
  ctx.rotate(craneSwing);
  ctx.strokeStyle = '#784c2a';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(-4, 2);
  ctx.lineTo(11, -5);
  ctx.stroke();
  // Diagonal brace
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 6);
  ctx.lineTo(7, -3);
  ctx.stroke();
  // Pulley rope + suspended siege timber beam
  const ropeEndY = 7.5 + hoistDrop;
  ctx.strokeStyle = '#d6d3d1';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(10.2, -4.6);
  ctx.lineTo(10.2, ropeEndY);
  ctx.stroke();
  drawEllipse(ctx, 10.2, -4.6, 1.3, 1.3, '#eab308', '#451a03', 0.5);
  // Suspended timber log
  ctx.strokeStyle = '#9a6b3e';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6.5, ropeEndY + 1.0);
  ctx.lineTo(14.0, ropeEndY - 0.8);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Spare spoked siege wheels leaning against the left wall
  drawLeaningWheel(ctx, -11, 4.5, 4.6);
  drawLeaningWheel(ctx, -6.5, 6.8, 4.6);

  // Team banner on workshop roof
  drawBanner(ctx, -3, -25, 10, teamColor, timeSec, 0.9);
}

// ---------------------------------------------------------------------------
// 3. MONASTERY
// ---------------------------------------------------------------------------

function drawMonastery(ctx, teamColor, nightAlpha, timeSec, isTraining) {
  const darkTeam = shadeColor(teamColor, 0.72);
  const lightTeam = shadeColor(teamColor, 1.22);

  // Flagstone sanctuary terrace
  drawIsoDiamond(ctx, 0, 2, 23, 21, '#cbd5e1', '#64748b', 0.9);
  drawIsoDiamond(ctx, 0, 1, 20, 18, '#e2e8f0', '#94a3b8', 0.6);

  // Arched cut-stone main sanctuary nave
  drawIsoPrism(ctx, 0, -1, 14, 11, 15, '#e2e8f0', '#cbd5e1', '#94a3b8');

  // Side buttresses & arched nave windows
  for (let i = 0; i < 3; i++) {
    const bx = -11 + i * 4.2;
    const by = 1.8 + i * 2.1;
    ctx.fillStyle = nightAlpha > 0.15 ? `rgba(253,224,71,${(0.75 * nightAlpha).toFixed(3)})` : '#334155';
    ctx.beginPath();
    ctx.arc(bx, by - 8.5, 1.5, Math.PI, 0);
    ctx.lineTo(bx + 1.5, by - 4.5);
    ctx.lineTo(bx - 1.5, by - 4.5);
    ctx.closePath();
    ctx.fill();
  }

  // Arched sanctuary entrance portal on SE facade
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(6.5, -2.0, 3.0, Math.PI, 0);
  ctx.lineTo(9.5, 2.2);
  ctx.lineTo(3.5, 5.0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Pitched nave roof accented in teamColor
  drawIsoPitchedRoof(ctx, 0, -1, 15.2, 12.2, 15, 8.5, teamColor, '#cbd5e1', '#eab308');

  // Glowing circular stained-glass rose window on SE gable
  const roseX = 6.5;
  const roseY = -12.8;
  if (nightAlpha > 0.15) {
    drawRadialGlow(
      ctx,
      roseX,
      roseY,
      11.5 * nightAlpha,
      `rgba(253,224,71,${(0.72 * nightAlpha).toFixed(3)})`,
      'rgba(249,115,22,0)',
    );
  }
  drawEllipse(ctx, roseX, roseY, 3.5, 3.8, '#1e293b', '#e2e8f0', 0.9);
  // Stained-glass petal segments
  const glassCols = ['#ef4444', '#3b82f6', '#facc15', '#a855f7', '#22c55e', '#f97316'];
  for (let i = 0; i < 6; i++) {
    const a1 = (i * TWO_PI) / 6;
    const a2 = ((i + 1) * TWO_PI) / 6;
    ctx.beginPath();
    ctx.moveTo(roseX, roseY);
    ctx.arc(roseX, roseY, 2.8, a1, a2);
    ctx.closePath();
    ctx.fillStyle = glassCols[i];
    ctx.fill();
  }
  drawEllipse(ctx, roseX, roseY, 1.0, 1.1, '#fef9c3');

  // Domed stone belfry tower rising from center-back
  drawIsoPrism(ctx, -3, -5, 6.2, 6.2, 28, '#f1f5f9', '#cbd5e1', '#94a3b8');
  // Open belfry arch with hanging bronze bell
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(-0.5, -26.5, 2.2, Math.PI, 0);
  ctx.lineTo(1.7, -22.5);
  ctx.lineTo(-2.7, -22.5);
  ctx.closePath();
  ctx.fill();
  drawEllipse(ctx, -0.5, -25.0, 1.2, 1.5, '#ca8a04');

  // Domed cupola roof
  ctx.beginPath();
  ctx.arc(-3, -33.0, 6.5, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = darkTeam;
  ctx.fill();
  ctx.strokeStyle = lightTeam;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Golden spire finial (cross/sunburst)
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-3, -39.2);
  ctx.lineTo(-3, -47.2);
  ctx.moveTo(-6.0, -44.2);
  ctx.lineTo(0.0, -44.2);
  ctx.stroke();
  drawEllipse(ctx, -3, -44.2, 1.3, 1.3, '#fef08a');

  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, -3, -44.2, 9.0 * nightAlpha, `rgba(254,240,138,${(0.65 * nightAlpha).toFixed(3)})`, 'rgba(250,204,21,0)');
  }

  // Soft golden ascending light motes when isTraining
  if (isTraining) {
    drawRadialGlow(ctx, -3, -36, 14.0, 'rgba(254,249,195,0.34)', 'rgba(250,204,21,0)');
    for (let i = 0; i < 6; i++) {
      const p = (timeSec * 0.75 + i / 6) % 1;
      const mx = -3 + Math.sin(timeSec * 2.2 + i * 1.4) * 9.5;
      const my = -16 - p * 30;
      const ma = Math.sin(p * Math.PI) * 0.9;
      ctx.fillStyle = `rgba(254,249,195,${clamp(ma, 0, 1).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(mx, my - 2.0);
      ctx.lineTo(mx + 1.5, my);
      ctx.lineTo(mx, my + 2.0);
      ctx.lineTo(mx - 1.5, my);
      ctx.closePath();
      ctx.fill();
    }
  }
}

// ---------------------------------------------------------------------------
// 4. CASTLE
// ---------------------------------------------------------------------------

function drawCrenellatedTurret(ctx, cx, cy, r, h, teamColor, timeSec, nightAlpha) {
  drawIsoPrism(ctx, cx, cy, r, r, h, '#e2e8f0', '#cbd5e1', '#94a3b8');
  // Crenellation merlons around turret parapet
  const merlons = [
    { dx: 0, dy: -r * 0.85 },
    { dx: r * 0.85, dy: 0 },
    { dx: 0, dy: r * 0.85 },
    { dx: -r * 0.85, dy: 0 },
  ];
  for (const m of merlons) {
    drawIsoPrism(ctx, cx + m.dx, cy + m.dy - h, r * 0.34, r * 0.34, 2.8, '#f1f5f9', '#cbd5e1', '#94a3b8', 'rgba(15,23,42,0.28)');
  }
  // Arrow slit
  ctx.fillStyle = nightAlpha > 0.15 ? `rgba(253,224,71,${(0.75 * nightAlpha).toFixed(3)})` : '#1e293b';
  ctx.fillRect(cx + r * 0.3, cy - h * 0.62, 1.3, 4.2);

  // Fluttering teamColor banner on turret
  drawBanner(ctx, cx, cy - h - 2.5, 9.5, teamColor, timeSec + cx * 0.1, 0.85);
}

/** Era IV-V (Sea Lanes & Star Forts): angled bastion fortress with sloped glacis and cannon embrasures. */
function drawStarFort(ctx, teamColor, nightAlpha, timeSec) {
  const ink = 'rgba(15,23,42,0.5)';
  // Earthen glacis + moat-edge ring
  drawIsoDiamond(ctx, 0, 4, 29, 27, '#6b7a4a', '#3f4a2b', 1.0);
  drawIsoDiamond(ctx, 0, 2, 25, 23, '#9a9a8c', '#4b5563', 0.9);
  // Star outline: four corner bastions (arrowhead points) joined by curtain walls
  const pts = [[0, -22], [8, -9], [26, 2], [8, 11], [0, 24], [-8, 11], [-26, 2], [-8, -9]];
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    const sy = py * 0.5 + 2;
    if (i === 0) ctx.moveTo(px, sy); else ctx.lineTo(px, sy);
  });
  ctx.closePath();
  ctx.fillStyle = '#b8b2a0'; ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 1.2; ctx.stroke();
  // Low sloped masonry walls (faces)
  drawIsoPrism(ctx, 0, 3, 21, 18, 6, '#d6d0bc', '#a39e8a', '#7c7766');
  for (const [bx, by] of [[0, -9], [-22, 1], [22, 1], [0, 13]]) {
    drawIsoPrism(ctx, bx, by, 6, 5, 8, '#cfc9b4', '#9c967f', '#756f5b');
    // cannon embrasure
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(bx - 1.2, by - 1, 2.4, 1.8);
  }
  for (const ex of [-12, -6, 6, 12]) { ctx.fillStyle = '#1f2937'; ctx.fillRect(ex - 1, 1, 2, 1.6); }
  // Inner brick keep
  drawIsoPrism(ctx, 0, 0, 10, 9, 14, '#d7a38a', '#b4533c', '#8f3f2e');
  drawIsoPitchedRoof(ctx, 0, 0, 10, 9, 14, 6, '#475569', '#334155');
  ctx.fillStyle = '#fde68a';
  ctx.globalAlpha = 0.5 + 0.4 * Math.max(nightAlpha, 0);
  ctx.fillRect(-5, -6, 2.4, 3); ctx.fillRect(3, -6, 2.4, 3);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#475569'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, -32); ctx.stroke();
  const wave = Math.sin(timeSec * 3) * 1.2;
  ctx.fillStyle = teamColor;
  ctx.beginPath(); ctx.moveTo(0, -32); ctx.lineTo(8, -30 + wave); ctx.lineTo(0, -27); ctx.closePath(); ctx.fill();
}

function drawModernBastion(ctx, eraIndex, teamColor, nightAlpha, timeSec) {
  const sci = eraIndex >= 7;
  // Fortified modern command bastion (Era VII) / orbital-shield citadel (Era VIII)
  drawIsoDiamond(ctx, 0, 3, 27, 25, sci ? '#334155' : '#6b7280', sci ? '#0f172a' : '#374151', 1.0);
  drawIsoDiamond(ctx, 0, 1, 23, 21, sci ? '#475569' : '#9ca3af', sci ? '#1e293b' : '#4b5563', 0.8);
  drawIsoPrism(ctx, 0, 0, 17, 14, 12, sci ? '#cbd5e1' : '#d1d5db', sci ? '#475569' : '#6b7280', sci ? '#334155' : '#4b5563');
  drawIsoPrism(ctx, 0, -12, 9, 7.5, 12, sci ? '#e2e8f0' : '#d1d5db', sci ? '#1e3a4a' : '#6b7280', sci ? '#0f2a38' : '#4b5563');
  for (const [cx, cy] of [[-17, 2], [17, 2]]) drawIsoPrism(ctx, cx, cy, 4.5, 4, 8, '#9ca3af', '#4b5563', '#374151');
  ctx.fillStyle = sci ? '#22d3ee' : '#7dd3fc';
  ctx.globalAlpha = 0.55 + 0.25 * Math.max(nightAlpha, 0);
  ctx.fillRect(-8, -18, 6, 2.6); ctx.fillRect(2, -18, 6, 2.6);
  ctx.fillRect(-12, -4, 7, 2.4); ctx.fillRect(5, -4, 7, 2.4);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, -34); ctx.stroke();
  if (sci) {
    const pulse = 0.35 + 0.25 * Math.sin(timeSec * 2.4);
    ctx.strokeStyle = 'rgba(34,211,238,' + pulse.toFixed(3) + ')'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.ellipse(0, -14, 22, 11, 0, Math.PI, 0); ctx.stroke();
  }
  drawEllipse(ctx, 0, -34, 1.5, 1.5, teamColor);
}

function drawCastle(ctx, teamColor, nightAlpha, timeSec, isTraining) {
  const darkTeam = shadeColor(teamColor, 0.68);

  // Stepped stone fortress plinth
  drawIsoDiamond(ctx, 0, 3, 27, 25, '#64748b', '#334155', 1.0);
  drawIsoDiamond(ctx, 0, 1, 24, 22, '#94a3b8', '#475569', 0.8);

  // Rear turrets (N, W, E) drawn behind curtain wall & keep
  drawCrenellatedTurret(ctx, 0, -14, 5.2, 23, teamColor, timeSec, nightAlpha);
  drawCrenellatedTurret(ctx, -16, -4, 5.2, 22, teamColor, timeSec + 0.4, nightAlpha);
  drawCrenellatedTurret(ctx, 16, -4, 5.2, 22, teamColor, timeSec + 0.8, nightAlpha);

  // Main fortified stone curtain wall bailey
  drawIsoPrism(ctx, 0, -2, 17, 15, 16, '#cbd5e1', '#b8c4d0', '#8b99a8');

  // Towering central stone keep
  drawIsoPrism(ctx, 0, -5, 9.5, 8.5, 30, '#e2e8f0', '#cbd5e1', '#94a3b8');
  // Pitched royal keep roof in teamColor
  drawIsoPitchedRoof(ctx, 0, -5, 10.2, 9.2, 30, 8.5, teamColor, darkTeam, '#eab308');
  // Central keep banner
  drawBanner(ctx, 0, -43, 11.5, teamColor, timeSec + 0.2, 1.05);

  // Keep arched windows (glowing warmly at night)
  const winCol = nightAlpha > 0.15 ? `rgba(253,224,71,${(0.85 * nightAlpha).toFixed(3)})` : '#1e293b';
  ctx.fillStyle = winCol;
  ctx.fillRect(-5.2, -26, 2.0, 4.2);
  ctx.fillRect(3.2, -26, 2.0, 4.2);

  // Recessed arched portcullis gatehouse on SE curtain wall
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(8.5, -1.5, 4.2, Math.PI, 0);
  ctx.lineTo(12.7, 4.2);
  ctx.lineTo(4.3, 8.2);
  ctx.closePath();
  ctx.fill();
  // Iron portcullis lattice bars
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.85;
  for (let gx = 5.5; gx <= 11.5; gx += 1.5) {
    ctx.beginPath();
    ctx.moveTo(gx, -4.5);
    ctx.lineTo(gx, 6.2 - (gx - 5.5) * 0.45);
    ctx.stroke();
  }
  for (let gy = -2.5; gy <= 3.0; gy += 2.2) {
    ctx.beginPath();
    ctx.moveTo(4.5, gy + 1.5);
    ctx.lineTo(12.5, gy - 2.2);
    ctx.stroke();
  }

  // Front (S) corner turret drawn in foreground
  drawCrenellatedTurret(ctx, 0, 8, 5.4, 21, teamColor, timeSec + 1.2, nightAlpha);

  // Glowing torch sconces flanking gatehouse & ramparts at night
  const torches = [
    { x: 3.5, y: 1.5 },
    { x: 13.5, y: -3.2 },
    { x: -12, y: -18 },
    { x: 12, y: -18 },
  ];
  for (const t of torches) {
    drawFlameGlow(ctx, t.x, t.y, 9.0, nightAlpha, timeSec, false);
  }

  // Rising rallying beacon & sparks when isTraining
  if (isTraining) {
    const pulse = 0.7 + 0.3 * Math.sin(timeSec * 5.0);
    drawRadialGlow(ctx, 0, -45, 13.0 * pulse, 'rgba(253,224,71,0.55)', 'rgba(249,115,22,0)');
    for (let i = 0; i < 5; i++) {
      const p = (timeSec * 1.1 + i / 5) % 1;
      const sx = Math.sin(timeSec * 3.5 + i * 2.1) * 7.5;
      const sy = -36 - p * 22;
      drawEllipse(ctx, sx, sy, 1.4 * (1 - p * 0.5), 1.4 * (1 - p * 0.5), `rgba(254,240,138,${(1 - p).toFixed(3)})`);
    }
  }
}

// ---------------------------------------------------------------------------
// 5. GUNSMITH ARMORY
// ---------------------------------------------------------------------------

function drawGunsmithArmory(ctx, eraIndex, teamColor, nightAlpha, timeSec, isTraining) {
  const isModern = eraIndex >= 5;
  const darkTeam = shadeColor(teamColor, 0.72);

  // Courtyard foundation
  drawIsoDiamond(ctx, 0, 2, 23, 20, isModern ? '#475569' : '#78716c', '#334155', 0.9);

  // Main arsenal building (brick-and-iron vs modern steel armory)
  const wallTop = isModern ? '#64748b' : '#991b1b';
  const wallLeft = isModern ? '#94a3b8' : '#b91c1c';
  const wallRight = isModern ? '#475569' : '#7f1d1d';
  drawIsoPrism(ctx, -2, -1, 15, 12, 14, wallTop, wallLeft, wallRight);

  if (isModern) {
    // Modern steel armory ribbed siding & team hazard stripe
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-15, -5);
    ctx.lineTo(-2, 1.5);
    ctx.lineTo(13, -6);
    ctx.stroke();
    // Flat industrial roof with skylight vents
    drawIsoPrism(ctx, -2, -15, 13, 10, 3.2, '#475569', '#334155', '#1e293b');
  } else {
    // Brick-and-iron pitched slate roof with iron ridge
    drawIsoPitchedRoof(ctx, -2, -1, 16.0, 13.0, 14, 8.0, '#334155', '#7f1d1d', '#94a3b8');
  }

  // Twin forge chimneys puffing smoke
  const chColL = isModern ? '#64748b' : '#7f1d1d';
  const chColR = isModern ? '#475569' : '#5b1414';
  drawIsoPrism(ctx, -10, -8, 2.8, 2.8, 24, '#334155', chColL, chColR);
  drawIsoPrism(ctx, -3, -11.5, 2.8, 2.8, 25, '#334155', chColL, chColR);
  drawSmokePlume(ctx, -10, -32, timeSec, isTraining ? 1.6 : 1.0, 0.1);
  drawSmokePlume(ctx, -3, -36.5, timeSec, isTraining ? 1.6 : 1.0, 0.55);

  // Glowing orange anvil/furnace doorway on SE facade
  const doorX = 4.5;
  const doorY = -1.5;
  ctx.fillStyle = '#451a03';
  ctx.beginPath();
  ctx.arc(doorX, doorY - 2.0, 4.0, Math.PI, 0);
  ctx.lineTo(doorX + 4.0, doorY + 2.5);
  ctx.lineTo(doorX - 4.0, doorY + 6.0);
  ctx.closePath();
  ctx.fill();
  // Molten orange furnace interior
  const forgeIntensity = isTraining ? 1.0 : Math.max(0.65, nightAlpha);
  drawRadialGlow(
    ctx,
    doorX,
    doorY + 1.0,
    isTraining ? 12.5 : 8.5 + nightAlpha * 4.5,
    `rgba(254,240,138,${clamp(0.85 * forgeIntensity, 0, 1).toFixed(3)})`,
    'rgba(234,88,12,0)',
  );
  // Anvil silhouette inside glowing doorway
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(doorX - 2.0, doorY + 1.5, 4.0, 1.8);

  // Bright forge sparks bursting when isTraining
  if (isTraining) {
    for (let i = 0; i < 6; i++) {
      const p = (timeSec * 2.2 + i / 6) % 1;
      const sx = doorX + Math.sin(i * 2.7 + timeSec * 5) * (4.5 * p);
      const sy = doorY + 1.0 - p * 12.0;
      drawEllipse(ctx, sx, sy, 1.2 * (1 - p * 0.4), 1.2 * (1 - p * 0.4), `rgba(254,249,195,${(1 - p).toFixed(3)})`);
    }
  }

  // Stacked cannonballs (historical) or ammo crates (modern) & wooden supply crates
  if (isModern) {
    drawIsoPrism(ctx, 13.5, 3.5, 3.2, 2.6, 3.8, '#65a30d', '#4d7c0f', '#365314');
    drawIsoPrism(ctx, 9.5, 6.2, 3.0, 2.4, 3.2, '#475569', '#334155', '#1e293b');
  } else {
    // Wooden crate
    drawIsoPrism(ctx, 13.5, 3.2, 3.2, 2.8, 4.0, '#b48a54', '#8c5a2b', '#5c3d28');
    // Pyramid of iron cannonballs
    const balls = [
      { x: 8.0, y: 7.2 }, { x: 10.4, y: 6.2 }, { x: 9.2, y: 8.2 },
      { x: 9.2, y: 5.6 },
    ];
    for (const b of balls) {
      drawEllipse(ctx, b.x, b.y, 1.5, 1.4, '#1e293b', '#64748b', 0.45);
    }
  }

  // Team banner
  drawBanner(ctx, 8, -16, 10, teamColor, timeSec, 0.9);
  ctx.fillStyle = darkTeam;
  ctx.fillRect(-14, -2, 0.1, 0.1);
}

// ---------------------------------------------------------------------------
// 6. MARKET
// ---------------------------------------------------------------------------

function drawStripedAwning(ctx, cx, cy, rx, ry, h, teamColor) {
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0) - safeNum(h, 8);
  const dx1 = safeNum(rx, 8);
  const dy1 = dx1 * 0.5;
  const dx2 = -safeNum(ry, 6);
  const dy2 = safeNum(ry, 6) * 0.5;

  // 4 alternating stripes (teamColor + warm cream) across the awning slope
  const stripes = 4;
  for (let i = 0; i < stripes; i++) {
    const t0 = i / stripes;
    const t1 = (i + 1) / stripes;
    const x0N = x - dx1 - dx2 + 2 * dx1 * t0;
    const y0N = y - dy1 - dy2 + 2 * dy1 * t0 - 2.5;
    const x1N = x - dx1 - dx2 + 2 * dx1 * t1;
    const y1N = y - dy1 - dy2 + 2 * dy1 * t1 - 2.5;
    const x0W = x - dx1 + dx2 + 2 * dx1 * t0;
    const y0W = y - dy1 + dy2 + 2 * dy1 * t0 + 0.8;
    const x1W = x - dx1 + dx2 + 2 * dx1 * t1;
    const y1W = y - dy1 + dy2 + 2 * dy1 * t1 + 0.8;

    ctx.beginPath();
    ctx.moveTo(x0N, y0N);
    ctx.lineTo(x1N, y1N);
    ctx.lineTo(x1W, y1W);
    ctx.lineTo(x0W, y0W);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? teamColor : '#fef3c7';
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.28)';
    ctx.lineWidth = 0.55;
    ctx.stroke();
  }
}

function drawMarket(ctx, teamColor, nightAlpha, timeSec, isTraining, eraIndex) {
  // Era VIII is a compact trade gallery with a porous, subdued stone forecourt.
  // Earlier eras retain their original market plaza untouched.
  if (eraIndex >= 7) {
    drawIsoDiamond(ctx, 0, 2, 21, 18, '#64736e', '#394d49', 0.7);
    drawIsoDiamond(ctx, 0, 1.5, 17, 14, '#89998d', '#52675e', 0.45);
    // Covered glass-and-timber exchange with a broad team-marked canopy.
    drawIsoPrism(ctx, 0, 0, 12, 8, 8, '#d7dfd2', '#667b74', '#3c5753');
    drawIsoPrism(ctx, 0, -8, 13, 9, 1.7, '#9dd1c2', '#425b57', '#2d4546');
    drawIsoPrism(ctx, 0, -9.7, 4.2, 3.2, 2, teamColor, shadeColor(teamColor, 0.82), shadeColor(teamColor, 0.64));
    // Open front arcade, lit glass bays, loading counter and a small beacon.
    ctx.fillStyle = '#203339';
    ctx.fillRect(-7, 0, 2.4, 6); ctx.fillRect(-1.2, 0, 2.4, 6); ctx.fillRect(4.8, 0, 2.4, 6);
    for (const wx of [-9, -4, 4, 9]) drawEllipse(ctx, wx, -4, 1.4, 2.1, nightAlpha > 0.1 ? '#b7f2e8' : '#8cb9b4', '#263e42', 0.55);
    drawIsoPrism(ctx, -10, 3, 3.4, 2.5, 2.5, '#c9b78c', '#92734e', '#66543e');
    drawIsoPrism(ctx, 10, 3, 3.4, 2.5, 2.5, '#b9a67e', '#806848', '#5c4b39');
    drawBanner(ctx, 13, -10, 9, teamColor, timeSec, 0.9);
    drawEllipse(ctx, 0, -13, 1.8, 1.2, '#a5f3fc', '#e0f2fe', 0.6);
  } else {
    drawIsoDiamond(ctx, 0, 2, 24, 22, '#a8a29e', '#57534e', 0.9);
    drawIsoDiamond(ctx, 0, 1.5, 20, 18, '#d6d3d1', '#78716c', 0.5);
  }

  if (eraIndex < 7) {
    // Back-left merchant pavilion (timber posts + stalls + striped awning)
    drawIsoPrism(ctx, -7, -5, 9, 5, 4.5, '#b48a54', '#8c5a2b', '#5c3d28');
    // Spice bowls & cloth bales on counter
    drawEllipse(ctx, -10, -9.5, 2.0, 1.2, '#dc2626');
    drawEllipse(ctx, -6, -7.8, 2.0, 1.2, '#f59e0b');
    drawEllipse(ctx, -2, -6.0, 2.2, 1.3, '#2563eb');
    // Support posts
    ctx.strokeStyle = '#5c3d28';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-15, -4);
    ctx.lineTo(-15, -15);
    ctx.moveTo(1, 3);
    ctx.lineTo(1, -8);
    ctx.stroke();
    drawStripedAwning(ctx, -7, -5, 10.5, 6.2, 10.5, teamColor);

    // Front-right merchant pavilion (gold crates & silk stalls + striped awning)
    drawIsoPrism(ctx, 8, 2, 8.5, 5.5, 4.5, '#ca8a04', '#8c5a2b', '#5c3d28');
    // Gold trade crates & silk rolls
    drawIsoPrism(ctx, 5, -2.5, 2.4, 2.0, 3.0, '#fde047', '#ca8a04', '#a16207');
    drawIsoPrism(ctx, 10.5, -0.2, 2.6, 2.2, 3.2, '#f8fafc', '#e2e8f0', '#94a3b8');
    // Support posts
    ctx.strokeStyle = '#5c3d28';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(1, 3.5);
    ctx.lineTo(1, -7.5);
    ctx.moveTo(15, 7);
    ctx.lineTo(15, -4);
    ctx.stroke();
    drawStripedAwning(ctx, 8, 2, 9.8, 6.2, 10.5, teamColor);

    // Central wooden trade barrels & cloth sacks
    drawEllipse(ctx, -1, 5.2, 2.6, 1.9, '#784c2a', '#3b2210', 0.7);
    drawEllipse(ctx, 3.2, 7.2, 2.2, 1.6, '#d6b88d', '#785a3a', 0.65);

    // Tall fluttering market banners
    drawBanner(ctx, -13, -17, 11, teamColor, timeSec, 0.95);
    drawBanner(ctx, 13, -10, 10.5, '#eab308', timeSec + 0.9, 0.9);

    // Warm hanging market lanterns under eaves at night
    const lanterns = [
      { x: -11, y: -11.5 },
      { x: -3, y: -7.5 },
      { x: 5, y: -4.5 },
      { x: 12, y: -1.5 },
    ];
    for (const l of lanterns) {
      drawEllipse(ctx, l.x, l.y, 1.2, 1.5, nightAlpha > 0.15 ? '#fef08a' : '#f59e0b', '#92400e', 0.5);
      drawFlameGlow(ctx, l.x, l.y, 8.5, nightAlpha, timeSec, false);
    }

    // Subtle coin/lantern shimmer when isTraining
    if (isTraining) {
      for (let i = 0; i < 5; i++) {
        const p = (timeSec * 1.15 + i / 5) % 1;
        const sx = -8 + i * 4.5 + Math.sin(timeSec * 3.0 + i) * 1.6;
        const sy = -2 - p * 14.0;
        const sa = Math.sin(p * Math.PI) * 0.92;
        drawEllipse(ctx, sx, sy, 1.5, 1.5, `rgba(250,204,21,${clamp(sa, 0, 1).toFixed(3)})`, '#fef9c3', 0.45);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

/**
 * Render a dedicated 2.5D Age of Empires unit-production building model at
 * `(opts.x, opts.y)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} building
 * @param {{
 *   x?: number,
 *   y?: number,
 *   scale?: number,
 *   eraIndex?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 *   teamColor?: string,
 *   isTraining?: boolean,
 * }} [opts]
 */
export function drawAoeBuildingModel(ctx, building, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const eraIndex = clamp(safeNum(opts?.eraIndex, 0), 0, 7);
  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);
  const teamColor = typeof opts?.teamColor === 'string' && opts.teamColor.length > 0
    ? opts.teamColor
    : '#3b82f6';
  const isTraining = Boolean(opts?.isTraining || building?.isTraining || (building?.trainQueue?.length > 0));

  const typeId = building?.typeId || building?.type || building?.id || 'castle';

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft isometric ground drop shadow
  drawEllipse(ctx, 2, 4, typeId === 'castle' ? 29 : 25, typeId === 'castle' ? 14.5 : 12.5, 'rgba(15,23,42,0.28)');

  switch (typeId) {
    case 'archery_range':
      drawArcheryRange(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
    case 'siege_workshop':
      drawSiegeWorkshop(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
    case 'monastery':
      drawMonastery(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
    case 'castle':
      if (eraIndex >= 6) drawModernBastion(ctx, eraIndex, teamColor, nightAlpha, timeSec);
      else if (eraIndex >= 4) drawStarFort(ctx, teamColor, nightAlpha, timeSec);
      else drawCastle(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
    case 'gunsmith_armory':
      drawGunsmithArmory(ctx, eraIndex, teamColor, nightAlpha, timeSec, isTraining);
      break;
    case 'market':
      drawMarket(ctx, teamColor, nightAlpha, timeSec, isTraining, eraIndex);
      break;
    default:
      drawCastle(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
  }

  ctx.restore();
}
