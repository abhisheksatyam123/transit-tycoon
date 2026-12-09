/**
 * Minimap: isometric overview of the map (terrain, water, towns, industries, rail, road),
 * vehicle dots, and the camera viewport rectangle. Click/drag to move the camera.
 */
import { collectLinks, linkColour, linkWidth } from './layers/linkOverlay.js';
import { MINIMAP } from './palette.js';
import { HALF_W } from './iso.js';
import { metroData } from './layers/metro.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { isReduceMotion } from './vehicleFx.js';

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
    const key = [st.tick, cam.x, cam.y, cam.zoom, cam.viewW, cam.viewH, canvas.width, canvas.height,
      R.showMetro ? 1 : 0, R.showLinks ? 1 : 0, R.linkCargos, this.lens, this.base.width,
      pings ? pings.length : 0, reduceMotion ? 1 : 0, Math.round(emissive * 10)].join('|');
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
    // viewport rectangle: world-screen -> minimap is a uniform scale k = s / HALF_W
    ctx.setTransform(1, 0, 0, 1, 0, 0);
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
