/**
 * Quick Route Wizard: streamlined 4-step window to set up a bus, truck, or train route
 * in one cohesive flow (mode -> stops -> vehicle & nearest depot -> 1-click buy & launch).
 */
import { el, setText, clear } from '../dom.js';
import { money, num, kmhText } from '../format.js';
import { cargoName } from '../cargo.js';
import { packetTotal } from './common.js';
import { effectiveCargos } from '../../simulation/refit.js';
import { engineDisplayName } from '../../simulation/cmdRename.js';
import { getSetting } from '../../simulation/settings.js';
import { maxTrainLengthTiles } from '../../simulation/platformLength.js';
import { defaultWagonCount } from '../buyFilter.js';

/**
 * Resolve `{ x, y }` coordinates for a station or depot record.
 * @param {any} entity
 * @returns {{x:number, y:number}|null}
 */
function entityCoords(entity) {
  if (!entity || typeof entity !== 'object') return null;
  if (Number.isFinite(entity.x) && Number.isFinite(entity.y)) {
    return { x: entity.x, y: entity.y };
  }
  if (Array.isArray(entity.tiles) && entity.tiles.length > 0) {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const t of entity.tiles) {
      if (t && Number.isFinite(t.x) && Number.isFinite(t.y)) {
        sx += t.x;
        sy += t.y;
        n++;
      }
    }
    if (n > 0) return { x: sx / n, y: sy / n };
  }
  return null;
}

/**
 * Compute total waiting cargo across all cargo types at a station.
 * @param {any} st
 * @returns {number}
 */
function stationWaiting(st) {
  const cargo = (st && st.cargo) || {};
  let total = 0;
  for (const c of Object.keys(cargo)) total += packetTotal(cargo[c]);
  return total;
}

/**
 * Normalize a route wizard mode / vehicle kind to a depot kind (`'road'` or `'rail'`).
 * @param {string} kind
 * @returns {string}
 */
function normalizeDepotKind(kind) {
  const k = String(kind || 'road').toLowerCase();
  if (k === 'rail' || k === 'train') return 'rail';
  if (k === 'road' || k === 'bus' || k === 'truck') return 'road';
  return k;
}

/**
 * Find the nearest player-owned depot of `kind` (`'road'` or `'rail'`) to `refStation`.
 * Pure helper exported for unit testing.
 *
 * @param {any} state
 * @param {'road'|'rail'|string} kind
 * @param {any} [refStation]
 * @returns {any|null}
 */
export function findNearestDepot(state, kind, refStation = null) {
  const depots = Array.isArray(state?.depots) ? state.depots : [];
  const targetKind = normalizeDepotKind(kind);
  const matching = depots.filter((d) => d && d.ownerId == null && d.kind === targetKind);
  if (!matching.length) return null;

  const ref = entityCoords(refStation);
  if (!ref) return matching[0];

  let best = matching[0];
  let bestMan = Infinity;
  let bestSq = Infinity;
  for (const d of matching) {
    const dc = entityCoords(d);
    if (!dc) continue;
    const dx = Math.abs(dc.x - ref.x);
    const dy = Math.abs(dc.y - ref.y);
    const man = dx + dy;
    const sq = dx * dx + dy * dy;
    if (man < bestMan || (man === bestMan && (sq < bestSq || (sq === bestSq && (d.id ?? 0) < (best.id ?? 0))))) {
      best = d;
      bestMan = man;
      bestSq = sq;
    }
  }
  return best;
}

/**
 * Compute route distance and waiting/demand summary for an ordered list of station IDs.
 * Pure helper exported for unit testing.
 *
 * @param {any} state
 * @param {Array<number|string>} stopIds
 * @returns {{
 *   stopCount: number,
 *   uniqueStopCount: number,
 *   legDistance: number,
 *   roundTripDistance: number,
 *   totalDistance: number,
 *   totalWaiting: number,
 *   estimatedDemand: number,
 *   cargoBreakdown: Record<string, number>,
 * }}
 */
export function computeRouteSummary(state, stopIds) {
  const stations = Array.isArray(state?.stations) ? state.stations : [];
  const byId = new Map();
  for (const st of stations) {
    if (st && st.id != null) byId.set(st.id, st);
  }

  const ids = Array.isArray(stopIds) ? stopIds : [];
  const resolved = [];
  for (const id of ids) {
    const st = byId.get(id);
    if (st) resolved.push(st);
  }

  let legDistance = 0;
  for (let i = 1; i < resolved.length; i++) {
    const a = entityCoords(resolved[i - 1]);
    const b = entityCoords(resolved[i]);
    if (a && b) {
      legDistance += Math.round(Math.abs(a.x - b.x) + Math.abs(a.y - b.y));
    }
  }

  let returnLeg = 0;
  if (resolved.length >= 2) {
    const first = entityCoords(resolved[0]);
    const last = entityCoords(resolved[resolved.length - 1]);
    if (first && last) {
      returnLeg = Math.round(Math.abs(last.x - first.x) + Math.abs(last.y - first.y));
    }
  }

  const seen = new Set();
  /** @type {Record<string, number>} */
  const cargoBreakdown = {};
  let totalWaiting = 0;
  for (const st of resolved) {
    if (seen.has(st.id)) continue;
    seen.add(st.id);
    const cargo = st.cargo || {};
    for (const c of Object.keys(cargo)) {
      const amt = packetTotal(cargo[c]);
      if (amt > 0) {
        cargoBreakdown[c] = (cargoBreakdown[c] || 0) + amt;
        totalWaiting += amt;
      }
    }
  }

  // Estimated demand: live waiting cargo, with a small baseline per connected stop when idle.
  const estimatedDemand = totalWaiting > 0 ? totalWaiting : (seen.size >= 2 ? seen.size * 15 : 0);

  return {
    stopCount: resolved.length,
    uniqueStopCount: seen.size,
    legDistance,
    roundTripDistance: legDistance + returnLeg,
    totalDistance: legDistance,
    totalWaiting,
    estimatedDemand,
    cargoBreakdown,
  };
}

/**
 * Filter player-owned stations matching the active wizard mode (`'road'` or `'rail'`).
 * @param {any} state
 * @param {'road'|'rail'} mode
 */
function matchingStations(state, mode) {
  const stations = Array.isArray(state?.stations) ? state.stations : [];
  return stations.filter((st) => {
    if (!st || st.ownerId != null) return false;
    const k = st.kinds || {};
    if (mode === 'rail') return !!k.rail;
    return !!(k.bus || k.truck);
  });
}

/**
 * Human-readable facility tag for a station in the picker.
 * @param {any} st
 * @param {'road'|'rail'} mode
 */
function stationKindTag(st, mode) {
  const k = (st && st.kinds) || {};
  if (mode === 'rail') return 'Rail';
  if (k.bus && k.truck) return 'Bus/Truck';
  if (k.truck) return 'Truck';
  return 'Bus';
}

/**
 * Infer whether selected road stops require a bus (`'bus'`) or truck (`'truck'`) model.
 * @param {any[]} stops
 * @returns {'bus'|'truck'|'any'}
 */
function roadStopSubtype(stops) {
  if (!stops.length) return 'any';
  const allBus = stops.every((st) => st.kinds && st.kinds.bus);
  const allTruck = stops.every((st) => st.kinds && st.kinds.truck);
  if (allBus && !allTruck) return 'bus';
  if (allTruck && !allBus) return 'truck';
  return 'any';
}

/**
 * Execute a simulation command via `app.exec` when available, with headless fallback.
 * @param {any} app
 * @param {any} res
 * @param {any} [opts]
 */
function execCmd(app, res, opts) {
  if (typeof app?.exec === 'function') return app.exec(res, opts);
  if (!res || !res.ok) {
    app?.toast?.((res && res.error) || 'Not possible', 'error', true);
    return false;
  }
  return true;
}

/**
 * Safe empty-children helper compatible with both browser DOM and minimal Node mock DOMs.
 * @param {any} node
 */
function emptyNode(node) {
  if (!node) return;
  if (node.firstChild) clear(node);
  if (Array.isArray(node.children)) {
    while (node.children.length > 0) {
      const ch = node.children[node.children.length - 1];
      if (typeof node.removeChild === 'function') node.removeChild(ch);
      else node.children.pop();
    }
  }
}

/**
 * Labeled form row.
 * @param {string} label
 * @param {HTMLElement} input
 */
function field(label, input) {
  return el('label.field', null, el('span.field-label', { text: label }), input);
}

/**
 * Open the Quick Route Wizard window.
 * @param {import('../app.js').App} app
 */
export function openRouteWizard(app) {
  return app.wm.open('routeWizard', {
    title: 'Quick Route Wizard',
    width: 380,
    build(body, win) {
      const g = app.game;
      let mode = /** @type {'road'|'rail'} */ ('road');
      /** @type {number[]} */
      let selectedStopIds = [];
      /** @type {number|null} null = auto-select nearest depot */
      let depotOverrideId = null;
      let lastLaunchedVehicleId = null;

      // Auto-pick rail mode initially if there are 2+ rail stations and <2 road stations
      const initRoad = matchingStations(g.state, 'road');
      const initRail = matchingStations(g.state, 'rail');
      if (initRoad.length < 2 && initRail.length >= 2) mode = 'rail';

      // ---- Step 1: Transport Mode ---------------------------------------------------------
      const roadBtn = el('button.btn', {
        type: 'button',
        text: 'Road (Bus / Truck)',
        'data-rw-mode': 'road',
        onclick: () => setMode('road'),
      });
      const railBtn = el('button.btn', {
        type: 'button',
        text: 'Rail (Train)',
        'data-rw-mode': 'rail',
        onclick: () => setMode('rail'),
      });
      const modeSection = el('div.rw-section', { style: { marginBottom: '10px' } },
        el('div.small.muted', { text: '1. Transport Mode', style: { fontWeight: '600', marginBottom: '4px' } }),
        el('div.btn-row', null, roadBtn, railBtn),
      );

      // ---- Step 2: Pick Stops -------------------------------------------------------------
      const stopsEmptyBox = el('div.rw-empty', { style: { marginBottom: '6px' } });
      const selectedListEl = el('div.list', { 'data-rw': 'selected-stops', style: { marginBottom: '6px' } });
      const availListEl = el('div.list', { 'data-rw': 'available-stops', style: { maxHeight: '140px', overflowY: 'auto' } });
      const routeSummaryEl = el('div.small.mono.muted', { 'data-rw': 'summary', style: { marginTop: '4px' } });
      const stopsSection = el('div.rw-section', { style: { marginBottom: '10px' } },
        el('div.small.muted', { text: '2. Pick Stops (2+ stations)', style: { fontWeight: '600', marginBottom: '4px' } }),
        stopsEmptyBox,
        selectedListEl,
        availListEl,
        routeSummaryEl,
      );

      // ---- Step 3: Vehicle & Nearest Depot ------------------------------------------------
      const depotEmptyBox = el('div.rw-empty', { style: { marginBottom: '6px' } });
      const depotSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'data-rw': 'depot', 'aria-label': 'Depot' }));
      const depotRow = field('Depot', depotSel);

      const modelSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'data-rw': 'model', 'aria-label': 'Vehicle model' }));
      const modelRow = field('Vehicle', modelSel);

      const wagonSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'data-rw': 'wagon', 'aria-label': 'Wagon model' }));
      const wagonRow = field('Wagon', wagonSel);

      const wagonCountIn = /** @type {HTMLInputElement} */ (el('input.input', {
        type: 'number',
        min: '1',
        max: '10',
        value: '3',
        'data-rw': 'wagon-count',
        'aria-label': 'Wagon count',
        style: { width: '5em' },
      }));
      const wagonCountRow = field('Wagons', wagonCountIn);

      const cargoSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'data-rw': 'cargo', 'aria-label': 'Cargo' }));
      const cargoRow = field('Cargo', cargoSel);

      const modelStatsEl = el('div.small.muted', { 'data-rw': 'model-stats', style: { marginTop: '2px' } });
      const costEl = el('div.total.mono', { 'data-rw': 'cost', style: { marginTop: '4px' } });

      const vehicleSection = el('div.rw-section', { style: { marginBottom: '10px' } },
        el('div.small.muted', { text: '3. Vehicle & Nearest Depot', style: { fontWeight: '600', marginBottom: '4px' } }),
        depotEmptyBox,
        depotRow,
        modelRow,
        wagonRow,
        wagonCountRow,
        cargoRow,
        modelStatsEl,
        costEl,
      );

      // ---- Step 4: Launch Route -----------------------------------------------------------
      const launchReasonEl = el('div.small.muted', { 'data-rw': 'launch-reason', style: { marginBottom: '4px' } });
      const launchBtn = /** @type {HTMLButtonElement} */ (el('button.btn.primary', {
        type: 'button',
        text: 'Buy & Launch Route',
        'data-rw': 'launch',
      }));
      const inspectRow = el('div.btn-row', { 'data-rw': 'inspect-row', style: { marginTop: '6px' } });
      inspectRow.hidden = true;

      const launchSection = el('div.rw-section', null,
        el('div.small.muted', { text: '4. Launch Route', style: { fontWeight: '600', marginBottom: '4px' } }),
        launchReasonEl,
        el('div.btn-row', null, launchBtn),
        inspectRow,
      );

      body.append(modeSection, stopsSection, vehicleSection, launchSection);

      // ---- Internal state & model cache ---------------------------------------------------
      /** @type {Record<string, any>} */
      let byId = {};
      let lastDepotSig = '';
      let lastModelSig = '';
      let lastStopSig = '';

      function setMode(next) {
        if (mode === next) return;
        mode = next;
        selectedStopIds = [];
        depotOverrideId = null;
        lastDepotSig = '';
        lastModelSig = '';
        lastStopSig = '';
        refresh(true);
      }

      function currentRefStation() {
        if (!selectedStopIds.length) return null;
        return (g.state.stations || []).find((st) => st.id === selectedStopIds[0]) || null;
      }

      function resolvedDepot() {
        const depots = (g.state.depots || []).filter((d) => d && d.ownerId == null && d.kind === mode);
        if (!depots.length) return null;
        if (depotOverrideId != null) {
          const found = depots.find((d) => d.id === depotOverrideId);
          if (found) return found;
        }
        return findNearestDepot(g.state, mode, currentRefStation());
      }

      function fillCargoSelect() {
        const carrier = mode === 'rail' ? byId[wagonSel.value] : byId[modelSel.value];
        const cargos = carrier ? effectiveCargos(carrier.cargos || [], g.state) : [];
        const prev = cargoSel.value;
        emptyNode(cargoSel);
        for (const c of cargos) {
          cargoSel.appendChild(el('option', { value: c, text: cargoName(c) }));
        }
        if (cargos.includes(prev)) cargoSel.value = prev;
        else if (cargos.length) cargoSel.value = cargos[0];
        cargoSel.disabled = cargos.length <= 1;
      }

      function syncDepots(force = false) {
        const depots = (g.state.depots || []).filter((d) => d && d.ownerId == null && d.kind === mode);
        const nearest = findNearestDepot(g.state, mode, currentRefStation());
        const sig = `${mode}|${nearest ? nearest.id : 'none'}|${depotOverrideId ?? 'auto'}|${depots.map((d) => `${d.id}:${d.name || ''}:${d.x},${d.y}`).join(',')}`;
        if (!force && sig === lastDepotSig) return;
        lastDepotSig = sig;

        emptyNode(depotEmptyBox);
        if (!depots.length) {
          depotRow.hidden = true;
          const toolId = mode === 'rail' ? 'railDepot' : 'roadDepot';
          const toolLabel = mode === 'rail' ? 'Build Rail Depot' : 'Build Road Depot';
          depotEmptyBox.hidden = false;
          depotEmptyBox.append(
            el('div.small.warn', { text: `No ${mode} depot found. Build one to purchase vehicles.`, style: { marginBottom: '4px' } }),
            el('button.btn.sm', {
              type: 'button',
              text: `+ ${toolLabel}`,
              'data-rw-build': toolId,
              onclick: () => app.setTool?.(toolId),
            }),
          );
          return;
        }

        depotEmptyBox.hidden = true;
        depotRow.hidden = false;
        emptyNode(depotSel);
        const nearestLabel = nearest ? `${nearest.name || `Depot at ${nearest.x},${nearest.y}`}` : 'Nearest';
        depotSel.appendChild(el('option', { value: 'auto', text: `Auto (nearest: ${nearestLabel})` }));
        for (const d of depots) {
          const label = d.name || `Depot at ${d.x},${d.y}`;
          depotSel.appendChild(el('option', { value: String(d.id), text: label }));
        }
        depotSel.value = depotOverrideId != null && depots.some((d) => d.id === depotOverrideId)
          ? String(depotOverrideId)
          : 'auto';
      }

      function syncModels(force = false) {
        const selectedStops = selectedStopIds
          .map((id) => (g.state.stations || []).find((st) => st.id === id))
          .filter(Boolean);
        const subtype = mode === 'road' ? roadStopSubtype(selectedStops) : 'rail';

        const engines = mode === 'rail' ? g.listModels('engine') : [];
        const wagons = mode === 'rail' ? g.listModels('wagon') : [];
        const roadModels = mode === 'road'
          ? g.listModels('road').filter((m) => m.kind !== 'tram')
          : [];

        const sig = `${mode}|${subtype}|${engines.map((m) => m.id).join(',')}|${wagons.map((m) => m.id).join(',')}|${roadModels.map((m) => m.id).join(',')}`;
        if (!force && sig === lastModelSig) return;
        lastModelSig = sig;

        byId = {};
        for (const m of [...engines, ...wagons, ...roadModels]) byId[m.id] = m;

        if (mode === 'rail') {
          wagonRow.hidden = false;
          wagonCountRow.hidden = false;
          const prevEng = modelSel.value;
          const prevWag = wagonSel.value;
          emptyNode(modelSel);
          for (const m of engines) {
            modelSel.appendChild(el('option', {
              value: m.id,
              text: `${engineDisplayName(g.state, m)} (${kmhText(m.speed)}) — ${money(m.cost)}`,
            }));
          }
          if (engines.some((m) => m.id === prevEng)) modelSel.value = prevEng;
          else if (engines.length) modelSel.value = engines[0].id;

          emptyNode(wagonSel);
          for (const w of wagons) {
            wagonSel.appendChild(el('option', {
              value: w.id,
              text: `${engineDisplayName(g.state, w)} (cap ${num(w.capacity || 0)}) — ${money(w.cost)}`,
            }));
          }
          if (wagons.some((w) => w.id === prevWag)) {
            wagonSel.value = prevWag;
          } else if (wagons.length) {
            const passWagon = wagons.find((w) => (w.cargos || []).includes('PASS'));
            const freightWagon = wagons.find((w) => w.id === 'wag_hopper') || wagons[0];
            wagonSel.value = (passWagon || freightWagon).id;
          }

          const lengthLimitWagons = Math.max(1, Math.floor((maxTrainLengthTiles(g.state) / 0.5) - 1 + 1e-9));
          const maxWagonsLimit = Math.max(1, Math.min(getSetting(g.state, 'maxTrainWagons') || 10, lengthLimitWagons));
          wagonCountIn.max = String(maxWagonsLimit);
          const curCount = Number(wagonCountIn.value);
          if (!Number.isFinite(curCount) || curCount < 1 || curCount > maxWagonsLimit) {
            wagonCountIn.value = String(defaultWagonCount(g.state, maxWagonsLimit, getSetting));
          }
        } else {
          wagonRow.hidden = true;
          wagonCountRow.hidden = true;
          const prevRoad = modelSel.value;
          emptyNode(modelSel);
          for (const m of roadModels) {
            modelSel.appendChild(el('option', {
              value: m.id,
              text: `${engineDisplayName(g.state, m)} (${kmhText(m.speed)}, cap ${num(m.capacity || 0)}) — ${money(m.cost)}`,
            }));
          }
          const isBusModel = (m) => (m.cargos || []).includes('PASS') || (m.cargos || []).includes('MAIL');
          const matchesSubtype = (m) => {
            if (subtype === 'bus') return isBusModel(m);
            if (subtype === 'truck') return !isBusModel(m);
            return true;
          };
          const prevObj = roadModels.find((m) => m.id === prevRoad);
          if (prevObj && matchesSubtype(prevObj)) {
            modelSel.value = prevRoad;
          } else {
            const preferred = roadModels.find(matchesSubtype) || roadModels[0];
            if (preferred) modelSel.value = preferred.id;
          }
        }

        fillCargoSelect();
      }

      function computeTotalCost() {
        if (mode === 'rail') {
          const eng = byId[modelSel.value];
          const wag = byId[wagonSel.value];
          const count = Math.max(1, Math.round(Number(wagonCountIn.value) || 1));
          return (eng ? eng.cost : 0) + (wag ? wag.cost * count : 0);
        }
        const m = byId[modelSel.value];
        return m ? m.cost : 0;
      }

      function renderStops(force = false) {
        const stations = matchingStations(g.state, mode);
        const validIds = new Set(stations.map((st) => st.id));
        selectedStopIds = selectedStopIds.filter((id) => validIds.has(id));

        const stopSig = `${mode}|${selectedStopIds.join(',')}|${stations.map((st) => `${st.id}:${st.name}:${stationWaiting(st)}`).join('|')}`;
        if (!force && stopSig === lastStopSig) return;
        lastStopSig = stopSig;

        // Empty state (<2 matching stations)
        emptyNode(stopsEmptyBox);
        if (stations.length < 2) {
          stopsEmptyBox.hidden = false;
          const msg = stations.length === 0
            ? `No ${mode} stations yet. Build at least 2 to create a route.`
            : `Only 1 ${mode} station found. Build at least 1 more to connect a route.`;
          const btns = mode === 'rail'
            ? [el('button.btn.sm', { type: 'button', text: '+ Build Rail Station', 'data-rw-build': 'station', onclick: () => app.setTool?.('station') })]
            : [
                el('button.btn.sm', { type: 'button', text: '+ Build Bus Stop', 'data-rw-build': 'busStop', onclick: () => app.setTool?.('busStop') }),
                el('button.btn.sm', { type: 'button', text: '+ Build Truck Stop', 'data-rw-build': 'truckStop', onclick: () => app.setTool?.('truckStop') }),
              ];
          stopsEmptyBox.append(
            el('div.small.warn', { text: msg, style: { marginBottom: '4px' } }),
            el('div.btn-row', null, ...btns),
          );
        } else {
          stopsEmptyBox.hidden = true;
        }

        // Selected stops list (with reorder & remove)
        emptyNode(selectedListEl);
        if (selectedStopIds.length > 0) {
          const byStationId = new Map(stations.map((st) => [st.id, st]));
          selectedStopIds.forEach((stId, idx) => {
            const st = byStationId.get(stId);
            if (!st) return;
            const wait = stationWaiting(st);
            const upBtn = el('button.btn.sm', {
              type: 'button',
              text: '↑',
              title: 'Move stop up',
              disabled: idx === 0,
              onclick: () => {
                if (idx <= 0) return;
                const copy = selectedStopIds.slice();
                [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                selectedStopIds = copy;
                refresh(true);
              },
            });
            const downBtn = el('button.btn.sm', {
              type: 'button',
              text: '↓',
              title: 'Move stop down',
              disabled: idx === selectedStopIds.length - 1,
              onclick: () => {
                if (idx >= selectedStopIds.length - 1) return;
                const copy = selectedStopIds.slice();
                [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                selectedStopIds = copy;
                refresh(true);
              },
            });
            const rmBtn = el('button.btn.sm', {
              type: 'button',
              text: '×',
              title: 'Remove stop',
              onclick: () => {
                selectedStopIds = selectedStopIds.filter((_, i) => i !== idx);
                refresh(true);
              },
            });
            selectedListEl.appendChild(el('div.row', {
              'data-rw-selected': String(st.id),
              style: { display: 'flex', alignItems: 'center', gap: '4px', padding: '2px 0' },
            },
              el('span.mono.small', { text: `${idx + 1}.` }),
              el('span.small', { text: st.name, style: { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis' } }),
              el('span.muted.small.mono', { text: `${num(wait)} wait` }),
              upBtn,
              downBtn,
              rmBtn,
            ));
          });
        } else if (stations.length >= 2) {
          selectedListEl.appendChild(el('div.muted.small', { text: 'Click "+ Add" on 2+ stations below to build your route.' }));
        }

        // Available stations list
        emptyNode(availListEl);
        for (const st of stations) {
          const wait = stationWaiting(st);
          const tag = stationKindTag(st, mode);
          const inRoute = selectedStopIds.includes(st.id);
          const addBtn = el('button.btn.sm', {
            type: 'button',
            text: inRoute ? '+ Again' : '+ Add',
            'data-rw-add': String(st.id),
            onclick: () => {
              selectedStopIds = [...selectedStopIds, st.id];
              refresh(true);
            },
          });
          availListEl.appendChild(el('div.row', {
            'data-rw-station': String(st.id),
            style: { display: 'flex', alignItems: 'center', gap: '6px', padding: '2px 0' },
          },
            el('span.small', { text: `${st.name} [${tag}]`, style: { flex: '1' } }),
            el('span.muted.small.mono', { text: `${num(wait)} waiting` }),
            addBtn,
          ));
        }

        // Route summary
        const summary = computeRouteSummary(g.state, selectedStopIds);
        if (summary.stopCount >= 2) {
          setText(
            routeSummaryEl,
            `${summary.stopCount} stops · ${num(summary.legDistance)} tiles (${num(summary.roundTripDistance)} round-trip) · ${num(summary.totalWaiting)} waiting (est. demand ${num(summary.estimatedDemand)})`,
          );
        } else if (summary.stopCount === 1) {
          setText(routeSummaryEl, `1 stop selected · add at least 1 more station`);
        } else {
          setText(routeSummaryEl, '');
        }
      }

      function updatePricingAndLaunchState() {
        const depot = resolvedDepot();
        const cost = computeTotalCost();
        const summary = computeRouteSummary(g.state, selectedStopIds);

        if (mode === 'rail') {
          const eng = byId[modelSel.value];
          const wag = byId[wagonSel.value];
          const n = Math.max(1, Math.round(Number(wagonCountIn.value) || 1));
          const statsParts = [];
          if (eng) statsParts.push(`${kmhText(eng.speed)}`);
          if (wag) statsParts.push(`cap ${num((wag.capacity || 0) * n)} (${n}×${num(wag.capacity || 0)})`);
          setText(modelStatsEl, statsParts.join(' · '));
        } else {
          const m = byId[modelSel.value];
          const statsParts = [];
          if (m && m.speed) statsParts.push(kmhText(m.speed));
          if (m && m.capacity) statsParts.push(`cap ${num(m.capacity)}`);
          if (m && m.running) statsParts.push(`run ${money(m.running)}/yr`);
          setText(modelStatsEl, statsParts.join(' · '));
        }

        setText(costEl, `Total cost: ${money(cost)}`);

        let reason = '';
        if (summary.uniqueStopCount < 2) {
          reason = 'Select at least 2 different stations.';
        } else if (!depot) {
          reason = `Build a ${mode} depot first.`;
        } else if (!byId[modelSel.value] || (mode === 'rail' && !byId[wagonSel.value])) {
          reason = 'No compatible vehicle model available for this year.';
        } else if (!g.state.editor && cost > g.state.company.money) {
          reason = `Not enough money: costs ${money(cost)}, you have ${money(g.state.company.money)}.`;
        }

        launchBtn.disabled = !!reason;
        setText(launchReasonEl, reason);
        launchBtn.title = reason || 'Buy vehicle, assign selected stops as orders, and start immediately';

        // Update inspect shortcut if a vehicle was launched
        if (lastLaunchedVehicleId != null) {
          const launched = (g.state.vehicles || []).find((v) => v.id === lastLaunchedVehicleId);
          if (launched) {
            inspectRow.hidden = false;
            emptyNode(inspectRow);
            inspectRow.append(
              el('button.btn.sm', {
                type: 'button',
                text: `Inspect ${launched.name}`,
                'data-rw': 'inspect-launched',
                onclick: () => app.open?.('vehicle', launched.id),
              }),
              el('button.btn.sm', {
                type: 'button',
                text: 'Edit Orders',
                onclick: () => app.open?.('orders', launched.id),
              }),
            );
          } else {
            inspectRow.hidden = true;
          }
        }
      }

      function refresh(force = false) {
        roadBtn.classList?.toggle?.('primary', mode === 'road');
        railBtn.classList?.toggle?.('primary', mode === 'rail');
        renderStops(force);
        syncDepots(force);
        syncModels(force);
        updatePricingAndLaunchState();
      }

      depotSel.addEventListener('change', () => {
        depotOverrideId = depotSel.value === 'auto' ? null : Number(depotSel.value);
        updatePricingAndLaunchState();
      });

      const onModelChange = () => {
        fillCargoSelect();
        updatePricingAndLaunchState();
      };
      modelSel.addEventListener('change', onModelChange);
      modelSel.addEventListener('input', onModelChange);
      wagonSel.addEventListener('change', onModelChange);
      wagonSel.addEventListener('input', onModelChange);
      wagonCountIn.addEventListener('input', () => updatePricingAndLaunchState());
      wagonCountIn.addEventListener('change', () => updatePricingAndLaunchState());

      launchBtn.addEventListener('click', () => {
        const depot = resolvedDepot();
        if (!depot) {
          app.toast?.(`No ${mode} depot available`, 'error', true);
          return;
        }
        const summary = computeRouteSummary(g.state, selectedStopIds);
        if (summary.uniqueStopCount < 2) {
          app.toast?.('Select at least 2 stations first', 'error', true);
          return;
        }

        const spec = mode === 'rail'
          ? {
              modelId: modelSel.value,
              wagonModelId: wagonSel.value,
              wagons: Math.max(1, Math.round(Number(wagonCountIn.value) || 1)),
              cargoId: cargoSel.value || undefined,
            }
          : {
              modelId: modelSel.value,
              cargoId: cargoSel.value || undefined,
            };

        // 1. Buy the selected vehicle at the chosen depot
        const buyRes = g.buyVehicle(depot.id, spec);
        if (!execCmd(app, buyRes, { sound: 'build', x: depot.x, y: depot.y })) return;
        const v = buyRes.vehicle;
        if (!v) return;

        // 2. Assign every selected stop in sequence via game.setOrders
        const orders = selectedStopIds.map((stationId) => ({
          stationId,
          load: 'normal',
          unload: 'normal',
        }));
        const orderRes = g.setOrders(v.id, orders);
        if (!execCmd(app, orderRes, { quiet: true, sound: 'click' })) {
          // Vehicle was bought, let the player adjust orders directly
          app.open?.('orders', v.id);
          return;
        }

        // 3. Start the vehicle immediately if created stopped / in depot
        if (v.state === 'depot' || v.state === 'stopped') {
          const startRes = g.startVehicle(v.id);
          if (!execCmd(app, startRes, { quiet: true, sound: 'horn' })) {
            lastLaunchedVehicleId = v.id;
            refresh(true);
            return;
          }
        }

        const modelObj = byId[modelSel.value];
        const modelLabel = modelObj ? engineDisplayName(g.state, modelObj) : (v.name || 'Vehicle');
        lastLaunchedVehicleId = v.id;
        app.toast?.(`Launched ${modelLabel} on ${selectedStopIds.length}-stop route!`, 'good');
        refresh(true);
      });

      refresh(true);
      return () => refresh(false);
    },
  });
}
