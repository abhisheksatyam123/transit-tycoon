# Traficity — road building research (T1, sub-agent haiku, via curl)

Sources are cited as [S#] (list at bottom). Anything not backed by a source is marked **unverified**.
No gameplay footage was viewed (images/video not accessible); video info comes from titles and YouTube descriptions only.

## 0. Identification
- Game: **Trafficity** — Steam app **5185750**, https://store.steampowered.com/app/5185750/Trafficity [S1][S2]
- Developer / publisher: **Onramp Games** (dev contact dev@onramp.games) [S1][S3]
- Release: Steam `release_date` "16 Nov, 2026", `coming_soon: false`; store status string "Early Access Now Available" [S1][S4]
- Genres/tags: Indie, Simulation; tags Transportation, Simulation, City Builder, Building, Management, Automation, Sandbox, **2D, Top-Down**, Procedural Generation, Singleplayer [S1][S4]
- Steam review summary (at fetch time): "Mixed" (count not extracted) [S4]
- Spelling: the user's "Traficity" returned no Steam search hits; the correct spelling is **Trafficity** (YouTube "Trafficity Launch Trailer", "Trafficity - Gameplay Trailer | Traffic City Builder") [S5][S6]
- Other candidates checked and rejected as the target: Traffix (1102580, Infinity Games, 2019, traffic-light clicking game) [S7]; Traffic Brains 2 (2264160, Short Story Games, 2023, traffic-light/sign puzzle) [S8]; Urban Flow (2235340, Baltoro Games, 2023) [S9]; Mini Motorways (1127500, Dinosaur Polo Club, 2021, road-map puzzle) [S10]; "Road Builder" (1715000, MS GAMES, 2021, logic puzzle, not a city builder) [S11]
- Confidence: **high** that Trafficity is the intended game (it is literally "a city builder focused on traffic", with gridless road tools, roundabouts, traffic lights, interchanges) [S1][S3]. Direct spelling match was impossible on Steam search; identity is from the store page + trailer descriptions.

## 1. Basics
- Platforms: Windows and macOS; `linux: False` [S1].
- Camera: **top-down, 2D** (Steam tag "2D", "Top-Down") [S4]; "examine the core mechanics from a top-down perspective" [S6].
- Grid: **gridless** road tools — "Build out your city with gridless road tools" [S2][S3]. "Place down road grids at any angle in three clicks" [S1]. So roads are free-angle, not tile-snapped.
- Angle snapping exists and can be disabled (made more obvious in Day 2 patch) [S12].

## 2. Road types
- Lanes: "add individual lanes along the side of an existing road" [S1]. Multi-lane roundabouts were not ready at launch [S13].
- Road hierarchy is a core teaching point of the guide video: arterials, collectors, local access streets each have different roles [S14].
- One-way: **unverified** (no source describing a one-way tool found).
- Avenues / boulevards / highways as named types: **unverified** (no named types found in any source). Highway interchanges are mentioned [S2][S3].
- Medians, sidewalks, transit lanes: **unverified** (not mentioned in any fetched source). Buildings have "frontages"; pathfinding prefers "wider roads and roads without building frontages" [S12] — so road width and frontage are simulation-relevant.
- How type is picked / upgrade / downgrade: **unverified** (no UI description found). Spiral roundabout beta: "can be plopped on top of any existing roundabouts to upgrade them" [S13] — the only documented upgrade-in-place mechanism.

## 3. Drawing tools
- Straight/grid: "Place down road grids at any angle in three clicks" [S1] (exact click semantics: **unverified**; implies click-click-click, probably start/corner/end, not confirmed).
- Angle snapping: on by default, can be disabled; the toggle was made more visible in Day 2 patch [S12].
- Curves, circles: **unverified**. Roundabouts: one-click placement ("one-click roundabouts") [S13]; "multi-circle roundabouts" [S6]; spiral roundabouts (2–4 lanes) in beta [S13][S12].
- Parallel roads / lane add along existing road: "add individual lanes along the side of an existing road" [S1].
- Length/angle/cost readouts, ghost preview look: **unverified** (no source). Refund/cost: a patch fixed "refunds not matching the cost of construction" [S12], so construction cost and refund exist.
- Deletion brush: a dedicated delete brush tool exists; it was made more obvious after players missed it [S12].

## 4. Direction & lane assignment
- Lane connection editing: "tweak lane connections to fix traffic hotspots"; "protected left turns" configurable [S1].
- Lane connection editing currently only for traffic-light junctions; extension to non-light junctions "in progress" (as of Update 2) [S12].
- A "yellow line at junctions" exists and is the junction's lane-routing indicator (fix note: "yellow line at junctions sometimes went on a big loop, and the junction didn't work") [S12]. Its UI meaning: **unverified**.
- Restricted movements: "not every junction needs to allow every turn" (guide tip 5) [S14]; slip lanes and U-turns used as examples [S14].
- One-way direction choice/flip: **unverified**.

## 5. Junctions & components
- Automatic intersections: "Deleting one arm from a T junction or a crossroads where there are no traffic lights now behaves in a more useful way, connecting up the remaining roads, wherever possible" [S12]. So junctions are built/managed as nodes.
- Traffic lights: "fully-customizable traffic lights", "adjust traffic light phases", "protected left turns" [S1][S2].
- Signs / priority: **unverified** (only lights mentioned).
- Roundabouts: one-click; spiral multi-lane beta; "plopped on top" for upgrades [S13].
- Interchanges / flyovers / ramps: "sprawling highway interchanges", "build overpasses" [S1][S2]. Grade separation and slip lanes: [S14]. Elevation levels are implied by overpasses; how they are placed: **unverified**.
- Bridges/tunnels as separate level-option cards: **unverified**.
- Prefab vs freeform: roundabouts and interchanges are one-click/"plop" items [S13][S1] (exact prefab UI **unverified**).

## 6. Editing
- Undo: Ctrl+Z / Cmd+Z, added Day 2 "as was widely requested" [S12].
- Bulldoze: delete brush tool [S12].
- Moving nodes / terrain: **unverified** (not mentioned). Procedural maps with four biomes [S1].

## 7. UI & feedback
- Hotkeys: Ctrl/Cmd+Z [S12]. Others unverified.
- Overlays, valid/invalid colours: **unverified**.
- Cars that reroute now keep driving while pathfinding runs (for large networks) [S13].

## 8. Simulation tie-in
- "Your creations are stress tested against a smart agent-based microscopic traffic simulation. Cars prefer the fastest route, factoring in traffic. They pull into slip lanes and out to avoid queues into junctions. They do their best to get in lane in time to make a turning." [S1]
- Road hierarchy "emerges naturally from the properties of the simulation" [S1].
- Pathfinding prefers wider roads and roads without building frontages [S12].
- Cars can deadlock; the game removes one car to clear jams; stuck-car fixes shipped [S12].
- Economy: residents need shops/jobs, dislike industrial pollution and road noise; factories need workers and raw materials; city levels up to unlock building batches [S1].
- Live feedback: commuter cars and freight trucks are tracked; gridlock prevention is the goal [S6].

## 9. Recommendations for our Road Builder (prioritised)
Mapped to source behaviour; each assumes our existing panel (types street/one-way/avenue/boulevard/highway, shapes L/diag/curve/circle, tile grid, levels ground/tunnel/bridge, roundabouts 2x2/3x3/5x5, diamond/cloverleaf/trumpet, traffic lights).
1. **Undo (Ctrl+Z) for every build/upgrade/bulldoze action** — Trafficity shipped undo after heavy requests [S12]. Cheap, high value.
2. **Delete brush and discoverability** — keep a visible delete/bulldoze brush and a visible hint about it; Trafficity had to make it more obvious because players missed it [S12].
3. **Smart arm removal at junctions** — when deleting one arm of a T or crossroads without lights, reconnect the remaining roads where possible instead of leaving stubs [S12]. Map to our Bulldoze mode.
4. **Upgrade in place by placing over** — "plop on top of an existing roundabout to upgrade it" [S13]. Map: placing a higher road type or a bigger roundabout over an existing one should upgrade it rather than requiring bulldoze first (we already have an Upgrade mode; make it work by overlap).
5. **Add lanes along an existing road** — Trafficity lets you add individual lanes beside an existing road [S1]. Map: an "add lane" action on a selected segment, separate from road type cards (our types are fixed cards only).
6. **Per-junction lane / turn connection editing** — tweak lane connections and protected left turns at lighted junctions [S1][S12]. Map: a junction-inspector that toggles allowed movements (restricted movements, tip 5 [S14]) and a protected-left option on traffic lights.
7. **Angle snapping toggle, visible** — Trafficity has angle snapping that can be turned off and surfaces that toggle [S12]. We are tile-only; a free-angle mode with a snap toggle is the path if we ever go free-angle.
8. **Road hierarchy as a teaching/feedback concept** — arterial / collector / local roles [S14] and the sim favouring wider roads [S12]. Map: show a hierarchy hint (wider roads preferred by routing) in the ghost/cost label, e.g., "+capacity" / "local access".
9. **Allow buildings opposite junctions** — Trafficity patch: "Buildings can now be placed opposite junctions, addressing a common complaint" [S12] (lead-corrected: earlier draft read this as a restriction). Map: do not over-restrict our placement next to T-junctions.
10. **Multi-lane roundabouts as upgrade path** — one-lane one-click roundabouts were a known weakness; Trafficity added spiral multi-lane versions [S13]. Map: our 2x2/3x3/5x5 roundabouts should have lane counts or an upgrade step, since a single lane is underused by cars.
11. **Clear pathfinding/reroute feedback** — cars keep driving while rerouting [S13]. Map: on road edits, do not freeze the ghost/sim; show rerouting as non-blocking.
12. **Deadlock/stuck handling** — remove one car from deadlocked crossings rather than making the player intervene [S12]. Map: our sim should auto-resolve stuck vehicles at junctions.
13. **Interchange-first flyover design** — "sprawling highway interchanges", overpasses, slip lanes [S1][S14]. Map: our trumpet/diamond/cloverleaf prefabs should auto-create slip lanes and drop redundant right-turns when a grade-separated route is added [S14].
14. **Refund must equal build cost** — a patch fixed refunds not matching construction cost [S12]. Map: verify our bulldoze refund math against build cost (tests).

## Sources
- [S1] Steam app details (long description), https://store.steampowered.com/api/appdetails?appids=5185750 (raw: artifacts/app_5185750.json)
- [S2] YouTube "Trafficity — a city builder focused on traffic — gameplay trailer" (desc), https://www.youtube.com/watch?v=fUkBn6H-d-A (artifacts/yt_fUkBn6H-d-A.html)
- [S3] YouTube "Trafficity - Gameplay Trailer | Traffic City Builder", https://www.youtube.com/watch?v=sXs06Yy5wSQ (desc: developer Onramp Games, release 16 Nov 2026)
- [S4] Steam store page https://store.steampowered.com/app/5185750/ (artifacts/steam_page_5185750.html; tags, "Early Access Now Available", review summary "Mixed")
- [S5] YouTube search results https://www.youtube.com/results?search_query=traficity+road+builder (artifacts/yt_search.html)
- [S6] YouTube "Trafficity First Look" desc, https://www.youtube.com/watch?v=ShQuV0Qn26I
- [S7] Steam appdetails 1102580 Traffix (artifacts/app_1102580.json)
- [S8] Steam appdetails 2264160 Traffic Brains 2 (artifacts/app_2264160.json)
- [S9] Steam appdetails 2235340 Urban Flow (artifacts/app_2235340.json)
- [S10] Steam appdetails 1127500 Mini Motorways (artifacts/app_1127500.json)
- [S11] Steam appdetails 1715000 Road Builder (MS GAMES) (inline query, not saved)
- [S12] Steam news, Day 2 Patch Notes and Update 2 Patch Notes (day 3), https://steamstore-a.akamaihd.net/news/externalpost/steam_community_announcements/1849458702694994 and .../1849827110425777 (artifacts/news_5185750.json, artifacts/news_full.txt)
- [S13] Steam news, "Spiral roundabouts beta", https://steamstore-a.akamaihd.net/news/externalpost/steam_community_announcements/1849827110443801 (artifacts/news_full.txt)
- [S14] YouTube "Trafficity: 6 Essential Tips Before You Start Building", https://www.youtube.com/watch?v=gJfMZmV2lXc (desc only; artifacts/yt_gJfMZmV2lXc.html)

## Could not verify
- Any actual UI: one-way tool, road-type picker, curve/circle tools, ghost colours, cost/length readouts, hotkeys beyond Ctrl+Z, overlays. No screenshots or video frames were accessible (no browser, no transcripts).
- Whether Trafficity has named road classes (avenue/boulevard/highway) — only "arterials, collectors, local access streets" are named [S14].
- Medians, sidewalks, bus/transit lanes; elevation levels; bridge/tunnel options.
- Steam review count (only the summary "Mixed").
- Search engines (Bing, DuckDuckGo) and Reddit JSON returned no usable results for "traficity" (bot blocking), so community discussion was not reviewed.
- The FAQ link in the trailer description (YouTube community post) was not fetched.

## Lead review (2026-12-01): verified + mapped to our code
- Verified against raw artifacts: name/dev/date (app_5185750.json), "gridless road tools", "three clicks", "individual lanes along the side", overpasses/roundabouts/lights, protected left turns (S1); undo Ctrl+Z, deletion brush made more obvious, angle-snap toggle more obvious, arm-delete reconnect, refunds = build cost, buildings opposite junctions, deadlock fixes, one-lane one-click roundabouts -> spiral multi-lane beta (news_full.txt).
- Mapping / suggested next steps for our Road Builder:
  1. Undo for road line builds: game.buildRoad/buildRoadPath are NOT wrapped in _withUndo (game.js ~326-330; prefabs are) -> wrap them (+ demolish, upgrade). Highest value, small.
  2. Bulldoze discoverability: Bulldoze is in the panel mode bar already; add a toolbar delete brush/hotkey hint.
  3. Arm-delete reconnect: our demolish removes dead-end neighbours (seen in ghost plans: deleting a tile also removes a stub); consider "heal" of straight-through after removing a junction arm.
  4. Upgrade by placing over: road types already upgrade in Upgrade mode; extend to roundabouts (place 5x5 over 3x3).
  5. Add-lane along a road: laneControl addRoadLane exists (game.addRoadLane) -> expose as a drag tool in the panel.
  6. Lane/turn editing at junctions: junctionInspector + isTurnAllowed exist; surface protected-left / restricted movements in the inspector.
  7. Multi-lane roundabouts: our roundabout prefabs use plain road bits; lanes of the ring should follow road type.
  8. Free-angle roads (gridless, 3-click, snap toggle) = architecture "later: free-angle segment graph"; biggest change, keep for later.
  9. Refund == build cost: add a test (bulldoze refund vs build cost per road type).


> Note: raw YouTube page dumps were deleted before commit (they embed a third-party web API key). Sources remain cited by URL.
