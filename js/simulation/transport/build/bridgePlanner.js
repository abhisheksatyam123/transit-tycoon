/**
 * Pure deterministic auto-leveling bridge planner (Wave 16 Track 16A).
 *
 * Plans a straight cardinal bridge between two land heads, automatically choosing a deck height H that
 * clears every interior tile (water, valley floor, or perpendicular road/rail) by at least 1 level and
 * grading one or both abutments in a single unified shore-safe planTerraform call.
 */
import { MAX_BRIDGE_LENGTH, ERR, objectBlocks } from './trackRules.js';
import { AXIS_BITS } from '../../core/constants.js';
import { inBounds } from '../../world/map.js';
import { getSetting } from '../../core/settings.js';
import { constructionTotal } from '../../company/prices.js';
import { planTerraform, MAX_HEIGHT } from '../../world/cmdTerraform.js';
import { RIVAL_OWNED, tileOwnerId } from '../../core/owner.js';

/**
 * Bridge cost grows with the deck's height above the ground under each span tile (OpenLoco prices a bridge by height
 * too: CreateTrack.cpp:563, heightCost = height * heightCostFactor; here a multiplier on the span tile's bridge price).
 *   extraLevels = max(0, deckHeight - groundHeight(tile) - 1)   (a span over 1-level-deep ground has none)
 *   perTile     = (COSTS[layer] + bridge surcharge) * (1 + extraLevels * BRIDGE_HEIGHT_FACTOR)
 * Clearing cost is not scaled (it depends on the terrain, not the height). A span over ground 1 level below the deck
 * costs exactly the base price; each further level adds 5%.
 */
export const BRIDGE_HEIGHT_FACTOR = 0.05;

/** Cost multiplier for a deck at `deckH` over ground at `groundH` (see BRIDGE_HEIGHT_FACTOR). */
export function bridgeHeightMult(deckH, groundH) {
  return 1 + Math.max(0, deckH - groundH - 1) * BRIDGE_HEIGHT_FACTOR;
}

/** Effective surface height of a tile (water uses waterH ?? height ?? 0; land uses planned or current height). */
function tileEffH(t, plannedH) {
  if (t.terrain === 'water') return t.waterH ?? t.height ?? 0;
  return plannedH !== undefined ? plannedH : (t.height ?? 0);
}

/**
 * Plan a straight bridge with automatic shore-safe abutment grading.
 * Pure (never mutates state).
 *
 * @param {object} state game state (or minimal `{ map }` object)
 * @param {{x:number,y:number}[]} pts straight cardinal tile run (`pts.length >= 3`), heads at `pts[0]` and `pts[n-1]`
 * @param {{layer?:'rail'|'road', bridgeType?:number|string, companyId?:number, maxLen?:number}} [opts]
 * @returns {
 *   {ok:true, height:number, deck:Set<number>, over:Map<number,string>, levels:object[], levelRaw:number, levelCost:number, spanMult:Map<number,number>, jobs:object[], area:{x0:number,y0:number,x1:number,y1:number}, badTiles:object[]}
 *   | {ok:false, error:string, badTiles:object[]}
 * }
 */
export function planSmartBridge(state, pts, opts = {}) {
  const map = state && state.map ? state.map : state;
  const st = state && state.map ? state : { map };
  const layer = opts.layer === 'road' ? 'road' : 'rail';
  const other = layer === 'rail' ? 'road' : 'rail';
  const companyId = opts.companyId !== undefined ? opts.companyId : (st.activeCompanyId ?? null);
  const maxLen = opts.maxLen ?? getSetting(st, 'maxBridgeLength') ?? MAX_BRIDGE_LENGTH;

  if (!Array.isArray(pts) || pts.length < 3) {
    return { ok: false, error: 'Bridge needs at least one tile between the heads', badTiles: [] };
  }
  const n = pts.length;
  for (const p of pts) {
    if (!p || !inBounds(map, p.x, p.y)) {
      return { ok: false, error: ERR.bounds, badTiles: p ? [p] : [] };
    }
  }
  const straight = pts.every((p) => p.x === pts[0].x) || pts.every((p) => p.y === pts[0].y);
  if (!straight) {
    return { ok: false, error: 'Bridges must be straight', badTiles: [] };
  }
  if (n > maxLen) {
    return { ok: false, error: `Bridge too long (max ${maxLen} tiles)`, badTiles: pts.slice(maxLen) };
  }

  const axis = pts[0].x === pts[1].x ? 'y' : 'x';
  const W = map.width;
  const idx = (p) => p.y * W + p.x;
  const tiles = pts.map((p) => map.tiles[idx(p)]);
  const a = tiles[0];
  const b = tiles[n - 1];

  if (a.terrain === 'water' || b.terrain === 'water') {
    const waterHeads = [a, b]
      .map((t, k) => (t.terrain === 'water' ? pts[k ? n - 1 : 0] : null))
      .filter(Boolean);
    return { ok: false, error: 'Bridge heads must be on land', badTiles: waterHeads };
  }

  for (const [k, t] of [[0, a], [n - 1, b]]) {
    if (objectBlocks(t)) return { ok: false, error: ERR.object, badTiles: [pts[k]] };
    if (t.tunnel || t.tunnelPortal || t.playerTunnel) {
      return { ok: false, error: 'Bridge head is blocked by a tunnel', badTiles: [pts[k]] };
    }
    if (t.canal || t.lock || t.aqueduct) {
      return { ok: false, error: 'Bridge head is blocked by a canal or aqueduct', badTiles: [pts[k]] };
    }
    if (t.bridgeDeck !== undefined) {
      return { ok: false, error: 'Bridge head is blocked by another bridge', badTiles: [pts[k]] };
    }
    if (t[layer] && (t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== companyId) {
      return { ok: false, error: RIVAL_OWNED, badTiles: [pts[k]] };
    }
    if (t.building || t[other] || t.overBridge || (t[layer] & ~AXIS_BITS[axis])) {
      return {
        ok: false,
        error: 'Bridge heads need a free tile or straight track on the axis',
        badTiles: [pts[k]],
      };
    }
  }

  for (let k = 1; k < n - 1; k++) {
    const t = tiles[k];
    const bad = [pts[k]];
    if (t.building) return { ok: false, error: 'Bridge is blocked by a building', badTiles: bad };
    if (t[layer]) return { ok: false, error: 'Bridge is blocked by track or road', badTiles: bad };
    if (t.tunnel || t.playerTunnel) return { ok: false, error: 'Bridge is blocked by a tunnel', badTiles: bad };
    if (t.bridgeDeck !== undefined || t.playerBridge) {
      return { ok: false, error: 'Bridge is blocked by another bridge', badTiles: bad };
    }
    if (t.aqueduct || t.lock) {
      return { ok: false, error: 'Bridge is blocked by a canal lock or aqueduct', badTiles: bad };
    }
  }

  const hA = a.height ?? 0;
  const hB = b.height ?? 0;
  let maxInteriorH = -Infinity;
  for (let k = 1; k < n - 1; k++) {
    const gh = tileEffH(tiles[k]);
    if (gh > maxInteriorH) maxInteriorH = gh;
  }
  const minDeckH = maxInteriorH + 1;
  const heightCap = getSetting(st, 'mapHeightLimit') ?? MAX_HEIGHT;

  if (minDeckH > heightCap) {
    const tooHigh = [];
    for (let k = 1; k < n - 1; k++) {
      if (tileEffH(tiles[k]) >= heightCap) tooHigh.push(pts[k]);
    }
    return {
      ok: false,
      error: `Bridge cannot clear terrain above height limit (max ${heightCap})`,
      badTiles: tooHigh.length ? tooHigh : [pts[1]],
    };
  }

  // Ordered candidate deck heights:
  // 1. hOpt = max(hA, hB, minDeckH) (raises lower bank, or both banks if interior is higher)
  // 2. hLow = min(hA, hB) (fallback when raising is blocked)
  // 3. Remaining integer heights in [minDeckH, heightCap] sorted by |H - hA| + |H - hB|
  const candidates = [];
  const seenH = new Set();
  const addCandidate = (h) => {
    if (h >= minDeckH && h <= heightCap && !seenH.has(h)) {
      seenH.add(h);
      candidates.push(h);
    }
  };
  const hOpt = Math.max(hA, hB, minDeckH);
  addCandidate(hOpt);
  const hLow = Math.min(hA, hB);
  addCandidate(hLow);
  const rest = [];
  for (let h = minDeckH; h <= heightCap; h++) {
    if (!seenH.has(h)) rest.push(h);
  }
  rest.sort((x, y) => {
    const dx = Math.abs(x - hA) + Math.abs(x - hB);
    const dy = Math.abs(y - hA) + Math.abs(y - hB);
    return dx !== dy ? dx - dy : x - y;
  });
  for (const h of rest) addCandidate(h);

  const iA = idx(pts[0]);
  const iB = idx(pts[n - 1]);
  let bestError = '';
  let bestBadTiles = [pts[0], pts[n - 1]];

  for (const H of candidates) {
    const headsToGrade = [];
    if (hA !== H) headsToGrade.push(pts[0]);
    if (hB !== H) headsToGrade.push(pts[n - 1]);

    let levels = [];
    let levelRaw = 0;
    let tfJobs = [];

    if (headsToGrade.length > 0) {
      const lv = planTerraform(st, 'level', null, {
        tiles: headsToGrade,
        height: H,
        allowShoreLand: true,
        companyId,
      });
      if (!lv.ok) {
        if (!bestError) {
          bestError = `Cannot level bridge heads to height ${H}: ${lv.error}`;
          bestBadTiles = headsToGrade.slice();
        }
        continue;
      }
      levels = lv.changes;
      levelRaw = lv.raw;
      tfJobs = lv.jobs || [];
    }

    const levelMap = new Map();
    for (const c of levels) levelMap.set(c.i, c.to);
    const hAt = (i) => (levelMap.has(i) ? levelMap.get(i) : map.tiles[i].height);

    if (hAt(iA) !== H || hAt(iB) !== H) {
      if (!bestError) {
        bestError = 'Levelling the bridge heads would disturb the other head';
        bestBadTiles = [pts[0], pts[n - 1]];
      }
      continue;
    }

    const deck = new Set();
    const over = new Map();
    const spanMult = new Map();
    let interiorErr = '';
    let interiorBad = null;

    for (let k = 1; k < n - 1; k++) {
      const t = tiles[k];
      const i = idx(pts[k]);
      const gh = tileEffH(t, hAt(i));
      if (t[other]) {
        if (gh >= H) {
          interiorErr = 'Bridge must clear the road or track below';
          interiorBad = [pts[k]];
          break;
        }
        over.set(i, layer);
      } else if (gh >= H) {
        interiorErr = 'Bridge must run higher than the valley floor';
        interiorBad = [pts[k]];
        break;
      }
      deck.add(i);
      spanMult.set(i, bridgeHeightMult(H, gh));
    }

    if (interiorErr) {
      if (!bestError) {
        bestError = interiorErr;
        bestBadTiles = interiorBad;
      }
      continue;
    }

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
    for (const c of levels) {
      if (c.x < x0) x0 = c.x;
      if (c.y < y0) y0 = c.y;
      if (c.x > x1) x1 = c.x;
      if (c.y > y1) y1 = c.y;
    }

    const levelCost = levelRaw ? constructionTotal(st, levelRaw) : 0;
    return {
      ok: true,
      height: H,
      deck,
      over,
      levels,
      levelRaw,
      levelCost,
      spanMult,
      jobs: tfJobs,
      area: { x0, y0, x1, y1 },
      badTiles: [],
    };
  }

  return {
    ok: false,
    error: bestError || 'Cannot plan bridge across this terrain',
    badTiles: bestBadTiles,
  };
}
