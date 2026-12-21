// Atlas version pinning: rects+PNG must come from same version (stale-cache regression).
import { expect, test } from 'bun:test';
import * as G from '../../js/renderer/glbUnits.js';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

test('atlasRevisionFor: revision wins, bytes fallback, null otherwise', () => {
  expect(G.atlasRevisionFor({ atlasRevision: 'abc123', bytes: 99 })).toBe('abc123');
  expect(G.atlasRevisionFor({ bytes: 2271098 })).toBe('bytes-2271098');
  expect(G.atlasRevisionFor({ bytes: 0 })).toBeNull();
  expect(G.atlasRevisionFor({})).toBeNull();
  expect(G.atlasRevisionFor(null)).toBeNull();
  expect(G.atlasRevisionFor(undefined)).toBeNull();
});

test('versionedAtlasUrl sets ?v= and leaves unversioned untouched', () => {
  const u = new URL('https://x/assets/glb/characters/stone_age_chief/atlas.png');
  expect(G.versionedAtlasUrl(u, '3729bd3ea6c66cd1').href).toContain('atlas.png?v=3729bd3ea6c66cd1');
  expect(G.versionedAtlasUrl(u, null)).toBe(u);
  expect(G.versionedAtlasUrl(u, '')).toBe(u);
});

test('chief + spearman + shaman + farmer + clubman index entries: mandatory atlasRevision matches PNG digest', () => {
  const idx = JSON.parse(readFileSync(new URL('../../assets/glb/index.json', import.meta.url).pathname, 'utf8'));
  for (const key of ['characters/stone_age_chief', 'characters/spearman', 'characters/stone_age_shaman', 'characters/villager_stone_age_male', 'characters/clubman']) {
    const e = idx.entries[key];
    const rev = G.atlasRevisionFor(e);
    expect(rev).toBeTruthy();
    expect(e.atlasRevision).toMatch(/^[0-9a-f]{16}$/);
    const png = readFileSync(new URL('../../assets/glb/' + e.dir + 'atlas.png', import.meta.url));
    expect(e.atlasRevision).toBe(createHash('sha256').update(png).digest('hex').slice(0, 16));
    expect(e.bytes).toBe(png.length);
    const url = G.versionedAtlasUrl(new URL(e.dir + 'atlas.png', 'http://test/assets/glb/index.json'), rev);
    expect(url.searchParams.get('v')).toBe(rev);
  }
});

test('cache mode: only 16-hex content revision uses default caching; bytes- revalidates', () => {
  const base = 'http://t/assets/glb/characters/stone_age_chief/atlas.png';
  expect(G.atlasCacheMode(new URL(base))).toBe('no-cache');
  expect(G.atlasCacheMode(new URL(base + '?v=bytes-2287106'))).toBe('no-cache');
  expect(G.atlasCacheMode(new URL(base + '?v=3729bd3ea6c66cd1'))).toBe('default');
  expect(G.atlasCacheMode(new URL(base + '?v=XYZ'))).toBe('no-cache');
});
