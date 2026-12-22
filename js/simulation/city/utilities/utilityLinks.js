/**
 * Wave 20 Track C1 — Physical utility conduits (power lines, water pipes, heating pipes)
 * and deterministic auto-derived visual link graphs.
 * Pure and deterministic (zero DOM, zero Math.random, zero UI/renderer imports).
 *
 * `state.utilityLinks` (`{ nextId: 1, links: [] }`) is strictly lazy and is NEVER initialized
 * unless `placeUtilityLink` commits a real link (not on dryRun or read-only queries), preserving
 * byte-identical Classic Mode world hashes.
 */
import { spend } from '../../company/economy.js';
import { ERR, coordsOk, checkMoney } from '../../transport/build/trackRules.js';
import { companyById, ownerMismatch, RIVAL_OWNED } from '../../core/owner.js';

/** Supported physical utility corridor kinds. */
export const UTILITY_LINK_KINDS = Object.freeze(['power_line', 'water_pipe', 'heating_pipe']);

const KIND_SET = new Set(UTILITY_LINK_KINDS);

/** Construction cost per tile for each utility corridor kind. */
export const UTILITY_LINK_COSTS = Object.freeze({
  power_line: 120,
  water_pipe: 140,
  heating_pipe: 180,
});

/** Default Manhattan link ranges used by `deriveAutoUtilityLinks` when a node has no explicit range. */
const DEFAULT_LINK_RANGE = Object.freeze({
  power_line: 16,
  water_pipe: 16,
  heating_pipe: 24,
});

function resolveState(ctx) {
  return ctx && ctx.state ? ctx.state : ctx;
}

/** Orthogonal L-path (horizontal then vertical) from (x0, y0) to (x1, y1). */
export function buildOrthogonalPath(x0, y0, x1, y1) {
  const out = [];
  const sx = Math.sign(x1 - x0);
  const sy = Math.sign(y1 - y0);
  let x = x0;
  out.push({ x, y: y0 });
  while (x !== x1) {
    x += sx;
    out.push({ x, y: y0 });
  }
  let y = y0;
  while (y !== y1) {
    y += sy;
    out.push({ x: x1, y });
  }
  return out;
}

function tileKey(x, y) {
  return `${x},${y}`;
}

function findRoot(parent, i) {
  let root = i;
  while (parent[root] !== root) root = parent[root];
  while (parent[i] !== root) {
    const next = parent[i];
    parent[i] = root;
    i = next;
  }
  return root;
}

function unionSets(parent, rank, a, b) {
  const ra = findRoot(parent, a);
  const rb = findRoot(parent, b);
  if (ra === rb) return false;
  if (rank[ra] < rank[rb]) parent[ra] = rb;
  else if (rank[ra] > rank[rb]) parent[rb] = ra;
  else {
    parent[rb] = ra;
    rank[ra]++;
  }
  return true;
}

function nodeFootprintTiles(node) {
  if (!node) return [];
  if (Array.isArray(node.tiles) && node.tiles.length > 0) return node.tiles;
  if (node.b && Array.isArray(node.b.tiles) && node.b.tiles.length > 0) return node.b.tiles;
  const x = typeof node.x === 'number'
    ? node.x
    : (typeof node.originX === 'number' ? node.originX : (typeof node.b?.originX === 'number' ? node.b.originX : null));
  const y = typeof node.y === 'number'
    ? node.y
    : (typeof node.originY === 'number' ? node.originY : (typeof node.b?.originY === 'number' ? node.b.originY : null));
  if (x === null || y === null) return [];
  const w = Math.max(1, Math.round(Number(node.w || node.b?.w || node.spec?.w || 1)));
  const h = Math.max(1, Math.round(Number(node.h || node.b?.h || node.spec?.h || 1)));
  if (w === 1 && h === 1) return [{ x, y }];
  const tiles = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      tiles.push({ x: x + dx, y: y + dy });
    }
  }
  return tiles;
}

function minFootprintManhattan(tilesA, tilesB) {
  let best = Infinity;
  for (let i = 0; i < tilesA.length; i++) {
    const a = tilesA[i];
    for (let j = 0; j < tilesB.length; j++) {
      const b = tilesB[j];
      const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      if (d < best) best = d;
    }
  }
  return best;
}

function linkRangeForNode(node, kind, fallbackRange) {
  const spec = node && node.spec;
  const b = node && node.b;
  if (kind === 'power_line') {
    const r = node?.powerLinkRange ?? b?.powerLinkRange ?? spec?.powerLinkRange ?? node?.linkRange;
    if (Number.isFinite(r) && r >= 0) return r;
  } else if (kind === 'water_pipe') {
    const r = node?.waterLinkRange ?? b?.waterLinkRange ?? spec?.waterLinkRange ?? node?.linkRange;
    if (Number.isFinite(r) && r >= 0) return r;
  } else if (kind === 'heating_pipe') {
    const r = node?.heatingLinkRange ?? b?.heatingLinkRange ?? spec?.heatingLinkRange ?? node?.linkRange;
    if (Number.isFinite(r) && r >= 0) return r;
  } else {
    const r = node?.linkRange ?? b?.linkRange ?? spec?.linkRange;
    if (Number.isFinite(r) && r >= 0) return r;
  }
  if (Number.isFinite(fallbackRange) && fallbackRange >= 0) return fallbackRange;
  return DEFAULT_LINK_RANGE[kind] ?? 16;
}

function nodeIdOf(node, fallbackIndex) {
  if (node && typeof node.id === 'number' && Number.isFinite(node.id)) return node.id;
  if (node && node.b && typeof node.b.id === 'number' && Number.isFinite(node.b.id)) return node.b.id;
  return fallbackIndex;
}

/**
 * Place an orthogonal L-path utility corridor link of `kind` from `(x0, y0)` to `(x1, y1)`.
 * Lazily initializes `state.utilityLinks = { nextId: 1, links: [] }` ONLY on commit.
 *
 * @param {object} ctx command context `{ state }` or bare `state`
 * @param {'power_line'|'water_pipe'|'heating_pipe'} kind
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {{dryRun?:boolean}} [opts={}]
 * @returns {{ok:true,id?:number,kind:string,cost:number,tiles:number,link?:object}|{ok:false,error:string}}
 */
export function placeUtilityLink(ctx, kind, x0, y0, x1, y1, opts = {}) {
  const state = resolveState(ctx);
  if (!state) return { ok: false, error: 'Missing state' };
  if (!KIND_SET.has(kind)) return { ok: false, error: `Unknown utility link kind: ${kind}` };
  if (!Number.isInteger(x0) || !Number.isInteger(y0) || !Number.isInteger(x1) || !Number.isInteger(y1)) {
    return { ok: false, error: ERR.bounds };
  }
  if (state.map && !coordsOk(state.map, x0, y0, x1, y1)) {
    return { ok: false, error: ERR.bounds };
  }
  if (x0 === x1 && y0 === y1) {
    return { ok: false, error: 'Utility link must span at least 2 tiles' };
  }

  const existingLinks = state.utilityLinks && Array.isArray(state.utilityLinks.links)
    ? state.utilityLinks.links
    : null;
  if (existingLinks) {
    for (let i = 0; i < existingLinks.length; i++) {
      const l = existingLinks[i];
      if (!l || l.kind !== kind) continue;
      const sameFwd = l.x0 === x0 && l.y0 === y0 && l.x1 === x1 && l.y1 === y1;
      const sameRev = l.x0 === x1 && l.y0 === y1 && l.x1 === x0 && l.y1 === y0;
      if (sameFwd || sameRev) {
        return { ok: false, error: 'Duplicate utility link corridor' };
      }
    }
  }

  const owner = (opts && opts.owner !== undefined)
    ? (opts.owner ?? null)
    : (state.activeCompanyId != null ? state.activeCompanyId : null);
  const company = companyById(state, owner) || state.company;

  const path = buildOrthogonalPath(x0, y0, x1, y1);
  const perTile = UTILITY_LINK_COSTS[kind] || 120;
  const cost = path.length * perTile;

  if (company && !state.editor) {
    const moneyErr = checkMoney(state, cost, company);
    if (moneyErr) return moneyErr;
  }

  if (opts && opts.dryRun) {
    return { ok: true, kind, cost, tiles: path.length };
  }

  if (!state.utilityLinks || typeof state.utilityLinks !== 'object') {
    state.utilityLinks = { nextId: 1, links: [] };
  }
  if (!Array.isArray(state.utilityLinks.links)) state.utilityLinks.links = [];
  if (typeof state.utilityLinks.nextId !== 'number' || !Number.isFinite(state.utilityLinks.nextId)) {
    state.utilityLinks.nextId = 1;
  }

  const id = state.utilityLinks.nextId++;
  const link = {
    id,
    kind,
    ownerId: owner,
    x0,
    y0,
    x1,
    y1,
    tiles: path,
  };
  state.utilityLinks.links.push(link);

  const charge = state.editor ? 0 : cost;
  if (charge > 0 && company) {
    if (company.ledger && company.ledger.current) {
      spend(company, 'construction', charge);
    } else if (typeof company.money === 'number') {
      company.money -= charge;
    }
  }

  return { ok: true, id, kind, cost, tiles: path.length, link };
}

/**
 * Remove all utility links (optionally filtered by `kind`) that pass through tile `(x, y)`.
 * Never creates `state.utilityLinks` if absent.
 *
 * @param {object} ctx command context `{ state }` or bare `state`
 * @param {number} x
 * @param {number} y
 * @param {'power_line'|'water_pipe'|'heating_pipe'|null} [kind=null]
 * @param {{dryRun?:boolean}} [opts={}]
 * @returns {{ok:boolean,removed:number,cost:number,error?:string}}
 */
export function removeUtilityLink(ctx, x, y, kind = null, opts = {}) {
  const state = resolveState(ctx);
  if (!state || !state.utilityLinks || !Array.isArray(state.utilityLinks.links)) {
    return { ok: false, removed: 0, cost: 0, error: 'No utility link at tile' };
  }
  if (kind != null && !KIND_SET.has(kind)) {
    return { ok: false, removed: 0, cost: 0, error: `Unknown utility link kind: ${kind}` };
  }

  const owner = (opts && opts.owner !== undefined)
    ? (opts.owner ?? null)
    : (state.activeCompanyId != null ? state.activeCompanyId : null);

  const links = state.utilityLinks.links;
  let removed = 0;
  let rivalBlocked = false;
  const kept = [];
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (!link) continue;
    const kindMatch = kind == null || link.kind === kind;
    let hits = false;
    if (kindMatch && Array.isArray(link.tiles)) {
      for (let t = 0; t < link.tiles.length; t++) {
        if (link.tiles[t] && link.tiles[t].x === x && link.tiles[t].y === y) {
          hits = true;
          break;
        }
      }
    }
    if (hits) {
      if (ownerMismatch(link, { owner })) {
        rivalBlocked = true;
        kept.push(link);
      } else {
        removed++;
      }
    } else {
      kept.push(link);
    }
  }

  if (removed === 0) {
    return {
      ok: false,
      removed: 0,
      cost: 0,
      error: rivalBlocked ? RIVAL_OWNED : 'No utility link at tile',
    };
  }
  if (opts && opts.dryRun) {
    return { ok: true, removed, cost: 0 };
  }
  state.utilityLinks.links = kept;
  return { ok: true, removed, cost: 0 };
}

/**
 * Determine which utility nodes are connected via physical corridor links of `kind`
 * (or direct footprint adjacency `d <= 2`).
 * Pure & read-only — never mutates `state` or creates `state.utilityLinks`.
 *
 * @param {object} state game state
 * @param {'power_line'|'water_pipe'|'heating_pipe'} kind
 * @param {Array<object>} nodes nodes in deterministic order
 * @returns {{
 *   parent: number[],
 *   components: number[][],
 *   componentOfNode: number[],
 *   pairs: Array<[number, number]>,
 * }}
 */
export function nodesConnectedByCorridor(state, kind, nodes) {
  const n = Array.isArray(nodes) ? nodes.length : 0;
  if (n === 0) {
    return { parent: [], components: [], componentOfNode: [], pairs: [] };
  }

  const parent = new Array(n);
  const rank = new Array(n);
  const footprints = new Array(n);
  for (let i = 0; i < n; i++) {
    parent[i] = i;
    rank[i] = 0;
    footprints[i] = nodeFootprintTiles(nodes[i]);
  }

  // 1. Direct footprint adjacency (minimum tile-to-tile Manhattan distance <= 2)
  for (let i = 0; i < n; i++) {
    if (footprints[i].length === 0) continue;
    for (let j = i + 1; j < n; j++) {
      if (footprints[j].length === 0) continue;
      if (minFootprintManhattan(footprints[i], footprints[j]) <= 2) {
        unionSets(parent, rank, i, j);
      }
    }
  }

  // 2. Build corridor tile set for `kind` and connected components of orthogonal corridor tiles
  const links = state && state.utilityLinks && Array.isArray(state.utilityLinks.links)
    ? state.utilityLinks.links
    : [];
  const tileIndexByKey = new Map();
  const tileCoords = [];
  for (let li = 0; li < links.length; li++) {
    const link = links[li];
    if (!link || link.kind !== kind || !Array.isArray(link.tiles)) continue;
    for (let ti = 0; ti < link.tiles.length; ti++) {
      const pt = link.tiles[ti];
      if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number') continue;
      const key = tileKey(pt.x, pt.y);
      if (!tileIndexByKey.has(key)) {
        tileIndexByKey.set(key, tileCoords.length);
        tileCoords.push({ x: pt.x, y: pt.y });
      }
    }
  }

  if (tileCoords.length > 0) {
    const tParent = new Array(tileCoords.length);
    const tRank = new Array(tileCoords.length);
    for (let i = 0; i < tileCoords.length; i++) {
      tParent[i] = i;
      tRank[i] = 0;
    }
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < tileCoords.length; i++) {
      const { x, y } = tileCoords[i];
      for (let d = 0; d < 4; d++) {
        const nb = tileIndexByKey.get(tileKey(x + dirs[d][0], y + dirs[d][1]));
        if (nb !== undefined) unionSets(tParent, tRank, i, nb);
      }
    }

    // Map each corridor tile-component root to the first node touching it (footprint + 1-tile orthogonal apron)
    const firstNodeByTileRoot = new Map();
    const apronOffsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let ni = 0; ni < n; ni++) {
      const fp = footprints[ni];
      for (let fi = 0; fi < fp.length; fi++) {
        const { x, y } = fp[fi];
        for (let ai = 0; ai < 5; ai++) {
          const idx = tileIndexByKey.get(tileKey(x + apronOffsets[ai][0], y + apronOffsets[ai][1]));
          if (idx === undefined) continue;
          const tRoot = findRoot(tParent, idx);
          if (!firstNodeByTileRoot.has(tRoot)) {
            firstNodeByTileRoot.set(tRoot, ni);
          } else {
            unionSets(parent, rank, firstNodeByTileRoot.get(tRoot), ni);
          }
        }
      }
    }
  }

  // Normalize roots and build deterministic components sorted by smallest node (id, order, index)
  const byRoot = new Map();
  for (let i = 0; i < n; i++) {
    const r = findRoot(parent, i);
    parent[i] = r;
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r).push(i);
  }

  const components = [...byRoot.values()].sort((a, b) => {
    const na = nodes[a[0]];
    const nb = nodes[b[0]];
    const ida = nodeIdOf(na, a[0]);
    const idb = nodeIdOf(nb, b[0]);
    const oa = typeof na?.order === 'number' ? na.order : a[0];
    const ob = typeof nb?.order === 'number' ? nb.order : b[0];
    return (ida - idb) || (oa - ob) || (a[0] - b[0]);
  });

  const componentOfNode = new Array(n).fill(-1);
  const pairs = [];
  for (let ci = 0; ci < components.length; ci++) {
    const comp = components[ci];
    for (let k = 0; k < comp.length; k++) {
      componentOfNode[comp[k]] = ci;
      for (let m = k + 1; m < comp.length; m++) {
        pairs.push([comp[k], comp[m]]);
      }
    }
  }
  pairs.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));

  return { parent, components, componentOfNode, pairs };
}

/**
 * Pure read-only deterministic Kruskal-MST edges among Manhattan-linked nodes (`d <= linkRange`).
 * Edges are tie-broken by `(dist, minId, maxId)`.
 *
 * @param {object} state game state (unused for mutation; kept for uniform API)
 * @param {'power_line'|'water_pipe'|'heating_pipe'} kind
 * @param {Array<object>} nodes
 * @param {number} [defaultRange]
 * @returns {Array<{from:object,to:object,fromId:number,toId:number,x0:number,y0:number,x1:number,y1:number,dist:number,kind:string}>}
 */
export function deriveAutoUtilityLinks(state, kind, nodes, defaultRange) {
  if (!Array.isArray(nodes) || nodes.length < 2) return [];
  const n = nodes.length;
  const candidates = [];

  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    if (!a || typeof a.x !== 'number' || typeof a.y !== 'number') continue;
    const ra = linkRangeForNode(a, kind, defaultRange);
    const idA = nodeIdOf(a, i);
    for (let j = i + 1; j < n; j++) {
      const b = nodes[j];
      if (!b || typeof b.x !== 'number' || typeof b.y !== 'number') continue;
      const rb = linkRangeForNode(b, kind, defaultRange);
      const dist = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      if (dist > Math.min(ra, rb)) continue;
      const idB = nodeIdOf(b, j);
      candidates.push({
        i,
        j,
        a,
        b,
        idA,
        idB,
        dist,
        minId: Math.min(idA, idB),
        maxId: Math.max(idA, idB),
      });
    }
  }

  candidates.sort((e1, e2) =>
    (e1.dist - e2.dist) ||
    (e1.minId - e2.minId) ||
    (e1.maxId - e2.maxId) ||
    (e1.i - e2.i) ||
    (e1.j - e2.j));

  const parent = new Array(n);
  const rank = new Array(n);
  for (let i = 0; i < n; i++) {
    parent[i] = i;
    rank[i] = 0;
  }

  const edges = [];
  for (let k = 0; k < candidates.length; k++) {
    const e = candidates[k];
    if (!unionSets(parent, rank, e.i, e.j)) continue;
    edges.push({
      from: e.a,
      to: e.b,
      fromId: e.idA,
      toId: e.idB,
      x0: e.a.x,
      y0: e.a.y,
      x1: e.b.x,
      y1: e.b.y,
      dist: e.dist,
      kind,
    });
  }
  return edges;
}
