/**
 * Stations: creation/merge, catchment, coverage index, acceptance and ratings.
 */
import { CATCHMENT, ACCEPT_THRESHOLD, DIRS } from '../../core/constants.js';
import { tileRadius } from '../../../config/transport/stationTypes.js';
import { INDUSTRY_BY_ID } from '../../../config/industry/industries.js';
import { CITY_BUILDING_BY_ID } from '../../../config/city/cityBuildings.js';
import { HOUSE_POP } from '../../city/towns.js';
import { allocId, findStation } from '../../core/state.js';
import { stationName } from '../../core/naming.js';
import { getSetting } from '../../core/settings.js';
import { isToyland } from '../../world/climate.js';
import { inBounds } from '../../world/map.js';
import { airportType, airportTypeId } from '../air/airportTypes.js';
import { settlementAcceptance, campaignActive } from '../../industry/campaignIndustries.js';
import { campaignTransitAcceptance } from './campaignTransitCargo.js';

/**
 * Create a new station record (not yet having tiles).
 */
export function createStation(state, x, y) {
  const st = {
    id: allocId(state), name: stationName(state, x, y), x, y,
    kinds: { rail: false, bus: false, truck: false }, tiles: [],
    cargo: {}, rating: {}, lastPickup: {}, accepts: {},
    lastSpeed: 0, arrived: { train: false, road: false },
    // lazy builtDate
    ...((!state.scenario || state.tick > 0) && { builtDate: { year: state.date.year, month: state.date.month, day: state.date.day } }),
  };
  state.stations.push(st);
  return st;
}

/**
 * Find an existing station owning a tile 4-adjacent to any of the given tiles.
 * @returns {object|null} station
 */
export function adjacentStation(state, tiles) {
  const { map } = state;
  for (const p of tiles) {
    for (const d of DIRS) {
      const nx = p.x + d.dx, ny = p.y + d.dy;
      if (!inBounds(map, nx, ny)) continue;
      const b = map.tiles[ny * map.width + nx].building;
      if (b && b.type === 'station') return findStation(state, b.stationId);
    }
  }
  return null;
}

/** Recompute station.kinds from its tiles. */
export function refreshKinds(st) {
  st.kinds = { rail: false, bus: false, truck: false };
  for (const t of st.tiles) st.kinds[t.kind] = true;
}

/**
 * Catchment radius of one station tile (the radius the catchment code uses).
 * Airport tiles take the radius of their airport type (city 6, small/heliport 4); rail/bus/truck use the
 * kind base plus style bonus; anything else falls back to CATCHMENT or 3.
 * `mod` is the already-read modifiedCatchment setting (callers on hot paths read it once).
 * @returns {number}
 */
/** OpenTTD CA_UNMODIFIED (station.modified_catchment off): radius of every station tile. */
export const CATCHMENT_UNMODIFIED = 4;

function tileCatchRadius(state, t, mod) {
  if (!mod) return CATCHMENT_UNMODIFIED;
  const r = t.radius ?? tileRadius(t);
  if (r !== undefined) return r;
  if (t.kind === 'airport') {
    const map = state && state.map;
    const b = map && map.tiles[t.y * map.width + t.x] ? map.tiles[t.y * map.width + t.x].building : null;
    return airportType(airportTypeId(b)).catchment;
  }
  return CATCHMENT[t.kind] ?? 3;
}

export function catchRadius(state, t) {
  return tileCatchRadius(state, t, getSetting(state, 'modifiedCatchment'));
}

/**
 * Memo for catchmentTiles: station object -> { key, tiles } (WeakMap, so nothing is stored on the
 * station record and nothing reaches a save file; a loaded station simply recomputes once).
 * `key` is the exact resolved input set of the catchment loop - map bounds, the modifiedCatchment
 * flag and every station tile's x/y/resolved radius - so the entry can never go stale: any change
 * to a station tile list (build/remove/upgrade/style), to a tile's radius/kind, to an airport
 * building type, to the setting or to the map bounds changes the key and forces a recompute.
 * Callers must not mutate the returned array.
 */
const catchmentCache = new WeakMap();

/**
 * Catchment tiles of a station (deduplicated, in scan order).
 * @returns {{x:number,y:number}[]}
 */
export function catchmentTiles(state, st) {
  const { map } = state;
  if (!st || st.tiles.length === 0) return [];
  const mod = getSetting(state, 'modifiedCatchment');
  let key = (mod ? '1' : '0') + ':' + map.width + ':' + map.height;
  for (const t of st.tiles) key += ';' + t.x + ',' + t.y + ',' + tileCatchRadius(state, t, mod);
  const hit = catchmentCache.get(st);
  if (hit !== undefined && hit.key === key) return hit.tiles;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of st.tiles) {
    const r = tileCatchRadius(state, t, mod);
    x0 = Math.min(x0, t.x - r); y0 = Math.min(y0, t.y - r);
    x1 = Math.max(x1, t.x + r); y1 = Math.max(y1, t.y + r);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0);
  x1 = Math.min(map.width - 1, x1); y1 = Math.min(map.height - 1, y1);
  const out = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      for (const t of st.tiles) {
        const r = tileCatchRadius(state, t, mod);
        if (Math.abs(t.x - x) <= r && Math.abs(t.y - y) <= r) { out.push({ x, y }); break; }
      }
    }
  }
  catchmentCache.set(st, { key, tiles: out });
  return out;
}

/**
 * Build the coverage index: tile index -> station ids whose catchment covers it.
 * @returns {Map<number, number[]>}
 */
export function buildCoverage(state) {
  const cov = new Map();
  const byId = new Map();
  const w = state.map.width;
  for (const st of state.stations) {
    // First occurrence wins, exactly like findStation's linear scan over state.stations.
    if (!byId.has(st.id)) byId.set(st.id, st);
    for (const p of catchmentTiles(state, st)) {
      const i = p.y * w + p.x;
      let arr = cov.get(i);
      if (!arr) { arr = []; cov.set(i, arr); }
      arr.push(st.id);
    }
  }
  // id -> station lookup cached next to the index (a Map expando, never saved and not part of the
  // key/value data) so servingStations does not linear-scan state.stations per covered tile id.
  cov.stationById = byId;
  cov.stationByIdOf = state.stations;
  return cov;
}

/**
 * Equivalent per-tile house population for a completed city building tile (`stage === 3`),
 * or 0 if under construction / unknown.
 */
export function cityBuildingEquivPop(b) {
  if (!b || b.type !== 'city' || b.stage !== 3) return 0;
  const spec = CITY_BUILDING_BY_ID[b.buildingId];
  if (!spec) return 0;
  const w = b.w || spec.w || 1;
  const h = b.h || spec.h || 1;
  return Math.round(((spec.pop || 0) + (spec.jobs || 0) / 2) / (w * h));
}

/** Map a per-tile equivalent population to the closest house level (1..4). */
function houseLevelForPop(pop) {
  if (pop <= 0) return 0;
  let best = 1;
  let bestDiff = Math.abs(pop - HOUSE_POP[1]);
  for (let lvl = 2; lvl < HOUSE_POP.length; lvl++) {
    const diff = Math.abs(pop - HOUSE_POP[lvl]);
    if (diff <= bestDiff) { best = lvl; bestDiff = diff; }
  }
  return best;
}

/** Acceptance per cargo (in eighths) of one house tile at `level`. */
function houseAcceptance(state, level) {
  const a = { PASS: level + 3, MAIL: level + 1 };
  if (level >= 2) a.GOOD = level * 2;
  // T-IN: towns of level 2+ also take food and building materials when extraIndustries is on
  if (level >= 2 && getSetting(state, 'extraIndustries')) { a.FOOD = level * 2; a.BMAT = level * 2; }
  // TY2: toyland towns accept sweets, toys and fizzy drinks (OpenTTD town acceptance in toyland)
  if (level >= 2 && isToyland(state)) { a.SWEETS = level * 2; a.TOYS = level * 2; a.FIZZY_DRINKS = level * 2; }
  return a;
}

/**
 * Acceptance per cargo (in eighths) of one tile.
 * @returns {{[cargoId:string]:number}}
 */
export function tileAcceptance(state, x, y) {
  const t = state.map.tiles[y * state.map.width + x];
  const b = t.building;
  if (!b) return withCampaignTransitAcceptance(state, x, y, settlementAcceptance(state, x, y) || {}); // Singularity campaign: settlement marketplace

  if (b.type === 'house') {
    return withCampaignTransitAcceptance(state, x, y, houseAcceptance(state, b.level));
  }
  if (b.type === 'city') {
    const equivPop = cityBuildingEquivPop(b);
    if (equivPop <= 0) return {};
    const level = houseLevelForPop(equivPop);
    const a = houseAcceptance(state, level);
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    if (spec && spec.category === 'commercial' && !a.GOOD) a.GOOD = Math.max(4, level * 2);
    return withCampaignTransitAcceptance(state, x, y, a);
  }
  if (b.type === 'industry') {
    const ind = state.industries.find((i) => i.id === b.industryId);
    const type = ind && INDUSTRY_BY_ID[ind.typeId];
    if (!type) return withCampaignTransitAcceptance(state, x, y, {});
    return withCampaignTransitAcceptance(state, x, y, Object.fromEntries(type.accepts.map((c) => [c, 8])));
  }
  return withCampaignTransitAcceptance(state, x, y, {});
}

/**
 * Campaign (history10k): a tile near where people live or work also accepts PASS/MAIL, so
 * stations there can unload passengers (fare income and commuter seats). Other games get the
 * base acceptance object untouched.
 */
function withCampaignTransitAcceptance(state, x, y, base) {
  if (!campaignActive(state)) return base;
  const extra = campaignTransitAcceptance(state, x, y);
  if (!extra) return base;
  return { ...base, ...extra };
}

/** Optional hook registered by simulation/industry/supplyFreightBridge.js to reapply bridged supply-chain acceptances (acyclic). */
let bridgedAcceptanceHook = null;

export function registerBridgedAcceptanceHook(fn) {
  bridgedAcceptanceHook = typeof fn === 'function' ? fn : null;
}

/**
 * Recompute which cargos a station accepts from its catchment (plus any bridged supply-chain acceptances).
 */
export function recomputeAcceptance(state, st) {
  const sum = {};
  for (const p of catchmentTiles(state, st)) {
    for (const [c, v] of Object.entries(tileAcceptance(state, p.x, p.y))) sum[c] = (sum[c] || 0) + v;
  }
  st.accepts = {};
  for (const [c, v] of Object.entries(sum)) if (v >= ACCEPT_THRESHOLD) st.accepts[c] = true;
  if (bridgedAcceptanceHook && state && Array.isArray(state.cityBuildings) && state.cityBuildings.length > 0) {
    bridgedAcceptanceHook(state, st);
  }
  return st.accepts;
}

/** Recompute acceptance for all stations. */
export function recomputeAllAcceptance(state) {
  for (const st of state.stations) recomputeAcceptance(state, st);
}

/** Total waiting amount of a cargo at a station. */
export function waitingAmount(st, cargoId) {
  const list = st.cargo[cargoId];
  if (!list) return 0;
  let s = 0;
  for (const p of list) s += p.amount;
  return s;
}

/**
 * Add waiting cargo to a station (merges with last packet of same source).
 * `feeder` (optional, lazy): OpenTTD feeder share carried by the units, stored on the packet only when non-zero.
 */
/** Max parcels (packets) per station cargo list; overflow merges into the newest packet. */
export const MAX_PARCELS = 32;

export function addWaiting(st, cargoId, amount, sourceX, sourceY, tick, cap, feeder = 0, dest = null, via = undefined, xfer = false) {
  if (amount <= 0) return 0;
  const list = st.cargo[cargoId] || (st.cargo[cargoId] = []);
  const have = waitingAmount(st, cargoId);
  const add = Math.max(0, Math.min(amount, cap - have));
  if (add <= 0) return 0;
  const fs = feeder > 0 ? Math.round((feeder * add) / amount) : 0;
  // OpenTTD CargoList: units from the same source (and destination, cargodist) merge into one packet (weighted
  // age) instead of piling up; the list is also capped at MAX_PARCELS by folding overflow into the newest packet.
  const want = dest == null ? null : dest;
  const wantVia = via === undefined ? null : via;
  let hit = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (p.sourceX === sourceX && p.sourceY === sourceY && (p.dest ?? null) === want && (p.via ?? null) === wantVia && (p.xfer === true) === xfer) { hit = p; break; }
  }
  if (!hit && list.length >= MAX_PARCELS) {
    // overflow: prefer the newest packet with the same destination, else the newest packet
    for (let i = list.length - 1; i >= 0; i--) if ((list[i].dest ?? null) === want) { hit = list[i]; break; }
    if (!hit) hit = list[list.length - 1];
  }
  if (hit) {
    hit.sinceTick = Math.round((hit.sinceTick * hit.amount + tick * add) / (hit.amount + add));
    hit.amount += add;
    if (fs) hit.feeder = (hit.feeder || 0) + fs;
  } else {
    const p = { amount: add, sourceX, sourceY, sinceTick: tick };
    if (xfer) p.xfer = true; // lazy: cargo transferred from another station (keeps its age while waiting)
    if (fs) p.feeder = fs;
    if (want !== null) p.dest = want;
    if (wantVia !== null) p.via = wantVia; // cargodist: the flow via this parcel is routed by (OpenTTD FlowStat)
    list.push(p);
  }
  return add;
}

/**
 * Take up to `amount` of a cargo from a station (oldest first).
 * `pred` (cargodist): only parcels for which pred(parcel) is true are taken; others stay in the list.
 * `feeder` is the feeder share of the units taken (present only when non-zero).
 * `dests` (present only when some taken parcel has a destination) maps 'u' (no destination) or the
 * destination station id to the amount taken.
 * @returns {{amount:number,sourceX:number,sourceY:number,sinceTick:number,feeder?:number,dests?:object}}
 */
export function takeWaiting(st, cargoId, amount, pred, tick) {
  const list = st.cargo[cargoId] || [];
  let taken = 0, sx = 0, sy = 0, since = 0, feeder = 0, anyDest = false;
  const dests = {};
  for (let i = 0; taken < amount && i < list.length;) {
    const p = list[i];
    if (pred && !pred(p)) { i++; continue; }
    const n = Math.min(p.amount, amount - taken);
    sx += p.sourceX * n; sy += p.sourceY * n;
    // produced here (no xfer flag): age 0 at pickup, OpenLoco Station.cpp enrouteAge stays 0 at the origin station
    since += (tick !== undefined && !p.xfer ? tick : p.sinceTick) * n;
    if (p.feeder) {
      const fs = p.amount === n ? p.feeder : Math.round((p.feeder * n) / p.amount);
      feeder += fs;
      p.feeder -= fs;
      if (!p.feeder) delete p.feeder;
    }
    const dk = p.dest == null ? 'u' : String(p.dest);
    if (p.dest != null) anyDest = true;
    dests[dk] = (dests[dk] || 0) + n;
    taken += n;
    p.amount -= n;
    if (p.amount <= 0) list.splice(i, 1);
    else i++;
  }
  if (taken === 0) return { amount: 0, sourceX: st.x, sourceY: st.y, sinceTick: 0 };
  const out = { amount: taken, sourceX: Math.round(sx / taken), sourceY: Math.round(sy / taken), sinceTick: Math.round(since / taken) };
  if (feeder) out.feeder = feeder;
  if (anyDest) out.dests = dests;
  return out;
}

/**
 * Whether a station may take cargo from a producer (industry output or town passengers/mail).
 * OpenTTD order.selectgoods (on by default): only after a vehicle has tried to load this cargo there.
 * Off: every station takes it. Default on = the previous behaviour (lastPickup set).
 */
export function acceptsFromSource(state, st, cargoId) {
  if (getSetting(state, 'selectGoods') === false) return true;
  return st.lastPickup[cargoId] !== undefined;
}

/**
 * Mark that a vehicle tried to load cargo at the station (enables production delivery).
 */
export function markPickup(state, st, cargoId, speedKmh) {
  if (st.lastPickup[cargoId] === undefined && st.rating[cargoId] === undefined) st.rating[cargoId] = 75; // OpenLoco initial rating 150/200
  st.lastPickup[cargoId] = state.tick;
  if (speedKmh) st.lastSpeed = speedKmh;
}

/**
 * OpenLoco VehicleHead.cpp:3466-3478: after a real pickup of cargo at the station, the per-cargo carrier stats
 * (StationCargoStats.vehicleSpeed / vehicleAge) become the average of the previous carrier and this one:
 * first pickup sets them, later pickups use (old + new) >> 1. Speed is km/h (vehicle model max speed),
 * age in 256-day units ((day - creationDay) / 256, clamped to 255). Lazy field: st.carrier[cargoId].
 */
export function recordCarrier(st, cargoId, speedKmh, ageDays) {
  const newSpeed = speedKmh | 0;
  const newAge = Math.min(255, Math.floor((ageDays || 0) / 256));
  st.carrier = st.carrier || {};
  const c = st.carrier[cargoId];
  if (c) {
    c.speed = Math.floor((c.speed + newSpeed) / 2);
    c.age = Math.floor((c.age + newAge) / 2);
  } else {
    st.carrier[cargoId] = { speed: newSpeed, age: newAge };
  }
}

/** Tiles of the station of the given kind. */

/** Max bounding-box side (tiles) of one station (OpenTTD station_spread default). */
export const STATION_SPREAD = 12;

/**
 * True when the bounding box of a station's tiles plus `extra` fits in `limit` (default STATION_SPREAD; player builds pass the stationSpread setting).
 * @param {{tiles:{x:number,y:number}[]}} st station record (may be null: only `extra`)
 * @param {{x:number,y:number}[]} extra tiles about to be added
 */
export function spreadOk(st, extra, limit = STATION_SPREAD) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const all = [...(st ? st.tiles : []), ...extra];
  for (const p of all) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return x1 - x0 + 1 <= limit && y1 - y0 + 1 <= limit;
}

/**
 * Own stations 4-adjacent to any of the tiles (deduplicated, in scan order).
 * @returns {object[]}
 */
export function adjacentStations(state, tiles) {
  const { map } = state;
  const out = [];
  for (const p of tiles) {
    for (const d of DIRS) {
      const nx = p.x + d.dx, ny = p.y + d.dy;
      if (!inBounds(map, nx, ny)) continue;
      const b = map.tiles[ny * map.width + nx].building;
      if (b && b.type === 'station') {
        const st = findStation(state, b.stationId);
        if (st && !out.includes(st)) out.push(st);
      }
    }
  }
  return out;
}
