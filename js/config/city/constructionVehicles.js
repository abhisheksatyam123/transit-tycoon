/**
 * Construction vehicle catalog and job-type crew/animation profiles.
 * Pure static data table (zero simulation or DOM imports).
 */

/**
 * Distinct construction vehicle types, each paired with its procedural sprite key and job animation style.
 * @type {Record<string, {id:string, name:string, anim:string, body:string, accent:string, speed:number}>}
 */
export const CONSTRUCTION_VEHICLES = {
  paver:       { id: 'paver',       name: 'Asphalt Paver',       anim: 'paving',      body: '#f59e0b', accent: '#374151', speed: 0.045 },
  roller:      { id: 'roller',      name: 'Steamroller',         anim: 'rolling',     body: '#ea580c', accent: '#94a3b8', speed: 0.05  },
  crane:       { id: 'crane',       name: 'Mobile Girder Crane', anim: 'hoisting',    body: '#eab308', accent: '#1e293b', speed: 0.03  },
  pile_driver: { id: 'pile_driver', name: 'Pile Driver',         anim: 'piling',      body: '#dc2626', accent: '#64748b', speed: 0.025 },
  track_layer: { id: 'track_layer', name: 'Track-Laying Train',  anim: 'laying_rail', body: '#2563eb', accent: '#facc15', speed: 0.055 },
  tamper:      { id: 'tamper',      name: 'Ballast Tamper',      anim: 'tamping',     body: '#f97316', accent: '#475569', speed: 0.05  },
  excavator:   { id: 'excavator',   name: 'Tunnel Excavator',    anim: 'excavating',  body: '#d97706', accent: '#334155', speed: 0.035 },
};

/**
 * Wave 11 Track 11B — Age VI autonomous robotic construction units.
 * Kept in a dedicated export so `CONSTRUCTION_VEHICLES` remains at its frozen 7-key contract.
 */
export const ROBOTIC_CONSTRUCTION_VEHICLES = {
  robo_paver:     { id: 'robo_paver',     name: 'Autonomous Laser Paver',     anim: 'paving',     body: '#06b6d4', accent: '#0f172a', speed: 0.07,  efficiency: 0.90, autonomous: true, cost: 12000, techRequired: 'autonomous_robotics' },
  robo_crane:     { id: 'robo_crane',     name: 'Autonomous Swarm Crane',     anim: 'hoisting',   body: '#0ea5e9', accent: '#1e293b', speed: 0.055, efficiency: 1.05, autonomous: true, cost: 15000, techRequired: 'autonomous_robotics' },
  robo_assembler: { id: 'robo_assembler', name: 'Robotic 3D-Print Assembler', anim: 'excavating', body: '#22d3ee', accent: '#0f172a', speed: 0.06,  efficiency: 1.15, autonomous: true, cost: 18000, techRequired: 'autonomous_robotics' },
};

/**
 * Wave 18 Track 18-1 — Construction Office physical dispatch fleet vehicles.
 * Dedicated export so `CONSTRUCTION_VEHICLES` (7 keys) and `ROBOTIC_CONSTRUCTION_VEHICLES` (3 keys) stay frozen.
 */
export const CO_DISPATCH_VEHICLES = Object.freeze({
  dumper: Object.freeze({
    id: 'dumper',
    name: 'Dump Truck',
    role: 'cargo',
    cargoTypes: Object.freeze(['gravel', 'asphalt', 'boards', 'bricks', 'cement', 'steel', 'concrete']),
    capacity: 12,
    workerCapacity: 0,
    anim: 'hauling',
    body: '#d97706',
    accent: '#334155',
    speed: 0.08,
    efficiency: 0.35,
    cost: 4200,
    fuelPerTile: 0.08,
  }),
  concrete_mixer: Object.freeze({
    id: 'concrete_mixer',
    name: 'Concrete Mixer',
    role: 'mixer',
    cargoTypes: Object.freeze(['concrete', 'cement', 'asphalt']),
    capacity: 10,
    workerCapacity: 0,
    anim: 'mixing',
    body: '#f59e0b',
    accent: '#e2e8f0',
    speed: 0.065,
    efficiency: 0.50,
    cost: 5800,
    fuelPerTile: 0.10,
  }),
  bulldozer: Object.freeze({
    id: 'bulldozer',
    name: 'Bulldozer',
    role: 'machinery',
    cargoTypes: Object.freeze([]),
    capacity: 0,
    workerCapacity: 0,
    anim: 'grading',
    body: '#eab308',
    accent: '#1e293b',
    speed: 0.045,
    efficiency: 0.65,
    cost: 6500,
    fuelPerTile: 0.12,
  }),
  worker_bus: Object.freeze({
    id: 'worker_bus',
    name: 'Crew Bus',
    role: 'workers',
    cargoTypes: Object.freeze([]),
    capacity: 0,
    workerCapacity: 16,
    anim: 'commuting',
    body: '#2563eb',
    accent: '#facc15',
    speed: 0.09,
    efficiency: 0.25,
    cost: 4800,
    fuelPerTile: 0.07,
  }),
});

/**
 * Phase-specific machinery effectiveness multipliers used by Construction Offices during
 * `groundworks`, `structure`, and `finishing` site phases.
 */
export const PHASE_MACHINERY_WEIGHTS = Object.freeze({
  groundworks: Object.freeze({
    bulldozer: 1.5,
    excavator: 1.4,
    pile_driver: 1.3,
    roller: 1.2,
    dumper: 1.0,
    worker_bus: 1.0,
    paver: 0.8,
    tamper: 0.8,
    concrete_mixer: 0.7,
    track_layer: 0.7,
    crane: 0.6,
    robo_paver: 1.0,
    robo_crane: 0.8,
    robo_assembler: 1.2,
  }),
  structure: Object.freeze({
    crane: 1.5,
    concrete_mixer: 1.4,
    track_layer: 1.2,
    pile_driver: 1.1,
    dumper: 1.1,
    tamper: 1.0,
    worker_bus: 1.0,
    paver: 0.9,
    excavator: 0.8,
    bulldozer: 0.7,
    roller: 0.7,
    robo_paver: 1.0,
    robo_crane: 1.5,
    robo_assembler: 1.3,
  }),
  finishing: Object.freeze({
    paver: 1.4,
    roller: 1.3,
    worker_bus: 1.3,
    tamper: 1.2,
    track_layer: 1.1,
    crane: 1.0,
    concrete_mixer: 1.0,
    dumper: 1.0,
    excavator: 0.6,
    bulldozer: 0.6,
    pile_driver: 0.5,
    robo_paver: 1.4,
    robo_crane: 1.1,
    robo_assembler: 1.4,
  }),
});

/**
 * Job profiles for each infrastructure category managed by ConstructionManager.
 * `crew` lists the vehicle types spawned onto the job site; `phases` lists ordered animation stages.
 */
export const CONSTRUCTION_JOB_PROFILES = {
  road:    { kind: 'road',    label: 'Road',       ticksPerTile: 24, crew: ['excavator', 'paver', 'roller'],    phases: ['grading', 'paving', 'rolling'] },
  rail:    { kind: 'rail',    label: 'Rail Line',  ticksPerTile: 30, crew: ['excavator', 'track_layer', 'tamper'], phases: ['grading', 'laying_rail', 'tamping'] },
  bridge:  { kind: 'bridge',  label: 'Bridge',     ticksPerTile: 44, crew: ['pile_driver', 'crane', 'roller'],  phases: ['piling', 'hoisting', 'decking'] },
  flyover: { kind: 'flyover', label: 'Flyover',    ticksPerTile: 48, crew: ['pile_driver', 'crane', 'paver'],   phases: ['piling', 'hoisting', 'paving'] },
  tunnel:  { kind: 'tunnel',  label: 'Tunnel',     ticksPerTile: 56, crew: ['excavator', 'crane', 'tamper'],    phases: ['excavating', 'boring', 'lining'] },
};

export const CONSTRUCTION_JOB_KINDS = Object.keys(CONSTRUCTION_JOB_PROFILES);
