# Road Builder: drag lane tool (+1 / -1 lane along a road)
- Status: done
- Created: 2026-12-01
- Goal: "keep going" -> next Traficity rec (#5): add lanes along an existing road. Today addLane/removeLane are per-tile click tools (trafficInfra.js ~238-283), hidden in the toolbar Road+ list, not in the Road Builder panel.

## Tasks
- [x] T1 sim: laneControl.adjustRoadLanes(state, company, coords, delta, opts) batch (dryRun, money check, lane base = visualLanes so Moscow avenues don't shrink); single-tile add/remove delegate
- [x] T2 game.js: adjustRoadLanes(x0,y0,x1,y1,delta,opts): dryRun+plan -> sandboxPlan; else _withUndo (one entry per drag)
- [x] T3 UI: addLane/removeLane become createLineTool drag tools (plan ghost, hover ghost); Road Builder "Lanes" mode + "+1 / -1" chips
- [x] T4 tests (sim + undo + panel), update execCallbacks test for drag tools
- [x] T5 verify: targeted tests, full suite (detached), import check, build + check:dist, Playwright screenshot; commit

## Systems
- laneControl.js addRoadLane/removeRoadLane: base count getRoadLaneCount (roadLanes | 4 highway | 2) ignores tile.avenue; visualLanes (config/roadTypes.js:61) uses AVENUE_LANES -> a Moscow 6-lane avenue would drop to 3 on +1.
- lineDrag.createLineTool: no `layer` = plain L drag (lTiles); dry run with {dryRun, plan} -> plan ghost; hover ghost only for road layer / ghostRect.
- buildPreview.planEntry: lane-only change -> op 'upgrade', lanes field.

## Result
- Sim: js/simulation/laneControl.js adjustRoadLanes (batch +1/-1, skips non-road and at-limit tiles, base = visualLanes so Moscow avenue classes are not narrowed; removing never sets highway speed); addRoadLane/removeRoadLane delegate.
- js/simulation/game.js: adjustRoadLanes(x0,y0,x1,y1,delta,opts) (plan dry run via sandboxPlan; one undo entry per drag); single-tile dry runs now report the real cost (were fixed 1500/500).
- UI: js/ui/tools/trafficInfra.js lane tools are createLineTool drag tools (exact plan ghost, hover ghost, label "+1 lane: 8 road → 3 lanes · $360"); js/ui/tools/lineDrag.js opt-in `hover` and `summary`; js/ui/windows/roadBuilder.js Lanes mode + "+1 lane / −1 lane" chips (hint shows the current undo key); css/roadBuilder.css; Construction Hub descriptions.
- Tests: tests/roadLaneDrag.test.js (10), tests/execCallbacks.test.js and tests/roadBuilderUi.test.js updated.
- Verification: full suite 4147 pass / 0 fail / 520 files (artifacts/full_suite.log); check-imports OK 1153; dist rebuilt, check:dist OK (2235 files, 20.69 MB); Playwright artifacts/lanes_e2e.mjs on :5199: Lanes button -> addLane, mouse drag 8 tiles -> all 3 lanes, second drag 4, undo key (!) -> 3, remove chip hover OK, no page errors (screenshots 1-4).
- Found: undo is bound to "!" (Shift+1), not Ctrl+Z (ui/hotkeys.js:76).

## Log
- 2026-12-01 [lead] task created (no subagents in this session mode; lead implements)
- 2026-12-01 [lead] T1-T4 implemented; targeted 49/0; e2e found a test-geometry miss (drag started under the panel) and the wrong Ctrl+Z hint -> hint now reads the undo binding
- 2026-12-01 [lead] verified: full suite 4147/0, dist OK, Playwright OK; committing
