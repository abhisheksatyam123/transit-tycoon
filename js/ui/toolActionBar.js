/**
 * Floating contextual Tool Action Bar (bottom-center of #viewport).
 * Surfaces 1-click build controls (shape, level, RCT curve actions, city building picker/rotate,
 * zone R/C/I/Clear switcher, builder panel, undo, done) so players never have to memorize hotkeys.
 */
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';

const SHAPES = [
  { id: 'L', label: 'Straight', title: 'Straight / L-bend (C)' },
  { id: 'diag', label: 'Diag', title: 'Diagonal 45° (C)' },
  { id: 'curve', label: 'Curve', title: 'Curve / Curved Bridge (C)' },
  { id: 'circle', label: 'Circle', title: 'Circle / Roundabout (C)' },
];

const LEVELS = [
  { id: 'normal', label: 'Ground', title: 'Surface level (U)' },
  { id: 'tunnel', label: 'Tunnel', title: 'Underground tunnel (U)' },
  { id: 'bridge', label: 'Bridge', title: 'Elevated bridge (U)' },
];

const ZONES = [
  { id: 'R', key: 'R', label: 'Residential (R)', title: 'Residential zone (C cycles)', cls: 'tab-zone-R' },
  { id: 'C', key: 'C', label: 'Commercial (C)', title: 'Commercial zone (C cycles)', cls: 'tab-zone-C' },
  { id: 'I', key: 'I', label: 'Industrial (I)', title: 'Industrial / Office zone (C cycles)', cls: 'tab-zone-I' },
  { id: null, key: 'clear', label: 'Clear', title: 'Clear zone (C cycles)', cls: 'tab-zone-clear' },
];

const UTILITY_LINK_KINDS = [
  { id: 'power_line', label: 'Power Line', title: 'Power line corridor (X cycles)' },
  { id: 'water_pipe', label: 'Water Pipe', title: 'Water pipe corridor (X cycles)' },
  { id: 'heating_pipe', label: 'Heating Pipe', title: 'District heating pipe corridor (X cycles)' },
];

const CONDUIT_KINDS = [
  { id: 'conveyor', label: 'Conveyor', title: 'Bulk conveyor belt (X cycles)' },
  { id: 'pipeline', label: 'Pipeline', title: 'Fluid pipeline (X cycles)' },
];

/**
 * Fallback human-readable label from a camelCase tool id (e.g. 'busStop' -> 'Bus Stop').
 * @param {string} id
 * @returns {string}
 */
function humanizeToolId(id) {
  if (!id) return 'Tool';
  return String(id)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}

/**
 * Create the contextual floating Tool Action Bar mounted inside `#viewport`.
 * @param {HTMLElement} viewportEl
 * @param {any} app
 * @returns {{ el: HTMLElement, update: () => void, destroy: () => void }}
 */
export function createToolActionBar(viewportEl, app) {
  const el = document.createElement('div');
  el.id = 'tool-action-bar';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', 'Active tool controls');
  el.hidden = true;

  // Prevent clicks/taps on the floating bar from bubbling to map canvas handlers.
  const stopEvt = (e) => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation(); };
  el.addEventListener('pointerdown', stopEvt);
  el.addEventListener('mousedown', stopEvt);

  if (viewportEl && typeof viewportEl.appendChild === 'function') {
    viewportEl.appendChild(el);
  }

  let lastSig = '';

  /**
   * Build a button element.
   * @param {string} text
   * @param {{ cls?: string, title?: string, ariaLabel?: string, active?: boolean, action?: string, onClick?: () => void }} opts
   */
  function makeBtn(text, opts = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = opts.cls ? `tab-btn ${opts.cls}` : 'tab-btn';
    btn.textContent = text;
    if (opts.title) btn.setAttribute('title', opts.title);
    if (opts.ariaLabel) btn.setAttribute('aria-label', opts.ariaLabel);
    if (opts.action) btn.setAttribute('data-action', opts.action);
    if (opts.active !== undefined) {
      btn.setAttribute('aria-pressed', opts.active ? 'true' : 'false');
      if (opts.active) btn.classList.add('active');
    }
    if (opts.onClick) {
      btn.addEventListener('click', (e) => {
        stopEvt(e);
        opts.onClick();
      });
    }
    return btn;
  }

  function makeSep() {
    const sep = document.createElement('span');
    sep.className = 'tab-sep';
    sep.setAttribute('aria-hidden', 'true');
    return sep;
  }

  function makeGroup(label, cls = '') {
    const grp = document.createElement('div');
    grp.className = cls ? `tab-group ${cls}` : 'tab-group';
    if (label) grp.setAttribute('aria-label', label);
    return grp;
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
    if (Array.isArray(node.children) && node.children.length > 0) {
      for (let i = node.children.length - 1; i >= 0; i--) {
        if (typeof node.removeChild === 'function') node.removeChild(node.children[i]);
      }
    }
  }

  function renderRoadOrRail(tool, opts) {
    const toolId = tool.id;
    const shape = opts.shape || 'L';
    const level = opts.level || opts.railMode || 'normal';

    // Active tool badge
    const badge = document.createElement('span');
    badge.className = `tab-badge tab-badge-${toolId}`;
    badge.textContent = toolId === 'rail' ? 'Rail' : 'Road';
    el.appendChild(badge);

    el.appendChild(makeSep());

    // Shape segmented pills
    const shapeSeg = makeGroup('Shape', 'tab-seg');
    for (const s of SHAPES) {
      shapeSeg.appendChild(makeBtn(s.label, {
        cls: 'tab-seg-btn',
        title: s.title,
        active: shape === s.id,
        action: `shape:${s.id}`,
        onClick: () => {
          tool.setOption?.('shape', s.id);
          update();
        },
      }));
    }
    el.appendChild(shapeSeg);

    el.appendChild(makeSep());

    // Level segmented pills
    const levelSeg = makeGroup('Level', 'tab-seg');
    for (const lv of LEVELS) {
      levelSeg.appendChild(makeBtn(lv.label, {
        cls: 'tab-seg-btn',
        title: lv.title,
        active: level === lv.id,
        action: `level:${lv.id}`,
        onClick: () => {
          tool.setOption?.('level', lv.id);
          update();
        },
      }));
    }
    el.appendChild(levelSeg);

    // Inline RCT curve controls when shape === 'curve'
    if (shape === 'curve') {
      el.appendChild(makeSep());
      const rctGrp = makeGroup('Curve controls', 'tab-rct');
      rctGrp.appendChild(makeBtn('Build ↵', {
        cls: 'tab-rct-btn tab-rct-build',
        title: 'Build next curve piece (Enter)',
        action: 'rct:build',
        onClick: () => {
          tool.setOption?.('rctBuild', true);
          update();
        },
      }));
      rctGrp.appendChild(makeBtn('↻', {
        cls: 'tab-rct-btn',
        title: 'Rotate curve direction (R)',
        ariaLabel: 'Rotate curve direction',
        action: 'rct:rotate',
        onClick: () => {
          tool.setOption?.('rctRotate', true);
          update();
        },
      }));
      rctGrp.appendChild(makeBtn('⌫', {
        cls: 'tab-rct-btn',
        title: 'Undo last curve piece (Backspace)',
        ariaLabel: 'Undo last curve piece',
        action: 'rct:undo',
        onClick: () => {
          tool.setOption?.('rctUndo', true);
          update();
        },
      }));
      el.appendChild(rctGrp);
    }

    el.appendChild(makeSep());

    // Panel toggle + Done (Esc)
    const actionsGrp = makeGroup('Actions', 'tab-actions');
    actionsGrp.appendChild(makeBtn('Panel', {
      cls: 'tab-panel-btn',
      title: `Open ${toolId === 'rail' ? 'Rail' : 'Road'} Builder panel`,
      action: 'panel',
      onClick: () => {
        app.open?.(`${toolId}Builder`);
      },
    }));
    actionsGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(actionsGrp);
  }

  function renderRailStation(tool, opts) {
    const axis = opts.axis === 'y' ? 'y' : 'x';
    const length = opts.length || 3;
    const platforms = opts.platforms || 1;
    const style = opts.style || 'standard';
    const levelGround = !!opts.levelGround;
    const styles = Array.isArray(opts.styles) && opts.styles.length
      ? opts.styles
      : [{ id: 'standard', name: 'Standard' }];

    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-station';
    badge.textContent = `Station · ${platforms}×${length}`;
    el.appendChild(badge);
    el.appendChild(makeSep());

    // Style / platform type pills
    const styleGrp = makeGroup('Platform style', 'tab-seg');
    for (const s of styles) {
      styleGrp.appendChild(makeBtn(s.name, {
        cls: 'tab-seg-btn',
        title: `${s.name} platform & building (S)`,
        active: style === s.id,
        action: `station-style:${s.id}`,
        onClick: () => {
          tool.setOption?.('style', s.id);
          update();
        },
      }));
    }
    el.appendChild(styleGrp);
    el.appendChild(makeSep());

    // Platforms count (1..6) and Length (1..10)
    const sizeGrp = makeGroup('Station size', 'tab-seg');
    sizeGrp.appendChild(makeBtn('P-', {
      cls: 'tab-seg-btn',
      title: 'Fewer platforms',
      action: 'station-platforms:dec',
      onClick: () => { tool.setOption?.('platforms', Math.max(1, platforms - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${platforms}P`, {
      cls: 'tab-seg-btn',
      title: `Platforms: ${platforms} (or drag rectangle)`,
      active: platforms > 1,
      action: 'station-platforms:info',
      onClick: () => { tool.setOption?.('platforms', (platforms % 6) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('P+', {
      cls: 'tab-seg-btn',
      title: 'More platforms',
      action: 'station-platforms:inc',
      onClick: () => { tool.setOption?.('platforms', Math.min(6, platforms + 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L-', {
      cls: 'tab-seg-btn',
      title: 'Shorter platform ([)',
      action: 'station-length:dec',
      onClick: () => { tool.setOption?.('length', Math.max(1, length - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${length}L`, {
      cls: 'tab-seg-btn',
      title: `Platform length: ${length} tiles ([ / ])`,
      action: 'station-length:info',
      onClick: () => { tool.setOption?.('length', (length % 10) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L+', {
      cls: 'tab-seg-btn',
      title: 'Longer platform (])',
      action: 'station-length:inc',
      onClick: () => { tool.setOption?.('length', Math.min(10, length + 1)); update(); },
    }));
    el.appendChild(sizeGrp);
    el.appendChild(makeSep());

    // Axis + level ground + Done
    const optGrp = makeGroup('Orientation & options', 'tab-actions');
    optGrp.appendChild(makeBtn(`Axis ${axis.toUpperCase()}`, {
      cls: 'tab-seg-btn',
      title: 'Rotate station axis (R)',
      action: 'station:axis',
      onClick: () => { tool.setOption?.('axis', axis === 'x' ? 'y' : 'x'); update(); },
    }));
    optGrp.appendChild(makeBtn('Level', {
      cls: 'tab-seg-btn',
      title: 'Level ground before building (L)',
      active: levelGround,
      action: 'station:level',
      onClick: () => { tool.setOption?.('levelGround', !levelGround); update(); },
    }));
    optGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(optGrp);
  }

  function cycleBuilding(tool, delta) {
    if (!CITY_BUILDINGS.length) return;
    const curId = tool.getBuilding?.();
    const idx = CITY_BUILDINGS.findIndex((b) => b.id === curId);
    const nextIdx = ((idx < 0 ? 0 : idx) + delta + CITY_BUILDINGS.length) % CITY_BUILDINGS.length;
    const nextSpec = CITY_BUILDINGS[nextIdx];
    if (nextSpec) {
      tool.setBuilding?.(nextSpec.id);
      update();
    }
  }

  function renderCityBuilding(tool, buildingId, rot) {
    const spec = CITY_BUILDING_BY_ID[buildingId] || CITY_BUILDINGS[0] || null;
    const swap = rot === 1 && !!spec?.rotatable;
    const w = spec ? (swap ? spec.h : spec.w) : 1;
    const h = spec ? (swap ? spec.w : spec.h) : 1;
    const name = spec ? spec.name : humanizeToolId(buildingId || 'Building');

    // Building name + footprint badge
    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-building';
    badge.textContent = `${name} · ${w}×${h}`;
    badge.setAttribute('title', `${name} (${w}×${h})`);
    el.appendChild(badge);

    // 1-click prev / next building cycle buttons
    const cycleGrp = makeGroup('Cycle building', 'tab-seg tab-building-cycle');
    cycleGrp.appendChild(makeBtn('◀', {
      cls: 'tab-seg-btn tab-cycle-btn',
      title: 'Previous building ([)',
      ariaLabel: 'Previous building',
      action: 'building:prev',
      onClick: () => cycleBuilding(tool, -1),
    }));
    cycleGrp.appendChild(makeBtn('▶', {
      cls: 'tab-seg-btn tab-cycle-btn',
      title: 'Next building (])',
      ariaLabel: 'Next building',
      action: 'building:next',
      onClick: () => cycleBuilding(tool, 1),
    }));
    el.appendChild(cycleGrp);

    el.appendChild(makeSep());

    // Rotate + Catalog + Done (Esc)
    const actionsGrp = makeGroup('Actions', 'tab-actions');
    actionsGrp.appendChild(makeBtn('↻ Rotate (R)', {
      cls: 'tab-rotate-btn',
      title: 'Rotate building footprint (R)',
      action: 'building:rotate',
      onClick: () => {
        tool.rotate?.();
        update();
      },
    }));
    actionsGrp.appendChild(makeBtn('Catalog', {
      cls: 'tab-panel-btn',
      title: 'Open Building Catalog',
      action: 'building:catalog',
      onClick: () => {
        app.open?.('buildingCatalog');
      },
    }));
    actionsGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(actionsGrp);
  }

  function renderRailStation(tool, opts) {
    const axis = opts.axis === 'y' ? 'y' : 'x';
    const length = opts.length || 3;
    const platforms = opts.platforms || 1;
    const style = opts.style || 'standard';
    const levelGround = !!opts.levelGround;
    const styles = Array.isArray(opts.styles) && opts.styles.length
      ? opts.styles
      : [{ id: 'standard', name: 'Standard' }];

    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-station';
    badge.textContent = `Station · ${platforms}×${length}`;
    el.appendChild(badge);
    el.appendChild(makeSep());

    // Style / platform type pills
    const styleGrp = makeGroup('Platform style', 'tab-seg');
    for (const s of styles) {
      styleGrp.appendChild(makeBtn(s.name, {
        cls: 'tab-seg-btn',
        title: `${s.name} platform & building (S)`,
        active: style === s.id,
        action: `station-style:${s.id}`,
        onClick: () => {
          tool.setOption?.('style', s.id);
          update();
        },
      }));
    }
    el.appendChild(styleGrp);
    el.appendChild(makeSep());

    // Platforms count (1..6) and Length (1..10)
    const sizeGrp = makeGroup('Station size', 'tab-seg');
    sizeGrp.appendChild(makeBtn('P-', {
      cls: 'tab-seg-btn',
      title: 'Fewer platforms',
      action: 'station-platforms:dec',
      onClick: () => { tool.setOption?.('platforms', Math.max(1, platforms - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${platforms}P`, {
      cls: 'tab-seg-btn',
      title: `Platforms: ${platforms} (or drag rectangle)`,
      active: platforms > 1,
      action: 'station-platforms:info',
      onClick: () => { tool.setOption?.('platforms', (platforms % 6) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('P+', {
      cls: 'tab-seg-btn',
      title: 'More platforms',
      action: 'station-platforms:inc',
      onClick: () => { tool.setOption?.('platforms', Math.min(6, platforms + 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L-', {
      cls: 'tab-seg-btn',
      title: 'Shorter platform ([)',
      action: 'station-length:dec',
      onClick: () => { tool.setOption?.('length', Math.max(1, length - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${length}L`, {
      cls: 'tab-seg-btn',
      title: `Platform length: ${length} tiles ([ / ])`,
      action: 'station-length:info',
      onClick: () => { tool.setOption?.('length', (length % 10) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L+', {
      cls: 'tab-seg-btn',
      title: 'Longer platform (])',
      action: 'station-length:inc',
      onClick: () => { tool.setOption?.('length', Math.min(10, length + 1)); update(); },
    }));
    el.appendChild(sizeGrp);
    el.appendChild(makeSep());

    // Axis + level ground + Done
    const optGrp = makeGroup('Orientation & options', 'tab-actions');
    optGrp.appendChild(makeBtn(`Axis ${axis.toUpperCase()}`, {
      cls: 'tab-seg-btn',
      title: 'Rotate station axis (R)',
      action: 'station:axis',
      onClick: () => { tool.setOption?.('axis', axis === 'x' ? 'y' : 'x'); update(); },
    }));
    optGrp.appendChild(makeBtn('Level', {
      cls: 'tab-seg-btn',
      title: 'Level ground before building (L)',
      active: levelGround,
      action: 'station:level',
      onClick: () => { tool.setOption?.('levelGround', !levelGround); update(); },
    }));
    optGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(optGrp);
  }

  function getActiveZone(tool) {
    if (typeof tool.getZoneType === 'function') return tool.getZoneType();
    if (typeof tool.getZone === 'function') return tool.getZone();
    return 'R';
  }

  function setActiveZone(tool, zoneId) {
    if (typeof tool.setZoneType === 'function') tool.setZoneType(zoneId);
    else if (typeof tool.setZone === 'function') tool.setZone(zoneId);
  }

  function renderZone(tool, activeZone) {
    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-zone';
    badge.textContent = 'Zone';
    el.appendChild(badge);

    el.appendChild(makeSep());

    const zoneSeg = makeGroup('Zone type', 'tab-seg tab-zone-seg');
    for (const z of ZONES) {
      zoneSeg.appendChild(makeBtn(z.label, {
        cls: `tab-seg-btn tab-zone-btn ${z.cls}`,
        title: z.title,
        active: activeZone === z.id,
        action: `zone:${z.key}`,
        onClick: () => {
          setActiveZone(tool, z.id);
          update();
        },
      }));
    }
    el.appendChild(zoneSeg);

    el.appendChild(makeSep());

    const actionsGrp = makeGroup('Actions', 'tab-actions');
    actionsGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(actionsGrp);
  }

  function renderRailStation(tool, opts) {
    const axis = opts.axis === 'y' ? 'y' : 'x';
    const length = opts.length || 3;
    const platforms = opts.platforms || 1;
    const style = opts.style || 'standard';
    const levelGround = !!opts.levelGround;
    const styles = Array.isArray(opts.styles) && opts.styles.length
      ? opts.styles
      : [{ id: 'standard', name: 'Standard' }];

    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-station';
    badge.textContent = `Station · ${platforms}×${length}`;
    el.appendChild(badge);
    el.appendChild(makeSep());

    // Style / platform type pills
    const styleGrp = makeGroup('Platform style', 'tab-seg');
    for (const s of styles) {
      styleGrp.appendChild(makeBtn(s.name, {
        cls: 'tab-seg-btn',
        title: `${s.name} platform & building (S)`,
        active: style === s.id,
        action: `station-style:${s.id}`,
        onClick: () => {
          tool.setOption?.('style', s.id);
          update();
        },
      }));
    }
    el.appendChild(styleGrp);
    el.appendChild(makeSep());

    // Platforms count (1..6) and Length (1..10)
    const sizeGrp = makeGroup('Station size', 'tab-seg');
    sizeGrp.appendChild(makeBtn('P-', {
      cls: 'tab-seg-btn',
      title: 'Fewer platforms',
      action: 'station-platforms:dec',
      onClick: () => { tool.setOption?.('platforms', Math.max(1, platforms - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${platforms}P`, {
      cls: 'tab-seg-btn',
      title: `Platforms: ${platforms} (or drag rectangle)`,
      active: platforms > 1,
      action: 'station-platforms:info',
      onClick: () => { tool.setOption?.('platforms', (platforms % 6) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('P+', {
      cls: 'tab-seg-btn',
      title: 'More platforms',
      action: 'station-platforms:inc',
      onClick: () => { tool.setOption?.('platforms', Math.min(6, platforms + 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L-', {
      cls: 'tab-seg-btn',
      title: 'Shorter platform ([)',
      action: 'station-length:dec',
      onClick: () => { tool.setOption?.('length', Math.max(1, length - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${length}L`, {
      cls: 'tab-seg-btn',
      title: `Platform length: ${length} tiles ([ / ])`,
      action: 'station-length:info',
      onClick: () => { tool.setOption?.('length', (length % 10) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L+', {
      cls: 'tab-seg-btn',
      title: 'Longer platform (])',
      action: 'station-length:inc',
      onClick: () => { tool.setOption?.('length', Math.min(10, length + 1)); update(); },
    }));
    el.appendChild(sizeGrp);
    el.appendChild(makeSep());

    // Axis + level ground + Done
    const optGrp = makeGroup('Orientation & options', 'tab-actions');
    optGrp.appendChild(makeBtn(`Axis ${axis.toUpperCase()}`, {
      cls: 'tab-seg-btn',
      title: 'Rotate station axis (R)',
      action: 'station:axis',
      onClick: () => { tool.setOption?.('axis', axis === 'x' ? 'y' : 'x'); update(); },
    }));
    optGrp.appendChild(makeBtn('Level', {
      cls: 'tab-seg-btn',
      title: 'Level ground before building (L)',
      active: levelGround,
      action: 'station:level',
      onClick: () => { tool.setOption?.('levelGround', !levelGround); update(); },
    }));
    optGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(optGrp);
  }

  function setToolKind(tool, kindId) {
    if (typeof tool.setKind === 'function') tool.setKind(kindId);
    else if (typeof tool.setOption === 'function') tool.setOption('kind', kindId);
    else tool.kind = kindId;
  }

  function setToolRemoveMode(tool, next) {
    if (typeof tool.setRemoveMode === 'function') tool.setRemoveMode(next);
    else if (typeof tool.setOption === 'function') tool.setOption('removeMode', next);
    else tool.removeMode = next;
  }

  function renderUtilityLink(tool) {
    const opts = typeof tool.getOptions === 'function' ? (tool.getOptions() || {}) : {};
    const kind = tool.kind || opts.kind || 'power_line';
    const removeMode = Boolean(tool.removeMode ?? opts.removeMode);

    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-utility';
    badge.textContent = 'Utility Corridor';
    el.appendChild(badge);
    el.appendChild(makeSep());

    const kindSeg = makeGroup('Utility type', 'tab-seg');
    for (const k of UTILITY_LINK_KINDS) {
      kindSeg.appendChild(makeBtn(k.label, {
        cls: 'tab-seg-btn',
        title: k.title,
        active: kind === k.id,
        action: `utility:${k.id}`,
        onClick: () => {
          setToolKind(tool, k.id);
          update();
        },
      }));
    }
    el.appendChild(kindSeg);
    el.appendChild(makeSep());

    const modeSeg = makeGroup('Mode', 'tab-seg');
    modeSeg.appendChild(makeBtn('Build', {
      cls: 'tab-seg-btn',
      title: 'Build utility corridor (R toggles remove)',
      active: !removeMode,
      action: 'utility:mode:build',
      onClick: () => {
        setToolRemoveMode(tool, false);
        update();
      },
    }));
    modeSeg.appendChild(makeBtn('Remove (R)', {
      cls: 'tab-seg-btn',
      title: 'Remove utility corridor (R toggles)',
      active: removeMode,
      action: 'utility:mode:remove',
      onClick: () => {
        setToolRemoveMode(tool, true);
        update();
      },
    }));
    el.appendChild(modeSeg);
    el.appendChild(makeSep());

    const actionsGrp = makeGroup('Actions', 'tab-actions');
    actionsGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(actionsGrp);
  }

  function renderConduit(tool) {
    const opts = typeof tool.getOptions === 'function' ? (tool.getOptions() || {}) : {};
    const kind = tool.kind || opts.kind || 'conveyor';
    const removeMode = Boolean(tool.removeMode ?? opts.removeMode);

    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-conduit';
    badge.textContent = 'Factory Conduit';
    el.appendChild(badge);
    el.appendChild(makeSep());

    const kindSeg = makeGroup('Conduit type', 'tab-seg');
    for (const k of CONDUIT_KINDS) {
      kindSeg.appendChild(makeBtn(k.label, {
        cls: 'tab-seg-btn',
        title: k.title,
        active: kind === k.id,
        action: `conduit:${k.id}`,
        onClick: () => {
          setToolKind(tool, k.id);
          update();
        },
      }));
    }
    el.appendChild(kindSeg);
    el.appendChild(makeSep());

    const modeSeg = makeGroup('Mode', 'tab-seg');
    modeSeg.appendChild(makeBtn('Build', {
      cls: 'tab-seg-btn',
      title: 'Build factory conduit (R toggles remove)',
      active: !removeMode,
      action: 'conduit:mode:build',
      onClick: () => {
        setToolRemoveMode(tool, false);
        update();
      },
    }));
    modeSeg.appendChild(makeBtn('Remove (R)', {
      cls: 'tab-seg-btn',
      title: 'Remove factory conduit (R toggles)',
      active: removeMode,
      action: 'conduit:mode:remove',
      onClick: () => {
        setToolRemoveMode(tool, true);
        update();
      },
    }));
    el.appendChild(modeSeg);
    el.appendChild(makeSep());

    const actionsGrp = makeGroup('Actions', 'tab-actions');
    actionsGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(actionsGrp);
  }

  function renderGenericTool(tool, undoCount) {
    const badge = document.createElement('span');
    badge.className = 'tab-badge';
    badge.textContent = tool.label || humanizeToolId(tool.id);
    el.appendChild(badge);

    el.appendChild(makeSep());

    const actionsGrp = makeGroup('Actions', 'tab-actions');
    if (undoCount > 0) {
      actionsGrp.appendChild(makeBtn('Undo', {
        cls: 'tab-undo-btn',
        title: 'Undo last build action (Ctrl+Z)',
        action: 'undo',
        onClick: () => {
          if (app.game?.undoLastBuild) {
            const res = app.game.undoLastBuild();
            if (res && app.toast) {
              app.toast(res.ok ? `Undid ${res.label}` : (res.error || 'Nothing to undo'), res.ok ? 'good' : 'warn');
            }
          }
          update();
        },
      }));
    }
    actionsGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(actionsGrp);
  }

  function renderRailStation(tool, opts) {
    const axis = opts.axis === 'y' ? 'y' : 'x';
    const length = opts.length || 3;
    const platforms = opts.platforms || 1;
    const style = opts.style || 'standard';
    const levelGround = !!opts.levelGround;
    const styles = Array.isArray(opts.styles) && opts.styles.length
      ? opts.styles
      : [{ id: 'standard', name: 'Standard' }];

    const badge = document.createElement('span');
    badge.className = 'tab-badge tab-badge-station';
    badge.textContent = `Station · ${platforms}×${length}`;
    el.appendChild(badge);
    el.appendChild(makeSep());

    // Style / platform type pills
    const styleGrp = makeGroup('Platform style', 'tab-seg');
    for (const s of styles) {
      styleGrp.appendChild(makeBtn(s.name, {
        cls: 'tab-seg-btn',
        title: `${s.name} platform & building (S)`,
        active: style === s.id,
        action: `station-style:${s.id}`,
        onClick: () => {
          tool.setOption?.('style', s.id);
          update();
        },
      }));
    }
    el.appendChild(styleGrp);
    el.appendChild(makeSep());

    // Platforms count (1..6) and Length (1..10)
    const sizeGrp = makeGroup('Station size', 'tab-seg');
    sizeGrp.appendChild(makeBtn('P-', {
      cls: 'tab-seg-btn',
      title: 'Fewer platforms',
      action: 'station-platforms:dec',
      onClick: () => { tool.setOption?.('platforms', Math.max(1, platforms - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${platforms}P`, {
      cls: 'tab-seg-btn',
      title: `Platforms: ${platforms} (or drag rectangle)`,
      active: platforms > 1,
      action: 'station-platforms:info',
      onClick: () => { tool.setOption?.('platforms', (platforms % 6) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('P+', {
      cls: 'tab-seg-btn',
      title: 'More platforms',
      action: 'station-platforms:inc',
      onClick: () => { tool.setOption?.('platforms', Math.min(6, platforms + 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L-', {
      cls: 'tab-seg-btn',
      title: 'Shorter platform ([)',
      action: 'station-length:dec',
      onClick: () => { tool.setOption?.('length', Math.max(1, length - 1)); update(); },
    }));
    sizeGrp.appendChild(makeBtn(`${length}L`, {
      cls: 'tab-seg-btn',
      title: `Platform length: ${length} tiles ([ / ])`,
      action: 'station-length:info',
      onClick: () => { tool.setOption?.('length', (length % 10) + 1); update(); },
    }));
    sizeGrp.appendChild(makeBtn('L+', {
      cls: 'tab-seg-btn',
      title: 'Longer platform (])',
      action: 'station-length:inc',
      onClick: () => { tool.setOption?.('length', Math.min(10, length + 1)); update(); },
    }));
    el.appendChild(sizeGrp);
    el.appendChild(makeSep());

    // Axis + level ground + Done
    const optGrp = makeGroup('Orientation & options', 'tab-actions');
    optGrp.appendChild(makeBtn(`Axis ${axis.toUpperCase()}`, {
      cls: 'tab-seg-btn',
      title: 'Rotate station axis (R)',
      action: 'station:axis',
      onClick: () => { tool.setOption?.('axis', axis === 'x' ? 'y' : 'x'); update(); },
    }));
    optGrp.appendChild(makeBtn('Level', {
      cls: 'tab-seg-btn',
      title: 'Level ground before building (L)',
      active: levelGround,
      action: 'station:level',
      onClick: () => { tool.setOption?.('levelGround', !levelGround); update(); },
    }));
    optGrp.appendChild(makeBtn('Done (Esc)', {
      cls: 'tab-done-btn',
      title: 'Return to Inspect / Query tool (Esc)',
      action: 'done',
      onClick: () => {
        app.setTool?.('query');
        update();
      },
    }));
    el.appendChild(optGrp);
  }

  function update() {
    const tool = app && app.tool ? app.tool : null;
    if (!tool || tool.id === 'query') {
      if (lastSig === 'hidden') return;
      lastSig = 'hidden';
      el.hidden = true;
      clearChildren(el);
      return;
    }

    if (tool.id === 'road' || tool.id === 'rail') {
      const opts = typeof tool.getOptions === 'function' ? (tool.getOptions() || {}) : {};
      const shape = opts.shape || 'L';
      const level = opts.level || opts.railMode || 'normal';
      const sig = `line:${tool.id}|${shape}|${level}`;
      if (sig === lastSig) return;
      lastSig = sig;
      el.hidden = false;
      clearChildren(el);
      renderRoadOrRail(tool, opts);
      return;
    }

    if (tool.id === 'cityBuilding') {
      const buildingId = typeof tool.getBuilding === 'function' ? (tool.getBuilding() || '') : '';
      const rot = typeof tool.getRotation === 'function' ? (tool.getRotation() ? 1 : 0) : 0;
      const sig = `cityBuilding:${buildingId}|${rot}`;
      if (sig === lastSig) return;
      lastSig = sig;
      el.hidden = false;
      clearChildren(el);
      renderCityBuilding(tool, buildingId, rot);
      return;
    }

    if (tool.id === 'zone') {
      const activeZone = getActiveZone(tool);
      const zoneKey = activeZone === null ? 'clear' : String(activeZone);
      const sig = `zone:${zoneKey}`;
      if (sig === lastSig) return;
      lastSig = sig;
      el.hidden = false;
      clearChildren(el);
      renderZone(tool, activeZone);
      return;
    }

    if (tool.id === 'station' || tool.id === 'railStation') {
      const opts = typeof tool.getOptions === 'function' ? (tool.getOptions() || {}) : {};
      const styleIds = Array.isArray(opts.styles) ? opts.styles.map((s) => s.id).join(',') : '';
      const sig = `station:${opts.axis || 'x'}|${opts.length || 3}|${opts.platforms || 1}|${opts.style || 'standard'}|${opts.levelGround ? 1 : 0}|${styleIds}`;
      if (sig === lastSig) return;
      lastSig = sig;
      el.hidden = false;
      clearChildren(el);
      renderRailStation(tool, opts);
      return;
    }

    if (tool.id === 'utility_link') {
      const opts = typeof tool.getOptions === 'function' ? (tool.getOptions() || {}) : {};
      const kind = tool.kind || opts.kind || 'power_line';
      const removeMode = Boolean(tool.removeMode ?? opts.removeMode);
      const sig = `utility_link:${kind}|${removeMode ? 1 : 0}`;
      if (sig === lastSig) return;
      lastSig = sig;
      el.hidden = false;
      clearChildren(el);
      renderUtilityLink(tool);
      return;
    }

    if (tool.id === 'conduit') {
      const opts = typeof tool.getOptions === 'function' ? (tool.getOptions() || {}) : {};
      const kind = tool.kind || opts.kind || 'conveyor';
      const removeMode = Boolean(tool.removeMode ?? opts.removeMode);
      const sig = `conduit:${kind}|${removeMode ? 1 : 0}`;
      if (sig === lastSig) return;
      lastSig = sig;
      el.hidden = false;
      clearChildren(el);
      renderConduit(tool);
      return;
    }

    const undoCount = app.game?.state?.undoStack?.length || 0;
    const label = tool.label || humanizeToolId(tool.id);
    const sig = `tool:${tool.id}|${label}|${undoCount > 0 ? 1 : 0}`;
    if (sig === lastSig) return;
    lastSig = sig;
    el.hidden = false;
    clearChildren(el);
    renderGenericTool(tool, undoCount);
  }

  function destroy() {
    lastSig = '';
    if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
      el.parentNode.removeChild(el);
    }
  }

  update();
  return { el, update, destroy };
}
