/**
 * Atmosphere Overlay Renderer (render-only; never mutates simulation state).
 * Renders world-space night window lights & vehicle headlights, screen-space dawn/dusk/night
 * ambient tinting, and deterministic animated weather particles (rain, snow, fog, winter blizzard).
 * No imports from js/ui/.
 */
import { tileToScreen, HALF_W, HALF_H } from '../core/iso.js';
import { getTimeOfDay, getWeatherState } from '../../simulation/world/atmosphere.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { getCityBuildingIndex } from '../city/cityBuildings.js';
import { industryStyle, industryPiece } from '../sprites/industries.js';
import { getSeason } from '../canvasArt/infrastructure/groundArt.js';

/** Deterministic integer hash for window lit patterns and weather particle positions. */
function hashInt(a, b, c = 0) {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0);
}

/** Resolve boolean overlay toggle from viewport or game.overlay (defaults to true). */
function isEnabled(viewport, game, key) {
  if (viewport && typeof viewport[key] === 'boolean') return viewport[key];
  if (game && game.overlay && typeof game.overlay[key] === 'boolean') return game.overlay[key];
  return true;
}

/** Resolve tile height safely from Heights helper or tile.height fallback. */
function heightAt(heights, map, x, y) {
  const ix = Math.max(0, Math.min(map.width - 1, x | 0));
  const iy = Math.max(0, Math.min(map.height - 1, y | 0));
  if (heights) {
    if (typeof heights.centerH === 'function') return heights.centerH(ix, iy);
    if (typeof heights.tileH === 'function') return heights.tileH(ix, iy);
  }
  return map.tiles[iy * map.width + ix]?.height || 0;
}

const ATM_HEATING_IDS = new Set(['heating_plant', 'district_heating_plant', 'heat_exchanger']);
const ATM_POWER_IDS = new Set([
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

/** Draw category-aware glowing window dots for visible completed powered city buildings & house tiles (batched per color bucket). */
export function drawNightBuildingLights(ctx, map, heights, range, darkness, state = null, opts = null) {
  const W = map.width;
  const H = map.height;
  const x0 = Math.max(0, range.x0 | 0);
  const y0 = Math.max(0, range.y0 | 0);
  const x1 = Math.min(W - 1, range.x1 | 0);
  const y1 = Math.min(H - 1, range.y1 | 0);
  const skipCityLights = Boolean(opts && opts.skipCityLights);

  const glowStrength = Math.min(1, (darkness - 0.25) / 0.6);
  const coreAlpha = +(0.55 + glowStrength * 0.40).toFixed(3);
  const haloAlpha = +(0.18 + glowStrength * 0.22).toFixed(3);

  const buckets = {
    house: { haloFill: `rgba(255, 196, 78, ${haloAlpha})`, coreFill: `rgba(255, 228, 132, ${coreAlpha})`, haloR: 3.2, coreR: 1.4, pts: [] },
    city: { haloFill: `rgba(255, 196, 78, ${haloAlpha})`, coreFill: `rgba(255, 228, 132, ${coreAlpha})`, haloR: 2.8, coreR: 1.2, pts: [] },
    furnace: { haloFill: `rgba(249, 115, 22, ${haloAlpha})`, coreFill: `rgba(253, 186, 116, ${coreAlpha})`, haloR: 2.8, coreR: 1.2, pts: [] },
    electric: { haloFill: `rgba(56, 189, 248, ${haloAlpha})`, coreFill: `rgba(186, 230, 253, ${coreAlpha})`, haloR: 2.8, coreR: 1.2, pts: [] },
    amber: { haloFill: `rgba(245, 158, 11, ${haloAlpha})`, coreFill: `rgba(253, 224, 71, ${coreAlpha})`, haloR: 2.8, coreR: 1.2, pts: [] },
  };

  const powerByB = state && state.powerGrid && state.powerGrid.byBuilding ? state.powerGrid.byBuilding : null;
  const { byId: cityRecById, byCoord: cityRecByCoord } = skipCityLights ? { byId: null, byCoord: null } : getCityBuildingIndex(state);
  const indById = new Map();
  if (state && Array.isArray(state.industries)) {
    for (let idx = 0; idx < state.industries.length; idx++) {
      const ind = state.industries[idx];
      if (ind && ind.id != null) indById.set(ind.id, ind);
    }
  }

  const HOUSE_ROWS = [0, 1, 2, 4, 6, 8];
  const HOUSE_COLS = [0, 2, 3, 3, 4, 4];
  const HOUSE_HALF_U = [0, 0.29, 0.34, 0.38, 0.40, 0.40];
  const HOUSE_HALF_V = [0, 0.27, 0.30, 0.34, 0.36, 0.36];
  const storefrontSpills = [];

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[row + x];
      const b = tile && tile.building;
      if (!b) continue;

      if (b.type === 'house') {
        const elev = heightAt(heights, map, x, y);
        const p = tileToScreen(x, y, elev);
        const lv = Math.max(1, Math.min(5, (b.level | 0) || 1));
        const v = Math.abs(b.variant != null ? (b.variant | 0) : ((x * 7 + y * 13) & 15)) % 16;
        const rows = HOUSE_ROWS[lv];
        const cols = HOUSE_COLS[lv];
        const su = HOUSE_HALF_U[lv];
        const sv = HOUSE_HALF_V[lv];
        const baseZ = lv >= 3 ? 12.2 : 7.0;
        const rowStep = lv >= 3 ? 7.8 : 6.4;
        const upperSplit = Math.floor(rows * 0.5);

        for (let r = 0; r < rows; r++) {
          const wz = baseZ + r * rowStep;
          const targetPts = (lv === 5 && r >= upperSplit) ? buckets.electric.pts : buckets.house.pts;
          // Left SW isometric facade (v = +sv, u sweeps -su..+su)
          for (let c = 0; c < cols; c++) {
            if ((hashInt(x * 13 + r * 3, y * 17 + c * 5, 11 + r) % 20) >= 11) continue; // ~55% occupancy
            const u = -su + (2 * su) * (0.16 + 0.68 * ((c + 0.5) / cols));
            targetPts.push(p.x + (u - sv) * HALF_W, p.y + (u + sv) * HALF_H - wz);
          }
          // Right SE isometric facade (u = +su, v sweeps -sv..+sv)
          for (let c = 0; c < cols; c++) {
            if ((hashInt(x * 19 + r * 5, y * 23 + c * 7, 37 + r) % 20) >= 11) continue; // ~55% occupancy
            const vv = -sv + (2 * sv) * (0.16 + 0.68 * ((c + 0.5) / cols));
            targetPts.push(p.x + (su - vv) * HALF_W, p.y + (su + vv) * HALF_H - wz);
          }
        }

        // Warm ground-level storefront sidewalk spill + transom bar for mixed-use blocks (lv >= 3 && v % 2 === 0)
        if (lv >= 3 && (v % 2 === 0)) {
          storefrontSpills.push({ x: p.x, y: p.y, su, sv });
        }
        continue;
      }

      if (b.type === 'industry') {
        const ind = b.industryId != null ? indById.get(b.industryId) : null;
        const typeId = b.typeId || (ind && ind.typeId) || '';
        const style = b.style || industryStyle(typeId);
        const dx = ind ? (x - ind.x) : (b.dx || 0);
        const dy = ind ? (y - ind.y) : (b.dy || 0);
        const w = ind ? (ind.w || 1) : (b.w || 1);
        const piece = b.piece || industryPiece(style, dx, dy, w);
        if (piece === 'factory' || piece === 'hall' || piece === 'sawhall' || piece === 'shed') {
          const elev = heightAt(heights, map, x, y);
          const p = tileToScreen(x, y, elev);
          const bucket = (piece === 'sawhall' || piece === 'shed') ? buckets.amber : buckets.city;
          const offsets = [
            [-9, -7],
            [-3, -9],
            [4, -8],
            [9, -6],
            [-5, -14],
            [4, -14],
          ];
          const pts = bucket.pts;
          for (let i = 0; i < offsets.length; i++) {
            if ((hashInt(x * 7 + i, y * 11 + i, i) & 3) === 0) continue;
            pts.push(p.x + offsets[i][0], p.y + offsets[i][1]);
          }
        }
        continue;
      }

      if (!skipCityLights && b.type === 'city') {
        // Only draw completed city buildings (stage 3 / 'complete' / unspecified)
        const isComplete = b.stage === undefined || b.stage === 3 || b.stage === 'complete';
        if (!isComplete) continue;
        // Avoid duplicate passes on non-anchor footprint tiles of multi-tile buildings
        if (b.anchor === false) continue;
        const floors = b.floors !== undefined ? Number(b.floors) : 2;
        if (floors <= 0 || b.category === 'park') continue;

        const ox = b.originX !== undefined ? b.originX : x;
        const oy = b.originY !== undefined ? b.originY : y;
        const rec = (cityRecById && b.id != null ? cityRecById.get(b.id) : null)
          || (cityRecByCoord ? cityRecByCoord.get(`${ox},${oy}`) : null);
        const recId = rec && rec.id != null ? rec.id : b.id;
        const pwr = typeof b.powerRatio === 'number'
          ? b.powerRatio
          : (rec && typeof rec.powerRatio === 'number'
            ? rec.powerRatio
            : (recId != null && powerByB && typeof powerByB[recId] === 'number' ? powerByB[recId] : 1));
        if (pwr === 0) continue; // blackout: skip night window dots

        const bid = b.buildingId || (rec && rec.buildingId) || b.specId || '';
        const inactive = b.lastRan === false || (rec && rec.lastRan === false) || b.operational === false || (rec && rec.operational === false);
        let bucket = buckets.city;
        if (ATM_HEATING_IDS.has(bid)) {
          if (inactive) continue;
          bucket = buckets.furnace;
        } else if (ATM_POWER_IDS.has(bid)) {
          if (inactive) continue;
          bucket = buckets.electric;
        } else if (bid === 'rail_construction_office') {
          bucket = buckets.amber;
        }

        const bw = Math.max(1, Math.round(Number(b.w) || 1));
        const bh = Math.max(1, Math.round(Number(b.h) || 1));
        const elev = heightAt(heights, map, ox, oy);
        const p = tileToScreen(ox + (bw - 1) * 0.5, oy + (bh - 1) * 0.5, elev);

        const rows = Math.min(8, Math.max(1, Math.round(floors)));
        const cols = Math.min(4, Math.max(2, bw + 1));
        const spanX = Math.min(24, 6 + bw * 5);
        const pts = bucket.pts;

        for (let r = 0; r < rows; r++) {
          const wy = p.y - 6 - r * 7;
          for (let c = 0; c < cols; c++) {
            if ((hashInt(ox * 13 + r, oy * 17 + c, r * 7 + c) % 5) === 0) continue;
            const frac = cols === 1 ? 0 : (c / (cols - 1)) - 0.5;
            pts.push(p.x + frac * spanX * 2, wy);
          }
        }
      }
    }
  }

  const hasMoveTo = typeof ctx.moveTo === 'function';
  if (storefrontSpills.length) {
    const spillAlpha = +(0.22 * glowStrength).toFixed(3);
    const transomAlpha = +(0.62 * glowStrength).toFixed(3);
    ctx.fillStyle = `rgba(255, 206, 108, ${spillAlpha})`;
    for (let i = 0; i < storefrontSpills.length; i++) {
      const sp = storefrontSpills[i];
      const uA = -sp.su * 0.85, uB = sp.su * 0.85;
      const vWall = sp.sv + 0.01;
      const vOut = sp.sv + 0.14;
      ctx.beginPath();
      ctx.moveTo(sp.x + (uA - vWall) * HALF_W, sp.y + (uA + vWall) * HALF_H - 1.0);
      ctx.lineTo(sp.x + (uB - vWall) * HALF_W, sp.y + (uB + vWall) * HALF_H - 1.0);
      ctx.lineTo(sp.x + (uB - vOut) * HALF_W, sp.y + (uB + vOut) * HALF_H + 0.5);
      ctx.lineTo(sp.x + (uA - vOut) * HALF_W, sp.y + (uA + vOut) * HALF_H + 0.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = `rgba(255, 224, 140, ${transomAlpha})`;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < storefrontSpills.length; i++) {
      const sp = storefrontSpills[i];
      const uA = -sp.su * 0.78, uB = sp.su * 0.78;
      const vWall = sp.sv + 0.01;
      ctx.beginPath();
      ctx.moveTo(sp.x + (uA - vWall) * HALF_W, sp.y + (uA + vWall) * HALF_H - 6.6);
      ctx.lineTo(sp.x + (uB - vWall) * HALF_W, sp.y + (uB + vWall) * HALF_H - 6.6);
      ctx.stroke();
    }
  }

  for (const key of ['house', 'city', 'furnace', 'electric', 'amber']) {
    const bk = buckets[key];
    const pts = bk.pts;
    if (!pts.length) continue;
    ctx.fillStyle = bk.haloFill;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      if (hasMoveTo) ctx.moveTo(pts[i] + bk.haloR, pts[i + 1]);
      ctx.arc(pts[i], pts[i + 1], bk.haloR, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = bk.coreFill;
    for (let i = 0; i < pts.length; i += 2) {
      ctx.fillRect(pts[i] - 1.3, pts[i + 1] - 1.0, 2.6, 2.0);
    }
  }
}

/** Draw screen-space sunrise golden-ivory, sunset golden-amber, and cool midnight-blue night tint. */
function drawAmbientLightingTint(ctx, tod, vpW, vpH) {
  if (tod.phase === 'dawn' || tod.phase === 'dusk') {
    const center = tod.phase === 'dawn' ? 6.25 : 18.75;
    const dist = Math.abs(tod.hour - center) / 1.25;
    const warmStrength = Math.max(0, 1 - dist);
    const alpha = +(0.04 + warmStrength * 0.09).toFixed(4);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = tod.phase === 'dawn'
      ? `rgba(255, 206, 124, ${alpha})`
      : `rgba(248, 178, 72, ${alpha})`;
    ctx.fillRect(0, 0, vpW, vpH);
  }

  if (tod.darkness > 0.005) {
    const nightAlpha = +(tod.darkness * 0.36).toFixed(4);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(14, 22, 58, ${nightAlpha})`;
    ctx.fillRect(0, 0, vpW, vpH);
  }

  ctx.globalCompositeOperation = 'source-over';
}

/**
 * Render winter heavy-blizzard atmosphere pass:
 *  - Wind-driven diagonal blizzard streaks
 *  - Blowing snow drift mist bands
 *  - Subtle cold-slate frost edge vignette
 */
function drawBlizzardPass(ctx, intensity, fade, tick, vpW, vpH) {
  const eff = Math.max(0.55, Math.min(1, Number(intensity) || 0.9)) * fade;

  // 1. Blowing snow drift mist (layered diagonal-feeling translucent veil)
  const veilAlpha = +(0.09 * eff).toFixed(4);
  ctx.fillStyle = `rgba(206, 224, 242, ${veilAlpha})`;
  ctx.fillRect(0, 0, vpW, vpH);

  if (typeof ctx.createLinearGradient === 'function') {
    const driftAlpha = +(0.11 * eff).toFixed(4);
    const mist = ctx.createLinearGradient(0, 0, vpW * 0.35, vpH);
    mist.addColorStop(0, 'rgba(226, 238, 250, 0)');
    for (let b = 0; b < 3; b++) {
      const base = 0.2 + b * 0.3;
      const shift = Math.sin(tick * 0.045 + b * 2.1) * 0.06;
      const pos = Math.max(0.08, Math.min(0.92, base + shift));
      mist.addColorStop(+(pos - 0.07).toFixed(4), 'rgba(226, 238, 250, 0)');
      mist.addColorStop(+pos.toFixed(4), `rgba(232, 243, 255, ${driftAlpha})`);
      mist.addColorStop(+(pos + 0.07).toFixed(4), 'rgba(226, 238, 250, 0)');
    }
    mist.addColorStop(1, 'rgba(226, 238, 250, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, vpW, vpH);
  }

  // 2. Wind-driven diagonal blizzard streaks (high crosswind velocity)
  const streakCount = Math.round(96 + 80 * eff);
  const streakAlpha = +(0.34 + 0.32 * eff).toFixed(3);
  ctx.strokeStyle = `rgba(234, 244, 255, ${streakAlpha})`;
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  for (let i = 0; i < streakCount; i++) {
    const h1 = hashInt(i, 503, 31);
    const h2 = hashInt(i, 617, 43);
    const vx = 14 + (h1 % 12);
    const vy = 5 + (h2 % 6);
    const x = (((h1 % vpW) - tick * vx) % vpW + vpW) % vpW;
    const y = (((h2 % vpH) + tick * vy) % vpH + vpH) % vpH;
    const len = 16 + (h1 % 14);
    ctx.moveTo(x, y);
    ctx.lineTo(x - len, y + len * 0.38);
  }
  ctx.stroke();

  // Far crisp wind-whipped snow grains (0.9..1.4)
  const farFlakeCount = Math.round((24 + 22 * eff));
  ctx.fillStyle = `rgba(232, 244, 255, ${+(0.38 + 0.24 * eff).toFixed(3)})`;
  ctx.beginPath();
  for (let i = 0; i < farFlakeCount; i++) {
    const h1 = hashInt(i, 719, 13);
    const h2 = hashInt(i, 821, 23);
    const vx = 6 + (h1 % 6);
    const vy = 2.5 + (h2 % 4) * 0.5;
    const x = (((h1 % vpW) - tick * vx) % vpW + vpW) % vpW;
    const y = (((h2 % vpH) + tick * vy) % vpH + vpH) % vpH;
    const r = 0.9 + ((h1 % 6) * 0.1);
    if (typeof ctx.moveTo === 'function') ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();

  // Near soft wind-whipped snow grains (2.0..3.0)
  const nearFlakeCount = Math.round((24 + 22 * eff));
  ctx.fillStyle = `rgba(244, 250, 255, ${+(0.54 + 0.30 * eff).toFixed(3)})`;
  ctx.beginPath();
  for (let i = 0; i < nearFlakeCount; i++) {
    const h1 = hashInt(i, 733, 17);
    const h2 = hashInt(i, 829, 29);
    const vx = 10 + (h1 % 8);
    const vy = 4.0 + (h2 % 5) * 0.6;
    const x = (((h1 % vpW) - tick * vx) % vpW + vpW) % vpW;
    const y = (((h2 % vpH) + tick * vy) % vpH + vpH) % vpH;
    const r = 2.0 + ((h1 % 11) * 0.1);
    if (typeof ctx.moveTo === 'function') ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();

  // 3. Subtle cold-slate frost edge vignette
  if (typeof ctx.createRadialGradient === 'function') {
    const cx = vpW * 0.5;
    const cy = vpH * 0.5;
    const innerR = Math.min(vpW, vpH) * 0.36;
    const outerR = Math.hypot(cx, cy);
    const vig = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    vig.addColorStop(0, 'rgba(148, 188, 224, 0)');
    vig.addColorStop(0.68, `rgba(148, 188, 224, ${+(0.06 * eff).toFixed(4)})`);
    vig.addColorStop(1, `rgba(186, 220, 248, ${+(0.24 * eff).toFixed(4)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, vpW, vpH);
  }
}

/** Draw deterministic screen-space weather particles (rain streaks, snowflakes, blizzard, or fog veil). */
export function drawWeatherParticles(ctx, weather, tick, vpW, vpH, reduceMotion = isReduceMotion()) {
  if (!weather) return;
  const isBlizzard = Boolean(weather.blizzard || weather.kind === 'blizzard' || weather.kind === 'heavy_blizzard');
  if (!isBlizzard && (weather.kind === 'clear' || weather.kind === 'cloudy' || weather.intensity <= 0)) {
    return;
  }
  // Smooth period fade (0..1): scales particle count and alpha so weather fades in/out, never snaps.
  const fade = Number.isFinite(Number(weather.fade)) ? Math.max(0, Math.min(1, Number(weather.fade))) : 1;
  if (fade <= 0) return;

  // Accessibility (reduceMotion): render only a subtle static frost/veil without moving streaks, flakes, or fog drift.
  if (reduceMotion) {
    if (isBlizzard) {
      const eff = Math.max(0.55, Math.min(1, Math.max(0.85, Number(weather.intensity) || 0.9))) * fade;
      ctx.fillStyle = `rgba(206, 224, 242, ${+(0.09 * eff).toFixed(4)})`;
      ctx.fillRect(0, 0, vpW, vpH);
      if (typeof ctx.createRadialGradient === 'function') {
        const cx = vpW * 0.5;
        const cy = vpH * 0.5;
        const innerR = Math.min(vpW, vpH) * 0.36;
        const outerR = Math.hypot(cx, cy);
        const vig = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
        vig.addColorStop(0, 'rgba(148, 188, 224, 0)');
        vig.addColorStop(0.68, `rgba(148, 188, 224, ${+(0.06 * eff).toFixed(4)})`);
        vig.addColorStop(1, `rgba(186, 220, 248, ${+(0.22 * eff).toFixed(4)})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, vpW, vpH);
      }
      return;
    }
    if (weather.kind === 'snow') {
      const veilAlpha = +((0.06 + (Number(weather.intensity) || 0) * 0.06) * fade).toFixed(4);
      ctx.fillStyle = `rgba(218, 232, 246, ${veilAlpha})`;
      ctx.fillRect(0, 0, vpW, vpH);
      return;
    }
    if (weather.kind === 'rain') {
      const veilAlpha = +((0.05 + (Number(weather.intensity) || 0) * 0.06) * fade).toFixed(4);
      ctx.fillStyle = `rgba(164, 192, 224, ${veilAlpha})`;
      ctx.fillRect(0, 0, vpW, vpH);
      return;
    }
    if (weather.kind === 'fog') {
      const veilAlpha = +((0.12 + (Number(weather.intensity) || 0) * 0.16) * fade).toFixed(4);
      ctx.fillStyle = `rgba(218, 226, 236, ${veilAlpha})`;
      ctx.fillRect(0, 0, vpW, vpH);
      return;
    }
    return;
  }

  if (isBlizzard) {
    drawBlizzardPass(ctx, Math.max(0.85, Number(weather.intensity) || 0.9), fade, tick, vpW, vpH);
    return;
  }

  if (weather.kind === 'rain') {
    const totalCount = Math.round((48 + weather.intensity * 84) * fade);
    const midCount = Math.round(totalCount * 0.6);
    const fgCount = Math.max(1, totalCount - midCount);
    const baseAlpha = (0.24 + weather.intensity * 0.28) * fade;

    // Midground rain layer (finer 0.9px streaks)
    ctx.strokeStyle = `rgba(176, 210, 248, ${+(baseAlpha * 0.72).toFixed(3)})`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let i = 0; i < midCount; i++) {
      const h1 = hashInt(i, 101, 7);
      const h2 = hashInt(i, 211, 19);
      const speed = 8 + (h1 % 6);
      const x = (((h1 % vpW) - tick * (speed * 0.36)) % vpW + vpW) % vpW;
      const y = (((h2 % vpH) + tick * speed) % vpH + vpH) % vpH;
      const len = 8 + (h2 % 6);
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.35, y + len);
    }
    ctx.stroke();

    // Foreground rain layer (bolder 1.5px streaks)
    ctx.strokeStyle = `rgba(196, 224, 255, ${+baseAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < fgCount; i++) {
      const h1 = hashInt(i, 151, 13);
      const h2 = hashInt(i, 257, 29);
      const speed = 13 + (h1 % 8);
      const x = (((h1 % vpW) - tick * (speed * 0.40)) % vpW + vpW) % vpW;
      const y = (((h2 % vpH) + tick * speed) % vpH + vpH) % vpH;
      const len = 12 + (h2 % 8);
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.35, y + len);
    }
    ctx.stroke();

    // Deterministic ground splash ellipse rings across lower 80% of viewport
    if (typeof ctx.ellipse === 'function') {
      const splashCount = Math.round((12 + weather.intensity * 18) * fade);
      const yMin = vpH * 0.2;
      const ySpan = Math.max(1, Math.floor(vpH * 0.8));
      ctx.lineWidth = 0.95;
      for (let i = 0; i < splashCount; i++) {
        const h1 = hashInt(i, 331, 41);
        const h2 = hashInt(i, 419, 53);
        const phase = ((tick * 0.16 + (h1 % 100) * 0.01) % 1 + 1) % 1;
        const sx = h1 % vpW;
        const sy = yMin + (h2 % ySpan);
        const rx = 2.0 + phase * 3.4;
        const ry = 0.8 + phase * 1.3;
        const splashAlpha = +((0.22 + weather.intensity * 0.20) * (1 - phase) * fade).toFixed(3);
        if (splashAlpha <= 0.01) continue;
        ctx.strokeStyle = `rgba(206, 232, 255, ${splashAlpha})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    return;
  }

  if (weather.kind === 'snow') {
    const totalCount = Math.round((36 + weather.intensity * 68) * fade);
    const farCount = Math.round(totalCount * 0.55);
    const nearCount = Math.max(1, totalCount - farCount);
    const baseAlpha = (0.45 + weather.intensity * 0.40) * fade;

    // Far crisp parallax layer (0.9..1.4px)
    ctx.fillStyle = `rgba(235, 244, 255, ${+(baseAlpha * 0.72).toFixed(3)})`;
    ctx.beginPath();
    for (let i = 0; i < farCount; i++) {
      const h1 = hashInt(i, 307, 11);
      const h2 = hashInt(i, 409, 23);
      const fallSpeed = 0.9 + (h1 % 8) * 0.15;
      const sway = Math.sin(tick * 0.06 + (h2 % 628) * 0.01) * 8;
      const x = (((h1 % vpW) + sway) % vpW + vpW) % vpW;
      const y = (((h2 % vpH) + tick * fallSpeed) % vpH + vpH) % vpH;
      const radius = 0.9 + ((h1 % 6) * 0.1);
      if (typeof ctx.moveTo === 'function') ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();

    // Near soft parallax layer (2.0..3.0px)
    ctx.fillStyle = `rgba(245, 250, 255, ${+baseAlpha.toFixed(3)})`;
    ctx.beginPath();
    for (let i = 0; i < nearCount; i++) {
      const h1 = hashInt(i, 353, 17);
      const h2 = hashInt(i, 461, 31);
      const fallSpeed = 1.8 + (h1 % 10) * 0.24;
      const sway = Math.sin(tick * 0.09 + (h2 % 628) * 0.01) * 18;
      const x = (((h1 % vpW) + sway) % vpW + vpW) % vpW;
      const y = (((h2 % vpH) + tick * fallSpeed) % vpH + vpH) % vpH;
      const radius = 2.0 + ((h1 % 11) * 0.1);
      if (typeof ctx.moveTo === 'function') ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    return;
  }

  if (weather.kind === 'fog') {
    const veilAlpha = +((0.12 + weather.intensity * 0.16) * fade).toFixed(4);
    ctx.fillStyle = `rgba(218, 226, 236, ${veilAlpha})`;
    ctx.fillRect(0, 0, vpW, vpH);

    // Soft drifting mist: one full-screen vertical gradient with a few low-alpha peaks and
    // transparent stops between them. No hard rectangle seams, and no boxes outside the map.
    // The whole pattern is a pure function of tick, so frames are deterministic and stable.
    const bandAlpha = +((0.06 + weather.intensity * 0.08) * fade).toFixed(4);
    const mist = ctx.createLinearGradient(0, 0, 0, vpH);
    const halo = 0.07;
    mist.addColorStop(0, 'rgba(232, 238, 246, 0)');
    for (let b = 0; b < 4; b++) {
      const base = 0.155 + b * 0.24;
      const drift = Math.sin(tick * 0.012 + b * 1.7) * 0.03;
      const pos = Math.max(halo + 0.01, Math.min(1 - halo - 0.01, base + drift));
      const a0 = Math.max(0, pos - halo);
      const a1 = Math.min(1, pos + halo);
      mist.addColorStop(+a0.toFixed(4), 'rgba(232, 238, 246, 0)');
      mist.addColorStop(+pos.toFixed(4), `rgba(232, 238, 246, ${bandAlpha})`);
      mist.addColorStop(+a1.toFixed(4), 'rgba(232, 238, 246, 0)');
    }
    mist.addColorStop(1, 'rgba(232, 238, 246, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, vpW, vpH);
  }
}

/**
 * Render the atmosphere overlay: world-space night building lights & car headlights,
 * screen-space ambient lighting tint, and dynamic weather particles.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game Game instance or state object
 * @param {any} heights Heights helper (optional)
 * @param {{x0:number,x1:number,y0:number,y1:number}|null} range Visible tile range
 * @param {{width?:number,height?:number,dpr?:number,dayNight?:boolean,weather?:boolean}|null} [viewport=null]
 */

/**
 * Soft drifting cloud shadows (alpha ~0.06-0.09) across the visible tile range in clear daytime.
 * Uses polygon fills (no fillRect) and deterministic drift from `tick` (static under reduceMotion).
 */
export function drawDaytimeCloudShadows(ctx, map, heights, range, tick = 0, reduceMotion = isReduceMotion()) {
  if (!ctx || !map || !Array.isArray(map.tiles)) return 0;
  const W = map.width, H = map.height;
  const x0 = Math.max(0, (range ? range.x0 : 0) | 0);
  const y0 = Math.max(0, (range ? range.y0 : 0) | 0);
  const x1 = Math.min(W - 1, (range ? range.x1 : W - 1) | 0);
  const y1 = Math.min(H - 1, (range ? range.y1 : H - 1) | 0);
  if (x1 < x0 || y1 < y0) return 0;

  const spanX = Math.max(1, x1 - x0 + 1);
  const spanY = Math.max(1, y1 - y0 + 1);
  const safeTick = Number.isFinite(Number(tick)) ? Number(tick) : 0;
  const drift = reduceMotion ? 0 : safeTick * 0.035;
  const cloudCount = Math.min(5, Math.max(2, Math.round((spanX * spanY) / 48)));

  ctx.save();
  try {
    let drawn = 0;
    for (let i = 0; i < cloudCount; i++) {
      const h1 = hashInt(i, 907, 13);
      const h2 = hashInt(i, 991, 29);
      const tx = x0 + ((((h1 % 1000) / 1000) * spanX + drift + i * 3.7) % spanX);
      const ty = y0 + ((((h2 % 1000) / 1000) * spanY + drift * 0.45 + i * 2.3) % spanY);
      const elev = heightAt(heights, map, tx, ty);
      const center = tileToScreen(tx, ty, elev);
      const rx = 56 + (h1 % 42);
      const ry = 24 + (h2 % 18);
      const alpha = +(0.06 + (h1 % 4) * 0.01).toFixed(3); // 0.06..0.09
      const lobes = 2 + (h1 & 1); // 2-3 overlapping elliptical cloud-shadow clusters
      if (typeof ctx.createRadialGradient === 'function') {
        for (let k = 0; k < lobes; k++) {
          const hk = hashInt(i, k, 53);
          const ox = k === 0 ? 0 : (((hk % 40) - 20) * (rx / 64));
          const oy = k === 0 ? 0 : ((((hk >>> 6) % 20) - 10) * (ry / 32));
          const lrx = rx * (k === 0 ? 1.0 : 0.72 + ((hk % 20) / 100));
          const lry = ry * (k === 0 ? 1.0 : 0.72 + (((hk >>> 4) % 20) / 100));
          const cx = center.x + ox;
          const cy = center.y + oy;
          const syScale = Math.max(0.2, lry / Math.max(1, lrx));
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(1, syScale);
          const grad = ctx.createRadialGradient(0, 0, lrx * 0.12, 0, 0, lrx);
          grad.addColorStop(0, `rgba(24, 40, 68, ${alpha})`);
          grad.addColorStop(0.55, `rgba(24, 40, 68, ${+(alpha * 0.45).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(24, 40, 68, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, lrx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        // Subtle feathered inner umbra core
        ctx.fillStyle = `rgba(24, 40, 68, ${+(alpha * 0.22).toFixed(3)})`;
        ctx.beginPath();
        if (typeof ctx.ellipse === 'function') {
          ctx.ellipse(center.x, center.y, rx * 0.38, ry * 0.38, 0, 0, Math.PI * 2);
        } else {
          ctx.arc(center.x, center.y, ry * 0.38, 0, Math.PI * 2);
        }
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(24, 40, 68, ${alpha})`;
        ctx.beginPath();
        if (typeof ctx.ellipse === 'function') {
          ctx.ellipse(center.x, center.y, rx, ry, 0, 0, Math.PI * 2);
        } else {
          ctx.arc(center.x, center.y, ry, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      drawn++;
    }
    return drawn;
  } finally {
    ctx.restore();
  }
}

/**
 * Elevation-gated world-space valley mist (strictly h <= waterLevel + 1).
 * Opacity ceilings: <= 0.14 (dawn/dusk), <= 0.18 (overcast/rain), <= 0.24 (fog).
 * Guarded for headless Canvas2D mocks without createRadialGradient.
 */
export function drawValleyMist(ctx, map, heights, range, tick = 0, tod = null, weather = null, reduceMotion = isReduceMotion()) {
  if (!ctx || !map || !Array.isArray(map.tiles) || !(map.width > 0) || !(map.height > 0)) return 0;
  const isDawnDusk = Boolean(tod && (tod.phase === 'dawn' || tod.phase === 'dusk'));
  const wKind = weather && typeof weather.kind === 'string' ? weather.kind : 'clear';
  const wFade = weather && Number.isFinite(Number(weather.fade)) ? Math.max(0, Math.min(1, Number(weather.fade))) : 1;
  const wInt = weather && Number.isFinite(Number(weather.intensity)) ? Math.max(0, Math.min(1, Number(weather.intensity))) : 0.6;
  const isOvercastRain = (wKind === 'cloudy' || wKind === 'rain') && wFade > 0;
  const isFog = wKind === 'fog' && wFade > 0;

  let ceiling = 0;
  if (isDawnDusk) ceiling = Math.max(ceiling, 0.14);
  if (isOvercastRain) ceiling = Math.max(ceiling, 0.18);
  if (isFog) ceiling = Math.max(ceiling, 0.24);
  if (ceiling <= 0) return 0;

  const strength = isFog
    ? Math.min(0.24, (0.14 + 0.10 * wInt) * wFade)
    : isOvercastRain
      ? Math.min(0.18, (0.10 + 0.08 * wInt) * wFade)
      : Math.min(0.14, 0.11);
  const maxAlpha = Math.min(ceiling, strength);
  if (maxAlpha <= 0.005) return 0;

  const W = map.width, H = map.height;
  const x0 = Math.max(0, (range ? range.x0 : 0) | 0);
  const y0 = Math.max(0, (range ? range.y0 : 0) | 0);
  const x1 = Math.min(W - 1, (range ? range.x1 : W - 1) | 0);
  const y1 = Math.min(H - 1, (range ? range.y1 : H - 1) | 0);
  if (x1 < x0 || y1 < y0) return 0;

  const waterLevel = Number.isFinite(Number(map.waterLevel)) ? Number(map.waterLevel) : 0;
  const safeTick = Number.isFinite(Number(tick)) ? Number(tick) : 0;
  const driftX = reduceMotion ? 0 : Math.sin(safeTick * 0.014) * 6;
  const hasRadial = typeof ctx.createRadialGradient === 'function';
  const hasEllipse = typeof ctx.ellipse === 'function';
  const warmTint = isDawnDusk && !isFog && !isOvercastRain;
  const rgb = warmTint ? '238, 228, 218' : '216, 228, 240';

  let drawn = 0;
  ctx.save();
  try {
    // Stride 2x2 tiles for smooth overlapping valley mist pockets without clutter
    for (let y = y0; y <= y1; y += 2) {
      for (let x = x0; x <= x1; x += 2) {
        const h = heightAt(heights, map, x, y);
        if (h > waterLevel + 1) continue;
        const hh = hashInt(x, y, 71);
        if ((hh % 5) >= 3) continue; // deterministic ~60% of low-valley cells
        const center = tileToScreen(x, y, h);
        const rx = 38 + (hh % 24);
        const ry = 16 + ((hh >>> 5) % 10);
        const elevAtten = h <= waterLevel ? 1.0 : 0.72;
        const alpha = +Math.min(ceiling, maxAlpha * elevAtten * (0.72 + ((hh >>> 9) % 28) * 0.01)).toFixed(3);
        const cx = center.x + driftX * (0.6 + ((hh >>> 3) % 5) * 0.15);
        const cy = center.y - 2;

        if (hasRadial) {
          const syScale = Math.max(0.25, ry / Math.max(1, rx));
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(1, syScale);
          const grad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
          grad.addColorStop(0, `rgba(${rgb}, ${alpha})`);
          grad.addColorStop(0.58, `rgba(${rgb}, ${+(alpha * 0.45).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
          ctx.beginPath();
          if (hasEllipse) ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          else ctx.arc(cx, cy, ry, 0, Math.PI * 2);
          ctx.fill();
        }
        drawn++;
      }
    }
    return drawn;
  } finally {
    ctx.restore();
  }
}

/** Resolve subtle season/biome-aware daytime air mote color (alpha strictly 0.25-0.42). */
function airMoteFill(isCloudy, opts) {
  const season = opts && typeof opts.season === 'string' ? opts.season : null;
  const climate = opts && typeof opts.climate === 'string' ? opts.climate : null;
  if (isCloudy) {
    if (climate === 'arctic' || season === 'winter') return 'rgba(220, 234, 248, 0.30)';
    if (climate === 'tropic') return 'rgba(226, 236, 214, 0.28)';
    if (season === 'spring') return 'rgba(232, 238, 224, 0.28)';
    if (season === 'autumn') return 'rgba(222, 206, 174, 0.28)';
    return 'rgba(218, 230, 240, 0.27)';
  }
  if (climate === 'arctic' || season === 'winter') return 'rgba(232, 244, 255, 0.34)';
  if (climate === 'tropic') return 'rgba(248, 236, 194, 0.36)';
  if (season === 'spring') return 'rgba(252, 236, 242, 0.35)';
  if (season === 'autumn') return 'rgba(244, 214, 156, 0.34)';
  return 'rgba(255, 246, 212, 0.32)';
}

/**
 * Subtle sunlit & cloudy-day season/biome-aware air motes (<= 16 visible, 0.25-0.42 alpha)
 * and distant high-altitude bird silhouettes in daytime. Skipped when `reduceMotion` is true.
 */
export function drawSunlitAirLife(ctx, tick, vpW, vpH, reduceMotion = isReduceMotion(), weather = null, opts = null) {
  if (!ctx || reduceMotion) return 0;
  const safeTick = Number.isFinite(Number(tick)) ? Number(tick) : 0;
  const hasMoveTo = typeof ctx.moveTo === 'function';
  const wKind = weather && typeof weather.kind === 'string' ? weather.kind : 'clear';
  const isClear = !weather || wKind === 'clear';
  const isCloudy = wKind === 'cloudy';
  let drawn = 0;

  ctx.save();
  try {
    // Daytime drifting air motes: sunlit warm motes in clear weather, subtle sparse motes in cloudy daytime
    if (isClear || isCloudy) {
      ctx.fillStyle = airMoteFill(isCloudy, opts);
      ctx.beginPath();
      const moteCount = isClear ? 14 : 10; // strictly <= 16
      for (let i = 0; i < moteCount; i++) {
        const h1 = hashInt(i, 1103, 7);
        const h2 = hashInt(i, 1201, 19);
        const mx = (((h1 % vpW) + safeTick * (0.45 + (h1 % 3) * 0.2)) % vpW + vpW) % vpW;
        const my = (((h2 % vpH) + Math.sin(safeTick * 0.04 + i) * 6) % vpH + vpH) % vpH;
        const r = 0.9 + (h1 % 2) * 0.4;
        if (hasMoveTo) ctx.moveTo(mx + r, my);
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        if (isClear || opts) drawn++;
      }
      ctx.fill();
    }

    // Distant high-altitude bird silhouettes (2 cohesive V-formations)
    ctx.strokeStyle = 'rgba(38, 52, 74, 0.34)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    const vOffsets = [
      [0, 0],
      [-9, -5],
      [-9, 5],
      [-18, -10],
      [-18, 10],
    ];
    for (let f = 0; f < 2; f++) {
      const h1 = hashInt(f, 1307, 41);
      const h2 = hashInt(f, 1409, 59);
      const speed = 1.05 + f * 0.25;
      const leadX = (((h1 % vpW) + safeTick * speed) % vpW + vpW) % vpW;
      const leadY = (h2 % Math.max(40, Math.floor(vpH * 0.34))) + 24;
      const flockSize = f === 0 ? 5 : 3;
      for (let b = 0; b < flockSize; b++) {
        const bx = leadX + vOffsets[b][0];
        const by = leadY + vOffsets[b][1];
        const flap = Math.sin(safeTick * 0.25 + f * 2.1 + b * 0.9) * 1.6;
        ctx.moveTo(bx - 4, by - 1.5 + flap);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + 4, by - 1.5 + flap);
        drawn++;
      }
    }
    ctx.stroke();
    return drawn;
  } finally {
    ctx.restore();
  }
}

export function drawAtmosphereOverlay(ctx, game, heights, range, viewport = null) {
  if (!ctx || !game) return;
  const state = game.state || game;
  if (!state) return;

  const dayNightOn = isEnabled(viewport, game, 'dayNight');
  const weatherOn = isEnabled(viewport, game, 'weather');
  const ambientTintOn = !(viewport && viewport.ambientTint === false);
  const nightLightsOn = !(viewport && viewport.nightLights === false);
  if (!dayNightOn && !weatherOn) return;

  const tod = dayNightOn ? getTimeOfDay(state) : null;
  const weather = weatherOn ? getWeatherState(state) : null;
  const isBlizzardEvent = Boolean(state.activeCityEvent && state.activeCityEvent.id === 'heavy_blizzard');
  const nightDarkness = (viewport && Number.isFinite(Number(viewport.nightDarkness)))
    ? Number(viewport.nightDarkness)
    : (tod ? tod.darkness : 0);

  const tick = Number.isFinite(Number(state.tick)) ? Number(state.tick) : 0;
  const clearDaytime = weatherOn
    && nightDarkness < 0.45
    && !isBlizzardEvent
    && (!weather || weather.kind === 'clear' || weather.kind === 'cloudy');

  // 1. World-space night lights (window dots on completed houses & city buildings)
  if (dayNightOn && nightLightsOn && nightDarkness > 0.25 && state.map && Array.isArray(state.map.tiles)) {
    const map = state.map;
    const r = range || { x0: 0, y0: 0, x1: map.width - 1, y1: map.height - 1 };
    ctx.save();
    drawNightBuildingLights(ctx, map, heights, r, nightDarkness, state, { skipCityLights: Boolean(viewport && viewport.skipCityLights) });
    ctx.restore();
  }

  // 1b. World-space soft drifting cloud shadows in clear daytime
  if (clearDaytime && state.map && Array.isArray(state.map.tiles)) {
    const map = state.map;
    const r = range || { x0: 0, y0: 0, x1: map.width - 1, y1: map.height - 1 };
    drawDaytimeCloudShadows(ctx, map, heights, r, tick);
  }

  // 1c. World-space elevation-gated valley mist (dawn/dusk, overcast/rain, fog)
  if ((dayNightOn || weatherOn) && state.map && Array.isArray(state.map.tiles)) {
    const map = state.map;
    const r = range || { x0: 0, y0: 0, x1: map.width - 1, y1: map.height - 1 };
    drawValleyMist(ctx, map, heights, r, tick, tod, weather, isReduceMotion());
  }

  // 2. Screen-space ambient lighting tint & weather particles
  const dpr = Number(viewport?.dpr) > 0 ? Number(viewport.dpr) : 1;
  const vpW = Math.max(1, Number(viewport?.width) || Number(ctx.canvas?.width) || 1280);
  const vpH = Math.max(1, Number(viewport?.height) || Number(ctx.canvas?.height) || 720);

  ctx.save();
  if (typeof ctx.setTransform === 'function') {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (dayNightOn && ambientTintOn && tod) {
    drawAmbientLightingTint(ctx, tod, vpW, vpH);
  }
  if (clearDaytime) {
    const airOpts = {
      season: getSeason(),
      climate: state.climate || (state.mapgen && state.mapgen.climate) || 'temperate',
    };
    drawSunlitAirLife(ctx, tick, vpW, vpH, isReduceMotion(), weather, airOpts);
  }
  if (weatherOn && (weather || isBlizzardEvent)) {
    const effectiveWeather = isBlizzardEvent
      ? {
          ...(weather || { kind: 'snow', intensity: 0.95, fade: 1 }),
          blizzard: true,
          intensity: Math.max(0.85, Number(weather?.intensity) || 0.95),
          fade: Math.max(0.85, Number.isFinite(Number(weather?.fade)) ? Number(weather.fade) : 1),
        }
      : weather;
    drawWeatherParticles(ctx, effectiveWeather, tick, vpW, vpH);
  }
  ctx.restore();
}

/**
 * Toggle the day/night overlay on a renderer instance.
 * @param {any} renderer
 * @returns {boolean} New enabled state
 */
export function toggleDayNight(renderer) {
  if (!renderer) return false;
  if (!renderer.overlay) renderer.overlay = {};
  renderer.overlay.dayNight = !renderer.overlay.dayNight;
  return renderer.overlay.dayNight;
}

/**
 * Toggle the dynamic weather overlay on a renderer instance.
 * @param {any} renderer
 * @returns {boolean} New enabled state
 */
export function toggleWeather(renderer) {
  if (!renderer) return false;
  if (!renderer.overlay) renderer.overlay = {};
  renderer.overlay.weather = !renderer.overlay.weather;
  return renderer.overlay.weather;
}
