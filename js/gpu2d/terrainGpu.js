/**
 * Native WebGPU procedural isometric terrain (`TerrainGpuPass`).
 *
 * Replaces the blurry (scale<=2) Canvas2D GroundCache terrain bitmaps on WebGPU: the whole heightmap is ONE indexed
 * mesh drawn in ONE draw call; every pixel of ground (grass grain, hill shading, water depth shelves, ripples, shore
 * foam, canal banks, farmland furrows) is evaluated in WGSL in world-tile space, so it is razor sharp at any zoom/dpr.
 *
 * Projection is exactly iso.js `tileToScreen`: wx=(x-y)*32, wy=(x+y)*16-h*8, then Camera.worldToScreen
 * ((w-cam)*zoom + view/2). Vertex (cx,cy) of the (W+1)x(H+1) heights grid sits at tile coords (cx-.5, cy-.5)
 * (tile centres are integers, see iso.js pickTileQuad), so terrain aligns sub-pixel with sprites.
 *
 * Once painted seamless textures (terrainTextures.js) are loaded, their strokes modulate the procedural land colours
 * (texel / layer mean, so the palette stays the procedural one) under the same crisp grain/tuft/flower detail; until
 * then, or if loading fails, the procedural ground is drawn alone (uniform mapi.w selects).
 *
 * Roads / rail / stations / bridges stay in GroundCache but in transparent "overlay" mode (no ground base, see
 * Gpu2DRenderer NativeTerrainGroundCache): they composite over this pass.
 */

import { loadTerrainTextureArray, TERRAIN_LAYERS } from './terrainTextures.js';

export const TILE_W = 64;
export const TILE_H = 32;
export const HEIGHT_PX = 8;

/** R channel of the map data texture. */
export const BIOME_ID = Object.freeze({
  grass: 0, meadow: 1, forest: 2, rock: 3, sand: 4, snow: 5, water: 6, canal: 7, farmland: 8, dirt_plaza: 9,
});

/** A channel flag bits. */
export const FLAG = Object.freeze({ CANAL: 1, FARM: 2, FARM_ROT: 4, RIVER: 8, NET: 16, HILL: 32, OCEAN: 64 });

const FLOATS_PER_VERTEX = 5; // tx, ty, h, gradX, gradY

function tileHash(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) & 255;
}

const isWaterTile = (t) => !!t && (t.terrain === 'water' || !!t.canal);

/**
 * Pack the map into a width*height*4 RGBA8 buffer.
 *  R biome id (BIOME_ID) | G water: depth-from-shore (0 shore..255 deep, 4 tiles), land: wetness (255 touches water,
 *  128 two tiles away) | B land: elevation level*32 + tile hash low bits; canal: neighbour-canal mask
 *  (bit0 -x, bit1 +x, bit2 -y, bit3 +y) | A flags (FLAG).
 * @param {{map?:{width:number,height:number,tiles:any[]},width?:number,height?:number,tiles?:any[]}} state
 * @param {Uint8Array} [out]
 */
export function packMapTextureData(state, out) {
  const map = state && state.map ? state.map : state;
  const W = map.width | 0, H = map.height | 0, tiles = map.tiles;
  const buf = out && out.length === W * H * 4 ? out : new Uint8Array(W * H * 4);
  const R = 4; // shore distance clamp
  // chebyshev distance to the nearest tile of the opposite class (two-pass chamfer, O(n))
  const wat = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) wat[i] = isWaterTile(tiles[i]) ? 1 : 0;
  const dWater = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if ((x > 0 && wat[i - 1] !== wat[i]) || (x < W - 1 && wat[i + 1] !== wat[i]) || (y > 0 && wat[i - W] !== wat[i]) || (y < H - 1 && wat[i + W] !== wat[i])
      || (x > 0 && y > 0 && wat[i - W - 1] !== wat[i]) || (x < W - 1 && y > 0 && wat[i - W + 1] !== wat[i])
      || (x > 0 && y < H - 1 && wat[i + W - 1] !== wat[i]) || (x < W - 1 && y < H - 1 && wat[i + W + 1] !== wat[i])) dWater[i] = 1;
  }
  const rel = (i, j) => { if (dWater[j] < 255 && dWater[j] + 1 < dWater[i]) dWater[i] = dWater[j] + 1; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (x > 0) rel(i, i - 1);
    if (y > 0) { rel(i, i - W); if (x > 0) rel(i, i - W - 1); if (x < W - 1) rel(i, i - W + 1); }
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (x < W - 1) rel(i, i + 1);
    if (y < H - 1) { rel(i, i + W); if (x < W - 1) rel(i, i + W + 1); if (x > 0) rel(i, i + W - 1); }
  }
  // W6a: open-sea water = a connected water body that reaches >=3 tiles from any shore. Ponds/canals/rivers never get surf foam.
  const oceanBody = new Uint8Array(W * H);
  {
    const seen = new Uint8Array(W * H);
    const stack = new Int32Array(W * H);
    for (let s0 = 0; s0 < W * H; s0++) {
      if (!wat[s0] || seen[s0]) continue;
      let sp = 0, n = 0, deep = false;
      stack[sp++] = s0; seen[s0] = 1;
      const members = [];
      while (sp > 0) {
        const i = stack[--sp]; members.push(i); n++;
        if (dWater[i] >= 3 && dWater[i] < 255) deep = true;
        const x = i % W;
        if (x > 0 && wat[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[sp++] = i - 1; }
        if (x < W - 1 && wat[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[sp++] = i + 1; }
        if (i >= W && wat[i - W] && !seen[i - W]) { seen[i - W] = 1; stack[sp++] = i - W; }
        if (i + W < W * H && wat[i + W] && !seen[i + W]) { seen[i + W] = 1; stack[sp++] = i + W; }
      }
      if (deep && n >= 24) for (let k = 0; k < members.length; k++) oceanBody[members[k]] = 1;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = tiles[y * W + x];
      const o = (y * W + x) * 4;
      if (!t) { buf[o] = buf[o + 1] = buf[o + 2] = buf[o + 3] = 0; continue; }
      const water = isWaterTile(t);
      const hash = tileHash(x, y);
      let id = BIOME_ID.grass, flags = 0, g = 0, b = 0;
      const dist = Math.min(dWater[y * W + x], R + 1);
      if (water) {
        id = t.canal ? BIOME_ID.canal : BIOME_ID.water;
        if (t.canal) flags |= FLAG.CANAL;
        if (t.river) flags |= FLAG.RIVER;
        if (oceanBody[y * W + x] && !t.canal && !t.river) flags |= FLAG.OCEAN;
        g = Math.min(255, Math.round((Math.min(dist, R + 1) - 1) / R * 255));
        if (t.canal) {
          const c = (xx, yy) => (xx >= 0 && yy >= 0 && xx < W && yy < H && tiles[yy * W + xx] && tiles[yy * W + xx].canal ? 1 : 0);
          b = c(x - 1, y) | (c(x + 1, y) << 1) | (c(x, y - 1) << 2) | (c(x, y + 1) << 3);
        }
      } else {
        const terr = t.terrain;
        if (terr === 'forest') id = BIOME_ID.forest;
        else if (terr === 'rock') id = BIOME_ID.rock;
        else if (terr === 'desert') id = BIOME_ID.sand;
        else if (terr === 'snow') id = BIOME_ID.snow;
        else if (terr === 'dirt' || terr === 'plaza') id = BIOME_ID.dirt_plaza;
        else id = (hash & 7) < 3 && (t.height | 0) < 2 ? BIOME_ID.meadow : BIOME_ID.grass;
        if (t.building && t.building.type === 'field') { id = BIOME_ID.farmland; flags |= FLAG.FARM; if (hash & 1) flags |= FLAG.FARM_ROT; }
        g = dist === 1 ? 255 : dist === 2 ? 128 : 0;
        const lvl = Math.max(0, Math.min(7, t.height | 0));
        b = (lvl << 5) | (hash & 31);
        if (lvl >= 2) flags |= FLAG.HILL;
      }
      if (t.road || t.rail || t.station) flags |= FLAG.NET;
      buf[o] = id; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = flags;
    }
  }
  return buf;
}

/**
 * Build the indexed height mesh: shared (W+1)*(H+1) vertices (tx,ty,h,gradX,gradY) and 6 indices per tile, tiles
 * ordered back-to-front by diagonal (x+y) so painter order resolves hill occlusion without a depth buffer.
 * @param {number} w
 * @param {number} h
 * @param {Float32Array|number[]|{data:Float32Array}} heights vertex heights, index cy*(w+1)+cx (Heights.data)
 */
export function buildTerrainMeshData(w, h, heights, prev) {
  const hs = heights && heights.data ? heights.data : heights;
  const cw = w + 1, ch = h + 1;
  const vertexCount = cw * ch;
  const vertices = prev && prev.vertices && prev.vertices.length === vertexCount * FLOATS_PER_VERTEX
    ? prev.vertices : new Float32Array(vertexCount * FLOATS_PER_VERTEX);
  const at = (cx, cy) => hs[Math.max(0, Math.min(ch - 1, cy)) * cw + Math.max(0, Math.min(cw - 1, cx))] || 0;
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      const o = (cy * cw + cx) * FLOATS_PER_VERTEX;
      vertices[o] = cx - 0.5;
      vertices[o + 1] = cy - 0.5;
      vertices[o + 2] = at(cx, cy);
      vertices[o + 3] = (at(cx + 1, cy) - at(cx - 1, cy)) * 0.5;
      vertices[o + 4] = (at(cx, cy + 1) - at(cx, cy - 1)) * 0.5;
    }
  }
  let indices = prev && prev.indices && prev.indices.length === w * h * 6 ? prev.indices : null;
  if (!indices) {
    indices = new Uint32Array(w * h * 6);
    let k = 0;
    for (let d = 0; d <= w + h - 2; d++) {
      for (let x = Math.max(0, d - (h - 1)); x <= Math.min(w - 1, d); x++) {
        const y = d - x;
        const n = y * cw + x, e = n + 1, s = n + cw + 1, wv = n + cw;
        // diagonal order is topology only; split along N-S (heights are re-read per frame so no re-index needed)
        indices[k++] = n; indices[k++] = e; indices[k++] = s;
        indices[k++] = n; indices[k++] = s; indices[k++] = wv;
      }
    }
  }
  return { vertices, indices, vertexCount, indexCount: w * h * 6, floatsPerVertex: FLOATS_PER_VERTEX };
}

export const TERRAIN_WGSL = /* wgsl */ `
struct Uniforms {
  cam: vec4<f32>,   // camX, camY, zoom, dpr
  view: vec4<f32>,  // viewW, viewH, time, eraIndex
  mapi: vec4<f32>,  // mapW, mapH, winterBlend, textured (0/1)
  grade: vec4<f32>, // gradeTint rgb, gradeMix
  mean: array<vec4<f32>, 7>, // mean colour of each texture layer
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var mapTex: texture_2d<f32>;
@group(0) @binding(2) var groundSamp: sampler;
@group(0) @binding(3) var groundTex: texture_2d_array<f32>; // 1x1 placeholder until loaded

// layer order = TERRAIN_LAYERS (terrainTextures.js)
const L_GRASS = 0; const L_MEADOW = 1; const L_FOREST = 2; const L_ROCK = 3; const L_SAND = 4;
const L_SNOW = 5; const L_DIRT = 6;

struct VsIn {
  @location(0) tp: vec2<f32>,   // tile-space corner position
  @location(1) h: f32,          // corner height (levels)
  @location(2) grad: vec2<f32>, // d(height)/d(tile x,y)
};
struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) tp: vec2<f32>,
  @location(1) h: f32,
  @location(2) grad: vec2<f32>,
};

@vertex
fn vs_main(in: VsIn) -> VsOut {
  // exact iso.js tileToScreen + Camera.worldToScreen
  let wx = (in.tp.x - in.tp.y) * 32.0;
  let wy = (in.tp.x + in.tp.y) * 16.0 - in.h * 8.0;
  let sx = (wx - u.cam.x) * u.cam.z + u.view.x * 0.5;
  let sy = (wy - u.cam.y) * u.cam.z + u.view.y * 0.5;
  var o: VsOut;
  o.pos = vec4<f32>((sx / max(1.0, u.view.x)) * 2.0 - 1.0, 1.0 - (sy / max(1.0, u.view.y)) * 2.0, 0.0, 1.0);
  o.tp = in.tp;
  o.h = in.h;
  o.grad = in.grad;
  return o;
}

fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q = q + dot(q, q + 45.32);
  return fract(q.x * q.y);
}
// world-space procedural value noise (evaluated in tile coords => resolution independent)
fn vnoise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), s.x),
             mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), s.x), s.y);
}

fn tex(i: vec2<i32>) -> vec4<f32> {
  let m = vec2<i32>(i32(u.mapi.x) - 1, i32(u.mapi.y) - 1);
  return textureLoad(mapTex, clamp(i, vec2<i32>(0, 0), m), 0) * 255.0;
}
fn isWater(t: vec4<f32>) -> bool { return t.x > 5.5 && t.x < 7.5; }

// depth-from-shore (0 at shore) bilinear over water tiles; land counts as 0
fn waterDepth(p: vec2<f32>) -> f32 {
  let i = vec2<i32>(floor(p));
  let f = fract(p);
  let a = tex(i); let b = tex(i + vec2<i32>(1, 0)); let c = tex(i + vec2<i32>(0, 1)); let d = tex(i + vec2<i32>(1, 1));
  let ga = select(0.0, a.y, isWater(a)); let gb = select(0.0, b.y, isWater(b));
  let gc = select(0.0, c.y, isWater(c)); let gd = select(0.0, d.y, isWater(d));
  return mix(mix(ga, gb, f.x), mix(gc, gd, f.x), f.y) / 255.0;
}
// wetness of land (1 where touching water), water tiles count as 1
fn landWet(p: vec2<f32>) -> f32 {
  let i = vec2<i32>(floor(p));
  let f = fract(p);
  let a = tex(i); let b = tex(i + vec2<i32>(1, 0)); let c = tex(i + vec2<i32>(0, 1)); let d = tex(i + vec2<i32>(1, 1));
  let ga = select(a.y, 255.0, isWater(a)); let gb = select(b.y, 255.0, isWater(b));
  let gc = select(c.y, 255.0, isWater(c)); let gd = select(d.y, 255.0, isWater(d));
  return mix(mix(ga, gb, f.x), mix(gc, gd, f.x), f.y) / 255.0;
}

// Painted strokes of one layer relative to its mean colour (multiplies the procedural palette). Exactly ONE fetch
// per pixel: the caller picks the layer and warps q with smooth noise so the repeat is not recognisable.
// area = tile^2 covered by one device pixel. Kept free of branches (SwiftShader runs every arm of an if).
fn strokes(layer: i32, q: vec2<f32>, area: f32) -> vec3<f32> {
  // tiles per repeat and stroke strength, in L_* order
  var SPAN = array<f32, 7>(1.15, 1.25, 1.3, 1.3, 1.3, 1.4, 1.3);
  var AMOUNT = array<f32, 7>(1.35, 1.0, 1.1, 1.2, 1.0, 0.7, 1.0);
  let span = SPAN[layer];
  let lod = 0.5 * log2(max(area, 1e-8)) + log2(256.0 / span);
  let t = textureSampleLevel(groundTex, groundSamp, q / span, layer, lod).rgb;
  return max(vec3<f32>(0.0), vec3<f32>(1.0) + (t / u.mean[layer].rgb - vec3<f32>(1.0)) * AMOUNT[layer]);
}

// procedural palette per land biome id (0..9); grass/meadow share one noise-driven field
fn biomeBase(id: i32, hue: f32, meadowBlend: f32) -> vec3<f32> {
  let grass = mix(vec3<f32>(0.41, 0.54, 0.24), vec3<f32>(0.48, 0.60, 0.27), meadowBlend);
  var BASE = array<vec3<f32>, 10>(
    vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.33, 0.435, 0.205), vec3<f32>(0.52, 0.49, 0.44), vec3<f32>(0.78, 0.69, 0.46),
    vec3<f32>(0.90, 0.93, 0.96), vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.58, 0.50, 0.28), vec3<f32>(0.54, 0.44, 0.30));
  let forestDrift = select(vec3<f32>(0.0), vec3<f32>(0.06, 0.03, 0.01) * (hue - 0.5), id == 2);
  return select(BASE[clamp(id, 0, 9)] + forestDrift, grass, id <= 1);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let zoomPx = u.cam.z * u.cam.w;             // device px per world px
  let ppt = 45.0 * zoomPx;                    // device px per tile unit
  let time = u.view.z;
  let p = in.tp;
  let dx = dpdx(p); // taken here: derivatives must be in uniform control flow
  let dy = dpdy(p);
  let textured = u.mapi.w > 0.5;
  // octave fade: never evaluate detail finer than ~1.5 device px (no shimmer when zoomed out)
  let wGrain = clamp(ppt / 60.0 - 0.25, 0.0, 1.0);
  let wFine = clamp(ppt / 120.0 - 0.25, 0.0, 1.0);

  // organic biome borders: jitter the lookup so tile edges are not a visible grid
  let jit = vec2<f32>(vnoise(p * 3.7 + 7.0), vnoise(p * 3.7 + 19.0)) - vec2<f32>(0.5, 0.5);
  let tc = vec2<i32>(floor(p + vec2<f32>(0.5, 0.5) + jit * 0.42));
  let t = tex(tc);
  let id = i32(round(t.x));
  let lcl = fract(p + vec2<f32>(0.5, 0.5));
  let n1 = vnoise(p * 2.3) * 0.55 + vnoise(p * 5.1) * 0.3 + vnoise(p * 11.0) * 0.15;
  let nG = vnoise(p * 34.0);
  let nF = vnoise(vec2<f32>(p.x * 70.0, p.y * 22.0) + 3.0);
  let slope = length(in.grad);

  var rgb = vec3<f32>(0.40, 0.64, 0.26);
  var lit = 1.0;
  var waterPix = false;
  var painted = false;

  if (id == 6 || id == 7) {
    waterPix = true;
    let d = clamp(waterDepth(p + jit * 0.3), 0.0, 1.0);
    let shallow = vec3<f32>(0.32, 0.78, 0.76);
    let mid = vec3<f32>(0.13, 0.50, 0.68);
    let deep = vec3<f32>(0.05, 0.20, 0.44);
    var wc = mix(shallow, mid, smoothstep(0.0, 0.45, d));
    wc = mix(wc, deep, smoothstep(0.4, 1.0, d));
    if (id == 7) { wc = mix(vec3<f32>(0.20, 0.52, 0.50), vec3<f32>(0.10, 0.34, 0.42), 0.5); }
    // ripples: two drifting warped noise layers
    let q = p * 9.0 + vec2<f32>(time * 0.35, time * 0.21);
    let r1 = vnoise(q + vnoise(q * 0.6) * 2.0);
    let r2 = vnoise(p * 21.0 - vec2<f32>(time * 0.5, -time * 0.3));
    wc = wc * (0.93 + (r1 - 0.5) * 0.22 * (0.4 + wGrain * 0.6));
    wc = wc + vec3<f32>(1.0, 1.0, 0.95) * smoothstep(0.8, 0.92, r2) * 0.22 * wFine;
    // W6a: surf foam ONLY on open sea (FLAG.OCEAN=64); canals/ponds/rivers stay calm and glassy
    let isOcean = (i32(round(t.w)) & 64) != 0;
    if (isOcean) {
      let band = 1.0 - smoothstep(0.0, 0.16, d);
      let wave = 0.5 + 0.5 * sin(d * 30.0 - time * 1.7 + n1 * 5.0);
      let foam = band * smoothstep(0.5, 0.88, wave * 0.7 + nG * 0.5);
      wc = mix(wc, vec3<f32>(0.93, 0.97, 0.98), clamp(foam, 0.0, 0.7));
    } else {
      // tranquil crystal-blue body with a faint pale-aqua shoreline (alpha ~0.18)
      let calm = mix(vec3<f32>(0.16, 0.52, 0.70), vec3<f32>(0.08, 0.34, 0.52), smoothstep(0.0, 0.35, d));
      var base2 = calm;
      if (id == 7) { base2 = mix(vec3<f32>(0.08, 0.38, 0.46), vec3<f32>(0.05, 0.27, 0.40), smoothstep(0.0, 0.35, d)); }
      wc = base2 * (0.95 + (r1 - 0.5) * 0.12) + vec3<f32>(0.85, 0.95, 1.0) * smoothstep(0.86, 0.95, r2) * 0.07 * wFine;
      let edgeLine = 1.0 - smoothstep(0.0, 0.12, d);
      wc = mix(wc, vec3<f32>(0.72, 0.92, 0.90), edgeLine * 0.18);
    }
    rgb = wc;
    if (id == 7) {
      // recessed mossy stone banks on edges without a canal neighbour (mask in B)
      let mask = i32(round(t.z));
      var edge = 1.0;
      if ((mask & 1) == 0) { edge = min(edge, lcl.x); }
      if ((mask & 2) == 0) { edge = min(edge, 1.0 - lcl.x); }
      if ((mask & 4) == 0) { edge = min(edge, lcl.y); }
      if ((mask & 8) == 0) { edge = min(edge, 1.0 - lcl.y); }
      let bank = 1.0 - smoothstep(0.10, 0.16, edge + (n1 - 0.5) * 0.04);
      let stone = mix(vec3<f32>(0.46, 0.44, 0.40), vec3<f32>(0.30, 0.42, 0.24), smoothstep(0.45, 0.75, vnoise(p * 14.0)));
      let course = 0.88 + 0.12 * step(0.5, fract(p.x * 6.0 + floor(p.y * 6.0) * 0.5));
      rgb = mix(rgb, stone * course * (0.75 + nG * 0.35), bank);
    }
  } else {
    // Smooth continuous olive-sage meadow (no harsh per-tile grass/meadow checkerboard jump)
    let mA = vnoise(p * 0.24 + 3.7);
    let mB = vnoise(p * 0.55 + 11.2);
    let hue = vnoise(p * 0.45);
    let meadowBlend = smoothstep(0.28, 0.76, mA * 0.65 + mB * 0.35);
    // regional hue drift + soft organic variation
    var c = biomeBase(id, hue, meadowBlend);
    painted = textured && id != 8; // farmland keeps its furrow shading
    // cross-fade the palette into a different neighbouring biome across the (jittered) tile border
    let bf = fract(p + vec2<f32>(0.5, 0.5) + jit * 0.42);
    let near = min(bf, vec2<f32>(1.0) - bf);
    let side = select(vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 0.0), near.x < near.y);
    let stp = vec2<i32>(side * sign(bf - vec2<f32>(0.5, 0.5)));
    let other = i32(round(tex(tc + stp).x));
    let fadeW = select(0.0, 0.5 * (1.0 - smoothstep(0.0, 0.12, min(near.x, near.y))), painted && other != 6 && other != 7 && other != 8);
    c = mix(c, biomeBase(other, hue, meadowBlend), fadeW);
    c = mix(c * 0.90, c * 1.09, n1) + vec3<f32>(0.015, 0.012, -0.012) * (hue - 0.5) * 2.0;
    let rockMix = smoothstep(0.55, 1.15, slope) * select(1.0, 0.0, id == 5 || id == 8);
    // ids 0..9 -> texture layer; meadow patches and steep faces only swap which strokes are fetched
    var LAYER = array<i32, 10>(L_GRASS, L_GRASS, L_FOREST, L_ROCK, L_SAND, L_SNOW, L_GRASS, L_GRASS, L_GRASS, L_DIRT);
    var layer = LAYER[clamp(id, 0, 9)];
    layer = select(layer, L_MEADOW, id <= 1 && meadowBlend + (n1 - 0.5) * 0.25 > 0.55);
    layer = select(layer, L_ROCK, rockMix > 0.5);
    // smooth domain warp (reuses the noise above): each repeat of a texture lands differently
    let wq = p + (vec2<f32>(mB, hue) - vec2<f32>(0.5, 0.5)) * 1.1;
    let tone = strokes(layer, wq, abs(dx.x * dy.y - dx.y * dy.x));
    c = c * select(vec3<f32>(1.0), tone, painted);
    // soil / blade grain (sharp at any zoom)
    c = c * (1.0 + (nG - 0.5) * 0.22 * wGrain);
    if (id <= 2) {
      c = c * (1.0 + (nF - 0.5) * 0.26 * wFine);
      // clustered lush grass tufts with darker root shadow and sunlit sage tips
      let tuftMask = vnoise(p * 18.0 + 5.0) * 0.6 + vnoise(p * 34.0 + 13.0) * 0.4;
      let tuft = smoothstep(0.68, 0.90, tuftMask);
      let tuftBase = smoothstep(0.62, 0.78, tuftMask) * (1.0 - tuft);
      c = mix(c, c * vec3<f32>(0.74, 0.80, 0.66), tuftBase * 0.42 * wGrain);
      c = mix(c, c * vec3<f32>(1.14, 1.13, 0.82), tuft * 0.52 * wGrain);
      // clustered wildflowers in sunny meadow patches
      if (id <= 1 && wFine > 0.08 && meadowBlend > 0.38) {
        let cell = floor(p * 11.0);
        let fh = hash21(cell);
        let fp = fract(p * 11.0) - vec2<f32>(0.5, 0.5);
        if (fh > 0.92 && length(fp) < 0.14) {
          let k = hash21(cell + 9.0);
          let fc = select(vec3<f32>(0.93, 0.85, 0.54), vec3<f32>(0.88, 0.72, 0.64), k > 0.55);
          c = mix(c, fc, 0.88);
        }
      }
      // soft mossy humus & leaf-litter dappling on forest floor
      if (id == 2) {
        let litter = smoothstep(0.62, 0.85, vnoise(p * 9.0 + 21.0));
        c = mix(c, vec3<f32>(0.36, 0.31, 0.19), litter * 0.36);
        c = c * (0.86 + 0.14 * vnoise(p * 5.0));
      }
    }
    if (id == 8) {
      // furrows, orientation per tile flag
      let rot = (i32(round(t.w)) & 4) != 0;
      let ax = select(p.x, p.y, rot);
      let furrow = 0.5 + 0.5 * sin(ax * 62.8);
      c = mix(c * 0.78, c * 1.12, smoothstep(0.2, 0.8, furrow));
    }
    if (id == 4) { c = c * (1.0 + 0.06 * sin((p.x + p.y) * 9.0 + n1 * 6.0)); }
    if (id == 5) { c = c * (0.97 + nG * 0.05) + vec3<f32>(0.0, 0.01, 0.03) * (1.0 - n1); }
    // elevation / slope: steep faces turn to stratified rock, high ground cools
    let elev = floor(t.z / 32.0);
    let strata = 0.9 + 0.1 * sin((p.x + p.y) * 20.0 + (in.h * 3.0) + n1 * 3.0);
    let rockCol = vec3<f32>(0.50, 0.47, 0.42) * strata * (0.9 + nG * 0.2) * select(vec3<f32>(1.0), tone, painted && rockMix > 0.5);
    c = mix(c, rockCol, rockMix);
    c = mix(c, vec3<f32>(dot(c, vec3<f32>(0.33, 0.33, 0.34))) * vec3<f32>(1.0, 1.02, 1.06), clamp(elev * 0.03, 0.0, 0.2));
    // shoreline: wet sand / pebble band
    let shore = landWet(p + jit * 0.25) + (n1 - 0.5) * 0.18;
    let wet = smoothstep(0.55, 0.95, shore);
    // stepped edge: pale golden dry sand outside (painted ground only), the damp tone at the waterline
    let sandCol = select(vec3<f32>(0.62, 0.55, 0.38), vec3<f32>(0.80, 0.70, 0.45), painted && shore < 0.86);
    let wetCol = mix(sandCol, vec3<f32>(0.44, 0.40, 0.30), step(0.86, nG) * wFine);
    c = mix(c, wetCol, wet * 0.9);
    // winter blend
    let snowCol = vec3<f32>(0.90, 0.94, 0.98) * (0.96 + nG * 0.05);
    c = mix(c, snowCol, clamp(u.mapi.z, 0.0, 1.0) * select(0.0, 0.85, id != 8));
    rgb = c;
    // directional hillshade; warm sun from the NW, same side the building sprites are lit from
    let nrm = normalize(vec3<f32>(-in.grad.x * 0.62, -in.grad.y * 0.62, 1.0));
    let L = normalize(vec3<f32>(-0.78, -0.30, 0.72));
    lit = clamp(dot(nrm, L) / L.z, 0.5, 1.45);
    rgb = rgb * (0.62 + 0.38 * lit) * mix(vec3<f32>(1.0, 1.0, 1.0), vec3<f32>(1.06, 1.0, 0.90), clamp(lit - 1.0, 0.0, 0.45) * 2.0);
  }

  // era tone: early eras lusher/warmer, late eras slightly desaturated/cooler
  let era = clamp(u.view.w, 0.0, 7.0) / 7.0;
  let gray = vec3<f32>(dot(rgb, vec3<f32>(0.3, 0.59, 0.11)));
  rgb = mix(rgb, gray * vec3<f32>(0.97, 1.0, 1.04), era * 0.12);
  // time-of-day grade (same as quad shader)
  let gm = clamp(u.grade.w, 0.0, 1.0);
  rgb = mix(rgb, rgb * u.grade.xyz, gm);
  // Crisp pixel-art ordered Bayer 4x4 dither + 16-step palette quantization
  let bx = i32(floor(in.pos.x)) & 3;
  let by = i32(floor(in.pos.y)) & 3;
  let bIdx = (by << 2) | bx;
  var bayer = array<f32, 16>(
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  let dither = (bayer[bIdx] / 16.0 - 0.5) * 0.045;
  let q = clamp(rgb + vec3<f32>(dither), vec3<f32>(0.0), vec3<f32>(1.0));
  rgb = floor(q * 16.0 + 0.5) / 16.0;
  return vec4<f32>(rgb, 1.0);
}
`;

export class TerrainGpuPass {
  /** @param {GPUDevice} device @param {GPUTextureFormat} format */
  constructor(device, format) {
    this.device = device;
    this.format = format;
    const module = device.createShaderModule({ code: TERRAIN_WGSL });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module, entryPoint: 'vs_main',
        buffers: [{
          arrayStride: FLOATS_PER_VERTEX * 4,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32' },
            { shaderLocation: 2, offset: 12, format: 'float32x2' },
          ],
        }],
      },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });
    this.uniforms = new Float32Array(16 + TERRAIN_LAYERS.length * 4).fill(1);
    this.uniformBuffer = device.createBuffer({ size: this.uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.mapTex = null; this.vbuf = null; this.ibuf = null; this.bindGroup = null;
    this.W = 0; this.H = 0; this.indexCount = 0;
    this.uploads = 0;
    this._mesh = null; this._pack = null; this._ver = -1; this._frame = 0;

    this.sampler = device.createSampler({
      addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'nearest',
    });
    this.groundTex = device.createTexture({ size: [1, 1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
    /** true once the painted textures are bound; `texturesEnabled=false` forces the procedural ground. */
    this.texturesReady = false;
    this.texturesEnabled = true;
    this.texturesError = null;
    this.texturesPromise = this._loadTextures();
  }

  async _loadTextures() {
    if (typeof document === 'undefined') return;
    const device = this.device;
    const alive = () => this.device === device;
    try {
      const loaded = await loadTerrainTextureArray(device, alive);
      if (!loaded) return;
      const { texture, means } = loaded;
      if (!alive()) { texture.destroy(); return; }
      means.forEach((m, i) => this.uniforms.set(m, 16 + i * 4));
      this.groundTex.destroy();
      this.groundTex = texture;
      this.texturesReady = true;
      if (this.mapTex) this._makeBindGroup();
    } catch (e) {
      this.texturesError = String(e?.message || e);
      console.warn('[terrain] painted textures unavailable, keeping procedural ground:', this.texturesError);
    }
  }

  _makeBindGroup() {
    this.bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.mapTex.createView() },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: this.groundTex.createView({ dimension: '2d-array' }) },
      ],
    });
  }

  /** Cheap whole-map terrain version: sum of chunk versions (no per-tile scan). */
  static mapVersion(map, getChunkVersion) {
    if (!getChunkVersion) return 0;
    let s = 0;
    for (let cy = 0; cy < Math.ceil(map.height / 16); cy++) for (let cx = 0; cx < Math.ceil(map.width / 16); cx++) s += getChunkVersion(map, cx, cy) | 0;
    return s;
  }

  /** Mark GPU data stale (call on invalidateGround / map reset). */
  markDirty() { this._ver = -1; this._forced = true; }

  /**
   * Upload mesh + data texture only when dirty; 0 CPU cost otherwise (version poll every 16 frames).
   * Must be called outside the render pass.
   */
  sync(state, heights, getChunkVersion) {
    const map = state && state.map;
    if (!map || !heights) return false;
    this._frame++;
    const resized = map.width !== this.W || map.height !== this.H || !this.mapTex;
    if (!resized && !this._forced && (this._frame & 15) !== 0) return true;
    const ver = TerrainGpuPass.mapVersion(map, getChunkVersion);
    if (!resized && !this._forced && ver === this._ver) return true;
    this._forced = false;
    this._ver = ver;
    const dev = this.device;
    const W = map.width, H = map.height;
    if (typeof heights.refreshArea === 'function') heights.refreshArea(0, 0, W - 1, H - 1);
    this._pack = packMapTextureData(state, resized ? null : this._pack);
    this._mesh = buildTerrainMeshData(W, H, heights, resized ? null : this._mesh);
    if (resized) {
      this.mapTex?.destroy?.(); this.vbuf?.destroy?.(); this.ibuf?.destroy?.();
      this.mapTex = dev.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      this.vbuf = dev.createBuffer({ size: this._mesh.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      this.ibuf = dev.createBuffer({ size: this._mesh.indices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(this.ibuf, 0, this._mesh.indices);
      this._makeBindGroup();
      this.W = W; this.H = H; this.indexCount = this._mesh.indexCount;
    }
    dev.queue.writeTexture({ texture: this.mapTex }, this._pack, { bytesPerRow: W * 4, rowsPerImage: H }, [W, H]);
    dev.queue.writeBuffer(this.vbuf, 0, this._mesh.vertices);
    this.uploads++;
    return true;
  }

  /** Record the single terrain draw into an active render pass. */
  draw(pass, f) {
    if (!pass || !this.bindGroup || !this.indexCount) return;
    const u = this.uniforms;
    u[0] = f.camX; u[1] = f.camY; u[2] = f.zoom; u[3] = f.dpr;
    u[4] = f.viewW; u[5] = f.viewH; u[6] = f.time || 0; u[7] = f.eraIndex || 0;
    u[8] = this.W; u[9] = this.H; u[10] = f.winter || 0; u[11] = this.texturesReady && this.texturesEnabled ? 1 : 0;
    u[12] = f.gradeTint ? f.gradeTint[0] : 1; u[13] = f.gradeTint ? f.gradeTint[1] : 1; u[14] = f.gradeTint ? f.gradeTint[2] : 1;
    u[15] = f.gradeMix || 0;
    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.setVertexBuffer(0, this.vbuf);
    pass.setIndexBuffer(this.ibuf, 'uint32');
    pass.drawIndexed(this.indexCount);
  }

  markUnloading() { this.device = null; this.groundTex = null; this.mapTex = null; this.vbuf = null; this.ibuf = null; this.uniformBuffer = null; this.bindGroup = null; }

  dispose() {
    if (!this.device) return;
    this.mapTex?.destroy?.(); this.vbuf?.destroy?.(); this.ibuf?.destroy?.(); this.uniformBuffer?.destroy?.(); this.groundTex?.destroy?.();
    this.mapTex = this.vbuf = this.ibuf = this.bindGroup = this.groundTex = null;
    this.device = null; // cancels a pending texture load
  }
}

export function createTerrainGpuPass(device, format) { return new TerrainGpuPass(device, format); }
