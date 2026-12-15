/**
 * New Game window: seed, map size, town count, start year; "Continue" resumes the autosave.
 */
import { el } from '../dom.js';
import { readSlot, slotMeta } from '../storage.js';
import { date, money } from '../format.js';
import { OBJECTIVE_TYPES } from '../../simulation/objective.js';
import { mapgenOptions, MAPGEN_DEFAULTS } from '../../simulation/game.js';
import { greyscaleFromPixels, heightsForMap, HEIGHTMAP_LEVELS, HEIGHTMAP_ROTATIONS } from '../../simulation/heightmap.js';
import { loadNewGameSettings, newGameMapgenSelection, saveNewGameMapgen, saveNewGameSetting, loadPlayStyle, savePlayStyle, playStyleSettings, SINGULARITY_SCENARIO_ID } from '../newGamePrefs.js';
import { DEFAULT_SETTINGS } from '../../simulation/settings.js';
import { COMPANY_COLOURS, DEFAULT_PLAYER_COLOUR } from '../../simulation/companyColour.js';
import { logger } from '../logger.js';

/**
 * Labeled form field.
 * @param {string} label
 * @param {HTMLElement} input
 * @returns {HTMLElement}
 */
export function field(label, input) {
  return el('label.field', null, el('span.field-label', { text: label }), input);
}

/** Fallback list when the scenarios module is missing. */
/**
 * Objective passed to createGame from the New Game objective controls; undefined = nothing chosen (scenario default / none).
 * A typed Target always makes an explicit objective with the chosen years: on a scenario it refines that scenario's
 * default objective, on a random world (no default) it is a company-value goal.
 * @param {string} type select value: 'default' | 'none' | an OBJECTIVE_TYPES id
 * @param {string} target typed target ('' = none)
 * @param {string} years typed years (0 = no time limit)
 * @param {any} [scDefault] the scenario's default objective, if any
 * @returns {any|undefined}
 */
export function newGameObjective(type, target, years, scDefault) {
  if (type === 'none') return { type: 'none' };
  if (type !== 'default') return { type, target: Number(target) || undefined, timeLimitYears: Number(years) || 0 };
  if (!target) return undefined;
  // a scenario default of {type:'none'} has no objective to refine: typing a target makes a company-value goal
  const base = scDefault && scDefault.type && scDefault.type !== 'none' ? scDefault : { type: 'companyValue' };
  return { ...base, type: base.type, target: Number(target), timeLimitYears: Number(years) || 0 };
}

const FALLBACK_SCENARIOS = [{ id: 'random', name: 'Random world', description: 'A procedurally generated world.', defaults: {} }];

/**
 * Load the scenario catalogue; never throws.
 * @returns {Promise<Array<{id:string,name:string,description?:string,defaults?:any}>>}
 */
async function loadScenarios() {
  try {
    const mod = await import('../../simulation/scenarios/index.js');
    if (Array.isArray(mod.SCENARIOS) && mod.SCENARIOS.length) return mod.SCENARIOS;
  } catch (err) {
    if (!logger.info('newGame', 'Scenarios unavailable; using random world only', err)) console.info('Scenarios unavailable; using random world only', err);
  }
  return FALLBACK_SCENARIOS;
}

/**
 * @param {import('../app.js').App} app
 */
export function openNewGame(app) {
  // wm.open returns an already-open window as is (its DOM, built from the prefs at that time). A pinned dialog
  // survives Esc, and Settings can change the remembered values while it is open, so rebuild it: every open
  // sets the controls from the remembered prefs (nothing is persisted here).
  if (app.wm.windows.has('newGame')) app.wm.close('newGame');
  return app.wm.open('newGame', {
    title: 'New Game',
    width: 440,
    build(body, win) {
      const seed = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', value: String(Math.floor(Math.random() * 1e6)) }));
      const size = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: '64', text: '64 × 64 (small)' }),
        el('option', { value: '96', text: '96 × 96 (medium)', selected: true }),
        el('option', { value: '112', text: '112 × 112 (campaign)' }),
        el('option', { value: '128', text: '128 × 128 (large)' }),
        el('option', { value: '160', text: '160 × 160 (huge)' }),
        el('option', { value: '192', text: '192 × 192 (huge)' })));
      size.value = '96';
      // U7 (opt-in, default 'same' = square, identical to before): non-square height from the same fixed list as the
      // width. Only the height changes; town and industry counts are NOT scaled by area (the industry count keeps its
      // width-based formula below), so the non-square choice is an opt-in shape change only.
      const heightSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'aria-label': 'Map height' },
        el('option', { value: 'same', text: 'Same as width (square, default)', selected: true }),
        el('option', { value: '64', text: '64 tall' }),
        el('option', { value: '96', text: '96 tall' }),
        el('option', { value: '128', text: '128 tall' }),
        el('option', { value: '160', text: '160 tall' }),
        el('option', { value: '192', text: '192 tall' })));
      const scenario = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: 'random', text: 'Random world' })));
      const desc = el('div.scenario-desc.ng-scenario-desc', { text: '' });
      const SIZE_IDS = ['64', '96', '112', '128', '160', '192'];
      const SWAP_ROTATIONS = new Set(['rot90', 'rot270', 'transpose', 'antiTranspose']);
      let stressSizeOpt = null;
      const syncHeightmapRotation = () => {
        if (typeof mgHeightmapRot === 'undefined' || !mgHeightmapRot) return;
        const w = Number(size.value);
        const h = heightSel.value === 'same' ? w : Number(heightSel.value);
        const nonSquare = Number.isFinite(w) && Number.isFinite(h) && w !== h;
        const optsList = Array.from(mgHeightmapRot.options || mgHeightmapRot.children || []);
        for (const opt of optsList) {
          if (SWAP_ROTATIONS.has(opt.value)) opt.disabled = nonSquare;
        }
        if (nonSquare && SWAP_ROTATIONS.has(mgHeightmapRot.value)) {
          mgHeightmapRot.value = 'none';
        }
      };
      /** @type {Array<{id:string,name:string,description?:string,defaults?:any}>} */
      let catalogue = FALLBACK_SCENARIOS;
      const isScenarioStyleLocked = (sc) => !!(sc && (
        (sc.stress && sc.stress.nation) ||
        (sc.defaults && sc.defaults.nationMode) ||
        (sc.defaults && sc.defaults.settings && Object.keys(sc.defaults.settings).length > 0)
      ));
      const inferScenarioPlayStyle = (sc) => {
        const d = (sc && sc.defaults) || {};
        if (d.nationMode || (sc && sc.stress && sc.stress.nation)) return 'nation';
        const s = d.settings || {};
        if (s.civRtsMode) return 'unified';
        if (s.republicMode) {
          if (
            s.realisticConstruction ||
            s.noInstantConstruction ||
            s.multiMaterialConstruction ||
            s.physicalDispatch ||
            s.physicalCustomsOnly ||
            s.strictCargoClasses ||
            s.instantBuild === false
          ) return 'realistic_republic';
          return 'republic';
        }
        if (s.cityEvents || s.happinessGrowth || s.environment) return 'city';
        if (Object.keys(s).length > 0) return 'classic';
        return null;
      };
      const showScenario = () => {
        const sc = catalogue.find((c) => c.id === scenario.value) || catalogue[0];
        desc.textContent = (sc && sc.description) || '';
        const d = sc && sc.defaults ? sc.defaults : {};
        const stressSize = sc && sc.stress && Number.isFinite(sc.stress.size) ? sc.stress.size : null;
        if (stressSize) {
          const stressVal = String(stressSize);
          if (!SIZE_IDS.includes(stressVal)) {
            if (!stressSizeOpt) {
              stressSizeOpt = el('option', { value: stressVal, text: `${stressSize} × ${stressSize} (stress)` });
              size.appendChild(stressSizeOpt);
            } else {
              stressSizeOpt.value = stressVal;
              stressSizeOpt.textContent = `${stressSize} × ${stressSize} (stress)`;
              if (!stressSizeOpt.parentNode) size.appendChild(stressSizeOpt);
            }
          }
          size.value = stressVal;
          heightSel.value = 'same';
          size.disabled = true;
          heightSel.disabled = true;
          size.title = `Fixed ${stressSize} × ${stressSize} dimensions for stress scenario`;
          heightSel.title = `Fixed ${stressSize} × ${stressSize} dimensions for stress scenario`;
        } else {
          if (stressSizeOpt && stressSizeOpt.parentNode) {
            stressSizeOpt.parentNode.removeChild(stressSizeOpt);
          }
          size.disabled = false;
          heightSel.disabled = false;
          size.title = '';
          heightSel.title = '';
          if (!SIZE_IDS.includes(size.value)) size.value = '96';
          if (d.width && SIZE_IDS.includes(String(d.width))) size.value = String(d.width);
          if (d.height && d.height !== d.width && SIZE_IDS.includes(String(d.height))) heightSel.value = String(d.height);
          else if (d.width) heightSel.value = 'same';
        }
        if (d.startYear != null) year.value = String(d.startYear);
        if (d.seed != null) seed.value = String(d.seed);
        mgTerrain.value = String(MAPGEN_DEFAULTS.terrain);
        mgSea.value = String(MAPGEN_DEFAULTS.seaLevel);
        mgRivers.value = String(MAPGEN_DEFAULTS.rivers);
        mgCliffs.value = String(MAPGEN_DEFAULTS.cliffs);
        mgLakes.value = String(MAPGEN_DEFAULTS.lakes);
        mgMountain.value = String(MAPGEN_DEFAULTS.mountainStyle);
        mgSmooth.value = String(MAPGEN_DEFAULTS.smoothness);
        mgVariety.value = String(MAPGEN_DEFAULTS.variety);
        mgTowns.value = String(MAPGEN_DEFAULTS.townDensity);
        mgLayout.value = String(MAPGEN_DEFAULTS.townLayout);
        mgInd.value = String(MAPGEN_DEFAULTS.industryDensity);
        mgClimate.value = String(MAPGEN_DEFAULTS.climate);
        mgSnow.value = String(MAPGEN_DEFAULTS.snowLine);
        mgSnowCov.value = String(MAPGEN_DEFAULTS.snowCoverage);
        mgDesertCov.value = String(MAPGEN_DEFAULTS.desertCoverage);
        mgTree.value = String(MAPGEN_DEFAULTS.treePlacer);
        mgBorders.value = String(MAPGEN_DEFAULTS.waterBorders);
        if (d.mapgen && typeof d.mapgen === 'object') {
          const mgDef = d.mapgen;
          if (mgDef.terrain != null) mgTerrain.value = String(mgDef.terrain);
          if (mgDef.seaLevel != null) mgSea.value = String(mgDef.seaLevel);
          if (mgDef.rivers != null) mgRivers.value = String(mgDef.rivers);
          if (mgDef.cliffs != null) mgCliffs.value = String(mgDef.cliffs);
          if (mgDef.lakes != null) mgLakes.value = String(mgDef.lakes);
          if (mgDef.mountainStyle != null) mgMountain.value = String(mgDef.mountainStyle);
          if (mgDef.smoothness != null) mgSmooth.value = String(mgDef.smoothness);
          if (mgDef.variety != null) mgVariety.value = String(mgDef.variety);
          if (mgDef.townDensity != null) mgTowns.value = String(mgDef.townDensity);
          if (mgDef.townLayout != null) mgLayout.value = String(mgDef.townLayout);
          if (mgDef.industryDensity != null) mgInd.value = String(mgDef.industryDensity);
          if (mgDef.climate != null) mgClimate.value = String(mgDef.climate);
          if (mgDef.snowLine != null) mgSnow.value = String(mgDef.snowLine);
          if (mgDef.snowCoverage != null) mgSnowCov.value = String(mgDef.snowCoverage);
          if (mgDef.desertCoverage != null) mgDesertCov.value = String(mgDef.desertCoverage);
          if (mgDef.treePlacer != null) mgTree.value = String(mgDef.treePlacer);
          if (mgDef.waterBorders != null) mgBorders.value = String(mgDef.waterBorders);
        }
        if (typeof syncCoverage === 'function') syncCoverage();
        const inferredStyle = inferScenarioPlayStyle(sc);
        if (inferredStyle) {
          style.value = inferredStyle;
        }
        if (isScenarioStyleLocked(sc) && d.settings) {
          techDrivenAgesChk.checked = Boolean(d.settings.techDrivenAges);
          manualTownEvoChk.checked = Boolean(d.settings.manualTownEvolutionUntilInfoAge);
        }
        if (typeof syncPlayStyle === 'function') syncPlayStyle();
        syncHeightmapRotation();
      };
      scenario.addEventListener('change', showScenario);
      loadScenarios().then((all) => {
        // One game: only the Singularity campaign is offered (other scenarios/play styles are not separate modes)
        const only = all.filter((c) => c.id === SINGULARITY_SCENARIO_ID);
        const list = only.length ? only : all;
        catalogue = list;
        scenario.textContent = '';
        /** @type {Record<string, HTMLElement>} */
        const groups = {};
        for (const c of list) {
          const opt = el('option', { value: c.id, text: c.name });
          if (c.group) {
            if (!groups[c.group]) { groups[c.group] = el('optgroup', { label: c.group }); scenario.appendChild(groups[c.group]); }
            groups[c.group].appendChild(opt);
          } else scenario.appendChild(opt);
        }
        scenario.value = list.some((c) => c.id === 'human_history_10k') ? 'human_history_10k' : list[0].id; // Singularity campaign is the default
        showScenario();
      });
      const towns = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', min: '1', max: '30', value: '8' }));
      const townsNote = el('small.muted.ng-field-note.is-hidden', { text: '' });
      const townsField = el('label.field', null, el('span.field-label', { text: 'Towns' }), towns, townsNote);
      const year = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', min: '1920', max: '2050', value: '1950' }));
      const dice = el('button.btn.sm', { type: 'button', text: '🎲', title: 'Random seed', onclick: () => { seed.value = String(Math.floor(Math.random() * 1e6)); } });
      const objType = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: 'default', text: 'Scenario default' }),
        el('option', { value: 'none', text: 'None' }),
        ...Object.entries(OBJECTIVE_TYPES).map(([id, d]) => el('option', { value: id, text: d.label }))));
      const objTarget = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', min: '1', placeholder: 'default' }));
      const objYears = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', min: '0', max: '100', value: '10', title: '0 = no time limit' }));
      const maxLoan = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', min: '0', step: '10000', placeholder: 'default' }));
      const infl = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: 'default', text: 'Default (on)' }), el('option', { value: 'off', text: 'Off' })));
      const pay = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', min: '10', max: '300', step: '5', placeholder: 'default' }));
      const brk = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: 'default', text: 'Default (normal)' }), el('option', { value: 'reduced', text: 'Reduced' }), el('option', { value: 'none', text: 'None' })));
      const extra = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: 'default', text: 'Off (default)' }), el('option', { value: 'on', text: 'On' })));
      const remembered = loadNewGameSettings();
      // company colour (OpenTTD company colour): '' = default yellow; applied after the game is created (app.newGame)
      const colourSel = /** @type {HTMLSelectElement} */ (el('select.input', null, el('option', { value: '', text: 'Default (yellow)' }),
        ...COMPANY_COLOURS.filter((c) => c.hex !== DEFAULT_PLAYER_COLOUR).map((c) => el('option', { value: c.hex, text: c.name }))));
      const ai = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: '0', text: 'None (default)' }), el('option', { value: '1', text: '1 rival' }), el('option', { value: '2', text: '2 rivals' }), el('option', { value: '3', text: '3 rivals' })));
      const farms = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: 'default', text: 'Off (default)' }), el('option', { value: 'on', text: 'On' })));
      const eras = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: 'default', text: 'Off (default)' }), el('option', { value: 'on', text: 'On' })));
      // Play style: 'city' turns on environment, events, contracts and happiness-driven growth
      const style = /** @type {HTMLSelectElement} */ (el('select.input', { 'aria-label': 'Play style',
        title: 'City sim: noise and pollution, city events, contracts, and happy towns (clinics, schools, parks) grow faster. Classic: transport only. Republic: state economy with Tech-Driven Ages & Unlocks, without rivals, subsidies, or autonomous town growth. Realistic Republic: W&R hardcore mode with Tech-Driven Ages & Unlocks, dual-bloc physical customs, phased construction (no instant build), utilities, and strict cargo classes. Nation Builder: frontier Stone-Age start with 0 pre-built towns/industries and era-gated progression.' },
        el('option', { value: 'city', text: 'City sim (recommended)' }),
        el('option', { value: 'classic', text: 'Classic transport' }),
        el('option', { value: 'republic', text: 'Republic (Workers & Resources style)' }),
        el('option', { value: 'realistic_republic', text: 'Realistic Republic (W&R Hardcore)' }),
        el('option', { value: 'nation', text: 'Nation Builder (Stone → Modern)' }),
        el('option', { value: 'unified', text: 'Unified Civ-RTS + Transit (Stone → Singularity)' })));
      // 'singularity' is chosen in the Scenario list (Singularity campaign); this select only styles random worlds
      style.value = loadPlayStyle() === 'singularity' ? 'city' : loadPlayStyle();
      const styleNote = el('small.muted.ng-field-note.is-hidden', { text: '' });
      const styleField = el('label.field', null, el('span.field-label', { text: 'Play style' }), style, styleNote);
      const isInitialRepublic = style.value === 'republic' || style.value === 'realistic_republic';
      let userToggledTechAges = false;
      const techDrivenAgesChk = /** @type {HTMLInputElement} */ (el('input', {
        type: 'checkbox',
        checked: isInitialRepublic || !!remembered.techDrivenAges,
        'aria-label': 'Tech-Driven Ages & Unlocks',
        onchange: () => { userToggledTechAges = true; },
      }));
      const techDrivenAgesNote = el('small.ng-check-card-desc', { text: 'Unlock vehicles, infrastructure & buildings via Tech Tree Ages I–VI (Age V: Information Age, Age VI: AI & Robotics) instead of calendar years.' });
      const techDrivenAgesField = el('label.ng-check-card', null,
        el('span.ng-check-card-head', null, techDrivenAgesChk, el('span', { text: 'Tech-Driven Ages & Unlocks' })),
        techDrivenAgesNote);
      let userToggledManualTownEvo = false;
      const manualTownEvoChk = /** @type {HTMLInputElement} */ (el('input', {
        type: 'checkbox',
        checked: isInitialRepublic || !!remembered.manualTownEvolutionUntilInfoAge,
        'aria-label': 'Manual Town Evolution Until Info Age',
        onchange: () => { userToggledManualTownEvo = true; },
      }));
      const manualTownEvoNote = el('small.ng-check-card-desc', { text: 'Republic & Realistic modes keep town evolution manual in Ages I–IV until Information Age (Age V) unlocks automatic growth, followed by Age VI: AI & Robotics.' });
      const manualTownEvoField = el('label.ng-check-card', null,
        el('span.ng-check-card-head', null, manualTownEvoChk, el('span', { text: 'Manual Town Evolution (Until Age V)' })),
        manualTownEvoNote);
      const largeHouses = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox', checked: !!remembered.largeHouses, 'aria-label': 'Large houses' }));
      // Initial values follow the remembered Settings-window choices (carried over on start)
      extra.value = remembered.extraIndustries ? 'on' : 'default';
      farms.value = remembered.farmFields ? 'on' : 'default';
      eras.value = remembered.buildingEras ? 'on' : 'default';
      ai.value = String(remembered.aiCompanies || 0);
      // T34 map generator options (OpenTTD genworld): default values reproduce the classic map
      const sel = (opts) => /** @type {HTMLSelectElement} */ (el('select.input', null, ...opts.map(([v, t]) => el('option', { value: v, text: t }))));
      const mgTerrain = sel([['normal', 'Normal (default)'], ['flat', 'Flat'], ['hilly', 'Hilly'], ['mountainous', 'Mountainous']]);
      const mgSea = sel([['medium', 'Medium (default)'], ['none', 'None'], ['low', 'Low'], ['high', 'High']]);
      const mgRivers = sel([['none', 'None (default)'], ['few', 'Few'], ['many', 'Many'], ['flowing', 'Flowing (on slopes)']]);
      const mgCliffs = sel([['off', 'Off (default)'], ['on', 'On (steep cliffs with rock)']]);
      const mgLakes = sel([['off', 'Off (default)'], ['few', 'Few'], ['many', 'Many']]);
      const mgMountain = sel([['off', 'Off (default)'], ['on', 'On (rock around peaks)']]);
      const mgVariety = sel([['0', 'None (default)'], ['1', 'Very low'], ['2', 'Low'], ['3', 'Medium'], ['4', 'High'], ['5', 'Very high']]);
      const mgSmooth = sel([['normal', 'Normal (default)'], ['smooth', 'Smooth'], ['rough', 'Rough']]);
      const mgTowns = sel([['normal', 'Normal (default)'], ['low', 'Low'], ['high', 'High']]);
      const mgLayout = sel([['mixed', 'Mixed (default)'], ['original', 'Original'], ['better', 'Better roads'], ['2x2', '2x2 grid'], ['3x3', '3x3 grid'], ['random', 'Random']]);
      const mgInd = sel([['normal', 'Normal (default)'], ['low', 'Low'], ['high', 'High']]);
      const mgClimate = sel([['temperate', 'Temperate (default)'], ['arctic', 'Sub-arctic (snow above the snow line)'], ['tropic', 'Sub-tropical (desert and rainforest)'], ['toyland', 'Toyland (candy ground and toy houses)']]);
      const mgSnow = sel([['5', 'Medium (default)'], ['3', 'Low'], ['7', 'High (no snow)']]);
      // Opt-in heightmap rotation (U5): only affects an imported heightmap; None keeps the historic import.
      const ROTATION_LABELS = { none: 'None (default)', rot90: '90° clockwise', rot180: '180°', rot270: '270° clockwise', flipX: 'Mirror left-right', flipY: 'Mirror top-bottom', transpose: 'Transpose (main diagonal)', antiTranspose: 'Anti-transpose' };
      const mgHeightmapRot = sel(HEIGHTMAP_ROTATIONS.map((v) => [v, ROTATION_LABELS[v]]));
      // U1-U3 (opt-in): coverage presets, only in their own climate (arctic: snow, tropic: desert); U4 tree placer
      const COVER_OPTS = [['classic', 'Classic (default)'], ['low', 'Low (~25%)'], ['medium', 'Medium (~40%)'], ['high', 'High (~60%)'], ['max', 'Max (~80%)']];
      const mgSnowCov = sel(COVER_OPTS);
      const mgDesertCov = sel(COVER_OPTS);
      const mgTree = sel([['classic', 'Classic (default)'], ['none', 'None'], ['original', 'Scattered'], ['improved', 'Clustered']]);
      const mgBorders = sel([['none', 'None (default)'], ['all', 'All edges (water ring)'], ['random', 'Random (from seed)'],
        ['north', 'North edge'], ['east', 'East edge'], ['south', 'South edge'], ['west', 'West edge']]);
      // Start from the remembered mapgen choices (last New Game); the Settings-window town layout
      // setting wins for new games. With nothing stored these are exactly the defaults above.
      const mgInit = newGameMapgenSelection(remembered);
      mgTerrain.value = mgInit.terrain;
      mgSea.value = mgInit.seaLevel;
      mgRivers.value = mgInit.rivers;
      mgCliffs.value = mgInit.cliffs;
      mgLakes.value = mgInit.lakes;
      mgMountain.value = mgInit.mountainStyle;
      mgSmooth.value = mgInit.smoothness;
      mgVariety.value = String(mgInit.variety);
      mgTowns.value = mgInit.townDensity;
      mgLayout.value = mgInit.townLayout;
      mgInd.value = mgInit.industryDensity;
      mgClimate.value = mgInit.climate;
      mgSnow.value = String(mgInit.snowLine);
      mgSnowCov.value = mgInit.snowCoverage ?? 'classic';
      mgDesertCov.value = mgInit.desertCoverage ?? 'classic';
      mgTree.value = mgInit.treePlacer ?? 'classic';
      // Snow terrain starts at snow line + 2 levels in every climate (map.js snowTerrainHeight); 7 = no snow on a 0..7 map.
      const snowField = el('label.field', null, el('span.field-label', { text: 'Snow line' }), mgSnow,
        el('small.ng-field-note', { text: 'Snow terrain starts 2 levels above the snow line, in every climate. High = no snow terrain.' }));
      mgHeightmapRot.value = mgInit.heightmapRotation ?? 'none';
      mgBorders.value = mgInit.waterBorders;
      size.addEventListener('change', syncHeightmapRotation);
      heightSel.addEventListener('change', syncHeightmapRotation);
      syncHeightmapRotation();
      // Heightmap import (OpenTTD heightmap.cpp rules, see simulation/heightmap.js): decoded once on pick
      /** @type {{grey:Uint8Array,w:number,h:number,name:string}|null} */
      let hm = null;
      const hmFile = /** @type {HTMLInputElement} */ (el('input', { type: 'file', accept: 'image/png,image/jpeg', 'aria-label': 'Heightmap image' }));
      const hmInfo = el('span.muted.ng-hm-info', { text: 'none' });
      // U6: import height scale 1..7, default 7 (= the historic full range). Dialog-only: it is applied while
      // precomputing opts.heightmap, so it never enters state.mapgen or the save.
      const hmHeight = /** @type {HTMLSelectElement} */ (el('select.input', { 'aria-label': 'Heightmap height', disabled: true, title: 'Highest land level in the imported map' },
        ...Array.from({ length: HEIGHTMAP_LEVELS }, (_, i) => el('option', {
          value: String(i + 1),
          text: i + 1 === HEIGHTMAP_LEVELS ? `${i + 1} (full range)` : String(i + 1),
        }))));
      hmHeight.value = String(HEIGHTMAP_LEVELS);
      const hmClear = el('button.btn.sm', { type: 'button', text: 'Clear', onclick: () => { hm = null; hmFile.value = ''; hmInfo.textContent = 'none'; hmHeight.disabled = true; } });
      hmFile.addEventListener('change', async () => {
        const f = hmFile.files && hmFile.files[0];
        if (!f) return;
        hmInfo.textContent = 'reading…';
        try {
          const bmp = await createImageBitmap(f);
          const w = bmp.width, h = bmp.height;
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const cx = cv.getContext('2d', { willReadFrequently: true });
          cx.drawImage(bmp, 0, 0);
          const px = cx.getImageData(0, 0, w, h).data;
          bmp.close && bmp.close();
          hm = { grey: greyscaleFromPixels(px, w, h, 4), w, h, name: f.name };
          hmInfo.textContent = `${f.name} (${w}×${h})`;
          hmHeight.disabled = false;
        } catch (err) {
          if (!logger.warn('newGame', 'Heightmap unreadable', err)) console.warn('Heightmap unreadable', err);
          hm = null;
          hmInfo.textContent = 'could not read this image';
          hmHeight.disabled = true;
        }
      });
      // U5 (opt-in): aspect of the imported image; dialog-only like the height (applied while precomputing opts.heightmap)
      const hmAspect = sel([['stretch', 'Stretch to map (default)'], ['fit', 'Keep aspect (pad with sea)']]);
      const hmField = el('div.field', null, el('span.field-label', { text: 'Heightmap' }),
        el('span.inline.ng-hm-controls', null, hmFile, hmClear, hmHeight, hmAspect, mgHeightmapRot), hmInfo);
      const adv = el('details.newgame-adv', null,
        el('summary', { text: 'Scenario options' }),
        el('div.ng-adv-body', null,
          field('Objective', objType), field('Target', objTarget), field('Years', objYears),
          field('Max loan', maxLoan), field('Inflation', infl), field('Payment %', pay), field('Breakdowns', brk),
          field('Extra industries', extra), field('Farm fields', farms), field('Building eras', eras), field('AI competitors', ai), field('Company colour', colourSel),
          el('label.field.ng-check-inline', null, el('span.field-label', { text: 'Large houses' }), largeHouses),
          field('Terrain', mgTerrain), field('Sea level', mgSea), field('Rivers', mgRivers), field('Cliffs', mgCliffs), field('Lakes', mgLakes), field('Mountain style', mgMountain), field('Smoothness', mgSmooth), field('Variety distribution', mgVariety),
          field('Town density', mgTowns), field('Town roads', mgLayout), field('Industry density', mgInd),
          field('Climate', mgClimate), snowField,
          field('Snow coverage', mgSnowCov), field('Desert coverage', mgDesertCov),
          el('small.ng-adv-note', { text: 'Coverage presets: snow applies only in sub-arctic, desert only in sub-tropical; Classic keeps the usual map. Applies to new maps only.' }),
          field('Tree placer', mgTree), field('Water borders', mgBorders),
        ));
      // Greyed-out choices that do not apply: coverage outside its climate, and the snow line when snow coverage is set
      const syncCoverage = () => {
        if (mgClimate.value !== 'arctic') mgSnowCov.value = 'classic';
        if (mgClimate.value !== 'tropic') mgDesertCov.value = 'classic';
        mgSnowCov.disabled = mgClimate.value !== 'arctic';
        mgDesertCov.disabled = mgClimate.value !== 'tropic';
        mgSnow.disabled = mgSnowCov.value !== 'classic' && mgClimate.value === 'arctic';
      };
      mgClimate.addEventListener('change', syncCoverage);
      mgSnowCov.addEventListener('change', syncCoverage);
      syncCoverage();

      const syncPlayStyle = () => {
        const sc = catalogue.find((c) => c.id === scenario.value) || catalogue[0];
        const locked = isScenarioStyleLocked(sc);
        style.disabled = locked;
        const isScenarioNation = Boolean(sc && ((sc.defaults && sc.defaults.nationMode) || (sc.stress && sc.stress.nation)));
        const isNation = isScenarioNation || (!locked && style.value === 'nation');
        const isRepublic = !locked && style.value === 'republic';
        const isRealisticRepublic = !locked && style.value === 'realistic_republic';
        towns.disabled = isNation;
        towns.title = isNation
          ? 'Nation Builder starts on an unsettled frontier (0 towns and industries — Stone Age start).'
          : '';
        townsNote.textContent = isNation
          ? 'Frontier mode clears towns & industries for a Stone-Age start.'
          : '';
        townsNote.classList.toggle('is-hidden', !isNation);
        if (locked) {
          styleNote.textContent = 'This scenario uses its own fixed play style.';
          styleNote.classList.remove('is-hidden');
        } else if (isRealisticRepublic) {
          styleNote.textContent = 'Tech-Driven Ages & Unlocks, dual-bloc physical customs, phased construction (no instant build), full utilities, and strict cargo classes. Town evolution stays manual until Information Age (Age V), followed by Age VI: AI & Robotics.';
          styleNote.classList.remove('is-hidden');
        } else if (isRepublic) {
          styleNote.textContent = 'Planned state economy with Tech-Driven Ages & Unlocks, Five-Year Plan goals, and full supply chains. Town evolution stays manual until Information Age (Age V), followed by Age VI: AI & Robotics.';
          styleNote.classList.remove('is-hidden');
        } else {
          styleNote.textContent = '';
          styleNote.classList.add('is-hidden');
        }
        techDrivenAgesChk.disabled = locked || isNation;
        manualTownEvoChk.disabled = locked;
        if (!locked) {
          if (isRepublic || isRealisticRepublic) {
            techDrivenAgesChk.checked = true;
            userToggledTechAges = false;
            manualTownEvoChk.checked = true;
            userToggledManualTownEvo = false;
          } else {
            if (!isNation && !userToggledTechAges) techDrivenAgesChk.checked = !!remembered.techDrivenAges;
            if (!userToggledManualTownEvo) manualTownEvoChk.checked = !!remembered.manualTownEvolutionUntilInfoAge;
          }
        }
      };
      style.addEventListener('change', syncPlayStyle);
      syncPlayStyle();

      /**
       * Launch the selected scenario using the canonical New Game flow.
       */
      const launchGame = async () => {
        const sc = catalogue.find((c) => c.id === scenario.value) || catalogue[0];
        const s = Number(size.value);
        const mapH = heightSel.value === 'same' ? s : Number(heightSel.value); // U7: 'same' keeps the square map
        const t = Math.max(1, Math.min(30, Number(towns.value) || 8));
        const opts = {
          seed: Number(seed.value) || 1,
          width: s, height: mapH,
          townCount: t,
          industryCount: Math.round(18 * (s * s) / (96 * 96)),
          startYear: Math.max(1920, Math.min(2050, Number(year.value) || 1950)),
        };
        if (sc && sc.id !== 'random') opts.scenario = sc.id;
        // Only explicit choices are passed, so default games stay identical.
        const objective = newGameObjective(objType.value, objTarget.value, objYears.value, sc && sc.defaults && sc.defaults.objective);
        if (objective) opts.objective = objective;
        if (Number(maxLoan.value) > 0) opts.maxLoan = Number(maxLoan.value);
        // Play style
        const scDefaults = (sc && sc.defaults) || {};
        const lockedStyle = isScenarioStyleLocked(sc);
        const isScenarioNation = Boolean(scDefaults.nationMode || (sc && sc.stress && sc.stress.nation));
        const isNation = isScenarioNation || (!lockedStyle && style.value === 'nation');
        if (!lockedStyle) savePlayStyle(style.value);
        if (isNation) {
          opts.nationMode = true;
          opts.frontier = scDefaults.frontier ?? true;
        }
        if (!opts.objective && scDefaults.objective && objType.value === 'default') {
          opts.objective = { ...scDefaults.objective };
        }
        const scenarioSettings = (scDefaults && scDefaults.settings) || {};
        const settings = isNation
          ? { ...scenarioSettings }
          : lockedStyle
            ? { ...scenarioSettings }
            : { ...playStyleSettings(style.value), ...scenarioSettings };
        if (!lockedStyle) {
          if (!isNation) {
            settings.techDrivenAges = !!techDrivenAgesChk.checked;
          }
          const isRepStyle = style.value === 'republic' || style.value === 'realistic_republic';
          if (manualTownEvoChk.checked || remembered.manualTownEvolutionUntilInfoAge || isRepStyle) {
            settings.manualTownEvolutionUntilInfoAge = !!manualTownEvoChk.checked;
          }
        }
        if (infl.value === 'off') settings.inflation = false;
        if (Number(pay.value) > 0) settings.cargoPaymentPercent = Number(pay.value);
        if (brk.value !== 'default') settings.breakdowns = brk.value;
        if (!lockedStyle) {
          if (extra.value === 'on') settings.extraIndustries = true; // T29 opt-in
          else if (remembered.extraIndustries) settings.extraIndustries = false; // explicit off overrides a remembered on
          if (farms.value === 'on') settings.farmFields = true; // T29 opt-in
          else if (remembered.farmFields) settings.farmFields = false;
          if (eras.value === 'on') settings.buildingEras = true; // gap #31b opt-in
          else if (remembered.buildingEras) settings.buildingEras = false;
          if (largeHouses.checked) settings.largeHouses = true; // remembered via Settings; unticking overrides a remembered on
          else if (remembered.largeHouses) settings.largeHouses = false;
          if (Number(ai.value) > 0) settings.aiCompanies = Number(ai.value); // gap #25: only when > 0
          else if (remembered.aiCompanies) settings.aiCompanies = 0;
        }
        if (colourSel.value) opts.companyColour = colourSel.value; // stripped in app.newGame
        if (Object.keys(settings).length) opts.settings = settings;
        // T34: only non-default map options are passed (see mapgenOptions in game.js)
        // only when non-default
        const safeHeightmapRot = (s !== mapH && SWAP_ROTATIONS.has(mgHeightmapRot.value)) ? 'none' : mgHeightmapRot.value;
        const mgChoice = { terrain: mgTerrain.value, seaLevel: mgSea.value, rivers: mgRivers.value, cliffs: mgCliffs.value, lakes: mgLakes.value, mountainStyle: mgMountain.value, smoothness: mgSmooth.value, variety: Number(mgVariety.value), townDensity: mgTowns.value, townLayout: mgLayout.value, industryDensity: mgInd.value, climate: mgClimate.value, snowLine: Number(mgSnow.value), heightmapRotation: safeHeightmapRot, waterBorders: mgBorders.value, snowCoverage: mgSnowCov.value, desertCoverage: mgDesertCov.value, treePlacer: mgTree.value };
        if (!lockedStyle) {
          // Remember the dialog choices for the next New Game (browser only, not in the save).
          saveNewGameMapgen(mgChoice);
          // The town-layout choice is also the Settings-window new-game value. Leave storage untouched
          // when no preference exists and the default is used (defaults must stay unchanged).
          if (mgChoice.townLayout !== DEFAULT_SETTINGS.townLayout || remembered.townLayout !== undefined) saveNewGameSetting('townLayout', mgChoice.townLayout);
        }
        const mg = mapgenOptions(mgChoice);
        const mergedMg = scDefaults.mapgen ? { ...scDefaults.mapgen, ...mg } : mg;
        if (Object.keys(mergedMg).length) opts.mapgen = mergedMg;
        // heightmap: sized to the chosen map (only when an image was picked, so default games are unchanged)
        if (hm) opts.heightmap = heightsForMap(hm.grey, hm.w, hm.h, s, mapH, 'none', Number(hmHeight.value), hmAspect.value);
        win.close();
        await app.newGame(opts);
        if (isNation) {
          if (typeof app.game?.startNationMode === 'function' && !app.game?.state?.nation?.enabled) {
            app.game.startNationMode({ frontier: opts.frontier ?? true, seed: opts.seed });
          }
          app.open('nationHub');
        } else if (settings.republicMode || (!lockedStyle && (style.value === 'republic' || style.value === 'realistic_republic'))) {
          app.open('goals');
        }
      };

      body.append(
        desc,
        field('Seed', el('span.inline', null, seed, dice)),
        field('Map size', size),
        field('Map height', heightSel),
        hmField,
        adv);
      const start = el('button.btn.primary', { type: 'button', text: 'Start new game' });
      start.addEventListener('click', () => launchGame());
      const row = el('div.btn-row', null, start);
      const meta = slotMeta('autosave');
      if (meta) {
        row.appendChild(el('button.btn', { type: 'button', text: `Continue (${date(meta.date)}, ${money(meta.money)})`, onclick: async () => {
          const status = readSlot('autosave');
          if (status.status !== 'ok') { app.toast('Autosave is corrupt', 'error', true); return; }
          if (await app.loadFromString(status.data)) win.close();
        } }));
      }
      body.appendChild(row);
    },
  });
}
