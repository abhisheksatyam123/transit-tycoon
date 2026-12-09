// Test isolation for the single-process `bun test` run (preloaded by bunfig.toml).
//
// Problem: ~90 test files stub browser globals (document, window, localStorage, AudioContext, Node, ...) on
// globalThis and never remove them, so later files inherit broken stubs. Some stub at module load (top level),
// some in beforeAll, some inside a test, and some files are custom runners that run at load time.
//
// Mechanism (three layers, all in this file or in the plugin below):
// 1. Per file: a Bun plugin (registered here in the preload) rewrites every `*.test.js` as it is loaded and
//    prepends `import "<this file>"`-style start call. bun loads each test file right before running it
//    (verified: LOAD of file N happens after the last test of file N-1), so the start call restores the
//    globals to the state captured when the preload ran. Load-time stubs of earlier files cannot leak.
// 2. Per test: beforeEach snapshots globalThis; afterEach restores it. This covers stubs a test sets, and
//    beforeAll stubs of the same file, while the file runs.
// 3. Module singletons reached through those globals: the sprite LOD and the shared AudioContext / sfx rate limits
//    are reset after each test; sprite caches (keyed by parameters) are emptied at each file start.
import { beforeEach, afterEach } from 'bun:test';
import { setSpriteLod, clearAllSpriteCaches } from '../../js/renderer/sprites/canvas.js';
import { resetAudioForTests } from '../../js/audio/sfx.js';
import { setPlayerColour } from '../../js/renderer/palette.js';
import { clearCarSprites } from '../../js/renderer/sprites/cars.js';
import { clearRoadSprites } from '../../js/renderer/svg/infrastructure/roadSvg.js';
import { clearVehicleSprites } from '../../js/renderer/svg/vehicles/vehicleSvg.js';
import { clearStationSprites } from '../../js/renderer/svg/infrastructure/stationSvg.js';
import { clearAircraftSprites } from '../../js/renderer/svg/vehicles/aircraftSvg.js';
import { clearShipSprites } from '../../js/renderer/svg/vehicles/shipSvg.js';

/** Capture the own property descriptors of globalThis. */
function capture() {
  const map = new Map();
  for (const key of Reflect.ownKeys(globalThis)) {
    const d = Object.getOwnPropertyDescriptor(globalThis, key);
    if (d) map.set(key, d);
  }
  return map;
}

/** Put globalThis back to a captured state: delete added keys, redefine changed or removed ones. */
function restoreTo(saved) {
  for (const key of Reflect.ownKeys(globalThis)) {
    if (saved.has(key)) continue;
    try { delete globalThis[key]; } catch { /* non-configurable: leave it */ }
  }
  for (const [key, d] of saved) {
    const cur = Object.getOwnPropertyDescriptor(globalThis, key);
    if (cur && cur.value === d.value && cur.get === d.get && cur.set === d.set) continue;
    try { Object.defineProperty(globalThis, key, d); } catch { /* ignore */ }
  }
}

function resetSingletons() {
  // The renderer sets the sprite LOD every frame (renderer.js), so 2 (= SPRITE_SCALE, the module default)
  // is the neutral value to start from.
  setSpriteLod(2);
  resetAudioForTests();
  setPlayerColour(null); // company livery colour is a module singleton (renderer/palette.js)
}

// Captured once per process, before any test file is loaded.
const pristine = capture();

/** Called first thing in every test file (see the plugin below). */
export function isolateFileStart() {
  restoreTo(pristine);
  resetSingletons();
  // Sprite caches are keyed by parameters, not by the canvas stub they were drawn with.
  clearAllSpriteCaches();
  clearCarSprites();
  clearRoadSprites();
  clearVehicleSprites();
  clearStationSprites();
  clearAircraftSprites();
  clearShipSprites();
}

let before = null;
beforeEach(() => { before = capture(); });
afterEach(() => {
  if (before) restoreTo(before);
  before = null;
  resetSingletons();
});

const self = import.meta.url;
Bun.plugin({
  name: 'tt-test-isolation',
  setup(build) {
    build.onLoad({ filter: /\.test\.js$/ }, async (args) => {
      if (!args.path.includes('/tests/')) return undefined;
      const src = await Bun.file(args.path).text();
      const head = 'import { isolateFileStart as __isolateFileStart } from ' + JSON.stringify(self) + ';\n__isolateFileStart();\n';
      return { contents: head + src, loader: 'js' };
    });
  },
});
