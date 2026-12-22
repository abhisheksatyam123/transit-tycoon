/**
 * AI competitor companies (gap #25; OpenLoco CompanyAi, reduced).
 *
 * Opt-in: the `aiCompanies` setting (0..3, default 0). With 0 nothing here runs and no state is created,
 * so default games (and their hashes/saves) are unchanged. Rivals use only the game's own commands with
 * `owner: rivalId`, so costs and placement rules match the player's. Nothing here uses the game rng.
 *
 * Each month, per rival (think passes scaled by the competitor_speed setting):
 *  - loans: borrow when short of cash and expanding, repay when cash is comfortable; loan interest;
 *  - routes: bus, truck (freight), rail, ship and air routes are built when affordable, with vehicles
 *    added as they earn; airports upgrade in place as towns grow (aiAirUpgrade.js); old or obsolete
 *    vehicles are renewed (aiRenew.js); vehicles with 12 consecutive negative-profit months are sold;
 *  - HQ: built once near the largest town when the rival can afford it;
 *  - takeover: after a long negative-value run an offer is posted (the player can buy the company);
 *    a rival whose company value stays below zero for 12 months is wound up (bankruptcy).
 * The League and Companies windows show rival money, loan, value and vehicles. Rival shares: see simulation/company/shares.js.
 */
import { getSetting, infiniteMoney } from '../../core/settings.js';
import { createCompany, borrow, repay, spend, earn, monthlyLoanInterest } from '../economy.js';
import { vehiclePrice } from '../prices.js';
import { clearVehicleReservations } from '../../transport/signals/pathSignals.js';
import { allocId, findStation, manhattan } from '../../core/state.js';
import { renewRivalFleet } from './aiRenew.js';
import { upgradeRivalAirports } from './aiAirUpgrade.js';
import { getTile, inBounds } from '../../world/map.js';
import { labelComponentsAll } from '../../diagnostics/diagIssue.js';
import { TOWN_CORE_RADIUS } from '../../diagnostics/diagChecksMap.js';
import { DIRS, OPPOSITE, CATCHMENT } from '../../core/constants.js';
import { canAddBits } from '../../transport/build/trackRules.js';
import { buildRoadStop, buildDepot } from '../../transport/stations/cmdStation.js';
import { buyVehicle, setOrders, startVehicle, sellVehicle, sendToDepot } from '../../transport/vehicles/cmdVehicle.js';
import { listModels } from '../../core/queries.js';
import { straightAxis } from '../../transport/build/network.js';
import { companyById } from '../../core/owner.js';
import { pushNews } from '../../core/news.js';
import { buildFreightRoute, addFreightTrucks } from './aiFreight.js';
import { beginRivalAttempt, rollbackRivalAttempt } from './rivalAttempt.js';
import { buildAirRoute, addAirPlanes, airRouteBudget, airRoutesOf, MAX_AIR_ROUTES } from './aiAir.js';
import { buildRailRoute, addRailTrains, railRoutesOf, MAX_RAIL_ROUTES } from './aiRail.js';
import { buildShipRoute, addShips, shipRoutesOf, MAX_SHIP_ROUTES } from './aiShip.js';
import { buildHQ, hqPrice, hqSiteError, removeHQ } from '../cmdHQ.js';
import { airportType } from '../../transport/air/airportTypes.js';


const AI_NAMES = ['Northern Lines', 'Velox Transit', 'Iron Coach Co.'];
export const RIVAL_ARCHETYPES = ['freight', 'airline', 'commuter'];
const AI_COLOURS = ['#d9482b', '#2b7fd9', '#3aa35a'];
/** Town pair distance window (manhattan tiles). */
export const ROUTE_MIN_DIST = 15;
export const ROUTE_MAX_DIST = 40;
/** A rival only starts a new route with at least this much cash (stops + depot + 2 buses). */
const ROUTE_BUDGET = 30000;
/** Months of negative profit before a vehicle is sold. */
const SELL_AFTER_MONTHS = 12;
const SELL_AFTER_MONTHS_AGILE = 6;
/** Months of negative company value before a rival is wound up (OpenTTD style bankruptcy). */
export const BANKRUPT_MONTHS = 12;
/** Buses per route: one more bus when passengers wait at an end and the route has fewer than this. */
const MAX_BUSES_PER_ROUTE = 6;
const WAITING_FOR_BUS = 30;
const MAX_ROUTES = 8;
/** Freight: a rival needs this much cash and at least 2 bus routes before a truck route; at most this many. */
const FREIGHT_BUDGET = 2 * ROUTE_BUDGET;
const MAX_FREIGHT_ROUTES = 2;
/** Served-town radius: a town with a station within this manhattan distance of its centre counts as served. */
const SERVED_RADIUS = 10;

/** Rival colour: the AI colours, minus the player's colour when the player picked one (lazy: default = unchanged). */
function rivalColour(state, i) {
  const used = new Set();
  if (state.company && state.company.colour) used.add(state.company.colour);
  for (const r of state.rivals || []) if (r && r.colour) used.add(r.colour);
  const cands = AI_COLOURS.filter((c) => !used.has(c));
  const pool = cands.length ? cands : AI_COLOURS;
  return pool[i % pool.length];
}


/** Effective strategy archetype for a rival ('balanced' when aiArchetypes is off). */
export function rivalArchetype(state, r) {
  if (!getSetting(state, 'aiArchetypes')) return 'balanced';
  if (r.archetype) return r.archetype;
  const idx = (state.rivals || []).indexOf(r);
  return RIVAL_ARCHETYPES[(idx >= 0 ? idx : 0) % RIVAL_ARCHETYPES.length];
}

/** Create the rivals (lazy; only when the setting asks for them). Returns the rival list. */
export function ensureRivals(state, n) {
  if (!state.rivals) state.rivals = [];
  while (state.rivals.filter((r) => r && !r.isHuman).length < n) {
    const aiIdx = state.rivals.filter((r) => r && !r.isHuman).length;
    const i = state.rivals.length;
    // a full company record (ledger, loan, history) so the shared money helpers work unchanged
    state.rivals.push({
      ...createCompany(AI_NAMES[aiIdx % AI_NAMES.length]),
      id: allocId(state), colour: rivalColour(state, i),
      vehicles: [], stations: [], depots: [], routes: [], stats: { profit: 0, vehicles: 0 }, valueHistory: [],
      negValueMonths: 0, foundedAt: state.date.year * 12 + state.date.month,
    });
  }
  return state.rivals;
}

/** Create a human-controlled multiplayer rival company (`isHuman: true`; skipped by AI decision logic). */
export function createHumanRival(state, name, colour) {
  if (!state.rivals) state.rivals = [];
  const i = state.rivals.length;
  const companyName = (typeof name === 'string' && name.trim()) ? name.trim() : `Player ${i + 2}`;
  const companyColour = (typeof colour === 'string' && colour.trim()) ? colour.trim() : rivalColour(state, i);
  const rival = {
    ...createCompany(companyName),
    id: allocId(state),
    colour: companyColour,
    isHuman: true,
    vehicles: [], stations: [], depots: [], routes: [], stats: { profit: 0, vehicles: 0 }, valueHistory: [],
    negValueMonths: 0, foundedAt: state.date.year * 12 + state.date.month,
  };
  state.rivals.push(rival);
  return rival;
}

/** Monthly AI turn (called from the game loop after the vehicle monthly, so profits are current). */
export function updateMonthly(game) {
  const state = game.state;
  const n = getSetting(state, 'aiCompanies') | 0;
  const ctx = game.ctx;
  // Switching the setting off mid-game stops new think/build passes but keeps the monthly bookkeeping for the
  // rivals that already exist (interest, ledger close, takeover/bankruptcy checks), so they stay consistent.
  const rivals = n > 0 ? ensureRivals(state, Math.min(3, n)) : (state.rivals || []);
  if (!rivals.length) return;
  const ended = state.date.month === 0 ? { year: state.date.year - 1, month: 11 } : { year: state.date.year, month: state.date.month - 1 };
  for (const r of rivals) {
    if (r.bankrupt) continue;
    r.vehicles = r.vehicles.filter((id) => state.vehicles.some((v) => v.id === id));
    for (const v of state.vehicles) if (v.ownerId === r.id) updateNegMonths(v);
    // Player parity (CompanyManager::updateMonthly1): interest is charged before the month's ledger closes, so it
    // is booked in the month it accrues instead of the next one.
    chargeInterest(state, r);
    closeRivalLedger(r, ended);
    if (!r.isHuman) {
      manageLoan(state, r);
      sellUnprofitable(ctx, r);
      const passes = n > 0 ? thinkPasses(state, monthIndex(state)) : 0; // no new build decisions when the setting is off
      for (let k = 0; k < passes; k++) thinkRival(ctx, state, r);
    }
    refreshStats(state, r);
    if (!r.isHuman) {
      updateTakeover(ctx, r);
      if (!infiniteMoney(state) && r.negValueMonths >= BANKRUPT_MONTHS) windUp(ctx, r);
    }
  }
}

/** Competitor speed (setting competitorSpeed, 0 very slow .. 4 very fast; default 2 = medium). */
const COMPETITOR_SPEED_DEFAULT = 2;
export function competitorSpeed(state) {
  const v = getSetting(state, 'competitorSpeed');
  return Number.isInteger(v) && v >= 0 && v <= 4 ? v : COMPETITOR_SPEED_DEFAULT;
}

/** Whole months since year 0 (integer, deterministic). */
function monthIndex(state) {
  return state.date.year * 12 + state.date.month;
}

/**
 * Number of rival think passes this month. Medium (2) = exactly one, as before the setting existed.
 * Slow levels skip months (very slow acts every 4th month, slow every 2nd); fast levels act 2x / 3x.
 * Pure integer arithmetic: no rng, no stored state.
 */
export function thinkPasses(state, mIdx) {
  switch (competitorSpeed(state)) {
    case 0: return mIdx % 4 === 0 ? 1 : 0;
    case 1: return mIdx % 2 === 0 ? 1 : 0;
    case 3: return 2;
    case 4: return 3;
    default: return 1;
  }
}

/** One rival think pass: route building, renewal, vehicle additions, HQ (the actions the speed setting scales). */
function thinkRival(ctx, state, r) {
    const arch = rivalArchetype(state, r);
    if (arch === 'freight') {
      if (railRoutesOf(r).length < MAX_RAIL_ROUTES && r.negValueMonths === 0) buildRailRoute(ctx, r);
      if (r.money >= FREIGHT_BUDGET && r.routes.length < MAX_ROUTES) buildFreightRoute(ctx, r);
      if (r.money >= ROUTE_BUDGET && r.routes.length < 2) buildNewRoute(ctx, r);
      if (shipRoutesOf(r).length < MAX_SHIP_ROUTES && r.negValueMonths === 0) buildShipRoute(ctx, r);
    } else if (arch === 'airline') {
      if (airRoutesOf(r).length < MAX_AIR_ROUTES + 1 && r.money >= airRouteBudget(state, airportType('small').cost, 'small', r.id) && r.negValueMonths === 0) buildAirRoute(ctx, r);
      if (r.money >= ROUTE_BUDGET && r.routes.length < MAX_ROUTES) buildNewRoute(ctx, r);
    } else if (arch === 'commuter') {
      if (r.money >= ROUTE_BUDGET && r.routes.length < MAX_ROUTES + 2) buildNewRoute(ctx, r);
    } else {
      if (r.money >= ROUTE_BUDGET && r.routes.length < MAX_ROUTES) buildNewRoute(ctx, r);
      if (r.routes.some((q) => !q.air) && airRoutesOf(r).length < MAX_AIR_ROUTES && r.money >= airRouteBudget(state, airportType('small').cost, 'small', r.id) && r.negValueMonths === 0) buildAirRoute(ctx, r);
      if (railRoutesOf(r).length < MAX_RAIL_ROUTES && r.negValueMonths === 0) buildRailRoute(ctx, r);
      if (shipRoutesOf(r).length < MAX_SHIP_ROUTES && r.negValueMonths === 0) buildShipRoute(ctx, r);
    }
    upgradeRivalAirports(ctx, r);
    renewRivalFleet(ctx, r);
    addBuses(ctx, r);
    addFreightTrucks(ctx, r);
    addAirPlanes(ctx, r);
    addRailTrains(ctx, r);
    addShips(ctx, r);
    buildRivalHQ(ctx, r);
}

/** Monthly ledger for a rival (the player's is closed by the company manager). */
function closeRivalLedger(r, ended) {
  const cur = r.ledger.current;
  r.ledger.history.push({ year: ended.year, month: ended.month, income: cur.income, expenses: cur.expenses, byType: { ...cur.byType } });
  if (r.ledger.history.length > 36) r.ledger.history.shift();
  r.ledger.current = { income: 0, expenses: 0, byType: Object.fromEntries(Object.keys(cur.byType).map((k) => [k, 0])) };
}

/** Loan interest, same formula and loanInterestRate setting as the player (Company.cpp:724). */
function chargeInterest(state, r) {
  spend(r, 'interest', monthlyLoanInterest(state, r.loan));
}

/** Borrow when short of cash and still expanding; repay once cash is comfortably above the route budget. */
function manageLoan(state, r) {
  if (r.money < ROUTE_BUDGET && r.routes.length < MAX_ROUTES && r.negValueMonths === 0) {
    borrow(r, 50000, state); // same cap as the player (inflationAdjustsMaxLoan)
  } else if (r.loan > 0 && r.money > 4 * ROUTE_BUDGET) {
    repay(r, Math.min(r.loan, r.money - 2 * ROUTE_BUDGET));
  }
}

/** Consecutive months with a loss (v.profit[0] is the month just closed). */
function updateNegMonths(v) {
  const last = v.profit && v.profit.length ? v.profit[0] : 0;
  v.aiNegMonths = last < 0 ? (v.aiNegMonths || 0) + 1 : 0;
}

function sellUnprofitable(ctx, r) {
  const { state } = ctx;
  const arch = rivalArchetype(state, r);
  const limit = (arch === 'commuter' || arch === 'airline') ? SELL_AFTER_MONTHS_AGILE : SELL_AFTER_MONTHS;
  const forceSell = (v) => {
    const prev = v.state;
    v.state = 'depot';
    const res = sellVehicle(ctx, v.id, { owner: r.id });
    if (res.ok) {
      r.vehicles = r.vehicles.filter((id) => id !== v.id);
      return true;
    }
    v.state = prev;
    return false;
  };
  for (const v of [...state.vehicles]) {
    if (v.ownerId !== r.id || (v.aiNegMonths || 0) < limit) continue;
    if (v.state === 'depot') {
      const res = sellVehicle(ctx, v.id, { owner: r.id });
      if (res.ok) r.vehicles = r.vehicles.filter((id) => id !== v.id);
    } else if (v.goingToDepot == null) {
      const sent = sendToDepot(ctx, v.id, { owner: r.id });
      if (!sent || !sent.ok) forceSell(v);
      else v.aiDepotSentMonths = 0;
    } else {
      v.aiDepotSentMonths = (v.aiDepotSentMonths || 0) + 1;
      if (v.aiDepotSentMonths >= 3 || v.state === 'lost') forceSell(v);
    }
  }
  if (Array.isArray(r.routes) && r.routes.length) {
    r.routes = r.routes.filter((route) =>
      state.vehicles.some((v) => v.ownerId === r.id && v.orders && v.orders.some((o) => o.stationId === route.a || o.stationId === route.b))
    );
  }
}

/** Monthly bookkeeping for the league: company value (cash + fleet - loan) and last month's profit. */
function refreshStats(state, r) {
  let fleet = 0, profit = 0, count = 0;
  for (const v of state.vehicles) {
    if (v.ownerId !== r.id) continue;
    fleet += v.value || 0;
    profit += v.profit && v.profit.length ? v.profit[0] : 0;
    count++;
  }
  r.stats = { profit, vehicles: count };
  r.companyValue = r.money - (r.loan || 0) + fleet;
  r.negValueMonths = (!infiniteMoney(state) && r.companyValue < 0) ? (r.negValueMonths || 0) + 1 : 0;
  r.valueHistory.unshift(r.companyValue);
  if (r.valueHistory.length > 120) r.valueHistory.length = 120;
}

/** One new route per month: buses or freight, whichever the rival has fewer of (bus first on a tie). */
function buildNewRoute(ctx, r) {
  const freight = r.routes.filter((q) => q.freight).length;
  const bus = r.routes.length - freight - airRoutesOf(r).length - railRoutesOf(r).length - shipRoutesOf(r).length;
  // freight roads are long and cost more: only with a spare reserve, and once bus routes exist
  const freightOk = bus >= 2 && r.money >= FREIGHT_BUDGET && freight < MAX_FREIGHT_ROUTES;
  if (freightOk && bus > freight) { if (buildFreightRoute(ctx, r)) return; }
  if (!buildRoute(ctx, r) && freightOk) buildFreightRoute(ctx, r);
}

/** Rival HQ: built once, near the largest town centre, when the rival can pay for it with a reserve. */
function buildRivalHQ(ctx, r) {
  const { state } = ctx;
  // a rival HQ only when cash is well above the route budget and the company is healthy (its cost is sunk value)
  if (r.hq || r.money < hqPrice(state) + 4 * ROUTE_BUDGET || (r.companyValue || 0) < 2 * hqPrice(state)) return;
  const towns = [...state.towns].sort((a, b) => (b.population || 0) - (a.population || 0) || a.id - b.id);
  for (const t of towns.slice(0, 3)) {
    for (let R = 2; R <= 8; R++) for (let y = t.y - R; y <= t.y + R; y++) for (let x = t.x - R; x <= t.x + R; x++) {
      if (Math.max(Math.abs(x - t.x), Math.abs(y - t.y)) !== R) continue;
      if (hqSiteError(state, x, y, r.id)) continue;
      const res = buildHQ(ctx, x, y, { owner: r.id });
      if (res.ok) return;
    }
  }
}

/**
 * Takeover offer (OpenTTD): a rival that has been in negative value for half its bankruptcy window can be
 * bought. The price is its company value (min 0). The offer lapses when its value recovers.
 */
const TAKEOVER_LEAD = 6;
function updateTakeover(ctx, r) {
  if (!r || r.isHuman) return;
  const { state } = ctx;
  if (r.negValueMonths === 0) { delete r.takeoverOffer; return; }
  if (r.takeoverOffer || r.negValueMonths < BANKRUPT_MONTHS - TAKEOVER_LEAD) return;
  r.takeoverOffer = { price: Math.max(0, r.companyValue || 0) };
  pushNews(state, `${r.name} is near bankruptcy: it can be bought for ${r.takeoverOffer.price}. Use the Companies window to make an offer.`, 'info', undefined, undefined, 'company');
}

/**
 * Accept a takeover offer: the player pays the price and takes over the rival's vehicles, stations, depots
 * and HQ, its cash and its loan. The rival is then closed (no wind-up, no tile clearing).
 * @returns {{ok:true,price:number}|{ok:false,error:string}}
 */
export function acceptTakeover(ctx, rivalId) {
  const { state } = ctx;
  const r = (state.rivals || []).find((q) => q.id === rivalId);
  if (!r || r.bankrupt || r.isHuman) return { ok: false, error: 'No such company' };
  if (!r.takeoverOffer) return { ok: false, error: 'No takeover offer' };
  const owner = state.activeCompanyId ?? null;
  const buyer = owner == null ? state.company : companyById(state, owner);
  if (!buyer || buyer.bankrupt) return { ok: false, error: 'No such buyer company' };
  const price = r.takeoverOffer.price;
  if (price > 0 && !infiniteMoney(state) && price > buyer.money) return { ok: false, error: 'Not enough money for the takeover' };
  spend(buyer, 'property', price);
  transferRival(ctx, r, owner);
  pushNews(state, `You took over ${r.name} for ${price}.`, 'good', undefined, undefined, 'company');
  return { ok: true, price };
}

/**
 * Move everything a rival owns to the player (vehicles, roads, stations, depots, HQ, cash, loan) and close
 * the rival. The price is paid by the caller (takeover offer or the 4th share, see simulation/company/shares.js).
 */
export function transferRival(ctx, r, newOwnerId = null) {
  const { state } = ctx;
  const target = newOwnerId == null ? state.company : (companyById(state, newOwnerId) || state.company);
  const toHost = newOwnerId == null;
  for (const v of state.vehicles) {
    if (v.ownerId === r.id) {
      if (toHost) delete v.ownerId;
      else {
        v.ownerId = newOwnerId;
        if (Array.isArray(target.vehicles) && !target.vehicles.includes(v.id)) target.vehicles.push(v.id);
      }
    }
  }
  // the rival's own roads and rail become the acquirer's (their upkeep follows the tile owner)
  for (const t of state.map.tiles) {
    if (t.owner === 'rival' && t.rivalId === r.id) {
      if (toHost) { t.owner = 'company'; delete t.rivalId; }
      else { t.rivalId = newOwnerId; }
    }
  }
  for (const st of state.stations) {
    if (st.ownerId === r.id) {
      if (toHost) delete st.ownerId;
      else {
        st.ownerId = newOwnerId;
        if (Array.isArray(target.stations) && !target.stations.includes(st.id)) target.stations.push(st.id);
      }
    }
  }
  for (const d of state.depots) {
    if (d.ownerId === r.id) {
      if (toHost) delete d.ownerId;
      else {
        d.ownerId = newOwnerId;
        if (Array.isArray(target.depots) && !target.depots.includes(d.id)) target.depots.push(d.id);
      }
    }
  }
  // the rival's HQ: the acquirer keeps it when they have none; otherwise it is removed (one HQ per company)
  if (r.hq && !target.hq) {
    target.hq = r.hq;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tx = r.hq.x + dx;
        const ty = r.hq.y + dy;
        if (!inBounds(state.map, tx, ty)) continue;
        const t = getTile(state.map, tx, ty);
        if (t && t.building && t.building.type === 'hq' && t.building.level != null) {
          t.owner = toHost ? null : 'rival';
          if (toHost) delete t.rivalId;
          else t.rivalId = newOwnerId;
        }
      }
    }
  } else removeHQ(state, r.id);
  delete r.hq;
  // the rival's cash moves with its sign: a negative balance is an assumption of its debt
  if (r.money >= 0) earn(target, r.money, 'income');
  else spend(target, 'property', -r.money);
  target.loan = (target.loan || 0) + (r.loan || 0);
  r.money = 0; r.loan = 0;
  r.bankrupt = true; r.taken = true; r.vehicles = []; r.stations = []; r.depots = []; r.routes = [];
  delete r.takeoverOffer;
  delete r.playerShares;
  delete r.sharesByOwner;
}

/**
 * Wind up a bankrupt rival: its vehicles and stations/depots are removed (no refund), the tiles are
 * cleared to plain road, and the company stays listed as bankrupt. News tells the player.
 */
function windUp(ctx, r) {
  if (!r || r.isHuman) return;
  const { state } = ctx;
  r.bankrupt = true;
  for (const v of state.vehicles) {
    if (v.ownerId === r.id) clearVehicleReservations(state, v);
  }
  state.vehicles = state.vehicles.filter((v) => v.ownerId !== r.id);
  for (const st of state.stations.filter((s) => s.ownerId === r.id)) {
    for (const p of st.tiles) {
      const t = getTile(state.map, p.x, p.y);
      if (t.building && t.building.stationId === st.id) { t.building = null; t.owner = null; delete t.rivalId; }
    }
  }
  state.stations = state.stations.filter((s) => s.ownerId !== r.id);
  for (const d of state.depots.filter((q) => q.ownerId === r.id)) {
    const t = getTile(state.map, d.x, d.y);
    if (t.building && t.building.depotId === d.id) { delete t[t.building.kind]; t.building = null; t.owner = null; delete t.rivalId; }
  }
  state.depots = state.depots.filter((q) => q.ownerId !== r.id);
  for (const t of state.map.tiles) {
    if (!t) continue;
    if (t.owner === 'rival' && t.rivalId === r.id) {
      t.owner = null;
      delete t.rivalId;
      if (t.rail) {
        delete t.rail;
        delete t.signal;
        delete t.elec;
        delete t.trk;
        delete t.electrified;
      }
      if (t.road) delete t.road;
    } else if (t.rivalId === r.id) {
      delete t.rivalId;
    }
  }
  r.vehicles = []; r.stations = []; r.depots = []; r.routes = [];
  r.playerShares = 0;
  delete r.sharesByOwner;
  removeHQ(state, r.id);
  delete r.takeoverOffer;
  r.stats = { profit: 0, vehicles: 0 };
  r.companyValue = r.money - (r.loan || 0);
  pushNews(state, `${r.name} has gone bankrupt and been wound up.`, 'bad', undefined, undefined, 'company');
}

/** Index of the road component of the town's core (-1 if the core has no road). */
function townComponent(state, labels, town) {
  const { map } = state;
  const R = TOWN_CORE_RADIUS;
  for (let y = town.y - R; y <= town.y + R; y++) {
    for (let x = town.x - R; x <= town.x + R; x++) {
      if (!inBounds(map, x, y)) continue;
      if (getTile(map, x, y).road) return labels[y * map.width + x];
    }
  }
  return -1;
}

/** True when a station (of any owner) already serves the town centre. */
function townServed(state, town) {
  return state.stations.some((st) => manhattan(st.x, st.y, town.x, town.y) <= SERVED_RADIUS);
}

/**
 * Best unserved, road-connected town pair 15..40 apart: highest combined population, then lowest id.
 * @returns {[object, object]|null}
 */
function pickTownPair(state) {
  const labels = labelComponentsAll(state.map, 'road');
  const cands = state.towns.filter((t) => !townServed(state, t))
    .map((t) => ({ t, comp: townComponent(state, labels, t) }))
    .filter((c) => c.comp >= 0);
  let best = null, bestScore = -1;
  for (let i = 0; i < cands.length; i++) {
    for (let j = i + 1; j < cands.length; j++) {
      const a = cands[i], b = cands[j];
      if (a.comp !== b.comp) continue;
      const d = manhattan(a.t.x, a.t.y, b.t.x, b.t.y);
      if (d < ROUTE_MIN_DIST || d > ROUTE_MAX_DIST) continue;
      const score = (a.t.population || 0) + (b.t.population || 0);
      if (score > bestScore) { bestScore = score; best = [a.t, b.t]; }
    }
  }
  return best;
}

/** Houses within the bus catchment of a tile (more houses = more passengers). */
function housesAround(state, x, y) {
  const map = state.map, R = CATCHMENT.bus;
  let n = 0;
  for (let yy = y - R; yy <= y + R; yy++) {
    for (let xx = x - R; xx <= x + R; xx++) {
      if (!inBounds(map, xx, yy)) continue;
      const b = getTile(map, xx, yy).building;
      if (b && b.type === 'house') n++;
    }
  }
  return n;
}

/**
 * Bus stop on a straight road tile of the town's road network (component `comp`) that covers the most
 * houses; ties go to the first tile in row-major order.
 */
function pickStop(state, town, labels, comp, exclude = null) {
  const map = state.map;
  const R = TOWN_CORE_RADIUS;
  let best = null, bestHouses = -1;
  for (let y = town.y - R; y <= town.y + R; y++) {
    for (let x = town.x - R; x <= town.x + R; x++) {
      if (!inBounds(map, x, y)) continue;
      const t = getTile(map, x, y);
      if (!t.road || t.rail || t.building || !straightAxis(t.road) || labels[y * map.width + x] !== comp) continue;
      if (exclude && exclude.has(y * map.width + x)) continue;
      const h = housesAround(state, x, y);
      if (h > bestHouses) { bestHouses = h; best = { x, y }; }
    }
  }
  return best;
}

/** Commit a preflighted bus stop spot; @returns {object|null} the station record. */
function placeStop(ctx, spot, owner) {
  const { state } = ctx;
  const r = buildRoadStop(ctx, spot.x, spot.y, 'bus', { owner });
  if (!r.ok) return null;
  return findStation(state, r.stationId);
}

/**
 * Road depot spot on empty land next to a road of network `comp`, dry-run with its cost. `stops` are the bus
 * stop spots the route commits first: the depot may not sit on one, nor exit into one (buildDepot's
 * exitFacesStopSide refuses that, and a refused depot rolls the whole route back). Mirrors aiFreight.truckDepotSpot.
 */
function depotSpot(ctx, town, owner, labels, comp, stops = []) {
  const { state } = ctx;
  const map = state.map;
  const stopTiles = new Set(stops.map((p) => p.y * map.width + p.x));
  const R = 8;
  for (let y = town.y - R; y <= town.y + R; y++) {
    for (let x = town.x - R; x <= town.x + R; x++) {
      if (!inBounds(map, x, y)) continue;
      if (stopTiles.has(y * map.width + x)) continue;
      const t = getTile(map, x, y);
      if (t.road || t.rail || t.building || t.terrain === 'water') continue;
      for (const d of DIRS) {
        const nx = x + d.dx, ny = y + d.dy;
        if (!inBounds(map, nx, ny) || !getTile(map, nx, ny).road) continue;
        if (stopTiles.has(ny * map.width + nx)) continue;
        if (labels[ny * map.width + nx] !== comp) continue;
        // the exit must join the road: the neighbour takes the bit (or already has it) without a crossing
        const nt = getTile(map, nx, ny);
        if (!(nt.road & OPPOSITE[d.bit]) && canAddBits(nt, 'road', OPPOSITE[d.bit])) continue;
        const dry = buildDepot(ctx, x, y, 'road', d.bit, { owner, dryRun: true });
        if (dry.ok) return { x, y, dir: d.bit, cost: dry.cost };
      }
    }
  }
  return null;
}

/** Commit a preflighted road depot spot. @returns {object|null} the depot record. */
function placeDepot(ctx, spot, owner) {
  const { state } = ctx;
  const r = buildDepot(ctx, spot.x, spot.y, 'road', spot.dir, { owner });
  if (!r.ok) return null;
  return state.depots.find((q) => q.id === r.depotId) || null;
}

/** Build one route for the rival: stops in both towns, a depot, 2 buses on the two stops. */
export function buildRoute(ctx, r) {
  const { state } = ctx;
  const pair = pickTownPair(state);
  if (!pair) return false;
  const [ta, tb] = pair;
  const owner = r.id;
  const labels = labelComponentsAll(state.map, 'road');
  const comp = townComponent(state, labels, ta);
  const models = listModels(state, 'bus', r.id).sort((a, b) => b.capacity - a.capacity || (a.id < b.id ? -1 : 1));
  const model = models[0];
  if (!model) return false;
  const aSpot = pickStop(state, ta, labels, comp);
  const bSpot = aSpot && pickStop(state, tb, labels, comp, new Set([aSpot.y * state.map.width + aSpot.x]));
  if (!aSpot || !bSpot) return false;
  // dry runs first: both stops and the depot must be possible, and the rival must afford all three
  const aDry = buildRoadStop(ctx, aSpot.x, aSpot.y, 'bus', { owner, dryRun: true });
  if (!aDry.ok) return false;
  const bDry = buildRoadStop(ctx, bSpot.x, bSpot.y, 'bus', { owner, dryRun: true });
  if (!bDry.ok) return false;
  const dSpot = depotSpot(ctx, ta, owner, labels, comp, [aSpot, bSpot]);
  if (!dSpot) return false;
  const busCost = vehiclePrice(state, model);
  if (r.money < aDry.cost + bDry.cost + dSpot.cost + 2 * busCost) return false;
  const attempt = beginRivalAttempt(state, r, [aSpot, bSpot, { x: dSpot.x, y: dSpot.y },
    ...DIRS.map((d) => ({ x: dSpot.x + d.dx, y: dSpot.y + d.dy })),
    ...DIRS.map((d) => ({ x: aSpot.x + d.dx, y: aSpot.y + d.dy })),
    ...DIRS.map((d) => ({ x: bSpot.x + d.dx, y: bSpot.y + d.dy }))]);
  const sa = placeStop(ctx, aSpot, owner);
  const sb = sa ? placeStop(ctx, bSpot, owner) : null;
  const depot = sb ? placeDepot(ctx, dSpot, owner) : null;
  if (!sa || !sb || !depot) { rollbackRivalAttempt(attempt); return false; }
  // a stop reused from an earlier route (same town) is already listed
  for (const id of [sa.id, sb.id]) if (!r.stations.includes(id)) r.stations.push(id);
  r.depots.push(depot.id);
  const route = { a: sa.id, b: sb.id, depot: depot.id, towns: [ta.id, tb.id] };
  r.routes.push(route);
  for (let k = 0; k < 2; k++) addRouteBus(ctx, r, route);
  return true;
}

/** Buy one bus at the route's depot on its two stops and start it. */
function addRouteBus(ctx, r, route) {
  const { state } = ctx;
  const depot = state.depots.find((d) => d.id === route.depot);
  const models = listModels(state, 'bus', r.id).sort((a, b) => b.capacity - a.capacity || (a.id < b.id ? -1 : 1));
  if (!depot || !models[0]) return false;
  const b = buyVehicle(ctx, depot.id, { modelId: models[0].id }, { owner: r.id });
  if (!b.ok) return false;
  const v = b.vehicle;
  const o = setOrders(ctx, v.id, [{ stationId: route.a }, { stationId: route.b }], { owner: r.id });
  if (!o.ok) return false;
  startVehicle(ctx, v.id, { owner: r.id });
  r.vehicles.push(v.id);
  return true;
}

/** Passengers waiting at a station (all cargo). */
function waitingAt(state, id) {
  const st = findStation(state, id);
  if (!st || !st.cargo) return 0;
  let n = 0;
  for (const list of Object.values(st.cargo)) for (const p of list) n += p.amount;
  return n;
}

/** Add a bus to each route whose stops have passengers waiting and few buses (cash permitting). */
function addBuses(ctx, r) {
  const { state } = ctx;
  if (r.money < ROUTE_BUDGET / 2) return;
  for (const route of r.routes) {
    if (route.air || route.freight || route.rail || route.ship) continue; // air, freight, rail and ship routes have their own adders
    const onRoute = state.vehicles.filter((v) => v.ownerId === r.id && v.orders.length && v.orders.some((o) => o.stationId === route.a || o.stationId === route.b));
    if (onRoute.length >= MAX_BUSES_PER_ROUTE) continue;
    if (waitingAt(state, route.a) + waitingAt(state, route.b) < WAITING_FOR_BUS) continue;
    if (onRoute.some((v) => v.state === 'lost')) continue;
    addRouteBus(ctx, r, route);
    return; // one purchase per month keeps the rival's cash for other needs
  }
}

/** The rival company record for a stamped entity (null for the player). */
function ownerOf(state, entity) {
  return entity && entity.ownerId != null ? companyById(state, entity.ownerId) : null;
}
