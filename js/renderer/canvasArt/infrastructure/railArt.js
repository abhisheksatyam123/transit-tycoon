/**
 * Path2D procedural rail & ballast art (render-only). Mirrors roadArt.js resolution (U = 128, ROAD_PAD_X = 4,
 * ROAD_PAD_Y = 2) and uses the same Path2D scratch compositor (drawItems) so rail tracks, ballast beds,
 * sleepers, tie-plates, steel rails, and water bridge decks render with crisp vector materiality.
 */
import { U, ROAD_PAD_X, ROAD_PAD_Y, ROAD_SEAM, polyD, drawItems } from './roadArt.js';

export { U, ROAD_PAD_X, ROAD_PAD_Y, ROAD_SEAM, drawItems };

export const RAIL_COLORS = {
  ballastShoulder: '#675e52',
  ballast: '#8a8071',
  ballastCrown: '#9a9080',
  ballastSpeckleDark: '#72685b',
  ballastSpeckleLight: '#ada393',
  ballastTrough: '#6b6256',
  sleeperTimber: '#4a3625',
  sleeperTimberGrain: '#5e4733',
  sleeperConcrete: '#7f7d76',
  sleeperConcreteGrain: '#93918a',
  tiePlate: '#2c2b2e',
  railWeb: '#2f3136',
  railPatina: '#5d4a3e',
  railHead: '#e4e8ee',
  parapet: '#2f3237',
  parapetJoint: '#484c52',
  parapetCoping: '#9a9ea4',
  parapetRim: '#c4c7cc',
  parapetShadow: '#35383e',
  deckBase: '#695847',
  deckPlank: '#524335',
};

const SLEEPER_STEP = 0.125;
const SLEEPER_ON = 0.036;
const RAIL_OFF = 0.09;

const mod = (a, m) => ((a % m) + m) % m;
const round1 = (v) => Math.round(v * 10) / 10;

/**
 * Offset a flat polyline [x0,y0,x1,y1,...] in canvas units by `d` along its local normal.
 * @param {number[]} p
 * @param {number} d
 * @returns {number[]}
 */
export function offsetPolyline(p, d) {
  const n = p.length >> 1;
  const out = new Array(p.length);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    const tx = p[2 * b] - p[2 * a], ty = p[2 * b + 1] - p[2 * a + 1];
    const ln = Math.hypot(tx, ty) || 1;
    out[2 * k] = p[2 * k] - (ty / ln) * d;
    out[2 * k + 1] = p[2 * k + 1] + (tx / ln) * d;
  }
  return out;
}

/**
 * Build vector scene items for one or more rail polylines in tile-local canvas space.
 * @param {{p:number[], t0:number, round?:boolean}[]} polys
 * @param {{bridge?:boolean, concrete?:boolean}} [opts]
 * @returns {object[]}
 */
export function railRibbonItems(polys, opts = {}) {
  if (!polys || !polys.length) return [];
  const C = RAIL_COLORS;
  const bridge = !!opts.bridge;
  const concrete = !!opts.concrete;
  const items = [];
  const ds = polys.map((q) => polyD(q.p));
  const sleeperPer = SLEEPER_STEP * U;
  const sleeperOffs = polys.map((q) => round1(mod(q.t0 * U, sleeperPer)));

  const strokeAll = (stroke, w, role, cap = 'butt') => {
    for (let k = 0; k < ds.length; k++) {
      items.push({ d: ds[k], stroke, w, cap: polys[k].round && cap === 'round' ? 'round' : cap, role });
    }
  };
  const dashAll = (stroke, w, dash, period, role, phaseOff = 0) => {
    for (let k = 0; k < ds.length; k++) {
      const off = round1(mod((polys[k].t0 - phaseOff) * U, period * U));
      items.push({ d: ds[k], stroke, w, cap: 'butt', dash: [dash[0] * U, dash[1] * U], off, role });
    }
  };

  if (bridge) {
    // Bridge-deck mode over water: parapets, expansion joints, coping highlight, deck planks, trough
    strokeAll(C.parapet, 0.50 * U, 'parapet');
    dashAll(C.parapetJoint, 0.48 * U, [0.012, 0.488], 0.5, 'parapet-joint');
    strokeAll(C.parapetCoping, 0.45 * U, 'parapet-coping');
    strokeAll(C.parapetRim, 0.43 * U, 'rim');
    strokeAll(C.parapetShadow, 0.40 * U, 'parapet-shadow');
    strokeAll(C.deckBase, 0.38 * U, 'deck');
    dashAll(C.deckPlank, 0.36 * U, [0.025, 0.045], 0.07, 'deck-plank');
    strokeAll(C.ballastTrough, 0.28 * U, 'ballast');
  } else {
    // Crushed-stone ballast bed with sloped shoulder shading, gravel speckle, centre-trough shadow & oil patina
    strokeAll(C.ballastShoulder, 0.45 * U, 'ballast-shoulder', 'round');
    strokeAll(C.ballast, 0.39 * U, 'ballast', 'round');
    strokeAll(C.ballastCrown, 0.31 * U, 'ballast-crown', 'round');
    for (const side of [-1, 1]) {
      const off = side * 0.14 * U;
      for (let k = 0; k < polys.length; k++) {
        const sp = polyD(offsetPolyline(polys[k].p, off));
        const off1 = round1(mod(polys[k].t0 * U, 0.08 * U));
        const off2 = round1(mod((polys[k].t0 + 0.03) * U, 0.09 * U));
        items.push({ d: sp, stroke: C.ballastSpeckleDark, w: 0.032 * U, cap: 'butt', dash: [0.016 * U, 0.064 * U], off: off1, role: 'ballast-speckle' });
        items.push({ d: sp, stroke: C.ballastSpeckleLight, w: 0.022 * U, cap: 'butt', dash: [0.012 * U, 0.078 * U], off: off2, role: 'ballast-speckle' });
      }
    }
    strokeAll(C.ballastTrough, 0.13 * U, 'ballast-trough');
    strokeAll('rgba(30, 28, 26, 0.18)', 0.08 * U, 'ballast-oil');
  }

  // Weathered timber / concrete sleepers
  const sleeperCol = concrete ? C.sleeperConcrete : C.sleeperTimber;
  const grainCol = concrete ? C.sleeperConcreteGrain : C.sleeperTimberGrain;
  for (let k = 0; k < ds.length; k++) {
    items.push({
      d: ds[k], stroke: sleeperCol, w: 0.28 * U, cap: 'butt',
      dash: [SLEEPER_ON * U, (SLEEPER_STEP - SLEEPER_ON) * U], off: sleeperOffs[k], role: 'sleeper',
    });
    items.push({
      d: ds[k], stroke: grainCol, w: 0.24 * U, cap: 'butt',
      dash: [0.016 * U, (SLEEPER_STEP - 0.016) * U], off: sleeperOffs[k], role: 'sleeper-grain',
    });
  }

  // Dual steel rails: iron tie-plates/clips + dark web + patina + weathered fishplate joints + specular railhead highlight
  for (const side of [-1, 1]) {
    const railOff = side * RAIL_OFF * U;
    for (let k = 0; k < polys.length; k++) {
      const rd = polyD(offsetPolyline(polys[k].p, railOff));
      const jointOff = round1(mod((polys[k].t0 + (side > 0 ? 0.25 : 0)) * U, 0.5 * U));
      items.push({
        d: rd, stroke: C.tiePlate, w: 0.044 * U, cap: 'butt',
        dash: [0.040 * U, (SLEEPER_STEP - 0.040) * U], off: sleeperOffs[k], role: 'tie-plate',
      });
      items.push({ d: rd, stroke: C.railWeb, w: 0.028 * U, cap: 'butt', role: 'rail-web' });
      items.push({ d: rd, stroke: C.railPatina, w: 0.019 * U, cap: 'butt', role: 'rail-patina' });
      items.push({
        d: rd, stroke: '#475569', w: 0.036 * U, cap: 'butt',
        dash: [0.022 * U, 0.478 * U], off: jointOff, role: 'fishplate',
      });
      items.push({ d: rd, stroke: C.railHead, w: 0.010 * U, cap: 'butt', role: 'rail-head' });
    }
  }

  return items;
}
