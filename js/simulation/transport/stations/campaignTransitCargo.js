/**
 * Campaign passenger/mail rules for settlements (scenario human_history_10k).
 *
 * The campaign settlement has no OpenTTD town houses: people live in the Civ-RTS housing
 * buildings (mud huts, timber houses, ...; the civic centre also houses residents) and work
 * in the other completed civ buildings and in the funded campaign industries. These helpers
 * say which tiles those places are, which of them accept arriving passengers/mail, and
 * whether the current era has any mail carrier at all.
 *
 * Pure simulation helpers (no DOM), imported by stations.js for acceptance and by
 * campaignPassengers.js for production, so both sides use the same rules without a cycle.
 */
import { CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { ALL_VEHICLES } from '../../../config/transport/vehicles.js';
import { currentHistory10kEra, minHistoryEraForVehicle } from '../../../config/transport/historicalVehicles.js';
import { campaignActive } from '../../industry/campaignIndustries.js';

/** Monthly passengers generated per person of settlement population (OpenTTD house rate pop/3). */
export const CAMPAIGN_PASSENGERS_PER_POP = 1 / 3;
/** Monthly mail generated per person of settlement population (OpenTTD house rate pop/15). */
export const CAMPAIGN_MAIL_PER_POP = 1 / 15;
/** Tiles around a settlement centre, civ building or campaign industry whose stop accepts PASS/MAIL. */
export const CAMPAIGN_STOP_AREA_RADIUS = 4;

/** Era-indexed cache of "does an unlocked vehicle model carry MAIL?" (history10k eras are fixed). */
const mailEraCache = [];

/**
 * True when the current historical era offers at least one mail-carrying vehicle model.
 * @param {object} state
 * @returns {boolean}
 */
export function campaignMailCarrierAvailable(state) {
  if (!campaignActive(state)) return false;
  const era = currentHistory10kEra(state);
  const idx = era ? era.index : 0;
  if (mailEraCache[idx] !== undefined) return mailEraCache[idx];
  let ok = false;
  for (let i = 0; i < ALL_VEHICLES.length; i++) {
    const m = ALL_VEHICLES[i];
    if (!m || !Array.isArray(m.cargos) || !m.cargos.includes('MAIL')) continue;
    if (minHistoryEraForVehicle(m) <= idx) { ok = true; break; }
  }
  mailEraCache[idx] = ok;
  return ok;
}

/**
 * A completed civ building where people live: housing categories plus the civic centre
 * (it has residents/popCap and is the first settlement building).
 * @param {object} b civBuilding
 * @returns {boolean}
 */
export function isCampaignHomeBuilding(b) {
  if (!b || !b.completed || !(Number(b.hp) > 0)) return false;
  const def = CIV_BUILDING_BY_ID[b.typeId];
  if (!def) return false;
  return def.category === 'housing' || def.id === 'civic_center';
}

/**
 * Relative share of a home's residents used to spread a settlement's passengers over its homes.
 * @param {object} b completed civBuilding
 * @returns {number} positive weight
 */
export function campaignHomeWeight(b) {
  const def = CIV_BUILDING_BY_ID[b.typeId];
  const w = Number(b.maxResidents) || Number(def && (def.popCap || def.residents)) || 1;
  return Math.max(1, w);
}

/** Tile (x, y) lies within CAMPAIGN_STOP_AREA_RADIUS of a rectangle. */
function nearRect(x, y, rx, ry, rw, rh, r) {
  return x >= rx - r && x <= rx + rw - 1 + r && y >= ry - r && y <= ry + rh - 1 + r;
}

/**
 * PASS (and MAIL, only when a carrier exists in this era) acceptance (eighths) that the
 * campaign adds to a tile near where people live or work, or null when the tile is not
 * in such an area. Used by tileAcceptance so stations near homes, civ workplaces, campaign
 * industries and the settlement centre accept passengers instead of only goods.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @returns {{PASS:number, MAIL?:number}|null}
 */
export function campaignTransitAcceptance(state, x, y) {
  if (!campaignActive(state)) return null;
  const r = CAMPAIGN_STOP_AREA_RADIUS;
  let near = false;
  const towns = state.towns || [];
  for (let i = 0; i < towns.length && !near; i++) {
    const t = towns[i];
    if (t && Math.abs(t.x - x) <= r && Math.abs(t.y - y) <= r) near = true;
  }
  const buildings = state.civBuildings || [];
  for (let i = 0; i < buildings.length && !near; i++) {
    const b = buildings[i];
    if (!b || !b.completed || !(Number(b.hp) > 0)) continue;
    const w = Math.max(1, Number(b.w) || 1), h = Math.max(1, Number(b.h) || 1);
    if (nearRect(x, y, b.x, b.y, w, h, r)) near = true;
  }
  if (!near) {
    const inds = state.industries || [];
    for (let i = 0; i < inds.length; i++) {
      const ind = inds[i];
      if (!ind) continue;
      const w = Math.max(1, Number(ind.w) || 3), h = Math.max(1, Number(ind.h) || 3);
      if (nearRect(x, y, ind.x, ind.y, w, h, r)) { near = true; break; }
    }
  }
  if (!near) return null;
  return campaignMailCarrierAvailable(state) ? { PASS: 8, MAIL: 8 } : { PASS: 8 };
}
