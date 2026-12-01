// Preloaded for every `bun test` run (bunfig.toml): the suite exercises every system, so all project
// feature flags (js/config/features.js) are on here. tests/features.test.js checks the shipped defaults.
import { DEFAULT_FEATURES, setFeatures } from '../../js/config/features.js';

setFeatures(Object.fromEntries(Object.keys(DEFAULT_FEATURES).map((k) => [k, true])));
