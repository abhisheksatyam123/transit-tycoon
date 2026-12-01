# Road Builder architecture (Traficity-inspired)

Scope: how the player picks a road type, draws roads, and places components (intersections, roundabouts,
flyovers, interchanges, ramps). Inspiration: Traficity-style road building (pick a road type, draw it,
junctions form automatically, components are placed as whole pieces). Traficity's internals are not
documented to us; this design borrows the UX ideas, not its code.

## 1. What exists today (verified 2026-11-30)

| Area | Today | Evidence |
|---|---|---|
| Road types | 4 types (Street 2, Avenue 4, Boulevard 6, Highway 4); picked by `H` cycling or 4 buttons | `js/config/roadTypes.js`, `js/ui/tools/lineDrag.js:152` |
| Type storage | loose tile fields: `roadLanes`, `highway`, `roadHighway`, `avenue` (Moscow class) | `js/simulation/laneControl.js:36-45`, `roadTypes.visualLanes` |
| Draw modes | shapes L / Diagonal / Curve / Circle (`C`), level Surface / Tunnel / Bridge (`U`), bridge type (`K`) | `js/simulation/shapes.js:11`, `lineDrag.js:49-130` |
| Components | 6 prefabs as SEPARATE tools: mini/3x3/5x5 roundabout, diamond interchange, cloverleaf, trumpet | `js/simulation/trafficPrefabs.js`, `trafficInfra.js`, `js/ui/tools/trafficInfra.js` |
| Component storage | stamped as plain road bits; only marker fields (`roundaboutIsland`, `interchange`); no entity, no rotation (except trumpet `R`), no demolish/upgrade as a unit | `artifacts/prefab_probe.js` output |
| Grade separation | NONE for road over road. Diamond, cloverleaf and trumpet centres are flat 4-way junctions (`road=15`, no deck). A road bridge across a road is refused | `prefab_probe.js`; `landBridges.js:29` (bridge layer must be free) |
| Levels in sim | pathfinder node = tile index; one road bitmask per tile | `js/simulation/pathfinder.js:80-146` |
| UI entry points | 21 road items in Construction hub tab + 16 in toolbar "Road+" group, each its own tool | `js/ui/windows/constructionManager.js:31-52`, `js/ui/toolbar.js:151` |
| Rendering | all roads SVG (ribbons + junction sprites), lane-aware widths | `js/renderer/svg/roadSvg.js`, `net/texTile.js` |

Main gaps vs a Traficity-style builder: no single road-builder panel; road type is not a first-class tile
property; components are not objects; no real flyovers/interchanges (no second road level).

## 2. Target architecture

```
            ┌──────────────── UI: Road Builder panel (one tool) ────────────────┐
            │ Road types │ Draw mode │ Level │ Components │ Upgrade │ Bulldoze     │
            └──────┬─────────────┬──────────────┬───────────────────────────────┘
                   │ drag/click  │ hover          │
            ┌──────▼─────────────▼──────────────▼──────┐
            │ RoadBuildPlanner (pure, dryRun)           │  route + level + type -> TileOps + cost + errors
            │  - routeFor(shape)  - stampComponent()    │  same code for preview ghost and real build
            │  - junctionRules()  - validate()          │
            └──────┬───────────────────────────────────┘
                   │ TileOps
            ┌──────▼──────────────┐   ┌───────────────────────┐
            │ Game commands        │──▶│ state.map tiles        │ ground layer + deck layer
            │ buildRoadPlan, undo  │   │ state.roadComponents[] │ placed components (entities)
            └──────┬──────────────┘   └───────────────────────┘
                   │ invalidate area
            ┌──────▼──────────────────────────────┐
            │ Renderer (SVG): ribbons, junctions,  │ per road type + per component art
            │ decks/pillars, ramps, ghost preview  │
            └─────────────────────────────────────┘
```

### 2.1 Road type registry (`js/config/roadTypes.js`, extended)

One entry per buildable road, everything the sim, UI and renderer need:

```js
{ id: 'avenue4', name: 'Avenue', category: 'urban',      // urban | arterial | highway | ramp
  lanesFwd: 2, lanesBack: 2, oneWay: false,              // asymmetric / one-way roads possible
  median: 'paint',                                       // none | paint | planted | barrier
  sidewalk: true, speed: 60, capacityPerLane: 1,
  costPerTile: 30, upkeep: 1, unlockYear: 1900,
  levels: ['ground', 'elevated', 'tunnel'],               // where it may be built
  atGrade: ['urban', 'arterial'],                         // categories it may meet in a flat junction
  icon: 'road-avenue4' }
```

- Tile stores `tile.roadType` (id index). `roadLanes`/`highway`/`avenue` become derived (kept on save load
  for old saves via a migration: highway -> 'highway4', avenue class -> 'boulevard6'/'avenue4', else 'street2').
- `visualLanes(tile)` and `getRoadLaneCount(tile)` read the type, so renderer and traffic agree.
- Starter set (focus mode): Street (2), One-way street (1+0), Avenue (4), Boulevard (6, planted median),
  Highway (4, barrier median, no at-grade), Ramp (1, one-way, highway <-> arterial).

### 2.2 Components registry (`js/config/roadComponents.js` + `js/simulation/roadComponents.js`)

A component is a parametric template, placed as a whole and remembered as an entity:

```js
{ id: 'roundabout3', name: 'Roundabout', group: 'roundabouts',
  footprint: (rot) => [[dx,dy,level], ...],              // tiles it occupies, per rotation (0-3)
  ports:     (rot) => [{ dx, dy, dir, level }],          // where roads connect (snap targets)
  params:    { roadType: ['street2','avenue4'] },         // e.g. ring road type
  stamp:     (plan, anchor, rot, params) => TileOps,       // pure; used by preview and build
  control:   'yield',                                     // junction rule it installs
  cost:      (params) => number }
```

Groups and first members:
- Intersections: plain (auto), traffic lights, stop/priority (existing trafficInfra modes become params).
- Roundabouts: mini 2x2, 3x3, grand 5x5 (existing prefabs ported to templates).
- Grade separation: flyover (road over road, straight), underpass.
- Interchanges: diamond, trumpet, cloverleaf (rebuilt on the deck layer so they are REAL interchanges).
- Ramps: on-ramp / off-ramp piece between highway and arterial.

Placed entity: `state.roadComponents.push({ uid, type, x, y, rot, params, tiles: [...] })`; tiles get
`tile.comp = uid`. Gives: demolish whole component, upgrade (change params), tooltip/inspector, and the
renderer draws component art (island, ramps, pillars) from the entity, not by guessing from bits.

### 2.3 Levels: ground + deck (the enabler for flyovers and real interchanges)

- Tile gains an optional second road layer: `tile.deck = { road: bits, roadType, h }` (elevated) next to the
  ground `tile.road`. (Tunnels can reuse the same shape with `level: -1` later.)
- Pathfinder node becomes `(tileIndex, level)`: `node = idx * 2 + level`. Neighbour step stays 4-dir; a
  ramp tile connects ground <-> deck. Cost: one extra bit in the search state; `scratchFor(n)` doubles.
- Movement / blocking / traffic occupancy key on `(tile, level)`; vehicles carry `v.level`.
- Renderer: deck drawn in the objects pass above ground (pillars + parapets), reusing the SVG ribbon bands
  with `bridge: true` (already used for decks over water).
- This is the largest change and is isolated behind a feature flag (`roadLevels`).

### 2.4 Junction rules (auto-intersections)

When a drawn road meets another (`junctionRules(typeA, typeB)`):
- both allow at-grade -> flat junction; control default by hierarchy (street x street: none; arterial x
  street: priority to arterial; arterial x arterial: lights).
- a highway meets anything at-grade -> refused with a hint: "Highways cross other roads with a flyover or
  interchange" and a one-click suggestion (auto flyover if levels enabled).
- lane change along a road -> taper (already rendered).

### 2.5 Player UX (Road Builder panel, one tool, hotkey `2`)

```
┌ Road Builder ───────────────────────────────────────────────────────────────┐
│ [Street][One-way][Avenue][Boulevard][Highway][Ramp]   ← type cards: lanes,    │
│                                                         speed, cost/tile     │
│ Draw: (Straight)(Curve)(Diagonal)(Circle)  Level: (Ground)(Elevated)(Tunnel) │
│ Components ▸ Intersections | Roundabouts | Flyovers | Interchanges | Ramps    │
│ Tools: (Upgrade road)(One-way flip)(Bulldoze)                                │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Pick a type card, drag on the map: ghost ribbon in that type's real width + cost label; snaps to existing
  road ends and component ports.
- Keys: `Tab` next type, `C` draw shape, `PgUp/PgDn` level, `R` rotate component, `U` upgrade mode, `Esc` back.
- Components: pick in the panel -> ghost follows the mouse, `R` rotates, red tiles show conflicts, click places.
- Upgrade: drag along an existing road with a type selected -> converts in place (charges the difference).
- Replaces the separate toolbar items; old tool ids stay as aliases opening the panel preselected.

## 3. Phased plan (one step at a time)

| Phase | Delivers | Risk | Main files |
|---|---|---|---|
| P1 | Road Builder panel; road type registry as first-class `tile.roadType` + save migration; upgrade-by-drag; ghost in true width | low (UI + data) | `config/roadTypes.js`, new `ui/windows/roadBuilder.js`, `ui/tools/lineDrag.js`, `simulation/cmdTrack.js` |
| P2 | Components registry; port 6 existing prefabs; component entities (demolish/upgrade as unit); rotation + port snapping | medium | new `config/roadComponents.js`, `simulation/roadComponents.js`, `ui/tools/componentTool.js` |
| P3 | Junction rules (auto control by hierarchy; highway refuses at-grade) | low-medium | `simulation/cmdTrack.js`, `trafficInfra.js` |
| P4 | Deck level: flyover road-over-road, ramps; pathfinder/movement level-aware; SVG decks + pillars | high (sim core) | `pathfinder.js`, `movement.js`, `blocking.js`, renderer deck layer |
| P5 | Real interchanges on decks (diamond, trumpet, cloverleaf) | medium (after P4) | `roadComponents.js` templates |
| Later | free-angle curves (segment graph rasterised to tiles) | high | new network graph |

Every phase: feature flag in `js/config/features.js`, tests, Playwright check, Moscow smoke.
