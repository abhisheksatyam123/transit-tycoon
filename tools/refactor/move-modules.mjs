#!/usr/bin/env bun
/**
 * Move many files of this repo at once and rewrite every reference to them.
 *
 *   bun tools/refactor/move-modules.mjs <map.json> [--dry-run] [--report out.json] [--root dir]
 *                                       [--allow-dirty] [--allow-blockers]
 *
 * map.json: {"old/path.js": "new/path.js", ...}, repo-relative, files only.
 *
 * Rewritten (only the path text changes):
 *  - import/export from, side-effect and dynamic import(), TS import types
 *  - new URL(lit, import.meta.url), new Worker(lit), importScripts/addModule
 *  - path.resolve/join(<dir derived from import.meta>, literals)
 *  - comments: import('./x').T, @see/@link and other ./ ../ paths
 *  - HTML src/href and inline scripts, CSS url()/@import, Markdown links
 *  - any text naming a moved file (or a wholly moved folder) by its full repo path
 *  - path regexes such as /[\\/]simulation[\\/]civUnits\.js$/, and the module table of
 *    tools/tests/sim-scenarios.mjs: both keep the earlier paths, because sim-digest.mjs loads old trees
 * Listed for review, never guessed: bare or partial file names, computed specifiers, import.meta.glob,
 * directory prefixes and globs, directory scans.
 *
 * Entries whose source is gone and target exists count as already moved: run it again after a merge
 * and references to old paths are rewritten. docs/decisions, dated log lines, goldens and this
 * folder are never edited.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'rolldown/utils';

const P = path.posix;
const CODE = /\.(js|mjs|cjs|ts|mts|jsx|tsx)$/;
const TEXT = /\.(js|mjs|cjs|ts|mts|jsx|tsx|md|html|css|json|sh|py|txt|yml|yaml|toml|service|conf)$|(^|\/)\.(gitignore|gitattributes)$/;
const SKIP = /^(docs\/decisions\/|tools\/refactor\/|bun\.lock$)|(^|\/)(CHANGELOG[^/]*|[^/]*\d{4}-\d{2}-\d{2}[^/]*)$|(^|\/)goldens\//;
const EXTS = ['', '.js', '.mjs', '.ts', '.d.ts', '/index.js'];
const dirOf = (f) => (P.dirname(f) === '.' ? '' : P.dirname(f));
const join = (...a) => { const r = P.join(...a); return r === '.' ? '' : r.replace(/\/$/, ''); };
const outside = (p) => p === '..' || p.startsWith('../') || p.startsWith('/');

/* ---------------------------------------------------------------- the map */

/**
 * @param {Record<string,string>} map
 * @param {Set<string>} tracked repo-relative paths under git
 * @param {(p:string)=>boolean} [exists] anything on disk at p (tracked or not)
 */
export function validateMap(map, tracked, exists = (p) => tracked.has(p)) {
  const errors = [], moves = new Map(), aliases = new Map(), targets = new Map();
  if (!map || typeof map !== 'object' || Array.isArray(map)) return { errors: ['map must be a JSON object'], moves, aliases };
  for (const [from, to] of Object.entries(map)) {
    let bad = false;
    for (const p of [from, to]) {
      if (typeof p !== 'string' || !p || p !== P.normalize(p) || outside(p) || p.endsWith('/') || p.includes('\\')
        || /(^|\/)(\.git|node_modules)(\/|$)/.test(p)) { errors.push(`not a clean repo-relative file path: ${JSON.stringify(p)} (from ${from})`); bad = true; }
    }
    if (bad || from === to) continue;
    const low = to.toLowerCase();
    if (targets.has(low)) errors.push(`two files map to ${to}: ${targets.get(low)} and ${from}`);
    targets.set(low, from);
    if (tracked.has(from)) moves.set(from, to);
    else if (tracked.has(to) && !exists(from)) aliases.set(from, to);
    else errors.push(`source is not a tracked file: ${from}`);
  }
  const dirs = new Set();
  for (const f of tracked) if (!moves.has(f)) for (let d = dirOf(f); d; d = dirOf(d)) dirs.add(d);
  for (const to of moves.values()) for (let d = dirOf(to); d; d = dirOf(d)) dirs.add(d);
  for (const [from, to] of moves) {
    if (exists(to) && !moves.has(to)) errors.push(`target already exists: ${to} (from ${from})`);
    if (dirs.has(to)) errors.push(`target is a directory: ${to}`);
    for (let d = dirOf(to); d; d = dirOf(d)) if ((tracked.has(d) && !moves.has(d)) || [...moves.values()].includes(d)) errors.push(`target folder is a file: ${d} (for ${to})`);
  }
  return { errors, moves, aliases };
}

/* ---------------------------------------------------------------- context */

export function makeContext({ files, moves = new Map(), aliases = new Map() }) {
  const all = new Set([...files, ...aliases.keys()]);
  const newPath = (p) => moves.get(p) ?? aliases.get(p) ?? p;
  const under = new Map(); // folder -> old files below it
  for (const f of all) for (let d = dirOf(f); d; d = dirOf(d)) (under.get(d) ?? under.set(d, []).get(d)).push(f);
  /** New place of folder d if everything below it moved there together, else d itself. */
  const mapDir = (d) => {
    let res;
    for (const f of under.get(d) ?? []) {
      const n = newPath(f), suffix = f.slice(d.length);
      const nd = n.endsWith(suffix) ? n.slice(0, -suffix.length) : null;
      if (nd === null || (res !== undefined && nd !== res)) return d;
      res = nd;
    }
    return res ?? d;
  };
  const dirMoved = (d) => under.has(d) && mapDir(d) !== d;
  const mapTarget = (p) => (all.has(p) ? newPath(p) : mapDir(p));
  const byBase = new Map();
  for (const [o, n] of [...moves, ...aliases]) {
    const b = P.basename(o);
    (byBase.get(b) ?? byBase.set(b, []).get(b)).push([o, n]);
  }
  return { all, moves, aliases, newPath, mapDir, mapTarget, dirMoved, byBase, under };
}

/**
 * Rewrite one relative or root-absolute specifier.
 * Returns null (nothing to change), {text} or {unresolved:true, text?}.
 */
export function rebase(ctx, spec, fromOld, fromNew, { bare = false, anchored = false } = {}) {
  const m = /^([^?#]*)([?#].*)?$/s.exec(spec);
  const core = m[1], tail = m[2] ?? '';
  if (!core || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(core)) return null;
  const rootAbs = core.startsWith('/'), dotted = /^\.\.?(\/|$)/.test(core);
  if (!rootAbs && !dotted && !bare) return null;
  const at = (from) => (rootAbs ? join(core.slice(1)) : join(dirOf(from), core));
  const target = at(anchored ? '' : fromOld);
  if (outside(target)) return null;
  let found = null, ext = '';
  for (const e of EXTS) if (ctx.all.has(target + e)) { found = target + e; ext = e; break; }
  let next;
  if (found && !(ext && core.endsWith('/'))) {
    next = ctx.newPath(found);
    if (ext && next.endsWith(ext)) next = next.slice(0, -ext.length);
    else if (ext) ext = '';
  } else if (ctx.under.has(target) || target === '') next = ctx.mapDir(target);
  else {
    if (rootAbs || anchored || fromOld === fromNew) return { unresolved: true };
    next = target;
  }
  const same = at(anchored ? '' : fromNew) === next;
  if (same) return found || ctx.under.has(target) || target === '' ? null : { unresolved: true };
  let text;
  if (rootAbs) text = '/' + next;
  else {
    text = P.relative(anchored ? '.' : dirOf(fromNew) || '.', next || '.') || '.';
    const wantsDot = dotted;
    if (wantsDot && !/^\.\.?(\/|$)/.test(text)) text = './' + text;
  }
  if (core.endsWith('/') && !text.endsWith('/')) text += '/';
  const unresolved = !found && !ctx.under.has(target) && target !== '';
  return { text: text + tail, unresolved: unresolved || undefined };
}

/* ---------------------------------------------------------------- code */

function walk(node, fn, parent = null) {
  if (Array.isArray(node)) { for (const n of node) walk(n, fn, parent); return; }
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') fn(node, parent);
  for (const k in node) { const v = node[k]; if (v && typeof v === 'object') walk(v, fn, node); }
}
/** The literal value and the span of its text without quotes, for 'x', "x" and `x`. */
function lit(n) {
  if (!n) return null;
  if (n.type === 'Literal' && typeof n.value === 'string') return { value: n.value, start: n.start + 1, end: n.end - 1 };
  if (n.type === 'TemplateLiteral' && n.expressions.length === 0) return { value: n.quasis[0].value.cooked, start: n.start + 1, end: n.end - 1 };
  return null;
}
const isMeta = (n, ...props) => n?.type === 'MemberExpression' && n.object.type === 'MetaProperty' && props.includes(n.property.name);
const calleeName = (c) => (c?.type === 'Identifier' ? c.name : c?.type === 'MemberExpression' && !c.computed ? c.property.name : '');

/* Path regexes: [\\/]a[\\/]b\.js$  or  (?:[\\/]a[\\/]b\.js|[\\/]b\.js)$ */
const SEG = String.raw`\[\\\\/\](?:[\w-]|\\\.)+`;
export function parsePathRegex(pattern) {
  const one = new RegExp(`^(?:${SEG})+$`);
  const body = pattern.startsWith('(?:') && pattern.endsWith(')$') ? pattern.slice(3, -2).split('|')
    : pattern.endsWith('$') ? [pattern.slice(0, -1)] : [];
  if (!body.length || !body.every((b) => one.test(b) && /\\\.(js|mjs|ts)$/.test(b))) return null;
  return body.map((b) => b.split('[\\\\/]').slice(1).map((s) => s.replaceAll('\\.', '.')).join('/'));
}
export function formatPathRegex(list) {
  const alts = list.map((p) => p.split('/').map((s) => '[\\\\/]' + s.replaceAll('.', '\\.')).join(''));
  return alts.length === 1 ? alts[0] + '$' : `(?:${alts.join('|')})$`;
}
/** New history [current, ...earlier]; moving back to an earlier path forgets the newer ones. */
export function pushHistory(list, next) {
  const i = list.indexOf(next);
  return i >= 0 ? list.slice(i) : [next, ...list];
}

const LOADER_ARG = 'path.join(jsDir, f)';
const LOADER_PATCHED = '[f, ...(MOVED_FROM[f] ?? [])].map((p) => path.join(jsDir, p)).find(fs.existsSync)';
const TABLE_RE = /^\/\/ Earlier places of the modules below: sim-digest\.mjs also loads old js\/ trees\.\nconst MOVED_FROM = (\{.*\});\n/m;

function patchLoader(ctx, src, program, edits, note) {
  const table = TABLE_RE.exec(src);
  const patched = table && src.includes(LOADER_PATCHED);
  let arg = null, stmt = null;
  for (const s of program.body) walk(s, (n) => {
    if (n.type === 'ImportExpression' && [LOADER_ARG, LOADER_PATCHED].includes(src.slice(n.source.start, n.source.end))) { arg = n.source; stmt = s; }
  });
  if (!arg) return false;
  const before = patched ? JSON.parse(table[1]) : {};
  const after = {};
  let changed = false;
  walk(program, (n) => {
    const l = lit(n);
    if (patched && n.start >= table.index && n.end <= table.index + table[0].length) return;
    if (!l || !/^[\w./-]+\.js$/.test(l.value) || !ctx.all.has('js/' + l.value)) {
      if (l && before[l.value]) after[l.value] = before[l.value];
      return;
    }
    const next = ctx.newPath('js/' + l.value);
    if (!next.startsWith('js/')) { note('blocker', l.start, `module table entry leaves js/: ${l.value} -> ${next}`); return; }
    const rel = next.slice(3);
    const hist = pushHistory([l.value, ...(before[l.value] ?? [])], rel);
    if (hist.length > 1) after[rel] = hist.slice(1);
    if (rel !== l.value) { changed = true; edits.push({ start: l.start, end: l.end, text: rel, kind: 'table' }); }
  });
  if (!changed) return true;
  const want = Object.keys(after).length;
  const head = `// Earlier places of the modules below: sim-digest.mjs also loads old js/ trees.\nconst MOVED_FROM = ${JSON.stringify(after)};\n`;
  if (patched) edits.push({ start: table.index, end: table.index + table[0].length, text: want ? head : '', kind: 'table' });
  else if (want) edits.push({ start: stmt.start, end: stmt.start, text: head, kind: 'table' });
  if (patched && !want) edits.push({ start: arg.start, end: arg.end, text: LOADER_ARG, kind: 'table' });
  else if (!patched && want) edits.push({ start: arg.start, end: arg.end, text: LOADER_PATCHED, kind: 'table' });
  return true;
}

/** Edits for a JS/TS source (or an inline HTML script: `offset` is its place in the file). */
function codeEdits(ctx, src, file, fileNew, lang, edits, note, offset = 0) {
  const r = parseSync('x.' + lang, src, { sourceType: 'module' });
  if (r.errors?.length) { note('blocker', offset, 'cannot parse: ' + r.errors[0].message); return; }
  const local = [];
  const say = (level, pos, msg) => note(level, pos + offset, msg);
  const spec = (l, opts, what) => {
    const res = rebase(ctx, l.value, file, fileNew, opts);
    if (!res) return;
    if (res.unresolved) say('review', l.start, `${what} '${l.value}' names no tracked file${res.text !== undefined ? '; rebased' : ''}`);
    if (res.text !== undefined) local.push({ start: l.start, end: l.end, text: res.text, kind: what });
  };
  const dynamic = (n, what) => {
    const t = src.slice(n.start, n.end);
    say(file !== fileNew && /^[`'"]\.\.?\//.test(t) ? 'blocker' : 'computed', n.start, `computed ${what}: ${t.slice(0, 100)}`);
  };
  const vars = new Map();
  walk(r.program, (n) => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && !vars.has(n.id.name)) vars.set(n.id.name, n.init); });
  /** Static value of a path expression, before and after the move, as repo-relative paths. */
  const evalPath = (n, seen = new Set()) => {
    if (!n) return null;
    if (isMeta(n, 'dir', 'dirname')) return { old: dirOf(file), new: dirOf(fileNew) };
    if (isMeta(n, 'url', 'filename', 'path')) return { old: file, new: fileNew };
    if (n.type === 'Identifier') {
      if (n.name === '__dirname') return { old: dirOf(file), new: dirOf(fileNew) };
      if (seen.has(n.name)) return null;
      return evalPath(vars.get(n.name), new Set([...seen, n.name]));
    }
    if (n.type === 'ConditionalExpression') return evalPath(n.consequent, seen) ?? evalPath(n.alternate, seen);
    if (n.type === 'LogicalExpression') return evalPath(n.left, seen) ?? evalPath(n.right, seen);
    if (n.type === 'NewExpression' && n.callee.name === 'URL' && isMeta(n.arguments[1], 'url') && lit(n.arguments[0])) {
      const old = join(dirOf(file), lit(n.arguments[0]).value);
      return { old, new: ctx.mapTarget(old) };
    }
    if (n.type !== 'CallExpression') return null;
    const name = calleeName(n.callee);
    if (name === 'fileURLToPath') return evalPath(n.arguments[0], seen);
    if (name === 'dirname') { const v = evalPath(n.arguments[0], seen); return v && { old: dirOf(v.old), new: dirOf(v.new) }; }
    if (name === 'resolve' || name === 'join') {
      const base = evalPath(n.arguments[0], seen), rest = n.arguments.slice(1).map(lit);
      if (!base || rest.some((x) => !x)) return null;
      const old = join(base.old || '.', ...rest.map((x) => x.value));
      return { old, new: rest.length ? ctx.mapTarget(old) : base.new };
    }
    return null;
  };

  walk(r.program, (n) => {
    switch (n.type) {
      case 'ImportDeclaration': case 'ExportAllDeclaration': case 'ExportNamedDeclaration':
        if (n.source) spec(lit(n.source), {}, 'import');
        break;
      case 'ImportExpression': {
        const l = lit(n.source);
        if (l) spec(l, {}, 'import()');
        else if (![LOADER_ARG, LOADER_PATCHED].includes(src.slice(n.source.start, n.source.end))) dynamic(n.source, 'import()');
        break;
      }
      case 'TSImportType': case 'TSModuleDeclaration': {
        const a = n.source ?? n.argument ?? n.id;
        const l = lit(a) ?? lit(a?.literal);
        if (l) spec(l, {}, 'type import');
        break;
      }
      case 'NewExpression': {
        const [a, b] = n.arguments;
        if (n.callee.name === 'URL' && isMeta(b, 'url')) {
          if (lit(a)) spec(lit(a), { bare: true }, 'new URL');
          else dynamic(a, 'new URL');
        } else if (/Worker$/.test(n.callee.name ?? '') && a) {
          // A plain string is relative to the page, i.e. the repo root.
          if (lit(a)) spec(lit(a), { bare: true, anchored: true }, 'Worker');
          else if (a.type !== 'NewExpression') say('computed', a.start, `computed Worker URL: ${src.slice(a.start, a.end)}`);
        }
        break;
      }
      case 'CallExpression': {
        const name = calleeName(n.callee), args = n.arguments;
        if (name === 'importScripts' || name === 'addModule') for (const a of args) { if (lit(a)) spec(lit(a), { bare: true, anchored: true }, name); else dynamic(a, name); }
        if (name === 'glob' && n.callee.object?.type === 'MetaProperty') say('computed', n.start, 'import.meta.glob: ' + src.slice(n.start, n.end).slice(0, 100));
        if (/^(readdirSync|readdir|Glob)$/.test(name)) say('scan', n.start, 'directory scan: ' + src.slice(n.start, n.end).slice(0, 100));
        if ((name === 'resolve' || name === 'join') && args.length > 1) {
          const base = evalPath(args[0]), rest = args.slice(1);
          if (!base || !rest.every((a) => lit(a))) break;
          const lits = rest.map(lit), old = join(base.old || '.', ...lits.map((l) => l.value));
          if (outside(old)) break;
          const next = ctx.mapTarget(old);
          if (join(base.new || '.', ...lits.map((l) => l.value)) === next) break;
          const text = P.relative(base.new || '.', next || '.') || '.';
          local.push({ start: lits[0].start, end: lits[lits.length - 1].end, text, kind: 'path.' + name });
        }
        break;
      }
      case 'Literal':
        if (n.regex) {
          const paths = parsePathRegex(n.regex.pattern);
          if (!paths) break;
          const cur = paths[0];
          const hits = [...ctx.all].filter((f) => f === cur || f.endsWith('/' + cur));
          const moved = hits.filter((f) => ctx.newPath(f) !== f);
          if (!moved.length) break;
          const prefix = moved[0].slice(0, moved[0].length - cur.length), next = ctx.newPath(moved[0]);
          if (hits.length > 1 || !next.startsWith(prefix)) { say('blocker', n.start, `path regex needs a manual edit: /${n.regex.pattern}/`); break; }
          const text = formatPathRegex(pushHistory(paths, next.slice(prefix.length)));
          local.push({ start: n.start + 1, end: n.start + 1 + n.regex.pattern.length, text, kind: 'regex' });
        }
        break;
    }
  });

  if (!patchLoader(ctx, src, r.program, local, say) && P.basename(file) === 'sim-scenarios.mjs' && src.includes('simulation/')) {
    say('blocker', 0, 'module loader of sim-scenarios.mjs not recognised');
  }

  for (const c of r.comments) {
    edits.prose?.push([c.start + offset, c.end + offset]);
    const raw = src.slice(c.start, c.end);
    for (const m of raw.matchAll(/(?<![\w./-])\.\.?\/[\w./-]*[\w/-]/g)) {
      const res = rebase(ctx, m[0], file, fileNew);
      if (!res) continue;
      const start = c.start + m.index;
      if (res.unresolved) say('review', start, `comment path ${m[0]} names no tracked file`);
      else local.push({ start, end: start + m[0].length, text: res.text, kind: 'comment' });
    }
  }

  // A regex that matched the old source around a rewritten specifier must still match the new one.
  for (const e of local) if (e.kind === 'new URL') {
    const a = src.lastIndexOf('new URL', e.start), snippet = src.slice(a, src.indexOf(')', e.end) + 1);
    ctx.snippets?.push({ file, before: snippet, after: snippet.slice(0, e.start - a) + e.text + snippet.slice(e.end - a) });
  }
  walk(r.program, (n) => { if (n.regex && ctx.regexes) ctx.regexes.push({ file, pattern: n.regex.pattern, flags: n.regex.flags }); });
  for (const e of local) edits.push({ ...e, start: e.start + offset, end: e.end + offset });
}

/* ---------------------------------------------------------------- markup and text */

function htmlEdits(ctx, src, file, fileNew, edits, note) {
  const clean = src.replace(/<!--[\s\S]*?-->/g, (s) => s.replace(/[^\n]/g, ' '));
  const attr = (value, start) => {
    const res = rebase(ctx, value, file, fileNew, { bare: true });
    if (res?.text !== undefined) edits.push({ start, end: start + value.length, text: res.text, kind: 'html' });
  };
  const scripts = [];
  for (const m of clean.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const start = m.index + m[0].indexOf('>') + 1;
    scripts.push([start, start + m[2].length]);
    if (/type\s*=\s*["']importmap/i.test(m[1])) note('computed', start, 'importmap: check by hand');
    else if (!/\bsrc\s*=/.test(m[1]) && m[2].trim() && !/type\s*=\s*["'](?!module|text\/javascript)/i.test(m[1])) {
      codeEdits(ctx, m[2], file, fileNew, 'js', edits, note, start);
    }
  }
  for (const m of clean.matchAll(/<(?:script|link|a|img|iframe|source)\b[^>]*?\s(?:src|href)\s*=\s*(["'])([^"']*)\1/gi)) {
    if (scripts.some(([a, b]) => m.index >= a && m.index < b) || m[2].startsWith('#')) continue;
    attr(m[2], m.index + m[0].length - 1 - m[2].length);
  }
}

function cssEdits(ctx, src, file, fileNew, edits) {
  for (const m of src.matchAll(/(?:url\(\s*|@import\s+)(["']?)([^"')\s;]+)\1/g)) {
    const res = rebase(ctx, m[2], file, fileNew, { bare: true });
    const start = m.index + m[0].length - m[1].length - m[2].length;
    if (res?.text !== undefined) edits.push({ start, end: start + m[2].length, text: res.text, kind: 'css' });
  }
}

/** Full repo paths are rewritten; other names of moved files are only listed. */
function textEdits(ctx, src, file, fileNew, edits, note) {
  const taken = (s, e) => edits.some((x) => s < x.end && e > x.start || (x.start === x.end && x.start > s && x.start < e));
  if (file.endsWith('.md')) for (const m of src.matchAll(/\]\(\s*<?([^)\s>#]+)/g)) {
    const res = rebase(ctx, m[1], file, fileNew, { bare: true });
    const start = m.index + m[0].length - m[1].length;
    if (res?.text !== undefined && !res.unresolved) edits.push({ start, end: start + m[1].length, text: res.text, kind: 'md link' });
  }
  const dated = [];
  for (const m of src.matchAll(/^\s*(?:[-*]\s+|#+\s+|\|\s*)?\[?20\d\d-\d\d-\d\d.*$/gm)) dated.push([m.index, m.index + m[0].length]);
  for (const m of src.matchAll(/[\w@./-]+/g)) {
    const token = m[0].replace(/(?<=[\w/-])\.+$/, '');
    if (!token.includes('.') && !token.includes('/')) continue;
    const s = m.index, e = s + token.length;
    if (taken(s, e) || dated.some(([a, b]) => s >= a && s < b)) continue;
    // Markdown link targets that are relative were dealt with above.
    if (file.endsWith('.md') && /\]\(\s*<?$/.test(src.slice(Math.max(0, s - 4), s)) && ctx.all.has(join(dirOf(file), token))) continue;
    const prefix = /^(\.\/|\/)?/.exec(token)[0];
    let core = token.slice(prefix.length);
    const slash = core.endsWith('/') ? '/' : '';
    if (slash) core = core.slice(0, -1);
    const full = ctx.all.has(core) && ctx.newPath(core) !== core;
    let folder = (core.includes('/') || slash) && !ctx.all.has(core) && ctx.dirMoved(core);
    // In prose "tools/tests" must not turn into the plain word "tests": the reverse move could not find it again.
    if (folder && !slash && !ctx.mapDir(core).includes('/') && (file.endsWith('.md') || edits.prose?.some(([a, b]) => s >= a && e <= b))) {
      note('review', s, `folder ${token} is now ${ctx.mapDir(core)}/: reword by hand`);
      continue;
    }
    // A file at the root named without any slash is treated like a bare name.
    if ((full && (core.includes('/') || prefix)) || folder) {
      edits.push({ start: s + prefix.length, end: e - slash.length, text: full ? ctx.newPath(core) : ctx.mapDir(core), kind: 'full path' });
      continue;
    }
    if (/^\.\.?\//.test(token) && !CODE.test(file)) {
      const res = rebase(ctx, token, file, fileNew);
      if (res && !res.unresolved) { edits.push({ start: s, end: e, text: res.text, kind: 'relative text' }); continue; }
    }
    if (src[e] === '*' || src[e] === '{') {
      if (core && ctx.under.get(core)?.some((f) => ctx.newPath(f) !== f)) note('review', s, `glob over moved files: ${token}${src[e]}`);
      continue;
    }
    const rel = core.replace(/^(\.\.?\/)+/, '');
    const cands = (ctx.byBase.get(P.basename(rel)) ?? []).filter(([o]) => o === rel || o.endsWith('/' + rel));
    if (cands.length && !cands.some(([, n]) => n === rel)) note('mention', s, `${token} -> ${cands.map(([, n]) => n).join(' | ')}`);
    else if (slash && ctx.under.get(core)?.some((f) => ctx.newPath(f) !== f)) note('prefix', s, `folder with moved files named: ${token}`);
  }
}

/** @returns {{content:string, edits:object[], notes:object[]}} */
export function rewriteFile(ctx, file, src) {
  const edits = [], notes = [];
  edits.prose = [];
  const fileNew = ctx.moves.get(file) ?? file;
  const line = (pos) => src.slice(0, pos).split('\n').length;
  const note = (level, pos, msg) => notes.push({ level, file: fileNew, line: line(pos), msg });
  if (CODE.test(file)) codeEdits(ctx, src, file, fileNew, /\.d\.ts$|\.m?ts$/.test(file) ? 'ts' : file.endsWith('x') ? file.split('.').pop() : 'js', edits, note);
  if (file.endsWith('.html')) htmlEdits(ctx, src, file, fileNew, edits, note);
  if (file.endsWith('.css')) cssEdits(ctx, src, file, fileNew, edits);
  textEdits(ctx, src, file, fileNew, edits, note);
  edits.sort((a, b) => a.start - b.start || a.end - b.end);
  let content = '', at = 0;
  for (const e of edits) {
    if (e.start < at) { note('blocker', e.start, `overlapping edits (${e.kind})`); continue; }
    content += src.slice(at, e.start) + e.text;
    at = e.end;
  }
  return { content: content + src.slice(at), edits, notes };
}

/* ---------------------------------------------------------------- repo */

export function plan(root, map, { allowDirty = true } = {}) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const tracked = new Set(git('ls-files', '-z').split('\0').filter(Boolean));
  for (const f of [...tracked]) if (!fs.existsSync(path.join(root, f))) tracked.delete(f);
  const onDisk = (p) => fs.existsSync(path.join(root, p));
  const { errors, moves, aliases } = validateMap(map, tracked, onDisk);
  if (!allowDirty && git('status', '--porcelain', '--untracked-files=no').trim()) errors.push('working tree has uncommitted changes (--allow-dirty to override)');
  if (errors.length) return { errors, moves, aliases, files: new Map(), notes: [] };
  const ctx = makeContext({ files: tracked, moves, aliases });
  ctx.snippets = []; ctx.regexes = [];
  const files = new Map(), notes = [];
  const movedPaths = new Set([...moves.keys()]);
  for (const f of [...tracked].sort()) {
    if (SKIP.test(f) || !TEXT.test(f) || fs.lstatSync(path.join(root, f)).isSymbolicLink()) continue;
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    if (src.length > 3e6) { notes.push({ level: 'review', file: f, line: 0, msg: 'larger than 3 MB, not scanned' }); continue; }
    const r = rewriteFile(ctx, f, src);
    notes.push(...r.notes);
    if (r.content !== src) files.set(f, { content: r.content, edits: r.edits });
  }
  for (const s of ctx.snippets) for (const x of ctx.regexes) {
    const re = new RegExp(x.pattern, x.flags.replace('g', ''));
    if (re.test(s.before) && !re.test(s.after)) notes.push({ level: 'blocker', file: x.file, line: 0, msg: `regex /${x.pattern}/ matched ${s.before} in ${s.file} but not ${s.after}` });
  }
  for (const f of movedPaths) if (/\.(sh|py)$/.test(f) && dirOf(f) !== dirOf(moves.get(f))) notes.push({ level: 'review', file: moves.get(f), line: 0, msg: 'moved shell/Python script: check paths relative to its own folder' });
  return { errors, moves, aliases, files, notes };
}

export function apply(root, { moves, files }) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const at = (p) => path.join(root, p);
  const mv = (a, b) => { fs.mkdirSync(path.dirname(at(b)), { recursive: true }); git('mv', '--', a, b); };
  // Targets that are also sources (swaps, chains) go through a temporary name first.
  const staged = [...moves].map(([a, b], i) => {
    if (![...moves.values()].includes(a)) return [a, b];
    const tmp = `${a}.__moving${i}`;
    mv(a, tmp);
    return [tmp, b];
  });
  for (const [a, b] of staged) mv(a, b);
  const written = [];
  for (const [f, { content }] of files) {
    const to = moves.get(f) ?? f;
    fs.writeFileSync(at(to), content);
    written.push(to);
  }
  for (let i = 0; i < written.length; i += 200) git('add', '--', ...written.slice(i, i + 200));
  for (const a of moves.keys()) for (let d = dirOf(a); d; d = dirOf(d)) {
    try { fs.rmdirSync(at(d)); } catch { break; }
  }
}

export function main(argv = process.argv.slice(2)) {
  const opt = { dry: false, allowDirty: false, allowBlockers: false, report: null, root: null, map: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opt.dry = true;
    else if (a === '--allow-dirty') opt.allowDirty = true;
    else if (a === '--allow-blockers') opt.allowBlockers = true;
    else if (a === '--report') opt.report = argv[++i];
    else if (a === '--root') opt.root = argv[++i];
    else if (!a.startsWith('-') && !opt.map) opt.map = a;
    else { console.error('unknown argument ' + a); return 2; }
  }
  if (!opt.map) { console.error('usage: move-modules.mjs <map.json> [--dry-run] [--report out.json] [--root dir] [--allow-dirty] [--allow-blockers]'); return 2; }
  const root = path.resolve(opt.root ?? execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim());
  const p = plan(root, JSON.parse(fs.readFileSync(opt.map, 'utf8')), { allowDirty: opt.allowDirty || opt.dry });
  if (p.errors.length) { console.error('map rejected:\n  ' + p.errors.join('\n  ')); return 1; }
  const edits = [...p.files.values()].flatMap((f) => f.edits);
  const kinds = {}, levels = {};
  for (const e of edits) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  for (const n of p.notes) levels[n.level] = (levels[n.level] || 0) + 1;
  console.log(`${p.moves.size} files to move, ${p.aliases.size} already moved, ${p.files.size} files to edit, ${edits.length} edits ${JSON.stringify(kinds)}`);
  console.log('notes ' + JSON.stringify(levels));
  for (const n of p.notes) if (n.level === 'blocker' || n.level === 'computed' || n.level === 'review') console.log(`  [${n.level}] ${n.file}:${n.line} ${n.msg}`);
  if (!opt.report) console.log('  (--report file.json also lists mentions, folder names and directory scans)');
  if (opt.report) {
    fs.writeFileSync(opt.report, JSON.stringify({
      moves: Object.fromEntries(p.moves), alreadyMoved: Object.fromEntries(p.aliases),
      edited: Object.fromEntries([...p.files].map(([f, v]) => [f, v.edits.map((e) => `${e.kind}: ${e.text.slice(0, 200)}`)])),
      notes: p.notes,
    }, null, 1) + '\n');
  }
  if (p.notes.some((n) => n.level === 'blocker') && !opt.allowBlockers) { console.error('blockers found: nothing changed'); return 1; }
  if (opt.dry) { console.log('dry run: nothing changed'); return 0; }
  apply(root, p);
  console.log('done');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) process.exit(main());
