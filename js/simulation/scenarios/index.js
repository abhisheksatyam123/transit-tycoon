/**
 * Scenario registry: list of selectable worlds.
 */

/** Selectable scenarios (ids are stored in state.scenario). */
/** Stress-test preset: a big map filled with running vehicles (built by stress.js at game start). */
function stress(id, size, vehicles, extraDesc) {
  return {
    id, group: 'Stress tests', name: 'Stress test: ' + size + ' map, ' + vehicles + ' vehicles',
    description: extraDesc || ('A ' + size + 'x' + size + ' map generated with ' + vehicles + ' running buses, trucks and trains, for performance testing. Building takes a few seconds.'),
    defaults: {}, stress: { size, vehicles, seed: 7 },
  };
}

export const SCENARIOS = [
  { id: 'random', name: 'Random world', description: 'Procedurally generated world', defaults: {} },
  stress('stress_s', 192, 1000), stress('stress_m', 192, 4000), stress('stress_l', 512, 4000),
  stress('stress_xl', 512, 8000, 'A 512x512 showcase world with up to 8000 running vehicles across all transport types: buses, mail and freight trucks, double-track signalled passenger and freight trains (steam, diesel, electric, HST, monorail, maglev), ships, planes and helicopters.'),
  {
    id: 'stress_nation',
    group: 'Stress tests',
    name: 'Stress test: 192 map, Republic + 1200 vehicles',
    description: 'A 192x192 Nation/Republic + multi-modal transit stress scenario: geological deposits, multi-era Nation buildings, active construction sites, twin parallel signalled rail corridors, road fleets, ships and aircraft.',
    defaults: {},
    stress: { size: 192, vehicles: 1200, seed: 42, nation: true, label: '192 / Republic' },
  },
];

/** Scenario ids. */
export const SCENARIO_IDS = SCENARIOS.map((s) => s.id);
