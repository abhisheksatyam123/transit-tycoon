/**
 * Interactive Nation Build Palette Window (Creative Gameplay UI Track).
 * Styled in the Railhead Dispatch architectural drafting & railway enamel palette:
 *   - Cast-iron charcoal base (#1c1a17), elevated panel (#23201c), borders (#3a352e)
 *   - Drafting cream ink (#f3ede0), muted stone (#b5aa99)
 *   - Timetable brass (#e0a12b), signal vermilion (#d94826), signal green (#2e9b63)
 *
 * Lets players browse, filter, inspect, and arm any of the 50 Stone-to-Modern
 * nation buildings for on-map placement.
 */
import { el, clear } from '../dom.js';
import { NATION_ERA_BUILDINGS, NATION_BUILDING_BY_ID } from '../../simulation/nationConstruction.js';
import { isNationMode, isNationTechUnlocked } from '../../simulation/nationProgress.js';
import { getNationBuildingSvg, getDepositIconSvg } from '../nationIllustrations.js';
import { getResourceCargoSvg, getCitizenTierIconSvg } from '../nationSpriteArt.js';

/** Railhead Dispatch design tokens (no neon cyan, no glassmorphism). */
const PALETTE = Object.freeze({
  bgBase: '#1c1a17',
  bgPanel: '#23201c',
  bgInset: '#181613',
  border: '#3a352e',
  ink: '#f3ede0',
  inkMuted: '#b5aa99',
  brass: '#e0a12b',
  amber: '#e0a12b',
  vermilion: '#d94826',
  green: '#2e9b63',
});

export const PALETTE_CATEGORIES = [
  'all',
  'extraction',
  'housing',
  'industry',
  'education',
  'research',
  'utilities',
];

export const PALETTE_ERAS = [
  'all',
  'stone',
  'bronze_iron',
  'medieval_steam',
  'industrial',
  'electrical_oil',
  'modern',
];

const ERA_LABELS = Object.freeze({
  all: 'All',
  stone: 'Stone',
  bronze_iron: 'Bronze/Iron',
  medieval_steam: 'Medieval',
  industrial: 'Industrial',
  electrical_oil: 'Oil/Elec',
  modern: 'Modern',
});

const CATEGORY_LABELS = Object.freeze({
  all: 'All',
  extraction: 'Extraction',
  housing: 'Housing',
  industry: 'Industry',
  education: 'Education',
  research: 'Research',
  utilities: 'Utilities',
});

const TIER_LABELS = Object.freeze({
  uneducated: 'Laborer',
  basic: 'Craftsman',
  university: 'University',
});

function labelFromId(id) {
  return String(id || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getStockpile(state) {
  if (state && state.nationStockpile && typeof state.nationStockpile === 'object') {
    return state.nationStockpile;
  }
  return {};
}

function isBuildingUnlocked(state, def) {
  if (!isNationMode(state)) return true;
  if (def.techId === null || def.techId === undefined) return true;
  return isNationTechUnlocked(state, def.techId);
}

function canAffordBuilding(state, def) {
  const materials = def && def.materials && typeof def.materials === 'object' ? def.materials : {};
  const entries = Object.entries(materials);
  if (entries.length === 0) return true;
  const stockpile = getStockpile(state);
  for (let i = 0; i < entries.length; i++) {
    const [resId, req] = entries[i];
    if (!(req > 0)) continue;
    const have = Number(stockpile[resId]) || 0;
    if (have < req) return false;
  }
  return true;
}

/**
 * Pure filter helper returning annotated building entries `{ def, unlocked, canAfford }`.
 *
 * @param {object|null|undefined} state
 * @param {{era?:string, category?:string, onlyUnlocked?:boolean}} [filters={}]
 * @returns {Array<{def:object, unlocked:boolean, canAfford:boolean}>}
 */
export function filterNationBuildings(
  state,
  { era = 'all', category = 'all', onlyUnlocked = false } = {},
) {
  const out = [];
  for (let i = 0; i < NATION_ERA_BUILDINGS.length; i++) {
    const def = NATION_ERA_BUILDINGS[i];
    if (era && era !== 'all' && def.eraId !== era) continue;
    if (category && category !== 'all' && def.category !== category) continue;

    const unlocked = isBuildingUnlocked(state, def);
    if (onlyUnlocked && !unlocked) continue;

    const canAfford = canAffordBuilding(state, def);
    out.push({ def, unlocked, canAfford });
  }
  return out;
}

function makeInlineSvgBox(svgHtml, sizePx, role) {
  return el('span', {
    html: svgHtml,
    dataset: role ? { role } : undefined,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: `${sizePx}px`,
      height: `${sizePx}px`,
      flexShrink: '0',
      lineHeight: '0',
    },
  });
}

function makeMaterialBadge(resId, req, have) {
  const enough = have >= req;
  return el(
    'span',
    {
      dataset: { material: resId, affordable: enough ? 'true' : 'false' },
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        background: PALETTE.bgInset,
        border: `1px solid ${enough ? PALETTE.border : PALETTE.vermilion}`,
        borderRadius: '3px',
        padding: '2px 5px',
        fontSize: '10px',
        color: enough ? PALETTE.ink : PALETTE.vermilion,
      },
    },
    makeInlineSvgBox(getResourceCargoSvg(resId), 16, 'material-icon'),
    el('span', {
      text: `${labelFromId(resId)} ${req}`,
      style: { fontWeight: '600', whiteSpace: 'nowrap' },
    }),
  );
}

function makeDepositBadge(depositId) {
  return el(
    'span',
    {
      dataset: { role: 'deposit-tag', deposit: depositId },
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        background: PALETTE.bgInset,
        border: `1px solid ${PALETTE.brass}`,
        borderRadius: '3px',
        padding: '2px 6px',
        fontSize: '10px',
        fontWeight: '700',
        color: PALETTE.brass,
      },
    },
    makeInlineSvgBox(getDepositIconSvg(depositId), 16, 'deposit-icon'),
    el('span', { text: `${labelFromId(depositId)} Deposit` }),
  );
}

function formatFootprint(footprint) {
  if (Array.isArray(footprint) && footprint.length >= 2) {
    return `${footprint[0]}×${footprint[1]}`;
  }
  return '1×1';
}

function makeFootprintBadge(footprint) {
  return el('span', {
    text: formatFootprint(footprint),
    dataset: { role: 'footprint-badge' },
    style: {
      fontSize: '9px',
      fontWeight: '700',
      padding: '1px 4px',
      borderRadius: '2px',
      background: PALETTE.bgInset,
      border: `1px solid ${PALETTE.border}`,
      color: PALETTE.ink,
      whiteSpace: 'nowrap',
    },
  });
}

function makePowerBadge(powerMW) {
  if (typeof powerMW !== 'number' || !Number.isFinite(powerMW) || powerMW === 0) {
    return null;
  }
  const isGen = powerMW > 0;
  const accent = isGen ? PALETTE.green : PALETTE.brass;
  return el('span', {
    text: isGen ? `+${powerMW} MW` : `${powerMW} MW`,
    dataset: { role: 'power-badge', powerMw: String(powerMW) },
    style: {
      fontSize: '9px',
      fontWeight: '700',
      padding: '1px 4px',
      borderRadius: '2px',
      background: PALETTE.bgInset,
      border: `1px solid ${accent}`,
      color: accent,
      whiteSpace: 'nowrap',
    },
  });
}

const SERVICE_BADGE_SPECS = [
  { key: 'waterSupply', label: 'Water', accent: PALETTE.green },
  { key: 'sewageCapacity', label: 'Sewage', accent: PALETTE.green },
  { key: 'heatingCapacity', label: 'Heat', accent: PALETTE.vermilion },
  { key: 'healthCapacity', label: 'Health', accent: PALETTE.green },
  { key: 'fireCoverage', label: 'Fire', accent: PALETTE.vermilion },
  { key: 'marketCoverage', label: 'Market', accent: PALETTE.brass },
  { key: 'convoyBonus', label: 'Convoys', accent: PALETTE.brass },
  { key: 'storageBonus', label: 'Storage', accent: PALETTE.brass },
  { key: 'fuelSupply', label: 'Fuel Depot', accent: PALETTE.amber },
  { key: 'tradeValuePerDay', label: 'Customs', accent: PALETTE.amber },
];

function makeServiceBadges(def) {
  if (!def || typeof def !== 'object') return [];
  const badges = [];
  for (let i = 0; i < SERVICE_BADGE_SPECS.length; i++) {
    const spec = SERVICE_BADGE_SPECS[i];
    const val = def[spec.key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) continue;
    badges.push(
      el('span', {
        text: `+${val} ${spec.label}`,
        dataset: { role: 'service-badge', service: spec.key },
        style: {
          fontSize: '9px',
          fontWeight: '700',
          padding: '1px 4px',
          borderRadius: '2px',
          background: PALETTE.bgInset,
          border: `1px solid ${spec.accent}`,
          color: spec.accent,
          whiteSpace: 'nowrap',
        },
      }),
    );
  }
  return badges;
}

function makeRecipeRow(consumes, produces) {
  const inputs = Object.entries(consumes || {}).filter(([, qty]) => Number(qty) > 0);
  const outputs = Object.entries(produces || {}).filter(([, qty]) => Number(qty) > 0);
  if (inputs.length === 0 && outputs.length === 0) return null;

  const row = el('div', {
    dataset: { role: 'recipe-row' },
    style: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: '4px',
      background: PALETTE.bgInset,
      border: `1px solid ${PALETTE.border}`,
      borderRadius: '3px',
      padding: '3px 6px',
      fontSize: '10px',
      color: PALETTE.ink,
    },
  });

  const appendItems = (entries, isOutput) => {
    for (let i = 0; i < entries.length; i++) {
      const [resId, qty] = entries[i];
      if (i > 0) {
        row.appendChild(
          el('span', {
            text: '+',
            style: { color: PALETTE.inkMuted, fontWeight: '700' },
          }),
        );
      }
      row.appendChild(
        el(
          'span',
          {
            dataset: { role: isOutput ? 'recipe-output' : 'recipe-input', resource: resId },
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              whiteSpace: 'nowrap',
            },
          },
          makeInlineSvgBox(getResourceCargoSvg(resId), 14, 'recipe-icon'),
          el('span', {
            text: `${qty} ${labelFromId(resId)}`,
            style: {
              fontWeight: isOutput ? '700' : '600',
              color: isOutput ? PALETTE.green : PALETTE.inkMuted,
            },
          }),
        ),
      );
    }
  };

  if (inputs.length > 0) {
    appendItems(inputs, false);
  }
  row.appendChild(
    el('span', {
      text: '→',
      style: { color: PALETTE.brass, fontWeight: '700' },
    }),
  );
  if (outputs.length > 0) {
    appendItems(outputs, true);
  }
  row.appendChild(
    el('span', {
      text: '/d',
      style: { color: PALETTE.inkMuted, fontSize: '9px' },
    }),
  );

  return row;
}

/**
 * Open the draggable Nation Blueprints build palette window (`nationBuildPalette`).
 *
 * @param {any} app
 * @param {{
 *   initialEra?: string,
 *   initialCategory?: string,
 *   onlyUnlocked?: boolean,
 *   onSelect?: (buildingId: string) => void
 * }} [opts={}]
 */
export function openNationBuildPalette(app, opts = {}) {
  return app.wm.open('nationBuildPalette', {
    title: 'Nation Blueprints',
    width: 600,
    build(body) {
      let activeEra = PALETTE_ERAS.includes(opts.initialEra) ? opts.initialEra : 'all';
      let activeCategory = PALETTE_CATEGORIES.includes(opts.initialCategory)
        ? opts.initialCategory
        : 'all';
      let onlyUnlocked = Boolean(opts.onlyUnlocked);

      const root = el('div', {
        dataset: { window: 'nationBuildPalette' },
        style: {
          background: PALETTE.bgBase,
          color: PALETTE.ink,
          padding: '10px',
          borderRadius: '4px',
          fontSize: '12px',
        },
      });

      // 1. Filter controls container (Era strip + Category pills)
      const filterBar = el('div', {
        dataset: { role: 'filter-bar' },
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          marginBottom: '10px',
          paddingBottom: '8px',
          borderBottom: `1px solid ${PALETTE.border}`,
        },
      });

      const eraStrip = el('div', {
        dataset: { role: 'era-filter-strip' },
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          gap: '4px',
        },
      });

      const categoryStrip = el('div', {
        dataset: { role: 'category-filter-strip' },
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '4px',
        },
      });

      /** @type {Map<string, HTMLElement>} */
      const eraButtons = new Map();
      /** @type {Map<string, HTMLElement>} */
      const categoryButtons = new Map();

      for (let i = 0; i < PALETTE_ERAS.length; i++) {
        const eraId = PALETTE_ERAS[i];
        const btn = el('button', {
          type: 'button',
          text: ERA_LABELS[eraId] || labelFromId(eraId),
          dataset: { eraFilter: eraId },
          style: {
            padding: '4px 8px',
            borderRadius: '3px',
            cursor: 'pointer',
            fontSize: '11px',
          },
          onclick: () => {
            activeEra = eraId;
            refresh();
          },
        });
        eraButtons.set(eraId, btn);
        eraStrip.appendChild(btn);
      }

      for (let i = 0; i < PALETTE_CATEGORIES.length; i++) {
        const catId = PALETTE_CATEGORIES[i];
        const btn = el('button', {
          type: 'button',
          text: CATEGORY_LABELS[catId] || labelFromId(catId),
          dataset: { categoryFilter: catId },
          style: {
            padding: '3px 8px',
            borderRadius: '12px',
            cursor: 'pointer',
            fontSize: '10px',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
          },
          onclick: () => {
            activeCategory = catId;
            refresh();
          },
        });
        categoryButtons.set(catId, btn);
        categoryStrip.appendChild(btn);
      }

      const unlockedToggleBtn = el('button', {
        type: 'button',
        text: 'Unlocked Only',
        dataset: { action: 'toggle-only-unlocked' },
        style: {
          marginLeft: 'auto',
          padding: '3px 8px',
          borderRadius: '3px',
          cursor: 'pointer',
          fontSize: '10px',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
        },
        onclick: () => {
          onlyUnlocked = !onlyUnlocked;
          refresh();
        },
      });
      categoryStrip.appendChild(unlockedToggleBtn);

      filterBar.appendChild(eraStrip);
      filterBar.appendChild(categoryStrip);

      // 2. Selected Blueprint banner
      const selectedBanner = el('div', {
        dataset: { role: 'selected-blueprint-banner' },
        style: {
          background: PALETTE.bgPanel,
          border: `1px solid ${PALETTE.border}`,
          borderLeft: `3px solid ${PALETTE.brass}`,
          borderRadius: '4px',
          padding: '9px 11px',
          marginBottom: '10px',
        },
      });

      // 3. Responsive blueprint card grid
      const grid = el('div', {
        dataset: { role: 'blueprint-grid' },
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))',
          gap: '8px',
        },
      });

      root.appendChild(filterBar);
      root.appendChild(selectedBanner);
      root.appendChild(grid);
      body.appendChild(root);

      const getState = () => (app && app.game ? app.game.state : null);

      const getArmedBuildingId = () => {
        if (!app || !app.selectedNationBuildingId) return null;
        if (app.tool === undefined) return app.selectedNationBuildingId;
        return app.tool && app.tool.id === 'nationBuilding' ? app.selectedNationBuildingId : null;
      };

      const syncFilterStyles = () => {
        for (const [eraId, btn] of eraButtons) {
          const isActive = eraId === activeEra;
          btn.dataset.active = isActive ? 'true' : 'false';
          btn.style.background = isActive ? PALETTE.brass : PALETTE.bgPanel;
          btn.style.color = isActive ? PALETTE.bgBase : PALETTE.ink;
          btn.style.border = `1px solid ${isActive ? PALETTE.brass : PALETTE.border}`;
          btn.style.fontWeight = isActive ? '700' : '600';
        }
        for (const [catId, btn] of categoryButtons) {
          const isActive = catId === activeCategory;
          btn.dataset.active = isActive ? 'true' : 'false';
          btn.style.background = isActive ? PALETTE.vermilion : PALETTE.bgInset;
          btn.style.color = isActive ? PALETTE.ink : PALETTE.inkMuted;
          btn.style.border = `1px solid ${isActive ? PALETTE.vermilion : PALETTE.border}`;
          btn.style.fontWeight = isActive ? '700' : '600';
        }
        unlockedToggleBtn.dataset.active = onlyUnlocked ? 'true' : 'false';
        unlockedToggleBtn.style.background = onlyUnlocked ? PALETTE.green : PALETTE.bgInset;
        unlockedToggleBtn.style.color = onlyUnlocked ? PALETTE.ink : PALETTE.inkMuted;
        unlockedToggleBtn.style.border = `1px solid ${onlyUnlocked ? PALETTE.green : PALETTE.border}`;
        unlockedToggleBtn.style.fontWeight = onlyUnlocked ? '700' : '600';
      };

      const renderSelectedBanner = (state) => {
        clear(selectedBanner);
        const armedId = getArmedBuildingId();
        const def = armedId ? NATION_BUILDING_BY_ID[armedId] || null : null;

        if (!def) {
          selectedBanner.dataset.armedBuilding = '';
          selectedBanner.appendChild(
            el('div', {
              text: 'No Blueprint Armed — click an unlocked building below to arm for on-map placement.',
              style: { color: PALETTE.inkMuted, fontSize: '11px' },
            }),
          );
          return;
        }

        selectedBanner.dataset.armedBuilding = def.id;
        const stockpile = getStockpile(state);
        const affordable = canAffordBuilding(state, def);

        const headerRow = el(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              marginBottom: '6px',
            },
          },
          makeInlineSvgBox(getNationBuildingSvg(def.id, def.category), 44, 'selected-building-svg'),
          el(
            'div',
            { style: { flex: '1', minWidth: '0' } },
            el(
              'div',
              {
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  flexWrap: 'wrap',
                },
              },
              el('span', {
                text: `ARMED: ${def.name}`,
                style: { fontWeight: '700', fontSize: '13px', color: PALETTE.brass },
              }),
              el('span', {
                text: ERA_LABELS[def.eraId] || labelFromId(def.eraId),
                style: {
                  fontSize: '10px',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                  padding: '1px 5px',
                  borderRadius: '3px',
                  background: PALETTE.bgInset,
                  border: `1px solid ${PALETTE.border}`,
                  color: PALETTE.inkMuted,
                },
              }),
              makePowerBadge(def.powerMW),
              ...makeServiceBadges(def),
              el('span', {
                text: affordable ? 'Materials Ready' : 'Insufficient Materials',
                style: {
                  fontSize: '10px',
                  fontWeight: '700',
                  color: affordable ? PALETTE.green : PALETTE.vermilion,
                },
              }),
            ),
            el('div', {
              text: `${def.footprint[0]}x${def.footprint[1]} tiles • ${def.buildWorkDays}d build • ${def.workers} workers (${TIER_LABELS[def.educationTier] || labelFromId(def.educationTier)})`,
              style: { fontSize: '11px', color: PALETTE.inkMuted, marginTop: '2px' },
            }),
          ),
          el('button', {
            type: 'button',
            text: 'Clear',
            dataset: { action: 'clear-selection' },
            style: {
              background: PALETTE.bgInset,
              color: PALETTE.inkMuted,
              border: `1px solid ${PALETTE.border}`,
              borderRadius: '3px',
              padding: '4px 8px',
              fontSize: '10px',
              fontWeight: '700',
              cursor: 'pointer',
            },
            onclick: () => {
              if (app) {
                app.selectedNationBuildingId = null;
                if (app.tool?.id === 'nationBuilding') {
                  app.tool.cancel?.();
                  app.tool = null;
                  if (app.renderer?.overlay) app.renderer.overlay.preview = null;
                  app.refreshSelectionCatchment?.();
                  app.ui?.updateHint?.();
                  app.ui?.refreshToolbar?.();
                }
              }
              refresh();
            },
          }),
        );

        const detailsRow = el('div', {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '6px',
          },
        });

        if (def.depositRequired) {
          detailsRow.appendChild(makeDepositBadge(def.depositRequired));
        } else {
          detailsRow.appendChild(
            el('span', {
              text: 'Any Land Tile',
              style: {
                fontSize: '10px',
                color: PALETTE.inkMuted,
                background: PALETTE.bgInset,
                border: `1px solid ${PALETTE.border}`,
                borderRadius: '3px',
                padding: '2px 6px',
              },
            }),
          );
        }

        const matEntries = Object.entries(def.materials || {});
        for (let i = 0; i < matEntries.length; i++) {
          const [resId, req] = matEntries[i];
          detailsRow.appendChild(makeMaterialBadge(resId, req, Number(stockpile[resId]) || 0));
        }

        const recipeNode = makeRecipeRow(def.consumes, def.produces);
        if (recipeNode) {
          recipeNode.style.marginBottom = '6px';
        }

        selectedBanner.appendChild(headerRow);
        if (recipeNode) selectedBanner.appendChild(recipeNode);
        selectedBanner.appendChild(detailsRow);
      };

      const renderGrid = (state) => {
        clear(grid);
        const entries = filterNationBuildings(state, {
          era: activeEra,
          category: activeCategory,
          onlyUnlocked,
        });

        if (entries.length === 0) {
          grid.appendChild(
            el('div', {
              dataset: { role: 'empty-state' },
              text: 'No blueprints match the active filters.',
              style: {
                gridColumn: '1 / -1',
                background: PALETTE.bgPanel,
                border: `1px solid ${PALETTE.border}`,
                borderRadius: '4px',
                padding: '14px',
                textAlign: 'center',
                color: PALETTE.inkMuted,
              },
            }),
          );
          return;
        }

        const stockpile = getStockpile(state);
        const armedId = getArmedBuildingId();

        for (let i = 0; i < entries.length; i++) {
          const { def, unlocked, canAfford } = entries[i];
          const isArmed = armedId === def.id;

          let borderColor = PALETTE.border;
          if (isArmed) borderColor = PALETTE.brass;
          else if (!unlocked) borderColor = PALETTE.border;
          else if (canAfford) borderColor = PALETTE.green;

          const card = el('button', {
            type: 'button',
            disabled: !unlocked,
            dataset: {
              buildingId: def.id,
              eraId: def.eraId,
              category: def.category,
              unlocked: unlocked ? 'true' : 'false',
              canAfford: canAfford ? 'true' : 'false',
              selected: isArmed ? 'true' : 'false',
            },
            style: {
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'stretch',
              gap: '6px',
              textAlign: 'left',
              background: unlocked ? PALETTE.bgPanel : PALETTE.bgInset,
              color: PALETTE.ink,
              border: `1px solid ${borderColor}`,
              borderRadius: '4px',
              padding: '8px',
              cursor: unlocked ? 'pointer' : 'not-allowed',
              opacity: unlocked ? '1' : '0.62',
            },
            onclick: () => {
              if (!unlocked) return;
              if (app) {
                app.selectedNationBuildingId = def.id;
                if (typeof app.onSelectNationBuilding === 'function') {
                  app.onSelectNationBuilding(def.id);
                }
              }
              if (typeof opts.onSelect === 'function') {
                opts.onSelect(def.id);
              }
              refresh();
            },
          });

          // Card header: SVG art + Name + Era tag + Lock badge
          const topRow = el(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
              },
            },
            makeInlineSvgBox(getNationBuildingSvg(def.id, def.category), 44, 'building-svg'),
            el(
              'div',
              { style: { flex: '1', minWidth: '0' } },
              el('div', {
                text: def.name,
                style: {
                  fontWeight: '700',
                  fontSize: '12px',
                  color: isArmed ? PALETTE.brass : PALETTE.ink,
                  marginBottom: '3px',
                },
              }),
              el(
                'div',
                {
                  style: {
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '4px',
                  },
                },
                el('span', {
                  text: ERA_LABELS[def.eraId] || labelFromId(def.eraId),
                  dataset: { role: 'era-tag' },
                  style: {
                    fontSize: '9px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                    padding: '1px 4px',
                    borderRadius: '2px',
                    background: PALETTE.bgInset,
                    border: `1px solid ${PALETTE.border}`,
                    color: PALETTE.inkMuted,
                  },
                }),
                makeFootprintBadge(def.footprint),
                makePowerBadge(def.powerMW),
                ...makeServiceBadges(def),
                !unlocked
                  ? el('span', {
                      text: `Locked: ${labelFromId(def.techId)}`,
                      dataset: { role: 'lock-badge' },
                      style: {
                        fontSize: '9px',
                        fontWeight: '700',
                        textTransform: 'uppercase',
                        padding: '1px 4px',
                        borderRadius: '2px',
                        background: PALETTE.vermilion,
                        color: PALETTE.ink,
                      },
                    })
                  : null,
              ),
            ),
          );

          // Worker & education tier row (+ housing/research stats)
          const statParts = [];
          if (def.workers > 0) statParts.push(`${def.workers} workers`);
          if (def.residents > 0) statParts.push(`${def.residents} res`);
          if (def.educationSeats > 0) statParts.push(`${def.educationSeats} seats`);
          if (def.researchPerDay > 0) statParts.push(`+${def.researchPerDay} RP/d`);

          const metaRow = el(
            'div',
            {
              dataset: { role: 'worker-tier-row' },
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '10px',
                color: PALETTE.inkMuted,
              },
            },
            makeInlineSvgBox(getCitizenTierIconSvg(def.educationTier), 16, 'tier-icon'),
            el('span', {
              text: statParts.length
                ? statParts.join(' • ')
                : TIER_LABELS[def.educationTier] || labelFromId(def.educationTier),
            }),
          );

          // Daily Input -> Output recipe summary (if building consumes or produces resources)
          const recipeNode = makeRecipeRow(def.consumes, def.produces);

          // Deposit tag (if required)
          const depositNode = def.depositRequired ? makeDepositBadge(def.depositRequired) : null;

          // Material cost badges
          const matsRow = el('div', {
            dataset: { role: 'materials-row' },
            style: {
              display: 'flex',
              flexWrap: 'wrap',
              gap: '4px',
            },
          });
          const matEntries = Object.entries(def.materials || {});
          for (let j = 0; j < matEntries.length; j++) {
            const [resId, req] = matEntries[j];
            matsRow.appendChild(makeMaterialBadge(resId, req, Number(stockpile[resId]) || 0));
          }

          card.appendChild(topRow);
          card.appendChild(metaRow);
          if (recipeNode) card.appendChild(recipeNode);
          if (depositNode) card.appendChild(depositNode);
          card.appendChild(matsRow);

          grid.appendChild(card);
        }
      };

      let lastSignature = null;

      const computeSignature = (state) => {
        const toolArmed = app && app.tool !== undefined
          ? (app.tool && app.tool.id === 'nationBuilding' ? '1' : '0')
          : 'u';
        const selectedId = app && app.selectedNationBuildingId ? app.selectedNationBuildingId : '';
        const nationEnabled = isNationMode(state) ? '1' : '0';
        const unlockedLen = state && state.nation && Array.isArray(state.nation.unlocked)
          ? state.nation.unlocked.length
          : 0;
        const stockpile = getStockpile(state);
        const stockSig = Object.entries(stockpile)
          .map(([k, v]) => `${k}=${Number(v) || 0}`)
          .join(',');
        return [
          activeEra,
          activeCategory,
          onlyUnlocked ? '1' : '0',
          toolArmed,
          selectedId,
          nationEnabled,
          unlockedLen,
          stockSig,
        ].join('|');
      };

      const refresh = (force = false) => {
        const state = getState();
        const sig = computeSignature(state);
        if (!force && sig === lastSignature) return;
        lastSignature = sig;
        syncFilterStyles();
        renderSelectedBanner(state);
        renderGrid(state);
      };

      refresh(true);
      return refresh;
    },
  });
}
