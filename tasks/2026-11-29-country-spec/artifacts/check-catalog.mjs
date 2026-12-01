import fs from 'fs';
const r=(f)=>fs.readFileSync(f,'utf8');
// vehicles.js: find exported arrays
const veh=r('js/config/vehicles.js');
for (const name of ['ENGINES','WAGONS','TRUCKS','BUSES','TRAMS','ROAD_VEHICLES','RAIL_VEHICLES','SHIPS','AIRCRAFT']) {
  const m=[...veh.matchAll(new RegExp('export const '+name+'\\b[^=]*=','g'))];
  if(m.length) console.log('vehicles.js export',name,'at',m[0].index);
}
console.log('--- vehicles.js exports:');
console.log([...veh.matchAll(/export const (\w+)/g)].map(m=>m[1]).join(', '));
console.log('--- aircraft.js exports:');
console.log([...r('js/config/aircraft.js').matchAll(/export const (\w+)/g)].map(m=>m[1]).join(', '));
console.log('--- ships.js exports:');
console.log([...r('js/config/ships.js').matchAll(/export const (\w+)/g)].map(m=>m[1]).join(', '));
