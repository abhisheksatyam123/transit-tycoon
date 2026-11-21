/**
 * Procedural isometric sprites and multi-frame job animations for construction vehicles.
 * Supports: paver (paving), roller (rolling), crane (hoisting girders), pile_driver (piling),
 * track_layer (laying_rail), tamper (tamping ballast), excavator (excavating).
 * Pure canvas drawing — never mutates simulation state.
 */
import { CONSTRUCTION_VEHICLES } from '../../config/constructionVehicles.js';

/**
 * Pure kinematic pose for a construction worker's current animation frame (testable without DOM).
 * @param {{vehicleType:string, animFrame:number, paused?:boolean}} w
 * @returns {{boomAngle:number, hammerDrop:number, hoistDrop:number, bucketCurl:number, drumPhase:number, beaconOn:boolean, sparkOn:boolean}}
 */
export function constructionSpritePose(w) {
  const f = w && !w.paused ? (w.animFrame || 0) : 0;
  const t = f * 0.14;
  return {
    boomAngle: Math.sin(t) * 0.35,
    hammerDrop: Math.abs(Math.sin(t * 2.1)),
    hoistDrop: 0.5 + 0.5 * Math.sin(t * 1.1),
    bucketCurl: 0.5 + 0.5 * Math.sin(t * 1.6),
    drumPhase: (f % 6) / 6,
    beaconOn: !w.paused && ((Math.floor(f / 8) % 2) === 0),
    sparkOn: !w.paused && ((f % 10) < 3),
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
  // Treads / wheels
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-8, -1, 16, 4);
  // Main body
  ctx.fillStyle = body;
  ctx.fillRect(-7, -7, 14, 7);
  // Cab window
  ctx.fillStyle = accent;
  ctx.fillRect(1, -11, 5, 5);
  ctx.fillStyle = '#bae6fd';
  ctx.fillRect(2, -10, 3, 3);
  ctx.restore();
}

/**
 * Draw one animated construction vehicle sprite at screen position (px, py).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} px
 * @param {number} py
 * @param {{vehicleType:string, dir:number, animFrame:number, paused?:boolean}} w
 */
export function drawConstructionVehicle(ctx, px, py, w) {
  const spec = CONSTRUCTION_VEHICLES[w.vehicleType] || CONSTRUCTION_VEHICLES.excavator;
  const pose = constructionSpritePose(w);
  const flip = w.dir === 8 || w.dir === 1;
  const sign = flip ? -1 : 1;

  drawChassis(ctx, px, py, spec.body, spec.accent, flip);

  ctx.save();
  ctx.translate(px, py);
  if (flip) ctx.scale(-1, 1);

  switch (spec.id) {
    case 'paver': {
      // Glowing hot asphalt screed behind paver
      ctx.fillStyle = pose.beaconOn ? 'rgba(249,115,22,0.7)' : 'rgba(120,53,15,0.6)';
      ctx.fillRect(-13, 0, 6, 3);
      ctx.fillStyle = '#475569';
      ctx.fillRect(-10, -4, 4, 4);
      break;
    }
    case 'roller': {
      // Heavy front steel drum with rolling tread highlight
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(8, 0, 4.2, 0, Math.PI * 2);
      ctx.fill();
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
      // Lattice jib boom swinging + hoisted steel I-beam girder
      const bx = 4 + Math.cos(-0.9 + pose.boomAngle) * 18;
      const by = -9 + Math.sin(-0.9 + pose.boomAngle) * 18;
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(2, -9);
      ctx.lineTo(bx, by);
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
      // Articulating boom + curling bucket
      const midX = 7 + pose.bucketCurl * 3;
      const midY = -14 + pose.bucketCurl * 2;
      const tipX = midX + 5;
      const tipY = midY + 7 + pose.bucketCurl * 4;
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

  drawBeacon(ctx, 3, -12.5, pose.beaconOn);
  ctx.restore();
  void sign;
}
