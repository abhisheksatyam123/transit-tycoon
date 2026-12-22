/**
 * Ground layer: sloped terrain tops and animated water following the continuous corner heights
 * (see heights.js), a dark earth skirt on the map's south/east edges only, and shore foam.
 * Called per tile in painter's order by the renderer.
 */
import { terrainTop, waterTop, TERRAIN_VARIANTS, WATER_FRAMES } from '../sprites/terrain.js';
import { tileHash, makeSprite } from '../sprites/canvas.js';
import { HALF_W, HALF_H, TILE_W, TILE_H, HEIGHT_STEP as S } from '../core/iso.js';
import { drawSloped } from './slope.js';
import { cliffFace } from '../sprites/terrain.js';
import { blit } from '../sprites/canvas.js';
import { packActive, packState } from '../pack/state.js';
import { drawOgfxGround } from '../pack/ground.js';
import { arcticActive, arcticState, drawArcticSnow, drawArcticRock } from '../pack/arctic.js';
import { tropicActive, drawTropicDesert } from '../pack/tropic.js';
import { toylandActive, drawToylandGround } from '../pack/toyland.js';
import { tropicZoneAt } from '../../simulation/world/climate.js';
import { drawCanalPack, drawRiverPack, drawRiverBanks, extraActive, RIVER_BANKS, RIVER_INSET } from '../pack/extra.js';
import { drawVectorGround, groundArtReady, getWinterBlend, normalizeWinterBlend, getSeason, valueNoise, campaignGroundEnabled } from '../canvasArt/infrastructure/groundArt.js';

/** flat corner heights (river/shore helpers) */
const flat = (c) => c[0] === c[1] && c[1] === c[2] && c[2] === c[3];

/** True when a river tile borders land on any side (only then is its water clipped). */
function riverHasLand(map, x, y) {
  const W = map.width, H = map.height, t = map.tiles;
  const water = (nx, ny) => nx >= 0 && ny >= 0 && nx < W && ny < H && (!!t[ny * W + nx].canal || t[ny * W + nx].terrain === 'water');
  return !water(x, y - 1) || !water(x + 1, y) || !water(x, y + 1) || !water(x - 1, y);
}

/**
 * Clip path of a flat river tile (centre cx, cy): the diamond with each land-bordering edge pushed inward by
 * RIVER_INSET px. Corner N sits between edges N-E (neighbour N) and W-N (neighbour W), and so on.
 */
function riverClipPath(ctx, map, x, y, cx, cy) {
  const W = map.width, H = map.height, t = map.tiles;
  const water = (nx, ny) => nx >= 0 && ny >= 0 && nx < W && ny < H && (!!t[ny * W + nx].canal || t[ny * W + nx].terrain === 'water');
  const land = [!water(x, y - 1), !water(x + 1, y), !water(x, y + 1), !water(x - 1, y)];
  // inward unit normals of edges: 0 N-E, 1 E-S, 2 S-W, 3 W-N
  const nrm = [[-0.894, 0.447], [-0.894, -0.447], [0.894, -0.447], [0.894, 0.447]];
  const d = RIVER_INSET;
  const corner = (px, py, e1, e2) => {
    let ox = 0, oy = 0;
    if (land[e1]) { ox += nrm[e1][0] * d; oy += nrm[e1][1] * d; }
    if (land[e2]) { ox += nrm[e2][0] * d; oy += nrm[e2][1] * d; }
    return [px + ox, py + oy];
  };
  const N = corner(cx, cy - 16, 0, 3), E = corner(cx + 32, cy, 1, 0), S = corner(cx, cy + 16, 2, 1), Wp = corner(cx - 32, cy, 3, 2);
  ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); ctx.lineTo(S[0], S[1]); ctx.lineTo(Wp[0], Wp[1]); ctx.closePath();
}

/** Fast array memo of sprites (avoids string-key allocation per tile per frame). */
const KINDS = ['grass', 'forest', 'desert', 'rock', 'snow', 'water'];
const KIND_INDEX = { grass: 0, forest: 1, desert: 2, rock: 3, snow: 4, water: 5 };
/** colour of the map-edge skirt */
const SKIRT = '#3b2f22';
/** @type {any[]} index: kind*TERRAIN_VARIANTS + variant */
const tops = [];
/** @type {any[]} index: frame*TERRAIN_VARIANTS + variant */
const waters = [];

/**
 * @param {number} k kind index
 * @param {number} v variant
 */
function top(k, v) {
  const i = k * TERRAIN_VARIANTS + v;
  return tops[i] || (tops[i] = terrainTop(KINDS[k], v));
}

/** Deterministic integer sub-hash in [0, 0x7fffffff] from tile hash and salt. */
function mixHash(hash, salt) {
  let h = (Math.imul((hash ^ salt) | 0, 0x27d4eb2d) ^ (salt << 7)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

/** Biome dither tint for soft land-to-land borders. */
export const BIOME_DITHER_COLOR = {
  grass: 'rgba(104, 165, 66, 0.34)',
  forest: 'rgba(72, 122, 46, 0.34)',
  desert: 'rgba(216, 194, 122, 0.34)',
  rock: 'rgba(134, 134, 126, 0.34)',
  snow: 'rgba(232, 241, 249, 0.48)',
};

const WILDFLOWER_COLORS = [
  'rgba(246, 224, 118, 0.65)',
  'rgba(242, 184, 200, 0.58)',
  'rgba(216, 232, 120, 0.60)',
  'rgba(250, 246, 226, 0.62)',
];

/**
 * Minimum Chebyshev distance (1, 2, or 3 = >2) from water tile (x, y) to nearest land tile.
 * Returns 1 if bordering land (within 1 tile), 2 if within 2 tiles, or 3 if offshore (>2 tiles).
 */
function landDistanceTier(map, x, y) {
  const W = map.width, H = map.height, t = map.tiles;
  let minD = 3;
  for (let dy = -2; dy <= 2; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= H) continue;
    const row = ny * W;
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= W) continue;
      const nt = t[row + nx];
      if (nt && nt.terrain !== 'water') {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (d === 1) return 1;
        if (d < minD) minD = d;
      }
    }
  }
  return minD;
}

/**
 * Deterministic post-base terrain richness pass (render-only, zero Math.random, zero state mutation).
 * Runs after both `drawVectorGround` and procedural `drawSloped` to add:
 *  - Grass clover/wildflower flecks, forest moss, rock/desert grain, and soft biome-border edge dither
 *  - Snow/frostline sculpting (cool blue-slate SE slope drift shadows, crisp ivory crest flecks, frost-rim highlights)
 *  - Deep-water vs. shallow coastal tinting (2-tile land-distance check) and flat-bank shoreline reeds/pebbles
 *  - Soft ground ambient-occlusion contact shadows under `tile.building` and subtle verges along `tile.road`/`tile.rail`
 */
/**
 * Deterministic hillside boulder micro-props (~14% of unbuilt, non-forest, non-field
 * rock / sloped / height >= 3 tiles): 2-3 faceted isometric boulders with AO shadow,
 * sunlit NW highlight, lichen fleck, and winter snow cap.
 */
export function drawHillsideOutcrops(ctx, tile, x, y, sx, sy, c, hash, wb = 0) {
  if (!tile || tile.building || tile.road || tile.rail || tile.tram) return false;
  if (tile.terrain === 'water' || tile.terrain === 'forest' || (tile.trees | 0) > 0) return false;
  if (tile.field !== undefined) return false;
  const eligible = tile.terrain === 'rock' || !flat(c) || (tile.height | 0) >= 3;
  if (!eligible) return false;
  if ((mixHash(hash, 409) % 100) >= 14) return false;

  const nBoulders = 2 + (mixHash(hash, 419) % 2); // 2 or 3 boulders
  const isSnowy = wb >= 0.45 || tile.terrain === 'snow';
  const hasEllipse = typeof ctx.ellipse === 'function';
  const hasArc = typeof ctx.arc === 'function';
  const hasMoveTo = typeof ctx.moveTo === 'function';

  ctx.save();
  try {
    for (let i = 0; i < nBoulders; i++) {
      const h = mixHash(hash, 431 + i * 19);
      const u = 0.22 + ((h % 56) / 100);
      const v = 0.22 + (((h >>> 6) % 56) / 100);
      const pt = surfPt(sx, sy, c, u, v);
      const px = pt[0], py = pt[1];
      const r = 2.4 + ((h >>> 12) % 3) * 0.75;
      const bh = r * (0.85 + ((h >>> 14) % 2) * 0.25);

      // Ground AO shadow
      ctx.fillStyle = 'rgba(20, 24, 28, 0.24)';
      ctx.beginPath();
      if (hasEllipse) {
        if (hasMoveTo) ctx.moveTo(px + 1.0 + r * 1.1, py + 1.0);
        ctx.ellipse(px + 1.0, py + 1.0, r * 1.1, r * 0.52, 0, 0, Math.PI * 2);
      } else if (hasArc) {
        ctx.arc(px + 1.0, py + 1.0, r * 0.8, 0, Math.PI * 2);
      }
      ctx.fill();

      // Faceted boulder body
      ctx.fillStyle = i % 2 === 0 ? '#7b776e' : '#8a8478';
      ctx.beginPath();
      ctx.moveTo(px - r, py);
      ctx.lineTo(px - r * 0.52, py - bh);
      ctx.lineTo(px + r * 0.34, py - bh * 1.08);
      ctx.lineTo(px + r * 0.96, py - bh * 0.16);
      ctx.lineTo(px + r * 0.48, py + r * 0.34);
      ctx.lineTo(px - r * 0.46, py + r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#4d4a44';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // Sunlit NW facet highlight
      ctx.fillStyle = '#b6b0a2';
      ctx.beginPath();
      ctx.moveTo(px - r * 0.52, py - bh);
      ctx.lineTo(px + r * 0.34, py - bh * 1.08);
      ctx.lineTo(px + r * 0.12, py - bh * 0.28);
      ctx.lineTo(px - r * 0.72, py - bh * 0.22);
      ctx.closePath();
      ctx.fill();

      // Subtle lichen fleck
      ctx.fillStyle = 'rgba(134, 152, 92, 0.55)';
      ctx.beginPath();
      if (hasEllipse) {
        if (hasMoveTo) ctx.moveTo(px + r * 0.25 + 0.9, py - bh * 0.35);
        ctx.ellipse(px + r * 0.25, py - bh * 0.35, 0.9, 0.55, 0.2, 0, Math.PI * 2);
      } else if (hasArc) {
        ctx.arc(px + r * 0.25, py - bh * 0.35, 0.7, 0, Math.PI * 2);
      }
      ctx.fill();

      // Winter snow cap
      if (isSnowy) {
        ctx.fillStyle = 'rgba(238, 246, 252, 0.82)';
        ctx.beginPath();
        ctx.moveTo(px - r * 0.54, py - bh * 0.86);
        ctx.lineTo(px - r * 0.52, py - bh);
        ctx.lineTo(px + r * 0.34, py - bh * 1.08);
        ctx.lineTo(px + r * 0.62, py - bh * 0.66);
        ctx.lineTo(px + r * 0.08, py - bh * 0.54);
        ctx.closePath();
        ctx.fill();
      }
    }
  } finally {
    ctx.restore();
  }
  return true;
}

export function drawTerrainRichness(ctx, map, x, y, sx, sy, wc, c, tile, hash, winterBlend = 0) {
  const W = map.width, H = map.height, t = map.tiles;
  const flowing = !!(tile.river || tile.canal);
  const wb = arcticState.on ? 0 : normalizeWinterBlend(winterBlend);
  const hasMoveTo = typeof ctx.moveTo === 'function';
  const hasArc = typeof ctx.arc === 'function';
  const dot = (px, py, r) => {
    if (hasArc) {
      if (hasMoveTo) ctx.moveTo(px + r, py);
      ctx.arc(px, py, r, 0, Math.PI * 2);
    } else if (hasMoveTo) {
      ctx.moveTo(px - r, py);
      ctx.lineTo(px, py - r);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r);
      ctx.closePath();
    }
  };

  // 1. Open water bathymetry is rendered smoothly per-corner in groundArt.js (no flat per-tile diamonds).
  if (tile.terrain === 'water' || flowing) return;

  ctx.save();
  try {
    const hasEllipse = typeof ctx.ellipse === 'function';
    const hasQuad = typeof ctx.quadraticCurveTo === 'function';
    const oval = (px, py, rx, ry, rot = 0) => {
      if (hasEllipse) {
        if (hasMoveTo) ctx.moveTo(px + Math.cos(rot) * rx, py + Math.sin(rot) * rx);
        ctx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
      } else {
        dot(px, py, (rx + ry) * 0.5);
      }
    };

    // 2. Organic biome-border edge dither between neighbouring land biomes (grass/forest/rock/desert/snow)
    const edges = [
      { nx: x, ny: y - 1, u0: 0.08, v0: 0.05, u1: 0.92, v1: 0.05, inU: 0, inV: 1, rot: 0.46, e0: [0, 0], e1: [1, 0] }, // N-E edge
      { nx: x + 1, ny: y, u0: 0.95, v0: 0.08, u1: 0.95, v1: 0.92, inU: -1, inV: 0, rot: -0.46, e0: [1, 0], e1: [1, 1] }, // E-S edge
      { nx: x, ny: y + 1, u0: 0.08, v0: 0.95, u1: 0.92, v1: 0.95, inU: 0, inV: -1, rot: 0.46, e0: [0, 1], e1: [1, 1] }, // S-W edge
      { nx: x - 1, ny: y, u0: 0.05, v0: 0.08, u1: 0.05, v1: 0.92, inU: 1, inV: 0, rot: -0.46, e0: [0, 0], e1: [0, 1] }, // W-N edge
    ];
    for (let ei = 0; ei < 4; ei++) {
      const ed = edges[ei];
      if (ed.nx < 0 || ed.ny < 0 || ed.nx >= W || ed.ny >= H) continue;
      const nbr = t[ed.ny * W + ed.nx];
      if (!nbr || nbr.terrain === tile.terrain) continue;
      const ditherCol = BIOME_DITHER_COLOR[nbr.terrain];
      if (ditherCol) {
        const tuftCount = 5 + (mixHash(hash, 13 + ei * 17) % 3); // 5..7 organic tufts/drifts
        ctx.fillStyle = ditherCol;
        ctx.beginPath();
        for (let k = 0; k < tuftCount; k++) {
          const baseF = (k + 0.5) / tuftCount;
          const jitterF = ((mixHash(hash, 10 + ei * 13 + k) % 19) - 9) * 0.012;
          const f = Math.max(0.05, Math.min(0.95, baseF + jitterF));
          const drift = ((mixHash(hash, 29 + ei * 11 + k) % 11) - 2) * 0.012;
          const u = Math.max(0.02, Math.min(0.98, ed.u0 + (ed.u1 - ed.u0) * f + ed.inU * drift));
          const v = Math.max(0.02, Math.min(0.98, ed.v0 + (ed.v1 - ed.v0) * f + ed.inV * drift));
          const pt = surfPt(sx, sy, c, u, v);
          const rx = 1.6 + (mixHash(hash, 40 + ei * 7 + k) % 5) * 0.55;
          const ry = rx * (0.42 + (mixHash(hash, 53 + ei * 7 + k) % 4) * 0.08);
          oval(pt[0], pt[1], rx, ry, ed.rot);
        }
        ctx.fill();
      }
    }

    // 3. Micro-detail flecks: noise-gated grass clover/wildflowers, forest moss, rock/desert grain
    // Campaign maps use drawCampaignGround for hand-inked painterly texture & curved shorelines.
    const isCampaign = campaignGroundEnabled();
    if (!isCampaign && !tile.building && !tile.road && !tile.rail) {
      const season = getSeason();
      if (tile.terrain === 'grass' && wb < 0.85) {
        const patchN = valueNoise(x * 0.22, y * 0.22, 83);
        // Clover tufts gated by continuous meadow patch noise (> 0.56)
        if (patchN > 0.56) {
          ctx.fillStyle = 'rgba(74, 133, 44, 0.48)';
          ctx.beginPath();
          for (let k = 0; k < 3; k++) {
            const u = 0.2 + ((mixHash(hash, 101 + k) % 60) / 100);
            const v = 0.2 + ((mixHash(hash, 131 + k) % 60) / 100);
            const pt = surfPt(sx, sy, c, u, v);
            const r = 1.1 + (mixHash(hash, 151 + k) % 2) * 0.4;
            dot(pt[0], pt[1], r);
          }
          ctx.fill();
        }

        // Wildflower flecks gated by higher patch noise (> 0.68) and suppressed in winter
        if (patchN > 0.68 && wb < 0.45 && season !== 'winter') {
          const wfCol = WILDFLOWER_COLORS[mixHash(hash, 173) % WILDFLOWER_COLORS.length];
          ctx.fillStyle = wfCol;
          ctx.beginPath();
          const u = 0.24 + ((mixHash(hash, 181) % 52) / 100);
          const v = 0.24 + ((mixHash(hash, 191) % 52) / 100);
          const pt = surfPt(sx, sy, c, u, v);
          dot(pt[0], pt[1], 1.0);
          ctx.fill();
        }
      } else if (tile.terrain === 'forest') {
        ctx.fillStyle = 'rgba(56, 102, 34, 0.45)';
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const u = 0.2 + ((mixHash(hash, 211 + k) % 60) / 100);
          const v = 0.2 + ((mixHash(hash, 223 + k) % 60) / 100);
          const pt = surfPt(sx, sy, c, u, v);
          dot(pt[0], pt[1], 1.3);
        }
        ctx.fill();
      } else if (tile.terrain === 'rock' || tile.terrain === 'desert') {
        ctx.fillStyle = tile.terrain === 'rock' ? 'rgba(92, 92, 86, 0.45)' : 'rgba(184, 156, 88, 0.42)';
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const u = 0.22 + ((mixHash(hash, 241 + k) % 56) / 100);
          const v = 0.22 + ((mixHash(hash, 251 + k) % 56) / 100);
          const pt = surfPt(sx, sy, c, u, v);
          dot(pt[0], pt[1], 1.1);
        }
        ctx.fill();
      }
    }

    // 4. Organic shorelines: land-side wet bank / beach bevel + unbuilt coastal stones & curved reeds/cattails
    const unbuiltBank = !tile.building && !tile.road && !tile.rail;
    const isIcyBank = tile.terrain === 'snow' || wb >= 0.45;
    const isRockBank = tile.terrain === 'rock';
    const isDesertBank = tile.terrain === 'desert';
    for (let ei = 0; !isCampaign && ei < 4; ei++) {
      const ed = edges[ei];
      if (ed.nx < 0 || ed.ny < 0 || ed.nx >= W || ed.ny >= H) continue;
      const nbr = t[ed.ny * W + ed.nx];
      if (!nbr || nbr.terrain !== 'water') continue;

      const pA = surfPt(sx, sy, c, ed.e0[0], ed.e0[1]);
      const pB = surfPt(sx, sy, c, ed.e1[0], ed.e1[1]);
      const lipDepth = 0.14;
      const wetDepth = 0.055;
      const iA = surfPt(sx, sy, c, ed.e0[0] + ed.inU * lipDepth, ed.e0[1] + ed.inV * lipDepth);
      const iB = surfPt(sx, sy, c, ed.e1[0] + ed.inU * lipDepth, ed.e1[1] + ed.inV * lipDepth);
      const wA = surfPt(sx, sy, c, ed.e0[0] + ed.inU * wetDepth, ed.e0[1] + ed.inV * wetDepth);
      const wB = surfPt(sx, sy, c, ed.e1[0] + ed.inU * wetDepth, ed.e1[1] + ed.inV * wetDepth);

      if (isIcyBank) {
        // Ice-shelf fringe on snow or winter banks
        ctx.fillStyle = 'rgba(220, 236, 248, 0.72)';
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.lineTo(iB[0], iB[1]); ctx.lineTo(iA[0], iA[1]);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(174, 210, 234, 0.56)';
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.lineTo(wB[0], wB[1]); ctx.lineTo(wA[0], wA[1]);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(234, 244, 252, 0.58)';
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const f = 0.14 + k * 0.24 + ((mixHash(hash, 255 + ei * 5 + k) % 7) - 3) * 0.012;
          const u = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * f + ed.inU * 0.11;
          const v = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * f + ed.inV * 0.11;
          const pt = surfPt(sx, sy, c, u, v);
          oval(pt[0], pt[1], 2.8, 1.35, ed.rot);
        }
        ctx.fill();
      } else if (isRockBank) {
        // Basalt shingle bevel on rock shorelines
        ctx.fillStyle = 'rgba(74, 72, 68, 0.58)';
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.lineTo(iB[0], iB[1]); ctx.lineTo(iA[0], iA[1]);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(42, 44, 46, 0.52)';
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.lineTo(wB[0], wB[1]); ctx.lineTo(wA[0], wA[1]);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(104, 100, 94, 0.54)';
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const f = 0.15 + k * 0.23 + ((mixHash(hash, 257 + ei * 5 + k) % 7) - 3) * 0.012;
          const u = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * f + ed.inU * 0.10;
          const v = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * f + ed.inV * 0.10;
          const pt = surfPt(sx, sy, c, u, v);
          oval(pt[0], pt[1], 2.4, 1.2, ed.rot);
        }
        ctx.fill();
      } else {
        // Warm sand lip + scalloped beach ellipses + darker wet-earth waterline on grass/forest/desert
        const bt = map ? shoreTone(map) : 'natural';
        ctx.fillStyle = isDesertBank ? 'rgba(224, 202, 138, 0.52)'
          : bt === 'stone' ? 'rgba(178, 164, 138, 0.56)'
          : bt === 'clean' ? 'rgba(226, 222, 196, 0.56)' : 'rgba(222, 190, 120, 0.58)';
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.lineTo(iB[0], iB[1]); ctx.lineTo(iA[0], iA[1]);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const f = 0.14 + k * 0.24 + ((mixHash(hash, 259 + ei * 5 + k) % 9) - 4) * 0.012;
          const u = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * f + ed.inU * 0.12;
          const v = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * f + ed.inV * 0.12;
          const pt = surfPt(sx, sy, c, u, v);
          oval(pt[0], pt[1], 3.1, 1.45, ed.rot);
        }
        ctx.fill();

        ctx.fillStyle = 'rgba(122, 100, 68, 0.50)';
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.lineTo(wB[0], wB[1]); ctx.lineTo(wA[0], wA[1]);
        ctx.closePath();
        ctx.fill();
      }

      if (unbuiltBank) {
        // Wave-worn coastal stones (warm slate & pale river-stone)
        ctx.fillStyle = 'rgba(136, 128, 114, 0.64)';
        ctx.beginPath();
        for (let k = 0; k < 2; k++) {
          const f = 0.20 + k * 0.50 + ((mixHash(hash, 261 + ei * 4 + k) % 9) - 4) * 0.015;
          const u = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * f + ed.inU * 0.08;
          const v = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * f + ed.inV * 0.08;
          const pt = surfPt(sx, sy, c, u, v);
          const rx = 1.45 + (mixHash(hash, 265 + k) % 2) * 0.45;
          oval(pt[0], pt[1], rx, rx * 0.62, ed.rot);
        }
        ctx.fill();

        ctx.fillStyle = 'rgba(176, 168, 152, 0.54)';
        ctx.beginPath();
        for (let k = 0; k < 2; k++) {
          const f = 0.36 + k * 0.40 + ((mixHash(hash, 269 + ei * 4 + k) % 9) - 4) * 0.012;
          const u = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * f + ed.inU * 0.09;
          const v = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * f + ed.inV * 0.09;
          const pt = surfPt(sx, sy, c, u, v);
          const rx = 1.05 + (mixHash(hash, 273 + k) % 2) * 0.3;
          oval(pt[0], pt[1], rx, rx * 0.65, ed.rot);
        }
        ctx.fill();

        // Curved reeds & miniature cattails along grass/forest banks
        if (!isIcyBank && !isDesertBank && !isRockBank) {
          const reedSeason = getSeason();
          ctx.strokeStyle = reedSeason === 'autumn' ? 'rgba(146, 126, 62, 0.68)' : 'rgba(78, 120, 48, 0.72)';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          const rf = 0.48 + ((mixHash(hash, 271 + ei) % 20) - 10) * 0.01;
          const ru = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * rf + ed.inU * 0.07;
          const rv = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * rf + ed.inV * 0.07;
          const rpt = surfPt(sx, sy, c, ru, rv);
          const stalks = [
            [-1.6, -4.8, -0.4, -2.6],
            [0.4, -5.4, 0.9, -2.8],
            [2.1, -3.9, 1.5, -2.0],
          ];
          for (let si = 0; si < stalks.length; si++) {
            const st = stalks[si];
            ctx.moveTo(rpt[0] + (si - 1) * 1.1, rpt[1] + (si % 2) * 0.4);
            if (hasQuad) {
              ctx.quadraticCurveTo(rpt[0] + st[2], rpt[1] + st[3], rpt[0] + st[0], rpt[1] + st[1]);
            } else {
              ctx.lineTo(rpt[0] + st[0], rpt[1] + st[1]);
            }
          }
          ctx.stroke();

          // Cattail seed heads on taller reed stalks
          ctx.fillStyle = 'rgba(92, 58, 34, 0.80)';
          ctx.beginPath();
          oval(rpt[0] + 0.4, rpt[1] - 4.8, 0.75, 1.35, 0.15);
          oval(rpt[0] - 1.5, rpt[1] - 4.3, 0.65, 1.15, -0.2);
          ctx.fill();
        }
      }
    }

    // 4b. Hillside boulder micro-props on ~14% of unbuilt rock / sloped / elevated tiles
    drawHillsideOutcrops(ctx, tile, x, y, sx, sy, c, hash, wb);

    // 4c. Patchy temperate winter grass frost (#d8e4dc, 0.22-0.38 alpha) modulated by noise + elevation
    if (wb >= 0.45 && tile.terrain === 'grass' && !tile.building && !tile.road && !tile.rail) {
      const frostNoise = valueNoise(x * 0.21, y * 0.21, 97);
      const avgH = (c[0] + c[1] + c[2] + c[3]) * 0.25;
      const elevFactor = Math.max(0, Math.min(1, avgH / 4));
      const frostScore = frostNoise * 0.62 + elevFactor * 0.38;
      if (frostScore > 0.36) {
        const frostAlpha = +(0.22 + Math.min(1, (frostScore - 0.36) / 0.64) * 0.16).toFixed(3);
        ctx.fillStyle = `rgba(216, 228, 220, ${frostAlpha})`;
        ctx.beginPath();
        const patchCount = 3 + (mixHash(hash, 389) % 3);
        for (let k = 0; k < patchCount; k++) {
          const u = 0.16 + ((mixHash(hash, 397 + k * 7) % 68) / 100);
          const v = 0.16 + ((mixHash(hash, 401 + k * 7) % 68) / 100);
          const pt = surfPt(sx, sy, c, u, v);
          const rx = 4.2 + (mixHash(hash, 409 + k) % 4) * 1.1;
          oval(pt[0], pt[1], rx, rx * 0.48, 0.25);
        }
        ctx.fill();
      }
    }

    // 5. Snow / frostline sculpting: SE slope cool blue-slate drift shadows, ivory crest flecks, frost-rim highlights
    const snowStrength = tile.terrain === 'snow' ? 1 : wb;
    if (snowStrength > 0) {
      const seSlope = c[0] > c[2] || c[3] > c[1];
      if (seSlope) {
        const E = surfPt(sx, sy, c, 1, 0);
        const Sp = surfPt(sx, sy, c, 1, 1);
        const Wp = surfPt(sx, sy, c, 0, 1);
        const C = surfPt(sx, sy, c, 0.5, 0.5);
        ctx.fillStyle = `rgba(116, 146, 182, ${+(0.22 * snowStrength).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(C[0], C[1]);
        ctx.lineTo(E[0], E[1]);
        ctx.lineTo(Sp[0], Sp[1]);
        ctx.lineTo(Wp[0], Wp[1]);
        ctx.closePath();
        ctx.fill();
      }
      // Crisp white/ice specular flecks on crests / high ground
      if (c[0] >= c[2] || tile.height >= 2 || (hash & 3) === 0) {
        ctx.fillStyle = `rgba(252, 250, 244, ${+(0.72 * snowStrength).toFixed(3)})`;
        ctx.beginPath();
        for (let k = 0; k < 2; k++) {
          const u = 0.2 + ((mixHash(hash, 307 + k) % 45) / 100);
          const v = 0.2 + ((mixHash(hash, 317 + k) % 45) / 100);
          const pt = surfPt(sx, sy, c, u, v);
          dot(pt[0], pt[1], 1.25);
        }
        ctx.fill();
      }
      // Frost-rim highlight along NW/NE upper crest
      const Wp = surfPt(sx, sy, c, 0.08, 0.88);
      const N = surfPt(sx, sy, c, 0.08, 0.08);
      const E = surfPt(sx, sy, c, 0.88, 0.08);
      ctx.strokeStyle = `rgba(232, 242, 252, ${+(0.24 * snowStrength).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(Wp[0], Wp[1]);
      ctx.lineTo(N[0], N[1]);
      ctx.lineTo(E[0], E[1]);
      ctx.stroke();
    }

    // 6. Soft ground ambient-occlusion contact shadow under buildings & subtle verges along road/rail
    if (tile.building) {
      const N = surfPt(sx, sy, c, 0.14, 0.14);
      const E = surfPt(sx, sy, c, 0.86, 0.14);
      const Sp = surfPt(sx, sy, c, 0.86, 0.86);
      const Wp = surfPt(sx, sy, c, 0.14, 0.86);
      ctx.fillStyle = 'rgba(18, 26, 38, 0.18)';
      ctx.beginPath();
      ctx.moveTo(N[0], N[1]);
      ctx.lineTo(E[0], E[1]);
      ctx.lineTo(Sp[0], Sp[1]);
      ctx.lineTo(Wp[0], Wp[1]);
      ctx.closePath();
      ctx.fill();
    } else if (tile.road || tile.rail) {
      ctx.strokeStyle = 'rgba(72, 62, 46, 0.16)';
      ctx.lineWidth = 1.4;
      const a0 = surfPt(sx, sy, c, 0.12, 0.25);
      const a1 = surfPt(sx, sy, c, 0.88, 0.25);
      const b0 = surfPt(sx, sy, c, 0.12, 0.75);
      const b1 = surfPt(sx, sy, c, 0.88, 0.75);
      ctx.beginPath();
      ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]);
      ctx.moveTo(b0[0], b0[1]); ctx.lineTo(b1[0], b1[1]);
      ctx.stroke();
      // Deterministic road/rail verge gravel flecks
      ctx.fillStyle = 'rgba(128, 118, 102, 0.44)';
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const u = 0.14 + ((mixHash(hash, 341 + k) % 72) / 100);
        const v = (k & 1) ? (0.16 + ((mixHash(hash, 351 + k) % 10) / 100)) : (0.74 + ((mixHash(hash, 361 + k) % 10) / 100));
        const pt = surfPt(sx, sy, c, u, v);
        dot(pt[0], pt[1], 0.95);
      }
      ctx.fill();
      ctx.fillStyle = 'rgba(162, 152, 134, 0.36)';
      ctx.beginPath();
      for (let k = 0; k < 2; k++) {
        const u = 0.22 + ((mixHash(hash, 371 + k) % 56) / 100);
        const v = k === 0 ? 0.21 : 0.79;
        const pt = surfPt(sx, sy, c, u, v);
        dot(pt[0], pt[1], 0.8);
      }
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}

/** Campaign sandy-brown dirt/path fills (index picked by tile hash). */
const CAMPAIGN_DIRT = ['rgba(201, 168, 106, 0.92)', 'rgba(189, 156, 95, 0.92)', 'rgba(212, 180, 124, 0.92)', 'rgba(195, 162, 100, 0.92)'];
/** Warm meadow wildflower flecks harmonised with painted buildings & tree art. */
const CAMPAIGN_FLOWERS = ['#f5ecc8', '#dfba54', '#d89f90', '#c8c4e0', '#efe3b0'];

/**
 * T28 coastal shelf profile for a water tile: depth tier (1 shallow shelf, 2 mid, 3 deep) and 0..1 shelf
 * strength (1 right off the beach, 0 offshore) plus which cardinal edges touch land. Pure/deterministic.
 */
export function coastalShelfProfile(map, x, y) {
  const W = map.width, H = map.height, t = map.tiles;
  const land = (nx, ny) => {
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
    const q = t[ny * W + nx];
    return !!q && q.terrain !== 'water' && !q.river && !q.canal;
  };
  const edges = [land(x, y - 1), land(x + 1, y), land(x, y + 1), land(x - 1, y)];
  const diag = land(x - 1, y - 1) || land(x + 1, y - 1) || land(x + 1, y + 1) || land(x - 1, y + 1);
  const tier = edges.some(Boolean) || diag ? 1 : landDistanceTier(map, x, y);
  const strength = tier === 1 ? (edges.some(Boolean) ? 1 : 0.8) : tier === 2 ? 0.45 : 0;
  return { tier, strength, edges };
}

/** T28 shore palette family from a map era hint: natural (sand/moss), stone (harbour trim), clean (AI era). */
export function shoreTone(map) {
  const e = String((map && (map.era || map.eraId || map.period)) || '').toLowerCase();
  if (/ai|singular|future|digital/.test(e)) return 'clean';
  if (/industr|modern|steam|electric|atomic|space|renaiss|harbo/.test(e)) return 'stone';
  return 'natural';
}

/** T28 low-frequency meadow relief: warm/cool tonal wash plus slope shading from corner heights. Pure. */
export function meadowRelief(x, y, c) {
  const n = (Math.sin(x * 0.7 + y * 0.35) + Math.cos(y * 0.62 - x * 0.28) + Math.sin((x + y) * 0.41)) / 3 * 0.25;
  const slope = c ? ((c[1] + c[2]) - (c[0] + c[3])) * 0.5 : 0; // SE-high = shaded, NW-high = lit
  const warm = n > 0;
  const a = Math.min(0.06, Math.abs(n) * 0.3);
  const shade = Math.max(-0.14, Math.min(0.14, slope * 0.05));
  return { warm, alpha: Number.isFinite(a) ? a : 0, shade: Number.isFinite(shade) ? shade : 0 };
}

/**
 * Campaign (history10k) painterly ground pass, baked into cached GroundCache chunks after the base
 * vector ground. Keeps zero tile-grid seams on meadows (no flat per-tile diamond washes), layers
 * subtle world-space gouache meadow variation, warm forest-floor humus & mossy leaf-litter beds
 * under interactive tree groves, tiny hand-inked grass blade clusters, sparse wildflowers/pebbles,
 * and curved Bezier shorelines with rounded headland/cove transitions along true water neighbours.
 * No-op outside the campaign (`campaignGroundEnabled()`), so standard maps stay untouched.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 * @param {number[]} c corner heights [hN,hE,hS,hW]
 * @param {any} tile
 * @param {number} hash tileHash(x, y)
 * @param {boolean} [classicWater] true when classic sprite water needs the campaign blue wash
 * @param {{width:number,height:number,tiles:any[]}|null} [map]
 */
function drawCampaignGround(ctx, x, y, sx, sy, c, tile, hash, classicWater = false, map = null) {
  if (!campaignGroundEnabled() || !tile) return;
  const kx = 1 + 0.8 / HALF_W, ky = 1 + 0.8 / HALF_H;
  const gN = [sx, sy - HALF_H * ky - S * c[0]], gE = [sx + HALF_W * kx, sy - S * c[1]];
  const gSp = [sx, sy + HALF_H * ky - S * c[2]], gWp = [sx - HALF_W * kx, sy - S * c[3]];
  const grownDiamond = () => {
    ctx.beginPath();
    ctx.moveTo(gN[0], gN[1]); ctx.lineTo(gE[0], gE[1]); ctx.lineTo(gSp[0], gSp[1]); ctx.lineTo(gWp[0], gWp[1]);
    ctx.closePath();
  };
  const hasEllipse = typeof ctx.ellipse === 'function';
  const hasQuad = typeof ctx.quadraticCurveTo === 'function';
  const hasArc = typeof ctx.arc === 'function';
  const hasMoveTo = typeof ctx.moveTo === 'function';
  const oval = (px, py, rx, ry, rot = 0) => {
    if (hasEllipse) {
      if (hasMoveTo) ctx.moveTo(px + Math.cos(rot) * rx, py + Math.sin(rot) * rx);
      ctx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
    } else if (hasArc) {
      const r = (rx + ry) * 0.5;
      if (hasMoveTo) ctx.moveTo(px + r, py);
      ctx.arc(px, py, r, 0, Math.PI * 2);
    }
  };
  const dot = (px, py, r) => {
    if (hasArc) {
      if (hasMoveTo) ctx.moveTo(px + r, py);
      ctx.arc(px, py, r, 0, Math.PI * 2);
    }
  };

  ctx.save();
  if (tile.terrain === 'water' || tile.river || tile.canal) {
    if (!classicWater) {
      // T28: vector water already campaign styled; add the coastal turquoise shelf, foam wisps and canal shoulders
      if (map) {
        const sp = coastalShelfProfile(map, x, y);
        const tone = shoreTone(map);
        const flow = !!(tile.river || tile.canal);
        const str = flow ? (sp.tier === 1 ? 0.5 : 0) : sp.strength;
        if (str > 0) {
          grownDiamond();
          ctx.fillStyle = tone === 'clean' ? 'rgba(120, 220, 236, ' + (0.2 * str).toFixed(3) + ')'
            : 'rgba(96, 214, 206, ' + (0.26 * str).toFixed(3) + ')';
          ctx.fill();
          const edgeDefs = [[[0, 0], [1, 0]], [[1, 0], [1, 1]], [[1, 1], [0, 1]], [[0, 1], [0, 0]]];
          const inward = [[0, 1], [-1, 0], [0, -1], [1, 0]];
          for (let ei = 0; ei < 4; ei++) {
            if (!sp.edges[ei]) continue;
            const [a, b] = edgeDefs[ei], [iu, iv] = inward[ei];
            const wob = (valueNoise((x + a[0]) * 0.6, (y + a[1]) * 0.6, 97) - 0.5) * 0.08;
            const pA = surfPt(sx, sy, c, a[0] + iu * 0.04, a[1] + iv * 0.04);
            const pB = surfPt(sx, sy, c, b[0] + iu * 0.04, b[1] + iv * 0.04);
            const pM = surfPt(sx, sy, c, (a[0] + b[0]) / 2 + iu * (0.16 + wob), (a[1] + b[1]) / 2 + iv * (0.16 + wob));
            const pS = surfPt(sx, sy, c, (a[0] + b[0]) / 2 + iu * (0.34 + wob), (a[1] + b[1]) / 2 + iv * (0.34 + wob));
            ctx.beginPath();
            ctx.moveTo(pA[0], pA[1]);
            ctx.quadraticCurveTo(pM[0], pM[1], pB[0], pB[1]);
            ctx.strokeStyle = flow ? 'rgba(92, 120, 58, 0.34)' : 'rgba(246, 252, 250, 0.5)';
            ctx.lineWidth = flow ? 2.2 : 1.1;
            ctx.stroke();
            if (!flow) {
              ctx.beginPath();
              ctx.moveTo(pS[0] - 3, pS[1]);
              ctx.quadraticCurveTo(pS[0], pS[1] - 1.2, pS[0] + 3, pS[1] + 0.2);
              ctx.strokeStyle = 'rgba(214, 246, 248, 0.34)';
              ctx.lineWidth = 0.8;
              ctx.stroke();
            }
          }
        }
      }
      ctx.restore(); return;
    }
    grownDiamond();
    ctx.fillStyle = 'rgba(51, 107, 142, 0.72)';
    ctx.fill();
    const u = 0.3 + ((mixHash(hash, 611) % 40) / 100);
    const v = 0.3 + ((mixHash(hash, 613) % 40) / 100);
    const pt = surfPt(sx, sy, c, u, v);
    ctx.strokeStyle = 'rgba(196, 232, 248, 0.52)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(pt[0] - 4, pt[1]);
    ctx.lineTo(pt[0] + 4, pt[1] - 1);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const unbuilt = !tile.building && !tile.road && !tile.rail && !tile.tram;

  if (tile.road || tile.tram) {
    grownDiamond();
    ctx.fillStyle = CAMPAIGN_DIRT[mixHash(hash, 617) % CAMPAIGN_DIRT.length];
    ctx.fill();
    // Subtle packed-earth pebble & grit grain on dirt paths
    ctx.fillStyle = 'rgba(116, 86, 48, 0.24)';
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const pt = surfPt(sx, sy, c, 0.18 + ((mixHash(hash, 619 + k) % 64) / 100), 0.18 + ((mixHash(hash, 623 + k) % 64) / 100));
      oval(pt[0], pt[1], 1.5, 0.85, 0.25);
    }
    ctx.fill();
  } else if (tile.terrain === 'grass' || tile.terrain === 'forest') {
    const isForest = tile.terrain === 'forest';
    // Neighbor checks (safe when map is passed) for organic forest-floor feathering & shoreline reeds
    let nearForest = false;
    let nearWater = false;
    if (map && unbuilt) {
      const W = map.width, H = map.height, tiles = map.tiles;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const nb = tiles[ny * W + nx];
          if (!nb) continue;
          if (!isForest && (nb.terrain === 'forest' || (nb.trees | 0) > 0)) nearForest = true;
          if (nb.terrain === 'water' || nb.river || nb.canal) nearWater = true;
        }
      }
    }

    // 1. Seamless world-space gouache washes (soft overlapping ovals only — zero diamond grid seams!)
    const meadowN = valueNoise(x * 0.11, y * 0.11, 41) - 0.5 + (valueNoise(x * 0.25, y * 0.25, 43) - 0.5) * 0.35;
    const lushN = valueNoise(x * 0.16 + 7.2, y * 0.16 + 13.4, 61);
    if (unbuilt) {
      const wAlpha = Math.min(0.12, Math.abs(meadowN) * 0.24).toFixed(3);
      if (Math.abs(meadowN) > 0.04) {
        ctx.fillStyle = meadowN > 0
          ? (isForest ? 'rgba(132, 138, 66, ' + wAlpha + ')' : 'rgba(168, 162, 82, ' + wAlpha + ')')
          : (isForest ? 'rgba(42, 66, 28, ' + wAlpha + ')' : 'rgba(54, 82, 34, ' + wAlpha + ')');
        ctx.beginPath();
        for (let k = 0; k < 2; k++) {
          const u = 0.22 + ((mixHash(hash, 631 + k * 7) % 56) / 100);
          const v = 0.22 + ((mixHash(hash, 637 + k * 7) % 56) / 100);
          const pt = surfPt(sx, sy, c, u, v);
          const rx = 11.5 + (mixHash(hash, 641 + k) % 6) * 1.4;
          oval(pt[0], pt[1], rx, rx * 0.48, ((mixHash(hash, 643 + k) % 7) - 3) * 0.10);
        }
        ctx.fill();
      }
    }

    // 2. Forest-floor humus, moss beds & feathered transition edge onto neighboring meadow tiles
    if (unbuilt && (isForest || nearForest)) {
      const humusN = valueNoise(x * 0.19, y * 0.19, 57);
      const hAlpha = isForest ? (0.16 + humusN * 0.12) : (0.08 + humusN * 0.07);
      ctx.fillStyle = 'rgba(84, 72, 40, ' + hAlpha.toFixed(3) + ')';
      ctx.beginPath();
      const cPt = surfPt(sx, sy, c, 0.34 + ((mixHash(hash, 647) % 32) / 100), 0.34 + ((mixHash(hash, 653) % 32) / 100));
      oval(cPt[0], cPt[1], isForest ? 16 + (mixHash(hash, 659) % 6) : 11 + (mixHash(hash, 659) % 4), isForest ? 8.2 : 5.4, 0.1);
      ctx.fill();

      // Mossy shade cushions uniting tree bases into one organic forest floor
      ctx.fillStyle = isForest ? 'rgba(54, 78, 30, 0.28)' : 'rgba(62, 88, 36, 0.18)';
      ctx.beginPath();
      const mCount = isForest ? 3 : 2;
      for (let k = 0; k < mCount; k++) {
        const pt = surfPt(sx, sy, c, 0.16 + ((mixHash(hash, 667 + k * 5) % 68) / 100), 0.16 + ((mixHash(hash, 673 + k * 5) % 68) / 100));
        oval(pt[0], pt[1], 5.2 + (k * 1.1), 2.5 + (k * 0.4), -0.18 + k * 0.12);
      }
      ctx.fill();

      // Warm fallen leaf-litter flecks
      ctx.fillStyle = 'rgba(128, 96, 52, 0.36)';
      ctx.beginPath();
      const lCount = isForest ? 4 : 2;
      for (let k = 0; k < lCount; k++) {
        const pt = surfPt(sx, sy, c, 0.16 + ((mixHash(hash, 677 + k * 3) % 68) / 100), 0.16 + ((mixHash(hash, 683 + k * 3) % 68) / 100));
        oval(pt[0], pt[1], 1.5, 0.78, (k - 1.5) * 0.45);
      }
      ctx.fill();

      // Undergrowth ferns along forest floor & forest-edge seam
      if ((mixHash(hash, 689) % 100) < (isForest ? 58 : 42)) {
        const fCount = isForest ? 2 : 1;
        for (let fi = 0; fi < fCount; fi++) {
          const fu = 0.20 + ((mixHash(hash, 695 + fi * 11) % 60) / 100);
          const fv = 0.20 + ((mixHash(hash, 703 + fi * 11) % 60) / 100);
          const fp = surfPt(sx, sy, c, fu, fv);
          const fs = 3.2 + (mixHash(hash, 707 + fi) % 3) * 0.65;
          ctx.fillStyle = 'rgba(34, 48, 20, 0.22)';
          ctx.beginPath();
          oval(fp[0] + 0.5, fp[1] + 0.8, fs * 1.1, fs * 0.45, 0);
          ctx.fill();
          ctx.strokeStyle = 'rgba(54, 82, 34, 0.76)';
          ctx.lineWidth = 1.25;
          ctx.lineCap = 'round';
          ctx.beginPath();
          for (let fr = -2; fr <= 2; fr++) {
            const ang = -Math.PI * 0.5 + fr * 0.46;
            const len = fs * (fr === 0 ? 1.15 : Math.abs(fr) === 1 ? 1.0 : 0.78);
            const ex = fp[0] + Math.cos(ang) * len * 1.2;
            const ey = fp[1] + Math.sin(ang) * len * 0.85;
            ctx.moveTo(fp[0], fp[1]);
            if (hasQuad) ctx.quadraticCurveTo(fp[0] + Math.cos(ang) * len * 0.5, fp[1] - len * 0.55, ex, ey);
            else ctx.lineTo(ex, ey);
          }
          ctx.stroke();
          // Subtle sunlit frond tips
          ctx.strokeStyle = 'rgba(122, 148, 68, 0.55)';
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(fp[0], fp[1] - 0.5);
          if (hasQuad) ctx.quadraticCurveTo(fp[0] - 0.5, fp[1] - fs * 0.65, fp[0] - 0.8, fp[1] - fs * 0.95);
          ctx.moveTo(fp[0] + 0.6, fp[1] - 0.4);
          if (hasQuad) ctx.quadraticCurveTo(fp[0] + 1.8, fp[1] - fs * 0.5, fp[0] + 2.6, fp[1] - fs * 0.68);
          ctx.stroke();
          ctx.lineCap = 'butt';
        }
      }
    }

    // 3. Rich clustered hand-inked grass tufts (noise-gated so lush meadows sway with texture)
    if (unbuilt) {
      const grassProb = isForest ? 52 : (nearForest || nearWater ? 88 : (lushN > 0.42 ? 82 : 56));
      if ((mixHash(hash, 691) % 100) < grassProb) {
        const clumps = isForest
          ? ((mixHash(hash, 697) % 2) + 1)
          : (nearForest || nearWater || lushN > 0.64 ? 3 + (mixHash(hash, 697) % 2) : (lushN > 0.42 ? 2 : 1));
        for (let ci = 0; ci < clumps; ci++) {
          const u = 0.14 + ((mixHash(hash, 701 + ci * 13) % 72) / 100);
          const v = 0.14 + ((mixHash(hash, 709 + ci * 13) % 72) / 100);
          const p = surfPt(sx, sy, c, u, v);
          const tall = nearWater || nearForest ? 1.25 : (lushN > 0.6 ? 1.12 : 0.92);
          const hBlade = (3.4 + (mixHash(hash, 719 + ci) % 3) * 0.85) * tall;
          // Soft contact shadow under tuft
          ctx.fillStyle = 'rgba(34, 48, 20, 0.22)';
          ctx.beginPath();
          oval(p[0] + 0.4, p[1] + 0.4, 2.7, 1.0, 0);
          ctx.fill();
          // Shadow / sepia-olive outer blades
          ctx.strokeStyle = isForest ? 'rgba(40, 58, 24, 0.68)' : 'rgba(50, 74, 28, 0.68)';
          ctx.lineWidth = 1.05;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p[0] - 1.5, p[1] + 0.2);
          if (hasQuad) ctx.quadraticCurveTo(p[0] - 2.3, p[1] - hBlade * 0.55, p[0] - 2.9, p[1] - hBlade * 0.86);
          else ctx.lineTo(p[0] - 2.9, p[1] - hBlade * 0.86);
          ctx.moveTo(p[0] + 1.3, p[1] + 0.15);
          if (hasQuad) ctx.quadraticCurveTo(p[0] + 2.1, p[1] - hBlade * 0.52, p[0] + 2.6, p[1] - hBlade * 0.78);
          else ctx.lineTo(p[0] + 2.6, p[1] - hBlade * 0.78);
          ctx.stroke();
          // Sunlit warm olive-sage center blades
          ctx.strokeStyle = isForest ? 'rgba(130, 154, 78, 0.68)' : 'rgba(164, 186, 98, 0.78)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(p[0] - 0.3, p[1] + 0.1);
          if (hasQuad) ctx.quadraticCurveTo(p[0] - 0.2, p[1] - hBlade * 0.62, p[0] + 0.3, p[1] - hBlade * 1.15);
          else ctx.lineTo(p[0] + 0.3, p[1] - hBlade * 1.15);
          if (hBlade > 4.2) {
            ctx.moveTo(p[0] + 0.7, p[1] + 0.1);
            if (hasQuad) ctx.quadraticCurveTo(p[0] + 1.1, p[1] - hBlade * 0.55, p[0] + 1.4, p[1] - hBlade * 0.95);
            else ctx.lineTo(p[0] + 1.4, p[1] - hBlade * 0.95);
          }
          ctx.stroke();
        }
        ctx.lineCap = 'butt';
      }
    }

    // 4. Environment scatter on open meadows: small shrubs, wildflower patches, pebbles & shore reeds
    if (!isForest && unbuilt) {
      // Sparse low meadow shrubs / wild bushes (clustered near forest borders & lush pockets)
      const shrubProb = nearForest ? 18 : (lushN > 0.66 ? 7 : 3);
      if ((mixHash(hash, 721) % 100) < shrubProb) {
        const su = 0.24 + ((mixHash(hash, 723) % 52) / 100);
        const sv = 0.24 + ((mixHash(hash, 725) % 52) / 100);
        const sp = surfPt(sx, sy, c, su, sv);
        const sr = 3.0 + (mixHash(hash, 729) % 3) * 0.75;
        ctx.fillStyle = 'rgba(30, 38, 18, 0.24)';
        ctx.beginPath();
        oval(sp[0] + 1.0, sp[1] + 0.8, sr * 1.25, sr * 0.52, -0.1);
        ctx.fill();
        ctx.fillStyle = '#3d5827';
        ctx.beginPath();
        oval(sp[0] + 0.4, sp[1] - sr * 0.28, sr * 0.92, sr * 0.64, 0.1);
        oval(sp[0] - sr * 0.52, sp[1] - sr * 0.16, sr * 0.72, sr * 0.52, -0.15);
        oval(sp[0] + sr * 0.56, sp[1] - sr * 0.14, sr * 0.68, sr * 0.48, 0.2);
        ctx.fill();
        ctx.fillStyle = '#5f7e38';
        ctx.beginPath();
        oval(sp[0] - sr * 0.22, sp[1] - sr * 0.48, sr * 0.56, sr * 0.40, -0.1);
        oval(sp[0] + sr * 0.28, sp[1] - sr * 0.42, sr * 0.46, sr * 0.34, 0.1);
        ctx.fill();
        // Occasional soft warm berry dots
        if ((mixHash(hash, 731) % 4) === 0) {
          ctx.fillStyle = '#b95a4b';
          ctx.beginPath();
          dot(sp[0] - sr * 0.3, sp[1] - sr * 0.36, 0.75);
          dot(sp[0] + sr * 0.25, sp[1] - sr * 0.28, 0.65);
          ctx.fill();
        }
      }

      // Clustered warm meadow wildflowers in sunny clearings
      const wfNoise = valueNoise(x * 0.20 + 3.1, y * 0.20 + 9.4, 83);
      if (wfNoise > 0.50 && (mixHash(hash, 727) % 3) === 0) {
        const u0 = 0.22 + ((mixHash(hash, 733) % 56) / 100);
        const v0 = 0.22 + ((mixHash(hash, 739) % 56) / 100);
        const base = surfPt(sx, sy, c, u0, v0);
        const col = CAMPAIGN_FLOWERS[mixHash(hash, 743) % CAMPAIGN_FLOWERS.length];
        ctx.fillStyle = 'rgba(52, 76, 30, 0.62)';
        ctx.beginPath();
        dot(base[0], base[1] + 0.7, 1.0);
        dot(base[0] + 3.1, base[1] - 0.2, 0.9);
        dot(base[0] - 2.4, base[1] + 1.0, 0.85);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        dot(base[0] - 0.2, base[1] - 0.25, 1.25);
        dot(base[0] + 3.0, base[1] - 1.05, 1.1);
        dot(base[0] - 2.4, base[1] + 0.15, 0.95);
        if ((mixHash(hash, 751) & 1) === 0) dot(base[0] + 1.3, base[1] + 1.1, 0.9);
        ctx.fill();
      }

      // Subtle meadow pebble & stone clusters
      if ((mixHash(hash, 757) % 7) === 0) {
        const pp = surfPt(sx, sy, c, 0.20 + ((mixHash(hash, 761) % 60) / 100), 0.20 + ((mixHash(hash, 769) % 60) / 100));
        ctx.fillStyle = 'rgba(46, 36, 22, 0.24)';
        ctx.beginPath();
        oval(pp[0] + 0.4, pp[1] + 0.55, 2.0, 0.95, 0.15);
        oval(pp[0] + 2.8, pp[1] + 1.1, 1.2, 0.6, -0.1);
        ctx.fill();
        ctx.fillStyle = 'rgba(148, 140, 120, 0.76)';
        ctx.beginPath();
        oval(pp[0], pp[1], 1.8, 0.95, 0.15);
        oval(pp[0] + 2.5, pp[1] + 0.65, 1.1, 0.6, -0.1);
        ctx.fill();
        ctx.fillStyle = 'rgba(188, 180, 158, 0.55)';
        ctx.beginPath();
        oval(pp[0] - 0.4, pp[1] - 0.25, 0.85, 0.42, 0.15);
        ctx.fill();
      }

      // Shoreline reeds / riverside sedge along water-adjacent grass tiles
      if (nearWater && (mixHash(hash, 773) % 100) < 55) {
        const rp = surfPt(sx, sy, c, 0.26 + ((mixHash(hash, 779) % 48) / 100), 0.26 + ((mixHash(hash, 787) % 48) / 100));
        ctx.strokeStyle = 'rgba(62, 84, 34, 0.74)';
        ctx.lineWidth = 1.05;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let ri = -1; ri <= 1; ri++) {
          const rh = 5.5 + ((ri + 2) % 2) * 2.0;
          ctx.moveTo(rp[0] + ri * 1.8, rp[1] + 0.5);
          if (hasQuad) ctx.quadraticCurveTo(rp[0] + ri * 2.6, rp[1] - rh * 0.55, rp[0] + ri * 3.1, rp[1] - rh);
          else ctx.lineTo(rp[0] + ri * 3.1, rp[1] - rh);
        }
        ctx.stroke();
        ctx.lineCap = 'butt';
      }
    }
  } else if (tile.terrain === 'rock') {
    grownDiamond();
    ctx.fillStyle = 'rgba(176, 150, 112, 0.18)';
    ctx.fill();
  } else if (tile.terrain === 'desert') {
    grownDiamond();
    ctx.fillStyle = 'rgba(206, 178, 122, 0.18)';
    ctx.fill();
  }

  // 5. Organic curved Bezier shorelines & rounded headland/cove transitions (ONLY on land bordering water!)
  if (map && tile.terrain !== 'water' && !tile.river && !tile.canal) {
    const W = map.width, H = map.height, t = map.tiles;
    const wet = (nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
      const q = t[ny * W + nx];
      return !!q && (q.terrain === 'water' || q.river || q.canal);
    };
    // Edges in clockwise order: 0=N-E (x,y-1), 1=E-S (x+1,y), 2=S-W (x,y+1), 3=W-N (x-1,y)
    const wEdge = [wet(x, y - 1), wet(x + 1, y), wet(x, y + 1), wet(x - 1, y)];
    // Diagonal neighbors across corners: 0=N (x-1,y-1), 1=E (x+1,y-1), 2=S (x+1,y+1), 3=W (x-1,y+1)
    const wDiag = [wet(x - 1, y - 1), wet(x + 1, y - 1), wet(x + 1, y + 1), wet(x - 1, y + 1)];
    const anyCard = wEdge[0] || wEdge[1] || wEdge[2] || wEdge[3];
    const anyDiag = wDiag[0] || wDiag[1] || wDiag[2] || wDiag[3];
    if (anyCard || anyDiag) {
      const isRock = tile.terrain === 'rock';
      const isDesert = tile.terrain === 'desert';
      const isSnow = tile.terrain === 'snow';
      const sandCol = isSnow ? 'rgba(222, 238, 248, 0.74)'
        : isRock ? 'rgba(134, 124, 104, 0.66)'
        : isDesert ? 'rgba(224, 200, 140, 0.64)'
        : 'rgba(208, 184, 128, 0.74)';
      const wetCol = isSnow ? 'rgba(166, 204, 228, 0.56)'
        : isRock ? 'rgba(72, 68, 62, 0.56)'
        : 'rgba(122, 94, 58, 0.56)';
      const inkRim = isSnow ? 'rgba(120, 160, 192, 0.36)' : 'rgba(54, 36, 20, 0.34)';

      // Edge definitions in tile (u, v) space matching surfPt
      const edgeDefs = [
        { e0: [0, 0], e1: [1, 0], inU: 0, inV: 1, rot: 0.46, wx: x + 0.5, wy: y },       // 0: N-E
        { e0: [1, 0], e1: [1, 1], inU: -1, inV: 0, rot: -0.46, wx: x + 1, wy: y + 0.5 }, // 1: E-S
        { e0: [1, 1], e1: [0, 1], inU: 0, inV: -1, rot: 0.46, wx: x + 0.5, wy: y + 1 },  // 2: S-W
        { e0: [0, 1], e1: [0, 0], inU: 1, inV: 0, rot: -0.46, wx: x, wy: y + 0.5 },      // 3: W-N
      ];

      // A. Curved Bezier sandy-earth & wet-earth bank bevels along each water-facing edge
      for (let ei = 0; ei < 4; ei++) {
        if (!wEdge[ei]) continue;
        const ed = edgeDefs[ei];
        const prevWet = wEdge[(ei + 3) % 4];
        const nextWet = wEdge[(ei + 1) % 4];
        const wave = (valueNoise(ed.wx * 0.45, ed.wy * 0.45, 71) - 0.5) * 0.09;
        const dA = prevWet ? 0.25 : 0.14;
        const dB = nextWet ? 0.25 : 0.14;
        const dM = 0.17 + wave;
        const wD = 0.065 + wave * 0.25;

        const pA = surfPt(sx, sy, c, ed.e0[0], ed.e0[1]);
        const pB = surfPt(sx, sy, c, ed.e1[0], ed.e1[1]);
        const iA = surfPt(sx, sy, c, ed.e0[0] + ed.inU * dA, ed.e0[1] + ed.inV * dA);
        const iB = surfPt(sx, sy, c, ed.e1[0] + ed.inU * dB, ed.e1[1] + ed.inV * dB);
        const mU = (ed.e0[0] + ed.e1[0]) * 0.5 + ed.inU * (dM * 1.18);
        const mV = (ed.e0[1] + ed.e1[1]) * 0.5 + ed.inV * (dM * 1.18);
        const iMid = surfPt(sx, sy, c, mU, mV);

        // Warm sandy-earth upper bank with organic curved inner edge
        ctx.fillStyle = sandCol;
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]);
        ctx.lineTo(pB[0], pB[1]);
        ctx.lineTo(iB[0], iB[1]);
        if (hasQuad) ctx.quadraticCurveTo(iMid[0], iMid[1], iA[0], iA[1]);
        else ctx.lineTo(iA[0], iA[1]);
        ctx.closePath();
        ctx.fill();

        // Wet-earth waterline bevel
        const wA = surfPt(sx, sy, c, ed.e0[0] + ed.inU * wD, ed.e0[1] + ed.inV * wD);
        const wB = surfPt(sx, sy, c, ed.e1[0] + ed.inU * wD, ed.e1[1] + ed.inV * wD);
        const wMid = surfPt(sx, sy, c, (ed.e0[0] + ed.e1[0]) * 0.5 + ed.inU * (wD * 1.25), (ed.e0[1] + ed.e1[1]) * 0.5 + ed.inV * (wD * 1.25));
        ctx.fillStyle = wetCol;
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]);
        ctx.lineTo(pB[0], pB[1]);
        ctx.lineTo(wB[0], wB[1]);
        if (hasQuad) ctx.quadraticCurveTo(wMid[0], wMid[1], wA[0], wA[1]);
        else ctx.lineTo(wA[0], wA[1]);
        ctx.closePath();
        ctx.fill();

        // Subtle hand-inked shoreline edge contour
        ctx.strokeStyle = inkRim;
        ctx.lineWidth = 0.95;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]);
        ctx.lineTo(pB[0], pB[1]);
        ctx.stroke();

        // Unbuilt coastal micro-props: wave-worn stones & curved hand-inked reeds/cattails
        if (unbuilt) {
          ctx.fillStyle = 'rgba(138, 128, 110, 0.70)';
          ctx.beginPath();
          for (let k = 0; k < 2; k++) {
            const f = 0.22 + k * 0.48 + ((mixHash(hash, 773 + ei * 5 + k) % 9) - 4) * 0.014;
            const su = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * f + ed.inU * 0.09;
            const sv = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * f + ed.inV * 0.09;
            const pt = surfPt(sx, sy, c, su, sv);
            const rx = 1.45 + (mixHash(hash, 787 + k) % 2) * 0.45;
            oval(pt[0], pt[1], rx, rx * 0.6, ed.rot);
          }
          ctx.fill();

          ctx.fillStyle = 'rgba(196, 188, 168, 0.56)';
          ctx.beginPath();
          const f2 = 0.42 + ((mixHash(hash, 797 + ei) % 11) - 5) * 0.015;
          const pt2 = surfPt(sx, sy, c, ed.e0[0] + (ed.e1[0] - ed.e0[0]) * f2 + ed.inU * 0.10, ed.e0[1] + (ed.e1[1] - ed.e0[1]) * f2 + ed.inV * 0.10);
          oval(pt2[0], pt2[1], 1.1, 0.7, ed.rot);
          ctx.fill();

          if (!isSnow && !isDesert && !isRock && (mixHash(hash, 809 + ei) % 2 === 0)) {
            const rf = 0.46 + ((mixHash(hash, 811 + ei) % 22) - 11) * 0.01;
            const ru = ed.e0[0] + (ed.e1[0] - ed.e0[0]) * rf + ed.inU * 0.08;
            const rv = ed.e0[1] + (ed.e1[1] - ed.e0[1]) * rf + ed.inV * 0.08;
            const rpt = surfPt(sx, sy, c, ru, rv);
            ctx.strokeStyle = 'rgba(64, 102, 40, 0.80)';
            ctx.lineWidth = 1.0;
            ctx.beginPath();
            const stalks = [[-1.6, -4.7, -0.4, -2.5], [0.4, -5.5, 0.9, -2.8], [2.0, -3.8, 1.4, -1.9]];
            for (let si = 0; si < stalks.length; si++) {
              const st = stalks[si];
              ctx.moveTo(rpt[0] + (si - 1) * 1.1, rpt[1] + (si % 2) * 0.35);
              if (hasQuad) ctx.quadraticCurveTo(rpt[0] + st[2], rpt[1] + st[3], rpt[0] + st[0], rpt[1] + st[1]);
              else ctx.lineTo(rpt[0] + st[0], rpt[1] + st[1]);
            }
            ctx.stroke();
            ctx.fillStyle = 'rgba(98, 60, 32, 0.84)';
            ctx.beginPath();
            oval(rpt[0] + 0.4, rpt[1] - 4.9, 0.75, 1.35, 0.15);
            oval(rpt[0] - 1.5, rpt[1] - 4.2, 0.65, 1.15, -0.2);
            ctx.fill();
          }
        }
      }

      // B. Corner rounding: convex headlands (two adjacent edges wet) & concave coves (diagonal water only)
      const cornerDefs = [
        { uv: [0, 0], eA: [0, 1], eB: [1, 0], prev: 3, next: 0 }, // 0: N
        { uv: [1, 0], eA: [0, 0], eB: [1, 1], prev: 0, next: 1 }, // 1: E
        { uv: [1, 1], eA: [1, 0], eB: [0, 1], prev: 1, next: 2 }, // 2: S
        { uv: [0, 1], eA: [1, 1], eB: [0, 0], prev: 2, next: 3 }, // 3: W
      ];
      for (let ci = 0; ci < 4; ci++) {
        const cd = cornerDefs[ci];
        const pWet = wEdge[cd.prev], nWet = wEdge[cd.next];
        const cu = cd.uv[0], cv = cd.uv[1];
        const lerpUV = (target, f) => surfPt(sx, sy, c, cu + (target[0] - cu) * f, cv + (target[1] - cv) * f);
        if (pWet && nWet) {
          // Convex headland corner: broad curved sandy shoulder + softened flat tip into shallow water
          const ptC = surfPt(sx, sy, c, cu, cv);
          const ptA = lerpUV(cd.eA, 0.34);
          const ptB = lerpUV(cd.eB, 0.34);
          const ctrlIn = surfPt(sx, sy, c, cu + (0.5 - cu) * 0.42, cv + (0.5 - cv) * 0.42);
          ctx.fillStyle = sandCol;
          ctx.beginPath();
          ctx.moveTo(ptC[0], ptC[1]);
          ctx.lineTo(ptA[0], ptA[1]);
          if (hasQuad) ctx.quadraticCurveTo(ctrlIn[0], ctrlIn[1], ptB[0], ptB[1]);
          else ctx.lineTo(ptB[0], ptB[1]);
          ctx.closePath();
          ctx.fill();

          // Softly round the sharp flat 90-degree tip into adjacent shallow water
          if (c[ci] === 0) {
            const tA = lerpUV(cd.eA, 0.14);
            const tB = lerpUV(cd.eB, 0.14);
            const tIn = surfPt(sx, sy, c, cu + (0.5 - cu) * 0.14, cv + (0.5 - cv) * 0.14);
            ctx.fillStyle = 'rgba(124, 178, 186, 0.65)';
            ctx.beginPath();
            ctx.moveTo(ptC[0], ptC[1]);
            ctx.lineTo(tA[0], tA[1]);
            if (hasQuad) ctx.quadraticCurveTo(tIn[0], tIn[1], tB[0], tB[1]);
            else ctx.lineTo(tB[0], tB[1]);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = wetCol;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(tA[0], tA[1]);
            if (hasQuad) ctx.quadraticCurveTo(tIn[0], tIn[1], tB[0], tB[1]);
            else ctx.lineTo(tB[0], tB[1]);
            ctx.stroke();
          }
        } else if (!pWet && !nWet && wDiag[ci]) {
          // Concave cove corner: curved sandy-earth shoulder wrapping smoothly around the diagonal water corner
          const ptC = surfPt(sx, sy, c, cu, cv);
          const ptA = lerpUV(cd.eA, 0.28);
          const ptB = lerpUV(cd.eB, 0.28);
          const ctrl = surfPt(sx, sy, c, cu + (0.5 - cu) * 0.26, cv + (0.5 - cv) * 0.26);
          ctx.fillStyle = sandCol;
          ctx.beginPath();
          ctx.moveTo(ptC[0], ptC[1]);
          ctx.lineTo(ptA[0], ptA[1]);
          if (hasQuad) ctx.quadraticCurveTo(ctrl[0], ctrl[1], ptB[0], ptB[1]);
          else ctx.lineTo(ptB[0], ptB[1]);
          ctx.closePath();
          ctx.fill();

          const wA = lerpUV(cd.eA, 0.12);
          const wB = lerpUV(cd.eB, 0.12);
          const wCtrl = surfPt(sx, sy, c, cu + (0.5 - cu) * 0.12, cv + (0.5 - cv) * 0.12);
          ctx.fillStyle = wetCol;
          ctx.beginPath();
          ctx.moveTo(ptC[0], ptC[1]);
          ctx.lineTo(wA[0], wA[1]);
          if (hasQuad) ctx.quadraticCurveTo(wCtrl[0], wCtrl[1], wB[0], wB[1]);
          else ctx.lineTo(wB[0], wB[1]);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.lineCap = 'butt';
    }
  }
  ctx.restore();
}

/** Tan wash over a cliff face sprite (campaign only); `side` matches drawCliffWalls/drawCliffFaceDetail. */
function drawCampaignCliffTint(ctx, sx, sy, h, d, side) {
  const drop = d * S;
  const topY = sy - S * h;
  const x0 = side === 'sw' ? sx - HALF_W : sx;
  const y0 = side === 'sw' ? topY : topY + HALF_H;
  const x1 = side === 'sw' ? sx : sx + HALF_W;
  const y1 = side === 'sw' ? topY + HALF_H : topY;
  ctx.save();
  ctx.fillStyle = 'rgba(192, 161, 114, 0.45)';
  ctx.beginPath();
  ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 + drop); ctx.lineTo(x0, y0 + drop);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draw the ground of one tile.
 * @param {CanvasRenderingContext2D} ctx world-space context
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} x
 * @param {number} y
 * @param {number} sx screen x of tile centre (flat, height 0)
 * @param {number} sy screen y of tile centre (flat, height 0)
 * @param {number} frame animation frame counter
 * @param {number[]} c corner heights [hN,hE,hS,hW] (levels) from Heights.tileCorners
 * @param {{cornerH:(x:number,y:number)=>number}|null} [heights] vertex heights (vector ground normals)
 */
export function drawGround(ctx, map, x, y, sx, sy, frame, c, heights = null, winterBlend = getWinterBlend()) {
  const W = map.width, H = map.height;
  const tile = map.tiles[y * W + x];
  const hash = tileHash(x, y);
  const k = KIND_INDEX[tile.terrain] ?? 0;
  // canal and lock water (tile.canal) follows the terrain heights too (a lock tile is a slope): procedural water
  const flowing = !!(tile.river || tile.canal);
  const lakeH = k === 5 && !flowing && typeof tile.waterH === 'number' && tile.waterH > 0 ? tile.waterH : 0;
  const wc = lakeH ? [lakeH, lakeH, lakeH, lakeH] : c;
  // vector ground style (svg/groundArt.js): one continuous meadow/water field with corner-interpolated
  // lighting; takes over the whole ground (packs, arctic/tropic/toyland decorations) while active
  if (groundArtReady()) {
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, wc, tile);
    // arctic games keep white snow; temperate games render snow patches as meadow/rock (see groundArt.js)
    if (drawVectorGround(ctx, map, x, y, sx, sy, wc, heights, arcticState.on, winterBlend)) {
      drawTerrainRichness(ctx, map, x, y, sx, sy, wc, c, tile, hash, campaignGroundEnabled() ? 0 : winterBlend);
      drawCampaignGround(ctx, x, y, sx, sy, wc, tile, hash, false, map);
      if (tile.canal) drawCanal(ctx, map, x, y, sx, sy, c, tile.lock ?? null);
      if (!flowing) drawCliffWalls(ctx, map, x, y, sx, sy, tile);
      return;
    }
  }
  // EXTRA pack (canal dikes/locks, river slopes; pack/extra.js): drawn in place of the procedural water when present
  // locks: rear wall at tile origin, front wall at the OTTD DrawTileSeq offset (pack/extra.js); tram overlay stays procedural (anchor unverified)
  if (tile.canal && extraActive() && drawCanalPack(ctx, map, x, y, sx, sy, c, tile.lock ?? null)) return;
  if (tile.river && !tile.canal && extraActive() && c.some((h) => h !== c[0]) && drawRiverPack(ctx, map, x, y, sx, sy, c)) return;
  // river tiles (tile.river) sit on slopes: the flat water sprite 4061 would leave a wedge, so they are drawn procedurally
  // sub-arctic (opt-in, pack/arctic.js): tiles at or above the snow line get OpenGFX snowy ground (OpenTTD DrawClearLandTile)
  if (arcticActive() && k !== 5 && !flowing && drawArcticSnow(ctx, sx, sy, c)) {
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, c, tile);
    return;
  }
  // sub-tropical (opt-in, pack/tropic.js): OpenTTD desert ground in the desert zone (and on desert terrain); trees (cacti) in the desert zone stand on sand too
  if (tropicActive(packState.enabled) && (k === 2 || ((k === 0 || k === 1) && tropicZoneAt(map, x, y) === 1)) && !flowing && drawTropicDesert(ctx, sx, sy, c, hash)) {
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, c, tile);
    return;
  }
  // toyland (opt-in, pack/toyland.js): OpenGFX toyland ground for land and desert kinds (not water, not river/canal)
  if (toylandActive(packState.enabled) && k !== 5 && !flowing && drawToylandGround(ctx, sx, sy, c, hash, tile.terrain)) {
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, c, tile);
    return;
  }
  // sub-arctic rocky ground (render-only, a few percent of clear grass away from towns and roads; arctic games only)
  if (arcticActive() && k === 0 && !flowing && rockTile(map, x, y, hash) && drawArcticRock(ctx, sx, sy, c)) {
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, c, tile);
    return;
  }
  if (packActive() && k === 5 && !flowing) { // water: OpenGFX flat water tile 4061 (water_land.h SPR_FLAT_WATER_TILE)
    if (drawOgfxGround(ctx, 'water', hash, sx, sy, wc)) {
      if (lakeH) {
        drawShore(ctx, map, x, y, sx, sy, wc);
        if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, wc, tile);
      }
      return;
    }
  } else if (packActive() && k === 5 && tile.river && !tile.canal && !flat(c) && drawRiverSlopeFallback(ctx, sx, sy, c)) {
    // WB: sloped river tile with no rapids sprite: flat diamond in the averaged 4061 colour, so it matches the OGFX water
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, c, tile);
    return;
  } else if (packActive() && k === 5 && tile.river && !tile.canal && flat(c) && riverFlatUnderlay(ctx, sx, sy, c) && drawOgfxGround(ctx, 'water', hash, sx, sy, c)) {
    // flat river (WB): OpenGFX flat water 4061 under the bank pieces, which are drawn on top so the sprite edge is covered
    if (!(RIVER_BANKS && extraActive() && riverHasLand(map, x, y) && drawRiverBanks(ctx, map, x, y, sx, sy, c))) drawShore(ctx, map, x, y, sx, sy, c);
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, c, tile);
    return;
  } else if (packActive() && !flowing) { // OpenGFX slope sprite (OpenTTD clear_land.h + landscape.cpp)
    if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, c, tile);
    // Flat land next to water is plain land in OpenTTD; the OpenGFX shore sprites (4062..) are for
    // sloped coast tiles only, which our flat-water vertex model does not produce (pack/water.js unused).
    if (drawOgfxGround(ctx, tile.terrain, hash, sx, sy, c)) { drawCliffWalls(ctx, map, x, y, sx, sy, tile); return; }
  }
  if (y === H - 1 || x === W - 1) drawSkirt(ctx, x, y, W, H, sx, sy, wc, tile);
  if (k === 5) {
    const f = ((frame >> 3) + (hash & 7)) % WATER_FRAMES;
    const i = f * TERRAIN_VARIANTS + (hash % TERRAIN_VARIANTS);
    const water = waters[i] || (waters[i] = waterTop(f, hash % TERRAIN_VARIANTS));
    if (tile.river && !tile.canal && RIVER_BANKS && extraActive() && flat(c)) {
      // flat river: the water diamond is clipped only along its LAND edges (inset RIVER_INSET px), so the bank
      // pieces own the outer edge and no water sliver shows; water-water edges stay full (no seam)
      if (riverHasLand(map, x, y)) {
        ctx.save();
        ctx.beginPath();
        riverClipPath(ctx, map, x, y, sx, sy - S * c[0]);
        ctx.clip();
        drawSloped(ctx, water, sx, sy, c);
        ctx.restore();
      } else drawSloped(ctx, water, sx, sy, c); // all-water neighbours: no clip, so no anti-aliased seam
      if (!drawRiverBanks(ctx, map, x, y, sx, sy, c)) drawShore(ctx, map, x, y, sx, sy, c);
    } else {
      drawSloped(ctx, water, sx, sy, wc);
      drawTerrainRichness(ctx, map, x, y, sx, sy, wc, c, tile, hash, campaignGroundEnabled() ? 0 : winterBlend);
      drawShore(ctx, map, x, y, sx, sy, wc);
    }
    drawCampaignGround(ctx, x, y, sx, sy, wc, tile, hash, true, map);
    if (tile.canal) drawCanal(ctx, map, x, y, sx, sy, c, tile.lock);
  } else {
    drawSloped(ctx, top(k, hash % TERRAIN_VARIANTS), sx, sy, c);
    const wb = campaignGroundEnabled() || arcticState.on ? 0 : normalizeWinterBlend(winterBlend);
    if (wb > 0 && (tile.terrain === 'grass' || tile.terrain === 'forest' || tile.terrain === 'rock')) {
      ctx.save();
      ctx.fillStyle = `rgba(219, 231, 240, ${+(wb * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(sx, sy - HALF_H - S * c[0]);
      ctx.lineTo(sx + HALF_W, sy - S * c[1]);
      ctx.lineTo(sx, sy + HALF_H - S * c[2]);
      ctx.lineTo(sx - HALF_W, sy - S * c[3]);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    drawTerrainRichness(ctx, map, x, y, sx, sy, wc, c, tile, hash, campaignGroundEnabled() ? 0 : winterBlend);
    drawCampaignGround(ctx, x, y, sx, sy, c, tile, hash, false, map);
    if (!flowing) drawCliffWalls(ctx, map, x, y, sx, sy, tile);
  }
}

/** Steps of at least this many levels get a vertical cliff face (cliffs mapgen option; default maps never reach it). */
const CLIFF_WALL_STEP = 2;
/**
 * Vertical cliff faces under a raised tile's south-west / south-east edge when the neighbour is CLIFF_WALL_STEP or more
 * levels lower (cliffs mapgen option; cliffFace sprite, sprites/terrain.js). Normal maps have no such step, so this
 * costs two comparisons per tile per chunk build. Drawn in the tile's own painter slot, so the lower neighbour's top
 * covers the foot of the wall. Walls on water and river/canal tiles are skipped.
 */
export function drawCliffFaceDetail(ctx, x, y, sx, sy, h, d, side, coastal) {
  const drop = d * S;
  const topY = sy - S * h;
  const x0 = side === 'sw' ? sx - HALF_W : sx;
  const y0 = side === 'sw' ? topY : topY + HALF_H;
  const x1 = side === 'sw' ? sx : sx + HALF_W;
  const y1 = side === 'sw' ? topY + HALF_H : topY;
  const seed = tileHash(x, y) ^ (side === 'se' ? 0x9e3779b9 : 0x517cc1b7);
  const pt = (u, v) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + drop * v];

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1, y1 + drop);
  ctx.lineTo(x0, y0 + drop);
  ctx.closePath();
  ctx.clip();

  // Overhanging turf-lip shadow along top crest
  ctx.strokeStyle = 'rgba(20, 18, 16, 0.28)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 1.0);
  ctx.lineTo(x1, y1 + 1.0);
  ctx.stroke();

  // Vertical rock fissures / cleavage
  const nFissures = 3 + (mixHash(seed, 11) % 3);
  ctx.strokeStyle = 'rgba(28, 24, 22, 0.42)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  for (let i = 0; i < nFissures; i++) {
    const u = 0.14 + (i + 0.35 + ((mixHash(seed, 21 + i) % 30) / 100)) * (0.72 / nFissures);
    const v0 = 0.10 + (mixHash(seed, 31 + i) % 15) * 0.01;
    const v1 = 0.64 + (mixHash(seed, 41 + i) % 28) * 0.01;
    const jx = ((mixHash(seed, 51 + i) % 5) - 2) * 0.7;
    const a = pt(u, v0);
    const m = pt(u, (v0 + v1) * 0.5);
    const b = pt(u, v1);
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(m[0] + jx, m[1]);
    ctx.lineTo(b[0] + jx * 0.4, b[1]);
  }
  ctx.stroke();

  // Subtle sunlit mineral edge on SW face fissures
  if (side === 'sw') {
    ctx.strokeStyle = 'rgba(210, 200, 184, 0.16)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < nFissures; i++) {
      const u = 0.14 + (i + 0.35 + ((mixHash(seed, 21 + i) % 30) / 100)) * (0.72 / nFissures);
      const v0 = 0.12 + (mixHash(seed, 31 + i) % 15) * 0.01;
      const v1 = 0.58 + (mixHash(seed, 41 + i) % 24) * 0.01;
      const a = pt(u, v0), b = pt(u, v1);
      ctx.moveTo(a[0] + 1.0, a[1]);
      ctx.lineTo(b[0] + 1.0, b[1]);
    }
    ctx.stroke();
  }

  // Stratified stone speckles
  for (let i = 0; i < 6; i++) {
    const u = 0.10 + (mixHash(seed, 61 + i) % 80) * 0.01;
    const v = 0.24 + (i % 3) * 0.22 + (mixHash(seed, 71 + i) % 10) * 0.01;
    const q = pt(u, v);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(172, 162, 146, 0.32)' : 'rgba(62, 56, 50, 0.34)';
    ctx.fillRect(q[0] - 1.2, q[1] - 0.5, 2.4, 1.0);
  }

  // Scree / talus pebbles at the foot
  for (let i = 0; i < 5; i++) {
    const u = 0.10 + (mixHash(seed, 81 + i) % 80) * 0.01;
    const v = 0.84 + (mixHash(seed, 91 + i) % 12) * 0.01;
    const q = pt(u, v);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(104, 96, 86, 0.55)' : 'rgba(156, 146, 132, 0.45)';
    ctx.fillRect(q[0] - 1.1, q[1] - 0.7, 2.2, 1.4);
  }

  // Coastal wet-rock moss & tide-line
  if (coastal) {
    const t0 = pt(0, 0.74), t1 = pt(1, 0.74);
    ctx.fillStyle = 'rgba(22, 34, 30, 0.34)';
    ctx.beginPath();
    ctx.moveTo(t0[0], t0[1]);
    ctx.lineTo(t1[0], t1[1]);
    ctx.lineTo(x1, y1 + drop);
    ctx.lineTo(x0, y0 + drop);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < 4; i++) {
      const q = pt(0.14 + (mixHash(seed, 101 + i) % 72) * 0.01, 0.76 + (mixHash(seed, 111 + i) % 14) * 0.01);
      ctx.fillStyle = 'rgba(54, 94, 58, 0.48)';
      ctx.fillRect(q[0] - 1.5, q[1] - 0.8, 3.0, 1.6);
    }

    const tl0 = pt(0, 0.82), tl1 = pt(1, 0.82);
    ctx.strokeStyle = 'rgba(214, 228, 232, 0.26)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(tl0[0], tl0[1]);
    ctx.lineTo(tl1[0], tl1[1]);
    ctx.stroke();
  }

  ctx.restore();

  // Subtle SE embankment cast-shadow strip below cliff feet + sparse coastal boulders/driftwood
  const hasClose = typeof ctx.closePath === 'function';
  const hasEllipse = typeof ctx.ellipse === 'function';
  const hasArc = typeof ctx.arc === 'function';
  const hasMove = typeof ctx.moveTo === 'function';
  const shScale = Math.min(2.0, 0.75 + d * 0.35);
  const shX = 4.2 * shScale;
  const shY = 2.8 * shScale;
  ctx.save();
  ctx.fillStyle = 'rgba(16, 26, 38, 0.22)';
  ctx.beginPath();
  ctx.moveTo(x0, y0 + drop);
  ctx.lineTo(x1, y1 + drop);
  ctx.lineTo(x1 + shX, y1 + drop + shY);
  ctx.lineTo(x0 + shX, y0 + drop + shY);
  if (hasClose) ctx.closePath();
  ctx.fill();

  if (coastal && (mixHash(seed, 137) % 100) < 38) {
    const isDriftwood = (mixHash(seed, 149) % 3) === 0;
    const baseU = 0.24 + (mixHash(seed, 157) % 52) * 0.01;
    const fx = x0 + (x1 - x0) * baseU;
    const fy = y0 + (y1 - y0) * baseU + drop + 1.2;
    if (isDriftwood) {
      // Weathered driftwood log at coastal foot
      ctx.strokeStyle = '#5e4e3a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(fx - 4.2, fy + 0.8);
      ctx.lineTo(fx + 4.4, fy - 1.1);
      ctx.stroke();
      ctx.strokeStyle = '#8a765c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(fx - 3.8, fy + 0.4);
      ctx.lineTo(fx + 4.0, fy - 1.4);
      ctx.stroke();
    } else {
      // Sparse faceted waterline boulder cluster
      const bCount = 2 + (mixHash(seed, 163) % 2);
      for (let i = 0; i < bCount; i++) {
        const bx = fx + (i - 0.5) * 3.6 + ((mixHash(seed, 173 + i) % 5) - 2) * 0.5;
        const by = fy + (i % 2) * 1.1;
        const r = 1.6 + (mixHash(seed, 181 + i) % 3) * 0.45;
        ctx.fillStyle = 'rgba(22, 30, 34, 0.34)';
        ctx.beginPath();
        if (hasEllipse) {
          if (hasMove) ctx.moveTo(bx + r * 1.15, by + 0.7);
          ctx.ellipse(bx, by + 0.7, r * 1.15, r * 0.55, 0, 0, Math.PI * 2);
        } else if (hasArc) {
          ctx.arc(bx, by + 0.7, r * 0.8, 0, Math.PI * 2);
        }
        ctx.fill();

        ctx.fillStyle = i % 2 === 0 ? '#6d6a62' : '#8f8b80';
        ctx.beginPath();
        ctx.moveTo(bx - r, by);
        ctx.lineTo(bx - r * 0.4, by - r * 0.9);
        ctx.lineTo(bx + r * 0.5, by - r * 0.75);
        ctx.lineTo(bx + r, by + r * 0.15);
        ctx.lineTo(bx + r * 0.3, by + r * 0.45);
        ctx.lineTo(bx - r * 0.5, by + r * 0.4);
        if (hasClose) ctx.closePath();
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function drawCliffWalls(ctx, map, x, y, sx, sy, tile) {
  const W = map.width, H = map.height, t = map.tiles;
  const h = tile.height;
  if (h < 1 || tile.terrain === 'water') return;
  const isOpenWater = (u) => Boolean(u && u.terrain === 'water' && !u.river && !u.canal);
  const nbrH = (u) => (isOpenWater(u) && typeof u.waterH === 'number' && u.waterH > 0 ? u.waterH : u.height);
  if (y + 1 < H) {
    const uSw = t[(y + 1) * W + x];
    const d = h - nbrH(uSw);
    const coastal = isOpenWater(uSw);
    if (d >= CLIFF_WALL_STEP || (d === 1 && coastal)) {
      blit(ctx, cliffFace(tile.terrain, 'sw', d, coastal), sx, sy - S * h);
      if (campaignGroundEnabled()) drawCampaignCliffTint(ctx, sx, sy, h, d, 'sw');
      drawCliffFaceDetail(ctx, x, y, sx, sy, h, d, 'sw', coastal);
    }
  }
  if (x + 1 < W) {
    const uSe = t[y * W + x + 1];
    const d = h - nbrH(uSe);
    const coastal = isOpenWater(uSe);
    if (d >= CLIFF_WALL_STEP || (d === 1 && coastal)) {
      blit(ctx, cliffFace(tile.terrain, 'se', d, coastal), sx, sy - S * h);
      if (campaignGroundEnabled()) drawCampaignCliffTint(ctx, sx, sy, h, d, 'se');
      drawCliffFaceDetail(ctx, x, y, sx, sy, h, d, 'se', coastal);
    }
  }
}

/** Flat river tile: mean-colour diamond under 4061 so its transparent jagged edge shows water, not the dark canvas (WB3). */
function riverFlatUnderlay(ctx, sx, sy, c) {
  const pack = packState.pack;
  if (!pack || !pack.sprites[4061]) return false;
  const col = waterMeanColour(pack.sprites[4061], pack);
  ctx.beginPath();
  ctx.moveTo(sx, sy - HALF_H - S * c[0]); ctx.lineTo(sx + HALF_W, sy - S * c[1]);
  ctx.lineTo(sx, sy + HALF_H - S * c[2]); ctx.lineTo(sx - HALF_W, sy - S * c[3]); ctx.closePath();
  ctx.fillStyle = col; ctx.fill();
  return true;
}
/** Sprite made from the OpenGFX flat water 4061 pixels (WB3), built once: a tile-sized diamond at the anchor. */
let waterSpr = null;
/**
 * Sloped river tile without a rapids sprite: the 4061 texture drawn through drawSloped (same plane clip as the
 * procedural water), so it matches the flat 4061 tiles beside it.
 * @returns {boolean} false when the pack's water sprite is missing (caller keeps the procedural water)
 */
function drawRiverSlopeFallback(ctx, sx, sy, c) {
  const pack = packState.pack;
  const sp = pack && pack.sprites[4061];
  if (!sp) return false;
  if (!waterSpr) {
    const [ai, x0, y0, w0, h0] = sp;
    waterSpr = makeSprite(TILE_W, TILE_H, HALF_W, HALF_H, (g) => {
      g.imageSmoothingEnabled = false;
      g.drawImage(pack.atlases[ai], x0, y0, w0, h0, -HALF_W, -HALF_H, TILE_W, h0);
    });
  }
  // underlay: the same planes filled with the 4061 mean colour, so anti-aliased clip seams show water, not canvas
  const N = [sx, sy - HALF_H - S * c[0]], E = [sx + HALF_W, sy - S * c[1]];
  const Sp = [sx, sy + HALF_H - S * c[2]], Wp = [sx - HALF_W, sy - S * c[3]];
  ctx.beginPath(); ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); ctx.lineTo(Sp[0], Sp[1]); ctx.lineTo(Wp[0], Wp[1]); ctx.closePath();
  ctx.fillStyle = waterMeanColour(sp, pack);
  ctx.fill();
  drawSloped(ctx, waterSpr, sx, sy, c);
  return true;
}
let waterMean = null;
/** Mean RGB of 4061 as a css colour, computed once (WB3 underlay). */
function waterMeanColour(sp, pack) {
  if (waterMean) return waterMean;
  const [ai, x0, y0, w0, h0] = sp;
  const cv = document.createElement('canvas'); cv.width = w0; cv.height = h0;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(pack.atlases[ai], x0, y0, w0, h0, 0, 0, w0, h0);
  const d = cx.getImageData(0, 0, w0, h0).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 127) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  waterMean = n ? `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})` : '#284c78';
  return waterMean;
}

/**
 * Rocky ground placement (render-only, no state): ~4% of plain grass tiles whose 3x3 neighbourhood has no building,
 * road, rail or tram, so towns and networks stay clean.
 */
function rockTile(map, x, y, hash) {
  if (((hash >>> 12) % 100) >= 4) return false;
  const W = map.width, H = map.height, t = map.tiles;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const n = t[ny * W + nx];
    if (n.building || n.road || n.rail || n.tram || n.bridgeDeck) return false;
  }
  return true;
}

/** Point on the tile surface at fractions (u along +x, v along +y); corners N,E,S,W in heights c. */
function surfPt(sx, sy, c, u, v) {
  const N = [sx, sy - HALF_H - S * c[0]], E = [sx + HALF_W, sy - S * c[1]];
  const Sp = [sx, sy + HALF_H - S * c[2]], Wp = [sx - HALF_W, sy - S * c[3]];
  return [
    (1 - u) * (1 - v) * N[0] + u * (1 - v) * E[0] + u * v * Sp[0] + (1 - u) * v * Wp[0],
    (1 - u) * (1 - v) * N[1] + u * (1 - v) * E[1] + u * v * Sp[1] + (1 - u) * v * Wp[1],
  ];
}

/**
 * Canal banks (stone edge where the canal meets land) and, on a lock tile (tile.lock), the two gates across the
 * channel at the lower and upper ends. Procedural in both render modes (the OpenGFX atlas has no canal set).
 */
function drawCanal(ctx, map, x, y, sx, sy, c, lock) {
  const W = map.width, H = map.height, t = map.tiles;
  const land = (nx, ny) => nx >= 0 && ny >= 0 && nx < W && ny < H && !t[ny * W + nx].canal && t[ny * W + nx].terrain !== 'water';
  ctx.strokeStyle = '#6b5a45';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  const edge = (u0, v0, u1, v1) => { const a = surfPt(sx, sy, c, u0, v0), b = surfPt(sx, sy, c, u1, v1); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); };
  if (land(x, y - 1)) edge(0, 0, 1, 0);
  if (land(x + 1, y)) edge(1, 0, 1, 1);
  if (land(x, y + 1)) edge(0, 1, 1, 1);
  if (land(x - 1, y)) edge(0, 0, 0, 1);
  ctx.stroke();
  if (!lock) return;
  // gates: across the channel (perpendicular to the lock direction), near both ends of the tile
  const alongX = lock.dir === 2 || lock.dir === 8;
  ctx.strokeStyle = '#3a2e22';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const a of [0.12, 0.88]) {
    const p = alongX ? [[a, 0], [a, 1]] : [[0, a], [1, a]];
    const q0 = surfPt(sx, sy, c, p[0][0], p[0][1]), q1 = surfPt(sx, sy, c, p[1][0], p[1][1]);
    ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]);
  }
  ctx.stroke();
}

/**
 * Dark earth wall under the south (y = H-1) and east (x = W-1) edges, from the edge corners down
 * to level -1, so the map edge reads as a solid block. Interior tiles get no skirt.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} W
 * @param {number} H
 * @param {number} sx
 * @param {number} sy flat tile centre
 * @param {number[]} c corner heights
 */
const SKIRT_SE = '#2f2722';

function skirtTopLipColor(terrain) {
  if (terrain === 'grass' || terrain === 'forest') return '#4d7c36';
  if (terrain === 'snow') return '#cbd5e1';
  if (terrain === 'desert') return '#b59a5b';
  return '#6b665e';
}

function drawSkirtFace(ctx, x0, y0, x1, y1, yb0, yb1, tile = null, faceSide = 'sw') {
  const isSe = faceSide === 'se';
  const lerpY = (ya, yb, f) => ya + (yb - ya) * f;
  const lerpX = (xa, xb, f) => xa + (xb - xa) * f;
  const isWater = tile && tile.terrain === 'water';

  if (isWater) {
    // Translucent deep-water cutaway (#1d4e89 -> #0f294a), shaded darker/cooler on SE face
    const topY = Math.min(y0, y1);
    const botY = Math.max(yb0, yb1);
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(0, topY, 0, botY);
      grad.addColorStop(0, isSe ? '#173f70' : '#1d4e89');
      grad.addColorStop(1, isSe ? '#0b1f3a' : '#0f294a');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = isSe ? '#173f70' : '#1d4e89';
    }
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1, yb1);
    ctx.lineTo(x0, yb0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = prevAlpha;

    // 1.2px #7dd3fc surface meniscus line along the top edge
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Dark bottom-base bevel
    ctx.strokeStyle = '#09182c';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, yb0);
    ctx.lineTo(x1, yb1);
    ctx.stroke();
    return;
  }

  ctx.fillStyle = isSe ? SKIRT_SE : SKIRT;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1, yb1);
  ctx.lineTo(x0, yb0);
  ctx.closePath();
  ctx.fill();

  // Biome-aware top lip (#4d7c36 grass/forest, #cbd5e1 snow, #b59a5b desert)
  const lipCol = skirtTopLipColor(tile && tile.terrain);
  ctx.fillStyle = lipCol;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1, lerpY(y1, yb1, 0.14));
  ctx.lineTo(x0, lerpY(y0, yb0, 0.14));
  ctx.closePath();
  ctx.fill();

  // Subtle soil/bedrock strata bands
  ctx.fillStyle = isSe ? 'rgba(54, 45, 36, 0.34)' : 'rgba(72, 58, 42, 0.32)';
  ctx.beginPath();
  ctx.moveTo(x0, lerpY(y0, yb0, 0.28));
  ctx.lineTo(x1, lerpY(y1, yb1, 0.28));
  ctx.lineTo(x1, lerpY(y1, yb1, 0.46));
  ctx.lineTo(x0, lerpY(y0, yb0, 0.46));
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = isSe ? 'rgba(30, 26, 26, 0.42)' : 'rgba(44, 38, 34, 0.36)';
  ctx.beginPath();
  ctx.moveTo(x0, lerpY(y0, yb0, 0.68));
  ctx.lineTo(x1, lerpY(y1, yb1, 0.68));
  ctx.lineTo(x1, yb1);
  ctx.lineTo(x0, yb0);
  ctx.closePath();
  ctx.fill();

  // Deterministic stepped rock-strata fractures in lower bedrock
  ctx.strokeStyle = 'rgba(20, 16, 14, 0.44)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(lerpX(x0, x1, 0.12), lerpY(lerpY(y0, yb0, 0.56), lerpY(y1, yb1, 0.56), 0.12));
  ctx.lineTo(lerpX(x0, x1, 0.48), lerpY(lerpY(y0, yb0, 0.56), lerpY(y1, yb1, 0.56), 0.48));
  ctx.lineTo(lerpX(x0, x1, 0.52), lerpY(lerpY(y0, yb0, 0.72), lerpY(y1, yb1, 0.72), 0.52));
  ctx.lineTo(lerpX(x0, x1, 0.88), lerpY(lerpY(y0, yb0, 0.72), lerpY(y1, yb1, 0.72), 0.88));
  ctx.stroke();

  // Top-edge AO under the terrain rim
  ctx.strokeStyle = 'rgba(18, 14, 10, 0.34)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 1.2);
  ctx.lineTo(x1, y1 + 1.2);
  ctx.stroke();

  // Dark bottom-base bevel
  ctx.strokeStyle = '#181412';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, yb0);
  ctx.lineTo(x1, yb1);
  ctx.stroke();
}

function drawSkirt(ctx, x, y, W, H, sx, sy, c, tile = null) {
  ctx.save();
  if (y === H - 1) {
    // south-west edge: W corner (left) to S corner (bottom)
    drawSkirtFace(ctx, sx - HALF_W, sy - S * c[3], sx, sy + HALF_H - S * c[2], sy + S, sy + HALF_H + S, tile, 'sw');
  }
  if (x === W - 1) {
    // south-east edge: E corner (right) to S corner (bottom)
    drawSkirtFace(ctx, sx + HALF_W, sy - S * c[1], sx, sy + HALF_H - S * c[2], sy + S, sy + HALF_H + S, tile, 'se');
  }
  ctx.restore();
}

/**
 * Light foam line along water edges that border land (follows the sloped corners).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} x
 * @param {number} y
 * @param {number} sx flat tile centre x
 * @param {number} sy flat tile centre y
 * @param {number[]} c corner heights
 */
function drawShore(ctx, map, x, y, sx, sy, c) {
  const W = map.width, H = map.height, t = map.tiles;
  const land = (nx, ny) => nx >= 0 && ny >= 0 && nx < W && ny < H && t[ny * W + nx].terrain !== 'water';
  const n = land(x, y - 1), e = land(x + 1, y), s = land(x, y + 1), w = land(x - 1, y);
  if (!(n || e || s || w)) return;
  // corners (inset slightly toward the tile centre)
  const k = 0.95;
  const cy = sy - S * (c[0] + c[1] + c[2] + c[3]) / 4;
  const pt = (px, py) => [sx + (px - sx) * k, cy + (py - cy) * k];
  const N = pt(sx, sy - HALF_H - S * c[0]);
  const E = pt(sx + HALF_W, sy - S * c[1]);
  const Sp = pt(sx, sy + HALF_H - S * c[2]);
  const Wp = pt(sx - HALF_W, sy - S * c[3]);
  ctx.strokeStyle = 'rgba(220,240,255,0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  // neighbour N (y-1) is the top-right edge, E (x+1) bottom-right, S (y+1) bottom-left, W (x-1) top-left
  if (n) { ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); }
  if (e) { ctx.moveTo(E[0], E[1]); ctx.lineTo(Sp[0], Sp[1]); }
  if (s) { ctx.moveTo(Sp[0], Sp[1]); ctx.lineTo(Wp[0], Wp[1]); }
  if (w) { ctx.moveTo(Wp[0], Wp[1]); ctx.lineTo(N[0], N[1]); }
  ctx.stroke();
}
