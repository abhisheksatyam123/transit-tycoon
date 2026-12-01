import {CITY_BUILDINGS} from '../../../js/config/cityBuildings.js';
import {SUPPLY_AND_RESEARCH_BUILDINGS} from '../../../js/config/supplyBuildings.js';
for(const c of ['residential','commercial','office','civic','agriculture','industrial','education']){
  console.log(c+':', CITY_BUILDINGS.filter(b=>b.category===c).map(b=>b.id).join(', '));
}
console.log('supply:', SUPPLY_AND_RESEARCH_BUILDINGS.map(b=>b.id).join(', '));
const ids=new Set(CITY_BUILDINGS.map(b=>b.id));
console.log('overlap:', SUPPLY_AND_RESEARCH_BUILDINGS.filter(b=>ids.has(b.id)).map(b=>b.id).join(',')||'none');
