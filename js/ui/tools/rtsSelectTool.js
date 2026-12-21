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
import { getTreeGrove } from '../../simulation/civTrees.js';
import { CIV_BUILDINGS } from '../../config/civUnits.js';
import { applicableUnitIds } from './groupOrders.js';

import { siteAtTile, siteOrderPayload, selectedBuilderIds, readSites, workerOrderOpts } from './siteOrders.js';
import { campaignActive } from '../../simulation/campaignIndustries.js';
import { getUnitHpBarLayout, estimateBuildingRoofHeight } from '../../renderer/civMarkers.js';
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
// Body capsule: segment feet->head (head above feet from getUnitHpBarLayout, which mirrors
// the ~26.6px*zoom*roleHeight render in civWorldLayer). Radius scales with zoom, clamped so
// taps far from any figure still deliberately miss at low zoom.
const UNIT_CAPSULE_RADIUS_MIN_PX = 12;
const UNIT_CAPSULE_RADIUS_MAX_PX = 28;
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
  /** @type {{ tx: number, ty: number } | null} */
  let selectedTreeTile = null;
  /** Selected resource node (berry bush, stone, ore...) id, inspected in the HUD. */
  let selectedResourceId = null;
  /** @type {string | null} */
  let hoveredTreeKey = null;
  /** @type {string | null} */
  let pendingBuildTypeId = null;
  /** @type {boolean} */
  let attackMoveArmed = false;
  /** W14c: next tap issues a move order (touch has no right button). */
  let moveArmed = false;
  /** W14c: next tap sets the selected production building's rally point. */
  let rallyArmed = false;
  /** W14c: touch Select mode - one-finger drag box-selects instead of panning. */
  let touchSelectMode = false;
  /** W14c: top-left tile of the placement ghost (touch: set by the first tap, confirmed by the second / Confirm). */
  let pendingAnchor = null;
  /** W14c: last hovered tile (mouse) used to position the ghost before any click. */
  let hoverTile = null;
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
    selectedTreeTile: selectedTreeTile ? { ...selectedTreeTile } : null,
    selectedResourceId,
    pendingBuildTypeId,
    attackMoveArmed,
    moveArmed,
    rallyArmed,
    touchSelectMode,
    pendingAnchor: pendingAnchor ? { ...pendingAnchor } : null,
    activeFormation,
    marquee: marquee ? { ...marquee } : null,
  });

  const footprintOf = (typeId) => {
    const def = CIV_BUILDINGS.find((b) => b && b.id === typeId);
    return {
      def,
      w: Math.max(1, Math.floor(Number(def?.footprint?.w ?? def?.w) || 1)),
      h: Math.max(1, Math.floor(Number(def?.footprint?.h ?? def?.h) || 1)),
    };
  };

  /** Ghost footprint + validity for the pending placement (null when none). */
  const getPlacement = () => {
    if (!pendingBuildTypeId) return null;
    const anchor = pendingAnchor || hoverTile;
    if (!anchor) return null;
    const { def, w, h } = footprintOf(pendingBuildTypeId);
    const st = getState();
    const map = st?.map;
    const blds = Array.isArray(st?.civBuildings) ? st.civBuildings : [];
    const tiles = [];
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const x = anchor.x + dx, y = anchor.y + dy;
        let ok = Boolean(map) && x >= 0 && y >= 0 && x < map.width && y < map.height;
        if (ok && !def?.waterOnly && map.tiles?.[y * map.width + x]?.terrain === 'water') ok = false;
        if (ok) {
          for (let i = 0; i < blds.length; i++) {
            const b = blds[i];
            if (!b || (Number(b.hp) || 0) <= 0) continue;
            if (x >= b.x && x < b.x + Math.max(1, b.w | 0) && y >= b.y && y < b.y + Math.max(1, b.h | 0)) { ok = false; break; }
          }
        }
        tiles.push({ x, y, ok });
      }
    }
    const dry = currentGame?.civBuild?.(pendingBuildTypeId, anchor.x, anchor.y, { dryRun: true });
    const ok = Boolean(dry && dry.ok !== false) && tiles.every((t) => t.ok);
    return { typeId: pendingBuildTypeId, name: def?.name || pendingBuildTypeId, x: anchor.x, y: anchor.y, w, h, tiles, ok, reason: ok ? null : (dry?.reason || 'invalid_terrain'), placed: Boolean(pendingAnchor), cost: def?.cost || null };
  };

  /** U3b: visible floating text at a tile (same event shape placePending already uses). */
  const pushNoWorkersFeedback = (at, text) => {
    const st = getState();
    if (!st) return;
    if (!Array.isArray(st.civFloatingEvents)) st.civFloatingEvents = [];
    st.civFloatingEvents.push({ type: 'error', x: at.x, y: at.y, text, color: '#f87171', tick: Number.isFinite(st.tick) ? st.tick : 0, ttl: 60, maxTtl: 60 });
    playCivSfx('select');
    notify();
  };

  /** Commit the ghost placement: spends resources, sends the SELECTED villagers (or nearest idle) to build. */
  const placePending = (anchor, keepPending = false) => {
    if (!pendingBuildTypeId || !anchor || !currentGame?.civBuild) return { ok: false, reason: 'nothing_pending' };
    syncOverlayAndUnits();
    const st0 = getState();
    const wopts = workerOrderOpts(st0, PLAYER_FACTION_ID);
    const res = currentGame.civBuild(pendingBuildTypeId, anchor.x, anchor.y, wopts);
    if (res?.reason === 'no_builders') {
      // Campaign: one instruction, then drop the ghost so the player can select villagers and place again.
      pushNoWorkersFeedback(anchor, 'Select villagers first, then place');
      pendingBuildTypeId = null;
      pendingAnchor = null;
      notify();
      return res;
    }
    if (res && res.ok !== false) {
      playCivSfx('order', { orderType: 'gather' });
      if (res.building?.id != null && selectedUnitIds.length === 0) selectedBuildingId = res.building.id;
      pendingAnchor = null;
      if (!keepPending) pendingBuildTypeId = null;
      notify();
      return res;
    }
    const st = getState();
    if (st) {
      if (!Array.isArray(st.civFloatingEvents)) st.civFloatingEvents = [];
      st.civFloatingEvents.push({ type: 'error', x: anchor.x, y: anchor.y, text: res?.reason ? 'Cannot build: ' + String(res.reason).replace(/_/g, ' ') : 'Cannot build here', color: '#f87171', tick: Number.isFinite(st.tick) ? st.tick : 0, ttl: 60, maxTtl: 60 });
    }
    playCivSfx('select');
    notify();
    return res || { ok: false, reason: 'failed' };
  };

  const confirmPlacement = () => (pendingAnchor ? placePending(pendingAnchor) : { ok: false, reason: 'no_ghost' });
  const cancelPlacement = () => { pendingBuildTypeId = null; pendingAnchor = null; if (renderer?.overlay) renderer.overlay.toolActive = false; notify(); };
  const armMove = (armed = true) => { syncOverlayAndUnits(); moveArmed = Boolean(armed) && selectedUnitIds.length > 0; if (moveArmed) { rallyArmed = false; attackMoveArmed = false; pendingBuildTypeId = null; pendingAnchor = null; } notify(); return moveArmed; };
  const armRally = (armed = true) => { rallyArmed = Boolean(armed) && selectedBuildingId != null; if (rallyArmed) { moveArmed = false; pendingBuildTypeId = null; pendingAnchor = null; } notify(); return rallyArmed; };
  const setTouchSelectMode = (on) => { touchSelectMode = Boolean(on); if (touchSelectMode) { moveArmed = false; } notify(); return touchSelectMode; };
  const orderRally = (tx, ty) => {
    const ok = currentGame?.civSetRallyPoint?.(selectedBuildingId, tx + 0.5, ty + 0.5);
    rallyArmed = false;
    if (ok) playCivSfx('order', { orderType: 'move' });
    notify();
    return Boolean(ok);
  };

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
      // Ring visibility: rtsEntityMode/toolActive written at tool lifecycle (app.setTool,
      // setPendingBuild/cancel below) and refreshed here from controller state only.
      renderer.overlay.rtsEntityMode = isActive();
      renderer.overlay.rtsMarquee = marquee ? { ...marquee } : null;
      renderer.overlay.selectedBuildingId = selectedBuildingId;
      renderer.overlay.selectedTreeTile = selectedTreeTile ? { ...selectedTreeTile } : null;
    }
  };

  const setHoveredTree = (grove) => {
    const key = grove ? grove.key : null;
    if (key === hoveredTreeKey) return;
    hoveredTreeKey = key;
    if (renderer && renderer.overlay) {
      renderer.overlay.hoveredTreeTile = grove ? { tx: grove.tx, ty: grove.ty, key: grove.key } : null;
    }
    // renderer.dirty is the write-only redraw flag (see js/renderer/apiMembers.js, js/main.js:285)
    if (renderer) renderer.dirty = true;
  };

  /** Grove under canvas point p (clicked tile first, then 1-tile canopy tolerance toward screen-bottom tiles). */
  const treeAtPoint = (p, tile) => {
    const state = getState();
    if (!state || !tile) return null;
    const tx = Math.floor(tile.x), ty = Math.floor(tile.y);
    const direct = getTreeGrove(state, tx, ty);
    if (direct && direct.amount > 0) return direct; // depleted stump is not a live, selectable tree
    // Canopies rise up-screen from their trunk: a canopy click on screen tile (tx,ty) belongs to the trunk at (tx+1,ty+1),
    // which projects directly below it (sy = (tx+ty)*HALF_H grows by 2*HALF_H).
    const behind = getTreeGrove(state, tx + 1, ty + 1);
    return behind && behind.amount > 0 ? behind : null;
  };

  const selectTree = (tx, ty, opts = {}) => {
    const state = getState();
    const g = state ? getTreeGrove(state, Math.floor(tx), Math.floor(ty)) : null;
    if (!g) return null;
    selectedTreeTile = { tx: g.tx, ty: g.ty };
    selectedResourceId = null;
    selectedUnitIds = [];
    selectedBuildingId = null;
    attackMoveArmed = false;
    if (!opts.silent) playCivSfx('select');
    notify();
    return { ...selectedTreeTile };
  };

  /** Nearest live resource node (berry bush, stone, ore...) within tap range of a picked map tile. */
  const pickResourceNode = (state, tile) => {
    const res = Array.isArray(state?.civResources) ? state.civResources : [];
    let best = null;
    let bd = 1.2;
    for (let i = 0; i < res.length; i++) {
      const r = res[i];
      if (!r || (Number.isFinite(r.amount) && r.amount <= 0)) continue;
      const d = Math.hypot(r.x - tile.x, r.y - tile.y);
      if (d <= bd) { bd = d; best = r; }
    }
    return best;
  };

  const selectResource = (id, opts = {}) => {
    const state = getState();
    const r = (state?.civResources || []).find((q) => q && q.id === id);
    if (!r) return null;
    selectedResourceId = r.id;
    selectedUnitIds = [];
    selectedBuildingId = null;
    selectedTreeTile = null;
    attackMoveArmed = false;
    if (!opts.silent) playCivSfx('select');
    notify();
    return r.id;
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
    selectedTreeTile = null;
    selectedResourceId = null;
    setHoveredTree(null);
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
    if (valid.length > 0) { selectedBuildingId = null; selectedTreeTile = null; }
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
      selectedTreeTile = null;
      selectedResourceId = null;
      attackMoveArmed = false;
    }
    if (!opts.silent && selectedBuildingId !== null) playCivSfx('select');
    notify();
    return selectedBuildingId;
  };

  const setPendingBuild = (typeId) => {
    pendingBuildTypeId = typeof typeId === 'string' && typeId.length > 0 ? typeId : null;
    if (renderer?.overlay) renderer.overlay.toolActive = Boolean(pendingBuildTypeId);
    pendingAnchor = null;
    moveArmed = false;
    rallyArmed = false;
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
    const n = currentGame?.civOrder?.(selectedUnitIds, { type: 'stop' });
    playCivSfx('order', { orderType: 'move' });
    notify();
    return n > 0;
  };

  const clearSelection = () => {
    selectedUnitIds = [];
    selectedBuildingId = null;
    selectedTreeTile = null;
    selectedResourceId = null;
    setHoveredTree(null);
    pendingBuildTypeId = null;
    attackMoveArmed = false;
    moveArmed = false;
    rallyArmed = false;
    pendingAnchor = null;
    marquee = null;
    dragging = false;
    dragMoved = false;
    notify();
  };

  const cancel = () => {
    const hadPending = pendingBuildTypeId !== null || attackMoveArmed || moveArmed || rallyArmed || marquee !== null || dragging;
    pendingBuildTypeId = null;
    pendingAnchor = null;
    moveArmed = false;
    rallyArmed = false;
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
  // Distance from screen point p to the vertical feet->head capsule of unit u (screen px).
  // Head = feet + getUnitHpBarLayout topOffset (negative, i.e. above feet on screen).
  const unitCapsuleDist = (p, u, scr) => {
    const zoom = Number(renderer?.camera?.zoom) || 1;
    const headOff = getUnitHpBarLayout(u.typeId, zoom).topOffset;
    const r = Math.min(UNIT_CAPSULE_RADIUS_MAX_PX, Math.max(UNIT_CAPSULE_RADIUS_MIN_PX, UNIT_CLICK_SCREEN_RADIUS_PX * zoom));
    const endPad = Math.min(12, Math.max(6, 5 * zoom));
    const ax = scr.x, ay = scr.y + endPad * 0.8, bx = scr.x, by = scr.y + headOff - endPad;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let tt = len2 > 0 ? ((p.x - ax) * dx + (p.y - ay) * dy) / len2 : 0;
    tt = Math.max(0, Math.min(1, tt));
    const d = Math.hypot(p.x - (ax + dx * tt), p.y - (ay + dy * tt));
    return { d, r };
  };

  const pickPlayerUnit = (p, t) => {
    const state = getState();
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let best = null;
    let bestDist = Infinity;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
      const scr = projectTileToScreen(renderer, u.x, u.y);
      if (scr && p) {
        const { d, r } = unitCapsuleDist(p, u, scr);
        // Normalised by radius so a nearer figure beats a farther larger one in crowds.
        const nd = d / r;
        if (d <= r && nd < bestDist) { bestDist = nd; best = u; }
      } else if (t) {
        const d = Math.hypot(u.x - t.x, u.y - t.y);
        if (d <= UNIT_CLICK_TILE_RADIUS && d < bestDist) { bestDist = d; best = u; }
      }
    }
    return best;
  };

  /**
   * Pick a friendly building at tile `t`, prioritizing production buildings.
   * @param {{ x: number, y: number } | null} t
   */
  const pickFriendlyBuilding = (t, p = null) => {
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
      // Screen-body hit: a click above the footprint (on the sprite/walls/roof) projects to
      // tiles screen-north of the footprint. Re-test with the point shifted down-screen by a
      // bounded amount (~1.2 tiles of vertical sprite), still requiring horizontal footprint
      // overlap, so ground clicks beside/behind the building don't false-positive.
      const tileHit = tileHitsBuilding(b, t.x, t.y, 0.25);
      let aboveHit = false;
      if (!tileHit && p && renderer) {
        // Roof/body hit: shift the click down-screen by the visible roof height and require
        // the shifted tile to land IN the footprint, plus the click itself within the
        // footprint's screen column (same tile x after shift is impossible in iso, so use
        // horizontal screen alignment with the footprint centre instead of tile bounds).
        const zoom = Number(renderer.camera?.zoom) || 1;
        const roofPx = estimateBuildingRoofHeight(b.typeId, b.eraIndex ?? b.era ?? 0, b.completed === false ? (Number.isFinite(b.buildProgress) && Number.isFinite(b.buildWork) && b.buildWork > 0 ? b.buildProgress / b.buildWork : 0.5) : 1) * zoom;
        const shiftPx = roofPx;
        const t2 = pickMapTile(renderer, p.x, p.y + shiftPx);
        const fw = Math.max(1, b.w || 1), fh = Math.max(1, b.h || 1);
        // Footprint ground centre (average of corner tiles), NOT a single tile centre:
        // for a 3x2 this is tile (x+w/2, y+h/2), ~26px below the (x+(w-1)/2) tile centre.
        const centre = projectTileToScreen(renderer, b.x + fw * 0.5, b.y + fh * 0.5);
        const halfWpx = (fw + fh) * 16 * zoom;
        const halfHpx = (fw + fh) * 8 * zoom;
        const inSpriteBox = centre && Math.abs(p.x - centre.x) <= halfWpx && p.y >= centre.y - roofPx - halfHpx && p.y <= centre.y + halfHpx;
        const aligned = Boolean(inSpriteBox);
        if (t2 && aligned && tileHitsBuilding(b, t2.x, t2.y, 0.25)) aboveHit = true;
      }
      if (!tileHit && !aboveHit) continue;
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
      if (touchSelectMode) { setTouchSelectMode(false); return true; } // Esc returns one-finger drag to pan
      if (selectedUnitIds.length > 0 || selectedBuildingId !== null || selectedTreeTile || selectedResourceId != null) {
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
        currentGame?.civOrder?.(applicableUnitIds(getState(), selectedUnitIds, 'attack'), {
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
      if (t) {
        const fp = footprintOf(pendingBuildTypeId);
        const anchor = { x: Math.floor(t.x) - Math.floor((fp.w - 1) / 2), y: Math.floor(t.y) - Math.floor((fp.h - 1) / 2) };
        const touch = e && e.pointerType === 'touch';
        if (touch && !(pendingAnchor && pendingAnchor.x === anchor.x && pendingAnchor.y === anchor.y)) {
          // touch: first tap only positions the ghost (no hover on iPad); tapping the same spot / Confirm places it
          pendingAnchor = anchor;
          notify();
          return true;
        }
        placePending(anchor, Boolean(e?.shiftKey));
        return true;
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
    if (!p) { setHoveredTree(null); return false; }
    if (!dragging || !marquee) {
      if (pendingBuildTypeId && !pendingAnchor) {
        const ht = pickMapTile(renderer, p.x, p.y);
        if (ht) {
          const fp = footprintOf(pendingBuildTypeId);
          hoverTile = { x: Math.floor(ht.x) - Math.floor((fp.w - 1) / 2), y: Math.floor(ht.y) - Math.floor((fp.h - 1) / 2) };
        }
      }
      if (!isActive() || pendingBuildTypeId || attackMoveArmed) { setHoveredTree(null); return false; }
      setHoveredTree(treeAtPoint(p, pickMapTile(renderer, p.x, p.y)));
      return false;
    }
    setHoveredTree(null);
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
      if (selectedUnitIds.length > 0) selectedTreeTile = null;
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
          // all units of that type currently on screen (falls back to a tile radius when the view size is unknown)
          const vw = renderer?.camera?.viewW, vh = renderer?.camera?.viewH;
          const scr = vw > 0 && vh > 0 ? projectTileToScreen(renderer, u.x, u.y) : null;
          if (scr ? (scr.x >= 0 && scr.x <= vw && scr.y >= 0 && scr.y <= vh) : Math.hypot(u.x - unitHit.x, u.y - unitHit.y) <= DOUBLE_CLICK_TYPE_RADIUS) {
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
      selectedTreeTile = null;
      selectedResourceId = null;
      playCivSfx('select');
      notify();
      return true;
    }

    const bldHit = pickFriendlyBuilding(tile, pt);
    if (bldHit) {
      selectedUnitIds = [];
      selectedBuildingId = bldHit.id;
      selectedTreeTile = null;
      selectedResourceId = null;
      attackMoveArmed = false;
      playCivSfx('select');
      notify();
      return true;
    }

    if (!additive && tile) {
      const grove = treeAtPoint(pt, tile);
      const gx = grove ? grove.tx : 0;
      const gy = grove ? grove.ty : 0;
      const occupied = grove && state && (
        renderer?.pickVehicle?.(pt.x, pt.y) != null ||
        (typeof currentGame?.tile === 'function' && ((currentGame.tile(gx, gy) || {}).building != null))
      );
      if (grove && !occupied) {
        selectedUnitIds = [];
        selectedBuildingId = null;
        selectedTreeTile = { tx: grove.tx, ty: grove.ty };
        selectedResourceId = null;
        attackMoveArmed = false;
        playCivSfx('select');
        notify();
        return true;
      }
    }

    if (!additive && tile && state) {
      const res = pickResourceNode(state, tile);
      if (res) {
        selectedUnitIds = [];
        selectedBuildingId = null;
        selectedTreeTile = null;
        selectedResourceId = res.id;
        attackMoveArmed = false;
        playCivSfx('select');
        notify();
        return true;
      }
    }

    if (!additive) {
      selectedUnitIds = [];
      selectedBuildingId = null;
      selectedTreeTile = null;
      selectedResourceId = null;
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
      if (typeof currentGame?.civSetRallyPoint === 'function') {
        return orderRally(Math.floor(tx), Math.floor(ty)) || true;
      }
      return false;
    }

    if (selectedUnitIds.length === 0) return false;

    const queue = Boolean(e?.shiftKey);

    // U3b (campaign only): unfinished site under the cursor (road/bridge job, city or civ building) gets the selected villagers
    if (campaignActive(getState())) {
      const site = siteAtTile(readSites(currentGame), Math.floor(tx), Math.floor(ty));
      const payload = site ? siteOrderPayload(site) : null;
      if (payload) {
        syncOverlayAndUnits();
        const builders = selectedBuilderIds(getState(), PLAYER_FACTION_ID);
        if (!builders.length) {
          pushNoWorkersFeedback({ x: site.x, y: site.y }, 'Select villagers to build');
          return true;
        }
        currentGame?.civOrder?.(builders, { ...payload, queue });
        playCivSfx('order', { orderType: 'gather' });
        notify();
        return true;
      }
    }

    const state = getState();

    // 0. A direct hit on an unfinished friendly site's footprint always means build (beats fuzzy resource proximity)
    {
      const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
      let direct = null;
      for (let i = 0; i < blds.length; i++) {
        const b = blds[i];
        if (!b || b.factionId !== PLAYER_FACTION_ID || b.completed) continue;
        if (b.hp !== undefined && b.hp <= 0) continue;
        if (!tileHitsBuilding(b, Math.floor(tx), Math.floor(ty), 0)) continue;
        direct = b;
        break;
      }
      if (direct) {
        currentGame?.civOrder?.(selectedUnitIds, { type: 'build', buildingId: direct.id, queue });
        playCivSfx('order', { orderType: 'gather' });
        notify();
        return true;
      }
    }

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
    if (!bestRes && state) {
      let bestGrove = null;
      let bestD = Infinity;
      const cx = Math.floor(tx), cy = Math.floor(ty);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const g = getTreeGrove(state, cx + dx, cy + dy);
          if (!g || !(g.amount > 0)) continue;
          const d = (dx === 0 && dy === 0) ? -1 : Math.hypot(g.tx + 0.5 - tx, g.ty + 0.5 - ty);
          if (d < bestD) { bestD = d; bestGrove = g; }
        }
      }
      if (bestGrove) {
        currentGame?.civOrder?.(applicableUnitIds(state, selectedUnitIds, 'gather'), { type: 'gather', treeTileX: bestGrove.tx, treeTileY: bestGrove.ty, queue });
        playCivSfx('order', { orderType: 'gather' });
        notify();
        return true;
      }
    }
    if (bestRes) {
      currentGame?.civOrder?.(applicableUnitIds(state, selectedUnitIds, 'gather'), { type: 'gather', resourceId: bestRes.id, queue });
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

  /**
   * Touch / single-tap handler (no right button on iPad): with villagers selected, a tap on a
   * resource node, tree grove, or other contextual target issues the same order as a right-click;
   * otherwise it behaves as a normal click-select (pointer down + up).
   * @param {{ x: number, y: number }} p
   * @param {any} [e]
   * @returns {boolean}
   */
  const handleTap = (p, e = null) => {
    if (!isActive() || !p) return false;
    if (pendingBuildTypeId) { // placement: touch tap positions / confirms the ghost
      if (!handlePointerDown(p, e)) return false;
      return true;
    }
    const tile = pickMapTile(renderer, p.x, p.y);
    if (rallyArmed && selectedBuildingId != null && tile) { orderRally(Math.floor(tile.x), Math.floor(tile.y)); return true; }
    if (moveArmed && selectedUnitIds.length > 0 && tile) {
      moveArmed = false;
      currentGame?.civOrder?.(selectedUnitIds, { type: 'move', x: tile.x, y: tile.y, formation: activeFormation, queue: false });
      playCivSfx('order', { orderType: 'move' });
      notify();
      return true;
    }
    if (selectedUnitIds.length > 0 && !attackMoveArmed && tile) {
      // tapping one of your own units / a finished building re-selects; everything else is a command
      const unitHit = pickPlayerUnit(p, tile);
      const bld = pickFriendlyBuilding(tile, p);
      const selectsInstead = unitHit || (bld && bld.completed !== false);
      if (!selectsInstead && handleRightClick(p, e)) return true;
    }
    if (!handlePointerDown(p, e)) return false;
    return handlePointerUp(p, e);
  };

  return {
    get selectedUnitIds() { return selectedUnitIds; },
    get selectedBuildingId() { return selectedBuildingId; },
    get selectedTreeTile() { return selectedTreeTile; },
    get pendingBuildTypeId() { return pendingBuildTypeId; },
    get attackMoveArmed() { return attackMoveArmed; },
    get activeFormation() { return activeFormation; },
    get marquee() { return marquee; },
    isActive,
    getSelection,
    selectResource,
    get selectedResourceId() { return selectedResourceId; },
    setGame,
    selectUnits,
    selectBuilding,
    selectTree,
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
    handleTap,
    getPlacement,
    confirmPlacement,
    cancelPlacement,
    armMove,
    armRally,
    setTouchSelectMode,
    get touchSelectMode() { return touchSelectMode; },
    get pendingAnchor() { return pendingAnchor; },
    get moveArmed() { return moveArmed; },
    get rallyArmed() { return rallyArmed; },
    cancel,
  };
}
