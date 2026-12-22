/**
 * Interactive Tactical Minimap for Civilization + RTS Mode (Wave 19B).
 *
 * Pure UI module (named exports only, zero simulation/renderer imports).
 * Renders terrain backdrop, Layer 2 spline road/rail segments, faction
 * buildings & World Wonders, live unit dots, and the camera viewport box
 * with click-and-drag camera panning.
 */

import { CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { isUnitStealthedTo } from '../../../simulation/civ/combat/civNaval.js';

const PLAYER_FACTION_ID = 1;

const MINIMAP_W = 176;
const MINIMAP_H = 132;

const FACTION_DEFAULT_COLORS = Object.freeze({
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

function isWaterTile(tile) {
  if (!tile) return false;
  if (tile.water === true || tile.isWater === true) return true;
  const kind = String(tile.terrain ?? tile.type ?? tile.biome ?? '').toLowerCase();
  if (kind === 'water' || kind === 'ocean' || kind === 'sea' || kind === 'river' || kind === 'lake') return true;
  if (Number.isFinite(tile.height) && tile.height < 0) return true;
  return false;
}

function getFactionColor(factionId, factionMap) {
  const f = factionMap.get(factionId);
  if (f && typeof f.color === 'string' && f.color) return f.color;
  if (factionId != null && FACTION_DEFAULT_COLORS[factionId]) return FACTION_DEFAULT_COLORS[factionId];
  if (typeof factionId === 'string') {
    const key = factionId.toLowerCase();
    if (FACTION_DEFAULT_COLORS[key]) return FACTION_DEFAULT_COLORS[key];
  }
  return '#e2e8f0';
}

function drawWonderStar(ctx, cx, cy, r) {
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

/**
 * Create a compact interactive tactical minimap (`176×132` px).
 *
 * @param {HTMLElement | null} container
 * @param {any} game
 * @param {any} [renderer]
 * @returns {{ element: HTMLElement | null, update: (state?: any) => void, setGame: (nextGame: any, nextRenderer?: any) => void, destroy: () => void }}
 */
export function createCivMinimap(container, game = null, renderer = null) {
  let currentGame = game || null;
  let currentRenderer = renderer || game?.renderer || null;

  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDom) {
    return {
      element: null,
      update() {},
      setGame(nextGame, nextRenderer) {
        currentGame = nextGame || null;
        if (nextRenderer !== undefined) currentRenderer = nextRenderer;
        else if (nextGame?.renderer) currentRenderer = nextGame.renderer;
      },
      destroy() {},
    };
  }

  const root = document.createElement('div');
  root.className = 'civ-minimap-card';
  root.dataset.control = 'tactical-minimap';

  const header = document.createElement('div');
  header.className = 'civ-minimap-head';
  const titleEl = document.createElement('span');
  titleEl.className = 'civ-minimap-title';
  titleEl.textContent = 'Tactical Map';
  const countEl = document.createElement('span');
  countEl.className = 'civ-minimap-counts';
  countEl.textContent = '';
  header.append(titleEl, countEl);

  const canvas = document.createElement('canvas');
  canvas.className = 'civ-minimap-canvas';
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  canvas.width = Math.round(MINIMAP_W * dpr);
  canvas.height = Math.round(MINIMAP_H * dpr);
  canvas.style.width = `${MINIMAP_W}px`;
  canvas.style.height = `${MINIMAP_H}px`;
  canvas.title = 'Click or drag to pan camera';

  root.append(header, canvas);
  if (container && typeof container.appendChild === 'function') {
    container.appendChild(root);
  }

  /** Offscreen terrain cache so terrain is only rasterized when map dimensions/ref change. */
  let terrainCanvas = null;
  let terrainSig = '';
  let lastState = currentGame?.state || null;
  let dragging = false;

  const getMapDims = (state) => {
    const mw = Number(state?.map?.width ?? state?.width ?? currentGame?.width ?? currentRenderer?.camera?.mapW) || 64;
    const mh = Number(state?.map?.height ?? state?.height ?? currentGame?.height ?? currentRenderer?.camera?.mapH) || 64;
    return { mw: Math.max(1, mw), mh: Math.max(1, mh) };
  };

  const ensureTerrainCache = (state, mw, mh) => {
    const mapRef = state?.map?.tiles ? 'tiles' : (typeof currentGame?.tile === 'function' ? 'fn' : 'plain');
    const sig = `${mw}x${mh}:${mapRef}`;
    if (terrainCanvas && terrainSig === sig) return terrainCanvas;

    terrainSig = sig;
    terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = MINIMAP_W;
    terrainCanvas.height = MINIMAP_H;
    const tctx = terrainCanvas.getContext('2d');
    if (!tctx) return terrainCanvas;

    tctx.fillStyle = '#2b3626';
    tctx.fillRect(0, 0, MINIMAP_W, MINIMAP_H);

    const tiles = state?.map?.tiles;
    const hasTileFn = typeof currentGame?.tile === 'function';
    const stepX = Math.max(1, Math.floor(mw / 88));
    const stepY = Math.max(1, Math.floor(mh / 66));
    const cellW = (stepX / mw) * MINIMAP_W + 0.6;
    const cellH = (stepY / mh) * MINIMAP_H + 0.6;

    for (let ty = 0; ty < mh; ty += stepY) {
      for (let tx = 0; tx < mw; tx += stepX) {
        let tile = null;
        if (Array.isArray(tiles)) {
          tile = Array.isArray(tiles[ty]) ? tiles[ty][tx] : tiles[ty * mw + tx];
        } else if (hasTileFn) {
          tile = currentGame.tile(tx, ty);
        }
        if (!tile) continue;

        if (isWaterTile(tile)) {
          tctx.fillStyle = '#183754';
        } else {
          const h = Number(tile.height) || 0;
          if (h >= 4) tctx.fillStyle = '#4c5742';
          else if (h >= 2) tctx.fillStyle = '#3b4833';
          else tctx.fillStyle = '#2d3a27';
        }
        const px = (tx / mw) * MINIMAP_W;
        const py = (ty / mh) * MINIMAP_H;
        tctx.fillRect(px, py, cellW, cellH);
      }
    }

    return terrainCanvas;
  };

  const panToClientPos = (clientX, clientY) => {
    const cam = currentRenderer?.camera || currentGame?.camera;
    if (!cam) return;
    const rect = typeof canvas.getBoundingClientRect === 'function'
      ? canvas.getBoundingClientRect()
      : { left: 0, top: 0, width: MINIMAP_W, height: MINIMAP_H };
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width || MINIMAP_W)));
    const relY = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height || MINIMAP_H)));

    const { mw, mh } = getMapDims(lastState);
    const tx = relX * (mw - 1);
    const ty = relY * (mh - 1);

    let h = 0;
    if (typeof currentGame?.tile === 'function') {
      const t = currentGame.tile(Math.round(tx), Math.round(ty));
      if (t && Number.isFinite(t.height)) h = t.height;
    }

    if (typeof cam.centerOn === 'function') {
      cam.centerOn(tx, ty, h);
    } else {
      cam.x = tx;
      cam.y = ty;
    }
    update(lastState);
  };

  const onPointerDown = (e) => {
    dragging = true;
    panToClientPos(e.clientX ?? 0, e.clientY ?? 0);
  };
  const onPointerMove = (e) => {
    if (!dragging) return;
    panToClientPos(e.clientX ?? 0, e.clientY ?? 0);
  };
  const onPointerUp = () => {
    dragging = false;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function update(state = currentGame?.state) {
    lastState = state || null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { mw, mh } = getMapDims(state);
    const sx = MINIMAP_W / mw;
    const sy = MINIMAP_H / mh;

    ctx.save();
    if (dpr !== 1) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Terrain backdrop
    const tCache = ensureTerrainCache(state, mw, mh);
    if (tCache && typeof ctx.drawImage === 'function') {
      ctx.drawImage(tCache, 0, 0, MINIMAP_W, MINIMAP_H);
    } else {
      ctx.fillStyle = '#2b3626';
      ctx.fillRect(0, 0, MINIMAP_W, MINIMAP_H);
    }

    // 2. Layer 2 Spline Road & Rail Network
    const segments = Array.isArray(state?.splineNet?.segments) ? state.splineNet.segments : [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg) continue;
      const pts = Array.isArray(seg.points) ? seg.points : (Array.isArray(seg.samples) ? seg.samples : null);
      ctx.beginPath();
      if (pts && pts.length >= 2) {
        ctx.moveTo(pts[0].x * sx, pts[0].y * sy);
        for (let k = 1; k < pts.length; k++) {
          ctx.lineTo(pts[k].x * sx, pts[k].y * sy);
        }
      } else if (seg.p0 && seg.p1) {
        ctx.moveTo(seg.p0.x * sx, seg.p0.y * sy);
        ctx.lineTo(seg.p1.x * sx, seg.p1.y * sy);
      } else if (Number.isFinite(seg.x0) && Number.isFinite(seg.y0) && Number.isFinite(seg.x1) && Number.isFinite(seg.y1)) {
        ctx.moveTo(seg.x0 * sx, seg.y0 * sy);
        ctx.lineTo(seg.x1 * sx, seg.y1 * sy);
      } else {
        continue;
      }
      const isRail = seg.kind === 'rail' || seg.type === 'rail';
      ctx.strokeStyle = isRail ? 'rgba(251, 191, 36, 0.72)' : 'rgba(214, 195, 165, 0.62)';
      ctx.lineWidth = isRail ? 1.4 : 1.0;
      ctx.stroke();
    }

    const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
    const factionMap = new Map();
    for (let i = 0; i < factions.length; i++) {
      if (factions[i]) factionMap.set(factions[i].id, factions[i]);
    }

    // 3. Faction Buildings & World Wonders
    const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const bx = (Number(b.x) || 0) * sx;
      const by = (Number(b.y) || 0) * sy;
      const def = CIV_BUILDING_BY_ID[b.typeId];
      const isWonder = Boolean(def?.isWonder || def?.category === 'wonder' || String(b.typeId || '').startsWith('wonder_'));
      if (isWonder) {
        drawWonderStar(ctx, bx, by, 4.2);
      } else {
        const size = b.typeId === 'civic_center' ? 4.2 : 2.8;
        ctx.fillStyle = getFactionColor(b.factionId, factionMap);
        ctx.fillRect(bx - size * 0.5, by - size * 0.5, size, size);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
        ctx.lineWidth = 0.6;
        ctx.strokeRect(bx - size * 0.5, by - size * 0.5, size, size);
      }
    }

    // 4. Live Unit Dots colored by Faction
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let aliveCount = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.action === 'dead') continue;
      if (u.factionId !== PLAYER_FACTION_ID && isUnitStealthedTo(u, PLAYER_FACTION_ID, state)) continue;
      aliveCount++;
      const ux = (Number(u.x) || 0) * sx;
      const uy = (Number(u.y) || 0) * sy;
      ctx.fillStyle = getFactionColor(u.factionId, factionMap);
      ctx.fillRect(ux - 0.9, uy - 0.9, 1.9, 1.9);
    }
    // 4.5. Unified Air & Naval Crafts blips
    const unifiedCrafts = Array.isArray(state?.civRts?.unifiedCrafts) ? state.civRts.unifiedCrafts : [];
    for (let i = 0; i < unifiedCrafts.length; i++) {
      const c = unifiedCrafts[i];
      if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      const cx = c.x * sx;
      const cy = c.y * sy;
      const isAir = c.domain === 'air' || c.craftType === 'cargo_plane' || c.craftType === 'fighter_jet';
      ctx.fillStyle = getFactionColor(c.factionId, factionMap);
      if (isAir) {
        // Diamond blip with bright outline for airborne craft
        ctx.beginPath();
        ctx.moveTo(cx, cy - 2.6);
        ctx.lineTo(cx + 2.6, cy);
        ctx.lineTo(cx, cy + 2.6);
        ctx.lineTo(cx - 2.6, cy);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      } else {
        // Horizontal hull blip for naval craft
        ctx.fillRect(cx - 2.2, cy - 1.3, 4.4, 2.6);
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 0.6;
        ctx.strokeRect(cx - 2.2, cy - 1.3, 4.4, 2.6);
      }
    }

    countEl.textContent = unifiedCrafts.length > 0
      ? `${aliveCount}u · ${unifiedCrafts.length}c`
      : `${aliveCount} units`;

    // 5. Camera Viewport Rectangle
    const cam = currentRenderer?.camera || currentGame?.camera;
    if (cam) {
      let rx0 = 0;
      let ry0 = 0;
      let rw = 0;
      let rh = 0;
      if (typeof cam.visibleTileRange === 'function') {
        const r = cam.visibleTileRange();
        rx0 = r.x0 * sx;
        ry0 = r.y0 * sy;
        rw = Math.max(10, (r.x1 - r.x0) * sx);
        rh = Math.max(8, (r.y1 - r.y0) * sy);
      } else if (typeof cam.centerTile === 'function') {
        const c = cam.centerTile();
        rw = 26;
        rh = 18;
        rx0 = c.x * sx - rw * 0.5;
        ry0 = c.y * sy - rh * 0.5;
      } else if (Number.isFinite(cam.x) && Number.isFinite(cam.y)) {
        rw = 26;
        rh = 18;
        rx0 = cam.x * sx - rw * 0.5;
        ry0 = cam.y * sy - rh * 0.5;
      }
      if (rw > 0 && rh > 0) {
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.25;
        ctx.strokeRect(
          Math.max(1, Math.min(MINIMAP_W - rw - 1, rx0)),
          Math.max(1, Math.min(MINIMAP_H - rh - 1, ry0)),
          Math.min(MINIMAP_W - 2, rw),
          Math.min(MINIMAP_H - 2, rh),
        );
      }
    }

    ctx.restore();
  }

  function setGame(nextGame, nextRenderer) {
    currentGame = nextGame || null;
    if (nextRenderer !== undefined) currentRenderer = nextRenderer;
    else if (nextGame?.renderer) currentRenderer = nextGame.renderer;
    terrainSig = '';
    update(currentGame?.state);
  }

  function destroy() {
    canvas.removeEventListener('pointerdown', onPointerDown);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    }
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  return {
    element: root,
    update,
    setGame,
    destroy,
  };
}
