/**
 * Metro overlay (renderer.showMetro, key J): a schematic metro map drawn over the city. Tunnel
 * rail tiles become thick line-colour strokes between tile centres, stations are white dots with a
 * coloured ring and name labels when zoomed in, and trains are glowing capsules.
 * Per-tile line lists are precomputed once per game (cache keyed on the map object).
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';

/** Bit per direction (N,E,S,W) as in the simulation. */
const DIRS = [
  { bit: 1, dx: 0, dy: -1 }, { bit: 2, dx: 1, dy: 0 }, { bit: 4, dx: 0, dy: 1 }, { bit: 8, dx: -1, dy: 0 },
];

/** Per-game cache: { map, edges: [{a,b,color}], stations: [...] }. */
let cache = null;

/** Drop the metro overlay cache (call when tunnel/line/station data changes, e.g. after a build). */
export function invalidateMetro() { cache = null; }

/** Parse a '#RRGGBB' colour (fallback grey). */
function hex(c) {
  return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : '#9ca3af';
}

/**
 * Build tunnel edges (tile pairs with a colour) and metro station list once per map.
 * @param {any} state
 */
function build(state) {
  const map = state.map;
  const W = map.width;
  const lines = (state.metro && state.metro.lines) || [];
  const edges = [];
  for (let i = 0; i < map.tiles.length; i++) {
    const t = map.tiles[i];
    if (!t.tunnel || !t.rail) continue;
    const col = lines[t.metroColor] ? hex(lines[t.metroColor].color) : '#9ca3af';
    for (const d of DIRS) {
      if (!(t.rail & d.bit)) continue;
      const x = i % W + d.dx, y = Math.floor(i / W) + d.dy;
      if (x < 0 || y < 0 || x >= W || y >= map.height) continue;
      const j = y * W + x;
      if (j < i) continue; // each edge once
      const u = map.tiles[j];
      if (!u.tunnel) continue;
      edges.push({ a: i, b: j, color: col });
    }
  }
  const stations = [];
  for (const st of state.stations || []) {
    const color = st.tiles && st.tiles.length ? st.tiles.map((p) => map.tiles[p.y * W + p.x].building).find((b) => b && b.metro) : null;
    if (!color) continue;
    stations.push({ id: st.id, name: st.name, x: st.x, y: st.y, color: hex(color.color) });
  }
  return { map, edges, stations, lines };
}

/**
 * Metro data for the current game (built lazily, rebuilt when the map object changes).
 * @param {any} state
 */
export function metroData(state) {
  if (!state.metro || !state.map) return null;
  if (!cache || cache.map !== state.map) cache = build(state);
  return cache;
}

/**
 * Draw the metro overlay for the visible tile range.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} renderer renderer (game, heights, camera)
 * @param {{x0:number,y0:number,x1:number,y1:number}} range visible tiles
 */
export function drawMetroOverlay(ctx, renderer, range) {
  const data = metroData(renderer.game.state);
  if (!data) return;
  const { map, edges } = data;
  const W = map.width;
  const cam = renderer.camera;
  const zoom = cam.zoom;
  const pt = (i) => {
    const x = i % W, y = Math.floor(i / W);
    if (x < range.x0 - 1 || x > range.x1 + 1 || y < range.y0 - 1 || y > range.y1 + 1) return null;
    const h = renderer.heights.surfaceH(x + 0.5, y + 0.5);
    return { x: (x + 0.5 - (y + 0.5)) * HALF_W, y: (x + 0.5 + y + 0.5) * HALF_H - h * HEIGHT_STEP };
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const baseW = Math.max(2.6, 5.5 / zoom);
  // Pass 1: crisp dark casing halo so all 16 metro colors pop clearly over roads and buildings
  ctx.globalAlpha = 0.78;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = baseW + Math.max(2, 3.2 / zoom);
  ctx.beginPath();
  for (const e of edges) {
    const p = pt(e.a), q = pt(e.b);
    if (!p || !q) continue;
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();
  // Pass 2: vivid metro line colors
  ctx.globalAlpha = 0.94;
  ctx.lineWidth = baseW;
  let cur = null;
  for (const e of edges) {
    const p = pt(e.a), q = pt(e.b);
    if (!p || !q) continue;
    if (cur !== e.color) { ctx.strokeStyle = e.color; cur = e.color; }
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // stations
  const showLabels = zoom >= 0.75;
  const fontSize = Math.max(9, Math.round(11 / zoom));
  ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  for (const s of data.stations) {
    const i = s.y * W + s.x;
    const p = pt(i);
    if (!p) continue;
    const r = Math.max(4, 7.5 / zoom);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 1.2 / zoom, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = Math.max(1.8, 2.8 / zoom);
    ctx.strokeStyle = s.color;
    ctx.stroke();
    if (showLabels && s.name) {
      const tx = p.x + r + 4 / zoom;
      const ty = p.y + fontSize * 0.35;
      const tw = ctx.measureText ? ctx.measureText(s.name).width : s.name.length * fontSize * 0.6;
      ctx.fillStyle = 'rgba(15,23,42,0.78)';
      ctx.fillRect(tx - 2 / zoom, ty - fontSize * 0.85, tw + 4 / zoom, fontSize * 1.15);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(s.name, tx, ty);
    }
  }
  // trains (bright glowing capsules with white core)
  for (const v of renderer.game.state.vehicles) {
    if (!v.metroLine || v.state === 'depot') continue;
    const lineCol = hex(v.livery || '#ffffff');
    const p = pt(Math.round(v.ty) * W + Math.round(v.tx));
    if (!p) continue;
    const tr = Math.max(3.5, 6.5 / zoom);
    ctx.beginPath();
    ctx.arc(p.x, p.y - 2 / zoom, tr, 0, Math.PI * 2);
    ctx.fillStyle = lineCol;
    ctx.shadowColor = lineCol;
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 2 / zoom, tr * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  ctx.restore();
}
