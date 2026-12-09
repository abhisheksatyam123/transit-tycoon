/**
 * Art Track B: Pure code-generated isometric Canvas 2D renderer for
 * Late-Era Nation Buildings (Industrial, Electrical/Oil, and Modern Ages)
 * and steel-crane construction sites.
 *
 * Design constraints:
 *  - 100% pure CanvasRenderingContext2D geometry (ZERO external images, ZERO Math.random, ZERO DOM).
 *  - Railhead Dispatch architectural palette.
 *  - Deterministic live animations driven strictly by `tick`.
 */

/** Railhead Dispatch industrial & modern architectural palette. */
const PALETTE = Object.freeze({
  castIron: '#23201c',
  castIronLight: '#36322c',
  weatheredSteel: '#5a636b',
  weatheredSteelLight: '#76808a',
  weatheredSteelDark: '#3f474e',
  redBrick: '#a34230',
  redBrickLight: '#bc5542',
  redBrickDark: '#7d3022',
  concretePrefab: '#c9c2b4',
  concreteLight: '#ddd7ca',
  concreteDark: '#a59e90',
  glassSlate: '#4a6b7c',
  glassSlateLight: '#698fa2',
  glassSlateDark: '#334d5b',
  timetableBrass: '#e0a12b',
  timetableBrassDark: '#b37d1b',
  furnaceVermilion: '#d94826',
  furnaceCore: '#f6c25b',
  signalGreen: '#2e9b63',
  signalGreenDark: '#1f7046',
  warmCream: '#f3ede0',
  warmCreamShade: '#dcd4c3',
});

/**
 * Every Industrial, Electrical/Oil, and Modern Age building ID from
 * `js/simulation/nationConstruction.js` (`NATION_ERA_BUILDINGS`).
 */
export const MODERN_ERA_BUILDING_IDS = Object.freeze([
  // Era 3: Industrial Age
  'blast_furnace',
  'brick_apartments',
  'technical_university',
  'steel_mill',
  // Era 4: Electrical & Oil Age
  'oil_derrick',
  'oil_refinery',
  'prefab_panel_block',
  'research_institute',
  'power_substation',
  'coal_power_plant',
  'oil_power_plant',
  'concrete_plant',
  'prefab_factory',
  'consumer_goods_factory',
  // Era 5: Modern Age
  'uranium_mine',
  'modern_highrise',
  'nuclear_research_lab',
  'nuclear_power_plant',
  'vehicle_factory',
  'electronics_fab',
  // Nation Infrastructure & Industrial Expansion
  'district_heating_plant',
  'fire_station',
  'construction_office',
  'water_treatment_plant',
  'municipal_hospital',
  'bauxite_mine',
  'aluminum_smelter',
  'border_customs_house',
  'fuel_station',
  'chemical_plant',
  'solar_wind_farm',
]);

const DEFAULT_MODERN_FOOTPRINTS = Object.freeze({
  blast_furnace: [2, 2],
  brick_apartments: [2, 1],
  technical_university: [2, 2],
  steel_mill: [2, 2],
  oil_derrick: [2, 2],
  oil_refinery: [2, 2],
  prefab_panel_block: [2, 2],
  research_institute: [2, 2],
  power_substation: [1, 1],
  uranium_mine: [2, 2],
  modern_highrise: [2, 2],
  nuclear_research_lab: [2, 2],
  coal_power_plant: [3, 2],
  oil_power_plant: [2, 2],
  nuclear_power_plant: [3, 3],
  concrete_plant: [2, 2],
  prefab_factory: [2, 2],
  vehicle_factory: [3, 2],
  consumer_goods_factory: [2, 2],
  electronics_fab: [2, 2],
  district_heating_plant: [2, 2],
  fire_station: [2, 1],
  construction_office: [2, 2],
  water_treatment_plant: [2, 2],
  municipal_hospital: [2, 2],
  bauxite_mine: [2, 2],
  aluminum_smelter: [2, 2],
  border_customs_house: [2, 2],
  fuel_station: [2, 1],
  chemical_plant: [2, 2],
  solar_wind_farm: [3, 2],
});

/** Native authored footprint area for legacy artists so multi-tile scaling is proportional. */
const LEGACY_AUTHORED_AREA = Object.freeze({
  blast_furnace: 2.0,
  brick_apartments: 1.5,
  technical_university: 2.0,
  steel_mill: 2.0,
  oil_derrick: 1.0,
  oil_refinery: 2.0,
  prefab_panel_block: 1.8,
  research_institute: 2.0,
  power_substation: 1.0,
  uranium_mine: 1.5,
  modern_highrise: 2.0,
  nuclear_research_lab: 2.0,
});

/** Clamp a finite number into [min, max]. */
function clamp(v, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

/** Resolve numeric scale from opts. */
function resolveScale(opts) {
  const raw = opts && typeof opts.scale === 'number' && Number.isFinite(opts.scale) ? opts.scale : 1;
  return raw > 0 ? raw : 1;
}

function resolveFootprint(opts, buildingId) {
  const def = DEFAULT_MODERN_FOOTPRINTS[buildingId] || [1, 1];
  if (opts && Array.isArray(opts.footprint) && opts.footprint.length >= 2) {
    const fw = Number(opts.footprint[0]);
    const fh = Number(opts.footprint[1]);
    if (Number.isFinite(fw) && fw > 0 && Number.isFinite(fh) && fh > 0) {
      return [Math.max(1, fw), Math.max(1, fh)];
    }
  }
  return def;
}

/** Draw a full `[fw, fh]` isometric industrial/modern foundation plinth with crisp curb trim. */
function drawFootprintPlinth(ctx, sx, sy, s, fw, fh) {
  if (fw <= 1 && fh <= 1) return;
  const halfU = fw * 15;
  const halfV = fh * 15;
  drawGroundShadow(ctx, sx, sy, s, -halfU, -halfV, halfU * 2, halfV * 2, 1.4);
  drawIsoBox(ctx, sx, sy, s, -halfU, -halfV, halfU * 2, halfV * 2, 0, 2.4, {
    top: PALETTE.concreteDark,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIronLight,
  });
  // Inset architectural apron expansion-joint border
  const inset = 1.6;
  const pt = (u, v) => isoPt(sx, sy, u, v, 2.45, s);
  drawPoly(
    ctx,
    [
      pt(-halfU + inset, -halfV + inset),
      pt(halfU - inset, -halfV + inset),
      pt(halfU - inset, halfV - inset),
      pt(-halfU + inset, halfV - inset),
    ],
    null,
    PALETTE.concreteLight,
    0.55 * s,
  );
}

/**
 * Project local isometric coordinates `(u, v, z)` into screen pixels anchored at `(sx, sy)`.
 * `+u` runs south-east, `+v` runs south-west, `+z` runs vertically upward.
 */
function isoPt(sx, sy, u, v, z, s) {
  return {
    x: sx + (u - v) * s,
    y: sy + (u + v) * 0.5 * s - z * s,
  };
}

/** Fill and optionally stroke a closed polygon. */
function drawPoly(ctx, pts, fill, stroke = null, lineWidth = 1) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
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

/** Stroke a line segment between two 2D points. */
function drawLine(ctx, a, b, stroke, lineWidth = 1) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

/** Draw a soft isometric ground shadow diamond. */
function drawGroundShadow(ctx, sx, sy, s, u0, v0, du, dv, pad = 2.5) {
  const pts = [
    isoPt(sx, sy, u0 - pad, v0 - pad, 0, s),
    isoPt(sx, sy, u0 + du + pad, v0 - pad, 0, s),
    isoPt(sx, sy, u0 + du + pad, v0 + dv + pad, 0, s),
    isoPt(sx, sy, u0 - pad, v0 + dv + pad, 0, s),
  ];
  ctx.save();
  ctx.globalAlpha = 0.24;
  drawPoly(ctx, pts, PALETTE.castIron, null);
  ctx.restore();
}

/**
 * Draw an axis-aligned isometric box spanning `[u0, u0+du] x [v0, v0+dv] x [z0, z0+dz]`.
 * Visible faces: SW face (`v = v0 + dv`, left), SE face (`u = u0 + du`, right), top face (`z = z0 + dz`).
 */
function drawIsoBox(ctx, sx, sy, s, u0, v0, du, dv, z0, dz, colors, stroke = PALETTE.castIron, lw = 0.85) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);
  const u1 = u0 + du;
  const v1 = v0 + dv;
  const z1 = z0 + dz;

  // Left-front (SW) face: v = v1, u from u0 -> u1
  if (dz > 0) {
    drawPoly(
      ctx,
      [p(u0, v1, z0), p(u1, v1, z0), p(u1, v1, z1), p(u0, v1, z1)],
      colors.left,
      stroke,
      lw * s,
    );
    // Right-front (SE) face: u = u1, v from v0 -> v1
    drawPoly(
      ctx,
      [p(u1, v0, z0), p(u1, v1, z0), p(u1, v1, z1), p(u1, v0, z1)],
      colors.right,
      stroke,
      lw * s,
    );
  }
  // Top face: z = z1
  drawPoly(
    ctx,
    [p(u0, v0, z1), p(u1, v0, z1), p(u1, v1, z1), p(u0, v1, z1)],
    colors.top,
    stroke,
    lw * s,
  );
}

/** Draw an isometric vertical cylinder (towers, silos, stacks, tanks). */
function drawIsoCylinder(ctx, sx, sy, s, cu, cv, r, z0, dz, bodyColor, shadeColor, topColor, stroke = PALETTE.castIron) {
  const bot = isoPt(sx, sy, cu, cv, z0, s);
  const top = isoPt(sx, sy, cu, cv, z0 + dz, s);
  const rx = r * s;
  const ry = r * 0.5 * s;

  // Base shadow / bottom half-ellipse + side body
  ctx.beginPath();
  ctx.moveTo(top.x - rx, top.y);
  ctx.lineTo(bot.x - rx, bot.y);
  ctx.ellipse(bot.x, bot.y, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(top.x + rx, top.y);
  ctx.closePath();
  ctx.fillStyle = bodyColor;
  ctx.fill();

  // Right-side cylindrical shading band
  ctx.beginPath();
  ctx.moveTo(top.x + rx * 0.15, top.y + ry * 0.95);
  ctx.lineTo(bot.x + rx * 0.15, bot.y + ry * 0.95);
  ctx.ellipse(bot.x, bot.y, rx, ry, 0, Math.PI * 0.45, 0, true);
  ctx.lineTo(top.x + rx, top.y);
  ctx.closePath();
  ctx.fillStyle = shadeColor;
  ctx.fill();

  // Sunlit left-front cylindrical specular highlight band
  if (dz >= 4 && r >= 2.2) {
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.beginPath();
    ctx.moveTo(top.x - rx * 0.62, top.y + ry * 0.64);
    ctx.lineTo(bot.x - rx * 0.62, bot.y + ry * 0.64);
    ctx.lineTo(bot.x - rx * 0.32, bot.y + ry * 0.88);
    ctx.lineTo(top.x - rx * 0.32, top.y + ry * 0.88);
    ctx.closePath();
    ctx.fillStyle = PALETTE.warmCream;
    ctx.fill();
    ctx.restore();
  }

  if (stroke) {
    ctx.beginPath();
    ctx.moveTo(top.x - rx, top.y);
    ctx.lineTo(bot.x - rx, bot.y);
    ctx.ellipse(bot.x, bot.y, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(top.x + rx, top.y);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.85 * s;
    ctx.stroke();
  }

  // Top ellipse cap
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = topColor;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.85 * s;
    ctx.stroke();
  }
}

/** Draw a curved hyperboloid nuclear cooling tower. */
function drawHyperboloidTower(ctx, sx, sy, s, cu, cv, rBase, rWaist, rTop, z0, dz, bodyColor, shadeColor, rimColor) {
  const bot = isoPt(sx, sy, cu, cv, z0, s);
  const mid = isoPt(sx, sy, cu, cv, z0 + dz * 0.62, s);
  const top = isoPt(sx, sy, cu, cv, z0 + dz, s);
  const rxB = rBase * s;
  const ryB = rBase * 0.5 * s;
  const rxW = rWaist * s;
  const rxT = rTop * s;
  const ryT = rTop * 0.5 * s;

  // Main curved shell
  ctx.beginPath();
  ctx.moveTo(top.x - rxT, top.y);
  ctx.quadraticCurveTo(mid.x - rxW, mid.y, bot.x - rxB, bot.y);
  ctx.ellipse(bot.x, bot.y, rxB, ryB, 0, Math.PI, 0, true);
  ctx.quadraticCurveTo(mid.x + rxW, mid.y, top.x + rxT, top.y);
  ctx.closePath();
  ctx.fillStyle = bodyColor;
  ctx.fill();

  // Right-side shadow curve
  ctx.beginPath();
  ctx.moveTo(top.x + rxT * 0.12, top.y + ryT * 0.9);
  ctx.quadraticCurveTo(mid.x + rxW * 0.25, mid.y, bot.x + rxB * 0.2, bot.y + ryB * 0.92);
  ctx.ellipse(bot.x, bot.y, rxB, ryB, 0, Math.PI * 0.42, 0, true);
  ctx.quadraticCurveTo(mid.x + rxW, mid.y, top.x + rxT, top.y);
  ctx.closePath();
  ctx.fillStyle = shadeColor;
  ctx.fill();

  // Outline
  ctx.beginPath();
  ctx.moveTo(top.x - rxT, top.y);
  ctx.quadraticCurveTo(mid.x - rxW, mid.y, bot.x - rxB, bot.y);
  ctx.ellipse(bot.x, bot.y, rxB, ryB, 0, Math.PI, 0, true);
  ctx.quadraticCurveTo(mid.x + rxW, mid.y, top.x + rxT, top.y);
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 0.9 * s;
  ctx.stroke();

  // Dark hollow opening at top
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, rxT, ryT, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.castIronLight;
  ctx.fill();
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 1.1 * s;
  ctx.stroke();
}

/** Draw an architectural dome on a circular drum. */
function drawIsoDome(ctx, sx, sy, s, cu, cv, r, z0, height, domeColor, highlightColor, ribColor) {
  const base = isoPt(sx, sy, cu, cv, z0, s);
  const rx = r * s;
  const ry = r * 0.5 * s;
  const h = height * s;

  // Dome silhouette
  ctx.beginPath();
  ctx.ellipse(base.x, base.y, rx, ry, 0, 0, Math.PI);
  ctx.bezierCurveTo(base.x - rx, base.y - h * 0.95, base.x + rx, base.y - h * 0.95, base.x + rx, base.y);
  ctx.closePath();
  ctx.fillStyle = domeColor;
  ctx.fill();
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 0.9 * s;
  ctx.stroke();

  // Highlight crescent on sunlit left side
  ctx.beginPath();
  ctx.moveTo(base.x - rx * 0.65, base.y + ry * 0.2);
  ctx.quadraticCurveTo(base.x - rx * 0.45, base.y - h * 0.72, base.x, base.y - h * 0.74);
  ctx.quadraticCurveTo(base.x - rx * 0.15, base.y - h * 0.28, base.x - rx * 0.3, base.y + ry * 0.45);
  ctx.closePath();
  ctx.fillStyle = highlightColor;
  ctx.fill();

  // Architectural meridian ribs
  const apex = { x: base.x, y: base.y - h * 0.76 };
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(apex.x, apex.y);
    ctx.quadraticCurveTo(base.x + i * rx * 0.55, base.y - h * 0.32, base.x + i * rx * 0.52, base.y + ry * 0.8);
    ctx.strokeStyle = ribColor;
    ctx.lineWidth = 0.7 * s;
    ctx.stroke();
  }
}

/**
 * Draw deterministic drifting smoke or steam puffs driven strictly by `tick`.
 * Uses `(tick * speed + offset) % 1` lifecycle so puffs rise, expand, drift, and fade seamlessly.
 */
function drawSmokePlume(ctx, sx, sy, s, cu, cv, zStart, tick, count, baseRadius, color, speed = 0.022, riseZ = 18) {
  ctx.save();
  for (let i = 0; i < count; i++) {
    const raw = (tick * speed + i / count) % 1;
    const t = raw < 0 ? raw + 1 : raw;
    const driftU = t * 7.5 + Math.sin(t * Math.PI * 2 + i) * 1.4;
    const driftV = -t * 3.2;
    const pz = zStart + t * riseZ;
    const pt = isoPt(sx, sy, cu + driftU, cv + driftV, pz, s);
    const radius = (baseRadius + t * baseRadius * 1.35) * s;
    const alpha = Math.sin(t * Math.PI) * 0.58;
    ctx.globalAlpha = Math.max(0.05, alpha);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

/** Draw a layered pulsing glow (molten hearth, beacon, flare, status light). */
function drawGlowPulse(ctx, x, y, radius, pulse, haloColor, coreColor) {
  const p = clamp(pulse, 0, 1);
  ctx.save();
  ctx.globalAlpha = 0.18 + p * 0.24;
  ctx.beginPath();
  ctx.arc(x, y, radius * (1.7 + p * 0.45), 0, Math.PI * 2);
  ctx.fillStyle = haloColor;
  ctx.fill();

  ctx.globalAlpha = 0.55 + p * 0.35;
  ctx.beginPath();
  ctx.arc(x, y, radius * (0.95 + p * 0.2), 0, Math.PI * 2);
  ctx.fillStyle = haloColor;
  ctx.fill();

  ctx.globalAlpha = 0.85 + p * 0.15;
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.48, 0, Math.PI * 2);
  ctx.fillStyle = coreColor;
  ctx.fill();
  ctx.restore();
}

/**
 * Draw an isometric window grid on the SW (`'left'`) or SE (`'right'`) facade of a box.
 * Deterministic hash decides lit vs unlit apartments; `tick` adds gentle periodic light toggles.
 */
function drawWindowGrid(ctx, sx, sy, s, face, u0, v0, du, dv, z0, dz, cols, rows, tick, seed = 7) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);
  const padH = 0.14;
  const padV = 0.14;
  const stepZ = dz / rows;
  const phase = Math.floor(tick / 40);

  for (let r = 0; r < rows; r++) {
    const zb = z0 + r * stepZ + stepZ * padV;
    const zt = z0 + (r + 1) * stepZ - stepZ * padV;
    for (let c = 0; c < cols; c++) {
      const hVal = ((r * 13 + c * 7 + seed + ((r + c) % 3 === 0 ? phase : 0)) * 17) % 11;
      const isWarmLit = hVal < 4;
      const isBrassLit = hVal === 4;
      const fill = isWarmLit
        ? PALETTE.warmCream
        : isBrassLit
          ? PALETTE.timetableBrass
          : PALETTE.glassSlateDark;

      if (face === 'left') {
        const stepU = du / cols;
        const ua = u0 + c * stepU + stepU * padH;
        const ub = u0 + (c + 1) * stepU - stepU * padH;
        const um = (ua + ub) * 0.5;
        const vv = v0 + dv + 0.05;
        drawPoly(ctx, [p(ua, vv, zb), p(ub, vv, zb), p(ub, vv, zt), p(ua, vv, zt)], fill, PALETTE.castIron, 0.45 * s);
        // Recessed lintel shadow & projecting bottom sill
        drawLine(ctx, p(ua, vv, zt - 0.25), p(ub, vv, zt - 0.25), PALETTE.castIron, 0.65 * s);
        drawLine(ctx, p(ua - 0.15, vv, zb - 0.2), p(ub + 0.15, vv, zb - 0.2), PALETTE.concreteLight, 0.85 * s);
        if (stepZ >= 3.4) {
          drawLine(ctx, p(um, vv, zb), p(um, vv, zt), PALETTE.weatheredSteelDark, 0.45 * s);
        }
      } else {
        const stepV = dv / cols;
        const va = v0 + c * stepV + stepV * padH;
        const vb = v0 + (c + 1) * stepV - stepV * padH;
        const vm = (va + vb) * 0.5;
        const uu = u0 + du + 0.05;
        drawPoly(ctx, [p(uu, va, zb), p(uu, vb, zb), p(uu, vb, zt), p(uu, va, zt)], fill, PALETTE.castIron, 0.45 * s);
        // Recessed lintel shadow & projecting bottom sill
        drawLine(ctx, p(uu, va, zt - 0.25), p(uu, vb, zt - 0.25), PALETTE.castIron, 0.65 * s);
        drawLine(ctx, p(uu, va - 0.15, zb - 0.2), p(uu, vb + 0.15, zb - 0.2), PALETTE.concreteDark, 0.85 * s);
        if (stepZ >= 3.4) {
          drawLine(ctx, p(uu, vm, zb), p(uu, vm, zt), PALETTE.castIronLight, 0.45 * s);
        }
      }
    }
  }
}

/**
 * Draw an animated rotating radar/telemetry dish sweeping smoothly with `tick * 0.08`.
 */
function drawTelemetryDish(ctx, sx, sy, s, cu, cv, zBase, tick, dishRadius = 5.2) {
  const angle = tick * 0.08;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const mastBot = isoPt(sx, sy, cu, cv, zBase, s);
  const mastTop = isoPt(sx, sy, cu, cv, zBase + 6, s);

  // Pedestal mast
  drawLine(ctx, mastBot, mastTop, PALETTE.castIron, 1.8 * s);

  // Dish parabolic bowl oriented along sweeping azimuth
  const dishCx = mastTop.x + cosA * 1.4 * s;
  const dishCy = mastTop.y - 1.2 * s + sinA * 0.6 * s;
  const rx = Math.max(1.5, Math.abs(cosA) * dishRadius + 1.8) * s;
  const ry = dishRadius * 0.68 * s;

  ctx.beginPath();
  ctx.ellipse(dishCx, dishCy, rx, ry, sinA * 0.35, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.warmCream;
  ctx.fill();
  ctx.strokeStyle = PALETTE.weatheredSteelDark;
  ctx.lineWidth = 0.9 * s;
  ctx.stroke();

  // Inner parabolic dish ring
  ctx.beginPath();
  ctx.ellipse(dishCx, dishCy, rx * 0.58, ry * 0.58, sinA * 0.35, 0, Math.PI * 2);
  ctx.strokeStyle = PALETTE.glassSlate;
  ctx.lineWidth = 0.7 * s;
  ctx.stroke();

  // Rotating feed horn arm pointing out from dish center
  const hornTip = {
    x: dishCx + cosA * dishRadius * 1.05 * s,
    y: dishCy - 2.6 * s + sinA * dishRadius * 0.45 * s,
  };
  drawLine(ctx, { x: dishCx, y: dishCy }, hornTip, PALETTE.castIron, 1.0 * s);

  // Feed-horn signal tip
  ctx.beginPath();
  ctx.arc(hornTip.x, hornTip.y, 1.3 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.signalGreen;
  ctx.fill();
}

/** Draw a modern recessed lobby doorway with entrance steps and cantilevered canopy. */
function drawEntranceCanopy(ctx, sx, sy, s, face, u0, v0, du, dv, z0, span, doorH, canopyColor = PALETTE.weatheredSteel) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);
  if (face === 'left') {
    const um = u0 + du * 0.5;
    const ua = um - span * 0.5;
    const ub = um + span * 0.5;
    const vv = v0 + dv;
    // Projecting entrance steps
    drawIsoBox(ctx, sx, sy, s, ua - 0.8, vv, span + 1.6, 2.4, z0, 0.7, {
      top: PALETTE.concreteLight,
      left: PALETTE.concretePrefab,
      right: PALETTE.concreteDark,
    });
    // Recessed dark glazed lobby portal
    drawPoly(ctx, [p(ua, vv + 0.08, z0 + 0.7), p(ub, vv + 0.08, z0 + 0.7), p(ub, vv + 0.08, z0 + doorH), p(ua, vv + 0.08, z0 + doorH)], PALETTE.glassSlateDark, PALETTE.castIron, 0.7 * s);
    drawLine(ctx, p(um, vv + 0.1, z0 + 0.7), p(um, vv + 0.1, z0 + doorH), PALETTE.warmCream, 0.65 * s);
    // Cantilevered canopy slab
    drawIsoBox(ctx, sx, sy, s, ua - 1.2, vv, span + 2.4, 3.2, z0 + doorH, 1.0, {
      top: PALETTE.weatheredSteelLight,
      left: canopyColor,
      right: PALETTE.weatheredSteelDark,
    });
  } else {
    const vm = v0 + dv * 0.5;
    const va = vm - span * 0.5;
    const vb = vm + span * 0.5;
    const uu = u0 + du;
    drawIsoBox(ctx, sx, sy, s, uu, va - 0.8, 2.4, span + 1.6, z0, 0.7, {
      top: PALETTE.concreteLight,
      left: PALETTE.concretePrefab,
      right: PALETTE.concreteDark,
    });
    drawPoly(ctx, [p(uu + 0.08, va, z0 + 0.7), p(uu + 0.08, vb, z0 + 0.7), p(uu + 0.08, vb, z0 + doorH), p(uu + 0.08, va, z0 + doorH)], PALETTE.glassSlateDark, PALETTE.castIron, 0.7 * s);
    drawLine(ctx, p(uu + 0.1, vm, z0 + 0.7), p(uu + 0.1, vm, z0 + doorH), PALETTE.warmCream, 0.65 * s);
    drawIsoBox(ctx, sx, sy, s, uu, va - 1.2, 3.2, span + 2.4, z0 + doorH, 1.0, {
      top: PALETTE.weatheredSteelLight,
      left: canopyColor,
      right: PALETTE.weatheredSteelDark,
    });
  }
}

/** Draw a detailed rooftop mechanical HVAC chiller unit with louvered vents and fan grilles. */
function drawRooftopHVAC(ctx, sx, sy, s, u, v, z, du = 7, dv = 5.5, dz = 3.2) {
  const p = (uu, vv, zz) => isoPt(sx, sy, uu, vv, zz, s);
  drawIsoBox(ctx, sx, sy, s, u, v, du, dv, z, dz, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  // Louvered intake grille lines on front face
  for (let i = 1; i <= 2; i++) {
    const zz = z + (dz * i) / 3;
    drawLine(ctx, p(u + 0.8, v + dv + 0.06, zz), p(u + du - 0.8, v + dv + 0.06, zz), PALETTE.castIron, 0.55 * s);
  }
  // Twin rooftop exhaust fan rings
  for (const frac of [0.3, 0.7]) {
    const fc = p(u + du * frac, v + dv * 0.5, z + dz + 0.08);
    ctx.beginPath();
    ctx.ellipse(fc.x, fc.y, Math.min(du, dv) * 0.24 * s, Math.min(du, dv) * 0.12 * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.castIronLight;
    ctx.fill();
    ctx.strokeStyle = PALETTE.castIron;
    ctx.lineWidth = 0.55 * s;
    ctx.stroke();
  }
}

/** Draw a tilted photovoltaic rooftop solar panel array with aluminum frames and cell grid lines. */
function drawRooftopSolarArray(ctx, sx, sy, s, u0, v0, z, cols = 3, rows = 2, pw = 4.2, pd = 3.2) {
  const p = (u, v, zz) => isoPt(sx, sy, u, v, zz, s);
  const gapU = 1.0;
  const gapV = 1.2;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ua = u0 + c * (pw + gapU);
      const va = v0 + r * (pd + gapV);
      const tiltZ = 1.4;
      // Support rack leg
      drawLine(ctx, p(ua + pw * 0.5, va, z), p(ua + pw * 0.5, va, z + tiltZ), PALETTE.weatheredSteelDark, 0.7 * s);
      // Angled dark slate-blue PV panel
      drawPoly(
        ctx,
        [p(ua, va, z + tiltZ), p(ua + pw, va, z + tiltZ), p(ua + pw, va + pd, z + 0.3), p(ua, va + pd, z + 0.3)],
        PALETTE.glassSlateDark,
        PALETTE.concreteLight,
        0.6 * s,
      );
      // Cell grid divider line
      drawLine(ctx, p(ua + pw * 0.5, va, z + tiltZ), p(ua + pw * 0.5, va + pd, z + 0.3), PALETTE.glassSlateLight, 0.45 * s);
    }
  }
}

/** Draw a vertical stack of projecting isometric balconies with guardrails on a facade. */
function drawBalconyStack(ctx, sx, sy, s, face, uStart, vStart, span, zStart, floors, floorStep, depth = 2.2) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);
  for (let f = 0; f < floors; f++) {
    const zb = zStart + f * floorStep;
    if (face === 'left') {
      // Concrete balcony slab
      drawIsoBox(ctx, sx, sy, s, uStart, vStart, span, depth, zb, 0.75, {
        top: PALETTE.concreteLight,
        left: PALETTE.concretePrefab,
        right: PALETTE.concreteDark,
      });
      // Translucent glass/steel guardrail
      ctx.save();
      ctx.globalAlpha = 0.65;
      drawPoly(
        ctx,
        [p(uStart, vStart + depth, zb + 0.75), p(uStart + span, vStart + depth, zb + 0.75), p(uStart + span, vStart + depth, zb + 2.3), p(uStart, vStart + depth, zb + 2.3)],
        PALETTE.glassSlateLight,
        PALETTE.castIron,
        0.5 * s,
      );
      ctx.restore();
      drawLine(ctx, p(uStart, vStart + depth, zb + 2.3), p(uStart + span, vStart + depth, zb + 2.3), PALETTE.warmCream, 0.6 * s);
    } else {
      drawIsoBox(ctx, sx, sy, s, uStart, vStart, depth, span, zb, 0.75, {
        top: PALETTE.concreteLight,
        left: PALETTE.concretePrefab,
        right: PALETTE.concreteDark,
      });
      ctx.save();
      ctx.globalAlpha = 0.65;
      drawPoly(
        ctx,
        [p(uStart + depth, vStart, zb + 0.75), p(uStart + depth, vStart + span, zb + 0.75), p(uStart + depth, vStart + span, zb + 2.3), p(uStart + depth, vStart, zb + 2.3)],
        PALETTE.glassSlate,
        PALETTE.castIron,
        0.5 * s,
      );
      ctx.restore();
      drawLine(ctx, p(uStart + depth, vStart, zb + 2.3), p(uStart + depth, vStart + span, zb + 2.3), PALETTE.concreteLight, 0.6 * s);
    }
  }
}

// ============================================================================
// Era 3: Industrial Age Buildings
// ============================================================================

function drawBlastFurnace(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -22, -22, 44, 44);
  // Concrete & iron foundry plinth
  drawIsoBox(ctx, sx, sy, s, -21, -21, 42, 42, 0, 3.5, {
    top: PALETTE.concreteDark,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIronLight,
  });

  // Back Cowper hot-blast stoves (twin iron cylinders)
  drawIsoCylinder(ctx, sx, sy, s, -10, -11, 5.2, 3.5, 25, PALETTE.weatheredSteel, PALETTE.weatheredSteelDark, PALETTE.castIronLight);
  drawIsoCylinder(ctx, sx, sy, s, 0, -13, 5.2, 3.5, 23, PALETTE.weatheredSteel, PALETTE.weatheredSteelDark, PALETTE.castIronLight);

  // Brass pressure bands on stoves
  for (const dz of [12, 20]) {
    const p1 = isoPt(sx, sy, -10, -11, 3.5 + dz, s);
    ctx.beginPath();
    ctx.ellipse(p1.x, p1.y, 5.3 * s, 2.65 * s, 0, 0, Math.PI);
    ctx.strokeStyle = PALETTE.timetableBrass;
    ctx.lineWidth = 1.0 * s;
    ctx.stroke();
  }

  // Main brick-and-iron blast furnace stack
  drawIsoCylinder(ctx, sx, sy, s, -3, 2, 8.2, 3.5, 16, PALETTE.redBrick, PALETTE.redBrickDark, PALETTE.castIronLight);
  drawIsoCylinder(ctx, sx, sy, s, -3, 2, 5.6, 19.5, 13, PALETTE.castIronLight, PALETTE.castIron, PALETTE.weatheredSteel);

  // Inclined skip-hoist ore bridge
  const hoistBot = isoPt(sx, sy, 16, 10, 4, s);
  const hoistTop = isoPt(sx, sy, -2, 2, 31, s);
  drawLine(ctx, hoistBot, hoistTop, PALETTE.castIron, 2.6 * s);
  drawLine(ctx, hoistBot, hoistTop, PALETTE.timetableBrass, 0.9 * s);

  // Cast-house annex
  drawIsoBox(ctx, sx, sy, s, 5, 5, 13, 13, 3.5, 9, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });

  // Animated molten slag hearth glow pulse
  const slagPulse = 0.5 + 0.5 * Math.sin(tick * 0.16);
  const hearthPt = isoPt(sx, sy, 3.5, 11.5, 7, s);
  drawGlowPulse(ctx, hearthPt.x, hearthPt.y, 4.2 * s, slagPulse, PALETTE.furnaceVermilion, PALETTE.furnaceCore);

  // Glowing slag runner channel across apron
  const runnerA = isoPt(sx, sy, 3.5, 12.5, 4.2, s);
  const runnerB = isoPt(sx, sy, 12, 18.5, 3.8, s);
  drawLine(ctx, runnerA, runnerB, PALETTE.furnaceVermilion, (2.2 + slagPulse * 0.9) * s);
  drawLine(ctx, runnerA, runnerB, PALETTE.furnaceCore, 0.9 * s);

  // Drifting industrial chimney plumes
  drawSmokePlume(ctx, sx, sy, s, -3, 2, 33, tick, 5, 2.8, PALETTE.weatheredSteelLight, 0.022, 18);
  drawSmokePlume(ctx, sx, sy, s, -10, -11, 29, tick + 14, 3, 2.1, PALETTE.concretePrefab, 0.02, 14);
}

function drawBrickApartments(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -22, -13, 44, 26);

  // Stone foundation curb
  drawIsoBox(ctx, sx, sy, s, -21, -12, 42, 24, 0, 2.5, {
    top: PALETTE.concretePrefab,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Main 4-story red-brick tenement mass
  drawIsoBox(ctx, sx, sy, s, -19, -10, 38, 20, 2.5, 24, {
    top: PALETTE.weatheredSteelDark,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });

  // Limestone stringcourse & roof cornice
  drawIsoBox(ctx, sx, sy, s, -19.8, -10.8, 39.6, 21.6, 25.8, 2.2, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });

  // Recessed gravel roof inner deck
  drawIsoBox(ctx, sx, sy, s, -17.5, -8.5, 35, 17, 28, 0.6, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIron,
  });

  // Lit & unlit tenement window grids + recessed entrance canopy & steps
  drawWindowGrid(ctx, sx, sy, s, 'left', -18, -10, 36, 20, 6.2, 18.3, 6, 3, tick, 11);
  drawWindowGrid(ctx, sx, sy, s, 'right', -19, -9, 38, 18, 4.5, 20, 3, 4, tick, 23);
  drawEntranceCanopy(ctx, sx, sy, s, 'left', -19, -10, 38, 20, 2.5, 6.5, 4.6, PALETTE.redBrickDark);
  drawRooftopHVAC(ctx, sx, sy, s, -3, -3, 28.6, 5.5, 4.2, 2.4);

  // Twin rooftop brick chimneys with gentle coal-hearth smoke
  drawIsoBox(ctx, sx, sy, s, -12, -4, 4, 4, 28.5, 5.5, {
    top: PALETTE.castIron,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  drawIsoBox(ctx, sx, sy, s, 8, -4, 4, 4, 28.5, 5.5, {
    top: PALETTE.castIron,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  drawSmokePlume(ctx, sx, sy, s, -10, -2, 34, tick, 3, 1.5, PALETTE.warmCreamShade, 0.016, 11);
}

function drawTechnicalUniversity(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -23, -23, 46, 46);

  // Campus terrace & landscaped courtyard
  drawIsoBox(ctx, sx, sy, s, -22, -22, 44, 44, 0, 2.5, {
    top: PALETTE.concretePrefab,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Courtyard green quad
  drawIsoBox(ctx, sx, sy, s, -6, -6, 20, 20, 2.5, 0.4, {
    top: PALETTE.signalGreen,
    left: PALETTE.signalGreenDark,
    right: PALETTE.signalGreenDark,
  }, null);

  // Back-left engineering wing (NW-SW)
  drawIsoBox(ctx, sx, sy, s, -20, -20, 12, 38, 2.5, 16, {
    top: PALETTE.glassSlate,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  // Back-right hall wing (NW-NE)
  drawIsoBox(ctx, sx, sy, s, -8, -20, 28, 12, 2.5, 16, {
    top: PALETTE.glassSlate,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });

  // Cream cornice trim on wings
  drawIsoBox(ctx, sx, sy, s, -20.5, -20.5, 13, 39, 18.2, 1.4, {
    top: PALETTE.warmCream,
    left: PALETTE.concreteLight,
    right: PALETTE.concreteDark,
  });
  drawIsoBox(ctx, sx, sy, s, -8, -20.5, 28.5, 13, 18.2, 1.4, {
    top: PALETTE.warmCream,
    left: PALETTE.concreteLight,
    right: PALETTE.concreteDark,
  });

  // Academic hall windows
  drawWindowGrid(ctx, sx, sy, s, 'left', -19.5, -20, 11, 38, 4.5, 12.5, 2, 3, tick, 5);
  drawWindowGrid(ctx, sx, sy, s, 'right', -8, -19.5, 28, 11, 4.5, 12.5, 2, 3, tick, 9);

  // Central rotunda drum + architectural dome
  drawIsoCylinder(ctx, sx, sy, s, -11, -11, 7.2, 18.5, 6.5, PALETTE.warmCream, PALETTE.concreteDark, PALETTE.concreteLight);
  drawIsoDome(ctx, sx, sy, s, -11, -11, 7.2, 25, 11, PALETTE.glassSlate, PALETTE.glassSlateLight, PALETTE.timetableBrass);

  // Grand campus entrance canopy facing quad + rooftop HVAC
  drawEntranceCanopy(ctx, sx, sy, s, 'left', -8, -20, 28, 12, 2.5, 7.2, 5.2, PALETTE.glassSlate);
  drawRooftopHVAC(ctx, sx, sy, s, 1, -17, 19.6, 6.5, 5.0, 2.6);
  // Rotating brass anemometer / telemetry dish on observatory flank
  drawTelemetryDish(ctx, sx, sy, s, 12, -14, 19.6, tick, 4.0);
}

function drawSteelMill(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -23, -23, 46, 46);

  // Heavy steel-yard slab
  drawIsoBox(ctx, sx, sy, s, -22, -22, 44, 44, 0, 3, {
    top: PALETTE.weatheredSteelDark,
    left: PALETTE.castIronLight,
    right: PALETTE.castIron,
  });

  // Main rolling mill hall
  drawIsoBox(ctx, sx, sy, s, -19, -15, 28, 22, 3, 14, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });

  // Sawtooth clerestory roof ridges (3 bays)
  for (let i = 0; i < 3; i++) {
    const bu = -18 + i * 9;
    drawIsoBox(ctx, sx, sy, s, bu, -14.5, 7.5, 21, 17, 4.2, {
      top: PALETTE.weatheredSteelLight,
      left: PALETTE.glassSlateLight,
      right: PALETTE.weatheredSteelDark,
    });
  }

  // Bessemer converter bay with glowing molten steel hearth
  drawIsoBox(ctx, sx, sy, s, -16, 8, 18, 11, 3, 10, {
    top: PALETTE.castIronLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.castIron,
  });
  const glowPulse = 0.5 + 0.5 * Math.sin(tick * 0.18 + 1.1);
  const mouth = isoPt(sx, sy, -7, 19.2, 7.5, s);
  drawGlowPulse(ctx, mouth.x, mouth.y, 4.0 * s, glowPulse, PALETTE.furnaceVermilion, PALETTE.furnaceCore);

  // Twin industrial smokestacks with timetable brass rings
  const stacks = [
    { u: 13, v: -13, h: 31 },
    { u: 14, v: -3, h: 27 },
  ];
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i];
    drawIsoCylinder(ctx, sx, sy, s, st.u, st.v, 3.2, 3, st.h, PALETTE.redBrick, PALETTE.redBrickDark, PALETTE.castIron);
    const ringPt = isoPt(sx, sy, st.u, st.v, 3 + st.h - 4, s);
    ctx.beginPath();
    ctx.ellipse(ringPt.x, ringPt.y, 3.35 * s, 1.68 * s, 0, 0, Math.PI);
    ctx.strokeStyle = PALETTE.timetableBrass;
    ctx.lineWidth = 1.2 * s;
    ctx.stroke();
    drawSmokePlume(ctx, sx, sy, s, st.u, st.v, 3 + st.h, tick + i * 19, 4, 2.5, PALETTE.weatheredSteelLight, 0.024, 17);
  }

  // Stacked rolled steel beams in front yard
  for (let i = 0; i < 3; i++) {
    drawIsoBox(ctx, sx, sy, s, 6 + i * 3.5, 11, 2.4, 8, 3, 2.2, {
      top: PALETTE.weatheredSteelLight,
      left: PALETTE.weatheredSteel,
      right: PALETTE.castIronLight,
    });
  }
}

// ============================================================================
// Era 4: Electrical & Oil Age Buildings
// ============================================================================

function drawOilDerrick(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -15, -15, 30, 30);

  // Concrete wellhead pad
  drawIsoBox(ctx, sx, sy, s, -14, -14, 28, 28, 0, 2.2, {
    top: PALETTE.concretePrefab,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Crude oil holding tank on back-right corner
  drawIsoCylinder(ctx, sx, sy, s, 7, -7, 4.8, 2.2, 9.5, PALETTE.weatheredSteel, PALETTE.weatheredSteelDark, PALETTE.concretePrefab);
  const stripePt = isoPt(sx, sy, 7, -7, 7.5, s);
  ctx.beginPath();
  ctx.ellipse(stripePt.x, stripePt.y, 4.9 * s, 2.45 * s, 0, 0, Math.PI);
  ctx.strokeStyle = PALETTE.timetableBrass;
  ctx.lineWidth = 1.1 * s;
  ctx.stroke();

  // Wellhead casing pipe
  drawIsoCylinder(ctx, sx, sy, s, -7, 4, 2.0, 2.2, 4.5, PALETTE.castIronLight, PALETTE.castIron, PALETTE.furnaceVermilion);

  // Steel A-frame Samson post
  const pivot = isoPt(sx, sy, 0, 0, 17, s);
  const legA = isoPt(sx, sy, -3, -3, 2.2, s);
  const legB = isoPt(sx, sy, 3, -3, 2.2, s);
  const legC = isoPt(sx, sy, 0, 4, 2.2, s);
  drawLine(ctx, legA, pivot, PALETTE.castIron, 2.0 * s);
  drawLine(ctx, legB, pivot, PALETTE.weatheredSteelDark, 2.0 * s);
  drawLine(ctx, legC, pivot, PALETTE.castIron, 2.0 * s);

  // Cross-brace on Samson post
  drawLine(ctx, isoPt(sx, sy, -1.6, -1.6, 9, s), isoPt(sx, sy, 1.6, -1.6, 9, s), PALETTE.timetableBrass, 1.0 * s);

  // Smoothly oscillating pumpjack horsehead walking beam driven by Math.sin(tick * 0.14)
  const nod = Math.sin(tick * 0.14);
  const beamTilt = nod * 4.8;
  const headTip = isoPt(sx, sy, -8.5, 4.5, 17.5 + beamTilt, s);
  const tailTip = isoPt(sx, sy, 8.5, -4.5, 17.5 - beamTilt, s);

  // Walking beam girder
  drawLine(ctx, tailTip, headTip, PALETTE.castIron, 3.2 * s);
  drawLine(ctx, tailTip, headTip, PALETTE.timetableBrass, 1.2 * s);

  // Pivot pin
  ctx.beginPath();
  ctx.arc(pivot.x, pivot.y, 2.0 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.timetableBrass;
  ctx.fill();

  // Curved horsehead arc at front tip
  ctx.beginPath();
  ctx.moveTo(headTip.x, headTip.y - 2.6 * s);
  ctx.quadraticCurveTo(headTip.x - 4.2 * s, headTip.y + 0.8 * s, headTip.x - 1.2 * s, headTip.y + 4.4 * s);
  ctx.lineTo(headTip.x + 1.4 * s, headTip.y + 1.6 * s);
  ctx.closePath();
  ctx.fillStyle = PALETTE.furnaceVermilion;
  ctx.fill();
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 0.9 * s;
  ctx.stroke();

  // Reciprocating polished rod from horsehead down into wellhead
  const wellTop = isoPt(sx, sy, -7, 4, 6.7, s);
  drawLine(ctx, { x: headTip.x - 1.5 * s, y: headTip.y + 2.5 * s }, wellTop, PALETTE.castIron, 1.25 * s);

  // Counterweight crank & pitman rod at tail
  const crankBase = isoPt(sx, sy, 7.5, -3.5, 5.2, s);
  drawLine(ctx, tailTip, crankBase, PALETTE.weatheredSteelDark, 1.5 * s);
  ctx.beginPath();
  ctx.arc(crankBase.x, crankBase.y, 2.8 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.timetableBrass;
  ctx.fill();
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 0.85 * s;
  ctx.stroke();
}

function drawOilRefinery(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -23, -23, 46, 46);

  // Concrete containment pad
  drawIsoBox(ctx, sx, sy, s, -22, -22, 44, 44, 0, 2.8, {
    top: PALETTE.concreteDark,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIronLight,
  });

  // Control & pump house
  drawIsoBox(ctx, sx, sy, s, -19, 6, 16, 12, 2.8, 9, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.weatheredSteel,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -18, 6, 14, 12, 5, 5, 3, 1, tick, 19);

  // Fractional distillation towers (3 staggered steel columns)
  drawIsoCylinder(ctx, sx, sy, s, -12, -10, 4.4, 2.8, 29, PALETTE.weatheredSteelLight, PALETTE.weatheredSteelDark, PALETTE.warmCream);
  drawIsoCylinder(ctx, sx, sy, s, -2, -13, 3.8, 2.8, 24, PALETTE.concretePrefab, PALETTE.concreteDark, PALETTE.weatheredSteel);
  drawIsoCylinder(ctx, sx, sy, s, 6, -9, 3.4, 2.8, 20, PALETTE.weatheredSteel, PALETTE.castIronLight, PALETTE.timetableBrass);

  // Pipe manifold bridges connecting distillation columns
  const pipeA = isoPt(sx, sy, -12, -10, 18, s);
  const pipeB = isoPt(sx, sy, -2, -13, 18, s);
  const pipeC = isoPt(sx, sy, 6, -9, 15, s);
  drawLine(ctx, pipeA, pipeB, PALETTE.timetableBrass, 1.6 * s);
  drawLine(ctx, pipeB, pipeC, PALETTE.weatheredSteelDark, 1.4 * s);

  // Spherical Horton fuel storage tank
  const sphereCtr = isoPt(sx, sy, 9, 9, 10, s);
  drawLine(ctx, isoPt(sx, sy, 6, 11, 2.8, s), { x: sphereCtr.x - 3 * s, y: sphereCtr.y + 3 * s }, PALETTE.castIron, 1.3 * s);
  drawLine(ctx, isoPt(sx, sy, 12, 7, 2.8, s), { x: sphereCtr.x + 3 * s, y: sphereCtr.y + 3 * s }, PALETTE.castIron, 1.3 * s);
  ctx.beginPath();
  ctx.arc(sphereCtr.x, sphereCtr.y, 6.2 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.warmCream;
  ctx.fill();
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 0.9 * s;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sphereCtr.x - 1.6 * s, sphereCtr.y - 1.6 * s, 2.2 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.concreteLight;
  ctx.fill();

  // Flare stack tower + animated flickering flare flame
  const flareBot = isoPt(sx, sy, 16, -16, 2.8, s);
  const flareTop = isoPt(sx, sy, 16, -16, 33, s);
  drawLine(ctx, flareBot, flareTop, PALETTE.castIron, 2.4 * s);
  drawLine(ctx, isoPt(sx, sy, 12, -16, 2.8, s), isoPt(sx, sy, 16, -16, 18, s), PALETTE.weatheredSteelDark, 0.9 * s);

  const flicker = 0.5 + 0.35 * Math.sin(tick * 0.27) + 0.15 * Math.cos(tick * 0.41);
  const flameH = (6.2 + flicker * 4.5) * s;
  const flameW = (2.6 + flicker * 1.1) * s;
  const sway = Math.sin(tick * 0.23) * 1.6 * s;

  drawGlowPulse(ctx, flareTop.x + sway * 0.4, flareTop.y - flameH * 0.45, 3.8 * s, flicker, PALETTE.furnaceVermilion, PALETTE.furnaceCore);

  // Outer vermilion flame tongue
  ctx.beginPath();
  ctx.moveTo(flareTop.x - flameW, flareTop.y);
  ctx.quadraticCurveTo(flareTop.x - flameW * 0.4, flareTop.y - flameH * 0.6, flareTop.x + sway, flareTop.y - flameH);
  ctx.quadraticCurveTo(flareTop.x + flameW * 0.8, flareTop.y - flameH * 0.5, flareTop.x + flameW, flareTop.y);
  ctx.closePath();
  ctx.fillStyle = PALETTE.furnaceVermilion;
  ctx.fill();

  // Bright brass-gold core flame
  ctx.beginPath();
  ctx.moveTo(flareTop.x - flameW * 0.5, flareTop.y);
  ctx.quadraticCurveTo(flareTop.x, flareTop.y - flameH * 0.5, flareTop.x + sway * 0.5, flareTop.y - flameH * 0.62);
  ctx.quadraticCurveTo(flareTop.x + flameW * 0.4, flareTop.y - flameH * 0.4, flareTop.x + flameW * 0.5, flareTop.y);
  ctx.closePath();
  ctx.fillStyle = PALETTE.furnaceCore;
  ctx.fill();
}

function drawPrefabPanelBlock(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -22, -19, 44, 38);

  // Concrete courtyard podium with small green strip
  drawIsoBox(ctx, sx, sy, s, -21, -18, 42, 36, 0, 2.2, {
    top: PALETTE.concreteDark,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIronLight,
  });
  drawIsoBox(ctx, sx, sy, s, -18, 10, 36, 6, 2.2, 0.4, {
    top: PALETTE.signalGreen,
    left: PALETTE.signalGreenDark,
    right: PALETTE.signalGreenDark,
  }, null);

  // Main precast concrete slab tower
  drawIsoBox(ctx, sx, sy, s, -18, -13, 36, 21, 2.2, 33, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });

  // Precast vertical & horizontal panel joint seams
  for (let i = 1; i < 4; i++) {
    const uu = -18 + i * 9;
    drawLine(ctx, isoPt(sx, sy, uu, 8, 2.2, s), isoPt(sx, sy, uu, 8, 35.2, s), PALETTE.weatheredSteel, 0.65 * s);
  }
  for (let f = 1; f < 5; f++) {
    const zz = 2.2 + f * 6.6;
    drawLine(ctx, isoPt(sx, sy, -18, 8, zz, s), isoPt(sx, sy, 18, 8, zz, s), PALETTE.weatheredSteel, 0.6 * s);
    drawLine(ctx, isoPt(sx, sy, 18, -13, zz, s), isoPt(sx, sy, 18, 8, zz, s), PALETTE.weatheredSteelDark, 0.6 * s);
  }

  // Lit apartment window grids
  drawWindowGrid(ctx, sx, sy, s, 'left', -17, -13, 34, 21, 6.2, 27, 6, 4, tick, 31);
  drawWindowGrid(ctx, sx, sy, s, 'right', -18, -12, 36, 19, 4.2, 29, 3, 5, tick, 47);

  // Projecting precast concrete balcony stacks & ground-floor entrance canopy
  drawBalconyStack(ctx, sx, sy, s, 'left', -14, 8, 8.5, 8.8, 4, 6.6, 2.1);
  drawBalconyStack(ctx, sx, sy, s, 'left', 5.5, 8, 8.5, 8.8, 4, 6.6, 2.1);
  drawEntranceCanopy(ctx, sx, sy, s, 'left', -18, -13, 36, 21, 2.2, 7.5, 4.8, PALETTE.weatheredSteel);

  // Rooftop HVAC chiller alongside elevator penthouse & aerial mast
  drawRooftopHVAC(ctx, sx, sy, s, 8, -9, 35.2, 6.8, 5.2, 2.8);

  // Rooftop elevator penthouse & aerial mast
  drawIsoBox(ctx, sx, sy, s, -6, -7, 12, 10, 35.2, 4.8, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  const mastBase = isoPt(sx, sy, 0, -2, 40, s);
  const mastTop = isoPt(sx, sy, 0, -2, 47, s);
  drawLine(ctx, mastBase, mastTop, PALETTE.castIron, 1.3 * s);

  // Pulsing rooftop beacon
  const beaconPulse = 0.5 + 0.5 * Math.sin(tick * 0.15);
  drawGlowPulse(ctx, mastTop.x, mastTop.y, 2.4 * s, beaconPulse, PALETTE.furnaceVermilion, PALETTE.warmCream);
}

function drawResearchInstitute(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -23, -23, 46, 46);

  // Modernist campus plaza
  drawIsoBox(ctx, sx, sy, s, -22, -22, 44, 44, 0, 2.4, {
    top: PALETTE.concreteLight,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Landscaped central courtyard lawn
  drawIsoBox(ctx, sx, sy, s, -16, 2, 18, 16, 2.4, 0.4, {
    top: PALETTE.signalGreen,
    left: PALETTE.signalGreenDark,
    right: PALETTE.signalGreenDark,
  }, null);

  // Main modernist concrete & glass lab wing
  drawIsoBox(ctx, sx, sy, s, -19, -19, 38, 17, 2.4, 17, {
    top: PALETTE.warmCream,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  // East wing extension
  drawIsoBox(ctx, sx, sy, s, 4, -2, 15, 20, 2.4, 13, {
    top: PALETTE.warmCream,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });

  // Ribbon glass curtain windows
  drawWindowGrid(ctx, sx, sy, s, 'left', -18, -19, 36, 17, 5, 12, 6, 2, tick, 61);
  drawWindowGrid(ctx, sx, sy, s, 'right', 4, -1, 15, 18, 4.5, 9, 3, 2, tick, 73);

  // Architectural lecture dome on main roof
  drawIsoCylinder(ctx, sx, sy, s, -9, -10, 6.2, 19.4, 3.2, PALETTE.glassSlate, PALETTE.glassSlateDark, PALETTE.warmCream);
  drawIsoDome(ctx, sx, sy, s, -9, -10, 6.2, 22.6, 8.5, PALETTE.warmCream, PALETTE.concreteLight, PALETTE.glassSlate);

  // Cantilevered glass entrance canopy & rooftop photovoltaic solar array
  drawEntranceCanopy(ctx, sx, sy, s, 'left', -19, -19, 38, 17, 2.4, 8.0, 4.8, PALETTE.glassSlate);
  drawRooftopSolarArray(ctx, sx, sy, s, 6, 1, 15.4, 2, 3, 4.8, 3.6);
  // Rotating rooftop radar/telemetry dish (tick * 0.08)
  drawTelemetryDish(ctx, sx, sy, s, 11, -10, 19.4, tick, 5.4);
}

function drawPowerSubstation(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -15, -15, 30, 30);

  // Concrete utility pad
  drawIsoBox(ctx, sx, sy, s, -14, -14, 28, 28, 0, 2.2, {
    top: PALETTE.concretePrefab,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Perimeter cast-iron safety fence outline
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);
  drawPoly(
    ctx,
    [p(-13, -13, 5.5), p(13, -13, 5.5), p(13, 13, 5.5), p(-13, 13, 5.5)],
    null,
    PALETTE.castIronLight,
    0.85 * s,
  );

  // Twin high-voltage transformer banks
  drawIsoBox(ctx, sx, sy, s, -10, -8, 8, 10, 2.2, 8.5, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  drawIsoBox(ctx, sx, sy, s, 1, -8, 8, 10, 2.2, 8.5, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });

  // Porcelain insulator bushings on top of transformers
  for (const cu of [-7, -4, 4, 7]) {
    drawIsoCylinder(ctx, sx, sy, s, cu, -3, 1.1, 10.7, 4.2, PALETTE.warmCream, PALETTE.concreteDark, PALETTE.timetableBrass);
  }

  // Steel H-frame busbar gantry
  const postLBot = p(-9, 6, 2.2);
  const postLTop = p(-9, 6, 19);
  const postRBot = p(8, 6, 2.2);
  const postRTop = p(8, 6, 19);
  drawLine(ctx, postLBot, postLTop, PALETTE.castIron, 1.9 * s);
  drawLine(ctx, postRBot, postRTop, PALETTE.castIron, 1.9 * s);
  drawLine(ctx, postLTop, postRTop, PALETTE.weatheredSteelDark, 1.8 * s);
  drawLine(ctx, p(-9, 6, 14), p(8, 6, 14), PALETTE.timetableBrass, 1.1 * s);

  // Animated status indicator & corona shimmer
  const pulse = 0.5 + 0.5 * Math.sin(tick * 0.2);
  const lamp = p(0, 6, 19.5);
  drawGlowPulse(ctx, lamp.x, lamp.y, 2.0 * s, pulse, PALETTE.signalGreen, PALETTE.warmCream);
}

// ============================================================================
// Era 5: Modern Age Buildings
// ============================================================================

function drawUraniumMine(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -22, -13, 44, 26);

  // Heavy concrete & steel excavation apron
  drawIsoBox(ctx, sx, sy, s, -21, -12, 42, 24, 0, 2.5, {
    top: PALETTE.concreteDark,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIron,
  });

  // Enclosed ore-processing & containment hall
  drawIsoBox(ctx, sx, sy, s, -18, -9, 20, 17, 2.5, 11, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.weatheredSteel,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -17, -9, 18, 17, 6, 5.5, 4, 1, tick, 83);

  // Yellowcake containment silo with hazard brass band
  drawIsoCylinder(ctx, sx, sy, s, 12, -5, 4.6, 2.5, 14, PALETTE.concretePrefab, PALETTE.concreteDark, PALETTE.timetableBrass);
  const bandPt = isoPt(sx, sy, 12, -5, 10, s);
  ctx.beginPath();
  ctx.ellipse(bandPt.x, bandPt.y, 4.7 * s, 2.35 * s, 0, 0, Math.PI);
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 1.6 * s;
  ctx.stroke();

  // Steel headframe winding tower over deep shaft
  const apex = isoPt(sx, sy, 4, 4, 24, s);
  drawLine(ctx, isoPt(sx, sy, 0, 0, 2.5, s), apex, PALETTE.castIron, 2.0 * s);
  drawLine(ctx, isoPt(sx, sy, 8, 0, 2.5, s), apex, PALETTE.weatheredSteelDark, 1.8 * s);
  drawLine(ctx, isoPt(sx, sy, 0, 8, 2.5, s), apex, PALETTE.castIron, 1.8 * s);
  drawLine(ctx, isoPt(sx, sy, 8, 8, 2.5, s), apex, PALETTE.weatheredSteelDark, 2.0 * s);

  // Animated rotating sheave wheel at headframe top
  const wheelR = 3.4 * s;
  ctx.beginPath();
  ctx.arc(apex.x, apex.y, wheelR, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.timetableBrass;
  ctx.fill();
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 1.0 * s;
  ctx.stroke();

  const spokeAng = tick * 0.12;
  for (let i = 0; i < 3; i++) {
    const a = spokeAng + (i * Math.PI) / 3;
    drawLine(
      ctx,
      { x: apex.x - Math.cos(a) * wheelR, y: apex.y - Math.sin(a) * wheelR },
      { x: apex.x + Math.cos(a) * wheelR, y: apex.y + Math.sin(a) * wheelR },
      PALETTE.castIron,
      0.85 * s,
    );
  }

  // Pulsing radiation-monitor status beacon
  const pulse = 0.5 + 0.5 * Math.sin(tick * 0.16);
  const beaconPt = isoPt(sx, sy, 12, -5, 17.5, s);
  drawGlowPulse(ctx, beaconPt.x, beaconPt.y, 2.2 * s, pulse, PALETTE.signalGreen, PALETTE.timetableBrass);
}

function drawModernHighrise(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -22, -22, 44, 44);

  // Landscaped concrete podium plaza
  drawIsoBox(ctx, sx, sy, s, -21, -21, 42, 42, 0, 3.5, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  drawIsoBox(ctx, sx, sy, s, -18, 11, 36, 7, 3.5, 0.4, {
    top: PALETTE.signalGreen,
    left: PALETTE.signalGreenDark,
    right: PALETTE.signalGreenDark,
  }, null);

  // Secondary lower glass wing with sky-balconies & rooftop solar/HVAC
  drawIsoBox(ctx, sx, sy, s, -17, -15, 16, 23, 3.5, 31, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.glassSlate,
    right: PALETTE.glassSlateDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -16, -15, 14, 23, 6, 26, 3, 6, tick, 97);
  drawBalconyStack(ctx, sx, sy, s, 'left', -14.5, 8, 11, 11.5, 4, 5.8, 1.9);
  drawRooftopSolarArray(ctx, sx, sy, s, -15.5, -12, 34.5, 2, 2, 5.2, 4.2);
  drawRooftopHVAC(ctx, sx, sy, s, -14.5, -1, 34.5, 7.5, 6.0, 2.8);

  // Main tall curtain-wall residential skyscraper
  drawIsoBox(ctx, sx, sy, s, -5, -16, 21, 24, 3.5, 48, {
    top: PALETTE.concreteLight,
    left: PALETTE.glassSlate,
    right: PALETTE.glassSlateDark,
  });

  // Diagonal architectural specular reflection stripe on glass facade
  ctx.save();
  ctx.globalAlpha = 0.22;
  drawPoly(
    ctx,
    [
      isoPt(sx, sy, -4, 8.1, 14, s),
      isoPt(sx, sy, 15, 8.1, 32, s),
      isoPt(sx, sy, 15, 8.1, 39, s),
      isoPt(sx, sy, -4, 8.1, 21, s),
    ],
    PALETTE.warmCream,
    null,
  );
  ctx.restore();

  // Lit apartment window grids on main tower + grand podium lobby canopy
  drawWindowGrid(ctx, sx, sy, s, 'left', -4, -16, 19, 24, 9.5, 39.5, 4, 7, tick, 101);
  drawWindowGrid(ctx, sx, sy, s, 'right', -5, -15, 21, 22, 6, 43, 4, 8, tick, 109);
  drawEntranceCanopy(ctx, sx, sy, s, 'left', -5, -16, 21, 24, 3.5, 9.0, 5.4, PALETTE.glassSlate);

  // Crown mechanical penthouse & spire
  drawIsoBox(ctx, sx, sy, s, -1, -11, 13, 14, 51.5, 5, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  const spireBot = isoPt(sx, sy, 5.5, -4, 56.5, s);
  const spireTop = isoPt(sx, sy, 5.5, -4, 66, s);
  drawLine(ctx, spireBot, spireTop, PALETTE.castIron, 1.4 * s);

  // Pulsing rooftop aviation beacon
  const beaconPulse = 0.5 + 0.5 * Math.sin(tick * 0.15 + 0.8);
  drawGlowPulse(ctx, spireTop.x, spireTop.y, 2.5 * s, beaconPulse, PALETTE.furnaceVermilion, PALETTE.warmCream);
}

function drawNuclearResearchLab(ctx, sx, sy, tick, s) {
  drawGroundShadow(ctx, sx, sy, s, -23, -23, 46, 46);

  // Secure concrete research compound apron
  drawIsoBox(ctx, sx, sy, s, -22, -22, 44, 44, 0, 2.6, {
    top: PALETTE.concretePrefab,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Hyperboloid cooling tower in back-right quadrant
  drawHyperboloidTower(
    ctx,
    sx,
    sy,
    s,
    10,
    -10,
    7.8,
    5.0,
    5.6,
    2.6,
    24,
    PALETTE.concreteLight,
    PALETTE.concreteDark,
    PALETTE.weatheredSteel,
  );
  // Billowing white-cream cooling tower steam plume
  drawSmokePlume(ctx, sx, sy, s, 10, -10, 27, tick, 5, 3.6, PALETTE.warmCream, 0.02, 20);

  // Reactor containment drum + ribbed concrete dome in back-left
  drawIsoCylinder(ctx, sx, sy, s, -9, -7, 8.6, 2.6, 12, PALETTE.warmCream, PALETTE.concreteDark, PALETTE.concreteLight);
  drawIsoDome(ctx, sx, sy, s, -9, -7, 8.6, 14.6, 11.5, PALETTE.warmCream, PALETTE.concreteLight, PALETTE.weatheredSteel);

  // Safety green status collar on reactor containment
  const collarPt = isoPt(sx, sy, -9, -7, 13.5, s);
  ctx.beginPath();
  ctx.ellipse(collarPt.x, collarPt.y, 8.75 * s, 4.38 * s, 0, 0, Math.PI);
  ctx.strokeStyle = PALETTE.signalGreen;
  ctx.lineWidth = 1.4 * s;
  ctx.stroke();

  // Modern clean-room laboratory wing in front
  drawIsoBox(ctx, sx, sy, s, -16, 7, 29, 12, 2.6, 10.5, {
    top: PALETTE.concreteLight,
    left: PALETTE.glassSlate,
    right: PALETTE.glassSlateDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -15, 7, 27, 12, 5, 6.5, 5, 1, tick, 127);

  // Rotating rooftop telemetry / radar dish (tick * 0.08)
  drawTelemetryDish(ctx, sx, sy, s, 6, 12, 13.1, tick, 4.6);
}

// ============================================================================
// Power Plants & Manufacturing Factories (Multi-Tile Complexes)
// ============================================================================

/** Coal Power Plant ([3,2]: turbine hall, coal hopper, twin cooling towers with steam plumes) */
function drawCoalPowerPlant(ctx, sx, sy, tick, s) {
  // Main brick & steel turbine hall (center-left)
  drawIsoBox(ctx, sx, sy, s, -36, -18, 34, 34, 2.4, 17, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  // Clerestory roof ridge
  drawIsoBox(ctx, sx, sy, s, -33, -10, 28, 16, 19.4, 4.5, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.glassSlateLight,
    right: PALETTE.weatheredSteelDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -34, -18, 30, 34, 5.5, 11, 5, 2, tick, 131);

  // Elevated coal hopper & inclined conveyor belt (front-left)
  drawIsoBox(ctx, sx, sy, s, -38, 17, 16, 10, 2.4, 9, {
    top: PALETTE.castIron,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIronLight,
  });
  drawLine(
    ctx,
    isoPt(sx, sy, -30, 22, 11.4, s),
    isoPt(sx, sy, -18, 8, 18, s),
    PALETTE.timetableBrass,
    2.2 * s,
  );

  // Twin hyperbolic cooling towers (right) with rising steam plumes
  drawHyperboloidTower(ctx, sx, sy, s, 16, -12, 10.5, 6.8, 7.6, 2.4, 30, PALETTE.concretePrefab, PALETTE.concreteDark, PALETTE.weatheredSteel);
  drawHyperboloidTower(ctx, sx, sy, s, 24, 12, 10.5, 6.8, 7.6, 2.4, 30, PALETTE.concretePrefab, PALETTE.concreteDark, PALETTE.weatheredSteel);
  drawSmokePlume(ctx, sx, sy, s, 16, -12, 33, tick, 5, 4.2, PALETTE.warmCream, 0.02, 22);
  drawSmokePlume(ctx, sx, sy, s, 24, 12, 33, tick + 12, 5, 4.2, PALETTE.warmCream, 0.02, 22);

  // Tall brick flue smokestack
  drawIsoCylinder(ctx, sx, sy, s, -2, -20, 3.4, 2.4, 36, PALETTE.redBrick, PALETTE.redBrickDark, PALETTE.castIron);
  drawSmokePlume(ctx, sx, sy, s, -2, -20, 38.5, tick + 6, 4, 2.8, PALETTE.weatheredSteelLight, 0.024, 18);
}

/** Oil Power Plant ([2,2]: generator hall, cylindrical oil tanks & twin exhaust stacks) */
function drawOilPowerPlant(ctx, sx, sy, tick, s) {
  // Steel-clad generator hall
  drawIsoBox(ctx, sx, sy, s, -24, -18, 28, 24, 2.4, 15, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -23, -18, 26, 24, 5.5, 9.5, 4, 2, tick, 149);

  // Twin cylindrical heavy-oil storage tanks (front-right)
  drawIsoCylinder(ctx, sx, sy, s, 14, -8, 7.2, 2.4, 13, PALETTE.warmCream, PALETTE.concreteDark, PALETTE.concretePrefab);
  drawIsoCylinder(ctx, sx, sy, s, 16, 12, 7.2, 2.4, 13, PALETTE.warmCream, PALETTE.concreteDark, PALETTE.concretePrefab);
  for (const [tu, tv] of [[14, -8], [16, 12]]) {
    const band = isoPt(sx, sy, tu, tv, 11, s);
    ctx.beginPath();
    ctx.ellipse(band.x, band.y, 7.35 * s, 3.68 * s, 0, 0, Math.PI);
    ctx.strokeStyle = PALETTE.timetableBrass;
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
  }
  drawLine(ctx, isoPt(sx, sy, 4, -8, 7, s), isoPt(sx, sy, 14, -8, 7, s), PALETTE.furnaceVermilion, 1.8 * s);
  drawLine(ctx, isoPt(sx, sy, 4, 4, 7, s), isoPt(sx, sy, 16, 12, 7, s), PALETTE.furnaceVermilion, 1.8 * s);

  // Twin tall exhaust stacks with rising plumes
  drawIsoCylinder(ctx, sx, sy, s, -16, -21, 2.8, 17.4, 18, PALETTE.castIronLight, PALETTE.castIron, PALETTE.timetableBrass);
  drawIsoCylinder(ctx, sx, sy, s, -4, -21, 2.8, 17.4, 18, PALETTE.castIronLight, PALETTE.castIron, PALETTE.timetableBrass);
  drawSmokePlume(ctx, sx, sy, s, -16, -21, 35.5, tick, 4, 2.4, PALETTE.weatheredSteelLight, 0.024, 17);
  drawSmokePlume(ctx, sx, sy, s, -4, -21, 35.5, tick + 15, 4, 2.4, PALETTE.weatheredSteelLight, 0.024, 17);

  // Grid status beacon
  const pulse = 0.5 + 0.5 * Math.sin(tick * 0.2);
  const lamp = isoPt(sx, sy, -10, 12, 11, s);
  drawGlowPulse(ctx, lamp.x, lamp.y, 2.2 * s, pulse, PALETTE.signalGreen, PALETTE.warmCream);
}

/** Nuclear Power Plant ([3,3]: massive hyperbolic cooling towers + concrete reactor dome) */
function drawNuclearPowerPlant(ctx, sx, sy, tick, s) {
  // Massive twin hyperbolic cooling towers (back quadrant)
  drawHyperboloidTower(ctx, sx, sy, s, -20, -22, 13.5, 8.8, 9.8, 2.4, 38, PALETTE.concreteLight, PALETTE.concreteDark, PALETTE.weatheredSteel);
  drawHyperboloidTower(ctx, sx, sy, s, 16, -22, 13.5, 8.8, 9.8, 2.4, 38, PALETTE.concreteLight, PALETTE.concreteDark, PALETTE.weatheredSteel);
  drawSmokePlume(ctx, sx, sy, s, -20, -22, 41, tick, 6, 5.2, PALETTE.warmCream, 0.018, 26);
  drawSmokePlume(ctx, sx, sy, s, 16, -22, 41, tick + 16, 6, 5.2, PALETTE.warmCream, 0.018, 26);

  // Concrete reactor containment drum + ribbed dome (center-left)
  drawIsoCylinder(ctx, sx, sy, s, -14, 12, 12.5, 2.4, 16, PALETTE.warmCream, PALETTE.concreteDark, PALETTE.concreteLight);
  drawIsoDome(ctx, sx, sy, s, -14, 12, 12.5, 18.4, 15, PALETTE.warmCream, PALETTE.concreteLight, PALETTE.weatheredSteel);
  const collar = isoPt(sx, sy, -14, 12, 16.5, s);
  ctx.beginPath();
  ctx.ellipse(collar.x, collar.y, 12.7 * s, 6.35 * s, 0, 0, Math.PI);
  ctx.strokeStyle = PALETTE.signalGreen;
  ctx.lineWidth = 1.8 * s;
  ctx.stroke();

  // Turbine & switchyard hall (front-right)
  drawIsoBox(ctx, sx, sy, s, 8, 6, 28, 24, 2.4, 13, {
    top: PALETTE.concreteLight,
    left: PALETTE.glassSlate,
    right: PALETTE.glassSlateDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', 9, 6, 26, 24, 5.5, 7.5, 4, 1, tick, 163);

  // Pulsing safety status beacon
  const pulse = 0.5 + 0.5 * Math.sin(tick * 0.16);
  const beacon = isoPt(sx, sy, 22, 18, 17, s);
  drawGlowPulse(ctx, beacon.x, beacon.y, 2.5 * s, pulse, PALETTE.signalGreen, PALETTE.warmCream);
}

/** Concrete Plant ([2,2]: rotary kiln & twin cement silos) */
function drawConcretePlant(ctx, sx, sy, tick, s) {
  // Twin tall cylindrical cement silos (back-left)
  drawIsoCylinder(ctx, sx, sy, s, -15, -13, 6.8, 2.4, 26, PALETTE.concreteLight, PALETTE.concreteDark, PALETTE.warmCream);
  drawIsoCylinder(ctx, sx, sy, s, -1, -15, 6.8, 2.4, 26, PALETTE.concreteLight, PALETTE.concreteDark, PALETTE.warmCream);
  drawLine(ctx, isoPt(sx, sy, -15, -13, 28.5, s), isoPt(sx, sy, -1, -15, 28.5, s), PALETTE.timetableBrass, 1.8 * s);

  // Inclined rotary kiln drum (center-right)
  drawIsoBox(ctx, sx, sy, s, -6, 2, 24, 10, 2.4, 9.5, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  // Glowing firing hood on kiln
  const kilnPulse = 0.5 + 0.5 * Math.sin(tick * 0.22);
  const kilnMouth = isoPt(sx, sy, 18.2, 7, 7, s);
  drawGlowPulse(ctx, kilnMouth.x, kilnMouth.y, 3.2 * s, kilnPulse, PALETTE.furnaceVermilion, PALETTE.furnaceCore);

  // Dust collector stack + rising plume
  drawIsoCylinder(ctx, sx, sy, s, 16, -12, 3.0, 2.4, 22, PALETTE.redBrick, PALETTE.redBrickDark, PALETTE.castIron);
  drawSmokePlume(ctx, sx, sy, s, 16, -12, 24.5, tick, 4, 2.6, PALETTE.concretePrefab, 0.022, 16);
}

/** Prefab Factory ([2,2]: gantry crane & stacked concrete wall panels) */
function drawPrefabFactory(ctx, sx, sy, tick, s) {
  // Precast casting hall (back)
  drawIsoBox(ctx, sx, sy, s, -24, -22, 46, 18, 2.4, 15, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -22, -22, 42, 18, 6, 8, 6, 1, tick, 173);

  // Stacked concrete wall panels in yard (front-left)
  for (let i = 0; i < 4; i++) {
    drawIsoBox(ctx, sx, sy, s, -22 + i * 5.2, 6, 2.4, 14, 2.4, 10, {
      top: PALETTE.warmCream,
      left: PALETTE.concreteLight,
      right: PALETTE.concreteDark,
    });
  }

  // Overhead yellow-brass gantry crane spanning yard with animated trolley
  const gantryZ = 21;
  for (const [cu, cv] of [[-24, 22], [22, 22], [-24, 2], [22, 2]]) {
    drawLine(ctx, isoPt(sx, sy, cu, cv, 2.4, s), isoPt(sx, sy, cu, cv, gantryZ, s), PALETTE.timetableBrassDark, 1.9 * s);
  }
  drawLine(ctx, isoPt(sx, sy, -24, 22, gantryZ, s), isoPt(sx, sy, 22, 22, gantryZ, s), PALETTE.timetableBrass, 2.4 * s);
  drawLine(ctx, isoPt(sx, sy, -24, 2, gantryZ, s), isoPt(sx, sy, 22, 2, gantryZ, s), PALETTE.timetableBrass, 2.4 * s);

  const trolleyU = Math.sin(tick * 0.08) * 16;
  const bridgeA = isoPt(sx, sy, trolleyU, 2, gantryZ, s);
  const bridgeB = isoPt(sx, sy, trolleyU, 22, gantryZ, s);
  drawLine(ctx, bridgeA, bridgeB, PALETTE.castIron, 2.2 * s);
  const hookTop = isoPt(sx, sy, trolleyU, 12, gantryZ, s);
  const hookBot = isoPt(sx, sy, trolleyU, 12, 13, s);
  drawLine(ctx, hookTop, hookBot, PALETTE.castIron, 1.0 * s);
  drawIsoBox(ctx, sx, sy, s, trolleyU - 3, 10, 6, 4, 9, 4, {
    top: PALETTE.warmCream,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
}

/** Vehicle Factory ([3,2]: sawtooth assembly bays, overhead gantry & parked bus/lorry chassis) */
function drawVehicleFactory(ctx, sx, sy, tick, s) {
  // Long assembly hall (back)
  drawIsoBox(ctx, sx, sy, s, -38, -22, 74, 24, 2.4, 15, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  // 4 sawtooth roof skylights
  for (let i = 0; i < 4; i++) {
    drawIsoBox(ctx, sx, sy, s, -36 + i * 18, -21, 14, 22, 17.4, 4.5, {
      top: PALETTE.weatheredSteelLight,
      left: PALETTE.glassSlateLight,
      right: PALETTE.weatheredSteelDark,
    });
  }
  drawWindowGrid(ctx, sx, sy, s, 'left', -36, -22, 70, 24, 5.5, 8.5, 8, 1, tick, 181);

  // Parked bus & lorry chassis in staging apron (front)
  const chassisColors = [
    { top: PALETTE.furnaceVermilion, left: PALETTE.redBrick, right: PALETTE.redBrickDark },
    { top: PALETTE.timetableBrass, left: PALETTE.timetableBrassDark, right: PALETTE.castIronLight },
    { top: PALETTE.signalGreen, left: PALETTE.signalGreenDark, right: PALETTE.castIronLight },
  ];
  for (let i = 0; i < 3; i++) {
    drawIsoBox(ctx, sx, sy, s, -30 + i * 22, 12, 14, 7, 3.2, 5.2, chassisColors[i]);
  }

  // Animated overhead yard gantry
  const trolleyU = Math.sin(tick * 0.07) * 24;
  drawLine(ctx, isoPt(sx, sy, -34, 24, 2.4, s), isoPt(sx, sy, -34, 24, 21, s), PALETTE.timetableBrassDark, 2.0 * s);
  drawLine(ctx, isoPt(sx, sy, 34, 24, 2.4, s), isoPt(sx, sy, 34, 24, 21, s), PALETTE.timetableBrassDark, 2.0 * s);
  drawLine(ctx, isoPt(sx, sy, -34, 24, 21, s), isoPt(sx, sy, 34, 24, 21, s), PALETTE.timetableBrass, 2.4 * s);
  const trolleyPt = isoPt(sx, sy, trolleyU, 24, 21, s);
  const hookPt = isoPt(sx, sy, trolleyU, 24, 12, s);
  drawLine(ctx, trolleyPt, hookPt, PALETTE.castIron, 1.1 * s);
}

/** Consumer Goods Factory ([2,2]: industrial brick/steel hall & loading bay) */
function drawConsumerGoodsFactory(ctx, sx, sy, tick, s) {
  // Two-story brick & steel factory hall
  drawIsoBox(ctx, sx, sy, s, -22, -20, 40, 24, 2.4, 18, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -20, -20, 36, 24, 5.5, 12, 5, 2, tick, 193);
  drawWindowGrid(ctx, sx, sy, s, 'right', -22, -19, 40, 22, 5.5, 12, 3, 2, tick, 199);

  // Covered loading bay canopy & shipping crates (front)
  drawIsoBox(ctx, sx, sy, s, -18, 6, 32, 12, 2.4, 7.5, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  for (let i = 0; i < 3; i++) {
    drawIsoBox(ctx, sx, sy, s, -14 + i * 9, 19, 5, 5, 2.4, 4.2, {
      top: PALETTE.timetableBrass,
      left: PALETTE.timetableBrassDark,
      right: PALETTE.castIronLight,
    });
  }

  // Boiler smokestack with gentle steam plume
  drawIsoCylinder(ctx, sx, sy, s, 14, -14, 2.8, 2.4, 28, PALETTE.redBrick, PALETTE.redBrickDark, PALETTE.castIron);
  drawSmokePlume(ctx, sx, sy, s, 14, -14, 30.5, tick, 4, 2.4, PALETTE.warmCreamShade, 0.02, 15);
}

/** Electronics Fab ([2,2]: cleanroom facility with rooftop HVAC & telemetry dish) */
function drawElectronicsFab(ctx, sx, sy, tick, s) {
  // Signal-green cleanroom perimeter accent
  drawIsoBox(ctx, sx, sy, s, -26, -26, 52, 52, 2.4, 0.5, {
    top: PALETTE.signalGreen,
    left: PALETTE.signalGreenDark,
    right: PALETTE.signalGreenDark,
  }, null);

  // Main sleek cleanroom hall
  drawIsoBox(ctx, sx, sy, s, -22, -20, 44, 36, 2.9, 15, {
    top: PALETTE.warmCream,
    left: PALETTE.concreteLight,
    right: PALETTE.glassSlateDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -20, -20, 40, 36, 6.5, 8.5, 6, 1, tick, 211);

  // Detailed rooftop HVAC chiller units, cleanroom solar array & entrance canopy
  drawEntranceCanopy(ctx, sx, sy, s, 'left', -22, -20, 44, 36, 2.9, 9.5, 4.8, PALETTE.glassSlate);
  drawRooftopHVAC(ctx, sx, sy, s, -16, -12, 17.9, 12, 9.5, 4.2);
  drawRooftopHVAC(ctx, sx, sy, s, -16, 2, 12, 9.5, 4.2);
  drawRooftopSolarArray(ctx, sx, sy, s, -1, 1, 17.9, 2, 2, 5.0, 4.0);

  // Animated rotating telemetry dish on rooftop
  drawTelemetryDish(ctx, sx, sy, s, 12, -8, 17.9, tick, 5.2);

  // Pulsing cleanroom status beacon
  const pulse = 0.5 + 0.5 * Math.sin(tick * 0.22);
  const beacon = isoPt(sx, sy, 14, 10, 19.5, s);
  drawGlowPulse(ctx, beacon.x, beacon.y, 2.3 * s, pulse, PALETTE.signalGreen, PALETTE.warmCream);
}


/** District Heating Plant ([2,2], ANIMATED: brick-and-steel boiler house, insulated steam pipes, twin dark smokestacks with steam plumes) */
function drawDistrictHeatingPlant(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Main brick-and-steel boiler house (u: -24..8, v: -20..10)
  drawIsoBox(ctx, sx, sy, s, -24, -20, 32, 28, 2.4, 17, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  // Steel rooftop clerestory monitor
  drawIsoBox(ctx, sx, sy, s, -20, -14, 24, 14, 19.4, 4.2, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.glassSlate,
    right: PALETTE.weatheredSteelDark,
  });
  // Tall boiler hall windows
  drawWindowGrid(ctx, sx, sy, s, 'left', -22, -20, 28, 28, 6.2, 10.5, 4, 2, tick, 223);
  drawWindowGrid(ctx, sx, sy, s, 'right', -24, -18, 32, 24, 6.2, 10.5, 3, 2, tick, 227);

  // Warm furnace inspection vent glow on front SW facade
  const ventPulse = 0.5 + 0.5 * Math.sin(tick * 0.22);
  const ventPt = p(-8, 8.2, 5.0);
  drawGlowPulse(ctx, ventPt.x, ventPt.y, 2.6 * s, ventPulse, PALETTE.furnaceVermilion, PALETTE.furnaceCore);

  // Insulated steam main pipes running across front-right yard (inside [-28, 28])
  const pipeYOffsets = [13, 19];
  for (const pv of pipeYOffsets) {
    // Trestle supports
    for (const pu of [-18, -4, 10, 22]) {
      drawIsoBox(ctx, sx, sy, s, pu - 1, pv - 1, 2, 2, 2.4, 4.8, {
        top: PALETTE.weatheredSteelLight,
        left: PALETTE.weatheredSteelDark,
        right: PALETTE.castIronLight,
      });
    }
    // Insulated silver-cream pipe body
    drawLine(ctx, p(-22, pv, 7.6), p(25, pv, 7.6), PALETTE.castIron, 3.6 * s);
    drawLine(ctx, p(-22, pv, 7.8), p(25, pv, 7.8), PALETTE.concreteLight, 2.2 * s);
    // Brass expansion collar joints
    for (const ju of [-11, 3, 17]) {
      const jp = p(ju, pv, 7.8);
      ctx.beginPath();
      ctx.arc(jp.x, jp.y, 1.5 * s, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.timetableBrass;
      ctx.fill();
    }
  }
  // Feed risers from boiler house into steam mains
  drawLine(ctx, p(4, 8, 9.5), p(4, 19, 7.8), PALETTE.concretePrefab, 2.2 * s);
  drawLine(ctx, p(-12, 8, 9.5), p(-12, 13, 7.8), PALETTE.concretePrefab, 2.2 * s);

  // Twin dark smokestacks (right-back yard, cleanly inside [-28, 28])
  const stacks = [
    { u: 16, v: -16, h: 33 },
    { u: 22, v: -4, h: 29 },
  ];
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i];
    drawIsoCylinder(ctx, sx, sy, s, st.u, st.v, 3.1, 2.4, st.h, PALETTE.castIronLight, PALETTE.castIron, PALETTE.castIron);
    // Vermilion & brass band near stack crown
    drawIsoCylinder(ctx, sx, sy, s, st.u, st.v, 3.25, 2.4 + st.h - 5.5, 2.0, PALETTE.furnaceVermilion, PALETTE.redBrickDark, PALETTE.furnaceVermilion, null);
    drawSmokePlume(ctx, sx, sy, s, st.u, st.v, 2.4 + st.h + 0.5, tick + i * 11, 5, 2.7, PALETTE.warmCream, 0.024, 18);
  }
}

/** Fire Station ([2,1]: red-brick firehouse, twin arched red apparatus bay doors, hose-drying bell tower, brass alarm lamp) */
function drawFireStation(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Concrete apparatus apron along front SW edge (staying inside [-28, 28] x [-13, 13])
  drawIsoBox(ctx, sx, sy, s, -24, 7.5, 34, 5.5, 2.4, 0.5, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  }, null);

  // Main red-brick firehouse hall (u: -25..10, v: -11..8)
  drawIsoBox(ctx, sx, sy, s, -25, -11, 35, 19, 2.4, 15.5, {
    top: PALETTE.weatheredSteelDark,
    left: PALETTE.redBrick,
    right: PALETTE.redBrickDark,
  });
  // Concrete parapet trim
  drawIsoBox(ctx, sx, sy, s, -25.5, -11.5, 36, 20, 17.6, 1.4, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });

  // Twin arched red apparatus bay doors on SW front face (v = 8)
  const bayStarts = [-21, -5];
  for (const bu of bayStarts) {
    const bw = 11;
    // Recessed dark bay arch surround
    drawPoly(
      ctx,
      [
        p(bu, 8.1, 2.4),
        p(bu + bw, 8.1, 2.4),
        p(bu + bw, 8.1, 8.4),
        p(bu + bw * 0.82, 8.1, 10.2),
        p(bu + bw * 0.18, 8.1, 10.2),
        p(bu, 8.1, 8.4),
      ],
      PALETTE.castIron,
      PALETTE.concreteLight,
      0.85 * s,
    );
    // Vermilion apparatus bay double doors inside arch
    drawPoly(
      ctx,
      [
        p(bu + 0.9, 8.15, 2.6),
        p(bu + bw - 0.9, 8.15, 2.6),
        p(bu + bw - 0.9, 8.15, 8.0),
        p(bu + bw * 0.8, 8.15, 9.4),
        p(bu + bw * 0.2, 8.15, 9.4),
        p(bu + 0.9, 8.15, 8.0),
      ],
      PALETTE.furnaceVermilion,
      PALETTE.castIron,
      0.65 * s,
    );
    // Center door seam & upper door glass transom
    drawLine(ctx, p(bu + bw * 0.5, 8.2, 2.6), p(bu + bw * 0.5, 8.2, 9.3), PALETTE.castIron, 0.8 * s);
    drawLine(ctx, p(bu + 1.4, 8.2, 6.8), p(bu + bw - 1.4, 8.2, 6.8), PALETTE.warmCream, 1.0 * s);
  }

  // Upper crew quarters windows above bay doors
  drawWindowGrid(ctx, sx, sy, s, 'left', -22, -11, 29, 19, 11.4, 5.2, 4, 1, tick, 233);

  // Brass alarm lamp mounted between bay arches
  const lampPt = p(-7.5, 8.5, 10.6);
  drawGlowPulse(ctx, lampPt.x, lampPt.y, 2.1 * s, 0.72, PALETTE.timetableBrass, PALETTE.furnaceCore);

  // Tall hose-drying bell tower on right (u: 10..23, v: -10..4)
  drawIsoBox(ctx, sx, sy, s, 10, -10, 13, 14, 2.4, 26, {
    top: PALETTE.concretePrefab,
    left: PALETTE.redBrickLight,
    right: PALETTE.redBrickDark,
  });
  // Belfry arched louver openings
  drawPoly(
    ctx,
    [p(13, 4.1, 21.5), p(20, 4.1, 21.5), p(20, 4.1, 26.5), p(13, 4.1, 26.5)],
    PALETTE.castIron,
    PALETTE.concreteLight,
    0.75 * s,
  );
  drawPoly(
    ctx,
    [p(23.1, -6, 21.5), p(23.1, 0, 21.5), p(23.1, 0, 26.5), p(23.1, -6, 26.5)],
    PALETTE.castIron,
    PALETTE.concreteLight,
    0.75 * s,
  );
  // Brass fire bell visible in belfry
  const bellPt = p(16.5, 4.2, 23.6);
  ctx.beginPath();
  ctx.arc(bellPt.x, bellPt.y, 1.7 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.timetableBrass;
  ctx.fill();
  // Dark pyramidal bell tower cap
  const apex = p(16.5, -3, 35.5);
  drawPoly(ctx, [p(9.5, 4.5, 28.4), p(23.5, 4.5, 28.4), apex], PALETTE.weatheredSteel, PALETTE.castIron, 0.85 * s);
  drawPoly(ctx, [p(23.5, -10.5, 28.4), p(23.5, 4.5, 28.4), apex], PALETTE.weatheredSteelDark, PALETTE.castIron, 0.85 * s);
}

/** Construction Office ([2,2], ANIMATED: dispatch trailer/hall, yellow crane & dump truck, steel girder yard, rotating beacon) */
function drawConstructionOffice(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Dispatch office trailer / field hall (back-left: u: -25..2, v: -23..-5)
  drawIsoBox(ctx, sx, sy, s, -25, -23, 27, 18, 2.4, 10.5, {
    top: PALETTE.concreteLight,
    left: PALETTE.warmCream,
    right: PALETTE.warmCreamShade,
  });
  // High-visibility brass safety fascia band around roofline
  drawIsoBox(ctx, sx, sy, s, -25.4, -23.4, 27.8, 18.8, 11.4, 1.6, {
    top: PALETTE.concreteLight,
    left: PALETTE.timetableBrass,
    right: PALETTE.timetableBrassDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -23, -23, 23, 18, 5.2, 5.0, 4, 1, tick, 239);

  // Rotating roof hazard beacon (animated with tick)
  const bBase = p(-11, -14, 13.0);
  const bTop = p(-11, -14, 16.5);
  drawLine(ctx, bBase, bTop, PALETTE.castIron, 1.5 * s);
  const beaconAngle = tick * 0.24;
  const sweepX = bTop.x + Math.cos(beaconAngle) * 5.2 * s;
  const sweepY = bTop.y + Math.sin(beaconAngle) * 2.4 * s;
  ctx.save();
  ctx.globalAlpha = 0.32;
  drawLine(ctx, bTop, { x: sweepX, y: sweepY }, PALETTE.furnaceCore, 2.8 * s);
  ctx.restore();
  const beaconPulse = 0.5 + 0.5 * Math.sin(beaconAngle * 2);
  drawGlowPulse(ctx, bTop.x, bTop.y, 2.2 * s, beaconPulse, PALETTE.timetableBrass, PALETTE.furnaceCore);

  // Steel girder & I-beam storage yard (back-right: u: 6..25, v: -23..-3)
  const girderColors = [PALETTE.weatheredSteelLight, PALETTE.furnaceVermilion, PALETTE.weatheredSteel];
  for (let i = 0; i < 4; i++) {
    drawIsoBox(ctx, sx, sy, s, 7, -21 + i * 4.6, 17, 2.8, 2.4, 2.6, {
      top: girderColors[i % girderColors.length],
      left: PALETTE.weatheredSteelDark,
      right: PALETTE.castIronLight,
    });
  }
  drawIsoBox(ctx, sx, sy, s, 9, -18, 13, 2.8, 5.0, 2.4, {
    top: PALETTE.furnaceVermilion,
    left: PALETTE.redBrickDark,
    right: PALETTE.castIronLight,
  });

  // Parked yellow dump truck silhouette (front-left: u: -22..-6, v: 8..20)
  // Chassis & dump bed
  drawIsoBox(ctx, sx, sy, s, -21, 9, 10, 9, 3.6, 5.2, {
    top: PALETTE.timetableBrass,
    left: PALETTE.timetableBrass,
    right: PALETTE.timetableBrassDark,
  });
  // Truck cab
  drawIsoBox(ctx, sx, sy, s, -11, 10, 5.5, 7, 3.6, 5.8, {
    top: PALETTE.timetableBrass,
    left: PALETTE.glassSlateLight,
    right: PALETTE.timetableBrassDark,
  });
  // Wheels
  for (const wu of [-19, -13, -8.5]) {
    const wp = p(wu, 18.2, 3.6);
    ctx.beginPath();
    ctx.arc(wp.x, wp.y, 1.9 * s, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.castIron;
    ctx.fill();
  }

  // Parked yellow mobile crane silhouette (front-right: u: 5..22, v: 6..20)
  drawIsoBox(ctx, sx, sy, s, 6, 9, 14, 8, 3.4, 3.2, {
    top: PALETTE.weatheredSteelDark,
    left: PALETTE.timetableBrass,
    right: PALETTE.timetableBrassDark,
  });
  drawIsoBox(ctx, sx, sy, s, 9, 10, 7, 6, 6.6, 4.4, {
    top: PALETTE.timetableBrass,
    left: PALETTE.glassSlateLight,
    right: PALETTE.timetableBrassDark,
  });
  // Angled crane boom resting across yard
  const boomBase = p(13, 13, 9.6);
  const boomTip = p(24, 2, 22.5);
  drawLine(ctx, boomBase, boomTip, PALETTE.timetableBrass, 2.4 * s);
  drawLine(ctx, p(12.2, 13.5, 10.6), boomTip, PALETTE.castIron, 0.9 * s);
  // Hanging hook
  drawLine(ctx, boomTip, p(24, 2, 16.5), PALETTE.castIron, 0.9 * s);
}

/** Water Treatment Plant ([2,2], ANIMATED: dual circular concrete clarifier basins with rotating scraper bridges + pump control house) */
function drawWaterTreatmentPlant(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Pump control house (back-left: u: -25..-6, v: -25..-8)
  drawIsoBox(ctx, sx, sy, s, -25, -25, 19, 17, 2.4, 12.5, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  drawWindowGrid(ctx, sx, sy, s, 'left', -23, -25, 15, 17, 5.8, 6.8, 3, 1, tick, 241);
  // Rooftop pressure vessel
  drawIsoCylinder(ctx, sx, sy, s, -15, -17, 3.2, 14.9, 4.5, PALETTE.weatheredSteelLight, PALETTE.weatheredSteelDark, PALETTE.concreteLight);

  // Dual circular concrete clarifier basins (cleanly inside [-28, 28] x [-28, 28])
  const basins = [
    { u: 11, v: -11, r: 12.2, phase: 0 },
    { u: -8, v: 11, r: 12.2, phase: 1.55 },
  ];

  for (const b of basins) {
    // Outer concrete basin wall
    drawIsoCylinder(
      ctx,
      sx,
      sy,
      s,
      b.u,
      b.v,
      b.r,
      2.4,
      4.4,
      PALETTE.concretePrefab,
      PALETTE.concreteDark,
      PALETTE.concreteLight,
    );

    // Recessed blue-teal water surface inside clarifier rim
    const topCenter = p(b.u, b.v, 6.6);
    const waterRx = (b.r - 1.5) * s;
    const waterRy = (b.r - 1.5) * 0.5 * s;
    ctx.beginPath();
    ctx.ellipse(topCenter.x, topCenter.y, waterRx, waterRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.glassSlateLight;
    ctx.fill();
    ctx.strokeStyle = PALETTE.glassSlateDark;
    ctx.lineWidth = 0.8 * s;
    ctx.stroke();

    // Inner settling ring
    ctx.beginPath();
    ctx.ellipse(topCenter.x, topCenter.y, waterRx * 0.55, waterRy * 0.55, 0, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.glassSlate;
    ctx.lineWidth = 0.7 * s;
    ctx.stroke();

    // Animated rotating scraper bridge truss (driven strictly by tick)
    const angle = tick * 0.045 + b.phase;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const tipA = {
      x: topCenter.x - cosA * waterRx * 0.94,
      y: topCenter.y - sinA * waterRy * 0.94 - 0.8 * s,
    };
    const tipB = {
      x: topCenter.x + cosA * waterRx * 0.94,
      y: topCenter.y + sinA * waterRy * 0.94 - 0.8 * s,
    };
    drawLine(ctx, tipA, tipB, PALETTE.castIron, 2.2 * s);
    drawLine(ctx, { x: tipA.x, y: tipA.y - 0.9 * s }, { x: tipB.x, y: tipB.y - 0.9 * s }, PALETTE.weatheredSteelLight, 1.1 * s);

    // Center drive motor hub
    ctx.beginPath();
    ctx.arc(topCenter.x, topCenter.y - 1.0 * s, 2.1 * s, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.timetableBrass;
    ctx.fill();
    ctx.strokeStyle = PALETTE.castIron;
    ctx.lineWidth = 0.7 * s;
    ctx.stroke();
  }

  // Chemical dosing tank & pipe manifold (front-right: u: 12..23, v: 10..22)
  drawIsoCylinder(ctx, sx, sy, s, 17, 15, 4.2, 2.4, 8.5, PALETTE.weatheredSteelLight, PALETTE.weatheredSteelDark, PALETTE.concreteLight);
  drawLine(ctx, p(13, 15, 5.5), p(4, 12, 5.5), PALETTE.weatheredSteel, 1.8 * s);
}

/** Municipal Hospital ([2,2]: crisp cream/stone multi-wing medical building, vermilion cross emblem, ambulance bay, lit ward windows) */
function drawMunicipalHospital(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Main rear medical wing (u: -24..22, v: -22..-4)
  drawIsoBox(ctx, sx, sy, s, -24, -22, 46, 18, 2.4, 21, {
    top: PALETTE.concreteLight,
    left: PALETTE.warmCream,
    right: PALETTE.warmCreamShade,
  });
  // Left projecting clinical wing (u: -24..-6, v: -4..16)
  drawIsoBox(ctx, sx, sy, s, -24, -4, 18, 20, 2.4, 16, {
    top: PALETTE.concreteLight,
    left: PALETTE.warmCream,
    right: PALETTE.warmCreamShade,
  });

  // Lit ward window grids on both wings
  drawWindowGrid(ctx, sx, sy, s, 'left', -22, -4, 14, 20, 5.2, 11.2, 3, 3, tick, 251);
  drawWindowGrid(ctx, sx, sy, s, 'right', -24, -20, 46, 14, 6.0, 14.5, 3, 3, tick, 257);
  drawWindowGrid(ctx, sx, sy, s, 'left', -4, -22, 24, 18, 10.5, 10.5, 4, 2, tick, 263);

  // Crisp vermilion cross emblem on main rooftop (isometric projection)
  const crossZ = 23.5;
  drawPoly(ctx, [p(-5, -16, crossZ), p(3, -16, crossZ), p(3, -10, crossZ), p(-5, -10, crossZ)], PALETTE.furnaceVermilion, null);
  drawPoly(ctx, [p(-10, -14.5, crossZ), p(8, -14.5, crossZ), p(8, -11.5, crossZ), p(-10, -11.5, crossZ)], PALETTE.furnaceVermilion, null);
  drawPoly(ctx, [p(-2.5, -19.5, crossZ), p(0.5, -19.5, crossZ), p(0.5, -6.5, crossZ), p(-2.5, -6.5, crossZ)], PALETTE.furnaceVermilion, null);

  // Vermilion cross emblem on front clinical wing parapet facade (v = 16)
  drawPoly(ctx, [p(-16.2, 16.1, 13.8), p(-13.8, 16.1, 13.8), p(-13.8, 16.1, 17.8), p(-16.2, 16.1, 17.8)], PALETTE.furnaceVermilion, null);
  drawPoly(ctx, [p(-18.2, 16.1, 15.0), p(-11.8, 16.1, 15.0), p(-11.8, 16.1, 16.6), p(-18.2, 16.1, 16.6)], PALETTE.furnaceVermilion, null);

  // Covered emergency ambulance bay canopy (front-right: u: -4..20, v: 0..16)
  drawIsoBox(ctx, sx, sy, s, -4, 0, 22, 14, 7.6, 1.6, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  // Canopy support columns
  for (const cu of [-2, 16]) {
    drawIsoBox(ctx, sx, sy, s, cu, 12.5, 1.5, 1.5, 2.4, 5.2, {
      top: PALETTE.concreteLight,
      left: PALETTE.concretePrefab,
      right: PALETTE.concreteDark,
    });
  }
  // Parked cream-and-vermilion ambulance in the bay
  drawIsoBox(ctx, sx, sy, s, 2, 4, 11, 5.5, 2.8, 3.8, {
    top: PALETTE.warmCream,
    left: PALETTE.warmCream,
    right: PALETTE.warmCreamShade,
  });
  drawLine(ctx, p(2.4, 9.6, 4.6), p(12.6, 9.6, 4.6), PALETTE.furnaceVermilion, 1.3 * s);
  // Detailed rooftop mechanical HVAC penthouse & clinical wing solar panels
  drawRooftopHVAC(ctx, sx, sy, s, 10, -18, 23.4, 8, 8, 3.6);
  drawRooftopSolarArray(ctx, sx, sy, s, -21, -1, 18.4, 2, 2, 5.2, 4.4);
}

/** Bauxite Mine ([2,2], ANIMATED: reddish-ochre terraced open-pit excavation, conveyor belt & ore crusher hopper with animated belt/dust) */
function drawBauxiteMine(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Reddish-ochre terraced open-pit excavation (left & front: u: -25..10, v: -16..24)
  const terraces = [
    { u0: -25, v0: -16, du: 35, dv: 40, z: 2.5, fill: PALETTE.redBrickLight },
    { u0: -21, v0: -11, du: 27, dv: 30, z: 1.5, fill: PALETTE.redBrick },
    { u0: -17, v0: -6, du: 19, dv: 20, z: 0.6, fill: PALETTE.redBrickDark },
    { u0: -13, v0: -1, du: 11, dv: 10, z: 0.0, fill: PALETTE.castIronLight },
  ];
  for (const t of terraces) {
    drawPoly(
      ctx,
      [
        p(t.u0, t.v0, t.z),
        p(t.u0 + t.du, t.v0, t.z),
        p(t.u0 + t.du, t.v0 + t.dv, t.z),
        p(t.u0, t.v0 + t.dv, t.z),
      ],
      t.fill,
      PALETTE.castIron,
      0.8 * s,
    );
  }
  // Haulage ramp switchback line descending into pit
  drawLine(ctx, p(-22, 18, 2.5), p(-15, 14, 1.5), PALETTE.concreteDark, 1.4 * s);
  drawLine(ctx, p(-15, 14, 1.5), p(-11, 5, 0.6), PALETTE.concreteDark, 1.2 * s);

  // Steel ore crusher hopper & processing tower (back-right: u: 10..25, v: -23..-7)
  drawIsoBox(ctx, sx, sy, s, 11, -22, 14, 14, 2.4, 11, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.weatheredSteelLight,
    right: PALETTE.weatheredSteelDark,
  });
  // Open ore hopper bin filled with reddish-ochre bauxite
  drawIsoBox(ctx, sx, sy, s, 12.5, -20.5, 11, 11, 13.4, 3.6, {
    top: PALETTE.redBrickLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.castIronLight,
  });

  // Inclined conveyor belt gantry climbing from pit rim to crusher hopper
  const beltStartU = -7;
  const beltStartV = 3;
  const beltStartZ = 1.6;
  const beltEndU = 14;
  const beltEndV = -14;
  const beltEndZ = 16.5;

  // Conveyor support trestle legs
  drawLine(ctx, p(0, -3, 1.8), p(0, -3, 7.2), PALETTE.castIron, 1.4 * s);
  drawLine(ctx, p(7, -8.5, 2.4), p(7, -8.5, 11.8), PALETTE.castIron, 1.4 * s);
  // Belt steel rails
  drawLine(ctx, p(beltStartU, beltStartV, beltStartZ), p(beltEndU, beltEndV, beltEndZ), PALETTE.castIron, 3.6 * s);
  drawLine(ctx, p(beltStartU, beltStartV, beltStartZ + 0.5), p(beltEndU, beltEndV, beltEndZ + 0.5), PALETTE.weatheredSteelLight, 1.8 * s);

  // Animated moving bauxite ore lumps traveling up the conveyor belt
  const lumpCount = 5;
  for (let i = 0; i < lumpCount; i++) {
    const raw = (tick * 0.035 + i / lumpCount) % 1;
    const f = raw < 0 ? raw + 1 : raw;
    const lu = beltStartU + (beltEndU - beltStartU) * f;
    const lv = beltStartV + (beltEndV - beltStartV) * f;
    const lz = beltStartZ + (beltEndZ - beltStartZ) * f + 1.0;
    const lp = p(lu, lv, lz);
    ctx.beginPath();
    ctx.arc(lp.x, lp.y, 1.65 * s, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.redBrickLight;
    ctx.fill();
    ctx.strokeStyle = PALETTE.castIron;
    ctx.lineWidth = 0.55 * s;
    ctx.stroke();
  }

  // Animated reddish-tan ore dust puffs rising from crusher hopper
  drawSmokePlume(ctx, sx, sy, s, 18, -15, 17.5, tick, 4, 2.3, PALETTE.redBrickLight, 0.025, 13);

  // Stockpile mound of crushed bauxite (front-right: u: 14..24, v: 6..18)
  drawPoly(
    ctx,
    [p(14, 16, 2.4), p(24, 16, 2.4), p(24, 6, 2.4), p(19, 11, 8.8)],
    PALETTE.redBrick,
    PALETTE.castIron,
    0.75 * s,
  );
  drawPoly(
    ctx,
    [p(14, 16, 2.4), p(14, 6, 2.4), p(24, 6, 2.4), p(19, 11, 8.8)],
    PALETTE.redBrickLight,
    PALETTE.castIron,
    0.75 * s,
  );
}

/** Aluminum Smelter ([2,2], ANIMATED: long corrugated electrolytic potline hall, twin anode scrubbers, busbar transformers, heat shimmer/exhaust) */
function drawAluminumSmelter(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Twin anode gas scrubber towers in rear yard (u: -14 & 10, v: -20)
  for (let i = 0; i < 2; i++) {
    const su = i === 0 ? -14 : 10;
    drawIsoCylinder(ctx, sx, sy, s, su, -20, 4.2, 2.4, 18, PALETTE.concretePrefab, PALETTE.weatheredSteelDark, PALETTE.concreteLight);
    // Exhaust flue pipe on top of scrubber
    drawIsoCylinder(ctx, sx, sy, s, su, -20, 1.8, 20.4, 6.5, PALETTE.weatheredSteel, PALETTE.castIron, PALETTE.castIron);
    // Ducting into potline hall
    drawLine(ctx, p(su, -16, 13), p(su, -11, 13), PALETTE.weatheredSteelDark, 2.4 * s);
    drawSmokePlume(ctx, sx, sy, s, su, -20, 27.2, tick + i * 9, 4, 2.2, PALETTE.warmCreamShade, 0.024, 15);
  }

  // Long corrugated electrolytic potline hall (u: -26..24, v: -13..9)
  drawIsoBox(ctx, sx, sy, s, -26, -13, 50, 22, 2.4, 13.5, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  // Corrugated cladding vertical rib lines on SW wall
  for (let ru = -22; ru <= 20; ru += 6) {
    drawLine(ctx, p(ru, 9.1, 2.8), p(ru, 9.1, 15.6), PALETTE.castIronLight, 0.8 * s);
  }
  // Full-length rooftop heat-exhaust monitor ridge
  drawIsoBox(ctx, sx, sy, s, -24, -6, 46, 8, 15.9, 3.6, {
    top: PALETTE.castIronLight,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIron,
  });

  // Animated heat shimmer & exhaust glow along potline roof monitor
  for (let i = 0; i < 3; i++) {
    const mu = -15 + i * 15;
    const shimmer = 0.5 + 0.5 * Math.sin(tick * 0.24 + i * 1.9);
    const mp = p(mu, -2, 20.2 + shimmer * 1.4);
    ctx.save();
    ctx.globalAlpha = 0.22 + shimmer * 0.22;
    ctx.beginPath();
    ctx.ellipse(mp.x, mp.y, (4.8 + shimmer * 1.6) * s, (1.6 + shimmer * 0.6) * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.furnaceCore;
    ctx.fill();
    ctx.restore();
  }

  // High-current busbar transformer bank in front yard (u: -22..20, v: 13..24)
  for (let i = 0; i < 3; i++) {
    const tu = -20 + i * 15;
    drawIsoBox(ctx, sx, sy, s, tu, 14, 10, 9, 2.4, 6.2, {
      top: PALETTE.weatheredSteel,
      left: PALETTE.weatheredSteelDark,
      right: PALETTE.castIronLight,
    });
    // Ceramic insulator bushings on top
    for (const bu of [tu + 3, tu + 7]) {
      drawIsoCylinder(ctx, sx, sy, s, bu, 18, 1.0, 8.6, 2.4, PALETTE.warmCream, PALETTE.concreteDark, PALETTE.warmCream);
      // Heavy brass/copper busbar feeding directly into the potline hall
      drawLine(ctx, p(bu, 18, 10.6), p(bu, 9, 8.4), PALETTE.timetableBrass, 1.4 * s);
    }
  }
}

/** Border Customs House ([2,2]: customs inspection gatehouse, twin checkpoint lanes with striped boom barriers, guard kiosk, and brass seal canopy) */
function drawBorderCustomsHouse(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Dark asphalt checkpoint roadway apron spanning both inspection lanes (u: -26..10, v: -28..28)
  drawPoly(
    ctx,
    [p(-26, -28, 2.45), p(10, -28, 2.45), p(10, 28, 2.45), p(-26, 28, 2.45)],
    PALETTE.castIronLight,
    PALETTE.castIron,
    0.7 * s,
  );
  // Twin checkpoint lane centerlines & stop bars
  for (const laneU of [-17, 1]) {
    for (let v = -24; v <= 22; v += 8) {
      drawLine(ctx, p(laneU, v, 2.5), p(laneU, v + 4, 2.5), PALETTE.warmCreamShade, 1.0 * s);
    }
    drawLine(ctx, p(laneU - 5, 17, 2.5), p(laneU + 5, 17, 2.5), PALETTE.warmCream, 1.35 * s);
  }

  // Main customs inspection gatehouse on SE side (u: 11..27, v: -22..18, z: 2.4..16.2)
  drawIsoBox(ctx, sx, sy, s, 11, -22, 16, 40, 2.4, 13.8, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  // Stepped civic roof parapet & brass cornice band
  drawIsoBox(ctx, sx, sy, s, 12.5, -20.5, 13, 37, 16.2, 2.0, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.weatheredSteelDark,
    right: PALETTE.castIronLight,
  });
  drawLine(ctx, p(11, 18.1, 15.8), p(27, 18.1, 15.8), PALETTE.timetableBrass, 1.4 * s);
  drawLine(ctx, p(27.1, -22, 15.8), p(27.1, 18, 15.8), PALETTE.timetableBrassDark, 1.4 * s);

  // Civic inspection windows on gatehouse SE & SW faces
  for (let i = 0; i < 4; i++) {
    const wy = -17 + i * 9;
    drawPoly(
      ctx,
      [p(27.15, wy, 7.2), p(27.15, wy + 5.5, 7.2), p(27.15, wy + 5.5, 12.2), p(27.15, wy, 12.2)],
      PALETTE.glassSlate,
      PALETTE.castIron,
      0.7 * s,
    );
  }
  drawPoly(
    ctx,
    [p(14, 18.15, 4.0), p(24, 18.15, 4.0), p(24, 18.15, 11.2), p(14, 18.15, 11.2)],
    PALETTE.glassSlateLight,
    PALETTE.castIron,
    0.75 * s,
  );

  // Central guard kiosk island between twin lanes (u: -10.5..-5.5, v: -9..9)
  drawIsoBox(ctx, sx, sy, s, -10.5, -9, 5.0, 18, 2.4, 1.2, {
    top: PALETTE.concreteLight,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });
  // Guard kiosk booth body & wrap-around glass
  drawIsoBox(ctx, sx, sy, s, -10, -5, 4.0, 10, 3.6, 3.4, {
    top: PALETTE.concretePrefab,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  drawIsoBox(ctx, sx, sy, s, -9.8, -4.6, 3.6, 9.2, 7.0, 3.2, {
    top: PALETTE.weatheredSteelDark,
    left: PALETTE.glassSlateLight,
    right: PALETTE.glassSlate,
  });

  // Canopy steel support columns (rear & front stanchions)
  const cols = [
    [-25, -9],
    [-25, 9],
    [-8, -9],
    [-8, 9],
  ];
  for (const [cu, cv] of cols) {
    drawIsoBox(ctx, sx, sy, s, cu - 1.1, cv - 1.1, 2.2, 2.2, 2.4, 10.6, {
      top: PALETTE.weatheredSteelLight,
      left: PALETTE.weatheredSteel,
      right: PALETTE.weatheredSteelDark,
    });
  }

  // Overhead brass-trimmed customs inspection canopy spanning both lanes (u: -26.5..12, v: -11..11, z: 13..15.2)
  drawIsoBox(ctx, sx, sy, s, -26.5, -11, 38.5, 22, 13.0, 2.2, {
    top: PALETTE.concreteLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  // Brass fascia band across the front SW canopy lip
  drawLine(ctx, p(-26.5, 11.1, 14.1), p(12, 11.1, 14.1), PALETTE.timetableBrass, 1.8 * s);
  // Central brass seal crest emblem mounted on canopy front fascia
  const sealPt = p(-8, 11.2, 14.2);
  ctx.beginPath();
  ctx.arc(sealPt.x, sealPt.y, 2.9 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.timetableBrass;
  ctx.fill();
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 0.85 * s;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sealPt.x, sealPt.y, 1.45 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.furnaceCore;
  ctx.fill();

  // Lane clearance lamps on canopy fascia (green open / amber inspection)
  for (const [lu, col] of [[-17, PALETTE.signalGreen], [1, PALETTE.furnaceCore]]) {
    const lp = p(lu, 11.2, 13.7);
    ctx.beginPath();
    ctx.arc(lp.x, lp.y, 1.15 * s, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = PALETTE.castIron;
    ctx.lineWidth = 0.55 * s;
    ctx.stroke();
  }

  // Twin striped boom barriers across checkpoint lanes (v: 14, z: 5.4)
  const barriers = [
    { postU: -24.5, tipU: -11.5 },
    { postU: -6.5, tipU: 6.5 },
  ];
  for (const b of barriers) {
    drawIsoBox(ctx, sx, sy, s, b.postU - 1.0, 13.0, 2.0, 2.0, 2.4, 3.6, {
      top: PALETTE.timetableBrass,
      left: PALETTE.furnaceVermilion,
      right: PALETTE.redBrickDark,
    });
    const segs = 4;
    for (let k = 0; k < segs; k++) {
      const u0 = b.postU + ((b.tipU - b.postU) * k) / segs;
      const u1 = b.postU + ((b.tipU - b.postU) * (k + 1)) / segs;
      drawLine(
        ctx,
        p(u0, 14, 5.2),
        p(u1, 14, 5.2),
        k % 2 === 0 ? PALETTE.furnaceVermilion : PALETTE.warmCream,
        1.7 * s,
      );
    }
  }
}

/** Fuel Station ([2,1]: overhead steel canopy with warm underside strip lights, twin fuel pump islands, price pylon, and fuel tank caps) */
function drawFuelStation(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Dark paved forecourt apron strictly inside [-30, 30] x [-15, 15]
  drawPoly(
    ctx,
    [p(-28, -13.5, 2.45), p(28, -13.5, 2.45), p(28, 13.5, 2.45), p(-28, 13.5, 2.45)],
    PALETTE.castIronLight,
    PALETTE.castIron,
    0.7 * s,
  );

  // Underground fuel tank inspection caps (three brass-rimmed circular hatches, rear-right)
  for (const cu of [15, 20, 25]) {
    const cp = p(cu, -9.5, 2.55);
    ctx.beginPath();
    ctx.ellipse(cp.x, cp.y, 1.8 * s, 0.9 * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.weatheredSteel;
    ctx.fill();
    ctx.strokeStyle = PALETTE.timetableBrass;
    ctx.lineWidth = 0.85 * s;
    ctx.stroke();
  }

  // Attendant service kiosk at rear-right (u: 13..27, v: -5.5..4.5, z: 2.4..10.2)
  drawIsoBox(ctx, sx, sy, s, 13, -5.5, 14, 10, 2.4, 7.8, {
    top: PALETTE.concreteLight,
    left: PALETTE.warmCream,
    right: PALETTE.concreteDark,
  });
  drawPoly(
    ctx,
    [p(15, 4.6, 4.4), p(25, 4.6, 4.4), p(25, 4.6, 8.6), p(15, 4.6, 8.6)],
    PALETTE.glassSlateLight,
    PALETTE.castIron,
    0.75 * s,
  );
  drawLine(ctx, p(13, 4.6, 9.6), p(27, 4.6, 9.6), PALETTE.furnaceVermilion, 1.4 * s);

  // Twin concrete fuel pump islands (u: -22..-10 and u: -4..8, v: -2.2..3.2)
  for (const islandU of [-22, -4]) {
    drawIsoBox(ctx, sx, sy, s, islandU, -2.2, 12, 5.4, 2.4, 1.0, {
      top: PALETTE.concreteLight,
      left: PALETTE.concretePrefab,
      right: PALETTE.concreteDark,
    });
    // Twin fuel dispenser pumps on each island
    for (const pu of [islandU + 2.2, islandU + 7.4]) {
      drawIsoBox(ctx, sx, sy, s, pu, -1.0, 2.4, 2.6, 3.4, 4.4, {
        top: PALETTE.furnaceVermilion,
        left: PALETTE.warmCream,
        right: PALETTE.redBrick,
      });
      // Dial readout faceplate
      drawPoly(
        ctx,
        [p(pu + 0.3, 1.65, 5.6), p(pu + 2.1, 1.65, 5.6), p(pu + 2.1, 1.65, 7.1), p(pu + 0.3, 1.65, 7.1)],
        PALETTE.castIron,
        PALETTE.timetableBrass,
        0.55 * s,
      );
    }
    // Central steel canopy stanchion rising from island center
    drawIsoBox(ctx, sx, sy, s, islandU + 5.1, -0.5, 1.8, 1.8, 3.4, 9.8, {
      top: PALETTE.weatheredSteelLight,
      left: PALETTE.weatheredSteel,
      right: PALETTE.weatheredSteelDark,
    });
  }

  // Warm underside strip lights glowing beneath the overhead canopy
  for (const stripU of [-16, 2]) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    drawPoly(
      ctx,
      [p(stripU - 5.5, -4.5, 12.6), p(stripU + 5.5, -4.5, 12.6), p(stripU + 5.5, 5.5, 12.6), p(stripU - 5.5, 5.5, 12.6)],
      PALETTE.furnaceCore,
      null,
    );
    ctx.restore();
    drawLine(ctx, p(stripU - 4.5, 0.5, 12.9), p(stripU + 4.5, 0.5, 12.9), PALETTE.warmCream, 1.8 * s);
  }

  // Overhead cantilevered steel canopy (u: -26..11, v: -9.5..9.5, z: 13.2..15.4)
  drawIsoBox(ctx, sx, sy, s, -26, -9.5, 37, 19, 13.2, 2.2, {
    top: PALETTE.weatheredSteelLight,
    left: PALETTE.weatheredSteel,
    right: PALETTE.weatheredSteelDark,
  });
  // Vermilion & brass brand fascia trim along canopy front SW & SE edges
  drawLine(ctx, p(-26, 9.6, 14.5), p(11, 9.6, 14.5), PALETTE.furnaceVermilion, 1.6 * s);
  drawLine(ctx, p(-26, 9.6, 13.5), p(11, 9.6, 13.5), PALETTE.timetableBrass, 1.1 * s);
  drawLine(ctx, p(11.1, -9.5, 14.5), p(11.1, 9.5, 14.5), PALETTE.redBrick, 1.5 * s);

  // Illuminated price pylon sign at front-right corner (u: 21..26.5, v: 7.5..12.5, z: 2.4..19.2)
  drawIsoBox(ctx, sx, sy, s, 23.0, 9.2, 1.6, 1.6, 2.4, 6.2, {
    top: PALETTE.weatheredSteel,
    left: PALETTE.castIronLight,
    right: PALETTE.castIron,
  });
  drawIsoBox(ctx, sx, sy, s, 21.0, 8.2, 5.4, 3.2, 8.6, 10.4, {
    top: PALETTE.timetableBrass,
    left: PALETTE.castIron,
    right: PALETTE.castIronLight,
  });
  // Glowing amber & green price bars on pylon face
  drawLine(ctx, p(21.8, 11.5, 16.6), p(25.6, 11.5, 16.6), PALETTE.furnaceCore, 1.5 * s);
  drawLine(ctx, p(21.8, 11.5, 13.8), p(25.6, 11.5, 13.8), PALETTE.signalGreen, 1.5 * s);
  drawLine(ctx, p(21.8, 11.5, 11.0), p(25.6, 11.5, 11.0), PALETTE.warmCream, 1.3 * s);
}

/** Chemical Plant ([2,2], ANIMATED: spherical pressure storage tanks, tall steel distillation columns, overhead pipe rack, and animated steam/flare vent) */
function drawChemicalPlant(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Tall steel distillation & fractionation columns (rear-left: u: -22, -13, -4)
  const columns = [
    { u: -22, v: -18, r: 3.1, h: 26 },
    { u: -13, v: -16, r: 3.6, h: 31 },
    { u: -4, v: -20, r: 2.8, h: 23 },
  ];
  for (const col of columns) {
    drawIsoCylinder(
      ctx,
      sx,
      sy,
      s,
      col.u,
      col.v,
      col.r,
      2.4,
      col.h,
      PALETTE.weatheredSteelLight,
      PALETTE.weatheredSteelDark,
      PALETTE.concreteLight,
    );
    // Steel maintenance catwalk rings at two heights
    for (const cz of [col.h * 0.48, col.h * 0.82]) {
      const rp = p(col.u, col.v, 2.4 + cz);
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, (col.r + 1.1) * s, (col.r + 1.1) * 0.5 * s, 0, 0, Math.PI * 2);
      ctx.strokeStyle = PALETTE.timetableBrass;
      ctx.lineWidth = 0.85 * s;
      ctx.stroke();
    }
  }
  // Vapor-return pipe loops linking column tops
  drawLine(ctx, p(-22, -18, 28.4), p(-13, -16, 33.4), PALETTE.weatheredSteel, 1.5 * s);
  drawLine(ctx, p(-13, -16, 33.4), p(-4, -20, 25.4), PALETTE.weatheredSteel, 1.5 * s);
  // Animated condenser steam plume from tallest distillation column
  drawSmokePlume(ctx, sx, sy, s, -13, -16, 34.2, tick, 4, 2.2, PALETTE.warmCreamShade, 0.025, 16);

  // Tall slender flare stack in rear-right (u: 20, v: -20, z: 2.4..33) with animated flare flame
  drawIsoCylinder(ctx, sx, sy, s, 20, -20, 1.4, 2.4, 30.6, PALETTE.weatheredSteel, PALETTE.castIronLight, PALETTE.castIron);
  // Guy-wire support braces
  drawLine(ctx, p(20, -20, 22), p(14, -14, 2.4), PALETTE.castIronLight, 0.7 * s);
  drawLine(ctx, p(20, -20, 22), p(26, -14, 2.4), PALETTE.castIronLight, 0.7 * s);
  const flarePulse = 0.55 + 0.45 * Math.sin(tick * 0.34);
  const flareTip = p(20, -20, 34.2);
  drawGlowPulse(ctx, flareTip.x, flareTip.y, 7.5 * s, flarePulse, PALETTE.furnaceVermilion, PALETTE.furnaceCore);
  drawPoly(
    ctx,
    [
      p(19.0, -20, 33.0),
      p(21.0, -20, 33.0),
      p(20.0 + Math.sin(tick * 0.42) * 0.9, -20, 37.8 + flarePulse * 2.2),
    ],
    PALETTE.furnaceCore,
    PALETTE.furnaceVermilion,
    0.7 * s,
  );

  // Overhead steel pipe rack spanning across mid-yard (u: -22..18, v: -6..2, z: 10.6..12.2)
  for (const bu of [-18, -6, 6, 16]) {
    drawLine(ctx, p(bu, -5, 2.4), p(bu, -5, 12.2), PALETTE.castIron, 1.35 * s);
    drawLine(ctx, p(bu, 1, 2.4), p(bu, 1, 12.2), PALETTE.castIron, 1.35 * s);
    drawLine(ctx, p(bu, -5, 11.4), p(bu, 1, 11.4), PALETTE.weatheredSteelDark, 1.35 * s);
  }
  drawLine(ctx, p(-22, -4, 11.9), p(18, -4, 11.9), PALETTE.weatheredSteelLight, 1.6 * s);
  drawLine(ctx, p(-22, -1.8, 11.9), p(18, -1.8, 11.9), PALETTE.timetableBrass, 1.4 * s);
  drawLine(ctx, p(-22, 0.4, 11.9), p(18, 0.4, 11.9), PALETTE.signalGreen, 1.4 * s);

  // Process control & compressor building (front-right: u: 8..25, v: 8..23, z: 2.4..11.2)
  drawIsoBox(ctx, sx, sy, s, 8, 8, 17, 15, 2.4, 8.8, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  drawPoly(
    ctx,
    [p(11, 23.1, 5.8), p(22, 23.1, 5.8), p(22, 23.1, 9.2), p(11, 23.1, 9.2)],
    PALETTE.glassSlate,
    PALETTE.castIron,
    0.7 * s,
  );
  drawLine(ctx, p(8, 23.1, 10.6), p(25, 23.1, 10.6), PALETTE.timetableBrass, 1.15 * s);

  // Twin spherical pressure storage tanks (Hortonspheres) on braced steel legs (front-left)
  const spheres = [
    { u: -17, v: 13, r: 6.2 },
    { u: -4, v: 18, r: 5.8 },
  ];
  for (const sp of spheres) {
    const legOffsets = [
      [-sp.r * 0.72, 0],
      [sp.r * 0.72, 0],
      [0, sp.r * 0.72],
    ];
    for (const [du, dv] of legOffsets) {
      drawLine(ctx, p(sp.u + du, sp.v + dv, 2.4), p(sp.u + du * 0.88, sp.v + dv * 0.88, 9.6), PALETTE.weatheredSteelDark, 1.35 * s);
    }
    // Cross-bracing between front legs
    drawLine(ctx, p(sp.u - sp.r * 0.65, sp.v, 5.6), p(sp.u + sp.r * 0.65, sp.v, 5.6), PALETTE.castIronLight, 0.85 * s);

    const c = p(sp.u, sp.v, 11.2);
    const rad = sp.r * s;
    // Main sphere body
    ctx.beginPath();
    ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.warmCream;
    ctx.fill();
    // Shadow crescent on lower-right hemisphere (no ctx.clip needed)
    ctx.beginPath();
    ctx.arc(c.x, c.y, rad * 0.96, -0.35, Math.PI * 0.82);
    ctx.arc(c.x - rad * 0.22, c.y - rad * 0.18, rad * 0.86, Math.PI * 0.82, -0.35, true);
    ctx.closePath();
    ctx.fillStyle = PALETTE.concreteDark;
    ctx.fill();
    // Crisp cast-iron sphere outline & equatorial weld seam
    ctx.beginPath();
    ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.castIron;
    ctx.lineWidth = 0.9 * s;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, rad * 0.96, rad * 0.32, 0, 0.08, Math.PI - 0.08);
    ctx.strokeStyle = PALETTE.weatheredSteelDark;
    ctx.lineWidth = 0.75 * s;
    ctx.stroke();
    // Top relief valve cap
    const topV = p(sp.u, sp.v, 11.2 + sp.r + 0.8);
    ctx.beginPath();
    ctx.arc(topV.x, topV.y, 1.0 * s, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.timetableBrass;
    ctx.fill();
  }
}

/** Solar & Wind Farm ([3,2], ANIMATED: angled dark-blue/slate photovoltaic panel arrays with brass bus frames + twin tall white/cream wind turbines with rotating 3-blade rotors) */
function drawSolarWindFarm(ctx, sx, sy, tick, s) {
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  // Compact inverter & grid-tie transformer shed (front-right: u: 25..40, v: 11..23, z: 2.4..8.4)
  drawIsoBox(ctx, sx, sy, s, 25, 11, 15, 12, 2.4, 6.0, {
    top: PALETTE.concreteLight,
    left: PALETTE.concretePrefab,
    right: PALETTE.concreteDark,
  });
  drawLine(ctx, p(25, 23.1, 7.6), p(40, 23.1, 7.6), PALETTE.timetableBrass, 1.2 * s);
  const statusPt = p(28.5, 23.2, 5.8);
  ctx.beginPath();
  ctx.arc(statusPt.x, statusPt.y, 1.15 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.signalGreen;
  ctx.fill();

  // Angled dark-blue/slate photovoltaic panel arrays with brass bus frames (3 rows x 3 columns)
  const rowVs = [-5, 7, 19];
  const colUs = [-38, -19, 0];
  for (const rv of rowVs) {
    // Brass combiner busbar running beneath each PV row
    drawLine(ctx, p(-38, rv + 1.5, 2.65), p(16, rv + 1.5, 2.65), PALETTE.timetableBrassDark, 1.1 * s);
    for (const cu of colUs) {
      const pw = 15.5;
      const pd = 8.2;
      // Steel mounting stanchions
      drawLine(ctx, p(cu + 3, rv, 2.4), p(cu + 3, rv, 7.2), PALETTE.weatheredSteelDark, 1.1 * s);
      drawLine(ctx, p(cu + pw - 3, rv, 2.4), p(cu + pw - 3, rv, 7.2), PALETTE.weatheredSteelDark, 1.1 * s);
      drawLine(ctx, p(cu + 3, rv + pd, 2.4), p(cu + 3, rv + pd, 4.0), PALETTE.weatheredSteelDark, 1.0 * s);
      drawLine(ctx, p(cu + pw - 3, rv + pd, 2.4), p(cu + pw - 3, rv + pd, 4.0), PALETTE.weatheredSteelDark, 1.0 * s);

      // Tilted photovoltaic panel plane (high at rear v=rv, low at front v=rv+pd) framed in brass
      drawPoly(
        ctx,
        [
          p(cu, rv, 7.4),
          p(cu + pw, rv, 7.4),
          p(cu + pw, rv + pd, 4.1),
          p(cu, rv + pd, 4.1),
        ],
        PALETTE.glassSlateDark,
        PALETTE.timetableBrass,
        1.1 * s,
      );
      // Cell grid subdivisions in lighter slate-blue
      for (let c = 1; c <= 2; c++) {
        const gu = cu + (pw * c) / 3;
        drawLine(ctx, p(gu, rv, 7.4), p(gu, rv + pd, 4.1), PALETTE.glassSlateLight, 0.65 * s);
      }
      drawLine(ctx, p(cu, rv + pd * 0.5, 5.75), p(cu + pw, rv + pd * 0.5, 5.75), PALETTE.glassSlateLight, 0.65 * s);
    }
  }

  // Twin tall white/cream wind turbines with rotating 3-blade rotors (rear-left & rear-right)
  const turbines = [
    { u: -24, v: -19, phaseOffset: 0.0 },
    { u: 24, v: -17, phaseOffset: 1.15 },
  ];
  for (let tIdx = 0; tIdx < turbines.length; tIdx++) {
    const tb = turbines[tIdx];
    // Concrete octagonal/cylindrical turbine foundation pad
    drawIsoCylinder(ctx, sx, sy, s, tb.u, tb.v, 5.2, 2.4, 1.6, PALETTE.concretePrefab, PALETTE.concreteDark, PALETTE.concreteLight);

    // Tall tapered cream-white tubular tower (z: 4.0..38.0)
    const bot = p(tb.u, tb.v, 4.0);
    const top = p(tb.u, tb.v, 38.0);
    const rBot = 2.3 * s;
    const rTop = 1.05 * s;
    ctx.beginPath();
    ctx.moveTo(bot.x - rBot, bot.y);
    ctx.lineTo(top.x - rTop, top.y);
    ctx.lineTo(top.x + rTop, top.y);
    ctx.lineTo(bot.x + rBot, bot.y);
    ctx.closePath();
    ctx.fillStyle = PALETTE.warmCream;
    ctx.fill();
    // Subtle right-side cylindrical shading
    ctx.beginPath();
    ctx.moveTo(bot.x + rBot * 0.15, bot.y);
    ctx.lineTo(top.x + rTop * 0.15, top.y);
    ctx.lineTo(top.x + rTop, top.y);
    ctx.lineTo(bot.x + rBot, bot.y);
    ctx.closePath();
    ctx.fillStyle = PALETTE.warmCreamShade;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(bot.x - rBot, bot.y);
    ctx.lineTo(top.x - rTop, top.y);
    ctx.lineTo(top.x + rTop, top.y);
    ctx.lineTo(bot.x + rBot, bot.y);
    ctx.closePath();
    ctx.strokeStyle = PALETTE.weatheredSteelDark;
    ctx.lineWidth = 0.8 * s;
    ctx.stroke();

    // Sleek turbine nacelle housing at hub height
    drawIsoBox(ctx, sx, sy, s, tb.u - 1.6, tb.v - 3.0, 3.2, 5.6, 37.2, 2.6, {
      top: PALETTE.warmCream,
      left: PALETTE.warmCreamShade,
      right: PALETTE.concreteDark,
    });
    // Red aviation warning beacon on rear of nacelle
    const beaconPt = p(tb.u, tb.v - 2.2, 40.3);
    ctx.beginPath();
    ctx.arc(beaconPt.x, beaconPt.y, 0.9 * s, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.furnaceVermilion;
    ctx.fill();

    // Rotating 3-blade rotor driven deterministically by `tick`
    const hub = p(tb.u, tb.v + 3.0, 38.5);
    const baseAngle = tick * 0.18 + tb.phaseOffset;
    const bladeLen = 15.2 * s;
    for (let b = 0; b < 3; b++) {
      const a = baseAngle + (b * Math.PI * 2) / 3;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      // Slight isometric rotor plane foreshortening in X
      const tipX = hub.x + cosA * bladeLen * 0.88;
      const tipY = hub.y + sinA * bladeLen;
      const perpX = -sinA;
      const perpY = cosA * 0.88;
      const rootW = 1.25 * s;
      const midW = 1.55 * s;
      const tipW = 0.35 * s;
      const midX = hub.x + cosA * bladeLen * 0.34 * 0.88;
      const midY = hub.y + sinA * bladeLen * 0.34;

      ctx.beginPath();
      ctx.moveTo(hub.x + perpX * rootW, hub.y + perpY * rootW);
      ctx.lineTo(midX + perpX * midW, midY + perpY * midW);
      ctx.lineTo(tipX + perpX * tipW, tipY + perpY * tipW);
      ctx.lineTo(tipX - perpX * tipW, tipY - perpY * tipW);
      ctx.lineTo(midX - perpX * midW * 0.55, midY - perpY * midW * 0.55);
      ctx.lineTo(hub.x - perpX * rootW * 0.7, hub.y - perpY * rootW * 0.7);
      ctx.closePath();
      ctx.fillStyle = PALETTE.warmCream;
      ctx.fill();
      ctx.strokeStyle = PALETTE.weatheredSteelDark;
      ctx.lineWidth = 0.65 * s;
      ctx.stroke();
    }
    // Brass-ringed aerodynamic spinner nose cone
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 1.85 * s, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.warmCream;
    ctx.fill();
    ctx.strokeStyle = PALETTE.timetableBrass;
    ctx.lineWidth = 0.9 * s;
    ctx.stroke();
  }
}

/** Dispatch table mapping every late-era building ID to its procedural renderer. */
const BUILDING_RENDERERS = Object.freeze({
  blast_furnace: drawBlastFurnace,
  brick_apartments: drawBrickApartments,
  technical_university: drawTechnicalUniversity,
  steel_mill: drawSteelMill,
  oil_derrick: drawOilDerrick,
  oil_refinery: drawOilRefinery,
  prefab_panel_block: drawPrefabPanelBlock,
  research_institute: drawResearchInstitute,
  power_substation: drawPowerSubstation,
  uranium_mine: drawUraniumMine,
  modern_highrise: drawModernHighrise,
  nuclear_research_lab: drawNuclearResearchLab,
  coal_power_plant: drawCoalPowerPlant,
  oil_power_plant: drawOilPowerPlant,
  nuclear_power_plant: drawNuclearPowerPlant,
  concrete_plant: drawConcretePlant,
  prefab_factory: drawPrefabFactory,
  vehicle_factory: drawVehicleFactory,
  consumer_goods_factory: drawConsumerGoodsFactory,
  electronics_fab: drawElectronicsFab,
  district_heating_plant: drawDistrictHeatingPlant,
  fire_station: drawFireStation,
  construction_office: drawConstructionOffice,
  water_treatment_plant: drawWaterTreatmentPlant,
  municipal_hospital: drawMunicipalHospital,
  bauxite_mine: drawBauxiteMine,
  aluminum_smelter: drawAluminumSmelter,
  border_customs_house: drawBorderCustomsHouse,
  fuel_station: drawFuelStation,
  chemical_plant: drawChemicalPlant,
  solar_wind_farm: drawSolarWindFarm,
});

/**
 * Render an industrial/modern construction site at `(sx, sy)` with:
 *  - Concrete foundation slab & safety perimeter
 *  - Rising steel/concrete frame proportional to `progress` (`0..1`)
 *  - Animated slewing yellow-brass tower crane (`Math.sin(tick * 0.05)`)
 *  - Diegetic progress bar
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx Screen X anchor
 * @param {number} sy Screen Y anchor
 * @param {number} progress Normalized completion in `[0, 1]`
 * @param {number} [tick=0] Deterministic simulation tick
 * @param {{scale?:number}} [opts={}] Optional rendering options
 * @returns {boolean}
 */
export function drawModernConstructionSite(ctx, sx, sy, progress, tick = 0, opts = {}) {
  if (!ctx) return false;
  const s = resolveScale(opts);
  const [fw, fh] = resolveFootprint(opts, null);
  const fpScale = Math.sqrt(fw * fh);
  const heightScale = 1 + (fpScale - 1) * 0.45;
  const halfU = fw * 15;
  const halfV = fh * 15;
  const prog = clamp(progress, 0, 1);
  const t = typeof tick === 'number' && Number.isFinite(tick) ? tick : 0;
  const p = (u, v, z) => isoPt(sx, sy, u, v, z, s);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Ground shadow & poured concrete foundation slab spanning full [fw, fh] footprint
  drawGroundShadow(ctx, sx, sy, s, -halfU, -halfV, halfU * 2, halfV * 2, 0.8);
  drawIsoBox(ctx, sx, sy, s, -halfU, -halfV, halfU * 2, halfV * 2, 0, 2.8, {
    top: PALETTE.concretePrefab,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Safety hazard perimeter dashed border
  const hazU = halfU - 1.5;
  const hazV = halfV - 1.5;
  ctx.save();
  ctx.setLineDash([4 * s, 3 * s]);
  drawPoly(
    ctx,
    [p(-hazU, -hazV, 2.9), p(hazU, -hazV, 2.9), p(hazU, hazV, 2.9), p(-hazU, hazV, 2.9)],
    null,
    PALETTE.timetableBrass,
    1.2 * s,
  );
  ctx.restore();

  // 2. Rising steel & concrete frame proportional to progress (0..1) and footprint
  const maxFrameH = 26 * heightScale;
  const frameH = Math.max(2.5, prog * maxFrameH);
  const u0 = -halfU * 0.58;
  const v0 = -halfV * 0.52;
  const du = halfU * 1.16;
  const dv = halfV * 1.08;

  // Lower poured-concrete core cladding grows behind the steel skeleton once progress > 0.3
  if (prog > 0.3) {
    const cladRatio = clamp((prog - 0.3) / 0.7, 0, 1);
    const cladH = cladRatio * (maxFrameH * 0.85);
    drawIsoBox(ctx, sx, sy, s, u0 + 1, v0 + 1, du - 2, dv - 2, 2.8, cladH, {
      top: PALETTE.concreteLight,
      left: PALETTE.concretePrefab,
      right: PALETTE.concreteDark,
    });
  }

  // Structural steel I-beam columns & horizontal floor girders across footprint bays
  const baysU = Math.max(2, Math.round(fw));
  const baysV = Math.max(2, Math.round(fh));
  const colPositions = [
    [u0, v0],
    [u0 + du, v0],
    [u0 + du, v0 + dv],
    [u0, v0 + dv],
  ];
  for (let bu = 1; bu < baysU; bu++) {
    colPositions.push([u0 + (du * bu) / baysU, v0 + dv]);
  }
  for (let bv = 1; bv < baysV; bv++) {
    colPositions.push([u0 + du, v0 + (dv * bv) / baysV]);
  }
  for (let i = 0; i < colPositions.length; i++) {
    const [cu, cv] = colPositions[i];
    drawLine(ctx, p(cu, cv, 2.8), p(cu, cv, 2.8 + frameH), PALETTE.weatheredSteelDark, 1.8 * s);
  }

  const levels = Math.max(1, Math.ceil(prog * (2 + Math.round(fpScale))));
  for (let lv = 1; lv <= levels; lv++) {
    const lz = 2.8 + (lv / levels) * frameH;
    drawPoly(
      ctx,
      [p(u0, v0, lz), p(u0 + du, v0, lz), p(u0 + du, v0 + dv, lz), p(u0, v0 + dv, lz)],
      null,
      PALETTE.weatheredSteel,
      1.3 * s,
    );
  }

  // Diagonal steel cross-bracing on front bays
  for (let bu = 0; bu < baysU; bu++) {
    const ua = u0 + (du * bu) / baysU;
    const ub = u0 + (du * (bu + 1)) / baysU;
    drawLine(ctx, p(ua, v0 + dv, 2.8), p(ub, v0 + dv, 2.8 + frameH), PALETTE.castIronLight, 0.9 * s);
  }
  for (let bv = 0; bv < baysV; bv++) {
    const va = v0 + (dv * bv) / baysV;
    const vb = v0 + (dv * (bv + 1)) / baysV;
    drawLine(ctx, p(u0 + du, va, 2.8), p(u0 + du, vb, 2.8 + frameH), PALETTE.castIronLight, 0.9 * s);
  }

  // 3. Animated slewing yellow-brass tower crane (Math.sin(tick * 0.05))
  const craneU = -halfU * 0.72;
  const craneV = -halfV * 0.72;
  const mastH = 38 * heightScale;
  const mastBase = p(craneU, craneV, 2.8);
  const mastTop = p(craneU, craneV, 2.8 + mastH);

  // Crane concrete ballast base
  const baseSize = 5 * (1 + (fpScale - 1) * 0.2);
  drawIsoBox(ctx, sx, sy, s, craneU - baseSize * 0.5, craneV - baseSize * 0.5, baseSize, baseSize, 2.8, 3, {
    top: PALETTE.concreteLight,
    left: PALETTE.concreteDark,
    right: PALETTE.weatheredSteelDark,
  });

  // Twin vertical mast chords + zig-zag lattice bracing in timetable brass
  const mastL0 = { x: mastBase.x - 1.6 * s, y: mastBase.y };
  const mastR0 = { x: mastBase.x + 1.6 * s, y: mastBase.y };
  const mastL1 = { x: mastTop.x - 1.4 * s, y: mastTop.y };
  const mastR1 = { x: mastTop.x + 1.4 * s, y: mastTop.y };
  drawLine(ctx, mastL0, mastL1, PALETTE.timetableBrass, 1.7 * s);
  drawLine(ctx, mastR0, mastR1, PALETTE.timetableBrassDark, 1.7 * s);
  const mastSegs = Math.max(6, Math.round(6 * heightScale));
  for (let seg = 0; seg < mastSegs; seg++) {
    const a = seg / mastSegs;
    const b = (seg + 1) / mastSegs;
    const yA = mastBase.y + (mastTop.y - mastBase.y) * a;
    const yB = mastBase.y + (mastTop.y - mastBase.y) * b;
    drawLine(
      ctx,
      { x: mastBase.x - 1.5 * s, y: yA },
      { x: mastBase.x + 1.5 * s, y: yB },
      PALETTE.castIron,
      0.75 * s,
    );
  }

  // Operator cab
  drawIsoBox(ctx, sx, sy, s, craneU - 1.5, craneV - 1.5, 3.5, 3.5, 2.8 + mastH - 4, 3.5, {
    top: PALETTE.timetableBrass,
    left: PALETTE.glassSlateLight,
    right: PALETTE.timetableBrassDark,
  });

  // Slewing jib angle driven strictly by Math.sin(tick * 0.05)
  const slew = Math.sin(t * 0.05);
  const jibAngle = 0.55 + slew * 0.72;
  const jibLen = Math.max(28, Math.hypot(halfU, halfV) * 1.15);
  const counterLen = Math.max(10, jibLen * 0.36);
  const cosJ = Math.cos(jibAngle);
  const sinJ = Math.sin(jibAngle);

  const jibTip = p(craneU + cosJ * jibLen, craneV + sinJ * jibLen, 2.8 + mastH);
  const counterTip = p(craneU - cosJ * counterLen, craneV - sinJ * counterLen, 2.8 + mastH);
  const apexPt = p(craneU, craneV, 2.8 + mastH + 6 * heightScale);

  // Jib boom, counter-jib, and pendant tie cables
  drawLine(ctx, counterTip, jibTip, PALETTE.timetableBrass, 2.5 * s);
  drawLine(ctx, counterTip, apexPt, PALETTE.castIron, 0.9 * s);
  drawLine(ctx, apexPt, jibTip, PALETTE.castIron, 0.9 * s);

  // Concrete counterweight block on counter-jib
  ctx.fillStyle = PALETTE.weatheredSteelDark;
  ctx.fillRect(counterTip.x - 2.6 * s, counterTip.y - 1.2 * s, 5.2 * s, 3.4 * s);
  ctx.strokeStyle = PALETTE.castIron;
  ctx.lineWidth = 0.8 * s;
  ctx.strokeRect(counterTip.x - 2.6 * s, counterTip.y - 1.2 * s, 5.2 * s, 3.4 * s);

  // Gliding trolley + hanging hoist cable + suspended steel girder
  const trolleyFrac = 0.55 + 0.18 * Math.cos(t * 0.05);
  const trolleyU = craneU + cosJ * jibLen * trolleyFrac;
  const trolleyV = craneV + sinJ * jibLen * trolleyFrac;
  const trolleyPt = p(trolleyU, trolleyV, 2.8 + mastH - 0.5);
  const hookZ = Math.max(8, 2.8 + frameH + 4);
  const hookPt = p(trolleyU, trolleyV, hookZ);

  drawLine(ctx, trolleyPt, hookPt, PALETTE.castIron, 1.0 * s);
  // Suspended steel beam load
  const beamHalf = 4.2 * (1 + (fpScale - 1) * 0.25) * s;
  drawLine(
    ctx,
    { x: hookPt.x - beamHalf, y: hookPt.y + 1.2 * s },
    { x: hookPt.x + beamHalf, y: hookPt.y - 1.2 * s },
    PALETTE.furnaceVermilion,
    2.1 * s,
  );

  // Crane apex aviation warning light
  const apexPulse = 0.5 + 0.5 * Math.sin(t * 0.16);
  drawGlowPulse(ctx, apexPt.x, apexPt.y, 1.8 * s, apexPulse, PALETTE.furnaceVermilion, PALETTE.warmCream);

  // 4. Diegetic progress bar floating cleanly above the site
  const barW = Math.min(64, 36 * (1 + (fpScale - 1) * 0.35)) * s;
  const barH = 4.6 * s;
  const barX = sx - barW * 0.5;
  const barY = sy - (2.8 + mastH + 14) * s;

  ctx.fillStyle = PALETTE.castIron;
  ctx.fillRect(barX - 1.2 * s, barY - 1.2 * s, barW + 2.4 * s, barH + 2.4 * s);
  ctx.strokeStyle = PALETTE.warmCream;
  ctx.lineWidth = 0.75 * s;
  ctx.strokeRect(barX - 1.2 * s, barY - 1.2 * s, barW + 2.4 * s, barH + 2.4 * s);

  const fillW = barW * prog;
  if (fillW > 0) {
    ctx.fillStyle = prog >= 0.85 ? PALETTE.signalGreen : PALETTE.timetableBrass;
    ctx.fillRect(barX, barY, fillW, barH);
  }

  // Quarter-step diegetic tick marks
  for (let q = 1; q <= 3; q++) {
    const qx = barX + (barW * q) / 4;
    drawLine(ctx, { x: qx, y: barY }, { x: qx, y: barY + barH }, PALETTE.castIron, 0.7 * s);
  }

  ctx.restore();
  return true;
}

/**
 * Draw a completed Late-Era Nation Building at `(sx, sy)` using pure Canvas 2D geometry.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} buildingId
 * @param {number} sx Screen X anchor
 * @param {number} sy Screen Y anchor
 * @param {number} [tick=0] Deterministic simulation tick
 * @param {{scale?:number}} [opts={}] Optional rendering options
 * @returns {boolean} `true` if drawn, `false` for unknown IDs or invalid context
 */
export function drawModernNationBuilding(ctx, buildingId, sx, sy, tick = 0, opts = {}) {
  if (!ctx || typeof buildingId !== 'string') return false;
  const renderer = BUILDING_RENDERERS[buildingId];
  if (typeof renderer !== 'function') return false;

  const s = resolveScale(opts);
  const [fw, fh] = resolveFootprint(opts, buildingId);
  const t = typeof tick === 'number' && Number.isFinite(tick) ? tick : 0;

  const area = fw * fh;
  let fpScale = 1;
  if (buildingId in LEGACY_AUTHORED_AREA) {
    const nativeArea = LEGACY_AUTHORED_AREA[buildingId];
    fpScale = area > 1 ? Math.min(1.36, Math.sqrt(area / nativeArea)) : 1;
  } else {
    const def = DEFAULT_MODERN_FOOTPRINTS[buildingId] || [2, 2];
    const defArea = def[0] * def[1];
    fpScale = Math.sqrt(area / defArea);
  }

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawFootprintPlinth(ctx, sx, sy, s, fw, fh);
  renderer(ctx, sx, sy, t, s * fpScale);
  ctx.restore();
  return true;
}
