/**
 * Exact drawn shapes for the road net (render-only). A Circle / Curve drag stores its ellipse on the new road
 * tiles (tile.rshape = [cx, cy, a, b], simulation/transport/build/cmdTrack.js). Runs of tiles that share one rshape are drawn on
 * that ellipse instead of the generic fit (fit.js smoothPath): a ring stays round, and when another road joins
 * it, the arcs between the junctions stay on the circle (only the last ~0.7 tile bends to the junction's
 * edge midpoint), instead of being re-fitted into flat sides and kinks.
 */

const STEP = 0.125;
/** Arc length (tiles) over which a shaped run blends from the ellipse to a fixed end point (node edge midpoint). */
export const SHAPE_BLEND = 0.7;
/** Shortest run (tiles) drawn on its stored shape; shorter runs use the generic fit. */
export const SHAPE_MIN_RUN = 3;

/** Stable key of a tile's stored shape, or null. */
export function shapeKey(t) {
  const g = t && t.rshape;
  return Array.isArray(g) && g.length === 4 && g[2] > 0 && g[3] > 0 ? g.join(',') : null;
}

/** Eccentric-anomaly parameter of a point on (or near) the ellipse g. */
function param(g, x, y) { return Math.atan2((y - g[1]) / g[3], (x - g[0]) / g[2]); }
/** Unwrap th to within pi of prev. */
function near(th, prev) {
  while (th - prev > Math.PI) th -= 2 * Math.PI;
  while (th - prev < -Math.PI) th += 2 * Math.PI;
  return th;
}
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/**
 * Points on ellipse g from guide[0] to guide[last] (tile-space [x,y] pairs in travel order; their params are
 * unwrapped in order, so the sweep follows the road). `from` / `to` pin the exact first / last point (blended in
 * over SHAPE_BLEND); null starts / ends on the ellipse at the guide's first / last point.
 * @param {number[]} g [cx, cy, a, b]
 * @param {number[][]} guide
 * @param {number[]|null} from
 * @param {number[]|null} to
 * @returns {number[]} flat [x0,y0,...]
 */
export function ellipseRun(g, guide, from, to) {
  const seq = [...(from ? [from] : []), ...guide, ...(to ? [to] : [])];
  let th0 = param(g, seq[0][0], seq[0][1]), prev = th0, th1 = th0;
  for (let k = 1; k < seq.length; k++) { prev = near(param(g, seq[k][0], seq[k][1]), prev); th1 = prev; }
  const R = Math.max(g[2], g[3]);
  const n = Math.max(2, Math.ceil(Math.abs(th1 - th0) * R / STEP));
  const E = [];
  for (let k = 0; k <= n; k++) { const th = th0 + (th1 - th0) * k / n; E.push(g[0] + g[2] * Math.cos(th), g[1] + g[3] * Math.sin(th)); }
  if (!from && !to) return E;
  // arc length along the samples for the end blends
  const cum = [0];
  for (let k = 1; k <= n; k++) cum.push(cum[k - 1] + Math.hypot(E[2 * k] - E[2 * k - 2], E[2 * k + 1] - E[2 * k - 1]));
  const L = cum[n], bl = Math.min(SHAPE_BLEND, L / 3);
  const dA = from ? [from[0] - E[0], from[1] - E[1]] : [0, 0];
  const dB = to ? [to[0] - E[2 * n], to[1] - E[2 * n + 1]] : [0, 0];
  for (let k = 0; k <= n; k++) {
    const wa = from ? 1 - smooth(cum[k] / bl) : 0, wb = to ? 1 - smooth((L - cum[k]) / bl) : 0;
    E[2 * k] += dA[0] * wa + dB[0] * wb; E[2 * k + 1] += dA[1] * wa + dB[1] * wb;
  }
  return E;
}

/**
 * Closed exact ellipse for a ring whose every tile has the same shape: starts at the first raw point's parameter
 * and sweeps one full turn in the ring's travel direction; the last point equals the first.
 * @param {number[]} g @param {number[][]} centres tile centres in ring order
 * @returns {number[]}
 */
export function ellipseLoop(g, centres) {
  let prev = param(g, centres[0][0], centres[0][1]);
  const th0 = prev;
  for (let k = 1; k < centres.length; k++) prev = near(param(g, centres[k][0], centres[k][1]), prev);
  const dir = prev - th0 >= 0 ? 1 : -1;
  const R = Math.max(g[2], g[3]);
  const n = Math.max(16, Math.ceil(2 * Math.PI * R / STEP));
  const out = [];
  for (let k = 0; k <= n; k++) { const th = th0 + dir * 2 * Math.PI * k / n; out.push(g[0] + g[2] * Math.cos(th), g[1] + g[3] * Math.sin(th)); }
  out[2 * n] = out[0]; out[2 * n + 1] = out[1];
  return out;
}

/**
 * Split an edge's walked tiles into runs: [{ j0, j1, g }] (inclusive walked indices), g = stored shape of a run
 * of >= SHAPE_MIN_RUN tiles sharing one shape, else null. Returns null when no run is shaped (generic fit).
 * @param {any[]} T map tiles @param {number[]} walked tile indices in order
 */
export function shapeRuns(T, walked) {
  const runs = [];
  let any = false;
  for (let j = 0; j < walked.length;) {
    const key = shapeKey(T[walked[j]]);
    let k = j;
    while (k + 1 < walked.length && shapeKey(T[walked[k + 1]]) === key) k++;
    const shaped = key !== null && k - j + 1 >= SHAPE_MIN_RUN;
    if (shaped) any = true;
    const last = runs[runs.length - 1];
    if (!shaped && last && !last.g) last.j1 = k; // merge neighbouring plain runs
    else runs.push({ j0: j, j1: k, g: shaped ? T[walked[j]].rshape : null });
    j = k + 1;
  }
  return any ? runs : null;
}

/** Point of ellipse g at the parameter of (x,y) (radial projection on a circle). */
export function ellipsePoint(g, x, y) {
  const th = param(g, x, y);
  return [g[0] + g[2] * Math.cos(th), g[1] + g[3] * Math.sin(th)];
}

/**
 * Distance from (x,y) to ellipse g and the unit normal there (from the curve towards the point; any unit vector
 * when on it). Exact for a circle; a local search around the point's parameter for an ellipse.
 * @returns {{d:number, nx:number, ny:number}}
 */
export function ellipseDist(g, x, y) {
  const [cx, cy, a, b] = g;
  if (Math.abs(a - b) < 1e-9) {
    const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) || 1e-9;
    return { d: Math.abs(r - a), nx: dx / r, ny: dy / r };
  }
  const th0 = param(g, x, y);
  let best = Infinity, bx = 0, by = 0;
  for (let k = -40; k <= 40; k++) {
    const th = th0 + k * 0.015;
    const ex = cx + a * Math.cos(th), ey = cy + b * Math.sin(th);
    const d = Math.hypot(x - ex, y - ey);
    if (d < best) { best = d; bx = ex; by = ey; }
  }
  // normal of the ellipse at the closest sample (gradient of (x/a)^2 + (y/b)^2)
  const gx = (bx - cx) / (a * a), gy = (by - cy) / (b * b), gl = Math.hypot(gx, gy) || 1;
  return { d: best, nx: gx / gl, ny: gy / gl };
}

/** Max extension (tiles) of a joining road into a through junction tile (past its edge midpoint). */
const SPUR_MAX = 0.9;

/**
 * A road that joins a shaped ring at a "through junction" (net/index.js: the ring is drawn on its ellipse across the
 * junction tile instead of the axis-aligned junction sprite) runs on from the junction tile's edge midpoint (px,py)
 * along its axis (ux,uy) into the ring. It stops where both of its sides lie inside the ring's carriageway, past the
 * ring's edge line: the layered ribbon bands (roadSvg ribbonItems) then merge the two roads into a clean T (the spur's
 * asphalt cuts the ring's edge line across the mouth; the ring's asphalt covers the spur's marks inside the ring).
 * @param {number[]} g ring ellipse @param {number} aRing ring carriage half width @param {number} aSpur spur half width
 * @returns {number[]} flat points after (px,py), ending at the stop point (empty when already inside)
 */
export function spurIntoRing(px, py, ux, uy, g, aRing, aSpur) {
  const out = [];
  const inside = (x, y) => {
    const { d, nx, ny } = ellipseDist(g, x, y);
    const c = Math.max(0.2, Math.abs(ux * nx + uy * ny)); // cos of the angle between the spur and the ring normal
    const target = Math.max(0, aRing - 0.03 - (aSpur * Math.sqrt(Math.max(0, 1 - c * c))) / c);
    return d <= target;
  };
  if (inside(px, py)) return out;
  let s = 0;
  for (let k = 1; k * 0.02 <= SPUR_MAX + 1e-9; k++) {
    s = k * 0.02;
    if (inside(px + ux * s, py + uy * s)) break;
  }
  const n = Math.max(1, Math.ceil(s / STEP));
  for (let k = 1; k <= n; k++) out.push(px + (ux * s * k) / n, py + (uy * s * k) / n);
  return out;
}
