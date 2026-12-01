import {ALL_VEHICLE_MODELS} from '../../../js/config/vehicles.js';
import {AIRCRAFT_MODELS} from '../../../js/config/aircraft.js';
import {SHIP_MODELS} from '../../../js/config/ships.js';
const by=(a,k)=>a.reduce((m,x)=>(m[x[k]]=(m[x[k]]||0)+1,m),{});
console.log('ALL total', ALL_VEHICLE_MODELS.length, JSON.stringify(by(ALL_VEHICLE_MODELS,'kind')));
console.log('aircraft', AIRCRAFT_MODELS.length, 'ships', SHIP_MODELS.length);
