/**
 * Junction Inspector window: live traffic-light phase readout, custom phase timers,
 * protected left-turn duration, phase offset, green-wave corridor sync, Trafficity-style
 * visual SVG lane-to-lane connector, Keep Clear box toggle, hierarchy priority readout,
 * and backward-compatible quick turn-restriction toggles.
 */
import { el, setText, button } from '../../core/dom.js';
import { kvGrid, heading } from '../common.js';
import {
  getJunctionInfo,
  configureTrafficLight,
  syncTrafficLightCorridor,
} from '../../../simulation/transport/road/trafficSignals.js';
import {
  TURN_LEFT,
  TURN_STRAIGHT,
  TURN_RIGHT,
  TURN_ALL,
} from '../../../simulation/transport/road/laneControl.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const CONTROL_LABELS = {
  none: 'None',
  lights: 'Traffic Lights',
  ns_priority: 'N-S Priority',
  ew_priority: 'E-W Priority',
  roundabout: 'Roundabout',
};

const PHASE_LABELS = {
  ns: 'N-S Green',
  ns_left: 'N-S Protected Left',
  ew: 'E-W Green',
  ew_left: 'E-W Protected Left',
};

const MODE_OPTIONS = [
  ['none', 'None'],
  ['lights', 'Traffic Lights'],
  ['priority_ns', 'N-S Priority'],
  ['priority_ew', 'E-W Priority'],
];

const TURN_APPROACHES = [
  ['N', 'North'],
  ['E', 'East'],
  ['S', 'South'],
  ['W', 'West'],
];

const DIR_BITS = { N: 1, E: 2, S: 4, W: 8 };

const TURN_MOVES = [
  { key: 'left', label: 'Left', bit: TURN_LEFT },
  { key: 'straight', label: 'Straight', bit: TURN_STRAIGHT },
  { key: 'right', label: 'Right', bit: TURN_RIGHT },
];

/** Outgoing compass arm for each incoming approach and relative turn. */
const OUTGOING_DIR = {
  N: { left: 'E', straight: 'S', right: 'W' },
  E: { left: 'S', straight: 'W', right: 'N' },
  S: { left: 'W', straight: 'N', right: 'E' },
  W: { left: 'N', straight: 'E', right: 'S' },
};

/** Right-hand traffic anchor coordinates on the 220x220 SVG schematic. */
const ARM_GEOM = {
  N: {
    rect: { x: 74, y: 10, width: 72, height: 64 },
    centerLine: { x1: 110, y1: 12, x2: 110, y2: 72 },
    node: { x: 110, y: 26 },
    inPt: { x: 94, y: 58 },
    outPt: { x: 126, y: 58 },
    rightCtrl: { x: 94, y: 94 },
  },
  E: {
    rect: { x: 146, y: 74, width: 64, height: 72 },
    centerLine: { x1: 148, y1: 110, x2: 208, y2: 110 },
    node: { x: 194, y: 110 },
    inPt: { x: 162, y: 94 },
    outPt: { x: 162, y: 126 },
    rightCtrl: { x: 126, y: 94 },
  },
  S: {
    rect: { x: 74, y: 146, width: 72, height: 64 },
    centerLine: { x1: 110, y1: 148, x2: 110, y2: 208 },
    node: { x: 110, y: 194 },
    inPt: { x: 126, y: 162 },
    outPt: { x: 94, y: 162 },
    rightCtrl: { x: 126, y: 126 },
  },
  W: {
    rect: { x: 10, y: 74, width: 64, height: 72 },
    centerLine: { x1: 12, y1: 110, x2: 72, y2: 110 },
    node: { x: 26, y: 110 },
    inPt: { x: 58, y: 126 },
    outPt: { x: 58, y: 94 },
    rightCtrl: { x: 94, y: 126 },
  },
};

/**
 * Create an SVG element safely in both browsers (createElementNS) and minimal test DOM stubs.
 * @param {string} tag
 * @param {Record<string, string|number>} [attrs]
 * @returns {SVGElement|HTMLElement}
 */
function svgEl(tag, attrs = {}) {
  const node = typeof document.createElementNS === 'function'
    ? document.createElementNS(SVG_NS, tag)
    : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Build an SVG path string for a movement from `approach` ('N'|'E'|'S'|'W') and `moveKey` ('left'|'straight'|'right').
 * @param {string} approach
 * @param {string} moveKey
 * @returns {string}
 */
export function buildMovementPath(approach, moveKey) {
  const from = ARM_GEOM[approach];
  const targetDir = OUTGOING_DIR[approach][moveKey];
  const to = ARM_GEOM[targetDir];
  if (moveKey === 'straight') {
    return `M ${from.inPt.x} ${from.inPt.y} L ${to.outPt.x} ${to.outPt.y}`;
  }
  if (moveKey === 'right') {
    return `M ${from.inPt.x} ${from.inPt.y} Q ${from.rightCtrl.x} ${from.rightCtrl.y} ${to.outPt.x} ${to.outPt.y}`;
  }
  // Left turn sweeps smoothly through the junction center
  return `M ${from.inPt.x} ${from.inPt.y} Q 110 110 ${to.outPt.x} ${to.outPt.y}`;
}

/**
 * Format automatic road-hierarchy priority for the info readout.
 * @param {object|null|undefined} info
 * @returns {string}
 */
export function formatHierarchyPriority(info) {
  if (!info) return '—';
  const hp = info.hierarchyPriority;
  if (hp === 'ns_priority') return info.controlMode === 'none' ? 'Auto: N-S Priority' : 'N-S Priority';
  if (hp === 'ew_priority') return info.controlMode === 'none' ? 'Auto: E-W Priority' : 'E-W Priority';
  return '—';
}

/**
 * Read a map tile safely from game state.
 */
function readTile(game, x, y) {
  const map = game && game.state && game.state.map;
  if (!map || !map.tiles) return null;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  return map.tiles[y * map.width + x] || null;
}

/**
 * Read the junction info snapshot from game.getJunctionInfo (if exposed) or getJunctionInfo(state, x, y).
 */
function readJunctionInfo(game, x, y) {
  if (!game) return null;
  if (typeof game.getJunctionInfo === 'function') return game.getJunctionInfo(x, y);
  return game.state ? getJunctionInfo(game.state, x, y) : null;
}

/**
 * Build a labeled range slider with live value readout.
 */
function sliderRow(label, min, max, step, onChange) {
  const valEl = el('span.mono', { style: { minWidth: '48px', textAlign: 'right' } });
  const input = /** @type {HTMLInputElement} */ (el('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    style: { flex: '1' },
  }));
  input.addEventListener('input', () => {
    const v = Number(input.value);
    setText(valEl, `${v}t`);
    onChange(v);
  });
  const row = el('div.row', { style: { display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0' } },
    el('span.small', { text: label, style: { minWidth: '115px' } }),
    input,
    valEl);
  return {
    row,
    input,
    setValue(v) {
      if (document.activeElement !== input) input.value = String(v);
      setText(valEl, `${v}t`);
    },
  };
}

/**
 * Open a draggable Junction Inspector window for tile (x, y).
 * @param {import('../../core/app.js').App} app
 * @param {number} x
 * @param {number} y
 */
export function openJunctionInspector(app, x, y) {
  const winId = `junction:${x},${y}`;
  return app.wm.open(winId, {
    title: `Junction Inspector (${x}, ${y})`,
    width: 390,
    build(body) {
      const empty = el('div.empty', { text: 'No road at this tile' });
      const content = el('div');

      const kv = kvGrid(content, [
        'Coordinates',
        'Control Mode',
        'Hierarchy Priority',
        'Live Phase',
        'Cycle / Remaining',
        'Road Links',
      ]);

      let selectedApproach = 'N';
      let refresh = () => {};

      // Control mode switcher (when not a roundabout and game supports setIntersectionControl)
      const modeSection = el('div');
      const modeRow = el('div.btn-row', { style: { flexWrap: 'wrap', gap: '4px', margin: '4px 0' } });
      /** @type {Record<string, HTMLButtonElement>} */
      const modeBtns = {};
      for (const [modeKey, label] of MODE_OPTIONS) {
        const btn = button(label, () => {
          const g = app.game;
          if (!g) return;
          if (typeof g.setIntersectionControl === 'function') {
            const res = g.setIntersectionControl(x, y, modeKey);
            if (res && !res.ok && res.error) setText(statusLine, res.error);
            else setText(statusLine, `Control mode set to ${label}`);
          } else if (g.state && g.state.map) {
            if (modeKey === 'lights') {
              if (typeof g.configureTrafficLight === 'function') g.configureTrafficLight(x, y, { enableIfUnset: true });
              else configureTrafficLight(g.state, x, y, { enableIfUnset: true });
            }
          }
          refresh();
        });
        modeBtns[modeKey] = btn;
        modeRow.append(btn);
      }
      modeSection.append(heading('Control Mode'), modeRow);

      // Keep Clear Box toggle
      const keepClearSection = el('div', { style: { marginTop: '6px' } });
      const keepClearBtn = button('Keep Clear Box: OFF', () => {
        const g = app.game;
        if (!g) return;
        const info = readJunctionInfo(g, x, y);
        const tile = readTile(g, x, y);
        const current = info && info.keepClear !== undefined
          ? Boolean(info.keepClear)
          : Boolean(tile && tile.keepClear);
        const next = !current;
        if (typeof g.setKeepClear === 'function') {
          const res = g.setKeepClear(x, y, next);
          if (res && !res.ok && res.error) setText(statusLine, res.error);
          else setText(statusLine, `Keep Clear box ${next ? 'enabled' : 'disabled'}`);
        } else if (tile) {
          if (next) tile.keepClear = 1;
          else delete tile.keepClear;
          setText(statusLine, `Keep Clear box ${next ? 'enabled' : 'disabled'}`);
        }
        refresh();
      });
      keepClearBtn.dataset.action = 'keep-clear';
      const keepClearRow = el('div.btn-row', { style: { margin: '4px 0' } }, keepClearBtn);
      keepClearSection.append(keepClearRow);

      // Signal timing controls
      const timingSection = el('div');
      const applyConfig = (patch) => {
        const g = app.game;
        if (!g || !g.state) return;
        const res = typeof g.configureTrafficLight === 'function'
          ? g.configureTrafficLight(x, y, patch)
          : configureTrafficLight(g.state, x, y, patch);
        if (res && !res.ok && res.error) setText(statusLine, res.error);
      };

      const nsSlider = sliderRow('N-S Green', 8, 96, 2, (v) => applyConfig({ nsTicks: v }));
      const ewSlider = sliderRow('E-W Green', 8, 96, 2, (v) => applyConfig({ ewTicks: v }));
      const leftSlider = sliderRow('Protected Left', 0, 32, 2, (v) => applyConfig({ protectedTurnTicks: v }));
      const offsetSlider = sliderRow('Phase Offset', 0, 128, 2, (v) => applyConfig({ offsetTicks: v }));

      const syncBtn = button('Sync Corridor (Green Wave)', () => {
        const g = app.game;
        if (!g || !g.state) return;
        const res = typeof g.syncTrafficLightCorridor === 'function'
          ? g.syncTrafficLightCorridor(x, y)
          : syncTrafficLightCorridor(g.state, x, y);
        if (res && res.ok) {
          setText(statusLine, `Green wave synced across ${res.syncedCount} signalized junction${res.syncedCount === 1 ? '' : 's'}`);
        } else {
          setText(statusLine, (res && res.error) || 'Corridor sync failed');
        }
      }, 'primary');

      const syncRow = el('div.btn-row', { style: { marginTop: '8px' } }, syncBtn);
      timingSection.append(
        heading('Signal Timers'),
        nsSlider.row,
        ewSlider.row,
        leftSlider.row,
        offsetSlider.row,
        syncRow);

      // Helpers for toggling and resetting turn movements on an approach
      const toggleTurnBit = (dir, bit, moveLabel) => {
        const g = app.game;
        if (!g || typeof g.setTurnRestriction !== 'function') return;
        const info = readJunctionInfo(g, x, y);
        const mask = info?.turnRules?.[dir] ?? TURN_ALL;
        const nextMask = mask ^ bit;
        const res = g.setTurnRestriction(x, y, dir, nextMask);
        const allowed = (nextMask & bit) !== 0;
        const dirName = TURN_APPROACHES.find(([d]) => d === dir)?.[1] || dir;
        if (res && !res.ok && res.error) setText(statusLine, res.error);
        else setText(statusLine, `${dirName} approach ${moveLabel.toLowerCase()} turn ${allowed ? 'allowed' : 'blocked'}`);
        refresh();
      };

      const resetApproach = (dir) => {
        const g = app.game;
        if (!g || typeof g.setTurnRestriction !== 'function') return;
        const res = g.setTurnRestriction(x, y, dir, TURN_ALL);
        const dirName = TURN_APPROACHES.find(([d]) => d === dir)?.[1] || dir;
        if (res && !res.ok && res.error) setText(statusLine, res.error);
        else setText(statusLine, `${dirName} approach reset to all turns allowed`);
        refresh();
      };

      // Trafficity-style Visual Lane Connector (interactive 220x220 SVG schematic + buttons)
      const laneConnectorSection = el('div', { dataset: { section: 'lane-connector' } });
      const svgWrap = el('div', {
        style: {
          display: 'flex',
          justifyContent: 'center',
          margin: '6px 0',
        },
      });

      const svg = svgEl('svg', {
        viewBox: '0 0 220 220',
        width: '220',
        height: '220',
        role: 'img',
        'aria-label': 'Visual lane connector schematic',
      });
      svg.dataset.role = 'lane-connector-svg';
      svg.style.display = 'block';
      svg.style.maxWidth = '220px';

      // Arrowhead markers
      const defs = svgEl('defs');
      const mkAllowed = svgEl('marker', {
        id: `ji-arrow-ok-${x}-${y}`,
        viewBox: '0 0 10 10',
        refX: '7',
        refY: '5',
        markerWidth: '5',
        markerHeight: '5',
        orient: 'auto-start-reverse',
      });
      mkAllowed.appendChild(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: '#34d399' }));

      const mkBlocked = svgEl('marker', {
        id: `ji-arrow-no-${x}-${y}`,
        viewBox: '0 0 10 10',
        refX: '7',
        refY: '5',
        markerWidth: '5',
        markerHeight: '5',
        orient: 'auto-start-reverse',
      });
      mkBlocked.appendChild(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: '#f87171' }));
      defs.appendChild(mkAllowed);
      defs.appendChild(mkBlocked);
      svg.appendChild(defs);

      // Background canvas
      svg.appendChild(svgEl('rect', {
        x: 0,
        y: 0,
        width: 220,
        height: 220,
        rx: 10,
        fill: '#0f172a',
        stroke: '#334155',
        'stroke-width': 1.5,
      }));

      // 4 road arms
      /** @type {Record<string, {armRect:Element, centerLine:Element, nodeCircle:Element, nodeText:Element, group:Element}>} */
      const svgArms = {};
      for (const [dir] of TURN_APPROACHES) {
        const geom = ARM_GEOM[dir];
        const armRect = svgEl('rect', {
          x: geom.rect.x,
          y: geom.rect.y,
          width: geom.rect.width,
          height: geom.rect.height,
          fill: '#334155',
          stroke: '#475569',
          'stroke-width': 1,
          'data-arm': dir,
        });
        armRect.dataset.arm = dir;
        const centerLine = svgEl('line', {
          x1: geom.centerLine.x1,
          y1: geom.centerLine.y1,
          x2: geom.centerLine.x2,
          y2: geom.centerLine.y2,
          stroke: '#94a3b8',
          'stroke-width': 1.5,
          'stroke-dasharray': '5 5',
        });
        svg.appendChild(armRect);
        svg.appendChild(centerLine);
        svgArms[dir] = { armRect, centerLine, nodeCircle: null, nodeText: null, group: null };
      }

      // Intersection center box
      svg.appendChild(svgEl('rect', {
        x: 74,
        y: 74,
        width: 72,
        height: 72,
        fill: '#1e293b',
        stroke: '#475569',
        'stroke-width': 1,
      }));

      // Yellow hatched Keep-Clear box overlay inside the junction center
      const keepClearBoxGroup = svgEl('g', { 'data-role': 'keep-clear-overlay' });
      keepClearBoxGroup.dataset.role = 'keep-clear-overlay';
      keepClearBoxGroup.appendChild(svgEl('rect', {
        x: 79,
        y: 79,
        width: 62,
        height: 62,
        fill: 'rgba(245, 158, 11, 0.16)',
        stroke: '#f59e0b',
        'stroke-width': 1.8,
      }));
      keepClearBoxGroup.appendChild(svgEl('line', { x1: 79, y1: 79, x2: 141, y2: 141, stroke: '#fbbf24', 'stroke-width': 1.2, opacity: '0.8' }));
      keepClearBoxGroup.appendChild(svgEl('line', { x1: 141, y1: 79, x2: 79, y2: 141, stroke: '#fbbf24', 'stroke-width': 1.2, opacity: '0.8' }));
      keepClearBoxGroup.style.display = 'none';
      svg.appendChild(keepClearBoxGroup);

      // Interactive movement paths for the selected approach
      /** @type {Record<string, Element>} */
      const svgMovePaths = {};
      for (const move of TURN_MOVES) {
        const path = svgEl('path', {
          d: buildMovementPath(selectedApproach, move.key),
          fill: 'none',
          stroke: '#34d399',
          'stroke-width': 4,
          'stroke-linecap': 'round',
          'marker-end': `url(#ji-arrow-ok-${x}-${y})`,
          'data-turn-path': move.key,
          'data-allowed': '1',
        });
        path.dataset.turnPath = move.key;
        path.dataset.allowed = '1';
        path.style.cursor = 'pointer';
        path.addEventListener('click', () => toggleTurnBit(selectedApproach, move.bit, move.label));
        path.addEventListener('contextmenu', (e) => {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          resetApproach(selectedApproach);
        });
        svg.appendChild(path);
        svgMovePaths[move.key] = path;
      }

      // Clickable compass approach nodes (N, E, S, W)
      for (const [dir] of TURN_APPROACHES) {
        const geom = ARM_GEOM[dir];
        const group = svgEl('g', { 'data-approach-node': dir });
        group.dataset.approachNode = dir;
        group.style.cursor = 'pointer';
        const circle = svgEl('circle', {
          cx: geom.node.x,
          cy: geom.node.y,
          r: 13,
          fill: '#1e293b',
          stroke: '#64748b',
          'stroke-width': 1.8,
        });
        const labelEl = svgEl('text', {
          x: geom.node.x,
          y: geom.node.y + 4,
          'text-anchor': 'middle',
          fill: '#e2e8f0',
          'font-size': '11',
          'font-weight': '700',
        });
        labelEl.textContent = dir;
        group.appendChild(circle);
        group.appendChild(labelEl);
        group.addEventListener('click', () => {
          selectedApproach = dir;
          refresh();
        });
        svg.appendChild(group);
        svgArms[dir].nodeCircle = circle;
        svgArms[dir].nodeText = labelEl;
        svgArms[dir].group = group;
      }

      svgWrap.append(svg);

      // Approach selector buttons (N, E, S, W)
      const approachRow = el('div.btn-row', {
        style: { display: 'flex', flexWrap: 'wrap', gap: '4px', margin: '4px 0', justifyContent: 'center' },
      });
      /** @type {Record<string, HTMLButtonElement>} */
      const approachBtns = {};
      for (const [dir, label] of TURN_APPROACHES) {
        const btn = button(`From ${dir}`, () => {
          selectedApproach = dir;
          setText(statusLine, `Editing ${label} approach lanes`);
          refresh();
        });
        btn.dataset.approach = dir;
        approachBtns[dir] = btn;
        approachRow.append(btn);
      }

      // Movement toggle buttons (Left, Straight, Right) + Reset Approach
      const moveRow = el('div.btn-row', {
        style: { display: 'flex', flexWrap: 'wrap', gap: '4px', margin: '4px 0', justifyContent: 'center' },
      });
      /** @type {Record<string, HTMLButtonElement>} */
      const moveBtns = {};
      for (const move of TURN_MOVES) {
        const btn = button(move.label, () => toggleTurnBit(selectedApproach, move.bit, move.label));
        btn.dataset.turn = move.key;
        btn.addEventListener('contextmenu', (e) => {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          resetApproach(selectedApproach);
        });
        moveBtns[move.key] = btn;
        moveRow.append(btn);
      }
      const resetApproachBtn = button('Reset Approach', () => resetApproach(selectedApproach));
      resetApproachBtn.dataset.action = 'reset-approach';
      moveRow.append(resetApproachBtn);

      const connectorHint = el('div.small', {
        text: 'Click arrow or button to toggle · Right-click or Reset to allow all',
        style: { textAlign: 'center', opacity: '0.72', marginTop: '2px' },
      });

      laneConnectorSection.append(
        heading('Visual Lane Connector'),
        svgWrap,
        approachRow,
        moveRow,
        connectorHint);

      // Optional quick No-Left toggles (preserved for backward compatibility)
      const turnSection = el('div');
      const turnRow = el('div.btn-row', { style: { flexWrap: 'wrap', gap: '4px', margin: '4px 0' } });
      /** @type {Record<string, HTMLButtonElement>} */
      const turnBtns = {};
      for (const [dir, label] of TURN_APPROACHES) {
        const btn = button(`No Left (${dir})`, () => {
          const g = app.game;
          if (!g || typeof g.setTurnRestriction !== 'function') return;
          const info = readJunctionInfo(g, x, y);
          const mask = info?.turnRules?.[dir] ?? TURN_ALL;
          const nextMask = mask ^ TURN_LEFT;
          const res = g.setTurnRestriction(x, y, dir, nextMask);
          const restricted = (nextMask & TURN_LEFT) === 0;
          if (res && !res.ok && res.error) setText(statusLine, res.error);
          else setText(statusLine, `${label} approach left turn ${restricted ? 'restricted' : 'allowed'}`);
          refresh();
        });
        turnBtns[dir] = btn;
        turnRow.append(btn);
      }
      turnSection.append(heading('Turn Restrictions'), turnRow);

      const statusLine = el('div.small', { style: { marginTop: '8px', opacity: '0.85', minHeight: '16px' } });

      content.append(modeSection, keepClearSection, timingSection, laneConnectorSection, turnSection, statusLine);
      body.append(empty, content);

      refresh = () => {
        const g = app.game;
        const info = readJunctionInfo(g, x, y);
        if (!info || !info.hasRoad) {
          empty.style.display = '';
          content.style.display = 'none';
          return;
        }
        empty.style.display = 'none';
        content.style.display = '';

        const tile = readTile(g, x, y);
        const keepClear = info.keepClear !== undefined
          ? Boolean(info.keepClear)
          : Boolean(tile && tile.keepClear);
        const roadMask = typeof info.roadMask === 'number'
          ? info.roadMask
          : (tile && typeof tile.road === 'number' && tile.road > 0 ? tile.road : 0b1111);

        kv['Coordinates'](`(${info.x}, ${info.y})`);
        kv['Control Mode'](CONTROL_LABELS[info.controlMode] || info.controlMode);
        kv['Hierarchy Priority'](formatHierarchyPriority(info));

        if (info.phase) {
          kv['Live Phase'](PHASE_LABELS[info.phase.phase] || info.phase.phase);
          kv['Cycle / Remaining'](`${info.phase.cycleTicks}t / ${info.phase.remainingTicks}t left`);
        } else if (info.controlMode === 'roundabout') {
          kv['Live Phase']('Continuous Yield');
          kv['Cycle / Remaining']('—');
        } else if (info.controlMode === 'ns_priority' || info.controlMode === 'ew_priority') {
          kv['Live Phase'](info.controlMode === 'ns_priority' ? 'N-S Priority' : 'E-W Priority');
          kv['Cycle / Remaining']('Yield gap');
        } else if (info.hierarchyPriority === 'ns_priority' || info.hierarchyPriority === 'ew_priority') {
          kv['Live Phase'](formatHierarchyPriority(info));
          kv['Cycle / Remaining']('Yield gap');
        } else {
          kv['Live Phase']('Uncontrolled');
          kv['Cycle / Remaining']('—');
        }
        kv['Road Links'](`${info.degree}-way${info.highway ? ' · Highway' : ''}${info.roundabout ? ' · Roundabout' : ''}`);

        // Show mode switcher only for non-roundabout junctions when supported
        const canSwitchMode = !info.roundabout && info.isJunction && g && typeof g.setIntersectionControl === 'function';
        modeSection.style.display = canSwitchMode ? '' : 'none';
        if (canSwitchMode) {
          const activeRaw = info.controlMode === 'ns_priority' ? 'priority_ns'
            : info.controlMode === 'ew_priority' ? 'priority_ew'
              : info.controlMode;
          for (const [k, btn] of Object.entries(modeBtns)) {
            btn.classList.toggle('active', k === activeRaw);
          }
        }

        // Keep Clear Box toggle (available on junctions)
        const showKeepClear = Boolean(info.isJunction);
        keepClearSection.style.display = showKeepClear ? '' : 'none';
        keepClearBtn.classList.toggle('active', keepClear);
        keepClearBtn.dataset.keepClear = keepClear ? '1' : '0';
        setText(keepClearBtn, keepClear ? 'Keep Clear Box: ON' : 'Keep Clear Box: OFF');
        keepClearBtn.style.background = keepClear ? '#f59e0b' : '';
        keepClearBtn.style.borderColor = keepClear ? '#fbbf24' : '';
        keepClearBtn.style.color = keepClear ? '#0f172a' : '';
        keepClearBoxGroup.style.display = keepClear ? '' : 'none';

        // Show signal timers only when traffic lights are active
        const isLights = info.controlMode === 'lights';
        timingSection.style.display = isLights ? '' : 'none';
        if (isLights) {
          nsSlider.setValue(info.config.nsTicks);
          ewSlider.setValue(info.config.ewTicks);
          leftSlider.setValue(info.config.protectedTurnTicks);
          offsetSlider.setValue(info.config.offsetTicks);
        }

        // Show Visual Lane Connector & Turn Restrictions when game exposes setTurnRestriction on a junction
        const hasTurnApi = Boolean(g && typeof g.setTurnRestriction === 'function' && info.isJunction);
        laneConnectorSection.style.display = hasTurnApi ? '' : 'none';
        turnSection.style.display = hasTurnApi ? '' : 'none';

        if (hasTurnApi) {
          // Ensure selectedApproach prefers an active arm if current arm is absent from roadMask
          if ((roadMask & DIR_BITS[selectedApproach]) === 0) {
            const firstActive = TURN_APPROACHES.find(([d]) => (roadMask & DIR_BITS[d]) !== 0);
            if (firstActive) selectedApproach = firstActive[0];
          }

          // Update SVG road arms & compass approach nodes
          for (const [dir] of TURN_APPROACHES) {
            const activeArm = (roadMask & DIR_BITS[dir]) !== 0;
            const isSelected = dir === selectedApproach;
            const arm = svgArms[dir];
            arm.armRect.setAttribute('fill', activeArm ? '#334155' : '#162032');
            arm.armRect.setAttribute('opacity', activeArm ? '1' : '0.28');
            arm.armRect.setAttribute('data-active', activeArm ? '1' : '0');
            arm.armRect.dataset.active = activeArm ? '1' : '0';
            arm.centerLine.setAttribute('opacity', activeArm ? '0.85' : '0.15');

            arm.nodeCircle.setAttribute('fill', isSelected ? '#0284c7' : (activeArm ? '#1e293b' : '#0f172a'));
            arm.nodeCircle.setAttribute('stroke', isSelected ? '#38bdf8' : (activeArm ? '#94a3b8' : '#334155'));
            arm.nodeCircle.setAttribute('stroke-width', isSelected ? '2.5' : '1.5');
            arm.nodeText.setAttribute('fill', isSelected ? '#ffffff' : (activeArm ? '#e2e8f0' : '#64748b'));
            arm.group.setAttribute('data-selected', isSelected ? '1' : '0');
            arm.group.dataset.selected = isSelected ? '1' : '0';

            approachBtns[dir].classList.toggle('active', isSelected);
            approachBtns[dir].style.opacity = activeArm ? '1' : '0.5';
          }

          // Update SVG movement arrows & movement toggle buttons for selectedApproach
          const activeMask = info.turnRules?.[selectedApproach] ?? TURN_ALL;
          for (const move of TURN_MOVES) {
            const allowed = (activeMask & move.bit) !== 0;
            const targetDir = OUTGOING_DIR[selectedApproach][move.key];
            const targetConnected = (roadMask & DIR_BITS[targetDir]) !== 0;
            const path = svgMovePaths[move.key];

            path.setAttribute('d', buildMovementPath(selectedApproach, move.key));
            path.setAttribute('stroke', allowed ? (move.key === 'straight' ? '#22d3ee' : '#34d399') : '#f87171');
            path.setAttribute('stroke-width', allowed ? '4' : '2.5');
            path.setAttribute('stroke-dasharray', allowed ? 'none' : '5 4');
            path.setAttribute('opacity', targetConnected ? (allowed ? '1' : '0.5') : '0.22');
            path.setAttribute('marker-end', `url(#ji-arrow-${allowed ? 'ok' : 'no'}-${x}-${y})`);
            path.setAttribute('data-allowed', allowed ? '1' : '0');
            path.dataset.allowed = allowed ? '1' : '0';

            const btn = moveBtns[move.key];
            btn.classList.toggle('active', allowed);
            btn.dataset.allowed = allowed ? '1' : '0';
            setText(btn, `${move.label} (${allowed ? 'On' : 'Off'})`);
          }

          // Backward-compatible No-Left quick buttons
          for (const [dir, btn] of Object.entries(turnBtns)) {
            const mask = info.turnRules?.[dir] ?? TURN_ALL;
            const restricted = (mask & TURN_LEFT) === 0;
            btn.classList.toggle('active', restricted);
          }
        }
      };

      return refresh;
    },
  });
}
