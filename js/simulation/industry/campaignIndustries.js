/**
 * Singularity campaign industries: which transport-game industries the player may build in each historical era,
 * where they may stand (on the natural resource they exploit), and what the settlements accept.
 *
 * Loop: the player builds an industry on a resource -> carts/wagons/trains carry its cargo to a settlement ->
 * deliveries feed the people (food) and stock wood/stone for building -> population and research grow -> next era.
 * Pure simulation module (no DOM). Only active when state.history10k.enabled.
 */
import { campaignMatch } from '../progression/campaignMatch.js';
import { INDUSTRY_BY_ID } from '../../config/industry/industries.js';
import { currentHistory10kEra } from '../../config/transport/historicalVehicles.js';

/** Industry types unlocked per historical era index (cumulative). Era ids: js/config/progression/history10k.js. */
export const CAMPAIGN_INDUSTRIES_BY_ERA = Object.freeze([
  Object.freeze(['forest', 'quarry', 'farm']), // 0 Neolithic & Agricultural Dawn
  Object.freeze(['iron_mine', 'sawmill', 'food_plant', 'building_materials']), // 1 Bronze & Iron Age
  Object.freeze(['coal_mine', 'steel_mill', 'factory', 'power_station']), // 2 Industrial Revolution
  Object.freeze(['oil_wells', 'refinery', 'paper_mill', 'printing_works']), // 3 Modern Logistics & Electrification
  Object.freeze([]), // 4 Silicon & Robotics (chip fab, robot factory: to come)
  Object.freeze([]), // 5 The Singularity (data centres: to come)
]);

/** Natural resource a raw industry must stand on: deposit type on the map, or terrain kind. */
const SITE_RULES = Object.freeze({
  forest: { terrain: 'forest', min: 4, what: 'forest' },
  farm: { open: true, min: 5, what: 'open (cleared or grass) land' },
  quarry: { deposit: 'stone', what: 'a stone deposit (or bare rock)' },
  iron_mine: { deposit: 'iron', what: 'an iron deposit' },
  coal_mine: { deposit: 'coal', what: 'a coal deposit' },
  oil_wells: { deposit: 'oil', what: 'an oil deposit' },
});

/** Tiles villagers walk from a settlement to staff an industry (normal games: 6). */
export const CAMPAIGN_WALK_RADIUS = 16;

/** Cargos a pre-industrial settlement takes in (the people use them directly). */
export const SETTLEMENT_ACCEPTS = Object.freeze(['WOOD', 'STON', 'GRAI', 'LVST', 'FOOD', 'GOOD', 'BMAT', 'IORE']);
/** Tiles around a settlement centre that act as its marketplace (accept SETTLEMENT_ACCEPTS). */
export const SETTLEMENT_RADIUS = 4;
/** Completed player buildings whose surroundings also act as a marketplace. */
export const SETTLEMENT_HUBS = Object.freeze(['civic_center', 'castle', 'market', 'granary', 'mud_hut', 'timber_house', 'manor_house']);
/** Food value of one unit delivered to a settlement. */
export const FOOD_VALUE = Object.freeze({ GRAI: 1, LVST: 1, FOOD: 2 });

export function campaignActive(state) {
  return campaignMatch(state);
}

function eraIndex(state) {
  const era = currentHistory10kEra(state);
  return era ? era.index : 0;
}

/** Era index that unlocks `typeId`, or -1 if the campaign never offers it. */
export function campaignIndustryEra(typeId) {
  for (let i = 0; i < CAMPAIGN_INDUSTRIES_BY_ERA.length; i++) if (CAMPAIGN_INDUSTRIES_BY_ERA[i].includes(typeId)) return i;
  return -1;
}

/** Industry types the player can build now (in unlock order). */
export function campaignIndustryTypes(state) {
  const n = eraIndex(state);
  const out = [];
  for (let i = 0; i <= n && i < CAMPAIGN_INDUSTRIES_BY_ERA.length; i++) {
    for (const id of CAMPAIGN_INDUSTRIES_BY_ERA[i]) if (INDUSTRY_BY_ID[id]) out.push(INDUSTRY_BY_ID[id]);
  }
  return out;
}

/** Industry types unlocked in later eras: [{type, eraIndex}] (for the picker's "later" list). */
export function lockedCampaignIndustryTypes(state) {
  const n = eraIndex(state);
  const out = [];
  for (let i = n + 1; i < CAMPAIGN_INDUSTRIES_BY_ERA.length; i++) {
    for (const id of CAMPAIGN_INDUSTRIES_BY_ERA[i]) if (INDUSTRY_BY_ID[id]) out.push({ type: INDUSTRY_BY_ID[id], eraIndex: i });
  }
  return out;
}

/**
 * Campaign-only reason `typeId` can't be built at (x, y), or '' when allowed. Checks the era unlock and that a raw
 * industry stands on its resource; the normal footprint rules (canPlaceIndustry) still apply on top.
 */
export function campaignIndustryError(state, typeId, x, y) {
  if (!campaignActive(state)) return '';
  const era = campaignIndustryEra(typeId);
  if (era < 0) return 'Not available in this campaign';
  if (era > eraIndex(state)) return 'Unlocks in a later era';
  const rule = SITE_RULES[typeId];
  const type = INDUSTRY_BY_ID[typeId];
  if (!rule || !type) return '';
  const { map } = state;
  let forest = 0, open = 0, deposit = false;
  for (let yy = y; yy < y + type.h; yy++) {
    for (let xx = x; xx < x + type.w; xx++) {
      const t = map.tiles[yy * map.width + xx];
      if (!t) continue;
      if (t.terrain === 'forest') forest++;
      if (t.terrain === 'grass' || t.cleared || t.farmland) open++;
      if (rule.deposit && t.deposit && t.deposit.type === rule.deposit) deposit = true;
      if (rule.deposit === 'stone' && t.terrain === 'rock') deposit = true;
    }
  }
  if (rule.terrain && forest < rule.min) return 'Build a ' + type.name + ' on ' + rule.what;
  if (rule.open && open < rule.min) return 'A ' + type.name + ' needs ' + rule.what + ': clear the jungle first';
  if (rule.deposit && !deposit) return 'A ' + type.name + ' must stand on ' + rule.what;
  return '';
}

/** Acceptance (eighths) of tile (x, y) when it is a settlement marketplace tile; null otherwise. */
export function settlementAcceptance(state, x, y) {
  if (!campaignActive(state)) return null;
  const all = () => Object.fromEntries(SETTLEMENT_ACCEPTS.map((c) => [c, 8]));
  for (const t of state.towns || []) {
    if (Math.abs(t.x - x) <= SETTLEMENT_RADIUS && Math.abs(t.y - y) <= SETTLEMENT_RADIUS) return all();
  }
  for (const b of Array.isArray(state.civBuildings) ? state.civBuildings : []) {
    if (!b || !SETTLEMENT_HUBS.includes(b.typeId) || b.complete === false || b.built === false) continue;
    const w = b.w > 0 ? b.w : 1, h = b.h > 0 ? b.h : 1;
    if (x >= b.x - SETTLEMENT_RADIUS && x <= b.x + w - 1 + SETTLEMENT_RADIUS && y >= b.y - SETTLEMENT_RADIUS && y <= b.y + h - 1 + SETTLEMENT_RADIUS) return all();
  }
  return null;
}

/** Warning text when an industry at (x, y) is beyond CAMPAIGN_WALK_RADIUS of any settlement (it would have no staff), else ''. */
export function campaignIndustryStaffingWarning(state, x, y) {
  if (!campaignActive(state)) return '';
  const near = (px, py) => Math.abs(px - x) + Math.abs(py - y) <= CAMPAIGN_WALK_RADIUS;
  if ((state.towns || []).some((t) => near(t.x, t.y))) return '';
  if ((Array.isArray(state.civBuildings) ? state.civBuildings : []).some((b) => b && SETTLEMENT_HUBS.includes(b.typeId) && near(b.x, b.y))) return '';
  return 'No settlement within ' + CAMPAIGN_WALK_RADIUS + ' tiles: nobody will staff this industry';
}

/** Record cargo delivered to a settlement (not to an industry). Consumed monthly by consumeSettlementDeliveries. */
export function recordSettlementDelivery(state, cargoId, amount) {
  if (!campaignActive(state) || !(amount > 0) || !SETTLEMENT_ACCEPTS.includes(cargoId)) return;
  const h10 = state.history10k;
  if (!h10.deliveredThisMonth) h10.deliveredThisMonth = {};
  if (!h10.deliveredTotal) h10.deliveredTotal = {};
  h10.deliveredThisMonth[cargoId] = (h10.deliveredThisMonth[cargoId] || 0) + amount;
  h10.deliveredTotal[cargoId] = (h10.deliveredTotal[cargoId] || 0) + amount;
}

/**
 * Monthly: turn last month's deliveries into food, timber and stone stocks. Returns the food value delivered so the
 * agriculture step can add it to the settlement's food supply.
 */
export function consumeSettlementDeliveries(state) {
  if (!campaignActive(state)) return 0;
  const h10 = state.history10k;
  const d = h10.deliveredThisMonth || {};
  let food = 0;
  for (const [c, v] of Object.entries(FOOD_VALUE)) food += (d[c] || 0) * v;
  // WOOD/STON were already credited once to the faction stockpile on delivery (simulation/civ/economy/campaignCiv.js);
  // history10k.timberStock/stoneStock are derived views of that stockpile (simulation/company/campaignEconomy.js).
  h10.lastMonthDeliveries = d;
  h10.deliveredThisMonth = {};
  return food;
}
