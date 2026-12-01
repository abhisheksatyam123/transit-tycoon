# Circle ghost not round; circle deforms when roads are linked to it
- Status: done
- Created: 2026-12-01
- Goal: "When i build circle the ghost circle is not circle but constructed circle is circle" + "when i link roads to the circle the circle is deformed" + "fix this aggressive deformation of road while connecting, give more control to user".

## Findings
- Ghost and built ring are both DP-simplified + filleted polygons (smoothLoop): rounded-square look, ghost lumpier (radius 4.24..5.03 for r=5 in Moscow e2e).
- Linking a spur splits the ring into open edges between junction nodes; each is re-fitted with axis leads + corridor DP -> flat sides and kinks (artifacts/before/grid.png).
- The drawn geometry (centre, radii) is lost after the build: the renderer only sees 4-dir tile bits.

## Plan
- [x] T1 routeFor returns geom [cx,cy,a,b] for circle/curve; buildLine stores tile.rshape on new road tiles (cleared on new plain road / strip)
- [x] T2 net: runs of >=3 tiles with the same rshape are drawn on the exact ellipse (blend to node edge points); loops = exact closed ellipse
- [x] T3 ghost uses the exact ellipse too
- [x] T4 user control: Road Builder Draw "When joining roads: Keep exact shape / Smooth to fit" (option fit), hotkey-free; exact default
- [x] T5 tests + Playwright before/after; full suite; dist; commit

## Result
- Circle / Curve roads store their ellipse on the new tiles (tile.rshape, cmdTrack buildLine; cleared when the road bit is stripped or a plain road is built on a fresh tile). Net (net/shapeFit.js + index.js shapedPts) draws shaped runs on the exact ellipse; a full ring is an exact closed circle; joined roads only bend the last ~0.7 tile into the junction.
- Ghost uses the same ellipse (pv.shapeGeom), so ghost == built.
- User control: Road Builder > Draw > "When roads join the circle / curve": Keep exact shape (default) / Smooth to fit (old generic fit); shown only for Circle / Curve; tool option `fit`.
- Numbers (Moscow, r=5, two roads joined): radius range 4.07..5.03 before -> 5.00..5.02 after (artifacts/before/grid.png vs after/grid.png).
- Verification: full suite 4211 pass / 0 fail / 527 files; tests/roadShapeExact.test.js (12); dist rebuilt + check:dist OK; Playwright circle_e2e.mjs, rb_fit_e2e.mjs (no page errors).
- Limit: Curve drags verified by unit tests only (no screenshot); roads built before this change have no stored shape and keep the old fit.
