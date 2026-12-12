import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { ISSUE_INVALIDATING_COMMANDS } from '../js/simulation/commandBus.js';
import { ISSUE_COMMANDS } from '../js/ui/app.js';
import { listBlueprints, saveBlueprint } from '../js/simulation/blueprint.js';

const ROOT = join(import.meta.dir, '..');
const SIM = join(ROOT, 'js/simulation');

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

/** Strip block and line comments (good enough for a purity scan; strings with // are rare in sim code). */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('simulation purity', () => {
  test('js/simulation has no DOM / window / localStorage access', () => {
    const bad = [];
    for (const f of walk(SIM)) {
      const code = stripComments(readFileSync(f, 'utf8'));
      if (/\b(localStorage|sessionStorage)\b|\bwindow\.|\bdocument\./.test(code)) bad.push(relative(ROOT, f));
    }
    expect(bad).toEqual([]);
  });

  test('js/simulation never imports ../ui/ or ../renderer/, never references renderer., and limits performance.now to async save slicing', () => {
    const badUiRenderer = [];
    const badPerfNow = [];
    const ALLOWED_PERF_NOW = new Set(['js/simulation/save.js']);
    for (const f of walk(SIM)) {
      const rel = relative(ROOT, f);
      const code = stripComments(readFileSync(f, 'utf8'));
      if (/from\s+["']\.\.\/(ui|renderer)\//.test(code) || /\brenderer\./.test(code)) {
        badUiRenderer.push(rel);
      }
      if (/\bperformance\.now\b/.test(code) && !ALLOWED_PERF_NOW.has(rel)) {
        badPerfNow.push(rel);
      }
    }
    expect(badUiRenderer).toEqual([]);
    expect(badPerfNow).toEqual([]);
    // workerOffload.js was moved to js/workers/workerOffload.js
    expect(walk(SIM).some((f) => f.endsWith('workerOffload.js'))).toBe(false);
  });

  test('blueprint storage helpers are pure without an injected adapter', () => {
    expect(listBlueprints()).toEqual([]);
    const mem = new Map();
    const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
    const r = saveBlueprint('A', { v: 1, w: 1, h: 1, tiles: [] }, storage);
    expect(r.ok).toBe(true);
    expect(listBlueprints(storage).map((b) => b.name)).toEqual(['A']);
  });
});

describe('simulation import cycles', () => {
  const IMPORT_RE = /(?:import|export)\s+(?:[^"']*?\s+from\s+)?["'](\.[^"']+)["']/g;
  const files = walk(SIM).map((f) => normalize(f));
  const set = new Set(files);
  const adj = new Map(files.map((f) => [f, []]));
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(IMPORT_RE)) {
      let t = normalize(join(dirname(f), m[1]));
      if (!set.has(t) && set.has(t + '.js')) t += '.js';
      if (set.has(t)) adj.get(f).push(t);
    }
  }
  /** Tarjan SCCs (size > 1). */
  function sccs() {
    let i = 0; const idx = new Map(), low = new Map(), st = [], on = new Set(), out = [];
    const visit = (v) => {
      idx.set(v, i); low.set(v, i); i++; st.push(v); on.add(v);
      for (const w of adj.get(v)) {
        if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
        else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
      }
      if (low.get(v) === idx.get(v)) {
        const g = []; let w;
        do { w = st.pop(); on.delete(w); g.push(relative(SIM, w)); } while (w !== v);
        if (g.length > 1) out.push(g.sort());
      }
    };
    for (const f of files) if (!idx.has(f)) visit(f);
    return out;
  }

  test('former 16-module city/tech cycle stays broken', () => {
    const CITY = ['buildingEras.js', 'citizenNeeds.js', 'cityDemand.js', 'cityEvents.js', 'cityServices.js', 'environment.js', 'heatingNetwork.js', 'population.js', 'powerGrid.js', 'publicServices.js', 'stations.js', 'supplyChain.js', 'techTree.js', 'towns.js', 'waterNetwork.js', 'workforce.js'];
    const offending = sccs().filter((g) => g.some((f) => CITY.includes(f)));
    expect(offending).toEqual([]);
  });

  test('js/simulation has zero import cycles', () => {
    expect(sccs()).toEqual([]);
  });
});

describe('command metadata single source', () => {
  test('App issue commands come from commandBus COMMAND_META', () => {
    expect(ISSUE_COMMANDS).toBe(ISSUE_INVALIDATING_COMMANDS);
    for (const c of ['buildRail', 'demolish', 'buyVehicle', 'setOrders', 'buildRailStation', 'sellVehicle']) expect(ISSUE_COMMANDS).toContain(c);
  });
});
