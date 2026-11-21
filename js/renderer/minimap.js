/**
 * Minimap: isometric overview of the map (terrain, water, towns, industries, rail, road),
 * vehicle dots, and the camera viewport rectangle. Click/drag to move the camera.
 */
import { collectLinks, linkColour, linkWidth } from './layers/linkOverlay.js';
import { MINIMAP } from './palette.js';
import { HALF_W } from './iso.js';
import { metroData } from './layers/metro.js';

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
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Scale/offset of the iso projection into the minimap canvas. */
  layout() {
    const m = this.renderer.game.state.map;
    const cw = this.canvas.width, ch = this.canvas.height;
    const s = Math.min(cw / (m.width + m.height), (ch * 2) / (m.width + m.height));
    const ox = cw / 2 - ((m.width - m.height) * s) / 2;
    const oy = ch / 2 - ((m.width + m.height) * s) / 4;
    return { s, ox, oy, m };
  }

  /**
   * Move the camera to the clicked map point.
   * @param {PointerEvent} e
   */
  jump(e) {
    const rect = this.canvas.getBoundingClientRect();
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
      if (b && b.type === 'landmark') c = PACKED.landmark;
      else if (b && b.type === 'station' && b.kind === 'airport') c = b.part === 'runway' || b.part === 'runwayDep' ? PACKED.runway : PACKED.apron;
      else if (b && b.type === 'depot' && b.kind === 'air') c = PACKED.apron;
      else if (b) c = PACKED[b.type] || PACKED.house;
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
    const { s, ox, oy } = this.layout();
    // PF2: skip the repaint when everything it shows is unchanged (paused sim, still camera). The key
    // covers the sim tick, camera, canvas size and the overlay flags; the base is rebuilt above.
    const R = this.renderer, cam = R.camera, st = R.game.state;
    const key = [st.tick, cam.x, cam.y, cam.zoom, cam.viewW, cam.viewH, canvas.width, canvas.height,
      R.showMetro ? 1 : 0, R.showLinks ? 1 : 0, R.linkCargos, this.lens, this.base.width].join('|');
    // the key misses edits made while paused (tick unchanged): repaint at least every 250 ms
    if (key === this._key && st === this._state && now - this._paintT < 250) return;
    this._key = key; this._state = st; this._paintT = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(s, s / 2, -s, s / 2, ox, oy);
    ctx.drawImage(this.base, -0.5, -0.5);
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
    // vehicles
    ctx.fillStyle = MINIMAP.vehicle;
    for (const v of this.renderer.game.state.vehicles) {
      if (v.state === 'depot') continue;
      ctx.fillRect(v.tx - 0.5, v.ty - 0.5, 1.2, 1.2);
    }
    // viewport rectangle: world-screen -> minimap is a uniform scale k = s / HALF_W
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.lensOverlayDraw) this.lensOverlayDraw(ctx, st, this.lens, canvas.width, canvas.height, st.tick);
    const r = this.renderer.camera.worldRect(0);
    const k = s / HALF_W;
    ctx.strokeStyle = MINIMAP.viewport;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(ox + r.x0 * k) + 0.5, Math.round(oy + r.y0 * k) + 0.5, Math.round((r.x1 - r.x0) * k), Math.round((r.y1 - r.y0) * k));
  }
}
