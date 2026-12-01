const root = '/home/abhi/projects/city_sim/transit-tycoon/js/config/';
const sup = await import(root + 'supplyBuildings.js');
const svc = await import(root + 'serviceBuildings.js');
const fuel = await import(root + 'fuelBuildings.js');
const cus = await import(root + 'customsBuildings.js');
const cb = await import(root + 'cityBuildings.js');
const n = (a) => a.length;
console.log({ supplyResearch: n(sup.SUPPLY_AND_RESEARCH_BUILDINGS), logistics: n(sup.LOGISTICS_BUILDINGS), power: n(sup.POWER_BUILDINGS), water: n(sup.WATER_BUILDINGS), service: n(svc.SERVICE_BUILDINGS), fuel: n(fuel.FUEL_BUILDINGS), customs: n(cus.CUSTOMS_BUILDINGS), total: cb.CITY_BUILDINGS.length });
console.log(cb.CITY_BUILDINGS.reduce((a, b) => { a[b.category] = (a[b.category] || 0) + 1; return a; }, {}));
