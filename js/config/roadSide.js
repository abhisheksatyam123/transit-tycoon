/**
 * Road driving-side geometry (render-only): lane offsets from a road's centre line and the side sign.
 * Used by the road-vehicle and road-overtake drawing in js/renderer/layers/objects.js.
 */

/** Lane offset from the road centre line (tile units), right-hand traffic. */
export const LANE_OFFSET = 0.2;
/**
 * Road driving side (settings roadSide): +1 = right-hand traffic (default), -1 = left-hand. Render-only:
 * the sim lane keys and occupancy are side-agnostic. Set once per frame by the renderer from the setting.
 */
export const roadSideSign = { value: 1 };
/** Highway (4-lane) lane offset (tile units), right-hand traffic. */
export const HWY_LANE_OFFSET = 0.23;
