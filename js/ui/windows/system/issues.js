/**
 * City Issues window: diagnostics summary with severity/category filters and 1-click
 * repair actions. Scans are cached (see diagCache.js). Clicking a row focuses the tile
 * or opens the related window; clicking the row's action button runs a targeted fix.
 */
import { el, setText, clear } from '../../core/dom.js';
import { scanIssues } from '../../core/diagCache.js';
import { openCityBuildingInspector } from '../city/buildingInspector.js';
import { toggleUtilityOverlay, getUtilityOverlayMode } from '../../../renderer/city/utilityOverlays.js';

const SEVERITIES = ['error', 'warn', 'info'];
const SEV_LABEL = { error: 'Errors', warn: 'Warnings', info: 'Info' };
const SEV_COLOR = { error: '#f87171', warn: '#fbbf24', info: '#38bdf8' };
const CATEGORIES = ['network', 'vehicle', 'station', 'finance', 'town', 'republic', 'invariant'];

/**
 * Centre the camera and highlight the issue tile when coordinates are present.
 * @param {import('../../core/app.js').App} app
 * @param {any} i issue
 */
function focusTile(app, i) {
  if (typeof i?.x === 'number' && typeof i?.y === 'number') {
    if (app?.renderer?.overlay) app.renderer.overlay.selection = [{ x: i.x, y: i.y }];
    app?.centerOn?.(i.x, i.y);
  }
}

/**
 * Open the city building inspector for a Republic/building issue, resolving coordinates
 * from the issue or `state.cityBuildings` when needed.
 * @param {import('../../core/app.js').App} app
 * @param {any} i issue
 */
function openBuildingForIssue(app, i) {
  let bx = typeof i?.x === 'number' ? i.x : null;
  let by = typeof i?.y === 'number' ? i.y : null;
  if ((bx === null || by === null) && typeof i?.buildingId === 'number') {
    const list = app?.game?.state?.cityBuildings;
    const b = Array.isArray(list) ? list.find((it) => it && it.id === i.buildingId) : null;
    if (b) {
      bx = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
      by = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
    }
  }
  if (bx !== null && by !== null && app?.wm && typeof app.wm.open === 'function') {
    openCityBuildingInspector(app, bx, by);
  } else if (typeof app?.open === 'function') {
    app.open('cityBuildingInspector', i?.buildingId);
  }
}

/**
 * Ensure a specific utility overlay mode is active on the renderer.
 * @param {import('../../core/app.js').App} app
 * @param {'power'|'water'|'storage'|'workforce'} mode
 */
function ensureUtilityOverlay(app, mode) {
  const r = app?.renderer;
  if (!r) return;
  if (getUtilityOverlayMode(r) !== mode) {
    toggleUtilityOverlay(r, mode);
  }
}

/**
 * Activate a build/repair tool without accidentally toggling it off if already active.
 * @param {import('../../core/app.js').App} app
 * @param {string} toolId
 */
function activateTool(app, toolId) {
  if (!app || typeof app.setTool !== 'function') return;
  if (app.tool?.id !== toolId) app.setTool(toolId);
}

/**
 * Start a stopped/in-depot vehicle and show toast feedback.
 * Supports both Game.startVehicle(id) and a toggleVehicle(id) helper.
 * @param {import('../../core/app.js').App} app
 * @param {number} vehicleId
 */
function startVehicleFromIssue(app, vehicleId) {
  const v = typeof app?.findVehicle === 'function'
    ? app.findVehicle(vehicleId)
    : app?.game?.state?.vehicles?.find((it) => it.id === vehicleId) || null;
  const label = v?.name || `Vehicle ${vehicleId}`;
  if (typeof app?.game?.startVehicle === 'function') {
    const res = app.game.startVehicle(vehicleId);
    const ok = typeof app.exec === 'function' ? app.exec(res, { sound: 'horn' }) : (!res || res.ok !== false);
    if (ok) app.toast?.(`${label} started`, 'good');
    return ok;
  }
  if (typeof app?.game?.toggleVehicle === 'function') {
    const res = app.game.toggleVehicle(vehicleId);
    const ok = !res || res.ok !== false;
    if (ok) app.toast?.(`${label} started`, 'good');
    return ok;
  }
  return false;
}

/**
 * Map a diagnostic issue to a safe 1-click action descriptor, or null when only
 * camera focus applies. Pure function: reads issue and state without mutating them.
 *
 * @param {any} issue
 * @param {any} [state]
 * @returns {{ label: string, title: string, run: (app: any) => void } | null}
 */
export function getIssueAction(issue, state = null) {
  if (!issue || typeof issue !== 'object') return null;
  if (issue.category === 'invariant') return null;

  const id = String(issue.id || '');
  const msg = String(issue.message || '');
  const text = `${id} ${msg}`;

  // 0. Republic utility, customs, workforce, storage, heating, research & construction issues
  if (issue.category === 'republic' || /^republic-/i.test(id)) {
    if (/^republic-blackout\b|\bno power\b|\bblackout\b/i.test(text)) {
      return {
        label: 'Power Lens',
        title: 'Focus building and toggle Power Grid overlay',
        run(app) {
          focusTile(app, issue);
          ensureUtilityOverlay(app, 'power');
        },
      };
    }
    if (/^republic-(water-dry|sewage-overflow)\b|\bno water\b|\bsewage\b/i.test(text)) {
      return {
        label: 'Water Lens',
        title: 'Focus building and toggle Water & Sewage overlay',
        run(app) {
          focusTile(app, issue);
          ensureUtilityOverlay(app, 'water');
        },
      };
    }
    if (/^republic-storage-full\b|\bstorage is full\b/i.test(text)) {
      return {
        label: 'Storage Lens',
        title: 'Focus building and toggle Storage overlay',
        run(app) {
          focusTile(app, issue);
          ensureUtilityOverlay(app, 'storage');
        },
      };
    }
    if (/^republic-no-commuters\b|\bno commuters\b/i.test(text)) {
      return {
        label: 'Workforce Lens',
        title: 'Focus building and toggle Workforce overlay',
        run(app) {
          focusTile(app, issue);
          ensureUtilityOverlay(app, 'workforce');
        },
      };
    }
    if (/^republic-customs\b|\bcustoms\b/i.test(text)) {
      return {
        label: 'Trade',
        title: 'Focus customs house and open Customs & Trade window',
        run(app) {
          focusTile(app, issue);
          app?.open?.('trade');
        },
      };
    }
    if (/^republic-research-paused\b|\bresearch paused\b/i.test(text)) {
      return {
        label: 'Supply & Tech',
        title: 'Focus lab and open Supply & Tech window',
        run(app) {
          focusTile(app, issue);
          app?.open?.('supplyChain');
        },
      };
    }
    if (typeof issue.buildingId === 'number' || typeof issue.x === 'number') {
      return {
        label: 'Inspect',
        title: 'Focus building and open Building Inspector',
        run(app) {
          focusTile(app, issue);
          openBuildingForIssue(app, issue);
        },
      };
    }
    return {
      label: 'Budget',
      title: 'Open State Budget window',
      run(app) {
        app?.open?.('budget');
      },
    };
  }

  // 1. Electrification / catenary issue
  if (/(\belec|catenary|electric|unelec)/i.test(text)) {
    return {
      label: 'Electrify Tool',
      title: 'Focus tile and activate Electrify tool',
      run(app) {
        focusTile(app, issue);
        activateTool(app, 'electrify');
      },
    };
  }

  // 2. Signal / deadlock / rail block issue
  if (/\b(signals?|deadlock\w*|blocks?|blocked|rail[- ]?block\w*)\b/i.test(text)) {
    return {
      label: 'Signal Tool',
      title: 'Focus tile and activate Signal tool',
      run(app) {
        focusTile(app, issue);
        activateTool(app, 'signal');
      },
    };
  }

  // 3. Vehicle issues (orders/route first, then stopped/in-depot/idle)
  if (typeof issue.vehicleId === 'number') {
    const vid = issue.vehicleId;
    if (/(\bno[- ]?orders?\b|\borders?\b|\broute\b|vehicle-no-orders|vehicle-no-acceptor)/i.test(text)) {
      return {
        label: 'Open Orders',
        title: 'Open vehicle orders',
        run(app) {
          focusTile(app, issue);
          app?.open?.('orders', vid);
        },
      };
    }
    const v = state?.vehicles?.find((it) => it.id === vid) || null;
    const isStopped = !!v && (v.state === 'stopped' || v.state === 'depot' || v.state === 'in_depot' || v.stopped === true);
    if (isStopped || /\b(stopped|stuck|idle|in[- ]depot)\b/i.test(text)) {
      return {
        label: 'Start Vehicle',
        title: 'Start this vehicle',
        run(app) {
          focusTile(app, issue);
          startVehicleFromIssue(app, vid);
        },
      };
    }
  }

  // 4. Station / overcrowded / rating / unused issue
  if (typeof issue.stationId === 'number') {
    const sid = issue.stationId;
    return {
      label: 'Inspect Station',
      title: 'Focus station and open station window',
      run(app) {
        focusTile(app, issue);
        app?.open?.('station', sid);
      },
    };
  }

  // 5. Finance / negative money / loan issue
  if (issue.category === 'finance' || /^finance-/i.test(id)) {
    return {
      label: 'Finances',
      title: 'Open company finances window',
      run(app) {
        app?.open?.('finances');
      },
    };
  }

  // 6. Disconnected / isolated / broken road, rail, or bridge network issue
  const isNetworkIssue = issue.category === 'network'
    || /(disconnect\w*|isolat\w*|half[- ]?link|unlinked|split|dead[- ]?end|bridge|steep|no road connection)/i.test(text);
  if (isNetworkIssue) {
    if (/\brail\b|rail-/i.test(text)) {
      return {
        label: 'Rail Tool',
        title: 'Focus tile and activate Rail tool',
        run(app) {
          focusTile(app, issue);
          activateTool(app, 'rail');
        },
      };
    }
    if (/\b(roads?|bridges?)\b|road-|town-unlinked|town-roads-split/i.test(text)) {
      return {
        label: 'Road Tool',
        title: 'Focus tile and activate Road tool',
        run(app) {
          focusTile(app, issue);
          activateTool(app, 'road');
        },
      };
    }
  }

  return null;
}

/**
 * Handle a click on an issue: centre/select the tile and open related windows.
 * @param {import('../../core/app.js').App} app
 * @param {any} i issue
 */
function focusIssue(app, i) {
  focusTile(app, i);
  if (typeof i.vehicleId === 'number') app.open('vehicle', i.vehicleId);
  else if (typeof i.stationId === 'number') app.open('station', i.stationId);
  else if (typeof i.buildingId === 'number') openBuildingForIssue(app, i);
  else if (typeof i.townId === 'number') app.open('town', i.townId);
}

/**
 * Repaint identity of the issue list. Includes message text: an issue can be reworded while its id and
 * the severity counts stay equal.
 */
export function issueListSignature(issues, summary, sevFilter, catFilter, scanning) {
  const sum = summary || { error: 0, warn: 0, info: 0 };
  return JSON.stringify([issues.length, sum.error, sum.warn, sum.info, sevFilter, catFilter, !!scanning,
    issues.map((i) => `${i.id}:${i.severity || ''}:${i.message || ''}`).join('|')]);
}

/**
 * @param {import('../../core/app.js').App} app
 */
export function openIssues(app) {
  return app.wm.open('issues', {
    title: 'City Issues',
    width: 440,
    build(body) {
      let sevFilter = null, catFilter = null, lastSig = '';
      const chips = el('div.chips');
      const sevBtns = el('div.btn-row');
      const catBtns = el('div.btn-row');
      const status = el('div.muted.small');
      const list = el('div.list.scroll');
      const rescan = el('button.btn.sm', { type: 'button', text: 'Re-scan', onclick: () => { scanIssues(app.game, true); lastSig = ''; refresh(); } });
      body.append(el('div.btn-row', null, rescan, status), chips, heading2('Severity'), sevBtns, heading2('Category'), catBtns, list);

      const mkFilter = (host, label, value, color, onSet) => {
        const b = el('button.btn.sm', { type: 'button', text: label, onclick: () => { onSet(); lastSig = ''; refresh(); } });
        if (color) b.style.color = color;
        b.dataset.value = value;
        host.append(b);
        return b;
      };
      const sevEls = [mkFilter(sevBtns, 'All', '', null, () => { sevFilter = null; })];
      for (const s of SEVERITIES) sevEls.push(mkFilter(sevBtns, SEV_LABEL[s], s, SEV_COLOR[s], () => { sevFilter = s; }));
      const catEls = [mkFilter(catBtns, 'All', '', null, () => { catFilter = null; })];
      for (const c of CATEGORIES) catEls.push(mkFilter(catBtns, c, c, null, () => { catFilter = c; }));

      /** Repaint filter button active state. */
      const paintFilters = () => {
        for (const b of sevEls) b.classList.toggle('active', (b.dataset.value || null) === sevFilter);
        for (const b of catEls) b.classList.toggle('active', (b.dataset.value || null) === catFilter);
      };

      const refresh = () => {
        const r = scanIssues(app.game);
        if (!r.available) { setText(status, r.error); clear(list); list.append(el('div.empty', { text: 'Diagnostics not available' })); return; }
        if (!r.issues) { setText(status, r.error || 'No issues found so far · scanning…'); return; }
        const issues = r.issues;
        const sum = r.summary || { error: 0, warn: 0, info: 0 };
        const sig = issueListSignature(issues, sum, sevFilter, catFilter, r.scanning);
        paintFilters();
        if (sig === lastSig) return;
        lastSig = sig;
        setText(status, r.error ? r.error : `${issues.length} issue(s)` + (r.scanning ? ' · scanning…' : r.at ? ` · scanned ${new Date(r.at).toLocaleTimeString()}` : ''));
        clear(chips);
        for (const s of SEVERITIES) {
          chips.append(el('span.chip', { style: { color: SEV_COLOR[s], borderColor: SEV_COLOR[s] } }, `${SEV_LABEL[s]}: ${sum[s] || 0}`));
        }
        clear(list);
        const shown = issues.filter((i) => (!sevFilter || i.severity === sevFilter) && (!catFilter || i.category === catFilter));
        if (!shown.length) { list.append(el('div.empty', { text: issues.length ? 'No issues match this filter' : r.scanning ? 'No issues found so far' : 'No issues found' })); return; }
        const state = app.game?.state || null;
        for (const i of shown.slice(0, 300)) {
          const clickable = typeof i.x === 'number' || typeof i.vehicleId === 'number' || typeof i.stationId === 'number' || typeof i.buildingId === 'number' || typeof i.townId === 'number';
          const n = typeof i.count === 'number' && i.count > 1 ? i.count : 0;
          const action = getIssueAction(i, state);
          const actionBtn = action ? el('button.btn.sm.issue-fix-btn', {
            type: 'button',
            text: action.label,
            title: action.title,
            style: { flexShrink: '0', marginLeft: '6px' },
            onclick: (e) => {
              e?.stopPropagation?.();
              action.run(app);
            },
          }) : null;
          list.append(el('div.list-row.issue-row', {
            role: clickable ? 'button' : undefined,
            tabindex: clickable ? '0' : undefined,
            title: clickable ? (n ? `Click to locate (×${n})` : 'Click to locate') : '',
            style: clickable ? undefined : { cursor: 'default' },
            onclick: clickable ? () => focusIssue(app, i) : undefined,
            onkeydown: clickable ? (e) => {
              if (e && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault?.();
                focusIssue(app, i);
              }
            } : undefined,
          }, el('span.sev-dot', { style: { background: SEV_COLOR[i.severity] || '#94a3b8' } }),
          el('span.cat.mono', { text: i.category }),
          ...(n ? [el('span.chip', { text: `×${n}`, title: `${n} similar issues`, style: { marginLeft: '4px', opacity: '0.85' } })] : []),
          el('span.name', { text: i.message }),
          actionBtn));
        }
        if (shown.length > 300) list.append(el('div.muted.small', { text: `…and ${shown.length - 300} more` }));
      };
      return refresh;
    },
  });
}

/**
 * Small inline heading.
 * @param {string} t
 */
function heading2(t) {
  return el('div.win-h', { text: t });
}
