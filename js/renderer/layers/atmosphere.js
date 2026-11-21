/**
 * Atmosphere Overlay Renderer (render-only; never mutates simulation state).
 * Renders world-space night window lights & vehicle headlights, screen-space dawn/dusk/night
 * ambient tinting, and deterministic animated weather particles (rain, snow, fog).
 * No imports from js/ui/.
 */
import { tileToScreen } from '../iso.js';
import { getTimeOfDay, getWeatherState } from '../../simulation/atmosphere.js';

/** Axis headings for traffic cars by direction bit (matches layers/traffic.js). */
const AXIS_ANG = { 2: 0, 4: Math.PI / 2, 8: Math.PI, 1: -Math.PI / 2 };

/** Convert tile-space heading (rad) to isometric screen-space heading (rad). */
function screenAngle(a) {
  return Math.atan2(Math.sin(a) + Math.cos(a), Math.cos(a) - Math.sin(a));
}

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

/** Draw warm golden glowing window dots for visible completed city buildings & house tiles. */
function drawNightBuildingLights(ctx, map, heights, range, darkness) {
  const W = map.width;
  const H = map.height;
  const x0 = Math.max(0, range.x0 | 0);
  const y0 = Math.max(0, range.y0 | 0);
  const x1 = Math.min(W - 1, range.x1 | 0);
  const y1 = Math.min(H - 1, range.y1 | 0);

  const glowStrength = Math.min(1, (darkness - 0.25) / 0.6);
  const coreAlpha = +(0.55 + glowStrength * 0.40).toFixed(3);
  const haloAlpha = +(0.18 + glowStrength * 0.22).toFixed(3);
  const coreFill = `rgba(255, 228, 132, ${coreAlpha})`;
  const haloFill = `rgba(255, 196, 78, ${haloAlpha})`;

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[row + x];
      const b = tile && tile.building;
      if (!b) continue;

      if (b.type === 'house') {
        const elev = heightAt(heights, map, x, y);
        const p = tileToScreen(x, y, elev);
        const offsets = [
          [-6, -6],
          [5, -6],
          [-2, -12],
        ];
        for (let i = 0; i < offsets.length; i++) {
          if ((hashInt(x, y, i) & 3) === 0) continue; // ~75% lit deterministically
          const wx = p.x + offsets[i][0];
          const wy = p.y + offsets[i][1];
          ctx.fillStyle = haloFill;
          ctx.beginPath();
          ctx.arc(wx, wy, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = coreFill;
          ctx.beginPath();
          ctx.arc(wx, wy, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }

      if (b.type === 'city') {
        // Only draw completed city buildings (stage 3 / 'complete' / unspecified)
        const isComplete = b.stage === undefined || b.stage === 3 || b.stage === 'complete';
        if (!isComplete) continue;
        // Avoid duplicate passes on non-anchor footprint tiles of multi-tile buildings
        if (b.anchor === false) continue;
        const floors = b.floors !== undefined ? Number(b.floors) : 2;
        if (floors <= 0 || b.category === 'park') continue;

        const ox = b.originX !== undefined ? b.originX : x;
        const oy = b.originY !== undefined ? b.originY : y;
        const bw = Math.max(1, Math.round(Number(b.w) || 1));
        const bh = Math.max(1, Math.round(Number(b.h) || 1));
        const elev = heightAt(heights, map, ox, oy);
        const p = tileToScreen(ox + (bw - 1) * 0.5, oy + (bh - 1) * 0.5, elev);

        const rows = Math.min(8, Math.max(1, Math.round(floors)));
        const cols = Math.min(4, Math.max(2, bw + 1));
        const spanX = Math.min(24, 6 + bw * 5);

        for (let r = 0; r < rows; r++) {
          const wy = p.y - 6 - r * 7;
          for (let c = 0; c < cols; c++) {
            if ((hashInt(ox * 13 + r, oy * 17 + c, r * 7 + c) % 5) === 0) continue;
            const frac = cols === 1 ? 0 : (c / (cols - 1)) - 0.5;
            const wx = p.x + frac * spanX * 2;
            ctx.fillStyle = haloFill;
            ctx.beginPath();
            ctx.arc(wx, wy, 2.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = coreFill;
            ctx.beginPath();
            ctx.arc(wx, wy, 1.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }
}

/** Draw twin warm headlight cones in front of active visible traffic cars. */
function drawNightCarHeadlights(ctx, state, map, heights, range, darkness) {
  const cars = state.traffic && Array.isArray(state.traffic.cars) ? state.traffic.cars : null;
  if (!cars || !cars.length) return;

  const glowStrength = Math.min(1, (darkness - 0.25) / 0.6);
  const coneAlpha = +(0.24 + glowStrength * 0.24).toFixed(3);
  const lampAlpha = +(0.65 + glowStrength * 0.30).toFixed(3);
  const coneFill = `rgba(255, 242, 184, ${coneAlpha})`;
  const lampFill = `rgba(255, 250, 220, ${lampAlpha})`;

  const coneLen = 15;
  const coneHalfSpread = 3.2;
  const lampOffset = 2.4;

  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    if (!car) continue;
    const fx = car.fx !== undefined ? Number(car.fx) : Number(car.x);
    const fy = car.fy !== undefined ? Number(car.fy) : Number(car.y);
    if (!Number.isFinite(fx) || !Number.isFinite(fy)) continue;
    if (fx < range.x0 - 1 || fx > range.x1 + 1 || fy < range.y0 - 1 || fy > range.y1 + 1) continue;

    const elev = heightAt(heights, map, Math.round(fx), Math.round(fy));
    const p = tileToScreen(fx, fy, elev);
    const tileAng = typeof car.ang === 'number' && Number.isFinite(car.ang)
      ? car.ang
      : (AXIS_ANG[car.dir] !== undefined ? AXIS_ANG[car.dir] : 0);
    const sAng = screenAngle(tileAng);
    const fwdX = Math.cos(sAng);
    const fwdY = Math.sin(sAng);
    const rightX = -fwdY;
    const rightY = fwdX;

    // Twin headlight cones (left & right front lamps)
    for (const side of [-1, 1]) {
      const ox = p.x + fwdX * 3 + rightX * (side * lampOffset);
      const oy = p.y + fwdY * 3 + rightY * (side * lampOffset);
      const tipX = ox + fwdX * coneLen;
      const tipY = oy + fwdY * coneLen;

      ctx.fillStyle = coneFill;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(tipX + rightX * coneHalfSpread, tipY + rightY * coneHalfSpread);
      ctx.lineTo(tipX - rightX * coneHalfSpread, tipY - rightY * coneHalfSpread);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = lampFill;
      ctx.beginPath();
      ctx.arc(ox, oy, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Draw screen-space dawn/dusk amber wash and cool indigo night tint. */
function drawAmbientLightingTint(ctx, tod, vpW, vpH) {
  if (tod.phase === 'dawn' || tod.phase === 'dusk') {
    const center = tod.phase === 'dawn' ? 6.25 : 18.75;
    const dist = Math.abs(tod.hour - center) / 1.25;
    const warmStrength = Math.max(0, 1 - dist);
    const amberAlpha = +(0.05 + warmStrength * 0.11).toFixed(4);
    ctx.fillStyle = `rgba(255, 162, 72, ${amberAlpha})`;
    ctx.fillRect(0, 0, vpW, vpH);
  }

  if (tod.darkness > 0.005) {
    const nightAlpha = +(tod.darkness * 0.36).toFixed(4);
    ctx.fillStyle = `rgba(14, 22, 58, ${nightAlpha})`;
    ctx.fillRect(0, 0, vpW, vpH);
  }
}

/** Draw deterministic screen-space weather particles (rain streaks, snowflakes, or fog veil). */
function drawWeatherParticles(ctx, weather, tick, vpW, vpH) {
  if (!weather || weather.kind === 'clear' || weather.kind === 'cloudy' || weather.intensity <= 0) {
    return;
  }
  // Smooth period fade (0..1): scales particle count and alpha so weather fades in/out, never snaps.
  const fade = Number.isFinite(Number(weather.fade)) ? Math.max(0, Math.min(1, Number(weather.fade))) : 1;
  if (fade <= 0) return;

  if (weather.kind === 'rain') {
    const count = Math.round((48 + weather.intensity * 84) * fade);
    const alpha = +((0.24 + weather.intensity * 0.28) * fade).toFixed(3);
    ctx.strokeStyle = `rgba(186, 218, 255, ${alpha})`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const h1 = hashInt(i, 101, 7);
      const h2 = hashInt(i, 211, 19);
      const speed = 10 + (h1 % 8);
      const x = (((h1 % vpW) - tick * (speed * 0.38)) % vpW + vpW) % vpW;
      const y = (((h2 % vpH) + tick * speed) % vpH + vpH) % vpH;
      const len = 10 + (h2 % 8);
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.35, y + len);
    }
    ctx.stroke();
    return;
  }

  if (weather.kind === 'snow') {
    const count = Math.round((36 + weather.intensity * 68) * fade);
    const alpha = +((0.45 + weather.intensity * 0.40) * fade).toFixed(3);
    ctx.fillStyle = `rgba(245, 250, 255, ${alpha})`;
    for (let i = 0; i < count; i++) {
      const h1 = hashInt(i, 307, 11);
      const h2 = hashInt(i, 409, 23);
      const fallSpeed = 1.4 + (h1 % 10) * 0.22;
      const sway = Math.sin(tick * 0.08 + (h2 % 628) * 0.01) * 14;
      const x = (((h1 % vpW) + sway) % vpW + vpW) % vpW;
      const y = (((h2 % vpH) + tick * fallSpeed) % vpH + vpH) % vpH;
      const radius = 1.2 + (h1 % 3) * 0.65;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (weather.kind === 'fog') {
    const veilAlpha = +((0.12 + weather.intensity * 0.16) * fade).toFixed(4);
    ctx.fillStyle = `rgba(218, 226, 236, ${veilAlpha})`;
    ctx.fillRect(0, 0, vpW, vpH);

    // Subtle drifting mist bands animated purely from tick
    const bandAlpha = +((0.06 + weather.intensity * 0.08) * fade).toFixed(4);
    ctx.fillStyle = `rgba(232, 238, 246, ${bandAlpha})`;
    for (let b = 0; b < 4; b++) {
      const bandH = Math.max(40, vpH * 0.16);
      const by = ((b * 0.24 + 0.06) * vpH) + Math.sin(tick * 0.03 + b * 1.7) * 12;
      const bx = (((tick * (1.2 + b * 0.4) + b * 230) % (vpW + 240)) - 240);
      ctx.fillRect(bx, by, vpW * 0.65, bandH);
    }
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
export function drawAtmosphereOverlay(ctx, game, heights, range, viewport = null) {
  if (!ctx || !game) return;
  const state = game.state || game;
  if (!state) return;

  const dayNightOn = isEnabled(viewport, game, 'dayNight');
  const weatherOn = isEnabled(viewport, game, 'weather');
  if (!dayNightOn && !weatherOn) return;

  const tod = dayNightOn ? getTimeOfDay(state) : null;
  const weather = weatherOn ? getWeatherState(state) : null;

  // 1. World-space night lights (window dots + twin car headlight cones)
  if (dayNightOn && tod && tod.darkness > 0.25 && state.map && Array.isArray(state.map.tiles)) {
    const map = state.map;
    const r = range || { x0: 0, y0: 0, x1: map.width - 1, y1: map.height - 1 };
    ctx.save();
    drawNightBuildingLights(ctx, map, heights, r, tod.darkness);
    drawNightCarHeadlights(ctx, state, map, heights, r, tod.darkness);
    ctx.restore();
  }

  // 2. Screen-space ambient lighting tint & weather particles
  const dpr = Number(viewport?.dpr) > 0 ? Number(viewport.dpr) : 1;
  const vpW = Math.max(1, Number(viewport?.width) || Number(ctx.canvas?.width) || 1280);
  const vpH = Math.max(1, Number(viewport?.height) || Number(ctx.canvas?.height) || 720);
  const tick = Number.isFinite(Number(state.tick)) ? Number(state.tick) : 0;

  ctx.save();
  if (typeof ctx.setTransform === 'function') {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (dayNightOn && tod) {
    drawAmbientLightingTint(ctx, tod, vpW, vpH);
  }
  if (weatherOn && weather) {
    drawWeatherParticles(ctx, weather, tick, vpW, vpH);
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
