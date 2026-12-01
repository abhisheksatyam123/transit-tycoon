# Local authority refusal off (for now)
- Status: done
- Created: 2026-12-01
- Goal: "at tile 113 94 i can see road but when i am trying to bulldoze i am facing problem" -> "for now turn off local authority refusal"

## Findings
- Moscow 113,94 = town-owned primary avenue (Tagansky), no building. Bulldoze dry run ok at start; it fails with "Vehicle in the way" ~4% of checks (buses passing) and with "<town>'s local authority refuses" once the company rating drops below the tolerance threshold (demolishRefusal -> refusalAt).
- Every refusal goes through townAuthority.refusalAt (station, road stop, waypoint, demolish).

## Tasks
- [x] T1 feature flag townAuthorityRefusal (js/config/features.js, shipped false); refusalAt returns null while off. Ratings, penalties, town actions unchanged.
- [x] T2 tests: tests/townAuthorityRefusalFlag.test.js (3), features.test.js defaults; settings help notes the flag
- [x] T3 verify + commit

## Result
- Files: js/config/features.js, js/simulation/townAuthority.js, js/ui/settingsGroups.js, tests/features.test.js, tests/townAuthorityRefusalFlag.test.js.
- Verification: full suite 4186 pass / 0 fail / 524 files (artifacts/full_suite.log); dist rebuilt + check:dist OK; Playwright artifacts/bulldoze_e2e.mjs on Moscow :5199: all town ratings -1000 ("Appalling"), demolish tool click on 113,94 -> "Remove: 1 road · $40", road removed, no page errors.
- Turn back on: set townAuthorityRefusal: true in DEFAULT_FEATURES.
