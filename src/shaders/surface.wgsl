// render pass for the tessellated NURBS surface, lit with the normals from the compute pass

struct Camera {
  viewProjection : mat4x4f,
  eye            : vec4f, // w = 1: position (perspective); w = 0: direction to the camera (orthographic)
  viewport       : vec4f,
};

@group(0) @binding(0) var<uniform> camera : Camera;
// per surface: its colour (violet for the learner, orange for the target) and where it is drawn. The model
// matrix moves the drawing only (the Hand-in animation: slide together, then the best fit); it is a turn
// plus a move, so it turns the normals the same way
// explain and influence: two regions of the parameter square tinted on the surface, the Explanation's
// (hatched) and the selected point's influence (cyan). Each is (u0, u1, v0, v1), empty when u0 > u1, and
// the (u, v) where the point pulls hardest; the tint follows a bump that is 0 at the region's border and
// 1 at that peak, like the point's basis function
struct Region {
  rect : vec4f,
  peak : vec4f,
};
struct Surface {
  color     : vec4f,
  model     : mat4x4f,
  explain   : Region,
  influence : Region,
};
@group(0) @binding(1) var<uniform> surface : Surface;

struct VertexOut {
  @builtin(position) position : vec4f,
  @location(0) world : vec3f,
  @location(1) normal : vec3f,
  @location(2) uv : vec2f, // parameters of the surface point (tessellate.wgsl puts them in the 4th components)
};

// direction from p to the camera: the same for every point when the camera is orthographic
fn toCamera(p : vec3f) -> vec3f {
  if (camera.eye.w == 0.0) { return normalize(camera.eye.xyz); }
  return normalize(camera.eye.xyz - p);
}

fn surfaceVertex(position : vec4f, normal : vec4f) -> VertexOut {
  var out : VertexOut;
  let world = (surface.model * vec4f(position.xyz, 1.0)).xyz;
  out.position = camera.viewProjection * vec4f(world, 1.0);
  out.world = world;
  out.normal = (surface.model * vec4f(normal.xyz, 0.0)).xyz;
  out.uv = vec2f(position.w, normal.w);
  return out;
}

@vertex
fn vs_main(@location(0) position : vec4f, @location(1) normal : vec4f) -> VertexOut {
  return surfaceVertex(position, normal);
}

@vertex
fn vs_wire(@location(0) position : vec4f, @location(1) normal : vec4f) -> VertexOut {
  var out = surfaceVertex(position, normal);
  out.position.z = max(0.0, out.position.z - 0.00001 * out.position.w);
  return out;
}

// lighting for a surface colour: a lamp on the camera, a bit from above
fn lit(in : VertexOut, base : vec3f) -> vec4f {
  return litAt(in.world, in.normal, base);
}

fn litAt(world : vec3f, normal : vec3f, base : vec3f) -> vec4f {
  // interpolation between the vertices shortens the normal: make it length 1 again
  var n = normalize(normal);
  let toEye = toCamera(world);
  if (dot(n, toEye) < 0.0) { n = -n; } // lit from both sides

  // light near the camera, a bit from above (like a lamp on the camera)
  let light = normalize(toEye + vec3f(0.3, 0.3, 0.6));
  let diffuse = max(dot(n, light), 0.0);

  // small highlight (Blinn-Phong): makes bumps and dents easier to see
  let halfway = normalize(light + toEye);
  let specular = 0.25 * pow(max(dot(n, halfway), 0.0), 40.0);

  return vec4f(base * (0.3 + 0.7 * diffuse) + specular, 1.0);
}

// 0 at a and c, 1 at the peak b, smooth in between (one side is empty when b is at the border)
fn bump(t : f32, a : f32, b : f32, c : f32) -> f32 {
  if (t < a || t > c) { return 0.0; }
  if (t <= b) { return select(1.0, smoothstep(0.0, 1.0, (t - a) / (b - a)), b > a); }
  return select(1.0, smoothstep(0.0, 1.0, (c - t) / (c - b)), c > b);
}

// x: the bump (how strongly the point pulls here), y: the rim along the region's border (a few pixels wide),
// z: 1 inside the region
fn regionTint(uv : vec2f, r : Region, width : vec2f) -> vec3f {
  let q = r.rect;
  if (q.x > q.y || uv.x < q.x || uv.x > q.y || uv.y < q.z || uv.y > q.w) { return vec3f(0.0); }
  let strength = bump(uv.x, q.x, r.peak.x, q.y) * bump(uv.y, q.z, r.peak.y, q.w);
  let edge = min(min((uv.x - q.x) / width.x, (q.y - uv.x) / width.x), min((uv.y - q.z) / width.y, (q.w - uv.y) / width.y));
  return vec3f(strength, 1.0 - smoothstep(1.0, 2.5, edge), 1.0);
}

const EXPLAIN_COLOR : vec3f = vec3f(1.0, 0.95, 0.7);
const INFLUENCE_COLOR : vec3f = vec3f(0.3, 0.85, 0.95);

// width: fwidth(uv), taken by the caller in uniform control flow (before the heatmap's search loop);
// pixel: the fragment's position on the screen, for the hatching
fn withRegions(uv : vec2f, fw : vec2f, pixel : vec2f, base : vec3f) -> vec3f {
  let width = max(fw, vec2f(1e-6));
  var c = base;
  let i = regionTint(uv, surface.influence, width);
  c = mix(c, INFLUENCE_COLOR, min(1.0, 0.3 * i.z + 0.5 * i.x + 0.6 * i.y));
  let e = regionTint(uv, surface.explain, width);
  let stripe = select(0.0, 1.0, fract((pixel.x + pixel.y) / 10.0) < 0.45);
  c = mix(c, EXPLAIN_COLOR, (0.25 + 0.6 * e.x) * stripe * e.z + 0.8 * e.y);
  return c;
}

@fragment
fn fs_main(in : VertexOut) -> @location(0) vec4f {
  let fw = fwidth(in.uv);
  return lit(in, withRegions(in.uv, fw, in.position.xy, surface.color.rgb));
}

@fragment
fn fs_wire() -> @location(0) vec4f {
  return vec4f(0.06, 0.08, 0.12, 0.28);
}

// the Target lying over the Learner surface during the Hand-in animation: see-through, so both show
const GHOST_ALPHA : f32 = 0.45;

@fragment
fn fs_ghost(in : VertexOut) -> @location(0) vec4f {
  return vec4f(lit(in, surface.color.rgb).rgb, GHOST_ALPHA);
}

// ---------------------------------------------------------
// Heatmap (second pipeline, fragment entry fs_heat): how far the Learner surface is from the Target here.
// The error pass measured the distance at the samples of the error grid; this interpolates it at (u, v).
// The error grid is not uniform (it contains the knots), so the cell is found by binary search
// ---------------------------------------------------------

struct Heat {
  resU : u32,
  resV : u32,
  cold : f32, // distances up to here (τ) keep the surface colour
  hot  : f32, // from here on (the 1★ limit) full red
};

@group(1) @binding(0) var<uniform> heat : Heat;
@group(1) @binding(1) var<storage, read> heatSamples : array<f32>;   // u values, then v values
@group(1) @binding(2) var<storage, read> heatDistances : array<f32>; // per sample, index j * resU + i

// the cell [k, k + 1] of the n sample values starting at off that contains t, and where t lies in it (0 ... 1)
fn findCell(t : f32, off : u32, n : u32) -> vec2f {
  var lo = 0u;
  var hi = n - 1u;
  while (hi - lo > 1u) {
    let mid = (lo + hi) / 2u;
    if (heatSamples[off + mid] <= t) { lo = mid; } else { hi = mid; }
  }
  let a = heatSamples[off + lo];
  let b = heatSamples[off + lo + 1u];
  return vec2f(f32(lo), clamp((t - a) / max(b - a, 1e-7), 0.0, 1.0));
}

fn heatDistance(uv : vec2f) -> f32 {
  let cu = findCell(uv.x, 0u, heat.resU);
  let cv = findCell(uv.y, heat.resU, heat.resV);
  let i = u32(cu.x);
  let j = u32(cv.x);
  let at = j * heat.resU + i;
  let d00 = heatDistances[at];
  let d10 = heatDistances[at + 1u];
  let d01 = heatDistances[at + heat.resU];
  let d11 = heatDistances[at + heat.resU + 1u];
  return mix(mix(d00, d10, cu.y), mix(d01, d11, cu.y), cv.y);
}

// 0 = within τ (the surface colour), 0.5 = yellow, 1 = red at the 1★ limit; log scale like the Match meter
fn heatColor(d : f32, base : vec3f) -> vec3f {
  let t = clamp(log(max(d, heat.cold) / heat.cold) / log(heat.hot / heat.cold), 0.0, 1.0);
  let yellow = vec3f(0.98, 0.82, 0.25);
  let red = vec3f(0.92, 0.22, 0.18);
  if (t < 0.5) { return mix(base, yellow, t * 2.0); }
  return mix(yellow, red, t * 2.0 - 1.0);
}

@fragment
fn fs_heat(in : VertexOut) -> @location(0) vec4f {
  let fw = fwidth(in.uv);
  return lit(in, withRegions(in.uv, fw, in.position.xy, heatColor(heatDistance(in.uv), surface.color.rgb)));
}

// ---------------------------------------------------------
// Zebra stripes (fs_zebra): the surface reflects a pattern of parallel stripes, as in CAD tools. Where the
// surface is smooth (C²) the stripes run smoothly; where only its curvature jumps (C¹, a knot inserted twice in
// a cubic) they bend sharply; at a crease (C⁰, three times) they break. They are reflections, so they move when
// the view turns. Light stripes take a little of the surface's own colour, so the two surfaces stay apart
// ---------------------------------------------------------

const ZEBRA_STRIPES : f32 = 9.0;                          // stripes across the reflected directions
const ZEBRA_AXIS : vec3f = vec3f(0.6, 0.8, 0.0);          // the stripes are planes across this direction
const ZEBRA_DARK : vec3f = vec3f(0.08, 0.09, 0.12);
const ZEBRA_LIGHT : vec3f = vec3f(0.95, 0.96, 0.98);

@fragment
fn fs_zebra(in : VertexOut) -> @location(0) vec4f {
  var n = normalize(in.normal);
  let toEye = toCamera(in.world);
  if (dot(n, toEye) < 0.0) { n = -n; }
  let r = reflect(-toEye, n);                              // the direction this point reflects
  let x = ZEBRA_STRIPES * dot(r, ZEBRA_AXIS);
  let w = fwidth(x);                                       // smooth stripe edges, about one pixel wide
  let stripe = clamp(0.5 + 0.5 * sin(6.2831853 * x) / max(6.2831853 * w, 0.3), 0.0, 1.0);
  let light = mix(ZEBRA_LIGHT, surface.color.rgb, 0.3);
  let base = mix(ZEBRA_DARK, light, stripe);
  // a little shading keeps the shape readable
  let shade = 0.8 + 0.2 * max(dot(n, toEye), 0.0);
  return vec4f(base * shade, 1.0);
}

// ---------------------------------------------------------
// The ghost (vs_before, fs_before): the Learner surface as it was before the current change, so the learner sees
// what a move or a weight changed. It is the same Layout on the same render grid, so vertex k of the ghost and
// vertex k of the current surface belong to the same (u, v): where they lie on top of each other, nothing changed
// and the ghost is left out. A translucent fill alone has no edges and gets lost among the heatmap's colours, so
// the ghost is mainly drawn as lines, light with a thin dark edge so they show on light and dark colours alike:
// the border of the changed region, its silhouette (where the old surface turns away from the viewer) and a few
// contour lines of the old surface (constant u or v) that draw its shape, with only a faint fill between them.
// Two pipelines: the part in front of the current surface, and a fainter one for the part behind it (BEHIND = 1)
// ---------------------------------------------------------

override BEHIND : u32 = 0;
const MOVED_MIN : f32 = 0.002;      // closer than this (scene units; a Level is about 2 wide) counts as unchanged
const GHOST_FILL : f32 = 0.15;      // the fill between the lines
const GHOST_OUTLINE_PX : f32 = 2.0; // border and silhouette, width in pixels
const GHOST_CONTOUR_PX : f32 = 1.3; // contour lines
const GHOST_CONTOURS : f32 = 10.0;  // contour lines per unit of u and of v
const GHOST_CONTOUR : f32 = 0.7;    // contour lines are a bit weaker than the outline
const GHOST_BEHIND : f32 = 0.5;     // behind the current surface everything is this much weaker
const GHOST_LIGHT : vec3f = vec3f(0.95, 0.96, 0.98);
const GHOST_DARK : vec3f = vec3f(0.08, 0.09, 0.12);

struct BeforeOut {
  @builtin(position) position : vec4f,
  @location(0) world : vec3f,
  @location(1) normal : vec3f,
  @location(2) moved : f32, // how far this surface point moved since the ghost was taken
  @location(3) uv : vec2f,
};

@vertex
fn vs_before(@location(0) position : vec4f, @location(1) normal : vec4f, @location(2) current : vec4f) -> BeforeOut {
  let v = surfaceVertex(position, normal);
  var out : BeforeOut;
  out.position = v.position;
  out.world = v.world;
  out.normal = v.normal;
  out.moved = distance(position.xyz, current.xyz);
  out.uv = v.uv;
  return out;
}

// 1 on a line where f crosses 0, px pixels wide on the screen, smooth at its edges (w: fwidth(f))
fn lineAt(f : f32, w : f32, px : f32) -> f32 {
  let d = abs(f) / max(w, 1e-7);
  return 1.0 - smoothstep(0.5 * px - 0.5, 0.5 * px + 0.5, d);
}

// a line and its dark edge: x = the light core, y = core and edge together (1 px wider on each side)
fn edgedLine(f : f32, w : f32, px : f32) -> vec2f {
  return vec2f(lineAt(f, w, px), lineAt(f, w, px + 2.0));
}

// surface.color.a: how strongly the ghost shows now, 0 … 1 (it fades out after the change)
@fragment
fn fs_before(in : BeforeOut) -> @location(0) vec4f {
  // derivatives first, in uniform control flow
  let facing = dot(normalize(in.normal), toCamera(in.world)); // 0 on the silhouette
  let facingWidth = fwidth(facing);
  let edge = in.moved - 2.0 * MOVED_MIN;                      // 0 on the border of the changed region
  let edgeWidth = fwidth(in.moved);
  let grid = in.uv * GHOST_CONTOURS;
  let gridWidth = fwidth(grid);

  let changed = smoothstep(MOVED_MIN, 4.0 * MOVED_MIN, in.moved);
  let border = edgedLine(edge, edgeWidth, GHOST_OUTLINE_PX);
  let silhouette = edgedLine(facing, facingWidth, GHOST_OUTLINE_PX) * changed;
  let gu = edgedLine(fract(grid.x + 0.5) - 0.5, gridWidth.x, GHOST_CONTOUR_PX);
  let gv = edgedLine(fract(grid.y + 0.5) - 0.5, gridWidth.y, GHOST_CONTOUR_PX);
  let contour = max(gu, gv) * changed * GHOST_CONTOUR;
  let line = max(max(border, silhouette), contour); // x: light core, y: core with its dark edge

  let strength = surface.color.a * select(1.0, GHOST_BEHIND, BEHIND == 1u);
  let fill = GHOST_FILL * changed;
  let alpha = strength * max(fill, line.y);
  if (alpha < 0.005) { discard; }
  let shaded = litAt(in.world, in.normal, surface.color.rgb).rgb;
  let lineColor = mix(GHOST_DARK, GHOST_LIGHT, line.x / max(line.y, 1e-4));
  return vec4f(mix(shaded, lineColor, min(1.0, line.y / max(fill, line.y))), alpha);
}