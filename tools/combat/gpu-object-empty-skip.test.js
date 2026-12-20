// Behavioral regression (T4b refinement): real ObjectChunkCache.build()/draw()
// tags rec.emptyPainted from build-time tile facts. The tag must describe the
// record's canvas as built — including while dirty/stale — so GPU uploaders
// skip known-empty canvases even mid-zoom-transition, and never skip a record
// whose canvas actually contains painted objects.
import { expect, test } from 'bun:test';
import { ObjectChunkCache } from '../../js/renderer/objectCache.js';

function ctxStub() {
  return { setTransform() {}, save() {}, restore() {}, beginPath() {}, fill() {}, fillRect() {},
    drawImage() {}, ellipse() {}, stroke() {} };
}
function stubDoc() {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub() }) };
  return () => { globalThis.document = prev; };
}
function makeMap(w = 16, h = 16) {
  const tiles = Array.from({ length: w * h }, () => ({ terrain: 'grass', height: 0 }));
  return { width: w, height: h, tiles };
}
// draw() with the GPU-style onDrawChunk collector; drawTile mimics production
// paint condition (paints only tiles carrying paintable content).
function drawCache(cache, seen) {
  cache.draw(null, { x0: 0, y0: 0, x1: cache.map.width - 1, y1: cache.map.height - 1 }, 1, {
    key: 'k', buckets: [], smokeOn: false, frame: cache.frame, budgetMs: 1000, maxBuilds: 99,
    drawTile: (c, x, y) => {
      const t = cache.map.tiles[y * cache.map.width + x];
      const paints = t.building || t.object || t.bridgeDeck !== undefined
        || (t.field !== undefined && !t.rail && !t.road)
        || (t.deposit && t.terrain !== 'water' && !t.rail && !t.road && t.deposit.type !== 'timber');
      return paints ? { piece: null, sx: 0, sy: 0 } : null;
    },
    emit: () => {},
    onDrawChunk: (idx, rec) => seen.push({ idx, rec }),
  });
}

test('blank map: every record tagged emptyPainted, canvas still built', () => {
  const restore = stubDoc();
  try {
    const cache = new ObjectChunkCache(); cache.bind(makeMap());
    const seen = []; drawCache(cache, seen);
    expect(seen.length).toBeGreaterThan(0);
    for (const { rec } of seen) { expect(rec.emptyPainted).toBe(true); expect(rec.canvas).toBeTruthy(); }
  } finally { restore(); }
});

test('empty -> object -> empty transitions retag on rebuild', () => {
  const restore = stubDoc();
  try {
    const cache = new ObjectChunkCache(); const map = makeMap(16, 16); cache.bind(map);
    let seen = []; drawCache(cache, seen);
    const idx0 = 0;
    expect(cache.recs.get(idx0).emptyPainted).toBe(true);
    // place object (changes signature) -> rebuild must clear the tag
    map.tiles[2 * 16 + 2].object = { id: 'tree' };
    cache.invalidate({ x0: 0, y0: 0, x1: 7, y1: 7 });
    seen = []; drawCache(cache, seen);
    expect(cache.recs.get(idx0).emptyPainted).toBe(false);
    // remove object -> rebuild must retag empty
    map.tiles[2 * 16 + 2].object = null;
    cache.invalidate({ x0: 0, y0: 0, x1: 7, y1: 7 });
    seen = []; drawCache(cache, seen);
    expect(cache.recs.get(idx0).emptyPainted).toBe(true);
  } finally { restore(); }
});

test('dirty stale record keeps tag describing its canvas until rebuilt', () => {
  const restore = stubDoc();
  try {
    const cache = new ObjectChunkCache(); const map = makeMap(16, 16); cache.bind(map);
    let seen = []; drawCache(cache, seen);
    const rec = cache.recs.get(0);
    expect(rec.emptyPainted).toBe(true);
    // simulate pending rebuild (key change / invalidate): dirty, canvas unchanged.
    // Tag must still be true (canvas really is empty) so GPU may skip it even now.
    cache.invalidate({ x0: 0, y0: 0, x1: 7, y1: 7 });
    expect(rec.dirty).toBe(true);
    expect(rec.emptyPainted).toBe(true);
    // object appears + key change forces dirty; before rebuild completes the
    // canvas is still the old empty one, so tag stays true — then rebuild flips it.
    map.tiles[1 * 16 + 1].building = { type: 'house' };
    seen = []; drawCache(cache, seen);
    const rec2 = cache.recs.get(0);
    // signature changed -> rebuilt this draw: tag must now be false
    expect(rec2.emptyPainted).toBe(false);
    expect(rec2.dirty).toBe(false);
  } finally { restore(); }
});

test('field-under-rail and water/timber deposits do not count as paint', () => {
  const restore = stubDoc();
  try {
    const cache = new ObjectChunkCache(); const map = makeMap(16, 16); cache.bind(map);
    map.tiles[0].field = 1; map.tiles[0].rail = true;
    map.tiles[1].deposit = { type: 'coal' }; map.tiles[1].terrain = 'water';
    map.tiles[2].deposit = { type: 'timber' };
    drawCache(cache, []);
    expect(cache.recs.get(0).emptyPainted).toBe(true);
  } finally { restore(); }
});
