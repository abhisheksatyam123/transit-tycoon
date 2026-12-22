/**
 * tools/deploy/deploy.js against a temporary SINGULARITY_HOME with stand-in builds: what pruning keeps after
 * failed checks, the lock and staging folders after signals, and the cache headers of both static servers.
 * Never touches the real ~/.local/share/singularity. Check server port: TT_TEST_PORT or 5475.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..');
const DEPLOY = join(REPO, 'tools/deploy/deploy.js');
const PORT = Number(process.env.TT_TEST_PORT) || 5475;
const tmp = mkdtempSync(join(tmpdir(), 'tt-deploy-'));
let failures = 0;
const ok = (cond, name, info = '') => { if (!cond) failures++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (!cond && info ? `: ${info}` : '')); };

function fakeDist(dir) {
  const put = (rel, text) => { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), text); };
  put('index.html', '<script type="module" src="./vite-assets/index-abcdefgh.js"></script><link rel="stylesheet" href="./vite-assets/index-abcdefgh.css">');
  put('build.json', JSON.stringify({ commit: 'test', builtAt: String(Math.random()), base: './' }));
  put('assets/opengfx/manifest.json', JSON.stringify({ atlases: [{ file: 'atlas0.png' }] }));
  put('assets/opengfx/atlas0.png', 'png');
  for (const n of ['index-abcdefgh.js', 'index-abcdefgh.css', 'Gpu2DRenderer-abcdefgh.js', 'saveWorker-abcdefgh.js',
    'simWorker-abcdefgh.js', 'econWorker-abcdefgh.js', 'spatialWorker-abcdefgh.js', 'pathWorker-abcdefgh.js']) put(`vite-assets/${n}`, '// x');
  return dir;
}

async function deploy(home, args, env = {}) {
  const child = Bun.spawn([process.execPath, DEPLOY, ...args], {
    env: { ...process.env, SINGULARITY_HOME: home, SINGULARITY_KEEP: '3', ...env }, stdout: 'pipe', stderr: 'pipe',
  });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code: await child.exited, out: out + err };
}
const releases = (home) => readdirSync(join(home, 'releases')).filter((n) => !n.startsWith('.')).sort();
const live = async (home) => (await deploy(home, ['list'])).out.split('\n').find((l) => l.startsWith('*'))?.slice(2);

// The check server serves the live release's build.json of `served`, or hangs.
let served = null, hang = false;
const server = Bun.serve({
  port: PORT, hostname: '127.0.0.1',
  async fetch() {
    if (hang) await Bun.sleep(8000);
    return new Response(Bun.file(join(served, 'current/build.json')));
  },
});
const GOOD = ['--check', `http://127.0.0.1:${PORT}`];
const BAD = ['--check', 'http://127.0.0.1:1'];
const dist = () => fakeDist(mkdtempSync(join(tmp, 'dist-')));

try {
  // ---------- pruning never trades good releases for failed ones ----------
  {
    const home = served = join(tmp, 'h1');
    const good = [];
    for (let i = 0; i < 3; i++) {
      const r = await deploy(home, ['--from', dist(), ...GOOD]);
      ok(r.code === 0, `good deploy ${i + 1}`, r.out);
      good.push(await live(home));
    }
    for (let i = 0; i < 3; i++) await deploy(home, ['--from', dist(), ...BAD]);
    ok((await live(home)) === good[2], 'failed deploys leave the last good release live');
    ok(good.every((g) => releases(home).includes(g)), 'all three good releases survive failed deploys', releases(home).join(' '));
    ok(releases(home).length === 3, 'failed releases are pruned first', releases(home).join(' '));
    await deploy(home, ['--from', dist(), ...GOOD]);
    const fourth = await live(home);
    ok(JSON.stringify(releases(home)) === JSON.stringify([good[1], good[2], fourth]), 'KEEP=3 keeps the three newest good', releases(home).join(' '));
    const back = await deploy(home, ['rollback', ...GOOD]);
    ok(back.code === 0 && (await live(home)) === good[2], 'rollback reaches the previous good release', back.out);
  }
  // ---------- the previous good release outlives unchecked ones ----------
  {
    const home = served = join(tmp, 'h2');
    await deploy(home, ['--from', dist(), ...GOOD]);
    const first = await live(home);
    for (let i = 0; i < 4; i++) await deploy(home, ['--from', dist(), '--no-check']);
    ok(releases(home).includes(first) && releases(home).includes(await live(home)), 'last checked release kept beside unchecked ones', releases(home).join(' '));
  }
  // ---------- signals and locks ----------
  const leftovers = (home) => [...readdirSync(home).filter((n) => n.startsWith('lock')),
    ...readdirSync(join(home, 'releases')).filter((n) => n.startsWith('.staging-'))];
  for (const signal of ['SIGINT', 'SIGTERM']) {
    for (const phase of ['build', 'check']) {
      const home = served = join(tmp, `h-${signal}-${phase}`);
      mkdirSync(join(home, 'releases/.staging-999999'), { recursive: true }); // from a killed run
      hang = phase === 'check';
      const args = phase === 'check' ? ['--from', dist(), ...GOOD] : ['--no-check'];
      const child = Bun.spawn([process.execPath, DEPLOY, ...args], {
        env: { ...process.env, SINGULARITY_HOME: home }, stdout: 'ignore', stderr: 'ignore',
      });
      const reached = () => (phase === 'check' ? existsSync(join(home, 'current')) : existsSync(join(home, 'lock/pid')));
      for (let i = 0; i < 500 && !reached(); i++) await Bun.sleep(10);
      await Bun.sleep(100);
      child.kill(signal);
      const code = await child.exited;
      hang = false;
      ok(code !== 0 && leftovers(home).length === 0, `${signal} during ${phase}: no lock or staging left`, `exit ${code}: ${leftovers(home)}`);
      if (phase === 'build') ok(releases(home).length === 0, `${signal} during build publishes nothing`);
    }
  }
  {
    const home = served = join(tmp, 'h3');
    mkdirSync(join(home, 'lock'), { recursive: true });
    writeFileSync(join(home, 'lock/pid'), String(process.pid));
    const held = await deploy(home, ['--from', dist(), '--no-check']);
    ok(held.code !== 0 && readFileSync(join(home, 'lock/pid'), 'utf8') === String(process.pid), 'a live process keeps its lock', held.out);
    const gone = Bun.spawnSync([process.execPath, '-e', '0']).pid;
    writeFileSync(join(home, 'lock/pid'), String(gone));
    const taken = await deploy(home, ['--from', dist(), '--no-check']);
    ok(taken.code === 0 && !existsSync(join(home, 'lock')), "a dead process's lock is taken over", taken.out);
  }
  // ---------- cache headers: hashed files immutable, images short with ETag ----------
  {
    const root = dist();
    const { cacheControlFor } = await import('../server.js');
    const image = 'public, max-age=60, must-revalidate';
    ok(cacheControlFor('/assets/a.png', true) === image && cacheControlFor('/assets/a.png', false) === 'no-cache', 'server.js image policy');
    const child = Bun.spawn([process.execPath, join(REPO, 'tools/deploy/serve.js'), '--root', root, '--http', String(PORT), '--host', '127.0.0.2'], { stdout: 'ignore', stderr: 'ignore' });
    try {
      const get = (p, h) => fetch(`http://127.0.0.2:${PORT}${p}`, { headers: h });
      let png;
      for (let i = 0; i < 200 && !png; i++) png = await get('/assets/opengfx/atlas0.png').catch(() => Bun.sleep(10));
      ok(png?.headers.get('cache-control') === image && !!png.headers.get('etag'), 'serve.js image policy', png?.headers.get('cache-control'));
      ok((await get('/assets/opengfx/atlas0.png', { 'if-none-match': png.headers.get('etag') })).status === 304, 'image revalidates to 304');
      ok((await get('/vite-assets/index-abcdefgh.js')).headers.get('cache-control').includes('immutable'), 'hashed file immutable');
      ok((await get('/index.html')).headers.get('cache-control') === 'no-cache', 'index.html no-cache');
    } finally {
      child.kill();
      await child.exited;
    }
  }
} finally {
  server.stop(true);
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
