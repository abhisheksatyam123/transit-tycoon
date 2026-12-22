/**
 * Airport command: a footprint of station tiles with building.kind 'airport' (city 6x4, small 4x3,
 * heliport 1x1; see airportTypes.js), a hangar (or helipad) tile that also registers an air depot,
 * and removal. City is the default: its records carry no `airportType` field (saves unchanged).
 */
import { airportType, AIRPORT_TYPES, DEFAULT_AIRPORT_TYPE } from './airportTypes.js';
import { constructionTotal } from '../../company/prices.js';
import { COSTS } from '../../../config/transport/costs.js';
import { spend } from '../../company/economy.js';
import { ERR, clearingCost, clearTerrain, coordsOk, checkMoney, objectError } from '../build/trackRules.js';
import { createStation, adjacentStation, spreadOk, refreshKinds, recomputeAcceptance } from '../stations/stations.js';
import { allocId, findTown, nearestTown } from '../../core/state.js';
import { spreadLimit, distantJoinRefused } from '../stations/cmdStation.js';
import { companyById, ownerMismatch, stampOwner, RIVAL_OWNED } from '../../core/owner.js';
import { findStation } from '../../core/state.js';
import { clearHouseAt } from '../../city/largeHouses.js';
import { levelThenBuild } from '../../world/levelFootprint.js';
import '../../core/settings.js';
import { isAirportTypeUnlocked, getProgressionRequirement, isProgressionGated } from '../../progression/techTree.js';
import { unlockRefusal } from '../../progression/unlocks.js';
import { markAreaDirty } from '../../world/map.js';

/**
 * Build an airport with its top-left footprint corner at (x,y). opts.type: airport type id (default city).
 * Houses inside the footprint are demolished (costs money); water, rail, road, industries and
 * other stations block. Joins an adjacent station, else creates "<nearest town> Airport".
 * @returns {{ok:true,cost:number,stationId:number|null,depotId:number|null}|{ok:false,error:string}}
 */
export function buildAirport(ctx, x, y, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  const typeId = opts.type && AIRPORT_TYPES[opts.type] ? opts.type : DEFAULT_AIRPORT_TYPE;
  const type = airportType(typeId);
  if (!isAirportTypeUnlocked(state, typeId, opts.owner)) {
    if (isProgressionGated(state)) {
      const req = getProgressionRequirement(state, typeId) || getProgressionRequirement(state, 'airport');
      const msg = unlockRefusal(state, 'airport', typeId) || ('Requires research: ' + (req ? req.name : 'Aviation'));
      return { ok: false, error: msg, reason: msg };
    }
    return { ok: false, error: type.name + ' not yet available (from ' + type.introYear + ')' };
  }
  if (opts.levelGround) { // level the footprint to one height, then build: one action, one cost (simulation/world/levelFootprint.js)
    const fp = coordsOk(map, x, y, x + type.w - 1, y + type.h - 1) ? { x0: x, y0: y, x1: x + type.w - 1, y1: y + type.h - 1 } : null;
    if (fp) return levelThenBuild(ctx, fp, opts, (c, o) => buildAirport(c, x, y, o));
  }
  const tagged = typeId !== DEFAULT_AIRPORT_TYPE; // city stays untagged
  if (!coordsOk(map, x, y, x + type.w - 1, y + type.h - 1)) return { ok: false, error: ERR.bounds };
  // opts.owner: a rival company builds and pays (gap #25 AI air routes); null = the player
  const payee = companyById(state, opts.owner ?? null);
  if (opts.owner != null && !payee) return { ok: false, error: 'Unknown company' };
  const tiles = type.layout.map((p) => ({ x: x + p.dx, y: y + p.dy, dx: p.dx, dy: p.dy, part: p.part }));
  let cost = type.cost, minH = Infinity, maxH = -Infinity;
  const houses = [];
  for (const p of tiles) {
    const t = map.tiles[p.y * map.width + p.x];
    if (t.terrain === 'water') return { ok: false, error: ERR.water };
    if (objectError(t)) return { ok: false, error: objectError(t) };
    minH = Math.min(minH, t.height); maxH = Math.max(maxH, t.height);
    const b = t.building;
    if (b) {
      if (b.type !== 'house') return { ok: false, error: ERR[b.type] || 'Tile occupied' };
      houses.push(p); cost += COSTS.demolishHouse;
      continue;
    }
    if (t.rail || t.road) return { ok: false, error: ERR.track };
    cost += clearingCost(t);
  }
  if (maxH - minH > 1) return { ok: false, error: `${type.name} needs flat land (heights differ by more than 1)` };
  cost = constructionTotal(state, cost);
  const money = checkMoney(state, cost, payee || state.company);
  if (money) return money;
  let existing = adjacentStation(state, tiles);
  if (opts.joinStationId != null) {
    if (distantJoinRefused(state, opts, tiles)) return { ok: false, error: 'Distant join is disabled in game settings' };
    const joined = findStation(state, opts.joinStationId);
    if (!joined || !spreadOk(joined, tiles, spreadLimit(state))) return { ok: false, error: 'Station too spread out' };
    existing = joined;
  } else if (existing && !spreadOk(existing, tiles, spreadLimit(state))) return { ok: false, error: 'Station too spread out' };
  if (existing && ownerMismatch(existing, opts)) return { ok: false, error: RIVAL_OWNED };
  if (opts.dryRun) return { ok: true, cost, stationId: existing ? existing.id : null, depotId: null };
  for (const p of houses) {
    const t = map.tiles[p.y * map.width + p.x];
    if (!t.building) continue; // cleared with an earlier part of a multi-tile house
    if (t.building.size) { clearHouseAt(state, p.x, p.y); continue; }
    const town = findTown(state, t.building.townId);
    if (town) town.houses = town.houses.filter((h) => h.x !== p.x || h.y !== p.y);
    t.building = null; t.owner = null;
  }
  const st = existing || stampOwner(state, createStation(state, x, y), opts.owner ?? null);
  if (!existing) st.name = airportName(state, x, y, type.name);
  // one air depot per hangar tile (international: two); the first one is the build's depotId
  const depotIds = new Map();
  let depotId = null;
  for (const p of tiles) {
    if (p.part !== type.depotPart) continue;
    const id = allocId(state);
    if (depotId === null) depotId = id;
    depotIds.set(`${p.x},${p.y}`, id);
    const depot = { id, kind: 'air', x: p.x, y: p.y, dir: 4 };
    if (tagged) depot.airportType = typeId;
    state.depots.push(stampOwner(state, depot, opts.owner ?? null));
  }
  for (const p of tiles) {
    const t = map.tiles[p.y * map.width + p.x];
    clearTerrain(t);
    const building = { type: 'station', stationId: st.id, kind: 'airport', part: p.part, dx: p.dx, dy: p.dy };
    if (tagged) building.airportType = typeId;
    if (p.part === type.depotPart) building.depotId = depotIds.get(`${p.x},${p.y}`);
    t.building = building;
    t.owner = opts.owner != null ? 'rival' : 'company'; // rival airport tiles: no player upkeep (simulation/company/economy.js)
    st.tiles.push({ x: p.x, y: p.y, kind: 'airport' });
  }
  const area = { x0: x, y0: y, x1: x + type.w - 1, y1: y + type.h - 1 };
  markAreaDirty(map, area);
  refreshKinds(st);
  recomputeAcceptance(state, st);
  spend(payee || state.company, 'construction', cost);
  return { ok: true, cost, stationId: st.id, depotId, area };
}

/** "<nearest town> Airport" (or "Heliport"), made unique. */
function airportName(state, x, y, typeName) {
  const town = nearestTown(state, x, y);
  const suffix = typeName === 'Heliport' ? 'Heliport' : (typeName === 'eVTOL Vertiport' ? 'Vertiport' : 'Airport');
  const base = `${town ? town.name : 'Metro'} ${suffix}`;
  const used = new Set(state.stations.map((s) => s.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Origin (top-left corner) of the airport a station-tile building belongs to. */

/** True when an air depot (hangar) at origin (ox,oy) holds stopped aircraft. */

/**
 * Remove a whole airport: all footprint station tiles, the air depot record and the tiles' building.
 * @param {{state:object}} ctx
 * @param {number} ox origin x
 * @param {number} oy origin y
 */

/**
 * Open or close an airport to incoming aircraft (OpenTTD CmdOpenCloseAirport, station_cmd.cpp:2834, which
 * flips AirportBlock::AirportClosed). A closed airport refuses landings: arriving aircraft hold (circle) and
 * land once reopened. Take-offs are not affected (OpenTTD checks the flag only on the landing branch).
 * Lazy: st.airportClosed exists only while closed; absent = open. Owner-checked like the other commands.
 * @param {object} ctx game context
 * @param {number} stationId station id
 * @param {boolean} closed true = close, false = open
 * @param {{owner?:string|null,dryRun?:boolean}} [opts]
 * @returns {{ok:boolean,error?:string,cost?:number,closed?:boolean}}
 */
export function setAirportClosed(ctx, stationId, closed, opts = {}) {
  const st = findStation(ctx.state, stationId);
  if (!st) return { ok: false, error: 'Unknown station' };
  if (!(st.kinds && st.kinds.airport) && !(st.tiles || []).some((t) => t.kind === 'airport')) return { ok: false, error: 'Not an airport' };
  if (ownerMismatch(st, opts)) return { ok: false, error: RIVAL_OWNED };
  if (opts.dryRun) return { ok: true, cost: 0, closed: !!closed };
  if (closed) st.airportClosed = true;
  else delete st.airportClosed;
  return { ok: true, cost: 0, closed: !!closed };
}
