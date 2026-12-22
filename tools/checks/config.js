// Folder names used by check-boundaries.js and check-size.js. When files move, edit only this.
export const LAYERS = {
  simulation: ['js/simulation/'],
  config: ['js/config/'],
  ui: ['js/ui/'],
  renderer: ['js/renderer/'],
  gpu2d: ['js/gpu2d/'],
  input: ['js/input/'],
  audio: ['js/audio/'],
  net: ['js/net/'],
  main: ['js/main.js'],
  workers: ['js/workers/', 'js/simworker/'],
};

export const FORBIDDEN = [
  { from: ['simulation', 'config'], to: ['ui', 'renderer', 'gpu2d', 'input', 'audio', 'net', 'main', 'workers'] },
  { from: ['renderer', 'gpu2d'], to: ['ui', 'input', 'audio', 'main'] },
  { from: ['workers'], to: ['ui', 'input', 'audio', 'main'] },
];

/** Layers that must not touch the DOM, Math.random or the clock. */
export const DETERMINISTIC = ['simulation'];

/** Files scanned for imports. */
export const SCAN = ['js', 'tools', 'tests', 'server', 'assets', 'index.html', 'server.js', 'vite.config.ts'];
/** A file is alive when one of these reaches it (besides index.html and every .html viewer). */
export const ENTRY_DIRS = ['tools/', 'tests/', 'server/', 'server.js', 'vite.config.ts'];
/** Every .js file under these must be reachable. */
export const MUST_BE_REACHED = ['js/', 'assets/'];

export const SIZE_LIMIT = 1000;
/** Art and data tables, left out of the size report. */
export const SIZE_EXEMPT = [/\/canvasArt\//, /^js\/renderer\/(sprites|pack|models)\//, /^js\/config\//, /Art\.js$/, /Models\.js$/];
