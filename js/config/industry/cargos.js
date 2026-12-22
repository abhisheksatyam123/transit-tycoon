/**
 * Cargo table. basePay = money per unit per tile of distance when delivered fast.
 * days1: days in transit with full pay; days2: days of slow decay before steep decay.
 */
export const CARGOS = [
  { id: 'PASS', name: 'Passengers', color: '#3b82f6', basePay: 0.9, days1: 12, days2: 30, unit: 'passengers' },
  { id: 'MAIL', name: 'Mail', color: '#e5e7eb', basePay: 1.1, days1: 8, days2: 25, unit: 'bags' },
  { id: 'COAL', name: 'Coal', color: '#1f2937', basePay: 0.65, days1: 20, days2: 80, unit: 'tonnes' },
  { id: 'WOOD', name: 'Wood', color: '#92400e', basePay: 0.7, days1: 18, days2: 70, unit: 'tonnes' },
  { id: 'OIL', name: 'Oil', color: '#0f172a', basePay: 0.75, days1: 25, days2: 80, unit: 'kilolitres' },
  { id: 'GRAI', name: 'Grain', color: '#eab308', basePay: 0.7, days1: 10, days2: 50, unit: 'tonnes' },
  { id: 'LVST', name: 'Livestock', color: '#d97706', basePay: 0.85, days1: 10, days2: 30, unit: 'items' },
  { id: 'IORE', name: 'Iron Ore', color: '#9a3412', basePay: 0.65, days1: 20, days2: 80, unit: 'tonnes' },
  { id: 'STEL', name: 'Steel', color: '#64748b', basePay: 0.9, days1: 12, days2: 60, unit: 'tonnes' },
  { id: 'GOOD', name: 'Goods', color: '#dc2626', basePay: 1.2, days1: 10, days2: 40, unit: 'crates' },
  // T29: OpenTTD CT_VALUABLES (payment 7509, days 1/32); only exists in games with extra industries (banks)
  { id: 'VALU', name: 'Valuables', color: '#facc15', basePay: 1.47, days1: 1, days2: 32, unit: 'bags' },
  // T-IN: OpenLoco-style chain cargos (extraIndustries only). Payment rates follow OpenTTD's temperate values in spirit.
  { id: 'STON', name: 'Stone', color: '#a8a29e', basePay: 0.6, days1: 20, days2: 80, unit: 'tonnes' },
  { id: 'BMAT', name: 'Building Materials', color: '#b45f3c', basePay: 0.8, days1: 14, days2: 60, unit: 'tonnes' },
  { id: 'PAPR', name: 'Paper', color: '#e7e5e4', basePay: 0.75, days1: 12, days2: 50, unit: 'tonnes' },
  { id: 'FOOD', name: 'Food', color: '#f97316', basePay: 1.0, days1: 4, days2: 30, unit: 'tonnes' },
  // TP: sub-tropical WATER (OpenTTD CT_WATER); only tropic games place water industries or water vehicles.
  { id: 'WATER', name: 'Water', color: '#38bdf8', basePay: 0.9, days1: 12, days2: 40, unit: 'kilolitres' },
  // TP: sub-tropical cargos (OpenTTD CT_RUBBER, CT_FRUIT, CT_MAIZE, CT_COPPER_ORE, CT_DIAMONDS; WOOD is existing); tropic games only
  { id: 'RUBBER', name: 'Rubber', color: '#1f2937', basePay: 0.95, days1: 2, days2: 20, unit: 'litres' },
  { id: 'FRUIT', name: 'Fruit', color: '#e11d48', basePay: 1.1, days1: 0, days2: 15, unit: 'tonnes' },
  { id: 'MAIZE', name: 'Maize', color: '#facc15', basePay: 0.7, days1: 10, days2: 40, unit: 'tonnes' },
  { id: 'COPPER_ORE', name: 'Copper Ore', color: '#b45309', basePay: 0.85, days1: 12, days2: 255, unit: 'tonnes' },
  { id: 'DIAMONDS', name: 'Diamonds', color: '#67e8f9', basePay: 1.6, days1: 10, days2: 255, unit: 'bags' },
  // TY2: toyland cargos (OpenTTD cargo_const.h CT_CANDY, CT_COTTON_CANDY, CT_TOFFEE, ...); toyland games only
  { id: 'SWEETS', name: 'Sweets', color: '#f472b6', basePay: 1.2, days1: 8, days2: 40, unit: 'bags' },
  { id: 'SUGAR', name: 'Sugar', color: '#f5f5f4', basePay: 0.8, days1: 20, days2: 60, unit: 'tonnes' },
  { id: 'TOYS', name: 'Toys', color: '#e879f9', basePay: 1.0, days1: 25, days2: 60, unit: 'items' },
  { id: 'BATTERIES', name: 'Batteries', color: '#84cc16', basePay: 1.0, days1: 2, days2: 30, unit: 'items' },
  { id: 'CANDYFLOSS', name: 'Candyfloss', color: '#fbcfe8', basePay: 0.9, days1: 10, days2: 25, unit: 'tonnes' },
  { id: 'TOFFEE', name: 'Toffee', color: '#a16207', basePay: 0.9, days1: 14, days2: 60, unit: 'tonnes' },
  { id: 'COLA', name: 'Cola', color: '#7c2d12', basePay: 0.85, days1: 5, days2: 75, unit: 'litres' },
  { id: 'BUBBLES', name: 'Bubbles', color: '#e0f2fe', basePay: 1.3, days1: 20, days2: 80, unit: 'items' },
  { id: 'PLASTIC', name: 'Plastic', color: '#bae6fd', basePay: 0.8, days1: 30, days2: 255, unit: 'litres' },
  { id: 'FIZZY_DRINKS', name: 'Fizzy Drinks', color: '#34d399', basePay: 1.1, days1: 30, days2: 50, unit: 'items' },
];

/**
 * Supply-chain-only cargos (R3.1 exact cargo mapping).
 *
 * These give every supply-chain resource (`js/config/industry/supplyChain.js`) its own cargo id when the
 * `physicalResources` setting is on, so a delivery can never be credited as the wrong resource
 * (e.g. bauxite arriving at a steel mill as iron ore). They are deliberately kept OUT of `CARGOS`:
 * `CARGOS` drives classic-only tables (cargodist FREIGHT_CARGOS, PAYMENT_CARGO_IDS, the UI cargo
 * lists, cargo-colour maps and their order), so adding entries there would change classic games,
 * saves and tests. `CARGO_BY_ID` includes them (names/payments for the bridge) but no classic
 * iteration sees them.
 *
 * Vehicle models (`js/config/transport/vehicles.js`, `config/transport/ships.js`, `config/transport/aircraft.js`) must list these ids in their
 * `cargos` array for a vehicle to be refittable to them; that is a separate engine-config change.
 * `supplyOnly` marks them for UI/debug code that wants to filter the supply-only entries out.
 */
export const SUPPLY_ONLY_CARGOS = [
  { id: 'BAUX', name: 'Bauxite', color: '#c26d4a', basePay: 0.75, days1: 20, days2: 80, unit: 'tonnes', supplyOnly: true },
  { id: 'ALUM', name: 'Aluminium', color: '#94a3b8', basePay: 0.95, days1: 14, days2: 60, unit: 'tonnes', supplyOnly: true },
  { id: 'CONC', name: 'Concrete', color: '#a8a29e', basePay: 0.8, days1: 14, days2: 60, unit: 'tonnes', supplyOnly: true },
  { id: 'ELEC', name: 'Electronics', color: '#06b6d4', basePay: 1.35, days1: 8, days2: 40, unit: 'crates', supplyOnly: true },
  { id: 'VEHI', name: 'Vehicles', color: '#ef4444', basePay: 1.5, days1: 8, days2: 40, unit: 'items', supplyOnly: true },
  { id: 'CGDS', name: 'Consumer Goods', color: '#3b82f6', basePay: 1.25, days1: 10, days2: 40, unit: 'crates', supplyOnly: true },
  { id: 'WATR', name: 'Water', color: '#38bdf8', basePay: 0.5, days1: 6, days2: 30, unit: 'kl', supplyOnly: true },
  { id: 'SWGE', name: 'Sewage', color: '#a16207', basePay: 0.3, days1: 6, days2: 30, unit: 'kl', supplyOnly: true },
  // R11 fuel: refined stock hauled to a fuel depot (exact map only, like water and sewage).
  { id: 'FUEL', name: 'Fuel', color: '#f59e0b', basePay: 0.8, days1: 8, days2: 40, unit: 'kl', supplyOnly: true },
  // Wave 4 Track B: Secondary W&R:SR supply-chain cargos (classic CARGOS already has WOOD and OIL).
  { id: 'GRVL', name: 'Gravel', color: '#78716c', basePay: 0.55, days1: 25, days2: 90, unit: 'tonnes', supplyOnly: true },
  { id: 'BORD', name: 'Boards', color: '#b45309', basePay: 0.8, days1: 18, days2: 70, unit: 'tonnes', supplyOnly: true },
  { id: 'BRCK', name: 'Bricks', color: '#b91c1c', basePay: 0.85, days1: 20, days2: 80, unit: 'tonnes', supplyOnly: true },
  { id: 'CMNT', name: 'Cement', color: '#9ca3af', basePay: 0.9, days1: 14, days2: 60, unit: 'tonnes', supplyOnly: true },
  { id: 'BITU', name: 'Bitumen', color: '#27272a', basePay: 0.85, days1: 20, days2: 75, unit: 'kl', supplyOnly: true },
  { id: 'ASPH', name: 'Asphalt', color: '#3f3f46', basePay: 0.95, days1: 10, days2: 45, unit: 'tonnes', supplyOnly: true },
  { id: 'CHEM', name: 'Chemicals', color: '#10b981', basePay: 1.25, days1: 10, days2: 45, unit: 'kl', supplyOnly: true },
  { id: 'CLTH', name: 'Clothes', color: '#ec4899', basePay: 1.3, days1: 12, days2: 50, unit: 'crates', supplyOnly: true },
  // Wave 13 Track 13A: Age VI robotics exact cargo
  { id: 'ROBO', name: 'Robotics Units', color: '#06b6d4', basePay: 1.65, days1: 10, days2: 45, unit: 'units', supplyOnly: true },
  // Workforce Economy Tier 3 industrial machinery (boosts mine output & reduces worker need)
  { id: 'MACH', name: 'Machinery', color: '#0ea5e9', basePay: 1.45, days1: 10, days2: 45, unit: 'crates', supplyOnly: true },
];

/**
 * Cargo lookup by id: the classic `CARGOS` table plus the supply-only cargos above, so name/colour/
 * payment lookups resolve the bridge's exact cargo ids. Order of `CARGOS` is unchanged.
 */
export const CARGO_BY_ID = Object.fromEntries(
  [...CARGOS, ...SUPPLY_ONLY_CARGOS].map((c) => [c.id, c]),
);

/** Ids of all cargos. */
