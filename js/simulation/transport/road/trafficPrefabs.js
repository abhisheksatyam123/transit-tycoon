/**
 * Multi-size roundabouts (2x2 / 3x3 / 5x5), 5x5 spiral (turbo) roundabouts,
 * and highway interchanges (cloverleaf & trumpet).
 * Pure, deterministic simulation module — no DOM, no Math.random, no UI/renderer imports.
 */
import { DIRS, OPPOSITE } from '../../core/constants.js';
import { inBounds } from '../../world/map.js';
import { ERR, objectBlocks } from '../build/trackRules.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { getSetting, infiniteMoney } from '../../core/settings.js';
import { TECH_BY_ID } from '../../../config/progression/techTree.js';
import { isTechDrivenAges, isTechUnlocked } from '../../progression/techTree.js';
import { campaignRefusal, campaignGoodsBill } from '../../progression/campaignCharge.js';
import { payGoods } from '../../company/campaignEconomy.js';

const ROUNDABOUT_COSTS = {
  2: 600,
  3: 1200,
  5: 2800,
};

const SPIRAL_ROUNDABOUT_COST = 3400;
const ROUNDABOUT_UPGRADE_DISCOUNT = 0.75;

const CLOVERLEAF_COST = 6400;
const TRUMPET_COST = 4200;

const VALID_STEM_DIRS = ['N', 'E', 'S', 'W'];

/** Check tech gate for road prefabs when `techTreeGating` or `techDrivenAges` is enabled. */
function techGateError(state, techId) {
  if (!getSetting(state, 'techTreeGating') && !isTechDrivenAges(state)) return null;
  if (isTechUnlocked(state, techId)) return null;
  const tech = TECH_BY_ID[techId];
  return `Requires ${tech ? tech.name : techId} research`;
}

/** Connect two orthogonally adjacent road tiles bidirectionally. */
function linkRoad(map, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = DIRS.find((q) => q.dx === dx && q.dy === dy);
  if (!d) return;
  const a = map.tiles[y0 * map.width + x0];
  const b = map.tiles[y1 * map.width + x1];
  a.road |= d.bit;
  b.road |= OPPOSITE[d.bit];
}

/** Validate that a single tile can host a road prefab footprint. */
function tileBlockedError(tile, label) {
  if (!tile) return ERR.bounds;
  if (tile.terrain === 'water') return `Cannot build ${label} on water`;
  if (tile.building) return `${label} footprint is blocked by a building`;
  if (tile.rail) return `${label} footprint is blocked by rail`;
  if (objectBlocks(tile)) return ERR.object;
  return null;
}

/** Validate a rectangular region [x0..x1] x [y0..y1]. */
function validateRect(map, x0, y0, x1, y1, label) {
  if (!inBounds(map, x0, y0) || !inBounds(map, x1, y1)) return ERR.bounds;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const err = tileBlockedError(map.tiles[y * map.width + x], label);
      if (err) return err;
    }
  }
  return null;
}

/** Check whether any tile in [x0..x1] x [y0..y1] already belongs to a roundabout. */
function hasExistingRoundabout(map, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tiles[y * map.width + x];
      if (!t) continue;
      if (
        t.roundabout === 1 ||
        t.roundaboutIsland === 1 ||
        t.trafficControl === 'roundabout' ||
        t.spiralRoundabout === 1
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Clear stale interior road/roundabout/trafficControl/signalConfig/turnRules metadata inside a footprint. */
function clearFootprint(map, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tiles[y * map.width + x];
      if (!t) continue;
      t.road = 0;
      delete t.highway;
      delete t.roadHighway;
      delete t.roadLanes;
      delete t.roundabout;
      delete t.roundaboutIsland;
      delete t.spiralRoundabout;
      delete t.spiralDir;
      delete t.trafficControl;
      delete t.signalConfig;
      delete t.turnRules;
      delete t.oneWay;
      delete t.avenue;
    }
  }
}

/** Re-link any external road tiles outside [x0..x1] x [y0..y1] that already point into perimeter ring tiles. */
function preserveExternalPerimeterLinks(map, ring, x0, y0, x1, y1) {
  for (const [rx, ry] of ring) {
    for (const d of DIRS) {
      const ox = rx + d.dx;
      const oy = ry + d.dy;
      if (ox >= x0 && ox <= x1 && oy >= y0 && oy <= y1) continue;
      if (!inBounds(map, ox, oy)) continue;
      const ext = map.tiles[oy * map.width + ox];
      if (ext && ext.road && (ext.road & OPPOSITE[d.bit])) {
        linkRoad(map, rx, ry, ox, oy);
      }
    }
  }
}

/** Check whether `company` can afford `cost`. */
function canAfford(state, company, cost) {
  if (infiniteMoney(state)) return true;
  if (!company) return false;
  const balance = typeof company.money === 'number' ? company.money : (company.cash || 0);
  return balance >= cost;
}

/** Charge `company` for construction using the repo's `spend(company, type, amount)`. */
function chargeCompany(state, company, cost) {
  if (!cost || infiniteMoney(state)) return;
  if (typeof company.money === 'number' && company.ledger && company.ledger.current) {
    spend(company, 'construction', cost);
  } else if (typeof company.money === 'number') {
    company.money -= cost;
  } else if (typeof company.cash === 'number') {
    company.cash -= cost;
  }
}

/** Prepare a tile for road/highway placement (clears forest/rock/field). */
function prepareRoadTile(
  map,
  x,
  y,
  {
    highway = false,
    roadLanes = null,
    roundabout = false,
    spiralRoundabout = false,
    spiralDir = null,
    oneWay = 0,
    trafficControl = null,
    owner = 'company',
  } = {},
) {
  const t = map.tiles[y * map.width + x];
  if (t.terrain === 'forest' || t.terrain === 'rock') t.terrain = 'grass';
  if (t.field !== undefined) delete t.field;
  if (t.roundaboutIsland) delete t.roundaboutIsland;
  if (highway) t.highway = 1;
  if (roadLanes != null) t.roadLanes = roadLanes;
  if (roundabout) t.roundabout = 1;
  if (spiralRoundabout) t.spiralRoundabout = 1;
  if (spiralDir) t.spiralDir = spiralDir;
  if (oneWay) t.oneWay = oneWay;
  if (trafficControl) t.trafficControl = trafficControl;
  t.owner = owner;
  return t;
}

/** Stitch a prefab perimeter tile (rx, ry) to an adjacent external road tile (ox, oy) if present. */
function stitchIfRoad(map, rx, ry, ox, oy) {
  if (inBounds(map, ox, oy) && map.tiles[oy * map.width + ox].road) {
    linkRoad(map, rx, ry, ox, oy);
    return true;
  }
  return false;
}

/** Collect all coordinates in a rectangle [x0..x1] x [y0..y1]. */
function rectCoords(x0, y0, x1, y1) {
  const out = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) out.push({ x, y });
  }
  return out;
}

/**
 * Build or upgrade a multi-size roundabout in place:
 *  - `size = 2`: 2x2 mini roundabout with top-left at `(cx, cy)` (`[cx..cx+1] x [cy..cy+1]`)
 *  - `size = 3`: 3x3 standard roundabout centered at `(cx, cy)` with 1x1 central island
 *  - `size = 5`: 5x5 grand 4-lane highway roundabout centered at `(cx, cy)` with 3x3 central island
 *                and cardinal approach stubs at `±3` when in bounds and clear
 *
 * Supports stamping directly over an existing 4-way road junction or upgrading a smaller roundabout
 * in place (clearing stale interior road/control/signal/turn-rule metadata while preserving external
 * perimeter connections and stitching cardinal approaches). Applies a 25% discount when upgrading
 * an existing roundabout.
 *
 * @param {object} state
 * @param {object} company
 * @param {number} cx
 * @param {number} cy
 * @param {2|3|5} [size=3]
 * @returns {{ok:true,size:number,cost:number,cx:number,cy:number,upgraded:boolean,tiles:{x:number,y:number}[]}|{ok:false,error:string}}
 */
export function buildRoundaboutSized(state, company, cx, cy, size = 3) {
  const map = state && state.map;
  if (!map) return { ok: false, error: 'Invalid state' };
  if (!(size in ROUNDABOUT_COSTS)) {
    return { ok: false, error: `Unsupported roundabout size: ${size} (expected 2, 3, or 5)` };
  }
  // the prefab tiles carry no roadSurface, i.e. asphalt; the larger ones are expressway rings
  const locked = size === 2 ? campaignRefusal(state, 'surface', 'asphalt') : campaignRefusal(state, 'road', 'highway');
  if (locked) return { ok: false, error: locked, reason: locked };
  const bill = campaignGoodsBill(state, size === 2 ? 4 : size === 3 ? 8 : 20, state.activeCompanyId ?? null);
  if (!bill.ok) return bill;
  const comp = company || state.company;
  const baseCost = constructionTotal(state, ROUNDABOUT_COSTS[size]);

  if (size === 2) {
    const x0 = cx, y0 = cy, x1 = cx + 1, y1 = cy + 1;
    const err = validateRect(map, x0, y0, x1, y1, 'roundabout');
    if (err) return { ok: false, error: err };
    const upgraded = hasExistingRoundabout(map, x0, y0, x1, y1);
    const cost = upgraded ? Math.round(baseCost * ROUNDABOUT_UPGRADE_DISCOUNT) : baseCost;
    if (!canAfford(state, comp, cost)) return { ok: false, error: ERR.money };

    chargeCompany(state, comp, cost);
    if (bill.goods) payGoods(state, bill.goods);
    clearFootprint(map, x0, y0, x1, y1);

    const ring = [
      [cx, cy],
      [cx + 1, cy],
      [cx + 1, cy + 1],
      [cx, cy + 1],
    ];
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i];
      const [nx, ny] = ring[(i + 1) % ring.length];
      prepareRoadTile(map, x, y, { roundabout: true, trafficControl: 'roundabout' });
      linkRoad(map, x, y, nx, ny);
    }
    // Stitch external adjacent roads around the 2x2 perimeter
    const stitches = [
      [cx, cy, cx, cy - 1], [cx + 1, cy, cx + 1, cy - 1],
      [cx + 1, cy, cx + 2, cy], [cx + 1, cy + 1, cx + 2, cy + 1],
      [cx, cy + 1, cx, cy + 2], [cx + 1, cy + 1, cx + 1, cy + 2],
      [cx, cy, cx - 1, cy], [cx, cy + 1, cx - 1, cy + 1],
    ];
    for (const [rx, ry, ox, oy] of stitches) stitchIfRoad(map, rx, ry, ox, oy);
    return { ok: true, size: 2, cost, cx, cy, upgraded, ...(bill.goods ? { goodsPaid: bill.goods } : {}), tiles: rectCoords(x0, y0, x1, y1) };
  }

  if (size === 3) {
    const x0 = cx - 1, y0 = cy - 1, x1 = cx + 1, y1 = cy + 1;
    const err = validateRect(map, x0, y0, x1, y1, 'roundabout');
    if (err) return { ok: false, error: err };
    const upgraded = hasExistingRoundabout(map, x0, y0, x1, y1);
    const cost = upgraded ? Math.round(baseCost * ROUNDABOUT_UPGRADE_DISCOUNT) : baseCost;
    if (!canAfford(state, comp, cost)) return { ok: false, error: ERR.money };

    chargeCompany(state, comp, cost);
    if (bill.goods) payGoods(state, bill.goods);
    clearFootprint(map, x0, y0, x1, y1);

    const center = map.tiles[cy * map.width + cx];
    center.road = 0;
    center.roundaboutIsland = 1;
    center.terrain = 'grass';

    const ring = [
      [cx - 1, cy - 1], [cx, cy - 1], [cx + 1, cy - 1],
      [cx + 1, cy], [cx + 1, cy + 1], [cx, cy + 1],
      [cx - 1, cy + 1], [cx - 1, cy],
    ];
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i];
      const [nx, ny] = ring[(i + 1) % ring.length];
      prepareRoadTile(map, x, y, { highway: true, roundabout: true, trafficControl: 'roundabout' });
      linkRoad(map, x, y, nx, ny);
    }
    preserveExternalPerimeterLinks(map, ring, x0, y0, x1, y1);
    const approaches = [
      [cx, cy - 1, cx, cy - 2],
      [cx + 1, cy, cx + 2, cy],
      [cx, cy + 1, cx, cy + 2],
      [cx - 1, cy, cx - 2, cy],
    ];
    for (const [rx, ry, ox, oy] of approaches) stitchIfRoad(map, rx, ry, ox, oy);
    return { ok: true, size: 3, cost, cx, cy, upgraded, ...(bill.goods ? { goodsPaid: bill.goods } : {}), tiles: rectCoords(x0, y0, x1, y1) };
  }

  // size === 5: 5x5 grand 4-lane highway roundabout with 3x3 landscaped center & cardinal approach stubs
  const techErr = techGateError(state, 'urban_planning');
  if (techErr) return { ok: false, error: techErr };
  const x0 = cx - 2, y0 = cy - 2, x1 = cx + 2, y1 = cy + 2;
  const err = validateRect(map, x0, y0, x1, y1, 'roundabout');
  if (err) return { ok: false, error: err };
  const upgraded = hasExistingRoundabout(map, x0, y0, x1, y1);
  const cost = upgraded ? Math.round(baseCost * ROUNDABOUT_UPGRADE_DISCOUNT) : baseCost;
  if (!canAfford(state, comp, cost)) return { ok: false, error: ERR.money };

  chargeCompany(state, comp, cost);
    if (bill.goods) payGoods(state, bill.goods);
  clearFootprint(map, x0, y0, x1, y1);

  // Inner 3x3 landscaped island
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = map.tiles[(cy + dy) * map.width + (cx + dx)];
      t.road = 0;
      t.roundaboutIsland = 1;
      t.terrain = 'grass';
    }
  }

  // Outer 16-tile 4-lane highway ring (clockwise)
  const ring = [
    [cx - 2, cy - 2], [cx - 1, cy - 2], [cx, cy - 2], [cx + 1, cy - 2], [cx + 2, cy - 2],
    [cx + 2, cy - 1], [cx + 2, cy], [cx + 2, cy + 1], [cx + 2, cy + 2],
    [cx + 1, cy + 2], [cx, cy + 2], [cx - 1, cy + 2], [cx - 2, cy + 2],
    [cx - 2, cy + 1], [cx - 2, cy], [cx - 2, cy - 1],
  ];
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i];
    const [nx, ny] = ring[(i + 1) % ring.length];
    prepareRoadTile(map, x, y, { highway: true, roundabout: true, trafficControl: 'roundabout' });
    linkRoad(map, x, y, nx, ny);
  }
  preserveExternalPerimeterLinks(map, ring, x0, y0, x1, y1);

  const affected = rectCoords(x0, y0, x1, y1);

  // Cardinal 4-lane highway approach stubs at ±3 (built when in bounds & unobstructed, stitched to ±4)
  const stubs = [
    [cx, cy - 2, cx, cy - 3, cx, cy - 4],
    [cx + 2, cy, cx + 3, cy, cx + 4, cy],
    [cx, cy + 2, cx, cy + 3, cx, cy + 4],
    [cx - 2, cy, cx - 3, cy, cx - 4, cy],
  ];
  for (const [rx, ry, sx, sy, ox, oy] of stubs) {
    if (!inBounds(map, sx, sy)) continue;
    const stTile = map.tiles[sy * map.width + sx];
    if (!tileBlockedError(stTile, 'roundabout')) {
      prepareRoadTile(map, sx, sy, { highway: true });
      linkRoad(map, rx, ry, sx, sy);
      affected.push({ x: sx, y: sy });
      stitchIfRoad(map, sx, sy, ox, oy);
    } else if (stTile.road) {
      linkRoad(map, rx, ry, sx, sy);
    }
  }

  return { ok: true, size: 5, cost, cx, cy, upgraded, ...(bill.goods ? { goodsPaid: bill.goods } : {}), tiles: affected };
}

/**
 * Build a 5x5 multi-lane spiral (turbo) roundabout centered at `(cx, cy)`.
 * Features a 3x3 landscaped central island, a 16-tile 4-lane highway outer ring with
 * clockwise directional guidance (`spiralDir` on all ring tiles and `oneWay` on straight
 * ring segments), and 4 cardinal 4-lane approach stubs at `±3` stitched to `±4`.
 * Supports in-place upgrade over existing roundabouts with a 25% discount.
 *
 * @param {object} state
 * @param {object} company
 * @param {number} cx
 * @param {number} cy
 * @returns {{ok:true,kind:'spiral_roundabout',size:5,cost:number,cx:number,cy:number,upgraded:boolean,tiles:{x:number,y:number}[]}|{ok:false,error:string}}
 */
export function buildSpiralRoundabout(state, company, cx, cy) {
  const map = state && state.map;
  if (!map) return { ok: false, error: 'Invalid state' };

  const x0 = cx - 2, y0 = cy - 2, x1 = cx + 2, y1 = cy + 2;
  const err = validateRect(map, x0, y0, x1, y1, 'spiral roundabout');
  if (err) return { ok: false, error: err };

  const locked = campaignRefusal(state, 'road', 'highway');
  if (locked) return { ok: false, error: locked, reason: locked };
  const bill = campaignGoodsBill(state, 20, state.activeCompanyId ?? null);
  if (!bill.ok) return bill;
  const comp = company || state.company;
  const upgraded = hasExistingRoundabout(map, x0, y0, x1, y1);
  const baseCost = constructionTotal(state, SPIRAL_ROUNDABOUT_COST);
  const cost = upgraded ? Math.round(baseCost * ROUNDABOUT_UPGRADE_DISCOUNT) : baseCost;
  if (!canAfford(state, comp, cost)) return { ok: false, error: ERR.money };

  chargeCompany(state, comp, cost);
  if (bill.goods) payGoods(state, bill.goods);
  clearFootprint(map, x0, y0, x1, y1);

  // Inner 3x3 landscaped central island
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = map.tiles[(cy + dy) * map.width + (cx + dx)];
      t.road = 0;
      t.roundaboutIsland = 1;
      t.terrain = 'grass';
    }
  }

  // Outer 16-tile 4-lane highway spiral ring (clockwise): [x, y, spiralDir, oneWay]
  // oneWay is set on the 8 pure straight ring segments (1 = +x/+y, 2 = -x/-y) so pathfinding
  // enforces clockwise circulation while corners and cardinal entry/exit junctions stay navigable.
  const ring = [
    [cx - 2, cy - 2, 'E', 0],
    [cx - 1, cy - 2, 'E', 1],
    [cx,     cy - 2, 'E', 0],
    [cx + 1, cy - 2, 'E', 1],
    [cx + 2, cy - 2, 'S', 0],
    [cx + 2, cy - 1, 'S', 1],
    [cx + 2, cy,     'S', 0],
    [cx + 2, cy + 1, 'S', 1],
    [cx + 2, cy + 2, 'W', 0],
    [cx + 1, cy + 2, 'W', 2],
    [cx,     cy + 2, 'W', 0],
    [cx - 1, cy + 2, 'W', 2],
    [cx - 2, cy + 2, 'N', 0],
    [cx - 2, cy + 1, 'N', 2],
    [cx - 2, cy,     'N', 0],
    [cx - 2, cy - 1, 'N', 2],
  ];
  for (let i = 0; i < ring.length; i++) {
    const [x, y, spiralDir, oneWay] = ring[i];
    const [nx, ny] = ring[(i + 1) % ring.length];
    prepareRoadTile(map, x, y, {
      highway: true,
      roadLanes: 4,
      roundabout: true,
      spiralRoundabout: true,
      spiralDir,
      oneWay,
      trafficControl: 'roundabout',
    });
    linkRoad(map, x, y, nx, ny);
  }

  const affected = rectCoords(x0, y0, x1, y1);

  // Cardinal 4-lane highway approach stubs at ±3 stitched to ±4
  const stubs = [
    [cx, cy - 2, cx, cy - 3, cx, cy - 4],
    [cx + 2, cy, cx + 3, cy, cx + 4, cy],
    [cx, cy + 2, cx, cy + 3, cx, cy + 4],
    [cx - 2, cy, cx - 3, cy, cx - 4, cy],
  ];
  for (const [rx, ry, sx, sy, ox, oy] of stubs) {
    if (!inBounds(map, sx, sy)) continue;
    const stTile = map.tiles[sy * map.width + sx];
    if (!tileBlockedError(stTile, 'spiral roundabout')) {
      prepareRoadTile(map, sx, sy, { highway: true, roadLanes: 4 });
      linkRoad(map, rx, ry, sx, sy);
      affected.push({ x: sx, y: sy });
      stitchIfRoad(map, sx, sy, ox, oy);
    } else if (stTile.road) {
      linkRoad(map, rx, ry, sx, sy);
    }
  }

  return { ok: true, kind: 'spiral_roundabout', size: 5, cost, cx, cy, upgraded, ...(bill.goods ? { goodsPaid: bill.goods } : {}), tiles: affected };
}

/**
 * Build a 7x7 cloverleaf highway interchange centered at `(cx, cy)`.
 * Creates 4-lane N-S and E-W highway axes plus 4 quadrant loop ramps connecting
 * the two axes off the central grade-separated crossing.
 *
 * @param {object} state
 * @param {object} company
 * @param {number} cx
 * @param {number} cy
 * @returns {{ok:true,kind:'cloverleaf',cost:number,cx:number,cy:number,tiles:{x:number,y:number}[]}|{ok:false,error:string}}
 */
export function buildCloverleafInterchange(state, company, cx, cy) {
  const map = state && state.map;
  if (!map) return { ok: false, error: 'Invalid state' };
  const techErr = techGateError(state, 'smart_traffic_control');
  if (techErr) return { ok: false, error: techErr };
  const err = validateRect(map, cx - 3, cy - 3, cx + 3, cy + 3, 'cloverleaf interchange');
  if (err) return { ok: false, error: err };

  const locked = campaignRefusal(state, 'road', 'highway');
  if (locked) return { ok: false, error: locked, reason: locked };
  const bill = campaignGoodsBill(state, 25, state.activeCompanyId ?? null);
  if (!bill.ok) return bill;
  const comp = company || state.company;
  const cost = constructionTotal(state, CLOVERLEAF_COST);
  if (!canAfford(state, comp, cost)) return { ok: false, error: ERR.money };

  chargeCompany(state, comp, cost);
  if (bill.goods) payGoods(state, bill.goods);

  // 4-lane N-S and E-W highway axes (7 tiles each)
  for (let d = -3; d <= 3; d++) {
    prepareRoadTile(map, cx, cy + d, { highway: true });
    prepareRoadTile(map, cx + d, cy, { highway: true });
  }
  for (let d = -3; d < 3; d++) {
    linkRoad(map, cx, cy + d, cx, cy + d + 1);
    linkRoad(map, cx + d, cy, cx + d + 1, cy);
  }

  // 4 quadrant loop ramps: each connects N-S axis at (0, sy*2) to E-W axis at (sx*2, 0)
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p1 = [cx + sx, cy + sy * 2];
    const p2 = [cx + sx * 2, cy + sy * 2];
    const p3 = [cx + sx * 2, cy + sy];
    prepareRoadTile(map, p1[0], p1[1], { highway: true });
    prepareRoadTile(map, p2[0], p2[1], { highway: true });
    prepareRoadTile(map, p3[0], p3[1], { highway: true });

    linkRoad(map, cx, cy + sy * 2, p1[0], p1[1]);
    linkRoad(map, p1[0], p1[1], p2[0], p2[1]);
    linkRoad(map, p2[0], p2[1], p3[0], p3[1]);
    linkRoad(map, p3[0], p3[1], cx + sx * 2, cy);
  }

  // Mark central grade-separated crossing
  map.tiles[cy * map.width + cx].interchange = 'cloverleaf';

  // Stitch outer cardinal approaches to existing adjacent roads
  const approaches = [
    [cx, cy - 3, cx, cy - 4],
    [cx + 3, cy, cx + 4, cy],
    [cx, cy + 3, cx, cy + 4],
    [cx - 3, cy, cx - 4, cy],
  ];
  for (const [rx, ry, ox, oy] of approaches) stitchIfRoad(map, rx, ry, ox, oy);

  return { ok: true, kind: 'cloverleaf', cost, cx, cy, ...(bill.goods ? { goodsPaid: bill.goods } : {}), tiles: rectCoords(cx - 3, cy - 3, cx + 3, cy + 3) };
}

/** Rotate local offset (dx, dy) from canonical stemDir='S' into the requested stem direction. */
function rotateOffset(dx, dy, stemDir) {
  if (stemDir === 'S') return [dx, dy];
  if (stemDir === 'W') return [-dy, dx];
  if (stemDir === 'N') return [-dx, -dy];
  // 'E'
  return [dy, -dx];
}

/**
 * Build a 5x5 trumpet T-junction highway interchange centered at `(cx, cy)`.
 * Includes a 5-tile through-highway, a perpendicular stem exiting in `stemDir` ('N'|'E'|'S'|'W'),
 * a curved trumpet loop ramp on the far side of the mainline, and a directional slip ramp.
 *
 * @param {object} state
 * @param {object} company
 * @param {number} cx
 * @param {number} cy
 * @param {'N'|'E'|'S'|'W'} [stemDir='S']
 * @returns {{ok:true,kind:'trumpet',stemDir:string,cost:number,cx:number,cy:number,tiles:{x:number,y:number}[]}|{ok:false,error:string}}
 */
export function buildTrumpetInterchange(state, company, cx, cy, stemDir = 'S') {
  const map = state && state.map;
  if (!map) return { ok: false, error: 'Invalid state' };
  if (!VALID_STEM_DIRS.includes(stemDir)) {
    return { ok: false, error: `Invalid trumpet stemDir: ${stemDir} (expected N, E, S, or W)` };
  }
  const err = validateRect(map, cx - 2, cy - 2, cx + 2, cy + 2, 'trumpet interchange');
  if (err) return { ok: false, error: err };

  const locked = campaignRefusal(state, 'road', 'highway');
  if (locked) return { ok: false, error: locked, reason: locked };
  const bill = campaignGoodsBill(state, 14, state.activeCompanyId ?? null);
  if (!bill.ok) return bill;
  const comp = company || state.company;
  const cost = constructionTotal(state, TRUMPET_COST);
  if (!canAfford(state, comp, cost)) return { ok: false, error: ERR.money };

  chargeCompany(state, comp, cost);
  if (bill.goods) payGoods(state, bill.goods);

  const toWorld = (dx, dy) => {
    const [rx, ry] = rotateOffset(dx, dy, stemDir);
    return [cx + rx, cy + ry];
  };

  const buildChain = (pts) => {
    for (let i = 0; i < pts.length; i++) {
      const [wx, wy] = toWorld(pts[i][0], pts[i][1]);
      prepareRoadTile(map, wx, wy, { highway: true });
      if (i > 0) {
        const [px, py] = toWorld(pts[i - 1][0], pts[i - 1][1]);
        linkRoad(map, px, py, wx, wy);
      }
    }
  };

  // Canonical (stemDir = 'S'):
  // 1) Through-highway (E-W)
  buildChain([[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0]]);
  // 2) Stem exiting South
  buildChain([[0, 0], [0, 1], [0, 2]]);
  // 3) Curved trumpet loop ramp on the north-east side
  buildChain([[0, 0], [0, -1], [0, -2], [1, -2], [2, -2], [2, -1], [2, 0]]);
  // 4) Direct directional slip ramp (west-to-south)
  buildChain([[-2, 0], [-2, 1], [-1, 1], [0, 1]]);

  map.tiles[cy * map.width + cx].interchange = 'trumpet';

  // Stitch the 3 T-ends (west mainline, east mainline, south stem) to adjacent external roads
  const stitchPairs = [
    [[-2, 0], [-3, 0]],
    [[2, 0], [3, 0]],
    [[0, 2], [0, 3]],
  ];
  for (const [inner, outer] of stitchPairs) {
    const [rx, ry] = toWorld(inner[0], inner[1]);
    const [ox, oy] = toWorld(outer[0], outer[1]);
    stitchIfRoad(map, rx, ry, ox, oy);
  }

  return { ok: true, kind: 'trumpet', stemDir, cost, cx, cy, ...(bill.goods ? { goodsPaid: bill.goods } : {}), tiles: rectCoords(cx - 2, cy - 2, cx + 2, cy + 2) };
}
