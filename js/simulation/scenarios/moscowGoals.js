/**
 * Moscow Modern Campaign Goals — progressive city-builder, research, supply-chain,
 * citizen happiness, and traffic-flow objectives.
 *
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer imports.
 * Matches the goal object schema in `js/simulation/goals.js`:
 *   { id, title, desc, reward, progress: ({ state, stats }) => ({ v, t }) }
 */
import { computeCityHappiness } from '../cityServices.js';

/** Target thresholds for Moscow modern campaign goals. */
const RESEARCH_T1_TARGET = 2;
const SUPPLY_CARS_TARGET = 100;
const HAPPINESS_TARGET = 70;
const TRAFFIC_MIN_ACTIVE = 150;
const TRAFFIC_SPEED_TARGET = 65;

/**
 * Progressive Moscow modern campaign goals in unlock order.
 * Each `progress({ state, stats })` returns `{ v, t }`; the goal is complete when `v >= t`.
 */
export const MOSCOW_MODERN_GOALS = [
  {
    id: 'moscow_research_t1',
    title: 'MSU Breakthrough',
    desc: 'Unlock 2 technologies in the Tech Tree.',
    reward: 150000,
    progress: ({ state }) => ({
      v: state?.research?.unlocked?.length || 0,
      t: RESEARCH_T1_TARGET,
    }),
  },
  {
    id: 'moscow_supply_cars',
    title: 'Moscow Auto Industry',
    desc: "Produce 100 vehicles through Moscow's raw-material supply chain.",
    reward: 250000,
    progress: ({ state }) => ({
      v: state?.supplyChain?.totalProduced?.vehicles || 0,
      t: SUPPLY_CARS_TARGET,
    }),
  },
  {
    id: 'moscow_happiness',
    title: 'Thriving Metropolis',
    desc: 'Reach 70% Citizen Happiness across Moscow.',
    reward: 300000,
    progress: ({ state }) => ({
      v: computeCityHappiness(state).overall,
      t: HAPPINESS_TARGET,
    }),
  },
  {
    id: 'moscow_traffic_flow',
    title: 'Green-Wave Capital',
    desc: 'Maintain at least 65% average road speed with at least 150 active purposeful vehicles.',
    reward: 350000,
    progress: ({ state }) => {
      const tStats = state?.traffic?.stats;
      const active = Number.isFinite(tStats?.active) ? tStats.active : 0;
      const avgSpeedRatio = Number.isFinite(tStats?.avgSpeedRatio) ? tStats.avgSpeedRatio : 0;
      return {
        v: active >= TRAFFIC_MIN_ACTIVE ? Math.round(avgSpeedRatio * 100) : 0,
        t: TRAFFIC_SPEED_TARGET,
      };
    },
  },
];
