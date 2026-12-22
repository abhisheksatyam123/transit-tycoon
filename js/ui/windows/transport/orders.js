/**
 * Orders editor: a card per stop (see ordersCard.js), "+ Add stop" (map click or the station picker), secondary
 * actions (conditional, nearest depot) and a "More" panel (copy / share, timetable, start date, backup).
 * All edits go through game.setOrders(id, orders) or the same per-order game commands as before.
 */
import { el, setText } from '../../core/dom.js';
import { listOrEmpty } from '../common.js';
import { createAddOrderTool, appendOrder, appendDepotOrder, insertOrder, insertDepotOrder, stationUsableBy } from '../../tools/transport/addOrder.js';
import { hasTimetable, isDepotOrder, distinctOrderStations } from '../../../simulation/transport/orders/orders.js';
import { isCond } from '../../../simulation/transport/orders/condOrders.js';
import { timetableComplete, roundTicks, timetableEstimatesOn, timetableLatenessConditionalOn } from '../../../simulation/transport/orders/ttSchedule.js';
import { timetableSubDayOn, ttFormatTime } from '../../../simulation/transport/orders/ttTimeUnits.js';
import { TICKS_PER_DAY } from '../../../simulation/core/constants.js';
import { sharers } from '../../../simulation/transport/orders/sharedOrders.js';
import { createStopCard, updateStopCard, createCondCard, updateCondCard, depotKindOk, speedFactor, autoRefitShown } from './ordersCard.js';
import { isLocalOwner } from '../../core/localCompany.js';
import { CHART_PALETTE, escSvg } from '../../core/svgCharts.js';

export { autoRefitShown, stationUsableBy };

/**
 * Truncate an order label to fit inside the compact route-loop header SVG.
 * @param {string} text
 * @param {number} [maxLen=10]
 * @returns {string}
 */
function shortOrderLabel(text, maxLen = 10) {
  const s = String(text || '');
  return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
}

/**
 * Compact live SVG route-loop header for the Orders window:
 * numbered stop nodes, depot badges, highlighted active leg (`currentOrderIndex`),
 * and curved dashed jump arcs for conditional orders (`cond` / jump targets).
 * Pure helper exported for unit testing.
 *
 * @param {Array<any>} orders
 * @param {number} [currentOrderIndex=-1]
 * @param {{ resolveName?: (order: any, index: number) => string }} [opts]
 * @returns {string} inline SVG markup
 */
export function buildOrdersLoopSvg(orders, currentOrderIndex = -1, opts = {}) {
  const list = Array.isArray(orders) ? orders.filter(Boolean) : [];
  const activeIdx = Number.isInteger(currentOrderIndex) && currentOrderIndex >= 0 && currentOrderIndex < list.length
    ? currentOrderIndex
    : -1;
  const ariaLabel = list.length
    ? `Order loop with ${list.length} order${list.length === 1 ? '' : 's'}${activeIdx >= 0 ? `, active order ${activeIdx + 1}` : ''}`
    : 'Empty order loop';

  if (list.length === 0) {
    const w = 340;
    const h = 44;
    return `<svg class="ui-orders-loop-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escSvg(ariaLabel)}" xmlns="http://www.w3.org/2000/svg">`
      + `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="5" fill="${CHART_PALETTE.bg}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
      + `<text x="${w / 2}" y="26" text-anchor="middle" font-size="9.5" fill="${CHART_PALETTE.muted}">No orders assigned — add 2+ stops to form a loop</text>`
      + `</svg>`;
  }

  const hasCond = list.some((o) => isCond(o));
  const topArcPad = hasCond ? 22 : 6;
  const nodeY = topArcPad + 16;
  const padX = 28;
  const stepX = list.length > 6 ? 56 : 70;
  const firstX = padX;
  const lastX = firstX + (list.length - 1) * stepX;
  const w = Math.max(340, lastX + padX + 12);
  const retY = nodeY + 34;
  const h = list.length >= 2 ? retY + 12 : nodeY + 26;

  const resolveName = typeof opts.resolveName === 'function' ? opts.resolveName : null;
  let parts = `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="5" fill="${CHART_PALETTE.bg}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`;

  // Forward legs between consecutive orders (highlight incoming leg into activeIdx)
  for (let i = 0; i < list.length - 1; i++) {
    const x1 = firstX + i * stepX + 12;
    const x2 = firstX + (i + 1) * stepX - 14;
    const isActiveLeg = activeIdx === i + 1;
    const stroke = isActiveLeg ? CHART_PALETTE.good : CHART_PALETTE.muted;
    const sw = isActiveLeg ? '2.2' : '1.4';
    parts += `<line class="orders-leg${isActiveLeg ? ' active' : ''}" data-from="${i}" data-to="${i + 1}" x1="${x1}" y1="${nodeY}" x2="${x2}" y2="${nodeY}" stroke="${stroke}" stroke-width="${sw}"/>`
      + `<polygon points="${x2},${nodeY - 3} ${x2 + 5},${nodeY} ${x2},${nodeY + 3}" fill="${stroke}"/>`;
  }

  // Return loop leg from last order back to order 0 (highlighted when activeIdx === 0)
  if (list.length >= 2) {
    const isActiveReturn = activeIdx === 0;
    const stroke = isActiveReturn ? CHART_PALETTE.good : CHART_PALETTE.muted;
    const sw = isActiveReturn ? '2' : '1.2';
    parts += `<path class="orders-return-leg${isActiveReturn ? ' active' : ''}" d="M ${lastX} ${nodeY + 12} C ${lastX} ${retY}, ${firstX} ${retY}, ${firstX} ${nodeY + 14}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-dasharray="4 3" opacity="${isActiveReturn ? '0.95' : '0.7'}"/>`
      + `<polygon points="${firstX - 3.2},${nodeY + 15.5} ${firstX},${nodeY + 11} ${firstX + 3.2},${nodeY + 15.5}" fill="${stroke}"/>`;
  }

  // Curved dashed jump arcs above nodes for conditional orders
  let arcTier = 0;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (!isCond(o)) continue;
    const target = Number(o.cond?.to);
    if (!Number.isInteger(target) || target < 0 || target >= list.length) continue;
    const sx = firstX + i * stepX;
    const tx = firstX + target * stepX;
    const lift = Math.max(4, topArcPad - 10 - (arcTier % 2) * 5);
    arcTier++;
    if (target === i) {
      // Self-loop jump arc
      parts += `<path class="orders-jump-arc" data-from="${i}" data-to="${target}" d="M ${sx - 5} ${nodeY - 11} C ${sx - 14} ${lift}, ${sx + 14} ${lift}, ${sx + 5} ${nodeY - 11}" fill="none" stroke="${CHART_PALETTE.purple}" stroke-width="1.4" stroke-dasharray="3 2"/>`;
    } else {
      const mx = (sx + tx) / 2;
      parts += `<path class="orders-jump-arc" data-from="${i}" data-to="${target}" d="M ${sx} ${nodeY - 11} Q ${mx.toFixed(1)} ${lift}, ${tx} ${nodeY - 12}" fill="none" stroke="${CHART_PALETTE.purple}" stroke-width="1.4" stroke-dasharray="3 2"/>`
        + `<circle cx="${tx}" cy="${nodeY - 12}" r="2.2" fill="${CHART_PALETTE.purple}"/>`;
    }
  }

  // Order nodes: numbered stop circle, depot badge, or conditional diamond
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    const cx = firstX + i * stepX;
    const isActive = i === activeIdx;
    const cond = isCond(o);
    const depot = !cond && isDepotOrder(o);
    const labelRaw = resolveName
      ? resolveName(o, i)
      : cond
        ? `→ #${(Number(o.cond?.to) || 0) + 1}`
        : depot
          ? (o.name || (o.depot === 'nearest' ? 'Near Dep' : 'Depot'))
          : (o.name || o.stationName || `Stop ${i + 1}`);
    const lbl = shortOrderLabel(labelRaw, 10);
    const ringCol = isActive
      ? CHART_PALETTE.good
      : cond
        ? CHART_PALETTE.purple
        : depot
          ? CHART_PALETTE.warn
          : CHART_PALETTE.accent;

    let shape = '';
    if (cond) {
      shape = `<polygon points="${cx},${nodeY - 11} ${cx + 11},${nodeY} ${cx},${nodeY + 11} ${cx - 11},${nodeY}" fill="${isActive ? '#1f3325' : CHART_PALETTE.track}" stroke="${ringCol}" stroke-width="${isActive ? '2.2' : '1.6'}"/>`
        + `<text x="${cx}" y="${nodeY + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${CHART_PALETTE.text}">?</text>`;
    } else if (depot) {
      shape = `<rect class="orders-depot-badge" x="${cx - 10}" y="${nodeY - 10}" width="20" height="20" rx="3.5" fill="${isActive ? '#1f3325' : CHART_PALETTE.track}" stroke="${ringCol}" stroke-width="${isActive ? '2.2' : '1.6'}"/>`
        + `<text x="${cx}" y="${nodeY + 3.5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${ringCol}">D${i + 1}</text>`;
    } else {
      shape = `<circle cx="${cx}" cy="${nodeY}" r="10.5" fill="${isActive ? '#1f3325' : CHART_PALETTE.track}" stroke="${ringCol}" stroke-width="${isActive ? '2.2' : '1.6'}"/>`
        + `<text x="${cx}" y="${nodeY + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${CHART_PALETTE.text}">${i + 1}</text>`;
    }

    parts += `<g class="orders-node${isActive ? ' active' : ''}${depot ? ' depot' : ''}${cond ? ' cond' : ''}" data-order-index="${i}">`
      + (isActive ? `<circle cx="${cx}" cy="${nodeY}" r="13.5" fill="none" stroke="${CHART_PALETTE.good}" stroke-width="1" opacity="0.55"/>` : '')
      + shape
      + `<text x="${cx}" y="${nodeY + 21}" text-anchor="middle" font-size="8" fill="${isActive ? CHART_PALETTE.good : CHART_PALETTE.muted}">${escSvg(lbl)}</text>`
      + `<title>${escSvg(`${i + 1}. ${labelRaw}`)}</title>`
      + `</g>`;
  }

  return `<svg class="ui-orders-loop-svg" data-active-index="${activeIdx}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escSvg(ariaLabel)}" xmlns="http://www.w3.org/2000/svg">${parts}</svg>`;
}

/**
 * @param {import('../../core/app.js').App} app
 * @param {number} id vehicle id
 */
export function openOrders(app, id) {
  const initV = app.findVehicle(id);
  if (initV && !isLocalOwner(app, initV)) return null;
  return app.wm.open('orders:' + id, {
    title: 'Orders',
    width: 400,
    onClose: () => { if (app.tool && app.tool.id === 'addOrder') app.setTool(null); },
    build(body, win) {
      const list = el('div.list.orders');
      const startBtn = el('button.btn', { type: 'button', text: 'Start vehicle', onclick: () => { const v = app.findVehicle(id); if (app.exec(app.game.startVehicle(id), { sound: 'horn' })) app.toast(`${v ? v.name : 'Vehicle'} started`, 'good'); } });

      /** Edit helpers shared with the cards (ordersCard.js). */
      const vehicle = () => app.findVehicle(id);
      /** Ctrl+click applies a clear to every order of the list (OpenTTD bulk variants). */
      const bulkIdx = (e, i) => (e && e.ctrlKey ? 'all' : i);
      const cloneOrder = (o) => (o.cond ? { ...o, cond: { ...o.cond } } : { ...o });
      const edit = (fn) => {
        const v = app.findVehicle(id);
        if (!v) return;
        const orders = v.orders.map(cloneOrder);
        fn(orders);
        app.exec(app.game.setOrders(id, orders), { quiet: true, sound: 'click' });
      };
      /** Like edit, but the callback returns the new list (move / delete renumber conditional targets). */
      const editList = (fn) => {
        const v = app.findVehicle(id);
        if (!v) return;
        app.exec(app.game.setOrders(id, fn(v.orders.map(cloneOrder))), { quiet: true, sound: 'click' });
      };
      /** Edit one conditional entry (orders[i].cond) in place on a copy; the list is re-validated by setOrders. */
      const condEdit = (i, fn) => {
        const v = app.findVehicle(id);
        if (!v || !v.orders[i] || !isCond(v.orders[i])) return;
        const orders = v.orders.map(cloneOrder);
        orders[i] = { cond: { ...orders[i].cond } };
        fn(orders[i].cond);
        app.exec(app.game.setOrders(id, orders), { quiet: true, sound: 'click' });
      };
      /** Speed limit input: km/h stored, shown in the Interface speed unit (blank = no limit). */
      const setOrderSpeed = (i, raw) => {
        const txt = String(raw).trim();
        if (txt === '') { app.exec(app.game.changeOrderTimes(id, i, { maxSpeed: null }), { quiet: true, sound: 'click' }); return; }
        const n = Number(txt);
        if (!Number.isFinite(n) || n <= 0) { app.toast('Speed limit must be a positive number', 'error', true); return; }
        app.exec(app.game.changeOrderTimes(id, i, { maxSpeed: Math.round(n / speedFactor()) }), { quiet: true, sound: 'click' });
      };
      const clearTimes = (e, i) => app.exec(app.game.changeOrderTimes(id, bulkIdx(e, i), { waitDays: null, travelDays: null }), { quiet: true, sound: 'click' });
      const clearSpeed = (e, i) => app.exec(app.game.changeOrderTimes(id, bulkIdx(e, i), { maxSpeed: null }), { quiet: true, sound: 'click' });
      const ctx = { app, id, vehicle, edit, editList, condEdit, setOrderSpeed, clearTimes, clearSpeed };

      // ---- Primary and secondary actions -------------------------------------------------
      // "+ Add stop" arms the map click tool and reveals the station picker (same tool and picker as before)
      const addStopBtn = el('button.btn.primary', { type: 'button', text: '+ Add stop', 'aria-expanded': 'false', title: 'Add a stop: click a station on the map, or pick one below' });
      addStopBtn.addEventListener('click', () => {
        if (app.tool && app.tool.id === 'addOrder') app.setTool(null);
        else app.setTool(createAddOrderTool(app, id));
      });
      // Conditional order (OpenTTD OT_CONDITIONAL): appended with the default condition "load % < 50" to the first order.
      const condBtn = el('button.btn.sm', { type: 'button', text: '+ Add conditional', title: 'Append a conditional order: jump to an order if a condition holds, else continue', onclick: () => {
        const v = app.findVehicle(id);
        if (!v) return;
        const orders = v.orders.map(cloneOrder);
        orders.push({ cond: { v: 'load', cmp: '<', val: 50, to: 0 } });
        app.exec(app.game.setOrders(id, orders), { quiet: true, sound: 'click' });
      } });
      // OpenTTD "Go to nearest depot": appends a depot order resolved to the closest reachable depot when current
      const nearestBtn = el('button.btn.sm', { type: 'button', text: '+ Nearest depot', title: 'Append a go-to-nearest-depot order: the closest reachable depot when this order is current (tick service only if needed / stop in depot in its row)', onclick: () => {
        const v = app.findVehicle(id);
        if (!v || !depotsFor(v).length) return;
        appendDepotOrder(app, id, 'nearest');
      } });
      const moreBtn = el('button.btn.sm', { type: 'button', text: 'More ▾', 'aria-expanded': 'false', title: 'Copy or share orders, timetable, start date and backup' });
      const morePanel = el('div.orders-more', { 'aria-label': 'More order actions' });
      morePanel.hidden = true;
      moreBtn.addEventListener('click', () => {
        morePanel.hidden = !morePanel.hidden;
        moreBtn.setAttribute('aria-expanded', String(!morePanel.hidden));
      });
      const toolbar = el('div.orders-toolbar', { role: 'toolbar', 'aria-label': 'Order actions' }, addStopBtn, condBtn, nearestBtn, el('span.spacer'), moreBtn, startBtn);

      // ---- Station picker (shown while the add-stop tool is armed) -----------------------
      const pickSel = el('select.input', { 'aria-label': 'Station to add', title: 'Pick a station this vehicle can use', style: { flex: '1', minWidth: '0' } });
      const pickBtn = el('button.btn', { type: 'button', text: 'Add', title: 'Append the selected station or depot to the orders', onclick: () => {
        const val = pickSel.value;
        if (!val) return;
        if (val.startsWith('d:')) appendDepotOrder(app, id, Number(val.slice(2)));
        else appendOrder(app, id, Number(val));
      } });
      // OpenTTD Orders > Insert: put the picked stop right after the current order (the current order is kept)
      const insertBtn = el('button.btn', { type: 'button', text: 'Insert', title: 'Insert the selected station or depot after the current order', onclick: () => {
        const val = pickSel.value;
        if (!val) return;
        if (val.startsWith('d:')) insertDepotOrder(app, id, Number(val.slice(2)));
        else insertOrder(app, id, Number(val));
      } });
      const pickRow = el('div.orders-picker', null, pickSel, pickBtn, insertBtn);
      pickRow.hidden = true;
      /** Depots this vehicle can be sent to (same kind, company's own; aircraft use the airport checks). */
      const depotsFor = (v) => app.game.state.depots.filter((d) => isLocalOwner(app, d) && depotKindOk(v, d));
      let pickSig = '';
      const fillPicker = (v) => {
        const sts = app.game.state.stations.filter((st) => isLocalOwner(app, st) && stationUsableBy(v, st));
        const deps = depotsFor(v);
        const sig = sts.map((st) => st.id + ':' + st.name).join('|') + '#' + deps.map((d) => d.id).join(',');
        if (sig === pickSig) return;
        pickSig = sig;
        pickSel.replaceChildren(el('option', { value: '', text: sts.length || deps.length ? 'Choose a station or depot…' : 'No station this vehicle can use' }),
          ...sts.map((st) => el('option', { value: String(st.id), text: st.name })),
          ...deps.map((d) => el('option', { value: 'd:' + d.id, text: `Go to depot at ${d.x},${d.y}` })));
        const noTargets = !sts.length && !deps.length;
        pickBtn.disabled = noTargets;
        insertBtn.disabled = noTargets;
      };

      // ---- More panel: copy / share, timetable, start date, backup ---------------------------
      // OpenTTD copy / share orders from another own vehicle (CmdCloneOrder CO_COPY / CO_SHARE): a picker lists compatible vehicles
      const coPicker = el('div.list.co-picker', { 'aria-label': 'Vehicles to copy or share orders with' });
      coPicker.hidden = true;
      let coMode = null;
      const coToggle = (mode) => { coMode = coMode === mode ? null : mode; coPicker.hidden = !coMode; coFill(); };
      const coCopyBtn = el('button.btn.sm', { type: 'button', text: 'Copy orders from…', title: 'Replace this vehicle\'s orders with a copy of another vehicle\'s orders', onclick: () => coToggle('copy') });
      const coShareBtn = el('button.btn.sm', { type: 'button', text: 'Share orders with…', title: 'Make this vehicle share the order list of another vehicle', onclick: () => coToggle('share') });
      /** Own vehicles that can copy from / share with v: same kind and road kind, with orders, not v. */
      const coCandidates = (v) => app.game.state.vehicles.filter((w) => w !== v && (w.ownerId ?? null) === (v.ownerId ?? null)
        && w.kind === v.kind && (w.roadType || null) === (v.roadType || null) && w.orders && w.orders.length);
      const coFill = () => {
        if (!coMode) return;
        const v = app.findVehicle(id);
        const list = v ? coCandidates(v) : [];
        coPicker.replaceChildren(...(list.length ? list : [null]).map((w) => w
          ? el('button.btn.sm', { type: 'button', text: w.name, onclick: () => {
            const share = coMode === 'share';
            coToggle(null);
            app.exec(app.game.copyOrders(id, w.id, { share }), { sound: 'click' });
          } })
          : el('span.muted.small', { text: 'No compatible vehicle with orders' })));
      };
      const autofillBtn = el('button.btn.sm', { type: 'button', text: 'Autofill timetable', title: 'Record the measured wait and travel times over one round of orders (Ctrl+click: keep longer existing waits)', onclick: (e) => {
        const v = app.findVehicle(id);
        if (v) app.exec(app.game.setTimetableAutofill(id, !v.autofill, { preserveWait: !!(e && e.ctrlKey) }), { quiet: true, sound: 'click' });
      } });
      const resetBtn = el('button.btn.sm', { type: 'button', text: 'Reset late', title: 'Clear recorded lateness for this vehicle (and shared-order group)', onclick: (e) => { const v = app.findVehicle(id); const applyToGroup = (v && v.orderGroup != null) || (e && e.ctrlKey); app.exec(app.game.resetLateness(id, { applyToGroup }), { quiet: true, sound: 'click' }); } });
      // OpenTTD timetable start: days from now (0 = now); blank clears. Spread evenly over the shared group.
      const startIn = el('input.input', { type: 'number', min: '0', max: '3650', step: '1', title: 'Timetable start date: days from now (blank = no start date)', placeholder: 'days', 'aria-label': 'Timetable start in days', style: 'width:5em',
        onchange: (e) => {
          const raw = String(e.target.value).trim();
          const n = Number(raw);
          if (raw === '') app.exec(app.game.setTimetableStart(id, null), { quiet: true, sound: 'click' });
          else if (!Number.isFinite(n) || n < 0) app.toast('Start date must be 0 or more days from now', 'error', true);
          else app.exec(app.game.setTimetableStart(id, app.game.state.tick + Math.round(n) * TICKS_PER_DAY), { quiet: true, sound: 'click' });
        } });
      const startLabel = el('span.muted.small', { text: '' });
      const spreadBtn = el('button.btn.sm', { type: 'button', text: 'Spread evenly', title: 'Set the start dates of all vehicles sharing these orders so they are evenly spaced over the timetable round (needs a complete timetable)',
        onclick: () => app.exec(app.game.spreadTimetableStart(id), { quiet: true, sound: 'click' }) });
      const clearBackupBtn = el('button.btn.sm', { type: 'button', text: 'Clear order backup', title: 'Clear the stored order backup for this vehicle\'s depot (no-op if none)', onclick: () => app.exec(app.game.clearOrderBackup(id), { quiet: true, sound: 'click' }) });
      clearBackupBtn.hidden = true;
      morePanel.append(
        el('div.orders-more-group', null, el('div.orders-more-title muted small', { text: 'Share' }), el('div.btn-row', null, coCopyBtn, coShareBtn), coPicker),
        el('div.orders-more-group', null, el('div.orders-more-title muted small', { text: 'Timetable' }), el('div.btn-row', null, autofillBtn, resetBtn),
          el('div.btn-row', null, el('span.small', { text: 'Start date: ' }), startIn, el('span.small', { text: ' days from now ' }), startLabel, spreadBtn)),
        el('div.orders-more-group', null, clearBackupBtn));

      // ---- Status under the list ----------------------------------------------------------------
      const sharedLabel = el('div.muted.small.shared-orders', { text: '' });
      const unshareBtn = el('button.btn.sm', { type: 'button', text: 'Unshare', title: 'Give this vehicle its own copy of the order list', onclick: () => app.exec(app.game.unshareOrders(id), { quiet: true, sound: 'click' }) });
      const sharedRow = el('div.btn-row.orders-shared', null, sharedLabel, unshareBtn);
      const totalLabel = el('div.muted.small.tt-total', { text: '' });
      const lateLine = el('div.small.tt-late', { text: '' });
      const needs2 = el('div.warn.small', { text: 'Needs 2+ orders (stations) to run a route.' });
      needs2.hidden = true;
      const hint = el('div.muted.small.orders-hint', { text: 'Stops are visited in list order. "Full load" waits until full.' });
      const loopStrip = el('div.ui-route-diagram', { 'data-orders': 'loop-svg' });
      let loopSig = '';

      body.append(toolbar, pickRow, morePanel, loopStrip, needs2, list, sharedRow, totalLabel, lateLine, hint);

      if (initV && initV.state === 'depot' && (!Array.isArray(initV.orders) || initV.orders.length === 0)) {
        if (typeof app.setTool === 'function') app.setTool(createAddOrderTool(app, id));
      }

      return () => {
        const v = app.findVehicle(id);
        if (!v) { win.close(); return; }
        win.setTitle(`Orders — ${v.name}`);
        needs2.hidden = distinctOrderStations(v) >= 2;
        const adding = !!app.tool && app.tool.id === 'addOrder';
        fillPicker(v);
        addStopBtn.classList.toggle('active', adding);
        addStopBtn.setAttribute('aria-expanded', String(adding));
        setText(addStopBtn, adding ? 'Click a station… (Esc)' : '+ Add stop');
        pickRow.hidden = !adding && v.orders.length >= 2;
        setText(hint, adding ? 'Click a station on the map or pick one from the picker row. Esc cancels.' : 'Stops are visited in list order. "Full load" waits until full.');
        startBtn.hidden = !(v.state === 'depot' || v.state === 'stopped');
        const readyToStart = v.state === 'depot' && v.orders.length >= 2;
        startBtn.classList.toggle('primary', readyToStart);
        addStopBtn.classList.toggle('primary', !readyToStart);
        clearBackupBtn.hidden = !(v.depotId != null && app.game.state.orderBackups && app.game.state.orderBackups[v.depotId] != null);
        const n = sharers(app.game.state, v).length;
        sharedRow.hidden = !n;
        setText(sharedLabel, n ? `Shared with ${n} other vehicle${n === 1 ? '' : 's'}` : '');
        setText(autofillBtn, v.autofill ? (v.autofillPreserve ? 'Autofill: on (keeping waits)' : 'Autofill: on (recording)') : 'Autofill timetable');
        autofillBtn.classList.toggle('active', !!v.autofill);
        resetBtn.hidden = v.lateDays == null && !v.lateTicks;
        const st = app.game.state;
        const tc = timetableComplete(v);
        const roundDays = Math.round(roundTicks(v.orders, timetableLatenessConditionalOn(st)) / TICKS_PER_DAY);
        const subDay = timetableSubDayOn(st);
        setText(totalLabel, roundDays > 0 ? `Total time: ${subDay ? ttFormatTime(roundDays, true) : `${roundDays} day${roundDays === 1 ? '' : 's'}`}${tc ? '' : ' (incomplete: every non-conditional order needs a travel time)'}` : '');
        setText(startLabel, v.ttStart != null ? (v.ttStart > st.tick ? `starts in ${Math.ceil((v.ttStart - st.tick) / TICKS_PER_DAY)} days` : 'started') : 'no start date');
        if (document.activeElement !== startIn) startIn.value = v.ttStart != null && v.ttStart > st.tick ? String(Math.ceil((v.ttStart - st.tick) / TICKS_PER_DAY)) : '';
        spreadBtn.disabled = !tc;
        spreadBtn.title = tc ? spreadBtn.title : 'Needs a complete timetable: every non-conditional order needs a travel time';
        const late = v.lateDays;
        setText(lateLine, !v.orders.some(hasTimetable) ? '' : late == null ? 'This vehicle is on time' : late > 0 ? `This vehicle is running ${late} day${late === 1 ? '' : 's'} late` : `This vehicle is running ${-late} day${late === -1 ? '' : 's'} early`);
        const nextLoopSig = `${v.orderIndex ?? -1}|${v.orders.map((o, i) => {
          if (isCond(o)) return `c:${i}:${o.cond?.to ?? ''}:${o.cond?.v ?? ''}`;
          if (isDepotOrder(o)) return `d:${i}:${o.depot === 'nearest' ? 'n' : o.depotId ?? ''}`;
          const stRec = app.findStation ? app.findStation(o.stationId) : null;
          return `s:${i}:${o.stationId}:${stRec ? stRec.name : ''}`;
        }).join('|')}`;
        if (nextLoopSig !== loopSig) {
          loopSig = nextLoopSig;
          loopStrip.innerHTML = buildOrdersLoopSvg(v.orders, v.orderIndex, {
            resolveName: (o, i) => {
              if (isCond(o)) return `→ #${(Number(o.cond?.to) || 0) + 1}`;
              if (isDepotOrder(o)) return o.depot === 'nearest' ? 'Near Dep' : 'Depot';
              const stRec = app.findStation ? app.findStation(o.stationId) : null;
              return stRec ? stRec.name : `Stop ${i + 1}`;
            },
          });
        }
        const estOn = timetableEstimatesOn(st);
        const items = v.orders.map((o, i) => {
          const est = estOn ? `:${o.estWaitDays ?? ''}:${o.estTravelDays ?? ''}` : '';
          const key = isCond(o)
            ? `cond:${i}${est}`
            : isDepotOrder(o)
              ? `depot:${i}:${o.depot === 'nearest' ? 'nearest' : o.depotId}${est}`
              : `stop:${i}:${o.stationId}${est}`;
          return { o, i, key };
        });
        listOrEmpty(list, items, (it) => it.key,
          (it) => (isCond(it.o) ? createCondCard(ctx, it) : createStopCard(ctx, it)),
          (row, it) => (isCond(it.o) ? updateCondCard(row, it, ctx) : updateStopCard(row, it, ctx)),
          'No stops yet. Add a station to start a route.');
      };
    },
  });
}
