/** Differential test: friendlyQueries.js against the spatial-hash queries it replaces, with mid-tick deaths. */
import { test, expect } from 'bun:test';
import { CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import { createCivSpatialHash, rebuildCivSpatialHash, queryUnitsInRadius } from '../js/simulation/civ/units/civSpatialHash.js';
import { createFactionGrid, rebuildFactionGrid } from '../js/simulation/civ/units/factionGrid.js';
import {
  createFriendlyQueries, rebuildFriendlyQueries, collectAuraUnits, localLine, nearestLineFighter, threatsAround,
} from '../js/simulation/civ/units/friendlyQueries.js';

const attack = (o) => Number(CIV_UNIT_BY_ID[o.typeId]?.attack) || 0;

/* The predicates as they were in civCombat.js. */
const oldSupported = (u) => (o) => o && o.id !== u.id && o.factionId === u.factionId && o.action !== 'dead' &&
  o.insideBuildingId == null && Number(o.maxHp) > 0 && o.typeId !== 'shaman' && attack(o) > 0;
const oldIndependent = (u) => (o) => o && o.id !== u.id && o.factionId === u.factionId && o.action !== 'dead' &&
  o.insideBuildingId == null && o.embarkedIn == null && o.action !== 'riding' && o.role !== 'civilian' &&
  o.typeId !== 'shaman' && o.typeId !== 'chieftain' && Number(o.maxHp) > 0 && attack(o) > 0 && o.guardChiefId == null;

function oldLine(hash, u, predicate, buildingTargets) {
  const fighters = queryUnitsInRadius(hash, u.x, u.y, 10, predicate);
  if (!fighters.length) return null;
  const engaged = fighters.filter((f) => f.targetUnitId != null || (buildingTargets && f.targetBuildingId != null) ||
    f.action === 'attack' || (Number(f.hp) || 0) < (Number(f.maxHp) || 0));
  const line = engaged.length ? engaged : fighters;
  let cx = 0, cy = 0;
  for (const f of line) { cx += f.x; cy += f.y; }
  return { x: cx / line.length, y: cy / line.length };
}

function oldFar(units, u) {
  let far = null, nearD2 = Infinity;
  for (const o of units) {
    if (!oldIndependent(u)(o)) continue;
    const dx = o.x - u.x, dy = o.y - u.y, d2 = dx * dx + dy * dy;
    if (d2 < nearD2 || (d2 === nearD2 && o.id < far.id)) { far = o; nearD2 = d2; }
  }
  return far;
}

/** mulberry32: full-mantissa coordinates, so a changed visiting order changes the bits of a centroid. */
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (((t ^ (t >>> 14)) >>> 0) + 0.1) / 4294967297;
};

const TYPES = ['clubman', 'clubman', 'spearman', 'archer', 'chieftain', 'shaman', 'general', 'villager', 'supply_wagon', 'war_elephant'];

function randomUnits(r, count, span, farChance) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const units = [];
  for (let i = 0; i < count; i++) {
    const typeId = pick(TYPES);
    // Exact cell borders and exact distances are common on purpose.
    const coord = () => (r() < farChance ? 6000 + r() * 4 : r() < 0.15 ? Math.floor(r() * span / 2) * 2 : r() * span);
    units.push({
      id: i + 1, typeId, factionId: 1 + Math.floor(r() * 3), role: typeId === 'villager' ? 'civilian' : 'military',
      x: coord(), y: coord(), maxHp: r() < 0.03 ? 0 : 40, hp: r() < 0.05 ? 0 : r() < 0.5 ? 40 : 1 + r() * 39,
      action: pick(['idle', 'walk', 'attack', 'idle', 'walk', 'dead', 'riding']),
      targetUnitId: r() < 0.1 ? 1 : null, targetBuildingId: r() < 0.1 ? 1 : null,
      guardChiefId: r() < 0.2 ? 1 : null, insideBuildingId: r() < 0.06 ? 7 : null, embarkedIn: r() < 0.03 ? 8 : null,
    });
  }
  return units;
}

/** What can happen between two queries of one tick. */
function mutate(r, units) {
  for (const u of units) {
    const roll = r();
    if (u.insideBuildingId != null && roll < 0.3) { u.insideBuildingId = null; u.x = r() * 40; u.action = 'idle'; }
    else if (roll < 0.05) { u.hp = 0; u.action = 'dead'; u.insideBuildingId = null; }
    else if (u.action === 'dead' || u.action === 'riding') continue;
    else if (roll < 0.1) u.action = 'attack';
    else if (roll < 0.13) u.targetUnitId = u.targetUnitId == null ? 2 : null;
    else if (roll < 0.15) u.targetBuildingId = u.targetBuildingId == null ? 2 : null;
    else if (roll < 0.2) u.hp = Math.max(1, u.hp - 3);
    else if (roll < 0.22) u.hp = u.maxHp;
  }
}

test('friendly queries match the spatial hash, through mid-tick deaths', () => {
  const q = createFriendlyQueries();
  const all = createFactionGrid();
  const hash = createCivSpatialHash();
  const counts = { lines: 0, empty: 0, far: 0, threats: 0, aura: 0 };
  for (let seed = 1; seed <= 150; seed++) {
    const r = rng(seed);
    const span = [20, 40, 120][seed % 3];
    const units = randomUnits(r, 20 + Math.floor(r() * 250), span, seed % 10 === 0 ? 0.05 : 0);
    rebuildCivSpatialHash(hash, units);
    rebuildFactionGrid(all, units);
    const generals = new Map();
    for (const u of units) {
      if ((u.typeId !== 'general' && u.typeId !== 'chieftain') || u.action === 'dead') continue;
      if (!generals.has(u.factionId)) generals.set(u.factionId, []);
      generals.get(u.factionId).push(u);
    }
    const ids = new Set();
    collectAuraUnits(q, all, generals, 5, ids);
    const expected = new Set();
    for (const [factionId, list] of generals) {
      for (const g of list) {
        for (const o of queryUnitsInRadius(hash, g.x, g.y, 5, (o) => o.factionId === factionId && o.action !== 'dead')) expected.add(o.id);
      }
    }
    expect([...ids].sort((a, b) => a - b)).toEqual([...expected].sort((a, b) => a - b));
    counts.aura += ids.size;
    rebuildFriendlyQueries(q, units, true, true);

    const askers = units.filter((u) => u.typeId === 'chieftain' || u.typeId === 'shaman');
    for (let step = 0; step < 4; step++) {
      for (const u of askers) {
        for (const [grid, predicate, buildings] of [[q.supporters, oldSupported(u), false], [q.independents, oldIndependent(u), true]]) {
          const want = oldLine(hash, u, predicate, buildings);
          const got = localLine(q, grid, hash, u, 10, buildings);
          expect(got && { x: got.x, y: got.y }).toEqual(want);
          want ? counts.lines++ : counts.empty++;
        }
        const far = oldFar(units, u);
        expect(nearestLineFighter(q, units, u)).toBe(far);
        if (far) counts.far++;

        // Faction 3 is at peace with 2. The old query ran per guard; liveness is the caller's part of the new one.
        const hostile = (f) => f !== u.factionId && f + u.factionId !== 5;
        const live = (o) => o.action !== 'dead' && (Number(o.hp) || 0) > 0;
        const want = queryUnitsInRadius(hash, u.x, u.y, 4.5, (o) =>
          o !== u && live(o) && o.insideBuildingId == null && hostile(o.factionId));
        const got = threatsAround(q, all, u, 4.5, hostile).filter(live);
        expect(got.map((o) => o.id).sort((a, b) => a - b)).toEqual(want.map((o) => o.id).sort((a, b) => a - b));
        counts.threats += want.length;
      }
      mutate(r, units);
    }
  }
  for (const n of Object.values(counts)) expect(n).toBeGreaterThan(100);
});
