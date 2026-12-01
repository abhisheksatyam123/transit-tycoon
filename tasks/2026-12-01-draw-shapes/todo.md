# Draw shapes: circle not round, diagonal and curve not visible
- Status: done
- Created: 2026-12-01
- Goal: "In draw section circle is not looking like circle and diagonal and curve is not seen"

## Tasks
- [x] T1 [lead] reproduce: screenshots of each shape (artifacts/shapes.mjs, circles.mjs, loop_probe.js)
- [x] T2 [sub] fix closed-loop road rendering (gaps) + smooth ribbon ghost for diag/curve/circle

## Systems
- Bug A (built circle has gaps): renderer/net/index.js loop pass (~165-170) seeds addEdge at tile i but walk() never pushes the seed into `tiles` (loop_probe: 40 ring tiles, edge has 39) -> byTile misses it; smoothPath(loop:true) in net/fit.js does not wrap (no smoothing/closing between last and first point). Visible in artifacts/circles_iso.png (r=3,5,8 rings all broken).
- Bug B (ghost staircase): renderer/layers/buildGhost.js draws svgJunctionSprite per plan tile -> diag/curve/circle preview is a zig-zag of tile pieces (diag_ghost.png, curve_ghost.png, circle_ghost.png) while the built road is smoothed by net/fit.js.
- Not a bug: tile-diagonal (x+1,y+1) is screen-vertical in iso; a world circle is a 2:1 ellipse on screen.

## Result
- Commits: none (uncommitted).
- Fixes: net/index.js loop edges include seed tile; net/fit.js smoothLoop (closed cyclic smoothing); layers/ghostRibbon.js (new) smooth ribbon ghost for diag/curve/circle, used by buildGhost.js; lead: lineDrag.js effShape -> single-tile hover/click with Diagonal/Curve builds the plain piece instead of red "Bad path".
- Verification: full suite 4132/0 (artifacts/T2_full.log, before lead fix) + 53 related tests 0 fail after; open-edge render hash pinned unchanged (tests/netOpenEdges.test.js); check-imports OK 1151; Playwright dev + hosted dist: diag/curve/circle drags ok, built circles r=3/5/8 closed smooth (artifacts/lead/*.png). dist rebuilt 20.68 MB.

## Log
- 2026-12-01 12:30 [lead] task created
- 2026-12-01 09:25 [sub] done (anthropic:claude-haiku-5-5): Fix loop gaps + smooth shape ghost
- 2026-12-01 13:40 [lead] verified; single-tile diag/curve hover fix; dist rebuilt; done
