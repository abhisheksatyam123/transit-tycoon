# Toolbar groups (Rail/Road/Water/Air) + diagonal roads look diagonal
- Status: done
- Created: 2026-12-01
- Goal: "group tools properly all rail, road, ship, air related tools should be merged into 1 icon and diagonal should look diagonal not zig-zag"; "make sure tools are pretty and easy to use". Done by the lead alone (no subagent tool in this session).

## Tasks
- [x] T1 toolbar: TOP_TOOLS = demolish, query; Rail/Road/Water/Air groups hold every mode tool; sectioned (column) flyouts with headings
- [x] T2 tests updated (d9TerminalTools, toolbarCityTools, featuresUi, cheats) + new test for grouping
- [x] T3 Playwright screenshots: toolbar + each flyout, compact drawer
- [x] T4 diagonal: staircase road renders as straight 45° ribbon (ghost + built)
- [x] T5 tests + Playwright screenshots for diagonal
- [x] T6 full suite, build dist, commit

## Result
- Toolbar: top row = Rail, Road, Water, Air, Landscape groups + Demolish, Query. Every rail/road/water/air tool is behind its mode icon; flyouts show headed columns (Rail: Track | Stations & depots; Road: Roads | Stops & depots | Junctions; Water: Ports | Waterways; Air: Airports | Helicopters; Landscape: Land | Towns & industry). Distinct icons for 17 tools that used to share road/airport/bus/query glyphs. Arrow Left/Right jump columns; editor mode hides empty columns; phone drawer sections Rail/Road/Water/Air/Landscape/General. Hotkeys 1-0 unchanged.
- Diagonal: free road dead ends are ribbon-drawn (net freeA/freeB, round caps) instead of axis-aligned stub sprites, so a 1:1 Diagonal drag builds/previews as one straight 45° line (max deviation 0 vs 0.354 before; ghost 0 vs 0.707). Ends that join existing roads keep the axis lead into the junction. Renderer repaints the chunks along a whole re-fitted edge (fixes a stale sliver at the far end).
- Verification: full suite 4199 pass / 0 fail / 526 files (artifacts/full_suite.log); dist rebuilt, check:dist OK; Playwright: artifacts/toolbar_e2e.mjs (after/, hosted/), toolbar_editor_kbd.mjs, diag_e2e.mjs (diag_before/ vs diag_after/, diag_single/).
