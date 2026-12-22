/**
 * 10,000 Years of Human History — Historical Tech Tree & Learning Chronicle Engine.
 *
 * 100% pure deterministic simulation module: ZERO DOM, ZERO Math.random, ZERO circular imports.
 * Manages:
 *   - Lazy initialization of historical tech & chronicle state on `state.history10k`
 *   - Prerequisite + `canIndustrialize` gating across all 6 epochs (8000 BCE -> Singularity)
 *   - Research execution (wealth & RP deduction, epoch advancement, chronicle lessons)
 *   - Cumulative tech bonuses (`foodMult`, `clearSpeedMult`, `factoryMult`, `researchMult`)
 *   - Actionable era-aware player guidance ("What to do next" + historical context)
 */
import {
  HISTORY_10K_ERAS,
  WILDERNESS_MAP_CONFIG,
  formatHistoryYear,
  historyEraForYear,
} from '../../config/progression/history10k.js';
import {
  HISTORY_10K_TECHS,
  HISTORY_10K_TECH_BY_ID,
} from '../../config/progression/history10kTechs.js';
import {
  ensureHistory10kState,
  canIndustrialize,
} from '../world/wildernessMap.js';
import { addFunds, getFunds, hasFunds } from '../company/companyFunds.js';

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function getEraByIdOrYear(h10) {
  if (h10 && h10.eraId) {
    const found = HISTORY_10K_ERAS.find((e) => e.id === h10.eraId);
    if (found) return found;
  }
  return historyEraForYear(h10 ? h10.historicalYear : -8000);
}

function getAvailableResearchPoints(state, h10) {
  const localRp = Number(h10?.researchPoints) || 0;
  const singularityRp = Number(state?.singularity?.researchPoints) || 0;
  return localRp + singularityRp;
}

function deductResearchPoints(state, h10, cost) {
  let remaining = Math.max(0, Number(cost) || 0);
  if (remaining <= 0) return;

  const localRp = Math.max(0, Number(h10.researchPoints) || 0);
  const fromLocal = Math.min(localRp, remaining);
  h10.researchPoints = round4(localRp - fromLocal);
  remaining -= fromLocal;

  if (remaining > 0 && state?.singularity && typeof state.singularity.researchPoints === 'number') {
    state.singularity.researchPoints = round4(Math.max(0, state.singularity.researchPoints - remaining));
  }
}

/**
 * Lazily initialize historical tech tree & learning chronicle fields on `state.history10k`.
 */
export function ensureHistoryTechState(state) {
  const h10 = ensureHistory10kState(state);
  if (!h10) return null;
  if (!Array.isArray(h10.unlockedTechs)) h10.unlockedTechs = [];
  if (typeof h10.researchPoints !== 'number' || !Number.isFinite(h10.researchPoints)) {
    h10.researchPoints = 0;
  }
  if (!Array.isArray(h10.chronicle)) h10.chronicle = [];
  if (typeof h10.singularitySynthesized !== 'boolean') h10.singularitySynthesized = false;
  return h10;
}

/**
 * Return all unresearched technologies whose prerequisites and era/agriculture gates are currently met.
 */
export function availableHistoryTechs(state) {
  const h10 = ensureHistoryTechState(state);
  if (!h10) return [];

  const unlocked = new Set(h10.unlockedTechs);
  const indGate = canIndustrialize(state);

  return HISTORY_10K_TECHS.filter((tech) => {
    if (unlocked.has(tech.id)) return false;
    for (const reqId of tech.requires) {
      if (!unlocked.has(reqId)) return false;
    }
    if (tech.eraIndex >= 2 && !indGate.allowed) return false;
    return true;
  });
}

/**
 * Research a historical technology if prerequisites, industrialization gate (Era 2+),
 * wealth, and Research Points are satisfied.
 *
 * Advances `state.history10k.eraId` and `historicalYear` when crossing into a new epoch,
 * and records the technology's `historyLesson` in `state.history10k.chronicle`.
 */
export function researchHistoryTech(state, techId) {
  if (!state) return { ok: false, error: 'Invalid state' };
  const tech = HISTORY_10K_TECH_BY_ID[techId];
  if (!tech) return { ok: false, error: `Unknown historical technology: ${techId}` };

  const h10 = ensureHistoryTechState(state);
  const unlocked = new Set(h10.unlockedTechs);
  if (unlocked.has(tech.id)) {
    return { ok: false, error: `Technology already researched: ${tech.name}` };
  }

  // 1. Check prerequisites
  const missingRequires = tech.requires.filter((reqId) => !unlocked.has(reqId));
  if (missingRequires.length > 0) {
    return {
      ok: false,
      error: `Missing prerequisites: ${missingRequires.join(', ')}`,
      missingRequires,
    };
  }

  // 2. Check agriculture & population industrialization gate for Era 2+
  if (tech.eraIndex >= 2) {
    const gate = canIndustrialize(state);
    if (!gate.allowed) {
      return {
        ok: false,
        error: `Industrialization gate not met: ${gate.missing.join('; ')}`,
        missingGate: gate.missing,
      };
    }
  }

  // 3. Check wealth cost
  const wealthCost = Math.max(0, Number(tech.wealthCost) || 0);
  const hasCashField = hasFunds(state.company);
  const currentCash = getFunds(state.company);
  if (wealthCost > 0 && currentCash < wealthCost) {
    return {
      ok: false,
      error: `Insufficient wealth: need $${wealthCost}, have $${Math.floor(currentCash)}`,
    };
  }

  // 4. Check Research Points cost
  const rpCost = Math.max(0, Number(tech.rpCost) || 0);
  const availableRp = getAvailableResearchPoints(state, h10);
  if (rpCost > 0 && availableRp + 1e-6 < rpCost) {
    return {
      ok: false,
      error: `Insufficient research points: need ${rpCost} RP, have ${Math.floor(availableRp)} RP`,
    };
  }

  // 5. Deduct resources
  if (wealthCost > 0 && hasCashField) {
    addFunds(state.company, -wealthCost);
  }
  if (rpCost > 0) {
    deductResearchPoints(state, h10, rpCost);
  }

  // 6. Unlock technology
  h10.unlockedTechs.push(tech.id);

  // 7. Advance epoch & historical year if entering a new era
  const currentEra = getEraByIdOrYear(h10);
  const targetEra = HISTORY_10K_ERAS[tech.eraIndex] || currentEra;
  let eraAdvanced = false;
  if (targetEra && targetEra.index > currentEra.index) {
    eraAdvanced = true;
    h10.eraId = targetEra.id;
    if ((Number(h10.historicalYear) || -8000) < targetEra.startYear) {
      h10.historicalYear = targetEra.startYear;
    }
  }

  if (tech.id === 'singularity_core_synthesis') {
    h10.singularitySynthesized = true;
  }

  // 8. Append historical learning chronicle entry
  const chronicleEntry = {
    techId: tech.id,
    name: tech.name,
    eraIndex: tech.eraIndex,
    eraId: h10.eraId,
    year: h10.historicalYear,
    yearLabel: formatHistoryYear(h10.historicalYear),
    lesson: tech.historyLesson,
  };
  h10.chronicle.push(chronicleEntry);

  return {
    ok: true,
    tech,
    eraAdvanced,
    eraId: h10.eraId,
    historicalYear: h10.historicalYear,
    yearLabel: chronicleEntry.yearLabel,
    chronicleEntry,
    bonuses: getHistoryTechBonuses(state),
  };
}

/**
 * Aggregate cumulative bonuses across all unlocked historical technologies.
 * Returns multipliers >= 1.0 for `foodMult`, `clearSpeedMult`, `factoryMult`, `researchMult`.
 */
export function getHistoryTechBonuses(state) {
  const h10 = state && state.history10k;
  if (!h10 || !Array.isArray(h10.unlockedTechs) || h10.unlockedTechs.length === 0) {
    return { foodMult: 1, clearSpeedMult: 1, factoryMult: 1, researchMult: 1 };
  }

  let foodAdd = 0;
  let clearAdd = 0;
  let factoryAdd = 0;
  let researchAdd = 0;

  for (const id of h10.unlockedTechs) {
    const tech = HISTORY_10K_TECH_BY_ID[id];
    if (!tech || !tech.effects) continue;
    foodAdd += tech.effects.foodMult || 0;
    clearAdd += tech.effects.clearSpeedMult || 0;
    factoryAdd += tech.effects.factoryMult || 0;
    researchAdd += tech.effects.researchMult || 0;
  }

  return {
    foodMult: round4(1 + foodAdd),
    clearSpeedMult: round4(1 + clearAdd),
    factoryMult: round4(1 + factoryAdd),
    researchMult: round4(1 + researchAdd),
  };
}

/**
 * Return clear, actionable "What to do next" guidance + historical context for the player's current era.
 */
export function getPlayerNextGuidance(state) {
  const h10 = ensureHistoryTechState(state);
  const era = getEraByIdOrYear(h10);
  const yearLabel = formatHistoryYear(h10 ? h10.historicalYear : -8000);
  const unlocked = new Set(h10 ? h10.unlockedTechs : []);
  const available = availableHistoryTechs(state);
  const indGate = canIndustrialize(state);
  const gateCfg = WILDERNESS_MAP_CONFIG.industrializationGate;
  const progressPct = Math.round((unlocked.size / HISTORY_10K_TECHS.length) * 100);

  // Pick next recommended tech: first available, or first unresearched tech in order
  const nextTech =
    available[0] ||
    HISTORY_10K_TECHS.find((t) => !unlocked.has(t.id)) ||
    null;

  let headline = '';
  let nextStep = '';
  let historicalContext = era.desc;
  let blockers = [];

  if (era.index === 0) {
    headline = 'Clear the Jungle & Establish Agriculture';
    if (!unlocked.has('slash_and_burn')) {
      nextStep =
        'Research Jungle Clearing & Fire, then queue jungle-clearing jobs around your starting valley to open fertile farmland and harvest timber.';
    } else if (indGate.farmTiles < gateCfg.minFarmTiles) {
      nextStep =
        `Clear untamed jungle and convert at least ${gateCfg.minFarmTiles} fertile tiles into farms (${indGate.farmTiles}/${gateCfg.minFarmTiles} built) to create a steady food surplus and unlock Agriculture & Oxen.`;
    } else {
      nextStep =
        'Research Agriculture & Oxen and The Wheel & Raw Dirt Tracks, lay your first dirt roads, and prepare to enter the Bronze & Iron Age.';
    }
    historicalContext =
      'Around 8000 BCE, early human bands transitioned from foraging to settled farming—clearing forest valleys to produce surplus grain that could sustain growing villages.';
  } else if (era.index === 1) {
    headline = 'Expand Trade Carts & Grow Your Workforce';
    blockers = indGate.allowed ? [] : [...indGate.missing];
    if (!indGate.allowed) {
      nextStep =
        `Build bullock and horse cart routes, unlock Iron Plow & Crop Rotation (+40% food yield), and grow population to ${gateCfg.minPopulation} with a food surplus (${indGate.missing.join(', ')}) to unlock the Industrial Revolution.`;
    } else {
      nextStep =
        'Your agrarian base can now support heavy industry! Research Macadam Gravel Roads or Coal & Steam Engine to ignite the Industrial Revolution.';
    }
    historicalContext =
      'From 3000 BCE onward, bronze and iron tools, crop rotation, and horse-drawn wagons created the agricultural surplus needed to free workers for mining, smelting, and craft industry.';
  } else if (era.index === 2) {
    headline = 'Ignite Steam Power & Heavy Rail';
    nextStep =
      'Survey mineral veins to mine Coal and Iron, lay 50 km/h Macadam gravel roads and steam freight rail, smelt Bessemer Steel, and sell manufactured goods to fund R&D.';
    historicalContext =
      'Beginning around 1750 CE, coal-fired steam engines, all-weather Macadam roads, and Bessemer steel mills transformed agrarian regions into high-output industrial economies.';
  } else if (era.index === 3) {
    headline = 'Electrify Industry & Scale Global Logistics';
    nextStep =
      'Upgrade to 80 km/h asphalt roads with diesel trucks and buses, deploy the electrification grid, and open border customs corridors to multiply export wealth and R&D.';
    historicalContext =
      'In the 20th century, asphalt highway networks, AC power grids, and standardized customs corridors unlocked rapid, high-volume logistics across entire continents.';
  } else if (era.index === 4) {
    headline = 'Build Silicon Cleanrooms & Autonomous Robotics';
    nextStep =
      'Research Semiconductors & Computing (ELEC) and Autonomous Robotics (ROBO), scale high-margin tech manufacturing, and reinvest profits into R&D toward The Singularity.';
    historicalContext =
      'Late-20th-century semiconductor cleanrooms and 21st-century autonomous robotics automated both physical fabrication and complex supply-chain coordination.';
  } else {
    if (!unlocked.has('singularity_core_synthesis')) {
      headline = 'Synthesize The Singularity Core';
      nextStep =
        'Channel your robotics output, global wealth, and Research Points into The Singularity Core to complete 10,000 years of human technological ascent.';
    } else {
      headline = 'The Singularity Achieved';
      nextStep =
        'You have guided civilization from untamed 8000 BCE wilderness to The Singularity Core—review your Historical Chronicle or continue expanding your post-scarcity network.';
    }
    historicalContext =
      'The Singularity represents the convergence of ten millennia of agriculture, metallurgy, steam, electricity, silicon, and robotics into self-improving intelligence.';
  }

  return {
    eraId: era.id,
    eraIndex: era.index,
    eraName: era.name,
    yearLabel,
    headline,
    nextStep,
    historicalContext,
    recommendedTechId: nextTech ? nextTech.id : null,
    recommendedTechName: nextTech ? nextTech.name : null,
    blockers,
    progressPct,
  };
}
