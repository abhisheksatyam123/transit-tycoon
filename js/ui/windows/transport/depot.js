/**
 * Depot window: vehicles inside, start/sell them, buy a new vehicle.
 */
import { el, setText } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { cargoName, cargoColor } from '../../core/cargo.js';
import { MODEL_BY_ID } from '../../../config/transport/vehicles.js';
import { wagonList } from '../../../simulation/transport/vehicles/consist.js';
import { listOrEmpty } from '../common.js';
import { sortVehicles, VEHICLE_SORTS } from './vehicleList.js';
import { openRename } from '../../core/rename.js';
import { openConfirm } from '../../core/modal.js';
import { depotDisplayName } from '../../../simulation/core/cmdRename.js';
import { isAutoreplaceEligible } from '../../../simulation/transport/vehicles/autorenew.js';
import { refitCargos } from '../../../simulation/transport/vehicles/refit.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { enginePositionUiOn, enginePositionRange } from './enginePosition.js';
import { localCompany, isLocalOwner } from '../../core/localCompany.js';

/**
 * Consist editor strip (T19): one block per engine/wagon and +/- wagon buttons. Only for trains in a depot.
 * Rules (simulation/transport/vehicles/cmdVehicle.js addWagons/removeWagons): empty train, max maxTrainWagons setting (default MAX_WAGONS), min 0 wagons.
 */
function consistStrip(app, id) {
  const blocks = el('span.consist-blocks');
  const pick = el('select.sm', { title: 'Wagon model to add', 'aria-label': 'Wagon model' });
  const add = el('button.btn.sm', { type: 'button', text: '+ wagon', onclick: () => {
    const modelId = pick.value;
    const r = modelId ? app.game.addWagonModel(id, modelId) : app.game.addWagons(id, 1);
    app.exec(r, { sound: 'click' });
  } });
  const del = el('button.btn.sm.danger', { type: 'button', text: '− wagon', onclick: () => app.exec(app.game.removeWagons(id, 1), { sound: 'click' }) });
  const note = el('span.muted.small');
  const row = el('div.consist-row', null, blocks, pick, add, del, note);
  // multiEngineConsists (opt-in): attach/detach an extra singlehead engine in the lead block.
  if (getSetting(app.game.state, 'multiEngineConsists') === true) {
    const epick = el('select.sm', { title: 'Engine model to add', 'aria-label': 'Engine model' });
    const eadd = el('button.btn.sm', { type: 'button', text: '+ engine', onclick: () => {
      const modelId = epick.value;
      if (!modelId) return;
      const posEl = row._pos;
      if (!posEl) { app.exec(app.game.addEngine(id, modelId), { sound: 'click' }); return; }
      const position = enginePositionRange(Number(posEl.max) || 0, posEl.value).value; // max = extra count (set in updateConsistStrip)
      app.exec(app.game.addEngine(id, modelId, { position }), { sound: 'click' });
    } });
    const edel = el('button.btn.sm.danger', { type: 'button', text: '− engine', onclick: () => app.exec(app.game.removeEngine(id, null), { sound: 'click' }) });
    row.append(epick, eadd, edel);
    // D17 (opt-in, both multiheadInterleave and multiEngineConsists on): insertion position inside the engine block.
    if (enginePositionUiOn(app.game.state)) {
      const pos = el('input.sm', { type: 'number', min: '0', step: '1', title: 'Engine position in the engine block (0 = next to the lead engine; default = end)', 'aria-label': 'Engine position' });
      pos.value = '';
      row.append(pos);
      row._pos = pos;
    }
  }
  row._pick = pick;
  return row;
}

/** Wagon models that can be bought in the current year (the picker's options). */
function wagonOptions(app) {
  return app.game.listModels('wagon').filter((m) => m.kind === 'wagon');
}

/**
 * Cache key for a consist strip: rebuild only when a displayed input changes (vehicle id/model,
 * extra engines, wagon model/cargo order, cargo/capacity, mixed-consist flag, game date, pickers,
 * and the vehicle state and load, which gate the sell / remove-engine dry runs).
 * @param {any} v
 * @param {any} date game date (year/month/day)
 * @returns {string}
 */
export function consistSignature(v, date) {
  const wagons = wagonList(v).map((w) => `${w.modelId}:${w.cargoId}`).join(',');
  const d = date ? `${date.year}-${date.month}-${date.day}` : '';
  const load = v.load ? v.load.amount || 0 : 0;
  return [v.id, v.modelId, (v.engines || []).join(','), v.wagons || 0, v.capacity || 0,
    v.cargoId ?? '', wagons, v.consist ? 1 : 0, v.state ?? '', load, d].join('|');
}

/**
 * Refresh a consist strip: per-wagon blocks (with move / sell), button labels (price / refund), disabled reasons.
 * Rebuilds only when consistSignature changes, so dry-run buy/refund prices are computed for changed inputs only
 * (the 250 ms window refresh no longer destroys wagon buttons under the pointer).
 * @returns {boolean} true when the strip was rebuilt
 */
export function updateConsistStrip(strip, app, v) {
  const [blocks, pick, add, del, note, epick, eadd, edel] = strip.children;
  const g = app.game;
  const sig = `${consistSignature(v, g.state && g.state.date)}|${pick.value}|${epick ? epick.value : ''}`;
  if (strip.dataset.consistSig === sig) {
    // Prices are unchanged; only the cash-dependent enabled flags can go stale between rebuilds.
    const dry = strip._dry;
    if (dry) {
      const co = localCompany(app);
      const money = co ? co.money : Infinity;
      add.disabled = !dry.a.ok || money < (dry.a.cost || 0);
      if (eadd && dry.ea) eadd.disabled = !dry.ea.ok || money < (dry.ea.cost || 0);
    }
    return false;
  }
  strip.dataset.consistSig = sig;
  const wagons = wagonOptions(app);
  // picker: keep the current options (wagon models) and the last choice
  if (!pick.options.length || pick.dataset.n !== String(wagons.length)) {
    pick.textContent = '';
    for (const m of wagons) pick.appendChild(el('option', { value: m.id, text: `${m.name} (${money(m.cost)})` }));
    pick.dataset.n = String(wagons.length);
  }
  blocks.textContent = '';
  blocks.appendChild(el('span.consist-block.engine', { text: 'E', title: 'Lead engine' }));
  const extras = v.engines && v.engines.length ? v.engines : [];
  extras.forEach((modelId, i) => {
    const em = MODEL_BY_ID[modelId];
    blocks.appendChild(el('span.consist-block.engine', { text: 'E', title: `Extra engine ${i + 1}: ${em ? em.name : modelId}` }));
  });
  const list = wagonList(v);
  list.forEach((w, i) => {
    const m = MODEL_BY_ID[w.modelId];
    const title = `${m ? m.name : w.modelId} (${cargoName(w.cargoId)})`;
    const b = el('span.consist-block.wagon', { text: 'W', title });
    b.dataset.index = String(i);
    b.style.background = cargoColor(w.cargoId);
    const toLeft = el('button.btn.sm.wagon-move', { type: 'button', text: '◀', title: 'Move car earlier (towards engine)', onclick: () => app.exec(g.reorderWagon(v.id, i, i - 1), { sound: 'click' }) });
    const toRight = el('button.btn.sm.wagon-move', { type: 'button', text: '▶', title: 'Move car later (away from engine)', onclick: () => app.exec(g.reorderWagon(v.id, i, i + 1), { sound: 'click' }) });
    const sell = el('button.btn.sm.danger.wagon-sell', { type: 'button', text: '×', title: `Sell this ${title}`, onclick: () => app.exec(g.sellWagon(v.id, i), { sound: 'click' }) });
    blocks.appendChild(el('span.wagon-cell', null, toLeft, b, toRight, sell));
  });
  const a = g.addWagonModel(v.id, pick.value || 'wag_hopper', { dryRun: true });
  const r = g.removeWagons(v.id, 1, { dryRun: true });
  add.textContent = a.ok ? `+ wagon (${money(a.cost)})` : '+ wagon';
  add.disabled = !a.ok;
  add.title = a.ok ? 'Buy one more wagon of the chosen model at the end of this train' : a.error;
  del.textContent = r.ok ? `− last wagon (refund ${money(r.cost)})` : '− wagon';
  del.disabled = !r.ok;
  del.title = r.ok ? 'Sell the last wagon of this train' : r.error;
  // dry-run results for the engine buttons; hoisted so the cache below sees them after the block
  let ea = null;
  let er = null;
  if (epick && eadd && edel) {
    const engines = g.listModels('engine');
    if (!epick.options.length || epick.dataset.n !== String(engines.length)) {
      epick.textContent = '';
      for (const m of engines) epick.appendChild(el('option', { value: m.id, text: `${m.name} (${money(m.cost)})` }));
      epick.dataset.n = String(engines.length);
    }
    ea = epick.value ? g.addEngine(v.id, epick.value, { dryRun: true }) : { ok: false, error: 'Pick an engine' };
    er = g.removeEngine(v.id, null, { dryRun: true });
    eadd.textContent = ea.ok ? `+ engine (${money(ea.cost)})` : '+ engine';
    eadd.disabled = !ea.ok;
    eadd.title = ea.ok ? 'Attach this engine behind the lead engine' : ea.error;
    edel.textContent = er.ok ? `− last engine (refund ${money(er.cost)})` : '− engine';
    edel.disabled = !er.ok;
    edel.title = er.ok ? 'Detach the last extra engine' : er.error;
  }
  if (strip._pos) {
    // D17: keep the Position input's range in step with the current extra-engine count (0..extra, default = append)
    const pos = strip._pos;
    const pr = enginePositionRange(extras.length, pos.value);
    pos.max = String(pr.max);
    // a blank field keeps meaning "append"; a typed value is only clamped when it falls outside 0..extra
    if (pos.value !== '' && pos.value !== String(pr.value)) pos.value = String(pr.value);
  }
  strip._dry = { a, r, ea: epick && eadd ? ea : null, er: epick && edel ? er : null };
  const mixed = !!v.consist;
  setText(note, `${(v.wagons || 0)} wagon(s) · ${v.capacity || 0} capacity${extras.length ? ` · ${extras.length + 1} engines` : ''}${mixed ? ' · mixed consist' : ''}`);
  return true;
}

/**
 * Sell every vehicle stopped in depot `id` through the existing per-vehicle sell command (refunds identical
 * to the row Sell button). Vehicles that cannot be sold are skipped and counted.
 * @param {{sellVehicle:(id:number)=>{ok:boolean,cost?:number,error?:string}}} game
 * @param {Array<{id:number}>} vehicles vehicles inside the depot
 * @returns {{sold:number, refund:number, failed:number}}
 */
export function sellAllDepotVehicles(game, vehicles) {
  let sold = 0, refund = 0, failed = 0;
  for (const v of vehicles) {
    const r = game.sellVehicle(v.id);
    if (r && r.ok) { sold++; refund += -(r.cost || 0); } else failed++;
  }
  return { sold, refund, failed };
}

/** Confirm before selling every vehicle in a depot (shared modal: Cancel is focused, Escape cancels). */
function confirmSellAll(question, onYes) {
  openConfirm({ question, yesText: 'Sell all', onYes });
}

/**
 * @param {import('../../core/app.js').App} app
 * @param {number} id depot id
 */
export function openDepot(app, id) {
  // Rival-owned depots (ownerId) are not the player's: refuse to open the depot window.
  const depot = app.findDepot(id);
  if (!depot || !isLocalOwner(app, depot)) return null;
  /** Window-instance vehicle sort (OpenTTD depot_gui.cpp uses the vehicle list sorter); not saved. */
  const state = { sort: 'name', dir: 1 };
  return app.wm.open('depot:' + id, {
    title: 'Depot',
    width: 390,
    build(body, win) {
      const info = el('div.muted');
      const list = el('div.list.scroll');
      const sortSel = el('select.input', { style: { width: 'auto' }, 'aria-label': 'Sort depot vehicles', title: 'Sort vehicles' },
        VEHICLE_SORTS.map(([k, l]) => el('option', { value: k, text: l })));
      sortSel.value = state.sort;
      const dirBtn = el('button.btn.sm', { type: 'button', title: 'Toggle ascending / descending' });
      const paintDir = () => { dirBtn.textContent = state.dir < 0 ? 'Descending ▼' : 'Ascending ▲'; };
      paintDir();
      sortSel.onchange = () => { state.sort = sortSel.value; state.dir = 1; paintDir(); refresh(); };
      dirBtn.onclick = () => { state.dir = -state.dir; paintDir(); refresh(); };
      const sortBar = el('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '6px' } },
        el('span.muted', { text: 'Sort' }), sortSel, dirBtn);
      const buy = el('button.btn.primary', { type: 'button', text: 'Buy vehicle…', onclick: () => app.open('buyVehicle', id) });
      const rename = el('button.btn', { type: 'button', text: 'Rename…', onclick: () => openRename(app, 'depot', id) });
      const center = el('button.btn', { type: 'button', text: 'Center view', onclick: () => { const d = app.findDepot(id); if (d) app.centerOn(d.x, d.y); } });
      const startAll = el('button.btn', { type: 'button', text: 'Start all', title: 'Start every vehicle inside this depot', onclick: () => {
        const ids = app.game.state.vehicles.filter((v) => v.depotId === id && v.state === 'depot').map((v) => v.id);
        app.exec(app.game.massStartStop(ids, true), { sound: 'horn' });
      } });
      const stopAll = el('button.btn', { type: 'button', text: 'Stop all', title: 'Stop every vehicle that belongs to this depot and is out on the road', onclick: () => {
        const ids = app.game.state.vehicles.filter((v) => v.depotId === id && v.state !== 'depot').map((v) => v.id);
        app.exec(app.game.massStartStop(ids, false), { sound: 'click' });
      } });
      const sellAll = el('button.btn.danger', { type: 'button', text: 'Sell all', title: 'Sell every vehicle stopped inside this depot (refund = current value)', onclick: () => {
        const inside = app.game.state.vehicles.filter((v) => v.depotId === id && v.state === 'depot');
        if (!inside.length) return;
        confirmSellAll(`Sell all ${inside.length} vehicle(s) in this depot? Each is refunded its current value.`, () => {
          const res = sellAllDepotVehicles(app.game, inside);
          app.toast(`Sold ${res.sold} vehicle(s) for ${money(res.refund)}${res.failed ? ` · ${res.failed} could not be sold` : ''}`, res.failed ? 'error' : 'good');
        });
      } });
      const massReplace = el('button.btn', { type: 'button', text: 'Mass autoreplace', title: 'Replace every eligible vehicle inside this depot (autoreplace rule for its model, or autorenew past max age; others are skipped)', onclick: () => {
        const r = app.game.massAutoreplace(id);
        app.exec(r, { sound: 'click' });
        if (r.ok) app.toast(`Mass autoreplace: replaced ${r.replaced} vehicle(s) for ${money(r.cost)}${r.skipped ? ` · ${r.skipped} skipped` : ''}`, r.replaced ? 'good' : 'info');
      } });
      body.append(info, sortBar, list, el('div.btn-row', null, buy, rename, center, startAll, stopAll, sellAll, massReplace));
      const refresh = () => {
        const d = app.findDepot(id);
        if (!d) { win.close(); return; }
        win.setTitle(d.name || (d.kind === 'rail' ? 'Train Depot' : d.kind === 'air' ? 'Hangar' : d.kind === 'ship' ? 'Ship Depot' : 'Road Vehicle Depot'));
        const inside = app.game.state.vehicles.filter((v) => v.depotId === id && v.state === 'depot');
        setText(info, `${inside.length} vehicle(s) inside · ${d.name ? (d.kind === 'rail' ? 'Train depot' : d.kind === 'air' ? 'Hangar' : d.kind === 'ship' ? 'Ship depot' : 'Road vehicle depot') : depotDisplayName(d)} · (${d.x}, ${d.y})`);
        sellAll.disabled = !inside.length;
        { const n = inside.filter((v) => isAutoreplaceEligible(app.game.state, v)).length; massReplace.disabled = !n; massReplace.title = n ? `Replace ${n} eligible vehicle(s) inside this depot` : 'No eligible vehicles inside this depot (need an autoreplace rule for their model, or autorenew past max age)'; }
        sellAll.title = inside.length ? 'Sell every vehicle stopped inside this depot (refund = current value)' : 'No vehicles inside this depot';
        listOrEmpty(list, sortVehicles(inside, state), (v) => v.id,
          (v) => {
            const refitSel = /** @type {HTMLSelectElement} */ (el('select.sm', {
              'aria-label': 'Refit cargo',
              title: 'Refit cargo',
              onchange: (e) => {
                const target = /** @type {HTMLSelectElement} */ (e.target);
                if (!target.value) return;
                app.exec(app.game.refitVehicle(v.id, target.value), { sound: 'click' });
              },
            }));
            refitSel.hidden = true;
            const row = el('div.consist-wrap', null,
              el('div.list-row.split', null,
                el('button.link', { type: 'button', onclick: () => app.open('vehicle', v.id) }),
                el('span.row-actions', null,
                  el('button.btn.sm', { type: 'button', text: 'Orders', onclick: () => app.open('orders', v.id) }),
                  el('button.btn.sm', { type: 'button', text: 'Clone', title: 'Clone vehicle (Shift+Click to share orders)', onclick: (e) => app.exec(app.game.cloneVehicle(v.id, { shareOrders: !!(e && e.shiftKey) }), { sound: 'horn' }) }),
                  refitSel,
                  el('button.btn.sm', { type: 'button', text: 'Start', onclick: () => app.exec(app.game.startVehicle(v.id), { sound: 'horn' }) }),
                  el('button.btn.sm.danger', { type: 'button', text: 'Sell', onclick: () => app.exec(app.game.sellVehicle(v.id, { backupOrders: true }), { sound: 'click' }) }))),
              v.kind === 'train' ? consistStrip(app, v.id) : null);
            row._refitSel = refitSel;
            return row;
          },
          (row, v) => {
            setText(row.firstChild.firstChild, `${v.name} · ${cargoName(v.cargoId)} · ${money(v.value || 0)}`);
            const refitSel = row._refitSel;
            if (refitSel) {
              const cargos = refitCargos(v, app.game.state) || [];
              const showRefit = cargos.length >= 2 && !v.consist;
              refitSel.hidden = !showRefit;
              if (showRefit) {
                const sig = cargos.join(',');
                if (refitSel.dataset.cargosSig !== sig) {
                  refitSel.dataset.cargosSig = sig;
                  refitSel.textContent = '';
                  for (const c of cargos) refitSel.appendChild(el('option', { value: c, text: cargoName(c) }));
                }
                if (v.cargoId && cargos.includes(v.cargoId) && refitSel.value !== v.cargoId) {
                  refitSel.value = v.cargoId;
                }
                const hasLoad = (v.load ? v.load.amount || 0 : 0) > 0;
                const partial = getSetting(app.game.state, 'partialRefit') === true;
                refitSel.disabled = hasLoad && !partial;
                refitSel.title = refitSel.disabled ? 'Unload cargo before refitting' : 'Refit cargo';
              }
            }
            if (v.kind === 'train') updateConsistStrip(row.lastChild, app, v);
          },
          'Empty — buy a vehicle');
      };
      refresh();
      return refresh;
    },
  });
}
