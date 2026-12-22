/**
 * Exact build/demolish preview (T1 road-hover-ghost). A dry run runs the REAL command against a shadow
 * state and reports every tile the apply would change, so the ghost shows exactly what gets built.
 *
 * Shadow state: every top-level field except `map` is structuredClone'd (cheap for the sizes here), and
 * `map.tiles` is copy-on-write: a tile is cloned the first time it is read through the shadow, so the
 * real state is never written. The plan is the diff of every touched tile (plus `coords`) against the
 * real tile. Pure: no DOM, no Math.random, no events (the shadow ctx has a no-op emit).
 */

const NOOP = () => {};
/** Fields that only describe the road type of a tile (an upgrade changes these, not the road bits). */
const TYPE_FIELDS = new Set(['roadType', 'roadLanes', 'highway', 'roadHighway', 'oneWay']);

const isIndex = (prop) => typeof prop === 'string' && prop !== '' && String(prop >>> 0) === prop;

/** Copy-on-write view of a tile array: the first read of tile i returns a clone the command may write. */
function cowTiles(tiles) {
  const cache = new Map();
  const load = (i) => {
    if (!cache.has(i)) {
      const src = tiles[i];
      if (src === undefined) return undefined;
      cache.set(i, structuredClone(src));
    }
    return cache.get(i);
  };
  const proxy = new Proxy(tiles, {
    get(target, prop, receiver) {
      if (isIndex(prop)) return load(+prop);
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value) {
      if (isIndex(prop)) { cache.set(+prop, value); return true; }
      return Reflect.set(target, prop, value);
    },
  });
  return { proxy, cache };
}

/** Shadow state + its copy-on-write tile cache. Never touches `state`. */
export function shadowStateOf(state) {
  const { map, ...rest } = state;
  const { tiles: _tiles, ...mapRest } = map; // eslint-disable-line no-unused-vars
  const cow = cowTiles(map.tiles);
  const shadowRest = structuredClone(rest);
  Object.setPrototypeOf(shadowRest, Object.getPrototypeOf(state));
  const shadowMap = { ...structuredClone(mapRest), tiles: cow.proxy };
  const shadow = Object.assign(shadowRest, { map: shadowMap });
  return { shadow, cache: cow.cache };
}

/** Same field-by-field comparison as the diff: null/undefined/0/false/'' all mean "absent". */
function sameValue(a, b) {
  if (a === b) return true;
  if (!a && !b) return true;
  if (a && b && typeof a === 'object' && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return false;
}

function tileChanged(o, n) {
  const keys = new Set([...Object.keys(o), ...Object.keys(n)]);
  for (const k of keys) if (!sameValue(o[k], n[k])) return true;
  return false;
}

/** Changed fields outside the road-type set (i.e. a real build, not a type change). */
function nonTypeChanged(o, n) {
  const keys = new Set([...Object.keys(o), ...Object.keys(n)]);
  for (const k of keys) if (!TYPE_FIELDS.has(k) && !sameValue(o[k], n[k])) return true;
  return false;
}

/** One PlanTile for a tile that changes from `o` (real) to `n` (shadow after the apply). */
function planEntry(x, y, o, n, { remove, kindOf }) {
  const roadO = o.road | 0, roadN = n.road | 0;
  const railO = o.rail | 0, railN = n.rail | 0;
  const typeOnly = !nonTypeChanged(o, n) && (roadO === roadN) && (railO === railN);
  const typeChanged = [...TYPE_FIELDS].some((k) => !sameValue(o[k], n[k]));
  let layer = 'other';
  if (railO !== railN) layer = 'rail';
  else if (roadO !== roadN || typeChanged) layer = 'road';
  const e = { x, y, op: remove ? 'remove' : typeOnly ? 'upgrade' : 'build', layer };
  if (remove && kindOf) e.kind = kindOf(x, y, o);
  if (roadN || roadO || layer === 'road') e.road = roadN;
  if (railN || railO || layer === 'rail') e.rail = railN;
  if (roadN) {
    if (n.roadType) e.roadType = n.roadType;
    if (n.roadLanes) e.lanes = n.roadLanes;
    if (n.roadSurface) e.roadSurface = n.roadSurface;
    e.highway = !!n.highway;
    e.oneWay = n.oneWay | 0;
  }
  if (n.roundaboutIsland) e.island = true;
  if (n.playerTunnel || n.tunnel || n.tunnelPortal) e.level = 'tunnel';
  else if (n.playerBridge || n.bridgeDeck !== undefined || n.overBridge) e.level = 'bridge';
  if (n.bridgeDeck !== undefined) e.deckH = n.bridgeDeck; // land bridge deck height (heads and deck share it)
  return e;
}

/**
 * Run `run(ctx, shadowState)` on a shadow of `state` and diff the tiles it touched.
 * @param {object} state real game state (never mutated)
 * @param {{x:number,y:number}[]|null} coords footprint (documentation only: every tile the run touches is diffed)
 * @param {(ctx:object, state:object)=>object} run performs the real command with dryRun off
 * @param {{remove?:boolean, kindOf?:(x:number,y:number,o:object)=>string}} [opts] demolish mode: every change is 'remove'
 * @returns {{ok:boolean, cost?:number, error?:string, plan:object[], [k:string]:any}}
 */
export function sandboxPlan(state, coords, run, opts = {}) {
  const { shadow, cache } = shadowStateOf(state);
  const W = state.map.width;
  const ctx = { state: shadow, emit: NOOP };
  let res;
  try {
    res = run(ctx, shadow);
  } catch (err) {
    return { ok: false, error: String(err && err.message || err), plan: [] };
  }
  if (!res || !res.ok) return { ...(res || { ok: false }), plan: [] };
  const plan = [];
  const idxs = [...cache.keys()].sort((a, b) => a - b);
  for (const i of idxs) {
    const o = state.map.tiles[i];
    const n = cache.get(i);
    if (!o || !n || !tileChanged(o, n)) continue;
    const x = i % W, y = (i - x) / W;
    plan.push(planEntry(x, y, o, n, { remove: !!opts.remove, kindOf: opts.kindOf }));
  }
  return { ...res, plan };
}
