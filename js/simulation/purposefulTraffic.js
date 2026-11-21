/**
 * Purposeful Traffic Economy (pure deterministic simulation; no DOM, no Math.random).
 * Ensures ZERO useless traffic: every vehicle on the road carries an explicit purpose
 * (commute_work, shop, education, freight_supply, delivery_goods, service_visit)
 * and produces a real gameplay effect on arrival — or records economic loss when jammed.
 */
import { TRAFFIC_PURPOSES, TRAFFIC_PURPOSE_BY_ID } from '../config/trafficPurposes.js';
import { BUILDING_RECIPES } from '../config/supplyChain.js';
import { ensureSupplyChain, MAX_STOCKPILE } from './supplyChain.js';

/** Ensure `tr.purposeStats` exists lazily on traffic state. */
export function ensurePurposeStats(tr) {
  if (!tr) return null;
  if (!tr.purposeStats) {
    tr.purposeStats = {};
    for (const p of TRAFFIC_PURPOSES) {
      tr.purposeStats[p.id] = { completed: 0, aborted: 0, revenue: 0, cargoDelivered: 0, rpEarned: 0 };
    }
  }
  return tr.purposeStats;
}

/**
 * Pick a real supply-chain freight pair (supplier building -> consumer building)
 * from completed `state.cityBuildings` for a road-bound `freight_supply` truck.
 * Deterministic using `rng`.
 * @returns {{fromBuilding:object, toBuilding:object, cargoId:string, cargoQty:number}|null}
 */
export function pickSupplyFreightJob(state, rng) {
  const list = state && state.cityBuildings;
  if (!list || list.length < 2) return null;
  const done = list.filter((b) => b.stage === 3 && BUILDING_RECIPES[b.buildingId]);
  if (done.length < 2) return null;

  const pairs = [];
  for (let i = 0; i < done.length; i++) {
    const src = done[i];
    const srcRec = BUILDING_RECIPES[src.buildingId];
    const outKeys = Object.keys(srcRec.outputs || {});
    if (!outKeys.length) continue;
    for (let j = 0; j < done.length; j++) {
      if (i === j) continue;
      const dst = done[j];
      const dstRec = BUILDING_RECIPES[dst.buildingId];
      const inObj = dstRec.inputs || {};
      for (const cargoId of outKeys) {
        if (inObj[cargoId] > 0) {
          pairs.push({
            fromBuilding: src,
            toBuilding: dst,
            cargoId,
            cargoQty: Math.max(1, Math.min(3, inObj[cargoId])),
          });
        }
      }
    }
  }
  if (!pairs.length) return null;
  return rng.pick(pairs);
}

/**
 * Apply the real gameplay outcome when a purposeful vehicle completes (or aborts) its trip.
 * Pure & deterministic.
 * @param {object|null} state
 * @param {object} tr state.traffic
 * @param {object} car
 * @param {boolean} ok true = arrived at destination, false = aborted/stuck in traffic jam
 */
export function applyPurposefulTripOutcome(state, tr, car, ok) {
  if (!tr || !car) return;
  const purposeId = car.purpose && TRAFFIC_PURPOSE_BY_ID[car.purpose] ? car.purpose : 'commute_work';
  const stats = ensurePurposeStats(tr);
  const bucket = stats[purposeId] || (stats[purposeId] = { completed: 0, aborted: 0, revenue: 0, cargoDelivered: 0, rpEarned: 0 });

  if (!ok) {
    bucket.aborted++;
    return;
  }

  bucket.completed++;
  const spec = TRAFFIC_PURPOSE_BY_ID[purposeId];
  const rev = spec ? (spec.arrivalRevenue || 0) : 0;

  if (rev > 0) {
    bucket.revenue += rev;
    // Credit local economic activity when city buildings or supply chain are active
    if (state && state.company && state.cityBuildings && state.cityBuildings.length > 0) {
      if (typeof state.company.money === 'number') state.company.money += rev;
    }
  }

  // Real freight truck physically delivers cargo into the supply chain stockpile on arrival
  if (purposeId === 'freight_supply' && car.cargoId && car.cargoQty > 0 && state) {
    const sc = ensureSupplyChain(state);
    const prev = sc.stockpile[car.cargoId] || 0;
    const delivered = Math.min(car.cargoQty, Math.max(0, MAX_STOCKPILE - prev));
    if (delivered > 0) {
      sc.stockpile[car.cargoId] = prev + delivered;
      sc.totalProduced[car.cargoId] = (sc.totalProduced[car.cargoId] || 0) + delivered;
      bucket.cargoDelivered += delivered;
    }
  }

  // Student / researcher trips contribute bonus RP directly to active research
  if (purposeId === 'education' && spec && spec.arrivalRp > 0 && state && state.research) {
    state.research.points = Math.round(((state.research.points || 0) + spec.arrivalRp) * 100) / 100;
    state.research.totalEarned = Math.round(((state.research.totalEarned || 0) + spec.arrivalRp) * 100) / 100;
    bucket.rpEarned = Math.round(((bucket.rpEarned || 0) + spec.arrivalRp) * 100) / 100;
  }
}

/**
 * Build a read-only summary of all active and completed traffic by purpose.
 * Verifies every active vehicle has an explicit purpose (uselessCount === 0).
 */
export function getTrafficPurposeSummary(state) {
  const tr = state && state.traffic;
  const activeByPurpose = {};
  let uselessCount = 0;
  for (const p of TRAFFIC_PURPOSES) activeByPurpose[p.id] = 0;

  if (tr && Array.isArray(tr.cars)) {
    for (const c of tr.cars) {
      if (c.purpose && TRAFFIC_PURPOSE_BY_ID[c.purpose]) {
        activeByPurpose[c.purpose]++;
      } else {
        uselessCount++;
      }
    }
  }

  const stats = (tr && tr.purposeStats) || {};
  const rows = TRAFFIC_PURPOSES.map((p) => {
    const s = stats[p.id] || { completed: 0, aborted: 0, revenue: 0, cargoDelivered: 0, rpEarned: 0 };
    return {
      id: p.id,
      label: p.label,
      color: p.color,
      active: activeByPurpose[p.id] || 0,
      completed: s.completed || 0,
      aborted: s.aborted || 0,
      revenue: s.revenue || 0,
      cargoDelivered: s.cargoDelivered || 0,
      rpEarned: s.rpEarned || 0,
    };
  });

  return { rows, uselessCount, totalActive: tr && tr.cars ? tr.cars.length : 0 };
}
