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
