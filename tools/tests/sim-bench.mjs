#!/usr/bin/env bun
/**
 * Headless simulation timing, report only (no thresholds).
 *   bun tools/tests/sim-bench.mjs [scenarioId ...] [--ticks N]     (default: mass_stone_mirror, 600 ticks)
 * Ids are those of sim-scenarios.mjs (large, buildings, naval, economy, edges) or of the Battle Lab.
 */
import path from 'node:path';
import { alive, startScenario } from './sim-scenarios.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--ticks');
const ticks = at === -1 ? 600 : Number(args.splice(at, 2)[1]);
for (const id of args.length ? args : ['mass_stone_mirror']) {
  const run = await startScenario(path.resolve(import.meta.dir, '../../js'), id);
  const { game } = run;
  console.log(id + ' ' + game.state.civUnits.length + ' units, ' + game.state.civBuildings.length + ' buildings');
  let ms = [];
  for (let i = 1; i <= ticks; i++) {
    const t = performance.now();
    run.step(false); // no observer in the timing
    ms.push(performance.now() - t);
    if (i % 100 === 0 || i === ticks) {
      ms.sort((a, b) => a - b);
      const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
      const p95 = ms[Math.ceil(ms.length * 0.95) - 1];
      const living = game.state.civUnits.filter(alive).length;
      console.log('  tick ' + i + ' alive=' + living + ' mean=' + mean.toFixed(1) + 'ms p95=' + p95.toFixed(1) + 'ms');
      ms = [];
    }
  }
}
