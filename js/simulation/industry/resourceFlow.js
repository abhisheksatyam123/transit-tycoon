/**
 * Workforce-Driven Resource Flow, Industry Staffing, Storage Back-Pressure,
 * Mining Depletion, and Transport Mode Economics.
 *
 * 100% pure deterministic simulation module: ZERO DOM, ZERO Math.random, ZERO circular imports.
 * All runtime mutations are gated by settings (`industryStaffing`, `industryStorageCap`,
 * `industryDepletion`, `economyMode === 'workforce'`) so classic games keep identical hashes.
 */
import {
  WORKFORCE_RULES,
  TRANSPORT_ARCHETYPES,
  workforceIndustrySpec,
} from '../../config/industry/workforceEconomy.js';
import { getSetting } from '../core/settings.js';
import { manhattan } from '../core/state.js';
import { getSingularityBonuses } from '../progression/singularity.js';
import { campaignActive, CAMPAIGN_WALK_RADIUS } from './campaignIndustries.js';

/** True if industry staffing rules are active in `state`. */
export function industryStaffingEnabled(state) {
  return getSetting(state, 'industryStaffing') === true;
}

/** True if industry output storage caps / back-pressure are active in `state`. */
export function industryStorageCapEnabled(state) {
  return getSetting(state, 'industryStorageCap') === true;
}

/** True if finite mining reserves & depletion are active in `state`. */
export function industryDepletionEnabled(state) {
  return getSetting(state, 'industryDepletion') === true;
}

/**
 * Initialize finite reserves on a depletable industry (mine, quarry, oil wells).
 * Idempotent; reads underlying `tile.deposit.richness` when available, else uses deterministic defaults.
 */
export function initIndustryReserves(ind, state, opts = null) {
  if (!ind) return null;
  const spec = workforceIndustrySpec(ind.typeId);
  if (!spec || !spec.depletable) return null;
  if (ind.reserves && Number.isFinite(ind.reserves.initial) && ind.reserves.initial > 0) {
    return ind.reserves;
  }

  let totalRichness = 0;
  let tilesCount = 0;
  const map = state && state.map;
  if (map && Array.isArray(map.tiles) && map.width > 0 && map.height > 0) {
    const w = ind.w || 3;
    const h = ind.h || 3;
    for (let yy = ind.y; yy < ind.y + h; yy++) {
      for (let xx = ind.x; xx < ind.x + w; xx++) {
        if (xx < 0 || yy < 0 || xx >= map.width || yy >= map.height) continue;
        const tile = map.tiles[yy * map.width + xx];
        if (tile && tile.deposit && Number.isFinite(tile.deposit.richness)) {
          totalRichness += Math.max(20, Math.min(100, tile.deposit.richness));
          tilesCount++;
        }
      }
    }
  }

  const settingFrac = getSetting(state, 'initialMineReserveFraction');
  const reserveMult = opts && Number.isFinite(opts.initialFraction)
    ? Math.max(0.05, Math.min(1, opts.initialFraction))
    : (Number.isFinite(settingFrac) ? Math.max(0.05, Math.min(1, settingFrac)) : 1);
  const effectiveRichness = tilesCount > 0
    ? totalRichness
    : WORKFORCE_RULES.defaultMineReserveTiles * WORKFORCE_RULES.defaultMineRichness;
  const richnessAvg = tilesCount > 0
    ? Math.round(totalRichness / tilesCount)
    : WORKFORCE_RULES.defaultMineRichness;

  // Because mineRichnessFactor declines smoothly from 1.0 -> 0.4 (harmonic mean ~0.68x),
  // scaling initial reserves by 12 * 13.6 months targets ~20.0 game years at full staffing (15-25 yr KPI band).
  const nominalInitial = Math.round(
    Math.max(
      WORKFORCE_RULES.reservePerRichness * richnessAvg,
      (spec.baseMonthly || 100) * 12 * 13.6 * (richnessAvg / WORKFORCE_RULES.defaultMineRichness),
    ),
  );
  const remaining = Math.round(nominalInitial * reserveMult);

  ind.reserves = {
    initial: nominalInitial,
    remaining,
    richnessAvg,
    surveyed: Boolean(opts && opts.surveyed),
  };
  return ind.reserves;
}

/**
 * Gradual mining depletion factor:
 * `0.4 + 0.6 * (remaining / initial)` while `remaining > 0`, or `0` once exhausted.
 */
export function mineRichnessFactor(ind) {
  if (!ind || !ind.reserves || !(ind.reserves.initial > 0)) return 1;
  if (ind.reserves.remaining <= 0) return 0;
  const frac = Math.max(0, Math.min(1, ind.reserves.remaining / ind.reserves.initial));
  return WORKFORCE_RULES.depletionFloor + WORKFORCE_RULES.depletionSpan * frac;
}

/** Deduct extracted units from a mine's finite reserves. Returns actual extracted amount. */
export function depleteIndustryReserves(ind, extracted) {
  if (!ind || !ind.reserves || !(extracted > 0)) return Math.max(0, extracted || 0);
  const taken = Math.min(ind.reserves.remaining, extracted);
  ind.reserves.remaining = Math.max(0, ind.reserves.remaining - taken);
  return taken;
}

/**
 * Paid geological survey around (cx, cy): marks nearby deposit tiles and mines as surveyed
 * and returns a summary of discovered reserves.
 */
export function surveyDepositsAround(state, cx, cy, radius = 14) {
  const foundMines = [];
  let depositTiles = 0;
  let richnessSum = 0;
  const map = state && state.map;
  if (map && Array.isArray(map.tiles) && map.width > 0 && map.height > 0) {
    const x0 = Math.max(0, Math.floor(cx - radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const x1 = Math.min(map.width - 1, Math.ceil(cx + radius));
    const y1 = Math.min(map.height - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (manhattan(cx, cy, x, y) > radius) continue;
        const tile = map.tiles[y * map.width + x];
        if (tile && tile.deposit) {
          tile.deposit.surveyed = true;
          depositTiles++;
          richnessSum += tile.deposit.richness || 50;
        }
      }
    }
  }
  for (const ind of state?.industries || []) {
    const ix = ind.x + ((ind.w || 3) >> 1);
    const iy = ind.y + ((ind.h || 3) >> 1);
    if (manhattan(cx, cy, ix, iy) <= radius) {
      const res = initIndustryReserves(ind, state);
      if (res) {
        res.surveyed = true;
        foundMines.push({
          id: ind.id,
          typeId: ind.typeId,
          remaining: res.remaining,
          initial: res.initial,
          richnessFactor: mineRichnessFactor(ind),
        });
      }
    }
  }
  return {
    depositTiles,
    avgRichness: depositTiles > 0 ? Math.round(richnessSum / depositTiles) : 0,
    mines: foundMines,
  };
}

/**
 * Record commuter passengers delivered to a station for nearby classic industries.
 * Returns total seats credited across nearby industries.
 */
export function recordIndustryCommuters(state, station, passengers) {
  if (!state || !station || !(passengers > 0) || !Array.isArray(state.industries)) return 0;
  if (!industryStaffingEnabled(state)) return 0;
  const tiles = Array.isArray(station.tiles) ? station.tiles : [];
  if (!tiles.length) return 0;

  const nearby = [];
  for (const ind of state.industries) {
    const spec = workforceIndustrySpec(ind.typeId);
    if (!spec || !(spec.workers > 0)) continue;
    let covered = false;
    for (const t of tiles) {
      const r = t.radius ?? ({ rail: 4, bus: 3, truck: 3 }[t.kind] ?? 3);
      if (t.x + r >= ind.x && t.x - r <= ind.x + (ind.w || 3) - 1 &&
          t.y + r >= ind.y && t.y - r <= ind.y + (ind.h || 3) - 1) {
        covered = true;
        break;
      }
    }
    if (covered) nearby.push(ind);
  }
  if (!nearby.length) return 0;

  const perInd = passengers / nearby.length;
  let credited = 0;
  for (const ind of nearby) {
    ind.commuterSeatsThisMonth = (ind.commuterSeatsThisMonth || 0) + perInd;
    credited += perInd;
  }
  return credited;
}

/**
 * Compute machinery automation bonus for a mine/extractor from delivered MACH this/last month.
 * At >= 10 MACH/month: +25% output and -20% worker requirement.
 */
export function industryMachineryBonuses(ind) {
  const spec = workforceIndustrySpec(ind?.typeId);
  if (!spec || !spec.acceptsMachinery) {
    return { ratio: 0, outputMult: 1, workerMult: 1 };
  }
  const mach = Math.max(
    ind.deliveredThisMonth?.MACH || 0,
    ind.deliveredLastMonth?.MACH || 0,
    ind.machineryDelivered || 0,
  );
  const ratio = Math.max(0, Math.min(1, mach / WORKFORCE_RULES.machineryFullMonthly));
  return {
    ratio,
    outputMult: 1 + WORKFORCE_RULES.machineryOutputBonus * ratio,
    workerMult: 1 - WORKFORCE_RULES.machineryWorkerReduction * ratio,
  };
}

/**
 * Compute power-station proximity bonus (+15% output when an active coal-supplied power_station
 * is within WORKFORCE_RULES.powerBonusRadius tiles).
 */
export function industryPowerBonus(state, ind) {
  if (!state || !ind || !Array.isArray(state.industries)) return 1;
  if (ind.typeId === 'power_station') return 1;
  const ix = ind.x + ((ind.w || 3) >> 1);
  const iy = ind.y + ((ind.h || 3) >> 1);
  for (const p of state.industries) {
    if (p.typeId !== 'power_station') continue;
    const coalIn = (p.deliveredThisMonth?.COAL || 0) + (p.deliveredLastMonth?.COAL || 0);
    if (coalIn <= 0) continue;
    const px = p.x + ((p.w || 3) >> 1);
    const py = p.y + ((p.h || 3) >> 1);
    if (manhattan(ix, iy, px, py) <= WORKFORCE_RULES.powerBonusRadius) {
      return 1 + WORKFORCE_RULES.powerOutputBonus;
    }
  }
  return 1;
}

/**
 * Compute staffing status for a classic industry using:
 * - Walkable workers from towns within WORKFORCE_RULES.walkRadius (6 tiles)
 * - Delivered commuter seats (weekly shift rotation: 4 round trips/month per remote worker)
 * - Skilled worker cap when populationDynamics is enabled
 * - Shutdown threshold (< 25% staffing => effectiveRatio = 0)
 */
export function computeIndustryStaffing(state, ind) {
  const spec = workforceIndustrySpec(ind?.typeId);
  if (!spec || !(spec.workers > 0)) {
    return { required: 0, staffed: 0, ratio: 1, effectiveRatio: 1, walkable: 0, commuters: 0, shutdown: false };
  }
  const mach = industryMachineryBonuses(ind);
  const required = Math.max(1, Math.round(spec.workers * mach.workerMult));
  const ix = ind.x + ((ind.w || 3) >> 1);
  const iy = ind.y + ((ind.h || 3) >> 1);

  // 1. Walkable workers from towns within walkRadius (6 tiles; Singularity campaign villagers walk further, because
  //    campaign industries must stand 8+ tiles from a settlement and early eras have no commuter transport)
  let walkable = 0;
  const walkRadius = campaignActive(state) ? CAMPAIGN_WALK_RADIUS : WORKFORCE_RULES.walkRadius;
  for (const town of state?.towns || []) {
    if (manhattan(ix, iy, town.x, town.y) <= walkRadius) {
      walkable += Math.round((town.population || 0) * 0.5);
    }
  }
  const fromWalk = Math.min(required, walkable);
  const remoteNeeded = Math.max(0, required - fromWalk);

  // 2. Commuter shift rotation: each remote worker needs 4 round trips (seats) per month
  const seats = Math.max(ind.commuterSeatsThisMonth || 0, ind.commuterSeatsLastMonth || 0);
  const commuterWorkers = Math.floor(seats / WORKFORCE_RULES.commuterShiftsPerMonth);
  const fromCommute = Math.min(remoteNeeded, commuterWorkers);

  let staffed = fromWalk + fromCommute;

  // 3. Skilled worker cap (when populationDynamics is on and industry needs skilled share)
  if (getSetting(state, 'populationDynamics') && spec.skilledShare > 0) {
    const skilledShare = Number.isFinite(state?.workforce?.skilledShare)
      ? state.workforce.skilledShare
      : (Number.isFinite(ind.availableSkilledShare) ? ind.availableSkilledShare : 1);
    const skilledCap = Math.floor((staffed * skilledShare) / spec.skilledShare);
    staffed = Math.min(staffed, Math.max(0, skilledCap));
  }

  const ratio = Math.max(0, Math.min(1, staffed / required));
  const shutdown = ratio < WORKFORCE_RULES.minStaffingShutdown;
  const effectiveRatio = shutdown ? 0 : ratio;

  return {
    required,
    staffed,
    ratio,
    effectiveRatio,
    walkable: fromWalk,
    commuters: fromCommute,
    shutdown,
  };
}

/**
 * Output storage capacity (units) for an industry under `industryStorageCap`.
 * Returns Infinity when the industry has no output storage cap.
 */
export function industryOutputStorageCap(ind) {
  const spec = workforceIndustrySpec(ind?.typeId);
  if (!spec || !(spec.outStorageMonths > 0) || !(spec.baseMonthly > 0)) return Infinity;
  return Math.round(spec.outStorageMonths * spec.baseMonthly);
}

/**
 * Combined production multiplier for an industry in Workforce Economy mode:
 * `staffing × richnessFactor × powerBonus × machineryBonus`, returning 0 if back-pressured or shut down.
 */
export function industryWorkforceMultiplier(state, ind, producedCargoId = null) {
  let mult = 1;
  if (industryStaffingEnabled(state)) {
    const st = computeIndustryStaffing(state, ind);
    ind.staffingInfo = st;
    mult *= st.effectiveRatio;
  }
  if (industryDepletionEnabled(state)) {
    initIndustryReserves(ind, state);
    mult *= mineRichnessFactor(ind);
  }
  if (industryStaffingEnabled(state) || getSetting(state, 'economyMode') === 'workforce') {
    const mach = industryMachineryBonuses(ind);
    mult *= mach.outputMult;
    mult *= industryPowerBonus(state, ind);
    if (getSetting(state, 'singularityMode') === true) {
      mult *= getSingularityBonuses(state).factoryMult;
    }
  }
  if (industryStorageCapEnabled(state) && producedCargoId) {
    const cap = industryOutputStorageCap(ind);
    const stored = (ind.outputStorage && ind.outputStorage[producedCargoId]) || 0;
    const full = Number.isFinite(cap) && stored >= cap;
    ind.backpressured = full;
    if (full) return 0;
  } else if (ind) {
    ind.backpressured = false;
  }
  return mult;
}

/**
 * Monthly rollover for workforce industry counters (commuter seat retention + storage drain).
 */
export function rolloverIndustryWorkforceMonthly(ind) {
  if (!ind) return;
  if (ind.commuterSeatsThisMonth != null || ind.commuterSeatsLastMonth != null) {
    const current = ind.commuterSeatsThisMonth || 0;
    const retained = Math.floor((ind.commuterSeatsLastMonth || 0) * 0.5);
    ind.commuterSeatsLastMonth = Math.max(current, retained);
    ind.commuterSeatsThisMonth = 0;
  }
}

/**
 * Transport Mode Economics: truck driver-shift surcharge for long-haul (> 15 tiles).
 * Returns running cost multiplier (>= 1.0).
 */
export function truckLongHaulMultiplier(distanceTiles) {
  const extra = Math.max(0, (Number(distanceTiles) || 0) - WORKFORCE_RULES.truckLongHaulTiles);
  return 1 + extra * WORKFORCE_RULES.truckLongHaulSurchargePerTile;
}

/**
 * Transport Mode Economics: truck effective capacity factor under road gradient (1% loss per 10% slope).
 * @param {number} gradientPct 0..100
 */
export function truckGradientCapacityFactor(gradientPct) {
  const g = Math.max(0, Number(gradientPct) || 0);
  return Math.max(0.5, 1 - (g / 10) * WORKFORCE_RULES.truckGradientPenaltyPer10Pct);
}

/**
 * Analytical route throughput & economics calculator for a single vehicle on a `distanceTiles` route.
 * Used by the balance harness (`tools/balanceSim.js`) and tests to verify transport mode niches.
 */
export function computeRouteThroughput(mode, distanceTiles, opts = {}) {
  const arch = TRANSPORT_ARCHETYPES[mode];
  if (!arch) throw new Error(`Unknown transport mode: ${mode}`);
  const d = Math.max(1, Number(distanceTiles) || 1);
  const basePay = Number.isFinite(opts.basePay) ? opts.basePay : 0.65;
  const gradientPct = Number(opts.gradientPct) || 0;

  const tripsPerMonth = 30 / ((2 * d) / arch.speedTilesPerDay + arch.loadDays);
  const capFactor = mode === 'truck' ? truckGradientCapacityFactor(gradientPct) : 1;
  const effectiveCap = arch.capacity * capFactor;
  const unitsPerMonth = tripsPerMonth * effectiveCap;

  const runMult = mode === 'truck' ? truckLongHaulMultiplier(d) : 1;
  const runningPerMonth = arch.runningPerMonth * runMult;
  const costPerUnit = unitsPerMonth > 0 ? runningPerMonth / unitsPerMonth : Infinity;

  const capex = arch.purchaseCost + arch.trackCostPerTile * d;
  // Simplified monthly revenue matching the cargo distance pay curve
  const revenuePerMonth = unitsPerMonth * basePay * (0.4 + d * 0.08);
  const netProfitPerMonth = revenuePerMonth - runningPerMonth;
  const paybackYears = netProfitPerMonth > 0 ? capex / (netProfitPerMonth * 12) : Infinity;

  return {
    mode,
    distanceTiles: d,
    tripsPerMonth,
    unitsPerMonth,
    runningPerMonth,
    costPerUnit,
    capex,
    revenuePerMonth,
    netProfitPerMonth,
    paybackYears,
  };
}
