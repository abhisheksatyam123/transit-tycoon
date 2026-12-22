import { getSetting } from '../../core/settings.js';
import { engineList, engineWeightById, extraEngineCount } from './consistEngines.js';
import { MODEL_BY_ID } from '../../../config/transport/vehicles.js';

/**
 * Vehicle speed -> distance per tick, acceleration and drag.
 * Ported from OpenLoco (MIT):
 *  - include/OpenLoco/Speed.hpp (Speed32 = mph * 65536; km/h shown as mph * 1.609375, Formatting.cpp)
 *  - src/Vehicles/VehicleHead.cpp VehicleHead::update (unkDistance1 = currentSpeed.raw >> 7 per tick)
 *    and Vehicle.h kMovementNibbleToDistance (straight sub-step = 0x220C, diagonal 0x3027), 32 sub-positions
 *    per 32-unit tile on a straight track/road piece  => one tile = 32 * 0x220C = 278912 distance units.
 *  - src/Vehicles/Vehicle2.cpp Vehicle2::update (power/weight/drag: ebp = power*2048/weight - mph^2,
 *    speedAdjustment = min(ebp, 0.5 mph) per tick, capped by the target speed; braking: v -= v/64 + 0.18311 mph)
 *  - VehicleHead.cpp updateAir / calculateNextPosition (aircraft: +2 mph per tick, world units/tick = raw >> 5
 *    scaled by 1/65536, i.e. mph/32 world units = mph/1024 tiles per tick; deceleration table 2/5/11/25 mph).
 *
 * Mapping to Singularity: a Singularity tile = one OpenLoco tile (32 units). Model speed fields are
 * already km/h (js/config/transport/vehicles.js, aircraft.js); km/h -> OpenLoco mph divides by 1.609375, so a model of
 * X km/h covers exactly the tiles per tick an OpenLoco vehicle of X km/h does. Weight/power are not stored in
 * the models: weight = kind base + wagons + cargo, power from the model (engines) or derived for road vehicles
 * so the drag-limited top speed is ~1.25x the model speed (terminal speed sqrt(power*2048/weight) mph).
 * v.speed stays in tiles per tick (as before).
 */
export const KMH_PER_MPH = 1.609375;
/** Distance units per tick at 1 mph = 65536 >> 7. */
const UNITS_PER_MPH = 65536 / 128;
/** One tile along a straight piece: 32 sub-positions * kMovementNibbleToDistance[1]. */
export const TILE_DISTANCE = 32 * 0x220c;
/** Diagonal / straight step ratio (0x3027 / 0x220C ~ sqrt 2). */
export const DIAGONAL_STEP = 0x3027 / 0x220c;

/** tiles per tick per mph, ground vehicles (~1/544.8). */
export const MPH_TO_TILES_PER_TICK = UNITS_PER_MPH / TILE_DISTANCE;
/** tiles per tick per mph, aircraft: (raw >> 5) / 65536 world units = 1/1024 tile. */
export const AIR_MPH_TO_TILES_PER_TICK = 1 / 1024;

export const KMH_TO_TILES_PER_TICK = MPH_TO_TILES_PER_TICK / KMH_PER_MPH;
export const AIR_KMH_TO_TILES_PER_TICK = AIR_MPH_TO_TILES_PER_TICK / KMH_PER_MPH;

const TRAIN_WAGON_WEIGHT = 25;
/** Empty road-vehicle body weight in tonnes (OpenLoco approximation; cargo adds 0.5 t per unit). */
export const ROAD_WEIGHT = 12;
const MAX_ACCEL_MPH = 0.5;
const BRAKE_FLOOR_MPH = 5;
const AIR_ACCEL_MPH = 2;

/** Model-speed (km/h) of a vehicle as tiles per tick (target speed). */
export function targetSpeedTiles(model) {
  return model.speed * (model.kind === 'aircraft' ? AIR_KMH_TO_TILES_PER_TICK : KMH_TO_TILES_PER_TICK);
}

function tilesPerMph(v) { return v.kind === 'aircraft' ? AIR_MPH_TO_TILES_PER_TICK : MPH_TO_TILES_PER_TICK; }

/** Total train weight (tons): engine + wagons + 1 t per cargo unit carried. */
export function totalWeight(v) {
  const cargo = v.load ? v.load.amount || 0 : 0;
  if (v.kind === 'train') {
    let engines = 0;
    for (const id of engineList(v)) engines += engineWeightById(id);
    return engines + (v.wagons || 0) * TRAIN_WAGON_WEIGHT + cargo;
  }
  return ROAD_WEIGHT + cargo * 0.5;
}

/** Engine power (hp-like OpenLoco units): model.power for engines, derived for road vehicles. */
export function totalPower(v, model) {
  const ids = engineList(v);
  if (!ids.length) return enginePower(model);
  let power = 0;
  for (let i = 0; i < ids.length; i++) power += enginePower(i === 0 ? model : MODEL_BY_ID[ids[i]]);
  return power;
}

/** Power of one engine model (or the derived road-vehicle value when the model has none). */
export function enginePower(model) {
  if (model && model.power) return model.power;
  const topMph = (model ? model.speed : 50) / KMH_PER_MPH;
  return Math.ceil(ROAD_WEIGHT * 1.5 * topMph * topMph / 2048);
}

/**
 * One tick of Vehicle2::update for a running land vehicle (flat ground, no rack rail / wheel slip).
 * @returns {number} new speed in tiles per tick
 */
export function landSpeedStep(v, model, targetTiles, grade = 0) {
  const k = tilesPerMph(v);
  let mph = v.speed / k;
  const target = targetTiles / k;
  if (mph > target) { // braking
    return Math.max(mph - (mph / 64 + 0.18311), Math.max(target, BRAKE_FLOOR_MPH)) * k;
  }
  const power = totalPower(v, model);
  const w = Math.max(1, totalWeight(v));
  const drag = Math.trunc(mph) * Math.trunc(mph);
  const ebp = power * 2048 / w; // available force term (ebp units, before drag)
  // OL Vehicle2.cpp:193: the pitch term is added to ebp. Its kPitchLateralGravity values are
  // sin(angle) * 256 * 256, so ebp += weight * sin(angle) * 256 (uphill is negative). The
  // historical gradeMph input is a fraction of steepness*10, i.e. 10x the slope ratio, hence
  // weight * grade * 256 / 10. Do not use a second 10x scale factor here.
  const pitch = grade ? w * grade * PITCH_EBP_PER_GRADE : 0;
  const preTickMph = mph;
  let adj = Math.min(ebp - pitch - drag, MAX_ACCEL_MPH);
  mph += adj;
  // Vehicle2.cpp lines 258-264 use the pre-deceleration speed when deciding the 5 mph floor.
  // On a stall incline this does not freeze a vehicle already above 5 mph; it retains the source floor.
  if (adj < 0) {
    if (grade && preTickMph >= BRAKE_FLOOR_MPH) mph = Math.max(mph, BRAKE_FLOOR_MPH);
    else if (!grade && mph >= BRAKE_FLOOR_MPH) mph = Math.max(mph, BRAKE_FLOOR_MPH);
  }
  return Math.max(0, Math.min(mph, target)) * k;
}

/** Uphill crawl of an empty road vehicle as a fraction of its speed limit (campaign hill rule). */
export const HILL_CRAWL_FRACTION = 0.5;

/**
 * Campaign hill rule for road vehicles (carts, wagons, buses, lorries, trams) going uphill with `gradients` on.
 * The OpenLoco pitch term is larger than the whole tractive force of an animal (power 1) and of the heaviest
 * loads, so from a standstill they never moved again. Animals climb at the crawl speed; motor vehicles keep the
 * physics result and are only lifted to the crawl speed when it would be lower. The crawl speed falls with the
 * load and is always below the speed limit `targetTiles` in force on that tile.
 * @returns {number} new speed in tiles per tick
 */
export function hillCrawlStep(v, model, speed, targetTiles) {
  const crawl = targetTiles * HILL_CRAWL_FRACTION * ROAD_WEIGHT / Math.max(ROAD_WEIGHT, totalWeight(v));
  return model && model.animal || model && model.primitive ? crawl : Math.max(speed, crawl);
}

/** One tick of aircraft speed change (VehicleHead::updateAir): +2 mph up, table deceleration down. */
export function airSpeedStep(v, targetTiles) {
  const k = AIR_MPH_TO_TILES_PER_TICK;
  let mph = v.speed / k;
  const target = targetTiles / k;
  if (mph > target) {
    let d = 2;
    if (mph >= 130) { d = 5; if (mph >= 400) { d = 11; if (mph >= 600) d = 25; } }
    return Math.max(target, Math.max(0, mph - d)) * k;
  }
  return Math.min(target, mph + AIR_ACCEL_MPH) * k;
}

/** Default gradient steepness in percent (OpenTTD slope_steepness: trains 3 %, road vehicles 7 %). The live values are the trainSlopeSteepness / roadSlopeSteepness settings (DEFAULT_SETTINGS). */
export const STEEPNESS_PCT = { train: 3, road: 7 };
/** gradeMph returns 10x the physical slope ratio (its historical fraction scale). */
export const GRADE_FORCE_PER_FRACTION = 10;
/** OL ebp per ton-slope grade: slope ratio is grade/GRADE_FORCE_PER_FRACTION and sin multiplies by 256. */
export const PITCH_EBP_PER_GRADE = 256 / GRADE_FORCE_PER_FRACTION;
/** Retained for compatibility; gradeMotion no longer attenuates downhill pitch. */
export const DOWNHILL_FACTOR = 0.5;

/**
 * Signed vehicle grade on a 10x scale: +10 means a 3%/7% uphill segment, -10 the same downhill segment.
 * Positive = uphill (pitch term subtracts), negative = downhill assist. Trains average the slope over their body
 * (v.history cells); other ground vehicles use the head segment. LandSpeedStep converts this 10x input into the
 * OL pitch force with the correct scale. Pure; no allocation.
 */
/** Effective track/road elevation of a tile: bridge deck height when bridged, else terrain height. */
function railElevation(tile) {
  return tile.bridgeDeck ?? tile.height ?? 0;
}

export function gradeMph(state, v) {
  const tiles = state.map.tiles, W = state.map.width;
  let sum = 0, n = 0;
  if (v.kind === 'train' && v.history && v.history.length > 1) {
    const hist = v.history;
    const len = Math.min(hist.length - 1, Math.max(1, ((v.wagons || 0) + extraEngineCount(v)) * 2 + 2));
    for (let i = 0; i < len; i++) {
      const a = hist[i], b = hist[i + 1]; // b is the older cell; the train moves b -> a
      const d = railElevation(tiles[a.y * W + a.x]) - railElevation(tiles[b.y * W + b.x]);
      sum += d > 0 ? 1 : d < 0 ? -1 : 0;
      n++;
    }
  } else {
    const p = v.path, i = v.pathIndex;
    if (p && i + 1 < p.length) {
      const a = p[i], b = p[i + 1];
      const d = railElevation(tiles[b.y * W + b.x]) - railElevation(tiles[a.y * W + a.x]);
      sum += d > 0 ? 1 : d < 0 ? -1 : 0;
      n++;
    }
  }
  if (!n) return 0;
  const pct = getSetting(state, v.kind === 'train' ? 'trainSlopeSteepness' : 'roadSlopeSteepness');
  return (pct / 100) * GRADE_FORCE_PER_FRACTION * (sum / n);
}
