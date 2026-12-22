/**
 * Pure HUD View-Model for Singularity's unified 8-era HUD.
 *
 * ZERO DOM, ZERO simulation mutations, pure deterministic selectors from `game`
 * (or `game.state`) plus optional view options (`selectedVehicleId`, `activeLenses`,
 * `activeTool`, `activeBuildId`, `activeCivBuildingId`, `resourceRates`).
 */
import { ERA_BY_ID, getEraSpecForState } from '../../config/progression/eraRegistry.js';
import { eraIndexForId, normalizeEraId } from '../../config/progression/eraTable.js';
import { CIV_BUILDING_BY_ID } from '../../config/civ/civUnits.js';
import { CARGO_BY_ID } from '../../config/industry/cargos.js';
import { KMH_TO_TILES_PER_TICK, AIR_KMH_TO_TILES_PER_TICK } from '../../simulation/transport/vehicles/vehicleMotion.js';

/** Default fleet cap per era when explicit cap/settings are absent. */
const DEFAULT_FLEET_CAP_BY_ERA = Object.freeze([12, 20, 30, 45, 80, 150, 300, 500]);

/** Compact amount formatter: `1,420`, `14.2k`, `1.2M`. */
function formatCompactNumber(value) {
  const n = Math.trunc(Number(value) || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  const trim1 = (x) => {
    const s = (Math.round(x * 10) / 10).toFixed(1);
    return s.endsWith('.0') ? s.slice(0, -2) : s;
  };
  if (abs >= 1_000_000) return sign + trim1(abs / 1_000_000) + 'M';
  if (abs >= 10_000) return sign + trim1(abs / 1_000) + 'k';
  return sign + abs.toLocaleString('en-US');
}

/** Currency formatter: `$1,420`, `-$400`, `$14.2k`. */
function formatCurrency(value, signed = false) {
  const n = Math.trunc(Number(value) || 0);
  if (n === 0) return '$0';
  const sign = n < 0 ? '-' : (signed ? '+' : '');
  return sign + '$' + formatCompactNumber(Math.abs(n));
}

/**
 * Elapsed game clock as `HH:MM:SS` (20 simulation ticks per game second).
 */
function formatGameClock(tick) {
  const totalSeconds = Math.max(0, Math.floor((Number(tick) || 0) / 20));
  const hh = Math.floor(totalSeconds / 3600);
  const mm = Math.floor((totalSeconds % 3600) / 60);
  const ss = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return pad(hh) + ':' + pad(mm) + ':' + pad(ss);
}

/** Unwrap either `game` (having `.state`) or raw `state` safely. */
function unwrapState(game) {
  if (!game || typeof game !== 'object') return {};
  if (game.state && typeof game.state === 'object') return game.state;
  return game;
}

/** Resolve the player civilization faction from `state.civFactions`. */
function selectPlayerFaction(state) {
  const factions = Array.isArray(state.civFactions) ? state.civFactions : null;
  if (!factions || !factions.length) return null;
  return factions.find((f) => f && f.isPlayer)
    || factions.find((f) => f && f.id === 1)
    || factions[0]
    || null;
}

/** Resolve the active company object (supports single-player `state.company` or `state.companies`). */
function selectActiveCompany(state) {
  const activeId = state.activeCompanyId ?? null;
  if (activeId != null && Array.isArray(state.companies)) {
    const match = state.companies.find((c) => c && c.id === activeId);
    if (match) return match;
  }
  if (state.company && typeof state.company === 'object') return state.company;
  if (Array.isArray(state.companies) && state.companies[0] && typeof state.companies[0] === 'object') {
    return state.companies[0];
  }
  return null;
}

/** Determine whether an entity belongs to the active player company. */
function isOwnedByPlayer(entity, activeCompanyId) {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.owner == null) return true;
  if (activeCompanyId == null) return entity.owner === 0 || entity.owner === 1 || entity.owner === 'player';
  return entity.owner === activeCompanyId;
}

/** Compute net company income from ledger, explicit `income`, or vehicle profits. */
function selectIncomeValue(state, company, playerVehicles) {
  if (company && typeof company === 'object') {
    const cur = company.ledger && typeof company.ledger === 'object' ? company.ledger.current : null;
    if (cur && typeof cur === 'object') {
      const inc = Number(cur.income);
      const exp = Number(cur.expenses);
      if (Number.isFinite(inc) || Number.isFinite(exp)) {
        const net = (Number.isFinite(inc) ? inc : 0) - (Number.isFinite(exp) ? exp : 0);
        if (net !== 0) return Math.round(net);
        const hist = Array.isArray(company.ledger.history) ? company.ledger.history : [];
        if (hist.length > 0) {
          const last = hist[hist.length - 1];
          if (last && typeof last === 'object') {
            const hNet = (Number(last.income) || 0) - (Number(last.expenses) || 0);
            if (hNet !== 0) return Math.round(hNet);
          }
        }
        return 0;
      }
    }
    if (company.income != null && Number.isFinite(Number(company.income))) {
      return Math.round(Number(company.income));
    }
  }
  if (playerVehicles.length > 0) {
    let sum = 0;
    for (let i = 0; i < playerVehicles.length; i++) {
      const p = Number(playerVehicles[i]?.profitThisYear ?? playerVehicles[i]?.profit ?? 0);
      if (Number.isFinite(p)) sum += p;
    }
    return Math.round(sum);
  }
  return 0;
}

/** Compute fleet capacity from explicit caps, settings, or era defaults. */
function selectFleetCap(state, company, eraIndex) {
  if (state.fleetCap != null && Number.isFinite(Number(state.fleetCap)) && Number(state.fleetCap) > 0) {
    return Math.trunc(Number(state.fleetCap));
  }
  if (company && company.fleetCap != null && Number.isFinite(Number(company.fleetCap)) && Number(company.fleetCap) > 0) {
    return Math.trunc(Number(company.fleetCap));
  }
  const settings = state.settings && typeof state.settings === 'object' ? state.settings : null;
  if (settings) {
    if (settings.maxVehicles != null && Number.isFinite(Number(settings.maxVehicles)) && Number(settings.maxVehicles) > 0) {
      return Math.trunc(Number(settings.maxVehicles));
    }
    const keys = ['maxTrains', 'maxRoadVeh', 'maxAircraft', 'maxShips'];
    let sum = 0;
    let found = false;
    for (const k of keys) {
      if (settings[k] != null && Number.isFinite(Number(settings[k]))) {
        sum += Math.max(0, Math.trunc(Number(settings[k])));
        found = true;
      }
    }
    if (found && sum > 0) return sum;
  }
  return DEFAULT_FLEET_CAP_BY_ERA[eraIndex] ?? 200;
}

/** Select top-bar resource chips for the current era. */
function selectResources(spec, state, pf, company, incomeValue, opts) {
  const stockpile = pf && pf.stockpile && typeof pf.stockpile === 'object' ? pf.stockpile : null;
  const optRates = opts && opts.resourceRates && typeof opts.resourceRates === 'object' ? opts.resourceRates : null;
  const factionRates = (pf && typeof pf.resourceRates === 'object' && pf.resourceRates)
    || (pf && typeof pf.incomeRates === 'object' && pf.incomeRates)
    || null;

  return spec.topResources.map((def) => {
    let raw = 0;
    if (def.key === 'money') {
      if (company && Number.isFinite(Number(company.money))) {
        raw = Number(company.money);
      } else if (stockpile && Number.isFinite(Number(stockpile.gold))) {
        raw = Number(stockpile.gold);
      }
    } else if (stockpile && stockpile[def.key] != null && Number.isFinite(Number(stockpile[def.key]))) {
      raw = Number(stockpile[def.key]);
    } else if (def.key === 'gold' && company && Number.isFinite(Number(company.money))) {
      raw = Number(company.money);
    } else if (def.key === 'science') {
      const rp = state.research?.points ?? state.singularity?.researchPoints ?? 0;
      raw = Number.isFinite(Number(rp)) ? Number(rp) : 0;
    }

    let rate = 0;
    if (optRates && optRates[def.key] != null && Number.isFinite(Number(optRates[def.key]))) {
      rate = Number(optRates[def.key]);
    } else if (factionRates && factionRates[def.key] != null && Number.isFinite(Number(factionRates[def.key]))) {
      rate = Number(factionRates[def.key]);
    } else if (def.key === 'money') {
      rate = incomeValue;
    }

    return {
      key: def.key,
      label: def.label,
      icon: def.icon,
      value: raw,
      formatted: def.key === 'money' ? formatCurrency(raw, false) : formatCompactNumber(raw),
      rate,
    };
  });
}

/** Select population and military metrics from `civUnits` / `civFactions` / `towns`. */
function selectPopAndMilitary(state, pf) {
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  let population = 0;
  let military = 0;
  let idleMilitary = 0;

  if (pf && units.length > 0) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.factionId !== pf.id || u.action === 'dead') continue;
      population++;
      const isCivilian = u.role === 'civilian' || u.typeId === 'villager';
      if (!isCivilian) {
        military++;
        if (!u.action || u.action === 'idle') idleMilitary++;
      }
    }
  } else if (pf && Number.isFinite(Number(pf.population))) {
    population = Math.max(0, Math.trunc(Number(pf.population)));
    if (Number.isFinite(Number(pf.military))) {
      military = Math.max(0, Math.trunc(Number(pf.military)));
    }
    if (Number.isFinite(Number(pf.idleMilitary))) {
      idleMilitary = Math.max(0, Math.trunc(Number(pf.idleMilitary)));
    }
  } else if (Array.isArray(state.towns) && state.towns.length > 0) {
    for (let i = 0; i < state.towns.length; i++) {
      const pop = Number(state.towns[i]?.population);
      if (Number.isFinite(pop) && pop > 0) population += Math.trunc(pop);
    }
  }

  const rawPopCap = pf && pf.popCap != null && Number.isFinite(Number(pf.popCap))
    ? Math.max(0, Math.trunc(Number(pf.popCap)))
    : population;
  const rawMilCap = pf && pf.militaryCap != null && Number.isFinite(Number(pf.militaryCap))
    ? Math.max(0, Math.trunc(Number(pf.militaryCap)))
    : Math.max(military, rawPopCap);

  return {
    population: {
      current: population,
      cap: rawPopCap,
      label: population + '/' + rawPopCap,
    },
    military: {
      current: military,
      cap: rawMilCap,
      idle: idleMilitary,
      label: military + '/' + rawMilCap,
    },
  };
}

/** Check whether a radar lens ID is active according to `activeLenses`. */
function isLensActive(lensId, index, activeLenses) {
  if (activeLenses == null) return index === 0;
  if (activeLenses instanceof Set) return activeLenses.has(lensId);
  if (Array.isArray(activeLenses)) return activeLenses.includes(lensId);
  if (typeof activeLenses === 'string') return activeLenses === lensId;
  if (typeof activeLenses === 'object') return Boolean(activeLenses[lensId]);
  return index === 0;
}

/** Determine whether a vehicle is considered idle for the radar counter. */
function isVehicleIdle(v) {
  if (!v || typeof v !== 'object') return false;
  if (v.state === 'depot' || v.state === 'stopped' || v.state === 'lost') return true;
  if (!Array.isArray(v.orders) || v.orders.length === 0) return true;
  return false;
}

/** Resolve station name safely from `state.stations`. */
function resolveStationName(state, stationId) {
  const stations = Array.isArray(state.stations) ? state.stations : [];
  const st = stations.find((s) => s && (s.id === stationId || String(s.id) === String(stationId)));
  if (st && typeof st.name === 'string' && st.name.trim()) return st.name;
  return 'Station #' + stationId;
}

/** Resolve depot name safely from `state.depots`. */
function resolveDepotName(state, depotId) {
  const depots = Array.isArray(state.depots) ? state.depots : [];
  const d = depots.find((x) => x && (x.id === depotId || String(x.id) === String(depotId)));
  if (d && typeof d.name === 'string' && d.name.trim()) return d.name;
  return 'Depot #' + depotId;
}

/** Build a readable label for a single vehicle order entry. */
function formatOrderStepLabel(state, order, index) {
  if (!order || typeof order !== 'object') return 'Stop ' + (index + 1);
  if (typeof order.label === 'string' && order.label.trim()) return order.label.trim();

  if (order.type === 'cond' || order.cond) {
    return 'Conditional Order';
  }
  if (order.type === 'depot' || order.nearestDepot || order.depotId != null) {
    const target = order.nearestDepot || order.depotId == null
      ? 'Nearest Depot'
      : resolveDepotName(state, order.depotId);
    return order.serviceOnly ? 'Service at ' + target : 'Depot: ' + target;
  }

  const base = order.stationId != null
    ? resolveStationName(state, order.stationId)
    : 'Stop ' + (index + 1);

  const flags = [];
  if (order.load === 'full' || order.full) flags.push('Full load');
  else if (order.load === 'fullAny') flags.push('Full load any');
  else if (order.load === 'none') flags.push('No load');

  if (order.unload === 'all') flags.push('Unload all');
  else if (order.unload === 'transfer') flags.push('Transfer');
  else if (order.unload === 'none') flags.push('No unload');

  return flags.length ? base + ' (' + flags.join(', ') + ')' : base;
}

/** Human-readable status subtitle for the selected vehicle. */
function formatVehicleSubtitle(state, v, steps, curIdx) {
  const orders = Array.isArray(v.orders) ? v.orders : [];
  const nextLabel = steps[curIdx] ? steps[curIdx].label : null;
  const st = v.state;

  if (st === 'depot') {
    if (!orders.length) return 'In Depot · No Orders';
    return nextLabel ? 'In Depot · Next: ' + nextLabel : 'In Depot';
  }
  if (st === 'running') {
    if (v.goingToDepot != null) return 'Heading to ' + resolveDepotName(state, v.goingToDepot);
    return nextLabel ? 'En route to ' + nextLabel : 'Running';
  }
  if (st === 'loading') {
    const at = v.atStationId != null ? resolveStationName(state, v.atStationId) : null;
    if (v.unloadPending) return at ? 'Unloading at ' + at : 'Unloading';
    return at ? 'Loading at ' + at : 'Loading';
  }
  if (st === 'stopped') return nextLabel ? 'Stopped · Next: ' + nextLabel : 'Stopped';
  if (st === 'broken') return 'Broken Down';
  if (st === 'lost') return nextLabel ? 'Lost · Cannot reach ' + nextLabel : 'Lost';
  if (st === 'condWait') return 'Waiting for Condition';
  return st ? String(st) : 'Idle';
}

/** Select the Vehicle/Vessel Orders dock view-model, or `null` when none selected. */
function selectOrders(state, game, opts, activeCompanyId) {
  let v = null;
  if (opts && opts.selectedVehicle && typeof opts.selectedVehicle === 'object') {
    v = opts.selectedVehicle;
  } else {
    const selId = opts?.selectedVehicleId ?? game?.selectedVehicleId ?? state.selectedVehicleId ?? null;
    if (selId != null && Array.isArray(state.vehicles)) {
      v = state.vehicles.find((item) => item && (item.id === selId || String(item.id) === String(selId))) || null;
    }
  }
  if (!v) return null;

  const rawOrders = Array.isArray(v.orders) ? v.orders : [];
  const curIdx = rawOrders.length > 0
    ? Math.max(0, Math.min(rawOrders.length - 1, Math.trunc(Number(v.orderIndex) || 0)))
    : 0;

  const steps = rawOrders.map((order, i) => ({
    index: i,
    label: formatOrderStepLabel(state, order, i),
    state: i < curIdx ? 'done' : (i === curIdx ? 'next' : 'scheduled'),
  }));

  const kindTitle = v.kind === 'train' ? 'Train'
    : v.kind === 'ship' ? 'Vessel'
      : v.kind === 'aircraft' ? 'Aircraft'
        : 'Vehicle';
  const title = (typeof v.name === 'string' && v.name.trim())
    ? v.name.trim()
    : kindTitle + ' #' + (v.id ?? 0);

  const speed = Math.max(0, Math.round((Number(v.speed) || 0) / (v.kind === 'aircraft' ? AIR_KMH_TO_TILES_PER_TICK : KMH_TO_TILES_PER_TICK)));
  const speedText = speed + ' km/h';

  const loadAmount = Math.max(
    0,
    Math.round(
      Number(
        v.load && typeof v.load === 'object'
          ? v.load.amount
          : (v.load ?? v.cargoAmount ?? 0)
      ) || 0
    )
  );
  const capacity = Math.max(0, Math.round(Number(v.capacity) || 0));
  const cargoRecord = v.cargoId ? CARGO_BY_ID[v.cargoId] : null;
  const cargoLabel = cargoRecord?.name || v.cargoName || v.cargoId || 'Cargo';
  const cargoPct = capacity > 0 ? Math.max(0, Math.min(100, Math.round((loadAmount / capacity) * 100))) : 0;
  const cargoText = capacity > 0
    ? loadAmount + '/' + capacity + ' ' + cargoLabel
    : loadAmount + ' ' + cargoLabel;

  const profitRaw = v.profitThisYear != null && Number.isFinite(Number(v.profitThisYear))
    ? Number(v.profitThisYear)
    : (v.profit != null && Number.isFinite(Number(v.profit))
      ? Number(v.profit)
      : (Number(v.profitLastYear) || 0));

  const owned = isOwnedByPlayer(v, activeCompanyId);
  const depots = Array.isArray(state.depots) ? state.depots : [];
  const depotExists = v.depotId != null && (depots.length === 0 || depots.some((d) => d && d.id === v.depotId));

  return {
    entityKind: 'vehicle',
    id: v.id ?? null,
    title,
    subtitle: formatVehicleSubtitle(state, v, steps, curIdx),
    speedText,
    cargoText,
    cargoPct,
    profitText: formatCurrency(profitRaw, true),
    steps,
    actions: {
      canViewRoute: rawOrders.length > 0,
      canModify: owned,
      canRefit: owned && v.state === 'depot',
      canDepot: owned && v.state !== 'depot' && v.goingToDepot == null,
      canDuplicate: owned && depotExists,
      canSell: owned && v.state === 'depot',
    },
  };
}

/** Resource key → readable name for cost/lock hints. */
function prettyResName(key) {
  const s = String(key || '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Readable tech name, e.g. `heavy_plow_stirrup` → `Heavy Plow Stirrup`. */
function prettyTechName(id) {
  return String(id || '')
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Mirrors the gates in `canStartBuildDef` (js/ui/windows/civ/civRtsHud.js:870-889):
 * era index, tech requirement (`techReq` ?? `requiresTech` ?? `requiredTech`)
 * and stockpile affordability. Returns { eraOk, techOk, affordable, shortfalls, ... }.
 */
function evaluateCivBuildingGates(def, spec, pf) {
  const pfEra = pf && pf.eraIndex != null && Number.isFinite(Number(pf.eraIndex))
    ? Number(pf.eraIndex)
    : null;
  const curEraIdx = pfEra ?? (Number(spec?.index) || 0);
  const reqEraIdx = Math.max(0, eraIndexForId(def.eraId));
  const eraOk = curEraIdx >= reqEraIdx;

  const reqTech = def.techReq ?? def.requiresTech ?? def.requiredTech ?? null;
  const factionTechs = pf && Array.isArray(pf.unlockedTechs) ? pf.unlockedTechs : null;
  const techOk = !reqTech || !!factionTechs?.includes(reqTech);

  const cost = def.cost && typeof def.cost === 'object' ? def.cost : null;
  const stock = pf && pf.stockpile && typeof pf.stockpile === 'object' ? pf.stockpile : {};
  const shortfalls = [];
  if (cost) {
    for (const [res, amt] of Object.entries(cost)) {
      const need = Number(amt) || 0;
      const have = Number(stock[res]) || 0;
      if (need > 0 && have < need) shortfalls.push({ res, need, have, missing: need - have });
    }
  }
  return {
    eraOk,
    reqEraIdx,
    eraName: ERA_BY_ID[normalizeEraId(def.eraId)]?.name ?? def.eraId ?? null,
    techOk,
    reqTech,
    affordable: shortfalls.length === 0,
    cost,
    shortfalls,
  };
}

/** Human-readable cost line, e.g. `Cost: 60 Wood, 25 Stone`. */
function formatCostLine(cost) {
  if (!cost) return 'Cost: free';
  const parts = Object.entries(cost)
    .filter(([, amt]) => (Number(amt) || 0) > 0)
    .map(([res, amt]) => Math.round(Number(amt)) + ' ' + prettyResName(res));
  return parts.length ? 'Cost: ' + parts.join(', ') : 'Cost: free';
}

/** Select the 12-slot (4x3) era build grid with unlocked, active, cost and tooltip fields. */
function selectBuildGrid(spec, state, game, opts, pf) {
  const activeBuildId = opts?.activeBuildId ?? game?.activeBuildId ?? state.activeBuildId ?? null;
  const activeTool = opts?.activeTool ?? game?.activeTool ?? state.activeTool ?? null;
  const activeCivBuildingId = opts?.activeCivBuildingId ?? game?.activeCivBuildingId ?? state.activeCivBuildingId ?? null;

  return spec.buildGrid.map((item) => {
    let unlocked = true;
    let gates = null;
    let lockHint = null;
    if (item.actionType === 'civBuilding') {
      const def = CIV_BUILDING_BY_ID[item.targetId];
      if (def) {
        gates = evaluateCivBuildingGates(def, spec, pf);
        unlocked = gates.eraOk && gates.techOk && gates.affordable;
        const hints = [];
        if (!gates.eraOk) hints.push('Requires ' + (gates.eraName || 'a later era'));
        if (!gates.techOk) hints.push('Requires tech: ' + prettyTechName(gates.reqTech));
        if (!gates.affordable) {
          hints.push('Short: ' + gates.shortfalls
            .map((s) => Math.ceil(s.missing) + ' ' + prettyResName(s.res))
            .join(', '));
        }
        lockHint = hints.length ? hints.join(' · ') : null;
      }
    }

    let active = false;
    if (activeBuildId != null && activeBuildId === item.id) {
      active = true;
    } else if (item.actionType === 'tool' && activeTool != null && activeTool === item.targetId) {
      active = true;
    } else if (item.actionType === 'civBuilding') {
      if (activeCivBuildingId != null && activeCivBuildingId === item.targetId) {
        active = true;
      } else if (activeTool === 'civBuilding:' + item.targetId) {
        active = true;
      }
    }

    const costLine = gates ? formatCostLine(gates.cost) : null;
    const tooltipParts = [item.label];
    if (costLine) tooltipParts.push(costLine);
    if (lockHint) tooltipParts.push(lockHint);
    if (active) tooltipParts.push('Placing: click again to cancel');
    else if (unlocked && item.actionType === 'civBuilding') tooltipParts.push('Click to place');

    return {
      id: item.id,
      label: item.label,
      icon: item.icon,
      actionType: item.actionType,
      targetId: item.targetId,
      unlocked,
      active,
      cancelable: active,
      cost: gates ? gates.cost : null,
      costText: costLine,
      lockHint,
      tooltip: tooltipParts.join('\n'),
    };
  });
}

/**
 * Build a complete, serializable HUD view-model snapshot from `game` (or `game.state`).
 * Pure & defensive: never mutates state and never throws on empty/partial/null inputs.
 *
 * @param {any} game Game instance (`{ state, ... }`) or raw state object
 * @param {{
 *   selectedVehicleId?: number|string|null,
 *   selectedVehicle?: object|null,
 *   activeLenses?: Set<string>|string[]|Record<string,boolean>|string|null,
 *   activeTool?: string|null,
 *   activeBuildId?: string|null,
 *   activeCivBuildingId?: string|null,
 *   resourceRates?: Record<string, number>|null
 * }} [opts]
 */
export function selectHudSnapshot(game, opts = {}) {
  const safeOpts = opts && typeof opts === 'object' ? opts : {};
  const state = unwrapState(game);
  const spec = getEraSpecForState(state);
  const pf = selectPlayerFaction(state);
  const company = selectActiveCompany(state);
  const activeCompanyId = state.activeCompanyId ?? company?.id ?? null;

  const allVehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  const playerVehicles = allVehicles.filter((v) => v && isOwnedByPlayer(v, activeCompanyId));

  const fleetActive = playerVehicles.length;
  const fleetCap = selectFleetCap(state, company, spec.index);
  const incomeValue = selectIncomeValue(state, company, playerVehicles);
  const { population, military } = selectPopAndMilitary(state, pf);

  const activeLenses = safeOpts.activeLenses !== undefined ? safeOpts.activeLenses : state.activeLenses;
  const lenses = spec.radarLenses.map((lens, idx) => ({
    id: lens.id,
    label: lens.label,
    icon: lens.icon,
    routeKind: lens.routeKind,
    color: lens.color,
    active: isLensActive(lens.id, idx, activeLenses),
  }));

  let idleVehicles = 0;
  for (let i = 0; i < playerVehicles.length; i++) {
    if (isVehicleIdle(playerVehicles[i])) idleVehicles++;
  }

  return {
    era: {
      index: spec.index,
      id: spec.id,
      roman: spec.roman,
      name: spec.name,
      subtitle: spec.subtitle,
      hudTheme: spec.hudTheme,
    },
    topBar: {
      resources: selectResources(spec, state, pf, company, incomeValue, safeOpts),
      fleet: {
        active: fleetActive,
        cap: fleetCap,
        label: fleetActive + '/' + fleetCap,
      },
      income: {
        value: incomeValue,
        formatted: formatCurrency(incomeValue, true),
      },
      population,
      military,
      clock: formatGameClock(state.tick),
    },
    radar: {
      lenses,
      idleVehicles,
    },
    orders: selectOrders(state, game, safeOpts, activeCompanyId),
    buildGrid: selectBuildGrid(spec, state, game, safeOpts, pf),
  };
}
