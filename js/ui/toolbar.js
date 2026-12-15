import { toggleEnvironmentOverlay } from '../renderer/layers/environmentOverlay.js';
import { toggleBottlenecks } from '../renderer/layers/bottlenecks.js';
/**
 * Main toolbar: speed controls, build tools, window buttons, sound toggle.
 * The most used items are always visible; the rest sit in flyout groups (OpenTTD-style) so the
 * toolbar stays one row on desktop widths.
 */
import { getSetting } from '../simulation/settings.js';
import { calendarYearOf } from '../simulation/calendarClock.js';
import { hotkeyTitle, currentOverrides, effectiveKeys, onHotkeysChanged, keyLabel, bindGlobalUndoHotkey, performUndoBuild } from './hotkeys.js';
import { el } from './dom.js';
import { openTitleMenu } from './titleMenu.js';
import { icon } from './icons.js';
import { toggleLinkOverlay, syncLinkLegend } from './linkLegend.js';
import { scanIssues } from './diagCache.js';
import { isMuted, setMuted, play, unlockAudio, getAudioContext } from '../audio/sfx.js';
import { AIRPORT_TOOL_TYPE } from './tools/airport.js';
import { AIRPORT_TYPES } from '../simulation/airportTypes.js';
import { isTechDrivenAges, isAirportTypeUnlocked, getTransportTechRequirement } from '../simulation/techTree.js';
import { EDITOR_TOOLS } from '../simulation/scenarioEditor.js';
import { featureItemShown } from './featureUi.js';
import { featureOn } from '../config/features.js';

/** "Available from <year>" (or "Requires: <tech>" in Tech-Driven Ages mode) when an airport tool's type is locked, else null. */
function airportLocked(toolId, year, state = null) {
  const type = AIRPORT_TOOL_TYPE[toolId];
  const t = type && AIRPORT_TYPES[type];
  if (!t) return null;
  if (state && isTechDrivenAges(state)) {
    if (isAirportTypeUnlocked(state, type)) return null;
    const req = getTransportTechRequirement(`airport_${type}`)
      || getTransportTechRequirement(type)
      || getTransportTechRequirement('airport');
    return req ? `${t.name} locked — Requires: ${req.name}` : `${t.name} locked by Tech Tree`;
  }
  if (!t.introYear || year >= t.introYear) return null;
  return `${t.name} not yet available: available from ${t.introYear}`;
}
import { screenshotCanvas, giantScreenshot, screenshotCanvasAtZoom, SHOT_ZOOMS } from './screenshot.js';
import { announce } from './liveRegion.js';

/** Build tool buttons: [toolId, label, icon, shortcut]. */
export const TOOL_BUTTONS = [
  ['rail', 'Rail', 'rail', '1'],
  ['road', 'Road', 'road', '2'],
  ['station', 'Station', 'station', '3'],
  ['busStop', 'Bus Stop', 'bus', '4'],
  ['truckStop', 'Truck Stop', 'truck', '5'],
  ['tramStop', 'Tram Stop', 'tram', ''],
  ['busTerminal', 'Bus Terminal', 'terminal', ''],
  ['truckTerminal', 'Truck Terminal', 'terminal', ''],
  ['railDepot', 'Rail Depot', 'railDepot', '6'],
  ['roadDepot', 'Road Depot', 'roadDepot', '7'],
  ['demolish', 'Demolish', 'demolish', '8'],
  ['electrify', 'Electrify', 'electrify', ''],
  ['waypoint', 'Waypoint', 'waypoint', ''],
  ['roadWaypoint', 'Road waypoint', 'waypoint', ''],
  ['query', 'Query', 'query', '9'],
  ['signal', 'Signal', 'signal', ''],
  ['sign', 'Sign', 'sign', ''],
  ['airport', 'Airport', 'airport', '0'],
  ['smallAirport', 'Small airport', 'airport', ''],
  ['heliport', 'Heliport', 'heliport', ''],
  ['commuterAirport', 'Commuter airport', 'airport', ''],
  ['metroAirport', 'Metropolitan airport', 'airport', ''],
  ['intlAirport', 'International airport', 'airport', ''],
  ['helidepot', 'Helidepot', 'helidepot', ''],
  ['helistation', 'Helistation', 'heliport', ''],
  ['vertiport', 'eVTOL Vertiport', 'heliport', ''],
  ['terraform', 'Terraform', 'terraform', 'Z'],
  ['plant', 'Plant trees', 'plant', 'Y'],
  ['foundTown', 'Found town', 'foundTown', ''],
  ['fundIndustry', 'Fund industry', 'fundIndustry', ''],
  ['hq', 'Company HQ', 'hq', ''],
  ['objects', 'Objects', 'objects', ''],
  ['oneWay', 'One-way road', 'oneWay', ''],
  ['blueprint', 'Blueprint (copy / paste track)', 'query', ''],
  ['tram', 'Tram track', 'tram', ''],
  ['highway', 'Highway Upgrade', 'highway', ''],
  ['addLane', 'Add Road Lane (+1)', 'laneAdd', ''],
  ['removeLane', 'Remove Road Lane (-1)', 'laneRemove', ''],
  ['roundaboutMini', 'Mini Roundabout (2x2)', 'roundaboutSmall', ''],
  ['roundabout', 'Roundabout (3x3)', 'roundabout', ''],
  ['roundaboutGrand', 'Grand Roundabout (5x5)', 'roundabout', ''],
  ['roundaboutSpiral', 'Spiral Roundabout (5x5)', 'roundabout', ''],
  ['interchange', 'Interchange (5x5)', 'interchange', ''],
  ['cloverleaf', 'Cloverleaf (7x7)', 'cloverleaf', ''],
  ['trumpet', 'Trumpet T-Interchange (5x5)', 'trumpet', ''],
  ['trafficLights', 'Traffic Lights', 'trafficLights', ''],
  ['junctionInspector', 'Junction Inspector', 'junction', ''],
  ['cityBuilding', 'City Building', 'towns', ''],
  ['zone', 'Zone Land', 'map', ''],
  ['dock', 'Dock', 'dock', ''],
  ['shipDepot', 'Ship Depot', 'shipDepot', ''],
  ['buoy', 'Buoy', 'buoy', ''],
  ['canal', 'Canal', 'canal', ''],
  ['lock', 'Lock', 'lock', ''],
  ['waterRaise', 'Raise water', 'canal', ''],
  ['waterLower', 'Lower water', 'canal', ''],
  ['viaduct', 'Viaduct', 'interchange', ''],
  ['utility_link', 'Utility Corridor', 'utility_link', '&'],
  ['conduit', 'Factory Conduit', 'conduit', '^'],
];

/** Window buttons: [windowName, label, icon, shortcut]. */
const WINDOW_BUTTONS = [
  ['vehicles', 'Vehicles', 'vehicles', 'V'],
  ['finances', 'Finances', 'finances', 'F'],
  ['trade', 'Customs & Trade', 'trade', 'X'],
  ['budget', 'State Budget', 'budget', '$'],
  ['towns', 'Towns', 'towns', 'T'],
  ['stations', 'Stations', 'stations', 'B'],
  ['depots', 'Depots', 'depots', ''],
  ['waypoints', 'Waypoints', 'waypoint', ''],
  ['map', 'Map', 'map', 'P'],
  ['graphs', 'Graphs', 'graphs', 'E'],
  ['cargoRates', 'Payment rates', 'graphs', ''],
  ['industries', 'Industries', 'industries', 'I'],
  ['signs', 'Signs', 'sign', '/'],
  ['news', 'News', 'news', 'N'],
  ['goals', 'Goals', 'goals', 'O'],
  ['storyBook', 'Story', 'news', ''],
  ['extraViewport', 'Extra viewport', 'extra', ''],
  ['subsidies', 'Subsidies', 'subsidies', ''],
  ['contracts', 'Contracts', 'subsidies', ''],
  ['supplyChain', 'Supply & Tech', 'graphs', '#'],
  ['simWorkers', 'Workers', 'graphs', '%'],
  ['cityAnalytics', 'Analytics', 'graphs', ''],
  ['construction', 'Construction', 'terraform', ''],
  ['roadBuilder', 'Road Builder', 'road', ''],
  ['railBuilder', 'Rail Builder', 'rail', ''],
  ['routeWizard', 'New Route', 'vehicles', ''],
  ['nationHub', 'Nation', 'goals', ''],
  ['nationBuildPalette', 'Blueprints', 'building', ''],
  ['lightingStudio', 'Atmosphere', 'view', ''],
  ['buildingCatalog', 'Buildings', 'towns', ''],
  ['metro', 'Metro', 'metro', 'U'],
  ['issues', 'Issues', 'issues', 'G'],
  ['settings', 'Settings', 'settings', ''],
  ['save', 'Save', 'save', ''],
  ['load', 'Load', 'load', 'L'],
  ['newGame', 'New Game', 'newGame', ''],
  ['help', 'Help', 'help', 'H'],
];

/** Tools shown as top-level buttons; every other tool lives in a flyout group. */
/** Cross-mode tools only: every rail / road / water / air tool sits behind its mode's single group icon. */
export const TOP_TOOLS = ['demolish', 'query'];
/** D9: opt-in terminal stop tools; shown only when setting terminalRoadStops is on. */
const TERMINAL_TOOLS = ['busTerminal', 'truckTerminal'];
/** H2/A1: water level tools; shown only when feature waterLevels is on. */
const WATER_LEVEL_TOOLS = ['waterRaise', 'waterLower'];
/** Items hidden in Republic mode (state economy: no zoning, town founding, or subsidies). */
const REPUBLIC_HIDDEN_ITEMS = ['zone', 'foundTown', 'win:subsidies'];
/** Direct HUD entries surfaced only when Republic Mode or Border Customs is active. */
const REPUBLIC_ONLY_ITEMS = ['win:trade', 'win:budget'];
/**
 * True when a toolbar tool or window entry may be shown under the current game settings:
 * terminal tools need terminalRoadStops on; republic mode hides zoning, town founding, and subsidies.
 */
export function toolShownForSettings(state, id) {
  if (!featureItemShown(id)) return false; // tram / metro items while their feature flag is off
  if (WATER_LEVEL_TOOLS.includes(id) && !featureOn('waterLevels')) return false;
  if (id === 'viaduct' && !featureOn('viaducts')) return false;
  if (id === 'blueprint' && !featureOn('blueprints')) return false;
  if (TERMINAL_TOOLS.includes(id) && getSetting(state, 'terminalRoadStops') !== true) return false;
  if (REPUBLIC_HIDDEN_ITEMS.includes(id) && getSetting(state, 'republicMode') === true) return false;
  if (REPUBLIC_ONLY_ITEMS.includes(id)) {
    return getSetting(state, 'republicMode') === true || getSetting(state, 'customs') === true;
  }
  return true;
}
/** Back-compat alias for callers importing terminalToolShown. */
export function terminalToolShown(state, id) {
  return toolShownForSettings(state, id);
}
/** Windows shown as top-level buttons; the rest live in flyout groups. */
export const TOP_WINDOWS = ['nationHub', 'nationBuildPalette', 'lightingStudio', 'buildingCatalog', 'vehicles', 'finances', 'trade', 'budget', 'issues', 'settings', 'save', 'load', 'help', 'newGame'];

/**
 * Sections of the mode groups: [heading, member ids]. The flyout shows one column per section;
 * TOOL_GROUPS members are the sections flattened, in the same order.
 * @type {Record<string, [string, string[]][]>}
 */
export const TOOL_SECTIONS = {
  rail: [
    ['Track', ['rail', 'signal', 'electrify', 'waypoint', 'win:railBuilder']],
    ['Stations & depots', ['station', 'railDepot', 'win:routeWizard']],
  ],
  road: [
    ['Roads', ['road', 'viaduct', 'tram', 'oneWay', 'blueprint', 'highway', 'addLane', 'removeLane', 'win:roadBuilder']],
    ['Stops & depots', ['busStop', 'truckStop', 'tramStop', 'busTerminal', 'truckTerminal', 'roadDepot', 'roadWaypoint', 'win:routeWizard']],
    ['Junctions', ['roundaboutMini', 'roundabout', 'roundaboutGrand', 'roundaboutSpiral', 'interchange', 'cloverleaf', 'trumpet', 'trafficLights', 'junctionInspector']],
  ],
  water: [
    ['Ports', ['dock', 'shipDepot', 'buoy']],
    ['Waterways', ['canal', 'lock', 'waterRaise', 'waterLower']],
  ],
  air: [
    ['Airports', ['airport', 'smallAirport', 'commuterAirport', 'metroAirport', 'intlAirport']],
    ['Helicopters', ['heliport', 'helistation', 'helidepot', 'vertiport']],
  ],
  landscape: [
    ['Land', ['terraform', 'plant', 'objects', 'sign']],
    ['Towns & industry', ['cityBuilding', 'win:buildingCatalog', 'zone', 'foundTown', 'fundIndustry', 'hq']],
    ['Utilities & conduits', ['utility_link', 'conduit']],
  ],
};
const flatSections = (gid) => TOOL_SECTIONS[gid].flatMap((sec) => sec[1]);

/**
 * Flyout groups: [groupId, label, groupIcon, members].
 * A member is a tool id (from TOOL_BUTTONS) or, with a `win:` prefix, a window name (from WINDOW_BUTTONS).
 */
export const TOOL_GROUPS = [
  ['rail', 'Rail', 'rail', flatSections('rail')],
  ['road', 'Road', 'road', flatSections('road')],
  ['water', 'Water', 'dock', flatSections('water')],
  ['air', 'Air', 'airport', flatSections('air')],
  ['landscape', 'Landscape', 'terraform', flatSections('landscape')],
  ['lists', 'Lists', 'stations', ['win:towns', 'win:stations', 'win:depots', 'win:waypoints', 'win:industries', 'win:signs', 'win:map', 'win:metro']],
  ['stats', 'Stats', 'graphs', ['win:graphs', 'win:cargoRates', 'win:goals', 'win:storyBook', 'win:subsidies', 'win:contracts', 'win:supplyChain', 'win:simWorkers', 'win:cityAnalytics', 'win:construction', 'win:news', 'toggle:metroOverlay', 'toggle:linkOverlay', 'toggle:bottlenecks', 'toggle:environmentOverlay']],
  ['shots', 'Screenshot', 'camera', ['shot', 'shotDefaultZoom', 'shotZoomedIn', 'shotMap', 'win:extraViewport']],
];

/** Screenshot flyout items (not windows): [id, label, icon, shortcut]; handled in createToolbar. */
export const SHOT_ITEMS = {
  shot: ['Screenshot (map view)', 'camera', '.'],
  shotDefaultZoom: ['Screenshot at default zoom', 'camera', ''],
  shotZoomedIn: ['Screenshot zoomed in', 'camera', ''],
  shotMap: ['Whole-map screenshot', 'camera', ''],
};

const SPEEDS = [[0, 'Pause', 'pause', 'Space'], [1, '1x', 'play1', ''], [2, '2x', 'play2', ''], [4, '4x', 'play4', '']];

/**
 * Toolbar button element.
 * @param {string} iconName
 * @param {string} label
 * @param {string} title
 * @param {()=>void} onClick
 * @returns {HTMLButtonElement}
 */
function tbButton(iconName, label, title, onClick) {
  return /** @type {HTMLButtonElement} */ (el('button.tb-btn.hud-btn', { type: 'button', title, 'aria-label': label, onclick: onClick },
    icon(iconName), el('span.tb-label', { text: label })));
}

/**
 * Flyout item (icon + label + shortcut) for a group's dropdown panel.
 * @param {string} iconName
 * @param {string} label
 * @param {string} key
 * @param {()=>void} onClick
 * @returns {HTMLButtonElement}
 */
function flyItem(iconName, label, key, onClick, role = 'menuitem') {
  return /** @type {HTMLButtonElement} */ (el('button.tb-fly-item', { type: 'button', role, tabindex: '-1', title: key ? `${label} (${key})` : label, onclick: onClick },
    icon(iconName), el('span.tb-fly-label', { text: label }), key ? el('kbd', { text: key }) : null));
}

/**
 * Render the toolbar into its container.
 * @param {HTMLElement} root
 * @param {import('./app.js').App} app
 * @returns {{refresh:()=>void, toggleSound:()=>void}}
 */
export function createToolbar(root, app) {
  /** @type {[HTMLElement, string, string][]} buttons whose title shows a hotkey: [button, label, action id] */
  const titled = [];
  /** Title = label + the current (possibly rebound) key from the Keyboard shortcuts window. */
  const retitle = () => {
    const keys = effectiveKeys(currentOverrides());
    for (const [b, label, id] of titled) {
      b.title = hotkeyTitle(label, id, keys);
      const kbd = b.querySelector('kbd'); // flyout items show the key as a <kbd>
      if (kbd && keys[id]) kbd.textContent = keyLabel(keys[id]);
    }
  };
  onHotkeysChanged(retitle);
  const speedBtns = SPEEDS.map(([s, label, ic, key]) => {
    const tip = `${label === 'Pause' ? 'Pause' : 'Speed ' + label}${key ? ' (' + key + ')' : ''}`;
    const b = tbButton(ic, label, tip, () => app.setSpeed(/** @type {number} */ (s)));
    b.setAttribute('aria-label', label === 'Pause' ? 'Pause' : 'Speed ' + label);
    if (label === 'Pause') titled.push([b, 'Pause', 'pause']);
    b.dataset.speed = String(s);
    return b;
  });
  const toolInfo = new Map(TOOL_BUTTONS.map((t) => [t[0], t]));
  /** Screenshot flyout actions: the map view PNG, or the whole map (giant screenshot) with a toast. */
  const shotAction = (id) => {
    play('click');
    if (id === 'shot') {
      screenshotCanvas(app.renderer).then((name) => app.toast(`Saved ${name}`, 'good'), (e) => app.toast('Screenshot failed: ' + (e && e.message ? e.message : e), 'error'));
      return;
    }
    if (id === 'shotDefaultZoom' || id === 'shotZoomedIn') {
      const kind = id === 'shotZoomedIn' ? 'zoomedIn' : 'default';
      screenshotCanvasAtZoom(app.renderer, SHOT_ZOOMS[kind], kind).then(
        (name) => app.toast(`Saved ${name}`, 'good'),
        (e) => app.toast('Screenshot failed: ' + (e && e.message ? e.message : e), 'error'));
      return;
    }
    app.toast('Rendering whole-map screenshot…', 'info', false, 60000);
    giantScreenshot(app.game, app.renderer).then(
      (r) => app.toast(`Saved ${r.name} (${r.width}×${r.height}, zoom ${r.zoom})`, 'good', false, 6000),
      (e) => app.toast('Whole-map screenshot failed: ' + (e && e.message ? e.message : e), 'error'));
  };
  const winInfo = new Map(WINDOW_BUTTONS.map((w) => [w[0], w]));

  // ---- top-level tool and window buttons ----
  const toolBtns = TOP_TOOLS.filter((id) => toolInfo.has(id) && featureItemShown(id)).map((id) => {
    const [, label, ic, key] = /** @type {any} */ (toolInfo.get(id));
    const b = tbButton(ic, label, key ? `${label} (${key})` : label, () => { play('click'); app.setTool(id); });
    b.dataset.tool = id;
    if (key) titled.push([b, label, 'tool:' + id]);
    return b;
  });
  const winBtns = TOP_WINDOWS.map((name) => {
    const [, label, ic, key] = /** @type {any} */ (winInfo.get(name));
    const onClick = name === 'buildingCatalog'
      ? () => {
        play('click');
        if (typeof app.setTool === 'function') app.setTool('cityBuilding');
        else app.open('buildingCatalog');
      }
      : () => app.open(name);
    const b = tbButton(ic, label, key ? `${label} (${key})` : label, onClick);
    b.dataset.win = name;
    if (key) titled.push([b, label, 'win:' + name]);
    return b;
  });
  const vehBtn = winBtns.find((b) => b.dataset.win === 'vehicles');
  const vehBadge = el('span.tb-count-badge', { title: 'Active vehicles' });
  if (vehBtn) vehBtn.appendChild(vehBadge);
  const issuesBtn = winBtns.find((b) => b.dataset.win === 'issues');
  const badge = el('span.tb-badge', { title: 'Errors + warnings' });
  if (issuesBtn) issuesBtn.appendChild(badge);
  /** Update the Issues badge from the cached diagnostics (at most every 3 s). */
  const updateBadge = () => {
    if (vehBtn) {
      const vn = Array.isArray(app.game?.state?.vehicles)
        ? app.game.state.vehicles.filter((v) => v && v.ownerId == null).length
        : 0;
      vehBadge.textContent = vn > 0 ? String(vn) : '';
      vehBadge.style.display = vn > 0 ? '' : 'none';
    }
    if (!issuesBtn) return;
    const r = scanIssues(app.game);
    const sum = r.summary;
    const n = sum ? (sum.error || 0) + (sum.warn || 0) : 0;
    badge.textContent = n ? String(n) : '';
    badge.classList.toggle('err', !!(sum && sum.error));
    badge.classList.toggle('warn', !!(sum && !sum.error && sum.warn));
  };
  setInterval(updateBadge, 3000)?.unref?.();
  setTimeout(updateBadge, 500)?.unref?.();
  const readAmbientVol = () => {
    try {
      const saved = localStorage.getItem('tt.ambientVol');
      if (saved !== null && saved !== '') {
        const parsed = Number(saved);
        if (Number.isFinite(parsed)) return Math.max(0, Math.min(100, Math.round(parsed)));
      }
    } catch { /* ignore */ }
    return 75;
  };
  const syncSoundControls = () => {
    const m = isMuted();
    if (sound.classList.contains('muted') !== m) {
      sound.replaceChild(icon(m ? 'soundOff' : 'soundOn'), sound.firstChild);
      sound.classList.toggle('muted', m);
      sound.setAttribute('aria-pressed', String(!m));
    }
    if (typeof document === 'undefined' || document.activeElement !== volSlider) {
      const curVol = readAmbientVol();
      if (volSlider.value !== String(curVol)) volSlider.value = String(curVol);
    }
  };
  const toggleSound = () => {
    const unlockPromise = unlockAudio();
    const nextMuted = !isMuted();
    setMuted(nextMuted);
    if (!nextMuted) app.soundscape?.unlock();
    app.soundscape?.setMuted(nextMuted);
    sound.replaceChild(icon(nextMuted ? 'soundOff' : 'soundOn'), sound.firstChild);
    sound.classList.toggle('muted', nextMuted);
    sound.setAttribute('aria-pressed', String(!nextMuted));
    if (!nextMuted) {
      const ctx = getAudioContext();
      if (ctx && ctx.state !== 'running' && unlockPromise && typeof unlockPromise.then === 'function') {
        unlockPromise.then(() => { if (!isMuted()) play('click'); }).catch(() => {});
      } else {
        play('click');
      }
    }
  };
  const sound = tbButton(isMuted() ? 'soundOff' : 'soundOn', 'Sound', 'Toggle sound (M)', () => toggleSound());
  titled.push([sound, 'Toggle sound', 'sound']);
  sound.classList.toggle('muted', isMuted());
  sound.setAttribute('aria-pressed', String(!isMuted())); // pressed = sound on

  const ambientVol = readAmbientVol();
  app.soundscape?.setVolume(ambientVol / 100);
  const volSlider = /** @type {HTMLInputElement} */ (el('input.tb-vol-slider', {
    type: 'range',
    min: '0',
    max: '100',
    value: String(ambientVol),
    title: 'Ambient Soundscape Volume',
    'aria-label': 'Ambient Soundscape Volume',
    oninput: (e) => {
      const val = Math.max(0, Math.min(100, Math.round(Number(/** @type {HTMLInputElement} */ (e.target).value))));
      app.soundscape?.setVolume(val / 100);
      try { localStorage.setItem('tt.ambientVol', String(val)); } catch { /* ignore */ }
    },
  }));

  // ---- flyout groups: each group = a toolbar button (with a caret) + a panel appended to <body> ----
  // (#toolbar scrolls horizontally, so the panel must be position:fixed outside it.)
  /** @type {{id:string, btn:HTMLButtonElement, panel:HTMLElement, icon:string, shown:string, items:HTMLButtonElement[], tools:string[]}[]} */
  const groups = [];
  let openGroup = null;
  /** Close the open flyout; focus returns to its trigger when focus was inside the panel (or restore is true and it was). */
  const closeFlyouts = (restore = true) => {
    if (!openGroup) return;
    const g = openGroup;
    const hadFocus = g.panel.contains(document.activeElement);
    g.panel.classList.remove('open');
    g.btn.setAttribute('aria-expanded', 'false');
    openGroup = null;
    if (restore && hadFocus) g.btn.focus();
  };
  /** Open a group's panel; focusIdx 0 = first item, -1 = last item, undefined = leave focus on the trigger. */
  const openFlyout = (g, focusIdx) => {
    closeFlyouts();
    openGroup = g;
    g.btn.setAttribute('aria-expanded', 'true');
    placePanel(g);
    if (focusIdx !== undefined && g.items.length) {
      (focusIdx < 0 ? g.items[g.items.length - 1] : g.items[0]).focus({ preventScroll: true });
    }
  };
  /** Place the panel under its button, clamped to the viewport (flips above when there is no room below). */
  const placePanel = (g) => {
    const r = g.btn.getBoundingClientRect();
    const p = g.panel;
    p.classList.add('open');
    // the panel is CSS-zoomed by the UI scale (a11yPrefs): measure in screen px, write left/top in unzoomed px
    const k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    const pr = p.getBoundingClientRect();
    const w = pr.width || p.offsetWidth * k, h = pr.height || p.offsetHeight * k;
    const vw = window.innerWidth || 800, vh = window.innerHeight || 600;
    const left = Math.max(4, Math.min(r.left, vw - w - 4));
    const top = r.bottom + 4 + h > vh ? Math.max(4, r.top - h - 4) : r.bottom + 4;
    p.style.left = left / k + 'px';
    p.style.top = top / k + 'px';
  };
  for (const [gid, label, gicon, members0] of TOOL_GROUPS) {
    const members = members0.filter((m) => featureItemShown(m) && (!WATER_LEVEL_TOOLS.includes(m) || featureOn('waterLevels')) && (m !== 'viaduct' || featureOn('viaducts')) && (m !== 'blueprint' || featureOn('blueprints')) && (m.startsWith('win:') || m.startsWith('toggle:') || toolInfo.has(m) || SHOT_ITEMS[m]));
    if (!members.length) continue;
    const items = [];
    const toolIds = [];
    const panelItems = members.map((m) => {
      if (m.startsWith('win:')) {
        const name = m.slice(4);
        const [, wl, wi, wk] = /** @type {any} */ (winInfo.get(name));
        const b = flyItem(wi, wl, wk, () => { closeFlyouts(); app.open(name); }, 'menuitem');
        b.dataset.win = name;
        if (wk) titled.push([b, wl, 'win:' + name]);
        items.push(b);
        return b;
      }
      if (m === 'toggle:linkOverlay') {
        const b = flyItem('map', 'Link graph', ',', () => { closeFlyouts(); toggleLinkOverlay(app.renderer); refresh(); }, 'menuitemcheckbox');
        b.dataset.toggle = 'linkOverlay';
        b.setAttribute('aria-checked', String(!!app.renderer.showLinks));
        if (app.renderer.showLinks) b.classList.add('active');
        titled.push([b, 'Link graph', 'linkOverlay']);
        items.push(b);
        return b;
      }
      if (m === 'toggle:metroOverlay') {
        const b = flyItem('rail', 'Metro lines', 'J', () => { closeFlyouts(); app.renderer.showMetro = !app.renderer.showMetro; refresh(); }, 'menuitemcheckbox');
        b.dataset.toggle = 'metroOverlay';
        b.setAttribute('aria-checked', String(!!app.renderer.showMetro));
        if (app.renderer.showMetro) b.classList.add('active');
        titled.push([b, 'Metro lines', 'metroOverlay']);
        items.push(b);
        return b;
      }
      if (m === 'toggle:bottlenecks') {
        const b = flyItem('traffic', 'Bottleneck lens', ';', () => { closeFlyouts(); toggleBottlenecks(app.renderer); refresh(); }, 'menuitemcheckbox');
        b.dataset.toggle = 'bottlenecks';
        b.setAttribute('aria-checked', String(!!(app.renderer.overlay && app.renderer.overlay.bottlenecks)));
        if (app.renderer.overlay && app.renderer.overlay.bottlenecks) b.classList.add('active');
        titled.push([b, 'Bottleneck lens', 'bottlenecks']);
        items.push(b);
        return b;
      }
      if (m === 'toggle:environmentOverlay') {
        const b = flyItem('traffic', 'Noise & pollution', "'", () => { closeFlyouts(); toggleEnvironmentOverlay(app.renderer); refresh(); }, 'menuitemcheckbox');
        b.dataset.toggle = 'environmentOverlay';
        b.setAttribute('aria-checked', String(!!(app.renderer.overlay && app.renderer.overlay.environment)));
        if (app.renderer.overlay && app.renderer.overlay.environment) b.classList.add('active');
        titled.push([b, 'Noise & pollution', 'environmentOverlay']);
        items.push(b);
        return b;
      }
      if (SHOT_ITEMS[m]) {
        const [sl, si, sk] = SHOT_ITEMS[m];
        const b = flyItem(si, sl, sk, () => { closeFlyouts(); shotAction(m); }, 'menuitem');
        b.dataset.shot = m;
        if (sk) titled.push([b, sl, 'screenshot']);
        items.push(b);
        return b;
      }
      const [, tl, ti, tk] = /** @type {any} */ (toolInfo.get(m));
      toolIds.push(m);
      const b = flyItem(ti, tl, tk, () => {
        const late = airportLocked(m, calendarYearOf(app.game.state), app.game.state);
        if (late) { closeFlyouts(); play('error'); app.toast(late, 'error', true); return; }
        closeFlyouts(); play('click'); app.setTool(m);
      }, 'menuitemradio');
      b.dataset.tool = m;
      if (tk) titled.push([b, tl, 'tool:' + m]);
      items.push(b);
      return b;
    });
    const panelId = 'tb-fly-' + gid;
    // Mode groups (TOOL_SECTIONS) lay their items out as headed columns; the others are a plain list.
    /** @type {{head:HTMLElement, items:HTMLButtonElement[], box:HTMLElement}[]} */
    const sections = [];
    let panelBody = panelItems;
    if (TOOL_SECTIONS[gid]) {
      const byId = new Map(members.map((m, n) => [m, panelItems[n]]));
      for (const [title, ids] of TOOL_SECTIONS[gid]) {
        const secItems = ids.map((id) => byId.get(id)).filter(Boolean);
        if (!secItems.length) continue;
        const head = el('div.tb-fly-h', { role: 'presentation', text: title });
        const box = el('div.tb-fly-sec', { role: 'group', 'aria-label': title }, head, secItems);
        sections.push({ head, items: secItems, box });
      }
      panelBody = sections.map((x) => x.box);
      // keyboard order follows the columns
      items.length = 0;
      for (const x of sections) items.push(...x.items);
    }
    const panel = el(sections.length > 1 ? 'div.tb-flyout.tb-fly-cols' : 'div.tb-flyout', { id: panelId, role: 'menu', 'data-group': gid, 'aria-label': `${label} tools` }, panelBody);
    document.body.appendChild(panel);
    /** @type {any} */
    const g = { id: gid, btn: null, panel, icon: gicon, shown: gicon, items, tools: toolIds, sections };
    // WAI-ARIA menu button: Enter/Space (click with detail 0) and ArrowDown/ArrowUp open and focus an item
    const btn = tbButton(gicon, label, TOOL_SECTIONS[gid] ? `${label} tools ▾` : `${label} ▾`, (ev) => {
      if (openGroup === g) { closeFlyouts(); return; }
      const fromKeyboard = !!ev && ev.detail === 0;
      openFlyout(g, fromKeyboard ? 0 : undefined);
    });
    btn.classList.add('tb-grp');
    btn.dataset.group = gid;
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', panelId);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation(); // do not pan the map
        if (openGroup !== g) openFlyout(g, e.key === 'ArrowUp' ? -1 : 0);
        else g.items[e.key === 'ArrowUp' ? g.items.length - 1 : 0].focus({ preventScroll: true });
      } else if (e.key === 'Escape' && openGroup === g) {
        e.preventDefault();
        e.stopPropagation();
        closeFlyouts();
      }
    });
    // Menu keys: arrows/Home/End move between items; Escape closes; Tab closes and lets focus move on.
    panel.addEventListener('keydown', (e) => {
      const n = g.items.length;
      const i = g.items.indexOf(/** @type {any} */ (document.activeElement));
      const go = (j) => { e.preventDefault(); e.stopPropagation(); g.items[j].focus({ preventScroll: true }); };
      if (e.key === 'ArrowDown') go(i < 0 ? 0 : (i + 1) % n);
      else if (e.key === 'ArrowUp') go(i < 0 ? n - 1 : (i - 1 + n) % n);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(n - 1);
      else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && g.sections.length > 1) {
        // jump to the same row of the next/previous visible column
        const vis = g.sections.filter((x) => x.box.style.display !== 'none');
        const si = vis.findIndex((x) => x.items.includes(/** @type {any} */ (document.activeElement)));
        const row = si < 0 ? 0 : vis[si].items.indexOf(/** @type {any} */ (document.activeElement));
        const to = vis[((si < 0 ? 0 : si) + (e.key === 'ArrowRight' ? 1 : -1) + vis.length) % vis.length];
        go(g.items.indexOf(to.items[Math.min(row, to.items.length - 1)]));
      }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFlyouts(); }
      else if (e.key === 'Tab') closeFlyouts(false);
    });
    btn.appendChild(el('span.tb-caret', { text: '▾' }));
    g.btn = btn;
    groups.push(g);
  }
  const groupBtn = (id) => { const g = groups.find((x) => x.id === id); return g ? g.btn : null; };
  // Dismiss on outside click / Escape / resize.
  // (Escape is handled by the panel and trigger keydown listeners above, which stop propagation so the
  // game's Escape handling does not also cancel a tool or close a window.)
  document.addEventListener('pointerdown', (e) => {
    if (!openGroup) return;
    const t = /** @type {Node} */ (e.target);
    if (openGroup.panel.contains(t) || openGroup.btn.contains(t)) return;
    closeFlyouts();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFlyouts(); });
  window.addEventListener('resize', closeFlyouts);

  const sep = () => el('div.tb-sep');
  const cat = (...xs) => xs.flat().filter(Boolean);

  // Main menu entry: the "S" logo button (always visible, also on phones where the brand text hides)
  root.appendChild(el('button.tb-menu-btn', { type: 'button', text: 'S', title: 'Main menu (title screen)', 'aria-label': 'Main menu', onclick: () => openTitleMenu(app) }));
  root.appendChild(el('div.tb-brand', null, el('span.tb-name', { text: 'Singularity' })));
  root.appendChild(el('div.tb-group', { 'aria-label': 'Speed' }, speedBtns));
  root.appendChild(sep());
  const makeUndoSvg = () => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = typeof document.createElementNS === 'function'
      ? document.createElementNS(NS, 'svg')
      : el('svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/>';
    return svg;
  };
  const undoBadge = el('span.tb-badge.tb-undo-badge', { 'aria-hidden': 'true' });
  const undoBtn = /** @type {HTMLButtonElement} */ (el('button.tb-btn.hud-btn.tb-undo-btn', {
    type: 'button',
    title: 'Undo last build (Ctrl+Z)',
    'aria-label': 'Undo last build',
    onclick: () => {
      const res = performUndoBuild(app);
      play(res && res.ok ? 'click' : 'error');
      refresh();
    },
  }, makeUndoSvg(), el('span.tb-label', { text: 'Undo' }), undoBadge));
  undoBtn.dataset.action = 'undo';
  const syncUndo = () => {
    const count = app.game?.state?.undoStack?.length || 0;
    undoBtn.disabled = count === 0;
    undoBtn.setAttribute('aria-disabled', String(count === 0));
    undoBadge.textContent = count > 0 ? String(count) : '';
    undoBadge.hidden = count === 0;
    undoBtn.title = count > 0 ? `Undo last build (${count}) (Ctrl+Z)` : 'Undo last build (Ctrl+Z)';
  };
  root.appendChild(el('div.tb-group', { 'aria-label': 'Build tools' }, cat(groupBtn('rail'), groupBtn('road'), groupBtn('water'), groupBtn('air'), groupBtn('landscape'), toolBtns, undoBtn)));
  root.appendChild(sep());
  const cmdBtn = el('button.tb-btn.hud-btn.tb-cmd-btn', {
    type: 'button',
    title: 'Quick Search (Ctrl+K)',
    'aria-label': 'Quick Search (Ctrl+K)',
    onclick: () => {
      play('click');
      if (typeof app.openCommandPalette === 'function') app.openCommandPalette();
      else if (typeof app.commandPalette?.toggle === 'function') app.commandPalette.toggle();
      else if (typeof app.commandPalette?.open === 'function') app.commandPalette.open();
      else if (typeof window !== 'undefined' && typeof KeyboardEvent === 'function') {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true }));
      }
    },
  }, icon('query'), el('span.tb-label', { text: 'Ctrl+K' }));
  cmdBtn.dataset.action = 'commandPalette';
  const routeWizardBtn = tbButton('vehicles', 'New Route', 'Quick Route Wizard — create a bus or train line in 1 flow', () => {
    play('click');
    app.open('routeWizard');
  });
  routeWizardBtn.classList.add('tb-route-btn');
  routeWizardBtn.dataset.action = 'routeWizard';
  const civRtsBtn = tbButton('goals', '⚔️ Civ RTS', 'Start Civilization + RTS Mode (Stone Age to AI Singularity)', () => {
    play('click');
    if (typeof app.startCivRtsMode === 'function') {
      app.startCivRtsMode();
    } else if (typeof app.game?.startCivRtsMode === 'function') {
      app.game.startCivRtsMode();
      const cc = app.game?.state?.civBuildings?.find((b) => b && b.factionId === 1 && b.typeId === 'civic_center');
      if (cc && typeof app.centerOn === 'function') app.centerOn(cc.x + 1, cc.y + 1);
      app.civRtsHud?.update?.();
    }
    refresh();
  });
  civRtsBtn.classList.add('tb-civ-rts-btn');
  civRtsBtn.dataset.action = 'civRts';
  root.appendChild(el('div.tb-group', { 'aria-label': 'Windows' }, cat(routeWizardBtn, /* one game: no separate 'start Civ RTS' toggle; the campaign always runs it */ winBtns.slice(0, 2), groupBtn('lists'), groupBtn('stats'), groupBtn('shots'), winBtns.slice(2), cmdBtn, sound, volSlider)));

  // ---- Native Unified Civ-RTS & Spline Transit Toolbar Group (shown when civRtsMode is active) ----
  const runUnified = (actionId, fallbackFn) => {
    play('click');
    if (typeof app.civRtsHud?.triggerUnifiedAction === 'function' && app.civRtsHud.triggerUnifiedAction(actionId)) {
      refresh();
      return;
    }
    if (typeof fallbackFn === 'function') fallbackFn();
    app.civRtsHud?.update?.();
    refresh();
  };
  const armSpline = (kind, opts) => {
    play('click');
    app.setTool(null);
    app.rtsController?.setPendingBuild?.(null);
    const sbt = app.splineBuildTool;
    if (sbt && typeof sbt.arm === 'function') {
      const wantBridge = Boolean(opts && opts.isBridge);
      const curBridge = typeof sbt.isBridge === 'function' ? sbt.isBridge() : false;
      if (sbt.isArmed?.() && sbt.getKind?.() === kind && curBridge === wantBridge) {
        sbt.disarm();
      } else {
        sbt.arm(kind, opts);
      }
    } else if (kind === 'rail') {
      app.setTool('rail');
    } else if (opts?.isBridge) {
      app.setTool('viaduct');
    } else {
      app.setTool('road');
    }
    app.civRtsHud?.update?.();
    refresh();
  };
  const makeUnifiedTbBtn = (actionId, ic, label, title, onClick) => {
    const b = tbButton(ic, label, title, onClick);
    b.classList.add('tb-civ-unified-btn');
    b.dataset.civAction = actionId;
    return b;
  };
  const makeUnifiedFlyout = (id, label, iconName, entries) => {
    const panel = el('div.tb-flyout', {
      id: 'tb-flyout-' + id, role: 'menu', 'data-group': id, 'aria-label': label,
    });
    const items = [];
    for (const [actionId, ic, text, title, handler] of entries) {
      const item = flyItem(ic, text, '', () => {
        closeFlyouts(false);
        handler();
      });
      item.title = title;
      item.dataset.civAction = actionId;
      panel.appendChild(item);
      items.push(item);
    }
    document.body.appendChild(panel);
    /** @type {any} */
    const g = { id, btn: null, panel, icon: iconName, shown: iconName, items, tools: [] };
    const btn = tbButton(iconName, label, `${label} ▾`, (ev) => {
      if (openGroup === g) { closeFlyouts(); return; }
      openFlyout(g, ev && ev.detail === 0 ? 0 : undefined);
    });
    btn.classList.add('tb-grp', 'tb-civ-unified-btn');
    btn.dataset.group = id;
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', panel.id);
    btn.appendChild(el('span.tb-caret', { text: '▾' }));
    g.btn = btn;
    groups.push(g);
    return { g, btn, items };
  };

  // Top-level primary Unified Civ-RTS buttons (keeps #toolbar single-row at 1024px-1440px)
  const civSplineRoadBtn = makeUnifiedTbBtn('build-road', 'road', 'Sp.Road', 'Draw free-form Spline Road', () => armSpline('road'));
  const civSplineRailBtn = makeUnifiedTbBtn('build-rail', 'rail', 'Sp.Rail', 'Draw free-form Spline Railway', () => armSpline('rail'));
  const civSplineBridgeBtn = makeUnifiedTbBtn('build-bridge', 'interchange', 'Bridge', 'Build a Spline Bridge across water', () => armSpline('road', { isBridge: true, elevated: true }));
  const civBuildingsBtn = makeUnifiedTbBtn('build-structures', 'towns', 'Civ Build', 'Show Civilization & Military Buildings', () => runUnified('build-structures'));

  // Native flyout 1: Fleet & Army spawns
  const civFleetFlyout = makeUnifiedFlyout('civ-fleet', 'Fleet', 'vehicles', [
    ['spawn-train', 'railDepot', 'Train', 'Quick-spawn a Train on your spline railway', () => runUnified('spawn-train')],
    ['spawn-bus', 'bus', 'Bus', 'Quick-spawn a Bus on your spline road', () => runUnified('spawn-bus')],
    ['spawn-truck', 'truck', 'Truck', 'Quick-spawn a Cargo Truck on your spline road', () => runUnified('spawn-truck')],
    ['spawn-car', 'roadDepot', 'Car', 'Quick-spawn a Car on your spline road', () => runUnified('spawn-car')],
    ['spawn-cargo-plane', 'airport', 'Plane', 'Quick-spawn a Cargo Plane', () => runUnified('spawn-cargo-plane', () => app.game?.spawnUnifiedAirOrNavalCraft?.({ kind: 'air', craftType: 'cargo_plane', factionId: 1 }))],
    ['spawn-cargo-ship', 'dock', 'Ship', 'Quick-spawn a Cargo Ship', () => runUnified('spawn-cargo-ship', () => app.game?.spawnUnifiedAirOrNavalCraft?.({ kind: 'naval', craftType: 'cargo_ship', factionId: 1 }))],
    ['train-chariot', 'vehicles', 'Chariot', 'Train a War Chariot', () => runUnified('train-chariot')],
    ['train-infantry', 'goals', 'Army', 'Train best unlocked Infantry / Army unit', () => runUnified('train-infantry')],
  ]);

  // Native flyout 2: Civ Windows & Info
  const civInfoFlyout = makeUnifiedFlyout('civ-info', 'Civ', 'hq', [
    ['diplomacy', 'news', 'Diplomacy', 'Open Diplomacy & Victory Paths', () => runUnified('diplomacy', () => app.civRtsHud?.toggleDiplomacy?.())],
    ['skirmish', 'map', 'Skirmish', 'Open Skirmish Map & Faction Presets', () => runUnified('skirmish', () => app.civRtsHud?.toggleSkirmish?.())],
    ['wonders', 'hq', 'Wonders', 'Show World Wonders in build palette', () => runUnified('wonders')],
    ['models', 'objects', 'Models', 'Open Unit & Vehicle Model Viewer', () => runUnified('models', () => app.civRtsHud?.openModelViewer?.())],
  ]);
  const [civDiplomacyBtn, civSkirmishBtn, civWondersBtn] = civInfoFlyout.items;

  const civUnifiedBtns = [
    civSplineRoadBtn, civSplineRailBtn, civSplineBridgeBtn, civBuildingsBtn,
    civFleetFlyout.btn, civInfoFlyout.btn,
  ];
  const civUnifiedSep = sep();
  civUnifiedSep.classList.add('tb-civ-unified-sep');
  const civUnifiedGroup = el('div.tb-group.tb-civ-unified-group', { 'aria-label': 'Unified Civ & Transit' }, civUnifiedBtns);
  civUnifiedSep.style.display = 'none';
  civUnifiedGroup.style.display = 'none';
  root.appendChild(civUnifiedSep);
  root.appendChild(civUnifiedGroup);

  // ---- compact screens (phones / short landscape): two drawer buttons replace the long tool row ----
  // "Build" and "Windows" open bottom-sheet grids built from the *same* buttons (moved, not cloned, so
  // active state, hotkey titles and editor-mode hiding keep working). Desktop keeps the full toolbar.
  const COMPACT_QUERY = '(max-width: 640px), (max-height: 500px)';
  const compactMq = typeof matchMedia === 'function' ? matchMedia(COMPACT_QUERY) : null;
  /** @type {{node:HTMLElement, parent:Node|null, next:Node|null}[]} */
  const drawerMoved = [];
  /** @type {{target:HTMLElement, nodes:HTMLElement[]}[]} */
  const drawerPlans = [];
  const groupById = (id) => groups.find((x) => x.id === id);
  /** Add a titled icon/label grid section to a drawer panel; returns the grid. */
  const drawerSection = (panel, title) => {
    const grid = el('div.tb-drawer-grid');
    panel.appendChild(el('div.tb-drawer-sec', null, el('div.tb-drawer-h', { text: title }), grid));
    return grid;
  };
  /** Remember which nodes belong in a drawer target, in visual order. */
  const planDrawer = (target, nodes) => drawerPlans.push({ target, nodes: nodes.filter(Boolean) });
  /**
   * Build a drawer: a menu button in the toolbar + a panel of moved buttons.
   * @param {string} id @param {string} label @param {string} iconName
   */
  const makeDrawer = (id, label, iconName) => {
    const panel = el('div.tb-flyout.tb-drawer', {
      id: 'tb-drawer-' + id, role: 'menu', 'data-group': 'drawer-' + id, 'aria-label': label,
    });
    document.body.appendChild(panel);
    /** @type {any} */
    const g = { id: 'drawer-' + id, btn: null, panel, icon: iconName, shown: iconName, items: [], tools: [] };
    const btn = tbButton(iconName, label, `${label} ▸`, (ev) => {
      if (openGroup === g) { closeFlyouts(); return; }
      openFlyout(g, ev && ev.detail === 0 ? 0 : undefined);
    });
    btn.classList.add('tb-grp', 'tb-drawer-btn');
    btn.dataset.group = g.id;
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', panel.id);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (openGroup !== g) openFlyout(g, e.key === 'ArrowUp' ? -1 : 0);
        else g.items[e.key === 'ArrowUp' ? g.items.length - 1 : 0].focus({ preventScroll: true });
      } else if (e.key === 'Escape' && openGroup === g) {
        e.preventDefault();
        e.stopPropagation();
        closeFlyouts();
      }
    });
    panel.addEventListener('keydown', (e) => {
      const n = g.items.length;
      const i = g.items.indexOf(/** @type {any} */ (document.activeElement));
      const go = (j) => { e.preventDefault(); e.stopPropagation(); g.items[j].focus({ preventScroll: true }); };
      if (e.key === 'ArrowDown') go(i < 0 ? 0 : (i + 1) % n);
      else if (e.key === 'ArrowUp') go(i < 0 ? n - 1 : (i - 1 + n) % n);
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFlyouts(); }
      else if (e.key === 'Tab') closeFlyouts(false);
    });
    btn.appendChild(el('span.tb-caret', { text: '▾' }));
    // picking any entry closes the drawer (top-level tool/window buttons do not close flyouts themselves)
    panel.addEventListener('click', (e) => {
      const t = /** @type {any} */ (e.target);
      if (t && typeof t.closest === 'function' && t.closest('button')) closeFlyouts(false);
    });
    g.btn = btn;
    groups.push(g);
    root.appendChild(btn);
    return g;
  };
  const buildDrawer = makeDrawer('build', 'Build', 'terraform');
  for (const gid of ['rail', 'road', 'water', 'air', 'landscape']) {
    const g = groupById(gid);
    if (!g || !g.items.length) continue;
    const grid = drawerSection(buildDrawer.panel, g.btn.getAttribute('aria-label') || gid);
    planDrawer(grid, g.items);
    buildDrawer.items.push(...g.items);
  }
  const buildToolsGrid = drawerSection(buildDrawer.panel, 'General');
  planDrawer(buildToolsGrid, [...toolBtns, undoBtn]);
  buildDrawer.items.push(...toolBtns, undoBtn);
  const winDrawer = makeDrawer('windows', 'Windows', 'settings');
  winDrawer.panel.classList.add('tb-drawer-win');
  const civDrawerGrid = drawerSection(winDrawer.panel, 'Unified Civ & Transit');
  planDrawer(civDrawerGrid, civUnifiedBtns);
  winDrawer.items.push(...civUnifiedBtns);
    const winToolsGrid = drawerSection(winDrawer.panel, 'Windows');
  planDrawer(winToolsGrid, [civRtsBtn, routeWizardBtn, ...winBtns]);
  winDrawer.items.push(civRtsBtn, routeWizardBtn, ...winBtns);
  for (const gid of ['lists', 'stats', 'shots']) {
    const g = groupById(gid);
    if (!g || !g.items.length) continue;
    const grid = drawerSection(winDrawer.panel, g.btn.getAttribute('aria-label') || gid);
    planDrawer(grid, g.items);
    winDrawer.items.push(...g.items);
  }
  const drawerFoot = el('div.tb-drawer-foot');
  winDrawer.panel.appendChild(drawerFoot);
  planDrawer(drawerFoot, [cmdBtn, sound, volSlider]);
  winDrawer.items.push(cmdBtn, sound);
  /**
   * Switch the toolbar between full (desktop) and compact (phone) layouts.
   * @param {boolean} [force]
   */
  const applyCompact = (force) => {
    const on = typeof force === 'boolean' ? force : !!(compactMq && compactMq.matches);
    if (on === root.classList.contains('tb-compact')) return;
    closeFlyouts();
    if (on) {
      for (const { target, nodes } of drawerPlans) {
        for (const node of nodes) {
          drawerMoved.push({ node, parent: node.parentNode, next: node.nextSibling });
          target.appendChild(node);
        }
      }
      root.classList.add('tb-compact');
    } else {
      for (let i = drawerMoved.length - 1; i >= 0; i--) {
        const { node, parent, next } = drawerMoved[i];
        if (!parent) continue;
        if (next && next.parentNode === parent) parent.insertBefore(node, next);
        else parent.appendChild(node);
      }
      drawerMoved.length = 0;
      root.classList.remove('tb-compact');
    }
    refit();
  };

  /** Greys out airport tools whose type is not introduced yet (tooltip: available from <year>). */
  /** Scenario editor: only landscape tools (terraform, trees, towns, industries, canals, objects) stay; the rest are hidden. Also applies setting-based visibility. */
  const applyEditorMode = () => {
    const state = app.game && app.game.state;
    const on = !!(state && state.editor);
    const itemId = (b) => b.dataset.tool || (b.dataset.win ? `win:${b.dataset.win}` : undefined);
    const allowed = (b) => (!on || !b.dataset.tool || EDITOR_TOOLS.includes(b.dataset.tool)) && toolShownForSettings(state, itemId(b));
    for (const g of groups) {
      if (g.id === 'lists') continue; // windows only
      for (const b of g.items) b.style.display = allowed(b) ? '' : 'none';
      // a column whose tools are all hidden (editor mode, feature flags, settings) hides with its heading
      for (const x of g.sections || []) x.box.style.display = x.items.some(allowed) ? '' : 'none';
      const hide = on && !g.items.some(allowed);
      g.btn.style.display = hide ? 'none' : '';
      if (hide && openGroup === g) closeFlyouts();
    }
    for (const b of toolBtns) b.style.display = allowed(b) ? '' : 'none';
    for (const b of winBtns) b.style.display = allowed(b) ? '' : 'none';
    if (on) {
      import('./windows/scenarioEditor.js')
        .then((m) => m.syncEditorBanner(app.game, app))
        .catch(() => {});
    } else if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      const b = document.getElementById('editor-banner');
      if (b) b.remove();
    }
  };
  const applyAirAvailability = () => {
    const year = calendarYearOf(app.game.state);
    for (const g of groups) for (const b of g.items) {
      const tid = b.dataset.tool;
      const late = tid ? airportLocked(tid, year, app.game.state) : null;
      b.classList.toggle('tb-locked', !!late);
      b.setAttribute('aria-disabled', late ? 'true' : 'false');
      if (late) b.title = late;
      else if (tid && AIRPORT_TOOL_TYPE[tid]) b.title = toolInfo.get(tid)[1];
    }
  };
  /** Tool id last announced (undefined until the first refresh, so startup is silent). */
  let lastTool = undefined;
  const refresh = () => {
    syncUndo();
    syncSoundControls();
    const civOn = !!app.game?.state?.settings?.civRtsMode;
    civRtsBtn.classList.toggle('active', civOn);
    civRtsBtn.setAttribute('aria-pressed', String(civOn));
    const wasCivVisible = civUnifiedGroup.style.display !== 'none';
    civUnifiedSep.style.display = civOn ? '' : 'none';
    civUnifiedGroup.style.display = civOn ? '' : 'none';
    const sbt = app.splineBuildTool;
    const sbtArmed = !!sbt?.isArmed?.();
    const sbtKind = sbtArmed ? sbt.getKind?.() : null;
    const sbtBridge = sbtArmed && typeof sbt?.isBridge === 'function' ? !!sbt.isBridge() : false;
    if (civDrawerGrid.parentElement) civDrawerGrid.parentElement.style.display = civOn ? '' : 'none';
    const roadOn = sbtArmed && sbtKind === 'road' && !sbtBridge;
    const railOn = sbtArmed && sbtKind === 'rail' && !sbtBridge;
    civSplineRoadBtn.classList.toggle('active', roadOn);
    civSplineRoadBtn.setAttribute('aria-pressed', String(roadOn));
    civSplineRailBtn.classList.toggle('active', railOn);
    civSplineRailBtn.setAttribute('aria-pressed', String(railOn));
    civSplineBridgeBtn.classList.toggle('active', sbtArmed && sbtBridge);
    civSplineBridgeBtn.setAttribute('aria-pressed', String(sbtArmed && sbtBridge));
    const hud = app.civRtsHud;
    const activeTab = typeof hud?.getActiveUnifiedTab === 'function' ? hud.getActiveUnifiedTab() : null;
    const buildOn = civOn && activeTab === 'civ';
    const wondersOn = civOn && activeTab === 'wonders';
    const diploOn = civOn && !!hud?.isDiplomacyOpen?.();
    const skirmOn = civOn && !!hud?.isSkirmishOpen?.();
    civBuildingsBtn.classList.toggle('active', buildOn);
    civBuildingsBtn.setAttribute('aria-pressed', String(buildOn));
    civDiplomacyBtn.classList.toggle('active', diploOn);
    civDiplomacyBtn.setAttribute('aria-pressed', String(diploOn));
    civSkirmishBtn.classList.toggle('active', skirmOn);
    civSkirmishBtn.setAttribute('aria-pressed', String(skirmOn));
    civWondersBtn.classList.toggle('active', wondersOn);
    civWondersBtn.setAttribute('aria-pressed', String(wondersOn));
    if (wasCivVisible !== civOn) { fitToolbar(root); scrollHint(root); }
    applyAirAvailability();
    applyEditorMode();
    for (const b of speedBtns) { const on = Number(b.dataset.speed) === app.speed; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
    const cur = app.tool ? app.tool.id : null;
    if (cur !== lastTool) {
      if (lastTool !== undefined && cur) announce(`${(toolInfo.get(cur) || [0, cur])[1]} selected`);
      lastTool = cur;
    }
    for (const b of toolBtns) { const on = !!cur && cur === b.dataset.tool; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
    for (const g of groups) for (const b of g.items) if (b.dataset.toggle) { const on = b.dataset.toggle === 'metroOverlay' ? !!app.renderer.showMetro : b.dataset.toggle === 'bottlenecks' ? !!(app.renderer.overlay && app.renderer.overlay.bottlenecks) : b.dataset.toggle === 'environmentOverlay' ? !!(app.renderer.overlay && app.renderer.overlay.environment) : !!app.renderer.showLinks; b.setAttribute('aria-checked', String(on)); b.classList.toggle('active', on); }
    for (const g of groups) {
      const inGroup = !!cur && g.tools.includes(cur);
      g.btn.classList.toggle('active', inGroup);
      for (const b of g.items) {
        const on = !!cur && b.dataset.tool === cur;
        b.classList.toggle('active', on);
        if (b.getAttribute('role') === 'menuitemradio') b.setAttribute('aria-checked', String(on));
      }
      // while a tool from this group is active, show that tool's icon on the group button
      const want = inGroup ? toolInfo.get(cur)[2] : g.icon;
      if (g.shown !== want) {
        g.btn.replaceChild(icon(want), g.btn.firstChild);
        g.shown = want;
      }
    }
    civInfoFlyout.btn.classList.toggle('active', diploOn || skirmOn || wondersOn);
    civInfoFlyout.btn.setAttribute('aria-pressed', String(diploOn || skirmOn || wondersOn));
  };
  refresh();
  setInterval(() => { applyAirAvailability(); syncUndo(); }, 1000)?.unref?.(); // cheap; picks up year & undo stack changes within a second
  const refit = () => { fitToolbar(root); scrollHint(root); };
  refit();
  // compact layout (Build/Windows drawers) for phones and short landscape screens
  applyCompact();
  if (compactMq && typeof compactMq.addEventListener === 'function') compactMq.addEventListener('change', () => applyCompact());
  else window.addEventListener('resize', () => applyCompact());
  root.addEventListener('scroll', () => scrollHint(root), { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(refit).observe(root);
  else window.addEventListener('resize', refit);
  retitle();
  bindGlobalUndoHotkey(app);
  return { refresh, update: refresh, toggleSound };
}

/** Density levels tried in order until every button fits (CSS: #toolbar.tb-fit-N). */
const FIT_LEVELS = ['tb-fit-0', 'tb-fit-1', 'tb-fit-2', 'tb-fit-3'];
/** Wrapped level (tight icons on several rows) for tablets/phones. */
const WRAP_LEVEL = 'tb-fit-4';
/** Height of one wrapped toolbar row in px (button 34 + row gap 3). */
const WRAP_ROW_PX = 37;
/** Extra row height when CSS sizes buttons for touch (pointer: coarse -> 44 px + gap). */
const WRAP_ROW_TOUCH = 10;
/** Media query matching coarse (touch) pointers; the CSS touch-target block uses the same query. */
const COARSE = '(pointer: coarse)';

/**
 * Pick the roomiest toolbar density whose content fits the width (labels, small labels, icons, tight icons),
 * then tight icons wrapped onto up to 2 rows (3-4 on tall portrait screens, none on short landscape screens),
 * first keeping button groups together, then with groups dissolved (phones).
 * If even that does not fit, the single tight row scrolls horizontally.
 * @param {HTMLElement} root
 */
function fitToolbar(root) {
  const all = [...FIT_LEVELS, WRAP_LEVEL];
  const coarse = typeof matchMedia === 'function' && matchMedia(COARSE).matches;
  const rowPx = WRAP_ROW_PX + (coarse ? WRAP_ROW_TOUCH : 0);
  for (const cls of FIT_LEVELS) {
    root.classList.remove(...all, 'tb-flat');
    root.classList.add(cls);
    if (root.scrollWidth <= root.clientWidth + 1) return;
  }
  const h = window.innerHeight || 800;
  const maxRows = h < 500 ? 2 : h < 700 ? 2 : h < 800 ? 3 : 4; // phone landscape (h<500): 2 rows, not a scrolled row
  if (maxRows < 2) return;
  const fits = () => root.scrollHeight <= maxRows * rowPx + 8 && root.scrollWidth <= root.clientWidth + 1;
  root.classList.remove(...all, 'tb-flat');
  root.classList.add(WRAP_LEVEL);
  if (fits()) return;
  root.classList.add('tb-flat');
  if (fits()) return;
  root.classList.remove(WRAP_LEVEL, 'tb-flat');
  root.classList.add('tb-fit-3');
}

/**
 * Mark the toolbar when it scrolls horizontally and is not at its right end, so the CSS can fade the
 * cut-off edge (touch targets are 44 px wide, which does not fit every button on a phone).
 * @param {HTMLElement} root
 */
function scrollHint(root) {
  const over = root.scrollWidth > root.clientWidth + 1;
  const atEnd = root.scrollLeft + root.clientWidth >= root.scrollWidth - 2;
  root.dataset.scroll = over && !atEnd ? 'more' : '';
}
