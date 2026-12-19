/**
 * Factory for drag-to-build tools (rail, road, demolish). Shows a live dry-run preview
 * (green/red + estimated cost) while dragging; commits on release.
 */
import { costText } from '../editorCost.js';
import { refusalLabel, NOT_ENOUGH_MONEY } from './refusal.js';
import { checkMoney } from '../../simulation/trackRules.js';
import { companyById } from '../../simulation/owner.js';
import { BRIDGE_TYPES, bridgeTypesAvailable, bridgeCostMult, bridgeType as bridgeTypeOf, bridgeSpanLimits } from '../../config/bridges.js';
import { RAIL_SELECTOR, selectorTrack, trackTypeAvailable } from '../../config/railTypes.js';
import { ROAD_TYPES, PLAYER_ROAD_TYPE_IDS, roadType as roadTypeOf, isSingleCarriagewayMode } from '../../config/roadTypes.js';
import { defaultRoadSurfaceFor } from '../../simulation/roadSurface.js';
import { isTechDrivenAges, isTrackTypeUnlocked, isRoadTypeUnlocked, isBridgeTypeUnlocked } from '../../simulation/techTree.js';
import { isProgressionGated } from '../../simulation/techTree.js';

/** Normalised rectangle {x0,y0,x1,y1} spanned by two tiles (demolish ghost outline). */
const rectOf = (a, b) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

/** Labels of the rail track selector (config/railTypes.js RAIL_SELECTOR). */
const RAIL_SEL_LABEL = { rail: 'Rail', electric: 'Electric', mono: 'Monorail', maglev: 'Maglev' };
import { SHAPES, SHAPE_LABEL, routeFor } from '../../simulation/shapes.js';
import { RCT_PIECES, allowedSlopes } from '../../simulation/rctBuilder.js';
import { DIRS } from '../../simulation/constants.js';
import { MAX_BRIDGE_LENGTH } from '../../simulation/trackRules.js';
import { gridTiles, GRID_MIN_SPACING, GRID_MAX_SPACING, GRID_DEFAULT_SPACING } from '../../simulation/roadGrid.js';
import { lTiles } from './geometry.js';
import { workerOrderOpts } from './siteOrders.js';
import { isDiagonalDrag, choosePiece } from './autorail.js';
import { planSummary, ghostLabel } from '../../renderer/layers/buildGhost.js';
import { screenToTileFloat, HEIGHT_STEP } from '../../renderer/iso.js';

/**
 * @typedef {Object} LineToolOptions
 * @property {string} id
 * @property {string} label
 * @property {string} hint
 * @property {(game:any, x0:number,y0:number,x1:number,y1:number, opts?:any)=>any} command
 * @property {()=>boolean} [direct] when true, command() handles the drag itself (no shape path / buildRoadPath)
 * @property {(x0:number,y0:number,x1:number,y1:number)=>{x:number,y:number}[]} tiles
 * @property {string|(()=>string)} sound
 * @property {'rail'|'road'} [layer] when set, enables shape modes (L/Diagonal/Curve/Circle, C cycles)
 * @property {boolean} [hover] show the hover ghost (one-tile dry run) for a tool without a road layer
 * @property {(res:any, plan:any[]|null)=>string} [summary] label head from a successful dry run (default planSummary)
 */

/**
 * Create a drag tool.
 * @param {import('../app.js').App} app
 * @param {LineToolOptions} o
 * @returns {import('./index.js').Tool}
 */
export function createLineTool(app, o) {
  // (rail unchanged by the highway flag)
  let start = null;
  let lastKey = '';
  let shape = 'L';
  let gridSpacing = GRID_DEFAULT_SPACING;
  // Unified mechanic: Straight (L) & Diagonal drag-to-build; Curve uses RCT piece-by-piece (ground curves, curved bridges, ramps)
  let rctCursor = null; // { x, y, dir, elev }
  let rctPiece = 'right_med';
  let rctSlope = 0; // -2..2 (steep only with the road/track `steep` trait)
  let rctPicked = false; // the user explicitly picked a piece chip (a slope chip then keeps a sloping arc instead of jumping to straight)
  let rctLevel = false; // 'Level ground' checkbox: cut/fill under a piece that clips terrain (rctBuilder opts.level)
  const rctHistory = [];
  const resolveSound = () => (typeof o.sound === 'function' ? o.sound() : o.sound);
  const isRctMode = () => (o.layer === 'road' || o.layer === 'rail') && shape === 'curve' && !o.direct?.() && typeof app.game?.planRctPiece === 'function';
  const rctOpts = () => {
    const railSel = railSelOf();
    const c = bridgeChoice();
    return {
      layer: o.layer,
      slope: rctSlope,
      level: rctLevel,
      auto: true, // builder UI: auto tunnel through hills / auto bridge span over valleys (the API default is off)
      roadType: o.layer === 'road' ? roadTypeCur().id : undefined,
      bridgeType: c === 'auto' ? 'auto' : c.id,
      trk: o.layer === 'rail' ? selectorTrack(railSel) : 0,
      electric: o.layer === 'rail' && railSel === 'electric',
    };
  };
  const activeCompany = () => {
    const st = app.game && app.game.state;
    if (!st) return null;
    return companyById(st, null) || st.company || null;
  };
  const econStamp = () => {
    const st = app.game && app.game.state;
    if (!st) return '';
    const c = activeCompany();
    const f = st.economy && Array.isArray(st.economy.factors) ? st.economy.factors[0] : 1;
    const pct = st.settings && st.settings.constructionCostPercent !== undefined ? st.settings.constructionCostPercent : 100;
    return `${st.editor ? 1 : 0},${c ? Math.floor(c.money) : 0},${f},${pct}`;
  };
  const unaffordableLabel = (err, runDry) => {
    if (err !== NOT_ENOUGH_MONEY) return err;
    const c = activeCompany();
    if (!c) return err;
    const saved = c.money;
    let price = null;
    try {
      c.money = Infinity;
      const probe = runDry();
      if (probe && probe.ok && Number.isFinite(probe.cost)) price = probe.cost;
    } finally {
      c.money = saved;
    }
    return refusalLabel(err, price, saved);
  };
  const fmtCost = (n) => costText(app.game, n);
  const rctPlanNow = () => (rctCursor && app.game?.planRctPiece ? app.game.planRctPiece(rctCursor, rctPiece, rctOpts()) : null);
  const rctPreviewData = (pl) => {
    const rt = o.layer === 'road' ? roadTypeCur() : null;
    let levelEntries = [];
    if (rctLevel && Array.isArray(pl.levelTiles)) {
      levelEntries = pl.levelTiles.map((lt) => ({ x: lt.x, y: lt.y, op: 'level', layer: 'other', kind: 'ground' }));
    } else if (rctLevel && Number.isInteger(pl.levelTiles) && pl.levelTiles > 0 && pl.ok && app.game?.state?.map) {
      const m = app.game.state.map;
      const lh = Number.isInteger(pl.levelHeight) ? pl.levelHeight : rctCursor?.elev;
      const seen = new Set();
      for (const pt of pl.tiles) {
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const lx = pt.x + dx, ly = pt.y + dy;
          if (lx < 0 || ly < 0 || lx >= m.width || ly >= m.height) continue;
          const idx = ly * m.width + lx;
          if (seen.has(idx)) continue;
          seen.add(idx);
          const mt = m.tiles[idx];
          if (mt && (lh === undefined || (mt.height | 0) !== lh)) {
            levelEntries.push({ x: lx, y: ly, op: 'level', layer: 'other', kind: 'ground' });
          }
        }
      }
    }
    const plan = pl.ok ? [
      ...pl.tiles.map((pt) => ({
        x: pt.x, y: pt.y, op: 'build', layer: o.layer, [o.layer]: pt.bits,
        level: pt.tunnel ? 'tunnel' : pt.elevated ? 'bridge' : null,
        ...(pt.elevated ? { deckH: pt.deckH } : {}),
        ...(pt.ramp ? { ramp: pt.ramp } : {}),
        ...(rt ? { roadType: rt.id, lanes: rt.lanes, highway: rt.highway } : {}),
        ...(pl.bridgeType ? { bridgeType: pl.bridgeType } : {}),
      })),
      ...levelEntries,
    ] : null;
    const isGroundCurve = !!(pl.ok && !pl.isBridge && !pl.isTunnel && pl.tiles.length >= 3 && pl.tiles.every((pt) => !pt.elevated && !pt.tunnel));
    const badTiles = !pl.ok ? (pl.badTiles || (rctCursor ? [{ x: rctCursor.x, y: rctCursor.y }] : [])) : null;
    return {
      plan: plan || [],
      ...(pl.shape ? { shapeGeom: pl.shape } : {}),
      ...(pl.bridgeType ? { bridgeType: pl.bridgeType } : {}),
      ...(pl.ok && rt ? { roadType: rt.id } : {}),
      ...(badTiles ? { badTiles } : {}),
      ...(isGroundCurve ? { path: pl.tiles.map((pt) => ({ x: pt.x, y: pt.y })) } : {}),
    };
  };
  const syncRctPreview = () => {
    if (!app.renderer?.overlay) return;
    if (!rctCursor) { app.renderer.overlay.preview = null; return; }
    const pl = rctPlanNow();
    if (!pl) { app.renderer.overlay.preview = null; return; }
    const st = app.game && app.game.state;
    const comp = activeCompany();
    const moneyErr = pl.ok && st && comp ? checkMoney(st, pl.cost || 0, comp) : null;
    const effOk = !!(pl.ok && !moneyErr);
    const effError = !pl.ok ? (pl.error || 'Not possible') : (moneyErr ? moneyErr.error : undefined);
    const tiles = pl.ok ? pl.tiles.map((pt) => ({ x: pt.x, y: pt.y })) : (pl.badTiles || [{ x: rctCursor.x, y: rctCursor.y }]);
    const label = effOk
      ? `${pl.isBridge ? 'Bridge ' : ''}${pl.isRamp ? (rctSlope > 0 ? '↗ ' : '↘ ') : ''}Elev ${rctCursor.elev} (${DIRS[rctCursor.dir].name}) · ${fmtCost(pl.cost)}`
      : (moneyErr ? refusalLabel(moneyErr.error, pl.cost || 0, comp.money) : effError);
    app.renderer.overlay.preview = {
      tiles, ok: effOk, cost: pl.ok ? pl.cost : undefined, error: effError, label,
      ...rctPreviewData(pl),
    };
  };
  const rctBuildNext = () => {
    if (!rctCursor || !app.game?.placeRctPiece) return { ok: false, error: 'Click a tile to set the curve start arrow' };
    const at = { x: rctCursor.x, y: rctCursor.y };
    const res = app.game.placeRctPiece(rctCursor, rctPiece, rctOpts());
    if (res.ok) {
      rctHistory.push(res.undoRecord);
      rctCursor = { ...res.nextCursor };
      app.exec?.(res, { x: at.x, y: at.y, sound: resolveSound() });
      syncRctPreview();
      app.ui?.updateHint?.();
    } else {
      app.exec?.(res, { x: at.x, y: at.y, sound: resolveSound() });
    }
    return res;
  };
  const rctUndoLast = () => {
    const rec = rctHistory.pop();
    if (!rec || !app.game?.undoRctPiece) return { ok: false, error: 'Nothing to undo' };
    const res = app.game.undoRctPiece(rec);
    if (res.ok) {
      rctCursor = { ...res.cursor };
      app.exec?.(res, { x: rctCursor.x, y: rctCursor.y, sound: 'demolish' });
      syncRctPreview();
      app.ui?.updateHint?.();
    }
    return res;
  };
  const shapesForLayer = () => (o.layer === 'road' ? ['L', 'arc', 'diag', 'curve', 'circle', 'grid'] : SHAPES);
  // Circle / Curve roads: 'exact' stores the drawn ellipse on the tiles (stays round when roads join later),
  // 'smooth' leaves the shape to the generic fit (old behaviour: re-fitted to every junction)
  let fit = 'exact';
  /** Stored shape for a road drag route (null = none). */
  const shapeOf = (r) => (o.layer === 'road' && fit === 'exact' && r && r.geom ? r.geom : null);
  // Circle / Curve roads: 'follow' drapes the road over the terrain (hills bend the drawn shape); 'level' levels
  // the ground under the road to one height first (game.buildRoadPath levelGround, simulation/levelRoad.js)
  let ground = 'follow';
  const levelOf = (r) => (o.layer === 'road' && ground === 'level' && r && r.geom ? { levelGround: true } : {});
  // road type (config/roadTypes.js ROAD_TYPES): Street 2 / Avenue 4 / Boulevard 6 / Highway. H cycles.
  let roadTypeId = 'street';
  let roadSurfaceId = ''; // explicit surface (dirt/gravel/cobble/asphalt); '' = era default (simulation/roadSurface.js)
  const roadTypeCur = () => roadTypeOf(roadTypeId) || ROAD_TYPES[0];
  // road builds get the highway flag and lane count of the chosen type; rail never gets lanes
  // Road Builder (T6): roadType is the registry id (tile.roadType); upgrade converts the existing road in place.
  const resolvedRoadSurface = () => (o.layer === 'road' ? (roadSurfaceId || defaultRoadSurfaceFor(app.game?.state) || '') : '');
  const roadOpts = () => {
    if (o.layer !== 'road') return { highway: false };
    const t = roadTypeCur();
    return { highway: t.highway, lanes: t.lanes, roadType: t.id, ...(roadSurfaceId ? { roadSurface: roadSurfaceId } : {}), upgrade, oneWayDir: dir };
  };
  let railMode = 'normal'; // rail and road: U cycles normal -> tunnel -> bridge -> normal
  // road only: G toggles upgrade mode (drag over an existing road converts it to the selected type)
  let upgrade = false;
  const cycleRoadType = (dir) => {
    const state = app.game?.state;
    const techAges = !!(state && isProgressionGated(state));
    const singleCarriageway = isSingleCarriagewayMode(state);
    const pool = singleCarriageway
      ? ROAD_TYPES.filter((t) => t.id === 'street')
      : ROAD_TYPES.filter((t) => PLAYER_ROAD_TYPE_IDS.includes(t.id));
    let idx = Math.max(0, pool.findIndex((t) => t.id === roadTypeId));
    for (let k = 0; k < pool.length; k++) {
      idx = (idx + dir + pool.length) % pool.length;
      if (!techAges || isRoadTypeUnlocked(state, pool[idx].id)) break;
    }
    roadTypeId = pool[idx].id;
    const t = roadTypeCur();
    lastKey = '';
    refresh();
    app.ui?.updateHint?.();
    app.toast?.(`Road type: ${t.name} (${t.lanes} lanes)`, 'info');
  };
  // rail track selector (config/railTypes.js RAIL_SELECTOR): ';' cycles Rail / Electric / Monorail / Maglev. Shared
  // with the station and depot tools through app.railSelector so one choice applies to every rail build.
  const railSelOf = () => app.railSelector || 'rail';
  // Bridge mode (U): the bridge type picked with K (0 = auto: fastest type that fits the span; then each type available this year)
  let bridgeSel = 0;
  const bridgeChoices = () => {
    const state = app.game.state;
    const list = isProgressionGated(state)
      ? BRIDGE_TYPES.filter((bt) => isBridgeTypeUnlocked(state, bt))
      : bridgeTypesAvailable(state.date.year);
    return ['auto', ...list];
  };
  const bridgeChoice = () => { const c = bridgeChoices(); return c[bridgeSel % c.length]; };
  // Road direction (V): 'reverse' flips one-way travel against the drag (sim: oneWayDir). Axis (R): piece orientation of
  // single-tile road clicks: 'auto' (from the cursor) | 'x' | 'y'.
  let dir = 'forward';
  let axis = 'auto';
  /** Bridge choices for the panel: index = bridgeSel (0 = auto), span limits heads included (bridges.js bridgeSpanLimits). */
  const bridgeInfo = () => bridgeChoices().map((c) => {
    if (c === 'auto') return { id: 'auto', name: 'Auto (fastest that fits)', speed: null, minLen: 0, maxLen: Infinity, costMult: null };
    const [minLen, maxLen] = bridgeSpanLimits(c);
    return { id: c.id, name: c.name, speed: c.speed, minLen, maxLen, costMult: bridgeCostMult(c) };
  });
  /** Single-tile road click with a pinned piece orientation (cmdTrack buildLine n===1 reads opts.axis). */
  const builderOpts = () => (o.layer === 'road' ? workerOrderOpts(app.game && app.game.state) : {});
  const pinOpts = (x0, y0, x1, y1) => (o.layer === 'road' && axis !== 'auto' && x0 === x1 && y0 === y1 ? { axis } : {});
  /** Single-tile autorail axis from cursor position inside the tile (matches up()). */
  const autorailAxis = (t) => {
    if (!autoOn() || !t || t.sx === undefined || !app.renderer?.camera) return null;
    const w = app.renderer.camera.screenToWorld(t.sx, t.sy);
    const h = app.renderer.heights?.centerH?.(t.x, t.y) ?? 0;
    const f = screenToTileFloat(w.x, w.y + Math.max(0, h) * HEIGHT_STEP);
    return choosePiece(f.x - t.x + 0.5, f.y - t.y + 0.5);
  };
  /** Label + extra preview fields from a dry-run result (bridge name in the label; bad tiles for the ghost). */
  const resultFields = (res, plan) => {
    const bt = res && res.bridgeType ? bridgeTypeOf(res.bridgeType) : null;
    const summary = o.summary && res && res.ok ? o.summary(res, plan) : plan ? planSummary(plan) : '';
    const head = bt ? [summary, `${bt.name} bridge`].filter(Boolean).join(' · ') : summary;
    return { badTiles: res && res.badTiles, bridgeType: res && res.bridgeType ? res.bridgeType : null, head };
  };
  /** Cost text for the drag preview pill: itemized when bridge + earthworks/leveling costs are present. */
  const costLabel = (res) => {
    const total = res && Number.isFinite(res.cost) ? res.cost : 0;
    const ew = res && Number.isFinite(res.earthworksCost) ? res.earthworksCost : 0;
    const br = res && Number.isFinite(res.bridgeCost) ? res.bridgeCost : 0;
    const hasLevel = ew > 0 || (res && ((Array.isArray(res.levelTiles) && res.levelTiles.length > 0) || (Number.isFinite(res.levelTiles) && res.levelTiles > 0)));
    if (app.game && app.game.state && app.game.state.editor) return 'free';
    if (br > 0 && hasLevel) {
      if (ew > 0) {
        return Math.abs((br + ew) - total) < 0.5
          ? `Bridge ${fmtCost(br)} + Level ${fmtCost(ew)} = ${fmtCost(total)}`
          : `Bridge ${fmtCost(br)} + Level ${fmtCost(ew)} · ${fmtCost(total)}`;
      }
      return `Bridge ${fmtCost(br)} + Level · ${fmtCost(total)}`;
    }
    if (ew > 0 && total > ew) return `Build ${fmtCost(total - ew)} + Level ${fmtCost(ew)} = ${fmtCost(total)}`;
    if (ew > 0) return `Level ${fmtCost(ew)}`;
    return fmtCost(total);
  };
  /**
   * Smart far-shore snapping: when dragging from land onto water (in Bridge mode or straight Ground mode with
   * autoBridge), raycast forward along the snapped cardinal axis up to MAX_BRIDGE_LENGTH tiles to find the
   * nearest valid land abutment on the far shore. Moving onto land past the far shore uses the cursor tile normally.
   */
  const snapFarShore = (s, e) => {
    if (!s || !e || (s.x === e.x && s.y === e.y)) return e;
    if (o.layer !== 'road' && o.layer !== 'rail') return e;
    if (o.direct?.() || (o.layer === 'road' && upgrade)) return e;
    if (railMode !== 'bridge' && !(railMode === 'normal' && shape === 'L')) return e;
    const map = app.game?.state?.map;
    if (!map || !map.tiles) return e;
    const W = map.width, H = map.height;
    if (s.x < 0 || s.y < 0 || s.x >= W || s.y >= H) return e;
    if (e.x < 0 || e.y < 0 || e.x >= W || e.y >= H) return e;
    const startTile = map.tiles[s.y * W + s.x];
    const endTile = map.tiles[e.y * W + e.x];
    if (!startTile || startTile.terrain === 'water') return e;
    if (!endTile || endTile.terrain !== 'water') return e;
    const dx = e.x - s.x, dy = e.y - s.y;
    const alongX = Math.abs(dx) >= Math.abs(dy);
    const stepX = alongX ? Math.sign(dx) : 0;
    const stepY = alongX ? 0 : Math.sign(dy);
    const curDist = Math.max(1, alongX ? Math.abs(dx) : Math.abs(dy));
    const maxDist = MAX_BRIDGE_LENGTH - 1;
    for (let d = curDist; d <= maxDist; d++) {
      const tx = s.x + stepX * d;
      const ty = s.y + stepY * d;
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) break;
      const tile = map.tiles[ty * W + tx];
      if (tile && tile.terrain !== 'water') return { ...e, x: tx, y: ty };
    }
    return e;
  };
  // OTTD autorail (always on for rail, like OTTD's rail tool): diagonal drags lay the staircase, single clicks pick X/Y from the cursor
  const autoOn = () => o.layer === 'rail';
  /** Shape actually used for a drag: rail avoids sharp 90-degree L-turns by routing 2D drags along a 45-degree diagonal + straight run. */
  const effShape = (x0, y0, x1, y1) => {
    // a single tile (hover / click) has no diagonal or curve: build the plain piece (circle keeps its min radius)
    if (x0 === x1 && y0 === y1 && (shape === 'diag' || shape === 'curve')) return 'L';
    if (shape === 'L' && autoOn() && railMode === 'normal' && x0 !== x1 && y0 !== y1) return 'diag';
    return shape === 'L' && autoOn() && isDiagonalDrag(x0, y0, x1, y1) ? 'diag' : shape;
  };
  /** @type {{ok:boolean,label:string}} */
  let lastResult = { ok: false, label: '', plan: null };
  // Hover ghost (no drag yet): the single tile a click would change, from a one-tile dry run. Memoised on the
  // tile + tool options (one entry; cleared after each build). `lastHover` is the tile to refresh on option changes.
  let lastHover = null;
  let hoverMemo = { key: '', res: null };
  /** Tool shows a hover ghost (road build/upgrade and demolish; convert-to-tram keeps plain diamonds). */
  const hoverable = () => (o.layer === 'road' && !o.direct?.()) || !!o.ghostRect || !!o.hover;
  /** Re-run the preview for the current drag, or for the hovered tile when not dragging. */
  const refresh = () => { if (isRctMode()) syncRctPreview(); else if (start) preview(start); else if (lastHover) hoverPreview(lastHover); };
  const shapeTiles = (x0, y0, x1, y1) => {
    if (o.direct?.()) return o.tiles(x0, y0, x1, y1); // rectangle modes preview their own tile set
    const sh = effShape(x0, y0, x1, y1);
    if (o.layer === 'road' && sh === 'grid') return gridTiles(x0, y0, x1, y1, gridSpacing);
    if (sh === 'L') return o.tiles(x0, y0, x1, y1);
    const r = sh === 'circle' && o.layer === 'rail' ? routeFor('circle', x0, y0, x0 + Math.max(3, Math.abs(x1 - x0), Math.abs(y1 - y0)), y0) : routeFor(sh, x0, y0, x1, y1);
    return r ? r.path : lTiles(x0, y0, x1, y1);
  };
  const bridgeOpts = () => { const c = bridgeChoice(); return { bridgeType: c === 'auto' ? 'auto' : c.id }; };
  const railOptsObj = () => app.railOpts || {};
  const isTwinOn = () => {
    const ro = railOptsObj();
    return o.layer === 'rail' && !isRctMode() && !!ro.twinTrack && !o.direct?.();
  };
  const build = (g, x0, y0, x1, y1, opts) => {
    const tunnel = railMode === 'tunnel';
    const bridge = railMode === 'bridge';
    const railSel = railSelOf();
    const rsel = o.layer === 'rail' ? { trk: selectorTrack(railSel), electric: railSel === 'electric' } : {};
    // A direct mode (road <-> tram convert) always runs its own command over the rectangle; the L/diag/curve
    // shapes only pick preview tiles (o.tiles), so a diagonal drag must not be routed through buildRoadPath.
    if (o.direct?.()) return o.command(g, x0, y0, x1, y1, opts);
    const sh = effShape(x0, y0, x1, y1);
    if (o.layer === 'road' && sh === 'grid') {
      if (tunnel || bridge) return { ok: false, error: 'City grids must be on the ground' };
      return g.buildRoadGrid(x0, y0, x1, y1, { ...opts, ...roadOpts(), spacing: gridSpacing });
    }
    const r = sh === 'L' ? null : (sh === 'circle' && o.layer === 'rail' ? routeFor('circle', x0, y0, x0 + Math.max(3, Math.abs(x1 - x0), Math.abs(y1 - y0)), y0) : routeFor(sh, x0, y0, x1, y1));
    const isStraight = (x0 === x1 || y0 === y1) && (x0 !== x1 || y0 !== y1);
    const autoBridge = !r && !tunnel && !bridge && isStraight && (o.layer === 'road' || o.layer === 'rail') && !(o.layer === 'road' && upgrade);
    if (isTwinOn()) {
      const tiles = r ? r.path : o.tiles(x0, y0, x1, y1);
      if (tiles.length >= 2 && typeof g.buildTwinRailPath === 'function') {
        if (r && tunnel) return { ok: false, error: 'Tunnels must be straight' };
        if (r && bridge) return { ok: false, error: 'Bridges must be straight' };
        const ro = railOptsObj();
        return g.buildTwinRailPath(tiles, {
          ...opts,
          ...rsel,
          ...(r && r.loop ? { loop: r.loop } : {}),
          tunnel,
          bridge,
          ...(autoBridge ? { autoBridge: true } : {}),
          ...(bridge || autoBridge ? bridgeOpts() : {}),
          side: ro.twinSide ?? 1,
          autoSignals: ro.autoSignals !== false,
        });
      }
    }
    if (!r) return o.command(g, x0, y0, x1, y1, { ...opts, ...roadOpts(), tunnel, bridge, ...(autoBridge ? { autoBridge: true } : {}), ...rsel, ...(bridge || autoBridge ? bridgeOpts() : {}) });
    if (tunnel) return { ok: false, error: 'Tunnels must be straight' };
    if (bridge) return { ok: false, error: 'Bridges must be straight' };
    const fn = o.layer === 'rail' ? g.buildRailPath : g.buildRoadPath;
    const geom = shapeOf(r);
    return fn.call(g, r.path, { ...opts, ...roadOpts(), loop: r.loop, ...rsel, ...(geom ? { shape: geom } : {}), ...levelOf(r) });
  };

  const preview = (end) => {
    if (!start || !end) return;
    const effEnd = snapFarShore(start, end);
    const sh = effShape(start.x, start.y, effEnd.x, effEnd.y);
    const railAxis = start.x === effEnd.x && start.y === effEnd.y && sh === 'L' ? autorailAxis(effEnd) : null;
    const ro = railOptsObj();
    const twinKey = isTwinOn() ? `,twin,${ro.twinSide ?? 1},${ro.autoSignals !== false ? 1 : 0}` : '';
    const key = `${shape},${gridSpacing},${fit},${ground},${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' ? resolvedRoadSurface() : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${railSelOf()},${dir},${axis},${railAxis || ''}${twinKey},${econStamp()},${start.x},${start.y},${effEnd.x},${effEnd.y}`;
    if (key !== lastKey) {
      lastKey = key;
      const dryOpts = { dryRun: true, plan: true, ...pinOpts(start.x, start.y, effEnd.x, effEnd.y), ...(railAxis ? { axis: railAxis } : {}), ...roadOpts(), tunnel: railMode === 'tunnel', bridge: railMode === 'bridge', ...bridgeOpts() };
      const res = build(app.game, start.x, start.y, effEnd.x, effEnd.y, dryOpts);
      const plan = res && Array.isArray(res.plan) ? res.plan : null;
      const f = resultFields(res, plan);
      const twinBad = isTwinOn() && res && !res.ok && Array.isArray(res.badTiles) ? res.badTiles : null;
      const mergedBad = twinBad
        ? [...(f.badTiles || []), ...twinBad].filter((pt, idx, arr) => arr.findIndex((q) => q.x === pt.x && q.y === pt.y) === idx)
        : f.badTiles;
      const twinPathB = isTwinOn() && res && !res.ok && Array.isArray(res.pathB) ? res.pathB : null;
      const errLabel = res && !res.ok
        ? unaffordableLabel(res.error || 'Not possible', () => build(app.game, start.x, start.y, effEnd.x, effEnd.y, { ...dryOpts, plan: false }))
        : 'Not possible';
      lastResult = res && res.ok
        ? { ok: true, label: ghostLabel(f.head, costLabel(res)), plan, badTiles: f.badTiles, bridgeType: f.bridgeType, levelH: Number.isInteger(res.levelHeight) ? res.levelHeight : null }
        : { ok: false, error: res && res.error ? res.error : undefined, label: errLabel, plan, badTiles: mergedBad, pathB: twinPathB, bridgeType: f.bridgeType };
    }
    const baseTiles = shapeTiles(start.x, start.y, effEnd.x, effEnd.y);
    const tiles = !lastResult.ok && lastResult.pathB ? [...baseTiles, ...lastResult.pathB] : baseTiles;
    const geom = !o.direct?.() && sh !== 'L' ? shapeOf(routeFor(sh, start.x, start.y, effEnd.x, effEnd.y)) : null;
    // road ghost data (T7 renderer draws the real road-type width along `path`); convert mode stays plain
    const road = o.layer === 'road' && !o.direct?.();
    const rect = o.ghostRect ? rectOf(start, effEnd) : null;
    app.renderer.overlay.preview = {
      tiles, ok: lastResult.ok, label: lastResult.label,
      ...(!lastResult.ok && lastResult.error ? { error: lastResult.error } : {}),
      ...(lastResult.plan ? { plan: lastResult.plan } : {}),
      ...(lastResult.badTiles ? { badTiles: lastResult.badTiles } : {}),
      ...(lastResult.bridgeType ? { bridgeType: lastResult.bridgeType } : {}),
      ...(road ? { roadType: roadTypeId, ...(resolvedRoadSurface() ? { roadSurface: resolvedRoadSurface() } : {}), upgrade, ...(sh !== 'grid' && !upgrade ? { path: tiles } : {}), ...(geom && !upgrade ? { shapeGeom: geom } : {}), ...(Number.isInteger(lastResult.levelH) ? { levelH: lastResult.levelH } : {}) } : {}),
      ...(rect ? { rect } : {}),
    };
  };

  /** Hover ghost for the tile under the cursor (no drag): what a click would build / remove right now. */
  const hoverPreview = (t) => {
    if (!t || start) return;
    lastHover = t;
    const sh = effShape(t.x, t.y, t.x, t.y);
    const railAxis = sh === 'L' ? autorailAxis(t) : null;
    const dryOpts = { dryRun: true, plan: true, ...pinOpts(t.x, t.y, t.x, t.y), ...(railAxis ? { axis: railAxis } : {}), ...roadOpts(), tunnel: railMode === 'tunnel', bridge: railMode === 'bridge', ...bridgeOpts() };
    const key = `${shape},${fit},${ground},${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' ? resolvedRoadSurface() : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${railSelOf()},${dir},${axis},${railAxis || ''},${econStamp()},${t.x},${t.y}`;
    if (key !== hoverMemo.key) {
      hoverMemo = { key, res: build(app.game, t.x, t.y, t.x, t.y, dryOpts) };
    }
    const res = hoverMemo.res;
    const ok = !!(res && res.ok);
    const plan = res && Array.isArray(res.plan) ? res.plan : null;
    const f = resultFields(res, plan);
    const label = ok
      ? ghostLabel(f.head, costLabel(res))
      : (res && res.error === NOT_ENOUGH_MONEY
        ? unaffordableLabel(res.error, () => build(app.game, t.x, t.y, t.x, t.y, { ...dryOpts, plan: false }))
        : ((res && res.error) || (upgrade && o.layer === 'road' ? 'No road to upgrade' : 'Not possible')));
    const road = o.layer === 'road' && !o.direct?.();
    const hr = road && sh === 'circle' ? routeFor('circle', t.x, t.y, t.x, t.y) : null;
    const hTiles = hr ? hr.path : [t];
    const hGeom = hr ? shapeOf(hr) : null;
    const hLevel = res && Number.isInteger(res.levelHeight) ? res.levelHeight : null;
    app.renderer.overlay.preview = {
      tiles: hTiles, ok, label,
      ...(plan ? { plan } : {}),
      ...(f.badTiles ? { badTiles: f.badTiles } : {}),
      ...(f.bridgeType ? { bridgeType: f.bridgeType } : {}),
      ...(road ? { roadType: roadTypeId, ...(resolvedRoadSurface() ? { roadSurface: resolvedRoadSurface() } : {}), upgrade, ...(sh !== 'grid' && !upgrade ? { path: hTiles } : {}), ...(hGeom && !upgrade ? { shapeGeom: hGeom } : {}), ...(hLevel !== null ? { levelH: hLevel } : {}) } : {}),
      ...(o.ghostRect ? { rect: { x0: t.x, y0: t.y, x1: t.x, y1: t.y } } : {}),
    };
  };

  return {
    id: o.id,
    label: o.label,
    get hint() {
      // Two-part hint: a main sentence plus a smaller line of key hints (main.js renders both).
      const main = (typeof o.hint === 'function' ? o.hint() : o.hint);
      const keys = [];
      if (o.layer) keys.push(`C shape: ${shape === 'grid' ? `Grid (${gridSpacing}t)` : SHAPE_LABEL[shape]}`);
      if (o.layer === 'rail' || o.layer === 'road') {
        keys.push(`U mode: ${railMode === 'tunnel' ? 'Tunnel' : railMode === 'bridge' ? 'Bridge' : 'Surface'}`);
        if (railMode === 'bridge') { const c = bridgeChoice(); keys.push(`K type: ${c === 'auto' ? 'Auto (fastest that fits)' : `${c.name}, ${c.speed} km/h`}`); }
      }
      if (o.layer === 'rail') keys.push(`; track: ${RAIL_SEL_LABEL[railSelOf()]} (Rail / Electric / Monorail / Maglev)`);
      if (o.layer === 'road') {
        keys.push(`Tab/H type: ${roadTypeCur().name}`);
        keys.push(upgrade ? 'Upgrade: drag over road (G = build)' : 'G mode: Build (G = upgrade)');
        keys.push(`V one-way: ${dir === 'reverse' ? 'Reverse' : 'Along drag'} · R piece: ${axis === 'auto' ? 'Auto' : axis.toUpperCase()}`);
      }
      if (isRctMode()) {
        keys.push('RCT Curve/Bridge: Click start · Enter build · Backspace undo · ←/↑/→ piece · Q/F/E slope · R rotate');
      }
      return { main, keys: keys.join(' · ') };
    },
    key(e) {
      if (!o.layer) return false;
      if (isRctMode()) {
        const k = e.key;
        if (k === 'Enter' || k === ' ') { rctBuildNext(); return true; }
        if (k === 'Backspace') { rctUndoLast(); return true; }
        if (k === 'r' || k === 'R') { if (rctCursor) { rctCursor.dir = (rctCursor.dir + 1) % 4; syncRctPreview(); app.ui?.updateHint?.(); } return true; }
        if (k === 'ArrowUp') { rctPiece = 'straight'; syncRctPreview(); return true; }
        if (k === 'ArrowLeft') { rctPiece = 'left_med'; rctSlope = 0; syncRctPreview(); return true; }
        if (k === 'ArrowRight') { rctPiece = 'right_med'; rctSlope = 0; syncRctPreview(); return true; }
        if (k === 'q' || k === 'Q') { rctPiece = 'straight'; rctSlope = 1; syncRctPreview(); return true; }
        if (k === 'e' || k === 'E') { rctPiece = 'straight'; rctSlope = -1; syncRctPreview(); return true; }
        if (k === 'f' || k === 'F') { rctSlope = 0; syncRctPreview(); return true; }
      }
      if ((o.layer === 'rail' || o.layer === 'road') && (e.key === 'u' || e.key === 'U')) {
        railMode = railMode === 'normal' ? 'tunnel' : railMode === 'tunnel' ? 'bridge' : 'normal';
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        const desc = railMode === 'tunnel' ? 'tunnel (underground)' : railMode === 'bridge' ? 'bridge (over valley)' : 'surface';
        app.toast?.(`${o.layer === 'road' ? 'Road' : 'Rail'}: ${desc}`, 'info');
        return true;
      }
      if (railMode === 'bridge' && (e.key === 'k' || e.key === 'K') && (o.layer === 'rail' || o.layer === 'road')) {
        // bridge type picker: cycles auto -> each type available this year (speed and cost in the toast)
        bridgeSel = (bridgeSel + 1) % bridgeChoices().length;
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        const c = bridgeChoice();
        app.toast?.(c === 'auto' ? 'Bridge: Auto (fastest type that fits the span)' : `Bridge: ${c.name}, ${c.speed} km/h, cost x${bridgeCostMult(c).toFixed(2)}`, 'info');
        return true;
      }
      if (o.layer === 'rail' && e.key === ';') {
        // OpenTTD: a track type is offered only after its intro year (or tech unlock in Tech-Driven Ages mode)
        const state = app.game.state;
        const techAges = isProgressionGated(state);
        let railSel = railSelOf();
        for (let k = 0; k < RAIL_SELECTOR.length; k++) {
          railSel = RAIL_SELECTOR[(RAIL_SELECTOR.indexOf(railSel) + 1) % RAIL_SELECTOR.length];
          const avail = techAges
            ? isTrackTypeUnlocked(state, selectorTrack(railSel), railSel === 'electric')
            : trackTypeAvailable(selectorTrack(railSel), state.date.year);
          if (avail) break;
        }
        app.railSelector = railSel;
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(`Rail track: ${RAIL_SEL_LABEL[railSel]}`, 'info');
        return true;
      }
      // Road type keys: digits 1-5 are the global tool hotkeys (ui/hotkeys.js), so the road tool cycles with
      // Tab / Shift+Tab (and H, as before). G toggles upgrade mode (G is also the Issues window key; the tool wins while active).
      if (o.layer === 'road' && (e.key === 'v' || e.key === 'V')) {
        dir = dir === 'forward' ? 'reverse' : 'forward';
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(`One-way direction: ${dir === 'reverse' ? 'Reverse (against the drag)' : 'Along the drag'}`, 'info');
        return true;
      }
      if (o.layer === 'road' && (e.key === 'r' || e.key === 'R')) {
        axis = axis === 'auto' ? 'x' : axis === 'x' ? 'y' : 'auto';
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(`Piece orientation: ${axis === 'auto' ? 'Auto (from cursor)' : axis.toUpperCase()}`, 'info');
        return true;
      }
      if (o.layer === 'road' && (e.key === 'Tab' || e.key === 'h' || e.key === 'H')) {
        cycleRoadType(e.key === 'Tab' && e.shiftKey ? -1 : 1);
        return true;
      }
      if (o.layer === 'road' && (e.key === 'g' || e.key === 'G')) {
        upgrade = !upgrade;
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(upgrade ? 'Road: upgrade mode (drag over existing road)' : 'Road: build mode', 'info');
        return true;
      }
      if (o.layer === 'road' && shape === 'grid' && (e.key === '[' || e.key === ']')) {
        gridSpacing = Math.max(GRID_MIN_SPACING, Math.min(GRID_MAX_SPACING, gridSpacing + (e.key === ']' ? 1 : -1)));
        lastKey = '';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(`Grid block spacing: ${gridSpacing} tiles`, 'info');
        return true;
      }
      if (e.key !== 'c' && e.key !== 'C') return false;
      const list = shapesForLayer();
      shape = list[(list.indexOf(shape) + 1) % list.length];
      lastKey = '';
      refresh();
      app.ui?.updateHint?.();
      app.toast?.(`Shape: ${shape === 'grid' ? `Grid (${gridSpacing}t)` : SHAPE_LABEL[shape]}`, 'info');
      return true;
    },
    down(t) {
      if (isRctMode()) {
        if (!t) return;
        if (rctCursor && rctCursor.x === t.x && rctCursor.y === t.y) {
          rctCursor.dir = (rctCursor.dir + 1) % 4;
        } else {
          const tile = app.game.state.map.tiles[t.y * app.game.state.map.width + t.x];
          const baseElev = tile && tile.bridgeDeck !== undefined ? Math.round(tile.bridgeDeck) : (tile ? (tile.terrain === 'water' ? 1 : (tile.height | 0)) : 0);
          rctCursor = { x: t.x, y: t.y, dir: rctCursor ? rctCursor.dir : 1, elev: baseElev };
        }
        syncRctPreview();
        app.ui?.updateHint?.();
        return;
      }
      start = { x: t.x, y: t.y };
      lastKey = '';
      preview(t);
    },
    move(t) {
      if (!t) { refresh(); return; }
      if (isRctMode()) {
        if (rctCursor) syncRctPreview();
        else if (t && app.renderer?.overlay && app.game?.planRctPiece) {
          const tile = app.game.state.map.tiles[t.y * app.game.state.map.width + t.x];
          const baseElev = tile && tile.bridgeDeck !== undefined ? Math.round(tile.bridgeDeck) : (tile ? (tile.terrain === 'water' ? 1 : (tile.height | 0)) : 0);
          const hoverCur = { x: t.x, y: t.y, dir: 1, elev: baseElev };
          const pl = app.game.planRctPiece(hoverCur, rctPiece, rctOpts());
          const st = app.game && app.game.state;
          const comp = activeCompany();
          const moneyErr = pl && pl.ok && st && comp ? checkMoney(st, pl.cost || 0, comp) : null;
          const effOk = !!(pl && pl.ok && !moneyErr);
          app.renderer.overlay.preview = {
            tiles: pl && pl.ok ? pl.tiles.map((pt) => ({ x: pt.x, y: pt.y })) : [{ x: t.x, y: t.y }],
            ok: effOk,
            ...(moneyErr ? { error: moneyErr.error } : {}),
            label: effOk
              ? `Click to place curve/bridge start arrow · ${fmtCost(pl.cost || 0)}`
              : (moneyErr ? refusalLabel(moneyErr.error, pl.cost || 0, comp.money) : ((pl && pl.error) || 'Click to place start arrow')),
            ...(pl ? rctPreviewData(pl) : {}),
          };
        }
        return;
      }
      if (start) preview(t);
      else if (hoverable()) hoverPreview(t);
      else app.renderer.overlay.preview = { tiles: [t], ok: true };
    },
    up(t) {
      if (isRctMode()) return;
      if (!start) return;
      const s = start;
      start = null;
      lastKey = '';
      app.renderer.overlay.preview = null;
      const effEnd = snapFarShore(s, t);
      // single-tile autorail click: pick the X/Y piece from the cursor's place inside the tile
      let opts = {};
      if (autoOn() && s.x === effEnd.x && s.y === effEnd.y && shape === 'L' && effEnd.sx !== undefined) {
        const w = app.renderer.camera.screenToWorld(effEnd.sx, effEnd.sy);
        // the tile's surface sits h*HEIGHT_STEP above the flat projection: shift the point back down by that
        const h = app.renderer.heights?.centerH?.(effEnd.x, effEnd.y) ?? 0;
        const f = screenToTileFloat(w.x, w.y + Math.max(0, h) * HEIGHT_STEP);
        opts = { axis: choosePiece(f.x - effEnd.x + 0.5, f.y - effEnd.y + 0.5) };
      } else opts = pinOpts(s.x, s.y, effEnd.x, effEnd.y);
      const bOpts = builderOpts();
      const res = build(app.game, s.x, s.y, effEnd.x, effEnd.y, { ...opts, ...bOpts });
      // U3b: a committed road/bridge with no selected villagers gets no workers (sim no longer auto-picks): say so
      if (o.layer === 'road' && bOpts.builderIds && !bOpts.builderIds.length && res && res.ok !== false && !res.dryRun) {
        const st = app.game && app.game.state;
        if (st) {
          if (!Array.isArray(st.civFloatingEvents)) st.civFloatingEvents = [];
          st.civFloatingEvents.push({ type: 'error', x: effEnd.x, y: effEnd.y, text: 'No workers: select villagers to build', color: '#f87171', tick: Number.isFinite(st.tick) ? st.tick : 0, ttl: 60, maxTtl: 60 });
        }
      }
      const area = (res && res.area) || { x0: Math.min(s.x, effEnd.x), y0: Math.min(s.y, effEnd.y), x1: Math.max(s.x, effEnd.x), y1: Math.max(s.y, effEnd.y) };
      app.exec(res, { x: effEnd.x, y: effEnd.y, sound: resolveSound(), area });
      // the tile is now changed: re-show what the next click would do (memo cleared, so the dry run is fresh)
      if (hoverable()) { hoverMemo = { key: '', res: null }; hoverPreview(t); }
    },
    getOptions() {
      return {
        layer: o.layer || null,
        shape,
        gridSpacing: o.layer === 'road' ? gridSpacing : GRID_DEFAULT_SPACING,
        fit: o.layer === 'road' ? fit : 'smooth',
        ground: o.layer === 'road' ? ground : 'follow',
        railMode,
        highway: o.layer === 'road' ? roadTypeCur().highway : false,
        roadType: o.layer === 'road' ? roadTypeCur().id : null,
        roadSurface: o.layer === 'road' ? (roadSurfaceId || null) : null,
        upgrade: o.layer === 'road' ? upgrade : false,
        level: railMode, // alias of railMode (Road Builder level buttons)
        railSel: railSelOf(),
        twinTrack: o.layer === 'rail' ? !!railOptsObj().twinTrack : false,
        autoSignals: o.layer === 'rail' ? railOptsObj().autoSignals !== false : true,
        twinSide: o.layer === 'rail' ? (railOptsObj().twinSide ?? 1) : 1,
        bridgeSel,
        dir: o.layer === 'road' ? dir : 'forward',
        axis: o.layer === 'road' ? axis : 'auto',
        bridgeChoices: bridgeInfo(),
        rctCursor,
        rctPiece,
        rctSlope,
        rctLevel,
        rctAllowed: allowedSlopes(rctPiece, o.layer, rctOpts()), // slope dz values the piece/type accepts (steep only with the trait)
        rctSteep: allowedSlopes('straight', o.layer, rctOpts()).includes(2),
        rctHistoryLen: rctHistory.length,
        rctPlan: isRctMode() ? rctPlanNow() : null,
        rctPieces: RCT_PIECES,
      };
    },
    setOption(key, value) {
      if (key === 'shape' && shapesForLayer().includes(value)) { shape = value; lastKey = ''; }
      else if (key === 'gridSpacing' && o.layer === 'road') {
        const n = Number(value);
        if (Number.isFinite(n)) { gridSpacing = Math.max(GRID_MIN_SPACING, Math.min(GRID_MAX_SPACING, Math.round(n))); lastKey = ''; }
      }
      else if (key === 'fit' && o.layer === 'road' && (value === 'exact' || value === 'smooth')) { fit = value; lastKey = ''; }
      else if (key === 'ground' && o.layer === 'road' && (value === 'follow' || value === 'level')) { ground = value; lastKey = ''; }
      else if ((key === 'railMode' || key === 'level') && (value === 'normal' || value === 'bridge' || value === 'tunnel')) railMode = value;
      else if (key === 'upgrade' && o.layer === 'road') upgrade = !!value;
      else if (key === 'highway' && o.layer === 'road') roadTypeId = value ? 'highway' : 'street'; // legacy boolean
      else if (key === 'roadSurface' && o.layer === 'road') { roadSurfaceId = ['dirt', 'gravel', 'cobble', 'asphalt'].includes(value) ? value : ''; lastKey = ''; }
      else if (key === 'roadType' && o.layer === 'road' && ROAD_TYPES.some((t) => t.id === value)) roadTypeId = value;
      else if (key === 'railSel' && o.layer === 'rail') {
        if (RAIL_SELECTOR.includes(value)) app.railSelector = value;
      } else if (key === 'twinTrack' && o.layer === 'rail') {
        app.railOpts = app.railOpts || {};
        app.railOpts.twinTrack = !!value;
        lastKey = '';
      } else if (key === 'autoSignals' && o.layer === 'rail') {
        app.railOpts = app.railOpts || {};
        app.railOpts.autoSignals = value !== false;
        lastKey = '';
      } else if (key === 'twinSide' && o.layer === 'rail') {
        app.railOpts = app.railOpts || {};
        app.railOpts.twinSide = Number(value) < 0 ? -1 : 1;
        lastKey = '';
      } else if (key === 'bridgeSel') {
        const idx = Number(value);
        if (Number.isInteger(idx) && idx >= 0) bridgeSel = idx;
      } else if (key === 'dir' && o.layer === 'road' && (value === 'forward' || value === 'reverse')) dir = value;
      else if (key === 'axis' && o.layer === 'road' && (value === 'auto' || value === 'x' || value === 'y')) axis = value;
      else if (key === 'rctPiece') { rctPiece = value; rctPicked = true; if (value !== 'straight') rctSlope = 0; } // picking a curve resets the grade; pick the slope chip afterwards (curves may slope)
      else if (key === 'rctLevel') { rctLevel = !!value; syncRctPreview(); }
      else if (key === 'rctSlope') {
        rctSlope = value | 0;
        if (rctSlope !== 0 && (!rctPicked || !allowedSlopes(rctPiece, o.layer, rctOpts()).includes(rctSlope))) rctPiece = 'straight'; // keep an explicitly picked arc; otherwise a straight ramp
        if (!allowedSlopes(rctPiece, o.layer, rctOpts()).includes(rctSlope)) rctSlope = 0; // steep without the trait
      }
      else if (key === 'rctRotate' && rctCursor) { rctCursor.dir = (rctCursor.dir + 1) % 4; }
      else if (key === 'rctBuild') return rctBuildNext();
      else if (key === 'rctUndo') return rctUndoLast();
      refresh();
      app.ui?.updateHint?.();
    },
    cancel() {
      start = null;
      lastKey = '';
      lastHover = null;
      lastResult = { ok: false, label: '', plan: null };
      hoverMemo = { key: '', res: null };
      rctCursor = null;
      if (app.renderer?.overlay) app.renderer.overlay.preview = null;
    },
    leave() {
      this.cancel();
    },
  };
}
