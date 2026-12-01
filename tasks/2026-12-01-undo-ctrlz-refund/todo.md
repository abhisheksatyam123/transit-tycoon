# Undo: Ctrl+Z alias + refund equals the build's own cost
- Status: done
- Created: 2026-12-01
- Goal: "keep going" -> Traficity recs #1 (Ctrl+Z undo) and #14 (refund must equal build cost); the user was asked A/B about Ctrl+Z, and the follow-up instruction was to continue without asking -> took recommended A (Ctrl+Z added, "!" kept).

## Tasks
- [x] T1 Ctrl+Z / Cmd+Z alias for undoBuild in ui/hotkeys.js shortcutTable (player binding of Ctrl+Z wins); undoKeysLabel for the Road Builder hint; help list rows for Ctrl+Z and road G / V / R
- [x] T2 buildUndo.undoLastBuild refunds cashBefore - currentCash -> exploit (build $450, spend $50,000, undo refunds $50,450). Refund the entry's own cost (cashBefore - cashAfter); old entries without cashAfter keep the old rule
- [x] T3 tests: undo refund == build cost per road type / path / bridge / tunnel / prefab / lanes, with spending and income in between
- [x] T4 verify (targeted, full suite, build, check:dist) and commit

## Result
- js/ui/hotkeys.js: shortcutTable adds Ctrl+Z (Cmd+Z) -> undoBuild unless the player bound Ctrl+Z elsewhere; UNDO_ALIAS, undoKeysLabel; READ_ONLY_HOTKEYS +4 rows (road G / V / R, Ctrl+Z). js/ui/windows/roadBuilder.js hint uses undoKeysLabel.
- js/simulation/buildUndo.js: undoLastBuild refunds entry.cashBefore - entry.cashAfter (old entries without cashAfter: old rule).
- Tests: tests/undoCtrlZ.test.js (4), tests/undoRefundExact.test.js (22: 5 road types, path, type upgrade, lane drag, roundabout, interchange x spend/income, tunnel, legacy entry); red check: old buildUndo.js fails 21/22. tests/roundAHonk.test.js read-only count 25 -> 29.
- Verification: full suite 4173 pass / 0 fail / 522 files (artifacts/full_suite.log); check-imports OK 1155; dist rebuilt, check:dist OK; Playwright artifacts/ctrlz_e2e.mjs: Control+z undoes the lane drag (4 -> 3), hint "Undo (Ctrl+Z or !)", no page errors.

## Log
- 2026-12-01 [lead] probe: buildCost 450, refunded 50450 after a 50000 spend
- 2026-12-01 [lead] fix + tests; full suite 4173/0; dist OK; Playwright Ctrl+Z OK; committing
