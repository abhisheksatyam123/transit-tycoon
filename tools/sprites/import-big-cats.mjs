#!/usr/bin/env bun
// Legacy command: unlike extract-animations, this explicitly publishes to the game.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractSheets } from './extract-animations.mjs';
import { packAndWrite } from './import-sheet-unit.mjs';
import template from './examples/lion.json' with { type: 'json' };

// UUID prefixes in clip order. The two striped variants differ in build.
const sources = {
  lion:    ['31CCC2CB', '22DCECF1', '206EC000', '3C5397D8', '890FCB7D'],
  lioness: ['04762870', '4BB6F91F', '84D1C2C1', '7B39C675', 'EADA0A33'],
  tiger:   ['106143DE', '72ABC5D7', '0E534CD7', '344BE8D3', 'CC8DC416'],
  tigress: ['348A6488', '2554E8FA', '4C80D8FA', 'EF425C3B', '5A9DB281'],
};
const [input = path.join(os.homedir(), 'Downloads'), verify] = process.argv.slice(2);
if (input === '--help') {
  console.log('bun tools/sprites/import-big-cats.mjs [source-directory [verification-directory]]');
  process.exit(0);
}
const files = fs.readdirSync(input);
for (const [id, prefixes] of Object.entries(sources)) {
  const config = structuredClone(template);
  config.id = id;
  for (const [i, clip] of Object.values(config.clips).entries()) {
    const matches = files.filter(f => f.startsWith(prefixes[i] + '-') && f.endsWith('.png'));
    if (matches.length !== 1) throw new Error('Expected exactly one source for ' + prefixes[i] + ' in ' + input);
    clip.source = matches[0];
  }
  const { items, clips } = extractSheets(config, input);
  packAndWrite(items, Object.keys(clips), clips, {
    out: 'assets/sprites/characters/' + id, index: 'assets/sprites/index.json', era: 'stone_age',
    framesPerRow: 8, verify: verify && path.join(verify, id + '-frames.png'),
  }, { id, role: id, figurePx: 64, pxPerUnit: 64 });
}
