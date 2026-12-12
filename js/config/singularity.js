/**
 * Factorio-to-Singularity Progression Config.
 *
 * Pure static config (zero DOM, zero simulation imports).
 * Defines the 5-stage industrial research ladder from basic manufacturing to Achieving Singularity,
 * plus tiered product market prices that reward processing raw ore into high-tech products.
 */

/**
 * Base market sale price ($) per unit when selling manufactured products for R&D wealth.
 * Higher tiers yield dramatically higher margins per tonne transported, rewarding deep Factorio chains.
 */
export const PRODUCT_MARKET_PRICES = Object.freeze({
  // Tier 1: raw extracted (low margin — better to process)
  COAL: 45,
  IORE: 50,
  STON: 40,
  WOOD: 55,
  GRAI: 60,
  LVST: 75,
  OIL:  70,
  // Tier 2: processed intermediates
  STEL: 240,
  BORD: 190,
  BMAT: 210,
  FOOD: 260,
  FUEL: 280,
  // Tier 3: finished & high-tech products (high wealth generators + Singularity inputs)
  GOOD: 520,
  MACH: 950,
  ELEC: 1650,
  ROBO: 3200,
});

/**
 * 5 ordered Singularity stages.
 * Each stage requires:
 *  - `wealthCost`: cumulative/stage R&D wealth ($) converted into research
 *  - `rpCost`: Research Points required
 *  - `requiredGoods`: manufactured products that must be produced/contributed
 *  - `bonuses`: cumulative industrial bonuses unlocked upon completion
 */
export const SINGULARITY_STAGES = Object.freeze([
  Object.freeze({
    id: 'industrial_automation',
    index: 0,
    name: 'Stage I: Industrial Automation',
    shortName: 'Automation',
    desc: 'Mechanize basic factories and sell Steel & Goods to fund your first R&D labs.',
    wealthCost: 150000,
    rpCost: 150,
    requiredGoods: Object.freeze({ STEL: 200, GOOD: 100 }),
    bonuses: Object.freeze({ factoryMult: 0.15, researchMult: 0.10, workerReqMult: 0 }),
  }),
  Object.freeze({
    id: 'precision_machinery',
    index: 1,
    name: 'Stage II: Precision Machinery',
    shortName: 'Machinery',
    desc: 'Mass-produce Industrial Machinery (MACH) to automate mines and fund cleanroom R&D.',
    wealthCost: 450000,
    rpCost: 450,
    requiredGoods: Object.freeze({ STEL: 400, MACH: 150 }),
    bonuses: Object.freeze({ factoryMult: 0.20, researchMult: 0.15, workerReqMult: -0.10 }),
  }),
  Object.freeze({
    id: 'silicon_computing',
    index: 2,
    name: 'Stage III: Silicon & Computing',
    shortName: 'Computing',
    desc: 'Scale Electronics (ELEC) manufacturing via freight rail to power high-speed computation.',
    wealthCost: 1200000,
    rpCost: 1200,
    requiredGoods: Object.freeze({ MACH: 250, ELEC: 250 }),
    bonuses: Object.freeze({ factoryMult: 0.25, researchMult: 0.25, workerReqMult: -0.15 }),
  }),
  Object.freeze({
    id: 'autonomous_robotics_singularity',
    index: 3,
    name: 'Stage IV: Autonomous Robotics',
    shortName: 'Robotics',
    desc: 'Deploy Robotics Units (ROBO) across factories and mines, slashing human labor requirements.',
    wealthCost: 3000000,
    rpCost: 3000,
    requiredGoods: Object.freeze({ ELEC: 400, ROBO: 200 }),
    bonuses: Object.freeze({ factoryMult: 0.35, researchMult: 0.40, workerReqMult: -0.25 }),
  }),
  Object.freeze({
    id: 'achieve_singularity',
    index: 4,
    name: 'Stage V: The Singularity Core',
    shortName: 'Singularity',
    desc: 'Assemble and power the self-improving Singularity Core using Machinery, Electronics, Robotics, and massive R&D wealth.',
    wealthCost: 8000000,
    rpCost: 8000,
    requiredGoods: Object.freeze({ MACH: 400, ELEC: 500, ROBO: 300 }),
    bonuses: Object.freeze({ factoryMult: 0.50, researchMult: 1.00, workerReqMult: -0.40 }),
  }),
]);

export const SINGULARITY_STAGE_BY_ID = Object.freeze(
  Object.fromEntries(SINGULARITY_STAGES.map((s) => [s.id, s])),
);

/** Conversion rate: $1,000 of R&D wealth invested yields 1.0 base Research Point (scaled by researchMult). */
export const WEALTH_PER_BASE_RP = 1000;
