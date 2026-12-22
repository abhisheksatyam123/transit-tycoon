/**
 * Pure helpers for group (area-selected) orders in Civ+RTS mode.
 * Filters a selection down to the units an order actually applies to, so the
 * HUD never sends civilian-only orders to soldiers (or vice versa).
 * No state mutation; no DOM access.
 */

export const GROUP_ORDER_IDS = Object.freeze(['move', 'attack_move', 'gather', 'stop']);

const CIVILIAN_TYPES = new Set(['villager', 'worker', 'citizen']);

/** True for workers (villagers) who can gather resources. */
export function isCivilianUnit(u) {
  if (!u) return false;
  if (u.role === 'civilian') return true;
  return !u.role && CIVILIAN_TYPES.has(u.typeId);
}

/** True for combat units (non-civilian). */
/** True only for villagers: the sole unit type that gathers resources in the sim (config/civ/civUnits.js id 'villager'). */
export function isGatherer(u) {
  return Boolean(u) && u.typeId === 'villager';
}

export function isCombatUnit(u) {
  return Boolean(u) && !isCivilianUnit(u);
}

/**
 * Own, living units from `ids`, in state order.
 * @param {any} state
 * @param {number[]} ids
 * @returns {any[]}
 */
export function selectedOwnUnits(state, ids) {
  const want = new Set(Array.isArray(ids) ? ids : []);
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  return units.filter((u) => u && u.factionId === 1 && u.action !== 'dead' && want.has(u.id));
}

/**
 * Unit ids a group order of `orderType` applies to.
 * - move / attack_move / stop: every living selected unit
 * - gather: civilian (worker) units only
 * - attack / attack_move engagement: combat units only for 'attack'
 * @param {any} state
 * @param {number[]} ids
 * @param {'move'|'attack_move'|'gather'|'stop'|'attack'} orderType
 * @returns {number[]}
 */
export function applicableUnitIds(state, ids, orderType) {
  const units = selectedOwnUnits(state, ids);
  if (orderType === 'gather') return units.filter(isGatherer).map((u) => u.id);
  if (orderType === 'attack') return units.filter(isCombatUnit).map((u) => u.id);
  return units.map((u) => u.id);
}

/**
 * Per-order applicability summary for the HUD: how many selected units each order reaches.
 * @param {any} state
 * @param {number[]} ids
 * @returns {Record<string, number>}
 */
export function groupOrderCounts(state, ids) {
  const out = {};
  for (const t of GROUP_ORDER_IDS) out[t] = applicableUnitIds(state, ids, t).length;
  out.attack = applicableUnitIds(state, ids, 'attack').length;
  return out;
}

/**
 * Short, player-facing reason an order cannot be issued (null when it can).
 * @param {string} orderType
 * @param {number} applicable
 * @param {number} selected
 * @returns {string | null}
 */
export function groupOrderBlockReason(orderType, applicable, selected) {
  if (selected === 0) return 'Select units first.';
  if (applicable > 0) return null;
  if (orderType === 'gather') return 'No villagers selected: only villagers gather.';
  if (orderType === 'attack') return 'No combat units selected: civilians cannot attack-move.';
  return 'No units can take this order.';
}
