import { TOWN_LAYOUT_MODES } from './simulation/city/towns.js';
import { Game } from './simulation/core/game.js';
import { SCENARIO_IDS } from './simulation/core/scenarios.js';
import { runWithLoading, buildingLabel, setLoadingText } from './ui/core/loading.js';
import { readSlot } from './ui/core/save/storage.js';
import { lockAutosaveSlot, suspendAllAutosaves } from './ui/core/save/autosaveGuard.js';
import { BATTLE_LAB_BY_ID } from './simulation/civ/battle/civBattleLab.js';
import { loadPlayStyle, playStyleSettings, SINGULARITY_SCENARIO_ID } from './ui/prefs/newGamePrefs.js';
import { logger } from './ui/core/logger.js';
import { preloadUnitSpritesForState } from './renderer/civ/civUnitSprites.js';

/**
 * URL boot: `?scenario=<id>[&seed=N]` for a known scenario id (see SCENARIO_IDS); null otherwise.
 * @returns {{scenario:string, seed:number}|null}
 */
function scenarioFromUrl(q) {
  const scenario = q.get('scenario');
  if (!scenario || scenario === 'random' || !SCENARIO_IDS.includes(scenario)) return null;
  return { scenario, seed: Number.isFinite(Number(q.get('seed'))) && Number(q.get('seed')) > 0 ? Math.floor(Number(q.get('seed'))) : 0 };
}

/** Sprite-only startup gate: resolve/load every final unit sprite required by the created game state. */
async function gateUnitSprites(game, label) {
  if (!game || !game.state) return game;
  const base = label || 'Loading unit sprites…';
  setLoadingText(base);
  await preloadUnitSpritesForState(game.state, {
    onProgress: (msg) => setLoadingText(msg ? (base + ' ' + msg) : base),
  });
  return game;
}

/**
 * Explicit battle/scenario first, then autosave, then a fresh campaign (random map for automation).
 *
 * A slot that exists but cannot be decoded/deserialized is never replaced silently: the caller warns
 * the player and this function locks the 'autosave' slot for this session so this fresh game cannot
 * overwrite it.
 * @returns {Promise<{game:any, source:'battle'|'scenario'|'autosave'|'campaign'|'random', bootLoadError:Error|null, battle?:{scenario:string, seed:number, battle:string, swap:boolean}}>}
 */
export async function initialGame() {
  const q = new URLSearchParams(location.search);
  const battle = q.get('battle');
  if (battle && BATTLE_LAB_BY_ID[battle]) {
    // ?battle=<id>[&seed=N][&swap=1]: Battle Lab arena to watch. Never loads or writes any save.
    suspendAllAutosaves();
    const seed = Number(q.get('seed'));
    const swap = q.get('swap') === '1';
    const battleSeed = Number.isFinite(seed) && seed > 0 ? Math.floor(seed) : 1;
    let spawned = false;
    const game = await runWithLoading('Setting up the battle…', async () => {
      const g = await Game.create({ scenario: SINGULARITY_SCENARIO_ID, seed: battleSeed });
      const res = g.civSpawnBattleLab({ id: battle, blueLeft: !swap, blueFirst: !swap });
      if (!res || !res.ok) return null;
      spawned = true;
      await gateUnitSprites(g, 'Loading battle sprites…');
      return g;
    });
    if (spawned && game) {
      // what a sim worker needs to build the same game (js/simworker)
      return { game, source: 'battle', bootLoadError: null, battle: { scenario: SINGULARITY_SCENARIO_ID, seed: battleSeed, battle, swap } };
    }
  }
  const req = scenarioFromUrl(q);
  if (req) {
    // ?scenario=<id>[&seed=N]: build that scenario (skips the autosave; deterministic for a seed)
    const game = await runWithLoading(buildingLabel(req.scenario), async () => {
      const g = await Game.create({ scenario: req.scenario, ...(req.seed ? { seed: req.seed } : {}) });
      await gateUnitSprites(g, 'Loading unit sprites…');
      return g;
    });
    return { game, source: 'scenario', bootLoadError: null };
  }
  const clim = q.get('climate');
  let bootLoadError = null;
  if (clim !== 'arctic' && clim !== 'tropic' && clim !== 'toyland') {
    const slot = readSlot('autosave');
    if (slot.status === 'corrupt') {
      bootLoadError = new Error('the autosave data is corrupt');
      if (!logger.warn('boot', 'Autosave is corrupt; starting a new game', bootLoadError)) console.warn('Autosave is corrupt; starting a new game', bootLoadError);
    } else if (slot.status === 'ok') {
      try {
        const game = await runWithLoading('Loading saved game…', async () => {
          const g = await Game.deserializeAsync(slot.data);
          await gateUnitSprites(g, 'Loading unit sprites…');
          return g;
        });
        return { game, source: 'autosave', bootLoadError: null };
      } catch (err) {
        bootLoadError = err;
        if (!logger.warn('boot', 'Autosave could not be loaded; starting a new game', err)) console.warn('Autosave could not be loaded; starting a new game', err);
      }
    }
  }
  if (bootLoadError) lockAutosaveSlot();
  // One game: a fresh boot always starts the Singularity campaign, whatever play style an older version remembered.
  if (!navigator.webdriver || q.get('singularity') === '1') {
    const game = await runWithLoading(buildingLabel(SINGULARITY_SCENARIO_ID), async () => {
      const g = await Game.create({ scenario: SINGULARITY_SCENARIO_ID, seed: Math.floor(Math.random() * 1e9) || 1 });
      await gateUnitSprites(g, 'Loading unit sprites…');
      return g;
    });
    return { game, source: 'campaign', bootLoadError };
  }
  // Automation retains the random-map path unless ?singularity=1 is requested.
  // ?climate=arctic|tropic|toyland: a random map of that climate (opt-in; default games keep the temperate climate)
  const mapgenOpt = clim === 'arctic' || clim === 'tropic' || clim === 'toyland' ? { climate: clim } : undefined;
  // ?townLayout=original|better|2x2|3x3|random: debug/e2e opt-in for the town road layout (default 'mixed' is not stored)
  const tl = q.get('townLayout');
  const mapgen = tl && TOWN_LAYOUT_MODES.includes(tl) && tl !== 'mixed' ? { ...mapgenOpt, townLayout: tl } : mapgenOpt;
  const settings = playStyleSettings(loadPlayStyle());
  const opts = Object.keys(settings).length ? { seed: Math.floor(Math.random() * 1e9), mapgen, settings } : { seed: Math.floor(Math.random() * 1e9), mapgen };
  return runWithLoading(buildingLabel('random'), async () => {
    const g = await Game.create(opts);
    await gateUnitSprites(g, 'Loading unit sprites…');
    return { game: g, source: 'random', bootLoadError };
  });
}
