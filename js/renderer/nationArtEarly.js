/**
 * Art Track A: Pure Code-Generated Isometric Canvas 2D Renderer
 * for Early-Era Nation Buildings (Stone Age, Bronze/Iron Age, Medieval/Steam Age)
 * and Multi-Phase Construction Sites.
 *
 * Design guarantees:
 * - 100% pure Canvas 2D geometry (ZERO external images, ZERO Math.random, ZERO DOM creation)
 * - Uses only standard CanvasRenderingContext2D primitives:
 *   save, restore, beginPath, moveTo, lineTo, closePath, arc, ellipse, rect,
 *   fill, stroke, fillRect, strokeRect
 * - Deterministic animations driven strictly by `tick`
 * - Railhead Dispatch cohesive earthen & architectural palette
 */

/** Standard isometric tile dimensions (matching js/renderer/iso.js). */
const DEFAULT_TILE_W = 64;
const DEFAULT_TILE_H = 32;

/**
 * Ordered list of all 11 Early-Era Nation Building IDs
 * (Stone Age, Bronze/Iron Age, Medieval/Steam Age) matching
 * `NATION_ERA_BUILDINGS` in `js/simulation/nationConstruction.js`.
 */
export const EARLY_ERA_BUILDING_IDS = Object.freeze([
  'timber_camp',
  'flint_quarry',
  'clay_pit',
  'mudbrick_huts',
  'elder_circle',
  'copper_mine',
  'bronze_foundry',
  'stone_granary',
  'coal_shaft',
  'iron_mine',
  'masonry_school',
  'grain_farm',
  'sawmill',
  'brickworks',
  'water_well',
  'village_market',
  'storage_yard',
  'water_pump_tower',
  'bakery_food_factory',
]);

const DEFAULT_EARLY_FOOTPRINTS = Object.freeze({
  timber_camp: [2, 1],
  flint_quarry: [2, 1],
  clay_pit: [2, 1],
  mudbrick_huts: [1, 1],
  elder_circle: [1, 1],
  copper_mine: [2, 1],
  bronze_foundry: [2, 1],
  stone_granary: [1, 1],
  coal_shaft: [2, 2],
  iron_mine: [2, 2],
  masonry_school: [2, 1],
  grain_farm: [2, 2],
  sawmill: [2, 1],
  brickworks: [2, 1],
  water_well: [1, 1],
  village_market: [2, 1],
  storage_yard: [2, 2],
  water_pump_tower: [2, 1],
  bakery_food_factory: [2, 1],
});

/** Railhead Dispatch cohesive earthen & architectural palette. */
const PALETTE = Object.freeze({
  // Core brand tones
  stone: '#b8ad9b',
  stoneLight: '#cdc4b4',
  stoneDark: '#8c816f',
  stoneDeep: '#695f50',

  clay: '#c77d4b',
  clayLight: '#da9464',
  clayDark: '#9e5d33',
  clayDeep: '#744222',

  timber: '#7d5634',
  timberLight: '#9c6f46',
  timberDark: '#593b21',
  timberCut: '#d9bc8c',

  charcoal: '#23201c',
  charcoalMid: '#3a352f',
  charcoalLight: '#554f47',

  brass: '#e0a12b',
  brassLight: '#f3be54',
  brassDark: '#a87418',

  vermilion: '#d94826',
  vermilionGlow: '#f27c38',
  emberYellow: '#f7c95c',

  signalGreen: '#2e9b63',
  signalGreenDark: '#1f6f46',
  verdigris: '#4da37d',

  thatch: '#d4b572',
  thatchLight: '#e4ca8f',
  thatchDark: '#a98c4f',

  earth: '#8b7355',
  earthDark: '#63503a',
  earthPit: '#4a3b2a',

  water: '#5b7f8c',
  ironOre: '#8f4c36',
  slate: '#5c6066',
  slateDark: '#3f4348',
  smoke: '#c7c1b8',
});

const TWO_PI = Math.PI * 2;

/** Resolve uniform scale factor from `opts` (`scale`, `tileW`, or `tileH`). */
function resolveScale(opts) {
  if (!opts || typeof opts !== 'object') return 1;
  if (typeof opts.scale === 'number' && Number.isFinite(opts.scale) && opts.scale > 0) {
    return opts.scale;
  }
  if (typeof opts.tileW === 'number' && Number.isFinite(opts.tileW) && opts.tileW > 0) {
    return opts.tileW / DEFAULT_TILE_W;
  }
  if (typeof opts.tileH === 'number' && Number.isFinite(opts.tileH) && opts.tileH > 0) {
    return opts.tileH / DEFAULT_TILE_H;
  }
  return 1;
}

/** Resolve `[fw, fh]` footprint from `opts.footprint` or building default. */
function resolveFootprint(opts, buildingId) {
  const def = DEFAULT_EARLY_FOOTPRINTS[buildingId] || [1, 1];
  if (opts && Array.isArray(opts.footprint) && opts.footprint.length >= 2) {
    const fw = Number(opts.footprint[0]);
    const fh = Number(opts.footprint[1]);
    if (Number.isFinite(fw) && fw > 0 && Number.isFinite(fh) && fh > 0) {
      return [Math.max(1, fw), Math.max(1, fh)];
    }
  }
  return def;
}

/** Draw a proportional multi-tile 3D stepped isometric foundation plinth for `[fw, fh]` footprints. */
function drawFootprintPlinth(ctx, sx, sy, fw, fh, s, buildingId) {
  if (fw <= 1 && fh <= 1) return;
  const isStone = buildingId === 'flint_quarry' || buildingId === 'masonry_school' || buildingId === 'stone_granary' || buildingId === 'storage_yard';
  const isClay = buildingId === 'clay_pit' || buildingId === 'brickworks' || buildingId === 'water_pump_tower' || buildingId === 'bakery_food_factory';
  const topCol = isStone ? PALETTE.stone : isClay ? PALETTE.clay : PALETTE.earth;
  const leftCol = isStone ? PALETTE.stoneDark : isClay ? PALETTE.clayDark : PALETTE.earthDark;
  const rightCol = isStone ? PALETTE.stoneDeep : isClay ? PALETTE.clayDeep : PALETTE.earthPit;
  const w = fw * 29 * s;
  const d = fh * 29 * s;
  drawContactShadow(ctx, sx, sy + 1.1 * s, w + 3.2 * s, d + 3.2 * s, 0.22);
  drawIsoBox(ctx, sx, sy + 1.2 * s, w, d, 1.8 * s, topCol, leftCol, rightCol, PALETTE.charcoal);
  drawIsoDiamond(ctx, sx, sy - 0.6 * s, w - 2.6 * s, d - 2.6 * s, null, leftCol, 0.55 * s);
}

/** Clamp a numeric value to `[lo, hi]`. */
function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

/** Trace and fill/stroke a closed polygon from `[x, y]` pairs. */
function drawPoly(ctx, pts, fillColor, strokeColor = null, lineWidth = 1) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  if (fillColor) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/** Draw a crisp line segment. */
function drawLine(ctx, x1, y1, x2, y2, color, lineWidth = 1) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

/**
 * Draw a flat 2:1 isometric diamond centered at `(cx, cy)`.
 * For a full 64x32 tile diamond, pass `w = 32, d = 32`.
 */
function drawIsoDiamond(ctx, cx, cy, w, d, fillColor, strokeColor = null, lineWidth = 1) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const pts = [
    [cx + (-hw + hd), cy + (-hw - hd) * 0.5], // N
    [cx + (hw + hd), cy + (hw - hd) * 0.5],   // E
    [cx + (hw - hd), cy + (hw + hd) * 0.5],   // S
    [cx + (-hw - hd), cy + (-hw + hd) * 0.5], // W
  ];
  drawPoly(ctx, pts, fillColor, strokeColor, lineWidth);
}

/**
 * Draw a clean 2:1 isometric extruded rectangular prism.
 *
 * `(cx, cy)` is the screen-space center of the bottom diamond.
 * `w` spans the SE axis and `d` spans the SW axis (`w = 32, d = 32` fills a 64x32 tile).
 * `h` extrudes vertically upward in screen pixels.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} cy
 * @param {number} w
 * @param {number} d
 * @param {number} h
 * @param {string} topColor
 * @param {string} leftColor
 * @param {string} rightColor
 * @param {string|null} [strokeColor]
 */
export function drawIsoBox(
  ctx,
  cx,
  cy,
  w,
  d,
  h,
  topColor,
  leftColor,
  rightColor,
  strokeColor = PALETTE.charcoal,
) {
  const hw = w * 0.5;
  const hd = d * 0.5;

  // Bottom 4 vertices
  const nX = cx + (-hw + hd);
  const nY = cy + (-hw - hd) * 0.5;
  const eX = cx + (hw + hd);
  const eY = cy + (hw - hd) * 0.5;
  const sX = cx + (hw - hd);
  const sY = cy + (hw + hd) * 0.5;
  const wX = cx + (-hw - hd);
  const wY = cy + (-hw + hd) * 0.5;

  // Top 4 vertices (shifted upward by h)
  const tnY = nY - h;
  const teY = eY - h;
  const tsY = sY - h;
  const twY = wY - h;

  const lw = 0.85;

  // Left (SW) visible face: tW -> tS -> S -> W
  drawPoly(
    ctx,
    [
      [wX, twY],
      [sX, tsY],
      [sX, sY],
      [wX, wY],
    ],
    leftColor,
    strokeColor,
    lw,
  );

  // Right (SE) visible face: tS -> tE -> E -> S
  drawPoly(
    ctx,
    [
      [sX, tsY],
      [eX, teY],
      [eX, eY],
      [sX, sY],
    ],
    rightColor,
    strokeColor,
    lw,
  );

  // Top face: tN -> tE -> tS -> tW
  drawPoly(
    ctx,
    [
      [nX, tnY],
      [eX, teY],
      [sX, tsY],
      [wX, twY],
    ],
    topColor,
    strokeColor,
    lw,
  );
}

/**
 * Draw an isometric pitched (gable) roof sitting at vertical offset `baseZ` above `(cx, cy)`.
 * Ridge runs along the SE (`w`) axis.
 */
function drawIsoGableRoof(
  ctx,
  cx,
  cy,
  w,
  d,
  baseZ,
  ridgeH,
  slopeColor,
  gableColor,
  strokeColor = PALETTE.charcoal,
) {
  const hw = w * 0.5;
  const hd = d * 0.5;

  const nX = cx + (-hw + hd);
  const nY = cy + (-hw - hd) * 0.5 - baseZ;
  const eX = cx + (hw + hd);
  const eY = cy + (hw - hd) * 0.5 - baseZ;
  const sX = cx + (hw - hd);
  const sY = cy + (hw + hd) * 0.5 - baseZ;
  const wX = cx + (-hw - hd);
  const wY = cy + (-hw + hd) * 0.5 - baseZ;

  // Ridge endpoints: midpoint of N-W edge and midpoint of E-S edge, raised by ridgeH
  const rNWx = (nX + wX) * 0.5;
  const rNWy = (nY + wY) * 0.5 - ridgeH;
  const rESx = (eX + sX) * 0.5;
  const rESy = (eY + sY) * 0.5 - ridgeH;

  // Front-left roof slope (tW -> tS -> rES -> rNW)
  drawPoly(
    ctx,
    [
      [wX, wY],
      [sX, sY],
      [rESx, rESy],
      [rNWx, rNWy],
    ],
    slopeColor,
    strokeColor,
    0.85,
  );

  // Front-right gable triangle (tS -> tE -> rES)
  drawPoly(
    ctx,
    [
      [sX, sY],
      [eX, eY],
      [rESx, rESy],
    ],
    gableColor,
    strokeColor,
    0.85,
  );

  // Pitched roof course lines & subtle rafter texture along sunlit slope
  ctx.save();
  ctx.globalAlpha = 0.28;
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    const lx0 = wX + (rNWx - wX) * t;
    const ly0 = wY + (rNWy - wY) * t;
    const lx1 = sX + (rESx - sX) * t;
    const ly1 = sY + (rESy - sY) * t;
    drawLine(ctx, lx0, ly0, lx1, ly1, strokeColor || PALETTE.charcoal, 0.6);
  }
  // Subtle under-eave shadow line along front eave
  ctx.globalAlpha = 0.32;
  drawLine(ctx, wX, wY + 1.1, sX, sY + 1.1, PALETTE.charcoal, 1.15);
  ctx.restore();

  // Gable bargeboard trim along front rake
  drawLine(ctx, sX, sY, rESx, rESy, PALETTE.timberDark, 1.15);
  drawLine(ctx, eX, eY, rESx, rESy, PALETTE.timberDark, 1.15);

  // Raised ridge cap beam with sunlit highlight
  drawLine(ctx, rNWx, rNWy, rESx, rESy, PALETTE.charcoal, 1.45);
  drawLine(ctx, rNWx, rNWy - 0.6, rESx, rESy - 0.6, PALETTE.thatchLight, 0.65);
}

/** Draw an isometric vertical cylinder (e.g. silo, round hut, kiln stack). */
function drawIsoCylinder(
  ctx,
  cx,
  cy,
  rx,
  ry,
  h,
  topColor,
  bodyColor,
  shadeColor,
  strokeColor = PALETTE.charcoal,
) {
  // Cylinder body
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rx, cy - h);
  ctx.ellipse(cx, cy - h, rx, ry, 0, Math.PI, TWO_PI);
  ctx.closePath();
  ctx.fillStyle = bodyColor;
  ctx.fill();

  // Right-side shadow band
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 0.48);
  ctx.lineTo(cx + rx * 0.06, cy - h + ry * 0.99);
  ctx.lineTo(cx + rx, cy - h);
  ctx.closePath();
  ctx.fillStyle = shadeColor;
  ctx.fill();

  // Sunlit left-front highlight strip for cylindrical volume
  if (h >= 3.5 && rx >= 2.2) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.64, cy + ry * 0.62);
    ctx.lineTo(cx - rx * 0.34, cy + ry * 0.86);
    ctx.lineTo(cx - rx * 0.34, cy - h + ry * 0.86);
    ctx.lineTo(cx - rx * 0.64, cy - h + ry * 0.62);
    ctx.closePath();
    ctx.fillStyle = topColor;
    ctx.fill();
    ctx.restore();
  }

  if (strokeColor) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI);
    ctx.lineTo(cx - rx, cy - h);
    ctx.moveTo(cx + rx, cy);
    ctx.lineTo(cx + rx, cy - h);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  // Top cap ellipse
  ctx.beginPath();
  ctx.ellipse(cx, cy - h, rx, ry, 0, 0, TWO_PI);
  ctx.fillStyle = topColor;
  ctx.fill();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
}

/** Draw a conical roof resting at `(cx, cy - baseZ)`. */
function drawIsoConeRoof(
  ctx,
  cx,
  cy,
  rx,
  ry,
  baseZ,
  peakH,
  litColor,
  shadeColor,
  strokeColor = PALETTE.charcoal,
) {
  const by = cy - baseZ;
  const py = by - peakH;

  // Full cone silhouette
  ctx.beginPath();
  ctx.moveTo(cx, py);
  ctx.lineTo(cx - rx, by);
  ctx.ellipse(cx, by, rx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fillStyle = litColor;
  ctx.fill();

  // Shaded right half of cone
  ctx.beginPath();
  ctx.moveTo(cx, py);
  ctx.lineTo(cx + rx * 0.1, by + ry * 0.98);
  ctx.ellipse(cx, by, rx, ry, 0, Math.PI * 0.45, 0, true);
  ctx.closePath();
  ctx.fillStyle = shadeColor;
  ctx.fill();

  // Concentric shingle/thatch course arcs for pitched depth
  if (peakH >= 4.0 && rx >= 3.2) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    for (const frac of [0.38, 0.68]) {
      const cyRing = py + (by - py) * frac;
      ctx.beginPath();
      ctx.ellipse(cx, cyRing, rx * frac, ry * frac, 0, 0.12, Math.PI - 0.12);
      ctx.strokeStyle = strokeColor || PALETTE.charcoal;
      ctx.lineWidth = 0.65;
      ctx.stroke();
    }
    ctx.restore();
  }

  if (strokeColor) {
    ctx.beginPath();
    ctx.moveTo(cx - rx, by);
    ctx.lineTo(cx, py);
    ctx.lineTo(cx + rx, by);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  // Crisp apex finial cap
  ctx.beginPath();
  ctx.arc(cx, py, Math.max(0.7, Math.min(1.5, rx * 0.16)), 0, TWO_PI);
  ctx.fillStyle = PALETTE.timberDark;
  ctx.fill();
}

/** Draw a soft dark contact shadow diamond beneath a structure. */
function drawContactShadow(ctx, cx, cy, w, d, alpha = 0.22) {
  ctx.save();
  ctx.globalAlpha = alpha;
  drawIsoDiamond(ctx, cx, cy, w, d, PALETTE.charcoal, null);
  ctx.restore();
}

/** Draw a ground contact pad diamond with subtle outer shadow halo and inner bevel. */
function drawGroundPad(ctx, cx, cy, w, d, color = PALETTE.earth, alpha = 0.72) {
  drawContactShadow(ctx, cx, cy + 0.8, w + 2.4, d + 2.4, Math.min(0.24, alpha * 0.28));
  ctx.save();
  ctx.globalAlpha = alpha;
  drawIsoDiamond(ctx, cx, cy, w, d, color, PALETTE.earthDark, 0.75);
  ctx.globalAlpha = alpha * 0.35;
  drawIsoDiamond(ctx, cx, cy - 0.3, w * 0.88, d * 0.88, null, PALETTE.stoneLight, 0.55);
  ctx.restore();
}

/** Compute the 4 base corners of an isometric box matching drawIsoBox(cx, cy, w, d). */
function isoBoxCorners(cx, cy, w, d) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  return {
    n: [cx + (-hw + hd), cy + (-hw - hd) * 0.5],
    e: [cx + (hw + hd), cy + (hw - hd) * 0.5],
    s: [cx + (hw - hd), cy + (hw + hd) * 0.5],
    w: [cx + (-hw - hd), cy + (-hw + hd) * 0.5],
  };
}

/** Draw subtle horizontal masonry/brick/timber course lines on both visible walls of a box. */
function drawWallCourses(ctx, cx, cy, w, d, h, rows, color = PALETTE.charcoal, alpha = 0.22) {
  const c = isoBoxCorners(cx, cy, w, d);
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i = 1; i < rows; i++) {
    const z = (h * i) / rows;
    drawLine(ctx, c.w[0], c.w[1] - z, c.s[0], c.s[1] - z, color, 0.6);
    drawLine(ctx, c.s[0], c.s[1] - z, c.e[0], c.e[1] - z, color, 0.6);
  }
  ctx.restore();
}

/** Draw half-timber corner posts, mid-studs, and horizontal belt trim on a box. */
function drawTimberFrame(ctx, cx, cy, w, d, h, s, color = PALETTE.timberDark) {
  const c = isoBoxCorners(cx, cy, w, d);
  const lw = 1.15 * s;
  // Corner posts (W, S, E)
  drawLine(ctx, c.w[0], c.w[1], c.w[0], c.w[1] - h, color, lw);
  drawLine(ctx, c.s[0], c.s[1], c.s[0], c.s[1] - h, color, lw);
  drawLine(ctx, c.e[0], c.e[1], c.e[0], c.e[1] - h, color, lw);
  // Mid-wall timber posts
  const mSWx = (c.w[0] + c.s[0]) * 0.5;
  const mSWy = (c.w[1] + c.s[1]) * 0.5;
  const mSEx = (c.s[0] + c.e[0]) * 0.5;
  const mSEy = (c.s[1] + c.e[1]) * 0.5;
  drawLine(ctx, mSWx, mSWy, mSWx, mSWy - h, color, 0.85 * s);
  drawLine(ctx, mSEx, mSEy, mSEx, mSEy - h, color, 0.85 * s);
  // Horizontal belt beam at mid-height and top plate
  drawLine(ctx, c.w[0], c.w[1] - h * 0.52, c.s[0], c.s[1] - h * 0.52, color, 0.8 * s);
  drawLine(ctx, c.s[0], c.s[1] - h * 0.52, c.e[0], c.e[1] - h * 0.52, color, 0.8 * s);
}

/**
 * Draw a true isometric recessed window aligned to the SW ('left') or SE ('right') facade,
 * complete with dark reveal, mullions, projecting sill, and lintel.
 */
function drawRecessedWindow(ctx, cx, cy, w, d, h, face, fracAlong, zFrac, winFracW, winH, s, opts = {}) {
  const c = isoBoxCorners(cx, cy, w, d);
  const p0 = face === 'left' ? c.w : c.s;
  const p1 = face === 'left' ? c.s : c.e;
  const t0 = clamp(fracAlong - winFracW * 0.5, 0.06, 0.94);
  const t1 = clamp(fracAlong + winFracW * 0.5, 0.06, 0.94);
  const zb = h * zFrac;
  const zt = zb + winH;
  const ax = p0[0] + (p1[0] - p0[0]) * t0;
  const ay = p0[1] + (p1[1] - p0[1]) * t0;
  const bx = p0[0] + (p1[0] - p0[0]) * t1;
  const by = p0[1] + (p1[1] - p0[1]) * t1;

  const paneColor = opts.lit ? PALETTE.emberYellow : (opts.paneColor || PALETTE.charcoalMid);
  const frameColor = opts.frameColor || PALETTE.stoneLight;
  const sillColor = opts.sillColor || PALETTE.stoneLight;

  // Recessed outer reveal & glazed pane
  drawPoly(
    ctx,
    [
      [ax, ay - zb],
      [bx, by - zb],
      [bx, by - zt],
      [ax, ay - zt],
    ],
    paneColor,
    PALETTE.charcoal,
    0.65 * s,
  );
  // Subtle recessed top shadow inside reveal
  drawLine(ctx, ax, ay - zt + 0.5 * s, bx, by - zt + 0.5 * s, PALETTE.charcoal, 0.8 * s);
  // Cross mullions (vertical & horizontal bars)
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const zm = (zb + zt) * 0.5;
  drawLine(ctx, mx, my - zb, mx, my - zt, frameColor, 0.55 * s);
  drawLine(ctx, ax, ay - zm, bx, by - zm, frameColor, 0.55 * s);
  // Projecting stone/timber sill & lintel
  drawLine(ctx, ax - 0.4 * s, ay - zb + 0.5 * s, bx + 0.4 * s, by - zb + 0.5 * s, sillColor, 1.15 * s);
  drawLine(ctx, ax - 0.3 * s, ay - zt - 0.4 * s, bx + 0.3 * s, by - zt - 0.4 * s, PALETTE.timberDark, 0.85 * s);
}

/**
 * Draw an isometric framed doorway with projecting stone entrance steps
 * and an optional pitched timber/thatch entrance canopy.
 */
function drawEntranceDoor(ctx, cx, cy, w, d, face, fracAlong, doorFracW, doorH, s, opts = {}) {
  const c = isoBoxCorners(cx, cy, w, d);
  const p0 = face === 'left' ? c.w : c.s;
  const p1 = face === 'left' ? c.s : c.e;
  const t0 = clamp(fracAlong - doorFracW * 0.5, 0.08, 0.92);
  const t1 = clamp(fracAlong + doorFracW * 0.5, 0.08, 0.92);
  const ax = p0[0] + (p1[0] - p0[0]) * t0;
  const ay = p0[1] + (p1[1] - p0[1]) * t0;
  const bx = p0[0] + (p1[0] - p0[0]) * t1;
  const by = p0[1] + (p1[1] - p0[1]) * t1;

  // Outward normal direction in screen space for steps & canopy
  const outX = face === 'left' ? -2.2 * s : 2.2 * s;
  const outY = 1.1 * s;

  // Stone entrance step projecting in front of doorway
  drawPoly(
    ctx,
    [
      [ax, ay],
      [bx, by],
      [bx + outX, by + outY],
      [ax + outX, ay + outY],
    ],
    PALETTE.stoneLight,
    PALETTE.charcoal,
    0.6 * s,
  );
  // Recessed dark timber door panel + lintel frame
  drawPoly(
    ctx,
    [
      [ax, ay],
      [bx, by],
      [bx, by - doorH],
      [ax, ay - doorH],
    ],
    opts.doorColor || PALETTE.timberDark,
    PALETTE.charcoal,
    0.75 * s,
  );
  // Center vertical door plank seam & brass latch dot
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  drawLine(ctx, mx, my, mx, my - doorH, PALETTE.charcoal, 0.55 * s);
  // Optional pitched entrance canopy
  if (opts.canopy) {
    const canColor = opts.canopyColor || PALETTE.thatch;
    drawPoly(
      ctx,
      [
        [ax - 0.5 * s, ay - doorH - 0.6 * s],
        [bx + 0.5 * s, by - doorH - 0.6 * s],
        [bx + 0.5 * s + outX * 1.15, by - doorH + outY * 1.25],
        [ax - 0.5 * s + outX * 1.15, ay - doorH + outY * 1.25],
      ],
      canColor,
      PALETTE.charcoal,
      0.7 * s,
    );
  }
}

/** Draw a rotating spoked timber windlass wheel centered at `(wx, wy)`. */
function drawWindlassWheel(ctx, wx, wy, radius, tick, s) {
  const angle = tick * 0.18;
  const spokes = 6;

  // Outer timber rim
  ctx.beginPath();
  ctx.arc(wx, wy, radius, 0, TWO_PI);
  ctx.strokeStyle = PALETTE.timberDark;
  ctx.lineWidth = 2.2 * s;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(wx, wy, radius - 0.7 * s, 0, TWO_PI);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 0.75 * s;
  ctx.stroke();

  // Rotating spokes
  for (let i = 0; i < spokes; i++) {
    const a = angle + (i * TWO_PI) / spokes;
    const ex = wx + Math.cos(a) * radius;
    const ey = wy + Math.sin(a) * radius;
    drawLine(ctx, wx, wy, ex, ey, PALETTE.timberLight, 1.15 * s);
  }

  // Brass axle hub
  ctx.beginPath();
  ctx.arc(wx, wy, 2.0 * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.brass;
  ctx.fill();
  ctx.strokeStyle = PALETTE.charcoal;
  ctx.lineWidth = 0.7 * s;
  ctx.stroke();
}

/** Draw deterministic rising smoke puffs from `(ox, oy)`. */
function drawSmokePlume(ctx, ox, oy, tick, s, count = 3, color = PALETTE.smoke) {
  for (let i = 0; i < count; i++) {
    const phase = ((tick * 0.045 + i / count) % 1 + 1) % 1;
    const px = ox + Math.sin(tick * 0.12 + i * 2.1) * 2.6 * s + phase * 3.5 * s;
    const py = oy - phase * 16 * s;
    const r = (2.1 + phase * 3.6) * s;
    const alpha = Math.max(0.08, (1 - phase) * 0.62);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TWO_PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
}

// ============================================================================
//  11 DEDICATED EARLY-ERA PROCEDURAL BUILDING ARTISTS
// ============================================================================

/** 1. Stone Age — Timber Camp */
function drawTimberCamp(ctx, sx, sy, _tick, s) {
  drawGroundPad(ctx, sx, sy, 28 * s, 28 * s, PALETTE.earth, 0.78);

  // Stacked felled logs (front-left)
  for (let row = 0; row < 2; row++) {
    const count = row === 0 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const lx = sx - (11 - i * 3.8 - row * 1.9) * s;
      const ly = sy + (5.5 - row * 2.7 + i * 1.5) * s;
      drawIsoBox(
        ctx,
        lx,
        ly,
        10 * s,
        2.8 * s,
        2.6 * s,
        PALETTE.timberLight,
        PALETTE.timber,
        PALETTE.timberCut,
        PALETTE.charcoal,
      );
    }
  }

  // Timber A-frame lean-to shelter (back-right) with contact shadow & timber framing
  drawContactShadow(ctx, sx + 4 * s, sy - 2.2 * s, 14.5 * s, 11.5 * s, 0.22);
  drawIsoBox(
    ctx,
    sx + 4 * s,
    sy - 3 * s,
    13 * s,
    10 * s,
    7.5 * s,
    PALETTE.timberLight,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  drawTimberFrame(ctx, sx + 4 * s, sy - 3 * s, 13 * s, 10 * s, 7.5 * s, s, PALETTE.timberDark);
  drawEntranceDoor(ctx, sx + 4 * s, sy - 3 * s, 13 * s, 10 * s, 'left', 0.52, 0.26, 4.8 * s, s, { doorColor: PALETTE.charcoal });
  drawIsoGableRoof(
    ctx,
    sx + 4 * s,
    sy - 3 * s,
    15 * s,
    12 * s,
    7.5 * s,
    6.5 * s,
    PALETTE.thatch,
    PALETTE.thatchDark,
    PALETTE.charcoal,
  );

  // Chopping stump & sawbuck (front-right)
  drawIsoCylinder(
    ctx,
    sx + 10 * s,
    sy + 5 * s,
    3.0 * s,
    1.7 * s,
    3.5 * s,
    PALETTE.timberCut,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  // Flint axe wedge embedded in stump
  drawPoly(
    ctx,
    [
      [sx + 9.5 * s, sy + 1.2 * s],
      [sx + 12.2 * s, sy - 1.4 * s],
      [sx + 13.0 * s, sy - 0.5 * s],
      [sx + 10.6 * s, sy + 1.8 * s],
    ],
    PALETTE.stoneLight,
    PALETTE.charcoal,
    0.7 * s,
  );
  drawLine(ctx, sx + 12.4 * s, sy - 0.8 * s, sx + 15.8 * s, sy - 4.2 * s, PALETTE.timberDark, 1.3 * s);
}

/** 2. Stone Age — Flint & Stone Quarry */
function drawFlintQuarry(ctx, sx, sy, _tick, s) {
  // Outer quarry rim
  drawIsoDiamond(ctx, sx, sy, 30 * s, 30 * s, PALETTE.stoneDark, PALETTE.charcoal, 0.9 * s);
  // Recessed stepped quarry terraces
  drawIsoDiamond(ctx, sx, sy + 1.5 * s, 23 * s, 23 * s, PALETTE.stone, PALETTE.stoneDeep, 0.8 * s);
  drawIsoDiamond(ctx, sx, sy + 3.2 * s, 15 * s, 15 * s, PALETTE.earthPit, PALETTE.charcoal, 0.8 * s);

  // Exposed dark flint rock shelf (back edge)
  drawIsoBox(
    ctx,
    sx - 3 * s,
    sy - 5 * s,
    11 * s,
    7 * s,
    6 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.charcoalLight,
    PALETTE.charcoal,
  );

  // Cut stone blocks stacked neatly on front-right terrace
  drawIsoBox(
    ctx,
    sx + 8 * s,
    sy + 4 * s,
    6 * s,
    5 * s,
    4 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  drawIsoBox(
    ctx,
    sx + 12 * s,
    sy + 1.5 * s,
    5 * s,
    5 * s,
    3.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );

  // Timber A-frame shear-legs hoist
  const apexX = sx + 2 * s;
  const apexY = sy - 14 * s;
  drawLine(ctx, sx - 6 * s, sy + 1 * s, apexX, apexY, PALETTE.timberDark, 1.8 * s);
  drawLine(ctx, sx + 9 * s, sy - 2 * s, apexX, apexY, PALETTE.timber, 1.8 * s);
  drawLine(ctx, sx - 1 * s, sy - 7 * s, apexX, apexY, PALETTE.timberDark, 1.4 * s);
  // Hanging rope & slung stone block
  drawLine(ctx, apexX, apexY, apexX, sy - 3 * s, PALETTE.thatchDark, 0.9 * s);
  drawIsoBox(
    ctx,
    apexX,
    sy - 1 * s,
    4.5 * s,
    4.5 * s,
    3.2 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
}

/** 3. Stone Age — Clay Pit */
function drawClayPit(ctx, sx, sy, _tick, s) {
  // Warm ochre excavated rim
  drawIsoDiamond(ctx, sx, sy, 29 * s, 29 * s, PALETTE.clayDark, PALETTE.charcoal, 0.9 * s);
  drawIsoDiamond(ctx, sx - 1 * s, sy + 1.5 * s, 21 * s, 21 * s, PALETTE.clay, PALETTE.clayDeep, 0.8 * s);

  // Shallow rainwater seepage puddle in lower basin
  ctx.beginPath();
  ctx.ellipse(sx - 2 * s, sy + 3.2 * s, 6.5 * s, 3.2 * s, 0, 0, TWO_PI);
  ctx.fillStyle = PALETTE.water;
  ctx.fill();
  ctx.strokeStyle = PALETTE.clayDeep;
  ctx.lineWidth = 0.7 * s;
  ctx.stroke();

  // Clay brick drying rack (back-left)
  drawIsoBox(
    ctx,
    sx - 7 * s,
    sy - 5 * s,
    9 * s,
    6 * s,
    4.5 * s,
    PALETTE.thatch,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );

  // Rows of freshly molded wet clay bricks on the drying shelf (front-right)
  for (let i = 0; i < 3; i++) {
    drawIsoBox(
      ctx,
      sx + (6 + i * 3.2) * s,
      sy + (2.5 + i * 1.4) * s,
      3.4 * s,
      2.4 * s,
      1.8 * s,
      PALETTE.clayLight,
      PALETTE.clay,
      PALETTE.clayDark,
      PALETTE.charcoal,
    );
  }

  // Timber digging trough & upright shovel stakes
  drawIsoBox(
    ctx,
    sx + 5 * s,
    sy - 6 * s,
    7 * s,
    4 * s,
    2.6 * s,
    PALETTE.clayLight,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  drawLine(ctx, sx + 10 * s, sy - 6 * s, sx + 12.5 * s, sy - 13 * s, PALETTE.timberDark, 1.3 * s);
}

/** 4. Stone Age — Mudbrick Huts */
function drawMudbrickHuts(ctx, sx, sy, _tick, s) {
  drawGroundPad(ctx, sx, sy, 29 * s, 29 * s, PALETTE.earth, 0.75);

  // Back rectangular adobe dwelling
  drawIsoBox(
    ctx,
    sx - 4 * s,
    sy - 4 * s,
    11 * s,
    10 * s,
    8.5 * s,
    PALETTE.clayLight,
    PALETTE.clay,
    PALETTE.clayDark,
    PALETTE.charcoal,
  );
  drawWallCourses(ctx, sx - 4 * s, sy - 4 * s, 11 * s, 10 * s, 8.5 * s, 4, PALETTE.clayDeep, 0.25);
  drawRecessedWindow(ctx, sx - 4 * s, sy - 4 * s, 11 * s, 10 * s, 8.5 * s, 'left', 0.48, 0.42, 0.24, 2.4 * s, s, { frameColor: PALETTE.timberDark, sillColor: PALETTE.clayLight });
  // Roof timber beams sticking out
  drawLine(ctx, sx - 10 * s, sy - 11.5 * s, sx - 8 * s, sy - 10.5 * s, PALETTE.timberDark, 1.2 * s);
  drawLine(ctx, sx - 7.5 * s, sy - 10.2 * s, sx - 5.5 * s, sy - 9.2 * s, PALETTE.timberDark, 1.2 * s);

  // Round thatched hut (right)
  drawIsoCylinder(
    ctx,
    sx + 9 * s,
    sy + 0.5 * s,
    6.2 * s,
    3.5 * s,
    6.8 * s,
    PALETTE.clayLight,
    PALETTE.clay,
    PALETTE.clayDark,
    PALETTE.charcoal,
  );
  drawIsoConeRoof(
    ctx,
    sx + 9 * s,
    sy + 0.5 * s,
    7.4 * s,
    4.2 * s,
    6.5 * s,
    6.5 * s,
    PALETTE.thatch,
    PALETTE.thatchDark,
    PALETTE.charcoal,
  );

  // Front smaller mudbrick hut (left-front)
  drawIsoBox(
    ctx,
    sx - 6 * s,
    sy + 5 * s,
    8.5 * s,
    8 * s,
    6.5 * s,
    PALETTE.thatchLight,
    PALETTE.clay,
    PALETTE.clayDark,
    PALETTE.charcoal,
  );
  // Charcoal doorway on front hut
  drawPoly(
    ctx,
    [
      [sx - 4.2 * s, sy + 7.8 * s],
      [sx - 1.8 * s, sy + 6.6 * s],
      [sx - 1.8 * s, sy + 2.8 * s],
      [sx - 4.2 * s, sy + 4.0 * s],
    ],
    PALETTE.charcoal,
    null,
  );

  // Wooden access ladder leaning on back hut
  drawLine(ctx, sx + 0.5 * s, sy - 3 * s, sx + 2.5 * s, sy - 11 * s, PALETTE.timberDark, 1.0 * s);
  drawLine(ctx, sx + 2.5 * s, sy - 2 * s, sx + 4.5 * s, sy - 10 * s, PALETTE.timberDark, 1.0 * s);
}

/** 5. Stone Age — Elder Circle (ANIMATED: flickering campfire + rising embers) */
function drawElderCircle(ctx, sx, sy, tick, s) {
  // Packed-earth ceremonial ring
  ctx.beginPath();
  ctx.ellipse(sx, sy + 0.5 * s, 23 * s, 11.5 * s, 0, 0, TWO_PI);
  ctx.fillStyle = PALETTE.earth;
  ctx.fill();
  ctx.strokeStyle = PALETTE.stoneDark;
  ctx.lineWidth = 1.0 * s;
  ctx.stroke();

  // Warm pulsing firelight glow on the ground
  const flicker = Math.sin(tick * 0.45);
  const pulse = Math.cos(tick * 0.72);
  ctx.save();
  ctx.globalAlpha = 0.22 + 0.1 * flicker;
  ctx.beginPath();
  ctx.ellipse(sx, sy + 0.5 * s, (11 + flicker * 1.4) * s, (5.5 + flicker * 0.7) * s, 0, 0, TWO_PI);
  ctx.fillStyle = PALETTE.vermilionGlow;
  ctx.fill();
  ctx.restore();

  // 6 standing megalith stones arranged around the ring (back 3 drawn behind fire, front 3 in front)
  const stoneCount = 6;
  const rx = 17.5 * s;
  const ry = 8.6 * s;

  const drawMegalith = (idx) => {
    const a = -Math.PI * 0.85 + (idx * TWO_PI) / stoneCount;
    const mx = sx + Math.cos(a) * rx;
    const my = sy + Math.sin(a) * ry;
    const mh = (8.5 + (idx % 2) * 2.5) * s;
    drawIsoBox(
      ctx,
      mx,
      my,
      4.0 * s,
      3.2 * s,
      mh,
      PALETTE.stoneLight,
      PALETTE.stone,
      PALETTE.stoneDark,
      PALETTE.charcoal,
    );
  };

  // Back stones (indices 0, 1, 2)
  drawMegalith(0);
  drawMegalith(1);
  drawMegalith(2);

  // Central stone hearth ring
  ctx.beginPath();
  ctx.ellipse(sx, sy + 0.5 * s, 5.2 * s, 2.7 * s, 0, 0, TWO_PI);
  ctx.fillStyle = PALETTE.charcoal;
  ctx.fill();
  ctx.strokeStyle = PALETTE.stoneLight;
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();

  // Animated multi-layer campfire flames
  const flameH = (9.5 + flicker * 2.4 + pulse * 1.1) * s;
  const swayX = pulse * 1.5 * s;

  // Outer vermilion flame
  drawPoly(
    ctx,
    [
      [sx - 3.4 * s, sy + 0.5 * s],
      [sx + swayX, sy - flameH],
      [sx + 3.4 * s, sy + 0.5 * s],
    ],
    PALETTE.vermilion,
    null,
  );
  // Mid orange-brass flame
  drawPoly(
    ctx,
    [
      [sx - 2.1 * s, sy + 0.4 * s],
      [sx - swayX * 0.6, sy - flameH * 0.72],
      [sx + 2.1 * s, sy + 0.4 * s],
    ],
    PALETTE.brass,
    null,
  );
  // Inner yellow core
  ctx.beginPath();
  ctx.arc(sx, sy - 1.5 * s, (1.6 + 0.35 * flicker) * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.emberYellow;
  ctx.fill();

  // Rising glowing ember sparks
  for (let i = 0; i < 3; i++) {
    const p = ((tick * 0.08 + i * 0.33) % 1 + 1) % 1;
    const ex = sx + Math.sin(tick * 0.3 + i * 2.4) * 3.5 * s;
    const ey = sy - (4 + p * 14) * s;
    ctx.save();
    ctx.globalAlpha = Math.max(0.15, 1 - p);
    ctx.beginPath();
    ctx.arc(ex, ey, 0.95 * s, 0, TWO_PI);
    ctx.fillStyle = PALETTE.emberYellow;
    ctx.fill();
    ctx.restore();
  }

  // Front stones (indices 3, 4, 5)
  drawMegalith(3);
  drawMegalith(4);
  drawMegalith(5);
}

/** 6. Bronze/Iron Age — Copper Mine */
function drawCopperMine(ctx, sx, sy, _tick, s) {
  drawGroundPad(ctx, sx, sy, 29 * s, 29 * s, PALETTE.earthDark, 0.8);

  // Rocky terraced hillside outcrop
  drawIsoBox(
    ctx,
    sx - 2 * s,
    sy - 3 * s,
    18 * s,
    15 * s,
    11 * s,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.stoneDeep,
    PALETTE.charcoal,
  );
  drawIsoBox(
    ctx,
    sx - 5 * s,
    sy - 5 * s,
    11 * s,
    9 * s,
    15 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );

  // Timber-shored mine adit (dark tunnel opening on SE face)
  drawPoly(
    ctx,
    [
      [sx + 2 * s, sy + 2.5 * s],
      [sx + 9 * s, sy - 1 * s],
      [sx + 9 * s, sy - 8 * s],
      [sx + 2 * s, sy - 4.5 * s],
    ],
    PALETTE.charcoal,
    PALETTE.timberLight,
    1.8 * s,
  );
  // Heavy timber lintel beam over tunnel
  drawLine(ctx, sx + 1.2 * s, sy - 4.5 * s, sx + 9.8 * s, sy - 8.5 * s, PALETTE.timber, 2.2 * s);

  // Verdigris / signal-green copper ore pile (front-left)
  drawPoly(
    ctx,
    [
      [sx - 14 * s, sy + 4 * s],
      [sx - 9 * s, sy - 2 * s],
      [sx - 3 * s, sy + 4.5 * s],
      [sx - 8 * s, sy + 7.5 * s],
    ],
    PALETTE.signalGreen,
    PALETTE.charcoal,
    0.8 * s,
  );
  // Ore glints
  ctx.beginPath();
  ctx.arc(sx - 9 * s, sy + 1.8 * s, 1.3 * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.brass;
  ctx.fill();

  // Short timber rail tracks & loaded copper ore cart
  drawLine(ctx, sx + 5 * s, sy + 1.5 * s, sx + 16 * s, sy + 7 * s, PALETTE.timberDark, 1.1 * s);
  drawLine(ctx, sx + 8 * s, sy + 0.0 * s, sx + 19 * s, sy + 5.5 * s, PALETTE.timberDark, 1.1 * s);
  drawIsoBox(
    ctx,
    sx + 11.5 * s,
    sy + 4 * s,
    5.5 * s,
    4.2 * s,
    3.6 * s,
    PALETTE.verdigris,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
}

/** 7. Bronze/Iron Age — Bronze Foundry (2x1, ANIMATED: chimney smoke + glowing forge) */
function drawBronzeFoundry(ctx, sx, sy, tick, s) {
  // Broad 2x1 courtyard foundation pad
  drawGroundPad(ctx, sx, sy, 36 * s, 26 * s, PALETTE.earthDark, 0.82);

  // Main stone-and-mudbrick foundry hall with plinth, masonry courses & recessed windows
  drawContactShadow(ctx, sx - 3 * s, sy - 0.2 * s, 24 * s, 16 * s, 0.24);
  drawIsoBox(
    ctx,
    sx - 3 * s,
    sy - 1 * s,
    22 * s,
    14 * s,
    10 * s,
    PALETTE.clayLight,
    PALETTE.clay,
    PALETTE.clayDark,
    PALETTE.charcoal,
  );
  drawWallCourses(ctx, sx - 3 * s, sy - 1 * s, 22 * s, 14 * s, 10 * s, 4, PALETTE.clayDeep, 0.25);
  drawTimberFrame(ctx, sx - 3 * s, sy - 1 * s, 22 * s, 14 * s, 10 * s, s, PALETTE.timberDark);
  drawRecessedWindow(ctx, sx - 3 * s, sy - 1 * s, 22 * s, 14 * s, 10 * s, 'left', 0.28, 0.45, 0.16, 3.0 * s, s, { lit: true, sillColor: PALETTE.stoneLight });
  drawRecessedWindow(ctx, sx - 3 * s, sy - 1 * s, 22 * s, 14 * s, 10 * s, 'left', 0.74, 0.45, 0.16, 3.0 * s, s, { lit: true, sillColor: PALETTE.stoneLight });
  drawEntranceDoor(ctx, sx - 3 * s, sy - 1 * s, 22 * s, 14 * s, 'left', 0.5, 0.16, 5.2 * s, s, { canopy: true, canopyColor: PALETTE.timberLight });
  drawIsoGableRoof(
    ctx,
    sx - 3 * s,
    sy - 1 * s,
    24 * s,
    16 * s,
    10 * s,
    6.5 * s,
    PALETTE.timberLight,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );

  // Domed brick smelter chimney stack (back-right)
  drawIsoCylinder(
    ctx,
    sx + 10 * s,
    sy - 3 * s,
    5.4 * s,
    3.0 * s,
    18 * s,
    PALETTE.charcoalMid,
    PALETTE.clayDark,
    PALETTE.clayDeep,
    PALETTE.charcoal,
  );
  // Brass reinforcement bands around smelter stack
  ctx.beginPath();
  ctx.ellipse(sx + 10 * s, sy - 11 * s, 5.5 * s, 2.8 * s, 0, 0, Math.PI);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 1.2 * s;
  ctx.stroke();

  // Glowing furnace firebox opening (pulsing with tick)
  const glow = 0.65 + 0.32 * Math.sin(tick * 0.35);
  ctx.save();
  ctx.globalAlpha = glow;
  ctx.beginPath();
  ctx.arc(sx + 10 * s, sy - 4.2 * s, 2.8 * s, Math.PI, 0);
  ctx.lineTo(sx + 12.8 * s, sy - 2.2 * s);
  ctx.lineTo(sx + 7.2 * s, sy - 2.2 * s);
  ctx.closePath();
  ctx.fillStyle = PALETTE.vermilion;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(sx + 10 * s, sy - 3.3 * s, 1.4 * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.emberYellow;
  ctx.fill();
  ctx.restore();

  // Animated rising smelter smoke plume
  drawSmokePlume(ctx, sx + 10 * s, sy - 22 * s, tick, s, 4, PALETTE.smoke);

  // Stacked cast bronze ingots (front-left)
  for (let i = 0; i < 3; i++) {
    drawIsoBox(
      ctx,
      sx - (12 - i * 3.2) * s,
      sy + (6.5 + i * 1.4) * s,
      3.5 * s,
      2.2 * s,
      2.0 * s,
      PALETTE.brassLight,
      PALETTE.brass,
      PALETTE.brassDark,
      PALETTE.charcoal,
    );
  }
}

/** 8. Bronze/Iron Age — Stone Granary */
function drawStoneGranary(ctx, sx, sy, _tick, s) {
  drawGroundPad(ctx, sx, sy, 28 * s, 28 * s, PALETTE.earth, 0.72);

  // Raised dressed-stone plinth
  drawIsoBox(
    ctx,
    sx,
    sy + 1 * s,
    22 * s,
    20 * s,
    3.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );

  // Back-left cylindrical stone grain silo
  drawIsoCylinder(
    ctx,
    sx - 5.5 * s,
    sy - 3.5 * s,
    6.4 * s,
    3.5 * s,
    13 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  drawIsoConeRoof(
    ctx,
    sx - 5.5 * s,
    sy - 3.5 * s,
    7.4 * s,
    4.1 * s,
    12.8 * s,
    6.8 * s,
    PALETTE.thatch,
    PALETTE.thatchDark,
    PALETTE.charcoal,
  );

  // Front-right cylindrical stone grain silo
  drawIsoCylinder(
    ctx,
    sx + 5.5 * s,
    sy + 0.5 * s,
    6.4 * s,
    3.5 * s,
    11.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  drawIsoConeRoof(
    ctx,
    sx + 5.5 * s,
    sy + 0.5 * s,
    7.4 * s,
    4.1 * s,
    11.3 * s,
    6.4 * s,
    PALETTE.thatchLight,
    PALETTE.thatchDark,
    PALETTE.charcoal,
  );

  // Brass-banded timber granary door on front silo
  ctx.fillStyle = PALETTE.timberDark;
  ctx.fillRect(sx + 3.6 * s, sy - 4.2 * s, 3.4 * s, 4.6 * s);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 0.8 * s;
  ctx.strokeRect(sx + 3.6 * s, sy - 4.2 * s, 3.4 * s, 4.6 * s);

  // Woven grain sacks at entrance
  ctx.beginPath();
  ctx.ellipse(sx - 4 * s, sy + 5.5 * s, 2.8 * s, 1.8 * s, 0, 0, TWO_PI);
  ctx.fillStyle = PALETTE.thatch;
  ctx.fill();
  ctx.strokeStyle = PALETTE.charcoal;
  ctx.lineWidth = 0.7 * s;
  ctx.stroke();
}

/** 9. Medieval/Steam Age — Coal Shaft (ANIMATED: rotating windlass wheel + steam vent) */
function drawCoalShaft(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 30 * s, 30 * s, PALETTE.charcoalMid, 0.8);

  // Brick-lined vertical shaft collar
  drawIsoBox(
    ctx,
    sx - 1 * s,
    sy + 1 * s,
    14 * s,
    14 * s,
    3.8 * s,
    PALETTE.stoneDark,
    PALETTE.stone,
    PALETTE.stoneDeep,
    PALETTE.charcoal,
  );
  // Dark shaft opening
  drawIsoDiamond(ctx, sx - 1 * s, sy - 2.8 * s, 9 * s, 9 * s, PALETTE.charcoal, PALETTE.charcoalLight, 0.8 * s);

  // Small boiler/hoist shed (back-left)
  drawIsoBox(
    ctx,
    sx - 10 * s,
    sy - 5 * s,
    9 * s,
    8 * s,
    8 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  // Steam exhaust pipe & gentle animated puff
  drawLine(ctx, sx - 11 * s, sy - 13 * s, sx - 11 * s, sy - 19 * s, PALETTE.charcoal, 2.0 * s);
  drawSmokePlume(ctx, sx - 11 * s, sy - 20 * s, tick, s * 0.75, 2, PALETTE.smoke);

  // Timber headframe / gallows tower over shaft
  const topY = sy - 21 * s;
  drawLine(ctx, sx - 6 * s, sy - 1 * s, sx - 2.5 * s, topY, PALETTE.timber, 2.0 * s);
  drawLine(ctx, sx + 4 * s, sy - 1 * s, sx + 0.5 * s, topY, PALETTE.timberDark, 2.0 * s);
  drawLine(ctx, sx - 4 * s, sy - 5 * s, sx - 2.5 * s, topY, PALETTE.timberDark, 1.5 * s);
  drawLine(ctx, sx + 6 * s, sy - 5 * s, sx + 0.5 * s, topY, PALETTE.timber, 1.5 * s);
  // Crossbeam
  drawLine(ctx, sx - 4.5 * s, topY + 1 * s, sx + 2.5 * s, topY + 1 * s, PALETTE.timberLight, 2.0 * s);

  // Hoist cable going down into shaft & back to hoist shed
  const cableBob = Math.sin(tick * 0.18) * 1.4 * s;
  drawLine(ctx, sx - 1 * s, topY + 2 * s, sx - 1 * s, sy - 2.5 * s + cableBob, PALETTE.charcoal, 1.0 * s);
  drawLine(ctx, sx - 1 * s, topY + 2 * s, sx - 8 * s, sy - 9 * s, PALETTE.charcoal, 0.9 * s);

  // Rotating timber windlass wheel mounted at headframe top
  drawWindlassWheel(ctx, sx - 1 * s, topY + 1 * s, 4.6 * s, tick, s);

  // Charcoal-black coal mound (front-right)
  drawPoly(
    ctx,
    [
      [sx + 5 * s, sy + 6 * s],
      [sx + 11 * s, sy - 0.5 * s],
      [sx + 17 * s, sy + 5.5 * s],
      [sx + 11 * s, sy + 9.2 * s],
    ],
    PALETTE.charcoal,
    PALETTE.charcoalLight,
    0.8 * s,
  );
}

/** 10. Medieval/Steam Age — Iron Mine (ANIMATED: rotating timber windlass wheel) */
function drawIronMine(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 30 * s, 30 * s, PALETTE.earthDark, 0.8);

  // Stone minehead workshop
  drawIsoBox(
    ctx,
    sx - 6 * s,
    sy - 4 * s,
    13 * s,
    11 * s,
    9.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  drawIsoGableRoof(
    ctx,
    sx - 6 * s,
    sy - 4 * s,
    15 * s,
    13 * s,
    9.5 * s,
    5.5 * s,
    PALETTE.slate,
    PALETTE.slateDark,
    PALETTE.charcoal,
  );

  // Iron-ore shaft pit (front-right)
  drawIsoDiamond(ctx, sx + 6 * s, sy + 2 * s, 12 * s, 12 * s, PALETTE.charcoal, PALETTE.stoneDark, 1.1 * s);

  // Timber windlass A-frame over iron shaft
  const wx = sx + 6 * s;
  const wy = sy - 11 * s;
  drawLine(ctx, sx + 1 * s, sy + 2 * s, wx, wy, PALETTE.timber, 1.9 * s);
  drawLine(ctx, sx + 11 * s, sy + 2 * s, wx, wy, PALETTE.timberDark, 1.9 * s);

  // Rotating windlass wheel & moving ore bucket
  drawWindlassWheel(ctx, wx, wy, 4.2 * s, -tick, s);
  const bucketY = sy - 3 * s + Math.sin(tick * 0.2) * 2.2 * s;
  drawLine(ctx, wx, wy, wx, bucketY, PALETTE.charcoal, 0.9 * s);
  drawIsoBox(
    ctx,
    wx,
    bucketY + 2 * s,
    3.6 * s,
    3.6 * s,
    2.8 * s,
    PALETTE.ironOre,
    PALETTE.charcoalMid,
    PALETTE.charcoal,
    PALETTE.charcoal,
  );

  // Rust-ochre iron ore heap (front-left)
  drawPoly(
    ctx,
    [
      [sx - 13 * s, sy + 5.5 * s],
      [sx - 8 * s, sy + 0.5 * s],
      [sx - 3 * s, sy + 6 * s],
      [sx - 8 * s, sy + 8.8 * s],
    ],
    PALETTE.ironOre,
    PALETTE.charcoal,
    0.8 * s,
  );
}

/** 11. Medieval/Steam Age — Masonry School (2x1) */
function drawMasonrySchool(ctx, sx, sy, _tick, s) {
  // Dressed stone courtyard terrace (2x1 proportion)
  drawGroundPad(ctx, sx, sy, 36 * s, 26 * s, PALETTE.stoneDark, 0.8);

  // Main two-story dressed-stone guild hall
  drawIsoBox(
    ctx,
    sx - 3 * s,
    sy - 2 * s,
    22 * s,
    14 * s,
    13 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  drawIsoGableRoof(
    ctx,
    sx - 3 * s,
    sy - 2 * s,
    24 * s,
    16 * s,
    13 * s,
    7 * s,
    PALETTE.clayDark,
    PALETTE.stone,
    PALETTE.charcoal,
  );

  // Central bell cupola with brass spire cap
  drawIsoBox(
    ctx,
    sx - 3 * s,
    sy - 19 * s,
    5.5 * s,
    5.5 * s,
    5.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  drawIsoConeRoof(
    ctx,
    sx - 3 * s,
    sy - 19 * s,
    4.2 * s,
    2.4 * s,
    5.4 * s,
    5.2 * s,
    PALETTE.brassLight,
    PALETTE.brassDark,
    PALETTE.charcoal,
  );

  // Dressed-stone masonry courses & true isometric recessed mullioned windows
  drawWallCourses(ctx, sx - 3 * s, sy - 2 * s, 22 * s, 14 * s, 13 * s, 5, PALETTE.stoneDeep, 0.24);
  for (const frac of [0.22, 0.5, 0.78]) {
    drawRecessedWindow(ctx, sx - 3 * s, sy - 2 * s, 22 * s, 14 * s, 13 * s, 'left', frac, 0.54, 0.14, 3.8 * s, s, { paneColor: PALETTE.charcoalMid, frameColor: PALETTE.stoneLight, sillColor: PALETTE.stoneLight });
  }
  drawEntranceDoor(ctx, sx - 3 * s, sy - 2 * s, 22 * s, 14 * s, 'left', 0.5, 0.16, 5.2 * s, s, { canopy: true, canopyColor: PALETTE.clayDark });
  drawRecessedWindow(ctx, sx - 3 * s, sy - 2 * s, 22 * s, 14 * s, 13 * s, 'right', 0.5, 0.52, 0.22, 3.6 * s, s, { paneColor: PALETTE.charcoalMid, frameColor: PALETTE.stoneLight, sillColor: PALETTE.stoneLight });

  // Cloister annex wing (right)
  drawIsoBox(
    ctx,
    sx + 10 * s,
    sy + 1 * s,
    9 * s,
    9 * s,
    7.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );

  // Signal-green guild banner flying in the courtyard
  drawLine(ctx, sx + 14 * s, sy + 6 * s, sx + 14 * s, sy - 8 * s, PALETTE.timberDark, 1.2 * s);
  drawPoly(
    ctx,
    [
      [sx + 14 * s, sy - 8 * s],
      [sx + 19.5 * s, sy - 6.5 * s],
      [sx + 14 * s, sy - 4.5 * s],
    ],
    PALETTE.signalGreen,
    PALETTE.charcoal,
    0.6 * s,
  );
}

/** 12. Bronze/Iron Age — Grain Farm (2x2, ANIMATED: rotating windmill sails + swaying wheat) */
function drawGrainFarm(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 31 * s, 31 * s, PALETTE.earth, 0.75);

  // Tilled golden wheat rows (front-left & front-right plots)
  const sway = Math.sin(tick * 0.12) * 0.8 * s;
  for (let i = 0; i < 4; i++) {
    const ox = sx - (11 - i * 3.0) * s;
    const oy = sy + (3.2 + i * 1.45) * s;
    drawIsoBox(
      ctx,
      ox + sway * 0.25,
      oy,
      11 * s,
      1.8 * s,
      1.5 * s,
      PALETTE.thatchLight,
      PALETTE.thatch,
      PALETTE.thatchDark,
      PALETTE.earthDark,
    );
  }

  // Timber barn (back-left) with contact shadow, half-timber frame & recessed loft window
  drawContactShadow(ctx, sx - 6 * s, sy - 3.8 * s, 13.5 * s, 10.5 * s, 0.22);
  drawIsoBox(
    ctx,
    sx - 6 * s,
    sy - 4.5 * s,
    12 * s,
    9 * s,
    7.5 * s,
    PALETTE.timberLight,
    PALETTE.clay,
    PALETTE.clayDark,
    PALETTE.charcoal,
  );
  drawTimberFrame(ctx, sx - 6 * s, sy - 4.5 * s, 12 * s, 9 * s, 7.5 * s, s, PALETTE.timberDark);
  drawRecessedWindow(ctx, sx - 6 * s, sy - 4.5 * s, 12 * s, 9 * s, 7.5 * s, 'left', 0.76, 0.45, 0.2, 2.3 * s, s, { paneColor: PALETTE.charcoalMid, sillColor: PALETTE.timberLight });
  drawIsoGableRoof(
    ctx,
    sx - 6 * s,
    sy - 4.5 * s,
    13.5 * s,
    10.5 * s,
    7.5 * s,
    5.5 * s,
    PALETTE.thatch,
    PALETTE.thatchDark,
    PALETTE.charcoal,
  );
  // Barn doorway
  drawPoly(
    ctx,
    [
      [sx - 4.5 * s, sy + 0.5 * s],
      [sx - 1.5 * s, sy - 1.0 * s],
      [sx - 1.5 * s, sy - 5.2 * s],
      [sx - 4.5 * s, sy - 3.7 * s],
    ],
    PALETTE.charcoal,
    null,
  );

  // Cylindrical stone & timber windmill tower (back-right)
  const wx = sx + 8.5 * s;
  const wy = sy - 2.5 * s;
  drawIsoCylinder(
    ctx,
    wx,
    wy,
    5.2 * s,
    2.9 * s,
    13.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  drawIsoConeRoof(
    ctx,
    wx,
    wy,
    6.0 * s,
    3.3 * s,
    13.2 * s,
    5.2 * s,
    PALETTE.timberLight,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );

  // Rotating 4-blade windmill sails driven strictly by tick
  const hubX = wx - 1.5 * s;
  const hubY = wy - 12.2 * s;
  const sailLen = 9.5 * s;
  const angle0 = tick * 0.1;
  for (let b = 0; b < 4; b++) {
    const a = angle0 + (b * Math.PI) / 2;
    const tipX = hubX + Math.cos(a) * sailLen;
    const tipY = hubY + Math.sin(a) * sailLen;
    const perpX = -Math.sin(a) * 2.2 * s;
    const perpY = Math.cos(a) * 2.2 * s;
    drawLine(ctx, hubX, hubY, tipX, tipY, PALETTE.timberDark, 1.3 * s);
    drawPoly(
      ctx,
      [
        [hubX + Math.cos(a) * 2.4 * s, hubY + Math.sin(a) * 2.4 * s],
        [tipX, tipY],
        [tipX + perpX, tipY + perpY],
        [hubX + Math.cos(a) * 2.4 * s + perpX, hubY + Math.sin(a) * 2.4 * s + perpY],
      ],
      PALETTE.thatchLight,
      PALETTE.timberDark,
      0.65 * s,
    );
  }
  ctx.beginPath();
  ctx.arc(hubX, hubY, 1.8 * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.brass;
  ctx.fill();
  ctx.strokeStyle = PALETTE.charcoal;
  ctx.lineWidth = 0.7 * s;
  ctx.stroke();
}

/** 13. Medieval/Steam Age — Sawmill (2x1, ANIMATED: rotating waterwheel & sawblade) */
function drawSawmill(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 32 * s, 26 * s, PALETTE.earthDark, 0.8);

  // Millrace water channel along front-right
  drawPoly(
    ctx,
    [
      [sx + 1 * s, sy + 7 * s],
      [sx + 15 * s, sy + 0 * s],
      [sx + 18 * s, sy + 2 * s],
      [sx + 4 * s, sy + 9 * s],
    ],
    PALETTE.water,
    PALETTE.stoneDark,
    0.8 * s,
  );

  // Main timber sawmill shed with contact shadow, framing, windows & canopy
  drawContactShadow(ctx, sx - 2 * s, sy - 1.2 * s, 18.5 * s, 13.5 * s, 0.24);
  drawIsoBox(
    ctx,
    sx - 2 * s,
    sy - 2 * s,
    17 * s,
    12 * s,
    9 * s,
    PALETTE.timberLight,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  drawTimberFrame(ctx, sx - 2 * s, sy - 2 * s, 17 * s, 12 * s, 9 * s, s, PALETTE.timberDark);
  drawRecessedWindow(ctx, sx - 2 * s, sy - 2 * s, 17 * s, 12 * s, 9 * s, 'left', 0.26, 0.46, 0.18, 2.8 * s, s, { lit: true, sillColor: PALETTE.timberCut });
  drawEntranceDoor(ctx, sx - 2 * s, sy - 2 * s, 17 * s, 12 * s, 'left', 0.64, 0.22, 5.2 * s, s, { canopy: true, canopyColor: PALETTE.thatch });
  drawIsoGableRoof(
    ctx,
    sx - 2 * s,
    sy - 2 * s,
    19 * s,
    14 * s,
    9 * s,
    6.2 * s,
    PALETTE.thatch,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );

  // Rotating waterwheel on SE side of shed
  drawWindlassWheel(ctx, sx + 9.5 * s, sy + 0.5 * s, 5.2 * s, tick, s);

  // Stacked cut timber logs & fresh planks (front-left)
  for (let row = 0; row < 2; row++) {
    const count = row === 0 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      drawIsoBox(
        ctx,
        sx - (12 - i * 3.0 - row * 1.5) * s,
        sy + (5.0 - row * 2.4 + i * 1.2) * s,
        9 * s,
        2.4 * s,
        2.2 * s,
        PALETTE.timberCut,
        PALETTE.timberLight,
        PALETTE.timberDark,
        PALETTE.charcoal,
      );
    }
  }
}

/** 14. Medieval/Steam Age — Brickworks (2x1, ANIMATED: glowing kiln fire + rising smoke) */
function drawBrickworks(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 32 * s, 26 * s, PALETTE.clayDark, 0.8);

  // Drying shed (back-left) with timber framing & pitched thatch roof
  drawContactShadow(ctx, sx - 8 * s, sy - 2.8 * s, 12.2 * s, 10.2 * s, 0.22);
  drawIsoBox(
    ctx,
    sx - 8 * s,
    sy - 3.5 * s,
    11 * s,
    9 * s,
    6.5 * s,
    PALETTE.thatch,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  drawTimberFrame(ctx, sx - 8 * s, sy - 3.5 * s, 11 * s, 9 * s, 6.5 * s, s, PALETTE.timberDark);
  drawIsoGableRoof(ctx, sx - 8 * s, sy - 3.5 * s, 12.4 * s, 10.4 * s, 6.5 * s, 4.2 * s, PALETTE.thatch, PALETTE.timberDark, PALETTE.charcoal);

  // Beehive brick kiln dome (center-right)
  const kx = sx + 5 * s;
  const ky = sy - 1 * s;
  drawIsoCylinder(
    ctx,
    kx,
    ky,
    7.2 * s,
    4.0 * s,
    9.5 * s,
    PALETTE.clayLight,
    PALETTE.clay,
    PALETTE.clayDark,
    PALETTE.charcoal,
  );
  drawIsoConeRoof(
    ctx,
    kx,
    ky,
    7.6 * s,
    4.2 * s,
    9.3 * s,
    6.2 * s,
    PALETTE.vermilion,
    PALETTE.clayDeep,
    PALETTE.charcoal,
  );
  // Kiln chimney & smoke plume
  drawIsoCylinder(
    ctx,
    kx,
    ky - 14.5 * s,
    2.2 * s,
    1.2 * s,
    4.5 * s,
    PALETTE.charcoalMid,
    PALETTE.clayDark,
    PALETTE.clayDeep,
    PALETTE.charcoal,
  );
  drawSmokePlume(ctx, kx, ky - 19.5 * s, tick, s, 4, PALETTE.smoke);

  // Pulsing kiln firebox arch
  const glow = 0.65 + 0.32 * Math.sin(tick * 0.32);
  ctx.save();
  ctx.globalAlpha = glow;
  ctx.beginPath();
  ctx.arc(kx - 1.5 * s, ky - 2.2 * s, 2.6 * s, Math.PI, 0);
  ctx.lineTo(kx + 1.1 * s, ky + 0.4 * s);
  ctx.lineTo(kx - 4.1 * s, ky + 0.4 * s);
  ctx.closePath();
  ctx.fillStyle = PALETTE.vermilion;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(kx - 1.5 * s, ky - 1.2 * s, 1.3 * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.emberYellow;
  ctx.fill();
  ctx.restore();

  // Stacked fired red bricks (front-right & front-left)
  for (let i = 0; i < 3; i++) {
    drawIsoBox(
      ctx,
      sx - (7 - i * 3.4) * s,
      sy + (6.5 + i * 1.4) * s,
      3.8 * s,
      2.6 * s,
      2.4 * s,
      PALETTE.clayLight,
      PALETTE.vermilion,
      PALETTE.clayDeep,
      PALETTE.charcoal,
    );
  }
}


/** 15. Early Era — Water Well (1x1: cobblestone curb, timber A-frame roof, crank pulley & bucket, water glint) */
function drawWaterWell(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy + 1 * s, 23 * s, 21 * s, PALETTE.stoneDark, 0.72);

  // Flagstone apron stones around the well base
  drawIsoDiamond(ctx, sx - 6.5 * s, sy + 4.5 * s, 5.2 * s, 3.6 * s, PALETTE.stone, PALETTE.charcoal, 0.65);
  drawIsoDiamond(ctx, sx + 7.2 * s, sy + 3.2 * s, 4.4 * s, 3.2 * s, PALETTE.stoneLight, PALETTE.charcoal, 0.65);

  // Circular cobblestone well curb
  const wx = sx;
  const wy = sy + 1.5 * s;
  drawIsoCylinder(
    ctx,
    wx,
    wy,
    6.4 * s,
    3.4 * s,
    5.4 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );

  // Cobblestone horizontal mortar course & vertical joints on curb wall
  ctx.beginPath();
  ctx.ellipse(wx, wy - 2.7 * s, 6.2 * s, 3.2 * s, 0, 0.12, Math.PI - 0.12);
  ctx.strokeStyle = PALETTE.stoneDeep;
  ctx.lineWidth = 0.75 * s;
  ctx.stroke();
  for (let i = -2; i <= 2; i++) {
    const jx = wx + i * 2.1 * s;
    const jy = wy - 1.2 * s + Math.abs(i) * 0.25 * s;
    drawLine(ctx, jx, jy - 3.6 * s, jx, jy + 0.9 * s, PALETTE.stoneDeep, 0.65 * s);
  }

  // Dark inner well shaft & blue water glint
  const rimY = wy - 5.4 * s;
  ctx.beginPath();
  ctx.ellipse(wx, rimY, 4.6 * s, 2.3 * s, 0, 0, TWO_PI);
  ctx.fillStyle = PALETTE.charcoal;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(wx, rimY + 0.45 * s, 3.7 * s, 1.7 * s, 0, 0, TWO_PI);
  ctx.fillStyle = PALETTE.water;
  ctx.fill();
  // Specular water glint crescent
  ctx.beginPath();
  ctx.ellipse(wx - 0.8 * s, rimY + 0.2 * s, 1.7 * s, 0.65 * s, -0.15, 0, Math.PI);
  ctx.strokeStyle = PALETTE.stoneLight;
  ctx.lineWidth = 0.85 * s;
  ctx.stroke();

  // Twin vertical timber A-frame posts rising from left & right of curb
  const postL = wx - 5.2 * s;
  const postR = wx + 5.2 * s;
  const postBaseY = rimY + 0.4 * s;
  const postTopY = rimY - 10.5 * s;
  drawLine(ctx, postL, postBaseY, postL, postTopY, PALETTE.timberDark, 2.0 * s);
  drawLine(ctx, postL - 0.4 * s, postBaseY, postL - 0.4 * s, postTopY, PALETTE.timberLight, 0.7 * s);
  drawLine(ctx, postR, postBaseY, postR, postTopY, PALETTE.timberDark, 2.0 * s);
  drawLine(ctx, postR - 0.4 * s, postBaseY, postR - 0.4 * s, postTopY, PALETTE.timberLight, 0.7 * s);

  // Horizontal windlass crank axle & brass crank handle
  const axleY = rimY - 6.6 * s;
  drawLine(ctx, postL, axleY, postR + 1.8 * s, axleY, PALETTE.timber, 1.6 * s);
  // Crank handle bent arm
  drawLine(ctx, postR + 1.8 * s, axleY, postR + 1.8 * s, axleY + 2.4 * s, PALETTE.brass, 1.1 * s);
  drawLine(ctx, postR + 1.8 * s, axleY + 2.4 * s, postR + 3.4 * s, axleY + 2.4 * s, PALETTE.brassDark, 1.1 * s);

  // Hanging rope & wooden bucket suspended over the shaft
  drawLine(ctx, wx, axleY, wx, rimY - 2.3 * s, PALETTE.thatchDark, 0.9 * s);
  drawIsoCylinder(
    ctx,
    wx,
    rimY - 0.6 * s,
    1.9 * s,
    1.0 * s,
    2.2 * s,
    PALETTE.water,
    PALETTE.timberLight,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  // Brass bucket hoop
  ctx.beginPath();
  ctx.ellipse(wx, rimY - 1.4 * s, 1.9 * s, 0.9 * s, 0, 0.1, Math.PI - 0.1);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 0.65 * s;
  ctx.stroke();

  // Timber A-frame pitched roof canopy over the well
  drawIsoGableRoof(
    ctx,
    wx,
    wy,
    13.5 * s,
    9.5 * s,
    15.5 * s,
    5.4 * s,
    PALETTE.thatch,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
}

/** 16. Early Era — Village Market (2x1: timber-framed market hall, striped terracotta/brass awnings, stalls & lantern) */
function drawVillageMarket(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 31 * s, 19 * s, PALETTE.earth, 0.78);

  // Main timber-framed market hall
  drawIsoBox(
    ctx,
    sx - 1.5 * s,
    sy - 1.5 * s,
    18 * s,
    11 * s,
    8.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );

  // Half-timber vertical & cross framing on SW & SE facades
  drawLine(ctx, sx - 13 * s, sy + 1.5 * s, sx - 13 * s, sy - 6.8 * s, PALETTE.timberDark, 1.15 * s);
  drawLine(ctx, sx - 7 * s, sy + 4.5 * s, sx - 7 * s, sy - 3.8 * s, PALETTE.timberDark, 1.15 * s);
  drawLine(ctx, sx - 1 * s, sy + 7.2 * s, sx - 1 * s, sy - 1.1 * s, PALETTE.timberDark, 1.15 * s);
  drawLine(ctx, sx + 5.5 * s, sy + 3.8 * s, sx + 5.5 * s, sy - 4.4 * s, PALETTE.timberDark, 1.15 * s);
  // Dark arched market hall entrance on SE face
  drawPoly(
    ctx,
    [
      [sx + 4.2 * s, sy + 4.5 * s],
      [sx + 8.0 * s, sy + 2.6 * s],
      [sx + 8.0 * s, sy - 2.0 * s],
      [sx + 4.2 * s, sy - 0.1 * s],
    ],
    PALETTE.charcoalMid,
    PALETTE.timberDark,
    0.85,
  );

  // Pitched terracotta-shingle hall roof
  drawIsoGableRoof(
    ctx,
    sx - 1.5 * s,
    sy - 1.5 * s,
    19.8 * s,
    12.6 * s,
    8.5 * s,
    6.4 * s,
    PALETTE.clay,
    PALETTE.clayDeep,
    PALETTE.charcoal,
  );

  // Striped terracotta & brass awnings projecting from the front-left SW facade
  const stripeCount = 5;
  for (let i = 0; i < stripeCount; i++) {
    const t0 = i / stripeCount;
    const t1 = (i + 1) / stripeCount;
    const ax0 = sx - 14.5 * s + t0 * 14.5 * s;
    const ay0 = sy - 1.4 * s + t0 * 7.25 * s;
    const ax1 = sx - 14.5 * s + t1 * 14.5 * s;
    const ay1 = sy - 1.4 * s + t1 * 7.25 * s;
    const dropX = -3.8 * s;
    const dropY = 2.6 * s;
    const stripeColor = i % 2 === 0 ? PALETTE.vermilion : PALETTE.brass;
    drawPoly(
      ctx,
      [
        [ax0, ay0],
        [ax1, ay1],
        [ax1 + dropX, ay1 + dropY],
        [ax0 + dropX, ay0 + dropY],
      ],
      stripeColor,
      PALETTE.charcoal,
      0.65,
    );
  }

  // Produce stalls & colorful baskets under the awning
  const stallColors = [PALETTE.signalGreen, PALETTE.emberYellow, PALETTE.clayLight];
  for (let i = 0; i < 3; i++) {
    const bx = sx - 13.5 * s + i * 4.8 * s;
    const by = sy + 2.5 * s + i * 2.3 * s;
    drawIsoBox(
      ctx,
      bx,
      by,
      3.8 * s,
      2.8 * s,
      2.0 * s,
      PALETTE.timberLight,
      PALETTE.timber,
      PALETTE.timberDark,
      PALETTE.charcoal,
    );
    ctx.beginPath();
    ctx.arc(bx, by - 2.3 * s, 1.35 * s, 0, TWO_PI);
    ctx.fillStyle = stallColors[i];
    ctx.fill();
    ctx.strokeStyle = PALETTE.charcoal;
    ctx.lineWidth = 0.55 * s;
    ctx.stroke();
  }

  // Hanging brass market lantern on timber bracket at front entrance
  const lx = sx + 8.8 * s;
  const ly = sy - 1.8 * s;
  drawLine(ctx, sx + 6.5 * s, sy - 3.0 * s, lx, ly - 1.0 * s, PALETTE.timberDark, 1.0 * s);
  drawLine(ctx, lx, ly - 1.0 * s, lx, ly + 0.5 * s, PALETTE.charcoal, 0.7 * s);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.arc(lx, ly + 1.2 * s, 2.8 * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.emberYellow;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(lx, ly + 1.2 * s, 1.25 * s, 0, TWO_PI);
  ctx.fillStyle = PALETTE.brassLight;
  ctx.fill();
  ctx.strokeStyle = PALETTE.charcoal;
  ctx.lineWidth = 0.6 * s;
  ctx.stroke();
}

/** 17. Early Era — Storage Yard (2x2: fenced timber/stone depot yard, lumber piles, stone blocks, crates & lean-to) */
function drawStorageYard(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 33 * s, 29 * s, PALETTE.earthDark, 0.8);

  // Back perimeter timber-and-stone fence (NW and NE edges)
  const fencePosts = [
    [sx - 15 * s, sy - 0.5 * s],
    [sx - 7.5 * s, sy - 4.2 * s],
    [sx, sy - 8.0 * s],
    [sx + 7.5 * s, sy - 4.2 * s],
    [sx + 15 * s, sy - 0.5 * s],
  ];
  for (let i = 0; i < fencePosts.length - 1; i++) {
    const [x1, y1] = fencePosts[i];
    const [x2, y2] = fencePosts[i + 1];
    drawLine(ctx, x1, y1 - 3.8 * s, x2, y2 - 3.8 * s, PALETTE.timberLight, 1.15 * s);
    drawLine(ctx, x1, y1 - 1.8 * s, x2, y2 - 1.8 * s, PALETTE.timber, 1.15 * s);
  }
  for (const [px, py] of fencePosts) {
    drawIsoBox(
      ctx,
      px,
      py,
      2.2 * s,
      2.2 * s,
      4.6 * s,
      PALETTE.stoneLight,
      PALETTE.stone,
      PALETTE.stoneDark,
      PALETTE.charcoal,
    );
  }

  // Small covered lean-to shed in back-left corner
  drawIsoBox(
    ctx,
    sx - 6.5 * s,
    sy - 3.2 * s,
    10.5 * s,
    7.5 * s,
    6.2 * s,
    PALETTE.timberDark,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  // Sloped lean-to thatch/timber roof
  drawPoly(
    ctx,
    [
      [sx - 13.5 * s, sy - 8.2 * s],
      [sx - 4.8 * s, sy - 12.6 * s],
      [sx + 1.2 * s, sy - 9.0 * s],
      [sx - 7.5 * s, sy - 4.4 * s],
    ],
    PALETTE.thatch,
    PALETTE.charcoal,
    0.85,
  );

  // Stacked cut lumber piles (front-left)
  for (let tier = 0; tier < 2; tier++) {
    const logs = tier === 0 ? 3 : 2;
    for (let i = 0; i < logs; i++) {
      drawIsoBox(
        ctx,
        sx - (10.5 - i * 2.5 - tier * 1.2) * s,
        sy + (4.2 - tier * 2.0 + i * 1.2) * s,
        8.2 * s,
        2.1 * s,
        1.9 * s,
        PALETTE.timberCut,
        PALETTE.timberLight,
        PALETTE.timberDark,
        PALETTE.charcoal,
      );
    }
  }

  // Cut stone blocks stacked neatly (center-right)
  const stoneStacks = [
    [sx + 6.5 * s, sy - 0.5 * s, 4.4 * s, 3.8 * s, 3.0 * s],
    [sx + 10.2 * s, sy + 1.5 * s, 4.4 * s, 3.8 * s, 3.0 * s],
    [sx + 8.2 * s, sy - 2.4 * s, 4.2 * s, 3.6 * s, 2.8 * s],
  ];
  for (const [bx, by, bw, bd, bh] of stoneStacks) {
    drawIsoBox(
      ctx,
      bx,
      by,
      bw,
      bd,
      bh,
      PALETTE.stoneLight,
      PALETTE.stone,
      PALETTE.stoneDark,
      PALETTE.charcoal,
    );
  }

  // Wooden supply crates & barrel near front-center gate
  drawIsoBox(
    ctx,
    sx + 0.8 * s,
    sy + 5.8 * s,
    4.2 * s,
    4.2 * s,
    3.6 * s,
    PALETTE.brassLight,
    PALETTE.timberLight,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  drawIsoBox(
    ctx,
    sx + 5.2 * s,
    sy + 7.2 * s,
    3.6 * s,
    3.6 * s,
    2.8 * s,
    PALETTE.timberCut,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );
  drawIsoCylinder(
    ctx,
    sx - 2.8 * s,
    sy + 7.8 * s,
    1.8 * s,
    1.0 * s,
    3.0 * s,
    PALETTE.timberCut,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );

  // Front stone gate corner piers
  drawIsoBox(ctx, sx - 11 * s, sy + 8.2 * s, 2.0 * s, 2.0 * s, 3.6 * s, PALETTE.stoneLight, PALETTE.stone, PALETTE.stoneDark, PALETTE.charcoal);
  drawIsoBox(ctx, sx + 11 * s, sy + 6.2 * s, 2.0 * s, 2.0 * s, 3.6 * s, PALETTE.stoneLight, PALETTE.stone, PALETTE.stoneDark, PALETTE.charcoal);
}

/** 18. Medieval/Steam Age — Water Pump Tower (2x1, ANIMATED: brick pumphouse, tall masonry water tower, iron hoops & steam wisp) */
function drawWaterPumpTower(ctx, sx, sy, tick, s) {
  drawGroundPad(ctx, sx, sy, 32 * s, 19 * s, PALETTE.clayDark, 0.8);

  // Brick steam pumphouse (left side)
  drawIsoBox(
    ctx,
    sx - 7.8 * s,
    sy + 0.5 * s,
    11.5 * s,
    9.2 * s,
    7.6 * s,
    PALETTE.clayLight,
    PALETTE.clay,
    PALETTE.clayDeep,
    PALETTE.charcoal,
  );
  drawIsoGableRoof(
    ctx,
    sx - 7.8 * s,
    sy + 0.5 * s,
    12.5 * s,
    10.2 * s,
    7.6 * s,
    4.6 * s,
    PALETTE.slate,
    PALETTE.slateDark,
    PALETTE.charcoal,
  );
  // Warm boiler window on pumphouse front
  drawPoly(
    ctx,
    [
      [sx - 12.2 * s, sy - 1.0 * s],
      [sx - 9.4 * s, sy + 0.4 * s],
      [sx - 9.4 * s, sy - 2.6 * s],
      [sx - 12.2 * s, sy - 4.0 * s],
    ],
    PALETTE.emberYellow,
    PALETTE.charcoal,
    0.75,
  );

  // Pumphouse iron steam flue stack + rising animated steam wisp
  const flueX = sx - 11.2 * s;
  const flueY = sy - 7.5 * s;
  drawIsoCylinder(
    ctx,
    flueX,
    flueY,
    1.6 * s,
    0.9 * s,
    7.5 * s,
    PALETTE.charcoalMid,
    PALETTE.charcoalLight,
    PALETTE.charcoal,
    PALETTE.charcoal,
  );
  drawSmokePlume(ctx, flueX, flueY - 8.2 * s, tick, s, 4, PALETTE.smoke);

  // Connecting cast-iron pressure pipe between pumphouse and tower
  drawLine(ctx, sx - 2.5 * s, sy - 2.2 * s, sx + 3.2 * s, sy - 4.0 * s, PALETTE.charcoalMid, 2.0 * s);
  drawLine(ctx, sx - 2.5 * s, sy - 2.5 * s, sx + 3.2 * s, sy - 4.3 * s, PALETTE.slate, 0.8 * s);

  // Tall masonry water tower pedestal (right side)
  const tx = sx + 6.2 * s;
  const ty = sy + 0.8 * s;
  drawIsoCylinder(
    ctx,
    tx,
    ty,
    5.6 * s,
    3.0 * s,
    13.5 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  // Corbel collar ring at top of masonry shaft
  drawIsoCylinder(
    ctx,
    tx,
    ty - 13.0 * s,
    6.4 * s,
    3.4 * s,
    1.8 * s,
    PALETTE.stoneLight,
    PALETTE.stoneDark,
    PALETTE.stoneDeep,
    PALETTE.charcoal,
  );

  // Elevated cylindrical wooden/iron water tank
  const tankBaseY = ty - 14.6 * s;
  drawIsoCylinder(
    ctx,
    tx,
    tankBaseY,
    6.2 * s,
    3.3 * s,
    8.2 * s,
    PALETTE.water,
    PALETTE.timber,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );

  // Three riveted dark iron tank hoops around the tank cylinder
  for (let h = 0; h < 3; h++) {
    const hy = tankBaseY - (1.8 + h * 2.5) * s;
    ctx.beginPath();
    ctx.ellipse(tx, hy, 6.25 * s, 3.25 * s, 0, 0.08, Math.PI - 0.08);
    ctx.strokeStyle = PALETTE.charcoal;
    ctx.lineWidth = 1.05 * s;
    ctx.stroke();
  }

  // Conical slate cap roof & brass finial
  drawIsoConeRoof(
    ctx,
    tx,
    tankBaseY,
    6.8 * s,
    3.6 * s,
    8.0 * s,
    5.4 * s,
    PALETTE.slate,
    PALETTE.slateDark,
    PALETTE.charcoal,
  );
  drawLine(ctx, tx, tankBaseY - 13.4 * s, tx, tankBaseY - 15.6 * s, PALETTE.brass, 1.1 * s);
}

/** 19. Medieval/Steam Age — Bakery & Food Factory (2x1, ANIMATED: warm brick steam bakery, terracotta chimney, flour hopper silo, loading awning & steam wisp) */
function drawBakeryFoodFactory(ctx, sx, sy, tick, s) {
  // Compact unshifted inner yard pad staying cleanly inside the [2,1] plinth
  drawGroundPad(ctx, sx, sy, 32 * s, 19 * s, PALETTE.clayDark, 0.72);

  // Tall terracotta brick chimney (rear-left) with rising animated steam wisp
  const chimX = sx - 9.4 * s;
  const chimY = sy - 4.2 * s;
  drawIsoCylinder(
    ctx,
    chimX,
    chimY,
    2.0 * s,
    1.1 * s,
    13.2 * s,
    PALETTE.clayLight,
    PALETTE.clay,
    PALETTE.clayDeep,
    PALETTE.charcoal,
  );
  // Brass & charcoal chimney crown collar
  drawIsoCylinder(
    ctx,
    chimX,
    chimY - 12.2 * s,
    2.4 * s,
    1.25 * s,
    1.3 * s,
    PALETTE.charcoalMid,
    PALETTE.brass,
    PALETTE.brassDark,
    PALETTE.charcoal,
  );
  drawSmokePlume(ctx, chimX, chimY - 13.8 * s, tick, s, 4, PALETTE.smoke);

  // Main warm brick steam bakery hall (center-left)
  drawIsoBox(
    ctx,
    sx - 2.2 * s,
    sy - 0.8 * s,
    16.2 * s,
    9.8 * s,
    8.4 * s,
    PALETTE.clayLight,
    PALETTE.clay,
    PALETTE.clayDeep,
    PALETTE.charcoal,
  );
  // Pitched dark-slate bakery roof with warm brass ridge line
  drawIsoGableRoof(
    ctx,
    sx - 2.2 * s,
    sy - 0.8 * s,
    17.4 * s,
    11.0 * s,
    8.4 * s,
    5.2 * s,
    PALETTE.slate,
    PALETTE.slateDark,
    PALETTE.charcoal,
  );
  drawLine(ctx, sx - 9.6 * s, sy - 11.4 * s, sx + 5.0 * s, sy - 11.4 * s, PALETTE.brass, 1.0 * s);

  // Warm glowing brick oven windows on SW facade
  for (let i = 0; i < 2; i++) {
    const wx = sx - 9.6 * s + i * 4.4 * s;
    const wy = sy + 0.6 * s + i * 2.2 * s;
    drawPoly(
      ctx,
      [
        [wx, wy],
        [wx + 2.6 * s, wy + 1.3 * s],
        [wx + 2.6 * s, wy - 1.8 * s],
        [wx, wy - 3.1 * s],
      ],
      PALETTE.emberYellow,
      PALETTE.charcoal,
      0.75,
    );
  }
  // Brick bakehouse loading door on SE face
  drawPoly(
    ctx,
    [
      [sx + 2.6 * s, sy + 3.4 * s],
      [sx + 5.8 * s, sy + 1.8 * s],
      [sx + 5.8 * s, sy - 2.4 * s],
      [sx + 2.6 * s, sy - 0.8 * s],
    ],
    PALETTE.charcoalMid,
    PALETTE.timberDark,
    0.8,
  );

  // Striped loading awning along front SW facade
  const stripes = 4;
  for (let i = 0; i < stripes; i++) {
    const t0 = i / stripes;
    const t1 = (i + 1) / stripes;
    const ax0 = sx - 10.6 * s + t0 * 9.8 * s;
    const ay0 = sy - 1.2 * s + t0 * 4.9 * s;
    const ax1 = sx - 10.6 * s + t1 * 9.8 * s;
    const ay1 = sy - 1.2 * s + t1 * 4.9 * s;
    const dropX = -3.0 * s;
    const dropY = 2.0 * s;
    drawPoly(
      ctx,
      [
        [ax0, ay0],
        [ax1, ay1],
        [ax1 + dropX, ay1 + dropY],
        [ax0 + dropX, ay0 + dropY],
      ],
      i % 2 === 0 ? PALETTE.thatch : PALETTE.vermilion,
      PALETTE.charcoal,
      0.6,
    );
  }

  // Stacked flour sacks & timber loading crates under the awning (well inside v <= 14)
  drawIsoBox(
    ctx,
    sx - 7.0 * s,
    sy + 3.1 * s,
    3.6 * s,
    2.4 * s,
    2.0 * s,
    PALETTE.thatchLight,
    PALETTE.thatch,
    PALETTE.thatchDark,
    PALETTE.charcoal,
  );
  drawIsoBox(
    ctx,
    sx - 2.8 * s,
    sy + 4.9 * s,
    3.4 * s,
    2.4 * s,
    1.8 * s,
    PALETTE.timberCut,
    PALETTE.timberLight,
    PALETTE.timberDark,
    PALETTE.charcoal,
  );

  // Cylindrical stone & iron flour hopper silo (right side)
  const siloX = sx + 8.8 * s;
  const siloY = sy - 0.5 * s;
  drawIsoCylinder(
    ctx,
    siloX,
    siloY,
    4.3 * s,
    2.3 * s,
    10.4 * s,
    PALETTE.stoneLight,
    PALETTE.stone,
    PALETTE.stoneDark,
    PALETTE.charcoal,
  );
  // Twin iron bands around flour silo
  for (let h = 0; h < 2; h++) {
    const hy = siloY - (3.2 + h * 3.8) * s;
    ctx.beginPath();
    ctx.ellipse(siloX, hy, 4.35 * s, 2.25 * s, 0, 0.1, Math.PI - 0.1);
    ctx.strokeStyle = PALETTE.charcoal;
    ctx.lineWidth = 0.9 * s;
    ctx.stroke();
  }
  // Conical brass-trimmed hopper cap
  drawIsoConeRoof(
    ctx,
    siloX,
    siloY,
    4.8 * s,
    2.5 * s,
    10.2 * s,
    4.2 * s,
    PALETTE.brass,
    PALETTE.brassDark,
    PALETTE.charcoal,
  );
  // Overhead flour feed chute from silo into bakery roof
  drawLine(ctx, siloX - 2.6 * s, siloY - 8.6 * s, sx + 2.8 * s, sy - 6.8 * s, PALETTE.timberDark, 2.0 * s);
  drawLine(ctx, siloX - 2.6 * s, siloY - 8.9 * s, sx + 2.8 * s, sy - 7.1 * s, PALETTE.brassLight, 0.8 * s);
}

/** Dispatch map from buildingId -> procedural artist function. */
const BUILDING_ARTISTS = Object.freeze({
  timber_camp: drawTimberCamp,
  flint_quarry: drawFlintQuarry,
  clay_pit: drawClayPit,
  mudbrick_huts: drawMudbrickHuts,
  elder_circle: drawElderCircle,
  copper_mine: drawCopperMine,
  bronze_foundry: drawBronzeFoundry,
  stone_granary: drawStoneGranary,
  coal_shaft: drawCoalShaft,
  iron_mine: drawIronMine,
  masonry_school: drawMasonrySchool,
  grain_farm: drawGrainFarm,
  sawmill: drawSawmill,
  brickworks: drawBrickworks,
  water_well: drawWaterWell,
  village_market: drawVillageMarket,
  storage_yard: drawStorageYard,
  water_pump_tower: drawWaterPumpTower,
  bakery_food_factory: drawBakeryFoodFactory,
});

// ============================================================================
//  4-PHASE EARLY-ERA CONSTRUCTION SITE RENDERER
// ============================================================================

/**
 * Draw an early-era construction site across 4 visual phases driven by `progress` (`0..1`):
 * - `0.00..0.25`: surveyed corner stakes, string line & excavated dirt pit
 * - `0.25..0.55`: timber post-and-beam scaffolding & delivered material bundles
 * - `0.55..0.85`: rising stone/mudbrick walls & animated A-frame rope hoist
 * - `0.85..1.00`: full walls, pitched roof rafters, partial roofing & ladder
 * Plus a crisp diegetic progress bar.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx
 * @param {number} sy
 * @param {number} progress value in `[0, 1]`
 * @param {number} [tick=0]
 * @param {object} [opts={}]
 */
export function drawEarlyConstructionSite(ctx, sx, sy, progress, tick = 0, opts = {}) {
  if (!ctx) return;
  const p = clamp(progress, 0, 1);
  const s = resolveScale(opts);
  const [fw, fh] = resolveFootprint(opts, null);
  const fpScale = Math.sqrt(fw * fh);
  const heightScale = 1 + (fpScale - 1) * 0.45;
  const rigScale = 1 + (fpScale - 1) * 0.35;
  const meanSpan = (fw + fh) * 0.5;

  const isoCorners = (w, d) => {
    const hw = w * 0.5;
    const hd = d * 0.5;
    return [
      [sx + (-hw + hd), sy + (-hw - hd) * 0.5], // N
      [sx + (hw + hd), sy + (hw - hd) * 0.5],   // E
      [sx + (hw - hd), sy + (hw + hd) * 0.5],   // S
      [sx + (-hw - hd), sy + (-hw + hd) * 0.5], // W
    ];
  };

  ctx.save();

  // --- Phase 1 (0..0.25+): Surveyed stakes, string line & excavated dirt pit ---
  drawIsoDiamond(ctx, sx, sy, 28 * fw * s, 28 * fh * s, PALETTE.earth, PALETTE.earthDark, 0.9 * s);
  drawIsoDiamond(ctx, sx, sy + 0.8 * s, 20 * fw * s, 20 * fh * s, PALETTE.earthPit, PALETTE.charcoal, 0.8 * s);

  // Corner surveyor stakes (N, E, S, W) spanning the full [fw, fh] footprint
  const stakePts = isoCorners(25 * fw * s, 25 * fh * s);
  for (let i = 0; i < stakePts.length; i++) {
    const bx = stakePts[i][0];
    const by = stakePts[i][1];
    drawLine(ctx, bx, by, bx, by - 5 * s, PALETTE.timberDark, 1.4 * s);
    // Brass survey flag tip
    ctx.fillStyle = PALETTE.brass;
    ctx.fillRect(bx - 0.8 * s, by - 5.8 * s, 2.2 * s, 1.4 * s);
  }
  // Taut string line connecting stakes
  drawPoly(
    ctx,
    stakePts.map(([px, py]) => [px, py - 3.6 * s]),
    null,
    PALETTE.thatchLight,
    0.7 * s,
  );

  // --- Phase 2 (0.25..0.55+): Timber post-and-beam scaffolding & stacked materials ---
  if (p >= 0.25) {
    const scafH = 12 * s * heightScale;
    const posts = isoCorners(17 * fw * s, 17 * fh * s);
    // Vertical corner timber posts
    for (let i = 0; i < posts.length; i++) {
      drawLine(ctx, posts[i][0], posts[i][1], posts[i][0], posts[i][1] - scafH, PALETTE.timber, 1.8 * s);
    }
    // Intermediate perimeter posts on multi-tile edges
    if (fw > 1 || fh > 1) {
      for (let i = 0; i < posts.length; i++) {
        const a = posts[i];
        const b = posts[(i + 1) % posts.length];
        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5;
        drawLine(ctx, mx, my, mx, my - scafH, PALETTE.timber, 1.4 * s);
      }
    }
    // Horizontal scaffold beams (mid & top rails)
    for (let tier = 1; tier <= 2; tier++) {
      const z = scafH * (tier === 1 ? 0.5 : 1.0);
      for (let i = 0; i < posts.length; i++) {
        const a = posts[i];
        const b = posts[(i + 1) % posts.length];
        drawLine(ctx, a[0], a[1] - z, b[0], b[1] - z, PALETTE.timberLight, 1.2 * s);
      }
    }
    // Cross-bracing on front faces
    drawLine(ctx, posts[3][0], posts[3][1], posts[2][0], posts[2][1] - scafH, PALETTE.timberDark, 0.9 * s);
    drawLine(ctx, posts[2][0], posts[2][1], posts[1][0], posts[1][1] - scafH, PALETTE.timberDark, 0.9 * s);

    // Delivered timber & stone bundle beside pit (anisotropic [fw, fh] offset along +v SW edge)
    drawIsoBox(
      ctx,
      sx - 11 * fh * s,
      sy + 5.5 * fh * s,
      6.5 * rigScale * s,
      4.5 * rigScale * s,
      3.0 * rigScale * s,
      PALETTE.stoneLight,
      PALETTE.stone,
      PALETTE.stoneDark,
      PALETTE.charcoal,
    );
  }

  // --- Phase 3 (0.55..0.85+): Rising stone/mudbrick walls & animated rope hoist ---
  if (p >= 0.55) {
    const wallFrac = clamp((p - 0.55) / 0.3, 0.25, 1);
    const wallH = (4.5 + wallFrac * 7.5) * s * heightScale;

    // Rising masonry core
    drawIsoBox(
      ctx,
      sx,
      sy,
      16 * fw * s,
      14 * fh * s,
      wallH,
      PALETTE.stoneLight,
      PALETTE.clay,
      PALETTE.stoneDark,
      PALETTE.charcoal,
    );

    // Timber A-frame rope hoist lifting a stone block
    const hoistX = sx + 11 * meanSpan * s;
    const hoistTopY = sy - wallH - 9 * s * heightScale;
    drawLine(ctx, sx + 6 * meanSpan * s, sy + 2 * meanSpan * s, hoistX, hoistTopY, PALETTE.timberDark, 1.6 * s);
    drawLine(ctx, sx + 15 * meanSpan * s, sy - 1 * meanSpan * s, hoistX, hoistTopY, PALETTE.timber, 1.6 * s);
    const liftOffset = Math.sin(tick * 0.16) * 2.2 * rigScale * s;
    const blockY = hoistTopY + 7.5 * heightScale * s + liftOffset;
    drawLine(ctx, hoistX, hoistTopY, hoistX, blockY, PALETTE.thatchDark, 0.9 * s);
    drawIsoBox(
      ctx,
      hoistX,
      blockY + 2 * s,
      3.8 * rigScale * s,
      3.8 * rigScale * s,
      2.6 * rigScale * s,
      PALETTE.stoneLight,
      PALETTE.stone,
      PALETTE.stoneDark,
      PALETTE.charcoal,
    );
  }

  // --- Phase 4 (0.85..1.0): Roof rafters, partial roofing & finishing ladder ---
  if (p >= 0.85) {
    const baseZ = 12 * s * heightScale;
    const ridgeH = 6.5 * s * heightScale;

    // Partial pitched roof & exposed timber rafters
    drawIsoGableRoof(
      ctx,
      sx,
      sy,
      18 * fw * s,
      16 * fh * s,
      baseZ,
      ridgeH,
      PALETTE.thatch,
      PALETTE.clayDark,
      PALETTE.charcoal,
    );

    // Exposed timber rafter ribs across roof slope
    const ribCount = Math.max(1, Math.round(meanSpan));
    for (let i = -ribCount; i <= ribCount; i++) {
      const rx = sx + i * 3.5 * s;
      const ry = sy - baseZ + i * 1.75 * s;
      drawLine(ctx, rx - 6 * rigScale * s, ry + 1.5 * s, rx - 1 * s, ry - ridgeH, PALETTE.timberDark, 1.1 * s);
    }

    // Finishing carpenter's ladder leaning against front wall (anisotropic [fw, fh] isometric offset)
    const ladU = 4 * fw;
    const ladV = 10 * fh;
    const ladX = sx + (ladU - ladV) * s;
    const ladY = sy + (ladU + ladV) * 0.5 * s;
    const ladH = 13 * heightScale * s;
    drawLine(ctx, ladX, ladY, ladX + 3 * s, ladY - ladH, PALETTE.timberLight, 1.1 * s);
    drawLine(ctx, ladX + 2.5 * s, ladY + 1.2 * s, ladX + 5.5 * s, ladY + 1.2 * s - ladH, PALETTE.timberLight, 1.1 * s);
    for (let r = 1; r <= 4; r++) {
      const t = r / 5;
      const lx1 = ladX + 3 * s * t;
      const ly1 = ladY - ladH * t;
      drawLine(ctx, lx1, ly1, lx1 + 2.5 * s, ly1 + 1.2 * s, PALETTE.timberDark, 0.85 * s);
    }
  }

  // --- Crisp diegetic progress bar ---
  const barW = Math.min(56, 28 * (1 + (fpScale - 1) * 0.45)) * s;
  const barH = 4.0 * s;
  const barX = sx - barW * 0.5;
  const barY = sy + 14.5 * meanSpan * s;

  // Charcoal recessed frame
  ctx.fillStyle = PALETTE.charcoal;
  ctx.fillRect(barX - 1 * s, barY - 1 * s, barW + 2 * s, barH + 2 * s);
  // Inner track
  ctx.fillStyle = PALETTE.charcoalMid;
  ctx.fillRect(barX, barY, barW, barH);
  // Progress fill (signal green near completion, brass while building)
  const fillW = barW * p;
  if (fillW > 0) {
    ctx.fillStyle = p >= 0.85 ? PALETTE.signalGreen : PALETTE.brass;
    ctx.fillRect(barX, barY, fillW, barH);
  }
  // Subtle border outline
  ctx.strokeStyle = PALETTE.stoneLight;
  ctx.lineWidth = 0.7 * s;
  ctx.strokeRect(barX - 1 * s, barY - 1 * s, barW + 2 * s, barH + 2 * s);

  ctx.restore();
}

// ============================================================================
//  PUBLIC DISPATCHER FOR EARLY-ERA BUILDINGS
// ============================================================================

/**
 * Draw a completed early-era Nation building at tile center `(sx, sy)`.
 * Returns `true` if `buildingId` is one of the 11 early-era buildings and was drawn;
 * returns `false` for unknown / later-era IDs so a dispatcher can hand off to `nationArtModern.js`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} buildingId
 * @param {number} sx
 * @param {number} sy
 * @param {number} [tick=0]
 * @param {object} [opts={}]
 * @returns {boolean}
 */
export function drawEarlyNationBuilding(ctx, buildingId, sx, sy, tick = 0, opts = {}) {
  const artist = BUILDING_ARTISTS[buildingId];
  if (!artist || !ctx) return false;

  const s = resolveScale(opts);
  const [fw, fh] = resolveFootprint(opts, buildingId);
  const safeTick = Number.isFinite(tick) ? tick : 0;

  // Scale superstructure proportionally for multi-tile footprints while keeping [1,1] at 1.0
  const area = fw * fh;
  const fpScale = area > 1 ? 1 + (Math.sqrt(area) - 1) * 0.82 : 1;

  ctx.save();
  drawFootprintPlinth(ctx, sx, sy, fw, fh, s, buildingId);
  artist(ctx, sx, sy, safeTick, s * fpScale);
  ctx.restore();
  return true;
}
