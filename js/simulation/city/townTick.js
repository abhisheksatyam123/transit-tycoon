/**
 * Ported from OpenLoco (MIT), src/World/Town.cpp: Town::tick (0x0049742F), Town::updateMonthly (0x0049749B),
 * Town::recalculateSize (0x004975E0), Town::adjustCompanyRating.
 *
 * Mapping to the Singularity town record (js/simulation/city/towns.js), fields added lazily by ensureTown()
 * (old saves lack them):
 *  - history (Uint8 x 240 months, historySize == history.length), historyMinPopulation, size (0..4 TownSize),
 *    buildSpeed (1..4), companyRating (-1000..1000, default 500; one player company => single value).
 *  - OpenLoco's grow() walks a random road and constructs buildings along it (up to 75 steps, kBuildSpeedToGrowthPerTick
 *    = {0,1,3,5,7,9,12,16,22} grow calls per town tick). TT's unit of growth is townGrow.growForTick() (one new house /
 *    upgrade / street extension). To keep the pace of the original game on TT's tile scale we use TT_STEP_CHANCE: the
 *    probability that a town tick performs one growth step for buildSpeed 1..4 (~0.4 .. 1.6 steps per month; a town
 *    ticks every 8*127 = 1016 ticks ~ 3.15x per month).
 *  - cargoInfluenceFlags/monthlyCargoDelivered: TT has no region influence cargo; the "influence cargo" is the town's
 *    own passengers+goods delivered/transported this month (as in the original TT: served towns grow faster).
 *  - populationCapacity -> population (sum of house pop).
 */
import { growForTick } from './townGrow.js';
import { townGrowthAllowed, tropicGrowthAllowed } from '../world/climate.js';
import { recomputePopulation } from './towns.js';
import { getSetting } from '../core/settings.js';
import { isTownAutoEvolutionBlocked } from '../progression/techTree.js';

const HISTORY_LEN = 20 * 12;
export const MIN_COMPANY_RATING = -1000;
export const MAX_COMPANY_RATING = 1000;
/** TownSize: hamlet, village, town, city, metropolis. */
/** 0x004FF714 */
const POPULATIONS = [0, 150, 500, 2500, 8000];

/** Give a town record the OpenLoco fields it lacks. */
export function ensureTown(town) {
  if (!town.history) {
    town.history = [0];
    town.historyMinPopulation = 0;
  }
  if (town.historyMinPopulation === undefined) town.historyMinPopulation = 0;
  if (town.size === undefined) town.size = 0;
  if (town.buildSpeed === undefined) town.buildSpeed = 1;
  if (town.companyRating === undefined) town.companyRating = 500;
  if (town.ratingAdjusted === undefined) town.ratingAdjusted = false;
  return town;
}

/** Town::adjustCompanyRating. */
export function adjustCompanyRating(town, amount) {
  ensureTown(town);
  town.companyRating = Math.max(MIN_COMPANY_RATING, Math.min(MAX_COMPANY_RATING, town.companyRating + amount));
}

/** Town::recalculateSize. */
function recalculateSize(town) {
  let size = town.size;
  if (size < 4 && town.population >= POPULATIONS[size + 1]) size++;
  else if (size !== 0 && town.population + 100 < POPULATIONS[size]) size--;
  town.size = size;
}

/**
 * Town growth rate (OpenTTD economy.town_growth_rate, town_cmd.cpp UpdateTownGrowthRate): 'normal' = one
 * growForTick per town tick (unchanged). 'none' never grows; 'slow' grows on half the town ticks (rng);
 * 'fast' and 'veryfast' run growForTick 2 and 4 times. Non-normal modes draw rng only when set.
 */
export function growForRate(game, town, opts) {
  const rate = getSetting(game.state, 'townGrowthRate');
  if (rate === 'normal' || rate === undefined) return growForTick(game, town, opts);
  if (rate === 'none') return false;
  if (rate === 'slow') return game.rng.chance(0.5) ? growForTick(game, town, opts) : false;
  const n = rate === 'veryfast' ? 4 : 2;
  let grew = false;
  for (let i = 0; i < n; i++) if (growForTick(game, town, opts)) grew = true;
  return grew;
}

/** Town::tick: recalculateSize, then grow (TT: growForTick) according to buildSpeed. */
export function tickTown(game, town) {
  ensureTown(town);
  recalculateSize(town);
  // Campaign (history10k) settlements with no loco houses are managed by wildernessMap's
  // agriculture/food model and the villager sync in campaignCiv.js. Letting loco growth build
  // houses here would overwrite that population with house-pop (recomputePopulation) whenever
  // the seeded RNG happened to build one — the seed-dependent town-pop jump in the Stone Age
  // start (e.g. seed 11 grew houses, seeds 222/3333/7 never did in 60 months).
  if (game.state.history10k?.enabled && Array.isArray(town.houses) && town.houses.length === 0) return false;
  if (isTownAutoEvolutionBlocked(game.state)) return false;
  // sub-arctic (opt-in): a town centred above the snow line grows only if it got food last month (climate.js)
  // OpenTTD economy.allow_town_roads / place_houses: default true = the exact previous call path (no rng change)
  const opts = {
    allowTownRoads: getSetting(game.state, 'allowTownRoads') !== false,
    placeHouses: getSetting(game.state, 'placeHouses') !== false,
  };
  const grew = townGrowthAllowed(game.state, town) && tropicGrowthAllowed(game.state, town) ? growForRate(game, town, opts) : false;
  if (grew) {
    recomputePopulation(game.state, town);
    recalculateSize(town);
  }
  return grew;
}

/** Months of population history kept per town (OpenLoco TownWindow population graph: 20 years). */
export const TOWN_HISTORY_MONTHS = 240;

/**
 * Append this month's population to town.hist (lazy: created at the first month end; saved with the game;
 * old saves: absent = no graph). Oldest first, capped at TOWN_HISTORY_MONTHS. Called from TownManager.updateMonthly.
 */
export function pushTownHistory(town, date) {
  if (!date) return;
  if (!Array.isArray(town.hist)) town.hist = []; // lazy
  town.hist.push(Math.max(0, Math.round(Number(town.population) || 0)));
  if (town.hist.length > TOWN_HISTORY_MONTHS) town.hist.splice(0, town.hist.length - TOWN_HISTORY_MONTHS);
}

/**
 * Town::updateMonthly part 1: scroll the population history and compute the new build speed.
 * (The TT statistics roll lives in townGrowth.rollTownStats and runs right after, in TownManager.updateMonthly.)
 */
export function updateMonthlyTown(town) {
  ensureTown(town);
  const h = town.history;
  if (h.length === HISTORY_LEN) h.shift(); else if (h.length > HISTORY_LEN) h.splice(0, h.length - HISTORY_LEN + 1);
  const historySize = Math.min(h.length + 1, HISTORY_LEN);

  let popSteps = Math.floor(Math.max(town.population - town.historyMinPopulation, 0) / 50);
  let popGrowth = 0;
  while (popSteps > 255) { popSteps -= 20; popGrowth += 1000; }
  if (popGrowth !== 0) {
    town.historyMinPopulation += popGrowth;
    const offset = Math.floor(popGrowth / 50) & 0xff;
    for (let i = 0; i < h.length; i++) h[i] = Math.max(0, h[i] - offset);
  }
  h.length = historySize - 1;
  h[historySize - 1] = popSteps & 0xff;

  let maxPopulation = 0;
  for (let i = 0; i < historySize; i++) maxPopulation = Math.max(maxPopulation, h[i]);
  let popOffset = town.historyMinPopulation;
  while (maxPopulation <= 235 && popOffset > 0) { maxPopulation += 20; popOffset -= 1000; }
  popOffset -= town.historyMinPopulation;
  if (popOffset !== 0) {
    popOffset = -popOffset;
    town.historyMinPopulation -= popOffset;
    popOffset = Math.trunc(popOffset / 50);
    for (let i = 0; i < historySize; i++) h[i] = (h[i] + popOffset) & 0xff;
  }

  // build speed 1 (slow) .. 4 (fast) from the influence cargo delivered this month
  const delivered = (town.transportedThisMonth || 0) + (town.deliveredPassThisMonth || 0) + (town.goodsThisMonth || 0);
  town.buildSpeed = Math.max(1, Math.min(4, Math.floor(delivered / 100) + 1));
}
