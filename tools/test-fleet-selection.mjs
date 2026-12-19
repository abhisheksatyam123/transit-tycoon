// Focused test: bun tools/test-fleet-selection.mjs
import assert from 'node:assert/strict';
import { createVehicleSelectionResolver } from '../js/ui/vehicleSelection.js';
import { selectHudSnapshot } from '../js/ui/hudViewModel.js';
import { KMH_TO_TILES_PER_TICK } from '../js/simulation/loco/vehicleMotion.js';

const r = createVehicleSelectionResolver();
const ex = (...ids) => (id) => ids.includes(id);
const W = (...p) => p.map(([id, z]) => ({ id, z }));
// id 0 valid
assert.equal(r.resolve({ overlayId: 0, windows: W([0, 1]), exists: ex(0, 1, 2) }), 0);
// follow(v2) while v1 window open (v1 on top) -> overlay change wins
assert.equal(r.resolve({ overlayId: 2, windows: W([0, 1], [1, 2]), exists: ex(0, 1, 2) }), 2);
// user focuses window v1 -> window wins
assert.equal(r.resolve({ overlayId: 2, windows: W([0, 1], [1, 5]), exists: ex(0, 1, 2) }), 1);
// RTS selection takes over, then vehicle overlay takes back
assert.equal(r.resolve({ overlayId: 2, windows: W([1, 5]), rtsSig: '7|', exists: ex(1, 2) }), null);
assert.equal(r.resolve({ overlayId: 0, windows: W([1, 5]), rtsSig: '7|', exists: ex(0, 1) }), 0);
// sold: falls back to remaining valid window
assert.equal(r.resolve({ overlayId: 0, windows: W([1, 5]), rtsSig: '', exists: ex(1) }), 1);
assert.equal(r.resolve({ overlayId: null, windows: [], exists: ex() }), null);

const v = { id: 0, kind: 'road', speed: 40 * KMH_TO_TILES_PER_TICK, orders: [], x: 1, y: 1 };
const snap = selectHudSnapshot({ state: { vehicles: [v], history10k: { enabled: true }, settings: {}, map: {} } }, { selectedVehicleId: 0 });
assert.equal(snap.orders?.speedText, '40 km/h');
console.log('fleet selection tests ok');
