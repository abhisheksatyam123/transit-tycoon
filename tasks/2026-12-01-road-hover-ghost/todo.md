# Exact transparent build/delete preview (road types, components, bulldoze)
- Status: done
- Created: 2026-12-01
- Goal: "building and deleting things is very hard if we dont know what exactly is getting built i want you to show exactly what we are going to build once we select the road type. it should show a transparent thing"

## Tasks
- [x] T1 [sub] sim: dryRun returns exact `plan` (buildLine road, upgradeRoadLine, demolish, all road components via sandbox); real dryRun for cloverleaf/trumpet
- [x] T2 [sub] render/UI: hover ghost at cursor as soon as road tool/type is active; ghost drawn from res.plan; bulldoze red ghost of exactly what is removed; component tools show translucent layout; summary label
- [x] T3 [lead] integrate + verify: tests, Playwright screenshots (hover, drag, upgrade, bulldoze, roundabout, cloverleaf), dist

## Systems
- Today: lineDrag.js move() without drag sets preview {tiles:[t]} (plain diamond); drag preview = {tiles, ok, label, roadType, upgrade, path} -> layers/roadGhost.js guesses masks (ghostMasks). Demolish = createLineTool rectangle, plain diamonds. Component tools (ui/tools/trafficInfra.js) preview footprint diamonds only; game.buildCloverleafInterchange/buildTrumpetInterchange dryRun return fake {ok:true,cost} (game.js ~586-592); buildRoundaboutSized ignores dryRun inside trafficPrefabs (check!).
- CONTRACT (plan): every dryRun result may carry `plan: PlanTile[]`, PlanTile = { x, y, op:'build'|'upgrade'|'remove', layer:'road'|'rail'|'other', road?:0..15 final road mask, roadType?:id, lanes?:n, highway?:bool, oneWay?:0|1|2, island?:bool, kind?:string (demolish job kind) }.
- CONTRACT (overlay): app.renderer.overlay.preview = { tiles, ok, label, plan?: PlanTile[], roadType?, upgrade?, path? }. Renderer draws plan when present (road build/upgrade = translucent real road art in type width; remove = red translucent), falls back to old behaviour otherwise.

## Result
- Commits: none (uncommitted on main).
- Sim: js/simulation/buildPreview.js (new, sandboxPlan: real command on copy-on-write shadow state, diff -> plan); cmdTrack.js buildLine/demolish return exact plan when {dryRun, plan:true} (opt-in; plain dryRun unchanged/fast for AI + tileInfo); roadTypeBuild.js upgrade plan; game.js 5 road components dryRun via sandbox (fixes: buildRoundaboutSized dryRun really built; cloverleaf/trumpet returned fake cost 48000/28000, real 6400).
- UI/render: js/renderer/layers/buildGhost.js (new); renderer.js hook; ui/tools/lineDrag.js hover ghost without drag + plan; demolish.js rect; trafficInfra.js previewOf(). Lead fix: demolish neighbours that keep road are not counted/drawn; island noun.
- Verification: full suite 4095/2 fail -> the 2 were lead tests added mid-run, pass now (90/0 in 6 related files); check-imports OK 1145; Playwright artifacts/lead_ghost.mjs dev + hosted dist, screenshots artifacts/lead/01-09; perf ~6 ms per plan dryRun on Moscow (memoised per tile). dist rebuilt 20.61 MB; core_smoke OK.
- Follow-ups: upgradeHighway/traffic lights have no plan; demolish job kind says 'track' for road tiles (label uses layer, fine).

## Log
- 2026-12-01 09:10 [lead] task created; contract written; T1+T2 delegated in parallel
- 2026-12-01 08:13 [sub] T1 sim: dryRun plan added (buildLine/demolish via buildPreview sandbox, upgradeRoadLine direct, 5 components); tests/buildPlan.test.js 18 pass; full run pending
- 2026-12-01 08:18 [sub] T2 render/UI: hover ghost (plan or fallback), demolish red ghost, component plan layouts, buildGhost.js + 22 tests; screenshots in artifacts (drag/upgrade/house-bulldoze drags partly unverified)
- 2026-12-01 08:18 [sub] done (anthropic:claude-haiku-5-5): T2 render/UI: transparent ghost
- 2026-12-01 08:23 [sub] done (anthropic:claude-haiku-5-5): T1 sim: exact dryRun build plan
- 2026-12-01 10:30 [lead] verified + plan opt-in perf fix + trim fix; dist rebuilt; done
