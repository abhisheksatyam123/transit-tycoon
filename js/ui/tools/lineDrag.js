/**
 * Factory for drag-to-build tools (rail, road, demolish). Shows a live dry-run preview
 * (green/red + estimated cost) while dragging; commits on release.
 */
import { money } from '../format.js';
import { bridgeTypesAvailable, bridgeCostMult, bridgeType as bridgeTypeOf, bridgeSpanLimits } from '../../config/bridges.js';
import { RAIL_SELECTOR, selectorTrack, trackTypeAvailable } from '../../config/railTypes.js';
import { ROAD_TYPES, roadType as roadTypeOf } from '../../config/roadTypes.js';

/** Normalised rectangle {x0,y0,x1,y1} spanned by two tiles (demolish ghost outline). */
const rectOf = (a, b) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

/** Labels of the rail track selector (config/railTypes.js RAIL_SELECTOR). */
const RAIL_SEL_LABEL = { rail: 'Rail', electric: 'Electric', mono: 'Monorail', maglev: 'Maglev' };
import { SHAPES, SHAPE_LABEL, routeFor } from '../../simulation/shapes.js';
import { lTiles } from './geometry.js';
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
 * @property {'build'|'demolish'} sound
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
  const roadTypeCur = () => roadTypeOf(roadTypeId) || ROAD_TYPES[0];
  // road builds get the highway flag and lane count of the chosen type; rail never gets lanes
  // Road Builder (T6): roadType is the registry id (tile.roadType); upgrade converts the existing road in place.
  const roadOpts = () => {
    if (o.layer !== 'road') return { highway: false };
    const t = roadTypeCur();
    return { highway: t.highway, lanes: t.lanes, roadType: t.id, upgrade, oneWayDir: dir };
  };
  let railMode = 'normal'; // rail and road: U cycles normal -> tunnel -> bridge -> normal
  // road only: G toggles upgrade mode (drag over an existing road converts it to the selected type)
  let upgrade = false;
  const cycleRoadType = (dir) => {
    const idx = ROAD_TYPES.findIndex((t) => t.id === roadTypeId);
    roadTypeId = ROAD_TYPES[(idx + dir + ROAD_TYPES.length) % ROAD_TYPES.length].id;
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
  const bridgeChoices = () => ['auto', ...bridgeTypesAvailable(app.game.state.date.year)];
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
  const pinOpts = (x0, y0, x1, y1) => (o.layer === 'road' && axis !== 'auto' && x0 === x1 && y0 === y1 ? { axis } : {});
  /** Label + extra preview fields from a dry-run result (bridge name in the label; bad tiles for the ghost). */
  const resultFields = (res, plan) => {
    const bt = res && res.bridgeType ? bridgeTypeOf(res.bridgeType) : null;
    const summary = o.summary && res && res.ok ? o.summary(res, plan) : plan ? planSummary(plan) : '';
    const head = bt ? [summary, `${bt.name} bridge`].filter(Boolean).join(' · ') : summary;
    return { badTiles: res && res.badTiles, bridgeType: res && res.bridgeType ? res.bridgeType : null, head };
  };
  // OTTD autorail (always on for rail, like OTTD's rail tool): diagonal drags lay the staircase, single clicks pick X/Y from the cursor
  const autoOn = () => o.layer === 'rail';
  /** Shape actually used for a drag: autorail turns an L drag on a diagonal into the staircase. */
  const effShape = (x0, y0, x1, y1) => {
    // a single tile (hover / click) has no diagonal or curve: build the plain piece (circle keeps its min radius)
    if (x0 === x1 && y0 === y1 && (shape === 'diag' || shape === 'curve')) return 'L';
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
  const refresh = () => { if (start) preview(start); else if (lastHover) hoverPreview(lastHover); };
  const shapeTiles = (x0, y0, x1, y1) => {
    if (o.direct?.()) return o.tiles(x0, y0, x1, y1); // rectangle modes preview their own tile set
    const sh = effShape(x0, y0, x1, y1);
    if (sh === 'L') return o.tiles(x0, y0, x1, y1);
    const r = routeFor(sh, x0, y0, x1, y1);
    return r ? r.path : lTiles(x0, y0, x1, y1);
  };
  const bridgeOpts = () => { const c = bridgeChoice(); return { bridgeType: c === 'auto' ? 'auto' : c.id }; };
  const build = (g, x0, y0, x1, y1, opts) => {
    const tunnel = railMode === 'tunnel';
    const bridge = railMode === 'bridge';
    const railSel = railSelOf();
    const rsel = o.layer === 'rail' ? { trk: selectorTrack(railSel), electric: railSel === 'electric' } : {};
    // A direct mode (road <-> tram convert) always runs its own command over the rectangle; the L/diag/curve
    // shapes only pick preview tiles (o.tiles), so a diagonal drag must not be routed through buildRoadPath.
    if (o.direct?.()) return o.command(g, x0, y0, x1, y1, opts);
    const sh = effShape(x0, y0, x1, y1);
    const r = sh === 'L' ? null : routeFor(sh, x0, y0, x1, y1);
    if (!r) return o.command(g, x0, y0, x1, y1, { ...opts, ...roadOpts(), tunnel, bridge, ...rsel, ...(bridge ? bridgeOpts() : {}) });
    if (tunnel) return { ok: false, error: 'Tunnels must be straight' };
    if (bridge) return { ok: false, error: 'Bridges must be straight' };
    const fn = o.layer === 'rail' ? g.buildRailPath : g.buildRoadPath;
    const geom = shapeOf(r);
    return fn.call(g, r.path, { ...opts, ...roadOpts(), loop: r.loop, ...rsel, ...(geom ? { shape: geom } : {}), ...levelOf(r) });
  };

  const preview = (end) => {
    if (!start || !end) return;
    const key = `${shape},${fit},${ground},${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${railSelOf()},${dir},${axis},${start.x},${start.y},${end.x},${end.y}`;
    if (key !== lastKey) {
      lastKey = key;
      const res = build(app.game, start.x, start.y, end.x, end.y, { dryRun: true, plan: true, ...pinOpts(start.x, start.y, end.x, end.y), ...roadOpts(), tunnel: railMode === 'tunnel', bridge: railMode === 'bridge', ...bridgeOpts() });
      const plan = res && Array.isArray(res.plan) ? res.plan : null;
      const f = resultFields(res, plan);
      lastResult = res && res.ok
        ? { ok: true, label: ghostLabel(f.head, money(res.cost || 0)), plan, badTiles: f.badTiles, bridgeType: f.bridgeType, levelH: Number.isInteger(res.levelHeight) ? res.levelHeight : null }
        : { ok: false, label: (res && res.error) || 'Not possible', plan, badTiles: f.badTiles, bridgeType: f.bridgeType };
    }
    const tiles = shapeTiles(start.x, start.y, end.x, end.y);
    const sh = effShape(start.x, start.y, end.x, end.y);
    const geom = !o.direct?.() && sh !== 'L' ? shapeOf(routeFor(sh, start.x, start.y, end.x, end.y)) : null;
    // road ghost data (T7 renderer draws the real road-type width along `path`); convert mode stays plain
    const road = o.layer === 'road' && !o.direct?.();
    const rect = o.ghostRect ? rectOf(start, end) : null;
    app.renderer.overlay.preview = {
      tiles, ok: lastResult.ok, label: lastResult.label,
      ...(lastResult.plan ? { plan: lastResult.plan } : {}),
      ...(lastResult.badTiles ? { badTiles: lastResult.badTiles } : {}),
      ...(lastResult.bridgeType ? { bridgeType: lastResult.bridgeType } : {}),
      ...(road ? { roadType: roadTypeId, upgrade, path: tiles, ...(geom ? { shapeGeom: geom } : {}), ...(Number.isInteger(lastResult.levelH) ? { levelH: lastResult.levelH } : {}) } : {}),
      ...(rect ? { rect } : {}),
    };
  };

  /** Hover ghost for the tile under the cursor (no drag): what a click would build / remove right now. */
  const hoverPreview = (t) => {
    if (!t || start) return;
    lastHover = t;
    const key = `${o.layer === 'road' ? roadTypeId : ''},${o.layer === 'road' && upgrade ? 'up' : ''},${railMode},${bridgeSel},${dir},${axis},${t.x},${t.y}`;
    if (key !== hoverMemo.key) {
      hoverMemo = { key, res: build(app.game, t.x, t.y, t.x, t.y, { dryRun: true, plan: true, ...pinOpts(t.x, t.y, t.x, t.y), ...roadOpts(), tunnel: railMode === 'tunnel', bridge: railMode === 'bridge', ...bridgeOpts() }) };
    }
    const res = hoverMemo.res;
    const ok = !!(res && res.ok);
    const plan = res && Array.isArray(res.plan) ? res.plan : null;
    const f = resultFields(res, plan);
    const label = ok
      ? ghostLabel(f.head, money(res.cost || 0))
      : ((res && res.error) || (upgrade && o.layer === 'road' ? 'No road to upgrade' : 'Not possible'));
    const road = o.layer === 'road' && !o.direct?.();
    app.renderer.overlay.preview = {
      tiles: [t], ok, label,
      ...(plan ? { plan } : {}),
      ...(f.badTiles ? { badTiles: f.badTiles } : {}),
      ...(f.bridgeType ? { bridgeType: f.bridgeType } : {}),
      ...(road ? { roadType: roadTypeId, upgrade, path: [t] } : {}),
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
      if (o.layer) keys.push(`C shape: ${SHAPE_LABEL[shape]}`);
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
      return { main, keys: keys.join(' · ') };
    },
    key(e) {
      if (!o.layer) return false;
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
        // OpenTTD: a track type is offered only after its intro year; skip the ones not yet introduced
        let railSel = railSelOf();
        for (let k = 0; k < RAIL_SELECTOR.length; k++) {
          railSel = RAIL_SELECTOR[(RAIL_SELECTOR.indexOf(railSel) + 1) % RAIL_SELECTOR.length];
          if (trackTypeAvailable(selectorTrack(railSel), app.game.state.date.year)) break;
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
      if (e.key !== 'c' && e.key !== 'C') return false;
      shape = SHAPES[(SHAPES.indexOf(shape) + 1) % SHAPES.length];
      lastKey = '';
      refresh();
      app.ui?.updateHint?.();
      app.toast?.(`Shape: ${SHAPE_LABEL[shape]}`, 'info');
      return true;
    },
    down(t) {
      start = { x: t.x, y: t.y };
      lastKey = '';
      preview(t);
    },
    move(t) {
      if (start) preview(t);
      else if (hoverable()) hoverPreview(t);
      else app.renderer.overlay.preview = { tiles: [t], ok: true };
    },
    up(t) {
      if (!start) return;
      const s = start;
      start = null;
      lastKey = '';
      app.renderer.overlay.preview = null;
      // single-tile autorail click: pick the X/Y piece from the cursor's place inside the tile
      let opts = {};
      if (autoOn() && s.x === t.x && s.y === t.y && shape === 'L' && t.sx !== undefined) {
        const w = app.renderer.camera.screenToWorld(t.sx, t.sy);
        // the tile's surface sits h*HEIGHT_STEP above the flat projection: shift the point back down by that
        const h = app.renderer.heights?.centerH?.(t.x, t.y) ?? 0;
        const f = screenToTileFloat(w.x, w.y + Math.max(0, h) * HEIGHT_STEP);
        opts = { axis: choosePiece(f.x - t.x + 0.5, f.y - t.y + 0.5) };
      } else opts = pinOpts(s.x, s.y, t.x, t.y);
      const res = build(app.game, s.x, s.y, t.x, t.y, opts);
      const area = { x0: Math.min(s.x, t.x), y0: Math.min(s.y, t.y), x1: Math.max(s.x, t.x), y1: Math.max(s.y, t.y) };
      app.exec(res, { x: t.x, y: t.y, sound: o.sound, area });
      // the tile is now changed: re-show what the next click would do (memo cleared, so the dry run is fresh)
      if (hoverable()) { hoverMemo = { key: '', res: null }; hoverPreview(t); }
    },
    getOptions() {
      return {
        layer: o.layer || null,
        shape,
        fit: o.layer === 'road' ? fit : 'smooth',
        ground: o.layer === 'road' ? ground : 'follow',
        railMode,
        highway: o.layer === 'road' ? roadTypeCur().highway : false,
        roadType: o.layer === 'road' ? roadTypeCur().id : null,
        upgrade: o.layer === 'road' ? upgrade : false,
        level: railMode, // alias of railMode (Road Builder level buttons)
        railSel: railSelOf(),
        bridgeSel,
        dir: o.layer === 'road' ? dir : 'forward',
        axis: o.layer === 'road' ? axis : 'auto',
        bridgeChoices: bridgeInfo(),
      };
    },
    setOption(key, value) {
      if (key === 'shape' && SHAPES.includes(value)) shape = value;
      else if (key === 'fit' && o.layer === 'road' && (value === 'exact' || value === 'smooth')) { fit = value; lastKey = ''; }
      else if (key === 'ground' && o.layer === 'road' && (value === 'follow' || value === 'level')) { ground = value; lastKey = ''; }
      else if ((key === 'railMode' || key === 'level') && (value === 'normal' || value === 'bridge' || value === 'tunnel')) railMode = value;
      else if (key === 'upgrade' && o.layer === 'road') upgrade = !!value;
      else if (key === 'highway' && o.layer === 'road') roadTypeId = value ? 'highway' : 'street'; // legacy boolean
      else if (key === 'roadType' && o.layer === 'road' && ROAD_TYPES.some((t) => t.id === value)) roadTypeId = value;
      else if (key === 'railSel' && o.layer === 'rail') {
        if (RAIL_SELECTOR.includes(value)) app.railSelector = value;
      } else if (key === 'bridgeSel') {
        const idx = Number(value);
        if (Number.isInteger(idx) && idx >= 0) bridgeSel = idx;
      } else if (key === 'dir' && o.layer === 'road' && (value === 'forward' || value === 'reverse')) dir = value;
      else if (key === 'axis' && o.layer === 'road' && (value === 'auto' || value === 'x' || value === 'y')) axis = value;
      refresh();
      app.ui?.updateHint?.();
    },
    cancel() {
      start = null;
      lastKey = '';
      lastHover = null;
      app.renderer.overlay.preview = null;
    },
  };
}
