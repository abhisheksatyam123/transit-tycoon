import { defineConfig, type Plugin, type ResolvedConfig } from 'vite';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, resolve } from 'node:path';

/** Normalize BASE_PATH so Vite always receives a trailing-slash base (default './'). */
export function normalizeBasePath(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return './';
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/**
 * Simulation worker pools construct `new URL('./<name>Worker.js', import.meta.url)` inside
 * helper functions before calling `new Worker(url, { type: 'module' })`. Rewrite those URLs
 * to Vite `?worker&url` imports during build so Vite bundles every worker with its
 * dependencies instead of copying raw unbundled source files with broken relative imports.
 */
const SIM_WORKER_URL_RE = /new\s+URL\(\s*['"](\.\/(?:sim|econ|spatial|path)Worker\.js)['"]\s*,\s*import\.meta\.url\s*\)/g;
const bundleSimWorkers = (): Plugin => ({
  name: 'tt-bundle-sim-workers',
  enforce: 'pre',
  apply: 'build',
  transform(code, id) {
    const norm = id.replace(/\\/g, '/');
    if (!norm.endsWith('/js/workers/simPool.js') && !norm.endsWith('/js/workers/simWorkerPool.js')) {
      return null;
    }
    const imports: string[] = [];
    let idx = 0;
    const replaced = code.replace(SIM_WORKER_URL_RE, (_match, spec: string) => {
      const varName = `__ttWorkerUrl${idx++}`;
      imports.push(`import ${varName} from '${spec}?worker&url';`);
      return varName;
    });
    if (imports.length === 0) return null;
    return { code: `${imports.join('\n')}\n${replaced}`, map: null };
  },
});

/**
 * The game fetches assets/* by runtime URL, so copy shipped runtime assets next to the bundle (excluding assets/source, READMEs and caches),
 * and write build.json ({ commit, builtAt, base }) for hosting health checks (/healthz).
 */
const copyGameAssetsAndStamp = (): Plugin => {
  let resolved: ResolvedConfig | null = null;
  return {
    name: 'tt-copy-assets',
    apply: 'build',
    configResolved(cfg) {
      resolved = cfg;
    },
    closeBundle() {
      const rootDir = resolved?.root || process.cwd();
      const outDir = resolve(rootDir, resolved?.build.outDir || process.env.TT_OUT_DIR || 'dist');
      const base = resolved?.base || normalizeBasePath(process.env.BASE_PATH);
      mkdirSync(outDir, { recursive: true });
      // Ship runtime assets only: exclude authoring sources (assets/source), README/docs, and build caches.
      const isShippedAsset = (src: string) => {
        const rel = src.split(/[\\/]/).join('/');
        if (rel.includes('/assets/source/') || rel.endsWith('/assets/source')) return false;
        if (/(^|\/)README\.md$/i.test(rel)) return false;
        if (rel.endsWith('/.cache.json')) return false;
        return true;
      };
      cpSync(resolve(rootDir, 'assets'), join(outDir, 'assets'), { recursive: true, filter: isShippedAsset });

      let commit = 'unknown';
      try {
        commit = execSync('git rev-parse --short HEAD', {
          cwd: rootDir,
          stdio: ['ignore', 'pipe', 'ignore'],
        }).toString().trim() || 'unknown';
      } catch {
        commit = 'unknown';
      }
      const stamp = { commit, builtAt: new Date().toISOString(), base };
      writeFileSync(join(outDir, 'build.json'), JSON.stringify(stamp, null, 2) + '\n');
    },
  };
};

// Dev: `bun server.js` (5173, multiplayer WS + API) and `bunx vite --port 5174` side by side.
const BUN = process.env.TT_BUN_URL || 'http://localhost:5173';
export default defineConfig({
  root: '.',
  base: normalizeBasePath(process.env.BASE_PATH),
  publicDir: false,
  plugins: [bundleSimWorkers(), copyGameAssetsAndStamp()],
  server: {
    port: 5174,
    proxy: {
      '/ws': { target: BUN, ws: true, changeOrigin: true },
      '/api': { target: BUN, changeOrigin: true },
      '/telemetry': { target: BUN, changeOrigin: true },
    },
  },
  build: {
    outDir: process.env.TT_OUT_DIR || 'dist',
    assetsDir: 'vite-assets',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
});
