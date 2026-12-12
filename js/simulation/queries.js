/**
 * Read-only queries used by the UI: tile descriptions, nearby stations, model lists.
 */
import { CARGO_BY_ID } from '../config/cargos.js';
import { modelAvailable } from './vehicles.js';
import { ALL_VEHICLE_MODELS, ALL_VEHICLES } from '../config/vehicles.js';
import { isVehicleUnlockedInHistory10k } from '../config/historicalVehicles.js';
import { describeBits } from './network.js';
import { findDepot, findIndustry, findStation, findTown } from './state.js';
import { tileAcceptance, waitingAmount } from './stations.js';
import { vehiclePrice, runningCost } from './prices.js';
import { purchasable } from './vehicles.js';
import { getSetting } from './settings.js';
import { isTechDrivenAges, isVehicleUnlocked } from './techTree.js';
import { industryType } from './industries.js';
import { RAIL_TYPES } from '../config/railTypes.js';
import { styleById } from '../config/stationTypes.js';
import { airportType, airportTypeId } from './airportTypes.js';
import { clearingCost } from './trackRules.js';
import { authorityTown, ratingTitle, townRating } from './townAuthority.js';
import { companyById } from './owner.js';
import { formatMoney } from './currency.js';
import { bridgeType as bridgeTypeOf } from '../config/bridges.js';
import { nearestTown } from './state.js';
import { formatDate } from './date.js';
import { NATION_BUILDING_BY_ID } from './nationConstruction.js';
import { DEPOSIT_BY_ID } from './deposits.js';
import * as pathSignals from './pathSignals.js';

const KIND_ALIASES = { train: ['engine'], engine: ['engine'], wagon: ['wagon'], road: ['bus', 'truck', 'tram'], bus: ['bus'], truck: ['truck'], aircraft: ['aircraft'], air: ['aircraft'], ship: ['ship'] };

/**
 * Vehicle models available at the current date.
 * @param {object} state
 * @param {string} kind 'engine'|'train'|'wagon'|'road'|'bus'|'truck'
 * @returns {any[]} model copies with inflated `cost` and `running`
 */
export function listModels(state, kind, ownerId = null) {
  const kinds = KIND_ALIASES[kind] || [kind];
  const techDriven = isTechDrivenAges(state);
  const neverExpire = techDriven ? true : getSetting(state, 'neverExpireVehicles');
  // copies carrying the inflation-adjusted price / yearly running cost (what buying now would charge)
  // Nation Mode: availability comes from Nation research (isVehicleUnlocked), not the calendar year
  const nation = !!(state.nation && state.nation.enabled);
  // Singularity campaign: the historical era decides (carts first), not the calendar year; the catalogue includes the
  // extra historical vehicles (heavy ox wagon, stagecoach).
  if (state.history10k && state.history10k.enabled) {
    return ALL_VEHICLES.filter((m) => kinds.includes(m.kind) && isVehicleUnlockedInHistory10k(state, m) && modelAvailable(state, m, ownerId))
      .map((m) => ({ ...m, cost: vehiclePrice(state, m), running: runningCost(state, m.running) }));
  }
  return ALL_VEHICLE_MODELS.filter((m) => kinds.includes(m.kind)
    && (nation ? isVehicleUnlocked(state, m, undefined, ownerId ?? undefined) : (techDriven || purchasable(m, state.date.year, neverExpire)))
    && modelAvailable(state, m, ownerId))
    .map((m) => ({ ...m, cost: vehiclePrice(state, m), running: runningCost(state, m.running) }));
}

/**
 * Stations with any tile within Chebyshev `radius` of (x,y).
 */
export function stationsNear(state, x, y, radius) {
  return state.stations.filter((st) => st.tiles.some((t) => Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) <= radius));
}

/** Display labels for rail signal kinds and pass directions. */
const SIGNAL_KIND_NAME = {
  block: 'Block (two-way)',
  oneway: 'One-way block',
  path: 'Path',
  entry: 'Entry pre-signal',
  exit: 'Exit pre-signal',
  combo: 'Combo pre-signal',
};
const SIGNAL_DIR_NAME = { 0: 'two-way', 1: 'N', 2: 'E', 4: 'S', 8: 'W' };

/** Names for avenue classes (tile.avenue). */
const AVENUE_NAME = { 1: 'motorway', 2: 'primary', 3: 'secondary' };
const cargoName = (id) => (CARGO_BY_ID[id] ? CARGO_BY_ID[id].name : id);

/** Display name of an owner value (OTTD GetTileOwner name): 'company' = player, 'rival' = rivalId, 'town' = local authority. */
function ownerName(state, owner, rivalId, x, y) {
  if (owner === 'company') return state.company.name;
  if (owner === 'rival') { const r = companyById(state, rivalId); return r ? r.name : 'Rival company'; }
  if (owner === 'town') {
    const t = authorityTown(state, x, y) || nearestTown(state, x, y);
    return t ? `Town ${t.name}` : 'Town';
  }
  return 'None';
}

/** Track-type name of a tile's rail (config/railTypes.js; absent trk = plain rail). */
function trackName(tile) {
  const rt = RAIL_TYPES[tile.trk || 0];
  return rt ? rt.name : 'Rail';
}

/**
 * Describe a tile for the Query tool (UI only, read-only; cheap: runs on click).
 * Rows follow OpenTTD's Land Area Information (misc_gui.cpp LandInfoWindow) and the
 * per-tile GetTileDesc_* functions: owner, road/rail owner, track type, tram, station
 * class, airport/dock, clear cost, local authority, height and acceptance.
 * @returns {{tile:object, town?:object, industry?:object, station?:object, depot?:object, lines:string[]}}
 */
/** Hit-test `state.nationBuildings` and `state.nationConstructionSites` across `[fw, fh]`. */
function findNationStructureAt(state, x, y) {
  const matchIn = (list, kind) => {
    if (!Array.isArray(list)) return null;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || !Number.isInteger(item.x) || !Number.isInteger(item.y)) continue;
      const def = item.buildingId ? (NATION_BUILDING_BY_ID[item.buildingId] || null) : null;
      const fp = Array.isArray(item.footprint) && item.footprint.length >= 2
        ? item.footprint
        : (def && Array.isArray(def.footprint) ? def.footprint : [1, 1]);
      const fw = Math.max(1, fp[0] | 0);
      const fh = Math.max(1, fp[1] | 0);
      if (x >= item.x && x < item.x + fw && y >= item.y && y < item.y + fh) {
        return { item, def, kind };
      }
    }
    return null;
  };
  return matchIn(state.nationBuildings, 'nation') || matchIn(state.nationConstructionSites, 'nation_site');
}

export function tileInfo(state, x, y, clear = null) {
  const tile = state.map.tiles[y * state.map.width + x];
  const out = { tile, lines: [] };
  const L = out.lines;
  L.push(`Tile ${x}, ${y} — ${tile.terrain}, height ${tile.height}`);
  const b = tile.building;
  if (b && b.type === 'house') {
    out.town = findTown(state, b.townId);
    L.push(`House (level ${b.level}) in ${out.town ? out.town.name : 'town'}`);
  } else if (b && b.type === 'industry') {
    out.industry = findIndustry(state, b.industryId);
    if (out.industry) {
      const type = industryType(out.industry);
      L.push(`${out.industry.name} (${type.name})`);
      const prod = Object.entries(out.industry.producedLastMonth || {}).map(([c, n]) => `${n} ${cargoName(c)}`);
      if (prod.length) L.push(`Produced last month: ${prod.join(', ')}`);
      if (type.accepts && type.accepts.length) L.push(`Accepts: ${type.accepts.map(cargoName).join(', ')}`);
    }
  } else if (b && b.type === 'station') {
    out.station = findStation(state, b.stationId);
    if (out.station) {
      L.push(`${out.station.name} (${stationClass(b)})`);
      const so = out.station.ownerId != null ? ownerName(state, 'rival', out.station.ownerId, x, y) : state.company.name;
      L.push(`Station owner: ${so}`);
      if (out.station.builtDate) L.push(`Built: ${formatDate(out.station.builtDate)}`);
      for (const c of Object.keys(out.station.cargo || {})) {
        const n = waitingAmount(out.station, c);
        if (n > 0) L.push(`Waiting: ${n} ${cargoName(c)} (rating ${out.station.rating[c] ?? '-'}%)`);
      }
    }
  } else if (b && b.type === 'depot') {
    out.depot = findDepot(state, b.depotId);
    L.push(`${b.kind === 'rail' ? 'Rail' : 'Road'} depot`);
    if (out.depot && out.depot.builtDate) L.push(`Built: ${formatDate(out.depot.builtDate)}`);
  }
  const nationHit = findNationStructureAt(state, x, y);
  if (nationHit) {
    const { item, def, kind } = nationHit;
    out.nationStructure = { id: item.id, kind, buildingId: item.buildingId };
    const name = def ? def.name : item.buildingId;
    const era = item.eraId || (def && def.eraId) || 'stone';
    if (kind === 'nation_site') {
      L.push(`${name} — Construction Site (Era: ${era})`);
      const pct = Math.round((Number(item.progress) || 0) * 100);
      L.push(`Progress: ${pct}% (${item.status || 'awaiting_materials'})`);
      if (item.required && typeof item.required === 'object') {
        const mats = Object.entries(item.required)
          .map(([k, req]) => `${k}: ${item.delivered && item.delivered[k] != null ? item.delivered[k] : 0}/${req}`);
        if (mats.length) L.push(`Delivered: ${mats.join(', ')}`);
      }
    } else {
      L.push(`${name} (Era: ${era})`);
      if (def && def.workers > 0) {
        const staffRec = state.nationPop && state.nationPop.staffingByBuildingId
          ? state.nationPop.staffingByBuildingId[item.id]
          : null;
        if (staffRec) {
          L.push(`Staffing: ${staffRec.assignedWorkers}/${staffRec.requiredWorkers} (${Math.round((staffRec.staffingRatio || 0) * 100)}%, ${staffRec.educationTier || def.educationTier})`);
        } else {
          L.push(`Staffing: 0/${def.workers} (${def.educationTier})`);
        }
      } else if (def && def.residents > 0) {
        L.push(`Housing: ${def.residents} residents`);
      }
      if (def && typeof def.powerMW === 'number' && def.powerMW !== 0) {
        L.push(def.powerMW > 0 ? `Power: +${def.powerMW} MW` : `Power: ${def.powerMW} MW`);
      }
      const inEntries = def && def.consumes ? Object.entries(def.consumes).filter(([, v]) => v > 0) : [];
      const outEntries = def && def.produces ? Object.entries(def.produces).filter(([, v]) => v > 0) : [];
      if (outEntries.length) {
        const inStr = inEntries.length ? inEntries.map(([k, v]) => `${v} ${k}`).join(', ') : 'none';
        const outStr = outEntries.map(([k, v]) => `${v} ${k}`).join(', ');
        L.push(`Recipe: ${inStr} -> ${outStr}/day`);
      } else if (inEntries.length) {
        const inStr = inEntries.map(([k, v]) => `${v} ${k}`).join(', ');
        L.push(`Consumes: ${inStr}/day`);
      }
      if (def && def.waterSupply > 0) {
        L.push(`Water: +${def.waterSupply} capacity`);
      }
      if (def && def.sewageCapacity > 0) {
        L.push(`Sewage: +${def.sewageCapacity} capacity`);
      }
      if (def && def.heatingCapacity > 0) {
        L.push(`Heating: +${def.heatingCapacity} capacity`);
      }
      if (def && def.healthCapacity > 0) {
        L.push(`Health: +${def.healthCapacity} capacity`);
      }
      if (def && def.fireCoverage > 0) {
        L.push(`Fire coverage: ${def.fireCoverage} citizens`);
      }
      if (def && def.marketCoverage > 0) {
        L.push(`Market coverage: ${def.marketCoverage} citizens`);
      }
      if (def && (def.convoyBonus > 0 || def.capacityBonus > 0)) {
        L.push(`Logistics: +${def.convoyBonus || 0} convoys, +${Math.round((def.capacityBonus || 0) * 100)}% capacity`);
      }
      if (def && def.storageBonus > 0) {
        L.push(`Storage cap: +${def.storageBonus} units`);
      }
      if (def && def.fuelSupply > 0) {
        L.push(`Fuel Depot: ${def.fuelSupply} supply (+${Math.round((def.convoySpeedBonus || 0) * 100)}% convoy speed)`);
      }
      if (def && def.customsActive) {
        L.push(`Customs: auto-export surplus (up to ${formatMoney(def.tradeValuePerDay || 0)}/day)`);
      }
      if (def && def.researchPerDay > 0) {
        const effRp = typeof item.effectiveResearchPerDay === 'number' ? item.effectiveResearchPerDay : def.researchPerDay;
        L.push(`Research: ${effRp}/${def.researchPerDay} RP/day`);
      }
    }
  }
  if (tile.deposit && tile.deposit.type) {
    const depSpec = DEPOSIT_BY_ID[tile.deposit.type];
    const depName = depSpec ? depSpec.name : tile.deposit.type;
    const rawRich = tile.deposit.richness;
    const richPct = typeof rawRich === 'number' && Number.isFinite(rawRich)
      ? Math.round(rawRich > 1 ? rawRich : rawRich * 100)
      : 100;
    out.deposit = tile.deposit;
    L.push(`Deposit: ${depName} (${richPct}% richness)`);
  }
  // typed player bridge (config/bridges.js): default bridges (no bridgeType) show nothing extra
  if (tile.bridgeType !== undefined) {
    const bt = bridgeTypeOf(tile.bridgeType);
    if (bt) L.push(`Bridge: ${bt.name}, max speed ${bt.speed} km/h`);
  }
  if (tile.avenue && tile.road) L.push(`Avenue (${AVENUE_NAME[tile.avenue] || 'road'})`);
  // owners: one tile.owner serves road and rail; OTTD prints them separately only when they differ
  const own = tile.owner ?? null;
  const oname = own ? ownerName(state, own, tile.rivalId, x, y) : null;
  if (tile.rail) {
    L.push(`Rail: ${describeBits(tile.rail)} — ${trackName(tile)}${tile.elec ? ', electrified' : ''}`);
    L.push(`Rail owner: ${oname || 'None'}`);
  }
  if (tile.signal) {
    const sigKind = typeof tile.signal === 'object' ? (tile.signal.type || 'block') : 'block';
    const sigDir = typeof tile.signal === 'object' ? (tile.signal.dir || 0) : 0;
    const dirLabel = SIGNAL_DIR_NAME[sigDir] || 'two-way';
    const key = y * state.map.width + x;
    const aspect = typeof pathSignals.signalAspect === 'function'
      ? pathSignals.signalAspect(state, x, y)
      : (state.resv && state.resv[key] !== undefined ? 'red' : 'green');
    const resvId = state.resv && state.resv[key] !== undefined ? state.resv[key] : null;
    let resvOwner = null;
    if (resvId != null) {
      const veh = Array.isArray(state.vehicles) ? state.vehicles.find((v) => v.id === resvId) : null;
      if (veh) resvOwner = { id: veh.id, name: veh.name || `Vehicle #${veh.id}` };
      else if (!Array.isArray(state.vehicles)) resvOwner = { id: resvId, name: `Vehicle #${resvId}` };
    }
    out.signal = {
      kind: sigKind,
      dir: sigDir,
      direction: dirLabel,
      aspect,
      reservedBy: resvOwner ? resvOwner.id : null,
      reservedByName: resvOwner ? resvOwner.name : null,
    };
    L.push(`Signal: ${SIGNAL_KIND_NAME[sigKind] || sigKind} (${dirLabel}) — ${aspect}`);
    if (resvOwner) L.push(`Reserved by: ${resvOwner.name}`);
  }
  if (tile.road) {
    L.push(`Road: ${describeBits(tile.road)}${own === 'town' ? ' (town)' : ''}`);
    L.push(`Road owner: ${oname || 'None'}`);
  }
  if (tile.tram) L.push(`Tram track: ${describeBits(tile.tram)}`);
  if (state && state.factoryConduits && Array.isArray(state.factoryConduits.links) && state.factoryConduits.links.length > 0) {
    const matchedConduits = state.factoryConduits.links.filter(
      (l) => l && Array.isArray(l.tiles) && l.tiles.some((pt) => pt && pt.x === x && pt.y === y),
    );
    if (matchedConduits.length > 0) {
      out.factoryConduits = matchedConduits;
      for (const l of matchedConduits) {
        const kindLabel = l.kind === 'pipeline' ? 'Pipeline' : 'Conveyor';
        const resLabel = l.lastResId || 'idle';
        L.push(`Factory conduit (${kindLabel}): ${resLabel} (${Math.round(l.lastMoved || 0)}/${l.throughput || 0})`);
      }
    }
  }
  if (state && state.utilityLinks && Array.isArray(state.utilityLinks.links) && state.utilityLinks.links.length > 0) {
    const matchedUtilityLinks = state.utilityLinks.links.filter(
      (l) => l && Array.isArray(l.tiles) && l.tiles.some((pt) => pt && pt.x === x && pt.y === y),
    );
    if (matchedUtilityLinks.length > 0) {
      out.utilityLinks = matchedUtilityLinks;
      for (const l of matchedUtilityLinks) {
        const kindLabel = String(l.kind || 'utility').replace(/_/g, ' ');
        L.push(`Utility corridor: ${kindLabel}`);
      }
    }
  }
  if (oname && !tile.rail && !tile.road) L.push(`Owner: ${oname}`);
  if (clear && (tile.building || tile.rail || tile.road || tile.tram)) {
    // structures: the bulldozer's own dry-run cost (OTTD LandInfoWindow "Cost to clear", N/A when it cannot)
    L.push(!clear.ok ? 'Clear cost: N/A' : clear.cost > 0 ? `Clear cost: ${formatMoney(clear.cost)}` : 'Clear cost: free');
  } else {
    const cc = clearingCost(tile);
    L.push(cc > 0 ? `Clear cost: ${formatMoney(cc)} (${tile.terrain})` : `Clear cost: free (${tile.terrain})`);
  }
  const auth = authorityTown(state, x, y);
  if (auth) L.push(`Local authority: ${auth.name} (rating ${ratingTitle(townRating(auth))})`);
  else { const nt = nearestTown(state, x, y); if (nt) L.push(`Nearest town: ${nt.name}`); }
  const acc = Object.entries(tileAcceptance(state, x, y)).filter(([, v]) => v > 0);
  if (acc.length) L.push(`Acceptance: ${acc.map(([c, v]) => `${cargoName(c)} ${v}/8`).join(', ')}`);
  return out;
}

/** Station class line (OTTD station GetTileDesc): rail platform style, bus/truck stop style, airport type, dock. */
function stationClass(b) {
  if (b.kind === 'airport') return `${airportType(airportTypeId(b)).name}`;
  if (b.kind === 'dock') return 'Dock';
  if (b.kind === 'rail') return `${styleById('rail', b.style).name}`;
  if (b.kind === 'bus' || b.kind === 'truck') return `${styleById(b.kind, b.style).name}`;
  return `${b.kind} stop`;
}
