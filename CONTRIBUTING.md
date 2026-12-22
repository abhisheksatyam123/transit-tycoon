# Contributing to Singularity

Thanks for helping! This guide follows the spirit of OpenTTD's contributor guide:
small focused changes, clear bug reports, and a codebase that stays easy to maintain.

## Using the issue tracker
Use issues for bug reports and well-defined feature requests. Search before opening a new one.

## Bug reports

A good bug report contains:
- What you did, what you expected, what happened instead.
- Browser + OS, game seed (New Game window) and in-game date.
- A save file (Save window -> *Export JSON*) that reproduces the problem, if possible.
- Console errors (DevTools -> Console).

## Feature requests
Describe the gameplay problem first, then the proposed solution. Features should fit the project
goals below. Large features (signals, aircraft, ships, multiplayer) should be discussed before coding.

## Pull requests
- One logical change per PR; keep diffs small and reviewable.
- Follow the architecture in `docs/ARCHITECTURE.md`:
  - `js/simulation/` stays **pure and deterministic**: no DOM, no `Math.random` (use the game RNG),
    all state in `game.state` so it can be saved.
  - Game data (cargo, industries, vehicles, costs) goes in `js/config/`, not in logic.
  - UI/renderer never mutate `game.state` directly; they call Game commands.
  - One responsibility per file; split files that grow beyond ~400 lines.
  - Named exports, JSDoc on exported functions, ES modules, no new runtime dependencies.
- Update `docs/ARCHITECTURE.md` (module map, state shape, Game API, data flow) when you change the state shape or Game API, and bump
  `state.version` with a migration in `js/simulation/core/save/save.js` if old saves would break.

### Pull request validation
Before opening a PR:
```sh
bun run check                             # imports resolve; boundaries, cycles, unreachable files
bun run lint                              # oxlint: real mistakes only, no style rules
bun run typecheck
bun run test                              # tests in tests/
bun run build:web && bun run check:dist
bun run dev                               # play-test the change; no console errors
```
CI (`.github/workflows/ci.yml`) runs the same on every push and pull request.

### Automatic checks
- Folder rules live in `tools/checks/config.js`: change them there when files move. `js/simulation/` and `js/config/`
  may not import UI, rendering, input, audio, network, main or workers; renderer and GPU code may not import UI or
  input; the simulation may not use DOM globals, randomness (`Math.random`, `crypto`), the clock (`new Date()`,
  `Date.now`, `performance.now`) or timers; no new import cycles
  (lazy `import()` does not count); every file must be reachable from `index.html`, a viewer, a worker or a tool.
- Existing violations are listed in `tools/checks/boundaries-allow.txt`, `cycles-allow.txt` and `lint-baseline.txt`.
  These lists only shrink: fix the finding instead of adding a line. The few allowed clock and timer uses
  carry a `# why` line. After a fix or a file move, run
  `bun tools/check-boundaries.js --prune` or `bun tools/lint.js --prune`.
- `bun run check:size` lists files over 1,000 lines. It never fails.
### Adding a diagnostic check
1. Pick the file: `js/simulation/diagnostics/diagChecksMap.js` (map/roads/tracks) or `diagChecksEntities.js` (vehicles,
   stations, traffic, finance). Keep new files under ~400 lines.
2. Write a pure `checkXxx(state)` that reads state only and returns Issues built with `mkIssue(id, severity, category, message, {x,y,...})`
   from `js/simulation/diagnostics/diagIssue.js`. Use `emitItems(items, family, severity, category, describe)` for lists; it aggregates above `AGG_LIMIT`.
3. Register it in `runDiagnostics` in `js/simulation/diagnostics/diagnostics.js`.
4. Add a test under `tests/` with a deliberately broken state that must produce the issue, and one clean state that must not.

Issue ids must be stable (they key the City Issues window). Use the `family:detail` pattern.
Tests live in `tests/`; run them with `bun run test`. Bug fixes should come with a test
that fails without the fix.

## Code reviews
Reviews focus on correctness, determinism, readability and fit with the project goals.
Be kind and specific; address all comments or explain why not.

## Use of AI
AI-assisted contributions are welcome if you understand, test and take responsibility for every
line you submit. Do not submit generated code you cannot explain.

## Project goals
- A faithful-feeling, approachable transport tycoon game that runs in any modern browser.
- Zero install for players, zero build step for developers.
- Deterministic simulation (same seed + same commands = same result), enabling tests,
  replays and future multiplayer.

## Legal stuff
Contributions must be your own work. OpenTTD is an inspiration only: do not copy its source
code, graphics, sounds or text into this repository.
