import { MODELS, CLIPS, createRig } from './rig.js';

const NS = 'http://www.w3.org/2000/svg';
const FULL = { x: -245, y: -75, w: 490, h: 475 };
const HEAD_VIEW = '-64 -10 128 128';
const GROUND_Y = 350;
const ZOOM_LEVELS = [0.8, 1, 1.25, 1.6, 2, 2.5];
const DEFAULT_MODEL = 'medieval';

// Five swatches per hero for the lineup sheet: skin, hair, cloth, metal, accent.
const PALETTES = {
  stone: ['#bd754f', '#3b2a22', '#8a5a3c', '#e9dcc4', '#c99a3c'],
  bronze: ['#df9864', '#2b2226', '#b07a3a', '#9b3b34', '#efe3c8'],
  medieval: ['#f3bb93', '#c8a25a', '#8e9aa6', '#a23b3b', '#d6a23c'],
  steam: ['#e6a073', '#5b4a3f', '#b98b43', '#2f6f6b', '#3a3a44'],
  cyber: ['#efb484', '#1e2a3a', '#39b5c9', '#6a4ea3', '#4a5260'],
  ai: ['#9fb3c8', '#2a3442', '#bfe3ef', '#2f63a0', '#6b7787'],
};
const paletteFor = (model) => PALETTES[model.id] || [model.color];

const CLIP_ICONS = {
  idle: '<path d="M12 3.2a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Z"/><path d="M8.5 9.5h7l1 6h-2.2l-.8 5h-1.8l-.8-5h-.4l-.8 5H7.6l-.8-5H5Z"/><path d="M4 8.5c-.9 1.3-.9 4.7 0 6M20 8.5c.9 1.3.9 4.7 0 6"/>',
  walk: '<ellipse cx="8.2" cy="7.5" rx="2.3" ry="3.4" transform="rotate(-12 8.2 7.5)"/><ellipse cx="15.8" cy="16.5" rx="2.3" ry="3.4" transform="rotate(12 15.8 16.5)"/>',
  run: '<path d="M2.5 8.5h6M4.5 12.5h8M2.5 16.5h5"/><circle cx="16.5" cy="5.5" r="2"/><path d="M14.5 9.5 11.5 14l4 2.2-1 5.3"/>',
  attack: '<path d="M4.5 19.5 19.5 4.5"/><path d="M13.5 4.5h6v6"/><path d="M4.5 12.5c3.4 0 6.4 2.4 7 7"/>',
  guard: '<path d="M12 3 19 6v5.2c0 4.6-3 8.2-7 9.8-4-1.6-7-5.2-7-9.8V6Z"/><path d="M12 7.5v9"/>',
  victory: '<path d="M12 3.2 14.6 8.6l5.9.8-4.3 4.1 1 5.8L12 16.6l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8Z"/>',
};
const ICON_FALLBACK = '<circle cx="12" cy="12" r="7"/>';

const $ = (sel) => document.querySelector(sel);
const els = {
  roster: $('#roster'),
  hero: $('#hero'),
  guides: $('#guides'),
  stage: $('#stage'),
  status: $('#status'),
  heroName: $('#hero-name'),
  heroEra: $('#hero-era'),
  swatch: $('#hero-swatch'),
  zoomLevel: $('#zoom-level'),
  zoomIn: $('#zoom-in'),
  zoomOut: $('#zoom-out'),
  zoomFit: $('#zoom-fit'),
  bones: $('#bones'),
  lineup: $('#lineup'),
  lineupLabel: document.querySelector('#lineup span'),
  studio: document.querySelector('.studio'),
  lineupPanel: $('#lineup-panel'),
  lineupGrid: $('#lineup-grid'),
  preview: document.querySelector('.preview'),
  rosterAside: document.querySelector('.roster'),
  console: $('#console'),
  play: $('#play'),
  playIcon: document.querySelector('#play .ic-play'),
  pauseIcon: document.querySelector('#play .ic-pause'),
  playLabel: $('#play-label'),
  restart: $('#restart'),
  scrub: $('#scrub'),
  readout: $('#readout'),
  clips: $('#clips'),
};

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const models = MODELS;
const clipList = CLIPS;

const state = {
  modelIndex: Math.max(0, models.findIndex((m) => m.id === DEFAULT_MODEL)),
  clipIndex: Math.max(0, clipList.findIndex((c) => c.id === 'idle')),
  phase: 0,
  speed: 1,
  playing: !reduceMotion,
  zoomIndex: ZOOM_LEVELS.indexOf(1),
  focus: { x: 0, y: FULL.y + FULL.h / 2 },
  bones: false,
  lineup: false,
  wasPlaying: false,
  rig: null,
  raf: 0,
  last: 0,
  rafPending: false,
};

const currentModel = () => models[state.modelIndex];
const currentClip = () => clipList[state.clipIndex];
const zoom = () => ZOOM_LEVELS[state.zoomIndex];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fullViewString = () => `${FULL.x} ${FULL.y} ${FULL.w} ${FULL.h}`;

function el(tag, attrs = {}, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function setStatus(message) {
  els.status.textContent = message || '';
  els.status.hidden = !message;
}

/* ---------- view ---------- */

function viewBox() {
  const z = zoom();
  const w = FULL.w / z;
  const h = FULL.h / z;
  return { x: state.focus.x - w / 2, y: state.focus.y - h / 2, w, h };
}

function applyView() {
  const v = viewBox();
  els.hero.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  drawGuides(v);
  els.zoomLevel.textContent = `${Math.round(zoom() * 100)}%`;
  els.zoomOut.disabled = state.lineup || state.zoomIndex === 0;
  els.zoomIn.disabled = state.lineup || state.zoomIndex === ZOOM_LEVELS.length - 1;
}

function drawGuides(v) {
  const k = v.h / FULL.h; // constant on-screen size for labels and ticks
  const fs = 11 * k;
  const tickMinor = 6 * k;
  const tickMajor = 13 * k;
  const x0 = v.x + v.w * 0.03;
  const right = v.x + v.w;
  const bottom = v.y + v.h;
  const parts = [];
  parts.push(
    '<defs><radialGradient id="gshadow" cx="50%" cy="50%" r="50%">' +
    '<stop offset="0" stop-color="#22497a" stop-opacity=".34"/>' +
    '<stop offset=".6" stop-color="#22497a" stop-opacity=".12"/>' +
    '<stop offset="1" stop-color="#22497a" stop-opacity="0"/></radialGradient></defs>',
  );
  // ground shadow lies beneath the hero (guides layer is behind the rig)
  parts.push(`<ellipse cx="0" cy="${GROUND_Y}" rx="128" ry="16" fill="url(#gshadow)" stroke="none"/>`);
  // centre axis and ground line
  parts.push(`<line x1="0" y1="${v.y}" x2="0" y2="${bottom}" stroke-opacity=".16" vector-effect="non-scaling-stroke" stroke-width="1"/>`);
  parts.push(`<line x1="${v.x}" y1="${GROUND_Y}" x2="${right}" y2="${GROUND_Y}" stroke-opacity=".38" vector-effect="non-scaling-stroke" stroke-width="1"/>`);
  // size ruler: height above the feet, marked every 25 units
  parts.push(`<line x1="${x0}" y1="${v.y}" x2="${x0}" y2="${bottom}" stroke-opacity=".3" vector-effect="non-scaling-stroke" stroke-width="1"/>`);
  for (let y = Math.ceil(v.y / 25) * 25; y <= bottom; y += 25) {
    const major = ((GROUND_Y - y) % 100 + 100) % 100 === 0;
    const len = major ? tickMajor : tickMinor;
    parts.push(`<line x1="${x0}" y1="${y}" x2="${x0 + len}" y2="${y}" stroke-opacity="${major ? 0.7 : 0.4}" vector-effect="non-scaling-stroke" stroke-width="1"/>`);
    if (major) {
      parts.push(`<text x="${x0 + tickMajor + fs * 0.4}" y="${y + fs * 0.35}" font-size="${fs}">${GROUND_Y - y}</text>`);
    }
  }
  parts.push(`<text x="${right - fs * 0.4}" y="${GROUND_Y - fs * 0.5}" font-size="${fs}" text-anchor="end">GROUND</text>`);
  els.guides.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  els.guides.innerHTML = parts.join('');
}

/* ---------- hero ---------- */

function mountHero() {
  const model = currentModel();
  els.hero.replaceChildren();
  els.hero.setAttribute('aria-label', `${model.name}, ${model.era}`);
  els.heroName.textContent = model.name;
  els.heroEra.textContent = model.era;
  els.swatch.style.background = model.color;
  try {
    state.rig = createRig(els.hero, model.id);
    if (state.bones && typeof state.rig.setBones === 'function') state.rig.setBones(true);
    setStatus('');
  } catch (err) {
    state.rig = null;
    setStatus('Rig unavailable for this character.');
    console.error('[character-studio] createRig failed', err);
  }
  applyView();
  render();
}

function render() {
  if (state.rig) {
    try {
      state.rig.pose(currentClip().id, state.phase);
    } catch (err) {
      console.error('[character-studio] pose failed', err);
    }
  }
  updateTransport();
}

function updateTransport() {
  const dur = currentClip().duration;
  const ms = String(Math.round(state.phase * dur * 1000));
  if (ms !== els.scrub.value) els.scrub.value = ms;
  const t = (state.phase * dur).toFixed(2);
  els.readout.textContent = `${t} / ${dur.toFixed(2)} s`;
  els.scrub.setAttribute('aria-valuetext', `${t} of ${dur.toFixed(2)} seconds`);
}

/* ---------- playback ---------- */

function setPlaying(on) {
  state.playing = on;
  els.play.setAttribute('aria-pressed', String(on));
  els.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
  els.playLabel.textContent = on ? 'Pause' : 'Play';
  els.play.classList.toggle('is-playing', on);
  if (on) {
    state.last = performance.now();
    if (!state.rafPending) {
      state.rafPending = true;
      state.raf = requestAnimationFrame(tick);
    }
  }
}

function tick(now) {
  state.rafPending = false;
  if (!state.playing) return;
  const dt = clamp((now - state.last) / 1000, 0, 0.1);
  state.last = now;
  state.phase = (state.phase + (dt * state.speed) / currentClip().duration) % 1;
  render();
  state.rafPending = true;
  state.raf = requestAnimationFrame(tick);
}

function setSpeed(value) {
  state.speed = value;
  for (const b of document.querySelectorAll('.seg-btn')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === value));
  }
}

function selectClip(index) {
  if (index < 0 || index >= clipList.length) return;
  state.clipIndex = index;
  state.phase = 0;
  for (const b of els.clips.querySelectorAll('.clip-btn')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.index) === index));
  }
  els.scrub.max = String(Math.round(currentClip().duration * 1000));
  render();
}

function scrubTo(ms) {
  const dur = currentClip().duration;
  state.phase = clamp(ms / (dur * 1000), 0, 1);
  render();
}

/* ---------- roster, clips and lineup ---------- */

function buildThumb(model) {
  const holder = document.createElement('span');
  holder.className = 'thumb';
  holder.setAttribute('aria-hidden', 'true');
  const svg = el('svg', { viewBox: fullViewString(), preserveAspectRatio: 'xMidYMid meet' });
  holder.appendChild(svg);
  try {
    const rig = createRig(svg, model.id);
    svg.setAttribute('viewBox', HEAD_VIEW);
    rig.pose('idle', 0);
  } catch (err) {
    console.error('[character-studio] portrait failed', model.id, err);
  }
  return holder;
}

function buildRoster() {
  models.forEach((model, index) => {
    const li = document.createElement('li');
    li.className = 'roster-item';
    li.setAttribute('role', 'option');
    li.id = `roster-${model.id}`;
    li.dataset.index = String(index);
    li.setAttribute('aria-selected', String(index === state.modelIndex));
    li.tabIndex = index === state.modelIndex ? 0 : -1;
    li.appendChild(buildThumb(model));
    const text = document.createElement('span');
    text.className = 'item-text';
    const name = document.createElement('span');
    name.className = 'item-name';
    name.textContent = model.name;
    const era = document.createElement('span');
    era.className = 'era';
    era.textContent = model.era;
    text.append(name, era);
    li.appendChild(text);
    els.roster.appendChild(li);
  });
  markRosterSelection();
}

function markRosterSelection() {
  for (const li of els.roster.children) {
    const on = Number(li.dataset.index) === state.modelIndex;
    li.setAttribute('aria-selected', String(on));
    li.tabIndex = on ? 0 : -1;
  }
  els.roster.setAttribute('aria-activedescendant', `roster-${currentModel().id}`);
}

function selectModel(index, { focus = false } = {}) {
  if (index < 0 || index >= models.length) return;
  state.modelIndex = index;
  markRosterSelection();
  if (focus) els.roster.querySelector('[aria-selected="true"]')?.focus();
  state.focus = { x: 0, y: FULL.y + FULL.h / 2 };
  state.zoomIndex = ZOOM_LEVELS.indexOf(1);
  mountHero();
}

function buildClips() {
  clipList.forEach((clip, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'clip-btn';
    btn.dataset.index = String(index);
    btn.setAttribute('aria-pressed', String(index === state.clipIndex));
    btn.title = `${clip.name} (${index + 1})`;
    const svg = el('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    svg.innerHTML = CLIP_ICONS[clip.id] || ICON_FALLBACK;
    const label = document.createElement('span');
    label.textContent = clip.name;
    btn.append(svg, label);
    btn.addEventListener('click', () => selectClip(index));
    els.clips.appendChild(btn);
  });
}

function buildLineup() {
  models.forEach((model, index) => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'lineup-cell';
    cell.dataset.index = String(index);
    cell.setAttribute('aria-label', `${model.name}, ${model.era}. Open individual preview`);
    const art = document.createElement('span');
    art.className = 'lineup-art';
    const ground = el('svg', { viewBox: fullViewString(), preserveAspectRatio: 'xMidYMid meet', class: 'lineup-ground', 'aria-hidden': 'true' });
    ground.innerHTML = `<defs><radialGradient id="lg-${index}" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#22497a" stop-opacity=".36"/><stop offset=".6" stop-color="#22497a" stop-opacity=".12"/><stop offset="1" stop-color="#22497a" stop-opacity="0"/></radialGradient></defs><ellipse cx="0" cy="${GROUND_Y}" rx="128" ry="16" fill="url(#lg-${index})" stroke="none"/>`;
    const svg = el('svg', { viewBox: fullViewString(), preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
    art.append(ground, svg);
    const name = document.createElement('span');
    name.className = 'lineup-name';
    name.textContent = model.name;
    const era = document.createElement('span');
    era.className = 'era';
    era.textContent = model.era;
    const dots = document.createElement('span');
    dots.className = 'dots';
    dots.setAttribute('aria-hidden', 'true');
    for (const color of paletteFor(model)) {
      const dot = document.createElement('i');
      dot.style.background = color;
      dots.appendChild(dot);
    }
    cell.append(art, name, era, dots);
    els.lineupGrid.appendChild(cell);
    try {
      createRig(svg, model.id).pose('idle', 0);
    } catch (err) {
      console.error('[character-studio] lineup figure failed', model.id, err);
    }
  });
}

function setLineup(on) {
  if (on === state.lineup) return;
  state.lineup = on;
  els.preview.classList.toggle('is-lineup', on);
  els.studio.classList.toggle('is-lineup', on);
  els.lineupPanel.hidden = !on;
  els.stage.hidden = on;
  els.console.hidden = on;
  els.rosterAside.hidden = on;
  els.swatch.hidden = on;
  els.bones.disabled = on;
  els.lineupLabel.textContent = on ? 'Back to preview' : 'Lineup';
  els.lineup.title = on ? 'Back to individual preview (L or Esc)' : 'Show all six side by side (L)';
  if (on) {
    state.wasPlaying = state.playing;
    setPlaying(false);
    els.heroName.textContent = 'Character Lineup';
    els.heroEra.textContent = 'Six characters · idle · equal scale';
    els.lineupGrid.querySelector(`[data-index="${state.modelIndex}"]`)?.focus({ preventScroll: true });
  } else {
    setPlaying(state.wasPlaying);
    els.stage.focus({ preventScroll: true });
  }
  applyView();
}

function closeLineup(index) {
  if (index != null) {
    state.modelIndex = index;
    markRosterSelection();
    state.focus = { x: 0, y: FULL.y + FULL.h / 2 };
    state.zoomIndex = ZOOM_LEVELS.indexOf(1);
  }
  setLineup(false);
  mountHero();
}

/* ---------- controls ---------- */

function zoomBy(step) {
  const next = clamp(state.zoomIndex + step, 0, ZOOM_LEVELS.length - 1);
  if (next === state.zoomIndex) return;
  state.zoomIndex = next;
  applyView();
}

function bindControls() {
  els.play.addEventListener('click', () => setPlaying(!state.playing));
  els.restart.addEventListener('click', () => {
    state.phase = 0;
    render();
  });
  for (const b of document.querySelectorAll('.seg-btn')) {
    b.addEventListener('click', () => setSpeed(Number(b.dataset.speed)));
  }
  els.scrub.addEventListener('input', () => {
    setPlaying(false);
    scrubTo(Number(els.scrub.value));
  });
  els.zoomIn.addEventListener('click', () => zoomBy(1));
  els.zoomOut.addEventListener('click', () => zoomBy(-1));
  els.zoomFit.addEventListener('click', () => {
    state.zoomIndex = ZOOM_LEVELS.indexOf(1);
    state.focus = { x: 0, y: FULL.y + FULL.h / 2 };
    applyView();
  });
  els.bones.addEventListener('click', () => {
    state.bones = !state.bones;
    els.bones.setAttribute('aria-pressed', String(state.bones));
    if (state.rig && typeof state.rig.setBones === 'function') state.rig.setBones(state.bones);
  });
  els.lineup.addEventListener('click', () => setLineup(!state.lineup));
  els.lineupGrid.addEventListener('click', (e) => {
    const cell = e.target.closest('.lineup-cell');
    if (cell) closeLineup(Number(cell.dataset.index));
  });

  // roster behaves as a listbox: arrows move and select
  els.roster.addEventListener('click', (e) => {
    const li = e.target.closest('.roster-item');
    if (li) selectModel(Number(li.dataset.index));
  });
  els.roster.addEventListener('keydown', (e) => {
    const cur = state.modelIndex;
    let next = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = cur + 1;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = cur - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = models.length - 1;
    if (next == null) return;
    e.preventDefault();
    selectModel(clamp(next, 0, models.length - 1), { focus: true });
  });

  // drag to pan while zoomed in
  let drag = null;
  els.stage.addEventListener('pointerdown', (e) => {
    if (zoom() <= 1 || state.lineup) return;
    drag = { x: e.clientX, y: e.clientY, fx: state.focus.x, fy: state.focus.y, id: e.pointerId };
    els.stage.setPointerCapture(e.pointerId);
    els.stage.classList.add('panning');
  });
  els.stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const v = viewBox();
    const rect = els.stage.getBoundingClientRect();
    state.focus.x = clamp(drag.fx - (e.clientX - drag.x) * (v.w / rect.width), -140, 140);
    state.focus.y = clamp(drag.fy - (e.clientY - drag.y) * (v.h / rect.height), 40, 300);
    applyView();
  });
  const endDrag = (e) => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    drag = null;
    els.stage.classList.remove('panning');
  };
  els.stage.addEventListener('pointerup', endDrag);
  els.stage.addEventListener('pointercancel', endDrag);

  document.addEventListener('keydown', onKey);
}

function onKey(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.closest('input, textarea, select, [contenteditable="true"], #roster')) return;
  if (state.lineup) {
    // the preview is hidden: only the Lineup exit keys act
    if (e.key === 'l' || e.key === 'L' || e.key === 'Escape') {
      e.preventDefault();
      setLineup(false);
    }
    return;
  }
  const onControl = t.closest('button, a');

  if (e.key === ' ' && !onControl) {
    e.preventDefault();
    setPlaying(!state.playing);
    return;
  }
  if (e.key === 'l' || e.key === 'L') {
    setLineup(true);
    return;
  }
  if (/^[1-6]$/.test(e.key)) {
    selectClip(Number(e.key) - 1);
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const dur = currentClip().duration * 1000;
    const step = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.05) * dur;
    setPlaying(false);
    scrubTo(clamp(state.phase * dur + step, 0, dur));
  } else if (e.key === 'Home') {
    state.phase = 0;
    render();
  } else if (e.key === '+' || e.key === '=') {
    zoomBy(1);
  } else if (e.key === '-' || e.key === '_') {
    zoomBy(-1);
  } else if (e.key === '0') {
    els.zoomFit.click();
  } else if (e.key === 'b' || e.key === 'B') {
    els.bones.click();
  }
}

/* ---------- init ---------- */

function init() {
  buildRoster();
  buildClips();
  buildLineup();
  setSpeed(1);
  els.scrub.max = String(Math.round(currentClip().duration * 1000));
  bindControls();
  mountHero();
  setPlaying(state.playing);
  els.stage.focus({ preventScroll: true });
}

init();
