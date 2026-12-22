/**
 * Monthly town statistics and delivery counters (growth itself: simulation/city/townTick.js + townGrow.js).
 */
import { recomputePopulation } from './towns.js';
import { pushNews } from '../core/news.js';
import { isArctic, isTropic } from '../world/climate.js';
import { getSetting } from '../core/settings.js';
import { getCurrentTechAge } from '../progression/techTree.js';

/** Population milestones that trigger news. */
const MILESTONES = [500, 1000, 2000, 3000, 5000, 8000, 12000];

/** Era-aware town population milestone headline formatter (used only in Republic / Tech-Driven Ages mode). */
function formatEraTownMilestone(state, town) {
  const ageIdx = getCurrentTechAge(state)?.index ?? 0;
  if (ageIdx <= 0) return `${town.name} reaches ${town.population} residents as steam-era railheads draw new workers.`;
  if (ageIdx === 1) return `Industrial expansion lifts ${town.name} past ${town.population} citizens.`;
  if (ageIdx === 2) return `Regional avenues and aviation links carry ${town.name} to ${town.population} residents.`;
  if (ageIdx === 3) return `Electrified transit corridors propel ${town.name} to ${town.population} citizens.`;
  if (ageIdx === 4) return `Information-Age prosperity expands ${town.name} to ${town.population} residents.`;
  return `Smart-city infrastructure elevates ${town.name} to ${town.population} citizens.`;
}

/**
 * Month end statistics roll for a town (growth itself is driven per town tick by simulation/city/townTick.js,
 * see Town::tick / Town::updateMonthly there): last-month figures, counters reset, population, news.
 */
export function rollTownStats(state, town) {
  town.passengersLastMonth = town.passengersThisMonth;
  town.mailLastMonth = town.mailThisMonth;
  town.passengersTransported = town.transportedThisMonth;
  town.goodsDeliveredLastMonth = town.goodsThisMonth;
  town.goodsDelivered = town.goodsThisMonth;
  town.passengersThisMonth = 0; town.mailThisMonth = 0; town.transportedThisMonth = 0;
  town.goodsThisMonth = 0; town.deliveredPassThisMonth = 0;
  // lazy food counter (sub-arctic only): last month's food delivered, dropped when none
  if (town.foodThisMonth !== undefined) { town.foodLastMonth = town.foodThisMonth; delete town.foodThisMonth; }
  else if (town.foodLastMonth !== undefined) delete town.foodLastMonth;
  // TP tropic: water delivered this month (desert growth needs WATER too); lazy like the food counter
  if (town.waterThisMonth !== undefined) { town.waterLastMonth = town.waterThisMonth; delete town.waterThisMonth; }
  else if (town.waterLastMonth !== undefined) delete town.waterLastMonth;
  const before = town.population;
  recomputePopulation(state, town);
  const useEraHeadlines = getSetting(state, 'republicMode') === true || getSetting(state, 'techDrivenAges') === true;
  for (const m of MILESTONES) {
    if (before < m && town.population >= m) {
      const headline = useEraHeadlines
        ? formatEraTownMilestone(state, town)
        : `${town.name} has grown to a population of ${town.population}!`;
      pushNews(state, headline, 'good', town.x, town.y, useEraHeadlines ? 'republic' : 'general');
    }
  }
}

/**
 * Record passengers delivered to a town or goods delivered (boosts growth).
 */
export function recordTownDelivery(town, cargoId, amount, state = null) {
  if (cargoId === 'GOOD' || cargoId === 'FOOD' || cargoId === 'BMAT') { town.goodsThisMonth = (town.goodsThisMonth || 0) + amount; town.goodsDelivered = (town.goodsDelivered || 0) + amount; } // FOOD/BMAT: T-IN
  // `|| 0`: campaign saves made before the counters existed hold them missing or null
  else if (cargoId === 'PASS' || cargoId === 'MAIL') town.deliveredPassThisMonth = (town.deliveredPassThisMonth || 0) + amount;
  // sub-arctic (opt-in): food delivered this month is kept for the snow-line growth rule (simulation/world/climate.js); lazy field
  if (cargoId === 'FOOD' && (isArctic(state) || isTropic(state))) town.foodThisMonth = (town.foodThisMonth || 0) + amount;
  if (cargoId === 'WATER' && isTropic(state)) town.waterThisMonth = (town.waterThisMonth || 0) + amount;
}
