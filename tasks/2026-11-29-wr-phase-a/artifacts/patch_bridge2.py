import io
p = 'js/simulation/supplyFreightBridge.js'
src = io.open(p, encoding='utf-8').read()

start_marker = "/**\n * Handle a freight train, truck, ship or aircraft delivering"
end_marker = "\n/**\n * Return a read-only snapshot of supply-freight bridge statistics"
a = src.index(start_marker)
b = src.index(end_marker)

new = r'''/**
 * Closest completed recipe building within `BRIDGE_RADIUS` of `station` that consumes one of the
 * candidate supply resources, in the classic deterministic order (distance, candidate index, array
 * index). Capacity is not considered here: the caller credits the returned building's storage and
 * overflows what it cannot take.
 *
 * @returns {{resId:string, building:object}|null}
 */
function findDeliveryConsumer(state, station, candidates) {
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (buildings.length === 0) return null;
  let bestMatch = null;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe || !recipe.inputs) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;

    const dist = stationManhattanDist(station, anchor.x, anchor.y);
    if (dist > BRIDGE_RADIUS) continue;

    for (let c = 0; c < candidates.length; c++) {
      const resId = candidates[c];
      if (!(recipe.inputs[resId] > 0)) continue;
      if (
        !bestMatch ||
        dist < bestMatch.dist ||
        (dist === bestMatch.dist && c < bestMatch.candIdx) ||
        (dist === bestMatch.dist && c === bestMatch.candIdx && i < bestMatch.order)
      ) {
        bestMatch = { resId, dist, candIdx: c, order: i, building: b };
      }
      break;
    }
  }
  return bestMatch ? { resId: bestMatch.resId, building: bestMatch.building } : null;
}

/**
 * Handle a freight train, truck, ship or aircraft delivering `amount` units of `cargoId` to `station`.
 * A delivery must reach a bridged station (rail/truck always; ship dock or airport only with
 * `physicalResources` on, airports for electronics only). It is then credited, in priority order, to:
 *  1. an unfinished construction site needing one of the cargo's candidate resources within
 *     `BRIDGE_RADIUS + 3` of the station, when the `materialConstruction` setting is on — in both
 *     storage modes (with `physicalResources` off a site can still draw from the global stockpile,
 *     but a delivery that physically arrives should reach the site directly);
 *  2. the closest completed recipe building consuming a candidate resource within `BRIDGE_RADIUS`,
 *     capped at `MAX_STOCKPILE` (or at `STORAGE_CAP` in the consuming building when
 *     `physicalResources` is on);
 *  3. a warehouse within `BRIDGE_RADIUS` when both `distributionOffices` and `physicalResources` are
 *     on, up to that warehouse's own `storageCap`.
 * What a target cannot accept (storage cap reached) overflows to the next target, so cargo is not
 * silently lost while a warehouse has room. With `physicalResources` on the cargo -> resource match
 * is one-to-one, so a BAUX delivery is only ever credited as bauxite (never as iron ore).
 *
 * @param {object} state game state
 * @param {object} station destination station receiving the delivery
 * @param {string} cargoId delivered cargo ID from `js/config/cargos.js`
 * @param {number} amount delivered cargo quantity
 * @returns {{credited:boolean, resourceId:string|null, amount:number, stockpile:number}}
 *   `amount` is the total accepted units; `resourceId` and `stockpile` describe the first (highest
 *   priority) target that took stock and how much of that resource it now holds.
 */
export function onStationSupplyDelivery(state, station, cargoId, amount) {
  const empty = { credited: false, resourceId: null, amount: 0, stockpile: 0 };
  if (!state || !station || !cargoId || typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return empty;
  }
  const physical = physicalResourcesEnabled(state);
  const mode = bridgeStationMode(station, physical);
  if (!mode) return empty;
  const air = mode === 'air';

  const cargoMap = physical ? CARGO_TO_SUPPLY_MAP_EXACT : CARGO_TO_SUPPLY_MAP;
  const mapped = cargoMap[cargoId];
  if (!mapped || mapped.length === 0) return empty;
  // Airports only take light, high-value goods (electronics); bulk resources need land/sea transport.
  const candidates = air ? mapped.filter((r) => AIR_FREIGHT_RESOURCES.includes(r)) : mapped;
  if (candidates.length === 0) return empty;

  const kinds = bridgeTileKinds(mode);
  const units = Math.max(1, Math.round(amount));
  let left = units;
  let total = 0;
  let firstRes = null;
  let firstStock = 0;
  let found = false;

  // Take one accepted chunk: `left` shrinks so the rest can overflow to the next target.
  const take = (resId, got, stock) => {
    if (!(got > 0)) return;
    left -= got;
    total += got;
    if (firstRes === null) {
      firstRes = resId;
      firstStock = typeof stock === 'number' && Number.isFinite(stock) ? stock : 0;
    }
  };

  // 1. Construction sites first (materialConstruction), nearest to the station's own tiles.
  if (materialConstructionEnabled(state)) {
    const siteRadius = BRIDGE_RADIUS + 3;
    for (let c = 0; c < candidates.length && left > 0; c++) {
      const resId = candidates[c];
      const site = findNearestToStation(
        station,
        siteRadius,
        kinds,
        (x, y) => findSiteNear(state, x, y, resId, siteRadius)
      );
      if (!site) continue;
      found = true;
      const got = creditSite(state, site, resId, left);
      take(resId, got, site.site && site.site.delivered ? (site.site.delivered[resId] || 0) : 0);
    }
  }

  // 2. Recipe consumers (long-standing behaviour).
  if (left > 0) {
    const consumer = findDeliveryConsumer(state, station, candidates);
    if (consumer) {
      found = true;
      if (physical) {
        // Physical resources: the delivery becomes real stock in the consuming building's storage.
        const got = creditBuildingStorage(state, consumer.building, consumer.resId, left);
        take(
          consumer.resId,
          got,
          consumer.building.storage ? (consumer.building.storage[consumer.resId] || 0) : 0
        );
      } else {
        const sc = ensureSupplyChain(state);
        const prev = sc.stockpile[consumer.resId] || 0;
        const next = Math.min(MAX_STOCKPILE, prev + left);
        sc.stockpile[consumer.resId] = next;
        take(consumer.resId, next - prev, next);
      }
    }
  }

  // 3. Warehouses absorb the overflow (distributionOffices + physicalResources), any supply resource.
  if (physical && left > 0 && distributionEnabled(state)) {
    for (let c = 0; c < candidates.length && left > 0; c++) {
      const resId = candidates[c];
      const warehouse = findNearestToStation(
        station,
        BRIDGE_RADIUS,
        kinds,
        (x, y) => findWarehouseNear(state, x, y, resId, BRIDGE_RADIUS)
      );
      if (!warehouse) continue;
      found = true;
      const got = creditWarehouseStorage(warehouse, resId, left);
      take(resId, got, warehouseStored(warehouse, resId));
    }
  }

  if (total > 0) {
    const sf = ensureSupplyFreight(state);
    sf.totalDeliveredFromRail += total;
  }
  if (physical && found) recomputeStockpileAggregate(state);

  return {
    credited: total > 0,
    resourceId: firstRes,
    amount: total,
    stockpile: firstStock,
  };
}
'''
src = src[:a] + new + src[b:]
io.open(p, 'w', encoding='utf-8').write(src)
print('patched delivery ok')
