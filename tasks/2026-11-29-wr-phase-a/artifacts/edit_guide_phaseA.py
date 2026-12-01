#!/usr/bin/env python3
"""T5: document W&R Phase A in docs/PLAYER_GUIDE.md (exact-string edits, each asserted once)."""
import pathlib, sys

p = pathlib.Path('docs/PLAYER_GUIDE.md')
s = p.read_text()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, f'{label}: expected 1 match, got {n}'
    s = s.replace(old, new, 1)

# --- 1. Play style table row -------------------------------------------------
rep(
    "**Physical resources: goods stored at buildings, moved by vehicles** (`physicalResources`) and **Staged construction crews** (`stagedConstruction`)",
    "**Physical resources: goods stored at buildings, moved by vehicles** (`physicalResources`), **Material construction: sites need delivered materials** (`materialConstruction`), **Distribution offices: local trucking & warehouses** (`distributionOffices`) and **Staged construction crews** (`stagedConstruction`)",
    'play-style row',
)

# --- 2. Republic bullet ------------------------------------------------------
rep(
    "see the Physical resources subsection under City sim). **Republic mode (state economy)**",
    "see the Physical resources subsection under City sim), construction sites need their steel and building materials delivered before they can finish (Material construction: sites need delivered materials (`materialConstruction`) on; see the Construction from materials subsection under City sim), and warehouses with distribution offices truck goods between nearby buildings (Distribution offices: local trucking & warehouses (`distributionOffices`) on; see the Warehouses and distribution offices subsection under City sim). **Republic mode (state economy)**",
    'republic bullet',
)

# --- 3. building count -------------------------------------------------------
rep('cycle through all 36 buildings', 'cycle through all 38 buildings', 'toolbar count')
rep('all 36 buildings are available immediately', 'all 38 buildings are available immediately', 'catalog count')

# --- 4. city building catalogue rows ----------------------------------------
rep(
    "| Auto Assembly Plant | Industrial | 3×2 | Yes | $36,000 | 0 | 460 | Automotive Engineering |\n",
    "| Auto Assembly Plant | Industrial | 3×2 | Yes | $36,000 | 0 | 460 | Automotive Engineering |\n"
    "| Warehouse | Industrial | 2×2 | No | $22,000 | 0 | 40 | — |\n"
    "| Distribution Office | Industrial | 2×1 | Yes | $16,000 | 0 | 20 | — |\n",
    'catalog rows',
)

# --- 5. Building Inspector bullet -------------------------------------------
rep(
    "a **Storage** row (only with Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) on and the building has a supply-chain recipe), and a **Demolish Building** button.",
    "a **Storage** row (only with Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) on and the building has a supply-chain recipe or is a **Warehouse**; `quantity/100`, or `quantity/400` for a Warehouse), a **Materials** row and a **Buy imports ($X)** button (only with Material construction: sites need delivered materials (`materialConstruction`) on and the building is still under construction), and a **Demolish Building** button.",
    'inspector bullet',
)

# --- 6. cargo table row ------------------------------------------------------
rep(
    "| Goods | Default / Tropic | crates | 10 | 40 |\n",
    "| Goods | Default / Tropic | crates | 10 | 40 |\n"
    "| Bauxite / Aluminium / Concrete / Electronics / Vehicles / Consumer Goods | Physical resources only | tonnes / tonnes / tonnes / crates / items / crates | 20 / 14 / 14 / 8 / 8 / 10 | 80 / 60 / 60 / 40 / 40 / 40 |\n",
    'cargo table row',
)

# --- 7. Physical resources subsection bullets --------------------------------
rep(
    "Only rail and truck stations count as freight stations; bus, tram, dock and airport stops are ignored.",
    "Rail and truck stations always count as freight stations; with the setting on, a station with a ship dock also joins the bridge (every supply resource) and one with an airport joins for **Electronics** only, while bus and tram stops are still ignored.",
    'freight station sentence',
)

rep(
    "- **Supply trucks** — With Town private-car traffic",
    "- **Each resource travels as its own cargo** — With the setting on, the bridge gives every supply resource its own cargo id (`SUPPLY_TO_CARGO_MAP_EXACT`; the six new ids are `SUPPLY_ONLY_CARGOS` in `js/config/cargos.js`) — **Iron Ore** stays `IORE`, **Bauxite** is `BAUX`, **Coal** `COAL`, **Grain** `GRAI`, **Steel** `STEL`, **Aluminium** `ALUM`, **Building Materials** `CONC`, **Electronics** `ELEC`, **Packaged Food** `FOOD`, **Vehicles** `VEHI` and **Consumer Goods** `CGDS`, so a Bauxite delivery is never credited as Iron Ore. The six new cargo ids exist only for this setting: they appear in vehicle buy and refit lists only while it is on. With the setting off, the older shared mapping still applies (Bauxite loads as **Iron Ore**, Aluminium as **Steel**, and Electronics, Vehicles and Consumer Goods as **Goods**).\n"
    "- **Refit or buy freight vehicles for the new cargos** — Open a freight vehicle's refit list, or the buy window, with the setting on — Bulk hoppers whose model carries Iron Ore or Coal also offer **Bauxite** and **Concrete**, steel-class wagons and trucks (models carrying Steel) offer **Aluminium**, and goods-class vans, trucks and ships (models carrying Goods) offer **Electronics**, **Vehicles** and **Consumer Goods**. The static vehicle catalogue is unchanged and a refit costs the usual share of the vehicle's value (`SUPPLY_CARGO_EXTRAS` in `js/simulation/refit.js`).\n"
    "- **Supply trucks** — With Town private-car traffic",
    'physical new bullets',
)

rep(
    "- **Construction materials** — Spend **Steel** and **Building Materials** to speed up staged construction — The two resources are drawn from building storages in ascending building id order, and only when the summed storages hold enough for the whole job.",
    "- **Construction materials (speed bonus)** — Spend **Steel** and **Building Materials** to speed up staged construction while Material construction: sites need delivered materials (`materialConstruction`) is off — The two resources are drawn from building storages in ascending building id order, and only when the summed storages hold enough for the whole job; the job then runs `1.35×` faster. With material construction on, the same materials gate progress instead of boosting speed (see Construction from materials).",
    'construction materials bullet',
)

# --- 8. New subsections before City Analytics --------------------------------
NEW = """
### Construction from materials

- **Enable material construction** — Turn on Material construction: sites need delivered materials (`materialConstruction`; off by default; **Settings > Economy**; on in the **Republic** play style) and place a city building with Staged construction crews (`stagedConstruction`) on — Every paid, staged city building then gets a construction site holding the **Steel** and **Building Materials** (the `concrete` resource) it needs. Free placements (zone development, scenario buildings) get no site; with the setting off, construction works exactly as before.
- **What a site needs** — Query an unfinished city building — Each site requires `max(1, round(category bonus × footprint tiles × 2))` of Steel and Building Materials. The category bonuses (Steel/Building Materials) are residential `1/2`, commercial `2/2`, office `3/3`, civic `2/3`, industrial `3/2`, agriculture `1/1` and mining `2/2`, so a 2×2 Office Complex needs `Steel 24` and `Building Materials 24`, while a 1×1 Small Cottage needs `Steel 2` and `Building Materials 4`.
- **Materials cap progress** — Watch the Building Inspector's progress bar — Building progress stops at the smallest delivered fraction of the two resources: a site with all its steel and half its building materials stalls at 50%. Finished work is kept; the crews resume automatically as materials arrive, and the building completes once both requirements are met (or imports are bought).
- **Freight deliveries go to sites first** — Unload Steel or Building Materials at a bridged station — A delivery is credited to the nearest unfinished site that still needs that resource within `9` tiles of the station (`BRIDGE_RADIUS` `6` plus `3`) before any recipe consumer and before a Warehouse, and whatever a site cannot take overflows to the next target. With Physical resources on, stations near a site also accept the cargos that site still needs.
- **Draw from the stockpile when physical resources is off** — Leave Steel and Building Materials in the global stockpile with Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) off — Once per 24-tick supply cycle the site takes what it still needs from `state.supplyChain.stockpile`; no vehicles are involved.
- **Buy imports** — In the Building Inspector, read the **Materials** row (for example `Steel 0/24, Building Materials 0/24`) and click **Buy imports ($X)** — Immediately fills every outstanding unit from outside the map. Imports cost `$163` per unit of Steel and `$119` per unit of Building Materials (`IMPORT_MARKUP` `1.25` over the catalogue unit value), charged as construction spending; the button shows the total, disappears once nothing is outstanding, and is refused with **Not enough money** if the company cannot pay. Imports do not consume any stockpile.
- **It replaces the speed bonus** — With the setting on, the old optional Steel/Building Materials speed bonus (`1.35×`) no longer applies to paid staged buildings: the materials gate progress instead.

### Warehouses and distribution offices

- **Enable local logistics** — Turn on Distribution offices: local trucking & warehouses (`distributionOffices`; off by default; **Settings > Economy**; on in the **Republic** play style) **and** Physical resources: goods stored at buildings, moved by vehicles (`physicalResources`) — Both settings are required; with either off, nothing is stored or moved and the two buildings are ordinary placeable buildings. Place them from `Toolbar > Landscape > City Building` or **Construction Hub > City & Civic > Lot**.
- **Warehouse** — Place the `2×2`, `$22,000`, `40`-job, non-rotatable Warehouse — It keeps up to `400` units of every supply resource per resource (`WAREHOUSE_CAP`, against `100` for recipe buildings), and its **Storage** row lists what it holds as `quantity/400`. It accepts any supply cargo delivered by freight to a rail/truck station (or dock; airports take Electronics only) within `6` tiles, but its stock is never loaded back onto stations — local distribution moves it to consumers instead. Warehouse stock counts in the Supply Chain window's stockpile total.
- **Distribution Office** — Place the `2×1`, `$16,000`, `20`-job, rotatable Distribution Office — Once per 24-tick supply cycle it automatically trucks goods between completed buildings within `12` tiles (Manhattan from building origins), moving at most `40` units per cycle. Passes run in ascending building id order: (1) producer outputs to consumers that use them as recipe inputs; (2) leftover producer outputs into nearby Warehouses; (3) Warehouse stock to consumers that still need inputs. A single office's per-cycle budget is shared across all three passes.
- **Workforce scales capacity** — With Workforce: workers must reach jobs (`workforce`) on, a Distribution Office's per-cycle capacity becomes `round(40 × staffing ratio)`, so a partly staffed office moves proportionally less; a Warehouse needs no staffing to store goods.
- **Overflow and persistence** — Deliveries a consumer cannot take flow on to a Warehouse — Sites, consumers and Warehouses are tried in that order, so goods are not lost while a Warehouse has room. Warehouse and office storage is saved with the city building and restored on load.

### City Analytics window
"""
rep("\n### City Analytics window\n", NEW, 'new subsections')

# --- 9. City sim settings table ---------------------------------------------
rep(
    "| Physical resources: goods stored at buildings, moved by vehicles | `physicalResources` | Off | Off | Each supply-chain building stores its own goods; only vehicles move them |\n",
    "| Physical resources: goods stored at buildings, moved by vehicles | `physicalResources` | Off | Off | Each supply-chain building stores its own goods; only vehicles move them |\n"
    "| Material construction: sites need delivered materials | `materialConstruction` | Off | Off | Staged city buildings progress only as far as delivered steel and building materials |\n"
    "| Distribution offices: local trucking & warehouses | `distributionOffices` | Off | Off | Warehouses store goods; distribution offices truck them between nearby buildings |\n",
    'city sim settings rows',
)

# --- 10. Economy settings reference -----------------------------------------
rep(
    "| Cargo aging rate (%) | `cargoAgingRate` | 100% (0–250) | — |",
    "| Material construction: sites need delivered materials | `materialConstruction` | Off | — | Workers & Resources style: every paid city building placed with staged crews gets a construction site that must receive Steel and Building Materials before progress can pass the delivered fraction (deliver them to a nearby station, or leave them in the global stockpile with physical resources off; imports can be bought in the Building Inspector). Off (default) = unchanged; turned on by the **Republic** play style. |\n"
    "| Distribution offices: local trucking & warehouses | `distributionOffices` | Off | — | Adds the Warehouse (400 units of every supply resource) and the Distribution Office, which moves up to 40 units per supply cycle between completed buildings within 12 tiles without player routes. Needs Physical resources (`physicalResources`) too; with Workforce on, an office's capacity scales with its staffing ratio. Off (default) = unchanged; turned on by the **Republic** play style. |\n"
    "| Cargo aging rate (%) | `cargoAgingRate` | 100% (0–250) | — |",
    'economy settings rows',
)

p.write_text(s)
print('OK: guide updated')
