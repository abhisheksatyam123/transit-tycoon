/** Transient "add order" mode: next click on a station tile (or a row in the Stations list) appends it to a vehicle's orders. */
import { stopKindOk, stopKindFor } from '../../../simulation/transport/routing/routing.js';
import { isLocalOwner } from '../../core/localCompany.js';

/**
 * Whether a station is a valid order stop for this vehicle, including rail/road waypoints
 * (trains order rail waypoints, bus/truck road vehicles order road waypoints; both become go-via orders).
 * Mirrors normaliseOrders so hover preview and the picker only accept valid stops.
 */
export function stationUsableBy(v, st) {
  const k = (st && st.kinds) || {};
  if (['rail', 'bus', 'truck', 'airport', 'ship'].some((x) => k[x] && stopKindOk(v, x))) return true;
  const tiles = (st && st.tiles) || [];
  if (!tiles.length) return false;
  const kind = stopKindFor(v);
  if (kind === 'rail') return tiles.every((t) => t.kind === 'waypoint' && !t.road);
  if (kind === 'bus' || kind === 'truck') return tiles.every((t) => t.kind === 'waypoint' && !!t.road);
  return false;
}

/**
 * Append a station to a vehicle's order list (shared by the map tool, the Stations list and the Orders picker).
 * @param {import('../../core/app.js').App} app
 * @param {number} vehicleId
 * @param {number} stationId
 * @returns {boolean} true when the order was added
 */
export function appendOrder(app, vehicleId, stationId) {
  const v = app.findVehicle(vehicleId);
  if (!v) return false;
  const orders = v.orders.map((o) => ({ ...o }));
  orders.push({ stationId, full: false });
  return !!app.exec(app.game.setOrders(vehicleId, orders), { sound: 'click', quiet: true });
}

/**
 * Insert a station order after the vehicle's current order (OpenTTD Orders > Insert). The current order is kept.
 * @param {import('../../core/app.js').App} app
 * @param {number} vehicleId
 * @param {number} stationId
 * @returns {boolean} true when the order was inserted
 */
export function insertOrder(app, vehicleId, stationId) {
  const v = app.findVehicle(vehicleId);
  if (!v) return false;
  const orders = v.orders.map((o) => ({ ...o }));
  const at = Math.min(Math.max(0, v.orderIndex | 0) + 1, orders.length);
  orders.splice(at, 0, { stationId, full: false });
  return !!app.exec(app.game.setOrders(vehicleId, orders, { keepIndex: true }), { sound: 'click', quiet: true });
}

/**
 * Insert a go-to-depot order after the vehicle's current order.
 * @returns {boolean} true when the order was inserted
 */
export function insertDepotOrder(app, vehicleId, depotId) {
  const v = app.findVehicle(vehicleId);
  if (!v) return false;
  const orders = v.orders.map((o) => ({ ...o }));
  const at = Math.min(Math.max(0, v.orderIndex | 0) + 1, orders.length);
  orders.splice(at, 0, depotId === 'nearest' ? { depot: 'nearest' } : { depotId });
  return !!app.exec(app.game.setOrders(vehicleId, orders, { keepIndex: true }), { sound: 'click', quiet: true });
}

/**
 * Append a go-to-depot order (OpenTTD OT_GOTO_DEPOT) to a vehicle's orders.
 * @returns {boolean} true when the order was added
 */
export function appendDepotOrder(app, vehicleId, depotId) {
  const v = app.findVehicle(vehicleId);
  if (!v) return false;
  const orders = v.orders.map((o) => ({ ...o }));
  orders.push(depotId === 'nearest' ? { depot: 'nearest' } : { depotId });
  return !!app.exec(app.game.setOrders(vehicleId, orders), { sound: 'click', quiet: true });
}

/** Depot kind matches the vehicle (rail / road / air / ship). */
function depotOrderFits(v, d) {
  const kind = v.kind === 'train' ? 'rail' : v.kind === 'aircraft' ? 'air' : v.kind === 'ship' ? 'ship' : 'road';
  return d.kind === kind;
}

/**
 * @param {import('../../core/app.js').App} app
 * @param {number} vehicleId
 * @returns {import('../index.js').Tool}
 */
export function createAddOrderTool(app, vehicleId) {
  /** The last "Click on a station" toast; hidden when the mode ends or an order is added. */
  let hintEl = null;
  const hideHint = () => { if (hintEl) { hintEl.remove(); hintEl = null; } };
  return {
    id: 'addOrder',
    vehicleId,
    label: 'Add order',
    hint: 'Click a station or a depot on the map, or in the Stations list. Esc cancels.',
    move(t) {
      const tile = app.game.tile(t.x, t.y);
      const v = app.findVehicle(vehicleId);
      const b = tile && tile.building;
      let ok = false;
      if (v && b) {
        if (b.type === 'station') {
          const st = typeof app.findStation === 'function'
            ? app.findStation(b.stationId)
            : (app.game.state.stations || []).find((x) => x.id === b.stationId);
          ok = !!(st && isLocalOwner(app, st) && stationUsableBy(v, st));
        } else if (b.type === 'depot') {
          const d = (app.game.state.depots || []).find((x) => x.id === b.depotId);
          ok = !!(d && isLocalOwner(app, d) && depotOrderFits(v, d));
        }
      }
      app.renderer.overlay.preview = { tiles: [t], ok };
    },
    down() {},
    up(t) {
      const tile = app.game.tile(t.x, t.y);
      const v = app.findVehicle(vehicleId);
      if (!v) { app.setTool(null); return; }
      const b = tile && tile.building;
      if (b && b.type === 'depot') { // a depot is a go-to-depot order (its kind must match the vehicle)
        const d = app.game.state.depots.find((x) => x.id === b.depotId);
        if (!d || !depotOrderFits(v, d)) { hideHint(); hintEl = app.toast('That depot cannot take this vehicle', 'error', true); return; }
        hideHint();
        appendDepotOrder(app, vehicleId, d.id);
        return;
      }
      if (!b || b.type !== 'station') {
        hideHint();
        hintEl = app.toast('Click on a station or a depot', 'error', true);
        return;
      }
      hideHint();
      appendOrder(app, vehicleId, b.stationId);
    },
    cancel() { app.renderer.overlay.preview = null; hideHint(); },
  };
}
