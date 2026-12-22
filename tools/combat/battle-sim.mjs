#!/usr/bin/env bun
/**
 * 100 v 100 battle simulator on the REAL game simulation (js/simulation/civ/world/civTick.js tickCivRts, every subsystem on).
 *
 *   bun tools/combat/battle-sim.mjs                 # all scenarios, 4 runs each -> docs/BATTLE_SIMULATIONS.md + docs/battle-sim/*.svg
 *   bun tools/combat/battle-sim.mjs --only stone_mirror,pikes_vs_knights
 *   bun tools/combat/battle-sim.mjs --runs 2
 *
 * Scenarios and setup live in js/simulation/civ/battle/civBattleLab.js and are shared with the live game (`?battle=<id>`):
 * this tool builds the same Stone Age game the page builds (Game.create + civSpawnBattleLab) and advances it with
 * Game.step(), so a report run and a live run of the same variant produce the same battle.
 * Each scenario runs 4 times: blue on the left/right x blue spawned first/second (the sim processes units in spawn order).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tickCivRts } from '../../js/simulation/civ/world/civTick.js';
import { issueUnitOrder } from '../../js/simulation/civ/units/civUnits.js';
import { createMassBattleScenario } from '../../js/simulation/civ/battle/civWarScenario.js';
import { BATTLE_LAB_SCENARIOS, BATTLE_LAB_MAX_TICKS } from '../../js/simulation/civ/battle/civBattleLab.js';
import { Game } from '../../js/simulation/core/game.js';
import { CIV_UNIT_BY_ID } from '../../js/config/civ/civUnits.js';
import { BASE_TPS } from '../../js/ui/core/loop.js';

const ARGS = process.argv.slice(2);
const argVal = (k) => { const i = ARGS.indexOf(k); return i >= 0 ? ARGS[i + 1] : null; };
const ONLY = argVal('--only') ? new Set(argVal('--only').split(',')) : null;
const RUNS = Math.max(1, Math.min(4, Number(argVal('--runs')) || 4));
const MAX_TICKS = BATTLE_LAB_MAX_TICKS;
const REORDER_EVERY = 5 * BASE_TPS;
const SAMPLE_EVERY = 20;
const MD_PATH = 'docs/BATTLE_SIMULATIONS.md';
const SVG_DIR = 'docs/battle-sim';

const SCENARIOS = BATTLE_LAB_SCENARIOS;
function expand(comp) { const out = []; for (const [t, n] of Object.entries(comp)) for (let i = 0; i < n; i++) out.push(t); return out; }
void expand;
function armyCost(comp) {
  let total = 0;
  for (const [t, n] of Object.entries(comp)) for (const v of Object.values(CIV_UNIT_BY_ID[t]?.cost || {})) total += v * n;
  return total;
}

/** The exact setup of `?battle=<id>` (js/initialGame.js): Stone Age game, seed 1, then the Battle Lab arena. */
function buildCustom(sc, variant) {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const res = game.civSpawnBattleLab({ id: sc.id, blueLeft: variant.blueLeft, blueFirst: variant.blueFirst });
  if (!res.ok) throw new Error('battle lab failed: ' + res.reason);
  return { s: game.state, step: () => game.step() };
}

function buildMassWar() {
  const s = { tick: 0, settings: {} };
  const res = createMassBattleScenario(s, { perSide: 100 });
  if (!res.ok) throw new Error('mass war scenario failed');
  return { s, step: () => { s.tick++; tickCivRts(s); } };
}

// ------------------------------------------------------------------ run
function alive(u) { return u && u.action !== 'dead' && (Number(u.hp) || 0) > 0; }

function runBattle(s, step, opts = {}) {
  const typeOf = new Map(s.civUnits.map((u) => [u.id, u.typeId]));
  const facOf = new Map(s.civUnits.map((u) => [u.id, u.factionId]));
  const start = {};
  for (const u of s.civUnits) { const k = u.factionId + ':' + u.typeId; start[k] = (start[k] || 0) + 1; }
  const stat = {}; // key fid:type -> { dmgDealt, dmgTaken, kills }
  const S = (fid, t) => (stat[fid + ':' + t] ??= { dmgDealt: 0, dmgTaken: 0, kills: 0 });
  const prevHp = new Map(s.civUnits.map((u) => [u.id, u.hp]));
  const timeline = [];
  const snaps = [];
  const snap = (label) => snaps.push({ label, t: s.tick, pts: s.civUnits.filter(alive).map((u) => [u.x, u.y, u.factionId]) });
  const count = () => { const c = { 1: 0, 2: 0 }, hp = { 1: 0, 2: 0 }; for (const u of s.civUnits) if (alive(u) && c[u.factionId] !== undefined) { c[u.factionId]++; hp[u.factionId] += u.hp; } return { c, hp }; };
  const hp0 = count().hp;
  snap('start');
  let firstContact = null, end = null, midSnapDone = false;
  const total0 = count().c;
  for (let t = 1; t <= MAX_TICKS; t++) {
    step();
    for (const u of s.civUnits) {
      if (!u || !typeOf.has(u.id)) continue;
      const before = prevHp.get(u.id);
      const now = Number(u.hp) || 0;
      if (before !== undefined && now < before && u.lastHitTick === s.tick && u.lastAttackerId != null) {
        const lost = before - Math.max(0, now);
        S(u.factionId, u.typeId).dmgTaken += lost;
        const af = facOf.get(u.lastAttackerId), at = typeOf.get(u.lastAttackerId);
        if (at) {
          S(af, at).dmgDealt += lost;
          if (before > 0 && now <= 0) S(af, at).kills++;
        }
        if (firstContact === null) firstContact = s.tick;
      }
      prevHp.set(u.id, now);
    }
    if (s.tick % SAMPLE_EVERY === 0) { const k = count(); timeline.push([s.tick, k.c[1], k.c[2], k.hp[1], k.hp[2]]); }
    const k = count();
    if (!midSnapDone && (k.c[1] + k.c[2]) <= (total0[1] + total0[2]) * 0.6) { snap('mid'); midSnapDone = true; }
    if (k.c[1] === 0 || k.c[2] === 0) { end = s.tick; break; }
    if (opts.reorder && s.tick % REORDER_EVERY === 0) {
      for (const fid of [1, 2]) {
        const foes = s.civUnits.filter((u) => alive(u) && u.factionId === 3 - fid && typeOf.has(u.id));
        if (!foes.length) continue;
        const cx = foes.reduce((a, u) => a + u.x, 0) / foes.length, cy = foes.reduce((a, u) => a + u.y, 0) / foes.length;
        const idle = s.civUnits.filter((u) => alive(u) && u.factionId === fid && u.action === 'idle' && (CIV_UNIT_BY_ID[u.typeId]?.attack || 0) > 0).map((u) => u.id);
        if (idle.length) issueUnitOrder(s, idle, { type: 'attack_move', x: cx, y: cy });
      }
    }
  }
  snap('end');
  const k = count();
  const surv = {};
  for (const u of s.civUnits) if (alive(u) && typeOf.has(u.id)) { const key = u.factionId + ':' + u.typeId; (surv[key] ??= { n: 0, hp: 0 }); surv[key].n++; surv[key].hp += u.hp; }
  const winner = k.c[1] > 0 && k.c[2] === 0 ? 1 : k.c[2] > 0 && k.c[1] === 0 ? 2 : 0;
  return { winner, endTick: end ?? s.tick, timedOut: end === null, firstContact, alive: k.c, hpLeft: k.hp, hp0, start, surv, stat, timeline, snaps };
}

// ------------------------------------------------------------------ report helpers
const sec = (t) => (t / BASE_TPS);
const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
const name = (t) => CIV_UNIT_BY_ID[t]?.name || t;
const SIDE = { 1: 'Blue', 2: 'Red' };

function svgTimeline(runs, sc) {
  const W = 520, H = 170, P = 34;
  const maxT = Math.max(...runs.map((r) => r.endTick), 1);
  const maxN = Math.max(...runs.flatMap((r) => [r.start1 ?? 100, r.start2 ?? 100]), 100);
  const X = (t) => P + (t / maxT) * (W - P - 10), Y = (n) => H - 24 - (n / maxN) * (H - 40);
  let out = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" font-family="sans-serif" font-size="10">';
  out += '<rect width="100%" height="100%" fill="#fbfaf7"/><text x="' + P + '" y="12" font-weight="bold">' + esc(sc.title) + ': units alive over time (each line = one run)</text>';
  out += '<line x1="' + P + '" y1="' + Y(0) + '" x2="' + (W - 10) + '" y2="' + Y(0) + '" stroke="#999"/><line x1="' + P + '" y1="' + Y(0) + '" x2="' + P + '" y2="' + Y(maxN) + '" stroke="#999"/>';
  out += '<text x="4" y="' + (Y(maxN) + 4) + '">' + maxN + '</text><text x="16" y="' + (Y(0) + 4) + '">0</text>';
  out += '<text x="' + (W - 60) + '" y="' + (H - 6) + '">' + f1(sec(maxT)) + ' s</text><text x="' + P + '" y="' + (H - 6) + '">0 s</text>';
  for (const r of runs) {
    for (const [fid, col, idx] of [[1, '#2563eb', 1], [2, '#dc2626', 2]]) {
      const pts = [[0, r.startCount[fid]], ...r.timeline.map((row) => [row[0], row[idx]]), [r.endTick, r.alive[fid]]];
      out += '<polyline fill="none" stroke="' + col + '" stroke-opacity="0.7" stroke-width="1.5" points="' + pts.map(([t, n]) => f1(X(t)) + ',' + f1(Y(n))).join(' ') + '"/>';
    }
  }
  return out + '</svg>';
}
function svgSnaps(run, sc) {
  const W = 540, H = 150, panes = run.snaps.slice(0, 3);
  const all = panes.flatMap((p) => p.pts);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs) - 2, x1 = Math.max(...xs) + 2, y0 = Math.min(...ys) - 2, y1 = Math.max(...ys) + 2;
  const pw = W / 3, sc2 = Math.min((pw - 10) / (x1 - x0), (H - 30) / (y1 - y0));
  let out = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" font-family="sans-serif" font-size="10"><rect width="100%" height="100%" fill="#eef0e6"/>';
  panes.forEach((p, i) => {
    const ox = i * pw + 5;
    out += '<text x="' + (ox + 2) + '" y="12">' + p.label + ' (' + f1(sec(p.t)) + ' s): ' + p.pts.filter((q) => q[2] === 1).length + ' v ' + p.pts.filter((q) => q[2] === 2).length + '</text>';
    out += '<rect x="' + ox + '" y="18" width="' + (pw - 10) + '" height="' + (H - 24) + '" fill="none" stroke="#bbb"/>';
    for (const [x, y, f] of p.pts) out += '<circle cx="' + f1(ox + (x - x0) * sc2) + '" cy="' + f1(20 + (y - y0) * sc2) + '" r="1.6" fill="' + (f === 1 ? '#2563eb' : '#dc2626') + '"/>';
  });
  return out + '</svg>';
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

// ------------------------------------------------------------------ main
const VARIANTS = [
  { blueLeft: true, blueFirst: true, label: 'Blue left, Blue spawned first' },
  { blueLeft: false, blueFirst: false, label: 'Blue right, Red spawned first' },
  { blueLeft: true, blueFirst: false, label: 'Blue left, Red spawned first' },
  { blueLeft: false, blueFirst: true, label: 'Blue right, Blue spawned first' },
].slice(0, RUNS);

const all = [];
const t0 = Date.now();
for (const sc of SCENARIOS) {
  if (ONLY && !ONLY.has(sc.id)) continue;
  const runs = [];
  for (const v of VARIANTS) {
    const { s, step } = buildCustom(sc, v);
    const startCount = { 1: s.civUnits.filter((u) => u.factionId === 1).length, 2: s.civUnits.filter((u) => u.factionId === 2).length };
    const r = runBattle(s, step, { reorder: false }); // idle re-orders: tickBattleLab (shared with the live game)
    runs.push({ ...r, variant: v.label, startCount });
    console.log(sc.id.padEnd(24), v.label.padEnd(32), 'winner', SIDE[r.winner] || 'none', 'left', r.alive[1], 'v', r.alive[2], 'in', f1(sec(r.endTick)), 's');
  }
  all.push({ sc, runs });
}
if (!ONLY || ONLY.has('mass_war_100')) {
  const sc = { id: 'mass_war_100', era: 'In-game scenario', title: 'Built-in Mass War at 100 per side',
    why: 'The game\'s own createMassBattleScenario (js/simulation/civ/battle/civWarScenario.js) with perSide 100: its own layout, bases and towers, and the rival AI driving Red.' };
  const runs = [];
  for (let i = 0; i < Math.min(RUNS, 2); i++) {
    const { s, step } = buildMassWar();
    const comp = { 1: {}, 2: {} };
    for (const u of s.civUnits) comp[u.factionId][u.typeId] = (comp[u.factionId][u.typeId] || 0) + 1;
    sc.blue = comp[1]; sc.red = comp[2];
    const startCount = { 1: s.civUnits.filter((u) => u.factionId === 1).length, 2: s.civUnits.filter((u) => u.factionId === 2).length };
    const r = runBattle(s, step, { reorder: true });
    runs.push({ ...r, variant: 'run ' + (i + 1), startCount });
    console.log(sc.id.padEnd(24), ('run ' + (i + 1)).padEnd(32), 'winner', SIDE[r.winner] || 'none', 'left', r.alive[1], 'v', r.alive[2], 'in', f1(sec(r.endTick)), 's');
  }
  all.push({ sc, runs });
}
const wallSec = (Date.now() - t0) / 1000;

// ------------------------------------------------------------------ write report
mkdirSync(SVG_DIR, { recursive: true });
const L = [];
L.push('# 100 v 100 battle simulations', '');
L.push('> **Generated file.** Regenerate with `bun tools/combat/battle-sim.mjs`. Every battle runs on the real game simulation');
L.push('> (`tickCivRts`: movement, combat, projectiles, supply, auras, everything). Rules: [COMBAT_SYSTEM.md](COMBAT_SYSTEM.md).', '');
L.push('**Watch any of these live:** open the game with `?battle=<id>` (e.g. `?battle=stone_spear_vs_club`; add `&swap=1` for the swapped run).');
L.push('The page builds the same battle as the first run below. The banner has speed buttons, restart, swap and a battle picker.', '');
L.push('**Setup (Battle Lab scenarios, js/simulation/civ/battle/civBattleLab.js):**');
L.push('- The Stone Age map (seed 1) flattened to grass. Two 100-unit blocks start 16 tiles apart: melee/armour in front, ranged behind, siege at the back.');
L.push('- Both sides are supplied (3 barracks behind each block), have no techs, and are Recruits.');
L.push('- Both sides are player-controlled, so the rival AI stays out. Both get an attack-move to the enemy rear; every 5 s idle units are re-sent towards the enemy centre.');
L.push('- A battle ends when one side has no units left, or after 5 game minutes. Times are game seconds at 1× speed (' + BASE_TPS + ' ticks/s).');
L.push('- Each scenario runs ' + VARIANTS.length + ' times: Blue on the left/right × Blue spawned first/second. The sim processes units in spawn order, so swapping cancels out first-mover advantage.');
L.push('- Unit counts are equal, not resource cost. Army cost (sum of training costs) is shown for context.', '');
L.push('**Damage and kill credit** go to the unit that landed the hit (`lastAttackerId`). War Elephant splash is credited to the last direct hitter.', '');
L.push('## Summary', '');
L.push('| Scenario | Blue | Red | Wins (Blue–Red–none) | Avg duration | Avg survivors (winner) |');
L.push('|---|---|---|---|---|---|');
const compStr = (c) => Object.entries(c).map(([t, n]) => n + ' ' + name(t)).join(', ');
for (const { sc, runs } of all) {
  const w1 = runs.filter((r) => r.winner === 1).length, w2 = runs.filter((r) => r.winner === 2).length, w0 = runs.length - w1 - w2;
  const avgDur = runs.reduce((a, r) => a + sec(r.endTick), 0) / runs.length;
  const survW = runs.filter((r) => r.winner).map((r) => r.alive[r.winner]);
  const avgSurv = survW.length ? (survW.reduce((a, b) => a + b, 0) / survW.length) : 0;
  L.push('| [' + esc(sc.title) + '](#' + sc.id.replace(/_/g, '-') + ') | ' + compStr(sc.blue) + ' | ' + compStr(sc.red) + ' | ' + w1 + '–' + w2 + '–' + w0 + ' | ' + f1(avgDur) + ' s | ' + f1(avgSurv) + ' |');
}
L.push('');
for (const { sc, runs } of all) {
  L.push('<a id="' + sc.id.replace(/_/g, '-') + '"></a>', '## ' + esc(sc.era) + ': ' + esc(sc.title), '');
  L.push(esc(sc.why), '');
  if (sc.id !== 'mass_war_100') L.push('Live: `?battle=' + sc.id + '`', '');
  L.push('- **Blue** (' + Object.values(sc.blue).reduce((a, b) => a + b, 0) + ' units, cost ' + armyCost(sc.blue) + '): ' + compStr(sc.blue));
  L.push('- **Red** (' + Object.values(sc.red).reduce((a, b) => a + b, 0) + ' units, cost ' + armyCost(sc.red) + '): ' + compStr(sc.red), '');
  L.push('| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |');
  L.push('|---|---|---|---|---|---|');
  for (const r of runs) {
    const hpPct = r.winner ? Math.round((100 * r.hpLeft[r.winner]) / r.hp0[r.winner]) + '%' : '–';
    L.push('| ' + r.variant + ' | ' + (r.winner ? SIDE[r.winner] : (r.timedOut ? 'none (timed out)' : 'none')) + ' | ' + r.alive[1] + ' v ' + r.alive[2] + ' | ' + hpPct + ' | ' + (r.firstContact ? f1(sec(r.firstContact)) + ' s' : '–') + ' | ' + f1(sec(r.endTick)) + ' s |');
  }
  L.push('');
  // aggregate per type over runs
  const agg = {};
  for (const r of runs) {
    for (const [k, n] of Object.entries(r.start)) { (agg[k] ??= { start: 0, surv: 0, dealt: 0, taken: 0, kills: 0 }).start += n; }
    for (const [k, v] of Object.entries(r.surv)) agg[k].surv += v.n;
    for (const [k, v] of Object.entries(r.stat)) { if (!agg[k]) continue; agg[k].dealt += v.dmgDealt; agg[k].taken += v.dmgTaken; agg[k].kills += v.kills; }
  }
  L.push('Per unit type, averaged over the ' + runs.length + ' runs:', '');
  L.push('| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |');
  L.push('|---|---|---|---|---|---|---|---|');
  const n = runs.length;
  for (const [k, a] of Object.entries(agg).sort((x, y) => x[0].localeCompare(y[0]) || y[1].dealt - x[1].dealt)) {
    const [fid, t] = k.split(':');
    if (!SIDE[fid]) continue;
    L.push('| ' + SIDE[fid] + ' | ' + name(t) + ' | ' + f1(a.start / n) + ' | ' + f1(a.surv / n) + ' | ' + f1(a.kills / n) + ' | ' + Math.round(a.dealt / n) + ' | ' + Math.round(a.taken / n) + ' | ' + f1(a.dealt / a.start) + ' |');
  }
  L.push('');
  writeFileSync(SVG_DIR + '/' + sc.id + '-timeline.svg', svgTimeline(runs, sc));
  writeFileSync(SVG_DIR + '/' + sc.id + '-positions.svg', svgSnaps(runs[0], sc));
  L.push('![units alive over time](battle-sim/' + sc.id + '-timeline.svg)', '');
  L.push('![positions in run 1: start, when 40% of units are down, end](battle-sim/' + sc.id + '-positions.svg)', '');
}
L.push('---', '', 'Simulated ' + all.reduce((a, x) => a + x.runs.length, 0) + ' battles in ' + f1(wallSec) + ' s wall time.', '');
const md = L.join('\n').replace(/ in [0-9.]+ s wall time\./, ' (wall time printed by the tool).');
writeFileSync(MD_PATH, md);
console.log('wrote ' + MD_PATH + ' and ' + SVG_DIR + '/*.svg; wall ' + f1(wallSec) + ' s');
