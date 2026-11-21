/**
 * Trip planning for private cars: pick an origin house, a destination building and
 * compute the road route. Pure; all randomness comes from the traffic RNG.
 */
import { dirBetween } from './constants.js';
import { DEST_MIX, PATH_MAX_NODES } from '../config/traffic.js';
import { findPath } from './pathfinder.js';
import { findCongestionAwareRoute } from './trafficRouting.js';
import { isTurnAllowed } from './laneControl.js';
import { neighbours } from './map.js';
import { industryTiles } from './industries.js';
import { manhattan } from './state.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { purposeForCityBuilding } from '../config/trafficPurposes.js';
import { pickSupplyFreightJob } from './purposefulTraffic.js';

/** Tile index of (x,y) on a map. */
export function tileIndex(map, x, y) { return y * map.width + x; }

/**
 * Pick a road tile adjacent to (x,y), or null.
 * @returns {{x:number,y:number}|null}
 */
function roadNeighbour(map, rng, x, y) {
  const cands = neighbours(map, x, y).filter((n) => n.tile.road);
  return cands.length ? rng.pick(cands) : null;
}

/** Pick a house of `town` that has a road next to it; returns the road tile or null. */
function houseRoad(map, rng, town) {
  if (!town || !town.houses.length) return null;
  for (let k = 0; k < 4; k++) {
    const h = rng.pick(town.houses);
    const t = map.tiles[tileIndex(map, h.x, h.y)];
    if (!t || !t.building || t.building.type !== 'house') continue;
    const r = roadNeighbour(map, rng, h.x, h.y);
    if (r) return { x: r.x, y: r.y };
  }
  return null;
}

/** Nearest other town to `town` (manhattan), or null. */
function nearestTown(state, town) {
  let best = null, bd = Infinity;
  for (const o of state.towns) {
    if (o === town) continue;
    const d = manhattan(town.x, town.y, o.x, o.y);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Destination road tile for a trip from `origin` town, or null. */
function pickDestination(state, rng, origin) {
  const r = rng.next();
  let target = origin;
  if (r >= DEST_MIX.sameTown && r < DEST_MIX.sameTown + DEST_MIX.otherTown) {
    target = nearestTown(state, origin) || origin;
    const pt = houseRoad(state.map, rng, target);
    return pt ? { ...pt, purpose: 'commute_work', vehicleKind: 'car' } : null;
  } else if (r >= DEST_MIX.sameTown + DEST_MIX.otherTown) {
    if (state.cityBuildings && state.cityBuildings.length && rng.next() < 0.55) {
      const done = state.cityBuildings.filter((b) => b.stage === 3);
      if (done.length) {
        const b = rng.pick(done);
        const road = roadNeighbour(state.map, rng, b.originX, b.originY);
        if (road) {
          const spec = CITY_BUILDING_BY_ID[b.buildingId];
          const purpose = purposeForCityBuilding(spec);
          return { x: road.x, y: road.y, purpose, vehicleKind: purpose === 'delivery_goods' ? 'van' : 'car' };
        }
      }
    }
    if (!state.industries.length) return null;
    const ind = rng.pick(state.industries);
    const tiles = industryTiles(ind);
    const tile = rng.pick(tiles);
    const road = roadNeighbour(state.map, rng, tile.x, tile.y);
    const isDelivery = rng.next() < 0.35;
    return road ? { x: road.x, y: road.y, purpose: isDelivery ? 'delivery_goods' : 'commute_work', vehicleKind: isDelivery ? 'van' : 'car' } : null;
  }
  const local = houseRoad(state.map, rng, target);
  if (!local) return null;
  const purpose = rng.next() < 0.72 ? 'shop' : 'service_visit';
  return { ...local, purpose, vehicleKind: 'car' };
}

/**
 * Plan a trip for a car leaving `origin` town.
 * @returns {{path:number[]}|{failed:true}|null} path of tile indices; `failed` when no route exists; null when no destination was found.
 */
export function planTrip(state, rng, origin, opts = null) {
  const { map } = state;
  const maxNodes = map.pathMaxNodes || PATH_MAX_NODES;
  // Spawn real road-bound supply-chain freight trucks between placed mines/smelters/factories
  if (state.cityBuildings && state.cityBuildings.length >= 2 && rng.next() < 0.25) {
    const job = pickSupplyFreightJob(state, rng);
    if (job) {
      const fStart = roadNeighbour(map, rng, job.fromBuilding.originX, job.fromBuilding.originY);
      const fDest = roadNeighbour(map, rng, job.toBuilding.originX, job.toBuilding.originY);
      if (fStart && fDest && (fStart.x !== fDest.x || fStart.y !== fDest.y)) {
        const fp = opts && opts.congestionRouting
          ? findCongestionAwareRoute(state, fStart.x, fStart.y, fDest.x, fDest.y, opts.carCounts || null, { maxNodes, isTurnAllowed })
          : findPath(map, fStart, [fDest], 'road', { maxNodes });
        if (fp) {
          return {
            path: fp.map((t) => tileIndex(map, t.x, t.y)),
            purpose: 'freight_supply',
            vehicleKind: 'truck',
            cargoId: job.cargoId,
            cargoQty: job.cargoQty,
          };
        }
      }
    }
  }
  const start = houseRoad(map, rng, origin);
  if (!start) return null;
  const dest = pickDestination(state, rng, origin);
  if (!dest) return null;
  if (dest.x === start.x && dest.y === start.y) return null;
  const p = opts && opts.congestionRouting
    ? findCongestionAwareRoute(state, start.x, start.y, dest.x, dest.y, opts.carCounts || null, { maxNodes, isTurnAllowed })
    : findPath(map, start, [dest], 'road', { maxNodes });
  if (!p) return { failed: true };
  return {
    path: p.map((t) => tileIndex(map, t.x, t.y)),
    purpose: dest.purpose || 'commute_work',
    vehicleKind: dest.vehicleKind || 'car',
  };
}

/**
 * Re-route a car from its current tile to its destination (last path tile).
 * @returns {number[]|null} new path (starting at the current tile) or null
 */
export function repath(map, cur, dest, opts = null) {
  const W = map.width;
  const maxNodes = map.pathMaxNodes || PATH_MAX_NODES;
  const sx = cur % W, sy = Math.floor(cur / W), gx = dest % W, gy = Math.floor(dest / W);
  const p = opts && opts.congestionRouting && opts.state
    ? findCongestionAwareRoute(opts.state, sx, sy, gx, gy, opts.carCounts || null, { maxNodes, isTurnAllowed })
    : findPath(map, { x: sx, y: sy }, [{ x: gx, y: gy }], 'road', { maxNodes });
  return p ? p.map((t) => tileIndex(map, t.x, t.y)) : null;
}

/** Direction bit of the link between two tile indices (0 if not adjacent). */
export function linkBit(map, a, b) {
  const W = map.width;
  return dirBetween(a % W, Math.floor(a / W), b % W, Math.floor(b / W));
}

