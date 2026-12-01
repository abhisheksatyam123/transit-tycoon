# Circle ghost not round; circle deforms when roads are linked to it
- Status: done (round 3)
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

## Round 2: "still deformation of circle on tile 35,53; ghost is also not circle while building circle"
- Findings: on flat ground ghost and built are exactly round. On slopes: (a) ghost heightAt rounded to the nearest tile's
  average height -> steps at every tile edge (bumpy ghost); (b) the built road follows the terrain (overlay
  repro2/overlay_crop.png: built ribbon == exact circle draped with surfaceH), so on a hill the circle bends with the slopes.
- [x] R1 ghost drapes on heights.surfaceH (continuous), segments subdivided to 0.25 tile (ghostRibbon.js drapeGhostPoints)
- [x] R2 user control: Road Builder > Draw > "Ground under the circle / curve": Follow terrain (default) / Level ground
  (lineDrag option ground; game.buildRoadPath levelGround = level corner tiles to the median height + build, one action/undo,
  dry run on a shadow state; refused with reason next to water / under buildings). Ghost drawn at the levelled height,
  levelled tiles shown as earth-tone diamonds, label "Build: 32 road · Level ground: N tiles · $X".
- [x] R3 tests/roadLevelGround.test.js (8); Playwright circ_level2.mjs (artifacts/level/*), rb_ground_e2e.mjs
- [x] R4 full suite, dist, commit, index
- Round 2 result: ghost now drapes exactly like the built road (artifacts/fix1, level/follow_*). Level ground: ring tiles
  32/32 flat at one height, built ring is a true ellipse (level/level_built.png vs follow_built.png). Level height = the
  height of shore/building tiles when they all agree, else the lower median. Verification: tests/roadLevelGround.test.js (9);
  full suite 4220 pass / 0 fail / 528 files (artifacts/full_suite3.log); check-imports OK 1164; dist rebuilt, check:dist OK
  2235 files; Playwright circ_level2.mjs + rb_ground_e2e.mjs, no page errors.
- Limits: Follow terrain stays the default (levelling spends money and reshapes land); levelling is refused (with the
  reason) when the cascade must change water, shore with mixed heights, buildings, bridges or tunnels; junction tiles
  where other roads cross the ring keep their axis-aligned crossing art.

## Round 3: "ghost of circle still not circle; circle deformed when I add roads" (user screenshot: spurs on every tile of the west side)
- Cause: every junction on the ring was a graph node drawn with the axis-aligned junction sprite, and the ring edges
  between them were 0-1 tiles long (too short for the stored shape: SHAPE_MIN_RUN 3) -> the generic fit drew a straight
  staircase. A circle drawn over existing road tiles also did not store its shape on them.
- [x] net/index.js through junctions: a degree>=3 junction with two arms on one stored ring is drawn by the ribbons:
  the ring runs on its ellipse across the tile (both ring edges end on the same ellipse point, same tangent), the joining
  road runs on into the ring carriageway (shapeFit.spurIntoRing) -> clean T mouths. net.through = ring arm bits.
- [x] cmdTrack buildLine: existing road tiles on a Circle/Curve line take its rshape when they have none.
- [x] tests/roadShapeThrough.test.js (6); Playwright ring_spurs.mjs / ring_over.mjs before (HEAD on :5198) vs after
  (artifacts/spurs/*): staircase -> round ring; circle drawn across existing spurs: round ghost and round built ring.
- Limit: the ghost of a NEW spur shows its junction tile with the per-tile junction art until it is built.
- Round 3 verification: full suite 4226 pass / 0 fail / 529 files (artifacts/full_suite4.log); check-imports OK 1165; dist rebuilt + check:dist OK.
