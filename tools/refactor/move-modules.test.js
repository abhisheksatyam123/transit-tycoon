import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatPathRegex, main, makeContext, parsePathRegex, pushHistory, rewriteFile, validateMap } from './move-modules.mjs';

const FILES = ['index.html', 'js/main.js', 'js/sim/a.js', 'js/sim/b.js', 'js/sim/w.js', 'js/ui/x.js', 'css/a.css', 'img/p.png',
  'tools/tests/t.mjs', 'tools/tests/goldens/g.json', 'docs/d.md'];
const MOVES = {
  'js/sim/a.js': 'js/sim/g1/a.js', 'js/sim/w.js': 'js/sim/g2/w.js', 'css/a.css': 'css/deep/a.css',
  'tools/tests/t.mjs': 'tests/t.mjs', 'tools/tests/goldens/g.json': 'tests/goldens/g.json',
};
const ctx = makeContext({ files: new Set(FILES), moves: new Map(Object.entries(MOVES)) });
const run = (file, src) => rewriteFile(ctx, file, src);
const expectRewrite = (file, src, want) => expect(run(file, src).content).toBe(want);

describe('specifiers', () => {
  test('imports, exports and dynamic import keep quotes and formatting', () => {
    expectRewrite('js/sim/b.js',
      `import {  q } from "./a.js";\nimport './w.js';\nexport * from './a.js';\nconst m = await import(\`./a.js\`);\n`,
      `import {  q } from "./g1/a.js";\nimport './g2/w.js';\nexport * from './g1/a.js';\nconst m = await import(\`./g1/a.js\`);\n`);
  });
  test('a moved file rebases its own imports, also to files that stay', () => {
    expectRewrite('js/sim/a.js', `import b from './b.js';\nimport w from './w.js';\nimport x from '../ui/x.js?worker&url';\n`,
      `import b from '../b.js';\nimport w from '../g2/w.js';\nimport x from '../../ui/x.js?worker&url';\n`);
  });
  test('new URL and Worker', () => {
    expectRewrite('js/sim/b.js', `new Worker(new URL('./w.js', import.meta.url));\nnew Worker('js/sim/w.js');\n`,
      `new Worker(new URL('./g2/w.js', import.meta.url));\nnew Worker('js/sim/g2/w.js');\n`);
    expectRewrite('js/sim/a.js', `new URL('../../img/p.png', import.meta.url);\n`, `new URL('../../../img/p.png', import.meta.url);\n`);
  });
  test('computed specifiers are reported, and block when relative in a moved file', () => {
    expect(run('js/sim/b.js', 'import(`./${n}.js`);').notes[0].level).toBe('computed');
    expect(run('js/sim/a.js', 'import(`./${n}.js`);').notes[0].level).toBe('blocker');
    expect(run('js/sim/b.js', 'new URL(name, import.meta.url);').notes[0].level).toBe('computed');
  });
  test('comments: JSDoc import types and @see/@link', () => {
    expectRewrite('js/sim/b.js', `/** @param {import('./a.js').T} t @see ./w.js {@link ./a.js} */\n// héllo 🚀 ./a.js.\n`,
      `/** @param {import('./g1/a.js').T} t @see ./g2/w.js {@link ./g1/a.js} */\n// héllo 🚀 ./g1/a.js.\n`);
  });
  test('paths built from import.meta keep their target when the file changes depth', () => {
    expectRewrite('tools/tests/t.mjs',
      `const root = path.resolve(import.meta.dir, '../..');\nconst js = path.join(root, 'js');\nconst s = path.resolve(import.meta.dir, '../../js/sim');\nconst g = path.join(import.meta.dir, 'goldens/g.json');\nawait import('../../js/sim/a.js');\n`,
      `const root = path.resolve(import.meta.dir, '..');\nconst js = path.join(root, 'js');\nconst s = path.resolve(import.meta.dir, '../js/sim');\nconst g = path.join(import.meta.dir, 'goldens/g.json');\nawait import('../js/sim/g1/a.js');\n`);
  });
});

describe('other files', () => {
  test('HTML tags and inline modules', () => {
    expectRewrite('index.html',
      `<link rel="stylesheet" href="css/a.css">\n<script type="module" src="./js/sim/a.js"></script>\n<script type="module">\n  import './js/sim/w.js';\n</script>\n<!-- <script src="x.js"> -->\n`,
      `<link rel="stylesheet" href="css/deep/a.css">\n<script type="module" src="./js/sim/g1/a.js"></script>\n<script type="module">\n  import './js/sim/g2/w.js';\n</script>\n<!-- <script src="x.js"> -->\n`);
  });
  test('CSS urls', () => expectRewrite('css/a.css', `a { b: url("../img/p.png") }`, `a { b: url("../../img/p.png") }`));
  test('full paths are rewritten, bare and partial names only listed', () => {
    const r = run('docs/d.md', 'See `js/sim/a.js:12`, [w](../js/sim/w.js), sim/a.js and a.js:293. Run bun tools/tests/t.mjs.\n');
    expect(r.content).toBe('See `js/sim/g1/a.js:12`, [w](../js/sim/g2/w.js), sim/a.js and a.js:293. Run bun tests/t.mjs.\n');
    expect(r.notes.filter((n) => n.level === 'mention').map((n) => n.msg.split(' ')[0])).toEqual(['sim/a.js', 'a.js']);
  });
  test('dated log lines, and folders that would become a plain word, are left', () => {
    expectRewrite('docs/d.md', '- 2026-12-01 moved js/sim/a.js\nin tools/tests, or tools/tests/ \n', '- 2026-12-01 moved js/sim/a.js\nin tools/tests, or tests/ \n');
  });
});

describe('path regexes and module tables', () => {
  const src = 'f({ filter: /[\\\\/]sim[\\\\/]a\\.js$/ });';
  test('a path regex keeps matching the old path', () => {
    const out = run('js/sim/b.js', src).content;
    const re = new RegExp(out.slice(out.indexOf('/') + 1, out.lastIndexOf('/')));
    expect(re.test('/r/js/sim/a.js') && re.test('/r/js/sim/g1/a.js')).toBe(true);
    const back = makeContext({ files: new Set(['js/sim/g1/a.js']), moves: new Map([['js/sim/g1/a.js', 'js/sim/a.js']]) });
    expect(rewriteFile(back, 'js/sim/b.js', out).content).toBe(src);
  });
  test('the sim-scenarios module table falls back to the old place, and reverses exactly', () => {
    const loader = "async function loadSim(jsDir) {\n  const load = (f) => import(path.join(jsDir, f));\n  return ['sim/a.js'].map(load);\n}\n";
    const there = run('tools/tests/t.mjs', loader).content;
    expect(there).toContain('const MOVED_FROM = {"sim/g1/a.js":["sim/a.js"]};');
    expect(there).toContain("['sim/g1/a.js'].map(load)");
    expect(there).toContain('.find(fs.existsSync)');
    const files = new Set(['js/sim/g1/a.js', 'tests/t.mjs']);
    expect(rewriteFile(makeContext({ files }), 'tests/t.mjs', there).content).toBe(there);
    const back = makeContext({ files, moves: new Map([['js/sim/g1/a.js', 'js/sim/a.js']]) });
    expect(rewriteFile(back, 'tests/t.mjs', there).content).toBe(loader);
  });
  test('helpers', () => {
    expect(parsePathRegex(formatPathRegex(['a/b.js', 'b.js']))).toEqual(['a/b.js', 'b.js']);
    expect(parsePathRegex('\\.js$')).toBeNull();
    expect(pushHistory(['b', 'a'], 'a')).toEqual(['a']);
  });
});

test('validateMap rejects bad maps and accepts already moved entries', () => {
  const t = new Set(['a.js', 'b.js', 'd/c.js']);
  const errs = (m) => validateMap(m, t).errors.length;
  expect(errs({ 'nope.js': 'x.js' })).toBeGreaterThan(0);
  expect(errs({ 'a.js': '../x.js' })).toBeGreaterThan(0);
  expect(errs({ 'a.js': 'b.js' })).toBeGreaterThan(0);
  expect(errs({ 'a.js': 'x.js', 'b.js': 'x.js' })).toBeGreaterThan(0);
  expect(errs({ 'a.js': 'd' })).toBeGreaterThan(0);
  expect(errs({ 'a.js': 'b.js', 'b.js': 'a.js' })).toBe(0);
  expect(validateMap({ 'old.js': 'a.js' }, t).aliases.get('old.js')).toBe('a.js');
});

test('end to end: dry run, move with a swap, run again, reverse', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'move-modules-'));
  try {
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'utf8' }).trim();
    const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
    write('js/a.js', "import './b.js';\nexport const a = 1;\n");
    write('js/b.js', 'export const b = 2;\n');
    write('js/c.js', "import { a } from './a.js';\n");
    git('init', '-q'); git('add', '.'); git('commit', '-qm', 'x');
    const before = git('write-tree');
    const map = path.join(dir, '.map.json'), back = path.join(dir, '.back.json');
    const go = (m, ...more) => main([m, '--root', dir, ...more]);
    fs.writeFileSync(map, JSON.stringify({ 'js/a.js': 'js/n/a.js' }));
    fs.writeFileSync(back, JSON.stringify({ 'js/n/a.js': 'js/a.js' }));
    expect(go(map, '--dry-run')).toBe(0);
    expect(git('write-tree')).toBe(before);
    expect(go(map)).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'js/c.js'), 'utf8')).toBe("import { a } from './n/a.js';\n");
    git('add', 'js'); git('commit', '-qm', 'moved');
    // A file merged in later still imports the old path.
    write('js/late.js', "import './a.js';\n"); git('add', 'js'); git('commit', '-qm', 'late');
    expect(go(map)).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'js/late.js'), 'utf8')).toBe("import './n/a.js';\n");
    git('commit', '-qam', 'late fixed'); git('rm', '-q', 'js/late.js'); git('commit', '-qm', 'drop');
    expect(go(back)).toBe(0);
    expect(git('write-tree')).toBe(before);
    git('commit', '-qm', 'back');
    fs.writeFileSync(map, JSON.stringify({ 'js/a.js': 'js/b.js', 'js/b.js': 'js/a.js' }));
    expect(go(map)).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'js/c.js'), 'utf8')).toBe("import { a } from './b.js';\n");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
