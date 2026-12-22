/**
 * Supply Chain & Tech Tree window:
 *  - Tab 1 (Supply Chain): grouped Raw Materials / Refined Metals / Finished Goods stockpiles,
 *    net daily flows (+N/d, -N/d), daily export revenue, live Dependency Chain view
 *    (Upstream Producers -> Storage -> Downstream Consumers with shortage/backpressure badges),
 *    and active shortage warnings.
 *  - Tab 2 (Tech Tree & Research): 4-column machined KPI strip, connected Age I-VI milestone
 *    timeline, active research card with shimmer progress & live ETA, and an interactive
 *    5-Tier Tech Tree with dynamic SVG dependency connectors and hover lineage highlighting.
 */
import { el, setText } from '../../core/dom.js';
import { money, num } from '../../core/format.js';
import { kvGrid, heading, listOrEmpty } from '../common.js';
import { BUILDING_RECIPES, SUPPLY_RESOURCE_BY_ID, SUPPLY_RESOURCES } from '../../../config/industry/supplyChain.js';
import { CITY_BUILDING_BY_ID } from '../../../config/city/cityBuildings.js';
import { WAREHOUSE_STORAGE_CAP } from '../../../config/industry/supplyBuildings.js';
import { STORAGE_CAP } from '../../../simulation/industry/supplyChain.js';
import { TECH_AGES } from '../../../config/progression/techTree.js';
import * as techTreeSim from '../../../simulation/progression/techTree.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { localCompanyId } from '../../core/localCompany.js';
import { flowRibbonSvg, gaugeBarSvg, bipolarBarSvg, CHART_PALETTE } from '../../core/svgCharts.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function isManualTownEvolutionBlocked(state) {
  if (typeof techTreeSim.isTownAutoEvolutionBlocked === 'function') {
    return Boolean(techTreeSim.isTownAutoEvolutionBlocked(state));
  }
  if (!state || !(getSetting(state, 'manualTownEvolutionUntilInfoAge') ?? state.settings?.manualTownEvolutionUntilInfoAge)) {
    return false;
  }
  const age = typeof techTreeSim.getCurrentTechAge === 'function' ? techTreeSim.getCurrentTechAge(state) : null;
  return !age || (typeof age.index === 'number' ? age.index < 4 : true);
}

export const SUPPLY_CHAIN_TABS = [
  { id: 'supply', label: 'Supply Chain' },
  { id: 'research', label: 'Tech Tree & Research' },
];

const RESOURCE_GROUPS = [
  { id: 'raw', title: 'Raw Materials', match: new Set(['raw', 'raw_materials', 'mining', 'primary', 'ore']) },
  { id: 'refined', title: 'Refined Metals', match: new Set(['refined', 'refined_metals', 'metals', 'smelting', 'materials', 'intermediate']) },
  { id: 'finished', title: 'Finished Goods', match: new Set(['finished', 'finished_goods', 'goods', 'manufactured', 'consumer', 'tech']) },
];

const DEFAULT_GROUP_BY_ID = {
  iron_ore: 'raw',
  bauxite: 'raw',
  coal: 'raw',
  grain: 'raw',
  wood: 'raw',
  oil: 'raw',
  steel: 'refined',
  aluminum: 'refined',
  aluminium: 'refined',
  concrete: 'refined',
  building_materials: 'refined',
  materials: 'refined',
  cars: 'finished',
  vehicles: 'finished',
  electronics: 'finished',
  food: 'finished',
  goods: 'finished',
};

const CATEGORY_ICON_SVG = {
  industry:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 14V7l4 2V7l4 2V4h4v10H2z"/><path d="M11 2h2"/></svg>',
  transport:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="2.5" width="10" height="8" rx="1.5"/><path d="M3 7.5h10M5.5 10.5L4 14M10.5 10.5L12 14M5.5 13h5"/></svg>',
  urban:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 14V6h4v8M6 14V2.5h5V14M11 14V8h3v6M1.5 14h13"/><path d="M8.5 5v1M8.5 8v1"/></svg>',
  energy:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 1.5L3.5 9H8l-1 5.5L12.5 7H8l1-5.5z"/></svg>',
  technology:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="4.5" width="7" height="7" rx="1"/><path d="M6.5 2v2.5M9.5 2v2.5M6.5 11.5V14M9.5 11.5V14M2 6.5h2.5M2 9.5h2.5M11.5 6.5H14M11.5 9.5H14"/></svg>',
};

function resolveCategoryFamily(category) {
  const c = String(category || '').toLowerCase();
  if (c === 'industry' || c === 'mining' || c === 'manufacturing') return 'industry';
  if (c === 'transport' || c === 'infrastructure' || c === 'rail' || c === 'logistics') return 'transport';
  if (c === 'urban' || c === 'city' || c === 'civic') return 'urban';
  if (c === 'energy' || c === 'power' || c === 'environment' || c === 'agriculture') return 'energy';
  if (c === 'technology' || c === 'education' || c === 'ai' || c === 'science') return 'technology';
  return 'technology';
}

function setCssVar(node, name, value) {
  if (node && node.style && typeof node.style.setProperty === 'function') {
    node.style.setProperty(name, value);
  }
}

function labelFromId(id) {
  return String(id || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function classifyGroup(item) {
  const spec = item && item.id ? SUPPLY_RESOURCE_BY_ID[String(item.id)] : null;
  const raw = String(item.group || item.category || (spec && spec.category) || item.tier || (spec && spec.tier) || '').toLowerCase();
  for (const g of RESOURCE_GROUPS) {
    if (g.match.has(raw)) return g.id;
  }
  if (raw === '1' || raw === 'utility') return 'raw';
  if (raw === '2') return 'refined';
  if (raw === '3') return 'finished';
  const byId = DEFAULT_GROUP_BY_ID[String(item.id || '').toLowerCase()];
  return byId || 'finished';
}

function buildingOrigin(b) {
  if (!b || typeof b !== 'object') return { x: null, y: null };
  if (typeof b.originX === 'number' && typeof b.originY === 'number') return { x: b.originX, y: b.originY };
  if (typeof b.x === 'number' && typeof b.y === 'number') return { x: b.x, y: b.y };
  if (Array.isArray(b.tiles) && b.tiles.length > 0 && typeof b.tiles[0]?.x === 'number') {
    return { x: b.tiles[0].x, y: b.tiles[0].y };
  }
  return { x: null, y: null };
}

function isCompletedBuilding(b) {
  if (!b || typeof b !== 'object') return false;
  if (typeof b.stage === 'number') return b.stage >= 3;
  if (typeof b.completed === 'boolean') return b.completed;
  return true;
}

function storageCapFor(b) {
  if (!b) return STORAGE_CAP;
  if (b.buildingId === 'warehouse' || b.buildingId === 'storage_yard') return WAREHOUSE_STORAGE_CAP;
  const spec = CITY_BUILDING_BY_ID[b.buildingId];
  if (spec && typeof spec.waterStorageCap === 'number' && spec.waterStorageCap > 0) return spec.waterStorageCap;
  if (spec && typeof spec.storageCap === 'number' && spec.storageCap > 0) return spec.storageCap;
  return STORAGE_CAP;
}

/**
 * Pure read-only helper building a resource's live Dependency Chain:
 * Upstream Producers -> Storage -> Downstream Consumers, with shortage & backpressure badges.
 *
 * @param {object} state game state
 * @param {string} resourceId e.g. 'steel', 'coal', 'iron_ore', 'concrete'
 * @returns {{
 *   resourceId: string,
 *   resourceName: string,
 *   unit: string,
 *   stockpile: number,
 *   upstream: Array<{id:number, buildingId:string, name:string, rate:number, x:number|null, y:number|null, status:string, badge:string|null}>,
 *   storage: Array<{id:number, buildingId:string, name:string, stored:number, capacity:number, fillRatio:number, x:number|null, y:number|null, status:string, badge:string|null}>,
 *   downstream: Array<{id:number, buildingId:string, name:string, rate:number, x:number|null, y:number|null, status:string, badge:string|null}>,
 *   totalProduction: number,
 *   totalStored: number,
 *   totalStorageCapacity: number,
 *   totalConsumption: number,
 *   hasShortage: boolean,
 *   hasBackpressure: boolean,
 *   badges: string[],
 * }}
 */
export function buildDependencyChain(state, resourceId) {
  const resId = String(resourceId || '').trim();
  const resSpec = SUPPLY_RESOURCE_BY_ID[resId] || null;
  const resourceName = (resSpec && resSpec.name) || labelFromId(resId || 'Resource');
  const unit = (resSpec && resSpec.unit) || 't';

  const upstream = [];
  const storage = [];
  const downstream = [];

  if (!state || typeof state !== 'object' || !resId) {
    return {
      resourceId: resId,
      resourceName,
      unit,
      stockpile: 0,
      upstream,
      storage,
      downstream,
      totalProduction: 0,
      totalStored: 0,
      totalStorageCapacity: 0,
      totalConsumption: 0,
      hasShortage: false,
      hasBackpressure: false,
      badges: [],
    };
  }

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const sc = state.supplyChain && typeof state.supplyChain === 'object' ? state.supplyChain : null;
  const scShortages = Array.isArray(sc?.shortages) ? sc.shortages : [];
  const shortageMentioned = scShortages.some((s) => {
    if (!s) return false;
    if (typeof s === 'string') return s.toLowerCase().includes(resId.toLowerCase());
    if (s.resource === resId || s.id === resId) return true;
    if (Array.isArray(s.missing) && s.missing.includes(resId)) return true;
    if (s.deficits && Object.prototype.hasOwnProperty.call(s.deficits, resId)) return true;
    return false;
  });

  let totalProduction = 0;
  let totalStored = 0;
  let totalStorageCapacity = 0;
  let totalConsumption = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    const spec = b.buildingId ? CITY_BUILDING_BY_ID[b.buildingId] : null;
    const name = b.name || (spec && spec.name) || labelFromId(b.buildingId || `building_${b.id}`);
    const coords = buildingOrigin(b);
    const completed = isCompletedBuilding(b);

    // Construction sites needing this material count as downstream demand
    if (!completed && b.site && b.site.required && Number(b.site.required[resId]) > 0) {
      const req = Number(b.site.required[resId]) || 0;
      const del = Number(b.site.delivered && b.site.delivered[resId]) || 0;
      const rem = Math.max(0, req - del);
      if (rem > 0) {
        const stalled = b.site.stallReason === 'out_of_materials';
        downstream.push({
          id: b.id,
          buildingId: b.buildingId,
          name: `${name} (Site)`,
          rate: rem,
          x: coords.x,
          y: coords.y,
          status: stalled ? 'shortage' : 'active',
          badge: stalled ? 'Shortage' : 'Site',
        });
        totalConsumption += rem;
      }
      continue;
    }

    if (!completed) continue;

    const recipe = b.buildingId ? BUILDING_RECIPES[b.buildingId] : null;

    // 1. Upstream Producers
    if (recipe && recipe.outputs && Number(recipe.outputs[resId]) > 0) {
      const rate = Number(recipe.outputs[resId]) || 0;
      const isBackpressure = b.bottleneck === 'storage_full';
      const isStalled = b.lastRan === false && !isBackpressure;
      upstream.push({
        id: b.id,
        buildingId: b.buildingId,
        name,
        rate,
        x: coords.x,
        y: coords.y,
        status: isBackpressure ? 'backpressure' : isStalled ? 'stalled' : 'ok',
        badge: isBackpressure ? 'Backpressure' : isStalled ? 'Stalled' : null,
      });
      totalProduction += rate;
    }

    // 2. Storage nodes (warehouses, storage yards, or buildings holding stock / backed up on this resource)
    const store = b.storage && typeof b.storage === 'object' ? b.storage : null;
    const stored = store ? (Number(store[resId]) || 0) : 0;
    const isHub = b.buildingId === 'warehouse' || b.buildingId === 'storage_yard' ||
      (resId === 'fuel' && b.buildingId === 'fuel_depot') ||
      (resId === 'water' && b.buildingId === 'water_tower');
    const isBackedUpProducer = b.bottleneck === 'storage_full' && recipe && recipe.outputs && Number(recipe.outputs[resId]) > 0;
    if (stored > 0 || isHub || isBackedUpProducer) {
      const cap = storageCapFor(b);
      const fillRatio = cap > 0 ? Math.min(1, stored / cap) : 0;
      const isFull = b.bottleneck === 'storage_full' || fillRatio >= 0.95;
      storage.push({
        id: b.id,
        buildingId: b.buildingId,
        name,
        stored,
        capacity: cap,
        fillRatio,
        x: coords.x,
        y: coords.y,
        status: isFull ? 'backpressure' : stored === 0 ? 'empty' : 'ok',
        badge: isFull ? 'Backpressure' : stored === 0 ? 'Empty' : null,
      });
      totalStored += stored;
      totalStorageCapacity += cap;
    }

    // 3. Downstream Consumers
    if (recipe && recipe.inputs && Number(recipe.inputs[resId]) > 0) {
      const rate = Number(recipe.inputs[resId]) || 0;
      const starved = b.lastRan === false && (shortageMentioned || (store ? stored < rate : false));
      downstream.push({
        id: b.id,
        buildingId: b.buildingId,
        name,
        rate,
        x: coords.x,
        y: coords.y,
        status: starved ? 'shortage' : (b.lastRan === false ? 'stalled' : 'ok'),
        badge: starved ? 'Shortage' : (b.lastRan === false ? 'Stalled' : null),
      });
      totalConsumption += rate;
    }
  }

  const stockpile = sc && sc.stockpile && sc.stockpile[resId] != null
    ? (Number(sc.stockpile[resId]) || 0)
    : totalStored;

  const hasBackpressure = upstream.some((u) => u.status === 'backpressure') ||
    storage.some((s) => s.status === 'backpressure');
  const hasShortage = shortageMentioned ||
    downstream.some((d) => d.status === 'shortage') ||
    (totalConsumption > totalProduction && stockpile <= 0);

  const badges = [];
  if (hasShortage) badges.push('Shortage');
  if (hasBackpressure) badges.push('Backpressure');
  if (!hasShortage && !hasBackpressure && (upstream.length > 0 || downstream.length > 0 || storage.length > 0)) {
    badges.push('Balanced');
  }

  return {
    resourceId: resId,
    resourceName,
    unit,
    stockpile,
    upstream,
    storage,
    downstream,
    totalProduction,
    totalStored,
    totalStorageCapacity,
    totalConsumption,
    hasShortage,
    hasBackpressure,
    badges,
  };
}

/**
 * Normalize a supply chain snapshot into grouped resource rows, export revenue, and shortages.
 * Supports both array-based (`resources`/`commodities`) and map-based (`stockpile`/`netFlow`) snapshots.
 * @param {any} snap
 */
function normalizeSupplySnapshot(snap) {
  /** @type {Array<{id:string, name:string, group:string, stockpile:number, netDaily:number}>} */
  const items = [];
  const srcList = Array.isArray(snap.resources)
    ? snap.resources
    : Array.isArray(snap.commodities)
      ? snap.commodities
      : Array.isArray(snap.items)
        ? snap.items
        : null;

  if (srcList) {
    for (const r of srcList) {
      if (!r || !r.id) continue;
      const spec = SUPPLY_RESOURCE_BY_ID[String(r.id)] || null;
      const prod = Number(r.produced ?? r.dailyProduction ?? r.inflow ?? 0);
      const cons = Number(r.consumed ?? r.dailyConsumption ?? r.outflow ?? 0);
      const net = r.netDaily ?? r.netFlow ?? r.dailyNet ?? r.net ?? (prod - cons);
      items.push({
        id: String(r.id),
        name: r.name || (spec && spec.name) || labelFromId(r.id),
        group: classifyGroup(spec ? { ...spec, ...r } : r),
        stockpile: Number(r.stockpile ?? r.amount ?? r.stored ?? 0),
        netDaily: Number(net) || 0,
      });
    }
  } else {
    const stock = snap.stockpile || snap.stockpiles || {};
    const flows = snap.netFlow || snap.netDaily || snap.dailyNet || snap.flows || {};
    const prodMap = snap.dailyProduction || snap.production || {};
    const consMap = snap.dailyConsumption || snap.consumption || {};
    const ids = new Set([
      ...Object.keys(stock),
      ...Object.keys(flows),
      ...Object.keys(prodMap),
      ...Object.keys(consMap),
    ]);
    for (const id of ids) {
      const spec = SUPPLY_RESOURCE_BY_ID[id] || null;
      const net = flows[id] !== undefined
        ? Number(flows[id])
        : (Number(prodMap[id] || 0) - Number(consMap[id] || 0));
      items.push({
        id,
        name: (spec && spec.name) || labelFromId(id),
        group: classifyGroup(spec || { id }),
        stockpile: Number(stock[id] || 0),
        netDaily: Number(net) || 0,
      });
    }
  }

  /** @type {Record<string, typeof items>} */
  const grouped = { raw: [], refined: [], finished: [] };
  for (const it of items) {
    (grouped[it.group] || grouped.finished).push(it);
  }

  const shortages = Array.isArray(snap.shortages)
    ? snap.shortages.map((s, idx) => {
      if (typeof s === 'string') return { key: `s${idx}`, text: s, detail: '' };
      const bName = (s.buildingId && CITY_BUILDING_BY_ID[s.buildingId]?.name)
        || (s.buildingId ? labelFromId(s.buildingId) : null)
        || (s.building ? String(s.building) : null);
      const missingList = Array.isArray(s.missing) && s.missing.length > 0 ? s.missing : null;
      if (bName && (missingList || s.reason)) {
        const missingNames = missingList
          ? missingList.map((rid) => SUPPLY_RESOURCE_BY_ID[rid]?.name || labelFromId(rid))
          : [];
        const text = s.reason
          ? `${bName}: ${s.reason}`
          : `${bName} missing ${missingNames.join(', ')}`;
        const deficitParts = s.deficits && typeof s.deficits === 'object'
          ? Object.entries(s.deficits)
            .filter(([, v]) => Number(v) > 0)
            .map(([rid, v]) => `-${num(Math.abs(Number(v)))} ${SUPPLY_RESOURCE_BY_ID[rid]?.name || labelFromId(rid)}`)
          : [];
        const detail = deficitParts.join(', ');
        return { key: `${s.buildingId || 'b'}:${s.id ?? idx}:${s.reason || (missingList ? missingList.join(',') : '')}`, text, detail };
      }
      const res = s.name || SUPPLY_RESOURCE_BY_ID[s.resource]?.name || labelFromId(s.resource || s.id || 'Material');
      const msg = s.message || s.reason || `${res} shortage`;
      const detail = s.deficit != null
        ? `-${num(Math.abs(s.deficit))}/d`
        : (bName || '');
      return { key: String(s.id || s.resource || idx), text: msg, detail };
    })
    : [];

  const dailyExportRevenue = Number(
    snap.dailyExportRevenue ?? snap.dailyRevenue ?? snap.exportRevenue ?? snap.exportsDaily ?? 0,
  );

  return { grouped, shortages, dailyExportRevenue, totalCount: items.length };
}

function formatFlow(val) {
  const v = Math.round(Number(val) || 0);
  if (v > 0) return `+${num(v)}/d`;
  if (v < 0) return `${num(v)}/d`;
  return '0/d';
}

function flowToneClass(val) {
  const v = Number(val) || 0;
  if (v > 0) return 'is-pos';
  if (v < 0) return 'is-neg';
  return 'is-neutral';
}

function formatEducationPct(snap) {
  if (snap.educationPct != null) return `${Math.round(Number(snap.educationPct) || 0)}%`;
  const raw = Number(snap.educationLevel ?? snap.education ?? 0);
  if (!Number.isFinite(raw)) return '0%';
  return `${Math.round(raw > 1 ? raw : raw * 100)}%`;
}

function setToneClass(node, tone) {
  node.classList.remove('is-pos', 'is-neg', 'is-warn', 'is-info', 'is-neutral');
  if (tone) node.classList.add(tone);
}

/**
 * Open the draggable Supply Chain & Tech Tree window.
 * @param {import('../../core/app.js').App} app
 * @param {'supply'|'research'} [initialTab='supply']
 */
export function openSupplyChainWindow(app, initialTab = 'supply') {
  app?.quickStart?.markStep?.('open_supply');
  let cleanup = null;
  return app.wm.open('supplyChain', {
    title: 'Supply Chain & Tech Tree',
    width: Math.min(960, Math.max(340, (typeof window !== 'undefined' ? window.innerWidth : 980) - 24)),
    onClose() {
      cleanup?.();
      cleanup = null;
    },
    build(body) {
      let activeTab = initialTab === 'research' ? 'research' : 'supply';
      let selectedChainRes = 'steel';

      // --- Segmented Top Tab Bar ---
      const tabRow = el('div.tt-tabs', { role: 'tablist' });
      const tabBtns = new Map();

      const supplyPane = el('div');
      const researchPane = el('div');

      const syncTabs = () => {
        for (const [id, btn] of tabBtns) {
          const isActive = id === activeTab;
          btn.classList.toggle('active', isActive);
          btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        }
        supplyPane.style.display = activeTab === 'supply' ? '' : 'none';
        researchPane.style.display = activeTab === 'research' ? '' : 'none';
        if (activeTab !== 'research') applyLineageHighlight(null);
      };

      for (const tab of SUPPLY_CHAIN_TABS) {
        const b = el('button.tt-tab', {
          type: 'button',
          role: 'tab',
          text: tab.label,
          onclick: () => {
            activeTab = tab.id;
            syncTabs();
            refresh();
          },
        });
        tabBtns.set(tab.id, b);
        tabRow.append(b);
      }

      // ============================================================
      // TAB 1: Supply Chain (.sc-*)
      // ============================================================
      const supplyNa = el('div.empty', { text: 'Supply chain simulation not active' });
      const supplyContent = el('div');
      const supplyKpi = kvGrid(supplyContent, ['Daily Export Revenue', 'Tracked Materials', 'Active Shortages']);

      const bridgeCard = el('div.sc-card');
      const bridgeEmpty = el('div.small.muted', { text: 'Freight bridge telemetry unavailable' });
      const bridgeKpiWrap = el('div', { style: { display: 'none' } });
      const bridgeKpi = kvGrid(bridgeKpiWrap, [
        'Bridged Stations',
        'Loaded to Rail/Truck',
        'Delivered from Freight',
      ]);
      bridgeCard.append(bridgeEmpty, bridgeKpiWrap);
      supplyContent.append(heading('Rail & Freight Bridge'), bridgeCard);

      // --- Dependency Chain section ---
      const chainCard = el('div.sc-card');
      const chainControls = el('div.sc-chain-controls');
      const chainSelect = el('select.input.sc-chain-select', {
        'aria-label': 'Dependency chain resource',
        onchange: () => {
          selectedChainRes = chainSelect.value || 'steel';
          renderDependencyChain();
        },
      });
      for (const r of SUPPLY_RESOURCES) {
        chainSelect.append(el('option', { value: r.id, text: r.name }));
      }
      chainSelect.value = selectedChainRes;
      const chainBadgesEl = el('div.sc-chain-badges');
      chainControls.append(chainSelect, chainBadgesEl);

      const chainFlowWrap = el('div.ui-diagram-card.sc-chain-flow');
      const chainGrid = el('div.sc-chain-grid');
      const makeStageCol = (title) => {
        const meta = el('div.sc-stage-meta');
        const list = el('div.list');
        const col = el(
          'div.sc-stage-col',
          null,
          el('div.sc-stage-title', { text: title }),
          meta,
          list,
        );
        return { col, meta, list };
      };
      const upCol = makeStageCol('Upstream Producers');
      const stCol = makeStageCol('Storage');
      const downCol = makeStageCol('Downstream Consumers');
      const arrow1 = el('div.sc-chain-arrow', { text: '→', 'aria-hidden': 'true' });
      const arrow2 = el('div.sc-chain-arrow', { text: '→', 'aria-hidden': 'true' });
      chainGrid.append(upCol.col, arrow1, stCol.col, arrow2, downCol.col);
      chainCard.append(chainControls, chainFlowWrap, chainGrid);
      supplyContent.append(heading('Dependency Chain'), chainCard);

      const groupLists = {};
      for (const g of RESOURCE_GROUPS) {
        const list = el('div.list');
        groupLists[g.id] = list;
        supplyContent.append(heading(g.title), list);
      }
      const shortageList = el('div.list');
      supplyContent.append(heading('Active Shortage Warnings'), shortageList);
      supplyPane.append(supplyNa, supplyContent);

      // ============================================================
      // TAB 2: Tech Tree & Research (.tt-*)
      // ============================================================
      const researchNa = el('div.empty', { text: 'Research & Tech Tree not active' });
      const researchContent = el('div');

      // --- 4-Column Machined KPI Strip ---
      const makeKpiCard = (label, variantCls) => {
        const valEl = el('div.tt-kpi-value', { text: '—' });
        const card = el(
          `div.tt-kpi-card.${variantCls}`,
          null,
          el('div.tt-kpi-label', { text: label }),
          valEl,
        );
        return { card, setValue: (v) => setText(valEl, v) };
      };
      const kpiEdu = makeKpiCard('Education Level', 'is-edu');
      const kpiRate = makeKpiCard('Daily RP Rate', 'is-rate');
      const kpiRp = makeKpiCard('Available RP', 'is-rp');
      const kpiUnlocked = makeKpiCard('Unlocked Techs', 'is-unlocked');
      const kpiStrip = el(
        'div.tt-kpi-strip',
        null,
        kpiEdu.card,
        kpiRate.card,
        kpiRp.card,
        kpiUnlocked.card,
      );

      // --- Connected Age I-VI Milestone Timeline ---
      const ageCurrentLbl = el('span.tt-age-current');
      const ageNextLbl = el('span.tt-age-next');
      const townEvoPill = el('span.tt-evo-pill', { style: { display: 'none' } });
      const ageTitleWrap = el('div.tt-age-title-wrap', null, ageCurrentLbl, ageNextLbl);
      const ageHeader = el('div.tt-age-header', null, ageTitleWrap, townEvoPill);

      const ageRailFill = el('div.tt-age-rail-fill');
      const ageRail = el('div.tt-age-rail', { 'aria-hidden': 'true' }, ageRailFill);
      const ageNodesRow = el('div.tt-age-nodes');
      const ageList = Array.isArray(TECH_AGES) ? TECH_AGES : [];
      if (ageList.length > 0 && ageList.length !== 6) {
        ageNodesRow.style.gridTemplateColumns = `repeat(${ageList.length}, minmax(0, 1fr))`;
      }

      const ageNodes = ageList.map((age) => {
        const dotEl = el('div.tt-age-dot', { text: age.roman });
        const romanEl = el('div.tt-age-roman', { text: `Age ${age.roman}` });
        const nameEl = el('div.tt-age-name', { text: age.shortName || age.name });
        const badgeEl = el('span.tt-age-badge', { text: 'Current' });
        const stepEl = el('div.tt-age-step', null, romanEl, nameEl, badgeEl);
        const nodeEl = el(
          'div.tt-age-node',
          { title: `${age.name}${age.desc ? ` — ${age.desc}` : ''}` },
          dotEl,
          stepEl,
        );
        if (age.color) setCssVar(nodeEl, '--age-color', age.color);
        ageNodesRow.append(nodeEl);
        return { age, nodeEl, dotEl, romanEl, nameEl };
      });

      const ageTrack = el('div.tt-age-track', null, ageRail, ageNodesRow);
      const agePanel = el('div.tt-age-panel', null, ageHeader, ageTrack);

      // --- Active Research Card ---
      const activeTitle = el('div.tt-active-title');
      const activeEtaPill = el('span.tt-eta-pill');
      const activeTop = el('div.tt-active-top', null, activeTitle, activeEtaPill);
      const activeMeta = el('div.tt-active-meta');
      const activeProgFill = el('div.tt-progress-fill.is-idle');
      const activeProgTrack = el('div.tt-progress-track', null, activeProgFill);
      const activeCard = el('div.tt-active-card.is-idle', null, activeTop, activeMeta, activeProgTrack);

      // --- 5-Tier Interactive Tech Tree with SVG Connectors ---
      const initialMaxTier = (Array.isArray(TECH_AGES) && TECH_AGES.length >= 6) ? 5 : 4;
      const tierHeading = heading(`${initialMaxTier}-Tier Tech Tree`);
      const treeScroll = el('div.tt-tree-scroll');
      const treeWrap = el('div.tt-tree-wrap');

      const canUseSvgDom = typeof document !== 'undefined' && typeof document.createElementNS === 'function';
      const connectorSvg = canUseSvgDom ? document.createElementNS(SVG_NS, 'svg') : null;
      if (connectorSvg) {
        connectorSvg.setAttribute('class', 'tt-connectors');
        connectorSvg.setAttribute('aria-hidden', 'true');
        treeWrap.append(connectorSvg);
      }

      const tierGrid = el('div.tt-tier-grid');
      treeWrap.append(tierGrid);
      treeScroll.append(treeWrap);

      const tierCols = [];
      const cardElById = new Map();
      const slotElById = new Map();
      let latestTechs = [];
      let prereqsById = new Map();
      let dependentsById = new Map();
      let edgeEls = [];
      let hoveredTechId = null;
      let connectorRafId = null;

      const collectReachable = (startId, adjMap) => {
        const visited = new Set();
        const stack = [...(adjMap.get(startId) || [])];
        while (stack.length > 0) {
          const cur = stack.pop();
          if (!cur || visited.has(cur) || cur === startId) continue;
          visited.add(cur);
          const next = adjMap.get(cur);
          if (next) {
            for (const n of next) {
              if (!visited.has(n)) stack.push(n);
            }
          }
        }
        return visited;
      };

      const applyLineageHighlight = (techId) => {
        hoveredTechId = techId || null;
        if (!hoveredTechId) {
          for (const card of cardElById.values()) {
            card.classList.remove('is-hl-self', 'is-hl-prereq', 'is-hl-next', 'is-hl-dim');
          }
          for (const edge of edgeEls) {
            edge.el.classList.remove('is-hl-prereq', 'is-hl-next', 'is-hl-dim');
          }
          return;
        }

        const ancestors = collectReachable(hoveredTechId, prereqsById);
        const descendants = collectReachable(hoveredTechId, dependentsById);

        for (const [id, card] of cardElById) {
          card.classList.remove('is-hl-self', 'is-hl-prereq', 'is-hl-next', 'is-hl-dim');
          if (id === hoveredTechId) card.classList.add('is-hl-self');
          else if (ancestors.has(id)) card.classList.add('is-hl-prereq');
          else if (descendants.has(id)) card.classList.add('is-hl-next');
          else card.classList.add('is-hl-dim');
        }

        for (const edge of edgeEls) {
          edge.el.classList.remove('is-hl-prereq', 'is-hl-next', 'is-hl-dim');
          const isUpstreamEdge =
            ancestors.has(edge.from) && (edge.to === hoveredTechId || ancestors.has(edge.to));
          const isDownstreamEdge =
            (edge.from === hoveredTechId || descendants.has(edge.from)) && descendants.has(edge.to);
          if (isUpstreamEdge) edge.el.classList.add('is-hl-prereq');
          else if (isDownstreamEdge) edge.el.classList.add('is-hl-next');
          else edge.el.classList.add('is-hl-dim');
        }
      };

      const drawConnectors = () => {
        connectorRafId = null;
        if (!connectorSvg || !treeWrap || typeof treeWrap.getBoundingClientRect !== 'function') return;
        const wrapRect = treeWrap.getBoundingClientRect();
        if (!wrapRect || wrapRect.width <= 0 || wrapRect.height <= 0) return;

        connectorSvg.setAttribute('viewBox', `0 0 ${wrapRect.width} ${wrapRect.height}`);
        while (connectorSvg.firstChild) connectorSvg.removeChild(connectorSvg.firstChild);
        edgeEls = [];

        const statusById = new Map(latestTechs.map((t) => [t.id, String(t.status || 'locked').toLowerCase()]));
        for (const tech of latestTechs) {
          const reqs = Array.isArray(tech.requires) ? tech.requires : [];
          if (reqs.length === 0) continue;
          const dstEl = slotElById.get(tech.id);
          if (!dstEl || typeof dstEl.getBoundingClientRect !== 'function') continue;
          const dstRect = dstEl.getBoundingClientRect();
          if (dstRect.width <= 0 || dstRect.height <= 0) continue;
          const x2 = dstRect.left - wrapRect.left;
          const y2 = dstRect.top - wrapRect.top + dstRect.height * 0.5;
          const isAge6 = (Number(tech.tier) || 1) >= 5;
          const dstUnlocked = statusById.get(tech.id) === 'unlocked';

          for (const reqId of reqs) {
            const srcEl = slotElById.get(reqId);
            if (!srcEl || typeof srcEl.getBoundingClientRect !== 'function') continue;
            const srcRect = srcEl.getBoundingClientRect();
            if (srcRect.width <= 0 || srcRect.height <= 0) continue;
            const x1 = srcRect.right - wrapRect.left;
            const y1 = srcRect.top - wrapRect.top + srcRect.height * 0.5;
            const dx = Math.max(20, Math.abs(x2 - x1) * 0.48);
            const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;

            const path = document.createElementNS(SVG_NS, 'path');
            const cls = ['tt-edge'];
            if (dstUnlocked && statusById.get(reqId) === 'unlocked') cls.push('is-unlocked');
            if (isAge6) cls.push('is-age6');
            path.setAttribute('class', cls.join(' '));
            path.setAttribute('d', d);
            path.setAttribute('data-from', reqId);
            path.setAttribute('data-to', tech.id);
            connectorSvg.appendChild(path);
            edgeEls.push({ from: reqId, to: tech.id, el: path });
          }
        }

        if (hoveredTechId) applyLineageHighlight(hoveredTechId);
      };

      const scheduleConnectors = () => {
        if (!connectorSvg) return;
        if (typeof requestAnimationFrame === 'function') {
          if (connectorRafId != null) return;
          connectorRafId = requestAnimationFrame(drawConnectors);
        } else {
          drawConnectors();
        }
      };

      let ro = null;
      if (typeof ResizeObserver === 'function' && connectorSvg) {
        ro = new ResizeObserver(() => scheduleConnectors());
        ro.observe(treeWrap);
      }

      cleanup = () => {
        if (ro) {
          ro.disconnect();
          ro = null;
        }
        if (connectorRafId != null) {
          if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(connectorRafId);
          connectorRafId = null;
        }
      };

      const ensureTierCols = (maxTier) => {
        const target = Math.max(4, maxTier);
        setText(tierHeading, `${target}-Tier Tech Tree`);
        tierGrid.style.gridTemplateColumns = `repeat(${target}, minmax(0, 1fr))`;
        treeWrap.style.minWidth = target >= 5 ? `${target * 144}px` : `${target * 140}px`;
        while (tierCols.length < target) {
          const tier = tierCols.length + 1;
          const isTier5 = tier >= 5;
          const list = el('div.tt-tier-list');
          const head = el(
            isTier5 ? 'div.tt-tier-head.is-age6' : 'div.tt-tier-head',
            { text: isTier5 ? `Tier ${tier} · AI` : `Tier ${tier}` },
          );
          const col = el('div.tt-tier-col', null, head, list);
          tierGrid.append(col);
          tierCols.push({ tier, list });
        }
      };
      ensureTierCols(initialMaxTier);

      researchContent.append(
        kpiStrip,
        heading('Age Progression'),
        agePanel,
        heading('Active Research'),
        activeCard,
        tierHeading,
        treeScroll,
      );
      researchPane.append(researchNa, researchContent);

      body.append(tabRow, supplyPane, researchPane);
      syncTabs();

      let chainBadgesSig = null;
      let chainFlowSig = null;
      const renderDependencyChain = () => {
        const state = app?.game?.state || null;
        const chain = buildDependencyChain(state, selectedChainRes);

        // Render top-level shortage/backpressure badges (memoized to avoid per-tick DOM churn)
        const badgesSig = chain.badges.join('|');
        if (badgesSig !== chainBadgesSig) {
          chainBadgesSig = badgesSig;
          while (chainBadgesEl.firstChild) chainBadgesEl.removeChild(chainBadgesEl.firstChild);
          for (const badge of chain.badges) {
            const cls = badge === 'Shortage'
              ? 'sc-pill is-shortage'
              : badge === 'Backpressure'
                ? 'sc-pill is-backpressure'
                : 'sc-pill is-balanced';
            chainBadgesEl.append(el('span', { class: cls, text: badge }));
          }
        }

        // Render proportional inline SVG flow/Sankey diagram (memoized)
        const flowSig = JSON.stringify([
          chain.resourceId,
          chain.stockpile,
          chain.totalStorageCapacity,
          chain.hasShortage,
          chain.hasBackpressure,
          chain.upstream.map((u) => [u.id, u.name, u.rate, u.status]),
          chain.downstream.map((d) => [d.id, d.name, d.rate, d.status]),
        ]);
        if (flowSig !== chainFlowSig) {
          chainFlowSig = flowSig;
          chainFlowWrap.innerHTML = flowRibbonSvg({
            leftNodes: chain.upstream.map((u) => ({
              label: u.name,
              rate: u.rate,
              status: u.status === 'backpressure' ? 'warn' : u.status === 'stalled' ? 'bad' : 'good',
            })),
            centerNode: {
              label: chain.resourceName,
              stock: chain.stockpile,
              cap: chain.totalStorageCapacity,
              fillRatio: chain.totalStorageCapacity > 0
                ? Math.min(1, chain.stockpile / chain.totalStorageCapacity)
                : (chain.stockpile > 0 ? 1 : 0),
              status: chain.hasShortage ? 'bad' : chain.hasBackpressure ? 'warn' : 'good',
            },
            rightNodes: chain.downstream.map((d) => ({
              label: d.name,
              rate: d.rate,
              status: d.status === 'shortage' ? 'bad' : d.status === 'stalled' ? 'warn' : 'good',
            })),
            ariaLabel: `${chain.resourceName} dependency flow diagram`,
          });
        }

        setText(upCol.meta, `+${num(chain.totalProduction)} ${chain.unit}/cycle`);
        setText(stCol.meta, `${num(chain.stockpile)} / ${num(chain.totalStorageCapacity)} ${chain.unit}`);
        setText(downCol.meta, `-${num(chain.totalConsumption)} ${chain.unit}/cycle`);

        const wireChainClick = (row, item) => {
          const hasPos = Number.isFinite(item.x) && Number.isFinite(item.y);
          row.classList.toggle('is-clickable', hasPos);
          row.title = hasPos ? `Jump to ${item.name} (${item.x}, ${item.y})` : '';
          row.onclick = hasPos
            ? () => {
              app.centerOn?.(item.x, item.y);
              app.open?.('buildingInspector', item.id);
            }
            : null;
        };

        listOrEmpty(
          upCol.list,
          chain.upstream,
          (u) => `up:${u.id}`,
          () => el('div.list-row.sc-row', null, el('span.name'), el('span.mono.num.sc-val')),
          (row, u) => {
            setText(row.children[0], u.badge ? `${u.name} [${u.badge}]` : u.name);
            setText(row.children[1], `+${num(u.rate)}`);
            setToneClass(row.children[1], u.status === 'backpressure' ? 'is-warn' : 'is-pos');
            wireChainClick(row, u);
          },
          'None',
        );

        listOrEmpty(
          stCol.list,
          chain.storage,
          (s) => `st:${s.id}`,
          () => el('div.list-row.sc-row', null, el('span.name'), el('span.ui-diagram-box.sc-storage-gauge'), el('span.mono.num.sc-val')),
          (row, s) => {
            setText(row.children[0], s.badge ? `${s.name} [${s.badge}]` : s.name);
            const gaugeKey = `${Math.round(s.stored)}:${Math.round(s.capacity)}:${s.status}`;
            if (row._gaugeKey !== gaugeKey) {
              row._gaugeKey = gaugeKey;
              row.children[1].innerHTML = gaugeBarSvg({
                value: s.stored,
                max: Math.max(1, s.capacity),
                width: 56,
                height: 8,
                color: s.status === 'backpressure' ? CHART_PALETTE.warn : s.stored <= 0 ? CHART_PALETTE.bad : CHART_PALETTE.good,
                ariaLabel: `${s.name} storage ${Math.round(s.fillRatio * 100)}%`,
              });
            }
            setText(row.children[2], `${num(s.stored)}/${num(s.capacity)}`);
            setToneClass(row.children[2], s.status === 'backpressure' ? 'is-warn' : 'is-neutral');
            wireChainClick(row, s);
          },
          'None',
        );

        listOrEmpty(
          downCol.list,
          chain.downstream,
          (d) => `dn:${d.id}`,
          () => el('div.list-row.sc-row', null, el('span.name'), el('span.mono.num.sc-val')),
          (row, d) => {
            setText(row.children[0], d.badge ? `${d.name} [${d.badge}]` : d.name);
            setText(row.children[1], `-${num(d.rate)}`);
            setToneClass(row.children[1], d.status === 'shortage' ? 'is-neg' : 'is-info');
            wireChainClick(row, d);
          },
          'None',
        );
      };

      const selectTech = (tech, availableRp) => {
        const g = app.game;
        if (!g) return;
        const instant = availableRp >= (Number(tech.cost) || 0);
        let res;
        if (instant && typeof g.unlockTech === 'function') {
          res = g.unlockTech(tech.id);
        } else if (typeof g.selectResearch === 'function') {
          res = g.selectResearch(tech.id);
        } else {
          return;
        }
        const ok = typeof app.exec === 'function' ? app.exec(res) === true : !!(res && res.ok);
        if (ok) {
          app.toast?.(
            instant ? `Unlocked ${tech.name}` : `Researching ${tech.name}`,
            instant ? 'good' : 'info',
          );
        } else if (typeof app.exec !== 'function') {
          app.toast?.((res && res.error) || `Cannot research ${tech.name}`, 'warn');
        }
        refresh();
      };

      const renderSupply = () => {
        const snap = app.game?.getSupplyChainSnapshot?.();
        supplyNa.style.display = snap ? 'none' : '';
        supplyContent.style.display = snap ? '' : 'none';
        if (!snap) return;

        const norm = normalizeSupplySnapshot(snap);
        supplyKpi['Daily Export Revenue'](money(norm.dailyExportRevenue));
        supplyKpi['Tracked Materials'](num(norm.totalCount));
        supplyKpi['Active Shortages'](num(norm.shortages.length));

        const bridgeStats = app.game?.getFreightBridgeStats?.() ?? null;
        if (bridgeStats && typeof bridgeStats === 'object') {
          bridgeEmpty.style.display = 'none';
          bridgeKpiWrap.style.display = '';
          bridgeKpi['Bridged Stations'](num(Number(bridgeStats.bridgedStations ?? 0) || 0));
          bridgeKpi['Loaded to Rail/Truck'](num(Number(bridgeStats.totalLoadedToRail ?? 0) || 0));
          bridgeKpi['Delivered from Freight'](num(Number(bridgeStats.totalDeliveredFromRail ?? 0) || 0));
        } else {
          bridgeEmpty.style.display = '';
          bridgeKpiWrap.style.display = 'none';
        }

        renderDependencyChain();

        const allRows = RESOURCE_GROUPS.flatMap((g) => norm.grouped[g.id] || []);
        const maxAbsFlow = Math.max(1, ...allRows.map((r) => Math.abs(Number(r.netDaily) || 0)));

        for (const g of RESOURCE_GROUPS) {
          const rows = norm.grouped[g.id] || [];
          listOrEmpty(
            groupLists[g.id],
            rows,
            (r) => r.id,
            () => el('div.list-row.sc-row', null, el('span.name'), el('span.mono.num'), el('span.ui-diagram-box.sc-flow-bar'), el('span.mono.num.sc-val')),
            (row, r) => {
              setText(row.children[0], r.name);
              setText(row.children[1], `${num(r.stockpile)} t`);
              const barKey = `${Math.round((Number(r.netDaily) || 0) * 10)}:${Math.round(maxAbsFlow * 10)}`;
              if (row._barKey !== barKey) {
                row._barKey = barKey;
                row.children[2].innerHTML = bipolarBarSvg({
                  value: r.netDaily,
                  maxAbs: maxAbsFlow,
                  width: 64,
                  height: 9,
                  ariaLabel: `${r.name} net daily flow ${formatFlow(r.netDaily)}`,
                });
              }
              setText(row.children[3], formatFlow(r.netDaily));
              setToneClass(row.children[3], flowToneClass(r.netDaily));
            },
            `No ${g.title.toLowerCase()} tracked`,
          );
        }

        listOrEmpty(
          shortageList,
          norm.shortages,
          (s) => s.key,
          () => el('div.list-row.warn-row.sc-row', null, el('span.name'), el('span.mono.num.sc-val.is-neg')),
          (row, s) => {
            setText(row.children[0], s.text);
            setText(row.children[1], s.detail);
          },
          'No active shortages',
        );
      };

      let researchConnectorsSig = null;
      const renderResearch = () => {
        const cid = localCompanyId(app);
        const snap = app.game?.getResearchSnapshot?.(cid);
        researchNa.style.display = snap ? 'none' : '';
        researchContent.style.display = snap ? '' : 'none';
        if (!snap) return;

        const techs = Array.isArray(snap.techs) ? snap.techs : [];
        const availableRp = Number(snap.availableRp ?? snap.rp ?? snap.points ?? 0);
        const dailyRp = Number(snap.dailyRp ?? snap.dailyRpRate ?? snap.rpPerDay ?? snap.rpRate ?? 0);
        const unlockedCount = techs.filter((t) => t.status === 'unlocked').length;

        // 1. 4-Column Machined KPI Strip
        kpiEdu.setValue(formatEducationPct(snap));
        kpiRate.setValue(`+${dailyRp.toFixed(1)} RP/d`);
        kpiRp.setValue(`${num(Math.floor(availableRp))} RP`);
        kpiUnlocked.setValue(`${unlockedCount} / ${techs.length}`);

        // 2. Connected Age I-VI Milestone Timeline
        const state = app.game?.state || null;
        const curAge = snap.age || (state ? techTreeSim.getCurrentTechAge(state, cid) : null);
        const curIdx = curAge && typeof curAge.index === 'number' ? curAge.index : 0;
        const techDriven = !!(state && techTreeSim.isTechDrivenAges(state));
        const manualTownEvo = Boolean(
          state && (getSetting(state, 'manualTownEvolutionUntilInfoAge') ?? state.settings?.manualTownEvolutionUntilInfoAge),
        );
        const townEvoBlocked = manualTownEvo && isManualTownEvolutionBlocked(state);

        if (manualTownEvo) {
          setText(
            townEvoPill,
            townEvoBlocked ? 'Manual build until Age V' : 'Auto town evolution active',
          );
          townEvoPill.style.display = 'inline-flex';
          townEvoPill.classList.toggle('is-manual', townEvoBlocked);
          townEvoPill.classList.toggle('is-auto', !townEvoBlocked);
        } else {
          townEvoPill.style.display = 'none';
        }

        if (curAge) {
          setText(ageCurrentLbl, `${curAge.name}${techDriven ? ' · Tech-Driven' : ''}`);
          setCssVar(ageCurrentLbl, '--age-color', curAge.color || '');
        } else {
          setText(ageCurrentLbl, 'Age I');
          setCssVar(ageCurrentLbl, '--age-color', '');
        }

        if (snap.nextAge) {
          setText(ageNextLbl, `Next: Age ${snap.nextAge.roman} · ${snap.nextAge.shortName || snap.nextAge.name}`);
        } else {
          setText(ageNextLbl, 'Max Age reached');
        }

        const maxIdx = Math.max(1, ageNodes.length - 1);
        const railPct = Math.round((Math.max(0, Math.min(maxIdx, curIdx)) / maxIdx) * 100);
        ageRailFill.style.width = `${railPct}%`;

        for (const item of ageNodes) {
          const a = item.age;
          const isCurrent = a.index === curIdx;
          const isDone = a.index < curIdx;
          const isLocked = !isCurrent && !isDone;
          const isAge6 = a.index === 5 || a.id === 'ai_robotics_age';
          const baseTitle = `${a.name}${a.desc ? ` — ${a.desc}` : ''}`;
          if (a.index === 4 && manualTownEvo) {
            const evoNote = townEvoBlocked
              ? 'Manual build until Age V (Information Age)'
              : 'Auto town evolution active';
            item.nodeEl.title = `${baseTitle}\n${evoNote}`;
          } else {
            item.nodeEl.title = baseTitle;
          }
          setText(item.dotEl, isDone ? '✓' : a.roman);
          item.nodeEl.classList.toggle('is-done', isDone);
          item.nodeEl.classList.toggle('is-current', isCurrent);
          item.nodeEl.classList.toggle('is-locked', isLocked);
          item.nodeEl.classList.toggle('is-age6', isAge6);
        }

        // 3. Active Research Card
        const activeObj = typeof snap.activeResearch === 'string'
          ? techs.find((t) => t.id === snap.activeResearch) || null
          : (snap.activeResearch || techs.find((t) => t.status === 'researching' || t.status === 'active') || null);

        activeCard.classList.remove('is-running', 'is-paused', 'is-idle', 'is-age6');
        activeProgFill.classList.remove('is-running', 'is-paused', 'is-idle');

        if (activeObj) {
          const cost = Math.max(1, Number(activeObj.cost) || 1);
          const prog = Math.max(0, Math.min(cost, Number(activeObj.progress ?? snap.activeProgress ?? snap.points ?? availableRp ?? 0)));
          const frac = Math.min(1, prog / cost);
          const pct = Math.round(frac * 100);
          const pauseReason = typeof snap.pauseReason === 'string' && snap.pauseReason.trim() ? snap.pauseReason.trim() : null;
          const isActiveAge6 = (Number(activeObj.tier) || 1) >= 5;
          const remRp = Math.max(0, cost - prog);
          const etaDays = !pauseReason && dailyRp > 0 ? Math.max(1, Math.ceil(remRp / dailyRp)) : null;

          setText(activeTitle, activeObj.name || labelFromId(activeObj.id));
          activeProgFill.style.width = `${(frac * 100).toFixed(1)}%`;

          if (pauseReason) {
            activeCard.classList.add('is-paused');
            activeProgFill.classList.add('is-paused');
            setText(activeEtaPill, 'Paused');
            setText(activeMeta, `${num(Math.floor(prog))} / ${num(cost)} RP (${pct}%) · Paused: ${pauseReason}`);
          } else {
            activeCard.classList.add('is-running');
            if (isActiveAge6) activeCard.classList.add('is-age6');
            activeProgFill.classList.add('is-running');
            setText(activeEtaPill, etaDays != null ? `~${etaDays}d` : 'In Progress');
            setText(
              activeMeta,
              `${num(Math.floor(prog))} / ${num(cost)} RP (${pct}%)${etaDays != null ? ` · ~${etaDays}d remaining` : ''}`,
            );
          }
        } else {
          activeCard.classList.add('is-idle');
          activeProgFill.classList.add('is-idle');
          setText(activeTitle, 'No active research');
          setText(activeEtaPill, 'Idle');
          setText(activeMeta, 'Select an available technology below to start researching (or unlock instantly when RP ≥ cost).');
          activeProgFill.style.width = '0%';
        }

        // 4. 5-Tier Interactive Tech Tree
        latestTechs = techs;
        prereqsById = new Map();
        dependentsById = new Map();
        const statusById = new Map();
        const techNameById = {};
        for (const t of techs) {
          techNameById[t.id] = t.name || labelFromId(t.id);
          statusById.set(t.id, String(t.status || 'locked').toLowerCase());
          const reqs = Array.isArray(t.requires) ? t.requires : [];
          prereqsById.set(t.id, reqs);
          for (const rid of reqs) {
            if (!dependentsById.has(rid)) dependentsById.set(rid, []);
            dependentsById.get(rid).push(t.id);
          }
        }

        const maxTier = Math.max(4, techs.reduce((m, t) => Math.max(m, Number(t.tier) || 1), 0));
        ensureTierCols(maxTier);
        cardElById.clear();
        slotElById.clear();

        for (const col of tierCols) {
          const tierTechs = techs.filter((t) => (Number(t.tier) || 1) === col.tier);
          listOrEmpty(
            col.list,
            tierTechs,
            (t) => t.id,
            () => {
              const iconEl = el('span.tt-cat-icon', { 'aria-hidden': 'true' });
              const titleEl = el('span.tt-card-title');
              const identEl = el('div.tt-card-ident', null, iconEl, titleEl);
              const costPill = el('span.tt-cost-pill');
              const headEl = el('div.tt-card-head', null, identEl, costPill);
              const descEl = el('div.tt-card-desc');
              const prereqRow = el('div.tt-prereq-row');
              const unlockRow = el('div.tt-unlock-row');
              const card = el(
                'button.tt-card',
                { type: 'button' },
                headEl,
                descEl,
                prereqRow,
                unlockRow,
              );
              const slot = el('div.tt-card-slot', null, card);
              slot._refs = { card, iconEl, titleEl, costPill, descEl, prereqRow, unlockRow };
              slot.addEventListener('mouseenter', () => {
                if (slot._techId) applyLineageHighlight(slot._techId);
              });
              slot.addEventListener('mouseleave', () => {
                if (hoveredTechId === slot._techId) applyLineageHighlight(null);
              });
              card.addEventListener('focus', () => {
                if (slot._techId) applyLineageHighlight(slot._techId);
              });
              card.addEventListener('blur', () => {
                if (hoveredTechId === slot._techId) applyLineageHighlight(null);
              });
              return slot;
            },
            (slot, tech) => {
              slot._techId = tech.id;
              const { card, iconEl, titleEl, costPill, descEl, prereqRow, unlockRow } = slot._refs;
              cardElById.set(tech.id, card);
              slotElById.set(tech.id, slot);

              const status = String(tech.status || 'locked').toLowerCase();
              const isUnlocked = status === 'unlocked';
              const isResearching = status === 'researching' || status === 'active';
              const isAvailable = status === 'available';
              const isLocked = !isUnlocked && !isResearching && !isAvailable;
              const cost = Number(tech.cost) || 0;
              const canInstant = isAvailable && availableRp >= cost;
              const isAge6 = (Number(tech.tier) || 1) >= 5;

              card.classList.toggle('is-unlocked', isUnlocked);
              card.classList.toggle('is-researching', isResearching);
              card.classList.toggle('is-instant', canInstant);
              card.classList.toggle('is-available', isAvailable && !canInstant);
              card.classList.toggle('is-locked', isLocked);
              card.classList.toggle('is-age6', isAge6);
              card.setAttribute('aria-disabled', isAvailable ? 'false' : 'true');
              card.title = tech.description || tech.desc || tech.effect || tech.name || '';

              const catFamily = resolveCategoryFamily(tech.category);
              if (iconEl.dataset.cat !== catFamily) {
                iconEl.dataset.cat = catFamily;
                iconEl.className = `tt-cat-icon cat-${catFamily}`;
                iconEl.innerHTML = CATEGORY_ICON_SVG[catFamily] || CATEGORY_ICON_SVG.technology;
              }

              setText(titleEl, tech.name || labelFromId(tech.id));
              if (isUnlocked) {
                setText(costPill, '✓ Unlocked');
              } else if (isResearching) {
                setText(costPill, `Researching · ${num(cost)}`);
              } else if (canInstant) {
                setText(costPill, `Unlock Now · ${num(cost)}`);
              } else {
                setText(costPill, `${num(cost)} RP`);
              }

              setText(descEl, tech.effect || tech.description || tech.desc || '');

              const reqs = Array.isArray(tech.requires) ? tech.requires : [];
              const prereqSig = isLocked && reqs.length > 0
                ? reqs.map((rid) => `${rid}:${statusById.get(rid) === 'unlocked' ? 1 : 0}`).join('|')
                : '';
              if (slot._prereqSig !== prereqSig) {
                slot._prereqSig = prereqSig;
                while (prereqRow.firstChild) prereqRow.removeChild(prereqRow.firstChild);
                if (prereqSig) {
                  for (const rid of reqs) {
                    const met = statusById.get(rid) === 'unlocked';
                    const reqName = techNameById[rid] || labelFromId(rid);
                    prereqRow.append(el('span', {
                      class: met ? 'tt-prereq-chip is-met' : 'tt-prereq-chip',
                      text: `${met ? '✓' : 'Req:'} ${reqName}`,
                    }));
                  }
                  prereqRow.style.display = 'flex';
                } else {
                  prereqRow.style.display = 'none';
                }
              }

              const bldgUnlocks = Array.isArray(tech.unlocks) ? tech.unlocks : [];
              const transportUnlocks = Array.isArray(tech.unlocksTransport) ? tech.unlocksTransport : [];
              const unlockSig = bldgUnlocks.join(',') + '#' + transportUnlocks.map((tr) => (typeof tr === 'string' ? tr : (tr?.id || tr?.label || tr?.name || ''))).join(',');
              if (slot._unlockSig !== unlockSig) {
                slot._unlockSig = unlockSig;
                while (unlockRow.firstChild) unlockRow.removeChild(unlockRow.firstChild);
                for (const bid of bldgUnlocks) {
                  const name = CITY_BUILDING_BY_ID[bid]?.name || labelFromId(bid);
                  unlockRow.append(el('span.tt-unlock-chip.is-building', {
                    text: name,
                    title: `Unlocks building: ${name}`,
                  }));
                }
                for (const tr of transportUnlocks) {
                  const label = typeof tr === 'string'
                    ? labelFromId(tr)
                    : (tr?.label || tr?.name || labelFromId(tr?.id || ''));
                  if (!label) continue;
                  unlockRow.append(el('span.tt-unlock-chip.is-transport', {
                    text: label,
                    title: `Unlocks transport: ${label}`,
                  }));
                }
                unlockRow.style.display = (bldgUnlocks.length + transportUnlocks.length) > 0 ? 'flex' : 'none';
              }

              card.onclick = isAvailable ? () => selectTech(tech, availableRp) : null;
            },
            '—',
          );
        }

        const connSig = `${maxTier}|` + techs.map((t) => `${t.id}:${t.status}:${t.tier}:${(t.requires || []).join(',')}`).join('|');
        if (connSig !== researchConnectorsSig) {
          researchConnectorsSig = connSig;
          scheduleConnectors();
        }
      };

      const refresh = () => {
        if (activeTab === 'supply') renderSupply();
        else renderResearch();
      };

      return refresh;
    },
  });
}
