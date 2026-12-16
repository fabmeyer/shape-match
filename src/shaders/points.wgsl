// control points as round dots of constant pixel size
// one instance per control point, 6 vertices (two triangles) per instance
// also used for the marker of the surface point S(u, v)

struct Camera {
  viewProjection : mat4x4f,
  eye            : vec4f,
  viewport       : vec4f, // width, height in pixels
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<storage, read> controlPoints : array<vec4f>; // (wx, wy, wz, w)
@group(0) @binding(2) var<storage, read> flags : array<u32>;           // one per point, set in main.ts

const SELECTED : u32 = 1u; // part of the selection
const ACTIVE   : u32 = 2u; // influences the surface at the current (u, v)
const MARKER   : u32 = 4u; // not a control point: the surface point S(u, v)
const WALKER   : u32 = 8u; // not a control point: a walker on a row curve that counts at v
const FAINT    : u32 = 16u; // a walker on a row that does not count at v
const EXPLAIN  : u32 = 32u; // the point of the Explanation
const SURFACE  : u32 = 64u; // not a control point: a Surface point picked in Explore

const RADIUS_PX : f32 = 6.0;
const SELECTED_RADIUS_PX : f32 = 9.0;

struct VertexOut {
  @builtin(position) position : vec4f,
  @location(0) corner : vec2f,
  @location(1) @interpolate(flat) flag : u32,
};

@vertex
fn vs_main(@builtin(vertex_index) vi : u32, @builtin(instance_index) ii : u32) -> VertexOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  let corner = corners[vi];
  let flag = flags[ii];
  let radius = select(RADIUS_PX, SELECTED_RADIUS_PX, (flag & (SELECTED | EXPLAIN)) != 0u);

  let Pw = controlPoints[ii];
  var clip = camera.viewProjection * vec4f(Pw.xyz / Pw.w, 1.0);
  // offset in clip space so the dot has a fixed size in pixels at any distance
  clip = vec4f(clip.xy + corner * radius * 2.0 / camera.viewport.xy * clip.w, clip.zw);

  var out : VertexOut;
  out.position = clip;
  out.corner = corner;
  out.flag = flag;
  return out;
}

@fragment
fn fs_main(in : VertexOut) -> @location(0) vec4f {
  let r = length(in.corner);
  if (r > 1.0) { discard; }

  var fill = vec3f(1.0, 0.6, 0.2);                                         // orange: normal
  if ((in.flag & SELECTED) != 0u) { fill = vec3f(1.0, 0.95, 0.4); }       // yellow: selected
  if ((in.flag & MARKER) != 0u) { fill = vec3f(1.0, 0.25, 0.75); }        // pink: S(u, v)
  if ((in.flag & WALKER) != 0u) { fill = vec3f(0.31, 0.84, 0.54); }       // green: walker
  if ((in.flag & FAINT) != 0u) { fill = vec3f(0.2, 0.42, 0.3); }          // dark green: walker that does not count
  if ((in.flag & SURFACE) != 0u) { fill = vec3f(0.95, 0.95, 1.0); }       // white: Surface point
  if ((in.flag & (SURFACE | SELECTED)) == (SURFACE | SELECTED)) { fill = vec3f(1.0, 0.95, 0.4); } // yellow: selected

  var rimColor = vec3f(0.1);
  if ((in.flag & ACTIVE) != 0u) { rimColor = vec3f(0.3, 0.9, 1.0); }      // cyan ring: active at (u, v)
  if ((in.flag & MARKER) != 0u) { rimColor = vec3f(1.0); }
  if ((in.flag & SURFACE) != 0u) { rimColor = vec3f(1.0, 0.25, 0.75); }   // pink ring: on the surface
  if ((in.flag & EXPLAIN) != 0u) { rimColor = vec3f(1.0, 0.84, 0.2); }       // yellow ring: the Explanation's point

  let rim = smoothstep(0.55, 0.7, r);
  return vec4f(mix(fill, rimColor, rim), 1.0);
}
