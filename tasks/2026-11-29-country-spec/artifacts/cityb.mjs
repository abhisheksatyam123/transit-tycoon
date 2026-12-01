import {CITY_BUILDINGS} from '../../../js/config/cityBuildings.js';
const by={};
for(const b of CITY_BUILDINGS){const k=b.category||'(none)'; by[k]=(by[k]||0)+1;}
console.log('total',CITY_BUILDINGS.length,JSON.stringify(by));
console.log('no category:', CITY_BUILDINGS.filter(b=>!b.category).map(b=>b.id).join(', '));
