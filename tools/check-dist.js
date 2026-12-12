#!/usr/bin/env bun
/**
 * check-dist: Validates the unified Vite production build artifacts in dist/.
 * Verifies dist exists, index.html + build.json, OpenGFX manifest + atlases,
 * and vite-assets/ (main JS/CSS bundles, Gpu2DRenderer chunk, and worker bundles).
 * Fast check (< 50ms) for CI or deployment pipelines.
 */
import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(typeof import.meta.dir === 'string' ? import.meta.dir : fileURLToPath(new URL('.', import.meta.url)), '..');

const REQUIRED_VITE_ASSET_PATTERNS = [
  { label: 'main JS entry bundle (index-*.js)', re: /^index-[A-Za-z0-9_-]+\.js$/ },
  { label: 'main CSS bundle (index-*.css)', re: /^index-[A-Za-z0-9_-]+\.css$/ },
  { label: 'WebGPU renderer chunk (Gpu2DRenderer-*.js)', re: /^Gpu2DRenderer-[A-Za-z0-9_-]+\.js$/ },
  { label: 'saveWorker bundle (saveWorker-*.js)', re: /^saveWorker-[A-Za-z0-9_-]+\.js$/ },
  { label: 'simWorker bundle (simWorker-*.js)', re: /^simWorker-[A-Za-z0-9_-]+\.js$/ },
  { label: 'econWorker bundle (econWorker-*.js)', re: /^econWorker-[A-Za-z0-9_-]+\.js$/ },
  { label: 'spatialWorker bundle (spatialWorker-*.js)', re: /^spatialWorker-[A-Za-z0-9_-]+\.js$/ },
  { label: 'pathWorker bundle (pathWorker-*.js)', re: /^pathWorker-[A-Za-z0-9_-]+\.js$/ },
];

/**
 * Validate a built dist directory and return a structured report.
 * @param {string} distDir
 */
export function checkDistDir(distDir) {
  const errors = [];
  if (!existsSync(distDir)) {
    return {
      ok: false,
      errors: [`directory not found: ${distDir} (run "bun run build:web" first)`],
      fileCount: 0,
      totalBytes: 0,
      viteAssetCount: 0,
    };
  }

  const requiredFiles = [
    'index.html',
    'build.json',
    'assets/opengfx/manifest.json',
    'assets/opengfx/atlas0.png',
  ];

  for (const rel of requiredFiles) {
    const p = join(distDir, rel);
    if (!existsSync(p)) {
      errors.push(`missing required file: ${rel}`);
    } else if (statSync(p).size === 0) {
      errors.push(`empty required file: ${rel}`);
    }
  }

  // Validate build.json schema
  const buildJsonPath = join(distDir, 'build.json');
  if (existsSync(buildJsonPath)) {
    try {
      const stamp = JSON.parse(readFileSync(buildJsonPath, 'utf8'));
      if (!stamp || typeof stamp.commit !== 'string' || !stamp.commit) errors.push('build.json missing commit');
      if (!stamp || typeof stamp.builtAt !== 'string' || !stamp.builtAt) errors.push('build.json missing builtAt');
      if (!stamp || typeof stamp.base !== 'string' || !stamp.base) errors.push('build.json missing base');
    } catch (err) {
      errors.push(`invalid build.json: ${err.message}`);
    }
  }

  // Validate vite-assets/
  const viteAssetsDir = join(distDir, 'vite-assets');
  let viteAssetFiles = [];
  if (!existsSync(viteAssetsDir) || !statSync(viteAssetsDir).isDirectory()) {
    errors.push('missing directory: vite-assets/');
  } else {
    viteAssetFiles = readdirSync(viteAssetsDir);
    for (const { label, re } of REQUIRED_VITE_ASSET_PATTERNS) {
      const matched = viteAssetFiles.filter((f) => re.test(f));
      if (matched.length === 0) {
        errors.push(`missing Vite asset: ${label}`);
      } else {
        for (const f of matched) {
          if (statSync(join(viteAssetsDir, f)).size === 0) {
            errors.push(`empty Vite asset: vite-assets/${f}`);
          }
        }
      }
    }
  }

  // Check index.html references Vite entry script & CSS bundle
  const indexHtmlPath = join(distDir, 'index.html');
  if (existsSync(indexHtmlPath)) {
    const indexHtml = readFileSync(indexHtmlPath, 'utf8');
    const scriptMatch = indexHtml.match(/<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']*vite-assets\/index-[A-Za-z0-9_-]+\.js)["'][^>]*>/i)
      || indexHtml.match(/<script\b[^>]*\bsrc=["']([^"']*vite-assets\/index-[A-Za-z0-9_-]+\.js)["'][^>]*\btype=["']module["'][^>]*>/i);
    if (!scriptMatch) {
      errors.push('index.html does not reference Vite module entry script (vite-assets/index-*.js)');
    } else {
      const relAsset = scriptMatch[1].slice(scriptMatch[1].indexOf('vite-assets/'));
      if (!existsSync(join(distDir, relAsset))) {
        errors.push(`index.html references missing entry script: ${relAsset}`);
      }
    }
    const cssMatch = indexHtml.match(/<link\b[^>]*\bhref=["']([^"']*vite-assets\/index-[A-Za-z0-9_-]+\.css)["'][^>]*>/i);
    if (!cssMatch) {
      errors.push('index.html does not reference Vite stylesheet bundle (vite-assets/index-*.css)');
    } else {
      const relCss = cssMatch[1].slice(cssMatch[1].indexOf('vite-assets/'));
      if (!existsSync(join(distDir, relCss))) {
        errors.push(`index.html references missing stylesheet: ${relCss}`);
      }
    }
  }

  // Read OpenGFX manifest and check atlas files
  const manifestPath = join(distDir, 'assets/opengfx/manifest.json');
  if (existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (!manifest.atlases || manifest.atlases.length === 0) {
        errors.push('manifest.json has no atlases');
      } else {
        for (const atlas of manifest.atlases) {
          const atlasPath = join(distDir, 'assets/opengfx', atlas.file);
          if (!existsSync(atlasPath)) {
            errors.push(`atlas file missing: assets/opengfx/${atlas.file}`);
          }
        }
      }
    } catch (err) {
      errors.push(`invalid manifest.json: ${err.message}`);
    }
  }

  let totalBytes = 0;
  let fileCount = 0;
  function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else {
        totalBytes += s.size;
        fileCount++;
      }
    }
  }
  walk(distDir);

  return {
    ok: errors.length === 0,
    errors,
    fileCount,
    totalBytes,
    viteAssetCount: viteAssetFiles.length,
  };
}

const IS_MAIN = typeof import.meta.main === 'boolean'
  ? import.meta.main
  : (Boolean(process.argv[1]) && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)));

if (IS_MAIN) {
  let outRaw = process.env.TT_OUT_DIR || 'dist';
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === '--out' && process.argv[i + 1]) outRaw = process.argv[++i];
    else if (a.startsWith('--out=')) outRaw = a.slice('--out='.length);
  }
  const distDir = resolve(ROOT, outRaw);
  const result = checkDistDir(distDir);
  if (!result.ok) {
    console.error(`check:dist FAIL:\n  ${result.errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`OK: dist verified (${result.fileCount} files, ${(result.totalBytes / (1024 * 1024)).toFixed(2)} MB, ${result.viteAssetCount} vite-assets)`);
}
