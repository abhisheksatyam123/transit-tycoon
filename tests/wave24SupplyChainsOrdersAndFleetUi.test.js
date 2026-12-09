/**
 * Wave 24 Supply Chains, Cargo Transfers, Orders/Timetables, Auto-Replace & Fleet UI test suite.
 */
import { describe, test, expect, afterEach } from 'bun:test';
import { flatGame, coalLine } from './helpers.js';
import { recomputeAcceptance } from '../js/simulation/stations.js';
import { tickStation } from '../js/simulation/loco/station.js';
import {
  syncSupplyStations,
  onStationSupplyDelivery,
  applyBridgedAcceptance,
} from '../js/simulation/supplyFreightBridge.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import {
  unload,
  transferCredit,
  normaliseOrders,
  cargoSlices,
} from '../js/simulation/orders.js';
import { replaceVehicle } from '../js/simulation/autorenew.js';
import { timetableComplete } from '../js/simulation/ttSchedule.js';
import { joinSharedOrders } from '../js/simulation/sharedOrders.js';
import { setSetting } from '../js/simulation/settings.js';
import { openOrders } from '../js/ui/windows/orders.js';
import { openVehicleDetail } from '../js/ui/windows/vehicleDetail.js';
import { openSupplyChainWindow } from '../js/ui/windows/supplyChain.js';
import { openAutoreplace } from '../js/ui/windows/autoreplace.js';

// ── Minimal headless DOM harness for UI window tests ─────────────────────────
class FakeNode {}
function createFakeDom() {
  function makeClassList(el) {
    const set = new Set();
    return {
      add(...cls) { cls.forEach((c) => { if (c) set.add(c); }); el._className = [...set].join(' '); },
      remove(...cls) { cls.forEach((c) => set.delete(c)); el._className = [...set].join(' '); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) set.delete(c); else set.add(c);
        } else if (force) set.add(c); else set.delete(c);
        el._className = [...set].join(' ');
      },
      contains(c) { return set.has(c); },
      _sync(str) {
        set.clear();
        String(str || '').split(/\s+/).filter(Boolean).forEach((c) => set.add(c));
      },
    };
  }

  function makeNode(tag, doc) {
    const listeners = new Map();
    const attrs = new Map();
    const node = {
      nodeType: 1,
      tagName: tag,
      ownerDocument: doc,
      parentNode: null,
      children: [],
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      checked: false,
      selected: false,
      _value: '',
      _className: '',
      _textContent: '',
      _innerHTML: '',
      get className() { return this._className; },
      set className(v) { this._className = String(v || ''); this.classList._sync(this._className); },
      get value() {
        if (this.tagName === 'SELECT' && !this._value && this.children.length) {
          const opt = this.children.find((c) => c.selected) || this.children[0];
          return opt ? opt.value : '';
        }
        return this._value;
      },
      set value(v) {
        this._value = String(v ?? '');
        if (this.tagName === 'SELECT') {
          for (const c of this.children) c.selected = c.value === this._value;
        }
      },
      get options() { return this.children.filter((c) => c.tagName === 'OPTION'); },
      get textContent() {
        if (this.children.length === 0) return this._textContent || this._innerHTML;
        return this.children.map((c) => c.textContent ?? '').join('');
      },
      set textContent(v) {
        this.children.length = 0;
        this._textContent = String(v ?? '');
      },
      get innerHTML() { return this._innerHTML || this.textContent; },
      set innerHTML(v) {
        this.children.length = 0;
        this._textContent = '';
        this._innerHTML = String(v ?? '');
      },
      appendChild(child) {
        if (typeof child === 'string') child = doc.createTextNode(child);
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        if (this.tagName === 'SELECT' && child.tagName === 'OPTION' && (child.selected || this.children.length === 1)) {
          if (!this._value) this._value = child.value;
        }
        return child;
      },
      append(...nodes) { for (const n of nodes) this.appendChild(n); },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) { this.children.splice(i, 1); child.parentNode = null; }
        return child;
      },
      insertBefore(child, ref) {
        if (!ref) return this.appendChild(child);
        if (child.parentNode) child.parentNode.removeChild(child);
        const i = this.children.indexOf(ref);
        child.parentNode = this;
        if (i < 0) this.children.push(child);
        else this.children.splice(i, 0, child);
        return child;
      },
      replaceChildren(...nodes) {
        for (const c of this.children) c.parentNode = null;
        this.children.length = 0;
        for (const n of nodes) this.appendChild(n);
      },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'class') this.className = String(v);
        else if (k === 'value') this.value = String(v);
        else if (k === 'disabled') this.disabled = true;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); if (k === 'disabled') this.disabled = false; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      dispatchEvent(ev) {
        const type = typeof ev === 'string' ? ev : ev.type;
        const evt = typeof ev === 'string'
          ? { type, target: this, preventDefault() {}, stopPropagation() {} }
          : { target: this, preventDefault() {}, stopPropagation() {}, ...ev };
        const handler = this['on' + type];
        if (typeof handler === 'function') handler(evt);
        for (const fn of (listeners.get(type) || []).slice()) fn(evt);
      },
      click() { this.dispatchEvent('click'); },
      focus() { doc.activeElement = this; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 30, width: 100, height: 30 }; },
      querySelector(sel) { return queryAll(this, sel)[0] || null; },
      querySelectorAll(sel) { return queryAll(this, sel); },
      get childNodes() { return this.children; },
      get firstChild() { return this.children[0] || null; },
      get lastChild() { return this.children[this.children.length - 1] || null; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
      },
      get previousSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i > 0 ? this.parentNode.children[i - 1] : null;
      },
    };
    Object.setPrototypeOf(node, FakeNode.prototype);
    node.classList = makeClassList(node);
    return node;
  }

  function matchesSel(node, sel) {
    if (!node || node.nodeType !== 1) return false;
    if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
    if (sel.startsWith('#')) return node.id === sel.slice(1);
    return node.tagName.toLowerCase() === sel.toLowerCase();
  }

  function queryAll(root, sel, out = []) {
    for (const c of root.children || []) {
      if (matchesSel(c, sel)) out.push(c);
      queryAll(c, sel, out);
    }
    return out;
  }

  const doc = {
    activeElement: null,
    body: null,
    createElement(tag) { return makeNode(String(tag).toUpperCase(), doc); },
    createElementNS(_ns, tag) { return makeNode(String(tag).toUpperCase(), doc); },
    createTextNode(text) { return Object.assign(new FakeNode(), { nodeType: 3, textContent: String(text), parentNode: null, children: [] }); },
    querySelector(sel) { return doc.body ? queryAll(doc.body, sel)[0] || null : null; },
    querySelectorAll(sel) { return doc.body ? queryAll(doc.body, sel) : []; },
  };
  doc.body = makeNode('BODY', doc);
  return doc;
}

const origDocument = globalThis.document;
const origWindow = globalThis.window;
const origRAF = globalThis.requestAnimationFrame;
const origNode = globalThis.Node;

function installFakeDom() {
  const doc = createFakeDom();
  globalThis.document = doc;
  globalThis.window = globalThis.window || { addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  globalThis.Node = FakeNode;
  return doc;
}

afterEach(() => {
  globalThis.document = origDocument;
  globalThis.window = origWindow;
  globalThis.requestAnimationFrame = origRAF;
  globalThis.Node = origNode;
});

function makeMockApp(game) {
  const windows = new Map();
  return {
    game,
    windows,
    renderer: { overlay: {} },
    findVehicle(id) { return game.state.vehicles.find((v) => v.id === id); },
    findStation(id) { return game.state.stations.find((s) => s.id === id); },
    exec(res) { return res && res.ok; },
    wm: {
      open(id, opts) {
        const body = globalThis.document.createElement('div');
        const win = { id, opts, el: body, closed: false, close() { this.closed = true; }, setTitle() {} };
        const onUpdate = typeof opts.build === 'function' ? opts.build(body, win) : opts.onUpdate;
        win.onUpdate = typeof onUpdate === 'function' ? onUpdate : (opts.onUpdate || (() => {}));
        windows.set(id, win);
        win.onUpdate();
        return win;
      },
      get(id) { return windows.get(id); },
      close(id) { windows.delete(id); },
      refreshAll() { for (const w of windows.values()) w.onUpdate?.(); },
    },
    toast() {},
    centerOn() {},
    focusTile() {},
    setTool() {},
    refreshAll() { for (const w of windows.values()) w.onUpdate?.(); },
    openOrders() {},
    openVehicle() {},
    openStation() {},
    openAutoreplace() {},
    openDepot() {},
    openIndustry() {},
  };
}

// ── 1. Supply Chain & Cargo Transfer Core ────────────────────────────────────
describe('Wave 24 Supply Chains & Cargo Transfer Core', () => {
  test('P0-1: bridged station acceptance survives recomputeAcceptance and tickStation without spurious alerts', () => {
    const g = flatGame(11);
    const L = coalLine(g);
    const st = g.state.stations.find((s) => s.id === L.a.id);
    g.state.cityBuildings = g.state.cityBuildings || [];
    g.state.cityBuildings.push({
      id: 9001,
      buildingId: 'steel_mill',
      originX: st.x + 2,
      originY: st.y,
      stage: 3,
      w: 3,
      h: 2,
    });

    g.state.tick = 24;
    syncSupplyStations(g.state);
    expect(st.accepts.IORE).toBe(true);
    expect(st.accepts.COAL).toBe(true);

    recomputeAcceptance(g.state, st);
    expect(st.accepts.IORE).toBe(true);
    expect(st.accepts.COAL).toBe(true);

    const newsBefore = g.state.news.length;
    tickStation(g, st);
    expect(st.accepts.IORE).toBe(true);
    expect(g.state.news.length).toBe(newsBefore);
  });

  test('P0-3: inPlatform partial-platform unload splits feeder proportionally and keeps fromStationId on outside cargo', () => {
    const g = flatGame(12);
    const L = coalLine(g);
    const r = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 6, cargoId: 'COAL' });
    expect(r.ok).toBe(true);
    const v = r.vehicle;
    const st = g.state.stations.find((s) => s.id === L.b.id);
    // 2 of 6 wagons fit inside the platform
    v.platFit = 2;
    v.load.amount = 100;
    v.load.fromStationId = L.a.id;
    v.load.sourceX = L.a.x;
    v.load.sourceY = L.a.y;
    v.load.sinceTick = 0;
    v.load.feeder = 1000;
    v.orders = [{ stationId: L.b.id, unload: 'transfer' }];
    v.orderIndex = 0;

    unload(g, v, st);

    expect(v.load.amount).toBeGreaterThan(0);
    expect(v.load.amount).toBeLessThan(100);
    expect(v.load.fromStationId).toBe(L.a.id);
    expect(v.load.feeder).toBeGreaterThan(0);
    expect(v.load.feeder).toBeLessThan(1000);
  });

  test('P1-1: findDeliveryConsumer via onStationSupplyDelivery checks multi-tile dock/airport tiles matching syncSupplyStations', () => {
    const st = {
      id: 50,
      name: 'Harbor',
      x: 10,
      y: 10,
      kinds: { dock: true },
      tiles: [
        { x: 10, y: 10, kind: 'dock' },
        { x: 25, y: 10, kind: 'dock' },
      ],
      cargo: {},
      accepts: {},
      rating: {},
      lastPickup: {},
    };
    const mill = { id: 1, buildingId: 'steel_mill', originX: 27, originY: 10, stage: 3 };
    const state = {
      tick: 24,
      cityBuildings: [mill],
      stations: [st],
      settings: { physicalResources: true },
    };

    applyBridgedAcceptance(state, st);
    expect(st.accepts.IORE).toBe(true);

    const res = onStationSupplyDelivery(state, st, 'IORE', 10);
    expect(res.credited).toBe(true); // boolean contract (supplyFreightBridge.js onStationSupplyDelivery)
    expect(res.amount).toBeGreaterThan(0);
    expect(mill.storage?.iron_ore).toBeGreaterThan(0);
  });

  test('P1-2: sewage_plant does not spam sc.shortages when waterNetwork handles sewage flow', () => {
    const state = {
      tick: 30,
      date: { year: 1960, month: 1, day: 1 },
      features: { waterNetwork: true, republicMode: true, physicalResources: true },
      cityBuildings: [
        { id: 1, buildingId: 'sewage_plant', originX: 10, originY: 10, stage: 3, powered: true },
      ],
      stations: [],
    };
    tickSupplyChain(state);
    const sewageShortages = (state.supplyChain?.shortages || []).filter((s) => s.buildingId === 'sewage_plant');
    expect(sewageShortages.length).toBe(0);
  });

  test('P1-3: transferCredit clamps negative credits and deliverLoad settles feeder even when pay === 0', () => {
    const g = flatGame(13);
    const L = coalLine(g);
    const r = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    const v = r.vehicle;
    const stB = g.state.stations.find((s) => s.id === L.b.id);

    // Negative transfer credit (huge prior feeder > income) clamps to 0
    v.load.amount = 10;
    v.load.sourceX = stB.x;
    v.load.sourceY = stB.y;
    v.load.sinceTick = 0;
    const cred = transferCredit(g.state, v, stB, 10, 999999);
    expect(cred).toBe(0);

    // Zero-pay delivery (republicMode -> domestic cash print disabled -> pay === 0) still settles profitThisYear -= feeder
    setSetting(g.state, 'republicMode', true);
    stB.accepts.COAL = true;
    v.profitThisYear = 500;
    v.load.amount = 20;
    v.load.fromStationId = L.a.id;
    v.load.sourceX = L.a.x;
    v.load.sourceY = L.a.y;
    v.load.sinceTick = 0;
    v.load.feeder = 300;
    v.orders = [{ stationId: L.b.id }];
    v.orderIndex = 0;

    unload(g, v, stB);
    expect(v.profitThisYear).toBe(200);
    expect(v.load.amount).toBe(0);
    expect(v.load.feeder).toBeUndefined();
  });
});

// ── 2. Orders, Timetables, Shared Orders & Auto-Replace ──────────────────────
describe('Wave 24 Orders, Timetables, Shared Orders & Auto-Replace', () => {
  test('P0-2: replaceVehicle reconciles mixed-consist loads, clears zeroed load metadata, clears path reservations, and preserves depot timetable/unbunch/livery', () => {
    const g = flatGame(14);
    const L = coalLine(g);
    g.state.date.year = 1950;
    g.state.company.money = 1_000_000;
    const r = g.buyVehicle(L.depotId, {
      modelId: 'eng_puffer',
      consist: [
        { modelId: 'wag_hopper', cargoId: 'COAL' },
        { modelId: 'wag_hopper', cargoId: 'COAL' },
        { modelId: 'wag_coach', cargoId: 'PASS' },
      ],
    });
    expect(r.ok).toBe(true);
    const v = r.vehicle;
    const tx = L.a.x;
    const ty = L.a.y;
    const rk = `${tx},${ty}`;
    g.state.resv = { [rk]: v.id };
    v.resv = [rk];

    v.loads = {
      COAL: { amount: 40, sourceX: L.a.x, sourceY: L.a.y, sinceTick: 0, feeder: 250, fromStationId: L.a.id, dests: { [L.b.id]: 40 } },
      PASS: { amount: 15, sourceX: L.a.x, sourceY: L.a.y, sinceTick: 0, feeder: 50, fromStationId: L.a.id },
      STEL: { amount: 10, sourceX: L.a.x, sourceY: L.a.y, sinceTick: 0 }, // stale cargo not in consist
    };
    v.ttStart = 1234;
    v.ttStarted = true;
    v.lateTicks = 50;
    v.lateDays = 1;
    v.ubLast = 900;
    v.ubRound = 200;
    v.colour = 'blue';

    v.goingToDepot = L.depotId;
    // En-route replacement (keepRoute: true) reconciles mixed-consist loads & drops stale STEL
    const repKeep = replaceVehicle(g, v, 'eng_comet', 'autoreplace', { keepRoute: true });
    expect(repKeep.ok).toBe(true);
    const nvKeep = repKeep.vehicle;
    expect(g.state.resv).toBeUndefined();
    expect(cargoSlices(nvKeep).length).toBe(2);
    expect(nvKeep.loads.STEL).toBeUndefined();
    expect(nvKeep.loads.COAL.amount).toBe(40);
    expect(nvKeep.loads.PASS.amount).toBe(15);

    g.state.date.year = 1960;
    nvKeep.depotId = L.depotId;
    // Depot replacement (keepRoute: false) zeroes loads cleanly and preserves timetable/unbunch/livery
    const rep = replaceVehicle(g, nvKeep, 'eng_thunder', 'autoreplace', { keepRoute: false });
    expect(rep.ok).toBe(true);
    const nv = rep.vehicle;
    expect(nv.load.amount).toBe(0);
    expect(nv.load.feeder).toBeUndefined();
    expect(nv.load.dests).toBeUndefined();
    expect(nv.load.fromStationId).toBeNull();
    expect(nv.ttStart).toBe(1234);
    expect(nv.ttStarted).toBe(true);
    expect(nv.lateTicks).toBe(50);
    expect(nv.lateDays).toBe(1);
    expect(nv.ubLast).toBe(900);
    expect(nv.ubRound).toBe(200);
    expect(nv.colour).toBe('blue');
  });

  test('P1-4 & P1-5: timetableComplete skips depot orders, spreadTimetableStart clears ttStarted, autofillLeft counts station orders only, and estWaitDays/estTravelDays survive normalisation', () => {
    const g = flatGame(15);
    const L = coalLine(g);
    const r1 = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    const r2 = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    const v1 = r1.vehicle;
    const v2 = r2.vehicle;

    const orders = [
      { stationId: L.a.id, waitDays: 5, travelDays: 10, estWaitDays: 4, estTravelDays: 9 },
      { depotId: L.depotId, depotAction: 'service' },
      { stationId: L.b.id, waitDays: 5, travelDays: 10, estWaitDays: 6, estTravelDays: 11 },
      { cond: { v: 'load', cmp: '<', val: 50, to: 0 } },
    ];
    expect(g.setOrders(v1.id, orders).ok).toBe(true);

    expect(timetableComplete(v1)).toBe(true);

    expect(v1.orders[0].estWaitDays).toBe(4);
    expect(v1.orders[0].estTravelDays).toBe(9);
    expect(g.modifyOrder(v1.id, 0, { load: 'full' }).ok).toBe(true);
    expect(v1.orders[0].estWaitDays).toBe(4);
    expect(v1.orders[0].estTravelDays).toBe(9);

    expect(g.setTimetableAutofill(v1.id, true).ok).toBe(true);
    expect(v1.autofillLeft).toBe(2);

    let nextGid = 1;
    joinSharedOrders(g.state, v2, v1, () => nextGid++);
    v1.ttStarted = true;
    v2.ttStarted = true;
    const sp = g.spreadTimetableStart(v1.id);
    expect(sp.ok).toBe(true);
    expect(v1.ttStarted).toBeUndefined();
    expect(v2.ttStarted).toBeUndefined();
  });

  test('P2-1: normaliseOrders preserves estWaitDays/estTravelDays and deep-clones cond', () => {
    const g = flatGame(16);
    const L = coalLine(g);
    const v = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 1, cargoId: 'COAL' }).vehicle;
    const condObj = { v: 'load', cmp: '>', val: 20, to: 0 };
    const res = normaliseOrders(g.state, v, [
      { stationId: L.a.id, estWaitDays: 3, estTravelDays: 7 },
      { cond: condObj },
    ], () => 'train');
    expect(res.ok).toBe(true);
    expect(res.orders[0].estWaitDays).toBe(3);
    expect(res.orders[0].estTravelDays).toBe(7);
    expect(res.orders[1].cond).toEqual(condObj);
    expect(res.orders[1].cond).not.toBe(condObj);
  });
});

// ── 3. Fleet & Industry UI Polish ────────────────────────────────────────────
describe('Wave 24 Fleet & Industry UI Polish', () => {
  test('P0-4 & P2-5: orders.js uses distinct kind-prefixed keys, distinctOrderStations for needs2, and checks lateTicks for resetBtn', () => {
    installFakeDom();
    const g = flatGame(17);
    const L = coalLine(g);
    const v = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 1, cargoId: 'COAL' }).vehicle;
    g.setOrders(v.id, [
      { stationId: L.a.id },
      { depotId: L.depotId, depotAction: 'service' },
      { cond: { v: 'load', cmp: '<', val: 50, to: 0 } },
    ]);
    v.lateDays = null;
    v.lateTicks = 42;

    const app = makeMockApp(g);
    const win = openOrders(app, v.id);
    const rows = win.el.querySelector('.orders').children.slice();
    expect(rows.length).toBe(3);

    // Swap order 1 (depot) and order 2 (cond) at index 1 — kind-prefixed keys prevent row reuse collision
    const firstRowAt1 = rows[1];
    g.setOrders(v.id, [
      { stationId: L.a.id },
      { cond: { v: 'load', cmp: '<', val: 50, to: 0 } },
      { depotId: L.depotId, depotAction: 'service' },
    ]);
    win.onUpdate();
    const rowsAfter = win.el.querySelector('.orders').children.slice();
    expect(rowsAfter.length).toBe(3);
    expect(rowsAfter[1]).not.toBe(firstRowAt1);

    const btns = win.el.querySelectorAll('button');
    const resetBtn = btns.find((b) => b.textContent.includes('Reset'));
    expect(resetBtn).toBeDefined();
    expect(resetBtn.hidden).toBe(false);
  });

  test('P0-5 & P1-8: vehicleDetail shows full telemetry for rival vehicles while gating mutating controls, and displays "On time" for lateDays === 0', () => {
    installFakeDom();
    const g = flatGame(18);
    const L = coalLine(g);
    const v = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' }).vehicle;
    g.setOrders(v.id, [{ stationId: L.a.id, waitDays: 5, travelDays: 10 }, { stationId: L.b.id, waitDays: 5, travelDays: 10 }]);
    v.lateDays = 0;
    v.profitThisYear = 12345;
    v.speed = 60;

    const app = makeMockApp(g);
    const localWin = openVehicleDetail(app, v.id);
    expect(localWin.el.textContent).toContain('On time');

    // Rival vehicle: should still show telemetry (profit & On time) while gating mutating controls
    v.ownerId = 99;
    const rivalWin = openVehicleDetail(app, v.id);
    expect(rivalWin.el.textContent).toContain('On time');
    expect(rivalWin.el.textContent).toContain('12,345');
    const sellBtn = rivalWin.el.querySelectorAll('button').find((b) => b.textContent.trim() === 'Sell');
    expect(!sellBtn || sellBtn.hidden || sellBtn.disabled).toBe(true);
  });

  test('P1-6: supplyChain.js reads dailyRevenue fallback and formats building shortages into human-readable text', () => {
    installFakeDom();
    const g = flatGame(19);
    g.state.supplyChain = {
      stockpiles: { iron_ore: 50, steel: 10 },
      production: { iron_ore: 6, steel: 0 },
      consumption: { iron_ore: 4, coal: 4 },
      dailyRevenue: 4321,
      shortages: [
        { buildingId: 'steel_mill', missing: ['iron_ore', 'coal'] },
        { buildingId: 'concrete_plant', reason: 'no_power' },
      ],
    };
    const app = makeMockApp(g);
    const win = openSupplyChainWindow(app, 'supply');
    const txt = win.el.textContent;
    expect(txt).toContain('4,321');
    expect(txt).toContain('Steel Plant');
    expect(txt).toContain('Iron Ore');
    expect(txt).toContain('Coal');
    expect(txt).toContain('Building Materials Plant');
    expect(txt).toContain('no_power');
  });

  test('P1-7: autoreplace.js clears rule when select is set back to empty string', () => {
    installFakeDom();
    const g = flatGame(20);
    const L = coalLine(g);
    g.state.date.year = 1950;
    g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    expect(g.setAutoreplace('eng_puffer', 'eng_comet').ok).toBe(true);
    expect(g.state.company.autoreplace.eng_puffer).toBe('eng_comet');

    const app = makeMockApp(g);
    const win = openAutoreplace(app);
    const selects = win.el.querySelectorAll('select');
    const ruleSel = selects.find((s) => s.value === 'eng_comet');
    expect(ruleSel).toBeDefined();

    ruleSel.value = '';
    ruleSel.dispatchEvent('change');
    expect(g.state.company.autoreplace?.eng_puffer).toBeUndefined();
  });
});
