// the timing study's phases (phaseTimer.ts): splitting the error pass into one compute pass per phase
// must not change its result
import { describe, expect, it } from 'vitest';
import { ErrorPass } from './errorPass.ts';
import { PhaseTimer, PHASES } from './phaseTimer.ts';
import { createTessellatePipeline } from './surfaceGrid.ts';
import { allTasks } from './target.ts';

const RES = 16;

async function deviceWithTimestamps(): Promise<GPUDevice> {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter: the test browser has no GPU access');
  const timestamps = adapter.features.has('timestamp-query');
  return adapter.requestDevice({ requiredFeatures: timestamps ? ['timestamp-query'] : [] });
}

describe('error pass split into phases', () => {
  it('gives the same Shape distance as one compute pass, and a time for every phase when timestamps exist', async () => {
    const device = await deviceWithTimestamps();
    const task = allTasks().find((t) => t.id === 'car')!;
    const measure = async (timer?: PhaseTimer) => {
      const pass = new ErrorPass(device, createTessellatePipeline(device));
      pass.resolution = RES;
      pass.align = true;
      pass.setTarget(task.target);
      pass.setLearner(task.start);
      pass.phaseTimer = timer;
      try {
        return await pass.measure();
      } finally {
        pass.destroy();
      }
    };
    const timer = PhaseTimer.create(device);
    const plain = await measure();
    const split = await measure(timer);
    expect(split.rms).toBeCloseTo(plain.rms, 6);
    expect(split.hausdorff).toBeCloseTo(plain.hausdorff, 6);
    expect(plain.phases).toBeUndefined();
    if (timer) {
      expect(Object.keys(split.phases!).sort()).toEqual([...PHASES].sort());
      for (const phase of PHASES) expect(split.phases![phase]).toBeGreaterThanOrEqual(0);
    }
    timer?.destroy();
    device.destroy();
  });
});
