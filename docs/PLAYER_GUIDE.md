# Everything you can do in Singularity

A complete player reference: every tool, window, game system, keyboard shortcut and setting in the game, and what each one does.

Singularity is a city and transport simulation. You build rail, road, tram, water and air networks, carry passengers, mail and freight, and help your towns grow into cities. New games start in the **City sim** play style, which turns on town traffic, happiness-driven growth, civic service upkeep, city taxes, zoning demand, city events and contracts. Pick **Classic transport** in the New game window for a pure transport game, or **Republic** to run a state economy: no rivals, no subsidies, no autonomous town growth, no city taxes, and no zoning, town founding or town authority — you build the housing and industry yourself.

How to read this guide:
- UI paths look like **Toolbar > Road+ > Roundabout (3x3)**; default keys look like `V`. Most keys can be rebound (see the keyboard shortcuts table).
- Settings are named by their label in the Settings window followed by their key, e.g. Town traffic (`townTraffic`). "Needs setting X; on in the City sim play style" means the feature is active in a default new game; "off by default" means you have to turn it on.
- Money figures are base prices; they scale with inflation and the cost settings.

## Contents

1. [Starting, saving and game modes](#starting-saving-and-game-modes)
2. [Building: tools reference](#building-tools-reference)
3. [Vehicles, routes and cargo](#vehicles-routes-and-cargo)
4. [City sim: towns, happiness, budget and growth](#city-sim-towns-happiness-budget-and-growth)
5. [Screens, information and controls](#screens-information-and-controls)
6. [Settings reference](#settings-reference)

## Starting, saving and game modes

### Title menu

The **Title menu** opens automatically on a fresh launch (unless bypassed) and can be opened anytime from **Toolbar > TT**. While open, the simulation is paused; pressing `Esc`, clicking **Resume**, or clicking the dimmed backdrop closes it and restores your previous speed.

- **Continue** — *Title menu > Continue* (shown only when an autosave exists) — resumes your autosaved game; asks for confirmation before discarding an active game if reloading.
- **New game** — *Title menu > New game* (or *Toolbar > New Game*) — opens the **New Game** setup window (asks to confirm discarding an active game).
- **Scenario editor** — *Title menu > Scenario editor* — opens the **Scenario editor: new map** setup dialog to build a custom map (asks to confirm discarding an active game).
- **Built-in scenarios** — *Title menu > Moscow scenario / Tokyo Bay Metropolis / Mumbai Suburban & Harbor / London Thames & Crossrail* — builds and launches that scenario directly with seed `1` (asks to confirm discarding an active game).
- **Load game** — *Title menu > Load game* (`L`) — opens the **Load Game** window.
- **Hall of fame** — *Title menu > Hall of fame* — opens the top-10 scoreboard per scenario stored in this browser.
- **Settings** — *Title menu > Settings* (`F2`) — opens the **Settings** window.
- **Keyboard shortcuts** — *Title menu > Keyboard shortcuts* (`?`) — opens the rebindable keybindings and fixed shortcuts reference.
- **How to play** — *Title menu > How to play* (`H`) — opens the **Help & reference** window.
- **Resume** — *Title menu > Resume* (or `Esc`) — closes the menu and restores your previous game speed.

### New game setup

Open **New Game** from *Title menu > New game* or *Toolbar > New Game*. Selecting **Start new game** generates the map; if an autosave exists, **Continue (<date>, <money>)** at the bottom loads it directly.

#### Core map and play style options

| Field | Choices / Range | What it does |
| :--- | :--- | :--- |
| **Scenario** | `Random world` (default if no metropolis entry) or any built-in scenario | Chooses between procedural generation and a fixed scenario map; shows the scenario description and sets default width where applicable. |
| **Play style** | `City sim (recommended)` (default), `Classic transport`, `Republic (Workers & Resources style)` | Applies to `Random world` only (remembered in browser). **City sim** enables Town private-car traffic (`townTraffic`), Transit-to-traffic mode shift (`transitModeShift`), Road noise & industrial pollution (`trafficEnvironment`), Rush-hour & weather traffic (`rushHourTraffic`), Dynamic city events (`cityEvents`), Dynamic city & industry contracts (`contracts`), Happiness drives town growth (`happinessGrowth`), Service upkeep (`serviceUpkeep`), City taxes (`cityTaxes`), and R/C/I demand (`rciDemand`). **Classic transport** leaves them off. **Republic** keeps the City sim systems but turns on **Republic mode (state economy)** (`republicMode`), **Workforce: workers must reach jobs** (`workforce`), **Physical resources: goods stored at buildings, moved by vehicles** (`physicalResources`), **Material construction: sites need delivered materials** (`materialConstruction`), **Distribution offices: local trucking & warehouses** (`distributionOffices`), **Citizen needs: residents consume food & goods** (`citizenNeeds`), **Power grid: buildings need electricity** (`powerGrid`), **Population: residents age, learn, migrate** (`populationDynamics`), **Water network: pumps, pipes and sewage** (`waterNetwork`), **Public services: police, fire, health, education** (`publicServices`), **Fuel: vehicles burn fuel from depots** (`fuelSupply`), **Customs: exports settle at a customs house** (`customs`), **State budget: wages, upkeep, trade and loans** (`stateBudget`) and **Staged construction crews** (`stagedConstruction`), and sets **Subsidies** (`subsidies`), **Exclusive transport rights** (`exclusiveRights`) and **Fund new buildings** (`fundBuildings`) off, **AI competitors** (`aiCompanies`) to `None`, **Town growth rate** (`townGrowthRate`) to `None`, **Towns build houses** (`placeHouses`) off, and **City taxes** (`cityTaxes`) and **R/C/I demand** (`rciDemand`) off (see the Republic bullet below). |
| **Seed** | Any number + **🎲** randomizer | Controls deterministic world generation; **🎲** picks a random seed (0–999,999). |
| **Map size** | `64 × 64 (small)`, `96 × 96 (medium)` (default), `128 × 128 (large)`, `160 × 160 (huge)`, `192 × 192 (huge)` | Sets map width (and height when square). Industry count scales with width squared (18 industries at width 96). |
| **Map height** | `Same as width (square, default)`, `64 tall`, `96 tall`, `128 tall`, `160 tall`, `192 tall` | Sets an independent map height for rectangular worlds without scaling town or industry counts. |
| **Heightmap** | PNG/JPEG file picker + **Clear**, Height scale (`1`–`7 (full range)`), Aspect (`Stretch to map (default)` / `Keep aspect (pad with sea)`), Rotation (`None (default)`, `90° clockwise`, `180°`, `270° clockwise`, `Mirror left-right`, `Mirror top-bottom`, `Transpose (main diagonal)`, `Anti-transpose`) | Imports greyscale elevation from an image (0 = sea level, 1–255 mapped evenly to levels 1–N). |
| **Towns** | `1`–`30` (default `8`) | Number of towns placed on a random world (scaled by **Town density**). |
| **Start year** | `1920`–`2050` (default `1950`) | Starting calendar year (January 1). |

- **Republic play style** — Choose `Play style > Republic (Workers & Resources style)` on a **Random world** — You are the state: there are no AI rivals (`aiCompanies` `0`) and no subsidies (`subsidies` off), towns never grow on their own (`townGrowthRate` `None`, `placeHouses` off), you cannot zone land or found towns (the **Zone Land** and **Found town** tools are hidden), towns have no local authority (`exclusiveRights` and `fundBuildings` off; the Town window's Local authority row and Authority actions are hidden), there are no city taxes (`cityTaxes` off) and no R/C/I demand (`rciDemand` off; the HUD R/C/I pill is hidden), roads, bridges, rail, tunnels and buildings are placed by staged construction crews (`stagedConstruction` on), completed city buildings only produce as far as workers can reach their jobs (Workforce: workers must reach jobs (`workforce`) on; see the Workforce subsection under City sim), and goods are stored at each building and only move by vehicle (Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) on; see the Physical resources subsection under City sim), and construction sites need their steel and building materials delivered before they can finish (Material construction: sites need delivered materials (`materialConstruction`) on; see the Construction from materials subsection under City sim), and warehouses store goods that distribution offices truck between nearby buildings (Distribution offices: local trucking & warehouses (`distributionOffices`) on; see the Warehouses and distribution offices subsection under City sim), shops must be supplied with food and consumer goods that residents buy every month (Citizen needs: residents consume food & goods (`citizenNeeds`) on; see the Citizen needs subsection under City sim), and completed buildings need electricity from a coal plant through substations (Power grid: buildings need electricity (`powerGrid`) on; see the Power grid subsection under City sim), and residents age, are born, die, learn a trade and migrate in or out while educated workers gate skilled jobs (Population: residents age, learn, migrate (`populationDynamics`) on; see the Population subsection under City sim), and completed buildings need water from pumps through towers, with sewage plants treating the waste (Water network: pumps, pipes and sewage (`waterNetwork`) on; see the Water network subsection under City sim), and police and fire stations, hospitals and schools cover nearby buildings up to their capacity, with uncovered fires halving output until repaired and uncovered crime lowering happiness (Public services: police, fire, health, education (`publicServices`) on; see the Public services subsection under City sim), and vehicles burn fuel from depots, refilling within range and stopping when a depot runs dry (Fuel: vehicles burn fuel from depots (`fuelSupply`) on; see the Fuel subsection under City sim), and goods leave only through a customs house at drifting export prices, paying partly in a second hard currency (Customs: exports settle at a customs house (`customs`) on; see the Customs and trade subsection under City sim), and the state keeps a monthly ledger of wages, retail, upkeep, trade and loans in both currencies, with bankruptcy costing happiness (State budget: wages, upkeep, trade and loans (`stateBudget`) on; see the State budget subsection under City sim). **Republic mode (state economy)** (`republicMode`) is the setting that switches those hidden tools, rows and pills on or off; the other settings are ordinary settings you can change in **Settings** at any time. Everything else in the City sim preset stays on: town traffic and mode shift, road noise and pollution, rush hours, city events, contracts, happiness-driven growth and service upkeep.

#### Scenario options (advanced drawer)

Expand **New Game > Scenario options** to customize economy, rules, rivals, and map generation before starting:

- **Objective, Target, and Years** — choose `Scenario default`, `None`, or a specific goal (`Company value`, `Vehicle profit`, `Performance index`, `Cargo delivery`), an optional numeric **Target** (defaults: `$25,000,000` company value, `$1,000,000` vehicle profit, `900` performance index, `100,000` cargo units), and **Years** (`0`–`100`, default `10`; `0` = no time limit). Typing a target on a random world with `Scenario default` creates a Company value goal.
- **Max loan** — overrides the starting maximum loan cap (default `$300,000`).
- **Inflation** — `Default (on)` or `Off` (Inflation (`inflation`)).
- **Payment %** — scales cargo delivery payouts from `10` to `300` in steps of 5 (Cargo payment % (`cargoPaymentPercent`)).
- **Breakdowns** — `Default (normal)`, `Reduced`, or `None` (Breakdowns (`breakdowns`)).
- **Extra industries** — `Off (default)` or `On` (Extra industries (banks, chains) (`extraIndustries`); places banks in towns of 1,200+ people and adds quarries, paper mills, printing works, building materials, and food plants in non-Toyland climates).
- **Farm fields** — `Off (default)` or `On` (Farm fields (`farmFields`); farms plant surrounding field tiles tied to production).
- **Building eras** — `Off (default)` or `On` (Building eras (`buildingEras`); towns build decade-appropriate houses from 1950s cottages/terraces to 1970s+ tower blocks).
- **Town traffic** — `Play style`, `Off`, or `On` (Town private-car traffic (`townTraffic`); choosing `Off` also turns off Transit-to-traffic mode shift (`transitModeShift`) and Rush-hour & weather traffic (`rushHourTraffic`)).
- **AI competitors** — `None (default)`, `1 rival`, `2 rivals`, or `3 rivals` (AI competitors (`aiCompanies`)).
- **Company colour** — `Default (yellow)` or any of the other 15 company colours.
- **Large houses** — checkbox (Large houses (2x1, 2x2) (`largeHouses`); allows 1×2 and 2×2 multi-tile town houses).
- **Terrain & climate generators** (choices remembered in browser for subsequent random worlds):
  - **Terrain**: `Normal (default)`, `Flat`, `Hilly`, `Mountainous`.
  - **Sea level**: `Medium (default)`, `None`, `Low`, `High`.
  - **Rivers**: `None (default)`, `Few`, `Many`, `Flowing (on slopes)`.
  - **Cliffs**: `Off (default)`, `On (steep cliffs with rock)`.
  - **Lakes**: `Off (default)`, `Few`, `Many`.
  - **Mountain style**: `Off (default)`, `On (rock around peaks)`.
  - **Smoothness**: `Normal (default)`, `Smooth`, `Rough`.
  - **Variety distribution**: `None (default)`, `Very low`, `Low`, `Medium`, `High`, `Very high`.
  - **Town density** and **Industry density**: `Normal (default)`, `Low` (0.5×), `High` (1.5×).
  - **Town roads** (Road layout for new towns (`townLayout`)): `Mixed (default)`, `Original`, `Better roads`, `2x2 grid`, `3x3 grid`, `Random`.
  - **Climate**: `Temperate (default)`, `Sub-arctic (snow above the snow line)`, `Sub-tropical (desert and rainforest)`, `Toyland (candy ground and toy houses)`.
  - **Snow line**: `Medium (default)` (height 5), `Low` (height 3), `High (no snow)` (height 7). Snow terrain starts 2 levels above the snow line unless Snow starts at the snow line (`snowRespread`, on by default) is active; disabled if Sub-arctic **Snow coverage** is set.
  - **Snow coverage** (Sub-arctic only) and **Desert coverage** (Sub-tropical only): `Classic (default)`, `Low (~25%)`, `Medium (~40%)`, `High (~60%)`, `Max (~80%)`.
  - **Tree placer**: `Classic (default)`, `None`, `Scattered`, `Clustered`.
  - **Water borders**: `None (default)`, `All edges (water ring)`, `Random (from seed)`, `North edge`, `East edge`, `South edge`, `West edge`.
- **Additional new-game settings** — Settings marked `(new games)` in the **Settings** window (`F2`) carry over automatically to new random worlds unless overridden: Cities: every Nth town (`largerTowns`), City size multiplier (`initialCitySize`), Minimum distance between towns (`townMinDistance`), Road driving side (`roadSide`), Primary industries only (`spawnPrimaryIndustryOnly`), and Raw industry construction (`rawIndustryConstruction`). Enabling Pause on new game (`pauseOnNewGame`, off by default) in **Settings > Interface** starts every new game paused.

### Scenarios

| Scenario | Size & Year | What it offers |
| :--- | :--- | :--- |
| **Random world** | Custom (default `96 × 96`, `1950`) | Procedurally generated world with your chosen seed, climate, terrain, towns, industries, play style, and optional objective; `$100,000` cash and `$100,000` loan. |
| **Moscow (real map)** | `457 × 663` (100 m tiles), `1950` | Real-OSM Moscow inside the MKAD ring (`$4,000,000` cash, 40% cargo payment rate) with the Moskva River, Kremlin, ring avenues, prebuilt metro/bus/rail/ferry/airport lines, industrial supply clusters, 11 staged goals, and a default `$200,000,000` / 10-year Company value objective. |
| **Tokyo Bay Metropolis** | `128 × 128`, `1995` | Tokyo Bay coastline and 7 wards (`$5,000,000` cash) with signalized Shinjuku–Ginza arterials, roundabouts, a prebuilt Yamanote commuter rail loop, coastal freight shuttle, active Tier 1 research, traffic/contracts/events systems, and 5 Tokyo campaign goals. |
| **Mumbai Suburban & Harbor** | `128 × 128`, `1998` | Coastal peninsula with 7 districts (`$5,000,000` cash), signalized arterials, roundabouts, Western Suburban rail trunk, Mumbai Harbor ferries, Thane industrial supply chains and freight shuttle, active Tier 1 research, modern systems, and 5 Mumbai campaign goals. |
| **London Thames & Crossrail** | `128 × 128`, `2000` | Greater London bisected by the River Thames (`$5,000,000` cash) with 7 boroughs, signalized West End arterials, roundabouts, Crossrail commuter trunk, Thames Clipper river ferries, Thames Gateway industry and freight shuttle, active Tier 1 research, modern systems, and 5 London campaign goals. |

### Saving, loading and autosave

Opening **Save Game** or **Load Game** automatically pauses the simulation and restores your previous speed when the window closes.

- **Save to slot** — *Toolbar > Save* (`F3`) > **Slot 1** / **Slot 2** / **Slot 3** — compresses and saves the game to browser storage (each row shows date, cash, and save timestamp); overwriting an existing slot asks confirmation, and **Delete** removes a slot after confirmation.
- **Export JSON save** — *Toolbar > Save* (`F3`) > **Export JSON file** — downloads the complete save as `singularity-YYYY-MM.json`.
- **Load from slot** — *Toolbar > Load* (`L`) or *Title menu > Load game* > **Autosave**, **Autosave 1**–**Autosave 3**, or **Slot 1**–**Slot 3** — loads the chosen save after confirming you want to discard the current game; corrupt slots can be deleted with **Delete**.
- **Import JSON save** — *Load Game > Import JSON file…* — opens a file picker for a `.json` save file and loads it (loading a saved Scenario editor map starts it in play mode with a fresh company).
- **Continue autosave (`Autosave`)** — automatic — writes to the `Autosave` slot when you pause, hide/switch the browser tab, or close/unload the page (whenever at least one game month has passed since the last write; skipped in the Scenario editor). If a corrupt `Autosave` fails at launch, writing to `Autosave` is locked for the session until you manually save or load a valid game.
- **Monthly rotating autosaves (`Autosave 1`–`3`)** — *Settings window > Interface > Autosave* — saves every `Off`, `Every month` (default), `Every 3 months`, `Every 6 months`, or `Every 12 months` into a 3-slot ring, overwriting the oldest slot (stored per-browser; skipped in the Scenario editor or while a modal is open).
- **Real-time autosave** — *Settings window > Interface > Autosave interval* (`autosaveInterval`) — saves to the `Autosave` slot on a real-time timer (`Off (default)`, `Every 1 minute`, `Every 5 minutes`, `Every 10 minutes`, `Every 15 minutes`; stored in the save).

### Scenario editor

Start an editor map from *Title menu > Scenario editor*, which opens **Scenario editor: new map** (`scenarioSetup`), then edit freely in the **Scenario editor** window. While in editor mode, a top banner shows `Scenario editor · time paused · editing is free`, time cannot advance, and all construction and terraforming cost `$0`.

- **Create editor map** — *Title menu > Scenario editor* — pick one of 6 presets (`River Valley`, `Archipelago`, `Alpine Pass`, `Tropical Coast`, `River Delta`, `Flat Sandbox`) or configure **Seed** (`🎲`), **Map size** (`64 × 64` to `160 × 160`), **Start year** (`1950`–`2050`), **Climate**, **Terrain**, **Sea level**, **Rivers**, **Lakes**, **Smoothness**, and **Water borders** (`None`, `All edges`, `NE/SE/SW/NW edge`). Optional checkboxes: **Empty flat map** (no terrain generation) and **Auto-populate towns, roads & industries** (places towns, intercity roads, and industries immediately).
- **Inspect live map stats** — *Scenario editor window (top ribbon)* — displays live `Land %`, `Water %`, `Towns`, `Industries`, `Roads`, and `Zones` counts.
- **Terrain tab** — *Scenario editor > Terrain* — choose a Quick Preset or adjust `Seed` (`🎲`), `Climate`, `Terrain`, `Sea level`, and `Rivers`, then click **Regenerate Terrain** (clears all existing towns, industries, buildings, stations, depots, vehicles, and zones), or pick a **Landscape Brush** (`Terraform`, `Trees`, `Canal`, `Lock`, `Demolish`).
- **Cities & Industry tab** — *Scenario editor > Cities & Industry* — place one **Found Town** (`Random size`, `Small`, `Flowing (medium)`, `Large`), batch-place **Many Random Towns** (~area / 1,024) or **Many Random Industries**, run **Connect Towns by Road** or **Paint Starter R/C/I Zones**, use **Build Tools** (`Found Town`, `Fund Industry`, `Road`, `City Buildings`, `Zone Painter`), or clear the map with **Remove All Towns** (keeps town roads) and **Remove All Industries** (with confirmation).
- **Publish tab** — *Scenario editor > Publish* — change **Start year** (`1950`–`2050`) and click **Set**, **Save Scenario JSON** (downloads `.json`), **Save to Slot** (opens **Save Game**), or click **Play Scenario** to exit editor mode, create a fresh company on January 1 of the start year (`$100,000` cash, `$100,000` loan), and unpause at `1x`.
- **Editor-only entity & toolbar rules** — *Toolbar & Inspector windows* — the toolbar hides transport tools and keeps only editor-capable tools (`Terraform`, `Plant trees`, `Found town`, `Fund industry`, `Objects`, `Demolish`, `Canal`, `Lock`, `Road`, `City Building`, `Zone Land`); **Town** windows gain **Expand town** and **Delete town**, and **Industry** windows gain **Demolish industry**.

### Goals, objectives, story book and hall of fame

- **Scenario goals & objectives** — *Toolbar > Stats > Goals* (`O`) — on scenario maps, shows the active **Objective** card (target, progress bar, and time left) plus sequential **Scenario Goals** (11 in Moscow; 5 each in Tokyo, Mumbai, and London). Completing a goal pays a cash grant to your company, posts news, and unlocks the next goal.
- **Random-world tutorial & city goals** — *Toolbar > Stats > Goals* (`O`) — on a `Random world`, tracks an 11-step sequential checklist (7 transport tutorial steps from building your first station to reaching `$250,000` company value, followed by 4 city-sim milestones: building a civic building, reaching 60% town happiness, growing a town to 3,000 people, and reaching `$1,000,000` company value). Progress is evaluated from cumulative state and announced in the news (no cash reward).
- **Quick-Start checklist** — *Bottom-right Quick Start card* — automatically detects completion of 7 beginner steps (lay road/rail, build station, build depot, buy vehicle, set 2+ orders, earn first income, build a civic building) plus a manual `Ctrl+K` Command Palette step; clicking a step opens the matching tool or window, and the card can be collapsed or dismissed.
- **Objective result dialog** — opens automatically when a scenario's objective status changes to **Objective achieved** or **Objective failed** — lets you **Continue playing** or start a **New game**.
- **Story Book** — *Toolbar > Stats > Story* — presents 5 narrative chapters (`Chapter 1: First Tracks` through `Chapter 5: The Grand Objective`), unlocked at `0`, `1`, `2`, `3`, and `4` completed goals; click **Mark chapter read** to track reading progress in this browser.
- **Hall of fame** — *Title menu > Hall of fame* — records the top 10 finished games per scenario (and `Random maps`) in this browser whenever an objective is won/failed or a company goes bankrupt (skipped in the Scenario editor). Ranked by **Score** (Performance Index 0–1,000), then **Value**, then earlier save time; displays `#`, `Company`, `Score`, `Value`, `Date`, and `Result` (`Objective won`, `Objective failed`, or `Bankrupt`).

### Loans and bankruptcy

Every standard new company starts with `$100,000` cash, `$100,000` loan, and a `$300,000` default maximum loan (`$10,000` step).

- **Borrow or repay loan** — *Toolbar > Finances* (`F` or `F8`) — click **Borrow $10,000**, **Repay $10,000**, **Max borrow**, or **Max repay** (loan increments are `$10,000`). Turning on **Max loan inflation-adjusted (OL)** (`inflationAdjustsMaxLoan`; off by default) scales the maximum loan cap with inflation.
- **Loan autopay** — *Finances > Loan autopay* — when checked, automatically repays your loan every game day whenever your bank balance is positive.
- **Loan interest** — charged monthly using `loan × rate / 1200`, where `rate` is **Loan interest (OpenLoco units)** (`loanInterestRate`, default `2%` yearly). Turning on **Interest on negative cash** (`negativeCashInterest`; off by default) charges the same monthly interest rate on negative bank balances.
- **Bankruptcy warnings and game over** — checked monthly (disabled when **Infinite money** (`infiniteMoney`; off by default) is on):
  - By default, ending a month with `money < 0` counts as a month in the red. With **Bankrupt only when loan cannot cover debt** (`bankruptcyNegativeLoanRule`; off by default), only `money - loan < -maxLoan` counts.
  - At **3 months** and **6 months** in the red, a news alert and **In trouble!** dialog appear with your balance, loan, months remaining, and quick links to **Repay $10,000**, **Finances**, and **Vehicles**; returning to a positive balance resets the counter.
  - At **9 months** in the red, the company is declared **Bankrupt**: all player vehicles are stopped, any active objective fails, the run is recorded in the **Hall of fame**, and the **Bankrupt** dialog offers **New game**, **Load game**, or **Keep watching**. Turning on **Keep playing after bankruptcy** (`bankruptcySinglePlayerContinue`; off by default) posts a warning news item instead of ending the game.

### Companies and rival AI companies

Open **Companies** with `F9` or via *Graphs (`E` or `F10`) > Company window…* to view your company alongside any AI rivals (`Money`, `Loan`, `Value`, `Vehicles`, `Stations`, `Last-month profit`, `Takeover`, and shares). Click **Infrastructure…** in **Companies** (or **Infrastructure** in **Finances**) to view owned piece counts and monthly upkeep.

- **Customize player company** — *Companies window* — **Rename…** the company (also in **Finances**) or the **President**, click **Change face…** to pick from 16 president avatars, pick a **Company colour** from 16 swatches (rival colours are disabled), or set a per-type **Colour scheme** (`Trains & metro`, `Buses & trucks`, `Trams`, `Aircraft`, `Ships`, or reset to `Company colour`).
- **AI competitors** — *(needs setting AI competitors (`aiCompanies`) set above None; None by default, set at game start or in Settings)* — spawns 1–3 AI companies (`Northern Lines`, `Velox Transit`, `Iron Coach Co.`) that follow the same construction costs, loan interest, and fleet caps as the player.
- **Competitor speed** — *Settings > Companies > Competitor speed* (`competitorSpeed`, default `Medium`) — controls how often rivals make build/expansion passes: `Very slow` (every 4 months), `Slow` (every 2 months), `Medium` (monthly), `Fast` (2×/month), or `Very fast` (3×/month).
- **AI rival archetypes** — *(needs setting AI rival archetypes (`aiArchetypes`); off by default)* — differentiates rivals into specialized strategies (Freight Rail, Regional Airline, or Commuter Bus) with faster pruning of losing vehicles (6 months for Regional Airline and Commuter Bus, vs. 12 months for Freight Rail and balanced rivals).
- **Takeovers and rival bankruptcy** — if a rival's company value stays negative for 6 consecutive months, a **Buy for ...** takeover button appears in **Companies** (pays the offer price to acquire all rival vehicles, stations, depots, roads/rail, HQ, cash, and loan); if negative for 12 consecutive months, the rival goes **bankrupt** and is wound up (vehicles, stations, depots, and HQ removed).
- **Company shares** — *Companies > Trade 25%* *(needs setting Company shares (`shares`); off by default, and AI competitors (`aiCompanies`) > 0)* — buy or sell 25% shares in a rival at `company value / 4` once the rival is at least 6 months old. Buying all 4 shares (100%) takes over the company; held rival shares add to your company value.

### Cheats

Open the **Cheats** window with `Ctrl+Alt+C` or via *Settings > Interface > Cheats…*. Using any cheat permanently marks the current game as **cheated** (displayed in both **Cheats** and **Companies**).

| Cheat | How to use | Effect |
| :--- | :--- | :--- |
| **+ $10,000,000** | Click **+$10,000,000** | Adds `$10,000,000` to the active company's bank balance. |
| **Clear debt** | Click **Clear debt** | Resets the active company's loan to `$0`. |
| **Acquire company** | Select an active rival, click **Acquire** | Takes over all vehicles, stations, depots, roads/rail, HQ, cash, and loan of that rival for free. |
| **Year** | Enter a year (`0`–`5,000,000`), click **Set year** | Jumps the calendar year while keeping the current month and day. |
| **Switch company** | Select `Company 1 (Player)` or a `Rival` | Switches active control to that company. |
| **Magic bulldozer** | Check **Magic bulldozer** | Allows the **Demolish** tool (`8`) to destroy town buildings, industries, and map objects. |
| **Station ratings 100%** | Check **Station ratings 100%** | Fixes cargo ratings at all your stations to `100%`. |
| **Modify industry production** | Check **Modify industry production** | Unlocks **Production targets (cheat)** (`Target 0` / `Target 1`, `0`–`255`) inside Industry windows. |
| **No jet crash** | Check **No jet crash** | Prevents jets from crashing when landing on short-strip airports. |
| **Crossing tunnels** | Check **Crossing tunnels** | Allows rail/road tunnels to cross one another underground. |
| **Excellent town ratings** | Click **Excellent town ratings** | Sets your local authority rating to Excellent (`+1000`) in every town on the map. |

### Game speed controls

- **Pause / resume** — *Toolbar > Pause* (`Space` [rebindable] or `F1` [fixed]) — freezes or resumes simulation ticks while still allowing inspection and construction.
- **Set simulation speed** — *Toolbar > 1x / 2x / 4x* — runs the simulation at `1x` (normal, 40 logic ticks/second), `2x`, or `4x` speed.
- **Hold-to-fast-forward** — hold `Tab` (when the map has focus and no tool, dialog, or text field is active) — temporarily runs the simulation at `4x` speed while held and returns to your chosen speed on release (if paused, the game stays paused).
- **Automatic pause rules** — the simulation automatically pauses while the **Title menu**, **Save Game**, or **Load Game** window is open (and restores your previous speed on close), stays paused in the **Scenario editor** until **Play Scenario**, and starts paused on new games when **Pause on new game** (`pauseOnNewGame`; off by default) is checked in *Settings > Interface*.

---

## Building: tools reference

### Shared building controls & Undo

- **Select / cancel a tool** — Click a tool button on the main toolbar (or inside a toolbar flyout group: **Rail+**, **Road+**, **Water**, **Air**, **Landscape**), press its hotkey, or open the **Construction Hub** (`Toolbar > Stats > Construction`, `` ` ``). Click the active tool again, right-click anywhere on the map, or press `Esc` to cancel the active tool.
- **Live preview & cost readout** — Hovering or dragging with a build tool highlights the affected tiles in green (valid, showing the estimated cost) or red (blocked, showing the refusal reason). Station, stop, dock, and airport tools also highlight their cargo catchment area in blue and list accepted cargos in the tool hint bar.
- **Construction costs & Scenario Editor** — All base prices below scale with **Inflation** (`inflation`; on by default) and **Construction costs** (`constructionCostPercent`; 100% by default). With **Infinite money** (`infiniteMoney`; off by default), money checks are bypassed. In the Scenario Editor, only landscape-compatible tools (**Terraform**, **Plant trees**, **Found town**, **Fund industry**, **Objects**, **Demolish**, **Canal**, **Lock**, **Road**, **City Building**, **Zone Land**) are shown, and building/demolition is free.
- **Clearing terrain when building** — Building track, roads, stations, depots, canals, locks, docks, or airports automatically clears forest ($60), rock ($120), farm fields ($25), and your own **Owned land** markers (no extra charge), adding clearing costs to the build price. **Transmitters** and **Lighthouses** block building until demolished.
- **Distant station join** — With **Station**, **Bus Stop**, **Truck Stop**, **Tram Stop**, **Bus Terminal**, or **Truck Terminal**, `Ctrl+click` on a tile not adjacent to one of your stations opens a **Join station** popup to merge the new stop with any of your existing stations within **Station spread (tiles)** (`stationSpread`; 12 by default) — needs **Distant station join** (`distantJoinStations`; on by default).
- **Undo last road/prefab build** — Press `!` (or click **Undo Build** in the **Construction Hub**, `` ` ``) — reverts the most recent reversible build (**Highway Upgrade**, **Add Road Lane (+1)**, **Remove Road Lane (-1)**, **Mini Roundabout (2x2)**, **Roundabout (3x3)**, **Grand Roundabout (5x5)**, **Interchange (5x5)**, **Cloverleaf (7x7)**, **Trumpet T-Interchange (5x5)**, or **City Building**), restores all affected tiles, and refunds the net cash spent (up to 30 entries kept).

### Main toolbar tools

- **Rail** (`1`) — `Toolbar > Rail` — Click once to lay a 1-tile straight track piece (oriented X or Y based on cursor position inside the tile), or drag to lay a line. Press `C` to cycle drag shapes (`L`, `Diagonal`, `Curve`, `Circle`; dragging a 45-degree diagonal in `L` mode automatically lays a diagonal staircase, and `Circle` drags from the centre with minimum radius 2). Press `;` to cycle track types (**Rail**, **Electric**, **Monorail** from 1998, **Maglev** from 2020; also sets the track type used by **Station**). Dragging another track type over existing rail converts it in place. Press `U` to cycle elevation mode (`Surface`, `Tunnel`, `Bridge`), and press `K` in `Bridge` mode to cycle bridge types (`Auto` picks the fastest bridge fitting the span). Crossing an existing perpendicular straight road creates a level crossing (which stops road traffic when **Level crossing barriers** (`levelCrossings`; off by default) is on). With **Staged construction crews** (`stagedConstruction`; off by default), dragging lays a queued construction crew job in the **Construction Hub** instead of building instantly. Base cost: $120/tile plain rail ($180 electric, $240 monorail, $360 maglev); bridges add per-deck-tile cost; tunnels add $350/underground tile; slopes require **Build on slopes** (`buildOnSlopes`; on by default).
- **Road** (`2`) — `Toolbar > Road` — Drag to lay 2-lane local roads (or click-and-drag a single tile); press `C` to cycle drag shapes (`L`, `Diagonal`, `Curve`, `Circle`). Press `H` to toggle road class between **Local** (2-lane, $90/tile) and **Highway (4-lane)** ($180/tile, double traffic capacity). Press `U` to cycle elevation mode (`Surface`, `Tunnel`, `Bridge`) and `K` in `Bridge` mode to cycle bridge types. Press `X` to toggle **Convert road to tram** mode, which drags a rectangle to convert existing road tiles to tram track ($150/tile; refused on stations, depots, bridges, tunnels, or rail level crossings). Crossing perpendicular straight rail builds a level crossing. Respects **Build on slopes** (`buildOnSlopes`; on by default) and queues animated crews when **Staged construction crews** (`stagedConstruction`; off by default) is on.
- **Station** (`3`) — `Toolbar > Station` — Click to build a single-platform rail station at the current length, or drag a rectangle to build multiple platforms (long side along the axis = platform length up to 10 tiles, short side = parallel platforms up to 6; a 1-tile-thick drag auto-orients along its length, and clicking straight track auto-aligns to it). Press `R` to rotate axis (`X`/`Y`), `[` / `]` to change single-click length (1–6 tiles, default 3), and `S` to cycle available station styles (builds with the track type last chosen with `;` on the **Rail** tool). `Ctrl+click` offers distant station join. Base cost: $700/tile multiplied by the style's cost factor; catchment radius 4 (+1 for **Modern concrete** when **Modified catchment** (`modifiedCatchment`; on by default) is on). Cannot be placed on water, curves, roads, or perpendicular track; requires local town authority approval if within **Local authority distance (tiles)** (`distLocalAuthority`; 20 by default).

| Rail Station Style | Available | Cost Factor | Catchment Bonus |
| --- | --- | --- | --- |
| Standard platform | Always | 1.0x | +0 |
| Wooden halt | 1900–1959 | 0.6x | +0 |
| Brick station | 1930+ | 1.2x | +0 |
| Modern concrete | 1965+ | 1.8x | +1 tile |

- **Bus Stop** (`4`) — `Toolbar > Bus Stop` — Click a straight road tile (or clear land beside/off a road, which lays a connecting road along the X axis) to place a drive-through passenger bus stop ($500 base; catchment radius 3 when **Modified catchment** (`modifiedCatchment`) is on, else 4). `Ctrl+click` triggers distant join. Refused on water, rail, curves/junctions, or when blocked by town authority rating. Building on town roads requires **Road stops on town roads** (`roadStopOnTownRoad`; on by default); building on rival roads requires **Road stops on competitor roads** (`roadStopOnCompetitorRoad`; on by default).
- **Truck Stop** (`5`) — `Toolbar > Truck Stop` — Click a straight road tile or clear land to place a drive-through freight truck stop ($500 base; catchment radius 3). Same placement rules, distant join (`Ctrl+click`), and town/competitor road settings as **Bus Stop**.
- **Tram Stop** — `Toolbar > Tram Stop` — Click a straight tram track tile to place a passenger stop for trams only (buses pass through without stopping; $500 base; catchment radius 3). `Ctrl+click` triggers distant join. Requires existing straight tram track (cannot have perpendicular road bits or rail) and town authority approval.
- **Rail Depot** (`6`) — `Toolbar > Rail Depot` — Click empty land next to rail to place a rail depot ($1,200 base). Without pressing `R`, the exit automatically faces the largest adjacent connectable rail network; press `R` to manually rotate the exit (`N`, `E`, `S`, `W`). Takes its track type from adjacent existing rail (plain rail if placed standalone). Cannot be placed on water, existing track/roads, buildings, or facing the side of a station.
- **Road Depot** (`7`) — `Toolbar > Road Depot` — Click empty land next to a road or tram track to place a road depot ($900 base; also services trams if connected to tram track). Exit auto-faces adjacent road or rotates manually with `R` (`N`, `E`, `S`, `W`). Same terrain/side-of-station restrictions as **Rail Depot**.
- **Demolish** (`8`) — `Toolbar > Demolish` — Click or drag a rectangle to clear terrain and structures: track ($40/layer), tram ($40; keeps underlying road), stations ($300/tile), waypoints ($80/tile), depots ($400), signals ($20), town houses ($900), airports ($300/tile across the whole footprint), canals/aqueducts/locks ($40/tile across the whole structure), forest ($60), rock ($120), farm fields ($25), **Objects** ($0), **Company HQ** ($0, no refund), and **City Buildings** ($0, removes whole footprint). Demolishing any part of a bridge, land bridge, tunnel, airport, aqueduct, lock, multi-tile house, or city building removes the entire structure at once (on a bridge crossing ground track, only the upper deck is removed). Refused if a vehicle occupies the tile, a depot/hangar contains vehicles, an asset belongs to a rival company, an industry is targeted (unless the **Magic bulldozer** cheat is active), or the local town authority rating is below the threshold set by **Town council tolerance** (`townCouncilTolerance`; Lenient by default).
- **Query** (`9` or `Q`) — `Toolbar > Query` — Click any tile to inspect it. Clicking a **City Building** opens the **Building Inspector** (showing footprint, category, construction progress, population/jobs, supply-chain recipe/shortages, noise/pollution, service coverage, and a **Demolish Building** button). Clicking any other tile opens the **Tile Info** window with terrain, owner, track/road details, and quick links to any town, industry, station, or depot on that tile.
- **Signal** — `Toolbar > Signal` — Click a straight plain rail tile to place a signal ($60 base), or drag along a straight, 45-degree diagonal, or L-shaped track run to place signals automatically every **Signal drag spacing** tiles (default 4; configurable 1–16 in **Settings > Interface**), stopping at the first junction, station, depot, bridge, tunnel, or gap. Press `S` to cycle signal type: **block** (two-way), **one-way**, **path**, **entry pre-signal**, **exit pre-signal**, **combo pre-signal**. Clicking an existing **block** signal removes it ($20 base); clicking a directional/typed signal reverses its direction on the first click and removes it on the second ($20 base). `Ctrl+click` on an existing player signal converts it to the selected type ($60 base); `Ctrl+drag` removes all signals along the dragged run. Cannot be placed on curves, junctions, level crossings, stations, depots, bridges, or tunnels.

### Rail+ tools

- **Electrify** — `Toolbar > Rail+ > Electrify` — Drag a rectangle over rail tiles (including rail stations and depots) to add overhead catenary ($60/tile). Press `X` to toggle between **[Electrify]** and **[Remove catenary]** (free removal). Electric trains require catenary unless **Electric engines without catenary** (`disableElrails`; off by default) is on.
- **Waypoint** — `Toolbar > Rail+ > Waypoint` — Click a straight plain rail tile to place a 1-tile rail waypoint ($600 base) that trains can target as a "go via" order without stopping. Refused on curves, junctions, stations, signals, bridges, tunnels, road tiles, or water.

### Road+ tools

#### Bridges & tunnels (shared Rail / Road elevation modes)

When using **Rail** (`1`) or **Road** (`2`), press `U` to switch to `Bridge` or `Tunnel` and drag a straight cardinal line:

- **Surface bridges & valley flyovers** — Drag a straight line between two land heads of equal height across water or lower terrain (at least 3 tiles total, up to **Max bridge length (tiles)** (`maxBridgeLength`; 64 by default), heads free or straight track on the axis). Bridges can cross over ground road/rail of the other transport layer if the bridge sits higher. Press `K` to cycle bridge types (`Auto` selects the fastest bridge whose min/max span fits and is unlocked in the current year). Typed bridges cap vehicle speeds on their tiles. Base deck surcharge: $300/tile (rail) or $220/tile (road) times the bridge type's cost multiplier (relative to Wooden = 1.0x), plus track/road cost.

| Bridge Type | Intro Year | Span (tiles, incl. heads) | Speed Cap | Cost Multiplier |
| --- | --- | --- | --- | --- |
| Wooden | Always | 2+ | 32 km/h | 1.00x |
| Concrete | Always | 2–4 | 48 km/h | 1.40x |
| Girder, Steel | 1930 | 2–7 | 64 km/h | 1.80x |
| Suspension, Concrete | Always | 4–12 | 80 km/h | 2.10x |
| Suspension, Steel | 1930 | 5+ | 96 km/h | 2.31x |
| Suspension, Steel (yellow) | 1930 | 5+ | 112 km/h | 2.40x |
| Cantilever, Steel | 1930 | 5–9 | 160 km/h | 2.80x |
| Cantilever, Steel (brown) | 1930 | 5–10 | 208 km/h | 2.90x |
| Cantilever, Steel (red) | 1930 | 5–11 | 240 km/h | 3.10x |
| Girder, Steel (2) | 1930 | 2–4 | 256 km/h | 3.00x |
| Tubular, Steel | 1995 | 4+ | 320 km/h | 3.19x |
| Tubular, Steel (2005) | 2005 | 4+ | 512 km/h | 4.75x |
| Tubular, Silicon | 2010 | 4+ | 608 km/h | 6.38x |

- **Tunnels** — Drag a straight line between two land portals of equal height across higher ground (at least 3 tiles total, up to **Max tunnel length (tiles)** (`maxTunnelLength`; 64 by default)). Every tile between portals must be strictly higher than the portals, dry land, and free of buildings/track/roads (unless **Crossing tunnels** cheat is active). Adds $350/underground tile on top of track/road cost.

#### Road+ toolbar items

- **Highway Upgrade** — `Toolbar > Road+ > Highway Upgrade` — Drag along existing local roads to upgrade them to 4-lane highways (double traffic capacity; $90/tile base). Supports Build Undo (`!`).
- **Add Road Lane (+1)** — `Toolbar > Road+ > Add Road Lane (+1)` — Click any road tile to widen it by 1 lane, up to 6 lanes ($45 actual charge; 4+ lanes gain highway status). Supports Build Undo (`!`).
- **Remove Road Lane (-1)** — `Toolbar > Road+ > Remove Road Lane (-1)` — Click any road tile to narrow it by 1 lane, down to 1 lane ($15 actual charge; dropping below 4 lanes removes highway status). Supports Build Undo (`!`).
- **Mini Roundabout (2x2)** — `Toolbar > Road+ > Mini Roundabout (2x2)` — Click to place a compact 2x2 roundabout ($600 base) with top-left corner at the cursor; automatically stitches to adjacent roads and sets roundabout yield control (+1 effective lane capacity). Refused on water, buildings, rail, or blocking objects. Supports Build Undo (`!`).
- **Roundabout (3x3)** — `Toolbar > Road+ > Roundabout (3x3)` — Click to place a 3x3 4-lane highway roundabout centred on the clicked tile ($1,200 base) around a 1x1 central island, stitching to adjacent cardinal roads. Same footprint rules; supports Build Undo (`!`).
- **Grand Roundabout (5x5)** — `Toolbar > Road+ > Grand Roundabout (5x5)` — Click to place a 5x5 4-lane highway roundabout centred on the clicked tile ($2,800 actual charge) with a 3x3 landscaped central island and cardinal approach stubs. Same footprint rules; supports Build Undo (`!`).
- **Interchange (5x5)** — `Toolbar > Road+ > Interchange (5x5)` — Click to place a 5x5 diamond highway interchange centred on the cursor ($3,600 base) with intersecting 4-lane expressways, 4 diagonal slip-ramps, and a signalized central crossing, stitched to adjacent cardinal roads. Same footprint rules; supports Build Undo (`!`).
- **Cloverleaf (7x7)** — `Toolbar > Road+ > Cloverleaf (7x7)` — Click to place a 7x7 4-lane cloverleaf interchange centred on the cursor ($6,400 actual charge) with 4 quadrant loop ramps and a grade-separated central crossing, stitched to adjacent cardinal roads. Same footprint rules; supports Build Undo (`!`).
- **Trumpet T-Interchange (5x5)** — `Toolbar > Road+ > Trumpet T-Interchange (5x5)` — Click to place a 5x5 4-lane T-junction interchange centred on the cursor ($4,200 actual charge) with a through-highway, stem, loop ramp, and directional slip ramp. Press `R` to rotate the stem direction (`S`, `W`, `N`, `E`). Same footprint rules; supports Build Undo (`!`).
- **Traffic Lights** — `Toolbar > Road+ > Traffic Lights` — Click a 3-way or 4-way road junction to cycle traffic control modes: `lights` (signalized) -> `priority_ns` (N-S priority) -> `priority_ew` (E-W priority) -> `none` (uncontrolled). Costs $250 base (`none` is free).
- **Junction Inspector** — `Toolbar > Road+ > Junction Inspector` — Click any road tile to open the **Junction Inspector** window. On 3-way/4-way junctions (non-roundabout), lets you switch control mode (**None**, **Traffic Lights**, **N-S Priority**, **E-W Priority**), tune traffic light timers (**N-S Green** 8–96t, **E-W Green** 8–96t, **Protected Left** 0–32t, **Phase Offset** 0–128t), click **Sync Corridor (Green Wave)** to synchronize offsets along connected signalized junctions (within 12 tiles), and toggle per-approach turn restrictions (**No Left (N)**, **No Left (E)**, **No Left (S)**, **No Left (W)**). Note: private car routing uses traffic lights, highway speeds, and turn restrictions when **Congestion-aware car routing** (`congestionRouting`; off by default) is on.
- **One-way road** — `Toolbar > Road+ > One-way road` — Click a straight company-owned road tile to cycle traffic direction: `two-way` -> `one-way (east/south)` -> `one-way (west/north)` -> `two-way` (free). Refused on junctions, curves, level crossings, stations, depots, or town-owned roads.
- **Tram track** — `Toolbar > Road+ > Tram track` — Drag to lay tram track ($110/tile base) on existing roads (shared with road traffic) or free land. Press `X` to toggle **Convert tram to road** mode, which drags a rectangle to replace tram track with road ($130/tile base; refused on stations, depots, bridges, tunnels). Tram track cannot cross rail (no level crossings).
- **Road waypoint** — `Toolbar > Road+ > Road waypoint` — Click a straight road tile to place a 1-tile road waypoint ($500 base) for "go via" orders. Refused on curves, junctions, rail/tram, level crossings, signals, bridges, tunnels, water, or when refused by town authority.
- **Bus Terminal** — `Toolbar > Road+ > Bus Terminal` — Click a road end or clear land beside a connecting road to build a dead-end single-entrance bus terminal ($500 base; catchment radius 3). Press `R` to rotate the entrance (`N`, `E`, `S`, `W`) when placing on clear land; `Ctrl+click` triggers distant join. (needs setting Terminal road stops (`terminalRoadStops`); off by default — hidden from the toolbar unless enabled).
- **Truck Terminal** — `Toolbar > Road+ > Truck Terminal` — Same as **Bus Terminal**, for freight trucks ($500 base; catchment radius 3). Press `R` to rotate entrance; `Ctrl+click` triggers distant join. (needs setting Terminal road stops (`terminalRoadStops`); off by default).

### Water tools

- **Dock** — `Toolbar > Water > Dock` — Click a flat/empty land tile orthogonally adjacent to passable water to build a ship dock ($900 base; catchment radius 4 when **Modified catchment** (`modifiedCatchment`) is on). Merges automatically with an adjacent own station (that does not contain buoys) within **Station spread (tiles)** (`stationSpread`). Refused on water, occupied tiles, or land without an open water neighbour.
- **Ship Depot** — `Toolbar > Water > Ship Depot` — Click an open water tile (with an adjacent open water neighbour) to build a ship depot ($1,500 base) for buying and servicing ships.
- **Buoy** — `Toolbar > Water > Buoy` — Click an open water tile to place a navigation buoy ($500 base). Acts as a 1-tile waypoint for ship orders with no cargo handling or catchment.
- **Canal** — `Toolbar > Water > Canal` — Drag a straight or L-shaped line over flat, unobstructed dry land to dig inland water canals ($250/tile base; existing water tiles along the path are skipped). If you drag a straight line between two sloped land ramps facing each other across lower ground at equal height (at least 3 tiles total), it builds an **Aqueduct** over the valley ($250/head + $300/deck tile base; max span governed by **Max bridge length (tiles)** (`maxBridgeLength`) and **Aqueduct length: full span** (`aqueductFullSpanLimit`; off by default)). Ships can sail canals and aqueduct decks.
- **Lock** — `Toolbar > Water > Lock` — Click the middle tile of a straight, single-direction slope exactly 1 height level high, flanked by flat land or canal tiles at the lower and upper levels. Builds a 3-tile canal lock ($1,200 total base = 3 x $400) so ships can climb/descend between water levels.

### Air tools

Click to place an airport or heliport with its top-left corner at the hovered tile. Existing town houses inside the footprint are automatically demolished ($900/house base added to cost). All airports/heliports require dry land with height differing by at most 1 across the footprint, no rail/road/industries/other stations/blocking objects, and the current calendar year must reach the type's introduction year (unavailable types are greyed out in the **Air** flyout). Note: **Airport** (`0`) is the City Airport; **Air** tools do not rotate with `R`.

| Tool | Toolbar Path & Hotkey | Size | Intro Year | Base Cost | Catchment (Modified) | Aircraft Allowed | Hangars / Helipads |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Airport (City Airport) | `Toolbar > Air > Airport` (`0`) | 6x4 | Always | $60,000 | 6 tiles | All planes & helicopters | 1 hangar |
| Small airport | `Toolbar > Air > Small airport` | 4x3 | 1930 | $25,000 | 4 tiles | Small planes (≤80 seats) & helicopters | 1 hangar |
| Heliport | `Toolbar > Air > Heliport` | 1x1 | 1963 | $12,000 | 4 tiles | Helicopters only | 1 helipad (acts as depot) |
| Helidepot | `Toolbar > Air > Helidepot` | 2x2 | 1976 | $16,000 | 4 tiles | Helicopters only | 1 hangar + 1 helipad |
| Metropolitan airport | `Toolbar > Air > Metropolitan airport` | 6x6 | 1980 | $85,000 | 6 tiles | All planes & helicopters | 1 hangar, dual runways |
| Helistation | `Toolbar > Air > Helistation` | 4x2 | 1980 | $22,000 | 4 tiles | Helicopters only | 1 hangar + 2 helipads |
| Commuter airport | `Toolbar > Air > Commuter airport` | 5x4 | 1983 | $42,000 | 4 tiles | Small planes (≤80 seats) & helicopters | 1 hangar |
| International airport | `Toolbar > Air > International airport` | 7x7 | 1990 | $130,000 | 8 tiles | All planes & helicopters | 2 hangars, dual runways |

### Landscape tools

- **City Building** — `Toolbar > Landscape > City Building` — Click to place a tile-scaled city building (1x1 up to 3x3) with its top-left corner at the cursor. Press `[` / `]` to cycle through all 48 buildings (or pick by category in **Construction Hub** > **City & Civic** > **Lot**), and press `R` to rotate rotatable footprints (2x1 / 3x2 buildings). Requires dry, unoccupied land with height difference ≤ 1 and adjacent road access (except **Pocket Park**, **Central Park**, and **Grain & Dairy Farm**). Preview shows live noise/pollution suitability (`ideal`, `fair`, or `poor`). Supports Build Undo (`!`). With **Tech tree building unlocks** (`techTreeGating`; off by default), advanced buildings require unlocking their tech first; with **Staged construction crews** (`stagedConstruction`; off by default), placed buildings construct over 4 stages (Excavation, Foundation, Frame, Complete) and use available Steel/Concrete for a speed bonus (with Material construction: sites need delivered materials (`materialConstruction`) on, they instead need those materials delivered; see Construction from materials under City sim). Civic buildings cost 1% of their build price per month when **Service upkeep** (`serviceUpkeep`; on in the City sim play style) is on, and raise nearby town happiness (which speeds town growth when **Happiness drives town growth** (`happinessGrowth`; on in the City sim play style) is on).

| Building | Category | Size | Rotatable | Base Cost | Pop / Jobs | Road Access | Tech Unlock (if `techTreeGating` is on) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Small Cottage | Residential | 1x1 | No | $1,200 | 18 / 0 | Yes | — |
| Suburban Villa | Residential | 1x1 | No | $2,100 | 26 / 0 | Yes | — |
| Townhouse Row | Residential | 1x1 | No | $2,400 | 42 / 0 | Yes | — |
| Twin Duplexes | Residential | 2x1 | Yes | $4,600 | 68 / 0 | Yes | — |
| Mid-Rise Apartments | Residential | 2x1 | Yes | $6,500 | 140 / 0 | Yes | — |
| Courtyard Apartments | Residential | 2x2 | No | $11,500 | 210 / 0 | Yes | Urban Planning |
| Residential Tower | Residential | 2x2 | No | $16,000 | 360 / 0 | Yes | — |
| Terraced Condos | Residential | 2x2 | No | $19,500 | 290 / 0 | Yes | — |
| Skyline Residences | Residential | 3x2 | Yes | $34,000 | 540 / 40 | Yes | High-Density Skyline |
| Corner Shop | Commercial | 1x1 | No | $2,600 | 0 / 24 | Yes | — |
| Artisan Bakery | Commercial | 1x1 | No | $2,900 | 0 / 28 | Yes | — |
| Retail Plaza | Commercial | 2x1 | Yes | $6,800 | 0 / 85 | Yes | — |
| Shopping Mall | Commercial | 3x2 | Yes | $28,000 | 0 / 420 | Yes | — |
| Office Complex | Office | 2x2 | No | $18,500 | 0 / 280 | Yes | — |
| Metro Skyscraper | Office | 3x3 | No | $65,000 | 120 / 750 | Yes | High-Density Skyline |
| Pocket Park | Civic | 1x1 | No | $900 | 0 / 2 | No | — |
| Central Park | Civic | 2x2 | No | $4,500 | 0 / 8 | No | — |
| Neighborhood Clinic | Civic | 2x1 | Yes | $8,500 | 0 / 45 | Yes | — |
| City School | Civic | 2x2 | No | $14,000 | 0 / 65 | Yes | — |
| General Hospital | Civic | 3x3 | No | $42,000 | 0 / 380 | Yes | — |
| Research Institute | Education | 2x2 | No | $29,000 | 0 / 180 | Yes | Higher Education |
| City University | Education | 3x2 | Yes | $36,000 | 40 / 220 | Yes | Higher Education |
| Innovation & R&D Campus | Education | 3x3 | No | $54,000 | 30 / 420 | Yes | Semiconductors |
| Urban Greenhouse | Agriculture | 2x1 | Yes | $5,200 | 0 / 40 | Yes | Mechanized Farming |
| Grain & Dairy Farm | Agriculture | 3x3 | No | $12,500 | 12 / 95 | No | — |
| Auto Workshop | Industrial | 1x1 | No | $3,400 | 0 / 30 | Yes | — |
| Coal Mine | Industrial | 2x2 | No | $13,000 | 0 / 120 | Yes | — |
| Iron Ore Mine | Industrial | 2x2 | No | $14,000 | 0 / 110 | Yes | — |
| Bauxite Mine | Industrial | 2x2 | No | $15,500 | 0 / 115 | Yes | Bauxite Refining |
| Building Materials Plant | Industrial | 2x2 | No | $18,000 | 0 / 160 | Yes | Industrial Metallurgy |
| Food Processing Plant | Industrial | 2x2 | No | $21,000 | 0 / 240 | Yes | — |
| Logistics Warehouse | Industrial | 3x2 | Yes | $24,000 | 0 / 290 | Yes | — |
| Electronics & Robotics Fab | Industrial | 2x2 | No | $32,000 | 0 / 360 | Yes | Semiconductors |
| Steel Plant | Industrial | 3x2 | Yes | $34,000 | 0 / 340 | Yes | Industrial Metallurgy |
| Aluminum Smelter | Industrial | 3x2 | Yes | $38,000 | 0 / 320 | Yes | Bauxite Refining |
| Auto Assembly Plant | Industrial | 3x2 | Yes | $36,000 | 0 / 460 | Yes | Automotive Engineering |
| Warehouse | Industrial | 2x2 | No | $22,000 | 0 / 40 | Yes | — |
| Distribution Office | Industrial | 2x1 | Yes | $16,000 | 0 / 20 | Yes | — |
| Coal Power Plant | Industrial | 3x3 | No | $48,000 | 0 / 60 | Yes | — |
| Substation | Industrial | 1x1 | No | $6,500 | 0 / 0 | Yes | — |
| Water Pump | Industrial | 2x2 | No | $18,000 | 0 / 20 | Yes | — |
| Water Tower | Industrial | 1x1 | No | $8,000 | 0 / 0 | Yes | — |
| Sewage Plant | Industrial | 2x2 | No | $26,000 | 0 / 24 | Yes | — |

- **Zone Land** — `Toolbar > Landscape > Zone Land` — Click or drag a rectangle over buildable land to paint zones (free). Press `C` to cycle zone mode: `Residential (R)` -> `Commercial (C)` -> `Industrial / Office (I)` -> `Clear Zone`. Skips water, roads, rail, existing buildings, and blocking objects. Zoned blocks with gentle slope (height diff ≤ 1) and adjacent road access automatically develop into staged city buildings over time (up to 2 buildings per 48-tick cycle). When **R/C/I demand** (`rciDemand`; on in the City sim play style) is on, each zone type develops only while its demand is positive. The tool is hidden in the **Republic** play style.
- **Terraform** (`Z`) — `Toolbar > Landscape > Terraform` — Click a tile or drag a rectangle to sculpt terrain ($60 base per height level moved per changed tile, including cascading neighbours). Press `C` to cycle mode: `Raise` (up 1 level), `Lower` (down 1 level), `Level` (matches every tile in the rectangle to the start tile's height). Neighbouring tiles automatically adjust so adjacent heights differ by at most 1. Cannot raise above **Terrain height limit** (`mapHeightLimit`; 7 by default) or lower below 0, and cannot change water, tiles touching water, buildings, tunnels, bridges, or blocking objects. Under **Autoslope** (`autoslope`; on by default), land beneath your own track/roads can change as long as the track remains on a valid flat or straight single-step slope.
- **Plant trees** (`Y`) — `Toolbar > Landscape > Plant trees` — Opens the **Build trees** window to pick a tree species (**Random** or specific climate species) and mode (**Normal** = drag a rectangle over grass; **Forest small** = click to scatter up to 5 trees within radius 5; **Forest large** = click to scatter up to 12 trees within radius 12). Costs $25/tile base on clear grass without buildings, track, or roads. Use **Demolish** (`8`) to clear trees.
- **Found town** — `Toolbar > Landscape > Found town` — Click a dry, unoccupied tile (not too steep: height ≤ 5, at least 2 tiles from map edges, enough surrounding land, and at least 8 Manhattan tiles from existing towns) to establish a new town ($40,000 base). Requires **Found new towns** (`townFounding`) set to `Allowed` (`Forbidden` by default). Hidden in the **Republic** play style.
- **Fund industry** — `Toolbar > Landscape > Fund industry` — Click to open the **Fund industry** picker (or choose an industry type there first, then click a flat, unoccupied site at least 8 Manhattan tiles from towns and 9 from existing industries; **Banks** require **Extra industries (banks, chains)** (`extraIndustries`; off by default) and a town of 1,200+ population within range). Cost varies by industry ($60,000–$160,000 base). Behaviour for primary (raw) industries depends on **Raw industry construction** (`rawIndustryConstruction`; `Normal` by default): `Normal` places at your chosen site, `None` hides raw industries, and `Prospect` spends the fee immediately for a chance to spawn the raw industry at a random map site (reported in News).
- **Company HQ** — `Toolbar > Landscape > Company HQ` — Click a 2x2 dry, clear, relatively flat site (height diff ≤ 1; trees/rock must be cleared first) to build or relocate your 2x2 headquarters ($60,000 base; relocating removes the old HQ without refund, and its visual level 0–4 scales monthly with company performance). Clicking an HQ opens the **Finances** window.
- **Objects** — `Toolbar > Landscape > Objects` — Click to place special 1x1 or 2x2 map objects; press `J` to cycle kind:
  - **Transmitter** (1x1, flat dry clear land, $30,000 base) — Permanent landmark that blocks building until demolished.
  - **Lighthouse** (1x1, clear coastal land orthogonally adjacent to water, $25,000 base) — Permanent landmark that blocks building until demolished.
  - **Owned land** (1x1, dry clear land, $5,000 base) — Reserves land so towns cannot build houses or roads on it; your own building tools clear it automatically.
  - **Company HQ** (2x2, $60,000 base) — Same as the **Company HQ** tool.
- **Sign** — `Toolbar > Landscape > Sign` — Click any tile to open a text prompt and place a free map label (up to 32 characters). Clicking a tile that already has a sign (or clicking a sign label directly with no tool active) opens the editor for that sign; submitting empty text deletes it.

---

## Vehicles, routes and cargo

### Buying vehicles

- **Open the Buy window** — click a depot on the map (or an airport hangar tile, or click **Open** in `Toolbar > Lists > Depots` and click **Buy vehicle…**; in an airport's Station window you can also click **Buy aircraft…**).
- **Filter and sort models** — in the Buy window, use **Cargo filter** to restrict carrier models (wagons, road vehicles, aircraft, or ships) to those carrying a specific cargo, and **Sort by** (`Default order`, `Name`, `Cost`, `Speed`, `Capacity`, `Running cost`, `Intro date`, `Power`, `Tractive effort`, `Engine ID`) with **Asc ▲ / Desc ▼** (saved in this browser).
- **Hide or rename models** — select a primary model (engine, road vehicle, aircraft, or ship) and click **Hide engine** / **Unhide engine** to declutter the purchase list (tick **Show hidden** to see `[hidden]` models; hidden models remain buyable by AI rivals and autoreplace), or click **Rename…** to give a model a custom name (blank restores the default).
- **Smart defaults in road depots** — opening **Buy Road Vehicle** at a road depot within 12 tiles of truck stops automatically preselects the cheapest truck and cargo matching nearby waiting freight, raw producers, or processing industries; otherwise it defaults to the cheapest passenger bus.
- **Build and buy a train** — in a rail depot, choose an **Engine**, a **Wagon** model (defaults to a freight wagon such as Hopper Wagon if available), **Wagons** count (slider from 1 up to the limit set by Max wagons per train (`maxTrainWagons`) and Max train length (tiles) (`maxTrainLength`); pre-filled from Default freight wagons (`freightTrainWagons`), or 4 when set to 0), and **Cargo**, then click **Buy**. A warning appears if the train exceeds your longest rail platform when Platform length limits trains (`platformLength`) is on (off by default).
- **Buy a road vehicle, ship, or aircraft** — select **Model** and **Cargo**, check the stats line (speed, capacity, parts if articulated, power, tractive effort, yearly running cost, reliability, intro year) and total cost, and click **Buy**. **Buy** is disabled with a cash message if you cannot afford the purchase.
- **Automatic order restoration on purchase** — buying a compatible vehicle in a depot automatically restores that depot's stored order backup (name, group, service interval, and orders or shared-order link) if you previously sold a single vehicle from that depot.
- **After buying** — purchasing a vehicle opens its **Orders** window immediately so you can assign stops and click **Start**. Each company is capped by Max trains per company (`maxTrains`), Max road vehicles per company (`maxRoadVeh`), Max aircraft per company (`maxAircraft`), and Max ships per company (`maxShips`) (all 500 by default).

### Vehicle types and infrastructure

#### Trains (rail, electric, monorail, maglev)

- **Standard locomotives and wagons** — steam and diesel locomotives run on plain rail and can pull any compatible wagon; wagons carry one cargo type per wagon (`Passenger Coach`, `Mail Van`, `Hopper Wagon`, `Tank Wagon`, `Flat Wagon`, `Box Van`, `Livestock Van`, plus optional climate or extra-industry wagons).
- **Electric locomotives** — `Volt Electric` (1955) and `Spark Electric` (1985) appear once any tile on the map has overhead catenary (`Toolbar > Rail+ > Electrify`, `X` toggles mode, or `;` set to Electric), or always when Electric engines without catenary (`disableElrails`) is on (off by default). Electric trains route only over electrified rail unless that setting is enabled.
- **Monorail and Maglev** — available once Monorail (from 1998) or Maglev (from 2020) track is built (`;` cycles Rail / Electric / Monorail / Maglev on the **Rail** tool). Monorail and Maglev engines, wagons, and depots are incompatible with plain rail and each other.
- **Multihead pairs and multi-engine consists** — `Twin Thunder Diesel (multihead pair)` (two halves bought and sold as one locomotive) is offered when Multihead engine pairs (`multiheadPairs`) is on (needs setting Multihead engine pairs (`multiheadPairs`); off by default). Attaching up to 3 extra singlehead locomotives behind the lead engine (up to 4 engines total, summing power and weight and capping speed at the slowest engine) requires Multiple engines per train (`multiEngineConsists`) (off by default); choosing a specific slot in the engine block also requires Engine position in multi-engine trains (`multiheadInterleave`) (off by default).
- **Mixed consists** — in a rail depot, you can add different wagon models (carrying different cargos) to the same train to form a mixed consist; each cargo loads and unloads independently.

#### Road vehicles (buses, trucks, trams)

- **Buses and trucks** — bought in a Road Depot (`7`). Buses carry Passengers and stop at Bus Stops (`4`) or Bus Terminals; trucks carry Mail or freight cargos and stop at Truck Stops (`5`) or Truck Terminals. Dead-end Bus Terminals and Truck Terminals (`Toolbar > Road+ > Bus Terminal` / `Truck Terminal`) appear only when Terminal road stops (`terminalRoadStops`) is on (off by default).
- **Trams** — `Horse Tram`, `Electric Tram`, and modern light-rail trams appear once any tile on the map has tram track (`Toolbar > Road+ > Tram track`, `X` converts back to road). Trams must be bought in a road depot sitting on or opening onto tram track, run only on tram track, and load at `Tram Stop` tiles.
- **Articulated road vehicles** — `Articulated City Bus`, `Articulated Bulk Lorry`, and `Articulated Tram` are offered when Articulated road vehicles (`articulatedRV`) is on (off by default). They have multiple linked body segments and higher capacity, cannot overtake, and cannot enter road stops if that setting is turned off.

#### Ships

- **Ship models and waterways** — bought in a Ship Depot (`Toolbar > Water > Ship Depot` on open water). Models include `MPS Passenger Ferry`, `MPS Oil Tanker`, `Yate Cargo Ship`, `High-Speed Hydrofoil Ferry`, and `Panamax Container Vessel`. Ships load at Docks (`Toolbar > Water > Dock` on land adjacent to water), navigate open water and Canals / Locks (`Toolbar > Water > Canal` / `Lock`), and can pass through Buoys (`Toolbar > Water > Buoy`) as water waypoints.

#### Aircraft and helicopters

- **Airports and hangars** — built from `Toolbar > Air` (or `0` for City Airport). Clicking an airport hangar (or a heliport's helipad) opens its depot window; an airport's Station window also provides **Open hangar** (cycling through both hangars on International Airports) and **Buy aircraft…**.
- **Airport compatibility and capacity limits** — helicopters (`Tricario Helicopter`, `Guru X2 Helicopter`) can land at all airports as well as helicopter-only pads (`Heliport`, `Helidepot`, `Helistation`). Fixed-wing planes (propellers, jets, and widebodies) cannot use helicopter-only pads; `Small airport` and `Commuter airport` reject planes with more than 80 seats.
- **Closing an airport** — in an airport's Station window, click **Close airport** / **Open airport** to block or allow landings.

| Vehicle kind | Buy / service depot | Valid stops / waypoints | Notes |
| --- | --- | --- | --- |
| Train (plain / electric) | Rail Depot (`6`) | Rail Station (`3`), Rail Waypoint (`Toolbar > Rail+ > Waypoint`) | Electric engines require catenary unless Electric engines without catenary (`disableElrails`) is on |
| Train (monorail / maglev) | Rail Depot (`6`) next to Monorail / Maglev track | Monorail / Maglev Station, Waypoint | Track, stations, depots, engines, and wagons must match track type |
| Bus / Truck | Road Depot (`7`) | Bus Stop (`4`) / Truck Stop (`5`), Terminal stops, Road Waypoint | Terminals need Terminal road stops (`terminalRoadStops`) |
| Tram | Road Depot next to tram track | Tram Stop, Road Waypoint on tram track | Models appear once tram track exists on the map |
| Ship | Ship Depot (`Toolbar > Water > Ship Depot`) | Dock, Buoy | Buoys act as pass-through water waypoints |
| Fixed-wing aircraft | Airport hangar | City, Small, Commuter, Metropolitan, International Airport | Small & Commuter cap at 80 seats |
| Helicopter | Airport hangar or Helidepot / Helistation / Heliport pad | Any airport, Heliport, Helidepot, Helistation | Services at helipads if Helicopters service at helipads (`serviceAtHelipad`) is on |

### Depots and fleet replacement

- **Depots list** — open `Toolbar > Lists > Depots` to view all player depots (kind, nearest town, vehicles inside, total assigned vehicles). Sort by name, type, inside count, or town, filter by name, click a row to centre the view, or click **Open** to open the depot window.
- **Depot window actions** — click a depot on the map (or an airport hangar) to see vehicles stopped inside, sort them, and perform actions:
  - **Buy vehicle…** — opens the Buy window for this depot.
  - **Rename…** / **Center view** — rename the depot or centre the camera on it.
  - **Start all** / **Stop all** — starts all vehicles currently inside this depot, or stops all vehicles belonging to this depot that are out on their route.
  - **Sell all** — confirms and sells every vehicle stopped inside the depot for its current depreciated value (does not create an order backup).
  - **Mass autoreplace** — replaces every eligible vehicle inside the depot according to active autoreplace rules or Autorenew (`autorenew`) when past max age.
  - **Per-vehicle row buttons** — open the vehicle window (click its name), open **Orders**, **Start**, or **Sell** (selling a single vehicle here backs up its orders for this depot).
- **Train consist editor** — for any empty train stopped in a rail depot, the depot window displays a consist strip showing the engine(s) and colour-coded cargo wagons:
  - **Reorder or sell wagons** — click **◀** / **▶** on a wagon block to move it closer to or farther from the engine, or **×** to sell that specific wagon.
  - **Add or remove wagons** — pick a wagon model and click **+ wagon** (appends to the end; creates a mixed consist if different from existing wagons) or **− last wagon** (refunds its share of the train's current value).
  - **Add or remove engines** — pick an engine and click **+ engine** (optional **Position** number when Engine position in multi-engine trains (`multiheadInterleave`) is also on) or **− last engine** (needs setting Multiple engines per train (`multiEngineConsists`); off by default).
- **Autoreplace window** — open from a Vehicle window (**Autoreplace…**) or the Vehicles list (**Autoreplace…**) to configure automatic model upgrades when vehicles stop in a depot (either during a depot visit or an automatic service trip):
  - **Scope** — choose `Company (all vehicles)` or a specific vehicle group (group rules override company rules for that group).
  - **Vehicles & Train wagons sections** — pick a compatible replacement model from the dropdown (same kind and able to carry a shared cargo for buses, trucks, and wagons; wagon rules swap wagon models while keeping wagon count and cargo) and click **Stop** to clear a rule.
  - **when old** — checkbox (company scope) or tri-state selector `inherit company` / `when old: on` / `when old: off` (group scope) to replace vehicles only once they exceed their maximum age instead of immediately.
  - **Keep train length** — company checkbox or group tri-state (`inherit company` / `on` / `off`) tied to Keep train length when replacing (`renewKeepLength`), dropping excess wagons nearest the engine if the replacement would exceed the old count or max length limits.

### Vehicle window actions

Click any vehicle directly on the map, or click its name in `Toolbar > Vehicles` (`V`), a Depot, Station, Waypoint, or Issues window to open its Vehicle window:

- **Status and specifications** — shows live **State** (colour-coded plain-language status), **Speed** (current / max, noting engine or wagon speed caps), **Cargo**, **Load** (total and per-cargo breakdown for mixed consists, plus progress bar), **Reliability**, **Age**, **Profit this year / last year**, **Transfer credits** (virtual credit earned on transfer legs), **Value**, **Next order**, **Platform** overhang warning, **Altitude** (aircraft), **Service interval**, **Last service**, **Timetable** status, **Running cost (monthly)**, **Max. age**, **Weight** (loaded and empty), **Power**, **Tractive effort**, **Breakdowns (total)**, and **Consist** list (for trains). Rival vehicles open read-only.
- **Start / Stop** — launch a vehicle from a depot or stop/resume it anywhere on its route.
- **Honk** — plays the vehicle horn sound (audio only).
- **Orders** — opens the Orders window for this vehicle.
- **Rename…** / **Center** / **Follow** — give the vehicle a custom name, centre the camera on it, or toggle camera follow mode.
- **Reverse / Turn around** — turns a train end-for-end and re-plans (trains only; obeys Train turn-around (`trainFlipReverse`)), or turns a running road vehicle around onto the tile behind it (refused on one-way roads, inside stops or depots, on bridges or tunnels, while overtaking, or when stopped, broken, or loading).
- **Ignore signal** — forces a train past the next block or path signal on its planned path within 64 tiles without waiting for it to clear (trains only; the train still waits if the next tile is physically occupied).
- **Send to depot** — routes the vehicle to the nearest reachable depot of its kind and parks it inside.
- **Autoreplace…** — opens the Autoreplace window.
- **Sell** — sells the vehicle for its current depreciated value (must be stopped inside a depot).
- **Clone / Clone (share orders)** — buys an identical copy (including consist, wagons, engines, cargo, group, and service interval) in its home depot, with either an independent copy of its orders or a shared order list.
- **Clear order backup** — clears any stored order backup associated with this vehicle's depot.
- **Service** — adjust this vehicle's service interval in days (**−7**, **+7**, **Off**).
- **Group** — assign the vehicle to a vehicle group or `Ungrouped`.
- **Refit** — refit a single-cargo vehicle stopped in a depot to another cargo its model supports (must be empty unless Refit loaded vehicles (`partialRefit`) is on; costs 10% of inflated purchase price by default, or per-model cost when Per-model refit cost (`modelRefitCost`) is on).
- **Paint** — pick one of the 16 company colour swatches to override the vehicle's colour (trains paint the whole consist), or **Default** to inherit group/company colour.

### Orders and timetables

Open **Orders** from a Vehicle window or a Depot row. A vehicle needs at least 2 distinct stations to run a normal route (and can hold up to 16 orders).

- **Add stops** — click **+ Add stop**, then either click a station, waypoint, buoy, or depot on the map, click a row in the **Stations** list (`B` / `F7`), or pick a station/depot in the dropdown and click **Add** (appends to the end) or **Insert** (inserts right after the current order). Press `Esc` to exit add-stop mode.
- **Add depot or conditional orders** — click **+ Nearest depot** to append a dynamic go-to-nearest-depot order, or **+ Add conditional** to append a conditional jump.
- **Manage the order list** — on each order card, click **Skip** to immediately send the vehicle to that order (leaving any station stop without finishing loading), **▲** / **▼** to reorder (automatically updating conditional jump targets), or **✕** to delete.
- **Station order flags**:
  - **Load**: `Normal load` (takes available cargo and departs), `Full load` (waits until full capacity; ignored if fewer than 2 distinct stations are in orders), `Full load any` (in mixed consists, departs once any cargo slice is full), `No loading`.
  - **Unload**: `Normal unload` (delivers and earns cash if station accepts cargo, otherwise keeps cargo aboard), `Unload all` (delivers if accepted, otherwise drops cargo as waiting transfer cargo), `Transfer` (leaves cargo at station for another vehicle without cash payment, awarding virtual transfer credits based on Feeder payment share (`feederPaymentShare`)), `No unloading`.
  - **Stop** (trains and road vehicles only; ships and aircraft are always non-stop): `Non-stop` (default; passes intermediate stations without stopping), `Stop at all stations` (stops to load/unload normally at every own station along the path), `Go via` (passes through the destination without stopping; waypoints are always Go via).
  - **auto refit** — checkbox shown on loading station stops when Refit at station orders (`stationAutoRefit`) is on (off by default); after unloading, an empty single-cargo vehicle refits to whichever supported cargo has the most waiting for its next stop.
  - **Timing and speed** (expandable section on non-depot stops): set **Wait** days (0–365), **Travel** days (0–365), **Stop location** on the platform for trains (`Near end`, `Middle`, `Far end`), and **Speed limit** (1–1000 km/h scaled to display unit; not available for aircraft). Click **Clear time** or **Clear speed** (`Ctrl+click` clears all orders).
- **Depot order flags** (on fixed or nearest-depot orders):
  - **service only if needed** — skips the depot visit unless the vehicle is due for service (unless the order also has a refit and Refit depot orders always visit (`depotRefitAlwaysVisits`) is on).
  - **stop in depot** — parks the vehicle inside the depot until started manually (resuming with the next order).
  - **unbunch** — holds the vehicle in the depot so vehicles with shared orders depart at evenly spaced intervals over their measured round trip (cannot be combined with `service only if needed`, `stop in depot`, multiple unbunch orders, full-load orders, or conditional orders).
  - **Refit** — automatically refits the vehicle to the chosen cargo when it visits this depot order.
- **Conditional orders** — jump to a target order when a condition holds, otherwise fall through to the next order:
  - **Variables**: `Load %`, `Reliability %`, `Max speed (km/h)`, `Age (years)`, `Requires service` (`is true`/`is false`), `Always`, `Remaining lifetime (years)`, `Max reliability %`, `Driving backwards` (`is true`/`is false`, trains only).
  - **Comparators**: `==`, `!=`, `<`, `<=`, `>`, `>=` against an integer value.
- **More actions (`More ▾`)**:
  - **Copy orders from… / Share orders with…** — copy or link orders with another player vehicle of the same kind and road type. Shared-order vehicles stay synchronised on edits and show an **Unshare** button beneath the list.
  - **Autofill timetable** — records actual wait and travel days over one full loop of orders (`Ctrl+click` keeps longer existing wait times when Timetable estimates (`timetableEstimates`) is on).
  - **Start date** — set days from now before the vehicle begins its timetable (waiting at order 0 until then); **Spread evenly** spaces start dates across all vehicles sharing the orders (requires every non-conditional order to have a travel time).
  - **Reset late** — clears recorded lateness (for the vehicle and its shared-order group).
  - **Clear order backup** — clears the stored order backup for this vehicle's depot.

### Vehicle list and groups

Open `Toolbar > Vehicles` (`V`) to manage your entire fleet (rivals are not listed):

- **Filter and sort** — filter by **Show** (`All`, `Trains`, `Road`, `Aircraft`, `Ships`), **Cargo** (matching any cargo a vehicle or its wagons carry), and **Group**. Sort ascending or descending by `Name`, `Profit this year`, `Profit last year`, `Age`, `Reliability`, `Lateness`, `Max speed`, `Value`, `Model`, `Length (wagons)`, `Cargo`, `Time to live`, `Number`, or `Total capacity`.
- **Fleet-wide actions** — **Start all**, **Stop all**, **Send for servicing**, and **Send to depot** apply to all vehicles currently shown by your active filters; **Autoreplace…** opens the Autoreplace window. Each row also has a **Follow** button.
- **Group by** — switch between `None` (flat list), `Shared orders`, and `Group` to collapse vehicles into expandable summary buckets showing count, per-kind breakdown tooltip, total/average profit this year, profit last year, and average occupancy (`Usage %`). When grouped, the Sort selector sorts buckets by `Count`, `Total profit this year`, `Average profit this year`, `Total profit last year`, `Current usage`, `Total capacity`, `Number`, or `Total length`.
- **Manage vehicle groups** — use **New group…**, **Rename group…**, and **Delete group** (ungroups members and promotes child groups). With a group selected in the **Group** filter, you can also set:
  - **Parent** — nest a group under another group (non-circular).
  - **Group colour** — pick a colour swatch (or **Company colour** to reset) for all vehicles in the group unless overridden on the vehicle.
  - **Protect from autoreplace** — stops autoreplace/autorenew from replacing vehicles in this group (by default blocks all rules and autorenew; with OpenTTD group protection (`autoreplaceProtectOttd`) on, blocks only company-wide rules while allowing the group's own rules and autorenew).
  - **Autorenew** — override company Autorenew per group (`Company default`, `Renew on`, `Renew off`) when Per-group autorenew (`groupAutorenew`) is on (off by default).

### Servicing, breakdowns, reliability, and engine previews

- **Reliability and breakdowns** — each model has a base reliability (models introduced within the last 2 years start with slightly reduced reliability). Travelling vehicles lose reliability each day (4 units/day on the internal 25,600 scale, or 10 units/day once a successor model has made the model obsolete; Old vehicles wear out faster (OpenTTD) (`ageDecayOttd`) doubles decay each year past maximum age up to 32x).
- **Breakdown behaviour** — controlled by Breakdowns (`breakdowns`: `Normal`, `Reduced`, or `None`) and Ships break down less (`shipBreakdownReduced`). A breakdown lasts 5 days: aircraft pause at speed 0 until repaired, while trains, road vehicles, and ships crawl at 1/4 max speed (ships at 5 mph) unless Broken-down vehicles stop (OpenTTD) (`breakdownStop`) is on (off by default), in which case they halt completely and block traffic behind them.
- **Servicing** — set a default interval via Service interval (days) (`serviceIntervalDays`, 0 = off) or per vehicle in its Vehicle window. When due (and Breakdowns are on, or No servicing without breakdowns (`noServicingIfNoBreakdowns`) is off), the vehicle visits the nearest reachable depot after finishing its current stop, restores reliability to its model base, and resumes its route without stopping. Entering a depot restores reliability only if the vehicle has a service interval set or Service on every depot visit (OpenTTD) (`serviceOnDepotVisit`) is on; helicopters also service on helipads when Helicopters service at helipads (`serviceAtHelipad`) is on.
- **Autorenew** — when Autorenew (`autorenew`) is on (off by default), vehicles older than their effective maximum age (base maximum age plus Extend vehicle life (`extendVehicleLife`), plus Renew after max age (months) (`engineRenewMonths`)) are replaced with a fresh vehicle of the same model on their next depot stop or service visit, provided the company holds at least Money needed to renew (`engineRenewMoney`) and can afford `new price - resale value`.
- **Engine preview offers** — when Engine preview (`enginePreview`) is on (off by default), newly introduced vehicle models are first offered exclusively for 1 year to the highest-performing company already operating that vehicle type. You receive a **Message from vehicle manufacturer** dialog with 20 days to click **Yes** (exclusive rights for 365 days) or **No** (passes to the next company, or goes public if none remain; Engine preview block (20 months) (`enginePreviewBlock`) prevents re-offering a declined or timed-out model to the same company for 20 months).

### Cargo types and payment

Cargo payment is earned upon delivery (or credited virtually on transfers). Payment increases with cargo units delivered, straight-line distance (in whole tiles) between source and delivery station, and faster delivery. Each cargo has a full-pay window of transit days, followed by a slow-decay period and steeper decay afterward. Final payout is scaled by Cargo payment % (`cargoPaymentPercent`), Cargo aging rate (%) (`cargoAgingRate`), Cargo aging in vehicles (`cargoAgeInVehicle`, counting whole 2.5-day periods), Inflation (`inflation`), active **Subsidies**, and city-wide freight booms when Dynamic city events (`cityEvents`) is on (on in the City sim play style).

Open `Toolbar > Stats > Payment rates` to inspect the **Cargo payment rates** chart (payment for delivering 10 units over 20 tiles across 1–200 transit days) for all active cargos on the map.

| Cargo | Availability | Unit | Full-pay days | Slow-decay days |
| --- | --- | --- | --- | --- |
| Passengers | All maps | passengers | 12 | 30 |
| Mail | All maps | bags | 8 | 25 |
| Coal | Default | tonnes | 20 | 80 |
| Wood | Default / Tropic | tonnes | 18 | 70 |
| Oil | Default | kilolitres | 25 | 80 |
| Grain | Default | tonnes | 10 | 50 |
| Livestock | Default | items | 10 | 30 |
| Iron Ore | Default | tonnes | 20 | 80 |
| Steel | Default | tonnes | 12 | 60 |
| Goods | Default / Tropic | crates | 10 | 40 |
| Bauxite / Aluminium / Concrete / Electronics / Vehicles / Consumer Goods | Physical resources only | tonnes / tonnes / tonnes / crates / items / crates | 20 / 14 / 14 / 8 / 8 / 10 | 80 / 60 / 60 / 40 / 40 / 40 |
| Water / Sewage (`WATR` / `SWGE`) | Physical resources only | kilolitres | 6 / 6 | 30 / 30 |
| Fuel (`FUEL`) | Physical resources only | kilolitres | 8 | 40 |
| Valuables | Extra industries (Banks in 1,200+ towns) | bags | 1 | 32 |
| Stone / Building Materials / Paper / Food | Extra industries | tonnes | 20 / 14 / 12 / 4 | 80 / 60 / 50 / 30 |
| Water / Rubber / Fruit / Maize / Copper Ore / Diamonds | Tropic | kilolitres / litres / tonnes / bags | 12 / 2 / 0 / 10 / 12 / 10 | 40 / 20 / 15 / 40 / 255 / 255 |
| Sweets / Sugar / Toys / Batteries / Candyfloss / Toffee / Cola / Bubbles / Plastic / Fizzy Drinks | Toyland | bags / tonnes / items / litres | 8–30 | 25–255 |

### Station ratings, catchment, and waypoints

- **Catchment and joining** — with Modified catchment (`modifiedCatchment`) on (default), catchment radius depends on tile type: rail platforms `4` (`5` with `Modern concrete` style), bus/truck stops `3`, docks `4`, buoys `0`, Small/Commuter/Heliport/Helidepot/Helistation airports `4`, City/Metropolitan airports `6`, International airports `8` (and scenario metro stops wider). With Modified catchment (`modifiedCatchment`) off, every tile catches radius `4`. Station footprints cannot exceed Station spread (tiles) (`stationSpread`, default 12). `Ctrl+click` joins a non-adjacent own station when Distant station join (`distantJoinStations`) is on.
- **Acceptance and cargo pickup** — a station accepts a cargo once buildings in its catchment supply at least 8 eighths of acceptance (`Accepts` chips in the Station window). By default, Stations select goods (`selectGoods`) is on: industries and towns only send cargo to a station after a vehicle has tried to load that cargo there. Each station holds up to 4,000 units per cargo.
- **Station cargo ratings (0–100%)** — updated daily (moving by at most ±1% / ±2 internal points per day toward a target based on days since last pickup, waiting cargo quantity, last carrier vehicle max speed, average carrier vehicle age, plus any active town advertising campaign). Hover over a cargo row in the Station window to inspect the exact rating breakdown. If rating drops to 25% or below and waiting cargo builds up (200+ or 400+), waiting cargo begins decaying; ratings of 50%+ boost town growth/company rating.
- **Loading behaviour** — by default all vehicles loading the same cargo share it, or wait in arrival order if Improved loading (arrival order) (`improvedLoad`) is on. Enable Gradual loading (`gradualLoading`) to load/unload in timed slices (5 units per wagon/road vehicle, 10 per ship, 20 per aircraft, 5 for air mail).
- **Stations list and Waypoints** — open `Toolbar > Lists > Stations` (`B` / `F7`) to sort/search stations by name, waiting cargo, or max rating, and filter by facility (`All`, `Rail`, `Bus`, `Truck`, `Airport`). Click a station on the map to open it and preview its catchment. Open `Toolbar > Lists > Waypoints` (or click a waypoint on the map) to rename, centre, or see vehicles routed via a rail or road waypoint.

### Subsidies

- **Open offers and awards** — open `Toolbar > Stats > Subsidies` to see current **offers** (`offer · N mo`) and **awarded** subsidies (`xN · N mo`). Double-click any row to centre the camera on the source town or industry.
- **How subsidies work** — when Subsidies (`subsidies`) is on (default), up to 4 offers may exist at once (each lasting 12 months before expiring). The first company delivery matching the cargo, origin radius (14 tiles from town centre or 6 tiles from industry footprint), and destination radius wins the subsidy, multiplying payments by Subsidy multiplier (`subsidyMultiplier`, default `x2`) for Subsidy duration (`subsidyMonths`, default `12 months`).

### Industries and supply chains

- **Industry list and window** — open `Toolbar > Lists > Industries` (`I`) to search and sort industries by name, type, last-month production, or transported %; click to inspect, double-click to centre. Clicking an industry on the map opens its window showing **Production last month (% transported)**, a 24-month **History** chart (solid = produced, dashed = transported), **Accepts**, current **Stock**, a custom **Note**, and **Center view**.
- **Funding industries** — open `Toolbar > Landscape > Fund industry` to build an industry on flat land at least 8 tiles from towns (or within 16 tiles of a qualifying 1,200+ town for a Bank). Raw industries depend on Raw industry construction (`rawIndustryConstruction`): `Normal` lets you pick a site, `None` hides raw types, and `Prospect` attempts placement at a random site for the same fee.
- **Industry production, sharing, and closures** — primary producers send daily output to up to 4 stations in range that accept the cargo from them, split proportionally by station rating squared. Processing industries convert delivered inputs at an 80% (`0.8`) ratio. Monthly changes and closures obey Economy type (`economyType`: `Standard (OpenLoco)`, `Smooth (OpenTTD)`, or `Frozen (OpenTTD)`), Industry abandonment (`industryAbandonment`), and Protect last industry (`protectLastIndustry`). Undelivered primary output is discarded unless Industry cargo backlog (`industryCargoBacklog`) is on.
- **City supply chain & freight bridge** — open `Toolbar > Stats > Supply & Tech` (`Supply Chain` tab) to view city-building **Raw Materials**, **Refined Metals**, **Finished Goods**, daily export revenue, active shortages, and **Rail & Freight Bridge** stats. Completed city supply buildings within 6 Manhattan tiles of a rail or truck station automatically push outgoing recipe outputs (up to 240 units per cargo) into that station and mark consumed recipe inputs as accepted there; delivering matching freight (Iron Ore, Coal, Grain, Steel, Building Materials, Food, or Goods) to that station credits the city supply stockpile (up to 500 per resource).
- **Timed contracts** — when Dynamic city & industry contracts (`contracts`) is on (on in the City sim play style), `Toolbar > Stats > Contracts` (`'`) offers timed cargo-delivery and traffic-relief contracts with bonus payouts and breach penalties.

### Metro and network overlays

- **Metro window and overlay** — on scenarios with metro lines (such as Moscow), open `Toolbar > Lists > Metro` (`U`) to view every metro line's colour, name, station count, active trains, and waiting passengers. Clicking a row centres the camera on the line's first station and enables the schematic **Metro lines** overlay; toggle the overlay anytime via the checkbox, `Toolbar > Stats > Metro lines`, or `J`.
- **Link graph overlay** — toggle via `Toolbar > Stats > Link graph`, `,`, or the **Link graph** checkbox in the **Map** window (`P` / `F4`). Draws links between stations coloured by capacity usage (`0%` green → `50%` yellow → `100%` red) with line width showing capacity (`1–4 px`). A floating **Link graph** legend above the minimap lets you toggle individual cargos. When Cargo distribution (passengers/mail) (`cargodist`) or Freight distribution (`freightDistribution`) is enabled, cargo gets specific destination stations and transfers automatically along the link graph; when off, the overlay draws live capacity and fill across consecutive vehicle order stops.

### Vehicle, route, and cargo settings

These settings (in `Settings` / `New Game`) alter how vehicles, stations, and cargo behave:

| Setting (Label and key) | Group | Default | Player effect |
| --- | --- | --- | --- |
| Breakdowns (`breakdowns`) | Vehicles | `Normal` | `Normal`, `Reduced` (half as often), or `None` |
| Broken-down vehicles stop (OpenTTD) (`breakdownStop`) | Vehicles | `Off` | Broken rail/road/ship vehicles halt and block traffic instead of crawling |
| Ships break down less (`shipBreakdownReduced`) | Vehicles | `Off` | Boosts ship reliability when rolling breakdowns |
| Service interval (days) (`serviceIntervalDays`) | Vehicles | `0` | Default depot service interval (0–730 days) for newly bought vehicles |
| No servicing without breakdowns (`noServicingIfNoBreakdowns`) | Vehicles | `On` | Skips scheduled servicing while Breakdowns (`breakdowns`) is `None` |
| Service on every depot visit (OpenTTD) (`serviceOnDepotVisit`) | Vehicles | `Off` | Restores reliability on every depot visit even with interval `0` |
| Helicopters service at helipads (`serviceAtHelipad`) | Vehicles | `Off` | Helicopters service automatically when landing on a helipad |
| Extend vehicle life (`extendVehicleLife`) | Vehicles | `0 years (default)` | Adds +5 to +30 years to every model's max age |
| Old vehicles wear out faster (OpenTTD) (`ageDecayOttd`) | Vehicles | `Off` | Doubles daily reliability decay each year past max age (up to 32x) |
| Vehicles never expire (`neverExpireVehicles`) | Vehicles | `Off` | Keeps older models available for purchase and autoreplace forever |
| Electric engines without catenary (`disableElrails`) | Vehicles | `Off` | Lets electric locomotives run and be bought without catenary |
| Max wagons per train (`maxTrainWagons`) | Vehicles | `12 (default)` | Caps wagons per train (4–32) |
| Max train length (tiles) (`maxTrainLength`) | Vehicles | `7 tiles (default)` | Caps total train length in tiles (1–64) |
| Default freight wagons (`freightTrainWagons`) | Vehicles | `0` | Pre-filled wagon count in Buy Train (0 = automatic 4) |
| Multiple engines per train (`multiEngineConsists`) | Vehicles | `Off` | Allows up to 4 engines in a train's lead block |
| Multihead engine pairs (`multiheadPairs`) | Vehicles | `Off` | Offers twin-unit multihead locomotives |
| Engine position in multi-engine trains (`multiheadInterleave`) | Vehicles | `Off` | Lets extra engines be inserted at a chosen slot in the engine block |
| Platform length limits trains (`platformLength`) | Vehicles | `Off` | Only wagons standing inside the platform load/unload |
| Long trains load slower (`stationLengthLoadingPenalty`) | Vehicles | `Off` | Overhanging trains take longer to load and unload |
| Gradual loading (`gradualLoading`) | Vehicles | `Off` | Loads/unloads cargo in timed slices rather than all at once |
| Improved loading (arrival order) (`improvedLoad`) | Vehicles | `Off` | Serves the earliest-arriving vehicle at a station first |
| Refit loaded vehicles (`partialRefit`) | Vehicles | `Off` | Allows refitting loaded vehicles (keeps same cargo up to new cap; drops different cargo) |
| Refit depot orders always visit (`depotRefitAlwaysVisits`) | Vehicles | `Off` | Depot orders with a refit run even if `service only if needed` is not due |
| Per-model refit cost (`modelRefitCost`) | Vehicles | `Off` | Charges per-model refit rates instead of flat 10% |
| Refit at station orders (`stationAutoRefit`) | Vehicles | `Off` | Enables `auto refit` checkbox on loading station orders |
| Keep train length when replacing (`renewKeepLength`) | Vehicles | `Off` | Drops excess front wagons after autoreplace to fit old/max length |
| Train acceleration (`trainAcceleration`) | Vehicles | `Original` | `Realistic (OpenTTD)` adds OpenTTD curve limits, tractive effort, drag, and slopes |
| Road vehicle acceleration (`roadAcceleration`) | Vehicles | `Original` | `Realistic (OpenTTD)` adds full-load weight, TE, drag, slopes, and cardinal/reverse caps |
| Wagon speed limits (`wagonSpeedLimits`) | Vehicles | `Off` | Caps train speed at its slowest wagon |
| Road vehicle overtaking (`roadOvertaking`) | Vehicles | `Off` | Faster non-tram, non-articulated road vehicles pass slower ones on straight roads |
| Road vehicles queue for a bay (`roadvehQueue`) | Vehicles | `On` | Road vehicles wait for a free stop bay instead of skipping/turning around |
| Road vehicles drive through after 20 days (`roadvehDriveThrough`) | Vehicles | `Off` | Blocked road vehicles drive through moving blockers after 20 days instead of turning after 3 days |
| Tram curve speed cap (`tramCurveCap`) | Vehicles | `Off` | Slows trams on tight corners (61 / 88 km/h) |
| Trams queue behind road vehicles (`tramQueue`) | Vehicles | `Off` | Trams and buses queue behind each other and share stop-bay occupancy |
| Ships move diagonally (8-way) (`shipDiagonal`) | Vehicles | `Off` | Lets ships move diagonally across open water |
| Ships pay turn cost (OpenTTD) (`shipTurnCost`) | Vehicles | `Off` | Ship pathfinder prefers straighter routes |
| Plane speed factor (`planeSpeedFactor`) | Vehicles | `1 (full speed)` | Divides aircraft speed by 1, 2, 3, or 4 |
| Plane crashes (`planeCrashes`) | Vehicles | `Off` | `Off`, `Reduced`, or `Normal` landing crash chance |
| Disasters (`disasters`) | Vehicles | `Off` | Enables periodic disasters (e.g. zeppelins blocking runways, UFOs) |
| Vehicle collisions (`vehicleCollisions`) | Vehicles | `Off` | Head-on same-owner trains crash; trains destroy road vehicles on barred crossings |
| Timetable separation (`timetableSeparation`) | Vehicles | `Off` | Spreads departures evenly for shared-order vehicles on complete timetables |
| Timetable lateness (`timetableLateness`) | Vehicles | `Off` | Adjusts timetabled waits based on accumulated earliness/lateness |
| Timetable estimates (`timetableEstimates`) | Vehicles | `Off` | Records display-only `~` estimated wait and travel days |
| Conditional order waits (`timetableLatenessConditional`) | Vehicles | `On` | Allows timetabled waits on conditional orders when Timetable lateness (`timetableLateness`) is on |
| Timetable sub-day display (`timetableSubDay`) | Vehicles | `Off` | Shows timetable totals in days and hours |
| Autorenew (`autorenew`) | Companies | `Off` | Automatically replaces vehicles past max age at depots |
| Money needed to renew (`engineRenewMoney`) | Companies | `100000` | Minimum cash balance required before autorenew/autoreplace runs |
| Renew after max age (months) (`engineRenewMonths`) | Companies | `6` | Extra months past max age before autorenew triggers |
| Articulated road vehicles (`articulatedRV`) | Companies | `Off` | Offers multi-segment buses, trucks, and trams |
| Engine preview (`enginePreview`) | Companies | `Off` | Offers new vehicle models exclusively for 1 year before public release |
| Engine preview block (20 months) (`enginePreviewBlock`) | Companies | `Off` | Blocks re-offering a declined model for 20 months |
| Per-type vehicle groups (`strictGroupKind`) | Companies | `Off` | Restricts each group to one vehicle kind (train, road, aircraft, ship) |
| Per-group autorenew (`groupAutorenew`) | Vehicles | `Off` | Lets each group override the company Autorenew (`autorenew`) setting |
| OpenTTD group protection (`autoreplaceProtectOttd`) | Vehicles | `Off` | Group protection blocks company rules only, allowing group rules and autorenew |
| New groups copy keep-length setting (`groupCopyKeepLength`) | Vehicles | `Off` | Freezes Keep train length when replacing (`renewKeepLength`) into newly created groups |
| Cargo payment % (`cargoPaymentPercent`) | Economy | `100` | Scales all cargo delivery payments (10–300%) |
| Cargo aging rate (%) (`cargoAgingRate`) | Economy | `100` | Scales cargo transit-day aging for payment (0–250%) |
| Cargo aging in vehicles (`cargoAgeInVehicle`) | Economy | `Off` | Ages carried cargo in whole 2.5-day periods |
| Feeder payment share (%) (`feederPaymentShare`) | Economy | `75 (default)` | Virtual profit share (0–100%) credited to transfer-leg vehicles |
| Stations select goods (`selectGoods`) | Economy | `On` | Cargo is delivered to a station only after a vehicle tries to load it there |
| Cargo distribution (passengers/mail) (`cargodist`) | Economy | `Off` | Gives passengers and mail specific destinations (`Asymmetric` / `Symmetric`) |
| Freight distribution (`freightDistribution`) | Economy | `Manual` | Gives freight cargos specific destinations via the link graph |
| Subsidies (`subsidies`) | Economy | `On` | Offers monthly route subsidies (Subsidy multiplier (`subsidyMultiplier`), Subsidy duration (`subsidyMonths`)) |
| Economy type (`economyType`) | Economy | `Standard (OpenLoco)` | Controls industry production changes (`Standard (OpenLoco)`, `Smooth (OpenTTD)`, `Frozen (OpenTTD)`) |
| Industry cargo scale (%) (`industryCargoScale`) | Economy | `100` | Scales daily industry production (0–500%) |
| Industry cargo backlog (`industryCargoBacklog`) | Economy | `Off` | Keeps undelivered industry output instead of discarding it |
| Modified catchment (`modifiedCatchment`) | Construction | `On` | Uses per-station-type catchment radii instead of uniform 4 |
| Station spread (tiles) (`stationSpread`) | Construction | `12 (default)` | Max bounding-box size (4–64 tiles) for a single station |
| Distant station join (`distantJoinStations`) | Construction | `On` | Allows `Ctrl+click` to join non-adjacent own stations |
| Terminal road stops (`terminalRoadStops`) | Construction | `Off` | Enables dead-end Bus/Truck Terminal placement tools |
| Gradients (`gradients`) | Construction | `Off` | Slopes affect train and road vehicle speed (Train slope steepness (%) (`trainSlopeSteepness`), Road vehicle slope steepness (%) (`roadSlopeSteepness`)) |
| Realistic pathfinder costs (`pathCosts`) | Construction | `Off` | Trains prefer flat, straight routes and avoid red signals or occupied tracks |
| Level crossing barriers (`levelCrossings`) | Construction | `Off` | Road traffic stops at barred crossings when trains approach |
| Train turn-around (`trainFlipReverse`) | Difficulty | `Anywhere (default)` | Controls where trains may reverse (`Anywhere (default)`, `End of line only`, `Never`) |
| Reverse at signals (`reverseAtSignals`) | Difficulty | `On` | Trains waiting at red signals turn around after a timeout |

---

## City sim: towns, happiness, budget and growth

New random-world games start in the **City sim** play style by default (set in `New Game > Play style`), which turns on ten city-simulation rules together: `townTraffic`, `transitModeShift`, `trafficEnvironment`, `rushHourTraffic`, `cityEvents`, `contracts`, `happinessGrowth`, `serviceUpkeep`, `cityTaxes`, and `rciDemand`. Switching to **Classic transport** (or toggling individual options in **Settings**) disables them.

Note: in the **Republic** play style you are the state. Town traffic, mode shift, noise and pollution, rush hours, city events, contracts, happiness-driven growth and service upkeep stay on, but towns do not grow on their own (the Town window **Growth** row reads `None (build housing yourself)`), the **Zone Land** and **Found town** tools and the **Subsidies** window are hidden, and City taxes (`cityTaxes`), R/C/I demand (`rciDemand`) plus the Town window's Local authority row and Authority actions are off or hidden. Build housing, commerce and industry yourself with **Toolbar > Landscape > City Building**.

### Towns and local authority

- **Browse all towns** — Open `Toolbar > Lists > Towns` (`T`) — Lists every town with total population. Sort by name, population, or rating; filter by name; single-click a row to open its Town window, or double-click to center the camera on it.
- **Inspect a town** — Click a town centre or house tile (or use `Toolbar > Query` `9` / `Q` and click the town link) — Opens the Town window showing Population, Houses, Passengers last month, Passengers transported, Goods delivered, Happiness (when Happiness drives town growth (`happinessGrowth`) is on), Needs (when Citizen needs: residents consume food & goods (`citizenNeeds`) is on; `Food 100% · Goods 62%`), Growth status, Food/Water requirements (in sub-arctic snow-line or sub-tropical desert towns), a 20-year (240-month) population history chart, Local authority rank and score, and Authority actions.
- **Center, rename, or add a note** — In the Town window, click **Center view**, **Rename…**, or edit the **Note** box and click **Save note** — Centers the camera, renames the town, or saves a custom note.
- **Found a new town** — Select `Toolbar > Landscape > Found town` (or `Construction Hub > City & Civic > Found Town`) and click a tile — Founds a new town for $40,000 (before inflation) on dry land at height 5 or below, at least 8 Manhattan tiles from any existing town, with at least 40 non-water tiles in a 7×7 area around it and a 2-tile map-edge margin (needs setting Found new towns (`townFounding`) set to `Allowed`; `Forbidden` by default).
- **Local authority rating and refusals** — Serve stations or demolish tiles within Local authority distance (`distLocalAuthority`, default 20 Manhattan tiles) — Each town tracks a company rating from `-1000` to `+1000` (starts at `500`): **Excellent** (400+), **Good** (200–399), **Average** (0–199), **Poor** (-500 to -1), **Appalling** (below -500). Town council tolerance (`townCouncilTolerance`) sets when station construction and town house/road demolition are refused: **Lenient** (default) refuses below `0`, **Tolerant** below `200`, **Hostile** below `400`, and **Permissive** never refuses.
- **Automatic rating changes** — Run stations near a town or clear tiles with Demolish (`8`) — Monthly, your rating changes by `+12` per player station within local authority distance that picked up cargo in the last 20 days, and `-15` per unserved player station. Daily, a town with at least one player station holding a cargo rating of 50%+ gains `+1` rating (once per town per day). Demolishing trees/clearing land near a town costs `-35` rating; demolishing track, houses, or buildings costs `-18`.
- **Republic mode** — In the **Republic** play style the Local authority row (which shows the town rating) and the **Authority actions** buttons are hidden in every Town window, and the **Found town** tool is hidden, so you cannot found towns or run town-council actions.

#### Local authority actions

Open a town's **Town window > Authority actions** and click an action button (costs scale with town population and property inflation; all actions are blocked while a town refuses to deal with you after a caught bribe):

| Action | Base cost (before inflation) | Effect & limits | Setting dependency |
| :--- | :--- | :--- | :--- |
| **Small advertising campaign** | Pop × $4 | `+25` station rating at your stations within 15 tiles for 3 months | Always available (rating < 1000) |
| **Medium advertising campaign** | Pop × $9 | `+50` station rating at your stations within 20 tiles for 6 months | Always available (rating < 1000) |
| **Large advertising campaign** | Pop × $18 | `+75` station rating at your stations within 25 tiles for 12 months | Always available (rating < 1000) |
| **Fund new buildings** | Pop × $40 (min $48,000) | Forces town build speed to 4 for 3 months (cannot re-fund while active) | Needs Fund new buildings (`fundBuildings`; on by default) |
| **Fund local road reconstruction** | Pop × $25 (min $35,000) | Repairs town roads and slows private cars in that town to 50% speed for 6 months | Needs Fund road reconstruction (`fundRoads`; on by default) |
| **Buy exclusive transport rights** | Pop × $120 (min $40,000) | Grants 12 months of exclusive transport rights in the town | Needs Exclusive transport rights (`exclusiveRights`; on by default) |
| **Build a statue of the company owner** | Pop × $60 (min $45,000) | Permanent `+200` company rating in this town (one per town) | Always available (once per town) |
| **Donate money to the town** | Pop × $90 (min $20,000) | `+200` rating (capped at 800) with zero risk of refusal | Needs Allow giving money to towns (`localGiveMoney`; off by default) |
| **Bribe the town council** | Pop × $80 (min $10,000) | `+200` rating (capped at 800), with a 1-in-14 chance of failure; failure drops rating to `-50` (if higher), zeroes station ratings in the town, and bars all actions for 6 months | Needs Allow bribing the town council (`allowTownBribe`; on by default) |

### Town growth and happiness feedback

- **Service-driven town growth** — Deliver passengers, mail, or goods (Goods, Food, or Building Materials) to a town — In the default **Singularity** mode of Town growth model (`townGrowthModel`), a town's monthly base build speed (`1` to `4`) is `1` plus `1` per `100` units delivered (capped at 4; funding new buildings also sets it to 4). Switching Town growth model (`townGrowthModel`) to **OpenTTD** bases growth on the count of stations within local authority distance that picked up or delivered cargo in the last 20 days (towns with zero active stations grow on only 1 in 12 checks).
- **Adjust growth pace and building rules** — Change options in **Settings > Environment** — Town growth rate (`townGrowthRate`) sets pace (`None`, `Slow`, `Normal` default, `Fast` 2×, `Very fast` 4×). Towns build roads (`allowTownRoads`, on by default) and Towns build houses (`placeHouses`, on by default) control whether towns extend streets or add houses; Town roads turn (fix) (`townRoadTurns`, off by default) lets growing town streets bend; Building eras (`buildingEras`, off by default, new-game setting) restricts houses by historical decade and renews old houses; Large houses (2x1, 2x2) (`largeHouses`, off by default, new-game setting) lets towns build 1×2 and 2×2 houses.
- **Climate growth gates** — Serve snow-line or desert towns — In sub-arctic games, towns at or above the snow line only grow if they received **Food** last month; in sub-tropical games, desert towns only grow if they received both **Food** and **Water** last month. Turning on OpenTTD climate growth rules (`climateGrowthOttd`, off by default) allows funded towns to grow anyway and exempts very small towns (90 or fewer people in snow; 60 or fewer in desert).
- **Happiness drives town growth** — Enable Happiness drives town growth (`happinessGrowth`) (needs setting `happinessGrowth`; on in the City sim play style) — Once a month, each town's overall happiness (0–100%) modifies its build speed:
  - **80%+ happiness**: `+2` build speed (up to max `6`).
  - **40%–79% happiness**: `+1` build speed (up to max `6`).
  - **20%–39% happiness**: no change.
  - **10%–19% happiness**: `-1` build speed (floored at `1`).
  - **Below 10% happiness**: build speed drops to `0` (`Stalled`: town extends roads only and builds no new houses).
- **Republic mode** — Towns never grow on their own: the Town window **Growth** row reads `None (build housing yourself)`, and you add population by placing residential city buildings yourself (**Toolbar > Landscape > City Building**).

### Citizen happiness and civic services

- **Check citywide happiness** — View the **HUD Happy pill** (shows `Happy X% · Rating`) or the badge in the Construction Hub; click the HUD Happy pill to jump straight to `Construction Hub > City & Civic` — Scores range from 0–100%: **Thriving** (80+), **Content** (60–79), **Strained** (40–59), **Unhappy** (below 40).
- **How happiness is calculated** — Place civic/education buildings and manage environment, traffic, and taxes — Overall happiness combines five weighted inputs plus any City tax adjustment; with Citizen needs: residents consume food & goods (`citizenNeeds`) on, a sixth needs input takes `20%` and the other five shrink by `×0.8` (with Public services (`publicServices`) on, a services input takes `12%` and every other weight shrinks by a further `×0.88`):
  - **Health (25%)**: Average coverage across town houses and residential city buildings from completed **Neighborhood Clinics** (radius 8, weight 0.70) and **General Hospitals** (radius 16, weight 1.0).
  - **Education (20%)**: `70%` local coverage from completed **City Schools** (radius 10, weight 0.70), **City Universities** (radius 18, weight 0.90), and **Innovation & R&D Campuses** (radius 20, weight 1.0), plus `30%` citywide Education Level (0–100%).
  - **Recreation (15%)**: Average coverage from completed **Pocket Parks** (radius 6, weight 0.65) and **Central Parks** (radius 12, weight 1.0) — plus scenario park landmarks (radius 24).
  - **Environment (25%)**: `100 - (0.45 × average noise + 0.55 × average pollution)` around town houses.
  - **Traffic (15%)**: Citywide average car speed ratio (`0–100%`; defaults to `80` when Town private-car traffic (`townTraffic`) is off).
  - **Map-size scaling**: On maps larger than 128 tiles on either side, service coverage radii scale proportionally up to `3.5×`.
  - **Citizen needs (20%)**: With Citizen needs: residents consume food & goods (`citizenNeeds`) on — The average food and goods satisfaction of residents (0–100) is weighted `20%`, while health, education, recreation, environment and traffic keep `20%`, `16%`, `12%`, `20%` and `12%`; towns are scored on their own residents' purchases and the citywide score on every recorded source (see Citizen needs under City sim).

### City buildings and Building Inspector

- **Place a city building** — Open `Toolbar > Landscape > City Building` or `Construction Hub > City & Civic > Scaled City Building (1x1..3x3)`, pick a building (or press `[` / `]` to cycle), press `R` to rotate rotatable footprints, and click a flat/gentle tile (max height difference 1) — Shows a live placement preview with inflated cost and site suitability (`ideal`, `fair`, or `poor` based on local noise vs. the building's noise tolerance and local pollution). All buildings require an orthogonally adjacent road except **Pocket Park**, **Central Park**, and **Grain & Dairy Farm**.
- **Staged building construction and material boost** — Place a city building with Staged construction crews (`stagedConstruction`) on (or let zones auto-develop) — Buildings progress through four stages: **Excavation** (0–24%), **Foundation** (25–59%), **Frame** (60–99%), and **Complete** (100%). When placed as a paid staged build and your Supply Chain stockpile holds enough **Steel** and **Building Materials** for that building category (`1–3` units each), those materials are consumed at placement to speed up building construction by `1.35×`.
- **Inspect or demolish a placed city building** — Click a city building with `Toolbar > Query` (`9` / `Q`) — Opens the **Building Inspector** showing footprint, category, origin coordinates, residents/jobs, local noise and pollution (`0–100`), construction stage and progress bar, supply-chain recipe and active shortage alerts, local service radius and coverage percentages, a **Workers** row (only with Workforce: workers must reach jobs (`workforce`) on and the building has jobs; with Population: residents age, learn, migrate (`populationDynamics`) on, a tier-2/3 building short of educated workers appends `· needs N skilled` to the count), a **Storage** row (only with Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) on and the building has a supply-chain recipe or is a **Warehouse**; `quantity/100`, or `quantity/400` for a Warehouse), a **Power** row (only with Power grid: buildings need electricity (`powerGrid`) on and the building is completed: generation for a plant, `Distributing power` for a substation, a `Powered`/`Brown-out`/`No power` ratio for a consumer), a **Water** row (only with Water network: pumps, pipes and sewage (`waterNetwork`) on and the building is completed: `Pumping N / 600` or `Idle (no workers) / 600` for a pump, `Storing n / 100` for a tower, `Cleaning` for a sewage plant, and `Supplied`/`Shortage`/`No water`/`Dry` for a consumer), a **Materials** row and a **Buy imports ($X)** button (only with Material construction: sites need delivered materials (`materialConstruction`) on and the building is still under construction), a **Fire damage** row (only with Public services on and the finished building was burnt: `50% output until a fire station covers it`), a **Public Services** group with **Police**, **Fire**, **Health** and **Education** percentages (only with Public services: police, fire, health, education (`publicServices`) on and the building is completed), and a **Demolish Building** button.

#### City building catalog

When Tech tree building unlocks (`techTreeGating`) is off (default), all 48 buildings are available immediately; when on, locked buildings require the listed technology first:

| Building | Category | Size | Rotatable | Base Cost | Residents | Jobs | Tech Unlock (`techTreeGating`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Small Cottage | Residential | 1×1 | No | $1,200 | 18 | 0 | — |
| Suburban Villa | Residential | 1×1 | No | $2,100 | 26 | 0 | — |
| Townhouse Row | Residential | 1×1 | No | $2,400 | 42 | 0 | — |
| Twin Duplexes | Residential | 2×1 | Yes | $4,600 | 68 | 0 | — |
| Mid-Rise Apartments | Residential | 2×1 | Yes | $6,500 | 140 | 0 | — |
| Courtyard Apartments | Residential | 2×2 | No | $11,500 | 210 | 0 | Urban Planning |
| Residential Tower | Residential | 2×2 | No | $16,000 | 360 | 0 | — |
| Terraced Condos | Residential | 2×2 | No | $19,500 | 290 | 0 | — |
| Skyline Residences | Residential | 3×2 | Yes | $34,000 | 540 | 40 | High-Density Skyline |
| Corner Shop | Commercial | 1×1 | No | $2,600 | 0 | 24 | — |
| Artisan Bakery | Commercial | 1×1 | No | $2,900 | 0 | 28 | — |
| Retail Plaza | Commercial | 2×1 | Yes | $6,800 | 0 | 85 | — |
| Shopping Mall | Commercial | 3×2 | Yes | $28,000 | 0 | 420 | — |
| Office Complex | Office | 2×2 | No | $18,500 | 0 | 280 | — |
| Metro Skyscraper | Office | 3×3 | No | $65,000 | 120 | 750 | High-Density Skyline |
| Pocket Park | Civic | 1×1 | No | $900 | 0 | 2 | — |
| Central Park | Civic | 2×2 | No | $4,500 | 0 | 8 | — |
| Neighborhood Clinic | Civic | 2×1 | Yes | $8,500 | 0 | 45 | — |
| City School | Civic | 2×2 | No | $14,000 | 0 | 65 | — |
| General Hospital | Civic | 3×3 | No | $42,000 | 0 | 380 | — |
| Police Station | Civic | 2×2 | No | $18,000 | 0 | 30 | — |
| Fire Station | Civic | 2×2 | No | $20,000 | 0 | 30 | — |
| City University | Education | 3×2 | Yes | $36,000 | 40 | 220 | Higher Education |
| Research Institute | Education | 2×2 | No | $29,000 | 0 | 180 | Higher Education |
| Innovation & R&D Campus | Education | 3×3 | No | $54,000 | 30 | 420 | Semiconductors |
| Urban Greenhouse | Agriculture | 2×1 | Yes | $5,200 | 0 | 40 | Mechanized Farming |
| Grain & Dairy Farm | Agriculture | 3×3 | No | $12,500 | 12 | 95 | — |
| Auto Workshop | Industrial | 1×1 | No | $3,400 | 0 | 30 | — |
| Coal Mine | Industrial | 2×2 | No | $13,000 | 0 | 120 | — |
| Iron Ore Mine | Industrial | 2×2 | No | $14,000 | 0 | 110 | — |
| Bauxite Mine | Industrial | 2×2 | No | $15,500 | 0 | 115 | Bauxite Refining |
| Building Materials Plant | Industrial | 2×2 | No | $18,000 | 0 | 160 | Industrial Metallurgy |
| Food Processing Plant | Industrial | 2×2 | No | $21,000 | 0 | 240 | — |
| Logistics Warehouse | Industrial | 3×2 | Yes | $24,000 | 0 | 290 | — |
| Electronics & Robotics Fab | Industrial | 2×2 | No | $32,000 | 0 | 360 | Semiconductors |
| Steel Plant | Industrial | 3×2 | Yes | $34,000 | 0 | 340 | Industrial Metallurgy |
| Aluminum Smelter | Industrial | 3×2 | Yes | $38,000 | 0 | 320 | Bauxite Refining |
| Auto Assembly Plant | Industrial | 3×2 | Yes | $36,000 | 0 | 460 | Automotive Engineering |
| Warehouse | Industrial | 2×2 | No | $22,000 | 0 | 40 | — |
| Distribution Office | Industrial | 2×1 | Yes | $16,000 | 0 | 20 | — |
| Coal Power Plant | Industrial | 3×3 | No | $48,000 | 0 | 60 | — |
| Substation | Industrial | 1×1 | No | $6,500 | 0 | 0 | — |
| Water Pump | Industrial | 2×2 | No | $18,000 | 0 | 20 | — |
| Water Tower | Industrial | 1×1 | No | $8,000 | 0 | 0 | — |
| Sewage Plant | Industrial | 2×2 | No | $26,000 | 0 | 24 | — |
| Fuel Depot | Industrial | 2×2 | No | $16,000 | 0 | 12 | — |
| Fuel Refinery | Industrial | 3×3 | No | $56,000 | 0 | 70 | — |
| Customs House | Industrial | 3×2 | No | $24,000 | 0 | 24 | — |

### Construction Hub and active crews

- **Open the Construction Hub** — Click `Toolbar > Stats > Construction` (`` ` ``) or click the **HUD Happy** or **R/C/I** pills — Provides a unified build palette, search filter (`Filter tools...`), and quick toggles.
- **Top control bar** — Toggle checkboxes and buttons along the top of the Construction Hub — Includes **Staged crews** (`stagedConstruction`), **Smart routing** (`congestionRouting`), **Metro Lines** (`J`), **Traffic Heat**, **Bottleneck Lens** (`;`), **Noise/Pollution** (`~`), **Day/Night**, **Weather**, **Undo Build** (`!`), **Supply & Tech**, **Workers**, **Traffic Monitor**, and a live Happiness readout.
- **Browse the five tabs** — Click **Roads & Traffic**, **Rail & Trains**, **City & Civic**, **Water & Air**, or **Active Crews** — The contextual options bar lets you switch **Level** (Ground, Bridge / Flyover, Tunnel), **Shape** (for road/rail dragging), **Class** (2-Lane vs. 4-Lane Hwy), **Track** (Rail, Electric, Monorail, Maglev), or **Lot** (category-filtered city buildings + **Rotate (R)**).
- **Manage staged construction crews** — Enable Staged construction crews (`stagedConstruction`, off by default), drag-build road, rail, bridge, flyover, or tunnel projects, and open **Construction Hub > Active Crews** — Up to 12 open jobs can run at once, deploying animated crews (excavators, pavers, steamrollers, cranes, pile drivers, track layers, ballast tampers) through phased construction before committing the infrastructure. Filter jobs (`All`, `Roads`, `Rail`, `Bridges`, `Flyovers`, `Tunnels`) and use per-job buttons:
  - **Go**: center the camera on the job site.
  - **Pause / Resume**: halt or restart crew progress.
  - **Rush**: complete and commit the infrastructure immediately.
  - **Cancel**: abort the job without building it.

### City budget: service upkeep and taxes

- **Service upkeep** — Build completed civic buildings with Service upkeep (`serviceUpkeep`) on (needs setting `serviceUpkeep`; on in the City sim play style) — Every month, each completed civic building costs `1%` of its build price (scaled by property inflation), charged under **Services upkeep** in `Finances` (`F` / `F8`). Residential, commercial, office, industrial, agricultural, and education buildings do not incur service upkeep.
- **Collect city taxes** — Enable City taxes (`cityTaxes`) (needs setting `cityTaxes`; on in the City sim play style) and adjust `Finances window > City tax` (or City tax rate (%) (`cityTaxRate`) in Settings) — Collects monthly revenue (recorded under **City taxes** in Finances, scaled by general inflation) from your tax base: residents of towns you serve (where you own a station within local authority distance), residents of completed city buildings, and `50%` of completed city-building jobs (business tax), at `$0.02` per taxpayer per collected percent.
- **Tax rate range and effects** — Choose `0%` to `20%` (default `6%`, neutral) — Effects on every served town's happiness and all three R/C/I demand bars:
  - **6% (neutral)**: `0` happiness change, `0` demand change.
  - **0%–5% (low taxes)**: `+3` happiness and `+2` R/C/I demand per percentage point below `6%` (up to `+18` happiness and `+12` demand at `0%`).
  - **7%–12%**: `-2` happiness and `-2` R/C/I demand per percentage point above `6%` (down to `-12` happiness and `-12` demand at `12%`).
  - **13%–20% (heavy taxes)**: each point above `12%` costs `-4` happiness (reaching `-44` happiness at `20%`) and `-2` demand per point above `6%` (`-28` at `20%`), and half of every percentage point above `12%` is lost to tax evasion (so `20%` collects an effective `16%` rate).
- **Republic mode** — City taxes (`cityTaxes`) is off, so there is no City taxes revenue and no tax happiness effect; **Service upkeep** (`serviceUpkeep`) still charges `1%` of each civic building's build price every month.

### Zoning and R/C/I demand

- **Paint or clear R/C/I zones** — Select `Toolbar > Landscape > Zone Land` (or `Construction Hub > City & Civic > Zone R/C/I District`), press `C` to cycle `Residential (R) -> Commercial (C) -> Industrial / Office (I) -> Clear Zone`, and click or drag a rectangle over buildable land — Paints or clears zoning. Zones only develop on tiles adjacent to a road with gentle slope (max height difference 1 across a building footprint).
- **Automatic zone development** — Leave road-adjacent zoned tiles open — Every 48 simulation ticks, up to 2 new staged buildings start developing on valid zoned blocks, preferring 2×2 lots (`Residential Tower`, `Courtyard Apartments`, `Terraced Condos`; `Food Processing Plant`, `Electronics & Robotics Fab`, `Office Complex`), then 2×1/1×2 lots (`Mid-Rise Apartments`, `Twin Duplexes`; `Retail Plaza`; `Urban Greenhouse`), then 1×1 lots (`Small Cottage`, `Suburban Villa`, `Townhouse Row`; `Corner Shop`, `Artisan Bakery`; `Auto Workshop`).
- **R/C/I demand** — Monitor the **HUD R/C/I pill** (needs setting `rciDemand`; on in the City sim play style) — Displays demand from `-100` to `+100` for **R**, **C**, and **I**; click it to open `Construction Hub > City & Civic`. When `rciDemand` is on, a zone type only develops while its demand is positive (`> 0`). Demand balances jobs vs. residents (`60%` worker share), shops (`0.25` commercial jobs per resident plus `1%` of town population), citywide happiness (attracting more residents above 50%), and the City tax rate. When `rciDemand` is off, all road-adjacent zones develop regardless of balance.
- **Republic mode** — The **Zone Land** tool is hidden, R/C/I demand (`rciDemand`) is off, and the HUD R/C/I pill is hidden; build residential, commercial and industrial buildings directly with **Toolbar > Landscape > City Building** (or `Construction Hub > City & Civic`).

### City buildings carrying passengers, mail, and freight

- **Passengers and mail at city buildings** — Place a rail, bus, tram, or airport station covering completed city buildings — Completed city buildings generate and accept passengers and mail, plus Goods and (when Extra industries (banks, chains) (`extraIndustries`) is on) Food and Building Materials, based on each tile's equivalent population `(residents + jobs / 2) / (width × height)`. Commercial buildings also accept Goods, and generated passengers/mail feed into the nearest town's monthly totals and follow Town cargo generation (`townCargogenMode`) and city-event multipliers.
- **Rail and truck freight bridge** — Build a rail station or truck stop within 6 Manhattan tiles of a completed supply-chain city building — Every 24 ticks, outgoing recipe outputs are pushed into the nearest freight station (up to 240 units waiting per cargo) as real transport cargo (`Iron Ore`, `Coal`, `Grain`, `Steel`, `Building Materials`, `Food`, `Goods`), and the station automatically accepts that building's consumed inputs. Delivering matching freight by train or truck to a bridged station credits the Supply Chain stockpile directly (up to 500 units per resource).

### Dynamic city events

When Dynamic city events (`cityEvents`) is on (needs setting `cityEvents`; on in the City sim play style), the game rolls once every 30 days (40% chance when no event is active) for a temporary city-wide event, never repeating the immediately preceding event. When active, an **Event pill** appears on the HUD (click it to view remaining days).

| Event | Duration | Passenger Demand | Freight Payout | Road Speed | Factory Output | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Stadium Match Night** | 3 days | `×1.45` | `×1.00` | `×0.90` | `×1.00` | Surges passenger demand while slowing cars |
| **International Tech Expo** | 10 days | `×1.30` | `×1.15` | `×0.95` | `×1.25` | Lifts passengers, freight rates, and factory output |
| **Heavy Winter Blizzard** | 7 days | `×1.15` | `×1.20` | `×0.72` | `×0.90` | Occurs only in Dec–Feb and never in sub-tropical or toyland climates |
| **Infrastructure Steel Boom** | 30 days | `×1.00` | `×1.35` | `×1.00` | `×1.30` | Boosts factory output and freight payouts |
| **City Transit Festival** | 5 days | `×1.35` | `×1.10` | `×1.05` | `×1.00` | Boosts passengers, freight payouts, and road flow |

### Contracts

- **Open Contracts** — Click `Toolbar > Stats > Contracts` (`'`) (needs setting `contracts`; on in the City sim play style) — Displays completed/failed counts, **Active contracts**, and **Open offers**. Double-click any contract row to center the camera on its target town or industry.
- **Receive and accept offers** — Check **Open offers** and click **Accept** — At the start of most months (65% chance), a new offer is generated (up to 3 open offers max; unaccepted offers expire after 6 months). You may hold up to 3 active contracts simultaneously.
- **Contract types**:
  - **Cargo delivery**: Deliver a target quantity of a cargo to any station within 14 Manhattan tiles of a target town centre (Passengers, Mail, or Goods) or within 6 tiles of a target industry footprint (any accepted cargo produced on the map), within a 12-month deadline.
  - **Traffic relief** (only offered when Town private-car traffic (`townTraffic`) is also on, for towns of 300+ population): Keep average road jam within 8 tiles of the town centre at or below `20%` for 3 months within a 9-month deadline.
- **Rewards and penalties** — Complete or miss the deadline — Completing a contract pays its cash reward (scaled by general inflation, logged under **Contracts** in Finances) and grants `+100` local authority rating for town contracts. Letting an active contract expire deducts a breach penalty equal to `15%` of the reward and costs `-50` rating in town contracts.

### Research and the Tech Tree

- **Open the Tech Tree** — Click the **HUD R&D pill**, `Construction Hub > Supply & Tech`, or `Toolbar > Stats > Supply & Tech > Tech Tree & Research` — Shows **Education Level**, **Daily RP Rate**, **Available RP**, **Unlocked Techs**, an **Active Research** progress bar, and the 4-tier clickable tree.
- **Earn Research Points (RP) and Education Level** — Build towns and completed education/research facilities — Every 24 ticks (1 cycle), RP is earned from a `+1 RP/day` base (whenever at least one town exists) plus facility yields: **City School** (`+2 RP/d`, `15` edu pts), **City University** (`+6 RP/d`, `35` edu pts), **Research Institute** (`+10 RP/d`, `20` edu pts), and **Innovation & R&D Campus** (`+16 RP/d`, `45` edu pts). Daily RP is multiplied by unlocked research-speed bonuses; Education Level equals total education points capped at `100%`. When Town private-car traffic (`townTraffic`) is on, each arriving **Students & R&D** car trip also adds `+0.25 RP` directly.
- **Start and complete research** — Click any **Available** (amber) technology whose prerequisites are unlocked — Sets it as your active research target; once your available RP meets its cost, the tech unlocks automatically (and deducts the RP cost). All unlocked techs grant their passive bonuses regardless of whether Tech tree building unlocks (`techTreeGating`) is enabled.

| Technology | Tier | Cost (RP) | Requires | Unlocks (when `techTreeGating` is on) | Effect |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Industrial Metallurgy | 1 | 40 | — | Steel Plant, Building Materials Plant | `+15%` mining output |
| Mechanized Farming | 1 | 35 | — | Urban Greenhouse | `+25%` farm output |
| Urban Planning | 1 | 40 | — | Courtyard Apartments, Grand Roundabout (5×5) | `-15%` noise emission |
| Bauxite Refining | 2 | 75 | Industrial Metallurgy | Aluminum Smelter, Bauxite Mine | `+10%` mining output |
| Higher Education | 2 | 70 | Urban Planning | City University, Research Institute | `+25%` research point generation |
| Smart Traffic Control | 2 | 65 | Urban Planning | Cloverleaf (7×7) | `+15%` congestion speed relief |
| Automotive Engineering | 3 | 120 | Industrial Metallurgy, Bauxite Refining | Auto Assembly Plant | `+20%` factory output |
| Semiconductors | 3 | 130 | Bauxite Refining, Higher Education | Electronics & Robotics Fab, Innovation & R&D Campus | `+20%` research point generation |
| High-Density Skyline | 3 | 110 | Industrial Metallurgy, Urban Planning | Skyline Residences, Metro Skyscraper | `+20%` building construction speed |
| Automation & Robotics | 4 | 200 | Automotive Engineering, Semiconductors | — | `+35%` factory output, `-20%` pollution emission |
| Green Metropolis | 4 | 180 | Mechanized Farming, Higher Education | — | `-30%` pollution emission, `-25%` noise emission |

*(Total noise and pollution multipliers from technologies cannot drop below `0.40×`.)*

### Supply Chain window and recipes

- **Monitor stockpiles and exports** — Open `Toolbar > Stats > Supply & Tech` (or click the **HUD Supply pill**) — Displays **Daily Export Revenue** (credited under **City commerce** in Finances), **Tracked Materials**, **Active Shortages**, **Rail & Freight Bridge** counts, grouped stockpiles (up to `500` units per resource; with `physicalResources` on, the total held in all building storages) with net daily flows (`+N/d` / `-N/d`), and **Active Shortage Warnings** when a consuming building lacks required inputs.
- **Production order and recipes** — Place completed supply-chain city buildings — Every 24 ticks, buildings run in ascending tier order (`1 -> 2 -> 3`) so mines feed smelters and smelters feed factories in the same cycle. Output quantities scale with mining/farm/factory tech bonuses and active city-event factory multipliers.

| Building | Tier | Inputs (per cycle) | Outputs (per cycle) | Direct Export Value | Bridged Freight Cargo |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Iron Ore Mine | 1 | — | Iron Ore ×6 | — | Iron Ore |
| Bauxite Mine | 1 | — | Bauxite Ore ×5 | — | Iron Ore |
| Coal Mine | 1 | — | Coal ×6 | — | Coal |
| Grain & Dairy Farm | 1 | — | Grain & Produce ×6 | — | Grain |
| Urban Greenhouse | 1 | — | Grain & Produce ×3 | — | Grain |
| Water Pump | 1 | — | Water ×6 | — | Water |
| Steel Plant | 2 | Iron Ore ×4, Coal ×2 | Steel ×4 | — | Steel |
| Aluminum Smelter | 2 | Bauxite Ore ×4, Coal ×2 | Aluminum ×4 | — | Steel |
| Building Materials Plant | 2 | Iron Ore ×1, Coal ×1 | Building Materials ×5 | — | Building Materials |
| Food Processing Plant | 2 | Grain & Produce ×4 | Packaged Food ×4 | — | Food |
| Artisan Bakery | 2 | Grain & Produce ×1 | Packaged Food ×1 | $120/cycle | Food |
| Electronics & Robotics Fab | 2 | Aluminum ×2 | Microchips ×3 | — | Goods |
| Coal Power Plant | 2 | Coal ×2 | — | — | — |
| Sewage Plant | 2 | Sewage ×2 | — | — | Sewage |
| Fuel Refinery | 2 | Coal ×3 | Fuel ×4 | — | Fuel |
| Auto Workshop | 3 | Steel ×1 | Cars & Vehicles ×1 | $650/cycle | Goods |
| Auto Assembly Plant | 3 | Steel ×3, Aluminum ×2, Microchips ×1 | Cars & Vehicles ×3 | $2,100/cycle | Goods |
| Logistics Warehouse | 3 | Packaged Food ×2 | Consumer Goods ×2 | $580/cycle | Goods |

With Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) on, the **Bridged Freight Cargo** column becomes one exact cargo per resource instead: Bauxite `BAUX`, Aluminium `ALUM`, Concrete `CONC`, Electronics `ELEC`, Vehicles `VEHI`, Consumer Goods `CGDS`, Water `WATR`, Sewage `SWGE` and Fuel `FUEL`, while Iron Ore, Coal, Grain, Steel and Packaged Food keep `IORE`, `COAL`, `GRAI`, `STEL` and `FOOD` (see Physical resources). Water and Sewage exist only with this setting, so with it off a pump's water and a plant's sewage are never bridged; Fuel likewise needs the Fuel: vehicles burn fuel from depots (`fuelSupply`) setting on.

### Workforce: workers must reach jobs

- **Enable the workforce model** — Turn on Workforce: workers must reach jobs (`workforce`; off by default; **Settings > Economy**; on in the **Republic** play style) — Completed city buildings then produce supply-chain goods and direct export revenue only as far as workers can reach their jobs. Off (default) = unchanged: no worker pools are computed and every building counts as fully staffed.
- **Where workers come from** — Build residential city buildings or use existing towns — Every completed (stage 3) city building with residents and every town supplies workers equal to `round(population × 0.6)` (`WORKER_SHARE` `0.6`), so a Small Cottage with 18 residents supplies 11 workers and a town of 100 people supplies 60. Pools are per building or town, not per citizen.
- **Jobs and walking reach** — Place a completed city building that has jobs next to housing — The workplace can hire any worker whose home (the source building's origin tile, or the town's centre tile) is at most `10` tiles away by Manhattan distance (`WALK_RADIUS`). A mixed-use building's own residents cannot staff its own jobs.
- **Reach by transit** — Put one of your stations within catchment of the housing and a different one within catchment of the workplace, and run a vehicle whose orders visit both — The home is then reachable too (any order list containing both station ids counts; depot orders do not). A single station covering both ends does not create a link, so homes more than `10` tiles away need two stations; AI stations and AI vehicles never link anything.
- **Allocation** — Let the month pass after changing housing, jobs or routes — Worker pools are recomputed at month end, and once at the first supply-chain cycle of a game that has no pools yet. Workplaces are staffed in ascending building id, each taking workers from reachable sources in order walking-first, then nearest, then source key (building or town id), consuming the workers those sources have left; workers taken by one workplace cannot staff another, so the rest stay unemployed.
- **Effects on production and exports** — Watch the Supply Chain window's daily flows and export revenue — Every 24 ticks each building's output is `max(1, round(base × tech/event bonuses × staffed ratio))`, so a partially staffed building still makes at least 1 unit per cycle, and its direct export value is `round(exportValue × bonuses × staffed ratio)`. A building with no reachable workers produces nothing and is listed in **Active Shortage Warnings** with the reason `no workers`.
- **Check staffing in the Building Inspector** — Query a city building that has jobs with the setting on — The **Workers** row shows the staffed count over the job count (for example `11 / 110`), or **No workers can reach this building** when none can. The row is hidden when the setting is off or the building has no jobs.

### Physical resources: goods stored at buildings

- **Enable per-building storage** — Turn on Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`; off by default; **Settings > Economy**; on in the **Republic** play style) — Every completed supply-chain building then keeps its own stock instead of drawing on a shared stockpile: each recipe input and output sits in that building, up to `100` units per resource (`STORAGE_CAP`). Off (default) = unchanged: production reads and writes the global stockpile and nothing is stored at buildings. The setting is read live, but switching it on mid-game does not split the old global stockpile: buildings start from whatever they already store (usually nothing).
- **Production uses only the building's own stock** — Place a mine, smelter or factory and deliver its inputs — Every 24 ticks a building takes its recipe inputs from its own storage and adds the outputs there; a Steel Plant whose store holds no iron ore or coal reports a shortage even when other buildings hold plenty. Tier-1 producers (mines, farms) need no inputs.
- **Outputs stay on site, and a full store stops the building** — Watch the Building Inspector's **Storage** row — Produced goods accumulate in the building, capped at `100` per resource. When any one output is full the building skips that cycle without consuming inputs and is listed in the Supply Chain window's **Active Shortage Warnings** with the reason `storage full`.
- **Load output onto a nearby freight station** — Build a rail or truck station within `6` tiles (Manhattan) of the building (`BRIDGE_RADIUS`) — Every 24 ticks the nearest such station is loaded from the building's real stock (nothing is conjured), up to `240` units of each cargo waiting there (`MAX_BRIDGE_WAITING`), and the building's storage drops by exactly what was loaded. Rail and truck stations always count as freight stations; with the setting on, a station with a ship dock also joins the bridge (every supply resource) and one with an airport joins for **Electronics** only, while bus and tram stops are still ignored. A station already holding its `240`-unit limit of a cargo loads nothing more, so the building's store fills and production stops until the waiting cargo leaves.
- **Haul goods by train or truck to the consumer's station** — Run a freight train or cargo truck between the producer's station and a rail/truck station within `6` tiles of the consuming building — Bridged stations also accept the cargoes their neighbours consume, and a delivery there is credited straight into that consuming building's own storage, capped at `100` (unless a nearby construction site still needs that resource, which takes it first; see Construction from materials); a delivery to a station farther than `6` tiles from any matching consumer credits nothing. Goods therefore need a vehicle: a factory only uses inputs that were physically hauled into its storage.
- **Each resource travels as its own cargo** — With the setting on, the bridge gives every supply resource its own cargo id (`SUPPLY_TO_CARGO_MAP_EXACT`; the nine new ids are `SUPPLY_ONLY_CARGOS` in `js/config/industry/cargos.js`) — **Iron Ore** stays `IORE`, **Bauxite** is `BAUX`, **Coal** `COAL`, **Grain** `GRAI`, **Steel** `STEL`, **Aluminium** `ALUM`, **Building Materials** `CONC`, **Electronics** `ELEC`, **Packaged Food** `FOOD`, **Vehicles** `VEHI`, **Consumer Goods** `CGDS`, **Water** `WATR`, **Sewage** `SWGE` and **Fuel** `FUEL`, so a Bauxite delivery is never credited as Iron Ore. The nine new cargos are used only with this setting and appear in vehicle buy and refit lists only while it is on. With the setting off, the older shared mapping still applies (Bauxite loads as **Iron Ore**, Aluminium as **Steel**, and Electronics, Vehicles and Consumer Goods as **Goods**), and Water, Sewage and Fuel have no shared mapping, so they are never
bridged.
- **Refit or buy freight vehicles for the new cargos** — Open a freight vehicle's refit list, or the buy window, with the setting on — Bulk hoppers whose model carries Iron Ore or Coal also offer **Bauxite** and **Concrete**, steel-class wagons and trucks (models carrying Steel) offer **Aluminium**, and goods-class vans, trucks and ships (models carrying Goods) offer **Electronics**, **Vehicles**, **Consumer Goods**, **Water**, **Sewage** and **Fuel**. The static vehicle catalogue is unchanged and a refit costs the usual share of the vehicle's value (`SUPPLY_CARGO_EXTRAS` in `js/simulation/transport/vehicles/refit.js`).
- **Supply trucks** — With Town private-car traffic (`townTraffic`) spawning **Supply Trucks** (`freight_supply`) between city buildings — On arrival the truck first credits its cargo to a construction site that still needs it (with Material construction: sites need delivered materials (`materialConstruction`) on), then into the storage of the nearest completed matching consuming building (Manhattan distance, no radius limit), then into a Warehouse with room (with Distribution offices: local trucking & warehouses (`distributionOffices`) and Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) on); whatever is left goes to the global stockpile when Physical resources is off.
- **Stockpile is a total of the buildings** — Open `Toolbar > Stats > Supply & Tech` — While the setting is on, the stockpile shown there is recomputed every cycle as the sum of every building storage, so it can exceed the `500`-unit global cap; daily flow accounting, export-revenue crediting and the HUD Supply pill work the same way.
- **Construction materials (speed bonus)** — Spend **Steel** and **Building Materials** to speed up staged construction while Material construction: sites need delivered materials (`materialConstruction`) is off — The two resources are drawn from building storages in ascending building id order, and only when the summed storages hold enough for the whole job; the job then runs `1.35×` faster. With material construction on, the same materials gate progress instead of boosting speed (see Construction from materials).
- **Check and persist** — Query a recipe building, then save and reload — The **Storage** row lists every recipe input and output as `quantity/100` (for example `Steel 40/100`), and building storage is saved with the city building and restored on load.

### Construction from materials

- **Enable material construction** — Turn on Material construction: sites need delivered materials (`materialConstruction`; off by default; **Settings > Economy**; on in the **Republic** play style) and place a city building with Staged construction crews (`stagedConstruction`) on — Every paid, staged city building then gets a construction site holding the **Steel** and **Building Materials** (the `concrete` resource) it needs. Free placements (zone development, scenario buildings) get no site; with the setting off, construction works exactly as before.
- **What a site needs** — Query an unfinished city building — Each site requires `max(1, round(category bonus × footprint tiles × 2))` of Steel and Building Materials. The category bonuses (Steel/Building Materials) are residential `1/2`, commercial `2/2`, office `3/3`, civic `2/3`, industrial `3/2`, agriculture `1/1` and mining `2/2`, so a 2×2 Office Complex needs `Steel 24` and `Building Materials 24`, while a 1×1 Small Cottage needs `Steel 2` and `Building Materials 4`.
- **Materials cap progress** — Watch the Building Inspector's progress bar — Building progress stops at the smallest delivered fraction of the two resources: a site with all its steel and half its building materials stalls at 50%. Finished work is kept; the crews resume automatically as materials arrive, and progress can then continue to 100% once both requirements are met (or imports are bought).
- **Freight deliveries go to sites first** — Unload Steel or Building Materials at a bridged station — A delivery is credited to the nearest unfinished site that still needs that resource within `9` tiles of the station (`BRIDGE_RADIUS` `6` plus `3`) before any recipe consumer and before a Warehouse, and whatever a site cannot take overflows to the next target. With Physical resources on, stations near a site also accept the cargos that site still needs.
- **Draw from the stockpile when physical resources is off** — Leave Steel and Building Materials in the global stockpile with Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) off — Once per 24-tick supply cycle the site takes what it still needs from `state.supplyChain.stockpile`; no vehicles are involved.
- **Buy imports** — In the Building Inspector, read the **Materials** row (for example `Steel 0/24, Building Materials 0/24`) and click **Buy imports ($X)** — Immediately fills every outstanding unit from outside the map. Imports cost `$163` per unit of Steel and `$119` per unit of Building Materials (`IMPORT_MARKUP` `1.25` over the catalogue unit value), charged as construction spending; the button shows the total, disappears once nothing is outstanding, and is refused with **Not enough money** if the company cannot pay. Imports do not consume any stockpile.
- **It replaces the speed bonus** — With the setting on, the old optional Steel/Building Materials speed bonus (`1.35×`) no longer applies to paid staged buildings: the materials gate progress instead.

### Warehouses and distribution offices

- **Enable local logistics** — Turn on Distribution offices: local trucking & warehouses (`distributionOffices`; off by default; **Settings > Economy**; on in the **Republic** play style) **and** Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) — Both settings are required for these buildings to do anything; with either off they can still be placed but store nothing and truck nothing. Place them from `Toolbar > Landscape > City Building` or **Construction Hub > City & Civic > Lot**.
- **Warehouse** — Place the `2×2`, `$22,000`, `40`-job, non-rotatable Warehouse — It keeps up to `400` units of each supply resource (`WAREHOUSE_CAP`, against `100` for recipe buildings), and its **Storage** row lists what it holds as `quantity/400`. It accepts any supply cargo delivered by freight to a rail/truck station (or dock; airports take Electronics only) within `6` tiles, but its stock is never loaded back onto stations — local distribution moves it to consumers instead. Warehouse stock counts in the Supply Chain window's stockpile total.
- **Distribution Office** — Place the `2×1`, `$16,000`, `20`-job, rotatable Distribution Office — Once per 24-tick supply cycle it automatically trucks goods between completed buildings within `12` tiles (Manhattan from building origins), moving at most `40` units per cycle. Passes run in ascending building id order: (1) producer outputs to consumers that use them as recipe inputs; (1b) with Citizen needs: residents consume food & goods (`citizenNeeds`) on, producer surplus of Packaged Food and Consumer Goods into shops in the radius; (2) leftover producer outputs into nearby Warehouses; (3) Warehouse stock to consumers that still need inputs. A single office's per-cycle budget is shared across all passes.
- **Workforce scales capacity** — With Workforce: workers must reach jobs (`workforce`) on, a Distribution Office's per-cycle capacity becomes `round(40 × staffing ratio)`, so a partly staffed office moves proportionally less; a Warehouse needs no staffing to store goods.
- **Overflow and persistence** — Deliveries a consumer cannot take flow on to a Warehouse — Sites, consumers and Warehouses are tried in that order, so goods are not lost while a Warehouse has room. Warehouse storage is saved with the city building and restored on load.

### Citizen needs: shops must be supplied

- **Enable citizen needs** — Turn on Citizen needs: residents consume food & goods (`citizenNeeds`; off by default; **Settings > Economy**; on in the **Republic** play style) — Every month each completed city building with residents (the `Pop` column, so mixed-use towers and campus buildings count too) and every town buys **Packaged Food** and **Consumer Goods** from shops in reach. Off (default) = unchanged: nothing is bought, no `state.citizenNeeds` record is created and shops never accept stock.
- **Shops are completed commercial buildings** — Place a `Corner Shop`, `Artisan Bakery`, `Retail Plaza` or `Shopping Mall` and let it finish — Only completed (stage 3) `commercial` city buildings act as shops. Buildings and towns buy from shops whose origin is at most `12` tiles away by Manhattan distance (`SHOP_RADIUS`), nearest first with ties by building id, and a shop holds up to `100` units of each resource (`SHOP_CAP`).
- **What residents consume** — Let a month pass — Every month each source demands `round(population × 4 / 100)` Packaged Food and `round(population × 3 / 100)` Consumer Goods (`FOOD_PER_100` `4`, `GOODS_PER_100` `3`), so 1,000 residents eat `40` food and use `30` goods. A source with no residents demands nothing and counts as fully satisfied. The purchase runs in the month-end town update after the towns' own monthly roll and before happiness-driven growth (`js/simulation/city/townManager.js:42`).
- **Refill shops by freight** — Deliver **Packaged Food** or **Consumer Goods** to a rail or truck station within `6` tiles (`BRIDGE_RADIUS`) of a shop — A station near a shop accepts both cargos, and with Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) on, an unloaded delivery is credited straight into that shop's own storage (capped at `100`) before any Warehouse. Nothing is conjured: a shop only sells what was hauled to it.
- **Refill shops with distribution offices** — Turn on Distribution offices: local trucking & warehouses (`distributionOffices`) and build a Distribution Office within `12` tiles of the producers and shops — The office's first pass trucks producer surplus of Packaged Food and Consumer Goods (from Food Processing Plants, Artisan Bakeries and Logistics Warehouses) into shops in its radius before filling Warehouses, sharing its `40`-unit-per-cycle budget.
- **With physical resources off shops draw on the global stockpile** — Leave Physical resources off — Shops have no storage of their own and simply sell whatever `state.supplyChain.stockpile` holds, so the stockpile must be kept stocked by deliveries; a shop still has to be within `12` tiles of the residents.
- **Needs weigh 20% of happiness** — Watch happiness fall when shops run dry — With the setting on, happiness gains a sixth input: needs `20%`, health `20%`, education `16%`, recreation `12%`, environment `20%`, traffic `12%`, plus the City tax adjustment (the default five shrink proportionally, `×0.8`). A source's needs score is the average of its food and goods satisfaction (`0–100`), the citywide score averages every recorded source, and each town is scored on its own residents; everything reads `100` until the first monthly pass.
- **Check the Needs row** — Open a Town window — The **Needs** row shows `Food 100% · Goods 62%` for that town's last monthly purchase (hidden when the setting is off); unmet needs lower the town's happiness and, with Happiness drives town growth (`happinessGrowth`) on, its build speed.

### Power grid: buildings need electricity

- **Enable the power grid** — Turn on Power grid: buildings need electricity (`powerGrid`; off by default; **Settings > Economy**; on in the **Republic** play style) — Completed processing buildings then produce only as far as a substation network can supply them. Off (default) = unchanged: no grid is computed, `state.powerGrid` is never created and every building runs at full power.
- **Link plants and substations** — Place a **Coal Power Plant** (`3×3`, `$48,000`, `60` jobs) and one or more **Substations** (`1×1`, `$6,500`, no jobs) — Both are grid nodes, and two nodes whose origin tiles are at most `16` tiles apart by Manhattan distance (`POWER_LINK_RANGE`) are linked; every linked group is one network. v1 has no power-line tiles, so the link is a distance rule only.
- **Demand is one unit per job, from factories only** — Finish a smelter or factory near a substation — Every completed building whose supply-chain recipe has inputs (the tier-2/3 processing buildings) adds `1` unit of demand per job to the network of its nearest substation within `8` tiles (Manhattan, `SUBSTATION_RADIUS`); a building outside every substation radius gets no power at all. Tier-1 extraction (mines, farms) and civic, office and commercial buildings are not wired in v1, so a new country can bootstrap: mines run unpowered and their coal starts the first plant. A network's ratio is `min(1, supply / demand)`.
- **Supply comes from a coal-burning plant** — Deliver **Coal** to the plant — The plant's tier-2 recipe burns `Coal ×2` per 24-tick supply cycle (like a smelter) and, when that recipe ran, supplies `400` units (`POWER_PLANT_CAPACITY`); with Workforce: workers must reach jobs (`workforce`) on the output also scales with its staffing ratio. With Physical resources on, the coal must be hauled into the plant's own storage (a station within `6` tiles or a Distribution Office can feed it); with it off the plant draws coal from the global stockpile. The plant consumes its coal every cycle whether or not anything needs the power.
- **The first fuel powers the grid one cycle later** — Wait one 24-tick supply cycle after fuelling a new plant — The grid is recomputed at the start of each supply cycle from the previous cycle's plant run state (`js/simulation/industry/supplyChain.js:266`), so the cycle that first receives coal still runs unpowered and the next one is powered.
- **Production ratio and shortages** — Watch the Supply Chain window's **Active Shortage Warnings** — A processing building's production ratio becomes `workforce ratio × power ratio`: a ratio of `0` produces nothing and is listed with the reason `no power`, while a partial ratio is a brown-out that scales outputs (each output still makes at least `1` unit) and its direct export revenue. Power buildings themselves skip the check.
- **Check the Power row** — Query a completed building with `Toolbar > Query` (`9` / `Q`) — A plant shows `Generating 400 / 400` or `Idle (no fuel or workers) / 400`, a substation shows `Distributing power`, and a completed factory (a building whose recipe has inputs) shows `Powered 100%`, `Brown-out 62%`, `No power (no plant supply)` or `No power (no substation in reach)`. The row is hidden when the setting is off, the building is unfinished, or it needs no power (mines, farms and civic/commercial buildings are not wired yet).

### Population: residents age, learn and migrate

- **Enable population dynamics** — Turn on Population: residents age, learn, migrate (`populationDynamics`; off by default; **Settings > Economy**; on in the **Republic** play style) — Every completed residential city building (a catalogue `Pop` above `0`) and every town then gets a cohort pool split `20%` children, `60%` workers and `20%` retired (`CHILDREN_SHARE` `0.2` and the workforce's `WORKER_SHARE` `0.6`; the remainder is retired). Off (default) = unchanged: no `state.population` record is created and `building.pop` / `town.population` keep their historical values, so saves and hashes stay identical. The monthly pass runs at the end of the month update, after citizen needs and happiness-driven growth and before the workforce pools (`js/simulation/city/townManager.js:47`), in ascending building and town id order.
- **Aging, births and deaths** — Let the months pass — Each month `1/15` of the children become workers and `1/500` of the workers retire (`AGE_CHILDREN_PER_MONTH`, `AGE_WORKERS_PER_MONTH`); deaths take `1/4800` of the children, `1/3600` of the workers and `1/360` of the retired; births add one child per `900` workers per month (`BIRTHS_PER_WORKER_PER_MONTH`), with the fractional remainder carried in the record so a small pool still sees a birth every few months instead of rounding to zero forever. All flows are integer and deterministic.
- **Education decides who can work skilled jobs** — Build schools, universities and research institutes around housing — The skilled share of a pool's workers converges by `1/24` of the gap per month towards `0.9 ×` the local education score (`SKILLED_CONVERGENCE` `1/24`, `SKILLED_MAX_SHARE` `0.9`); the score is the education service coverage at a building's centre or the town's own education score (`js/simulation/city/cityServices.js`). With Workforce: workers must reach jobs (`workforce`) on, tier-2 recipes (smelters, food plant, bakery, fab and the sewage plant) need `30%` of their jobs filled by skilled workers and tier-3 recipes (workshop, car plant, logistics warehouse) `50%` (`SKILLED_SHARE_BY_TIER`); tier-1 recipes (mines, farms and the water pump) and buildings with no recipe (civic, commercial, office, residential) need none, and the coal power plant is exempt too. A workplace is then staffed to `min(jobs, available workers, floor(available skilled / required share))`, so a mill surrounded by plenty of unskilled neighbours still reports a shortage.
- **Migration follows happiness, jobs and housing** — Watch the Town window's **Migration** row — A pool below `40` happiness (`UNHAPPY_BELOW`) loses workers at up to `2%` of them a month (`MIGRATION_RATE` `0.02`, scaled by `(40 − happiness) / 40`), and, when city-wide unemployment is above `25%` (`UNEMPLOYED_DEPART_ABOVE`), a second pressure of up to `1%` a month at half weight applies (the larger of the two pressures is used, never their sum). At `65` happiness or above (`HAPPY_AT_OR_ABOVE`) with housing headroom and, when the workforce pass is known, at least one open job, workers move in at the same `2%`-maximum rate. A building uses its nearest town's happiness and falls back to the city-wide score; job and unemployment figures come from the last workforce pass and are unknown (so only housing limits growth) with Workforce off.
- **Housing caps the pool, and residents are written back** — Build housing and watch the residents — A pool never exceeds its housing: a city building's pool is capped at the catalogue `Pop` and the new total is written back into that building's `pop`, so citizen needs and the workforce model see the current residents. Town pools are capped at the house-derived `town.population` but never written back, so the legacy town total (which counts every house, vacancies included) is unchanged.
- **Check the Town window rows** — Open a Town window — With the setting on it gains a **Population split** row (`Children 120 · Workers 360 · Retired 120`), a **Skilled** row (the share of the workers, e.g. `42%`) and a **Migration** row (`+3 / -1`, people in and out last month); all three read `—` before the first monthly pass.
- **Check skilled staffing in the Building Inspector** — Query a tier-2/3 supply building — The **Workers** row appends `· needs N skilled` when the job is short of educated workers, and the Supply Chain window lists the building under **Active Shortage Warnings** with the reason `skilled workers` instead of `no workers` (`js/simulation/industry/supplyChain.js:337`).

### Water network: pumps, towers and sewage

- **Enable the water network** — Turn on Water network: pumps, pipes and sewage (`waterNetwork`; off by default; **Settings > Economy**; on in the **Republic** play style) — Completed buildings then produce only as far as a water network can supply them. Off (default) = unchanged: no network is computed, `state.waterNetwork` is never created and every building runs at full water. v1 has no pipe tiles, so the network is a node graph exactly like the power grid.
- **Place the three water buildings** — Build a **Water Pump** (`2×2`, `$18,000`, `20` jobs), one or more **Water Towers** (`1×1`, `$8,000`, no jobs) and optionally a **Sewage Plant** (`2×2`, `$26,000`, `24` jobs) — Pumps, towers and plants are the nodes of the network, and two nodes whose origin tiles are at most `16` tiles apart by Manhattan distance (`WATER_LINK_RANGE`) are linked; every linked group is one network. A consumer is served by its nearest tower within `8` tiles (`WATER_TOWER_RADIUS`, ties by tower id) and is dry outside every tower radius.
- **Supply is a pump's rating** — Staff a pump and let one 24-tick supply cycle pass — A pump whose recipe ran in the previous cycle rates `600` water units (`WATER_PUMP_CAPACITY`) for its network; with Workforce: workers must reach jobs (`workforce`) on the rating also scales with the pump's staffing ratio. The pump's own recipe still produces `Water ×6` per cycle as physical, truckable stock, and a full store does not switch it off, so it keeps supplying the network. The sewage plant rates `600` of cleaning capacity (`SEWAGE_PLANT_CAPACITY`) and burns `Sewage ×2` per cycle from its own store; nothing produces sewage in v1, so a plant only runs once sewage is delivered to it.
- **Demand is one unit per job, inside a tower radius** — Finish a smelter, factory, shop or office near a tower — Every completed building with jobs or residents is assigned to its nearest tower, and each job adds `1` unit of water demand (`WATER_DEMAND_PER_JOB`); residential buildings demand nothing in v1 because the rule is per job, but they are still tracked as consumers for the inspector. A building outside every tower radius gets no water at all. A network's ratio is `min(1, supply / demand)`.
- **The network lags one supply cycle** — Wait one 24-tick cycle after finishing a tower or staffing a pump — Networks are recomputed at the start of every supply cycle from the previous cycle's pump/plant run state (`js/simulation/industry/supplyChain.js:271`), the same one-cycle lag as the power grid, so new supply only counts from the next cycle.
- **Production ratio and shortages** — Watch the Supply Chain window's **Active Shortage Warnings** — A building's production ratio becomes `workforce ratio × power ratio × water ratio`: a ratio of `0` produces nothing and is listed with the reason `no water`, while a partial ratio scales the outputs (each output still makes at least `1` unit) and its direct export revenue. Water buildings skip the check, so a pump is never throttled by its own network.
- **Check the Water row** — Query a completed building with `Toolbar > Query` (`9` / `Q`) — A pump shows `Pumping 600 / 600` or `Idle (no workers) / 600`, a tower shows `Storing 0 / 100` (its display-only `WATER_TOWER_STORAGE_CAP` buffer), a sewage plant shows `Cleaning`, and a consumer shows `Supplied 100%`, `Shortage 62%`, `No water (no pump supply)` or `Dry (no tower in reach)`. The row is hidden when the setting is off or the building is unfinished.
- **Water and sewage travel as freight** — Also turn on Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) — Water and Sewage are two new supply resources (`SUPPLY_RESOURCES`, `14` in total) with their own cargos `WATR` and `SWGE` in `SUPPLY_ONLY_CARGOS`; goods-class vehicles (models that carry Goods: box vans, goods trucks and cargo ships) can refit or be bought for them (`SUPPLY_CARGO_EXTRAS.GOOD` in `js/simulation/transport/vehicles/refit.js`). They appear in vehicle buy and refit lists and on bridged stations only while physical resources is on; with it off, a pump's water goes to the global stockpile and water and sewage are never hauled.

### Public services: police, fire, health and education

- **Enable public services** — Turn on Public services: police, fire, health, education (`publicServices`; off by default; **Settings > Economy**; on in the **Republic** play style) — Completed police and fire stations, hospitals and schools then cover nearby buildings up to their capacity, and uncovered fires and crime cost the city. Off (default) = unchanged: nothing is computed, `state.publicServices` is never created, `serviceStatus()` returns `100%` for every service and happiness keeps its historical weights. Coverage, fires and repairs are refreshed by a monthly pass.
- **Place the providers** — Build a **Police Station** (`2×2`, `$18,000`, `30` jobs) and a **Fire Station** (`2×2`, `$20,000`, `30` jobs); health comes from the existing **General Hospital** and education from the existing **City School** and **City University** — Only completed (stage 3) buildings provide a service, and every provider reaches `10` tiles by Manhattan distance (`SERVICE_RADIUS`).
- **Coverage is a point budget** — Finish a provider and watch its neighbours — A fully staffed police or fire station protects `120` residents-plus-jobs points (`POLICE_CAPACITY` `120`, `FIRE_CAPACITY` `120`), a hospital treats `100` (`HEALTH_CAPACITY`) and a school or university teaches `150` (`EDUCATION_CAPACITY`). With Workforce: workers must reach jobs (`workforce`) on, capacity is scaled by the provider's staffing ratio.
- **Who needs what** — Query a building — Residential buildings need police, fire, health and education; commercial, office, industrial and agriculture buildings (workplaces) need police, fire and health; civic buildings (parks and public buildings) need police and fire. Demand is `pop + jobs`, so a tower with 360 residents demands `360` points while a park with 8 jobs demands `8`.
- **Nearest buildings are covered first** — Compare the inspector percentages — Each service sorts consumers by distance to their nearest provider (ties by building id) and takes points from that provider until it is full, so when demand exceeds capacity the farthest buildings are left uncovered. A service at `50%` coverage or more counts as covered (`SERVICE_COVERED_THRESHOLD`), and the fire, repair and crime rules below all trigger under it.
- **Uncovered fires cost money and halve output** — Leave a building without fire cover and let months pass — Every month a completed building with fire coverage below `50%` rolls a deterministic fire chance of `2%` at zero coverage (`FIRE_CHANCE_PER_MONTH`), falling linearly to `0` at `50%`. A fire charges `3%` of the building's build cost (`REPAIR_COST_RATE`) and sets **Fire damage**; the inspector shows `50% output until a fire station covers it`, and the production ratio is multiplied by `0.5` (`DAMAGED_OUTPUT_RATIO`), so the building makes half its output while still consuming the full recipe inputs.
- **Repairs are automatic once covered** — Get a fire station's coverage to `50%` or more — In the first monthly pass that covers the damaged building, the owner pays the same `3%` of the build cost again and the flag clears, restoring full output. A damaged building left uncovered is never repaired, so the lost output keeps compounding.
- **Uncovered crime lowers happiness** — Watch the town happiness score — Each building whose police coverage is below `50%` adds its demand to the crime pool, and the penalty is up to `6` happiness points (`POLICE_CRIME_PENALTY_MAX`) scaled by that pool's share of total police demand; the same penalty is deducted from the citywide services score.
- **Services are 12% of town happiness** — Compare a town before and after coverage improves — With the setting on, the services score (mean coverage of what each building needs, minus crime) takes `12%` of town happiness (`SERVICES_HAPPINESS_WEIGHT` `0.12`) and the other components shrink by `×0.88`. Off (default) = the old weights, unchanged.
- **Check the rows** — Query a completed building and open a Town window — The Building Inspector gains **Public Services** percentages for **Police**, **Fire**, **Health** and **Education**, plus the **Fire damage** row on a burnt building; the Town window's **Services** row shows the mean score of buildings within `10` tiles of the town centre (falling back to the citywide score when nothing is nearby). Both are hidden when the setting is off.

### Fuel: vehicles burn fuel from depots

- **Enable fuel** — Turn on Fuel: vehicles burn fuel from depots (`fuelSupply`; off by default; **Settings > Economy**; on in the **Republic** play style) — Every running vehicle then burns fuel and refuels from a fuel depot in range. The setting alone changes nothing: the network stays inert (`fuelActive` is false) until at least one completed **Fuel Depot** exists, and with no depot every vehicle counts as having a full tank. Off (default) = unchanged: no `state.fuelNetwork`, no burning, no stranding.
- **Build a fuel depot** — Place a **Fuel Depot** (`2×2`, `$16,000`, `12` jobs) — A depot has no recipe and produces nothing; it stores up to `300` fuel (`FUEL_DEPOT_CAPACITY`) in its own storage. It accepts **Fuel** delivered to a rail or truck station (or, with Physical resources on, a ship dock) within `6` tiles (`BRIDGE_RADIUS`), and that delivery is credited to the depot rather than to a warehouse.
- **Refine fuel from coal** — Place a **Fuel Refinery** (`3×3`, `$56,000`, `70` jobs) — Its tier-2 recipe turns `Coal ×3` into `Fuel ×4` per 24-tick supply cycle (`fuel_refinery` in `BUILDING_RECIPES`); with Workforce on the output also scales with its staffing ratio, and like every other tier-2 recipe it is throttled by Power grid (`powerGrid`) and Water network (`waterNetwork`) ratios when those settings are on. With Physical resources on the fuel lands in the refinery's own storage; with it off it goes to the global stockpile, where a depot cannot draw on it.
- **Haul fuel to the depot** — Run a freight truck or train (or a ship, through a dock near both ends, with Physical resources on) from a station within `6` tiles of the refinery to a station within `6` tiles of the depot — Fuel is a supply-only cargo (`FUEL`); goods-class vehicles (models that carry Goods) can refit to it, and a station near a finished depot accepts it only while Fuel (`fuelSupply`) is on. Fuel reaches depot storage only through this freight bridge, so Physical resources (`physicalResources`) must also be on for a depot to fill.
- **Vehicles burn one unit a day and refuel in range** — Run a vehicle near a depot — Once a game day, every vehicle that is running burns `1` fuel (`FUEL_PER_TRIP`), and every vehicle within `12` tiles of a depot (Manhattan, `FUEL_RADIUS`) tops its `10`-unit tank (`VEHICLE_FUEL_TANK`) back up from the nearest depot that still holds fuel (ties by depot id). A new vehicle starts with a full tank.
- **An empty tank stops the vehicle** — Let a depot run dry — A running vehicle whose tank is `0` holds its position for the tick: it does not advance, carry cargo or earn revenue until a depot in range can refuel it. Ten days of running without passing within `12` tiles of a fuelled depot empty a tank.
- **Check fuel** — Open a **Fuel Depot** in the Building Inspector — its **Storage** row shows `Fuel stored / 300`, so you can see the tank drain (and refill it by freight) before the fleet stops. v1 has no per-vehicle fuel gauge: a vehicle simply stops moving when its tank is empty and no depot in range has fuel.

### Customs and trade

- **Enable customs** — Turn on Customs: exports settle at a customs house (`customs`; off by default; **Settings > Economy**; on in the **Republic** play style) — Recipe buildings then earn export revenue only through a customs house, and prices and hard currency are kept in `state.customs`. Off (default) = unchanged: exports earn the flat recipe value anywhere, and no customs state is created.
- **Build a customs house** — Place a **Customs House** (`3×2`, `$24,000`, `24` jobs, Industrial tab; needs road access) — A completed house makes every freight station within `8` tiles (Manhattan, `CUSTOMS_RADIUS`) a customs station. Freight stations count through their rail, truck, dock and airport tiles.
- **Reach a customs station from the factory** — Put a recipe building within `6` tiles of a customs station — A building exports through the nearest customs station that is within `6` tiles (`CUSTOMS_BRIDGE_RADIUS`) of it, ties broken by distance, then station id. The rule is the same freight reach the bridge uses for cargo.
- **Earn export revenue** — Produce an exported good with customs on — Revenue is the drifted export price × the units of the primary output. `60%` (`EXPORT_LOCAL_SHARE`) is paid into your company money as City commerce; `40%` (`EXPORT_HARD_SHARE`) goes into the hard-currency purse (`state.customs.hardCurrency`).
- **Blocked exports earn nothing** — Produce goods with no customs station in reach — The units stay in the building and are counted as blocked exports in the Trade window (`Blocked Exports (no customs)`). Nothing is paid for them.
- **Prices drift each month** — Read the export and import rows in the Trade window — Each good has an export price (`EXPORT_PRICE_TABLE`: finished goods and microchips carry a premium, bulk utilities a discount) and an import price (`IMPORT_PRICE_TABLE`), both over the good's unit value. Every month each good's price moves by a factor between `0.8` and `1.25` (`PRICE_DRIFT_MIN` and `PRICE_DRIFT_MAX`). The drift follows the game seed and the month, so the same seed gives the same prices.
- **Read the trade balance** — Open the Trade window — The monthly pass rolls up last month's local and hard export revenue, units exported and imported, and the import cost; the window shows this month, last month, the hard-currency purse and the blocked exports. The State budget reads the hard side from the same record.
- **Open the Trade window** — Press `Ctrl+K` and pick **Customs & Trade**, or click **Customs & trade…** in **Finances** (shown while Customs is on). With the setting off the window only says that customs is off.
- **Imports are not routed through customs yet** — The import formula exists: price × units × `CUSTOMS_IMPORT_MARKUP` (`1.25`), paid from hard currency first and then from company money, and refused when both together cannot pay. Nothing in the game calls it yet, so no import goes through a customs house. The construction **Buy imports** button (see Construction from materials) keeps its own import markup and does not touch the hard-currency purse.

### State budget

- **Enable the state budget** — Turn on State budget: wages, upkeep, trade and loans (`stateBudget`; off by default; **Settings > Economy**; on in the **Republic** play style) — Every month the state books a ledger of income and expense and moves the cash that the classic finances pass does not already move. Off (default) = unchanged: no state budget record, no extra money moved; only the classic Finances window applies.
- **Read the ledger** — Open the **State budget** window (`Ctrl+K` > **State Budget**, or **Finances > State budget…**) — Income: **Trade revenue** (export revenue earned this month), **Retail sales**, **City taxes** and an **Other** line that is `0` for now. Expense: **Wages**, **Service upkeep**, **Utility upkeep**, **Loan interest** and an **Other** line that is `0` for now. The window shows the net (income − expense) and the amount that actually moved this month, with the last 12 months as a strip.
- **Wages** — Staff your buildings — `12` per staffed worker per month (`WAGE_PER_WORKER_MONTH`). With Workforce (`workforce`) on, the staffed count is the workers the workforce model places; with it off, `75%` of the jobs in completed city buildings count as staffed (`WAGE_OCCUPANCY_DEFAULT`).
- **Retail sales** — Keep shops supplied with food and goods — `35%` (`RETAIL_MARGIN`) of the unit value of the food and consumer goods your shops sell to residents this month. It needs Citizen needs (`citizenNeeds`); with that setting off, retail is `0`.
- **Utility upkeep** — Completed power-grid and water-network buildings — `1%` a month (`SERVICE_UPKEEP_PERCENT`) of each completed building's build cost.
- **Loan interest** — Same formula as the loan interest in Finances (`loanInterestRate`), so the booked line matches the cash that leaves.
- **What moves money** — Only **State wages**, **Retail sales** and **Utility upkeep** move cash in the budget pass. Trade revenue, city taxes, service upkeep and loan interest are already paid by the classic monthly finances pass; the budget books them so the ledger is complete, but does not move them twice.
- **Borrow and repay locally** — **Borrow $10,000** and **Repay $10,000** in the window — These use the company loan, so the borrow is capped by the maximum loan, as in Finances.
- **Borrow and repay hard currency** — **Borrow $10,000 hard** and **Repay $10,000 hard** (needs Customs on) — Borrowing credits the customs hard-currency purse and adds the same amount to the state's hard debt. Repaying takes hard currency out of the purse, up to the debt.
- **Bankruptcy in local money** — Stay below `$0` while the loan is at its ceiling for `3` months in a row (`BANKRUPT_GRACE_MONTHS`) — The state takes an emergency loan above the cap that clears the deficit, is flagged **bankrupt**, and every town loses `10` happiness (`BANKRUPT_HAPPINESS_PENALTY`). The flag clears the first month your cash is back at or above `$0` with the loan back under its normal ceiling (repay the emergency part), and the penalty goes with it.
- **Hard-currency debt limit** — Hard debt above `50,000` (`HARD_CURRENCY_DEBT_LIMIT`) — The same `10` happiness penalty applies at once (there is no grace period), until the hard debt is repaid to `50,000` or less.
- **Warnings** — The window lists them in a fixed order: bankrupt, months at the ceiling with a negative balance, hard debt over the limit, the ceiling reached with an empty treasury, and a month that moves money out.
- **Tip** — In a new Republic game the shops start unsupplied, so the state pays wages with no retail income. In a test game this cost about `$1.9k` a month for roughly `160` workers until shops were supplied. Supply the shops (Citizen needs) early, or the treasury drains toward the bankruptcy rule above.

### City Analytics window

- **Track long-term city KPIs** — Open `Toolbar > Stats > Analytics` — Records a monthly snapshot every 240 ticks (up to 60 months). Shows summary KPIs (**Population**, **Active Cars**, **Monthly Profit**, **History Window**) and 5 trend sparklines with month-over-month deltas: **Treasury**, **City Happiness %**, **Transit Mode Share %**, **Traffic Flow %**, and **Freight Delivered**.
- **Fix transit bunching** — Click **Auto-Space Bunched Lines** (or per-line **Space** / **Follow** in the **Line Health & Headway Inspector**) — Automatically spaces vehicles on bunched transit lines or centers the camera on a line's lead vehicle.
- **Export telemetry** — Click **Export CSV** or **Export JSON** — Downloads the 60-month telemetry history (CSV) or full report with freight bridge and line headway data (JSON).

### Road traffic, congestion, and mode shift

- **Private-car traffic** — Enable Town private-car traffic (`townTraffic`) (needs setting `townTraffic`; on in the City sim play style) — Towns spawn private cars, vans, and supply trucks up to a global cap (`300` to `700`, scaling at 1 car per 20 inhabitants). Normal trips target same-town houses (70%), the nearest other town (20%), or city buildings/industries (10%); when 2+ city buildings exist, 25% of trip attempts can spawn a **Supply Truck** between matching supply-chain buildings.
- **Trip purposes** — View the breakdown in `Traffic Monitor > Traffic by Purpose` — Every vehicle carries a specific purpose: **Commuters (Work)**, **Shoppers (Retail)**, **Students & R&D** (adds `+0.25 RP` on arrival), **Supply Trucks (Cargo)** (physically delivers cargo into the Supply Chain stockpile on arrival), **Delivery Vans (Goods)**, and **Civic & Medical**.
- **Congestion, deterrence, and smart routing** — Manage lane counts, roundabouts, interchanges, and signals — Standard lanes hold 2 cars per direction (4 on 4-lane highways). Cars stuck for 120 ticks (4 days) abort their trip. When more than `2%` of a town's car-ticks are stopped, congestion deterrence suppresses or shifts up to `90%` of new car trips (at `8%` stopped share). Turning on Congestion-aware car routing (`congestionRouting`, off by default; also toggleable as **Smart routing** in the Construction Hub) makes cars dynamically route around live congestion, prefer highways/roundabouts, factor in signal delays, and obey junction turn restrictions. Road driving side (`roadSide`, new-game setting) switches right-hand (`Right`, default) or left-hand traffic.
- **Transit-to-traffic mode shift** — Serve towns with passenger transit while Transit-to-traffic mode shift (`transitModeShift`) is on (needs setting `transitModeShift`; on in the City sim play style) — Combines recent monthly passenger ridership (75% weight) and nearby passenger station coverage/ratings (25% weight) to shift up to `65%` of private car trips onto public transit.
- **Rush-hour and weather traffic** — Enable Rush-hour & weather traffic (`rushHourTraffic`) (needs setting `rushHourTraffic`; on in the City sim play style) — Reduces private-car road speeds during poor weather (`Rain` `×0.88`, `Snow` `×0.82`, `Fog` `×0.92`). The day/night clock also tracks rush-hour windows (`7:00–9:30 AM` and `5:00–7:30 PM`).
- **Open Traffic Monitor and Workers** — Click `Toolbar > Stats > Traffic` (`X`) or `Construction Hub > Traffic Monitor` — Displays live KPIs (active cars, trips/failed today & total, stuck aborts, suppressed trips, shifted to transit, average speed, average trip days, congested tiles), a 90-day history chart, **Show traffic heatmap** / **Show cars** toggles, clickable **Top congested roads**, per-town stats, and **Traffic by Purpose**. Clicking the **HUD Cars/Threads pill** (`Toolbar > Stats > Workers`) opens **Parallel City Workers** to adjust worker threads (`1–8`), view async traffic router cache stats, or run a parallel benchmark.

### Pollution, noise, and the Environment overlay

- **Noise and pollution simulation** — Enable Road noise & industrial pollution (`trafficEnvironment`) (needs setting `trafficEnvironment`; on in the City sim play style) — Computes per-tile noise (`0–100`) and pollution (`0–100`) and generates monthly town environment reports (`growthMultiplier` `0.65–1.10`).
  - **Sources**: Roads (lanes, highways, live/EMA car counts, and exhaust from jammed roads with jam `>= 0.25`), rail tracks, airports, industries, and emitting city buildings (mines, smelters, plants, shops, offices).
  - **Mitigation**: Plant trees (`Toolbar > Landscape > Plant trees`, `Y`) and forests (`-30%` noise, `-35%` pollution on the tile plus neighbor damping), parks (`-15%` noise, `-35%` pollution plus negative emission radii), water (`-22%` noise), urban greenhouses/universities/labs (negative pollution deltas), and techs (**Urban Planning**, **Automation & Robotics**, **Green Metropolis**).
- **Toggle the Noise & pollution overlay** — Click `Toolbar > Stats > Noise & pollution` (`~`) or `Construction Hub > Noise/Pollution` — Cycles the isometric heatmap across four states: **Both** (combined amber/red noise and olive/purple pollution), **Noise only** (amber to red), **Pollution only** (olive to purple), and **Off**.

### City sim settings reference

All settings live in `Toolbar > Settings` (`F2`); **City sim default** shows what the default City sim play style enables on new random worlds:

| Setting label | Setting key | Global default | City sim default | Summary |
| :--- | :--- | :--- | :--- | :--- |
| Town private-car traffic | `townTraffic` | Off | On | Spawns private cars, vans, and supply trucks |
| Transit-to-traffic mode shift | `transitModeShift` | Off | On | Shifts up to 65% of car trips to passenger transit |
| Road noise & industrial pollution | `trafficEnvironment` | Off | On | Tracks noise/pollution and monthly town env reports |
| Rush-hour & weather traffic | `rushHourTraffic` | Off | On | Slows cars during rain, snow, and fog |
| Dynamic city events | `cityEvents` | Off | On | Periodic city-wide demand/speed/output events |
| Dynamic city & industry contracts | `contracts` | Off | On | Offers timed delivery and traffic-relief contracts |
| Happiness drives town growth | `happinessGrowth` | Off | On | Scales town build speed by happiness (0–100%) |
| Service upkeep | `serviceUpkeep` | Off | On | Charges 1%/month of build price for civic buildings |
| City taxes | `cityTaxes` | Off | On | Monthly tax income from served towns & city buildings |
| City tax rate (%) | `cityTaxRate` | 6% | 6% | Tax rate (0–20%); 6% is neutral |
| R/C/I demand | `rciDemand` | Off | On | Gates R/C/I zone development on positive demand |
| Workforce: workers must reach jobs | `workforce` | Off | Off | City buildings produce only when workers can reach their jobs |
| Physical resources: goods stored at buildings, moved by vehicles | `physicalResources` | Off | Off | Each supply-chain building stores its own goods; only vehicles move them |
| Material construction: sites need delivered materials | `materialConstruction` | Off | Off | Staged city buildings progress only as far as delivered steel and building materials |
| Distribution offices: local trucking & warehouses | `distributionOffices` | Off | Off | Warehouses store goods; distribution offices truck them between nearby buildings |
| Citizen needs: residents consume food & goods | `citizenNeeds` | Off | Off | Shops must be stocked with food and consumer goods; unmet needs lower happiness (20% of the score) |
| Power grid: buildings need electricity | `powerGrid` | Off | Off | Coal power plants feed substations; unpowered or short buildings produce less |
| Population: residents age, learn, migrate | `populationDynamics` | Off | Off | Residents age, die, are born, learn a trade and migrate; skilled jobs need educated workers |
| Water network: pumps, pipes and sewage | `waterNetwork` | Off | Off | Pump ratings feed towers; buildings inside a tower radius without supply produce less |
| Public services: police, fire, health, education | `publicServices` | Off | Off | Stations, hospitals and schools cover buildings within capacity; uncovered fires halve output and crime lowers happiness |
| Fuel: vehicles burn fuel from depots | `fuelSupply` | Off | Off | Depots stock fuel refined from coal; running vehicles burn it and stop when a depot runs dry |
| Customs: exports settle at a customs house | `customs` | Off | Off | Exports earn only at a customs house (`customs_house`); export prices drift monthly and 40% of export revenue is paid in hard currency |
| State budget: wages, upkeep, trade and loans | `stateBudget` | Off | Off | Monthly ledger of wages, retail, utility upkeep, trade and loan interest, with local and hard loans; bankruptcy costs town happiness |
| Congestion-aware car routing | `congestionRouting` | Off | Off | Cars detour around congestion and obey turn rules |
| Tech tree building unlocks | `techTreeGating` | Off | Off | Gates 15 buildings/prefabs behind Tech Tree research |
| Staged construction crews | `stagedConstruction` | Off | Off | Deploys animated crews for roads/rail/bridges/tunnels |
| Found new towns | `townFounding` | Forbidden | Forbidden | Allows or forbids the Found town tool |
| Town council tolerance | `townCouncilTolerance` | Lenient | Lenient | Rating cutoff for authority refusals (0 / 200 / 400 / none) |
| Local authority distance (tiles) | `distLocalAuthority` | 20 | 20 | Manhattan radius for town authority & tax service |
| Exclusive transport rights | `exclusiveRights` | On | On | Enables Buy exclusive transport rights town action |
| Fund new buildings | `fundBuildings` | On | On | Enables Fund new buildings town action |
| Fund road reconstruction | `fundRoads` | On | On | Enables Fund local road reconstruction town action |
| Allow bribing the town council | `allowTownBribe` | On | On | Enables Bribe the town council town action |
| Allow giving money to towns | `localGiveMoney` | Off | Off | Enables risk-free Donate money to the town action |
| Town growth rate | `townGrowthRate` | Normal | Normal | Town growth speed (`None` to `Very fast`) |
| Town growth model | `townGrowthModel` | Singularity | Singularity | Monthly deliveries vs. OpenTTD 20-day active stations |
| Towns build roads | `allowTownRoads` | On | On | Lets growing towns extend their street grid |
| Towns build houses | `placeHouses` | On | On | Lets growing towns place new houses |
| Town roads turn (fix) | `townRoadTurns` | Off | Off | Allows growing town streets to bend |
| Building eras | `buildingEras` | Off | Off | Decade-based house styles & renewal (new game) |
| Large houses (2x1, 2x2) | `largeHouses` | Off | Off | Allows multi-tile town houses (new game) |
| OpenTTD climate growth rules | `climateGrowthOttd` | Off | Off | Funded/small snow & desert towns still grow |
| Town cargo generation | `townCargogenMode` | Original | Original | Original vs. OpenTTD Bitcount house output |
| Town cargo scale (%) | `townCargoScale` | 100% | 100% | Scales town house cargo in Bitcount mode |

---

## Screens, information and controls

### Windows reference

Windows in the registry that are not primarily covered by other sections are listed below with how to open them and what you can see or do inside.

| Window | How to open | What you can see and do |
| --- | --- | --- |
| **Tile info** | Click a plain tile with no tool active, or use **Toolbar > Query** (`9` or `Q`) on any non-city-building tile | View terrain, height, owner, track/road, and cargo details, with buttons to open any town, industry, station, or depot on that tile. |
| **Finances** | **Toolbar > Finances** (`F` or `F8`), click your **Company HQ** on the map, or **Command Palette** (`Ctrl+K`) | View bank balance, loan, own value, max loan, yearly interest, and monthly/quarterly/yearly ledgers; borrow/repay $10,000 or Max, toggle **Loan autopay**, rename your company, open **Company infrastructure**, set **City tax** (needs setting **City taxes** (`cityTaxes`); on in the City sim play style), and view annual revenue by vehicle type (needs setting **Finance history by vehicle type** (`financeByVehicleType`); off by default). |
| **Company infrastructure** | **Finances window > Infrastructure** or **Companies window > Infrastructure** | Read-only piece counts for your rail, road, signals, stations, airports, and sea pieces (`0`), plus monthly upkeep (needs setting **Infrastructure maintenance** (`infraMaintenance`); off by default). |
| **Towns** | **Toolbar > Lists > Towns** (`T`) | Search and sort all towns by name, population, or rating; click to open a town window or double-click to centre the camera. |
| **Stations** | **Toolbar > Lists > Stations** (`B` or `F7`) | Search, sort (name, waiting cargo, max rating), and filter your stations by facility (`All`, `Rail`, `Bus`, `Truck`, `Airport`), open **Depots**, or click a station to open and centre on it (or add it in add-order mode). |
| **Depots** | **Toolbar > Lists > Depots** or **Stations window > Depots** | Search and sort your rail, road, ship, and airport-hangar depots by name, type, vehicles inside, or nearest town; click a row to centre the view or click **Open**. |
| **Waypoints** | **Toolbar > Lists > Waypoints** | Search and sort your rail and road waypoints by name, type, or ID; click a row to centre the view, or click **Open** or **Rename**. |
| **Industries** | **Toolbar > Lists > Industries** (`I`) | Search and sort all industries by name, type, production, or % transported; click to open the industry window or double-click to centre the camera. |
| **Signs** | **Toolbar > Lists > Signs** (`/`) | Filter and sort (`A→Z` / `Z→A`) all map signs; click a sign to jump to it, or use **Move to center**, **Rename**, and **Delete**. |
| **Metro** | **Toolbar > Lists > Metro** (`U`) | View each metro line's colour, station count, train count, and waiting passengers, toggle **Show metro map** (`J`), or click a line to turn on the metro overlay and jump to its first station. |
| **Map** | **Toolbar > Lists > Map** (`P` or `F4`) | Resizable top-down world map with 7 modes (**Terrain**, **Industries**, **Routes**, **Vehicles**, **Towns**, **Owners**, **Vegetation**), legends, **Link graph** toggle, live viewport outline, and click/drag camera panning. |
| **Company graphs** | **Toolbar > Stats > Graphs** (`E` or `F10`) | Five tabs: **Company value**, **Income / expenses**, **Cargo delivered**, **Performance** (0–1000 score and rating title), and **League** (all companies and AI rivals ranked by value), plus a **Company window…** button. |
| **News** | **Toolbar > Stats > News** (`N`) or click the status bar ticker when no news is shown | Browse news newest-first, filter by category, **Clear** older items from view, open **Message settings**, or click any item with coordinates to jump there. |
| **City Issues** | **Toolbar > Issues** (`G`) | Run or **Re-scan** network and city diagnostics, filter by severity (`Errors`, `Warnings`, `Info`) or category, and click any located issue to centre on the tile and open the related vehicle, station, or town. |
| **Parallel City Workers** | **Toolbar > Stats > Workers**, **HUD Workers pill**, or **Command Palette** (`Ctrl+K`) | Inspect Web Worker vs single-thread mode, switch thread-pool size (`1`, `2`, `4`, `6`, `8`), monitor per-worker load, run **Run Parallel Benchmark**, and view **Async Traffic Router** cache stats. |
| **Extra viewport** | **Toolbar > Screenshot > Extra viewport** | Open up to 2 small live map windows with independent pan (drag) and zoom (wheel or **Zoom 1x**), plus **Copy to main view** and **Copy from main view** buttons. |
| **Help & reference** | **Toolbar > Help** (`H`) or **Title menu > How to play** | Expandable **Getting started** tutorial, **City sim** summary, **Controls** table (with **Keyboard shortcuts…** button), and general **Tips**. |
| **Getting started** | Opens automatically on a plain non-title first run until dismissed | Compact tour with **Show me** buttons for first steps, short **Controls** list, **Find anything…** (`Ctrl+K`), **Full help**, and **Don't show again**. |
| **Keyboard shortcuts** | **Title menu > Keyboard shortcuts**, **Toolbar > Settings > Keyboard shortcuts…**, **Help > Controls > Keyboard shortcuts…**, or `?` | Search all fixed and rebindable shortcuts, click a key to rebind (or **Swap** on conflict), and **Reset to defaults**. |

Other windows in the registry are covered primarily in their own sections:
- **Starting, saving, scenarios, goals and companies**: New game, Scenario editor (setup and editor), Save game, Load game (`L` / `F3`), Hall of fame, Goals (`O`), Objective result, Story book, Companies (`F9`), and Cheats (`Ctrl+Alt+C`).
- **Building tools**: Build trees (opens with **Plant trees** `Y`) and Fund industry (opens with **Fund industry**).
- **Vehicles, routes and cargo**: Buy vehicle, Depot, Vehicle, Vehicles (`V`), Orders, Autoreplace, Station, Waypoint, Industry, Cargo payment rates (**Toolbar > Stats > Payment rates**), and Subsidies (**Toolbar > Stats > Subsidies**).
- **City simulation**: Town, Traffic (`X`), Contracts (`'`), Supply & Tech, Analytics, Construction Manager (`` ` ``), Customs & Trade (see Customs and trade) and State Budget (see State budget).
- **Settings**: Settings (`F2`).
- **Additional non-registry sub-windows**: **Message settings** (opened from **News > Message settings**), **Log file** (opened from **Settings > Interface > View log** when file logging is enabled), **City Building Inspector** (click a placed city building with **Query** `9` or `Q`), and **Junction Inspector** (click a junction with **Toolbar > Road+ > Junction Inspector**).

### Live city HUD, Quick Start card, and status bar

The floating **Live city HUD** strip sits inside the viewport and updates live; the **Quick Start** card sits at the bottom right; the **Status bar** runs along the bottom edge.

- **Clock & Weather pill** — Click **HUD Clock & Weather pill** — Shows the 12-hour game clock (starting at `8:00 AM`) and current weather (`clear`, `cloudy`, `rain`, `snow`, or `fog`); clicking toggles the **Day/Night lighting** overlay on or off.
- **Happy pill** — Click **HUD Happy pill** — Shows overall city happiness (`%`) and rating (`Thriving`, `Content`, `Strained`, or `Unhappy`), with a tooltip breaking down health, education, recreation, environment, and traffic (plus tax/growth notes when active); clicking opens **Construction Hub > City & Civic** to place clinics, schools, and parks.
- **R/C/I Demand pill** — Click **HUD R/C/I Demand pill** — Shows `R ±X · C ±Y · I ±Z` residential, commercial, and industrial demand plus resident/job totals in the tooltip; clicking opens **Construction Hub > City & Civic** to paint zones (needs setting **R/C/I demand** (`rciDemand`); on in the City sim play style, and hidden until you have zones or city buildings).
- **Research pill** — Click **HUD Research pill** — Shows active technology progress `%`, or banked research points (`RP`) and daily rate (`+X/d`); clicking opens **Supply & Tech > Research** (hidden until at least one city building exists).
- **Supply pill** — Click **HUD Supply pill** — Shows active factory shortages (`Supply N shortage(s)`) or `Supply OK` with vehicles/steel totals; clicking opens **Supply & Tech** (hidden until at least one city building exists).
- **Workers pill** — Click **HUD Workers pill** — Shows active private cars and parallel worker thread count (`X cars · NT`); clicking opens **Parallel City Workers**.
- **Active City Event pill** — Click **HUD City Event pill** — Appears only while a dynamic city event is active (needs setting **Dynamic city events** (`cityEvents`); on in the City sim play style); displays the event icon and name, and clicking shows a toast with the event description and remaining days.
- **Quick Start checklist** — Click any step on **Quick Start card** — Guides you through 8 beginner tasks (`Lay road or rail`, `Build a station or stop`, `Build a depot`, `Buy a vehicle`, `Give your vehicle orders`, `Earn your first income`, `Make a town happy`, and manual bonus `Find anything with Ctrl+K`), auto-checking the first 7 from live game state; use `▾`/`▸` to collapse (starts collapsed on phone-sized screens) or `×` to dismiss.
- **Status bar readouts** — Read **Bottom Status bar** — Displays **Date** (per your **Date format** preference, or the separate calendar clock if **Timekeeping units** (`timekeepingUnits`) is set to Calendar clock and **Calendar ticks per day** (`calendarTicksPerDay`) is not `96`), **Money** (red when negative; `∞` when **Infinite money** (`infiniteMoney`) is on), **Loan**, and **Value** (company value; Loan and Value hide on narrow screens).
- **Status bar news ticker** — Click **Status bar > Latest news** — Displays and flashes the newest non-hidden news item (money amounts converted to your chosen currency); clicking reopens it as a toast and centres the camera on its location (or opens **News** if empty).
- **Tool hint & cost readout** — Activate any build tool and hover or drag on the map — A floating hint shows the tool's instructions and tool keys, while a live cost readout beneath it shows `Cost $X · Balance after $Y` (green if affordable, red if balance turns negative) or `Not possible: <reason>`.

### News, message settings, and toasts

News alerts and transient toast messages can be filtered by category and cycled at any time.

- **Configure news notifications** — **News window > Message settings** — Choose `Off`, `Summary`, or `Full` for each of the 12 categories (**Arrival of first vehicle**, **Accidents and disasters**, **Company information**, **Opening of industries**, **Closing of industries**, **Economy changes**, **Production changes**, **Vehicle advice and info**, **New vehicles**, **Acceptance changes**, **Subsidies**, **General information**), or click **Reset to Summary** (stored in this browser):
  - **Off**: No ticker flash, no sound, and no popup (still kept in the **News** window history).
  - **Summary** (default): Flashes the status bar ticker and plays a news chime.
  - **Full**: Flashes the ticker, plays a chime, and shows a 6-second toast popup.
- **Cycle last news message** — Press `\` — Shows the newest visible news item as a toast and centres the camera on its location; repeated presses step through older visible items and wrap back to the newest.
- **Toast notifications** — Automatic on actions, errors, goals, and Full news — Confirmations and info stack up to 4 above the status bar (auto-fading after ~2.2 s, or 6 s for news/goals), while build errors can appear directly next to your cursor.

### Minimap and minimap lenses

The minimap panel sits in the bottom-right corner above the status bar and supports five analytical lenses and clickable alert pins.

- **Pan with the minimap** — Click or drag on the **Minimap** — Centres and pans the main camera to that map coordinate; a white rectangle marks your current main viewport.
- **Collapse or expand the minimap** — Click **Map ▾ / Map ▴** on the minimap header — Toggles the minimap panel open or closed (remembered in this browser; defaults to expanded on wide screens and collapsed at width ≤ 700 px).
- **Switch minimap lenses** — Click `Map`, `Metro`, `Traffic`, `Zones`, or `Env` below the minimap, or search in **Command Palette** (`Ctrl+K`) — Overlays specialized data onto the minimap:
  - **Map**: Standard terrain, buildings, water, roads, avenues, rail, airport runways/aprons, active vehicles outside depots, plus pulsing amber shortage alert rings.
  - **Metro**: Highlights underground metro tunnel lines in each line's colour, plus all alert pins.
  - **Traffic**: Displays road congestion heat (yellow >25% load, amber >45%, red >65%), plus all alert pins.
  - **Zones**: Shows painted residential (green), commercial (cyan), and industrial (amber) zones, plus all alert pins.
  - **Env**: Highlights polluting factories/industrial tiles (purple) and high-noise arterial, highway, or busy roads (amber), plus all alert pins.
- **Jump to alert pins** — Click any pulsing ring on the **Minimap** — Centres the camera directly on up to 12 tracked factory shortages (amber) or top road traffic jams (>65% load, red; visible on non-default lenses) and shows a toast naming the alert.

### Map overlays, labels, and graphics toggles

Overlays draw diagnostic and network layers directly onto the main isometric map (and onto the minimap where noted).

- **Toggle Metro lines** — Press `J`, **Toolbar > Stats > Metro lines**, or **Metro window > Show metro map** — Draws schematic coloured metro tunnels, station rings (with names at zoom ≥ 0.75), and glowing metro trains on the map and minimap, while hiding regular station signs (defaults on when a map has metro lines).
- **Toggle Link graph** — Press `,`, **Toolbar > Stats > Link graph**, or **Map window > Link graph** — Draws capacity-scaled lines between connected stations coloured by usage (green 0% → yellow 50% → red 100%) on the map and minimap, and opens a **Link graph legend** above the minimap with per-cargo checkboxes (`Passengers`, `Mail`, and any active cargo). Uses cargo-distribution edges when **Cargo distribution (passengers/mail)** (`cargodist`) or **Freight distribution** (`freightDistribution`) is enabled, or live vehicle order pairs otherwise.
- **Toggle Bottleneck lens** — Press `;` or **Toolbar > Stats > Bottleneck lens** — Highlights overcrowded player stations (≥ 120 waiting cargo) or low-rating stations (< 35% rating) with amber/red diamonds, congested road tiles (jam ≥ 0.25) with orange/red diamonds, and lost, broken-down, or loss-making player vehicles with red/yellow rings.
- **Cycle Noise & pollution overlay** — Press `~` or **Toolbar > Stats > Noise & pollution** — Cycles through `both` (combined heatmap) → `noise` (amber-to-red road noise) → `pollution` (olive-to-purple industrial pollution) → `off`.
- **Toggle Smooth roads and rails** — Press `R` when no active tool uses `R` — Switches between smooth continuous road/rail ribbons and standard tile rendering (stored in this browser).
- **Toggle Graphics pack** — Press `K` or **Settings > Interface > OpenGFX sprites** — Switches between **OpenGFX sprites** (default) and **procedural** rendering (stored in this browser).
- **Toggle Town & Station names** — **Settings > Interface > Town names / Station names** — Shows or hides town name signs (which include population at zoom ≥ 1) and owner-coloured station name signs (hidden below zoom 0.75 and when the Metro overlay is active); map signs from the Sign tool are always shown. Clicking any sign opens its Town, Station, or Sign edit prompt.

### Transparency and invisibility toggles

Transparency controls let you see tracks, roads, and vehicles hidden behind tall objects; settings persist in this browser.

- **Toggle layer transparency** — Press `Ctrl+1` through `Ctrl+9` (or `Ctrl+Shift+1` through `Ctrl+Shift+9`, or toggle in **Settings > Interface**) — Fades that map layer to 40% opacity (except Trees and Text, which hide completely):
  - `Ctrl+1` — **Transparent buildings** (town houses).
  - `Ctrl+2` — **Hide trees** (forest tiles; always hidden when toggled on).
  - `Ctrl+3` — **Transparent industries**.
  - `Ctrl+4` — **Transparent stations**.
  - `Ctrl+5` — **Transparent bridges**.
  - `Ctrl+6` — **Transparent signals** (signal posts).
  - `Ctrl+7` — **Transparent structures** (map objects such as transmitters, lighthouses, and bought land).
  - `Ctrl+8` — **Transparent catenary** (electric rail and tram overhead wires).
  - `Ctrl+9` — **Hide map text** (floating income/cost popups on the map).
- **Hide layers completely (invisibility)** — Press `Ctrl+Shift+1` through `Ctrl+Shift+8` (needs setting **Ctrl+Shift+1..8 hides instead of fades** (`transparencyInvisibleHides`); off by default) — Hides the chosen layer completely instead of fading it to 40%.

### Camera controls, extra viewports, and screenshots

The isometric camera angle is fixed (no rotation); panning, zooming, secondary viewports, and PNG exports work without affecting simulation state.

- **Pan camera** — Right-click drag, middle-click drag, one-finger touch drag (when no tool is active; two-finger drag when a tool is active), or hold `W`/`A`/`S`/`D` or `Arrow keys` — Moves the viewport across the map and cancels active vehicle camera-follow. (Right-clicking once while a build tool is active cancels the tool instead of panning.)
- **Zoom camera** — Mouse wheel (at cursor), two-finger pinch on touchscreens, or `+` / `=` (zoom in) and `-` / `_` (zoom out) — Zooms between `0.5×` and `4×`.
- **Centre on cursor tile** — Press `C` (when not using Terraform, Zone Land, Rail, Road, or Tram tools) — Centres the camera on the tile currently under the pointer.
- **Inspect or follow from the map** — Click on the map with no tool active — Clicking a sign opens its Town, Station, or Sign edit prompt; clicking a vehicle opens its Vehicle window (where **Follow** tracks it with the camera); clicking a Company HQ opens **Finances**; clicking a station, depot, hangar, waypoint, or industry opens its window; clicking any other tile opens **Tile info**.
- **Open Extra viewport** — **Toolbar > Screenshot > Extra viewport** — Opens a secondary live map window (up to 2 open at once, throttled to every 3rd frame); drag to pan, scroll wheel to zoom, click **Zoom 1x** to reset zoom, or use **Copy to main view** / **Copy from main view** to sync cameras.
- **Take a screenshot** — **Toolbar > Screenshot** menu or `.` — Saves a PNG download of the map (UI windows are excluded):
  - **Screenshot (map view)** (`.`): Captures the current main map viewport (`singularity-YYYY-MM-DD.png`).
  - **Screenshot at default zoom**: Captures the current camera centre at `1×` zoom (`singularity-default-YYYY-MM-DD.png`).
  - **Screenshot zoomed in**: Captures the current camera centre at max `4×` zoom (`singularity-zoomedIn-YYYY-MM-DD.png`).
  - **Whole-map screenshot**: Renders the entire map offscreen strip-by-strip (up to `8192×8192` px) and downloads `singularity-map-YYYY-MM-DD.png`.

### Command Palette (`Ctrl+K`)

- **Open Command Palette** — Press `Ctrl+K` (`Cmd+K` on macOS) or click **Toolbar > `Ctrl+K`** — Opens a searchable quick-launcher showing up to 14 ranked matches (`↑`/`↓` to select, `Enter` or click to run, `Esc` or click backdrop to close).
- **What you can search and run**:
  - **Window**: Open **Analytics**, **Supply & Tech**, **Parallel Workers**, **Construction Hub**, **Traffic**, **Goals**, **Finances**, **Vehicles**, **Customs & Trade** or **State Budget** (the last two show an off message until their setting is on).
  - **Lens**: Switch the minimap lens to **Map**, **Metro**, **Traffic**, **Zones**, or **Env**.
  - **Building**: Pick any catalog city building and immediately activate the **City Building** placement tool with that building selected.
  - **Town / Station**: Jump the camera directly to any town or station (excluding waypoints) on the map.
  - **Actions**: Run **Auto-Space All Bunched Lines**, **Export Analytics CSV**, **Export Analytics JSON**, or **Inspect Active City Event**.
  - **Scenarios**: Launch any available scenario directly (`Launch Scenario: ...`).

### Diagnostics (City Issues) and Company graphs

- **Scan for network and city issues** — **Toolbar > Issues** (`G`) — The toolbar button badge displays your combined error + warning count (red if errors exist, amber for warnings only). Inside **City Issues**, filter by severity (`All`, `Errors`, `Warnings`, `Info`) or category (`network`, `traffic`, `vehicle`, `station`, `finance`, `town`, `invariant`), click **Re-scan** to force an immediate check, and click any located issue to highlight/centre on its tile and open the linked vehicle, station, or town. Diagnostics check invariants, track bit links, town road connectivity, road dead ends, vehicles, order acceptance, stations, traffic congestion, and company finances.
- **Inspect Company graphs and League** — **Toolbar > Stats > Graphs** (`E` or `F10`) — View historical line charts for **Company value**, **Income / expenses**, **Cargo delivered**, and **Performance** (0–1000 score and rating title), or switch to **League** to compare every company and AI rival by value, rating/fleet, and last-month profit.

### Accessibility, sound, units, and atmosphere display

- **Accessibility preferences** — **Settings > Interface** (stored in this browser) — Adjust **UI scale** (`75%`, `100%` default, `125%`, `150%`, `200%`; scales toolbar, status bar, flyouts, and windows without scaling the map), **High contrast** (opaque panels, white text/borders, stronger focus rings), and **Reduce motion** (disables UI transitions and vehicle smoke/sparks/wakes; also respects the OS reduced-motion setting). Keyboard users can navigate toolbar flyouts with `ArrowUp`/`ArrowDown`/`Home`/`End`/`Esc`, and compact screens (`≤ 640 px` wide or `≤ 500 px` tall) automatically group the toolbar into **Build** and **Windows** drawers.
- **Sound effects and ambient soundscape** — Press `M`, click **Toolbar > Sound**, or use **Settings > Interface > Sound effects** — Mutes or unmutes both synthesized sound effects and the procedural city/weather soundscape. Adjust **Sound effects volume** (`0%`–`100%`, default `100%`) in **Settings > Interface**, and drag the **Ambient Soundscape Volume** slider (`0%`–`100%`, default `75%`) directly on the toolbar. The soundscape dynamically blends weather audio, zoom-/traffic-/night-modulated city hum, and milestone chimes (`tech_unlock`, `supply_milestone`, `building_complete`, `goal_complete`).
- **Vehicle particles** — **Settings > Interface > Vehicle effects** and **Settings > Vehicles > Vehicle smoke** (`smokeAmount`: `None`, `Low`, `Normal`) — Toggle or scale steam, diesel, electric spark, exhaust, and ship-wake particles.
- **Units and format preferences** — **Settings > Interface** (display-only, stored in this browser) — Choose **Currency** (`$ (default)`, `British pound (£)`, `US dollar ($)`, `Euro (€)`, `Japanese yen (¥)`, `Russian rouble (₽)`), **Speed units** (`km/h` or `mph`), and **Date format** (`Day-Month-Year`, `Month-Day-Year`, or `Year-Month-Day`). Also configure **Autosave** (`Off`, `Every month`, `Every 3 months`, `Every 6 months`, `Every 12 months`; note game setting **Autosave interval** (`autosaveInterval`) offers real-time intervals `Off`, `1`, `5`, `10`, `15` minutes), **Pause on new game**, **Signal drag spacing** (`1`–`16` tiles, default `4`), and **File logging**.
- **Day/night and weather display** — Automatic 24-hour cycle (480 ticks per day starting at `8:00 AM`: `dawn` 05:00–07:30, `day` 07:30–17:30, `dusk` 17:30–20:00, `night` 20:00–05:00) and deterministic weather periods every 960 ticks (10 game days: `clear`, `cloudy`, `rain`, `fog`, plus `snow` in Arctic climate or Dec–Feb). Dawn/dusk add a warm amber tint; night adds an indigo tint, glowing building windows, and twin car headlight cones; click the **HUD Clock & Weather pill** to toggle the Day/Night lighting layer. When **Rush-hour & weather traffic** (`rushHourTraffic`) is on (on in the City sim play style), rush hours (`07:00–09:30`, `17:00–19:30`) raise car demand (`1.45×`; deep night `23:00–05:00` lowers it to `0.55×`) and rain (`0.88×`), snow (`0.82×`), and fog (`0.92×`) slow road vehicles.

### Window management

- **Move and focus windows** — Drag any window's title bar to reposition it (clamped inside the viewport and re-clamped on resize/orientation change); click a window to bring it to the front.
- **Shade / roll up (`▾` / `▴`)** — Click the shade button in a window's title bar — Collapses the window body down to its title bar and pauses background refreshes until unshaded.
- **Pin / keep open (`⚑`)** — Click the pin button in a window's title bar — Prevents `Esc` or `Delete` (Close all windows) from closing that window (closing it manually with `×` or starting/loading another game still closes it).
- **Close windows (`×`, `Esc`, `Delete`)** — Click `×` to close a window; press `Esc` to cancel an active tool first, or close the topmost unpinned window (or clear station selection if none are open); press `Delete` (outside text fields) to close all unpinned windows at once.

### Keyboard shortcuts

**How to rebind keys**: Open **Keyboard shortcuts** (`?`, **Settings > Interface > Keyboard shortcuts…**, or **Title menu > Keyboard shortcuts**). Use the search box to filter, click any rebindable action's key button, and press a new single key or `Ctrl`/`Alt`/`Shift` combination (`Esc` cancels). If the key is already assigned, click **Swap** to exchange bindings or **Cancel**. Custom bindings are stored in this browser and update toolbar tooltips immediately; click **Reset to defaults** to restore all keys. Single reserved camera/cancel keys (`Esc`, `W`, `A`, `S`, `D`, Arrow keys, `R`, `+`, `=`, `-`, `_`, `[`, `]`), fixed shortcuts (`Delete`, `C`, `F1`–`F4`, `F7`–`F10`), game combos (`Ctrl+1`..`9`, `Ctrl+Shift+1`..`9`, `Ctrl+Alt+C`), and browser-reserved combinations cannot be bound. Shortcuts never trigger while typing in a text field or dropdown.

| Group | Action | Default key | Rebindable |
| --- | --- | --- | --- |
| Game | Pause / resume | `Space` | Yes |
| Game | Pause / resume (fixed) | `F1` | No (fixed) |
| Windows | Vehicles | `V` | Yes |
| Windows | Finances | `F` | Yes |
| Windows | Towns | `T` | Yes |
| Windows | Stations | `B` | Yes |
| Windows | Map | `P` | Yes |
| Windows | Graphs | `E` | Yes |
| Windows | Industries | `I` | Yes |
| Windows | News | `N` | Yes |
| Windows | Traffic | `X` | Yes |
| Windows | Issues | `G` | Yes |
| Windows | Metro | `U` | Yes |
| Windows | Signs | `/` | Yes |
| Windows | Goals | `O` | Yes |
| Windows | Contracts | `'` | Yes |
| Windows | Construction Manager | `` ` `` | Yes |
| Windows | Load game | `L` | Yes |
| Windows | Help | `H` | Yes |
| Windows | Last news message (repeat: older) | `\` | Yes |
| Windows | Keyboard shortcuts | `?` | Yes |
| Windows | Close all windows | `Delete (not in a text field)` | No (fixed) |
| Windows | Game settings | `F2` | No (fixed) |
| Windows | Save game | `F3` | No (fixed) |
| Windows | Map | `F4` | No (fixed) |
| Windows | Station list | `F7` | No (fixed) |
| Windows | Finances | `F8` | No (fixed) |
| Windows | Company list | `F9` | No (fixed) |
| Windows | Graphs | `F10` | No (fixed) |
| View | Metro overlay on/off | `J` | Yes |
| View | Link graph overlay on/off | `,` | Yes |
| View | Bottleneck lens on/off | `;` | Yes |
| View | Noise & pollution overlay | `~` | Yes |
| View | Screenshot (map view as PNG) | `.` | Yes |
| View | Graphics: OpenGFX / procedural | `K` | Yes |
| View | Mute / unmute sound | `M` | Yes |
| View | Smooth roads and rails on/off | `R (when no tool uses R)` | No (fixed) |
| Build | Undo last road/prefab build | `!` | Yes |
| Build tools | Rail | `1` | Yes |
| Build tools | Road | `2` | Yes |
| Build tools | Station | `3` | Yes |
| Build tools | Bus Stop | `4` | Yes |
| Build tools | Truck Stop | `5` | Yes |
| Build tools | Rail Depot | `6` | Yes |
| Build tools | Road Depot | `7` | Yes |
| Build tools | Demolish | `8` | Yes |
| Build tools | Query | `9` | Yes |
| Build tools | Query (alternative key) | `Q` | Yes |
| Build tools | Airport | `0` | Yes |
| Build tools | Terraform | `Z` | Yes |
| Build tools | Plant trees | `Y` | Yes |
| Build tools | Rail track type: Rail / Electric / Monorail / Maglev | `; (Rail tool only; the hint shows the choice)` | No (fixed) |
| Build tools | Rotate station / depot | `R` | No (fixed) |
| Build tools | Station length | `[ and ]` | No (fixed) |
| Build tools | Station: cycle style | `S` | No (fixed) |
| Build tools | Signal: cycle type | `S` | No (fixed) |
| Build tools | Electrify: toggle | `X` | No (fixed) |
| Build tools | Terraform: cycle mode | `C` | No (fixed) |
| Build tools | Objects: cycle | `J` | No (fixed) |
| Build tools | Line drag: cycle shape | `C` | No (fixed) |
| Build tools | Line drag: tunnel / bridge (rail, road) | `U` | No (fixed) |
| Build tools | Line drag: highway class (road) | `H` | No (fixed) |
| Camera | Pan camera | `Right/middle drag, W A S D, arrow keys` | No (fixed) |
| Camera | Zoom in / out | `+ / -, mouse wheel` | No (fixed) |
| Camera | Cancel tool / close window | `Esc` | No (fixed) |
| Camera | Centre view on the tile under the cursor | `C (when no tool uses C)` | No (fixed) |

Additional global shortcuts not listed in the Keyboard shortcuts window:
- **Open Command Palette** — `Ctrl+K` (`Cmd+K` on macOS) — Fixed.
- **Fast-forward (4× while held)** — Hold `Tab` (when the map has focus, no dialog/control is focused, no tool is active, and the game is not paused) — Fixed.
- **Toggle transparency / invisibility layers** — `Ctrl+1`–`9` or `Ctrl+Shift+1`–`9` (`Ctrl+Shift+1`–`8` hides completely when **Ctrl+Shift+1..8 hides instead of fades** (`transparencyInvisibleHides`) is on) — Fixed.
- **Open Cheats window** — `Ctrl+Alt+C` — Fixed.

---

## Settings reference

All gameplay rules and browser interface options live in the **Settings** window, with starting presets also exposed in the **New Game** window.

### Where settings are changed and when they apply

- **Settings window** — Open via `Toolbar > Settings`, `Main Menu > Settings`, or fixed hotkey `F2`. Type in **Search settings** to filter by label, description, or category, expand or collapse any group, look for the dot marker next to any setting that differs from its default, or click **Reset to defaults** at the bottom to reset all game settings in the current save (and clear remembered new-game settings) while keeping browser-only interface preferences.
- **New Game window & presets** — Open via `Toolbar > New Game` or `Main Menu > New game`. On a **Random world**, **Play style** lets you pick **City sim (recommended)** (default: enables 10 city-simulation settings — `townTraffic`, `transitModeShift`, `trafficEnvironment`, `rushHourTraffic`, `cityEvents`, `contracts`, `happinessGrowth`, `serviceUpkeep`, `cityTaxes`, `rciDemand`), **Classic transport** (keeps all settings at their defaults for transport-only play), or **Republic (Workers & Resources style)** (the City sim preset plus `republicMode` and `stagedConstruction` on, `subsidies`, `exclusiveRights`, `fundBuildings`, `placeHouses`, `cityTaxes` and `rciDemand` off, `aiCompanies` `0`, and `townGrowthRate` `None`). Expanding **Scenario options** lets you adjust Inflation, Payment %, Breakdowns, Extra industries, Farm fields, Building eras, Town traffic (choosing `Off` clears `townTraffic`, `transitModeShift`, and `rushHourTraffic`), AI competitors, Large houses, and Town roads before starting. Scenarios configure their own rules and ignore Play style.
- **Mid-game vs. new game** — Game settings are saved inside each save file and most take effect immediately when toggled mid-game (or on the next purchase, placement, or monthly tick). Twelve settings are flagged `(new games)` in the Settings window (`largerTowns`, `townMinDistance`, `townLayout`, `initialCitySize`, `spawnPrimaryIndustryOnly`, `roadSide`, `aiCompanies`, `farmFields`, `extraIndustries`, `rawIndustryConstruction`, `buildingEras`, `largeHouses`): changing them in Settings updates the current game (where supported) and remembers your choice in the browser for future random-world new games (not the Moscow scenario or Scenario Editor). Specifically:
  - **New maps only (no effect mid-game)**: `largerTowns`, `townMinDistance`, `townLayout`, `initialCitySize`, and `snowRespread` are read only during initial world generation.
  - **Locked after road vehicles exist**: `roadSide` can be changed mid-game only before any road vehicle exists on the map; once one is present, the control is disabled.
  - **Applies to future builds, spawns, or months**: `spawnPrimaryIndustryOnly`, `farmFields`, `extraIndustries`, `rawIndustryConstruction`, `buildingEras`, `largeHouses`, and `aiCompanies` keep existing towns, industries, and rivals intact while applying to new placements, growths, or monthly AI turns.
- **Browser-only interface preferences** — All items in the **Interface preferences** table below (plus currency, speed units, date format, UI scale, accessibility toggles, monthly autosave, signal drag spacing, and file logging) are stored in your browser, not in save files, and apply immediately (except `Pause on new game`). Two saved game settings (`transparencyInvisibleHides` and `autosaveInterval`) appear in the `Interface` section of Settings.

> Note: In the tables below, `—` in **City sim preset** means the City sim play style keeps the default value. There is no Republic preset column: the **Republic** play style starts from the City sim preset and changes `republicMode`, `stagedConstruction`, `subsidies`, `exclusiveRights`, `fundBuildings`, `aiCompanies`, `townGrowthRate`, `placeHouses`, `cityTaxes`, `rciDemand`, `customs` and `stateBudget` as listed above.

### Interface settings

Saved game settings shown in the **Interface** section of Settings (stored in the save file; see [Interface preferences](#interface-preferences) below for browser-only display and sound preferences).

| Label | key | default | City sim preset | what it does |
| --- | --- | --- | --- | --- |
| Ctrl+Shift+1..8 hides instead of fades | `transparencyInvisibleHides` | Off | — | Makes `Ctrl+Shift+1`..`8` hide each transparency class instead of fading it (display-only; `Ctrl+1`..`8` still fade). |
| Autosave interval | `autosaveInterval` | Off | — | Periodically saves the game to the autosave slot in real time (`Off`, `Every 1 minute`, `Every 5 minutes`, `Every 10 minutes`, or `Every 15 minutes`). |

### Construction settings

How the terrain affects building and vehicles.

| Label | key | default | City sim preset | what it does |
| --- | --- | --- | --- | --- |
| Congestion-aware car routing | `congestionRouting` | Off | — | Private cars dynamically route around live tile congestion while respecting highway speeds, traffic lights, and junction turn rules. |
| Tech tree building unlocks | `techTreeGating` | Off | — | Requires unlocking technologies in the Tech Tree before placing advanced smelters, car plants, universities, and skyscrapers. |
| Staged construction crews | `stagedConstruction` | Off | — | Construction Manager jobs deploy animated crews over time before completing roads, bridges, flyovers, rail, and tunnels (Off = instant build). |
| Level crossing barriers | `levelCrossings` | Off | — | Bars road/rail level crossings when a train is on or approaching them, stopping road vehicles and cars while trains pass. |
| Max bridge length (tiles) | `maxBridgeLength` | 64 | — | Sets the maximum player bridge length in tiles including both bridgeheads (applies to new bridges; options: 12, 16, 20, 24, 32, 40, 48, 64). |
| Aqueduct length: full span | `aqueductFullSpanLimit` | Off | — | Measures aqueducts by full head-to-head span like bridges and tunnels instead of the legacy 2-tile-more-lenient check. |
| Distant station join | `distantJoinStations` | On | — | Lets `Ctrl+click` on a new station site join an existing player station that is not adjacent to it. |
| Max tunnel length (tiles) | `maxTunnelLength` | 64 | — | Sets the maximum player rail tunnel length in tiles including both portals (applies to new tunnels; options: 16, 24, 32, 48, 64). |
| Modified catchment | `modifiedCatchment` | On | — | Uses per-station-type catchment radii (rail 4, bus/truck 3, airports by size) instead of a flat 4-tile radius everywhere; applies live. |
| Station spread (tiles) | `stationSpread` | 12 | — | Sets the maximum bounding-box side in tiles for a single player station when building or joining (options: 4, 8, 12, 16, 24, 32, 64). |
| Gradients | `gradients` | Off | — | Makes uphill slopes slow trains and road vehicles (especially heavy loads) and downhill slopes give a small speed bonus. |
| Train slope steepness (%) | `trainSlopeSteepness` | 3% (0–10) | — | Sets the slope grade percentage (0–10%) applied to trains (`0` = trains ignore slopes; only matters when `gradients` is on; off by default). |
| Road vehicle slope steepness (%) | `roadSlopeSteepness` | 7% (0–10) | — | Sets the slope grade percentage (0–10%) applied to road vehicles (`0` = road vehicles ignore slopes; only matters when `gradients` is on; off by default). |
| Road stops on town roads | `roadStopOnTownRoad` | On | — | Allows building drive-through bus and truck stops on town-owned road tiles. |
| Road stops on competitor roads | `roadStopOnCompetitorRoad` | On | — | Allows building drive-through bus and truck stops on roads owned by rival companies. |
| Terminal road stops | `terminalRoadStops` | Off | — | Enables Bus Terminal and Truck Terminal tools under Toolbar > Road+ for single-ended stops at road ends or beside roads. |
| Signal side | `trainSignalSide` | Right of track | — | Chooses which side of the track signal posts are drawn on (`Right of track`, `Left of track`, or `Road driving side`; visual only). |
| Build on slopes | `buildOnSlopes` | On | — | Allows building rail tracks and roads on sloped tiles instead of requiring flat ground. |
| Terrain height limit | `mapHeightLimit` | 7 | — | Sets the highest terrain height level (3–7) that terraforming can raise land to; existing higher land stays and can still be lowered. |
| Autoslope | `autoslope` | On | — | Allows raising or lowering terrain beneath existing rail and road if the track stays on a valid slope (stations, depots, tunnels, and bridges still block it). |
| Realistic pathfinder costs | `pathCosts` | Off | — | Makes trains prefer flat routes, avoid unnecessary curves, bypass intermediate stations, and steer around red signals or occupied tracks. |

### Vehicles settings

Breakdowns and service schedules for new vehicles.

| Label | key | default | City sim preset | what it does |
| --- | --- | --- | --- | --- |
| Extend vehicle life | `extendVehicleLife` | 0 years | — | Extends the maximum operational lifetime of all vehicle models by 0, +5, +10, +15, +20, or +30 years. |
| Vehicle collisions | `vehicleCollisions` | Off | — | Causes head-on or crossing trains on the same tile to crash, and trains entering barred crossings to destroy road vehicles on them. |
| Train crash lowers station rating | `trainCrashStationRating` | Off | — | Reduces cargo ratings by 160 points at the crashed train's company stations within 30 tiles (needs `vehicleCollisions`; off by default). |
| Random train crash deaths | `trainCrashRandomVictims` | Off | — | Causes a crashed train to lose a random number of passengers (0 up to all) instead of everyone on board (needs `vehicleCollisions`; off by default). |
| Level-crossing crash news counts victims | `trainCrashRoadNewsCount` | Off | — | Includes the victim count (driver plus passengers) in level-crossing crash news messages (needs `vehicleCollisions`; off by default). |
| Tram curve speed cap | `tramCurveCap` | Off | — | Caps tram speeds on curves to 61 km/h on square corners and 88 km/h on tight 45-degree corners instead of road curve fractions. |
| Trams queue behind road vehicles | `tramQueue` | Off | — | Makes trams queue behind loading or blocked trams/buses in the same lane (and buses behind trams) and obey stop-bay occupancy. |
| Road vehicles drive through after 20 days | `roadvehDriveThrough` | Off | — | Lets a road vehicle or tram blocked by a moving vehicle for 20 days (1,480 ticks) drive through it instead of turning around after 3 days. |
| Road vehicle overtaking | `roadOvertaking` | Off | — | Lets faster road vehicles overtake slower ones on straight plain roads when the opposite lane is free (excludes trams, junctions, and stations). |
| Refit loaded vehicles | `partialRefit` | Off | — | Allows refitting a loaded vehicle in a depot or via depot orders (keeps same cargo truncated to new capacity; drops different cargo unpaid). |
| Refit depot orders always visit | `depotRefitAlwaysVisits` | Off | — | Forces a go-to-depot order with a refit to always visit the depot even if marked "service if needed" and service is not due. |
| Per-model refit cost | `modelRefitCost` | Off | — | Uses each model's own refit cost (permille of price, or free if unset) and skips charging for locomotives instead of a flat 10%. |
| Refit at station orders | `stationAutoRefit` | Off | — | Allows single-cargo multi-cargo-capable vehicles on auto-refit station orders to refit after unloading to the cargo with the most waiting for the next stop. |
| Road vehicles queue for a bay | `roadvehQueue` | On | — | Makes road vehicles wait for a free bay at a road stop instead of skipping the stop and driving past. |
| Electric engines without catenary | `disableElrails` | Off | — | Lets electric locomotives be bought without electrified track and run on non-electrified track without catenary. |
| Vehicle smoke | `smokeAmount` | Normal | — | Controls how much smoke and exhaust vehicles emit (`None`, `Low`, or `Normal`; display only). |
| Max wagons per train | `maxTrainWagons` | 12 | — | Caps the number of wagons a player train can have when buying or adding wagons (options: 4, 8, 12, 16, 20, 24, 32). |
| Multiple engines per train | `multiEngineConsists` | Off | — | Allows up to 4 locomotives in a train's lead block, summing power and weight and capping speed at the slowest engine. |
| Multihead engine pairs | `multiheadPairs` | Off | — | Offers a twin-engine locomotive pair bought, run, and sold as one unsplittable unit. |
| Engine position in multi-engine trains | `multiheadInterleave` | Off | — | Allows inserting an extra engine at a chosen slot within the engine block instead of appending it at the end (needs `multiEngineConsists`; off by default). |
| Max train length (tiles) | `maxTrainLength` | 7 tiles | — | Caps the maximum tile length of a player train when buying or adding wagons (options: 1, 2, 3, 4, 5, 7, 10, 16, 32, 64 tiles). |
| Keep train length when replacing | `renewKeepLength` | Off | — | Sells excess wagons nearest the engine after autoreplace so the train does not exceed its previous length or max limits (can be overridden per group). |
| New groups copy keep-length setting | `groupCopyKeepLength` | Off | — | Copies the current `renewKeepLength` setting into newly created vehicle groups as a fixed per-group value instead of following company changes live. |
| Per-group autorenew | `groupAutorenew` | Off | — | Lets each vehicle group set its own autorenew on/off override independent of the company-wide `autorenew` setting. |
| Road driving side | `roadSide` | Right | — | Sets whether road vehicles and traffic drive on the `Right` or `Left` side; flagged `(new games)` and locked in Settings once any road vehicle exists. |
| Platform length limits trains | `platformLength` | Off | — | Restricts trains longer than their station platform to loading and unloading only the wagons standing inside the platform. |
| Train acceleration | `trainAcceleration` | Original | — | Chooses `Original` or `Realistic` train acceleration (corner speed limits plus tractive effort, air drag, rolling friction, and slope forces). |
| Road vehicle acceleration | `roadAcceleration` | Original | — | Chooses `Original` or `Realistic` road/tram acceleration (loaded-weight physics with 75% cardinal and 50% reverse speed caps). |
| Wagon speed limits | `wagonSpeedLimits` | Off | — | Caps train speed at the slowest wagon's nonzero speed limit (note: current wagon models have no nonzero speed limit, so On currently has no effect). |
| Breakdowns | `breakdowns` | Normal | — | Sets how often vehicles break down and stall (`None`, `Reduced`, or `Normal`). |
| Disasters | `disasters` | Off | — | Enables periodic disasters: zeppelins crashing on airport runways (blocking landings) and UFOs destroying road vehicles. |
| Plane crashes | `planeCrashes` | Off | — | Sets whether planes can crash when landing at airports, killing passengers, clearing waiting cargo, and lowering town rating (`Off`, `Reduced`, or `Normal`). |
| Plane speed factor | `planeSpeedFactor` | 1 (full speed) | — | Divides aircraft speed by 1, 2, 3, or 4 (`1 (full speed)` = fastest). |
| Max trains per company | `maxTrains` | 500 (0–5000) | — | Sets the maximum number of trains each company (player and AI rivals) can own (0–5000). |
| Max road vehicles per company | `maxRoadVeh` | 500 (0–5000) | — | Sets the maximum number of road vehicles each company (player and AI rivals) can own (0–5000). |
| Max aircraft per company | `maxAircraft` | 500 (0–5000) | — | Sets the maximum number of aircraft each company (player and AI rivals) can own (0–5000). |
| Max ships per company | `maxShips` | 500 (0–5000) | — | Sets the maximum number of ships each company (player and AI rivals) can own (0–5000). |
| Service interval (days) | `serviceIntervalDays` | 0 (0–730) | — | Sets the default depot service interval in days (0–730; `0` = off) assigned to newly bought vehicles. |
| No servicing without breakdowns | `noServicingIfNoBreakdowns` | On | — | Skips mandatory depot servicing for vehicles when `breakdowns` is set to `None`. |
| Ships break down less | `shipBreakdownReduced` | Off | — | Reduces breakdown frequency for ships by boosting their reliability roll by 0.4. |
| Ships pay turn cost (OpenTTD) | `shipTurnCost` | Off | — | Adds a 6-tile pathfinding penalty per 90-degree turn so ships prefer straighter 4-way routes. |
| Ships move diagonally (8-way) | `shipDiagonal` | Off | — | Allows ships to move and route diagonally (8-way, ~1.4-tile cost) across open water instead of 4-way cardinal steps. |
| Broken-down vehicles stop (OpenTTD) | `breakdownStop` | Off | — | Makes broken-down trains, road vehicles, and ships stop completely until repaired instead of crawling at a quarter speed (aircraft unaffected). |
| Old vehicles wear out faster (OpenTTD) | `ageDecayOttd` | Off | — | Doubles reliability decay each year past a vehicle's max age (up to 32x) instead of a single step. |
| Service on every depot visit (OpenTTD) | `serviceOnDepotVisit` | Off | — | Restores vehicle reliability on every depot visit, even when no service interval is set. |
| Improved loading (arrival order) | `improvedLoad` | Off | — | Serves the earliest-arrived loading vehicle first when multiple vehicles load the same cargo at a station. |
| Long trains load slower | `stationLengthLoadingPenalty` | Off | — | Applies a loading/unloading time penalty when a train is longer than its station platform (about 4x for a 1-tile overhang). |
| Gradual loading | `gradualLoading` | Off | — | Loads and unloads vehicles in timed slices (5 units per wagon/bus, 10 per ship, 20 per aircraft, quarter for air mail) paying per delivered slice. |
| Helicopters service at helipads | `serviceAtHelipad` | Off | — | Services helicopters whenever they land on a helipad, without requiring a depot visit. |
| Default freight wagons | `freightTrainWagons` | 0 (0–12) | — | Sets the default number of wagons (0–12; `0` = automatic 4) pre-filled when buying a freight train. |
| Timetable separation | `timetableSeparation` | Off | — | Spaces departures evenly for vehicles sharing a complete timetable so vehicles on the same line keep even intervals. |
| Timetable lateness | `timetableLateness` | Off | — | Tracks cumulative early/late timetable offsets so early vehicles hold longer and late vehicles shorten waits. |
| Timetable estimates | `timetableEstimates` | Off | — | Records measured travel and wait days as `~` display estimates on orders without set times; `Ctrl+click` Autofill keeps longer existing waits. |
| Conditional order waits | `timetableLatenessConditional` | On | — | Lets conditional orders hold for a timetabled, lateness-adjusted wait before testing their condition (needs `timetableLateness`; off by default). |
| Timetable sub-day display | `timetableSubDay` | Off | — | Displays timetable totals in days and hours (e.g. `3d 04h`) while keeping stored values in whole days. |
| Vehicles never expire | `neverExpireVehicles` | Off | — | Prevents vehicle models from becoming obsolete so all introduced models remain available to buy and autoreplace. |

### Economy settings

Money: inflation, cargo payments and subsidies.

| Label | key | default | City sim preset | what it does |
| --- | --- | --- | --- | --- |
| Republic mode (state economy) | `republicMode` | Off | — | Hides the **Zone Land** and **Found town** tools and the **Subsidies** window, the Town window's Local authority row and Authority actions, and the HUD R/C/I pill. Off (default) = unchanged; turned on by the **Republic** play style. |
| Workforce: workers must reach jobs | `workforce` | Off | — | City buildings produce only as far as they are staffed by workers from completed city buildings with residents and from towns, who can reach the workplace on foot (10 tiles) or through two of your stations linked by a vehicle. Off (default) = unchanged; turned on by the **Republic** play style. |
| Physical resources: goods stored at buildings, moved by vehicles | `physicalResources` | Off | — | Workers & Resources style: every supply-chain building keeps its own storage (100 units per resource), takes recipe inputs from it and keeps outputs there until a rail/truck station within 6 tiles loads them for your freight trains and trucks; delivered cargo credits the consuming building's storage, the Supply Chain window shows the total of all building storages, and staged construction draws steel and building materials from building storages in building-id order. Off (default) = unchanged; turned on by the **Republic** play style. |
| Material construction: sites need delivered materials | `materialConstruction` | Off | — | Workers & Resources style: every paid city building placed with staged crews gets a construction site that must receive Steel and Building Materials before progress can pass the delivered fraction (deliver them to a nearby station, or leave them in the global stockpile with physical resources off; imports can be bought in the Building Inspector). Off (default) = unchanged; turned on by the **Republic** play style. |
| Distribution offices: local trucking & warehouses | `distributionOffices` | Off | — | Adds the Warehouse (400 units of every supply resource) and the Distribution Office, which moves up to 40 units per supply cycle between completed buildings within 12 tiles without player routes. Needs Physical resources (`physicalResources`) too; with Workforce on, an office's capacity scales with its staffing ratio. Off (default) = unchanged; turned on by the **Republic** play style. |
| Citizen needs: residents consume food & goods | `citizenNeeds` | Off | — | Workers & Resources style: every month each completed residential city building and town buys Packaged Food and Consumer Goods from completed commercial buildings within 12 tiles (100 units of each per shop); shops must be refilled by freight hauled to a nearby station or by a Distribution Office, and with Physical resources off they sell from the global stockpile instead. Unmet needs take 20% of town happiness (the other five weights shrink by ×0.8). Off (default) = unchanged; turned on by the **Republic** play style. |
| Power grid: buildings need electricity | `powerGrid` | Off | — | Workers & Resources style: a Coal Power Plant burning 2 coal per supply cycle supplies 400 units, substations link to it within 16 tiles and cover consumers within 8 tiles, and every completed processing building demands 1 unit per job (mines and civic/commercial buildings are not wired in v1); a shortfall browns out output and a factory with no network reports `no power`. Off (default) = unchanged; turned on by the **Republic** play style. |
| Population: residents age, learn, migrate | `populationDynamics` | Off | — | Workers & Resources style: every completed residential building and town gets `20/60/20` children/workers/retired cohorts that age, die and have children; education raises the skilled share, which tier-2/3 jobs need (`30%`/`50%`), and unhappy or jobless residents leave while happy towns with jobs and free housing attract newcomers. Off (default) = unchanged; turned on by the **Republic** play style. |
| Water network: pumps, pipes and sewage | `waterNetwork` | Off | — | Workers & Resources style: a running water pump rates `600` units for its network, towers link to it within `16` tiles and serve consumers within `8` tiles, and every completed building with jobs demands `1` unit per job; a shortfall scales output and a building outside every tower radius reports `no water`. A sewage plant rates `600` of cleaning capacity and consumes sewage. Off (default) = unchanged; turned on by the **Republic** play style. |
| Public services: police, fire, health, education | `publicServices` | Off | — | Workers & Resources style: completed police stations, fire stations, hospitals and schools cover buildings up to `120`/`120`/`100`/`150` residents-plus-jobs points within `10` tiles, scaled by staffing with Workforce on; a building under `50%` fire cover can catch fire (`2%` a month at zero cover), which costs `3%` of its build cost and halves its output until a fire station covers it again (repair costs another `3%`), and uncovered crime takes up to `6` happiness points. Coverage is `12%` of town happiness with the other weights `×0.88`. Off (default) = unchanged; turned on by the **Republic** play style. |
| Customs: exports settle at a customs house | `customs` | Off | — | Workers & Resources style: exports earn only at a Customs House that covers a freight station within `6` tiles of the factory; prices drift monthly and 40% of export revenue goes to a hard-currency purse. Off (default) = exports earn the flat recipe value. |
| State budget: wages, upkeep, trade and loans | `stateBudget` | Off | — | Workers & Resources style: a monthly ledger of wages, retail, utility upkeep, trade and loan interest in both currencies; bankruptcy costs `10` happiness in every town. Off (default) = the classic Finances window only. |
| Fuel: vehicles burn fuel from depots | `fuelSupply` | Off | — | Workers & Resources style: a Fuel Refinery turns `3` coal into `4` fuel per supply cycle, freight delivers Fuel (`FUEL`) into a depot's `300`-unit storage, and running vehicles burn `1` a day from a `10`-unit tank, refuelling within `12` tiles of a depot; an empty tank stops the vehicle. Inert until a completed depot exists. Off (default) = unchanged; turned on by the **Republic** play style. |
| Cargo aging rate (%) | `cargoAgingRate` | 100% (0–250) | — | Scales how fast carried cargo ages in percent (0–250%; `200` = cargo pays as if transit took twice as long). |
| Industry abandonment | `industryAbandonment` | Off | — | Allows processing (secondary) industries that produce nothing for 5 years to close down (about 1 in 180 chance per month). |
| Protect last industry | `protectLastIndustry` | Off | — | Prevents the last remaining industry of each type on the map from closing down. |
| Exclusive transport rights | `exclusiveRights` | On | — | Offers the "Buy exclusive transport rights" town authority action. |
| Fund new buildings | `fundBuildings` | On | — | Offers the "Fund new buildings" town authority action to accelerate town growth. |
| Fund road reconstruction | `fundRoads` | On | — | Offers the "Fund local road reconstruction" town authority action. |
| Found new towns | `townFounding` | Forbidden | — | Controls whether players can use the Found Town tool (`Allowed` or `Forbidden`). |
| Cities: every Nth town | `largerTowns` | None | — | Makes every Nth generated town start as a larger city (`None`, `Every 2nd`, `3rd`, `4th`, `5th`, or `8th`); flagged `(new games)` and read only at map generation. |
| Minimum distance between towns | `townMinDistance` | Automatic | — | Sets the minimum Manhattan spacing in tiles between generated towns (`Automatic`, 10, 20, 30, 40, or 60); flagged `(new games)` and read only at map generation. |
| Road layout for new towns | `townLayout` | Mixed | — | Sets the road grid layout used by newly generated towns (`Mixed`, `Original`, `Better roads`, `2x2 grid`, `3x3 grid`, `Random`); flagged `(new games)` and read only at map generation. |
| City size multiplier | `initialCitySize` | 2x | — | Scales the starting size of generated cities (`1x`–`4x`; only matters when `largerTowns` is enabled); flagged `(new games)` and read only at map generation. |
| Primary industries only | `spawnPrimaryIndustryOnly` | Off | — | Restricts newly generated and spawned industries to raw producers only (existing processing industries stay); flagged `(new games)`. |
| Allow giving money to towns | `localGiveMoney` | Off | — | Enables the town authority action to donate cash to a town for a guaranteed rating gain. |
| Feeder payment share (%) | `feederPaymentShare` | 75 | — | Sets the percentage (0, 25, 50, 75, or 100) of a transfer leg's income credited to the feeder vehicle on transfer. |
| Infrastructure maintenance | `infraMaintenance` | Off | — | Charges a monthly maintenance fee (shown in Finances) based on your track, road, signal, station, and airport piece counts. |
| Bankrupt only when loan cannot cover debt | `bankruptcyNegativeLoanRule` | Off | — | Triggers bankruptcy only when `money - loan < -maxLoan` instead of on any negative cash balance. |
| Keep playing after bankruptcy | `bankruptcySinglePlayerContinue` | Off | — | Prevents bankruptcy from ending your single-player game, showing a warning and letting you keep playing. |
| Dynamic city & industry contracts | `contracts` | Off | On | Enables timed city and industry delivery and traffic-relief contracts with cash rewards and breach penalties. |
| Interest on negative cash | `negativeCashInterest` | Off | — | Charges monthly loan-rate interest on negative bank balances in addition to loan interest. |
| Town cargo scale (%) | `townCargoScale` | 100% (0–500) | — | Scales passenger and mail output from town houses (0–500%; only applies when `townCargogenMode` is `bitcount`, off by default). |
| Town cargo generation | `townCargogenMode` | Original (Singularity) | — | Chooses `Original` per-house-visit cargo generation or smoother `Bitcount` generation calibrated to the same monthly totals. |
| Industry cargo backlog | `industryCargoBacklog` | Off | — | Keeps undelivered industry output (up to 65,535 units per cargo) and offers it monthly to stations in range. |
| Industry cargo scale (%) | `industryCargoScale` | 100% (0–500) | — | Scales daily cargo production at all industries in percent (0–500%). |
| Stations select goods | `selectGoods` | On | — | Delivers town and industry cargo only to stations where a vehicle has attempted to load that cargo (Off = any station in range receives it). |
| Cargo aging in vehicles | `cargoAgeInVehicle` | Off | — | Ages cargo in discrete 2.5-day periods while carried instead of continuous days. |
| Inflation | `inflation` | On | — | Increases construction costs, running costs, and cargo payments gradually every month. |
| Timekeeping units | `timekeepingUnits` | Economy days | — | Chooses `Economy days` or a separate `Calendar clock` that drives the toolbar year display without affecting vehicle speeds or payments. |
| Calendar ticks per day | `calendarTicksPerDay` | 96 (24–384) | — | Sets logic ticks per calendar day (24–384; `96` = normal economy day) when `timekeepingUnits` is `calendar` (`economy` by default). |
| Cargo distribution (passengers/mail) | `cargodist` | Off | — | Assigns destinations to passengers and mail via your route link graph (`Off`, `Asymmetric`, or `Symmetric`). |
| Freight distribution | `freightDistribution` | Manual | — | Assigns destinations to freight via your route link graph (`Manual`, `Asymmetric`, or `Symmetric`; Symmetric requires `cargodistDemandParity`, on by default). |
| Capacity-limited routing | `cargodistMcf` | Off | — | Routes cargodist cargo onto shortest links up to monthly capacity before overflowing to longer paths (needs a cargo distribution setting; off by default). |
| OpenTTD-style capacity routing | `cargodistCapacityRouting` | Off | — | Uses batched multi-commodity-flow capacity routing across up to 8 rounds per source (needs a cargo distribution setting; off by default). |
| OpenTTD-style demand | `cargodistDemandParity` | On | — | Computes integer per-pair demand weighted by supply, acceptance, distance, and size effects (needs a cargo distribution setting such as `cargodist` or `freightDistribution`; off/`Manual` by default). |
| Passenger distribution | `linkgraphDistributionPax` | Follow cargo distribution | — | Overrides passenger distribution (`Follow cargo distribution`, `Manual`, `Asymmetric`, or `Symmetric`). |
| Mail distribution | `linkgraphDistributionMail` | Follow cargo distribution | — | Overrides mail distribution (`Follow cargo distribution`, `Manual`, `Asymmetric`, or `Symmetric`). |
| Link graph interval (months) | `linkgraphRecalcInterval` | 1 (1–12) | — | Sets how many months (1–12) pass between link graph recalculations when `linkgraphIntervalDays` is `0`. |
| Link graph delay (months) | `linkgraphRecalcTime` | 0 (0–12) | — | Sets how many months (0–12) a link graph job waits before its new routing takes effect when `linkgraphIntervalDays` is `0`. |
| Link graph interval (days) | `linkgraphIntervalDays` | 0 (0–90) | — | Sets days (0–90) between link graph recalculations (`0` = use the monthly schedule instead; >0 ignores the monthly schedule). |
| Link graph delay (days) | `linkgraphTimeDays` | 0 (0–9000) | — | Sets minimum days (0–9000) a link graph job runs before applying when `linkgraphIntervalDays` > 0 (`0` by default). |
| Link graph accuracy | `linkgraphAccuracy` | 16 (2–64) | — | Sets augmenting paths per demand pair (`accuracy / 2`, range 2–64) for capacity routing. |
| Demand distance effect % | `linkgraphDemandDistance` | 0% (0–255) | — | Controls how strongly distance reduces link graph demand (0–255%; `0` = distance ignored). |
| Demand size effect % | `linkgraphDemandSize` | 100% (0–100) | — | Controls how much a destination's supply size boosts its link graph demand (0–100%). |
| Short path saturation % | `linkgraphShortPathSaturation` | 100% (1–100) | — | Sets the percentage (1–100%) of link capacity filled on the first routing pass before overflowing to longer paths. |
| Vehicle costs | `vehicleCostPercent` | 100% | — | Scales vehicle purchase prices and monthly running costs (`50%`, `75%`, `100%`, `125%`, `150%`, or `200%`). |
| Construction costs | `constructionCostPercent` | 100% | — | Scales rail, road, station, depot, bridge, tunnel, terraform, and demolition costs (`50%`–`200%`). |
| Cargo payment % | `cargoPaymentPercent` | 100% (10–300) | — | Scales standard cargo delivery payouts in percent (10–300%). |
| Loan interest (OpenLoco units) | `loanInterestRate` | 2 (0–30) | — | Sets annual loan interest rate (0–30%) charged monthly (`loan * rate / 1200`) to you and AI rivals. |
| Max loan inflation-adjusted (OL) | `inflationAdjustsMaxLoan` | Off | — | Scales the maximum loan ceiling with inflation instead of keeping a flat limit. |
| Finance history by vehicle type | `financeByVehicleType` | Off | — | Adds a read-only this-year vs. last-year revenue breakdown by vehicle type to the Finances window. |
| Subsidies | `subsidies` | On | — | Enables monthly subsidy offers for connecting unserved routes. |
| Subsidy multiplier | `subsidyMultiplier` | x2 | — | Sets the payment multiplier (`x1.5`, `x2`, `x3`, or `x4`) for newly awarded subsidies. |
| Subsidy duration | `subsidyMonths` | 12 months | — | Sets how long (`12`, `24`, `36`, or `60` months) newly awarded subsidies pay out. |
| Economy type | `economyType` | Standard (OpenLoco) | — | Sets how industry production changes (`Standard (OpenLoco)` doubling/halving, `Smooth (OpenTTD)` small monthly % shifts, or `Frozen (OpenTTD)` static output). |
| Multiple industries of same type per town | `multipleIndustryPerTown` | Off | — | Allows more than one industry of the same type in or near the same town. |
| Recessions | `economyRecessions` | Off | — | Triggers periodic ~1-year recessions every 1–3 years that halve industry and town output. |

### Environment settings

Trees and industries that grow or appear on the map.

| Label | key | default | City sim preset | what it does |
| --- | --- | --- | --- | --- |
| Rush-hour & weather traffic | `rushHourTraffic` | Off | On | Varies private-car demand across morning/evening rush hours and reduces road speeds during rain, snow, and fog. |
| Dynamic city events | `cityEvents` | Off | On | Enables temporary city-wide events (stadium matches, tech expos, blizzards, steel booms, festivals) that alter demand, speeds, and output. |
| Happiness drives town growth | `happinessGrowth` | Off | On | Makes happier towns (civic buildings, clean air, quiet and uncongested roads) grow faster and unhappy towns grow slower. |
| Service upkeep | `serviceUpkeep` | Off | On | Charges 1% of each civic building's build price every month as upkeep (Finances: Services). |
| City taxes | `cityTaxes` | Off | On | Collects monthly taxes from towns you serve near the centre and from civic buildings (Finances: City taxes); rates above 6% reduce happiness. |
| City tax rate (%) | `cityTaxRate` | 6% (0–20) | — | Sets the city tax percentage (0–20%; 6% is neutral) used when `cityTaxes` is on (needs setting `cityTaxes`; on in the City sim play style). |
| R/C/I demand | `rciDemand` | Off | On | Gates zoned residential, commercial, and industrial development on positive R/C/I demand. |
| Road noise & industrial pollution | `trafficEnvironment` | Off | On | Tracks road noise and industrial pollution around towns and generates monthly town environment reports. |
| Town private-car traffic | `townTraffic` | Off | On | Makes towns spawn private cars on roads, creating traffic density and congestion. |
| Transit-to-traffic mode shift | `transitModeShift` | Off | On | Shifts up to 65% of private car trips onto public transit in towns with strong passenger service (needs setting `townTraffic`; on in the City sim play style). |
| Town growth rate | `townGrowthRate` | Normal | — | Sets overall town building speed (`None`, `Slow`, `Normal`, `Fast`, or `Very fast`). |
| Town growth model | `townGrowthModel` | Singularity (current) | — | Chooses `Singularity` growth from monthly delivered cargo or `OpenTTD` growth from stations active in the last 20 days. |
| Towns build roads | `allowTownRoads` | On | — | Allows towns to extend their road networks as they grow (Off = houses still build along existing streets). |
| Town roads turn (fix) | `townRoadTurns` | Off | — | Allows town-built roads to bend instead of staying strictly straight (fixes pathfinding fallback; alters town growth). |
| Snow starts at the snow line (re-spread) | `snowRespread` | On | — | Places terrain snow starting right at the snow line instead of 2 height levels above it; read only when generating a new map. |
| Towns build houses | `placeHouses` | On | — | Allows towns to construct new houses as they grow (Off = population stops rising while roads may still grow). |
| Tree growth | `treeGrowth` | Off | — | Lets forest tiles slowly spread to adjacent empty grass tiles each month. |
| Farm fields | `farmFields` | Off | — | Makes newly placed farms plant surrounding field tiles that scale farm output (building over a field clears it); flagged `(new games)`. |
| OpenTTD climate growth rules | `climateGrowthOttd` | Off | — | Applies OpenTTD arctic snow-line and tropical desert food/water growth gates (above 90/60 pop) and prevents arctic farm fields above the snow line. |
| Extra industries (banks, chains) | `extraIndustries` | Off | — | Adds town banks (1,200+ pop) at map generation plus quarry/stone, paper/printing, building-materials, and food industry chains and vehicles; flagged `(new games)`. |
| Raw industry construction | `rawIndustryConstruction` | Normal (fund at a site) | — | Sets how players fund raw industries: `Normal` (pick a site), `None` (blocked), or `Prospect` (random valid site by chance); flagged `(new games)`. |
| Building eras | `buildingEras` | Off | — | Makes towns construct era-appropriate houses by decade (1950s cottages/terraces, 1960s+ offices/flats, 1970s+ towers) and redevelop older ones; flagged `(new games)`. |
| Large houses (2x1, 2x2) | `largeHouses` | Off | — | Allows towns to build multi-tile 1x2 and 2x2 houses on flat town land; flagged `(new games)`. |

### Companies settings

Policies for your company's vehicles.

| Label | key | default | City sim preset | what it does |
| --- | --- | --- | --- | --- |
| AI rival archetypes | `aiArchetypes` | Off | — | Gives AI rivals distinct strategies (Freight Rail, Regional Airline, Commuter Bus) with tailored route pruning instead of balanced rivals. |
| Articulated road vehicles | `articulatedRV` | Off | — | Offers multi-part articulated buses, lorries, and trams with higher capacity. |
| AI competitors | `aiCompanies` | None | — | Sets the number of AI rival companies (`None`, `1`, `2`, or `3` rivals) that build routes under the same cost rules; flagged `(new games)`. |
| Competitor speed | `competitorSpeed` | Medium | — | Sets how often AI rivals take build and think actions (`Very slow`, `Slow`, `Medium`, `Fast`, or `Very fast`; applies when `aiCompanies` > 0, `0` by default). |
| Per-type vehicle groups | `strictGroupKind` | Off | — | Restricts each vehicle group to one vehicle type (trains, road vehicles, aircraft, or ships) instead of allowing mixed groups. |
| Engine preview | `enginePreview` | Off | — | Offers newly introduced vehicle models exclusively to one company for 1 year before opening them to everyone. |
| Engine preview block (20 months) | `enginePreviewBlock` | Off | — | Prevents a company that declines or times out an engine preview from being offered that model again for 20 months (needs `enginePreview`; off by default). |
| Company shares | `shares` | Off | — | Allows buying and selling 25% shares in rival companies in the Companies window (`F9`), taking them over at 100% (needs `aiCompanies` > 0 and 6 months age; `0` by default). |
| Renew after max age (months) | `engineRenewMonths` | 6 (0–60) | — | Sets how many months (0–60) past max age a vehicle runs before `autorenew` replaces it. |
| Money needed to renew | `engineRenewMoney` | 100000 (0–1000000000) | — | Sets the minimum company cash reserve (0–1,000,000,000) required before `autorenew` or autoreplace runs. |
| Autorenew | `autorenew` | Off | — | Automatically replaces vehicles past their max age with a new one of the same model on their next depot stop (paying price minus resale). |
| OpenTTD group protection | `autoreplaceProtectOttd` | Off | — | Makes protected vehicle groups block only company-wide autoreplace rules while still allowing their own group rule and `autorenew`. |

### Difficulty settings

Difficulty and rule options.

| Label | key | default | City sim preset | what it does |
| --- | --- | --- | --- | --- |
| Infinite money | `infiniteMoney` | Off | — | Lets every company pay for anything without affordability checks or bankruptcy. |
| Town council tolerance | `townCouncilTolerance` | Lenient | — | Sets local authority refusal thresholds by town rating (`Lenient` < 0, `Tolerant` < 200, `Hostile` < 400, `Permissive` never refuses). |
| Train turn-around | `trainFlipReverse` | Anywhere | — | Restricts where trains can turn around via reverse commands or when blocked (`Anywhere`, `End of line only`, or `Never`). |
| Reverse at signals | `reverseAtSignals` | On | — | Makes a train held at a red signal turn around after the blocked timeout instead of waiting indefinitely. |
| Local authority distance (tiles) | `distLocalAuthority` | 20 | — | Sets a town local authority's Manhattan radius in tiles (5, 10, 20, 30, or 40) for station/road ratings. |
| Allow bribing the town council | `allowTownBribe` | On | — | Allows bribing a town's local authority to raise your company rating. |

### Interface preferences

These toggles live in `Settings > Interface` and are saved in your browser rather than the save file:

| Preference | default | Hotkey | what it does |
| --- | --- | --- | --- |
| Sound effects | On | `M` | Plays synthesized build and vehicle sound effects (synced with the toolbar sound button). |
| Vehicle effects | On | — | Draws steam/diesel smoke, electric sparks, road exhaust, and ship wakes. |
| Town names | On | — | Shows town name signs on the map (and population at zoom 1+). |
| Station names | On | — | Shows owner-coloured station name signs above stations (hidden when zoomed far out). |
| Transparent buildings | Off | `Ctrl+1` / `Ctrl+Shift+1` | Fades (or hides if `transparencyInvisibleHides` is on) town houses so roads and vehicles behind them show. |
| Hide trees | Off | `Ctrl+2` / `Ctrl+Shift+2` | Hides forest trees on the map. |
| Transparent industries | Off | `Ctrl+3` / `Ctrl+Shift+3` | Fades (or hides if `transparencyInvisibleHides` is on) industry buildings. |
| Transparent stations | Off | `Ctrl+4` / `Ctrl+Shift+4` | Fades (or hides if `transparencyInvisibleHides` is on) station buildings. |
| Transparent bridges | Off | `Ctrl+5` / `Ctrl+Shift+5` | Fades (or hides if `transparencyInvisibleHides` is on) bridge decks. |
| Transparent signals | Off | `Ctrl+6` / `Ctrl+Shift+6` | Fades (or hides if `transparencyInvisibleHides` is on) rail signal posts. |
| Transparent structures | Off | `Ctrl+7` / `Ctrl+Shift+7` | Fades (or hides if `transparencyInvisibleHides` is on) map objects such as radio masts, lighthouses, and bought land. |
| Transparent catenary | Off | `Ctrl+8` / `Ctrl+Shift+8` | Fades (or hides if `transparencyInvisibleHides` is on) electric rail and tram overhead wires. |
| Hide map text | Off | `Ctrl+9` / `Ctrl+Shift+9` | Hides floating money popups on the map. |
| Pause on new game | Off | — | Starts every new game paused (press `Space` or `F1` to unpause). |
| OpenGFX sprites | On | `K` | Uses the OpenGFX sprite pack instead of procedural graphics. |

Additional browser-local controls in `Settings > Interface`:

- **Autosave** — `Settings > Interface > Autosave` — Saves into rotating slots `Autosave 1`–`3` every `1`, `3`, `6`, or `12` game months, or `Off` (default: `Every month`).
- **Currency** — `Settings > Interface > Currency` — Display-only currency formatting: `$ (default)`, `British pound (£)`, `US dollar ($)`, `Euro (€)`, `Japanese yen (¥)`, or `Russian rouble (₽)`; simulation values are unchanged.
- **Speed units** — `Settings > Interface > Speed units` — Displays vehicle speeds in `km/h` (default) or `mph`.
- **Date format** — `Settings > Interface > Date format` — Displays dates as `Day-Month-Year` (default), `Month-Day-Year`, or `Year-Month-Day`.
- **Sound effects volume** — `Settings > Interface > Sound effects volume` — Slider from `0%` to `100%` (default `100%`, step `5%`); `Sound effects` mute still silences everything.
- **UI scale** — `Settings > Interface > UI scale` — Scales toolbar, status bar, and windows (`75%`, `100%` default, `125%`, `150%`, `200%`) without scaling the map.
- **High contrast** — `Settings > Interface > High contrast` — Uses opaque panels, white text and borders, and stronger focus rings (default: Off).
- **Reduce motion** — `Settings > Interface > Reduce motion` — Disables UI transitions and vehicle smoke/sparks/wakes; also follows your OS reduced-motion setting (default: Off).
- **Signal drag spacing** — `Settings > Interface > Signal drag spacing` — Sets tile spacing (`1`–`8`, `10`, `12`, or `16` tiles; default `4`) when dragging the Signal tool.
- **Keyboard shortcuts…** — `Settings > Interface > Keyboard shortcuts…` (hotkey `?`) — Opens the rebindable keyboard shortcuts window.
- **Cheats…** — `Settings > Interface > Cheats…` (hidden hotkey `Ctrl+Alt+C`) — Opens the Cheats window (money, change year, magic bulldozer); using any cheat marks the game as cheated.
- **File logging / View log** — `Settings > Interface > File logging` — Writes browser log output (`debug`, `info`, `warn`, `error`, `off`) to an origin-private file and previews the last 100 lines via **View log** (default: disabled).
