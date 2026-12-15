/**
 * Upgraded 2.5D Core Military, Naval, Air & Sci-Fi Production Building Models.
 *
 * Pure Canvas2D procedural art (zero raster assets, zero DOM globals).
 * Supports `barracks`, `chariot_stable`, `siege_tank_factory`, `drone_hangar`,
 * `shipyard`, `military_airfield`, and `singularity_core_site` with contact
 * shadows, era-aware detailing, night emissives (`nightAlpha > 0.15`), and
 * live unit-training animations (`isTraining`).
 */

const TWO_PI = Math.PI * 2;

/**
 * Supported core military/naval/air/sci-fi production building model types.
 * @type {ReadonlyArray<string>}
 */
export const CORE_BUILDING_MODEL_TYPES = Object.freeze([
  'barracks',
  'chariot_stable',
  'siege_tank_factory',
  'drone_hangar',
  'shipyard',
  'military_airfield',
  'singularity_core_site',
]);

/* -------------------------------------------------------------------------- */
/* Numeric, Color & Isometric Geometry Helpers                                */
/* -------------------------------------------------------------------------- */

function num(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function parseHex(hex) {
  if (typeof hex !== 'string') return null;
  const s = hex.trim();
  if (!s.startsWith('#')) return null;
  if (s.length === 4) {
    const r = parseInt(s[1] + s[1], 16);
    const g = parseInt(s[2] + s[2], 16);
    const b = parseInt(s[3] + s[3], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return { r, g, b };
  }
  if (s.length === 7) {
    const r = parseInt(s.slice(1, 3), 16);
    const g = parseInt(s.slice(3, 5), 16);
    const b = parseInt(s.slice(5, 7), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return { r, g, b };
  }
  return null;
}

function shade(color, factor) {
  const rgb = parseHex(color);
  if (!rgb) return color || '#3b82f6';
  const r = clamp(Math.round(rgb.r * factor), 0, 255);
  const g = clamp(Math.round(rgb.g * factor), 0, 255);
  const b = clamp(Math.round(rgb.b * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TWO_PI);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawGlow(ctx, x, y, radius, innerRgba, outerRgba = 'rgba(255,255,255,0)') {
  const r = Math.max(0.5, radius);
  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(x, y, 0.2, x, y, r);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(1, outerRgba);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = innerRgba;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TWO_PI);
  ctx.fill();
}

function drawIsoBox(ctx, cx, cy, rx, ry, h, topCol, leftCol, rightCol, strokeCol = 'rgba(15,23,42,0.42)') {
  const dx1 = rx;
  const dy1 = rx * 0.5;
  const dx2 = -ry;
  const dy2 = ry * 0.5;

  const bxN = cx - dx1 - dx2;
  const byN = cy - dy1 - dy2;
  const bxE = cx + dx1 - dx2;
  const byE = cy + dy1 - dy2;
  const bxS = cx + dx1 + dx2;
  const byS = cy + dy1 + dy2;
  const bxW = cx - dx1 + dx2;
  const byW = cy - dy1 + dy2;

  ctx.beginPath();
  ctx.moveTo(bxW, byW);
  ctx.lineTo(bxS, byS);
  ctx.lineTo(bxS, byS - h);
  ctx.lineTo(bxW, byW - h);
  ctx.closePath();
  ctx.fillStyle = leftCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(bxS, byS);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(bxE, byE - h);
  ctx.lineTo(bxS, byS - h);
  ctx.closePath();
  ctx.fillStyle = rightCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(bxN, byN - h);
  ctx.lineTo(bxE, byE - h);
  ctx.lineTo(bxS, byS - h);
  ctx.lineTo(bxW, byW - h);
  ctx.closePath();
  ctx.fillStyle = topCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

function drawIsoGableRoof(ctx, cx, cy, rx, ry, baseH, ridgeH, leftCol, rightCol) {
  const dx1 = rx * 1.06;
  const dy1 = dx1 * 0.5;
  const dx2 = -ry * 1.06;
  const dy2 = -dx2 * 0.5;
  const y0 = cy - baseH;

  const bxN = cx - dx1 - dx2;
  const byN = y0 - dy1 - dy2;
  const bxE = cx + dx1 - dx2;
  const byE = y0 + dy1 - dy2;
  const bxS = cx + dx1 + dx2;
  const byS = y0 + dy1 + dy2;
  const bxW = cx - dx1 + dx2;
  const byW = y0 - dy1 + dy2;

  const rxBack = (bxN + bxW) * 0.5;
  const ryBack = (byN + byW) * 0.5 - ridgeH;
  const rxFront = (bxE + bxS) * 0.5;
  const ryFront = (byE + byS) * 0.5 - ridgeH;

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 0.7;

  ctx.beginPath();
  ctx.moveTo(rxBack, ryBack);
  ctx.lineTo(bxN, byN);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = rightCol;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(rxBack, ryBack);
  ctx.lineTo(bxW, byW);
  ctx.lineTo(bxS, byS);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = leftCol;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(bxS, byS);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = shade(leftCol, 0.78);
  ctx.fill();
  ctx.stroke();
}

function drawWindowPane(ctx, x, y, w, h, litStrength, skewY = 0) {
  ctx.save();
  ctx.translate(x, y);
  if (skewY !== 0) ctx.transform(1, skewY, 0, 1, 0, 0);
  if (litStrength > 0.05) {
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.28 * litStrength).toFixed(3)})`;
    ctx.fillRect(-w * 0.85, -h * 0.85, w * 1.7, h * 1.7);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(-w * 0.28, -h * 0.28, w * 0.56, h * 0.56);
  } else {
    ctx.fillStyle = '#334155';
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
  }
  ctx.restore();
}

function drawTeamStandard(ctx, x, y, height, teamColor, timeSec, excited = false) {
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - height);
  ctx.stroke();

  const speed = excited ? 9.5 : 4.5;
  const amp = excited ? 2.4 : 1.3;
  const wave = Math.sin(timeSec * speed) * amp;

  ctx.fillStyle = teamColor;
  ctx.beginPath();
  ctx.moveTo(x, y - height);
  ctx.quadraticCurveTo(x + 5.5, y - height + 1.2 + wave, x + 11.5, y - height + 2.4 - wave * 0.5);
  ctx.lineTo(x + 10.2, y - height + 6.6 - wave * 0.4);
  ctx.quadraticCurveTo(x + 5.0, y - height + 5.4 + wave, x, y - height + 6.0);
  ctx.closePath();
  ctx.fill();

  if (excited) {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 8);
    drawGlow(ctx, x + 5, y - height + 3, 6.5, `rgba(250, 204, 21, ${(0.35 * pulse).toFixed(3)})`);
  }
}

function drawLantern(ctx, x, y, nightAlpha, timeSec, scale = 1) {
  if (!(nightAlpha > 0.15)) return;
  const flick = 0.86 + 0.14 * Math.sin(timeSec * 12 + x);
  drawGlow(
    ctx,
    x,
    y,
    8.5 * scale * flick,
    `rgba(251, 146, 60, ${(0.62 * nightAlpha).toFixed(3)})`,
    'rgba(251, 146, 60, 0)'
  );
  drawEllipse(ctx, x, y, 1.3 * scale, 1.8 * scale * flick, '#fef08a');
}

/* -------------------------------------------------------------------------- */
/* Individual Core Building Models                                            */
/* -------------------------------------------------------------------------- */

/**
 * Barracks: era-evolving (timber palisade -> stone garrison -> brick military
 * academy -> modern tactical HQ), courtyard training dummies, fluttering team
 * standard, and marching-beat banner pulse / lit windows when training.
 */
function drawBarracks(ctx, era, nightAlpha, timeSec, teamColor, isTraining) {
  const lit = Math.max(nightAlpha > 0.15 ? nightAlpha : 0, isTraining ? 0.85 : 0);

  // Courtyard stone pad
  drawIsoBox(ctx, 0, 5, 20, 17, 1.8, '#cbd5e1', '#94a3b8', '#64748b');

  if (era <= 1) {
    // Timber palisade garrison
    drawIsoBox(ctx, -2, 2, 13, 11, 11, '#a16207', '#92400e', '#78350f');
    drawIsoGableRoof(ctx, -2, 2, 13, 11, 11, 6.5, '#b45309', '#78350f');
    // Palisade stakes along front edge
    ctx.strokeStyle = '#5c2d0c';
    ctx.lineWidth = 1.6;
    for (let sx = -14; sx <= 10; sx += 4) {
      ctx.beginPath();
      ctx.moveTo(sx, 7);
      ctx.lineTo(sx, 1);
      ctx.stroke();
    }
  } else if (era <= 3) {
    // Fortified stone garrison with corner battlements
    drawIsoBox(ctx, -1, 2, 14, 12, 13, '#cbd5e1', '#94a3b8', '#64748b');
    drawIsoBox(ctx, -11, -11, 3.6, 3.6, 4.2, '#e2e8f0', '#94a3b8', '#64748b');
    drawIsoBox(ctx, 9, -11, 3.6, 3.6, 4.2, '#e2e8f0', '#94a3b8', '#64748b');
    drawIsoBox(ctx, -1, -15, 3.6, 3.6, 4.2, '#e2e8f0', '#94a3b8', '#64748b');
  } else if (era === 4) {
    // Brick military academy
    drawIsoBox(ctx, -1, 2, 15, 12, 15, '#94a3b8', '#b91c1c', '#991b1b');
    drawIsoGableRoof(ctx, -1, 2, 15, 12, 15, 6.0, '#334155', '#1e293b');
  } else {
    // Modern tactical HQ
    drawIsoBox(ctx, -1, 2, 15, 13, 16, '#64748b', '#475569', '#334155');
    drawIsoBox(ctx, -1, -14, 9, 8, 5, '#cbd5e1', '#0284c7', '#0369a1');
    // Tactical comms mast
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(4, -19);
    ctx.lineTo(4, -29);
    ctx.stroke();
  }

  // Team heraldry banner on facade
  ctx.fillStyle = teamColor;
  ctx.fillRect(-3.2, -9.5, 4.4, 5.2);

  // Courtyard training dummies (rocking slightly when isTraining!)
  const rock = isTraining ? Math.sin(timeSec * 12) * 1.2 : 0;
  for (const [dx, dy] of [[12, 3], [16, 1]]) {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(dx, dy + 2);
    ctx.lineTo(dx + rock, dy - 4.5);
    ctx.moveTo(dx - 2.4 + rock, dy - 2.6);
    ctx.lineTo(dx + 2.4 + rock, dy - 2.6);
    ctx.stroke();
    drawEllipse(ctx, dx + rock, dy - 5.2, 1.3, 1.3, '#d6a36c');
  }

  // Windows & fluttering team standard
  drawWindowPane(ctx, -8, -3.5, 3.0, 3.4, lit, 0.48);
  drawWindowPane(ctx, 5, -3.5, 3.0, 3.4, lit, -0.48);
  drawTeamStandard(ctx, -1, -14, 15, teamColor, timeSec, isTraining);
  drawLantern(ctx, -12, 3, nightAlpha, timeSec, 0.85);
}

/**
 * Chariot Stable: timber-and-stone stables with fenced paddock, hay bales,
 * leaning spoked chariot wheel, warm night lanterns, and forge/hoof dust when training.
 */
function drawChariotStable(ctx, nightAlpha, timeSec, teamColor, isTraining) {
  const lit = Math.max(nightAlpha > 0.15 ? nightAlpha : 0, isTraining ? 0.75 : 0);

  // Paddock dirt ground
  drawEllipse(ctx, 5, 5, 16, 7.5, '#a16207', '#78350f', 0.7);

  // Main timber-and-stone stable barn
  drawIsoBox(ctx, -4, 1, 13, 10, 10, '#cbd5e1', '#b45309', '#92400e');
  drawIsoGableRoof(ctx, -4, 1, 13, 10, 10, 7.0, shade(teamColor, 0.9), shade(teamColor, 0.7));

  // Arched horse stall doors
  ctx.fillStyle = lit > 0.3 ? '#f59e0b' : '#3f2305';
  ctx.fillRect(-10.5, -2.5, 3.6, 5.2);
  ctx.fillRect(-4.5, -0.5, 3.6, 5.2);

  // Fenced paddock rails
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(4, 11);
  ctx.lineTo(18, 6);
  ctx.lineTo(18, 1);
  ctx.moveTo(4, 8.5);
  ctx.lineTo(18, 3.5);
  ctx.stroke();

  // Golden hay bales
  drawIsoBox(ctx, 8, 4, 3.2, 2.4, 2.8, '#fde047', '#eab308', '#ca8a04');
  drawIsoBox(ctx, 12, 2, 2.8, 2.2, 2.5, '#fde047', '#eab308', '#ca8a04');

  // Leaning spoked chariot wheel outside stable
  ctx.save();
  ctx.translate(1.5, 4.5);
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 3.8, 0, TWO_PI);
  ctx.stroke();
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 0.85;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 3.8, Math.sin(a) * 3.8);
    ctx.stroke();
  }
  ctx.restore();

  // Active forge glow & hoof dust shimmer when isTraining
  if (isTraining) {
    const dustP = (timeSec * 2.2) % 1;
    ctx.fillStyle = `rgba(254, 243, 199, ${(0.55 * (1 - dustP)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(10 + dustP * 4, 7 - dustP * 3, 2.6 + dustP * 2.4, 0, TWO_PI);
    ctx.arc(14 - dustP * 3, 5 - dustP * 2.5, 2.0 + dustP * 2.0, 0, TWO_PI);
    ctx.fill();
    drawGlow(ctx, -6, 1, 7.5, 'rgba(251, 146, 60, 0.55)');
  }

  drawLantern(ctx, -13, 1, nightAlpha, timeSec, 0.9);
  drawLantern(ctx, 4, 7, nightAlpha, timeSec, 0.8);
}

/**
 * Siege & Tank Factory: sawtooth industrial assembly hall, twin puffing
 * smokestacks, armored bay door with yellow/black hazard chevrons, and
 * flickering blue-white welding arc sparks when training.
 */
function drawSiegeTankFactory(ctx, nightAlpha, timeSec, teamColor, isTraining) {
  const lit = Math.max(nightAlpha > 0.15 ? nightAlpha : 0, isTraining ? 0.9 : 0);

  // Main heavy industrial assembly hall
  drawIsoBox(ctx, 0, 4, 19, 15, 14, '#64748b', '#475569', '#334155');

  // Sawtooth industrial roof ridges
  for (const ox of [-6, 1, 8]) {
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(ox - 5, -13);
    ctx.lineTo(ox - 1, -18.5);
    ctx.lineTo(ox + 3, -13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Skylight glass face
    ctx.fillStyle = lit > 0.2 ? '#fde047' : '#38bdf8';
    ctx.fillRect(ox - 1.5, -16.8, 2.2, 2.8);
  }

  // Twin industrial smokestacks + animated rising smoke puffs
  const stacks = [{ x: 8, y: -11, h: 15 }, { x: 13.5, y: -8, h: 13 }];
  const smokeSpeed = isTraining ? 1.5 : 0.75;
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i];
    drawIsoBox(ctx, st.x, st.y, 2.3, 2.3, st.h, '#475569', '#334155', '#1e293b');
    for (let p = 0; p < 3; p++) {
      const sp = (timeSec * smokeSpeed + p / 3 + i * 0.2) % 1;
      ctx.fillStyle = `rgba(148, 163, 184, ${(0.52 * (1 - sp)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(st.x + sp * 6.5, st.y - st.h - 2 - sp * 11, 2.2 + sp * 3.4, 0, TWO_PI);
      ctx.fill();
    }
  }

  // Armored bay door with yellow/black hazard chevrons
  ctx.fillStyle = isTraining ? '#0f172a' : '#1e293b';
  ctx.fillRect(-10.5, -2.5, 9.2, 8.8);
  // Hazard chevron header bar
  ctx.fillStyle = '#facc15';
  ctx.fillRect(-11.0, -4.4, 10.2, 2.0);
  ctx.fillStyle = '#0f172a';
  for (let hx = -10.2; hx <= -2.4; hx += 2.6) {
    ctx.fillRect(hx, -4.4, 1.3, 2.0);
  }

  // Team stripe on right facade
  ctx.fillStyle = teamColor;
  ctx.fillRect(3.2, -7.2, 10.5, 2.2);

  // Flickering blue-white welding arc sparks inside open bay when isTraining
  if (isTraining) {
    const weld = Math.sin(timeSec * 36) > -0.2;
    drawGlow(ctx, -6, 2.5, 8.5, weld ? 'rgba(125, 211, 252, 0.85)' : 'rgba(251, 146, 60, 0.55)');
    if (weld) {
      drawEllipse(ctx, -6, 2.5, 2.2, 2.2, '#ffffff');
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 1.0;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(-6, 2.5);
        ctx.lineTo(-6 + i * 2.2, 2.5 - Math.abs(i) * 1.4 - 2.0);
        ctx.stroke();
      }
    }
  }

  drawWindowPane(ctx, 7.5, -2.2, 4.2, 2.8, lit, -0.48);
}

/**
 * Drone Hangar: sleek hexagonal sci-fi landing pad with cyan perimeter beacons,
 * domed bay doors opening/glowing when training, and rotating comms radar dish.
 */
function drawDroneHangar(ctx, nightAlpha, timeSec, teamColor, isTraining) {
  // Hexagonal landing pad
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const hx = Math.cos(a) * 20;
    const hy = 3 + Math.sin(a) * 10;
    if (i === 0) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cyan perimeter beacons
  const beaconPulse = 0.45 + 0.55 * Math.sin(timeSec * (isTraining ? 8 : 3.5));
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const bx = Math.cos(a) * 17.5;
    const by = 3 + Math.sin(a) * 8.6;
    drawEllipse(ctx, bx, by, 1.8, 1.0, `rgba(34, 211, 238, ${beaconPulse.toFixed(2)})`);
    if (nightAlpha > 0.15 || isTraining) {
      drawGlow(ctx, bx, by, 4.5, `rgba(34, 211, 238, ${(0.35 * beaconPulse).toFixed(3)})`);
    }
  }

  // Curved futuristic dome hangar
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(-3, 0, 12.2, 11.2, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Team accent band
  drawEllipse(ctx, -3, -6.5, 4.4, 1.8, teamColor);

  // Split bay doors (opening & glowing bright cyan when isTraining)
  const openGap = isTraining ? 3.8 : 0.6;
  ctx.fillStyle = isTraining ? '#22d3ee' : '#0f172a';
  ctx.fillRect(-3 - openGap, -4.5, openGap * 2, 5.2);
  if (isTraining) {
    drawGlow(ctx, -3, -1.8, 9.5, 'rgba(34, 211, 238, 0.72)');
  }

  // Rotating comms radar dish
  const rCos = Math.cos(timeSec * 3.0);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(10, -12.5);
  ctx.stroke();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(10, -13.5, Math.max(0.8, Math.abs(rCos) * 4.5), 2.4, 0, 0, TWO_PI);
  ctx.stroke();
}

/**
 * Shipyard: waterfront drydock with tall yellow/red gantry crane (trolley
 * glides along boom when training) over a vessel hull on slipway rails, and
 * dockside floodlights at night.
 */
function drawShipyard(ctx, nightAlpha, timeSec, teamColor, isTraining) {
  // Waterfront pilings & drydock pier
  ctx.fillStyle = '#5c2d0c';
  for (const px of [-17, -9, -1, 7, 15]) {
    ctx.fillRect(px - 1.2, 3, 2.4, 6.5);
  }
  drawIsoBox(ctx, 0, 4, 20, 14, 3.4, '#94a3b8', '#64748b', '#475569');

  // Slipway rails & vessel hull under construction
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-12, 2);
  ctx.lineTo(12, 7);
  ctx.moveTo(-9, -0.5);
  ctx.lineTo(15, 4.5);
  ctx.stroke();

  // Vessel hull resting on slipway
  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-8, -1.2);
  ctx.lineTo(9, 2.2);
  ctx.lineTo(12, 0.2);
  ctx.lineTo(7, -3.5);
  ctx.lineTo(-7, -4.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = teamColor;
  ctx.fillRect(-5, -3.2, 12, 1.5);

  // Tall yellow/red gantry crane straddling the slipway
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(-11, 2);
  ctx.lineTo(-9, -22);
  ctx.moveTo(11, 4);
  ctx.lineTo(9, -22);
  ctx.stroke();

  // Yellow horizontal crane boom
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-14, -22);
  ctx.lineTo(14, -22);
  ctx.stroke();

  // Gliding crane trolley & cable hook (glides smoothly when isTraining)
  const trolleyX = isTraining ? Math.sin(timeSec * 2.4) * 8.5 : 0;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(trolleyX - 2.4, -23.4, 4.8, 2.8);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(trolleyX, -20.6);
  ctx.lineTo(trolleyX, -6.5);
  ctx.stroke();

  if (isTraining && Math.sin(timeSec * 26) > 0.2) {
    drawGlow(ctx, trolleyX, -4.5, 5.5, 'rgba(125, 211, 252, 0.85)');
  }

  // Dockside floodlights at night
  if (nightAlpha > 0.15) {
    drawGlow(ctx, -11, -14, 9.5, `rgba(254, 249, 195, ${(0.45 * nightAlpha).toFixed(3)})`);
    drawGlow(ctx, 11, -14, 9.5, `rgba(254, 249, 195, ${(0.45 * nightAlpha).toFixed(3)})`);
    drawEllipse(ctx, -9, -21, 1.5, 1.5, '#fef9c3');
    drawEllipse(ctx, 9, -21, 1.5, 1.5, '#fef9c3');
  }
}

/**
 * Military Airfield: paved tarmac runway strip with sequential blinking approach
 * lights, arched steel hangar bay (lit open when training), and rotating radar tower.
 */
function drawMilitaryAirfield(ctx, nightAlpha, timeSec, teamColor, isTraining) {
  // Paved tarmac runway strip
  drawIsoBox(ctx, 0, 5, 23, 16, 1.8, '#334155', '#1e293b', '#0f172a');

  // White dashed runway centerline
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(-17, 1);
  ctx.lineTo(17, 8.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // Sequential blinking approach lights along runway edge
  const activeIdx = Math.floor(timeSec * 5) % 5;
  for (let i = 0; i < 5; i++) {
    const f = i / 4;
    const lx = -16 + f * 32;
    const ly = 3.5 + f * 7.2;
    const isLit = i === activeIdx || nightAlpha > 0.15;
    if (isLit) {
      const col = i === activeIdx ? '#38bdf8' : '#facc15';
      drawEllipse(ctx, lx, ly, i === activeIdx ? 1.9 : 1.3, 1.0, col);
      if (i === activeIdx || nightAlpha > 0.25) {
        drawGlow(ctx, lx, ly, 4.5, i === activeIdx ? 'rgba(56,189,248,0.55)' : `rgba(250,204,21,${(0.35 * nightAlpha).toFixed(3)})`);
      }
    }
  }

  // Arched steel hangar bay
  ctx.fillStyle = '#64748b';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(-6, -3, 11.0, 8.8, 0, Math.PI, 0);
  ctx.lineTo(5.0, 1.8);
  ctx.lineTo(-17.0, 1.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Open lit bay when isTraining
  ctx.fillStyle = isTraining ? '#fde047' : nightAlpha > 0.15 ? '#f59e0b' : '#0f172a';
  ctx.fillRect(-12.2, -4.6, 8.6, 5.8);
  if (isTraining) {
    drawGlow(ctx, -8, -1.8, 9.0, 'rgba(253, 224, 71, 0.52)');
  }
  ctx.fillStyle = teamColor;
  ctx.fillRect(-16.0, -6.0, 20.0, 1.7);

  // Control tower + rotating air-traffic radar dish
  drawIsoBox(ctx, 11.5, -2, 4.4, 4.4, 14, '#cbd5e1', '#94a3b8', '#64748b');
  drawWindowPane(ctx, 9.8, -12.5, 3.4, 2.3, Math.max(nightAlpha, isTraining ? 0.8 : 0), 0.45);
  const rW = Math.cos(timeSec * 3.6) * 4.2;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(11.5, -16);
  ctx.lineTo(11.5, -21);
  ctx.stroke();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(11.5 - rW, -21);
  ctx.lineTo(11.5 + rW, -21);
  ctx.stroke();
}

/**
 * Singularity Core Site: multi-ring levitating crystalline reactor with
 * counter-rotating plasma rings (accelerated harmonic glow when training),
 * orbital energy sparks, and pulsing core beam.
 */
function drawSingularityCoreSite(ctx, nightAlpha, timeSec, teamColor, isTraining) {
  const speed = isTraining ? 2.4 : 1.0;
  const pulse = 0.55 + 0.45 * Math.sin(timeSec * (isTraining ? 9.5 : 4.2));
  const coreY = -21 + Math.sin(timeSec * 2.5) * 1.4;

  // Monumental tiered obsidian/titanium pedestal
  drawIsoBox(ctx, 0, 5, 21, 21, 5, '#334155', '#1e293b', '#0f172a');
  drawIsoBox(ctx, 0, 0, 14, 14, 4, '#475569', '#334155', '#1e293b');

  // Four containment pylons
  for (const [px, py] of [[-12, -2], [12, -2], [0, -9], [0, 5]]) {
    drawIsoBox(ctx, px, py, 2.6, 2.6, 15.5, '#64748b', '#334155', '#1e293b');
    drawEllipse(ctx, px, py - 16, 2.0, 1.2, `rgba(34, 211, 238, ${(0.55 + pulse * 0.45).toFixed(2)})`);
  }

  // Pulsing vertical skyward core beam
  const beamH = isTraining ? 78 : 64;
  if (typeof ctx.createLinearGradient === 'function') {
    const bg = ctx.createLinearGradient(0, coreY, 0, coreY - beamH);
    bg.addColorStop(0, `rgba(34, 211, 238, ${(0.58 + pulse * 0.25).toFixed(2)})`);
    bg.addColorStop(0.5, `rgba(168, 85, 247, ${(0.35 + (isTraining ? 0.2 : 0)).toFixed(2)})`);
    bg.addColorStop(1, 'rgba(168, 85, 247, 0)');
    ctx.fillStyle = bg;
  } else {
    ctx.fillStyle = 'rgba(34, 211, 238, 0.5)';
  }
  ctx.fillRect(-5.5, coreY - beamH, 11, beamH);
  ctx.fillStyle = `rgba(240, 253, 250, ${(0.45 + pulse * 0.4).toFixed(2)})`;
  ctx.fillRect(-1.8, coreY - beamH * 0.85, 3.6, beamH * 0.85);

  // Multi-ring levitating crystalline reactor
  ctx.save();
  ctx.translate(0, coreY);

  drawGlow(
    ctx,
    0,
    0,
    17 + (isTraining ? 5 : 0) + nightAlpha * 4,
    `rgba(34, 211, 238, ${(0.55 + pulse * 0.35).toFixed(2)})`,
    'rgba(168, 85, 247, 0)'
  );

  // Counter-rotating plasma rings
  ctx.save();
  ctx.rotate(timeSec * 1.4 * speed);
  drawEllipse(ctx, 0, 0, 13.0, 5.2, null, '#a855f7', isTraining ? 2.2 : 1.7);
  ctx.restore();

  ctx.save();
  ctx.rotate(-timeSec * 1.9 * speed + Math.PI * 0.35);
  drawEllipse(ctx, 0, 0, 10.8, 4.4, null, '#22d3ee', isTraining ? 2.0 : 1.5);
  ctx.restore();

  drawEllipse(ctx, 0, 0, 8.2, 3.2, null, teamColor, 1.2);

  // Orbital energy sparks
  for (let i = 0; i < 4; i++) {
    const a = timeSec * 2.6 * speed + (i * TWO_PI) / 4;
    const sx = Math.cos(a) * 12.2;
    const sy = Math.sin(a) * 5.8;
    drawEllipse(ctx, sx, sy, 1.5, 1.5, i % 2 === 0 ? '#f0abfc' : '#67e8f9');
  }

  // Levitating crystalline core diamond
  ctx.fillStyle = '#22d3ee';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(0, -6.2);
  ctx.lineTo(4.4, 0);
  ctx.lineTo(0, 6.2);
  ctx.lineTo(-4.4, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render an upgraded 2.5D military, naval, air, or sci-fi production building.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} [building] - Building state (`typeId`, `eraIndex`, `era`, `isTraining`)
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
export function drawCoreBuildingModel(ctx, building = {}, opts = {}) {
  if (!ctx) return;

  const x = num(opts.x, 0);
  const y = num(opts.y, 0);
  const scale = num(opts.scale, 1);
  if (!(scale > 0)) return;

  const eraIndex = clamp(
    Math.round(num(opts.eraIndex, num(building?.eraIndex, num(building?.era, 0)))),
    0,
    7
  );
  const nightAlpha = clamp(num(opts.nightAlpha, 0), 0, 1);
  const timeSec = num(opts.timeSec, 0);
  const teamColor = typeof opts.teamColor === 'string' && opts.teamColor ? opts.teamColor : '#3b82f6';
  const isTraining = Boolean(opts.isTraining || building?.isTraining);

  const rawType = typeof building?.typeId === 'string' ? building.typeId : 'barracks';
  const typeId = CORE_BUILDING_MODEL_TYPES.includes(rawType) ? rawType : 'barracks';

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Ground contact shadow
  drawEllipse(ctx, 0, 5.2, 24.5, 12.2, 'rgba(15, 23, 42, 0.28)');

  switch (typeId) {
    case 'chariot_stable':
      drawChariotStable(ctx, nightAlpha, timeSec, teamColor, isTraining);
      break;
    case 'siege_tank_factory':
      drawSiegeTankFactory(ctx, nightAlpha, timeSec, teamColor, isTraining);
      break;
    case 'drone_hangar':
      drawDroneHangar(ctx, nightAlpha, timeSec, teamColor, isTraining);
      break;
    case 'shipyard':
      drawShipyard(ctx, nightAlpha, timeSec, teamColor, isTraining);
      break;
    case 'military_airfield':
      drawMilitaryAirfield(ctx, nightAlpha, timeSec, teamColor, isTraining);
      break;
    case 'singularity_core_site':
      drawSingularityCoreSite(ctx, nightAlpha, timeSec, teamColor, isTraining);
      break;
    case 'barracks':
    default:
      drawBarracks(ctx, eraIndex, nightAlpha, timeSec, teamColor, isTraining);
      break;
  }

  ctx.restore();
}
