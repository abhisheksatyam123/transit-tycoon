/**
 * Buy Vehicle window. Rail depot: engine + wagon model + wagon count + cargo.
 * Road depot: bus/truck model + cargo. Calls game.buyVehicle(depotId, {...}).
 * Cargo filter + sort (buyFilter.js, OpenTTD build_vehicle_gui.cpp): the filter narrows the carrier
 * models (wagons / road / air / ship) to those that can carry the chosen cargo; the sort reorders
 * every model list (name, cost, speed, capacity, running cost, intro date; asc/desc). With filter All
 * and sort Default the lists are exactly the old ones, so the smart default selection is unchanged.
 */
import { el, setText, clear } from '../../core/dom.js';
import { longestPlatform, maxTrainLengthTiles } from '../../../simulation/transport/rail/platformLength.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { isTransportUnlocked, isVehicleUnlocked, isTechDrivenAges, isProgressionGated, getProgressionRequirement } from '../../../simulation/progression/techTree.js';
import { money, num, kmhText } from '../../core/format.js';
import { cargoName } from '../../core/cargo.js';
import { chooseBuyDefaults } from '../../prefs/buyDefaults.js';
import { effectiveCargos } from '../../../simulation/transport/vehicles/refit.js';
import { isEngineHidden } from '../../../simulation/transport/vehicles/cmdEngineVisibility.js';
import { engineDisplayName } from '../../../simulation/core/cmdRename.js';
import { modelTractiveKn } from '../../../simulation/transport/vehicles/vehicleSpec.js';
import { openRename } from '../../core/rename.js';
import { BUY_SORTERS, BUY_FILTER_ALL, loadBuySort, saveBuySort, sortModels, cargoFilterOptions, filterModelsByCargo, defaultWagonCount } from './buyFilter.js';
import { vehicleIllustrationSvg, cargoIconSvg } from '../../core/illustrations.js';
import { localCompany, localCompanyId, isLocalOwner } from '../../core/localCompany.js';
import { airportTypeId, vehicleFitsAirport } from '../../../simulation/transport/air/airportTypes.js';

/**
 * Fill a <select> of models (keeps the current value when that model is still listed).
 * @param {HTMLSelectElement} s
 * @param {any[]} models already filtered and sorted
 */
function techLockInfo(state, model, companyId = null) {
  if (!model) return null;
  if (!isProgressionGated(state)) return null;
  const techAges = isTechDrivenAges(state);
  const unlocked = techAges
    ? isVehicleUnlocked(state, model, getSetting(state, 'neverExpireVehicles'), companyId)
    : isTransportUnlocked(state, model, companyId);
  if (unlocked) return null;
  const req = getProgressionRequirement(state, model);
  return req ? { id: req.id, name: req.name || req.id } : { id: 'required', name: 'Required technology' };
}

/** Track type id of a rail depot tile (0 = plain rail, 2 = monorail, 3 = maglev). */
function depotTrack(state, depot) {
  if (!state?.map?.tiles || !depot) return 0;
  const tile = state.map.tiles[depot.y * state.map.width + depot.x];
  return tile ? (tile.trk | 0) : 0;
}

const MODEL_GROUP_ORDER = [
  'Autonomous Fleet',
  'eVTOL & Drones',
  'Buses',
  'Trucks',
  'Trams',
  'Helicopters',
  'Fixed-Wing',
];

function modelGroupLabel(m) {
  if (!m) return null;
  if (m.kind === 'aircraft') {
    if (m.autonomous || m.shape === 'evtol' || m.shape === 'drone') return 'eVTOL & Drones';
    return m.helicopter ? 'Helicopters' : 'Fixed-Wing';
  }
  if (m.autonomous) return 'Autonomous Fleet';
  if (m.kind === 'bus') return 'Buses';
  if (m.kind === 'truck') return 'Trucks';
  if (m.kind === 'tram') return 'Trams';
  return null;
}

function fillModels(s, models, state, companyId = null) {
  const prev = s.value;
  clear(s);
  const ungrouped = [];
  /** @type {Map<string, any[]>} */
  const grouped = new Map();
  const locked = [];
  for (const m of models) {
    const lock = techLockInfo(state, m, companyId);
    if (lock) {
      locked.push({ m, lock });
      continue;
    }
    const grpLabel = modelGroupLabel(m);
    if (grpLabel) {
      let list = grouped.get(grpLabel);
      if (!list) {
        list = [];
        grouped.set(grpLabel, list);
      }
      list.push(m);
    } else {
      ungrouped.push(m);
    }
  }
  const makeOpt = (m, lock = null) => el('option', {
    value: m.id,
    text: `${engineDisplayName(state, m)}${m.traction === 'electric' ? ' (electric)' : ''}${m.hidden ? ' [hidden]' : ''}${lock ? ` [Locked: ${lock.name}]` : ''} — ${money(m.cost)}`,
  });
  for (const m of ungrouped) s.appendChild(makeOpt(m));
  for (const label of MODEL_GROUP_ORDER) {
    const list = grouped.get(label);
    if (!list || !list.length) continue;
    const grp = el('optgroup', { label });
    for (const m of list) grp.appendChild(makeOpt(m));
    s.appendChild(grp);
  }
  if (locked.length > 0) {
    const grp = el('optgroup', { label: 'Locked (Future Tech)' });
    for (const { m, lock } of locked) grp.appendChild(makeOpt(m, lock));
    s.appendChild(grp);
  }
  if (models.some((m) => m.id === prev)) s.value = prev;
}

/**
 * Fill a cargo select from a model's cargos (the window passes the effective list, which includes the
 * supply-only cargos while physicalResources is on).
 * @param {HTMLSelectElement} sel
 * @param {any} model
 * @param {string[]} [cargos]
 */
function fillCargo(sel, model, cargos = (model && model.cargos) || []) {
  const prev = sel.value;
  clear(sel);
  for (const c of cargos) sel.appendChild(el('option', { value: c, text: cargoName(c) }));
  if (cargos.includes(prev)) sel.value = prev;
  sel.disabled = cargos.length <= 1;
}

/**
 * Labeled form row.
 * @param {string} label
 * @param {HTMLElement} input
 * @returns {HTMLElement}
 */
function field(label, input) {
  return el('label.field', null, el('span.field-label', { text: label }), input);
}

/**
 * Model stats line.
 * @param {any} m
 * @returns {string}
 */
function stats(m, state = null) {
  if (!m) return '';
  const parts = [];
  if (m.speed) parts.push(kmhText(m.speed));
  if (m.capacity) parts.push(`cap ${num(m.capacity)}`);
  if (m.parts) parts.push(`${m.parts.length} parts`);
  if (m.power) parts.push(`${num(m.power)} hp`);
  const te = modelTractiveKn(m);
  if (te != null) parts.push(`${te} kN`);
  parts.push(`run ${money(m.running)}/yr`);
  if (m.reliability) parts.push(`rel ${Math.round(m.reliability * 100)}%`);
  if (state && isTechDrivenAges(state)) {
    const req = getProgressionRequirement(state, m);
    parts.push(req ? `Tech: ${req.name || req.id}` : 'Age I (Starter)');
  } else {
    parts.push(`since ${m.introYear}`);
  }
  return parts.join(' · ');
}

/**
 * @param {import('../../core/app.js').App} app
 * @param {number} depotId
 */
/** platformLength setting: warning when a train of `vehicles` engine+wagon slots exceeds the longest rail platform. */
function platformNote(state, vehicles) {
  if (!getSetting(state, 'platformLength')) return '';
  const plat = longestPlatform(state);
  return plat && (vehicles * 0.5) > plat + 1e-9 ? 'Train longer than platform' : '';
}

export function openBuyVehicle(app, depotId) {
  const depot = app.findDepot(depotId);
  if (!depot || !isLocalOwner(app, depot)) return null;
  const rail = depot.kind === 'rail';
  const air = depot.kind === 'air';
  const ship = depot.kind === 'ship';
  return app.wm.open('buy:' + depotId, {
    title: rail ? 'Buy Train' : air ? 'Buy Aircraft' : ship ? 'Buy Ship' : 'Buy Road Vehicle',
    width: 360,
    build(body, win) {
      const g = app.game;
      const byId = {};
      const dtrk = rail ? depotTrack(g.state, depot) : 0;
      const airType = air ? airportTypeId(depot) : null;
      const engines = rail ? g.listModels('engine').filter((m) => (m.railType | 0) === dtrk) : [];
      const wagons = rail ? g.listModels('wagon').filter((m) => (m.railType | 0) === dtrk) : [];
      const roadModels = rail
        ? []
        : air
          ? g.listModels('aircraft').filter((m) => vehicleFitsAirport(m, airType))
          : ship
            ? g.listModels('ship')
            : g.listModels('road');
      for (const m of [...engines, ...wagons, ...roadModels]) byId[m.id] = m;
      // the filter applies to the carrier models (wagons, or the road/air/ship model); engines pull any wagon
      const carriers = rail ? wagons : roadModels;
      // Supply-only cargos (BAUX, ALUM, ...) are carriable by class while physicalResources is on; off, this
      // returns each model's static list and the window is exactly as before.
      const cargosOf = (m) => effectiveCargos((m && m.cargos) || [], g.state);
      let sort = loadBuySort();
      let filter = BUY_FILTER_ALL;
      const sortList = (list) => sortModels(list, sort.key, sort.dir);
      const visibleCarriers = () => sortList(filterModelsByCargo(carriers, filter, cargosOf));
      const cargoSel = /** @type {HTMLSelectElement} */ (el('select.input'));
      const total = el('div.total.mono');
      const statA = el('div.muted.small');
      const statB = el('div.muted.small');

      // Illustrated live vehicle preview card + visual stat bars
      const previewArt = el('div.ui-veh-art');
      const previewTitle = el('div.ui-veh-title');
      const previewBadge = el('span.ui-veh-badge');
      const previewLockBadge = el('span.ui-veh-badge.bv-lock-badge.is-hidden');
      const previewCargo = el('span.ui-cargo-chip');
      const mkStatBar = (label) => {
        const fill = el('div.ui-stat-fill');
        const val = el('span.ui-stat-val.mono');
        const row = el('div.ui-stat-row', null, el('span.ui-stat-lbl', { text: label }), el('div.ui-stat-track', null, fill), val);
        return { row, fill, val };
      };
      const barSpeed = mkStatBar('Speed');
      const barCap = mkStatBar(rail ? 'Power' : 'Capacity');
      const barRel = mkStatBar('Reliab.');
      const previewCard = el('div.ui-veh-card.ui-veh-preview', null,
        previewArt,
        el('div.ui-veh-meta', null,
          el('div.ui-veh-head', null, previewTitle, previewBadge, previewLockBadge),
          previewCargo,
          el('div.ui-stat-bars', null, barSpeed.row, barCap.row, barRel.row),
        ),
      );
      body.appendChild(previewCard);

      let previewArtSig = null;
      let previewCargoSig = null;
      const updatePreview = (primaryModel, carrierModel, cargoId) => {
        const m = primaryModel || carrierModel;
        previewCard.classList.toggle('is-hidden', !m);
        if (!m) return;
        if ('innerHTML' in previewArt && previewArtSig !== m.id) {
          previewArtSig = m.id;
          previewArt.innerHTML = vehicleIllustrationSvg(m);
        }
        setText(previewTitle, engineDisplayName(g.state, m));
        const isAiModel = !!(m.autonomous || /robo|neural|drone|evtol/i.test(m.name || m.id || ''));
        const tag = isAiModel
          ? ((m.shape === 'evtol' || /evtol/i.test(m.name || m.id || '')) ? 'eVTOL'
            : (/neural/i.test(m.name || '') || m.id === 'eng_ai_maglev') ? 'AI Neural'
            : 'Autonomous')
          : m.railType === 3 || /maglev/i.test(m.name || '') ? 'Maglev'
          : m.railType === 2 ? 'Monorail'
          : m.traction === 'electric' ? 'Electric'
          : m.kind === 'engine' && /steam/i.test(m.name || '') ? 'Steam'
          : m.kind === 'engine' ? 'Diesel'
          : m.kind ? m.kind.charAt(0).toUpperCase() + m.kind.slice(1) : 'Vehicle';
        setText(previewBadge, tag);
        previewBadge.classList.toggle('ai', isAiModel);
        const cid = localCompanyId(app);
        const lock = techLockInfo(g.state, primaryModel, cid) || techLockInfo(g.state, carrierModel, cid);
        previewLockBadge.classList.toggle('is-hidden', !lock);
        setText(previewLockBadge, lock ? `Locked: ${lock.name}` : '');
        previewLockBadge.title = lock ? `Requires research: ${lock.name}` : '';
        const cSig = cargoId || '';
        if ('innerHTML' in previewCargo && previewCargoSig !== cSig) {
          previewCargoSig = cSig;
          previewCargo.innerHTML = cSig ? `${cargoIconSvg(cSig)}<span>${cargoName(cSig)}</span>` : '';
        }
        const spdPct = Math.min(100, Math.round(((m.speed || 0) / (air ? 900 : rail ? 500 : 160)) * 100));
        barSpeed.fill.style.width = `${spdPct}%`;
        setText(barSpeed.val, m.speed ? kmhText(m.speed) : '—');
        if (rail) {
          const pwPct = Math.min(100, Math.round(((m.power || 0) / 8000) * 100));
          barCap.fill.style.width = `${pwPct}%`;
          setText(barCap.val, m.power ? `${num(m.power)} hp` : '—');
        } else {
          const capVal = (carrierModel && carrierModel.capacity) || m.capacity || 0;
          const capPct = Math.min(100, Math.round((capVal / (ship ? 300 : air ? 250 : 120)) * 100));
          barCap.fill.style.width = `${capPct}%`;
          setText(barCap.val, capVal ? num(capVal) : '—');
        }
        const relPct = Math.min(100, Math.round((m.reliability || 0) * 100));
        barRel.fill.style.width = `${relPct}%`;
        setText(barRel.val, relPct ? `${relPct}%` : '—');
      };

      // cargo filter + sort controls (UI only; the sort is remembered in localStorage, never in the save)
      const filterSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'aria-label': 'Filter by cargo' }));
      filterSel.appendChild(el('option', { value: BUY_FILTER_ALL, text: 'All cargo' }));
      for (const c of cargoFilterOptions(carriers, cargosOf)) filterSel.appendChild(el('option', { value: c, text: cargoName(c) }));
      const sortSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'aria-label': 'Sort models by' }));
      for (const [key, label] of BUY_SORTERS) sortSel.appendChild(el('option', { value: key, text: label }));
      sortSel.value = sort.key;
      const dirBtn = el('button.btn', { type: 'button', 'aria-label': 'Sort direction' });
      const paintDir = () => { setText(dirBtn, sort.dir === 1 ? 'Asc ▲' : 'Desc ▼'); };
      paintDir();
      const controls = [field('Cargo filter', filterSel), field('Sort by', el('span.range-wrap', null, sortSel, dirBtn))];
      // Hide / Unhide engine (OpenTTD build_vehicle_gui: hidden engines leave the list). The company's hidden list
      // is game state (cmdEngineVisibility.js); the "Show hidden" toggle is UI only (not saved). Hidden engines
      // stay buyable by AI and autoreplace.
      let showHidden = false;
      const hideBtn = el('button.btn', { type: 'button' });
      const showHiddenBox = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox', 'aria-label': 'Show hidden engines' }));
      const primarySel = () => (rail ? engineSel : roadSel);
      // hidden engines are dropped from the primary list unless "Show hidden" is on (then tagged [hidden])
      const primaryList = (list) => {
        const out = [];
        for (const m of list) {
          const hidden = isEngineHidden(g.state, m.id);
          if (hidden && !showHidden) continue;
          out.push(hidden ? { ...m, hidden: true } : m);
        }
        return out;
      };
      const paintHide = () => {
        const m = primarySel() && byId[primarySel().value];
        const hidden = !!m && isEngineHidden(g.state, m.id);
        setText(hideBtn, hidden ? 'Unhide engine' : 'Hide engine');
        hideBtn.disabled = !m;
        hideBtn.title = hidden ? 'Show this model in the list again' : 'Hide this model from the list (it stays buyable by AI and autoreplace)';
      };
      // Rename… the selected engine (OpenTTD CmdRenameEngine; blank name restores the model's own name)
      const renameBtn = el('button.btn', { type: 'button', text: 'Rename…', title: 'Give this engine a name of your own' });
      renameBtn.addEventListener('click', () => { const m = primarySel() && byId[primarySel().value]; if (m) openRename(app, 'engine', m.id, () => relist()); });
      hideBtn.addEventListener('click', () => {
        const m = primarySel() && byId[primarySel().value];
        if (!m) return;
        const hidden = isEngineHidden(g.state, m.id);
        app.exec(g.setEngineHidden(m.id, !hidden), { sound: 'click' });
        relist();
        onModel();
        paintHide();
      });
      showHiddenBox.addEventListener('change', () => { showHidden = showHiddenBox.checked; relist(); onModel(); paintHide(); });
      controls.push(el('div.btn-row', null, hideBtn, renameBtn, el('label.muted.small.bv-keep-open', null, showHiddenBox, 'Show hidden')));

      let engineSel = null, wagonSel = null, roadSel = null, countIn = null, countOut = null;
      if (rail) {
        engineSel = /** @type {HTMLSelectElement} */ (el('select.input'));
        fillModels(engineSel, primaryList(sortList(engines)), g.state, localCompanyId(app));
        wagonSel = /** @type {HTMLSelectElement} */ (el('select.input'));
        fillModels(wagonSel, visibleCarriers(), g.state, localCompanyId(app));
        const lengthLimitWagons = Math.max(0, Math.floor((maxTrainLengthTiles(g.state) / 0.5) - 1 + 1e-9));
        const maxWagonsLimit = Math.min(getSetting(g.state, 'maxTrainWagons'), lengthLimitWagons);
        // OpenTTD vehicle.freight_trains: default wagon count for a freight train; 0 = automatic (4)
        const defaultWagons = defaultWagonCount(g.state, maxWagonsLimit, getSetting);
        countIn = /** @type {HTMLInputElement} */ (el('input.input', { type: 'range', min: '1', max: String(Math.max(1, maxWagonsLimit)), value: String(defaultWagons) }));
        countOut = el('span.mono', { text: String(defaultWagons) });
        body.append(...controls, field('Engine', engineSel), statA, field('Wagon', wagonSel), statB,
          field('Wagons', el('span.range-wrap', null, countIn, countOut)), field('Cargo', cargoSel));
      } else {
        roadSel = /** @type {HTMLSelectElement} */ (el('select.input'));
        fillModels(roadSel, primaryList(visibleCarriers()), g.state, localCompanyId(app));
        body.append(...controls, field('Model', roadSel), statA, field('Cargo', cargoSel));
      }
      const buyBtn = el('button.btn.primary', { type: 'button', text: 'Buy' });
      let keepOpen = false;
      let boughtCount = 0;
      win.keepOpen = false;
      const keepOpenBox = /** @type {HTMLInputElement} */ (el('input', {
        type: 'checkbox',
        'aria-label': 'Keep open',
      }));
      keepOpenBox.addEventListener('change', () => {
        keepOpen = keepOpenBox.checked;
        win.keepOpen = keepOpen;
      });
      const keepOpenLabel = el('label.muted.small.bv-keep-open', {
        title: 'Keep window open to buy multiple vehicles (or Shift+Click Buy)',
      }, keepOpenBox, 'Keep open');
      const boughtBadge = el('span.muted.small.mono.bv-bought-badge.is-hidden');
      // F14: Buy is disabled (with the reason) while the total costs more than the company's cash
      const reason = el('div.muted.small.buy-reason');
      const platNote = el('div.muted.small.plat-warn');
      body.append(total, reason, platNote, el('div.btn-row.bv-actions-row', null, buyBtn, keepOpenLabel, boughtBadge));
      const updateBuy = (cost, lockedTech) => {
        const locked = !g.state.editor && !!lockedTech;
        const co = localCompany(app);
        const cash = co ? co.money : 0;
        const short = !g.state.editor && cost > cash;
        buyBtn.disabled = locked || short;
        const why = locked
          ? `Tech locked: requires ${lockedTech.name}`
          : short
            ? `Not enough money: costs ${money(cost)}, you have ${money(cash)}`
            : '';
        setText(reason, why);
        buyBtn.title = why;
      };

      const current = () => (rail ? byId[wagonSel.value] : byId[roadSel.value]);
      const recompute = () => {
        if (rail) {
          const e = byId[engineSel.value], w = byId[wagonSel.value];
          const n = Number(countIn.value);
          setText(countOut, String(n));
          setText(statA, stats(e, g.state));
          setText(statB, w ? `${stats(w, g.state)} · total cap ${num((w.capacity || 0) * n)}` : '');
          const cost = (e ? e.cost : 0) + (w ? w.cost * n : 0);
          setText(total, 'Cost: ' + money(cost));
          setText(platNote, platformNote(g.state, n + 1));
          updatePreview(e, w, cargoSel.value);
          updateBuy(cost, techLockInfo(g.state, e, localCompanyId(app)) || techLockInfo(g.state, w, localCompanyId(app)));
        } else {
          const m = byId[roadSel.value];
          setText(statA, stats(m, g.state));
          setText(total, 'Cost: ' + money(m ? m.cost : 0));
          updatePreview(m, m, cargoSel.value);
          updateBuy(m ? m.cost : 0, techLockInfo(g.state, m, localCompanyId(app)));
        }
      };
      // Default wagon: first matching track-type wagon at monorail/maglev depots; first freight wagon on plain rail.
      if (rail && wagonSel) {
        const preferred = dtrk > 0
          ? wagons[0]
          : (wagons.find((m) => m.id === 'wag_hopper') || wagons.find((m) => !(m.cargos || []).includes('PASS')));
        if (preferred && wagonSel.querySelector(`option[value="${preferred.id}"]`)) wagonSel.value = preferred.id;
      }
      // F10: road depot next to truck stops serving freight preselects that model + cargo (else a Passenger bus).
      let smart = null;
      if (!rail && !air && !ship && roadSel) smart = chooseBuyDefaults(g.state, depot);
      if (smart && smart.modelId && roadSel.querySelector(`option[value="${smart.modelId}"]`)) roadSel.value = smart.modelId;
      const onModel = () => { fillCargo(cargoSel, current(), cargosOf(current())); recompute(); paintHide(); };
      for (const s of [engineSel, wagonSel, roadSel, countIn]) if (s) s.addEventListener('input', onModel);
      cargoSel.addEventListener('change', recompute);
      onModel();
      if (smart && smart.cargo && [...cargoSel.options].some((o) => o.value === smart.cargo)) cargoSel.value = smart.cargo;
      if (rail && !engines.length) setText(total, 'No engines available yet');

      // filter / sort changes re-list the carrier (and engine) models, keeping the selection when it is still listed
      const relist = () => {
        if (rail) { fillModels(engineSel, primaryList(sortList(engines)), g.state, localCompanyId(app)); fillModels(wagonSel, visibleCarriers(), g.state, localCompanyId(app)); }
        else fillModels(roadSel, primaryList(visibleCarriers()), g.state, localCompanyId(app));
      };
      filterSel.addEventListener('change', () => {
        filter = filterSel.value;
        relist();
        onModel();
        // picking a cargo selects a model that carries it, and that cargo
        if (filter && !cargosOf(current()).includes(filter)) {
          const first = rail ? visibleCarriers()[0] : primaryList(visibleCarriers())[0];
          if (first) { if (rail) wagonSel.value = first.id; else roadSel.value = first.id; }
          onModel();
        }
        if (filter && [...cargoSel.options].some((o) => o.value === filter)) cargoSel.value = filter;
        recompute();
      });
      sortSel.addEventListener('change', () => { sort = { ...sort, key: sortSel.value }; saveBuySort(sort); relist(); onModel(); });
      dirBtn.addEventListener('click', () => { sort = { ...sort, dir: sort.dir === 1 ? -1 : 1 }; saveBuySort(sort); paintDir(); relist(); onModel(); });

      buyBtn.addEventListener('click', (e) => {
        const spec = rail
          ? { modelId: engineSel.value, wagonModelId: wagonSel.value, wagons: Number(countIn.value), cargoId: cargoSel.value }
          : { modelId: roadSel.value, cargoId: cargoSel.value };
        const res = g.buyVehicle(depotId, spec);
        if (app.exec(res, { sound: 'build', x: depot.x, y: depot.y })) {
          const stayOpen = keepOpen || !!(e && e.shiftKey);
          app.toast(`Bought ${res.vehicle ? res.vehicle.name : 'vehicle'}${stayOpen ? '' : ' — set its orders, then Start'}`, 'good');
          if (stayOpen) {
            boughtCount++;
            boughtBadge.classList.remove('is-hidden');
            setText(boughtBadge, `Bought ${boughtCount}`);
            recompute();
          } else {
            if (res.vehicle) app.open('orders', res.vehicle.id);
            win.close();
          }
        }
      });
      const modelListSig = () => {
        const cid = localCompanyId(app);
        const all = rail ? [...primaryList(sortList(engines)), ...visibleCarriers()] : primaryList(visibleCarriers());
        return all.map((m) => {
          const lock = techLockInfo(g.state, m, cid);
          return `${m.id}:${m.hidden ? 1 : 0}:${lock ? lock.id : ''}`;
        }).join('|');
      };
      let lastModelSig = modelListSig();
      // F14: re-check affordability (and tech-unlock / model-list changes) on each refresh tick
      return () => {
        const sig = modelListSig();
        if (sig !== lastModelSig) {
          lastModelSig = sig;
          relist();
          onModel();
        } else {
          recompute();
        }
      };
    },
  });
}
