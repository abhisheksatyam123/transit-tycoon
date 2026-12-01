import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../../../js/config/cityBuildings.js';
import { WAREHOUSE_CAP, DIST_RADIUS, DIST_CAPACITY, LOGISTICS_BUILDING_BY_ID } from '../../../js/config/supplyBuildings.js';
import { SUPPLY_ONLY_CARGOS } from '../../../js/config/cargos.js';
import { IMPORT_PRICE, siteRequirements, SITE_MATERIAL_FACTOR } from '../../../js/simulation/constructionSites.js';
import { BUILDING_MATERIAL_BONUS } from '../../../js/config/supplyChain.js';
import fs from 'node:fs';

const guide = fs.readFileSync('docs/PLAYER_GUIDE.md', 'utf8');
const out = [];
const check = (ok, label) => out.push(`${ok ? 'ok  ' : 'FAIL'} ${label}`);

check(CITY_BUILDINGS.length === 38, `CITY_BUILDINGS length 38 (got ${CITY_BUILDINGS.length})`);
const w = CITY_BUILDING_BY_ID['warehouse'];
const d = CITY_BUILDING_BY_ID['distribution_office'];
check(w.w === 2 && w.h === 2 && w.cost === 22000 && w.jobs === 40 && w.rotatable === false, 'warehouse spec 2x2 $22000 40 jobs not rotatable');
check(d.w === 2 && d.h === 1 && d.cost === 16000 && d.jobs === 20 && d.rotatable === true, 'distribution office spec 2x1 $16000 20 jobs rotatable');
check(WAREHOUSE_CAP === 400 && DIST_RADIUS === 12 && DIST_CAPACITY === 40, 'logistics constants 400/12/40');
check(IMPORT_PRICE.steel === 163 && IMPORT_PRICE.concrete === 119, `import prices 163/119 (got ${IMPORT_PRICE.steel}/${IMPORT_PRICE.concrete})`);

for (const row of ["| Warehouse | Industrial | 2×2 | No | $22,000 | 0 | 40 | — |",
                   "| Distribution Office | Industrial | 2×1 | Yes | $16,000 | 0 | 20 | — |",
                   "| Warehouse | Industrial | 2x2 | No | $22,000 | 0 / 40 | Yes | — |",
                   "| Distribution Office | Industrial | 2x1 | Yes | $16,000 | 0 / 20 | Yes | — |"]) {
  check(guide.includes(row), `catalog row: ${row.slice(0, 40)}`);
}

const reqOffice = siteRequirements({ category: 'office', w: 2, h: 2 });
const reqCottage = siteRequirements({ category: 'residential', w: 1, h: 1 });
check(reqOffice.steel === 24 && reqOffice.concrete === 24, '2x2 office needs 24/24');
check(reqCottage.steel === 2 && reqCottage.concrete === 4, '1x1 cottage needs 2/4');
check(SITE_MATERIAL_FACTOR === 2, 'site factor 2');

const bonusStr = Object.entries(BUILDING_MATERIAL_BONUS)
  .map(([k, v]) => `${k} ${v.steel}/${v.concrete}`).join(', ');
check(guide.includes('residential `1/2`, commercial `2/2`, office `3/3`, civic `2/3`, industrial `3/2`, agriculture `1/1` and mining `2/2`'), `bonus table matches (${bonusStr})`);

const rows = SUPPLY_ONLY_CARGOS.map((c) => `${c.name} ${c.days1}/${c.days2} ${c.unit}`);
check(SUPPLY_ONLY_CARGOS.length === 6, `6 supply-only cargos (${rows.join('; ')})`);
check(guide.includes('20 / 14 / 14 / 8 / 8 / 10') && guide.includes('80 / 60 / 60 / 40 / 40 / 40'), 'cargo table days match');

console.log(out.join('\n'));
