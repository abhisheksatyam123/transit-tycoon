/**
 * Scenario registry: the one game — the 10,000-year campaign — plus the plain
 * 'random' entry that Game.create resolves (no scenario defaults).
 */
import { SINGULARITY_MODE_SETTINGS, CIV_RTS_MODE_SETTINGS } from '../settings.js';

/** Selectable scenarios (ids are stored in state.scenario). */
export const SCENARIOS = [
  { id: 'random', name: 'Random world', description: 'Procedurally generated world', defaults: {} },
  {
    id: 'human_history_10k',
    group: 'Workforce Scenarios',
    name: '10,000 Years to Singularity',
    tagline: 'Untamed jungle (8000 BCE) -> Agriculture -> Industry -> Singularity',
    description: 'Simulate 10,000 years of human history. Most of the world begins as dense untamed jungle with sparse hidden minerals and zero pre-built industries. Clear forest into agriculture first to grow your population, build raw dirt -> gravel -> asphalt roads (taking real time), industrialize, trade via border customs, and achieve Singularity.',
    defaults: {
      width: 112,
      height: 112,
      startYear: 1950,
      seed: 8000,
      wilderness10k: true,
      mapgen: { terrain: 'hilly', rivers: 'flowing', climate: 'temperate' },
      settings: {
        ...SINGULARITY_MODE_SETTINGS,
        stagedConstruction: true,
        realisticConstruction: true,
        materialConstruction: true,
        customs: true,
        // One game: the Civ-RTS layer (villagers, buildings, armies, rival civilization) runs inside the campaign
        ...CIV_RTS_MODE_SETTINGS,
        // A Civ day of 480 ticks lasted 12 s at normal speed: villagers ran home and the map went dark every 12 s.
        dayCycleTicks: 2400,
      },
    },
  },
];

/** Scenario ids. */
export const SCENARIO_IDS = SCENARIOS.map((s) => s.id);
