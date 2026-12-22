#!/usr/bin/env bun
/**
 * Headless simulation timing, report only (no thresholds).
 *   bun tools/tests/sim-bench.mjs [scenarioId ...] [--ticks N]     (default: mass_stone_mirror, 600 ticks)
 */
import { Game } from '../../js/simulation/game.js';

const args = process.argv.slice(2);
const at = args.indexOf('--ticks');
const ticks = at === -1 ? 600 : Number(args.splice(at, 2)[1]);
for (const id of args.length ? args : ['mass_stone_mirror']) {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const r = game.civSpawnBattleLab({ id });
  if (!r.ok) throw new Error(id + ': ' + r.reason);
  console.log(id + ' ' + r.blueCount + ' v ' + r.redCount);
  let ms = [];
  for (let i = 1; i <= ticks; i++) {
    const t = performance.now();
    game.step();
    ms.push(performance.now() - t);
    if (i % 100 === 0 || i === ticks) {
      ms.sort((a, b) => a - b);
      const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
      const p95 = ms[Math.ceil(ms.length * 0.95) - 1];
      const alive = game.state.civUnits.filter((u) => u && u.action !== 'dead' && u.hp > 0).length;
      console.log('  tick ' + i + ' alive=' + alive + ' mean=' + mean.toFixed(1) + 'ms p95=' + p95.toFixed(1) + 'ms');
      ms = [];
    }
  }
}
