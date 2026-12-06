import { describe, expect, it } from 'vitest';
import { quat, vec3 } from 'wgpu-matrix';
import { allTasks } from './target.ts';
import { getPoint } from './controlNet.ts';
import { previewCamera, targetBounds } from './targetPreview.ts';

describe('Target preview', () => {
  it.each(allTasks().map((task) => [task.id, task.target] as const))('fits %s from rotated and straight views', (_, net) => {
    const bounds = targetBounds(net);
    for (const [view, orientation] of [
      ['perspective', quat.fromAxisAngle([1, 0, 0], 0.9)],
      ['top', quat.identity()],
    ] as const) {
      const camera = previewCamera(bounds, orientation, view, Math.PI / 4, 160, 160);
      for (let k = 0; k < net.countU * net.countV; k++) {
        const p = vec3.transformMat4(getPoint(net, k), camera.subarray(0, 16));
        expect(Math.abs(p[0])).toBeLessThan(1);
        expect(Math.abs(p[1])).toBeLessThan(1);
        expect(p[2]).toBeGreaterThanOrEqual(0);
        expect(p[2]).toBeLessThanOrEqual(1);
      }
    }
  });
});
