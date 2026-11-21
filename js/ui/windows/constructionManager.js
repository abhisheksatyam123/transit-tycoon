/**
 * Unified City-Building & Traffic-Management Construction Hub window.
 * Handles complex city, rail, road, highway, bridge/flyover, and tunnel building in one panel:
 *  - Instant tool search filter + 5 category tabs (Roads & Traffic, Rail & Trains, City & Civic, Water & Air, Active Crews)
 *  - 2-column visual card grid (.build-grid / .build-card)
 *  - Live clickable Build Options bar for complex road/rail geometry (Ground/Bridge/Tunnel, L/Diagonal/Curve/Circle,
 *    Street vs. 4-Lane Highway, Rail/Electric/Monorail/Maglev)
 *  - Staged Crews vs. Instant Build toggle + Traffic Heat / Bottleneck Lens quick-toggles
 */
import { el, setText } from '../dom.js';
import { money } from '../format.js';
import { heading, listOrEmpty } from './common.js';
import { getSetting, setSetting } from '../../simulation/settings.js';
import { listConstructionJobs } from '../../simulation/constructionManager.js';
import { CONSTRUCTION_VEHICLES, CONSTRUCTION_JOB_PROFILES } from '../../config/constructionVehicles.js';
import { toggleBottlenecks } from '../../renderer/layers/bottlenecks.js';
import { toggleEnvironmentOverlay } from '../../renderer/layers/environmentOverlay.js';
import { toggleDayNight, toggleWeather } from '../../renderer/layers/atmosphere.js';
import { RAIL_SELECTOR, selectorTrack, trackTypeAvailable } from '../../config/railTypes.js';
import { SHAPES, SHAPE_LABEL } from '../../simulation/shapes.js';
import { CITY_BUILDINGS } from '../../config/cityBuildings.js';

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
      { id: 'addLane', label: 'Add Road Lane (+1)', desc: 'Widen individual road tiles up to 6 lanes' },
      { id: 'removeLane', label: 'Remove Road Lane (-1)', desc: 'Narrow individual road tiles down to 1 lane' },
      { id: 'roundaboutMini', label: 'Mini Roundabout (2x2)', desc: 'Compact city-street 2x2 roundabout' },
      { id: 'roundaboutGrand', label: 'Grand Roundabout (5x5)', desc: 'High-capacity 4-lane highway roundabout' },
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
    ],
  },
  {
    id: 'city', label: 'City & Civic',
    tools: [
      { id: 'cityBuilding', label: 'Scaled City Building (1x1..3x3)', desc: 'Place tile-scaled homes, shops, parks, hospitals & towers (R rotates)' },
      { id: 'zone', label: 'Zone R/C/I District', desc: 'Drag-paint Residential, Commercial & Industrial zones (C cycles)' },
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
    ],
  },
  { id: 'crews', label: 'Active Crews' },
];

const CREW_FILTERS = [['all', 'All'], ['road', 'Roads'], ['rail', 'Rail'], ['bridge', 'Bridges'], ['flyover', 'Flyovers'], ['tunnel', 'Tunnels']];
const ELEVATION_MODES = [['normal', 'Ground'], ['bridge', 'Bridge / Flyover'], ['tunnel', 'Tunnel']];

/**
 * @param {import('../app.js').App} app
 */
export function openConstructionManager(app) {
  return app.wm.open('construction', {
    title: 'Construction Hub & Crew Manager',
    width: 580,
    build(body) {
      let activeTab = 'roads';
      let crewFilter = 'all';
      let searchQuery = '';

      // Top mode & traffic management bar
      const modeRow = el('div.btn-row', { style: { marginTop: '0', marginBottom: '4px' } });
      const cbStaged = el('input', { type: 'checkbox' });
      const stagedLbl = el('label.small', { title: 'Drag-building roads & rail deploys animated construction crews over time' }, cbStaged, ' Staged crews');
      cbStaged.addEventListener('change', () => {
        setSetting(app.game.state, 'stagedConstruction', cbStaged.checked);
        app.toast?.(`Construction mode: ${cbStaged.checked ? 'Staged crews (animated)' : 'Instant build'}`, 'info');
      });
      const btnHeat = el('button.btn.sm', {
        type: 'button', text: 'Traffic Heat',
        onclick: () => { if (app.renderer?.overlay) app.renderer.overlay.trafficHeat = !app.renderer.overlay.trafficHeat; },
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
      const cbCong = el('input', { type: 'checkbox' });
      const congLbl = el('label.small', { title: 'Cars dynamically detour around live road congestion and obey turn rules' }, cbCong, ' Smart routing');
      cbCong.addEventListener('change', () => {
        setSetting(app.game.state, 'congestionRouting', cbCong.checked);
        app.toast?.(`Congestion-aware routing: ${cbCong.checked ? 'ON' : 'OFF'}`, 'info');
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
      const happyBadge = el('span.small', { style: { marginLeft: '4px', fontWeight: '600' }, text: '' });
      const btnWorkersWin = el('button.btn.sm', {
        type: 'button', text: 'Workers',
        onclick: () => (app.open ?? app.openWindow)?.('simWorkers'),
      });
      const btnTrafficWin = el('button.btn.sm', {
        type: 'button', text: 'Traffic Monitor',
        onclick: () => (app.open ?? app.openWindow)?.('traffic'),
      });
      modeRow.append(stagedLbl, congLbl, btnMetro, btnHeat, btnLens, btnEnv, btnDayNight, btnWeather, btnUndo, btnSupplyWin, btnWorkersWin, btnTrafficWin, happyBadge);

      // Category tab bar
      const tabRow = el('div.btn-row', { style: { marginTop: '0', marginBottom: '4px' } });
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
            if (app.activeTool?.id !== targetId) app.setTool(targetId);
            app.activeTool?.setOption?.('railMode', m);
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
            if (app.activeTool?.id !== targetId) app.setTool(targetId);
            app.activeTool?.setOption?.('shape', sh);
          },
        });
        shapeBtns.set(sh, b);
        shapeGroup.append(b);
      }
      const roadClassGroup = el('div.build-opts-group', null, el('span.build-opts-label', { text: 'Class:' }));
      const btnStreet = el('button.btn.sm', {
        type: 'button', text: '2-Lane',
        onclick: () => { if (app.activeTool?.id !== 'road') app.setTool('road'); app.activeTool?.setOption?.('highway', false); },
      });
      const btnHwy = el('button.btn.sm', {
        type: 'button', text: '4-Lane Hwy',
        onclick: () => { if (app.activeTool?.id !== 'road') app.setTool('road'); app.activeTool?.setOption?.('highway', true); },
      });
      roadClassGroup.append(btnStreet, btnHwy);

      const railTierGroup = el('div.build-opts-group', null, el('span.build-opts-label', { text: 'Track:' }));
      const railTierBtns = new Map();
      const RAIL_LABELS = { rail: 'Rail', electric: 'Electric', monorail: 'Monorail', maglev: 'Maglev' };
      RAIL_SELECTOR.forEach((tier) => {
        const b = el('button.btn.sm', {
          type: 'button', text: RAIL_LABELS[tier] || tier,
          onclick: () => { if (app.activeTool?.id !== 'rail') app.setTool('rail'); app.activeTool?.setOption?.('railSel', tier); },
        });
        railTierBtns.set(tier, b);
        railTierGroup.append(b);
      });
      const bldgGroup = el('div.build-opts-group', { style: { flexWrap: 'wrap' } }, el('span.build-opts-label', { text: 'Lot:' }));
      let bldgCat = 'all';
      const BLDG_CATS = [
        ['all', 'All'],
        ['residential', 'Homes'],
        ['commercial', 'Shops'],
        ['industrial', 'Industry'],
        ['agriculture', 'Farms'],
        ['education', 'Edu & R&D'],
        ['office', 'Office'],
        ['civic', 'Civic'],
      ];
      const catBtns = new Map();
      const bldgBtns = new Map();
      const applyBldgCat = () => {
        for (const [cid, cb] of catBtns) cb.classList.toggle('active', cid === bldgCat);
        for (const spec of CITY_BUILDINGS) {
          const btn = bldgBtns.get(spec.id);
          if (btn) btn.style.display = (bldgCat === 'all' || spec.category === bldgCat) ? '' : 'none';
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
          title: `${spec.category} | ${spec.w}x${spec.h} tiles | $${spec.cost}`,
          onclick: () => {
            if (app.activeTool?.id !== 'cityBuilding') app.setTool('cityBuilding');
            app.activeTool?.setBuilding?.(spec.id);
          },
        });
        bldgBtns.set(spec.id, b);
        bldgGroup.append(b);
      }
      applyBldgCat();
      const btnRotBldg = el('button.btn.sm', {
        type: 'button', text: 'Rotate (R)',
        onclick: () => {
          if (app.activeTool?.id !== 'cityBuilding') app.setTool('cityBuilding');
          app.activeTool?.rotate?.();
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
              if (item.label.toLowerCase().includes(searchQuery) || item.desc.toLowerCase().includes(searchQuery) || item.id.toLowerCase().includes(searchQuery)) {
                items.push(item);
              }
            }
          }
        } else {
          const tab = CONSTRUCTION_HUB_TABS.find((t) => t.id === activeTab);
          items = tab?.tools || [];
        }
        for (const item of items) {
          const card = el('button.build-card', {
            type: 'button', title: item.desc,
            onclick: () => { app.setTool(item.id); app.ui?.refreshToolbar?.(); },
          }, el('span.build-card-title', { text: item.label }), el('span.build-card-desc', { text: item.desc }));
          toolCards.set(item.id, card);
          toolPanel.append(card);
        }
      };

      // Active Crews panel
      const crewsPanel = el('div');
      const summary = el('div.small.muted', { style: { marginBottom: '6px' } });
      const filterRow = el('div.btn-row', { style: { marginBottom: '6px' } });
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
      const crewInfo = el('div.small.muted', { style: { marginTop: '6px' } });
      crewsPanel.append(summary, filterRow, heading('Active & paused jobs'), jobList, crewInfo);

      const renderTabVisibility = () => {
        for (const [id, b] of tabBtns) b.classList.toggle('active', id === activeTab);
        const isCrews = activeTab === 'crews';
        const showCityBldg = activeTab === 'city' || app.activeTool?.id === 'cityBuilding';
        const showOpts = activeTab === 'roads' || activeTab === 'rail' || showCityBldg;
        bldgGroup.style.display = showCityBldg ? '' : 'none';
        elevGroup.style.display = (activeTab === 'roads' || activeTab === 'rail') ? '' : 'none';
        shapeGroup.style.display = (activeTab === 'roads' || activeTab === 'rail') ? '' : 'none';
        if (showCityBldg) {
          const curB = app.activeTool?.id === 'cityBuilding' ? app.activeTool.getBuilding?.() : null;
          for (const [bid, btn] of bldgBtns) {
            btn.classList.toggle('active', curB === bid);
            const unlocked = typeof app.game?.isBuildingUnlocked === 'function' ? app.game.isBuildingUnlocked(bid) : true;
            btn.style.opacity = unlocked ? '' : '0.5';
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
        cbStaged.checked = !!getSetting(state, 'stagedConstruction');
        cbCong.checked = !!getSetting(state, 'congestionRouting');
        btnHeat.classList.toggle('active', !!(app.renderer?.overlay?.trafficHeat));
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

        const curTool = app.activeTool;
        const curToolId = curTool?.id || null;
        for (const [id, card] of toolCards) card.classList.toggle('active', id === curToolId);

        // Sync contextual road/rail build options bar with active lineDrag tool
        const opts = curTool && typeof curTool.getOptions === 'function' ? curTool.getOptions() : null;
        for (const [m, b] of elevBtns) b.classList.toggle('active', !!(opts && opts.railMode === m));
        for (const [sh, b] of shapeBtns) b.classList.toggle('active', !!(opts && opts.shape === sh));
        btnStreet.classList.toggle('active', !!(opts && opts.layer === 'road' && !opts.highway));
        btnHwy.classList.toggle('active', !!(opts && opts.layer === 'road' && opts.highway));
        const year = state.date?.year || 1950;
        RAIL_SELECTOR.forEach((tier) => {
          const b = railTierBtns.get(tier);
          if (!b) return;
          const avail = trackTypeAvailable(selectorTrack(tier), year, state);
          b.disabled = !avail;
          b.classList.toggle('active', !!(opts && opts.layer === 'rail' && opts.railSel === tier));
        });

        if (activeTab !== 'crews') return;
        setText(summary, `Active: ${jobs.length} · Completed: ${completed} · Canceled: ${canceled}`);
        const visible = crewFilter === 'all' ? jobs : jobs.filter((j) => j.kind === crewFilter);

        listOrEmpty(jobList, visible, (j) => `cj${j.id}`,
          () => el('div.list-row', null,
            el('span.name'),
            el('span.mono.num'),
            el('button.btn.sm', { type: 'button', text: 'Go' }),
            el('button.btn.sm', { type: 'button', text: 'Pause' }),
            el('button.btn.sm', { type: 'button', text: 'Rush' }),
            el('button.btn.sm', { type: 'button', text: 'Cancel' })),
          (row, j) => {
            const pct = Math.round((j.progress || 0) * 100);
            const crewNames = (j.workers || []).map((w) => CONSTRUCTION_VEHICLES[w.vehicleType]?.name || w.vehicleType).join(', ');
            row.title = `Crew: ${crewNames} · Phase: ${j.phase}`;
            setText(row.children[0], `[${CONSTRUCTION_JOB_PROFILES[j.kind]?.label || j.kind}] ${j.label} · ${j.phase}`);
            setText(row.children[1], `${pct}% · ${money(j.cost || 0)}`);
            row.children[2].onclick = () => app.centerOn(Math.round((j.x0 + j.x1) / 2), Math.round((j.y0 + j.y1) / 2));
            setText(row.children[3], j.status === 'paused' ? 'Resume' : 'Pause');
            row.children[3].onclick = () => app.exec(() => j.status === 'paused' ? app.game.resumeConstructionJob(j.id) : app.game.pauseConstructionJob(j.id));
            row.children[4].onclick = () => app.exec(() => app.game.rushConstructionJob(j.id));
            row.children[5].onclick = () => app.exec(() => app.game.cancelConstructionJob(j.id));
          }, 'No active construction jobs (enable Staged crews above and drag road/rail)');

        const activeCrew = visible.reduce((a, j) => a + (j.workers ? j.workers.length : 0), 0);
        setText(crewInfo, `Deployed construction vehicles: ${activeCrew} (pavers, rollers, cranes, pile drivers, track layers, tampers, excavators)`);
      };
    },
  });
}
