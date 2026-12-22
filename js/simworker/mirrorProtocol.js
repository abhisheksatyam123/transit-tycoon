/**
 * Messages between the Battle Lab sim worker (host.js, worker.js) and the main thread (client.js), and which
 * Game methods go where. Pure data: imported by both sides.
 *
 * Main -> worker (handled in arrival order, always between two ticks):
 *   init  {type, scenario, seed, battle, swap, epoch, manual?}   build the same game as initialGame.js
 *   speed {type, speed}                     effective speed; 0 = paused / hidden tab / sprite hold / save hold
 *   cmd   {type, id, name, args, resync?, epoch?}   run game[name](...args); resync = it replaced the world
 *   ack   {type, seq, epoch, buffers}       snapshot `seq` was committed; returns its typed buffers
 *   save  {type, id}                        serialize the authoritative game at the tick it is at
 *   step  {type, n} / dump {type}           tests only (init with manual:true stops the clock)
 *
 * Worker -> main:
 *   ready  {type, tick, units, nextCivId}
 *   snap   {type, epoch, msg, stats}        msg = snapshot.js message (buffers transferred)
 *   stats  {type, stats}                    once per second while running (also the heartbeat)
 *   extras {type, values:[key, json, ...]}  non-civ state that changed (EXTRA_KEYS)
 *   event  {type, name, payload}            a game event ('day', 'month', 'news', ...)
 *   result {type, id, name, result?, error?}
 *   saved  {type, id, data?, error?}        data = the save string
 *   error  {type, message, stack, fatal}
 *   dump   {type, state}
 *
 * Flow control: at most SNAPSHOT_WINDOW snapshots are unacknowledged (one more after a command). While the window
 * is full the worker keeps ticking and packs nothing; the packer diffs against what it last sent, so the next
 * snapshot carries every change. Only effects whose whole life fell inside the stall are never drawn, and the sim
 * itself caps queued sound cues at 20. So messages cannot pile up behind a slow main thread. A hidden tab pauses
 * the clock, as the requestAnimationFrame loop does.
 */

export const SNAPSHOT_WINDOW = 2;

/**
 * Non-civ state a lab battle still changes (campaign scenario underneath); shown by the status bar, news and HUD.
 * The mirror's copy may be up to 0.5 s behind, so saves are not made from the mirror (client.js serializeAsync).
 */
export const EXTRA_KEYS = Object.freeze(['towns', 'company', 'news', 'history10k', 'scenarioTicks', 'monthsInChallenge',
  'citizenNeeds', 'population', 'workforce', 'customs', 'economy', 'fuelNetwork']);

/** Commands run by the worker only; the mirror gets the outcome with the next snapshot. */
export const ROUTED_COMMANDS = Object.freeze(['civOrder', 'civSetStance', 'civSetFormation', 'civBuild', 'civTrain',
  'civResearch', 'civAdvanceEra', 'civSetRally', 'civSetRallyPoint', 'civSetDiplomacy', 'civSendTribute', 'civSpyAction',
  'civToggleTradePact', 'civEmbarkUnit', 'civDisembarkTransport', 'civLaunchMissile', 'civCarrierSortie', 'civShowError']);

/** Run on the mirror at once (the UI reads the result back) and in the worker (the sim reads it). */
export const BOTH_COMMANDS = Object.freeze(['civSetSelection', 'civSetControlGroup', 'setSetting']);

/** Replace the whole civ world (and flatten the map): run on both, then the worker resends everything. */
export const WORLD_COMMANDS = Object.freeze(['civSpawnMassWar', 'civSpawnBattleLab', 'civLoadSkirmishPreset']);

/** State-changing Game methods outside COMMAND_META that the worker mode refuses too. */
export const OTHER_MUTATORS = Object.freeze(['step', 'stepDays', 'createHumanCompany', 'initMpVictory', 'switchCompany',
  'addCash', 'clearDebt', 'acquireCompany', 'consumeBuildingMaterials', 'recordCityAnalyticsSample']);

export const WORKER_COMMANDS = Object.freeze(new Set([...ROUTED_COMMANDS, ...BOTH_COMMANDS, ...WORLD_COMMANDS]));
