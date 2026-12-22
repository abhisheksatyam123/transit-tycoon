#!/usr/bin/env bun
/**
 * Unified production web build: runs Vite (including TypeScript WebGPU renderer, CSS, and workers)
 * into dist/ (or --out / TT_OUT_DIR), copies assets/, and writes build.json.
 * Serve dist/ via `TT_DIST=1 bun server.js` (with multiplayer WS + API) or `bun tools/deploy/serve.js`.
 *
 * Usage: bun tools/build-web.js [--out dist] [--base /subpath/ | env BASE_PATH]
 */
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const ROOT = resolve(typeof import.meta.dir === 'string' ? import.meta.dir : fileURLToPath(new URL('.', import.meta.url)), '..');

/**
 * Parse CLI flags and environment variables for the production build.
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [rootDir]
 */
export function parseBuildArgs(argv = process.argv.slice(2), env = process.env, rootDir = ROOT) {
  let outRaw = env.TT_OUT_DIR || 'dist';
  let baseRaw = env.BASE_PATH || '';

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) {
      outRaw = argv[++i];
    } else if (a.startsWith('--out=')) {
      outRaw = a.slice('--out='.length);
    } else if (a === '--base' && argv[i + 1]) {
      baseRaw = argv[++i];
    } else if (a.startsWith('--base=')) {
      baseRaw = a.slice('--base='.length);
    }
  }

  const trimmedBase = baseRaw.trim();
  const base = !trimmedBase ? './' : (trimmedBase.endsWith('/') ? trimmedBase : `${trimmedBase}/`);
  const outDir = resolve(rootDir, outRaw || 'dist');
  return { outDir, outRaw: outRaw || 'dist', base };
}

export async function runBuildWeb(opts = {}) {
  const parsed = parseBuildArgs(opts.argv, opts.env, opts.rootDir || ROOT);
  const rootDir = opts.rootDir || ROOT;
  const outDir = opts.outDir ? resolve(rootDir, opts.outDir) : parsed.outDir;
  const base = opts.base !== undefined ? opts.base : parsed.base;

  await build({
    configFile: join(rootDir, 'vite.config.ts'),
    root: rootDir,
    base,
    build: {
      outDir,
      emptyOutDir: true,
    },
  });

  let bytes = 0;
  let fileCount = 0;
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else {
        bytes += st.size;
        fileCount++;
      }
    }
  };
  if (existsSync(outDir)) walk(outDir);

  const viteAssetsDir = join(outDir, 'vite-assets');
  const assetCount = existsSync(viteAssetsDir) ? readdirSync(viteAssetsDir).length : 0;
  const relOut = relative(rootDir, outDir) || '.';
  console.log(`built ${relOut}/: ${fileCount} files, ${assetCount} vite-assets, ${(bytes / 1048576).toFixed(1)} MB total (base: ${base})`);
  return { outDir, base, bytes, fileCount, assetCount };
}

const IS_MAIN = typeof import.meta.main === 'boolean'
  ? import.meta.main
  : (Boolean(process.argv[1]) && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)));

if (IS_MAIN) {
  await runBuildWeb();
}
