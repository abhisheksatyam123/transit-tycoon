// Shrink-only allowlist: a finding that is not listed fails, and a listed entry that no longer occurs fails too.
// An entry is one line, `<count> <key>`. `--prune` drops stale entries and follows files moved to another folder;
// it never adds a finding. `--init` rewrites the list from scratch (only for a deliberate, reviewed reset).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const unmoved = (key) => key.replace(/(?:[\w.-]+\/)+(?=[\w.-]+\.\w+)/g, '');

export function readList(file) {
  const list = new Map();
  if (!existsSync(file)) return list;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^(\d+) (.+)$/);
    if (m) list.set(m[2], Number(m[1]));
  }
  return list;
}

function writeList(file, header, list) {
  const rows = [...list].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, n]) => `${n} ${k}`);
  // Lines starting `# why ` give the reason for an allowed entry and survive --prune.
  const notes = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('# why ')) : [];
  writeFileSync(file, `${[`# ${header}`, '# Shrink only. See tools/checks/ratchet.js.', ...notes, ...rows].join('\n')}\n`);
}

/** @param {Map<string, {count:number, where:string[]}>} found */
export function ratchet(file, header, found, argv = process.argv) {
  if (argv.includes('--init')) {
    writeList(file, header, new Map([...found].map(([k, v]) => [k, v.count])));
    return { errors: [], allowed: found.size };
  }
  const list = readList(file);
  if (argv.includes('--prune')) {
    const next = new Map();
    const spare = [...found].filter(([k]) => !list.has(k));
    for (const [key, n] of list) {
      if (found.has(key)) { next.set(key, Math.min(n, found.get(key).count)); continue; }
      const i = spare.findIndex(([k]) => unmoved(k) === unmoved(key));
      if (i >= 0) { const [k, v] = spare.splice(i, 1)[0]; next.set(k, Math.min(n, v.count)); }
    }
    writeList(file, header, next);
    list.clear();
    for (const [k, n] of next) list.set(k, n);
  }
  const errors = [];
  for (const [key, v] of found) {
    const allowed = list.get(key) || 0;
    if (v.count > allowed) errors.push(`NEW ${key} (${v.count} found, ${allowed} allowed)\n    at ${v.where.join(', ')}`);
  }
  for (const [key, n] of list) {
    const count = found.get(key)?.count || 0;
    if (count < n) errors.push(`STALE ${key} (${n} allowed, ${count} found): run with --prune`);
  }
  return { errors, allowed: list.size };
}

export function add(found, key, where) {
  const v = found.get(key) || { count: 0, where: [] };
  v.count++;
  v.where.push(where);
  found.set(key, v);
}
