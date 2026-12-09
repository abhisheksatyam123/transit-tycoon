/**
 * Glassmorphic Command Palette (Ctrl+K) — pure UI module.
 * Never mutates simulation state directly; all actions delegate to existing `app` hooks.
 */
import { el, clear } from './dom.js';
import { nextFocusIndex } from './modal.js';
import { money } from './format.js';
import { CITY_BUILDINGS } from '../config/cityBuildings.js';
import { visibleMinimapLenses, MINIMAP_LENS_LABELS } from './minimapLenses.js';
import { toggleUtilityOverlay } from '../renderer/layers/utilityOverlays.js';
import { buildAnalyticsCsv, buildAnalyticsJsonReport, downloadTextFile } from './analyticsExport.js';
import { SCENARIOS } from '../simulation/scenarios/index.js';

/** Canonical window entries indexed by the command palette. */
const PALETTE_WINDOWS = [
  { id: 'cityAnalytics', title: 'Analytics', subtitle: 'City KPIs, population & economy charts', keywords: ['window', 'analytics', 'kpi', 'stats', 'charts', 'city'] },
  { id: 'trade', title: 'Customs & Trade', subtitle: 'Hard currency, export & import prices, trade balance (Customs setting)', keywords: ['window', 'customs', 'trade', 'export', 'import', 'prices', 'currency'] },
  { id: 'budget', title: 'State Budget', subtitle: 'Monthly ledger, wages, retail, loans in both currencies (State budget setting)', keywords: ['window', 'budget', 'state', 'wages', 'ledger', 'loan', 'bankrupt'] },
  { id: 'supplyChain', title: 'Supply & Tech', subtitle: 'Supply chain stockpiles, factories & research tree', keywords: ['window', 'supply', 'tech', 'research', 'r&d', 'chain', 'science'] },
  { id: 'simWorkers', title: 'Parallel Workers', subtitle: 'Background worker threads & simulation telemetry', keywords: ['window', 'workers', 'parallel', 'threads', 'performance'] },
  { id: 'construction', title: 'Construction Hub', subtitle: 'Build roads, zones, depots & city buildings', keywords: ['window', 'construction', 'hub', 'build', 'city', 'buildings'] },
  { id: 'goals', title: 'Goals', subtitle: 'Active milestones, objectives & rewards', keywords: ['window', 'goals', 'objectives', 'milestones', 'quests'] },
  { id: 'finances', title: 'Finances', subtitle: 'Company income, expenses, loans & balance sheet', keywords: ['window', 'finances', 'money', 'budget', 'loan', 'bank'] },
  { id: 'vehicles', title: 'Vehicles', subtitle: 'Fleet list for trains, buses, trucks, ships & aircraft', keywords: ['window', 'vehicles', 'fleet', 'trains', 'buses', 'trucks'] },
];

const LENS_KEYWORDS = {
  default: ['minimap', 'lens', 'map', 'default', 'terrain', 'overview'],
  metro: ['minimap', 'lens', 'metro', 'rail', 'transit', 'subway', 'lines'],
  zones: ['minimap', 'lens', 'zones', 'zoning', 'residential', 'commercial', 'industrial'],
  environment: ['minimap', 'lens', 'env', 'environment', 'noise', 'pollution', 'ecology'],
};

const UTILITY_LENS_ENTRIES = [
  { id: 'power', title: 'Power Grid Lens (Alt+1)', subtitle: 'Toggle power coverage, plants & blackouts overlay', keywords: ['lens', 'overlay', 'utility', 'power', 'electric', 'grid', 'blackout', 'alt+1'] },
  { id: 'water', title: 'Water & Sewage Lens (Alt+2)', subtitle: 'Toggle water supply, dry sites & sewage overlay', keywords: ['lens', 'overlay', 'utility', 'water', 'sewage', 'pipe', 'plumbing', 'alt+2'] },
  { id: 'storage', title: 'Storage Backpressure Lens (Alt+3)', subtitle: 'Toggle storage fill levels & full silos overlay', keywords: ['lens', 'overlay', 'utility', 'storage', 'backpressure', 'warehouse', 'silo', 'alt+3'] },
  { id: 'workforce', title: 'Workforce Lens (Alt+4)', subtitle: 'Toggle workforce & commuter staffing coverage overlay', keywords: ['lens', 'overlay', 'utility', 'workforce', 'workers', 'staffing', 'jobs', 'alt+4'] },
  { id: 'deposits', title: 'Resource Deposits Lens (Alt+5)', subtitle: 'Toggle geological deposits (ore, coal, oil, gravel, timber) overlay', keywords: ['lens', 'overlay', 'utility', 'deposits', 'resources', 'ore', 'coal', 'oil', 'geology', 'alt+5'] },
  { id: 'heating', title: 'Heating Lens (Alt+6)', subtitle: 'Toggle district heating coverage & winter thermal overlay', keywords: ['lens', 'overlay', 'utility', 'heating', 'heat', 'thermal', 'winter', 'boiler', 'alt+6'] },
];

/**
 * Open a named window via `app.open` (or `app.openWindow` fallback), and unshade if already open.
 * @param {any} app
 * @param {string} windowId
 */
function openAppWindow(app, windowId) {
  if (!app) return;
  const existing = app.wm?.windows?.get?.(windowId);
  if (existing?.shaded && typeof existing.setShaded === 'function') {
    existing.setShaded(false);
  }
  if (typeof app.open === 'function') app.open(windowId);
  else if (typeof app.openWindow === 'function') app.openWindow(windowId);
}

/**
 * Jump camera to a map tile via `app.renderer.camera.centerOn` (or `app.centerOn` fallback).
 * @param {any} app
 * @param {number} x
 * @param {number} y
 */
function jumpCameraTo(app, x, y) {
  if (!app || !Number.isFinite(x) || !Number.isFinite(y)) return;
  if (typeof app.renderer?.camera?.centerOn === 'function') {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const tile = typeof app.game?.inBounds === 'function' && app.game.inBounds(rx, ry)
      ? app.game.tile?.(rx, ry)
      : null;
    if (tile && Number.isFinite(tile.height)) {
      app.renderer.camera.centerOn(x, y, tile.height);
    } else {
      app.renderer.camera.centerOn(x, y);
    }
  } else if (typeof app.centerOn === 'function') {
    app.centerOn(x, y);
  }
}

/**
 * Resolve `{ x, y }` coordinates for a town or station record.
 * @param {any} entity
 * @returns {{x:number, y:number}|null}
 */
function resolveCoords(entity) {
  if (!entity || typeof entity !== 'object') return null;
  if (Number.isFinite(entity.x) && Number.isFinite(entity.y)) {
    return { x: entity.x, y: entity.y };
  }
  if (Array.isArray(entity.tiles) && entity.tiles.length > 0) {
    const t = entity.tiles[0];
    if (t && Number.isFinite(t.x) && Number.isFinite(t.y)) {
      return { x: t.x, y: t.y };
    }
  }
  return null;
}

/**
 * Collect deterministic command palette items from the live `app` context and building catalog.
 * Pure read-only builder — never mutates simulation state.
 *
 * @param {any} app
 * @returns {Array<{id:string, category:string, title:string, subtitle:string, keywords:string[], run:()=>void}>}
 */
export function collectCommandPaletteItems(app) {
  /** @type {Array<{id:string, category:string, title:string, subtitle:string, keywords:string[], run:()=>void}>} */
  const items = [];

  // 1. Windows
  for (let i = 0; i < PALETTE_WINDOWS.length; i++) {
    const w = PALETTE_WINDOWS[i];
    items.push({
      id: `window:${w.id}`,
      category: 'Window',
      title: w.title,
      subtitle: w.subtitle,
      keywords: w.keywords.slice(),
      run: () => openAppWindow(app, w.id),
    });
  }

  if (app?.game?.isEditor?.()) {
    items.push({
      id: 'window:scenarioEditor',
      category: 'Window',
      title: 'Scenario Editor',
      subtitle: 'Open the Scenario Editor window (Terrain, Cities & Industry, Publish)',
      keywords: ['window', 'scenario', 'editor', 'terrain', 'towns', 'industries', 'publish', 'map'],
      run: () => openAppWindow(app, 'scenarioEditor'),
    });
  }

  // 1b. Core Build Tools & Workflows
  items.push(
    {
      id: 'tool:roadBuilder',
      category: 'Tool',
      title: 'Road Builder',
      subtitle: 'Build streets, highways, bridges, tunnels, curves & roundabouts',
      keywords: ['tool', 'build', 'road', 'roads', 'street', 'highway', 'bridge', 'curved', 'curve', 'tunnel', 'roundabout', 'interchange', 'grid', 'lanes', 'builder'],
      run: () => {
        if (typeof app?.setTool === 'function' && app?.tool?.id !== 'road') {
          app.setTool('road');
        }
        openAppWindow(app, 'roadBuilder');
      },
    },
    {
      id: 'tool:railBuilder',
      category: 'Tool',
      title: 'Rail Builder',
      subtitle: 'Build rail, electric, monorail & maglev tracks, bridges, tunnels & curves',
      keywords: ['tool', 'build', 'rail', 'track', 'tracks', 'train', 'railway', 'electric', 'monorail', 'maglev', 'bridge', 'curved', 'curve', 'tunnel', 'signal', 'builder'],
      run: () => {
        if (typeof app?.setTool === 'function' && app?.tool?.id !== 'rail') {
          app.setTool('rail');
        }
        openAppWindow(app, 'railBuilder');
      },
    },
    {
      id: 'tool:undoLastBuild',
      category: 'Tool',
      title: 'Undo Last Build',
      subtitle: 'Revert the last road, rail, or prefab build (Ctrl+Z)',
      keywords: ['undo', 'revert', 'back', 'ctrl+z', 'cancel', 'refund', 'last', 'build'],
      run: () => {
        const fn = app?.game?.undoLastBuild;
        if (typeof fn !== 'function') {
          app?.toast?.('Undo build is unavailable', 'warn');
          return;
        }
        try {
          const res = fn.call(app.game);
          if (res?.ok) {
            const refund = Number.isFinite(res.refunded) && res.refunded > 0
              ? ` (+${money(res.refunded)})`
              : '';
            app?.toast?.(`Undid ${res.label || 'last build'}${refund}`, 'good');
          } else {
            app?.toast?.(res?.error || 'Nothing to undo', 'warn');
          }
        } catch (err) {
          app?.toast?.(err?.message || 'Could not undo last build', 'warn');
        }
      },
    },
    {
      id: 'tool:junctionInspector',
      category: 'Tool',
      title: 'Junction Inspector',
      subtitle: 'Inspect intersections, tune signal phases, protected lefts & turn rules',
      keywords: ['tool', 'junction', 'intersection', 'inspector', 'lights', 'signals', 'turns', 'phases', 'roundabout', 'green-wave'],
      run: () => {
        if (typeof app?.setTool === 'function' && app?.tool?.id !== 'junctionInspector') {
          app.setTool('junctionInspector');
        }
      },
    },
    {
      id: 'tool:routeWizard',
      category: 'Tool',
      title: 'Quick Route Wizard',
      subtitle: 'Set up a bus, truck, or train route in one guided flow',
      keywords: ['tool', 'route', 'line', 'bus line', 'train line', 'orders', 'launch', 'wizard', 'bus', 'truck', 'train', 'quick'],
      run: () => openAppWindow(app, 'routeWizard'),
    },
    {
      id: 'tool:buildingCatalog',
      category: 'Tool',
      title: 'City Building Catalog',
      subtitle: 'Browse and place civic services, utilities, culture & housing',
      keywords: ['tool', 'build', 'building', 'buildings', 'catalog', 'city', 'civic', 'stadium', 'solar', 'fire station', 'police', 'university', 'hotel', 'hospital', 'utilities', 'services', 'culture'],
      run: () => {
        if (typeof app?.setTool === 'function' && app?.tool?.id !== 'cityBuilding') {
          app.setTool('cityBuilding');
        }
        openAppWindow(app, 'buildingCatalog');
      },
    },
    {
      id: 'tool:utility_link',
      category: 'Tool',
      title: 'Utility Corridor',
      subtitle: 'Drag power lines, water pipes & heating pipes (X cycles, R removes)',
      keywords: ['tool', 'build', 'utility', 'corridor', 'power', 'line', 'pylon', 'water', 'pipe', 'heating', 'thermal', 'utility_link'],
      run: () => {
        if (typeof app?.setTool === 'function' && app?.tool?.id !== 'utility_link') {
          app.setTool('utility_link');
        }
      },
    },
    {
      id: 'tool:conduit',
      category: 'Tool',
      title: 'Factory Conduit',
      subtitle: 'Connect factories with bulk conveyor belts or fluid pipelines (X cycles, R removes)',
      keywords: ['tool', 'build', 'conduit', 'factory', 'conveyor', 'belt', 'pipeline', 'pipe', 'transfer', 'cargo'],
      run: () => {
        if (typeof app?.setTool === 'function' && app?.tool?.id !== 'conduit') {
          app.setTool('conduit');
        }
      },
    },
  );

  // 2. Minimap Lenses
  const lenses = visibleMinimapLenses(); // metro lens only while its feature flag is on
  for (let i = 0; i < lenses.length; i++) {
    const lensId = lenses[i];
    const label = MINIMAP_LENS_LABELS[lensId] || lensId;
    items.push({
      id: `lens:${lensId}`,
      category: 'Lens',
      title: label,
      subtitle: `Switch minimap lens to ${label}`,
      keywords: (LENS_KEYWORDS[lensId] || ['minimap', 'lens', lensId]).slice(),
      run: () => {
        if (!app) return;
        if (typeof app.minimapLensBar?.setLens === 'function') {
          app.minimapLensBar.setLens(lensId);
        }
        if (app.minimap) {
          app.minimap.lens = lensId;
          if ('_key' in app.minimap) app.minimap._key = null;
          if ('lastBase' in app.minimap) app.minimap.lastBase = -Infinity;
        }
        if (typeof app.onMinimapLensChange === 'function') {
          app.onMinimapLensChange(lensId);
        }
      },
    });
  }

  // 2b. Utility Lenses (Alt+1..Alt+6)
  for (let i = 0; i < UTILITY_LENS_ENTRIES.length; i++) {
    const u = UTILITY_LENS_ENTRIES[i];
    items.push({
      id: `utilityLens:${u.id}`,
      category: 'Lens',
      title: u.title,
      subtitle: u.subtitle,
      keywords: u.keywords.slice(),
      run: () => {
        if (!app?.renderer) return;
        if (u.id === 'deposits') {
          if (!app.renderer.overlay) app.renderer.overlay = {};
          app.renderer.overlay.deposits = !app.renderer.overlay.deposits;
        }
        toggleUtilityOverlay(app.renderer, u.id);
        app.lensDock?.sync?.();
      },
    });
  }

  // 3. All CITY_BUILDINGS
  for (let i = 0; i < CITY_BUILDINGS.length; i++) {
    const b = CITY_BUILDINGS[i];
    const parts = [b.category, `${b.w}x${b.h}`];
    if (Number.isFinite(b.cost)) parts.push(`$${b.cost.toLocaleString('en-US')}`);
    if (b.pop > 0) parts.push(`Pop +${b.pop}`);
    if (b.jobs > 0) parts.push(`Jobs +${b.jobs}`);
    const kw = ['building', 'build', 'place', b.id, b.category, `${b.w}x${b.h}`];
    if (b.style) kw.push(b.style);
    if (b.industryKind) kw.push(b.industryKind);

    items.push({
      id: `building:${b.id}`,
      category: 'Building',
      title: b.name,
      subtitle: parts.join(' · '),
      keywords: kw,
      run: () => {
        if (typeof app?.setTool === 'function') {
          app.tools?.cityBuilding?.setBuilding?.(b.id);
          app.setTool('cityBuilding', { buildingId: b.id });
        } else {
          openAppWindow(app, 'construction');
        }
      },
    });
  }

  const state = app?.game?.state || app?.state || null;

  // 4. Towns (sorted deterministically by name, then id)
  const rawTowns = Array.isArray(state?.towns) ? state.towns : [];
  const towns = rawTowns
    .map((t, idx) => ({ t, idx, coords: resolveCoords(t) }))
    .filter((entry) => entry.coords !== null)
    .sort((a, b) => {
      const na = String(a.t.name || '');
      const nb = String(b.t.name || '');
      return na.localeCompare(nb) || String(a.t.id ?? a.idx).localeCompare(String(b.t.id ?? b.idx));
    });

  for (let i = 0; i < towns.length; i++) {
    const { t, idx, coords } = towns[i];
    const name = String(t.name || `Town ${t.id ?? idx + 1}`);
    const popStr = Number.isFinite(t.population) ? `Pop ${t.population.toLocaleString('en-US')} · ` : '';
    items.push({
      id: `town:${t.id ?? idx}`,
      category: 'Town',
      title: name,
      subtitle: `${popStr}Jump to (${Math.round(coords.x)}, ${Math.round(coords.y)})`,
      keywords: ['town', 'city', 'jump', 'camera', name.toLowerCase()],
      run: () => jumpCameraTo(app, coords.x, coords.y),
    });
  }

  // 5. Stations (sorted deterministically by name, then id)
  const rawStations = Array.isArray(state?.stations) ? state.stations : [];
  const stations = rawStations
    .map((st, idx) => ({ st, idx, coords: resolveCoords(st) }))
    .filter((entry) => entry.coords !== null && entry.st.kind !== 'waypoint')
    .sort((a, b) => {
      const na = String(a.st.name || '');
      const nb = String(b.st.name || '');
      return na.localeCompare(nb) || String(a.st.id ?? a.idx).localeCompare(String(b.st.id ?? b.idx));
    });

  for (let i = 0; i < stations.length; i++) {
    const { st, idx, coords } = stations[i];
    const name = String(st.name || `Station ${st.id ?? idx + 1}`);
    const kindLabel = st.kind ? `${st.kind} station` : 'Station';
    const kw = ['station', 'stop', 'transit', 'jump', 'camera', name.toLowerCase()];
    if (st.kind) kw.push(String(st.kind).toLowerCase());
    items.push({
      id: `station:${st.id ?? idx}`,
      category: 'Station',
      title: name,
      subtitle: `${kindLabel} · Jump to (${Math.round(coords.x)}, ${Math.round(coords.y)})`,
      keywords: kw,
      run: () => jumpCameraTo(app, coords.x, coords.y),
    });
  }

  // 6. Quick Actions
  items.push(
    {
      id: 'action:autoSpaceAllBunchedLines',
      category: 'Actions',
      title: 'Auto-Space All Bunched Lines',
      subtitle: 'Even out headway spacing across all bunched transit lines',
      keywords: ['action', 'auto-space', 'autospace', 'headway', 'bunched', 'lines', 'spacing', 'transit', 'vehicles'],
      run: () => {
        const fn = app?.game?.autoSpaceAllBunchedLines;
        if (typeof fn !== 'function') {
          app?.toast?.('Auto-space bunched lines is unavailable', 'warn');
          return;
        }
        try {
          const res = fn.call(app.game);
          if (res && res.ok === false) {
            app?.toast?.(res.error || 'Could not auto-space lines', 'warn');
            return;
          }
          const linesSpaced = Number.isFinite(res?.linesSpaced)
            ? res.linesSpaced
            : (typeof res === 'number'
              ? res
              : (Number.isFinite(res?.spaced) ? res.spaced : (Number.isFinite(res?.count) ? res.count : 0)));
          const vehiclesSpaced = Number.isFinite(res?.vehiclesSpaced) ? res.vehiclesSpaced : 0;
          const lineWord = linesSpaced === 1 ? 'line' : 'lines';
          const vehWord = vehiclesSpaced === 1 ? 'vehicle' : 'vehicles';
          const msg = linesSpaced > 0 || vehiclesSpaced > 0
            ? `Auto-spaced ${linesSpaced} ${lineWord} (${vehiclesSpaced} ${vehWord})`
            : 'No bunched lines to space (0 lines, 0 vehicles)';
          app?.toast?.(msg, linesSpaced > 0 ? 'good' : 'info');
        } catch (err) {
          app?.toast?.(err?.message || 'Failed to auto-space bunched lines', 'warn');
        }
      },
    },
    {
      id: 'action:exportAnalyticsCsv',
      category: 'Actions',
      title: 'Export Analytics CSV',
      subtitle: 'Download city telemetry history as CSV',
      keywords: ['action', 'export', 'analytics', 'csv', 'download', 'telemetry', 'spreadsheet'],
      run: () => {
        const csv = buildAnalyticsCsv(app?.game?.state);
        downloadTextFile('transit-tycoon-analytics.csv', csv, 'text/csv;charset=utf-8');
        app?.toast?.('Exported analytics CSV', 'good');
      },
    },
    {
      id: 'action:exportAnalyticsJson',
      category: 'Actions',
      title: 'Export Analytics JSON',
      subtitle: 'Download full city telemetry & headway report as JSON',
      keywords: ['action', 'export', 'analytics', 'json', 'download', 'telemetry', 'report'],
      run: () => {
        const report = buildAnalyticsJsonReport(app?.game?.state);
        downloadTextFile('transit-tycoon-analytics.json', JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
        app?.toast?.('Exported analytics JSON report', 'good');
      },
    },
    {
      id: 'action:inspectActiveCityEvent',
      category: 'Actions',
      title: 'Inspect Active City Event',
      subtitle: 'Show currently active city-wide event and effects',
      keywords: ['action', 'inspect', 'city', 'event', 'active', 'festival', 'blizzard', 'expo', 'boom'],
      run: () => {
        const ev = app?.game?.getActiveCityEvent?.() || null;
        if (ev && (ev.name || ev.description)) {
          const title = ev.icon ? `${ev.icon} ${ev.name || 'City Event'}` : (ev.name || 'City Event');
          const msg = ev.description ? `${title} — ${ev.description}` : title;
          app?.toast?.(msg, 'info');
        } else {
          app?.toast?.('No active city event', 'info');
        }
      },
    },
  );

  // 7. Scenarios (all non-random scenarios from SCENARIOS registry)
  for (let i = 0; i < SCENARIOS.length; i++) {
    const sc = SCENARIOS[i];
    if (!sc || sc.id === 'random') continue;
    items.push({
      id: `scenario:${sc.id}`,
      category: 'Scenarios',
      title: `Launch Scenario: ${sc.name}`,
      subtitle: sc.description || `Launch ${sc.name}`,
      keywords: ['scenario', 'map', sc.id, sc.name],
      run: () => {
        if (typeof app?.loadScenario === 'function') {
          app.loadScenario(sc.id);
          return;
        }
        if (typeof app?.newGame === 'function') {
          app?.toast?.(`Switching to ${sc.name}...`, 'info');
          const res = app.newGame({ ...(sc.defaults || {}), scenario: sc.id, seed: sc.defaults?.seed ?? 1 });
          if (res && typeof res.catch === 'function') {
            res.catch((err) => {
              app?.toast?.(err?.message || `Failed to launch ${sc.name}`, 'warn');
            });
          }
          return;
        }
        if (typeof app?.openTitleMenu === 'function') {
          app.openTitleMenu();
        } else {
          openAppWindow(app, 'newGame');
        }
        app?.toast?.(`Switching to ${sc.name}...`, 'info');
      },
    });
  }

  return items;
}

/**
 * Filter and rank command palette items using case-insensitive token matching,
 * exact/prefix/title boosts, and deterministic tie-breaking.
 *
 * @template {{id?:string, category?:string, title?:string, subtitle?:string, keywords?:string[]}} T
 * @param {T[]} items
 * @param {string} [query='']
 * @param {number} [limit=14]
 * @returns {T[]}
 */
export function filterCommandItems(items, query = '', limit = 14) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const max = Math.max(0, Number.isFinite(limit) ? Math.floor(limit) : 14);
  if (max === 0) return [];

  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return items.slice(0, max);

  const tokens = q.split(/\s+/).filter(Boolean);
  /** @type {Array<{item:T, score:number, title:string, id:string, idx:number}>} */
  const scored = [];

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    if (!item) continue;
    const title = String(item.title ?? '').toLowerCase();
    const category = String(item.category ?? '').toLowerCase();
    const subtitle = String(item.subtitle ?? '').toLowerCase();
    const kw = Array.isArray(item.keywords)
      ? item.keywords.join(' ').toLowerCase()
      : String(item.keywords ?? '').toLowerCase();
    const haystack = `${title} ${category} ${subtitle} ${kw}`;

    let allMatch = true;
    for (let t = 0; t < tokens.length; t++) {
      if (!haystack.includes(tokens[t])) {
        allMatch = false;
        break;
      }
    }
    if (!allMatch) continue;

    let score = 0;
    const titleWords = title.split(/[\s\-_/&]+/).filter(Boolean);

    // Whole-query boosts
    if (title === q) score += 1000;
    else if (title.startsWith(q)) score += 500;
    else if (titleWords.some((w) => w.startsWith(q))) score += 300;
    else if (title.includes(q)) score += 200;

    // Per-token boosts
    for (let t = 0; t < tokens.length; t++) {
      const tok = tokens[t];
      if (title === tok) score += 140;
      else if (title.startsWith(tok)) score += 90;
      else if (titleWords.some((w) => w.startsWith(tok))) score += 60;
      else if (title.includes(tok)) score += 35;
      else if (category === tok || category.startsWith(tok)) score += 20;
      else if (subtitle.includes(tok)) score += 12;
      else score += 6;
    }

    scored.push({
      item,
      score,
      title,
      id: String(item.id ?? ''),
      idx,
    });
  }

  scored.sort((a, b) => (
    (b.score - a.score) ||
    (a.title.length - b.title.length) ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id) ||
    (a.idx - b.idx)
  ));

  return scored.slice(0, max).map((s) => s.item);
}

/**
 * Safely empty a container element in both browser DOM and minimal headless mock DOMs.
 * @param {any} node
 */
function clearChildren(node) {
  if (!node) return;
  if (node.firstChild) {
    clear(node);
  }
  if (Array.isArray(node.children) && node.children.length > 0) {
    while (node.children.length > 0) {
      const ch = node.children[node.children.length - 1];
      if (typeof node.removeChild === 'function') node.removeChild(ch);
      else node.children.pop();
    }
  }
}

/**
 * Create and mount the Glassmorphic Command Palette modal overlay.
 * Safe in headless Node tests with mock DOM.
 *
 * @param {any} app
 * @param {HTMLElement|null} [hostEl]
 * @returns {{el:HTMLElement, open:(initialQuery?:string)=>void, close:()=>void, toggle:()=>boolean, isOpen:()=>boolean, destroy:()=>void}}
 */
export function createCommandPalette(app, hostEl = null) {
  let opened = false;
  let allItems = [];
  let visibleItems = [];
  let activeIndex = 0;
  /** @type {HTMLElement[]} */
  let rowEls = [];
  /** @type {HTMLElement|null} */
  let prevFocus = null;

  const input = /** @type {HTMLInputElement} */ (el('input.cmd-palette-input', {
    type: 'text',
    placeholder: 'Search windows, tools, actions, lenses, buildings, towns, stations…',
    'aria-label': 'Search commands',
    autocomplete: 'off',
  }));

  const kbdHint = el('span.cmd-palette-kbd', { text: 'ESC' });
  const header = el('div.cmd-palette-header', null, input, kbdHint);
  const listEl = el('div.cmd-palette-list', { role: 'listbox', 'aria-label': 'Command palette results' });
  const footer = el('div.cmd-palette-footer', { text: '↑↓ Navigate · Enter Run · Esc Close' });
  const panel = el('div.cmd-palette', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Command Palette' }, header, listEl, footer);

  const backdrop = el('div.cmd-palette-backdrop', {
    'aria-hidden': 'true',
    style: { display: 'none' },
  }, panel);

  function updateActiveRow() {
    for (let i = 0; i < rowEls.length; i++) {
      const row = rowEls[i];
      const isActive = i === activeIndex;
      row.classList?.toggle?.('is-active', isActive);
      row.setAttribute?.('aria-selected', isActive ? 'true' : 'false');
      if (isActive && typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function executeIndex(idx) {
    const item = visibleItems[idx];
    if (!item) return false;
    close();
    if (typeof item.run === 'function') item.run();
    return true;
  }

  function renderResults() {
    visibleItems = filterCommandItems(allItems, input.value || '', 14);
    if (activeIndex >= visibleItems.length) activeIndex = 0;
    clearChildren(listEl);
    rowEls = [];

    if (visibleItems.length === 0) {
      const empty = el('div.cmd-palette-empty', { text: 'No matching commands' });
      listEl.appendChild(empty);
      return;
    }

    for (let i = 0; i < visibleItems.length; i++) {
      const item = visibleItems[i];
      const badge = el('span.cmd-palette-cat', { text: item.category });
      const titleEl = el('span.cmd-palette-title', { text: item.title });
      const subEl = el('span.cmd-palette-sub', { text: item.subtitle || '' });
      const textWrap = el('div.cmd-palette-text', null, titleEl, subEl);
      const row = el('button.cmd-palette-item', {
        type: 'button',
        role: 'option',
        'data-index': String(i),
        'aria-selected': i === activeIndex ? 'true' : 'false',
        onclick: () => executeIndex(i),
        onmouseenter: () => {
          activeIndex = i;
          updateActiveRow();
        },
      }, badge, textWrap);
      if (i === activeIndex) row.classList?.add?.('is-active');
      rowEls.push(row);
      listEl.appendChild(row);
    }
  }

  function onInput() {
    activeIndex = 0;
    renderResults();
  }

  const handledEvents = new WeakSet();

  function onKeyDown(e) {
    if (!opened || !e) return;
    if (typeof e === 'object' && handledEvents.has(e)) return;
    const key = e.key;
    if (key === 'ArrowDown') {
      if (typeof e === 'object') handledEvents.add(e);
      e.preventDefault?.();
      e.stopPropagation?.();
      if (visibleItems.length > 0) {
        activeIndex = (activeIndex + 1) % visibleItems.length;
        updateActiveRow();
      }
    } else if (key === 'ArrowUp') {
      if (typeof e === 'object') handledEvents.add(e);
      e.preventDefault?.();
      e.stopPropagation?.();
      if (visibleItems.length > 0) {
        activeIndex = (activeIndex - 1 + visibleItems.length) % visibleItems.length;
        updateActiveRow();
      }
    } else if (key === 'Enter') {
      if (typeof e === 'object') handledEvents.add(e);
      e.preventDefault?.();
      e.stopPropagation?.();
      executeIndex(activeIndex);
    } else if (key === 'Tab') {
      if (typeof e === 'object') handledEvents.add(e);
      e.preventDefault?.();
      e.stopPropagation?.();
      const focusables = [input, ...rowEls];
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const curIdx = focusables.indexOf(/** @type {any} */ (activeEl));
      const nextIdx = nextFocusIndex(focusables.length, curIdx, !!e.shiftKey);
      const nextEl = focusables[nextIdx];
      if (nextEl && typeof nextEl.focus === 'function') nextEl.focus({ preventScroll: true });
      if (nextIdx > 0) {
        activeIndex = nextIdx - 1;
        updateActiveRow();
      }
    } else if (key === 'Escape') {
      if (typeof e === 'object') handledEvents.add(e);
      e.preventDefault?.();
      e.stopPropagation?.();
      close();
    } else if ((e.ctrlKey || e.metaKey) && String(key || '').toLowerCase() === 'k') {
      if (typeof e === 'object') handledEvents.add(e);
      e.preventDefault?.();
      e.stopPropagation?.();
      close();
    } else {
      if (typeof e === 'object') handledEvents.add(e);
      e.stopPropagation?.();
    }
  }

  function onWindowKeyDown(e) {
    if (!opened || !e) return;
    if (typeof e === 'object' && handledEvents.has(e)) return;
    if (e.key === 'Escape') {
      if (typeof e === 'object') handledEvents.add(e);
      e.preventDefault?.();
      e.stopPropagation?.();
      close();
    } else if (e.key === 'Tab') {
      onKeyDown(e);
    }
  }

  function onFocusIn(e) {
    if (!opened || !e) return;
    const target = e.target;
    if (panel && typeof panel.contains === 'function' && target && !panel.contains(target)) {
      if (typeof input.focus === 'function') input.focus({ preventScroll: true });
    }
  }

  function onBackdropClick(e) {
    if (e && e.target === backdrop) close();
  }

  input.addEventListener?.('input', onInput);
  panel.addEventListener?.('keydown', onKeyDown, true);
  input.addEventListener?.('keydown', onKeyDown);
  backdrop.addEventListener?.('click', onBackdropClick);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('focusin', onFocusIn, true);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', onWindowKeyDown, true);
  }

  const host = hostEl || (typeof document !== 'undefined' ? document.body : null);
  if (host) {
    if (typeof host.appendChild === 'function') host.appendChild(backdrop);
    else if (typeof host.append === 'function') host.append(backdrop);
  }

  function open(initialQuery = '') {
    if (!opened) {
      prevFocus = typeof document !== 'undefined' ? /** @type {HTMLElement|null} */ (document.activeElement) : null;
    }
    opened = true;
    app?.quickStart?.markStep?.('open_palette');
    allItems = collectCommandPaletteItems(app);
    input.value = typeof initialQuery === 'string' ? initialQuery : '';
    activeIndex = 0;
    if (backdrop.style) backdrop.style.display = 'flex';
    backdrop.classList?.add?.('is-open');
    backdrop.setAttribute?.('aria-hidden', 'false');
    renderResults();
    if (typeof input.focus === 'function') input.focus({ preventScroll: true });
  }

  function close() {
    if (!opened) return;
    opened = false;
    if (backdrop.style) backdrop.style.display = 'none';
    backdrop.classList?.remove?.('is-open');
    backdrop.setAttribute?.('aria-hidden', 'true');
    const restore = prevFocus;
    prevFocus = null;
    if (restore && restore.isConnected && typeof restore.focus === 'function') {
      restore.focus({ preventScroll: true });
    }
  }

  function toggle() {
    if (opened) close();
    else open();
    return opened;
  }

  function isOpen() {
    return opened;
  }

  function destroy() {
    close();
    input.removeEventListener?.('input', onInput);
    panel.removeEventListener?.('keydown', onKeyDown, true);
    input.removeEventListener?.('keydown', onKeyDown);
    backdrop.removeEventListener?.('click', onBackdropClick);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('focusin', onFocusIn, true);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', onWindowKeyDown, true);
    }
    if (backdrop.parentNode && typeof backdrop.parentNode.removeChild === 'function') {
      backdrop.parentNode.removeChild(backdrop);
    }
    allItems = [];
    visibleItems = [];
    rowEls = [];
  }

  return {
    el: backdrop,
    open,
    close,
    toggle,
    isOpen,
    destroy,
  };
}
