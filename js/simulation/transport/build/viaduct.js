/**
 * Viaducts: a straight run of elevated deck tiles built at a chosen height above the highest ground under it.
 * Built on the land bridge machinery (landBridges.js): the deck is a land bridge whose height H is
 * highestGround + levels. The heads are levelled up to H first (ramp-free form; see notes/h4-elevated.md).
 * Gated by the `viaducts` feature flag.
 */
import { featureOn } from '../../../config/features.js';
import { linePath } from './network.js';
import { MAX_BRIDGE_LENGTH, ERR, coordsOk, checkMoney } from './trackRules.js';
import { buildLandBridge } from './landBridges.js';
import { planTerraform } from '../../world/cmdTerraform.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { PREPAID, FROM_JOB, immediateGoodsBill, payGoods } from '../../company/campaignEconomy.js';
import { tropicZonesReset } from '../../world/climate.js';
import { getSetting } from '../../core/settings.js';
import { unlockRefusal } from '../../progression/unlocks.js';

export const VIADUCT_MIN_LEVELS = 1;
export const VIADUCT_MAX_LEVELS = 4;

const groundH = (t) => (t.terrain === 'water' ? (t.waterH ?? 0) : (t.height | 0));

/**
 * Plan a viaduct. Returns the levelling changes for the heads (from planTerraform) and a patched map view
 * (`view`: a shallow copy of the tile array with the levelled heights) used for the deck plan, so a dry run
 * prices exactly what the real build does.
 * @returns {{ok:true, height:number, levels:object[], levelRaw:number, view:object}|{ok:false, error:string, badTiles?:object[]}}
 */
export function planViaduct(state, x0, y0, x1, y1, levels = 1, layer = 'rail', maxLen = MAX_BRIDGE_LENGTH) {
  const map = state.map;
  if (!Number.isInteger(levels) || levels < VIADUCT_MIN_LEVELS || levels > VIADUCT_MAX_LEVELS) {
    return { ok: false, error: 'Viaduct height must be 1 to 4 levels above the highest ground' };
  }
  const pts = linePath(x0, y0, x1, y1);
  const W = map.width;
  const tiles = pts.map((p) => map.tiles[p.y * W + p.x]);
  if (tiles.some((t) => !t)) return { ok: false, error: ERR.bounds };
  const ground = Math.max(...tiles.map(groundH));
  const H = ground + levels;

  // Heads: levelled up to H (the terraform planner is the same one the terraform tool uses; price included)
  const n = pts.length;
  const heads = [pts[0], pts[n - 1]];
  let changes = [], raw = 0;
  for (const p of heads) {
    const t = map.tiles[p.y * W + p.x];
    if (t.terrain === 'water') return { ok: false, error: 'Viaduct heads must be on land', badTiles: [p] };
    if (groundH(t) < H) {
      const lv = planTerraform(state, 'level', { x0: p.x, y0: p.y, x1: p.x, y1: p.y }, { tiles: [p], height: H, allowShoreLand: true });
      if (!lv.ok) return { ok: false, error: 'Cannot raise the viaduct head', badTiles: [p] };
      changes.push(...lv.changes);
      raw += lv.raw;
    }
  }
  // Clearance: every span tile (between the heads) must sit at least 1 level below the deck
  for (let k = 1; k < n - 1; k++) {
    const g = groundH(tiles[k]);
    if (H - g < 1) return { ok: false, error: 'Viaduct needs 1 level of clearance over the ground below', badTiles: [pts[k]] };
  }

  const view = map.tiles.slice();
  for (const c of changes) view[c.i] = { ...view[c.i], height: c.to };
  return { ok: true, height: H, levels: changes, levelRaw: raw, view };
}

/**
 * Build (or dry-run) a viaduct along a straight line. Dry run and real build share planViaduct + buildLandBridge.
 * @param {object} state
 * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
 * @param {{levels?:number, layer?:'rail'|'road', dryRun?:boolean, roadType?:any, lanes?:number, highway?:boolean, trk?:number, electric?:boolean, bridgeType?:string}} [opts]
 * @returns {{ok:true,cost:number,tiles:number,height:number}|{ok:false,error:string,badTiles?:object[]}}
 */
export function buildViaduct(state, x0, y0, x1, y1, opts = {}) {
  if (!featureOn('viaducts')) return { ok: false, error: 'Viaducts are disabled' };
  const map = state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };
  const layer = opts.layer === 'road' ? 'road' : 'rail';
  const eraErr = unlockRefusal(state, 'viaduct', layer);
  if (eraErr) return { ok: false, error: eraErr, reason: eraErr };
  const maxLen = getSetting(state, 'maxBridgeLength');
  const pl = planViaduct(state, x0, y0, x1, y1, opts.levels === undefined ? 1 : opts.levels, layer, maxLen);
  if (!pl.ok) return pl;

  // Deck cost on the patched view (heads already at H, so planLandBridge needs no levelling there)
  const vState = { ...state, map: { ...map, tiles: pl.view } };
  const deck = buildLandBridge({ state: vState }, x0, y0, x1, y1, { ...opts, layer, dryRun: true });
  if (!deck.ok) return deck;
  const levelCost = pl.levelRaw ? constructionTotal(state, pl.levelRaw) : 0;
  const cost = levelCost + deck.cost;
  const money = opts[PREPAID] ? null : checkMoney(state, cost);
  if (money) return money;
  // goods of a viaduct job (kind 'viaduct'), not of the bridge deck it is built from
  const bill = immediateGoodsBill(state, opts, 'viaduct', layer, deck.newTiles);
  if (opts.dryRun) return bill.ok ? { ok: true, cost, tiles: deck.tiles, height: pl.height, newTiles: deck.newTiles } : bill;
  if (!bill.ok) return bill;

  for (const c of pl.levels) map.tiles[c.i].height = c.to;
  if (pl.levels.length) tropicZonesReset(map);
  const real = buildLandBridge({ state }, x0, y0, x1, y1, { ...opts, layer, [FROM_JOB]: true }); // goods paid below
  if (!real.ok) return real; // planning was checked above; should not happen
  if (levelCost && !opts[PREPAID]) spend(state.company, 'construction', levelCost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost: levelCost + real.cost, tiles: real.tiles, height: pl.height, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}
