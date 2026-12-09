// three arrows at the selection: red = x, green = y, blue = z
// 6 instances of 9 vertices each: a quad (shaft) and a triangle (head). Instances 0-2 are a dark outline,
// a little wider and longer, drawn first; instances 3-5 are the coloured arrows on top. The outline keeps
// every arrow visible on any surface colour (WCAG 1.4.11: 3:1 against what is next to it).
// built in screen space, so the arrows have a constant thickness in pixels

struct Camera {
  viewProjection : mat4x4f,
  eye            : vec4f,
  viewport       : vec4f, // width, height in pixels
};

struct Gizmo {
  origin : vec3f, // centre of the selection
  size   : f32,   // arrow length in world units
  axis   : i32,   // highlighted arrow (0 = x, 1 = y, 2 = z), -1 = none
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> gizmo : Gizmo;

const SHAFT_PX   : f32 = 2.5; // half width of the shaft
const HEAD_PX    : f32 = 7.0; // half width of the head
const OUTLINE_PX : f32 = 1.5; // width of the dark outline
const OUTLINE    : vec3f = vec3f(0.07, 0.075, 0.09);

struct VertexOut {
  @builtin(position) position : vec4f,
  @location(0) color : vec3f,
};

@vertex
fn vs_main(@builtin(vertex_index) vi : u32, @builtin(instance_index) instance : u32) -> VertexOut {
  var axes = array<vec3f, 3>(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0));
  var colors = array<vec3f, 3>(vec3f(0.92, 0.22, 0.2), vec3f(0.25, 0.8, 0.3), vec3f(0.35, 0.62, 1.0));
  let ii = instance % 3u;
  let outline = instance < 3u;
  let grow = select(0.0, OUTLINE_PX, outline); // the outline is this much wider on every side

  let a = camera.viewProjection * vec4f(gizmo.origin, 1.0);
  let b = camera.viewProjection * vec4f(gizmo.origin + axes[ii] * gizmo.size, 1.0);

  var out : VertexOut;
  out.color = colors[ii];
  if (i32(ii) == gizmo.axis) { out.color = mix(out.color, vec3f(1.0), 0.55); }
  if (outline) { out.color = OUTLINE; }

  // an end behind the camera: move the arrow off screen
  if (a.w <= 0.0 || b.w <= 0.0) {
    out.position = vec4f(2.0, 2.0, 2.0, 1.0);
    return out;
  }

  // both ends in pixels, relative to the screen centre
  let halfSize = camera.viewport.xy * 0.5;
  let p0 = a.xy / a.w * halfSize;
  let p1 = b.xy / b.w * halfSize;
  let along = normalize(p1 - p0 + vec2f(1e-6)); // direction of the arrow on screen, in pixels
  let side = vec2f(-along.y, along.x);
  let start = p0 - along * grow;
  let neck = mix(p0, p1, 0.75) - along * grow;   // where the shaft ends and the head starts
  let tip = p1 + along * grow * 2.5;               // the head's point needs more to stay outlined
  let shaft = SHAFT_PX + grow;
  let head = HEAD_PX + grow * 1.8;

  var corners = array<vec2f, 9>(
    start - side * shaft, start + side * shaft, neck + side * shaft, // shaft
    start - side * shaft, neck + side * shaft, neck - side * shaft,
    neck - side * head, neck + side * head, tip,                     // head
  );
  out.position = vec4f(corners[vi] / halfSize, 0.0, 1.0);
  return out;
}

@fragment
fn fs_main(in : VertexOut) -> @location(0) vec4f {
  return vec4f(in.color, 1.0);
}
