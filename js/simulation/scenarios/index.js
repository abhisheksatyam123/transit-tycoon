/**
 * Scenario registry: the one game — a minimal Stone Age start — plus the plain
 * 'random' entry that Game.create resolves (no scenario defaults).
 */
import { SINGULARITY_MODE_SETTINGS, CIV_RTS_MODE_SETTINGS } from '../settings.js';

/** Selectable scenarios (ids are stored in state.scenario). */
export const SCENARIOS = [
  { id: 'random', name: 'Random world', description: 'Procedurally generated world', defaults: {} },
  {
    id: 'human_history_10k',
    group: 'Workforce Scenarios',
    name: 'Stone Age',
    tagline: 'Stone Age',
    description: 'Stone Age',
    defaults: {
      width: 112,
      height: 112,
      startYear: 1950,
      wilderness10k: true,
      settings: {
        ...SINGULARITY_MODE_SETTINGS,
        stagedConstruction: true,
        realisticConstruction: true,
        materialConstruction: true,
        customs: true,
        // One game: the Civ-RTS layer (villagers, buildings, armies) runs inside the campaign; no rival civilization
        ...CIV_RTS_MODE_SETTINGS,
        // A Civ day of 480 ticks lasted 12 s at normal speed: villagers ran home and the map went dark every 12 s.
        dayCycleTicks: 2400,
      },
    },
  },
];

/** Scenario ids. */
export const SCENARIO_IDS = SCENARIOS.map((s) => s.id);
