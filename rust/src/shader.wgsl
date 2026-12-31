struct CameraUniform {
  view_proj: mat4x4<f32>,
}

struct QuadUniform {
  // x, y, width, height in stack pixel coordinates
  rect: vec4<f32>,
  // u0, v0, u1, v1 inside the bound texture
  uv_rect: vec4<f32>,
  // rgb = tint color, a = tint strength (0.0..1.0)
  tint: vec4<f32>,
  // x = opacity, y = is_blueprint (1.0 draws procedural calibrated grid), z = stack_width, w = stack_height
  params: vec4<f32>,
}

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

@group(1) @binding(0)
var<uniform> quad: QuadUniform;

@group(1) @binding(1)
var layer_tex: texture_2d<f32>;

@group(1) @binding(2)
var layer_sampler: sampler;

struct VsOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) stack_pos: vec2<f32>,
}

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0),
    vec2<f32>(1.0, 0.0),
    vec2<f32>(0.0, 1.0),
    vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 0.0),
    vec2<f32>(1.0, 1.0)
  );
  let c = corners[vid];
  let world_xy = quad.rect.xy + c * quad.rect.zw;
  var out: VsOut;
  out.clip_pos = camera.view_proj * vec4<f32>(world_xy, 0.0, 1.0);
  out.uv = mix(quad.uv_rect.xy, quad.uv_rect.zw, c);
  out.stack_pos = world_xy;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  // Procedural blueprint grid background (zero texture overhead, sharp at every zoom)
  if (quad.params.y > 0.5) {
    let base = vec3<f32>(0.059, 0.086, 0.137);
    let minor_step = max(16.0, quad.params.z / 32.0);
    let major_step = minor_step * 4.0;
    let mnx = abs(fract(in.stack_pos.x / minor_step + 0.5) - 0.5) * minor_step;
    let mny = abs(fract(in.stack_pos.y / minor_step + 0.5) - 0.5) * minor_step;
    let mjx = abs(fract(in.stack_pos.x / major_step + 0.5) - 0.5) * major_step;
    let mjy = abs(fract(in.stack_pos.y / major_step + 0.5) - 0.5) * major_step;
    let line_w = max(1.0, fwidth(in.stack_pos.x) * 1.15);
    let minor_grid = 1.0 - smoothstep(0.0, line_w, min(mnx, mny));
    let major_grid = 1.0 - smoothstep(0.0, line_w * 1.25, min(mjx, mjy));
    let border_d = min(
      min(in.stack_pos.x, quad.params.z - in.stack_pos.x),
      min(in.stack_pos.y, quad.params.w - in.stack_pos.y)
    );
    let border = 1.0 - smoothstep(0.0, line_w * 2.0, border_d);
    let origin_d = min(abs(in.stack_pos.x), abs(in.stack_pos.y));
    let origin_line = 1.0 - smoothstep(0.0, line_w * 2.2, origin_d);
    let accent = vec3<f32>(0.220, 0.741, 0.973);
    var col = mix(base, accent, minor_grid * 0.07);
    col = mix(col, accent, major_grid * 0.16);
    col = mix(col, accent, border * 0.44);
    col = mix(col, accent, origin_line * 0.65);
    return vec4<f32>(col, 1.0);
  }

  let sample_col = textureSample(layer_tex, layer_sampler, in.uv);
  let alpha = sample_col.a * quad.params.x;
  if (alpha <= 0.001) {
    discard;
  }

  // Apply tint via luminance-preserving color blend
  let tint_strength = quad.tint.a;
  var rgb = sample_col.rgb;
  if (tint_strength > 0.001) {
    let lum = dot(rgb, vec3<f32>(0.299, 0.587, 0.114));
    let tinted = mix(rgb, quad.tint.rgb * (0.25 + 0.95 * lum), tint_strength);
    rgb = tinted;
  }

  return vec4<f32>(rgb, alpha);
}
