/**
 * Dedicated 2.5D Isometric Rise of Nations World Wonders (6) & Fortifications (2).
 *
 * Self-contained procedural Canvas 2D renderer with zero DOM globals and zero
 * external dependencies. All numeric inputs are guarded against NaN/Infinity,
 * and every ctx.save() is strictly paired with ctx.restore().
 *
 * Supported building types:
 *  - air_defense_turret     (Octagonal concrete bunker, dual flak/SAM turret, spinning radar dome)
 *  - missile_silo           (Armored blast doors with hazard chevrons, missile nosecone & steam when training)
 *  - wonder_pyramids        (Great Pyramids of Giza, carved limestone courses, torchlit temple entrance)
 *  - wonder_colossus        (Bronze Colossus of Rhodes on twin harbor plinths, blazing fire-torch beacon)
 *  - wonder_colosseum       (Elliptical tiered Roman amphitheater, travertine arches, banners, arena torches)
 *  - wonder_terracotta_army (Imperial Chinese curved-eave pavilion, recessed warrior vault, paper lanterns)
 *  - wonder_versailles      (Symmetrical French baroque palace, gilded Mansard roof, Hall of Mirrors, garden fountain)
 *  - wonder_supercollider   (Circular particle-accelerator ring, glass detector dome, orbiting cyan/violet pulses)
 */

export const RON_BUILDING_MODEL_TYPES = Object.freeze([
  'air_defense_turret',
  'missile_silo',
  'wonder_pyramids',
  'wonder_colossus',
  'wonder_colosseum',
  'wonder_terracotta_army',
  'wonder_versailles',
  'wonder_supercollider',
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
// Shared 2.5D Primitives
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
  ctx.moveTo(x - dx1 - dx2, y - dy1 - dy2);
  ctx.lineTo(x + dx1 - dx2, y + dy1 - dy2);
  ctx.lineTo(x + dx1 + dx2, y + dy1 + dy2);
  ctx.lineTo(x - dx1 + dx2, y - dy1 + dy2);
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

function drawIsoPrism(ctx, cx, cy, rx, ry, h, topCol, leftCol, rightCol, strokeCol = 'rgba(15,23,42,0.34)') {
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
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }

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
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }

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
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }
}

function drawBanner(ctx, x, y, poleH, teamColor, timeSec, size = 1) {
  const px = safeNum(x, 0);
  const py = safeNum(y, 0);
  const ph = Math.max(3, safeNum(poleH, 9));
  const sz = Math.max(0.4, safeNum(size, 1));
  const wave = Math.sin(timeSec * 5.0 + px * 0.35) * 1.4 * sz;

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.0 * sz;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, py - ph);
  ctx.stroke();

  const topY = py - ph + 0.5;
  ctx.beginPath();
  ctx.moveTo(px, topY);
  ctx.quadraticCurveTo(px + 3.8 * sz, topY + wave * 0.5, px + 7.2 * sz, topY + 1.2 * sz + wave);
  ctx.lineTo(px + 4.8 * sz, topY + 2.4 * sz + wave * 0.6);
  ctx.lineTo(px + 6.8 * sz, topY + 3.6 * sz + wave * 0.8);
  ctx.quadraticCurveTo(px + 3.5 * sz, topY + 3.3 * sz, px, topY + 3.8 * sz);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
}

function drawFlameGlow(ctx, x, y, radius, nightAlpha, timeSec, alwaysLit = false) {
  const strength = alwaysLit ? Math.max(0.75, nightAlpha) : nightAlpha;
  if (strength <= 0.15) return;
  const flicker = 0.86 + 0.14 * Math.sin(timeSec * 14.5 + x * 0.6);
  const r = Math.max(1.5, safeNum(radius, 8)) * flicker;
  drawRadialGlow(
    ctx,
    x,
    y,
    r,
    `rgba(253,224,71,${clamp(0.8 * strength, 0, 0.95).toFixed(3)})`,
    'rgba(249,115,22,0)',
  );
  drawEllipse(ctx, x, y, r * 0.2, r * 0.26, '#fef9c3');
}

function drawOctagonPoints(cx, cy, rx, ry) {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * TWO_PI) / 8 + Math.PI / 8;
    pts.push({
      x: cx + Math.cos(a) * rx,
      y: cy + Math.sin(a) * ry,
    });
  }
  return pts;
}

// ---------------------------------------------------------------------------
// 1. AIR DEFENSE TURRET (Fortification)
// ---------------------------------------------------------------------------

function drawAirDefenseTurret(ctx, teamColor, nightAlpha, timeSec, isTraining) {
  // Reinforced concrete pad
  drawIsoDiamond(ctx, 0, 2, 22, 20, '#475569', '#1e293b', 0.9);

  // Sloped octagonal concrete bunker
  const basePts = drawOctagonPoints(0, 1, 18.5, 9.6);
  const topPts = drawOctagonPoints(0, -10, 14.2, 7.2);

  // Visible front facets of octagonal bunker (indices 0..4)
  const facetShades = ['#64748b', '#788496', '#94a3b8', '#64748b', '#475569'];
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(basePts[i].x, basePts[i].y);
    ctx.lineTo(basePts[i + 1].x, basePts[i + 1].y);
    ctx.lineTo(topPts[i + 1].x, topPts[i + 1].y);
    ctx.lineTo(topPts[i].x, topPts[i].y);
    ctx.closePath();
    ctx.fillStyle = facetShades[i];
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Bunker roof deck
  ctx.beginPath();
  ctx.moveTo(topPts[0].x, topPts[0].y);
  for (let i = 1; i < 8; i++) ctx.lineTo(topPts[i].x, topPts[i].y);
  ctx.closePath();
  ctx.fillStyle = '#cbd5e1';
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Team identification band on front slope
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(basePts[1].x * 0.88, basePts[1].y - 3.5);
  ctx.lineTo(basePts[2].x * 0.88, basePts[2].y - 3.5);
  ctx.lineTo(basePts[3].x * 0.88, basePts[3].y - 3.5);
  ctx.stroke();

  // Rotating turret ring & dual-barrel flak/SAM mount
  const sweepSpeed = isTraining ? 2.4 : 0.9;
  const turretYaw = Math.sin(timeSec * sweepSpeed) * 0.9;
  const dirX = Math.cos(turretYaw);
  const dirY = Math.sin(turretYaw) * 0.45;

  drawEllipse(ctx, 0, -10.8, 8.2, 4.4, '#334155', '#1e293b', 0.8);
  drawIsoPrism(ctx, 0, -11.5, 5.5, 4.8, 5.2, '#64748b', '#475569', '#334155');
  drawEllipse(ctx, 0, -16.6, 3.2, 1.8, teamColor, '#1e293b', 0.6);

  // Dual elevated flak/SAM barrels
  const bLen = 14.5;
  const bx1 = dirX * bLen;
  const by1 = -14.8 + dirY * bLen - 7.5;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.8, -14.4);
  ctx.lineTo(bx1 - 1.8, by1);
  ctx.moveTo(1.8, -14.4);
  ctx.lineTo(bx1 + 1.8, by1);
  ctx.stroke();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-1.8, -14.4);
  ctx.lineTo(bx1 - 1.8, by1);
  ctx.moveTo(1.8, -14.4);
  ctx.lineTo(bx1 + 1.8, by1);
  ctx.stroke();

  // Spinning radar dome on rear mast
  const radarX = -7.5;
  const radarY = -14.5;
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(radarX, radarY + 3.0);
  ctx.lineTo(radarX, radarY - 7.5);
  ctx.stroke();
  const spinW = 2.0 + Math.abs(Math.cos(timeSec * 3.4)) * 4.2;
  drawEllipse(ctx, radarX, radarY - 8.5, spinW, 2.8, '#e2e8f0', '#334155', 0.75);
  // Radar cross-bar
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(radarX - spinW, radarY - 8.5);
  ctx.lineTo(radarX + spinW, radarY - 8.5);
  ctx.stroke();

  // Blinking red night beacon atop radar dome
  const blink = Math.sin(timeSec * 6.0) > 0;
  if (nightAlpha > 0.15 && blink) {
    drawRadialGlow(ctx, radarX, radarY - 11.8, 7.5 * nightAlpha, `rgba(239,68,68,${(0.9 * nightAlpha).toFixed(3)})`, 'rgba(239,68,68,0)');
    drawEllipse(ctx, radarX, radarY - 11.8, 1.3, 1.3, '#fecaca');
  } else {
    drawEllipse(ctx, radarX, radarY - 11.8, 1.0, 1.0, blink ? '#ef4444' : '#7f1d1d');
  }
}

// ---------------------------------------------------------------------------
// 2. MISSILE SILO (Fortification)
// ---------------------------------------------------------------------------

function drawMissileSilo(ctx, teamColor, nightAlpha, timeSec, isTraining) {
  // Heavy concrete apron
  drawIsoDiamond(ctx, 0, 2, 25, 22, '#64748b', '#334155', 1.0);
  drawIsoPrism(ctx, 0, 1, 20, 18, 4.5, '#94a3b8', '#64748b', '#475569');

  // Armored subterranean silo collar
  drawEllipse(ctx, 0, -4.0, 15.5, 8.2, '#334155', '#1e293b', 1.2);

  // Dark launch shaft interior
  drawEllipse(ctx, 0, -4.2, 12.2, 6.2, '#090d16');

  // Split blast doors opening amount (parting when isTraining)
  const openAmt = isTraining ? 4.8 + Math.sin(timeSec * 2.0) * 0.7 : 0;

  // Sleek ballistic missile nosecone & venting steam when isTraining
  if (isTraining) {
    // Launch bay glow
    drawRadialGlow(ctx, 0, -5.5, 11.0, 'rgba(249,115,22,0.55)', 'rgba(249,115,22,0)');

    // Ballistic missile fuselage & pointed nosecone
    const lift = Math.sin(timeSec * 1.5) * 1.4;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-3.6, -15.5 + lift, 7.2, 12.0);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0.6, -15.5 + lift, 3.0, 12.0);
    // Team stripe on fuselage
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.6, -11.5 + lift, 7.2, 2.4);
    // Red/crimson warhead nosecone
    ctx.beginPath();
    ctx.moveTo(-3.6, -15.5 + lift);
    ctx.quadraticCurveTo(-2.5, -22.5 + lift, 0, -25.5 + lift);
    ctx.quadraticCurveTo(2.5, -22.5 + lift, 3.6, -15.5 + lift);
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // Venting cryogenic steam plumes
    for (let i = 0; i < 6; i++) {
      const p = (timeSec * 0.9 + i / 6) % 1;
      const side = i % 2 === 0 ? -1 : 1;
      const sx = side * (4.5 + p * 9.0);
      const sy = -4.5 - p * 12.0;
      const rad = 2.0 + p * 3.8;
      drawEllipse(ctx, sx, sy, rad, rad * 0.72, `rgba(226,232,240,${(Math.sin(p * Math.PI) * 0.55).toFixed(3)})`);
    }
  }

  // Left armored blast door (with yellow/black hazard chevrons)
  ctx.save();
  ctx.translate(-openAmt, 0);
  ctx.beginPath();
  ctx.moveTo(-12.2, -4.2);
  ctx.quadraticCurveTo(-8.5, -10.0, 0, -10.4);
  ctx.lineTo(0, 2.0);
  ctx.quadraticCurveTo(-8.5, 1.6, -12.2, -4.2);
  ctx.closePath();
  ctx.fillStyle = '#475569';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  // Yellow/black hazard chevrons along door edge
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.6;
  for (let y = -8.2; y <= -0.2; y += 3.2) {
    ctx.beginPath();
    ctx.moveTo(-2.4, y);
    ctx.lineTo(-0.4, y + 1.5);
    ctx.stroke();
  }
  ctx.restore();

  // Right armored blast door
  ctx.save();
  ctx.translate(openAmt, 0);
  ctx.beginPath();
  ctx.moveTo(12.2, -4.2);
  ctx.quadraticCurveTo(8.5, -10.0, 0, -10.4);
  ctx.lineTo(0, 2.0);
  ctx.quadraticCurveTo(8.5, 1.6, 12.2, -4.2);
  ctx.closePath();
  ctx.fillStyle = '#334155';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.6;
  for (let y = -8.2; y <= -0.2; y += 3.2) {
    ctx.beginPath();
    ctx.moveTo(2.4, y);
    ctx.lineTo(0.4, y + 1.5);
    ctx.stroke();
  }
  ctx.restore();

  // Small concrete bunker control hut & comms whip
  drawIsoPrism(ctx, -14, -7, 4.2, 3.6, 5.5, '#94a3b8', '#64748b', '#475569');
  ctx.fillStyle = teamColor;
  ctx.fillRect(-15.5, -10.2, 3.0, 1.4);

  // Red perimeter warning lights at night
  const lights = [
    { x: -16.5, y: -3.5 },
    { x: 16.5, y: -3.5 },
    { x: 0, y: 5.5 },
    { x: 0, y: -12.5 },
  ];
  const blink = (Math.sin(timeSec * 5.5) + 1) * 0.5;
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i];
    const on = (i % 2 === 0 ? blink : 1 - blink);
    drawEllipse(ctx, l.x, l.y, 1.3, 1.1, on > 0.5 ? '#ef4444' : '#7f1d1d');
    if (nightAlpha > 0.15 && on > 0.35) {
      drawRadialGlow(
        ctx,
        l.x,
        l.y,
        7.5 * nightAlpha * on,
        `rgba(239,68,68,${(0.85 * nightAlpha * on).toFixed(3)})`,
        'rgba(239,68,68,0)',
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 3. WONDER: GREAT PYRAMIDS OF GIZA
// ---------------------------------------------------------------------------

function drawPyramid(ctx, cx, cy, baseR, height, sunlitCol, shadeCol) {
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  const r = safeNum(baseR, 20);
  const h = safeNum(height, 28);

  const wX = x - r;
  const wY = y;
  const sX = x;
  const sY = y + r * 0.5;
  const eX = x + r;
  const eY = y;
  const apexX = x;
  const apexY = y - h;

  // Sunlit left (SW) face
  ctx.beginPath();
  ctx.moveTo(wX, wY);
  ctx.lineTo(sX, sY);
  ctx.lineTo(apexX, apexY);
  ctx.closePath();
  ctx.fillStyle = sunlitCol;
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,53,15,0.3)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Warm-shaded right (SE) face
  ctx.beginPath();
  ctx.moveTo(sX, sY);
  ctx.lineTo(eX, eY);
  ctx.lineTo(apexX, apexY);
  ctx.closePath();
  ctx.fillStyle = shadeCol;
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,53,15,0.3)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Carved horizontal limestone courses
  ctx.strokeStyle = 'rgba(146,64,14,0.28)';
  ctx.lineWidth = 0.65;
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    const lx = apexX + (wX - apexX) * t;
    const ly = apexY + (wY - apexY) * t;
    const mx = apexX + (sX - apexX) * t;
    const my = apexY + (sY - apexY) * t;
    const rx = apexX + (eX - apexX) * t;
    const ry = apexY + (eY - apexY) * t;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(mx, my);
    ctx.lineTo(rx, ry);
    ctx.stroke();
  }

  // Gleaming golden pyramidion capstone
  const capT = 0.16;
  ctx.beginPath();
  ctx.moveTo(apexX, apexY);
  ctx.lineTo(apexX + (wX - apexX) * capT, apexY + (wY - apexY) * capT);
  ctx.lineTo(apexX + (sX - apexX) * capT, apexY + (sY - apexY) * capT);
  ctx.lineTo(apexX + (eX - apexX) * capT, apexY + (eY - apexY) * capT);
  ctx.closePath();
  ctx.fillStyle = '#fde047';
  ctx.fill();
}

function drawWonderPyramids(ctx, teamColor, nightAlpha, timeSec) {
  // Golden desert terrace
  drawIsoDiamond(ctx, 0, 3, 28, 25, '#d6b47a', '#9a7542', 0.9);

  // Companion pyramid (back-right)
  drawPyramid(ctx, 13, -5, 13, 21, '#e7c27d', '#b88b4a');

  // Great Pyramid of Giza (main)
  drawPyramid(ctx, -4, 1, 22, 36, '#f3d08a', '#c99952');

  // Mortuary temple entrance at SE base of Great Pyramid
  drawIsoPrism(ctx, 5, 9, 5.2, 4.2, 6.2, '#e7c27d', '#d6ae65', '#a67c3d');
  // Recessed temple doorway
  ctx.fillStyle = nightAlpha > 0.15 ? '#f59e0b' : '#1e1610';
  ctx.beginPath();
  ctx.moveTo(6.2, 11.2);
  ctx.lineTo(9.2, 9.7);
  ctx.lineTo(9.2, 5.5);
  ctx.lineTo(6.2, 7.0);
  ctx.closePath();
  ctx.fill();

  // Flanking team banners & torchlit night glow
  drawBanner(ctx, 1.5, 5.0, 8.5, teamColor, timeSec, 0.8);
  drawBanner(ctx, 10.5, 4.5, 8.5, teamColor, timeSec + 0.7, 0.8);

  drawFlameGlow(ctx, 4.2, 8.2, 10.0, nightAlpha, timeSec, false);
  drawFlameGlow(ctx, 10.8, 5.2, 10.0, nightAlpha, timeSec, false);
  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, 7.8, 8.0, 12.0 * nightAlpha, `rgba(253,224,71,${(0.55 * nightAlpha).toFixed(3)})`, 'rgba(249,115,22,0)');
  }
}

// ---------------------------------------------------------------------------
// 4. WONDER: COLOSSUS OF RHODES
// ---------------------------------------------------------------------------

function drawWonderColossus(ctx, teamColor, nightAlpha, timeSec) {
  // Shimmering deep-blue harbor channel
  drawIsoDiamond(ctx, 0, 4, 26, 22, '#0369a1', '#075985', 0.9);
  const ripple = Math.sin(timeSec * 3.0) * 1.5;
  ctx.strokeStyle = 'rgba(186,230,253,0.45)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-10 + ripple, 5);
  ctx.lineTo(10 + ripple, 5);
  ctx.moveTo(-6 - ripple, 9);
  ctx.lineTo(8 - ripple, 9);
  ctx.stroke();

  // Twin carved stone harbor plinths straddling channel
  drawIsoPrism(ctx, -11, 1, 6.2, 6.2, 12, '#cbd5e1', '#94a3b8', '#64748b');
  drawIsoPrism(ctx, 11, 1, 6.2, 6.2, 12, '#cbd5e1', '#94a3b8', '#64748b');

  // Towering gleaming bronze statue legs planted on twin plinths
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 5.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10.5, -10.5);
  ctx.lineTo(-3.5, -24.5);
  ctx.moveTo(10.5, -10.5);
  ctx.lineTo(3.5, -24.5);
  ctx.stroke();
  // Bronze specular highlight on legs
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-9.8, -11.5);
  ctx.lineTo(-3.4, -24.2);
  ctx.moveTo(9.8, -11.5);
  ctx.lineTo(3.4, -24.2);
  ctx.stroke();

  // Sculpted bronze torso & flowing team-colored drapery sash
  ctx.beginPath();
  ctx.moveTo(-5.5, -24.0);
  ctx.lineTo(-7.2, -37.5);
  ctx.lineTo(7.2, -37.5);
  ctx.lineTo(5.5, -24.0);
  ctx.closePath();
  ctx.fillStyle = '#b45309';
  ctx.fill();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Bronze chest highlight
  drawEllipse(ctx, -1.5, -33.0, 3.8, 4.2, '#d97706');
  // Draped teamColor mantle across shoulder & waist
  ctx.beginPath();
  ctx.moveTo(-7.2, -36.5);
  ctx.lineTo(6.2, -25.0);
  ctx.lineTo(3.2, -23.0);
  ctx.lineTo(-8.4, -33.2);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();

  // Left arm resting at hip
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-7.0, -35.8);
  ctx.lineTo(-11.2, -28.5);
  ctx.lineTo(-6.2, -24.2);
  ctx.stroke();

  // Head + radiant spiked sun-crown
  drawEllipse(ctx, 0, -41.2, 3.6, 4.0, '#d97706', '#78350f', 0.7);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 3.4, -42.0 + Math.sin(a) * 3.4);
    ctx.lineTo(Math.cos(a) * 7.2, -42.0 + Math.sin(a) * 7.2);
    ctx.stroke();
  }

  // Raised right arm holding blazing fire-torch beacon aloft
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(6.8, -36.0);
  ctx.lineTo(12.2, -47.5);
  ctx.stroke();
  // Bronze torch brazier cup
  ctx.beginPath();
  ctx.moveTo(9.4, -48.0);
  ctx.lineTo(15.2, -48.0);
  ctx.lineTo(13.6, -45.2);
  ctx.lineTo(11.0, -45.2);
  ctx.closePath();
  ctx.fillStyle = '#92400e';
  ctx.fill();

  // Blazing animated fire-torch beacon (radiant night harbor light!)
  const flameH = 6.5 + Math.sin(timeSec * 13.0) * 1.8;
  const beaconRadius = 15.0 + nightAlpha * 20.0;
  drawRadialGlow(
    ctx,
    12.3,
    -51.5,
    beaconRadius,
    `rgba(254,240,138,${clamp(0.55 + nightAlpha * 0.4, 0, 0.95).toFixed(3)})`,
    'rgba(249,115,22,0)',
  );
  // Animated flame tongues
  ctx.beginPath();
  ctx.moveTo(9.8, -48.0);
  ctx.quadraticCurveTo(10.5, -48.0 - flameH, 12.3, -48.0 - flameH * 1.35);
  ctx.quadraticCurveTo(14.5, -48.0 - flameH, 14.8, -48.0);
  ctx.closePath();
  ctx.fillStyle = '#f97316';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(10.8, -48.0);
  ctx.quadraticCurveTo(12.3, -48.0 - flameH * 0.95, 13.8, -48.0);
  ctx.closePath();
  ctx.fillStyle = '#fef08a';
  ctx.fill();

  // Harbor plinth banners
  drawBanner(ctx, -14, -11, 8, teamColor, timeSec, 0.75);
  drawBanner(ctx, 14, -11, 8, teamColor, timeSec + 0.6, 0.75);
}

// ---------------------------------------------------------------------------
// 5. WONDER: ROMAN COLOSSEUM
// ---------------------------------------------------------------------------

function drawWonderColosseum(ctx, teamColor, nightAlpha, timeSec) {
  // Elliptical stone plaza
  drawEllipse(ctx, 0, 3, 27, 15, '#94a3b8', '#475569', 0.9);

  // Outer multi-tiered travertine cylinder (back + front elliptical tiers)
  const tiers = [
    { y: 1, rx: 24.5, ry: 13.2, h: 7.0, col: '#d6c7a9' },
    { y: -6, rx: 24.2, ry: 13.0, h: 6.5, col: '#e3d6bc' },
    { y: -12.5, rx: 23.8, ry: 12.7, h: 6.0, col: '#efe5cf' },
  ];

  for (let t = 0; t < tiers.length; t++) {
    const tr = tiers[t];
    // Lower rim & wall band
    ctx.beginPath();
    ctx.ellipse(0, tr.y, tr.rx, tr.ry, 0, 0, Math.PI);
    ctx.lineTo(-tr.rx, tr.y - tr.h);
    ctx.ellipse(0, tr.y - tr.h, tr.rx, tr.ry, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fillStyle = tr.col;
    ctx.fill();
    ctx.strokeStyle = '#8c7a5b';
    ctx.lineWidth = 0.75;
    ctx.stroke();

    // Row of classic Roman arches along front facade
    const archCount = 9;
    for (let i = 0; i < archCount; i++) {
      const a = 0.14 * Math.PI + (i / (archCount - 1)) * 0.72 * Math.PI;
      const ax = Math.cos(a) * (tr.rx - 0.6);
      const ay = tr.y + Math.sin(a) * (tr.ry - 0.5) - 1.0;
      const archW = 1.65;
      const archH = tr.h * 0.62;
      ctx.fillStyle = nightAlpha > 0.15 ? `rgba(251,146,60,${(0.65 * nightAlpha).toFixed(3)})` : '#443a2c';
      ctx.beginPath();
      ctx.arc(ax, ay - archH + archW, archW, Math.PI, 0);
      ctx.lineTo(ax + archW, ay);
      ctx.lineTo(ax - archW, ay);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Top travertine ring & sunken sandy arena floor
  drawEllipse(ctx, 0, -18.5, 23.8, 12.7, '#d6c7a9', '#8c7a5b', 0.9);
  // Tiered interior seating bowl
  drawEllipse(ctx, 0, -17.5, 19.2, 9.8, '#b8a686', '#78684e', 0.7);
  // Sandy central arena floor
  drawEllipse(ctx, 0, -16.2, 13.0, 6.2, '#e7c98f', '#a18656', 0.6);

  // Iconic stepped upper outer wall arc on back-left rim
  ctx.beginPath();
  ctx.ellipse(0, -18.5, 23.8, 12.7, 0, Math.PI * 1.05, Math.PI * 1.85);
  ctx.lineTo(Math.cos(Math.PI * 1.85) * 23.8, -24.5 + Math.sin(Math.PI * 1.85) * 12.7);
  ctx.ellipse(0, -24.5, 23.8, 12.7, 0, Math.PI * 1.85, Math.PI * 1.05, true);
  ctx.closePath();
  ctx.fillStyle = '#efe5cf';
  ctx.fill();
  ctx.strokeStyle = '#8c7a5b';
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Fluttering teamColor banners along the rim
  const bannerAngles = [Math.PI * 1.15, Math.PI * 1.5, Math.PI * 1.8, Math.PI * 0.25, Math.PI * 0.75];
  for (let i = 0; i < bannerAngles.length; i++) {
    const a = bannerAngles[i];
    const bx = Math.cos(a) * 22.8;
    const by = -18.5 + Math.sin(a) * 12.0 - (a > Math.PI ? 5.5 : 0);
    drawBanner(ctx, bx, by, 7.5, teamColor, timeSec + i * 0.6, 0.7);
  }

  // Warm glowing arena torches at night
  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, 0, -16.2, 16.0 * nightAlpha, `rgba(253,224,71,${(0.55 * nightAlpha).toFixed(3)})`, 'rgba(249,115,22,0)');
    drawFlameGlow(ctx, -11, -15, 7.5, nightAlpha, timeSec, false);
    drawFlameGlow(ctx, 11, -15, 7.5, nightAlpha, timeSec + 0.5, false);
    drawFlameGlow(ctx, 0, -21, 7.5, nightAlpha, timeSec + 1.1, false);
  }
}

// ---------------------------------------------------------------------------
// 6. WONDER: TERRACOTTA ARMY
// ---------------------------------------------------------------------------

function drawCurvedImperialRoof(ctx, cx, cy, w, h, roofCol, trimCol) {
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  ctx.beginPath();
  // Sweeping upturned Chinese eaves
  ctx.moveTo(x - w, y + 2.5);
  ctx.quadraticCurveTo(x - w * 0.55, y + 0.5, x - w * 0.35, y - h);
  ctx.lineTo(x + w * 0.35, y - h);
  ctx.quadraticCurveTo(x + w * 0.55, y + 0.5, x + w, y + 2.5);
  ctx.quadraticCurveTo(x, y + 5.5, x - w, y + 2.5);
  ctx.closePath();
  ctx.fillStyle = roofCol;
  ctx.fill();
  ctx.strokeStyle = trimCol;
  ctx.lineWidth = 1.0;
  ctx.stroke();
  // Gold imperial ridge ornaments
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.38, y - h);
  ctx.lineTo(x + w * 0.38, y - h);
  ctx.stroke();
}

function drawWonderTerracottaArmy(ctx, teamColor, nightAlpha, timeSec) {
  // Raised imperial stone terrace
  drawIsoDiamond(ctx, 0, 3, 27, 24, '#cbd5e1', '#64748b', 0.9);

  // Recessed excavated terracotta vault pit in front
  drawIsoDiamond(ctx, 4, 5, 14, 11, '#573d2b', '#3b2618', 1.0);
  // Neat rows of sculpted clay terracotta warriors inside vault
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const wx = -2.5 + c * 3.8 - r * 2.2;
      const wy = 4.2 + c * 1.7 + r * 1.9;
      // Clay torso & head
      ctx.fillStyle = '#c27850';
      ctx.fillRect(wx - 0.9, wy - 3.6, 1.8, 3.2);
      drawEllipse(ctx, wx, wy - 4.4, 1.0, 1.0, '#d68f66');
      // Tiny bronze spear tip
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(wx + 1.0, wy - 1.5);
      ctx.lineTo(wx + 1.0, wy - 6.0);
      ctx.stroke();
    }
  }

  // Crimson-lacquer imperial pavilion hall over back of vault
  drawIsoPrism(ctx, -6, -5, 14, 9, 12, '#991b1b', '#b91c1c', '#7f1d1d');
  // Gold-framed doorway & red timber pillars
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-14, -4);
  ctx.lineTo(-14, -14);
  ctx.moveTo(-6, 0);
  ctx.lineTo(-6, -10);
  ctx.moveTo(2, -4);
  ctx.lineTo(2, -14);
  ctx.stroke();

  // Double-tiered sweeping curved-eave ceramic tiled roof
  drawCurvedImperialRoof(ctx, -6, -16.5, 22, 7.5, '#1e3a5f', '#facc15');
  drawCurvedImperialRoof(ctx, -6, -24.0, 15, 6.2, '#1e3a5f', '#facc15');

  // Imperial team banners flanking terrace
  drawBanner(ctx, -19, -5, 10, teamColor, timeSec, 0.85);
  drawBanner(ctx, 15, -2, 10, teamColor, timeSec + 0.8, 0.85);

  // Warm glowing red-and-gold Chinese paper lanterns under curved eaves
  const lanterns = [
    { x: -20, y: -13.5 },
    { x: -10, y: -11.5 },
    { x: 0, y: -11.5 },
    { x: 8, y: -13.5 },
  ];
  for (const l of lanterns) {
    drawEllipse(ctx, l.x, l.y, 1.6, 2.0, '#ef4444', '#facc15', 0.6);
    drawFlameGlow(ctx, l.x, l.y, 9.5, nightAlpha, timeSec, true);
  }
}

// ---------------------------------------------------------------------------
// 7. WONDER: PALACE OF VERSAILLES
// ---------------------------------------------------------------------------

function drawWonderVersailles(ctx, teamColor, nightAlpha, timeSec) {
  // Grand royal palace grounds
  drawIsoDiamond(ctx, 0, 3, 28, 25, '#e2e8f0', '#94a3b8', 0.9);

  // Geometric manicured French royal gardens in front-right courtyard
  drawIsoDiamond(ctx, 9, 8, 12, 9, '#15803d', '#166534', 0.7);
  drawIsoDiamond(ctx, 9, 8, 9, 6.5, '#22c55e', '#fef3c7', 0.8);
  // Central stone basin & animated shimmering fountain
  drawEllipse(ctx, 9, 8, 4.4, 2.5, '#38bdf8', '#e2e8f0', 1.1);
  const jetH = 3.8 + Math.sin(timeSec * 6.5) * 1.1;
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(9, 8);
  ctx.lineTo(9, 8 - jetH);
  ctx.moveTo(9, 8 - jetH);
  ctx.quadraticCurveTo(6.5, 8 - jetH * 0.7, 6.0, 7.6);
  ctx.moveTo(9, 8 - jetH);
  ctx.quadraticCurveTo(11.5, 8 - jetH * 0.7, 12.0, 7.6);
  ctx.stroke();

  // Symmetrical U-shaped Baroque Palace wings (cream limestone)
  // Left wing
  drawIsoPrism(ctx, -14, -2, 6, 9, 12, '#fef3c7', '#f5e6c8', '#d6c29f');
  // Right wing
  drawIsoPrism(ctx, 4, -11, 6, 9, 12, '#fef3c7', '#f5e6c8', '#d6c29f');
  // Grand central Corps de Logis (Hall of Mirrors)
  drawIsoPrism(ctx, -6, -7, 13, 8, 15, '#fef3c7', '#f5e6c8', '#d6c29f');

  // Gilded Mansard roofs (slate blue with golden trim)
  drawIsoPrism(ctx, -14, -14, 5.5, 8.5, 3.8, '#334155', '#1e3a5f', '#1e293b', '#facc15');
  drawIsoPrism(ctx, 4, -23, 5.5, 8.5, 3.8, '#334155', '#1e3a5f', '#1e293b', '#facc15');
  drawIsoPrism(ctx, -6, -22, 12.5, 7.5, 5.2, '#1e3a5f', '#1e3a5f', '#0f172a', '#facc15');

  // Tall arched Hall of Mirrors windows glowing rich gold at night
  const winGlow = nightAlpha > 0.15;
  for (let i = 0; i < 5; i++) {
    const wx = -10.5 + i * 3.4;
    const wy = -10.5 - i * 1.65;
    ctx.fillStyle = winGlow ? `rgba(253,224,71,${(0.9 * nightAlpha).toFixed(3)})` : '#38bdf8';
    ctx.beginPath();
    ctx.arc(wx, wy - 4.2, 1.15, Math.PI, 0);
    ctx.lineTo(wx + 1.15, wy);
    ctx.lineTo(wx - 1.15, wy);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  if (winGlow) {
    drawRadialGlow(ctx, -4, -13, 16.0 * nightAlpha, `rgba(253,224,71,${(0.55 * nightAlpha).toFixed(3)})`, 'rgba(250,204,21,0)');
  }

  // Royal golden crest & team banners
  drawBanner(ctx, -6, -27.5, 10, teamColor, timeSec, 0.95);
  drawBanner(ctx, -14, -18, 7.5, '#eab308', timeSec + 0.7, 0.7);
}

// ---------------------------------------------------------------------------
// 8. WONDER: SUPERCOLLIDER
// ---------------------------------------------------------------------------

function drawWonderSupercollider(ctx, teamColor, nightAlpha, timeSec, isTraining) {
  const darkTeam = shadeColor(teamColor, 0.72);

  // Futuristic circular campus base
  drawEllipse(ctx, 0, 2, 28, 15.5, '#1e293b', '#475569', 1.0);

  // Outer sleek white/titanium particle-accelerator torus ring
  drawEllipse(ctx, 0, 0, 25.5, 13.8, null, '#e2e8f0', 4.6);
  drawEllipse(ctx, 0, 0, 25.5, 13.8, null, '#94a3b8', 1.2);
  // Inner superconducting conduit track
  drawEllipse(ctx, 0, 0, 25.5, 13.8, null, '#0f172a', 1.8);

  // Radiating structural conduits connecting outer ring to central detector
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.0;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 10.5, Math.sin(a) * 5.8);
    ctx.lineTo(Math.cos(a) * 24.5, Math.sin(a) * 13.2);
    ctx.stroke();
  }

  // Sector team-color accent nodes around ring
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const nx = Math.cos(a) * 25.5;
    const ny = Math.sin(a) * 13.8;
    drawEllipse(ctx, nx, ny, 2.8, 1.8, teamColor, '#f8fafc', 0.7);
  }

  // Luminous cyan/violet superconducting energy pulses orbiting the ring
  const speed = isTraining ? 3.8 : 2.2;
  const pulseCount = 4;
  for (let i = 0; i < pulseCount; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const ang = dir * timeSec * speed + (i * TWO_PI) / pulseCount;
    const px = Math.cos(ang) * 25.5;
    const py = Math.sin(ang) * 13.8;
    const isCyan = i % 2 === 0;
    const glowR = (isTraining ? 8.5 : 6.0) + nightAlpha * 4.5;
    drawRadialGlow(
      ctx,
      px,
      py,
      glowR,
      isCyan ? 'rgba(56,189,248,0.92)' : 'rgba(192,132,252,0.92)',
      isCyan ? 'rgba(56,189,248,0)' : 'rgba(168,85,247,0)',
    );
    drawEllipse(ctx, px, py, 2.1, 1.4, isCyan ? '#e0f2fe' : '#f3e8ff');

    // Trailing beam arc
    ctx.strokeStyle = isCyan ? 'rgba(56,189,248,0.68)' : 'rgba(192,132,252,0.68)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(0, 0, 25.5, 13.8, 0, ang - dir * 0.45, ang, dir < 0);
    ctx.stroke();
  }

  // Central white-and-glass geodesic detector dome
  drawEllipse(ctx, 0, -1.5, 12.2, 6.8, '#e2e8f0', '#64748b', 0.9);
  ctx.beginPath();
  ctx.arc(0, -2.0, 11.4, Math.PI, 0);
  ctx.closePath();
  const domeGrad = ctx.createRadialGradient(-3, -8, 1.5, 0, -2, 12);
  domeGrad.addColorStop(0, '#f8fafc');
  domeGrad.addColorStop(0.55, '#bae6fd');
  domeGrad.addColorStop(1, darkTeam);
  ctx.fillStyle = domeGrad;
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Geodesic rib lines on dome
  ctx.strokeStyle = 'rgba(248,250,252,0.55)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.ellipse(0, -2.0, 5.2, 11.2, 0, Math.PI, 0);
  ctx.stroke();

  // Pulsing cyan/violet core radiance inside detector dome
  const corePulse = 0.75 + 0.25 * Math.sin(timeSec * 5.0);
  drawRadialGlow(
    ctx,
    0,
    -7.5,
    (10.0 + nightAlpha * 8.0) * corePulse,
    `rgba(56,189,248,${clamp(0.65 + nightAlpha * 0.3, 0, 0.95).toFixed(3)})`,
    'rgba(168,85,247,0)',
  );
  // Top spire antenna
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -13.4);
  ctx.lineTo(0, -19.5);
  ctx.stroke();
  drawEllipse(ctx, 0, -20.0, 1.5, 1.5, '#38bdf8');
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

/**
 * Render a monumental 2.5D Rise of Nations World Wonder or Fortification
 * at `(opts.x, opts.y)`.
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
export function drawRonBuildingModel(ctx, building, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);
  const teamColor = typeof opts?.teamColor === 'string' && opts.teamColor.length > 0
    ? opts.teamColor
    : '#3b82f6';
  const isTraining = Boolean(opts?.isTraining || building?.isTraining || (building?.trainQueue?.length > 0));

  const typeId = building?.typeId || building?.type || building?.id || 'wonder_pyramids';
  const isWonder = typeId.startsWith('wonder_');

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft isometric ground drop shadow
  drawEllipse(ctx, 2, 4.5, isWonder ? 30 : 25, isWonder ? 15.5 : 13, 'rgba(15,23,42,0.28)');

  switch (typeId) {
    case 'air_defense_turret':
      drawAirDefenseTurret(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
    case 'missile_silo':
      drawMissileSilo(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
    case 'wonder_pyramids':
      drawWonderPyramids(ctx, teamColor, nightAlpha, timeSec);
      break;
    case 'wonder_colossus':
      drawWonderColossus(ctx, teamColor, nightAlpha, timeSec);
      break;
    case 'wonder_colosseum':
      drawWonderColosseum(ctx, teamColor, nightAlpha, timeSec);
      break;
    case 'wonder_terracotta_army':
      drawWonderTerracottaArmy(ctx, teamColor, nightAlpha, timeSec);
      break;
    case 'wonder_versailles':
      drawWonderVersailles(ctx, teamColor, nightAlpha, timeSec);
      break;
    case 'wonder_supercollider':
      drawWonderSupercollider(ctx, teamColor, nightAlpha, timeSec, isTraining);
      break;
    default:
      drawWonderPyramids(ctx, teamColor, nightAlpha, timeSec);
      break;
  }

  ctx.restore();
}
