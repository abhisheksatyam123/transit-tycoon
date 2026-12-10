/** GPU decals that live outside the chunk meshes: one-way road arrows (static, rebuilt on range/world change) and smoke puffs (per frame while the game runs). */
import { Group, InstancedBufferAttribute, PlaneGeometry, Vector3, MeshBasicNodeMaterial, InstancedMesh, MeshLambertMaterial, type BufferGeometry } from 'three/webgpu';
import { attribute, vec4, uv, length, smoothstep, float } from 'three/tsl';
import { InstancePool, geometryFrom } from './pools.js';
import { composePose, poseOf, newPose, type SegLike } from './vehicleBuffer.js';
import { yawFromAng } from './vehicles/families.js';
import { collectArrows, arrowMesh, type ArrowPlan } from './oneWayPlan.js';
import { fillSmoke, SMOKE_POOL, type SmokeArrays, type View } from './smokePlan.js';
import { TOWARD_CAMERA } from './projection.js';
import { toLinear } from './colors.js';
import type { HeightsLike, MapLike } from './types.js';

const ARROW_RGB = toLinear('#fde047');

export class OneWayArrows {
  pool: InstancePool;
  private plan: ArrowPlan[] = [];
  private sig = -1; private key = ''; private ver = -1; private at = -1e9;
  private pose = newPose();
  count = 0;
  constructor(root: Group) {
    const mat = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.pool = new InstancePool(geometryFrom(arrowMesh()) as BufferGeometry, mat, root, 256, true);
  }
  /** returns true when the instance set changed (the caller must redraw) */
  update(map: MapLike | null, hs: HeightsLike, range: { x0: number; y0: number; x1: number; y1: number }, worldVersion: number, now: number): boolean {
    if (!map) { if (this.count) { this.pool.commit(0); this.count = 0; return true; } return false; }
    const key = range.x0 + ',' + range.y0 + ',' + range.x1 + ',' + range.y1;
    if (key === this.key && worldVersion === this.ver && now - this.at < 1000) return false; // road edits / toggles show within 1 s
    this.key = key; this.ver = worldVersion; this.at = now;
    const n = collectArrows(map.tiles, map.width, map.height, range, this.plan);
    const b = this.pool.buffers(n), p = this.pose, seg: SegLike = { x: 0, y: 0, part: 'bus', ang: 0 };
    for (let i = 0; i < n; i++) {
      const a = this.plan[i];
      seg.x = a.x; seg.y = a.y; seg.ang = a.ang;
      poseOf(seg, hs, 0, p);
      composePose(b.mat, i * 16, p.px, p.py + 0.012, p.pz, yawFromAng(a.ang), p.pitch, 0, 1, 1, 1);
      b.col[i * 3] = ARROW_RGB[0]; b.col[i * 3 + 1] = ARROW_RGB[1]; b.col[i * 3 + 2] = ARROW_RGB[2];
    }
    let sig = n; for (let i = 0; i < n; i++) sig = (sig * 31 + this.plan[i].x * 7 + this.plan[i].y * 13 + this.plan[i].ang) % 1e9;
    const changed = sig !== this.sig;
    this.sig = sig;
    if (changed || n !== this.count) { this.pool.commit(n); this.count = n; }
    return changed;
  }
}

/** Camera-facing soft puffs (steam/chimney/exhaust): one InstancedMesh, depthTest off, drawn after the world and before the colour grade. */
export class SmokePuffs {
  readonly mesh: InstancedMesh;
  private alpha: InstancedBufferAttribute; private col: InstancedBufferAttribute;
  /** instances drawn by the last fill(); GpuRenderer keeps redrawing while > 0 so puffs animate / disappear */
  shown = 0;
  constructor(root: Group) {
    const g = new PlaneGeometry(1, 1);
    g.lookAt(new Vector3(TOWARD_CAMERA[0], TOWARD_CAMERA[1], TOWARD_CAMERA[2]));
    this.alpha = new InstancedBufferAttribute(new Float32Array(SMOKE_POOL), 1);
    this.col = new InstancedBufferAttribute(new Float32Array(SMOKE_POOL * 3), 3);
    g.setAttribute('palpha', this.alpha); g.setAttribute('pcol', this.col);
    const m = new MeshBasicNodeMaterial();
    const r = length(uv().sub(0.5)).mul(2);
    const soft = float(1).sub(smoothstep(0.1, 1.0, r));
    m.colorNode = vec4(attribute('pcol', 'vec3'), attribute('palpha', 'float').mul(soft));
    m.transparent = true; m.depthTest = false; m.depthWrite = false; m.toneMapped = false; m.fog = false;
    this.mesh = new InstancedMesh(g, m, SMOKE_POOL);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 500; this.mesh.count = 0; this.mesh.userData.noCast = true;
    root.add(this.mesh);
  }
  fill(sm: SmokeArrays, view: View | null, shade: number): number {
    const n = fillSmoke(sm, view, shade, this.mesh.instanceMatrix.array as Float32Array, this.alpha.array as Float32Array, this.col.array as Float32Array);
    this.mesh.count = n; this.shown = n;
    this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, n * 16); this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.clearUpdateRanges(); this.alpha.addUpdateRange(0, n); this.alpha.needsUpdate = true;
    this.col.clearUpdateRanges(); this.col.addUpdateRange(0, n * 3); this.col.needsUpdate = true;
    return n;
  }
}
