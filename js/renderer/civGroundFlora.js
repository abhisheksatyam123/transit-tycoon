/**
 * Ambient ground flora & woodland-edge props (render-only, zero simulation/state mutation).
 *
 * Supplies cached painterly sprite quads (grass tufts, ferns, berry shrubs, wildflowers,
 * mossy stones, fallen twigs, shoreline reeds, and feathered forest-floor moss pads) drawn
 * on the terrain surface underneath depth-sorted trees, buildings, and units. Works identically
 * on WebGPU (WorldInstancer `gi.push`) and Canvas2D (`ctx.drawImage`).
 */

const TAU = Math.PI * 2;
const INK = 'rgba(42, 30, 16, 0.72)';

function hash2D(ix, iy, salt) {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x, y, salt) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let fx = x - x0, fy = y - y0;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2D(x0, y0, salt), b = hash2D(x0 + 1, y0, salt);
  const c = hash2D(x0, y0 + 1, salt), d = hash2D(x0 + 1, y0 + 1, salt);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function makeCanvas(w, h) {
  try {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
  } catch { /* ignore */ }
  return null;
}

function oval(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}

function paintTuft(ctx, cx, cy, variant) {
  // Soft contact shadow
  ctx.fillStyle = 'rgba(28, 38, 16, 0.24)';
  oval(ctx, cx + 1.2, cy + 1.4, variant === 'tall' ? 10 : 8.5, 3.2);
  ctx.fill();

  const blades = variant === 'tall'
    ? [[-7.2, -13.5, -2.5], [-4.4, -18.5, -1.6], [-1.0, -21.0, -0.3], [2.4, -19.5, 0.8], [5.8, -15.0, 2.0], [8.2, -11.0, 2.9]]
    : variant === 'dry'
      ? [[-6.5, -9.5, -2.4], [-2.5, -12.0, -0.8], [1.4, -11.2, 0.5], [5.5, -9.0, 2.0]]
      : [[-7.5, -10.5, -2.8], [-4.8, -14.0, -1.6], [-1.4, -15.8, -0.4], [1.8, -14.6, 0.7], [5.0, -12.0, 1.8], [7.6, -9.2, 2.8]];

  const backCol = variant === 'dry' ? '#5e6232' : '#3d5824';
  const midCol = variant === 'dry' ? '#8c8a48' : variant === 'tall' ? '#618238' : '#587833';
  const tipCol = variant === 'dry' ? '#b8ae64' : variant === 'tall' ? '#a6bd66' : '#8faa55';

  ctx.lineCap = 'round';
  // Back shadow blades
  ctx.strokeStyle = backCol;
  ctx.lineWidth = 2.4;
  for (let i = 0; i < blades.length; i += 2) {
    const [dx, dy, bx] = blades[i];
    ctx.beginPath();
    ctx.moveTo(cx + bx, cy + 0.5);
    ctx.quadraticCurveTo(cx + bx + dx * 0.45, cy + dy * 0.55, cx + dx, cy + dy);
    ctx.stroke();
  }
  // Mid olive blades
  ctx.strokeStyle = midCol;
  ctx.lineWidth = 2.1;
  for (let i = 0; i < blades.length; i++) {
    const [dx, dy, bx] = blades[i];
    ctx.beginPath();
    ctx.moveTo(cx + bx * 0.85, cy + 0.5);
    ctx.quadraticCurveTo(cx + bx + dx * 0.42, cy + dy * 0.58, cx + dx * 0.96, cy + dy * 0.96);
    ctx.stroke();
  }
  // Sunlit NW blade highlights
  ctx.strokeStyle = tipCol;
  ctx.lineWidth = 1.25;
  for (let i = 1; i < blades.length - 1; i++) {
    const [dx, dy, bx] = blades[i];
    ctx.beginPath();
    ctx.moveTo(cx + bx * 0.5 + dx * 0.25, cy + dy * 0.35);
    ctx.quadraticCurveTo(cx + bx + dx * 0.45, cy + dy * 0.65, cx + dx * 0.95, cy + dy * 0.98);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

function paintFern(ctx, cx, cy) {
  ctx.fillStyle = 'rgba(26, 38, 16, 0.28)';
  oval(ctx, cx + 1, cy + 1.5, 13.5, 5.2);
  ctx.fill();

  const fronds = [
    [-14, -7], [-11, -13], [-5, -17], [1, -16], [7, -14], [12, -9], [14, -4], [-9, -3], [9, -2],
  ];
  ctx.lineCap = 'round';
  for (let i = 0; i < fronds.length; i++) {
    const [dx, dy] = fronds[i];
    const lit = dx < 2 && dy < -6;
    ctx.strokeStyle = '#2d441b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 0.5);
    ctx.quadraticCurveTo(cx + dx * 0.45, cy + dy * 0.9, cx + dx, cy + dy);
    ctx.stroke();

    ctx.strokeStyle = lit ? '#789844' : '#4e6f2c';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 0.2);
    ctx.quadraticCurveTo(cx + dx * 0.45, cy + dy * 0.85, cx + dx * 0.96, cy + dy * 0.96);
    ctx.stroke();

    // Small lateral leaflet ticks
    ctx.strokeStyle = lit ? '#92b058' : '#5f8236';
    ctx.lineWidth = 1.25;
    for (let t = 0.35; t <= 0.8; t += 0.22) {
      const mx = cx + dx * t, my = cy + dy * t;
      ctx.beginPath();
      ctx.moveTo(mx - 2.0, my - 1.2);
      ctx.lineTo(mx + 2.0, my + 0.8);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
}

function paintShrub(ctx, cx, cy, withBerries) {
  ctx.fillStyle = 'rgba(26, 34, 16, 0.28)';
  oval(ctx, cx + 2.5, cy + 2.2, 16.5, 6.2, -0.06);
  ctx.fill();

  const lobes = [
    [-7.5, -5.5, 7.6, 6.4, '#365022'],
    [7.2, -5.0, 7.2, 6.0, '#30471e'],
    [-1.0, -8.5, 8.8, 7.5, '#425f28'],
    [-5.2, -9.8, 6.2, 5.2, '#5c7c37'],
    [3.5, -9.2, 5.8, 4.8, '#4e6c30'],
    [-3.2, -12.0, 4.4, 3.6, '#769648'],
  ];
  // Outer dark sepia outline pass
  ctx.fillStyle = INK;
  for (let i = 0; i < 3; i++) {
    const [ox, oy, rx, ry] = lobes[i];
    oval(ctx, cx + ox, cy + oy, rx + 1.1, ry + 1.1);
    ctx.fill();
  }
  for (const [ox, oy, rx, ry, col] of lobes) {
    ctx.fillStyle = col;
    oval(ctx, cx + ox, cy + oy, rx, ry);
    ctx.fill();
  }
  if (withBerries) {
    const berries = [[-5.5, -8.2], [-2.0, -6.4], [3.2, -7.8], [5.8, -5.6], [-0.4, -10.8]];
    for (const [bx, by] of berries) {
      ctx.fillStyle = '#3d1c16';
      oval(ctx, cx + bx, cy + by + 0.5, 1.8, 1.8);
      ctx.fill();
      ctx.fillStyle = '#b45346';
      oval(ctx, cx + bx, cy + by, 1.45, 1.45);
      ctx.fill();
      ctx.fillStyle = '#dfa08e';
      oval(ctx, cx + bx - 0.4, cy + by - 0.4, 0.5, 0.5);
      ctx.fill();
    }
  }
}

function paintFlowers(ctx, cx, cy, warmPalette) {
  ctx.fillStyle = 'rgba(28, 38, 16, 0.16)';
  oval(ctx, cx, cy + 1.2, 11, 3.8);
  ctx.fill();

  const cols = warmPalette
    ? ['#f4e9be', '#dfc056', '#f4e9be', '#e5cd78', '#d9a48c']
    : ['#d5cde4', '#f2e8c8', '#d99e92', '#e4dbf0', '#f4ebd0'];
  const pts = [
    [-8.5, -3.5, 1.9], [-4.2, -6.8, 2.2], [0.5, -4.6, 2.0], [5.2, -7.2, 2.1],
    [8.8, -3.2, 1.8], [-1.8, -1.6, 1.7], [3.6, -2.0, 1.8],
  ];
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#3f5c26';
  ctx.lineWidth = 1.2;
  for (const [dx, dy] of pts) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 0.85, cy + 1.2);
    ctx.lineTo(cx + dx, cy + dy + 1.0);
    ctx.stroke();
  }
  // Tiny leaf dots
  ctx.fillStyle = '#537330';
  for (let i = 0; i < pts.length; i += 2) {
    const [dx] = pts[i];
    oval(ctx, cx + dx * 0.8, cy + 0.5, 2.4, 1.1, i % 4 === 0 ? -0.35 : 0.35);
    ctx.fill();
  }
  // Petals + tiny dark golden centers
  for (let i = 0; i < pts.length; i++) {
    const [dx, dy, r] = pts[i];
    ctx.fillStyle = 'rgba(42, 30, 16, 0.35)';
    oval(ctx, cx + dx, cy + dy + 0.4, r + 0.4, r * 0.78 + 0.4);
    ctx.fill();
    ctx.fillStyle = cols[i % cols.length];
    oval(ctx, cx + dx, cy + dy, r, r * 0.78);
    ctx.fill();
    ctx.fillStyle = '#b98d30';
    oval(ctx, cx + dx, cy + dy - 0.1, r * 0.35, r * 0.3);
    ctx.fill();
  }
  ctx.lineCap = 'butt';
}

function paintPebbles(ctx, cx, cy) {
  const stones = [
    [-4.8, 0.2, 5.2, 2.8, -0.15, '#8c8370', '#bdb39e'],
    [3.8, 1.4, 3.6, 2.0, 0.22, '#7d7564', '#aba28e'],
    [0.8, -1.8, 2.8, 1.6, 0.08, '#948b78', '#c5bca7'],
  ];
  ctx.fillStyle = 'rgba(30, 26, 18, 0.26)';
  for (const [ox, oy, rx, ry, rot] of stones) {
    oval(ctx, cx + ox + 1.0, cy + oy + 1.2, rx * 1.05, ry * 0.9, rot);
    ctx.fill();
  }
  for (const [ox, oy, rx, ry, rot, base, hi] of stones) {
    ctx.fillStyle = INK;
    oval(ctx, cx + ox, cy + oy, rx + 0.7, ry + 0.7, rot);
    ctx.fill();
    ctx.fillStyle = base;
    oval(ctx, cx + ox, cy + oy, rx, ry, rot);
    ctx.fill();
    ctx.fillStyle = hi;
    oval(ctx, cx + ox - rx * 0.24, cy + oy - ry * 0.28, rx * 0.52, ry * 0.44, rot);
    ctx.fill();
  }
  // Tiny moss tuft beside main stone
  ctx.fillStyle = 'rgba(84, 112, 46, 0.72)';
  oval(ctx, cx - 7.8, cy + 1.6, 2.8, 1.3, -0.2);
  ctx.fill();
}

function paintLog(ctx, cx, cy) {
  ctx.fillStyle = 'rgba(26, 22, 14, 0.26)';
  oval(ctx, cx + 1, cy + 2.4, 14.5, 4.2, -0.14);
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.14);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(-13.5, -4.4, 27, 7.6, 3.2);
  ctx.fill();
  ctx.fillStyle = '#6c4f31';
  ctx.beginPath();
  ctx.roundRect(-12.5, -3.5, 25, 5.8, 2.6);
  ctx.fill();
  ctx.fillStyle = '#8a6842';
  ctx.beginPath();
  ctx.roundRect(-11.5, -3.0, 23, 2.4, 1.2);
  ctx.fill();
  // Cut end grain
  ctx.fillStyle = '#b99c6e';
  oval(ctx, 11.4, -0.6, 2.2, 2.8);
  ctx.fill();
  // Moss patch hugging the log
  ctx.fillStyle = 'rgba(82, 112, 44, 0.85)';
  oval(ctx, -4.5, -3.2, 5.2, 2.0, 0.08);
  ctx.fill();
  ctx.restore();
}

function paintReeds(ctx, cx, cy) {
  ctx.fillStyle = 'rgba(24, 34, 16, 0.22)';
  oval(ctx, cx + 1, cy + 1.2, 8.5, 2.8);
  ctx.fill();
  const stalks = [
    [-5.5, -18, false], [-2.5, -24, true], [0.8, -21, false], [3.6, -26, true], [6.2, -16, false],
  ];
  ctx.lineCap = 'round';
  for (const [dx, dy, head] of stalks) {
    ctx.strokeStyle = '#3a5422';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx + dx * 0.45, cy + 0.5);
    ctx.quadraticCurveTo(cx + dx * 0.65, cy + dy * 0.55, cx + dx, cy + dy);
    ctx.stroke();
    ctx.strokeStyle = '#6e8c3e';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + dx * 0.45, cy);
    ctx.quadraticCurveTo(cx + dx * 0.62, cy + dy * 0.55, cx + dx * 0.96, cy + dy * 0.94);
    ctx.stroke();
    if (head) {
      ctx.strokeStyle = '#573a22';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx + dx * 0.86, cy + dy * 0.72);
      ctx.lineTo(cx + dx * 0.98, cy + dy * 0.90);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
}

function paintMossPad(ctx, cx, cy) {
  ctx.fillStyle = 'rgba(66, 62, 34, 0.16)';
  oval(ctx, cx, cy, 24, 11.5, -0.08);
  ctx.fill();
  ctx.fillStyle = 'rgba(54, 76, 30, 0.22)';
  oval(ctx, cx - 5, cy - 1, 15, 7.2, 0.12);
  ctx.fill();
  ctx.fillStyle = 'rgba(116, 86, 46, 0.18)';
  oval(ctx, cx + 6, cy + 2, 11, 5.2, -0.15);
  ctx.fill();
}

const DEFS = {
  tuft_lush:    { w: 48, h: 48, ax: 24, ay: 38, draw: (c) => paintTuft(c, 24, 38, 'lush'), sway: 0.7 },
  tuft_tall:    { w: 52, h: 56, ax: 26, ay: 46, draw: (c) => paintTuft(c, 26, 46, 'tall'), sway: 1.0 },
  tuft_dry:     { w: 44, h: 42, ax: 22, ay: 34, draw: (c) => paintTuft(c, 22, 34, 'dry'),  sway: 0.45 },
  fern:         { w: 56, h: 46, ax: 28, ay: 36, draw: (c) => paintFern(c, 28, 36), sway: 0.35 },
  shrub_green:  { w: 56, h: 48, ax: 28, ay: 38, draw: (c) => paintShrub(c, 28, 38, false), sway: 0 },
  shrub_berry:  { w: 56, h: 48, ax: 28, ay: 38, draw: (c) => paintShrub(c, 28, 38, true),  sway: 0 },
  flower_cream: { w: 44, h: 36, ax: 22, ay: 28, draw: (c) => paintFlowers(c, 22, 28, true),  sway: 0.35 },
  flower_wild:  { w: 44, h: 36, ax: 22, ay: 28, draw: (c) => paintFlowers(c, 22, 28, false), sway: 0.35 },
  pebbles:      { w: 40, h: 30, ax: 20, ay: 20, draw: (c) => paintPebbles(c, 20, 20), sway: 0 },
  log_moss:     { w: 52, h: 34, ax: 26, ay: 22, draw: (c) => paintLog(c, 26, 22), sway: 0 },
  reeds:        { w: 44, h: 58, ax: 22, ay: 48, draw: (c) => paintReeds(c, 22, 48), sway: 1.25 },
  moss_pad:     { w: 68, h: 38, ax: 34, ay: 19, draw: (c) => paintMossPad(c, 34, 19), sway: 0 },
};

const spriteCache = new Map();

function getFloraCanvas(kind) {
  const hit = spriteCache.get(kind);
  if (hit) return hit;
  const def = DEFS[kind];
  if (!def) return null;
  const res = 2;
  const cv = makeCanvas(def.w * res, def.h * res);
  const ctx = cv && cv.getContext ? cv.getContext('2d') : null;
  if (!ctx) return null;
  ctx.scale(res, res);
  ctx.lineJoin = 'round';
  def.draw(ctx);
  const entry = { canvas: cv, w: def.w, h: def.h, ax: def.ax, ay: def.ay, res, sway: def.sway };
  spriteCache.set(kind, entry);
  return entry;
}

function getGpuSlot(gi, kind) {
  const entry = getFloraCanvas(kind);
  if (!entry) return null;
  return {
    entry,
    slot: gi.getSlot('flora:' + kind, () => ({ source: entry.canvas, w: entry.w * entry.res, h: entry.h * entry.res, maxDim: 128 })),
  };
}

function isWater(t) { return !!t && (t.terrain === 'water' || t.terrain === 'river' || t.terrain === 'canal'); }
function isForest(t) { return !!t && (t.terrain === 'forest' || (t.trees | 0) > 0); }
function isBlocked(t) {
  return !t || isWater(t) || isForest(t) || t.terrain === 'snow' || t.terrain === 'desert'
    || !!t.rail || !!t.road || !!t.tram || !!t.building || !!t.house
    || !!t.industry || t.industryId != null || !!t.station || !!t.depot
    || t.field !== undefined || t.townId != null;
}

const FLORA_CHUNK = 16;
const floraPlanCache = new WeakMap();

function buildFloraChunk(m, seed, cx, cy) {
  const W = m.width, H = m.height, tiles = m.tiles;
  const x0 = cx * FLORA_CHUNK;
  const y0 = cy * FLORA_CHUNK;
  const x1 = Math.min(W - 1, x0 + FLORA_CHUNK - 1);
  const y1 = Math.min(H - 1, y0 + FLORA_CHUNK - 1);
  const out = [];
  const isoOff = (u, v) => [(u - v) * 32, (u + v) * 16];

  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const idx = ty * W + tx;
      const tile = tiles[idx];
      if (isBlocked(tile)) continue;

      let nearForest = false;
      let nearWater = false;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = ty + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = tx + dx;
          if (nx < 0 || nx >= W) continue;
          const nb = tiles[ny * W + nx];
          if (isForest(nb)) nearForest = true;
          else if (isWater(nb)) nearWater = true;
        }
      }

      const r0 = hash2D(tx, ty, seed + 19);
      const r1 = hash2D(tx, ty, seed + 47);
      const r2 = hash2D(tx, ty, seed + 89);
      const r3 = hash2D(tx, ty, seed + 131);
      const lush = vnoise(tx * 0.16 + 3.2, ty * 0.16 + 7.1, seed + 53);
      const wfPatch = vnoise(tx * 0.20 + 11.7, ty * 0.20 + 2.4, seed + 97);

      if (tile.terrain === 'rock') {
        if (r0 < 0.26) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.65, (r2 - 0.5) * 0.65);
          out.push({ idx, tx, ty, kind: 'pebbles', scale: 0.62 + r3 * 0.25, ox, oy, small: false });
        } else if (r0 < 0.48) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.65, (r2 - 0.5) * 0.65);
          out.push({ idx, tx, ty, kind: 'tuft_dry', scale: 0.52 + r3 * 0.22, ox, oy, small: true });
        }
        continue;
      }

      if (nearForest) {
        out.push({ idx, tx, ty, kind: 'moss_pad', scale: 0.92 + r0 * 0.22, ox: (r1 - 0.5) * 10, oy: (r2 - 0.5) * 4, small: false });
        if (r0 < 0.48) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.66, (r2 - 0.5) * 0.66);
          out.push({ idx, tx, ty, kind: 'fern', scale: 0.56 + r3 * 0.22, ox, oy, small: false });
        }
        if (r1 < 0.28) {
          const [ox, oy] = isoOff((r2 - 0.5) * 0.62, (r3 - 0.5) * 0.62);
          out.push({ idx, tx, ty, kind: r0 < 0.35 ? 'shrub_berry' : 'shrub_green', scale: 0.52 + r0 * 0.24, ox, oy, small: false });
        } else if (r1 > 0.88) {
          const [ox, oy] = isoOff((r2 - 0.5) * 0.55, (r3 - 0.5) * 0.55);
          out.push({ idx, tx, ty, kind: 'log_moss', scale: 0.56 + r0 * 0.16, ox, oy, small: false });
        }
        if (r2 < 0.68) {
          const [ox, oy] = isoOff((r0 - 0.5) * 0.72, (r3 - 0.5) * 0.72);
          out.push({ idx, tx, ty, kind: 'tuft_tall', scale: 0.50 + r1 * 0.22, ox, oy, small: true });
        }
        continue;
      }

      if (nearWater) {
        if (r0 < 0.58) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.60, (r2 - 0.5) * 0.60);
          out.push({ idx, tx, ty, kind: 'reeds', scale: 0.58 + r3 * 0.24, ox, oy, small: false });
        }
        if (r1 < 0.34) {
          const [ox, oy] = isoOff((r2 - 0.5) * 0.66, (r3 - 0.5) * 0.66);
          out.push({ idx, tx, ty, kind: 'pebbles', scale: 0.52 + r0 * 0.20, ox, oy, small: false });
        }
        if (r2 < 0.65) {
          const [ox, oy] = isoOff((r0 - 0.5) * 0.68, (r3 - 0.5) * 0.68);
          out.push({ idx, tx, ty, kind: 'tuft_tall', scale: 0.50 + r1 * 0.20, ox, oy, small: true });
        }
        continue;
      }

      const tuftCount = lush > 0.66 ? 2 : (r0 < 0.72 ? 1 : 0);
      for (let k = 0; k < tuftCount; k++) {
        const hA = hash2D(tx, ty, seed + 211 + k * 37);
        const hB = hash2D(tx, ty, seed + 251 + k * 41);
        const hC = hash2D(tx, ty, seed + 293 + k * 43);
        const [ox, oy] = isoOff((hA - 0.5) * 0.74, (hB - 0.5) * 0.74);
        const kind = lush > 0.68 && hC > 0.45 ? 'tuft_tall' : lush < 0.34 && hC < 0.5 ? 'tuft_dry' : 'tuft_lush';
        out.push({ idx, tx, ty, kind, scale: 0.46 + hC * 0.24, ox, oy, small: true });
      }
      if (wfPatch > 0.52 && r1 < 0.42) {
        const [ox, oy] = isoOff((r2 - 0.5) * 0.68, (r3 - 0.5) * 0.68);
        out.push({ idx, tx, ty, kind: wfPatch > 0.68 ? 'flower_cream' : 'flower_wild', scale: 0.52 + r0 * 0.22, ox, oy, small: false });
      }
      if (lush > 0.62 && r2 < 0.085) {
        const [ox, oy] = isoOff((r0 - 0.5) * 0.58, (r1 - 0.5) * 0.58);
        out.push({ idx, tx, ty, kind: r3 < 0.4 ? 'shrub_berry' : 'shrub_green', scale: 0.48 + r0 * 0.22, ox, oy, small: false });
      } else if (r3 < 0.075) {
        const [ox, oy] = isoOff((r0 - 0.5) * 0.62, (r1 - 0.5) * 0.62);
        out.push({ idx, tx, ty, kind: 'pebbles', scale: 0.48 + r2 * 0.20, ox, oy, small: false });
      }
    }
  }
  return out;
}

/**
 * Draw deterministic ambient meadow & forest-edge ground flora over visible unbuilt tiles.
 * Placements are cached lazily per 16x16 chunk (`WeakMap` on `map.tiles`); static (no per-frame sway).
 * Safe on both WebGPU (`gi != null`) and Canvas2D (`gi == null`).
 */
export function drawGroundFloraPass(gi, ctx, state, bounds, projectFn, zoom, _windT = 0, occupied = null) {
  if (!(zoom >= 0.42) || !state?.map?.tiles || !bounds) return;
  const m = state.map;
  const W = m.width, H = m.height, tiles = m.tiles;
  const seed = (Number(m.seed ?? m.mapSeed ?? state.seed) || 0) >>> 0;
  const x0 = Math.max(0, Math.floor(bounds.minX));
  const x1 = Math.min(W - 1, Math.ceil(bounds.maxX));
  const y0 = Math.max(0, Math.floor(bounds.minY));
  const y1 = Math.min(H - 1, Math.ceil(bounds.maxY));
  const drawSmall = zoom >= 0.56;

  let plan = floraPlanCache.get(tiles);
  if (!plan || plan.w !== W || plan.h !== H || plan.seed !== seed) {
    plan = { w: W, h: H, seed, chunks: new Map() };
    floraPlanCache.set(tiles, plan);
  }

  const cx0 = Math.floor(x0 / FLORA_CHUNK);
  const cx1 = Math.floor(x1 / FLORA_CHUNK);
  const cy0 = Math.floor(y0 / FLORA_CHUNK);
  const cy1 = Math.floor(y1 / FLORA_CHUNK);
  const maxProps = gi ? 850 : 420;
  let count = 0;

  for (let cy = cy0; cy <= cy1 && count < maxProps; cy++) {
    for (let cx = cx0; cx <= cx1 && count < maxProps; cx++) {
      const key = cy * 1024 + cx;
      let list = plan.chunks.get(key);
      if (!list) {
        list = buildFloraChunk(m, seed, cx, cy);
        plan.chunks.set(key, list);
      }
      for (let i = 0; i < list.length && count < maxProps; i++) {
        const it = list[i];
        if (it.small && !drawSmall) continue;
        if (it.tx < x0 || it.tx > x1 || it.ty < y0 || it.ty > y1) continue;
        if (occupied && occupied.has(it.idx)) continue;
        // Skip tiles cleared/built after the chunk was cached
        const tile = tiles[it.idx];
        if (!tile || isBlocked(tile)) continue;
        const sp = projectFn(it.tx, it.ty);
        if (!sp) continue;
        const px = sp.x + it.ox * zoom;
        const py = sp.y + it.oy * zoom;
        const sc = it.scale * zoom;
        if (gi) {
          const pack = getGpuSlot(gi, it.kind);
          if (!pack || !pack.slot) continue;
          const e = pack.entry;
          gi.push(pack.slot, px, py, e.w * sc, e.h * sc, e.ax / e.w, e.ay / e.h, { shadow: false });
        } else {
          const e = getFloraCanvas(it.kind);
          if (!e || !ctx) continue;
          ctx.drawImage(e.canvas, px - e.ax * sc, py - e.ay * sc, e.w * sc, e.h * sc);
        }
        count++;
      }
    }
  }
}
