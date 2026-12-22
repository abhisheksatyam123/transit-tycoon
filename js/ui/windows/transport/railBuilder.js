/**
 * Rail Builder panel: unified floating window to pick track type (Rail / Electric / Monorail / Maglev),
 * draw shape (Straight L / Diagonal / RCT piece-by-piece Curve & Curved Bridge / Circle),
 * level (Ground / Tunnel / Bridge with bridge type cards), and quick-switch rail components.
 * Everything drives the rail line tool (ui/tools/transport/rail.js -> ui/tools/lineDrag.js, layer 'rail')
 * through setOption/getOptions so hotkeys and the panel always stay in sync.
 * Opened automatically by app.setTool('rail') in app.js; `update()` polls the active tool on each refresh tick.
 */
import { el } from '../../core/dom.js';
import { rctReadout } from './rctReadout.js';
import { money } from '../../core/format.js';
import { RAIL_TYPES, selectorTrack, trackTypeAvailable, railBuildCost } from '../../../config/transport/railTypes.js';
import { isTrackTypeUnlocked } from '../../../simulation/progression/techTree.js';
import { isProgressionGated, getProgressionRequirement } from '../../../simulation/progression/techTree.js';
import { SHAPES, SHAPE_LABEL } from '../../../simulation/core/shapes.js';
import { RCT_PIECES, RCT_SLOPES } from '../../../simulation/transport/build/rctBuilder.js';
import {
  bridgeFamily,
  bridgeSpanText,
  rctCurveGlyphSvg,
  rctSlopeGlyphSvg,
  rctSlopeShortText,
} from './roadBuilder.js';

export { rctCurveGlyphSvg, rctSlopeGlyphSvg };

/** Track type selector entries (config/transport/railTypes.js RAIL_SELECTOR). */
export const RAIL_TRACK_OPTIONS = [
  { id: 'rail', name: 'Rail', desc: 'Standard railway track', accent: '#94a3b8' },
  { id: 'electric', name: 'Electric', desc: 'Overhead catenary track', accent: '#38bdf8' },
  { id: 'mono', name: 'Monorail', desc: 'High-speed monorail beam', accent: '#f59e0b' },
  { id: 'maglev', name: 'Maglev', desc: 'Ultra-fast magnetic guideway', accent: '#a855f7' },
];

/** Drawn-level buttons: lineDrag railMode values (setOption('level', ...)). */
const LEVELS = [['normal', 'Ground'], ['tunnel', 'Tunnel'], ['bridge', 'Bridge']];

/** Shape chips: labels and tooltips. */
const SHAPE_NAMES = { L: 'Straight (L)', diag: 'Diagonal', curve: 'Curve', circle: 'Circle' };
const SHAPE_TIPS = {
  L: 'Straight line, or an L-shaped route with two straight legs',
  diag: 'Diagonal staircase from the start tile to the cursor',
  curve: 'RCT piece-by-piece curves, curved bridges & sloped ramps (click start, Enter to build, Backspace to undo)',
  circle: 'Circle: drag from the centre outwards',
};

/** Rail component quick-switch chips: [primaryId, label, fallbackId?]. Filtered by app.tools availability. */
export const RAIL_COMPONENT_TOOLS = [
  ['signal', 'Signals'],
  ['railStation', 'Rail Station', 'station'],
  ['railDepot', 'Rail Depot'],
  ['electrify', 'Electrify'],
  ['waypoint', 'Waypoint'],
  ['demolish', 'Bulldoze'],
];

/* ---- inline SVG glyphs (stroke = currentColor) ---- */
const glyph = (inner, w = 22, h = 16) => `<svg class="rb-ico" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const wrapGlyph = (icon) => (typeof icon === 'string' && icon.trim().startsWith('<svg') ? icon : glyph(icon));

/**
 * Mini schematic SVG for rail track layout ('single', 'twin', 'left'/'1', 'right'/'-1').
 * Shows parallel tracks with opposing directional signal arrows and offset indicators.
 * @param {string} mode
 * @returns {string}
 */
export function railTrackLayoutSvg(mode) {
  const m = String(mode || 'single');
  if (m === 'twin') {
    return glyph(
      '<path d="M2 5H17M14.5 2.8L17.5 5L14.5 7.2" stroke-width="1.5"/>'
      + '<circle cx="19.5" cy="5" r="1.4" fill="#4ade80" stroke="none"/>'
      + '<path d="M20 11H5M7.5 8.8L4.5 11L7.5 13.2" stroke-width="1.5"/>'
      + '<circle cx="2.5" cy="11" r="1.4" fill="#f59e0b" stroke="none"/>',
      22,
      16,
    );
  }
  if (m === '1' || m === 'left') {
    return glyph(
      '<path d="M15.5 2V14" stroke-width="2"/>'
      + '<path d="M6.5 2V14" stroke-width="1.4" stroke-dasharray="2.5 2" opacity="0.85"/>'
      + '<path d="M13 8H8.5M10.5 6L8 8L10.5 10" stroke-width="1.3"/>',
      22,
      16,
    );
  }
  if (m === '-1' || m === 'right') {
    return glyph(
      '<path d="M6.5 2V14" stroke-width="2"/>'
      + '<path d="M15.5 2V14" stroke-width="1.4" stroke-dasharray="2.5 2" opacity="0.85"/>'
      + '<path d="M9 8H13.5M11.5 6L14 8L11.5 10" stroke-width="1.3"/>',
      22,
      16,
    );
  }
  return glyph(
    '<path d="M2 8H20" stroke-width="2"/>'
    + '<path d="M5 5.5V10.5M9 5.5V10.5M13 5.5V10.5M17 5.5V10.5" stroke-width="1.2" opacity="0.7"/>',
    22,
    16,
  );
}
const SHAPE_ICON = {
  L: '<path d="M3 13H11V3H19"/>',
  diag: '<path d="M3 13L19 3"/>',
  curve: '<path d="M3 13Q3 3 19 3"/>',
  circle: '<circle cx="11" cy="8" r="5.5"/>',
};
const LEVEL_ICON = {
  normal: '<path d="M2 11H20"/><path d="M4 14.5H7M9 14.5H13M15 14.5H18" stroke-width="1"/>',
  tunnel: '<path d="M2 4H20"/><path d="M3 15A8 8 0 0 1 19 15"/>',
  bridge: '<path d="M2 5H20"/><path d="M6 5V15M16 5V15"/><path d="M2 16.5H20" stroke-width="1"/>',
};

/** Bridge family silhouettes (viewBox 48x18), matching roadBuilder.js. */
const BRIDGE_SILHOUETTE = {
  wooden: '<path d="M2 8H46" stroke-width="2.2"/><path d="M9 8V16M24 8V16M39 8V16" stroke-width="1.4"/>',
  concrete: '<rect x="2" y="5" width="44" height="6" fill="currentColor" stroke="none"/><path d="M7 11V17M41 11V17" stroke-width="2.4"/>',
  girder: '<path d="M2 4H46M2 14H46" stroke-width="1.6"/><path d="M2 14L8 4L14 14L20 4L26 14L32 4L38 14L44 4" stroke-width="1.1"/><path d="M2 14V17M46 14V17" stroke-width="1.4"/>',
  suspension: '<path d="M2 17H46"/><path d="M12 1V17M36 1V17" stroke-width="1.6"/><path d="M0 4Q24 22 48 4" stroke-width="1.1"/><path d="M18 11V17M24 13V17M30 11V17" stroke-width="0.9"/>',
  cantilever: '<path d="M2 9H46"/><path d="M12 2V17M36 2V17" stroke-width="1.6"/><path d="M12 6L23 9M36 6L25 9" stroke-width="1.6"/>',
  tubular: '<path d="M2 16Q24 -4 46 16" stroke-width="3.4"/><path d="M2 16H46" stroke-width="1.2"/>',
  auto: '<path d="M27 2L12 10H22L18 16L34 8H25Z" fill="currentColor" stroke="none"/>',
};
const silhouetteSvg = (family) => `<svg class="rb-silh" viewBox="0 0 48 18" width="48" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${BRIDGE_SILHOUETTE[family] || BRIDGE_SILHOUETTE.girder}</svg>`;

/** Inline SVG track glyph for each rail selector type. */
export function railTrackIconSvg(id) {
  if (id === 'mono') {
    return '<svg class="rb-icon" width="44" height="18" viewBox="0 0 44 18" aria-hidden="true" fill="none"><rect x="2" y="6" width="40" height="6" rx="2" fill="#f59e0b"/><path d="M4 9H40" stroke="#fef3c7" stroke-width="1.4" stroke-dasharray="4 3"/></svg>';
  }
  if (id === 'maglev') {
    return '<svg class="rb-icon" width="44" height="18" viewBox="0 0 44 18" aria-hidden="true" fill="none"><rect x="2" y="5" width="40" height="8" rx="2" fill="#6b21a8"/><path d="M4 7.5H40M4 10.5H40" stroke="#e9d5ff" stroke-width="1.4"/></svg>';
  }
  const catenary = id === 'electric'
    ? '<path d="M8 2V16M36 2V16" stroke="#38bdf8" stroke-width="1.2"/><path d="M4 3H40" stroke="#7dd3fc" stroke-width="1.3"/>'
    : '';
  return `<svg class="rb-icon" width="44" height="18" viewBox="0 0 44 18" aria-hidden="true" fill="none"><path d="M6 5V15M12 5V15M18 5V15M24 5V15M30 5V15M36 5V15" stroke="#64748b" stroke-width="1.6"/><path d="M2 7H42M2 13H42" stroke="#cbd5e1" stroke-width="1.8"/>${catenary}</svg>`;
}

/** Per-tile base build cost for a rail selector option. */
function trackOptionCost(id) {
  if (id === 'electric') return Math.round(railBuildCost(0) * 1.5);
  return railBuildCost(selectorTrack(id));
}

/**
 * Open the unified Rail Builder floating window.
 * @param {import('../../core/app.js').App} app
 * @returns {any} the FloatingWindow
 */
export function openRailBuilder(app) {
  return app.wm.open('railBuilder', {
    onClose() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
    title: 'Rail Builder',
    width: 348,
    build(body) {
      const railActive = () => app.tool?.id === 'rail';
      const railTool = () => app.tools?.rail ?? app.rail ?? null;
      const ensureRailOpts = () => (app.railOpts ||= {});
      const railOpts = () => {
        const t = railActive() ? app.tool : railTool();
        const base = t && typeof t.getOptions === 'function' ? t.getOptions() : {};
        return { ...base, ...(app.railOpts || {}) };
      };
      const currentYear = () => app.game?.state?.date?.year ?? 2050;
      const trackTechReq = (id) => {
        const key = id === 'electric' ? 'electric_rail' : id === 'mono' ? 'monorail' : id === 'maglev' ? 'maglev_rail' : null;
        return key ? getProgressionRequirement(app.game?.state, key) : null;
      };
      const isTrackAvail = (id) => {
        const state = app.game?.state;
        if (state && isProgressionGated(state)) {
          return isTrackTypeUnlocked(state, selectorTrack(id), id === 'electric');
        }
        return trackTypeAvailable(selectorTrack(id), currentYear());
      };

      /** Select a rail option: switch to the rail tool first, then apply setOption. */
      const pick = (key, value) => {
        if (!railActive()) app.setTool('rail');
        app.tool?.setOption?.(key, value);
      };

      const chipRow = (items, data, onPick, cls = '') => {
        const map = new Map();
        const row = el(`div.rb-chips${cls ? '.' + cls : ''}`);
        for (const [id, label, icon, tip] of items) {
          const props = {
            type: 'button', title: tip, dataset: { [data]: id }, onclick: () => onPick(id),
          };
          if (label) props.text = label;
          else if (tip) props['aria-label'] = tip;
          const b = el('button.rb-chip', props, icon ? el('span.rb-ico-wrap', { html: wrapGlyph(icon) }) : null);
          map.set(id, b);
          row.append(b);
        }
        return { row, map };
      };

      // Step 1 — Track Type: Rail, Electric, Monorail, Maglev (respecting intro year via trackTypeAvailable)
      const trackBtns = new Map();
      const trackMeta = new Map();
      const trackGrid = el('div.rb-cards');
      for (const opt of RAIL_TRACK_OPTIONS) {
        const trkId = selectorTrack(opt.id);
        const def = RAIL_TYPES[trkId];
        const cost = trackOptionCost(opt.id);
        const sub = el('span.build-card-desc', { text: `+${money(cost)}/tile` });
        const initState = app.game?.state;
        const initReq = trackTechReq(opt.id);
        const initSuffix = initState && isProgressionGated(initState)
          ? (initReq ? ` (Requires: ${initReq.name})` : '')
          : (def?.introYear ? ` (from ${def.introYear})` : '');
        const b = el('button.build-card.rb-card', {
          type: 'button',
          title: `${opt.desc} · +${money(cost)}/tile${initSuffix}`,
          dataset: { railSel: opt.id },
          onclick: () => {
            if (!isTrackAvail(opt.id)) return;
            pick('railSel', opt.id);
          },
        },
          el('span.build-card-title', { text: opt.name }),
          el('span.rb-icon-wrap', { html: railTrackIconSvg(opt.id) }),
          el('span.build-card-desc', { text: opt.desc }),
          sub,
        );
        trackBtns.set(opt.id, b);
        trackMeta.set(opt.id, { opt, def, sub, cost });
        trackGrid.append(b);
      }

      // Step 2 — Draw (Unified Mechanic): Straight (L), Diagonal, Curve (RCT), Circle
      const shapes = chipRow(
        SHAPES.map((s) => [s, SHAPE_NAMES[s] || SHAPE_LABEL[s] || s, SHAPE_ICON[s] || SHAPE_ICON.L, SHAPE_TIPS[s] || '']),
        'shape',
        (s) => pick('shape', s),
      );
      let update = () => {};
      const setTwinOpt = (key, value) => {
        const ro = ensureRailOpts();
        ro[key] = value;
        pick(key, value);
        update();
        app.tool?.move?.();
      };
      const twinModeChips = chipRow(
        [
          ['single', 'Single Track', railTrackLayoutSvg('single'), 'Lay a single rail track'],
          ['twin', 'Twin Parallel (2-Way Signals)', railTrackLayoutSvg('twin'), 'Lay two parallel tracks with opposite one-way signals'],
        ],
        'twinTrack',
        (id) => setTwinOpt('twinTrack', id === 'twin'),
        'rb-axis',
      );
      const autoSigCb = el('input', {
        type: 'checkbox',
        checked: true,
        dataset: { autoSignals: '1' },
        onchange: () => setTwinOpt('autoSignals', autoSigCb.checked),
      });
      const autoSigRow = el('label.rb-hint', {
        title: 'Automatically place opposite one-way block signals along both parallel tracks',
      }, autoSigCb, ' Auto-signals');
      const twinSideChips = chipRow(
        [
          ['1', 'Left', railTrackLayoutSvg('left'), 'Offset companion track to the left of the drag'],
          ['-1', 'Right', railTrackLayoutSvg('right'), 'Offset companion track to the right of the drag'],
        ],
        'twinSide',
        (id) => setTwinOpt('twinSide', Number(id)),
        'rb-axis',
      );
      const twinOptsRow = el('div.rb-sub.rb-twin-opts', {},
        autoSigRow,
        el('div.rb-sub-label', { text: 'Offset Side' }),
        twinSideChips.row,
      );
      const twinBox = el('div.rb-sub.rb-twin', {},
        el('div.rb-sub-label', { text: 'Track Layout' }),
        twinModeChips.row,
        twinOptsRow,
      );

      const railRctPieces = RCT_PIECES.filter((p) => p.radius !== 1);
      const rctPieceChips = chipRow(railRctPieces.map((p) => [p.id, '', rctCurveGlyphSvg(p.id), p.label]), 'rctPiece', (id) => pick('rctPiece', id), 'rb-axis');
      const rctSlopeChips = chipRow(RCT_SLOPES.map((sl) => [String(sl.dz), rctSlopeShortText(sl.dz), rctSlopeGlyphSvg(sl.dz), sl.label]), 'rctSlope', (dz) => pick('rctSlope', Number(dz)), 'rb-axis');
      const rctBuildBtn = el('button.rb-dirbtn', { type: 'button', text: 'Build Piece (Enter)', title: 'Stamp previewed curve/bridge piece and advance', onclick: () => pick('rctBuild', true) });
      const rctUndoBtn = el('button.rb-dirbtn', { type: 'button', text: '⌫ Undo', title: 'Delete last piece and step back (Backspace)', onclick: () => pick('rctUndo', true) });
      const rctRotBtn = el('button.rb-dirbtn', { type: 'button', text: '↻ Rotate (R)', title: 'Rotate starting heading N/E/S/W', onclick: () => pick('rctRotate', 1) });
      const rctCostEl = el('div.rb-hint.rb-rct-cost', { text: '' });
      const rctLevelCb = el('input', { type: 'checkbox', dataset: { rctLevel: '1' }, onchange: () => pick('rctLevel', rctLevelCb.checked) });
      const rctLevelRow = el('label.rb-hint', { title: 'Cut or fill the ground under a piece that would clip into the terrain (priced in the cost)' }, rctLevelCb, ' Level ground');
      const rctBox = el('div.rb-sub.rb-rct', {},
        el('div.rb-sub-label', { text: 'Curve / Curved Bridge Piece (RCT)' }),
        rctPieceChips.row,
        el('div.rb-sub-label', { text: 'Slope / Elevation (Q Up · F Level · E Down)' }),
        rctSlopeChips.row,
        rctLevelRow,
        rctCostEl,
        el('div.rb-dirs', {}, rctBuildBtn, rctUndoBtn, rctRotBtn),
        el('div.rb-hint', { text: 'Click map to place anchor · R rotate · Enter/Space build piece' }),
      );

      // Step 3 — Level: Ground, Tunnel, Bridge + Bridge Type cards
      const levels = chipRow(
        LEVELS.map(([m, label]) => [
          m, label, LEVEL_ICON[m],
          m === 'bridge' ? 'Bridge: straight span between two equal-height hills or across water'
            : m === 'tunnel' ? 'Tunnel: straight underground section'
              : 'Ground: surface track',
        ]),
        'level',
        (m) => pick('level', m),
      );
      const bridgeHint = el('div.rb-hint', { text: 'Drag straight between two equal-height hills or across water.' });
      const bridgeList = el('div.rb-blist');
      const bridgeBox = el('div.rb-bridge', {}, bridgeHint, bridgeList);
      let bridgeKey = '';
      const bridgeBtns = new Map();
      const renderBridges = (choices) => {
        const key = choices.map((c) => c.id).join(',');
        if (key === bridgeKey) return;
        bridgeKey = key;
        bridgeBtns.clear();
        bridgeList.textContent = '';
        choices.forEach((c, i) => {
          const auto = c.id === 'auto';
          const b = el('button.rb-bcard', {
            type: 'button',
            dataset: { bridgeIndex: i },
            title: auto ? 'Fastest bridge type that fits the span' : `${c.name}: ${c.speed} km/h, span ${bridgeSpanText(c)}, cost x${c.costMult.toFixed(1)}`,
            onclick: () => pick('bridgeSel', i),
          },
            el('span.rb-bsilh', { html: silhouetteSvg(bridgeFamily(c.id)) }),
            el('span.rb-btext', {},
              el('span.rb-bname', { text: c.name }),
              el('span.rb-bmeta', { text: auto ? 'Fastest type that fits the span' : `${c.speed} km/h · span ${bridgeSpanText(c)} · cost x${c.costMult.toFixed(1)}` }),
            ),
          );
          bridgeBtns.set(i, b);
          bridgeList.append(b);
        });
      };

      // Step 4 — Rail Components: quick-switch chips filtered by app.tools availability
      const compBtns = new Map();
      const compChips = el('div.rb-chips');
      const toolsReg = app.tools;
      for (const [id, label, fallbackId] of RAIL_COMPONENT_TOOLS) {
        let resolvedId = id;
        if (toolsReg) {
          if (toolsReg[id]) resolvedId = id;
          else if (fallbackId && toolsReg[fallbackId]) resolvedId = fallbackId;
          else continue;
        }
        const b = el('button.rb-chip.rb-comp', {
          type: 'button',
          text: label,
          title: label,
          dataset: { tool: resolvedId },
          onclick: () => { if (app.tool?.id !== resolvedId) app.setTool(resolvedId); },
        });
        compBtns.set(resolvedId, b);
        compChips.append(b);
      }

      // Collapsible steps matching roadBuilder.js
      const section = (num, title, children, open = true) => el('details.rb-sec', { open },
        el('summary.rb-sec-head', {}, el('span.rb-step', { text: num }), el('span.rb-sec-title', { text: title })),
        el('div.rb-sec-body', {}, ...children));

      const levelSec = section('3', 'Level', [levels.row, bridgeBox]);
      const steps = [
        section('1', 'Track Type', [trackGrid, el('div.rb-hint', { text: '; cycles available track types' })]),
        section('2', 'Draw', [shapes.row, twinBox, rctBox]),
        levelSec,
        section('4', 'Rail Components', [compChips]),
      ];
      const dimmable = [trackGrid, shapes.row, twinBox, rctBox, levels.row, bridgeBox];

      const info = el('span.rb-info-text', { text: 'Hover the map to preview' });
      const infoBar = el('div.rb-info', {}, el('span.rb-info-dot'), info);
      const keys = el('div.rb-keys', { text: '; track · C shape · U level · K bridge · Enter build · Backspace undo · Esc stop' });

      body.append(
        el('div.rb-scroll', {}, ...steps),
        infoBar,
        keys,
      );

      const setActive = (map, activeId) => {
        for (const [id, b] of map) b.classList.toggle('active', id === activeId);
      };

      update = () => {
        const tool = app.tool;
        const onRail = railActive();
        const ro = railOpts();
        const year = currentYear();

        // Step 1: track type availability + active highlight
        const state = app.game?.state;
        const techAges = !!(state && isProgressionGated(state));
        for (const [id, b] of trackBtns) {
          const avail = techAges
            ? isTrackTypeUnlocked(state, selectorTrack(id), id === 'electric')
            : trackTypeAvailable(selectorTrack(id), year);
          b.disabled = !avail;
          b.classList.toggle('rb-dim', !avail);
          const meta = trackMeta.get(id);
          if (meta) {
            if (avail) {
              meta.sub.textContent = `+${money(meta.cost)}/tile`;
              b.title = `${meta.opt.desc} · +${money(meta.cost)}/tile`;
            } else if (techAges) {
              const req = trackTechReq(id);
              const reqLabel = req ? `Requires: ${req.name}` : 'Tech locked';
              meta.sub.textContent = reqLabel;
              b.title = `${meta.opt.desc} · ${reqLabel}`;
            } else {
              meta.sub.textContent = `Available ${meta.def.introYear}`;
              b.title = `${meta.opt.desc} · +${money(meta.cost)}/tile${meta.def?.introYear ? ` (from ${meta.def.introYear})` : ''}`;
            }
          }
        }
        setActive(trackBtns, ro.railSel || 'rail');

        // Step 2: shape + inline RCT piece strip
        const isCurve = ro.shape === 'curve';
        setActive(shapes.map, ro.shape || 'L');
        twinBox.classList.toggle('rb-hidden', isCurve);
        if (!isCurve) {
          const twinOn = !!ro.twinTrack;
          setActive(twinModeChips.map, twinOn ? 'twin' : 'single');
          twinOptsRow.classList.toggle('rb-hidden', !twinOn);
          autoSigCb.checked = ro.autoSignals !== false;
          setActive(twinSideChips.map, (ro.twinSide ?? 1) < 0 ? '-1' : '1');
        }
        rctBox.classList.toggle('rb-hidden', !isCurve);
        if (isCurve) {
          setActive(rctPieceChips.map, ro.rctPiece || 'right_med');
          const slopeOk = (ro.rctAllowed || [0]).includes(ro.rctSlope || 0) ? (ro.rctSlope || 0) : 0;
          setActive(rctSlopeChips.map, String(slopeOk));
          for (const [dz, b] of rctSlopeChips.map) {
            b.hidden = Math.abs(Number(dz)) === 2 && !ro.rctSteep; // steep chips only when the road/track type has the steep trait
            b.disabled = !(ro.rctAllowed || [0]).includes(Number(dz));
          }
          rctLevelCb.checked = !!ro.rctLevel;
          const rd = rctReadout(ro.rctPlan);
          rctBuildBtn.disabled = rd.disabled;
          rctCostEl.textContent = rd.text;
          rctCostEl.style.color = rd.ok ? '' : '#e55';
          rctUndoBtn.disabled = !(ro.rctHistoryLen > 0);
          rctUndoBtn.textContent = `⌫ Undo (${ro.rctHistoryLen || 0})`;
        }

        // Step 3: level + bridge type cards
        setActive(levels.map, ro.railMode || 'normal');
        levels.row.classList.toggle('rb-hidden', isCurve);
        const railMode = ro.railMode;
        bridgeBox.classList.toggle('rb-hidden', railMode !== 'bridge');
        levelSec.classList.toggle('rb-hidden', isCurve && railMode !== 'bridge');
        if (railMode === 'bridge') {
          const choices = Array.isArray(ro.bridgeChoices) ? ro.bridgeChoices : [];
          renderBridges(choices);
          for (const [i, b] of bridgeBtns) {
            b.classList.toggle('active', i === (Number(ro.bridgeSel) || 0) % Math.max(1, choices.length));
          }
        }

        // Step 4: active rail component chip
        setActive(compBtns, tool?.id ?? null);

        // Dim rail-only steps while a component tool is active
        for (const n of dimmable) n.classList.toggle('rb-dim', !onRail);

        // Live preview info bar
        const p = app.renderer?.overlay?.preview;
        if (p && p.label) {
          info.textContent = p.label;
          infoBar.className = `rb-info ${p.ok ? 'ok' : 'bad'}`;
        } else {
          info.textContent = !tool
            ? 'Pick a tool above, or hover the map to preview'
            : onRail
              ? (ro.shape === 'curve' ? 'Curve (RCT): click start tile, Enter to build' : 'Drag on the map to lay track')
              : 'Hover the map to preview';
          infoBar.className = 'rb-info';
        }
      };
      return update;
    },
  });
}
