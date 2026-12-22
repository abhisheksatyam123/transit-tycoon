/**
 * 10,000 Years of Human History — Chronicle, Tech Tree & Wilderness Actions Window.
 *
 * Guides the player from 8000 BCE untamed jungle through agriculture, metallurgy,
 * steam, electrification, silicon & robotics to The Singularity.
 */
import { el, clear } from '../../core/dom.js';
import { num } from '../../core/format.js';
import { heading } from '../common.js';
import { gaugeBarSvg, escSvg } from '../../core/svgCharts.js';
import {
  HISTORY_10K_ERAS,
  WILDERNESS_MAP_CONFIG,
  formatHistoryYear,
  historyEraForYear,
} from '../../../config/progression/history10k.js';
import {
  HISTORY_10K_TECHS,
  HISTORY_10K_TECH_BY_ID,
} from '../../../config/progression/history10kTechs.js';
import {
  ensureHistoryTechState,
  availableHistoryTechs,
  researchHistoryTech,
  getHistoryTechBonuses,
  getPlayerNextGuidance,
} from '../../../simulation/progression/history10kProgression.js';
import {
  canIndustrialize,
  queueJungleClear,
  convertClearedToFarm,
} from '../../../simulation/world/wildernessMap.js';
import { surveyDepositsAround } from '../../../simulation/industry/resourceFlow.js';
import { manhattan } from '../../../simulation/core/state.js';

function isWaterTile(tile) {
  return !tile || tile.terrain === 'water' || tile.terrain === 'river' || tile.terrain === 'canal';
}

/**
 * Resolve the capital/starting town used as the anchor for quick wilderness actions.
 * @param {any} state
 * @returns {{ x: number, y: number, name: string } | null}
 */
export function findAnchorTown(state) {
  const towns = Array.isArray(state?.towns) ? state.towns : [];
  const cap = towns.find((t) => t && t.isCapital) || towns[0];
  if (cap && Number.isFinite(cap.x) && Number.isFinite(cap.y)) {
    return { x: cap.x, y: cap.y, name: cap.name || 'Settlement' };
  }
  const map = state?.map;
  if (map && map.width > 0 && map.height > 0) {
    return { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2), name: 'Center' };
  }
  return null;
}

/**
 * Find the nearest untamed jungle/forest tile not already queued for clearing.
 * @param {any} state
 * @param {{ x: number, y: number } | null} [anchor]
 * @returns {{ x: number, y: number, dist: number } | null}
 */
export function findNearestJungleTile(state, anchor = null) {
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles) || !(map.width > 0) || !(map.height > 0)) return null;
  const origin = anchor || findAnchorTown(state);
  if (!origin) return null;

  const jobs = Array.isArray(state?.history10k?.clearingJobs) ? state.history10k.clearingJobs : [];
  const queued = new Set(jobs.map((j) => `${j.x},${j.y}`));

  let best = null;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.tiles[y * map.width + x];
      if (!tile || isWaterTile(tile)) continue;
      if (tile.terrain !== 'forest' && !tile.wilderness) continue;
      if (queued.has(`${x},${y}`)) continue;
      const dist = manhattan(origin.x, origin.y, x, y);
      if (!best || dist < best.dist) {
        best = { x, y, dist };
      }
    }
  }
  return best;
}

/**
 * Find the nearest cleared, non-farmable-obstacle grass tile ready to convert into farmland.
 * Prefers explicitly cleared tiles outside the town center tile.
 * @param {any} state
 * @param {{ x: number, y: number } | null} [anchor]
 * @returns {{ x: number, y: number, dist: number } | null}
 */
export function findNearestClearedFarmableTile(state, anchor = null) {
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles) || !(map.width > 0) || !(map.height > 0)) return null;
  const origin = anchor || findAnchorTown(state);
  if (!origin) return null;

  let bestCleared = null;
  let bestFallback = null;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (x === origin.x && y === origin.y) continue;
      const tile = map.tiles[y * map.width + x];
      if (!tile || isWaterTile(tile)) continue;
      if (tile.terrain !== 'grass' || tile.wilderness) continue;
      if (tile.farmland || tile.building || tile.road || tile.rail) continue;
      const dist = manhattan(origin.x, origin.y, x, y);
      if (tile.cleared) {
        if (!bestCleared || dist < bestCleared.dist) bestCleared = { x, y, dist };
      } else if (!bestFallback || dist < bestFallback.dist) {
        bestFallback = { x, y, dist };
      }
    }
  }
  return bestCleared || bestFallback;
}

/**
 * Queue a 5-day jungle-clearing job on the nearest untamed jungle tile to the capital.
 * @param {any} state
 */
export function executeClearNearbyJungle(state) {
  const target = findNearestJungleTile(state);
  if (!target) {
    return { ok: false, error: 'No untamed jungle tiles left to clear' };
  }
  const res = queueJungleClear(state, target.x, target.y);
  return { ...res, x: target.x, y: target.y };
}

/**
 * Convert the nearest cleared grass tile into productive agricultural farmland.
 * @param {any} state
 */
export function executeConvertClearedToFarm(state) {
  const target = findNearestClearedFarmableTile(state);
  if (!target) {
    return { ok: false, error: 'No cleared grass tile available — clear nearby jungle first' };
  }
  const res = convertClearedToFarm(state, target.x, target.y);
  return { ...res, x: target.x, y: target.y };
}

/**
 * Run a geological survey around the capital/start town to reveal hidden mineral veins.
 * @param {any} state
 * @param {number} [radius=18]
 */
export function executeGeologicalSurvey(state, radius = 18) {
  const anchor = findAnchorTown(state);
  if (!anchor) {
    return { ok: false, error: 'No settlement found to survey around', depositTiles: 0, avgRichness: 0, mines: [], mineralTypes: [] };
  }
  const result = surveyDepositsAround(state, anchor.x, anchor.y, radius);
  const mineralTypes = new Set();
  const map = state?.map;
  if (map && Array.isArray(map.tiles) && map.width > 0 && map.height > 0) {
    const x0 = Math.max(0, Math.floor(anchor.x - radius));
    const y0 = Math.max(0, Math.floor(anchor.y - radius));
    const x1 = Math.min(map.width - 1, Math.ceil(anchor.x + radius));
    const y1 = Math.min(map.height - 1, Math.ceil(anchor.y + radius));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (manhattan(anchor.x, anchor.y, x, y) > radius) continue;
        const tile = map.tiles[y * map.width + x];
        if (tile?.deposit?.surveyed && tile.deposit.type) {
          mineralTypes.add(tile.deposit.type);
        }
      }
    }
  }
  return {
    ok: true,
    anchor,
    radius,
    ...result,
    mineralTypes: Array.from(mineralTypes),
  };
}

function formatTechEffects(effects) {
  if (!effects) return '';
  const parts = [];
  if (effects.foodMult) parts.push(`+${Math.round(effects.foodMult * 100)}% Food`);
  if (effects.clearSpeedMult) parts.push(`+${Math.round(effects.clearSpeedMult * 100)}% Clearing`);
  if (effects.factoryMult) parts.push(`+${Math.round(effects.factoryMult * 100)}% Factory`);
  if (effects.researchMult) parts.push(`+${Math.round(effects.researchMult * 100)}% Research`);
  return parts.join(' · ');
}

function resolveActiveEra(h10) {
  if (h10?.eraId) {
    const found = HISTORY_10K_ERAS.find((e) => e.id === h10.eraId);
    if (found) return found;
  }
  return historyEraForYear(h10 ? h10.historicalYear : -8000);
}

/**
 * Open the 10,000 Years of Human History Chronicle, Tech Tree & Wilderness Actions window.
 * @param {import('../../core/app.js').App} app
 */
export function openHistory10k(app) {
  return app.wm.open('history10k', {
    title: '10,000 Years of History — Chronicle & Tech',
    width: 440,
    build(body) {
      const bannerBox = el('div', { style: { marginBottom: '8px' } });
      const navRow = el('div.btn-row', { style: { flexWrap: 'wrap', gap: '6px', marginBottom: '8px' } });
      const wildBox = el('div', { style: { marginBottom: '8px' } });
      const actionRow = el('div.btn-row', { style: { flexWrap: 'wrap', gap: '6px', marginBottom: '6px' } });
      const statusMsg = el('div.small.muted', { style: { minHeight: '16px', marginBottom: '8px' } });
      const techSummary = el('div.small.muted', { style: { marginBottom: '6px' } });
      const availTechBox = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '8px' } });
      const unlockedTechBox = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px' } });
      const chronicleBox = el('div', {
        style: {
          maxHeight: '180px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          paddingRight: '4px',
        },
      });

      const openSingularityBtn = el('button.btn', {
        type: 'button',
        text: 'Singularity Core',
        onclick: () => app.open?.('singularity'),
      });
      const openTradeBtn = el('button.btn', {
        type: 'button',
        text: 'Border Customs',
        onclick: () => app.open?.('trade'),
      });
      navRow.append(openSingularityBtn, openTradeBtn);

      const clearBtn = el('button.btn', {
        type: 'button',
        text: `Clear Nearby Jungle (${WILDERNESS_MAP_CONFIG.jungleClearDays}d)`,
        onclick: () => {
          const r = executeClearNearbyJungle(app.game.state);
          if (r.ok) {
            statusMsg.textContent = `Queued jungle clearing at (${r.x}, ${r.y}) — ${r.job.totalDays} days.`;
            app.toast?.(statusMsg.textContent, 'good');
          } else {
            statusMsg.textContent = r.error || 'Could not queue jungle clearing';
          }
          refresh();
        },
      });

      const farmBtn = el('button.btn', {
        type: 'button',
        text: 'Convert Cleared Land to Farm',
        onclick: () => {
          const r = executeConvertClearedToFarm(app.game.state);
          if (r.ok) {
            statusMsg.textContent = `Cultivated farmland at (${r.x}, ${r.y}) (+${r.farmland.outputFoodPerMonth} food/mo).`;
            app.toast?.(statusMsg.textContent, 'good');
          } else {
            statusMsg.textContent = r.error || 'Could not convert tile to farm';
          }
          refresh();
        },
      });

      const surveyBtn = el('button.btn', {
        type: 'button',
        text: 'Geological Survey',
        onclick: () => {
          const r = executeGeologicalSurvey(app.game.state, 18);
          if (r.ok) {
            if (r.depositTiles > 0) {
              const kinds = r.mineralTypes.length ? ` (${r.mineralTypes.join(', ')})` : '';
              statusMsg.textContent = `Surveyed ${r.depositTiles} mineral vein tile(s)${kinds}, avg richness ${r.avgRichness}%.`;
              app.toast?.(statusMsg.textContent, 'good');
            } else {
              statusMsg.textContent = `Surveyed radius ${r.radius} around ${r.anchor.name}: no mineral veins detected nearby.`;
            }
          } else {
            statusMsg.textContent = r.error || 'Survey failed';
          }
          refresh();
        },
      });

      actionRow.append(clearBtn, farmBtn, surveyBtn);

      body.append(
        bannerBox,
        navRow,
        heading('Wilderness & Agriculture'),
        wildBox,
        actionRow,
        statusMsg,
        heading('Historical Tech Tree (15 Techs)'),
        techSummary,
        availTechBox,
        unlockedTechBox,
        heading('History Learned Chronicle'),
        chronicleBox,
      );

      const refresh = () => {
        const st = app.game.state;
        const h10 = ensureHistoryTechState(st);
        const era = resolveActiveEra(h10);
        const guidance = getPlayerNextGuidance(st);
        const indGate = canIndustrialize(st);
        const gateCfg = WILDERNESS_MAP_CONFIG.industrializationGate;
        const bonuses = getHistoryTechBonuses(st);
        const available = availableHistoryTechs(st);

        const yearLabel = formatHistoryYear(h10 ? h10.historicalYear : -8000);
        const blockersHtml = guidance.blockers.length
          ? `<div class="small" style="color:#f59e0b;margin-top:3px;">Blockers: ${escSvg(guidance.blockers.join(' · '))}</div>`
          : '';

        bannerBox.innerHTML =
          `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:3px;">` +
          `<b>${escSvg(era.name)}</b>` +
          `<span class="mono small">${escSvg(yearLabel)} · ${guidance.progressPct}% Techs</span>` +
          `</div>` +
          `<div class="small muted" style="margin-bottom:6px;">${escSvg(era.desc)}</div>` +
          `<div style="padding:6px 8px;border:1px solid rgba(148,163,184,0.25);border-radius:4px;">` +
          `<div class="small"><b>Next Guidance: ${escSvg(guidance.headline)}</b></div>` +
          `<div class="small" style="margin-top:2px;">${escSvg(guidance.nextStep)}</div>` +
          (guidance.recommendedTechName
            ? `<div class="small muted" style="margin-top:2px;">Recommended Tech: <b>${escSvg(guidance.recommendedTechName)}</b></div>`
            : '') +
          blockersHtml +
          `</div>`;

        const activeJobs = Array.isArray(h10?.clearingJobs) ? h10.clearingJobs.length : 0;
        const timber = h10?.timberStock || 0;
        const foodProd = h10?.foodProducedPerMonth || 0;
        const foodDem = h10?.foodDemandPerMonth || 0;
        const foodRatio = h10?.foodRatio ?? 0;
        const gateColor = indGate.allowed ? '#4ade80' : '#f59e0b';
        const gateText = indGate.allowed
          ? 'UNLOCKED — Ready for Heavy Industry'
          : `LOCKED — ${indGate.missing.join(' · ')}`;

        wildBox.innerHTML =
          `<div class="small" style="display:flex;justify-content:space-between;">` +
          `<span>Farmland Tiles: <b>${num(indGate.farmTiles)} / ${num(gateCfg.minFarmTiles)}</b></span>` +
          `<span>Clearing Jobs: <b>${num(activeJobs)}</b> · Timber: <b>${num(timber)}</b></span>` +
          `</div>` +
          gaugeBarSvg({
            value: indGate.farmTiles,
            max: gateCfg.minFarmTiles,
            width: 396,
            height: 8,
            color: '#22c55e',
            ariaLabel: 'Farmland tiles progress',
          }) +
          `<div class="small" style="display:flex;justify-content:space-between;margin-top:5px;">` +
          `<span>Food Produced / Demand: <b>${num(foodProd)} / ${num(foodDem)}</b>/mo</span>` +
          `<span class="mono">Ratio: <b>${Math.round(foodRatio * 100)}%</b></span>` +
          `</div>` +
          gaugeBarSvg({
            value: Math.min(2, foodRatio),
            max: 2,
            width: 396,
            height: 8,
            markerAt: 1,
            ariaLabel: 'Food supply ratio',
          }) +
          `<div class="small" style="display:flex;justify-content:space-between;margin-top:5px;">` +
          `<span>Population: <b>${num(indGate.totalPop)} / ${num(gateCfg.minPopulation)}</b></span>` +
          `<span style="color:${gateColor};"><b>${escSvg(indGate.allowed ? 'Industrialization Unlocked' : 'Agrarian Gate')}</b></span>` +
          `</div>` +
          gaugeBarSvg({
            value: indGate.totalPop,
            max: gateCfg.minPopulation,
            width: 396,
            height: 8,
            color: '#38bdf8',
            ariaLabel: 'Population growth progress',
          }) +
          `<div class="small muted" style="margin-top:4px;">Industrialization Gate: <span style="color:${gateColor};">${escSvg(gateText)}</span></div>`;

        const unlockedIds = Array.isArray(h10?.unlockedTechs) ? h10.unlockedTechs : [];
        const totalRp = (Number(h10?.researchPoints) || 0) + (Number(st?.singularity?.researchPoints) || 0);
        techSummary.textContent =
          `Unlocked ${unlockedIds.length}/${HISTORY_10K_TECHS.length} · RP: ${num(Math.floor(totalRp))} · ` +
          `Bonuses: Food ×${bonuses.foodMult.toFixed(2)} · Clear ×${bonuses.clearSpeedMult.toFixed(2)} · ` +
          `Factory ×${bonuses.factoryMult.toFixed(2)} · R&D ×${bonuses.researchMult.toFixed(2)}`;

        clear(availTechBox);
        if (!available.length) {
          availTechBox.appendChild(
            el('div.small.muted', {
              text: unlockedIds.length >= HISTORY_10K_TECHS.length
                ? 'All 15 historical technologies researched!'
                : 'No technologies currently available — meet the Industrialization Gate or research prerequisites.',
            }),
          );
        } else {
          for (const tech of available) {
            const eff = formatTechEffects(tech.effects);
            const row = el('div', {
              style: {
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                padding: '5px 7px',
                border: '1px solid rgba(148,163,184,0.25)',
                borderRadius: '4px',
              },
            });
            const info = el('div', { style: { flex: '1' } },
              el('div.small', {},
                el('b', { text: tech.name }),
                ` (${formatHistoryYear(tech.approxYear)})`,
              ),
              el('div.small.muted', {
                text: `Cost: $${num(tech.wealthCost)} · ${num(tech.rpCost)} RP${eff ? ` · ${eff}` : ''}`,
              }),
            );
            const researchBtn = el('button.btn.primary', {
              type: 'button',
              text: 'Research',
              dataset: { techId: tech.id },
              onclick: () => {
                const r = researchHistoryTech(app.game.state, tech.id);
                if (r.ok) {
                  statusMsg.textContent = r.eraAdvanced
                    ? `Researched ${tech.name} — Entered ${resolveActiveEra(app.game.state.history10k).name} (${r.yearLabel})!`
                    : `Researched ${tech.name}!`;
                  app.toast?.(statusMsg.textContent, 'good');
                } else {
                  statusMsg.textContent = r.error || 'Could not research technology';
                }
                refresh();
              },
            });
            row.append(info, researchBtn);
            availTechBox.appendChild(row);
          }
        }

        clear(unlockedTechBox);
        if (unlockedIds.length > 0) {
          unlockedTechBox.appendChild(el('div.small.muted', { text: 'Unlocked Technologies:' }));
          for (const id of unlockedIds) {
            const tech = HISTORY_10K_TECH_BY_ID[id];
            if (!tech) continue;
            unlockedTechBox.appendChild(
              el('div.small', {
                style: {
                  padding: '4px 6px',
                  borderLeft: '2px solid #4ade80',
                  background: 'rgba(74,222,128,0.06)',
                },
              },
                el('div', {}, el('b', { text: tech.name }), ` (${formatHistoryYear(tech.approxYear)})`),
                el('div.muted', { text: tech.historyLesson }),
              ),
            );
          }
        }

        clear(chronicleBox);
        const entries = Array.isArray(h10?.chronicle) && h10.chronicle.length
          ? h10.chronicle
          : unlockedIds
            .map((id) => HISTORY_10K_TECH_BY_ID[id])
            .filter(Boolean)
            .map((t) => ({
              techId: t.id,
              name: t.name,
              yearLabel: formatHistoryYear(t.approxYear),
              lesson: t.historyLesson,
            }));

        if (!entries.length) {
          chronicleBox.appendChild(
            el('div.small.muted', {
              text: 'Research your first historical technology to record human history lessons here.',
            }),
          );
        } else {
          for (let i = entries.length - 1; i >= 0; i--) {
            const entry = entries[i];
            chronicleBox.appendChild(
              el('div.small', {
                style: {
                  padding: '5px 7px',
                  border: '1px solid rgba(148,163,184,0.2)',
                  borderRadius: '4px',
                },
              },
                el('div', {},
                  el('span.mono.muted', { text: `[${entry.yearLabel}] ` }),
                  el('b', { text: entry.name }),
                ),
                el('div.muted', { style: { marginTop: '2px' }, text: entry.lesson }),
              ),
            );
          }
        }
      };

      refresh();
      return refresh;
    },
  });
}
