/**
 * What stands on water: the shadow and pier wake of a bridge deck (painted into the cached ground chunks)
 * and the shimmering reflections of lit buildings at night (GPU sprites, gpu2d/worldSprites.js).
 * Render-only and deterministic. Water itself (waves, glints, foam) is drawn by the terrain shader.
 */
import { HALF_W, HALF_H } from '../core/iso.js';

const POWER_IDS = new Set(['power_plant', 'coal_power_plant', 'gas_power_plant', 'nuclear_power_plant', 'solar_plant',
  'wind_turbine', 'hydro_plant', 'geothermal_plant', 'substation']);
const HEATING_IDS = new Set(['heating_plant', 'district_heating_plant', 'heat_exchanger']);
const HEAVY_IND_RE = /(steel|smelter|refinery|coal|iron|foundry|chemical|blast|kiln|furnace|metal|cement|brick|heating)/i;
const TONES = { cyan: '107, 196, 216', orange: '232, 108, 44', amber: '242, 178, 76' };

/** True for sea, river and canal tiles. */
export function isWaterTile(t) {
  return !!t && (t.terrain === 'water' || !!t.river || !!t.canal);
}

/** True when the bridge over a water tile runs along the tile X axis (NW-SE on screen). */
function bridgeAxisIsX(map, x, y, tile) {
  const { width: W, height: H, tiles } = map;
  const deck = (nx, ny) => nx >= 0 && ny >= 0 && nx < W && ny < H && tiles[ny * W + nx].bridgeDeck !== undefined;
  const bx = deck(x - 1, y) || deck(x + 1, y);
  const by = deck(x, y - 1) || deck(x, y + 1);
  if (bx !== by) return bx;
  const bits = Number(tile.road || tile.rail || 0);
  if ((bits & 10) && !(bits & 5)) return true;
  if ((bits & 5) && !(bits & 10)) return false;
  return true;
}

/**
 * South-east shadow and downstream pier wake of a bridge deck over water.
 * @param {CanvasRenderingContext2D} ctx world-space context
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} sx water tile centre
 * @param {number} sy
 */
export function drawBridgeWaterShadow(ctx, map, x, y, sx, sy) {
  const tile = map.tiles[y * map.width + x];
  if (tile.bridgeDeck === undefined || !isWaterTile(tile)) return;
  const alongX = bridgeAxisIsX(map, x, y, tile);
  const ax = alongX ? HALF_W : -HALF_W, ay = HALF_H, tx = alongX ? -HALF_W : HALF_W, ty = HALF_H;
  const quad = (cx, cy, l, w) => {
    ctx.beginPath();
    ctx.moveTo(cx - ax * l - tx * w, cy - ay * l - ty * w);
    ctx.lineTo(cx + ax * l - tx * w, cy + ay * l - ty * w);
    ctx.lineTo(cx + ax * l + tx * w, cy + ay * l + ty * w);
    ctx.lineTo(cx - ax * l + tx * w, cy - ay * l + ty * w);
    ctx.closePath();
    ctx.fill();
  };
  ctx.save();
  ctx.fillStyle = 'rgba(16, 26, 40, 0.28)';
  quad(sx + 5.5, sy + 4.2, 0.52, 0.28); // 2 * 0.52 spans: neighbouring shadows join
  ctx.fillStyle = 'rgba(10, 24, 48, 0.22)';
  quad(sx, sy, 0.16, 0.2);
  // two V ripples behind the pier foot, along the flow
  const bits = Number(tile.riverDir || tile.flowDir || 0);
  const fdx = ((bits & 2) ? 1 : 0) - ((bits & 8) ? 1 : 0), fdy = ((bits & 4) ? 1 : 0) - ((bits & 1) ? 1 : 0);
  let ux = fdx || fdy ? (fdx - fdy) * HALF_W : 0.85, uy = fdx || fdy ? (fdx + fdy) * HALF_H : 0.45;
  const len = Math.hypot(ux, uy) || 1;
  ux /= len; uy /= len;
  ctx.strokeStyle = 'rgba(216, 240, 252, 0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const phase of [0.3, 0.75]) {
    const dist = 2.5 + phase * 9.5, spread = 2.6 + phase * 5.2, tail = 3.8 + phase * 4.5;
    const px = sx + ux * dist, py = sy + uy * dist;
    ctx.moveTo(px + ux * tail - uy * spread, py + uy * tail + ux * spread);
    ctx.lineTo(px, py);
    ctx.lineTo(px + ux * tail + uy * spread, py + uy * tail - ux * spread);
  }
  ctx.stroke();
  ctx.restore();
}

function reflectionTone(tile) {
  const b = tile && tile.building;
  if (!b || isWaterTile(tile)) return null;
  if (b.type === 'house') return ((b.level | 0) || 1) === 5 ? 'cyan' : 'amber';
  if (b.type === 'city') {
    const complete = b.stage === undefined || b.stage === 3 || b.stage === 'complete';
    if (!complete || b.category === 'park' || b.powerRatio === 0) return null;
    if (b.floors !== undefined && Number(b.floors) <= 0) return null;
    const id = b.buildingId || b.specId || '';
    return POWER_IDS.has(id) ? 'cyan' : HEATING_IDS.has(id) ? 'orange' : 'amber';
  }
  if (b.type === 'industry') {
    return b.style === 'heavy' || b.piece === 'blast' || b.piece === 'chimney' || HEAVY_IND_RE.test(String(b.typeId || '')) ? 'orange' : 'amber';
  }
  return null;
}

/**
 * The lit building a water tile mirrors: up to three tiles straight up the screen.
 * @returns {{tone:'cyan'|'orange'|'amber', dist:number}|null}
 */
export function waterReflection(map, x, y) {
  const { width: W, height: H, tiles } = map;
  if (!isWaterTile(tiles[y * W + x]) || tiles[y * W + x].bridgeDeck !== undefined) return null;
  for (const [dx, dy, dist] of [[0, 1, 1], [1, 0, 1], [1, 1, 1], [2, 1, 2], [1, 2, 2], [2, 2, 2], [3, 2, 3], [2, 3, 3], [3, 3, 3]]) {
    const nx = x - dx, ny = y - dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const tone = reflectionTone(tiles[ny * W + nx]);
    if (tone) return { tone, dist };
  }
  return null;
}

/** Broken horizontal light ribbons of one reflection, around (0, 0) = water tile centre, at full strength. */
export function drawReflectionRibbons(ctx, tone, dist, count) {
  const decay = 1 / (1 + (dist - 1) * 0.35);
  ctx.save();
  for (let k = 0; k < count; k++) {
    const y = -5.2 + k * 2.6, half = Math.max(2.6, 7.2 - k * 0.8 + (k % 3)), gap = 1.2 + (k % 2) * 0.6;
    const cx = ((k * 5) % 7) - 3;
    ctx.strokeStyle = 'rgba(' + TONES[tone] + ', ' + (0.29 * (1 - (k / count) * 0.62) * decay).toFixed(3) + ')';
    ctx.lineWidth = Math.max(0.85, 1.35 - k * 0.1);
    ctx.beginPath();
    ctx.moveTo(cx - half, y);
    ctx.lineTo(cx - gap * 0.5, y);
    ctx.moveTo(cx + gap * 0.5, y);
    ctx.lineTo(cx + half, y);
    ctx.stroke();
  }
  ctx.restore();
}
