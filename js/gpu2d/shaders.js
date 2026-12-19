/**
 * WGSL (WebGPU) shader for the 2D-Sprite Isometric WebGPU Renderer.
 * Renders instanced textured quads in world coordinates using the exact Camera.worldToScreen
 * projection so pickTile(), BaseOverlayRenderer labels, and ghosts align pixel-for-pixel.
 *
 * Instance layout (12 floats = 48 bytes per quad):
 *   rect   : vec4<f32>(worldX, worldY, worldW, worldH)
 *   uvRect : vec4<f32>(u0, v0, u1, v1)
 *   tint   : vec4<f32>(r, g, b, a)
 *
 * Uniform layout (12 floats = 48 bytes):
 *   cam       : vec4<f32>(camX, camY, zoom, dpr)
 *   viewport  : vec4<f32>(viewW, viewH, gradeMix, nightEmissive)
 *   gradeTint : vec4<f32>(gradeR, gradeG, gradeB, unused)
 */

export const WGSL_QUAD_SHADER = /* wgsl */ `
struct Uniforms {
  cam: vec4<f32>,
  viewport: vec4<f32>,
  gradeTint: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var s_tex: sampler;
@group(0) @binding(2) var t_tex: texture_2d<f32>;

struct VsIn {
  @builtin(vertex_index) vid: u32,
  @location(0) rect: vec4<f32>,
  @location(1) uvRect: vec4<f32>,
  @location(2) tint: vec4<f32>,
};

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) tint: vec4<f32>,
};

@vertex
fn vs_main(in: VsIn) -> VsOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0),
    vec2<f32>(1.0, 0.0),
    vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 0.0),
    vec2<f32>(1.0, 1.0),
    vec2<f32>(0.0, 1.0)
  );
  let c = corners[in.vid];
  let wx = in.rect.x + c.x * in.rect.z;
  let wy = in.rect.y + c.y * in.rect.w;
  let sx = (wx - u.cam.x) * u.cam.z + u.viewport.x * 0.5;
  let sy = (wy - u.cam.y) * u.cam.z + u.viewport.y * 0.5;
  let nx = (sx / max(1.0, u.viewport.x)) * 2.0 - 1.0;
  let ny = 1.0 - (sy / max(1.0, u.viewport.y)) * 2.0;

  var out: VsOut;
  out.pos = vec4<f32>(nx, ny, 0.0, 1.0);
  out.uv = vec2<f32>(
    mix(in.uvRect.x, in.uvRect.z, c.x),
    mix(in.uvRect.y, in.uvRect.w, c.y)
  );
  out.tint = in.tint;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let texel = textureSample(t_tex, s_tex, in.uv);
  let a = texel.a * in.tint.a;
  if (a < 0.04) {
    discard;
  }
  var rgb = texel.rgb * in.tint.rgb;
  let gMix = clamp(u.viewport.z, 0.0, 1.0);
  if (gMix > 0.001) {
    rgb = mix(rgb, rgb * u.gradeTint.rgb, gMix);
  }
  rgb = floor(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)) * 24.0 + 0.5) / 24.0;
  return vec4<f32>(rgb, a);
}
`;
