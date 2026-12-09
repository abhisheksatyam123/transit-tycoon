/**
 * Scenario editor UI: glassmorphic map setup dialog (presets, full terrain controls, auto-populate),
 * 3-tab editor window (Terrain, Cities & Industry, Publish + live map stats ribbon), and the
 * "Scenario editor" banner. Simulation logic lives in simulation/scenarioEditor.js and editorGen.js.
 */
import { el } from '../dom.js';
import { openConfirm } from '../modal.js';
import { field } from './newGame.js';
import { exportToFile } from '../storage.js';
import { money } from '../format.js';
import { mapgenOptions } from '../../simulation/game.js';
import { EDITOR_START_MIN, EDITOR_START_MAX, setEditorStartYear } from '../../simulation/scenarioEditor.js';
import {
  MAP_PRESETS,
  randomTown,
  manyRandomTowns,
  manyRandomIndustries,
  removeAllTowns,
  removeAllIndustries,
  manyTownCount,
  manyIndustryCount,
  regenerateEditorTerrain,
  connectEditorTowns,
  seedEditorStarterZones,
  getEditorMapStats,
} from '../../simulation/editorGen.js';

const sel = (opts) => /** @type {HTMLSelectElement} */ (el('select.input', null, ...opts.map(([v, t]) => el('option', { value: v, text: t }))));

const SIZE_OPTS = [
  ['64', '64 × 64 (small)'],
  ['96', '96 × 96 (medium)'],
  ['128', '128 × 128 (large)'],
  ['160', '160 × 160 (huge)'],
];
const CLIMATE_OPTS = [
  ['temperate', 'Temperate'],
  ['arctic', 'Sub-arctic'],
  ['tropic', 'Sub-tropical'],
  ['toyland', 'Toyland'],
];
const TERRAIN_OPTS = [
  ['flat', 'Flat'],
  ['normal', 'Normal'],
  ['hilly', 'Hilly'],
  ['mountainous', 'Mountainous'],
];
const SEA_OPTS = [
  ['none', 'None'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
];
const RIVERS_OPTS = [
  ['none', 'None'],
  ['few', 'Few'],
  ['flowing', 'Flowing (medium)'],
  ['many', 'Many'],
];
const LAKES_OPTS = [
  ['none', 'None'],
  ['few', 'Few'],
  ['many', 'Many'],
];
const SMOOTH_OPTS = [
  ['veryRough', 'Very rough'],
  ['rough', 'Rough'],
  ['normal', 'Normal'],
  ['smooth', 'Smooth'],
  ['verySmooth', 'Very smooth'],
];
const BORDERS_OPTS = [
  ['none', 'None'],
  ['all', 'All edges'],
  ['north', 'North edge'],
  ['east', 'East edge'],
  ['south', 'South edge'],
  ['west', 'West edge'],
  ['south,east', 'South & East'],
];

const LANDSCAPE_BRUSHES = [
  ['terraform', '⛰️', 'Terraform'],
  ['plant', '🌲', 'Trees'],
  ['canal', '🌊', 'Canal'],
  ['lock', '🚧', 'Lock'],
  ['demolish', '💥', 'Demolish'],
];

const CITY_BUILD_TOOLS = [
  ['foundTown', '🏘️', 'Found Town'],
  ['fundIndustry', '🏭', 'Fund Industry'],
  ['road', '🛣️', 'Road'],
  ['cityBuilding', '🏢', 'City Buildings'],
  ['zone', '🎨', 'Zone Painter'],
];

/** Set a select value safely, normalizing 'off' -> 'none' when appropriate. */
function setSelectValue(selectEl, val) {
  if (val === undefined || val === null) return;
  const v = String(val);
  if (Array.from(selectEl.options).some((o) => o.value === v)) {
    selectEl.value = v;
  } else if (v === 'off' && Array.from(selectEl.options).some((o) => o.value === 'none')) {
    selectEl.value = 'none';
  }
}

/** Refresh renderer and minimap after bulk editor mutations. */
function refreshView(app) {
  app.renderer?.invalidateAll?.();
  app.minimap?.rebuildBase?.();
}

/** Build a 6-button Map Preset grid from MAP_PRESETS. */
function buildPresetGrid(onSelect) {
  const buttons = [];
  const list = Array.isArray(MAP_PRESETS) ? MAP_PRESETS : [];
  for (const preset of list) {
    const btn = el(
      'button.se-preset-btn',
      {
        type: 'button',
        title: preset.name,
        onclick: () => {
          for (const b of buttons) b.classList.remove('active');
          btn.classList.add('active');
          onSelect(preset);
        },
      },
      el('span.se-preset-ic', { text: preset.icon || '🗺️' }),
      el('span.se-preset-name', { text: preset.name }),
    );
    buttons.push(btn);
  }
  const grid = el('div.se-presets', null, ...buttons);
  const clearActive = () => { for (const b of buttons) b.classList.remove('active'); };
  return { grid, clearActive };
}

/**
 * Setup dialog: starts an editor map (no company activity; the map is paused until Play).
 * @param {import('../app.js').App} app
 */
export function openScenarioSetup(app) {
  return app.wm.open('scenarioSetup', {
    title: 'Scenario editor: new map',
    width: 420,
    build(body, win) {
      const seed = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', value: String(Math.floor(Math.random() * 1e6)) }));
      const size = sel(SIZE_OPTS);
      size.value = '96';
      const year = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', min: String(EDITOR_START_MIN), max: String(EDITOR_START_MAX), value: '1950' }));

      const climate = sel(CLIMATE_OPTS);
      climate.value = 'temperate';
      const terrain = sel(TERRAIN_OPTS);
      terrain.value = 'normal';
      const sea = sel(SEA_OPTS);
      sea.value = 'medium';
      const rivers = sel(RIVERS_OPTS);
      rivers.value = 'none';
      const lakes = sel(LAKES_OPTS);
      lakes.value = 'none';
      const smoothness = sel(SMOOTH_OPTS);
      smoothness.value = 'normal';
      const borders = sel(BORDERS_OPTS);
      borders.value = 'none';

      const empty = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox' }));
      const autoPop = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox' }));

      const terrainControls = [climate, terrain, sea, rivers, lakes, smoothness, borders];
      const sync = () => {
        for (const ctrl of terrainControls) ctrl.disabled = empty.checked;
      };

      const { grid: presetGrid, clearActive } = buildPresetGrid((preset) => {
        const o = preset.opts || {};
        setSelectValue(climate, o.climate ?? 'temperate');
        setSelectValue(terrain, o.terrain ?? 'normal');
        setSelectValue(sea, o.seaLevel ?? 'medium');
        setSelectValue(rivers, o.rivers ?? 'none');
        setSelectValue(lakes, o.lakes ?? 'none');
        setSelectValue(smoothness, o.smoothness ?? 'normal');
        setSelectValue(borders, o.waterBorders ?? 'none');
        empty.checked = !!o.emptyFlat;
        sync();
      });

      for (const ctrl of terrainControls) ctrl.addEventListener('change', clearActive);
      empty.addEventListener('change', () => {
        clearActive();
        sync();
      });

      const diceBtn = el('button.btn.sm', {
        type: 'button',
        text: '🎲',
        title: 'Random seed',
        onclick: () => { seed.value = String(Math.floor(Math.random() * 1e6)); },
      });

      body.append(
        el('p.muted.small', { text: 'Pick a preset or fine-tune terrain below. Editing is free; time stays paused until Play.' }),
        el('div.se-section-label', { text: 'Map Presets' }),
        presetGrid,
        el('div.se-grid', null,
          field('Seed', el('span.inline', null, seed, diceBtn)),
          field('Map size', size),
          field('Start year', year),
          field('Climate', climate),
          field('Terrain', terrain),
          field('Sea level', sea),
          field('Rivers', rivers),
          field('Lakes', lakes),
          field('Smoothness', smoothness),
          field('Water borders', borders),
        ),
        el('label.se-check-row', null, empty, el('span', { text: 'Empty flat map' }), el('span.muted.small', { text: '(no terrain generation)' })),
        el('label.se-check-row', null, autoPop, el('span', { text: 'Auto-populate towns, roads & industries' })),
        el('div.btn-row', null, el('button.btn.primary', {
          type: 'button',
          text: 'Create scenario map',
          onclick: () => {
            const y = Math.round(Number(year.value));
            if (!Number.isFinite(y) || y < EDITOR_START_MIN || y > EDITOR_START_MAX) {
              app.toast(`Start year must be ${EDITOR_START_MIN}..${EDITOR_START_MAX}`, 'error');
              return;
            }
            const s = Number(size.value);
            const opts = {
              editor: true,
              seed: Number(seed.value) || 1,
              width: s,
              height: s,
              startYear: y,
              townCount: 0,
              industryCount: 0,
              emptyFlat: empty.checked,
            };
            if (!empty.checked) {
              const mg = mapgenOptions({
                climate: climate.value,
                terrain: terrain.value,
                seaLevel: sea.value,
                rivers: rivers.value,
                lakes: lakes.value === 'none' ? 'off' : lakes.value,
                smoothness: smoothness.value,
                waterBorders: borders.value,
              });
              if (Object.keys(mg).length) opts.mapgen = mg;
            }
            const shouldAutoPop = autoPop.checked;
            win.close();
            app.newGame(opts).then(() => {
              if (shouldAutoPop && app.game) {
                manyRandomTowns(app.game);
                connectEditorTowns(app.game);
                manyRandomIndustries(app.game);
                refreshView(app);
              }
              openScenarioEditor(app);
            });
          },
        })),
      );
    },
  });
}

/**
 * Editor window for the running editor map: live stats ribbon + Terrain / Cities & Industry / Publish tabs.
 * @param {import('../app.js').App} app
 */
export function openScenarioEditor(app) {
  return app.wm.open('scenarioEditor', {
    title: 'Scenario editor',
    width: 370,
    build(body) {
      const st = app.game.state;

      // ---- Live Map Stats Ribbon ----
      const statCell = (label) => {
        const valEl = el('span.se-stat-val.mono', { text: '—' });
        const cell = el('div.se-stat', null, valEl, el('span.se-stat-lbl', { text: label }));
        return { cell, valEl };
      };
      const stLand = statCell('Land');
      const stWater = statCell('Water');
      const stTowns = statCell('Towns');
      const stInd = statCell('Industries');
      const stRoads = statCell('Roads');
      const stZones = statCell('Zones');
      const statsBar = el('div.se-stats', null,
        stLand.cell, stWater.cell, stTowns.cell, stInd.cell, stRoads.cell, stZones.cell,
      );

      const publishInfo = el('p.muted.small', { text: '' });

      const refreshStats = () => {
        const cur = app.game.state;
        const stats = getEditorMapStats(cur);
        stLand.valEl.textContent = `${stats.landPct}%`;
        stWater.valEl.textContent = `${stats.waterPct}%`;
        stTowns.valEl.textContent = String(stats.towns);
        stInd.valEl.textContent = String(stats.industries);
        stRoads.valEl.textContent = String(stats.roadTiles);
        stZones.valEl.textContent = String(stats.zonedTiles);
        publishInfo.textContent = `Start year ${cur.editor.startYear} · ${stats.width}×${stats.height} · company funds ${money(cur.company.money)} (editing is free)`;
      };

      const report = (r, okMsg, key, after) => {
        if (!r || !r.ok) { app.toast((r && r.error) || 'Action failed', 'error'); return; }
        app.toast(key ? `${okMsg}: ${r[key]}` : okMsg, 'good');
        refreshView(app);
        if (after) after();
        refreshStats();
      };

      const allToolBtns = [];
      const buildToolGrid = (tools) => {
        const btns = [];
        for (const [id, icon, label] of tools) {
          const b = el(
            'button.btn.sm.se-tool-btn',
            {
              type: 'button',
              title: label,
              onclick: () => {
                for (const other of allToolBtns) other.classList.remove('active');
                b.classList.add('active');
                app.setTool(id);
              },
            },
            el('span', { text: icon }),
            el('span', { text: label }),
          );
          btns.push(b);
          allToolBtns.push(b);
        }
        return el('div.se-tool-grid', null, ...btns);
      };

      // ---- Tab 1: Terrain ----
      const mg = st.mapgen || {};
      const tSeed = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', value: String(st.seed ?? Math.floor(Math.random() * 1e6)) }));
      const tClimate = sel(CLIMATE_OPTS);
      setSelectValue(tClimate, mg.climate ?? 'temperate');
      const tTerrain = sel(TERRAIN_OPTS);
      setSelectValue(tTerrain, mg.terrain ?? 'normal');
      const tSea = sel(SEA_OPTS);
      setSelectValue(tSea, mg.seaLevel ?? 'medium');
      const tRivers = sel(RIVERS_OPTS);
      setSelectValue(tRivers, mg.rivers ?? 'none');
      let presetExtra = {};

      const { grid: terrainPresets, clearActive: clearTerrainPreset } = buildPresetGrid((preset) => {
        const o = preset.opts || {};
        presetExtra = { ...o };
        setSelectValue(tClimate, o.climate ?? 'temperate');
        setSelectValue(tTerrain, o.terrain ?? 'normal');
        setSelectValue(tSea, o.seaLevel ?? 'medium');
        setSelectValue(tRivers, o.rivers ?? 'none');
      });

      for (const ctrl of [tClimate, tTerrain, tSea, tRivers]) {
        ctrl.addEventListener('change', () => {
          clearTerrainPreset();
          presetExtra = {};
        });
      }

      const terrainDice = el('button.btn.sm', {
        type: 'button',
        text: '🎲',
        title: 'Random seed',
        onclick: () => { tSeed.value = String(Math.floor(Math.random() * 1e6)); },
      });

      const terrainPanel = el('div.se-panel', null,
        el('div.se-section-label', { text: 'Quick Presets' }),
        terrainPresets,
        el('div.se-grid', null,
          field('Seed', el('span.inline', null, tSeed, terrainDice)),
          field('Climate', tClimate),
          field('Terrain', tTerrain),
          field('Sea level', tSea),
          field('Rivers', tRivers),
        ),
        el('div.btn-row', null, el('button.btn.primary', {
          type: 'button',
          text: 'Regenerate Terrain',
          onclick: () => {
            const opts = {
              ...presetExtra,
              seed: Number(tSeed.value) || 1,
              climate: tClimate.value,
              terrain: tTerrain.value,
              seaLevel: tSea.value,
              rivers: tRivers.value,
            };
            const res = regenerateEditorTerrain(app.game, opts);
            if (!res || !res.ok) {
              app.toast((res && res.error) || 'Failed to regenerate terrain', 'error');
              return;
            }
            if (res.seed !== undefined) tSeed.value = String(res.seed);
            refreshView(app);
            refreshStats();
            app.toast(`Terrain regenerated (seed ${res.seed ?? opts.seed})`, 'good');
          },
        })),
        el('div.se-section-label', { text: 'Landscape Brushes' }),
        buildToolGrid(LANDSCAPE_BRUSHES),
      );

      // ---- Tab 2: Cities & Industry ----
      const townSize = sel([['random', 'Random size'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]);
      const citiesPanel = el('div.se-panel', { hidden: true },
        field('Random town', el('span.inline', null, townSize, el('button.btn.sm', {
          type: 'button',
          text: 'Found Town',
          title: 'Found one random town of the chosen size',
          onclick: () => report(randomTown(app.game, townSize.value), 'Town founded'),
        }))),
        el('div.btn-row', null,
          el('button.btn', {
            type: 'button',
            text: `Many Random Towns (${manyTownCount(st)})`,
            title: 'About area / 1024 towns, like the normal town count',
            onclick: () => report(manyRandomTowns(app.game), 'Towns founded', 'added'),
          }),
          el('button.btn', {
            type: 'button',
            text: `Many Random Industries (${manyIndustryCount(st)})`,
            title: 'Default industry count for this map size',
            onclick: () => report(manyRandomIndustries(app.game), 'Industries placed', 'added'),
          }),
        ),
        el('div.btn-row', null,
          el('button.btn', {
            type: 'button',
            text: 'Connect Towns by Road',
            title: 'Build inter-city roads connecting existing towns',
            onclick: () => report(connectEditorTowns(app.game), 'Towns connected (road tiles)', 'roadTiles'),
          }),
          el('button.btn', {
            type: 'button',
            text: 'Paint Starter R/C/I Zones',
            title: 'Seed residential, commercial, and industrial zones around towns',
            onclick: () => report(seedEditorStarterZones(app.game), 'Starter zones painted', 'painted'),
          }),
        ),
        el('div.se-section-label', { text: 'Build Tools' }),
        buildToolGrid(CITY_BUILD_TOOLS),
        el('div.btn-row', null,
          el('button.btn.danger', {
            type: 'button',
            text: 'Remove All Towns',
            onclick: () => confirmRemove(app, 'Remove all towns? Houses are removed; town roads stay.', () => report(removeAllTowns(app.game), 'Towns removed', 'removed')),
          }),
          el('button.btn.danger', {
            type: 'button',
            text: 'Remove All Industries',
            onclick: () => confirmRemove(app, 'Remove all industries? Their buildings are cleared.', () => report(removeAllIndustries(app.game), 'Industries removed', 'removed')),
          }),
        ),
      );

      // ---- Tab 3: Publish ----
      const year = /** @type {HTMLInputElement} */ (el('input.input.mono', { id: 'se-start-year', type: 'number', min: String(EDITOR_START_MIN), max: String(EDITOR_START_MAX), value: String(st.editor.startYear) }));
      year.addEventListener('change', () => {
        const res = setEditorStartYear(app.game.state, year.value);
        if (!res.ok) { app.toast(res.error, 'error'); return; }
        refreshStats();
      });
      const publishPanel = el('div.se-panel', { hidden: true },
        publishInfo,
        field('Start year', el('span.inline', null, year, el('button.btn.sm', {
          type: 'button',
          text: 'Set',
          onclick: () => {
            const res = setEditorStartYear(app.game.state, year.value);
            if (!res.ok) { app.toast(res.error, 'error'); return; }
            app.toast(`Start year set to ${res.year}`, 'good');
            refreshStats();
          },
        }))),
        el('div.btn-row', null,
          el('button.btn', { type: 'button', text: 'Save Scenario JSON', title: 'Download the scenario as JSON', onclick: () => exportToFile(app.game) }),
          el('button.btn', { type: 'button', text: 'Save to Slot', onclick: () => app.open('save') }),
        ),
        el('div.btn-row', null, el('button.btn.primary', {
          type: 'button',
          text: 'Play Scenario',
          title: 'Start a company on Jan 1 of the start year and unpause',
          onclick: () => playEditor(app),
        })),
      );

      // ---- Tab Bar ----
      const tabs = [
        ['Terrain', terrainPanel],
        ['Cities & Industry', citiesPanel],
        ['Publish', publishPanel],
      ];
      const tabBtns = [];
      const selectTab = (idx) => {
        tabs.forEach(([, panel], i) => {
          panel.hidden = i !== idx;
          tabBtns[i].classList.toggle('active', i === idx);
        });
        refreshStats();
      };
      for (let i = 0; i < tabs.length; i++) {
        const [label] = tabs[i];
        const btn = el('button.se-tab', {
          type: 'button',
          text: label,
          onclick: () => selectTab(i),
        });
        if (i === 0) btn.classList.add('active');
        tabBtns.push(btn);
      }
      const tabBar = el('div.se-tabs', { role: 'tablist' }, ...tabBtns);

      refreshStats();
      body.append(statsBar, tabBar, terrainPanel, citiesPanel, publishPanel);
    },
  });
}

/** Modal yes/no for destructive editor actions (OpenTTD asks before removing all towns/industries). */
function confirmRemove(app, question, onYes) {
  openConfirm({ question, onYes });
}

/**
 * Leave editor mode: the company starts with normal money, the calendar moves to the start year, time runs.
 * @param {import('../app.js').App} app
 */
function playEditor(app) {
  const yearEl = typeof document !== 'undefined' ? document.getElementById('se-start-year') : null;
  if (yearEl && app.game && app.game.state && app.game.state.editor) {
    const yr = setEditorStartYear(app.game.state, yearEl.value);
    if (!yr.ok) { app.toast(yr.error, 'error'); return; }
  }
  const r = app.game.playScenario();
  if (!r.ok) { app.toast(r.error, 'error'); return; }
  app.wm.closeAll();
  app.toast(`Scenario started in ${r.year}: company funds ${money(app.game.state.company.money)}`, 'good');
  app.setGame(app.game); // refresh toolbar, banner and window state for play mode
  app.setSpeed(1);
  syncEditorBanner(app.game, app);
}

/**
 * Show or hide the banner and toolbar tools for the current game (called from the toolbar refresh).
 * @param {any} game
 * @param {any} [app]
 */
export function syncEditorBanner(game, app = null) {
  let b = document.getElementById('editor-banner');
  const on = !!(game && game.state && game.state.editor);
  if (!on) { if (b) b.remove(); return; }
  const resolveApp = () => app || (typeof window !== 'undefined' ? window.__app : null);
  if (!b) {
    const openBtn = el('button.btn.sm', {
      type: 'button',
      text: 'Open Editor',
      onclick: () => {
        const a = resolveApp();
        if (a && typeof a.open === 'function') a.open('scenarioEditor');
      },
    });
    const playBtn = el('button.btn.sm.primary', {
      type: 'button',
      text: 'Play Scenario',
      onclick: () => {
        const a = resolveApp();
        if (a) playEditor(a);
      },
    });
    b = el('div.editor-banner', { id: 'editor-banner', role: 'status' },
      el('span', { text: 'Scenario editor · time paused · editing is free' }),
      openBtn,
      playBtn,
    );
    document.body.appendChild(b);
  }
}
