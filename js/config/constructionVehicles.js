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
