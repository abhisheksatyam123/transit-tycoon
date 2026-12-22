// `bun run lint`: oxlint (rules in .oxlintrc.json) with a shrink-only baseline, tools/checks/lint-baseline.txt.
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { add, ratchet } from './checks/ratchet.js';

const root = resolve(import.meta.dir, '..');
const run = spawnSync(process.execPath, [join(root, 'node_modules/oxlint/bin/oxlint'), '-f', 'json', 'js', 'tools', 'tests', 'server', 'server.js', 'vite.config.ts'],
  { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
let report;
try { report = JSON.parse(run.stdout); } catch { console.error(run.stdout, run.stderr, run.error || ''); process.exit(2); }

const found = new Map();
for (const d of report.diagnostics) {
  const rule = d.code?.match(/\((.+)\)/)?.[1] || d.code || 'parse';
  const name = d.message.match(/'([^']+)'/)?.[1] || d.message.match(/`([^`]+)`/)?.[1] || '';
  const span = d.labels?.[0]?.span;
  add(found, `${d.filename} ${rule} ${name}`.trim(), `${d.filename}:${span?.line}:${span?.column}`);
}
const { errors, allowed } = ratchet(join(root, 'tools/checks/lint-baseline.txt'), 'Known lint findings: <count> <file> <rule> [name]', found);
for (const e of errors) console.log(e);
console.log(errors.length ? `lint FAIL: ${errors.length} problems` : `lint OK: ${report.number_of_files} files, ${allowed} baselined entries`);
process.exit(errors.length ? 1 : 0);
