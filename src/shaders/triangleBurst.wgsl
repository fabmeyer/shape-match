struct Camera {
  viewProjection: mat4x4f,
};

struct Burst {
  model: mat4x4f,
  centerTime: vec4f,
  gridRadiusSeed: vec4f,
  color: vec4f,
};

@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<storage, read> positions: array<vec4f>;
@group(0) @binding(2) var<uniform> burst: Burst;

struct TriangleOutput {
  @builtin(position) position: vec4f,
  @location(0) color: vec4f,
  @location(1) barycentric: vec3f,
  @location(2) world: vec3f,
};

fn random(seed: f32) -> f32 {
  return fract(sin(seed * 127.1 + 311.7) * 43758.5453);
}

fn direction(seed: f32) -> vec3f {
  let z = random(seed + 2.0) * 2.0 - 1.0;
  let angle = random(seed + 3.0) * 6.283185;
  let r = sqrt(max(0.0, 1.0 - z * z));
  return vec3f(r * cos(angle), r * sin(angle), z);
}

fn turn(point: vec3f, axis: vec3f, angle: f32) -> vec3f {
  return point * cos(angle) + cross(axis, point) * sin(angle)
    + axis * dot(axis, point) * (1.0 - cos(angle));
}

@vertex
fn triangleVs(@builtin(vertex_index) vertexIndex: u32, @builtin(instance_index) instanceIndex: u32) -> TriangleOutput {
  let t = clamp(burst.centerTime.w, 0.0, 1.0);
  let radius = burst.gridRadiusSeed.z;
  let origin = burst.centerTime.xyz;
  let seed = f32(instanceIndex) + 171.0 * burst.gridRadiusSeed.w;
  let columns = u32(burst.gridRadiusSeed.x);
  let cell = instanceIndex / 2u;
  let a = cell / (columns - 1u) * columns + cell % (columns - 1u);
  var indices = array<u32, 3>(a, a + 1u, a + columns + 1u);
  if (instanceIndex % 2u == 1u) {
    indices = array<u32, 3>(a, a + columns + 1u, a + columns);
  }
  let p0 = (burst.model * vec4f(positions[indices[0]].xyz, 1.0)).xyz;
  let p1 = (burst.model * vec4f(positions[indices[1]].xyz, 1.0)).xyz;
  let p2 = (burst.model * vec4f(positions[indices[2]].xyz, 1.0)).xyz;
  let center = (p0 + p1 + p2) / 3.0;
  var corners = array<vec3f, 3>(p0, p1, p2);
  let outward = normalize(center - origin + direction(seed) * radius * 0.35 + vec3f(0.0001));
  // A fast launch eases into a long, floating shower instead of leaving an empty screen.
  let flight = 1.0 - exp(-t * 6.0);
  let travel = outward * radius * (2.2 + random(seed + 5.0) * 3.2) * flight;
  let gravity = vec3f(0.0, 0.0, -radius * 1.4 * t * t);
  let spin = turn(corners[vertexIndex] - center, direction(seed + 7.0), t * (8.0 + random(seed) * 12.0));
  let pop = 1.0 + smoothstep(0.0, 0.1, t) * 3.5 * (1.0 - smoothstep(0.7, 1.0, t));
  let world = center + travel + gravity + spin * pop;
  let rainbow = vec3f(random(seed + 20.0), random(seed + 21.0), random(seed + 22.0));
  let color = mix(burst.color.rgb, 0.5 + rainbow * 0.5, smoothstep(0.02, 0.18, t) * 0.85);

  var output: TriangleOutput;
  output.barycentric = vec3f(0.0);
  output.barycentric[vertexIndex] = 1.0;
  output.color = vec4f(color, 1.0 - smoothstep(0.72, 1.0, t));
  output.world = world;
  output.position = camera.viewProjection * vec4f(world, 1.0);
  return output;
}

@fragment
fn triangleFs(input: TriangleOutput) -> @location(0) vec4f {
  let crossNormal = cross(dpdx(input.world), dpdy(input.world));
  let normal = crossNormal / max(length(crossNormal), 0.00001);
  let light = 0.7 + 0.3 * abs(dot(normal, normalize(vec3f(0.3, -0.5, 1.0))));
  let edgeDistance = min(input.barycentric.x, min(input.barycentric.y, input.barycentric.z));
  let edge = smoothstep(0.0, 0.09, edgeDistance);
  let shaded = input.color.rgb * light * mix(0.65, 1.0, edge);
  return vec4f(shaded, input.color.a);
}
