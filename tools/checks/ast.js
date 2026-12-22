// Shared by check-boundaries.js and check-imports.js: syntax trees from the parser that ships with vite.
import { parseAst } from 'vite';

export const parse = (file, src) => parseAst(src, { lang: file.endsWith('.ts') ? 'ts' : 'js' }, file);

/** The string value of a literal or a template without expressions, else null. */
export const literal = (n) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value
  : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : null);

/** Identifiers bound by a declaration pattern. */
export function patternNames(p, names = []) {
  if (!p) return names;
  if (p.type === 'Identifier') names.push(p.name);
  else if (p.type === 'ObjectPattern') p.properties.forEach((x) => patternNames(x.value || x.argument, names));
  else if (p.type === 'ArrayPattern') p.elements.forEach((x) => patternNames(x, names));
  else patternNames(p.left || p.argument, names);
  return names;
}

/** Names bound anywhere in a function (or module) body, not looking into nested functions. */
export function bindings(fn) {
  const names = new Set();
  const pattern = (p) => patternNames(p).forEach((x) => names.add(x));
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
