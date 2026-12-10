/**
 * World environment of the GPU renderer: sun + hemisphere light and shadows driven by the time of day, sky backdrop,
 * colour-grade/fog overlay, street-light pools, weather particles, night emissive uniform. GpuRenderer calls
 * attach(scene, gpu) once and update(...) every frame; all logic lives here.
 */
import {
  AdditiveBlending, CircleGeometry, Color, DirectionalLight, DynamicDrawUsage, HemisphereLight, InstancedMesh, BoxGeometry, Matrix4,
  Mesh, MeshBasicMaterial, MeshBasicNodeMaterial, NormalBlending, PCFShadowMap, PlaneGeometry, ACESFilmicToneMapping, Object3D,
  type Scene, type WebGPURenderer, type InstancedBufferAttribute,
} from 'three/webgpu';
import { vec4, vec3, float, positionGeometry, mix, pow, uv, length, uniform } from 'three/tsl';
import { resolveParallelPolePlacement } from '../../renderer/layers/lightPoles.js';
import { lightParams, type LightParams } from './timeOfDay.js';
import { nightGlow, waterTint } from './uniforms.js';
import { waterSparkle } from './waterMaterial.js';
import { VSCALE } from '../projection.js';

export type Quality = 'low' | 'medium' | 'high';
export interface WeatherLike { kind?: string; intensity?: number; fade?: number }
export interface EnvFrame {
  hour: number; weather: WeatherLike | null; tick: number; dt: number; quality: Quality;
  /** ground point under the screen centre (tile space) and half view extents in world units */
  tx: number; tz: number; hw: number; hh: number;
  map: any; hs: any; range: { x0: number; y0: number; x1: number; y1: number };
  weatherOn: boolean; dayNightOn: boolean;
}

export function readQuality(): Quality {
  try {
    const q = new URLSearchParams(location.search).get('gpuQuality') || localStorage.getItem('tt.gpuQuality');
    if (q === 'low' || q === 'medium' || q === 'high') return q;
  } catch { /* no DOM */ }
  return 'medium';
}

/** weather -> fog/overcast overlay (rgb 0..1 + alpha) */
export function weatherOverlay(w: WeatherLike | null): { rgb: [number, number, number]; a: number } {
  if (!w || !w.kind) return { rgb: [0.7, 0.75, 0.8], a: 0 };
  const k = (w.intensity ?? 0.5) * (w.fade ?? 1);
  switch (w.kind) {
    case 'fog': return { rgb: [0.8, 0.84, 0.88], a: 0.25 + 0.4 * k };
    case 'rain': return { rgb: [0.38, 0.43, 0.5], a: 0.12 + 0.22 * k };
    case 'snow': return { rgb: [0.82, 0.86, 0.92], a: 0.1 + 0.2 * k };
    case 'cloudy': return { rgb: [0.55, 0.6, 0.67], a: 0.06 * k + 0.04 };
    default: return { rgb: [0.7, 0.75, 0.8], a: 0 };
  }
}

const POOL_MAX = 1200, RAIN_MAX = 2600, SNOW_MAX = 1800;

export class WorldEnv {
  params!: LightParams;
  readonly sun = new DirectionalLight(0xfff1dc, 2.1);
  readonly hemi = new HemisphereLight(0xcfe3ff, 0x8a7d62, 2.2);
  private bg: Mesh; private grade: Mesh; private gradeCol = uniform(new Color(0, 0, 0)); private gradeA = uniform(0);
  private skyTop = uniform(new Color()); private skyBot = uniform(new Color());
  private pools: InstancedMesh; private poolStrength = uniform(0); private poolKey = ''; private poolFrame = -999;
  private rain: InstancedMesh; private snow: InstancedMesh;
  private gpu: WebGPURenderer | null = null; private scene: Scene | null = null;
  private quality: Quality = 'medium'; private shadowSize = 0; private flagFrame = 0;
  private m4 = new Matrix4(); private o3 = new Object3D(); private t = 0;
  stats = { shadows: false, pools: 0, particles: 0 };

  constructor() {
    this.params = lightParams(12);
    const full = (m: MeshBasicNodeMaterial, order: number): Mesh => {
      m.vertexNode = vec4(positionGeometry.x, positionGeometry.y, 0.5, 1);
      m.depthTest = false; m.depthWrite = false; m.fog = false; m.toneMapped = false;
      const mesh = new Mesh(new PlaneGeometry(2, 2), m);
      mesh.frustumCulled = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false;
      return mesh;
    };
    const bgm = new MeshBasicNodeMaterial();
    bgm.colorNode = vec4(mix(this.skyBot, this.skyTop, positionGeometry.y.mul(0.5).add(0.5)), 1);
    this.bg = full(bgm, -1000);
    const gm = new MeshBasicNodeMaterial();
    gm.colorNode = vec4(this.gradeCol, this.gradeA); gm.transparent = true; gm.blending = NormalBlending;
    this.grade = full(gm, 1000);
    // street-light pools: additive radial discs lying on the ground
    const pm = new MeshBasicNodeMaterial();
    const r = length(uv().sub(0.5)).mul(2);
    const f = pow(float(1).sub(r).max(0), 2.2);
    pm.colorNode = vec4(vec3(1.0, 0.78, 0.45).mul(f).mul(this.poolStrength), 1);
    pm.transparent = true; pm.blending = AdditiveBlending; pm.depthWrite = false; pm.toneMapped = false;
    const pg = new CircleGeometry(1, 16); pg.rotateX(-Math.PI / 2);
    this.pools = new InstancedMesh(pg, pm, POOL_MAX);
    this.pools.instanceMatrix.setUsage(DynamicDrawUsage); this.pools.count = 0; this.pools.frustumCulled = false; this.pools.renderOrder = 1001;
    const mk = (n: number, w: number, hgt: number, color: number, op: number): InstancedMesh => {
      const m = new InstancedMesh(new BoxGeometry(w, hgt, w), new MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false }), n);
      m.instanceMatrix.setUsage(DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.renderOrder = 1002;
      return m;
    };
    this.rain = mk(RAIN_MAX, 0.05, 1.0, 0xbcd0e8, 0.55);
    this.snow = mk(SNOW_MAX, 0.14, 0.14, 0xffffff, 0.9);
  }

  attach(scene: Scene, gpu: WebGPURenderer): void {
    this.scene = scene; this.gpu = gpu;
    scene.add(this.sun, this.sun.target, this.hemi, this.bg, this.pools, this.rain, this.snow, this.grade);
    scene.background = null;
    gpu.toneMapping = ACESFilmicToneMapping; gpu.toneMappingExposure = Number(new URLSearchParams(location.search).get('gpuExposure')) || 0.78;
    this.setQuality(readQuality());
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const gpu: any = this.gpu;
    if (gpu) { gpu.shadowMap.enabled = q !== 'low'; gpu.shadowMap.type = PCFShadowMap; }
    const size = q === 'high' ? 2048 : q === 'medium' ? 1024 : 0;
    if (size !== this.shadowSize) {
      this.shadowSize = size;
      this.sun.castShadow = size > 0;
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); (this.sun.shadow as any).map = null; }
      this.sun.shadow.mapSize.set(size || 1, size || 1);
    }
  }

  update(f: EnvFrame): void {
    if (f.quality !== this.quality) this.setQuality(f.quality);
    this.t += f.dt;
    const p = this.params = lightParams(f.dayNightOn ? f.hour : 12);
    const wo = f.weatherOn ? weatherOverlay(f.weather) : { rgb: [0.7, 0.75, 0.8] as [number, number, number], a: 0 };
    // sun / hemisphere
    this.sun.color.setRGB(p.sunColor[0], p.sunColor[1], p.sunColor[2]);
    const overcast = 1 - Math.min(0.6, wo.a * 1.2);
    this.sun.intensity = p.sunIntensity * overcast;
    this.hemi.color.setRGB(p.skyColor[0], p.skyColor[1], p.skyColor[2]);
    this.hemi.groundColor.setRGB(p.groundColor[0], p.groundColor[1], p.groundColor[2]);
    this.hemi.intensity = p.hemiIntensity * (0.8 + 0.2 * overcast);
    const lv = 0.45 + 0.55 * p.elevation * overcast;
    (waterTint.value as Color).setRGB(lv * (0.8 + 0.2 * p.sunColor[0]), lv * (0.8 + 0.2 * p.sunColor[1]), lv * (0.8 + 0.2 * p.sunColor[2]));
    waterSparkle.value = p.elevation * overcast;
    nightGlow.value = p.night;
    this.poolStrength.value = Math.min(1, p.night * 1.1) * 0.85;
    // sun placement + fitted shadow frustum (texel-snapped so the shadow does not shimmer while panning)
    const ext = Math.max(8, Math.hypot(f.hw, f.hh * 2) * 0.75);
    const tx = f.tx, tz = f.tz;
    const texel = size2(ext, this.shadowSize);
    const sx = Math.round(tx / texel) * texel, sz = Math.round(tz / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + p.dir[0] * 200, p.dir[1] * 200, sz + p.dir[2] * 200);
    const sc = this.sun.shadow.camera;
    if (sc.right !== ext) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 600; sc.updateProjectionMatrix(); }
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
    const shadowsOn = this.shadowSize > 0 && p.elevation > 0.06;
    this.sun.castShadow = shadowsOn; this.stats.shadows = shadowsOn;
    // sky + grade/fog overlay
    (this.skyTop.value as Color).setRGB(...lin(p.skyTop)); (this.skyBot.value as Color).setRGB(...lin(p.skyBottom));
    // blend in sRGB (the framebuffer blend is non-linear), then hand the result to the uniform as linear light
    const ga = f.dayNightOn ? p.gradeAlpha : 0, g8 = p.gradeRgb;
    const a = 1 - (1 - ga) * (1 - wo.a), k = a > 0 ? 1 / a : 0;
    const mixS = (i: number): number => (g8[i] * ga * (1 - wo.a) + wo.rgb[i] * 255 * wo.a) * k;
    (this.gradeCol.value as Color).setRGB(...lin([mixS(0), mixS(1), mixS(2)]));
    this.gradeA.value = a; this.grade.visible = a > 0.002;
    this.updatePools(f);
    this.updateWeather(f);
  }

  private updatePools(f: EnvFrame): void {
    const on = f.dayNightOn && this.params.night > 0.1 && f.map;
    this.pools.visible = !!on;
    if (!on) return;
    const key = [f.range.x0, f.range.y0, f.range.x1, f.range.y1].join(',');
    if (key === this.poolKey && f.tick - this.poolFrame < 600 && f.tick >= this.poolFrame) return;
    this.poolKey = key; this.poolFrame = f.tick;
    const { map, hs, range } = f;
    let n = 0;
    const o = this.o3;
    for (let y = Math.max(0, range.y0 - 1); y <= Math.min(map.height - 1, range.y1 + 1) && n < POOL_MAX; y++) {
      for (let x = Math.max(0, range.x0 - 1); x <= Math.min(map.width - 1, range.x1 + 1) && n < POOL_MAX; x++) {
        const t = map.tiles[y * map.width + x];
        if (!t || !t.road) continue;
        const pl: any = resolveParallelPolePlacement(map, x, y);
        if (!pl) continue;
        const h = hs.surfaceH(pl.px, pl.py, null) * VSCALE + 0.04;
        o.position.set(pl.px, h, pl.py); o.scale.set(1.5, 1, 1.5); o.updateMatrix();
        this.pools.setMatrixAt(n++, o.matrix);
      }
    }
    this.pools.count = n; this.pools.instanceMatrix.needsUpdate = true; this.stats.pools = n;
  }

  private updateWeather(f: EnvFrame): void {
    const w = f.weatherOn ? f.weather : null;
    const kind = w?.kind, k = w ? Math.max(0, Math.min(1, (w.intensity ?? 0.5) * (w.fade ?? 1))) : 0;
    const nRain = kind === 'rain' ? Math.round(RAIN_MAX * (0.25 + 0.75 * k)) : 0;
    const nSnow = kind === 'snow' ? Math.round(SNOW_MAX * (0.25 + 0.75 * k)) : 0;
    this.rain.count = nRain; this.snow.count = nSnow; this.stats.particles = nRain + nSnow;
    if (!nRain && !nSnow) return;
    const R = Math.max(f.hw * 1.3, f.hh * 2.6) + 4, top = R * 0.55, sc = Math.max(1, R / 30);
    const m4 = this.m4, t = this.t;
    const place = (mesh: InstancedMesh, n: number, speed: number, sway: number, sx: number, sy: number): void => {
      const arr = mesh.instanceMatrix.array as Float32Array;
      for (let i = 0; i < n; i++) {
        const a = hashf(i * 3 + 1), b = hashf(i * 3 + 2), c = hashf(i * 3 + 3);
        const y = top - ((c * top + t * speed * sc) % top);
        const x = f.tx + (a * 2 - 1) * R + Math.sin(t * 1.3 + i) * sway * sc;
        const z = f.tz + (b * 2 - 1) * R + Math.cos(t * 1.1 + i * 0.7) * sway * sc;
        m4.makeScale(sx * sc, sy * sc, sx * sc); const e = m4.elements; e[12] = x; e[13] = y; e[14] = z;
        arr.set(e, i * 16);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    if (nRain) place(this.rain, nRain, 55, 0, 1, 1);
    if (nSnow) place(this.snow, nSnow, 5, 0.6, 1, 1);
  }

  /** Flag shadow casters/receivers in the scene (cheap; call every ~30 frames). */
  syncShadowFlags(root: Object3D, frame: number): void {
    // every draw (the frame counter only advances on real draws, and chunk meshes appear at any time); a few hundred meshes: negligible
    this.flagFrame = frame;
    const on = this.shadowSize > 0;
    root.traverse((o: any) => {
      if (!o.isMesh || o === this.bg || o === this.grade || o === this.pools || o === this.rain || o === this.snow) return;
      if (o.material?.userData?.worldRole === 'water') { o.castShadow = false; o.receiveShadow = false; return; }
      o.receiveShadow = on && !o.userData.noReceive;
      o.castShadow = on && !!o.isInstancedMesh && !o.userData.noCast;
    });
  }
}

function size2(ext: number, size: number): number { return size > 0 ? (2 * ext) / size : 1; }
function hashf(i: number): number { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function lin(c: ArrayLike<number>): [number, number, number] {
  const f = (v: number): number => { v = Math.max(0, Math.min(255, v)) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return [f(c[0]), f(c[1]), f(c[2])];
}
