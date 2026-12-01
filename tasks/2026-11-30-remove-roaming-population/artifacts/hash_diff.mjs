// usage: bun hash_diff.mjs <repoRoot>  -> prints sha of serialized seed-1 world and top-level keys
const root = process.argv[2];
const { Game } = await import(root + '/js/simulation/game.js');
const { createHash } = await import('node:crypto');
const g = Game.create({ seed: 1 });
const txt = g.serialize();
const o = JSON.parse(txt);
console.log(createHash('sha256').update(txt).digest('hex').slice(0, 16), 'keys=' + Object.keys(o).length, 'hasTraffic=' + ('traffic' in o));
const pruned = JSON.stringify(o, (k, v) => (k === 'traffic' ? undefined : v));
console.log('pruned-traffic sha=' + createHash('sha256').update(pruned).digest('hex').slice(0, 16));
