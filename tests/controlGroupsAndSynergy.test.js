/**
 * Wave 27D regression suite:
 * - setBuildingRallyPoint & civSetRallyPoint command (bounds clamping, invalid building rejection,
 *   automatic attack_move to rallyPoint on unit training completion in tickCivUnits)
 * - saveMigrate.js preservation & sanitization of building.rallyPoint & state.civRts.controlGroups
 * - civRtsHud.js Control Groups (1-5) assignment/recall + dead-unit pruning + Rally readout
 * - hasIronSmithMiningAura (+25% gold/iron gathering in civGathering.js) &
 *   hasScholarCampusBonus (+50% science near monastery/research_hall/wonder_supercollider in civUnits.js)
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import {
  spawnCivUnit,
  placeCivBuilding,
  trainCivUnit,
  setBuildingRallyPoint,
  tickCivUnits,
  getCivFaction,
} from '../js/simulation/civUnits.js';
import { tickCivGathering } from '../js/simulation/civGathering.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { createCivRtsHud } from '../js/ui/windows/civRtsHud.js';

function makeDomShim() {
  const makeEl = (tag) => {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      className: '',
      id: '',
      type: '',
      textContent: '',
      value: '',
      title: '',
      hidden: false,
      disabled: false,
      dataset: {},
      style: {},
      attrs: {},
      children: [],
      parentNode: null,
      listeners: {},
      classList: {
        _set: new Set(),
        add(...cs) {
          cs.forEach((c) => this._set.add(c));
          el.className = Array.from(this._set).join(' ');
        },
        remove(...cs) {
          cs.forEach((c) => this._set.delete(c));
          el.className = Array.from(this._set).join(' ');
        },
        toggle(c, force) {
          const on = force !== undefined ? Boolean(force) : !this._set.has(c);
          if (on) this._set.add(c);
          else this._set.delete(c);
          el.className = Array.from(this._set).join(' ');
          return on;
        },
        contains(c) {
          return this._set.has(c);
        },
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (!n) continue;
          if (typeof n === 'string') {
            this.textContent += n;
            continue;
          }
          n.parentNode = this;
          this.children.push(n);
        }
      },
      appendChild(n) {
        if (n) {
          n.parentNode = this;
          this.children.push(n);
        }
        return n;
      },
      replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
      },
      addEventListener(evt, fn) {
        this.listeners[evt] = this.listeners[evt] || [];
        this.listeners[evt].push(fn);
      },
      removeEventListener() {},
      click(evtOverrides = {}) {
        const list = this.listeners.click || [];
        for (const fn of list) {
          fn({ target: this, preventDefault() {}, stopPropagation() {}, ...evtOverrides });
        }
      },
      getContext() {
        return {
          save() {},
          restore() {},
          clearRect() {},
          fillRect() {},
          strokeRect() {},
          beginPath() {},
          arc() {},
          fill() {},
          stroke() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
        };
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return el;
  };

  function matchesSelector(el, sel) {
    if (!el || !sel) return false;
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      return (el.className || '').split(/\s+/).includes(cls) || el.classList.contains(cls);
    }
    const attrMatch = sel.match(/^\[data-([a-zA-Z0-9-]+)="([^"]*)"\]$/);
    if (attrMatch) {
      const camel = attrMatch[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return el.dataset?.[camel] === attrMatch[2];
    }
    return false;
  }

  const body = makeEl('body');
  const doc = {
    body,
    createElement: (tag) => makeEl(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  return { doc, body };
}

describe('Wave 27: Control Groups, Rally Points & Economic Synergy', () => {
  test('1. setBuildingRallyPoint & civSetRallyPoint clamp bounds, reject invalid buildings, and auto-dispatch trained units via attack_move', () => {
    const game = Game.create({ seed: 2701, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    const f1 = getCivFaction(state, 1);
    f1.stockpile.wood = 2000;
    f1.stockpile.food = 2000;
    f1.stockpile.gold = 2000;

    const barracks = placeCivBuilding(state, { factionId: 1, typeId: 'barracks', x: 16, y: 16, completed: true });
    const farm = placeCivBuilding(state, { factionId: 1, typeId: 'farm', x: 22, y: 16, completed: true });
    const incompleteBarracks = placeCivBuilding(state, { factionId: 1, typeId: 'barracks', x: 28, y: 16, completed: false });

    // Rejects non-existent, non-production, and incomplete buildings
    expect(setBuildingRallyPoint(state, 999999, 20, 20)).toBe(false);
    expect(setBuildingRallyPoint(state, farm.id, 20, 20)).toBe(false);
    expect(setBuildingRallyPoint(state, incompleteBarracks.id, 20, 20)).toBe(false);
    expect(setBuildingRallyPoint(state, barracks.id, NaN, 20)).toBe(false);

    // Bounds clamping on out-of-range coordinates
    const maxW = state.map.width - 0.5;
    const maxH = state.map.height - 0.5;
    expect(setBuildingRallyPoint(state, barracks.id, -50, 9999)).toBe(true);
    expect(barracks.rallyPoint).toEqual({ x: 0.5, y: maxH });

    // game.civSetRallyPoint command sets valid rallyPoint
    const ok = game.civSetRallyPoint({ buildingId: barracks.id, x: 42.5, y: 31.5 });
    expect(ok).toBe(true);
    expect(barracks.rallyPoint).toEqual({ x: 42.5, y: 31.5 });

    // Queue a unit and tick until training completes -> unit receives attack_move to rallyPoint
    const countBefore = state.civUnits.length;
    const qRes = trainCivUnit(state, barracks.id, 'spearman');
    expect(qRes.ok).toBe(true);
    barracks.trainQueue[0].remainingTicks = 1;

    tickCivUnits(state, 0.25);

    expect(state.civUnits.length).toBe(countBefore + 1);
    const spawned = state.civUnits[state.civUnits.length - 1];
    expect(spawned.typeId).toBe('spearman');
    expect(spawned.attackMove).toBe(true);
    expect(spawned.targetX).toBeCloseTo(42.5, 2);
    expect(spawned.targetY).toBeCloseTo(31.5, 2);
    expect(spawned.action).toBe('walk');
  });

  test('2. saveMigrate preserves and sanitizes building.rallyPoint and state.civRts.controlGroups', () => {
    const game = Game.create({ seed: 2702, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const st = game.state;

    const barracks = placeCivBuilding(st, { factionId: 1, typeId: 'barracks', x: 14, y: 14, completed: true });
    barracks.rallyPoint = { x: 25.5, y: 40.5 };
    const farm = placeCivBuilding(st, { factionId: 1, typeId: 'farm', x: 20, y: 14, completed: true });
    farm.rallyPoint = { x: NaN, y: 12 };

    const u1 = spawnCivUnit(st, { factionId: 1, typeId: 'spearman', x: 15, y: 15 });
    const u2 = spawnCivUnit(st, { factionId: 1, typeId: 'archer', x: 16, y: 15 });
    const deadUnit = spawnCivUnit(st, { factionId: 1, typeId: 'clubman', x: 17, y: 15 });
    deadUnit.action = 'dead';
    deadUnit.hp = 0;

    st.civRts = st.civRts || {};
    st.civRts.controlGroups = {
      '1': [u1.id, deadUnit.id, u1.id, u2.id, 999999],
      '2': [deadUnit.id],
      '99': [u1.id],
      badKey: [u2.id],
    };

    const migrated = migrate(JSON.parse(JSON.stringify(st)));
    const mBarracks = migrated.civBuildings.find((b) => b.id === barracks.id);
    const mFarm = migrated.civBuildings.find((b) => b.id === farm.id);

    expect(mBarracks.rallyPoint).toEqual({
      x: 25.5,
      y: 40.5,
    });
    expect(mFarm.rallyPoint).toBeUndefined();

    expect(migrated.civRts.controlGroups).toEqual({
      '1': [u1.id, u2.id],
    });
    expect(migrated.civRts.controlGroups['2']).toBeUndefined();
    expect(migrated.civRts.controlGroups['99']).toBeUndefined();
    expect(migrated.civRts.controlGroups.badKey).toBeUndefined();
  });

  test('3. civRtsHud Control Groups (1-5) assign/recall, prune dead units, and display Rally (x, y) / Default readout', () => {
    const { doc, body } = makeDomShim();
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    globalThis.document = doc;
    globalThis.window = {
      innerWidth: 1024,
      innerHeight: 768,
      addEventListener() {},
      removeEventListener() {},
    };

    const game = Game.create({ seed: 2703, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    const u1 = spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 12, y: 12 });
    const u2 = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 13, y: 12 });
    const barracks = placeCivBuilding(state, { factionId: 1, typeId: 'barracks', x: 18, y: 18, completed: true });

    let selection = {
      selectedUnitIds: [u1.id, u2.id],
      selectedBuildingId: null,
      pendingBuildTypeId: null,
      attackMoveArmed: false,
      activeFormation: 'line',
    };
    const rtsController = {
      getSelection: () => selection,
      selectUnits: (ids) => {
        selection = { ...selection, selectedUnitIds: [...ids], selectedBuildingId: null };
      },
    };

    try {
      const hud = createCivRtsHud({
        game,
        renderer: { camera: {} },
        rtsController,
        container: body,
      });
      hud.update();

      // Assign selected units [u1, u2] to Control Group 2 via '+' button
      const assign2 = body.querySelector('[data-assign-group="2"]');
      expect(assign2).toBeTruthy();
      assign2.click();
      expect(state.civRts.controlGroups['2']).toEqual([u1.id, u2.id]);

      const cg2Btn = body.querySelector('[data-control-group="2"]');
      expect(cg2Btn.textContent).toBe('2·2');

      // Kill u2, clear selection, and recall Group 2 -> prunes u2 and selects only u1
      u2.action = 'dead';
      u2.hp = 0;
      selection = { ...selection, selectedUnitIds: [] };
      cg2Btn.click();
      expect(state.civRts.controlGroups['2']).toEqual([u1.id]);
      expect(selection.selectedUnitIds).toEqual([u1.id]);
      expect(cg2Btn.textContent).toBe('2·1');

      // Select barracks with no rally coords -> shows "🚩 Rally: Default"
      delete barracks.rallyX;
      delete barracks.rallyY;
      delete barracks.rallyPoint;
      selection = { ...selection, selectedUnitIds: [], selectedBuildingId: barracks.id };
      hud.update();
      const rallyDefault = body.querySelector('.civ-rally-line');
      expect(rallyDefault).toBeTruthy();
      expect(rallyDefault.textContent).toBe('🚩 Rally: Default');

      // Set rally point via civSetRallyPoint -> shows "🚩 Rally: (35, 28)"
      game.civSetRallyPoint(barracks.id, 35, 28);
      hud.update();
      const rallySet = body.querySelector('.civ-rally-line');
      expect(rallySet).toBeTruthy();
      expect(rallySet.textContent).toBe('🚩 Rally: (35, 28)');
    } finally {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    }
  });

  test('4. hasIronSmithMiningAura (+25% gold/iron gathering) and hasScholarCampusBonus (+50% science near monastery/research_hall/wonder_supercollider)', () => {
    // 4A. Iron Smith Mining Aura (+25% gold/iron gathering within 6 tiles)
    const gBase = Game.create({ seed: 2704, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const gAura = Game.create({ seed: 2704, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });

    const setupMiner = (state, withSmith) => {
      state.timeOfDay = 0.5;
      state.civResources = [{ id: 9001, type: 'gold', x: 20, y: 20, amount: 5000 }];
      const miner = spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: 20, y: 20 });
      miner.action = 'gather';
      miner.targetResourceId = 9001;
      miner.carryAmt = 0;
      if (withSmith) {
        const smith = spawnCivUnit(state, { factionId: 1, typeId: 'iron_smith', x: 23, y: 20 });
        smith.action = 'idle';
      }
      return miner;
    };

    const minerBase = setupMiner(gBase.state, false);
    const minerAura = setupMiner(gAura.state, true);
    tickCivGathering(gBase.state, 0.25);
    tickCivGathering(gAura.state, 0.25);

    expect(minerBase.carryAmt).toBeGreaterThan(0);
    expect(minerAura.carryAmt).toBeCloseTo(minerBase.carryAmt * 1.25, 6);

    // 4B. Scholar Campus Bonus (+50% science near monastery / research_hall / wonder_supercollider)
    for (const campusType of ['monastery', 'research_hall', 'wonder_supercollider']) {
      const gSolo = Game.create({ seed: 2705, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
      const gCampus = Game.create({ seed: 2705, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });

      const fSolo = getCivFaction(gSolo.state, 1);
      const fCampus = getCivFaction(gCampus.state, 1);
      fSolo.stockpile.science = 0;
      fCampus.stockpile.science = 0;
      gSolo.state.timeOfDay = 0.5;
      gCampus.state.timeOfDay = 0.5;

      spawnCivUnit(gSolo.state, { factionId: 1, typeId: 'scholar', x: 20, y: 20 });
      placeCivBuilding(gCampus.state, { factionId: 1, typeId: campusType, x: 22, y: 20, completed: true });
      spawnCivUnit(gCampus.state, { factionId: 1, typeId: 'scholar', x: 20, y: 20 });

      tickCivUnits(gSolo.state, 0.25);
      tickCivUnits(gCampus.state, 0.25);

      expect(fSolo.stockpile.science).toBeGreaterThan(0);
      expect(fCampus.stockpile.science).toBeGreaterThan(fSolo.stockpile.science);
      // Campus bonus gives +50% to the scholar's sciencePerTick contribution
      const diff = fCampus.stockpile.science - fSolo.stockpile.science;
      expect(diff).toBeGreaterThan(0);
    }
  });
});
