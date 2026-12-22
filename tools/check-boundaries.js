// Import boundaries, determinism, import cycles and unreachable files. Folders: tools/checks/config.js.
// Existing violations: tools/checks/boundaries-allow.txt (shrink only). Cycles: tools/checks/cycles-allow.txt.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parseAst } from 'vite';
import { LAYERS, FORBIDDEN, DETERMINISTIC, SCAN, ENTRY_DIRS, MUST_BE_REACHED } from './checks/config.js';
import { root, sources } from './checks/files.js';
import { add, ratchet } from './checks/ratchet.js';

const DOM = new Set(('window document navigator location history screen localStorage sessionStorage indexedDB ' +
  'requestAnimationFrame cancelAnimationFrame addEventListener removeEventListener getComputedStyle matchMedia ' +
  'devicePixelRatio innerWidth innerHeight alert confirm prompt Image Audio AudioContext HTMLElement ' +
  'HTMLCanvasElement HTMLImageElement Element Node DOMParser XMLHttpRequest OffscreenCanvas ImageData ' +
  'createImageBitmap Path2D self').split(' '));
const CLOCK = new Set(['Math.random', 'Date.now', 'performance.now']);

const files = sources(SCAN);
const known = new Set(files);
const inDir = (f, p) => (p.endsWith('/') ? f.startsWith(p) : f === p);
const layerOf = (f) => Object.keys(LAYERS).find((l) => LAYERS[l].some((p) => inDir(f, p)));
const edges = new Map(files.map((f) => [f, []])); // [{to, line, lazy}]
const found = new Map();
const hard = [];

const lineAt = (s, pos) => s.slice(0, pos).split('\n').length;

/** `spec` as a repo path, or null when it is not a local source file reference. */
function resolveSpec(from, spec, relative) {
  const clean = spec.split(/[?#]/)[0];
  if (/^[a-z]+:/i.test(clean) || !/\.(js|mjs|ts)$/.test(clean)) return null;
  if (clean.startsWith('/')) return clean.slice(1);
  if (!clean.startsWith('.') && !relative) return null; // package name
  return posix.normalize(posix.join(posix.dirname(from), clean));
}

function link(from, spec, line, lazy, relative = from.endsWith('.html')) {
  const to = resolveSpec(from, spec, relative);
  if (!to) return;
  if (known.has(to)) { if (to !== from) edges.get(from).push({ to, line, lazy }); }
  else if (from.startsWith('js/')) hard.push(`MISSING FILE ${from}:${line} -> ${spec}`);
}

const literal = (n) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value
  : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : null);

/** Names bound anywhere in a function (or module) body, not looking into nested functions. */
function bindings(fn) {
  const names = new Set();
  const pattern = (p) => {
    if (!p) return;
    if (p.type === 'Identifier') names.add(p.name);
    else if (p.type === 'ObjectPattern') p.properties.forEach((x) => pattern(x.value || x.argument));
    else if (p.type === 'ArrayPattern') p.elements.forEach(pattern);
    else pattern(p.left || p.argument);
  };
  (fn.params || []).forEach(pattern);
  pattern(fn.id);
  const walk = (n) => {
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (!n || typeof n.type !== 'string') return;
    if (n.type.includes('Function')) { if (n.type === 'FunctionDeclaration') pattern(n.id); return; }
    if (n.type === 'VariableDeclarator' || n.type === 'ClassDeclaration') pattern(n.id);
    if (n.type === 'CatchClause') pattern(n.param);
    if (/^Import.*Specifier$/.test(n.type)) pattern(n.local);
    for (const k in n) if (typeof n[k] === 'object') walk(n[k]);
  };
  walk(fn.type === 'Program' ? fn.body : [fn.body]);
  return names;
}

function scanModule(file, src) {
  let ast;
  try { ast = parseAst(src, { lang: file.endsWith('.ts') ? 'ts' : 'js' }, file); } catch (e) {
    hard.push(`SYNTAX ${file}: ${String(e.message).split('\n')[0]}`);
    return;
  }
  const pure = DETERMINISTIC.includes(layerOf(file));
  const report = (name, pos) => add(found, `global ${file} ${name}`, `${file}:${lineAt(src, pos)}`);
  const walk = (n, scope, parent, key) => {
    if (Array.isArray(n)) { for (const c of n) walk(c, scope, parent, key); return; }
    if (!n || typeof n.type !== 'string' || n.type.startsWith('TS')) return;
    if (n.type.includes('Function')) scope = new Set([...scope, ...bindings(n)]);
    const spec = n.source ? literal(n.source) : null;
    if (/^(ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration)$/.test(n.type) && spec != null) link(file, spec, lineAt(src, n.start), false);
    if (n.type === 'ImportExpression') {
      if (spec != null) link(file, spec, lineAt(src, n.start), true);
      else if (file.startsWith('js/')) hard.push(`UNANALYSABLE import() ${file}:${lineAt(src, n.start)}: use a string literal`);
    }
    if (n.type === 'NewExpression') {
      // new URL('./x.js', import.meta.url) and new Worker('x.js')
      const [a, b] = n.arguments;
      const arg = literal(a);
      const fromMeta = n.callee.name === 'URL' && b?.type === 'MemberExpression' && b.object.type === 'MetaProperty';
      if (arg != null && (fromMeta || /^(Shared)?Worker$/.test(n.callee.name))) link(file, arg, lineAt(src, n.start), true, true);
    }
    if (pure) {
      if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier') {
        const obj = n.object.name, prop = n.property.name;
        if (obj === 'globalThis') { if (DOM.has(prop)) report(prop, n.start); }
        else if (CLOCK.has(`${obj}.${prop}`) && !scope.has(obj)) report(`${obj}.${prop}`, n.start);
      }
      if (n.type === 'Identifier' && DOM.has(n.name) && !scope.has(n.name)) {
        const isName = (key === 'property' && parent.type === 'MemberExpression' && !parent.computed)
          || (key === 'key' && !parent.computed && !parent.shorthand) || key === 'label' || key === 'exported' || key === 'imported';
        if (!isName) report(n.name, n.start);
      }
    }
    for (const k in n) if (n[k] && typeof n[k] === 'object') walk(n[k], scope, n, k);
  };
  walk(ast, bindings(ast), null, '');
}

for (const file of files) {
  const src = readFileSync(join(root, file), 'utf8');
  if (!file.endsWith('.html')) { scanModule(file, src); continue; }
  for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bsrc\s*=\s*)["']([^"']+)["']/g)) link(file, m[1], lineAt(src, m.index), false, true);
}

// Boundaries (lazy and worker references count).
for (const [from, list] of edges) {
  const a = layerOf(from);
  for (const { to, line } of list) {
    if (FORBIDDEN.some((r) => r.from.includes(a) && r.to.includes(layerOf(to)))) add(found, `import ${from} -> ${to}`, `${from}:${line}`);
  }
}

// Unreachable files.
const reached = new Set(files.filter((f) => f.endsWith('.html') || ENTRY_DIRS.some((d) => inDir(f, d))));
const queue = [...reached];
while (queue.length) for (const { to } of edges.get(queue.pop())) if (!reached.has(to)) { reached.add(to); queue.push(to); }
for (const f of files) if (!reached.has(f) && MUST_BE_REACHED.some((d) => f.startsWith(d))) add(found, `unreached ${f}`, f);

// Cycles among static imports under js/: every import inside a strongly connected group is listed, so a new one fails.
const cyclic = new Map();
{
  const next = (v) => edges.get(v).filter((e) => !e.lazy && e.to.startsWith('js/'));
  const index = new Map(), low = new Map(), stack = [], on = new Set();
  let n = 0;
  const visit = (v) => {
    index.set(v, n); low.set(v, n++); stack.push(v); on.add(v);
    for (const { to } of next(v)) {
      if (!index.has(to)) { visit(to); low.set(v, Math.min(low.get(v), low.get(to))); }
      else if (on.has(to)) low.set(v, Math.min(low.get(v), index.get(to)));
    }
    if (low.get(v) !== index.get(v)) return;
    const group = new Set();
    let w;
    do { w = stack.pop(); on.delete(w); group.add(w); } while (w !== v);
    if (group.size < 2) return;
    for (const a of group) {
      const seen = new Set();
      for (const { to, line } of next(a)) if (group.has(to) && !seen.has(to)) { seen.add(to); add(cyclic, `cycle ${a} -> ${to}`, `${a}:${line}`); }
    }
  };
  for (const f of files) if (f.startsWith('js/') && !index.has(f)) visit(f);
}

const main = ratchet(join(root, 'tools/checks/boundaries-allow.txt'), 'Known boundary violations', found);
const cycles = ratchet(join(root, 'tools/checks/cycles-allow.txt'), 'Imports that are part of an existing import cycle', cyclic);
const errors = [...hard, ...main.errors, ...cycles.errors];
for (const e of errors) console.log(e);
console.log(errors.length ? `boundaries FAIL: ${errors.length} problems`
  : `boundaries OK: ${files.length} files, ${main.allowed} allowed violations, ${cycles.allowed} allowed cyclic imports`);
process.exit(errors.length ? 1 : 0);
