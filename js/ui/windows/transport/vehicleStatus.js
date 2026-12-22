/**
 * Plain-language vehicle status (U2): one sentence per vehicle state with destination, reason and
 * progress where the simulation holds them, plus a tone for colour. Pure: reads the vehicle and game
 * state only, never changes them, and never throws (an unknown state falls back to its raw name).
 *
 * States set by the simulation (grep of `.state =` in js/simulation): depot, running, loading, stopped,
 * broken, lost, condWait. `ubHold` on a depot vehicle is the unbunch hold (movement.js / unbunch.js).
 */
import { findStation } from '../../../simulation/core/state.js';
import { depotDisplayName, waypointDisplayName, isWaypointRecord } from '../../../simulation/core/cmdRename.js';
import { currentOrder, isDepotOrder, isNearestDepotOrder } from '../../../simulation/transport/orders/orders.js';
import { isCond } from '../../../simulation/transport/orders/condOrders.js';
import { TICKS_PER_DAY } from '../../../simulation/core/constants.js';
import { fuelActive, vehicleFuelRatio } from '../../../simulation/transport/vehicles/fuel.js';
import { cargoName } from '../../core/cargo.js';

/** Tone names; the UI maps them to the CSS classes st-good / st-warn / st-bad / st-muted. */
export const STATUS_TONE = { GOOD: 'good', WARN: 'warn', BAD: 'bad', MUTED: 'muted' };

const dayWord = (n) => `${n} day${n === 1 ? '' : 's'}`;

/** A tick count as whole days, rounded up (1 day = TICKS_PER_DAY ticks). */
function daysCeil(ticks) {
  return Math.max(0, Math.ceil((Number(ticks) || 0) / TICKS_PER_DAY));
}

/** Name of a station record, waypoint-aware (same naming as the orders window). */
function stationLabel(state, id) {
  const st = state && Array.isArray(state.stations) ? findStation(state, id) : null;
  if (!st) return `Station #${id} (removed)`;
  return isWaypointRecord(st) ? waypointDisplayName(st) : st.name;
}

/** Name of a depot by id (same naming as the orders window). */
function depotLabel(state, id) {
  const d = state && Array.isArray(state.depots) ? state.depots.find((x) => x.id === id) : null;
  return d ? depotDisplayName(d) : `depot #${id} (removed)`;
}

/** Name of an order's target: a station, a fixed depot, or the nearest depot. Null for no order. */
function orderTarget(state, o) {
  if (!o || isCond(o)) return null;
  if (isDepotOrder(o)) return isNearestDepotOrder(o) ? 'nearest depot' : depotLabel(state, o.depotId);
  return stationLabel(state, o.stationId);
}

/** Where the vehicle is heading now: a depot it was sent to, else its current order's target. */
function destinationOf(state, v) {
  if (v.goingToDepot != null) return depotLabel(state, v.goingToDepot);
  if (!Array.isArray(v.orders) || !v.orders.length) return null;
  return orderTarget(state, currentOrder(v));
}

/** Name of the station the vehicle is standing at (loading / conditional hold), or null. */
function atStationLabel(state, v) {
  return v.atStationId != null ? stationLabel(state, v.atStationId) : null;
}

function lateText(v) {
  const late = Number(v.lateDays) || 0;
  return late > 0 ? ` · ${dayWord(late)} late` : '';
}

/**
 * Plain-language status of a vehicle.
 * @returns {{ text: string, tone: 'good'|'warn'|'bad'|'muted', detail: string }}
 *   text: short sentence for the list column / detail row; tone: colour; detail: extra line for a tooltip.
 */
export function vehicleStatusInfo(v, state) {
  try {
    return build(v || {}, state || {});
  } catch (e) {
    const raw = v && v.state != null ? String(v.state) : '—';
    return { text: raw, tone: STATUS_TONE.MUTED, detail: '' };
  }
}

function build(v, state) {
  const { WARN, BAD } = STATUS_TONE;
  let fuelRatio = 1;
  if (v.id != null && v.state !== 'depot' && fuelActive(state)) {
    fuelRatio = vehicleFuelRatio(state, v.id);
    if (fuelRatio <= 0) {
      return { text: 'Out of fuel', tone: BAD, detail: 'Tank is empty — refuel at a stocked fuel depot or border customs house' };
    }
  }
  const res = buildBase(v, state);
  if (fuelRatio < 0.2) {
    return {
      ...res,
      text: `${res.text} · Low fuel`,
      tone: res.tone === BAD ? BAD : WARN,
    };
  }
  return res;
}

function buildBase(v, state) {
  const { GOOD, WARN, BAD, MUTED } = STATUS_TONE;
  const noOrders = !Array.isArray(v.orders) || v.orders.length === 0;
  const dest = destinationOf(state, v);

  if (v.state === 'depot') {
    if (v.ubHold) return { text: 'Waiting to unbunch', tone: MUTED, detail: 'Holding in the depot until its spread departure is due' };
    if (v.goingToDepot == null && noOrders) return { text: 'In depot, no orders set', tone: WARN, detail: '' };
    if (dest) return { text: `In depot, next: ${dest}`, tone: MUTED, detail: '' };
    return { text: 'In depot', tone: MUTED, detail: '' };
  }

  if (v.state === 'running') {
    if (dest) return { text: `Running to ${dest}${lateText(v)}`, tone: Number(v.lateDays) > 0 ? WARN : GOOD, detail: '' };
    if (noOrders) return { text: 'Running, no orders set', tone: WARN, detail: '' };
    return { text: 'Running', tone: GOOD, detail: '' };
  }

  if (v.state === 'loading') {
    const at = atStationLabel(state, v);
    const where = at ? ` at ${at}` : '';
    if (v.intermediate) return { text: `Stopping${where} on the way`, tone: GOOD, detail: '' };
    if (v.unloadPending) return { text: `Unloading${where}`, tone: GOOD, detail: '' };
    const amount = Math.round(Number(v.load && v.load.amount) || 0);
    const cap = Math.round(Number(v.capacity) || 0);
    const cargo = v.cargoId ? ` ${cargoName(v.cargoId).toLowerCase()}` : '';
    const count = cap > 0 ? `${amount} / ${cap}${cargo}` : `${amount}${cargo}`;
    return { text: `Loading ${count}${where}`, tone: GOOD, detail: '' };
  }

  if (v.state === 'broken') {
    const ticks = Number(v.breakdownTicks) || 0;
    const repair = ticks > 0 ? `repairs ${dayWord(daysCeil(ticks))}` : 'repairs finishing';
    return { text: `Broken down, ${repair}`, tone: BAD, detail: v.breakdownFrozen ? 'Held in place until the disaster ends' : '' };
  }

  if (v.state === 'lost') {
    const to = dest || 'destination';
    const retry = daysCeil(Number(v.retryTick) - (Number(state.tick) || 0));
    return { text: `Lost: cannot reach ${to}`, tone: BAD, detail: retry > 0 ? `Retrying the route in ${dayWord(retry)}` : 'Retrying the route now' };
  }

  if (v.state === 'condWait') {
    const at = atStationLabel(state, v) || (dest || null);
    const where = at ? ` at ${at}` : '';
    const wait = daysCeil(Number(v.retryTick) - (Number(state.tick) || 0));
    return { text: `Waiting for a condition${where}`, tone: WARN, detail: wait > 0 ? `About ${dayWord(wait)} left in the hold` : '' };
  }

  if (v.state === 'stopped') {
    if (noOrders) return { text: 'Stopped, no orders set', tone: WARN, detail: '' };
    if (dest) return { text: `Stopped, next: ${dest}`, tone: MUTED, detail: '' };
    return { text: 'Stopped', tone: MUTED, detail: '' };
  }

  // Unknown or missing state: show the raw value, muted.
  const raw = v.state != null && v.state !== '' ? String(v.state) : '—';
  return { text: raw, tone: MUTED, detail: '' };
}
