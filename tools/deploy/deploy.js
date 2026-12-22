#!/usr/bin/env bun
/**
 * Versioned releases of the web build, outside the repository, switched by an atomic symlink rename.
 *
 *   deploy.js [deploy] [--from DIR]   build (or take a prebuilt DIR), verify, publish, check
 *   deploy.js rollback [RELEASE]      back to what was live before the current release (or RELEASE)
 *   deploy.js list
 *   deploy.js check [URL...]          served build.json matches the live release
 * Options: --check URL[,URL] (default $SINGULARITY_CHECK_URL or http://127.0.0.1:8088), --no-check.
 * Env: SINGULARITY_HOME (default ~/.local/share/singularity), SINGULARITY_KEEP (default 5).
 * Layout: releases/<time>-<commit>/, current -> releases/..., certs/, bin/serve.js.
 */
import {
  cpSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync,
  renameSync, rmSync, symlinkSync, writeFileSync, copyFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { checkDistDir } from '../check-dist.js';

const REPO = resolve(import.meta.dir, '..', '..');
const HOME = resolve(process.env.SINGULARITY_HOME || join(homedir(), '.local/share/singularity'));
const RELEASES = join(HOME, 'releases');
const CURRENT = join(HOME, 'current');
const KEEP = Math.max(2, Number(process.env.SINGULARITY_KEEP) || 5);
/** Directories published by hand that are not part of a build; carried from the live release. */
const EXTRAS = ['assets/sprites/review'];
const HASHED = 'vite-assets';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { from: { type: 'string' }, check: { type: 'string' }, 'no-check': { type: 'boolean' } },
});
const [command = 'deploy', ...rest] = positionals;
const checkUrls = (opt.check || process.env.SINGULARITY_CHECK_URL || 'http://127.0.0.1:8088').split(',');

const releases = () => (existsSync(RELEASES) ? readdirSync(RELEASES).filter((n) => !n.startsWith('.')).sort() : []);
const live = () => {
  try { return basename(readlinkSync(CURRENT)); } catch { return null; }
};
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const meta = (name) => readJson(join(RELEASES, name, 'release.json'));

/** Hardlink a release's own hashed files into dir, so tabs opened on it can still lazy-load them. */
function carryAssets(name, dir) {
  for (const file of meta(name).assets) {
    const src = join(RELEASES, name, HASHED, file);
    const dst = join(dir, HASHED, file);
    if (existsSync(src) && !existsSync(dst)) linkSync(src, dst);
  }
}

/** symlink + rename is atomic: a request sees either the old release or the new one. */
function switchTo(name) {
  if (existsSync(CURRENT) && !lstatSync(CURRENT).isSymbolicLink()) throw new Error(`${CURRENT} is not a symlink`);
  const tmp = `${CURRENT}.tmp-${process.pid}`;
  symlinkSync(join('releases', name), tmp);
  renameSync(tmp, CURRENT);
}

async function check(name, urls) {
  const want = readJson(join(RELEASES, name, 'build.json'));
  let ok = true;
  for (const url of urls) {
    const target = `${url.replace(/\/$/, '')}/build.json`;
    try {
      // Self-signed LAN certificate: the check is about the content, not the chain.
      const res = await fetch(target, { tls: { rejectUnauthorized: false }, cache: 'no-store', signal: AbortSignal.timeout(5000) });
      const got = await res.json();
      if (got.commit !== want.commit || got.builtAt !== want.builtAt) {
        throw new Error(`serves ${got.commit} ${got.builtAt}, expected ${want.commit} ${want.builtAt}`);
      }
      console.log(`check OK  ${target} -> ${got.commit}`);
    } catch (err) {
      ok = false;
      console.error(`check FAIL ${target}: ${err.message}`);
    }
  }
  return ok;
}

function prune() {
  const current = live();
  const keep = new Set([current, current && meta(current).previous].filter(Boolean));
  for (const name of releases().reverse()) if (keep.size < KEEP) keep.add(name);
  for (const name of releases()) {
    if (!keep.has(name)) {
      rmSync(join(RELEASES, name), { recursive: true });
      console.log(`pruned ${name}`);
    }
  }
}

async function deploy() {
  mkdirSync(RELEASES, { recursive: true });
  if ((HOME + sep).startsWith(REPO + sep)) throw new Error(`SINGULARITY_HOME must be outside the repository: ${HOME}`);
  const staging = join(RELEASES, `.staging-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  try {
    let dirty = false;
    if (opt.from) {
      cpSync(resolve(opt.from), staging, { recursive: true, dereference: true });
      rmSync(join(staging, 'release.json'), { force: true });
    } else {
      dirty = Bun.spawnSync(['git', 'status', '--porcelain', '--untracked-files=no'], { cwd: REPO }).stdout.length > 0;
      if (dirty) console.warn('warning: uncommitted changes; build.json will name HEAD only');
      const built = Bun.spawnSync([process.execPath, join(REPO, 'tools/build-web.js'), '--out', staging], {
        cwd: REPO, stdout: 'inherit', stderr: 'inherit',
      });
      if (built.exitCode !== 0) throw new Error('build failed');
    }
    // Verified before old assets are added, so they cannot hide a missing bundle.
    const report = checkDistDir(staging);
    if (!report.ok) throw new Error(`check:dist failed:\n  ${report.errors.join('\n  ')}`);
    const stamp = readJson(join(staging, 'build.json'));
    if (!opt.from) {
      const head = Bun.spawnSync(['git', 'rev-parse', '--short', 'HEAD'], { cwd: REPO }).stdout.toString().trim();
      if (stamp.commit !== head) throw new Error(`build.json commit ${stamp.commit} is not HEAD ${head}`);
    }
    const previous = live();
    const assets = readdirSync(join(staging, HASHED));
    for (const extra of previous ? EXTRAS : []) {
      const src = join(RELEASES, previous, extra);
      if (existsSync(src) && !existsSync(join(staging, extra))) cpSync(src, join(staging, extra), { recursive: true });
    }
    const older = releases().reverse().filter((n) => n !== previous);
    for (const name of [previous, ...older].filter(Boolean).slice(0, KEEP - 1)) carryAssets(name, staging);
    const name = `${new Date().toISOString().replace(/[-:.]/g, '')}-${stamp.commit}`;
    writeFileSync(join(staging, 'release.json'), JSON.stringify({ name, previous, dirty, assets }, null, 2) + '\n');
    renameSync(staging, join(RELEASES, name));

    const bin = join(HOME, 'bin', 'serve.js');
    mkdirSync(dirname(bin), { recursive: true });
    copyFileSync(join(import.meta.dir, 'serve.js'), `${bin}.tmp`);
    renameSync(`${bin}.tmp`, bin);

    switchTo(name);
    console.log(`live: ${name}${previous ? ` (was ${previous})` : ''}`);
    if (!opt['no-check'] && !(await check(name, checkUrls))) {
      if (previous) {
        switchTo(previous);
        console.error(`reverted to ${previous}`);
      } else console.error('no earlier release to revert to');
      process.exitCode = 1;
      return;
    }
    prune();
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function rollback(target) {
  const current = live();
  if (!current) throw new Error('nothing is live');
  const name = target || meta(current).previous;
  if (!name || !releases().includes(name)) throw new Error(`no release to roll back to (${name ?? 'none recorded'}); see list`);
  carryAssets(current, join(RELEASES, name));
  switchTo(name);
  console.log(`live: ${name} (was ${current})`);
  if (!opt['no-check'] && !(await check(name, checkUrls))) process.exitCode = 1;
}

/** One mutating run at a time. */
async function locked(fn) {
  mkdirSync(HOME, { recursive: true });
  const lock = join(HOME, 'lock');
  try { mkdirSync(lock); } catch { throw new Error(`another deploy holds ${lock} (remove it if none is running)`); }
  try { await fn(); } finally { rmSync(lock, { recursive: true }); }
}

try {
  if (command === 'deploy') await locked(deploy);
  else if (command === 'rollback') await locked(() => rollback(rest[0]));
  else if (command === 'list') for (const n of releases()) console.log(`${n === live() ? '*' : ' '} ${n}`);
  else if (command === 'check') {
    if (!live() || !(await check(live(), rest.length ? rest : checkUrls))) process.exitCode = 1;
  } else throw new Error(`unknown command: ${command}`);
} catch (err) {
  console.error(`deploy: ${err.message}`);
  process.exitCode = 1;
}
