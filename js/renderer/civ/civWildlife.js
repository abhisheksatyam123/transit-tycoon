/**
 * Ambient wildlife for the campaign world (render-only).
 *
 * Deer are REAL simulation entities (`state.civGame`, js/simulation/civ/economy/civHerds.js):
 * this module only draws them at their simulated positions (lightly lerped
 * toward the sim position per frame, civMotion-style) and draws dead deer as
 * carcasses. Boars and circling birds stay decorative: small herds/flocks in
 * grass/forest areas near the visible viewport, away from buildings, placed
 * deterministically from tile coordinates (no per-frame randomness) and cached
 * per map in renderer-local memory. Nothing here ever writes to game state.
 */

import { drawSpriteEntryDirect } from '../core/spriteAtlases.js';
import { wildlifePetElapsed, PET_DURATION } from '../../input/wildlifePet.js';

const TAU = Math.PI * 2;
/**
 * sprite animal body fit (A5b), in ctx units (ctx = zoom * size, anchor = animal ground point):
 *  - ANIMAL_SPRITE_HEIGHT: alpha-bbox height of the drawn SPRITE body. Procedural deer alpha = 25.6 units at zoom 1.6
 *    (41 px, measured a5b-measure.mjs before-proc); the A4b fixture drew 28 px at 17 units (ratio 1.03) -> 25 units.
 *  - ANIMAL_SPRITE_FOOT_DY: ground correction. The SPRITE alpha bottom sat 1.25 units below the anchor (procedural feet:
 *    +6.25 units), scaled with the height fit: 6.25 - 1.25 * 25/17 = 4.4 units.
 */
const ANIMAL_SPRITE_HEIGHT = 25;
const ANIMAL_SPRITE_FOOT_DY = 4.4;
const BUILDING_CLEARANCE = 6.05;
const BUILDING_CLEARANCE_SQ = BUILDING_CLEARANCE * BUILDING_CLEARANCE;
const FLEE_UNIT_RADIUS = 2.0;
const MAX_DRAWN_ANIMALS = 40;
const MAX_GROUND_ANIMALS = 32;
const MAX_BIRDS = 6;
const BLOCK = 4;
const BIRD_BLOCK = 8;
const DEER_BLOCK_CHANCE = 0.55;
const BOAR_BLOCK_CHANCE = 0.18;
const BIRD_BLOCK_CHANCE = 0.5;

/** @type {WeakMap<object, object>} */
const WORLD_CACHE = new WeakMap();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Deterministic 2D integer hash -> [0,1). */
function hash01(x, y, seed) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Deterministic per-animal PRNG (mutates only the renderer-local rng slot). */
function nextRand(holder) {
  let s = (holder.rng + 0x6d2b79f5) | 0;
  holder.rng = s;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function tileAt(map, x, y) {
  const W = map.width | 0;
  const H = map.height | 0;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return null;
  const tiles = map.tiles;
  if (!tiles) return null;
  return tiles[iy * W + ix] || null;
}

function isGrazeTile(map, x, y) {
  const t = tileAt(map, x, y);
  if (!t) return false;
  const terr = t.terrain;
  return (terr === 'grass' || terr === 'forest') && !t.isWater && !t.water && !t.canal;
}

function isWalkableTile(map, x, y) {
  const t = tileAt(map, x, y);
  if (!t) return false;
  if (t.isWater || t.water || t.canal) return false;
  const terr = t.terrain;
  return terr !== 'water' && terr !== 'ocean' && terr !== 'lake' && terr !== 'river' && terr !== 'rock' && terr !== 'snow';
}

function buildRects(buildings) {
  const out = [];
  if (!Array.isArray(buildings)) return out;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number.isFinite(b.hp) && b.hp <= 0)) continue;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 1;
    const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 1;
    const x0 = b.x;
    const y0 = b.y;
    const x1 = b.x + w - 1;
    const y1 = b.y + h - 1;
    out.push({ x0, y0, x1, y1, cx: (x0 + x1) * 0.5, cy: (y0 + y1) * 0.5 });
  }
  return out;
}

function rectDistSq(r, tx, ty) {
  const dx = tx < r.x0 ? r.x0 - tx : tx > r.x1 ? tx - r.x1 : 0;
  const dy = ty < r.y0 ? r.y0 - ty : ty > r.y1 ? ty - r.y1 : 0;
  return dx * dx + dy * dy;
}

function farFromBuildings(bRects, tx, ty, sq = BUILDING_CLEARANCE_SQ) {
  for (let i = 0; i < bRects.length; i++) {
    if (rectDistSq(bRects[i], tx, ty) <= sq) return false;
  }
  return true;
}

function nearestBuilding(bRects, tx, ty, sq) {
  let best = null;
  let bestD = sq;
  for (let i = 0; i < bRects.length; i++) {
    const r = bRects[i];
    const d = rectDistSq(r, tx, ty);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

function ensureWorld(map) {
  let world = WORLD_CACHE.get(map);
  if (!world) {
    world = {
      herds: new Map(),
      flocks: new Map(),
      deerDisp: new Map(),
      lastTime: -1,
      seed: (Math.imul(map.width | 0, 2654435761) ^ Math.imul(map.height | 0, 40503)) | 0,
    };
    WORLD_CACHE.set(map, world);
  }
  return world;
}

function faceFromDir(dx, dy, fallback) {
  // Screen-space horizontal component of a tile-space step.
  const sx = dx - dy;
  if (Math.abs(sx) < 0.06) return fallback;
  return sx >= 0 ? 1 : -1;
}

function createAnimal(kind, herdKey, hx, hy, index, seed, map, bRects) {
  const r1 = hash01(hx * 3 + index * 17 + 1, hy * 5 + index * 13 + 7, seed);
  const r2 = hash01(hx * 7 + index * 11 + 3, hy * 3 + index * 19 + 5, seed);
  const r3 = hash01(hx * 11 + index * 7 + 9, hy * 7 + index * 3 + 2, seed);
  let x = hx;
  let y = hy;
  if (kind === 'deer') {
    const ang = r1 * TAU;
    const rad = 0.15 + r2 * 1.15;
    const nx = hx + Math.cos(ang) * rad;
    const ny = hy + Math.sin(ang) * rad * 0.85;
    if (isGrazeTile(map, nx, ny) && farFromBuildings(bRects, nx, ny)) {
      x = nx;
      y = ny;
    }
  }
  const headingAng = r3 * TAU;
  const hdx = Math.cos(headingAng);
  const hdy = Math.sin(headingAng);
  const grazeDur = 3 + r2 * 5;
  return {
    kind,
    herdKey,
    homeX: hx,
    homeY: hy,
    x,
    y,
    screenFace: faceFromDir(hdx, hdy, 1),
    gait: r1 * TAU,
    moveBlend: 0,
    state: 'graze',
    timer: grazeDur,
    grazeDur,
    walkDur: 0,
    targetX: x,
    targetY: y,
    fleeX: hdx,
    fleeY: hdy,
    antlers: kind === 'deer' ? r3 > 0.45 : false,
    size: kind === 'deer' ? 0.9 + r2 * 0.2 : 0.94 + r2 * 0.16,
    seed: r1,
    rng: (Math.floor(r3 * 0x7fffffff) ^ Math.imul(index + 1, 0x9e3779b1)) | 0,
    grazeAmt: 0,
  };
}

/** Pick a deterministic grazing anchor inside a 4x4 block, preferring grass. */
function findBlockAnchor(map, bx, by, seed, bRects) {
  const start = Math.floor(hash01(bx, by, seed ^ 0x2468) * 16);
  const x0 = bx * BLOCK;
  const y0 = by * BLOCK;
  let edgeForest = -1;
  for (let i = 0; i < 16; i++) {
    const idx = (start + i * 5) & 15;
    const tx = x0 + (idx & 3);
    const ty = y0 + (idx >> 2);
    if (tx < 1 || ty < 1 || tx >= map.width - 1 || ty >= map.height - 1) continue;
    const t = tileAt(map, tx, ty);
    if (!t || !isGrazeTile(map, tx, ty)) continue;
    if (!farFromBuildings(bRects, tx, ty)) continue;
    if (t.terrain === 'grass') return { x: tx, y: ty };
    if (edgeForest === -1) {
      const adjGrass =
        tileAt(map, tx + 1, ty)?.terrain === 'grass' ||
        tileAt(map, tx - 1, ty)?.terrain === 'grass' ||
        tileAt(map, tx, ty + 1)?.terrain === 'grass' ||
        tileAt(map, tx, ty - 1)?.terrain === 'grass';
      if (adjGrass) edgeForest = idx;
    }
  }
  if (edgeForest >= 0) {
    return { x: x0 + (edgeForest & 3), y: y0 + (edgeForest >> 2) };
  }
  return null;
}

function ensureHerd(world, map, bx, by, kind, anchorX, anchorY, bRects) {
  const key = kind + ':' + bx + ',' + by;
  let herd = world.herds.get(key);
  if (herd) return herd;
  const seed = world.seed;
  const count = kind === 'deer'
    ? 2 + Math.floor(hash01(anchorX, anchorY, seed ^ 0x3333) * 3)
    : 1;
  const animals = [];
  for (let i = 0; i < count; i++) {
    animals.push(createAnimal(kind, key, anchorX, anchorY, i, seed, map, bRects));
  }
  herd = { key, kind, bx, by, anchorX, anchorY, animals, lastSeen: 0 };
  world.herds.set(key, herd);
  return herd;
}

function ensureFlock(world, bx, by, anchorX, anchorY) {
  const key = bx + ',' + by;
  let flock = world.flocks.get(key);
  if (flock) return flock;
  const seed = world.seed;
  const h1 = hash01(bx, by, seed ^ 0x5151);
  const h2 = hash01(bx, by, seed ^ 0x6262);
  const h3 = hash01(bx, by, seed ^ 0x7373);
  const count = 1 + Math.floor(h2 * 3);
  const birds = [];
  for (let i = 0; i < count; i++) {
    const ri1 = hash01(anchorX + i * 7, anchorY + i * 3, seed ^ 0x8181);
    const ri2 = hash01(anchorX + i * 5, anchorY + i * 11, seed ^ 0x9191);
    birds.push({
      phase: ri1 * TAU,
      radius: 1.3 + ri2 * 2.1,
      dir: ri1 > 0.5 ? 1 : -1,
      angSpeed: 0.28 + ri2 * 0.22,
      alt: 23 + ri1 * 15,
      size: 0.82 + ri2 * 0.36,
      flapPhase: ri1 * TAU,
      wobble: ri2 * TAU,
    });
  }
  flock = {
    key,
    cx: anchorX,
    cy: anchorY,
    birds,
    period: 15 + h1 * 12,
    activeDur: 6 + h3 * 3.5,
    activeOffset: h2 * 20,
  };
  world.flocks.set(key, flock);
  return flock;
}

function startFlee(a, dx, dy) {
  let len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    dx = -a.fleeX;
    dy = -a.fleeY;
    len = Math.hypot(dx, dy) || 1;
  }
  a.fleeX = dx / len;
  a.fleeY = dy / len;
  a.state = 'flee';
  a.timer = 1.0 + nextRand(a) * 0.5;
  a.grazeAmt = 0;
}

function chooseWalkTarget(a, map, bRects) {
  const speed = a.kind === 'deer' ? 0.62 : 0.46;
  const distHome = Math.hypot(a.x - a.homeX, a.y - a.homeY);
  for (let attempt = 0; attempt < 6; attempt++) {
    const ang = nextRand(a) * TAU;
    const rad = 0.35 + nextRand(a) * 1.85;
    // Drift back toward home if fleeing pushed the animal far away.
    const cx = distHome > 3.0 ? a.homeX : a.x;
    const cy = distHome > 3.0 ? a.homeY : a.y;
    const tx = cx + Math.cos(ang) * rad;
    const ty = cy + Math.sin(ang) * rad * 0.85;
    if (!isGrazeTile(map, tx, ty)) continue;
    if (!farFromBuildings(bRects, tx, ty)) continue;
    const dx = tx - a.x;
    const dy = ty - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.3) continue;
    a.targetX = tx;
    a.targetY = ty;
    a.walkDirX = dx / dist;
    a.walkDirY = dy / dist;
    a.walkDur = clamp(dist / speed, 0.8, 9);
    a.state = 'walk';
    a.timer = a.walkDur;
    return true;
  }
  // Stay where we are and graze a bit longer.
  a.grazeDur = 3 + nextRand(a) * 5;
  a.timer = a.grazeDur;
  return false;
}

/** x,y of the units that can frighten an animal, filtered once per frame instead of once per animal. */
let threatXY = new Float64Array(2048);
let threatLen = 0;
function collectThreats(units) {
  threatLen = 0;
  if (!Array.isArray(units)) return;
  if (threatXY.length < units.length * 2) threatXY = new Float64Array(units.length * 4);
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || u.insideBuildingId != null) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    threatXY[threatLen++] = u.x;
    threatXY[threatLen++] = u.y;
  }
}

function updateAnimal(a, map, bRects, dt) {
  if (!(dt > 0)) return;

  // Water/canal carved under the animal: snap to the nearest dry tile.
  if (!isWalkableTile(map, a.x, a.y)) {
    const cx = Math.floor(a.x);
    const cy = Math.floor(a.y);
    let done = false;
    for (let r = 1; r <= 10 && !done; r++) {
      for (let dy = -r; dy <= r && !done; dy++) {
        for (let dx = -r; dx <= r && !done; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (!isWalkableTile(map, cx + dx + 0.5, cy + dy + 0.5)) continue;
          a.x = cx + dx + 0.5;
          a.y = cy + dy + 0.5;
          a.state = 'graze';
          a.timer = 3;
          done = true;
        }
      }
    }
  }

  // Threat scan: civ units within 2 tiles, and buildings within clearance.
  if (a.state !== 'flee') {
    let threat = false;
    let tx = 0;
    let ty = 0;
    let bestD = FLEE_UNIT_RADIUS * FLEE_UNIT_RADIUS;
    for (let i = 0; i < threatLen; i += 2) {
      const dx = a.x - threatXY[i];
      const dy = a.y - threatXY[i + 1];
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD) {
        bestD = d2;
        tx = dx;
        ty = dy;
        threat = true;
      }
    }
    if (!threat) {
      const r = nearestBuilding(bRects, a.x, a.y, BUILDING_CLEARANCE_SQ);
      if (r) {
        tx = a.x - clamp(a.x, r.x0, r.x1);
        ty = a.y - clamp(a.y, r.y0, r.y1);
        if (Math.abs(tx) + Math.abs(ty) < 1e-4) {
          tx = a.x - r.cx;
          ty = a.y - r.cy;
        }
        threat = true;
      }
    }
    if (threat) startFlee(a, tx, ty);
  }

  const flee = a.state === 'flee';
  const walking = a.state === 'walk';
  const moving = flee || walking;
  const targetBlend = moving ? 1 : 0;
  a.moveBlend += (targetBlend - a.moveBlend) * Math.min(1, dt * 8);

  if (a.state === 'graze') {
    a.timer -= dt;
    a.grazeAmt += (1 - a.grazeAmt) * Math.min(1, dt * 9);
    if (a.timer <= 0) {
      a.grazeAmt = 0;
      if (!chooseWalkTarget(a, map, bRects)) {
        a.grazeAmt = 0;
      }
    }
    return;
  }

  a.grazeAmt += (0 - a.grazeAmt) * Math.min(1, dt * 12);
  const speed = flee
    ? (a.kind === 'deer' ? 2.9 : 2.15)
    : (a.kind === 'deer' ? 0.62 : 0.46);
  const dirX = flee ? a.fleeX : a.walkDirX;
  const dirY = flee ? a.fleeY : a.walkDirY;
  const step = speed * dt;
  const nx = a.x + dirX * step;
  const ny = a.y + dirY * step;
  if (!isWalkableTile(map, nx, ny)) {
    a.state = 'graze';
    a.grazeDur = 3 + nextRand(a) * 5;
    a.timer = a.grazeDur;
    return;
  }
  a.x = nx;
  a.y = ny;
  a.gait += step * (flee ? 8.5 : 7.4);
  a.screenFace = faceFromDir(dirX, dirY, a.screenFace);
  a.timer -= dt;
  if (a.timer <= 0) {
    a.state = 'graze';
    a.grazeAmt = 0;
    a.grazeDur = 3 + nextRand(a) * 5;
    a.timer = a.grazeDur;
  }
}

/* -------------------------------------------------------------------------- */
/* Canvas drawing                                                             */
/* -------------------------------------------------------------------------- */

function drawDeer(ctx, a, timeSec) {
  const move = clamp(a.moveBlend, 0, 1);
  const gait = a.gait;
  const hd = clamp(a.grazeAmt, 0, 1);
  const bob = Math.abs(Math.sin(gait)) * 0.7 * move;
  const tailFlick = Math.sin(timeSec * 2.6 + a.seed * 9) * 0.16;
  const stride = 2.5 * move;

  // Contact shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
  ctx.beginPath();
  ctx.ellipse(-0.5, 1.8, 12.2, 4.4, 0, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.translate(0, -bob);

  // Legs (far pair first, slightly darker; diagonal four-legged gait)
  const drawLeg = (hx, phase, color, width) => {
    const sw = Math.sin(gait + phase) * stride;
    const lift = Math.max(0, Math.cos(gait + phase)) * 1.25 * move;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, -10.5);
    ctx.quadraticCurveTo(hx + sw * 0.35, -5.4, hx + sw, 0.6 - lift);
    ctx.stroke();
  };
  drawLeg(-6.0, Math.PI * 0.5, '#5e3a20', 1.9);
  drawLeg(5.6, Math.PI * 1.5, '#5e3a20', 1.9);
  drawLeg(-7.2, Math.PI * 1.5, '#6d4527', 2.05);
  drawLeg(4.6, Math.PI * 0.5, '#6d4527', 2.05);

  // Tail
  ctx.save();
  ctx.translate(-10.6, -14.2);
  ctx.rotate(-0.35 + tailFlick);
  ctx.fillStyle = '#f3e7cd';
  ctx.beginPath();
  ctx.ellipse(-1.3, 1.0, 2.0, 1.3, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90, 54, 28, 0.45)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();

  // Rump white patch
  ctx.fillStyle = '#f0e2c4';
  ctx.beginPath();
  ctx.ellipse(-8.9, -13.4, 1.9, 2.6, -0.3, 0, TAU);
  ctx.fill();

  // Body
  ctx.fillStyle = '#9a5e31';
  ctx.strokeStyle = 'rgba(62, 32, 14, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.ellipse(-0.8, -13.2, 10.2, 5.3, -0.04, 0, TAU);
  ctx.fill();
  ctx.stroke();

  // Lighter back highlight & belly
  ctx.fillStyle = 'rgba(196, 132, 74, 0.42)';
  ctx.beginPath();
  ctx.ellipse(-2.0, -15.4, 7.6, 2.0, -0.05, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#e8cba3';
  ctx.beginPath();
  ctx.ellipse(0.2, -9.5, 7.2, 2.15, 0.02, 0, TAU);
  ctx.fill();

  // Subtle pale flank spots
  ctx.fillStyle = 'rgba(244, 226, 194, 0.55)';
  ctx.beginPath();
  ctx.ellipse(-4.6, -14.6, 0.8, 0.55, 0, 0, TAU);
  ctx.ellipse(-2.2, -13.6, 0.7, 0.5, 0, 0, TAU);
  ctx.ellipse(0.6, -14.9, 0.75, 0.5, 0, 0, TAU);
  ctx.fill();

  // Neck + head (interpolates between upright and grazing)
  const shoulderX = 5.8;
  const shoulderY = -15.2;
  const standX = 11.4;
  const standY = -18.6;
  const grazeX = 12.6;
  const grazeY = -5.0;
  const headX = lerp(standX, grazeX, hd);
  const headY = lerp(standY, grazeY, hd);
  const ctrlX = lerp(8.6, 9.4, hd);
  const ctrlY = lerp(-16.8, -8.8, hd);

  ctx.strokeStyle = '#94592e';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.quadraticCurveTo(ctrlX, ctrlY, headX, headY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(62, 32, 14, 0.35)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(shoulderX - 1.4, shoulderY + 1.2);
  ctx.quadraticCurveTo(ctrlX - 1.5, ctrlY + 1.4, headX - 0.8, headY + 1.2);
  ctx.stroke();

  // Ears (behind head)
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(hd * 0.9);
  ctx.fillStyle = '#7c4a27';
  ctx.strokeStyle = 'rgba(50, 24, 10, 0.5)';
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(-1.6, -1.6);
  ctx.quadraticCurveTo(-3.4, -5.4, -4.9, -4.4);
  ctx.quadraticCurveTo(-3.6, -2.2, -2.0, -0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-0.4, -1.9);
  ctx.quadraticCurveTo(-0.6, -5.2, -2.0, -5.4);
  ctx.quadraticCurveTo(-1.4, -3.0, -0.9, -1.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Antlers on some deer
  if (a.antlers) {
    ctx.strokeStyle = '#d9c5a1';
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Far antler (darker, slightly offset)
    ctx.strokeStyle = 'rgba(160, 138, 104, 0.9)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-0.1, -2.0);
    ctx.quadraticCurveTo(-0.7, -4.6, -2.8, -7.0);
    ctx.moveTo(-0.9, -4.0);
    ctx.lineTo(0.9, -6.0);
    ctx.stroke();
    // Near antler
    ctx.strokeStyle = '#e6d3ae';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(-0.9, -1.7);
    ctx.quadraticCurveTo(-1.8, -4.8, -4.6, -7.2);
    ctx.moveTo(-2.1, -4.1);
    ctx.lineTo(0.2, -6.4);
    ctx.moveTo(-3.0, -5.4);
    ctx.lineTo(-5.6, -6.2);
    ctx.moveTo(-1.2, -3.4);
    ctx.lineTo(-2.4, -6.4);
    ctx.stroke();
  }

  // Head
  ctx.fillStyle = '#9e6234';
  ctx.strokeStyle = 'rgba(56, 28, 12, 0.55)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.ellipse(0, 0, 3.6, 2.35, 0.08, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // Muzzle
  ctx.fillStyle = '#d8b58c';
  ctx.beginPath();
  ctx.ellipse(3.1, 0.55, 1.55, 1.35, 0.1, 0, TAU);
  ctx.fill();
  // Nose & eye
  ctx.fillStyle = '#2f1b10';
  ctx.beginPath();
  ctx.ellipse(4.25, 0.65, 0.62, 0.55, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0.7, -0.65, 0.55, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(0.55, -0.85, 0.18, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

function drawBoar(ctx, a, timeSec) {
  const move = clamp(a.moveBlend, 0, 1);
  const gait = a.gait;
  const bob = Math.abs(Math.sin(gait)) * 0.55 * move;
  const stride = 2.0 * move;
  const snuffle = Math.sin(timeSec * 3.1 + a.seed * 11) * 0.4;

  // Contact shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
  ctx.beginPath();
  ctx.ellipse(0, 1.6, 12.0, 4.3, 0, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.translate(0, -bob);

  // Short legs
  const drawLeg = (hx, phase, color, width) => {
    const sw = Math.sin(gait + phase) * stride;
    const lift = Math.max(0, Math.cos(gait + phase)) * 0.9 * move;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, -6.8);
    ctx.lineTo(hx + sw, 0.5 - lift);
    ctx.stroke();
  };
  drawLeg(-5.8, Math.PI * 0.5, '#2c2119', 2.2);
  drawLeg(5.2, Math.PI * 1.5, '#2c2119', 2.2);
  drawLeg(-6.8, Math.PI * 1.5, '#392b20', 2.35);
  drawLeg(4.4, Math.PI * 0.5, '#392b20', 2.35);

  // Body
  ctx.fillStyle = '#493426';
  ctx.strokeStyle = 'rgba(24, 16, 10, 0.6)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.ellipse(-0.6, -9.8, 10.6, 5.8, 0.04, 0, TAU);
  ctx.fill();
  ctx.stroke();

  // Belly & flank shading
  ctx.fillStyle = 'rgba(112, 86, 64, 0.55)';
  ctx.beginPath();
  ctx.ellipse(0.2, -6.4, 7.6, 2.0, 0.02, 0, TAU);
  ctx.fill();
  // Shoulder hump
  ctx.fillStyle = '#3f2d20';
  ctx.beginPath();
  ctx.ellipse(4.4, -11.6, 4.6, 3.8, 0, 0, TAU);
  ctx.fill();

  // Bristly mane along the spine
  ctx.fillStyle = '#2c2017';
  ctx.beginPath();
  const maneStart = -8.6;
  const maneEnd = 5.4;
  ctx.moveTo(maneStart, -13.6);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const mx = lerp(maneStart, maneEnd, t);
    const my = -15.0 + Math.abs(t - 0.5) * 1.8;
    ctx.lineTo(mx + 0.5, my - 1.7);
    ctx.lineTo(mx + 1.05, my + 0.1);
  }
  ctx.lineTo(maneEnd + 0.5, -11.2);
  ctx.quadraticCurveTo(-1.4, -14.0, maneStart, -13.6);
  ctx.closePath();
  ctx.fill();

  // Ears
  ctx.fillStyle = '#33241a';
  ctx.beginPath();
  ctx.moveTo(6.4, -13.2);
  ctx.lineTo(6.9, -16.0);
  ctx.lineTo(8.4, -13.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(22, 14, 9, 0.55)';
  ctx.lineWidth = 0.55;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(8.0, -13.4);
  ctx.lineTo(9.0, -15.4);
  ctx.lineTo(10.0, -12.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head / wedge snout
  ctx.fillStyle = '#453122';
  ctx.strokeStyle = 'rgba(22, 14, 9, 0.6)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(5.2, -13.3);
  ctx.quadraticCurveTo(9.2, -13.0, 12.2, -10.2 + snuffle * 0.3);
  ctx.lineTo(12.3, -7.5 + snuffle * 0.3);
  ctx.quadraticCurveTo(9.0, -6.3, 5.4, -7.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Snout disc
  ctx.fillStyle = '#7a5f4c';
  ctx.beginPath();
  ctx.ellipse(12.55, -8.85 + snuffle * 0.3, 1.95, 1.65, 0.08, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#2c1d14';
  ctx.beginPath();
  ctx.arc(13.15, -9.25 + snuffle * 0.3, 0.36, 0, TAU);
  ctx.arc(13.15, -8.35 + snuffle * 0.3, 0.36, 0, TAU);
  ctx.fill();

  // Tusks
  ctx.strokeStyle = '#e8ddc2';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(11.1, -8.2 + snuffle * 0.3);
  ctx.quadraticCurveTo(12.6, -7.6, 13.1, -10.0);
  ctx.moveTo(10.4, -7.8 + snuffle * 0.3);
  ctx.quadraticCurveTo(11.6, -7.0, 12.0, -9.0);
  ctx.stroke();

  // Eye
  ctx.fillStyle = '#120b07';
  ctx.beginPath();
  ctx.arc(8.2, -10.9, 0.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(245, 208, 160, 0.8)';
  ctx.beginPath();
  ctx.arc(8.05, -11.08, 0.18, 0, TAU);
  ctx.fill();

  ctx.restore();
}

/** Dead deer lying on its side; shrinks slightly as its carcass food is harvested. */
function drawDeerCarcass(ctx, a) {
  const pct = Number.isFinite(a.carcassPct) ? clamp(a.carcassPct, 0.05, 1) : 1;
  const shrink = 0.7 + 0.3 * pct;

  // Contact shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
  ctx.beginPath();
  ctx.ellipse(-0.5, 1.8, 12.2 * shrink, 4.2, 0, 0, TAU);
  ctx.fill();
  // Dark patch where the carcass lies.
  ctx.fillStyle = 'rgba(120, 40, 26, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 1.2, 8.5 * shrink, 2.8, 0, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.translate(0, -2.5);
  ctx.rotate(-0.05 + (a.seed || 0) * 0.1);

  // Stiff legs sticking out sideways
  ctx.strokeStyle = '#6d4527';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  const leg = (hx, ex, ey) => {
    ctx.beginPath();
    ctx.moveTo(hx, -4.5);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  };
  leg(-6.5 * shrink, -10.5 * shrink, 2.5);
  leg(-4.5 * shrink, -7.5 * shrink, 4.2);
  leg(5.0 * shrink, 8.5 * shrink, 3.0);
  leg(7.0 * shrink, 11.0 * shrink, 1.2);

  // Body on its side
  ctx.fillStyle = '#9a5e31';
  ctx.strokeStyle = 'rgba(62, 32, 14, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.ellipse(-0.8, -6.2, 10.2 * shrink, 5.0, -0.04, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e8cba3';
  ctx.beginPath();
  ctx.ellipse(0.2, -3.4, 7.4 * shrink, 2.4, 0.02, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(196, 132, 74, 0.42)';
  ctx.beginPath();
  ctx.ellipse(-2.0, -8.6, 7.4 * shrink, 1.9, -0.05, 0, TAU);
  ctx.fill();

  // Neck stretched out along the ground, head resting sideways
  ctx.strokeStyle = '#94592e';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(6.5 * shrink, -6.8);
  ctx.quadraticCurveTo(10.5 * shrink, -5.4, 13.2 * shrink, -3.2);
  ctx.stroke();
  if (a.antlers) {
    ctx.strokeStyle = 'rgba(160, 138, 104, 0.9)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(14.2 * shrink, -4.4);
    ctx.lineTo(10.2 * shrink, -8.6);
    ctx.moveTo(12.4 * shrink, -6.4);
    ctx.lineTo(15.6 * shrink, -8.2);
    ctx.stroke();
  }
  ctx.fillStyle = '#9e6234';
  ctx.strokeStyle = 'rgba(56, 28, 12, 0.55)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.ellipse(14.6 * shrink, -2.6, 3.4, 2.2, 0.35, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d8b58c';
  ctx.beginPath();
  ctx.ellipse(17.2 * shrink, -1.4, 1.5, 1.25, 0.3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#2f1b10';
  ctx.beginPath();
  ctx.ellipse(14.2 * shrink, -3.4, 0.55, 0.45, 0, 0, TAU); // closed eye line/dot
  ctx.fill();
  ctx.restore();
}

/**
 * Draw one ground animal pushed into the world layer's depth-sorted drawList.
 */
/**
 * sprite animal body for a live deer/boar (index entry 'animals/deer' | 'animals/boar'): clip from the animal state
 * (flee -> run, moving -> walk, else idle), walk phase from the gait, other phases from sim time. false = keep vector art.
 */
function drawWildlifeSprite(ctx, a) {
  const p = wildlifeSpritePlan(a);
  ctx.save();
  ctx.translate(0, ANIMAL_SPRITE_FOOT_DY);
  const ok = drawSpriteEntryDirect(ctx, p.entryKey, { clip: p.clip, dir: 'W', flip: false, phase: p.phase, heightUnits: ANIMAL_SPRITE_HEIGHT });
  ctx.restore();
  return ok;
}


/** Huntable campaign cats (sim `species`), drawn from characters/<species> atlases — never the deer path. */
const CAT_SPECIES = new Set(['lion', 'lioness', 'tiger', 'tigress']);
const CAT_SPRITE_HEIGHT = 25; // same fit as deer: alpha body ~25 ctx units (~40 px at zoom 1.6); figurePx 64 atlases
const CAT_CLIP_DURATION = Object.freeze({ walk: 0.8, sleep: 2, attack: 0.8, death: 1, pet: 1 });
/**
 * Sim dir/swipeDir (0..7 world angle atan2(dy,dx): E,SE,S,SW,W,NW,N,NE) -> screen dir for the 5 stored atlas
 * dirs (S,SW,W,NW,N) with mirroring for SE/E/NE. Screen = iso: sx=dx-dy, sy=(dx+dy)/2.
 * E->SE(flip SW), SE->S, S->SW, SW->W, W->NW, NW->N, N->NE(flip NW), NE->E(flip W).
 */
const SIM_DIR_TO_SCREEN = Object.freeze([
  { dir: 'SW', flip: true }, { dir: 'S', flip: false }, { dir: 'SW', flip: false }, { dir: 'W', flip: false },
  { dir: 'NW', flip: false }, { dir: 'N', flip: false }, { dir: 'NW', flip: true }, { dir: 'W', flip: true },
]);
function screenDirForSimDir(simDir, fallbackFace) {
  const d = Number(simDir);
  if (Number.isInteger(d) && d >= 0 && d <= 7) return SIM_DIR_TO_SCREEN[d];
  return fallbackFace === -1 ? SIM_DIR_TO_SCREEN[3] : SIM_DIR_TO_SCREEN[7]; // W / E(flip)
}
function frac01(v) { return ((Number(v) || 0) % 1 + 1) % 1; }

/**
 * Pure cat clip plan. Priority: death > pet > attack > walk/flee > sleep(graze/rest).
 * `nowSec` is only for the pet WeakMap lookup (defaults to performance.now()/1000).
 * Returns null for non-cats (deer/boar keep wildlifeSpritePlan untouched).
 */
export function catSpritePlan(a, nowSec) {
  if (!a || !CAT_SPECIES.has(a.species)) return null;
  const entryKey = 'characters/' + a.species;
  const t = Number(a.timeSec) || 0;
  const dead = a.dead === true || a.state === 'dead';
  if (dead) {
    const el = Number(a.deathElapsed);
    // Hold last death frame once done (phase .999 -> frame 7, never wraps to 0).
    const phase = Number.isFinite(el) ? clamp(el / CAT_CLIP_DURATION.death, 0, 0.999) : 0.999;
    return { entryKey, clip: 'death', dir: screenDirForSimDir(a.dir, a.screenFace).dir, flip: screenDirForSimDir(a.dir, a.screenFace).flip, phase, heightUnits: CAT_SPRITE_HEIGHT };
  }
  const petEl = Number.isFinite(a.petElapsed) ? a.petElapsed
    : (a.sim ? wildlifePetElapsed(a.sim, Number.isFinite(nowSec) ? nowSec : performance.now() / 1000) : null);
  if (petEl !== null && petEl !== undefined) {
    const sd = screenDirForSimDir(a.dir, a.screenFace);
    return { entryKey, clip: 'pet', dir: sd.dir, flip: sd.flip, phase: frac01(petEl / PET_DURATION), heightUnits: CAT_SPRITE_HEIGHT };
  }
  const swipe = Number(a.defensiveSwipeTicks) || 0;
  if (swipe > 0) {
    const sd = screenDirForSimDir(a.swipeDir, a.swipeFace !== undefined ? a.swipeFace : a.screenFace);
    const progress = clamp(1 - swipe / 18, 0, 1); // sim sets 18 ticks on trigger
    return { entryKey, clip: 'attack', dir: sd.dir, flip: sd.flip, phase: clamp(progress, 0, 0.999), heightUnits: CAT_SPRITE_HEIGHT };
  }
  const sd = screenDirForSimDir(a.dir, a.screenFace);
  if (a.state === 'walk' || a.state === 'flee' || a.flee || Number(a.moveBlend) > 0) {
    return { entryKey, clip: 'walk', dir: sd.dir, flip: sd.flip, phase: Number(a.gait) ? frac01(Number(a.gait) / TAU) : frac01(t / CAT_CLIP_DURATION.walk), heightUnits: CAT_SPRITE_HEIGHT };
  }
  // graze / rest / any idle living state -> sleep
  return { entryKey, clip: 'sleep', dir: sd.dir, flip: sd.flip, phase: frac01((t + (Number(a.seed) || 0) * 7) / CAT_CLIP_DURATION.sleep), heightUnits: CAT_SPRITE_HEIGHT };
}

function drawCatSprite(ctx, a) {
  const plan = catSpritePlan(a);
  if (!plan) return false;
  ctx.save();
  ctx.translate(0, ANIMAL_SPRITE_FOOT_DY);
  const ok = drawSpriteEntryDirect(ctx, plan.entryKey, { clip: plan.clip, dir: plan.dir, flip: plan.flip, phase: plan.phase, heightUnits: plan.heightUnits });
  ctx.restore();
  return ok;
}

/** Loading fallback for cats only: a plain species-tinted body blob — deliberately NOT deer/boar art. */
function drawCatFallback(ctx, a) {
  ctx.save();
  ctx.fillStyle = a.species === 'tiger' || a.species === 'tigress' ? '#c97e3d' : '#b98a4e';
  ctx.beginPath(); ctx.ellipse(0, -7, 11, 6, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(a.screenFace >= 0 ? 10 : -10, -11, 4.5, 4, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(a.screenFace >= 0 ? -10 : 10, -10);
  ctx.quadraticCurveTo(a.screenFace >= 0 ? -16 : 16, -14, a.screenFace >= 0 ? -15 : 15, -17); ctx.stroke();
  ctx.restore();
}

/** Pure: index entry key, clip and phase in [0,1) for a live animal (exported for tests). */
export function wildlifeSpritePlan(a) {
  const kind = a && a.kind === 'boar' ? 'boar' : 'deer';
  const t = Number(a && a.timeSec) || 0;
  const clip = a && a.flee ? 'run' : (Number(a && a.moveBlend) > 0.5 ? 'walk' : 'idle');
  let phase;
  if (clip === 'walk') phase = (Number(a.gait) || 0) / TAU;
  else if (clip === 'run') phase = t * 1.6;
  else phase = t * 0.4;
  phase = ((phase % 1) + 1) % 1;
  return { entryKey: 'animals/' + kind, clip, phase };
}

export function drawCivWildlife(ctx, sx, sy, zoom, animal, nightAlpha = 0) {
  if (!ctx || !animal || !(zoom > 0)) return;
  const a = animal;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(zoom, zoom);
  if (CAT_SPECIES.has(a.species)) {
    // Direction/mirroring come from catSpritePlan (stored dir + flip) — no screenFace pre-flip here.
    ctx.scale(a.size || 1, a.size || 1);
    if (a.dead) {
      if (!drawCatSprite(ctx, a)) drawCatFallback(ctx, a);
    } else if (!drawCatSprite(ctx, a)) {
      drawCatFallback(ctx, a); // atlas still loading: species blob, never deer art
    }
    ctx.restore();
    return;
  }
  // Face left/right based on screen-space movement; keep a tiny isometric tilt.
  ctx.scale(a.screenFace >= 0 ? a.size : -a.size, a.size);
  if (a.dead) {
    drawDeerCarcass(ctx, a);
  } else if (drawWildlifeSprite(ctx, a)) {
    // A4b: baked deer/boar body from assets/sprite index entries 'animals/<kind>' (anim clips walk/idle/run)
  } else if (a.kind === 'boar') {
    drawBoar(ctx, a, a.timeSec || 0);
  } else {
    drawDeer(ctx, a, a.timeSec || 0);
  }
  ctx.restore();
  if (nightAlpha > 0.35) {
    // Slight cool dusk tint so wildlife settles into the night palette.
    ctx.save();
    ctx.globalAlpha = clamp((nightAlpha - 0.35) * 0.18, 0, 0.16);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.ellipse(sx, sy - 11 * zoom, 12 * zoom, 10 * zoom, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Append visible ground wildlife (deer/boar) to `drawList` and return bird
 * draw items to be rendered above the depth-sorted layer.
 *
 * @param {object} state
 * @param {Array} drawList
 * @param {object} opts
 * @returns {Array}
 */
export function appendCivWildlife(state, drawList, opts) {
  if (!state || state.history10k?.enabled !== true) return [];
  const map = state.map;
  if (!map || !map.tiles) return [];
  const camera = opts?.camera;
  if (!camera || (camera.zoom || 1) < 0.55) return [];
  const zoom = opts.zoom || camera.zoom || 1;
  const timeSec = Number.isFinite(opts.timeSec) ? opts.timeSec : 0;
  const tileBounds = opts.tileBounds;
  const units = opts.units;
  let threatsReady = false;
  const viewW = opts.viewW || 1280;
  const viewH = opts.viewH || 720;
  const project = opts.project;
  if (!tileBounds || typeof project !== 'function') return [];

  const world = ensureWorld(map);
  if (world.lastTime < 0 || timeSec < world.lastTime) world.lastTime = timeSec;
  const dt = clamp(timeSec - world.lastTime, 0, 0.15);
  world.lastTime = timeSec;

  const bRects = buildRects(opts.buildings);
  const W = map.width | 0;
  const H = map.height | 0;
  const seed = world.seed;
  const marginX = 56 * zoom;
  const marginTop = 80 * zoom;
  const marginBottom = 40 * zoom;

  // Remove herds that drifted far outside the view region.
  const keepMinX = tileBounds.minTx - 14;
  const keepMaxX = tileBounds.maxTx + 14;
  const keepMinY = tileBounds.minTy - 14;
  const keepMaxY = tileBounds.maxTy + 14;
  for (const [key, herd] of world.herds) {
    if (herd.anchorX < keepMinX || herd.anchorX > keepMaxX || herd.anchorY < keepMinY || herd.anchorY > keepMaxY) {
      world.herds.delete(key);
    }
  }
  for (const [key, flock] of world.flocks) {
    if (flock.cx < keepMinX || flock.cx > keepMaxX || flock.cy < keepMinY || flock.cy > keepMaxY) {
      world.flocks.delete(key);
    }
  }

  const groundCandidates = [];
  const seenHerds = new Set();
  const bx0 = Math.floor(tileBounds.minTx / BLOCK);
  const bx1 = Math.floor(tileBounds.maxTx / BLOCK);
  const by0 = Math.floor(tileBounds.minTy / BLOCK);
  const by1 = Math.floor(tileBounds.maxTy / BLOCK);

  for (let by = by0; by <= by1; by++) {
    for (let bx = bx0; bx <= bx1; bx++) {
      const hType = hash01(bx, by, seed ^ 0x1357);
      // Deer blocks now draw the real sim deer (state.civGame, below); only
      // boars stay decorative hash herds.
      let kind = null;
      if (hType >= DEER_BLOCK_CHANCE && hType < DEER_BLOCK_CHANCE + BOAR_BLOCK_CHANCE) kind = 'boar';
      if (!kind) continue;

      const anchor = findBlockAnchor(map, bx, by, seed, bRects);
      if (!anchor) continue;
      const anchorX = anchor.x;
      const anchorY = anchor.y;
      // Only instantiate herds close to the visible screen (with a small
      // margin for wandering/fleeing) so off-screen bbox tiles stay cheap.
      const anchorSp = project(anchorX, anchorY);
      if (
        !anchorSp ||
        anchorSp.x < -(marginX + 160 * zoom) ||
        anchorSp.x > viewW + marginX + 160 * zoom ||
        anchorSp.y < -(marginTop + 140 * zoom) ||
        anchorSp.y > viewH + marginBottom + 100 * zoom
      ) {
        continue;
      }

      const herd = ensureHerd(world, map, bx, by, kind, anchorX, anchorY, bRects);
      if (seenHerds.has(herd.key)) continue;
      seenHerds.add(herd.key);

      for (let i = 0; i < herd.animals.length; i++) {
        const a = herd.animals[i];
        if (!threatsReady) { collectThreats(units); threatsReady = true; }
        updateAnimal(a, map, bRects, dt);
        if (!farFromBuildings(bRects, a.x, a.y)) continue;
        if (a.x < tileBounds.minTx - 3 || a.x > tileBounds.maxTx + 3 ||
            a.y < tileBounds.minTy - 3 || a.y > tileBounds.maxTy + 3) continue;
        const sp = project(a.x, a.y);
        if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
        if (sp.x < -marginX || sp.x > viewW + marginX || sp.y < -marginTop || sp.y > viewH + marginBottom) continue;
        groundCandidates.push({ a, sx: sp.x, sy: sp.y });
      }
    }
  }

  // Real deer from the simulation (state.civGame), lerped toward their sim
  // positions render-side so 40 Hz sim steps draw smoothly (civMotion-style).
  const simDeer = Array.isArray(state.civGame) ? state.civGame : [];
  if (simDeer.length > 0) {
    const carcassPctById = new Map();
    if (Array.isArray(state.civResources)) {
      for (let i = 0; i < state.civResources.length; i++) {
        const r = state.civResources[i];
        if (r && r.kind === 'carcass') {
          const max = Number(r.maxAmount) > 0 ? Number(r.maxAmount) : 150;
          carcassPctById.set(r.id, clamp((Number(r.amount) || 0) / max, 0, 1));
        }
      }
    }
    const seenDeer = new Set();
    for (let i = 0; i < simDeer.length; i++) {
      const d = simDeer[i];
      if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.y)) continue;
      seenDeer.add(d.id);
      let disp = world.deerDisp.get(d.id);
      if (!disp) {
        disp = { x: d.x, y: d.y };
        world.deerDisp.set(d.id, disp);
      } else if (Math.hypot(d.x - disp.x, d.y - disp.y) > 3) {
        disp.x = d.x;
        disp.y = d.y;
      } else {
        const k = dt > 0 ? 1 - Math.exp(-dt * 10) : 1;
        disp.x += (d.x - disp.x) * k;
        disp.y += (d.y - disp.y) * k;
      }
      if (disp.x < tileBounds.minTx - 3 || disp.x > tileBounds.maxTx + 3 ||
          disp.y < tileBounds.minTy - 3 || disp.y > tileBounds.maxTy + 3) continue;
      const sp = project(disp.x, disp.y);
      if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
      if (sp.x < -marginX || sp.x > viewW + marginX || sp.y < -marginTop || sp.y > viewH + marginBottom) continue;
      const dead = d.state === 'dead' || !(d.hp > 0);
      const isCat = CAT_SPECIES.has(d.species);
      if (isCat) {
        if (dead) { if (disp.deadSince === undefined) disp.deadSince = timeSec; }
        else disp.deadSince = undefined;
      }
      const carcassPct = dead && d.carcassResourceId != null
        ? (carcassPctById.get(d.carcassResourceId) ?? 1)
        : 1;
      groundCandidates.push({
        a: {
          kind: isCat ? d.species : 'deer',
          species: isCat ? d.species : undefined,
          sim: isCat ? d : undefined,
          petElapsed: isCat && !dead ? wildlifePetElapsed(d, timeSec) : null,
          defensiveSwipeTicks: isCat ? (Number(d.defensiveSwipeTicks) || 0) : 0,
          swipeDir: d.swipeDir,
          swipeFace: d.swipeFace,
          dir: d.dir,
          state: d.state,
          deathElapsed: isCat && dead ? Math.max(0, timeSec - (disp.deadSince ?? timeSec)) : undefined,
          dead,
          x: disp.x,
          y: disp.y,
          screenFace: d.screenFace === -1 ? -1 : 1,
          gait: (Number(d.walkDist) || 0) * 7.4,
          moveBlend: dead || d.state === 'graze' ? 0 : 1,
          flee: !dead && d.state === 'flee',
          grazeAmt: d.state === 'graze' ? 1 : 0,
          antlers: d.antlers === true,
          size: (Number.isFinite(d.size) && d.size > 0 ? d.size : 1) * (dead ? 0.7 + 0.3 * carcassPct : 1),
          seed: Number.isFinite(d.seed01) ? d.seed01 : 0,
          carcassPct,
          timeSec,
        },
        sx: sp.x,
        sy: sp.y,
      });
    }
    for (const id of world.deerDisp.keys()) {
      if (!seenDeer.has(id)) world.deerDisp.delete(id);
    }
  }

  // Deterministic screen-order budget (closest to screen centre first).
  const cx = viewW * 0.5;
  const cy = viewH * 0.5;
  if (groundCandidates.length > MAX_GROUND_ANIMALS) {
    groundCandidates.sort((p, q) => {
      const dp = (p.sx - cx) ** 2 + (p.sy - cy) ** 2;
      const dq = (q.sx - cx) ** 2 + (q.sy - cy) ** 2;
      return dp - dq;
    });
    groundCandidates.length = MAX_GROUND_ANIMALS;
  }

  const drawnGround = groundCandidates.length;
  for (let i = 0; i < drawnGround; i++) {
    const { a, sx, sy } = groundCandidates[i];
    drawList.push({
      kind: 'wildlife',
      depth: a.x + a.y,
      depthX: a.x,
      depthY: a.y,
      sx,
      sy,
      animal: a,
      timeSec,
    });
  }

  // Birds — few flocks, visible only during their occasional activity window.
  const birds = [];
  const birdBudget = Math.min(MAX_BIRDS, MAX_DRAWN_ANIMALS - drawnGround);
  if (birdBudget > 0) {
    const bbx0 = Math.floor(tileBounds.minTx / BIRD_BLOCK);
    const bbx1 = Math.floor(tileBounds.maxTx / BIRD_BLOCK);
    const bby0 = Math.floor(tileBounds.minTy / BIRD_BLOCK);
    const bby1 = Math.floor(tileBounds.maxTy / BIRD_BLOCK);
    for (let by = bby0; by <= bby1 && birds.length < birdBudget; by++) {
      for (let bx = bbx0; bx <= bbx1 && birds.length < birdBudget; bx++) {
        if (hash01(bx, by, seed ^ 0x4848) >= BIRD_BLOCK_CHANCE) continue;
        const ox = Math.floor(hash01(bx, by, seed ^ 0x5959) * BIRD_BLOCK);
        const oy = Math.floor(hash01(bx, by, seed ^ 0x6a6a) * BIRD_BLOCK);
        const anchorX = bx * BIRD_BLOCK + ox;
        const anchorY = by * BIRD_BLOCK + oy;
        if (anchorX < 1 || anchorY < 1 || anchorX >= W - 1 || anchorY >= H - 1) continue;
        if (!isGrazeTile(map, anchorX, anchorY)) continue;
        if (!farFromBuildings(bRects, anchorX, anchorY, 36)) continue;
        const flockSp = project(anchorX, anchorY);
        if (
          !flockSp ||
          flockSp.x < -(marginX + 190 * zoom) ||
          flockSp.x > viewW + marginX + 190 * zoom ||
          flockSp.y < -(marginTop + 170 * zoom) ||
          flockSp.y > viewH + marginBottom + 170 * zoom
        ) {
          continue;
        }
        const flock = ensureFlock(world, bx, by, anchorX, anchorY);
        // Occasional: active for a short window each cycle.
        const localT = (((timeSec + flock.activeOffset) % flock.period) + flock.period) % flock.period;
        if (localT > flock.activeDur) continue;
        const fade = clamp(Math.min(localT / 0.6, (flock.activeDur - localT) / 0.6), 0, 1);
        if (fade <= 0.02) continue;
        for (let i = 0; i < flock.birds.length && birds.length < birdBudget; i++) {
          const b = flock.birds[i];
          const ang = b.phase + timeSec * b.angSpeed * b.dir;
          const wx = flock.cx + Math.cos(ang) * b.radius;
          const wy = flock.cy + Math.sin(ang) * b.radius * 0.8;
          const sp = project(wx, wy);
          if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
          const sx = sp.x;
          const sy = sp.y - b.alt * zoom - Math.sin(timeSec * 2.2 + b.wobble) * 1.6 * zoom;
          if (sx < -marginX || sx > viewW + marginX || sy < -marginTop || sy > viewH + marginBottom) continue;
          birds.push({
            sx,
            sy,
            size: b.size,
            alpha: fade,
            wing: Math.sin(timeSec * 9.5 + b.flapPhase),
            glide: Math.max(0, Math.sin(timeSec * 0.9 + b.wobble)),
          });
        }
      }
    }
  }

  return birds;
}

function drawBird(ctx, bird, zoom) {
  const s = bird.size;
  const flap = bird.wing;
  const span = 7.5 * s;
  const lift = 2.6 * s;
  ctx.save();
  ctx.globalAlpha *= clamp(bird.alpha, 0, 1) * 0.9;
  ctx.translate(bird.sx, bird.sy);
  ctx.scale(zoom, zoom);
  ctx.fillStyle = '#3d3329';
  ctx.strokeStyle = 'rgba(30, 24, 18, 0.55)';
  ctx.lineWidth = 0.5;
  // Wings — shallow V with animated flapping
  const wingY = -lift * flap;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-span * 0.5, wingY - lift * 0.55, -span, wingY + lift * 0.25);
  ctx.quadraticCurveTo(-span * 0.45, wingY + lift * 0.55, 0, 1.2 * s);
  ctx.quadraticCurveTo(span * 0.45, wingY + lift * 0.55, span, wingY + lift * 0.25);
  ctx.quadraticCurveTo(span * 0.5, wingY - lift * 0.55, 0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Body
  ctx.fillStyle = '#332a22';
  ctx.beginPath();
  ctx.ellipse(0, 0.4 * s, 2.0 * s, 1.15 * s, 0, 0, TAU);
  ctx.fill();
  // Head / beak
  ctx.fillStyle = '#2b231c';
  ctx.beginPath();
  ctx.arc(1.7 * s, -0.1 * s, 0.85 * s, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#b78952';
  ctx.beginPath();
  ctx.moveTo(2.4 * s, -0.2 * s);
  ctx.lineTo(3.6 * s, 0.05 * s);
  ctx.lineTo(2.4 * s, 0.4 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draw circling birds above the depth-sorted world layer.
 */
export function drawCivWildlifeBirds(ctx, birds, zoom) {
  if (!ctx || !Array.isArray(birds) || birds.length === 0 || !(zoom > 0)) return;
  for (let i = 0; i < birds.length; i++) drawBird(ctx, birds[i], zoom);
}
