/**
 * City Building Inspector window: displays placed city building details including
 * footprint, category, construction stage & progress bar, residents/jobs, supply-chain
 * recipe inputs/outputs, active shortage alerts, local noise/pollution, service coverage,
 * and a Demolish Building action.
 */
import { el, setText, button, bar, setBar } from '../../core/dom.js';
import { kvGrid, heading } from '../common.js';
import { BUILDING_STAGES } from '../../../simulation/city/cityBuildings.js';
import { getBuildingInspection } from '../../../simulation/city/cityServices.js';
import { SUPPLY_RESOURCE_BY_ID, ALL_SUPPLY_RESOURCES } from '../../../config/industry/supplyChain.js';
import { workforceEnabled, hasPoweredAutomationHubNear } from '../../../simulation/industry/workforce.js';
import { physicalResourcesEnabled, STORAGE_CAP } from '../../../simulation/industry/supplyChain.js';
import { powerStatus } from '../../../simulation/city/utilities/powerGrid.js';
import { waterStatus } from '../../../simulation/city/utilities/waterNetwork.js';
import { publicServicesEnabled, serviceStatus } from '../../../simulation/city/publicServices.js';
import { LOGISTICS_BUILDING_BY_ID, DIST_RADIUS } from '../../../config/industry/supplyBuildings.js';
import { CITY_BUILDING_BY_ID } from '../../../config/city/cityBuildings.js';
import { fuelEnabled } from '../../../simulation/transport/vehicles/fuel.js';
import { getSetting } from '../../../simulation/core/settings.js';
import {
  materialConstructionEnabled,
  siteImportCost,
  buyImportsForSite,
} from '../../../simulation/city/constructionSites.js';
import { setOfficeSourceConfig } from '../../../simulation/city/constructionManager.js';
import { activeTripsForOffice } from '../../../simulation/transport/routing/dispatchTrips.js';
import {
  RAIL_CONSTRUCTION_MAX_UNITS,
  RAIL_CONSTRUCTION_VEHICLES,
} from '../../../config/city/railConstructionBuildings.js';
import { assignTracklayerToOffice } from '../../../simulation/transport/rail/railConstruction.js';
import { removeFactoryConduit } from '../../../simulation/industry/factoryConduits.js';

function titleCase(str) {
  return String(str || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatResourceList(map) {
  if (!map || typeof map !== 'object') return 'None';
  const keys = Object.keys(map);
  if (keys.length === 0) return 'None';
  return keys.map((id) => {
    const spec = SUPPLY_RESOURCE_BY_ID[id];
    const label = (spec && spec.name) || titleCase(id);
    const unit = spec && spec.unit ? spec.unit : '';
    return `${label} ×${map[id]}${unit}`;
  }).join(', ');
}

function formatStage(stage) {
  const name = BUILDING_STAGES[stage] || 'complete';
  return titleCase(name);
}

export const STALL_REASON_LABELS = {
  out_of_materials: 'Out of materials',
  out_of_workers_or_machinery: 'Waiting for workers/machinery',
  out_of_workers: 'Out of workers',
  out_of_machinery: 'Out of machinery',
  no_construction_office_in_range: 'No construction office in range',
  no_rail_connection_to_rco: 'No rail connection to Rail Construction Office',
  no_tracklayer_available: 'No tracklayer available (assign EDK-300 at RCO)',
  no_catenary_car_available: 'No catenary car available (assign Catenary Car at RCO)',
  waiting_labor: 'Waiting for construction labor',
};

const SHORTAGE_REASON_LABELS = {
  'no power': 'No power',
  'no water': 'No water',
  'no workers': 'No workers',
  'skilled workers': 'Needs skilled workers',
  'storage full': 'Output storage full — ship goods to resume production',
};

export function formatStallReason(reason) {
  if (!reason) return '';
  return STALL_REASON_LABELS[reason] || titleCase(reason);
}

/**
 * Compute heating inspector display state for a building record.
 * Shows year-round for `heat_exchanger` and `heating_plant`; prefers `state.heatingNetwork.byBuilding[rec.id]`
 * for residential buildings when present.
 * @param {object} state
 * @param {object|null} rec
 * @returns {{show:boolean, text:string, overloaded:boolean}}
 */
export function formatHeatingInspectorStatus(state, rec) {
  const hn = state && state.heatingNetwork && typeof state.heatingNetwork === 'object' ? state.heatingNetwork : null;
  const physicalCorridors = state && state.settings && state.settings.physicalUtilityCorridors === true;
  const bId = rec ? rec.buildingId : null;
  const recId = rec ? rec.id : null;

  if (bId === 'heat_exchanger' || bId === 'heating_plant') {
    const networks = hn && Array.isArray(hn.networks) ? hn.networks : [];
    const net = recId != null
      ? networks.find((n) => n && Array.isArray(n.nodes) && n.nodes.includes(recId)) || null
      : null;

    if (bId === 'heat_exchanger') {
      const spec = CITY_BUILDING_BY_ID.heat_exchanger || null;
      const cap = (spec && typeof spec.heatingCapacity === 'number' && spec.heatingCapacity > 0)
        ? spec.heatingCapacity
        : 800;
      const rawLoad = hn && hn.exchangerLoad && recId != null && typeof hn.exchangerLoad[recId] === 'number'
        ? hn.exchangerLoad[recId]
        : 0;
      const pct = Math.round(rawLoad * 100);
      const assigned = Math.round(rawLoad * cap);
      const overloaded = rawLoad > 1.0001 || pct > 100;
      let netText;
      if (net && net.supply > 0) {
        netText = `Connected — ${Math.round(net.supply)}/${Math.round(net.demand)} pop`;
      } else {
        netText = physicalCorridors ? 'No plant connected (Requires heating pipe)' : 'No plant connected';
      }
      const overloadTag = overloaded ? ' (OVERLOAD)' : '';
      return {
        show: true,
        text: `Load ${pct}%${overloadTag} · ${assigned} / ${cap} pop · ${netText}`,
        overloaded,
      };
    }

    // heating_plant
    let netText;
    if (net && net.supply > 0) {
      netText = `Connected — ${Math.round(net.supply)}/${Math.round(net.demand)} pop`;
    } else if (net) {
      netText = `Connected — 0/${Math.round(net.demand)} pop (idle)`;
    } else {
      netText = physicalCorridors ? 'Requires heating pipe' : 'No plant connected';
    }
    return { show: true, text: netText, overloaded: false };
  }

  const byBuilding = hn && hn.byBuilding && typeof hn.byBuilding === 'object' ? hn.byBuilding : null;
  const hasPerBuilding = !!(byBuilding && recId != null && typeof byBuilding[recId] === 'number' && Number.isFinite(byBuilding[recId]));
  const isWinter = !!(state && state.citizenNeeds && state.citizenNeeds.winter);
  if (!hasPerBuilding && !isWinter) {
    return { show: false, text: '', overloaded: false };
  }
  if (hasPerBuilding) {
    const ratio = Math.max(0, Math.min(1, byBuilding[recId]));
    const pct = Math.round(ratio * 100);
    return {
      show: true,
      text: isWinter ? `Winter thermal ${pct}%` : `District heating ${pct}%`,
      overloaded: false,
    };
  }
  const rawHeat = state.citizenNeeds.heatingRatio;
  const heatRatio = typeof rawHeat === 'number' && Number.isFinite(rawHeat)
    ? Math.max(0, Math.min(1, rawHeat))
    : 1;
  const heatPct = Math.round(heatRatio * 100);
  return { show: true, text: `Winter thermal ${heatPct}%`, overloaded: false };
}

/**
 * Return formatted incoming/outgoing factory conduit links for a completed building.
 * @param {object} state
 * @param {object|null} rec
 * @returns {Array<{link:object, direction:'out'|'in', kind:string, peerId:any, peerName:string, lastResId:string|null, lastMoved:number, throughput:number}>}
 */
export function getBuildingConduitLinks(state, rec) {
  if (!state || !rec || rec.id == null || rec.stage !== 3) return [];
  const links = state.factoryConduits && Array.isArray(state.factoryConduits.links)
    ? state.factoryConduits.links
    : [];
  if (links.length === 0) return [];
  const allBuildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const out = [];
  for (let i = 0; i < links.length; i++) {
    const l = links[i];
    if (!l || (l.fromId !== rec.id && l.toId !== rec.id)) continue;
    const isOut = l.fromId === rec.id;
    const peerId = isOut ? l.toId : l.fromId;
    const peerRec = allBuildings.find((b) => b && b.id === peerId) || null;
    const peerSpec = peerRec
      ? (CITY_BUILDING_BY_ID[peerRec.buildingId] || LOGISTICS_BUILDING_BY_ID[peerRec.buildingId] || null)
      : null;
    const peerName = (peerSpec && peerSpec.name)
      || (peerRec && peerRec.buildingId ? titleCase(peerRec.buildingId) : `Building #${peerId}`);
    out.push({
      link: l,
      direction: isOut ? 'out' : 'in',
      kind: l.kind || 'conveyor',
      peerId,
      peerName,
      lastResId: l.lastResId || null,
      lastMoved: Math.round(l.lastMoved || 0),
      throughput: l.throughput || 0,
    });
  }
  return out;
}

function formatShortageReason(reason) {
  if (!reason) return '';
  const key = String(reason).trim().toLowerCase();
  return SHORTAGE_REASON_LABELS[key] || titleCase(reason);
}

function findShortageReason(state, info) {
  if (info && info.shortage && typeof info.shortage.reason === 'string' && info.shortage.reason.trim()) {
    return info.shortage.reason.trim();
  }
  const list = state && state.supplyChain && Array.isArray(state.supplyChain.shortages)
    ? state.supplyChain.shortages
    : [];
  const id = info ? info.id : null;
  const buildingId = info ? info.buildingId : null;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s || typeof s.reason !== 'string' || !s.reason.trim()) continue;
    const matchById = id != null && s.id != null && s.id === id;
    const matchByKind = (id == null || s.id == null) && s.buildingId === buildingId;
    if (matchById || matchByKind) return s.reason.trim();
  }
  return null;
}

function findSiteStallReason(state, rec, info) {
  if (rec && rec.site && typeof rec.site.stallReason === 'string' && rec.site.stallReason.trim()) {
    return rec.site.stallReason.trim();
  }
  const sites = state && state.construction && Array.isArray(state.construction.sites)
    ? state.construction.sites
    : [];
  const id = info ? info.id : null;
  if (id == null) return null;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || typeof s.stallReason !== 'string' || !s.stallReason.trim()) continue;
    if (s.buildingId === id || s.id === id) return s.stallReason.trim();
  }
  return null;
}

/**
 * Open a draggable City Building Inspector window for tile `(x, y)`.
 *
 * @param {import('../../core/app.js').App} app
 * @param {number} x
 * @param {number} y
 */
export function openCityBuildingInspector(app, x, y) {
  const initial = app && app.game && app.game.state
    ? getBuildingInspection(app.game.state, x, y)
    : null;
  const initialTitle = initial ? `Building: ${initial.name}` : 'Building Inspector';

  return app.wm.open('cityBuildingInspector', {
    title: initialTitle,
    width: 380,
    build(body) {
      const empty = el('div.empty', { text: 'No city building at this tile' });
      const content = el('div');

      const headerTitle = el('div.bldg-title', {
        style: { fontWeight: '600', fontSize: '14px', marginBottom: '6px' },
      });

      const kv = kvGrid(content, [
        'Footprint',
        'Category',
        'Origin',
        'Residents / Jobs',
        'Local Noise',
        'Local Pollution',
      ]);
      // Workers row: shown only with the workforce setting on and for buildings that have jobs (see refresh)
      const workersValue = el('span.kv-value.mono');
      const workersRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Workers' }), workersValue);
      content.appendChild(workersRow);
      // Automation row: shown when covered by a powered automation_hub or for automation_hub itself
      const automationValue = el('span.kv-value.mono');
      const automationRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Automation' }), automationValue);
      content.appendChild(automationRow);
      // Storage row: shown only with the physical-resources setting on and for buildings that have a recipe (see refresh)
      const storageValue = el('span.kv-value.mono');
      const storageRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Storage' }), storageValue);
      content.appendChild(storageRow);
      // Power row (powerGrid): plants show generation, consumers show their grid ratio (see refresh)
      const powerValue = el('span.kv-value.mono');
      const powerRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Power' }), powerValue);
      content.appendChild(powerRow);
      // Water row (waterNetwork): pumps show their rating, towers their stored water, plants their
      // cleaning rating, consumers their network ratio (see refresh)
      const waterValue = el('span.kv-value.mono');
      const waterRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Water' }), waterValue);
      content.appendChild(waterRow);
      // Materials row (material construction): delivered / required per site resource (see refresh)
      const materialsValue = el('span.kv-value.mono');
      const materialsRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Materials' }), materialsValue);
      content.appendChild(materialsRow);
      // Fire damage row (publicServices): a building burnt by an uncovered fire runs at half output
      // (DAMAGED_OUTPUT_RATIO) until a fire station covers it again and the owner pays the repair.
      const damageValue = el('span.kv-value.mono');
      const damageRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Fire damage' }), damageValue);
      content.appendChild(damageRow);
      // Republic diagnostics rows (hidden in Classic Mode / when inactive)
      const wasteValue = el('span.kv-value.mono');
      const wasteRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Waste' }), wasteValue);
      content.appendChild(wasteRow);
      const heatingValue = el('span.kv-value.mono');
      const heatingRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Heating' }), heatingValue);
      content.appendChild(heatingRow);
      const depositValue = el('span.kv-value.mono');
      const depositRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Deposit' }), depositValue);
      content.appendChild(depositRow);
      const customsBlocValue = el('span.kv-value.mono');
      const customsBlocRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Customs' }), customsBlocValue);
      content.appendChild(customsBlocRow);
      // Technical Services Office active fleet breakdown (Republic Mode)
      const techFleetValue = el('span.kv-value.mono');
      const techFleetRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Technical Fleet' }), techFleetValue);
      content.appendChild(techFleetRow);
      // Construction Office logistics section (materialStock, active dispatch trips, auto-source/customs status)
      const coSection = el('div.co-inspector-section', {
        style: {
          display: 'none',
          marginTop: '8px',
          padding: '6px 8px',
          borderRadius: '4px',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          background: 'rgba(15, 23, 42, 0.35)',
        },
      });
      const coKv = kvGrid(coSection, ['Material Stock', 'Auto-Source', 'Active Trips']);
      coSection.insertBefore(heading('Construction Office'), coSection.firstChild);
      const coTripsDetail = el('div.small.mono', { style: { marginTop: '4px', opacity: '0.9' } });
      const coAutoToggleBtn = button('Toggle Auto-Fetch', () => {
        const g = app && app.game;
        if (!g || !g.state || !currentCoOffice) return;
        const cur = currentCoOffice.sourceConfig && currentCoOffice.sourceConfig.autoSource !== false;
        const res = setOfficeSourceConfig(g.state, currentCoOffice.id, { autoSource: !cur });
        if (res && res.ok) {
          setText(statusLine, !cur ? 'CO auto-fetch enabled' : 'CO auto-fetch disabled');
          refresh();
        }
      }, 'sm');
      const coCustomsToggleBtn = button('Toggle Customs', () => {
        const g = app && app.game;
        if (!g || !g.state || !currentCoOffice) return;
        const cur = currentCoOffice.sourceConfig && currentCoOffice.sourceConfig.allowCustomsImport !== false;
        const res = setOfficeSourceConfig(g.state, currentCoOffice.id, { allowCustomsImport: !cur });
        if (res && res.ok) {
          setText(statusLine, !cur ? 'CO customs pickup enabled' : 'CO customs pickup disabled');
          refresh();
        }
      }, 'sm');
      const coBtnRow = el('div.btn-row', { style: { marginTop: '6px' } }, coAutoToggleBtn, coCustomsToggleBtn);
      coSection.append(coTripsDetail, coBtnRow);

      // Rail Construction Office (RCO) Fleet & Dispatch section
      const rcoSection = el('div.rco-inspector-section', {
        style: {
          display: 'none',
          marginTop: '8px',
          padding: '6px 8px',
          borderRadius: '4px',
          border: '1px solid rgba(59, 130, 246, 0.4)',
          background: 'rgba(15, 23, 42, 0.35)',
        },
      });
      const rcoKv = kvGrid(rcoSection, ['Assigned Units', 'Fleet Breakdown']);
      rcoSection.insertBefore(heading('RCO Fleet & Dispatch'), rcoSection.firstChild);
      const rcoUnitsList = el('div.small.mono', { style: { marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' } });
      const assignRcoUnit = (vehicleType) => {
        const g = app && app.game;
        if (!g || !g.state || !currentRcoOffice) return;
        const res = typeof g.assignTracklayerToOffice === 'function'
          ? g.assignTracklayerToOffice(currentRcoOffice.id, vehicleType)
          : assignTracklayerToOffice(g.state, currentRcoOffice.id, vehicleType);
        if (res && res.ok) {
          const spec = RAIL_CONSTRUCTION_VEHICLES[vehicleType];
          setText(statusLine, `Assigned ${(spec && spec.name) || titleCase(vehicleType)} to ${currentRcoOffice.name || 'RCO'}`);
          refresh();
        } else {
          setText(statusLine, (res && res.error) || 'Failed to assign rail construction unit');
        }
      };
      const rcoAddEdkBtn = button('+EDK-300 Tracklayer', () => assignRcoUnit('tracklayer_edk'), 'sm');
      const rcoAddCatBtn = button('+Catenary Car', () => assignRcoUnit('catenary_car'), 'sm');
      const rcoBtnRow = el('div.btn-row', { style: { marginTop: '6px' } }, rcoAddEdkBtn, rcoAddCatBtn);
      rcoSection.append(rcoUnitsList, rcoBtnRow);

      // Factory Conduits section (incoming/outgoing conveyors & pipelines with 1-click Remove)
      const conduitsSection = el('div.conduits-inspector-section', {
        style: {
          display: 'none',
          marginTop: '8px',
          padding: '6px 8px',
          borderRadius: '4px',
          border: '1px solid rgba(148, 163, 184, 0.3)',
          background: 'rgba(15, 23, 42, 0.35)',
        },
      });
      const conduitsList = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' } });
      conduitsSection.append(heading('Factory Conduits'), conduitsList);
      // Public services group (publicServices): police / fire / health / education coverage of this
      // building, 0..100% ("Not covered" at 0). Only with the setting on and a finished building.
      const servicesWrap = el('div', { style: { display: 'none', marginTop: '4px' } });
      const servicesKv = kvGrid(servicesWrap, ['Police', 'Fire', 'Health', 'Education']);
      servicesWrap.insertBefore(heading('Public Services'), servicesWrap.firstChild);
      content.appendChild(servicesWrap);

      // Construction stage & progress bar
      const progressSection = el('div', { style: { marginTop: '8px' } });
      const progressLabel = el('div.small.mono', { style: { marginBottom: '4px' } });
      const progressBar = bar(0, '#3b82f6');
      progressSection.append(heading('Construction'), progressLabel, progressBar);

      // Supply-chain recipe section
      const recipeSection = el('div', { style: { marginTop: '8px' } });
      const recipeKv = kvGrid(recipeSection, ['Inputs', 'Outputs', 'Export Value']);
      recipeSection.insertBefore(heading('Supply Chain Recipe'), recipeSection.firstChild);

      // Active shortage alert banner
      const shortageBox = el('div.shortage-alert', {
        style: {
          marginTop: '8px',
          padding: '6px 8px',
          borderRadius: '4px',
          background: 'rgba(220, 38, 38, 0.15)',
          border: '1px solid rgba(220, 38, 38, 0.45)',
          color: '#fca5a5',
          fontSize: '12px',
          display: 'none',
        },
      });

      // Local service bonuses section
      const serviceSection = el('div', { style: { marginTop: '8px' } });
      const serviceText = el('div.small.mono');
      serviceSection.append(heading('City Services'), serviceText);

      // Actions & status feedback
      const statusLine = el('div.small', {
        style: { marginTop: '6px', opacity: '0.85', minHeight: '16px' },
      });

      let currentOriginX = initial ? initial.originX : x;
      let currentOriginY = initial ? initial.originY : y;
      let currentRec = null;
      let currentCoOffice = null;
      let currentRcoOffice = null;
      let lastConduitsSig = '';

      // Material construction: buy the outstanding materials at import prices (pay-to-build).
      const buyImportsBtn = button('Buy imports', () => {
        const g = app && app.game;
        if (!g || !g.state || !currentRec) {
          setText(statusLine, 'Imports unavailable');
          return;
        }
        const res = typeof g.buyImportsForSite === 'function'
          ? (currentRec.id != null ? g.buyImportsForSite(currentRec.id) : g.buyImportsForSite(currentOriginX, currentOriginY))
          : buyImportsForSite(g.state, currentRec);
        if (res && res.ok) {
          setText(statusLine, res.cost > 0 ? `Imported materials for $${res.cost}` : 'No materials outstanding');
          refresh();
        } else {
          setText(statusLine, (res && res.error) || 'Import failed');
        }
      }, 'primary');
      buyImportsBtn.style.display = 'none';

      const demolishBtn = button('Demolish Building', () => {
        const g = app && app.game;
        if (!g || typeof g.demolishCityBuilding !== 'function') {
          setText(statusLine, 'Demolition unavailable');
          return;
        }
        const res = g.demolishCityBuilding(currentOriginX, currentOriginY);
        if (res && res.ok) {
          setText(statusLine, 'Building demolished');
          refresh();
        } else {
          setText(statusLine, (res && res.error) || 'Failed to demolish building');
        }
      }, 'danger');

      // Collapsible Distribution Rules configurator for completed Distribution Offices
      const distRulesSection = el('details.dist-rules-section', {
        style: {
          display: 'none',
          marginTop: '8px',
          padding: '6px 8px',
          borderRadius: '4px',
          border: '1px solid rgba(148, 163, 184, 0.25)',
          background: 'rgba(15, 23, 42, 0.35)',
        },
      });
      const distRulesSummary = el('summary', {
        text: 'Distribution Rules',
        style: { cursor: 'pointer', fontWeight: '600', fontSize: '12px', userSelect: 'none' },
      });
      const distRulesBody = el('div', { style: { marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '6px' } });
      const distTripsLine = el('div.small.mono', { text: 'Active trips: 0' });

      const distSrcMinLabel = el('span.small.mono', { text: 'Source Min: 25%' });
      const distSrcMinSlider = /** @type {HTMLInputElement} */ (el('input', {
        type: 'range',
        min: '0',
        max: '100',
        step: '5',
        value: '25',
        style: { width: '100%' },
      }));
      const distSinkMaxLabel = el('span.small.mono', { text: 'Sink Max: 85%' });
      const distSinkMaxSlider = /** @type {HTMLInputElement} */ (el('input', {
        type: 'range',
        min: '0',
        max: '100',
        step: '5',
        value: '85',
        style: { width: '100%' },
      }));

      const distCargoHeader = el('div.small', { text: 'Cargo Filter (empty = all):', style: { opacity: '0.85' } });
      const distCargoPills = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px' } });

      const distSourcesHeader = el('div.small', { text: 'Sources in range:', style: { opacity: '0.85' } });
      const distSourcesList = el('div', {
        style: { maxHeight: '84px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11px' },
      });
      const distSinksHeader = el('div.small', { text: 'Sinks in range:', style: { opacity: '0.85' } });
      const distSinksList = el('div', {
        style: { maxHeight: '84px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11px' },
      });

      let distLoadedForId = null;
      let distDirty = false;
      let distCargoSet = new Set();
      let distSourcesSet = new Set();
      let distSinksSet = new Set();
      let lastNearbyKey = '';

      distSrcMinSlider.addEventListener('input', () => {
        distDirty = true;
        setText(distSrcMinLabel, `Source Min: ${distSrcMinSlider.value}%`);
      });
      distSinkMaxSlider.addEventListener('input', () => {
        distDirty = true;
        setText(distSinkMaxLabel, `Sink Max: ${distSinkMaxSlider.value}%`);
      });

      const DO_CARGO_IDS = ALL_SUPPLY_RESOURCES.map((r) => r.id);
      const cargoPillButtons = new Map();
      function updateCargoPillStyles() {
        for (const [resId, btn] of cargoPillButtons.entries()) {
          const on = distCargoSet.has(resId);
          btn.style.background = on ? '#2563eb' : 'rgba(51, 65, 85, 0.7)';
          btn.style.color = on ? '#ffffff' : '#cbd5e1';
          btn.style.borderColor = on ? '#60a5fa' : 'rgba(148, 163, 184, 0.3)';
        }
      }
      for (const resId of DO_CARGO_IDS) {
        const spec = SUPPLY_RESOURCE_BY_ID[resId];
        const pill = el('button', {
          type: 'button',
          text: (spec && spec.name) || titleCase(resId),
          style: {
            fontSize: '10px',
            padding: '2px 6px',
            borderRadius: '10px',
            border: '1px solid rgba(148, 163, 184, 0.3)',
            background: 'rgba(51, 65, 85, 0.7)',
            color: '#cbd5e1',
            cursor: 'pointer',
          },
          onclick: () => {
            distDirty = true;
            if (distCargoSet.has(resId)) distCargoSet.delete(resId);
            else distCargoSet.add(resId);
            updateCargoPillStyles();
          },
        });
        cargoPillButtons.set(resId, pill);
        distCargoPills.appendChild(pill);
      }

      const applyDistRulesBtn = button('Apply Rules', () => {
        const g = app && app.game;
        if (!g || !currentRec) {
          setText(statusLine, 'Distribution rules unavailable');
          return;
        }
        const payload = {
          sources: Array.from(distSourcesSet),
          sinks: Array.from(distSinksSet),
          cargoFilter: Array.from(distCargoSet),
          sourceMinRatio: Math.max(0, Math.min(1, Number(distSrcMinSlider.value) / 100)),
          sinkMaxRatio: Math.max(0, Math.min(1, Number(distSinkMaxSlider.value) / 100)),
        };
        let res = null;
        const isMultiplayer = Boolean(g.state && g.state.multiplayer && g.state.multiplayer.enabled);
        if (isMultiplayer && typeof g.executeCommand === 'function') {
          res = g.executeCommand('setDistributionOfficeRules', [currentRec.id, payload]);
        } else if (typeof g.setDistributionOfficeRules === 'function') {
          res = g.setDistributionOfficeRules(currentRec.id, payload);
        } else if (typeof g.executeCommand === 'function') {
          res = g.executeCommand('setDistributionOfficeRules', [currentRec.id, payload]);
        }
        if (res && res.ok !== false) {
          distDirty = false;
          setText(statusLine, 'Distribution rules applied');
          refresh();
        } else {
          setText(statusLine, (res && res.error) || 'Failed to apply distribution rules');
        }
      }, 'primary');

      distRulesBody.append(
        distTripsLine,
        distSrcMinLabel,
        distSrcMinSlider,
        distSinkMaxLabel,
        distSinkMaxSlider,
        distCargoHeader,
        distCargoPills,
        distSourcesHeader,
        distSourcesList,
        distSinksHeader,
        distSinksList,
        applyDistRulesBtn,
      );
      distRulesSection.append(distRulesSummary, distRulesBody);

      const actionRow = el('div.btn-row', { style: { marginTop: '10px' } }, buyImportsBtn, demolishBtn);

      content.insertBefore(headerTitle, content.firstChild);
      content.append(progressSection, recipeSection, shortageBox, serviceSection, coSection, rcoSection, conduitsSection, distRulesSection, actionRow, statusLine);
      body.append(empty, content);

      function refresh() {
        const g = app && app.game;
        const info = g && g.state ? getBuildingInspection(g.state, x, y) : null;
        if (!info) {
          empty.style.display = '';
          content.style.display = 'none';
          return;
        }

        empty.style.display = 'none';
        content.style.display = '';
        currentOriginX = info.originX;
        currentOriginY = info.originY;

        setText(headerTitle, info.name);
        kv['Footprint'](`${info.w}×${info.h} (${info.w * info.h} tiles)`);
        kv['Category'](titleCase(info.category));
        kv['Origin'](`(${info.originX}, ${info.originY})`);
        kv['Residents / Jobs'](`${info.pop} pop / ${info.jobs} jobs`);
        kv['Local Noise'](`${info.localNoise} / 100`);
        kv['Local Pollution'](`${info.localPollution} / 100`);
        const showWorkers = workforceEnabled(g.state) && info.jobs > 0 && info.stage === 3; // sites have no staff yet
        workersRow.style.display = showWorkers ? '' : 'none';
        if (showWorkers) {
          const wfRec = g.state.workforce && g.state.workforce.byBuilding ? g.state.workforce.byBuilding[info.id] : null;
          const staffed = wfRec ? wfRec.staffed : 0;
          const effectiveJobs = wfRec && wfRec.jobs > 0 ? wfRec.jobs : info.jobs;
          const skilledShort = wfRec && wfRec.skilledShort > 0 ? ` · needs ${wfRec.skilledShort} skilled` : '';
          setText(workersValue, (staffed > 0 ? `${staffed} / ${effectiveJobs}` : 'No workers can reach this building') + skilledShort);
        }

        // Storage row (physical resources): own stock of every recipe input and output, qty / cap
        let rec = null;
        const allBuildings = Array.isArray(g.state.cityBuildings) ? g.state.cityBuildings : [];
        if (info.id != null) rec = allBuildings.find((b) => b && b.id === info.id) || null;
        if (!rec) rec = allBuildings.find((b) => b && b.originX === info.originX && b.originY === info.originY) || null;
        currentRec = rec;
        // Logistics buildings (warehouse, distribution office) have no recipe but hold stock of any
        // resource; the fuel depot does the same with its own 300-unit cap (storageCap, R11).
        const isRepublic = getSetting(g.state, 'republicMode') === true;
        const logistics = rec ? LOGISTICS_BUILDING_BY_ID[rec.buildingId] : null;
        const storeSpec = rec ? (CITY_BUILDING_BY_ID[rec.buildingId] || null) : null;
        const storageSpec = logistics || (storeSpec && storeSpec.storageCap ? storeSpec : null);
        const isServiceBuffer = !!(rec && (rec.buildingId === 'gas_station' || rec.buildingId === 'repair_workshop'));
        const cap = storageSpec && storageSpec.storageCap ? storageSpec.storageCap : STORAGE_CAP;
        const showStorage = physicalResourcesEnabled(g.state) && (!!info.recipe || !!storageSpec || (isRepublic && isServiceBuffer));
        storageRow.style.display = showStorage ? '' : 'none';
        if (showStorage) {
          const storage = rec && rec.storage && typeof rec.storage === 'object' ? rec.storage : {};
          const ids = [];
          const resIds = info.recipe
            ? [...Object.keys(info.recipe.inputs || {}), ...Object.keys(info.recipe.outputs || {})]
            : Object.keys(storage).filter((k) => (storage[k] || 0) > 0);
          for (const resId of resIds) if (!ids.includes(resId)) ids.push(resId);
          // A fuel depot (or Republic gas station / repair workshop) always shows its accepted buffer tanks, even when empty.
          if (storageSpec && storageSpec.accepts && (fuelEnabled(g.state) || isRepublic)) {
            for (const resId of Object.keys(storageSpec.accepts)) if (!ids.includes(resId)) ids.push(resId);
          }
          if (isRepublic && rec) {
            if (rec.buildingId === 'gas_station' && !ids.includes('fuel')) ids.push('fuel');
            if (rec.buildingId === 'repair_workshop') {
              if (!ids.includes('steel')) ids.push('steel');
              if (!ids.includes('electronics')) ids.push('electronics');
            }
          }
          setText(storageValue, ids.length === 0 ? 'None' : ids.map((resId) => {
            const spec = SUPPLY_RESOURCE_BY_ID[resId];
            const label = (spec && spec.name) || titleCase(resId);
            return `${label} ${storage[resId] || 0}/${cap}`;
          }).join(', '));
        }

        // Power row (powerGrid): "Powered 100%" / "Brown-out 62%" / "No power (...)" for consumers,
        // "Generating X / capacity" for plants, a link note for substations.
        const power = powerStatus(g.state, info.id);
        powerRow.style.display = power && power.kind !== 'none' && info.stage === 3 ? '' : 'none';
        if (power && power.kind !== 'none' && info.stage === 3) {
          if (power.kind === 'plant') {
            const cap = Math.round(power.capacity);
            setText(powerValue, power.generating > 0 ? `Generating ${Math.round(power.generating)} / ${cap}` : `Idle (no fuel or workers) / ${cap}`);
          } else if (power.kind === 'substation') {
            setText(powerValue, 'Distributing power');
          } else {
            const pct = Math.round(power.ratio * 100);
            if (power.ratio >= 0.999) setText(powerValue, 'Powered 100%');
            else if (power.ratio > 0) setText(powerValue, `Brown-out ${pct}%`);
            else setText(powerValue, power.covered ? 'No power (no plant supply)' : 'No power (no substation in reach)');
          }
        }

        // Automation row (Age VI Automation Hub coverage or hub self-status)
        if (rec && rec.buildingId === 'automation_hub') {
          const hubSpec = CITY_BUILDING_BY_ID.automation_hub;
          const hubRadius = hubSpec && Number.isFinite(hubSpec.automationRadius) && hubSpec.automationRadius > 0 ? hubSpec.automationRadius : 16;
          automationRow.style.display = '';
          if (info.stage < 3) {
            setText(automationValue, `Under construction · radius ${hubRadius}t`);
          } else {
            const isPowered = rec.powered !== false && (!power || power.kind === 'none' || power.ratio > 0);
            setText(automationValue, isPowered ? `Operational · radius ${hubRadius}t` : `Offline (unpowered) · radius ${hubRadius}t`);
          }
        } else if (rec && info.stage === 3 && hasPoweredAutomationHubNear(g.state, rec)) {
          automationRow.style.display = '';
          setText(automationValue, 'Automated: -30% workers, +25% output');
        } else {
          automationRow.style.display = 'none';
        }

        // Water row (waterNetwork): "Supplied 100%" / "Shortage 40%" / "Dry (no tower in reach)"
        // for consumers, "Pumping X / capacity" for pumps, "Storing X / capacity" for towers and a
        // cleaning note for sewage plants.
        const water = waterStatus(g.state, info.id);
        waterRow.style.display = water && water.kind !== 'none' && info.stage === 3 ? '' : 'none';
        if (water && water.kind !== 'none' && info.stage === 3) {
          if (water.kind === 'pump') {
            const cap = Math.round(water.capacity);
            setText(waterValue, water.pumping > 0 ? `Pumping ${Math.round(water.pumping)} / ${cap}` : `Idle (no workers) / ${cap}`);
          } else if (water.kind === 'tower') {
            setText(waterValue, `Storing ${Math.round(water.stored)} / ${Math.round(water.capacity)}`);
          } else if (water.kind === 'plant') {
            setText(waterValue, 'Cleaning');
          } else {
            const pct = Math.round(water.ratio * 100);
            if (water.ratio >= 0.999) setText(waterValue, 'Supplied 100%');
            else if (water.ratio > 0) setText(waterValue, `Shortage ${pct}%`);
            else setText(waterValue, water.covered ? 'No water (no pump supply)' : 'Dry (no tower in reach)');
          }
        }

        // Materials row (material construction): every required resource as "Name delivered/required"
        const showMaterials = materialConstructionEnabled(g.state) && !!rec && !!rec.site && rec.stage < 3;
        materialsRow.style.display = showMaterials ? '' : 'none';
        // Fire status & damage: show active fire dispatch state or post-fire 50% output penalty.
        const onFire = !!(rec && rec.onFire === true);
        const damaged = publicServicesEnabled(g.state) && info.stage === 3 && info.damaged === true;
        damageRow.style.display = (onFire || damaged) ? '' : 'none';
        if (onFire) {
          setText(damageValue, 'Active fire — firetruck dispatched');
        } else if (damaged) {
          setText(damageValue, '50% output until a fire station covers it');
        }

        // Municipal waste collection % (Republic wasteNetwork)
        const wn = g.state && g.state.wasteNetwork && typeof g.state.wasteNetwork === 'object' ? g.state.wasteNetwork : null;
        wasteRow.style.display = wn ? '' : 'none';
        if (wn) {
          const rawRatio = typeof wn.wasteRatio === 'number' && Number.isFinite(wn.wasteRatio)
            ? Math.max(0, Math.min(1, wn.wasteRatio))
            : 1;
          const wastePct = Math.round(rawRatio * 100);
          setText(wasteValue, wn.overflow ? `Collection ${wastePct}% (Overflow)` : `Collection ${wastePct}%`);
        }

        // Heating diagnostics (year-round for heat_exchanger / heating_plant; per-building or winter thermal for others)
        const heatInfo = formatHeatingInspectorStatus(g.state, rec);
        heatingRow.style.display = heatInfo.show ? '' : 'none';
        if (heatInfo.show) {
          setText(heatingValue, heatInfo.text);
          heatingValue.style.color = heatInfo.overloaded ? '#f87171' : '';
        } else {
          heatingValue.style.color = '';
        }

        // Extractor deposit richness (Richness: X%)
        const showDeposit = !!(rec && typeof rec.depositRichness === 'number' && Number.isFinite(rec.depositRichness));
        depositRow.style.display = showDeposit ? '' : 'none';
        if (showDeposit) {
          const normalized = rec.depositRichness > 0 && rec.depositRichness <= 1
            ? rec.depositRichness * 100
            : rec.depositRichness;
          const richPct = Math.max(0, Math.min(100, Math.round(normalized)));
          setText(depositValue, `Richness: ${richPct}%`);
        }

        // Customs House border bloc (Border Bloc: East (Local) / West (Hard))
        const showBloc = !!(rec && rec.buildingId === 'customs_house' && rec.customsBloc);
        customsBlocRow.style.display = showBloc ? '' : 'none';
        if (showBloc) {
          const blocKey = String(rec.customsBloc).toLowerCase();
          const blocLabel = blocKey === 'east'
            ? 'East (Local)'
            : (blocKey === 'west' ? 'West (Hard)' : titleCase(rec.customsBloc));
          setText(customsBlocValue, `Border Bloc: ${blocLabel}`);
        }

        // Technical Fleet row for Technical Services Office
        const showTechFleet = !!(rec && rec.buildingId === 'technical_services_office' && info.stage === 3);
        techFleetRow.style.display = showTechFleet ? '' : 'none';
        if (showTechFleet) {
          const allSvcTrips = g.state && g.state.technicalServices && Array.isArray(g.state.technicalServices.trips)
            ? g.state.technicalServices.trips
            : [];
          let snowplows = 0, garbage = 0, fire = 0, tankers = 0;
          for (let i = 0; i < allSvcTrips.length; i++) {
            const t = allSvcTrips[i];
            if (!t) continue;
            if (rec.id != null && t.officeId != null && t.officeId !== rec.id) continue;
            if (t.role === 'snowplow') snowplows++;
            else if (t.role === 'garbage') garbage++;
            else if (t.role === 'firetruck') fire++;
            else if (t.role === 'water_tanker' || t.role === 'sewage_tanker') tankers++;
          }
          setText(techFleetValue, `Snowplows ${snowplows} · Garbage ${garbage} · Fire ${fire} · Tankers ${tankers}`);
        }
        let importCost = 0;
        if (showMaterials) {
          importCost = siteImportCost(rec);
          const required = rec.site.required && typeof rec.site.required === 'object' ? rec.site.required : {};
          const delivered = rec.site.delivered && typeof rec.site.delivered === 'object' ? rec.site.delivered : {};
          const ids = Object.keys(required);
          setText(materialsValue, ids.length === 0 ? 'None' : ids.map((resId) => {
            const spec = SUPPLY_RESOURCE_BY_ID[resId];
            const label = (spec && spec.name) || titleCase(resId);
            return `${label} ${delivered[resId] || 0}/${required[resId]}`;
          }).join(', '));
        }
        const noInstant = getSetting(g.state, 'noInstantConstruction') === true;
        buyImportsBtn.style.display = showMaterials && importCost > 0 ? '' : 'none';

        // Public services group (publicServices): coverage of the services this building needs.
        const showServices = publicServicesEnabled(g.state) && info.stage === 3;
        servicesWrap.style.display = showServices ? '' : 'none';
        if (showServices) {
          const svc = serviceStatus(g.state, info.id);
          const fmtSvc = (v) => (v >= 0.999 ? '100%' : (v > 0 ? `${Math.round(v * 100)}%` : 'Not covered'));
          servicesKv['Police'](fmtSvc(svc.police));
          servicesKv['Fire'](fmtSvc(svc.fire));
          servicesKv['Health'](fmtSvc(svc.health));
          servicesKv['Education'](fmtSvc(svc.education));
        }
        if (showMaterials && importCost > 0) {
          setText(buyImportsBtn, `Buy imports ($${importCost})`);
          buyImportsBtn.disabled = noInstant;
          buyImportsBtn.title = noInstant ? 'Disabled in Realistic Mode' : '';
        } else {
          buyImportsBtn.disabled = false;
          buyImportsBtn.title = '';
        }

        const pct = Math.max(0, Math.min(100, Math.round(info.progress)));
        const sitePhase = rec && rec.site && typeof rec.site.phase === 'string' && info.stage < 3
          ? ` · ${titleCase(rec.site.phase)}`
          : '';
        setText(progressLabel, `${formatStage(info.stage)}${sitePhase} (${pct}%)`);
        setBar(progressBar, pct / 100, info.stage >= 3 ? '#22c55e' : '#3b82f6');

        if (info.recipe) {
          recipeSection.style.display = '';
          recipeKv['Inputs'](formatResourceList(info.recipe.inputs));
          recipeKv['Outputs'](formatResourceList(info.recipe.outputs));
          recipeKv['Export Value'](info.recipe.exportValue ? `$${info.recipe.exportValue}/cycle` : 'Internal');
        } else {
          recipeSection.style.display = 'none';
        }

        const isStorageFull = !!(rec && rec.bottleneck === 'storage_full');
        const hasMissing = !!(info.shortage && Array.isArray(info.shortage.missing) && info.shortage.missing.length > 0);
        const shortageReason = findShortageReason(g.state, info);
        const siteStallReason = info.stage < 3 ? findSiteStallReason(g.state, rec, info) : null;
        if (isStorageFull || hasMissing || shortageReason || siteStallReason) {
          shortageBox.style.display = '';
          const alerts = [];
          if (siteStallReason) {
            alerts.push(`Construction stalled: ${formatStallReason(siteStallReason)}`);
          }
          if (isStorageFull) {
            alerts.push('Output storage full — ship goods to resume production');
          }
          if (hasMissing) {
            const parts = info.shortage.missing.map((resId) => {
              const spec = SUPPLY_RESOURCE_BY_ID[resId];
              const label = (spec && spec.name) || titleCase(resId);
              const deficit = info.shortage.deficits && info.shortage.deficits[resId];
              return deficit != null ? `${label} (-${deficit})` : label;
            });
            alerts.push(`Shortage Alert: Missing ${parts.join(', ')}`);
          }
          if (shortageReason && !(isStorageFull && shortageReason.toLowerCase() === 'storage full')) {
            alerts.push(`Shortage Alert: ${formatShortageReason(shortageReason)}`);
          }
          setText(shortageBox, alerts.join(' · '));
        } else {
          shortageBox.style.display = 'none';
        }

        const sb = info.serviceBonuses || { providesRadius: 0, health: 0, education: 0, recreation: 0 };
        const radiusNote = sb.providesRadius > 0 ? `Provides radius ${sb.providesRadius}t · ` : '';
        setText(
          serviceText,
          `${radiusNote}Health ${sb.health}% · Education ${sb.education}% · Parks ${sb.recreation}%`,
        );

        // Construction Office materialStock, active dispatch trips, and auto-source/customs pickup status
        const isCompletedCo = !!(rec && rec.buildingId === 'construction_office' && info.stage === 3);
        const coOffices = isCompletedCo && g.state && g.state.construction && Array.isArray(g.state.construction.offices)
          ? g.state.construction.offices
          : [];
        currentCoOffice = isCompletedCo
          ? (coOffices.find((o) => o && (o.buildingId === rec.id || (o.x === info.originX && o.y === info.originY))) || null)
          : null;
        coSection.style.display = currentCoOffice ? '' : 'none';
        if (currentCoOffice) {
          const matStock = currentCoOffice.materialStock && typeof currentCoOffice.materialStock === 'object'
            ? currentCoOffice.materialStock
            : {};
          const nonZeroStock = {};
          for (const [k, v] of Object.entries(matStock)) {
            if (v > 0) nonZeroStock[k] = Math.round(v);
          }
          coKv['Material Stock'](formatResourceList(nonZeroStock));
          const cfg = currentCoOffice.sourceConfig && typeof currentCoOffice.sourceConfig === 'object'
            ? currentCoOffice.sourceConfig
            : { autoSource: true, allowCustomsImport: true };
          const autoLabel = cfg.autoSource === false
            ? 'Manual only'
            : (cfg.allowCustomsImport === false ? 'Auto (Local storage/producers)' : 'Auto (Local + Customs border)');
          coKv['Auto-Source'](autoLabel);
          const coTrips = activeTripsForOffice(g.state, 'co', currentCoOffice.id);
          coKv['Active Trips'](`${coTrips.length}`);
          if (coTrips.length > 0) {
            const tripLines = coTrips.slice(0, 4).map((t) => {
              const cargo = t.resId ? `${titleCase(t.resId)} ×${Math.round(t.loadedQty || t.qty || 0)}` : (t.workers > 0 ? `Crew ×${t.workers}` : titleCase(t.role || 'dispatch'));
              return `${titleCase(t.vehicleType || 'truck')} · ${t.phase || 'en_route'} · ${cargo}`;
            });
            setText(coTripsDetail, tripLines.join(' | '));
          } else {
            setText(coTripsDetail, 'No active dispatch trips');
          }
          setText(coAutoToggleBtn, cfg.autoSource === false ? 'Enable Auto-Fetch' : 'Disable Auto-Fetch');
          setText(coCustomsToggleBtn, cfg.allowCustomsImport === false ? 'Enable Customs' : 'Disable Customs');
        }

        // Rail Construction Office (RCO) Fleet & Dispatch section
        const isCompletedRco = !!(rec && rec.buildingId === 'rail_construction_office' && info.stage === 3);
        const railOffices = isCompletedRco && g.state && g.state.construction && Array.isArray(g.state.construction.railOffices)
          ? g.state.construction.railOffices
          : [];
        currentRcoOffice = isCompletedRco
          ? (railOffices.find((o) => o && (o.buildingId === rec.id || (o.x === info.originX && o.y === info.originY))) || null)
          : null;
        rcoSection.style.display = currentRcoOffice ? '' : 'none';
        if (currentRcoOffice) {
          const allTracklayers = g.state && g.state.construction && Array.isArray(g.state.construction.tracklayers)
            ? g.state.construction.tracklayers
            : [];
          const officeUnits = allTracklayers.filter((u) => u && u.officeId === currentRcoOffice.id);
          const edkCount = officeUnits.filter((u) => u.vehicleType === 'tracklayer_edk').length;
          const catCount = officeUnits.filter((u) => u.vehicleType === 'catenary_car').length;
          const full = officeUnits.length >= RAIL_CONSTRUCTION_MAX_UNITS;
          rcoKv['Assigned Units'](`${officeUnits.length} / ${RAIL_CONSTRUCTION_MAX_UNITS}`);
          rcoKv['Fleet Breakdown'](`EDK-300: ${edkCount} · Catenary: ${catCount}`);

          const jobs = g.state && g.state.construction && Array.isArray(g.state.construction.jobs)
            ? g.state.construction.jobs
            : [];
          while (rcoUnitsList.firstChild) rcoUnitsList.removeChild(rcoUnitsList.firstChild);
          if (officeUnits.length === 0) {
            rcoUnitsList.appendChild(el('div', { text: 'No tracklayers assigned — assign a unit below', style: { opacity: '0.75' } }));
          } else {
            for (const u of officeUnits) {
              const spec = RAIL_CONSTRUCTION_VEHICLES[u.vehicleType];
              const uName = (spec && spec.name) || titleCase(u.vehicleType || 'tracklayer');
              const job = u.jobId != null ? jobs.find((j) => j && j.id === u.jobId) : null;
              const jobText = u.jobId != null ? ` · Job #${u.jobId}${job && job.label ? ` (${job.label})` : ''}` : '';
              rcoUnitsList.appendChild(el('div', { text: `${uName} — ${u.status || 'idle'}${jobText}` }));
            }
          }
          const edkCost = RAIL_CONSTRUCTION_VEHICLES.tracklayer_edk?.cost;
          const catCost = RAIL_CONSTRUCTION_VEHICLES.catenary_car?.cost;
          setText(rcoAddEdkBtn, edkCost ? `+EDK-300 Tracklayer ($${edkCost})` : '+EDK-300 Tracklayer');
          setText(rcoAddCatBtn, catCost ? `+Catenary Car ($${catCost})` : '+Catenary Car');
          rcoAddEdkBtn.disabled = full;
          rcoAddCatBtn.disabled = full;
        }

        // Factory Conduits section for completed buildings with incoming or outgoing links
        const conduitEntries = getBuildingConduitLinks(g.state, rec);
        conduitsSection.style.display = conduitEntries.length > 0 ? '' : 'none';
        if (conduitEntries.length > 0) {
          const sig = conduitEntries
            .map((e) => `${e.link.id}:${e.direction}:${e.kind}:${e.peerName}:${e.lastResId || ''}:${e.lastMoved}/${e.throughput}`)
            .join('|');
          if (sig !== lastConduitsSig) {
            lastConduitsSig = sig;
            while (conduitsList.firstChild) conduitsList.removeChild(conduitsList.firstChild);
            for (const entry of conduitEntries) {
              const dirTag = entry.direction === 'out' ? 'Out →' : 'In ←';
              const kindLabel = titleCase(entry.kind);
              const resLabel = entry.lastResId
                ? ((SUPPLY_RESOURCE_BY_ID[entry.lastResId] && SUPPLY_RESOURCE_BY_ID[entry.lastResId].name) || titleCase(entry.lastResId))
                : 'Idle';
              const desc = `${dirTag} ${entry.peerName} (${kindLabel}) · ${resLabel} ${entry.lastMoved}/${entry.throughput}`;
              const removeBtn = button('Remove', () => {
                const res = typeof g.removeFactoryConduit === 'function'
                  ? g.removeFactoryConduit(entry.link.id)
                  : removeFactoryConduit({ state: g.state }, entry.link.id);
                if (res && res.ok) {
                  lastConduitsSig = '';
                  setText(statusLine, `Removed ${kindLabel.toLowerCase()} link`);
                  refresh();
                } else {
                  setText(statusLine, (res && res.error) || 'Failed to remove conduit');
                }
              }, 'sm danger');
              const row = el('div', {
                style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' },
              }, el('span.small.mono', { text: desc }), removeBtn);
              conduitsList.appendChild(row);
            }
          }
        } else {
          lastConduitsSig = '';
        }

        // Collapsible Distribution Rules section for completed Distribution Offices
        const showDistRules = !!(rec && rec.buildingId === 'distribution_office' && info.stage === 3);
        distRulesSection.style.display = showDistRules ? '' : 'none';
        if (showDistRules) {
          const doTrips = g.state && g.state.dispatchTrips && Array.isArray(g.state.dispatchTrips.trips)
            ? g.state.dispatchTrips.trips.filter((t) => t && (
              (rec.id != null && t.officeId != null ? t.officeId === rec.id : (t.domain === 'do' || t.domain === 'distribution'))
            ))
            : [];
          setText(distTripsLine, `Active trips: ${doTrips.length}`);

          const rules = rec.distRules && typeof rec.distRules === 'object' ? rec.distRules : null;
          if (distLoadedForId !== rec.id || !distDirty) {
            distLoadedForId = rec.id;
            distDirty = false;
            const srcMinPct = Math.round(((rules && typeof rules.sourceMinRatio === 'number') ? rules.sourceMinRatio : 0.25) * 100);
            const sinkMaxPct = Math.round(((rules && typeof rules.sinkMaxRatio === 'number') ? rules.sinkMaxRatio : 0.85) * 100);
            distSrcMinSlider.value = String(Math.max(0, Math.min(100, srcMinPct)));
            distSinkMaxSlider.value = String(Math.max(0, Math.min(100, sinkMaxPct)));
            setText(distSrcMinLabel, `Source Min: ${distSrcMinSlider.value}%`);
            setText(distSinkMaxLabel, `Sink Max: ${distSinkMaxSlider.value}%`);
            distCargoSet = new Set(Array.isArray(rules && rules.cargoFilter) ? rules.cargoFilter : []);
            distSourcesSet = new Set(Array.isArray(rules && rules.sources) ? rules.sources : []);
            distSinksSet = new Set(Array.isArray(rules && rules.sinks) ? rules.sinks : []);
            updateCargoPillStyles();
            lastNearbyKey = '';
          }

          const radius = (LOGISTICS_BUILDING_BY_ID.distribution_office && LOGISTICS_BUILDING_BY_ID.distribution_office.distRadius) || DIST_RADIUS || 12;
          const ox = rec.originX != null ? rec.originX : info.originX;
          const oy = rec.originY != null ? rec.originY : info.originY;
          const nearby = [];
          for (let i = 0; i < allBuildings.length; i++) {
            const nb = allBuildings[i];
            if (!nb || nb.id === rec.id || nb.stage !== 3) continue;
            const nx = nb.originX != null ? nb.originX : nb.x;
            const ny = nb.originY != null ? nb.originY : nb.y;
            if (typeof nx !== 'number' || typeof ny !== 'number') continue;
            if (Math.abs(nx - ox) + Math.abs(ny - oy) <= radius) {
              const spec = CITY_BUILDING_BY_ID[nb.buildingId] || LOGISTICS_BUILDING_BY_ID[nb.buildingId] || null;
              nearby.push({ id: nb.id, label: `${(spec && spec.name) || titleCase(nb.buildingId)} (${nx},${ny})` });
            }
          }
          const nearbyKey = `${rec.id}|${nearby.map((n) => n.id).join(',')}|${Array.from(distSourcesSet).join(',')}|${Array.from(distSinksSet).join(',')}`;
          if (nearbyKey !== lastNearbyKey) {
            lastNearbyKey = nearbyKey;
            const renderTargetList = (container, targetSet) => {
              while (container.firstChild) container.removeChild(container.firstChild);
              if (!nearby.length) {
                container.appendChild(el('div.small', { text: 'No completed buildings in range', style: { opacity: '0.65' } }));
                return;
              }
              for (const nb of nearby) {
                const cb = /** @type {HTMLInputElement} */ (el('input', {
                  type: 'checkbox',
                  checked: targetSet.has(nb.id),
                }));
                cb.addEventListener('change', () => {
                  distDirty = true;
                  if (cb.checked) targetSet.add(nb.id);
                  else targetSet.delete(nb.id);
                });
                const lbl = el('label', { style: { display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' } }, cb, nb.label);
                container.appendChild(lbl);
              }
            };
            renderTargetList(distSourcesList, distSourcesSet);
            renderTargetList(distSinksList, distSinksSet);
          }
        }
      }

      refresh();
      return refresh;
    },
  });
}
