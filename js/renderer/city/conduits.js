/**
 * Wave 20 Track C2 — Factory Conduits Renderer Layer (elevated steel truss conveyors & flanged fluid pipelines).
 * Render-only layer: never mutates simulation state, zero imports from js/ui/.
 */
import { tileToScreen } from '../core/iso.js';
import { isReduceMotion } from '../transport/vehicleFx.js';

/** Steel truss conveyor frame color. */
export const CONVEYOR_TRUSS_COLOR = '#475569';
/** Conveyor belt dark surface & rail highlight colors. */
const CONVEYOR_BELT_COLOR = '#1e293b';
const CONVEYOR_HIGHLIGHT_COLOR = '#94a3b8';
const CONVEYOR_BENT_COLOR = '#334155';

/** Flanged fluid pipeline colors keyed by resource id. */
export const PIPELINE_COLORS = Object.freeze({
  crude_oil: '#334155',
  crude: '#334155',
  fuel: '#f59e0b',
  bitumen: '#1e293b',
  chemicals: '#10b981',
  water: '#06b6d4',
  sewage: '#78716c',
});

/** Bulk material pip colors for conveyor cargo indicators. */
const BULK_PIP_COLORS = Object.freeze({
  coal: '#1e293b',
  iron_ore: '#9a5b3b',
  bauxite: '#c26d4a',
  gravel: '#a8a29e',
  asphalt: '#3f3f46',
  steel: '#cbd5e1',
  aluminum: '#e2e8f0',
  concrete: '#d6d3d1',
  wood: '#b45309',
  boards: '#d97706',
  bricks: '#dc2626',
  crops: '#eab308',
  grain: '#eab308',
  cement: '#cbd5e1',
  vehicles: '#ef4444',
});

/** Elevation above ground (px in world-screen space) for conveyors and pipelines. */
const CONVEYOR_ELEV_PX = 14;
const PIPELINE_ELEV_PX = 8;

/** Return the pipeline stroke color for a given resource id (defaults to steel grey when empty). */
export function pipelineColorForResource(resId) {
  if (resId && Object.prototype.hasOwnProperty.call(PIPELINE_COLORS, resId)) {
    return PIPELINE_COLORS[resId];
  }
  return '#64748b';
}

export function tileGroundHeight(heights, x, y, map = null) {
  if (heights && typeof heights.centerH === 'function') {
    const h = heights.centerH(x, y);
    if (Number.isFinite(h)) return h;
  }
  if (heights && typeof heights.tileH === 'function') {
    const h = heights.tileH(x, y);
    if (Number.isFinite(h)) return h;
  }
  if (map && Array.isArray(map.tiles) && map.width > 0 && map.height > 0) {
    const ix = Math.max(0, Math.min(map.width - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(map.height - 1, Math.round(y)));
    const t = map.tiles[iy * map.width + ix];
    if (t && Number.isFinite(t.height)) return t.height;
  }
  return 0;
}

function linkVisibleInRange(tiles, range) {
  if (!range || !Array.isArray(tiles) || tiles.length === 0) return true;
  const x0 = range.x0 - 2;
  const x1 = range.x1 + 2;
  const y0 = range.y0 - 2;
  const y1 = range.y1 + 2;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (t && t.x >= x0 && t.x <= x1 && t.y >= y0 && t.y <= y1) return true;
  }
  return false;
}

function projectLinkNodes(tiles, heights, elevPx, map = null) {
  const nodes = new Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const h = tileGroundHeight(heights, t.x, t.y, map);
    const ground = tileToScreen(t.x, t.y, h);
    nodes[i] = {
      gx: ground.x,
      gy: ground.y,
      x: ground.x,
      y: ground.y - elevPx,
    };
  }
  return nodes;
}

function rectPath(ctx, x, y, w, h) {
  if (typeof ctx.rect === 'function') {
    ctx.rect(x, y, w, h);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    if (typeof ctx.closePath === 'function') ctx.closePath();
  }
}

const MINERAL_CARGOS = new Set(['COAL', 'IORE', 'IRON_ORE', 'GRAV', 'GRAVEL', 'STONE', 'BAUXITE', 'ASPHALT']);
const TIMBER_CARGOS = new Set(['WOOD', 'LUMBER', 'BOARDS']);
const MOUND_CARGOS = new Set(['GRAI', 'GRAIN', 'CROPS', 'SAND', 'CEMENT', 'CONCRETE']);

function drawConveyorCargoSilhouette(ctx, px, py, ux, uy, resId, color) {
  const key = String(resId || '').toUpperCase();
  const nx = -uy;
  const ny = ux;
  if (TIMBER_CARGOS.has(key)) {
    // Aligned log/plank bundle along conveyor axis with cut-end highlight
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(px - ux * 3.4, py - uy * 3.4);
    ctx.lineTo(px + ux * 3.4, py + uy * 3.4);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(px - ux * 3.1 + nx * 0.9, py - uy * 3.1 + ny * 0.9);
    ctx.lineTo(px + ux * 3.1 + nx * 0.9, py + uy * 3.1 + ny * 0.9);
    ctx.moveTo(px - ux * 3.1 - nx * 0.9, py - uy * 3.1 - ny * 0.9);
    ctx.lineTo(px + ux * 3.1 - nx * 0.9, py + uy * 3.1 - ny * 0.9);
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(px + ux * 3.0, py + uy * 3.0, 1.0, 0, Math.PI * 2);
    ctx.fill();
  } else if (MOUND_CARGOS.has(key)) {
    // Mounded oval heap aligned with segment + lighter crown highlight
    ctx.fillStyle = color;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(px - ux * 3.2, py - uy * 3.2 + 0.6);
    ctx.lineTo(px - ux * 1.6 + nx * 1.9, py - uy * 1.6 + ny * 1.9 - 1.2);
    ctx.lineTo(px + ux * 1.6 + nx * 1.9, py + uy * 1.6 + ny * 1.9 - 1.2);
    ctx.lineTo(px + ux * 3.2, py + uy * 3.2 + 0.6);
    ctx.lineTo(px, py + 1.4);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(px, py - 0.7, 1.1, 0, Math.PI * 2);
    ctx.fill();
  } else if (MINERAL_CARGOS.has(key)) {
    // Faceted mineral chunk polygon + specular facet highlight
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(px - 2.6, py + 0.6);
    ctx.lineTo(px - 1.5, py - 2.0);
    ctx.lineTo(px + 0.8, py - 2.4);
    ctx.lineTo(px + 2.7, py - 0.5);
    ctx.lineTo(px + 1.4, py + 1.6);
    ctx.lineTo(px - 1.4, py + 1.5);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(248, 250, 252, 0.32)';
    ctx.beginPath();
    ctx.moveTo(px - 1.3, py - 1.7);
    ctx.lineTo(px + 0.7, py - 2.1);
    ctx.lineTo(px + 1.8, py - 0.6);
    ctx.lineTo(px - 0.3, py - 0.3);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = color;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(px, py, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

/** Draw an elevated covered truss conveyor gallery with footings, weather hood, chutes & cargo silhouettes. */
function drawConveyor(ctx, link, nodes, tick, reduceMotion, highDetail = true) {
  const n = nodes.length;
  if (n < 2) return;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 0. Continuous ground shadow strip
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.20)';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(nodes[0].gx + 1.5, nodes[0].gy + 1.5);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].gx + 1.5, nodes[i].gy + 1.5);
  ctx.stroke();

  // 0b. Concrete pier footings at every bent
  ctx.fillStyle = '#94a3b8';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p = nodes[i];
    rectPath(ctx, p.gx - 4.2, p.gy - 1.2, 8.4, 2.6);
  }
  ctx.fill();
  ctx.stroke();

  // 1. Steel support bents (vertical twin legs from footings to elevated truss)
  ctx.strokeStyle = CONVEYOR_BENT_COLOR;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p = nodes[i];
    ctx.moveTo(p.gx - 3, p.gy);
    ctx.lineTo(p.x - 2.5, p.y + 2);
    ctx.moveTo(p.gx + 3, p.gy);
    ctx.lineTo(p.x + 2.5, p.y + 2);
    const midY = (p.gy + p.y) * 0.5;
    ctx.moveTo(p.gx - 2.6, midY);
    ctx.lineTo(p.gx + 2.6, midY);
  }
  ctx.stroke();

  // 2. Dark conveyor belt bed + idler-roller ticks
  ctx.strokeStyle = CONVEYOR_BELT_COLOR;
  ctx.lineWidth = 5.2;
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
  ctx.stroke();

  if (highDetail) {
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * 2.2;
      const ny = (dx / len) * 2.2;
      const ticks = Math.max(2, Math.floor(len / 10));
      for (let t = 1; t < ticks; t++) {
        const f = t / ticks;
        const rx = a.x + dx * f;
        const ry = a.y + dy * f;
        ctx.moveTo(rx - nx, ry - ny);
        ctx.lineTo(rx + nx, ry + ny);
      }
    }
    ctx.stroke();
  }

  // 3. Strengthened Warren/X-truss side chords
  const trussH = 4.4;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y + 2.2);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y + 2.2);
  ctx.moveTo(nodes[0].x, nodes[0].y - trussH);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y - trussH);
  ctx.stroke();

  ctx.strokeStyle = CONVEYOR_TRUSS_COLOR;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y + 2.2);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y + 2.2);
  ctx.moveTo(nodes[0].x, nodes[0].y - trussH);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y - trussH);
  if (highDetail) {
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const segs = 4;
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const x0 = a.x + (b.x - a.x) * t0;
        const y0 = a.y + (b.y - a.y) * t0;
        const x1 = a.x + (b.x - a.x) * t1;
        const y1 = a.y + (b.y - a.y) * t1;
        ctx.moveTo(x0, y0 + 2.2);
        ctx.lineTo(x1, y1 - trussH);
        ctx.moveTo(x0, y0 - trussH);
        ctx.lineTo(x1, y1 + 2.2);
      }
    }
  }
  ctx.stroke();

  // 4. Cutaway arched corrugated steel weather hood with rib ticks in highDetail
  if (highDetail) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.58)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y - trussH - 1.6);
    for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y - trussH - 1.6);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.68)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y - trussH - 2.6);
    for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y - trussH - 2.6);
    ctx.stroke();

    // Corrugated hood rib ticks
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ribs = Math.max(2, Math.floor(len / 9));
      for (let r = 1; r < ribs; r++) {
        const f = r / ribs;
        const rx = a.x + dx * f;
        const ry = a.y + dy * f - trussH;
        ctx.moveTo(rx, ry - 3.1);
        ctx.lineTo(rx, ry - 0.2);
      }
    }
    ctx.stroke();
  }

  // 4b. 3D-shaded endpoint transfer chutes
  const endpoints = [nodes[0], nodes[n - 1]];
  for (let e = 0; e < endpoints.length; e++) {
    const ep = endpoints[e];
    // Darker left/front chute body
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(ep.x - 5.0, ep.y - 7.5);
    ctx.lineTo(ep.x, ep.y - 6.0);
    ctx.lineTo(ep.x, ep.y + 2.0);
    ctx.lineTo(ep.x - 3.0, ep.y + 1.2);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sunlit right bevel face
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(ep.x, ep.y - 6.0);
    ctx.lineTo(ep.x + 5.0, ep.y - 7.5);
    ctx.lineTo(ep.x + 3.0, ep.y + 1.2);
    ctx.lineTo(ep.x, ep.y + 2.0);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Top hopper rim
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(ep.x - 5.2, ep.y - 7.5);
    ctx.lineTo(ep.x, ep.y - 9.0);
    ctx.lineTo(ep.x + 5.2, ep.y - 7.5);
    ctx.lineTo(ep.x, ep.y - 6.0);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 5. Directional moving cargo-shaped silhouettes when active (frozen when reduceMotion is active)
  if (link.lastMoved > 0) {
    const phase = reduceMotion ? 0.45 : ((tick * 0.08) % 1);
    const pipColor = (link.lastResId && BULK_PIP_COLORS[link.lastResId]) || '#f59e0b';
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      for (let p = 0; p < 2; p++) {
        const u = (phase + p * 0.5) % 1;
        const px = a.x + dx * u;
        const py = a.y + dy * u - 1.0;
        drawConveyorCargoSilhouette(ctx, px, py, ux, uy, link.lastResId, pipColor);
      }
    }
  }
}

/** Draw a 3-tone cylindrical flanged fluid pipeline with plinths, U-clamps & midpoint gate valves. */
function drawPipeline(ctx, link, nodes, tick, reduceMotion, highDetail = true) {
  const n = nodes.length;
  if (n < 2) return;

  const pipeColor = pipelineColorForResource(link.lastResId);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 0. Ground contact shadow
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.lineWidth = 5.2;
  ctx.beginPath();
  ctx.moveTo(nodes[0].gx + 1.0, nodes[0].gy + 1.0);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].gx + 1.0, nodes[i].gy + 1.0);
  ctx.stroke();

  // 1. Concrete sleeper plinths + pipe-rack stanchions + steel U-clamps
  ctx.fillStyle = '#94a3b8';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p = nodes[i];
    rectPath(ctx, p.gx - 3.2, p.gy - 1.0, 6.4, 2.2);
  }
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p = nodes[i];
    ctx.moveTo(p.gx, p.gy);
    ctx.lineTo(p.x, p.y + 2.0);
    // Steel U-clamp cradling the pipe
    ctx.moveTo(p.x - 2.6, p.y + 0.5);
    ctx.lineTo(p.x - 2.6, p.y + 2.4);
    ctx.lineTo(p.x + 2.6, p.y + 2.4);
    ctx.lineTo(p.x + 2.6, p.y + 0.5);
  }
  ctx.stroke();

  // 2. 3-tone cylindrical pipe shading: outline -> base -> underside shade -> top specular
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6.2;
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
  ctx.stroke();

  ctx.strokeStyle = pipeColor;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
  ctx.stroke();

  // Underside cylindrical shade
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.32)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y + 1.1);
  for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y + 1.1);
  ctx.stroke();

  // Top specular highlight along pipe crown (skipped at low zoom LOD)
  if (highDetail) {
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y - 1.2);
    for (let i = 1; i < n; i++) ctx.lineTo(nodes[i].x, nodes[i].y - 1.2);
    ctx.stroke();

    // 5. Flanged collar rings perpendicular to each segment + gate-valve assembly on >= 42px segments
    const wheelColor = (link.lastResId === 'water' || link.lastResId === 'chemicals') ? '#eab308' : '#ef4444';
    const wheelStroke = wheelColor === '#eab308' ? '#854d0e' : '#7f1d1d';
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * 3.6;
      const ny = (dx / len) * 3.6;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;

      // Joint flange collar
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(b.x - nx, b.y - ny);
      ctx.lineTo(b.x + nx, b.y + ny);
      ctx.stroke();

      if (len >= 42) {
        // Flanged gate-valve assembly at segment midpoint (twin bolted plates + stem + handwheel)
        const ux = dx / len;
        const uy = dy / len;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(mx - ux * 2.2 - nx * 1.1, my - uy * 2.2 - ny * 1.1);
        ctx.lineTo(mx - ux * 2.2 + nx * 1.1, my - uy * 2.2 + ny * 1.1);
        ctx.moveTo(mx + ux * 2.2 - nx * 1.1, my + uy * 2.2 - ny * 1.1);
        ctx.lineTo(mx + ux * 2.2 + nx * 1.1, my + uy * 2.2 + ny * 1.1);
        ctx.stroke();

        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(mx - ux * 2.2 - nx, my - uy * 2.2 - ny);
        ctx.lineTo(mx - ux * 2.2 + nx, my - uy * 2.2 + ny);
        ctx.moveTo(mx + ux * 2.2 - nx, my + uy * 2.2 - ny);
        ctx.lineTo(mx + ux * 2.2 + nx, my + uy * 2.2 + ny);
        ctx.stroke();

        // Valve bonnet stem
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(mx, my - 1.5);
        ctx.lineTo(mx, my - 6.0);
        ctx.stroke();

        // Red/yellow handwheel
        ctx.strokeStyle = wheelColor;
        ctx.fillStyle = wheelStroke;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(mx, my - 6.4, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(mx - nx, my - ny);
        ctx.lineTo(mx + nx, my + ny);
        ctx.stroke();
      }
    }
  }

  // 5b. Flanged manifold tees at pipeline endpoints
  const pEnds = [nodes[0], nodes[n - 1]];
  for (let e = 0; e < pEnds.length; e++) {
    const ep = pEnds[e];
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(ep.x, ep.y);
    ctx.lineTo(ep.gx, ep.gy);
    ctx.stroke();
    ctx.strokeStyle = pipeColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(ep.x, ep.y);
    ctx.lineTo(ep.gx, ep.gy);
    ctx.stroke();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ep.x - 4.2, ep.y);
    ctx.lineTo(ep.x + 4.2, ep.y);
    ctx.stroke();
  }

  // 6. Directional flow indicator pips when active (frozen when reduceMotion is active)
  if (link.lastMoved > 0) {
    const phase = reduceMotion ? 0.5 : ((tick * 0.1) % 1);
    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const px = a.x + (b.x - a.x) * phase;
      const py = a.y + (b.y - a.y) * phase;
      ctx.beginPath();
      ctx.arc(px, py, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draw all explicit factory conduits (elevated conveyors and flanged fluid pipelines)
 * visible in `range`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} state game state (or Game wrapper with `.state`)
 * @param {{centerH?:(x:number,y:number)=>number}|null} heights
 * @param {{x0:number,x1:number,y0:number,y1:number}|null} [range=null]
 */
export function drawFactoryConduits(ctx, state, heights, range = null, opts = null) {
  const st = state && state.state ? state.state : state;
  const links = st && st.factoryConduits && Array.isArray(st.factoryConduits.links)
    ? st.factoryConduits.links
    : null;
  if (!ctx || !links || links.length === 0) return;

  const reduceMotion = isReduceMotion();
  const tick = typeof st.tick === 'number' ? st.tick : 0;
  const zoom = opts && typeof opts.zoom === 'number' && Number.isFinite(opts.zoom) ? opts.zoom : 1;
  const highDetail = zoom >= 0.55;
  const map = st.map || null;

  ctx.save();
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (!link || !Array.isArray(link.tiles) || link.tiles.length < 2) continue;
    if (!linkVisibleInRange(link.tiles, range)) continue;

    if (link.kind === 'pipeline') {
      const nodes = projectLinkNodes(link.tiles, heights, PIPELINE_ELEV_PX, map);
      drawPipeline(ctx, link, nodes, tick, reduceMotion, highDetail);
    } else {
      const nodes = projectLinkNodes(link.tiles, heights, CONVEYOR_ELEV_PX, map);
      drawConveyor(ctx, link, nodes, tick, reduceMotion, highDetail);
    }
  }
  ctx.restore();
}
