/**
 * Exact multi-tile isometric depth sort (painter's order, back -> front).
 *
 * Item: { x0, y0, x1, y1, depth, tie }. Single-tile / point items have x0=x1, y0=y1 (fractional ok);
 * multi-tile buildings use x0=b.x, y0=b.y, x1=b.x+w-1, y1=b.y+h-1 (tile-centre coordinates).
 * +x runs down-right (SE), +y runs down-left (SW); the front corner of a box is (x1,y1), the back corner (x0,y0).
 *
 * Algorithm: base sort by (depth, tie), then a stable topological pass (Kahn, lowest base rank first)
 * constrained only by box-vs-item edges derived from the exact box rules. Cycles (impossible for disjoint
 * boxes, but guarded) are broken by emitting the lowest-ranked pending item.
 */

const HALF = 0.5; // a tile spans +-0.5 around its centre coordinate (fractional units stay on the right side)
const PAD = 1; // horizontal screen slack (tile diagonal units) for canopies / sprite width

function isBox(it) { return it.x1 > it.x0 || it.y1 > it.y0; }

/** true when A must be drawn BEFORE box B (A is behind B). */
export function isoBehind(A, B) {
  if (!isoOverlapX(A, B)) return false;
  return (A.x1 < B.x0 - HALF && A.y0 <= B.y1 + HALF) || (A.y1 < B.y0 - HALF && A.x0 <= B.x1 + HALF);
}

/** true when A must be drawn AFTER box B (A is in front of B). */
export function isoInFront(A, B) {
  if (!isoOverlapX(A, B)) return false;
  return (A.x0 > B.x1 + HALF && A.y1 >= B.y0 - HALF) || (A.y0 > B.y1 + HALF && A.x1 >= B.x0 - HALF);
}

function isoOverlapX(A, B) {
  // screen-x of tile (x,y) is proportional to x - y; item interval = [x0-y1, x1-y0]
  return A.x0 - A.y1 <= B.x1 - B.y0 + PAD && A.x1 - A.y0 >= B.x0 - B.y1 - PAD;
}

function baseCmp(a, b) {
  return (a.depth - b.depth) || ((a.tie || 0) - (b.tie || 0));
}

/** Bucket size from which the in-bucket insertion sort hands over to Array#sort. */
const INSERTION_MAX = 32;
let bucketEnd = new Int32Array(1024), bucketOf = new Int32Array(1024);

/**
 * The same order as a stable sort by baseCmp, in linear time for thousands of spread-out depths: items go into
 * depth buckets (a bucket never holds a depth above the next one's), then each bucket is sorted on its own.
 */
function baseOrder(items, n) {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < n; i++) {
    const d = items[i].depth;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  const scale = max > min ? (n - 1) / (max - min) : 0;
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(scale)) return items.slice().sort(baseCmp);
  if (bucketEnd.length < n) { bucketEnd = new Int32Array(n * 2); bucketOf = new Int32Array(n * 2); }
  bucketEnd.fill(0, 0, n);
  for (let i = 0; i < n; i++) {
    const b = ((items[i].depth - min) * scale) | 0; // NaN depth -> bucket 0
    bucketOf[i] = b;
    bucketEnd[b]++;
  }
  for (let b = 0, sum = 0; b < n; b++) { const c = bucketEnd[b]; bucketEnd[b] = sum; sum += c; } // bucket starts
  const arr = new Array(n);
  for (let i = 0; i < n; i++) arr[bucketEnd[bucketOf[i]]++] = items[i]; // index order kept; starts become ends
  for (let b = 0, start = 0; b < n; b++) {
    const end = bucketEnd[b];
    if (end - start > INSERTION_MAX) {
      const part = arr.slice(start, end).sort(baseCmp);
      for (let k = 0; k < part.length; k++) arr[start + k] = part[k];
    } else {
      for (let i = start + 1; i < end; i++) {
        const it = arr[i];
        let j = i - 1;
        while (j >= start && baseCmp(arr[j], it) > 0) { arr[j + 1] = arr[j]; j--; }
        arr[j + 1] = it;
      }
    }
    start = end;
  }
  return arr;
}

/**
 * @param {Array<{x0:number,y0:number,x1:number,y1:number,depth:number,tie?:number}>} items
 * @returns {Array} new array in draw order (back to front). Input is not mutated.
 */
export function sortIsoRenderItems(items) {
  const n = items ? items.length : 0;
  if (n < 2) return n ? [items[0]] : [];
  const arr = baseOrder(items, n); // stable base sort (index as final tie-break)
  const boxes = [];
  for (let r = 0; r < n; r++) if (isBox(arr[r])) boxes.push(r);
  if (boxes.length === 0) return arr;

  const out = new Array(n); // adjacency: rank -> array of ranks drawn after it
  const indeg = new Int32Array(n);
  const addEdge = (from, to) => {
    (out[from] || (out[from] = [])).push(to);
    indeg[to]++;
  };
  const boxSet = new Set(boxes);
  for (let bi = 0; bi < boxes.length; bi++) {
    const br = boxes[bi];
    const B = arr[br];
    for (let r = 0; r < n; r++) {
      if (r === br) continue;
      if (boxSet.has(r) && r < br) continue; // box pair handled once (from the lower rank)
      const A = arr[r];
      if (isoBehind(A, B)) addEdge(r, br);
      else if (isoInFront(A, B)) addEdge(br, r);
    }
  }

  // min-heap of ready ranks
  const heap = [];
  const push = (v) => {
    let i = heap.length; heap.push(v);
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p] <= v) break; heap[i] = heap[p]; i = p; }
    heap[i] = v;
  };
  const pop = () => {
    const top = heap[0]; const last = heap.pop();
    if (heap.length) {
      let i = 0; const m = heap.length;
      for (;;) {
        let c = 2 * i + 1; if (c >= m) break;
        if (c + 1 < m && heap[c + 1] < heap[c]) c++;
        if (heap[c] >= last) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  const queued = new Uint8Array(n);
  const done = new Uint8Array(n);
  for (let r = 0; r < n; r++) if (indeg[r] === 0) { push(r); queued[r] = 1; }
  const result = [];
  let cursor = 0; // lowest rank possibly pending (cycle breaking)
  while (result.length < n) {
    let r;
    if (heap.length) r = pop();
    else {
      while (done[cursor] || queued[cursor]) cursor++;
      r = cursor; // cycle: force the lowest pending item
    }
    if (done[r]) continue;
    done[r] = 1;
    result.push(arr[r]);
    const nx = out[r];
    if (nx) {
      for (let k = 0; k < nx.length; k++) {
        const t = nx[k];
        if (done[t]) continue;
        if (--indeg[t] <= 0 && !queued[t]) { queued[t] = 1; push(t); }
      }
    }
  }
  return result;
}
