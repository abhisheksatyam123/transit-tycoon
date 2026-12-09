/**
 * R6 citizen consumption (Workers & Resources style): residents consume food and goods from
 * shops within reach; satisfaction feeds happiness. Opt-in `citizenNeeds` setting.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import { ensureSupplyChain } from '../js/simulation/supplyChain.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import {
  needsEnabled,
  updateCitizenNeeds,
  shopAcceptsResource,
  creditShop,
  findShopsNear,
  findShopNear,
  townNeedsScore,
  cityNeedsScore,
  SHOP_RADIUS,
  SHOP_CAP,
  FOOD_PER_100,
  GOODS_PER_100,
} from '../js/simulation/citizenNeeds.js';
import { updateMonthly } from '../js/simulation/loco/townManager.js';
import { openTown } from '../js/ui/windows/town.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const COTTAGE = 'cottage';           // pop 18 -> 1 food, 1 goods a month
const TOWNHOUSE = 'townhouse';       // pop 42 -> 2 food, 1 goods a month
const MIDRISE = 'midrise_apts';      // pop 140 -> 6 food, 4 goods a month
const SHOP = 'corner_shop';          // commercial 1x1, stocks 100 units per resource

/** Flat map, no towns, a road along y=22 (1-tall buildings sit on y=21); optional settings. */
function setup({ on = true, physical = true } = {}) {
  const g = flatGame(42);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  if (on) setSetting(g.state, 'citizenNeeds', true);
  if (physical) setSetting(g.state, 'physicalResources', true);
  return g;
}

function place(g, id, x, y) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0);
  expect(r.ok).toBe(true);
  return r.building;
}

function demand(pop, per100) {
  return Math.round((pop * per100) / 100);
}

/** Historical (setting off) overall happiness formula, for the byte-identical check. */
function legacyOverall(r) {
  const v = r.health * 0.25 + r.education * 0.20 + r.recreation * 0.15 + r.environment * 0.25 + r.traffic * 0.15 + (r.taxes || 0);
  return Math.max(0, Math.min(100, Math.round(v)));
}

describe('citizen needs: setting', () => {
  test('(1) off: no state.citizenNeeds, no shop storage, happiness is the historical formula', () => {
    const a = setup({ on: false });
    const resA = place(a, MIDRISE, 14, 21);
    const shopA = place(a, SHOP, 17, 21);
    expect(needsEnabled(a.state)).toBe(false);
    expect(updateCitizenNeeds(a.state)).toBe(null);
    expect(a.state.citizenNeeds).toBeUndefined();
    // freight hooks refuse to touch storage while the setting is off
    expect(creditShop(a.state, shopA, 'packaged_food', 40)).toBe(0);
    expect(shopA.storage).toBeUndefined();
    expect(shopAcceptsResource(a.state, shopA, 'packaged_food')).toBe(false);

    const b = setup({ on: false });
    place(b, MIDRISE, 14, 21);
    place(b, SHOP, 17, 21);

    const ha = computeCityHappiness(a.state, { force: true });
    const hb = computeCityHappiness(b.state, { force: true });
    expect(ha).toEqual(hb);
    expect('needs' in ha).toBe(false);
    expect(ha.overall).toBe(legacyOverall(ha));
    expect(a.state.cityBuildings.find((x) => x.id === resA.id).storage).toBeUndefined();
  });

  test('(2) on before the first monthly pass: needs counts as 100 (no penalty at game start)', () => {
    const g = setup();
    place(g, MIDRISE, 14, 21);
    const h = computeCityHappiness(g.state, { force: true });
    expect(h.needs).toBe(100);
    expect(cityNeedsScore(g.state)).toBe(100);
    expect(townNeedsScore(g.state, 1)).toBe(100);
  });
});

describe('citizen needs: consumption', () => {
  test('(3) a stocked shop in reach satisfies a residence and loses exactly the demand', () => {
    const g = setup();
    const res = place(g, MIDRISE, 14, 21);
    const shop = place(g, SHOP, 17, 21);
    expect(creditShop(g.state, shop, 'packaged_food', 50)).toBe(50);
    expect(creditShop(g.state, shop, 'consumer_goods', 50)).toBe(50);

    const rec = updateCitizenNeeds(g.state);
    expect(rec).toBe(g.state.citizenNeeds);
    expect(rec.food.demand).toBe(demand(140, FOOD_PER_100)); // 6
    expect(rec.food.supplied).toBe(6);
    expect(rec.goods.demand).toBe(demand(140, GOODS_PER_100)); // 4
    expect(rec.goods.supplied).toBe(4);
    expect(rec.byBuilding[String(res.id)]).toEqual({ food: 1, goods: 1 });
    expect(rec.byTown).toEqual({});
    expect(shop.storage.packaged_food).toBe(50 - 6);
    expect(shop.storage.consumer_goods).toBe(50 - 4);
    expect(typeof rec.year).toBe('number');
    expect(typeof rec.month).toBe('number');
  });

  test('(4) no shop: satisfaction 0 and happiness lower than with a stocked shop', () => {
    const withShop = setup();
    const resShop = place(withShop, MIDRISE, 14, 21);
    const shop = place(withShop, SHOP, 17, 21);
    creditShop(withShop.state, shop, 'packaged_food', 100);
    creditShop(withShop.state, shop, 'consumer_goods', 100);
    updateCitizenNeeds(withShop.state);
    expect(withShop.state.citizenNeeds.byBuilding[String(resShop.id)]).toEqual({ food: 1, goods: 1 });
    const happy = computeCityHappiness(withShop.state, { force: true });

    const noShop = setup();
    const resBare = place(noShop, MIDRISE, 14, 21);
    updateCitizenNeeds(noShop.state);
    expect(noShop.state.citizenNeeds.byBuilding[String(resBare.id)]).toEqual({ food: 0, goods: 0 });
    const sad = computeCityHappiness(noShop.state, { force: true });

    expect(sad.overall).toBeLessThan(happy.overall);
    expect(happy.needs).toBe(100);
    expect(sad.needs).toBe(0);
  });

  test('(5) a shop outside SHOP_RADIUS is not used and keeps its stock', () => {
    const g = setup();
    place(g, COTTAGE, 15, 21);
    const far = place(g, SHOP, 15 + SHOP_RADIUS + 2, 21);
    expect(creditShop(g.state, far, 'packaged_food', 100)).toBe(100);
    expect(creditShop(g.state, far, 'consumer_goods', 100)).toBe(100);

    const rec = updateCitizenNeeds(g.state);
    expect(rec.food.supplied).toBe(0);
    expect(rec.goods.supplied).toBe(0);
    expect(far.storage.packaged_food).toBe(100);
    expect(far.storage.consumer_goods).toBe(100);
    expect(Object.values(rec.byBuilding)[0]).toEqual({ food: 0, goods: 0 });
  });

  test('(6) nearest shop is drained first, the far one only covers the rest', () => {
    const g = setup();
    place(g, TOWNHOUSE, 15, 21); // 2 food, 1 goods a month
    const near = place(g, SHOP, 17, 21);
    const far = place(g, SHOP, 20, 21);
    expect(creditShop(g.state, near, 'packaged_food', 1)).toBe(1);
    expect(creditShop(g.state, far, 'packaged_food', 100)).toBe(100);
    expect(creditShop(g.state, far, 'consumer_goods', 100)).toBe(100);
    // findShopsNear returns them nearest first (same point, distance ties by id)
    expect(findShopsNear(g.state, 15, 21, 'packaged_food').map((b) => b.id)).toEqual([near.id, far.id]);

    const rec = updateCitizenNeeds(g.state);
    expect(rec.food.demand).toBe(demand(42, FOOD_PER_100)); // 2
    expect(rec.food.supplied).toBe(2);
    expect(near.storage.packaged_food).toBe(0);   // drained first
    expect(far.storage.packaged_food).toBe(99);   // one unit to finish the demand
    expect(far.storage.consumer_goods).toBe(99);  // nearest had no goods
    expect(Object.values(rec.byBuilding)[0]).toEqual({ food: 1, goods: 1 });
  });

  test('(7) physicalResources off: shops draw from the global stockpile, no shop storage', () => {
    const g = setup({ physical: false });
    const house = place(g, COTTAGE, 15, 21);
    const shop = place(g, SHOP, 17, 21);
    const sc = ensureSupplyChain(g.state);
    sc.stockpile.packaged_food = 10;

    let rec = updateCitizenNeeds(g.state);
    expect(rec.byBuilding[String(house.id)]).toEqual({ food: 1, goods: 0 });
    expect(sc.stockpile.packaged_food).toBe(9);
    expect(shop.storage).toBeUndefined();

    rec = updateCitizenNeeds(g.state); // the same stockpile serves every shop
    expect(rec.food.supplied).toBe(1);
    expect(sc.stockpile.packaged_food).toBe(8);
  });

  test('(8) monthly hook: townManager.updateMonthly fills state.citizenNeeds when on only', () => {
    const g = setup();
    place(g, MIDRISE, 14, 21);
    const shop = place(g, SHOP, 17, 21);
    creditShop(g.state, shop, 'packaged_food', 50);
    creditShop(g.state, shop, 'consumer_goods', 50);
    updateMonthly({ state: g.state });
    expect(g.state.citizenNeeds).toBeDefined();
    expect(g.state.citizenNeeds.food.supplied).toBe(6);
    expect(g.state.citizenNeeds.goods.supplied).toBe(4);

    const off = setup({ on: false });
    place(off, MIDRISE, 14, 21);
    updateMonthly({ state: off.state });
    expect(off.state.citizenNeeds).toBeUndefined();
  });
});

describe('citizen needs: shops and freight hooks', () => {
  test('(9) creditShop caps at SHOP_CAP and only accepts shop resources for shops', () => {
    const g = setup();
    place(g, COTTAGE, 14, 21);
    const shop = place(g, SHOP, 17, 21);
    expect(creditShop(g.state, shop, 'packaged_food', 250)).toBe(SHOP_CAP);
    expect(shop.storage.packaged_food).toBe(SHOP_CAP);
    expect(creditShop(g.state, shop, 'consumer_goods', 10)).toBe(10);
    expect(creditShop(g.state, shop, 'packaged_food', 10)).toBe(0);
    expect(creditShop(g.state, shop, 'packaged_food', -5)).toBe(0);
    expect(creditShop(g.state, shop, 'steel', 5)).toBe(0);
    expect(shop.storage.steel).toBeUndefined();
    expect(shopAcceptsResource(g.state, shop, 'consumer_goods')).toBe(true);
    expect(shopAcceptsResource(g.state, shop, 'steel')).toBe(false);
    // the freight-bridge helper skips a full shop and finds the one with room
    expect(findShopNear(g.state, 17, 21, 'packaged_food')).toBe(null); // only shop, full
    expect(findShopNear(g.state, 17, 21, 'consumer_goods')).toBe(shop);

    const house = g.state.cityBuildings.find((b) => b.buildingId === COTTAGE);
    expect(shopAcceptsResource(g.state, house, 'packaged_food')).toBe(false);
    expect(creditShop(g.state, house, 'packaged_food', 5)).toBe(0);

    // physical resources off: no per-shop storage at all
    const plain = setup({ physical: false });
    const plainShop = place(plain, SHOP, 17, 21);
    expect(shopAcceptsResource(plain.state, plainShop, 'packaged_food')).toBe(false);
    expect(creditShop(plain.state, plainShop, 'packaged_food', 5)).toBe(0);
    expect(plainShop.storage).toBeUndefined();
  });
});

describe('citizen needs: towns and happiness', () => {
  test('(10) a town population is a source; byTown keeps food and goods satisfaction apart', () => {
    const g = setup();
    g.state.towns = [{ id: 7, name: 'Northfield', x: 20, y: 20, population: 500, houses: [], hist: [] }];
    const shop = place(g, SHOP, 21, 21);
    expect(creditShop(g.state, shop, 'packaged_food', 100)).toBe(100); // food covered, goods missing

    const rec = updateCitizenNeeds(g.state);
    expect(rec.food.demand).toBe(demand(500, FOOD_PER_100)); // 20
    expect(rec.goods.demand).toBe(demand(500, GOODS_PER_100)); // 15
    expect(rec.byBuilding).toEqual({});
    expect(rec.byTown['7']).toEqual({ food: 1, goods: 0 });
    expect(townNeedsScore(g.state, 7)).toBe(50);
    expect(cityNeedsScore(g.state)).toBe(50);

    const partial = computeCityHappiness(g.state, { force: true });
    expect(partial.townScores[0].needs).toBe(50);
    expect(partial.needs).toBe(50);

    // a fully stocked good too lifts the town to 100
    expect(creditShop(g.state, shop, 'consumer_goods', 100)).toBe(100);
    updateCitizenNeeds(g.state);
    expect(computeCityHappiness(g.state, { force: true }).townScores[0].needs).toBe(100);
  });

  test('(11) the happiness cache is invalidated by a new monthly needs record', () => {
    const g = setup();
    place(g, MIDRISE, 14, 21);
    const before = computeCityHappiness(g.state); // cached under needsRef = null
    expect(before.needs).toBe(100);
    updateCitizenNeeds(g.state); // no shop -> needs 0, new record object
    const after = computeCityHappiness(g.state); // same tick/bucket, must not serve stale
    expect(after.needs).toBe(0);
    expect(after.overall).toBeLessThan(before.overall);
  });
});

/** Minimal DOM mock for mounting the town window (same shape as tests/cityFeedbackUi.test.js). */
function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    style: {},
    dataset: {},
    parentNode: null,
    children,
    listeners,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const on = force === undefined ? !classes.has(c) : Boolean(force);
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    appendChild(ch) {
      if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); }
      return ch;
    },
    append(...items) {
      for (const it of items) if (it && typeof it === 'object') { it.parentNode = node; children.push(it); }
    },
    insertBefore(ch, ref) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, ch); else children.push(ch);
      }
      return ch;
    },
    replaceChildren(...items) { children.length = 0; node.append(...items); },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) children.splice(i, 1);
    },
    getContext() {
      return {
        setTransform() {}, clearRect() {}, fillText() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, measureText: () => ({ width: 20 }),
      };
    },
  });
  Object.defineProperty(node, 'firstChild', { get() { return children[0] || null; } });
  return node;
}

/** Mount openTown with a mock app; returns the key/value rows of the main grid. */
function townWindowRows({ settings, citizenNeeds }) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  class MockNode {}
  globalThis.Node = MockNode;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => Object.assign(new MockNode(), { nodeType: 3, textContent: String(t) }),
    getElementById: () => null,
  };
  try {
    const town = {
      id: 1, name: 'Oldtown', x: 4, y: 4, population: 500, houses: [{ x: 4, y: 4 }], hist: [],
      passengersLastMonth: 10, passengersTransported: 0, goodsDelivered: 0, buildSpeed: 1,
    };
    const state = {
      settings, editor: false, date: { year: 1950, month: 0 }, cityBuildings: [],
      map: { width: 16, height: 16, tiles: [] }, mapgen: { climate: 'temperate' },
      company: { money: 100000 }, towns: [town], citizenNeeds,
    };
    const body = makeMockEl('div');
    const win = { setTitle() {}, close() {} };
    const app = {
      findTown: (id) => (id === town.id ? town : null),
      centerOn() {},
      exec() { return true; },
      game: {
        state,
        townAction() { return { ok: true }; },
        setTownText() { return { ok: true }; },
        expandTown() { return { ok: true }; },
        deleteTown() { return { ok: true }; },
      },
      wm: { open(_id, opts) { const refresh = opts.build(body, win); refresh(); return { body, refresh }; } },
    };
    openTown(app, 1);
    const grid = body.children.find((c) => c.className === 'kv-grid');
    const cells = grid.children.filter((c) => !c.className || !c.className.includes('town-manual-cta'));
    const rows = {};
    for (let i = 0; i < cells.length; i += 2) rows[cells[i].textContent] = cells[i + 1].textContent;
    return rows;
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

describe('citizen needs: town window', () => {
  test('(12) Needs row appears only when the setting is on and shows food and goods', () => {
    const off = townWindowRows({ settings: {} });
    expect(off['Needs']).toBeUndefined();
    expect(off['Growth']).toBeDefined();

    const on = townWindowRows({
      settings: { citizenNeeds: true },
      citizenNeeds: { year: 1950, month: 0, food: {}, goods: {}, byBuilding: {}, byTown: { 1: { food: 0.82, goods: 0.4 } } },
    });
    expect(on['Needs']).toBe('Food 82% · Goods 40%');

    const pending = townWindowRows({ settings: { citizenNeeds: true } });
    expect(pending['Needs']).toBe('—');
  });
});

describe('citizen needs: save and determinism', () => {
  test('(13) state.citizenNeeds is plain JSON and survives a save/load round trip', () => {
    const g = setup();
    g.state.towns = [{ id: 3, name: 'T', x: 20, y: 20, population: 300, houses: [], hist: [] }];
    place(g, MIDRISE, 14, 21);
    const shop = place(g, SHOP, 17, 21);
    creditShop(g.state, shop, 'packaged_food', 40);
    creditShop(g.state, shop, 'consumer_goods', 20);
    updateCitizenNeeds(g.state);
    const rec = g.state.citizenNeeds;

    const back = parseState(serializeState(g.state));
    expect(back.citizenNeeds).toEqual(rec);
    expect(townNeedsScore(back, 3)).toBe(townNeedsScore(g.state, 3));
    expect(computeCityHappiness(back, { force: true }).overall)
      .toBe(computeCityHappiness(g.state, { force: true }).overall);
  });

  test('(14) two identical runs produce identical needs and happiness', () => {
    const build = () => {
      const g = setup();
      g.state.towns = [{ id: 5, name: 'T', x: 22, y: 20, population: 400, houses: [], hist: [] }];
      place(g, MIDRISE, 14, 21);
      const a = place(g, SHOP, 17, 21);
      const b = place(g, SHOP, 24, 21);
      creditShop(g.state, a, 'packaged_food', 7);
      creditShop(g.state, b, 'packaged_food', 30);
      creditShop(g.state, b, 'consumer_goods', 12);
      updateCitizenNeeds(g.state);
      return { needs: JSON.stringify(g.state.citizenNeeds), happiness: JSON.stringify(computeCityHappiness(g.state, { force: true })) };
    };
    const one = build();
    const two = build();
    expect(one.needs).toBe(two.needs);
    expect(one.happiness).toBe(two.happiness);
  });
});
