/**
 * Per-tick vehicle state machine: movement along paths, arrival, loading, lost handling.
 * Queueing (simulation/transport/signals/blocking.js): a vehicle does not enter a tile still occupied by a vehicle moving the same way
 * ahead of it, so it queues behind it (oncoming traffic passes; a road stop bay blocks both ways), and
 * vehicles loading at a stop block the bay. A vehicle blocked by a moving vehicle for BLOCK_TIMEOUT_TICKS turns
 * around (trains reverse, road vehicles back up one tile), then waits another full timeout.
 * Signals are not simulated; head-on trains on single track pass each other.
 */
import { TICKS_PER_DAY, DIRS, dirBetween } from '../../core/constants.js';
import { landSpeedStep, airSpeedStep, gradeMph, hillCrawlStep, DIAGONAL_STEP, MPH_TO_TILES_PER_TICK, AIR_MPH_TO_TILES_PER_TICK } from './vehicleMotion.js';

/** OL taxi speed cap for aircraft on the ground (VehicleHead.cpp:2074/2098 20_mph), in air tiles per tick. */
const TAXI_TILES = 20 * AIR_MPH_TO_TILES_PER_TICK;

/** OL VehicleHead.cpp:2858-2866: broken-down ships target 5 mph. */
const BROKEN_SHIP_MPH = 5;
import { curveSpeedLimitKmh, roadCurveTargetTiles, tramCurveTargetTiles, realisticTrainSpeedStep } from './trainRealistic.js';
import { realisticRoadSpeedStep, roadAccelerationCapTiles, roadCardinalStep, roadReversing } from './roadRealistic.js';
import { KMH_TO_TILES_PER_TICK } from './vehicleMotion.js';
import { bridgeType } from '../../../config/transport/bridges.js';
import { roadSurfaceSpeedCap } from '../road/roadSurface.js';
import { roadType, roadTypeOf } from '../../../config/transport/roadTypes.js';
import { getCityEventMultipliers } from '../../city/cityEvents.js';
import { isArctic, snowLineOf } from '../../world/climate.js';
import { connected, oneWayAllows } from '../build/network.js';
import { findStation, findDepot } from '../../core/state.js';
import { historyNeeded, vehicleModel } from './vehicles.js';
import { layerOf, stopKindOk, orderGoals, depotGoals, planRoute, findVehiclePath, flipTrain, canFlipTrain, needsElectric, trainTrack } from '../routing/routing.js';
import { altitudeAt, isRunwayCentre } from '../air/aircraft.js';
import { isHelicopter } from '../air/airportTypes.js';
import { airSlotFree, airTookRunway, holdFlyLeg } from '../air/airportFsa.js';
import { ftaHeliFor, heliDepartPath, heliAnyFree, ftaGroundFor, ftaBlocked, ftaPartTiles, ftaRunwayBusy, takeoffViaTerminal, taxiPath, clearGround, setGroundPath, ftaCanLand, ftaParked, ftaClaimed, ftaNextIsTaxi } from '../air/airportGround.js';
import { trainEnters } from '../rail/trainCollision.js'; // vehicleCollisions setting (off by default)
import { checkRailCollision, checkRoadCollision, applyCollisionImpact, tickCrashedVehicle } from '../rail/collisionSim.js';
import { maybeCrashLanding } from '../air/planeCrash.js'; // planeCrashes setting (off by default)
import { shipLinkOk, shipSpeedStep, shipStepLen } from '../water/shipPath.js';
import { shipArrive } from '../water/shipOrders.js';
import { servicePerformed, serviceDueNow } from './service.js';
import { refitCore } from './refit.js';
import { autorenewVehicle } from './autorenew.js';
import { dayNumber } from '../../core/date.js';
import { getSetting } from '../../core/settings.js';
import { currentOrder, advanceOrder, arriveAtStation, loadingTick, stopMode, isDepotOrder, isNearestDepotOrder, noteDepotDeparture } from '../orders/orders.js';
import { unbunchArrive, unbunchWaits, unbunchDepart } from '../orders/unbunch.js';
import { resolveConditionals } from '../orders/condOrders.js';
import { notify } from '../../core/news.js';
import { BLOCK_TIMEOUT_TICKS, DRIVE_THROUGH_TICKS, occupancyLayer, blockerOn, scanTileOccupancy, assignRoadLane, vehiclesOn, trainInBlock, bayInUse, vehicleDir, approachBlocker, sameTileLeader, laneMergeBlocker } from '../signals/blocking.js';
import { canCrossJunction } from '../road/trafficSignals.js';
import { isTurnAllowed } from '../road/laneControl.js';
import { articParts } from './articulated.js';
import { guardedBlock } from '../signals/signals.js';
import { typedGate, releaseReservations, clearVehicleReservations } from '../signals/pathSignals.js';
import { overtakeEnabled, overtakeBlocker, tryOvertake, overtakeTick, overtakeSpeed } from '../road/roadOvertake.js';
import { CROSSING_HOLD, entersBarred } from '../road/levelCrossing.js';
import { consistMaxSpeedTiles } from './consist.js';
import { fuelEnabled, vehicleFuelRatio, needsFuelDetour, findNearestRefuelGoals, refuelVehicleNearTile } from './fuel.js'; // fuelSupply setting (off = inert)

/** Ticks between path retries for lost vehicles. */
const LOST_RETRY_TICKS = 2 * TICKS_PER_DAY;
/** Bitmask popcount for 4-bit road connection masks. */
const ROAD_DEG = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
/** Hold sentinel for a road vehicle stopped by traffic lights / priority yield. */
const TRAFFIC_HOLD = Object.freeze({ id: -1, state: 'traffic' });
/** Progress stop line before a blocked next tile (0.35 keeps nose before tile boundary; 0 inside depots). */
const STOP_PROGRESS = 0.35;
/** A block lasting this long survives the vehicle creeping up to the stop line again (short stop-and-go still resets it). */
const PERSISTENT_BLOCK_TICKS = 16;
/** Subtle road speed multiplier on snowy tiles above the arctic snowline in Republic Mode. */
const SNOW_ROAD_SPEED_MUL = 0.85;

/**
 * Advance one vehicle by one tick.
 * @param {{state:object, emit:Function}} ctx
 * @param {object} v vehicle
 */
export function vehicleTick(ctx, v) {
  if (v.kind === 'aircraft' && v.state !== 'running' && v.state !== 'broken') v.alt = 0;
  if (v.blockedTicks && v.state !== 'running' && !crawling(v)) clearBlock(v);
  if (v.resv) releaseReservations(ctx.state, v); // path signal reservations (simulation/transport/signals/pathSignals.js); only when held
  switch (v.state) {
    case 'depot':
      if (v.ubHold) unbunchRelease(ctx, v); // waiting to unbunch: leaves when its spread departure is due
      else if (v.departPending) tryDepart(ctx, v); // queued behind a busy exit
      return;
    case 'stopped':
      return;
    case 'crashed':
      return tickCrashedVehicle(ctx, v);
    case 'broken': // OL VehicleHead::updateBreakdown: a broken road/rail/ship crawls on (capped), aircraft and UFO-frozen stay put
      if (--v.breakdownTicks <= 0) { v.breakdownTicks = 0; delete v.breakdownFrozen; v.state = 'running'; return; }
      // breakdownStop (default off, OpenTTD vehicle.cpp:1397-1398): stand still until repaired and never end the
      // breakdown early at a stop (returns before move()/moveShip(), so no arrival/replan can change the state).
      if (v.kind !== 'aircraft' && getSetting(ctx.state, 'breakdownStop')) { v.speed = 0; return; }
      if (!crawling(v)) { v.speed = 0; return; }
      if (v.kind === 'ship') moveShip(ctx, v); else move(ctx, v);
      if (v.state !== 'broken') { v.breakdownTicks = 0; delete v.breakdownFrozen; } // reached a stop / replanned: the breakdown ends with the state change
      return;
    case 'lost':
      if (ctx.state.tick >= v.retryTick) replan(ctx, v);
      return;
    case 'condWait': // G7: holding at a timetabled conditional wait; replan re-tests the lateness-adjusted hold
      if (v.retryTick == null || ctx.state.tick >= v.retryTick) replan(ctx, v);
      return;
    case 'loading':
      if (loadingTick(ctx, v)) {
        if (v.intermediate) { // stop 'all' at a passed station: the order is still pending, continue to it
          delete v.intermediate;
          v.atStationId = null;
          v.state = 'running';
          replan(ctx, v);
          return;
        }
        advanceOrder(v);
        v.atStationId = null;
        v.state = 'running';
        if (v.serviceDue) startServiceTrip(ctx, v); // the stop is finished: service before the next order
        replan(ctx, v);
      }
      return;
    case 'running':
      // R11 fuelSupply: in Classic mode an empty tank holds the vehicle in place until refueled;
      // in Republic mode out-of-fuel vehicles enter a 20% limp-home crawl (applied in move/moveShip)
      // so they can crawl to their next refuel stop/depot instead of permanently bricking a save.
      if (fuelEnabled(ctx.state) && !getSetting(ctx.state, 'republicMode') && vehicleFuelRatio(ctx.state, v.id) <= 0) { v.speed = 0; return; }
      if (v.overtakeId !== undefined) overtakeTick(ctx, v); // OpenTTD overtaking state (simulation/transport/road/roadOvertake.js)
      if (v.kind === 'ship') { moveShip(ctx, v); return; }
      if (v.kind === 'aircraft' && v.ftaGroundEnd != null) { // FTA ground phase (simulation/transport/air/airportGround.js)
        if (v.pathIndex > v.ftaGroundEnd) clearGround(v); // airborne (or taxi finished): flight rules again
        else if (ftaBlocked(ctx.state, v)) { v.ftaWait = (v.ftaWait || 0) + 1; v.speed = 0; v.alt = 0; return; }
        else if (v.ftaWait) delete v.ftaWait;
      }
      if (v.kind === 'aircraft' && v.hold && heliHoldPadFree(ctx, v)) { delete v.hold; replan(ctx, v); return; } // holding helicopter: a pad opened
      move(ctx, v);
      if (v.kind === 'aircraft') { v.alt = v.ftaGroundEnd != null ? 0 : altitudeAt(v, isHelicopter(v)); if (v.hold) v.alt = 1; } // holding: cruise height
      return;
    default:
  }
}

/**
 * Plan a new route for the vehicle towards its depot target or current order.
 * Sets state to 'running', 'stopped' (no orders) or 'lost' (no path).
 * @returns {boolean} true when a route exists
 */
export function replan(ctx, v) {
  const { state } = ctx;
  let goals;
  const noDepotTrip = v.goingToDepot === null || v.goingToDepot === undefined;
  // Wave 18 (Republic Mode): low-fuel road vehicles detour to the nearest reachable refuel station.
  if (noDepotTrip && v.kind === 'road' && !(v.fuelDetourRetryTick > state.tick) && (v.fuelDetour || needsFuelDetour(state, v))) {
    const refuelGoals = findNearestRefuelGoals(state, v);
    if (refuelGoals.length && planRoute(state, v, refuelGoals)) {
      v.fuelDetour = true;
      v.state = 'running';
      v.lostSince = null;
      return true;
    }
    if (v.fuelDetour) delete v.fuelDetour;
  }
  if (noDepotTrip && v.orders.length && skipNotDueDepotOrders(state, v)) { v.state = 'stopped'; v.speed = 0; v.path = []; v.pathIndex = 0; v.progress = 0; return false; }
  // conditional orders (simulation/transport/orders/condOrders.js): evaluated only here, when the vehicle advances to them
  if (noDepotTrip && v.orders.length && !resolveConditionals(state, v)) { if (v.state !== 'condWait') v.state = 'stopped'; v.speed = 0; v.path = []; v.pathIndex = 0; v.progress = 0; return false; }
  const order = noDepotTrip && v.orders.length ? currentOrder(v) : null;
  const toDepotOrder = isDepotOrder(order);
  if (v.kind === 'aircraft' && noDepotTrip && v.orders.length && !toDepotOrder && ftaReplan(ctx, v)) return true;
  if (v.goingToDepot !== null && v.goingToDepot !== undefined) {
    goals = depotGoals(state, v, v.goingToDepot);
    if (!goals.length) { v.goingToDepot = null; return replan(ctx, v); }
  } else if (toDepotOrder) { // go-to-depot order: the order's depot; a removed depot order is skipped
    // nearest: every depot of the vehicle's kind (planRoute takes the cheapest reachable one); else the fixed depot
    goals = depotGoals(state, v, isNearestDepotOrder(order) ? undefined : order.depotId);
    if (!goals.length) { // the depot is gone: skip that order (all depot orders gone -> nothing to do)
      if (v.orders.every((o) => isDepotOrder(o))) { v.state = 'stopped'; v.speed = 0; v.path = []; v.pathIndex = 0; v.progress = 0; return false; }
      advanceOrder(v);
      return replan(ctx, v);
    }
  } else {
    if (!v.orders.length) { v.state = 'stopped'; v.speed = 0; v.path = []; v.pathIndex = 0; v.progress = 0; return false; }
    goals = orderGoals(state, v);
  }
  if (goals.length && planRoute(state, v, goals)) {
    v.state = 'running';
    v.lostSince = null;
    return true;
  }
  if (v.state !== 'lost') {
    v.state = 'lost';
    v.lostSince = state.tick;
    const order = currentOrder(v);
    const st = order && findStation(state, order.stationId);
    notify(ctx, `${v.name} is lost: no route to ${v.goingToDepot != null ? 'depot' : st ? st.name : 'destination'}.`, 'bad', v.tx, v.ty, 'advice');
  }
  v.speed = 0;
  v.path = [{ x: v.tx, y: v.ty }];
  v.pathIndex = 0;
  v.progress = 0;
  v.retryTick = state.tick + LOST_RETRY_TICKS;
  return false;
}

/**
 * A service-only go-to-depot order whose vehicle is not due for service is skipped (advance past it).
 * Exception (opt-in depotRefitAlwaysVisits, OpenTTD order_cmd.cpp:1665-1669): an order that also carries a
 * refit always visits, so the refit runs even when service is not due.
 */
function depotOrderNotDue(state, v, o) {
  if (!isDepotOrder(o) || !o.serviceOnly || serviceDueNow(state, v)) return false;
  if (o.refit != null && getSetting(state, 'depotRefitAlwaysVisits') === true) return false;
  return true;
}

/**
 * Skip the current order(s) while they are service-only depot orders that are not due (bounded by the list).
 * @returns {boolean} true when every order is such a skipped depot order (nothing left to drive to)
 */
function skipNotDueDepotOrders(state, v) {
  for (let k = 0; k < v.orders.length; k++) {
    if (!depotOrderNotDue(state, v, currentOrder(v))) return false;
    advanceOrder(v);
  }
  return true;
}

/**
 * FTA ground start (OpenTTD AircraftEventHandler_AtTerminal / TakeOff): at its own airport the aircraft taxis to a
 * terminal (hangar -> terminal); elsewhere it taxis to the runway and takes off. Returns false (old flight rules)
 * for helicopters, other airport types and planes not standing on an FTA airport tile.
 */
function ftaReplan(ctx, v) {
  const { state } = ctx;
  const b = state.map.tiles[v.ty * state.map.width + v.tx].building;
  if (ftaHeliFor(v, b)) return heliReplan(ctx, v, b);
  if (!ftaGroundFor(v, b)) return false;
  const order = currentOrder(v);
  const st = order && findStation(state, order.stationId);
  const here = findStation(state, b.stationId);
  if (!st || !here) return false;
  delete v.hold;
  if (st.id === here.id) { // at its own airport: taxi to a terminal (free one if there is one)
    const terms = ftaPartTiles(state, here, 'terminal');
    // Single pass instead of filter(): same order, one array allocation fewer.
    const free = [];
    for (const t of terms) if (!ftaClaimed(state, v, t.x, t.y)) free.push(t);
    if (!free.length) return false; // all terminals taken: the old flight rules (circle until a slot frees)
    const p = taxiPath(state, here, v.tx, v.ty, free, (x, y) => ftaParked(state, v, x, y));
    if (!p) return false;
    setGroundPath(v, { path: p, groundEnd: p.length - 1 });
    return true;
  }
  const goals = orderGoals(state, v);
  const p = goals.length ? takeoffViaTerminal(state, here, v.tx, v.ty, goals, (x, y) => ftaParked(state, v, x, y), v) : null;
  if (!p) return false;
  setGroundPath(v, p);
  return true;
}

/**
 * A holding helicopter at a pad-type airport re-checks the helipads every tick (not only at its loop corners), so a
 * freed pad goes to the first helicopter that sees it instead of whichever one happens to be at a corner.
 */
function heliHoldPadFree(ctx, v) {
  const { state } = ctx;
  const ab = state.map.tiles[v.hold.y * state.map.width + v.hold.x].building;
  if (!ftaHeliFor(v, ab)) return false;
  const order = currentOrder(v);
  const hst = order && findStation(state, order.stationId);
  return !!hst && heliAnyFree(state, v, hst);
}

/**
 * Helicopter departure (OpenTTD helicopter TakeOff): from a hangar it taxis to a free helipad and lifts off there;
 * from a pad it lifts off at once. Returns false (flight rules) when it stays at its own station or no pad is free.
 */
function heliReplan(ctx, v, b) {
  const { state } = ctx;
  const order = currentOrder(v);
  const st = order && findStation(state, order.stationId);
  const here = findStation(state, b.stationId);
  if (!st || !here || st.id === here.id) return false;
  delete v.hold;
  const goals = orderGoals(state, v);
  const p = goals.length ? heliDepartPath(state, here, v, b, goals, (x, y) => ftaParked(state, v, x, y)) : null;
  if (!p) return false;
  setGroundPath(v, p);
  return true;
}

/**
 * FTA landing at the runway centre of st (OpenTTD LANDING -> ENDLANDING -> terminal): holds while the runway is
 * taken or no terminal tile is free, else taxis to the nearest free terminal (the loading starts there).
 * @returns {boolean} true when handled (holding or taxiing); false for no FTA ground path (use the old arrival)
 */
function ftaLand(ctx, v, st, b) {
  const { state } = ctx;
  if (ftaRunwayBusy(state, st, v)) { holdFlyLeg(state, v, v.tx, v.ty); return true; }
  const terms = ftaPartTiles(state, st, 'terminal');
  const free = [];
  for (const t of terms) if (!ftaClaimed(state, v, t.x, t.y)) free.push(t);
  const p = free.length ? taxiPath(state, st, v.tx, v.ty, free, (x, y) => ftaParked(state, v, x, y)) : null;
  if (!p) { holdFlyLeg(state, v, v.tx, v.ty); return true; }
  delete v.hold;
  if (maybeCrashLanding(ctx, v, st)) return true; // landing crash: vehicle removed
  setGroundPath(v, { path: p, groundEnd: p.length - 1 });
  return true;
}

/** Move a ship along its water path (simulation/transport/water/shipPath.js): no queueing, no signals; links are open water tiles. */
function moveShip(ctx, v) {
  const { state } = ctx;
  if (!v.path.length || v.pathIndex >= v.path.length - 1) { onPathEnd(ctx, v); return; }
  const diag = getSetting(state, 'shipDiagonal') === true;
  if (v.progress === 0 && !shipLinkOk(state.map, v, diag)) { replan(ctx, v); return; }
  // OL VehicleHead.cpp:2858-2866: a broken-down ship is capped at 5 mph; Republic empty-tank crawls at 20%
  let shipCap = v.state === 'broken' ? Math.min(v.maxSpeed, BROKEN_SHIP_MPH * MPH_TO_TILES_PER_TICK) : v.maxSpeed;
  const fuelLimpShip = fuelEnabled(state) && getSetting(state, 'republicMode') === true && vehicleFuelRatio(state, v.id) <= 0;
  if (fuelLimpShip) shipCap = Math.min(shipCap, v.maxSpeed * 0.2);
  v.speed = shipSpeedStep(v, shipCap);
  if (fuelLimpShip && v.speed > shipCap) v.speed = shipCap;
  v.progress += v.speed;
  if (v.blockedTicks) clearBlock(v);
  const keep = historyNeeded(v);
  while (v.progress >= shipStepLen(v.path, v.pathIndex)) {
    v.progress -= shipStepLen(v.path, v.pathIndex);
    v.pathIndex++;
    const p = v.path[v.pathIndex];
    v.tx = p.x; v.ty = p.y;
    v.history.unshift({ x: p.x, y: p.y });
    if (v.history.length > keep) v.history.length = keep;
    if (v.pathIndex >= v.path.length - 1) { v.progress = 0; onPathEnd(ctx, v); return; }
    if (!shipLinkOk(state.map, v, diag)) { v.progress = 0; replan(ctx, v); return; }
  }
}

/**
 * Orders with a stop mode (OpenTTD ONSF_*), checked on each tile a train or road vehicle enters mid-path:
 * - 'all' (stop at all stations): a station of the vehicle's company on the path stops it; it loads / unloads
 *   there and then continues to the current order (simulation/transport/orders/orders.js loadingTick).
 * - 'via' (go via): entering the order's own station passes it: the order counts as reached, no stop.
 * @returns {boolean} true when the vehicle stopped or moved on to another order (its path was replaced)
 */
function passStation(ctx, v) {
  if (v.kind !== 'train' && v.kind !== 'road') return false;
  const order = currentOrder(v);
  if (!order || v.goingToDepot != null) return false;
  const mode = stopMode(order);
  if (mode === 'non') return false;
  const { state } = ctx;
  const t = state.map.tiles[v.ty * state.map.width + v.tx];
  const b = t.building;
  const wp = b && b.type === 'station' && b.kind === 'waypoint'; // rail waypoint: only its own go-via order counts
  const st = b && b.type === 'station' && (wp || stopKindOk(v, b.kind)) ? findStation(state, b.stationId) : null;
  // a station's platform tiles are consecutive: serve it once, not on every tile of it (v.passedStationId, lazy)
  if (!st || st.id !== v.passedStationId) delete v.passedStationId;
  if (!st || (st.ownerId ?? null) !== (v.ownerId ?? null)) return false;
  if (st.id === v.passedStationId) return false;
  if (st.id === order.stationId) {
    if (mode !== 'via') return false; // the destination itself: the normal path-end rules apply
    advanceOrder(v);
    replan(ctx, v);
    return true;
  }
  if (mode !== 'all' || wp) return false;
  v.passedStationId = st.id;
  arriveAtStation(ctx, v, st, true);
  return true;
}

/** A broken-down vehicle that keeps moving at reduced speed (OL Vehicle1.cpp:190-197); aircraft and UFO-frozen ones stop. */
function crawling(v) {
  return v.state === 'broken' && v.kind !== 'aircraft' && !v.breakdownFrozen;
}

/** Move a running vehicle along its path. */
function move(ctx, v) {
  const { state } = ctx;
  if (!v.path.length || v.pathIndex >= v.path.length - 1) { onPathEnd(ctx, v); return; }
  const layer = layerOf(v);
  if (v.progress === 0 && !linkOk(state, layer, v)) { v.progress = 0; replan(ctx, v); return; }
  const tie = v.kind === 'aircraft' ? null : startTie(ctx, v);
  if (tie) { hold(ctx, v, tie); return; }
  const blocker = v.kind === 'aircraft' ? null : nextBlocker(ctx, v);
  const atSignal = heldAtSignal; // read now: only nextBlocker sets it
  if (v.kind === 'aircraft') {
    // planeSpeedFactor (OpenTTD vehicle.plane_speed, aircraft_cmd.cpp): speed limit divided by N; 1 = unchanged
    const pf = getSetting(state, 'planeSpeedFactor') || 1;
    let aTarget = pf > 1 ? v.maxSpeed / pf : v.maxSpeed;
    // OL VehicleHead.cpp:2074/2098 taxiing target 20 mph: the ground phase taxi (not the runway roll) is capped
    if (v.ftaGroundEnd != null && aTarget > TAXI_TILES && ftaNextIsTaxi(state, v)) aTarget = TAXI_TILES;
    const fuelLimpAir = fuelEnabled(state) && getSetting(state, 'republicMode') === true && vehicleFuelRatio(state, v.id) <= 0;
    if (fuelLimpAir) aTarget = Math.min(aTarget, v.maxSpeed * 0.2);
    v.speed = airSpeedStep(v, aTarget);
    if (fuelLimpAir && v.speed > aTarget) v.speed = aTarget;
    // diagonal (Bresenham) steps are sqrt(2) tiles long (kMovementNibbleToDistance diagonal / straight)
    const a = v.path[v.pathIndex], b = v.path[v.pathIndex + 1];
    v.progress += a.x !== b.x && a.y !== b.y ? v.speed / DIAGONAL_STEP : v.speed;
  } else {
    const prevSpeed = v.speed;
    const grade = getSetting(state, 'gradients') ? gradeMph(state, v) : 0;
    // OTTD order max speed (GetMaxSpeed of the current order): the vehicle's cap while heading to that order.
    // Lazy: only an order with `maxSpeed` (km/h) lowers the cap; the common path is one array read.
    const cur = v.orders.length ? v.orders[v.orderIndex % v.orders.length] : null;
    // OpenTTD vehicle.wagon_speed_limits: a train may also be capped by its slowest wagon (setting off = v.maxSpeed).
    let maxTiles = v.kind === 'train' ? consistMaxSpeedTiles(state, v) : v.maxSpeed;
    if (cur && cur.maxSpeed > 0) { const c = cur.maxSpeed * KMH_TO_TILES_PER_TICK; if (c < maxTiles) maxTiles = c; }
    // Typed bridge (config/transport/bridges.js, OTTD train_cmd.cpp:437 / roadveh): the bridge's speed caps trains and road
    // vehicles on its tiles. Untyped tiles (the default bridge) only pay one property read.
    if (v.kind === 'train' || v.kind === 'road') {
      const W = state.map.width;
      const vLayer = v.kind === 'train' ? 'rail' : 'road';
      const ct = state.map.tiles[v.ty * W + v.tx];
      if (ct && ct.bridgeType !== undefined && (!ct.overBridge || ct.overBridge === vLayer)) {
        const bs = bridgeType(ct.bridgeType);
        if (bs) { const c = bs.speed * KMH_TO_TILES_PER_TICK; if (c < maxTiles) maxTiles = c; }
      }
      if (v.pathIndex + 1 < v.path.length) {
        const nb = v.path[v.pathIndex + 1], nt = state.map.tiles[nb.y * W + nb.x];
        if (nt && nt.bridgeType !== undefined && (!nt.overBridge || nt.overBridge === vLayer)) {
          const bs = bridgeType(nt.bridgeType);
          if (bs) { const c = bs.speed * KMH_TO_TILES_PER_TICK; if (c < maxTiles) maxTiles = c; }
        }
      }
    }
    // Road surface (simulation/transport/road/roadSurface.js): dirt/cobble tiles cap road vehicles; no field (asphalt/classic) = no cap.
    if (v.kind === 'road') {
      const st = state.map.tiles[v.ty * state.map.width + v.tx];
      const sCap = st && st.roadSurface !== undefined ? roadSurfaceSpeedCap(st) : Infinity;
      if (sCap !== Infinity) { const c = sCap * KMH_TO_TILES_PER_TICK; if (c < maxTiles) maxTiles = c; }
    }
    if (v.state === 'broken') { const c = v.maxSpeed / 4; if (c < maxTiles) maxTiles = c; } // OL Vehicle1.cpp:190: maxSpeed/4 while broken
    const fuelLimp = fuelEnabled(state) && getSetting(state, 'republicMode') === true && vehicleFuelRatio(state, v.id) <= 0;
    const fuelLimpCap = fuelLimp ? v.maxSpeed * 0.2 : Infinity;
    if (fuelLimp && fuelLimpCap < maxTiles) maxTiles = fuelLimpCap;
    if (v.kind === 'train') {
      // Curve speed cap (OpenLoco Vehicle1.cpp:180-188 / OTTD GetCurveSpeedLimit) in both models.
      // Realistic mode uses the OTTD tractive effort / drag / slope acceleration model;
      // original (default) mode caps the target fed into landSpeedStep.
      const lim = curveSpeedLimitKmh(v) * KMH_TO_TILES_PER_TICK;
      const target = lim < maxTiles ? lim : maxTiles;
      if (getSetting(state, 'trainAcceleration') === 'realistic') {
        v.speed = realisticTrainSpeedStep(v, vehicleModel(v), target, grade);
      } else {
        v.speed = landSpeedStep(v, vehicleModel(v), target, grade);
      }
    } else if (v.kind === 'road') {
      if (getSetting(state, 'republicMode') === true) {
        const map = state.map;
        const curTile = map && map.tiles ? map.tiles[v.ty * map.width + v.tx] : null;
        if (curTile) {
          const rt = roadTypeOf(curTile);
          const rSpec = rt ? roadType(rt) : null;
          if (rSpec && rSpec.speed > 0) {
            const roadCap = rSpec.speed * KMH_TO_TILES_PER_TICK;
            if (roadCap < maxTiles) maxTiles = roadCap;
          }
        }
        const evMul = getCityEventMultipliers(state).roadSpeedMul;
        if (evMul > 0 && evMul !== 1) maxTiles *= evMul;
        const snowCleared = curTile && typeof curTile.snowClearedUntil === 'number' && curTile.snowClearedUntil > state.tick;
        if (curTile && !snowCleared && (curTile.terrain === 'snow' || (isArctic(state) && (curTile.height | 0) >= snowLineOf(state)))) {
          maxTiles *= SNOW_ROAD_SPEED_MUL;
        }
      }
      maxTiles = Math.min(maxTiles, v.roadType === 'tram' && getSetting(state, 'tramCurveCap') ? tramCurveTargetTiles(v, v.maxSpeed) : roadCurveTargetTiles(v, v.maxSpeed));
      if (getSetting(state, 'roadAcceleration') === 'realistic') {
        // Realistic opt-in (roadRealistic.js): OTTD power/TE/drag model plus the 75 % cardinal / 50 % reverse caps.
        const reversing = roadReversing(v);
        const cap = roadAccelerationCapTiles(v, reversing, roadCardinalStep(v));
        if (cap < maxTiles) maxTiles = cap;
        v.speed = realisticRoadSpeedStep(v, vehicleModel(v), maxTiles, grade);
      } else {
        v.speed = landSpeedStep(v, vehicleModel(v), maxTiles, grade); // default: the original OpenLoco path
      }
      // Campaign only: road vehicles never stall on a hill (classic games keep the OpenLoco stall).
      if (grade > 0 && state.history10k?.enabled) v.speed = hillCrawlStep(v, vehicleModel(v), v.speed, maxTiles);
    } else {
      v.speed = landSpeedStep(v, vehicleModel(v), maxTiles, grade);
    }
    if (v.overtakeId !== undefined) v.speed = overtakeSpeed(v, prevSpeed, v.speed, maxTiles); // OTTD 512 vs 256
    if (fuelLimp && v.speed > fuelLimpCap) v.speed = fuelLimpCap;
    // OTTD bay-stop refusal (roadstop.cpp:225, roadveh_cmd.cpp:907/919): the vehicle does not enter the bay,
    // and with roadvehQueue off it does not queue for it either: it backs off and keeps driving (OTTD
    // roadveh_cmd.cpp reverses when the bay stop is unreachable).
    if (v.kind === 'road' && v.progress + v.speed >= 1 && bayEntryRefused(ctx, v)) {
      if (!turnAround(ctx, v)) hold(ctx, v, blocker || TRAFFIC_HOLD, true);
      return;
    }
    if (blocker) {
      const tileNow = state.map.tiles[v.ty * state.map.width + v.tx];
      const inDepot = v.pathIndex === 0 && tileNow && tileNow.building && tileNow.building.type === 'depot';
      const laneStagger = v.kind === 'road' && Number.isInteger(v.lane) ? Math.min(2, v.lane) * 0.13 : 0;
      const isVehBlocker = !atSignal && blocker !== TRAFFIC_HOLD && blocker !== CROSSING_HOLD && blocker.kind === 'road';
      const roadBaseStop = isVehBlocker && articParts(v) ? 0.06 : 0.28;
      const stopAt = inDepot ? 0 : (v.kind === 'road' ? Math.max(0.02, roadBaseStop - laneStagger) : STOP_PROGRESS);
      // Smooth longitudinal headway speed-matching / braking for road vehicles closing on a leader or stop line
      if (v.kind === 'road' && !inDepot && v.progress < stopAt) {
        const distToStop = stopAt - v.progress;
        const movingLeader = !atSignal && blocker !== TRAFFIC_HOLD && blocker !== CROSSING_HOLD
          && blocker.kind === 'road' && blocker.state === 'running' && (blocker.speed || 0) > 0.005;
        if (movingLeader && distToStop < 0.40) {
          const leadSpeed = blocker.speed || 0;
          if (v.speed > leadSpeed) {
            const blend = Math.max(0, Math.min(1, distToStop / 0.40));
            v.speed = leadSpeed + (v.speed - leadSpeed) * blend;
          }
        } else if (!movingLeader && distToStop < 0.35) {
          const brakeCap = Math.max(0.015, (v.maxSpeed || 0.06) * (distToStop / 0.35));
          if (v.speed > brakeCap) v.speed = brakeCap;
        }
      }
      // a road vehicle blocked half a day by a moving vehicle keeps holding (counts every tick) instead of creeping on
      const longBlocked = v.kind === 'road' && (v.blockedTicks || 0) >= TICKS_PER_DAY / 2 && blocker.state !== 'loading';
      if (v.progress + v.speed >= stopAt || longBlocked) {
        // roadvehDriveThrough (off = current): blocked too long by a moving vehicle, drive through it
        if (!shouldDriveThrough(ctx.state, v, blocker)) {
          // If blocked after already moving past the stop line (e.g. a cross-street vehicle turned onto the
          // junction ahead or blocked a depot apron), ease smoothly back to stopAt so bodies never overlap.
          if (v.kind === 'road' && v.progress > stopAt + 0.001) {
            v.progress = Math.max(stopAt, v.progress - 0.05);
          }
          hold(ctx, v, blocker, atSignal);
          return;
        }
        clearBlock(v); // blockedTicks restarts, so the next drive-through waits the full threshold again
      }
    }
    v.progress += v.speed;
  }
  // still creeping up to the stop line of a blocked tile: keep blockedTicks (else creep/pull-back flutter hides deadlock cycles)
  if (v.blockedTicks && !(blocker && v.blockedTicks >= PERSISTENT_BLOCK_TICKS)) clearBlock(v);
  const keep = historyNeeded(v);
  while (v.progress >= 1) {
    v.progress -= 1;
    v.pathIndex++;
    const p = v.path[v.pathIndex];
    if (v.kind === 'road' && layer === 'road') {
      const nxt = v.pathIndex + 1 < v.path.length ? v.path[v.pathIndex + 1] : null;
      const inDir = dirBetween(v.tx, v.ty, p.x, p.y);
      const outDir = nxt ? dirBetween(p.x, p.y, nxt.x, nxt.y) : inDir;
      assignRoadLane(ctx, v, p.x, p.y, inDir, outDir);
    }
    if (v.forceProceed) { // forceTrainProceed: lapses on leaving the signal tile or after FORCE_PROCEED_TILES tiles
      if (v.forceProceed.k === v.ty * state.map.width + v.tx || --v.forceProceed.left <= 0) delete v.forceProceed;
    }
    v.tx = p.x; v.ty = p.y;
    v.history.unshift({ x: p.x, y: p.y });
    if (v.history.length > keep) v.history.length = keep;
    if (ctx.realisticCollide) {
      if (layer === 'rail') {
        const { hit, other, kind } = checkRailCollision(ctx, v, p.x, p.y);
        if (hit) { v.progress = 0; applyCollisionImpact(ctx, v, other, p.x, p.y, kind); return; }
      } else if (layer === 'road') {
        const { hit, other, kind } = checkRoadCollision(ctx, v, p.x, p.y);
        if (hit) { v.progress = 0; applyCollisionImpact(ctx, v, other, p.x, p.y, kind); return; }
      }
    }
    if (ctx.collide && v.kind === 'train') trainEnters(ctx, v, p.x, p.y); // vehicleCollisions: train-train + crossings (simulation/transport/rail/trainCollision.js)
    if (v.pathIndex >= v.path.length - 1) { v.progress = 0; onPathEnd(ctx, v); return; }
    if (passStation(ctx, v)) { v.progress = 0; return; } // stop 'all' / 'via' at a station on the way
    if (!linkOk(state, layer, v)) { v.progress = 0; replan(ctx, v); return; }
  }
}

/** Road vehicle entering a barred level crossing from a tile that is not one (OpenTTD road vehicles stop before a barred crossing). */
function crossingBarred(ctx, a, b) {
  const W = ctx.state.map.width;
  return entersBarred(ctx.barred, W, a.y * W + a.x, b.y * W + b.x);
}

/** Set by nextBlocker: true when the returned blocker is a red signal (signalBlocker or typedGate), not a vehicle. */
let heldAtSignal = false;

/** Vehicle ahead on the next tile of the path that blocks v (see simulation/transport/signals/blocking.js), or null. */
function nextBlocker(ctx, v) {
  heldAtSignal = false;
  const layer = occupancyLayer(v, ctx.state);
  const p = v.path, i = v.pathIndex;
  if (!p || i + 1 >= p.length) return null;
  const a = p[i], b = p[i + 1];
  const dir = dirBetween(a.x, a.y, b.x, b.y);
  const c = i + 2 < p.length ? p[i + 2] : null;
  const outDir = c ? dirBetween(b.x, b.y, c.x, c.y) : dir;
  if (v.kind === 'road') {
    if (ctx.barred && crossingBarred(ctx, a, b)) return CROSSING_HOLD; // level crossing closed (incl. trams)
    if (!layer) {
      const W = ctx.state.map.width;
      const tb = ctx.state.map.tiles[b.y * W + b.x];
      if (tb && (tb.trafficControl || tb.keepClear === 1)) {
        const jr = canCrossJunction(ctx.state, a.x, a.y, b.x, b.y, c ? c.x : null, c ? c.y : null, ctx.state.tick, { exitBlocked: false });
        if (!jr.allowed) { heldAtSignal = true; return TRAFFIC_HOLD; }
      }
      return null;
    }
    if (v.overtakeId !== undefined) {
      const ob = overtakeBlocker(ctx, v, b.x, b.y, dir);
      if (ob) return ob;
    } else {
      const scan = scanTileOccupancy(ctx, v, layer, b.x, b.y, dir, outDir);
      const same = scan.blocker;
      if (same) {
        if (overtakeEnabled(ctx.state) && tryOvertake(ctx, v, same)) {
          const ob = overtakeBlocker(ctx, v, b.x, b.y, dir);
          if (ob) return ob;
        } else {
          return same;
        }
      } else if (scan.cap > 1 && Number.isInteger(v.lane) && scan.freeLane !== v.lane) {
        // Proactive multi-lane switch: if the next multi-lane tile requires a different free lane, shift into it
        // before crossing the tile boundary (when that lane is also free on the current multi-lane tile).
        const curScan = scanTileOccupancy(ctx, { ...v, lane: scan.freeLane }, layer, a.x, a.y, dir, dir);
        if (curScan.cap > 1 && !curScan.blocker && curScan.freeLane === scan.freeLane) v.lane = scan.freeLane;
      }
      // standing at a path start (leaving a stop bay / depot apron) while the vehicle ahead still has its body
      // on this tile: do not start into it (both heads would share the tile until the leader's progress hits 1)
      const ahead = sameTileLeader(ctx, v, layer, a.x, a.y, dir);
      if (ahead) return ahead;
      // two parallel lanes merging into one: the vehicle ahead in the other lane owns the merged lane
      const merge = laneMergeBlocker(ctx, v, layer, a.x, a.y, b, dir);
      if (merge) return merge;
    }
    // cross traffic about to enter the same tile from a perpendicular approach: serialise it (simulation/transport/signals/blocking.js)
    const cross = approachBlocker(ctx, v, layer, b.x, b.y, dir);
    if (cross && cross.id !== v.overtakeId) return cross;
    const W = ctx.state.map.width;
    const tb = ctx.state.map.tiles[b.y * W + b.x];
    if (tb) {
      const isJunc = ROAD_DEG[(tb.road | 0) & 15] >= 3;
      let exitBlocked = false;
      let keepClearBlocker = null;
      if (c && (isJunc || tb.keepClear === 1)) {
        const d = i + 3 < p.length ? p[i + 3] : null;
        const cOutDir = d ? dirBetween(c.x, c.y, d.x, d.y) : outDir;
        const exitB = blockerOn(ctx, v, layer, c.x, c.y, outDir, cOutDir);
        if (exitB) {
          if (tb.keepClear === 1) { exitBlocked = true; keepClearBlocker = exitB; }
          else return exitB;
        }
      }
      if (tb.trafficControl || tb.keepClear === 1) {
        const jr = canCrossJunction(ctx.state, a.x, a.y, b.x, b.y, c ? c.x : null, c ? c.y : null, ctx.state.tick, { exitBlocked });
        if (!jr.allowed) {
          if (jr.reason === 'keep_clear_blocked' && keepClearBlocker) return keepClearBlocker;
          heldAtSignal = true;
          return TRAFFIC_HOLD;
        }
      }
    }
    return null;
  }
  if (!layer) return null;
  const same = blockerOn(ctx, v, layer, b.x, b.y, dir, outDir);
  if (same) return same;
  // OpenTTD TFP_SIGNAL/TFP_STUCK (forceTrainProceed): the signal rules are skipped for the step onto/off the
  // forced signal tile only; the same-tile occupancy check above still applies (never enters an occupied tile).
  // leaving a depot into a signalled block another train is in: the depot is a block entrance too (OpenTTD)
  if (v.pathIndex === 0 && v.progress === 0) {
    const ta = ctx.state.map.tiles[a.y * ctx.state.map.width + a.x];
    if (ta && ta.building && ta.building.type === 'depot') {
      const bk = guardedBlock(ctx.state, a.y * ctx.state.map.width + a.x);
      if (bk >= 0) { const o = trainInBlock(ctx, v, bk); if (o && !(o.tx === a.x && o.ty === a.y && o.pathIndex === 0 && o.progress === 0)) { heldAtSignal = true; return o; } }
    }
  }
  const force = v.forceProceed && forceCovers(ctx, v, a, b) ? v.forceProceed : null;
  const sb = signalBlocker(ctx, v, a, b, force);
  if (sb) { heldAtSignal = true; return sb; }
  const tg = typedGate(ctx, v, a, b, force);
  heldAtSignal = tg !== null;
  return tg;
}

/** True when a forced train's step a->b touches its forced signal tile (forceProceed.k). */
function forceCovers(ctx, v, a, b) {
  const W = ctx.state.map.width;
  const k = v.forceProceed.k;
  return a.y * W + a.x === k || b.y * W + b.x === k;
}

/**
 * Signals (simulation/transport/signals/signals.js): a train entering a signal block from outside it is held while another train has a
 * body cell in that block. A train already inside the block, or stepping between tiles of one block, is
 * never held by the rule. Blocks without a signal are not guarded (returns null).
 */
function signalBlocker(ctx, v, a, b, force) {
  const { state } = ctx;
  const W = state.map.width;
  const toB = guardedBlock(state, b.y * W + b.x);
  if (toB < 0 || guardedBlock(state, a.y * W + a.x) === toB) return null;
  if (force) return null; // forced past this signal (forceTrainProceed)
  return trainInBlock(ctx, v, toB);
}

/**
 * Vehicles that start from the same depot tile in one tick: the lower id leaves first, the other waits
 * on its own first tile until the lower id has moved on (simulation/transport/signals/blocking.js indexes body cells only).
 */
function startTie(ctx, v) {
  if (v.pathIndex !== 0 || v.progress !== 0 || !v.path.length) return null;
  const layer = occupancyLayer(v, ctx.state);
  const list = layer ? vehiclesOn(ctx, layer, v.tx, v.ty) : null;
  if (!list) return null;
  for (const o of list) if (o !== v && o.id < v.id && o.pathIndex === 0 && o.state === 'running') return o;
  return null;
}

/**
 * Rule-respecting deadlock cycle detector: after half a day blocked, follow the blockedBy chain (up to 16 links).
 * When it leads back to v, returns true only for the lowest-id vehicle in the cycle that has a legal escape route
 * (never passes through another vehicle).
 */
function shouldEscapeCycle(ctx, v) {
  if ((v.blockedTicks || 0) < TICKS_PER_DAY / 2) return false;
  const occ = ctx.occupancy;
  let byId = occ && occ.byId;
  if (!byId) {
    byId = new Map();
    for (const o of ctx.state.vehicles) byId.set(o.id, o);
    if (occ) occ.byId = byId;
  }
  const chain = [v];
  let cur = v;
  let found = false;
  for (let i = 0; i < 32; i++) {
    const next = cur.blockedBy === undefined || cur.blockedBy < 0 ? null : byId.get(cur.blockedBy);
    if (!next || !next.blockedTicks) return false; // chain members only need to be blocked right now (creeping resets their counters)
    if (next === v) { found = true; break; }
    if (chain.includes(next)) return false; // cycle doesn't include v itself
    chain.push(next);
    cur = next;
  }
  if (!found) return false;
  let best = null;
  for (const u of chain) {
    if (!canEscape(ctx, u)) continue;
    if (!best || u.id < best.id) best = u;
  }
  return best === v;
}

/** True when vehicle u can legally reverse or sidestep onto a free connected tile. */
function canEscape(ctx, u) {
  if (u.kind === 'train') return canFlipTrain(ctx.state, u);
  if (u.kind === 'road') return roadEscapeTile(ctx, u) !== null;
  return false;
}

function clearBlock(v) {
  delete v.blockedTicks;
  delete v.blockedBy;
}

/**
 * OpenTTD bay road-stop entry refusal (roadstop.cpp:225 RoadStop::Enter, roadveh_cmd.cpp:907/919): decides
 * whether a road vehicle may step into the bay of the stop tile it is about to enter (the next path tile,
 * or the tile it stands on at the end of its path).
 *  - articulated road vehicles are refused while the articulatedRV setting is off (OpenTTD roadstop.cpp:225
 *    refuses `rv->HasArticulatedPart()`; that setting offers the articulated models, so in TT the case is
 *    reached only after it is switched off);
 *  - with roadvehQueue off (OpenTTD pf.roadveh_queue / roadveh_cmd.cpp:919) a vehicle does not enter a stop
 *    that has no free bay (another road vehicle is loading there).
 * Both branches are inert on the default path: articulatedRV off only refuses opt-in vehicles, roadvehQueue
 * defaults to true (always queue, the previous behaviour).
 */
function bayEntryRefused(ctx, v) {
  if (v.kind !== 'road') return false;
  const path = v.path, next = path && path[v.pathIndex + 1];
  const x = next ? next.x : v.tx, y = next ? next.y : v.ty;
  const bd = ctx.state.map.tiles[y * ctx.state.map.width + x].building;
  if (!bd || bd.type !== 'station' || !bd.kind || bd.kind === 'waypoint' || bd.kind === 'rail') return false;
  if (articParts(v) && getSetting(ctx.state, 'articulatedRV') !== true) return true;
  if (getSetting(ctx.state, 'roadvehQueue') !== false) return false;
  const order = currentOrder(v);
  if (!order || order.stationId !== bd.stationId) return false; // only the stop it is heading to
  return bayInUse(ctx, v, x, y);
}

/**
 * True when a road vehicle blocked by a moving (not loading) vehicle for DRIVE_THROUGH_TICKS should pass
 * through it (OpenTTD roadveh_cmd.cpp:698) instead of turning around. Inert by default: the setting check runs
 * only once the long threshold is reached, and only `roadvehDriveThrough` turns it on. Loading vehicles are
 * excluded both ways so the bay-freeing behaviour (tryFreeBay) is unchanged.
 */
function shouldDriveThrough(state, v, blocker) {
  if (v.kind !== 'road' || v.state === 'crashed' || blocker.state === 'loading' || blocker.state === 'crossing' || blocker.state === 'traffic' || blocker.state === 'crashed') return false;
  if ((v.blockedTicks || 0) + 1 < DRIVE_THROUGH_TICKS) return false;
  return getSetting(state, 'roadvehDriveThrough') === true;
}

/**
 * Hold a vehicle at the boundary of its current tile while the next tile is occupied. A vehicle held at the
 * last tile of a stop with a loading vehicle in its bay tries another free bay of the same stop. Trains and
 * vehicles blocked by a moving vehicle for BLOCK_TIMEOUT_TICKS turn around and re-plan (cooldown: the timeout
 * restarts after a turn). Vehicles in a detected deadlock cycle escape in a rule-respecting way without
 * passing through each other. Blocked behind a loading vehicle they wait for it instead.
 */
function hold(ctx, v, blocker, atSignal = false) {
  // OpenTTD: a vehicle waiting to leave a depot is inside it (not on the road, not drawn, not in the occupancy index)
  // and only leaves when the exit is free. Road vehicles and trains that cannot take their first step wait there.
  if ((v.kind === 'road' || v.kind === 'train') && v.pathIndex === 0 && v.progress === 0 && blocker.state !== 'loading') {
    const t0 = ctx.state.map.tiles[v.ty * ctx.state.map.width + v.tx];
    if (t0 && t0.building && t0.building.type === 'depot' && v.path.length > 1) {
      v.state = 'depot'; v.speed = 0; v.departPending = true;
      clearBlock(v);
      return;
    }
  }
  v.speed = 0;
  v.blockedTicks = (v.blockedTicks || 0) + 1;
  v.blockedBy = blocker.id;
  const nearStop = v.pathIndex + 2 === v.path.length || (v.pathIndex + 3 === v.path.length && blocker.state === 'loading');
  const atPathSig = atSignal && v.kind === 'train' && v.path && v.pathIndex + 1 < v.path.length
    && isPathSignalAt(ctx.state, v.path[v.pathIndex + 1]);
  if (((nearStop && blocker.state === 'loading') || atPathSig) && v.blockedTicks % 8 === 1) tryFreeBay(ctx, v);
  // Rule-respecting cycle escape (after TICKS_PER_DAY / 2): the lowest-id escapable vehicle of a blocked cycle backs up
  // smoothly to its tile centre (no position jump), then reverses / sidesteps onto a free tile. Nobody passes through.
  if (blocker.id >= 0 && blocker.state !== 'loading' && shouldEscapeCycle(ctx, v)) {
    if (v.kind === 'road' && v.progress > 0.06) { v.progress = Math.max(0, v.progress - Math.max(v.maxSpeed || 0.06, 0.06)); return; }
    if (turnAround(ctx, v)) return;
  }
  // Road vehicle about to reverse after the full block timeout: back up smoothly to the tile centre first.
  // turnAround resets progress to 0, which from the stop line (0.28) would snap the head backwards by more
  // than a quarter tile in one tick (a visible reverse teleport; the audit's speedExceedMaxStep). Easing at
  // 0.05/tick keeps every step below the physical limit and lands on the centre before the reversal.
  // Only a vehicle held at/behind the stop line eases back: once past it the old behaviour (turn back at the
  // timeout) is kept, so an overdue turn-around is not postponed (e3RoadTimeout, deadlock-escape timing).
  if (v.kind === 'road' && v.blockedTicks >= BLOCK_TIMEOUT_TICKS && v.progress > 0 && v.progress <= 0.32
      && blocker.state !== 'loading' && blocker !== TRAFFIC_HOLD && blocker !== CROSSING_HOLD
      && getSetting(ctx.state, 'roadvehDriveThrough') !== true) {
    v.progress = Math.max(0, v.progress - 0.05);
    return;
  }
  // blocked for a full timeout by a moving vehicle: turn around once (blockedTicks restarts on success)
  if (v.blockedTicks >= BLOCK_TIMEOUT_TICKS && (v.blockedTicks === BLOCK_TIMEOUT_TICKS || (v.blockedTicks - BLOCK_TIMEOUT_TICKS) % 16 === 0)
      && blocker.state !== 'loading') {
    if (blocker === TRAFFIC_HOLD || blocker === CROSSING_HOLD) return; // traffic lights / crossing barriers: wait for clear
    // roadvehDriveThrough on: keep waiting for the longer OpenTTD drive-through threshold (shouldDriveThrough)
    if (v.kind === 'road' && getSetting(ctx.state, 'roadvehDriveThrough') === true) return;
    // reverseAtSignals (default true = TT current): off, a train held at a red signal waits instead of turning
    if (atSignal && !getSetting(ctx.state, 'reverseAtSignals')) return;
    turnAround(ctx, v);
  }
}

/** A vehicle queued inside a depot (departPending) leaves as soon as its first step is free. */
function tryDepart(ctx, v) {
  if (!v.path || v.path.length < 2 || v.pathIndex !== 0 || !linkOk(ctx.state, layerOf(v), v)) { delete v.departPending; v.state = 'running'; replan(ctx, v); return; }
  // one vehicle at a time on the depot's exit: wait while another one is still driving out of this depot tile
  const layer = occupancyLayer(v, ctx.state) || (v.kind === 'train' ? 'rail' : 'road');
  const here = vehiclesOn(ctx, layer, v.tx, v.ty);
  if (here) for (const o of here) if (o !== v && o.state !== 'depot') return;
  v.state = 'running';
  heldAtSignal = false;
  if (nextBlocker(ctx, v)) { v.state = 'depot'; return; }
  delete v.departPending;
}

/** True when tile coordinate `p` carries a path signal. */
function isPathSignalAt(state, p) {
  const t = state.map.tiles[p.y * state.map.width + p.x];
  return !!(t && t.signal && typeof t.signal === 'object' && t.signal.type === 'path');
}

/** True when rail goal tile `g` (or any tile of its contiguous station platform) is reserved or occupied by another train. */
function railPlatformBusy(ctx, v, g) {
  const { state } = ctx;
  const map = state.map, W = map.width, H = map.height;
  const k0 = g.y * W + g.x;
  const resv = state.resv;
  const tileTaken = (x, y) => {
    const on = vehiclesOn(ctx, 'rail', x, y);
    if (on) for (const o of on) if (o !== v) return true;
    if (resv) {
      const owner = resv[y * W + x];
      if (owner !== undefined && owner !== v.id && state.vehicles.some((o) => o.id === owner)) return true;
    }
    return false;
  };
  if (tileTaken(g.x, g.y)) return true;
  if (!resv) return false;
  const b0 = map.tiles[k0].building;
  if (!b0 || b0.type !== 'station' || b0.kind !== 'rail') return false;
  const dx = b0.axis === 'x' ? 1 : 0, dy = b0.axis === 'y' ? 1 : 0;
  if (!dx && !dy) return false;
  for (const sgn of [-1, 1]) {
    let cx = g.x + dx * sgn, cy = g.y + dy * sgn;
    while (cx >= 0 && cy >= 0 && cx < W && cy < H) {
      const b = map.tiles[cy * W + cx].building;
      if (!b || b.type !== 'station' || b.stationId !== b0.stationId || b.kind !== 'rail' || b.axis !== b0.axis) break;
      if (tileTaken(cx, cy)) return true;
      cx += dx * sgn; cy += dy * sgn;
    }
  }
  return false;
}

/** Re-route a vehicle waiting for a busy stop bay to a free goal tile of its current order. */
function tryFreeBay(ctx, v) {
  const { state } = ctx;
  if (v.goingToDepot !== null && v.goingToDepot !== undefined) return;
  const layer = occupancyLayer(v, ctx.state);
  // Keep every goal tile with no other vehicle on it (or reserved in state.resv for rail), in original order.
  const all = orderGoals(state, v);
  const goals = [];
  for (const g of all) {
    let taken = false;
    if (layer === 'rail' && state.resv) {
      taken = railPlatformBusy(ctx, v, g);
    } else {
      const on = vehiclesOn(ctx, layer, g.x, g.y);
      if (on) for (const o of on) if (o !== v) { taken = true; break; }
    }
    if (!taken) goals.push(g);
  }
  if (!goals.length) return;
  const curEnd = v.path[v.path.length - 1];
  if (curEnd && goals.every((g) => g.x === curEnd.x && g.y === curEnd.y)) return;
  const prevPath = v.path, prevIdx = v.pathIndex, prevProg = v.progress;
  const prevNext = prevPath[prevIdx + 1];
  if (!planRoute(state, v, goals)) return;
  const newNext = v.path[1];
  if (prevNext && newNext && newNext.x === prevNext.x && newNext.y === prevNext.y) {
    v.progress = prevProg; // same first step: keep exact progress (no teleport backwards)
  } else if (prevProg > 0.06) {
    // Switching bays mid-tile would jump backwards: keep current path and let hold pull back smoothly
    v.path = prevPath; v.pathIndex = prevIdx; v.progress = prevProg;
  }
}

/** True when road/tram vehicle v can legally and safely step from (tx,ty) onto (nx,ny) without overlapping. */
function isEscapeTileFree(ctx, v, nx, ny, requireConnected = true) {
  const { state } = ctx;
  const vLayer = layerOf(v);
  if (requireConnected && !connected(state.map, vLayer, v.tx, v.ty, nx, ny)) return false;
  const W = state.map.width;
  const ta = state.map.tiles[v.ty * W + v.tx], tb = state.map.tiles[ny * W + nx];
  if (!ta || !tb) return false;
  if ((ta.oneWay || tb.oneWay) && !(oneWayAllows(ta, nx - v.tx, ny - v.ty) && oneWayAllows(tb, nx - v.tx, ny - v.ty))) return false;
  if (ctx.barred && crossingBarred(ctx, { x: v.tx, y: v.ty }, { x: nx, y: ny })) return false;
  const dir = dirBetween(v.tx, v.ty, nx, ny);
  if (!dir) return false;
  if (tb.trafficControl) {
    const jr = canCrossJunction(state, v.tx, v.ty, nx, ny, null, null, state.tick, { exitBlocked: false });
    if (!jr.allowed) return false;
  }
  const layer = occupancyLayer(v, state);
  if (layer) {
    // Do not U-turn onto our own tile if another vehicle is already in the escape direction on this tile
    const onHere = vehiclesOn(ctx, layer, v.tx, v.ty);
    if (onHere) {
      for (const o of onHere) {
        if (o !== v && o.tx === v.tx && o.ty === v.ty && vehicleDir(o) === dir) return false;
      }
    }
    // the escape tile must be completely empty: the vehicle replans after reversing and may turn back into the lane
    // of whoever stands there (an oncoming-lane vehicle does not block a plain step, but would end up overlapped)
    const there = vehiclesOn(ctx, layer, nx, ny);
    if (there) for (const o of there) if (o !== v) return false;
    if (blockerOn(ctx, v, layer, nx, ny, dir, dir)) return false;
  }
  return true;
}

/** Choose a safe escape tile for a blocked road vehicle: prefer reversing to history[1], else an open side road. */
function roadEscapeTile(ctx, v) {
  const h1 = v.history && v.history[1];
  if (h1 && dirBetween(v.tx, v.ty, h1.x, h1.y) && isEscapeTileFree(ctx, v, h1.x, h1.y, true)) return h1;
  const curNext = v.path && v.path[v.pathIndex + 1];
  const W = ctx.state.map.width, H = ctx.state.map.height;
  for (const d of DIRS) {
    const nx = v.tx + d.dx, ny = v.ty + d.dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    if (curNext && curNext.x === nx && curNext.y === ny) continue;
    if (h1 && h1.x === nx && h1.y === ny) continue;
    if (isEscapeTileFree(ctx, v, nx, ny, true)) return { x: nx, y: ny };
  }
  if (h1 && dirBetween(v.tx, v.ty, h1.x, h1.y) && isEscapeTileFree(ctx, v, h1.x, h1.y, false)) return h1;
  return null;
}

/** Trains reverse end for end; road vehicles back up one tile along the way they came (or sidestep). Then they re-plan. */
export function turnAround(ctx, v) {
  if (v.kind === 'train') {
    if (!canFlipTrain(ctx.state, v)) return false; // difficulty trainFlipReverse: this train may not turn here; it keeps waiting
    clearVehicleReservations(ctx.state, v);
    clearBlock(v);
    flipTrain(v);
    v.speed = 0; v.path = []; v.pathIndex = 0; v.progress = 0;
    replan(ctx, v);
    return true;
  }
  const esc = roadEscapeTile(ctx, v);
  if (!esc) return false;
  clearBlock(v); // blockedTicks restarts from 0 only when a turnaround actually happens
  v.path = [{ x: v.tx, y: v.ty }, { x: esc.x, y: esc.y }];
  v.pathIndex = 0; v.progress = 0;
  return true;
}

/** True when the link from path[pathIndex] to path[pathIndex+1] is still connected (and respects oneWay). */
function linkOk(state, layer, v) {
  if (v.kind === 'aircraft') return true;
  const a = v.path[v.pathIndex], b = v.path[v.pathIndex + 1];
  if (!b) return true;
  if (!connected(state.map, layer, a.x, a.y, b.x, b.y)) return false;
  const W = state.map.width;
  const ta = state.map.tiles[a.y * W + a.x], tb = state.map.tiles[b.y * W + b.x];
  if (layer === 'road') {
    if ((ta.oneWay || tb.oneWay) && !(oneWayAllows(ta, b.x - a.x, b.y - a.y) && oneWayAllows(tb, b.x - a.x, b.y - a.y))) return false;
    if (ta && ta.turnRules) {
      const prev = v.pathIndex > 0 ? v.path[v.pathIndex - 1] : (v.history && v.history[1]);
      const fromDir = prev ? dirBetween(a.x, a.y, prev.x, prev.y) : 0;
      const toDir = dirBetween(a.x, a.y, b.x, b.y);
      if (fromDir && toDir && !isTurnAllowed(ta, fromDir, toDir)) return false;
    }
  } else if (layer === 'rail') {
    if (!tb) return false;
    if (needsElectric(v, state) && !tb.elec) return false;
    if ((tb.trk | 0) !== trainTrack(v)) return false;
  }
  return true;
}

/** Handle the vehicle reaching the end of its path. */
function onPathEnd(ctx, v) {
  const { state } = ctx;
  const t = state.map.tiles[v.ty * state.map.width + v.tx];
  const b = t.building;
  if (v.goingToDepot !== null && v.goingToDepot !== undefined) {
    const hangar = b && b.type === 'station' && (b.part === 'hangar' || b.part === 'helipad');
    if (b && ((b.type === 'depot' && b.depotId === v.goingToDepot) || (hangar && b.depotId === v.goingToDepot))) {
      if (v.serviceTrip) { serviceAtDepot(ctx, v); return; }
      enterDepot(ctx, v, b.depotId);
      return;
    }
    replan(ctx, v);
    return;
  }
  if (v.fuelDetour) {
    const taken = refuelVehicleNearTile(state, v, v.tx, v.ty);
    delete v.fuelDetour;
    if (!(taken > 0)) v.fuelDetourRetryTick = state.tick + TICKS_PER_DAY;
    replan(ctx, v);
    return;
  }
  const order = currentOrder(v);
  if (isDepotOrder(order)) { // go-to-depot order: visit the depot (service / refit) and go on
    const hangarHere = b && b.type === 'station' && (b.part === 'hangar' || b.part === 'helipad');
    const want = isNearestDepotOrder(order) ? b && b.depotId : order.depotId; // nearest: whichever depot the path ended at
    if (b && ((b.type === 'depot' || hangarHere) && b.depotId === want)) depotOrderVisit(ctx, v, order);
    else replan(ctx, v);
    return;
  }
  if (v.kind === 'ship') { // water stop: a dock beside the ship (loads) or a buoy (waypoint, passes on)
    if (shipArrive(ctx, v) === 'stop') return;
    replan(ctx, v);
    return;
  }
  if (v.kind === 'aircraft' && ftaGroundFor(v, b) && b.part === 'terminal' && ftaParked(state, v, v.tx, v.ty)) {
    const st = findStation(state, b.stationId);
    if (st) {
      const free = ftaPartTiles(state, st, 'terminal').filter(
        (pt) => !(pt.x === v.tx && pt.y === v.ty) && !ftaClaimed(state, v, pt.x, pt.y),
      );
      if (free.length) {
        const avoid = (x, y) => ftaParked(state, v, x, y);
        const reroute = taxiPath(state, st, v.tx, v.ty, free, avoid);
        if (reroute && reroute.length > 1) {
          setGroundPath(v, { path: reroute, groundEnd: reroute.length - 1 });
          return;
        }
      }
    }
    return; // no other free terminal: wait on the taxiway
  }
  if (v.kind === 'aircraft') clearGround(v); // a finished ground path (landing taxi at the terminal)
  if (v.kind === 'aircraft' && v.hold && (v.tx !== v.hold.x || v.ty !== v.hold.y)) { // holding loop corner
    const hst = order && findStation(state, order.stationId);
    const ab = state.map.tiles[v.hold.y * state.map.width + v.hold.x].building;
    const free = ftaGroundFor(v, ab) ? ftaCanLand(state, v, hst)
      : ftaHeliFor(v, ab) ? heliAnyFree(state, v, hst) : airSlotFree(state, v, hst, ab);
    if (hst && ab && free) { delete v.hold; replan(ctx, v); return; }
    holdFlyLeg(state, v, v.hold.x, v.hold.y);
    return;
  }
  if (v.kind === 'aircraft' && order && b && b.type === 'station' && b.stationId === order.stationId && isRunwayCentre(b) && ftaGroundFor(v, b)) {
    const st = findStation(state, order.stationId);
    if (st && ftaLand(ctx, v, st, b)) return; // landed on the runway: taxi to a terminal (or hold)
  }
  if (order && b && b.type === 'station' && b.kind === 'waypoint' && b.stationId === order.stationId && (v.kind === 'train' || v.kind === 'road')) {
    advanceOrder(v); replan(ctx, v); return; // rail / road waypoint reached: passed, no stop (simulation/transport/stations/cmdWaypoint.js)
  }
  if (order && b && b.type === 'station' && b.stationId === order.stationId && stopKindOk(v, b.kind)) {
    const st = findStation(state, order.stationId);
    if (st && stopMode(order) === 'via') { advanceOrder(v); replan(ctx, v); return; } // go via: reached, no stop
    if (st) {
      if (v.kind === 'aircraft') { // no free terminal (or runway busy): circle until there is one
        const ground = ftaGroundFor(v, b); // FTA terminal reached on the ground: the slot was chosen by ftaLand
        if (!ground && !airSlotFree(state, v, st, b)) { holdFlyLeg(state, v, v.tx, v.ty); return; }
        delete v.hold;
        if (!ground) airTookRunway(state, v, st);
      }
      if (v.kind === 'aircraft' && maybeCrashLanding(ctx, v, st)) return; // landing crash: vehicle removed
      if (bayEntryRefused(ctx, v)) { turnAround(ctx, v); return; } // articulated bay stop / roadvehQueue off: no stop
      arriveAtStation(ctx, v, st); return;
    }
  }
  replan(ctx, v);
}

/**
 * Put a vehicle into a depot (stopped inside; serviced: reliability restored).
 */
export function enterDepot(ctx, v, depotId) {
  clearVehicleReservations(ctx.state, v);
  const depot = findDepot(ctx.state, depotId);
  v.state = 'depot';
  v.speed = 0;
  v.goingToDepot = null;
  v.depotId = depotId;
  if (depot) { v.tx = depot.x; v.ty = depot.y; }
  v.path = [];
  v.pathIndex = 0;
  v.progress = 0;
  v.history = [{ x: v.tx, y: v.ty }];
  v.flipped = false;
  if (v.fuelDetour) delete v.fuelDetour;
  if (v.fuelDetourRetryTick) delete v.fuelDetourRetryTick;
  // RX2b (OpenLoco audit #2): OpenLoco never restores reliability on a depot visit (it only decays daily and is set at
  // build / model replace), so with service intervals off a depot entry must not reset reliability to baseReliability.
  // serviceOnDepotVisit (default off; OpenTTD VehicleServiceInDepot on every entry, vehicle.cpp:189-203) resets as well
  if (v.serviceIntervalDays || getSetting(ctx.state, 'serviceOnDepotVisit') || (getSetting(ctx.state, 'republicMode') === true && v.wear > 0)) servicePerformed(ctx.state, v);
  else v.breakdownTicks = 0;
}

/**
 * A go-to-depot order reached (OpenTTD OT_GOTO_DEPOT): a service-only order that is not due is skipped; otherwise
 * the vehicle is serviced in the depot (autoreplace/autorenew as on a service visit), refitted to the order's
 * cargo when empty, and leaves on its next order without stopping (same as a service trip).
 */
function depotOrderVisit(ctx, v, order) {
  const { state } = ctx;
  if (depotOrderNotDue(state, v, order)) { advanceOrder(v); replan(ctx, v); return; }
  const at = state.map.tiles[v.ty * state.map.width + v.tx].building;
  const depotId = at && at.depotId != null ? at.depotId : order.depotId; // the depot reached (nearest: resolved here)
  v.goingToDepot = depotId; // autorenew (keepRoute) finds the depot by goingToDepot
  const nv = autorenewVehicle(ctx, v, { serviceVisit: true });
  const cur = nv || v;
  cur.goingToDepot = null;
  if (cur.serviceIntervalDays || getSetting(state, 'serviceOnDepotVisit') || (getSetting(state, 'republicMode') === true && cur.wear > 0)) servicePerformed(state, cur);
  // RX2b (OpenLoco audit #2): no reliability restore without service intervals (OpenLoco has none on a depot visit).
  else cur.breakdownTicks = 0;
  // refit order: an empty single-cargo vehicle is refitted (refit.js refitCore; the cost is charged); a loaded one
  // only when the opt-in partialRefit setting is on (same rules as the player command)
  if (order.refit && cur.cargoId !== order.refit) {
    const r = refitCore(ctx, cur, order.refit, getSetting(state, 'partialRefit') === true ? { partial: true } : {});
    if (!r.ok) notify(ctx, `${cur.name} could not be refitted to ${order.refit}: ${r.error}.`, 'bad', cur.tx, cur.ty, 'advice');
  }
  cur.atStationId = null;
  delete cur.intermediate;
  advanceOrder(cur);
  if (order.unbunch) { // OpenTTD unbunch: measure the round trip, then wait in the depot for the spread departure
    unbunchArrive(state, cur);
    cur.ubHold = true;
    haltInDepot(state, cur, depotId);
    unbunchRelease(ctx, cur);
    return;
  }
  if (order.halt) haltInDepot(state, cur, depotId); // stop in the depot; the next start continues with the next order
  else { noteDepotDeparture(state, cur); replan(ctx, cur); } // timetable: the depot dwell is not travel time
}

/** Leave the unbunch hold once the shared group's next departure is due (vehicle.cpp LeaveUnbunchingDepot). */
function unbunchRelease(ctx, v) {
  if (unbunchWaits(ctx.state, v)) return;
  delete v.ubHold;
  unbunchDepart(ctx.state, v);
  noteDepotDeparture(ctx.state, v); // the unbunch hold in the depot is not travel time
  v.history = [{ x: v.tx, y: v.ty }];
  v.path = [];
  v.pathIndex = 0;
  v.progress = 0;
  replan(ctx, v);
}

/** Park a vehicle in a depot without a route (OpenTTD stop in depot); it leaves when started. */
function haltInDepot(state, v, depotId) {
  clearVehicleReservations(state, v);
  const depot = findDepot(state, depotId);
  v.state = 'depot';
  v.speed = 0;
  v.goingToDepot = null;
  v.depotId = depotId;
  if (depot) { v.tx = depot.x; v.ty = depot.y; }
  v.path = [];
  v.pathIndex = 0;
  v.progress = 0;
  v.history = [{ x: v.tx, y: v.ty }];
  v.flipped = false;
}

/**
 * Service at a depot without stopping (OpenTTD service-at-depot): reliability restored, the interval
 * restarts and the vehicle leaves again on its orders. Called when a service trip reaches the depot.
 */
export function serviceAtDepot(ctx, v) {
  const { state } = ctx;
  // The current order may be the go-to-depot order for this very depot: this visit fulfils it (one visit = one
  // service; refit / halt / advance as an order visit), else replan would route back here and service again.
  const order = currentOrder(v);
  if (isDepotOrder(order)) {
    const at = state.map.tiles[v.ty * state.map.width + v.tx].building;
    const depotId = at && at.depotId != null ? at.depotId : v.goingToDepot;
    if (isNearestDepotOrder(order) || order.depotId === depotId) { depotOrderVisit(ctx, v, order); return; }
  }
  // autoreplace / autorenew apply on a service visit too (the replacement continues the route)
  const nv = autorenewVehicle(ctx, v, { serviceVisit: true });
  const cur = nv || v;
  servicePerformed(state, cur);
  cur.goingToDepot = null;
  cur.atStationId = null;
  replan(ctx, cur);
}

/**
 * Send a vehicle with a due service to the nearest reachable depot of its kind (OpenTTD: the nearest depot
 * is chosen by the pathfinder, goals are all depots of the vehicle's kind). Only when breakdowns are enabled.
 * Sets goingToDepot and serviceTrip; the vehicle then resumes its orders without entering the depot.
 * Without a reachable depot the due service is postponed by one full interval.
 * @returns {boolean} true when a service trip was started
 */
export function startServiceTrip(ctx, v) {
  const { state } = ctx;
  if (getSetting(state, 'breakdowns') === 'none' || v.goingToDepot != null) return false;
  const goals = depotGoals(state, v);
  const path = goals.length ? findVehiclePath(state, v, goals) : null;
  if (!path) { v.serviceDue = false; v.lastServiceDay = dayNumber(state.date); return false; }
  const end = path[path.length - 1];
  const depot = state.depots.find((d) => d.x === end.x && d.y === end.y);
  if (!depot) return false;
  v.goingToDepot = depot.id;
  v.serviceTrip = true;
  v.serviceDue = false;
  return true;
}
