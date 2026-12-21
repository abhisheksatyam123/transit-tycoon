/**
 * Level-of-Detail (LOD) unit sprite dispatcher for high-unit-count Civ+RTS views.
 *
 * At normal/close zoom (`zoom >= 0.55`), delegates to full procedural limb,
 * wheel, turret, oar, sail, and particle animations in `./civSprites.js`.
 *
 * At strategic zoomed-out distances (`zoom < 0.55`), renders an ultra-fast
 * strategic diamond/chevron silhouette with faction color, selection highlight,
 * and unsupplied warning indicator (~10x faster for 500-2,000+ units).
 */

import { drawCivUnit } from './civSprites.js';

export const CIV_UNIT_LOD_THRESHOLD = 0.55;

const AIR_TYPES = new Set([
  'fighter_jet',
  'stealth_bomber',
  'autonomous_drone',
  'attack_helicopter',
]);
const NAVAL_TYPES = new Set([
  'galley',
  'frigate',
  'battleship',
  'fire_ship',
  'cannon_galleon',
  'transport_ship',
  'aircraft_carrier',
]);
const SIEGE_TYPES = new Set([
  'battering_ram',
  'trebuchet',
  'mangonel',
  'bombard_cannon',
]);
const SUPPORT_TYPES = new Set([
  'monk', 'trade_cart', 'general', 'supply_wagon',
  'bullock_cart', 'iron_smith', 'merchant_truck', 'scholar',
]);
const STEALTH_TYPES = new Set(['spy', 'commando']);
const HEAVY_TYPES = new Set([
  'battle_tank',
  'armored_car',
  'artillery',
  'field_cannon',
  'war_chariot',
  'singularity_mech',
  'war_elephant',
  'aa_gun',
]);
const MOUNTED_TYPES = new Set([
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
  'hussar',
  'paladin',
  'camel_rider',
  'camel_archer',
  'war_elephant',
]);
const FIREARMS_TYPES = new Set([
  'hand_cannoneer',
  'musketeer',
  'musketman',
  'rifleman',
  'sniper',
  'machine_gunner',
  'rail_sniper',
  'grenadier',
  'anti_tank_squad',
  'flamethrower',
]);
const SNIPER_TYPES = new Set(['sniper', 'rail_sniper']);

function drawFivePointStar(ctx, cx, cy, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(angle) * rad;
    const py = cy + Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Draw a civilization unit using automatic zoom-based Level-of-Detail (LOD).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Screen X coordinate
 * @param {number} sy - Screen Y coordinate
 * @param {number} zoom - Camera zoom scale
 * @param {object} unit - Unit state (`typeId`, `action`, `selected`, `supplied`, `animTick`)
 * @param {string} factionColor - Primary faction color
 * @param {number} [tick=0] - Global animation tick
 * @param {number} [lodThreshold=CIV_UNIT_LOD_THRESHOLD] - Zoom threshold below which strategic LOD is used
 * @param {number} [eraIndex] - Optional faction era index forwarded to `drawCivUnit`
 */
/**
 * Pose-time quantization step for distant/dense units (audit cheat #4).
 * 1 = full-rate animation (close-up, selected, generals/chieftains, dead).
 * Lower zoom relative to the (density-raised) threshold -> coarser steps:
 * the same final sprite is drawn, but frame/phase advance in 2- or 4-tick
 * buckets, so distant units reuse cached sprite frames instead of
 * recomputing a fresh continuous phase every frame. No vector substitutes.
 */
export function civUnitLodStep(zoom, lodThreshold = CIV_UNIT_LOD_THRESHOLD, unit = null) {
  if (!unit || unit.selected || unit.action === 'dead') return 1;
  const typeId = unit.typeId;
  if (typeId === 'general' || typeId === 'chieftain') return 1;
  const z = Number(zoom), th = Number(lodThreshold);
  if (!(z > 0) || !(th > 0) || z >= th) return 1;
  const ratio = z / th;
  return ratio < 0.6 ? 4 : 2;
}

/** Quantize an animation clock (ticks or seconds-derived) down to a step bucket. */
export function quantizeAnimClock(v, step) {
  const n = Number(v);
  if (!Number.isFinite(n) || !(step > 1)) return n;
  return Math.floor(n / step) * step;
}

export function drawCivUnitLod(ctx, sx, sy, zoom, unit, factionColor, tick = 0, lodThreshold = CIV_UNIT_LOD_THRESHOLD, eraIndex = undefined) {
  if (!ctx || !unit || !(zoom > 0)) return;

  // Sprite-only policy (T3a): distant/dense LOD always keeps the unit's real final sprite
  // (SPRITE sheet or offline PNG atlas). The old strategic vector diamond/chevron icons are gone.
  // Distant/dense units only throttle *when* their sprite frame advances (see civUnitLodStep).
  const lodStep = civUnitLodStep(zoom, lodThreshold, unit);
  drawCivUnit(ctx, sx, sy, zoom, unit, factionColor, tick, { eraIndex: Number.isFinite(eraIndex) ? eraIndex : undefined, lodStep });
  return;

  // Skip fully faded dead units in strategic LOD mode
  if (unit.action === 'dead' && (unit.animTick ?? 0) > 55) return;

  const typeId = unit.typeId || 'villager';
  const fill = factionColor || '#3b82f6';
  const isAir = AIR_TYPES.has(typeId);
  const isNaval = NAVAL_TYPES.has(typeId);
  const isCarrier = typeId === 'aircraft_carrier';
  const isHeli = typeId === 'attack_helicopter';
  const isSiege = SIEGE_TYPES.has(typeId);
  const isSupport = SUPPORT_TYPES.has(typeId);
  const isStealth = STEALTH_TYPES.has(typeId);
  const isHeavy = HEAVY_TYPES.has(typeId);
  const isMounted = MOUNTED_TYPES.has(typeId);
  const isFirearms = FIREARMS_TYPES.has(typeId);
  const isSniper = SNIPER_TYPES.has(typeId);
  const isGeneral = typeId === 'general';
  const isSupplyWagon = typeId === 'supply_wagon';
  const isFlamethrower = typeId === 'flamethrower';
  const isAaGun = typeId === 'aa_gun';

  // Clamp strategic icon radius so distant units stay crisp and readable
  const baseRadius = isCarrier
    ? 11.4
    : isHeavy || isNaval || isSiege
      ? 9.2
      : isAir
        ? 8.5
        : isGeneral || isSupplyWagon
          ? 7.8
          : isMounted
            ? 7.6
            : 6.4;
  const r = Math.max(2.4, baseRadius * zoom);
  const cy = isAir ? sy - r * 1.4 : sy - r * 0.45;

  // Selection ring highlight (emerald/gold)
  if (unit.selected) {
    ctx.beginPath();
    ctx.arc(sx, cy, r + 2.2, 0, Math.PI * 2);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  ctx.beginPath();
  if (isHeli) {
    // Sleek helicopter fuselage diamond (rotor cross drawn on top)
    ctx.moveTo(sx, cy - r * 0.85);
    ctx.lineTo(sx + r * 0.72, cy + r * 0.2);
    ctx.lineTo(sx, cy + r * 0.95);
    ctx.lineTo(sx - r * 0.72, cy + r * 0.2);
  } else if (isAir) {
    // Upward strategic delta chevron for aircraft & drones
    ctx.moveTo(sx, cy - r * 1.15);
    ctx.lineTo(sx + r * 1.1, cy + r * 0.85);
    ctx.lineTo(sx, cy + r * 0.35);
    ctx.lineTo(sx - r * 1.1, cy + r * 0.85);
  } else if (isCarrier) {
    // Large elongated angled aircraft carrier flight deck silhouette
    ctx.moveTo(sx - r * 1.5, cy - r * 0.42);
    ctx.lineTo(sx + r * 1.35, cy - r * 0.56);
    ctx.lineTo(sx + r * 1.5, cy + r * 0.42);
    ctx.lineTo(sx - r * 1.35, cy + r * 0.56);
  } else if (isNaval) {
    // Elongated strategic hull diamond for warships & transport vessels
    ctx.moveTo(sx - r * 1.35, cy);
    ctx.lineTo(sx, cy - r * 0.72);
    ctx.lineTo(sx + r * 1.35, cy);
    ctx.lineTo(sx, cy + r * 0.72);
  } else if (isSiege || isAaGun) {
    // Heavy chamfered square silhouette for siege engines & AA guns
    const hr = r * 0.9;
    ctx.moveTo(sx - hr, cy - hr);
    ctx.lineTo(sx + hr, cy - hr);
    ctx.lineTo(sx + hr, cy + hr);
    ctx.lineTo(sx - hr, cy + hr);
  } else if (isSupport) {
    // Crisp circular tactical badge for Generals, Supply Wagons, Monks & Trade Carts
    ctx.arc(sx, cy, r * 0.95, 0, Math.PI * 2);
  } else if (isStealth) {
    // Sleek stealth arrowhead diamond for Spies & Commandos
    ctx.moveTo(sx, cy - r * 1.12);
    ctx.lineTo(sx + r * 0.92, cy + r * 0.15);
    ctx.lineTo(sx, cy + r * 0.85);
    ctx.lineTo(sx - r * 0.92, cy + r * 0.15);
  } else if (isMounted) {
    // Wide tactical diamond silhouette for mounted/cavalry & hover cavalry
    ctx.moveTo(sx, cy - r * 0.92);
    ctx.lineTo(sx + r * 1.22, cy);
    ctx.lineTo(sx, cy + r * 0.92);
    ctx.lineTo(sx - r * 1.22, cy);
  } else if (isFirearms) {
    // Sharp upward tactical triangle for firearms, gunners & flamethrowers
    ctx.moveTo(sx, cy - r * 1.12);
    ctx.lineTo(sx + r * 1.02, cy + r * 0.82);
    ctx.lineTo(sx - r * 1.02, cy + r * 0.82);
  } else {
    // Crisp strategic diamond for infantry, archers, citizens, and heavy armor
    ctx.moveTo(sx, cy - r);
    ctx.lineTo(sx + r, cy);
    ctx.lineTo(sx, cy + r);
    ctx.lineTo(sx - r, cy);
  }
  ctx.closePath();

  ctx.fillStyle = isStealth ? '#1e293b' : fill;
  ctx.fill();
  ctx.strokeStyle = unit.selected
    ? '#facc15'
    : isGeneral
      ? '#facc15'
      : isStealth
        ? fill
        : 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = unit.selected || isGeneral || isStealth ? 1.15 : 0.85;
  ctx.stroke();

  // Attack Helicopter spinning/X rotor cross
  if (isHeli && r >= 2.4) {
    const rr = r * 1.18;
    const rot = ((tick || 0) * 0.35) % (Math.PI * 0.5);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    ctx.beginPath();
    ctx.moveTo(sx - rr * c, cy - rr * s);
    ctx.lineTo(sx + rr * c, cy + rr * s);
    ctx.moveTo(sx + rr * s, cy - rr * c);
    ctx.lineTo(sx - rr * s, cy + rr * c);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.lineWidth = 1.05;
    ctx.stroke();
  }

  // Aircraft Carrier flight-deck runway centerline & island tower dot
  if (isCarrier && r >= 2.8) {
    ctx.beginPath();
    ctx.moveTo(sx - r * 1.15, cy);
    ctx.lineTo(sx + r * 1.15, cy);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.lineWidth = 0.95;
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(sx + r * 0.25, cy - r * 0.46, Math.max(1.5, r * 0.35), Math.max(1.2, r * 0.28));
  }

  // Inner tactical icon detail for siege engines, AA guns, and support units
  if (isSiege && r >= 2.8) {
    ctx.beginPath();
    ctx.moveTo(sx - r * 0.5, cy);
    ctx.lineTo(sx + r * 0.5, cy);
    ctx.moveTo(sx, cy - r * 0.5);
    ctx.lineTo(sx, cy + r * 0.5);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  } else if (isAaGun && r >= 2.6) {
    // Dual upward anti-air chevron ticks
    ctx.beginPath();
    ctx.moveTo(sx - r * 0.48, cy + r * 0.35);
    ctx.lineTo(sx, cy - r * 0.22);
    ctx.lineTo(sx + r * 0.48, cy + r * 0.35);
    ctx.moveTo(sx - r * 0.36, cy - r * 0.08);
    ctx.lineTo(sx, cy - r * 0.52);
    ctx.lineTo(sx + r * 0.36, cy - r * 0.08);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 0.95;
    ctx.stroke();
  } else if (isGeneral && r >= 2.4) {
    // Crisp 5-point gold star badge for Generals
    drawFivePointStar(ctx, sx, cy, r * 0.68, r * 0.3);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 0.55;
    ctx.stroke();
  } else if (isSupplyWagon && r >= 2.4) {
    // Crisp green logistics cross for Supply Wagons
    const arm = r * 0.56;
    ctx.beginPath();
    ctx.moveTo(sx - arm, cy);
    ctx.lineTo(sx + arm, cy);
    ctx.moveTo(sx, cy - arm);
    ctx.lineTo(sx, cy + arm);
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = Math.max(1.3, r * 0.34);
    ctx.stroke();
  } else if (isSupport && r >= 2.6) {
    ctx.beginPath();
    if (typeId === 'monk') {
      ctx.moveTo(sx, cy - r * 0.52);
      ctx.lineTo(sx, cy + r * 0.52);
      ctx.moveTo(sx - r * 0.42, cy - r * 0.1);
      ctx.lineTo(sx + r * 0.42, cy - r * 0.1);
    } else {
      ctx.arc(sx, cy, r * 0.38, 0, Math.PI * 2);
    }
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 0.95;
    ctx.stroke();
  }

  // Stealth inner glint for Spies (eye dot) & Commandos (dagger slash)
  if (isStealth && r >= 2.4) {
    if (typeId === 'spy') {
      ctx.beginPath();
      ctx.arc(sx, cy - r * 0.05, Math.max(1.0, r * 0.32), 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(sx - r * 0.38, cy + r * 0.35);
      ctx.lineTo(sx + r * 0.38, cy - r * 0.42);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.05;
      ctx.stroke();
    }
  }

  // Flame core badge for Flamethrower units
  if (isFlamethrower && r >= 2.4) {
    ctx.beginPath();
    ctx.arc(sx, cy + r * 0.15, Math.max(1.2, r * 0.38), 0, Math.PI * 2);
    ctx.fillStyle = '#fb923c';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, cy + r * 0.15, Math.max(0.65, r * 0.18), 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();
  }

  // Inner tactical chevron for mounted units
  if (isMounted && r >= 2.8) {
    ctx.beginPath();
    ctx.moveTo(sx - r * 0.55, cy + r * 0.18);
    ctx.lineTo(sx, cy - r * 0.36);
    ctx.lineTo(sx + r * 0.55, cy + r * 0.18);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // Crisp crosshair reticle ticks for sniper / rail_sniper units
  if (isSniper && r >= 2.6) {
    const cr = r * 1.32;
    ctx.beginPath();
    ctx.moveTo(sx - cr, cy);
    ctx.lineTo(sx - r * 0.55, cy);
    ctx.moveTo(sx + r * 0.55, cy);
    ctx.lineTo(sx + cr, cy);
    ctx.moveTo(sx, cy - cr);
    ctx.lineTo(sx, cy - r * 0.55);
    ctx.moveTo(sx, cy + r * 0.55);
    ctx.lineTo(sx, cy + cr);
    ctx.strokeStyle = unit.selected ? '#facc15' : 'rgba(248, 250, 252, 0.9)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  // Tiny amber warning dot above unsupplied military units
  if (unit.supplied === false && typeId !== 'villager' && typeId !== 'citizen' && unit.action !== 'dead') {
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(sx, cy - r - 2.2, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
}
