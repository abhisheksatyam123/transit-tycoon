const root = process.argv[2];
const { Game } = await import(root + '/js/simulation/game.js');
const { createHash } = await import('node:crypto');
const sha = (s) => createHash('sha256').update(s).digest('hex');
console.log('seed7 serialize', sha(Game.create({ seed: 7 }).serialize()));
console.log('seed1 serialize', sha(Game.create({ seed: 1 }).serialize()));
const g = Game.create({ seed: 1 }); g.stepDays(60);
console.log('seed1 60d state16', sha(JSON.stringify(g.state)).slice(0, 16));
