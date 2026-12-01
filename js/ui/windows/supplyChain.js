/**
 * Supply Chain & Tech Tree window:
 *  - Tab 1 (Supply Chain): grouped Raw Materials / Refined Metals / Finished Goods stockpiles,
 *    net daily flows (+N/d, -N/d), daily export revenue, and active shortage warnings.
 *  - Tab 2 (Tech Tree & Research): Education Level %, daily RP rate, available RP,
 *    active research progress bar, and a 4-Tier clickable Tech Tree grid.
 */
import { el, setText, bar, setBar } from '../dom.js';
import { money, num } from '../format.js';
import { kvGrid, heading, listOrEmpty } from './common.js';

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

function labelFromId(id) {
  return String(id || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function classifyGroup(item) {
  const raw = String(item.group || item.tier || item.category || '').toLowerCase();
  for (const g of RESOURCE_GROUPS) {
    if (g.match.has(raw)) return g.id;
  }
  const byId = DEFAULT_GROUP_BY_ID[String(item.id || '').toLowerCase()];
  return byId || 'finished';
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
      const prod = Number(r.produced ?? r.dailyProduction ?? r.inflow ?? 0);
      const cons = Number(r.consumed ?? r.dailyConsumption ?? r.outflow ?? 0);
      const net = r.netDaily ?? r.netFlow ?? r.dailyNet ?? r.net ?? (prod - cons);
      items.push({
        id: String(r.id),
        name: r.name || labelFromId(r.id),
        group: classifyGroup(r),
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
      const net = flows[id] !== undefined
        ? Number(flows[id])
        : (Number(prodMap[id] || 0) - Number(consMap[id] || 0));
      items.push({
        id,
        name: labelFromId(id),
        group: classifyGroup({ id }),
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
      const res = s.name || labelFromId(s.resource || s.id || 'Material');
      const msg = s.message || s.reason || `${res} shortage`;
      const detail = s.deficit != null
        ? `-${num(Math.abs(s.deficit))}/d`
        : (s.building ? String(s.building) : '');
      return { key: String(s.id || s.resource || idx), text: msg, detail };
    })
    : [];

  const dailyExportRevenue = Number(
    snap.dailyExportRevenue ?? snap.exportRevenue ?? snap.exportsDaily ?? 0,
  );

  return { grouped, shortages, dailyExportRevenue, totalCount: items.length };
}

function formatFlow(val) {
  const v = Math.round(Number(val) || 0);
  if (v > 0) return `+${num(v)}/d`;
  if (v < 0) return `${num(v)}/d`;
  return '0/d';
}

function flowColor(val) {
  const v = Number(val) || 0;
  if (v > 0) return '#4ade80';
  if (v < 0) return '#f87171';
  return '#94a3b8';
}

function formatEducationPct(snap) {
  if (snap.educationPct != null) return `${Math.round(Number(snap.educationPct) || 0)}%`;
  const raw = Number(snap.educationLevel ?? snap.education ?? 0);
  if (!Number.isFinite(raw)) return '0%';
  return `${Math.round(raw > 1 ? raw : raw * 100)}%`;
}

const STATUS_STYLE = {
  unlocked: { border: '#22c55e', bg: 'rgba(34,197,94,0.12)', badge: '#4ade80', label: 'Unlocked' },
  researching: { border: '#38bdf8', bg: 'rgba(56,189,248,0.14)', badge: '#38bdf8', label: 'Researching' },
  active: { border: '#38bdf8', bg: 'rgba(56,189,248,0.14)', badge: '#38bdf8', label: 'Researching' },
  available: { border: '#f59e0b', bg: 'rgba(245,158,11,0.10)', badge: '#fbbf24', label: 'Available' },
  locked: { border: 'rgba(148,163,184,0.25)', bg: 'rgba(15,23,42,0.45)', badge: '#64748b', label: 'Locked' },
};

/**
 * Open the draggable Supply Chain & Tech Tree window.
 * @param {import('../app.js').App} app
 * @param {'supply'|'research'} [initialTab='supply']
 */
export function openSupplyChainWindow(app, initialTab = 'supply') {
  app?.quickStart?.markStep?.('open_supply');
  return app.wm.open('supplyChain', {
    title: 'Supply Chain & Tech Tree',
    width: 620,
    build(body) {
      let activeTab = initialTab === 'research' ? 'research' : 'supply';

      // Tab bar
      const tabRow = el('div.btn-row', { style: { marginTop: '0', marginBottom: '8px' } });
      const tabBtns = new Map();

      const supplyPane = el('div');
      const researchPane = el('div');

      const syncTabs = () => {
        for (const [id, btn] of tabBtns) {
          btn.classList.toggle('active', id === activeTab);
        }
        supplyPane.style.display = activeTab === 'supply' ? '' : 'none';
        researchPane.style.display = activeTab === 'research' ? '' : 'none';
      };

      for (const tab of SUPPLY_CHAIN_TABS) {
        const b = el('button.btn.sm', {
          type: 'button',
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

      // --- Supply Chain Tab ---
      const supplyNa = el('div.empty', { text: 'Supply chain simulation not active' });
      const supplyContent = el('div');
      const supplyKpi = kvGrid(supplyContent, ['Daily Export Revenue', 'Tracked Materials', 'Active Shortages']);

      const bridgeCard = el('div', {
        style: {
          margin: '4px 0 8px',
          padding: '8px 10px',
          borderRadius: '6px',
          background: 'rgba(15,23,42,0.5)',
          border: '1px solid rgba(148,163,184,0.22)',
        },
      });
      const bridgeEmpty = el('div.small.muted', { text: 'Freight bridge telemetry unavailable' });
      const bridgeKpiWrap = el('div', { style: { display: 'none' } });
      const bridgeKpi = kvGrid(bridgeKpiWrap, [
        'Bridged Stations',
        'Loaded to Rail/Truck',
        'Delivered from Freight',
      ]);
      bridgeCard.append(bridgeEmpty, bridgeKpiWrap);
      supplyContent.append(heading('Rail & Freight Bridge'), bridgeCard);

      const groupLists = {};
      for (const g of RESOURCE_GROUPS) {
        const list = el('div.list');
        groupLists[g.id] = list;
        supplyContent.append(heading(g.title), list);
      }
      const shortageList = el('div.list');
      supplyContent.append(heading('Active Shortage Warnings'), shortageList);
      supplyPane.append(supplyNa, supplyContent);

      // --- Tech Tree & Research Tab ---
      const researchNa = el('div.empty', { text: 'Research & Tech Tree not active' });
      const researchContent = el('div');
      const researchKpi = kvGrid(researchContent, ['Education Level', 'Daily RP Rate', 'Available RP', 'Unlocked Techs']);

      const activeBox = el('div', {
        style: {
          margin: '6px 0 8px',
          padding: '8px 10px',
          borderRadius: '6px',
          background: 'rgba(15,23,42,0.55)',
          border: '1px solid rgba(56,189,248,0.28)',
        },
      });
      const activeTitle = el('div.small', { style: { fontWeight: '600', marginBottom: '4px' } });
      const activeMeta = el('div.small.muted.mono', { style: { marginBottom: '4px' } });
      const activeBar = bar(0, '#38bdf8');
      activeBox.append(activeTitle, activeMeta, activeBar);

      const tierGrid = el('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: '8px',
          marginTop: '4px',
        },
      });
      const tierCols = [1, 2, 3, 4].map((tier) => {
        const list = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
        const col = el(
          'div',
          { style: { minWidth: '0' } },
          el('div.small', {
            text: `Tier ${tier}`,
            style: { fontWeight: '700', marginBottom: '4px', color: '#cbd5e1' },
          }),
          list,
        );
        tierGrid.append(col);
        return { tier, list };
      });

      researchContent.append(heading('Active Research'), activeBox, heading('4-Tier Tech Tree'), tierGrid);
      researchPane.append(researchNa, researchContent);

      body.append(tabRow, supplyPane, researchPane);
      syncTabs();

      const selectTech = (tech, availableRp) => {
        const g = app.game;
        if (!g || typeof g.selectResearch !== 'function') return;
        const res = g.selectResearch(tech.id);
        const ok = typeof app.exec === 'function' ? app.exec(res) === true : !!(res && res.ok);
        const instant = availableRp >= (Number(tech.cost) || 0);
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

        for (const g of RESOURCE_GROUPS) {
          const rows = norm.grouped[g.id] || [];
          listOrEmpty(
            groupLists[g.id],
            rows,
            (r) => r.id,
            () => el('div.list-row', null, el('span.name'), el('span.mono.num'), el('span.mono.num')),
            (row, r) => {
              setText(row.children[0], r.name);
              setText(row.children[1], `${num(r.stockpile)} t`);
              setText(row.children[2], formatFlow(r.netDaily));
              row.children[2].style.color = flowColor(r.netDaily);
            },
            `No ${g.title.toLowerCase()} tracked`,
          );
        }

        listOrEmpty(
          shortageList,
          norm.shortages,
          (s) => s.key,
          () => el('div.list-row.warn-row', null, el('span.name'), el('span.mono.num')),
          (row, s) => {
            setText(row.children[0], s.text);
            setText(row.children[1], s.detail);
            row.children[1].style.color = '#f87171';
          },
          'No active shortages',
        );
      };

      const renderResearch = () => {
        const snap = app.game?.getResearchSnapshot?.();
        researchNa.style.display = snap ? 'none' : '';
        researchContent.style.display = snap ? '' : 'none';
        if (!snap) return;

        const techs = Array.isArray(snap.techs) ? snap.techs : [];
        const availableRp = Number(snap.availableRp ?? snap.rp ?? snap.points ?? 0);
        const dailyRp = Number(snap.dailyRpRate ?? snap.rpPerDay ?? snap.rpRate ?? 0);
        const unlockedCount = techs.filter((t) => t.status === 'unlocked').length;

        researchKpi['Education Level'](formatEducationPct(snap));
        researchKpi['Daily RP Rate'](`+${dailyRp.toFixed(1)} RP/d`);
        researchKpi['Available RP'](`${num(Math.floor(availableRp))} RP`);
        researchKpi['Unlocked Techs'](`${unlockedCount} / ${techs.length}`);

        const activeObj = typeof snap.activeResearch === 'string'
          ? techs.find((t) => t.id === snap.activeResearch) || null
          : (snap.activeResearch || techs.find((t) => t.status === 'researching' || t.status === 'active') || null);

        if (activeObj) {
          const cost = Math.max(1, Number(activeObj.cost) || 1);
          const prog = Math.max(0, Number(activeObj.progress ?? snap.activeProgress ?? 0));
          const frac = Math.min(1, prog / cost);
          setText(activeTitle, activeObj.name || labelFromId(activeObj.id));
          setText(activeMeta, `${num(Math.floor(prog))} / ${num(cost)} RP (${Math.round(frac * 100)}%)`);
          setBar(activeBar, frac, '#38bdf8');
        } else {
          setText(activeTitle, 'No active research');
          setText(activeMeta, 'Click an available technology below to begin researching (or unlock immediately when RP ≥ cost).');
          setBar(activeBar, 0, '#64748b');
        }

        for (const col of tierCols) {
          const tierTechs = techs.filter((t) => (Number(t.tier) || 1) === col.tier);
          listOrEmpty(
            col.list,
            tierTechs,
            (t) => t.id,
            () => el(
              'button',
              {
                type: 'button',
                style: {
                  textAlign: 'left',
                  padding: '6px 7px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  color: '#e2e8f0',
                  fontSize: '11px',
                  lineHeight: '1.3',
                },
              },
              el('div', { style: { fontWeight: '600', marginBottom: '2px' } }),
              el('div.mono', { style: { fontSize: '10px', marginBottom: '2px' } }),
              el('div.muted', { style: { fontSize: '10px' } }),
            ),
            (card, tech) => {
              const status = String(tech.status || 'locked').toLowerCase();
              const st = STATUS_STYLE[status] || STATUS_STYLE.locked;
              const isAvailable = status === 'available';
              const cost = Number(tech.cost) || 0;
              const canInstant = isAvailable && availableRp >= cost;

              card.style.border = `1px solid ${st.border}`;
              card.style.background = st.bg;
              card.style.opacity = status === 'locked' ? '0.6' : '1';
              card.style.cursor = isAvailable ? 'pointer' : 'default';
              card.disabled = !isAvailable;
              card.title = tech.description || tech.desc || tech.effect || tech.name || '';

              setText(card.children[0], tech.name || labelFromId(tech.id));
              const badgeText = canInstant ? `Unlock (${num(cost)} RP)` : `${st.label} · ${num(cost)} RP`;
              setText(card.children[1], badgeText);
              card.children[1].style.color = canInstant ? '#4ade80' : st.badge;
              setText(card.children[2], tech.effect || tech.description || tech.desc || '');

              card.onclick = isAvailable ? () => selectTech(tech, availableRp) : null;
            },
            '—',
          );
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
