// Preloaded for every `bun test` run (bunfig.toml): the suite exercises every system, so all project
// feature flags (js/config/features.js) are on here. tests/features.test.js checks the shipped defaults.
import { DEFAULT_FEATURES, setFeatures } from '../../js/config/features.js';

// steepLand stays off: the classic 1-level terraform rule is the baseline; tests/h3Steep.test.js turns it on.
setFeatures(Object.fromEntries(Object.keys(DEFAULT_FEATURES).map((k) => [k, k !== 'steepLand'])));
