// bodies.js - Stone Age animations viewer (Character Studio). Canvas2D only: plays the baked character sprites, never
// renders GLB files. Data:
//   ../glb/index.json                 game atlases, entries 'characters/<stem>' (dir, bytes, clips, dirs)
//   ../glb/review/index.json          optional HD review atlases (?hd=1 only), entries '<stem>' (dir, cell, figurePx)
//   <dir>/atlas.json + atlas.png      schema compact-atlas/1 (frames, clips with fps/loop, mirror, pivot, figurePx)
// Scale is per atlas: figure height on screen = zoom x game size (35 px at 1x) for both game and HD sprites, so
// relative size is identical and HD only adds detail.

// Standalone previews are not part of the game registry or the Stone Age roster.
const params = new URLSearchParams(location.search);
const standalone = params.get('character') === 'axeman';
const initialUnit = (v) => !standalone && UNITS.includes(v) ? v : UNITS[0];
const UNITS = standalone ? ['axeman'] : [
  'clubman', 'spearman', 'villager_stone_age_male', 'villager_stone_age_female', 'stone_age_miner', 'stone_age_archer',
  'stone_age_chief', 'stone_age_scout', 'stone_age_shaman', 'stone_age_oldman', 'stone_age_stone_thrower'
];
// Display name, action-slot label and default clip per unit. Every unit defaults to the 'attack' clip; the action label
// names what that slot shows for its role.
const ROLES = {
  clubman: { name: 'Clubman', action: 'Club strike' },
  spearman: { name: 'Spearman', action: 'Thrust' },
  villager_stone_age_male: { name: 'Farmer', action: 'Hoe' },
  villager_stone_age_female: { name: 'Gatherer', action: 'Gather' },
  stone_age_miner: { name: 'Miner', action: 'Mine' },
  axeman: { name: 'Axeman', action: 'Chop' },
  stone_age_archer: { name: 'Archer', action: 'Shoot' },
  stone_age_chief: { name: 'Chief', action: 'Staff strike' },
  stone_age_scout: { name: 'Scout', action: 'Club strike' },
  stone_age_shaman: { name: 'Shaman', action: 'Staff cast' },
  stone_age_oldman: { name: 'Elder', action: 'Cane strike' },
  stone_age_stone_thrower: { name: 'Stone thrower', action: 'Sling' }
};
const DEFAULT_CLIP = 'attack';
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const GAME_PX = 35;                 // one figure at game size on screen (CSS px), as in the game
const DEFAULT_FIG_PX = 41;          // figure height in cell px of the game atlases (atlas.json pivot note); HD atlases carry figurePx
const FIT_FRACTION = 0.6;           // 'Fit' (default): figure height share of the stage height, leaves room above for action
const STAGE_FEET_Y = 0.8;           // feet line as share of stage height (figure centred, ground band below)
const TILE_FIG_FRACTION = 0.7;      // roster tiles: figure height share of the tile
const TILE_FEET_Y = 0.88;
const FIT_PAD = 6;                   // CSS px kept clear of the stage/tile edge in Fit
const FEET_SHADOW = 0.42;           // foot shadow half-width as share of figure height
const LAST_ZOOM_KEY = 'bodies.zoom';
const HD_ENABLED = !standalone && params.get('hd') === '1';

const state = {
  unit: initialUnit(params.get('character')), clip: DEFAULT_CLIP, dir: 'S', zoom: 'fit', speed: 1, playing: true, pixel: false, large: false, t: 0,
  source: 'game'                      // 'game' | 'hd' (hd only when ?hd=1 and the review index loaded)
};
// cache.units: game atlases for the roster and game-size stage (current roster). cache.hd: one HD atlas at a time.
const cache = { index: null, indexUrl: null, units: {}, hdIndex: null, hdIndexUrl: null, hd: null, hdPending: null,
  bytes: 0, decoded: 0, hdBytes: 0, hdDecoded: 0, hdLoads: 0 };
const $ = (sel) => document.querySelector(sel);
const stage = $('#stage'), statusEl = $('#status'), wrap = $('#stage-wrap'), rosterEl = $('#roster');

function setStatus(msg) { statusEl.textContent = msg || ''; statusEl.hidden = !msg; }
function kb(n) { return n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'; }

// ---- data -----------------------------------------------------------------
async function fetchBuf(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(url.pathname.split('/').slice(-2).join('/') + ' HTTP ' + r.status);
  return r.arrayBuffer();
}
async function fetchJson(url) { return JSON.parse(new TextDecoder().decode(await fetchBuf(url))); }
/** Content-revision cache key (mirrors glbUnits): index atlasRevision, else bytes-<n>, else null. */
function atlasRevisionFor(entry) {
  if (!entry) return null;
  if (typeof entry.atlasRevision === 'string' && entry.atlasRevision) return entry.atlasRevision;
  const b = Number(entry.bytes);
  return Number.isFinite(b) && b > 0 ? 'bytes-' + Math.round(b) : null;
}
function versionedUrl(url, revision) {
  if (!revision) return url;
  const u = new URL(url.href); u.searchParams.set('v', revision); return u;
}
function decodeImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(url.pathname.split('/').pop() + ' failed to decode'));
    img.src = url.href;
  });
}
// one atlas.json + atlas.png pair -> drawable record. Returns { atlas, img, frames, counts, mirror, dirs, figurePx, bytes }
async function loadAtlas(jsonUrl, bytesHint) {
  const atlas = await fetchJson(jsonUrl);
  const img = await decodeImage(versionedUrl(new URL(atlas.image, jsonUrl), new URL(jsonUrl).searchParams.get('v')));
  // Guard: never pair sidecar rects with a different-version PNG (dimensions must match metadata).
  const expW = atlas.size && atlas.size.w, expH = atlas.size && atlas.size.h;
  if (expW && expH && (img.naturalWidth !== expW || img.naturalHeight !== expH)) throw new Error('atlas size mismatch ' + img.naturalWidth + 'x' + img.naturalHeight + ' vs metadata ' + expW + 'x' + expH);
  const frames = new Map(); const counts = {};
  for (const f of atlas.frames) {
    frames.set(f.clip + '|' + f.dir + '|' + f.frame, f);
    if (f.dir === 'S') counts[f.clip] = (counts[f.clip] || 0) + 1;
  }
  const mirror = {};
  for (const [d, src] of Object.entries(atlas.mirror || {})) { const m = /^flip\((\w+)\)$/.exec(src); if (m) mirror[d] = m[1]; }
  const dirs = new Set([...(atlas.dirs || []), ...Object.keys(mirror)]);
  return { atlas, img, frames, counts, mirror, dirs, figurePx: atlas.figurePx || DEFAULT_FIG_PX, bytes: bytesHint || 0,
    decoded: img.naturalWidth * img.naturalHeight * 4 };
}
// game atlas for one unit (roster and game-size stage): status 'ready' | 'missing' | 'error'
async function loadUnit(stem) {
  if (cache.units[stem]) return cache.units[stem];
  const entry = standalone ? { dir: './axeman/' } : cache.index?.entries?.['characters/' + stem];
  if (!entry) return (cache.units[stem] = { stem, status: 'missing' });
  try {
    const rev = atlasRevisionFor(entry);
    const jsonUrl = versionedUrl(new URL(entry.dir + 'atlas.json', cache.indexUrl), rev);
    const rec = await loadAtlas(jsonUrl, entry.bytes);
    if (standalone) rec.bytes = performance.getEntriesByName(rec.img.src)[0]?.encodedBodySize || 0;
    cache.bytes += rec.bytes; cache.decoded += rec.decoded;
    return (cache.units[stem] = { stem, status: 'ready', ...rec });
  } catch (err) {
    return (cache.units[stem] = { stem, status: 'error', message: err.message });
  }
}
// HD review atlas for the selected unit only. Keeps exactly one HD atlas: switching unit drops the previous one.
async function loadHd(stem) {
  if (!cache.hdIndex) return null;
  if (cache.hd && cache.hd.stem === stem) return cache.hd;
  if (cache.hdPending && cache.hdPending.stem === stem) return cache.hdPending.promise;
  cache.hd = null;                                  // release previous HD atlas before fetching the next
  const entry = cache.hdIndex.entries && cache.hdIndex.entries[stem];
  if (!entry) return null;
  const promise = (async () => {
    try {
      const rev = atlasRevisionFor(entry);
      const rec = await loadAtlas(versionedUrl(new URL(entry.dir + 'atlas.json', cache.hdIndexUrl), rev), entry.bytes);
      cache.hdLoads++; cache.hdBytes = rec.bytes; cache.hdDecoded = rec.decoded;
      return (cache.hd = { stem, status: 'ready', ...rec });
    } catch (err) {
      setStatus('HD sprite unavailable, showing game sprite (' + err.message + ')');
      return null;
    } finally { cache.hdPending = null; }
  })();
  cache.hdPending = { stem, promise };
  return promise;
}

// ---- drawing ---------------------------------------------------------------
function clipInfo(u, clip) { return u && u.atlas && u.atlas.clips && u.atlas.clips[clip]; }
function hasClip(u, clip) { return !!(u && u.status === 'ready' && u.counts[clip]); }
function resolveDir(u, dir) { return u && u.status === 'ready' && u.dirs.has(dir) ? dir : null; }
// frame index for clip at time t (seconds); death holds its last frame, other clips loop
function frameAt(u, clip, t) {
  const n = u.counts[clip] || 1;
  const info = clipInfo(u, clip) || {};
  const k = Math.floor(t * (info.fps || 4) + 1e-9);
  if (info.loop === false) return Math.min(n - 1, Math.max(0, k));
  return ((k % n) + n) % n;
}
function fpsOf(u, clip) { const i = clipInfo(u, clip); return (i && i.fps) || 4; }
// CSS px per atlas px so that the figure is `mult` x game size (figure = 35 px at 1x), whatever the atlas resolution
function pxPerAtlas(u, mult) { return (mult * GAME_PX) / u.figurePx; }
// extents of every frame of the atlas relative to the feet pivot, in figure heights (constant across poses).
// A frame covers x in [offsetX - pivot.x, +w] and y in [offsetY - pivot.y, +h]; up/down/side are the furthest reaches.
function extentsOf(u) {
  if (u.ext) return u.ext;
  let up = 0, down = 0, side = 0;
  for (const f of u.atlas.frames) {
    const x0 = f.offsetX - f.pivot.x, y0 = f.offsetY - f.pivot.y;
    up = Math.max(up, -y0);
    down = Math.max(down, y0 + f.h);
    side = Math.max(side, Math.abs(x0), Math.abs(x0 + f.w));
  }
  u.ext = { up: up / u.figurePx, down: down / u.figurePx, side: side / u.figurePx };
  return u.ext;
}
// largest multiple of game size (<= maxMult) at which every frame of the unit stays inside the box with FIT_PAD clearance.
// feetFrac = feet line as share of box height; the figure's up/down/side reach must fit in the space left by that anchor.
function safeMult(u, cssW, cssH, feetFrac, maxMult) {
  const e = extentsOf(u);
  const up = cssH * feetFrac - FIT_PAD, down = cssH * (1 - feetFrac) - FIT_PAD, side = cssW / 2 - FIT_PAD;
  let m = maxMult;
  if (e.up > 0) m = Math.min(m, up / (GAME_PX * e.up));
  if (e.down > 0) m = Math.min(m, down / (GAME_PX * e.down));
  if (e.side > 0) m = Math.min(m, side / (GAME_PX * e.side));
  return Math.max(0.5, m);
}

// draws one figure with feet at (x, y) in CSS px; scale = CSS px per atlas px
function drawUnit(ctx, u, o) {
  if (!u || u.status !== 'ready') return;
  const clip = hasClip(u, o.clip) ? o.clip : 'idle';
  const wanted = resolveDir(u, o.dir) || 'S';
  const src = u.mirror[wanted] || wanted;
  const flip = !!u.mirror[wanted];
  const f = u.frames.get(clip + '|' + src + '|' + frameAt(u, clip, o.t));
  if (!f) return;
  ctx.save();
  ctx.imageSmoothingEnabled = !o.pixel;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(o.x, o.y);
  ctx.scale((flip ? -1 : 1) * o.scale, o.scale);
  ctx.drawImage(u.img, f.x, f.y, f.w, f.h, f.offsetX - f.pivot.x, f.offsetY - f.pivot.y, f.w, f.h);
  ctx.restore();
}
// canvas sized to its CSS box at device pixel ratio (capped at 2 for iPad memory)
function fitCanvas(c) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = Math.max(1, c.clientWidth), cssH = Math.max(1, c.clientHeight);
  const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  return { ctx, cssW, cssH };
}
// soft foot shadow under the feet (warm, low contrast); rx follows the figure's on-screen height
function drawShadow(ctx, x, y, u, scale) {
  const rx = u.figurePx * scale * FEET_SHADOW, ry = rx * 0.22;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, 'rgba(58, 40, 22, 0.34)');
  g.addColorStop(1, 'rgba(58, 40, 22, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// the sprite set the stage shows for the selected unit: HD when chosen and loaded, otherwise the game atlas
function stageRecord() {
  const game = cache.units[state.unit];
  if (state.source === 'hd' && cache.hd && cache.hd.stem === state.unit && hasClip(cache.hd, state.clip)) return { u: cache.hd, source: 'hd' };
  return { u: game, source: 'game' };
}

// ---- render ----------------------------------------------------------------
function renderStage() {
  const { ctx, cssW, cssH } = fitCanvas(stage);
  const { u } = stageRecord();
  if (!u || u.status !== 'ready') return;
  const mult = state.zoom === 'fit' ? safeMult(u, cssW, cssH, STAGE_FEET_Y, (FIT_FRACTION * cssH) / GAME_PX) : state.zoom;
  const scale = pxPerAtlas(u, mult);
  const x = cssW / 2, y = cssH * STAGE_FEET_Y;
  drawShadow(ctx, x, y, u, scale);
  drawUnit(ctx, u, { x, y, scale, clip: state.clip, dir: state.dir, t: state.t, pixel: state.pixel });
}
function renderTiles() {
  for (const tile of rosterEl.querySelectorAll('.unit-tile')) {
    const c = tile.querySelector('canvas');
    const { ctx, cssW, cssH } = fitCanvas(c);
    const u = cache.units[tile.dataset.stem];
    if (!u || u.status !== 'ready') continue;
    const scale = pxPerAtlas(u, safeMult(u, cssW, cssH, TILE_FEET_Y, (TILE_FIG_FRACTION * cssH) / GAME_PX));
    const x = cssW / 2, y = cssH * TILE_FEET_Y;
    drawShadow(ctx, x, y, u, scale);
    drawUnit(ctx, u, { x, y, scale, clip: state.clip, dir: state.dir, t: state.t, pixel: state.pixel });
  }
}
function clipLabel(clip, stem) { return clip === 'attack' && ROLES[stem] ? ROLES[stem].action : clip === 'ground_slam' ? 'Ground Slam' : clip === 'recover' ? 'Recover' : clip; }
function updateCaption() {
  const u = cache.units[state.unit];
  const R = ROLES[state.unit] || { name: state.unit, action: '' };
  const { u: shown, source } = stageRecord();
  $('#sa-name').textContent = R.name;
  $('#sa-name').title = state.unit;
  $('#role-note').textContent = 'Action: ' + R.action + '.';
  const badge = $('#src-badge');
  badge.textContent = (standalone ? 'Preview · ' : source === 'hd' ? 'HD sprite · ' : 'Game sprite · ') + (shown && shown.atlas ? shown.atlas.cell.w : '') + ' px cells';
  badge.dataset.kind = source;
  const meta = $('#sa-meta');
  if (!u) { meta.textContent = 'Loading…'; $('#sa-frame').textContent = '0 / 0'; return; }
  if (u.status === 'missing') { meta.textContent = 'Not baked yet.'; $('#sa-frame').textContent = '0 / 0'; return; }
  if (u.status === 'error') { meta.textContent = 'Sprite failed to load: ' + u.message; $('#sa-frame').textContent = '0 / 0'; return; }
  const clip = hasClip(u, state.clip) ? state.clip : 'idle';
  const n = u.counts[clip] || 0;
  meta.textContent = clipLabel(clip, state.unit) + ' · ' + (resolveDir(u, state.dir) || 'S') + ' · ' + fpsOf(u, clip) + ' fps · figure ' + GAME_PX + ' px at game size';
  $('#sa-frame').textContent = (n ? frameAt(u, clip, state.t) + 1 : 0) + ' / ' + n;
}
function render() { renderStage(); renderTiles(); updateCaption(); }

// ---- controls --------------------------------------------------------------
function reflect() {
  const u = cache.units[state.unit];
  const R = ROLES[state.unit];
  document.querySelectorAll('[data-clip]').forEach(b => {
    if (b.dataset.clip === 'attack' && R) b.textContent = R.action;
    const ok = !u || u.status !== 'ready' || hasClip(u, b.dataset.clip);
    b.disabled = !ok;
    if (b.dataset.clip === 'gather') b.hidden = !hasClip(u, 'gather');
    if (b.classList.contains('chief-only')) b.hidden = !(state.unit === 'stone_age_chief' && hasClip(u, b.dataset.clip));
    if (b.classList.contains('shaman-only')) b.hidden = !(state.unit === 'stone_age_shaman' && hasClip(u, b.dataset.clip));
    b.setAttribute('aria-pressed', String(state.clip === b.dataset.clip));
  });
  document.querySelectorAll('[data-dir]').forEach(b => {
    const ok = !u || u.status !== 'ready' || !!u.dirs.has(b.dataset.dir);
    b.disabled = !ok;
    b.setAttribute('aria-pressed', String(state.dir === b.dataset.dir));
  });
  document.querySelectorAll('[data-zoom]').forEach(b => b.setAttribute('aria-pressed', String(String(state.zoom) === b.dataset.zoom)));
  document.querySelectorAll('[data-speed]').forEach(b => b.setAttribute('aria-pressed', String(state.speed === Number(b.dataset.speed))));
  document.querySelectorAll('button[data-source]').forEach(b => {
    b.setAttribute('aria-pressed', String(state.source === b.dataset.source));
    b.hidden = b.dataset.source === 'hd' && !cache.hdIndex;
  });
  $('#source-group').hidden = !cache.hdIndex;
  const play = $('#play');
  play.textContent = state.playing ? 'Pause' : 'Play';
  play.setAttribute('aria-pressed', String(state.playing));
  $('#pixel').setAttribute('aria-pressed', String(state.pixel));
  const big = $('#large-toggle');
  big.textContent = state.large ? 'Close' : 'Enlarge';
  big.setAttribute('aria-pressed', String(state.large));
  wrap.classList.toggle('is-large', state.large);
  document.body.classList.toggle('is-large-open', state.large);
  $('#info-baked').textContent = Object.values(cache.units).filter(x => x.status === 'ready').length + ' / ' + UNITS.length;
  $('#info-bytes').textContent = kb(cache.bytes);
  $('#info-decoded').textContent = kb(cache.decoded);
  $('#info-hd').textContent = cache.hdIndex ? (cache.hd && cache.hd.stem === state.unit ? 'loaded: ' + kb(cache.hdBytes) : 'one unit at a time') : 'not available';
}
function buildRoster() {
  rosterEl.textContent = '';
  for (const stem of UNITS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'unit-tile';
    b.dataset.stem = stem;
    b.setAttribute('aria-pressed', String(stem === state.unit));
    b.title = ROLES[stem].name;
    const c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    const n = document.createElement('span');
    n.className = 'tile-name';
    n.textContent = ROLES[stem].name;
    const r = document.createElement('span');
    r.className = 'tile-role';
    r.textContent = ROLES[stem].action;
    b.append(c, n, r);
    b.addEventListener('click', () => select(stem));
    rosterEl.append(b);
  }
}
function refreshRosterStatus() {
  for (const tile of rosterEl.querySelectorAll('.unit-tile')) {
    const u = cache.units[tile.dataset.stem];
    tile.classList.toggle('is-missing', !u || u.status !== 'ready');
    tile.setAttribute('aria-pressed', String(tile.dataset.stem === state.unit));
  }
}
async function select(stem) {
  state.unit = stem;
  state.t = 0;
  const u = await loadUnit(stem);
  if (state.unit !== stem) return;
  if (!hasClip(u, state.clip)) state.clip = DEFAULT_CLIP;
  if (state.source === 'hd') {
    const hd = await loadHd(stem);
    if (!hd && state.unit === stem) { state.source = 'game'; }
  } else if (cache.hd && cache.hd.stem !== stem) {
    cache.hd = null;                               // leaving HD: release the sprite too
  }
  reflect(); refreshRosterStatus(); render();
}
async function setSource(src) {
  if (src === 'hd' && !cache.hdIndex) return;
  state.source = src;
  if (src === 'hd') {
    setStatus('Loading HD sprite…');
    const hd = await loadHd(state.unit);
    setStatus('');
    if (!hd) { state.source = 'game'; setStatus('HD sprite not available for this unit; showing game sprite.'); }
  } else {
    cache.hd = null;                               // game mode frees the HD atlas
    cache.hdPending = null;
  }
  reflect(); render();
}
function stepFrame(dir) {
  const u = cache.units[state.unit];
  const clip = u && hasClip(u, state.clip) ? state.clip : 'idle';
  const fps = fpsOf(u || {}, clip);
  const k = Math.floor(state.t * fps + 1e-9);
  state.t = (dir > 0 ? k + 1 : Math.max(0, Math.ceil(state.t * fps - 1e-9) - 1)) / fps;
  state.playing = false;
  reflect(); render();
}
function setZoom(v) {
  state.zoom = v === 'fit' ? 'fit' : Number(v);
  try { localStorage.setItem(LAST_ZOOM_KEY, String(state.zoom)); } catch (_) { /* private mode */ }
  reflect(); render();
}
function bind() {
  document.querySelectorAll('[data-clip]').forEach(b => b.addEventListener('click', () => { state.clip = b.dataset.clip; state.t = 0; reflect(); render(); }));
  document.querySelectorAll('[data-dir]').forEach(b => b.addEventListener('click', () => { state.dir = b.dataset.dir; reflect(); render(); }));
  document.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => setZoom(b.dataset.zoom)));
  document.querySelectorAll('[data-speed]').forEach(b => b.addEventListener('click', () => { state.speed = Number(b.dataset.speed); reflect(); }));
  document.querySelectorAll('button[data-source]').forEach(b => b.addEventListener('click', () => setSource(b.dataset.source)));
  $('#play').addEventListener('click', () => { state.playing = !state.playing; reflect(); });
  $('#prev').addEventListener('click', () => stepFrame(-1));
  $('#next').addEventListener('click', () => stepFrame(1));
  $('#pixel').addEventListener('click', () => { state.pixel = !state.pixel; reflect(); render(); });
  $('#large-toggle').addEventListener('click', () => { state.large = !state.large; reflect(); render(); });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && state.large) { state.large = false; reflect(); render(); return; }
    if (e.target !== document.body) return;   // keep Space/arrows for focused buttons
    if (e.code === 'Space') { e.preventDefault(); state.playing = !state.playing; reflect(); }
    else if (e.code === 'ArrowRight') stepFrame(1);
    else if (e.code === 'ArrowLeft') stepFrame(-1);
  });
  if (window.ResizeObserver) new ResizeObserver(() => render()).observe(wrap);
  window.addEventListener('resize', () => render());
}

let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (state.playing) state.t += dt * state.speed;
  render();
  requestAnimationFrame(tick);
}

// test / debug hook (read-only apart from the calls below)
window.bodiesStudio = {
  state, select, setSource, stepFrame, render,
  units: UNITS.slice(),
  stats() {
    return { bytes: cache.bytes, decoded: cache.decoded, hdBytes: cache.hdBytes, hdDecoded: cache.hdDecoded, hdLoads: cache.hdLoads,
      hdLoaded: cache.hd ? cache.hd.stem : null, hdAvailable: !!cache.hdIndex,
      ready: Object.values(cache.units).filter(x => x.status === 'ready').map(x => x.stem),
      missing: Object.values(cache.units).filter(x => x.status !== 'ready').map(x => x.stem) };
  },
  inkCount() {
    const d = stage.getContext('2d').getImageData(0, 0, stage.width, stage.height).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n;
  }
};

(async function init() {
  if (standalone) {
    document.title = 'Axeman · Character Studio · Singularity';
    $('h1').textContent = 'Axeman preview';
    $('.sa-roster').hidden = true;
  }
  bind();
  if (!standalone) buildRoster();
  try { const z = Number(localStorage.getItem(LAST_ZOOM_KEY)); if ([1, 2, 4].includes(z)) state.zoom = z; else if (localStorage.getItem(LAST_ZOOM_KEY) === 'fit') state.zoom = 'fit'; } catch (_) { /* ignore */ }
  try {
    cache.indexUrl = standalone ? import.meta.url : new URL('../glb/index.json', import.meta.url);
    if (!standalone) cache.index = await fetchJson(cache.indexUrl);
    await Promise.all(UNITS.map(loadUnit));
    setStatus('');
  } catch (err) { setStatus('Load failed: ' + err.message); }
  for (const stem of UNITS) if (!cache.units[stem]) cache.units[stem] = { stem, status: 'missing' };
  if (HD_ENABLED) {
    try {
      cache.hdIndexUrl = new URL('../glb/review/index.json', import.meta.url);
      cache.hdIndex = await fetchJson(cache.hdIndexUrl);
      state.source = 'hd';
      const hd = await loadHd(state.unit);
      if (!hd) state.source = 'game';
    } catch (_) { cache.hdIndex = null; state.source = 'game'; }
  }
  const firstReady = UNITS.find(s => cache.units[s].status === 'ready');
  if (firstReady && cache.units[state.unit].status !== 'ready') state.unit = firstReady;
  const u = cache.units[state.unit];
  if (u && u.status === 'ready' && !hasClip(u, state.clip)) state.clip = 'idle';
  reflect(); refreshRosterStatus(); render();
  requestAnimationFrame(tick);
  document.body.dataset.ready = '1';
})();
