/**
 * Native WebGPU road + rail ribbons (`NetworkGpuPass`).
 *
 * All plain road / rail tiles become ONE compact mesh (one quad per connected tile edge "arm", centre -> edge midpoint)
 * drawn in ONE draw call, shaded per pixel in WGSL, so ribbons stay razor sharp at any zoom/devicePixelRatio (the
 * Canvas2D GroundCache chunks are capped at scale <= 2). The mesh is rebuilt ONLY when the map/network version or era
 * changes (0 CPU while panning / zooming).
 *
 * Projection = iso.js tileToScreen: wx=(x-y)*32, wy=(x+y)*16-h*8 (same as terrainGpu.js). Tile centres are integers;
 * bit1=N(0,-1) 2=E(+1,0) 4=S(0,+1) 8=W(-1,0) (layers/transport.js), edge midpoint = centre + dir/2.
 *
 * Tiles with a bridge deck, tunnel, lock, building (station/depot), both road+rail (crossings), monorail/maglev viaduct
 * nodes (trk >= 2) or tram stay in the Canvas2D chunk path (see Gpu2DRenderer NativeTerrainGroundCache).
 */

export const ROAD_STYLE = Object.freeze({ DIRT: 0, COBBLE: 1, ASPHALT: 2 });
export const RAIL_STYLE = Object.freeze({ STEAM: 3, MODERN: 4, MAGLEV: 5 });
export const NET_FLOATS_PER_VERTEX = 7; // tx, ty, h, u(-1..1 across), v(tile units along arm), style, seed
const ARMS = [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]];
const HALF_WIDTH = { 0: 0.17, 1: 0.19, 2: 0.21, 3: 0.15, 4: 0.15, 5: 0.15 };

/** Road style code for a tile: explicit roadSurface wins; else era-aware (<=1 dirt, 2-4 cobble, >=5 asphalt); no era -> asphalt. */
export function roadStyleOf(tile, era) {
  const s = tile.roadSurface;
  if (s === 'dirt' || s === 'gravel') return ROAD_STYLE.DIRT;
  if (s === 'cobble' || s === 'stone') return ROAD_STYLE.COBBLE;
  if (s === 'asphalt') return ROAD_STYLE.ASPHALT;
  if (typeof era === 'number' && Number.isFinite(era)) return era <= 1 ? ROAD_STYLE.DIRT : era <= 4 ? ROAD_STYLE.COBBLE : ROAD_STYLE.ASPHALT;
  return ROAD_STYLE.ASPHALT;
}

/** Rail style code: maglev (railType/trk 3), modern/electric (railType >= 1 or era >= 5), else steam. */
export function railStyleOf(tile, era) {
  const rt = tile.railType !== undefined ? tile.railType : tile.trk;
  if (rt === 3) return RAIL_STYLE.MAGLEV;
  if ((rt | 0) >= 1 || (typeof era === 'number' && era >= 5)) return RAIL_STYLE.MODERN;
  return RAIL_STYLE.STEAM;
}

/** Plain-ribbon tile predicate (default, pure). The renderer overrides it with netActive/netDrawsSurface. */
export function isPlainNetTile(tile) {
  if (!tile || tile.bridgeDeck !== undefined || tile.tunnel || tile.lock || tile.building) return false;
  const road = tile.road | 0, rail = tile.rail | 0;
  if (road && rail) return false;
  if (rail && (tile.trk | 0) >= 2) return false;
  return !!(road || rail);
}

/**
 * Build the ribbon mesh.
 * @param {{map?:any,width?:number,height?:number,tiles?:any[]}} state
 * @param {{heights?:{surfaceH:(x:number,y:number)=>number}, era?:number, covered?:(tile:any,x:number,y:number)=>boolean}} [opts]
 */
export function buildNetworkMeshData(state, opts = {}) {
  const map = state && state.map ? state.map : state;
  const W = map.width | 0, H = map.height | 0, tiles = map.tiles;
  const heights = opts.heights, era = opts.era, covered = opts.covered || isPlainNetTile;
  const hAt = (fx, fy, t) => (heights && heights.surfaceH ? heights.surfaceH(fx, fy) : (t && (t.h ?? t.elevation ?? t.level)) || 0);
  const vs = [], is = [];
  let quads = 0, roadQuads = 0, railQuads = 0;
  const styles = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = tiles[y * W + x];
    if (!t || !covered(t, x, y)) continue;
    const road = t.road | 0, rail = t.rail | 0;
    const isRoad = road !== 0;
    const mask = isRoad ? road : rail;
    if (!mask) continue;
    const style = isRoad ? roadStyleOf(t, era) : railStyleOf(t, era);
    styles.add(style);
    const hw = HALF_WIDTH[style];
    const hc = hAt(x, y, t);
    const seed = ((x * 7 + y * 13) & 15) / 16;
    for (let a = 0; a < 4; a++) {
      const [bit, dx, dy] = ARMS[a];
      if (!(mask & bit)) continue;
      const he = hAt(x + dx * 0.5, y + dy * 0.5, t);
      const px = -dy, py = dx; // perpendicular (tile space)
      const base = vs.length / NET_FLOATS_PER_VERTEX;
      for (const [uu, vv] of [[-1, -hw], [1, -hw], [1, 0.5], [-1, 0.5]]) {
        const tx = x + dx * vv + px * uu * hw, ty = y + dy * vv + py * uu * hw;
        vs.push(tx, ty, hc + (he - hc) * (vv / 0.5), uu, vv, style, seed);
      }
      is.push(base, base + 1, base + 2, base, base + 2, base + 3);
      quads++; if (isRoad) roadQuads++; else railQuads++;
    }
  }
  return {
    vertices: new Float32Array(vs), indices: new Uint32Array(is),
    vertexCount: quads * 4, indexCount: quads * 6, triangles: quads * 2,
    quads, roadQuads, railQuads, styles: [...styles].sort((a, b) => a - b), floatsPerVertex: NET_FLOATS_PER_VERTEX,
  };
}

export const NETWORK_WGSL = /* wgsl */ `
struct Uniforms {
  cam: vec4<f32>,   // camX, camY, zoom, dpr
  view: vec4<f32>,  // viewW, viewH, time, eraIndex
  grade: vec4<f32>, // gradeTint rgb, gradeMix
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsIn {
  @location(0) tp: vec2<f32>,
  @location(1) h: f32,
  @location(2) uv: vec2<f32>,   // across (-1..1), along (tile units)
  @location(3) style: f32,
  @location(4) seed: f32,
};
struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) @interpolate(flat) style: f32,
  @location(2) @interpolate(flat) seed: f32,
};

@vertex
fn vs_main(in: VsIn) -> VsOut {
  let wx = (in.tp.x - in.tp.y) * 32.0;
  let wy = (in.tp.x + in.tp.y) * 16.0 - in.h * 8.0;
  let sx = (wx - u.cam.x) * u.cam.z + u.view.x * 0.5;
  let sy = (wy - u.cam.y) * u.cam.z + u.view.y * 0.5;
  var o: VsOut;
  o.pos = vec4<f32>((sx / max(1.0, u.view.x)) * 2.0 - 1.0, 1.0 - (sy / max(1.0, u.view.y)) * 2.0, 0.0, 1.0);
  o.uv = in.uv;
  o.style = in.style;
  o.seed = in.seed;
  return o;
}

fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q = q + dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn hexc(r: f32, g: f32, b: f32) -> vec3<f32> { return vec3<f32>(r, g, b) / 255.0; }

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let au = abs(in.uv.x);
  let aa = max(fwidth(in.uv.x) * 0.85, 0.002);
  var edge = step(0.42, clamp((1.0 - au) / aa, 0.0, 1.0));
  let v = in.uv.y;
  let n = hash21(floor(vec2<f32>(in.uv.x * 14.0, (v + in.seed) * 28.0)));
  let st = i32(in.style + 0.5);
  var rgb = vec3<f32>(0.5);
  var alpha = edge;
  if (st == 0) {
    // dirt trail: packed earth, feathered shoulders, wheel ruts
    rgb = hexc(159.0, 133.0, 96.0) * (0.93 + 0.14 * n);
    let rut = 1.0 - smoothstep(0.0, 0.1, abs(au - 0.45));
    rgb = mix(rgb, rgb * 0.78, rut * 0.65);
    alpha = alpha * (1.0 - 0.45 * smoothstep(0.7, 1.0, au));
  } else if (st == 1) {
    // cobble / flagstone with curbs
    let cell = vec2<f32>(in.uv.x * 3.0, (v + in.seed) * 7.0);
    let row = floor(cell.y);
    let cx = cell.x + select(0.0, 0.5, (i32(row) & 1) == 1);
    let f = vec2<f32>(fract(cx), fract(cell.y));
    let mortar = 1.0 - smoothstep(0.0, 0.09, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
    let blk = hash21(vec2<f32>(floor(cx), row));
    rgb = hexc(148.0, 139.0, 124.0) * (0.9 + 0.2 * blk);
    rgb = mix(rgb, hexc(96.0, 92.0, 84.0), mortar * 0.6);
    rgb = mix(rgb, hexc(176.0, 168.0, 152.0), smoothstep(0.82, 0.88, au));
  } else if (st == 2) {
    // asphalt with pale curb shoulders + dashed centre line
    rgb = hexc(59.0, 64.0, 72.0) * (0.95 + 0.1 * n);
    rgb = mix(rgb, hexc(176.0, 174.0, 164.0), smoothstep(0.86, 0.9, au));
    let dash = step(fract(v * 4.0), 0.5) * step(0.0, v);
    let line = (1.0 - smoothstep(0.03, 0.03 + aa * 1.5, au)) * dash;
    rgb = mix(rgb, hexc(236.0, 232.0, 208.0), line);
  } else {
    // rail: gravel ballast, sleepers, twin steel rails (maglev: concrete guideway + cyan levitation strip)
    rgb = hexc(138.0, 132.0, 120.0) * (0.85 + 0.3 * n);
    if (st == 5) {
      rgb = hexc(108.0, 112.0, 120.0) * (0.95 + 0.08 * n);
      let strip = 1.0 - smoothstep(0.08, 0.08 + aa * 2.0, au);
      let pulse = 0.75 + 0.25 * sin(u.view.z * 3.0 + v * 12.0);
      rgb = mix(rgb, hexc(95.0, 240.0, 255.0) * pulse, strip);
    } else {
      let sl = step(fract((v + in.seed * 0.125) * 8.0), 0.28) * (1.0 - smoothstep(0.78, 0.82, au));
      var tc = hexc(92.0, 70.0, 50.0);
      if (st == 4) { tc = hexc(160.0, 157.0, 150.0); }
      rgb = mix(rgb, tc, sl);
      let rail = 1.0 - smoothstep(0.07, 0.07 + aa * 2.0, abs(au - 0.45));
      rgb = mix(rgb, hexc(190.0, 194.0, 202.0), rail);
    }
  }
  let gm = clamp(u.grade.w, 0.0, 1.0);
  rgb = mix(rgb, rgb * u.grade.xyz, gm);
  rgb = floor(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)) * 16.0 + 0.5) / 16.0;
  return vec4<f32>(rgb, alpha);
}
`;

/** Native road/rail pass: one mesh, one draw call; rebuilds only when told the network changed. */
export class NetworkGpuPass {
  /** @param {GPUDevice} device @param {GPUTextureFormat} format */
  constructor(device, format) {
    this.device = device; this.format = format;
    const module = device.createShaderModule({ code: NETWORK_WGSL });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module, entryPoint: 'vs_main',
        buffers: [{
          arrayStride: NET_FLOATS_PER_VERTEX * 4,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32' },
            { shaderLocation: 2, offset: 12, format: 'float32x2' },
            { shaderLocation: 3, offset: 20, format: 'float32' },
            { shaderLocation: 4, offset: 24, format: 'float32' },
          ],
        }],
      },
      fragment: {
        module, entryPoint: 'fs_main',
        targets: [{ format, blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        } }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });
    this.uniforms = new Float32Array(12);
    this.uniformBuffer = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bindGroup = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }] });
    this.vbuf = null; this.ibuf = null; this.vcap = 0; this.icap = 0;
    this.indexCount = 0; this.vertexCount = 0; this.triangles = 0; this.uploads = 0;
    this._ver = -1; this._frame = 0; this._forced = true; this._lastEra = NaN;
  }

  markDirty() { this._forced = true; }

  /** Cheap version poll (every 16 frames) -> rebuild + upload only on change. Call outside the render pass. */
  sync(state, heights, getChunkVersion, opts = {}) {
    const map = state && state.map;
    if (!map) return false;
    this._frame++;
    if (!this._forced && (this._frame & 15) !== 0) return true;
    let ver = 0;
    if (getChunkVersion) for (let cy = 0; cy < Math.ceil(map.height / 16); cy++) for (let cx = 0; cx < Math.ceil(map.width / 16); cx++) ver += getChunkVersion(map, cx, cy) | 0;
    if (!this._forced && ver === this._ver && opts.era === this._lastEra) return true;
    this._forced = false; this._ver = ver; this._lastEra = opts.era;
    const mesh = buildNetworkMeshData(state, { heights, era: opts.era, covered: opts.covered });
    this.indexCount = mesh.indexCount; this.vertexCount = mesh.vertexCount; this.triangles = mesh.triangles;
    if (!mesh.indexCount) return true;
    const dev = this.device;
    if (!this.vbuf || this.vcap < mesh.vertices.byteLength) {
      this.vbuf?.destroy?.();
      this.vcap = Math.max(mesh.vertices.byteLength * 2, 4096);
      this.vbuf = dev.createBuffer({ size: this.vcap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    }
    if (!this.ibuf || this.icap < mesh.indices.byteLength) {
      this.ibuf?.destroy?.();
      this.icap = Math.max(mesh.indices.byteLength * 2, 4096);
      this.ibuf = dev.createBuffer({ size: this.icap, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    }
    dev.queue.writeBuffer(this.vbuf, 0, mesh.vertices);
    dev.queue.writeBuffer(this.ibuf, 0, mesh.indices);
    this.uploads++;
    return true;
  }

  draw(pass, f) {
    if (!pass || !this.vbuf || !this.indexCount) return;
    const u = this.uniforms;
    u[0] = f.camX; u[1] = f.camY; u[2] = f.zoom; u[3] = f.dpr;
    u[4] = f.viewW; u[5] = f.viewH; u[6] = f.time || 0; u[7] = f.eraIndex || 0;
    u[8] = f.gradeTint ? f.gradeTint[0] : 1; u[9] = f.gradeTint ? f.gradeTint[1] : 1; u[10] = f.gradeTint ? f.gradeTint[2] : 1;
    u[11] = f.gradeMix || 0;
    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.setVertexBuffer(0, this.vbuf);
    pass.setIndexBuffer(this.ibuf, 'uint32');
    pass.drawIndexed(this.indexCount);
  }

  markUnloading() { this.device = null; this.vbuf = null; this.ibuf = null; this.uniformBuffer = null; this.bindGroup = null; }

  dispose() {
    if (!this.device) return; this.vbuf?.destroy?.(); this.ibuf?.destroy?.(); this.uniformBuffer?.destroy?.(); this.vbuf = this.ibuf = null; }
}
