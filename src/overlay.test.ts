import { describe, expect, it } from 'vitest';
import { vec3 } from 'wgpu-matrix';
import { applyFit, type BestFit } from './alignment.ts';
import { overlayTargetModel } from './overlay.ts';

describe('editable Best-fit overlay', () => {
  it('places a fitted Target point over its original Learner point without moving the Learner', () => {
    const fit: BestFit = {
      rotation: [0, 0, Math.sin(Math.PI / 4), Math.cos(Math.PI / 4)],
      learnerCentre: [1, -2, 0.5],
      targetCentre: [-1, 1, 2],
    };
    const learner: [number, number, number] = [2, -1, 3];
    const fitted = applyFit(fit, learner);
    const shifted = [fitted[0] + 2.8, fitted[1], fitted[2]];
    const displayed = vec3.transformMat4(shifted, overlayTargetModel(fit, 2.8));
    learner.forEach((value, i) => expect(displayed[i]).toBeCloseTo(value, 5));
  });

  it('removes only the display offset when no fit is enabled', () => {
    const displayed = vec3.transformMat4([3.8, 2, 3], overlayTargetModel(undefined, 2.8));
    expect([...displayed]).toEqual([1, 2, 3]);
  });
});
