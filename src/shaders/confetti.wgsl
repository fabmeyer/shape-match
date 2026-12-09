struct Particle {
  positionAndWidth: vec4f,
  rotationAndHeight: vec4f,
  color: vec4f,
};

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) color: vec4f,
};

@group(0) @binding(0) var<storage, read> particles: array<Particle>;

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32, @builtin(instance_index) instanceIndex: u32) -> VertexOutput {
  var quad = array<vec2f, 6>(
    vec2f(-0.5, -0.5),
    vec2f(0.5, -0.5),
    vec2f(0.5, 0.5),
    vec2f(-0.5, -0.5),
    vec2f(0.5, 0.5),
    vec2f(-0.5, 0.5)
  );

  let p = particles[instanceIndex];
  let local = vec3f(
    quad[vertexIndex].x * p.positionAndWidth.w,
    quad[vertexIndex].y * p.rotationAndHeight.w,
    0.0
  );
  let r = p.rotationAndHeight.xyz;
  let cx = cos(r.x); let sx = sin(r.x);
  let cy = cos(r.y); let sy = sin(r.y);
  let cz = cos(r.z); let sz = sin(r.z);

  var world = vec3f(
    local.x * cy + local.z * sy,
    local.y,
    -local.x * sy + local.z * cy
  );
  world = vec3f(
    world.x * cz - world.y * sz,
    world.x * sz + world.y * cz,
    world.z
  );
  world = vec3f(
    world.x,
    world.y * cx - world.z * sx,
    world.y * sx + world.z * cx
  );

  let pos = p.positionAndWidth.xyz + world;
  var output: VertexOutput;
  output.position = vec4f(pos.x, pos.y, pos.z, 1.0);
  output.color = p.color;
  return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  return input.color;
}
