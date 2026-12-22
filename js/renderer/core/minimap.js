/**
 * Minimap: isometric overview of the map (terrain, water, towns, industries, rail, road),
 * vehicle dots, and the camera viewport rectangle. Click/drag to move the camera.
 */
import { collectLinks, linkColour, linkWidth } from '../overlays/linkOverlay.js';
import { MINIMAP } from './palette.js';
import { HALF_W } from './iso.js';
import { metroData } from '../transport/metro.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { CIV_BUILDING_BY_ID } from '../../config/civ/civUnits.js';
import { isUnitStealthedTo } from '../../simulation/civ/combat/civNaval.js';

const PLAYER_FACTION_ID = 1;
const CIV_FACTION_DEFAULT_COLORS = Object.freeze({
  1: '#3b82f6',
  2: '#ef4444',
  3: '#10b981',
  4: '#f59e0b',
  5: '#a855f7',
  6: '#06b6d4',
  player: '#3b82f6',
  blue: '#3b82f6',
  red: '#ef4444',
  green: '#10b981',
  amber: '#f59e0b',
});

function resolveCivFactionColor(factionId, factionMap) {
  const f = factionMap.get(factionId);
  if (f && typeof f.color === 'string' && f.color) return f.color;
  if (factionId != null && CIV_FACTION_DEFAULT_COLORS[factionId]) return CIV_FACTION_DEFAULT_COLORS[factionId];
  if (typeof factionId === 'string') {
    const k = factionId.toLowerCase();
    if (CIV_FACTION_DEFAULT_COLORS[k]) return CIV_FACTION_DEFAULT_COLORS[k];
  }
  return '#e2e8f0';
}

function drawMinimapWonderStar(ctx, cx, cy, r) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const ang = (i * Math.PI) / 4 - Math.PI / 2;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.strokeStyle = '#fffbeb';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();
}

/** Compute the isometric diamond transform parameters `{ s, ox, oy }` for a minimap canvas. */
export function minimapTransform(mapW, mapH, canvasW, canvasH) {
  const w = Math.max(1, Number(mapW) || 1);
  const h = Math.max(1, Number(mapH) || 1);
  const cw = Math.max(1, Number(canvasW) || 1);
  const ch = Math.max(1, Number(canvasH) || 1);
  const s = Math.min(cw / (w + h), (ch * 2) / (w + h));
  const ox = cw / 2 - ((w - h) * s) / 2;
  const oy = ch / 2 - ((w + h) * s) / 4;
  return { s, ox, oy };
}

/** Project tile coordinates `(x, y)` onto minimap canvas pixel coordinates using the isometric diamond transform. */
export function tileToMinimapPx(x, y, mapW, mapH, canvasW, canvasH) {
  const { s, ox, oy } = minimapTransform(mapW, mapH, canvasW, canvasH);
  return {
    x: ox + (x - y) * s,
    y: oy + (x + y) * (s / 2),
  };
}

/** Resolve packed minimap color for Phase C city buildings (utility/heat, RCO, industrial). */
function cityBuildingMinimapColor(b) {
  if (!b || !b.buildingId) return null;
  if (b.buildingId === 'construction_office' || b.buildingId === 'rail_construction_office') return PACKED.rco;
  const spec = CITY_BUILDING_BY_ID[b.buildingId];
  const cat = b.category || (spec && spec.category);
  if (
    cat === 'utilities' || cat === 'utility' ||
    b.buildingId === 'heating_plant' || b.buildingId === 'district_heating_plant' ||
    b.buildingId === 'coal_power_plant' || (spec && spec.heatingCapacity > 0)
  ) {
    return PACKED.utility;
  }
  if (cat === 'industrial' || cat === 'industry') return PACKED.cityIndustrial;
  return null;
}

/**
 * Parse #rrggbb into packed ABGR (little-endian ImageData uint32).
 * @param {string} hex
 * @returns {number}
 */
function packColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0xff << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | ((n >> 16) & 255);
}

/** W7i: per-frame time budget for the minimap base pass. */
const MM_BUDGET_MS = 3;
const PACKED = Object.fromEntries(Object.entries(MINIMAP).map(([k, v]) => [k, packColor(v)]));

export class Minimap {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {import('./renderer.js').Renderer} renderer
   */
  constructor(canvas, renderer) {
    this.canvas = canvas;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    this.renderer = renderer;
    this.base = document.createElement('canvas');
    this.lastBase = -Infinity;
    this.dragging = false;
    this.lens = 'default';
    this.lensOverlayDraw = null;
    this.alertHitTest = null;
    canvas.addEventListener('pointerdown', (e) => { this.dragging = true; canvas.setPointerCapture(e.pointerId); this.jump(e); });
    canvas.addEventListener('pointermove', (e) => { if (this.dragging) this.jump(e); });
    canvas.addEventListener('pointerup', () => { this.dragging = false; });
    canvas.addEventListener('pointercancel', () => { this.dragging = false; });
    canvas.addEventListener('lostpointercapture', () => { this.dragging = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Scale/offset of the iso projection into the minimap canvas. */
  layout() {
    const m = this.renderer.game.state.map;
    const { s, ox, oy } = minimapTransform(m.width, m.height, this.canvas.width, this.canvas.height);
    return { s, ox, oy, m };
  }

  /**
   * Move the camera to the clicked map point.
   * @param {PointerEvent} e
   */
  jump(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    const mx = ((e.clientX - rect.left) * this.canvas.width) / rect.width;
    const my = ((e.clientY - rect.top) * this.canvas.height) / rect.height;
    if (this.alertHitTest) {
      const st = this.renderer.game.state;
      const hit = this.alertHitTest(st, this.lens, mx, my, this.canvas.width, this.canvas.height);
      if (hit) {
        this.renderer.camera.centerOn(hit.x, hit.y);
        return;
      }
    }
    const { s, ox, oy } = this.layout();
    const a = (mx - ox) / s, b = (2 * (my - oy)) / s; // a = x - y, b = x + y
    this.renderer.camera.centerOn((a + b) / 2, (b - a) / 2);
  }

  /**
   * Rebuild the per-tile colour image. W7i: the per-tile pass is sliced over frames (MM_BUDGET_MS per
   * frame) into a persistent ImageData; the base is uploaded once when the pass completes, so the
   * settled image is identical and no single frame pays the ~50-100 ms full-map loop.
   * @param {boolean} [sync] run the whole pass now (tests / one-off callers)
   */
  rebuildBase(sync = false) {
    const state = this.renderer.game.state;
    const m = state.map;
    if (!this._job) {
      if (this.base.width !== m.width || this.base.height !== m.height) {
        this.base.width = m.width;
        this.base.height = m.height;
      }
      const bctx = /** @type {CanvasRenderingContext2D} */ (this.base.getContext('2d'));
      if (!this._img || this._img.width !== m.width || this._img.height !== m.height) {
        this._img = bctx.createImageData(m.width, m.height);
        this._px = new Uint32Array(this._img.data.buffer);
      }
      this._job = { i: 0, m, bctx };
    }
    const job = this._job;
    const t0 = sync ? -Infinity : performance.now();
    const { tiles } = job.m, px = this._px, n = tiles.length;
    let i = job.i;
    while (i < n) {
      const t = tiles[i];
      const b = t.building;
      let c;
      if (b && b.type === 'station' && b.kind === 'airport') c = b.part === 'runway' || b.part === 'runwayDep' ? PACKED.runway : PACKED.apron;
      else if (b && b.type === 'depot' && b.kind === 'air') c = PACKED.apron;
      else if (b && b.type === 'city') c = cityBuildingMinimapColor(b) || PACKED.house;
      else if (b) c = PACKED[b.type] || PACKED.house;
      else if (t.bridgeDeck !== undefined) c = PACKED.viaduct;
      else if (t.rail) c = PACKED.rail;
      else if (t.road) c = t.avenue === 1 ? PACKED.avenue : t.avenue === 2 ? PACKED.avenue2 : PACKED.road;
      else c = PACKED[t.terrain] || PACKED.grass;
      px[i] = c;
      i++;
      if ((i & 4095) === 0 && performance.now() - t0 > MM_BUDGET_MS) break;
    }
    job.i = i;
    if (i >= n) {
      job.bctx.putImageData(this._img, 0, 0);
      this._job = null;
      this._key = null; // base terrain changed: repaint
    }
  }

  /**
   * Draw the minimap. Base terrain is refreshed at most every second.
   * @param {number} now ms timestamp
   */
  draw(now) {
    if (!this._job && now - this.lastBase > 1000) {
      this.lastBase = now;
      this.rebuildBase();
    } else if (this._job) this.rebuildBase();
    // base still being built: keep drawing the previous base image (viewport rect stays live)
    const { ctx, canvas } = this;
    const { s, ox, oy, m } = this.layout();
    // PF2: skip the repaint when everything it shows is unchanged (paused sim, still camera). The key
    // covers the sim tick, camera, canvas size and the overlay flags; the base is rebuilt above.
    const R = this.renderer, cam = R.camera, st = R.game.state;
    const colorGradeOn = R.overlay?.colorGradeEnabled !== false;
    const rawEmissive = colorGradeOn ? Number(R.colorGrade?.emissiveStrength) : 0;
    const emissive = Number.isFinite(rawEmissive) ? Math.max(0, Math.min(1, rawEmissive)) : 0;
    const pings = R.overlay && Array.isArray(R.overlay.mapPings) ? R.overlay.mapPings : null;
    const hasPings = !!(pings && pings.length > 0);
    const reduceMotion = isReduceMotion();
    const splineSegs = Array.isArray(st.splineNet?.segments) ? st.splineNet.segments : null;
    const splineVehs = Array.isArray(st.splineNet?.vehicles) ? st.splineNet.vehicles : null;
    const civBlds = Array.isArray(st.civBuildings) ? st.civBuildings : null;
    const civUnits = Array.isArray(st.civUnits) ? st.civUnits : null;
    const unifiedCrafts = Array.isArray(st.civRts?.unifiedCrafts) ? st.civRts.unifiedCrafts : null;
    const key = [st.tick, cam.x, cam.y, cam.zoom, cam.viewW, cam.viewH, canvas.width, canvas.height,
      R.showMetro ? 1 : 0, R.showLinks ? 1 : 0, R.linkCargos, this.lens, this.base.width,
      pings ? pings.length : 0, reduceMotion ? 1 : 0, Math.round(emissive * 10),
      splineSegs ? splineSegs.length : 0, splineVehs ? splineVehs.length : 0,
      civBlds ? civBlds.length : 0, civUnits ? civUnits.length : 0,
      unifiedCrafts ? unifiedCrafts.length : 0].join('|');
    // the key misses edits made while paused (tick unchanged): repaint at least every 250 ms
    // bypass repaint skip while mapPings are active so ping pulses animate smoothly (unless reduceMotion is on)
    if ((!hasPings || reduceMotion) && key === this._key && st === this._state && now - this._paintT < 250) return;
    this._key = key; this._state = st; this._paintT = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(s, s / 2, -s, s / 2, ox, oy);
    ctx.drawImage(this.base, -0.5, -0.5);
    // Isometric perimeter hairline & time-of-day night radar tint (in screen space before vehicles/pings/reticle)
    if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
      const mw = m.width;
      const mh = m.height;
      const traceDiamond = () => {
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + mw * s, oy + (mw * s) / 2);
        ctx.lineTo(ox + (mw - mh) * s, oy + ((mw + mh) * s) / 2);
        ctx.lineTo(ox - mh * s, oy + (mh * s) / 2);
        if (typeof ctx.closePath === 'function') ctx.closePath();
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (emissive > 0.15 && typeof ctx.fill === 'function') {
        traceDiamond();
        ctx.fillStyle = `rgba(14, 24, 48, ${+(emissive * 0.36).toFixed(3)})`;
        ctx.fill();
      }
      if (typeof ctx.stroke === 'function') {
        traceDiamond();
        ctx.strokeStyle = 'rgba(224, 161, 43, 0.24)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.setTransform(s, s / 2, -s, s / 2, ox, oy);
    }
    // metro lines (tunnel tiles) when the metro overlay is on
    if (this.renderer.showMetro) {
      const state = this.renderer.game.state, m = state.map;
      const md = metroData(state);
      if (md) {
        ctx.lineWidth = 1.2;
        ctx.globalAlpha = 0.9;
        for (const e of md.edges) {
          ctx.strokeStyle = e.color;
          ctx.beginPath();
          ctx.moveTo(e.a % m.width + 0.5, Math.floor(e.a / m.width) + 0.5);
          ctx.lineTo(e.b % m.width + 0.5, Math.floor(e.b / m.width) + 0.5);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
    // link graph overlay (hotkey ,): one line per link between station tiles, usage colours
    if (this.renderer.showLinks) {
      const state = this.renderer.game.state, m = state.map;
      const pos = new Map();
      for (const st of state.stations || []) pos.set(st.id, st);
      ctx.lineCap = 'round';
      for (const l of collectLinks(state, { cargos: this.renderer.linkCargos })) {
        const p = pos.get(l.a), q = pos.get(l.b);
        if (!p || !q) continue;
        ctx.strokeStyle = linkColour(l.usage);
        ctx.lineWidth = Math.max(1, linkWidth(l.cap) * 0.6);
        ctx.beginPath();
        ctx.moveTo(p.x + 0.5, p.y + 0.5);
        ctx.lineTo(q.x + 0.5, q.y + 0.5);
        ctx.stroke();
      }
    }
    // vehicles: subtle dark contrast halo behind bright dot
    const vehicles = this.renderer.game.state.vehicles || [];
    const haloPad = 0.45;
    ctx.fillStyle = 'rgba(14, 13, 11, 0.85)';
    for (const v of vehicles) {
      if (v.state === 'depot') continue;
      ctx.fillRect(v.tx - 0.5 - haloPad, v.ty - 0.5 - haloPad, 1.2 + haloPad * 2, 1.2 + haloPad * 2);
    }
    ctx.fillStyle = MINIMAP.vehicle;
    for (const v of vehicles) {
      if (v.state === 'depot') continue;
      ctx.fillRect(v.tx - 0.5, v.ty - 0.5, 1.2, 1.2);
    }
    // Layer 2 spline network segments (roads, rails, bridges)
    if (splineSegs && splineSegs.length > 0 && typeof ctx.beginPath === 'function') {
      const nodeMap = new Map();
      const rawNodes = st.splineNet?.nodes;
      if (Array.isArray(rawNodes)) {
        for (let i = 0; i < rawNodes.length; i++) {
          const nd = rawNodes[i];
          if (nd && nd.id != null) nodeMap.set(nd.id, nd);
        }
      } else if (rawNodes && typeof rawNodes === 'object') {
        for (const k of Object.keys(rawNodes)) {
          const nd = rawNodes[k];
          if (nd) nodeMap.set(nd.id ?? k, nd);
        }
      }
      ctx.lineCap = 'round';
      for (let i = 0; i < splineSegs.length; i++) {
        const seg = splineSegs[i];
        if (!seg) continue;
        const pts = Array.isArray(seg.points) ? seg.points : (Array.isArray(seg.samples) ? seg.samples : null);
        ctx.beginPath();
        if (pts && pts.length >= 2) {
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
        } else if (seg.p0 && seg.p1) {
          ctx.moveTo(seg.p0.x, seg.p0.y);
          ctx.lineTo(seg.p1.x, seg.p1.y);
        } else if (Number.isFinite(seg.x0) && Number.isFinite(seg.y0) && Number.isFinite(seg.x1) && Number.isFinite(seg.y1)) {
          ctx.moveTo(seg.x0, seg.y0);
          ctx.lineTo(seg.x1, seg.y1);
        } else {
          const a = nodeMap.get(seg.fromNodeId ?? seg.a);
          const b = nodeMap.get(seg.toNodeId ?? seg.b);
          if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(b.x)) continue;
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        const isBridge = Boolean(seg.isBridge || seg.elevated);
        const isRail = seg.kind === 'rail' || seg.type === 'rail';
        ctx.strokeStyle = isBridge
          ? 'rgba(34, 211, 238, 0.92)'
          : isRail
            ? 'rgba(251, 191, 36, 0.86)'
            : 'rgba(214, 195, 165, 0.72)';
        ctx.lineWidth = isBridge ? 1.55 : isRail ? 1.25 : 0.95;
        ctx.stroke();
      }
    }

    // Layer 2 spline vehicles (trains, buses, trucks, cars)
    if (splineVehs && splineVehs.length > 0) {
      for (let i = 0; i < splineVehs.length; i++) {
        const sv = splineVehs[i];
        if (!sv) continue;
        const vx = Number.isFinite(sv.x) ? sv.x : Number(sv.tx);
        const vy = Number.isFinite(sv.y) ? sv.y : Number(sv.ty);
        if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
        const isRail = sv.kind === 'rail' || sv.vehicleType === 'train';
        ctx.fillStyle = 'rgba(14, 13, 11, 0.85)';
        ctx.fillRect(vx - 0.95, vy - 0.95, 1.9, 1.9);
        ctx.fillStyle = isRail ? '#f5c451' : '#4ade80';
        ctx.fillRect(vx - 0.6, vy - 0.6, 1.2, 1.2);
      }
    }

    // Civ-RTS faction lookup (shared by buildings, units & unifiedCrafts)
    let civFactionMap = null;
    if ((civBlds && civBlds.length > 0) || (civUnits && civUnits.length > 0) || (unifiedCrafts && unifiedCrafts.length > 0)) {
      civFactionMap = new Map();
      const flist = Array.isArray(st.civFactions) ? st.civFactions : [];
      for (let i = 0; i < flist.length; i++) {
        if (flist[i]) civFactionMap.set(flist[i].id, flist[i]);
      }
    }

    // Dynamic viewer faction ID (player faction)
    const viewerFactionId = (Array.isArray(st.civFactions) ? st.civFactions.find((f) => f && f.isPlayer)?.id : null) ?? PLAYER_FACTION_ID;

    // Civ-RTS buildings (centered on footprint in tile space; Wonders deferred to crisp screen space)
    const wonderSpots = [];
    if (civBlds && civBlds.length > 0 && civFactionMap) {
      for (let i = 0; i < civBlds.length; i++) {
        const b = civBlds[i];
        if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
        const bx0 = Number(b.x);
        const by0 = Number(b.y);
        if (!Number.isFinite(bx0) || !Number.isFinite(by0)) continue;
        const bx = bx0 + (Number(b.w) || 2) * 0.5;
        const by = by0 + (Number(b.h) || 2) * 0.5;
        const def = CIV_BUILDING_BY_ID[b.typeId];
        const isWonder = Boolean(def?.isWonder || def?.category === 'wonder' || String(b.typeId || '').startsWith('wonder_'));
        if (isWonder) {
          wonderSpots.push({ x: bx, y: by });
          continue;
        }
        const sz = b.typeId === 'civic_center' ? 2.4 : 1.65;
        ctx.fillStyle = 'rgba(14, 13, 11, 0.82)';
        ctx.fillRect(bx - sz * 0.5 - 0.35, by - sz * 0.5 - 0.35, sz + 0.7, sz + 0.7);
        ctx.fillStyle = resolveCivFactionColor(b.factionId, civFactionMap);
        ctx.fillRect(bx - sz * 0.5, by - sz * 0.5, sz, sz);
      }
    }

    // Civ-RTS units (respecting isUnitStealthedTo for enemy submerged submarines)
    if (civUnits && civUnits.length > 0 && civFactionMap) {
      for (let i = 0; i < civUnits.length; i++) {
        const u = civUnits[i];
        if (!u || u.action === 'dead' || (u.hp !== undefined && u.hp <= 0)) continue;
        if (u.factionId !== viewerFactionId && u.factionId !== 'player' && isUnitStealthedTo(u, viewerFactionId, st)) continue;
        const ux = Number(u.x);
        const uy = Number(u.y);
        if (!Number.isFinite(ux) || !Number.isFinite(uy)) continue;
        ctx.fillStyle = 'rgba(14, 13, 11, 0.75)';
        ctx.fillRect(ux - 0.85, uy - 0.85, 1.7, 1.7);
        ctx.fillStyle = resolveCivFactionColor(u.factionId, civFactionMap);
        ctx.fillRect(ux - 0.55, uy - 0.55, 1.1, 1.1);
      }
    }

    // viewport rectangle: world-screen -> minimap is a uniform scale k = s / HALF_W
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // Crisp screen-space World Wonder stars
    if (wonderSpots.length > 0 && typeof ctx.beginPath === 'function') {
      for (let i = 0; i < wonderSpots.length; i++) {
        const w = wonderSpots[i];
        const px = ox + (w.x - w.y) * s;
        const py = oy + (w.x + w.y) * (s / 2);
        drawMinimapWonderStar(ctx, px, py, 4.2);
      }
    }

    // Crisp screen-space Unified Air & Naval Crafts (planes as diamonds, ships as hulls)
    if (unifiedCrafts && unifiedCrafts.length > 0 && civFactionMap) {
      for (let i = 0; i < unifiedCrafts.length; i++) {
        const c = unifiedCrafts[i];
        if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
        const px = ox + (c.x - c.y) * s;
        const py = oy + (c.x + c.y) * (s / 2);
        const isAir = c.domain === 'air' || c.craftType === 'cargo_plane' || c.craftType === 'fighter_jet';
        ctx.fillStyle = resolveCivFactionColor(c.factionId, civFactionMap);
        if (isAir && typeof ctx.beginPath === 'function') {
          ctx.beginPath();
          ctx.moveTo(px, py - 2.8);
          ctx.lineTo(px + 2.8, py);
          ctx.lineTo(px, py + 2.8);
          ctx.lineTo(px - 2.8, py);
          if (typeof ctx.closePath === 'function') ctx.closePath();
          if (typeof ctx.fill === 'function') ctx.fill();
          if (typeof ctx.stroke === 'function') {
            ctx.strokeStyle = '#f8fafc';
            ctx.lineWidth = 0.75;
            ctx.stroke();
          }
        } else {
          ctx.fillRect(px - 2.3, py - 1.3, 4.6, 2.6);
          if (typeof ctx.strokeRect === 'function') {
            ctx.strokeStyle = '#bae6fd';
            ctx.lineWidth = 0.65;
            ctx.strokeRect(px - 2.3, py - 1.3, 4.6, 2.6);
          }
        }
      }
    }
    if (this.lensOverlayDraw) this.lensOverlayDraw(ctx, st, this.lens, canvas.width, canvas.height, st.tick);
    // pulsing multiplayer map_ping beacons
    if (hasPings) {
      const nowMs = Date.now();
      ctx.save();
      for (let i = 0; i < pings.length; i++) {
        const ping = pings[i];
        if (!ping || !Number.isFinite(ping.x) || !Number.isFinite(ping.y)) continue;
        if (Number.isFinite(ping.expiresAt) && nowMs > ping.expiresAt) continue;
        const px = ox + (ping.x - ping.y) * s;
        const py = oy + (ping.x + ping.y) * (s / 2);
        const colour = ping.colour || ping.color || '#38bdf8';
        const createdAt = Number.isFinite(ping.createdAt) ? ping.createdAt : nowMs;
        const remain = Number.isFinite(ping.expiresAt) ? ping.expiresAt - nowMs : 10000;
        const fade = remain < 800 ? Math.max(0, remain / 800) : 1;
        if (reduceMotion) {
          ctx.globalAlpha = 0.72 * fade;
          ctx.strokeStyle = colour;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(px, py, 6.5, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const phase = (Math.max(0, nowMs - createdAt) % 1200) / 1200;
          ctx.globalAlpha = (1 - phase) * 0.9 * fade;
          ctx.strokeStyle = colour;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(px, py, 3 + phase * 8, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.globalAlpha = fade;
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.arc(px, py, 2.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // Miniature brushed-brass N compass indicator in top-left dead space (x: 11, y: 12)
    if (typeof ctx.save === 'function') ctx.save();
    if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
      ctx.strokeStyle = 'rgba(224, 161, 43, 0.78)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(8, 13);
      ctx.lineTo(11, 5);
      ctx.lineTo(14, 13);
      ctx.moveTo(11, 5);
      ctx.lineTo(11, 12);
      ctx.stroke();
    }
    if (typeof ctx.fillText === 'function') {
      ctx.fillStyle = 'rgba(224, 161, 43, 0.78)';
      ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('N', 11, 14);
    }
    if (typeof ctx.restore === 'function') ctx.restore();

    const r = this.renderer.camera.worldRect(0);
    const k = s / HALF_W;
    const vx = Math.round(ox + r.x0 * k) + 0.5;
    const vy = Math.round(oy + r.y0 * k) + 0.5;
    const vw = Math.round((r.x1 - r.x0) * k);
    const vh = Math.round((r.y1 - r.y0) * k);
    if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.fill === 'function') {
      ctx.fillStyle = 'rgba(224, 161, 43, 0.09)';
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(vx + vw, vy);
      ctx.lineTo(vx + vw, vy + vh);
      ctx.lineTo(vx, vy + vh);
      if (typeof ctx.closePath === 'function') ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(14, 13, 11, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeRect(vx, vy, vw, vh);
    ctx.strokeStyle = MINIMAP.viewport || '#f5c451';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(vx, vy, vw, vh);
    const bl = Math.min(4, Math.max(0, Math.floor(Math.min(vw, vh) / 2)));
    if (bl > 0 && typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
      const x2 = vx + vw;
      const y2 = vy + vh;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(vx, vy + bl);
      ctx.lineTo(vx, vy);
      ctx.lineTo(vx + bl, vy);
      ctx.moveTo(x2 - bl, vy);
      ctx.lineTo(x2, vy);
      ctx.lineTo(x2, vy + bl);
      ctx.moveTo(x2, y2 - bl);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x2 - bl, y2);
      ctx.moveTo(vx + bl, y2);
      ctx.lineTo(vx, y2);
      ctx.lineTo(vx, y2 - bl);
      ctx.stroke();
    }
  }
}
