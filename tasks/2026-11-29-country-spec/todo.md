# Spec: current capabilities + path to a country management game
- Status: done
- Created: 2026-11-29
- Goal: "create a spec document which contains current capabilities of this project and how can we reach our goal of a country management game"

## Tasks
- [x] T1 [lead] write docs/SPEC_COUNTRY_MANAGEMENT.md from verified code facts
- [x] T2 [sub deepseek] fact-check every claim with file:line; report errors
- [x] T3 [lead] apply fixes, link from README

## Systems
- Inputs: docs/PLAYER_GUIDE.md (feature coverage), docs/ARCHITECTURE.md, scratchpad/wr-direction.md (R1-R3 done), tasks/2026-11-29-wr-r3-physical-resources.
- Facts: random maps 64-192 tiles/side (js/ui/windows/newGame.js:94); 2 economies: OpenTTD industries (js/config/industries.js, 31 cargos js/config/cargos.js) vs city supply chain (11 resources, 16 recipes js/config/supplyChain.js:39-58); lossy SUPPLY_TO_CARGO_MAP (js/simulation/supplyFreightBridge.js ~33).

## Result
- docs/SPEC_COUNTRY_MANAGEMENT.md (new) + README link; not committed (not requested).
- Verification: deepseek fact-check (artifacts/factcheck.md) found 6 errors (recipes 14 not 16, 23 engines, 12 aircraft/5 ships, traffic happiness weight, ledger file, city building categories) -> all fixed; 10 omissions -> folded into section 2; markdown tables consistent.

## Log
- 2026-11-29 13:55 [lead] task created
- 2026-11-29 14:07 [sub] T2 fact-check done: 6 WRONG (14 recipes not 16; 23 engines not 24; 12 aircraft/5 ships not 10/3; happiness omits traffic; finances.js is UI-only; 27-building list omits 5 factories), report artifacts/factcheck.md, tests 3774/0 fail
- 2026-11-29 14:07 [sub] done (opencode-go:deepseek-v4.1-flash): Fact-check country spec
- 2026-11-29 14:08 [lead] applied fact-check fixes, README link, task done
