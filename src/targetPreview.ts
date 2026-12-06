import { mat4, vec3, type Quat } from 'wgpu-matrix';
import { getPoint, type ControlNet, type Point3 } from './controlNet.ts';
import type { ViewName } from './arcball.ts';

export function targetBounds(net: ControlNet): { centre: Point3; radius: number } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < net.countU * net.countV; k++) {
    const p = getPoint(net, k);
    for (let axis = 0; axis < 3; axis++) {
      lo[axis] = Math.min(lo[axis], p[axis]);
      hi[axis] = Math.max(hi[axis], p[axis]);
    }
  }
  return {
    centre: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
    radius: Math.max(0.01, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2),
  };
}

export function previewCamera(bounds: { centre: Point3; radius: number }, orientation: Quat,
  view: ViewName, fovY: number, width: number, height: number): Float32Array {
  const aspect = width / height;
  const halfAngle = Math.atan(Math.tan(fovY / 2) * Math.min(aspect, 1));
  const distance = bounds.radius * 1.15 / Math.sin(halfAngle);
  const back = vec3.transformQuat([0, 0, 1], orientation);
  const up = vec3.transformQuat([0, 1, 0], orientation);
  const eye = vec3.add(bounds.centre, vec3.scale(back, distance));
  const viewMatrix = mat4.lookAt(eye, bounds.centre, up);
  const heightHalf = distance * Math.tan(fovY / 2);
  const projection = view === 'perspective'
    ? mat4.perspective(fovY, aspect, Math.max(0.001, distance - bounds.radius * 1.5), distance + bounds.radius * 1.5)
    : mat4.ortho(-heightHalf * aspect, heightHalf * aspect, -heightHalf, heightHalf, -distance * 2, distance * 2);
  const data = new Float32Array(24);
  data.set(mat4.multiply(projection, viewMatrix), 0);
  data.set(view === 'perspective' ? [eye[0], eye[1], eye[2], 1] : [back[0], back[1], back[2], 0], 16);
  data.set([width, height, 0, 0], 20);
  return data;
}
