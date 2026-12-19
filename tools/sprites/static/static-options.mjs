// static-options.mjs - bake options for static GLBs (vehicles, ships, aircraft, buildings, trees, props), per category
// with optional per-id overrides. Used by build-assets.mjs (and hashed into each static job's cache signature).
//
//   pivot      'bbox'  ground centre of the GLB bbox (default)
//              'trunk' trunk base: lowest narrow trunk slice (x/z) at the bbox floor (y). Trees use it so the root stays
//                      fixed for runtime wind shear and yaw variants, even with an off-centre canopy, roots or a log.
//   heightPx   fit the model height to this many atlas px (overrides pxPerUnit). Trees: one size for every species;
//              the game scales each tree to its own world height (glbStatics.js drawGlbTree uses pivotInRect.y).
//   pxPerUnit  atlas px per GLB unit when heightPx is not set (buildings ignore both: they fit the footprint diamond).
//   maxCell    largest square cell (px); the scale is reduced to fit.
export const CATEGORY_DEFAULTS = {
  vehicles: { pivot: 'bbox', pxPerUnit: 100, maxCell: 512 },
  ships: { pivot: 'bbox', pxPerUnit: 100, maxCell: 512 },
  aircraft: { pivot: 'bbox', pxPerUnit: 100, maxCell: 512 },
  buildings: { pivot: 'bbox', pxPerUnit: 100, maxCell: 512, bakeScale: 1 },
  trees: { pivot: 'trunk', heightPx: 192, maxCell: 512 },
  props: { pivot: 'bbox', pxPerUnit: 100, maxCell: 512 },
};

// per-id overrides, keyed '<category>/<id>'
export const OVERRIDES = {
};

export function staticOptions(category, id) {
  const base = CATEGORY_DEFAULTS[category];
  if (!base) throw new Error('static-options: unknown static category ' + category);
  return { ...base, ...(OVERRIDES[category + '/' + id] || {}) };
}
