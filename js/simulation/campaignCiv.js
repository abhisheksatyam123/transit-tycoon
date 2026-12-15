/**
 * Singularity campaign <-> Civ-RTS bridge. There is one game: the 10,000-year campaign (state.history10k) runs the
 * Civ-RTS layer (factions, villagers, buildings, armies) on the same map. This module keeps the two halves in step:
 *  - the player's civilization is founded on the campaign's first settlement, with no anachronistic starter
 *    chariot / bus / train (it is 8000 BCE);
 *  - one era clock: the campaign era (history10k) sets the player faction's Civ era, the Civ "advance era"
 *    button does not run ahead of history;
 *  - cargo carts deliver to the settlement also fill the civilization's stockpile.
 */
import { CIV_ERAS } from '../config/civRtsEras.js';
import { getCivFaction } from './civUnits.js';
import { campaignActive, FOOD_VALUE } from './campaignIndustries.js';

/** Campaign era id (js/config/history10k.js) -> Civ era index (js/config/civRtsEras.js). */
export const HISTORY_TO_CIV_ERA = Object.freeze({
  neolithic_wilderness: 0, // Stone Age
  bronze_iron_age: 2, // Bronze Age + Iron & Classical (Medieval is reached by research inside this span)
  industrial_revolution: 4, // Industrial & Steam
  modern_logistics: 5, // Modern Oil & Electric
  silicon_robotics: 6, // Silicon & Information
  singularity_epoch: 7, // AI & Singularity
});

/** Settlement cargo -> Civ stockpile resource. Food cargos use FOOD_VALUE (processed food counts double). */
const CARGO_TO_STOCK = Object.freeze({ WOOD: 'wood', STON: 'stone', IORE: 'iron', BMAT: 'stone', GOOD: 'gold' });

/**
 * Share of the player civilization's science GAINED in a month that becomes campaign research points.
 * A normal Stone Age start runs one civic centre (~7.69 science/day, ~231/month for a 30-day month).
 * The first paid era-0 campaign tech, Agriculture & Oxen, costs 5 RP (Jungle Clearing & Fire is free),
 * so 0.0025 gives ~0.58 RP/month and makes it affordable after roughly 9 game months — inside the
 * 6-12 month window — without having to touch the Civ stockpile (Civ techs still spend science).
 */
export const CIV_SCIENCE_TO_RP = 0.0025;

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Convert the player civilization's science gained since the last monthly tick into campaign research
 * points. Tracks the last-seen science per faction on `state.history10k.civScienceSeen` so spending
 * science (Civ techs) only lowers the baseline and never causes negative research. Does not remove
 * science from the Civ stockpile.
 * @returns {number} campaign research points added this month
 */
export function feedCampaignResearchFromCivScience(state) {
  if (!campaignCivActive(state)) return 0;
  const f = playerFaction(state);
  const h10 = state.history10k;
  if (!f || !h10) return 0;
  if (!h10.civScienceSeen || typeof h10.civScienceSeen !== 'object' || Array.isArray(h10.civScienceSeen)) {
    h10.civScienceSeen = {};
  }
  const key = String(f.id ?? 'player');
  const science = Math.max(0, Number(f.stockpile?.science) || 0);
  const seenRaw = Number(h10.civScienceSeen[key]);
  const seen = Number.isFinite(seenRaw) && seenRaw >= 0 ? seenRaw : 0;
  const gainedScience = Math.max(0, science - seen);
  h10.civScienceSeen[key] = science;
  const gainedRp = round2(gainedScience * CIV_SCIENCE_TO_RP);
  if (gainedRp > 0) {
    h10.researchPoints = round2((Number(h10.researchPoints) || 0) + gainedRp);
    if (h10.campaign && typeof h10.campaign === 'object') {
      h10.campaign.researchPerMonth = round2((Number(h10.campaign.researchPerMonth) || 0) + gainedRp);
    }
  }
  return gainedRp;
}

/** True when the Civ-RTS layer runs inside the campaign. */
export function campaignCivActive(state) {
  return campaignActive(state) && !!state.settings?.civRtsMode;
}

/** Bootstrap options for the player's civilization on the campaign map. */
export function campaignCivBootstrapOpts(state, base = {}) {
  const home = (state.towns || [])[0];
  const opts = { seedChariot: false, skipTransitSeed: true, rivalCount: 1, ...base };
  if (home && !opts.anchor) opts.anchor = { x: home.x + 3, y: home.y + 3 };
  if (home && !opts.playerName) opts.playerName = home.name;
  return opts;
}

function playerFaction(state) {
  const fs = Array.isArray(state.civFactions) ? state.civFactions : [];
  return fs.find((f) => f && f.isPlayer) || getCivFaction(state, 1) || null;
}

/** Civ era index the campaign currently allows for the player. */
export function campaignCivEraIndex(state) {
  const id = state?.history10k?.eraId;
  return Object.prototype.hasOwnProperty.call(HISTORY_TO_CIV_ERA, id) ? HISTORY_TO_CIV_ERA[id] : 0;
}

/**
 * Bring the player faction up to the campaign era. Returns the new era name when it changed, else null.
 * Never moves a faction backwards.
 */
export function syncCampaignCivEra(state) {
  if (!campaignCivActive(state)) return null;
  const f = playerFaction(state);
  if (!f) return null;
  const h10 = state.history10k;
  if (h10) {
    if (typeof h10.researchPoints !== 'number' || !Number.isFinite(h10.researchPoints)) h10.researchPoints = 0;
    if (!h10.civScienceSeen || typeof h10.civScienceSeen !== 'object' || Array.isArray(h10.civScienceSeen)) {
      h10.civScienceSeen = {};
    }
    const scienceKey = String(f.id ?? 'player');
    if (!Number.isFinite(Number(h10.civScienceSeen[scienceKey]))) {
      h10.civScienceSeen[scienceKey] = Math.max(0, Number(f.stockpile?.science) || 0);
    }
  }
  const target = Math.min(campaignCivEraIndex(state), CIV_ERAS.length - 1);
  if ((Number(f.eraIndex) || 0) >= target) return null;
  const era = CIV_ERAS[target];
  f.eraIndex = target;
  f.eraId = era?.id ?? 'era_' + target;
  state.civTerritoryDirty = true;
  return era?.name ?? f.eraId;
}

/** Block the player's own "advance era" from running ahead of the campaign era (rivals are unaffected). */
export function campaignCivEraBlock(state, factionId) {
  if (!campaignCivActive(state)) return null;
  const f = playerFaction(state);
  if (!f || f.id !== factionId) return null;
  if ((Number(f.eraIndex) || 0) + 1 > campaignCivEraIndex(state)) {
    return { ok: false, reason: 'era_follows_history', message: 'Your civilization advances with history: research the campaign techs to reach the next era.' };
  }
  return null;
}

/** A cart delivery to the settlement also fills the player civilization's stockpile. */
export function creditCampaignCivStockpile(state, cargoId, amount) {
  if (!campaignCivActive(state) || !(amount > 0)) return;
  const f = playerFaction(state);
  if (!f) return;
  if (!f.stockpile || typeof f.stockpile !== 'object') f.stockpile = {};
  const food = FOOD_VALUE[cargoId];
  const key = food ? 'food' : CARGO_TO_STOCK[cargoId];
  if (!key) return;
  f.stockpile[key] = (Number(f.stockpile[key]) || 0) + amount * (food || 1);
}
