/**
 * Nation Command Hub UI Window (Track C).
 * Styled in the Railhead Dispatch palette:
 *   - Cast-iron charcoal base (#1c1a17), elevated panel (#23201c), borders (#3a352e)
 *   - Drafting cream ink (#f3ede0), muted stone (#b5aa99)
 *   - Timetable brass (#e0a12b), signal vermilion (#d94826), signal green (#2e9b63)
 *
 * Three tabs:
 *   1. Eras & Research — Era progress bar (1/6 Stone Age -> 6/6 Information Age),
 *      daily RP rate, active research card, and clickable tech cards grouped by Era.
 *   2. Geological Deposits — Map-wide deposit counts & avg richness plus Geological Survey overlay toggle.
 *   3. Material Economy — Raw & refined stockpiles, workforce summary, and Enable Nation Mode action.
 */
import { el, setText, clear } from '../dom.js';
import { num } from '../format.js';
import { NATION_ERAS, NATION_TECH_TREE } from '../../config/nationEras.js';
import {
  isNationMode,
  initNationProgress,
  getCurrentNationEra,
  isNationTechUnlocked,
  canUnlockNationTech,
  startNationResearch,
  computeDailyNationRp,
} from '../../simulation/nationProgress.js';
import { DEPOSIT_TYPES, getDepositStats } from '../../simulation/deposits.js';
import { getEraBannerSvg, getEraProgressionStripSvg, getDepositIconSvg } from '../nationIllustrations.js';
import { computeHousingSummary, computeEducationSummary, initNationPopulation } from '../../simulation/nationCitizens.js';
import { getLogisticsSummary, initNationLogistics } from '../../simulation/nationLogistics.js';
import { NATION_BUILDING_BY_ID, initNationConstruction } from '../../simulation/nationConstruction.js';
import { initNationChronicle } from '../../simulation/nationChronicle.js';
import { getNationVehicleSvg, getResourceCargoSvg } from '../nationSpriteArt.js';
import { renderChroniclePane } from './nationChronicleTab.js';
import { gaugeBarSvg, stackedBarSvg, radialGaugeSvg, svgNode, CHART_PALETTE } from '../svgCharts.js';

/** Railhead Dispatch design tokens (no neon cyan, no glassmorphism). */
const PALETTE = {
  bgBase: '#1c1a17',
  bgPanel: '#23201c',
  bgInset: '#181613',
  border: '#3a352e',
  ink: '#f3ede0',
  inkMuted: '#b5aa99',
  brass: '#e0a12b',
  vermilion: '#d94826',
  green: '#2e9b63',
};

export const NATION_HUB_TABS = [
  { id: 'eras', label: 'Eras & Research' },
  { id: 'deposits', label: 'Geological Deposits' },
  { id: 'economy', label: 'Material Economy' },
  { id: 'chronicle', label: 'Chronicle' },
];

const RAW_RESOURCE_IDS = new Set([
  'wood', 'timber', 'stone', 'clay', 'crops', 'grain', 'food',
  'copper', 'copper_ore', 'iron_ore', 'bauxite', 'coal', 'oil', 'water',
  'uranium_ore', 'uranium',
]);

const REFINED_RESOURCE_IDS = new Set([
  'bronze', 'bricks', 'iron', 'steel', 'aluminum', 'aluminium',
  'concrete', 'fuel', 'chemicals', 'packaged_food', 'electronics', 'vehicles',
  'consumer_goods', 'goods', 'building_materials', 'sewage', 'prefab_panels',
]);

function labelFromId(id) {
  return String(id || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function classifyMaterial(id) {
  const key = String(id || '').toLowerCase();
  if (RAW_RESOURCE_IDS.has(key)) return 'raw';
  if (REFINED_RESOURCE_IDS.has(key)) return 'refined';
  if (key.endsWith('_ore')) return 'raw';
  return 'refined';
}

function getStockpileMap(state) {
  if (state && state.nationStockpile && typeof state.nationStockpile === 'object') {
    return state.nationStockpile;
  }
  const sc = state && state.supplyChain;
  if (!sc || typeof sc !== 'object') return {};
  if (sc.stockpiles && typeof sc.stockpiles === 'object') return sc.stockpiles;
  if (sc.stockpile && typeof sc.stockpile === 'object') return sc.stockpile;
  return {};
}

function resolveActiveWorkers(np) {
  if (!np || typeof np !== 'object') return 0;
  if (np.activeWorkers != null && Number.isFinite(Number(np.activeWorkers))) {
    return Number(np.activeWorkers);
  }
  const staffingEntries = np.staffingByBuildingId && typeof np.staffingByBuildingId === 'object'
    ? Object.values(np.staffingByBuildingId)
    : [];
  return staffingEntries.reduce((sum, entry) => sum + (Number(entry?.assignedWorkers) || 0), 0);
}

function getEraLabelForMin(eraMin) {
  const idx = Math.max(0, Math.min(NATION_ERAS.length - 1, Number(eraMin) || 0));
  const era = NATION_ERAS[idx];
  return era ? era.shortName || era.name : `Era ${idx + 1}`;
}

function makePanel(extraStyle = {}) {
  return el('div', {
    style: {
      background: PALETTE.bgPanel,
      border: `1px solid ${PALETTE.border}`,
      borderRadius: '4px',
      padding: '10px 12px',
      marginBottom: '10px',
      color: PALETTE.ink,
      ...extraStyle,
    },
  });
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

function makeSectionTitle(text) {
  return el('div', {
    text,
    style: {
      fontSize: '11px',
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: '0.08em',
      color: PALETTE.brass,
      margin: '10px 0 6px',
      paddingBottom: '4px',
      borderBottom: `1px solid ${PALETTE.border}`,
    },
  });
}

function makeProgressBar(frac, fillColor) {
  const clamped = Math.max(0, Math.min(1, Number(frac) || 0));
  const fill = el('div', {
    style: {
      width: `${Math.round(clamped * 100)}%`,
      height: '100%',
      background: fillColor,
      borderRadius: '2px',
    },
  });
  return el(
    'div',
    {
      style: {
        width: '100%',
        height: '8px',
        background: PALETTE.bgInset,
        border: `1px solid ${PALETTE.border}`,
        borderRadius: '3px',
        overflow: 'hidden',
      },
    },
    fill,
  );
}

function makeKpiRow(items) {
  const grid = el('div', {
    style: {
      display: 'grid',
      gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
      gap: '8px',
      marginBottom: '10px',
    },
  });
  for (const item of items) {
    grid.appendChild(
      el(
        'div',
        {
          style: {
            background: PALETTE.bgPanel,
            border: `1px solid ${PALETTE.border}`,
            borderRadius: '4px',
            padding: '7px 9px',
          },
        },
        el('div', {
          text: item.label,
          style: {
            fontSize: '10px',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: PALETTE.inkMuted,
            marginBottom: '2px',
          },
        }),
        el('div', {
          text: item.value,
          style: {
            fontSize: '14px',
            fontWeight: '700',
            color: item.color || PALETTE.ink,
          },
        }),
      ),
    );
  }
  return grid;
}

/**
 * Open the draggable Nation Command Hub window (`nationHub`).
 * @param {any} app
 * @param {'eras'|'deposits'|'economy'} [initialTab='eras']
 */
export function openNationHub(app, initialTab = 'eras') {
  return app.wm.open('nationHub', {
    title: 'Nation & Research',
    width: 560,
    build(body) {
      let activeTab = NATION_HUB_TABS.some((t) => t.id === initialTab) ? initialTab : 'eras';

      const root = el('div', {
        dataset: { window: 'nationHub' },
        style: {
          background: PALETTE.bgBase,
          color: PALETTE.ink,
          padding: '10px',
          borderRadius: '4px',
          fontSize: '12px',
        },
      });

      // Tab bar
      const tabBar = el('div', {
        dataset: { role: 'tab-bar' },
        style: {
          display: 'flex',
          gap: '6px',
          marginBottom: '10px',
          paddingBottom: '8px',
          borderBottom: `1px solid ${PALETTE.border}`,
        },
      });

      /** @type {Map<string, HTMLElement>} */
      const tabButtons = new Map();
      const panes = {
        eras: el('div', { dataset: { tabPane: 'eras' } }),
        deposits: el('div', { dataset: { tabPane: 'deposits' } }),
        economy: el('div', { dataset: { tabPane: 'economy' } }),
        chronicle: el('div', { dataset: { tabPane: 'chronicle' } }),
      };

      const syncTabStyles = () => {
        for (const [id, btn] of tabButtons) {
          const isActive = id === activeTab;
          btn.dataset.active = isActive ? 'true' : 'false';
          btn.style.background = isActive ? PALETTE.brass : PALETTE.bgPanel;
          btn.style.color = isActive ? PALETTE.bgBase : PALETTE.ink;
          btn.style.border = `1px solid ${isActive ? PALETTE.brass : PALETTE.border}`;
          btn.style.fontWeight = isActive ? '700' : '600';
        }
        panes.eras.style.display = activeTab === 'eras' ? '' : 'none';
        panes.deposits.style.display = activeTab === 'deposits' ? '' : 'none';
        panes.economy.style.display = activeTab === 'economy' ? '' : 'none';
        panes.chronicle.style.display = activeTab === 'chronicle' ? '' : 'none';
      };

      for (const tab of NATION_HUB_TABS) {
        const btn = el('button', {
          type: 'button',
          text: tab.label,
          dataset: { tab: tab.id },
          style: {
            flex: '1',
            padding: '6px 10px',
            borderRadius: '3px',
            cursor: 'pointer',
            fontSize: '12px',
          },
          onclick: () => {
            activeTab = tab.id;
            syncTabStyles();
            refresh();
          },
        });
        tabButtons.set(tab.id, btn);
        tabBar.appendChild(btn);
      }

      const openBlueprintsBtn = el('button', {
        type: 'button',
        text: 'Open Blueprints',
        dataset: { action: 'open-blueprints' },
        style: {
          background: PALETTE.brass,
          color: PALETTE.bgBase,
          border: `1px solid ${PALETTE.brass}`,
          borderRadius: '3px',
          padding: '6px 10px',
          fontWeight: '700',
          fontSize: '11px',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          flexShrink: '0',
        },
        onclick: () => {
          if (typeof app?.openWindow === 'function') {
            app.openWindow('nationBuildPalette');
          } else if (typeof app?.open === 'function') {
            app.open('nationBuildPalette');
          }
        },
      });
      tabBar.appendChild(openBlueprintsBtn);

      root.append(tabBar, panes.eras, panes.deposits, panes.economy, panes.chronicle);
      body.appendChild(root);

      const getState = () => (app && app.game ? app.game.state : null);

      const handleEnableNationMode = () => {
        const state = getState();
        if (!state) return;
        if (app && app.game && typeof app.game.startNationMode === 'function') {
          app.game.startNationMode({ frontier: false, seed: state?.seed ?? 1 });
        } else {
          initNationProgress(state);
          initNationConstruction(state);
          initNationPopulation(state);
          initNationLogistics(state);
          initNationChronicle(state);
        }
        if (app && typeof app.toast === 'function') {
          app.toast('Nation Mode enabled — starting in the Stone Age.');
        }
        refresh();
      };

      // --- Tab 1: Eras & Research ---
      const renderErasTab = (state) => {
        const pane = panes.eras;
        clear(pane);

        const enabled = isNationMode(state);
        const era = getCurrentNationEra(state);
        const eraIndex = Number.isInteger(era?.index) ? era.index : 0;
        const totalEras = NATION_ERAS.length || 6;
        const eraFrac = (eraIndex + 1) / totalEras;

        const nation = (state && state.nation) || {};
        const rp = Number(nation.rp) || 0;
        const rpPerDay = enabled
          ? (Number(nation.rpPerDay) > 0 ? Number(nation.rpPerDay) : computeDailyNationRp(state))
          : 0;
        const unlockedCount = Array.isArray(nation.unlocked) ? nation.unlocked.length : 0;

        // Era progress banner
        const banner = makePanel({ borderLeft: `3px solid ${PALETTE.brass}` });
        banner.dataset.role = 'era-banner';
        const bannerHeader = el(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: '8px',
              marginBottom: '6px',
            },
          },
          el('div', {
            text: `Era ${eraIndex + 1}/${totalEras} — ${era ? era.name : 'Stone Age'}`,
            dataset: { role: 'era-title' },
            style: { fontSize: '14px', fontWeight: '700', color: PALETTE.ink },
          }),
          el('span', {
            text: enabled ? `${rpPerDay} RP/day` : 'Classic Mode',
            dataset: { role: 'rp-rate' },
            style: {
              fontSize: '11px',
              fontWeight: '700',
              color: enabled ? PALETTE.brass : PALETTE.inkMuted,
            },
          }),
        );
        const bannerDesc = el('div', {
          text: era && era.desc ? era.desc : 'Advance your nation across 6 historical eras.',
          style: { fontSize: '11px', color: PALETTE.inkMuted, marginBottom: '8px' },
        });
        const eraSteps = el('div', {
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: '5px',
            fontSize: '10px',
            color: PALETTE.inkMuted,
          },
        });
        for (const e of NATION_ERAS) {
          const reached = e.index <= eraIndex;
          eraSteps.appendChild(
            el('span', {
              text: `${e.index + 1}. ${e.shortName || e.name}`,
              style: {
                color: e.index === eraIndex ? PALETTE.brass : (reached ? PALETTE.green : PALETTE.inkMuted),
                fontWeight: e.index === eraIndex ? '700' : '500',
              },
            }),
          );
        }
        const bannerArt = el('div', {
          html: getEraBannerSvg(era ? era.id : 'stone_age', {
            title: era ? era.name : 'Stone Age',
          }),
          dataset: { role: 'era-banner-svg' },
          style: {
            width: '100%',
            marginBottom: '8px',
            borderRadius: '3px',
            overflow: 'hidden',
            lineHeight: '0',
          },
        });
        banner.appendChild(bannerArt);
        banner.appendChild(bannerHeader);
        banner.appendChild(bannerDesc);
        banner.appendChild(makeProgressBar(eraFrac, PALETTE.brass));
        banner.appendChild(eraSteps);
        pane.appendChild(banner);

        if (!enabled) {
          const ctaBox = makePanel({
            borderColor: PALETTE.vermilion,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          });
          ctaBox.appendChild(
            el('div', {
              text: 'Nation Mode is inactive. Enable it to unlock era progression and Stone Age research.',
              style: { color: PALETTE.inkMuted, fontSize: '11px' },
            }),
          );
          ctaBox.appendChild(
            el('button', {
              type: 'button',
              text: 'Enable Nation Mode (Stone Age)',
              dataset: { action: 'enable-nation-mode' },
              style: {
                background: PALETTE.vermilion,
                color: PALETTE.ink,
                border: `1px solid ${PALETTE.vermilion}`,
                borderRadius: '3px',
                padding: '6px 10px',
                fontWeight: '700',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              },
              onclick: handleEnableNationMode,
            }),
          );
          pane.appendChild(ctaBox);
        }

        // KPI strip
        pane.appendChild(
          makeKpiRow([
            { label: 'Daily RP Rate', value: `${num(rpPerDay)} RP/d`, color: PALETTE.brass },
            { label: 'Stored RP', value: `${num(rp)} RP`, color: PALETTE.ink },
            { label: 'Techs Unlocked', value: `${unlockedCount}/${NATION_TECH_TREE.length}`, color: PALETTE.green },
          ]),
        );

        // Active research card
        const activeTech = nation.activeTechId
          ? NATION_TECH_TREE.find((t) => t.id === nation.activeTechId) || null
          : null;
        const activeCard = makePanel({
          borderColor: activeTech ? PALETTE.brass : PALETTE.border,
        });
        activeCard.dataset.role = 'active-research';
        if (activeTech) {
          const frac = activeTech.cost > 0 ? Math.min(1, rp / activeTech.cost) : 1;
          const top = el(
            'div',
            {
              style: {
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '6px',
              },
            },
            el('div', {
              text: `Active Research: ${activeTech.name}`,
              style: { fontWeight: '700', color: PALETTE.brass },
            }),
            el('span', {
              text: `${num(rp)} / ${num(activeTech.cost)} RP`,
              style: { fontWeight: '700', color: PALETTE.ink },
            }),
          );
          activeCard.appendChild(top);
          activeCard.appendChild(makeProgressBar(frac, PALETTE.green));
          if (activeTech.desc) {
            activeCard.appendChild(
              el('div', {
                text: activeTech.desc,
                style: { fontSize: '11px', color: PALETTE.inkMuted, marginTop: '6px' },
              }),
            );
          }
        } else {
          activeCard.appendChild(
            el('div', {
              text: enabled
                ? 'Active Research: None — click an available technology below to begin.'
                : 'Active Research: Enable Nation Mode to select a technology.',
              style: { color: PALETTE.inkMuted },
            }),
          );
        }
        pane.appendChild(activeCard);

        // Tech cards grouped by Era
        for (const eraDef of NATION_ERAS) {
          const eraTechs = NATION_TECH_TREE.filter((t) => t.era === eraDef.id);
          if (!eraTechs.length) continue;

          pane.appendChild(makeSectionTitle(`Era ${eraDef.index + 1}: ${eraDef.name}`));

          const grid = el('div', {
            style: {
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: '6px',
              marginBottom: '8px',
            },
          });

          for (const tech of eraTechs) {
            const unlocked = isNationTechUnlocked(state, tech.id);
            const active = enabled && nation.activeTechId === tech.id;
            const available = enabled && !unlocked && !active && canUnlockNationTech(state, tech.id);

            let statusLabel = 'Locked';
            let statusColor = PALETTE.inkMuted;
            let borderColor = PALETTE.border;
            let bgColor = PALETTE.bgInset;

            if (unlocked) {
              statusLabel = 'Unlocked';
              statusColor = PALETTE.green;
              borderColor = PALETTE.green;
              bgColor = PALETTE.bgPanel;
            } else if (active) {
              statusLabel = 'Researching';
              statusColor = PALETTE.brass;
              borderColor = PALETTE.brass;
              bgColor = PALETTE.bgPanel;
            } else if (available) {
              statusLabel = 'Available';
              statusColor = PALETTE.vermilion;
              borderColor = PALETTE.brass;
              bgColor = PALETTE.bgPanel;
            }

            const card = el('button', {
              type: 'button',
              dataset: { techId: tech.id, status: statusLabel.toLowerCase() },
              disabled: !available,
              style: {
                textAlign: 'left',
                background: bgColor,
                color: PALETTE.ink,
                border: `1px solid ${borderColor}`,
                borderRadius: '4px',
                padding: '7px 8px',
                cursor: available ? 'pointer' : 'default',
                opacity: unlocked || active || available ? '1' : '0.68',
              },
              onclick: () => {
                if (!state || !available) return;
                const g = app && app.game;
                const res = g && typeof g.startNationResearch === 'function'
                  ? g.startNationResearch(tech.id)
                  : startNationResearch(state, tech.id);
                if (res && res.ok && app && typeof app.toast === 'function') {
                  app.toast(`Researching ${tech.name}`);
                }
                refresh();
              },
            });

            card.appendChild(
              el(
                'div',
                {
                  style: {
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '4px',
                    marginBottom: '3px',
                  },
                },
                el('span', {
                  text: statusLabel,
                  style: {
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                    color: statusColor,
                  },
                }),
                el('span', {
                  text: `${num(tech.cost)} RP`,
                  style: { fontSize: '10px', color: PALETTE.inkMuted },
                }),
              ),
            );

            card.appendChild(
              el('div', {
                text: tech.name,
                style: { fontWeight: '700', fontSize: '11px', marginBottom: '3px', color: PALETTE.ink },
              }),
            );

            const unlockParts = [];
            if (Array.isArray(tech.unlocksBuildings) && tech.unlocksBuildings.length) {
              unlockParts.push(`${tech.unlocksBuildings.length} bldgs`);
            }
            if (Array.isArray(tech.unlocksTransport) && tech.unlocksTransport.length) {
              unlockParts.push(tech.unlocksTransport.map(labelFromId).join(', '));
            }
            if (unlockParts.length) {
              card.appendChild(
                el('div', {
                  text: unlockParts.join(' • '),
                  style: { fontSize: '10px', color: PALETTE.inkMuted },
                }),
              );
            }

            grid.appendChild(card);
          }

          pane.appendChild(grid);
        }
      };

      // --- Tab 2: Geological Deposits ---
      const renderDepositsTab = (state) => {
        const pane = panes.deposits;
        clear(pane);

        const overlayOn = Boolean(app && app.renderer && app.renderer.overlay && app.renderer.overlay.deposits);

        // Overlay toggle header bar
        const togglePanel = makePanel({
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
        });
        togglePanel.appendChild(
          el(
            'div',
            null,
            el('div', {
              text: 'Geological Survey Overlay',
              style: { fontWeight: '700', color: PALETTE.ink },
            }),
            el('div', {
              text: overlayOn
                ? 'Mineral & surface deposits are highlighted on the map.'
                : 'Toggle to inspect raw resource deposits across the terrain.',
              style: { fontSize: '11px', color: PALETTE.inkMuted },
            }),
          ),
        );

        const toggleBtn = el('button', {
          type: 'button',
          text: overlayOn ? 'Survey Overlay: ON' : 'Survey Overlay: OFF',
          dataset: { action: 'toggle-deposits-overlay', active: overlayOn ? 'true' : 'false' },
          style: {
            background: overlayOn ? PALETTE.green : PALETTE.bgInset,
            color: PALETTE.ink,
            border: `1px solid ${overlayOn ? PALETTE.green : PALETTE.brass}`,
            borderRadius: '3px',
            padding: '6px 12px',
            fontWeight: '700',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          },
          onclick: () => {
            if (app && app.renderer) {
              if (!app.renderer.overlay || typeof app.renderer.overlay !== 'object') {
                app.renderer.overlay = {};
              }
              app.renderer.overlay.deposits = !app.renderer.overlay.deposits;
              app.renderer.dirty = true;
              if (typeof app.renderer.render === 'function') app.renderer.render();
            }
            refresh();
          },
        });
        togglePanel.appendChild(toggleBtn);
        pane.appendChild(togglePanel);

        // Deposit stats from map
        const map = state && state.map ? state.map : null;
        const stats = getDepositStats(map);

        let totalTiles = 0;
        let presentTypes = 0;
        for (const dep of DEPOSIT_TYPES) {
          const entry = stats[dep.id] || { count: 0, avgRichness: 0 };
          totalTiles += entry.count || 0;
          if ((entry.count || 0) > 0) presentTypes += 1;
        }

        pane.appendChild(
          makeKpiRow([
            { label: 'Surveyed Tiles', value: num(totalTiles), color: PALETTE.brass },
            { label: 'Active Deposit Types', value: `${presentTypes}/${DEPOSIT_TYPES.length}`, color: PALETTE.green },
            { label: 'Overlay Status', value: overlayOn ? 'Active' : 'Off', color: overlayOn ? PALETTE.green : PALETTE.inkMuted },
          ]),
        );

        pane.appendChild(makeSectionTitle('Map Resource Deposits'));

        const list = el('div', {
          dataset: { role: 'deposits-list' },
          style: { display: 'flex', flexDirection: 'column', gap: '5px' },
        });

        for (const dep of DEPOSIT_TYPES) {
          const entry = stats[dep.id] || { count: 0, avgRichness: 0 };
          const count = Number(entry.count) || 0;
          const avgRich = Number(entry.avgRichness) || 0;

          const richBar = svgNode(
            gaugeBarSvg({
              value: count > 0 ? avgRich : 0,
              max: 100,
              width: 78,
              height: 8,
              warnAt: 0.55,
              dangerAt: 0.25,
              color: count > 0 ? null : CHART_PALETTE.border,
              ariaLabel: `${dep.name} richness ${avgRich}%`,
            }),
            'ui-diagram-box',
          );
          richBar.dataset.role = 'deposit-richness-bar';

          const row = el(
            'div',
            {
              dataset: { depositId: dep.id },
              style: {
                display: 'grid',
                gridTemplateColumns: '22px 1.2fr 0.7fr 84px 0.7fr 0.7fr',
                gap: '8px',
                alignItems: 'center',
                background: PALETTE.bgPanel,
                border: `1px solid ${PALETTE.border}`,
                borderRadius: '3px',
                padding: '6px 9px',
              },
            },
            makeInlineSvgBox(getDepositIconSvg(dep.id), 20, 'deposit-icon'),
            el('span', {
              text: dep.name,
              style: { fontWeight: '600', color: count > 0 ? PALETTE.ink : PALETTE.inkMuted },
            }),
            el('span', {
              text: `${num(count)} tiles`,
              style: { textAlign: 'right', color: count > 0 ? PALETTE.brass : PALETTE.inkMuted },
            }),
            richBar,
            el('span', {
              text: count > 0 ? `${avgRich}% rich` : '—',
              style: { textAlign: 'right', color: count > 0 ? PALETTE.green : PALETTE.inkMuted },
            }),
            el('span', {
              text: getEraLabelForMin(dep.eraMin),
              style: { textAlign: 'right', fontSize: '10px', color: PALETTE.inkMuted },
            }),
          );
          list.appendChild(row);
        }

        pane.appendChild(list);
      };

      // --- Tab 3: Material Economy ---
      const renderEconomyTab = (state) => {
        const pane = panes.economy;
        clear(pane);

        const enabled = isNationMode(state);
        const era = getCurrentNationEra(state);

        // Nation mode activation / status banner
        if (!enabled) {
          const enableCard = makePanel({
            borderColor: PALETTE.vermilion,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          });
          enableCard.appendChild(
            el(
              'div',
              null,
              el('div', {
                text: 'Nation Mode Not Active',
                style: { fontWeight: '700', color: PALETTE.ink },
              }),
              el('div', {
                text: 'Begin in the Stone Age with era-gated buildings, transport, and research.',
                style: { fontSize: '11px', color: PALETTE.inkMuted },
              }),
            ),
          );
          enableCard.appendChild(
            el('button', {
              type: 'button',
              text: 'Enable Nation Mode (Stone Age)',
              dataset: { action: 'enable-nation-mode-economy' },
              style: {
                background: PALETTE.vermilion,
                color: PALETTE.ink,
                border: `1px solid ${PALETTE.vermilion}`,
                borderRadius: '3px',
                padding: '6px 12px',
                fontWeight: '700',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              },
              onclick: handleEnableNationMode,
            }),
          );
          pane.appendChild(enableCard);
        } else {
          const statusCard = makePanel({ borderLeft: `3px solid ${PALETTE.green}` });
          statusCard.appendChild(
            el('div', {
              text: `Nation Mode Active — ${era ? era.name : 'Stone Age'}`,
              style: { fontWeight: '700', color: PALETTE.green },
            }),
          );
          pane.appendChild(statusCard);
        }

        // Power Grid summary (when nationPower exists or Nation Mode is active)
        const rawPower = state && state.nationPower && typeof state.nationPower === 'object' ? state.nationPower : null;
        if (rawPower || enabled) {
          const generatedMW = Number(rawPower?.generatedMW) || 0;
          const demandMW = Number(rawPower?.demandMW) || 0;
          const ratio = typeof rawPower?.ratio === 'number' && Number.isFinite(rawPower.ratio)
            ? Math.max(0, Math.min(1, rawPower.ratio))
            : (demandMW > 0 ? Math.max(0, Math.min(1, generatedMW / demandMW)) : 1);
          const ratioPct = Math.round(ratio * 100);
          const fmtMw = (v) => (Number.isInteger(v) ? num(v) : v.toFixed(1));

          let statusLabel = 'Balanced';
          let statusColor = demandMW > 0 ? PALETTE.brass : PALETTE.inkMuted;
          if (demandMW > 0 && (ratio < 1 || generatedMW < demandMW)) {
            statusLabel = 'Brownout';
            statusColor = PALETTE.vermilion;
          } else if (generatedMW > demandMW) {
            statusLabel = 'Surplus';
            statusColor = PALETTE.green;
          }

          const powerHeader = el(
            'div',
            {
              style: {
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                margin: '10px 0 6px',
                paddingBottom: '4px',
                borderBottom: `1px solid ${PALETTE.border}`,
              },
            },
            el('span', {
              text: 'Power Grid',
              style: {
                fontSize: '11px',
                fontWeight: '700',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: PALETTE.brass,
              },
            }),
            el('span', {
              text: statusLabel,
              dataset: { role: 'power-grid-status', status: statusLabel.toLowerCase() },
              style: {
                fontSize: '10px',
                fontWeight: '700',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                padding: '1px 6px',
                borderRadius: '3px',
                background: PALETTE.bgInset,
                border: `1px solid ${statusColor}`,
                color: statusColor,
              },
            }),
          );
          const powerSection = el('div', { dataset: { role: 'power-grid-section' } });
          powerSection.appendChild(powerHeader);
          const supplyPct = demandMW > 0
            ? Math.min(150, Math.round((generatedMW / demandMW) * 100))
            : (generatedMW > 0 ? 150 : 100);
          const powerGaugeColor = statusLabel === 'Brownout'
            ? CHART_PALETTE.bad
            : (statusLabel === 'Surplus' ? CHART_PALETTE.good : CHART_PALETTE.accent);
          const powerBalanceRow = el(
            'div.ui-chart-strip',
            { dataset: { role: 'power-balance-gauge' }, style: { justifyContent: 'space-between' } },
            el('span', {
              text: `Supply vs Demand (${demandMW > 0 ? Math.round((generatedMW / demandMW) * 100) : ratioPct}% · 100% target)`,
              style: { fontSize: '10px', color: PALETTE.inkMuted },
            }),
            svgNode(
              gaugeBarSvg({
                value: supplyPct,
                max: 150,
                width: 210,
                height: 10,
                color: powerGaugeColor,
                markerAt: 100,
                ariaLabel: `Power grid ${statusLabel}: ${fmtMw(generatedMW)} MW / ${fmtMw(demandMW)} MW`,
              }),
              'ui-diagram-box',
            ),
          );
          powerSection.appendChild(powerBalanceRow);
          powerSection.appendChild(
            makeKpiRow([
              { label: 'Generated', value: `${fmtMw(generatedMW)} MW`, color: generatedMW > 0 ? PALETTE.green : PALETTE.inkMuted },
              { label: 'Demand', value: `${fmtMw(demandMW)} MW`, color: demandMW > generatedMW ? PALETTE.vermilion : PALETTE.ink },
              { label: 'Grid Ratio', value: `${ratioPct}%`, color: ratioPct >= 100 ? PALETTE.green : (ratioPct >= 60 ? PALETTE.brass : PALETTE.vermilion) },
              { label: 'Status', value: statusLabel, color: statusColor },
            ]),
          );
          pane.appendChild(powerSection);
        }

        const np = state && state.nationPop && typeof state.nationPop === 'object' ? state.nationPop : null;
        const popTotal = Math.max(1, Number(np?.total) || 0);

        // Municipal & Utility Services KPI strip (when nationServices exists or Nation Mode is active)
        const rawServices = state && state.nationServices && typeof state.nationServices === 'object' ? state.nationServices : null;
        if (rawServices || enabled) {
          const clampRatioPct = (v) => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 100);
          const waterPct = clampRatioPct(rawServices?.waterRatio);
          const sewagePct = clampRatioPct(rawServices?.sewageRatio);
          const heatingPct = clampRatioPct(rawServices?.heatingRatio);
          const healthPct = clampRatioPct(rawServices?.healthRatio);
          const fireCov = Math.max(0, Number(rawServices?.fireCoverage) || 0);
          const marketCov = Math.max(0, Number(rawServices?.marketCoverage) || 0);
          const fireRatio = Math.min(1, fireCov / popTotal);
          const marketRatio = Math.min(1, marketCov / popTotal);
          const firePct = Math.round(fireRatio * 100);
          const marketPct = Math.round(marketRatio * 100);
          const storageCap = Number(rawServices?.storageCap) || 0;
          const customsExportPerDay = Number(rawServices?.customsExportPerDay) || 0;

          const ratioColor = (pct) => (pct >= 80 ? PALETTE.green : (pct >= 40 ? PALETTE.brass : PALETTE.vermilion));
          const covColor = (fireRatio > 0 && marketRatio > 0)
            ? ((fireRatio >= 0.8 && marketRatio >= 0.8) ? PALETTE.green : PALETTE.brass)
            : ((fireRatio > 0 || marketRatio > 0) ? PALETTE.brass : PALETTE.inkMuted);

          const serviceKpis = [
            { label: 'Water Supply', value: `${waterPct}%`, color: ratioColor(waterPct) },
            { label: 'Sewage', value: `${sewagePct}%`, color: ratioColor(sewagePct) },
            { label: 'Heating', value: `${heatingPct}%`, color: ratioColor(heatingPct) },
            { label: 'Healthcare', value: `${healthPct}%`, color: ratioColor(healthPct) },
            { label: 'Fire / Market', value: `${firePct}% / ${marketPct}%`, color: covColor },
            { label: 'Storage Cap', value: num(storageCap), color: storageCap > 0 ? PALETTE.brass : PALETTE.inkMuted },
          ];
          if (customsExportPerDay > 0) {
            serviceKpis.push({
              label: 'Customs Export',
              value: `+$${num(customsExportPerDay)}/d`,
              color: PALETTE.brass,
            });
          }

          const servicesSection = el('div', { dataset: { role: 'municipal-services-section' } });
          servicesSection.appendChild(makeSectionTitle('Municipal & Utility Services'));
          const radialServices = [
            { id: 'water', label: 'Water', frac: waterPct / 100, pct: waterPct },
            { id: 'sewage', label: 'Sewage', frac: sewagePct / 100, pct: sewagePct },
            { id: 'heating', label: 'Heating', frac: heatingPct / 100, pct: heatingPct },
            { id: 'healthcare', label: 'Healthcare', frac: healthPct / 100, pct: healthPct },
            { id: 'fire', label: 'Fire', frac: fireRatio, pct: firePct },
            { id: 'market', label: 'Market', frac: marketRatio, pct: marketPct },
          ];
          const radialStrip = el('div.ui-radial-strip', { dataset: { role: 'municipal-radial-strip' } });
          for (const svc of radialServices) {
            radialStrip.appendChild(
              el(
                'div.ui-radial-item',
                { dataset: { service: svc.id } },
                svgNode(
                  radialGaugeSvg({
                    frac: svc.frac,
                    size: 38,
                    strokeWidth: 4,
                    label: `${svc.pct}%`,
                    ariaLabel: `${svc.label} ${svc.pct}%`,
                  }),
                  'ui-diagram-box',
                ),
                el('span.ui-radial-caption', { text: svc.label }),
              ),
            );
          }
          servicesSection.appendChild(radialStrip);
          servicesSection.appendChild(makeKpiRow(serviceKpis));
          pane.appendChild(servicesSection);
        }

        // Nation population summary (when nationPop exists)
        if (np) {
          pane.appendChild(makeSectionTitle('Nation Population'));
          const total = Number(np.total) || 0;
          const uneducated = Number(np.uneducated) || 0;
          const basicEducated = Number(np.basicEducated) || 0;
          const universityEducated = Number(np.universityEducated) || 0;
          const happiness = Number(np.happiness) || 0;
          const housing = computeHousingSummary(state, NATION_BUILDING_BY_ID);
          const edu = computeEducationSummary(state, NATION_BUILDING_BY_ID);
          const cgRatio = Math.max(0, Math.min(1, Number(np.consumerGoodsRatio) || 0));
          const cgPct = Math.round(cgRatio * 100);
          const totalEduSeats = (Number(edu.schoolSeats) || 0) + (Number(edu.universitySeats) || 0);
          const eduPct = Math.round(Math.max(0, Math.min(1, totalEduSeats / Math.max(1, popTotal))) * 100);
          const housingColor = housing.homeless === 0 && housing.housingCapacity > 0
            ? PALETTE.green
            : (housing.housingCapacity > 0 ? PALETTE.brass : (total > 0 ? PALETTE.vermilion : PALETTE.inkMuted));
          const cgColor = cgPct >= 75 ? PALETTE.green : (cgPct >= 30 ? PALETTE.brass : PALETTE.inkMuted);

          pane.appendChild(
            makeKpiRow([
              { label: 'Total Pop', value: num(total), color: PALETTE.ink },
              { label: 'Uneducated', value: num(uneducated), color: PALETTE.inkMuted },
              { label: 'Basic Edu', value: num(basicEducated), color: PALETTE.brass },
              { label: 'University', value: num(universityEducated), color: PALETTE.green },
              { label: 'Happiness', value: `${Math.round(happiness)}%`, color: happiness >= 60 ? PALETTE.green : PALETTE.vermilion },
            ]),
          );
          pane.appendChild(
            makeKpiRow([
              { label: 'Housing', value: `${num(housing.housed)}/${num(housing.housingCapacity)}`, color: housingColor },
              { label: 'Education', value: `${eduPct}% (${num(totalEduSeats)} seats)`, color: eduPct >= 60 ? PALETTE.green : PALETTE.brass },
              { label: 'Consumer Goods', value: `${cgPct}%`, color: cgColor },
            ]),
          );

          const housedCount = Math.max(0, Number(housing.housed) || 0);
          const housingCap = Math.max(0, Number(housing.housingCapacity) || 0);
          const vacantCap = Math.max(0, housingCap - housedCount);
          const homelessCount = Math.max(0, Number(housing.homeless) || 0);
          const housingSegments = [
            { label: 'Housed', value: housedCount, color: CHART_PALETTE.good },
          ];
          if (vacantCap > 0) housingSegments.push({ label: 'Vacant', value: vacantCap, color: CHART_PALETTE.info });
          if (homelessCount > 0) housingSegments.push({ label: 'Homeless', value: homelessCount, color: CHART_PALETTE.bad });

          const popBarsStrip = el(
            'div.ui-chart-strip',
            { style: { justifyContent: 'space-between' } },
            el(
              'div.ui-chart-cell',
              { dataset: { role: 'education-stacked-bar' }, style: { flex: '1', minWidth: '180px' } },
              el(
                'div.ui-chart-label',
                null,
                el('span', { text: 'Population Education' }),
                el('span', { text: `${num(uneducated)} / ${num(basicEducated)} / ${num(universityEducated)}` }),
              ),
              svgNode(
                stackedBarSvg({
                  segments: [
                    { label: 'Uneducated', value: uneducated, color: CHART_PALETTE.muted },
                    { label: 'Basic', value: basicEducated, color: CHART_PALETTE.accent },
                    { label: 'University', value: universityEducated, color: CHART_PALETTE.good },
                  ],
                  total: Math.max(total, uneducated + basicEducated + universityEducated, 1),
                  width: 220,
                  height: 10,
                  ariaLabel: `Education: ${uneducated} uneducated, ${basicEducated} basic, ${universityEducated} university`,
                }),
                'ui-diagram-box',
              ),
            ),
            el(
              'div.ui-chart-cell',
              { dataset: { role: 'housing-stacked-bar' }, style: { flex: '1', minWidth: '180px' } },
              el(
                'div.ui-chart-label',
                null,
                el('span', { text: 'Housing Occupancy' }),
                el('span', { text: `${num(housedCount)} / ${num(housingCap)}` }),
              ),
              svgNode(
                stackedBarSvg({
                  segments: housingSegments,
                  total: Math.max(housingCap, housedCount + homelessCount, 1),
                  width: 220,
                  height: 10,
                  ariaLabel: `Housing occupancy: ${housedCount} housed of ${housingCap} capacity`,
                }),
                'ui-diagram-box',
              ),
            ),
          );
          pane.appendChild(popBarsStrip);
        }

        // Workforce summary
        pane.appendChild(makeSectionTitle('Workforce Summary'));
        const wf = state && state.workforce ? state.workforce : null;
        if (isNationMode(state) && np) {
          const activeWorkers = resolveActiveWorkers(np);
          const activeScientists = Number(np.activeScientists) || 0;
          const unemploymentRate = Math.max(0, Math.min(1, Number(np.unemploymentRate) || 0));
          const unemploymentPct = Math.round(unemploymentRate * 100);
          const researchMult = typeof np.researchMultiplier === 'number' && Number.isFinite(np.researchMultiplier)
            ? np.researchMultiplier
            : 1;
          const unemployedEst = Math.max(0, Math.round(Math.max(Number(np.total) || 0, activeWorkers + activeScientists) * unemploymentRate));
          pane.appendChild(
            makeKpiRow([
              { label: 'Active Workers', value: num(activeWorkers), color: PALETTE.ink },
              { label: 'Scientists', value: num(activeScientists), color: PALETTE.brass },
              { label: 'Unemployment %', value: `${unemploymentPct}%`, color: unemploymentPct > 25 ? PALETTE.vermilion : PALETTE.inkMuted },
              { label: 'Research Mult', value: `${researchMult.toFixed(2)}x`, color: researchMult >= 1 ? PALETTE.green : PALETTE.vermilion },
            ]),
          );
          pane.appendChild(
            el(
              'div.ui-chart-strip',
              { dataset: { role: 'workforce-stacked-bar' }, style: { justifyContent: 'space-between' } },
              el('span', {
                text: `Workforce Split (Employed ${num(activeWorkers)} · Scientists ${num(activeScientists)} · Unemployed ${num(unemployedEst)})`,
                style: { fontSize: '10px', color: PALETTE.inkMuted },
              }),
              svgNode(
                stackedBarSvg({
                  segments: [
                    { label: 'Employed', value: activeWorkers, color: CHART_PALETTE.good },
                    { label: 'Scientists', value: activeScientists, color: CHART_PALETTE.accent },
                    { label: 'Unemployed', value: unemployedEst, color: CHART_PALETTE.bad },
                  ],
                  total: Math.max(activeWorkers + activeScientists + unemployedEst, 1),
                  width: 220,
                  height: 10,
                  ariaLabel: `Workforce: ${activeWorkers} employed, ${activeScientists} scientists, ${unemployedEst} unemployed`,
                }),
                'ui-diagram-box',
              ),
            ),
          );
        } else if (wf && typeof wf === 'object') {
          const totalWorkers = Number(wf.totalWorkers) || 0;
          const employed = Number(wf.employed) || 0;
          const unemployed = Number(wf.unemployed != null ? wf.unemployed : Math.max(0, totalWorkers - employed)) || 0;
          const totalJobs = Number(wf.totalJobs) || 0;
          pane.appendChild(
            makeKpiRow([
              { label: 'Total Workers', value: num(totalWorkers), color: PALETTE.ink },
              { label: 'Employed', value: num(employed), color: PALETTE.green },
              { label: 'Unemployed', value: num(unemployed), color: unemployed > 0 ? PALETTE.vermilion : PALETTE.inkMuted },
              { label: 'Total Jobs', value: num(totalJobs), color: PALETTE.brass },
            ]),
          );
          pane.appendChild(
            el(
              'div.ui-chart-strip',
              { dataset: { role: 'workforce-stacked-bar' }, style: { justifyContent: 'space-between' } },
              el('span', {
                text: `Workforce Split (Employed ${num(employed)} · Unemployed ${num(unemployed)})`,
                style: { fontSize: '10px', color: PALETTE.inkMuted },
              }),
              svgNode(
                stackedBarSvg({
                  segments: [
                    { label: 'Employed', value: employed, color: CHART_PALETTE.good },
                    { label: 'Unemployed', value: unemployed, color: CHART_PALETTE.bad },
                  ],
                  total: Math.max(totalWorkers, employed + unemployed, 1),
                  width: 220,
                  height: 10,
                  ariaLabel: `Workforce: ${employed} employed, ${unemployed} unemployed`,
                }),
                'ui-diagram-box',
              ),
            ),
          );
        } else {
          pane.appendChild(
            makePanel({ color: PALETTE.inkMuted, fontSize: '11px' }),
          );
          setText(pane.children[pane.children.length - 1], 'Workforce telemetry inactive or not yet computed.');
        }

        // Material stockpiles (Raw & Refined)
        const stockpiles = getStockpileMap(state);
        const rawEntries = [];
        const refinedEntries = [];
        for (const [id, qty] of Object.entries(stockpiles)) {
          const amount = Number(qty) || 0;
          const entry = { id, name: labelFromId(id), amount };
          if (classifyMaterial(id) === 'raw') rawEntries.push(entry);
          else refinedEntries.push(entry);
        }

        const renderMaterialGroup = (title, entries, groupKey) => {
          pane.appendChild(makeSectionTitle(title));
          const container = el('div', {
            dataset: { materialGroup: groupKey },
            style: { display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '6px' },
          });
          if (!entries.length) {
            container.appendChild(
              el('div', {
                text: `No ${title.toLowerCase()} stockpiled yet.`,
                style: {
                  background: PALETTE.bgPanel,
                  border: `1px solid ${PALETTE.border}`,
                  borderRadius: '3px',
                  padding: '7px 9px',
                  color: PALETTE.inkMuted,
                  fontSize: '11px',
                },
              }),
            );
          } else {
            for (const item of entries) {
              container.appendChild(
                el(
                  'div',
                  {
                    dataset: { resourceId: item.id },
                    style: {
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      background: PALETTE.bgPanel,
                      border: `1px solid ${PALETTE.border}`,
                      borderRadius: '3px',
                      padding: '6px 9px',
                    },
                  },
                  el(
                    'span',
                    { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
                    makeInlineSvgBox(getResourceCargoSvg(item.id), 18, 'resource-icon'),
                    el('span', { text: item.name, style: { fontWeight: '600', color: PALETTE.ink } }),
                  ),
                  el('span', {
                    text: num(item.amount),
                    style: {
                      fontWeight: '700',
                      color: item.amount > 0 ? PALETTE.brass : PALETTE.inkMuted,
                    },
                  }),
                ),
              );
            }
          }
          pane.appendChild(container);
        };

        renderMaterialGroup('Raw Resources', rawEntries, 'raw');
        renderMaterialGroup('Refined & Manufactured', refinedEntries, 'refined');

        // Active Construction Sites
        pane.appendChild(makeSectionTitle('Active Construction Sites'));
        const sites = state && Array.isArray(state.nationConstructionSites)
          ? state.nationConstructionSites
          : [];
        const sitesContainer = el('div', {
          dataset: { role: 'construction-sites' },
          style: { display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '6px' },
        });
        if (!sites.length) {
          sitesContainer.appendChild(
            el('div', {
              text: 'No active construction sites.',
              style: {
                background: PALETTE.bgPanel,
                border: `1px solid ${PALETTE.border}`,
                borderRadius: '3px',
                padding: '7px 9px',
                color: PALETTE.inkMuted,
                fontSize: '11px',
              },
            }),
          );
        } else {
          for (const site of sites) {
            if (!site) continue;
            const def = NATION_BUILDING_BY_ID[site.buildingId] || null;
            const siteName = (def && def.name) || labelFromId(site.buildingId);
            const pct = Math.round(Math.max(0, Math.min(1, Number(site.progress) || 0)) * 100);
            const statusText = site.status === 'under_construction' ? 'Building' : 'Awaiting Materials';
            const card = makePanel({ marginBottom: '0', padding: '7px 9px' });
            card.dataset.siteId = site.id || site.buildingId;
            card.appendChild(
              el(
                'div',
                {
                  style: {
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '4px',
                  },
                },
                el('span', {
                  text: `${siteName} (${statusText})`,
                  style: { fontWeight: '700', color: PALETTE.ink },
                }),
                el('span', {
                  text: `${pct}%`,
                  style: {
                    fontWeight: '700',
                    color: pct >= 100 ? PALETTE.green : PALETTE.brass,
                  },
                }),
              ),
            );
            card.appendChild(makeProgressBar(site.progress, pct > 0 ? PALETTE.green : PALETTE.brass));

            const reqMap = site.required && typeof site.required === 'object' ? site.required : {};
            const delMap = site.delivered && typeof site.delivered === 'object' ? site.delivered : {};
            const matRow = el('div', {
              style: {
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
                marginTop: '5px',
                fontSize: '10px',
              },
            });
            for (const [resId, reqQty] of Object.entries(reqMap)) {
              const req = Number(reqQty) || 0;
              const del = Number(delMap[resId]) || 0;
              const met = del >= req;
              matRow.appendChild(
                el('span', {
                  text: `${labelFromId(resId)}: ${num(del)}/${num(req)}`,
                  style: {
                    padding: '2px 5px',
                    borderRadius: '2px',
                    background: PALETTE.bgInset,
                    border: `1px solid ${met ? PALETTE.green : PALETTE.border}`,
                    color: met ? PALETTE.green : PALETTE.inkMuted,
                  },
                }),
              );
            }
            card.appendChild(matRow);
            sitesContainer.appendChild(card);
          }
        }
        pane.appendChild(sitesContainer);

        // Active Freight Convoys
        pane.appendChild(makeSectionTitle('Active Freight Convoys'));
        const logSummary = getLogisticsSummary(state);
        const convoyHeader = makePanel({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '7px 9px',
          marginBottom: '6px',
        });
        convoyHeader.appendChild(
          el(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            el('div', {
              html: getNationVehicleSvg(logSummary.convoyVehicleId),
              style: { width: '38px', height: '24px', flexShrink: '0' },
            }),
            el(
              'div',
              null,
              el('div', {
                text: `${labelFromId(logSummary.convoyVehicleId)} (Cap ${num(logSummary.convoyCapacity)})`,
                style: { fontWeight: '700', color: PALETTE.ink, fontSize: '11px' },
              }),
              el('div', {
                text: `${num(logSummary.activeConvoys)} active • ${num(logSummary.inTransitTons)}t in transit • ${num(logSummary.pendingSites)} pending sites`,
                style: { fontSize: '10px', color: PALETTE.inkMuted },
              }),
            ),
          ),
        );
        pane.appendChild(convoyHeader);

        const convoys = state && Array.isArray(state.nationConvoys) ? state.nationConvoys : [];
        const convoysContainer = el('div', {
          dataset: { role: 'freight-convoys' },
          style: { display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '6px' },
        });
        if (!convoys.length) {
          convoysContainer.appendChild(
            el('div', {
              text: 'No freight convoys currently in transit.',
              style: {
                background: PALETTE.bgPanel,
                border: `1px solid ${PALETTE.border}`,
                borderRadius: '3px',
                padding: '7px 9px',
                color: PALETTE.inkMuted,
                fontSize: '11px',
              },
            }),
          );
        } else {
          for (const convoy of convoys) {
            if (!convoy) continue;
            const vId = convoy.vehicleId || logSummary.convoyVehicleId;
            const targetSite = sites.find((s) => s && s.id === convoy.siteId);
            const targetDef = targetSite ? NATION_BUILDING_BY_ID[targetSite.buildingId] : null;
            const targetName = (targetDef && targetDef.name)
              || (targetSite ? labelFromId(targetSite.buildingId) : null)
              || (convoy.siteId || 'Site');
            const daysRem = Math.max(0, Number(convoy.daysRemaining) || 0);
            convoysContainer.appendChild(
              el(
                'div',
                {
                  dataset: { convoyId: convoy.id || '' },
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    background: PALETTE.bgPanel,
                    border: `1px solid ${PALETTE.border}`,
                    borderRadius: '3px',
                    padding: '5px 9px',
                  },
                },
                el(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                  el('div', {
                    html: getNationVehicleSvg(vId),
                    style: { width: '30px', height: '18px', flexShrink: '0' },
                  }),
                  el('span', {
                    text: `${num(convoy.qty)} ${labelFromId(convoy.resourceId)} → ${targetName}`,
                    style: { fontWeight: '600', color: PALETTE.ink },
                  }),
                ),
                el('span', {
                  text: `${daysRem}d ETA`,
                  style: { fontWeight: '700', color: PALETTE.brass, whiteSpace: 'nowrap' },
                }),
              ),
            );
          }
        }
        pane.appendChild(convoysContainer);
      };

      let lastSignature = null;

      const computeSignature = (state) => {
        const enabled = isNationMode(state);
        const nation = (state && state.nation) || {};
        const era = nation.era || '';
        const rp = Number(nation.rp) || 0;
        const rpPerDay = enabled
          ? (Number(nation.rpPerDay) > 0 ? Number(nation.rpPerDay) : computeDailyNationRp(state))
          : 0;
        const activeTechId = nation.activeTechId || '';
        const unlockedLen = Array.isArray(nation.unlocked) ? nation.unlocked.length : 0;

        const pwr = state && state.nationPower && typeof state.nationPower === 'object' ? state.nationPower : null;
        const pwrSig = pwr
          ? `${Number(pwr.generatedMW) || 0}:${Number(pwr.demandMW) || 0}:${pwr.ratio ?? ''}`
          : '';

        const svc = state && state.nationServices && typeof state.nationServices === 'object' ? state.nationServices : null;
        const svcSig = svc
          ? `${Math.round((Number(svc.waterRatio) || 0) * 100)}:${Math.round((Number(svc.sewageRatio) || 0) * 100)}:${Math.round((Number(svc.heatingRatio) || 0) * 100)}:${Math.round((Number(svc.healthRatio) || 0) * 100)}:${Number(svc.fireCoverage) || 0}:${Number(svc.marketCoverage) || 0}:${Number(svc.storageCap) || 0}:${Number(svc.customsExportPerDay) || 0}`
          : '';

        const stockpiles = getStockpileMap(state);
        const stockSig = Object.entries(stockpiles)
          .map(([k, v]) => `${k}=${Number(v) || 0}`)
          .join(',');

        const nationVersion = state?.nationVersion ?? 0;
        const bldgsLen = state && Array.isArray(state.nationBuildings) ? state.nationBuildings.length : 0;
        const sites = state && Array.isArray(state.nationConstructionSites) ? state.nationConstructionSites : [];
        const sitesSig = `${sites.length}:${sites.map((s) => {
          if (!s) return '';
          const del = s.delivered && typeof s.delivered === 'object'
            ? Object.entries(s.delivered).map(([k, v]) => `${k}=${Number(v) || 0}`).join(';')
            : '';
          return `${s.id || s.buildingId}:${s.status}:${Math.round((Number(s.progress) || 0) * 100)}:${del}`;
        }).join(',')}`;

        const convoys = state && Array.isArray(state.nationConvoys) ? state.nationConvoys : [];
        const convoysSig = `${convoys.length}:${convoys.map((c) => (c ? `${c.id || ''}:${Number(c.daysRemaining) || 0}` : '')).join(',')}`;

        const np = state && state.nationPop && typeof state.nationPop === 'object' ? state.nationPop : null;
        const activeWorkers = resolveActiveWorkers(np);
        const popSig = np
          ? `${Number(np.total) || 0}:${Number(np.uneducated) || 0}:${Number(np.basicEducated) || 0}:${Number(np.universityEducated) || 0}:${Math.round(Number(np.happiness) || 0)}:${activeWorkers}:${Number(np.activeScientists) || 0}:${Math.round((Number(np.consumerGoodsRatio) || 0) * 100)}:${Math.round((Number(np.unemploymentRate) || 0) * 100)}:${np.researchMultiplier ?? ''}`
          : '';

        const wf = state && state.workforce && typeof state.workforce === 'object' ? state.workforce : null;
        const wfSig = wf
          ? `${Number(wf.totalWorkers) || 0}:${Number(wf.employed) || 0}:${Number(wf.unemployed) || 0}:${Number(wf.totalJobs) || 0}`
          : '';

        const chronicleLen = state && Array.isArray(state.nationChronicle) ? state.nationChronicle.length : 0;
        const milestonesLen = state?.nationMilestonesUnlocked?.length || 0;
        const chronicleSig = `${chronicleLen}:${milestonesLen}`;
        const overlayOn = Boolean(app && app.renderer && app.renderer.overlay && app.renderer.overlay.deposits);
        const mapSig = `${state && state.map ? `${state.map.width || 0}x${state.map.height || 0}` : ''}:${state?.seed ?? 0}`;

        return [
          activeTab,
          enabled ? '1' : '0',
          nationVersion,
          era,
          rp,
          rpPerDay,
          activeTechId,
          unlockedLen,
          pwrSig,
          svcSig,
          stockSig,
          bldgsLen,
          sitesSig,
          convoysSig,
          popSig,
          wfSig,
          chronicleSig,
          overlayOn ? '1' : '0',
          mapSig,
        ].join('|');
      };

      const refresh = (force = false) => {
        const state = getState();
        const sig = computeSignature(state);
        if (!force && sig === lastSignature) return;
        lastSignature = sig;
        syncTabStyles();
        if (activeTab === 'eras') {
          renderErasTab(state);
        } else if (activeTab === 'deposits') {
          renderDepositsTab(state);
        } else if (activeTab === 'economy') {
          renderEconomyTab(state);
        } else if (activeTab === 'chronicle') {
          renderChroniclePane(panes.chronicle, state);
        }
      };

      refresh(true);
      return refresh;
    },
  });
}
