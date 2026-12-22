// Verifies every .js/.mjs file parses and every relative ES import resolves to a file that exports the used names:
// static and default imports, `export ... from`, dynamic import() destructuring and members, namespace members.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { bindings, literal, parse, patternNames } from './checks/ast.js';

const root = resolve(import.meta.dir, '..');
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    if (f === 'node_modules' || f === 'tasks' || f === 'dist' || f === 'dist-vite' || f.startsWith('.')) continue;
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|mjs)$/.test(p)) files.push(p);
  }
})(root);

const cache = new Map();
const astOf = (p) => {
  if (!cache.has(p)) {
    try { cache.set(p, { ast: parse(p, readFileSync(p, 'utf8')) }); } catch (e) { cache.set(p, { error: String(e.message).split('\n')[0] }); }
  }
  return cache.get(p);
};
const nameOf = (n) => n.name ?? n.value;
const target = (from, spec) => (spec?.startsWith('.') ? resolve(dirname(from), spec.split(/[?#]/)[0]) : null);

/** Exported names of a source file, or null when they cannot be known. */
function exportsOf(p, seen = new Set()) {
  if (!/\.(js|mjs|ts)$/.test(p) || !existsSync(p)) return null;
  const { ast } = astOf(p);
  if (!ast) return null;
  seen.add(p);
  const names = new Set();
  for (const n of ast.body) {
    if (n.type === 'ExportDefaultDeclaration') names.add('default');
    else if (n.type === 'ExportNamedDeclaration') {
      for (const s of n.specifiers) names.add(nameOf(s.exported));
      for (const d of n.declaration?.declarations ?? []) for (const x of patternNames(d.id)) names.add(x);
      if (n.declaration?.id) names.add(n.declaration.id.name);
    } else if (n.type === 'ExportAllDeclaration') {
      if (n.exported) { names.add(nameOf(n.exported)); continue; }
      const t = target(p, literal(n.source));
      if (!t) return null;
      if (seen.has(t)) continue;
      const inner = exportsOf(t, seen);
      if (!inner) return null;
      for (const x of inner) if (x !== 'default') names.add(x);
    }
  }
  return names;
}

let bad = 0;
const fail = (msg) => { console.log(msg); bad++; };

for (const f of files) {
  const { ast, error } = astOf(f);
  const rf = relative(root, f);
  if (error) { fail(`SYNTAX ${rf}: ${error}`); continue; }
  const resolved = (spec) => {
    const t = target(f, spec);
    if (t && !existsSync(t)) { fail(`MISSING FILE ${rf} -> ${spec}`); return null; }
    return t;
  };
  const need = (spec, t, name) => {
    const names = t && exportsOf(t);
    if (names && !names.has(name)) fail(`MISSING EXPORT ${rf}: '${name}' from ${spec}`);
  };
  const needKeys = (spec, t, pattern) => {
    if (pattern?.type !== 'ObjectPattern') return;
    for (const p of pattern.properties) {
      const name = p.type === 'Property' ? (p.computed ? literal(p.key) : nameOf(p.key)) : null;
      if (name != null) need(spec, t, name);
    }
  };

  const namespaces = new Map(); // local name -> { spec, t }
  for (const n of ast.body) {
    if (n.type !== 'ImportDeclaration') continue;
    const spec = literal(n.source), t = resolved(spec);
    for (const s of n.specifiers) {
      if (s.type === 'ImportNamespaceSpecifier') namespaces.set(s.local.name, { spec, t });
      else need(spec, t, s.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(s.imported));
    }
  }

  /** `import('x')` with a literal, or null. */
  const dynamic = (n) => (n?.type === 'ImportExpression' && literal(n.source) != null ? literal(n.source) : null);
  const awaited = (n) => (n?.type === 'AwaitExpression' ? dynamic(n.argument) : null);
  const member = (n) => (n.computed ? literal(n.property) : n.property.name);

  const walk = (n, shadowed) => {
    if (Array.isArray(n)) { for (const c of n) walk(c, shadowed); return; }
    if (!n || typeof n.type !== 'string') return;
    if (n.type.includes('Function')) shadowed = new Set([...shadowed, ...bindings(n)]);
    const ns = (x) => (x?.type === 'Identifier' && !shadowed.has(x.name) ? namespaces.get(x.name) : undefined);
    if (n.type === 'ImportExpression' && dynamic(n) != null) resolved(dynamic(n));
    if ((n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') && n.source) {
      const spec = literal(n.source), t = resolved(spec);
      for (const s of n.specifiers ?? []) need(spec, t, nameOf(s.local));
    }
    if (n.type === 'VariableDeclarator') {
      const spec = awaited(n.init);
      if (spec != null) needKeys(spec, target(f, spec), n.id);
      const space = ns(n.init);
      if (space) needKeys(space.spec, space.t, n.id);
    }
    if (n.type === 'MemberExpression' && member(n) != null) {
      const spec = awaited(n.object);
      if (spec != null) need(spec, target(f, spec), member(n));
      const space = ns(n.object);
      if (space) need(space.spec, space.t, member(n));
    }
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && member(n.callee) === 'then') {
      const spec = dynamic(n.callee.object);
      if (spec != null) needKeys(spec, target(f, spec), n.arguments[0]?.params?.[0]);
    }
    for (const k in n) if (n[k] && typeof n[k] === 'object') walk(n[k], shadowed);
  };
  walk(ast, new Set());
}
console.log(bad ? `${bad} problems` : `OK: ${files.length} files`);
process.exit(bad ? 1 : 0);
