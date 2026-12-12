import { describe, test, expect } from 'bun:test';
import { PRODUCT_MARKET_PRICES, SINGULARITY_STAGES } from '../js/config/singularity.js';
import { SINGULARITY_MODE_SETTINGS, isWorkforceEconomy, shouldHidePeopleSprites } from '../js/simulation/settings.js';
import {
  singularityEnabled,
  sellProductForWealth,
  investWealthInResearch,
  contributeSingularityGoods,
  canAdvanceSingularityStage,
  advanceSingularityStage,
  getSingularitySummary,
  getSingularityBonuses,
} from '../js/simulation/singularity.js';
import { industryWorkforceMultiplier } from '../js/simulation/resourceFlow.js';
import { SCENARIOS } from '../js/simulation/scenarios/index.js';
import { Game } from '../js/simulation/game.js';

describe('Factorio-to-Singularity Loop: Produce -> Sell for Wealth -> Research -> Singularity', () => {
  test('tiered product market pricing strongly rewards deeper manufacturing chains', () => {
    expect(PRODUCT_MARKET_PRICES.STEL).toBeGreaterThan(PRODUCT_MARKET_PRICES.IORE * 3);
    expect(PRODUCT_MARKET_PRICES.GOOD).toBeGreaterThan(PRODUCT_MARKET_PRICES.STEL * 2);
    expect(PRODUCT_MARKET_PRICES.MACH).toBeGreaterThan(PRODUCT_MARKET_PRICES.GOOD * 1.5);
    expect(PRODUCT_MARKET_PRICES.ELEC).toBeGreaterThan(PRODUCT_MARKET_PRICES.MACH * 1.5);
    expect(PRODUCT_MARKET_PRICES.ROBO).toBeGreaterThan(PRODUCT_MARKET_PRICES.ELEC * 1.5);
  });

  test('singularity_protocol scenario boots with workforce + singularity + no-people-sprites enabled', () => {
    const sc = SCENARIOS.find((s) => s.id === 'singularity_protocol');
    expect(sc).toBeDefined();
    const g = Game.create({ scenario: 'singularity_protocol' });
    expect(singularityEnabled(g.state)).toBe(true);
    expect(isWorkforceEconomy(g.state)).toBe(true);
    expect(shouldHidePeopleSprites(g.state)).toBe(true);
  });

  test('full end-to-end Singularity campaign: sell products -> invest wealth -> unlock Stages I..V -> Achieve Singularity', () => {
    const state = {
      settings: { ...SINGULARITY_MODE_SETTINGS },
      company: { cash: 50000 },
      date: { year: 1960, month: 0 },
      towns: [],
      industries: [],
    };

    const mine = {
      id: 1,
      typeId: 'coal_mine',
      x: 10,
      y: 10,
      w: 3,
      h: 3,
      commuterSeatsThisMonth: 100,
      outputStorage: { COAL: 0 },
    };
    const multBefore = industryWorkforceMultiplier(state, mine, 'COAL');

    // Stage cannot advance before wealth, RP, and goods are met
    expect(canAdvanceSingularityStage(state).ready).toBe(false);
    expect(advanceSingularityStage(state).ok).toBe(false);

    // Progress through all 5 stages by selling manufactured goods, investing wealth, and contributing goods
    const sellPlan = [
      { cargo: 'GOOD', units: 400 },
      { cargo: 'MACH', units: 700 },
      { cargo: 'ELEC', units: 900 },
      { cargo: 'ROBO', units: 1200 },
      { cargo: 'ROBO', units: 2600 },
    ];

    for (let i = 0; i < SINGULARITY_STAGES.length; i++) {
      const stage = SINGULARITY_STAGES[i];
      state.date.year = 1962 + i * 5;

      // 1. Sell manufactured products to generate wealth
      const sale = sellProductForWealth(state, sellPlan[i].cargo, sellPlan[i].units);
      expect(sale.ok).toBe(true);
      expect(sale.revenue).toBeGreaterThan(0);

      // 2. Invest wealth into Research Points until both wealthCost & rpCost are met
      const needWealth = Math.max(0, stage.wealthCost - getSingularitySummary(state).wealthInvested);
      const investAmt = Math.max(needWealth, 100000);
      const inv = investWealthInResearch(state, investAmt);
      expect(inv.ok).toBe(true);
      expect(inv.rpGained).toBeGreaterThan(0);

      // Top up RP if needed
      while (getSingularitySummary(state).researchPoints < stage.rpCost) {
        const extra = investWealthInResearch(state, 50000);
        expect(extra.ok).toBe(true);
      }

      // 3. Contribute required manufactured products
      for (const [cargo, req] of Object.entries(stage.requiredGoods)) {
        const c = contributeSingularityGoods(state, cargo, req);
        expect(c.ok).toBe(true);
      }

      // 4. Advance stage
      expect(canAdvanceSingularityStage(state).ready).toBe(true);
      const adv = advanceSingularityStage(state);
      expect(adv.ok).toBe(true);
      expect(adv.unlockedStage).toBe(stage.id);
      if (i < SINGULARITY_STAGES.length - 1) {
        expect(adv.achieved).toBe(false);
      } else {
        expect(adv.achieved).toBe(true);
      }
    }

    const summary = getSingularitySummary(state);
    expect(summary.achieved).toBe(true);
    expect(summary.overallPct).toBe(100);
    expect(summary.unlockedStages.length).toBe(5);
    expect(summary.totalSalesRevenue).toBeGreaterThan(8000000);

    // Industrial bonuses compound and boost live industry output multiplier
    const bonuses = getSingularityBonuses(state);
    expect(bonuses.factoryMult).toBeGreaterThan(2.0);
    expect(bonuses.researchMult).toBeGreaterThan(2.5);
    expect(bonuses.workerReqMult).toBeLessThan(0.5);

    const multAfter = industryWorkforceMultiplier(state, mine, 'COAL');
    expect(multAfter).toBeGreaterThan(multBefore * 2.0);
  });
});
