/**
 * Pure UI controller for Civilization + RTS marquee/click unit selection,
 * control groups (Ctrl+1..9 / 1..9), double-click type selection, RTS hotkeys
 * ('.' idle villager, 'A' attack-move, 'S' stop), formations & stances,
 * friendly building selection + rally points, building placement, and
 * right-click contextual orders.
 *
 * Named exports only; never mutates simulation state directly except through
 * `game.civ*` commands and selection highlight flags.
 */

import { playCivSfx } from '../../audio/civSfx.js';
import { getDiplomacyState } from '../../simulation/civDiplomacy.js';
import { isUnitStealthedTo } from '../../simulation/civNaval.js';

export const PLAYER_FACTION_ID = 1;

export const SELECTABLE_PRODUCTION_BUILDINGS = Object.freeze([
  'civic_center',
  'barracks',
  'chariot_stable',
  'archery_range',
  'siege_workshop',
  'monastery',
  'castle',
  'gunsmith_armory',
  'market',
  'siege_tank_factory',
  'drone_hangar',
  'shipyard',
  'military_airfield',
  'missile_silo',
  'gatehouse',
  'singularity_core_site',
]);

export const RTS_FORMATIONS = Object.freeze(['line', 'wedge', 'box', 'scattered']);
export const RTS_STANCES = Object.freeze(['aggressive', 'defensive', 'stand_ground']);

const PRODUCTION_BUILDING_SET = new Set(SELECTABLE_PRODUCTION_BUILDINGS);
const FORMATION_SET = new Set(RTS_FORMATIONS);
const STANCE_SET = new Set(RTS_STANCES);

const MARQUEE_DRAG_THRESHOLD_PX = 6;
const UNIT_CLICK_SCREEN_RADIUS_PX = 20;
const UNIT_CLICK_TILE_RADIUS = 1.25;
const DOUBLE_CLICK_MS = 360;
const DOUBLE_CLICK_TYPE_RADIUS = 18;
const RESOURCE_ORDER_RADIUS = 1.85;
const ENEMY_UNIT_ORDER_RADIUS = 1.65;
const BUILDING_ORDER_PAD = 1.1;

/**
 * Project a world tile coordinate `(tx, ty)` into canvas-local screen pixels.
 * @param {any} renderer
 * @param {number} tx
 * @param {number} ty
 * @returns {{ x: number, y: number } | null}
 */
function projectTileToScreen(renderer, tx, ty) {
  if (!renderer || !Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  if (typeof renderer.tileCenterScreen === 'function' && renderer.camera && typeof renderer.camera.worldToScreen === 'function') {
    const world = renderer.tileCenterScreen(tx, ty);
    if (world && Number.isFinite(world.x) && Number.isFinite(world.y)) {
      return renderer.camera.worldToScreen(world.x, world.y);
    }
  }
  if (typeof renderer.worldToScreen === 'function') {
    return renderer.worldToScreen(tx, ty);
  }
  return null;
}

/**
 * Pick the map tile under canvas-local screen coordinates `(sx, sy)`.
 * @param {any} renderer
 * @param {number} sx
 * @param {number} sy
 * @returns {{ x: number, y: number } | null}
 */
function pickMapTile(renderer, sx, sy) {
  if (!renderer || typeof renderer.pickTile !== 'function') return null;
  const t = renderer.pickTile(sx, sy);
  if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.y)) return null;
  return { x: t.x, y: t.y };
}

/**
 * Check whether tile `(tx, ty)` lies within a building footprint (plus optional padding).
 * @param {any} b
 * @param {number} tx
 * @param {number} ty
 * @param {number} [pad=0.35]
 * @returns {boolean}
 */
function tileHitsBuilding(b, tx, ty, pad = 0.35) {
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
  const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 2;
  const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 2;
  return (
    tx >= b.x - pad &&
    tx <= b.x + w - 1 + pad &&
    ty >= b.y - pad &&
    ty <= b.y + h - 1 + pad
  );
}

/**
 * Distance from tile `(tx, ty)` to the center of a building.
 * @param {any} b
 * @param {number} tx
 * @param {number} ty
 * @returns {number}
 */
function distToBuildingCenter(b, tx, ty) {
  const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 2;
  const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 2;
  return Math.hypot(b.x + (w - 1) * 0.5 - tx, b.y + (h - 1) * 0.5 - ty);
}

/**
 * Center the renderer camera on a map tile `(x, y)`.
 * @param {any} game
 * @param {any} renderer
 * @param {number} x
 * @param {number} y
 */
function focusCameraOnTile(game, renderer, x, y) {
  if (!renderer?.camera || typeof renderer.camera.centerOn !== 'function') return;
  const rx = Math.round(x);
  const ry = Math.round(y);
  let h = 0;
  if (game && typeof game.inBounds === 'function' && game.inBounds(rx, ry) && typeof game.tile === 'function') {
    const tile = game.tile(rx, ry);
    if (tile && Number.isFinite(tile.height)) h = tile.height;
  }
  renderer.camera.centerOn(x, y, h);
}

/**
 * Return true if the keyboard event originated from a text input or editable element.
 * @param {any} target
 * @returns {boolean}
 */
function isEditableEl(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

/**
 * Create the Civ+RTS selection, control-group, formation/stance, rally-point,
 * building placement, and contextual right-click order controller.
 *
 * @param {{
 *   game: any,
 *   renderer: any,
 *   onSelectionChange?: (snapshot: {
 *     selectedUnitIds: number[],
 *     selectedBuildingId: number | null,
 *     pendingBuildTypeId: string | null,
 *     attackMoveArmed: boolean,
 *     activeFormation: 'line'|'wedge'|'box'|'scattered',
 *     marquee: { x0: number, y0: number, x1: number, y1: number } | null
 *   }) => void,
 * }} opts
 */
export function createRtsSelectController({ game, renderer, onSelectionChange } = {}) {
  let currentGame = game || null;
  /** @type {number[]} */
  let selectedUnitIds = [];
  /** @type {number | null} */
  let selectedBuildingId = null;
  /** @type {string | null} */
  let pendingBuildTypeId = null;
  /** @type {boolean} */
  let attackMoveArmed = false;
  /** @type {'line'|'wedge'|'box'|'scattered'} */
  let activeFormation = 'line';
  /** @type {{ x0: number, y0: number, x1: number, y1: number } | null} */
  let marquee = null;
  let dragging = false;
  let dragMoved = false;
  let idleCycleIndex = 0;

  /** Control groups 1..9 -> array of unit IDs. @type {Map<number, number[]>} */
  const controlGroups = new Map();

  /** Last single-unit click timestamp for double-click type selection. */
  let lastUnitClick = { unitId: null, typeId: null, atMs: 0 };

  const getState = () => currentGame?.state || null;

  const isActive = () => Boolean(getState()?.settings?.civRtsMode);

  const getSelection = () => ({
    selectedUnitIds: selectedUnitIds.slice(),
    selectedBuildingId,
    pendingBuildTypeId,
    attackMoveArmed,
    activeFormation,
    marquee: marquee ? { ...marquee } : null,
  });

  const syncOverlayAndUnits = () => {
    const state = getState();
    const selSet = new Set(selectedUnitIds);

    if (state && Array.isArray(state.civUnits)) {
      const aliveSelected = [];
      for (let i = 0; i < state.civUnits.length; i++) {
        const u = state.civUnits[i];
        if (!u) continue;
        const isSel = u.factionId === PLAYER_FACTION_ID && u.action !== 'dead' && selSet.has(u.id);
        u.selected = isSel;
        if (isSel) aliveSelected.push(u.id);
      }
      selectedUnitIds = aliveSelected;
      if (Array.isArray(state.civSelectedUnitIds)) {
        state.civSelectedUnitIds.length = 0;
        for (let i = 0; i < aliveSelected.length; i++) state.civSelectedUnitIds.push(aliveSelected[i]);
      }
    }

    if (selectedUnitIds.length === 0 && attackMoveArmed) {
      attackMoveArmed = false;
    }

    if (selectedBuildingId !== null && state && Array.isArray(state.civBuildings)) {
      const exists = state.civBuildings.some(
        (b) => b && b.id === selectedBuildingId && b.factionId === PLAYER_FACTION_ID && (b.hp === undefined || b.hp > 0),
      );
      if (!exists) selectedBuildingId = null;
    }

    if (renderer && renderer.overlay) {
      renderer.overlay.rtsMarquee = marquee ? { ...marquee } : null;
    }
  };

  const notify = () => {
    syncOverlayAndUnits();
    if (typeof onSelectionChange === 'function') {
      onSelectionChange(getSelection());
    }
  };

  const setGame = (nextGame) => {
    currentGame = nextGame || null;
    selectedUnitIds = [];
    selectedBuildingId = null;
    pendingBuildTypeId = null;
    attackMoveArmed = false;
    marquee = null;
    dragging = false;
    dragMoved = false;
    idleCycleIndex = 0;
    controlGroups.clear();
    lastUnitClick = { unitId: null, typeId: null, atMs: 0 };
    notify();
  };

  const selectUnits = (ids, opts = {}) => {
    const state = getState();
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    const valid = [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u && u.factionId === PLAYER_FACTION_ID && u.action !== 'dead' && wanted.has(u.id)) {
        valid.push(u.id);
      }
    }
    selectedUnitIds = valid;
    if (valid.length > 0) selectedBuildingId = null;
    if (!opts.silent && valid.length > 0) playCivSfx('select');
    notify();
    return valid;
  };

  const selectBuilding = (buildingId, opts = {}) => {
    const state = getState();
    const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
    const hit = buildings.find(
      (b) => b && b.id === buildingId && b.factionId === PLAYER_FACTION_ID && (b.hp === undefined || b.hp > 0),
    );
    selectedBuildingId = hit ? hit.id : null;
    if (selectedBuildingId !== null) {
      selectedUnitIds = [];
      attackMoveArmed = false;
    }
    if (!opts.silent && selectedBuildingId !== null) playCivSfx('select');
    notify();
    return selectedBuildingId;
  };

  const setPendingBuild = (typeId) => {
    pendingBuildTypeId = typeof typeId === 'string' && typeId.length > 0 ? typeId : null;
    attackMoveArmed = false;
    marquee = null;
    dragging = false;
    dragMoved = false;
    notify();
  };

  const setAttackMoveArmed = (armed) => {
    syncOverlayAndUnits();
    attackMoveArmed = Boolean(armed) && selectedUnitIds.length > 0;
    if (attackMoveArmed) pendingBuildTypeId = null;
    notify();
    return attackMoveArmed;
  };

  const setFormation = (formation) => {
    if (!FORMATION_SET.has(formation)) return activeFormation;
    activeFormation = formation;
    playCivSfx('select');
    notify();
    return activeFormation;
  };

  const setSelectedStance = (stance) => {
    if (!STANCE_SET.has(stance)) return false;
    syncOverlayAndUnits();
    if (selectedUnitIds.length === 0) return false;
    if (typeof currentGame?.civSetStance === 'function') {
      currentGame.civSetStance(selectedUnitIds.slice(), stance);
    }
    playCivSfx('select');
    notify();
    return true;
  };

  const saveControlGroup = (groupNum) => {
    const n = Number(groupNum);
    if (!Number.isInteger(n) || n < 1 || n > 9) return [];
    syncOverlayAndUnits();
    const saved = selectedUnitIds.slice();
    controlGroups.set(n, saved);
    if (saved.length > 0) playCivSfx('select');
    notify();
    return saved;
  };

  const recallControlGroup = (groupNum) => {
    const n = Number(groupNum);
    if (!Number.isInteger(n) || n < 1 || n > 9) return [];
    const stored = controlGroups.get(n);
    if (!Array.isArray(stored) || stored.length === 0) return [];
    const alive = selectUnits(stored);
    controlGroups.set(n, alive);
    return alive;
  };

  const getControlGroups = () => {
    /** @type {Record<number, number[]>} */
    const out = {};
    for (const [k, v] of controlGroups.entries()) {
      out[k] = v.slice();
    }
    return out;
  };

  /**
   * Cycle through alive idle player villagers, select the next one, and focus camera on it.
   * @returns {any | null}
   */
  const focusNextIdleVillager = () => {
    const units = Array.isArray(getState()?.civUnits) ? getState().civUnits : [];
    const idleVillagers = units.filter(
      (u) => u && u.factionId === PLAYER_FACTION_ID && (u.typeId === 'villager' || u.typeId === 'citizen') && u.action === 'idle',
    );
    if (idleVillagers.length === 0) return null;
    const target = idleVillagers[idleCycleIndex % idleVillagers.length];
    idleCycleIndex = (idleCycleIndex + 1) % idleVillagers.length;
    selectUnits([target.id]);
    focusCameraOnTile(currentGame, renderer, target.x, target.y);
    return target;
  };

  const issueStopOrder = () => {
    syncOverlayAndUnits();
    if (selectedUnitIds.length === 0) return false;
    attackMoveArmed = false;
    currentGame?.civOrder?.(selectedUnitIds, { type: 'stop' });
    playCivSfx('order', { orderType: 'move' });
    notify();
    return true;
  };

  const clearSelection = () => {
    selectedUnitIds = [];
    selectedBuildingId = null;
    pendingBuildTypeId = null;
    attackMoveArmed = false;
    marquee = null;
    dragging = false;
    dragMoved = false;
    notify();
  };

  const cancel = () => {
    const hadPending = pendingBuildTypeId !== null || attackMoveArmed || marquee !== null || dragging;
    pendingBuildTypeId = null;
    attackMoveArmed = false;
    marquee = null;
    dragging = false;
    dragMoved = false;
    if (hadPending) notify();
    return hadPending;
  };

  /**
   * Pick the nearest alive player unit under screen point `p` (or tile `t`).
   * @param {{ x: number, y: number }} p
   * @param {{ x: number, y: number } | null} t
   */
  const pickPlayerUnit = (p, t) => {
    const state = getState();
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let best = null;
    let bestDist = Infinity;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
      const scr = projectTileToScreen(renderer, u.x, u.y);
      if (scr) {
        const d = Math.hypot(scr.x - p.x, scr.y - p.y);
        if (d <= UNIT_CLICK_SCREEN_RADIUS_PX && d < bestDist) {
          bestDist = d;
          best = u;
        }
      } else if (t) {
        const d = Math.hypot(u.x - t.x, u.y - t.y);
        if (d <= UNIT_CLICK_TILE_RADIUS && d < bestDist) {
          bestDist = d;
          best = u;
        }
      }
    }
    return best;
  };

  /**
   * Pick a friendly building at tile `t`, prioritizing production buildings.
   * @param {{ x: number, y: number } | null} t
   */
  const pickFriendlyBuilding = (t) => {
    if (!t) return null;
    const state = getState();
    const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
    let bestProd = null;
    let bestProdDist = Infinity;
    let bestAny = null;
    let bestAnyDist = Infinity;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== PLAYER_FACTION_ID || (b.hp !== undefined && b.hp <= 0)) continue;
      if (!tileHitsBuilding(b, t.x, t.y, 0.5)) continue;
      const d = distToBuildingCenter(b, t.x, t.y);
      if (PRODUCTION_BUILDING_SET.has(b.typeId)) {
        if (d < bestProdDist) {
          bestProdDist = d;
          bestProd = b;
        }
      } else if (d < bestAnyDist) {
        bestAnyDist = d;
        bestAny = b;
      }
    }
    return bestProd || bestAny;
  };

  /**
   * Handle keyboard hotkeys for Civ+RTS mode:
   * - Ctrl+1..9: save control group
   * - 1..9: recall control group (when non-empty)
   * - '.': cycle & focus next idle player villager
   * - 'A': arm Attack-Move mode
   * - 'S': Stop selected units
   * Returns true if the event was consumed.
   * @param {KeyboardEvent | { key?: string, code?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, shiftKey?: boolean, target?: any }} e
   * @returns {boolean}
   */
  const handleKeyDown = (e) => {
    if (!isActive() || !e) return false;
    if (isEditableEl(e.target)) return false;

    const code = typeof e.code === 'string' ? e.code : '';
    const key = typeof e.key === 'string' ? e.key : '';
    const digitMatch = /^Digit([1-9])$/.exec(code) || (/^[1-9]$/.test(key) ? [key, key] : null);

    if (digitMatch) {
      const groupNum = Number(digitMatch[1]);
      if (e.ctrlKey && !e.altKey && !e.metaKey) {
        if (selectedUnitIds.length === 0) return false;
        saveControlGroup(groupNum);
        return true;
      }
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (e.altKey || selectedUnitIds.length > 0 || selectedBuildingId !== null)) {
        const recalled = recallControlGroup(groupNum);
        if (recalled.length > 0) return true;
      }
      return false;
    }

    if (key === '.' && e.altKey && !e.ctrlKey && !e.metaKey) {
      focusNextIdleVillager();
      return true;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return false;

    if (key === 'Escape') {
      if (cancel()) return true;
      if (selectedUnitIds.length > 0 || selectedBuildingId !== null) {
        clearSelection();
        return true;
      }
      return false;
    }

    if (key === ',') {
      focusNextIdleVillager();
      return true;
    }

    const lower = key.toLowerCase();
    if (lower === 'q' || (lower === 'a' && e.shiftKey)) {
      syncOverlayAndUnits();
      if (selectedUnitIds.length > 0) {
        attackMoveArmed = true;
        pendingBuildTypeId = null;
        playCivSfx('select');
        notify();
        return true;
      }
      return false;
    }

    if (lower === 'x') {
      if (issueStopOrder()) return true;
      return false;
    }

    return false;
  };

  /**
   * Handle left-button pointer down on the map canvas.
   * Returns true if the RTS controller consumed the event.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @param {PointerEvent | { shiftKey?: boolean }} [e]
   * @returns {boolean}
   */
  const handlePointerDown = (p, e = null) => {
    if (!isActive() || !p) return false;

    if (attackMoveArmed && selectedUnitIds.length > 0) {
      const t = pickMapTile(renderer, p.x, p.y);
      attackMoveArmed = false;
      if (t) {
        currentGame?.civOrder?.(selectedUnitIds, {
          type: 'attack_move',
          x: t.x,
          y: t.y,
          formation: activeFormation,
          queue: Boolean(e?.shiftKey),
        });
        playCivSfx('order', { orderType: 'attack' });
      }
      notify();
      return true;
    }

    if (pendingBuildTypeId) {
      const t = pickMapTile(renderer, p.x, p.y);
      if (t && currentGame && typeof currentGame.civBuild === 'function') {
        const res = currentGame.civBuild(pendingBuildTypeId, Math.round(t.x), Math.round(t.y));
        if (res && res.ok !== false) {
          playCivSfx('order', { orderType: 'gather' });
          if (res.building?.id != null) {
            selectedBuildingId = res.building.id;
            selectedUnitIds = [];
          }
          if (!e?.shiftKey) {
            pendingBuildTypeId = null;
          }
          notify();
          return true;
        }
        const reasonText = res?.reason
          ? `Cannot build: ${String(res.reason).replace(/_/g, ' ')}`
          : 'Cannot build here';
        const st = getState();
        if (st) {
          if (!Array.isArray(st.civFloatingEvents)) st.civFloatingEvents = [];
          st.civFloatingEvents.push({
            type: 'error',
            x: Math.round(t.x),
            y: Math.round(t.y),
            text: reasonText,
            color: '#f87171',
            tick: Number.isFinite(st.tick) ? st.tick : 0,
            ttl: 60,
            maxTtl: 60,
          });
        }
        playCivSfx('select');
      }
      if (!e?.shiftKey) {
        pendingBuildTypeId = null;
        notify();
      }
      return true;
    }

    dragging = true;
    dragMoved = false;
    marquee = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    return true;
  };

  /**
   * Handle pointer move while left-dragging marquee selection.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @returns {boolean}
   */
  const handlePointerMove = (p) => {
    if (!dragging || !marquee || !p) return false;
    marquee.x1 = p.x;
    marquee.y1 = p.y;
    const dist = Math.hypot(marquee.x1 - marquee.x0, marquee.y1 - marquee.y0);
    if (dist >= MARQUEE_DRAG_THRESHOLD_PX) {
      dragMoved = true;
      if (renderer && renderer.overlay) {
        renderer.overlay.rtsMarquee = { ...marquee };
      }
    }
    return true;
  };

  /**
   * Handle left-button pointer up: finalize marquee, double-click unit type select,
   * or single-click unit/building selection.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @param {PointerEvent | { shiftKey?: boolean, detail?: number }} [e]
   * @returns {boolean}
   */
  const handlePointerUp = (p, e = null) => {
    if (!dragging) return false;
    dragging = false;
    const box = marquee ? { ...marquee, x1: p ? p.x : marquee.x1, y1: p ? p.y : marquee.y1 } : null;
    marquee = null;
    if (renderer && renderer.overlay) {
      renderer.overlay.rtsMarquee = null;
    }

    const state = getState();
    const additive = Boolean(e?.shiftKey);

    if (dragMoved && box) {
      dragMoved = false;
      const minX = Math.min(box.x0, box.x1);
      const maxX = Math.max(box.x0, box.x1);
      const minY = Math.min(box.y0, box.y1);
      const maxY = Math.max(box.y0, box.y1);

      const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
      const picked = additive ? new Set(selectedUnitIds) : new Set();

      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
        const scr = projectTileToScreen(renderer, u.x, u.y);
        if (!scr) continue;
        if (scr.x >= minX && scr.x <= maxX && scr.y >= minY && scr.y <= maxY) {
          picked.add(u.id);
        }
      }

      selectedUnitIds = Array.from(picked);
      selectedBuildingId = null;
      if (selectedUnitIds.length > 0) playCivSfx('select');
      notify();
      return true;
    }

    dragMoved = false;
    const pt = p || (box ? { x: box.x0, y: box.y0 } : null);
    if (!pt) {
      notify();
      return true;
    }

    const tile = pickMapTile(renderer, pt.x, pt.y);
    const unitHit = pickPlayerUnit(pt, tile);
    if (unitHit) {
      const now = Date.now();
      const isDoubleClick =
        (e && Number(e.detail) >= 2) ||
        (lastUnitClick.typeId === unitHit.typeId && now - lastUnitClick.atMs <= DOUBLE_CLICK_MS);
      lastUnitClick = { unitId: unitHit.id, typeId: unitHit.typeId, atMs: now };

      if (isDoubleClick) {
        const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
        const picked = additive ? new Set(selectedUnitIds) : new Set();
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
          if (u.typeId !== unitHit.typeId) continue;
          if (Math.hypot(u.x - unitHit.x, u.y - unitHit.y) <= DOUBLE_CLICK_TYPE_RADIUS) {
            picked.add(u.id);
          }
        }
        selectedUnitIds = Array.from(picked);
      } else if (additive) {
        const set = new Set(selectedUnitIds);
        if (set.has(unitHit.id)) set.delete(unitHit.id);
        else set.add(unitHit.id);
        selectedUnitIds = Array.from(set);
      } else {
        selectedUnitIds = [unitHit.id];
      }

      selectedBuildingId = null;
      playCivSfx('select');
      notify();
      return true;
    }

    const bldHit = pickFriendlyBuilding(tile);
    if (bldHit) {
      selectedUnitIds = [];
      selectedBuildingId = bldHit.id;
      attackMoveArmed = false;
      playCivSfx('select');
      notify();
      return true;
    }

    if (!additive) {
      selectedUnitIds = [];
      selectedBuildingId = null;
      attackMoveArmed = false;
    }
    notify();
    return true;
  };

  /**
   * Handle short right-click contextual RTS orders (gather, build, attack, move,
   * attack_move when armed, or production building rally point).
   * Returns true if the right-click was consumed by Civ+RTS.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @param {PointerEvent | { shiftKey?: boolean }} [e]
   * @returns {boolean}
   */
  const handleRightClick = (p, e = null) => {
    if (!isActive() || !p) return false;

    if (pendingBuildTypeId) {
      pendingBuildTypeId = null;
      notify();
      return true;
    }

    syncOverlayAndUnits();
    const tile = pickMapTile(renderer, p.x, p.y);
    if (!tile) return false;
    const tx = tile.x;
    const ty = tile.y;

    // Production building rally point when a friendly building is selected and no units selected
    if (selectedUnitIds.length === 0 && selectedBuildingId != null) {
      if (typeof currentGame?.civSetRally === 'function') {
        currentGame.civSetRally(selectedBuildingId, tx, ty);
        playCivSfx('order', { orderType: 'move' });
        notify();
        return true;
      }
      return false;
    }

    if (selectedUnitIds.length === 0) return false;

    const queue = Boolean(e?.shiftKey);

    if (attackMoveArmed) {
      attackMoveArmed = false;
      currentGame?.civOrder?.(selectedUnitIds, {
        type: 'attack_move',
        x: tx,
        y: ty,
        formation: activeFormation,
        queue,
      });
      playCivSfx('order', { orderType: 'attack' });
      notify();
      return true;
    }

    const state = getState();

    // 1. Resource node -> gather
    const resources = Array.isArray(state?.civResources) ? state.civResources : [];
    let bestRes = null;
    let bestResDist = RESOURCE_ORDER_RADIUS;
    for (let i = 0; i < resources.length; i++) {
      const r = resources[i];
      if (!r || (Number.isFinite(r.amount) && r.amount <= 0)) continue;
      const d = Math.hypot(r.x - tx, r.y - ty);
      if (d <= bestResDist) {
        bestResDist = d;
        bestRes = r;
      }
    }
    if (bestRes) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'gather', resourceId: bestRes.id, queue });
      playCivSfx('order', { orderType: 'gather' });
      notify();
      return true;
    }

    // 2. Incomplete friendly building -> build
    const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
    let bestIncomplete = null;
    let bestIncDist = Infinity;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== PLAYER_FACTION_ID || b.completed) continue;
      if (b.hp !== undefined && b.hp <= 0) continue;
      if (!tileHitsBuilding(b, tx, ty, BUILDING_ORDER_PAD)) continue;
      const d = distToBuildingCenter(b, tx, ty);
      if (d < bestIncDist) {
        bestIncDist = d;
        bestIncomplete = b;
      }
    }
    if (bestIncomplete) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'build', buildingId: bestIncomplete.id, queue });
      playCivSfx('order', { orderType: 'gather' });
      notify();
      return true;
    }

    const isAlliedFaction = (targetFactionId) => {
      if (targetFactionId === PLAYER_FACTION_ID) return true;
      const rel = String(getDiplomacyState(state, PLAYER_FACTION_ID, targetFactionId) || '').toLowerCase();
      return rel === 'alliance' || rel === 'allied' || rel === 'ally';
    };

    // 3. Enemy unit -> attack unit (skip allies and submerged stealthed enemy subs)
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let bestEnemy = null;
    let bestEnemyDist = ENEMY_UNIT_ORDER_RADIUS;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.action === 'dead' || isAlliedFaction(u.factionId)) continue;
      if (isUnitStealthedTo(u, PLAYER_FACTION_ID, state)) continue;
      const d = Math.hypot(u.x - tx, u.y - ty);
      if (d <= bestEnemyDist) {
        bestEnemyDist = d;
        bestEnemy = u;
      }
    }
    if (bestEnemy) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'attack', unitId: bestEnemy.id, queue });
      playCivSfx('order', { orderType: 'attack' });
      notify();
      return true;
    }

    // 4. Enemy building -> attack building (skip allies)
    let bestEnemyBld = null;
    let bestEnemyBldDist = Infinity;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || isAlliedFaction(b.factionId)) continue;
      if (b.hp !== undefined && b.hp <= 0) continue;
      if (!tileHitsBuilding(b, tx, ty, BUILDING_ORDER_PAD)) continue;
      const d = distToBuildingCenter(b, tx, ty);
      if (d < bestEnemyBldDist) {
        bestEnemyBldDist = d;
        bestEnemyBld = b;
      }
    }
    if (bestEnemyBld) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'attack', buildingId: bestEnemyBld.id, queue });
      playCivSfx('order', { orderType: 'attack' });
      notify();
      return true;
    }

    // 5. Ground -> move (with active formation)
    currentGame?.civOrder?.(selectedUnitIds, {
      type: 'move',
      x: tx,
      y: ty,
      formation: activeFormation,
      queue,
    });
    playCivSfx('order', { orderType: 'move' });
    notify();
    return true;
  };

  return {
    get selectedUnitIds() { return selectedUnitIds; },
    get selectedBuildingId() { return selectedBuildingId; },
    get pendingBuildTypeId() { return pendingBuildTypeId; },
    get attackMoveArmed() { return attackMoveArmed; },
    get activeFormation() { return activeFormation; },
    get marquee() { return marquee; },
    isActive,
    getSelection,
    setGame,
    selectUnits,
    selectBuilding,
    setPendingBuild,
    setAttackMoveArmed,
    setFormation,
    setSelectedStance,
    saveControlGroup,
    recallControlGroup,
    getControlGroups,
    focusNextIdleVillager,
    issueStopOrder,
    clearSelection,
    syncSelection: syncOverlayAndUnits,
    handleKeyDown,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleRightClick,
    cancel,
  };
}
