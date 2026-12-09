/**
 * Live Water Life Overlay Layer (render-only; zero Math.random, zero state mutation).
 * Draws camera-culled, deterministic animated wavelets, weather-gated sun-glint sparkles
 * (modulated by `grade.keyAngleRad` and dimmed at night), gentle shoreline foam pulses,
 * continuous axis-aligned SE bridge water shadow quads with animated downstream pier-wake
 * V-ripples, and shimmering night waterfront city reflections.
 * Respects `reduceMotion` with static subtle glints, foam, and frozen shimmer.
 */
import { tileToScreen, HALF_W, HALF_H } from '../iso.js';
import { isReduceMotion } from '../vehicleFx.js';

const POWER_IDS = new Set([
  'power_plant',
  'coal_power_plant',
  'gas_power_plant',
  'nuclear_power_plant',
  'solar_plant',
  'wind_turbine',
  'hydro_plant',
  'geothermal_plant',
  'substation',
]);

const HEATING_IDS = new Set([
  'heating_plant',
  'district_heating_plant',
  'heat_exchanger',
]);

const HEAVY_IND_RE = /(steel|smelter|refinery|coal|iron|foundry|chemical|blast|kiln|furnace|metal|cement|brick|heating)/i;

function hashInt(a, b, c = 0) {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function resolveRange(range, map) {
  const maxW = Math.max(0, (Number(map?.width) || 1) - 1);
  const maxH = Math.max(0, (Number(map?.height) || 1) - 1);
  if (!range) return { x0: 0, x1: maxW, y0: 0, y1: maxH };
  const rx0 = range.x0 !== undefined ? range.x0 : range.minX;
  const rx1 = range.x1 !== undefined ? range.x1 : range.maxX;
  const ry0 = range.y0 !== undefined ? range.y0 : range.minY;
  const ry1 = range.y1 !== undefined ? range.y1 : range.maxY;
  return {
    x0: Math.max(0, Math.min(maxW, Math.floor(Number.isFinite(rx0) ? rx0 : 0))),
    x1: Math.max(0, Math.min(maxW, Math.ceil(Number.isFinite(rx1) ? rx1 : maxW))),
    y0: Math.max(0, Math.min(maxH, Math.floor(Number.isFinite(ry0) ? ry0 : 0))),
    y1: Math.max(0, Math.min(maxH, Math.ceil(Number.isFinite(ry1) ? ry1 : maxH))),
  };
}

function waterElevation(heights, map, tile, x, y) {
  if (!tile.river && !tile.canal && typeof tile.waterH === 'number' && tile.waterH > 0) {
    return tile.waterH;
  }
  if (heights) {
    if (typeof heights.centerH === 'function') {
      const h = heights.centerH(x, y);
      if (Number.isFinite(h)) return h;
    }
    if (typeof heights.tileH === 'function') {
      const h = heights.tileH(x, y);
      if (Number.isFinite(h)) return h;
    }
  }
  return Number.isFinite(Number(tile.height)) ? Number(tile.height) : 0;
}

/**
 * Classify a lit land building for night waterfront reflection colour:
 * - 'cyan'   (#6bc4d8) for lv === 5 high-rise houses or power plants/substations
 * - 'orange' (#e86c2c) for heavy industry or district heating plants
 * - 'amber'  (#f2b24c) for standard lit house, city, or light industry buildings
 * Returns null if the tile has no lit building.
 */
function buildingReflectionTone(tile) {
  if (!tile || tile.terrain === 'water' || tile.river || tile.canal) return null;
  const b = tile.building;
  if (!b) return null;
  if (b.type === 'house') {
    const lv = (b.level | 0) || 1;
    return lv === 5 ? 'cyan' : 'amber';
  }
  if (b.type === 'city') {
    const isComplete = b.stage === undefined || b.stage === 3 || b.stage === 'complete';
    if (!isComplete || b.category === 'park' || b.powerRatio === 0) return null;
    if (b.floors !== undefined && Number(b.floors) <= 0) return null;
    const bid = b.buildingId || b.specId || '';
    if (POWER_IDS.has(bid)) return 'cyan';
    if (HEATING_IDS.has(bid)) return 'orange';
    return 'amber';
  }
  if (b.type === 'industry') {
    const typeId = String(b.typeId || '');
    const style = String(b.style || '');
    const piece = String(b.piece || '');
    if (
      style === 'heavy' ||
      piece === 'blast' ||
      piece === 'chimney' ||
      HEAVY_IND_RE.test(typeId)
    ) {
      return 'orange';
    }
    return 'amber';
  }
  return null;
}

/**
 * Determine whether a bridge water tile runs along the tile X-axis (NW-SE screen)
 * or tile Y-axis (NE-SW screen).
 */
function bridgeAxisIsX(map, x, y, tile) {
  const W = map.width, H = map.height, tiles = map.tiles;
  const hasBridge = (nx, ny) => {
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
    return tiles[ny * W + nx]?.bridgeDeck !== undefined;
  };
  const bx = hasBridge(x - 1, y) || hasBridge(x + 1, y);
  const by = hasBridge(x, y - 1) || hasBridge(x, y + 1);
  if (bx && !by) return true;
  if (by && !bx) return false;
  const bits = Number(tile.road || tile.rail || 0);
  if ((bits & 10) && !(bits & 5)) return true;
  if ((bits & 5) && !(bits & 10)) return false;
  // Fall back to land abutment alignment
  const isLandAt = (nx, ny) => {
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
    const nt = tiles[ny * W + nx];
    return Boolean(nt && nt.terrain !== 'water' && !nt.river && !nt.canal);
  };
  if (isLandAt(x - 1, y) || isLandAt(x + 1, y)) return true;
  if (isLandAt(x, y - 1) || isLandAt(x, y + 1)) return false;
  return true;
}

/**
 * Draw camera-culled, deterministic live water wavelets, weather-gated sun-glint sparkles,
 * shoreline foam pulses, continuous SE bridge shadow quads + pier-wake V-ripples, and
 * shimmering night waterfront city reflections.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {any} heights
 * @param {{x0?:number,x1?:number,y0?:number,y1?:number,minX?:number,maxX?:number,minY?:number,maxY?:number}|null} range
 * @param {number} [tick=0]
 * @param {{keyAngleRad?:number,emissiveStrength?:number}|null} [grade=null]
 * @param {boolean} [reduceMotion=isReduceMotion()]
 * @param {string|{kind?:string}|null} [weatherKind='clear']
 * @returns {{waterTilesDrawn:number,sparklesDrawn:number,foamEdgesDrawn:number,crossSparklesDrawn:number,reflectionsDrawn:number,bridgeQuadsDrawn:number}}
 */
export function drawWaterLife(ctx, map, heights, range, tick = 0, grade = null, reduceMotion = isReduceMotion(), weatherKind = 'clear') {
  if (!ctx || !map || !Array.isArray(map.tiles) || !(map.width > 0) || !(map.height > 0)) {
    return {
      waterTilesDrawn: 0,
      sparklesDrawn: 0,
      foamEdgesDrawn: 0,
      crossSparklesDrawn: 0,
      reflectionsDrawn: 0,
      bridgeQuadsDrawn: 0,
    };
  }

  const W = map.width;
  const H = map.height;
  const tiles = map.tiles;
  const bounds = resolveRange(range, map);
  const safeTick = Number.isFinite(Number(tick)) ? Number(tick) : 0;
  const rm = Boolean(reduceMotion);
  const wKind = typeof weatherKind === 'string'
    ? weatherKind
    : (weatherKind && typeof weatherKind.kind === 'string' ? weatherKind.kind : 'clear');
  const suppressCrossGlints = wKind === 'cloudy'
    || wKind === 'rain'
    || wKind === 'snow'
    || wKind === 'fog'
    || wKind === 'blizzard'
    || wKind === 'heavy_blizzard';

  const emissive = grade && grade.emissiveStrength !== undefined ? clamp01(grade.emissiveStrength) : 0;
  const dayFactor = Math.max(0.08, 1 - emissive * 0.9);
  const keyAngle = grade && Number.isFinite(Number(grade.keyAngleRad)) ? Number(grade.keyAngleRad) : 1.0;
  const sunShiftX = Math.cos(keyAngle) * 4.5;
  const sunShiftY = Math.sin(keyAngle) * 2.2;

  const isLand = (nx, ny) => {
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
    const nt = tiles[ny * W + nx];
    return Boolean(nt && nt.terrain !== 'water' && !nt.river && !nt.canal);
  };

  /**
   * Scan 1-3 tiles screen-upward from a shoreline water tile (x, y) for lit house, city, or
   * industry buildings. In iso projection, (-1,-1) is directly screen-upward, and (-1,0)/(0,-1)
   * are immediate upper-shoreline flanks.
   */
  const findUpwardLitBuilding = (x, y) => {
    const candidates = [
      [x, y - 1, 1],
      [x - 1, y, 1],
      [x - 1, y - 1, 1],
      [x - 2, y - 1, 2],
      [x - 1, y - 2, 2],
      [x - 2, y - 2, 2],
      [x - 3, y - 2, 3],
      [x - 2, y - 3, 3],
      [x - 3, y - 3, 3],
    ];
    for (let i = 0; i < candidates.length; i++) {
      const nx = candidates[i][0];
      const ny = candidates[i][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const tone = buildingReflectionTone(tiles[ny * W + nx]);
      if (tone) return { tone, dist: candidates[i][2] };
    }
    return null;
  };

  let waterTilesDrawn = 0;
  let sparklesDrawn = 0;
  let foamEdgesDrawn = 0;
  let crossSparklesDrawn = 0;
  let reflectionsDrawn = 0;
  let bridgeQuadsDrawn = 0;

  const waveletPts = [];
  const sparklePts = [];
  const crossSparklePts = [];
  const foamSegments = [];
  const washSegments = [];
  const shallowRimSegments = [];
  /** @type {Array<{pts:number[], umbra:number[]}>} */
  const bridgeShadowQuads = [];
  /** @type {number[]} */
  const pierWakeSegments = [];
  /** @type {Array<{x0:number,y:number,x1:number,tone:string,alpha:number,lw:number}>} */
  const reflectionRibbons = [];

  for (let y = bounds.y0; y <= bounds.y1; y++) {
    const row = y * W;
    for (let x = bounds.x0; x <= bounds.x1; x++) {
      const tile = tiles[row + x];
      if (!tile || (tile.terrain !== 'water' && !tile.river && !tile.canal)) continue;

      waterTilesDrawn++;
      const elev = waterElevation(heights, map, tile, x, y);
      const p = tileToScreen(x, y, elev);
      const h = hashInt(x, y, 19);

      // Compute flow unit vector (used by river wavelets & bridge pier wakes)
      const isFlowWater = Boolean(tile.river || tile.canal);
      let flowUx = 0.85;
      let flowUy = 0.45;
      if (isFlowWater) {
        const flowBits = Number(tile.riverDir || tile.flowDir || tile.dir || tile.river || tile.canal || 0);
        const fdx = ((flowBits & 2) ? 1 : 0) - ((flowBits & 8) ? 1 : 0);
        const fdy = ((flowBits & 4) ? 1 : 0) - ((flowBits & 1) ? 1 : 0);
        const sxFlow = (fdx !== 0 || fdy !== 0) ? (fdx - fdy) * HALF_W : 0.7 * HALF_W;
        const syFlow = (fdx !== 0 || fdy !== 0) ? (fdx + fdy) * HALF_H : 0.7 * HALF_H;
        const flen = Math.hypot(sxFlow, syFlow) || 1;
        flowUx = sxFlow / flen;
        flowUy = syFlow / flen;
      }

      // Continuous axis-aligned SE bridge water shadow quad + animated downstream pier-wake V-ripples
      if (tile.bridgeDeck !== undefined) {
        const alongX = bridgeAxisIsX(map, x, y, tile);
        // Unit axis vectors in screen space for full tile span
        const ax = alongX ? HALF_W : -HALF_W;
        const ay = HALF_H;
        const tx = alongX ? -HALF_W : HALF_W;
        const ty = HALF_H;
        // SE cast shadow offset from NW key-light
        const offX = 5.5;
        const offY = 4.2;
        const lenK = 0.52;  // 2 * 0.52 = 1.04 tile span so adjacent spans join seamlessly
        const widK = 0.28;  // half-width across deck
        const cx = p.x + offX;
        const cy = p.y + offY;
        bridgeShadowQuads.push({
          pts: [
            cx - ax * lenK - tx * widK, cy - ay * lenK - ty * widK,
            cx + ax * lenK - tx * widK, cy + ay * lenK - ty * widK,
            cx + ax * lenK + tx * widK, cy + ay * lenK + ty * widK,
            cx - ax * lenK + tx * widK, cy - ay * lenK + ty * widK,
          ],
          umbra: [
            p.x - ax * 0.16 - tx * 0.20, p.y - ay * 0.16 - ty * 0.20,
            p.x + ax * 0.16 - tx * 0.20, p.y + ay * 0.16 - ty * 0.20,
            p.x + ax * 0.16 + tx * 0.20, p.y + ay * 0.16 + ty * 0.20,
            p.x - ax * 0.16 + tx * 0.20, p.y - ay * 0.16 + ty * 0.20,
          ],
        });
        bridgeQuadsDrawn++;

        // Animated downstream pier-wake V-ripples trailing from pier foot
        const nx = -flowUy;
        const ny = flowUx;
        for (let wIdx = 0; wIdx < 2; wIdx++) {
          const phase = rm ? (0.3 + wIdx * 0.45) : (((safeTick * 0.055 + (h % 19) * 0.07 + wIdx * 0.5) % 1 + 1) % 1);
          const dist = 2.5 + phase * 9.5;
          const spread = 2.6 + phase * 5.2;
          const tail = 3.8 + phase * 4.5;
          const apexX = p.x + flowUx * dist;
          const apexY = p.y + flowUy * dist;
          const lx = apexX + flowUx * tail + nx * spread;
          const ly = apexY + flowUy * tail + ny * spread;
          const rx = apexX + flowUx * tail - nx * spread;
          const ry = apexY + flowUy * tail - ny * spread;
          pierWakeSegments.push(lx, ly, apexX, apexY, apexX, apexY, rx, ry);
        }
      }

      // 1. Animated wavelets (flow-directed on rivers/canals, gentle horizontal ripple on open water)
      if (isFlowWater) {
        const flowShift = rm ? 0 : (((safeTick * 0.35 + (h % 16)) % 10) - 5);
        const wx = p.x + ((h % 13) - 6) + flowUx * flowShift;
        const wy = p.y + (((h >>> 5) % 9) - 4) + flowUy * flowShift;
        const wLen = 5 + (h % 4);
        waveletPts.push(wx - flowUx * wLen * 0.5, wy - flowUy * wLen * 0.5, wx + flowUx * wLen * 0.5, wy + flowUy * wLen * 0.5);
      } else {
        const phase = rm ? (h % 628) * 0.01 : safeTick * 0.09 + (h % 628) * 0.01;
        const driftX = rm ? 0 : Math.sin(phase) * 2.4;
        const wx = p.x + ((h % 19) - 9) + driftX;
        const wy = p.y + (((h >>> 5) % 11) - 5);
        const wLen = 5 + (h % 5);
        waveletPts.push(wx - wLen * 0.5, wy, wx + wLen * 0.5, wy);
      }

      // 2. Sun/moon-glint sparkles (modulated by keyAngleRad; '+' cross glints suppressed in overcast/precip/fog)
      if ((h & 3) === 0 || (rm && (h & 7) === 0)) {
        const tilePhase = (h % 314) * 0.02;
        const angleAlign = 0.65 + 0.35 * Math.cos(keyAngle - tilePhase);
        const pulse = rm ? 0.55 * angleAlign : (0.5 + 0.5 * Math.sin(safeTick * 0.14 + tilePhase)) * angleAlign;
        if (pulse > 0.28) {
          const sx = p.x + (((h >>> 8) % 17) - 8) + sunShiftX * 0.6;
          const sy = p.y + (((h >>> 12) % 9) - 4) + sunShiftY * 0.6;
          const r = rm ? 1.15 : (1.0 + pulse * 0.95);
          sparklePts.push(sx, sy, r);
          if (!rm && !suppressCrossGlints && r >= 1.65) {
            crossSparklePts.push(sx, sy, r * 2.1);
            crossSparklesDrawn++;
          }
          sparklesDrawn++;
        }
      }

      // 3. Shallow-water inner rim & 2-phase shoreline surf (crest + receding wash)
      const n = isLand(x, y - 1);
      const e = isLand(x + 1, y);
      const s = isLand(x, y + 1);
      const w = isLand(x - 1, y);
      if (n || e || s || w) {
        const cy = p.y;
        const ptAt = (px, py, k) => [p.x + (px - p.x) * k, cy + (py - cy) * k];

        const rimK = 0.85;
        const rN = ptAt(p.x, cy - HALF_H, rimK);
        const rE = ptAt(p.x + HALF_W, cy, rimK);
        const rS = ptAt(p.x, cy + HALF_H, rimK);
        const rW = ptAt(p.x - HALF_W, cy, rimK);
        if (n) shallowRimSegments.push(rN[0], rN[1], rE[0], rE[1]);
        if (e) shallowRimSegments.push(rE[0], rE[1], rS[0], rS[1]);
        if (s) shallowRimSegments.push(rS[0], rS[1], rW[0], rW[1]);
        if (w) shallowRimSegments.push(rW[0], rW[1], rN[0], rN[1]);

        const foamPulse = rm ? 0.92 : (0.91 + 0.03 * Math.sin(safeTick * 0.08 + (h & 15)));
        const N = ptAt(p.x, cy - HALF_H, foamPulse);
        const E = ptAt(p.x + HALF_W, cy, foamPulse);
        const S = ptAt(p.x, cy + HALF_H, foamPulse);
        const Wp = ptAt(p.x - HALF_W, cy, foamPulse);
        if (n) { foamSegments.push(N[0], N[1], E[0], E[1]); foamEdgesDrawn++; }
        if (e) { foamSegments.push(E[0], E[1], S[0], S[1]); foamEdgesDrawn++; }
        if (s) { foamSegments.push(S[0], S[1], Wp[0], Wp[1]); foamEdgesDrawn++; }
        if (w) { foamSegments.push(Wp[0], Wp[1], N[0], N[1]); foamEdgesDrawn++; }

        const washPulse = rm ? 0.84 : (0.83 + 0.035 * Math.sin(safeTick * 0.08 - 1.4 + (h & 15)));
        const wN = ptAt(p.x, cy - HALF_H, washPulse);
        const wE = ptAt(p.x + HALF_W, cy, washPulse);
        const wS = ptAt(p.x, cy + HALF_H, washPulse);
        const wW = ptAt(p.x - HALF_W, cy, washPulse);
        if (n) washSegments.push(wN[0], wN[1], wE[0], wE[1]);
        if (e) washSegments.push(wE[0], wE[1], wS[0], wS[1]);
        if (s) washSegments.push(wS[0], wS[1], wW[0], wW[1]);
        if (w) washSegments.push(wW[0], wW[1], wN[0], wN[1]);

        // 4. Shimmering night waterfront city reflections (scan 1-3 tiles screen-upward)
        if (emissive > 0.35) {
          const hit = findUpwardLitBuilding(x, y);
          if (hit) {
            const ribbonCount = 3 + (h % 3); // 3..5 ribbons per reflected tile
            const distDecay = 1 / (1 + (hit.dist - 1) * 0.35);
            for (let k = 0; k < ribbonCount; k++) {
              const vDecay = 1 - (k / ribbonCount) * 0.62;
              const alpha = +Math.min(0.30, 0.29 * emissive * vDecay * distDecay).toFixed(3);
              if (alpha <= 0.01) continue;
              const shimmer = rm ? 0 : Math.sin(safeTick * 0.12 + (h & 63) * 0.17 + k * 1.45) * 2.5;
              const cx = p.x + (((h >>> (3 + k * 2)) % 9) - 4) + shimmer;
              const ry = p.y - 5.2 + k * 2.6;
              const halfSpan = Math.max(2.6, 7.2 - k * 0.8 + ((h >>> (k * 3)) % 3));
              const gap = 1.2 + (k % 2) * 0.6;
              const lw = Math.max(0.85, 1.35 - k * 0.1);
              // Ripple-broken horizontal reflection ribbon (2 broken segments around a small ripple gap)
              reflectionRibbons.push({ x0: cx - halfSpan, x1: cx - gap * 0.5, y: ry, tone: hit.tone, alpha, lw });
              reflectionRibbons.push({ x0: cx + gap * 0.5, x1: cx + halfSpan, y: ry, tone: hit.tone, alpha, lw });
            }
            reflectionsDrawn++;
          }
        }
      }
    }
  }

  if (waterTilesDrawn === 0) {
    return {
      waterTilesDrawn: 0,
      sparklesDrawn: 0,
      foamEdgesDrawn: 0,
      crossSparklesDrawn: 0,
      reflectionsDrawn: 0,
      bridgeQuadsDrawn: 0,
    };
  }

  ctx.save();
  try {
    const hasMoveTo = typeof ctx.moveTo === 'function';
    const hasClosePath = typeof ctx.closePath === 'function';

    if (bridgeShadowQuads.length > 0) {
      // Continuous axis-aligned SE bridge water shadow quads
      ctx.fillStyle = 'rgba(16, 26, 40, 0.28)';
      ctx.beginPath();
      for (let i = 0; i < bridgeShadowQuads.length; i++) {
        const q = bridgeShadowQuads[i].pts;
        ctx.moveTo(q[0], q[1]);
        ctx.lineTo(q[2], q[3]);
        ctx.lineTo(q[4], q[5]);
        ctx.lineTo(q[6], q[7]);
        if (hasClosePath) ctx.closePath();
      }
      ctx.fill();

      // Compact pier-foot umbra grounding shadow
      ctx.fillStyle = 'rgba(10, 24, 48, 0.22)';
      ctx.beginPath();
      for (let i = 0; i < bridgeShadowQuads.length; i++) {
        const u = bridgeShadowQuads[i].umbra;
        ctx.moveTo(u[0], u[1]);
        ctx.lineTo(u[2], u[3]);
        ctx.lineTo(u[4], u[5]);
        ctx.lineTo(u[6], u[7]);
        if (hasClosePath) ctx.closePath();
      }
      ctx.fill();
    }

    if (pierWakeSegments.length > 0) {
      const wakeAlpha = +(0.24 * dayFactor + 0.08).toFixed(3);
      ctx.strokeStyle = `rgba(216, 240, 252, ${wakeAlpha})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      for (let i = 0; i < pierWakeSegments.length; i += 4) {
        ctx.moveTo(pierWakeSegments[i], pierWakeSegments[i + 1]);
        ctx.lineTo(pierWakeSegments[i + 2], pierWakeSegments[i + 3]);
      }
      ctx.stroke();
    }

    if (shallowRimSegments.length > 0) {
      ctx.strokeStyle = `rgba(94, 210, 224, ${+(0.16 * dayFactor).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < shallowRimSegments.length; i += 4) {
        ctx.moveTo(shallowRimSegments[i], shallowRimSegments[i + 1]);
        ctx.lineTo(shallowRimSegments[i + 2], shallowRimSegments[i + 3]);
      }
      ctx.stroke();
    }

    if (waveletPts.length > 0) {
      const waveletAlpha = +(0.24 * dayFactor + 0.06).toFixed(3);
      ctx.strokeStyle = `rgba(188, 228, 248, ${waveletAlpha})`;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      for (let i = 0; i < waveletPts.length; i += 4) {
        ctx.moveTo(waveletPts[i], waveletPts[i + 1]);
        ctx.lineTo(waveletPts[i + 2], waveletPts[i + 3]);
      }
      ctx.stroke();

      if (emissive > 0.35) {
        ctx.strokeStyle = `rgba(176, 212, 250, ${+(0.22 * emissive).toFixed(3)})`;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        for (let i = 0; i < waveletPts.length; i += 8) {
          ctx.moveTo(waveletPts[i], waveletPts[i + 1]);
          ctx.lineTo(waveletPts[i + 2], waveletPts[i + 3]);
        }
        ctx.stroke();
      }
    }

    if (reflectionRibbons.length > 0) {
      const rgbFor = (tone) => (
        tone === 'cyan' ? '107, 196, 216'
          : tone === 'orange' ? '232, 108, 44'
            : '242, 178, 76'
      );
      for (let i = 0; i < reflectionRibbons.length; i++) {
        const rb = reflectionRibbons[i];
        ctx.strokeStyle = `rgba(${rgbFor(rb.tone)}, ${rb.alpha})`;
        ctx.lineWidth = rb.lw;
        ctx.beginPath();
        ctx.moveTo(rb.x0, rb.y);
        ctx.lineTo(rb.x1, rb.y);
        ctx.stroke();
      }
    }

    if (washSegments.length > 0) {
      const washWave = rm ? 1 : (0.78 + 0.22 * Math.sin(safeTick * 0.08 - 1.4));
      const washAlpha = +((0.16 + 0.08 * dayFactor) * washWave).toFixed(3);
      ctx.strokeStyle = `rgba(196, 232, 250, ${washAlpha})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < washSegments.length; i += 4) {
        ctx.moveTo(washSegments[i], washSegments[i + 1]);
        ctx.lineTo(washSegments[i + 2], washSegments[i + 3]);
      }
      ctx.stroke();
    }

    if (foamSegments.length > 0) {
      const foamWave = rm ? 1 : (0.82 + 0.18 * Math.sin(safeTick * 0.08));
      const foamAlpha = +((0.28 + 0.14 * dayFactor) * foamWave).toFixed(3);
      ctx.strokeStyle = `rgba(232, 246, 255, ${foamAlpha})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < foamSegments.length; i += 4) {
        ctx.moveTo(foamSegments[i], foamSegments[i + 1]);
        ctx.lineTo(foamSegments[i + 2], foamSegments[i + 3]);
      }
      ctx.stroke();
    }

    if (sparklePts.length > 0) {
      const glintAlpha = +(0.62 * dayFactor * (rm ? 0.6 : 1)).toFixed(3);
      ctx.fillStyle = `rgba(254, 246, 212, ${glintAlpha})`;
      ctx.beginPath();
      for (let i = 0; i < sparklePts.length; i += 3) {
        const sx = sparklePts[i], sy = sparklePts[i + 1], r = sparklePts[i + 2];
        if (hasMoveTo) ctx.moveTo(sx + r, sy);
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
      }
      ctx.fill();

      // Subtle cool-silver moonlight glints at night
      if (emissive > 0.35) {
        const moonAlpha = +(0.28 * emissive * (rm ? 0.6 : 1)).toFixed(3);
        ctx.fillStyle = `rgba(210, 228, 252, ${moonAlpha})`;
        ctx.beginPath();
        for (let i = 0; i < sparklePts.length; i += 6) {
          const sx = sparklePts[i], sy = sparklePts[i + 1], r = sparklePts[i + 2] * 0.9;
          if (hasMoveTo) ctx.moveTo(sx + r, sy);
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // Crisp 4-point cross glints for brightest sparkles (suppressed in cloudy/rain/snow/fog)
      if (crossSparklePts.length > 0) {
        const crossAlpha = +(Math.min(0.85, (emissive > 0.35 ? 0.35 * emissive : 0.75 * dayFactor))).toFixed(3);
        ctx.strokeStyle = emissive > 0.35 ? `rgba(220, 236, 255, ${crossAlpha})` : `rgba(255, 250, 228, ${crossAlpha})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        for (let i = 0; i < crossSparklePts.length; i += 3) {
          const sx = crossSparklePts[i], sy = crossSparklePts[i + 1], cr = crossSparklePts[i + 2];
          ctx.moveTo(sx - cr, sy);
          ctx.lineTo(sx + cr, sy);
          ctx.moveTo(sx, sy - cr);
          ctx.lineTo(sx, sy + cr);
        }
        ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }

  return {
    waterTilesDrawn,
    sparklesDrawn,
    foamEdgesDrawn,
    crossSparklesDrawn,
    reflectionsDrawn,
    bridgeQuadsDrawn,
  };
}
