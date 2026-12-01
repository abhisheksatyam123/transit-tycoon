// throwaway: day-0 Moscow real-world comparison (no simulation steps)
import '../../../js/simulation/scenarios/moscowData.js';
import { Game } from '../../../js/simulation/game.js';
import { compareToReal, formatComparison } from '../../../tools/moscow/realCompare.js';
import { MOSCOW_TILE_M } from '../../../js/config/maps/moscowMeta.js';
const g = Game.create({ scenario: 'moscow', seed: 1 });
