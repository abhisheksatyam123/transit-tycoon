/**
 * Road driving-side and per-lane lateral geometry (render-only): computes exact
 * lane-center offsets from a road's drawn centerline (matching js/renderer/canvasArt/infrastructure/roadArt.js
 * carriageway half-widths and planted/painted medians) for 1..6 lane roads,
 * one-way streets, highways, boulevards, roundabouts, and overtaking.
 * Pure data + math; imports only config/transport/roadTypes.js.
 */
import { visualLanes, carriageHalfWidth } from './roadTypes.js';

/** Legacy nominal lane offset (kept for backward compatibility). */
export const LANE_OFFSET = 0.2;
/**
 * Road driving side (settings roadSide): +1 = right-hand traffic (default), -1 = left-hand. Render-only:
 * the sim lane keys and occupancy are side-agnostic. Set once per frame by the renderer from the setting.
 */
export const roadSideSign = { value: 1 };
/** Legacy highway lane offset (kept for backward compatibility). */
export const HWY_LANE_OFFSET = 0.23;

/**
 * Exact lateral carriageway & lane geometry for a road tile (all units in tiles),
 * synchronized 1-to-1 with `roadBands()` in `js/renderer/canvasArt/infrastructure/roadArt.js`.
 * @param {any} tile
 * @returns {{lanes:number, hwy:boolean, oneWay:boolean, outerEdge:number, medianHalf:number, cruise:number, pass:number, forwardLanes:number[]}}
 */
export function roadLaneGeometry(tile) {
  const lanes = tile ? (visualLanes(tile) || 2) : 2;
  const hwy = !!(tile && (tile.highway === 1 || tile.roadHighway));
  const oneWay = !!(tile && tile.oneWay);
  const A = carriageHalfWidth(lanes);
  // Outer drivable asphalt edge (matches roadArt.js roadBands)
  const outerEdge = hwy ? Math.min(0.5, A + 0.09) - 0.026 : Math.max(0.06, A - 0.012);
  // Center divider / planted median half-width (matches roadArt.js roadBands)
  const medianHalf = oneWay
    ? 0
    : hwy
      ? 0.068
      : lanes >= 6
        ? 0.038
        : lanes >= 4
          ? 0.024
          : lanes === 2
            ? 0.008
            : 0;

  if (lanes <= 1) {
    return { lanes: 1, hwy, oneWay, outerEdge, medianHalf: 0, cruise: 0, pass: 0, forwardLanes: [0] };
  }

  if (oneWay) {
    // All `lanes` travel in the same direction across [-outerEdge .. +outerEdge]
    const span = 2 * outerEdge;
    const forwardLanes = [];
    for (let k = 0; k < lanes; k++) {
      // Ordered outermost right (+outer) to innermost left (-outer)
      const frac = (lanes - 1 - k + 0.5) / lanes;
      forwardLanes.push(-outerEdge + frac * span);
    }
    const cruise = forwardLanes[0];
    const pass = forwardLanes[Math.min(1, forwardLanes.length - 1)];
    return { lanes, hwy, oneWay, outerEdge, medianHalf: 0, cruise, pass, forwardLanes };
  }

  if (lanes === 2) {
    const mid = (medianHalf + outerEdge) / 2;
    return { lanes, hwy, oneWay, outerEdge, medianHalf, cruise: mid, pass: -mid, forwardLanes: [mid] };
  }

  if (lanes === 3) {
    const outer = (outerEdge * 2) / 3;
    return { lanes, hwy, oneWay, outerEdge, medianHalf: 0, cruise: outer, pass: 0, forwardLanes: [outer, 0] };
  }

  // 4, 5, or 6+ lane divided/arterial roads: keep BOTH cruise and overtake strictly
  // on the vehicle's own side of the center double-yellow / planted median!
  const perDir = lanes >= 6 ? 3 : 2;
  const bandW = Math.max(0.04, outerEdge - medianHalf);
  const forwardLanes = [];
  for (let k = 0; k < perDir; k++) {
    // k=0 outermost (cruising), k=perDir-1 innermost (fast/passing)
    const frac = (perDir - 1 - k + 0.5) / perDir;
    forwardLanes.push(medianHalf + frac * bandW);
  }
  const cruise = forwardLanes[0];
  const pass = forwardLanes[forwardLanes.length - 1];
  return { lanes, hwy, oneWay, outerEdge, medianHalf, cruise, pass, forwardLanes };
}

/**
 * Signed lateral offset (tile units, + = right of travel heading) for a road vehicle
 * on `tile`, accounting for lane count, median, one-way, driving side (RHT/LHT),
 * optional multi-lane slot, and smooth overtaking interpolation.
 * @param {any} tile
 * @param {{overtakeFrac?:number, sideSign?:number, laneSlot?:number}} [opts]
 * @returns {number}
 */
export function roadLaneOffset(tile, opts = {}) {
  const g = roadLaneGeometry(tile);
  const side = opts.sideSign !== undefined ? opts.sideSign : roadSideSign.value;
  const ot = Math.max(0, Math.min(1, Number(opts.overtakeFrac) || 0));
  let base = g.cruise;
  if (Number.isInteger(opts.laneSlot) && opts.laneSlot > 0 && g.forwardLanes.length > 1) {
    base = g.forwardLanes[opts.laneSlot % g.forwardLanes.length];
  }
  const target = g.pass;
  const unsigned = base + (target - base) * ot;
  return unsigned * side;
}
