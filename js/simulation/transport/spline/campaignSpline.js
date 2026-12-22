/**
 * Campaign era gate and price for Layer 2 spline track and vehicles (player only, campaign match only).
 * Prices mirror the tile network: per tile of the drawn length (chord sum of the control points), money plus
 * the road/rail goods of the era; vehicles cost the matching catalogue model. Craft without a catalogue
 * equivalent (fighter jet, war galley) and the motorcar are gated only.
 */
import { campaignMatch } from '../../progression/campaignMatch.js';
import { campaignRefusal, campaignGoodsBill } from '../../progression/campaignCharge.js';
import { unlockEntry } from '../../progression/unlocks.js';
import { COSTS } from '../../../config/transport/costs.js';
import { railBuildCost } from '../../../config/transport/railTypes.js';
import { roadType } from '../../../config/transport/roadTypes.js';
import { MODEL_BY_ID } from '../../../config/transport/vehicles.js';
import { constructionTotal, vehiclePrice } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { payGoods } from '../../company/campaignEconomy.js';
import { infiniteMoney } from '../../core/settings.js';
import { ERR } from '../build/trackRules.js';

const FREE = Object.freeze({ ok: true, cost: 0, goods: null });

// an id naming no existing rival faction is the player, so the gate cannot be skipped with a made-up id
const applies = (state, factionId) => campaignMatch(state)
  && !(state.civFactions || []).some((f) => f && f.id === factionId && !f.isPlayer);

function refused(state, list) {
  for (const [category, id] of list) {
    const msg = campaignRefusal(state, category, id);
    if (msg) return { ok: false, error: msg, reason: msg };
  }
  return null;
}

function withMoney(state, cost, goods, ledger) {
  if (!infiniteMoney(state) && state.company && state.company.money < cost) return { ok: false, error: ERR.money, reason: ERR.money };
  return { ok: true, cost: infiniteMoney(state) ? 0 : cost, goods, ledger };
}

/** Gate and price one buildSplineChain call. */
export function campaignSplineBill(state, points, opts = {}) {
  if (!applies(state, opts.factionId)) return FREE;
  const rail = opts.kind === 'rail';
  const bridge = !!(opts.isBridge || opts.elevated);
  const railType = opts.railType != null ? (opts.railType | 0) : (opts.trk | 0);
  const electric = !!(opts.electrified || opts.electric || railType === 1);
  const lanes = Number(opts.lanes) || 2;
  const type = lanes >= 5 ? 'boulevard' : lanes >= 3 ? 'avenue' : 'street';
  const gates = rail ? [['rail', '0']] : [['road', type]];
  if (rail && electric) gates.push(['rail', '1']);
  if (rail && (railType === 2 || railType === 3)) gates.push(['rail', String(railType)]);
  if (bridge) gates.push(['bridge', 'wooden']);
  const no = refused(state, gates);
  if (no) return no;

  let length = 0;
  const pts = points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const tiles = Math.max(1, Math.ceil(length - 1e-9));
  let perTile;
  if (bridge) perTile = rail ? COSTS.bridgeRail : COSTS.bridgeRoad;
  else if (rail) perTile = railType === 2 || railType === 3 ? railBuildCost(railType) : COSTS.rail;
  else perTile = COSTS.road;
  if (rail && electric) perTile += COSTS.electrify;
  let cost = constructionTotal(state, tiles * perTile);
  if (!rail && type !== 'street') cost += tiles * constructionTotal(state, roadType(type).costPerTile);
  const bill = campaignGoodsBill(state, tiles, null, rail ? 'rail' : 'road');
  if (!bill.ok) return bill;
  return withMoney(state, cost, bill.goods, 'construction');
}

/** Catalogue model standing for a spline vehicle. */
function vehicleModelId(kind, type, modelId) {
  if (modelId && MODEL_BY_ID[modelId] && unlockEntry('vehicle', modelId)) return modelId;
  if (modelId === 'carriage') return 'horse_carriage';
  if (type === 'truck') return 'trk_goods';
  return kind === 'rail' ? 'eng_puffer' : 'bus_ploddy1';
}

/** Gate and price one spline vehicle. */
export function campaignSplineVehicleBill(state, { kind, type, modelId, cars = 1, factionId }) {
  if (!applies(state, factionId)) return FREE;
  const car = type === 'car';
  const id = car ? 'bus_city' : vehicleModelId(kind, type, modelId);
  const no = refused(state, [['vehicle', id]]);
  if (no) return no;
  if (car) return FREE;
  const wagons = kind === 'rail' ? Math.max(0, Math.round(cars || 1) - 1) : 0;
  const base = MODEL_BY_ID[id].cost + wagons * MODEL_BY_ID.wag_coach.cost;
  return withMoney(state, vehiclePrice(state, base), null, 'vehicles');
}

const CRAFT = Object.freeze({
  cargo_plane: Object.freeze({ gate: ['vehicle', 'ac_li2'], model: 'ac_li2' }),
  fighter_jet: Object.freeze({ gate: ['depot', 'air'], model: null }),
  cargo_ship: Object.freeze({ gate: ['vehicle', 'ship_cargo'], model: 'ship_cargo' }),
  war_galley: Object.freeze({ gate: ['depot', 'ship'], model: null }),
});

/** Gate and price one air/naval shuttle craft. */
export function campaignCraftBill(state, craftType, factionId) {
  if (!applies(state, factionId)) return FREE;
  const spec = CRAFT[craftType] || CRAFT.cargo_plane;
  const no = refused(state, [spec.gate]);
  if (no) return no;
  return spec.model ? withMoney(state, vehiclePrice(state, MODEL_BY_ID[spec.model].cost), null, 'vehicles') : FREE;
}

/** Charge an accepted bill; returns the fields to add to the command result. */
export function paySplineBill(state, bill) {
  if (bill.cost > 0 && state.company) spend(state.company, bill.ledger, bill.cost);
  if (bill.goods) payGoods(state, bill.goods);
  return bill.cost > 0 || bill.goods ? { cost: bill.cost, ...(bill.goods ? { goodsPaid: bill.goods } : {}) } : {};
}
