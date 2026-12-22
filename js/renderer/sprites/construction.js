/**
 * Procedural isometric sprites and multi-frame job animations for construction vehicles.
 * Supports: paver (paving), roller (rolling), crane (hoisting girders), pile_driver (piling),
 * track_layer (laying_rail), tamper (tamping ballast), excavator (excavating),
 * plus CO dispatch vehicles: dumper, concrete_mixer, bulldozer, worker_bus,
 * and Age VI robotic construction units.
 * Pure canvas drawing — never mutates simulation state.
 */
import * as constructionVehicleCatalog from '../../config/city/constructionVehicles.js';
import { RAIL_CONSTRUCTION_VEHICLES } from '../../config/city/railConstructionBuildings.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { getLastEmissiveStrength } from '../effects/colorGradePass.js';
import { getVehicleSprite, drawVehicleSprite } from '../transport/vehicleSprites.js';
import { angleFromDir } from '../canvasArt/isoAngle.js';

/** Safe fallback specs for Track 18-1 CO dispatch vehicles when catalog lookup is unavailable. */
const FALLBACK_CO_DISPATCH_VEHICLES = {
  dumper:         { id: 'dumper',         name: 'Dump Truck',     anim: 'hauling',   body: '#eab308', accent: '#334155', speed: 0.08 },
  concrete_mixer: { id: 'concrete_mixer', name: 'Concrete Mixer', anim: 'mixing',    body: '#f8fafc', accent: '#f97316', speed: 0.07 },
  bulldozer:      { id: 'bulldozer',      name: 'Bulldozer',      anim: 'dozing',    body: '#f59e0b', accent: '#1e293b', speed: 0.05 },
  worker_bus:     { id: 'worker_bus',     name: 'Worker Shuttle', anim: 'commuting', body: '#2563eb', accent: '#f8fafc', speed: 0.10 },
};

/**
 * Resolve a vehicle spec across CONSTRUCTION_VEHICLES, optional CO_DISPATCH_VEHICLES,
 * and ROBOTIC_CONSTRUCTION_VEHICLES without mutating any catalog.
 * @param {string} vehicleType
 */
export function resolveVehicleSpec(vehicleType) {
  const base = constructionVehicleCatalog.CONSTRUCTION_VEHICLES || {};
  const coDispatch = constructionVehicleCatalog.CO_DISPATCH_VEHICLES || null;
  const robotic = constructionVehicleCatalog.ROBOTIC_CONSTRUCTION_VEHICLES || {};
  return (
    base[vehicleType] ||
    (RAIL_CONSTRUCTION_VEHICLES && RAIL_CONSTRUCTION_VEHICLES[vehicleType]) ||
    (coDispatch && coDispatch[vehicleType]) ||
    FALLBACK_CO_DISPATCH_VEHICLES[vehicleType] ||
    robotic[vehicleType] ||
    base.excavator ||
    { id: 'excavator', body: '#d97706', accent: '#334155' }
  );
}

/**
 * Pure kinematic pose for a construction worker's current animation frame (testable without DOM).
 * @param {{vehicleType:string, animFrame?:number, progress?:number, paused?:boolean}} w
 * @returns {{boomAngle:number, hammerDrop:number, hoistDrop:number, bucketCurl:number, drumPhase:number, beaconOn:boolean, sparkOn:boolean}}
 */
export function constructionSpritePose(w) {
  const frozen = Boolean((w && w.paused) || isReduceMotion());
  const rawFrame = w && typeof w.animFrame === 'number'
    ? w.animFrame
    : (w && typeof w.progress === 'number' ? Math.floor(w.progress * 60) : 0);
  const f = frozen ? 0 : rawFrame;
  const t = f * 0.14;
  return {
    boomAngle: Math.sin(t) * 0.35,
    hammerDrop: Math.abs(Math.sin(t * 2.1)),
    hoistDrop: 0.5 + 0.5 * Math.sin(t * 1.1),
    bucketCurl: 0.5 + 0.5 * Math.sin(t * 1.6),
    drumPhase: (f % 6) / 6,
    beaconOn: !frozen && ((Math.floor(f / 8) % 2) === 0),
    sparkOn: !frozen && ((f % 10) < 3),
  };
}

/** Draw a flashing amber safety beacon on the cab roof. */
function drawBeacon(ctx, x, y, on) {
  ctx.fillStyle = on ? '#fef08a' : '#92400e';
  ctx.beginPath();
  ctx.arc(x, y, on ? 2.4 : 1.6, 0, Math.PI * 2);
  ctx.fill();
  if (on) {
    ctx.strokeStyle = 'rgba(250,204,21,0.6)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Draw a compact isometric vehicle chassis box. */
function drawChassis(ctx, px, py, body, accent, flip) {
  ctx.save();
  ctx.translate(px, py);
  if (flip) ctx.scale(-1, 1);
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(0, 3, 10, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Treads / wheels + caterpillar tread link/roller dots
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-8, -1, 16, 4);
  ctx.fillStyle = '#64748b';
  for (let rx = -6; rx <= 6; rx += 4) {
    ctx.beginPath();
    ctx.arc(rx, 1, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
  // Main body
  ctx.fillStyle = body;
  ctx.fillRect(-7, -7, 14, 7);
  // Front grille & headlight accent
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(6.0, -4.5, 1.1, 3.0);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(6.2, -3.9, 1.0, 1.4);
  // Cab window + bevelled cab roof
  ctx.fillStyle = accent;
  ctx.fillRect(1, -11, 5, 5);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(1.5, -12, 4, 1.1);
  ctx.fillStyle = '#bae6fd';
  ctx.fillRect(2, -10, 3, 3);
  ctx.restore();
}

/**
 * Draw one animated construction vehicle sprite at screen position (px, py).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} px
 * @param {number} py
 * @param {{vehicleType:string, dir?:number, animFrame?:number, progress?:number, loadedQty?:number, qty?:number, paused?:boolean}} w
 */
export function drawConstructionVehicle(ctx, px, py, w) {
  if (!ctx || !w) return;
  // A4c: SPRITE static 8-dir sprite (vehicles/<vehicleType>) when baked; heading from the segment's cardinal dir bit
  // (construction has no continuous heading; no slope gate here). Falls through to the procedural chassis otherwise.
  const spriteCons = getVehicleSprite('vehicles', w.vehicleType, angleFromDir(w.dir));
  if (spriteCons) { drawVehicleSprite(ctx, spriteCons, px, py); return; }
  const spec = resolveVehicleSpec(w.vehicleType);
  const pose = constructionSpritePose(w);
  const flip = w.dir === 8 || w.dir === 1;
  const sign = flip ? -1 : 1;

  if (spec.id === 'worker_bus') {
    ctx.save();
    ctx.translate(px, py);
    if (flip) ctx.scale(-1, 1);
    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(0, 3, 11.5, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wheels
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-6, 1.5, 2.2, 0, Math.PI * 2);
    ctx.arc(6, 1.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(-6, 1.5, 0.9, 0, Math.PI * 2);
    ctx.arc(6, 1.5, 0.9, 0, Math.PI * 2);
    ctx.fill();
    // Lower blue shuttle body
    ctx.fillStyle = spec.body || '#2563eb';
    ctx.fillRect(-10, -5, 20, 6);
    // Upper white roof & window band
    ctx.fillStyle = spec.accent || '#f8fafc';
    ctx.fillRect(-10, -10.5, 19.5, 5.5);
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-10, -10.5, 20, 11.5);
    // Side crew windows + front windshield
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(-8.5, -9.2, 3.2, 3);
    ctx.fillRect(-4.2, -9.2, 3.2, 3);
    ctx.fillRect(0.1, -9.2, 3.2, 3);
    ctx.fillRect(4.8, -9.2, 4.2, 3.4);
    // Headlight
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(9.2, -3.5, 1.4, 2);
    ctx.restore();
    void sign;
    return;
  }

  const isRailCar = spec.id === 'tracklayer_edk' || spec.id === 'catenary_car';
  if (!isRailCar) {
    drawChassis(ctx, px, py, spec.body, spec.accent, flip);
  }

  ctx.save();
  ctx.translate(px, py);
  if (flip) ctx.scale(-1, 1);

  const drawId = spec.id === 'robo_paver'
    ? 'paver'
    : (spec.id === 'robo_crane' ? 'crane' : spec.id);

  switch (drawId) {
    case 'dumper': {
      // Heavy-duty yellow tipper bed behind cab
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#a16207';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-10.5, -10.5);
      ctx.lineTo(1.5, -10.5);
      ctx.lineTo(0.5, -2.5);
      ctx.lineTo(-9.5, -2.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Reinforcement ribs on tipper side
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-6.5, -10.2); ctx.lineTo(-6.2, -2.8);
      ctx.moveTo(-3.0, -10.2); ctx.lineTo(-2.8, -2.8);
      ctx.stroke();
      // Loaded aggregate heap when carrying cargo
      if ((w.loadedQty || w.qty || 0) > 0) {
        ctx.fillStyle = '#78716c';
        ctx.beginPath();
        ctx.moveTo(-9.5, -10.5);
        ctx.quadraticCurveTo(-4.5, -14.2, 0.5, -10.5);
        ctx.closePath();
        ctx.fill();
      }
      // Heavy rear & front tires
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-6, 1.8, 2.3, 0, Math.PI * 2);
      ctx.arc(5, 1.8, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(-6, 1.8, 0.9, 0, Math.PI * 2);
      ctx.arc(5, 1.8, 0.9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'concrete_mixer': {
      // Tilted white/orange rotating mixer drum
      ctx.save();
      ctx.translate(-4.5, -8.5);
      ctx.rotate(-0.22);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.2, 4.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Rotating orange spiral stripes clipped to the drum
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 5.8, 3.7, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 2.1;
      const shift = pose.drumPhase * 4.8;
      for (let ox = -8 + shift; ox <= 8; ox += 4.8) {
        ctx.beginPath();
        ctx.moveTo(ox - 2, -5);
        ctx.lineTo(ox + 2.5, 5);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
      // Rear discharge chute
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-10, -7.5);
      ctx.lineTo(-13, -4);
      ctx.stroke();
      break;
    }
    case 'bulldozer': {
      // Heavy caterpillar tracks with steel rollers
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-9.5, -1.5, 17, 4.8);
      ctx.fillStyle = '#64748b';
      for (let rx = -7.5; rx <= 5.5; rx += 3.2) {
        ctx.beginPath();
        ctx.arc(rx, 0.9, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      // Exhaust stack
      ctx.fillStyle = '#334155';
      ctx.fillRect(-2, -13, 1.6, 6);
      // Push arm + curved amber front blade
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(4, -2);
      ctx.lineTo(9.5, -1.5);
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8.5, -8.5);
      ctx.quadraticCurveTo(12.2, -3.5, 11.2, 2.5);
      ctx.lineTo(8.8, 2.5);
      ctx.quadraticCurveTo(9.5, -3.5, 7.2, -8.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Steel cutting edge
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(10.8, 2.5);
      ctx.lineTo(12.2, 2.5);
      ctx.stroke();
      break;
    }
    case 'paver': {
      // Front asphalt hopper with dark hot-mix fill
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(6.5, -6.5);
      ctx.lineTo(12.5, -5.5);
      ctx.lineTo(11.5, -1.0);
      ctx.lineTo(6.5, -1.0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(7.5, -5.8, 3.8, 1.8);
      // Operator canopy posts + ROPS roof
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-2, -7); ctx.lineTo(-2, -13);
      ctx.moveTo(4, -7); ctx.lineTo(4, -13);
      ctx.stroke();
      ctx.fillStyle = '#eab308';
      ctx.fillRect(-3.2, -14.2, 8.4, 1.6);
      // Exhaust stack
      ctx.fillStyle = '#334155';
      ctx.fillRect(4.5, -12.5, 1.5, 5.5);
      // Heated screed plate & glowing hot asphalt mat behind paver
      ctx.fillStyle = pose.beaconOn ? 'rgba(249,115,22,0.78)' : 'rgba(194,65,12,0.65)';
      ctx.fillRect(-13.5, 0, 6.5, 3.0);
      ctx.fillStyle = '#475569';
      ctx.fillRect(-11.0, -4.5, 4.5, 4.5);
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(-11.0, -1.2, 4.5, 1.5);
      break;
    }
    case 'roller': {
      // Heavy front steel drum with cylindrical highlight & rolling tread
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(8, 0, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(8, 0, 3.1, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      const a = pose.drumPhase * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(8 + Math.cos(a) * 3.8, Math.sin(a) * 3.8);
      ctx.stroke();
      break;
    }
    case 'crane': {
      // Lattice jib boom swinging + lattice web cross-bracing + hoisted steel I-beam girder
      const bx = 4 + Math.cos(-0.9 + pose.boomAngle) * 18;
      const by = -9 + Math.sin(-0.9 + pose.boomAngle) * 18;
      const dx = bx - 2, dy = by + 9;
      const bl = Math.hypot(dx, dy) || 1;
      const nx = -dy / bl * 1.1, ny = dx / bl * 1.1;
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(2 - nx, -9 - ny); ctx.lineTo(bx - nx, by - ny);
      ctx.moveTo(2 + nx, -9 + ny); ctx.lineTo(bx + nx, by + ny);
      ctx.stroke();
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const t0 = i / 4, t1 = (i + 1) / 4;
        ctx.moveTo(2 + dx * t0 - nx, -9 + dy * t0 - ny);
        ctx.lineTo(2 + dx * t1 + nx, -9 + dy * t1 + ny);
        ctx.moveTo(2 + dx * t0 + nx, -9 + dy * t0 + ny);
        ctx.lineTo(2 + dx * t1 - nx, -9 + dy * t1 - ny);
      }
      ctx.stroke();
      const drop = 5 + pose.hoistDrop * 8;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx, by + drop);
      ctx.stroke();
      // Steel girder
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(bx - 5, by + drop, 10, 2.5);
      break;
    }
    case 'pile_driver': {
      // Tall vertical pile mast + reciprocating red hammer
      ctx.fillStyle = '#64748b';
      ctx.fillRect(5, -24, 3, 24);
      const hy = -21 + pose.hammerDrop * 14;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(3.5, hy, 6, 5);
      if (pose.hammerDrop > 0.85 && !w.paused) {
        ctx.strokeStyle = 'rgba(226,232,240,0.75)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(6.5, 2, 6, 2.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'tracklayer_edk': {
      // EDK-300 Rail Tracklayer Crane: blue #2563eb crane car + cantilevered yellow #facc15 truss boom + suspended rail/sleeper panel
      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(0, 3.2, 13, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      // Rail flatcar underframe + strictly static rail bogies (NO rotating wheels or spokes)
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-11.5, -1.5, 23, 3.2);
      ctx.fillStyle = '#334155';
      ctx.fillRect(-10, 0.8, 6.5, 2.6);
      ctx.fillRect(3.5, 0.8, 6.5, 2.6);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-8.8, 1.4, 1.8, 1.4);
      ctx.fillRect(-5.6, 1.4, 1.8, 1.4);
      ctx.fillRect(4.8, 1.4, 1.8, 1.4);
      ctx.fillRect(8.0, 1.4, 1.8, 1.4);
      // Blue #2563eb crane car body & rear ballast counterweight
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(-10.5, -8.5, 19, 7.2);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(-11, -7.5, 4.5, 5.5);
      // Operator cab + sky-blue glass window
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(2, -12, 6, 4.5);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(3.2, -11, 3.8, 2.8);
      // Cantilevered yellow #facc15 truss boom extending forward
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(-4, -9.5);
      ctx.lineTo(18, -14.5);
      ctx.moveTo(-2, -7.5);
      ctx.lineTo(16.5, -11.8);
      ctx.stroke();
      // Truss web struts + apex tie-back cable
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, -8.2); ctx.lineTo(4, -11.4);
      ctx.moveTo(6, -9.6); ctx.lineTo(10, -12.8);
      ctx.moveTo(12, -11.0); ctx.lineTo(16, -14.0);
      ctx.stroke();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-6, -9.5);
      ctx.lineTo(18, -14.5);
      ctx.stroke();
      // Hoist cables + suspended rail/sleeper panel
      const panelY = -8.5 + pose.hoistDrop * 6.5;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(11, -12.6); ctx.lineTo(11, panelY);
      ctx.moveTo(17, -14.2); ctx.lineTo(17, panelY);
      ctx.stroke();
      // Suspended sleeper ties + twin steel rails
      ctx.fillStyle = '#78350f';
      ctx.fillRect(9.5, panelY, 9, 2.2);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(9, panelY + 0.5); ctx.lineTo(19, panelY + 0.5);
      ctx.moveTo(9, panelY + 1.8); ctx.lineTo(19, panelY + 1.8);
      ctx.stroke();
      break;
    }
    case 'catenary_car': {
      // Catenary Wiring Tower Car: yellow #eab308 / slate #1e293b tower car + scissor-lift platform + wire reel drum + raised test pantograph
      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(0, 3.2, 12.5, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Dark slate #1e293b rail underframe + strictly static rail bogies (NO rotating wheels or spokes)
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-11, -1.5, 22, 3.2);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-9.5, 0.8, 6, 2.6);
      ctx.fillRect(3.5, 0.8, 6, 2.6);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-8.4, 1.4, 1.6, 1.4);
      ctx.fillRect(-5.6, 1.4, 1.6, 1.4);
      ctx.fillRect(4.6, 1.4, 1.6, 1.4);
      ctx.fillRect(7.4, 1.4, 1.6, 1.4);
      // Yellow #eab308 tower car body & slate #1e293b cab stripe
      ctx.fillStyle = '#eab308';
      ctx.fillRect(-10, -7.5, 20, 6.2);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-10, -4.5, 20, 1.6);
      // Forward driving cab + glass windshield
      ctx.fillStyle = '#eab308';
      ctx.fillRect(3, -11.5, 6.5, 4.5);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(5.2, -10.5, 3.6, 2.6);
      // Copper wire reel drum mounted on rear deck
      ctx.fillStyle = '#334155';
      ctx.fillRect(-9.2, -10.5, 1.4, 3.5);
      ctx.fillRect(-5.2, -10.5, 1.4, 3.5);
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(-6.5, -10.2, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(-6.5, -10.2, 1.3, 0, Math.PI * 2);
      ctx.stroke();
      // Scissor-lift work platform (center deck)
      const liftY = -14.5 - pose.hoistDrop * 3.0;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-3, -7.5); ctx.lineTo(2, liftY + 2);
      ctx.moveTo(2, -7.5); ctx.lineTo(-3, liftY + 2);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-4.5, liftY, 8, 2.2);
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 1.0;
      ctx.strokeRect(-4.5, liftY - 2.6, 8, 2.6);
      // Raised test pantograph on cab roof
      const pBaseY = -11.5;
      const pTopY = -20.5;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(6, pBaseY);
      ctx.lineTo(3.5, (pBaseY + pTopY) * 0.5);
      ctx.lineTo(6.5, pTopY);
      ctx.moveTo(6, pBaseY);
      ctx.lineTo(8.5, (pBaseY + pTopY) * 0.5);
      ctx.lineTo(6.5, pTopY);
      ctx.stroke();
      // Pantograph carbon collector bow
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(3.2, pTopY);
      ctx.lineTo(9.8, pTopY);
      ctx.stroke();
      break;
    }
    case 'track_layer': {
      // Overhead rail gantry lowering sleepers ahead of the train
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-4, -10);
      ctx.lineTo(14, -12);
      ctx.stroke();
      const tieY = -8 + pose.hoistDrop * 7;
      ctx.fillStyle = '#78350f';
      ctx.fillRect(10, tieY, 6, 2);
      break;
    }
    case 'tamper': {
      // Vibrating ballast tamping tines + sparks
      const vib = pose.sparkOn ? 1.5 : 0;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-2, -1); ctx.lineTo(-2, 3 + vib);
      ctx.moveTo(2, -1); ctx.lineTo(2, 3 + vib);
      ctx.stroke();
      if (pose.sparkOn) {
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(-3, 2, 2, 2);
        ctx.fillRect(2, 1, 2, 2);
      }
      break;
    }
    case 'excavator':
    default: {
      // Articulating boom + hydraulic ram rods + curling bucket
      const midX = 7 + pose.bucketCurl * 3;
      const midY = -14 + pose.bucketCurl * 2;
      const tipX = midX + 5;
      const tipY = midY + 7 + pose.bucketCurl * 4;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(4, -5);
      ctx.lineTo((3 + midX) * 0.55, ( -8 + midY) * 0.55 + 1.2);
      ctx.stroke();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo((3 + midX) * 0.55, (-8 + midY) * 0.55 + 1.2);
      ctx.lineTo(midX - 0.5, midY + 1.5);
      ctx.moveTo(midX + 0.5, midY - 1.2);
      ctx.lineTo((midX + tipX) * 0.52, (midY + tipY) * 0.5 - 1.0);
      ctx.stroke();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(3, -8);
      ctx.lineTo(midX, midY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.fillRect(tipX - 2, tipY - 1, 5, 4);
      break;
    }
  }

  const emissive = getLastEmissiveStrength();
  if (emissive !== null && emissive > 0.35) {
    ctx.fillStyle = 'rgba(254, 240, 138, 0.24)';
    ctx.beginPath();
    ctx.moveTo(7, -3.5);
    ctx.lineTo(22, -7.5);
    ctx.lineTo(22, 1.5);
    ctx.closePath();
    ctx.fill();
  }

  drawBeacon(ctx, 3, -12.5, pose.beaconOn);
  ctx.restore();
  void sign;
}
