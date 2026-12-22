/**
 * Interactive Minimap Lenses & Alert Pins (UI-only; never mutates simulation state).
 * Provides lens definitions, deterministic shortage/jam alert collection,
 * canvas overlay rendering, and a compact lens selector bar for the minimap.
 */
import { el } from '../core/dom.js';
import { featureItemShown } from '../core/featureUi.js';
import { tileToMinimapPx, minimapTransform } from '../../renderer/core/minimap.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';

/** Ordered list of supported minimap lens IDs. */
export const MINIMAP_LENSES = ['default', 'metro', 'zones', 'environment', 'utility'];

/** Lenses the player can pick now: the metro lens waits for its feature flag (ui/core/featureUi.js). */
export function visibleMinimapLenses() {
  return MINIMAP_LENSES.filter((id) => featureItemShown('lens:' + id));
}

/** Short button labels for each minimap lens. */
export const MINIMAP_LENS_LABELS = {
  default: 'Map',
  metro: 'Metro',
  zones: 'Zones',
  environment: 'Env',
  utility: 'Util',
};

const UTILITY_LINK_COLORS = {
  power_line: '#facc15',
  water_pipe: '#38bdf8',
  heating_pipe: '#fb923c',
};

const CONDUIT_LINK_COLORS = {
  conveyor: '#a855f7',
  pipeline: '#2dd4bf',
};

const SHORTAGE_COLOR = '#f59e0b';

const ZONE_COLORS = {
  R: 'rgba(16, 185, 129, 0.8)',
  C: 'rgba(56, 189, 248, 0.8)',
  I: 'rgba(245, 158, 11, 0.8)',
};

/**
 * Per-state cache for `collectMinimapAlerts(state, maxAlerts)` to avoid rescanning
 * the tiles on every frame when tick/shortages are unchanged.
 * @type {WeakMap<object, {tick:any, maxAlerts:number, shortagesLen:number, alerts:Array<{x:number, y:number, kind:'shortage', label:string, color:string}>}>}
 */
const _alertsCache = new WeakMap();

/** Reusable offscreen canvas for caching static per-tile lens pixel layers in browsers. */
let _lensOffscreen = null;
let _lensOffscreenCtx = null;
/** @type {{state:any, lens:string, canvasW:number, canvasH:number, tickBucket:number}|null} */
let _lensOffscreenKey = null;

/**
 * Resolve the origin tile `{ x, y }` of a shortage record from `state.cityBuildings`.
 * @param {any} shortage
 * @param {Map<any, any>} byId
 * @param {Map<string, any[]>} byBuildingId
 * @param {Set<any>} usedBuildings
 * @returns {{x:number, y:number}|null}
 */
function resolveShortageOrigin(shortage, byId, byBuildingId, usedBuildings) {
  if (!shortage || typeof shortage !== 'object') return null;

  let b = null;
  if (shortage.id != null && byId.has(shortage.id)) {
    b = byId.get(shortage.id);
  } else if (shortage.buildingId && byBuildingId.has(shortage.buildingId)) {
    const list = byBuildingId.get(shortage.buildingId);
    b = list.find((item) => !usedBuildings.has(item)) || list[0] || null;
  }

  if (b) {
    usedBuildings.add(b);
    const x = Number.isFinite(b.originX) ? b.originX
      : Number.isFinite(b.x) ? b.x
      : (Array.isArray(b.tiles) && b.tiles[0] && Number.isFinite(b.tiles[0].x) ? b.tiles[0].x : NaN);
    const y = Number.isFinite(b.originY) ? b.originY
      : Number.isFinite(b.y) ? b.y
      : (Array.isArray(b.tiles) && b.tiles[0] && Number.isFinite(b.tiles[0].y) ? b.tiles[0].y : NaN);
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  }

  if (Number.isFinite(shortage.x) && Number.isFinite(shortage.y)) {
    return { x: shortage.x, y: shortage.y };
  }
  return null;
}

/**
 * Collect deterministic alert pins for the minimap (factory shortages).
 * Pure read-only helper — never mutates `state`.
 *
 * @param {any} state game state
 * @param {number} [maxAlerts=12] maximum number of alerts returned
 * @returns {Array<{x:number, y:number, kind:'shortage', label:string, color:string}>}
 */
export function collectMinimapAlerts(state, maxAlerts = 12) {
  if (!state || typeof state !== 'object' || !state.map) return [];
  const limit = Math.max(0, Number.isFinite(maxAlerts) ? Math.floor(maxAlerts) : 12);
  if (limit === 0) return [];

  const tick = state.tick;
  const shortagesLen = state.supplyChain?.shortages?.length || 0;
  const cached = _alertsCache.get(state);
  if (
    cached &&
    cached.tick === tick &&
    cached.maxAlerts === limit &&
    cached.shortagesLen === shortagesLen
  ) {
    return cached.alerts;
  }

  /** @type {Array<{x:number, y:number, kind:'shortage', label:string, color:string}>} */
  const alerts = [];
  const seenKeys = new Set();

  // 1. Factory shortages from state.supplyChain?.shortages mapped to state.cityBuildings origin tiles
  const shortages = state.supplyChain && Array.isArray(state.supplyChain.shortages)
    ? state.supplyChain.shortages
    : [];
  if (shortages.length > 0) {
    const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
    const byId = new Map();
    const byBuildingId = new Map();
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b) continue;
      if (b.id != null) byId.set(b.id, b);
      if (b.buildingId) {
        let arr = byBuildingId.get(b.buildingId);
        if (!arr) { arr = []; byBuildingId.set(b.buildingId, arr); }
        arr.push(b);
      }
    }
    const usedBuildings = new Set();

    for (let i = 0; i < shortages.length && alerts.length < limit; i++) {
      const s = shortages[i];
      const pos = resolveShortageOrigin(s, byId, byBuildingId, usedBuildings);
      if (!pos) continue;
      const key = `shortage:${pos.x},${pos.y}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const missingText = Array.isArray(s.missing) && s.missing.length > 0
        ? s.missing.join(', ')
        : 'inputs';
      alerts.push({
        x: pos.x,
        y: pos.y,
        kind: 'shortage',
        label: `${s.buildingId || 'Factory'} shortage (${missingText})`,
        color: SHORTAGE_COLOR,
      });
    }
  }


  _alertsCache.set(state, { tick, maxAlerts: limit, shortagesLen, alerts });
  return alerts;
}

/**
 * Hit-test minimap canvas coordinates `(mx, my)` against currently visible alert pins.
 * Returns the closest active alert pin `{ x, y, kind, label, color }` within `hitRadiusPx`
 * of `(alert.x / W * canvasW, alert.y / H * canvasH)` when alerts are visible
 * (`lens !== 'default'` or urgent shortages exist), or `null` otherwise.
 *
 * @param {any} state
 * @param {string} lens
 * @param {number} mx
 * @param {number} my
 * @param {number} canvasW
 * @param {number} canvasH
 * @param {number} [hitRadiusPx=10]
 * @returns {{x:number, y:number, kind:'shortage', label:string, color:string}|null}
 */
export function hitTestMinimapAlert(state, lens, mx, my, canvasW, canvasH, hitRadiusPx = 10) {
  if (!state || !state.map) return null;
  const W = state.map.width | 0;
  const H = state.map.height | 0;
  if (W <= 0 || H <= 0 || !(canvasW > 0) || !(canvasH > 0)) return null;
  if (!Number.isFinite(mx) || !Number.isFinite(my)) return null;

  const radius = Number.isFinite(hitRadiusPx) ? hitRadiusPx : 10;
  if (radius < 0) return null;

  const activeLens = MINIMAP_LENSES.includes(lens) ? lens : 'default';
  const allAlerts = collectMinimapAlerts(state);
  const visibleAlerts = activeLens !== 'default'
    ? allAlerts
    : allAlerts.filter((a) => a.kind === 'shortage');

  if (visibleAlerts.length === 0) return null;

  const maxDistSq = radius * radius;
  let best = null;
  let bestDistSq = Infinity;

  for (let i = 0; i < visibleAlerts.length; i++) {
    const a = visibleAlerts[i];
    const pt = tileToMinimapPx(a.x, a.y, W, H, canvasW, canvasH);
    const dx = mx - pt.x;
    const dy = my - pt.y;
    const distSq = dx * dx + dy * dy;
    if (distSq <= maxDistSq && distSq < bestDistSq) {
      bestDistSq = distSq;
      best = a;
    }
  }

  return best;
}

/** True if tile represents a high-noise arterial/highway road. */
function isHighNoiseRoad(tile) {
  if (!tile || !tile.road) return false;
  return !!(
    tile.highway ||
    (tile.avenue && tile.avenue >= 2) ||
    (tile.roadLanes && tile.roadLanes >= 4) ||
    (tile.lanes && tile.lanes >= 4)
  );
}

/** True if tile hosts a polluting factory or industrial building. */
function isPollutingFactory(tile) {
  if (!tile) return false;
  if (tile.zone === 'I') return true;
  const b = tile.building;
  if (b) {
    const cat = b.category || (b.buildingId && CITY_BUILDING_BY_ID[b.buildingId]?.category);
    if (b.type === 'industry' || cat === 'industrial' || cat === 'industry') {
      return true;
    }
  }
  const cb = tile.cityBuilding;
  if (cb) {
    const cat = cb.category || (cb.buildingId && CITY_BUILDING_BY_ID[cb.buildingId]?.category);
    if (cat === 'industrial' || cat === 'industry') {
      return true;
    }
  }
  return false;
}

/**
 * Render the static per-tile lens pixel layer onto `targetCtx`.
 * @param {CanvasRenderingContext2D} targetCtx
 * @param {any} state
 * @param {string} activeLens
 * @param {number} W
 * @param {number} H
 * @param {any[]} tiles
 * @param {number} canvasW
 * @param {number} canvasH
 */
function renderLensTiles(targetCtx, state, activeLens, W, H, tiles, canvasW, canvasH) {
  const { s } = minimapTransform(W, H, canvasW, canvasH);
  const pw = Math.max(1.5, s * 1.4);
  const ph = Math.max(1.5, s * 0.9);
  const n = Math.min(tiles.length, W * H);

  if (activeLens === 'metro') {
    const lines = state.metro && Array.isArray(state.metro.lines) ? state.metro.lines : [];
    const mw = Math.max(2, pw);
    const mh = Math.max(2, ph);
    for (let i = 0; i < n; i++) {
      const t = tiles[i];
      if (!t || !t.tunnel || t.metroColor === undefined || t.metroColor === null) continue;
      const line = lines[t.metroColor];
      const color = line && typeof line.color === 'string' && line.color ? line.color : '#38bdf8';
      const x = i % W;
      const y = Math.floor(i / W);
      const pt = tileToMinimapPx(x, y, W, H, canvasW, canvasH);
      targetCtx.fillStyle = color;
      targetCtx.fillRect(pt.x - mw / 2, pt.y - mh / 2, mw, mh);
    }
  } else if (activeLens === 'zones') {
    for (let i = 0; i < n; i++) {
      const t = tiles[i];
      if (!t || !t.zone) continue;
      const color = ZONE_COLORS[t.zone] || ZONE_COLORS[String(t.zone).toUpperCase()];
      if (!color) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      const pt = tileToMinimapPx(x, y, W, H, canvasW, canvasH);
      targetCtx.fillStyle = color;
      targetCtx.fillRect(pt.x - pw / 2, pt.y - ph / 2, pw, ph);
    }
  } else if (activeLens === 'environment') {
    for (let i = 0; i < n; i++) {
      const t = tiles[i];
      if (!t) continue;
      const factory = isPollutingFactory(t);
      const noisyRoad = isHighNoiseRoad(t);
      if (!factory && !noisyRoad) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      const pt = tileToMinimapPx(x, y, W, H, canvasW, canvasH);
      targetCtx.fillStyle = factory ? 'rgba(168, 85, 247, 0.6)' : 'rgba(245, 158, 11, 0.58)';
      targetCtx.fillRect(pt.x - pw / 2, pt.y - ph / 2, pw, ph);
    }
  } else if (activeLens === 'utility') {
    // Utility & heating buildings
    for (let i = 0; i < n; i++) {
      const t = tiles[i];
      const b = t && t.building;
      if (!b || !b.buildingId) continue;
      const spec = CITY_BUILDING_BY_ID[b.buildingId];
      const cat = b.category || (spec && spec.category);
      if (cat === 'utilities' || cat === 'utility' || (spec && spec.heatingCapacity > 0)) {
        const x = i % W;
        const y = Math.floor(i / W);
        const pt = tileToMinimapPx(x, y, W, H, canvasW, canvasH);
        targetCtx.fillStyle = '#2dd4bf';
        targetCtx.fillRect(pt.x - pw / 2, pt.y - ph / 2, pw, ph);
      }
    }
    // Physical utility corridors (power lines, water pipes, heating pipes)
    const uLinks = state.utilityLinks && Array.isArray(state.utilityLinks.links) ? state.utilityLinks.links : [];
    for (let i = 0; i < uLinks.length; i++) {
      const l = uLinks[i];
      if (!l) continue;
      const color = UTILITY_LINK_COLORS[l.kind] || '#38bdf8';
      const pts = Array.isArray(l.tiles) && l.tiles.length > 0
        ? l.tiles
        : (Number.isFinite(l.x0) && Number.isFinite(l.y0) && Number.isFinite(l.x1) && Number.isFinite(l.y1)
          ? [{ x: l.x0, y: l.y0 }, { x: l.x1, y: l.y1 }]
          : []);
      if (pts.length >= 2 && typeof targetCtx.beginPath === 'function' && typeof targetCtx.moveTo === 'function' && typeof targetCtx.lineTo === 'function') {
        targetCtx.beginPath();
        const p0 = tileToMinimapPx(pts[0].x, pts[0].y, W, H, canvasW, canvasH);
        targetCtx.moveTo(p0.x, p0.y);
        for (let k = 1; k < pts.length; k++) {
          const pk = tileToMinimapPx(pts[k].x, pts[k].y, W, H, canvasW, canvasH);
          targetCtx.lineTo(pk.x, pk.y);
        }
        targetCtx.strokeStyle = color;
        targetCtx.lineWidth = 1.5;
        targetCtx.stroke();
      } else if (pts.length === 1) {
        const p0 = tileToMinimapPx(pts[0].x, pts[0].y, W, H, canvasW, canvasH);
        targetCtx.fillStyle = color;
        targetCtx.fillRect(p0.x - pw / 2, p0.y - ph / 2, pw, ph);
      }
    }
    // Explicit factory conduits (conveyors, pipelines)
    const fLinks = state.factoryConduits && Array.isArray(state.factoryConduits.links) ? state.factoryConduits.links : [];
    for (let i = 0; i < fLinks.length; i++) {
      const l = fLinks[i];
      if (!l || !Array.isArray(l.tiles) || l.tiles.length === 0) continue;
      const color = CONDUIT_LINK_COLORS[l.kind] || '#a855f7';
      if (l.tiles.length >= 2 && typeof targetCtx.beginPath === 'function' && typeof targetCtx.moveTo === 'function' && typeof targetCtx.lineTo === 'function') {
        targetCtx.beginPath();
        const p0 = tileToMinimapPx(l.tiles[0].x, l.tiles[0].y, W, H, canvasW, canvasH);
        targetCtx.moveTo(p0.x, p0.y);
        for (let k = 1; k < l.tiles.length; k++) {
          const pk = tileToMinimapPx(l.tiles[k].x, l.tiles[k].y, W, H, canvasW, canvasH);
          targetCtx.lineTo(pk.x, pk.y);
        }
        targetCtx.strokeStyle = color;
        targetCtx.lineWidth = 1.5;
        targetCtx.stroke();
      } else {
        const p0 = tileToMinimapPx(l.tiles[0].x, l.tiles[0].y, W, H, canvasW, canvasH);
        targetCtx.fillStyle = color;
        targetCtx.fillRect(p0.x - pw / 2, p0.y - ph / 2, pw, ph);
      }
    }
  }
}

/**
 * Draw the active minimap lens overlay and pulsing alert pins onto the minimap canvas.
 * Maps tile `(x, y)` to `(x / W * canvasW, y / H * canvasH)`.
 * Never mutates `state`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} state
 * @param {string} lens
 * @param {number} canvasW
 * @param {number} canvasH
 * @param {number} [tick=0]
 */
export function drawMinimapLensOverlay(ctx, state, lens, canvasW, canvasH, tick = 0) {
  if (!ctx || !state || !state.map) return;
  const m = state.map;
  const W = m.width | 0;
  const H = m.height | 0;
  const tiles = m.tiles;
  if (W <= 0 || H <= 0 || !Array.isArray(tiles) || !(canvasW > 0) || !(canvasH > 0)) return;

  const activeLens = MINIMAP_LENSES.includes(lens) ? lens : 'default';

  if (typeof ctx.save === 'function') ctx.save();

  if (activeLens !== 'default') {
    const canUseOffscreen =
      typeof ctx.drawImage === 'function' &&
      typeof document !== 'undefined' &&
      document !== null &&
      typeof document.createElement === 'function';

    if (canUseOffscreen) {
      if (!_lensOffscreen) {
        const c = document.createElement('canvas');
        const octx = c && typeof c.getContext === 'function' ? c.getContext('2d') : null;
        if (octx) {
          _lensOffscreen = c;
          _lensOffscreenCtx = octx;
        }
      }
    }

    if (canUseOffscreen && _lensOffscreen && _lensOffscreenCtx) {
      const tickBucket = Math.floor((tick || 0) / 12);
      const hit =
        _lensOffscreenKey !== null &&
        _lensOffscreenKey.state === state &&
        _lensOffscreenKey.lens === activeLens &&
        _lensOffscreenKey.canvasW === canvasW &&
        _lensOffscreenKey.canvasH === canvasH &&
        _lensOffscreenKey.tickBucket === tickBucket;

      if (!hit) {
        if (_lensOffscreen.width !== canvasW) _lensOffscreen.width = canvasW;
        if (_lensOffscreen.height !== canvasH) _lensOffscreen.height = canvasH;
        if (typeof _lensOffscreenCtx.clearRect === 'function') {
          _lensOffscreenCtx.clearRect(0, 0, canvasW, canvasH);
        }
        renderLensTiles(_lensOffscreenCtx, state, activeLens, W, H, tiles, canvasW, canvasH);
        _lensOffscreenKey = { state, lens: activeLens, canvasW, canvasH, tickBucket };
      }

      ctx.drawImage(_lensOffscreen, 0, 0);
    } else {
      renderLensTiles(ctx, state, activeLens, W, H, tiles, canvasW, canvasH);
    }
  }

  // Pulsing alert rings: always drawn when lens !== 'default', or when urgent shortages exist
  const allAlerts = collectMinimapAlerts(state);
  const visibleAlerts = activeLens !== 'default'
    ? allAlerts
    : allAlerts.filter((a) => a.kind === 'shortage');

  if (visibleAlerts.length > 0) {
    const pulse = (Math.sin((Number(tick) || 0) * 0.25) + 1) * 0.5;
    const ringRadius = 3.5 + pulse * 3.5;
    const dotRadius = 1.8;

    for (let i = 0; i < visibleAlerts.length; i++) {
      const a = visibleAlerts[i];
      const pt = tileToMinimapPx(a.x, a.y, W, H, canvasW, canvasH);
      const cx = pt.x;
      const cy = pt.y;

      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = a.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = a.color;
      ctx.fill();
    }
  }

  if (typeof ctx.restore === 'function') ctx.restore();
}

/**
 * Mount a compact lens toggle bar (`Map | Metro | Zones | Env`) inside `minimapWrap`.
 * Clicking a button updates `minimap.lens = id` and refreshes active styling.
 *
 * @param {HTMLElement|null} minimapWrap
 * @param {any} minimap
 * @param {any} [app]
 * @returns {{el:HTMLElement, buttons:Record<string,HTMLButtonElement>, getLens:()=>string, setLens:(id:string)=>string, destroy:()=>void}}
 */
export function mountMinimapLensBar(minimapWrap, minimap, app) {
  const lensOk = (id) => visibleMinimapLenses().includes(id);
  let activeLens = minimap && lensOk(minimap.lens) ? minimap.lens : 'default';
  if (minimap && !lensOk(minimap.lens)) {
    minimap.lens = activeLens;
  }

  const bar = el('div.minimap-lens-bar', {
    role: 'group',
    'aria-label': 'Minimap lenses',
    style: {
      display: 'flex',
      gap: '2px',
      marginTop: '3px',
      width: '100%',
      boxSizing: 'border-box',
    },
  });

  /** @type {Record<string, HTMLButtonElement>} */
  const buttons = {};

  function applyActiveState() {
    const lenses = visibleMinimapLenses();
    for (let i = 0; i < lenses.length; i++) {
      const id = lenses[i];
      const btn = buttons[id];
      if (!btn) continue;
      const isActive = id === activeLens;
      if (btn.classList && typeof btn.classList.toggle === 'function') {
        btn.classList.toggle('active', isActive);
      }
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    }
  }

  function setLens(id) {
    const next = visibleMinimapLenses().includes(id) ? id : 'default';
    activeLens = next;
    if (minimap) {
      minimap.lens = next;
      minimap._key = null;
    }
    applyActiveState();
    if (next !== 'default') {
      app?.quickStart?.markStep?.('switch_lens');
    }
    if (app && typeof app.onMinimapLensChange === 'function') {
      app.onMinimapLensChange(next);
    }
    return next;
  }

  const lensIds = visibleMinimapLenses();
  for (let i = 0; i < lensIds.length; i++) {
    const id = lensIds[i];
    const btn = /** @type {HTMLButtonElement} */ (el('button.minimap-lens-btn', {
      type: 'button',
      text: MINIMAP_LENS_LABELS[id],
      title: `Minimap lens: ${MINIMAP_LENS_LABELS[id]}`,
      dataset: { lens: id },
      onclick: () => setLens(id),
    }));
    buttons[id] = btn;
    if (typeof bar.appendChild === 'function') bar.appendChild(btn);
    else if (typeof bar.append === 'function') bar.append(btn);
  }

  applyActiveState();

  if (minimapWrap) {
    if (typeof minimapWrap.appendChild === 'function') minimapWrap.appendChild(bar);
    else if (typeof minimapWrap.append === 'function') minimapWrap.append(bar);
  }

  return {
    el: bar,
    buttons,
    getLens: () => activeLens,
    setLens,
    destroy() {
      if (bar.parentNode && typeof bar.parentNode.removeChild === 'function') {
        bar.parentNode.removeChild(bar);
      }
    },
  };
}
