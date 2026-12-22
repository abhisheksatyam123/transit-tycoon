// Report only: source files over SIZE_LIMIT lines, art and data tables left out (tools/checks/config.js).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SIZE_LIMIT, SIZE_EXEMPT } from './checks/config.js';
import { root, sources } from './checks/files.js';

const css = readdirSync(join(root, 'css')).map((f) => `css/${f}`);
const big = [...sources(['js', 'tools', 'tests', 'server', 'server.js']), ...css]
  .filter((f) => !SIZE_EXEMPT.some((re) => re.test(f)))
  .map((f) => [readFileSync(join(root, f), 'utf8').split('\n').length - 1, f])
  .filter(([n]) => n > SIZE_LIMIT)
  .sort((a, b) => b[0] - a[0]);
for (const [n, f] of big) console.log(`${String(n).padStart(6)}  ${f}`);
console.log(`${big.length} files over ${SIZE_LIMIT} lines (report only)`);
