/**
 * City Building Catalog UI tests.
 * Verifies:
 *   1. `filterCatalogBuildings` across all 11 categories + `all` and search queries (`stadium`, `solar`, `fire`)
 *   2. `getBuildingThumbnailSvg` returns valid SVG strings for new category buildings and fallback buildings
 *   3. `openBuildingCatalog` renders interactive search/pills/cards and selects buildings into `createCityBuildingTool`
 *   4. `App.prototype.setTool` coordinates `buildingCatalog` with `roadBuilder`, `railBuilder`, and `query`/null
 *
 * Runnable directly via: node tests/buildingCatalogUi.test.js
 */
import assert from 'node:assert/strict';
import { CITY_BUILDINGS, CITY_BUILDING_CATEGORIES } from '../js/config/cityBuildings.js';
import { createCityBuildingTool } from '../js/ui/tools/cityBuilding.js';
import { WindowManager } from '../js/ui/windowManager.js';
import { App } from '../js/ui/app.js';
import {
  CATALOG_CATEGORIES,
  filterCatalogBuildings,
  getBuildingThumbnailSvg,
  openBuildingCatalog,
} from '../js/ui/windows/buildingCatalog.js';

/** Minimal DOM node supporting WindowManager + buildingCatalog DOM interactions. */
class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {
      left: '',
      top: '',
      width: '',
      zIndex: '',
      getPropertyValue: () => '',
    };
    this.dataset = {};
    this.attrs = {};
    this._classes = new Set();
    this._text = '';
    this._html = '';
    this.value = '';
    this.disabled = false;
    this.hidden = false;
    this._listeners = {};
    this._connected = true;
    this.clientWidth = 0;
    this.clientHeight = 0;
    this.offsetWidth = 372;
    this.offsetHeight = 460;
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      contains: (c) => this._classes.has(c),
      toggle: (c, on) => {
        const v = on === undefined ? !this._classes.has(c) : !!on;
        if (v) this._classes.add(c);
        else this._classes.delete(c);
        return v;
      },
    };
  }
  get offsetLeft() { return parseFloat(this.style.left) || 0; }
  get offsetTop() { return parseFloat(this.style.top) || 0; }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get title() { return this.attrs.title || ''; }
  set title(v) { this.attrs.title = String(v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  get firstChild() { return this.children[0] || null; }
  get isConnected() { return this._connected; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { return this.insertBefore(c, null); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c);
    else this.children.splice(i, 0, c);
    c.parentNode = this;
    c._connected = true;
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    c._connected = false;
    return c;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
  closest(sel) {
    for (let x = this; x; x = x.parentNode) {
      if (sel.startsWith('.')) {
        if (x.classList.contains(sel.slice(1))) return x;
      } else if (x.tagName === sel.toUpperCase()) {
        return x;
      }
    }
    return null;
  }
  focus() { globalThis.document.activeElement = this; }
  setPointerCapture() {}
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const visit = (n) => {
      for (const c of n.children) {
        if (sel.startsWith('.') ? c.classList.contains(sel.slice(1)) : c.tagName === sel.toUpperCase()) {
          out.push(c);
        }
        visit(c);
      }
    };
    visit(this);
    return out;
  }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  dispatchEvent(ev) {
    if (!ev.target) ev.target = this;
    if (!ev.preventDefault) ev.preventDefault = () => {};
    if (!ev.stopPropagation) ev.stopPropagation = () => {};
    for (const fn of this._listeners[ev.type] || []) fn(ev);
    return true;
  }
  click() { this.dispatchEvent({ type: 'click', target: this }); }
}

function installDom(width = 1280, height = 800) {
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (t) => new FakeNode(t),
    createTextNode: (s) => {
      const n = new FakeNode('#text');
      n._text = String(s);
      return n;
    },
    activeElement: null,
  };
  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    addEventListener: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  const container = new FakeNode('div');
  container.clientWidth = width;
  container.clientHeight = height;
  return container;
}

// 1. filterCatalogBuildings across all 11 categories & search queries
{
  assert.equal(CATALOG_CATEGORIES.length, 12, 'Expected All + 11 category pills');
  const allRes = filterCatalogBuildings(CITY_BUILDINGS, { category: 'all', query: '' });
  assert.equal(allRes.length, CITY_BUILDINGS.length, 'category=all should return all buildings');

  let categorySum = 0;
  for (const cat of CITY_BUILDING_CATEGORIES) {
    const res = filterCatalogBuildings(CITY_BUILDINGS, { category: cat, query: '' });
    assert.ok(res.length > 0, `Category '${cat}' should have at least 1 building`);
    for (const b of res) {
      if (cat === 'tech_edu') {
        assert.ok(b.category === 'tech_edu' || b.category === 'education', `Unexpected category ${b.category} under tech_edu`);
      } else {
        assert.equal(b.category, cat, `Building ${b.id} should match category ${cat}`);
      }
    }
    categorySum += res.length;
  }
  assert.equal(categorySum, CITY_BUILDINGS.length, 'All 11 categories should partition the entire catalog');

  const stadium = filterCatalogBuildings(CITY_BUILDINGS, { category: 'all', query: 'stadium' });
  assert.ok(stadium.some((b) => b.id === 'stadium'), 'Search "stadium" should match stadium');

  const solar = filterCatalogBuildings(CITY_BUILDINGS, { category: 'all', query: 'solar' });
  assert.ok(solar.some((b) => b.id === 'solar_plant'), 'Search "solar" should match solar_plant');

  const fire = filterCatalogBuildings(CITY_BUILDINGS, { category: 'all', query: 'fire' });
  assert.ok(fire.some((b) => b.id === 'fire_station' || /fire/i.test(b.name)), 'Search "fire" should match a fire building');

  const scoped = filterCatalogBuildings(CITY_BUILDINGS, { category: 'hospitality', query: 'hotel' });
  assert.ok(scoped.length >= 2, 'Hospitality + "hotel" should match hotel buildings');
  assert.ok(scoped.every((b) => b.category === 'hospitality'));
}

// 2. getBuildingThumbnailSvg for new category buildings + fallbacks
{
  const newCategoryIds = [
    'solar_plant', 'wind_turbine', 'recycling_plant',
    'police_hq', 'post_office', 'city_hall',
    'art_museum', 'concert_hall', 'stadium', 'cinema_plaza',
    'boutique_hotel', 'grand_hotel', 'night_market', 'resort_spa',
    'science_lab', 'data_center', 'observatory',
    'university', 'cottage',
  ];
  for (const id of newCategoryIds) {
    const svg = getBuildingThumbnailSvg(id);
    assert.equal(typeof svg, 'string', `Thumbnail for ${id} should be a string`);
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `Thumbnail for ${id} should be valid SVG`);
  }

  // Fallback SVG for building without dedicated vector SVG and unknown id
  const fallbackIndustrial = getBuildingThumbnailSvg('corner_shop');
  assert.ok(fallbackIndustrial.includes('<svg') && fallbackIndustrial.includes('</svg>'), 'Fallback SVG should be valid');
  const fallbackUnknown = getBuildingThumbnailSvg('nonexistent_test_building');
  assert.ok(fallbackUnknown.includes('<svg') && fallbackUnknown.includes('</svg>'), 'Unknown id fallback SVG should be valid');
}

// 3. openBuildingCatalog selects buildings into createCityBuildingTool
{
  const container = installDom();
  const wm = new WindowManager(container);
  const app = {
    wm,
    game: {
      validateBuildingPlacement: () => ({ ok: true }),
      placeCityBuilding: () => ({ ok: true }),
      state: {},
    },
    renderer: { overlay: {} },
    ui: { updateHint: () => {}, refreshToolbar: () => {} },
    tools: {},
    tool: null,
    setTool(id) {
      this.tool = id ? this.tools[id] || null : null;
    },
  };
  const cityTool = createCityBuildingTool(app);
  app.tools.cityBuilding = cityTool;

  const win = openBuildingCatalog(app);
  assert.ok(win, 'openBuildingCatalog should return a FloatingWindow');

  // Search for "stadium" and click the card
  const searchInput = win.body.querySelector('.bc-search');
  assert.ok(searchInput, 'Search input should exist');
  searchInput.value = 'stadium';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });

  const cards = win.body.querySelectorAll('.bc-card');
  assert.ok(cards.length >= 1, 'Search "stadium" should render at least 1 card');
  const stadiumCard = cards.find((c) => c.dataset.id === 'stadium');
  assert.ok(stadiumCard, 'Stadium card should be rendered');

  stadiumCard.click();
  assert.equal(app.tool, cityTool, 'Clicking a card should activate cityBuilding tool');
  assert.equal(cityTool.getBuilding(), 'stadium', 'Clicking stadium card should select stadium in tool');
  assert.ok(stadiumCard.classList.contains('active'), 'Selected card should have active class');

  // Clear search, switch to Hospitality pill, select a rotatable building (grand_hotel or boutique_hotel) and rotate
  searchInput.value = '';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });
  const pills = win.body.querySelectorAll('.bc-pill');
  const hospPill = pills.find((p) => p.dataset.category === 'hospitality');
  assert.ok(hospPill, 'Hospitality pill should exist');
  hospPill.click();

  const hospCards = win.body.querySelectorAll('.bc-card');
  assert.ok(hospCards.length >= 4, 'Hospitality category should show hospitality buildings');
  const hotelCard = hospCards.find((c) => c.dataset.id === 'grand_hotel') || hospCards[0];
  hotelCard.click();
  assert.equal(cityTool.getBuilding(), hotelCard.dataset.id);

  const rotBtn = win.body.querySelector('.bc-rot-btn');
  assert.ok(rotBtn, 'Rotate button should exist');
  const beforeRot = cityTool.getRotation();
  rotBtn.click();
  assert.notEqual(cityTool.getRotation(), beforeRot, 'Clicking Rotate button should toggle rotation');
}

// 4. App.prototype.setTool smart coordination with roadBuilder, railBuilder, buildingCatalog, and query/null
{
  const container = installDom();
  const wm = new WindowManager(container);
  const fakeTool = (id) => ({ id, cancel() {} });
  const app = {
    wm,
    tools: {
      road: fakeTool('road'),
      rail: fakeTool('rail'),
      cityBuilding: fakeTool('cityBuilding'),
      query: fakeTool('query'),
    },
    tool: null,
    renderer: { overlay: { preview: null, catchment: null } },
    refreshSelectionCatchment() {},
    ui: { updateHint() {}, refreshToolbar() {} },
    open(name) {
      return wm.open(name, { title: name, width: 372, anchor: 'top-left', build() {} });
    },
  };

  App.prototype.setTool.call(app, 'road');
  assert.ok(wm.isOpen('roadBuilder'), 'road tool opens roadBuilder');

  App.prototype.setTool.call(app, 'cityBuilding');
  assert.ok(!wm.isOpen('roadBuilder'), 'cityBuilding closes roadBuilder');
  assert.ok(wm.isOpen('buildingCatalog'), 'cityBuilding opens buildingCatalog');
  assert.equal(wm.windows.get('buildingCatalog').shaded, false);

  App.prototype.setTool.call(app, 'query');
  assert.equal(wm.windows.get('buildingCatalog').shaded, true, 'query auto-shades buildingCatalog');

  App.prototype.setTool.call(app, 'cityBuilding');
  assert.equal(wm.windows.get('buildingCatalog').shaded, false, 'cityBuilding unshades buildingCatalog');

  App.prototype.setTool.call(app, 'rail');
  assert.ok(!wm.isOpen('buildingCatalog'), 'rail tool closes buildingCatalog');
  assert.ok(wm.isOpen('railBuilder'), 'rail tool opens railBuilder');

  App.prototype.setTool.call(app, 'cityBuilding');
  assert.ok(!wm.isOpen('railBuilder'), 'cityBuilding closes railBuilder');
  assert.ok(wm.isOpen('buildingCatalog'), 'cityBuilding re-opens buildingCatalog');

  App.prototype.setTool.call(app, null);
  assert.equal(wm.windows.get('buildingCatalog').shaded, true, 'null tool auto-shades buildingCatalog');
}

console.log('ALL buildingCatalogUi tests passed!');
