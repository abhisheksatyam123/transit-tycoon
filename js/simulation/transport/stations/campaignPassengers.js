/**
 * Campaign (history10k) passenger and mail production from real settlements.
 *
 * The campaign town has `houses: []` (loco homes never grow there): its people live in the
 * Civ-RTS housing buildings and in the settlement population itself. This module feeds the
 * existing OpenTTD-style town cargo path once per production chunk (days 1, 8, 15, 22):
 *  - total passengers = settlement population / 3 per month, mail = population / 15 when the
 *    era has an unlocked mail carrier (same OpenTTD rates as simulation/city/tileManager.js houses),
 *    scaled by townCargoScale and the city-events passenger multiplier;
 *  - the settlement's monthly total is split over its completed homes (civ housing + civic
 *    centre) by residents, so each stopped-at home is a source at that building's footprint;
 *  - delivery uses the normal station catchment index, per-cargo rating (servingStations) and
 *    the normal cargo packet/split/destination path (deliverToStations), exactly like houses.
 *
 * Not counted twice: the total comes from `town.population`, which already tracks the
 * villagers (syncCampaignTownPopulationFromVillagers), not from `state.civUnits` again, and
 * individual citizens boarded by civTransitBridge (`splineNet.vehicles[].passengers` /
 * `vehicle.passengerIds`) are neither read nor credited here. Those are the same people,
 * drawn/boarded individually in Civ-RTS mode; this is their aggregate fare cargo.
 *
 * With one settlement the useful line is inside it: home districts (housing buildings) to the
 * town centre/workplaces (civ workplaces and campaign industries); a bus from the housing stop
 * to an industry stop also credits commuter seats (recordIndustryCommuters on unload), which
 * staffs an industry beyond CAMPAIGN_WALK_RADIUS. With several settlements the same rule
 * produces at each town's homes and accepts at each town, so lines between towns work too.
 */
import { campaignActive } from '../../industry/campaignIndustries.js';
import {
  CAMPAIGN_PASSENGERS_PER_POP,
  CAMPAIGN_MAIL_PER_POP,
  campaignMailCarrierAvailable,
  campaignHomeWeight,
  isCampaignHomeBuilding,
} from './campaignTransitCargo.js';
import { servingStations, splitToStations } from './cargo.js';
import { getSetting } from '../../core/settings.js';
import { getCityEventMultipliers } from '../../city/cityEvents.js';
import { manhattan } from '../../core/state.js';

/** Days of the month on which a quarter of the monthly production is delivered. */
export const CAMPAIGN_CARGO_DAYS = Object.freeze([1, 8, 15, 22]);

/** Nearest town to a point (first town wins ties), or null. */
function nearestCampaignTown(towns, x, y) {
  let best = null, bestD = Infinity;
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t) continue;
    const d = manhattan(t.x, t.y, x, y);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}

/** Split `total` over weights using cumulative floors (sum equals total, deterministic). */
function splitByWeights(total, weights) {
  const out = new Array(weights.length);
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += weights[i];
  let cum = 0, prev = 0;
  for (let i = 0; i < weights.length; i++) {
    cum += weights[i];
    const cur = Math.floor((total * cum) / sum);
    out[i] = cur - prev;
    prev = cur;
  }
  return out;
}

/** Chunk `chunk` (0..3) of `monthly`, split by cumulative floors so the four chunks sum to it. */
function chunkOfMonthly(monthly, chunk) {
  return Math.floor((monthly * (chunk + 1)) / 4) - Math.floor((monthly * chunk) / 4);
}

/** Scale a monthly amount by townCargoScale (percent) and optional demand multiplier. */
function scaleAmount(state, amount, extraMul) {
  if (!(amount > 0)) return 0;
  const scale = Number(getSetting(state, 'townCargoScale'));
  if (Number.isFinite(scale) && scale !== 100) amount = Math.max(0, Math.round((amount * scale) / 100));
  if (extraMul !== 1) amount = Math.max(0, Math.round(amount * extraMul));
  return amount;
}

/**
 * Offer `amount` units to the serving stations, scaled by the best rating. The hundredths the
 * rounding leaves over are carried in `station.campaignCarry[cargo]` (saved; absent means 0), so
 * small amounts add up instead of rounding to nothing.
 * @returns {number} amount the stations accepted
 */
function deliverCampaignCargo(state, stations, cargoId, amount, sx, sy) {
  const best = stations[0];
  const carry = Number(best.campaignCarry?.[cargoId]) || 0;
  const total = amount * (best.rating[cargoId] ?? 50) + carry;
  const rest = total % 100;
  if (rest !== carry) {
    if (!best.campaignCarry) best.campaignCarry = {};
    best.campaignCarry[cargoId] = rest;
  }
  return splitToStations(state, stations, cargoId, (total - rest) / 100, sx, sy);
}

/** True when the settlement's civ layer has nobody left: no living unit of the player faction. */
function nobodyAlive(state) {
  if (!state.settings?.civRtsMode) return false;
  const player = (state.civFactions || []).find((f) => f && f.isPlayer);
  if (!player) return false;
  return !(state.civUnits || []).some((u) => u && u.factionId === player.id && u.action !== 'dead' && u.hp > 0);
}

/** Map tile indices under a building. */
function footprint(b, width, height) {
  const w = Math.max(1, Number(b.w) || 1), h = Math.max(1, Number(b.h) || 1);
  const tiles = [];
  for (let dy = 0; dy < h; dy++) {
    const ty = b.y + dy;
    if (ty < 0 || ty >= height) continue;
    for (let dx = 0; dx < w; dx++) {
      const tx = b.x + dx;
      if (tx < 0 || tx >= width) continue;
      tiles.push(ty * width + tx);
    }
  }
  return tiles;
}

/**
 * Deliver this day's campaign settlement passengers/mail.
 * Called by simulation/city/tileManager.js on the production days with its current coverage index.
 * @param {object} game { state, rng, ... } (rng unused: production is deterministic)
 * @param {Map<number, number[]>} coverage tile index -> station ids (buildCoverage)
 * @returns {{ passengers: number, mail: number, deliveredPassengers: number, deliveredMail: number }}
 */
export function distributeCampaignPassengers(game, coverage) {
  const out = { passengers: 0, mail: 0, deliveredPassengers: 0, deliveredMail: 0 };
  const state = game && game.state;
  if (!state || !coverage || !campaignActive(state)) return out;
  const stations = state.stations;
  if (!Array.isArray(stations) || stations.length === 0) return out;
  const towns = Array.isArray(state.towns) ? state.towns : [];
  if (towns.length === 0) return out;
  const day = state.date ? Number(state.date.day) : 0;
  const chunk = CAMPAIGN_CARGO_DAYS.indexOf(day);
  if (chunk < 0) return out;

  const map = state.map;
  const width = map.width, height = map.height;
  const mailAvailable = campaignMailCarrierAvailable(state);
  const eventPassMul = getCityEventMultipliers(state).passengerDemandMul;

  // Homes (completed civ housing + civic centre) grouped by their nearest settlement.
  const homesByTown = new Map();
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isCampaignHomeBuilding(b)) continue;
    const w = Math.max(1, Number(b.w) || 1), h = Math.max(1, Number(b.h) || 1);
    const cx = b.x + w * 0.5, cy = b.y + h * 0.5;
    const town = nearestCampaignTown(towns, cx, cy);
    if (!town) continue;
    let list = homesByTown.get(town.id);
    if (!list) { list = []; homesByTown.set(town.id, list); }
    list.push({ b, weight: campaignHomeWeight(b) });
  }

  for (let ti = 0; ti < towns.length; ti++) {
    const town = towns[ti];
    if (!town) continue;
    const pop = Math.max(0, Number(town.population) || 0);
    let passMonthly = scaleAmount(state, Math.floor(pop * CAMPAIGN_PASSENGERS_PER_POP), eventPassMul);
    let mailMonthly = mailAvailable
      ? scaleAmount(state, Math.floor(pop * CAMPAIGN_MAIL_PER_POP), 1)
      : 0;

    let homes = homesByTown.get(town.id);
    if (!homes || homes.length === 0) {
      // The player's settlement with no home left and nobody alive produces nothing.
      if (ti === 0 && nobodyAlive(state)) continue;
      // Settlement with no standing civ home yet: its people still live around the town centre.
      homes = [{ b: { x: town.x, y: town.y, w: 1, h: 1, centre: true }, weight: 1 }];
    }
    const weights = homes.map((h) => h.weight);
    const passPerHome = splitByWeights(passMonthly, weights);
    const mailPerHome = mailMonthly > 0 ? splitByWeights(mailMonthly, weights) : null;

    // Homes served by the same stations are pooled: the result must not depend on how many
    // homes the same people are spread over. A pool is sent from its first home.
    const pools = new Map();
    const pool = (cargoId, tiles, sx, sy, amount) => {
      if (!(amount > 0)) return;
      const stops = servingStations(state, coverage, tiles, cargoId, sx, sy);
      if (stops.length === 0) return;
      const key = cargoId + ':' + stops.map((st) => st.id).sort((p, q) => p - q).join(',');
      const entry = pools.get(key);
      if (entry) entry.amount += amount;
      else pools.set(key, { cargoId, stops, sx, sy, amount });
    };

    for (let i = 0; i < homes.length; i++) {
      const b = homes[i].b;
      const tiles = footprint(b, width, height);
      if (tiles.length === 0) continue;
      const sx = b.x + (Math.max(1, Number(b.w) || 1) >> 1);
      const sy = b.y + (Math.max(1, Number(b.h) || 1) >> 1);
      const passChunk = chunkOfMonthly(passPerHome[i], chunk);
      if (passChunk > 0) {
        town.passengersThisMonth = (Number(town.passengersThisMonth) || 0) + passChunk;
        out.passengers += passChunk;
        pool('PASS', tiles, sx, sy, passChunk);
      }
      if (mailPerHome) {
        const mailChunk = chunkOfMonthly(mailPerHome[i], chunk);
        if (mailChunk > 0) {
          town.mailThisMonth = (Number(town.mailThisMonth) || 0) + mailChunk;
          out.mail += mailChunk;
          pool('MAIL', tiles, sx, sy, mailChunk);
        }
      }
    }

    for (const { cargoId, stops, sx, sy, amount } of pools.values()) {
      const moved = deliverCampaignCargo(state, stops, cargoId, amount, sx, sy);
      if (cargoId === 'PASS') {
        town.transportedThisMonth = (Number(town.transportedThisMonth) || 0) + moved;
        out.deliveredPassengers += moved;
      } else {
        out.deliveredMail += moved;
      }
    }
  }
  return out;
}
