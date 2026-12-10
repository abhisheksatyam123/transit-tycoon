/**
 * Shared GPU-world uniforms for other tracks: `nightGlow` is 0 by day .. 1 at night. Mark a material emissive with
 * markEmissive(mat, [r,g,b]) (linear rgb): its emissiveNode becomes colour * nightGlow, so windows/lamps light up at night.
 */
import { uniform, vec3 } from 'three/tsl';
import { Color } from 'three/webgpu';

export const nightGlow = uniform(0);
/** daylight multiplier applied to the (unlit) water material */
export const waterTint = uniform(new Color(1, 1, 1));

export function markEmissive<T>(mat: T, rgb: [number, number, number] = [1, 0.82, 0.5]): T {
  (mat as any).emissiveNode = vec3(rgb[0], rgb[1], rgb[2]).mul(nightGlow);
  (mat as any).needsUpdate = true;
  return mat;
}
