/**
 * Game loop ported from OpenLoco (MIT, https://github.com/OpenLoco/OpenLoco):
 *   GameScene::tick   (src/Scenes/GameScene.cpp, 0x0046ABCB)
 *   tickDate          (src/Scenes/GameScene.cpp, 0x004968C7)
 *   updateDayCounter  (src/Date.cpp)
 * The managers below mirror OpenLoco's World/*Manager.cpp, Economy.cpp and Vehicles/VehicleManager.cpp;
 * each one is a module in this folder exporting the same entry points (tick/updateDaily/updateMonthly/...).
 * Pure: no DOM. `game` = { state, rng, ctx, events }.
 */
import { advanceDay } from './date.js';
import * as TileManager from '../city/tileManager.js';
import * as TownManager from '../city/townManager.js';
import * as IndustryManager from '../industry/industryManager.js';
import * as VehicleManager from '../transport/vehicles/vehicleManager.js';
import * as StationManager from '../transport/stations/stationManager.js';
import * as CompanyManager from '../company/companyManager.js';
import * as AiCompanies from '../company/ai/aiCompanies.js';
import * as EnginePreview from '../transport/vehicles/enginePreview.js';
import * as MessageManager from './messageManager.js';
import * as Economy from '../company/cargoPayment.js';
import * as Subsidies from '../company/subsidies.js';
import * as Contracts from '../company/contracts.js';
import { tickDispatchTrips } from '../transport/routing/dispatchTrips.js';
import { constructionTick } from '../city/constructionManager.js';
import * as Objective from '../company/objective.js';
import { getSetting } from './settings.js';
import { calendarOn, advanceCalendar } from './calendarClock.js'; // timekeepingUnits 'calendar' (opt-in); off = no-op
import * as TreeGrowth from '../world/treeGrowth.js';
import * as Recession from '../company/recession.js';
import * as CargoDist from '../transport/stations/cargodist.js';
import { dailyDisasters, tickDisasters } from '../world/disasters.js'; // disasters setting (off by default)

/** Date.cpp kIncrement: a 16-bit counter that wraps once per day (~96.09 ticks). */
const DAY_INCREMENT = 682;
/** Ticks per game day (65536 / 682), for rates expressed per day. */

/**
 * Date.cpp updateDayCounter: advance the 16-bit day counter; true when it wraps (a new day starts).
 * @param {object} s game state
 * @returns {boolean}
 */
function updateDayCounter(s) {
  const c = (s.dayCounter || 0) + DAY_INCREMENT;
  s.dayCounter = c & 0xffff;
  return c > 0xffff;
}

/** GameScene.cpp tickDate (returns true when a new day started): daily managers run before the date changes (they see "yesterday"), then month/quarter/year. */
export function tickDate(game) {
  const s = game.state;
  if (!updateDayCounter(s)) return false;
  StationManager.updateDaily(game);
  VehicleManager.updateDaily(game);
  EnginePreview.updateDaily(game); // opt-in enginePreview setting; returns at once when off
  IndustryManager.updateDaily(game);
  MessageManager.updateDaily(game);
  Objective.updateDaily(game); // RX2b: objective time limit (OpenLoco daily challenge check, before the date advances)
  if (getSetting(s, 'disasters')) dailyDisasters(game); // OTTD _economy_disaster_daily; off = nothing runs

  const { newMonth, newYear } = advanceDay(s.date);
  game.events.emit('day', { date: s.date });
  CargoDist.updateDaily(s); // linkgraphIntervalDays setting (0 = off, month schedule runs below)
  if (newMonth) {
    // end of every month
    s.monthsInChallenge = (s.monthsInChallenge || 0) + 1;
    TownManager.updateMonthly(game);
    IndustryManager.updateMonthly(game);
    CompanyManager.updateMonthly1(game);
    CompanyManager.updateMonthlyHeadquarters(game);
    VehicleManager.updateMonthly(game);
    AiCompanies.updateMonthly(game); // gap #25 AI rivals (aiCompanies setting; off = bookkeeping only, no new builds)
    if (s.date.year <= 2029 && getSetting(s, 'inflation')) Economy.updateMonthly(game);
    Recession.updateMonthly(game); // economyRecessions setting (off by default): OpenTTD HandleEconomyFluctuations
    Subsidies.updateMonthly(game); Contracts.updateMonthly(game); // Singularity additions (OpenTTD subsidies, OpenLoco scenario objective)
    Objective.updateMonthly(game);
    TreeGrowth.updateMonthly(game); // gap #33 tree spread (setting treeGrowth, off by default)
    CargoDist.updateMonthly(s); // cargodist setting (off by default): rebuild the passenger/mail link graphs
    if (s.date.month % 3 === 0) CompanyManager.updateQuarterly(game); // January, April, July, October
    if (newYear) {
      CompanyManager.updateYearly(game);
      TileManager.updateYearly(game);
      game.events.emit('year', { date: s.date });
    }
    game.events.emit('month', { date: s.date });
  }
  CompanyManager.updateDaily(game); // evaluates goals before the counters roll
  return true;
}

/**
 * GameScene.cpp tick: one logic update (OpenLoco runs these at 40 Hz).
 * @param {{state:object,rng:object,ctx:object,events:object}} game
 */
export function tick(game) {
  const s = game.state;
  s.tick++;
  s.scenarioTicks = (s.scenarioTicks || 0) + 1;
  if (calendarOn(s)) advanceCalendar(s, 1); // opt-in calendar clock: only the calendar moves, state.date is untouched
  const newDay = tickDate(game);
  if (s.disasters) tickDisasters(game.ctx || { state: s, emit: (ev, p) => game.events.emit(ev, p) }); // only while a disaster is active
  TileManager.tick(game, newDay);
  TownManager.tick(game);
  IndustryManager.tick(game);
  VehicleManager.tick(game);
  StationManager.tick(game);
  CompanyManager.tick(game);
  tickDispatchTrips(s);
  constructionTick(game.ctx);
}
