#!/usr/bin/env bun
/**
 * Headless Workforce Economy Balance Harness (Phase H).
 *
 * Simulates 25 game years of mining depletion, commuter shift rotation, storage back-pressure,
 * and truck/bus/train route economics, and checks every KPI against WORKFORCE_KPI_BANDS.
 *
 * Usage:
 *   bun tools/balanceSim.js
 */
import {
  WORKFORCE_RULES,
  WORKFORCE_KPI_BANDS,
  workforceIndustrySpec,
} from '../js/config/industry/workforceEconomy.js';
import {
  initIndustryReserves,
  mineRichnessFactor,
  depleteIndustryReserves,
  computeIndustryStaffing,
  computeRouteThroughput,
  industryOutputStorageCap,
  industryWorkforceMultiplier,
} from '../js/simulation/industry/resourceFlow.js';

/** Run the deterministic 25-year balance simulation and return structured KPI metrics. */
export function runBalanceSimulation() {
  // 1. Transport mode comparison at 10, 25, 40 tiles
  const distances = [10, 25, 40];
  const transportTable = distances.map((d) => ({
    distance: d,
    truck: computeRouteThroughput('truck', d, { basePay: 0.65 }),
    bus: computeRouteThroughput('bus', d, { basePay: 0.90 }),
    train: computeRouteThroughput('train', d, { basePay: 0.65 }),
  }));

  // 2. Commuter bus staffing: 1 bus at 10 tiles vs remote mines (20 workers each, 4 shifts/mo)
  const busAt10 = transportTable[0].bus;
  const seatsPerMine = 20 * WORKFORCE_RULES.commuterShiftsPerMonth;
  const minesStaffedPerBus = Math.floor(busAt10.unitsPerMonth / seatsPerMine);

  // 3. 25-year coal mine depletion curve at full staffing
  const coalSpec = workforceIndustrySpec('coal_mine');
  const mine = {
    id: 1,
    typeId: 'coal_mine',
    x: 20,
    y: 20,
    w: 3,
    h: 3,
    commuterSeatsThisMonth: coalSpec.workers * WORKFORCE_RULES.commuterShiftsPerMonth,
    outputStorage: {},
  };
  const fakeState = {
    settings: { economyMode: 'workforce', industryStaffing: true, industryDepletion: true, industryStorageCap: true },
    towns: [],
    industries: [mine],
    map: null,
  };
  initIndustryReserves(mine, fakeState);
  let exhaustedMonth = null;
  let noticeablyDepletedMonth = null;
  let totalExtracted = 0;
  for (let m = 1; m <= 360; m++) {
    const rich = mineRichnessFactor(mine);
    if (noticeablyDepletedMonth === null && rich <= 0.70) noticeablyDepletedMonth = m;
    if (rich <= 0) {
      exhaustedMonth = m;
      break;
    }
    const monthly = Math.round(coalSpec.baseMonthly * rich);
    totalExtracted += depleteIndustryReserves(mine, monthly);
    if (mine.reserves.remaining <= 0) {
      exhaustedMonth = m;
      break;
    }
  }
  const mineLifetimeYears = exhaustedMonth ? exhaustedMonth / 12 : 30;
  const mineNoticeableDepletionYears = noticeablyDepletedMonth ? noticeablyDepletedMonth / 12 : 30;

  // 4. Storage back-pressure check: unserved mine stalls within outStorageMonths + 1
  const bpMine = {
    id: 2,
    typeId: 'coal_mine',
    x: 40,
    y: 40,
    w: 3,
    h: 3,
    commuterSeatsThisMonth: coalSpec.workers * WORKFORCE_RULES.commuterShiftsPerMonth,
    outputStorage: { COAL: 0 },
  };
  const cap = industryOutputStorageCap(bpMine);
  let monthsToStall = 0;
  for (let m = 1; m <= 12; m++) {
    const mult = industryWorkforceMultiplier(fakeState, bpMine, 'COAL');
    if (mult === 0 && bpMine.backpressured) {
      monthsToStall = m;
      break;
    }
    bpMine.outputStorage.COAL = Math.min(cap, bpMine.outputStorage.COAL + coalSpec.baseMonthly);
  }

  // 5. Well-served network idle share (served every month -> 0% idle)
  const servedMine = {
    id: 3,
    typeId: 'coal_mine',
    x: 60,
    y: 60,
    w: 3,
    h: 3,
    commuterSeatsThisMonth: coalSpec.workers * WORKFORCE_RULES.commuterShiftsPerMonth,
    outputStorage: { COAL: 0 },
  };
  const servedStaff = computeIndustryStaffing(fakeState, servedMine);
  const idleShareWellServed = servedMine.backpressured ? 1 : 0;

  const t10 = transportTable[0];
  const t40 = transportTable[2];
  const trainVsTruckCostRatio40 = t40.truck.costPerUnit / t40.train.costPerUnit;

  return {
    transportTable,
    minesStaffedPerBus,
    mineLifetimeYears,
    mineNoticeableDepletionYears,
    totalExtracted,
    monthsToStall,
    servedStaffRatio: servedStaff.effectiveRatio,
    idleShareWellServed,
    kpis: {
      busPaybackYearsAt10: t10.bus.paybackYears,
      coalTruckPaybackYearsAt10: t10.truck.paybackYears,
      freightTrainPaybackYearsAt40: t40.train.paybackYears,
      trainVsTruckCostRatio40,
      mineLifetimeYears,
      idleShareWellServed,
    },
    bands: WORKFORCE_KPI_BANDS,
  };
}

if (import.meta.main) {
  const res = runBalanceSimulation();
  console.log('=== Workforce Economy Balance Harness ===\n');
  console.log('Distance | Truck t/mo ($/t)   | Train t/mo ($/t)   | Bus seats/mo');
  console.log('---------+--------------------+--------------------+-------------');
  for (const row of res.transportTable) {
    console.log(
      `${String(row.distance).padStart(4)} t   | ` +
      `${row.truck.unitsPerMonth.toFixed(0).padStart(5)} (${row.truck.costPerUnit.toFixed(2).padStart(5)})    | ` +
      `${row.train.unitsPerMonth.toFixed(0).padStart(5)} (${row.train.costPerUnit.toFixed(2).padStart(5)})    | ` +
      `${row.bus.unitsPerMonth.toFixed(0).padStart(5)}`,
    );
  }
  console.log('');
  console.log(`Mines staffed per 10-tile bus:   ${res.minesStaffedPerBus} (target: ~3)`);
  console.log(`Coal mine lifetime (full staff): ${res.mineLifetimeYears.toFixed(1)} yrs (target: ${res.bands.mineLifetimeYears.join('-')} yrs)`);
  console.log(`Noticeable depletion (<=70%):    ${res.mineNoticeableDepletionYears.toFixed(1)} yrs`);
  console.log(`Unserved mine back-pressure:     stalls at month ${res.monthsToStall}`);
  console.log(`40-tile Truck/Train cost ratio:  ${res.kpis.trainVsTruckCostRatio40.toFixed(2)}x cheaper on train`);
}
