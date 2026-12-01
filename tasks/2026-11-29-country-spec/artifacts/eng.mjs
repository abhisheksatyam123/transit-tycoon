import {ALL_VEHICLE_MODELS} from '../../../js/config/vehicles.js';
const eng=ALL_VEHICLE_MODELS.filter(m=>m.kind==='engine').map(m=>m.id);
console.log('ALL engines', eng.length); console.log(eng.join(','));
const air=ALL_VEHICLE_MODELS.filter(m=>m.kind==='aircraft').map(m=>m.id);
const sh=ALL_VEHICLE_MODELS.filter(m=>m.kind==='ship').map(m=>m.id);
console.log('ALL aircraft',air.length, air.join(','));
console.log('ALL ships',sh.length, sh.join(','));
