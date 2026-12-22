/**
 * Campaign transport options query (R14): what the current 10,000-year era allows, what comes next and why
 * something is locked. Pure read of state + the one unlock table (config/progression/unlocks.js); never mutates `state`.
 * The HUD Transport menu uses it; multiplayer commands enforce the same table in simulation (unlocks.js).
 */
import { UNLOCKS } from '../../config/progression/unlocks.js';
import { HISTORY_10K_ERAS } from '../../config/progression/history10k.js';
import { ROAD_TYPES } from '../../config/transport/roadTypes.js';
import { RAIL_TYPES } from '../../config/transport/railTypes.js';
import { BRIDGE_TYPES } from '../../config/transport/bridges.js';
import { MODEL_BY_ID } from '../../config/transport/vehicles.js';
import { featureOn } from '../../config/features.js';
import { modelAvailable } from '../transport/vehicles/vehicles.js';
import { AIRPORT_TYPES } from '../transport/air/airportTypes.js';
import { ROAD_SURFACES } from '../transport/road/roadSurface.js';
import {
  progressionOf,
  campaignEraIndex,
  unlockEntry,
  unlockRefusal,
  campaignUnlockRequirement,
  formatCampaignEraYear,
} from './unlocks.js';

/** Static names for table categories that have no registry object of their own. */
const EXTRA_NAMES = Object.freeze({
  'signal:block': 'Block signal',
  'signal:oneway': 'One-way signal',
  'signal:path': 'Path signal',
  'signal:entry': 'Entry pre-signal',
  'signal:exit': 'Exit pre-signal',
  'signal:combo': 'Combo pre-signal',
  'station:rail': 'Rail station',
  'stop:truck': 'Truck / cart stop',
  'stop:bus': 'Bus stop',
  'stop:tram': 'Tram stop',
  'depot:road': 'Road / cart depot',
  'depot:rail': 'Rail depot',
  'depot:ship': 'Ship depot',
  'depot:air': 'Aircraft hangar',
  'tunnel:rail': 'Rail tunnel',
  'tunnel:road': 'Road tunnel',
  'viaduct:rail': 'Rail viaduct',
  'viaduct:road': 'Road viaduct',
  'tram:track': 'Tram track',
  'metro:track': 'Metro (electrified rail)',
  'water:canal': 'Canal',
  'water:lock': 'Canal lock',
  'dock:dock': 'Dock',
  'dock:depot': 'Ship depot',
  'dock:buoy': 'Buoy',
});

/** Refusals the purchase/build commands add on top of the table (opt-in models, switched-off trams). */
function purchaseBlock(state, category, id) {
  if (progressionOf(state) !== 'campaign') return null;
  if ((category === 'tram' || (category === 'stop' && id === 'tram')) && !featureOn('trams')) return 'Trams are disabled';
  const model = category === 'vehicle' ? MODEL_BY_ID[id] : null;
  // wagons: the purchase and add-wagon commands apply no opt-in rule to them
  if (!model || model.kind === 'wagon' || model.primitive || model.animal || modelAvailable(state, model)) return null;
  if (model.kind === 'tram') return 'Trams are disabled';
  return 'Not available in this game (needs its own track, setting or climate)';
}

/** Display name of a table entry. */
function itemName(category, id) {
  const key = category + ':' + id;
  if (category === 'road') { const t = ROAD_TYPES.find((r) => r.id === id); if (t) return t.name; }
  if (category === 'surface') { const t = ROAD_SURFACES.find((s) => s.id === id); if (t) return t.name; }
  if (category === 'rail') { const t = RAIL_TYPES[id]; if (t) return t.name + ' track'; if (id === '1') return 'Electrified rail'; }
  if (category === 'bridge') { const t = BRIDGE_TYPES.find((b) => b.id === id); if (t) return t.name + ' bridge'; }
  if (category === 'airport') { const t = AIRPORT_TYPES[id]; if (t) return t.name; }
  if (category === 'vehicle') { const t = MODEL_BY_ID[id]; if (t) return t.name; }
  return EXTRA_NAMES[key] || key;
}

function eraInfo(index) {
  const e = HISTORY_10K_ERAS[index];
  if (!e) return null;
  return { index: e.index, id: e.id, name: e.name, startYear: e.startYear, endYear: e.endYear, fromYearLabel: e.index === 0 ? 'start' : formatCampaignEraYear(e.startYear) };
}

/**
 * Transport options for the current campaign era (or the active progression outside the campaign).
 *
 * @param {object} state game state
 * @returns {{
 *   active: boolean,
 *   progression: string,
 *   era: object|null,
 *   nextEra: object|null,
 *   available: object[],
 *   next: object[],
 *   locked: object[],
 *   items: object[]
 * }}
 * Each item: { key, category, id, name, era: number|null, eraName: string|null, unlocked: boolean,
 *              reason: string|null, requirement: object|null, inNextEra: boolean }
 */
export function campaignTransportOptions(state) {
  const progression = progressionOf(state);
  const active = progression === 'campaign';
  const curIdx = active ? campaignEraIndex(state) : -1;
  const era = active ? eraInfo(curIdx) : null;

  const items = [];
  for (const key of Object.keys(UNLOCKS)) {
    const entry = unlockEntry(...splitKey(key));
    if (!entry || typeof entry.era !== 'number') continue;
    const at = key.indexOf(':');
    const category = key.slice(0, at);
    const id = key.slice(at + 1);
    const reason = unlockRefusal(state, category, id) || purchaseBlock(state, category, id);
    const unlocked = reason == null;
    const req = active ? campaignUnlockRequirement(state, category, id) : null;
    const info = eraInfo(entry.era);
    items.push({
      key,
      category,
      id,
      name: itemName(category, id),
      era: entry.era,
      eraName: info ? info.name : null,
      fromYear: info ? info.startYear : null,
      unlocked,
      reason,
      requirement: req,
      inNextEra: active && entry.era > curIdx && !unlocked,
    });
  }

  const available = items.filter((i) => i.unlocked);
  const locked = items.filter((i) => !i.unlocked);
  let nextEra = null;
  if (active) {
    let next = Infinity;
    for (const i of locked) if (i.era > curIdx && i.era < next) next = i.era;
    if (Number.isFinite(next)) nextEra = eraInfo(next);
  }
  const next = active && nextEra ? locked.filter((i) => i.era === nextEra.index) : [];
  for (const i of items) if (nextEra && i.era !== nextEra.index) i.inNextEra = false;
  return { active, progression, era, nextEra, available, next, locked, items };
}

function splitKey(key) {
  const at = key.indexOf(':');
  return [key.slice(0, at), key.slice(at + 1)];
}
