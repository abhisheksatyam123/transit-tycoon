/**
 * Terraform brush size preference (UI only: localStorage 'tt.terraform' = {"size":N}, never the save).
 */
export const BRUSH_MIN = 1;
export const BRUSH_MAX = 8;
const KEY = 'tt.terraform';

/** @param {unknown} n @returns {number} n clamped to 1..8 (default 1) */
export function clampBrush(n) {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) ? Math.max(BRUSH_MIN, Math.min(BRUSH_MAX, v)) : BRUSH_MIN;
}

/** @param {string|null} raw */
export function parseBrushPrefs(raw) {
  try { return { size: clampBrush(JSON.parse(raw || '{}').size) }; } catch { return { size: BRUSH_MIN }; }
}

export function loadBrushSize() {
  try { return parseBrushPrefs(typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)).size; } catch { return BRUSH_MIN; }
}

export function saveBrushSize(size) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify({ size: clampBrush(size) })); } catch { /* not remembered */ }
}

/** OpenLoco vertical drag: 16 screen px per step. Up (smaller y) = positive = raise steps. */
export const DRAG_STEP_PX = 16;
/** @returns {number} whole steps (truncated toward 0) for a press at startY now at curY */
export function dragSteps(startY, curY, px = DRAG_STEP_PX) {
  const s = Math.trunc((startY - curY) / px);
  return s === 0 ? 0 : s;
}

/** Preview label for a raise/lower brush: "Raise $X / Lower $Y · Size N" (estimates from estimateTerraform). */
export function brushLabel(raise, lower, size, fmt) {
  const part = (name, e) => (e.cost ? name + ' ' + fmt(e.cost) : e.ok ? name + ' free' : name + ' \u2717 ' + e.error);
  return part('Raise', raise) + ' / ' + part('Lower', lower) + ' \u00b7 Size ' + size;
}
