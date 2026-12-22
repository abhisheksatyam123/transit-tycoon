/** Without a DOM the campaign HUD still arms and disarms building placement, and startBuild returns true. */
import { createCivRtsHud } from '../js/ui/windows/civ/civRtsHud.js';
import { BUILDING_BY_ID } from '../js/ui/hud/civ/data.js';

let pending = null;
const faction = { eraIndex: 5, unlockedTechs: [], stockpile: new Proxy({}, { get: () => 1e9 }) };
const game = { state: { settings: { civRtsMode: true }, civFactions: [faction], playerFactionId: faction.id }, on() {} };
const rtsController = { getSelection: () => ({ pendingBuildTypeId: pending }), setPendingBuild: (id) => { pending = id; } };
const id = Object.values(BUILDING_BY_ID).find((b) => !(b.techReq ?? b.requiresTech ?? b.requiredTech)).id;

let failures = 0;
const ok = (cond, name) => { if (!cond) failures++; console.log((cond ? 'ok   ' : 'FAIL ') + name); };
try {
  const hud = createCivRtsHud({ game, renderer: null, rtsController });
  ok(hud.startBuild(id) === true && pending === id, 'headless startBuild arms placement and returns true');
  ok(hud.startBuild(id) === true && pending === null, 'headless startBuild disarms and returns true');
} catch (err) {
  ok(false, `headless startBuild threw: ` + err.message);
}
console.log(failures ? 'failed' : 'all passed');
process.exit(failures ? 1 : 0);
