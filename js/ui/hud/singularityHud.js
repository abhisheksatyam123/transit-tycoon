import { getPaintedBuilding, getPaintedBuildingSrc } from '../../renderer/core/paintedSprites.js';
import { hudIcon } from './hudIcons.js';
import { roadSurfaceForButton } from './roadSurfaceButton.js';
import { ERA_START_YEAR } from '../../config/progression/eraTable.js';
import { CIV_BUILDINGS, CIV_UNIT_TYPES, CIV_UNIT_BY_ID, GENERAL_AURA_RADIUS, GENERAL_DAMAGE_DEALT_MULT, GENERAL_DAMAGE_TAKEN_MULT, SHAMAN_HEALING_PULSE, getUnitDamageType } from '../../config/civ/civUnits.js';
import { BASE_TPS } from '../core/loop.js';
import { getTreeGrove } from '../../simulation/civ/economy/civTrees.js';
import { groupOrderCounts, groupOrderBlockReason, applicableUnitIds } from '../tools/transport/groupOrders.js';
// Unified era-themed Singularity HUD shell. Pure DOM; consumes a plain snapshot.
// Earliest plausible calendar year per era index; the displayed year never precedes it.
export { ERA_START_YEAR };
export function formatEraYear(year, eraIndex) {
  const start = ERA_START_YEAR[eraIndex];
  const y = Math.trunc(Number.isFinite(start) ? Math.max(year, start) : year);
  return Math.abs(y) + (y < 0 ? ' BCE' : ' CE');
}


const THEMES = ['wood', 'stone', 'iron', 'brass', 'maritime', 'steel', 'glass'];
const SVG_NS = 'http://www.w3.org/2000/svg';

// Sculpted 200:110 isometric diamond minimap bezel palettes for all 6 era HUD skins.
const BEZEL_SKINS = {
  wood:  { nw: '#9e7444', ne: '#7b562e', sw: '#5c3d1e', se: '#3b2410', ink: '#1e1209', hi: '#e6c286', stud: '#e0b050', studLo: '#6a4618', spandrel: '#4b331b' },
  stone: { nw: '#908a7c', ne: '#726d61', sw: '#555148', se: '#38352f', ink: '#1a1815', hi: '#dfd6be', stud: '#e8c45e', studLo: '#745a1e', spandrel: '#46433c' },
  iron:  { nw: '#737c88', ne: '#565f69', sw: '#3b424a', se: '#242930', ink: '#121519', hi: '#cfd6df', stud: '#c8d0d8', studLo: '#3e454e', spandrel: '#2b3038' },
  brass: { nw: '#ddb04d', ne: '#b4832c', sw: '#885d1a', se: '#55380d', ink: '#1e1307', hi: '#f7de96', stud: '#f3cb62', studLo: '#6c4712', spandrel: '#3c2a13' },
  maritime: { nw: '#c89a4b', ne: '#9c7332', sw: '#2d4558', se: '#1f2f3d', ink: '#0f1a24', hi: '#ede2c6', stud: '#e8c36f', studLo: '#6a4d1c', spandrel: '#1a2833' },
  steel: { nw: '#7d8e9f', ne: '#5b6978', sw: '#3e4853', se: '#242b33', ink: '#11161c', hi: '#d6e0ea', stud: '#ff9a3c', studLo: '#7e4410', spandrel: '#252d36' },
  glass: { nw: '#1d6c88', ne: '#134e66', sw: '#0c3649', se: '#072030', ink: '#061520', hi: '#67e8f9', stud: '#22d3ee', studLo: '#0e7490', spandrel: '#0a2232' },
};

function minimapBezelMarkup(themeName) {
  const c = BEZEL_SKINS[themeName] || BEZEL_SKINS.wood;
  const isGlass = themeName === 'glass';
  const railCol = isGlass ? '#22d3ee' : c.ink;
  const railW = isGlass ? '1.35' : '1.4';
  const innerHi = isGlass ? '#67e8f9' : c.hi;

  // Arm mid-rivets/ornaments along the 4 diagonal bevel arms (midpoint between outer and inner lips)
  const armPts = [
    // NW arm: (110,6.2) -> (11.2,60.5)
    [82, 21.5], [60.6, 33.4], [39.2, 45.2],
    // NE arm: (110,6.2) -> (208.8,60.5)
    [138, 21.5], [159.4, 33.4], [180.8, 45.2],
    // SE arm: (208.8,60.5) -> (110,114.8)
    [180.8, 75.8], [159.4, 87.6], [138, 99.5],
    // SW arm: (11.2,60.5) -> (110,114.8)
    [39.2, 75.8], [60.6, 87.6], [82, 99.5],
  ];

  let ornaments = '';
  if (themeName === 'wood') {
    // Carved wood chamfer notches + warm wooden peg studs
    for (let i = 0; i < armPts.length; i++) {
      if (i % 3 !== 1) continue;
      const [px, py] = armPts[i];
      ornaments += '<circle cx="' + px + '" cy="' + py + '" r="2.2" fill="' + c.studLo + '" stroke="' + c.ink + '" stroke-width=".8"/>'
        + '<circle cx="' + (px - 0.5) + '" cy="' + (py - 0.5) + '" r="1.0" fill="' + c.stud + '"/>';
    }
  } else if (themeName === 'stone') {
    // Chiseled ashlar mortar ticks across the bevel faces
    ornaments += '<path d="M77 18.5 L83 25 M44 37 L50 43.5 M143 18.5 L137 25 M176 37 L170 43.5'
      + ' M77 102.5 L83 96 M44 84 L50 77.5 M143 102.5 L137 96 M176 84 L170 77.5"'
      + ' stroke="' + c.ink + '" stroke-width="1.1" stroke-opacity=".65"/>'
      + '<path d="M78 18 L84 24.5 M142 18 L136 24.5" stroke="' + c.hi + '" stroke-width=".6" stroke-opacity=".45"/>';
  } else if (themeName === 'iron' || themeName === 'brass' || themeName === 'maritime') {
    // Hammered iron / polished brass rivets along each bevel arm
    for (let i = 0; i < armPts.length; i++) {
      const [px, py] = armPts[i];
      ornaments += '<circle cx="' + px + '" cy="' + py + '" r="1.85" fill="' + c.studLo + '" stroke="' + c.ink + '" stroke-width=".75"/>'
        + '<circle cx="' + (px - 0.45) + '" cy="' + (py - 0.45) + '" r="0.85" fill="' + c.hi + '"/>';
    }
  } else if (themeName === 'steel') {
    // Machined flange notches + recessed hex bolts at arm midpoints
    for (let i = 0; i < armPts.length; i++) {
      if (i % 3 !== 1) continue;
      const [px, py] = armPts[i];
      ornaments += '<polygon points="' + px + ',' + (py - 2.4) + ' ' + (px + 2.2) + ',' + (py - 1.1) + ' ' + (px + 2.2) + ',' + (py + 1.1)
        + ' ' + px + ',' + (py + 2.4) + ' ' + (px - 2.2) + ',' + (py + 1.1) + ' ' + (px - 2.2) + ',' + (py - 1.1) + '"'
        + ' fill="' + c.nw + '" stroke="' + c.ink + '" stroke-width=".8"/>'
        + '<circle cx="' + px + '" cy="' + py + '" r=".75" fill="' + c.stud + '"/>';
    }
  } else if (isGlass) {
    // Luminous holographic tick marks & glowing reticle rails
    ornaments += '<path d="M72 27 L82 21.5 M148 27 L138 21.5 M72 94 L82 99.5 M148 94 L138 99.5"'
      + ' stroke="#22d3ee" stroke-width="1.2" stroke-linecap="round" opacity=".85"/>'
      + '<polygon points="110,6.2 208.8,60.5 110,114.8 11.2,60.5" fill="none" stroke="#67e8f9" stroke-width=".6" stroke-dasharray="6 4" opacity=".55"/>';
  }

  // 4 cardinal corner clasps / medallions (N, E, S, W)
  const corners = [
    [110, 6.2],   // N
    [208.8, 60.5],// E
    [110, 114.8], // S
    [11.2, 60.5], // W
  ];
  let clasps = '';
  for (let i = 0; i < 4; i++) {
    const [cx, cy] = corners[i];
    if (isGlass) {
      clasps += '<polygon points="' + cx + ',' + (cy - 4.4) + ' ' + (cx + 5.2) + ',' + cy + ' ' + cx + ',' + (cy + 4.4) + ' ' + (cx - 5.2) + ',' + cy + '"'
        + ' fill="#082436" stroke="#22d3ee" stroke-width="1.2"/>'
        + '<circle cx="' + cx + '" cy="' + cy + '" r="1.6" fill="#67e8f9"/>';
    } else if (themeName === 'steel') {
      clasps += '<polygon points="' + cx + ',' + (cy - 4.2) + ' ' + (cx + 5.0) + ',' + cy + ' ' + cx + ',' + (cy + 4.2) + ' ' + (cx - 5.0) + ',' + cy + '"'
        + ' fill="' + c.sw + '" stroke="' + c.ink + '" stroke-width="1.1"/>'
        + '<circle cx="' + cx + '" cy="' + cy + '" r="1.7" fill="' + c.stud + '" stroke="' + c.ink + '" stroke-width=".6"/>';
    } else {
      clasps += '<polygon points="' + cx + ',' + (cy - 4.5) + ' ' + (cx + 5.6) + ',' + cy + ' ' + cx + ',' + (cy + 4.5) + ' ' + (cx - 5.6) + ',' + cy + '"'
        + ' fill="' + c.studLo + '" stroke="' + c.ink + '" stroke-width="1.15"/>'
        + '<polygon points="' + cx + ',' + (cy - 2.6) + ' ' + (cx + 3.2) + ',' + cy + ' ' + cx + ',' + (cy + 2.6) + ' ' + (cx - 3.2) + ',' + cy + '"'
        + ' fill="' + c.stud + '"/>'
        + '<circle cx="' + (cx - 0.7) + '" cy="' + (cy - 0.6) + '" r=".75" fill="' + c.hi + '"/>';
    }
  }

  // Subtle decorative corner spandrel brackets inside the 220x121 box
  const spandrel = '<g opacity="' + (isGlass ? '.72' : '.52') + '" fill="none" stroke="' + (isGlass ? '#22d3ee' : c.hi) + '" stroke-width=".9">'
    + '<path d="M5 17 V5 H19 M215 17 V5 H201 M5 104 V116 H19 M215 104 V116 H201"/>'
    + '</g>';

  return spandrel
    // Outer drop shadow behind diamond bezel
    + '<polygon points="110,3.8 216.2,61.6 110,119.5 3.8,61.6" fill="none" stroke="#000" stroke-width="3.2" opacity=".48"/>'
    // 4 sculpted directional bevel facets (NW sunlit -> NE mid -> SW mid-shade -> SE deep shade)
    + '<polygon points="110,2.5 4.5,60.5 17.8,60.5 110,9.8" fill="' + c.nw + '"/>'
    + '<polygon points="110,2.5 215.5,60.5 202.2,60.5 110,9.8" fill="' + c.ne + '"/>'
    + '<polygon points="4.5,60.5 110,118.5 110,111.2 17.8,60.5" fill="' + c.sw + '"/>'
    + '<polygon points="215.5,60.5 110,118.5 110,111.2 202.2,60.5" fill="' + c.se + '"/>'
    // Facet miter crease lines
    + '<path d="M110 2.5 L110 9.8 M215.5 60.5 L202.2 60.5 M110 118.5 L110 111.2 M4.5 60.5 L17.8 60.5" stroke="' + c.ink + '" stroke-width="1" opacity=".75"/>'
    // Crisp NW top-left catch-light ridge & SE inner shadow rim
    + '<polyline points="6.5,60.5 110,3.8 213.5,60.5" fill="none" stroke="' + innerHi + '" stroke-width="1.05" opacity="' + (isGlass ? '.75' : '.48') + '"/>'
    + '<polyline points="19.5,60.5 110,110.2 200.5,60.5" fill="none" stroke="' + innerHi + '" stroke-width=".85" opacity="' + (isGlass ? '.55' : '.28') + '"/>'
    // Outer & inner hand-inked diamond borders
    + '<polygon points="110,2.5 215.5,60.5 110,118.5 4.5,60.5" fill="none" stroke="' + railCol + '" stroke-width="' + railW + '" stroke-linejoin="miter"/>'
    + '<polygon points="110,9.8 202.2,60.5 110,111.2 17.8,60.5" fill="none" stroke="' + (isGlass ? '#22d3ee' : c.ink) + '" stroke-width="1.35" stroke-linejoin="miter"/>'
    + ornaments
    + clasps;
}
// Epoch emblem icon per era index (used where no painted capital art exists).
// Era V maritime uses the existing ship icon; VI industrial uses the gear; VIII uses hyperConduit via ERA8_ICON (utility).
export const EMBLEMS = { 4: 'ship', 5: 'industry', 6: 'compute', 7: 'utility' };
const ACTIONS = [
  ['viewRoute', 'View Route', 'canViewRoute', '🗺'],
  ['modify', 'Modify Orders', 'canModify', '✎'],
  ['refit', 'Refit Cargo', 'canRefit', '📦'],
  ['depot', 'Send to Depot', 'canDepot', '🏠'],
  ['duplicate', 'Clone Vehicle', 'canDuplicate', '⧉'],
  ['sell', 'Sell Vehicle', 'canSell', '💰'],
];

function h(tag, cls, text, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
const setText = (el, v) => { v = v == null ? '' : String(v); if (el.textContent !== v) el.textContent = v; };

export function createSingularityHud({ container, minimapWrap, onCommand, onToggleLens, onOrderAction, onBuildAction, getGame, getRts, onInspectorAction, getTool, onLeaveTool } = {}) {
  const el = h('div', 'shud shud-theme-wood');
  el.id = 'singularity-hud';

  // Top bar
  const top = h('div', 'shud-topbar', null, el); top.id = 'shud-topbar';
  const left = h('div', 'shud-top-left', null, top);
  h('div', 'shud-logo', 'SINGULARITY', left);
  const eraEl = h('div', 'shud-era', '', left);
  const right = h('div', 'shud-top-right', null, top);
  const resBox = h('div', 'shud-pills', null, right);
  function metric(parent, key, label) {
    const cell = h('div', 'shud-pill shud-' + key, null, parent);
    cell.append(hudIcon(key));
    h('span', null, label, cell);
    return h('b', null, '', cell);
  }
  const fleetEl = metric(right, 'fleet', 'Fleet');
  const incomeEl = metric(right, 'income', 'Income');
  const popEl = metric(right, 'population', 'Population');
  const milEl = metric(right, 'military', 'Military');
  const clockEl = h('div', 'shud-clock', '', right);
  function command(parent, id, label, title) {
    const button = h('button', 'shud-command', label, parent);
    button.type = 'button'; button.title = title;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', () => onCommand(id));
    return button;
  }
  const controls = h('div', 'shud-controls', null, top);
  const pause = command(controls, 'pause', 'Ⅱ', 'Pause or resume');
  const speed = command(controls, 'speed', '1×', 'Change speed');
  command(controls, 'menu', '☰', 'Game menu');
  const overview = h('section', 'shud-overview', null, el);
  const info = h('div', 'shud-info', null, overview);
  const capital = h('img', 'shud-capital', null, info);
  capital.alt = '';
  const emblem = h('div', 'shud-emblem', null, info); emblem.hidden = true; emblem.setAttribute('role', 'img');
  const desc = h('div', null, null, info);
  const date = h('div', 'shud-panel-title', '', desc);
  const summary = h('strong', null, '', desc);
  const hint = h('div', 'shud-hint', '', desc);
  const options = h('div', 'shud-options', null, overview);
  const utilIcons = [];
  for (const [id,label,key] of [['home','Capital','housing'],['tech','Research','science'],['goals','Objectives','military'],['build','Buildings','city'],['guide','History','radar'],['tools','Commands','depot']]) {
    const btn = command(options, id, label, label);
    btn.prepend(hudIcon(key));
    utilIcons.push([btn, key]);
  }

  // ---- Contextual object inspector (unit / building / tree grove / resource node) ----
  const inspInfo = h('div', 'shud-info shud-inspect-info', null, overview); inspInfo.hidden = true;
  const inspTitle = h('div', 'shud-panel-title', '', inspInfo);
  const inspName = h('strong', 'shud-inspect-name', '', inspInfo);
  const inspL1 = h('div', 'shud-hint shud-inspect-l1', '', inspInfo);
  const inspL2 = h('div', 'shud-hint shud-inspect-l2', '', inspInfo);
  const inspL3 = h('div', 'shud-hint shud-inspect-l3', '', inspInfo);
  const inspOpts = h('div', 'shud-options shud-inspect-options', null, overview); inspOpts.hidden = true;
  let inspKey = '', inspActs = [];
  inspOpts.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.disabled) runInspectorAction(b.dataset.act);
  });
  const BLD = new Map((CIV_BUILDINGS || []).map((b) => [b.id, b]));
  const UNT = new Map([...(CIV_UNIT_TYPES||[]), ...Object.values(CIV_UNIT_BY_ID||{})].map((u) => [u.id, u]));
  const cap = (v) => String(v || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const RES_NAMES = { food: 'Berry Bush', berry: 'Berry Bush', berries: 'Berry Bush', wood: 'Timber', stone: 'Stone Outcrop', gold: 'Gold Vein', iron: 'Iron Vein', coal: 'Coal Seam', oil: 'Oil Well' };
  const TASKS = { idle: 'Idle', walk: 'Walking', move: 'Walking', build: 'Building', building: 'Building', attack: 'Fighting', gather: 'Gathering' };
  function unitTask(u) {
    const carry = Number(u.carryAmt) > 0 ? cap(u.carryType || 'Resources') : '';
    if (u.action === 'walk' && carry) return 'Hauling ' + carry;
    if (u.action === 'gather' || u.action === 'harvest' || u.action === 'chop') {
      const t = String(u.carryType || u.gatherType || '').toLowerCase();
      return t === 'wood' ? 'Chopping Wood' : t === 'food' ? 'Foraging Berries' : t ? 'Mining ' + cap(t) : 'Gathering';
    }
    return TASKS[u.action] || cap(u.action || 'idle');
  }
  const mine = (o) => o && (o.factionId == null || o.factionId === 1);
  /** Group summary helpers: "3 Villagers, 2 Spearmen" and "Chopping Wood 3 · Idle 2" (never one unit's task). */
  function tally(list, keyOf) {
    const m = new Map();
    for (const x of list) { const k = keyOf(x); m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }
  function groupName(list) {
    const parts = tally(list, (x) => x.typeId).map(([t, n]) => n + ' ' + (UNT.get(t)?.name || cap(t)) + (n === 1 ? '' : 's'));
    return parts.slice(0, 2).join(', ') + (parts.length > 2 ? ' +' + (parts.length - 2) + ' more' : '');
  }
  function groupTasks(list) {
    const parts = tally(list, unitTask).map(([t, n]) => t + ' ' + n);
    return parts.slice(0, 2).join(' · ') + (parts.length > 2 ? ' · +' + (parts.length - 2) : '');
  }
  /** Shared entity detail strings (single source for HUD panels): combat line + support aura/effect line from config. */
  // Compact entity detail lines, shared by unit/building inspector models.
  // Values come straight from config defs (no rounding of reach: 0.95 stays 0.95; Range uses NBSP so label+value never split).
  const fmtStat = (v) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '');
  function unitCombatLine(u, def) {
    const atk = Number(u?.attack ?? def?.attack);
    if (!(atk > 0)) return '';
    const parts = ['Atk ' + fmtStat(atk) + ' ' + cap(getUnitDamageType(def) || 'damage')];
    const arm = Number(u?.armor ?? def?.armor);
    if (Number.isFinite(arm)) parts.push('Armor ' + fmtStat(arm));
    const rng = Number(u?.range ?? def?.range);
    if (Number.isFinite(rng) && rng > 0) parts.push('Range\u00a0' + fmtStat(rng));
    return parts.join(' \u00b7 ');
  }
  function unitAuraLine(u, def) {
    const id = String(u?.typeId ?? def?.id ?? '');
    if (id === 'shaman') {
      const perSec = Math.round((SHAMAN_HEALING_PULSE.healAmountPerInterval * BASE_TPS / SHAMAN_HEALING_PULSE.healIntervalTicks) * 10) / 10;
      return 'Heal: +' + perSec + ' HP/s (r ' + SHAMAN_HEALING_PULSE.healRadius + ')';
    }
    if (id === 'chieftain' || id === 'general') {
      const dealt = Math.round((GENERAL_DAMAGE_DEALT_MULT - 1) * 100);
      const taken = Math.round((1 - GENERAL_DAMAGE_TAKEN_MULT) * 100);
      return GENERAL_AURA_RADIUS + ' tiles \u00b7 +' + dealt + '% attack \u00b7 \u2212' + taken + '% damage taken';
    }
    return '';
  }
  function buildingDetailLine(b, def, done) {
    const parts = [];
    const pop = Number(def?.popCap ?? def?.residents);
    if (pop > 0) parts.push('Housing +' + pop);
    if (done && Number(def?.attack) > 0) parts.push('Atk ' + def.attack + ' \u00b7 Range\u00a0' + (def.attackRange || '\u2014'));
    if (done && Number(def?.sciencePerDay) > 0) parts.push('Science +' + def.sciencePerDay + '/day');
    if (done && Number(def?.computePerDay) > 0) parts.push('Compute +' + def.computePerDay + '/day');
    if (Array.isArray(def?.dropoffResources) && def.dropoffResources.length) {
      parts.push('Drop-off: ' + (def.dropoffResources.includes('all') ? 'all' : def.dropoffResources.join(', ')));
    }
    return parts.join(' \u00b7 ');
  }
  // Short trains summary: first two era-available examples + '+N more' (never full roster).
  function trainsSummary(b, def, trains, done) {
    if (!done || !trains.length) return '';
    const eraIdx = Number(b?.factionId != null ? (getGame?.()?.state?.civFactions || []).find((f) => f.id === b.factionId)?.eraIndex : 0) || 0;
    const avail = trains.filter((t) => { const d = UNT.get(t); return !d || (Number(d.eraMin ?? 0) <= eraIdx && d.battleLabOnly !== true); });
    const list = (avail.length ? avail : trains).map((t) => UNT.get(t)?.name || cap(t));
    const head = list.slice(0, 2).join(', ');
    return 'Trains: ' + head + (list.length > 2 ? ' +' + (list.length - 2) + ' more' : '');
  }
  function inspectorModel() {
    const game = getGame?.(); const state = game?.state; const sel = getRts?.()?.getSelection?.();
    if (!state || !sel) return null;
    const ids = new Set(sel.selectedUnitIds || sel.unitIds || []);
    const units = ids.size && Array.isArray(state.civUnits) ? state.civUnits.filter((u) => u && ids.has(u.id) && u.action !== 'dead') : [];
    if (units.length) {
      const u = units[0], def = UNT.get(u.typeId);
      const nm = def?.name || cap(u.typeId || 'unit');
      const hp = units.reduce((a, x) => a + Math.max(0, Math.round(Number(x.hp ?? x.maxHp ?? def?.hp) || 0)), 0);
      const mx = units.reduce((a, x) => a + (Number(x.maxHp ?? def?.hp) || 0), 0);
      const villagers = units.every((x) => x.typeId === 'villager');
      const carry = Number(u.carryAmt) > 0 ? cap(u.carryType || 'Resources') + ' ' + Math.round(u.carryAmt) + '/' + (Number(u.carryCap ?? u.carryCapacity) || 10) : 'Basket empty';
      const group = units.length > 1;
      const combat = group ? '' : unitCombatLine(u, def);
      const aura = group ? '' : unitAuraLine(u, def);
      return { kind: 'unit', title: group ? 'SELECTED ' + units.length + ' UNITS' : 'SELECTED UNIT', name: group ? groupName(units) : nm,
        l1: mx ? hp + '/' + mx + ' HP' : '', l2: group ? groupTasks(units) : ['Task: ' + unitTask(u), combat].filter(Boolean).join(' · '), l3: !group && villagers ? carry : aura,
        ids: units.map((x) => x.id),
        acts: villagers
          ? [['construct', 'Construct'], ['mud_hut', 'Mud Hut'], ['lumber_camp', 'Lumber Camp'], ['gather', 'Gather Nearest'], ['stop', 'Stop'], ['deselect', 'Deselect']]
          : [['stop', 'Stop'], ['deselect', 'Deselect']] };
    }
    const b = sel.selectedBuildingId != null && Array.isArray(state.civBuildings) ? state.civBuildings.find((x) => x && x.id === sel.selectedBuildingId) : null;
    if (b) {
      const def = BLD.get(b.typeId);
      const maxHp = Number(b.maxHp ?? def?.hp) || 0;
      const done = b.completed !== false;
      const prog = Math.round(Math.max(0, Math.min(1, Number(b.buildProgress) / Math.max(1, Number(def?.buildWork ?? def?.work) || 1))) * 100);
      const q = Array.isArray(b.queue) ? b.queue.length : Array.isArray(b.trainQueue) ? b.trainQueue.length : 0;
      const trains = Array.isArray(def?.trainsUnits) ? def.trainsUnits : [];
      const acts = [];
      if (done && trains.length) {
        const t0 = trains.find((t) => t === 'villager') || trains[0];
        acts.push(['train:' + t0, 'Train ' + (UNT.get(t0)?.name || cap(t0))]);
        if (trains.length > 1 && t0 !== trains[1]) acts.push(['train:' + trains[1], 'Train ' + (UNT.get(trains[1])?.name || cap(trains[1]))]);
        acts.push(['rally', 'Rally']);
      }
      if (b.typeId === 'civic_center' || b.typeId === 'town_center') acts.push(['research', 'Research'], ['construct', 'Buildings'], ['home', 'Select Capital']);
      else { if (!done) acts.push(['help_build', 'Send Builder']); acts.push(['villagers', 'Select Villagers']); acts.push(['construct', 'Construct']); }
      acts.push(['deselect', 'Deselect']);
      return { kind: 'building', title: 'SELECTED BUILDING', name: def?.name || cap(b.typeId), id: b.id,
        l1: maxHp ? Math.round(Number(b.hp ?? maxHp)) + '/' + maxHp + ' HP' : '',
        l2: done ? (buildingDetailLine(b, def, done) || 'Operational') : 'Building ' + prog + '%',
        l3: [q ? 'Training queue: ' + q : '', trainsSummary(b, def, trains, done)].filter(Boolean).join(' · '), bid: b.id, acts: acts.slice(0, 6) };
    }
    const tt = sel.selectedTreeTile;
    const grove = tt ? getTreeGrove(state, tt.tx, tt.ty) : null;
    if (grove) {
      return { kind: 'tree', title: 'SELECTED RESOURCE', name: grove.stage === 0 ? 'Felled Tree Stump' : 'Woodland Grove', tx: grove.tx, ty: grove.ty,
        l1: 'Wood ' + Math.ceil(grove.amount) + ' / ' + grove.maxAmount, l2: countGatherers(state, (u) => u.treeTileX === grove.tx && u.treeTileY === grove.ty) + ' gatherers', l3: '',
        acts: [['send', 'Send Villager'], ['camp:lumber_camp', 'Construct Camp'], ['deselect', 'Deselect']] };
    }
    const node = sel.selectedResourceId != null && Array.isArray(state.civResources) ? state.civResources.find((r) => r && r.id === sel.selectedResourceId && !(Number(r.amount) <= 0)) : null;
    if (node) {
      const key = String(node.type || node.resourceType || 'food');
      const unit = cap(key === 'berry' || key === 'berries' ? 'food' : key);
      const full = Number(node.maxAmount ?? node.max ?? node.capacity);
      return { kind: 'resource', title: 'SELECTED RESOURCE', name: RES_NAMES[key] || cap(key), rid: node.id, tx: node.x, ty: node.y,
        l1: unit + ' ' + Math.ceil(node.amount) + (full > 0 ? ' / ' + full : ''),
        l2: countGatherers(state, (u) => u.targetResourceId === node.id || u.resourceId === node.id || u.gatherTargetId === node.id) + ' gatherers', l3: '',
        acts: [['send', 'Send Villager'], ['camp:storage_pit', 'Construct Camp'], ['deselect', 'Deselect']] };
    }
    return null;
  }
  function countGatherers(state, fn) {
    return (state.civUnits || []).filter((u) => u && u.action !== 'dead' && fn(u)).length;
  }
  function nearestVillager(state, x, y) {
    let best = null, bd = Infinity;
    for (const u of state.civUnits || []) {
      if (!u || u.factionId !== 1 || u.typeId !== 'villager' || u.action === 'dead') continue;
      const d = Math.hypot(u.x - x, u.y - y) + (u.action === 'idle' ? 0 : 1000);
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }
  // ---- Touch-first selection / placement strip (W14c) ----
  const selbar = h('div', 'shud-selbar', null, el);
  const selNote = h('div', 'shud-selnote', null, selbar); // hint line sits above the button row, never displaces it
  const selRow = h('div', 'shud-selrow', null, selbar);
  const btnSelect = h('button', 'shud-selbtn shud-sel-toggle', 'Box select', selRow); btnSelect.type = 'button'; btnSelect.dataset.sel = 'select-mode';
  btnSelect.title = 'Box select: drag one finger (or mouse) over units. Tap again to return to pan.';
  const btnIdle = h('button', 'shud-selbtn shud-sel-idle', 'Idle Villagers', selRow); btnIdle.type = 'button'; btnIdle.dataset.sel = 'idle-villagers';
  const selHint = h('span', 'shud-selhint', '', selNote);
  const selToolBar = h('span', 'shud-seltool', null, selNote); selToolBar.hidden = true;
  const btnToolDone = h('button', 'shud-selbtn shud-sel-tool-done', 'Done', selToolBar); btnToolDone.type = 'button'; btnToolDone.dataset.sel = 'tool-done';
  btnToolDone.title = 'Finish drawing (segments already placed are kept)';
  const btnToolCancel = h('button', 'shud-selbtn shud-sel-tool-cancel', 'Cancel', selToolBar); btnToolCancel.type = 'button'; btnToolCancel.dataset.sel = 'tool-cancel';
  btnToolCancel.title = 'Stop drawing and drop the unfinished start point';
  const btnMove = h('button', 'shud-selbtn shud-sel-move', 'Move', selRow); btnMove.type = 'button'; btnMove.dataset.sel = 'move';
  // Group orders (groupOrders.js): each button only reaches the units it applies to.
  const btnAttack = h('button', 'shud-selbtn shud-sel-attack', 'Attack-move', selRow); btnAttack.type = 'button'; btnAttack.dataset.sel = 'group-attack';
  btnAttack.title = 'Attack-move: soldiers only. Then tap the ground.';
  const btnStop = h('button', 'shud-selbtn shud-sel-stop', 'Stop', selRow); btnStop.type = 'button'; btnStop.dataset.sel = 'group-stop';
  const btnConfirm = h('button', 'shud-selbtn shud-sel-confirm', 'Confirm', selRow); btnConfirm.type = 'button'; btnConfirm.dataset.sel = 'confirm-place';
  const btnCancel = h('button', 'shud-selbtn shud-sel-cancel', 'Cancel', selRow); btnCancel.type = 'button'; btnCancel.dataset.sel = 'cancel-place';
  let hintUntil = 0, hintText = '';
  function setHint(t) { hintText = t || ''; hintUntil = Date.now() + 4000; updateSelbar(); }
  const LEAVES_TOOL = new Set(['select-mode', 'move', 'group-attack', 'group-stop', 'idle-villagers', 'tool-done', 'tool-cancel']);
  function leaveTool() { if (getTool?.()) onLeaveTool?.(); }
  selbar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); const rts = getRts?.(); if (!b || !rts) return;
    const a = b.dataset.sel;
    if (LEAVES_TOOL.has(a)) leaveTool();
    if (a === 'tool-done') { setHint('Drawing finished. Placed segments kept.'); updateSelbar(); return; }
    if (a === 'tool-cancel') { setHint('Drawing cancelled.'); updateSelbar(); return; }
    if (a === 'move') setHint(rts.armMove?.(true) ? '' : 'Select units first.');
    else if (a === 'group-attack' || a === 'group-stop') {
      const st = getGame?.()?.state; const sel = rts.getSelection?.() || {};
      const orderType = a === 'group-attack' ? 'attack' : 'stop';
      const n = applicableUnitIds(st, sel.selectedUnitIds || [], orderType).length;
      const why = groupOrderBlockReason(orderType, n, (sel.selectedUnitIds || []).length);
      if (why) setHint(why);
      else if (orderType === 'stop') { rts.issueStopOrder?.(); setHint('Stopped ' + n + ' unit' + (n === 1 ? '' : 's') + '.'); }
      else if (orderType === 'attack') { rts.setAttackMoveArmed?.(true); setHint('Tap the ground to attack-move ' + n + ' soldier' + (n === 1 ? '' : 's') + '.'); }
    }
    else if (a === 'select-mode') rts.setTouchSelectMode?.(!rts.touchSelectMode);
    else if (a === 'idle-villagers') { const u = rts.focusNextIdleVillager?.(); setHint(u ? '' : 'No idle villagers.'); }
    else if (a === 'confirm-place') { const r = rts.confirmPlacement?.(); if (r && r.ok === false) setHint('Cannot build: ' + String(r.reason || 'tap the map to position it').replace(/_/g, ' ')); }
    else if (a === 'cancel-place') { rts.cancelPlacement?.(); rts.cancel?.(); }
    updateSelbar();
  });
  function updateSelbar() {
    const rts = getRts?.(); const state = getGame?.()?.state; const sel = rts?.getSelection?.();
    if (!sel || !state) { selbar.hidden = true; return; }
    selbar.hidden = false;
    const ids = new Set(sel.selectedUnitIds || []);
    const us = ids.size ? (state.civUnits || []).filter((u) => u && ids.has(u.id) && u.action !== 'dead') : [];
    const place = sel.pendingBuildTypeId ? rts.getPlacement?.() : null;
    const tool = getTool?.() || null;
    btnToolDone.hidden = btnToolCancel.hidden = !tool; selToolBar.hidden = !tool;
    let hint = Date.now() < hintUntil ? hintText : '';
    if (tool && !hint) hint = (tool.label || 'Line tool') + ' is on: tap or drag to lay it. Done/Cancel, or Box select, Move, Attack-move or Stop, leaves it.';
    if (place) hint = place.placed ? (place.ok ? 'Tap the ghost again or Confirm to build ' + place.name + '.' : 'Cannot build here: ' + String(place.reason).replace(/_/g, ' ') + '. Tap another spot.') : 'Tap the map to position ' + place.name + '.';
    else if (sel.moveArmed) hint = 'Tap the ground to move there.';
    else if (sel.rallyArmed) hint = 'Tap the ground to set the rally point.';
    else if (sel.touchSelectMode) hint = 'Box select on: drag one finger over units. Two fingers pan/zoom. Tap Box select to turn off.';
    else if (sel.attackMoveArmed) hint = 'Tap the ground to attack-move with soldiers (civilians stay put).';
    else if (!hint && us.some((u) => u.typeId === 'villager')) hint = 'Tap a resource or tree to gather (villagers only).';
    setText(selHint, hint);
    btnSelect.classList.toggle('is-on', !!sel.touchSelectMode); btnSelect.setAttribute('aria-pressed', sel.touchSelectMode ? 'true' : 'false');
    btnMove.hidden = !us.length;
    const gc = us.length ? groupOrderCounts(state, sel.selectedUnitIds || []) : null;
    for (const [btn, key] of [[btnAttack, 'attack'], [btnStop, 'stop']]) {
      btn.hidden = !us.length;
      btn.disabled = !!gc && gc[key] === 0;
      btn.dataset.applicable = gc ? String(gc[key]) : '0';
    }
    btnConfirm.hidden = !(place && place.placed); btnCancel.hidden = !(sel.pendingBuildTypeId || sel.moveArmed || sel.rallyArmed);
    btnConfirm.disabled = !(place && place.ok);
    const idleN = (state.civUnits || []).filter((u) => u && u.factionId === 1 && u.typeId === 'villager' && u.action === 'idle').length;
    setText(btnIdle, 'Idle Villagers' + (idleN ? ' (' + idleN + ')' : ''));
  }
  let inspModel = null;
  function runInspectorAction(act) {
    const m = inspModel, game = getGame?.(), rts = getRts?.();
    if (!m || !act) return;
    try {
      if (onInspectorAction?.(act, m) === true) return;
      const state = game?.state;
      if (act === 'deselect') rts?.clearSelection?.();
      else if (act === 'stop' && m.ids) { const n = rts?.issueStopOrder ? (rts.issueStopOrder() ? 1 : 0) : game?.civOrder?.(m.ids, { type: 'stop' }); setHint(n ? 'Stopped.' : 'Nothing to stop.'); }
      else if (act === 'move') { setHint(rts?.armMove?.(true) ? 'Tap the ground to move there.' : ''); }
      else if (act === 'rally') { setHint(rts?.armRally?.(true) ? 'Tap the ground to set the rally point.' : ''); }
      else if (act === 'help_build' && m.bid != null) {
        const bb = (state?.civBuildings || []).find((x) => x && x.id === m.bid);
        const v = bb && nearestVillager(state, bb.x, bb.y);
        if (v) { game.civOrder([v.id], { type: 'build', buildingId: bb.id }); setHint('A villager is heading to build it.'); }
      }
      else if (act === 'mud_hut' || act === 'lumber_camp') onBuildAction?.({ actionType: 'civBuilding', targetId: act });
      else if (act.startsWith('camp:')) onBuildAction?.({ actionType: 'civBuilding', targetId: act.slice(5) });
      else if (act === 'construct') onCommand?.('build');
      else if (act === 'research') onCommand?.('tech');
      else if (act === 'home') onCommand?.('home');
      else if (act.startsWith('train:') && m.id != null) {
        const r = game?.civTrain?.(m.id, act.slice(6));
        setHint(r && r.ok === false ? 'Cannot train: ' + String(r.reason || 'failed').replace(/_/g, ' ') : 'Training ' + cap(act.slice(6)) + '.');
      }
      else if (act === 'villagers') {
        const ids = (state?.civUnits || []).filter((u) => u && u.factionId === 1 && u.typeId === 'villager' && u.action !== 'dead').map((u) => u.id);
        if (ids.length) rts?.selectUnits?.(ids);
      } else if (act === 'gather' && m.ids) {
        const u = (state?.civUnits || []).find((x) => x && x.id === m.ids[0]);
        const r = u && (state.civResources || []).filter((q) => q && q.amount > 0).sort((a, c) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(c.x - u.x, c.y - u.y))[0];
        if (r) game.civOrder(m.ids, { type: 'gather', resourceId: r.id });
      } else if (act === 'send') {
        const v = nearestVillager(state, m.tx, m.ty);
        if (v) game.civOrder([v.id], m.kind === 'tree' ? { type: 'gather', treeTileX: m.tx, treeTileY: m.ty } : { type: 'gather', resourceId: m.rid });
      }
    } catch (err) { console.warn('[shud] inspector action failed', act, err); }
    inspKey = '';
  }
  function updateInspector() {
    let m = null;
    try { m = inspectorModel(); } catch { m = null; }
    inspModel = m;
    inspInfo.hidden = !m; inspOpts.hidden = !m;
    info.hidden = !!m; options.hidden = !!m;
    overview.classList.toggle('is-inspecting', !!m);
    if (!m) return;
    setText(inspTitle, m.title); setText(inspName, m.name);
    setText(inspL1, m.l1); setText(inspL2, m.l2); setText(inspL3, m.l3);
    const k = m.kind + ':' + m.acts.map((a) => a[0]).join('|');
    if (k !== inspKey) {
      inspKey = k; inspOpts.textContent = '';
      for (const [id, label] of m.acts) {
        const b = h('button', 'shud-command', label, inspOpts);
        b.type = 'button'; b.dataset.act = id; b.title = label; b.setAttribute('aria-label', label);
      }
    }
  }

  // Bottom-left
  const bl = h('div', 'shud-bottom-left', null, el); bl.id = 'shud-bottom-left';
  const slot = h('div', 'shud-minimap-slot', null, bl); slot.id = 'shud-minimap-slot';
  const minimapFrame = h('div', 'shud-minimap-frame', null, slot);
  const minimapBezel = document.createElementNS(SVG_NS, 'svg');
  minimapBezel.setAttribute('class', 'shud-minimap-bezel');
  minimapBezel.setAttribute('viewBox', '0 0 220 121');
  minimapBezel.setAttribute('aria-hidden', 'true');
  minimapBezel.innerHTML = minimapBezelMarkup('wood');
  minimapFrame.append(minimapBezel);
  const radar = h('div', 'shud-radar', null, bl);
  const radarHead = h('div', 'shud-panel-title', 'TRANSPORT ROUTE RADAR ', radar);
  const lensTag = h('span', 'shud-lens-tag', '[ACTIVE LENS]', radarHead);
  const lensBox = h('div', 'shud-lenses', null, radar);
  const idleEl = h('div', 'shud-idle', '', radar);

  // Orders
  const ord = h('div', 'shud-orders', null, el); ord.id = 'shud-orders'; ord.hidden = true;
  const ordTitle = h('div', 'shud-panel-title', 'VEHICLE ORDERS', ord);
  const vTitle = h('div', 'shud-v-title', '', ord);
  const vSub = h('div', 'shud-v-sub', '', ord);
  const cargoRow = h('div', 'shud-cargo', null, ord);
  const cargoBar = h('div', 'shud-cargo-bar', null, cargoRow);
  cargoBar.setAttribute('role', 'progressbar');
  cargoBar.setAttribute('aria-valuemin', '0'); cargoBar.setAttribute('aria-valuemax', '100');
  const cargoFill = h('i', 'shud-cargo-fill', null, cargoBar);
  const cargoPctEl = h('span', 'shud-cargo-pct', '', cargoRow);
  const cargoTxt = h('span', 'shud-cargo-txt', '', cargoRow);
  const profitEl = h('span', 'shud-profit', '', cargoRow);
  const stepsEl = h('ol', 'shud-steps', null, ord);
  const actBox = h('div', 'shud-actions', null, ord);
  const actBtns = ACTIONS.map(([id, label, key, icon]) => {
    const b = h('button', 'shud-btn', null, actBox);
    b.type = 'button'; b.dataset.action = id;
    h('span', 'shud-ico', icon, b); h('span', null, label, b);
    b._key = key;
    return b;
  });
  actBox.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.disabled && onOrderAction) onOrderAction(b.dataset.action, currentOrderId);
  });
  let currentOrderId = null;

  // Build grid
  const grid = h('div', 'shud-build-grid', null, el); grid.id = 'shud-build-grid';
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || b.classList.contains('is-locked') || !onBuildAction) return;
    const it = b._item; if (it) onBuildAction(it);
  });
  lensBox.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && onToggleLens) onToggleLens(b.dataset.id);
  });

  const originalParent = minimapWrap?.parentNode;
  const originalNext = minimapWrap?.nextSibling;
  let visible = null;
  function setVisible(value) {
    if (visible === value) return;
    visible = value;
    document.body.classList.toggle('shud-active', value);
    el.hidden = !value;
    if (!minimapWrap) return;
    if (value) minimapFrame.insertBefore(minimapWrap, minimapBezel);
    else if (slot.contains(minimapWrap)) originalParent.insertBefore(minimapWrap, originalNext);
  }
  (container || document.body).appendChild(el);

  let theme = 'wood', resKey = '', lensKey = '', stepKey = '', gridKey = '', utilEra = null;
  const gridBtns = [];

  function update(s, { year, speed: rate } = {}) {
    if (!s) return;
    const era = s.era || {};
    const t = THEMES.includes(era.hudTheme) ? era.hudTheme : 'wood';
    if (t !== theme) {
      el.classList.remove('shud-theme-' + theme);
      el.classList.add('shud-theme-' + t);
      theme = t;
      if (era.id) el.dataset.era = era.id;
      minimapBezel.innerHTML = minimapBezelMarkup(t);
    }
    setText(eraEl, 'ERA ' + (era.roman ?? '') + ': ' + String(era.name ?? '').toUpperCase() + ' — ' + String(era.subtitle ?? '').toUpperCase());
    eraEl.title = eraEl.textContent;

    const tb = s.topBar || {};
    const res = tb.resources || [];
    const rk = res.map((r) => r.key).join('|');
    if (rk !== resKey) {
      resKey = rk; resBox.textContent = '';
      res.forEach((r) => metric(resBox, r.icon, r.label));
    }
    res.forEach((r,i) => setText(resBox.children[i].lastChild, r.formatted));
    const { fleet: f, population: p, military: m } = tb;
    setText(fleetEl, f.active + '/' + f.cap);
    setText(incomeEl, tb.income.formatted);
    setText(popEl, p.current + '/' + p.cap);
    setText(milEl, m.current + '/' + m.cap);
    setText(pause, rate ? 'Ⅱ' : '▶');
    setText(speed, (rate || 0) + '×');
    setText(date, Number.isFinite(year) ? formatEraYear(year, era.index) + '  ·  ' + era.name : era.name);
    setText(summary, (p.current - m.current) + ' civilians  ·  ' + m.current + ' military');
    setText(hint, era.index === 0 ? 'Gather food and timber. Build shelter for your settlement.' : era.subtitle);
    const art = era.index > 3 ? null : era.index === 3 ? 'medieval' : era.index >= 1 ? 'bronze' : 'stone';
    const capitalSrcPre = art ? getPaintedBuildingSrc('civic_center', era.index) : null;
    capital.hidden = !capitalSrcPre;
    emblem.hidden = !!capitalSrcPre;
    if (!art && emblem.dataset.era !== era.id) {
      emblem.dataset.era = era.id; emblem.textContent = '';
      emblem.setAttribute('aria-label', String(era.name ?? 'Era') + ' emblem');
      emblem.append(hudIcon(EMBLEMS[era.index] || 'city', era.index));
      h('span', 'shud-emblem-num', era.roman ?? '', emblem);
    }
    if (capitalSrcPre && capital.dataset.art !== String(era.index)) {
      capital.dataset.art = String(era.index);
      capital.src = capitalSrcPre;
    }
    setText(clockEl, tb.clock);

    const eraIdx = Number(era.index);
    if (eraIdx !== utilEra) {
      utilEra = eraIdx;
      for (const [btn, key] of utilIcons) {
        const old = btn.querySelector(':scope > svg.hud-icon');
        if (old) old.replaceWith(hudIcon(key, eraIdx));
      }
    }

    const lenses = s.radar?.lenses || [];
    const lk = eraIdx + '|' + lenses.map((l) => l.id + l.label).join('|');
    if (lk !== lensKey) {
      lensKey = lk; lensBox.textContent = '';
      lenses.forEach((l) => {
        const b = h('button', 'shud-lens', null, lensBox); b.type = 'button'; b.dataset.id = l.id;
        b.append(hudIcon(l.icon, eraIdx)); h('span', null, l.label, b);
      });
    }
    const activeLabels = [];
    lenses.forEach((l, i) => {
      const b = lensBox.children[i]; if (!b) return;
      b.classList.toggle('is-active', !!l.active);
      b.setAttribute('aria-pressed', l.active ? 'true' : 'false');
      if (l.color) b.style.setProperty('--lens', l.color);
      if (l.active) activeLabels.push(l.label);
    });
    const tagText = !activeLabels.length ? '[NO LENS ACTIVE]'
      : activeLabels.length === 1 ? '[' + String(activeLabels[0]).toUpperCase() + ']'
      : '[' + activeLabels.length + ' LENSES ACTIVE]';
    setText(lensTag, tagText);
    lensTag.title = activeLabels.length ? 'Active: ' + activeLabels.join(', ') : 'Toggle a lens below to show routes on the map';
    setText(idleEl, s.radar?.idleVehicles ? 'Idle vehicles: ' + s.radar.idleVehicles : '');

    const o = s.orders;
    ord.hidden = !o;
    overview.hidden = !!o;
    if (o) { inspModel = null; } else updateInspector();
    updateSelbar();
    if (o) {
      currentOrderId = o.id;
      setText(vTitle, o.title); setText(vSub, [o.subtitle, o.speedText].filter(Boolean).join(' · '));
      const pct = Math.max(0, Math.min(100, Number(o.cargoPct) || 0));
      cargoFill.style.width = pct + '%';
      cargoBar.setAttribute('aria-valuenow', String(Math.round(pct)));
      cargoBar.setAttribute('aria-label', 'Cargo load ' + Math.round(pct) + '%' + (o.cargoText ? ': ' + o.cargoText : ''));
      cargoBar.classList.toggle('is-empty', pct <= 0);
      setText(cargoPctEl, Math.round(pct) + '%');
      setText(cargoTxt, o.cargoText); setText(profitEl, o.profitText);
      const sk = (o.steps || []).map((x) => x.index + x.label + x.state).join('|');
      if (sk !== stepKey) {
        stepKey = sk; stepsEl.textContent = '';
        (o.steps || []).forEach((st) => {
          const li = h('li', 'shud-step is-' + String(st.state).replace(/[^a-z-]/gi, ''), null, stepsEl);
          h('span', 'shud-step-mark', st.state === 'done' ? '✓' : String(st.index + 1), li);
          h('span', 'shud-step-label', st.label, li);
          if (st.state === 'next') h('span', 'shud-step-tag', '[Next]', li);
          else if (st.state === 'scheduled') h('span', 'shud-step-tag', '[Scheduled]', li);
        });
      }
      actBtns.forEach((b) => { b.disabled = !o.actions?.[b._key]; });
    }

    const items = s.buildGrid || [];
    const iconOf = (x) => (x.icon === 'road' && roadSurfaceForButton(x) === 'dirt' ? 'trail' : x.icon);
    const gk = era.id + ':' + items.map((x) => x.id + x.label + iconOf(x)).join('|');
    if (gk !== gridKey) {
      gridKey = gk; grid.textContent = ''; gridBtns.length = 0;
      items.forEach((it) => {
        const b = h('button', 'shud-build', null, grid); b.type = 'button';
        b.append(hudIcon(iconOf(it))); b.title = it.label; h('span', 'shud-build-label', it.label, b);
        h('span', 'shud-build-lock', '', b).hidden = true;
        gridBtns.push(b);
      });
    }
    items.forEach((it, i) => {
      const b = gridBtns[i]; if (!b) return;
      // Reuse the same ready, era-specific artwork as the map. Keep vector tools as fallbacks.
      if (it.actionType === 'civBuilding' && b.firstChild.tagName !== 'IMG') {
        const sprite = getPaintedBuilding(it.targetId, era.index);
        if (sprite) {
          const img = document.createElement('img');
          img.alt = '';
          img.src = sprite.src;
          b.firstChild.replaceWith(img);
        }
      }
      b._item = it;
      const locked = !it.unlocked && !it.cancelable;
      b.classList.toggle('is-locked', locked);
      b.setAttribute('aria-disabled', locked ? 'true' : 'false');
      const lock = b.lastChild;
      const why = String(it.lockHint || '');
      const kind = !locked ? '' : /era/i.test(why) ? 'ERA' : /tech/i.test(why) ? 'TECH' : /short/i.test(why) ? 'NEED' : 'LOCK';
      lock.hidden = !locked;
      if (lock.textContent !== kind) lock.textContent = kind;
      b.dataset.lock = kind.toLowerCase();
      b.title = it.tooltip || it.label;
      b.setAttribute('aria-label', it.label + (locked && why ? ' (locked: ' + why + ')' : '') + (it.costText ? ' — ' + it.costText : ''));
      b.classList.toggle('is-active', !!it.active);
    });
  }

  return {
    el, update,
    setVisible,
    refreshSelection: updateSelbar,
    destroy() { setVisible(false); el.remove(); },
  };
}
