/**
 * Purposeful Traffic Definitions (pure config; zero simulation/DOM imports).
 * Every single vehicle on the road has an explicit trip purpose, real origin/destination,
 * and measurable gameplay effect on arrival (or economic loss if aborted in a jam).
 */

export const TRAFFIC_PURPOSES = Object.freeze([
  {
    id: 'commute_work',
    label: 'Commuters (Work)',
    vehicleKind: 'car',
    arrivalRevenue: 15,
    color: '#3b82f6',
    desc: 'Residents commuting to factories, offices, mines, and workplaces.',
  },
  {
    id: 'shop',
    label: 'Shoppers (Retail)',
    vehicleKind: 'car',
    arrivalRevenue: 20,
    color: '#10b981',
    desc: 'Residents visiting corner shops, bakeries, retail plazas, and malls.',
  },
  {
    id: 'education',
    label: 'Students & R&D',
    vehicleKind: 'car',
    arrivalRevenue: 10,
    arrivalRp: 0.25,
    color: '#8b5cf6',
    desc: 'Students and researchers commuting to schools, universities, and labs (+RP).',
  },
  {
    id: 'freight_supply',
    label: 'Supply Trucks (Cargo)',
    vehicleKind: 'truck',
    arrivalRevenue: 45,
    color: '#f97316',
    desc: 'Heavy haulers delivering raw ore, steel, aluminum, crops, and microchips along real roads.',
  },
  {
    id: 'delivery_goods',
    label: 'Delivery Vans (Goods)',
    vehicleKind: 'van',
    arrivalRevenue: 35,
    color: '#eab308',
    desc: 'Commercial vans delivering packaged food and consumer goods to shops and districts.',
  },
  {
    id: 'service_visit',
    label: 'Civic & Medical',
    vehicleKind: 'car',
    arrivalRevenue: 12,
    color: '#ec4899',
    desc: 'Citizens accessing clinics, hospitals, and public parks.',
  },
]);

export const TRAFFIC_PURPOSE_BY_ID = Object.freeze(
  Object.fromEntries(TRAFFIC_PURPOSES.map((p) => [p.id, p]))
);

/** Visual cargo bed colors for real road-bound supply-chain trucks. */
export const TRUCK_CARGO_COLORS = Object.freeze({
  iron_ore: '#b91c1c',
  bauxite: '#d97706',
  coal: '#1f2937',
  crops: '#ca8a04',
  steel: '#94a3b8',
  aluminum: '#e2e8f0',
  concrete: '#cbd5e1',
  electronics: '#0284c7',
  packaged_food: '#16a34a',
  vehicles: '#dc2626',
  consumer_goods: '#9333ea',
});

/** Classify a city building's category/id into the trip purpose for visitors heading to it. */
export function purposeForCityBuilding(spec) {
  if (!spec) return 'commute_work';
  if (spec.category === 'commercial') return 'shop';
  if (spec.category === 'education' || spec.id === 'school') return 'education';
  if (spec.id === 'clinic' || spec.id === 'hospital' || spec.id === 'pocket_park' || spec.id === 'civic_park') {
    return 'service_visit';
  }
  return 'commute_work';
}
