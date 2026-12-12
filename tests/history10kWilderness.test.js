import { describe, test, expect } from 'bun:test';
import {
  HISTORY_10K_ERAS,
  WILDERNESS_MAP_CONFIG,
  formatHistoryYear,
  historyEraForYear,
} from '../js/config/history10k.js';
import { ROAD_SURFACES, roadSurface } from '../js/simulation/roadSurface.js';
import {
  queueJungleClear,
  tickWildernessClearing,
  convertClearedToFarm,
  tickAgricultureAndPopulation,
  canIndustrialize,
  advanceHistoryYear,
} from '../js/simulation/wildernessMap.js';
import { Game } from '../js/simulation/game.js';
import { getSetting } from '../js/simulation/settings.js';

describe('10,000 Years of Human History — Wilderness, Agriculture Gate & Timed Roads', () => {
  test('human_history_10k starts as mostly untamed jungle with sparse hidden minerals and zero pre-built industries', () => {
    const g = Game.create({ scenario: 'human_history_10k' });
    const st = g.state;

    // Zero pre-built industries and only 1 tiny Neolithic starting settlement (~40 pop)
    expect(st.industries.length).toBe(0);
    expect(st.towns.length).toBe(1);
    expect(st.towns[0].population).toBe(WILDERNESS_MAP_CONFIG.startingPopulation);

    // Timed construction, customs, singularity, and no-people-sprites all active
    expect(getSetting(st, 'stagedConstruction')).toBe(true);
    expect(getSetting(st, 'realisticConstruction')).toBe(true);
    expect(getSetting(st, 'customs')).toBe(true);
    expect(getSetting(st, 'hideIndividualPeople')).toBe(true);
    expect(getSetting(st, 'singularityMode')).toBe(true);

    // Measure actual land vs jungle vs mineral deposit coverage
    let land = 0;
    let jungle = 0;
    let deposits = 0;
    let surveyedDeposits = 0;
    for (const t of st.map.tiles) {
      if (t.terrain === 'water' || t.terrain === 'river' || t.terrain === 'canal') continue;
      land++;
      if (t.terrain === 'forest' && t.wilderness) jungle++;
      if (t.deposit) {
        deposits++;
        if (t.deposit.surveyed) surveyedDeposits++;
      }
    }

    const jungleShare = jungle / land;
    const depositShare = deposits / land;
    // Realistic world: mostly jungle (~65-85%), sparse hidden mineral veins (<= 6%)
    expect(jungleShare).toBeGreaterThanOrEqual(0.60);
    expect(depositShare).toBeGreaterThan(0.005);
    expect(depositShare).toBeLessThanOrEqual(WILDERNESS_MAP_CONFIG.depositCoverageCap);
    expect(surveyedDeposits).toBe(0);
  });

  test('cannot industrialize on Day 1: must clear jungle (taking time), build farms, and grow population first', () => {
    const g = Game.create({ scenario: 'human_history_10k' });
    const st = g.state;

    // Day 1: industrialization is locked
    const gate0 = canIndustrialize(st);
    expect(gate0.allowed).toBe(false);
    expect(gate0.missing.length).toBeGreaterThan(0);

    // Find 8 jungle tiles, verify we cannot farm them before clearing
    const jungleCoords = [];
    for (let y = 0; y < st.map.height && jungleCoords.length < 8; y++) {
      for (let x = 0; x < st.map.width && jungleCoords.length < 8; x++) {
        const t = st.map.tiles[y * st.map.width + x];
        if (t.terrain === 'forest' && t.wilderness) jungleCoords.push({ x, y });
      }
    }
    expect(jungleCoords.length).toBe(8);

    // Farming uncleared jungle fails
    expect(convertClearedToFarm(st, jungleCoords[0].x, jungleCoords[0].y).ok).toBe(false);

    // Queue timed jungle clearing jobs (takes 5 days each)
    for (const p of jungleCoords) {
      expect(queueJungleClear(st, p.x, p.y).ok).toBe(true);
    }
    // After 2 days, still clearing (not instant!)
    expect(tickWildernessClearing(st, 2)).toBe(0);
    // After 3 more days (total 5), all 8 tiles finish clearing and yield timber
    expect(tickWildernessClearing(st, 3)).toBe(8);
    expect(st.history10k.timberStock).toBe(8 * WILDERNESS_MAP_CONFIG.jungleClearTimberYield);

    // Convert cleared land into farmland
    for (const p of jungleCoords) {
      expect(convertClearedToFarm(st, p.x, p.y).ok).toBe(true);
    }

    // Run monthly agriculture -> food surplus grows population until industrialization unlocks
    let unlocked = false;
    for (let m = 0; m < 40; m++) {
      const res = tickAgricultureAndPopulation(st);
      if (res.industrializationUnlocked) {
        unlocked = true;
        break;
      }
    }
    expect(unlocked).toBe(true);
    expect(st.towns[0].population).toBeGreaterThanOrEqual(WILDERNESS_MAP_CONFIG.industrializationGate.minPopulation);
    expect(canIndustrialize(st).allowed).toBe(true);
  });

  test('road tiers support raw dirt -> gravel -> asphalt with increasing speed and build times', () => {
    const dirt = roadSurface('dirt');
    const gravel = roadSurface('gravel');
    const asphalt = roadSurface('asphalt');
    expect(dirt && gravel && asphalt).toBeTruthy();
    expect(ROAD_SURFACES.some((s) => s.id === 'gravel')).toBe(true);
    expect(dirt.speedCapKmh).toBeLessThan(gravel.speedCapKmh);
    expect(dirt.buildDays).toBeLessThan(gravel.buildDays);
    expect(gravel.buildDays).toBeLessThan(asphalt.buildDays);
  });

  test('10,000-year historical clock spans 8000 BCE through the Singularity', () => {
    expect(HISTORY_10K_ERAS.length).toBe(6);
    expect(formatHistoryYear(-8000)).toBe('8000 BCE');
    expect(formatHistoryYear(1750)).toBe('1750 CE');
    expect(historyEraForYear(-8000).id).toBe('neolithic_wilderness');
    expect(historyEraForYear(-2000).id).toBe('bronze_iron_age');
    expect(historyEraForYear(1800).id).toBe('industrial_revolution');
    expect(historyEraForYear(2050).id).toBe('singularity_epoch');

    const g = Game.create({ scenario: 'human_history_10k' });
    expect(g.state.history10k.historicalYear).toBe(-8000);
    // Advancing ~65 game years traverses 10,000+ years of human history
    for (let y = 0; y < 70; y++) advanceHistoryYear(g.state);
    expect(g.state.history10k.historicalYear).toBeGreaterThan(1900);
  });
});
