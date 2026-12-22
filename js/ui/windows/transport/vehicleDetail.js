/**
 * Vehicle detail window: state, speed, load, reliability, age, profit + action buttons.
 */
import { el, setText, bar, setBar } from '../../core/dom.js';
import { money, num, speed } from '../../core/format.js';
import { condText } from '../../../simulation/transport/orders/condOrders.js';
import { effectiveMaxAge } from '../../../simulation/transport/vehicles/vehicles.js';
import { depotDisplayName } from '../../../simulation/core/cmdRename.js';
import { cargoName, cargoColor } from '../../core/cargo.js';
import { kvGrid } from '../common.js';
import { cargoSlices, currentOrder } from '../../../simulation/transport/orders/orders.js';
import { platformWarning } from '../../../simulation/transport/rail/platformLength.js';
import { findStation } from '../../../simulation/core/state.js';
import { openRename } from '../../core/rename.js';
import { vehicleStatusInfo } from './vehicleStatus.js';
import { orderFlagText, hasTimetable, isDepotOrder } from '../../../simulation/transport/orders/orders.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { consistMaxSpeedTiles } from '../../../simulation/transport/vehicles/consist.js';

/** True when the vehicle has any timetable value or autofill running. */
function hasTimetableOrders(v) {
  return !!v.autofill || (v.orders || []).some(hasTimetable);
}
import { dateFromDayNumber, formatDate } from '../../../simulation/core/date.js';
import { refitCargos } from '../../../simulation/transport/vehicles/cmdVehicle.js';
import { groupList } from '../../../simulation/company/cmdGroup.js';
import { COMPANY_COLOURS } from '../../../simulation/company/companyColour.js';
import { vehicleSpecs, consistRows } from '../../../simulation/transport/vehicles/vehicleSpec.js';
import { monthlyRunningCost } from '../../../simulation/transport/vehicles/vehicleUpkeep.js';
import { vehicleModel } from '../../../simulation/transport/vehicles/vehicles.js';
import { play } from '../../../audio/sfx.js';
import { vehicleIllustrationSvg, cargoIconSvg } from '../../core/illustrations.js';
import { isLocalOwner } from '../../core/localCompany.js';
import { fuelActive, vehicleUsesLiquidFuel, vehicleFuelRatio } from '../../../simulation/transport/vehicles/fuel.js';

/**
 * Age text; core stores `age` in days.
 * @param {number} age
 * @returns {string}
 */
function ageText(age) {
  const days = age || 0;
  return days >= 365 ? `${(days / 365).toFixed(1)} years` : `${Math.floor(days)} days`;
}

/** Transfer-credit line text; always yields a value so the row clears when credits reach 0. */
export function transferCreditsText(v) {
  return v && v.transferCredits ? `${money(v.transferCredits)} (virtual, not cash)` : '—';
}

/** Scroll the existing Refit row of an open vehicle window into view and focus its control. */
export function focusVehicleRefit(app, id) {
  const row = app.wm.windows.get('vehicle:' + id)?.root?.querySelector('.refit-row');
  if (!row) return false;
  row.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  const ctl = row.querySelector('select:not(:disabled), button:not(:disabled)');
  ctl?.focus?.({ preventScroll: true });
  return true;
}

/**
 * @param {import('../../core/app.js').App} app
 * @param {number} id vehicle id
 */
export function openVehicleDetail(app, id) {
  const g = () => app.game;
  return app.wm.open('vehicle:' + id, {
    title: 'Vehicle',
    width: 330,
    onClose: () => { if (app.renderer.overlay.selectedVehicleId === id && app.followId !== id) app.renderer.overlay.selectedVehicleId = null; },
    build(body, win) {
      app.renderer.overlay.selectedVehicleId = id;
      // Illustrated vehicle portrait banner at top of Vehicle Detail
      const initV = app.findVehicle(id);
      const initModel = initV ? vehicleModel(initV) : null;
      const vArt = el('div.ui-veh-art');
      if (initModel && 'innerHTML' in vArt) vArt.innerHTML = vehicleIllustrationSvg(initModel);
      const vModelName = el('div.ui-veh-title', { text: initModel ? initModel.name : (initV ? initV.name : 'Vehicle') });
      const vCargoChip = el('div.ui-cargo-chip');
      if (initV && initV.cargoId && 'innerHTML' in vCargoChip) {
        vCargoChip.innerHTML = `${cargoIconSvg(initV.cargoId)}<span>${cargoName(initV.cargoId)}</span>`;
      }
      const vBanner = el('div.ui-veh-banner', null, vArt, el('div.ui-veh-meta', null, vModelName, vCargoChip));
      body.appendChild(vBanner);
      const loadVal = el('span.ui-meter-val.mono', { text: '0%' });
      const loadBar = bar(0);
      const loadMeter = el('div.ui-meter', null,
        el('div.ui-meter-head', null, el('span.ui-meter-label', { text: 'Load' }), loadVal),
        loadBar);
      const relVal = el('span.ui-meter-val.mono', { text: '0%' });
      const relBar = bar(0, '#22c55e');
      const relMeter = el('div.ui-meter', null,
        el('div.ui-meter-head', null, el('span.ui-meter-label', { text: 'Reliability' }), relVal),
        relBar);
      const fuelVal = el('span.ui-meter-val.mono', { text: '100%' });
      const fuelBar = bar(1, '#f59e0b');
      const fuelMeter = el('div.ui-meter', null,
        el('div.ui-meter-head', null, el('span.ui-meter-label', { text: 'Fuel' }), fuelVal),
        fuelBar);
      fuelMeter.hidden = true;
      fuelMeter.style.display = 'none';
      const meterStrip = el('div.ui-meter-strip', null, loadMeter, relMeter, fuelMeter);
      body.appendChild(meterStrip);
      const set = kvGrid(body, ['State', 'Speed', 'Cargo', 'Load', 'Fuel', 'Reliability', 'Age', 'Profit this year', 'Profit last year', 'Transfer credits', 'Value', 'Next order', 'Platform', 'Altitude', 'Service interval', 'Last service', 'Timetable']);
      // U2: the State value cell gets a tone class (kvGrid exposes its value cells)
      const stateCell = set.cells.State;
      const fuelCell = set.cells.Fuel;
      const fuelLabelCell = fuelCell ? fuelCell.previousElementSibling : null;
      if (fuelLabelCell) fuelLabelCell.style.display = 'none';
      if (fuelCell) fuelCell.style.display = 'none';
      // OpenTTD VehicleDetailsWindow extra lines: only fields TT stores or derives from its models (vehicleSpec.js)
      const specSet = kvGrid(body, ['Running cost (monthly)', 'Max. age', 'Weight', 'Power', 'Tractive effort', 'Breakdowns (total)']);
      const consistBox = el('div.consist-list');
      body.appendChild(consistBox);
      let consistSig = '';
      let cargoChipSig = initV && initV.cargoId ? `${initV.cargoId}|` : '';
      let modelArtSig = initModel ? initModel.id : '';
      const updateReadouts = (v) => {
        win.setTitle(v.name || 'Vehicle');
        const model = vehicleModel(v);
        if (model && model.id !== modelArtSig) {
          modelArtSig = model.id;
          if ('innerHTML' in vArt) vArt.innerHTML = vehicleIllustrationSvg(model);
          setText(vModelName, model.name);
        }
        const chipCargoId = v.cargoId || (v.consist && v.consist[0] && v.consist[0].cargoId) || '';
        const chipSig = `${chipCargoId}|${v.consist ? cargoSlices(v).map((c) => c.cargoId).join(',') : ''}`;
        if (chipSig !== cargoChipSig) {
          cargoChipSig = chipSig;
          if ('innerHTML' in vCargoChip) {
            if (v.consist) {
              const slices = cargoSlices(v);
              vCargoChip.innerHTML = slices.length
                ? `${cargoIconSvg(slices[0].cargoId)}<span>${slices.map((c) => cargoName(c.cargoId)).join(' + ')}</span>`
                : '';
            } else {
              vCargoChip.innerHTML = chipCargoId ? `${cargoIconSvg(chipCargoId)}<span>${cargoName(chipCargoId)}</span>` : '';
            }
          }
        }
        const status = vehicleStatusInfo(v, g().state); // U2: plain-language status (destination, reason, progress)
        set['State'](status.text);
        stateCell.className = 'kv-value mono state st-' + status.tone;
        stateCell.title = status.detail || '';
        // wagonSpeedLimits (off by default): show the effective consist cap when a wagon limits the train.
        const capTiles = v.kind === 'train' ? consistMaxSpeedTiles(g().state, v) : v.maxSpeed;
        const limLabel = v.engines && v.engines.length ? ' (engine limit)' : ' (wagon limit)';
        set['Speed'](`${speed(v.speed, v.kind)} / ${speed(capTiles, v.kind)}${capTiles < v.maxSpeed ? limLabel : ''}`);
        const co = currentOrder(v);
        const platWarn = platformWarning(g().state, v, co ? findStation(g().state, co.stationId) : null);
        set['Platform'](platWarn || '');
        set['Altitude'](v.kind !== 'aircraft' ? '—' : (v.alt || 0) > 0.01 ? (v.alt >= 0.99 ? `${Math.round(v.alt * 100)}% · cruising` : `${Math.round(v.alt * 100)}% · climbing / descending`) : 'on the ground');
        set['Cargo'](`${v.consist ? cargoSlices(v).map((c) => cargoName(c.cargoId)).join(' + ') : cargoName(v.cargoId)}${v.kind === 'train' ? `${v.engines && v.engines.length ? ` · ${v.engines.length + 1} engine(s)` : ''} · ${v.wagons} wagon(s)` : ''}`);
        const amt = v.load ? v.load.amount || 0 : 0;
        set['Load'](`${num(amt)} / ${num(v.capacity)}`);
        if (v.consist) { // mixed consist: one line per cargo carried (with its share of the capacity)
          const lines = cargoSlices(v).map((c) => `${cargoName(c.cargoId)} ${num((v.loads && v.loads[c.cargoId] && v.loads[c.cargoId].amount) || 0)} / ${num(c.capacity)}`);
          set['Load'](`${num(amt)} / ${num(v.capacity)} · ${lines.join(' · ')}`);
        }
        const loadRatio = v.capacity ? amt / v.capacity : 0;
        setBar(loadBar, loadRatio, cargoColor(v.cargoId));
        setText(loadVal, `${Math.round(Math.max(0, Math.min(1, loadRatio)) * 100)}%`);
        const showFuel = fuelActive(g().state) && vehicleUsesLiquidFuel(v);
        if (fuelLabelCell) fuelLabelCell.style.display = showFuel ? '' : 'none';
        if (fuelCell) fuelCell.style.display = showFuel ? '' : 'none';
        fuelMeter.hidden = !showFuel;
        fuelMeter.style.display = showFuel ? '' : 'none';
        if (showFuel) {
          const fuelRatio = vehicleFuelRatio(g().state, v.id);
          const fuelPct = Math.round(fuelRatio * 100);
          set['Fuel'](`${fuelPct}%${fuelPct <= 0 ? ' · empty' : fuelPct <= 25 ? ' · low' : ''}`);
          setText(fuelVal, `${fuelPct}%`);
          setBar(fuelBar, fuelRatio, fuelRatio <= 0.25 ? '#ef4444' : '#f59e0b');
        }
        const relPct = Math.round((v.reliability || 0) * (v.reliability <= 1 ? 100 : 1));
        const relColor = relPct >= 75 ? '#22c55e' : relPct >= 45 ? '#f59e0b' : '#ef4444';
        set['Reliability'](relPct + '%');
        setText(relVal, relPct + '%');
        setBar(relBar, relPct / 100, relColor);
        const specs = vehicleSpecs(v, model);
        specSet['Running cost (monthly)'](money(monthlyRunningCost(v, g().state)));
        specSet['Max. age'](v.maxAge ? `${Math.round(effectiveMaxAge(g().state, v) / 365)} years` : '—');
        specSet['Weight'](`${num(specs.weightLoaded)} t loaded · ${num(specs.weightEmpty)} t empty`);
        specSet['Power'](specs.power ? `${num(specs.power)} hp` : '—');
        specSet['Tractive effort'](specs.tractiveKn != null ? `${specs.tractiveKn} kN` : '—');
        specSet['Breakdowns (total)'](String(v.breakdowns || 0));
        if (v.kind === 'train') {
          const rows = consistRows(v);
          const sig = rows.map((r) => r.name + ':' + (r.cargoId || '') + ':' + r.capacity).join('|');
          if (sig !== consistSig) {
            consistSig = sig;
            consistBox.replaceChildren(el('div.muted.small', { text: 'Consist' }), ...rows.map((r, i) => el('div.small.mono', {
              text: i === 0 ? `${r.name} (engine)` : `${i}. ${r.name} · ${r.cargoId ? cargoName(r.cargoId) : 'empty'} · ${num(r.capacity)} cap`,
            })));
          }
          consistBox.hidden = false;
        } else { consistBox.hidden = true; consistSig = ''; }
        set['Age'](ageText(v.age));
        set['Profit this year'](money(v.profitThisYear));
        set['Profit last year'](money(v.profitLastYear));
        const ptyCell = set.cells && set.cells['Profit this year'];
        const plyCell = set.cells && set.cells['Profit last year'];
        if (ptyCell) {
          ptyCell.classList.toggle('pos', (v.profitThisYear || 0) > 0);
          ptyCell.classList.toggle('neg', (v.profitThisYear || 0) < 0);
        }
        if (plyCell) {
          plyCell.classList.toggle('pos', (v.profitLastYear || 0) > 0);
          plyCell.classList.toggle('neg', (v.profitLastYear || 0) < 0);
        }
        set['Transfer credits'](transferCreditsText(v));
        set['Value'](money(v.value));
        const o = v.orders && v.orders.length ? v.orders[v.orderIndex % v.orders.length] : null;
        const depotOrd = isDepotOrder(o);
        const st = o && !depotOrd && o.cond == null ? app.findStation(o.stationId) : null;
        const nextDep = depotOrd && o.depotId != null ? app.game.state.depots.find((d) => d.id === o.depotId) : null;
        set['Next order'](o && o.cond != null ? condText(o.cond) : st ? `${st.name}${orderFlagText(o)}` : depotOrd ? (o.depot === 'nearest' ? `Nearest depot${orderFlagText(o)}` : `${nextDep ? depotDisplayName(nextDep) : 'Depot at (removed)'}${orderFlagText(o)}`) : 'No orders');
        set['Timetable'](!hasTimetableOrders(v) ? 'No timetable'
          : !v.lateDays ? 'On time' : v.lateDays > 0 ? `${v.lateDays} day${v.lateDays === 1 ? '' : 's'} late` : `${-v.lateDays} day${v.lateDays === -1 ? '' : 's'} early`);
        set['Service interval'](v.serviceIntervalDays ? `every ${v.serviceIntervalDays} days` : 'Off');
        set['Last service'](v.serviceIntervalDays && v.lastServiceDay != null
          ? formatDate(dateFromDayNumber(v.lastServiceDay)) + (v.serviceDue || v.serviceTrip ? ' · due' : '') : '—');
      };
      const startStop = el('button.btn', { type: 'button' });
      startStop.addEventListener('click', () => {
        const v = app.findVehicle(id);
        if (!v) return;
        if (v.state === 'stopped' || v.state === 'depot') {
          if (app.exec(g().startVehicle(id), { sound: 'horn' })) app.toast(`${v.name} started`, 'good');
        } else if (app.exec(g().stopVehicle(id), { sound: 'click' })) app.toast(`${v.name} stopped`, 'info');
      });
      const svcLabel = el('span.muted.small', { text: 'Service' });
      const setSvc = (days) => {
        const v = app.findVehicle(id);
        if (v) app.exec(g().setServiceInterval(id, Math.max(0, days)), { quiet: true, sound: 'click' });
      };
      const svcBtns = el('span.row-actions', null,
        el('button.btn.sm', { type: 'button', text: '−7', title: 'Shorter interval: service more often', onclick: () => { const v = app.findVehicle(id); if (v) setSvc((v.serviceIntervalDays || 0) - 7); } }),
        el('button.btn.sm', { type: 'button', text: '+7', title: 'Longer interval: service less often (from off: every 7 days)', onclick: () => { const v = app.findVehicle(id); if (v) setSvc((v.serviceIntervalDays || 0) + 7); } }),
        el('button.btn.sm', { type: 'button', text: 'Off', title: 'No scheduled servicing', onclick: () => setSvc(0) }));
      const followBtn = el('button.btn', { type: 'button', text: 'Follow', onclick: () => app.follow(app.followId === id ? null : id) });
      const reverseBtn = el('button.btn', { type: 'button', text: 'Reverse', title: 'Turn the train around and re-plan to its current order (trains only)', onclick: () => {
        const v = app.findVehicle(id);
        if (v && v.kind === 'train') app.exec(g().reverseVehicle(id), { sound: 'click' });
        else if (v && v.kind === 'road') app.exec(g().turnRoadVehicle(id), { sound: 'click' });
      } });
      const ignoreSigBtn = el('button.btn', { type: 'button', text: 'Ignore signal', title: 'Pass the next signal without waiting for it to clear (trains only; the train still waits for a free tile)', onclick: () => {
        const v = app.findVehicle(id);
        if (v && v.kind === 'train') app.exec(g().forceTrainProceed(id), { sound: 'click' });
      } });
      // gap #25: a rival's vehicle is read-only (owner line, no action buttons), but still refreshes so
      // it closes when the rival's fleet changes instead of showing a stale window forever.
      const rv = app.findVehicle(id);
      if (rv && !isLocalOwner(app, rv)) {
        const ownerNote = el('div.muted');
        const paintOwner = () => {
          const v = app.findVehicle(id);
          const owner = v
            ? (v.ownerId == null ? app.game.state.company : (app.game.state.rivals || []).find((r) => r.id === v.ownerId))
            : null;
          setText(ownerNote, `Owned by ${owner ? owner.name : 'a rival company'}. Orders and sales are not available.`);
        };
        paintOwner();
        updateReadouts(rv);
        body.appendChild(ownerNote);
        return () => {
          const v = app.findVehicle(id);
          if (!v) { win.close(); return; }
          updateReadouts(v);
          paintOwner();
        };
      }
      // OpenTTD VehicleDetailsWindow 'Honk' button (vehicle_gui.cpp ~3472): sound only, touches no state.
      const honkBtn = el('button.btn', { type: 'button', text: 'Honk', 'aria-label': 'Play the vehicle horn', title: 'Play the vehicle horn (sound only; no effect on the game)', onclick: () => play('horn') });
      body.appendChild(el('div.btn-row', null,
        startStop,
        honkBtn,
        el('button.btn', { type: 'button', text: 'Orders', onclick: () => app.open('orders', id) }),
        el('button.btn', { type: 'button', text: 'Rename…', onclick: () => openRename(app, 'vehicle', id) }),
        el('button.btn', { type: 'button', text: 'Autoreplace…', title: 'Model replacement rules (applied when stopped in a depot)', onclick: () => app.open('autoreplace') }),
        reverseBtn,
        ignoreSigBtn,
        el('button.btn', { type: 'button', text: 'Send to depot', onclick: () => app.exec(g().sendToDepot(id), { sound: 'click' }) }),
        el('button.btn', { type: 'button', text: 'Center', onclick: () => { const v = app.findVehicle(id); if (v) app.centerOn(v.tx, v.ty); } }),
        followBtn,
        el('button.btn.danger', { type: 'button', text: 'Sell', title: 'Vehicle must be stopped in a depot', onclick: () => {
          if (app.exec(g().sellVehicle(id), { sound: 'click' })) win.close();
        } })));
      const clearBackupBtn = el('button.btn', { type: 'button', text: 'Clear order backup', title: "Clear the stored order backup for this vehicle's depot", onclick: () => app.exec(g().clearOrderBackup(id), { sound: 'click' }) });
      clearBackupBtn.hidden = true;
      body.appendChild(el('div.btn-row', null,
        el('button.btn', { type: 'button', text: 'Clone', title: 'Buy a copy of this vehicle in its depot (copies orders)', onclick: () => app.exec(g().cloneVehicle(id, { shareOrders: false }), { sound: 'horn' }) }),
        el('button.btn', { type: 'button', text: 'Clone (share orders)', title: "Buy a copy that shares this vehicle's order list", onclick: () => app.exec(g().cloneVehicle(id, { shareOrders: true }), { sound: 'horn' }) }),
        clearBackupBtn));
      body.appendChild(el('div.btn-row', null, svcLabel, svcBtns));
      // vehicle group selector (OpenTTD group window): ungrouped or one of the company's groups
      const groupSel = /** @type {HTMLSelectElement} */ (el('select.input', { 'aria-label': 'Vehicle group', title: 'Vehicle group' }));
      let groupSig = '';
      groupSel.onchange = () => {
        const val = groupSel.value === 'none' ? null : Number(groupSel.value);
        app.exec(g().addVehicleToGroup(id, val), { quiet: true, sound: 'click' });
      };
      body.appendChild(el('div.row-actions', null, el('span.muted.small', { text: 'Group' }), groupSel));
      // Refit (OpenTTD refit): only for a vehicle stopped in its depot; options = cargos its model supports
      const refitRow = el('div.refit-row');
      const refitSel = /** @type {HTMLSelectElement} */ (el('select.input.refit-sel', { title: 'Cargo to carry after refit (vehicle must be in a depot)' }));
      const refitBtn = el('button.btn.sm', { type: 'button', text: 'Refit' });
      const refitNote = el('span.muted.small');
      const v0 = app.findVehicle(id);
      let refitOptsSig = '';
      const syncRefitOptions = (v) => {
        const curCargos = v ? refitCargos(v, g().state) || [] : [];
        const sig = curCargos.join('|');
        if (sig !== refitOptsSig) {
          refitOptsSig = sig;
          const prev = refitSel.value;
          refitSel.replaceChildren(...curCargos.map((c) => el('option', { value: c, text: cargoName(c) })));
          if (curCargos.includes(prev)) refitSel.value = prev;
          else if (v && curCargos.includes(v.cargoId)) refitSel.value = v.cargoId;
          refitSel.disabled = curCargos.length < 2;
        }
        return curCargos;
      };
      syncRefitOptions(v0);
      refitBtn.addEventListener('click', () => {
        const cargo = refitSel.value;
        if (cargo) app.exec(g().refitVehicle(id, cargo), { sound: 'click' });
      });
      refitRow.append(el('span.muted.small', { text: 'Refit' }), refitSel, refitBtn, refitNote);
      body.appendChild(refitRow);
      // per-vehicle paint (OpenLoco kPaintBrush): the 16 company colours; 'Default' clears (group/type/company colour applies).
      // Trains: the whole consist (one vehicle object). Shown for player vehicles only (rivals return early above).
      const paintRow = el('div.paint-row', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center', margin: '2px 0' } });
      let paintSig = null;
      const paintUpdate = (v) => {
        const cur = v.colour || '';
        if (paintSig === cur) return;
        paintSig = cur;
        const setPaint = (hex) => { app.exec(g().setVehicleColour(id, hex), { quiet: true, sound: 'click' }); app.wm.updateAll(); };
        paintRow.replaceChildren(el('span.muted.small', { text: 'Paint' }), ...COMPANY_COLOURS.map((c) => el('button.colour-swatch', { type: 'button',
          title: c.name, 'aria-label': 'Paint ' + c.name, 'aria-pressed': String(c.hex === cur),
          style: { background: c.hex, width: '16px', height: '16px', margin: '1px', border: c.hex === cur ? '2px solid #fff' : '1px solid #0008', outline: c.hex === cur ? '2px solid #000' : 'none' },
          onclick: () => setPaint(c.hex) })), el('button.btn.sm', { type: 'button', text: 'Default', title: 'Clear the vehicle paint (group, type or company colour applies)', disabled: !cur, onclick: () => setPaint(null) }));
      };
      const v1 = app.findVehicle(id);
      if (v1) paintUpdate(v1);
      body.appendChild(paintRow);
      return () => {
        const v = app.findVehicle(id);
        if (!v) { win.close(); return; }
        paintUpdate(v);
        updateReadouts(v);
        // per-type groups (strictGroupKind on): only groups of this vehicle's kind (a mixed legacy group too)
        const strict = getSetting(app.game.state, 'strictGroupKind') === true;
        const groups = groupList(app.game.state).filter((x) => !strict || x.kind == null || x.kind === v.kind || x.id === v.groupId);
        const sig = (strict ? 'k:' : '') + groups.map((x) => x.id + ':' + x.name).join('|');
        if (sig !== groupSig) {
          groupSig = sig;
          groupSel.replaceChildren(el('option', { value: 'none', text: 'Ungrouped' }),
            ...groups.map((x) => el('option', { value: String(x.id), text: x.name })));
        }
        groupSel.value = v.groupId != null && groups.some((x) => x.id === v.groupId) ? String(v.groupId) : 'none';
        ignoreSigBtn.hidden = v.kind !== 'train';
        reverseBtn.hidden = v.kind !== 'train' && v.kind !== 'road';
        setText(reverseBtn, v.kind === 'road' ? 'Turn around' : 'Reverse');
        reverseBtn.title = v.kind === 'road' ? 'Turn around and re-plan to the current order (road vehicles; refused on one-way roads, in stops or depots)' : 'Turn the train around and re-plan to its current order (trains only)';
        setText(startStop, v.state === 'stopped' || v.state === 'depot' ? 'Start' : 'Stop');
        followBtn.classList.toggle('active', app.followId === id);
        clearBackupBtn.hidden = !(v.depotId != null && g().state.orderBackups && g().state.orderBackups[v.depotId] != null);
        setText(svcLabel, v.serviceIntervalDays ? 'Service interval' : 'Service: off');
        const curCargos = syncRefitOptions(v);
        const inDepot = v.state === 'depot';
        const loaded = (v.load ? v.load.amount || 0 : 0) > 0;
        const partial = getSetting(g().state, 'partialRefit') === true;
        // follow the vehicle's cargo only when it changes; keep a pending choice the user made meanwhile
        if (refitSel.dataset.cargo !== v.cargoId) { refitSel.dataset.cargo = v.cargoId; refitSel.value = v.cargoId; }
        const alreadyCarries = v.consist && v.consist.length
          ? v.consist.every((w) => w.cargoId === refitSel.value)
          : refitSel.value === v.cargoId;
        refitBtn.disabled = !inDepot || (loaded && !partial) || refitSel.disabled || !refitSel.value || alreadyCarries;
        setText(refitNote, !curCargos.length ? '' : !inDepot ? 'Depot only' : loaded && !partial ? 'Unload first' : '');
      };
    },
  });
}
