/**
 * Render-only village footpaths: softly curved worn trails linking completed
 * buildings to their nearest neighbour / Civic Center. Drawn BELOW buildings,
 * trees and units. Deterministic (no Math.random); never mutates state.
 */

import { HALF_W, HALF_H } from '../core/iso.js';
import { packedEarthPattern, packedEarthReady } from '../core/packedEarth.js';

const MAX_LINK_TILES = 8;
const HUB_TYPES = new Set(['civic_center', 'town_center']);

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

function isWaterTile(tile) {
  if (!tile) return false;
  if (tile.water || tile.isWater || tile.terrain === 'water' || tile.terrain === 'ocean') return true;
  return Number.isFinite(tile.height) && tile.height <= 0;
}

function waterAt(state, tx, ty) {
  const map = state?.map;
  if (!map || !map.tiles) return false;
  const W = map.width || 0, H = map.height || 0;
  const ix = Math.round(tx), iy = Math.round(ty);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return true;
  return isWaterTile(map.tiles[iy * W + ix]);
}

/** Era resolver: faction eraIndex first (what the world layer uses), then building era, then global. */
function eraResolver(state) {
  const byFaction = new Map();
  for (const f of Array.isArray(state?.civFactions) ? state.civFactions : []) {
    if (f && Number.isFinite(f.eraIndex)) byFaction.set(f.id, f.eraIndex);
  }
  const fallback = Number.isFinite(state?.civRts?.eraIndex) ? state.civRts.eraIndex : 0;
  return (b) => {
    const e = byFaction.has(b.factionId) ? byFaction.get(b.factionId) : (Number.isFinite(b.era) ? b.era : fallback);
    return Math.max(0, Math.min(7, Math.floor(e)));
  };
}

/** Inputs to the village artwork, excluding camera and terrain. HP only matters at death. */
export function villageGroundKey(state) {
  const eraOf = eraResolver(state);
  const items = [];
  for (const b of state.civBuildings || []) {
    if (!b || b.completed === false || (Number.isFinite(b.hp) && b.hp <= 0)) continue;
    items.push([b.id, b.factionId, b.typeId, b.x, b.y, b.w, b.h, eraOf(b)]);
  }
  return JSON.stringify([packedEarthReady(), items]); // redraw the cached decal once the art arrives
}

function centerOf(b) {
  const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 1;
  const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 1;
  return { x: b.x + (w - 1) * 0.5, y: b.y + (h - 1) * 0.5, r: Math.max(w, h) * 0.5 };
}

function segmentCrossesWater(state, a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(2, Math.ceil(len * 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (waterAt(state, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return true;
  }
  return false;
}

/**
 * Compute deterministic footpath links between completed buildings.
 * @param {object} state
 * @param {{minTx:number,maxTx:number,minTy:number,maxTy:number}|null} [bounds]
 * @returns {Array<{a:object,b:object,key:string,era:number}>}
 */
export function computeVillageLinks(state, bounds = null) {
  const list = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const live = [];
  for (const b of list) {
    if (!b || b.completed === false) continue;
    if (Number.isFinite(b.hp) && b.hp <= 0) continue;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    live.push(b);
  }
  const links = new Map();
  const idOf = (b, i) => String(b.id ?? b.typeId + ':' + b.x + ',' + b.y);
  const cs = live.map(centerOf);
  const ids = live.map(idOf);
  const eraOf = eraResolver(state);
  for (let i = 0; i < live.length; i++) {
    const bi = live[i];
    const targets = [];
    let nearest = -1, nd = Infinity, hub = -1, hd = Infinity;
    for (let j = 0; j < live.length; j++) {
      if (j === i) continue;
      const bj = live[j];
      if (bi.factionId !== bj.factionId) continue;
      const d = Math.hypot(cs[i].x - cs[j].x, cs[i].y - cs[j].y);
      if (d > MAX_LINK_TILES || d < 0.5) continue;
      if (d < nd || (d === nd && ids[j] < ids[nearest])) { nd = d; nearest = j; }
      if (HUB_TYPES.has(bj.typeId) && (d < hd || (d === hd && ids[j] < ids[hub]))) { hd = d; hub = j; }
    }
    if (nearest >= 0) targets.push(nearest);
    if (hub >= 0 && hub !== nearest && !HUB_TYPES.has(bi.typeId)) targets.push(hub);
    for (const j of targets.slice(0, 2)) {
      if (segmentCrossesWater(state, cs[i], cs[j])) continue;
      const key = ids[i] < ids[j] ? ids[i] + '|' + ids[j] : ids[j] + '|' + ids[i];
      if (links.has(key)) continue;
      const first = ids[i] < ids[j] ? i : j, second = first === i ? j : i;
      links.set(key, { a: live[first], b: live[second], key, era: Math.max(eraOf(bi), eraOf(live[j])) });
    }
  }
  const out = [...links.values()].sort((p, q) => (p.key < q.key ? -1 : 1));
  if (!bounds) return out;
  return out.filter((l) => {
    const a = centerOf(l.a), b = centerOf(l.b);
    return !(Math.max(a.x, b.x) < bounds.minTx || Math.min(a.x, b.x) > bounds.maxTx ||
      Math.max(a.y, b.y) < bounds.minTy || Math.min(a.y, b.y) > bounds.maxTy);
  });
}


/** Per-era plaza palette (0 Stone .. 7 AI): fill, rim (soft outer feather), seam (paving joints / accent). */
export const PLAZA_STYLE = Object.freeze([
  { style: 'hearth', fill: 'rgba(184,152,108,0.42)', rim: 'rgba(170,140,98,0.22)', seam: 'rgba(120,96,62,0.22)' },
  { style: 'hearth', fill: 'rgba(190,156,108,0.44)', rim: 'rgba(176,144,100,0.22)', seam: 'rgba(120,94,60,0.24)' },
  { style: 'forum', fill: 'rgba(228,220,196,0.62)', rim: 'rgba(214,204,178,0.30)', seam: 'rgba(160,148,124,0.50)' },
  { style: 'cobble', fill: 'rgba(160,148,128,0.56)', rim: 'rgba(150,138,118,0.26)', seam: 'rgba(104,94,80,0.42)' },
  { style: 'cobble', fill: 'rgba(156,148,134,0.58)', rim: 'rgba(146,138,124,0.26)', seam: 'rgba(100,92,82,0.42)' },
  { style: 'sett', fill: 'rgba(104,106,110,0.62)', rim: 'rgba(96,98,102,0.28)', seam: 'rgba(60,62,66,0.50)' },
  { style: 'concrete', fill: 'rgba(196,198,200,0.68)', rim: 'rgba(182,184,188,0.30)', seam: 'rgba(240,240,236,0.60)' },
  { style: 'concourse', fill: 'rgba(228,236,242,0.74)', rim: 'rgba(214,224,232,0.32)', seam: 'rgba(34,211,238,0.72)' },
]);

/** Yard margin (tiles) around a footprint: hubs get a wide forum, big (>=3x3) sprites a thin apron so the pad hugs the model. */
export function plazaMargin(typeId, w, h) {
  if (HUB_TYPES.has(typeId)) return 0.5;
  return w * h >= 9 ? 0.12 : 0.3;
}

function liveBuildings(state, bounds) {
  const list = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const eraOf = eraResolver(state);
  const out = [];
  for (const b of list) {
    if (!b || b.completed === false) continue;
    if (Number.isFinite(b.hp) && b.hp <= 0) continue;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    const c = centerOf(b);
    if (bounds && (c.x < bounds.minTx - 4 || c.x > bounds.maxTx + 4 || c.y < bounds.minTy - 4 || c.y > bounds.maxTy + 4)) continue;
    out.push({ b, c, era: eraOf(b) });
  }
  return out;
}

/** Land-only cells of a tile-space rect (tile i spans i-0.5..i+0.5). Water cells are skipped => no spill. */
function landCells(state, x0, y0, x1, y1) {
  const cells = [];
  for (let iy = Math.floor(y0 + 0.5); iy <= Math.ceil(y1 - 0.5); iy++) {
    for (let ix = Math.floor(x0 + 0.5); ix <= Math.ceil(x1 - 0.5); ix++) {
      if (waterAt(state, ix, iy)) continue;
      const ax = Math.max(x0, ix - 0.5), bx = Math.min(x1, ix + 0.5);
      const ay = Math.max(y0, iy - 0.5), by = Math.min(y1, iy + 0.5);
      if (bx - ax > 0.01 && by - ay > 0.01) cells.push({ ax, ay, bx, by });
    }
  }
  return cells;
}

function cellsPath(ctx, proj, cells) {
  ctx.beginPath();
  for (const k of cells) {
    const p = [proj(k.ax, k.ay), proj(k.bx, k.ay), proj(k.bx, k.by), proj(k.ax, k.by)];
    if (p.some((q) => !q)) continue;
    ctx.moveTo(p[0].x, p[0].y); ctx.lineTo(p[1].x, p[1].y); ctx.lineTo(p[2].x, p[2].y); ctx.lineTo(p[3].x, p[3].y); ctx.closePath();
  }
}

/**
 * Compact era-styled yards hugging each building footprint (soft two-layer fill, no outline ring),
 * clipped cell-by-cell to land so nothing ever bleeds onto water. Returns yards drawn.
 */
function scaleAlpha(rgba, f) {
  return rgba.replace(/rgba\(([^)]*),\s*([0-9.]+)\)/, (_m, rgb, al) => 'rgba(' + rgb + ',' + (Number(al) * f).toFixed(3) + ')');
}

/** Deterministic grass tufts + pebbles scattered over the yard rim (no Math.random). */
function scatterRimDetail(ctx, projectTile, state, b, bx0, by0, bx1, by1, m, zoom, era) {
  let sd = 2166136261;
  const key = String(b.id ?? '') + ':' + b.typeId + ':' + b.x + ',' + b.y;
  for (let i = 0; i < key.length; i++) sd = Math.imul(sd ^ key.charCodeAt(i), 16777619);
  const rnd = () => { sd = (sd + 0x6d2b79f5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2, rx = (bx1 - bx0) / 2 + m, ry = (by1 - by0) / 2 + m;
  const count = Math.min(26, Math.round(10 + (rx + ry) * 2));
  for (let i = 0; i < count; i++) {
    const t = rnd() * 6.2832, r = 0.86 + rnd() * 0.42;
    const tx = cx + Math.cos(t) * rx * r, ty = cy + Math.sin(t) * ry * r;
    if (landCells(state, tx - 0.3, ty - 0.3, tx + 0.3, ty + 0.3).length === 0) continue;
    const p = projectTile(tx, ty);
    if (!p) continue;
    if (rnd() < 0.55) {
      ctx.strokeStyle = rnd() < 0.5 ? 'rgba(132,160,84,0.6)' : 'rgba(112,140,70,0.55)';
      ctx.lineWidth = Math.max(0.6, 0.8 * zoom);
      ctx.beginPath();
      for (let k = -1; k <= 1; k++) { ctx.moveTo(p.x + k * 1.2 * zoom, p.y); ctx.lineTo(p.x + k * 2 * zoom, p.y - (2.4 + rnd() * 1.6) * zoom); }
      ctx.stroke();
    } else {
      ctx.fillStyle = era >= 2 ? 'rgba(196,190,176,0.7)' : 'rgba(150,126,92,0.7)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, (0.9 + rnd() * 0.9) * zoom, (0.5 + rnd() * 0.4) * zoom, 0, 0, 6.2832); ctx.fill();
    }
  }
}

/**
 * Ragged rounded outline around a tile-space rect (deterministic), projected: the soft alternative to the
 * cell-by-cell diamond for early-era yards.
 */
function raggedPath(ctx, proj, x0, y0, x1, y1, grow, seed) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2 + grow, ry = (y1 - y0) / 2 + grow;
  const n = 28, ph = (seed & 1023) / 163;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283185, ca = Math.cos(a), sa = Math.sin(a);
    const wob = 1 + 0.07 * Math.sin(a * 3 + ph) + 0.05 * Math.sin(a * 7 + ph * 2.3) + 0.04 * Math.sin(a * 11 + ph * 4.1);
    // superellipse: follows the rectangular footprint without corners
    const q = proj(cx + Math.sign(ca) * Math.sqrt(Math.abs(ca)) * rx * wob, cy + Math.sign(sa) * Math.sqrt(Math.abs(sa)) * ry * wob);
    if (!q) return false;
    if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
  }
  ctx.closePath();
  return true;
}

export function drawVillagePlazas(ctx, state, projectTileRaw, zoom, bounds = null, view = null) {
  if (!ctx || !state || typeof projectTileRaw !== 'function' || !(zoom > 0)) return 0;
  const live = liveBuildings(state, bounds);
  if (live.length === 0) return 0;
  ctx.save();
  let n = 0;
  for (const { b, c, era } of live) {
    // T49: the sprite stands at the footprint-centre height; level the whole yard to it (a terrain-following
    // yard on a stepped site rode up to ~12px above the model and poked out behind it).
    const projectTile = (x, y) => projectTileRaw(x, y, c);
    const st = PLAZA_STYLE[era];
    const hub = HUB_TYPES.has(b.typeId);
    const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 1;
    const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 1;
    const m = plazaMargin(b.typeId, w, h);
    if (view) {
      // A level yard projects to a diamond. Include feathering, scattered grass and stroke widths.
      const p = projectTile(c.x, c.y);
      const extent = ((w + h) * 0.5 + 3 * m) * zoom;
      const rx = HALF_W * extent + 6 * zoom + 2, ry = HALF_H * extent + 6 * zoom + 2;
      if (p && (p.x < -rx || p.y < -ry || p.x > view.viewW + rx || p.y > view.viewH + ry)) continue;
    }
    const bx0 = b.x - 0.5, by0 = b.y - 0.5, bx1 = b.x + w - 0.5, by1 = b.y + h - 0.5;
    const outer = landCells(state, bx0 - m, by0 - m, bx1 + m, by1 + m);
    if (outer.length === 0) continue;
    const inner = landCells(state, bx0 - m * 0.45, by0 - m * 0.45, bx1 + m * 0.45, by1 + m * 0.45);
    // W3: soft multi-pass feathered edge (dirt -> grass) so the yard melts into the terrain, no hard diamond.
    const soft = era <= 4;
    if (soft) {
      // feathered ragged yard, clipped to land; Stone/Bronze use the packed-earth art
      const seed = hashStr(String(b.id ?? '') + b.typeId + b.x + ',' + b.y);
      const earth = era <= 1 ? packedEarthPattern(ctx, projectTileRaw(0, 0, c), zoom) : null;
      ctx.save();
      cellsPath(ctx, projectTile, landCells(state, bx0 - m * 3, by0 - m * 3, bx1 + m * 3, by1 + m * 3));
      ctx.clip();
      for (const [grow, alpha, paint] of [[m * 1.7, 0.14, st.rim], [m * 1.2, 0.24, st.rim], [m * 0.8, 0.3, st.fill], [m * 0.4, 0.45, st.fill]]) {
        if (!raggedPath(ctx, projectTile, bx0, by0, bx1, by1, grow, seed)) continue;
        ctx.globalAlpha = earth ? alpha * 1.25 : 1;
        ctx.fillStyle = earth || scaleAlpha(paint, 0.6);
        ctx.fill();
      }
      ctx.restore();
      if (zoom >= 0.3) scatterRimDetail(ctx, projectTile, state, b, bx0, by0, bx1, by1, m, zoom, era);
    } else {
      cellsPath(ctx, projectTile, outer);
      ctx.fillStyle = st.rim; ctx.fill();
      cellsPath(ctx, projectTile, inner);
      ctx.fillStyle = st.fill; ctx.fill();
    }
    if (era >= 2 && zoom >= 0.35 && inner.length) {
      ctx.strokeStyle = st.seam;
      ctx.lineWidth = (st.style === 'concourse' ? 1.2 : 0.7) * zoom;
      ctx.beginPath();
      for (const k of inner) {
        const a = projectTile(k.ax, k.ay), bb = projectTile(k.bx, k.ay), d = projectTile(k.ax, k.by);
        if (!a || !bb || !d) continue;
        ctx.moveTo(a.x, a.y); ctx.lineTo(bb.x, bb.y);
        ctx.moveTo(a.x, a.y); ctx.lineTo(d.x, d.y);
      }
      ctx.stroke();
      if (st.style === 'concourse' && HUB_TYPES.has(b.typeId)) { // crisp (hubs only: a second cyan ring around a 3x3 hangar read as a giant double border) thin cyan inlay along the yard's inner edge
        const q = [projectTile(bx0 - m * 0.2, by0 - m * 0.2), projectTile(bx1 + m * 0.2, by0 - m * 0.2),
          projectTile(bx1 + m * 0.2, by1 + m * 0.2), projectTile(bx0 - m * 0.2, by1 + m * 0.2)];
        if (q.every(Boolean) && inner.length >= 4) {
          ctx.lineWidth = 0.9 * zoom; ctx.strokeStyle = 'rgba(34,211,238,0.72)';
          ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x, q[i].y); ctx.closePath(); ctx.stroke();
        }
      }
    }
    n++;
  }
  ctx.restore();
  return n;
}

/** Era walkway materials: feather (soft edge), core (surface), seam (centerline/joint accent). */
function pathStyle(era) {
  if (era >= 7) return { feather: 'rgba(210,222,232,0.20)', core: 'rgba(226,234,240,0.88)', seam: 'rgba(34,211,238,0.85)', w: 6.5, joint: false };
  if (era === 6) return { feather: 'rgba(190,192,196,0.28)', core: 'rgba(58,62,70,0.90)', seam: 'rgba(230,230,226,0.55)', w: 7, joint: false };
  if (era === 5) return { feather: 'rgba(80,82,86,0.22)', core: 'rgba(92,94,98,0.88)', seam: 'rgba(50,52,56,0.45)', w: 6.5, joint: true };
  if (era >= 3) return { feather: 'rgba(150,138,118,0.24)', core: 'rgba(168,156,136,0.84)', seam: 'rgba(100,90,76,0.40)', w: 6.5, joint: true };
  if (era === 2) return { feather: 'rgba(224,214,190,0.26)', core: 'rgba(230,222,200,0.88)', seam: 'rgba(160,148,124,0.45)', w: 6.5, joint: true };
  return { feather: 'rgba(196,164,116,0.22)', core: 'rgba(190,158,108,0.62)', seam: 'rgba(214,182,128,0.28)', w: 6, joint: false };
}

/**
 * Draw plazas + footpaths. `projectTile(tx, ty)` returns `{x, y}` screen px.
 * Optional decal view records any on-screen geometry, including plazas without links.
 * Footpaths never cross water (links are rejected if the segment touches a water tile).
 */
export function drawVillageFootpaths(ctx, state, projectTile, zoom, bounds = null, view = null) {
  if (!ctx || !state || typeof projectTile !== 'function' || !(zoom > 0)) return 0;
  const plazas = drawVillagePlazas(ctx, state, projectTile, zoom, bounds, view);
  if (view) view.drawn = plazas > 0;
  const links = computeVillageLinks(state, bounds);
  if (links.length === 0) return 0;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const link of links) {
    const ca = centerOf(link.a), cb = centerOf(link.b);
    const dx = cb.x - ca.x, dy = cb.y - ca.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    const ux = dx / len, uy = dy / len;
    const inset = (r) => Math.min(len * 0.35, r + 0.15);
    const sa = { x: ca.x + ux * inset(ca.r), y: ca.y + uy * inset(ca.r) };
    const sb = { x: cb.x - ux * inset(cb.r), y: cb.y - uy * inset(cb.r) };
    const bend = (((hashStr(link.key) & 255) / 255) - 0.5) * (link.era >= 5 ? 0.15 : 0.6);
    const mid = { x: (sa.x + sb.x) / 2 - uy * bend, y: (sa.y + sb.y) / 2 + ux * bend };
    if (waterAt(state, mid.x, mid.y)) continue;
    const pa = projectTile(sa.x, sa.y), pm = projectTile(mid.x, mid.y), pb = projectTile(sb.x, sb.y);
    if (!pa || !pb || !pm) continue;
    const era = link.era;
    const st = pathStyle(era);
    const cx = pm.x * 2 - (pa.x + pb.x) / 2, cy = pm.y * 2 - (pa.y + pb.y) / 2;
    const path = () => { ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.quadraticCurveTo(cx, cy, pb.x, pb.y); };
    const w = st.w * zoom;
    if (view) {
      // A quadratic curve stays inside the convex hull of its endpoints and control point.
      const pad = w + 2;
      if (Math.max(pa.x, cx, pb.x) < -pad || Math.min(pa.x, cx, pb.x) > view.viewW + pad ||
          Math.max(pa.y, cy, pb.y) < -pad || Math.min(pa.y, cy, pb.y) > view.viewH + pad) continue;
      view.drawn = true;
    }
    const earth = era <= 1 ? packedEarthPattern(ctx, projectTile(0, 0), zoom) : null;
    if (earth) {
      // three wandering passes of different width give a worn, irregular edge
      const h = hashStr(link.key);
      ctx.strokeStyle = earth;
      for (const [wide, alpha, k] of [[1.8, 0.22, 0], [1.25, 0.35, 1], [0.7, 0.6, 2]]) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = w * wide;
        ctx.beginPath();
        for (let i = 0; i <= 14; i++) {
          const t = i / 14, u = 1 - t;
          const off = Math.sin(i * 2.1 + k * 2.4 + (h & 63)) * 1.3 * zoom * Math.sin(t * 3.14159);
          const x = u * u * pa.x + 2 * u * t * cx + t * t * pb.x + off;
          const y = u * u * pa.y + 2 * u * t * cy + t * t * pb.y + off * 0.5;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else {
      path(); ctx.strokeStyle = st.feather; ctx.lineWidth = w * 1.5; ctx.stroke();
      path(); ctx.strokeStyle = st.core; ctx.lineWidth = w; ctx.stroke();
    }
    if (zoom >= 0.4 && (era >= 6 || st.joint)) {
      if (era >= 6) {
        path(); ctx.strokeStyle = st.seam; ctx.lineWidth = (era >= 7 ? 1.1 : 0.8) * zoom;
        if (era === 6 && ctx.setLineDash) ctx.setLineDash([4 * zoom, 4 * zoom]);
        ctx.stroke();
        if (ctx.setLineDash) ctx.setLineDash([]);
      } else {
        const cnt = Math.max(2, Math.round(Math.hypot(pb.x - pa.x, pb.y - pa.y) / (9 * zoom)));
        ctx.strokeStyle = st.seam; ctx.lineWidth = 0.8 * zoom;
        ctx.beginPath();
        for (let k = 1; k < cnt; k++) {
          const t = k / cnt, u = 1 - t;
          const x = u * u * pa.x + 2 * u * t * cx + t * t * pb.x;
          const y = u * u * pa.y + 2 * u * t * cy + t * t * pb.y;
          ctx.moveTo(x - 2 * zoom, y + 1 * zoom); ctx.lineTo(x + 2 * zoom, y - 1 * zoom);
        }
        ctx.stroke();
      }
    }
  }
  ctx.restore();
  return links.length;
}
