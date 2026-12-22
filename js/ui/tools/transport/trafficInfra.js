import { openJunctionInspector } from '../../windows/transport/junctionInspector.js';
/**
 * Trafficity-inspired map tools:
 *  - highway: drag along roads to upgrade them to 4-lane expressways
 *  - roundabout: click to place a 3x3 roundabout
 *  - interchange: click to place a 5x5 diamond highway interchange
 *  - trafficLights: click a 3-way/4-way junction to cycle traffic control (lights -> priority_ns -> priority_ew -> none)
 */
import { createLineTool } from '../lineDrag.js';
import { lTiles } from '../geometry.js';
import { money } from '../../core/format.js';
import { planSummary, ghostLabel } from '../../../renderer/overlays/buildGhost.js';
import { TRAFFIC_CONTROL_MODES } from '../../../simulation/transport/road/trafficInfra.js';

/** Drag tool to upgrade roads to 4-lane highways. */
export function createHighwayTool(app) {
  return createLineTool(app, {
    id: 'highway', label: 'Highway Upgrade', sound: 'build',
    hint: 'Drag along existing roads to upgrade them into 4-lane Highways (2x traffic capacity).',
    command: (g, x0, y0, x1, y1, opts) => g.upgradeHighway(x0, y0, x1, y1, opts),
    layer: 'road',
    tiles: lTiles,
  });
}

/**
 * Overlay preview for a component dry run: the exact plan (renderer draws the translucent road layout from it when
 * present; otherwise the footprint diamonds), cost or error label, and the old cost/error fields.
 * @param {{x:number,y:number}[]} tiles footprint (fallback diamonds)
 * @param {{ok:boolean,cost?:number,error?:string,plan?:any[]}} res dry-run result
 */
function previewOf(tiles, res) {
  const plan = res && Array.isArray(res.plan) ? res.plan : null;
  const label = res && res.ok ? ghostLabel(plan ? planSummary(plan) : '', money(res.cost || 0)) : ((res && res.error) || 'Not possible');
  return { tiles, ok: !!(res && res.ok), cost: res && res.cost, error: res && res.error, label, ...(plan ? { plan } : {}) };
}

/** Footprint helper for square prefab tools (roundabout 3x3, interchange 5x5). */
function rectAround(cx, cy, r) {
  const out = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) out.push({ x: cx + dx, y: cy + dy });
  return out;
}

/** Click-to-place 3x3 roundabout tool. */
export function createRoundaboutTool(app) {
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const res = app.game.buildRoundabout(t.x, t.y, { dryRun: true });
    app.renderer.overlay.preview = previewOf(rectAround(t.x, t.y, 1), res);
  };
  return {
    id: 'roundabout', label: 'Roundabout (3x3)',
    hint: 'Click to build a 3x3 Roundabout that stitches automatically to adjacent roads.',
    move: show,
    down(t) {
      if (!t) return;
      const res = app.game.buildRoundabout(t.x, t.y);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      show(t);
    },
    up() {},
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/** Click-to-place 5x5 diamond highway interchange tool. */
export function createInterchangeTool(app) {
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const res = app.game.buildInterchange(t.x, t.y, { dryRun: true });
    app.renderer.overlay.preview = previewOf(rectAround(t.x, t.y, 2), res);
  };
  return {
    id: 'interchange', label: 'Interchange (5x5)',
    hint: 'Click to build a 5x5 Highway Interchange with diamond slip-ramps and signalized center.',
    move: show,
    down(t) {
      if (!t) return;
      const res = app.game.buildInterchange(t.x, t.y);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      show(t);
    },
    up() {},
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/** Click a road junction to cycle traffic light / priority modes. */
export function createTrafficLightsTool(app) {
  const nextMode = (t) => {
    const tile = app.game.tile(t.x, t.y);
    const cur = (tile && tile.trafficControl) || 'none';
    const order = ['lights', 'priority_ns', 'priority_ew', 'none'];
    return order[(order.indexOf(cur) + 1) % order.length];
  };
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const mode = nextMode(t);
    const res = app.game.setIntersectionControl(t.x, t.y, mode, { dryRun: true });
    app.renderer.overlay.preview = { tiles: [t], ok: res.ok, cost: res.cost, error: res.error };
  };
  return {
    id: 'trafficLights', label: 'Traffic Lights',
    hint: `Click a 3-way or 4-way road junction to cycle traffic control (${TRAFFIC_CONTROL_MODES.join(' / ')}).`,
    move: show,
    down(t) {
      if (!t) return;
      const mode = nextMode(t);
      const res = app.game.setIntersectionControl(t.x, t.y, mode);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      if (res.ok) app.toast?.(`Junction control: ${mode}`, 'info');
      show(t);
    },
    up() {},
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/** Click any road junction to open the Junction Inspector (phase timers, protected lefts, green-wave sync, turn rules). */
export function createJunctionInspectorTool(app) {
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const tile = app.game.state.map.tiles[t.y * app.game.state.map.width + t.x];
    const ok = !!(tile && tile.road);
    app.renderer.overlay.preview = { tiles: [t], ok, cost: 0, error: ok ? null : 'Click a road junction' };
  };
  return {
    id: 'junctionInspector', label: 'Junction Inspector',
    hint: 'Click a road junction to tune traffic light phases, protected left turns, green-wave sync, and turn rules.',
    move: show,
    down(t) {
      if (!t) return;
      const tile = app.game.state.map.tiles[t.y * app.game.state.map.width + t.x];
      if (!tile || !tile.road) { app.toast?.('Click a road tile to inspect its junction.', 'warn'); return; }
      openJunctionInspector(app, t.x, t.y);
    },
    up() {},
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/** Click-to-place 2x2 mini or 5x5 grand roundabout tool. */
export function createRoundaboutSizedTool(app, size = 2) {
  const radius = size === 5 ? 2 : 0;
  const tilesFor = (t) => (size === 2
    ? [{ x: t.x, y: t.y }, { x: t.x + 1, y: t.y }, { x: t.x, y: t.y + 1 }, { x: t.x + 1, y: t.y + 1 }]
    : rectAround(t.x, t.y, radius));
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const res = app.game.buildRoundaboutSized(t.x, t.y, size, { dryRun: true });
    app.renderer.overlay.preview = previewOf(tilesFor(t), res);
  };
  return {
    id: size === 2 ? 'roundaboutMini' : 'roundaboutGrand',
    label: size === 2 ? 'Mini Roundabout (2x2)' : 'Grand Roundabout (5x5)',
    hint: size === 2
      ? 'Click to place a compact 2x2 city roundabout.'
      : 'Click to place a 5x5 4-lane highway roundabout with cardinal stubs.',
    move: show,
    down(t) {
      if (!t) return;
      const res = app.game.buildRoundaboutSized(t.x, t.y, size);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      show(t);
    },
    up() {},
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/** Click-to-place 5x5 multi-lane Spiral / Turbo Roundabout tool (upgrades existing roundabouts in place). */
export function createSpiralRoundaboutTool(app) {
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const res = app.game.buildSpiralRoundabout(t.x, t.y, { dryRun: true });
    app.renderer.overlay.preview = previewOf(rectAround(t.x, t.y, 2), res);
  };
  return {
    id: 'roundaboutSpiral', label: 'Spiral Roundabout (5x5)',
    hint: 'Click to place a 5x5 multi-lane Spiral Roundabout (plop over an existing roundabout to upgrade at 25% off).',
    move: show,
    down(t) {
      if (!t) return;
      const res = app.game.buildSpiralRoundabout(t.x, t.y);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      show(t);
    },
    up() {},
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/** Click-to-place 7x7 Cloverleaf Highway Interchange tool. */
export function createCloverleafTool(app) {
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const res = app.game.buildCloverleafInterchange(t.x, t.y, { dryRun: true });
    app.renderer.overlay.preview = previewOf(rectAround(t.x, t.y, 3), res);
  };
  return {
    id: 'cloverleaf', label: 'Cloverleaf (7x7)',
    hint: 'Click to place a 7x7 4-lane Cloverleaf Highway Interchange with 4 quadrant loop ramps.',
    move: show,
    down(t) {
      if (!t) return;
      const res = app.game.buildCloverleafInterchange(t.x, t.y);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      show(t);
    },
    up() {},
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/** Click-to-place 5x5 Trumpet T-Junction Interchange tool (press R to rotate stem). */
export function createTrumpetTool(app) {
  const DIRS = ['S', 'W', 'N', 'E'];
  let dirIdx = 0;
  let lastT = null;
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    lastT = t;
    const res = app.game.buildTrumpetInterchange(t.x, t.y, DIRS[dirIdx], { dryRun: true });
    app.renderer.overlay.preview = previewOf(rectAround(t.x, t.y, 2), res);
  };
  return {
    id: 'trumpet', label: 'Trumpet T-Interchange (5x5)',
    /** Road Builder compass (N/E/S/W stem) and the hint keys: setOption('dir', v) refreshes the ghost. */
    getOptions() { return { dir: DIRS[dirIdx] }; },
    setOption(key, value) {
      if (key === 'dir' && DIRS.includes(value)) {
        dirIdx = DIRS.indexOf(value);
        if (lastT) show(lastT);
        app.ui?.updateHint?.();
      }
    },
    hint: 'Click to place a 5x5 Trumpet T-Junction Interchange. Press R to rotate stem direction.',
    move: show,
    down(t) {
      if (!t) return;
      const res = app.game.buildTrumpetInterchange(t.x, t.y, DIRS[dirIdx]);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      show(t);
    },
    up() {},
    key(e) {
      if (e.key === 'r' || e.key === 'R') {
        dirIdx = (dirIdx + 1) % DIRS.length;
        if (lastT) show(lastT);
        app.toast?.(`Trumpet stem direction: ${DIRS[dirIdx]}`, 'info');
        return true;
      }
      return false;
    },
    cancel() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
  };
}

/**
 * Lane-tool label head from a dry run: "+1 lane: 5 road → 3 lanes" (the new count when every changed tile ends the
 * same), plus how many road tiles are already at the limit.
 * @param {1|-1} delta
 * @param {{changed?:number, skipped?:number, lanes?:number}} res
 * @param {{lanes?:number}[]|null} plan
 * @returns {string}
 */
export function laneSummary(delta, res, plan) {
  const n = res.changed || 0;
  const counts = new Set((plan || []).map((p) => p.lanes).filter((l) => Number.isInteger(l)));
  const lanes = counts.size === 1 ? [...counts][0] : !plan && Number.isInteger(res.lanes) && n === 1 ? res.lanes : null;
  const to = lanes ? ` → ${lanes} lane${lanes === 1 ? '' : 's'}` : '';
  const skip = res.skipped ? ` (${res.skipped} at ${delta > 0 ? 'max 6' : 'min 1'})` : '';
  return `${delta > 0 ? '+1' : '−1'} lane: ${n} road${to}${skip}`;
}

/** Shared lane drag tool: click one road tile or drag along a road; each road tile on the route gains / loses one lane. */
function createLaneTool(app, delta) {
  return createLineTool(app, {
    id: delta > 0 ? 'addLane' : 'removeLane',
    label: delta > 0 ? 'Add Road Lane (+1)' : 'Remove Road Lane (-1)',
    hint: delta > 0
      ? 'Click a road tile or drag along a road to widen it by 1 lane (up to 6 lanes; 4+ lanes run at highway speed).'
      : 'Click a road tile or drag along a road to narrow it by 1 lane (down to 1 lane).',
    command: (g, x0, y0, x1, y1, opts) => g.adjustRoadLanes(x0, y0, x1, y1, delta, opts),
    tiles: lTiles,
    sound: 'build',
    hover: true,
    summary: (res, plan) => laneSummary(delta, res, plan),
  });
}

/** Drag (or click) along road tiles to add one lane each (up to 6 lanes). */
export function createAddLaneTool(app) { return createLaneTool(app, 1); }

/** Drag (or click) along road tiles to remove one lane each (down to 1 lane). */
export function createRemoveLaneTool(app) { return createLaneTool(app, -1); }
