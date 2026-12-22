import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const root = resolve(import.meta.dir, '../..');

/** Repo-relative paths of every source file under `tops`, including untracked ones. */
export function sources(tops) {
  const out = [];
  const walk = (rel) => {
    let st;
    try { st = statSync(join(root, rel)); } catch { return; }
    if (st.isDirectory()) {
      for (const n of readdirSync(join(root, rel))) {
        if (!n.startsWith('.') && n !== 'node_modules' && !/^dist(-vite)?$/.test(n)) walk(`${rel}/${n}`);
      }
    } else if (/\.(js|mjs|ts|html)$/.test(rel) && !rel.endsWith('.d.ts')) out.push(rel);
  };
  tops.forEach(walk);
  return out.sort();
}
