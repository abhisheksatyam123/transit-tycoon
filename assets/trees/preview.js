/**
 * Tree sprite gallery. Draws the baked static tree atlases listed in assets/sprites/index.json
 * (entries 'trees/<id>': atlas.json + atlas.png). Never loads raw 3D models.
 *
 * Atlas contract (T2, compact-atlas/1, kind 'static', clip 'static'):
 *   frames[]: { rot (baked model yaw, deg), x, y, w, h (rect in atlas), pivotInRect:{x,y} (root = trunk base) }
 * Yaw: discrete baked angles only (no cross-fade). Fit: per tree, from the real sprite extents
 * (left/right/up/down around the root over all baked yaws), so the size never changes on rotation.
 * Wind: treeSway(t, seed, id) (wind.js), a shear about the root: a point h px above it moves dx = v*h.
 * Frames are only redrawn when something changes; the RAF loop runs only while wind is on.
 */
import { TREES } from './catalog.js';
import { treeSway } from './wind.js';

const INDEX_URL = new URL('../sprites/index.json', import.meta.url);
const FIT_W = 0.84; // share of canvas width for the widest sprite side pair at scale 100%
const FIT_H = 0.84; // share of canvas height for up+down at scale 100%
const SHADOW_SHARE = 0.92; // shadow radius as a share of the tree's half-width

const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
const els = {
  gallery: $('gallery'), status: $('status'), yaw: $('yaw'), yawOut: $('yaw-out'),
  scale: $('scale'), scaleOut: $('scale-out'), wind: $('wind'), shadow: $('shadow'),
  reset: $('reset'), focus: $('focus'), focusCanvas: $('focus-canvas'),
  focusGroup: $('focus-group'), focusName: $('focus-name'), focusMeta: $('focus-meta'),
  focusClose: $('focus-close'), filters: document.querySelector('.filters'),
};

const state = {
  yawDeg: null, scale: 1, wind: !reduceMotion, shadow: true, group: 'all', focusId: null,
};
const views = []; // { id, name, group, seed, card, canvas, ctx, atlas, fit }
let focusView = null;
let returnFocus = null;
let savedScroll = 0;
let rafId = 0;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed: ' + url));
    img.src = url;
  });
}

/** Fetch one tree atlas and compute its fit extents. */
async function loadTreeAtlas(entry) {
  const base = new URL(entry.dir, INDEX_URL);
  const [json, img] = await Promise.all([
    fetch(new URL('atlas.json', base)).then((r) => {
      if (!r.ok) throw new Error('atlas.json ' + r.status);
      return r.json();
    }),
    loadImage(new URL('atlas.png', base).href),
  ]);
  const frames = (Array.isArray(json.frames) ? json.frames : [])
    .filter((f) => f && f.clip === 'static' && f.pivotInRect && Number.isFinite(f.rot) && f.w > 0 && f.h > 0)
    .sort((a, b) => a.rot - b.rot);
  if (!frames.length) throw new Error('no static frames');
  // Actual sprite extents around the root across every baked yaw.
  const ext = { left: 0, right: 0, up: 0, down: 0 };
  for (const f of frames) {
    const px = f.pivotInRect.x;
    const py = f.pivotInRect.y;
    ext.left = Math.max(ext.left, px);
    ext.right = Math.max(ext.right, f.w - px);
    ext.up = Math.max(ext.up, py);
    ext.down = Math.max(ext.down, f.h - py);
  }
  return { img, frames, ext };
}

/** Frame whose baked rot equals yaw, or the nearest one (cyclic). */
function frameFor(atlas, yawDeg) {
  let best = atlas.frames[0];
  let bestD = Infinity;
  for (const f of atlas.frames) {
    const d = Math.abs(((f.rot - yawDeg) % 360 + 540) % 360 - 180);
    if (d < bestD) { bestD = d; best = f; }
  }
  return best;
}

/** Baked yaw set across all loaded trees (sorted unique). */
function bakedYaws() {
  const set = new Set();
  for (const v of views) if (v.atlas) for (const f of v.atlas.frames) set.add(f.rot);
  return [...set].sort((a, b) => a - b);
}

function sizeCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth));
  const h = Math.max(1, Math.round(canvas.clientHeight));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  return { w, h, dpr };
}

function drawShadow(ctx, cx, cy, rx) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, 0.26);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, 'rgba(40,36,24,0.42)');
  g.addColorStop(0.6, 'rgba(40,36,24,0.2)');
  g.addColorStop(1, 'rgba(40,36,24,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Draw one view at time t (seconds). */
function drawView(view, t) {
  const { ctx, canvas, atlas } = view;
  if (!ctx || !canvas) return;
  const { w, h, dpr } = sizeCanvas(canvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!atlas) {
    ctx.fillStyle = '#6d6a60';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Sprite not baked yet', w / 2, h / 2);
    return;
  }
  const f = frameFor(atlas, state.yawDeg ?? 0);
  const e = atlas.ext;
  // Root sits so the lower extent clears the bottom edge; k fits all four sides at scale 1.
  const kFit = Math.min((w * FIT_W) / (2 * Math.max(e.left, e.right)), (h * FIT_H) / (e.up + e.down));
  const k = kFit * state.scale;
  const margin = h * (1 - FIT_H) / 2;
  const rootX = w / 2;
  const rootY = h - margin - e.down * k; // lower extent clears the bottom by the margin
  const sway = state.wind ? treeSway(t, view.seed, view.id) : 0;

  if (state.shadow) {
    const half = Math.max(e.left, e.right) * k * SHADOW_SHARE;
    drawShadow(ctx, rootX, rootY, Math.max(half, 4));
  }
  ctx.save();
  ctx.translate(rootX, rootY);
  ctx.transform(1, 0, -sway, 1, 0, 0); // root-anchored shear (T3 contract)
  ctx.drawImage(atlas.img, f.x, f.y, f.w, f.h, -f.pivotInRect.x * k, -f.pivotInRect.y * k, f.w * k, f.h * k);
  ctx.restore();
}

/** Schedules one frame. Continuous only while wind is on. */
function requestFrame() {
  if (rafId) return;
  rafId = requestAnimationFrame(tick);
}

function tick(now) {
  rafId = 0;
  const t = now / 1000;
  for (const v of views) {
    if (v.card && v.card.classList.contains('hidden')) continue;
    drawView(v, t);
  }
  if (focusView && !els.focus.hidden) drawView(focusView, t);
  if (state.wind) requestFrame();
}

/** Mark everything stale and draw once (used when controls change while wind is off). */
function redraw() {
  requestFrame();
}

function renderYawButtons() {
  const yaws = bakedYaws();
  els.yaw.innerHTML = '';
  if (!yaws.length) return;
  if (state.yawDeg === null || !yaws.includes(state.yawDeg)) state.yawDeg = yaws[0];
  for (const y of yaws) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'yaw-btn';
    b.dataset.yaw = String(y);
    b.textContent = y + '°';
    b.setAttribute('aria-pressed', String(y === state.yawDeg));
    b.addEventListener('click', () => { state.yawDeg = y; refreshControls(); redraw(); });
    els.yaw.appendChild(b);
  }
}

function refreshControls() {
  els.yawOut.textContent = state.yawDeg === null ? '—' : state.yawDeg + '°';
  for (const b of els.yaw.querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.yaw) === state.yawDeg));
  }
  els.scaleOut.textContent = Math.round(state.scale * 100) + '%';
  els.scale.value = String(Math.round(state.scale * 100));
  els.wind.setAttribute('aria-pressed', String(state.wind));
  els.shadow.setAttribute('aria-pressed', String(state.shadow));
}

function applyFilter() {
  for (const v of views) {
    if (!v.card) continue;
    v.card.classList.toggle('hidden', !(state.group === 'all' || v.group === state.group));
  }
  for (const chip of els.filters.querySelectorAll('.chip')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.group === state.group));
  }
  redraw();
}

function openFocus(view) {
  if (els.focus.hidden) {
    // Remember where the user was so Close can put them back.
    returnFocus = view.button || null;
    savedScroll = window.scrollY;
  }
  focusView = {
    id: view.id, seed: view.seed, canvas: els.focusCanvas,
    ctx: els.focusCanvas.getContext('2d'), get atlas() { return view.atlas; },
  };
  state.focusId = view.id;
  els.focusGroup.textContent = view.group;
  els.focusName.textContent = view.name;
  els.focusMeta.textContent = view.id + ' · ' + (view.atlas
    ? view.atlas.frames.length + ' baked yaws (' + view.atlas.frames.map((f) => f.rot + '°').join(', ') + ')'
    : 'not baked yet');
  els.focus.hidden = false;
  els.focusClose.focus({ preventScroll: true });
  els.focus.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
  redraw();
}

function closeFocus() {
  if (els.focus.hidden) return;
  els.focus.hidden = true;
  focusView = null;
  state.focusId = null;
  if (returnFocus) returnFocus.focus({ preventScroll: true });
  window.scrollTo({ top: savedScroll, behavior: 'auto' });
  returnFocus = null;
}

function buildCard(view) {
  const figure = document.createElement('figure');
  figure.className = 'card';
  figure.dataset.group = view.group;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pick';
  button.setAttribute('aria-label', view.name + ', open large preview');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', view.name + ' sprite preview');
  button.appendChild(canvas);
  const cap = document.createElement('div');
  cap.className = 'cap';
  cap.innerHTML = '<span class="tag"></span><span class="name"></span><span class="id"></span>';
  cap.querySelector('.tag').textContent = view.group;
  cap.querySelector('.name').textContent = view.name;
  cap.querySelector('.id').textContent = view.id;
  button.appendChild(cap);
  view.button = button;
  button.addEventListener('click', () => openFocus(view));
  figure.appendChild(button);
  els.gallery.appendChild(figure);
  view.card = figure;
  view.canvas = canvas;
  view.ctx = canvas.getContext('2d');
}

async function init() {
  for (const t of TREES) {
    const view = { id: t.id, name: t.name, group: t.group, seed: TREES.indexOf(t) + 1, atlas: null };
    views.push(view);
    buildCard(view);
  }
  refreshControls();
  applyFilter();
  redraw();

  let index;
  try {
    const res = await fetch(INDEX_URL);
    if (!res.ok) throw new Error('index.json ' + res.status);
    index = await res.json();
  } catch (err) {
    els.status.textContent = 'Could not read assets/sprites/index.json: ' + err.message;
    return;
  }
  const entries = (index && index.entries) || {};
  let loaded = 0;
  let missing = 0;
  await Promise.all(views.map(async (view) => {
    const entry = entries['trees/' + view.id];
    if (!entry || entry.kind !== 'static' || !entry.dir) { missing++; return; }
    try {
      view.atlas = await loadTreeAtlas(entry);
      loaded++;
    } catch (err) {
      missing++;
      console.warn('[trees] ' + view.id + ': ' + err.message);
    }
  }));
  for (const v of views) if (v.card) v.card.classList.toggle('missing', !v.atlas);
  renderYawButtons();
  refreshControls();
  els.status.textContent = missing ? loaded + ' of ' + views.length + ' trees baked; ' + missing + ' not available yet.' : '';
  if (state.focusId) {
    const v = views.find((x) => x.id === state.focusId);
    if (v) openFocus(v);
  }
  redraw();
  window.__treeGallery = { loaded, missing, total: views.length, yaws: bakedYaws(), wind: state.wind };
}

// Controls
els.scale.addEventListener('input', () => { state.scale = Number(els.scale.value) / 100; refreshControls(); redraw(); });
els.wind.addEventListener('click', () => { state.wind = !state.wind; refreshControls(); requestFrame(); });
els.shadow.addEventListener('click', () => { state.shadow = !state.shadow; refreshControls(); redraw(); });
els.reset.addEventListener('click', () => {
  state.scale = 1;
  const yaws = bakedYaws();
  if (yaws.length) state.yawDeg = yaws[0];
  refreshControls(); redraw();
});
els.focusClose.addEventListener('click', () => { closeFocus(); redraw(); });
els.filters.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (chip) { state.group = chip.dataset.group; applyFilter(); }
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'w') els.wind.click();
  else if (k === 's') els.shadow.click();
  else if (k === '0') els.reset.click();
  else if (k === 'escape' && !els.focus.hidden) { closeFocus(); redraw(); }
});
window.addEventListener('resize', redraw);
if (typeof ResizeObserver === 'function') new ResizeObserver(redraw).observe(els.gallery);

init();
