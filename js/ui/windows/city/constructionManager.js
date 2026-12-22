/**
 * Unified City-Building & Traffic-Management Construction Hub window.
 * Handles complex city, rail, road, highway, bridge/flyover, and tunnel building in one panel:
 *  - Instant tool search filter + 5 category tabs (Roads & Traffic, Rail & Trains, City & Civic, Water & Air, Active Crews)
 *  - 2-column visual card grid (.build-grid / .build-card)
 *  - Live clickable Build Options bar for complex road/rail geometry (Ground/Bridge/Tunnel, L/Diagonal/Curve/Circle,
 *    Street vs. 4-Lane Highway, Rail/Electric/Monorail/Maglev)
 *  - Staged Crews vs. Instant Build toggle + Bottleneck Lens quick-toggles
 */
import { el, setText } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { heading, listOrEmpty } from '../common.js';
import { featureItemShown } from '../../core/featureUi.js';
import { getSetting, setSetting } from '../../../simulation/core/settings.js';
import {
  listConstructionJobs,
  listConstructionOffices,
  assignMachineryToOffice,
  setOfficeSourceConfig,
  CONSTRUCTION_OFFICE_MAX_MACHINERY,
} from '../../../simulation/city/constructionManager.js';
import { activeTripsForOffice } from '../../../simulation/transport/routing/dispatchTrips.js';
import {
  CONSTRUCTION_VEHICLES,
  CO_DISPATCH_VEHICLES,
  ROBOTIC_CONSTRUCTION_VEHICLES,
  CONSTRUCTION_JOB_PROFILES,
} from '../../../config/city/constructionVehicles.js';
import { SUPPLY_RESOURCE_BY_ID } from '../../../config/industry/supplyChain.js';
import { toggleBottlenecks } from '../../../renderer/overlays/bottlenecks.js';
import { toggleEnvironmentOverlay } from '../../../renderer/overlays/environmentOverlay.js';
import { toggleDayNight, toggleWeather } from '../../../renderer/effects/atmosphere.js';
import { RAIL_TYPES, RAIL_SELECTOR, selectorTrack, trackTypeAvailable } from '../../../config/transport/railTypes.js';
import {
  isTrackTypeUnlocked,
  isRoadTypeUnlocked,
  isAirportTypeUnlocked,
  isTechUnlocked,
} from '../../../simulation/progression/techTree.js';
import { isProgressionGated, getProgressionRequirement } from '../../../simulation/progression/techTree.js';
import { localCompanyId } from '../../core/localCompany.js';
import { AIRPORT_TOOL_TYPE } from '../../tools/transport/airport.js';
import { AIRPORT_TYPES } from '../../../simulation/transport/air/airportTypes.js';
import { SHAPES, SHAPE_LABEL } from '../../../simulation/core/shapes.js';
import { ROAD_TYPES } from '../../../config/transport/roadTypes.js';
import { CITY_BUILDINGS } from '../../../config/city/cityBuildings.js';
import { SERVICE_UPKEEP_PERCENT } from '../../../simulation/city/serviceUpkeep.js';
import {
  RAIL_CONSTRUCTION_MAX_UNITS,
  RAIL_CONSTRUCTION_VEHICLES,
} from '../../../config/city/railConstructionBuildings.js';
import { assignTracklayerToOffice } from '../../../simulation/transport/rail/railConstruction.js';

/**
 * Tabbed tool palette definitions (exported so tests can verify every toolId exists in createTools).
 * @type {Array<{id:string, label:string, tools?:Array<{id:string, label:string, desc:string}>}>}
 */
export const CONSTRUCTION_HUB_TABS = [
  {
    id: 'roads', label: 'Roads & Traffic',
    tools: [
      { id: 'road', label: 'Road / Bridge / Flyover', desc: 'Drag streets, highways, flyovers & tunnels' },
      { id: 'highway', label: 'Highway Upgrade (4-Lane)', desc: 'Upgrade roads to 4-lane expressways (2x cap)' },
      { id: 'roundabout', label: 'Roundabout (3x3 Prefab)', desc: 'One-click rotary interchange with plaza' },
      { id: 'interchange', label: 'Highway Interchange (5x5)', desc: 'Diamond expressway interchange + slip-ramps' },
      { id: 'trafficLights', label: 'Traffic Lights / Priority', desc: 'Cycle signalized lights & N/S or E/W priority' },
      { id: 'junctionInspector', label: 'Junction Inspector', desc: 'Tune light phases, protected lefts, green-wave & turns' },
      { id: 'addLane', label: 'Add Road Lane (+1)', desc: 'Click or drag along a road: +1 lane per tile, up to 6 lanes' },
      { id: 'removeLane', label: 'Remove Road Lane (-1)', desc: 'Click or drag along a road: -1 lane per tile, down to 1 lane' },
      { id: 'roundaboutMini', label: 'Mini Roundabout (2x2)', desc: 'Compact city-street 2x2 roundabout' },
      { id: 'roundaboutGrand', label: 'Grand Roundabout (5x5)', desc: 'High-capacity 4-lane highway roundabout' },
      { id: 'roundaboutSpiral', label: 'Spiral Roundabout (5x5)', desc: 'Multi-lane clockwise spiral roundabout (upgrades existing roundabouts in place)' },
      { id: 'cloverleaf', label: 'Cloverleaf Interchange (7x7)', desc: 'Full 4-loop expressway cloverleaf' },
      { id: 'trumpet', label: 'Trumpet Interchange (5x5)', desc: 'Highway T-junction interchange (R rotates)' },
      { id: 'oneWay', label: 'One-Way Road', desc: 'Direct traffic flow to relieve bottlenecks' },
      { id: 'tram', label: 'Tram Track', desc: 'Lay light-rail tramways on city streets' },
      { id: 'busStop', label: 'Bus Stop', desc: 'Drive-through street bus stop' },
      { id: 'tramStop', label: 'Tram Stop', desc: 'Streetcar passenger stop' },
      { id: 'truckStop', label: 'Truck Bay', desc: 'Freight loading bay for trucks' },
      { id: 'busTerminal', label: 'Bus Terminal', desc: 'Dead-end multi-bay bus station' },
      { id: 'truckTerminal', label: 'Truck Terminal', desc: 'Dead-end freight loading dock' },
      { id: 'roadDepot', label: 'Road Depot', desc: 'Buy, service, and store road vehicles' },
      { id: 'roadWaypoint', label: 'Road Waypoint', desc: 'Steer buses & trucks around congestion' },
    ],
  },
  {
    id: 'rail', label: 'Rail & Trains',
    tools: [
      { id: 'rail', label: 'Rail / Bridge / Tunnel', desc: 'Lay track, bridges, flyovers & tunnels' },
      { id: 'electrify', label: 'Electrify Rail', desc: 'Upgrade tracks with overhead catenary' },
      { id: 'signal', label: 'Rail Signals', desc: 'Block, one-way, path & pre-signals' },
      { id: 'station', label: 'Rail Station', desc: 'Multi-platform passenger or freight station' },
      { id: 'railDepot', label: 'Rail Depot', desc: 'Buy locomotives and wagons' },
      { id: 'waypoint', label: 'Rail Waypoint', desc: 'Route express & freight trains separately' },
      { id: 'cityBuilding', buildingId: 'rail_construction_office', label: 'Rail Construction Office (3x2)', desc: 'Place an RCO to dispatch EDK-300 tracklayers & catenary cars' },
    ],
  },
  {
    id: 'city', label: 'City & Civic',
    tools: [
      { id: 'cityBuilding', label: 'Scaled City Building (1x1..3x3)', desc: 'Place tile-scaled homes, shops, parks, hospitals & towers (R rotates)' },
      { id: 'utility_link', label: 'Utility Corridor (Pipe / Line)', desc: 'Drag power lines, water pipes & heating pipes between utility buildings (C cycles)' },
      { id: 'conduit', label: 'Factory Conduit (Belt / Pipe)', desc: 'Connect nearby factories with bulk conveyor belts or fluid pipelines' },
      { id: 'zone', label: 'Zone R/C/I District', desc: 'Drag-paint Residential, Commercial & Industrial zones (C cycles). Zones develop next to roads while R/C/I demand is positive.' },
      { id: 'foundTown', label: 'Found Town', desc: 'Establish a new town on the map' },
      { id: 'fundIndustry', label: 'Fund Industry', desc: 'Build a new primary or secondary industry' },
      { id: 'terraform', label: 'Terraform', desc: 'Raise, lower, or level terrain (C cycles)' },
      { id: 'plant', label: 'Plant Trees', desc: 'Boost town ratings & beautify districts' },
      { id: 'hq', label: 'Company HQ', desc: 'Place or relocate company headquarters' },
      { id: 'objects', label: 'Civic Objects', desc: 'Place plazas, monuments & decor' },
      { id: 'sign', label: 'Map Sign', desc: 'Label districts, junctions & corridors' },
      { id: 'demolish', label: 'Bulldoze', desc: 'Clear terrain, tracks, roads, or buildings' },
    ],
  },
  {
    id: 'waterAir', label: 'Water & Air',
    tools: [
      { id: 'dock', label: 'Ship Dock', desc: 'Coastal passenger or freight pier' },
      { id: 'shipDepot', label: 'Ship Depot', desc: 'Build and maintain vessels' },
      { id: 'buoy', label: 'Navigation Buoy', desc: 'Guide ship routes across open water' },
      { id: 'canal', label: 'Canal', desc: 'Dig inland waterways' },
      { id: 'lock', label: 'Canal Lock', desc: 'Step canals across elevation changes' },
      { id: 'smallAirport', label: 'Small Airport', desc: 'Regional prop-plane airstrip' },
      { id: 'airport', label: 'City Airport', desc: 'Standard commercial airport' },
      { id: 'commuterAirport', label: 'Commuter Airport', desc: 'Dual-runway commuter hub' },
      { id: 'metroAirport', label: 'Metro Airport', desc: 'High-capacity metropolitan hub' },
      { id: 'intlAirport', label: 'Intl Airport', desc: 'Large intercontinental airport' },
      { id: 'heliport', label: 'Heliport', desc: 'Compact rooftop/urban helipad' },
      { id: 'helidepot', label: 'Helidepot', desc: 'Helicopter service & purchase depot' },
      { id: 'helistation', label: 'Helistation', desc: 'Multi-pad urban helicopter station' },
      { id: 'vertiport', label: 'eVTOL Vertiport', desc: 'Age VI autonomous drone & eVTOL hub' },
    ],
  },
  { id: 'crews', label: 'Active Crews' },
];

export const CREW_FILTERS = [['all', 'All'], ['road', 'Roads'], ['rail', 'Rail'], ['catenary', 'Catenary'], ['station', 'Stations'], ['bridge', 'Bridges'], ['viaduct', 'Viaducts'], ['flyover', 'Flyovers'], ['tunnel', 'Tunnels']];
export const JOB_KIND_LABELS = {
  station: 'Station',
  catenary: 'Catenary',
  viaduct: 'Viaduct',
};
const ELEVATION_MODES = [['normal', 'Ground'], ['bridge', 'Bridge / Flyover'], ['tunnel', 'Tunnel']];
export const STALL_REASON_LABELS = {
  out_of_materials: 'Out of materials',
  out_of_workers: 'Out of workers',
  out_of_machinery: 'Out of machinery',
  out_of_workers_or_machinery: 'Waiting for workers/machinery',
  no_construction_office_in_range: 'No construction office in range',
  no_rail_connection_to_rco: 'No rail connection to Rail Construction Office',
  no_tracklayer_available: 'No tracklayer available',
  no_catenary_car_available: 'No catenary car available',
  waiting_labor: 'Waiting for construction labor',
};
export const ALL_CONSTRUCTION_VEHICLES = {
  ...CONSTRUCTION_VEHICLES,
  ...CO_DISPATCH_VEHICLES,
  ...ROBOTIC_CONSTRUCTION_VEHICLES,
};
export const OFFICE_MACHINERY_BUTTONS = [
  ['dumper', '+Dump Truck'],
  ['concrete_mixer', '+Concrete Mixer'],
  ['bulldozer', '+Bulldozer'],
  ['worker_bus', '+Crew Bus'],
  ['excavator', '+Excavator'],
  ['crane', '+Crane'],
  ['paver', '+Paver'],
  ['roller', '+Roller'],
  ['track_layer', '+Track Layer'],
  ['robo_paver', '+Robo Paver'],
  ['robo_crane', '+Robo Crane'],
  ['robo_assembler', '+Robo Assembler'],
];
export const BLDG_CATS = [
  ['all', 'All'],
  ['residential', 'Homes'],
  ['commercial', 'Shops'],
  ['industrial', 'Industry'],
  ['utilities', 'Utilities'],
  ['agriculture', 'Farms'],
  ['education', 'Edu & R&D'],
  ['office', 'Office'],
  ['civic', 'Civic'],
];

function formatOfficeMaterialStock(stock) {
  if (!stock || typeof stock !== 'object') return 'Empty';
  const parts = [];
  for (const [resId, qty] of Object.entries(stock)) {
    if (!(qty > 0)) continue;
    const spec = SUPPLY_RESOURCE_BY_ID[resId];
    const label = (spec && spec.name) || resId;
    parts.push(`${label} ${Math.round(qty)}`);
  }
  return parts.length ? parts.join(', ') : 'Empty';
}

function formatOfficeSourceStatus(office) {
  const cfg = office && office.sourceConfig && typeof office.sourceConfig === 'object' ? office.sourceConfig : null;
  const auto = !cfg || cfg.autoSource !== false;
  const customs = !cfg || cfg.allowCustomsImport !== false;
  if (!auto) return 'Source: Manual stock only';
  return customs ? 'Source: Auto (Local + Customs)' : 'Source: Auto (Local only)';
}

function formatOfficeTrips(trips) {
  if (!Array.isArray(trips) || trips.length === 0) return 'Trips: 0';
  const items = trips.slice(0, 3).map((t) => {
    const vName = ALL_CONSTRUCTION_VEHICLES[t.vehicleType]?.name || t.vehicleType || 'truck';
    const cargo = t.resId ? `${t.resId}×${Math.round(t.loadedQty || t.qty || 0)}` : (t.workers > 0 ? `crew×${t.workers}` : t.role || 'dispatch');
    return `${vName} [${t.phase || 'en_route'}: ${cargo}]`;
  });
  const suffix = trips.length > 3 ? ` +${trips.length - 3} more` : '';
  return `Trips (${trips.length}): ${items.join(' · ')}${suffix}`;
}
function formatStallReason(reason) {
  if (!reason) return '';
  return STALL_REASON_LABELS[reason]
    || String(reason).replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * @param {import('../../core/app.js').App} app
 * @param {{tab?:string, bldgCat?:string}} [arg] initial tab and building category (e.g. the Happy pill opens City > Civic)
 */
export function openConstructionManager(app, arg) {
  return app.wm.open('construction', {
    title: 'Construction Hub & Crew Manager',
    width: 580,
    build(body) {
      let activeTab = arg && CONSTRUCTION_HUB_TABS.some((t) => t.id === arg.tab) ? arg.tab : 'roads';
      let crewFilter = 'all';
      let searchQuery = '';

      // Top mode & traffic management bar
      const modeRow = el('div.btn-row.cm-mode-row');
      const cbStaged = el('input', { type: 'checkbox' });
      const stagedLbl = el('label.small.cm-staged-lbl', { title: 'Drag-building roads & rail deploys animated construction crews over time' }, cbStaged, ' Staged crews');
      cbStaged.addEventListener('change', () => {
        const g = app.game;
        if (getSetting(g.state, 'realisticConstruction') === true || getSetting(g.state, 'noInstantConstruction') === true) {
          cbStaged.checked = true;
          cbStaged.disabled = true;
          return;
        }
        if (typeof g.setSetting === 'function') g.setSetting('stagedConstruction', cbStaged.checked);
        else setSetting(g.state, 'stagedConstruction', cbStaged.checked);
        app.toast?.(`Construction mode: ${cbStaged.checked ? 'Staged crews (animated)' : 'Instant build'}`, 'info');
      });
      const btnLens = el('button.btn.sm', {
        type: 'button', text: 'Bottleneck Lens',
        onclick: () => { toggleBottlenecks(app.renderer); app.ui?.refreshToolbar?.(); },
      });
      const btnEnv = el('button.btn.sm', {
        type: 'button', text: 'Noise/Pollution',
        onclick: () => {
          const m = toggleEnvironmentOverlay(app.renderer);
          app.toast?.(`Environment overlay: ${m || 'off'}`, 'info');
          app.ui?.refreshToolbar?.();
        },
      });
      const btnUndo = el('button.btn.sm', {
        type: 'button', text: 'Undo Build',
        title: 'Undo the last Trafficity road/prefab build and refund cost',
        onclick: () => {
          const res = app.game.undoLastBuild();
          if (res.ok) app.toast?.(`Undid ${res.label} (+${money(res.refunded)})`, 'good');
          else app.toast?.(res.error || 'Nothing to undo', 'warn');
        },
      });
      const btnSupplyWin = el('button.btn.sm', {
        type: 'button', text: 'Supply & Tech',
        onclick: () => (app.open ?? app.openWindow)?.('supplyChain'),
      });
      const btnMetro = el('button.btn.sm', {
        type: 'button', text: 'Metro Lines',
        onclick: () => { if (app.renderer) app.renderer.showMetro = !app.renderer.showMetro; app.ui?.refreshToolbar?.(); },
      });
      const btnDayNight = el('button.btn.sm', {
        type: 'button', text: 'Day/Night',
        onclick: () => { const on = toggleDayNight(app.renderer); app.toast?.(`Day/Night cycle: ${on ? 'ON' : 'OFF'}`, 'info'); },
      });
      const btnWeather = el('button.btn.sm', {
        type: 'button', text: 'Weather',
        onclick: () => { const on = toggleWeather(app.renderer); app.toast?.(`Dynamic weather: ${on ? 'ON' : 'OFF'}`, 'info'); },
      });
      const happyBadge = el('span.small.cm-happy-badge', { text: '' });
      const btnWorkersWin = el('button.btn.sm', {
        type: 'button', text: 'Workers',
        onclick: () => (app.open ?? app.openWindow)?.('simWorkers'),
      });
      modeRow.append(stagedLbl, btnMetro, btnLens, btnEnv, btnDayNight, btnWeather, btnUndo, btnSupplyWin, btnWorkersWin, happyBadge);

      // Category tab bar
      const tabRow = el('div.btn-row.cm-tab-row');
      const tabBtns = new Map();
      for (const tab of CONSTRUCTION_HUB_TABS) {
        const b = el('button.btn.sm', { type: 'button', text: tab.label, onclick: () => { activeTab = tab.id; renderTabVisibility(); } });
        tabBtns.set(tab.id, b);
        tabRow.append(b);
      }

      // Live Contextual Build Options bar (for complex Road & Rail geometry/elevation/traction)
      const optsBar = el('div.build-opts');
      const elevGroup = el('div.build-opts-group', null, el('span.build-opts-label', { text: 'Level:' }));
      const elevBtns = new Map();
      for (const [m, lbl] of ELEVATION_MODES) {
        const b = el('button.btn.sm', {
          type: 'button', text: lbl,
          onclick: () => {
            const targetId = activeTab === 'rail' ? 'rail' : 'road';
            if (app.tool?.id !== targetId) app.setTool(targetId);
            app.tool?.setOption?.('railMode', m);
          },
        });
        elevBtns.set(m, b);
        elevGroup.append(b);
      }
      const shapeGroup = el('div.build-opts-group', null, el('span.build-opts-label', { text: 'Shape:' }));
      const shapeBtns = new Map();
      for (const sh of SHAPES) {
        const b = el('button.btn.sm', {
          type: 'button', text: SHAPE_LABEL[sh] || sh,
          onclick: () => {
            const targetId = activeTab === 'rail' ? 'rail' : 'road';
            if (app.tool?.id !== targetId) app.setTool(targetId);
            app.tool?.setOption?.('shape', sh);
          },
        });
        shapeBtns.set(sh, b);
        shapeGroup.append(b);
      }
      // road type picker (config/transport/roadTypes.js): Street 2 / Avenue 4 / Boulevard 6 / Highway
      const roadClassGroup = el('div.build-opts-group', null, el('span.build-opts-label', { text: 'Type:' }));
      const roadTypeBtns = new Map();
      for (const rt of ROAD_TYPES) {
        const b = el('button.btn.sm', {
          type: 'button', text: `${rt.name} (${rt.lanes})`, title: rt.desc,
          onclick: () => { if (app.tool?.id !== 'road') app.setTool('road'); app.tool?.setOption?.('roadType', rt.id); },
        });
        roadTypeBtns.set(rt.id, b);
        roadClassGroup.append(b);
      }

      const railTierGroup = el('div.build-opts-group', null, el('span.build-opts-label', { text: 'Track:' }));
      const railTierBtns = new Map();
      const RAIL_LABELS = { rail: 'Rail', electric: 'Electric', monorail: 'Monorail', maglev: 'Maglev' };
      RAIL_SELECTOR.forEach((tier) => {
        const b = el('button.btn.sm', {
          type: 'button', text: RAIL_LABELS[tier] || tier,
          onclick: () => { if (app.tool?.id !== 'rail') app.setTool('rail'); app.tool?.setOption?.('railSel', tier); },
        });
        railTierBtns.set(tier, b);
        railTierGroup.append(b);
      });
      const bldgGroup = el('div.build-opts-group.cm-bldg-group', null, el('span.build-opts-label', { text: 'Lot:' }));
      let bldgCat = arg && typeof arg.bldgCat === 'string' ? arg.bldgCat : 'all';
      // Uses exported BLDG_CATS (including utilities/heating_plant)
      const catBtns = new Map();
      const bldgBtns = new Map();
      const applyBldgCat = () => {
        for (const [cid, cb] of catBtns) cb.classList.toggle('active', cid === bldgCat);
        for (const spec of CITY_BUILDINGS) {
          const btn = bldgBtns.get(spec.id);
          const matches = bldgCat === 'all' || spec.category === bldgCat || (bldgCat === 'education' && spec.category === 'tech_edu');
          if (btn) btn.style.display = matches ? '' : 'none';
        }
      };
      for (const [cid, lbl] of BLDG_CATS) {
        const cb = el('button.btn.sm', {
          type: 'button', text: lbl,
          onclick: () => { bldgCat = cid; applyBldgCat(); },
        });
        catBtns.set(cid, cb);
        bldgGroup.append(cb);
      }
      for (const spec of CITY_BUILDINGS) {
        const b = el('button.btn.sm', {
          type: 'button',
          text: `${spec.name} (${spec.w}x${spec.h})`,
          title: `${spec.category} | ${spec.w}x${spec.h} tiles | $${spec.cost}${spec.category === 'civic' ? ` | raises nearby happiness; upkeep ${SERVICE_UPKEEP_PERCENT}% of the price per month when Service upkeep is on (City sim)` : ''}`,
          onclick: () => {
            if (app.tool?.id !== 'cityBuilding') app.setTool('cityBuilding');
            app.tool?.setBuilding?.(spec.id);
          },
        });
        bldgBtns.set(spec.id, b);
        bldgGroup.append(b);
      }
      applyBldgCat();
      const btnRotBldg = el('button.btn.sm', {
        type: 'button', text: 'Rotate (R)',
        onclick: () => {
          if (app.tool?.id !== 'cityBuilding') app.setTool('cityBuilding');
          app.tool?.rotate?.();
        },
      });
      bldgGroup.append(btnRotBldg);
      optsBar.append(elevGroup, shapeGroup, roadClassGroup, railTierGroup, bldgGroup);

      // Search box + 2-column visual card grid
      const searchInput = /** @type {HTMLInputElement} */ (el('input.build-search', {
        type: 'search', placeholder: 'Filter tools (e.g. bridge, roundabout, signal, airport)...',
      }));
      searchInput.addEventListener('input', () => { searchQuery = searchInput.value.trim().toLowerCase(); buildToolPalette(); });

      const toolPanel = el('div.build-grid');
      const toolCards = new Map();
      const buildToolPalette = () => {
        toolPanel.replaceChildren();
        toolCards.clear();
        let items = [];
        if (searchQuery) {
          for (const t of CONSTRUCTION_HUB_TABS) {
            for (const item of t.tools || []) {
              if (!featureItemShown(item.id)) continue; // tram tools while the trams flag is off
              if (item.label.toLowerCase().includes(searchQuery) || item.desc.toLowerCase().includes(searchQuery) || item.id.toLowerCase().includes(searchQuery)) {
                items.push(item);
              }
            }
          }
        } else {
          const tab = CONSTRUCTION_HUB_TABS.find((t) => t.id === activeTab);
          items = (tab?.tools || []).filter((item) => featureItemShown(item.id));
        }
        for (const item of items) {
          const cardKey = item.buildingId ? `${item.id}:${item.buildingId}` : item.id;
          const card = el('button.build-card', {
            type: 'button', title: item.desc,
            onclick: () => {
              app.setTool(item.id);
              if (item.buildingId) app.tool?.setBuilding?.(item.buildingId);
              app.ui?.refreshToolbar?.();
            },
          }, el('span.build-card-title', { text: item.label }), el('span.build-card-desc', { text: item.desc }));
          toolCards.set(cardKey, { card, item });
          toolPanel.append(card);
        }
      };

      // Active Crews panel
      const crewsPanel = el('div');
      const summary = el('div.small.muted.cm-summary');
      const filterRow = el('div.btn-row.cm-filter-row');
      const filterBtns = new Map();
      for (const [id, label] of CREW_FILTERS) {
        const b = el('button.btn.sm', { type: 'button', text: label, onclick: () => { crewFilter = id; updateCrewFilterUI(); } });
        filterBtns.set(id, b);
        filterRow.append(b);
      }
      const updateCrewFilterUI = () => {
        for (const [id, b] of filterBtns) b.classList.toggle('active', id === crewFilter);
      };
      updateCrewFilterUI();
      const jobList = el('div.list.scroll');
      const officeList = el('div.list.scroll');
      const railOfficeList = el('div.list.scroll');
      const crewInfo = el('div.small.muted.cm-crew-info');
      crewsPanel.append(
        summary,
        filterRow,
        heading('Active & paused jobs'),
        jobList,
        heading('Construction Offices'),
        officeList,
        heading('Rail Construction Offices'),
        railOfficeList,
        crewInfo,
      );

      const renderTabVisibility = () => {
        for (const [id, b] of tabBtns) b.classList.toggle('active', id === activeTab);
        const isCrews = activeTab === 'crews';
        const showCityBldg = activeTab === 'city' || app.tool?.id === 'cityBuilding';
        const showOpts = activeTab === 'roads' || activeTab === 'rail' || showCityBldg;
        bldgGroup.style.display = showCityBldg ? '' : 'none';
        elevGroup.style.display = (activeTab === 'roads' || activeTab === 'rail') ? '' : 'none';
        shapeGroup.style.display = (activeTab === 'roads' || activeTab === 'rail') ? '' : 'none';
        if (showCityBldg) {
          const curB = app.tool?.id === 'cityBuilding' ? app.tool.getBuilding?.() : null;
          for (const [bid, btn] of bldgBtns) {
            btn.classList.toggle('active', curB === bid);
            const unlocked = typeof app.game?.isBuildingUnlocked === 'function' ? app.game.isBuildingUnlocked(bid) : true;
            btn.classList.toggle('is-locked', !unlocked);
          }
        }
        optsBar.style.display = showOpts ? '' : 'none';
        roadClassGroup.style.display = activeTab === 'roads' ? '' : 'none';
        railTierGroup.style.display = activeTab === 'rail' ? '' : 'none';
        searchInput.style.display = isCrews ? 'none' : '';
        toolPanel.style.display = isCrews ? 'none' : '';
        crewsPanel.style.display = isCrews ? '' : 'none';
        if (!isCrews) buildToolPalette();
      };
      renderTabVisibility();

      body.append(modeRow, tabRow, optsBar, searchInput, toolPanel, crewsPanel);

      return () => {
        const state = app.game.state;
        const realisticLocked = getSetting(state, 'realisticConstruction') === true
          || getSetting(state, 'noInstantConstruction') === true;
        cbStaged.checked = realisticLocked || !!getSetting(state, 'stagedConstruction');
        cbStaged.disabled = realisticLocked;
        stagedLbl.title = realisticLocked
          ? 'Locked ON in Realistic Mode (all infrastructure requires staged construction crews)'
          : 'Drag-building roads & rail deploys animated construction crews over time';
        btnLens.classList.toggle('active', !!(app.renderer?.overlay?.bottlenecks));
        btnMetro.classList.toggle('active', !!(app.renderer?.showMetro));
        btnEnv.classList.toggle('active', !!(app.renderer?.overlay?.environment));
        btnDayNight.classList.toggle('active', app.renderer?.overlay?.dayNight !== false);
        btnWeather.classList.toggle('active', app.renderer?.overlay?.weather !== false);
        if (typeof app.game?.computeCityHappiness === 'function') {
          const h = app.game.computeCityHappiness();
          setText(happyBadge, `Happy: ${h.overall}% (${h.rating})`);
        }

        const { jobs, completed, canceled } = listConstructionJobs(state);
        const crewsBtn = tabBtns.get('crews');
        if (crewsBtn) setText(crewsBtn, jobs.length ? `Active Crews (${jobs.length})` : 'Active Crews');

        const curTool = app.tool;
        const curToolId = curTool?.id || null;
        const techAges = isProgressionGated(state);
        for (const [, entry] of toolCards) {
          const { card, item } = entry;
          const id = item.id;
          const isActive = item.buildingId
            ? (curToolId === id && curTool?.getBuilding?.() === item.buildingId)
            : (id === curToolId);
          card.classList.toggle('active', isActive);
          const airType = AIRPORT_TOOL_TYPE[id];
          if (airType) {
            if (techAges) {
              const unlocked = isAirportTypeUnlocked(state, airType);
              card.disabled = !unlocked;
              card.classList.toggle('is-locked', !unlocked);
              if (!unlocked) {
                const req = getProgressionRequirement(state, `airport_${airType}`)
                  || getProgressionRequirement(state, airType)
                  || getProgressionRequirement(state, 'airport');
                card.title = req ? `Requires: ${req.name}` : 'Tech locked';
              } else {
                const spec = AIRPORT_TYPES[airType];
                card.title = spec ? spec.name : '';
              }
            } else {
              card.disabled = false;
              card.classList.remove('is-locked');
            }
          }
        }

        // Sync contextual road/rail build options bar with active lineDrag tool
        const opts = curTool && typeof curTool.getOptions === 'function' ? curTool.getOptions() : null;
        for (const [m, b] of elevBtns) b.classList.toggle('active', !!(opts && opts.railMode === m));
        for (const [sh, b] of shapeBtns) b.classList.toggle('active', !!(opts && opts.shape === sh));
        for (const [rid, b] of roadTypeBtns) {
          const avail = !techAges || isRoadTypeUnlocked(state, rid);
          b.disabled = !avail;
          b.classList.toggle('active', !!(opts && opts.layer === 'road' && opts.roadType === rid));
          const rt = ROAD_TYPES.find((r) => r.id === rid);
          if (!avail) {
            const req = getProgressionRequirement(state, `road_${rid}`) || getProgressionRequirement(state, rid);
            b.title = req ? `${rt ? `${rt.desc} · ` : ''}Requires: ${req.name}` : 'Tech locked';
          } else if (rt) {
            b.title = rt.desc;
          }
        }
        const year = state.date?.year || 1950;
        RAIL_SELECTOR.forEach((tier) => {
          const b = railTierBtns.get(tier);
          if (!b) return;
          const trkId = selectorTrack(tier);
          const avail = techAges
            ? isTrackTypeUnlocked(state, trkId, tier === 'electric')
            : trackTypeAvailable(trkId, year);
          b.disabled = !avail;
          b.classList.toggle('active', !!(opts && opts.layer === 'rail' && opts.railSel === tier));
          if (!avail) {
            if (techAges) {
              const key = tier === 'electric' ? 'electric_rail' : tier === 'mono' ? 'monorail' : tier === 'maglev' ? 'maglev_rail' : null;
              const req = key ? getProgressionRequirement(state, key) : null;
              b.title = req ? `Requires: ${req.name}` : 'Tech locked';
            } else {
              const def = RAIL_TYPES[trkId];
              b.title = def?.introYear ? `Available ${def.introYear}` : '';
            }
          } else {
            b.title = RAIL_LABELS[tier] || tier;
          }
        });

        if (activeTab !== 'crews') return;
        setText(summary, `Active: ${jobs.length} · Completed: ${completed} · Canceled: ${canceled}`);
        const visible = crewFilter === 'all'
          ? jobs
          : crewFilter === 'rail'
            ? jobs.filter((j) => j.kind === 'rail' || j.kind === 'catenary')
            : jobs.filter((j) => j.kind === crewFilter);

        const noInstant = getSetting(state, 'noInstantConstruction') === true;
        listOrEmpty(jobList, visible, (j) => `cj${j.id}`,
          () => el('div.list-row', null,
            el('span.name'),
            el('span.mono.num'),
            el('button.btn.sm', { type: 'button', text: 'Go' }),
            el('button.btn.sm', { type: 'button', text: 'Pause' }),
            el('button.btn.sm', { type: 'button', text: 'Rush' }),
            el('button.btn.sm', { type: 'button', text: 'Cancel' }),
            el('span.badge.small.cm-stall-badge.is-hidden')),
          (row, j) => {
            const pct = Math.round((j.progress || 0) * 100);
            const crewNames = (j.workers || []).map((w) => ALL_CONSTRUCTION_VEHICLES[w.vehicleType]?.name || w.vehicleType).join(', ');
            const stallText = j.stallReason ? formatStallReason(j.stallReason) : '';
            row.title = stallText
              ? `Crew: ${crewNames} · Phase: ${j.phase} · Stalled: ${stallText}`
              : `Crew: ${crewNames} · Phase: ${j.phase}`;
            setText(row.children[0], `[${CONSTRUCTION_JOB_PROFILES[j.kind]?.label || JOB_KIND_LABELS[j.kind] || j.kind}] ${j.label} · ${j.phase}`);
            setText(row.children[1], `${pct}% · ${money(j.cost || 0)}`);
            row.children[2].onclick = () => app.centerOn(Math.round((j.x0 + j.x1) / 2), Math.round((j.y0 + j.y1) / 2));
            setText(row.children[3], j.status === 'paused' ? 'Resume' : 'Pause');
            row.children[3].onclick = () => app.exec(j.status === 'paused' ? app.game.resumeConstructionJob(j.id) : app.game.pauseConstructionJob(j.id));
            row.children[4].disabled = noInstant;
            row.children[4].title = noInstant ? 'Disabled in Realistic Mode' : '';
            row.children[4].onclick = noInstant ? null : () => app.exec(app.game.rushConstructionJob(j.id));
            row.children[5].onclick = () => app.exec(app.game.cancelConstructionJob(j.id));
            const stallBadge = row.children[6];
            stallBadge.classList.toggle('is-hidden', !stallText);
            setText(stallBadge, stallText ? `Stalled: ${stallText}` : '');
          }, 'No active construction jobs (enable Staged crews above and drag road/rail)');

        const offices = typeof app.game?.listConstructionOffices === 'function'
          ? app.game.listConstructionOffices()
          : listConstructionOffices(state);
        listOrEmpty(officeList, offices, (o) => `co${o.id}`,
          () => el('div.list-row.cm-office-card', null,
            el('span.name'),
            el('span.mono.num'),
            el('button.btn.sm', { type: 'button', text: 'Go' }),
            el('div.small.mono.cm-office-meta'),
            el('div.small.mono.cm-office-trips'),
            el('div.btn-row.cm-source-row', null,
              el('button.btn.sm.cm-source-btn', { type: 'button', text: 'Auto-Source' })),
            el('div.btn-row.cm-mach-row', null,
              ...OFFICE_MACHINERY_BUTTONS.map(([vType, label]) =>
                el(`button.btn.sm.cm-mach-btn${ROBOTIC_CONSTRUCTION_VEHICLES[vType] ? '.cm-robo-btn' : ''}`, { type: 'button', text: label, 'data-machinery': vType })))),
          (row, o) => {
            const vehs = Array.isArray(o.vehicles) ? o.vehicles : [];
            const vehNames = vehs.map((v) => ALL_CONSTRUCTION_VEHICLES[v.vehicleType]?.name || v.vehicleType).join(', ');
            const full = vehs.length >= CONSTRUCTION_OFFICE_MAX_MACHINERY;
            const trips = activeTripsForOffice(state, 'co', o.id);
            row.title = vehNames ? `Assigned machinery: ${vehNames}` : 'No machinery assigned yet';
            setText(row.children[0], `${o.name || `Construction Office #${o.id}`} (${o.x}, ${o.y})`);
            setText(row.children[1], `Range ${o.range ?? 0}t · Workers ${o.workersAvailable ?? 0}/${o.workerCapacity ?? 0} · Mach ${vehs.length}/${CONSTRUCTION_OFFICE_MAX_MACHINERY}`);
            row.children[2].onclick = () => app.centerOn(o.x, o.y);
            setText(row.children[3], `Stock: ${formatOfficeMaterialStock(o.materialStock)} · ${formatOfficeSourceStatus(o)}`);
            setText(row.children[4], formatOfficeTrips(trips));
            const srcBtn = row.children[5]?.children?.[0];
            if (srcBtn) {
              const cfg = o.sourceConfig && typeof o.sourceConfig === 'object' ? o.sourceConfig : { autoSource: true, allowCustomsImport: true };
              setText(srcBtn, cfg.autoSource === false ? 'Enable Auto-Fetch' : (cfg.allowCustomsImport === false ? 'Allow Customs' : 'Local Only'));
              srcBtn.onclick = () => {
                const nextCfg = cfg.autoSource === false
                  ? { autoSource: true, allowCustomsImport: true }
                  : (cfg.allowCustomsImport === false
                    ? { autoSource: true, allowCustomsImport: true }
                    : { autoSource: true, allowCustomsImport: false });
                const res = setOfficeSourceConfig(state, o.id, nextCfg);
                if (typeof app.exec === 'function') app.exec(res, { sound: 'click' });
              };
            }
            const btnRow = row.children[6];
            const localId = localCompanyId(app);
            const techGatingOn = getSetting(state, 'techTreeGating') === true || getSetting(state, 'techDrivenAges') === true;
            OFFICE_MACHINERY_BUTTONS.forEach(([vType, baseLabel], idx) => {
              const btn = btnRow.children[idx];
              if (!btn) return;
              const spec = ALL_CONSTRUCTION_VEHICLES[vType];
              const techReq = spec?.techRequired || null;
              const techLocked = !!(techGatingOn && techReq && !isTechUnlocked(state, techReq, localId));
              setText(btn, spec && spec.cost ? `${baseLabel} (${money(spec.cost)})` : baseLabel);
              btn.disabled = techLocked || full;
              btn.classList.toggle('is-locked', techLocked);
              btn.title = techLocked
                ? 'Requires: Autonomous Industrial Robotics'
                : full
                  ? `Office at max machinery capacity (${CONSTRUCTION_OFFICE_MAX_MACHINERY})`
                  : `Assign ${spec ? spec.name : vType}${spec && spec.cost ? ` (${money(spec.cost)})` : ''} to ${o.name || `Construction Office #${o.id}`}`;
              btn.onclick = (techLocked || full) ? null : () => {
                const res = typeof app.game?.assignMachineryToOffice === 'function'
                  ? app.game.assignMachineryToOffice(o.id, vType)
                  : assignMachineryToOffice(state, o.id, vType);
                if (typeof app.exec === 'function') app.exec(res, { sound: 'click' });
              };
            });
          }, 'No construction offices registered');

        const railOffices = Array.isArray(state.construction?.railOffices) ? state.construction.railOffices : [];
        const allTracklayers = Array.isArray(state.construction?.tracklayers) ? state.construction.tracklayers : [];
        listOrEmpty(railOfficeList, railOffices, (o) => `rco${o.id}`,
          () => el('div.list-row.cm-rco-card', null,
            el('span.name'),
            el('span.mono.num'),
            el('button.btn.sm', { type: 'button', text: 'Go' }),
            el('div.small.mono.cm-rco-units'),
            el('div.btn-row.cm-rco-btn-row', null,
              el('button.btn.sm.cm-rco-edk', { type: 'button', text: '+Tracklayer' }),
              el('button.btn.sm.cm-rco-cat', { type: 'button', text: '+Catenary Car' }))),
          (row, o) => {
            const units = allTracklayers.filter((u) => u && u.officeId === o.id);
            const edkCount = units.filter((u) => u.vehicleType === 'tracklayer_edk').length;
            const catCount = units.filter((u) => u.vehicleType === 'catenary_car').length;
            const full = units.length >= RAIL_CONSTRUCTION_MAX_UNITS;
            setText(row.children[0], `${o.name || `Rail Construction Office #${o.id}`} (${o.x}, ${o.y})`);
            setText(row.children[1], `Range ${o.railRange ?? 48}t · Units ${units.length}/${RAIL_CONSTRUCTION_MAX_UNITS} (EDK ${edkCount} · Cat ${catCount})`);
            row.children[2].onclick = () => app.centerOn(o.x, o.y);
            const unitSummary = units.length
              ? units.map((u) => `${RAIL_CONSTRUCTION_VEHICLES[u.vehicleType]?.name || u.vehicleType} [${u.status || 'idle'}]`).join(' · ')
              : 'No units assigned';
            setText(row.children[3], unitSummary);
            const btnRow = row.children[4];
            const assignUnit = (vType) => {
              const res = typeof app.game?.assignTracklayerToOffice === 'function'
                ? app.game.assignTracklayerToOffice(o.id, vType)
                : assignTracklayerToOffice(state, o.id, vType);
              if (typeof app.exec === 'function') app.exec(res, { sound: 'click' });
            };
            const edkBtn = btnRow.children[0];
            const catBtn = btnRow.children[1];
            const edkCost = RAIL_CONSTRUCTION_VEHICLES.tracklayer_edk?.cost;
            const catCost = RAIL_CONSTRUCTION_VEHICLES.catenary_car?.cost;
            if (edkBtn) {
              setText(edkBtn, edkCost ? `+Tracklayer (${money(edkCost)})` : '+Tracklayer');
              edkBtn.disabled = full;
              edkBtn.onclick = full ? null : () => assignUnit('tracklayer_edk');
            }
            if (catBtn) {
              setText(catBtn, catCost ? `+Catenary Car (${money(catCost)})` : '+Catenary Car');
              catBtn.disabled = full;
              catBtn.onclick = full ? null : () => assignUnit('catenary_car');
            }
          }, 'No rail construction offices registered');

        const activeCrew = visible.reduce((a, j) => a + (j.workers ? j.workers.length : 0), 0);
        setText(crewInfo, `Deployed construction vehicles: ${activeCrew} (pavers, rollers, cranes, pile drivers, track layers, tampers, excavators)`);
      };
    },
  });
}
