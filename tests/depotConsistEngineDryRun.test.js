/**
 * Regression: updateConsistStrip kept the engine dry-run results (ea/er) in an inner block,
 * then read them when caching `strip._dry` -> ReferenceError on every rebuild of a train strip.
 */
import { describe, test, expect } from 'bun:test';
import { updateConsistStrip } from '../js/ui/windows/depot.js';

function fakeNode(tag = 'div') {
  return {
    tagName: tag.toUpperCase(), className: '', textContent: '', style: {}, dataset: {}, options: [],
    children: [],
    appendChild(c) { this.children.push(c); return c; },
    append(...cs) { for (const c of cs) this.children.push(c); },
    addEventListener() {}, setAttribute() {}, remove() {},
  };
}

/** Run `fn` with a minimal DOM stub (el()/setText() only need createElement/createTextNode/Node). */
function withDom(fn) {
  const hadNode = 'Node' in globalThis;
  const hadDoc = 'document' in globalThis;
  const prevNode = globalThis.Node;
  const prevDoc = globalThis.document;
  globalThis.Node = globalThis.Node || class Node {};
  globalThis.document = { createElement: (t) => fakeNode(t), createTextNode: (t) => ({ text: t }) };
  try {
    return fn();
  } finally {
    if (hadNode) globalThis.Node = prevNode; else delete globalThis.Node;
    if (hadDoc) globalThis.document = prevDoc; else delete globalThis.document;
  }
}

describe('depot consist strip: engine dry-run caching', () => {
  test('rebuild with an engine picker records ea/er in strip._dry', () => withDom(() => {
    const v = {
      id: 4, modelId: 'eng_puffer', engines: [], wagons: 1, wagonModelId: 'wag_hopper',
      cargoId: 'COAL', capacity: 30,
    };
    const blocks = fakeNode(), pick = fakeNode('select'), add = fakeNode('button'), del = fakeNode('button');
    const note = fakeNode(), epick = fakeNode('select'), eadd = fakeNode('button'), edel = fakeNode('button');
    pick.value = 'wag_hopper';
    epick.value = 'eng_comet';
    epick.options = [];
    const strip = { dataset: {}, children: [blocks, pick, add, del, note, epick, eadd, edel] };
    const calls = [];
    const game = {
      state: { date: { year: 1930, month: 0, day: 1 } },
      listModels: (kind) => [{ id: kind === 'wagon' ? 'wag_hopper' : 'eng_comet', kind, name: 'X', cost: 100 }],
      addWagonModel: (id, model) => { calls.push(['addWagon', model]); return { ok: true, cost: 100 }; },
      removeWagons: (id, n, opts) => { calls.push(['rmWagon', opts]); return { ok: true, cost: 50 }; },
      addEngine: (id, model, opts) => { calls.push(['addEngine', model, opts]); return { ok: true, cost: 200 }; },
      removeEngine: (id, model, opts) => { calls.push(['rmEngine', model, opts]); return { ok: false, error: 'none' }; },
    };

    expect(updateConsistStrip(strip, { game }, v)).toBe(true);
    expect(strip._dry.a).toEqual({ ok: true, cost: 100 });
    expect(strip._dry.ea).toEqual({ ok: true, cost: 200 });
    expect(strip._dry.er).toEqual({ ok: false, error: 'none' });
    expect(eadd.disabled).toBe(false);
    expect(edel.disabled).toBe(true);
    expect(calls.some((c) => c[0] === 'addEngine' && c[2] && c[2].dryRun)).toBe(true);
    expect(calls.some((c) => c[0] === 'rmEngine' && c[2] && c[2].dryRun)).toBe(true);
  }));

  test('rebuild without an engine picker leaves ea/er null', () => withDom(() => {
    const v = {
      id: 4, modelId: 'eng_puffer', engines: [], wagons: 1, wagonModelId: 'wag_hopper',
      cargoId: 'COAL', capacity: 30,
    };
    const blocks = fakeNode(), pick = fakeNode('select'), add = fakeNode('button'), del = fakeNode('button');
    pick.value = 'wag_hopper';
    const strip = { dataset: {}, children: [blocks, pick, add, del, fakeNode(), null, null, null] };
    const game = {
      state: { date: { year: 1930, month: 0, day: 1 } },
      listModels: () => [{ id: 'wag_hopper', kind: 'wagon', name: 'W', cost: 100 }],
      addWagonModel: () => ({ ok: true, cost: 100 }),
      removeWagons: () => ({ ok: true, cost: 50 }),
    };

    expect(updateConsistStrip(strip, { game }, v)).toBe(true);
    expect(strip._dry.ea).toBe(null);
    expect(strip._dry.er).toBe(null);
  }));
});
