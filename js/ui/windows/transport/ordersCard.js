/**
 * Orders window cards: one card per stop (or per conditional jump), built once and patched on every refresh.
 * Stop card: [number] [name / summary / warning] [Skip ▲ ▼ ✕]; then the Load, Unload and Stop controls (depot options
 * for depot stops); then a collapsed "Timing and speed" disclosure (wait, travel, speed limit, stop location, clears).
 * Every control makes the same game call as before. `ctx` (built in orders.js) carries the shared edit helpers:
 * ctx.app, ctx.id, ctx.vehicle(), ctx.edit(fn), ctx.editList(fn), ctx.condEdit(i, fn), ctx.setOrderSpeed(i, raw),
 * ctx.clearTimes(e, i), ctx.clearSpeed(e, i).
 */
import { el, setText } from '../../core/dom.js';
import { SPEED_UNITS } from '../../../simulation/company/currency.js';
import { currentSpeedUnit } from '../../core/units.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { cargoName, unloadMode, stopMode, orderFlagText, isDepotOrder, isNearestDepotOrder } from '../../../simulation/transport/orders/orders.js';
import { unbunchBlockReason } from '../../../simulation/transport/orders/unbunch.js';
import { refitCargos } from '../../../simulation/transport/vehicles/refit.js';
import { COND_VARS, COND_CMPS, condText, deleteOrderAt, moveOrderTo, isCond } from '../../../simulation/transport/orders/condOrders.js';
import { timetableEstimatesOn, timetableLatenessConditionalOn } from '../../../simulation/transport/orders/ttSchedule.js';
import { depotDisplayName, waypointDisplayName, isWaypointRecord } from '../../../simulation/core/cmdRename.js';
import { orderCargoWarning } from '../../../simulation/transport/orders/orderCargo.js';
import { CHART_PALETTE, escSvg } from '../../core/svgCharts.js';

const speedUnit = () => SPEED_UNITS[currentSpeedUnit()] || SPEED_UNITS.kmh;
export const speedUnitName = () => speedUnit().name;
export const speedFactor = () => speedUnit().factor;

export const LOAD_OPTIONS = [['normal', 'Normal load'], ['full', 'Full load'], ['fullAny', 'Full load any'], ['none', 'No loading']];
export const UNLOAD_OPTIONS = [['normal', 'Normal unload'], ['all', 'Unload all'], ['transfer', 'Transfer'], ['none', 'No unloading']];
export const STOP_OPTIONS = [['non', 'Non-stop'], ['all', 'Stop at all stations'], ['via', 'Go via']];
/** Train stop location on the platform (OpenTTD OrderStopLocation): far end is the default. */
export const STOP_AT_OPTIONS = [['near', 'Near end'], ['middle', 'Middle'], ['far', 'Far end']];

/**
 * Tiny 68x18 inline SVG platform alignment schematic showing where a train stops on the platform
 * (`'near'`, `'middle'`, or `'far'`).
 * Pure helper exported for unit testing.
 *
 * @param {'near'|'middle'|'far'|string} [stopLoc='far']
 * @returns {string} inline SVG markup
 */
export function platformStopAlignSvg(stopLoc = 'far') {
  const loc = stopLoc === 'near' || stopLoc === 'middle' || stopLoc === 'far' ? stopLoc : 'far';
  const trainW = 20;
  const trainX = loc === 'near' ? 7 : loc === 'middle' ? 24 : 41;
  const label = loc === 'near' ? 'Near end' : loc === 'middle' ? 'Middle' : 'Far end';
  return `<svg class="ui-platform-align-svg" data-stop-loc="${escSvg(loc)}" viewBox="0 0 68 18" width="68" height="18" role="img" aria-label="Platform alignment: ${escSvg(label)}" xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0.5" y="0.5" width="67" height="17" rx="3" fill="${CHART_PALETTE.bg}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    // Platform base & canopy ticks
    + `<rect x="6" y="12.5" width="56" height="3" rx="1" fill="${CHART_PALETTE.border}"/>`
    + `<line x1="6" y1="11.5" x2="62" y2="11.5" stroke="${CHART_PALETTE.muted}" stroke-width="0.8" stroke-dasharray="4 2"/>`
    // Rail track line & entry arrow on the near (left) end
    + `<line x1="2" y1="9" x2="66" y2="9" stroke="${CHART_PALETTE.muted}" stroke-width="0.9" opacity="0.65"/>`
    + `<polygon points="2,7.2 5,9 2,10.8" fill="${CHART_PALETTE.muted}" opacity="0.85"/>`
    // Far-end buffer stop marker
    + `<line x1="63" y1="6.5" x2="63" y2="11.5" stroke="${CHART_PALETTE.muted}" stroke-width="1.3"/>`
    // Train consist bar aligned to near / middle / far
    + `<rect class="platform-train-bar" x="${trainX}" y="4" width="${trainW}" height="6" rx="1.8" fill="${CHART_PALETTE.accent}" stroke="#141210" stroke-width="0.6"/>`
    + `<rect x="${trainX + trainW - 4}" y="5" width="2.5" height="2" rx="0.5" fill="#181613"/>`
    + `</svg>`;
}
/** Short words for the one-line card summary. */
const LOAD_SHORT = { normal: 'normal', full: 'full', fullAny: 'full any', none: 'none' };
const UNLOAD_SHORT = { normal: 'normal', all: 'all', transfer: 'transfer', none: 'none' };
const STOP_SHORT = { non: 'Non-stop', all: 'Stop at all', via: 'Go via' };

const COND_VAR_LABEL = { load: 'Load %', reliability: 'Reliability %', maxSpeed: 'Max speed (km/h)', age: 'Age (years)', service: 'Requires service', always: 'Always', lifetime: 'Remaining lifetime (years)', maxReliability: 'Max reliability %', drivingBackwards: 'Driving backwards' };
/** Help text per condition variable (select tooltip). */
const COND_VAR_HELP = {
  load: 'Cargo load as a percent of capacity', reliability: 'Current reliability of the vehicle, percent',
  maxSpeed: 'Maximum speed of the model, km/h', age: 'Age in whole years', service: 'True when the vehicle needs servicing',
  always: 'Always true (unconditional jump)', lifetime: 'Whole years until the max age; negative once past it',
  maxReliability: 'Maximum reliability of the engine model, percent',
  drivingBackwards: 'Skip when a train is driving backwards (reversed consist)',
};

/** Whether a depot can take this vehicle (kind match; a plane only at an airport it fits). */
export function depotKindOk(v, d) {
  const kind = v.kind === 'train' ? 'rail' : v.kind === 'aircraft' ? 'air' : v.kind === 'ship' ? 'ship' : 'road';
  return d.kind === kind;
}

/** Stop modes apply to trains and road vehicles only (OpenTTD; ships and aircraft are always non-stop here). */
export function canStopAtIntermediate(v) {
  return v.kind === 'train' || v.kind === 'road';
}

/**
 * Whether the Auto refit checkbox shows on an order card (D15, opt-in): only when the stationAutoRefit setting is on
 * and the order is a plain station stop (not depot, conditional, waypoint, go-via, or no-load).
 */
export function autoRefitShown(state, o, st) {
  return getSetting(state, 'stationAutoRefit') === true && !!st && !isDepotOrder(o) && !isCond(o)
    && !isWaypointRecord(st) && o.load !== 'none' && stopMode(o) !== 'via';
}

/** Current load mode of an order. */
export function loadModeOf(o) {
  return o.load || (o.full ? 'full' : 'normal');
}

/** A captioned control: \"Load [select]\" reads without guessing what an unlabelled select means. */
const field = (caption, ctl) => el('label.order-field', null, el('span.order-cap', { text: caption }), ctl);

/** Depot-only options (service-only, stop in depot, unbunch, refit); one fresh set per card. */
function depotControls(ctx, it) {
  const svc = el('input', { type: 'checkbox', title: 'Service only if needed: skip this depot when the vehicle is not due for service', 'aria-label': 'Service only if needed',
    onchange: (e) => ctx.edit((os) => { if (e.target.checked) os[it.i].serviceOnly = true; else delete os[it.i].serviceOnly; }) });
  const halt = el('input', { type: 'checkbox', title: 'Stop in depot: the vehicle waits in the depot; starting it again continues with the next order', 'aria-label': 'Stop in depot',
    onchange: (e) => ctx.edit((os) => { if (e.target.checked) os[it.i].halt = true; else delete os[it.i].halt; }) });
  const unb = el('input', { type: 'checkbox', title: 'Unbunch: the vehicle waits in the depot so its departures spread evenly over the round trip of the shared vehicles (needs shared orders; one per list; not with full load, conditional, service-if-needed or stop-in-depot)', 'aria-label': 'Unbunch',
    onchange: (e) => ctx.edit((os) => { if (e.target.checked) os[it.i].unbunch = true; else delete os[it.i].unbunch; }) });
  const refit = el('select.input', { title: 'Refit to', 'aria-label': 'Refit to',
    onchange: (e) => ctx.edit((os) => { if (e.target.value) os[it.i].refit = e.target.value; else delete os[it.i].refit; }) });
  const node = el('div.depot-ctl', null,
    el('label.small', { text: ' service only if needed ' }, svc),
    el('label.small', { text: ' stop in depot ' }, halt),
    el('label.small', { text: ' unbunch ' }, unb),
    field('Refit', refit));
  return { node, svc, halt, unb, refit };
}

/** One stop card (station, waypoint or depot order). Refs are kept on the element for the update pass. */
export function createStopCard(ctx, it) {
  const v = ctx.vehicle();
  const badge = el('span.order-idx.mono');
  const next = el('span.order-next', { text: 'Next' });
  next.hidden = true;
  const name = el('span.order-name');
  const summary = el('div.order-sub.muted.small');
  const warn = el('span.order-warn', { title: 'This stop cannot take the cargo this vehicle carries' });
  warn.hidden = true;
  const actions = el('span.row-actions.order-actions', { role: 'group', 'aria-label': 'Order actions' },
    el('button.btn.sm', { type: 'button', text: 'Skip', title: 'Go to this order now', onclick: () => ctx.app.exec(ctx.app.game.skipToOrder(ctx.id, it.i), { quiet: true, sound: 'click' }) }),
    el('button.btn.sm', { type: 'button', text: '▲', title: 'Move up', 'aria-label': 'Move up', onclick: () => ctx.editList((os) => (it.i > 0 ? moveOrderTo(os, it.i, it.i - 1) : os)) }),
    el('button.btn.sm', { type: 'button', text: '▼', title: 'Move down', 'aria-label': 'Move down', onclick: () => ctx.editList((os) => (it.i < os.length - 1 ? moveOrderTo(os, it.i, it.i + 1) : os)) }),
    el('button.btn.sm.danger', { type: 'button', text: '✕', title: 'Delete', 'aria-label': 'Delete order', onclick: () => ctx.editList((os) => deleteOrderAt(os, it.i)) }));
  const head = el('div.order-head', null, badge,
    el('div.order-main', null, el('div.order-title', null, name, next), summary, warn),
    actions);

  const loadSel = el('select.input', { title: 'Load', 'aria-label': 'Load', onchange: (e) => ctx.edit((os) => { os[it.i].load = e.target.value; os[it.i].full = e.target.value === 'full'; if (e.target.value === 'none') delete os[it.i].refitAuto; }) },
    ...LOAD_OPTIONS.map(([val, label]) => el('option', { value: val, text: label })));
  const unloadSel = el('select.input', { title: 'Unload', 'aria-label': 'Unload', onchange: (e) => ctx.edit((os) => { os[it.i].unload = e.target.value; }) },
    ...UNLOAD_OPTIONS.map(([val, label]) => el('option', { value: val, text: label })));
  const stopSel = el('select.input', { title: 'Stop', 'aria-label': 'Stop', onchange: (e) => ctx.app.exec(ctx.app.game.setOrderStop(ctx.id, it.i, e.target.value), { quiet: true, sound: 'click' }) },
    ...STOP_OPTIONS.map(([val, label]) => el('option', { value: val, text: label })));
  const loadField = field('Load', loadSel);
  const unloadField = field('Unload', unloadSel);
  const stopField = field('Stop', stopSel);
  const arBox = el('input', { type: 'checkbox', 'aria-label': 'Auto refit', onchange: (e) => ctx.edit((os) => { if (e.target.checked) os[it.i].refitAuto = true; else delete os[it.i].refitAuto; }) });
  const arLabel = el('label.small.autorefit', { title: 'Auto refit: an empty vehicle refits here to the cargo with the most waiting for its next stop (needs Settings > Refit at station orders)' },
    arBox, el('span', { text: ' auto refit' }));
  const dep = depotControls(ctx, it);

  // Timing and speed (collapsed): wait / travel days, stop location (trains), speed limit (not aircraft), clears
  const waitIn = el('input.input', { type: 'number', min: '0', max: '365', step: '1', 'aria-label': 'Wait days', style: 'width:5em',
    onchange: (e) => ctx.app.exec(ctx.app.game.setOrderTimetable(ctx.id, it.i, { waitDays: Number(e.target.value) || 0 }), { quiet: true, sound: 'click' }) });
  const travelIn = el('input.input', { type: 'number', min: '0', max: '365', step: '1', 'aria-label': 'Travel days', style: 'width:5em',
    onchange: (e) => ctx.app.exec(ctx.app.game.setOrderTimetable(ctx.id, it.i, { travelDays: Number(e.target.value) || 0 }), { quiet: true, sound: 'click' }) });
  const timingKids = [
    field('Wait', el('span.order-inline', null, waitIn, el('span.small', { text: 'd' }))),
    field('Travel', el('span.order-inline', null, travelIn, el('span.small', { text: 'd' }))),
  ];
  const stopAtPreview = el('span.ui-diagram-box', { 'data-order': 'stop-align-svg' });
  stopAtPreview.innerHTML = platformStopAlignSvg('far');
  const stopAtSel = el('select.input', { title: 'Stop location on the platform', 'aria-label': 'Stop location', onchange: (e) => {
    stopAtPreview.innerHTML = platformStopAlignSvg(e.target.value);
    ctx.app.exec(ctx.app.game.modifyOrder(ctx.id, it.i, { stopLocation: e.target.value }), { quiet: true, sound: 'click' });
  } },
    ...STOP_AT_OPTIONS.map(([val, label]) => el('option', { value: val, text: label })));
  const stopAtField = field('Stop location', el('span.ui-platform-strip', null, stopAtSel, stopAtPreview));
  const hasStopAt = v && v.kind === 'train' && !isDepotOrder(it.o);
  if (hasStopAt) timingKids.push(stopAtField);
  let speedIn = null;
  let speedUnitEl = null;
  const clearBtns = [el('button.btn.sm', { type: 'button', text: 'Clear time', title: 'Clear wait and travel times of this order (Ctrl+click: all orders)', onclick: (e) => ctx.clearTimes(e, it.i) })];
  if (!v || v.kind !== 'aircraft') {
    speedIn = el('input.input', { type: 'number', min: '1', step: '1', title: 'Speed limit: max speed while travelling to this order (blank = no limit)', 'aria-label': 'Speed limit', placeholder: 'none', style: 'width:5em',
      onchange: (e) => ctx.setOrderSpeed(it.i, e.target.value) });
    speedUnitEl = el('span.speed-unit', { text: ' ' + speedUnitName() });
    timingKids.push(field('Speed limit', el('span.order-inline', null, speedIn, speedUnitEl)));
    clearBtns.push(el('button.btn.sm', { type: 'button', text: 'Clear speed', title: 'Clear the speed limit of this order (Ctrl+click: all orders)', onclick: (e) => ctx.clearSpeed(e, it.i) }));
  }
  const timingHint = el('span.order-timing-hint.muted.small');
  const timing = el('details.order-timing', null,
    el('summary', null, el('span', { text: 'Timing and speed' }), timingHint),
    el('div.order-timing-body', null, ...timingKids, el('div.btn-row', null, ...clearBtns)));

  const fields = el('div.order-fields', null, dep.node, loadField, unloadField, stopField, arLabel);
  const row = el('div.order-row', null, head, fields, timing);
  row.orderRefs = { kind: 'stop', badge, next, name, summary, warn, dep, loadSel, unloadSel, stopSel, loadField, unloadField, stopField, arLabel, arBox,
    waitIn, travelIn, speedIn, speedUnitEl, stopAtSel, stopAtPreview, stopAtField, timing, timingHint };
  return row;
}

/** Refresh a stop card from its order and the vehicle's current state. */
export function updateStopCard(row, it, ctx) {
  const v = ctx.vehicle();
  const r = row.orderRefs;
  if (!v || !r) return;
  const app = ctx.app;
  const o = it.o;
  const st = app.findStation(o.stationId);
  const isDepot = isDepotOrder(o);
  const nearest = isNearestDepotOrder(o);
  const dep = isDepot && !nearest ? app.game.state.depots.find((d) => d.id === o.depotId) : null;
  const canStop = canStopAtIntermediate(v);
  const current = it.i === v.orderIndex;
  setText(r.badge, String(it.i + 1));
  row.classList.toggle('current', current);
  r.next.hidden = !current;
  if (isDepot) {
    setText(r.name, nearest ? 'Nearest depot' : dep ? depotDisplayName(dep) : `Depot #${o.depotId} (removed)`);
    setText(r.summary, `Depot${orderFlagText(o)}`);
  } else {
    setText(r.name, st ? (isWaypointRecord(st) ? waypointDisplayName(st) : st.name) : `Station #${o.stationId} (removed)`);
    const parts = [`Load: ${LOAD_SHORT[loadModeOf(o)] ?? loadModeOf(o)}`, `Unload: ${UNLOAD_SHORT[unloadMode(o)] ?? unloadMode(o)}`];
    if (canStop) parts.push(STOP_SHORT[stopMode(o)] ?? stopMode(o));
    setText(r.summary, parts.join(' · '));
  }
  const warn = st && !isDepot && stopMode(o) !== 'via' ? orderCargoWarning(app.game.state, v, st) : '';
  setText(r.warn, warn ? '⚠ ' + warn : '');
  r.warn.hidden = !warn;

  r.loadField.hidden = isDepot;
  r.unloadField.hidden = isDepot;
  r.stopField.hidden = isDepot || !canStop;
  r.stopSel.value = stopMode(o);
  r.arLabel.hidden = !autoRefitShown(app.game.state, o, st);
  r.timing.hidden = isDepot;
  r.dep.node.hidden = !isDepot;
  r.arBox.checked = o.refitAuto === true;

  if (isDepot) {
    const d = r.dep;
    d.svc.checked = !!o.serviceOnly;
    d.halt.checked = !!o.halt;
    d.unb.checked = !!o.unbunch;
    const why = unbunchBlockReason(v.orders, it.i);
    d.unb.disabled = !!why && !o.unbunch;
    d.unb.dataset.base ??= d.unb.title;
    d.unb.title = why && !o.unbunch ? `Unbunch refused: ${why}` : d.unb.dataset.base;
    const opts = refitCargos(v, app.game.state) || [];
    const sig = opts.join(',');
    if (d.refit.dataset.sig !== sig) {
      d.refit.dataset.sig = sig;
      d.refit.replaceChildren(el('option', { value: '', text: 'No refit' }), ...opts.map((c) => el('option', { value: c, text: cargoName(c) })));
    }
    d.refit.value = o.refit || '';
    return;
  }

  if (r.loadSel.value !== loadModeOf(o)) r.loadSel.value = loadModeOf(o);
  if (r.unloadSel.value !== unloadMode(o)) r.unloadSel.value = unloadMode(o);
  const estOn = timetableEstimatesOn(app.game.state);
  r.waitIn.title = `Wait days: minimum days to wait at this stop (blank = auto${estOn && o.estWaitDays > 0 ? `, estimated ~${o.estWaitDays} d` : ''})`;
  r.waitIn.placeholder = estOn && o.estWaitDays > 0 ? `~${o.estWaitDays}` : 'auto';
  r.travelIn.title = `Travel days: scheduled days from the previous stop (blank = auto${estOn && o.estTravelDays > 0 ? `, estimated ~${o.estTravelDays} d` : ''})`;
  r.travelIn.placeholder = estOn && o.estTravelDays > 0 ? `~${o.estTravelDays}` : 'auto';
  if (document.activeElement !== r.waitIn) r.waitIn.value = o.waitDays ? String(o.waitDays) : '';
  if (document.activeElement !== r.travelIn) r.travelIn.value = o.travelDays ? String(o.travelDays) : '';
  if (r.stopAtSel) {
    const loc = o.stopLocation || o.stopAt || 'far';
    r.stopAtSel.value = loc;
    if (r.stopAtPreview && r.stopAtPreview.dataset.loc !== loc) {
      r.stopAtPreview.dataset.loc = loc;
      r.stopAtPreview.innerHTML = platformStopAlignSvg(loc);
    }
  }
  if (r.speedIn) {
    const want = o.maxSpeed > 0 ? String(Math.round(o.maxSpeed * speedFactor())) : '';
    if (document.activeElement !== r.speedIn && r.speedIn.value !== want) r.speedIn.value = want;
    if (r.speedUnitEl) setText(r.speedUnitEl, ' ' + speedUnitName());
  }
  const bits = [];
  if (o.waitDays) bits.push(`wait ${o.waitDays} d`);
  if (o.travelDays) bits.push(`travel ${o.travelDays} d`);
  if (o.maxSpeed > 0) bits.push(`max ${Math.round(o.maxSpeed * speedFactor())} ${speedUnitName()}`);
  setText(r.timingHint, bits.length ? ` · ${bits.join(' · ')}` : '');
}

/** One conditional card (OpenTTD "Jump to order N if ..."): variable, comparator, value (number or true/false), target. */
export function createCondCard(ctx, it) {
  const badge = el('span.order-idx.mono');
  const next = el('span.order-next', { text: 'Next' });
  next.hidden = true;
  const name = el('span.order-name');
  const actions = el('span.row-actions.order-actions', { role: 'group', 'aria-label': 'Order actions' },
    el('button.btn.sm', { type: 'button', text: '▲', title: 'Move up', 'aria-label': 'Move up', onclick: () => ctx.editList((os) => { const j = it.i - 1; return j >= 0 ? moveOrderTo(os, it.i, j) : os; }) }),
    el('button.btn.sm', { type: 'button', text: '▼', title: 'Move down', 'aria-label': 'Move down', onclick: () => ctx.editList((os) => { const j = it.i + 1; return j < os.length ? moveOrderTo(os, it.i, j) : os; }) }),
    el('button.btn.sm.danger', { type: 'button', text: '✕', title: 'Delete', 'aria-label': 'Delete order', onclick: () => ctx.editList((os) => deleteOrderAt(os, it.i)) }));
  const head = el('div.order-head.cond-head', null, badge, el('div.order-main', null, el('div.order-title', null, name, next)), actions);
  const varSel = el('select.input', { title: 'Condition variable', 'aria-label': 'Condition variable', onchange: (e) => ctx.condEdit(it.i, (c) => { c.v = e.target.value; if (c.v === 'service' || c.v === 'always' || c.v === 'drivingBackwards') { c.cmp = '=='; c.val = c.v === 'always' ? 1 : 1; } else if (c.cmp === undefined) c.cmp = '<'; }) },
    ...COND_VARS.map((x) => el('option', { value: x, text: COND_VAR_LABEL[x], title: COND_VAR_HELP[x] })));
  const cmpSel = el('select.input', { title: 'Comparator', 'aria-label': 'Comparator', onchange: (e) => ctx.condEdit(it.i, (c) => { c.cmp = e.target.value; }) },
    ...COND_CMPS.map((x) => el('option', { value: x, text: x })));
  const valIn = el('input.input', { type: 'number', min: '-100000', max: '100000', step: '1', title: 'Value', 'aria-label': 'Condition value', style: 'width:5em',
    onchange: (e) => ctx.condEdit(it.i, (c) => { const n = Math.round(Number(e.target.value) || 0); c.val = c.v === 'lifetime' ? Math.max(-100000, Math.min(100000, n)) : Math.max(0, n); }) });
  const truthSel = el('select.input', { title: 'Condition truth', 'aria-label': 'Condition truth', onchange: (e) => ctx.condEdit(it.i, (c) => { c.val = Number(e.target.value); }) },
    el('option', { value: '1', text: 'is true' }), el('option', { value: '0', text: 'is false' }));
  const toSel = el('select.input', { title: 'Jump to order', 'aria-label': 'Jump to order', onchange: (e) => ctx.condEdit(it.i, (c) => { c.to = Number(e.target.value); }) });
  const fields = el('div.order-fields', null,
    field('If', varSel), cmpSel, valIn, truthSel, field('Jump to', toSel));
  const row = el('div.order-row.cond', null, head, fields);
  row.orderRefs = { kind: 'cond', badge, next, name, varSel, cmpSel, valIn, truthSel, toSel };
  return row;
}

/** Refresh a conditional card from its order (target options and the \"waits\" note follow the vehicle). */
export function updateCondCard(row, it, ctx) {
  const v = ctx.vehicle();
  const r = row.orderRefs;
  if (!v || !r) return;
  const c = it.o.cond;
  const boolVar = c.v === 'service' || c.v === 'always' || c.v === 'drivingBackwards';
  setText(r.badge, String(it.i + 1));
  const current = it.i === v.orderIndex;
  row.classList.toggle('current', current);
  r.next.hidden = !current;
  r.varSel.value = c.v;
  r.cmpSel.value = boolVar ? '==' : c.cmp;
  r.cmpSel.hidden = boolVar;
  r.valIn.hidden = boolVar;
  r.truthSel.hidden = !boolVar;
  if (document.activeElement !== r.valIn) r.valIn.value = String(c.val);
  r.truthSel.value = String(c.val ? 1 : 0);
  const n = v.orders.length;
  const sig = String(n);
  if (r.toSel.dataset.sig !== sig) {
    r.toSel.dataset.sig = sig;
    r.toSel.replaceChildren(...Array.from({ length: n }, (_, k) => el('option', { value: String(k), text: `order ${k + 1}` })));
  }
  r.toSel.value = String(c.to);
  // G7 (read-only): a timetabled conditional wait shows only while the conditional lateness setting is on
  const hold = timetableLatenessConditionalOn(ctx.app.game.state) && it.o.waitDays > 0 ? ` (waits ${it.o.waitDays} day${it.o.waitDays === 1 ? '' : 's'})` : '';
  setText(r.name, condText(c) + hold);
}
