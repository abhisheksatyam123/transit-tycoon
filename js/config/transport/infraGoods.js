/**
 * Transport infrastructure goods prices for the Singularity campaign (owner rule D1).
 *
 * In the campaign, roads, rail, stations and the other transport infrastructure jobs are paid
 * directly when queued: money plus a modest amount of goods from the player faction's stockpile
 * (state.civFactions[0].stockpile). No office-delivered steel or concrete is attached to them.
 *
 * One table, keyed by campaign era index (js/config/progression/history10k.js HISTORY_10K_ERAS):
 *   - goods:       stockpile resource ids and quantity per priced unit
 *   - tilesPerUnit: how many job tiles one priced unit covers (0 = flat price for the whole job)
 *
 * Resource ids are the Civ stockpile keys: wood, stone, iron.
 * The first roads a new player needs are affordable from the starting stock in every era
 * (start: wood 120, stone 60, iron 0): era 0-1 roads cost 1 wood per tile (120 tiles),
 * era 2+ roads cost 1 stone per tile (60 tiles). Rail and stations also need iron (from an iron
 * mine delivered to a settlement), wood or stone.
 */
export const TRANSPORT_GOODS_BY_ERA = Object.freeze([
  // 0 Neolithic & Agricultural Dawn: early road: wood, small amount
  Object.freeze({
    road: Object.freeze({ tilesPerUnit: 1, goods: Object.freeze({ wood: 1 }) }),
    rail: Object.freeze({ tilesPerUnit: 2, goods: Object.freeze({ wood: 1 }) }),
    station: Object.freeze({ tilesPerUnit: 0, goods: Object.freeze({ wood: 8 }) }),
  }),
  // 1 Bronze & Iron Age: early road: wood, small amount
  Object.freeze({
    road: Object.freeze({ tilesPerUnit: 1, goods: Object.freeze({ wood: 1 }) }),
    rail: Object.freeze({ tilesPerUnit: 2, goods: Object.freeze({ wood: 1 }) }),
    station: Object.freeze({ tilesPerUnit: 0, goods: Object.freeze({ wood: 10 }) }),
  }),
  // 2 Industrial Revolution: road stone; rail and stations iron + wood
  Object.freeze({
    road: Object.freeze({ tilesPerUnit: 1, goods: Object.freeze({ stone: 1 }) }),
    rail: Object.freeze({ tilesPerUnit: 2, goods: Object.freeze({ iron: 1, wood: 1 }) }),
    station: Object.freeze({ tilesPerUnit: 0, goods: Object.freeze({ iron: 6, wood: 10 }) }),
  }),
  // 3 Modern Logistics & Electrification: road stone; rail and stations iron + stone
  Object.freeze({
    road: Object.freeze({ tilesPerUnit: 1, goods: Object.freeze({ stone: 1 }) }),
    rail: Object.freeze({ tilesPerUnit: 2, goods: Object.freeze({ iron: 1, wood: 1 }) }),
    station: Object.freeze({ tilesPerUnit: 0, goods: Object.freeze({ iron: 8, stone: 10 }) }),
  }),
  // 4 Silicon & Robotics
  Object.freeze({
    road: Object.freeze({ tilesPerUnit: 1, goods: Object.freeze({ stone: 1 }) }),
    rail: Object.freeze({ tilesPerUnit: 2, goods: Object.freeze({ iron: 1, wood: 1 }) }),
    station: Object.freeze({ tilesPerUnit: 0, goods: Object.freeze({ iron: 8, stone: 10 }) }),
  }),
  // 5 The Singularity
  Object.freeze({
    road: Object.freeze({ tilesPerUnit: 1, goods: Object.freeze({ stone: 1 }) }),
    rail: Object.freeze({ tilesPerUnit: 2, goods: Object.freeze({ iron: 1, wood: 1 }) }),
    station: Object.freeze({ tilesPerUnit: 0, goods: Object.freeze({ iron: 8, stone: 10 }) }),
  }),
]);

/** Stockpile key -> display name for refusal messages and HUD follow-ups. */
export const STOCK_GOOD_NAMES = Object.freeze({ wood: 'wood', stone: 'stone', iron: 'iron' });

/** Category of a construction job kind for goods pricing: 'road' | 'rail' | 'station'. */
export function transportGoodsCategory(kind, layer) {
  if (kind === 'station') return 'station';
  if (kind === 'rail' || kind === 'catenary' || kind === 'viaduct') return 'rail';
  if (kind === 'road' || kind === 'bridge' || kind === 'flyover' || kind === 'tunnel') {
    return layer === 'rail' ? 'rail' : 'road';
  }
  return 'road';
}

/**
 * Goods needed to queue a transport infrastructure job in campaign era `eraIndex`.
 * @param {number} eraIndex 0..5 (clamped)
 * @param {string} kind construction job kind
 * @param {string|null} layer 'road' | 'rail'
 * @param {number} tileCount job tiles
 * @returns {Record<string, number>}
 */
export function transportGoodsFor(eraIndex, kind, layer, tileCount) {
  const idx = Math.max(0, Math.min(TRANSPORT_GOODS_BY_ERA.length - 1, Math.trunc(Number(eraIndex) || 0)));
  const entry = TRANSPORT_GOODS_BY_ERA[idx][transportGoodsCategory(kind, layer)];
  const units = entry.tilesPerUnit > 0
    ? Math.max(1, Math.ceil(Math.max(1, Math.trunc(Number(tileCount) || 1)) / entry.tilesPerUnit))
    : 1;
  const out = {};
  for (const [resId, qty] of Object.entries(entry.goods)) out[resId] = qty * units;
  return out;
}
