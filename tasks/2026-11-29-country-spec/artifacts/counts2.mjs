import {INDUSTRY_TYPES} from '../../../js/config/industries.js';
import {CARGOS} from '../../../js/config/cargos.js';
import * as sc from '../../../js/config/supplyChain.js';
import {CITY_BUILDINGS} from '../../../js/config/cityBuildings.js';
import * as sb from '../../../js/config/supplyBuildings.js';
console.log('INDUSTRY_TYPES', INDUSTRY_TYPES.length);
console.log('CARGOS', CARGOS.length);
console.log('supplyChain exports:', Object.keys(sc).join(','));
for (const k of Object.keys(sc)) { const v=sc[k]; if(Array.isArray(v)) console.log('  array',k,v.length); else if(v&&typeof v==='object') console.log('  object',k,Object.keys(v).length); }
console.log('CITY_BUILDINGS', CITY_BUILDINGS.length);
console.log('supplyBuildings exports:', Object.keys(sb).join(','));
for (const k of Object.keys(sb)) { const v=sb[k]; if(Array.isArray(v)) console.log('  array',k,v.length); }
