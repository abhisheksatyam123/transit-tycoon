import io
p = 'js/simulation/purposefulTraffic.js'
src = io.open(p, encoding='utf-8').read()

def rep(old, new):
    global src
    assert src.count(old) == 1, 'match count %d' % src.count(old)
    src = src.replace(old, new, 1)

rep(
"""import { creditCompany } from './economy.js';
""",
"""import { creditCompany } from './economy.js';
import {
  creditSite,
  findSiteNear,
  materialConstructionEnabled,
} from './constructionSites.js';
import { distributionEnabled } from './distribution.js';
import { creditWarehouseStorage, findWarehouseNear } from './supplyFreightBridge.js';
""")

old_body = """  // Real freight truck physically delivers cargo on arrival: into the global stockpile, or with
  // physical resources on, into the storage of the consuming building nearest the truck's destination.
  if (purposeId === 'freight_supply' && car.cargoId && car.cargoQty > 0 && state) {
    if (physicalResourcesEnabled(state)) {
      let dx = null;
      let dy = null;
      if (state.map && typeof state.map.width === 'number' && Array.isArray(car.path) && car.path.length > 0) {
        const last = car.path[car.path.length - 1];
        if (typeof last === 'number' && last >= 0) {
          dx = last % state.map.width;
          dy = Math.floor(last / state.map.width);
        }
      }
      const consumer = findConsumerNear(state, dx, dy, car.cargoId, Infinity);
      if (consumer) {
        const delivered = creditBuildingStorage(state, consumer, car.cargoId, car.cargoQty);
        if (delivered > 0) {
          const sc = ensureSupplyChain(state);
          sc.totalProduced[car.cargoId] = (sc.totalProduced[car.cargoId] || 0) + delivered;
          recomputeStockpileAggregate(state);
          bucket.cargoDelivered += delivered;
        }
      }
    } else {
      const sc = ensureSupplyChain(state);
      const prev = sc.stockpile[car.cargoId] || 0;
      const delivered = Math.min(car.cargoQty, Math.max(0, MAX_STOCKPILE - prev));
      if (delivered > 0) {
        sc.stockpile[car.cargoId] = prev + delivered;
        sc.totalProduced[car.cargoId] = (sc.totalProduced[car.cargoId] || 0) + delivered;
        bucket.cargoDelivered += delivered;
      }
    }
  }
"""

new_body = """  // Real freight truck physically delivers cargo on arrival: to a construction site first (when
  // materialConstruction is on), then into the storage of the consuming building nearest the truck's
  // destination / the global stockpile, with warehouse overflow for distribution offices.
  if (purposeId === 'freight_supply' && car.cargoId && car.cargoQty > 0 && state) {
    let dx = null;
    let dy = null;
    if (state.map && typeof state.map.width === 'number' && Array.isArray(car.path) && car.path.length > 0) {
      const last = car.path[car.path.length - 1];
      if (typeof last === 'number' && last >= 0) {
        dx = last % state.map.width;
        dy = Math.floor(last / state.map.width);
      }
    }
    let left = car.cargoQty;

    // 1. Construction sites first (materialConstruction), in both storage modes.
    if (materialConstructionEnabled(state)) {
      const site = findSiteNear(state, dx, dy, car.cargoId, Infinity);
      if (site) {
        const delivered = creditSite(state, site, car.cargoId, left);
        if (delivered > 0) {
          left -= delivered;
          bucket.cargoDelivered += delivered;
        }
      }
    }

    if (physicalResourcesEnabled(state)) {
      // 2. The consuming building nearest the truck's destination.
      if (left > 0) {
        const consumer = findConsumerNear(state, dx, dy, car.cargoId, Infinity);
        if (consumer) {
          const delivered = creditBuildingStorage(state, consumer, car.cargoId, left);
          if (delivered > 0) {
            left -= delivered;
            const sc = ensureSupplyChain(state);
            sc.totalProduced[car.cargoId] = (sc.totalProduced[car.cargoId] || 0) + delivered;
            bucket.cargoDelivered += delivered;
          }
        }
      }
      // 3. Warehouse overflow (distribution offices), nearest warehouse with room for the resource.
      if (left > 0 && distributionEnabled(state)) {
        const warehouse = findWarehouseNear(state, dx, dy, car.cargoId, Infinity);
        if (warehouse) {
          const delivered = creditWarehouseStorage(warehouse, car.cargoId, left);
          if (delivered > 0) {
            left -= delivered;
            bucket.cargoDelivered += delivered;
          }
        }
      }
      if (left < car.cargoQty) recomputeStockpileAggregate(state);
    } else if (left > 0) {
      // Non-physical: the rest lands in the classic global stockpile, capped at MAX_STOCKPILE.
      const sc = ensureSupplyChain(state);
      const prev = sc.stockpile[car.cargoId] || 0;
      const delivered = Math.min(left, Math.max(0, MAX_STOCKPILE - prev));
      if (delivered > 0) {
        sc.stockpile[car.cargoId] = prev + delivered;
        sc.totalProduced[car.cargoId] = (sc.totalProduced[car.cargoId] || 0) + delivered;
        bucket.cargoDelivered += delivered;
      }
    }
  }
"""
rep(old_body, new_body)
io.open(p, 'w', encoding='utf-8').write(src)
print('patched purposefulTraffic ok')
