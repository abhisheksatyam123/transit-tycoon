// Focused bridge rendering regression: bun tools/test-bridge-rendering.mjs
import assert from 'node:assert/strict';
import { bridgeFamily, deckMask, straightAxis, bridgeDeckHalfWidth } from '../js/renderer/sprites/bridgeVector.js';

assert.equal(bridgeFamily('wooden'), 'timber');
assert.deepEqual(straightAxis(deckMask({ road: 5, bridgeDeck: 1, overBridge: 'road' })), [0, 1]);
assert.deepEqual(straightAxis(deckMask({ road: 10, bridgeDeck: 1, overBridge: 'road' })), [1, 0]);
assert.equal(straightAxis(3), null);
assert.ok(bridgeDeckHalfWidth({ road: 5, bridgeDeck: 1, overBridge: 'road' }) > 0);
console.log('bridge rendering tests ok');
