/** Animated water: TSL node material. Vertex colour.r carries bathymetry depth (0 shore .. 1 open), see groundMesh.ts. */
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { vec3, vec4, mix, positionWorld, time, sin, smoothstep, float, vertexColor, uniform } from 'three/tsl';
import { toLinear } from '../colors.js';
import { WATER } from '../../renderer/svg/infrastructure/groundSvg.js';
import { waterTint } from './uniforms.js';

/** 0..1 sparkle strength (sun elevation); set by WorldEnv */
export const waterSparkle = uniform(1);

export function createWaterMaterial(): MeshBasicNodeMaterial {
  const sh = toLinear(WATER.shallow), sh2 = toLinear(WATER.shallow2), dp = toLinear(WATER.deep);
  const m = new MeshBasicNodeMaterial();
  const d = vertexColor().x;
  const p = positionWorld;
  const base = mix(mix(vec3(sh[0], sh[1], sh[2]), vec3(sh2[0], sh2[1], sh2[2]), smoothstep(0.0, 0.5, d)), vec3(dp[0], dp[1], dp[2]), smoothstep(0.3, 1.0, d));
  const w1 = sin(p.x.mul(1.9).add(time.mul(1.1))).mul(sin(p.z.mul(1.4).sub(time.mul(0.8))));
  const w2 = sin(p.x.mul(0.7).sub(p.z.mul(0.9)).add(time.mul(0.6)));
  const shade = float(1).add(w1.mul(0.05)).add(w2.mul(0.035));
  const glint = smoothstep(0.82, 1.0, sin(p.x.mul(11.0).add(p.z.mul(7.0)).add(time.mul(2.6))).mul(sin(p.x.mul(5.0).sub(p.z.mul(9.0)).sub(time.mul(2.1)))));
  const foamBand = smoothstep(0.12, 0.0, d).mul(float(0.75).add(sin(p.x.mul(4.0).add(p.z.mul(3.0)).add(time.mul(1.7))).mul(0.25)));
  let c = base.mul(shade).add(vec3(1, 1, 1).mul(glint.mul(waterSparkle).mul(0.22)));
  c = mix(c, vec3(0.88, 0.95, 0.97), foamBand.mul(0.28));
  m.colorNode = vec4(c.mul(waterTint), 1);
  m.toneMapped = false;
  m.userData.worldRole = 'water';
  return m;
}
