import { beforeAll, describe, expect, it } from 'vitest';
import { mat4 } from 'wgpu-matrix';
import { flatControlNet } from './controlNet.ts';
import { shiftedPoints, TARGET_OFFSET } from './target.ts';
import { createTessellatePipeline, SurfaceGrid } from './surfaceGrid.ts';
import { requestTestDevice } from './gpuTesting.ts';
import { showModels, BURST_MS } from './matchShow.ts';
import { TriangleBurst } from './triangleBurst.ts';

let device: GPUDevice;
beforeAll(async () => { device = await requestTestDevice(); });

describe('the Hand-in triangle blast', () => {
  it('starts on both overlapping render grids, expands widely, and remains visible until the end', async () => {
    device.pushErrorScope('validation');
    const net = flatControlNet();
    const tessellate = createTessellatePipeline(device);
    const learner = new SurfaceGrid(device, tessellate, net, 9);
    const target = new SurfaceGrid(device, tessellate, net, 12, { points: shiftedPoints(net, TARGET_OFFSET) });
    const camera = device.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const cameraData = new Float32Array(24);
    cameraData.set(mat4.multiply(
      mat4.ortho(-7, 7, -7, 7, 0.1, 100),
      mat4.lookAt([0, 0, 12], [0, 0, 0], [0, 1, 0]),
    ));
    cameraData.set([0, 0, 12, 1], 16);
    device.queue.writeBuffer(camera, 0, cameraData);
    const models = showModels(1, 1, undefined, TARGET_OFFSET);
    const burst = new TriangleBurst(device, 'rgba8unorm', camera, [
      { grid: learner, model: models.learner, color: [0.45, 0.55, 0.75] },
      { grid: target, model: models.target, color: [0.85, 0.58, 0.38] },
    ], [TARGET_OFFSET / 2, 0, 0], Math.SQRT2);
    const color = device.createTexture({
      size: [256, 256], format: 'rgba8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    const depth = device.createTexture({
      size: [256, 256], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const pixels = device.createBuffer({
      size: 256 * 256 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const render = async (ms: number) => {
      burst.update(ms);
      const encoder = device.createCommandEncoder();
      const compute = encoder.beginComputePass();
      learner.tessellate(compute);
      target.tessellate(compute);
      compute.end();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: color.createView(), loadOp: 'clear', storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
        }],
        depthStencilAttachment: {
          view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store',
        },
      });
      burst.draw(pass);
      pass.end();
      encoder.copyTextureToBuffer({ texture: color }, { buffer: pixels, bytesPerRow: 1024 }, [256, 256]);
      device.queue.submit([encoder.finish()]);
      await pixels.mapAsync(GPUMapMode.READ);
      const data = new Uint8Array(pixels.getMappedRange());
      let count = 0, minX = 256, maxX = -1;
      for (let k = 0; k < 256 * 256; k++) {
        if (data[k * 4 + 3] < 8) continue;
        count++;
        minX = Math.min(minX, k % 256);
        maxX = Math.max(maxX, k % 256);
      }
      pixels.unmap();
      return { count, minX, maxX, width: maxX - minX + 1 };
    };
    try {
      const overlap = await render(0);
      expect(overlap.count).toBeGreaterThan(1000);
      expect(overlap.minX).toBeGreaterThan(130);
      expect(overlap.maxX).toBeLessThan(176);
      const blast = await render(900);
      expect(blast.width).toBeGreaterThan(overlap.width * 3);
      expect((await render(6200)).count).toBeGreaterThan(50);
      expect((await render(BURST_MS)).count).toBe(0);

      // Collapsing the source meshes must leave no decorative particles behind.
      for (const [grid, shift] of [[learner, 0], [target, TARGET_OFFSET]] as const) {
        const collapsed = new Float32Array(grid.sampleCount * 4);
        for (let k = 0; k < grid.sampleCount; k++) collapsed[k * 4] = shift;
        device.queue.writeBuffer(grid.positions, 0, collapsed);
      }
      expect((await render(900)).count).toBe(0);
      expect((await render(2000)).count).toBe(0);

      burst.stop();
      burst.stop();
      expect((await render(0)).count).toBe(0);
      expect(await device.popErrorScope()).toBeNull();
    } finally {
      burst.stop();
      learner.destroy();
      target.destroy();
      camera.destroy();
      color.destroy();
      depth.destroy();
      pixels.destroy();
    }
  });
});
