/**
 * Conditional orders (OpenTTD OT_CONDITIONAL, order_cmd.cpp ProcessConditionalOrder / GetNextDecisionNode).
 * An order `{ cond: { v, cmp, val, to } }` has no station: when the vehicle advances to it, the condition is
 * evaluated and the vehicle jumps to order `to` when true, otherwise falls through to the next order.
 * Evaluated only when the vehicle moves to the order (replan), never per tick. Boolean variables use
 * cmp '==' with val 1 (is true) or 0 (is false).
 */

/**
 * Variables (OpenTTD OrderConditionVariable subset): load %, reliability %, max speed km/h, age years, service, always,
 * lifetime (OCV_REMAINING_LIFETIME: years until max age, may be negative), maxReliability (OCV_MAX_RELIABILITY: model max %).
 */
export const COND_VARS = ['load', 'reliability', 'maxSpeed', 'age', 'service', 'always', 'lifetime', 'maxReliability', 'drivingBackwards'];
/** Comparators (OpenTTD OrderConditionComparator): = != < <= > >=. */
export const COND_CMPS = ['==', '!=', '<', '<=', '>', '>='];
/** Boolean variables: only '==' with 1 (is true) / 0 (is false). */
export const BOOL_VARS = new Set(['service', 'always', 'drivingBackwards']);
/** Largest value accepted for a numeric variable. */
export const MAX_VALUE = 100000;
/** Variables whose value may be negative (remaining lifetime after max age). */
export const SIGNED_VARS = new Set(['lifetime']);

/** Whether an order entry is a conditional. */
export function isCond(o) {
  return !!o && o.cond != null;
}

/** Number of unconditional (station or depot) orders in a list. */

/**
 * Validate and normalise one conditional entry. `to` is checked against the final list length by the caller.
 * @returns {{ok: true, entry: object} | {ok: false, error: string}}
 */
export function normaliseCond(c) {
  if (!c || typeof c !== 'object') return { ok: false, error: 'Bad conditional order' };
  if (!COND_VARS.includes(c.v)) return { ok: false, error: `Unknown condition variable ${c.v}` };
  const bool = BOOL_VARS.has(c.v);
  const cmp = bool ? '==' : c.cmp;
  if (!COND_CMPS.includes(cmp)) return { ok: false, error: `Unknown comparator ${c.cmp}` };
  let val = bool ? (Number(c.val) ? 1 : 0) : Math.round(Number(c.val));
  const lo = SIGNED_VARS.has(c.v) ? -MAX_VALUE : 0;
  if (!bool && (!Number.isFinite(val) || val < lo || val > MAX_VALUE)) return { ok: false, error: 'Bad condition value' };
  const to = Number.isInteger(c.to) ? c.to : -1;
  return { ok: true, entry: { cond: { v: c.v, cmp, val, to } } };
}

/** Value of a condition variable for a vehicle (OpenTTD ProcessConditionalOrder operands). */
