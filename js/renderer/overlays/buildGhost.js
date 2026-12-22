/**
 * Build / upgrade / bulldoze preview ghost (T2). A dry run may return `plan: PlanTile[]` (contract in
 * tasks/2026-12-01-road-hover-ghost/todo.md): the exact tiles a click would change. When the overlay preview
 * carries a plan, this module draws exactly those tiles:
 *  - build / upgrade road tiles: real road art (svg/roadArt.js) at GHOST_ALPHA with a soft light-blue glow;
 *    upgrade tiles get a small up-arrow; one-way tiles get white chevrons;
 *  - remove tiles: red translucent (road art tinted red, other kinds as a red tile);
 *  - island / rail / other tiles: translucent diamonds;
 *  - invalid (ok === false): red wash over the plan tiles, or red diamonds on the cursor tiles when the plan is empty.
 * Without a plan the callers keep the old behaviour (renderer/transport/roadGhost.js drawRoadGhost, plain diamonds).
 *
 * Pure parts (testable without a canvas): planItems, planSummary, ghostLabel.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { drawSloped } from '../terrain/slope.js';
import { makeSprite } from '../sprites/canvas.js';
import { junctionSprite, roadCanvasReady } from '../canvasArt/infrastructure/roadArt.js';
import { OVERLAY } from '../core/palette.js';
import { tileDiamond } from './overlays.js';
import { roadType, roadTypeOf } from '../../config/transport/roadTypes.js';
import { bridgeType } from '../../config/transport/bridges.js';
import { drawRoadGhost, ghostSurface } from '../transport/roadGhost.js';
import { isStraightPath, isLoopPath, ghostRibbonPoints, drawGhostRibbon, ghostFreeEnds, splitGhostPath } from '../transport/ghostRibbon.js';

/** Ghost opacity of the planned road art (the ground under it stays readable). */
export const GHOST_ALPHA = 0.55;
/** Red translucent fill for removed tiles (same family as OVERLAY.invalid). */
const REMOVE_FILL = 'rgba(239,68,68,0.45)';
const REMOVE_STROKE = 'rgba(252,165,165,0.9)';
/** Soft light-blue glow around planned road art. */
const PLAN_GLOW = 'rgba(205,235,255,0.85)';
const PLAN_FILL = 'rgba(147,197,253,0.28)';
const PLAN_STROKE = 'rgba(219,234,254,0.85)';
const ISLAND_FILL = 'rgba(134,239,172,0.32)';
/** Earthworks cut/fill tints for terrain height modifications (embankment fill = warm amber, cut = cool slate-blue). */
const EARTHWORK_FILL_BG = 'rgba(217, 155, 67, 0.34)';
const EARTHWORK_FILL_STROKE = 'rgba(245, 198, 118, 0.92)';
const EARTHWORK_CUT_BG = 'rgba(96, 165, 250, 0.30)';
const EARTHWORK_CUT_STROKE = 'rgba(147, 197, 253, 0.92)';
/** Fallback level-ground tile tint when no signed height delta is available. */
const LEVEL_FILL = EARTHWORK_FILL_BG;
const LEVEL_STROKE = EARTHWORK_FILL_STROKE;
const RAIL_FILL = 'rgba(203,213,225,0.32)';
/** Bridge deck (translucent slab at head height) and its pillars: same family as the real deck (sprites/landBridge.js). */
const DECK_FILL = 'rgba(148,163,184,0.5)';
const DECK_STROKE = 'rgba(226,232,240,0.9)';
const PILLAR_FILL = 'rgba(100,116,139,0.45)';
const PILLAR_STROKE = 'rgba(203,213,225,0.7)';
/** Tunnel outline (dashed, underground) and portal markers. */
const TUNNEL_STROKE = 'rgba(196,181,253,0.9)';
const PORTAL_FILL = 'rgba(167,139,250,0.85)';
/** Strong red for tiles that block the build (preview.badTiles). */
const BAD_FILL = 'rgba(220,38,38,0.55)';
const BAD_STROKE = 'rgba(254,202,202,1)';
const BAD_OUTLINE = 'rgba(239,68,68,0.98)';

/** Noun per remove/build category: [singular, plural]. Roads are uncountable for the summary. */
const NOUN = {
  road: ['road', 'road'],
  track: ['track', 'track'],
  rail: ['track', 'track'],
  house: ['house', 'houses'],
  building: ['building', 'buildings'],
  station: ['station', 'stations'],
  depot: ['depot', 'depots'],
  object: ['object', 'objects'],
  tree: ['tree', 'trees'],
  island: ['island', 'islands'],
  other: ['tile', 'tiles'],
  ground: ['tile', 'tiles'],
};
const VERB = { remove: 'Remove', build: 'Build', upgrade: 'Upgrade', level: 'Level ground' };

/**
 * Normalise plan tiles for drawing. Drops malformed and out-of-bounds entries. For remove tiles on the road layer
 * without a `road` mask, the mask and road type come from the current map tile (when `map` is given).
 * @param {any} plan PlanTile[] (or anything else: returns [])
 * @param {{width:number,height:number,tiles:any[]}} [map]
 * @returns {{x:number,y:number,op:string,layer:string,kind:string|null,mask:number|null,roadType:string|null,lanes:number|undefined,highway:boolean|undefined,oneWay:number,island:boolean,rail:number|undefined,level:'bridge'|'tunnel'|null,deckH:number|undefined}[]}
 */
/**
 * Signed terrain height change (after.height - before.height) for a plan entry, or 0 when terrain height is unchanged.
 * Supports sandboxPlan before/after objects, explicit delta/height fields, or target height compared to the live map tile.
 */
function extractHeightDelta(p, cur) {
  if (p.after && typeof p.after === 'object' && Number.isFinite(p.after.height)) {
    const bh = p.before && typeof p.before === 'object' && Number.isFinite(p.before.height)
      ? p.before.height
      : (cur && Number.isFinite(cur.height) ? cur.height : null);
    if (bh !== null) return p.after.height - bh;
  }
  if (Number.isFinite(p.heightDelta)) return p.heightDelta;
  if (Number.isFinite(p.dh)) return p.dh;
  const afterH = Number.isFinite(p.heightAfter) ? p.heightAfter
    : Number.isFinite(p.newHeight) ? p.newHeight
    : Number.isFinite(p.toHeight) ? p.toHeight
    : Number.isFinite(p.targetHeight) ? p.targetHeight
    : Number.isFinite(p.height) ? p.height
    : null;
  if (afterH !== null) {
    const beforeH = Number.isFinite(p.heightBefore) ? p.heightBefore
      : Number.isFinite(p.oldHeight) ? p.oldHeight
      : Number.isFinite(p.fromHeight) ? p.fromHeight
      : (cur && Number.isFinite(cur.height) ? cur.height : null);
    if (beforeH !== null) return afterH - beforeH;
  }
  if (p.earthworks === 'raise' || p.earthworks === 'fill') return 1;
  if (p.earthworks === 'lower' || p.earthworks === 'cut') return -1;
  return 0;
}

export function planItems(plan, map) {
  if (!Array.isArray(plan)) return [];
  const W = map ? map.width : Infinity, H = map ? map.height : Infinity;
  const out = [];
  for (const p of plan) {
    if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y)) continue;
    if (p.x < 0 || p.y < 0 || p.x >= W || p.y >= H) continue;
    let op = p.op || 'build';
    const layer = p.layer || 'other';
    const cur = map && map.tiles ? map.tiles[p.y * map.width + p.x] : null;
    let mask = Number.isInteger(p.road) ? p.road & 15 : (layer === 'rail' && Number.isInteger(p.rail) ? p.rail & 15 : null);
    let rt = typeof p.roadType === 'string' ? p.roadType : null;
    // demolish plans carry the FINAL road mask: a road tile that keeps some road only loses the link to a removed
    // neighbour ("trim"): it is not removed, so it is neither drawn red nor counted
    if (op === 'remove' && layer === 'road' && mask) op = 'trim';
    if (op === 'remove' && cur) {
      // a removed road tile is drawn as the road it is now (red), not its final (empty) mask
      if (layer === 'road') mask = (cur.road | 0) & 15;
      if (!rt) rt = roadTypeOf(cur);
    }
    if (op === 'trim') continue;
    const heightDelta = extractHeightDelta(p, cur);
    const earthwork = heightDelta > 0 ? 'fill' : heightDelta < 0 ? 'cut' : (op === 'level' ? 'level' : null);
    out.push({
      x: p.x, y: p.y, op, layer, kind: p.kind || null, mask, roadType: rt,
      lanes: Number.isInteger(p.lanes) ? p.lanes : undefined,
      highway: typeof p.highway === 'boolean' ? p.highway : undefined,
      oneWay: p.oneWay | 0, island: !!p.island, rail: p.rail,
      level: p.level === 'bridge' || p.level === 'tunnel' ? p.level : null,
      deckH: Number.isFinite(p.deckH) ? p.deckH : undefined,
      ramp: p.ramp || null,
      roadSurface: typeof p.roadSurface === 'string' ? p.roadSurface : undefined,
      heightDelta,
      earthwork,
    });
  }
  return out;
}

/** Noun category of a plan tile for the summary: road, track (rail layer), or its kind. */
function categoryOf(item) {
  if (item.island) return 'island';
  if (item.layer === 'road') return 'road';
  if (item.layer === 'rail') return item.kind && NOUN[item.kind] ? item.kind : 'track';
  return item.kind || 'other';
}

/**
 * Short summary of a plan for the cursor label, e.g. "Remove: 6 road, 2 house" (plural from NOUN).
 * Groups by op in the order remove, build, upgrade. Empty string for an empty plan.
 * @param {any} plan PlanTile[]
 * @returns {string}
 */
export function planSummary(plan) {
  const items = planItems(plan);
  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.op)) groups.set(it.op, new Map());
    const cats = groups.get(it.op);
    const c = categoryOf(it);
    cats.set(c, (cats.get(c) || 0) + 1);
  }
  const parts = [];
  for (const op of ['remove', 'build', 'upgrade', 'level']) {
    const cats = groups.get(op);
    if (!cats) continue;
    const bits = [];
    for (const [c, n] of cats) {
      const names = NOUN[c] || [c, `${c}s`];
      bits.push(`${n} ${n === 1 ? names[0] : names[1]}`);
    }
    parts.push(`${VERB[op] || op}: ${bits.join(', ')}`);
  }
  return parts.join(' · ');
}

/**
 * Cursor label: summary and cost text joined with a middle dot ("Remove: 6 road · $120"). Either part may be empty.
 * @param {string} summary from planSummary ('' when there is no plan)
 * @param {string} costText already formatted money text ('' to omit)
 * @returns {string}
 */
export function ghostLabel(summary, costText) {
  return [summary, costText].filter(Boolean).join(' · ');
}

/**
 * Bridge type name for the cursor label when the preview carries `bridgeType` (a bridges.js id, from buildLine's
 * result). '' when there is none or the id is unknown.
 * @param {any} pv overlay preview
 * @returns {string}
 */
export function bridgeTypeName(pv) {
  const bt = pv && pv.bridgeType ? bridgeType(pv.bridgeType) : null;
  return bt ? bt.name : '';
}

/** Road type for a plan tile: its own roadType, else the preview's, else street. */
function typeFor(id) {
  return roadType(id) || roadType('street');
}

/**
 * Road art style for junctionSprite from a plan tile (per-tile lanes/highway override the type). The surface is
 * the tile's roadSurface, else the preview's (`fallbackSurface`), so a dirt plan draws earth, not painted asphalt.
 */
function styleFor(item, fallbackId, fallbackSurface) {
  const t = typeFor(item.roadType || fallbackId);
  return {
    paved: !!t.sidewalk, cls: 0,
    hwy: item.highway !== undefined ? item.highway : !!t.highway,
    lanes: item.lanes !== undefined ? item.lanes : t.lanes,
    surface: ghostSurface(item.roadSurface !== undefined ? item.roadSurface : fallbackSurface),
  };
}

/** Screen-space centre (sx, sy) of a tile, lifted to its average corner height. */
function tileCentre(x, y, heights) {
  const c = heights ? heights.tileCorners(x, y) : [0, 0, 0, 0];
  const h = (c[0] + c[1] + c[2] + c[3]) / 4 * HEIGHT_STEP;
  return { sx: (x - y) * HALF_W, sy: (x + y) * HALF_H - h, c };
}

/** Upgrade marker: small white up-arrow above the tile centre (screen space). */
function drawUpArrow(ctx, sx, sy) {
  ctx.beginPath();
  ctx.moveTo(sx, sy - 9);
  ctx.lineTo(sx + 4.5, sy - 3);
  ctx.lineTo(sx + 1.5, sy - 3);
  ctx.lineTo(sx + 1.5, sy + 2);
  ctx.lineTo(sx - 1.5, sy + 2);
  ctx.lineTo(sx - 1.5, sy - 3);
  ctx.lineTo(sx - 4.5, sy - 3);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.7)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** One-way chevron along the tile's primary axis (oneWay 1 = +x / +y direction, 2 = reverse), as renderer/transport/roadGhost.js does. */
function drawChevron(ctx, item, heights, lift = 0) {
  const along = item.mask !== null && (item.mask & 10) !== 0 ? [1, 0] : [0, 1]; // E|W axis or N|S
  const sgn = item.oneWay === 1 ? 1 : -1;
  const dx = along[0] * sgn, dy = along[1] * sgn;
  const { sx, sy: sy0 } = tileCentre(item.x, item.y, heights);
  const sy = sy0 - lift; // bridge decks: chevron on the deck, not on the ground
  const ux = (dx - dy) * HALF_W, uy = (dx + dy) * HALF_H;
  const len = Math.hypot(ux, uy) || 1;
  const fx = ux / len, fy = uy / len;
  const tx = sx + fx * 7, ty = sy + fy * 7;
  const bx = -fx * 4, by = -fy * 4, px = -fy * 3, py = fx * 3;
  ctx.beginPath();
  ctx.moveTo(sx - fx * 7, sy - fy * 7); ctx.lineTo(tx, ty);
  ctx.moveTo(tx + bx + px, ty + by + py); ctx.lineTo(tx, ty); ctx.lineTo(tx + bx - px, ty + by - py);
  ctx.stroke();
}

/** Draw the translucent road art of one plan tile, or nothing when it has no mask / SVG roads are off. */
function drawArt(ctx, item, heights, fallbackId, fallbackSurface) {
  if (item.mask === null || !item.mask || !roadCanvasReady()) return false;
  const sp = junctionSprite(item.mask, styleFor(item, fallbackId, fallbackSurface), makeSprite);
  if (!sp) return false;
  const c = heights ? heights.tileCorners(item.x, item.y) : [0, 0, 0, 0];
  drawSloped(ctx, sp, (item.x - item.y) * HALF_W, (item.x + item.y) * HALF_H, c);
  return true;
}

/** Procedural ghost rail track (sleepers + two parallel steel rails) inside one tile. */
function drawRailGhost(ctx, item, heights, ok, lift = 0, cornersOverride = null) {
  const m = (Number.isInteger(item.mask) ? item.mask : (Number.isInteger(item.rail) ? item.rail : 0)) & 15;
  if (!m) return;
  const c = cornersOverride || (heights ? heights.tileCorners(item.x, item.y) : [0, 0, 0, 0]);
  const sx0 = (item.x - item.y) * HALF_W, sy0 = (item.x + item.y) * HALF_H;
  const hc = (c[0] + c[1] + c[2] + c[3]) / 4;
  const ctr = [sx0, sy0 - hc * HEIGHT_STEP - lift];
  const edge = {
    1: [sx0 + HALF_W * 0.5, sy0 - HALF_H * 0.5 - ((c[0] + c[1]) / 2) * HEIGHT_STEP - lift],
    2: [sx0 + HALF_W * 0.5, sy0 + HALF_H * 0.5 - ((c[1] + c[2]) / 2) * HEIGHT_STEP - lift],
    4: [sx0 - HALF_W * 0.5, sy0 + HALF_H * 0.5 - ((c[2] + c[3]) / 2) * HEIGHT_STEP - lift],
    8: [sx0 - HALF_W * 0.5, sy0 - HALF_H * 0.5 - ((c[3] + c[0]) / 2) * HEIGHT_STEP - lift],
  };
  const active = [1, 2, 4, 8].filter((b) => m & b);
  const tracks = [];
  if (active.length === 2 && m !== 5 && m !== 10) {
    const p0 = edge[active[0]], p2 = edge[active[1]], pts = [];
    const N = 6;
    for (let k = 0; k <= N; k++) {
      const t = k / N, u = 1 - t;
      pts.push([u * u * p0[0] + 2 * u * t * ctr[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * ctr[1] + t * t * p2[1]]);
    }
    tracks.push(pts);
  } else if (active.length === 2) {
    const p0 = edge[active[0]], p1 = edge[active[1]], pts = [];
    const N = 4;
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      pts.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
    }
    tracks.push(pts);
  } else {
    for (const b of active) {
      const p1 = edge[b], pts = [];
      const N = 3;
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        pts.push([ctr[0] + (p1[0] - ctr[0]) * t, ctr[1] + (p1[1] - ctr[1]) * t]);
      }
      tracks.push(pts);
    }
  }
  ctx.save();
  ctx.globalAlpha = Math.min(1, GHOST_ALPHA + 0.25);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const railOff = 2.4;
  const sleeperHalf = 4.2;
  for (const pts of tracks) {
    const norms = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      return [-dy / len, dx / len];
    });
    // sleepers
    ctx.strokeStyle = ok ? 'rgba(120,85,55,0.9)' : 'rgba(252,165,165,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 1; i < pts.length; i += (pts.length > 5 ? 2 : 1)) {
      if (i === pts.length - 1 && pts.length > 3) continue;
      const [px, py] = pts[i], [nx, ny] = norms[i];
      ctx.moveTo(px - nx * sleeperHalf, py - ny * sleeperHalf);
      ctx.lineTo(px + nx * sleeperHalf, py + ny * sleeperHalf);
    }
    ctx.stroke();
    // two parallel steel rails
    ctx.strokeStyle = ok ? 'rgba(226,232,240,0.95)' : 'rgba(254,202,202,0.95)';
    ctx.lineWidth = 1.3;
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const rx = pts[i][0] + norms[i][0] * railOff * sgn;
        const ry = pts[i][1] + norms[i][1] * railOff * sgn;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Edge strokes of the rectangle outline (perimeter tiles only), in the tile-diamond geometry of overlays.js. */
function drawRectOutline(ctx, map, heights, rect, range) {
  const x0 = Math.max(rect.x0, 0), y0 = Math.max(rect.y0, 0);
  const x1 = Math.min(rect.x1, map.width - 1), y1 = Math.min(rect.y1, map.height - 1);
  if (x0 > x1 || y0 > y1) return;
  const pt = (x, y, k) => {
    const c = heights ? heights.tileCorners(x, y) : [0, 0, 0, 0];
    const sx = (x - y) * HALF_W, fy = (x + y) * HALF_H;
    if (k === 0) return { x: sx, y: fy - HALF_H - c[0] * HEIGHT_STEP };
    if (k === 1) return { x: sx + HALF_W, y: fy - c[1] * HEIGHT_STEP };
    if (k === 2) return { x: sx, y: fy + HALF_H - c[2] * HEIGHT_STEP };
    return { x: sx - HALF_W, y: fy - c[3] * HEIGHT_STEP };
  };
  const edge = (a, b) => {
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle = REMOVE_STROKE;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.85;
  const inR = (x) => !range || (x >= range.x0 - 2 && x <= range.x1 + 2);
  for (let x = x0; x <= x1; x++) {
    if (!inR(x)) continue;
    edge(pt(x, y0, 0), pt(x, y0, 1)); // north edge: top -> right corner of the tile
    edge(pt(x, y1, 2), pt(x, y1, 3)); // south edge: bottom -> left
  }
  for (let y = y0; y <= y1; y++) {
    if (range && (y < range.y0 - 2 || y > range.y1 + 2)) continue;
    edge(pt(x1, y, 1), pt(x1, y, 2)); // east edge: right -> bottom
    edge(pt(x0, y, 3), pt(x0, y, 0)); // west edge: left -> top
  }
  ctx.restore();
}

/** Ground height of a tile for the bridge drawing: heights.centerH when available, else the tile's own height. */
function groundH(map, heights, x, y) {
  if (heights && heights.centerH) return heights.centerH(x, y);
  const t = map.tiles[y * map.width + x];
  return t ? t.height : 0;
}

/** Water tile (a bridge deck over water carries no bridge flag: the terrain says it is a deck). */
const isWaterTile = (map, x, y) => {
  const t = map.tiles[y * map.width + x];
  return !!t && t.terrain === 'water';
};

/**
 * Bridge item: a plan tile the build turns into bridge (level 'bridge' from buildPreview, or a road/rail tile
 * laid on water, which is how buildLine's water bridges are planned). Removals are never bridges.
 * @returns {boolean}
 */
export function isBridgeItem(it, map) {
  if (!it || it.op === 'remove') return false;
  if (it.level === 'bridge') return true;
  return !!map && (it.layer === 'road' || it.layer === 'rail') && isWaterTile(map, it.x, it.y);
}

/**
 * Deck height (integer tile level) of every bridge item, keyed 'x,y'. A land bridge carries its own deckH
 * (buildPreview: the deck height). Otherwise the deck of a connected run of bridge items is the height of its
 * land tiles: the run itself, plus the land plan tiles next to a water tile of the run (the heads of a water bridge).
 * @param {ReturnType<typeof planItems>} items
 * @param {{width:number,height:number,tiles:any[]}} map
 * @returns {Map<string, number>}
 */
export function bridgeDeckLevels(items, map) {
  const out = new Map();
  const key = (x, y) => `${x},${y}`;
  const byKey = new Map(items.map((it) => [key(it.x, it.y), it]));
  const bridge = new Set(items.filter((it) => isBridgeItem(it, map)).map((it) => key(it.x, it.y)));
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const seen = new Set();
  for (const start of bridge) {
    if (seen.has(start)) continue;
    // connected component of bridge items (4-adjacent)
    const comp = [], stack = [start];
    seen.add(start);
    while (stack.length) {
      const k = stack.pop();
      comp.push(k);
      const [x, y] = k.split(',').map(Number);
      for (const [dx, dy] of dirs) {
        const nk = key(x + dx, y + dy);
        if (bridge.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
      }
    }
    let level = -Infinity;
    for (const k of comp) {
      const [x, y] = k.split(',').map(Number);
      const it = byKey.get(k);
      if (it.deckH !== undefined) level = Math.max(level, it.deckH);
      else if (!isWaterTile(map, x, y)) level = Math.max(level, map.tiles[y * map.width + x].height + (it.heightDelta || 0));
      else {
        // water deck: the heads are the land plan tiles next to it
        for (const [dx, dy] of dirs) {
          const n = byKey.get(key(x + dx, y + dy));
          if (n && !bridge.has(key(n.x, n.y)) && !isWaterTile(map, n.x, n.y)) {
            level = Math.max(level, map.tiles[n.y * map.width + n.x].height + (n.heightDelta || 0));
          }
        }
      }
    }
    if (!Number.isFinite(level)) level = 0;
    for (const k of comp) out.set(k, level);
  }
  return out;
}

/** Average corner height (tile units) of a tile: the lift tileCentre applies. */
function avgCorner(x, y, heights) {
  const c = heights ? heights.tileCorners(x, y) : [0, 0, 0, 0];
  return (c[0] + c[1] + c[2] + c[3]) / 4;
}

/**
 * Translucent bridge deck of one plan tile at head height h: pillars down to the ground (or water), the deck
 * slab (same diamond as sprites/landBridge.js) and the road art on the deck. Mirrors the real deck's geometry.
 */
function drawBridgeDeck(ctx, map, heights, it, h, pv, ok) {
  const { x, y } = it;
  const sx = (x - y) * HALF_W, sy0 = (x + y) * HALF_H;
  const c = it.ramp
    ? (it.ramp.dir === 0 ? [it.ramp.toH, it.ramp.toH, it.ramp.fromH, it.ramp.fromH]
      : it.ramp.dir === 1 ? [it.ramp.fromH, it.ramp.toH, it.ramp.toH, it.ramp.fromH]
      : it.ramp.dir === 2 ? [it.ramp.fromH, it.ramp.fromH, it.ramp.toH, it.ramp.toH]
      : [it.ramp.toH, it.ramp.fromH, it.ramp.fromH, it.ramp.toH])
    : [h, h, h, h];
  const avgH = (c[0] + c[1] + c[2] + c[3]) / 4;
  const deckSy = sy0 - avgH * HEIGHT_STEP;
  const groundY = sy0 - groundH(map, heights, x, y) * HEIGHT_STEP;
  ctx.save();
  ctx.globalAlpha = GHOST_ALPHA;
  // pillars: two, as the real deck (omitted on sloped ramp tiles)
  // same geometry as sprites/landBridge.js (pillars always drawn, at least 2px long)
  if (!it.ramp) {
    const pY0 = deckSy + 2, pY1 = Math.max(pY0 + 2, groundY + 4);
    ctx.fillStyle = PILLAR_FILL; ctx.strokeStyle = PILLAR_STROKE; ctx.lineWidth = 1;
    for (const px of [sx - 10, sx + 10]) {
      ctx.fillRect(px - 2, pY0, 4, pY1 - pY0);
      ctx.strokeRect(px - 2, pY0, 4, pY1 - pY0);
    }
  }
  // deck slab (flat at head height or sloped along ramp corners)
  ctx.beginPath();
  ctx.moveTo(sx, sy0 - HALF_H - c[0] * HEIGHT_STEP);
  ctx.lineTo(sx + HALF_W, sy0 - c[1] * HEIGHT_STEP);
  ctx.lineTo(sx, sy0 + HALF_H - c[2] * HEIGHT_STEP);
  ctx.lineTo(sx - HALF_W, sy0 - c[3] * HEIGHT_STEP);
  ctx.closePath();
  ctx.fillStyle = ok ? DECK_FILL : REMOVE_FILL;
  ctx.fill();
  ctx.strokeStyle = ok ? DECK_STROKE : REMOVE_STROKE;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  // road art on the deck (flat at h or sloped on ramp)
  if (it.layer === 'road' && it.mask && roadCanvasReady()) {
    const style = { ...styleFor(it, pv.roadType, pv.roadSurface), bridge: isWaterTile(map, x, y) };
    const sp = junctionSprite(it.mask, style, makeSprite);
    if (sp) {
      ctx.save();
      ctx.globalAlpha = GHOST_ALPHA;
      ctx.shadowColor = PLAN_GLOW; ctx.shadowBlur = 4;
      drawSloped(ctx, sp, sx, sy0, c);
      ctx.restore();
    }
    if (it.oneWay) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2;
      drawChevron(ctx, it, heights, (avgH - avgCorner(x, y, heights)) * HEIGHT_STEP);
      ctx.restore();
    }
  } else if (it.layer === 'rail' && (it.mask || it.rail)) {
    drawRailGhost(ctx, it, heights, ok, 0, c);
  }
}

/**
 * Tunnel plan tiles: a dashed outline of the underground path on the ground, with a portal marker (post and ring)
 * at both ends. Drawn after the other plan tiles, no road art (the road is underground).
 * @param {ReturnType<typeof planItems>} tunnels tunnel items of the plan (level 'tunnel')
 */
function drawTunnelGhost(ctx, map, heights, tunnels, ok) {
  if (tunnels.length === 0) return;
  const order = [...tunnels].sort((a, b) => (a.x + a.y) - (b.x + b.y));
  const stroke = ok ? TUNNEL_STROKE : 'rgba(252,165,165,0.9)';
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = stroke; ctx.lineWidth = 1.5;
  for (const it of order) tileDiamond(ctx, map, it.x, it.y, null, stroke, 2);
  ctx.beginPath();
  order.forEach((it, k) => {
    const { sx, sy } = tileCentre(it.x, it.y, heights);
    if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  // Translucent isometric arch silhouettes at both tunnel portals
  const first = order[0];
  const last = order[order.length - 1];
  const alongX = Math.abs(last.x - first.x) >= Math.abs(last.y - first.y);
  const ends = first === last ? [first] : [first, last];
  for (const it of ends) {
    const { sx, sy } = tileCentre(it.x, it.y, heights);
    const aw = 8;
    const ah = 10;
    const dx = alongX ? aw * 0.85 : -aw * 0.85;
    const dy = aw * 0.42;
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(sx - dx, sy - dy);
    ctx.lineTo(sx - dx, sy - dy - ah * 0.55);
    ctx.quadraticCurveTo(sx, sy - ah * 1.45, sx + dx, sy + dy - ah * 0.55);
    ctx.lineTo(sx + dx, sy + dy);
    ctx.closePath();
    ctx.fillStyle = ok ? 'rgba(30, 27, 75, 0.55)' : 'rgba(127, 29, 29, 0.55)';
    ctx.fill();
    ctx.strokeStyle = ok ? PORTAL_FILL : 'rgba(248,113,113,0.9)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }
}

/** Strong red diamond with a small x on each preview.badTiles tile (the tiles that block the build). */
function drawBadTiles(ctx, map, heights, pv, range) {
  if (pv.ok !== false || !Array.isArray(pv.badTiles)) return 0;
  let n = 0;
  for (const b of pv.badTiles) {
    if (!b || !Number.isInteger(b.x) || !Number.isInteger(b.y)) continue;
    if (b.x < 0 || b.y < 0 || b.x >= map.width || b.y >= map.height) continue;
    if (range && (b.x < range.x0 - 2 || b.x > range.x1 + 2 || b.y < range.y0 - 2 || b.y > range.y1 + 2)) continue;
    n++;
    tileDiamond(ctx, map, b.x, b.y, BAD_FILL, BAD_STROKE, 1);
    ctx.save();
    ctx.lineWidth = 2;
    tileDiamond(ctx, map, b.x, b.y, null, BAD_OUTLINE, 0);
    ctx.restore();
    const { sx, sy } = tileCentre(b.x, b.y, heights);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx - 3.5, sy - 3.5); ctx.lineTo(sx + 3.5, sy + 3.5);
    ctx.moveTo(sx + 3.5, sy - 3.5); ctx.lineTo(sx - 3.5, sy + 3.5);
    ctx.stroke();
    ctx.restore();
  }
  return n;
}

/**
 * Draw the plan of a preview. Returns the number of plan tiles drawn (0 for an empty or fully out-of-range plan).
 * @param {CanvasRenderingContext2D} ctx world-space context (camera transform active)
 * @param {any} map
 * @param {any} heights Heights instance or null
 * @param {{plan:any[], ok?:boolean, roadType?:string, rect?:{x0:number,y0:number,x1:number,y1:number}}} pv
 * @param {{x0:number,y0:number,x1:number,y1:number}} [range] visible tile range (culls plan tiles outside it)
 * @returns {number}
 */
export function drawPlanGhost(ctx, map, heights, pv, range) {
  const ok = pv.ok !== false;
  const items = planItems(pv.plan, map);
  const deckLv = bridgeDeckLevels(items, map);
  const tunnels = [];
  let drawn = 0;
  const visible = (it) => !range || (it.x >= range.x0 - 2 && it.x <= range.x1 + 2 && it.y >= range.y0 - 2 && it.y <= range.y1 + 2);
  // diagonal / curve / circle drag: the road body is one smooth ribbon (smoothed like the built road) instead of
  // per-tile junction sprites (zig-zag staircase). Straight drags and special items keep the per-tile art.
  const ribbonTiles = new Set();
  const path = pv.path;
  const pathConnected = Array.isArray(path) && path.length >= 3 && !isStraightPath(path)
    && path.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y))
    && path.every((p, idx) => idx === 0 || Math.abs(p.x - path[idx - 1].x) + Math.abs(p.y - path[idx - 1].y) === 1);
  if (pathConnected && ok && items.every((it) => it.op !== 'remove' && !isBridgeItem(it, map) && it.level !== 'tunnel')) {
    const lanes = typeFor(pv.roadType).lanes | 0 || 2;
    const baseEnds = ghostFreeEnds(map, path);
    const segs = splitGhostPath(path, map);
    const loop = segs.length === 1 && isLoopPath(path);
    for (const seg of segs) {
      if (seg.path.length < 3 || isStraightPath(seg.path)) continue;
      const segEnds = {
        start: !seg.junctionStart && baseEnds.start,
        end: !seg.junctionEnd && baseEnds.end,
      };
      for (let k = 0; k < seg.path.length; k++) {
        if (k === 0 && seg.junctionStart) continue;
        if (k === seg.path.length - 1 && seg.junctionEnd) continue;
        ribbonTiles.add(`${seg.path[k].x},${seg.path[k].y}`);
      }
      // level-ground builds (levelRoad.js) draw the ribbon at the levelled height, as it will be built
      drawGhostRibbon(ctx, heights, ghostRibbonPoints(seg.path, loop, lanes, segEnds, pv.shapeGeom || null), { lanes, loop, ok, alpha: GHOST_ALPHA, glow: PLAN_GLOW, surface: ghostSurface(pv.roadSurface), flatH: Number.isInteger(pv.levelH) ? pv.levelH : null });
      drawn += seg.path.length;
    }
  }
  // Pass 1: Earthworks cut/fill tints on ground tiles so roads, rails, and elevated bridge decks render cleanly above them.
  for (const it of items) {
    if (!visible(it) || it.op === 'remove') continue;
    if (!it.earthwork && it.op !== 'level') continue;
    let dh = it.heightDelta || 0;
    if (dh === 0 && Number.isInteger(pv.levelH) && map && map.tiles) {
      const cur = map.tiles[it.y * map.width + it.x];
      if (cur && Number.isFinite(cur.height)) dh = pv.levelH - cur.height;
    }
    const fill = dh < 0 ? EARTHWORK_CUT_BG : (dh > 0 ? EARTHWORK_FILL_BG : LEVEL_FILL);
    const stroke = dh < 0 ? EARTHWORK_CUT_STROKE : (dh > 0 ? EARTHWORK_FILL_STROKE : LEVEL_STROKE);
    tileDiamond(ctx, map, it.x, it.y, fill, stroke, 1);
    if (dh !== 0) {
      const { sx, sy } = tileCentre(it.x, it.y, heights);
      ctx.save();
      ctx.beginPath();
      if (dh > 0) {
        // Crisp amber up micro-chevron (▲)
        ctx.moveTo(sx, sy - 5);
        ctx.lineTo(sx + 4.5, sy + 2.5);
        ctx.lineTo(sx - 4.5, sy + 2.5);
      } else {
        // Crisp sky-blue down micro-chevron (▼)
        ctx.moveTo(sx, sy + 5);
        ctx.lineTo(sx + 4.5, sy - 2.5);
        ctx.lineTo(sx - 4.5, sy - 2.5);
      }
      ctx.closePath();
      ctx.fillStyle = dh > 0 ? '#f59e0b' : '#38bdf8';
      ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,0.78)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }
  }
  // Pass 2: Ground-level items (roads, rails, removals, upgrades, islands); defer bridges and tunnels to upper passes.
  const bridges = [];
  for (const it of items) {
    if (!visible(it)) continue;
    drawn++;
    if (it.level === 'tunnel' && it.op !== 'remove') { tunnels.push(it); continue; }
    if (isBridgeItem(it, map)) { bridges.push(it); continue; }
    if (it.op === 'remove') {
      // removal: road art tinted red, anything else as a red tile
      ctx.save();
      ctx.globalAlpha = GHOST_ALPHA;
      if (it.layer === 'road') drawArt(ctx, it, heights, pv.roadType, pv.roadSurface);
      ctx.restore();
      tileDiamond(ctx, map, it.x, it.y, REMOVE_FILL, REMOVE_STROKE, 0);
      continue;
    }
    if (it.layer === 'road' && it.mask) {
      ctx.save();
      ctx.globalAlpha = GHOST_ALPHA;
      ctx.shadowColor = PLAN_GLOW;
      ctx.shadowBlur = 4;
      if (!ribbonTiles.has(`${it.x},${it.y}`)) drawArt(ctx, it, heights, pv.roadType, pv.roadSurface);
      ctx.restore();
      if (it.oneWay && it.mask !== null) {
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2;
        drawChevron(ctx, it, heights);
        ctx.restore();
      }
    }
    if (it.island) tileDiamond(ctx, map, it.x, it.y, ISLAND_FILL, PLAN_STROKE, 1);
    else if (it.layer === 'rail') {
      if (!it.earthwork) tileDiamond(ctx, map, it.x, it.y, RAIL_FILL, PLAN_STROKE, 1);
      if (it.mask || it.rail) drawRailGhost(ctx, it, heights, ok);
    }
    else if (it.op === 'level' || it.earthwork) { /* earthwork cut/fill tint already rendered in Pass 1 */ }
    else if (!(it.layer === 'road' && it.mask)) tileDiamond(ctx, map, it.x, it.y, PLAN_FILL, PLAN_STROKE, 1);
    if (it.op === 'upgrade') {
      const { sx, sy } = tileCentre(it.x, it.y, heights);
      drawUpArrow(ctx, sx, sy);
    }
    if (!ok && it.op !== 'remove' && !ribbonTiles.has(`${it.x},${it.y}`)) tileDiamond(ctx, map, it.x, it.y, OVERLAY.invalid, null, 0);
  }
  // Pass 3: Elevated bridge decks in isometric painter's order (always cleanly above earthwork tints).
  if (bridges.length) {
    bridges.sort((a, b) => (a.x + a.y) - (b.x + b.y));
    for (const it of bridges) {
      const h = deckLv.get(`${it.x},${it.y}`) ?? (it.deckH ?? (map.tiles[it.y * map.width + it.x].height + (it.heightDelta || 0)));
      drawBridgeDeck(ctx, map, heights, it, h, pv, ok);
    }
  }
  drawTunnelGhost(ctx, map, heights, tunnels, ok);
  if (pv.rect) drawRectOutline(ctx, map, heights, pv.rect, range);
  return drawn;
}

/**
 * Preview dispatch for the renderer. A plan wins (exact tiles); otherwise the road drag ghost (renderer/transport/roadGhost.js,
 * guessed masks) when the preview has a road type. Returns true when the ghost replaced the tile diamonds.
 * An invalid plan preview with no drawable tiles shows red diamonds on the cursor tiles.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} map
 * @param {any} heights
 * @param {any} pv overlay.preview
 * @param {{x0:number,y0:number,x1:number,y1:number}} [range]
 * @returns {boolean}
 */
export function drawPreviewGhost(ctx, map, heights, pv, range) {
  if (!pv) return false;
  const planArr = Array.isArray(pv.plan) ? pv.plan : (Array.isArray(pv.changes) ? pv.changes : null);
  if (planArr) {
    const planPv = planArr === pv.plan ? pv : { ...pv, plan: planArr };
    const drawn = drawPlanGhost(ctx, map, heights, planPv, range);
    const bad = new Set(Array.isArray(pv.badTiles) ? pv.badTiles.map((b) => `${b && b.x},${b && b.y}`) : []);
    if (!drawn && pv.ok === false && Array.isArray(pv.tiles)) {
      // empty plan (a failed dry run): the cursor tiles in light red, the blocking tiles below in strong red
      for (const t of pv.tiles) if (!bad.has(`${t.x},${t.y}`)) tileDiamond(ctx, map, t.x, t.y, OVERLAY.invalid, OVERLAY.invalidStroke, 1);
    }
    drawBadTiles(ctx, map, heights, pv, range);
    return true;
  }
  if (pv.ok === false && Array.isArray(pv.badTiles) && pv.badTiles.length > 0) {
    const bad = new Set(pv.badTiles.map((b) => `${b && b.x},${b && b.y}`));
    if (Array.isArray(pv.tiles)) {
      for (const t of pv.tiles) if (!bad.has(`${t.x},${t.y}`)) tileDiamond(ctx, map, t.x, t.y, OVERLAY.invalid, OVERLAY.invalidStroke, 1);
    }
    drawBadTiles(ctx, map, heights, pv, range);
    return true;
  }
  if (pv.roadType) return drawRoadGhost(ctx, map, heights, pv);
  return false;
}
