#!/usr/bin/env bun
/** `bun run test`: every check in tools/tests, each in its own process. */
import { readdirSync } from 'node:fs';
import path from 'node:path';

const dir = import.meta.dir;
const files = readdirSync(dir).sort();
const bun = process.execPath;
const jobs = [
  ['bun test', [bun, 'test', ...files.filter((f) => f.endsWith('.test.js')).map((f) => path.join(dir, f))]],
  // Plain scripts, not bun:test files.
  ...files.filter((f) => f.endsWith('.test.mjs') || f === 'combat-regression.mjs' || f === 'sim-digest.mjs')
    .map((f) => [f, [bun, path.join(dir, f)]]),
];
const failed = [];
const t0 = performance.now();
for (const [name, cmd] of jobs) {
  console.log('\n== ' + name);
  const r = Bun.spawnSync(cmd, { cwd: path.resolve(dir, '../..'), stdout: 'inherit', stderr: 'inherit' });
  if (r.exitCode !== 0) failed.push(name);
}
console.log('\n' + (failed.length ? 'FAILED: ' + failed.join(', ') : 'ALL ' + jobs.length + ' suites passed') + ' (' + ((performance.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(failed.length ? 1 : 0);
