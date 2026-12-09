/**
 * City Building Catalog floating window: searchable, category-filtered 2-column visual picker
 * for all placeable city buildings, synced with `ui/tools/cityBuilding.js`.
 */
import { el } from '../dom.js';
import { money } from '../format.js';
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { isBuildingUnlocked, getBuildingTechRequirement } from '../../simulation/cityServices.js';
import { localCompanyId } from '../localCompany.js';
import { UTILITIES_SERVICES_IDS, utilitiesServicesSvgString } from '../../renderer/svg/buildings/utilitiesServicesSvg.js';
import { CULTURE_HOSPITALITY_IDS, cultureHospitalitySvgString } from '../../renderer/svg/buildings/cultureHospitalitySvg.js';
import { TECH_EDU_IDS, techEduSvgString } from '../../renderer/svg/buildings/techEduSvg.js';
import { CIVIC_SVG_IDS, civicScene, civicSceneSvg } from '../../renderer/svg/buildings/civicSvg.js';
import { CITY_RES_SVG_IDS, cityResScene, cityResSceneSvg } from '../../renderer/svg/buildings/cityResidentialSvg.js';
import { SUPPLY_IND_SVG_IDS, supplyIndScene, supplyIndSceneSvg } from '../../renderer/svg/buildings/supplyIndustrySvg.js';

/** Ordered filter pills shown at the top of the catalog. */
export const CATALOG_CATEGORIES = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'services', label: 'Services' },
  { id: 'culture', label: 'Culture' },
  { id: 'hospitality', label: 'Hospitality' },
  { id: 'tech_edu', label: 'Tech & Edu' },
  { id: 'residential', label: 'Residential' },
  { id: 'commercial', label: 'Commercial' },
  { id: 'office', label: 'Office' },
  { id: 'industrial', label: 'Industrial' },
  { id: 'civic', label: 'Civic' },
  { id: 'agriculture', label: 'Agriculture' },
]);

const UTILITIES_SET = new Set(UTILITIES_SERVICES_IDS);
const CULTURE_SET = new Set(CULTURE_HOSPITALITY_IDS);
const TECH_EDU_SET = new Set([...TECH_EDU_IDS, 'ai_data_center']);
const CIVIC_SET = new Set(CIVIC_SVG_IDS);
const RES_SET = new Set(CITY_RES_SVG_IDS);
const SUPPLY_IND_SET = new Set([...SUPPLY_IND_SVG_IDS, 'robotics_factory', 'automation_hub', 'arcology_spire']);

const CATEGORY_FALLBACK_COLORS = Object.freeze({
  utilities: { wall: '#cbd5e1', roof: '#0ea5e9', accent: '#38bdf8' },
  services: { wall: '#e2e8f0', roof: '#2563eb', accent: '#60a5fa' },
  culture: { wall: '#f1e4d1', roof: '#a855f7', accent: '#c084fc' },
  hospitality: { wall: '#f5e6d3', roof: '#f59e0b', accent: '#fbbf24' },
  tech_edu: { wall: '#dbeafe', roof: '#06b6d4', accent: '#22d3ee' },
  education: { wall: '#dbeafe', roof: '#06b6d4', accent: '#22d3ee' },
  residential: { wall: '#e8d8c3', roof: '#b45309', accent: '#d97706' },
  commercial: { wall: '#e2e8f0', roof: '#10b981', accent: '#34d399' },
  office: { wall: '#cbd5e1', roof: '#3b82f6', accent: '#60a5fa' },
  industrial: { wall: '#94a3b8', roof: '#64748b', accent: '#f97316' },
  civic: { wall: '#e7e5e4', roof: '#6366f1', accent: '#818cf8' },
  agriculture: { wall: '#e5e0c8', roof: '#65a30d', accent: '#84cc16' },
});

/** @type {Map<string, string>} */
const THUMB_CACHE = new Map();

function matchesCategory(building, category) {
  if (!category || category === 'all') return true;
  if (category === 'tech_edu') {
    return building.category === 'tech_edu' || building.category === 'education';
  }
  return building.category === category;
}

/**
 * Pure filter helper for the City Building Catalog.
 * @param {Array<object>} buildings
 * @param {{ category?: string, query?: string }} [opts]
 * @returns {Array<object>}
 */
export function filterCatalogBuildings(buildings, { category = 'all', query = '' } = {}) {
  const list = Array.isArray(buildings) ? buildings : [];
  const cat = String(category || 'all').toLowerCase();
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  return list.filter((b) => {
    if (!b || !matchesCategory(b, cat)) return false;
    if (!tokens.length) return true;
    const hay = `${b.name || ''} ${b.id || ''} ${b.category || ''} ${b.style || ''}`.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });
}

function buildFallbackSvg(id) {
  const spec = CITY_BUILDING_BY_ID[id] || null;
  const fallback = CATEGORY_FALLBACK_COLORS[spec?.category] || CATEGORY_FALLBACK_COLORS.industrial;
  const wall = spec?.colors?.wall || fallback.wall;
  const roof = spec?.colors?.roof || fallback.roof;
  const accent = spec?.colors?.accent || fallback.accent;
  const floors = Math.max(1, Math.min(4, Number(spec?.floors) || 2));
  const h = 14 + floors * 6;
  const topY = 42 - h;
  const winRows = [];
  for (let r = 0; r < floors; r++) {
    const wy = topY + 7 + r * 6;
    if (wy < 39) {
      winRows.push(
        `<rect x="17" y="${wy}" width="4" height="3" rx="0.6" fill="#0f172a" opacity="0.55"/>`,
        `<rect x="24" y="${wy + 2}" width="4" height="3" rx="0.6" fill="#0f172a" opacity="0.55"/>`,
        `<rect x="36" y="${wy + 2}" width="4" height="3" rx="0.6" fill="#e0f2fe" opacity="0.65"/>`,
        `<rect x="43" y="${wy}" width="4" height="3" rx="0.6" fill="#e0f2fe" opacity="0.65"/>`,
      );
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 56" width="64" height="56" aria-hidden="true">`
    + `<polygon points="32,52 56,40 32,28 8,40" fill="#1e293b" opacity="0.55"/>`
    + `<polygon points="12,${topY + 8} 32,${topY + 18} 32,48 12,38" fill="${wall}" stroke="#0f172a" stroke-width="0.9" opacity="0.92"/>`
    + `<polygon points="52,${topY + 8} 32,${topY + 18} 32,48 52,38" fill="${wall}" stroke="#0f172a" stroke-width="0.9" opacity="0.72"/>`
    + `<polygon points="32,${topY - 2} 52,${topY + 8} 32,${topY + 18} 12,${topY + 8}" fill="${roof}" stroke="#0f172a" stroke-width="0.9"/>`
    + `<polygon points="32,${topY + 1} 45,${topY + 7.5} 32,${topY + 14} 19,${topY + 7.5}" fill="${accent}" opacity="0.45"/>`
    + winRows.join('')
    + `</svg>`
  );
}

/**
 * Returns a pure-code SVG thumbnail string for a city building id.
 * Uses the renderer's vector SVG builders when available, with a stylized isometric fallback.
 * @param {string} id
 * @returns {string}
 */
export function getBuildingThumbnailSvg(id) {
  const key = String(id || '');
  if (THUMB_CACHE.has(key)) return THUMB_CACHE.get(key);

  let svg = '';
  try {
    if (UTILITIES_SET.has(key)) {
      svg = utilitiesServicesSvgString(key) || '';
    } else if (CULTURE_SET.has(key)) {
      svg = cultureHospitalitySvgString(key, 0) || '';
    } else if (TECH_EDU_SET.has(key)) {
      svg = techEduSvgString(key) || '';
    } else if (CIVIC_SET.has(key)) {
      const scene = civicScene(key, 0);
      svg = scene ? civicSceneSvg(scene) : '';
    } else if (RES_SET.has(key)) {
      const scene = cityResScene(key, 0);
      svg = scene ? cityResSceneSvg(scene) : '';
    } else if (SUPPLY_IND_SET.has(key)) {
      const scene = supplyIndScene(key, 0);
      svg = scene ? supplyIndSceneSvg(scene) : '';
    }
  } catch {
    svg = '';
  }

  if (!svg || !svg.includes('<svg')) {
    svg = buildFallbackSvg(key);
  }
  THUMB_CACHE.set(key, svg);
  return svg;
}

/**
 * Open the minimizable City Building Catalog floating window.
 * @param {import('../app.js').App} app
 * @param {string|{category?:string}} [arg]
 * @returns {any}
 */
export function openBuildingCatalog(app, arg) {
  const resolveCategory = (raw) => {
    const c = typeof raw === 'string' ? raw : (raw && typeof raw.category === 'string' ? raw.category : null);
    if (!c) return null;
    const norm = c.trim().toLowerCase();
    return CATALOG_CATEGORIES.some((cat) => cat.id === norm) ? norm : null;
  };
  const requestedCat = resolveCategory(arg);
  const win = app.wm.open('buildingCatalog', {
    title: 'City Buildings',
    width: 372,
    anchor: 'top-left',
    build(body, winRef) {
      let activeCategory = requestedCat || 'all';
      let searchQuery = '';

      const getBuildingLock = (buildingId) => {
        const state = app?.game?.state;
        if (!state) return null;
        const cid = localCompanyId(app);
        if (isBuildingUnlocked(state, buildingId, cid)) return null;
        const req = getBuildingTechRequirement(buildingId);
        return req ? { id: req.id, name: req.name || req.id } : { id: 'required', name: 'Required Tech' };
      };

      const unlockedSig = () => {
        const state = app?.game?.state;
        if (!state) return '';
        const cid = localCompanyId(app);
        const r = (cid != null && Array.isArray(state.rivals))
          ? (state.rivals.find((rv) => rv && rv.id === cid)?.research || state.research)
          : state.research;
        const u = r && Array.isArray(r.unlocked) ? r.unlocked.join(',') : '';
        const gating = state.settings ? `${!!state.settings.techTreeGating}:${!!state.settings.techDrivenAges}` : '';
        return `${cid ?? 'host'}|${gating}|${u}`;
      };
      let lastUnlockSig = unlockedSig();

      /** @type {Map<string, { btn: HTMLElement, countEl: HTMLElement }>} */
      const pillMap = new Map();
      /** @type {Map<string, HTMLElement>} */
      const cardMap = new Map();

      const getActiveBuildingId = () => {
        if (app.tool?.id === 'cityBuilding' && typeof app.tool.getBuilding === 'function') {
          return app.tool.getBuilding();
        }
        if (typeof app.tools?.cityBuilding?.getBuilding === 'function') {
          return app.tools.cityBuilding.getBuilding();
        }
        return CITY_BUILDINGS[0]?.id || null;
      };

      const getActiveRotation = () => {
        if (app.tool?.id === 'cityBuilding' && typeof app.tool.getRotation === 'function') {
          return app.tool.getRotation();
        }
        if (typeof app.tools?.cityBuilding?.getRotation === 'function') {
          return app.tools.cityBuilding.getRotation();
        }
        return 0;
      };

      const selectBuilding = (id) => {
        if (app.tool?.id !== 'cityBuilding') {
          app.setTool?.('cityBuilding');
        }
        if (app.tool?.id === 'cityBuilding' && typeof app.tool.setBuilding === 'function') {
          app.tool.setBuilding(id);
        } else {
          app.tools?.cityBuilding?.setBuilding?.(id);
        }
        syncSelection();
      };

      const searchInput = el('input.bc-search', {
        type: 'search',
        placeholder: 'Search buildings (fire, stadium, solar, hotel)...',
        'aria-label': 'Search city buildings',
        onInput: (e) => {
          searchQuery = e.target?.value ?? searchInput.value ?? '';
          renderList();
        },
        onKeydown: (e) => {
          if (e.key === 'Escape') {
            if (searchQuery) {
              searchQuery = '';
              searchInput.value = '';
              renderList();
              e.stopPropagation?.();
            }
            return;
          }
          e.stopPropagation?.();
        },
      });

      const pillsBar = el('div.bc-pills.bc-tabs', { role: 'tablist', 'aria-label': 'Building categories' });
      for (const cat of CATALOG_CATEGORIES) {
        const countEl = el('span.bc-pill-count', { text: '0' });
        const btn = el('button.bc-pill', {
          type: 'button',
          role: 'tab',
          dataset: { category: cat.id },
          onClick: () => {
            activeCategory = cat.id;
            renderList();
          },
        }, el('span.bc-pill-label', { text: cat.label }), countEl);
        pillMap.set(cat.id, { btn, countEl });
        pillsBar.appendChild(btn);
      }

      const grid = el('div.bc-grid', { role: 'listbox', 'aria-label': 'City buildings' });

      const rotateBtn = el('button.bc-rot-btn', {
        type: 'button',
        title: 'Rotate building footprint (R)',
        text: '↻ Rotate (R)',
        onClick: () => {
          if (app.tool?.id !== 'cityBuilding') app.setTool?.('cityBuilding');
          app.tool?.rotate?.();
          syncSelection();
        },
      });
      const summaryEl = el('div.bc-summary', { text: '' });
      const escHint = el('span.bc-esc', {}, el('kbd', { text: 'Esc' }), ' Done');
      const footer = el('div.bc-footer', {}, rotateBtn, summaryEl, escHint);

      const syncSelection = () => {
        const selectedId = getActiveBuildingId();
        const rot = getActiveRotation();
        for (const [id, card] of cardMap) {
          const isSel = id === selectedId;
          card.classList.toggle('active', isSel);
          card.setAttribute('aria-selected', isSel ? 'true' : 'false');
        }
        const spec = selectedId ? CITY_BUILDING_BY_ID[selectedId] : null;
        if (spec) {
          const swap = rot === 1 && !!spec.rotatable;
          const w = swap ? spec.h : spec.w;
          const h = swap ? spec.w : spec.h;
          summaryEl.textContent = `${spec.name} · ${w}×${h} · ${money(spec.cost)}`;
          rotateBtn.disabled = !spec.rotatable;
        } else {
          summaryEl.textContent = 'Select a building';
          rotateBtn.disabled = true;
        }
      };

      const renderList = () => {
        // Update category pill counts live against the current search query.
        for (const cat of CATALOG_CATEGORIES) {
          const entry = pillMap.get(cat.id);
          if (!entry) continue;
          const count = filterCatalogBuildings(CITY_BUILDINGS, { category: cat.id, query: searchQuery }).length;
          entry.countEl.textContent = String(count);
          const isActive = cat.id === activeCategory;
          entry.btn.classList.toggle('active', isActive);
          entry.btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        }

        const items = filterCatalogBuildings(CITY_BUILDINGS, {
          category: activeCategory,
          query: searchQuery,
        });

        while (grid.firstChild) grid.removeChild(grid.firstChild);
        cardMap.clear();

        if (!items.length) {
          grid.appendChild(el('div.bc-empty', {
            text: `No buildings match "${searchQuery.trim() || activeCategory}".`,
          }));
          syncSelection();
          return;
        }

        for (const spec of items) {
          const lock = getBuildingLock(spec.id);
          const thumb = el('div.bc-thumb', { html: getBuildingThumbnailSvg(spec.id) });
          const lockBadge = lock
            ? el('div.bc-lock-badge', { text: `🔒 ${lock.name}` })
            : null;
          const card = el(`button.bc-card${lock ? '.is-locked' : ''}`, {
            type: 'button',
            role: 'option',
            dataset: { id: spec.id, category: spec.category, ...(lock ? { locked: 'true', tech: lock.id } : {}) },
            title: lock
              ? `${spec.name} (${spec.w}×${spec.h}) — Locked: Requires ${lock.name} (click to open Tech Tree)`
              : `${spec.name} (${spec.w}×${spec.h}) — ${money(spec.cost)}`,
            onClick: () => {
              if (getBuildingLock(spec.id)) {
                app.open?.('supplyChain', 'research');
                return;
              }
              selectBuilding(spec.id);
            },
          },
            thumb,
            el('div.bc-card-info', {},
              el('div.bc-name', { text: spec.name }),
              el('div.bc-meta', {},
                el('span.bc-size', { text: `${spec.w}×${spec.h}` }),
                el('span.bc-cost', { text: money(spec.cost) }),
              ),
              lockBadge,
            ),
          );
          cardMap.set(spec.id, card);
          grid.appendChild(card);
        }

        syncSelection();
      };

      body.appendChild(el('div.bc-wrap', {},
        el('div.bc-search-row', {}, searchInput),
        pillsBar,
        grid,
        footer,
      ));

      if (winRef) {
        winRef.setCategory = (cat) => {
          const next = resolveCategory(cat);
          if (!next) return;
          if (activeCategory !== next) {
            activeCategory = next;
            renderList();
          }
          if (winRef.shaded && typeof winRef.setShaded === 'function') winRef.setShaded(false);
        };
      }

      renderList();

      return () => {
        const sig = unlockedSig();
        if (sig !== lastUnlockSig) {
          lastUnlockSig = sig;
          renderList();
          return;
        }
        syncSelection();
      };
    },
  });
  if (win && requestedCat && typeof win.setCategory === 'function') {
    win.setCategory(requestedCat);
  }
  return win;
}
