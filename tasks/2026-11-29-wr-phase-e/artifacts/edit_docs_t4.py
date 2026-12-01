import re, sys
G = 'docs/PLAYER_GUIDE.md'
S = 'docs/SPEC_COUNTRY_MANAGEMENT.md'

def rep(text, old, new, count=1):
    n = text.count(old)
    assert n == count, f'anchor count {n} != {count}: {old[:80]!r}'
    return text.replace(old, new)

g = open(G, encoding='utf-8').read()

# 1. Play style table row
g = rep(g, "**Fuel: vehicles burn fuel from depots** (`fuelSupply`) and **Staged construction crews** (`stagedConstruction`), and sets",
  "**Fuel: vehicles burn fuel from depots** (`fuelSupply`), **Customs: exports settle at a customs house** (`customs`), **State budget: wages, upkeep, trade and loans** (`stateBudget`) and **Staged construction crews** (`stagedConstruction`), and sets")

# 2. Republic bullet
g = rep(g, "see the Fuel subsection under City sim). **Republic mode",
  "see the Fuel subsection under City sim), and goods leave only through a customs house at drifting export prices, paying partly in a second hard currency (Customs: exports settle at a customs house (`customs`) on; see the Customs and trade subsection under City sim), and the state keeps a monthly ledger of wages, retail, upkeep, trade and loans in both currencies, with bankruptcy costing happiness (State budget: wages, upkeep, trade and loans (`stateBudget`) on; see the State budget subsection under City sim). **Republic mode")

# 3. Note on Republic-changed settings
g = rep(g, "`cityTaxes` and `rciDemand` as listed above.",
  "`cityTaxes`, `rciDemand`, `customs` and `stateBudget` as listed above.")

# 4. Palette bullet
g = rep(g, "**Finances**, or **Vehicles**.",
  "**Finances**, **Vehicles**, **Customs & Trade** or **State Budget** (the last two show an off message until their setting is on).")

# 5. Other windows list
g = rep(g, "Supply & Tech, Analytics, and Construction Manager (`` ` ``).",
  "Supply & Tech, Analytics, Construction Manager (`` ` ``), Customs & Trade (see Customs and trade) and State Budget (see State budget).")

# 6. Catalogue: 47 -> 48 and new row
g = rep(g, "all 47 buildings are available immediately", "all 48 buildings are available immediately")
g = rep(g, "| Fuel Refinery | Industrial | 3×3 | No | $56,000 | 0 | 70 | — |\n",
  "| Fuel Refinery | Industrial | 3×3 | No | $56,000 | 0 | 70 | — |\n| Customs House | Industrial | 3×2 | No | $24,000 | 0 | 24 | — |\n")

# 7. New subsections before City Analytics window
sub = """### Customs and trade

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
- **Bankruptcy in local money** — Stay below `$0` while the loan is at its ceiling for `3` months in a row (`BANKRUPT_GRACE_MONTHS`) — The state takes an emergency loan above the cap that clears the deficit, is flagged **bankrupt**, and every town loses `10` happiness (`BANKRUPT_HAPPINESS_PENALTY`). The flag is not cleared in this version, so the penalty stays for the rest of the game.
- **Hard-currency debt limit** — Hard debt above `50,000` (`HARD_CURRENCY_DEBT_LIMIT`) — The same `10` happiness penalty applies at once (there is no grace period), until the hard debt is repaid to `50,000` or less.
- **Warnings** — The window lists them in a fixed order: bankrupt, months at the ceiling with a negative balance, hard debt over the limit, the ceiling reached with an empty treasury, and a month that moves money out.
- **Tip** — In a new Republic game the shops start unsupplied, so the state pays wages with no retail income. In a test game this cost about `$1.9k` a month for roughly `160` workers until shops were supplied. Supply the shops (Citizen needs) early, or the treasury drains toward the bankruptcy rule above.

"""
g = rep(g, "### City Analytics window\n", sub + "### City Analytics window\n")

# 8. Settings tables
g = rep(g, "| Fuel: vehicles burn fuel from depots | `fuelSupply` | Off | Off | Depots stock fuel refined from coal; running vehicles burn it and stop when a depot runs dry |\n",
  "| Fuel: vehicles burn fuel from depots | `fuelSupply` | Off | Off | Depots stock fuel refined from coal; running vehicles burn it and stop when a depot runs dry |\n"
  "| Customs: exports settle at a customs house | `customs` | Off | Off | Exports earn only at a customs house (`customs_house`); export prices drift monthly and 40% of export revenue is paid in hard currency |\n"
  "| State budget: wages, upkeep, trade and loans | `stateBudget` | Off | Off | Monthly ledger of wages, retail, utility upkeep, trade and loan interest, with local and hard loans; long bankruptcy costs town happiness |\n")
g = rep(g, "| Fuel: vehicles burn fuel from depots | `fuelSupply` | Off | — | ",
  "| Customs: exports settle at a customs house | `customs` | Off | — | Workers & Resources style: exports earn only at a Customs House that covers a freight station within `6` tiles of the factory; prices drift monthly and 40% of export revenue goes to a hard-currency purse. Off (default) = exports earn the flat recipe value. |\n"
  "| State budget: wages, upkeep, trade and loans | `stateBudget` | Off | — | Workers & Resources style: a monthly ledger of wages, retail, utility upkeep, trade and loan interest in both currencies; bankruptcy costs `10` happiness in every town. Off (default) = the classic Finances window only. |\n"
  "| Fuel: vehicles burn fuel from depots | `fuelSupply` | Off | — | ")
open(G, 'w', encoding='utf-8').write(g)

# ---------- SPEC
s = open(S, encoding='utf-8').read()
s = rep(s, "| Settings | 186 settings", "| Settings | 188 settings")
s = rep(s, "- **City buildings:** 47 types: 27 residential", "- **City buildings:** 48 types: 27 residential")
s = rep(s, "and 2 fuel types (`js/config/fuelBuildings.js`), all merged into",
  "2 fuel types (`js/config/fuelBuildings.js`) and 1 customs house (`js/config/customsBuildings.js`), all merged into")
old_open = "| — | R12 customs, R13 state budget, R14 country scale, R15 management UI | open | — | — |\n"
new_rows = (
"| 2026-11-29 | R12 Customs and trade | done (v1): customs house (`3×2`, $24,000, 24 jobs) covers freight stations within 8 tiles; factories export through a station within 6 tiles of a customs station; export revenue 60% local (ledger) / 40% hard currency (`state.customs.hardCurrency`); exports without customs are blocked and earn nothing; export/import price tables drift `0.8`–`1.25` monthly by seed and month; Trade window via Ctrl+K and Finances. Imports are not routed through customs (`settleImport` has no caller yet) | `customs` | tasks/2026-11-29-wr-phase-e |\n"
"| 2026-11-29 | R13 State budget | done (v1): monthly ledger (income: trade, retail, taxes; expense: wages, upkeep, utilities, interest); wages 12 per staffed worker; retail 35% of shop sales; utility upkeep 1%; cash moved only for wages, retail and utilities; local and hard loans; bankruptcy after 3 months at the ceiling (−10 happiness in every town), hard debt above 50,000 (same penalty); Budget window via Finances and Ctrl+K. Contracts do not yet feed the state plan (`otherIn`/`otherOut` are 0); the bankrupt flag has no recovery path | `stateBudget` | tasks/2026-11-29-wr-phase-e |\n"
"| — | R14 country scale, R15 management UI | open | — | — |\n")
s = rep(s, old_open, new_rows)
s = rep(s, "Republic play style now enables all eleven W&R systems:",
  "Republic play style now enables all thirteen W&R systems:")
s = rep(s, "`publicServices`, `fuelSupply`.\n", "`publicServices`, `fuelSupply`, `customs`, `stateBudget`.\n")
open(S, 'w', encoding='utf-8').write(s)
print('ok')
