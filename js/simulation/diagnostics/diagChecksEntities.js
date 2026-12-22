/**
 * Entity diagnostics: invariants (ids, building refs, finite numbers), vehicles, stations, finance.
 */
import { mkIssue } from './diagIssue.js';
import { acceptanceProblems } from '../transport/orders/orderCargo.js';

/** Waiting cargo above this at one station raises a warning. */
const WAITING_WARN = 1000;
/** Cargo rating (0..100) below this raises an info issue. */
const RATING_INFO = 30;

/**
 * Invariant checks: finite money/positions, valid building references, unique ids.
 * @param {object} state
 * @returns {object[]} Issues
 */
export function checkInvariants(state) {
  const out = [];
  const money = state.company?.money;
  if (!Number.isFinite(money)) {
    out.push(mkIssue('invariant-money', 'error', 'invariant', `company money is not finite (${money})`));
  }
  const stationIds = new Set(state.stations.map((s) => s.id));
  const depotIds = new Set(state.depots.map((d) => d.id));
  // duplicate ids
  const seen = new Map();
  for (const [kind, list] of [['station', state.stations], ['depot', state.depots], ['vehicle', state.vehicles]]) {
    for (const e of list) {
      const key = e.id;
      if (seen.has(key)) out.push(mkIssue(`invariant-dup-id:${key}`, 'error', 'invariant', `id ${key} used by both ${seen.get(key)} and ${kind}`));
      else seen.set(key, kind);
    }
  }
  // vehicle numeric sanity
  for (const v of state.vehicles) {
    const bad = ['speed', 'progress', 'tx', 'ty'].filter((k) => !Number.isFinite(v[k]));
    if (bad.length) {
      out.push(mkIssue(`invariant-vehicle-nan:${v.id}`, 'error', 'invariant',
        `vehicle ${v.id} has non-finite ${bad.join(', ')}`, { vehicleId: v.id, x: v.tx, y: v.ty }));
    }
  }
  // tile building references
  const { map } = state;
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const t = map.tiles[y * map.width + x];
    const b = t.building;
    if (!b) continue;
    if (b.type === 'station' && !stationIds.has(b.stationId)) {
      out.push(mkIssue(`invariant-tile-station:${x},${y}`, 'error', 'invariant',
        `tile ${x},${y} references missing station ${b.stationId}`, { x, y, stationId: b.stationId }));
    }
    if (b.type === 'depot') {
      if (!depotIds.has(b.depotId)) {
        out.push(mkIssue(`invariant-tile-depot:${x},${y}`, 'error', 'invariant',
          `tile ${x},${y} references missing depot ${b.depotId}`, { x, y }));
      }
    }
  }
  // station tiles must have a matching building
  for (const st of state.stations) {
    for (const p of st.tiles || []) {
      const t = map.tiles[p.y * map.width + p.x];
      const b = t && t.building;
      if (!b || b.type !== 'station' || b.stationId !== st.id) {
        out.push(mkIssue(`invariant-station-tile:${st.id}:${p.x},${p.y}`, 'error', 'invariant',
          `station ${st.id} lists tile ${p.x},${p.y} with no matching building`,
          { x: p.x, y: p.y, stationId: st.id }));
      }
    }
  }
  return out;
}

/**
 * Vehicle diagnostics: lost, no orders, negative profit, past max age.
 * @param {object} state
 * @returns {object[]} Issues
 */
export function checkVehicles(state) {
  const out = [];
  for (const v of state.vehicles) {
    const orders = v.orders || [];
    if (v.state === 'lost') {
      out.push(mkIssue(`vehicle-lost:${v.id}`, 'warn', 'vehicle', `vehicle ${v.id} (${v.name}) is lost`,
        { vehicleId: v.id, x: v.tx, y: v.ty }));
    }
    if ((v.state === 'running' || v.state === 'stopped') && orders.length === 0) {
      out.push(mkIssue(`vehicle-no-orders:${v.id}`, 'warn', 'vehicle',
        `vehicle ${v.id} (${v.name}) is ${v.state} with no orders`, { vehicleId: v.id }));
    }
    if (v.profitLastYear < 0) {
      out.push(mkIssue(`vehicle-loss-making:${v.id}`, 'info', 'vehicle',
        `vehicle ${v.id} (${v.name}) lost money last year (${v.profitLastYear})`, { vehicleId: v.id }));
    }
    if (Number.isFinite(v.age) && Number.isFinite(v.maxAge) && v.age > v.maxAge) {
      out.push(mkIssue(`vehicle-old:${v.id}`, 'info', 'vehicle',
        `vehicle ${v.id} (${v.name}) is past max age (${v.age} > ${v.maxAge} ticks)`, { vehicleId: v.id }));
    }
  }
  return out;
}

/**
 * Vehicles whose carried cargo no stop on their orders accepts (P7 playtest).
 * @param {object} state
 * @returns {object[]} Issues (warn)
 */
export function checkOrderAcceptance(state) {
  return acceptanceProblems(state).map((p) => mkIssue(`vehicle-no-acceptor:${p.vehicleId}:${p.cargoId}`, 'warn', 'vehicle',
    p.message, { vehicleId: p.vehicleId }));
}

/**
 * Station diagnostics: unused stations, heavy waiting cargo, low ratings.
 * @param {object} state
 * @returns {object[]} Issues
 */
export function checkStations(state) {
  const out = [];
  const targeted = new Set();
  for (const v of state.vehicles) for (const o of v.orders || []) targeted.add(o.stationId);
  const splineVehs = state.splineNet?.vehicles;
  const splineNodes = state.splineNet?.nodes;
  if (Array.isArray(splineVehs) && splineVehs.length > 0) {
    const nodeById = new Map();
    if (Array.isArray(splineNodes)) {
      for (const n of splineNodes) if (n && n.id != null) nodeById.set(n.id, n);
    }
    const activeNodeIds = new Set();
    for (const sv of splineVehs) {
      if (!sv) continue;
      if (sv.stationId != null) targeted.add(sv.stationId);
      if (sv.originStationId != null) targeted.add(sv.originStationId);
      if (sv.destStationId != null) targeted.add(sv.destStationId);
      for (const o of sv.orders || []) if (o?.stationId != null) targeted.add(o.stationId);
      if (sv.startNodeId != null) activeNodeIds.add(sv.startNodeId);
      if (sv.destNodeId != null) activeNodeIds.add(sv.destNodeId);
      if (Array.isArray(sv.routeNodeIds)) {
        for (const nid of sv.routeNodeIds) activeNodeIds.add(nid);
      }
    }
    if (activeNodeIds.size > 0 && Array.isArray(state.stations)) {
      for (const st of state.stations) {
        if (!st || targeted.has(st.id)) continue;
        for (const nid of activeNodeIds) {
          const n = nodeById.get(nid);
          if (n && Number.isFinite(n.x) && Number.isFinite(n.y) && Math.hypot(n.x - st.x, n.y - st.y) <= 2.5) {
            targeted.add(st.id);
            break;
          }
        }
      }
    }
  }
  for (const st of state.stations) {
    if (!targeted.has(st.id)) {
      out.push(mkIssue(`station-unused:${st.id}`, 'info', 'station',
        `station ${st.id} (${st.name}) has no vehicle order to it`, { x: st.x, y: st.y, stationId: st.id }));
    }
    for (const [cargoId, list] of Object.entries(st.cargo || {})) {
      let total = 0;
      for (const p of list) total += p.amount;
      if (total > WAITING_WARN) {
        out.push(mkIssue(`station-waiting:${st.id}:${cargoId}`, 'warn', 'station',
          `station ${st.id} (${st.name}) has ${Math.round(total)} ${cargoId} waiting`,
          { x: st.x, y: st.y, stationId: st.id }));
      }
    }
    for (const [cargoId, r] of Object.entries(st.rating || {})) {
      if (r < RATING_INFO) {
        out.push(mkIssue(`station-rating:${st.id}:${cargoId}`, 'info', 'station',
          `station ${st.id} (${st.name}) ${cargoId} rating ${r}% is below ${RATING_INFO}%`,
          { x: st.x, y: st.y, stationId: st.id }));
      }
    }
  }
  return out;
}

/**
 * Finance diagnostics: negative money and sustained debt.
 * @param {object} state
 * @returns {object[]} Issues
 */
export function checkFinance(state) {
  const out = [];
  if (state?.settings?.civRtsMode) return out;
  const c = state.company;
  if (!c || !Number.isFinite(c.money)) return out;
  if (c.money < 0) {
    out.push(mkIssue('finance-negative-money', 'warn', 'finance', `company money is negative (${Math.round(c.money)})`));
  }
  if ((c.negativeMonths || 0) >= 3) {
    out.push(mkIssue('finance-bankruptcy-risk', 'error', 'finance',
      `company has been in debt for ${c.negativeMonths} months`));
  }
  return out;
}


/**
 * Civ-RTS & Layer 2 SplineNet invariant diagnostics:
 * validates finite coordinates/HP/IDs on civUnits, civBuildings, unifiedCrafts, missiles,
 * finite stockpiles on civFactions, and referential integrity of splineNet nodes/segments/vehicles.
 * @param {object} state
 * @returns {object[]} Issues
 */
export function checkCivAndSplineInvariants(state) {
  const out = [];
  if (!state || typeof state !== 'object') return out;

  if (Array.isArray(state.civFactions)) {
    for (let i = 0; i < state.civFactions.length; i++) {
      const f = state.civFactions[i];
      if (!f || typeof f !== 'object') continue;
      const sp = f.stockpile;
      if (sp && typeof sp === 'object') {
        for (const [rk, val] of Object.entries(sp)) {
          if (typeof val !== 'number' || !Number.isFinite(val)) {
            out.push(mkIssue(
              `civ-faction-stockpile-nan:${f.id}:${rk}`,
              'error',
              'invariant',
              `faction ${f.id} stockpile.${rk} is non-finite (${val})`,
            ));
          }
        }
      }
    }
  }

  if (Array.isArray(state.civUnits)) {
    const seenUnitIds = new Set();
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (!u || typeof u !== 'object') continue;
      if (u.id == null) {
        out.push(mkIssue(`civ-unit-invalid:idx${i}`, 'error', 'invariant', `civUnit at index ${i} has missing id`));
      } else if (seenUnitIds.has(u.id)) {
        out.push(mkIssue(`civ-unit-dup-id:${u.id}`, 'error', 'invariant', `duplicate civUnit id ${u.id}`));
      } else {
        seenUnitIds.add(u.id);
      }
      if (!Number.isFinite(u.x) || !Number.isFinite(u.y) || (u.hp !== undefined && !Number.isFinite(u.hp))) {
        out.push(mkIssue(
          `civ-unit-invalid:${u.id ?? i}`,
          'error',
          'invariant',
          `civUnit ${u.id ?? i} (${u.typeId || 'unknown'}) has non-finite x/y/hp`,
        ));
      }
    }
  }

  if (Array.isArray(state.civBuildings)) {
    const seenBldgIds = new Set();
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (!b || typeof b !== 'object') continue;
      if (b.id == null) {
        out.push(mkIssue(`civ-building-invalid:idx${i}`, 'error', 'invariant', `civBuilding at index ${i} has missing id`));
      } else if (seenBldgIds.has(b.id)) {
        out.push(mkIssue(`civ-building-dup-id:${b.id}`, 'error', 'invariant', `duplicate civBuilding id ${b.id}`, { buildingId: b.id }));
      } else {
        seenBldgIds.add(b.id);
      }
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || (b.hp !== undefined && !Number.isFinite(b.hp))) {
        out.push(mkIssue(
          `civ-building-invalid:${b.id ?? i}`,
          'error',
          'invariant',
          `civBuilding ${b.id ?? i} (${b.typeId || 'unknown'}) has non-finite x/y/hp`,
          typeof b.id === 'number' ? { buildingId: b.id } : {},
        ));
      }
    }
  }

  const crafts = state.civRts?.unifiedCrafts;
  if (Array.isArray(crafts)) {
    for (let i = 0; i < crafts.length; i++) {
      const c = crafts[i];
      if (!c || typeof c !== 'object') continue;
      if (c.id == null || !Number.isFinite(c.x) || !Number.isFinite(c.y)) {
        out.push(mkIssue(
          `civ-craft-invalid:${c.id ?? i}`,
          'error',
          'invariant',
          `unifiedCraft ${c.id ?? i} (${c.craftType || 'unknown'}) has invalid id or non-finite coords`,
        ));
      }
    }
  }

  const missileLists = [];
  if (Array.isArray(state.civMissiles)) missileLists.push(state.civMissiles);
  if (Array.isArray(state.civRts?.missiles)) missileLists.push(state.civRts.missiles);
  for (const list of missileLists) {
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!m || typeof m !== 'object') continue;
      if (
        !Number.isFinite(m.x) ||
        !Number.isFinite(m.y) ||
        (m.targetX !== undefined && !Number.isFinite(m.targetX)) ||
        (m.targetY !== undefined && !Number.isFinite(m.targetY))
      ) {
        out.push(mkIssue(
          `civ-missile-invalid:${m.id ?? i}`,
          'error',
          'invariant',
          `civMissile ${m.id ?? i} has non-finite coordinates`,
        ));
      }
    }
  }

  const sn = state.splineNet;
  if (sn && typeof sn === 'object') {
    const nodeIds = new Set();
    if (Array.isArray(sn.nodes)) {
      for (let i = 0; i < sn.nodes.length; i++) {
        const n = sn.nodes[i];
        if (!n || typeof n !== 'object') continue;
        if (n.id == null || !Number.isFinite(n.x) || !Number.isFinite(n.y)) {
          out.push(mkIssue(
            `spline-node-invalid:${n.id ?? i}`,
            'error',
            'invariant',
            `splineNet node ${n.id ?? i} has invalid id or non-finite coords`,
          ));
        } else if (nodeIds.has(n.id)) {
          out.push(mkIssue(
            `spline-node-invalid:${n.id}`,
            'error',
            'invariant',
            `duplicate splineNet node id ${n.id}`,
          ));
        } else {
          nodeIds.add(n.id);
        }
      }
    }

    if (Array.isArray(sn.segments)) {
      for (let i = 0; i < sn.segments.length; i++) {
        const s = sn.segments[i];
        if (!s || typeof s !== 'object') continue;
        const fromId = s.fromNodeId ?? s.a;
        const toId = s.toNodeId ?? s.b;
        if (!nodeIds.has(fromId) || !nodeIds.has(toId)) {
          out.push(mkIssue(
            `spline-segment-orphan:${s.id ?? i}`,
            'error',
            'invariant',
            `splineNet segment ${s.id ?? i} references missing node (${fromId} -> ${toId})`,
          ));
        }
      }
    }

    if (Array.isArray(sn.vehicles)) {
      for (let i = 0; i < sn.vehicles.length; i++) {
        const v = sn.vehicles[i];
        if (!v || typeof v !== 'object') continue;
        const badCoord = (v.x !== undefined && !Number.isFinite(v.x)) || (v.y !== undefined && !Number.isFinite(v.y));
        const badStart = v.startNodeId != null && !nodeIds.has(v.startNodeId);
        const badDest = v.destNodeId != null && !nodeIds.has(v.destNodeId);
        const badRoute = Array.isArray(v.routeNodeIds) && v.routeNodeIds.some((nid) => !nodeIds.has(nid));
        if (badCoord || badStart || badDest || badRoute) {
          out.push(mkIssue(
            `spline-vehicle-invalid:${v.id ?? i}`,
            'error',
            'invariant',
            `splineNet vehicle ${v.id ?? i} has non-finite coords or dangling node reference`,
            typeof v.id === 'number' ? { vehicleId: v.id } : {},
          ));
        }
      }
    }
  }

  return out;
}
