// timestamp queries in the real browser: a timed pass gives a time, and without the feature there is no timer
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GpuTimer } from './gpuTimer.ts';
import { ErrorPass } from './errorPass.ts';
import { allShapes } from './shapes.ts';

let adapter: GPUAdapter;
let device: GPUDevice;
beforeAll(async () => {
  adapter = (await navigator.gpu.requestAdapter())!;
  const features: GPUFeatureName[] = adapter.features.has('timestamp-query') ? ['timestamp-query'] : [];
  device = await adapter.requestDevice({ requiredFeatures: features });
});
afterAll(() => device.destroy());

describe('GpuTimer', () => {
  it('is undefined on a device without timestamp-query (the panel then says "not available")', async () => {
    const plain = await (await navigator.gpu.requestAdapter())!.requestDevice(); // an adapter makes one device
    expect(GpuTimer.create(plain, 'test')).toBeUndefined();
    plain.destroy();
  });

  it('times the error pass when the feature is there, and skips a pass while a readback is pending', async () => {
    const timer = GpuTimer.create(device, 'error pass');
    if (!adapter.features.has('timestamp-query')) {
      expect(timer).toBeUndefined();
      return;
    }
    const pass = new ErrorPass(device);
    pass.timer = timer;
    const shape = (id: string) => allShapes().find((s) => s.id === id)!.net;
    pass.setTarget(shape('vase'));
    pass.setLearner(shape('ball'));
    for (let i = 0; i < 3; i++) await pass.measure();
    await new Promise((r) => setTimeout(r, 50)); // the last readback
    expect(timer!.stat.count).toBeGreaterThan(0);
    expect(timer!.stat.mean!).toBeGreaterThanOrEqual(0);
    expect(timer!.stat.mean!).toBeLessThan(1000);
    expect(timer!.begin()).toBeDefined(); // free again once read back
    pass.destroy();
  });
});
