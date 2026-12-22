/**
 * Road Builder panel (architecture 2.5, phase P1; visual redesign UX task 2026-12-01): one place to pick a road
 * type, draw shape, level (ground / tunnel / bridge with a bridge type), direction and build mode, plus the
 * component tools (roundabouts, interchanges, junctions, stops & depots). Everything drives the existing road line
 * tool (ui/tools/lineDrag.js, layer 'road') through setOption/getOptions, so hotkeys and the panel always show the
 * same state. The trumpet component exposes its stem N/E/S/W the same way (ui/tools/transport/trafficInfra.js).
 * Opened by the road tool (app.setTool('road') in app.js); `update()` polls the active tool on every refresh tick.
 */
import { el } from '../../core/dom.js';
import { rctReadout } from './rctReadout.js';
import { money } from '../../core/format.js';
import { ROAD_TYPES, PLAYER_ROAD_TYPE_IDS, WORKFORCE_ROAD_TIERS, isSingleCarriagewayMode } from '../../../config/transport/roadTypes.js';
import { isRoadTypeUnlocked } from '../../../simulation/progression/techTree.js';
import { isProgressionGated, getProgressionRequirement } from '../../../simulation/progression/techTree.js';
import { SHAPE_LABEL } from '../../../simulation/core/shapes.js';
import { RCT_PIECES, RCT_SLOPES } from '../../../simulation/transport/build/rctBuilder.js';
import { featureItemShown } from '../../core/featureUi.js';
import { effectiveKeys, currentOverrides, undoKeysLabel } from '../../prefs/hotkeys.js';
import { defaultRoadSurfaceFor } from '../../../simulation/transport/road/roadSurface.js';

/** Drawn-level buttons: lineDrag railMode values (setOption('level', ...)). */
const LEVELS = [['normal', 'Ground'], ['tunnel', 'Tunnel'], ['bridge', 'Bridge']];
/** Shape chips: label and tooltip ('L' is the straight / elbow route; 'arc' is click-and-drag smooth curve). */
const ROAD_SHAPES = ['L', 'arc', 'diag', 'curve', 'circle', 'grid'];
const SHAPE_NAMES = { L: 'Straight', arc: 'Smooth Curve', diag: 'Diagonal', curve: 'Pieces', circle: 'Circle', grid: 'Grid' };
const SHAPE_TIPS = {
  L: 'Straight line, or an L-shaped route with two straight legs',
  arc: 'Click and drag to draw a smooth sweeping curved road from start to cursor',
  diag: 'Diagonal staircase from the start tile to the cursor',
  curve: 'Piece-by-piece curves, curved bridges & sloped ramps (click start, Enter to build, Backspace to undo)',
  circle: 'Circle: drag from the centre outwards',
  grid: 'City grid: drag a rectangle to lay a multi-block street grid ([ / ] adjusts spacing)',
};
const GRID_SPACING_CHIPS = [[3, '3×3', 'Tight 3-tile city blocks'], [4, '4×4', 'Standard 4-tile city blocks'], [5, '5×5', 'Medium 5-tile city blocks'], [6, '6×6', 'Wide 6-tile city blocks']];
/** Component tools (ids from ui/tools/index.js createTools; labels mirror the Construction Hub). */
export const ROAD_COMPONENT_GROUPS = [
  { id: 'roundabouts', label: 'Roundabouts', tools: [
    ['roundaboutMini', 'Mini 2x2'], ['roundabout', 'Roundabout 3x3'], ['roundaboutGrand', 'Grand 5x5'], ['roundaboutSpiral', 'Spiral 5x5'],
  ] },
  { id: 'interchanges', label: 'Interchanges', tools: [
    ['interchange', 'Diamond 5x5'], ['cloverleaf', 'Cloverleaf 7x7'], ['trumpet', 'Trumpet 5x5'],
  ] },
  { id: 'junctions', label: 'Junctions', tools: [
    ['trafficLights', 'Traffic lights'], ['junctionInspector', 'Junction inspector'], ['oneWay', 'One-way flip'],
  ] },
  { id: 'stops', label: 'Stops & depots', tools: [
    ['busStop', 'Bus stop'], ['roadDepot', 'Road depot'],
  ] },
];

/* ---- inline SVG glyphs (stroke = currentColor) ---- */
const glyph = (inner, w = 22, h = 16) => `<svg class="rb-ico" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const wrapGlyph = (icon) => (typeof icon === 'string' && icon.trim().startsWith('<svg') ? icon : glyph(icon));

/**
 * Pure 22x16 geometric SVG glyph for an RCT curve / straight / S-bend piece id.
 * Replaces cryptic Unicode labels with clear curve radius & S-bend geometry.
 * @param {string} kind
 * @returns {string}
 */
export function rctCurveGlyphSvg(kind) {
  let inner = '';
  switch (kind) {
    case 'left_wide':
      inner = '<path d="M18 14A13 10.5 0 0 0 5 3.5"/><path d="M8 1.5L4.5 3.5L7.5 6.2"/><text x="15.5" y="13.5" font-size="6.5" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" opacity="0.8">3</text>';
      break;
    case 'left_med':
      inner = '<path d="M16 14Q16 5 6 5"/><path d="M8.8 2.6L5.5 5L8.8 7.4"/><text x="16" y="13.5" font-size="6.5" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" opacity="0.8">2</text>';
      break;
    case 'left_tight':
      inner = '<path d="M14.5 14V8Q14.5 6 12.5 6H6"/><path d="M8.6 3.8L5.5 6L8.6 8.2"/><text x="16.5" y="13.5" font-size="6.5" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" opacity="0.8">1</text>';
      break;
    case 'straight':
      inner = '<path d="M11 14V3"/><path d="M7.5 6.2L11 2.5L14.5 6.2"/>';
      break;
    case 'right_tight':
      inner = '<path d="M7.5 14V8Q7.5 6 9.5 6H16"/><path d="M13.4 3.8L16.5 6L13.4 8.2"/><text x="5.5" y="13.5" font-size="6.5" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" opacity="0.8">1</text>';
      break;
    case 'right_med':
      inner = '<path d="M6 14Q6 5 16 5"/><path d="M13.2 2.6L16.5 5L13.2 7.4"/><text x="6" y="13.5" font-size="6.5" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" opacity="0.8">2</text>';
      break;
    case 'right_wide':
      inner = '<path d="M4 14A13 10.5 0 0 1 17 3.5"/><path d="M14 1.5L17.5 3.5L14.5 6.2"/><text x="6.5" y="13.5" font-size="6.5" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" opacity="0.8">3</text>';
      break;
    case 's_left':
      inner = '<path d="M15.5 14C15.5 9.2 6.5 9.2 6.5 3.2"/><path d="M3.8 5.8L6.5 2.5L9.2 5.8"/>';
      break;
    case 's_right':
      inner = '<path d="M6.5 14C6.5 9.2 15.5 9.2 15.5 3.2"/><path d="M12.8 5.8L15.5 2.5L18.2 5.8"/>';
      break;
    default:
      inner = '<path d="M11 14V3"/><path d="M7.5 6.2L11 2.5L14.5 6.2"/>';
      break;
  }
  return glyph(inner, 22, 16);
}

/**
 * Pure 22x16 side-profile grade ramp SVG glyph for an RCT slope (-2, -1, 0, +1, +2 or id).
 * @param {number|string} slope
 * @returns {string}
 */
export function rctSlopeGlyphSvg(slope) {
  const byName = { steepdown: -2, down: -1, flat: 0, up: 1, steepup: 2 };
  const dz = typeof slope === 'string' && slope in byName ? byName[slope] : Number(slope);
  const base = '<path d="M2 13.5H20" stroke-width="1" stroke-dasharray="2 2" opacity="0.45"/>';
  let inner = '';
  if (dz <= -2) {
    inner = `${base}<path d="M3 3L19 13V13.5H3Z" fill="currentColor" stroke="none" opacity="0.16"/><path d="M3 3L19 13"/><path d="M15.5 13H19V9.5" stroke-width="1.4"/>`;
  } else if (dz === -1) {
    inner = `${base}<path d="M3 6.5L19 12.5V13.5H3Z" fill="currentColor" stroke="none" opacity="0.14"/><path d="M3 6.5L19 12.5"/><path d="M15.8 13.2L19 12.5L17.2 9.8" stroke-width="1.4"/>`;
  } else if (dz === 1) {
    inner = `${base}<path d="M3 12.5L19 6.5V13.5H3Z" fill="currentColor" stroke="none" opacity="0.14"/><path d="M3 12.5L19 6.5"/><path d="M15.8 5.8L19 6.5L17.2 9.2" stroke-width="1.4"/>`;
  } else if (dz >= 2) {
    inner = `${base}<path d="M3 13L19 3V13.5H3Z" fill="currentColor" stroke="none" opacity="0.16"/><path d="M3 13L19 3"/><path d="M15.5 3H19V6.5" stroke-width="1.4"/>`;
  } else {
    inner = `${base}<path d="M3 9H19"/><path d="M15.5 6.5L19 9L15.5 11.5" stroke-width="1.4"/>`;
  }
  return glyph(inner, 22, 16);
}

/** Compact grade text for RCT slope chips. */
export function rctSlopeShortText(dz) {
  const n = Number(dz);
  if (n > 0) return `+${n}`;
  if (n < 0) return `−${Math.abs(n)}`;
  return '0';
}

/**
 * Mini 22x16 schematic SVG for circle/curve junction fit mode ('exact' vs 'smooth').
 * @param {'exact'|'smooth'|string} mode
 * @returns {string}
 */
export function roadFitGlyphSvg(mode) {
  if (mode === 'smooth') {
    return glyph('<path d="M3 13Q8 3 19 3" stroke-dasharray="2 2" opacity="0.45"/><path d="M3 13C7 10 10 7 19 3"/><path d="M12 7.5L18 13.5" stroke-width="1.5"/>', 22, 16);
  }
  return glyph('<path d="M3 13A11 11 0 0 1 14 2"/><path d="M10.5 6.5L19 13" stroke-width="1.5"/><circle cx="10.5" cy="6.5" r="1.7" fill="currentColor" stroke="none"/>', 22, 16);
}

/**
 * Mini 22x16 schematic SVG for circle/curve terrain mode ('follow' wavy hill vs 'level' cut-and-fill terrace).
 * @param {'follow'|'level'|string} mode
 * @returns {string}
 */
export function roadGroundGlyphSvg(mode) {
  if (mode === 'level') {
    return glyph('<path d="M2 12Q7 4 11 8T20 11" stroke-width="1.1" stroke-dasharray="2 2" opacity="0.5"/><path d="M2 8.5H20" stroke-width="2"/><path d="M5 8.5V13.5M17 8.5V13.5" stroke-width="1.2" opacity="0.7"/>', 22, 16);
  }
  return glyph('<path d="M2 12.5Q7 3.5 11 8.5T20 10.5" stroke-width="2"/><path d="M2 14.5H20" stroke-width="1" opacity="0.4"/>', 22, 16);
}

/**
 * Top-down footprint 22x16 SVG glyph for Roundabout & Interchange component chips.
 * @param {string} toolId
 * @returns {string}
 */
export function roadComponentGlyphSvg(toolId) {
  switch (toolId) {
    case 'roundaboutMini':
      return glyph('<path d="M11 2V5.5M11 10.5V14M4 8H8.5M13.5 8H18" stroke-width="1.5"/><circle cx="11" cy="8" r="2.4" fill="currentColor" stroke="none"/>', 22, 16);
    case 'roundabout':
      return glyph('<path d="M11 1.5V4.5M11 11.5V14.5M3 8H7.5M14.5 8H19" stroke-width="1.5"/><circle cx="11" cy="8" r="3.6"/>', 22, 16);
    case 'roundaboutGrand':
      return glyph('<path d="M11 1V3M11 13V15M2 8H6M16 8H20" stroke-width="1.5"/><circle cx="11" cy="8" r="5.2"/><circle cx="11" cy="8" r="2.4" stroke-width="1.1" opacity="0.75"/>', 22, 16);
    case 'roundaboutSpiral':
      return glyph('<path d="M11 1V3.2M11 12.8V15M2 8H6M16 8H20" stroke-width="1.4"/><circle cx="11" cy="8" r="4.8"/><path d="M11 4.8A3.2 3.2 0 0 1 14.2 8A2 2 0 0 1 11 9.8" stroke-width="1.2"/>', 22, 16);
    case 'interchange':
      return glyph('<path d="M2 8H20M11 1.5V14.5" stroke-width="1.7"/><path d="M6 8L11 4L16 8L11 12Z" stroke-width="1.2"/>', 22, 16);
    case 'cloverleaf':
      return glyph('<path d="M2 8H20M11 1.5V14.5" stroke-width="1.6"/><circle cx="7.4" cy="4.8" r="2" stroke-width="1.2"/><circle cx="14.6" cy="4.8" r="2" stroke-width="1.2"/><circle cx="7.4" cy="11.2" r="2" stroke-width="1.2"/><circle cx="14.6" cy="11.2" r="2" stroke-width="1.2"/>', 22, 16);
    case 'trumpet':
      return glyph('<path d="M2 4.5H20M11 4.5V14.5" stroke-width="1.6"/><circle cx="14.2" cy="9.2" r="2.6" stroke-width="1.2"/><path d="M6.5 4.5Q11 6.5 11 11.5" stroke-width="1.2"/>', 22, 16);
    default:
      return '';
  }
}
const SHAPE_ICON = {
  L: '<path d="M3 13H11V3H19"/>',
  arc: '<path d="M3 14Q3 3 19 3"/>',
  diag: '<path d="M3 13L19 3"/>',
  curve: '<path d="M3 13Q3 3 19 3"/><circle cx="11" cy="5.5" r="1.4" fill="currentColor" stroke="none"/>',
  circle: '<circle cx="11" cy="8" r="5.5"/>',
  grid: '<rect x="3" y="2" width="16" height="12" rx="1"/><path d="M8.3 2V14M13.7 2V14M3 8H19"/>',
};
const LEVEL_ICON = {
  normal: '<path d="M2 11H20"/><path d="M4 14.5H7M9 14.5H13M15 14.5H18" stroke-width="1"/>',
  tunnel: '<path d="M2 4H20"/><path d="M3 15A8 8 0 0 1 19 15"/>',
  bridge: '<path d="M2 5H20"/><path d="M6 5V15M16 5V15"/><path d="M2 16.5H20" stroke-width="1"/>',
};
/** Mode colours match the build ghost: blue build, amber upgrade, green lanes, red bulldoze. */
const MODE_ICON = {
  build: '<path d="M11 3V19M3 11H19"/>',
  upgrade: '<path d="M11 17V5M5 10L11 4L17 10"/>',
  lanes: '<path d="M3 3V19M8.5 3V19" /><path d="M16 7V17M11 12H21"/>',
  bulldoze: '<path d="M4 5H18M8 5V3H14V5M6 5L7 17H15L16 5"/>',
};
const GROUP_ICON = {
  roundabouts: '<circle cx="11" cy="8" r="5.5"/><circle cx="11" cy="8" r="1.6"/>',
  interchanges: '<path d="M2 12H20M11 2V14"/><path d="M5 4Q8 8 5 12"/>',
  junctions: '<path d="M11 3V19M11 11L3 4M11 11L19 4"/>',
  stops: '<rect x="5" y="3" width="12" height="10" rx="2"/><path d="M7 16V13M15 16V13"/>',
};
/** Bridge family silhouettes (viewBox 48x18), keyed by the id prefix of config/transport/bridges.js BRIDGE_TYPES. */
const BRIDGE_SILHOUETTE = {
  wooden: '<path d="M2 8H46" stroke-width="2.2"/><path d="M9 8V16M24 8V16M39 8V16" stroke-width="1.4"/>',
  concrete: '<rect x="2" y="5" width="44" height="6" fill="currentColor" stroke="none"/><path d="M7 11V17M41 11V17" stroke-width="2.4"/>',
  girder: '<path d="M2 4H46M2 14H46" stroke-width="1.6"/><path d="M2 14L8 4L14 14L20 4L26 14L32 4L38 14L44 4" stroke-width="1.1"/><path d="M2 14V17M46 14V17" stroke-width="1.4"/>',
  suspension: '<path d="M2 17H46"/><path d="M12 1V17M36 1V17" stroke-width="1.6"/><path d="M0 4Q24 22 48 4" stroke-width="1.1"/><path d="M18 11V17M24 13V17M30 11V17" stroke-width="0.9"/>',
  cantilever: '<path d="M2 9H46"/><path d="M12 2V17M36 2V17" stroke-width="1.6"/><path d="M12 6L23 9M36 6L25 9" stroke-width="1.6"/>',
  tubular: '<path d="M2 16Q24 -4 46 16" stroke-width="3.4"/><path d="M2 16H46" stroke-width="1.2"/>',
  auto: '<path d="M27 2L12 10H22L18 16L34 8H25Z" fill="currentColor" stroke="none"/>',
};
/** Family of a bridge type: first word of its id (wooden, concrete, girder, suspension, cantilever, tubular). */
export function bridgeFamily(id) {
  if (id === 'auto') return 'auto';
  const f = String(id || '').split('_')[0];
  return BRIDGE_SILHOUETTE[f] ? f : 'girder';
}
/** Span text for a bridge choice: "2–any tiles" (Infinity -> any); heads included (bridges.js bridgeSpanLimits). */
export function bridgeSpanText(c) {
  return `${c.minLen}–${c.maxLen === Infinity ? 'any' : c.maxLen} tiles`;
}
const silhouetteSvg = (family) => `<svg class="rb-silh" viewBox="0 0 48 18" width="48" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${BRIDGE_SILHOUETTE[family] || BRIDGE_SILHOUETTE.girder}</svg>`;

/**
 * Cross-section icon: lane rects proportional to the road type's width (6 px per lane), a centre median for
 * two-way types, sidewalks for town types, optional lane arrows for one-way types. Pure SVG string.
 * @param {typeof ROAD_TYPES[number]} t
 * @param {{scale?:number, arrows?:boolean}} [o] scale multiplies the drawn size; arrows draws flow chevrons on one-way lanes
 * @returns {string}
 */
export function roadIconSvg(t, { scale = 1, arrows = false, surface = '' } = {}) {
  if (surface === 'dirt') { // earth trail: worn brown path, no lane paint / sidewalks
    const w = t.lanes * 6 + 2;
    const f = (n) => Math.round(n * 10) / 10;
    return '<svg class="rb-icon rb-icon-dirt" width="' + (w * scale) + '" height="' + (14 * scale) + '" viewBox="0 0 ' + w + ' 14" aria-hidden="true"><path d="M1 3.5C' + f(w * 0.25) + ' 1.5 ' + f(w * 0.5) + ' 4 ' + (w - 1) + ' 2.5V11C' + f(w * 0.7) + ' 12.5 ' + f(w * 0.4) + ' 10 1 12Z" fill="#8a6a43"/><path d="M1 5.5C' + f(w * 0.3) + ' 4 ' + f(w * 0.55) + ' 6 ' + (w - 1) + ' 5V9C' + f(w * 0.6) + ' 10 ' + f(w * 0.35) + ' 8.5 1 9.5Z" fill="#a98657"/><circle cx="' + f(w * 0.3) + '" cy="7.4" r="0.6" fill="#6b5a45"/><circle cx="' + f(w * 0.7) + '" cy="6.6" r="0.5" fill="#6b5a45"/></svg>';
  }
  const LANE = 6;
  const side = t.sidewalk ? 3 : 0;
  const roadW = t.lanes * LANE;
  const w = roadW + side * 2 + 2;
  const x0 = (w - roadW) / 2;
  const parts = [];
  if (side) {
    parts.push(`<rect x="1" y="3" width="${side}" height="8" fill="#94a3b8"/>`);
    parts.push(`<rect x="${w - 1 - side}" y="3" width="${side}" height="8" fill="#94a3b8"/>`);
  }
  parts.push(`<rect x="${x0}" y="2" width="${roadW}" height="10" rx="1" fill="#334155"/>`);
  for (let i = 1; i < t.lanes; i++) {
    const x = x0 + i * LANE;
    const mid = t.lanes % 2 === 0 && i === t.lanes / 2;
    if (mid && t.median === 'paint') parts.push(`<rect x="${x - 0.5}" y="2" width="1" height="10" fill="#facc15"/>`);
    else if (mid && t.median === 'planted') parts.push(`<rect x="${x - 1.5}" y="2" width="3" height="10" fill="#22c55e"/>`);
    else if (mid && t.median === 'barrier') parts.push(`<rect x="${x - 1}" y="2" width="2" height="10" fill="#cbd5e1"/>`);
    else if (!(mid && t.median !== 'none')) parts.push(`<rect x="${x - 0.25}" y="4" width="0.5" height="6" fill="#e2e8f0" opacity="0.7"/>`);
  }
  if (arrows && t.lanesBack === 0) {
    for (let i = 0; i < t.lanes; i++) {
      const cx = x0 + (i + 0.5) * LANE;
      parts.push(`<path d="M${cx - 1.6} 5.2L${cx + 1.6} 7L${cx - 1.6} 8.8" fill="none" stroke="#facc15" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
  }
  return `<svg class="rb-icon" width="${w * scale}" height="${14 * scale}" viewBox="0 0 ${w} 14" aria-hidden="true">${parts.join('')}</svg>`;
}

/** Lane text: "2 lanes" or "2 lanes one-way". */
export function laneLabel(t) {
  return `${t.lanes} lanes${t.lanesBack === 0 ? ' one-way' : ''}`;
}

/** Lane tools (Lanes mode): ui/tools/index.js ids. */
const LANE_TOOLS = ['addLane', 'removeLane'];
const LANE_CHIPS = [['addLane', '+1 lane', 'Widen: +1 lane on each road tile (max 6)'], ['removeLane', '−1 lane', 'Narrow: −1 lane on each road tile (min 1)']];

/** " Undo (Ctrl+Z or !) reverts the whole drag." from the current undo keys (ui/prefs/hotkeys.js undoKeysLabel). */
function undoKeyText() {
  const k = undoKeysLabel(effectiveKeys(currentOverrides()));
  return k ? ` Undo (${k}) reverts the whole drag.` : '';
}

/** Piece orientation labels (setOption('axis', ...)). */
/** Circle / Curve: what happens to the drawn shape when another road joins it later (lineDrag option 'fit'). */
const FIT_CHIPS = [
  ['exact', 'Keep exact shape', 'The circle / curve stays exactly as drawn; a road that joins it meets it at a junction without bending it'],
  ['smooth', 'Smooth to fit', 'The road is re-fitted to its junctions (looser shape, follows the tiles)'],
];
/** Circle / Curve: follow the terrain or level the ground under the road first (lineDrag option 'ground'). */
const GROUND_CHIPS = [
  ['follow', 'Follow terrain', 'The road lies on the ground as it is: on hills the circle / curve bends up and down with the slopes'],
  ['level', 'Level ground', 'Level the ground under the road to one height first (costs terraforming; the shape stays exactly round). Not possible next to water or under buildings'],
];
const AXIS_CHIPS = [['auto', 'Auto', 'Auto: from where you click inside the tile'], ['x', 'X ↗', 'Straight piece along X (north-east)'], ['y', 'Y ↖', 'Straight piece along Y (north-west)']];
/** Trumpet stem compass cells (grid-area names in css/roadBuilder.css). */
const COMPASS = [['N', 'n'], ['W', 'w'], ['E', 'e'], ['S', 's']];

/**
 * @param {import('../../core/app.js').App} app
 * @returns {any} the FloatingWindow
 */
export function openRoadBuilder(app) {
  return app.wm.open('roadBuilder', {
    onClose() { if (app.renderer?.overlay) app.renderer.overlay.preview = null; },
    title: 'Road Builder',
    width: 348,
    build(body) {
      const roadActive = () => app.tool?.id === 'road';
      /** Road tool options: the active tool, else the registered road tool (so the panel shows state while another tool is active). */
      const roadTool = () => app.tools?.road ?? app.road ?? null;
      const roadOpts = () => {
        const t = roadActive() ? app.tool : roadTool();
        return t && typeof t.getOptions === 'function' ? t.getOptions() : {};
      };
      /** Select a road option: switch to the road tool first (opens this window), then set the option. */
      const pick = (key, value) => {
        if (!roadActive()) app.setTool('road');
        app.tool?.setOption?.(key, value);
      };

      /** Chip row: buttons with a glyph and a label; `data` names the data-* attribute the test/e2e hooks use. */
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

      // 1 Road type: cards with the enlarged cross-section (lane arrows on one-way types)
      const roadTechReq = (rid) => getProgressionRequirement(app.game?.state, `road_${rid}`) || getProgressionRequirement(app.game?.state, rid);
      const cardBtns = new Map();
      const cardMeta = new Map();
      // earth trail artwork while the surface is dirt (Dirt Trail era / tier); asphalt thumbnails otherwise
      const cardSurface = () => {
        const st = app.game?.state;
        const o = roadOpts();
        const sf = ['dirt', 'gravel', 'cobble', 'asphalt'].includes(o.roadSurface) ? o.roadSurface : (defaultRoadSurfaceFor(st) || '');
        return sf === 'dirt' ? 'dirt' : '';
      };
      const cardGrid = el('div.rb-cards');
      for (const t of ROAD_TYPES) {
        const costEl = el('span.build-card-desc', { text: `+${money(t.costPerTile)}/tile` });
        const b = el('button.build-card.rb-card', {
          type: 'button', title: `${t.desc} · ${t.speed} km/h · +${money(t.costPerTile)}/tile`,
          dataset: { roadType: t.id },
          onclick: () => {
            const state = app.game?.state;
            if (state && isProgressionGated(state) && !isRoadTypeUnlocked(state, t.id)) return;
            pick('roadType', t.id);
          },
        },
          el('span.build-card-title', { text: t.name }),
          el('span.rb-icon-wrap', { html: roadIconSvg(t, { scale: 2.4, arrows: true, surface: cardSurface() }) }),
          el('span.build-card-desc', { text: `${laneLabel(t)} · ${t.speed} km/h` }),
          costEl,
        );
        cardBtns.set(t.id, b);
        cardMeta.set(t.id, { t, costEl });
        cardGrid.append(b);
      }

      // Single-carriageway Road Surface Tier selector & readout (Workforce / 10k-Year History modes)
      let selectedSurfaceTier = '';
      const surfaceTierChips = chipRow(
        WORKFORCE_ROAD_TIERS.map((tier) => [tier.id, tier.shortLabel, '', `${tier.name} · ${tier.lanes} lanes · ${tier.speed} km/h · ${tier.buildDays}d build`]),
        'roadSurfaceTier',
        (tierId) => {
          selectedSurfaceTier = tierId;
          pick('roadSurface', tierId);
        },
        'rb-axis',
      );
      const surfaceTierReadout = el('div.rb-hint.rb-surface-readout', {
        text: WORKFORCE_ROAD_TIERS.map((tier) => tier.shortLabel).join(' → '),
      });
      const surfaceTierBox = el(
        'div.rb-sub.rb-surface-tiers',
        { dataset: { roadSurfaceTiers: '1' } },
        el('div.rb-sub-label', { text: 'Road Surface Tier (Single-Carriageway 2-Lane)' }),
        surfaceTierChips.row,
        surfaceTierReadout,
      );

      // 2 Draw: shape chips
      const shapes = chipRow(ROAD_SHAPES.map((s) => [s, SHAPE_NAMES[s] || SHAPE_LABEL[s] || s, SHAPE_ICON[s] || SHAPE_ICON.L, SHAPE_TIPS[s] || '']), 'shape', (s) => pick('shape', s));
      const gridSpacingChips = chipRow(GRID_SPACING_CHIPS.map(([n, label, tip]) => [String(n), label, '', tip]), 'gridSpacing', (n) => pick('gridSpacing', Number(n)), 'rb-axis');
      const gridBox = el('div.rb-sub.rb-grid', {}, el('div.rb-sub-label', { text: 'Block spacing ([ / ])' }), gridSpacingChips.row);

      const fitChips = chipRow(FIT_CHIPS.map(([id, label, tip]) => [id, label, roadFitGlyphSvg(id), tip]), 'fit', (f) => pick('fit', f), 'rb-axis');
      const fitBox = el('div.rb-sub.rb-fit', {}, el('div.rb-sub-label', { text: 'When roads join the circle / curve' }), fitChips.row);
      const groundChips = chipRow(GROUND_CHIPS.map(([id, label, tip]) => [id, label, roadGroundGlyphSvg(id), tip]), 'ground', (g) => pick('ground', g), 'rb-axis');
      const groundBox = el('div.rb-sub.rb-ground', {}, el('div.rb-sub-label', { text: 'Ground under the circle / curve' }), groundChips.row);
      // Unified RCT piece-by-piece controls (shown inside Step 2 whenever Curve is selected)
      const rctPieceChips = chipRow(RCT_PIECES.map((p) => [p.id, '', rctCurveGlyphSvg(p.id), p.label]), 'rctPiece', (id) => pick('rctPiece', id), 'rb-axis');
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

      // 3 Level: ground / tunnel / bridge, then bridge type cards while Bridge is chosen
      const levels = chipRow(LEVELS.map(([m, label]) => [m, label, LEVEL_ICON[m], m === 'bridge' ? 'Bridge: straight span between two equal-height hills or across water' : m === 'tunnel' ? 'Tunnel: straight underground section' : 'Ground: surface road']), 'level', (m) => pick('level', m));
      const bridgeHint = el('div.rb-hint', { text: 'Drag straight between two equal-height hills or across water.' });
      const bridgeList = el('div.rb-blist');
      const bridgeBox = el('div.rb-bridge', {}, bridgeHint, bridgeList);
      let bridgeKey = '';
      const bridgeBtns = new Map();
      /** Bridge type cards (index = setOption('bridgeSel', i); 0 = Auto). Rebuilt only when the list changes (year). */
      const renderBridges = (choices) => {
        const key = choices.map((c) => c.id).join(',');
        if (key === bridgeKey) return;
        bridgeKey = key;
        bridgeBtns.clear();
        bridgeList.textContent = '';
        choices.forEach((c, i) => {
          const auto = c.id === 'auto';
          const b = el('button.rb-bcard', {
            type: 'button', dataset: { bridgeIndex: i }, title: auto ? 'Fastest bridge type that fits the span' : `${c.name}: ${c.speed} km/h, span ${bridgeSpanText(c)}, cost x${c.costMult.toFixed(1)}`,
            onclick: () => pick('bridgeSel', i),
          },
            el('span.rb-bsilh', { html: silhouetteSvg(bridgeFamily(c.id)) }),
            el('span.rb-btext', {},
              el('span.rb-bname', { text: c.name }),
              el('span.rb-bmeta', { text: auto ? 'Fastest type that fits the span' : `${c.speed} km/h · span ${bridgeSpanText(c)} · cost x${c.costMult.toFixed(1)}` })),
          );
          bridgeBtns.set(i, b);
          bridgeList.append(b);
        });
      };

      // 4 Direction: one-way travel (V), piece orientation (R) and the trumpet stem compass
      const dirFwd = el('button.rb-dirbtn', { type: 'button', text: 'Along drag →', title: 'One-way roads run in the drag direction (V flips)', dataset: { dir: 'forward' }, onclick: () => pick('dir', 'forward') });
      const dirRev = el('button.rb-dirbtn', { type: 'button', text: '← Reverse', title: 'One-way roads run against the drag direction (V flips)', dataset: { dir: 'reverse' }, onclick: () => pick('dir', 'reverse') });
      const dirMap = new Map([['forward', dirFwd], ['reverse', dirRev]]);
      const oneWayBox = el('div.rb-sub', {}, el('div.rb-sub-label', { text: 'One-way travel (V)' }), el('div.rb-dirs', {}, dirRev, dirFwd));
      const axisChips = chipRow(AXIS_CHIPS.map(([id, label, tip]) => [id, label, '', tip]), 'axis', (a) => pick('axis', a), 'rb-axis');
      const axisBox = el('div.rb-sub', {}, el('div.rb-sub-label', { text: 'Single piece (R)' }), axisChips.row);
      const compassBtns = new Map();
      const compass = el('div.rb-compass');
      for (const [d, area] of COMPASS) {
        const b = el('button.rb-cbtn', {
          type: 'button', text: d, title: `Trumpet stem points ${d}`, dataset: { dir: d },
          style: { gridArea: area },
          onclick: () => { if (app.tool?.id === 'trumpet') app.tool.setOption?.('dir', d); },
        });
        compassBtns.set(d, b);
        compass.append(b);
      }
      const trumpetBox = el('div.rb-sub', {}, el('div.rb-sub-label', { text: 'Trumpet stem (R rotates)' }), compass);

      // Mode: segmented Build / Upgrade / Bulldoze (switches to the demolish tool)
      const modeBtns = new Map();
      const modes = [
        ['build', 'Build', 'Build: new road (drag or click)', () => pick('upgrade', false)],
        ['upgrade', 'Upgrade', 'Upgrade: drag over an existing road to convert it to the selected type (G)', () => pick('upgrade', true)],
        ['lanes', 'Lanes', 'Lanes: click a road tile or drag along a road to add or remove one lane (1 to 6 lanes)', () => { if (!LANE_TOOLS.includes(app.tool?.id)) app.setTool('addLane'); }],
        ['bulldoze', 'Bulldoze', 'Bulldoze: drag over roads and buildings to remove them', () => { if (app.tool?.id !== 'demolish') app.setTool('demolish'); }],
      ];
      const modeBar = el('div.rb-seg');
      for (const [id, text, title, fn] of modes) {
        const b = el('button.rb-seg-btn', { type: 'button', text, title, dataset: { mode: id }, class: `rb-seg-${id}`, onclick: fn }, el('span.rb-ico-wrap', { html: glyph(MODE_ICON[id], 22, 16) }));
        modeBtns.set(id, b);
        modeBar.append(b);
      }

      // Lanes mode: +1 / -1 lane tools (ui/tools/transport/trafficInfra.js lane drag); shown while a lane tool is active
      const laneBtns = new Map();
      const laneRow = el('div.rb-dirs');
      for (const [id, text, tip] of LANE_CHIPS) {
        const b = el('button.rb-dirbtn.rb-lanebtn', { type: 'button', text, title: tip, dataset: { lane: id }, onclick: () => { if (app.tool?.id !== id) app.setTool(id); } });
        laneBtns.set(id, b);
        laneRow.append(b);
      }
      const laneBox = el('div.rb-sub.rb-lanes', {}, laneRow, el('div.rb-hint', { text: `Click a road tile, or drag along a road: every road tile on the line changes by one lane.${undoKeyText()}` }));

      // Components: icon group headers, chips switch to the existing tool
      const compBtns = new Map();
      const compBox = el('div.rb-comps');
      for (const g of ROAD_COMPONENT_GROUPS) {
        const items = g.tools.filter(([id]) => featureItemShown(id));
        if (!items.length) continue;
        const row = el('div.rb-grp', {}, el('div.rb-grp-head', {}, el('span.rb-ico-wrap', { html: glyph(GROUP_ICON[g.id] || '', 22, 16) }), el('span', { text: g.label })));
        const chips = el('div.rb-chips');
        for (const [id, text] of items) {
          const compGlyph = roadComponentGlyphSvg(id);
          const b = el('button.rb-chip.rb-comp', {
            type: 'button', text, title: text, dataset: { tool: id },
            onclick: () => { if (app.tool?.id !== id) app.setTool(id); },
          }, compGlyph ? el('span.rb-ico-wrap', { html: compGlyph }) : null);
          compBtns.set(id, b);
          chips.append(b);
        }
        row.append(chips);
        compBox.append(row);
      }

      // Steps (collapsible <details>); the road-only steps are dimmed while another tool is active
      const section = (num, title, children, open = true) => el('details.rb-sec', { open },
        el('summary.rb-sec-head', {}, el('span.rb-step', { text: num }), el('span.rb-sec-title', { text: title })),
        el('div.rb-sec-body', {}, ...children));
      const levelSec = section('3', 'Level', [levels.row, bridgeBox]);
      const dirSec = section('4', 'Direction', [oneWayBox, axisBox, trumpetBox]);
      const roadSteps = [
        section('1', 'Road type', [cardGrid, surfaceTierBox, el('div.rb-hint', { text: 'Tab / Shift+Tab (or H) cycles types' })]),
        section('2', 'Draw', [shapes.row, gridBox, rctBox, fitBox, groundBox]),
        levelSec,
        dirSec,
      ];
      const dimmable = [cardGrid, surfaceTierBox, shapes.row, gridBox, rctBox, fitBox, groundBox, levels.row, bridgeBox, oneWayBox, axisBox];
      const info = el('span.rb-info-text', { text: 'Hover the map to preview' });
      const infoBar = el('div.rb-info', {}, el('span.rb-info-dot'), info);
      const keys = el('div.rb-keys', { text: 'Tab type · C shape · U level · K bridge · G upgrade · V one-way · R piece / stem · X tram · Esc stop' });

      // steps scroll inside their own region; the live info strip and key line stay pinned at the bottom
      body.append(
        el('div.rb-scroll', {},
          el('div.rb-mode', {}, el('div.rb-sec-label', { text: 'Mode' }), modeBar, laneBox),
          ...roadSteps,
          section('5', 'Components', [compBox], false),
        ),
        infoBar,
        keys,
      );

      // Sync with the active tool (hotkeys change options without touching the panel)
      const setActive = (map, activeId) => {
        for (const [id, b] of map) b.classList.toggle('active', id === activeId);
      };
      const sync = () => {
        const tool = app.tool;
        const onRoad = roadActive();
        const onTrumpet = tool?.id === 'trumpet';
        const ro = roadOpts();
        const state = app.game?.state;
        const singleCarriageway = isSingleCarriagewayMode(state);
        const techAges = !!(state && isProgressionGated(state));
        const iconSurf = cardSurface();
        for (const [rid, b] of cardBtns) {
          const meta = cardMeta.get(rid);
          if (meta && meta.surf !== iconSurf) { meta.surf = iconSurf; const w = b.querySelector('.rb-icon-wrap'); if (w) w.innerHTML = roadIconSvg(meta.t, { scale: 2.4, arrows: true, surface: iconSurf }); }
          const removedType = !PLAYER_ROAD_TYPE_IDS.includes(rid);
          const multiLaneHidden = removedType || (singleCarriageway && !!meta && (meta.t.lanes > 2 || rid === 'avenue' || rid === 'boulevard' || rid === 'highway'));
          b.classList.toggle('rb-hidden', multiLaneHidden);
          b.hidden = multiLaneHidden;
          const avail = !techAges || isRoadTypeUnlocked(state, rid);
          b.disabled = !avail || multiLaneHidden;
          b.classList.toggle('rb-dim', !avail);
          if (meta) {
            if (avail) {
              meta.costEl.textContent = `+${money(meta.t.costPerTile)}/tile`;
              b.title = `${meta.t.desc} · ${meta.t.speed} km/h · +${money(meta.t.costPerTile)}/tile`;
            } else {
              const req = roadTechReq(rid);
              const reqLabel = req ? `Requires: ${req.name}` : 'Tech locked';
              meta.costEl.textContent = reqLabel;
              b.title = `${meta.t.desc} · ${reqLabel}`;
            }
          }
        }
        surfaceTierBox.classList.toggle('rb-hidden', !singleCarriageway);
        surfaceTierBox.hidden = !singleCarriageway;
        if (singleCarriageway) {
          const activeTier = ro.roadSurface || selectedSurfaceTier || state?.history10k?.roadTier || WORKFORCE_ROAD_TIERS[0].id;
          setActive(surfaceTierChips.map, activeTier);
        }
        setActive(cardBtns, ro.roadType);
        setActive(shapes.map, ro.shape);
        setActive(gridSpacingChips.map, String(ro.gridSpacing || 4));
        const isCurve = ro.shape === 'curve';
        gridBox.classList.toggle('rb-hidden', ro.shape !== 'grid');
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
        setActive(fitChips.map, ro.fit || 'exact');
        fitBox.classList.toggle('rb-hidden', ro.shape !== 'circle' && ro.shape !== 'arc');
        setActive(groundChips.map, ro.ground || 'follow');
        groundBox.classList.toggle('rb-hidden', ro.shape !== 'circle' && ro.shape !== 'arc');
        setActive(levels.map, ro.railMode);
        levels.row.classList.toggle('rb-hidden', isCurve);
        const railMode = ro.railMode;
        bridgeBox.classList.toggle('rb-hidden', railMode !== 'bridge');
        levelSec.classList.toggle('rb-hidden', isCurve && railMode !== 'bridge');
        if (railMode === 'bridge') {
          const choices = Array.isArray(ro.bridgeChoices) ? ro.bridgeChoices : [];
          renderBridges(choices);
          for (const [i, b] of bridgeBtns) b.classList.toggle('active', i === (Number(ro.bridgeSel) || 0) % Math.max(1, choices.length));
        }
        // one-way direction only matters for the one-way type; piece orientation applies to every road type (non-RCT only)
        const rt = ROAD_TYPES.find((t) => t.id === ro.roadType);
        const oneWay = !!rt && rt.lanesBack === 0;
        oneWayBox.classList.toggle('rb-hidden', !oneWay || isCurve);
        setActive(dirMap, ro.dir || 'forward');
        axisBox.classList.toggle('rb-hidden', isCurve);
        setActive(axisChips.map, ro.axis || 'auto');
        trumpetBox.classList.toggle('rb-hidden', !onTrumpet);
        dirSec.classList.toggle('rb-hidden', isCurve && !onTrumpet);
        const td = onTrumpet && typeof tool.getOptions === 'function' ? tool.getOptions().dir : null;
        setActive(compassBtns, td);
        const onLanes = false;
        const lanesModeBtn = modeBtns.get('lanes');
        if (lanesModeBtn) {
          lanesModeBtn.classList.toggle('rb-hidden', true);
          lanesModeBtn.hidden = true;
        }
        const mode = tool?.id === 'demolish' ? 'bulldoze' : onRoad && ro.upgrade ? 'upgrade' : onRoad ? 'build' : null;
        setActive(modeBtns, mode);
        laneBox.classList.toggle('rb-hidden', true);
        laneBox.hidden = true;
        for (const [, lb] of laneBtns) {
          lb.classList.toggle('rb-hidden', true);
          lb.hidden = true;
        }
        setActive(laneBtns, onLanes ? tool.id : null);
        setActive(compBtns, tool?.id ?? null);
        for (const n of dimmable) n.classList.toggle('rb-dim', !onRoad);
        // live info strip: the overlay preview label (build / upgrade / remove / component), red when not possible
        const p = app.renderer?.overlay?.preview;
        if (p && p.label) {
          info.textContent = p.label;
          infoBar.className = `rb-info ${p.ok ? 'ok' : 'bad'}`;
        } else {
          info.textContent = !tool ? 'Pick a tool above, or hover the map to preview' : onRoad ? (ro.upgrade ? 'Upgrade: drag over an existing road' : 'Build: click or drag on the map') : onLanes ? 'Lanes: click or drag along a road' : 'Hover the map to preview';
          infoBar.className = 'rb-info';
        }
      };
      sync();
      return sync;
    },
  });
}
